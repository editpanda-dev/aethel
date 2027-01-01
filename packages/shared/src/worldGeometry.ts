// ─────────────────────────────────────────────────────────────────────────────
// AETHEL 고정 계약: 공유 지형 & 콜라이더.
// 서버 fastLoop와 클라이언트 3D 빌더가 반드시 이 파일의 동일한 데이터/함수를 사용한다.
// (발 접지 100% 일치, 벽 뚫기·공중 부양 원천 차단)
// ─────────────────────────────────────────────────────────────────────────────
import { PLAYER_RADIUS, WATER_LEVEL, WORLD_HALF, clamp, makeRng } from './constants';
import type { MonsterKind, ZoneId } from './protocol';

export interface WorldCollider {
  id: string; zoneId: ZoneId; kind: 'aabb' | 'circle';
  x: number; z: number; hw?: number; hd?: number; radius?: number; blocksSight: boolean;
}

export type StructureType =
  | 'clock_tower' | 'inn' | 'manor' | 'house' | 'jail' | 'wall' | 'gate' | 'forge' | 'guild' | 'alchemy' | 'warehouse'
  | 'stall' | 'barracks' | 'tent' | 'watchtower' | 'fence' | 'tenement' | 'arch' | 'tavern' | 'hut' | 'harbor_office'
  | 'wagon' | 'crane' | 'ruin_wall';

/** w = 월드 X축 폭, d = 월드 Z축 깊이(회전 적용 후 값). rot = 정면 방향(0:+z, 1:+x, 2:-z, 3:-x). */
export interface StructureDef {
  id: string; zoneId: ZoneId; type: StructureType; x: number; z: number; w: number; d: number; h: number; rot: 0 | 1 | 2 | 3;
  variant: number; label?: string; solid: boolean;
}

export type PropType =
  | 'fountain' | 'lamp' | 'notice' | 'anvil' | 'workbench' | 'alchemy_table' | 'pedestal' | 'dummy' | 'dummy_steel' | 'pillar' | 'altar'
  | 'rock' | 'campfire' | 'sewer' | 'barrel' | 'crate' | 'bench' | 'red_lantern' | 'well' | 'signpost' | 'brazier' | 'duel_ring' | 'rune_ring'
  | 'ship' | 'rowboat' | 'booth';
export interface PropDef { id: string; zoneId: ZoneId; type: PropType; x: number; z: number; r: number; rot: number; scale: number; solid: boolean; h?: number }

export interface TreeDef { id: string; kind: 'birch' | 'pine'; x: number; z: number; scale: number; rot: number }
export interface GatherNodeDef { id: string; kind: 'herb' | 'ore' | 'log'; x: number; z: number; itemId: string }
export interface StationDef { id: string; type: 'anvil' | 'workbench' | 'alchemy' | 'altar' | 'notice'; x: number; z: number; name: string }
export interface MonsterSpawnDef { id: string; kind: MonsterKind; x: number; z: number; zoneId: ZoneId }
export interface RoadDef { points: Array<[number, number]>; width: number; kind: 'cobble' | 'dirt' }
export interface PierDef { x1: number; x2: number; z1: number; z2: number; y: number }

// ── 지형 높이 ──────────────────────────────────────────────────────────────
function sstep(a: number, b: number, x: number): number { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }

const WILD_BLOBS = [{ x: -110, z: -125, r: 70 }, { x: 20, z: -155, r: 60 }];
/** 평탄화 패드: 반경 r 안은 정확히 y, r~r+blend 구간에서 자연 지형으로 부드럽게 복귀 */
export const FLAT_PADS = [
  { x: 20, z: -160, r: 21, blend: 10, y: 2.2 },   // 반파 원형 신전
  { x: -128, z: -140, r: 8, blend: 7, y: 1.6 },   // 은둔자 오두막
];
export const PIERS: PierDef[] = [
  { x1: 157, x2: 191, z1: 96.6, z2: 101.4, y: -0.3 },
  { x1: 157, x2: 183, z1: 117.8, z2: 122.2, y: -0.3 },
];

function hills(x: number, z: number): number {
  const n = Math.sin(x * 0.045 + 1.3) * Math.cos(z * 0.05 - 0.7) * 0.5
    + Math.sin(x * 0.11 + z * 0.07 + 2.1) * 0.25
    + Math.cos(x * 0.023 - z * 0.031) * 0.25;
  return n * 0.5 + 0.5;
}
export function riverShoreX(z: number): number { return 152 + 6 * Math.sin(z * 0.03); }

