// 멱등 시드: 빈 DB일 때만 7구역 / 15 NPC / 12 히든 직업 / 4 세력 / 초기 퀘스트·소문을 채운다.
import { FACTION_DEFS, ZONE_DEFS, type ClassRecord, type QuestObjective, type SkillDef } from '@aethel/shared';
import { PERSONAS } from '../npc/personas';
import type { DbHandle } from './client';
import * as t from './schema';

const sk = (id: string, name: string, kind: SkillDef['kind'], damageMultiplier: number, cooldownSec: number, mpCost: number, range: number, radius: number, color: string, desc: string): SkillDef =>
  ({ id, name, desc, kind, damageMultiplier, cooldownSec, mpCost, range, radius, color });

export const SEED_CLASSES: ClassRecord[] = [
  {
    id: 'astral_engraver', name: '성좌의 각인사', maxHolders: 1, holders: [], isEmergent: false, weaponVisual: 'chisel', auraColor: '#9fd0ff',
    lore: '만월의 밤, 정 끝으로 돌이 아니라 하늘을 새기는 단 한 명의 계승자.', hint: '예술 15 · 만월 야간 공예 3회 · 엘라라의 신뢰',
    passiveName: '성좌의 정', passiveDesc: '공예 품질 +25, 설치한 기념물의 오라가 강해진다.', statBonuses: { art: 6, int: 3, wis: 3 },
    skills: [sk('engraver_starline', '별새김 일섬', 'ranged', 2.0, 6, 14, 14, 0, '#9fd0ff', '허공에 새긴 성좌의 선을 쏘아 보낸다.'), sk('engraver_ward', '각인 결계', 'aoe', 1.4, 8, 16, 0, 6, '#cfe8ff', '발밑에 룬을 새겨 주변의 적을 태운다.')],
  },
  {
    id: 'nameless_blademaster', name: '무명 검성', maxHolders: 2, holders: [], isEmergent: false, weaponVisual: 'katana', auraColor: '#e8e8ff',
    lore: '이름도 깃발도 없이, 목인 앞에서 벼려진 한 자루의 축.', hint: '목인 타격 80회 · 전투/결투 승 3회 · 크렐의 신뢰',
    passiveName: '무명의 축', passiveDesc: '기본 공격 피해 +20%, 치명타 확률 +10%.', statBonuses: { str: 5, agi: 5, luk: 2 },
    skills: [sk('blade_flash', '무명 일섬', 'dash', 2.4, 6, 16, 9, 0, '#ffffff', '눈 깜짝할 사이 전방을 베며 지나간다.'), sk('blade_moon', '잔월 베기', 'aoe', 1.8, 5, 12, 0, 5, '#cfd8ff', '초승달 검기로 주변을 쓸어 벤다.')],
  },
  {
    id: 'sovereign_of_scales', name: '황금 저울의 지배자', maxHolders: 2, holders: [], isEmergent: false, weaponVisual: 'scale_staff', auraColor: '#f2c94c',
    lore: '값을 정하는 자가 세상을 정한다. 저울은 언제나 그의 쪽으로 기운다.', hint: '거래 10회 · 누적 이익 500CR · 아우렐리아의 신뢰',
    passiveName: '기울어진 저울', passiveDesc: '구매가 -15%, 판매가 +15%.', statBonuses: { int: 5, luk: 4, wis: 3 },
    skills: [sk('scales_coin', '황금 투척', 'ranged', 1.8, 5, 10, 14, 0, '#f2c94c', '무게 실린 금화를 탄환처럼 날린다.'), sk('scales_bond', '채권 집행', 'buff', 1.0, 12, 18, 0, 0, '#ffe28a', '12초간 공격력이 크게 오른다.')],
  },
  {
    id: 'ashen_alchemist', name: '잿빛 연금술사', maxHolders: 2, holders: [], isEmergent: false, weaponVisual: 'flask', auraColor: '#9ad17a',
    lore: '금지된 것을 끓여 본 자만이 재 속에서 생명을 건진다.', hint: '연금·금지 촉매 제조 4회 · 지능 15 · 베스퍼의 신뢰',
    passiveName: '잿빛 증류', passiveDesc: '물약 효과 +50%, 연금 제조 시 추가 산출.', statBonuses: { int: 6, wis: 4, agi: 2 },
    skills: [sk('ash_flask', '잿빛 플라스크', 'aoe', 2.0, 6, 14, 12, 5, '#9ad17a', '폭발하는 플라스크를 던진다.'), sk('ash_mist', '재생의 연기', 'heal', 1.6, 10, 18, 0, 6, '#c8f0b0', '치유의 연기를 피워 HP를 회복한다.')],
  },
  {
    id: 'phantom_scribe', name: '유령의 서기관', maxHolders: 3, holders: [], isEmergent: false, weaponVisual: 'dagger', auraColor: '#8f7fd6',
    lore: '그가 적으면 소문이 되고, 그가 지우면 없던 일이 된다.', hint: '소문 구매/조작 4회 · 거짓으로 NPC 흔들기 2회 · 실바 또는 코르부스의 신뢰',
    passiveName: '보이지 않는 잉크', passiveDesc: '절도·잠입 판정 +15, 소문 구매가 절반.', statBonuses: { agi: 5, int: 4, luk: 3 },
    skills: [sk('scribe_step', '그림자 필사', 'dash', 2.0, 6, 14, 9, 0, '#8f7fd6', '그림자 속으로 미끄러져 적의 뒤를 긋는다.'), sk('scribe_ink', '거짓의 잉크', 'ranged', 1.6, 4.5, 8, 14, 0, '#5b4a9c', '검은 잉크 비수를 날린다.')],
  },
  {
    id: 'silent_justiciar', name: '침묵의 심판관', maxHolders: 2, holders: [], isEmergent: false, weaponVisual: 'justice_blade', auraColor: '#5fa8e8',
    lore: '선고는 짧고, 집행은 조용하다. 변경의 법이 사람의 형상을 한 것.', hint: '범죄자·몬스터 처단 5회 · 명성 40 · 알드릭의 신뢰',
    passiveName: '집행 권한', passiveDesc: '현상범·몬스터에게 피해 +25%.', statBonuses: { str: 5, wis: 4, agi: 3 },
    skills: [sk('just_verdict', '침묵의 선고', 'melee', 2.4, 6.5, 16, 4, 0, '#5fa8e8', '단 한 번의 무거운 일격.'), sk('just_seal', '속박의 인장', 'aoe', 1.5, 7, 14, 0, 6, '#a8d0ff', '법의 인장으로 주변을 내리친다.')],
  },
  {
    id: 'abyssal_cantor', name: '심연의 성가대', maxHolders: 2, holders: [], isEmergent: false, weaponVisual: 'staff', auraColor: '#b455d6',
    lore: '가라앉은 별을 위해 노래하는 자. 그의 성가에 붉은 달이 답한다.', hint: '유적 성식 의식 참여 · 악명 35 · 닉스의 신뢰',
    passiveName: '붉은 달의 총애', passiveDesc: '성식 중 모든 피해 +40%, 밤에 MP 재생 2배.', statBonuses: { int: 6, wis: 3, luk: 3 },
    skills: [sk('cantor_hymn', '심연의 성가', 'aoe', 2.2, 7, 18, 0, 7, '#b455d6', '불협의 성가로 주변을 찢는다.'), sk('cantor_star', '가라앉은 별', 'ranged', 2.4, 6, 20, 16, 0, '#ff5fa0', '검붉은 별을 떨어뜨린다.')],
  },
  {
    id: 'lost_crown_warden', name: '버려진 왕관의 수호자', maxHolders: 1, holders: [], isEmergent: false, weaponVisual: 'crown_mace', auraColor: '#ffd97a',
    lore: '왕관은 다스리는 자가 아니라 지키는 자의 것. 초대 수호령의 맹세를 잇는 단 한 사람.', hint: '토마스에게 대가 없는 선행 3회 · 명성 45 · 행운',
    passiveName: '초대의 맹세', passiveDesc: '최대 HP +60, 광장 지구에서 HP 재생 3배.', statBonuses: { str: 4, wis: 4, luk: 4 },
    skills: [sk('crown_oath', '왕관의 맹세', 'heal', 2.0, 12, 20, 0, 8, '#ffd97a', '맹세의 빛으로 자신과 주변을 치유한다.'), sk('crown_strike', '수호의 일격', 'melee', 2.2, 5.5, 14, 4, 0, '#fff0b8', '황금빛 철퇴를 내리친다.')],
  },
  {
    id: 'hollow_stalker', name: '야생의 추적자', maxHolders: 3, holders: [], isEmergent: false, weaponVisual: 'bow', auraColor: '#7fc98f',
    lore: '풀을 눕히지 않는 걸음. 숲이 받아들인 사냥꾼.', hint: '숲 사냥 10회 · 채집 10회 · 올라의 신뢰',
    passiveName: '숲의 걸음', passiveDesc: '숲·유적에서 이동 속도 +12%, 채집 산출 2배.', statBonuses: { agi: 6, wis: 3, luk: 3 },
    skills: [sk('stalker_arrow', '늑대의 화살', 'ranged', 2.2, 5, 12, 18, 0, '#7fc98f', '멀리서 급소를 꿰뚫는다.'), sk('stalker_leap', '추적자의 도약', 'dash', 1.8, 5, 10, 9, 0, '#b8f0c0', '짐승처럼 도약해 덮친다.')],
  },
  {
    id: 'crucible_forgemaster', name: '불꽃의 대장장이', maxHolders: 2, holders: [], isEmergent: false, weaponVisual: 'hammer', auraColor: '#ff8a3c',
    lore: '용광로가 사람을 고르는 날이 있다. 그날 망치는 무기가 된다.', hint: '브람 구원 또는 단조 5회 · 근력 16',
    passiveName: '달궈진 심장', passiveDesc: '단조 결과물 등급 상승, 방어 +15%.', statBonuses: { str: 7, art: 3, wis: 2 },
    skills: [sk('forge_slam', '용광로 강타', 'aoe', 2.4, 7, 18, 0, 5, '#ff8a3c', '불티와 함께 대지를 내리찍는다.'), sk('forge_heat', '달군 쇠', 'buff', 1.0, 14, 16, 0, 0, '#ffb070', '12초간 공격력이 크게 오른다.')],
  },
  {
    id: 'fortune_drifter', name: '운명의 방랑자', maxHolders: 3, holders: [], isEmergent: false, weaponVisual: 'cards', auraColor: '#6fe0d0',
    lore: '사선을 세 번 넘은 자에게 운명은 주사위를 맡긴다.', hint: 'HP 10% 이하 생환 3회 · 행운 16 · 대성공 2회',
    passiveName: '구사일생', passiveDesc: '치명적인 일격을 30초에 한 번 HP 1로 버틴다. d100 판정 +8.', statBonuses: { luk: 8, agi: 4 },
    skills: [sk('drift_dice', '운명의 주사위', 'melee', 2.0, 4.5, 10, 4, 0, '#6fe0d0', '무엇이 나올지는 던져 봐야 안다.'), sk('drift_escape', '기사회생', 'heal', 1.8, 12, 16, 0, 0, '#b0fff0', '벼랑 끝에서 숨을 되찾는다.')],
  },
  {
    id: 'banneret_of_valdheim', name: '전장의 지휘관', maxHolders: 2, holders: [], isEmergent: false, weaponVisual: 'banner', auraColor: '#4f8fd8',
    lore: '깃발이 서는 곳에 전열이 선다. 발드헤임이 다시 세운 기사단의 첫 이름.', hint: '보스·큰 위협 격퇴 · 다리우스의 신뢰',
    passiveName: '발드헤임의 깃발', passiveDesc: '주변 아군의 HP 재생 +, 보스에게 피해 +20%.', statBonuses: { str: 4, wis: 4, agi: 2, int: 2 },
    skills: [sk('banner_charge', '돌격 명령', 'buff', 1.0, 14, 18, 0, 0, '#4f8fd8', '12초간 공격력이 크게 오른다.'), sk('banner_smash', '깃발 강타', 'aoe', 2.2, 6, 16, 0, 6, '#9cc4ff', '깃대를 휘둘러 주변을 쓸어 낸다.')],
  },
];

