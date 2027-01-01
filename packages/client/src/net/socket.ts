// Socket.IO 클라이언트: 타입 안전한 송수신 + 스토어 반영
import { io, type Socket } from 'socket.io-client';
import { ZONE_BY_ID, type C2SEvents, type S2CEvents } from '@aethel/shared';
import { ents, ingestTick, resetEnts, ui, useUi } from './store';
import { sound } from '../audio/soundEngine';

type Listener<E extends keyof S2CEvents> = (p: S2CEvents[E]) => void;
let socket: Socket | null = null;
let lastName = '';
const tokenKey = (name: string) => `aethel.token.${name}`;
const listeners: { [E in keyof S2CEvents]?: Array<Listener<E>> } = {};
/** 씬(3D)이 구독하는 이벤트 훅 */
export function onServer<E extends keyof S2CEvents>(event: E, fn: Listener<E>): () => void {
  const arr = (listeners[event] ??= [] as never) as Array<Listener<E>>; arr.push(fn);
  return () => { const i = arr.indexOf(fn); if (i >= 0) arr.splice(i, 1); };
}
function fire<E extends keyof S2CEvents>(event: E, p: S2CEvents[E]): void { for (const fn of (listeners[event] ?? []) as Array<Listener<E>>) fn(p); }

export function send<E extends keyof C2SEvents>(event: E, payload: C2SEvents[E]): void { (socket as unknown as { emit(e: string, p: unknown): void } | null)?.emit(event, payload); }

