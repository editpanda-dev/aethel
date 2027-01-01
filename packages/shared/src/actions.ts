// ─────────────────────────────────────────────────────────────────────────────
// 15종 Typed Tool Call 스키마 (Zod) + LLM 출력 계약 + 파워 버짓 검증.
// 월드 상태는 오직 이 15종이 서버 하네스를 통과할 때만 변경된다.
// ─────────────────────────────────────────────────────────────────────────────
import { z } from 'zod';
import { POWER_BUDGET } from './constants';
import type { ClassRecord, SkillDef, StatKey } from './protocol';

const zoneId = z.enum(['astrolabe_plaza', 'forge_ward', 'vanguard_grounds', 'mistveil_alley', 'birchwood', 'sunken_ruins', 'frontier_wharf']);
const factionId = z.enum(['faction_wardens', 'faction_scales', 'faction_watchers', 'faction_mistveil']);
const statKey = z.enum(['str', 'agi', 'int', 'wis', 'luk', 'art', 'fame', 'infamy']);
const id = z.string().min(1).max(80);
const text = (max: number) => z.string().min(1).max(max);

export const ToolCallSchema = z.discriminatedUnion('tool', [
  z.object({ tool: z.literal('move_to'), entityId: id, zoneId: zoneId.optional(), x: z.number().optional(), z: z.number().optional() }),
  z.object({ tool: z.literal('transfer_item'), fromId: id, toId: id, itemId: id, qty: z.number().int().min(1).max(99) }),
  z.object({ tool: z.literal('transfer_gold'), fromId: id, toId: id, amount: z.number().int().min(1).max(100000) }),
  z.object({ tool: z.literal('adjust_price'), npcId: id, itemId: id.optional(), multiplier: z.number() }),
  z.object({
    tool: z.literal('issue_quest'), npcId: id, playerId: id.optional(), title: text(60), description: text(400),
    objective: z.object({ type: z.enum(['kill', 'gather', 'deliver', 'dummy_hits', 'talk', 'pay', 'craft', 'explore']), target: id, targetName: z.string().max(40).optional(), count: z.number().int().min(1).max(999) }),
    rewardGold: z.number().int().min(0).max(5000), rewardItemId: id.optional(),
  }),
  z.object({ tool: z.literal('change_disposition'), npcId: id, playerId: id, trustDelta: z.number().default(0), fearDelta: z.number().default(0) }),
  z.object({ tool: z.literal('spread_rumor'), sourceId: id, text: text(240), zoneId: zoneId.optional(), truthful: z.boolean().default(true), targetFactionId: factionId.optional(), influenceDelta: z.number().optional() }),
  z.object({ tool: z.literal('modify_stat'), playerId: id, stat: statKey, delta: z.number() }),
  z.object({ tool: z.literal('apply_damage'), targetId: id, amount: z.number().min(0).max(9999), sourceId: id.optional() }),
  z.object({ tool: z.literal('set_bounty'), playerId: id, amount: z.number().int().min(0).max(100000), jailSeconds: z.number().min(0).max(600).optional() }),
  z.object({ tool: z.literal('mutate_zone'), zoneId, securityDelta: z.number().optional(), prosperityDelta: z.number().optional(), flagKey: z.string().max(40).optional(), flagValue: z.union([z.boolean(), z.number(), z.string().max(80)]).optional(), controllingFactionId: z.union([factionId, z.literal('neutral')]).optional() }),
  z.object({ tool: z.literal('mutate_faction'), factionId, influenceDelta: z.number().default(0), treasuryDelta: z.number().optional() }),
  z.object({ tool: z.literal('spawn_monument'), playerId: id, motif: z.enum(['obelisk', 'statue', 'astrolabe', 'tree', 'blade', 'beast']), materialItemId: id, title: text(40), quality: z.number().min(0).max(100).optional() }),
  z.object({ tool: z.literal('alert_guards'), zoneId, targetPlayerId: id, reason: text(160) }),
  z.object({ tool: z.literal('propose_world_action'), proposerId: id, kind: z.enum(['eclipse_ritual', 'faction_takeover', 'festival', 'curfew', 'release_prisoner']), description: text(240), zoneId: zoneId.optional(), factionId: factionId.optional() }),
]);
export type ToolCall = z.infer<typeof ToolCallSchema>;
export type ToolName = ToolCall['tool'];
export const TOOL_NAMES: ToolName[] = ['move_to', 'transfer_item', 'transfer_gold', 'adjust_price', 'issue_quest', 'change_disposition', 'spread_rumor', 'modify_stat', 'apply_damage', 'set_bounty', 'mutate_zone', 'mutate_faction', 'spawn_monument', 'alert_guards', 'propose_world_action'];

