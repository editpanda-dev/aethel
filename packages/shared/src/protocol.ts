// ─────────────────────────────────────────────────────────────────────────────
// AETHEL 고정 계약: 엔티티 & WebSocket 프로토콜 타입 (서버·클라이언트 단일 소스)
// Unreal/Unity 등 다른 클라이언트도 이 파일의 이벤트 이름·필드만 지키면 무수정 접속된다.
// ─────────────────────────────────────────────────────────────────────────────

export type ZoneId =
  | 'astrolabe_plaza' | 'forge_ward' | 'vanguard_grounds' | 'mistveil_alley'
  | 'birchwood' | 'sunken_ruins' | 'frontier_wharf';

export type FactionId =
  | 'faction_wardens' | 'faction_scales' | 'faction_watchers' | 'faction_mistveil';

export type AstralPhase = 'new' | 'ascendant' | 'astral_full' | 'waning' | 'eclipse';
export type StatKey = 'str' | 'agi' | 'int' | 'wis' | 'luk' | 'art' | 'fame' | 'infamy';
export type AnimState = 'idle' | 'walk' | 'run' | 'attack' | 'dodge' | 'craft' | 'cast' | 'dead' | 'jailed';
export type DaySegment = 'day' | 'dusk' | 'night' | 'dawn';
export type MonsterKind = 'wolf' | 'raider' | 'golem' | 'wraith' | 'eclipse_warden';
export type MonumentMotif = 'obelisk' | 'statue' | 'astrolabe' | 'tree' | 'blade' | 'beast';
export type InputAction = 'attack' | 'dodge' | 'skill1' | 'skill2' | 'tool' | 'interact' | 'potion';
export type ChatChannel = 'zone' | 'global' | 'rumor' | 'combat' | 'system';
export type ActionOutcome = 'critical_success' | 'success' | 'partial' | 'failure' | 'catastrophe' | 'nullified';
export type FxKind =
  | 'slash' | 'hit' | 'spark' | 'craft' | 'blood' | 'aura' | 'awakening'
  | 'dodge' | 'heal' | 'smoke' | 'levelup' | 'gather' | 'telegraph' | 'coin' | 'whistle' | 'skill';

export interface PlayerSnapshot {
  id: string; name: string; zoneId: ZoneId;
  x: number; y: number; z: number; rotY: number;
  hp: number; maxHp: number; mp: number; maxMp: number; stamina: number; maxStamina: number;
  gold: number; bounty: number; jailedUntil: number;
  classId: string; className: string; title: string;
  anim: AnimState; weaponVisual: string; resolvingAction: boolean;
  lastProcessedSeq?: number;
}

export interface NpcSnapshot {
  id: string; name: string; role: string; factionId: FactionId | 'neutral';
  zoneId: ZoneId; x: number; y: number; z: number; rotY: number;
  hp: number; maxHp: number; alive: boolean; anim: AnimState;
  emotion: string; speechBubble?: string; hasQuestForPlayer?: boolean;
}

export interface MonsterSnapshot {
  id: string; kind: MonsterKind;
  zoneId: ZoneId; x: number; y: number; z: number; rotY: number;
  hp: number; maxHp: number; anim: AnimState; isBoss: boolean;
}

export interface WorldClockState {
  serverTime: number; day: number; timeOfDay: number; segment: DaySegment;
  astralPhase: AstralPhase; eclipseUntil: number; dayLengthMs: number;
}

export interface ZoneState {
  id: ZoneId; name: string; x: number; z: number; radius: number;
  security: number; prosperity: number;
  controllingFactionId: FactionId | 'neutral';
  flags: Record<string, boolean | number | string>;
  priceIndex: number;
}

export interface FactionState {
  id: FactionId; name: string; color: string; creed: string; influence: number; treasury: number;
}

export interface MonumentState {
  id: string; ownerId: string; ownerName: string; title: string;
  motif: MonumentMotif; materialItemId: string; grade: number; quality: number; masterpiece: boolean;
  zoneId: ZoneId; x: number; y: number; z: number; rotY: number; createdAt: number;
}

export type QuestObjectiveType = 'kill' | 'gather' | 'deliver' | 'dummy_hits' | 'talk' | 'pay' | 'craft' | 'explore';
export interface QuestObjective { type: QuestObjectiveType; target: string; targetName: string; count: number }
export interface QuestState {
  id: string; templateId: string; giverNpcId: string; giverName: string; title: string; description: string;
  objective: QuestObjective; progress: number;
  rewardGold: number; rewardItemId?: string; rewardTrust: number;
  status: 'open' | 'active' | 'completed' | 'failed'; playerId?: string; dynamic: boolean; createdAt: number;
}

export interface WorldEventRecord {
  id: string; kind: string; zoneId?: ZoneId; actorName: string; text: string; timestamp: number; importance: number;
}
export interface RumorRecord {
  id: string; text: string; sourceName: string; zoneId?: ZoneId; truthful: boolean; timestamp: number;
}