/** 물·부두를 제외한 순수 지면 높이 */
export function getGroundHeight(x: number, z: number): number {
  let mask = 0;
  for (const b of WILD_BLOBS) {
    const m = 1 - sstep(b.r * 0.62, b.r * 1.05, Math.hypot(x - b.x, z - b.z));
    if (m > mask) mask = m;
  }
  let h = 6.5 * hills(x, z) * mask;
  for (const p of FLAT_PADS) {
    const w = 1 - sstep(p.r, p.r + p.blend, Math.hypot(x - p.x, z - p.z));
    if (w > 0) h = h + (p.y - h) * w;
  }
  const sx = riverShoreX(z);
  if (x > sx) h += -1.5 * sstep(sx, sx + 22, x);
  return h;
}

/** [고정 계약] 서버·클라이언트 공용 발 접지 높이 */
export function getTerrainHeight(x: number, z: number): number {
  for (const p of PIERS) if (x >= p.x1 && x <= p.x2 && z >= p.z1 && z <= p.z2) return p.y;
  return getGroundHeight(x, z);
}
export function isWalkable(x: number, z: number): boolean {
  if (Math.abs(x) > WORLD_HALF - 2 || Math.abs(z) > WORLD_HALF - 2) return false;
  return getTerrainHeight(x, z) > WATER_LEVEL - 0.1;
}

// ── 구조물 레이아웃 ────────────────────────────────────────────────────────
const S: StructureDef[] = [];
const P: PropDef[] = [];
let sid = 0;
function st(zoneId: ZoneId, type: StructureType, x: number, z: number, w: number, d: number, h: number, rot: 0 | 1 | 2 | 3 = 0, opts: Partial<StructureDef> = {}): StructureDef {
  const def: StructureDef = { id: `${type}_${++sid}`, zoneId, type, x, z, w, d, h, rot, variant: sid, solid: true, ...opts };
  S.push(def); return def;
}
let pid = 0;
function prop(zoneId: ZoneId, type: PropType, x: number, z: number, r: number, opts: Partial<PropDef> = {}): PropDef {
  const def: PropDef = { id: `${type}_${++pid}`, zoneId, type, x, z, r, rot: 0, scale: 1, solid: r > 0, ...opts };
  P.push(def); return def;
}

