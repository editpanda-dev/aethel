import type { FactionId, MonsterKind, MonumentMotif, SkillDef, StatKey, ZoneId } from './protocol';

// ── 시간·네트워크 ──────────────────────────────────────────────────────────
export const TICK_RATE = 20;
export const TICK_MS = 1000 / TICK_RATE;
export const INTERP_DELAY_MS = 100;
export const AOI_RADIUS = 110;
export const DAY_LENGTH_MS = 12 * 60 * 1000; // 현실 12분 = 게임 1일
export const DAY_SEGMENTS = { day: 6 / 12, dusk: 1 / 12, night: 4 / 12, dawn: 1 / 12 } as const;
export const ASTRAL_CYCLE: Array<'new' | 'ascendant' | 'astral_full' | 'waning'> = ['new', 'ascendant', 'astral_full', 'waning'];
export const ECLIPSE_DURATION_MS = 3 * 60 * 1000;

// ── 이동·전투 수치 ─────────────────────────────────────────────────────────
export const WORLD_HALF = 260;
export const WATER_LEVEL = -1.2;
export const PLAYER_RADIUS = 0.6;
export const WALK_SPEED = 6.2;
export const SPRINT_SPEED = 10.2;
export const DODGE_SPEED = 15;
export const DODGE_DURATION = 0.32;
export const DODGE_COOLDOWN = 0.9;
export const DODGE_STAMINA = 22;
export const SPRINT_STAMINA_PER_SEC = 9;
export const ATTACK_COOLDOWN = 0.48;
export const ATTACK_RANGE = 3.3;
export const ATTACK_ARC_COS = 0.2; // 정면 약 ±78°
export const INTERACT_RANGE = 4.2;
export const TALK_RANGE = 7;
export const TOOL_RANGE = 15; // 하네스 근접 거래·공격 반경
export const HITSTOP_MS = 40;
export const CURRENCY = 'CR';

export const SPAWN_POINT = { x: 0, z: 11.5, rotY: Math.PI } as const;
export const JAIL_CELL = { x: -20, z: 38 } as const;
export const SEWER_EXIT = { x: 33, z: 117 } as const;
export const DUEL_RING = { x: -106, z: -14, radius: 9 } as const;
export const TEMPLE_CENTER = { x: 20, z: -160, sanctuary: 18 } as const;

// ── 구역 ───────────────────────────────────────────────────────────────────
export interface ZoneDef { id: ZoneId; name: string; x: number; z: number; radius: number; security: number; prosperity: number; faction: FactionId | 'neutral'; blurb: string }
export const ZONE_DEFS: ZoneDef[] = [
  { id: 'astrolabe_plaza', name: '성좌 광장 지구', x: 0, z: 0, radius: 55, security: 85, prosperity: 75, faction: 'faction_wardens', blurb: '황동 성좌 시계탑이 하늘의 위상을 새기는 발드헤임의 심장.' },
  { id: 'forge_ward', name: '철과 불꽃의 장인구', x: 95, z: 0, radius: 50, security: 75, prosperity: 85, faction: 'faction_scales', blurb: '용광로의 숨결과 각인 정 소리가 끊이지 않는 장인들의 거리.' },
  { id: 'vanguard_grounds', name: '검무 훈련장 & 병영', x: -95, z: 0, radius: 45, security: 90, prosperity: 60, faction: 'faction_wardens', blurb: '목인과 결투장, 그리고 말없는 교관이 지키는 수련의 땅.' },
  { id: 'mistveil_alley', name: '안개 낀 뒷골목 & 암시장', x: 0, z: 100, radius: 45, security: 15, prosperity: 55, faction: 'faction_mistveil', blurb: '붉은 등불 아래 소문과 장물이 값을 얻는 곳.' },
  { id: 'birchwood', name: '속삭이는 자작나무 숲', x: -110, z: -125, radius: 70, security: 10, prosperity: 30, faction: 'neutral', blurb: '흰 나무껍질 사이로 늑대의 눈과 약초의 빛이 스친다.' },
  { id: 'sunken_ruins', name: '성좌의 침몰 유적', x: 20, z: -155, radius: 60, security: 5, prosperity: 20, faction: 'faction_watchers', blurb: '가라앉은 신전 위로 성좌 룬 고리가 아직도 돈다.' },
  { id: 'frontier_wharf', name: '변경 항구 & 상단 야영지', x: 135, z: 110, radius: 55, security: 45, prosperity: 70, faction: 'faction_scales', blurb: '강 건너 대륙의 향신료와 소문이 함께 내리는 부두.' },
];
export const ZONE_BY_ID: Record<ZoneId, ZoneDef> = Object.fromEntries(ZONE_DEFS.map((z) => [z.id, z])) as Record<ZoneId, ZoneDef>;