export interface ShopItem {
  itemId: string; name: string; desc: string; kind: string; price: number; sellPrice: number; stock: number; forbidden: boolean;
}

export type SkillKind = 'melee' | 'aoe' | 'ranged' | 'buff' | 'heal' | 'dash';
export interface SkillDef {
  id: string; name: string; desc: string; kind: SkillKind;
  damageMultiplier: number; cooldownSec: number; mpCost: number; range: number; radius: number; color: string;
}

export interface ClassRecord {
  id: string; name: string; lore: string; hint: string;
  maxHolders: number; holders: string[]; isEmergent: boolean;
  passiveName: string; passiveDesc: string;
  statBonuses: Partial<Record<StatKey, number>>;
  skills: SkillDef[]; weaponVisual: string; auraColor: string;
}

export interface InventoryEntry { itemId: string; qty: number }
export interface BuffState { id: string; name: string; until: number; desc: string }
export type ProficiencyKey = 'combat' | 'craft' | 'gather' | 'trade' | 'stealth' | 'lore';

export interface PlayerFullState extends PlayerSnapshot {
  level: number; xp: number; xpNext: number;
  stats: Record<StatKey, number>;
  statBonuses: Partial<Record<StatKey, number>>;
  inventory: InventoryEntry[];
  ledger: Record<string, number>;
  tags: Record<string, number>;
  activityScore: number;
  skills: SkillDef[];
  passiveName: string; passiveDesc: string;
  cooldowns: Record<string, number>;
  buffs: BuffState[];
  proficiency: Record<ProficiencyKey, number>;
  relationships: Record<string, { trust: number; fear: number }>;
  isNew: boolean;
}

export interface TickFx {
  kind: FxKind; x: number; y: number; z: number; color?: string; text?: string; targetId?: string; sourceId?: string; radius?: number;
}

export interface OnboardingChip { label: string; text: string; targetId?: string }

// Client -> Server
export interface C2SEvents {
  'c2s:auth': { name: string; reconnectToken?: string };
  'c2s:input': { seq: number; dt: number; moveX: number; moveZ: number; rotY: number; sprint: boolean; action?: InputAction; targetId?: string };
  'c2s:chat': { channel: 'zone' | 'global'; text: string };
  'c2s:free_action': { requestId: string; text: string; targetId?: string };
  'c2s:npc_talk': { npcId: string; message: string };
  'c2s:npc_trade': { npcId: string; mode: 'buy' | 'sell' | 'gift'; itemId: string; qty: number };
  'c2s:quest_accept': { questId: string };
  'c2s:craft_monument': { motif: string; materialItemId: string; title: string; placeInWorld: boolean };
  // 확장(선택 구현): 소비 아이템 직접 사용
  'c2s:use_item': { itemId: string };
}

// Server -> Client
export interface S2CEvents {
  's2c:init': {
    reconnectToken: string; self: PlayerFullState; worldClock: WorldClockState;
    zones: ZoneState[]; factions: FactionState[]; players: PlayerSnapshot[];
    npcs: NpcSnapshot[]; monsters: MonsterSnapshot[]; monuments: MonumentState[];
    activeQuests: QuestState[]; recentChronicle: WorldEventRecord[]; recentRumors: RumorRecord[];
    classes: ClassRecord[]; onboardingChips: OnboardingChip[];
  };
  's2c:tick': {
    serverTime: number; tick: number;
    players: PlayerSnapshot[]; npcs: NpcSnapshot[]; monsters: MonsterSnapshot[];
    fx: TickFx[];
  };
  's2c:action_result': { requestId: string; outcome: string; narrative: string; statDeltas: Partial<Record<StatKey, number>>; goldDelta: number; rumor?: string };
  's2c:npc_reply': { npcId: string; reply: string; emotion: string; trust: number; fear: number; toolEffects: string[]; shopItems: ShopItem[]; offeredQuest?: QuestState };
  's2c:world_mutation': { zones?: ZoneState[]; factions?: FactionState[]; newMonument?: MonumentState; clock?: WorldClockState; classes?: ClassRecord[] };
  's2c:class_awakening': { playerId: string; playerName: string; classData: ClassRecord; isEmergent: boolean; proclamation: string };
  's2c:chronicle': { event: WorldEventRecord };
  's2c:chat': { channel: ChatChannel; sender: string; text: string; timestamp: number };
  // 확장: 무거운 자기 상태(인벤토리·원장·퀘스트)는 변경 시에만 전송
  's2c:self': { self: PlayerFullState; activeQuests: QuestState[]; onboardingChips?: OnboardingChip[] };
  's2c:error': { code: string; message: string };
}

export type C2SEventName = keyof C2SEvents;
export type S2CEventName = keyof S2CEvents;
