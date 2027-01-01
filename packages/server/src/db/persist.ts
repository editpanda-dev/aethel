// 인메모리 권위 상태 ↔ SQLite 영속화 (Drizzle)
import { desc, eq } from 'drizzle-orm';
import { FACTION_BY_ID, ZONE_BY_ID, type ClassRecord, type FactionState, type MonumentState, type QuestState, type RumorRecord, type WorldEventRecord, type ZoneId, type ZoneState } from '@aethel/shared';
import type { NpcEntity, PlayerEntity } from '../engine/types';
import type { DbHandle } from './client';
import * as t from './schema';

const PLAYER_STATE_KEYS = [
  'hp', 'maxHp', 'mp', 'maxMp', 'stamina', 'maxStamina', 'className', 'title', 'weaponVisual', 'weaponItemId', 'level', 'xp', 'stats', 'statProgress',
  'statBonuses', 'inventory', 'ledger', 'tags', 'activityScore', 'skills', 'passiveName', 'passiveDesc', 'proficiency', 'isNew', 'flags', 'buffs',
] as const;

export type PlayerRow = typeof t.players.$inferSelect;
export type NpcRow = typeof t.npcs.$inferSelect;
export interface RelRow { npcId: string; playerId: string; trust: number; fear: number; interactions: number }

export class Persistence {
  constructor(private h: DbHandle) {}
  private get db() { return this.h.db; }
  get open(): boolean { return this.h.sqlite.open; }

  loadZones(): ZoneState[] {
    return this.db.select().from(t.zones).all().map((r) => {
      const def = ZONE_BY_ID[r.id as ZoneId];
      return { id: r.id as ZoneId, name: r.name, x: def.x, z: def.z, radius: def.radius, security: r.security, prosperity: r.prosperity, controllingFactionId: r.controllingFactionId as ZoneState['controllingFactionId'], flags: JSON.parse(r.flags), priceIndex: r.priceIndex };
    });
  }
  loadFactions(): FactionState[] {
    return this.db.select().from(t.factions).all().map((r) => ({ id: r.id as FactionState['id'], name: r.name, color: r.color, creed: r.creed ?? FACTION_BY_ID[r.id]?.creed ?? '', influence: r.influence, treasury: r.treasury }));
  }
  loadNpcRows(): NpcRow[] { return this.db.select().from(t.npcs).all(); }
  loadRelationships(): RelRow[] { return this.db.select().from(t.npcRelationships).all(); }
  loadClasses(): ClassRecord[] {
    return this.db.select().from(t.classes).all().map((r) => ({ ...(JSON.parse(r.data) as ClassRecord), holders: JSON.parse(r.holders) as string[], maxHolders: r.maxHolders, isEmergent: r.isEmergent }));
  }
  loadQuests(): QuestState[] {
    return this.db.select().from(t.quests).all().map((r) => {
      const d = JSON.parse(r.data);
      return {
        id: r.id, templateId: r.templateId, giverNpcId: r.giverNpcId, giverName: d.giverName ?? '', title: d.title, description: d.description, objective: d.objective,
        progress: r.progress, rewardGold: d.rewardGold ?? 0, rewardItemId: d.rewardItemId, rewardTrust: d.rewardTrust ?? 10,
        status: r.status as QuestState['status'], playerId: r.playerId ?? undefined, dynamic: !!d.dynamic, createdAt: r.createdAt,
      };
    });
  }
  loadMonuments(): MonumentState[] {
    return this.db.select().from(t.monuments).all().map((r) => ({ ...r, motif: r.motif as MonumentState['motif'], zoneId: r.zoneId as ZoneId }));
  }
  loadEvents(limit: number): WorldEventRecord[] {
    return this.db.select().from(t.worldEvents).orderBy(desc(t.worldEvents.timestamp)).limit(limit).all().reverse().map((r) => ({ ...r, zoneId: (r.zoneId ?? undefined) as ZoneId | undefined }));
  }
  loadRumors(limit: number): RumorRecord[] {
    return this.db.select().from(t.rumors).orderBy(desc(t.rumors.timestamp)).limit(limit).all().reverse().map((r) => ({ ...r, zoneId: (r.zoneId ?? undefined) as ZoneId | undefined }));
  }
  loadPlayerByName(name: string): PlayerRow | undefined { return this.db.select().from(t.players).where(eq(t.players.name, name)).get(); }
  countRows(table: string): number { return (this.h.sqlite.prepare(`SELECT COUNT(*) AS c FROM ${table}`).get() as { c: number }).c; }