export function connect(name: string): void {
  lastName = name.trim();
  useUi.setState({ phase: 'connecting', loginError: '' });
  socket?.removeAllListeners(); socket?.disconnect();
  const s = io({ transports: ['websocket', 'polling'], reconnection: true, reconnectionDelay: 800, reconnectionDelayMax: 4000 });
  socket = s;
  const on = <E extends keyof S2CEvents>(event: E, fn: Listener<E>) => { s.on(event as string, (p: S2CEvents[E]) => { fn(p); fire(event, p); }); };

  s.on('connect', () => {
    useUi.setState({ connected: true });
    send('c2s:auth', { name: lastName, reconnectToken: localStorage.getItem(tokenKey(lastName)) ?? undefined });
  });
  s.on('disconnect', () => { useUi.setState({ connected: false }); });
  s.on('connect_error', () => { if (ui().phase === 'connecting') useUi.setState({ phase: 'login', loginError: '서버에 연결할 수 없습니다. 서버(pnpm dev)가 켜져 있는지 확인하세요.' }); });

  on('s2c:init', (d) => {
    localStorage.setItem(tokenKey(lastName), d.reconnectToken); localStorage.setItem('aethel.lastName', lastName);
    resetEnts(); ents.selfId = d.self.id; ents.selfSnap = d.self; ents.selfSnapVersion++;
    ingestTick({ serverTime: d.worldClock.serverTime, tick: 0, players: d.players, npcs: d.npcs, monsters: d.monsters, fx: [] });
    const z = ZONE_BY_ID[d.self.zoneId];
    useUi.setState({
      phase: 'playing', self: d.self, clock: d.worldClock, zones: d.zones, factions: d.factions, monuments: d.monuments, quests: d.activeQuests,
      chronicle: d.recentChronicle, rumors: d.recentRumors, classes: d.classes, chips: d.onboardingChips, dialog: null, modal: null,
      zoneBanner: { name: z.name, blurb: z.blurb, at: Date.now() },
    });
  });
  on('s2c:tick', (t) => ingestTick(t));
  on('s2c:self', (d) => {
    const prev = ui().self;
    if (prev && prev.zoneId !== d.self.zoneId) { const z = ZONE_BY_ID[d.self.zoneId]; useUi.setState({ zoneBanner: { name: z.name, blurb: z.blurb, at: Date.now() } }); sound.play('zone'); }
    if (prev && d.self.level > prev.level) sound.play('levelup');
    if (prev && d.self.gold !== prev.gold) sound.play('coin');
    useUi.setState({ self: d.self, quests: d.activeQuests, ...(d.onboardingChips ? { chips: d.onboardingChips } : {}) });
  });
  on('s2c:chat', (c) => { ui().pushChat(c); if (c.channel === 'rumor') sound.play('rumor'); });
  on('s2c:chronicle', (c) => useUi.setState((st) => ({ chronicle: [...st.chronicle.slice(-80), c.event] })));
  on('s2c:action_result', (r) => {
    useUi.setState({ pendingAction: null, lastAction: { ...r, statDeltas: r.statDeltas as Record<string, number>, at: Date.now() } });
    ui().pushChat({ channel: 'system', sender: outcomeLabel(r.outcome), text: r.narrative, timestamp: Date.now() });
    sound.play(r.outcome === 'critical_success' || r.outcome === 'success' ? 'success' : r.outcome === 'catastrophe' ? 'catastrophe' : r.outcome === 'partial' ? 'ui' : 'fail');
  });
  on('s2c:npc_reply', (r) => {
    const d = ui().dialog;
    const log = d && d.npcId === r.npcId ? d.log : [];
    const eff = r.toolEffects.map((t) => ({ who: 'sys' as const, text: t }));
    useUi.setState({ dialog: { npcId: r.npcId, log: [...log, { who: 'npc', text: r.reply, emotion: r.emotion }, ...eff], shopItems: r.shopItems, trust: r.trust, fear: r.fear, offeredQuest: r.offeredQuest, waiting: false } });
    sound.play('talk');
  });
  on('s2c:world_mutation', (m) => {
    useUi.setState((st) => ({
      zones: m.zones ? st.zones.map((z) => m.zones!.find((n) => n.id === z.id) ?? z) : st.zones,
      factions: m.factions ? st.factions.map((f) => m.factions!.find((n) => n.id === f.id) ?? f) : st.factions,
      monuments: m.newMonument ? [...st.monuments.filter((x) => x.id !== m.newMonument!.id), m.newMonument] : st.monuments,
      clock: m.clock ?? st.clock,
      classes: m.classes ? mergeClasses(st.classes, m.classes) : st.classes,
    }));
  });
  on('s2c:class_awakening', (a) => {
    useUi.setState((st) => ({ awakening: { ...a, mine: a.playerId === ents.selfId }, classes: mergeClasses(st.classes, [a.classData]) }));
    sound.play('awakening');
  });
  on('s2c:error', (e) => {
    if (ui().phase !== 'playing') { useUi.setState({ phase: 'login', loginError: e.message }); s.disconnect(); return; }
    ui().pushChat({ channel: 'system', sender: '시스템', text: e.message, timestamp: Date.now() });
    if (e.code === 'replaced') { s.disconnect(); useUi.setState({ phase: 'login', loginError: e.message }); }
    const d = ui().dialog; if (d?.waiting) useUi.setState({ dialog: { ...d, waiting: false } });
    if (ui().pendingAction) useUi.setState({ pendingAction: null });
    sound.play('fail');
  });
}
function mergeClasses<T extends { id: string }>(cur: T[], inc: T[]): T[] { const m = new Map(cur.map((c) => [c.id, c])); for (const c of inc) m.set(c.id, c); return [...m.values()]; }
export function outcomeLabel(o: string): string {
  return ({ critical_success: '대성공', success: '성공', partial: '절반의 성공', failure: '실패', catastrophe: '대참사', nullified: '무효' } as Record<string, string>)[o] ?? o;
}
export function logout(): void { socket?.removeAllListeners(); socket?.disconnect(); socket = null; resetEnts(); useUi.setState({ phase: 'login', self: null, dialog: null, modal: null }); }

// ── 고수준 액션 ────────────────────────────────────────────────────────────
let reqSeq = 0;
export function freeAction(text: string, targetId?: string): void {
  const t = text.trim(); if (!t || ui().pendingAction) return;
  const requestId = `req_${Date.now().toString(36)}_${++reqSeq}`;
  useUi.setState({ pendingAction: { requestId, text: t } });
  ui().pushChat({ channel: 'zone', sender: `${ui().self?.name ?? '나'} ▸ 행동`, text: t, timestamp: Date.now() });
  send('c2s:free_action', { requestId, text: t, targetId: targetId ?? ui().targetId ?? undefined });
  sound.play('cast');
  setTimeout(() => { if (ui().pendingAction?.requestId === requestId) useUi.setState({ pendingAction: null }); }, 25000);
}
export function openDialog(npcId: string): void {
  useUi.setState({ dialog: { npcId, log: [], shopItems: [], trust: ui().self?.relationships[npcId]?.trust ?? 10, fear: ui().self?.relationships[npcId]?.fear ?? 0, waiting: true }, modal: null });
  send('c2s:npc_talk', { npcId, message: '' });
}
export function talk(message: string): void {
  const d = ui().dialog; const m = message.trim(); if (!d || !m || d.waiting) return;
  useUi.setState({ dialog: { ...d, log: [...d.log, { who: 'me', text: m }], waiting: true } });
  send('c2s:npc_talk', { npcId: d.npcId, message: m });
}
