// 2티어 LLM 라우터: L1(경량: Haiku/Flash/4o-mini) · L2(고성능: Sonnet/Pro/4o)
// 엄격한 Zod JSON 파싱 + 1회 재시도 + 타임아웃(L1 8s / L2 12s) → 실패 시 자동 mock 폴백.
import type { ZodType } from 'zod';
import {
  CausalityVerdictSchema, EmergentClassSchema, NpcDialogueSchema, NpcReflectSchema,
  type AstralPhase, type CausalityVerdict, type EmergentClassDraft, type NpcDialogueResult, type NpcReflectResult, type QuestState, type ShopItem, type ZoneState,
} from '@aethel/shared';
import type { Persona } from '../npc/personas';
import { anthropicComplete } from './anthropic';
import { geminiComplete } from './gemini';
import { MockLlm } from './mock';
import { openaiComplete } from './openai';
import { buildCausalityPrompt, buildDialoguePrompt, buildForgePrompt, buildReflectPrompt } from './prompts';

export type LlmTier = 'L1' | 'L2';
export type ProviderName = 'mock' | 'anthropic' | 'gemini' | 'openai';
export const TIER_TIMEOUT_MS: Record<LlmTier, number> = { L1: 8000, L2: 12000 };

export interface NearbyNpc { id: string; name: string; role: string; factionId: string; distance: number; alive: boolean; trust: number; fear: number; gold: number; guard: boolean; combat: number; isMerchant: boolean; canSee: boolean }
export interface CausalityInput {
  player: { id: string; name: string; level: number; classId: string; className: string; stats: Record<string, number>; gold: number; bounty: number; hpPct: number; jailed: boolean; inventory: Record<string, number>; weaponItemId: string; ledger: Record<string, number>; flags: Record<string, unknown> };
  zone: Pick<ZoneState, 'id' | 'name' | 'security' | 'prosperity' | 'controllingFactionId' | 'flags'>;
  witnesses: Array<{ id: string; name: string; role: string; guard: boolean; distance: number }>;
  nearbyNpcs: NearbyNpc[];
  target?: { id: string; name: string; kind: 'npc' | 'player' | 'monster'; role?: string; guard?: boolean; combat?: number; alive: boolean; gold?: number; distance: number; hp?: number };
  astralPhase: AstralPhase; isNight: boolean; serverRollD100: number;
  userActionXml: string; cleanText: string; injected: boolean;
  nearStation?: string; nearAltar: boolean; bramDebtOpen: boolean; monumentMaterials: string[];
}
export interface ReflectInput {
  npc: { id: string; name: string; persona: Persona; drives: Persona['drives']; memory: string; goal: string; gold: number; isMerchant: boolean; shop: Array<{ itemId: string; stock: number; mult: number }>; zoneId: string; state: Record<string, unknown> };
  recentZoneEvents: string[]; rumors: string[];
  relationships: Array<{ playerId: string; playerName: string; trust: number; fear: number }>;
  zone: Pick<ZoneState, 'id' | 'name' | 'security' | 'prosperity' | 'controllingFactionId' | 'flags'>;
  astralPhase: AstralPhase; isNight: boolean; roll: number; openDynamicQuests: number;
}
export interface DialogueInput {
  npc: { id: string; name: string; persona: Persona; memory: string; goal: string; emotion: string; gold: number; state: Record<string, unknown>; zoneId: string };
  trust: number; fear: number; interactions: number;
  shopInventory: ShopItem[];
  userMessageXml: string; cleanText: string; injected: boolean;
  player: { id: string; name: string; gold: number; bounty: number; fame: number; infamy: number; classId: string; className: string; inventory: Record<string, number>; ledger: Record<string, number>; flags: Record<string, unknown> };
  astralPhase: AstralPhase; isNight: boolean;
  openQuests: QuestState[]; activeQuests: QuestState[];
  classHint: string; recentRumors: string[]; launderCost: number; roll: number;
}
export interface ForgeInput { playerName: string; topBehaviorTags: Array<[string, number]>; chronicleDeeds: string[]; stats: Record<string, number>; ledgerTop: string[] }

export interface LlmRouter {
  readonly providerName: ProviderName;
  readonly stats: { calls: number; fallbacks: number; retries: number; lastError?: string };
  judgeCausality(input: CausalityInput): Promise<CausalityVerdict>;
  npcReflect(input: ReflectInput): Promise<NpcReflectResult>;
  npcDialogue(input: DialogueInput): Promise<NpcDialogueResult>;
  forgeClass(input: ForgeInput): Promise<EmergentClassDraft>;
}

export interface CompleteRequest { tier: LlmTier; system: string; user: string; signal: AbortSignal; model: string; apiKey: string }
export type CompleteFn = (req: CompleteRequest) => Promise<string>;

export interface RouterConfig {
  provider?: ProviderName | string;
  anthropicKey?: string; geminiKey?: string; openaiKey?: string;
  models?: Partial<Record<ProviderName, Partial<Record<LlmTier, string>>>>;
  /** 테스트용 주입: 실제 HTTP 대신 사용할 완성 함수 */
  completeOverride?: CompleteFn;
  mockDelayMs?: number;
}

const DEFAULT_MODELS: Record<Exclude<ProviderName, 'mock'>, Record<LlmTier, string>> = {
  anthropic: { L1: 'claude-haiku-5-5', L2: 'claude-sonnet-5-6' },
  gemini: { L1: 'gemini-2.5-flash', L2: 'gemini-2.5-pro' },
  openai: { L1: 'gpt-4o-mini', L2: 'gpt-4o' },
};

