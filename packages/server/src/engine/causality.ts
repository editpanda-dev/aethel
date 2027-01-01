// Semantic Clock — 자유 행동 인과율 판정.
// 유저 텍스트 → (인젝션 격리) → 구역 직렬 FIFO 큐 → LLM L2/Mock 판정 → 불변 하네스 → 영구 커밋.
import { HARNESS_LIMITS, LEDGER_LABELS, MONUMENT_MATERIALS, STATIONS, TEMPLE_CENTER, clamp, hasLineOfSight, type StatKey } from '@aethel/shared';
import type { CausalityInput, NearbyNpc } from '../llm/provider';
import { checkAwakening } from './classEngine';
import { afterCraft, craftQuality } from './crafting';
import { shopItemsFor, trade, type TradeResult } from './economy';
import { executeToolCalls, guardUserInput, type ToolResult } from './harness';
import { isJailed } from './law';
import { progressQuest } from './quests';
import type { PlayerEntity } from './types';
import type { World } from './world';

const STAT_KEYS: StatKey[] = ['str', 'agi', 'int', 'wis', 'luk', 'art', 'fame', 'infamy'];
const MAX_PENDING = 2;

export interface ActionReport { requestId: string; outcome: string; narrative: string; results: ToolResult[]; intent: string }

function buildInput(world: World, p: PlayerEntity, guard: ReturnType<typeof guardUserInput>, targetId: string | undefined, roll: number): CausalityInput {
  const zone = world.zones.get(p.zoneId)!;
  const clock = world.clock();
  const nearbyNpcs: NearbyNpc[] = [];
  for (const n of world.npcs.values()) {
    const d = Math.hypot(n.x - p.x, n.z - p.z); if (d > 40) continue;
    const rel = world.rel(n.id, p.id);
    nearbyNpcs.push({ id: n.id, name: n.name, role: n.role, factionId: n.factionId, distance: d, alive: n.alive, trust: rel.trust, fear: rel.fear, gold: n.gold, guard: n.guard, combat: n.combat, isMerchant: n.isMerchant, canSee: n.alive && d <= 28 && hasLineOfSight(n.x, n.z, p.x, p.z) });
  }
  nearbyNpcs.sort((a, b) => a.distance - b.distance);
  const witnesses: CausalityInput['witnesses'] = nearbyNpcs.filter((n) => n.canSee).map((n) => ({ id: n.id, name: n.name, role: n.role, guard: n.guard, distance: n.distance }));
  for (const o of world.players.values()) {
    if (o.id === p.id || !o.online || o.hp <= 0) continue;
    const d = Math.hypot(o.x - p.x, o.z - p.z);
    if (d <= 28 && hasLineOfSight(o.x, o.z, p.x, p.z)) witnesses.push({ id: o.id, name: o.name, role: o.className, guard: false, distance: d });
  }
  let target: CausalityInput['target'];
  if (targetId) {
    const n = world.npcs.get(targetId), o = world.players.get(targetId), m = world.monsters.get(targetId);
    if (n) target = { id: n.id, name: n.name, kind: 'npc', role: n.role, guard: n.guard, combat: n.combat, alive: n.alive, gold: n.gold, distance: Math.hypot(n.x - p.x, n.z - p.z), hp: n.hp };
    else if (o && o.id !== p.id) target = { id: o.id, name: o.name, kind: 'player', alive: o.hp > 0, distance: Math.hypot(o.x - p.x, o.z - p.z), hp: o.hp };
    else if (m) target = { id: m.id, name: m.def.name, kind: 'monster', alive: m.state !== 'dead', distance: Math.hypot(m.x - p.x, m.z - p.z), hp: m.hp };
  }
  const station = STATIONS.find((s) => Math.hypot(s.x - p.x, s.z - p.z) < 8);
  const stats: Record<string, number> = {}; for (const k of STAT_KEYS) stats[k] = world.effStat(p, k);
  let bramDebtOpen = false; for (const q of world.quests.values()) if (q.templateId === 'q_bram_debt' && q.playerId === p.id && q.status === 'active') bramDebtOpen = true;
  return {
    player: { id: p.id, name: p.name, level: p.level, classId: p.classId, className: p.className, stats, gold: p.gold, bounty: p.bounty, hpPct: Math.round((p.hp / p.maxHp) * 100), jailed: isJailed(world, p), inventory: { ...p.inventory }, weaponItemId: p.weaponItemId, ledger: { ...p.ledger }, flags: { ...p.flags } },
    zone: { id: zone.id, name: zone.name, security: zone.security, prosperity: zone.prosperity, controllingFactionId: zone.controllingFactionId, flags: { ...zone.flags } },
    witnesses, nearbyNpcs, target, astralPhase: clock.astralPhase, isNight: world.isNight(), serverRollD100: roll,
    userActionXml: guard.xml, cleanText: guard.clean, injected: guard.injected,
    nearStation: station?.type, nearAltar: Math.hypot(p.x - TEMPLE_CENTER.x, p.z - TEMPLE_CENTER.z) <= 14, bramDebtOpen,
    monumentMaterials: MONUMENT_MATERIALS.filter((m) => (p.inventory[m] ?? 0) >= 2),
  };
}

