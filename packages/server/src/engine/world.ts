// 권위 월드 상태 컨테이너. 그래픽과 완전히 분리된 Headless 코어 — 소켓 없이도(테스트) 전부 구동된다.
import { randomBytes } from 'node:crypto';
import {
  ITEMS, SPAWN_POINT, STAT_LABELS, WANDERER_SKILLS, ZONE_BY_ID, clamp, getTerrainHeight, zoneAt,
  type ClassRecord, type FactionState, type MonumentState, type OnboardingChip, type PlayerFullState, type PlayerSnapshot, type ProficiencyKey,
  type QuestState, type RumorRecord, type S2CEvents, type StatKey, type TickFx, type WorldClockState, type WorldEventRecord, type ZoneId, type ZoneState,
  type NpcSnapshot, type MonsterSnapshot, type ChatChannel,
} from '@aethel/shared';
import { openDatabase, type DbHandle } from '../db/client';
import { Persistence, type RelRow } from '../db/persist';
import { seedIfEmpty } from '../db/seed';
import { createLlmRouter, type LlmRouter } from '../llm/provider';
import { EXTRA_COLLECTOR, PERSONA_BY_ID, PERSONAS, type Persona } from '../npc/personas';
import { runTick } from './fastLoop';
import { initMonsters } from './monsters';
import { SpatialGrid } from './spatialGrid';
import type { MonsterEntity, NpcEntity, OutSink, PlayerEntity } from './types';
import { computeClock } from './worldClock';
import { ZoneQueue } from './zoneQueue';
import { questsForPlayer } from './quests';
import { buildOnboardingChips } from '../npc/utilityL0';

export interface WorldOptions {
  dbPath?: string; llm?: LlmRouter; now?: () => number; rng?: () => number; sink?: OutSink;
  /** 테스트용: NPC L0 자율 행동·L1 반성·몬스터 AI를 끈다 */
  quiet?: boolean;
}

const NULL_SINK: OutSink = { toPlayer() {}, broadcast() {} };
const NAME_RE = /^[\p{L}\p{N}_]{2,14}$/u;
const BASE_STATS: Record<StatKey, number> = { str: 10, agi: 10, int: 10, wis: 10, luk: 10, art: 10, fame: 0, infamy: 0 };

export class World {
  readonly handle: DbHandle;
  readonly store: Persistence;
  readonly llm: LlmRouter;
  readonly queue = new ZoneQueue();
  readonly quiet: boolean;
  sink: OutSink;
  now: () => number;
  rand: () => number;

  players = new Map<string, PlayerEntity>();
  playerIdByName = new Map<string, string>();
  npcs = new Map<string, NpcEntity>();
  monsters = new Map<string, MonsterEntity>();
  zones = new Map<ZoneId, ZoneState>();
  factions = new Map<string, FactionState>();
  classes = new Map<string, ClassRecord>();
  quests = new Map<string, QuestState>();
  monuments: MonumentState[] = [];
  chronicle: WorldEventRecord[] = [];
  rumors: RumorRecord[] = [];
  rels = new Map<string, RelRow & { dirty?: boolean }>();

  playerGrid = new SpatialGrid<PlayerEntity>(32);
  fx: TickFx[] = [];
  tickCount = 0;
  dummyHp = new Map<string, number>();
  dirtyZones = new Set<ZoneId>();
  dirtyFactions = new Set<string>();
  dirtyClasses = new Set<string>();
  dirtyQuests = new Set<string>();
  lastFlushAt = 0; lastSlowAt = 0; lastClockAt = 0; lastEconomyAt = 0;
  private timer: NodeJS.Timeout | null = null;
  private lastTickWall = 0;
  private idSeq = 0;
  closed = false;

  constructor(opts: WorldOptions = {}) {
    this.now = opts.now ?? (() => Date.now());
    this.rand = opts.rng ?? Math.random;
    this.sink = opts.sink ?? NULL_SINK;
    this.quiet = !!opts.quiet;
    this.handle = openDatabase(opts.dbPath ?? ':memory:');
    this.store = new Persistence(this.handle);
    seedIfEmpty(this.handle, this.now());
    this.llm = opts.llm ?? createLlmRouter({ provider: 'mock' });
    this.load();
  }

