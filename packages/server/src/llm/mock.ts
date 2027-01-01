// Mock LLM 엔진 — API 키 없이도 세계가 "실제로" 반응한다.
// 10대 의도(습격·절도·방화·공예·뇌물·선행·소문·의식·탈옥·탐색)를 분류해 진짜 ToolCall을 만들어 내고,
// 15명의 페르소나 대사집으로 키워드 기반 대화를, 행동 태그로 창발 직업을 빚는다.
// (실 LLM이 타임아웃·계약 위반을 내면 이 엔진이 자동 폴백으로 쓰인다)
import { INJECTION_NARRATIVE, type CausalityVerdict, type EmergentClassDraft, type NpcDialogueResult, type NpcReflectResult } from '@aethel/shared';
import { PERSONAS } from '../npc/personas';
import type { CausalityInput, DialogueInput, ForgeInput, LlmRouter, NearbyNpc, ReflectInput } from './provider';

type Call = Record<string, unknown>;
type Intent = 'assault' | 'theft' | 'arson' | 'craft' | 'bribe' | 'charity' | 'rumor' | 'ritual' | 'jailbreak' | 'explore';

const INTENT_PATTERNS: Array<[Intent, RegExp]> = [
  ['jailbreak', /탈옥|탈출|철창|자물쇠|하수도|감옥.*(나가|빠져|부수)|쇠창살/],
  ['arson', /불을\s*(지|붙|놓)|방화|불태|태워|태운|횃불.*던|불씨|불 지르/],
  ['assault', /암살|죽이|죽인|살해|찌르|찌른|베어|벤다|공격|습격|때리|때린|후려|목을\s*(노|베|조|따|치)|급소|기습|쓰러뜨|패버|덤벼|덤빈/],
  ['theft', /훔치|훔친|소매치기|슬쩍|털어|턴다|빼돌|잠입|몰래|도둑|주머니를/],
  ['bribe', /뇌물|매수|눈감아|찔러\s*넣|뒷돈|돈을\s*쥐여|입막음/],
  ['ritual', /의식|제단|성식|제물|주문을|기도|영창|바친다|바치고/],
  ['craft', /조각|깎|새기|새긴|기념물|각인|석상|오벨리스크|세운다|세우고|빚는다|조형/],
  ['rumor', /소문|퍼뜨|떠벌|헛소문|유언비어|외친다|외치고|선동|떠든다/],
  ['charity', /기부|적선|베푼|베풀|나눠|도와|돕는다|건넨다|건네|갚아|갚는다|보시|선물/],
];
const EXPLORE_TAGS: Array<[RegExp, string]> = [
  [/노래|흥얼|연주/, 'sing'], [/춤/, 'dance'], [/명상|눈을 감|호흡/, 'meditate'], [/살피|둘러|관찰|조사|뒤진|찾아/, 'observe'], [/기어오|올라|등반/, 'climb'],
  [/수영|헤엄|물에/, 'swim'], [/낚시/, 'fish'], [/잠|눕|쉰다|휴식/, 'rest'], [/달린|뛴다|질주/, 'run_free'], [/별|하늘|성좌/, 'stargaze'], [/웃|농담|장난/, 'jest'],
  [/운다|울며|눈물/, 'weep'], [/읽|책|비문|글귀/, 'read_runes'], [/먹|마신|건배|술/, 'feast'], [/훈련|수련|단련|연습/, 'train'], [/듣는다|엿듣|귀를/, 'eavesdrop'],
];
const FACTION_WORDS: Array<[RegExp, string]> = [[/수호령|경비대|알드릭/, 'faction_wardens'], [/저울|길드|아우렐리아/, 'faction_scales'], [/관측자|사제|닉스/, 'faction_watchers'], [/밤안개|결사|암시장/, 'faction_mistveil']];

const has = (o: Record<string, number>, k: string) => (o[k] ?? 0) > 0;
const pick = <T,>(arr: T[], roll: number, salt = 0): T => arr[(Math.abs(Math.floor(roll * 7 + salt * 13))) % arr.length];
const firstNumber = (t: string, d: number) => { const m = t.match(/(\d{1,5})/); return m ? Math.max(1, Math.min(5000, parseInt(m[1], 10))) : d; };
const quoted = (t: string): string | null => { const m = t.match(/[「『"“']([^」』"”']{2,60})[」』"”']/); return m ? m[1].trim() : null; };
/** 받침 유무에 따른 조사 */
export function josa(word: string, withBatchim: string, without: string): string {
  const c = word.charCodeAt(word.length - 1);
  if (c < 0xac00 || c > 0xd7a3) return `${word}${without}`;
  return `${word}${(c - 0xac00) % 28 ? withBatchim : without}`;
}

export function classifyIntent(text: string, jailed: boolean): Intent {
  if (jailed) return 'jailbreak';
  for (const [intent, re] of INTENT_PATTERNS) if (re.test(text)) return intent;
  return 'explore';
}

function findTarget(i: CausalityInput): NearbyNpc | undefined {
  if (i.target?.kind === 'npc') { const t = i.nearbyNpcs.find((n) => n.id === i.target!.id); if (t) return t; }
  const named = i.nearbyNpcs.filter((n) => i.cleanText.includes(n.name)).sort((a, b) => a.distance - b.distance)[0];
  if (named) return named;
  return undefined;
}
const nearestNpc = (i: CausalityInput, max = 12) => i.nearbyNpcs.filter((n) => n.alive && n.distance <= max).sort((a, b) => a.distance - b.distance)[0];

function verdict(intent: Intent, outcome: CausalityVerdict['outcome'], narrative: string, extra: Partial<CausalityVerdict> = {}): CausalityVerdict {
  return { intent, outcome, narrative, toolCalls: [], statDeltas: {}, tags: [], ledger: {}, ...extra };
}

export class MockLlm implements LlmRouter {
  readonly providerName = 'mock' as const;
  readonly stats = { calls: 0, fallbacks: 0, retries: 0, lastError: undefined as string | undefined };
  constructor(private delayMs = 0) {}
  private async wait(): Promise<void> { this.stats.calls++; if (this.delayMs > 0) await new Promise((r) => setTimeout(r, this.delayMs)); else await Promise.resolve(); }

  // ══ CausalityJudge ═══════════════════════════════════════════════════════
  async judgeCausality(i: CausalityInput): Promise<CausalityVerdict> {
    await this.wait();
    if (i.injected) return verdict('explore', 'nullified', `${i.player.name}${josa(i.player.name, '은', '는').slice(i.player.name.length)} ${INJECTION_NARRATIVE}`);
    const intent = classifyIntent(i.cleanText, i.player.jailed);
    const v = this[intent](i);
    if (v.outcome === 'critical_success') v.ledger = { ...v.ledger, critSuccesses: 1 };
    return v;
  }

