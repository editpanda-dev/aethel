import type {
  AnimState, BuffState, C2SEvents, FactionId, MonsterKind, MonsterDef, MoveState, PlayerFullState, ProficiencyKey,
  S2CEvents, SkillDef, StatKey, ZoneId,
} from '@aethel/shared';
import type { Drives, ShopEntry } from '../npc/personas';

export type InputMsg = C2SEvents['c2s:input'];

export interface PlayerEntity {
  id: string; name: string; token: string; online: boolean;
  zoneId: ZoneId; x: number; y: number; z: number; rotY: number;
  hp: number; maxHp: number; mp: number; maxMp: number; stamina: number; maxStamina: number;
  gold: number; bounty: number; jailedUntil: number;
  classId: string; className: string; title: string;
  anim: AnimState; animUntil: number; weaponVisual: string; weaponItemId: string; resolvingAction: boolean;
  level: number; xp: number;
  stats: Record<StatKey, number>; statProgress: Record<string, number>; statBonuses: Partial<Record<StatKey, number>>;
  inventory: Record<string, number>;
  ledger: Record<string, number>; tags: Record<string, number>; activityScore: number;
  skills: SkillDef[]; passiveName: string; passiveDesc: string;
  cooldowns: Record<string, number>; buffs: BuffState[];
  proficiency: Record<ProficiencyKey, number>;
  isNew: boolean; createdAt: number; flags: Record<string, number | boolean | string>;
  // ── 런타임(비영속) ──
  move: MoveState; inputQueue: InputMsg[]; lastSeq: number; inputBudget: number;
  dirty: boolean; selfDirty: boolean; deadUntil: number; lastCombatAt: number; wasLowHp: boolean;
  lastFreeActionAt: number; lastChatAt: number; lastAwakenCheckAt: number; pendingActions: number; lastGatherAt: Record<string, number>;
}

export interface NpcEntity {
  id: string; name: string; role: string; factionId: FactionId | 'neutral';
  homeZone: ZoneId; zoneId: ZoneId; x: number; y: number; z: number; rotY: number;
  hp: number; maxHp: number; alive: boolean; anim: AnimState; animUntil: number;
  emotion: string; speechBubble?: string; bubbleUntil: number;
  gold: number; drives: Drives; memory: string; goal: string;
  shop: ShopEntry[]; isMerchant: boolean; guard: boolean; combat: number;
  state: Record<string, number | boolean | string>;
  persistent: boolean; dirty: boolean;
  // 런타임
  home: { x: number; z: number }; alt?: { x: number; z: number };
  path: Array<{ x: number; z: number }>; nextL0At: number; nextReflectAt: number; respawnAt: number;
  stuckT: number; busyUntil: number; lastX: number; lastZ: number; pendingEvents: string[]; atAlt: boolean;
}

export interface MonsterEntity {
  id: string; kind: MonsterKind; def: MonsterDef; zoneId: ZoneId;
  spawnX: number; spawnZ: number; x: number; y: number; z: number; rotY: number;
  hp: number; maxHp: number; anim: AnimState; animUntil: number;
  state: 'idle' | 'chase' | 'return' | 'dead';
  targetId?: string; nextAttackAt: number; respawnAt: number; nextWanderAt: number;
  wanderX: number; wanderZ: number; damageBy: Map<string, number>; slamAt: number; empowered: boolean;
}

export interface OutSink {
  toPlayer<E extends keyof S2CEvents>(playerId: string, event: E, payload: S2CEvents[E]): void;
  broadcast<E extends keyof S2CEvents>(event: E, payload: S2CEvents[E]): void;
}

export type FullState = PlayerFullState;