  savePlayer(p: PlayerEntity, now: number): void {
    const state: Record<string, unknown> = {};
    for (const k of PLAYER_STATE_KEYS) state[k] = p[k];
    const row = { id: p.id, name: p.name, reconnectToken: p.token, zoneId: p.zoneId, x: p.x, z: p.z, rotY: p.rotY, classId: p.classId, gold: p.gold, bounty: p.bounty, jailedUntil: p.jailedUntil, state: JSON.stringify(state), createdAt: p.createdAt, updatedAt: now };
    this.db.insert(t.players).values(row).onConflictDoUpdate({ target: t.players.id, set: { ...row, id: undefined, createdAt: undefined } as never }).run();
  }
  saveNpc(n: NpcEntity, now: number): void {
    const row = { id: n.id, name: n.name, role: n.role, factionId: n.factionId, homeZoneId: n.homeZone, zoneId: n.zoneId, x: n.x, z: n.z, hp: Math.round(n.hp), maxHp: n.maxHp, alive: n.alive, gold: Math.round(n.gold), drives: JSON.stringify(n.drives), memory: n.memory, goal: n.goal, shop: JSON.stringify(n.shop), state: JSON.stringify(n.state), updatedAt: now };
    this.db.insert(t.npcs).values(row).onConflictDoUpdate({ target: t.npcs.id, set: { ...row, id: undefined } as never }).run();
  }
  saveRel(r: RelRow, now: number): void {
    const row = { ...r, updatedAt: now };
    this.db.insert(t.npcRelationships).values(row).onConflictDoUpdate({ target: [t.npcRelationships.npcId, t.npcRelationships.playerId], set: { trust: r.trust, fear: r.fear, interactions: r.interactions, updatedAt: now } }).run();
  }
  saveZone(z: ZoneState): void {
    this.db.update(t.zones).set({ security: z.security, prosperity: z.prosperity, controllingFactionId: z.controllingFactionId, flags: JSON.stringify(z.flags), priceIndex: z.priceIndex }).where(eq(t.zones.id, z.id)).run();
  }
  saveFaction(f: FactionState): void { this.db.update(t.factions).set({ influence: f.influence, treasury: Math.round(f.treasury) }).where(eq(t.factions.id, f.id)).run(); }
  saveClass(c: ClassRecord, now: number): void {
    const row = { id: c.id, name: c.name, maxHolders: c.maxHolders, isEmergent: c.isEmergent, holders: JSON.stringify(c.holders), data: JSON.stringify(c), createdAt: now };
    this.db.insert(t.classes).values(row).onConflictDoUpdate({ target: t.classes.id, set: { holders: row.holders, data: row.data, maxHolders: row.maxHolders } }).run();
  }
  saveQuest(q: QuestState): void {
    const data = JSON.stringify({ giverName: q.giverName, title: q.title, description: q.description, objective: q.objective, rewardGold: q.rewardGold, rewardItemId: q.rewardItemId, rewardTrust: q.rewardTrust, dynamic: q.dynamic });
    const row = { id: q.id, templateId: q.templateId, giverNpcId: q.giverNpcId, playerId: q.playerId ?? null, status: q.status, progress: q.progress, data, createdAt: q.createdAt };
    this.db.insert(t.quests).values(row).onConflictDoUpdate({ target: t.quests.id, set: { status: q.status, progress: q.progress, data } }).run();
  }
  insertMonument(m: MonumentState): void { this.db.insert(t.monuments).values(m).onConflictDoNothing().run(); }
  insertEvent(e: WorldEventRecord): void { this.db.insert(t.worldEvents).values({ ...e, zoneId: e.zoneId ?? null }).onConflictDoNothing().run(); }
  insertRumor(r: RumorRecord): void { this.db.insert(t.rumors).values({ ...r, zoneId: r.zoneId ?? null }).onConflictDoNothing().run(); }
  transaction(fn: () => void): void { this.h.sqlite.transaction(fn)(); }
}