// ◆ 성좌 광장 지구 — 성벽 사각(±52) + 4방향 성문
const WALL = 52, WALL_T = 2.4, GATE_HALF = 5;
{
  const Z: ZoneId = 'astrolabe_plaza';
  const segLen = WALL + WALL_T / 2 - GATE_HALF; // 한쪽 성벽 길이
  const segMid = GATE_HALF + segLen / 2;
  for (const s of [-1, 1]) {
    st(Z, 'wall', s * segMid, -WALL, segLen, WALL_T, 9, 0);
    st(Z, 'wall', s * segMid, WALL, segLen, WALL_T, 9, 2);
    st(Z, 'wall', -WALL, s * segMid, WALL_T, segLen, 9, 3);
    st(Z, 'wall', WALL, s * segMid, WALL_T, segLen, 9, 1);
  }
  st(Z, 'gate', 0, -WALL, GATE_HALF * 2, WALL_T, 12, 2, { solid: false, label: '북문 · 유적 가도' });
  st(Z, 'gate', 0, WALL, GATE_HALF * 2, WALL_T, 12, 0, { solid: false, label: '남문 · 안개 골목' });
  st(Z, 'gate', -WALL, 0, WALL_T, GATE_HALF * 2, 12, 3, { solid: false, label: '서문 · 훈련장' });
  st(Z, 'gate', WALL, 0, WALL_T, GATE_HALF * 2, 12, 1, { solid: false, label: '동문 · 장인구' });
  st(Z, 'clock_tower', 0, -30, 9, 9, 30, 0, { label: '성좌 시계탑' });
  st(Z, 'inn', -30, -33, 18, 13, 8, 0, { label: '은빛 술잔' });
  st(Z, 'manor', 31, -35, 22, 14, 11, 0, { label: '영주관' });
  st(Z, 'jail', -20, 38, 8, 7, 4, 2, { solid: false, label: '지하 감옥' });
  st(Z, 'house', -40, 12, 9, 11, 6.5, 1);
  st(Z, 'house', 40, 14, 9, 11, 7, 3);
  st(Z, 'house', -39, 36, 10, 12, 7.5, 1);
  st(Z, 'house', 38, 36, 11, 12, 6.5, 3);
  st(Z, 'house', 18, 42, 12, 9, 6, 2);
  st(Z, 'house', -40, -10, 9, 9, 6, 1);
  st(Z, 'stall', 20, -10, 5, 4, 3.2, 3);
  st(Z, 'stall', 21, 18, 5, 4, 3.2, 3);
  prop(Z, 'fountain', 0, 0, 5.4);
  prop(Z, 'notice', 10, 13, 1.3, { rot: Math.PI });
  prop(Z, 'well', -22, 14, 1.3);
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2 + Math.PI / 8; prop(Z, 'lamp', Math.cos(a) * 15.5, Math.sin(a) * 15.5, 0.28); }
  prop(Z, 'lamp', 6.6, -46, 0.28); prop(Z, 'lamp', -6.6, 46, 0.28); prop(Z, 'lamp', 46, 6.6, 0.28); prop(Z, 'lamp', -46, -6.6, 0.28);
  prop(Z, 'bench', -9.5, -9.5, 0.9, { rot: Math.PI * 0.25 }); prop(Z, 'bench', 9.5, -9.5, 0.9, { rot: -Math.PI * 0.25 });
  prop(Z, 'barrel', -20.5, -24.5, 0.6); prop(Z, 'barrel', -19.2, -25.2, 0.6); prop(Z, 'crate', 24.5, -8.5, 0.8); prop(Z, 'crate', 24.4, 20.5, 0.8);
  prop(Z, 'brazier', -5.6, -46.5, 0.5); prop(Z, 'brazier', 5.6, 46.5, 0.5);
  // 감옥 철창(얇은 AABB 4면) — 수감자는 안에서 보이고, 밖에서는 들어갈 수 없다
  st(Z, 'fence', -20, 34.6, 8, 0.4, 3.4, 0, { label: 'jail_bars' }); st(Z, 'fence', -20, 41.4, 8, 0.4, 3.4, 0, { label: 'jail_bars' });
  st(Z, 'fence', -23.9, 38, 0.4, 7, 3.4, 1, { label: 'jail_bars' }); st(Z, 'fence', -16.1, 38, 0.4, 7, 3.4, 1, { label: 'jail_bars' });
}
// ◆ 철과 불꽃의 장인구
{
  const Z: ZoneId = 'forge_ward';
  st(Z, 'forge', 100, -19, 15, 12, 7, 0, { label: '브람의 대장간' });
  st(Z, 'guild', 82, 23, 16, 12, 9, 2, { label: '성좌 공예·각인 길드' });
  st(Z, 'alchemy', 119, 19, 11, 11, 11, 2, { label: '베스퍼 연금 공방' });
  st(Z, 'warehouse', 125, -23, 15, 12, 7.5, 3, { label: '황금저울 창고' });
  st(Z, 'house', 62, -30, 10, 9, 6.5, 0);
  st(Z, 'house', 104, 38, 11, 9, 6.5, 2);
  st(Z, 'stall', 68, -14, 5, 4, 3.2, 0); st(Z, 'stall', 78, -14, 5, 4, 3.2, 0); st(Z, 'stall', 66, 27, 4, 5, 3.2, 1);
  st(Z, 'stall', 120, 36, 5, 4, 3.2, 2); st(Z, 'stall', 88, -34, 5, 4, 3.2, 0);
  prop(Z, 'anvil', 100, -8.5, 0.8);
  prop(Z, 'workbench', 79.5, 12.5, 1.3);
  for (let i = 0; i < 6; i++) prop(Z, 'pedestal', 87 + i * 2.6, 9.5, 0.55);
  prop(Z, 'alchemy_table', 113.5, 10, 1.1);
  prop(Z, 'lamp', 62, 6, 0.28); prop(Z, 'lamp', 92, -4, 0.28); prop(Z, 'lamp', 108, 6, 0.28); prop(Z, 'lamp', 76, 6, 0.28);
  prop(Z, 'barrel', 107.6, -11.4, 0.6); prop(Z, 'crate', 116.5, -26, 0.8); prop(Z, 'crate', 116.2, -19.6, 0.8); prop(Z, 'barrel', 92.2, -11.6, 0.6);
  prop(Z, 'well', 92, 4, 1.3);
}
// ◆ 검무 훈련장 & 병영
export const DUMMIES: Array<{ id: string; x: number; z: number; steel: boolean }> = [];
{
  const Z: ZoneId = 'vanguard_grounds';
  const xs = [-90, -85, -80, -75];
  let n = 0;
  for (const zr of [14, 20]) for (const x of xs) {
    n++; const steel = n > 5;
    const d = prop(Z, steel ? 'dummy_steel' : 'dummy', x, zr, 0.5, { rot: Math.PI });
    d.id = `dummy_${n}`; DUMMIES.push({ id: d.id, x, z: zr, steel });
  }
  st(Z, 'fence', -82.5, 24.2, 23.6, 0.3, 1.3, 0); st(Z, 'fence', -94.2, 17.6, 0.3, 13.5, 1.3, 1); st(Z, 'fence', -70.8, 17.6, 0.3, 13.5, 1.3, 1);
  st(Z, 'barracks', -121, 17, 11, 16, 6.5, 1, { label: '병영 막사' });
  st(Z, 'tent', -108, 31, 6, 5, 3.4, 2); st(Z, 'tent', -98, 33, 6, 5, 3.4, 2);
  st(Z, 'watchtower', -128, -24, 6, 6, 15, 1, { label: '성벽 망루' });
  st(Z, 'house', -68, -26, 10, 9, 6, 0);
  prop(Z, 'duel_ring', -106, -14, 0, { scale: 9 });
  prop(Z, 'brazier', -97.5, -8, 0.5); prop(Z, 'brazier', -114.5, -20, 0.5);
  prop(Z, 'lamp', -62, 6, 0.28); prop(Z, 'lamp', -96, 8, 0.28); prop(Z, 'lamp', -112, 4, 0.28);
  prop(Z, 'barrel', -113.5, 9, 0.6); prop(Z, 'crate', -113.8, 24.4, 0.8); prop(Z, 'signpost', -66, -4, 0.25);
}
// ◆ 안개 낀 뒷골목 & 암시장
{
  const Z: ZoneId = 'mistveil_alley';
  st(Z, 'tenement', -21, 78, 18, 10, 13, 0); st(Z, 'tenement', 21, 78, 18, 10, 15, 0);
  st(Z, 'tenement', -28, 101, 10, 20, 14, 1); st(Z, 'tenement', 28, 99, 10, 16, 12, 3);
  st(Z, 'tenement', -19, 125, 16, 10, 12, 2); st(Z, 'tenement', 19, 126, 14, 10, 14, 2);
  st(Z, 'arch', 0, 78, 24, 2, 8, 0, { label: '골목 아치' });
  st(Z, 'arch', 0, 125.5, 22, 2, 7, 2, { label: '뒷문 아치' });
  st(Z, 'tavern', 0, 136, 10, 7, 5, 2, { label: '지하 비밀 주점 "젖은 등불"' });
  prop(Z, 'booth', -7.5, 97, 1.7, { rot: Math.PI * 0.5 }); prop(Z, 'booth', 9, 104, 1.7, { rot: -Math.PI * 0.5 }); prop(Z, 'booth', -3, 114, 1.7, { rot: Math.PI });
  prop(Z, 'sewer', 33, 119.5, 0);
  for (const [x, z] of [[-11, 84.5], [11, 84.5], [-22, 92], [22.5, 94], [-22, 110], [22.5, 106], [-9, 119.5], [9, 120], [0, 131.5], [0, 86]] as Array<[number, number]>) prop(Z, 'red_lantern', x, z, 0);
  prop(Z, 'barrel', -20.5, 86, 0.6); prop(Z, 'barrel', 21, 112.4, 0.6); prop(Z, 'crate', 13.5, 113, 0.8); prop(Z, 'crate', -14, 105, 0.8); prop(Z, 'barrel', 5.2, 91.5, 0.6);
}
// ◆ 속삭이는 자작나무 숲
{
  const Z: ZoneId = 'birchwood';
  st(Z, 'hut', -128, -140, 7, 6, 4.4, 1, { label: '은둔자 오두막' });
  prop(Z, 'campfire', -122.5, -136, 0.8);
  prop(Z, 'signpost', -62, -96, 0.25);
}
// ◆ 성좌의 침몰 유적
export const TEMPLE_PILLARS: Array<{ x: number; z: number; broken: number }> = [];
{
  const Z: ZoneId = 'sunken_ruins';
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + 0.15;
    const x = 20 + Math.cos(a) * 14, z = -160 + Math.sin(a) * 14;
    const broken = [1, 0.55, 1, 0.8, 0.35, 1, 0.65, 1, 0.45, 0.9][i];
    TEMPLE_PILLARS.push({ x, z, broken });
    prop(Z, 'pillar', x, z, 1.0, { scale: broken });
  }
  prop(Z, 'altar', 20, -160, 2.3);
  prop(Z, 'rune_ring', 20, -160, 0, { scale: 7 });
  st(Z, 'ruin_wall', 2, -176.5, 9, 2, 4.5, 0); st(Z, 'ruin_wall', 38.5, -177, 2, 8, 3.5, 1); st(Z, 'ruin_wall', 40, -143, 8, 2, 5, 0); st(Z, 'ruin_wall', 0.5, -144, 2, 7, 3, 1);
  prop(Z, 'brazier', 14.5, -147.5, 0.5); prop(Z, 'brazier', 25.5, -147.5, 0.5);
}
// ◆ 변경 항구 & 상단 야영지
{
  const Z: ZoneId = 'frontier_wharf';
  st(Z, 'harbor_office', 122, 88, 13, 10, 7, 0, { label: '항만 사무소' });
  st(Z, 'warehouse', 140, 84, 12, 10, 6.5, 0);
  st(Z, 'wagon', 112, 112, 4.6, 2.4, 2.6, 1); st(Z, 'wagon', 121, 118.5, 4.6, 2.4, 2.6, 1); st(Z, 'wagon', 108, 122.5, 2.4, 4.6, 2.6, 0);
  st(Z, 'tent', 107, 137, 6, 5, 3.4, 0); st(Z, 'tent', 125, 139, 6, 5, 3.4, 0);
  st(Z, 'crane', 152, 109.5, 3.4, 3.4, 10, 1, { label: '화물 크레인' });
  st(Z, 'stall', 138, 100, 5, 4, 3.2, 0);
  prop(Z, 'campfire', 116, 131.5, 0.9);
  prop(Z, 'ship', 178, 88, 0, { rot: 0 }); prop(Z, 'rowboat', 174, 126.5, 0, { rot: 0.3 });
  prop(Z, 'crate', 150, 96.5, 0.8); prop(Z, 'crate', 151.6, 97.8, 0.8); prop(Z, 'barrel', 149.4, 101.5, 0.6); prop(Z, 'barrel', 146.5, 118.5, 0.6); prop(Z, 'crate', 145, 121.5, 0.8);
  prop(Z, 'lamp', 154, 103.5, 0.28); prop(Z, 'lamp', 154, 115.5, 0.28); prop(Z, 'lamp', 128, 100, 0.28); prop(Z, 'signpost', 100, 110, 0.25);
}