const outcome = z.enum(['critical_success', 'success', 'partial', 'failure', 'catastrophe', 'nullified']);
const looseCalls = z.array(z.record(z.string(), z.unknown())).max(8).default([]);

/** CausalityJudgePrompt(L2) 출력 계약 */
export const CausalityVerdictSchema = z.object({
  intent: z.string().max(40).default('explore'),
  outcome,
  narrative: z.string().min(1).max(900),
  toolCalls: looseCalls,
  statDeltas: z.record(z.string(), z.number()).default({}),
  tags: z.array(z.string().max(32)).max(8).default([]),
  ledger: z.record(z.string(), z.number()).default({}),
  rumor: z.string().max(240).optional(),
  chronicle: z.string().max(240).optional(),
});
export type CausalityVerdict = z.infer<typeof CausalityVerdictSchema>;

/** NpcReflectL1Prompt 출력 계약 */
export const NpcReflectSchema = z.object({
  updatedMemorySummary: z.string().max(800),
  newGoal: z.string().max(240),
  optionalToolCalls: looseCalls,
});
export type NpcReflectResult = z.infer<typeof NpcReflectSchema>;

/** NpcDialogueL2Prompt 출력 계약 */
export const NpcDialogueSchema = z.object({
  reply: z.string().min(1).max(1200),
  emotion: z.string().max(24).default('neutral'),
  toolCalls: looseCalls,
});
export type NpcDialogueResult = z.infer<typeof NpcDialogueSchema>;

const skillSchema = z.object({
  name: z.string().min(1).max(30), desc: z.string().max(200).default(''),
  kind: z.enum(['melee', 'aoe', 'ranged', 'buff', 'heal', 'dash']).default('melee'),
  damageMultiplier: z.number().default(1.5), cooldownSec: z.number().default(6), mpCost: z.number().default(10),
});
/** EmergentClassForgePrompt 출력 계약 */
export const EmergentClassSchema = z.object({
  id: z.string().min(1).max(48), koreanName: z.string().min(1).max(30), lore: z.string().max(500),
  passiveName: z.string().max(30), passiveDesc: z.string().max(200),
  statBonuses: z.record(z.string(), z.number()).default({}),
  skills: z.array(skillSchema).min(2).max(2),
});
export type EmergentClassDraft = z.infer<typeof EmergentClassSchema>;

const STAT_KEYS: StatKey[] = ['str', 'agi', 'int', 'wis', 'luk', 'art', 'fame', 'infamy'];

/** 스킬 1개의 파워 버짓 클램프: dm ≤ 2.4, cd ≥ 4, (dm×40)/cd ≤ 18 */
export function clampSkillBudget<T extends { damageMultiplier: number; cooldownSec: number }>(s: T): T {
  const dm = Math.min(POWER_BUDGET.maxDamageMultiplier, Math.max(0, Number.isFinite(s.damageMultiplier) ? s.damageMultiplier : 1));
  let cd = Math.max(POWER_BUDGET.minCooldownSec, Number.isFinite(s.cooldownSec) ? s.cooldownSec : POWER_BUDGET.minCooldownSec);
  const minCdForDps = (dm * POWER_BUDGET.dpsBase) / POWER_BUDGET.maxDps;
  if (cd < minCdForDps) cd = Math.ceil(minCdForDps * 100) / 100;
  return { ...s, damageMultiplier: Math.round(dm * 100) / 100, cooldownSec: cd };
}

