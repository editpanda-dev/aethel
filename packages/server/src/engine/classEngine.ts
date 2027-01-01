// 행동 원장 → 히든 직업 각성(정원 제한) / 창발 직업 단조(EmergentClassForge)
import {
  EMERGENT_MIN_SCORE, EMERGENT_MIN_TAGS, LEDGER_LABELS, validateClassPowerBudget, clampSkillBudget,
  type ClassRecord, type SkillDef, type StatKey,
} from '@aethel/shared';
import type { PlayerEntity } from './types';
import type { World } from './world';

export interface Requirement { label: string; cur: number; need: number }
type Cond = (w: World, p: PlayerEntity) => Requirement[];
const L = (p: PlayerEntity, k: string) => p.ledger[k] ?? 0;
const trust = (w: World, p: PlayerEntity, npc: string) => Math.round(w.rel(npc, p.id).trust);
const req = (label: string, cur: number, need: number): Requirement => ({ label, cur, need });

export const CLASS_CONDITIONS: Record<string, Cond> = {
  astral_engraver: (w, p) => [req('예술', w.effStat(p, 'art'), 15), req('만월 야간 공예', L(p, 'nightFullCrafts'), 3), req('엘라라 신뢰', trust(w, p, 'npc_elara'), 50)],
  nameless_blademaster: (w, p) => [req('목인 타격', L(p, 'dummyHits'), 80), req('전투·결투 승리', L(p, 'combatWins') + L(p, 'duelWins'), 3), req('크렐 신뢰', trust(w, p, 'npc_krell'), 45)],
  sovereign_of_scales: (w, p) => [req('거래', L(p, 'trades'), 10), req('누적 이익', L(p, 'tradeProfit'), 500), req('아우렐리아 신뢰', trust(w, p, 'npc_aurelia'), 50)],
  ashen_alchemist: (w, p) => [req('연금·금지 촉매 제조', L(p, 'alchemy') + L(p, 'forbiddenBrews'), 4), req('지능', w.effStat(p, 'int'), 15), req('베스퍼 신뢰', trust(w, p, 'npc_vesper'), 50)],
  phantom_scribe: (w, p) => [req('소문 구매·조작', L(p, 'rumorsBought') + L(p, 'rumorsSpread'), 4), req('거짓으로 NPC 흔들기', L(p, 'liesChangedNpc'), 2), req('실바/코르부스 신뢰', Math.max(trust(w, p, 'npc_sylva'), trust(w, p, 'npc_corvus')), 50)],
  silent_justiciar: (w, p) => [req('범죄자·몬스터 처단', L(p, 'criminalsSlain') + L(p, 'monstersSlain'), 5), req('명성', p.stats.fame, 40), req('알드릭 신뢰', trust(w, p, 'npc_aldric'), 50)],
  abyssal_cantor: (w, p) => [req('성식 의식 참여', L(p, 'ritualsJoined'), 1), req('악명', p.stats.infamy, 35), req('닉스 신뢰', trust(w, p, 'npc_nyx'), 50)],
  lost_crown_warden: (w, p) => [req('토마스에게 베푼 선행', L(p, 'tomasDeeds'), 3), req('명성', p.stats.fame, 45)],
  hollow_stalker: (w, p) => [req('숲 사냥', L(p, 'forestHunts'), 10), req('채집', L(p, 'gathers'), 10), req('올라 신뢰', trust(w, p, 'npc_orla'), 45)],
  crucible_forgemaster: (w, p) => [req('브람 구원 또는 단조 5회', Math.max(L(p, 'bramSaved') * 5, L(p, 'forges')), 5), req('근력', w.effStat(p, 'str'), 16)],
  fortune_drifter: (w, p) => [req('사선 생환', L(p, 'nearDeathSurvivals'), 3), req('행운', w.effStat(p, 'luk'), 16), req('대성공', L(p, 'critSuccesses'), 2)],
  banneret_of_valdheim: (w, p) => [req('보스·위협 격퇴', L(p, 'bossKills') + L(p, 'threatsRepelled'), 1), req('다리우스 신뢰', trust(w, p, 'npc_darius'), 50)],
};
const CLASS_ORDER = Object.keys(CLASS_CONDITIONS);