export const WORLD_STRUCTURES: StructureDef[] = S;

export const ROADS: RoadDef[] = [
  { kind: 'dirt', width: 5, points: [[0, -53], [3, -78], [9, -104], [17, -128], [20, -139]] },
  { kind: 'dirt', width: 4, points: [[2.5, -74], [-24, -84], [-58, -96], [-88, -114], [-110, -128], [-121.5, -136]] },
  { kind: 'dirt', width: 5, points: [[34, 113], [62, 113], [88, 111], [110, 108]] },
  { kind: 'dirt', width: 4.5, points: [[106, 44], [112, 62], [118, 80]] },
  { kind: 'dirt', width: 4, points: [[-139, 0], [-170, -4]] },
];

export const STATIONS: StationDef[] = [
  { id: 'station_anvil', type: 'anvil', x: 100, z: -8.5, name: '브람의 모루' },
  { id: 'station_workbench', type: 'workbench', x: 79.5, z: 12.5, name: '성좌 각인 작업대' },
  { id: 'station_alchemy', type: 'alchemy', x: 113.5, z: 10, name: '연금 증류대' },
  { id: 'station_altar', type: 'altar', x: 20, z: -160, name: '성식 제단' },
  { id: 'station_notice', type: 'notice', x: 10, z: 13, name: '광장 공고판' },
];