/** c2s:free_action 진입점. 결과는 s2c:action_result로 통지되고, 테스트용으로 보고서도 돌려준다. */
export function resolveFreeAction(world: World, p: PlayerEntity, requestId: string, rawText: string, targetId?: string): Promise<ActionReport> {
  const rid = String(requestId ?? '').slice(0, 64) || world.uid('act');
  const reject = (narrative: string): Promise<ActionReport> => {
    world.emit(p.id, 's2c:action_result', { requestId: rid, outcome: 'failure', narrative, statDeltas: {}, goldDelta: 0 });
    return Promise.resolve({ requestId: rid, outcome: 'failure', narrative, results: [], intent: 'rejected' });
  };
  const text = String(rawText ?? '').trim();
  if (!text) return reject('아무 행동도 하지 않았다.');
  if (p.hp <= 0) return reject('쓰러진 몸은 아무것도 할 수 없다.');
  if (p.pendingActions >= MAX_PENDING) return reject('세계가 아직 방금 전의 행동을 저울질하고 있다. 잠시만.');
  const now = world.now();
  if (now - p.lastFreeActionAt < 1200) return reject('숨을 고르자. 너무 서두르면 세계가 따라오지 못한다.');
  p.lastFreeActionAt = now; p.pendingActions++; p.resolvingAction = true;
  const zoneId = p.zoneId;

  return world.queue.enqueue(zoneId, `act:${p.name}`, async (): Promise<ActionReport> => {
    try {
      if (p.hp <= 0) { const narrative = '행동에 옮기기도 전에 쓰러졌다.'; world.emit(p.id, 's2c:action_result', { requestId: rid, outcome: 'failure', narrative, statDeltas: {}, goldDelta: 0 }); return { requestId: rid, outcome: 'failure', narrative, results: [], intent: 'dead' }; }
      const guard = guardUserInput(text);
      const roll = world.roll();
      const input = buildInput(world, p, guard, targetId ? String(targetId).slice(0, 80) : undefined, roll); // 큐에서 "자기 차례"가 왔을 때의 최신 상태로 판정
      const goldBefore = p.gold;
      const verdict = await world.llm.judgeCausality(input);
      let outcome = guard.injected ? 'nullified' : verdict.outcome;
      let narrative = guard.injected ? `${p.name}은(는) ${guard.nullifiedNarrative}` : verdict.narrative;
      const calls = outcome === 'nullified' ? [] : verdict.toolCalls;
      // ── 불변 하네스 ──
      const results = executeToolCalls(world, calls, { actor: { kind: 'player', id: p.id }, zoneId, source: 'causality' });
      const okCalls = results.filter((r) => r.ok), bad = results.filter((r) => !r.ok);
      if (calls.length > 0 && okCalls.length === 0 && (outcome === 'success' || outcome === 'critical_success')) {
        outcome = 'failure';
        narrative = `${narrative} …그러나 세계는 그 결과를 허락하지 않았다. (${bad[0]?.reason ?? '하네스 거부'})`;
      }
      else if (bad.some((b) => b.reason?.includes('거리 초과')) && (outcome === 'success' || outcome === 'critical_success')) {
        // 손이 닿지 않아 일부만 이루어졌다: 서사가 실제로 일어난 일보다 앞서가지 않도록 등급을 낮추고 이유를 밝힌다
        outcome = 'partial';
        narrative = `${narrative} …다만 뜻한 바가 전부 이루어지지는 않았다. (상대가 너무 멀리 있다. 가까이 다가가 다시 시도하라)`;
      }
      const statDeltas: Partial<Record<StatKey, number>> = {};
      if (outcome !== 'nullified') {
        // 스탯: 1회 ±3 클램프
        for (const k of STAT_KEYS) {
          const raw = verdict.statDeltas[k]; if (!raw || !Number.isFinite(raw)) continue;
          const d = clamp(Math.round(raw), -HARNESS_LIMITS.stat, HARNESS_LIMITS.stat); if (!d) continue;
          world.setStat(p, k, p.stats[k] + d); statDeltas[k] = d;
        }
        if (outcome !== 'failure' || verdict.intent === 'assault') {
          for (const [k, v] of Object.entries(verdict.ledger)) if (LEDGER_LABELS[k] && k !== 'tradeProfit' && Number.isFinite(v) && v > 0) world.ledger(p, k, Math.min(2, Math.round(v)));
        }
        for (const t of verdict.tags.slice(0, 4)) { const tag = String(t).toLowerCase().replace(/[^a-z0-9_가-힣]/g, '').slice(0, 28); if (tag) world.tag(p, tag, outcome === 'critical_success' ? 9 : 6); }
        // ── 후속 훅: 커밋된 툴콜이 일으키는 2차 인과 ──
        for (const r of okCalls) {
          const c = r.call!;
          if (c.tool === 'spawn_monument') {
            const q = craftQuality(world, p, roll);
            afterCraft(world, p, c.motif, c.quality ?? q.quality, (c.quality ?? q.quality) >= 85, q.nightFull);
          } else if (c.tool === 'transfer_gold' && c.fromId === p.id && c.toId === 'npc_aurelia') progressQuest(world, p, 'pay', 'npc_aurelia', c.amount);
          else if (c.tool === 'transfer_item' && c.fromId === p.id) progressQuest(world, p, 'deliver', `${c.toId}:${c.itemId}`, c.qty);
          else if (c.tool === 'apply_damage' && c.targetId !== p.id) p.lastCombatAt = world.now();
        }
        const committed = okCalls.length > 0 || calls.length === 0;
        if (verdict.chronicle && committed && outcome !== 'failure' && outcome !== 'partial') world.chronicleEvent(verdict.intent, p.name, verdict.chronicle, zoneId, outcome === 'catastrophe' || outcome === 'critical_success' ? 3 : 2);
        if (verdict.rumor && committed && !okCalls.some((r) => r.tool === 'spread_rumor')) world.addRumor(verdict.rumor, '저잣거리', zoneId, true);
        world.gainXp(p, outcome === 'critical_success' ? 20 : outcome === 'success' ? 10 : 4);
        world.prof(p, verdict.intent === 'theft' || verdict.intent === 'jailbreak' ? 'stealth' : verdict.intent === 'craft' ? 'craft' : verdict.intent === 'ritual' || verdict.intent === 'rumor' ? 'lore' : 'combat');
      }
      p.isNew = false; p.dirty = true; p.selfDirty = true;
      const effects = okCalls.map((r) => r.effect).filter(Boolean).join(' · ');
      world.emit(p.id, 's2c:action_result', { requestId: rid, outcome, narrative, statDeltas, goldDelta: p.gold - goldBefore, rumor: verdict.rumor });
      if (effects) world.system(p.id, `[세계의 응답] ${effects}`);
      if (bad.length && outcome !== 'nullified') world.system(p.id, `[하네스 거부] ${bad.map((b) => `${b.tool}: ${b.reason}`).join(' / ')}`);
      // 같은 구역의 다른 방랑자들도 그 장면을 본다
      if (outcome !== 'nullified') for (const o of world.players.values()) if (o.online && o.id !== p.id && o.zoneId === zoneId && Math.hypot(o.x - p.x, o.z - p.z) < 60) world.chat('zone', p.name, `✦ ${narrative}`, { playerId: o.id });
      checkAwakening(world, p);
      return { requestId: rid, outcome, narrative, results, intent: verdict.intent };
    } finally {
      p.pendingActions = Math.max(0, p.pendingActions - 1); p.resolvingAction = p.pendingActions > 0; p.selfDirty = true;
    }
  }).catch((err) => {
    console.error('[causality error]', err);
    const narrative = '세계의 톱니바퀴가 잠시 헛돌았다. 아무 일도 일어나지 않았다.';
    world.emit(p.id, 's2c:action_result', { requestId: rid, outcome: 'failure', narrative, statDeltas: {}, goldDelta: 0 });
    return { requestId: rid, outcome: 'failure', narrative, results: [], intent: 'error' };
  });
}

/** 거래도 같은 구역 직렬 큐를 탄다 — 암살과 거래가 동시에 들어와도 FIFO로 하나씩 커밋된다 */
export function queuedTrade(world: World, p: PlayerEntity, npcId: string, mode: 'buy' | 'sell' | 'gift', itemId: string, qty: number): Promise<TradeResult> {
  const npc = world.npcs.get(String(npcId));
  const zoneId = npc?.zoneId ?? p.zoneId;
  return world.queue.enqueue(zoneId, `trade:${p.name}:${npcId}`, async () => {
    const res = trade(world, p, String(npcId), mode, String(itemId), qty);
    if (!res.ok) world.emit(p.id, 's2c:error', { code: 'trade_failed', message: res.message });
    else if (npc) {
      const rel = world.rel(npc.id, p.id);
      world.emit(p.id, 's2c:npc_reply', { npcId: npc.id, reply: '', emotion: npc.emotion, trust: Math.round(rel.trust), fear: Math.round(rel.fear), toolEffects: [res.message], shopItems: shopItemsFor(world, npc, p) });
    }
    p.selfDirty = true;
    return res;
  });
}