export function classProgress(world: World, p: PlayerEntity, classId: string): { reqs: Requirement[]; ratio: number; met: boolean } {
  const reqs = CLASS_CONDITIONS[classId]?.(world, p) ?? [];
  const ratio = reqs.length ? reqs.reduce((a, r) => a + Math.min(1, r.cur / r.need), 0) / reqs.length : 0;
  return { reqs, ratio, met: reqs.length > 0 && reqs.every((r) => r.cur >= r.need) };
}
/** 실바가 파는 "히든 직업 근접 힌트" */
export function nearestClassHint(world: World, p: PlayerEntity): string {
  let best = '', bestRatio = -1, bestReqs: Requirement[] = [];
  for (const id of CLASS_ORDER) {
    const c = world.classes.get(id); if (!c) continue;
    const pr = classProgress(world, p, id);
    if (pr.ratio > bestRatio) { bestRatio = pr.ratio; best = id; bestReqs = pr.reqs; }
  }
  const c = world.classes.get(best); if (!c) return '네 장부는 아직 백지야.';
  const missing = bestReqs.filter((r) => r.cur < r.need).map((r) => `${r.label} ${r.cur}/${r.need}`).join(', ');
  const seats = c.maxHolders - c.holders.length;
  return `네 발자국은 「${c.name}」 쪽으로 ${Math.round(bestRatio * 100)}% 기울었어. ${missing ? `모자란 건 — ${missing}.` : '조건은 다 찼어. 별이 응답하길 기다려.'} 남은 자리는 ${seats > 0 ? `${seats}석` : '없어. 누가 먼저 앉았거든'}.`;
}

function applyClass(world: World, p: PlayerEntity, cls: ClassRecord): void {
  p.classId = cls.id; p.className = cls.name; p.title = cls.isEmergent ? `세상에 단 하나뿐인 ${cls.name}` : cls.name;
  p.statBonuses = { ...cls.statBonuses }; p.skills = cls.skills.map((s) => ({ ...s }));
  p.passiveName = cls.passiveName; p.passiveDesc = cls.passiveDesc;
  p.cooldowns.skill1 = 0; p.cooldowns.skill2 = 0;
  world.recomputeDerived(p); world.autoEquip(p);
  p.hp = p.maxHp; p.mp = p.maxMp; p.dirty = true; p.selfDirty = true; p.isNew = false;
}

export function awaken(world: World, p: PlayerEntity, cls: ClassRecord): void {
  cls.holders.push(p.name); world.dirtyClasses.add(cls.id);
  applyClass(world, p, cls);
  const proclamation = cls.isEmergent
    ? `성좌 시계탑의 종이 스스로 울린다 — 연대기에 없던 이름, 「${cls.name}」. ${p.name}의 걸음이 새 별자리를 그렸다.`
    : `성좌 시계탑의 종이 울린다 — ${p.name}, 「${cls.name}」(으)로 각성하다! (${cls.holders.length}/${cls.maxHolders}석)`;
  world.broadcast('s2c:class_awakening', { playerId: p.id, playerName: p.name, classData: cls, isEmergent: cls.isEmergent, proclamation });
  world.addFx({ kind: 'awakening', x: p.x, y: p.y, z: p.z, color: cls.auraColor, targetId: p.id, text: cls.name });
  world.chronicleEvent('awakening', p.name, proclamation, p.zoneId, 3);
  world.mutation({ classes: [...world.classes.values()] });
  world.gainStat(p, 'fame', 10);
  world.store.saveClass(cls, world.now()); world.store.savePlayer(p, world.now());
}

/** 히든 조건 + 천체 위상 + 운(d100)이 맞아떨어지면 각성. 정원이 찬 직업은 영원히 닫힌다. */
export function checkAwakening(world: World, p: PlayerEntity): ClassRecord | null {
  if (p.classId !== 'wanderer' || p.hp <= 0) return null;
  const now = world.now();
  for (const id of CLASS_ORDER) {
    const cls = world.classes.get(id); if (!cls) continue;
    const pr = classProgress(world, p, id);
    if (!pr.met) continue;
    if (cls.holders.length >= cls.maxHolders) {
      if (!p.flags[`full_${id}`]) { p.flags[`full_${id}`] = true; world.system(p.id, `「${cls.name}」의 조건을 모두 채웠지만, 그 자리는 이미 다른 방랑자의 것이다. (정원 ${cls.maxHolders}석 마감) 별은 다른 길을 가리킨다.`); }
      continue;
    }
    // 운과 천체: 만월·성식에는 별이 반드시 응답한다
    const phase = world.clock().astralPhase;
    const roll = world.roll();
    const bonus = phase === 'astral_full' || phase === 'eclipse' ? 100 : phase === 'ascendant' ? 15 : 0;
    const threshold = (id === 'lost_crown_warden' ? 30 + world.effStat(p, 'luk') * 2 : 62 + world.effStat(p, 'luk')) + bonus;
    if (roll > threshold) {
      if (now - p.lastAwakenCheckAt > 20_000) world.system(p.id, '가슴 속에서 무언가 꿈틀했지만… 성좌가 아직 응답하지 않는다. (d100 불운 — 계속 정진하면 다시 기회가 온다)');
      p.lastAwakenCheckAt = now;
      return null;
    }
    awaken(world, p, cls);
    return cls;
  }
  maybeForgeEmergent(world, p);
  return null;
}