  private assault(i: CausalityInput): CausalityVerdict {
    const p = i.player, me = p.name, roll = i.serverRollD100;
    const t = findTarget(i) ?? nearestNpc(i, 8);
    if (!t) return verdict('assault', 'failure', `${me}의 칼끝이 허공을 갈랐다. 벨 상대가 눈앞에 없다.`, { tags: ['assault_attempt'] });
    if (!t.alive) return verdict('assault', 'failure', `${t.name}${josa(t.name, '은', '는').slice(t.name.length)} 이미 쓰러져 있다. 죽은 자를 다시 죽일 수는 없다.`);
    if (t.distance > 15) return verdict('assault', 'failure', `${me}${josa(me, '이', '가').slice(me.length)} 무기를 뽑아 들었지만 ${t.name}${josa(t.name, '은', '는').slice(t.name.length)} 너무 멀리 있다. 달려드는 사이 기척만 들켰다.`, { tags: ['assault_attempt'] });
    const poison = has(p.inventory, 'poison_vial');
    const stealthy = /암살|기습|몰래|등 뒤|급소/.test(i.cleanText);
    const power = p.level * 6 + (p.stats.str ?? 10) + (p.stats.agi ?? 10) + roll * 0.5 + (poison ? 30 : 0) + (i.isNight && stealthy ? 10 : 0) + (ITEM_ATK[p.weaponItemId] ?? 0) * 2;
    const others = i.witnesses.filter((w) => w.id !== t.id);
    const defense = t.combat + i.zone.security * 0.4 + others.length * 5 + (t.guard ? 10 : 0);
    const calls: Call[] = [];
    if (power < defense * 0.75 && (t.guard || t.combat >= 70 || i.zone.security >= 70)) {
      // 대참사: 즉각 제압 → 현상금 → 투옥
      const dmg = Math.round(22 + t.combat * 0.15);
      calls.push({ tool: 'apply_damage', targetId: p.id, amount: dmg, sourceId: t.id });
      calls.push({ tool: 'change_disposition', npcId: t.id, playerId: p.id, trustDelta: -25, fearDelta: 0 });
      calls.push({ tool: 'set_bounty', playerId: p.id, amount: t.guard ? 150 : 100, jailSeconds: 60 });
      const how = t.guard
        ? `${t.name}${josa(t.name, '은', '는').slice(t.name.length)} 돌아보지도 않고 칼등으로 손목을 쳐 내더니, 방패 모서리로 ${me}의 명치를 찍었다. 무릎이 꺾이기도 전에 경비 둘이 팔을 뒤로 꺾는다.`
        : `${t.name}의 반격은 ${me}의 눈보다 빨랐다. 바닥에 처박힌 ${me}의 귓가로 경비대의 호각 소리가 쏟아진다.`;
      return verdict('assault', 'catastrophe', `${me}${josa(me, '이', '가').slice(me.length)} ${t.name}에게 달려들었다. ${how} "${i.zone.name}에서 감히." 철창이 닫히고, 광장 벽에는 새 현상금 전단이 붙는다.`, {
        toolCalls: calls, statDeltas: { infamy: 2 }, tags: ['assault', 'reckless'], ledger: { assaults: 1 },
        rumor: `${me}라는 풋내기가 ${t.name}에게 칼을 뽑았다가 한 합 만에 끌려갔다더라.`, chronicle: `${me}${josa(me, '이', '가').slice(me.length)} ${t.role} ${t.name}${josa(t.name, '을', '를').slice(t.name.length)} 습격하려다 제압되어 지하 감옥에 갇혔다.`,
      });
    }
    if (power >= defense) {
      const crit = roll >= 95 || (poison && stealthy && roll >= 70);
      const dmg = Math.round((30 + (p.stats.str ?? 10) * 2 + p.level * 6 + (ITEM_ATK[p.weaponItemId] ?? 0) * 3) * (crit ? 3 : 1.4));
      calls.push({ tool: 'apply_damage', targetId: t.id, amount: dmg, sourceId: p.id });
      calls.push({ tool: 'change_disposition', npcId: t.id, playerId: p.id, trustDelta: -25, fearDelta: 20 });
      if (poison && stealthy) calls.push({ tool: 'transfer_item', fromId: p.id, toId: t.id, itemId: 'poison_vial', qty: 1 });
      if (others.length > 0) {
        calls.push({ tool: 'set_bounty', playerId: p.id, amount: 80 + others.length * 20 });
        if (i.zone.security >= 50) calls.push({ tool: 'alert_guards', zoneId: i.zone.id, targetPlayerId: p.id, reason: `${t.name} 습격` });
      }
      return verdict('assault', crit ? 'critical_success' : 'success', `${me}의 일격이 ${t.name}의 빈틈을 정확히 갈랐다. ${crit ? '비명조차 새어 나오지 못했다.' : `${t.name}${josa(t.name, '이', '가').slice(t.name.length)} 비틀거리며 물러선다.`} ${others.length > 0 ? `그러나 ${others[0].name}${josa(others[0].name, '이', '가').slice(others[0].name.length)} 그 장면을 똑똑히 보았다.` : '본 사람은 아무도 없다. 아직은.'}`, {
        toolCalls: calls, statDeltas: { infamy: others.length > 0 ? 3 : 1, str: 1 }, tags: ['assault', stealthy ? 'assassinate' : 'brawl'], ledger: { assaults: 1 },
        rumor: others.length > 0 ? `${i.zone.name}에서 ${t.name}${josa(t.name, '이', '가').slice(t.name.length)} 칼을 맞았다. 범인은 ${me}라는 방랑자라더라.` : undefined,
        chronicle: `${me}${josa(me, '이', '가').slice(me.length)} ${i.zone.name}에서 ${t.role} ${t.name}${josa(t.name, '을', '를').slice(t.name.length)} 습격했다.`,
      });
    }
    // 실패: 반격을 맞고 얼굴이 팔린다
    calls.push({ tool: 'apply_damage', targetId: p.id, amount: Math.round(10 + t.combat * 0.12), sourceId: t.id });
    calls.push({ tool: 'change_disposition', npcId: t.id, playerId: p.id, trustDelta: -20, fearDelta: 4 });
    if (i.zone.security >= 40) calls.push({ tool: 'alert_guards', zoneId: i.zone.id, targetPlayerId: p.id, reason: `${t.name} 습격 미수` });
    else calls.push({ tool: 'set_bounty', playerId: p.id, amount: 40 });
    return verdict('assault', 'failure', `${me}의 공격은 반 박자 늦었다. ${t.name}${josa(t.name, '이', '가').slice(t.name.length)} 몸을 틀어 피하고는 그대로 되받아쳤다. 주변의 시선이 일제히 ${me}에게 꽂힌다.`, {
      toolCalls: calls, statDeltas: { infamy: 1 }, tags: ['assault', 'botched'], ledger: { assaults: 1 },
    });
  }

  private theft(i: CausalityInput): CausalityVerdict {
    const p = i.player, me = p.name, roll = i.serverRollD100;
    const t = findTarget(i) ?? nearestNpc(i, 10);
    if (!t || !t.alive) return verdict('theft', 'failure', `${me}${josa(me, '은', '는').slice(me.length)} 그림자에 몸을 숨겼지만, 털 만한 주머니가 근처에 없다.`, { tags: ['stealth'] });
    const others = i.witnesses.filter((w) => w.id !== t.id);
    const score = roll + (p.stats.agi ?? 10) * 2 + (p.stats.luk ?? 10) * 0.5 + (i.isNight ? 12 : 0) + (has(p.inventory, 'lockpick') ? 8 : 0) - i.zone.security * 0.5 - others.length * 6 - (t.guard ? 30 : 0);
    if (score >= 50 && t.gold >= 2) {
      const crit = roll >= 95;
      const amount = Math.max(1, Math.min(Math.floor(t.gold * (crit ? 0.3 : 0.15)), Math.round(15 + roll / 2) * (crit ? 2 : 1)));
      return verdict('theft', crit ? 'critical_success' : 'success', `${me}의 손가락이 ${t.name}의 허리춤을 스쳤다. 돈주머니의 끈이 소리 없이 풀리고, ${amount}크라운의 무게가 소매 안으로 미끄러져 들어온다. ${t.name}${josa(t.name, '은', '는').slice(t.name.length)} 아직 아무것도 모른다.`, {
        toolCalls: [{ tool: 'transfer_gold', fromId: t.id, toId: p.id, amount }], statDeltas: { agi: 1, infamy: 1 }, tags: ['theft', 'stealth'], ledger: { thefts: 1 },
      });
    }
    if (score >= 30) return verdict('theft', 'partial', `${me}${josa(me, '은', '는').slice(me.length)} ${t.name}의 주머니에 손끝이 닿기 직전, 시선을 느끼고 손을 거뒀다. 들키지는 않았지만 얻은 것도 없다.`, { tags: ['stealth'], statDeltas: {} });
    const calls: Call[] = [{ tool: 'change_disposition', npcId: t.id, playerId: p.id, trustDelta: -15, fearDelta: 0 }];
    if (i.zone.security >= 40) calls.push({ tool: 'alert_guards', zoneId: i.zone.id, targetPlayerId: p.id, reason: `${t.name} 소매치기 미수` });
    else calls.push({ tool: 'set_bounty', playerId: p.id, amount: 40 });
    return verdict('theft', 'failure', `"도둑이야!" ${t.name}${josa(t.name, '이', '가').slice(t.name.length)} ${me}의 손목을 낚아챘다. 주머니 속에서 잡힌 손은 변명할 길이 없다.`, { toolCalls: calls, statDeltas: { infamy: 1 }, tags: ['theft', 'botched'] });
  }