/** 좌표 → 구역. 어떤 원에도 속하지 않으면 가장 가까운 구역(심리스 경계). 성벽 안(±52)은 항상 광장. */
export function zoneAt(x: number, z: number): ZoneId {
  if (Math.abs(x) <= 52 && Math.abs(z) <= 52) return 'astrolabe_plaza';
  let best: ZoneId = 'astrolabe_plaza';
  let bestScore = Infinity;
  for (const zd of ZONE_DEFS) {
    const d = Math.hypot(x - zd.x, z - zd.z) - zd.radius;
    if (d < bestScore) { bestScore = d; best = zd.id; }
  }
  return best;
}

// ── 세력 ───────────────────────────────────────────────────────────────────
export interface FactionDef { id: FactionId; name: string; color: string; creed: string; influence: number; treasury: number }
export const FACTION_DEFS: FactionDef[] = [
  { id: 'faction_wardens', name: '발드헤임 수호령', color: '#2d5a88', creed: '질서·치안·세금·감옥', influence: 40, treasury: 5000 },
  { id: 'faction_scales', name: '황금저울 길드연합', color: '#c89b3c', creed: '무역·물가·채권·항구 교역', influence: 30, treasury: 9000 },
  { id: 'faction_watchers', name: '침묵의 관측자', color: '#6b3fa0', creed: '금지된 성좌 마력·성식 의식', influence: 15, treasury: 2500 },
  { id: 'faction_mistveil', name: '밤안개 결사', color: '#2f4f4f', creed: '암시장·소문 조작·탈옥 루트', influence: 15, treasury: 3500 },
];
export const FACTION_BY_ID: Record<string, FactionDef> = Object.fromEntries(FACTION_DEFS.map((f) => [f.id, f]));
export const NEUTRAL_COLOR = '#8a8f98';
export function factionColor(id: string | undefined): string { return (id && FACTION_BY_ID[id]?.color) || NEUTRAL_COLOR; }

