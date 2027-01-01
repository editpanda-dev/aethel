// Zustand UI 스토어 + (리렌더 없이 매 프레임 읽는) 엔티티 스냅샷 버퍼
import { create } from 'zustand';
import type {
  ChatChannel, ClassRecord, FactionState, MonsterSnapshot, MonumentState, NpcSnapshot, OnboardingChip, PlayerFullState, PlayerSnapshot,
  QuestState, RumorRecord, S2CEvents, ShopItem, TickFx, WorldClockState, WorldEventRecord, ZoneState,
} from '@aethel/shared';

export interface ChatLine { id: number; channel: ChatChannel; sender: string; text: string; timestamp: number }
export interface DialogLine { who: 'me' | 'npc' | 'sys'; text: string; emotion?: string }
export interface NpcDialog { npcId: string; log: DialogLine[]; shopItems: ShopItem[]; trust: number; fear: number; offeredQuest?: QuestState; waiting: boolean }
export type ModalId = null | 'character' | 'inventory' | 'skills' | 'journal' | 'menu' | 'craft' | 'map';
export interface ActionCard { requestId: string; outcome: string; narrative: string; statDeltas: Record<string, number>; goldDelta: number; rumor?: string; at: number }
export interface Awakening { playerId: string; playerName: string; classData: ClassRecord; isEmergent: boolean; proclamation: string; mine: boolean }

interface UiState {
  phase: 'login' | 'connecting' | 'playing';
  loginError: string;
  connected: boolean;
  self: PlayerFullState | null;
  quests: QuestState[];
  chips: OnboardingChip[];
  clock: WorldClockState | null;
  zones: ZoneState[];
  factions: FactionState[];
  monuments: MonumentState[];
  classes: ClassRecord[];
  chronicle: WorldEventRecord[];
  rumors: RumorRecord[];
  chat: ChatLine[];
  dialog: NpcDialog | null;
  modal: ModalId;
  awakening: Awakening | null;
  targetId: string | null;
  pendingAction: { requestId: string; text: string } | null;
  lastAction: ActionCard | null;
  zoneBanner: { name: string; blurb: string; at: number } | null;
  nearHint: string;
  chatFocusTick: number;
  chatPrefill: string;
  muted: boolean;
  set: (p: Partial<UiState>) => void;
  pushChat: (c: Omit<ChatLine, 'id'>) => void;
}
let chatSeq = 0;
export const useUi = create<UiState>((set) => ({
  phase: 'login', loginError: '', connected: false, self: null, quests: [], chips: [], clock: null, zones: [], factions: [], monuments: [], classes: [],
  chronicle: [], rumors: [], chat: [], dialog: null, modal: null, awakening: null, targetId: null, pendingAction: null, lastAction: null, zoneBanner: null,
  nearHint: '', chatFocusTick: 0, chatPrefill: '', muted: false,
  set: (p) => set(p),
  pushChat: (c) => set((s) => ({ chat: [...s.chat.slice(-180), { ...c, id: ++chatSeq }] })),
}));
export const ui = () => useUi.getState();

// ── 엔티티 버퍼(보간용) ────────────────────────────────────────────────────
export interface Snap<T> { t: number; s: T }
export interface Tracked<T> { id: string; buf: Array<Snap<T>>; latest: T; lastSeen: number }
function track<T extends { id: string }>(map: Map<string, Tracked<T>>, list: T[], t: number): void {
  for (const s of list) {
    let e = map.get(s.id);
    if (!e) { e = { id: s.id, buf: [], latest: s, lastSeen: t }; map.set(s.id, e); }
    e.latest = s; e.lastSeen = t; e.buf.push({ t, s }); if (e.buf.length > 6) e.buf.shift();
  }
  for (const [id, e] of map) if (t - e.lastSeen > 900) map.delete(id);
}
export const ents = {
  selfId: '',
  serverOffset: 0, // serverTime - clientNow
  players: new Map<string, Tracked<PlayerSnapshot>>(),
  npcs: new Map<string, Tracked<NpcSnapshot>>(),
  monsters: new Map<string, Tracked<MonsterSnapshot>>(),
  selfSnap: null as PlayerSnapshot | null,
  selfSnapVersion: 0,
  fxQueue: [] as TickFx[],
  lastTickAt: 0,
};
export function ingestTick(t: S2CEvents['s2c:tick']): void {
  const now = performance.now();
  const off = t.serverTime - Date.now();
  ents.serverOffset = ents.lastTickAt ? ents.serverOffset * 0.9 + off * 0.1 : off;
  ents.lastTickAt = now;
  const others: PlayerSnapshot[] = [];
  for (const p of t.players) { if (p.id === ents.selfId) { ents.selfSnap = p; ents.selfSnapVersion++; } else others.push(p); }
  track(ents.players, others, now); track(ents.npcs, t.npcs, now); track(ents.monsters, t.monsters, now);
  if (t.fx.length) { ents.fxQueue.push(...t.fx); if (ents.fxQueue.length > 200) ents.fxQueue.splice(0, ents.fxQueue.length - 200); }
}
export function resetEnts(): void { ents.players.clear(); ents.npcs.clear(); ents.monsters.clear(); ents.selfSnap = null; ents.fxQueue.length = 0; ents.lastTickAt = 0; }
export const serverNow = () => Date.now() + ents.serverOffset;

/** 대상 id → 표시 이름/HP (플레이어·NPC·몬스터·목인 공용) */
export function describeTarget(id: string | null): { name: string; sub: string; hp: number; maxHp: number; kind: 'player' | 'npc' | 'monster' | 'dummy' } | null {
  if (!id) return null;
  const n = ents.npcs.get(id)?.latest; if (n) return { name: n.name, sub: n.role, hp: n.hp, maxHp: n.maxHp, kind: 'npc' };
  const m = ents.monsters.get(id)?.latest; if (m) return { name: MONSTER_NAMES[m.kind] ?? m.kind, sub: m.isBoss ? '성식의 재앙' : '몬스터', hp: m.hp, maxHp: m.maxHp, kind: 'monster' };
  const p = ents.players.get(id)?.latest; if (p) return { name: p.name, sub: p.className, hp: p.hp, maxHp: p.maxHp, kind: 'player' };
  if (id.startsWith('dummy_')) return { name: Number(id.slice(6)) > 5 ? '강철 목인' : '훈련 목인', sub: '검무 훈련장', hp: 1, maxHp: 1, kind: 'dummy' };
  return null;
}
export const MONSTER_NAMES: Record<string, string> = { wolf: '숲 늑대', raider: '약탈자', golem: '고대 골렘', wraith: '섀도우 레이스', eclipse_warden: '성식 수호자' };