  // ── 부팅 로드 ────────────────────────────────────────────────────────────
  private load(): void {
    for (const z of this.store.loadZones()) this.zones.set(z.id, z);
    for (const f of this.store.loadFactions()) this.factions.set(f.id, f);
    for (const c of this.store.loadClasses()) this.classes.set(c.id, c);
    for (const q of this.store.loadQuests()) { if (!q.giverName) q.giverName = PERSONA_BY_ID[q.giverNpcId]?.name ?? '의뢰인'; this.quests.set(q.id, q); }
    this.monuments = this.store.loadMonuments();
    this.chronicle = this.store.loadEvents(60);
    this.rumors = this.store.loadRumors(40);
    for (const r of this.store.loadRelationships()) this.rels.set(`${r.npcId}|${r.playerId}`, r);
    const now = this.now();
    for (const row of this.store.loadNpcRows()) {
      const persona = PERSONA_BY_ID[row.id];
      if (!persona) continue;
      this.npcs.set(row.id, this.makeNpc(persona, { x: row.x, z: row.z, hp: row.hp, alive: row.alive, gold: row.gold, memory: row.memory, goal: row.goal, shop: JSON.parse(row.shop), state: JSON.parse(row.state), drives: JSON.parse(row.drives), zoneId: row.zoneId as ZoneId }, true, now));
    }
    // 비영속 엑스트라(온보딩 장면의 수금원)
    this.npcs.set(EXTRA_COLLECTOR.id, this.makeNpc(EXTRA_COLLECTOR, {}, false, now));
    initMonsters(this);
  }

  private makeNpc(p: Persona, saved: Partial<{ x: number; z: number; hp: number; alive: boolean; gold: number; memory: string; goal: string; shop: Persona['shop']; state: Record<string, number | boolean | string>; drives: Persona['drives']; zoneId: ZoneId }>, persistent: boolean, now: number): NpcEntity {
    const x = saved.x ?? p.home.x, z = saved.z ?? p.home.z;
    const alive = saved.alive ?? true;
    return {
      id: p.id, name: p.name, role: p.role, factionId: p.factionId, homeZone: p.homeZone, zoneId: saved.zoneId ?? zoneAt(x, z), x, y: getTerrainHeight(x, z), z, rotY: 0,
      hp: alive ? (saved.hp ?? p.maxHp) : 0, maxHp: p.maxHp, alive, anim: alive ? 'idle' : 'dead', animUntil: 0, emotion: 'neutral', bubbleUntil: 0,
      gold: saved.gold ?? p.gold, drives: saved.drives ?? { ...p.drives }, memory: saved.memory ?? p.backstory, goal: saved.goal ?? p.goal,
      shop: saved.shop ?? p.shop.map((s) => ({ ...s })), isMerchant: p.isMerchant, guard: !!p.guard, combat: p.combat, state: saved.state ?? {},
      persistent, dirty: false, home: { ...p.home }, alt: p.alt ? { ...p.alt } : undefined, path: [],
      nextL0At: now + 1500 + this.rand() * 4000, nextReflectAt: now + 60_000 + this.rand() * 180_000, respawnAt: alive ? 0 : now + 120_000,
      stuckT: 0, busyUntil: 0, lastX: x, lastZ: z, pendingEvents: [], atAlt: false,
    };
  }

  // ── 유틸 ────────────────────────────────────────────────────────────────
  uid(prefix: string): string { return `${prefix}_${this.now().toString(36)}${(this.idSeq++).toString(36)}${randomBytes(2).toString('hex')}`; }
  /** 서버 권위 d100 (1~100) */
  roll(): number { return 1 + Math.floor(this.rand() * 100); }
  clock(): WorldClockState { return computeClock(this.now(), Number(this.zones.get('sunken_ruins')?.flags.eclipseUntil ?? 0)); }
  isNight(): boolean { const c = this.clock(); return c.segment === 'night' || c.segment === 'dusk'; }