// ── 아이템 ─────────────────────────────────────────────────────────────────
export type ItemKind = 'material' | 'consumable' | 'tool' | 'weapon' | 'loot' | 'key' | 'artifact' | 'contraband';
export interface ItemDef { id: string; name: string; kind: ItemKind; basePrice: number; desc: string; grade?: number; forbidden?: boolean; weaponVisual?: string; attack?: number; color?: string }
export const ITEMS: Record<string, ItemDef> = Object.fromEntries(([
  { id: 'wood_birch', name: '자작나무 고목', kind: 'material', basePrice: 8, grade: 1, color: '#d9cdb4', desc: '결이 고운 흰 목재. 조각의 기본 재료.' },
  { id: 'stone_granite', name: '화강암 원석', kind: 'material', basePrice: 18, grade: 2, color: '#8d8f96', desc: '단단하고 무거운 변경의 돌.' },
  { id: 'ore_iron', name: '철광석', kind: 'material', basePrice: 22, desc: '브람의 용광로가 가장 좋아하는 먹이.' },
  { id: 'ingot_bronze', name: '청동 주괴', kind: 'material', basePrice: 60, grade: 3, color: '#b0803c', desc: '기념물과 종에 쓰이는 따뜻한 금속.' },
  { id: 'marble_astral', name: '성좌 대리석', kind: 'material', basePrice: 160, grade: 4, color: '#e9ecf7', desc: '달빛을 머금어 밤에 희미하게 빛난다.' },
  { id: 'obsidian_runed', name: '룬 흑요석', kind: 'material', basePrice: 320, grade: 5, color: '#241a3a', desc: '침몰 유적에서만 나오는, 스스로 속삭이는 돌.' },
  { id: 'herb_moonleaf', name: '달잎 약초', kind: 'material', basePrice: 10, desc: '밤이슬을 머금은 은빛 잎사귀.' },
  { id: 'rare_spice', name: '외대륙 향신료', kind: 'material', basePrice: 90, desc: '헨릭의 배가 실어 오는 붉은 가루.' },
  { id: 'starsilver', name: '별은 조각', kind: 'material', basePrice: 240, desc: '성좌가 만월일 때만 벼려지는 은.' },
  { id: 'potion_minor', name: '하급 회복약', kind: 'consumable', basePrice: 25, desc: 'HP 60 회복.' },
  { id: 'potion_stamina', name: '숨결의 물약', kind: 'consumable', basePrice: 20, desc: '기력 80 회복.' },
  { id: 'meal_stew', name: '은빛 술잔 스튜', kind: 'consumable', basePrice: 12, desc: '미라의 스튜. HP 35·MP 20 회복.' },
  { id: 'elixir_ashen', name: '잿빛 영약', kind: 'consumable', basePrice: 180, forbidden: true, desc: 'HP·MP 전부 회복. 대가로 악명이 스민다.' },
  { id: 'catalyst_forbidden', name: '금지된 촉매', kind: 'contraband', basePrice: 120, forbidden: true, desc: '관측자들이 탐내는 검은 결정.' },
  { id: 'poison_vial', name: '그림자 독병', kind: 'contraband', basePrice: 150, forbidden: true, desc: '암살 판정에 큰 보정을 준다.' },
  { id: 'lockpick', name: '락픽', kind: 'tool', basePrice: 40, forbidden: true, desc: '자물쇠와 철창 앞에서 쓸모 있다.' },
  { id: 'jail_key', name: '탈옥 열쇠', kind: 'key', basePrice: 220, forbidden: true, desc: '지하 감옥 하수도 문을 여는 위조 열쇠.' },
  { id: 'tool_chisel', name: '각인 정', kind: 'tool', basePrice: 30, weaponVisual: 'chisel', desc: '조각과 각인의 기본 도구.' },
  { id: 'weapon_wood_sword', name: '훈련용 목검', kind: 'weapon', basePrice: 5, attack: 0, weaponVisual: 'wood_sword', desc: '방랑자의 첫 무기.' },
  { id: 'weapon_iron_sword', name: '변경 철검', kind: 'weapon', basePrice: 140, attack: 6, weaponVisual: 'iron_sword', desc: '브람이 벼린 믿음직한 검.' },
  { id: 'weapon_astral_blade', name: '성좌 마력검', kind: 'weapon', basePrice: 900, attack: 16, weaponVisual: 'astral_blade', desc: '브람의 비전 단조. 날에 별빛이 흐른다.' },
  { id: 'wolf_pelt', name: '늑대 가죽', kind: 'loot', basePrice: 16, desc: '따뜻하고 질기다.' },
  { id: 'raider_badge', name: '약탈자 표식', kind: 'loot', basePrice: 28, desc: '알드릭이 현상금으로 바꿔 준다.' },
  { id: 'golem_core', name: '골렘 핵', kind: 'loot', basePrice: 110, desc: '아직 미약하게 고동치는 고대의 심장.' },
  { id: 'wraith_essence', name: '레이스 정수', kind: 'loot', basePrice: 95, forbidden: true, desc: '차갑게 타오르는 그림자.' },
  { id: 'eclipse_shard', name: '성식의 파편', kind: 'loot', basePrice: 600, desc: '성식 수호자가 남긴 붉은 별 조각.' },
  { id: 'stolen_goods', name: '장물 꾸러미', kind: 'contraband', basePrice: 70, forbidden: true, desc: '렌이라면 값을 쳐 준다.' },
  { id: 'masterwork_carving', name: '걸작 조각품', kind: 'artifact', basePrice: 400, desc: '만월의 밤에 깎아낸, 숨이 깃든 조각.' },
  { id: 'carving', name: '나무 조각품', kind: 'artifact', basePrice: 35, desc: '서툴지만 정성이 담긴 조각.' },
  { id: 'token_bloodline', name: '초대 수호령 혈통 증표', kind: 'artifact', basePrice: 0, desc: '토마스가 평생 숨겨 온 낡은 인장.' },
] as ItemDef[]).map((i) => [i.id, i]));
export function itemName(id: string): string { return ITEMS[id]?.name ?? id; }

export const MONUMENT_MOTIFS: Array<{ id: MonumentMotif; name: string; desc: string }> = [
  { id: 'obelisk', name: '성좌 오벨리스크', desc: '하늘을 찌르는 각인 기둥' },
  { id: 'statue', name: '방랑자 석상', desc: '검을 짚고 선 이름 없는 영웅' },
  { id: 'astrolabe', name: '혼천 고리', desc: '세 겹으로 도는 별의 고리' },
  { id: 'tree', name: '세계수 조각', desc: '가지마다 룬이 맺힌 나무' },
  { id: 'blade', name: '맹세의 검', desc: '대지에 꽂힌 거대한 검' },
  { id: 'beast', name: '수호 늑대상', desc: '달을 향해 울부짖는 늑대' },
];
export const MONUMENT_MATERIALS = ['wood_birch', 'stone_granite', 'ingot_bronze', 'marble_astral', 'obsidian_runed'] as const;