export interface QuestTemplate { id: string; giverNpcId: string; title: string; description: string; objective: QuestObjective; rewardGold: number; rewardItemId?: string; rewardTrust: number }
export const SEED_QUESTS: QuestTemplate[] = [
  { id: 'q_bram_debt', giverNpcId: 'npc_bram', title: '삼백 크라운의 사슬', description: '브람의 공방이 황금저울에 담보로 잡혔다. 아우렐리아에게 300CR을 대신 갚아 사슬을 끊어 주자. (아우렐리아에게 "브람의 빚을 갚겠다"고 말하거나 자유 행동으로 갚을 수 있다)', objective: { type: 'pay', target: 'npc_aurelia', targetName: '아우렐리아에게 변제', count: 300 }, rewardGold: 0, rewardItemId: 'weapon_iron_sword', rewardTrust: 45 },
  { id: 'q_aldric_raiders', giverNpcId: 'npc_aldric', title: '약탈자 현상 수배', description: '자작나무 숲 서쪽에 약탈자 무리가 늘었다. 셋을 처단하고 돌아오라.', objective: { type: 'kill', target: 'raider', targetName: '약탈자 처단', count: 3 }, rewardGold: 90, rewardTrust: 22 },
  { id: 'q_krell_dummies', giverNpcId: 'npc_krell', title: '서른 번의 축', description: '…목인. 서른 번. 그 다음에 말해라.', objective: { type: 'dummy_hits', target: 'dummy', targetName: '목인 타격', count: 30 }, rewardGold: 20, rewardTrust: 18 },
  { id: 'q_orla_wolves', giverNpcId: 'npc_orla', title: '무리의 균형', description: '늑대가 너무 불었다. 넷만 솎아 내라. 그 이상은 안 된다.', objective: { type: 'kill', target: 'wolf', targetName: '숲 늑대 사냥', count: 4 }, rewardGold: 60, rewardTrust: 22 },
  { id: 'q_vesper_herbs', giverNpcId: 'npc_vesper', title: '달잎 다섯 포기', description: '흠흠! 증류식에 달잎이 모자라단 말이지. 숲에서 다섯 포기만 따다 주게.', objective: { type: 'gather', target: 'herb_moonleaf', targetName: '달잎 약초 채집', count: 5 }, rewardGold: 70, rewardItemId: 'potion_minor', rewardTrust: 22 },
  { id: 'q_elara_carving', giverNpcId: 'npc_elara', title: '돌을 아는 손', description: '작업대에서 두 번 깎아 보시죠. 당신 손이 돌을 아는지 보겠습니다.', objective: { type: 'craft', target: 'any', targetName: '공예 완성', count: 2 }, rewardGold: 50, rewardItemId: 'stone_granite', rewardTrust: 18 },
  { id: 'q_henrik_golem', giverNpcId: 'npc_henrik', title: '골렘의 심장', description: '강 건너 수집가가 골렘 핵을 찾는다네! 유적의 고대 골렘을 하나 쓰러뜨려 주게.', objective: { type: 'kill', target: 'golem', targetName: '고대 골렘 격파', count: 1 }, rewardGold: 150, rewardTrust: 22 },
  { id: 'q_darius_boss', giverNpcId: 'npc_darius', title: '기사단의 속죄', description: '유적 깊은 곳의 성식 수호자를 쓰러뜨리시오. 발드헤임의 깃발이 그대를 기다리오!', objective: { type: 'kill', target: 'eclipse_warden', targetName: '성식 수호자 토벌', count: 1 }, rewardGold: 500, rewardTrust: 45 },
  { id: 'q_mira_stew', giverNpcId: 'npc_mira', title: '영감님의 스튜', description: '벤치의 토마스 영감님께 스튜 한 그릇만 가져다줘요. 값은 내가 낼게. (스튜를 사서 토마스에게 선물)', objective: { type: 'deliver', target: 'npc_tomas:meal_stew', targetName: '토마스에게 스튜 전달', count: 1 }, rewardGold: 25, rewardTrust: 18 },
  { id: 'q_sylva_whisper', giverNpcId: 'npc_sylva', title: '시인의 입', description: '코르부스한테 가서 말을 걸어 봐. 그 시인이 요즘 뭘 노래하는지 알아야겠거든.', objective: { type: 'talk', target: 'npc_corvus', targetName: '코르부스와 대화', count: 1 }, rewardGold: 30, rewardTrust: 14 },
  { id: 'q_nyx_catalyst', giverNpcId: 'npc_nyx', title: '검은 공물', description: '금지된 촉매 하나를 제단으로 가져오라. 성좌가 너의 그림자를 기억하리라.', objective: { type: 'deliver', target: 'npc_nyx:catalyst_forbidden', targetName: '닉스에게 금지된 촉매 전달', count: 1 }, rewardGold: 100, rewardTrust: 28 },
  { id: 'q_aurelia_spice', giverNpcId: 'npc_aurelia', title: '향신료 독점', description: '외대륙 향신료 두 자루를 가져오시면 시세보다 후하게 쳐 드리지요.', objective: { type: 'deliver', target: 'npc_aurelia:rare_spice', targetName: '아우렐리아에게 향신료 납품', count: 2 }, rewardGold: 260, rewardTrust: 22 },
];

