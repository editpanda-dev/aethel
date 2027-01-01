// L1 — 반성(Reflect). 4분 주기 또는 중대 사건 직후, "플레이어가 있는 활성 구역"의 NPC만 경량 LLM으로 기억·목표를 갱신한다.
import { executeToolCalls } from '../engine/harness';
import type { NpcEntity } from '../engine/types';
import type { World } from '../engine/world';
import { PERSONA_BY_ID } from './personas';

const REFLECT_INTERVAL = 240_000;

export function reflectNpc(world: World, n: NpcEntity): Promise<void> {
  const persona = PERSONA_BY_ID[n.id];
  n.nextReflectAt = world.now() + REFLECT_INTERVAL + world.rand() * 60_000;
  return world.queue.enqueue(n.zoneId, `reflect:${n.id}`, async () => {
    if (!n.alive || !persona) return;
    const zone = world.zones.get(n.zoneId)!;
    const clock = world.clock();
    const relationships = [...world.rels.values()].filter((r) => r.npcId === n.id && (Math.abs(r.trust - 10) > 8 || r.fear > 5))
      .map((r) => ({ playerId: r.playerId, playerName: world.players.get(r.playerId)?.name ?? '떠난 방랑자', trust: r.trust, fear: r.fear })).slice(0, 6);
    let openDynamicQuests = 0; for (const q of world.quests.values()) if (q.giverNpcId === n.id && q.dynamic && q.status !== 'completed') openDynamicQuests++;
    const result = await world.llm.npcReflect({
      npc: { id: n.id, name: n.name, persona, drives: n.drives, memory: n.memory, goal: n.goal, gold: n.gold, isMerchant: n.isMerchant, shop: n.shop.map((s) => ({ itemId: s.itemId, stock: s.stock, mult: s.mult })), zoneId: n.zoneId, state: n.state },
      recentZoneEvents: n.pendingEvents.slice(-5), rumors: world.rumors.slice(-4).map((r) => r.text), relationships,
      zone: { id: zone.id, name: zone.name, security: zone.security, prosperity: zone.prosperity, controllingFactionId: zone.controllingFactionId, flags: zone.flags },
      astralPhase: clock.astralPhase, isNight: world.isNight(), roll: world.roll(), openDynamicQuests,
    });
    if (!n.alive) return; // LLM 대기 중 사망했다면 아무것도 커밋하지 않는다
    n.memory = result.updatedMemorySummary || n.memory; n.goal = result.newGoal || n.goal; n.pendingEvents.length = 0; n.dirty = true;
    const res = executeToolCalls(world, result.optionalToolCalls.slice(0, 2), { actor: { kind: 'npc', id: n.id }, zoneId: n.zoneId, source: 'reflect' });
    for (const r of res) if (r.ok && r.tool === 'adjust_price') world.say(n, '…시세를 고쳐 적어야겠군.', 4000);
  }).catch((err) => { console.error('[reflect error]', n.id, err); });
}

/** 1초마다 호출: 반성 시각이 된 NPC를 한 번에 한 명만 큐에 올린다(비용 상한) */
export function maybeReflect(world: World): void {
  const now = world.now();
  const active = new Set<string>(); for (const p of world.players.values()) if (p.online) active.add(p.zoneId);
  if (active.size === 0) return;
  for (const n of world.npcs.values()) {
    if (!n.alive || !n.persistent || n.nextReflectAt > now || !active.has(n.zoneId)) continue;
    void reflectNpc(world, n);
    return;
  }
}