  emit<E extends keyof S2CEvents>(playerId: string, event: E, payload: S2CEvents[E]): void {
    const p = this.players.get(playerId); if (p?.online) this.sink.toPlayer(playerId, event, payload);
  }
  broadcast<E extends keyof S2CEvents>(event: E, payload: S2CEvents[E]): void { this.sink.broadcast(event, payload); }
  toZone<E extends keyof S2CEvents>(zoneId: ZoneId, event: E, payload: S2CEvents[E]): void {
    for (const p of this.players.values()) if (p.online && p.zoneId === zoneId) this.sink.toPlayer(p.id, event, payload);
  }
  chat(channel: ChatChannel, sender: string, text: string, opts: { playerId?: string; zoneId?: ZoneId } = {}): void {
    const payload = { channel, sender, text, timestamp: this.now() };
    if (opts.playerId) this.emit(opts.playerId, 's2c:chat', payload);
    else if (opts.zoneId) this.toZone(opts.zoneId, 's2c:chat', payload);
    else this.broadcast('s2c:chat', payload);
  }
  system(playerId: string, text: string): void { this.chat('system', '시스템', text, { playerId }); }
  addFx(fx: TickFx): void { if (this.fx.length < 400) this.fx.push(fx); }

  chronicleEvent(kind: string, actorName: string, text: string, zoneId?: ZoneId, importance = 1): WorldEventRecord {
    const event: WorldEventRecord = { id: this.uid('evt'), kind, zoneId, actorName, text, timestamp: this.now(), importance };
    this.chronicle.push(event); if (this.chronicle.length > 200) this.chronicle.shift();
    this.store.insertEvent(event);
    this.broadcast('s2c:chronicle', { event });
    // 구역의 NPC들이 중대 사건을 기억해 L1 반성의 재료로 쓴다
    if (zoneId) for (const n of this.npcs.values()) if (n.zoneId === zoneId && n.alive) { n.pendingEvents.push(text); if (n.pendingEvents.length > 6) n.pendingEvents.shift(); if (importance >= 2) n.nextReflectAt = Math.min(n.nextReflectAt, this.now() + 8000); }
    return event;
  }
  addRumor(text: string, sourceName: string, zoneId?: ZoneId, truthful = true): RumorRecord {
    const rumor: RumorRecord = { id: this.uid('rumor'), text, sourceName, zoneId, truthful, timestamp: this.now() };
    this.rumors.push(rumor); if (this.rumors.length > 80) this.rumors.shift();
    this.store.insertRumor(rumor);
    this.chat('rumor', sourceName, text);
    return rumor;
  }
  mutation(payload: S2CEvents['s2c:world_mutation']): void { this.broadcast('s2c:world_mutation', payload); }
  zoneChanged(zoneId: ZoneId): void { this.dirtyZones.add(zoneId); this.mutation({ zones: [this.zones.get(zoneId)!] }); }
  factionChanged(): void { for (const f of this.factions.keys()) this.dirtyFactions.add(f); this.mutation({ factions: [...this.factions.values()] }); }

  // ── 관계 ────────────────────────────────────────────────────────────────
  rel(npcId: string, playerId: string): RelRow & { dirty?: boolean } {
    const key = `${npcId}|${playerId}`;
    let r = this.rels.get(key);
    if (!r) { r = { npcId, playerId, trust: 10, fear: 0, interactions: 0 }; this.rels.set(key, r); }
    return r;
  }
  changeRel(npcId: string, playerId: string, trustDelta: number, fearDelta: number): { trust: number; fear: number } {
    const r = this.rel(npcId, playerId);
    r.trust = clamp(r.trust + trustDelta, -100, 100); r.fear = clamp(r.fear + fearDelta, 0, 100); r.dirty = true;
    const p = this.players.get(playerId); if (p) p.selfDirty = true;
    return r;
  }

  // ── 플레이어 ────────────────────────────────────────────────────────────
  effStat(p: PlayerEntity, k: StatKey): number { return p.stats[k] + (p.statBonuses[k] ?? 0); }
  xpNext(level: number): number { return 60 + level * 45; }
  recomputeDerived(p: PlayerEntity): void {
    const crown = p.classId === 'lost_crown_warden' ? 60 : 0;
    p.maxHp = Math.round(100 + p.level * 12 + (this.effStat(p, 'str') - 10) * 4 + crown);
    p.maxMp = Math.round(50 + p.level * 4 + (this.effStat(p, 'int') - 10) * 4 + (this.effStat(p, 'wis') - 10) * 2);
    p.maxStamina = Math.round(100 + (this.effStat(p, 'agi') - 10) * 3);
    p.hp = Math.min(p.hp, p.maxHp); p.mp = Math.min(p.mp, p.maxMp); p.stamina = Math.min(p.stamina, p.maxStamina);
  }