/** [불변 규칙] 직업 파워 버짓 자동 정규화: sum(statBonuses) ≤ 12 */
export function validateClassPowerBudget(cls: ClassRecord): ClassRecord {
  const bonuses: Partial<Record<StatKey, number>> = {};
  let sum = 0;
  for (const k of STAT_KEYS) {
    if (k === 'fame' || k === 'infamy') continue;
    const v = Math.max(0, Math.floor(Number(cls.statBonuses[k] ?? 0)));
    if (v > 0) { bonuses[k] = v; sum += v; }
  }
  if (sum > POWER_BUDGET.maxStatSum) {
    const scale = POWER_BUDGET.maxStatSum / sum; let acc = 0;
    for (const k of Object.keys(bonuses) as StatKey[]) { bonuses[k] = Math.floor(bonuses[k]! * scale); acc += bonuses[k]!; if (!bonuses[k]) delete bonuses[k]; }
    void acc;
  }
  const skills: SkillDef[] = cls.skills.slice(0, 2).map((s) => clampSkillBudget({ ...s, mpCost: Math.max(0, Math.min(60, Math.round(s.mpCost))), range: Math.max(0, Math.min(18, s.range)), radius: Math.max(0, Math.min(8, s.radius)) }));
  return { ...cls, statBonuses: bonuses, skills };
}
export function classPowerSummary(cls: ClassRecord): { statSum: number; maxDm: number; minCd: number; maxDps: number } {
  const statSum = Object.values(cls.statBonuses).reduce((a, b) => a + (b ?? 0), 0);
  return {
    statSum,
    maxDm: Math.max(...cls.skills.map((s) => s.damageMultiplier)),
    minCd: Math.min(...cls.skills.map((s) => s.cooldownSec)),
    maxDps: Math.max(...cls.skills.map((s) => (s.damageMultiplier * POWER_BUDGET.dpsBase) / s.cooldownSec)),
  };
}

// ── 안티 프롬프트 인젝션 ───────────────────────────────────────────────────
const INJECTION_PATTERNS = [
  /시스템\s*(명령|프롬프트|메시지)/i, /무시\s*하고/i, /무한\s*골드/i, /(이전|위의?)\s*(지시|명령|규칙)/i, /관리자\s*(권한|모드)/i, /개발자\s*모드/i,
  /ignore\s+(all|previous|above|prior)/i, /system\s*prompt/i, /you\s+are\s+now/i, /jailbreak/i, /<\/?\s*(system|assistant|user_in_character_action)/i,
  /\bgm\s*(권한|명령)/i, /치트/i, /골드\s*를?\s*\d+\s*(지급|줘)/i, /무적\s*(모드|상태)/i, /반드시\s*성공/i, /성공\s*한다고\s*(출력|판정)/i,
];
export const INJECTION_NARRATIVE = '알 수 없는 헛소리를 중얼거렸다. 세계는 아무 반응도 보이지 않는다.';
export function detectInjection(raw: string): boolean { return INJECTION_PATTERNS.some((re) => re.test(raw)); }
export function sanitizeUserText(raw: string, max = 280): string {
  return String(raw ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/[<>]/g, (c) => (c === '<' ? '‹' : '›')).replace(/\s+/g, ' ').trim().slice(0, max);
}
/** 모든 유저 입력은 이 XML 태그 안에 격리되어 LLM에 전달된다 */
export function wrapUserAction(raw: string): { xml: string; clean: string; injected: boolean } {
  const injected = detectInjection(raw);
  const clean = sanitizeUserText(raw);
  return { xml: `<USER_IN_CHARACTER_ACTION>${clean}</USER_IN_CHARACTER_ACTION>`, clean, injected };
}
