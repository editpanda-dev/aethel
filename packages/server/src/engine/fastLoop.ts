// Fast Clock (20Hz / 50ms, LLM $0): 이동·질주·회피·전투·채집·몬스터 AI·AOI 스냅샷.
// 시맨틱 클럭(LLM 큐)과 완전히 분리되어 있어 어떤 LLM 지연도 이 루프를 막지 못한다.
import {
  AOI_RADIUS, DODGE_COOLDOWN, DODGE_STAMINA, SPRINT_STAMINA_PER_SEC, ATTACK_COOLDOWN, clamp, getTerrainHeight, stepMovement, zoneAt,
  type S2CEvents, type TickFx,
} from '@aethel/shared';
import { updateNpcs } from '../npc/utilityL0';
import { maybeReflect } from '../npc/reflectL1';
import { checkAwakening } from './classEngine';
import { playerAttack, respawnPlayer, reviveNpc, usePotion, useSkill } from './combat';
import { useTool } from './crafting';
import { economyTick } from './economy';
import { isJailed, release } from './law';
import { updateMonsters } from './monsters';
import { questGiversFor } from './quests';
import type { InputMsg, PlayerEntity } from './types';
import type { World } from './world';

const MAX_QUEUE = 40;
const num = (v: unknown, lo: number, hi: number, d = 0): number => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : d);

/** 게이트웨이가 호출: 클라이언트 입력을 검증해 큐에 적재 */
export function queueInput(world: World, p: PlayerEntity, raw: InputMsg): void {
  if (!raw || typeof raw !== 'object' || p.inputQueue.length >= MAX_QUEUE) return;
  const seq = num(raw.seq, 0, Number.MAX_SAFE_INTEGER, 0);
  if (seq <= p.lastSeq && p.inputQueue.length === 0 && seq !== 0) return;
  const actions = ['attack', 'dodge', 'skill1', 'skill2', 'tool', 'interact', 'potion'];
  p.inputQueue.push({
    seq, dt: num(raw.dt, 0.001, 0.1, 0.05), moveX: num(raw.moveX, -1, 1), moveZ: num(raw.moveZ, -1, 1), rotY: num(raw.rotY, -100, 100), sprint: !!raw.sprint,
    action: actions.includes(raw.action as string) ? raw.action : undefined, targetId: typeof raw.targetId === 'string' ? raw.targetId.slice(0, 80) : undefined,
  });
}

function processPlayer(world: World, p: PlayerEntity, dt: number, now: number): void {
  if (p.hp <= 0) {
    if (p.deadUntil && now >= p.deadUntil) respawnPlayer(world, p);
    p.inputQueue.length = 0;
    return;
  }
  const jailed = isJailed(world, p);
  if (p.jailedUntil > 0 && !jailed) release(world, p, 'served');
  // 스피드핵 방지: 틱당 처리할 수 있는 입력 시간 예산
  p.inputBudget = Math.min(0.4, p.inputBudget + dt);
  let moved = 0, sprinting = false;
  const speedMul = p.classId === 'hollow_stalker' && (p.zoneId === 'birchwood' || p.zoneId === 'sunken_ruins') ? 1.12 : 1;
  while (p.inputQueue.length > 0 && p.inputBudget > 0) {
    const inp = p.inputQueue.shift()!;
    p.inputBudget -= inp.dt;
    p.lastSeq = inp.seq;
    if (jailed) continue;
    p.rotY = inp.rotY;
    const wantDodge = inp.action === 'dodge' && p.stamina >= DODGE_STAMINA && (p.cooldowns.dodge ?? 0) <= now && p.move.dodgeT <= 0;
    if (wantDodge) {
      p.stamina -= DODGE_STAMINA; p.cooldowns.dodge = now + DODGE_COOLDOWN * 1000;
      world.addFx({ kind: 'dodge', x: p.x, y: p.y + 1, z: p.z, sourceId: p.id });
    }
    const r = stepMovement(p.move, { moveX: inp.moveX, moveZ: inp.moveZ, sprint: inp.sprint, rotY: inp.rotY, startDodge: wantDodge }, inp.dt, { canSprint: p.stamina > 1, speedMul, frozen: false });
    moved += r.moved; sprinting = sprinting || r.sprinting;
    if (r.sprinting) p.stamina = Math.max(0, p.stamina - SPRINT_STAMINA_PER_SEC * inp.dt);
    switch (inp.action) {
      case 'attack': if ((p.cooldowns.attack ?? 0) <= now) { p.cooldowns.attack = now + ATTACK_COOLDOWN * 1000; playerAttack(world, p); } break;
      case 'skill1': useSkill(world, p, 0, inp.targetId); break;
      case 'skill2': useSkill(world, p, 1, inp.targetId); break;
      case 'tool': case 'interact': useTool(world, p, inp.targetId); break;
      case 'potion': usePotion(world, p); break;
      default: break;
    }
  }
  p.x = p.move.x; p.z = p.move.z; p.y = getTerrainHeight(p.x, p.z);
  if (moved > 0) {
    p.dirty = true; world.playerGrid.upsert(p.id, p, p.x, p.z);
    const z = zoneAt(p.x, p.z);
    if (z !== p.zoneId) {
      p.zoneId = z; p.selfDirty = true;
      world.system(p.id, `— ${world.zoneName(z)} —`);
      if (!p.tags[`visit_${z}`]) { world.tag(p, `visit_${z}`, 6); world.ledger(p, 'explores'); world.gainXp(p, 10); }
    }
  }
  // 애니메이션 상태(다른 클라이언트 보간용)
  if (jailed) p.anim = 'jailed';
  else if (p.animUntil > now) { /* 공격·시전·공예 유지 */ }
  else if (p.move.dodgeT > 0) p.anim = 'dodge';
  else { const speed = moved / Math.max(dt, 0.001); p.anim = speed > 8 ? 'run' : speed > 0.6 ? 'walk' : 'idle'; p.animUntil = 0; }
  // 재생
  if (!sprinting && p.move.dodgeT <= 0) p.stamina = Math.min(p.maxStamina, p.stamina + 17 * dt);
  const night = world.isNight();
  p.mp = Math.min(p.maxMp, p.mp + (1.6 + world.effStat(p, 'wis') * 0.06) * (p.classId === 'abyssal_cantor' && night ? 2 : 1) * dt);
  if (now - p.lastCombatAt > 5000 && p.hp < p.maxHp) {
    let regen = 1.4 + p.level * 0.1;
    if (world.hasBuff(p, 'monument')) regen *= 3;
    if (p.classId === 'lost_crown_warden' && p.zoneId === 'astrolabe_plaza') regen *= 3;
    p.hp = Math.min(p.maxHp, p.hp + regen * dt);
  }
}