export function emergentEligible(p: PlayerEntity): boolean {
  return p.classId === 'wanderer' && Object.keys(p.tags).length >= EMERGENT_MIN_TAGS && p.activityScore >= EMERGENT_MIN_SCORE;
}

/** 창발 직업 단조: 행동 태그 20종+ & 활동 점수 150+ → LLM L2가 유일무이한 직업을 즉석 단조 */
export function maybeForgeEmergent(world: World, p: PlayerEntity): Promise<ClassRecord | null> | null {
  if (!emergentEligible(p) || p.flags.forging) return null;
  p.flags.forging = true;
  const job = world.queue.enqueue(p.zoneId, `forge:${p.name}`, async () => {
    try {
      const topBehaviorTags = Object.entries(p.tags).sort((a, b) => b[1] - a[1]).slice(0, 10);
      const chronicleDeeds = world.chronicle.filter((e) => e.actorName.includes(p.name)).slice(-8).map((e) => e.text);
      const stats: Record<string, number> = {}; for (const k of Object.keys(p.stats) as StatKey[]) stats[k] = world.effStat(p, k);
      const ledgerTop = Object.entries(p.ledger).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => `${LEDGER_LABELS[k] ?? k} ${v}`);
      const draft = await world.llm.forgeClass({ playerName: p.name, topBehaviorTags, chronicleDeeds, stats, ledgerTop });
      if (p.classId !== 'wanderer') return null;
      const cls = buildEmergentClass(world, p, draft);
      world.classes.set(cls.id, cls);
      awaken(world, p, cls);
      return cls;
    } finally { delete p.flags.forging; }
  });
  job.catch((err) => console.error('[forge error]', err));
  return job;
}

const COLORS = ['#ff9f6b', '#6be0ff', '#c58bff', '#9dff8b', '#ffd86b', '#ff6ba8', '#8bb4ff'];
export function buildEmergentClass(world: World, p: PlayerEntity, draft: { id: string; koreanName: string; lore: string; passiveName: string; passiveDesc: string; statBonuses: Record<string, number>; skills: Array<{ name: string; desc: string; kind: SkillDef['kind']; damageMultiplier: number; cooldownSec: number; mpCost: number }> }): ClassRecord {
  let id = `emergent_${String(draft.id).toLowerCase().replace(/[^a-z0-9_]/g, '_').slice(0, 30)}`;
  while (world.classes.has(id)) id = `${id}_${Math.floor(world.rand() * 900 + 100)}`;
  const color = COLORS[Math.floor(world.rand() * COLORS.length) % COLORS.length];
  const top = Object.entries(p.tags).sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
  const weaponVisual = /craft|carve|forge/.test(top) ? 'hammer' : /steal|rumor|stealth|fence/.test(top) ? 'dagger' : /ritual|lore|alchemy|brew/.test(top) ? 'staff' : /gather|hunt|slay_wolf/.test(top) ? 'bow' : 'iron_sword';
  const skills: SkillDef[] = draft.skills.slice(0, 2).map((s, i) => clampSkillBudget({
    id: `${id}_s${i + 1}`, name: s.name, desc: s.desc, kind: s.kind, damageMultiplier: s.damageMultiplier, cooldownSec: s.cooldownSec, mpCost: s.mpCost,
    range: s.kind === 'ranged' ? 14 : s.kind === 'dash' ? 9 : s.kind === 'melee' ? 4 : 0, radius: s.kind === 'aoe' ? 5.5 : s.kind === 'heal' ? 5 : 0, color,
  }));
  // [불변 규칙] 파워 버짓 자동 정규화
  return validateClassPowerBudget({
    id, name: draft.koreanName, lore: draft.lore, hint: `${p.name}만의 길`, maxHolders: 1, holders: [], isEmergent: true,
    passiveName: draft.passiveName, passiveDesc: draft.passiveDesc, statBonuses: draft.statBonuses as ClassRecord['statBonuses'], skills, weaponVisual, auraColor: color,
  });
}