export const GATHER_NODES: GatherNodeDef[] = ([
  ['herb', -96, -108], ['herb', -122, -100], ['herb', -140, -118], ['herb', -100, -150], ['herb', -84, -134], ['herb', -130, -165],
  ['ore', -150, -135], ['ore', -88, -170], ['ore', -145, -95], ['ore', -70, -112],
  ['log', -112, -112], ['log', -135, -152], ['log', -92, -122], ['log', -118, -178],
  ['ore', 44, -128], ['ore', -8, -168],
] as Array<['herb' | 'ore' | 'log', number, number]>).map(([kind, x, z], i) => ({
  id: `node_${kind}_${i + 1}`, kind, x, z,
  itemId: kind === 'herb' ? 'herb_moonleaf' : kind === 'log' ? 'wood_birch' : (x > -20 ? 'obsidian_runed' : (i % 2 === 0 ? 'ore_iron' : 'stone_granite')),
}));

export const MONSTER_SPAWNS: MonsterSpawnDef[] = ([
  ['wolf', -100, -98], ['wolf', -128, -112], ['wolf', -86, -146], ['wolf', -148, -150], ['wolf', -110, -165], ['wolf', -72, -124],
  ['raider', -158, -112], ['raider', -152, -168], ['raider', -96, -182], ['raider', -62, -150],
  ['golem', -12, -150], ['golem', 52, -166], ['golem', 34, -122],
  ['wraith', -6, -186], ['wraith', 46, -192], ['wraith', 6, -122],
  ['eclipse_warden', 20, -198],
] as Array<[MonsterKind, number, number]>).map(([kind, x, z], i) => ({
  id: `m_${kind}_${i + 1}`, kind, x, z, zoneId: (kind === 'wolf' || kind === 'raider' ? 'birchwood' : 'sunken_ruins') as ZoneId,
}));