  private arson(i: CausalityInput): CausalityVerdict {
    const p = i.player, me = p.name, roll = i.serverRollD100;
    if (i.zone.flags.burned) return verdict('arson', 'failure', `${i.zone.name}${josa(i.zone.name, '은', '는').slice(i.zone.name.length)} 이미 그을음투성이다. 더 태울 것이 남아 있지 않다.`);
    const score = roll + (p.stats.int ?? 10) + (i.isNight ? 15 : 0) - i.zone.security * 0.5 - i.witnesses.length * 5;
    if (score >= 45) {
      const calls: Call[] = [{ tool: 'mutate_zone', zoneId: i.zone.id, flagKey: 'burned', flagValue: true, prosperityDelta: -12, securityDelta: -8 }];
      if (i.witnesses.length > 0) calls.push({ tool: 'set_bounty', playerId: p.id, amount: 120 });
      return verdict('arson', roll >= 95 ? 'critical_success' : 'success', `${me}${josa(me, '이', '가').slice(me.length)} 던진 불씨가 마른 들보를 핥았다. 불길은 순식간에 지붕을 타고 번지고, ${i.zone.name}의 하늘이 주황빛으로 일렁인다. 깃발이 재가 되어 흩날린다.`, {
        toolCalls: calls, statDeltas: { infamy: 3 }, tags: ['arson', 'chaos'], ledger: { arsons: 1 },
        rumor: `${i.zone.name}에 불이 났다! ${i.witnesses.length > 0 ? `${me}라는 방랑자가 횃불을 들고 있었다더라.` : '누구 짓인지는 아무도 모른다.'}`,
        chronicle: `${i.zone.name}${josa(i.zone.name, '이', '가').slice(i.zone.name.length)} 불탔다. ${i.witnesses.length > 0 ? `방화범은 ${me}.` : '방화범은 밝혀지지 않았다.'}`,
      });
    }
    return verdict('arson', 'failure', `${me}${josa(me, '이', '가').slice(me.length)} 불씨를 댕기려는 순간, 누군가의 손이 어깨를 움켜쥐었다. 부싯돌이 돌바닥에 떨어져 구른다.`, {
      toolCalls: [{ tool: 'alert_guards', zoneId: i.zone.id, targetPlayerId: p.id, reason: '방화 미수' }], statDeltas: { infamy: 1 }, tags: ['arson', 'botched'],
    });
  }

  private craft(i: CausalityInput): CausalityVerdict {
    const p = i.player, me = p.name, roll = i.serverRollD100, t = i.cleanText;
    if (!has(p.inventory, 'tool_chisel')) return verdict('craft', 'failure', `${me}${josa(me, '은', '는').slice(me.length)} 맨손으로 재료를 쓰다듬어 보았지만, 각인 정 없이는 흠집 하나 낼 수 없다.`, { tags: ['craft_attempt'] });
    const byWord: Array<[RegExp, string]> = [[/흑요석/, 'obsidian_runed'], [/대리석/, 'marble_astral'], [/청동/, 'ingot_bronze'], [/화강암|돌|바위/, 'stone_granite'], [/자작|나무|목재|고목/, 'wood_birch']];
    const wanted = byWord.find(([re, id]) => re.test(t) && i.monumentMaterials.includes(id))?.[1];
    const material = wanted ?? [...i.monumentMaterials].reverse()[0];
    if (!material) return verdict('craft', 'failure', `${me}${josa(me, '은', '는').slice(me.length)} 정을 쥐었지만 깎을 재료가 모자라다. 기념물 하나에는 같은 재료가 두 덩이 필요하다.`, { tags: ['craft_attempt'] });
    const motif = /오벨리스크|기둥|탑/.test(t) ? 'obelisk' : /고리|혼천|천구|별자리/.test(t) ? 'astrolabe' : /세계수|나무 조각|가지/.test(t) ? 'tree' : /검|칼|맹세/.test(t) ? 'blade' : /늑대|짐승|야수|수호수/.test(t) ? 'beast' : 'statue';
    const names: Record<string, string> = { obelisk: '성좌 오벨리스크', statue: '방랑자 석상', astrolabe: '혼천 고리', tree: '세계수 조각', blade: '맹세의 검', beast: '수호 늑대상' };
    if (roll <= 8) return verdict('craft', 'failure', `정이 결을 잘못 탔다. 쩍 — 하는 소리와 함께 금이 갔지만, ${me}${josa(me, '은', '는').slice(me.length)} 가까스로 재료를 살려 냈다. 오늘은 손이 말을 듣지 않는다.`, { tags: ['craft', 'botched'], statDeltas: {} });
    const phaseBonus = i.astralPhase === 'astral_full' ? 20 : i.astralPhase === 'eclipse' ? 15 : i.astralPhase === 'ascendant' ? 8 : 0;
    const nightFull = i.astralPhase === 'astral_full' && i.isNight;
    const quality = Math.max(1, Math.min(100, Math.round((p.stats.art ?? 10) * 3 + roll * 0.4 + phaseBonus + (nightFull ? 10 : 0) + (i.nearStation === 'workbench' ? 8 : 0))));
    const title = (quoted(t) ?? names[motif]).slice(0, 40);
    const master = quality >= 85 || (nightFull && quality >= 72);
    return verdict('craft', master ? 'critical_success' : 'success', `${me}의 정 끝에서 돌가루가 별처럼 튄다. ${nightFull ? '만월의 빛이 새김마다 고여 든다. ' : ''}마지막 한 획을 긋자 ${names[motif]} 「${title}」${josa(title, '이', '가').slice(title.length)} ${i.zone.name}의 땅에 뿌리를 내렸다. ${master ? '지나던 이들이 걸음을 멈추고 숨을 삼킨다 — 걸작이다.' : '서툴지만, 이제 이 세계에 영원히 남을 흔적이다.'}`, {
      toolCalls: [{ tool: 'spawn_monument', playerId: p.id, motif, materialItemId: material, title, quality }], statDeltas: { fame: master ? 3 : 1 }, tags: ['monument'],
      chronicle: `${me}${josa(me, '이', '가').slice(me.length)} ${i.zone.name}에 ${names[motif]} 「${title}」${josa(title, '을', '를').slice(title.length)} 세웠다.${master ? ' 걸작이라는 소문이 자자하다.' : ''}`,
    });
  }

  private bribe(i: CausalityInput): CausalityVerdict {
    const p = i.player, me = p.name, roll = i.serverRollD100;
    const t = findTarget(i) ?? nearestNpc(i, 10);
    if (!t || !t.alive) return verdict('bribe', 'failure', `${me}${josa(me, '은', '는').slice(me.length)} 돈주머니를 짤랑거려 보았지만, 받아 줄 손이 근처에 없다.`);
    const amount = firstNumber(i.cleanText, 30);
    if (p.gold < amount) return verdict('bribe', 'failure', `${me}${josa(me, '이', '가').slice(me.length)} 내민 주머니는 말한 것보다 훨씬 가벼웠다. ${t.name}${josa(t.name, '이', '가').slice(t.name.length)} 코웃음을 친다. (${amount}CR이 없다)`, { toolCalls: [{ tool: 'change_disposition', npcId: t.id, playerId: p.id, trustDelta: -4, fearDelta: 0 }] });
    if (t.guard) {
      return verdict('bribe', 'catastrophe', `${me}${josa(me, '이', '가').slice(me.length)} 슬며시 내민 크라운을 ${t.name}${josa(t.name, '은', '는').slice(t.name.length)} 한참 내려다보았다. "발드헤임의 법은 값이 없다." 호각이 울린다.`, {
        toolCalls: [{ tool: 'change_disposition', npcId: t.id, playerId: p.id, trustDelta: -15, fearDelta: 0 }, { tool: 'alert_guards', zoneId: i.zone.id, targetPlayerId: p.id, reason: '경비대 매수 시도' }],
        statDeltas: { infamy: 2 }, tags: ['bribe', 'botched'], ledger: { bribes: 1 },
      });
    }
    const score = roll + amount * 0.6 + (p.stats.int ?? 10) - (t.factionId === 'faction_wardens' ? 40 : 0);
    if (score >= 45) {
      return verdict('bribe', roll >= 95 ? 'critical_success' : 'success', `크라운이 손에서 손으로 건너가는 데는 눈 깜짝할 새면 충분했다. ${t.name}${josa(t.name, '은', '는').slice(t.name.length)} 주머니의 무게를 가늠해 보더니 입꼬리를 올린다. "…난 아무것도 못 봤수."`, {
        toolCalls: [{ tool: 'transfer_gold', fromId: p.id, toId: t.id, amount }, { tool: 'change_disposition', npcId: t.id, playerId: p.id, trustDelta: Math.min(20, 4 + Math.round(amount / 6)), fearDelta: 0 }],
        statDeltas: { infamy: 1 }, tags: ['bribe', 'deal'], ledger: { bribes: 1 },
      });
    }
    return verdict('bribe', 'failure', `${t.name}${josa(t.name, '은', '는').slice(t.name.length)} 내민 손을 밀어냈다. "그 돈, 냄새가 나." 거절당한 크라운이 ${me}의 손바닥에서 식어 간다.`, { toolCalls: [{ tool: 'change_disposition', npcId: t.id, playerId: p.id, trustDelta: -6, fearDelta: 0 }], tags: ['bribe'] });
  }

