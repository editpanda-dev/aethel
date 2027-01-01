// 경제: 상점 시세 · 거래(구매/판매/선물) · 주기적 물가·재고·세력 금고 변동. 모든 거래는 하네스 툴콜로 커밋된다.
import { HARNESS_LIMITS, ITEMS, clamp, itemName, type ShopItem } from '@aethel/shared';
import { PERSONA_BY_ID } from '../npc/personas';
import { checkAwakening } from './classEngine';
import { executeToolCalls } from './harness';
import { isJailed } from './law';
import { progressQuest } from './quests';
import type { NpcEntity, PlayerEntity } from './types';
import type { World } from './world';

export function buyPrice(world: World, npc: NpcEntity, itemId: string, p?: PlayerEntity): number {
  const def = ITEMS[itemId]; const entry = npc.shop.find((s) => s.itemId === itemId);
  const zone = world.zones.get(npc.zoneId)!;
  let price = def.basePrice * (entry?.mult ?? 1) * zone.priceIndex;
  if (p) {
    const trust = world.rel(npc.id, p.id).trust;
    price *= 1 - clamp(trust, -40, 80) / 400; // 신뢰가 높을수록 최대 20% 할인
    if (p.classId === 'sovereign_of_scales') price *= 0.85;
  }
  return Math.max(1, Math.round(price));
}
export function sellPrice(world: World, npc: NpcEntity, itemId: string, p?: PlayerEntity): number {
  const def = ITEMS[itemId]; const persona = PERSONA_BY_ID[npc.id];
  let price = def.basePrice * (persona?.buys?.includes(itemId) ? 0.9 : 0.5);
  if (def.kind === 'contraband' && npc.factionId !== 'faction_mistveil') price *= 0.3;
  if (p?.classId === 'sovereign_of_scales') price *= 1.15;
  return Math.max(1, Math.round(price));
}
export function shopItemsFor(world: World, npc: NpcEntity, p: PlayerEntity): ShopItem[] {
  if (!npc.isMerchant || !npc.alive) return [];
  const trust = world.rel(npc.id, p.id).trust;
  return npc.shop.filter((s) => (s.minTrust ?? -999) <= trust && ITEMS[s.itemId]).map((s) => {
    const d = ITEMS[s.itemId];
    return { itemId: s.itemId, name: d.name, desc: d.desc, kind: d.kind, price: buyPrice(world, npc, s.itemId, p), sellPrice: sellPrice(world, npc, s.itemId, p), stock: s.stock, forbidden: !!d.forbidden };
  });
}

export interface TradeResult { ok: boolean; message: string }