// ── 절차적 배치(결정론): 바위·나무 ─────────────────────────────────────────
const KEEPOUTS: Array<{ x: number; z: number; r: number }> = [
  { x: -128, z: -140, r: 11 }, { x: -122.5, z: -136, r: 5 }, { x: 20, z: -160, r: 24 }, { x: 20, z: -198, r: 9 },
  ...GATHER_NODES.map((n) => ({ x: n.x, z: n.z, r: 3.2 })),
  ...MONSTER_SPAWNS.map((m) => ({ x: m.x, z: m.z, r: 3.5 })),
];
function distToSegment(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax, dz = bz - az; const l2 = dx * dx + dz * dz || 1;
  const t = clamp(((px - ax) * dx + (pz - az) * dz) / l2, 0, 1);
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}
export function distToRoad(x: number, z: number): number {
  let best = Infinity;
  for (const r of ROADS) for (let i = 0; i < r.points.length - 1; i++) {
    const d = distToSegment(x, z, r.points[i][0], r.points[i][1], r.points[i + 1][0], r.points[i + 1][1]) - r.width / 2;
    if (d < best) best = d;
  }
  return best;
}
function freeSpot(x: number, z: number, pad: number, placed: Array<{ x: number; z: number; r: number }>): boolean {
  if (distToRoad(x, z) < pad + 1.2) return false;
  for (const k of KEEPOUTS) if (Math.hypot(x - k.x, z - k.z) < k.r + pad) return false;
  for (const k of placed) if (Math.hypot(x - k.x, z - k.z) < k.r + pad + 0.8) return false;
  return true;
}
const placed: Array<{ x: number; z: number; r: number }> = [];
{
  const rng = makeRng(20260917);
  // 숲의 바위 절벽 & 유적 잔해
  const rockSpecs: Array<{ zone: ZoneId; cx: number; cz: number; rad: number; count: number }> = [
    { zone: 'birchwood', cx: -110, cz: -125, rad: 64, count: 14 }, { zone: 'sunken_ruins', cx: 20, cz: -155, rad: 54, count: 9 },
  ];
  for (const rs of rockSpecs) {
    let made = 0, guard = 0;
    while (made < rs.count && guard++ < 4000) {
      const a = rng() * Math.PI * 2, d = Math.sqrt(rng()) * rs.rad;
      const x = rs.cx + Math.cos(a) * d, z = rs.cz + Math.sin(a) * d, r = 1.5 + rng() * 1.9;
      if (!freeSpot(x, z, r, placed)) continue;
      prop(rs.zone, 'rock', Math.round(x * 10) / 10, Math.round(z * 10) / 10, Math.round(r * 10) / 10, { rot: rng() * 6.28, scale: 0.8 + rng() * 0.7 });
      placed.push({ x, z, r }); made++;
    }
  }
}
export const WORLD_TREES: TreeDef[] = [];
{
  const rng = makeRng(77123);
  let guard = 0;
  // 자작나무 숲 인스턴싱 120그루 (자작 80 + 소나무 40)
  while (WORLD_TREES.length < 120 && guard++ < 20000) {
    const a = rng() * Math.PI * 2, d = Math.sqrt(rng()) * 67;
    const x = -110 + Math.cos(a) * d, z = -125 + Math.sin(a) * d;
    if (!freeSpot(x, z, 1.6, placed)) continue;
    const kind = WORLD_TREES.length % 3 === 2 ? 'pine' : 'birch';
    WORLD_TREES.push({ id: `tree_${WORLD_TREES.length + 1}`, kind, x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10, scale: 0.8 + rng() * 0.6, rot: rng() * 6.28 });
    placed.push({ x, z, r: 0.5 });
  }
  // 변경 들판에 흩어진 나무(구역 밖) 70그루
  const inAnyZone = (x: number, z: number) => {
    if (Math.abs(x) < 60 && Math.abs(z) < 60) return true;
    if (Math.hypot(x - 95, z) < 56 || Math.hypot(x + 95, z) < 51 || Math.hypot(x, z - 100) < 51) return true;
    if (Math.hypot(x - 135, z - 110) < 60 || Math.hypot(x - 20, z + 155) < 50 || Math.hypot(x + 110, z + 125) < 70) return true;
    return false;
  };
  guard = 0;
  while (WORLD_TREES.length < 190 && guard++ < 40000) {
    const x = (rng() * 2 - 1) * 250, z = (rng() * 2 - 1) * 250;
    if (inAnyZone(x, z) || x > riverShoreX(z) - 6) continue;
    if (!freeSpot(x, z, 1.8, placed)) continue;
    WORLD_TREES.push({ id: `tree_${WORLD_TREES.length + 1}`, kind: rng() < 0.6 ? 'pine' : 'birch', x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10, scale: 0.9 + rng() * 0.8, rot: rng() * 6.28 });
    placed.push({ x, z, r: 0.5 });
  }
}
export const WORLD_PROPS: PropDef[] = P;