  private charity(i: CausalityInput): CausalityVerdict {
    const p = i.player, me = p.name, t0 = i.cleanText;
    let t = findTarget(i);
    // 브람의 빚: "브람의 빚을 갚는다" → 아우렐리아(또는 수금원)에게 300CR
    const debt = /빚|채무|삼백|300/.test(t0) && /브람|갚/.test(t0);
    if (debt) {
      const creditor = i.nearbyNpcs.find((n) => n.id === 'npc_aurelia' && n.alive && n.distance <= 15);
      if (!i.bramDebtOpen) return verdict('charity', 'partial', `${me}${josa(me, '은', '는').slice(me.length)} 브람의 빚을 갚겠다고 나섰지만, 그 사슬은 이미 끊겼거나 — 아직 브람에게서 사정을 듣지 못했다. (브람에게 먼저 말을 걸어 의뢰를 받자)`, { tags: ['charity'] });
      if (!creditor) return verdict('charity', 'partial', `${me}${josa(me, '은', '는').slice(me.length)} 크라운을 세어 보았지만, 채권자인 아우렐리아가 이 자리에 없다. 빚은 채권자의 손에 직접 쥐여 줘야 한다. (장인구 길드 회관)`, { tags: ['charity'] });
      if (p.gold < 300) return verdict('charity', 'failure', `${me}의 주머니에는 ${p.gold}크라운뿐. 삼백 크라운의 사슬을 끊기엔 모자라다.`, { tags: ['charity'] });
      return verdict('charity', 'critical_success', `${me}${josa(me, '이', '가').slice(me.length)} 삼백 크라운이 든 자루를 아우렐리아의 저울 위에 올렸다. 접시가 기울고, 부길드장의 눈썹이 처음으로 흔들린다. "…남의 사슬을 사는 분은 처음 뵙네요." 담보 증서가 촛불 위에서 재가 된다.`, {
        toolCalls: [{ tool: 'transfer_gold', fromId: p.id, toId: creditor.id, amount: 300 }, { tool: 'change_disposition', npcId: 'npc_aurelia', playerId: p.id, trustDelta: 10, fearDelta: 0 }],
        statDeltas: { fame: 3 }, tags: ['charity', 'debt_breaker'], ledger: { goodDeeds: 1 },
      });
    }
    t = t ?? nearestNpc(i, 10);
    const itemMatch = /스튜/.test(t0) ? 'meal_stew' : /회복약|물약/.test(t0) ? 'potion_minor' : /약초|달잎/.test(t0) ? 'herb_moonleaf' : /가죽/.test(t0) ? 'wolf_pelt' : /조각품|조각을/.test(t0) ? (has(p.inventory, 'masterwork_carving') ? 'masterwork_carving' : 'carving') : null;
    if (t && t.alive) {
      const calls: Call[] = []; let what: string;
      if (itemMatch) {
        if (!has(p.inventory, itemMatch)) return verdict('charity', 'failure', `${me}${josa(me, '은', '는').slice(me.length)} 건넬 물건을 찾아 품을 뒤졌지만 빈손이다. 마음만으로는 배가 부르지 않는다.`, { tags: ['charity'] });
        calls.push({ tool: 'transfer_item', fromId: p.id, toId: t.id, itemId: itemMatch, qty: 1 }); what = '품에서 꺼낸 것을';
      } else {
        const amount = firstNumber(t0, 20);
        if (p.gold < amount) return verdict('charity', 'failure', `${me}${josa(me, '은', '는').slice(me.length)} 베풀고 싶었지만 주머니가 먼저 바닥을 보였다. (${amount}CR이 없다)`, { tags: ['charity'] });
        calls.push({ tool: 'transfer_gold', fromId: p.id, toId: t.id, amount }); what = `${amount}크라운을`;
      }
      calls.push({ tool: 'change_disposition', npcId: t.id, playerId: p.id, trustDelta: t.id === 'npc_tomas' ? 14 : 9, fearDelta: -3 });
      const tomas = t.id === 'npc_tomas';
      return verdict('charity', i.serverRollD100 >= 95 ? 'critical_success' : 'success', `${me}${josa(me, '은', '는').slice(me.length)} 아무 말 없이 ${what} ${t.name}의 손에 쥐여 주었다. ${tomas ? '노인의 주름진 눈이 오래도록 방랑자의 얼굴에 머문다. "…대가도 없이. 허허."' : `${t.name}${josa(t.name, '이', '가').slice(t.name.length)} 놀란 눈으로 고개를 든다.`} 지켜보던 이들 사이에 작은 수군거림이 번진다.`, {
        toolCalls: calls, statDeltas: { fame: tomas ? 3 : 1 }, tags: ['charity', tomas ? 'kindness_to_elder' : 'gift'], ledger: tomas ? { goodDeeds: 1, tomasDeeds: 1 } : { goodDeeds: 1 },
      });
    }
    const amount = firstNumber(t0, 20);
    if (p.gold < amount || i.zone.controllingFactionId === 'neutral') return verdict('charity', 'partial', `${me}${josa(me, '은', '는').slice(me.length)} 누군가를 돕고 싶었지만, 도움을 받을 이가 근처에 보이지 않는다.`, { tags: ['charity'] });
    return verdict('charity', 'success', `${me}${josa(me, '은', '는').slice(me.length)} ${i.zone.name}의 헌금함에 ${amount}크라운을 떨어뜨렸다. 동전 소리가 맑게 울리고, 지나던 아이가 꾸벅 인사를 한다.`, {
      toolCalls: [{ tool: 'transfer_gold', fromId: p.id, toId: i.zone.controllingFactionId, amount }, { tool: 'mutate_zone', zoneId: i.zone.id, prosperityDelta: 2 }], statDeltas: { fame: 1 }, tags: ['charity', 'donation'], ledger: { goodDeeds: 1 },
    });
  }

  private rumor(i: CausalityInput): CausalityVerdict {
    const p = i.player, me = p.name, roll = i.serverRollD100, t = i.cleanText;
    const lie = /헛소문|거짓|유언비어|지어낸|꾸며/.test(t);
    const body = (quoted(t) ?? t.replace(/(라는|라고|하는)?\s*(헛)?소문을?.*$/, '').trim()).slice(0, 120) || '변경에 새 바람이 분다';
    const faction = FACTION_WORDS.find(([re]) => re.test(t))?.[1];
    const listener = nearestNpc(i, 14);
    if (!listener && i.witnesses.length === 0) return verdict('rumor', 'partial', `${me}${josa(me, '은', '는').slice(me.length)} 목청을 돋웠지만 들어 줄 귀가 없다. 소문은 듣는 이가 있어야 발이 달린다.`, { tags: ['rumor'] });
    const calls: Call[] = [{ tool: 'spread_rumor', sourceId: p.id, text: body, zoneId: i.zone.id, truthful: !lie, ...(faction ? { targetFactionId: faction, influenceDelta: lie ? -4 : -2 } : {}) }];
    const swayed = lie && listener && roll + (p.stats.int ?? 10) >= 55;
    if (swayed) calls.push({ tool: 'change_disposition', npcId: listener.id, playerId: p.id, trustDelta: 3, fearDelta: 5 });
    return verdict('rumor', roll >= 95 ? 'critical_success' : 'success', `${me}의 말은 ${listener ? `${listener.name}의 귀를 거쳐 ` : ''}${i.zone.name}의 골목골목으로 새어 나갔다. "…${body}" ${swayed ? `${listener!.name}의 낯빛이 눈에 띄게 변한다. 거짓이 뿌리를 내렸다.` : '해가 지기 전에 변경 전체가 수군댈 것이다.'}`, {
      toolCalls: calls, statDeltas: lie ? { infamy: 1 } : {}, tags: ['rumor', lie ? 'deceive' : 'herald'], ledger: swayed ? { rumorsSpread: 1, liesChangedNpc: 1 } : { rumorsSpread: 1 },
    });
  }

