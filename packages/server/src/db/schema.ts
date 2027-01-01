// [고정 계약] SQLite + Drizzle 10개 테이블
import { sqliteTable, text, integer, real, primaryKey } from 'drizzle-orm/sqlite-core';

export const players = sqliteTable('players', {
  id: text('id').primaryKey(),
  name: text('name').notNull().unique(),
  reconnectToken: text('reconnect_token').notNull(),
  zoneId: text('zone_id').notNull(),
  x: real('x').notNull(), z: real('z').notNull(), rotY: real('rot_y').notNull().default(0),
  classId: text('class_id').notNull().default('wanderer'),
  gold: integer('gold').notNull().default(0),
  bounty: integer('bounty').notNull().default(0),
  jailedUntil: integer('jailed_until').notNull().default(0),
  state: text('state').notNull(), // 인벤토리·행동원장·스탯·스킬 등 전체 상태 JSON
  createdAt: integer('created_at').notNull(), updatedAt: integer('updated_at').notNull(),
});

export const npcs = sqliteTable('npcs', {
  id: text('id').primaryKey(),
  name: text('name').notNull(), role: text('role').notNull(), factionId: text('faction_id').notNull(),
  homeZoneId: text('home_zone_id').notNull(), zoneId: text('zone_id').notNull(),
  x: real('x').notNull(), z: real('z').notNull(),
  hp: integer('hp').notNull(), maxHp: integer('max_hp').notNull(), alive: integer('alive', { mode: 'boolean' }).notNull().default(true),
  gold: integer('gold').notNull().default(0),
  drives: text('drives').notNull(), memory: text('memory').notNull().default(''), goal: text('goal').notNull().default(''),
  shop: text('shop').notNull().default('[]'), state: text('state').notNull().default('{}'),
  updatedAt: integer('updated_at').notNull(),
});

export const npcRelationships = sqliteTable('npc_relationships', {
  npcId: text('npc_id').notNull(), playerId: text('player_id').notNull(),
  trust: real('trust').notNull().default(0), fear: real('fear').notNull().default(0),
  interactions: integer('interactions').notNull().default(0), updatedAt: integer('updated_at').notNull(),
}, (t) => [primaryKey({ columns: [t.npcId, t.playerId] })]);

export const zones = sqliteTable('zones', {
  id: text('id').primaryKey(), name: text('name').notNull(),
  security: real('security').notNull(), prosperity: real('prosperity').notNull(),
  controllingFactionId: text('controlling_faction_id').notNull(),
  flags: text('flags').notNull().default('{}'), priceIndex: real('price_index').notNull().default(1),
});

export const factions = sqliteTable('factions', {
  id: text('id').primaryKey(), name: text('name').notNull(), color: text('color').notNull(), creed: text('creed').notNull(),
  influence: real('influence').notNull(), treasury: integer('treasury').notNull(),
});

export const classes = sqliteTable('classes', {
  id: text('id').primaryKey(), name: text('name').notNull(),
  maxHolders: integer('max_holders').notNull(), isEmergent: integer('is_emergent', { mode: 'boolean' }).notNull().default(false),
  holders: text('holders').notNull().default('[]'), data: text('data').notNull(), createdAt: integer('created_at').notNull(),
});

export const quests = sqliteTable('quests', {
  id: text('id').primaryKey(), templateId: text('template_id').notNull(), giverNpcId: text('giver_npc_id').notNull(),
  playerId: text('player_id'), status: text('status').notNull(), progress: integer('progress').notNull().default(0),
  data: text('data').notNull(), createdAt: integer('created_at').notNull(),
});

export const monuments = sqliteTable('monuments', {
  id: text('id').primaryKey(), ownerId: text('owner_id').notNull(), ownerName: text('owner_name').notNull(), title: text('title').notNull(),
  motif: text('motif').notNull(), materialItemId: text('material_item_id').notNull(), grade: integer('grade').notNull(), quality: real('quality').notNull(),
  masterpiece: integer('masterpiece', { mode: 'boolean' }).notNull().default(false),
  zoneId: text('zone_id').notNull(), x: real('x').notNull(), y: real('y').notNull(), z: real('z').notNull(), rotY: real('rot_y').notNull(),
  createdAt: integer('created_at').notNull(),
});

export const worldEvents = sqliteTable('world_events', {
  id: text('id').primaryKey(), kind: text('kind').notNull(), zoneId: text('zone_id'), actorName: text('actor_name').notNull(),
  text: text('text').notNull(), importance: integer('importance').notNull().default(1), timestamp: integer('timestamp').notNull(),
});

export const rumors = sqliteTable('rumors', {
  id: text('id').primaryKey(), text: text('text').notNull(), sourceName: text('source_name').notNull(), zoneId: text('zone_id'),
  truthful: integer('truthful', { mode: 'boolean' }).notNull().default(true), timestamp: integer('timestamp').notNull(),
});

export const TABLE_NAMES = ['players', 'npcs', 'npc_relationships', 'zones', 'factions', 'classes', 'quests', 'monuments', 'world_events', 'rumors'] as const;