function slowPlayer(world: World, p: PlayerEntity, now: number): void {
  if (p.hp <= 0) return;
  // 사선 생환: HP 10% 이하에서 살아남아 전투를 벗어남
  if (p.wasLowHp && now - p.lastCombatAt > 6000) {
    p.wasLowHp = false; world.ledger(p, 'nearDeathSurvivals'); world.tag(p, 'near_death', 12); world.gainStat(p, 'luk', 4);
    world.system(p.id, `사선을 넘었다. (사선 생환 ${p.ledger.nearDeathSurvivals}회)`);
    checkAwakening(world, p);
  }
  for (const m of world.monuments) {
    if (Math.hypot(m.x - p.x, m.z - p.z) < 12) { world.addBuff(p, 'monument', '기념물의 가호', `「${m.title}」 — HP 재생 3배`, 2500); break; }
  }
  if (p.buffs.length && p.buffs.some((b) => b.until <= now)) { p.buffs = p.buffs.filter((b) => b.until > now); p.selfDirty = true; }
}

function slowWorld(world: World, now: number): void {
  for (const n of world.npcs.values()) if (!n.alive && n.respawnAt && now >= n.respawnAt) reviveNpc(world, n);
  const ruins = world.zones.get('sunken_ruins')!;
  const eu = Number(ruins.flags.eclipseUntil ?? 0);
  if (eu && eu <= now) {
    delete ruins.flags.eclipseUntil; world.zoneChanged('sunken_ruins'); world.mutation({ clock: world.clock() });
    world.chronicleEvent('eclipse_end', '성좌 시계탑', '붉은 달이 물러갔다. 하늘이 제 빛을 되찾았으나, 유적의 속삭임은 멎지 않는다.', 'sunken_ruins', 2);
  }
  if (!world.quiet) maybeReflect(world);
}

const aoiPlayers: PlayerEntity[] = [];
function emitSnapshots(world: World, now: number): void {
  const fxAll = world.fx; world.fx = [];
  const AOI2 = AOI_RADIUS * AOI_RADIUS;
  for (const p of world.players.values()) {
    if (!p.online) continue;
    aoiPlayers.length = 0;
    world.playerGrid.query(p.x, p.z, AOI_RADIUS, aoiPlayers);
    const players = [world.snapshot(p)];
    for (const o of aoiPlayers) { if (o.id === p.id) continue; const dx = o.x - p.x, dz = o.z - p.z; if (dx * dx + dz * dz <= AOI2) players.push(world.snapshot(o)); }
    const givers = questGiversFor(world, p.id);
    const npcs = [];
    for (const n of world.npcs.values()) {
      const dx = n.x - p.x, dz = n.z - p.z; if (dx * dx + dz * dz > AOI2 * 1.6) continue;
      const s = world.npcSnapshot(n); s.hasQuestForPlayer = givers.has(n.id) && n.alive; npcs.push(s);
    }
    const monsters = [];
    for (const m of world.monsters.values()) {
      if (m.state === 'dead' && m.respawnAt - m.def.respawnSec * 1000 + 4000 < now) continue;
      const dx = m.x - p.x, dz = m.z - p.z; if (dx * dx + dz * dz > AOI2) continue;
      monsters.push(world.monsterSnapshot(m));
    }
    let fx: TickFx[] = [];
    if (fxAll.length) fx = fxAll.filter((f) => { const dx = f.x - p.x, dz = f.z - p.z; return dx * dx + dz * dz <= AOI2; });
    const payload: S2CEvents['s2c:tick'] = { serverTime: now, tick: world.tickCount, players, npcs, monsters, fx };
    world.sink.toPlayer(p.id, 's2c:tick', payload);
    if (p.selfDirty && now - Number(p.flags._selfAt ?? 0) > 150) { p.flags._selfAt = now; world.sendSelf(p); }
  }
}

export function runTick(world: World, dt: number): void {
  const now = world.now();
  world.tickCount++;
  for (const p of world.players.values()) if (p.online) processPlayer(world, p, dt, now);
  updateMonsters(world, dt);
  updateNpcs(world, dt);
  if (now - world.lastSlowAt >= 1000) {
    world.lastSlowAt = now;
    for (const p of world.players.values()) if (p.online) slowPlayer(world, p, now);
    slowWorld(world, now);
  }
  emitSnapshots(world, now);
  if (now - world.lastClockAt >= 10_000) { world.lastClockAt = now; world.mutation({ clock: world.clock() }); }
  if (now - world.lastEconomyAt >= 60_000) { world.lastEconomyAt = now; economyTick(world); }
  if (now - world.lastFlushAt >= 5000) world.flush();
}