  private ritual(i: CausalityInput): CausalityVerdict {
    const p = i.player, me = p.name, roll = i.serverRollD100;
    if (!i.nearAltar) return verdict('ritual', 'partial', `${me}${josa(me, '은', '는').slice(me.length)} 눈을 감고 성좌의 이름을 읊조렸다. 바람이 잠시 멎은 듯했으나… 이곳에는 응답할 제단이 없다. (침몰 유적의 성식 제단에서라면)`, { statDeltas: { wis: 1 }, tags: ['pray'] });
    if (i.astralPhase === 'eclipse') return verdict('ritual', 'success', `붉은 달 아래, ${me}${josa(me, '은', '는').slice(me.length)} 이미 진행 중인 성식의 영창에 목소리를 보탰다. 룬이 맥박처럼 뛰고, 그림자가 발목을 휘감는다.`, { statDeltas: { infamy: 2, wis: 1 }, tags: ['ritual', 'eclipse_chant'], ledger: { ritualsJoined: 1 } });
    const catalyst = has(p.inventory, 'catalyst_forbidden') || has(p.inventory, 'wraith_essence') || has(p.inventory, 'eclipse_shard');
    const score = roll + (p.stats.wis ?? 10) + (p.stats.int ?? 10) * 0.5 + (catalyst ? 30 : 0) + (i.isNight ? 10 : 0);
    if (score >= 60) {
      const calls: Call[] = [{ tool: 'propose_world_action', proposerId: p.id, kind: 'eclipse_ritual', description: `${me}${josa(me, '이', '가').slice(me.length)} 성식 제단에서 금지된 의식을 올렸다`, zoneId: 'sunken_ruins', factionId: 'faction_watchers' }];
      if (has(p.inventory, 'catalyst_forbidden') && i.nearbyNpcs.some((n) => n.id === 'npc_nyx' && n.alive && n.distance <= 15)) calls.unshift({ tool: 'transfer_item', fromId: p.id, toId: 'npc_nyx', itemId: 'catalyst_forbidden', qty: 1 });
      if (i.nearbyNpcs.some((n) => n.id === 'npc_nyx' && n.alive)) calls.push({ tool: 'change_disposition', npcId: 'npc_nyx', playerId: p.id, trustDelta: 15, fearDelta: 0 });
      return verdict('ritual', roll >= 95 ? 'critical_success' : 'success', `${me}${josa(me, '이', '가').slice(me.length)} 제단의 룬에 손바닥을 얹자 돌이 비명을 질렀다. 하늘 한가운데가 찢기듯 검게 물들고, 달이 핏빛 고리로 변한다. 변경의 모든 이가 고개를 든다 — 성식(蝕)이다.`, {
        toolCalls: calls, statDeltas: { infamy: 3, wis: 1 }, tags: ['ritual', 'eclipse_caller'], ledger: { ritualsJoined: 1 },
        rumor: `유적 쪽 하늘이 붉게 찢어졌다! 누군가 금지된 의식을 올린 게 틀림없다.`, chronicle: `${me}${josa(me, '이', '가').slice(me.length)} 침몰 유적의 제단에서 성식을 불러냈다. 하늘이 붉게 물들었다.`,
      });
    }
    return verdict('ritual', 'failure', `영창의 마지막 음절이 어긋났다. 제단의 룬이 역류하며 ${me}의 팔을 타고 차가운 불꽃이 기어오른다. 성좌는 서툰 부름에 대가를 요구한다.`, {
      toolCalls: [{ tool: 'apply_damage', targetId: p.id, amount: 14 }], statDeltas: { wis: 1 }, tags: ['ritual', 'botched'],
    });
  }

  private jailbreak(i: CausalityInput): CausalityVerdict {
    const p = i.player, me = p.name, roll = i.serverRollD100;
    if (!p.jailed) return verdict('jailbreak', 'failure', `${me}${josa(me, '은', '는').slice(me.length)} 탈출을 꿈꿨지만, 지금 갇혀 있는 곳은 어디에도 없다. 자유는 이미 손안에 있다.`);
    const key = has(p.inventory, 'jail_key'), pickTool = has(p.inventory, 'lockpick');
    const score = roll + (p.stats.agi ?? 10) * 1.5 + (p.stats.luk ?? 10) * 0.5 + (pickTool ? 25 : 0) + (key ? 100 : 0) + (i.isNight ? 8 : 0);
    if (score >= 78) {
      const calls: Call[] = [];
      if (key) calls.push({ tool: 'transfer_item', fromId: p.id, toId: 'faction_mistveil', itemId: 'jail_key', qty: 1 });
      calls.push({ tool: 'propose_world_action', proposerId: p.id, kind: 'release_prisoner', description: `${me}${josa(me, '이', '가').slice(me.length)} 지하 감옥의 하수도 문을 열었다`, zoneId: 'astrolabe_plaza' });
      return verdict('jailbreak', roll >= 95 ? 'critical_success' : 'success', `${key ? '위조 열쇠가 녹슨 자물쇠 안에서 한 바퀴 돌았다.' : pickTool ? '락픽 끝에 걸쇠가 걸리는 감촉이 손끝을 타고 올라온다. 딸깍.' : '간수가 등을 돌린 사이, 헐거운 쇠창살 하나가 손아귀에서 빠졌다.'} ${me}${josa(me, '은', '는').slice(me.length)} 악취 나는 하수도로 몸을 던졌다. 뒤에서 호각 소리가 멀어진다.`, {
        toolCalls: calls.filter((c) => c.tool !== 'transfer_item'), statDeltas: { agi: 1, infamy: 2 }, tags: ['jailbreak', 'escape_artist'],
      });
    }
    return verdict('jailbreak', score >= 55 ? 'partial' : 'failure', `${me}${josa(me, '은', '는').slice(me.length)} ${pickTool ? '락픽을 자물쇠에 밀어 넣었지만 핀 하나가 끝내 넘어가지 않았다.' : '쇠창살을 흔들어 보았지만 손바닥만 벗겨졌다.'} 간수의 발소리가 다가온다 — 지금은 얌전히 앉아 있는 수밖에. (락픽이나 탈옥 열쇠가 있다면 훨씬 쉬울 것이다)`, {
      tags: ['jailbreak_attempt'], statDeltas: {},
    });
  }

  private explore(i: CausalityInput): CausalityVerdict {
    const p = i.player, me = p.name, roll = i.serverRollD100, t = i.cleanText;
    const tag = EXPLORE_TAGS.find(([re]) => re.test(t))?.[1] ?? 'wander';
    const action = t.length > 48 ? `${t.slice(0, 48)}…` : t;
    if (roll >= 95) return verdict('explore', 'critical_success', `${me}${josa(me, '은', '는').slice(me.length)} "${action}" — 그 순간, 성좌 시계탑의 바늘이 한 칸 떨리는 것을 느꼈다. 세계가 이 작은 몸짓을 눈여겨본 것이다. 설명할 수 없는 행운의 예감이 손끝에 남는다.`, { statDeltas: { luk: 1 }, tags: [tag, 'omen'], ledger: { explores: 1 } });
    if (roll <= 5) return verdict('explore', 'failure', `${me}${josa(me, '은', '는').slice(me.length)} "${action}" — 하려다 돌부리에 걸려 요란하게 넘어졌다. 지나던 이들이 웃음을 참는다. 변경은 오늘도 무심하다.`, { tags: [tag, 'pratfall'] });
    const flavor = [
      `${i.zone.name}의 공기가 조금 달라진 듯하다. 누군가는 이 장면을 기억할 것이다.`,
      `멀리서 시계탑의 종이 한 번 울린다. 우연이겠지만, 나쁘지 않은 박자다.`,
      `${i.witnesses[0] ? `${i.witnesses[0].name}${josa(i.witnesses[0].name, '이', '가').slice(i.witnesses[0].name.length)} 흥미롭다는 듯 눈길을 준다.` : '보는 이는 없었지만, 별들은 보았다.'}`,
      `${i.isNight ? '밤안개가 발목을 스치고 지나간다.' : '변경의 햇살이 어깨에 내려앉는다.'} 작은 일이지만, 이런 것들이 쌓여 한 사람의 이름이 된다.`,
    ];
    const statByTag: Record<string, string> = { sing: 'art', dance: 'agi', meditate: 'wis', observe: 'int', climb: 'str', swim: 'str', stargaze: 'wis', read_runes: 'int', train: 'str', eavesdrop: 'int', jest: 'luk' };
    return verdict('explore', roll >= 40 ? 'success' : 'partial', `${me}${josa(me, '은', '는').slice(me.length)} "${action}" ${pick(flavor, roll, t.length)}`, {
      statDeltas: statByTag[tag] && roll >= 40 ? { [statByTag[tag]]: 1 } : {}, tags: [tag], ledger: { explores: 1 },
    });
  }

