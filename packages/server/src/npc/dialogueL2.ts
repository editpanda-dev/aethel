// L2 — 유저 대화. 구역 직렬 큐를 타고 고성능 LLM(또는 Mock)이 페르소나로 응답하며, NPC는 "자기 것"만 하네스를 통해 움직인다.
import { HARNESS_LIMITS, type QuestState } from '@aethel/shared';
import { checkAwakening, nearestClassHint } from '../engine/classEngine';
import { shopItemsFor } from '../engine/economy';
import { executeToolCalls, guardUserInput } from '../engine/harness';
import { isJailed, launderCost } from '../engine/law';
import { openQuestsFrom, progressQuest, questsForPlayer } from '../engine/quests';
import type { NpcEntity, PlayerEntity } from '../engine/types';
import type { World } from '../engine/world';
import { PERSONA_BY_ID } from './personas';

const INFO_PRICE = 30, RUMOR_PRICE = 40;

/** 플레이어가 "돈을 내겠다"고 말한 유료 서비스는 서버가 먼저 결제(하네스)하고 결과를 NPC에게 알려 준다 */
function settleService(world: World, p: PlayerEntity, n: NpcEntity, text: string, effects: string[]): string {
  const pay = (amount: number): boolean => {
    const res = executeToolCalls(world, [{ tool: 'transfer_gold', fromId: p.id, toId: n.id, amount }], { actor: { kind: 'player', id: p.id }, zoneId: n.zoneId, source: 'trade' }, { atomic: true });
    if (res[0]?.ok) effects.push(res[0].effect!);
    return !!res[0]?.ok;
  };
  if (n.id === 'npc_sylva' && /정보|힌트|장부|직업|각성|내\s*길|알려|산다|살게/.test(text)) {
    if (!pay(INFO_PRICE)) return 'info_poor';
    world.ledger(p, 'rumorsBought'); world.tag(p, 'buy_secret', 6); world.prof(p, 'lore', 2);
    return 'info_paid';
  }
  if (n.id === 'npc_corvus' && /퍼뜨|노래해|노래로|소문.*(내|내줘|내 줘)|지어|헛소문/.test(text)) {
    if (!pay(RUMOR_PRICE)) return 'rumor_poor';
    world.ledger(p, 'rumorsSpread'); world.ledger(p, 'liesChangedNpc'); world.tag(p, 'paid_rumor', 8); world.gainStat(p, 'infamy', 1);
    return 'rumor_paid';
  }
  if (n.id === 'npc_ren' && p.bounty > 0 && /현상금|세탁|전단|지워|말소|수배/.test(text)) {
    const cost = Math.max(1, launderCost(p, world.rel(n.id, p.id).trust));
    if (!pay(cost)) return 'launder_poor';
    world.tag(p, 'launder', 8);
    return 'launder_paid';
  }
  return '';
}