// ── [고정 계약] 공유 콜라이더 레지스트리 ───────────────────────────────────
export const WORLD_COLLIDERS: WorldCollider[] = [];
for (const s of S) {
  if (!s.solid) continue;
  if (s.type === 'arch') {
    // 아치: 가운데 통로(폭 7m)만 열려 있고 양옆 벽체가 막는다
    const horizontal = s.w >= s.d; const len = horizontal ? s.w : s.d; const side = (len - 7) / 4; const off = 3.5 + side;
    for (const sg of [-1, 1]) {
      WORLD_COLLIDERS.push(horizontal
        ? { id: `${s.id}_${sg}`, zoneId: s.zoneId, kind: 'aabb', x: s.x + sg * off, z: s.z, hw: side, hd: s.d / 2, blocksSight: true }
        : { id: `${s.id}_${sg}`, zoneId: s.zoneId, kind: 'aabb', x: s.x, z: s.z + sg * off, hw: s.w / 2, hd: side, blocksSight: true });
    }
    continue;
  }
  WORLD_COLLIDERS.push({ id: s.id, zoneId: s.zoneId, kind: 'aabb', x: s.x, z: s.z, hw: s.w / 2, hd: s.d / 2, blocksSight: s.type !== 'fence' && s.type !== 'wagon' && s.type !== 'stall' && s.h > 2.5 });
}
for (const p of P) {
  if (!p.solid || p.r <= 0) continue;
  WORLD_COLLIDERS.push({ id: p.id, zoneId: p.zoneId, kind: 'circle', x: p.x, z: p.z, radius: p.r, blocksSight: p.type === 'rock' || p.type === 'pillar' });
}
for (const t of WORLD_TREES) {
  WORLD_COLLIDERS.push({ id: t.id, zoneId: 'birchwood', kind: 'circle', x: t.x, z: t.z, radius: 0.42 * t.scale, blocksSight: false });
}

// 공간 버킷(20m 셀)
const CELL = 20;
const grid = new Map<number, WorldCollider[]>();
const cellKey = (cx: number, cz: number) => (cx + 64) * 256 + (cz + 64);
for (const c of WORLD_COLLIDERS) {
  const ex = c.kind === 'aabb' ? c.hw! : c.radius!, ez = c.kind === 'aabb' ? c.hd! : c.radius!;
  for (let cx = Math.floor((c.x - ex - 1) / CELL); cx <= Math.floor((c.x + ex + 1) / CELL); cx++) {
    for (let cz = Math.floor((c.z - ez - 1) / CELL); cz <= Math.floor((c.z + ez + 1) / CELL); cz++) {
      const k = cellKey(cx, cz); let arr = grid.get(k); if (!arr) grid.set(k, (arr = [])); arr.push(c);
    }
  }
}
export function collidersNear(x: number, z: number): WorldCollider[] {
  return grid.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL))) ?? EMPTY;
}
const EMPTY: WorldCollider[] = [];

export function pointInsideCollider(x: number, z: number, pad = 0): WorldCollider | null {
  for (const c of collidersNear(x, z)) {
    if (c.kind === 'circle') { if (Math.hypot(x - c.x, z - c.z) < c.radius! + pad) return c; }
    else if (Math.abs(x - c.x) < c.hw! + pad && Math.abs(z - c.z) < c.hd! + pad) return c;
  }
  return null;
}

export interface MoveResolution { x: number; z: number; collided: boolean }

/**
 * [고정 계약] 이동 충돌 해소 + 벽 미끄러짐(Sliding).
 * prev → next 이동을 시도하고, 콜라이더·월드 경계·깊은 물에 막히면 접선 방향으로 미끄러진 좌표를 돌려준다.
 */
export function resolveMovementCollision(prevX: number, prevZ: number, nextX: number, nextZ: number, playerRadius: number = PLAYER_RADIUS): MoveResolution {
  let x = clamp(nextX, -WORLD_HALF + 2, WORLD_HALF - 2);
  let z = clamp(nextZ, -WORLD_HALF + 2, WORLD_HALF - 2);
  let collided = x !== nextX || z !== nextZ;
  // 고속 이동 터널링 방지: 0.5m 이상이면 서브스텝
  const dist = Math.hypot(x - prevX, z - prevZ);
  if (dist > 0.5) {
    const steps = Math.ceil(dist / 0.4);
    let cx = prevX, cz = prevZ;
    for (let i = 1; i <= steps; i++) {
      const r = resolveMovementCollision(cx, cz, cx + (x - prevX) / steps, cz + (z - prevZ) / steps, playerRadius);
      cx = r.x; cz = r.z; collided = collided || r.collided;
    }
    return { x: cx, z: cz, collided };
  }
  for (let iter = 0; iter < 3; iter++) {
    let pushed = false;
    for (const c of collidersNear(x, z)) {
      if (c.kind === 'circle') {
        const dx = x - c.x, dz = z - c.z; const min = playerRadius + c.radius!;
        const d2 = dx * dx + dz * dz;
        if (d2 < min * min) {
          let d = Math.sqrt(d2); let nx = dx / (d || 1), nz = dz / (d || 1);
          if (d < 1e-5) { const px = prevX - c.x, pz = prevZ - c.z; const pl = Math.hypot(px, pz) || 1; nx = px / pl; nz = pz / pl; d = 0; }
          x = c.x + nx * min; z = c.z + nz * min; pushed = true;
        }
      } else {
        const hw = c.hw!, hd = c.hd!;
        const qx = clamp(x, c.x - hw, c.x + hw), qz = clamp(z, c.z - hd, c.z + hd);
        const dx = x - qx, dz = z - qz; const d2 = dx * dx + dz * dz;
        if (d2 === 0) {
          // 박스 내부: 이전 위치 기준 최소 관통 축으로 밀어낸다
          const penL = x - (c.x - hw) + playerRadius, penR = c.x + hw - x + playerRadius;
          const penB = z - (c.z - hd) + playerRadius, penF = c.z + hd - z + playerRadius;
          const m = Math.min(penL, penR, penB, penF);
          if (m === penL) x = c.x - hw - playerRadius; else if (m === penR) x = c.x + hw + playerRadius;
          else if (m === penB) z = c.z - hd - playerRadius; else z = c.z + hd + playerRadius;
          pushed = true;
        } else if (d2 < playerRadius * playerRadius) {
          const d = Math.sqrt(d2);
          x = qx + (dx / d) * playerRadius; z = qz + (dz / d) * playerRadius; pushed = true;
        }
      }
    }
    if (!pushed) break;
    collided = true;
  }
  if (!isWalkable(x, z)) {
    collided = true;
    if (isWalkable(x, prevZ) && !pointInsideCollider(x, prevZ, playerRadius * 0.9)) z = prevZ;
    else if (isWalkable(prevX, z) && !pointInsideCollider(prevX, z, playerRadius * 0.9)) x = prevX;
    else { x = prevX; z = prevZ; }
  }
  return { x, z, collided };
}