// ── 몬스터 ─────────────────────────────────────────────────────────────────
export interface MonsterDef { kind: MonsterKind; name: string; hp: number; damage: number; speed: number; aggro: number; attackRange: number; attackCd: number; xp: number; gold: [number, number]; loot: string; lootChance: number; radius: number; isBoss: boolean; respawnSec: number }
export const MONSTER_DEFS: Record<MonsterKind, MonsterDef> = {
  wolf: { kind: 'wolf', name: '숲 늑대', hp: 60, damage: 8, speed: 7.2, aggro: 14, attackRange: 2.2, attackCd: 1.3, xp: 14, gold: [2, 8], loot: 'wolf_pelt', lootChance: 0.7, radius: 0.7, isBoss: false, respawnSec: 35 },
  raider: { kind: 'raider', name: '약탈자', hp: 95, damage: 12, speed: 6.0, aggro: 16, attackRange: 2.6, attackCd: 1.5, xp: 22, gold: [10, 26], loot: 'raider_badge', lootChance: 0.8, radius: 0.6, isBoss: false, respawnSec: 50 },
  golem: { kind: 'golem', name: '고대 골렘', hp: 260, damage: 22, speed: 3.6, aggro: 13, attackRange: 3.4, attackCd: 2.2, xp: 60, gold: [20, 50], loot: 'golem_core', lootChance: 0.55, radius: 1.3, isBoss: false, respawnSec: 80 },
  wraith: { kind: 'wraith', name: '섀도우 레이스', hp: 140, damage: 18, speed: 6.6, aggro: 17, attackRange: 2.8, attackCd: 1.6, xp: 48, gold: [8, 30], loot: 'wraith_essence', lootChance: 0.5, radius: 0.7, isBoss: false, respawnSec: 70 },
  eclipse_warden: { kind: 'eclipse_warden', name: '성식 수호자', hp: 1400, damage: 34, speed: 4.4, aggro: 22, attackRange: 4.6, attackCd: 2.4, xp: 400, gold: [300, 500], loot: 'eclipse_shard', lootChance: 1, radius: 2.0, isBoss: true, respawnSec: 300 },
};

// ── 기본 스킬(방랑자) ──────────────────────────────────────────────────────
export const WANDERER_SKILLS: SkillDef[] = [
  { id: 'wanderer_heavy', name: '혼신의 일격', desc: '체중을 실은 내려치기. 160% 피해.', kind: 'melee', damageMultiplier: 1.6, cooldownSec: 5, mpCost: 8, range: 3.6, radius: 0, color: '#e8d9a8' },
  { id: 'wanderer_breath', name: '숨 고르기', desc: '호흡을 가다듬어 HP와 기력을 회복한다.', kind: 'heal', damageMultiplier: 0.8, cooldownSec: 14, mpCost: 12, range: 0, radius: 0, color: '#8fe0b0' },
];

export const STAT_LABELS: Record<StatKey, string> = { str: '근력', agi: '민첩', int: '지능', wis: '지혜', luk: '행운', art: '예술', fame: '명성', infamy: '악명' };
export const LEDGER_LABELS: Record<string, string> = {
  dummyHits: '목인 타격', combatWins: '전투 승리', duelWins: '결투 승리', monstersSlain: '몬스터 처치', criminalsSlain: '범죄자 처단', forestHunts: '숲 사냥',
  gathers: '채집', trades: '거래', tradeProfit: '누적 이익(CR)', crafts: '공예', nightFullCrafts: '만월 야간 공예', masterpieces: '걸작', forges: '단조', alchemy: '연금',
  forbiddenBrews: '금지 촉매 제조', rumorsBought: '소문 구매', rumorsSpread: '소문 유포', liesChangedNpc: '거짓으로 NPC 흔들기', ritualsJoined: '성식 의식',
  goodDeeds: '선행', tomasDeeds: '토마스에게 베푼 선행', bramSaved: '브람 구원', nearDeathSurvivals: '사선 생환', critSuccesses: '대성공', bossKills: '보스 격퇴',
  threatsRepelled: '위협 격퇴', thefts: '절도', assaults: '습격', arsons: '방화', bribes: '뇌물', jailbreaks: '탈옥', explores: '탐색', deaths: '죽음', jailed: '투옥',
};

// 창발 직업 & 파워 버짓 불변 규칙
export const EMERGENT_MIN_TAGS = 20;
export const EMERGENT_MIN_SCORE = 150;
export const POWER_BUDGET = { maxStatSum: 12, maxDamageMultiplier: 2.4, minCooldownSec: 4, maxDps: 18, dpsBase: 40 } as const;

// 하네스 하드 클램프
export const HARNESS_LIMITS = { disposition: 25, stat: 3, priceMin: 0.5, priceMax: 3.0, zoneStat: 20, range: TOOL_RANGE } as const;

export function clamp(v: number, lo: number, hi: number): number { return v < lo ? lo : v > hi ? hi : v; }
export function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
