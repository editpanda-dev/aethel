// 퀘스트: 시드 템플릿 + NPC가 issue_quest로 자율 발행하는 동적 퀘스트
import { itemName, type QuestObjectiveType, type QuestState } from '@aethel/shared';
import type { PlayerEntity } from './types';
import type { World } from './world';
import { checkAwakening } from './classEngine';

const giverCache = new WeakMap<World, Map<string, Set<string>>>();
export function invalidateQuestCache(world: World): void { giverCache.delete(world); }

export function questsForPlayer(world: World, playerId: string): QuestState[] {
  const out: QuestState[] = [];
  for (const q of world.quests.values()) if (q.playerId === playerId && q.status === 'active') out.push(q);
  return out;
}
export function openQuestsFrom(world: World, npcId: string, playerId: string): QuestState[] {
  const out: QuestState[] = [];
  for (const q of world.quests.values()) {
    if (q.giverNpcId !== npcId || q.status !== 'open') continue;
    if (q.playerId && q.playerId !== playerId) continue;
    if (!q.playerId && world.quests.has(`${q.id}:${playerId}`)) continue;
    out.push(q);
  }
  return out;
}
/** 이 플레이어에게 줄 퀘스트가 있는 NPC id 집합(스냅샷의 ! 표시용, 캐시) */
export function questGiversFor(world: World, playerId: string): Set<string> {
  let cache = giverCache.get(world); if (!cache) giverCache.set(world, (cache = new Map()));
  let set = cache.get(playerId);
  if (!set) {
    set = new Set();
    for (const q of world.quests.values()) {
      if (q.status !== 'open') continue;
      if (q.playerId ? q.playerId === playerId : !world.quests.has(`${q.id}:${playerId}`)) set.add(q.giverNpcId);
    }
    cache.set(playerId, set);
  }
  return set;
}

export function acceptQuest(world: World, p: PlayerEntity, questId: string): { ok: boolean; message: string; quest?: QuestState } {
  const q = world.quests.get(questId);
  if (!q || q.status !== 'open') return { ok: false, message: '이미 사라진 의뢰다.' };
  if (q.playerId && q.playerId !== p.id) return { ok: false, message: '다른 방랑자에게 맡겨진 의뢰다.' };
  const giver = world.npcs.get(q.giverNpcId);
  if (!giver?.alive) return { ok: false, message: '의뢰인이 더는 말을 할 수 없다.' };
  if (questsForPlayer(world, p.id).length >= 8) return { ok: false, message: '의뢰를 너무 많이 맡았다. (최대 8개)' };
  let quest: QuestState;
  if (q.playerId) { q.status = 'active'; quest = q; }
  else {
    const id = `${q.id}:${p.id}`;
    if (world.quests.has(id)) return { ok: false, message: '이미 맡았거나 끝낸 의뢰다.' };
    quest = { ...q, id, playerId: p.id, status: 'active', progress: 0, createdAt: world.now(), objective: { ...q.objective } };
    world.quests.set(id, quest);
  }
  world.dirtyQuests.add(quest.id); invalidateQuestCache(world); p.selfDirty = true;
  world.system(p.id, `의뢰 수락: 「${quest.title}」 — ${quest.objective.targetName} (0/${quest.objective.count})`);
  world.tag(p, 'quest_accept', 2);
  return { ok: true, message: '수락했다.', quest };
}

export function progressQuest(world: World, p: PlayerEntity, type: QuestObjectiveType, target: string, amount = 1): void {
  for (const q of world.quests.values()) {
    if (q.playerId !== p.id || q.status !== 'active' || q.objective.type !== type) continue;
    if (q.objective.target !== 'any' && q.objective.target !== target) continue;
    q.progress = Math.min(q.objective.count, q.progress + amount);
    world.dirtyQuests.add(q.id); p.selfDirty = true;
    if (q.progress >= q.objective.count) completeQuest(world, p, q);
  }
}

export function completeQuest(world: World, p: PlayerEntity, q: QuestState): void {
  q.status = 'completed'; world.dirtyQuests.add(q.id); invalidateQuestCache(world);
  const giver = world.npcs.get(q.giverNpcId);
  // 자원 보존: 보상은 의뢰인의 실제 지갑에서 나온다
  const pay = giver ? Math.min(q.rewardGold, Math.max(0, Math.floor(giver.gold))) : 0;
  if (giver && pay > 0) { giver.gold -= pay; giver.dirty = true; }
  world.addGold(p, pay);
  if (q.rewardItemId) world.giveItem(p, q.rewardItemId, 1);
  if (giver) world.changeRel(giver.id, p.id, q.rewardTrust, 0);
  world.gainXp(p, 30 + Math.round(q.rewardGold / 4));
  world.gainStat(p, 'fame', 2);
  world.tag(p, 'quest_done', 8); world.ledger(p, 'questsDone');
  const rewards = [pay > 0 ? `${pay}CR` : '', q.rewardItemId ? itemName(q.rewardItemId) : '', `${q.giverName}의 신뢰 +${q.rewardTrust}`].filter(Boolean).join(', ');
  world.system(p.id, `의뢰 완료: 「${q.title}」 — 보상: ${rewards}`);
  world.addFx({ kind: 'coin', x: p.x, y: p.y + 1.6, z: p.z, targetId: p.id });
  if (giver) { world.say(giver, pickDone(q.giverNpcId), 6000); giver.emotion = 'pleased'; }
  if (q.templateId === 'q_bram_debt') {
    world.ledger(p, 'bramSaved'); world.ledger(p, 'goodDeeds');
    const bram = world.npcs.get('npc_bram');
    if (bram) { bram.state.debtCleared = true; bram.goal = '은인을 위해 봉인했던 성좌 마력 단조를 다시 시작한다.'; for (const s of bram.shop) if (s.itemId === 'weapon_astral_blade') s.minTrust = 0; bram.dirty = true; }
    world.gainStat(p, 'fame', 8);
    const z = world.zones.get('forge_ward')!; z.prosperity = Math.min(100, z.prosperity + 5); world.zoneChanged('forge_ward');
    world.chronicleEvent('debt_cleared', p.name, `${p.name}이(가) 대장장이 브람의 삼백 크라운 채무를 대신 갚았다. 브람의 모루에 다시 별빛이 튄다.`, 'forge_ward', 2);
  }
  if (q.templateId === 'q_darius_boss') world.ledger(p, 'threatsRepelled');
  checkAwakening(world, p);
}
function pickDone(npcId: string): string {
  const m: Record<string, string> = {
    npc_aldric: '임무 완수 확인. 수고했다.', npc_krell: '…나쁘지 않다.', npc_orla: '숲이 숨을 쉰다. 고맙다.', npc_vesper: '오오! 표본이다, 표본!', npc_elara: '…인정합니다. 손이 돌을 알기 시작했군요.',
    npc_henrik: '허허헛! 이 맛에 뭍사람을 쓰지!', npc_darius: '장하오! 기사단의 한이 풀렸소!', npc_mira: '아이고 고마워라. 복 받을 거예요.', npc_sylva: '쓸 만하네. 장부에 적어 둘게.',
    npc_nyx: '공물을 받았느니라. 성좌가 너를 기억하리라.', npc_aurelia: '후후, 훌륭한 거래였답니다.', npc_bram: '이, 이 은혜를 어떻게… 고맙수다. 정말 고맙수다!',
  };
  return m[npcId] ?? '수고했네.';
}