  authenticate(rawName: string, token?: string): { ok: true; player: PlayerEntity; created: boolean } | { ok: false; code: string; message: string } {
    const name = String(rawName ?? '').trim();
    if (!NAME_RE.test(name)) return { ok: false, code: 'bad_name', message: '이름은 2~14자의 한글·영문·숫자여야 합니다.' };
    const key = name.toLowerCase();
    let player = this.players.get(this.playerIdByName.get(key) ?? '');
    if (!player) {
      const row = this.store.loadPlayerByName(name);
      if (row) {
        const st = JSON.parse(row.state);
        player = this.blankPlayer(row.id, row.name, row.reconnectToken, row.createdAt);
        Object.assign(player, st, { zoneId: row.zoneId, x: row.x, z: row.z, rotY: row.rotY, classId: row.classId, gold: row.gold, bounty: row.bounty, jailedUntil: row.jailedUntil });
        player.y = getTerrainHeight(player.x, player.z); player.move.x = player.x; player.move.z = player.z;
        player.anim = player.jailedUntil > this.now() ? 'jailed' : 'idle';
        if (player.hp <= 0) player.hp = Math.round(player.maxHp * 0.5);
        this.players.set(player.id, player); this.playerIdByName.set(key, player.id);
      }
    }
    if (player) {
      if (player.token !== token) return { ok: false, code: 'name_taken', message: '이미 다른 방랑자가 쓰는 이름입니다. (재접속 토큰 불일치)' };
      return { ok: true, player, created: false };
    }
    player = this.blankPlayer(this.uid('p'), name, randomBytes(18).toString('hex'), this.now());
    this.players.set(player.id, player); this.playerIdByName.set(key, player.id);
    this.recomputeDerived(player);
    player.hp = player.maxHp; player.mp = player.maxMp; player.stamina = player.maxStamina;
    this.store.savePlayer(player, this.now());
    return { ok: true, player, created: true };
  }

  private blankPlayer(id: string, name: string, token: string, createdAt: number): PlayerEntity {
    const x = SPAWN_POINT.x, z = SPAWN_POINT.z;
    return {
      id, name, token, online: false, zoneId: 'astrolabe_plaza', x, y: getTerrainHeight(x, z), z, rotY: SPAWN_POINT.rotY,
      hp: 100, maxHp: 100, mp: 50, maxMp: 50, stamina: 100, maxStamina: 100, gold: 60, bounty: 0, jailedUntil: 0,
      classId: 'wanderer', className: '방랑자', title: '이름 없는 방랑자', anim: 'idle', animUntil: 0, weaponVisual: 'wood_sword', weaponItemId: 'weapon_wood_sword', resolvingAction: false,
      level: 1, xp: 0, stats: { ...BASE_STATS }, statProgress: {}, statBonuses: {},
      inventory: { weapon_wood_sword: 1, potion_minor: 2, tool_chisel: 1, wood_birch: 2, meal_stew: 1 },
      ledger: {}, tags: {}, activityScore: 0, skills: WANDERER_SKILLS.map((s) => ({ ...s })), passiveName: '길 위의 사람', passiveDesc: '아직 무엇도 아니기에, 무엇이든 될 수 있다.',
      cooldowns: {}, buffs: [], proficiency: { combat: 0, craft: 0, gather: 0, trade: 0, stealth: 0, lore: 0 },
      isNew: true, createdAt, flags: {},
      move: { x, z, dodgeT: 0, dodgeX: 0, dodgeZ: 1 }, inputQueue: [], lastSeq: 0, inputBudget: 0, dirty: true, selfDirty: true, deadUntil: 0, lastCombatAt: 0, wasLowHp: false,
      lastFreeActionAt: 0, lastChatAt: 0, lastAwakenCheckAt: 0, pendingActions: 0, lastGatherAt: {},
    };
  }