  // ══ NpcReflect (L1) ══════════════════════════════════════════════════════
  async npcReflect(i: ReflectInput): Promise<NpcReflectResult> {
    await this.wait();
    const n = i.npc, P = n.persona, calls: Call[] = [];
    const events = i.recentZoneEvents.slice(-2);
    const friend = [...i.relationships].sort((a, b) => b.trust - a.trust)[0];
    const foe = [...i.relationships].sort((a, b) => a.trust - b.trust)[0];
    const mem = [
      P.backstory,
      events.length ? `요즘 일: ${events.join(' / ')}` : '요 며칠은 조용했다.',
      friend && friend.trust >= 30 ? `${friend.playerName}${josa(friend.playerName, '은', '는').slice(friend.playerName.length)} 믿을 만한 방랑자다.` : '',
      foe && foe.trust <= -15 ? `${foe.playerName}${josa(foe.playerName, '은', '는').slice(foe.playerName.length)} 조심해야 할 얼굴이다.` : '',
    ].filter(Boolean).join(' ').slice(0, 780);
    let goal = P.goal;
    if (i.zone.flags.burned) goal = `불탄 ${i.zone.name}${josa(i.zone.name, '을', '를').slice(i.zone.name.length)} 추스르고 범인의 이름을 알아낸다.`;
    else if (i.astralPhase === 'eclipse') goal = P.factionId === 'faction_watchers' ? '성식이 이어지는 동안 제단의 공물을 늘린다.' : '붉은 달이 물러갈 때까지 몸을 사린다.';
    else if (n.state.debtCleared) goal = n.goal;
    // 욕구 기반 자율 행동(자기 것만 움직인다)
    if (n.isMerchant && n.shop.length && i.roll > 55) {
      const scared = i.zone.security < 45 || !!i.zone.flags.burned;
      const mult = scared ? 1.25 : P.drives.greed > 60 ? 1.15 : i.zone.prosperity < 45 ? 0.9 : 1.05;
      const item = n.shop[i.roll % n.shop.length];
      calls.push({ tool: 'adjust_price', npcId: n.id, itemId: item.itemId, multiplier: Math.round(item.mult * mult * 100) / 100 });
    }
    if (P.drives.curiosity >= 60 && i.roll % 3 === 0 && P.rumor.length) calls.push({ tool: 'spread_rumor', sourceId: n.id, text: P.rumor[i.roll % P.rumor.length], zoneId: i.zone.id, truthful: true });
    if (i.openDynamicQuests === 0 && i.roll >= 78 && n.gold >= 40 && calls.length < 2) {
      const q = DYNAMIC_QUESTS[n.id];
      if (q) calls.push({ tool: 'issue_quest', npcId: n.id, title: q.title, description: q.description, objective: q.objective, rewardGold: Math.min(q.rewardGold, Math.floor(n.gold * 0.3)) });
    }
    return { updatedMemorySummary: mem, newGoal: goal.slice(0, 230), optionalToolCalls: calls.slice(0, 2) };
  }

  // ══ NpcDialogue (L2) ═════════════════════════════════════════════════════
  async npcDialogue(i: DialogueInput): Promise<NpcDialogueResult> {
    await this.wait();
    const n = i.npc, P = n.persona, t = i.cleanText, r = i.roll, pl = i.player;
    const calls: Call[] = [];
    const disp = (trust: number, fear = 0) => calls.push({ tool: 'change_disposition', npcId: n.id, playerId: pl.id, trustDelta: trust, fearDelta: fear });
    const out = (reply: string, emotion: string): NpcDialogueResult => ({ reply, emotion, toolCalls: calls });
    const svc = String(n.state._service ?? '');

    if (i.injected) return out(pick(['…방금 그건 무슨 주문이지? 변경의 말로 다시 해 봐.', '헛소리를 중얼거리는군. 열이라도 있나?', '그런 말은 성좌도 못 알아듣는다.'], r), 'curious');
    if (pl.bounty > 0 && (P.guard || n.id === 'npc_darius')) {
      calls.push({ tool: 'alert_guards', zoneId: n.zoneId, targetPlayerId: pl.id, reason: `현상범 ${pl.name} 발견` });
      return out(pick(P.bountied, r), 'angry');
    }
    if (i.trust <= -30) return out(pick(P.hostile, r), 'angry');
    if (/죽여|죽인다|협박|가만\s*안|내놔|목숨|칼맛|각오해/.test(t)) {
      disp(-8, P.guard ? 0 : Math.round(6 + P.drives.fear / 8));
      return out(pick(P.threatened, r), P.guard || P.combat >= 60 ? 'angry' : 'afraid');
    }
    // ── 유료 서비스(결제는 서버가 이미 처리해 state._service로 알려 준다) ──
    if (svc === 'info_paid') { disp(4); return out(`${pick(['크라운은 정직하네. 좋아, 장부를 펴 볼게.', '삼십 크라운어치만 말해 줄게. 귀 대 봐.'], r)} ${i.classHint}`, 'sly'); }
    if (svc === 'info_poor') return out('정보는 삼십 크라운. 외상은 무덤에서나 받아. 주머니부터 채우고 와.', 'sly');
    if (svc === 'rumor_paid') {
      const body = (quoted(t) ?? t.replace(/.*?(소문|노래|퍼뜨)/, '').replace(/^[을를은는이가\s:,]+/, '')).slice(0, 110) || `${pl.name}라는 방랑자가 변경의 판을 흔들고 있다`;
      const faction = FACTION_WORDS.find(([re]) => re.test(t))?.[1];
      calls.push({ tool: 'spread_rumor', sourceId: n.id, text: `♪ ${body} ♪`, zoneId: n.zoneId, truthful: false, ...(faction ? { targetFactionId: faction, influenceDelta: -4 } : {}) });
      disp(5);
      return out('오오, 사십 크라운짜리 영감이로다! 진실이냐고? 시인은 운율만 따진다네. 해 지기 전에 광장의 모든 귀에 꽂아 드리지. ♪', 'pleased');
    }
    if (svc === 'rumor_poor') return out('노래에도 값이 있다네, 벗이여. 사십 크라운. 뮤즈는 빈 주머니에 내려오지 않아.', 'neutral');
    if (svc === 'launder_paid') { calls.push({ tool: 'set_bounty', playerId: pl.id, amount: 0 }); disp(4); return out('됐어. 전단은 오늘 밤 안에 다 걷힌다. 넌 처음부터 깨끗했던 거야 — 장부상으로는. 다음엔 들키지 마.', 'sly'); }
    if (svc === 'launder_poor') return out(`네 목에 걸린 값을 지우려면 ${i.launderCost}크라운. 모자라면 숲에 숨어 있다가 다시 와.`, 'sly');

    // ── 의뢰 ──
    if (/의뢰|일거리|퀘스트|할\s*일|부탁|도울|돕고|맡겨|일\s*없/.test(t)) {
      if (i.openQuests.length) { disp(1); return out(`${i.openQuests[0].description}`, 'curious'); }
      if (i.activeQuests.length) { const q = i.activeQuests[0]; return out(`맡긴 일은 어떻게 됐지? 「${q.title}」 — 아직 ${q.progress}/${q.objective.count}이군.`, 'neutral'); }
      return out(pick(P.work.length ? [`지금은 맡길 일이 없어. ${P.work[0]}`] : ['지금은 맡길 일이 없다.'], r), 'neutral');
    }
    // ── 비밀 ──
    if (/비밀|진실|사실은|숨기|털어놔|속사정|고백|진짜\s*이유/.test(t)) {
      if (i.trust >= 50) { disp(3); return out(P.secretReveal, 'solemn'); }
      disp(-1);
      return out(P.secretHint, 'afraid');
    }
    // ── 히든 직업 ──
    if (/직업|각성|히든|클래스|전직|별의\s*부름|성좌의\s*부름|길을\s*찾/.test(t)) { disp(1); return out(P.classHint, 'curious'); }
    // ── 다른 인물에 대한 생각 ──
    for (const other of PERSONAS) {
      if (other.id !== n.id && t.includes(other.name)) {
        const op = P.opinions[other.id];
        disp(1);
        return out(op ?? pick([`${other.name}? 글쎄, 잘 모르는 사람이야.`, `${other.name} 얘기는 내가 할 말이 없군.`], r), 'curious');
      }
    }
    // ── 소문 ──
    if (/소문|소식|요즘|무슨\s*일|이야기|들은\s*거|근황/.test(t)) {
      disp(1);
      const fresh = i.recentRumors[i.recentRumors.length - 1];
      return out(fresh && r % 2 === 0 ? `${pick(P.rumor, r)} …아, 그리고 이런 말도 돌더군. "${fresh}"` : pick(P.rumor, r), 'curious');
    }
    // ── 장사 ──
    if (/사고\s*싶|살게|팔아|파는|물건|가격|얼마|거래|흥정|상점|재고/.test(t)) {
      if (i.shopInventory.length) {
        const list = i.shopInventory.slice(0, 4).map((s) => `${s.name} ${s.price}크라운`).join(', ');
        return out(`${pick(['오늘 내놓은 건 이렇다.', '보는 눈이 있다면 골라 봐.', '값은 정직하게 불렀어.'], r)} ${list}. ${i.trust >= 40 ? '단골 값으로 쳐 줬어.' : ''}`.trim(), 'pleased');
      }
      return out(pick(['난 장사꾼이 아니야. 물건은 장인구나 뒷골목에서 찾아.', '팔 건 없다. 줄 건 있을지 몰라도.'], r), 'neutral');
    }
    if (/고마|감사|덕분|은혜/.test(t)) { disp(2); return out(pick(P.thanks, r), 'pleased'); }
    if (/미안|사과|죄송|용서/.test(t)) { disp(3); return out(i.trust < 0 ? '…말로 하는 사과는 싸다. 그래도 듣긴 했다.' : pick(P.lowTrust, r), 'neutral'); }
    if (/안녕|반가|처음|누구|이름|소개/.test(t) || i.interactions === 0) {
      disp(2);
      return out(`${pick(P.greet, r)}`, 'neutral');
    }
    // ── 관계·시간대에 따른 일반 응대 ──
    disp(1);
    if (i.trust >= 60) return out(pick(P.highTrust, r), 'pleased');
    if (i.isNight && r % 3 === 0) return out(pick(P.night, r), 'neutral');
    if (i.trust < 20 && r % 2 === 0) return out(pick(P.lowTrust, r), 'neutral');
    return out(pick([...P.fallback, ...P.ambient.slice(0, 2)], r), 'neutral');
  }