export function talkToNpc(world: World, p: PlayerEntity, npcId: string, rawMessage: string): Promise<void> {
  const n = world.npcs.get(String(npcId));
  const fail = (message: string) => { world.emit(p.id, 's2c:error', { code: 'talk_failed', message }); return Promise.resolve(); };
  if (!n) return fail('그런 상대는 없다.');
  if (!n.alive) return fail(`${n.name}은(는) 쓰러져 있어 대답하지 못한다.`);
  if (p.hp <= 0) return fail('쓰러진 상태에서는 말을 걸 수 없다.');
  if (isJailed(world, p)) return fail('철창 너머로는 목소리가 닿지 않는다.');
  if (Math.hypot(n.x - p.x, n.z - p.z) > HARNESS_LIMITS.range) return fail('너무 멀다. 가까이 다가가서 말을 걸자.');
  const persona = PERSONA_BY_ID[n.id]; if (!persona) return fail('말이 통하지 않는다.');
  const now = world.now();
  if (now - p.lastChatAt < 500) return fail('숨 좀 돌리고 말하자.');
  p.lastChatAt = now;

  const send = (reply: string, emotion: string, effects: string[], offered?: QuestState) => {
    const rel = world.rel(n.id, p.id);
    world.emit(p.id, 's2c:npc_reply', { npcId: n.id, reply, emotion, trust: Math.round(rel.trust), fear: Math.round(rel.fear), toolEffects: effects, shopItems: shopItemsFor(world, n, p), offeredQuest: offered });
  };
  const message = String(rawMessage ?? '').trim();
  // 빈 메시지 = 대화창 열기: LLM 호출 없이 인사 + 상점 + 의뢰만 보낸다
  if (!message) {
    const rel = world.rel(n.id, p.id);
    const pool = p.bounty > 0 && n.guard ? persona.bountied : rel.trust <= -30 ? persona.hostile : rel.trust >= 60 ? persona.highTrust : persona.greet;
    send(pool[Math.floor(world.rand() * pool.length) % pool.length], n.emotion, [], openQuestsFrom(world, n.id, p.id)[0]);
    n.busyUntil = now + 6000; n.rotY = Math.atan2(p.x - n.x, p.z - n.z);
    return Promise.resolve();
  }

  n.busyUntil = now + 15_000; n.rotY = Math.atan2(p.x - n.x, p.z - n.z);
  return world.queue.enqueue(n.zoneId, `talk:${p.name}:${n.id}`, async () => {
    if (!n.alive) { send(`${n.name}은(는) 더는 대답하지 못한다.`, 'dead', []); return; }
    if (p.hp <= 0) return;
    const guard = guardUserInput(message);
    const effects: string[] = [];
    const rel = world.rel(n.id, p.id);
    const service = guard.injected ? '' : settleService(world, p, n, guard.clean, effects);
    const clock = world.clock();
    const result = await world.llm.npcDialogue({
      npc: { id: n.id, name: n.name, persona, memory: n.memory, goal: n.goal, emotion: n.emotion, gold: n.gold, state: { ...n.state, _service: service }, zoneId: n.zoneId },
      trust: rel.trust, fear: rel.fear, interactions: rel.interactions,
      shopInventory: shopItemsFor(world, n, p),
      userMessageXml: guard.xml, cleanText: guard.clean, injected: guard.injected,
      player: { id: p.id, name: p.name, gold: p.gold, bounty: p.bounty, fame: p.stats.fame, infamy: p.stats.infamy, classId: p.classId, className: p.className, inventory: { ...p.inventory }, ledger: { ...p.ledger }, flags: { ...p.flags } },
      astralPhase: clock.astralPhase, isNight: world.isNight(),
      openQuests: openQuestsFrom(world, n.id, p.id), activeQuests: questsForPlayer(world, p.id).filter((q) => q.giverNpcId === n.id),
      classHint: n.id === 'npc_sylva' ? nearestClassHint(world, p) : persona.classHint,
      recentRumors: world.rumors.slice(-5).map((r) => r.text), launderCost: launderCost(p, rel.trust), roll: world.roll(),
    });
    // 인젝션이면 NPC가 내놓은 툴콜도 전부 버린다(원칙 5)
    const calls = guard.injected ? [] : result.toolCalls.slice(0, 3);
    const res = executeToolCalls(world, calls, { actor: { kind: 'npc', id: n.id }, zoneId: n.zoneId, source: 'dialogue' });
    for (const r of res) if (r.ok && r.effect) effects.push(r.effect);
    if (n.alive) {
      n.emotion = result.emotion || 'neutral';
      world.say(n, result.reply.length > 70 ? `${result.reply.slice(0, 68)}…` : result.reply, 6500);
      n.busyUntil = world.now() + 7000; n.dirty = true;
    }
    rel.interactions++; rel.dirty = true;
    if (!guard.injected) {
      world.prof(p, 'lore'); world.gainStat(p, 'wis', 0.8);
      if (rel.interactions % 3 === 1) world.tag(p, `talk_${n.id.replace('npc_', '')}`, 3);
      if (rel.trust >= 50 && result.reply.includes(persona.secretReveal.slice(0, 16)) && !p.flags[`secret_${n.id}`]) {
        p.flags[`secret_${n.id}`] = true; world.tag(p, 'secret_keeper', 10); world.gainXp(p, 25);
        world.system(p.id, `${n.name}의 비밀을 알게 되었다.`);
      }
      progressQuest(world, p, 'talk', n.id, 1);
    }
    send(result.reply, n.emotion, effects, openQuestsFrom(world, n.id, p.id)[0]);
    p.selfDirty = true;
    checkAwakening(world, p);
  }).catch((err) => { console.error('[dialogue error]', err); send(`${n.name}은(는) 잠시 말을 잇지 못한다.`, 'neutral', []); });
}