  setOnline(p: PlayerEntity, online: boolean): void {
    p.online = online; p.inputQueue.length = 0; p.lastSeq = 0; p.inputBudget = 0;
    if (online) { this.playerGrid.upsert(p.id, p, p.x, p.z); p.selfDirty = true; }
    else { this.playerGrid.remove(p.id); this.store.savePlayer(p, this.now()); p.dirty = false; }
  }
  teleport(p: PlayerEntity, x: number, z: number): void {
    p.x = x; p.z = z; p.y = getTerrainHeight(x, z); p.move.x = x; p.move.z = z; p.move.dodgeT = 0; p.zoneId = zoneAt(x, z); p.inputQueue.length = 0; p.dirty = true;
    if (p.online) this.playerGrid.upsert(p.id, p, x, z);
  }

  count(p: PlayerEntity, itemId: string): number { return p.inventory[itemId] ?? 0; }
  giveItem(p: PlayerEntity, itemId: string, qty = 1): void {
    if (!ITEMS[itemId] || qty <= 0) return;
    p.inventory[itemId] = (p.inventory[itemId] ?? 0) + qty; p.selfDirty = true; p.dirty = true;
    this.autoEquip(p);
  }
  takeItem(p: PlayerEntity, itemId: string, qty = 1): boolean {
    if ((p.inventory[itemId] ?? 0) < qty) return false;
    p.inventory[itemId] -= qty; if (p.inventory[itemId] <= 0) delete p.inventory[itemId];
    p.selfDirty = true; p.dirty = true; this.autoEquip(p); return true;
  }
  /** 가장 강한 무기를 자동 장착(직업 고유 무기 외형이 있으면 외형은 직업을 따른다) */
  autoEquip(p: PlayerEntity): void {
    let best = 'weapon_wood_sword', bestAtk = -1;
    for (const id of Object.keys(p.inventory)) { const d = ITEMS[id]; if (d?.kind === 'weapon' && (d.attack ?? 0) > bestAtk) { best = id; bestAtk = d.attack ?? 0; } }
    p.weaponItemId = bestAtk >= 0 ? best : '';
    const cls = this.classes.get(p.classId);
    p.weaponVisual = cls?.weaponVisual ?? (bestAtk >= 0 ? ITEMS[best].weaponVisual ?? 'wood_sword' : 'fists');
  }
  addGold(p: PlayerEntity, amount: number): void { p.gold = Math.max(0, Math.round(p.gold + amount)); p.dirty = true; }
  ledger(p: PlayerEntity, key: string, n = 1): void { p.ledger[key] = (p.ledger[key] ?? 0) + n; p.selfDirty = true; p.dirty = true; }
  tag(p: PlayerEntity, tag: string, score = 5): void { p.tags[tag] = (p.tags[tag] ?? 0) + 1; p.activityScore += score; p.selfDirty = true; p.dirty = true; }
  prof(p: PlayerEntity, key: ProficiencyKey, n = 1): void { p.proficiency[key] = (p.proficiency[key] ?? 0) + n; p.selfDirty = true; }
  gainXp(p: PlayerEntity, amount: number): void {
    p.xp += Math.round(amount); p.dirty = true; p.selfDirty = true;
    while (p.xp >= this.xpNext(p.level)) {
      p.xp -= this.xpNext(p.level); p.level++;
      this.recomputeDerived(p); p.hp = p.maxHp; p.mp = p.maxMp;
      this.addFx({ kind: 'levelup', x: p.x, y: p.y, z: p.z, targetId: p.id, text: `Lv.${p.level}` });
      this.system(p.id, `레벨이 올랐다! 이제 ${p.level}레벨이다.`);
    }
  }
  /** 행동으로 스탯이 자란다: 누적 진척도가 임계치를 넘으면 +1 */
  gainStat(p: PlayerEntity, stat: StatKey, amount: number): void {
    if (stat === 'fame' || stat === 'infamy') { this.setStat(p, stat, p.stats[stat] + amount); return; }
    p.statProgress[stat] = (p.statProgress[stat] ?? 0) + amount;
    let threshold = 10 + (p.stats[stat] - 10) * 1.5;
    while (p.statProgress[stat] >= threshold && p.stats[stat] < 60) {
      p.statProgress[stat] -= threshold; p.stats[stat]++; threshold = 10 + (p.stats[stat] - 10) * 1.5;
      this.system(p.id, `${STAT_LABELS[stat]}이(가) ${p.stats[stat]}(으)로 올랐다.`);
      this.recomputeDerived(p);
    }
    p.dirty = true; p.selfDirty = true;
  }
  setStat(p: PlayerEntity, stat: StatKey, value: number): void {
    p.stats[stat] = clamp(Math.round(value), stat === 'fame' || stat === 'infamy' ? 0 : 1, stat === 'fame' || stat === 'infamy' ? 999 : 60);
    this.recomputeDerived(p); p.dirty = true; p.selfDirty = true;
  }
  hasBuff(p: PlayerEntity, id: string): boolean { return p.buffs.some((b) => b.id === id && b.until > this.now()); }
  addBuff(p: PlayerEntity, id: string, name: string, desc: string, durationMs: number): void {
    p.buffs = p.buffs.filter((b) => b.id !== id && b.until > this.now());
    p.buffs.push({ id, name, desc, until: this.now() + durationMs }); p.selfDirty = true;
  }

