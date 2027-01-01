import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import * as schema from './schema';

export type Db = BetterSQLite3Database<typeof schema>;
export interface DbHandle { sqlite: Database.Database; db: Db; path: string; close(): void }

const DDL = `
CREATE TABLE IF NOT EXISTS players (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, reconnect_token TEXT NOT NULL, zone_id TEXT NOT NULL, x REAL NOT NULL, z REAL NOT NULL, rot_y REAL NOT NULL DEFAULT 0, class_id TEXT NOT NULL DEFAULT 'wanderer', gold INTEGER NOT NULL DEFAULT 0, bounty INTEGER NOT NULL DEFAULT 0, jailed_until INTEGER NOT NULL DEFAULT 0, state TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS npcs (id TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL, faction_id TEXT NOT NULL, home_zone_id TEXT NOT NULL, zone_id TEXT NOT NULL, x REAL NOT NULL, z REAL NOT NULL, hp INTEGER NOT NULL, max_hp INTEGER NOT NULL, alive INTEGER NOT NULL DEFAULT 1, gold INTEGER NOT NULL DEFAULT 0, drives TEXT NOT NULL, memory TEXT NOT NULL DEFAULT '', goal TEXT NOT NULL DEFAULT '', shop TEXT NOT NULL DEFAULT '[]', state TEXT NOT NULL DEFAULT '{}', updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS npc_relationships (npc_id TEXT NOT NULL, player_id TEXT NOT NULL, trust REAL NOT NULL DEFAULT 0, fear REAL NOT NULL DEFAULT 0, interactions INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL, PRIMARY KEY (npc_id, player_id));
CREATE TABLE IF NOT EXISTS zones (id TEXT PRIMARY KEY, name TEXT NOT NULL, security REAL NOT NULL, prosperity REAL NOT NULL, controlling_faction_id TEXT NOT NULL, flags TEXT NOT NULL DEFAULT '{}', price_index REAL NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS factions (id TEXT PRIMARY KEY, name TEXT NOT NULL, color TEXT NOT NULL, creed TEXT NOT NULL, influence REAL NOT NULL, treasury INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS classes (id TEXT PRIMARY KEY, name TEXT NOT NULL, max_holders INTEGER NOT NULL, is_emergent INTEGER NOT NULL DEFAULT 0, holders TEXT NOT NULL DEFAULT '[]', data TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS quests (id TEXT PRIMARY KEY, template_id TEXT NOT NULL, giver_npc_id TEXT NOT NULL, player_id TEXT, status TEXT NOT NULL, progress INTEGER NOT NULL DEFAULT 0, data TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS monuments (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, owner_name TEXT NOT NULL, title TEXT NOT NULL, motif TEXT NOT NULL, material_item_id TEXT NOT NULL, grade INTEGER NOT NULL, quality REAL NOT NULL, masterpiece INTEGER NOT NULL DEFAULT 0, zone_id TEXT NOT NULL, x REAL NOT NULL, y REAL NOT NULL, z REAL NOT NULL, rot_y REAL NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS world_events (id TEXT PRIMARY KEY, kind TEXT NOT NULL, zone_id TEXT, actor_name TEXT NOT NULL, text TEXT NOT NULL, importance INTEGER NOT NULL DEFAULT 1, timestamp INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS rumors (id TEXT PRIMARY KEY, text TEXT NOT NULL, source_name TEXT NOT NULL, zone_id TEXT, truthful INTEGER NOT NULL DEFAULT 1, timestamp INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_events_time ON world_events(timestamp);
CREATE INDEX IF NOT EXISTS idx_rumors_time ON rumors(timestamp);
CREATE INDEX IF NOT EXISTS idx_quests_player ON quests(player_id);
`;

export function openDatabase(path: string): DbHandle {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const sqlite = new Database(path);
  if (path !== ':memory:') sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('synchronous = NORMAL');
  sqlite.exec(DDL);
  const db = drizzle(sqlite, { schema });
  return { sqlite, db, path, close: () => { if (sqlite.open) sqlite.close(); } };
}