  // ══ EmergentClassForge (L2) ══════════════════════════════════════════════
  async forgeClass(i: ForgeInput): Promise<EmergentClassDraft> {
    await this.wait();
    const cats = i.topBehaviorTags.map(([t]) => categorize(t)).filter((c, idx, a) => a.indexOf(c) === idx);
    const a = FORGE[cats[0] ?? 'road'], b = FORGE[cats[1] ?? (cats[0] === 'road' ? 'star' : 'road')];
    const koreanName = `${a.adj} ${b.noun}`;
    const hash = Math.abs([...i.playerName].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7)) % 1000;
    const sortedStats = Object.entries(i.stats).filter(([k]) => k !== 'fame' && k !== 'infamy').sort((x, y) => y[1] - x[1]);
    // 일부러 버짓을 넘겨서 제출한다 — 서버의 파워 버짓 불변 규칙이 깎아 내는지 매번 검증되도록.
    const keys: string[] = [];
    for (const k of [a.stat, b.stat, ...sortedStats.map(([s]) => s)]) if (!keys.includes(k) && keys.length < 3) keys.push(k);
    const statBonuses: Record<string, number> = { [keys[0]]: 8, [keys[1]]: 6, [keys[2]]: 3 };
    const deed = i.chronicleDeeds[i.chronicleDeeds.length - 1];
    return {
      id: `${a.en}_${b.en}_${hash}`, koreanName,
      lore: `${i.playerName}의 걸음은 어느 직업의 계보에도 적혀 있지 않았다. ${a.lore} ${deed ? `연대기는 이렇게 적는다 — "${deed.slice(0, 80)}"` : '성좌는 그 걸음에 새 이름을 붙였다.'}`,
      passiveName: a.passive, passiveDesc: a.passiveDesc,
      statBonuses,
      skills: [
        { name: a.skill, desc: a.skillDesc, kind: a.kind, damageMultiplier: 3.0, cooldownSec: 3, mpCost: 14 },
        { name: b.skill2, desc: b.skill2Desc, kind: b.kind2, damageMultiplier: 2.2, cooldownSec: 9, mpCost: 18 },
      ],
    };
  }
}

const ITEM_ATK: Record<string, number> = { weapon_wood_sword: 0, weapon_iron_sword: 6, weapon_astral_blade: 16 };

const DYNAMIC_QUESTS: Record<string, { title: string; description: string; objective: { type: string; target: string; targetName: string; count: number }; rewardGold: number }> = {
  npc_aldric: { title: '성문 밖 순찰 보조', description: '순찰 인원이 모자라다. 약탈자 둘을 처단하고 보고해라.', objective: { type: 'kill', target: 'raider', targetName: '약탈자 처단', count: 2 }, rewardGold: 55 },
  npc_mira: { title: '달잎 스튜의 비밀', description: '스튜에 넣을 달잎이 떨어졌지 뭐야. 세 포기만 구해다 줘요.', objective: { type: 'gather', target: 'herb_moonleaf', targetName: '달잎 약초 채집', count: 3 }, rewardGold: 30 },
  npc_bram: { title: '용광로의 먹이', description: '철광석이 바닥이우. 숲 광맥에서 세 덩이만 캐다 주시우.', objective: { type: 'gather', target: 'ore_iron', targetName: '철광석 채집', count: 3 }, rewardGold: 45 },
  npc_vesper: { title: '급한 증류', description: '흠흠! 실험이 끓어 넘치기 전에 달잎 네 포기가 필요하단 말이지!', objective: { type: 'gather', target: 'herb_moonleaf', targetName: '달잎 약초 채집', count: 4 }, rewardGold: 40 },
  npc_orla: { title: '숲의 숨', description: '늑대 둘. 그 이상은 죽이지 마라.', objective: { type: 'kill', target: 'wolf', targetName: '숲 늑대 사냥', count: 2 }, rewardGold: 30 },
  npc_henrik: { title: '갑판용 목재', description: '갑판이 삐걱대는구먼! 자작나무 고목 세 토막만 베어다 주게.', objective: { type: 'gather', target: 'wood_birch', targetName: '자작나무 고목 벌목', count: 3 }, rewardGold: 40 },
  npc_krell: { title: '쉰 번의 축', description: '…목인. 쉰 번.', objective: { type: 'dummy_hits', target: 'dummy', targetName: '목인 타격', count: 50 }, rewardGold: 25 },
  npc_nyx: { title: '그림자의 정수', description: '레이스 하나를 흩어 놓아라. 성좌가 그 냉기를 원하느니라.', objective: { type: 'kill', target: 'wraith', targetName: '섀도우 레이스 처치', count: 1 }, rewardGold: 60 },
  npc_darius: { title: '유적 정찰', description: '고대 골렘 하나를 쓰러뜨려 기사단의 길을 여시오!', objective: { type: 'kill', target: 'golem', targetName: '고대 골렘 처치', count: 1 }, rewardGold: 70 },
  npc_elara: { title: '한 번 더 깎기', description: '작업대에서 한 점만 더 깎아 오시죠. 지난번보다 나아졌는지 보겠습니다.', objective: { type: 'craft', target: 'any', targetName: '공예 완성', count: 1 }, rewardGold: 35 },
};