  snapshot(p: PlayerEntity): PlayerSnapshot {
    return {
      id: p.id, name: p.name, zoneId: p.zoneId, x: r2(p.x), y: r2(p.y), z: r2(p.z), rotY: r2(p.rotY),
      hp: Math.round(p.hp), maxHp: p.maxHp, mp: Math.round(p.mp), maxMp: p.maxMp, stamina: Math.round(p.stamina), maxStamina: p.maxStamina,
      gold: p.gold, bounty: p.bounty, jailedUntil: p.jailedUntil, classId: p.classId, className: p.className, title: p.title,
      anim: p.anim, weaponVisual: p.weaponVisual, resolvingAction: p.resolvingAction, lastProcessedSeq: p.lastSeq,
    };
  }
  fullState(p: PlayerEntity): PlayerFullState {
    const relationships: Record<string, { trust: number; fear: number }> = {};
    for (const r of this.rels.values()) if (r.playerId === p.id) relationships[r.npcId] = { trust: Math.round(r.trust), fear: Math.round(r.fear) };
    const now = this.now();
    return {
      ...this.snapshot(p), level: p.level, xp: p.xp, xpNext: this.xpNext(p.level), stats: { ...p.stats }, statBonuses: { ...p.statBonuses },
      inventory: Object.entries(p.inventory).map(([itemId, qty]) => ({ itemId, qty })), ledger: { ...p.ledger }, tags: { ...p.tags }, activityScore: p.activityScore,
      skills: p.skills, passiveName: p.passiveName, passiveDesc: p.passiveDesc, cooldowns: { ...p.cooldowns }, buffs: p.buffs.filter((b) => b.until > now),
      proficiency: { ...p.proficiency }, relationships, isNew: p.isNew,
    };
  }
  npcSnapshot(n: NpcEntity, forPlayerId?: string): NpcSnapshot {
    let hasQuest = false;
    if (forPlayerId) for (const q of this.quests.values()) { if (q.giverNpcId === n.id && q.status === 'open' && !this.quests.has(`${q.id}:${forPlayerId}`)) { hasQuest = true; break; } }
    return {
      id: n.id, name: n.name, role: n.role, factionId: n.factionId, zoneId: n.zoneId, x: r2(n.x), y: r2(n.y), z: r2(n.z), rotY: r2(n.rotY),
      hp: Math.round(n.hp), maxHp: n.maxHp, alive: n.alive, anim: n.anim, emotion: n.emotion,
      speechBubble: n.bubbleUntil > this.now() ? n.speechBubble : undefined, hasQuestForPlayer: hasQuest,
    };
  }
  monsterSnapshot(m: MonsterEntity): MonsterSnapshot {
    return { id: m.id, kind: m.kind, zoneId: m.zoneId, x: r2(m.x), y: r2(m.y), z: r2(m.z), rotY: r2(m.rotY), hp: Math.round(m.hp), maxHp: m.maxHp, anim: m.anim, isBoss: m.def.isBoss };
  }
  say(n: NpcEntity, text: string, ms = 5000): void { n.speechBubble = text; n.bubbleUntil = this.now() + ms; }