export function trade(world: World, p: PlayerEntity, npcId: string, mode: 'buy' | 'sell' | 'gift', itemId: string, qtyRaw: number): TradeResult {
  const npc = world.npcs.get(npcId);
  const qty = clamp(Math.floor(Number(qtyRaw) || 1), 1, 99);
  if (!npc) return { ok: false, message: '그런 상대는 없다.' };
  if (!npc.alive) return { ok: false, message: `${npc.name}은(는) 쓰러져 있다.` };
  if (p.hp <= 0) return { ok: false, message: '쓰러진 상태에서는 거래할 수 없다.' };
  if (isJailed(world, p)) return { ok: false, message: '철창 안에서는 거래할 수 없다.' };
  if (Math.hypot(npc.x - p.x, npc.z - p.z) > HARNESS_LIMITS.range) return { ok: false, message: '너무 멀다. 가까이 다가가야 한다.' };
  const rel = world.rel(npc.id, p.id);
  const ctx = { actor: { kind: 'player' as const, id: p.id }, zoneId: npc.zoneId, source: 'trade' as const };

  if (mode === 'gift') {
    const isGold = itemId === 'gold';
    if (!isGold && !ITEMS[itemId]) return { ok: false, message: '알 수 없는 물건이다.' };
    const res = executeToolCalls(world, [isGold ? { tool: 'transfer_gold', fromId: p.id, toId: npc.id, amount: qty } : { tool: 'transfer_item', fromId: p.id, toId: npc.id, itemId, qty }], ctx, { atomic: true });
    if (!res[0].ok) return { ok: false, message: res[0].reason ?? '건넬 수 없다.' };
    const value = isGold ? qty : ITEMS[itemId].basePrice * qty;
    const persona = PERSONA_BY_ID[npc.id];
    const liked = !isGold && persona?.buys?.includes(itemId);
    const trustGain = clamp(Math.round(3 + Math.sqrt(value) * (liked ? 2 : 1.2) * (1 + npc.drives.greed / 200)), 2, HARNESS_LIMITS.disposition);
    executeToolCalls(world, [{ tool: 'change_disposition', npcId: npc.id, playerId: p.id, trustDelta: trustGain, fearDelta: -2 }], { ...ctx, actor: { kind: 'system', id: 'system' }, source: 'system' });
    world.say(npc, pick(world, persona?.thanks ?? ['고맙네.']), 5000); npc.emotion = 'pleased';
    world.ledger(p, 'goodDeeds'); world.tag(p, 'gift', 5); world.gainStat(p, 'fame', 1); rel.interactions++;
    onGift(world, p, npc, itemId, qty, isGold);
    world.system(p.id, `${npc.name}에게 ${isGold ? `${qty}CR` : `${itemName(itemId)} ×${qty}`}을(를) 건넸다. (신뢰 +${trustGain})`);
    checkAwakening(world, p);
    return { ok: true, message: '건넸다.' };
  }

  if (!npc.isMerchant) return { ok: false, message: `${npc.name}은(는) 장사를 하지 않는다.` };
  if (rel.trust <= -30) return { ok: false, message: `${npc.name}은(는) 당신과 거래하기를 거부한다.` };
  if (p.bounty > 0 && (npc.factionId === 'faction_wardens' || npc.id === 'npc_elara')) return { ok: false, message: `${npc.name}: "현상범과는 거래하지 않는다."` };
  if (!ITEMS[itemId]) return { ok: false, message: '알 수 없는 물건이다.' };

  if (mode === 'buy') {
    const entry = npc.shop.find((s) => s.itemId === itemId);
    if (!entry || (entry.minTrust ?? -999) > rel.trust) return { ok: false, message: '그 물건은 아직 내어 주지 않는다.' };
    const total = buyPrice(world, npc, itemId, p) * qty;
    const res = executeToolCalls(world, [{ tool: 'transfer_gold', fromId: p.id, toId: npc.id, amount: total }, { tool: 'transfer_item', fromId: npc.id, toId: p.id, itemId, qty }], ctx, { atomic: true });
    const bad = res.find((r) => !r.ok); if (bad) return { ok: false, message: bad.reason ?? '거래 실패' };
    p.flags[`cb_${itemId}`] = Number(p.flags[`cb_${itemId}`] ?? 0) + total;
    afterTrade(world, p, npc, 0);
    world.system(p.id, `${npc.name}에게서 ${itemName(itemId)} ×${qty}을(를) ${total}CR에 샀다.`);
    return { ok: true, message: '샀다.' };
  }
  // sell
  if (itemId === p.weaponItemId && world.count(p, itemId) <= qty && itemId === 'weapon_wood_sword') return { ok: false, message: '마지막 무기는 팔 수 없다.' };
  const unit = sellPrice(world, npc, itemId, p);
  let total = unit * qty;
  if (total > npc.gold) total = Math.floor(npc.gold); // 상인의 지갑이 허락하는 만큼만
  if (total <= 0) return { ok: false, message: `${npc.name}의 지갑이 비었다.` };
  const res = executeToolCalls(world, [{ tool: 'transfer_item', fromId: p.id, toId: npc.id, itemId, qty }, { tool: 'transfer_gold', fromId: npc.id, toId: p.id, amount: total }], ctx, { atomic: true });
  const bad = res.find((r) => !r.ok); if (bad) return { ok: false, message: bad.reason ?? '거래 실패' };
  const held = world.count(p, itemId) + qty;
  const basisTotal = Number(p.flags[`cb_${itemId}`] ?? 0);
  const basis = held > 0 ? (basisTotal / held) * qty : 0;
  p.flags[`cb_${itemId}`] = Math.max(0, basisTotal - basis);
  const profit = Math.max(0, Math.round(total - basis));
  afterTrade(world, p, npc, profit);
  if (itemId === 'stolen_goods' && npc.factionId === 'faction_mistveil') { world.tag(p, 'fence', 6); world.gainStat(p, 'infamy', 1); }
  if (itemId === 'raider_badge' && npc.id === 'npc_aldric') { world.gainStat(p, 'fame', 2 * qty); world.changeRel(npc.id, p.id, 4 * qty, 0); }
  world.system(p.id, `${npc.name}에게 ${itemName(itemId)} ×${qty}을(를) ${total}CR에 팔았다.${profit > 0 ? ` (이익 ${profit}CR)` : ''}`);
  return { ok: true, message: '팔았다.' };
}

function afterTrade(world: World, p: PlayerEntity, npc: NpcEntity, profit: number): void {
  world.ledger(p, 'trades'); if (profit > 0) world.ledger(p, 'tradeProfit', profit);
  world.prof(p, 'trade'); world.gainStat(p, 'int', 1.2); world.gainStat(p, 'luk', 0.4);
  if (p.ledger.trades % 3 === 1) world.tag(p, 'trade', 5);
  world.changeRel(npc.id, p.id, 1.5, 0);
  if (npc.factionId === 'faction_scales') world.changeRel('npc_aurelia', p.id, 1.5, 0);
  world.rel(npc.id, p.id).interactions++;
  world.addFx({ kind: 'coin', x: npc.x, y: npc.y + 1.6, z: npc.z });
  if (p.ledger.trades % 5 === 0) checkAwakening(world, p);
}