/** 시야 차단 검사(목격자 판정용) */
export function hasLineOfSight(ax: number, az: number, bx: number, bz: number): boolean {
  const dist = Math.hypot(bx - ax, bz - az); const steps = Math.max(1, Math.ceil(dist / 1.5));
  for (let i = 1; i < steps; i++) {
    const t = i / steps; const x = ax + (bx - ax) * t, z = az + (bz - az) * t;
    for (const c of collidersNear(x, z)) {
      if (!c.blocksSight) continue;
      if (c.kind === 'circle') { if (Math.hypot(x - c.x, z - c.z) < c.radius!) return false; }
      else if (Math.abs(x - c.x) < c.hw! && Math.abs(z - c.z) < c.hd!) return false;
    }
  }
  return true;
}

/** 성문·구역 중심을 잇는 NPC 길찾기용 웨이포인트 그래프 */
export const WAYPOINTS: Record<string, { x: number; z: number; links: string[] }> = {
  plaza: { x: 0, z: 14, links: ['gate_s', 'gate_e', 'gate_w', 'plaza_n'] },
  plaza_n: { x: 12, z: -18, links: ['plaza', 'gate_n'] },
  gate_n: { x: 0, z: -57, links: ['plaza_n', 'road_n'] },
  gate_s: { x: 0, z: 57, links: ['plaza', 'alley'] },
  gate_e: { x: 57, z: 0, links: ['plaza', 'forge'] },
  gate_w: { x: -57, z: 0, links: ['plaza', 'grounds'] },
  forge: { x: 88, z: 0, links: ['gate_e', 'forge_s'] },
  forge_s: { x: 106, z: 46, links: ['forge', 'wharf'] },
  grounds: { x: -84, z: 4, links: ['gate_w'] },
  alley: { x: 0, z: 92, links: ['gate_s', 'alley_e'] },
  alley_e: { x: 36, z: 113, links: ['alley', 'wharf'] },
  wharf: { x: 124, z: 106, links: ['alley_e', 'forge_s', 'pier'] },
  pier: { x: 154, z: 99, links: ['wharf'] },
  road_n: { x: 3, z: -78, links: ['gate_n', 'ruins', 'forest'] },
  ruins: { x: 20, z: -142, links: ['road_n'] },
  forest: { x: -118, z: -134, links: ['road_n'] },
};
export function nearestWaypoint(x: number, z: number): string {
  let best = 'plaza', bd = Infinity;
  const insideWalls = Math.abs(x) < 51 && Math.abs(z) < 51;
  for (const [k, w] of Object.entries(WAYPOINTS)) {
    const wIn = Math.abs(w.x) < 51 && Math.abs(w.z) < 51;
    if (wIn !== insideWalls) continue; // 성벽 안/밖은 반드시 성문을 거친다
    const d = Math.hypot(x - w.x, z - w.z); if (d < bd) { bd = d; best = k; }
  }
  return best;
}
export function findWaypointPath(from: string, to: string): string[] {
  if (from === to) return [from];
  const prev = new Map<string, string>(); const q = [from]; prev.set(from, from);
  while (q.length) {
    const cur = q.shift()!;
    for (const n of WAYPOINTS[cur].links) {
      if (prev.has(n)) continue; prev.set(n, cur);
      if (n === to) { const path = [to]; let c = to; while (c !== from) { c = prev.get(c)!; path.unshift(c); } return path; }
      q.push(n);
    }
  }
  return [from, to];
}