  buildInit(p: PlayerEntity): S2CEvents['s2c:init'] {
    return {
      reconnectToken: p.token, self: this.fullState(p), worldClock: this.clock(), zones: [...this.zones.values()], factions: [...this.factions.values()],
      players: [...this.players.values()].filter((o) => o.online && o.id !== p.id).map((o) => this.snapshot(o)),
      npcs: [...this.npcs.values()].map((n) => this.npcSnapshot(n, p.id)), monsters: [...this.monsters.values()].filter((m) => m.state !== 'dead').map((m) => this.monsterSnapshot(m)),
      monuments: this.monuments, activeQuests: questsForPlayer(this, p.id), recentChronicle: this.chronicle.slice(-40), recentRumors: this.rumors.slice(-20),
      classes: [...this.classes.values()], onboardingChips: buildOnboardingChips(this, p),
    };
  }
  sendSelf(p: PlayerEntity, chips?: OnboardingChip[]): void {
    p.selfDirty = false;
    this.emit(p.id, 's2c:self', { self: this.fullState(p), activeQuests: questsForPlayer(this, p.id), onboardingChips: chips ?? buildOnboardingChips(this, p) });
  }

  findEntityPos(id: string): { x: number; z: number; zoneId: ZoneId; alive: boolean } | null {
    const p = this.players.get(id); if (p) return { x: p.x, z: p.z, zoneId: p.zoneId, alive: p.hp > 0 };
    const n = this.npcs.get(id); if (n) return { x: n.x, z: n.z, zoneId: n.zoneId, alive: n.alive };
    const m = this.monsters.get(id); if (m) return { x: m.x, z: m.z, zoneId: m.zoneId, alive: m.state !== 'dead' };
    return null;
  }
  zoneName(id: ZoneId): string { return ZONE_BY_ID[id]?.name ?? id; }

  // ── 루프 ────────────────────────────────────────────────────────────────
  tick(dtSec: number): void { if (!this.closed) runTick(this, dtSec); }
  start(): void {
    if (this.timer) return;
    this.lastTickWall = Date.now();
    this.timer = setInterval(() => {
      const t = Date.now(); const dt = Math.min(0.25, (t - this.lastTickWall) / 1000); this.lastTickWall = t;
      try { this.tick(dt); } catch (err) { console.error('[tick error]', err); }
    }, 50);
  }
  flush(): void {
    if (!this.store.open) return;
    const now = this.now();
    this.store.transaction(() => {
      for (const p of this.players.values()) if (p.dirty) { this.store.savePlayer(p, now); p.dirty = false; }
      for (const n of this.npcs.values()) if (n.persistent && n.dirty) { this.store.saveNpc(n, now); n.dirty = false; }
      for (const r of this.rels.values()) if (r.dirty) { this.store.saveRel(r, now); r.dirty = false; }
      for (const z of this.dirtyZones) this.store.saveZone(this.zones.get(z)!);
      for (const f of this.dirtyFactions) this.store.saveFaction(this.factions.get(f)!);
      for (const c of this.dirtyClasses) this.store.saveClass(this.classes.get(c)!, now);
      for (const q of this.dirtyQuests) { const quest = this.quests.get(q); if (quest) this.store.saveQuest(quest); }
    });
    this.dirtyZones.clear(); this.dirtyFactions.clear(); this.dirtyClasses.clear(); this.dirtyQuests.clear();
    this.lastFlushAt = now;
  }
  /** 우아한 종료: 대기 중인 시맨틱 작업을 기다리고 전부 저장한다 */
  async shutdown(): Promise<void> {
    if (this.closed) return;
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
    await this.queue.idle(3000);
    for (const p of this.players.values()) p.dirty = true;
    for (const n of this.npcs.values()) n.dirty = true;
    this.flush();
    this.closed = true;
    this.handle.close();
  }
}

function r2(v: number): number { return Math.round(v * 100) / 100; }
export const PERSONA_LIST = PERSONAS;