function onGift(world: World, p: PlayerEntity, npc: NpcEntity, itemId: string, qty: number, isGold: boolean): void {
  if (!isGold) progressQuest(world, p, 'deliver', `${npc.id}:${itemId}`, qty);
  // 토마스: 대가 없는 선행 3회 → 혈통 증표
  if (npc.id === 'npc_tomas') {
    world.ledger(p, 'tomasDeeds'); world.gainStat(p, 'fame', 3);
    const deeds = p.ledger.tomasDeeds;
    if (deeds >= 3 && !p.flags.tomasToken) {
      p.flags.tomasToken = true; world.giveItem(p, 'token_bloodline', 1);
      world.say(npc, '…자네는 세 번이나 아무것도 바라지 않았구먼. 이걸 받게.', 8000);
      world.system(p.id, `토마스가 낡은 외투 안주머니에서 무언가를 꺼낸다. — ${PERSONA_BY_ID.npc_tomas.secretReveal}`);
      world.chronicleEvent('bloodline', p.name, `${p.name}이(가) 광장의 노인에게서 초대 수호령의 인장을 물려받았다는 소문이 돈다.`, 'astrolabe_plaza', 2);
    } else if (deeds < 3) world.say(npc, deeds === 1 ? '허허… 대가도 없이 이런 걸. 고맙구먼.' : '또 주는구먼. 자네는 무엇을 바라나? …아무것도? 허허.', 6000);
  }
  // 아우렐리아에게 골드를 건네면 브람의 채무 변제로 처리(해당 의뢰가 활성일 때)
  if (npc.id === 'npc_aurelia' && isGold) progressQuest(world, p, 'pay', 'npc_aurelia', qty);
  // 엘라라에게 걸작을 보이면 비전이 열린다
  if (npc.id === 'npc_elara' && itemId === 'masterwork_carving' && !p.flags.elaraSecret) {
    p.flags.elaraSecret = true; world.changeRel(npc.id, p.id, 20, 0);
    world.say(npc, '…이 조각, 숨이 깃들었군요. 성좌 각인의 비전을 엽니다.', 8000);
    world.system(p.id, `엘라라: "${PERSONA_BY_ID.npc_elara.secretReveal}"`);
  }
  if (npc.id === 'npc_nyx' && (itemId === 'catalyst_forbidden' || itemId === 'wraith_essence')) world.gainStat(p, 'infamy', 3);
}

const pick = <T,>(world: World, arr: T[]): T => arr[Math.floor(world.rand() * arr.length) % arr.length];

/** 60초 주기 경제 틱: 재고·지갑 회복, 번영 기반 물가 지수, 세력 금고, 방화 복구 */
export function economyTick(world: World): void {
  const now = world.now();
  for (const n of world.npcs.values()) {
    const persona = PERSONA_BY_ID[n.id]; if (!persona || !n.alive) continue;
    for (const base of persona.shop) {
      const e = n.shop.find((s) => s.itemId === base.itemId);
      if (e && e.stock < base.stock) { e.stock++; n.dirty = true; }
      if (e && e.mult !== base.mult) { e.mult += (base.mult - e.mult) * 0.15; if (Math.abs(e.mult - base.mult) < 0.02) e.mult = base.mult; n.dirty = true; }
    }
    if (n.gold < persona.gold) { n.gold += Math.ceil((persona.gold - n.gold) * 0.08) + 2; n.dirty = true; }
  }
  let zoneDirty = false;
  for (const z of world.zones.values()) {
    const target = clamp(1.25 - z.prosperity / 200 + (z.flags.burned ? 0.2 : 0) - (Number(z.flags.festivalUntil ?? 0) > now ? 0.1 : 0), 0.7, 1.6);
    if (Math.abs(target - z.priceIndex) > 0.005) { z.priceIndex = Math.round((z.priceIndex + (target - z.priceIndex) * 0.5) * 1000) / 1000; world.dirtyZones.add(z.id); zoneDirty = true; }
    // 방화는 6분 뒤 복구되지만 그을음의 기억(번영 하락)은 남는다
    if (z.flags.burned && now - Number(z.flags.burnedAt ?? 0) > 6 * 60_000) {
      delete z.flags.burned; delete z.flags.burnedAt; world.dirtyZones.add(z.id); zoneDirty = true;
      world.chronicleEvent('rebuilt', world.zoneName(z.id), `${z.name}의 불탄 자리에 장인들이 새 들보를 올렸다.`, z.id, 1);
    }
  }
  if (zoneDirty) world.mutation({ zones: [...world.zones.values()] });
  for (const f of world.factions.values()) { f.treasury += Math.round(f.influence * 0.6); world.dirtyFactions.add(f.id); }
}