const SEED_RUMORS: Array<[string, string, string]> = [
  ['대장장이 브람이 황금저울에 삼백 크라운을 빚져 공방을 뺏길 판이라네.', '미라', 'astrolabe_plaza'],
  ['유적 쪽 하늘이 밤마다 붉게 물든다. 관측자들이 뭔가를 깨우려 한다더군.', '알드릭', 'astrolabe_plaza'],
  ['목인을 여든 번 친 자에게 외팔 교관이 처음으로 입을 열었다는 소문.', '코르부스', 'vanguard_grounds'],
  ['만월의 밤에 깎은 조각에는 숨이 깃든다. 엘라라는 그런 것만 걸작이라 부른다.', '코르부스', 'forge_ward'],
  ['광장 벤치의 노인은 아무것도 바라지 않는 사람에게만 외투 안주머니를 연다.', '실바', 'mistveil_alley'],
];

export function seedIfEmpty(h: DbHandle, now: number): boolean {
  const count = h.sqlite.prepare('SELECT COUNT(*) AS c FROM zones').get() as { c: number };
  if (count.c > 0) return false;
  const { db } = h;
  h.sqlite.transaction(() => {
    for (const z of ZONE_DEFS) db.insert(t.zones).values({ id: z.id, name: z.name, security: z.security, prosperity: z.prosperity, controllingFactionId: z.faction, flags: '{}', priceIndex: 1 }).run();
    for (const f of FACTION_DEFS) db.insert(t.factions).values({ id: f.id, name: f.name, color: f.color, creed: f.creed, influence: f.influence, treasury: f.treasury }).run();
    for (const p of PERSONAS) {
      db.insert(t.npcs).values({
        id: p.id, name: p.name, role: p.role, factionId: p.factionId, homeZoneId: p.homeZone, zoneId: p.homeZone, x: p.home.x, z: p.home.z,
        hp: p.maxHp, maxHp: p.maxHp, alive: true, gold: p.gold, drives: JSON.stringify(p.drives), memory: p.backstory, goal: p.goal,
        shop: JSON.stringify(p.shop), state: '{}', updatedAt: now,
      }).run();
    }
    for (const c of SEED_CLASSES) db.insert(t.classes).values({ id: c.id, name: c.name, maxHolders: c.maxHolders, isEmergent: false, holders: '[]', data: JSON.stringify(c), createdAt: now }).run();
    for (const q of SEED_QUESTS) {
      db.insert(t.quests).values({ id: q.id, templateId: q.id, giverNpcId: q.giverNpcId, playerId: null, status: 'open', progress: 0, data: JSON.stringify(q), createdAt: now }).run();
    }
    SEED_RUMORS.forEach(([text, sourceName, zoneId], i) => db.insert(t.rumors).values({ id: `rumor_seed_${i}`, text, sourceName, zoneId, truthful: true, timestamp: now - (SEED_RUMORS.length - i) * 60000 }).run());
    db.insert(t.worldEvents).values({ id: 'evt_seed_0', kind: 'founding', zoneId: 'astrolabe_plaza', actorName: '성좌 시계탑', text: '발드헤임 변경령의 연대기가 열렸다. 아직 쓰이지 않은 페이지가 방랑자들을 기다린다.', importance: 2, timestamp: now }).run();
  })();
  return true;
}