/** LLM 응답에서 JSON 객체만 뽑아낸다(코드펜스·서두 제거) */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf('{'), end = body.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('JSON 객체를 찾을 수 없음');
  return JSON.parse(body.slice(start, end + 1));
}

class RealLlm implements LlmRouter {
  readonly stats = { calls: 0, fallbacks: 0, retries: 0, lastError: undefined as string | undefined };
  private mock: MockLlm;
  constructor(readonly providerName: Exclude<ProviderName, 'mock'>, private apiKey: string, private models: Record<LlmTier, string>, private complete: CompleteFn, mockDelayMs: number) {
    this.mock = new MockLlm(mockDelayMs);
  }
  /** Zod 파싱 + 1회 재시도 + 타임아웃 → 실패 시 fallback() */
  private async run<T>(tier: LlmTier, prompt: { system: string; user: string }, schema: ZodType<T>, fallback: () => Promise<T>): Promise<T> {
    this.stats.calls++;
    let lastErr = '';
    for (let attempt = 0; attempt < 2; attempt++) {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), TIER_TIMEOUT_MS[tier]);
      try {
        const user = attempt === 0 ? prompt.user : `${prompt.user}\n\n[재시도] 직전 응답이 계약을 어겼다(${lastErr}). 설명 없이 유효한 JSON 객체 하나만 출력하라.`;
        const text = await this.complete({ tier, system: prompt.system, user, signal: ctl.signal, model: this.models[tier], apiKey: this.apiKey });
        const parsed = schema.safeParse(extractJson(text));
        if (parsed.success) return parsed.data;
        lastErr = parsed.error.issues.slice(0, 2).map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
      } catch (err) {
        lastErr = ctl.signal.aborted ? `타임아웃(${TIER_TIMEOUT_MS[tier]}ms)` : (err as Error).message;
        if (ctl.signal.aborted) { clearTimeout(timer); break; } // 타임아웃은 재시도 없이 즉시 폴백
      } finally { clearTimeout(timer); }
      if (attempt === 0) this.stats.retries++;
    }
    this.stats.fallbacks++; this.stats.lastError = lastErr;
    console.warn(`[llm:${this.providerName}:${tier}] mock 폴백 — ${lastErr}`);
    return fallback();
  }
  judgeCausality(input: CausalityInput): Promise<CausalityVerdict> {
    if (input.injected) return this.mock.judgeCausality(input); // 인젝션은 LLM에 보내지도 않는다
    return this.run('L2', buildCausalityPrompt(input), CausalityVerdictSchema, () => this.mock.judgeCausality(input));
  }
  npcReflect(input: ReflectInput): Promise<NpcReflectResult> { return this.run('L1', buildReflectPrompt(input), NpcReflectSchema, () => this.mock.npcReflect(input)); }
  npcDialogue(input: DialogueInput): Promise<NpcDialogueResult> {
    if (input.injected) return this.mock.npcDialogue(input);
    return this.run('L2', buildDialoguePrompt(input), NpcDialogueSchema, () => this.mock.npcDialogue(input));
  }
  forgeClass(input: ForgeInput): Promise<EmergentClassDraft> { return this.run('L2', buildForgePrompt(input), EmergentClassSchema, () => this.mock.forgeClass(input)); }
}

export function createLlmRouter(cfg: RouterConfig = {}): LlmRouter {
  const provider = String(cfg.provider ?? 'mock').toLowerCase() as ProviderName;
  const delay = cfg.mockDelayMs ?? 0;
  if (provider === 'mock' || !['anthropic', 'gemini', 'openai'].includes(provider)) return new MockLlm(delay);
  const real = provider as Exclude<ProviderName, 'mock'>;
  const key = real === 'anthropic' ? cfg.anthropicKey : real === 'gemini' ? cfg.geminiKey : cfg.openaiKey;
  if (!key && !cfg.completeOverride) {
    console.warn(`[llm] LLM_PROVIDER=${provider} 이지만 API 키가 없어 mock으로 동작합니다.`);
    return new MockLlm(delay);
  }
  const models = { ...DEFAULT_MODELS[real], ...(cfg.models?.[real] ?? {}) } as Record<LlmTier, string>;
  const complete = cfg.completeOverride ?? (real === 'anthropic' ? anthropicComplete : real === 'gemini' ? geminiComplete : openaiComplete);
  return new RealLlm(real, key ?? '', models, complete, delay);
}

export function routerFromEnv(env: NodeJS.ProcessEnv = process.env): LlmRouter {
  const pick = (v?: string) => (v && v.trim() ? v.trim() : undefined);
  return createLlmRouter({
    provider: pick(env.LLM_PROVIDER) ?? 'mock',
    anthropicKey: pick(env.ANTHROPIC_API_KEY), geminiKey: pick(env.GEMINI_API_KEY), openaiKey: pick(env.OPENAI_API_KEY),
    models: {
      anthropic: { L1: pick(env.ANTHROPIC_MODEL_L1), L2: pick(env.ANTHROPIC_MODEL_L2) },
      gemini: { L1: pick(env.GEMINI_MODEL_L1), L2: pick(env.GEMINI_MODEL_L2) },
      openai: { L1: pick(env.OPENAI_MODEL_L1), L2: pick(env.OPENAI_MODEL_L2) },
    } as RouterConfig['models'],
  });
}