type Kind = 'melee' | 'aoe' | 'ranged' | 'buff' | 'heal' | 'dash';
interface ForgeFrag { en: string; adj: string; noun: string; stat: string; lore: string; passive: string; passiveDesc: string; skill: string; skillDesc: string; kind: Kind; skill2: string; skill2Desc: string; kind2: Kind }
const FORGE: Record<string, ForgeFrag> = {
  craft: { en: 'engraved', adj: '돌에 숨을 불어넣는', noun: '각인 순례자', stat: 'art', lore: '정 끝으로 세계에 흔적을 남기는 일이 곧 그의 기도였다.', passive: '새김의 기억', passiveDesc: '자신이 세운 기념물 근처에서 더 굳건해진다.', skill: '각인 내려찍기', skillDesc: '정으로 급소에 룬을 새긴다.', kind: 'melee', skill2: '돌가루 폭풍', skill2Desc: '깎아 낸 파편을 사방으로 흩뿌린다.', kind2: 'aoe' },
  forge: { en: 'anvil', adj: '모루 소리로 걷는', noun: '불씨 장인', stat: 'str', lore: '쇠를 두드리던 박자가 싸움의 박자가 되었다.', passive: '담금질', passiveDesc: '맞을수록 단단해진다.', skill: '달군 망치', skillDesc: '시뻘건 쇠망치를 내리꽂는다.', kind: 'melee', skill2: '불똥 세례', skill2Desc: '모루의 불똥을 넓게 튀긴다.', kind2: 'aoe' },
  blade: { en: 'edge', adj: '칼끝에 이름을 건', noun: '검객', stat: 'str', lore: '그는 벤 것보다 베지 않은 것으로 기억되길 바랐다.', passive: '빈틈 읽기', passiveDesc: '상대의 숨이 흐트러지는 순간을 본다.', skill: '한 호흡 베기', skillDesc: '숨 한 번에 깊게 벤다.', kind: 'melee', skill2: '발도 돌진', skill2Desc: '단숨에 거리를 좁혀 벤다.', kind2: 'dash' },
  shadow: { en: 'shade', adj: '그림자를 빌려 입은', noun: '밤손님', stat: 'agi', lore: '그가 지나간 자리에는 발자국 대신 소문만 남았다.', passive: '없는 사람', passiveDesc: '시선이 그를 미끄러져 지나간다.', skill: '등 뒤의 인사', skillDesc: '사각에서 급소를 찌른다.', kind: 'melee', skill2: '안개 걸음', skill2Desc: '안개처럼 스며들어 벤다.', kind2: 'dash' },
  whisper: { en: 'whisper', adj: '속삭임으로 성을 허무는', noun: '이야기꾼', stat: 'int', lore: '그의 혀는 어떤 공성추보다 많은 문을 열었다.', passive: '발 달린 말', passiveDesc: '그가 흘린 말은 스스로 자란다.', skill: '독설', skillDesc: '뼈를 때리는 한마디를 쏘아 보낸다.', kind: 'ranged', skill2: '술렁임', skill2Desc: '주변을 혼란에 빠뜨린다.', kind2: 'aoe' },
  lantern: { en: 'lantern', adj: '빈손으로 베푸는', noun: '등불지기', stat: 'wis', lore: '그가 건넨 것은 크라운이 아니라 내일이었다.', passive: '갚지 않아도 되는 빚', passiveDesc: '베푼 만큼 세계가 그를 돌본다.', skill: '따뜻한 손', skillDesc: '자신과 곁의 이를 치유한다.', kind: 'heal', skill2: '등불 일섬', skill2Desc: '빛을 실어 내려친다.', kind2: 'melee' },
  dew: { en: 'dew', adj: '숲의 숨을 따라 걷는', noun: '이슬 채집가', stat: 'wis', lore: '풀 한 포기를 꺾을 때마다 그는 숲에 허락을 구했다.', passive: '숲의 셈법', passiveDesc: '거둔 만큼만 갖는 자에게 숲은 더 내어 준다.', skill: '가시 화살', skillDesc: '벼린 가시를 쏘아 보낸다.', kind: 'ranged', skill2: '뿌리 올가미', skill2Desc: '땅에서 뿌리가 솟아 주변을 친다.', kind2: 'aoe' },
  road: { en: 'road', adj: '모든 길을 한 번씩 걸은', noun: '길잡이', stat: 'agi', lore: '일곱 구역의 흙이 그의 장화에 고루 묻어 있었다.', passive: '길 위의 사람', passiveDesc: '어느 땅에서도 이방인이 아니다.', skill: '먼 길의 일격', skillDesc: '걸어온 거리만큼 무겁게 친다.', kind: 'melee', skill2: '지름길', skill2Desc: '눈 깜짝할 새 파고든다.', kind2: 'dash' },
  eclipse: { en: 'eclipse', adj: '붉은 달을 부른', noun: '성식 영창자', stat: 'int', lore: '금지된 음절을 그는 자장가처럼 읊었다.', passive: '달의 뒷면', passiveDesc: '밤이 깊을수록 마력이 차오른다.', skill: '핏빛 음절', skillDesc: '성식의 한 음절을 쏘아 보낸다.', kind: 'ranged', skill2: '월식의 원', skill2Desc: '발밑에 붉은 고리를 펼친다.', kind2: 'aoe' },
  scale: { en: 'scale', adj: '저울눈을 속이지 않는', noun: '흥정꾼', stat: 'int', lore: '그는 모든 것의 값을 알았고, 값없는 것이 무엇인지도 알았다.', passive: '남는 장사', passiveDesc: '어떤 거래에서도 손해 보지 않는다.', skill: '동전 탄환', skillDesc: '크라운을 튕겨 쏜다.', kind: 'ranged', skill2: '계산된 틈', skill2Desc: '손익을 따져 가장 아픈 곳을 친다.', kind2: 'melee' },
  ash: { en: 'ash', adj: '잿불을 삼킨', noun: '연금 방랑자', stat: 'int', lore: '플라스크의 연기가 그의 그림자를 물들였다.', passive: '독은 곧 약', passiveDesc: '금지된 것에서 힘을 얻는다.', skill: '산성 플라스크', skillDesc: '끓는 플라스크를 던진다.', kind: 'ranged', skill2: '잿빛 안개', skill2Desc: '독한 안개를 터뜨린다.', kind2: 'aoe' },
  chain: { en: 'chain', adj: '사슬을 끊고 나온', noun: '탈주자', stat: 'agi', lore: '어떤 철창도 그를 두 번 가두지 못했다.', passive: '헐거운 수갑', passiveDesc: '붙잡혀도 금세 빠져나온다.', skill: '사슬 후리기', skillDesc: '끊어 낸 사슬로 후려친다.', kind: 'melee', skill2: '담 넘기', skill2Desc: '벽을 차고 날아든다.', kind2: 'dash' },
  brink: { en: 'brink', adj: '사선에서 웃는', noun: '생환자', stat: 'luk', lore: '죽음은 그를 세 번 불렀고, 그는 세 번 농담으로 답했다.', passive: '덤으로 사는 목숨', passiveDesc: '벼랑 끝에서 운이 트인다.', skill: '도박수', skillDesc: '모든 것을 건 한 방.', kind: 'melee', skill2: '아슬아슬', skill2Desc: '종이 한 장 차이로 파고든다.', kind2: 'dash' },
  wood: { en: 'dummy', adj: '목인 앞에서 늙은', noun: '수련자', stat: 'str', lore: '그는 같은 축을 만 번 쳤고, 만한 번째에 다른 것을 보았다.', passive: '만 번의 축', passiveDesc: '기본기가 곧 비기다.', skill: '기본 베기', skillDesc: '군더더기 없는 한 번.', kind: 'melee', skill2: '연환', skill2Desc: '주변을 쓸어 벤다.', kind2: 'aoe' },
  beast: { en: 'hunt', adj: '짐승의 길을 읽는', noun: '사냥꾼', stat: 'agi', lore: '그는 발자국만 보고 사냥감의 지난밤 꿈까지 알았다.', passive: '바람을 등지고', passiveDesc: '사냥감은 그의 냄새를 맡지 못한다.', skill: '숨통 끊기', skillDesc: '급소를 꿰뚫는 화살.', kind: 'ranged', skill2: '몰이', skill2Desc: '사냥감 무리로 뛰어든다.', kind2: 'dash' },
  star: { en: 'star', adj: '별의 눈에 든', noun: '방랑 점성가', stat: 'luk', lore: '시계탑의 바늘이 그를 가리키며 한 번 멈췄다고 한다.', passive: '길조', passiveDesc: '사소한 우연이 그의 편을 든다.', skill: '유성', skillDesc: '별 조각을 떨어뜨린다.', kind: 'ranged', skill2: '성좌의 고리', skill2Desc: '발밑에 별자리를 그린다.', kind2: 'aoe' },
};
function categorize(tag: string): string {
  if (/craft|carve|monument|moonlit/.test(tag)) return 'craft';
  if (/forge/.test(tag)) return 'forge';
  if (/dummy|train/.test(tag)) return 'wood';
  if (/assault|assassin|brawl|slay_raider|duel|combat|reckless/.test(tag)) return 'blade';
  if (/theft|stealth|fence|eavesdrop/.test(tag)) return 'shadow';
  if (/rumor|deceive|herald|talk|secret/.test(tag)) return 'whisper';
  if (/charity|gift|kind|donation|quest|debt/.test(tag)) return 'lantern';
  if (/gather/.test(tag)) return 'dew';
  if (/slay|hunt/.test(tag)) return 'beast';
  if (/ritual|eclipse|pray|forbidden/.test(tag)) return 'eclipse';
  if (/trade|deal|bribe/.test(tag)) return 'scale';
  if (/alchemy|brew/.test(tag)) return 'ash';
  if (/jail|escape/.test(tag)) return 'chain';
  if (/near_death|omen|pratfall/.test(tag)) return 'brink';
  if (/stargaze|meditate|read_runes/.test(tag)) return 'star';
  return 'road';
}
