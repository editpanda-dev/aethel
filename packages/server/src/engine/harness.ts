// ─────────────────────────────────────────────────────────────────────────────
// 불변 툴콜 하네스. LLM(또는 Mock)이 내놓은 어떤 출력도 이 관문을 통과해야만 월드에 커밋된다.
//
//  불변 5원칙
//   1. 사망(alive=false) 엔티티의 모든 행동 거부
//   2. 자원 보존: 실제 보유 골드/아이템을 초과하는 전송·퀘스트 보상 거부
//   3. 하드 클램핑: 신뢰/공포 ±25, 스탯 ±3, 가격 배율 [0.5, 3.0], 치안/번영 ±20 (1회 호출당)
//   4. 권한·거리 검증: 비상인의 가격 조작 거부, 근접 거래·공격 반경 15m
//   5. 안티 프롬프트 인젝션: 유저 입력은 <USER_IN_CHARACTER_ACTION> 격리, 탈취 시도는 무효화
// ─────────────────────────────────────────────────────────────────────────────
import {
  FACTION_BY_ID, HARNESS_LIMITS, ITEMS, MONUMENT_MATERIALS, TEMPLE_CENTER, ToolCallSchema, ECLIPSE_DURATION_MS, STAT_LABELS, ZONE_BY_ID,
  clamp, detectInjection, getTerrainHeight, isWalkable, itemName, pointInsideCollider, sanitizeUserText, wrapUserAction, zoneAt, INJECTION_NARRATIVE,
  type MonumentState, type QuestState, type ToolCall, type ZoneId,
} from '@aethel/shared';
import { damagePlayer, damageMonster, killNpc } from './combat';
import { addBounty, clearBounty, guardsRespond, isJailed, jail, release } from './law';
import { invalidateQuestCache } from './quests';
import type { NpcEntity, PlayerEntity } from './types';
import type { World } from './world';

export interface HarnessCtx {
  actor: { kind: 'player' | 'npc' | 'system'; id: string };
  zoneId: ZoneId;
  source: 'causality' | 'dialogue' | 'reflect' | 'trade' | 'craft' | 'system';
}
export interface ToolResult { tool: string; ok: boolean; reason?: string; effect?: string; call?: ToolCall; clamped?: boolean }

type Holder = { kind: 'player'; p: PlayerEntity } | { kind: 'npc'; n: NpcEntity } | { kind: 'faction'; id: string };

function holder(world: World, id: string): Holder | null {
  const p = world.players.get(id); if (p) return { kind: 'player', p };
  const n = world.npcs.get(id); if (n) return { kind: 'npc', n };
  if (world.factions.has(id)) return { kind: 'faction', id };
  return null;
}
function holderAlive(world: World, h: Holder): boolean { return h.kind === 'player' ? h.p.hp > 0 : h.kind === 'npc' ? h.n.alive : true; }
function holderName(world: World, h: Holder): string { return h.kind === 'player' ? h.p.name : h.kind === 'npc' ? h.n.name : world.factions.get(h.id)!.name; }
function holderGold(world: World, h: Holder): number { return h.kind === 'player' ? h.p.gold : h.kind === 'npc' ? h.n.gold : world.factions.get(h.id)!.treasury; }
function addHolderGold(world: World, h: Holder, d: number): void {
  if (h.kind === 'player') world.addGold(h.p, d);
  else if (h.kind === 'npc') { h.n.gold = Math.max(0, h.n.gold + d); h.n.dirty = true; }
  else { const f = world.factions.get(h.id)!; f.treasury = Math.max(0, f.treasury + d); world.dirtyFactions.add(h.id); }
}
function holderItems(h: Holder, itemId: string): number {
  if (h.kind === 'player') return h.p.inventory[itemId] ?? 0;
  if (h.kind === 'npc') return h.n.shop.find((s) => s.itemId === itemId)?.stock ?? 0;
  return 0;
}
function addHolderItems(world: World, h: Holder, itemId: string, d: number): void {
  if (h.kind === 'player') { if (d > 0) world.giveItem(h.p, itemId, d); else world.takeItem(h.p, itemId, -d); }
  else if (h.kind === 'npc') {
    let e = h.n.shop.find((s) => s.itemId === itemId);
    if (!e) { e = { itemId, stock: 0, mult: 1 }; h.n.shop.push(e); }
    e.stock = Math.max(0, e.stock + d); h.n.dirty = true;
  }
}
function dist(world: World, a: string, b: string): number | null {
  const pa = world.findEntityPos(a), pb = world.findEntityPos(b);
  if (!pa || !pb) return null;
  return Math.hypot(pa.x - pb.x, pa.z - pb.z);
}
const fail = (tool: string, reason: string): ToolResult => ({ tool, ok: false, reason });

/** 검증 단계: 문제가 있으면 거부 사유, 없으면 (클램프가 적용된) 정규화 호출을 돌려준다 */
function validate(world: World, raw: unknown, ctx: HarnessCtx): { call?: ToolCall; error?: ToolResult; clamped: boolean } {
  const parsed = ToolCallSchema.safeParse(raw);
  const toolName = String((raw as { tool?: unknown })?.tool ?? 'unknown');
  if (!parsed.success) return { error: fail(toolName, `스키마 위반: ${parsed.error.issues[0]?.path.join('.')} ${parsed.error.issues[0]?.message}`), clamped: false };
  const c = { ...parsed.data } as ToolCall;
  let clamped = false;
  const lim = HARNESS_LIMITS;

  // [원칙 1] 행위 주체가 죽었으면 전부 거부
  if (ctx.actor.kind !== 'system') {
    const a = holder(world, ctx.actor.id);
    if (!a) return { error: fail(c.tool, '행위 주체를 찾을 수 없음'), clamped };
    if (!holderAlive(world, a)) return { error: fail(c.tool, `사망한 엔티티(${holderName(world, a)})는 행동할 수 없음`), clamped };
  }
  const npcOwnOnly = ctx.source === 'dialogue' || ctx.source === 'reflect';
  const requireAliveNpc = (id: string): NpcEntity | ToolResult => {
    const n = world.npcs.get(id); if (!n) return fail(c.tool, `존재하지 않는 NPC: ${id}`);
    if (!n.alive) return fail(c.tool, `사망한 NPC(${n.name})는 행동할 수 없음`);
    return n;
  };
  const requirePlayer = (id: string): PlayerEntity | ToolResult => world.players.get(id) ?? fail(c.tool, `존재하지 않는 플레이어: ${id}`);
  const isErr = (v: unknown): v is ToolResult => !!v && typeof v === 'object' && 'ok' in (v as object) && (v as ToolResult).ok === false;
  const textGuard = (s: string): string | null => (detectInjection(s) ? null : sanitizeUserText(s, 240));

  switch (c.tool) {
    case 'move_to': {
      const n = requireAliveNpc(c.entityId); if (isErr(n)) return { error: n, clamped };
      if (npcOwnOnly && c.entityId !== ctx.actor.id) return { error: fail(c.tool, '다른 엔티티를 이동시킬 권한 없음'), clamped };
      if (c.x !== undefined && c.z !== undefined && !isWalkable(c.x, c.z)) return { error: fail(c.tool, '이동 불가 지형'), clamped };
      break;
    }
    case 'transfer_gold': case 'transfer_item': {
      const from = holder(world, c.fromId), to = holder(world, c.toId);
      if (!from || !to) return { error: fail(c.tool, '전송 당사자를 찾을 수 없음'), clamped };
      if (c.fromId === c.toId) return { error: fail(c.tool, '자기 자신에게는 전송 불가'), clamped };
      if (!holderAlive(world, from)) return { error: fail(c.tool, `사망한 엔티티(${holderName(world, from)})는 건넬 수 없음`), clamped };
      if (!holderAlive(world, to) && ctx.source !== 'causality') return { error: fail(c.tool, `사망한 엔티티(${holderName(world, to)})는 받을 수 없음`), clamped };
      if (npcOwnOnly && c.fromId !== ctx.actor.id) return { error: fail(c.tool, 'NPC는 자신의 소유물만 건넬 수 있음'), clamped };
      if (from.kind === 'player' && isJailed(world, from.p) && ctx.source === 'trade') return { error: fail(c.tool, '수감 중에는 거래 불가'), clamped };
      // [원칙 4] 근접 15m
      if (from.kind !== 'faction' && to.kind !== 'faction') {
        const d = dist(world, c.fromId, c.toId);
        if (d === null || d > lim.range) return { error: fail(c.tool, `거리 초과(${d === null ? '?' : d.toFixed(1)}m > ${lim.range}m)`), clamped };
      }
      // [원칙 2] 자원 보존
      if (c.tool === 'transfer_gold') {
        if (holderGold(world, from) < c.amount) return { error: fail(c.tool, `보유 골드 부족(${Math.floor(holderGold(world, from))} < ${c.amount})`), clamped };
      } else {
        if (!ITEMS[c.itemId]) return { error: fail(c.tool, `존재하지 않는 아이템: ${c.itemId}`), clamped };
        if (holderItems(from, c.itemId) < c.qty) return { error: fail(c.tool, `보유 수량 부족(${itemName(c.itemId)} ${holderItems(from, c.itemId)} < ${c.qty})`), clamped };
        if (to.kind === 'faction') return { error: fail(c.tool, '세력 금고는 아이템을 받을 수 없음'), clamped };
      }
      break;
    }
    case 'adjust_price': {
      const n = requireAliveNpc(c.npcId); if (isErr(n)) return { error: n, clamped };
      if (!n.isMerchant) return { error: fail(c.tool, `${n.name}은(는) 상인이 아니므로 가격을 조작할 수 없음`), clamped };
      if (npcOwnOnly && c.npcId !== ctx.actor.id) return { error: fail(c.tool, '다른 상인의 가격을 바꿀 권한 없음'), clamped };
      if (ctx.actor.kind === 'player') { const d = dist(world, ctx.actor.id, c.npcId); if (d === null || d > lim.range) return { error: fail(c.tool, '거리 초과'), clamped }; }
      if (!Number.isFinite(c.multiplier)) return { error: fail(c.tool, '잘못된 배율'), clamped };
      const m = clamp(c.multiplier, lim.priceMin, lim.priceMax); if (m !== c.multiplier) { c.multiplier = m; clamped = true; }
      if (c.itemId && !n.shop.some((s) => s.itemId === c.itemId)) return { error: fail(c.tool, '취급하지 않는 품목'), clamped };
      break;
    }
    case 'issue_quest': {
      const n = requireAliveNpc(c.npcId); if (isErr(n)) return { error: n, clamped };
      if (npcOwnOnly && c.npcId !== ctx.actor.id) return { error: fail(c.tool, '다른 NPC 명의로 의뢰를 낼 수 없음'), clamped };
      if (c.rewardGold > n.gold) return { error: fail(c.tool, `보상 골드가 의뢰인 보유액을 초과(${c.rewardGold} > ${Math.floor(n.gold)})`), clamped };
      if (c.rewardItemId && (n.shop.find((s) => s.itemId === c.rewardItemId)?.stock ?? 0) < 1) return { error: fail(c.tool, '의뢰인이 갖고 있지 않은 보상 아이템'), clamped };
      if (c.playerId && !world.players.has(c.playerId)) return { error: fail(c.tool, '대상 플레이어 없음'), clamped };
      const t = textGuard(c.title), d = textGuard(c.description);
      if (!t || !d) return { error: fail(c.tool, '프롬프트 인젝션 의심 텍스트'), clamped };
      c.title = t; c.description = d;
      let open = 0; for (const q of world.quests.values()) if (q.giverNpcId === c.npcId && q.dynamic && q.status !== 'completed') open++;
      if (open >= 3) return { error: fail(c.tool, '이미 내건 동적 의뢰가 너무 많음'), clamped };
      break;
    }
    case 'change_disposition': {
      const n = requireAliveNpc(c.npcId); if (isErr(n)) return { error: n, clamped };
      const p = requirePlayer(c.playerId); if (isErr(p)) return { error: p, clamped };
      if (npcOwnOnly && c.npcId !== ctx.actor.id) return { error: fail(c.tool, '다른 NPC의 마음을 바꿀 권한 없음'), clamped };
      const t = clamp(c.trustDelta, -lim.disposition, lim.disposition), f = clamp(c.fearDelta, -lim.disposition, lim.disposition);
      if (t !== c.trustDelta || f !== c.fearDelta) clamped = true;
      c.trustDelta = t; c.fearDelta = f;
      break;
    }
    case 'spread_rumor': {
      const src = holder(world, c.sourceId);
      if (!src) return { error: fail(c.tool, '소문의 출처를 찾을 수 없음'), clamped };
      if (!holderAlive(world, src)) return { error: fail(c.tool, '죽은 자는 소문을 퍼뜨릴 수 없음'), clamped };
      const t = textGuard(c.text); if (!t) return { error: fail(c.tool, '프롬프트 인젝션 의심 텍스트'), clamped };
      c.text = t;
      if (c.influenceDelta !== undefined) { const v = clamp(c.influenceDelta, -10, 10); if (v !== c.influenceDelta) clamped = true; c.influenceDelta = v; }
      break;
    }
    case 'modify_stat': {
      const p = requirePlayer(c.playerId); if (isErr(p)) return { error: p, clamped };
      if (npcOwnOnly) return { error: fail(c.tool, 'NPC는 플레이어의 스탯을 직접 바꿀 수 없음'), clamped };
      const v = clamp(Math.round(c.delta), -lim.stat, lim.stat); if (v !== c.delta) clamped = true; c.delta = v;
      break;
    }
    case 'apply_damage': {
      const pos = world.findEntityPos(c.targetId);
      if (!pos) return { error: fail(c.tool, '피해 대상을 찾을 수 없음'), clamped };
      if (!pos.alive) return { error: fail(c.tool, '이미 사망한 대상'), clamped };
      if (c.sourceId) {
        const s = world.findEntityPos(c.sourceId);
        if (!s) return { error: fail(c.tool, '피해 주체를 찾을 수 없음'), clamped };
        if (!s.alive) return { error: fail(c.tool, '사망한 엔티티는 공격할 수 없음'), clamped };
        if (Math.hypot(s.x - pos.x, s.z - pos.z) > lim.range) return { error: fail(c.tool, `공격 반경 초과(> ${lim.range}m)`), clamped };
      }
      if (npcOwnOnly && c.sourceId !== ctx.actor.id) return { error: fail(c.tool, 'NPC는 자신의 손으로만 공격할 수 있음'), clamped };
      if (c.amount > 600) { c.amount = 600; clamped = true; }
      break;
    }
    case 'set_bounty': {
      const p = requirePlayer(c.playerId); if (isErr(p)) return { error: p, clamped };
      if (ctx.source === 'dialogue' || ctx.source === 'reflect') {
        const n = world.npcs.get(ctx.actor.id);
        if (!n?.guard && n?.factionId !== 'faction_wardens' && !(c.amount === 0 && n?.factionId === 'faction_mistveil')) return { error: fail(c.tool, '현상금을 다룰 권한 없음'), clamped };
      }
      if (c.amount > 1000) { c.amount = 1000; clamped = true; }
      if (c.jailSeconds !== undefined && c.jailSeconds > 180) { c.jailSeconds = 180; clamped = true; }
      break;
    }
    case 'mutate_zone': {
      if (npcOwnOnly && ctx.source === 'dialogue') return { error: fail(c.tool, '대화만으로 구역을 바꿀 수 없음'), clamped };
      for (const k of ['securityDelta', 'prosperityDelta'] as const) {
        if (c[k] !== undefined) { const v = clamp(c[k]!, -lim.zoneStat, lim.zoneStat); if (v !== c[k]) clamped = true; c[k] = v; }
      }
      if (c.controllingFactionId && c.controllingFactionId !== 'neutral') {
        const f = world.factions.get(c.controllingFactionId)!;
        if (f.influence < 35) return { error: fail(c.tool, `${f.name}의 영향력이 구역을 장악하기에 부족(${Math.round(f.influence)} < 35)`), clamped };
      }
      if (c.flagKey && detectInjection(c.flagKey)) return { error: fail(c.tool, '잘못된 플래그'), clamped };
      break;
    }
    case 'mutate_faction': {
      const v = clamp(c.influenceDelta, -lim.zoneStat, lim.zoneStat); if (v !== c.influenceDelta) clamped = true; c.influenceDelta = v;
      if (c.treasuryDelta !== undefined) {
        const t = clamp(c.treasuryDelta, -2000, 2000); if (t !== c.treasuryDelta) clamped = true; c.treasuryDelta = t;
        if (t < 0 && world.factions.get(c.factionId)!.treasury + t < 0) return { error: fail(c.tool, '세력 금고 잔액 부족'), clamped };
      }
      break;
    }
    case 'spawn_monument': {
      const p = requirePlayer(c.playerId); if (isErr(p)) return { error: p, clamped };
      if (p.hp <= 0) return { error: fail(c.tool, '사망한 엔티티는 행동할 수 없음'), clamped };
      if (isJailed(world, p)) return { error: fail(c.tool, '감옥 안에는 기념물을 세울 수 없음'), clamped };
      if (!(MONUMENT_MATERIALS as readonly string[]).includes(c.materialItemId)) return { error: fail(c.tool, '기념물 재료가 아님'), clamped };
      if ((p.inventory[c.materialItemId] ?? 0) < 2) return { error: fail(c.tool, `재료 부족(${itemName(c.materialItemId)} 2개 필요)`), clamped };
      const t = textGuard(c.title); if (!t) return { error: fail(c.tool, '프롬프트 인젝션 의심 텍스트'), clamped };
      c.title = t.slice(0, 40);
      const spot = monumentSpot(world, p); if (!spot) return { error: fail(c.tool, '세울 자리가 없음(건물·다른 기념물과 너무 가깝다)'), clamped };
      if (world.monuments.filter((m) => m.ownerId === p.id).length >= 6) return { error: fail(c.tool, '한 사람이 세울 수 있는 기념물은 6개까지'), clamped };
      break;
    }
    case 'alert_guards': {
      const p = requirePlayer(c.targetPlayerId); if (isErr(p)) return { error: p, clamped };
      if (isJailed(world, p)) return { error: fail(c.tool, '이미 수감 중'), clamped };
      break;
    }
    case 'propose_world_action': {
      const pr = holder(world, c.proposerId); if (!pr) return { error: fail(c.tool, '제안자를 찾을 수 없음'), clamped };
      if (!holderAlive(world, pr)) return { error: fail(c.tool, '사망한 엔티티는 제안할 수 없음'), clamped };
      const pos = world.findEntityPos(c.proposerId);
      if (c.kind === 'eclipse_ritual') {
        if (!pos || Math.hypot(pos.x - TEMPLE_CENTER.x, pos.z - TEMPLE_CENTER.z) > 14) return { error: fail(c.tool, '성식 의식은 유적 제단에서만 가능'), clamped };
        if (world.clock().astralPhase === 'eclipse') return { error: fail(c.tool, '이미 성식이 진행 중'), clamped };
      } else if (c.kind === 'faction_takeover') {
        if (!c.zoneId || !c.factionId) return { error: fail(c.tool, '구역·세력 지정 필요'), clamped };
        if (world.factions.get(c.factionId)!.influence < 40) return { error: fail(c.tool, '세력 영향력 부족(40 필요)'), clamped };
      } else if (c.kind === 'release_prisoner') {
        if (pr.kind !== 'player' || !isJailed(world, pr.p)) return { error: fail(c.tool, '수감 중인 플레이어만 해당'), clamped };
      } else if (c.kind === 'festival') {
        if (pr.kind === 'player' && pr.p.gold < 100) return { error: fail(c.tool, '축제 비용 100CR 부족'), clamped };
        if (!c.zoneId) c.zoneId = pos?.zoneId;
      } else if (c.kind === 'curfew') {
        if (!(pr.kind === 'npc' && (pr.n.guard || pr.n.factionId === 'faction_wardens')) && ctx.actor.kind !== 'system') return { error: fail(c.tool, '통금령은 수호령만 선포할 수 있음'), clamped };
      }
      const t = textGuard(c.description); if (!t) return { error: fail(c.tool, '프롬프트 인젝션 의심 텍스트'), clamped };
      c.description = t;
      break;
    }
  }
  return { call: c, clamped };
}

function monumentSpot(world: World, p: PlayerEntity): { x: number; z: number } | null {
  for (const d of [2.6, 3.4, 4.2]) for (const off of [0, 0.6, -0.6, 1.2, -1.2]) {
    const a = p.rotY + off; const x = p.x + Math.sin(a) * d, z = p.z + Math.cos(a) * d;
    if (!isWalkable(x, z) || pointInsideCollider(x, z, 1.2)) continue;
    if (world.monuments.some((m) => Math.hypot(m.x - x, m.z - z) < 3.2)) continue;
    return { x, z };
  }
  return null;
}

/** 적용 단계: 검증을 통과한 호출만 월드에 커밋한다 */
function apply(world: World, c: ToolCall, ctx: HarnessCtx): string {
  switch (c.tool) {
    case 'move_to': {
      const n = world.npcs.get(c.entityId)!;
      const target = c.x !== undefined && c.z !== undefined ? { x: c.x, z: c.z } : c.zoneId ? { x: ZONE_BY_ID[c.zoneId].x, z: ZONE_BY_ID[c.zoneId].z + 6 } : n.home;
      n.state.moveToX = target.x; n.state.moveToZ = target.z; n.nextL0At = 0;
      return `${n.name}이(가) 자리를 옮긴다`;
    }
    case 'transfer_gold': {
      const from = holder(world, c.fromId)!, to = holder(world, c.toId)!;
      addHolderGold(world, from, -c.amount); addHolderGold(world, to, c.amount);
      for (const h of [from, to]) if (h.kind === 'player') { h.p.selfDirty = true; world.addFx({ kind: 'coin', x: h.p.x, y: h.p.y + 1.5, z: h.p.z, targetId: h.p.id }); }
      return `${holderName(world, from)} → ${holderName(world, to)}: ${c.amount}CR`;
    }
    case 'transfer_item': {
      const from = holder(world, c.fromId)!, to = holder(world, c.toId)!;
      addHolderItems(world, from, c.itemId, -c.qty); addHolderItems(world, to, c.itemId, c.qty);
      return `${holderName(world, from)} → ${holderName(world, to)}: ${itemName(c.itemId)} ×${c.qty}`;
    }
    case 'adjust_price': {
      const n = world.npcs.get(c.npcId)!;
      for (const s of n.shop) if (!c.itemId || s.itemId === c.itemId) s.mult = clamp(c.multiplier, HARNESS_LIMITS.priceMin, HARNESS_LIMITS.priceMax);
      n.dirty = true;
      return `${n.name}의 ${c.itemId ? itemName(c.itemId) : '전 품목'} 가격 ×${c.multiplier.toFixed(2)}`;
    }
    case 'issue_quest': {
      const n = world.npcs.get(c.npcId)!;
      const id = world.uid('q');
      const q: QuestState = {
        id, templateId: id, giverNpcId: n.id, giverName: n.name, title: c.title, description: c.description,
        objective: { type: c.objective.type, target: c.objective.target, targetName: c.objective.targetName ?? c.title, count: c.objective.count },
        progress: 0, rewardGold: c.rewardGold, rewardItemId: c.rewardItemId, rewardTrust: 12, status: 'open', playerId: c.playerId, dynamic: true, createdAt: world.now(),
      };
      world.quests.set(id, q); world.dirtyQuests.add(id); invalidateQuestCache(world);
      if (c.playerId) { const p = world.players.get(c.playerId); if (p) p.selfDirty = true; }
      return `${n.name}이(가) 의뢰 「${c.title}」을(를) 내걸었다`;
    }
    case 'change_disposition': {
      const n = world.npcs.get(c.npcId)!;
      const r = world.changeRel(c.npcId, c.playerId, c.trustDelta, c.fearDelta);
      n.emotion = c.fearDelta > 8 ? 'afraid' : c.trustDelta > 5 ? 'pleased' : c.trustDelta < -5 ? 'angry' : n.emotion;
      const parts = [c.trustDelta ? `신뢰 ${c.trustDelta > 0 ? '+' : ''}${Math.round(c.trustDelta)}` : '', c.fearDelta ? `공포 ${c.fearDelta > 0 ? '+' : ''}${Math.round(c.fearDelta)}` : ''].filter(Boolean).join(', ');
      return `${n.name}: ${parts || '변화 없음'} (신뢰 ${Math.round(r.trust)})`;
    }
    case 'spread_rumor': {
      const src = holder(world, c.sourceId)!;
      world.addRumor(c.text, holderName(world, src), c.zoneId ?? ctx.zoneId, c.truthful);
      if (c.targetFactionId && c.influenceDelta) {
        const f = world.factions.get(c.targetFactionId)!; f.influence = clamp(f.influence + c.influenceDelta, 0, 100); world.factionChanged();
      }
      return `소문이 퍼진다: "${c.text.slice(0, 40)}${c.text.length > 40 ? '…' : ''}"`;
    }
    case 'modify_stat': {
      const p = world.players.get(c.playerId)!;
      world.setStat(p, c.stat, p.stats[c.stat] + c.delta);
      return `${p.name}의 ${STAT_LABELS[c.stat]} ${c.delta >= 0 ? '+' : ''}${c.delta}`;
    }
    case 'apply_damage': {
      const p = world.players.get(c.targetId);
      if (p) { damagePlayer(world, p, c.amount, c.sourceId ?? 'world', { ignoreDodge: true }); return `${p.name}이(가) ${Math.round(c.amount)}의 피해를 입었다`; }
      const n = world.npcs.get(c.targetId);
      if (n) {
        n.hp = Math.max(0, n.hp - c.amount); n.dirty = true; n.emotion = 'afraid';
        world.addFx({ kind: 'blood', x: n.x, y: n.y + 1.2, z: n.z, targetId: n.id, text: String(Math.round(c.amount)) });
        if (n.hp <= 0) { killNpc(world, n, c.sourceId); return `${n.name}이(가) 쓰러졌다`; }
        return `${n.name}이(가) ${Math.round(c.amount)}의 피해를 입었다`;
      }
      const m = world.monsters.get(c.targetId);
      if (m) { damageMonster(world, m, c.amount, c.sourceId ? world.players.get(c.sourceId) : undefined); return `몬스터에게 ${Math.round(c.amount)}의 피해`; }
      return '피해 없음';
    }
    case 'set_bounty': {
      const p = world.players.get(c.playerId)!;
      if (c.amount === 0) { clearBounty(world, p); if (!c.jailSeconds) return `${p.name}의 현상금 말소`; }
      else addBounty(world, p, c.amount, '범죄');
      if (c.jailSeconds && c.jailSeconds > 0) { jail(world, p, c.jailSeconds, '중범죄'); return `${p.name}: 현상금 ${p.bounty}CR · ${Math.round(c.jailSeconds)}초 투옥`; }
      return `${p.name}의 현상금 ${p.bounty}CR`;
    }
    case 'mutate_zone': {
      const z = world.zones.get(c.zoneId)!; const parts: string[] = [];
      if (c.securityDelta) { z.security = clamp(z.security + c.securityDelta, 0, 100); parts.push(`치안 ${c.securityDelta > 0 ? '+' : ''}${c.securityDelta}`); }
      if (c.prosperityDelta) { z.prosperity = clamp(z.prosperity + c.prosperityDelta, 0, 100); parts.push(`번영 ${c.prosperityDelta > 0 ? '+' : ''}${c.prosperityDelta}`); }
      if (c.flagKey) {
        if (c.flagValue === false || c.flagValue === undefined) delete z.flags[c.flagKey]; else z.flags[c.flagKey] = c.flagValue;
        if (c.flagKey === 'burned' && c.flagValue === true) z.flags.burnedAt = world.now();
        parts.push(`${c.flagKey}=${String(c.flagValue)}`);
      }
      if (c.controllingFactionId) { z.controllingFactionId = c.controllingFactionId; parts.push(`지배 세력 → ${c.controllingFactionId === 'neutral' ? '무주공산' : FACTION_BY_ID[c.controllingFactionId].name}`); }
      world.zoneChanged(c.zoneId);
      return `${z.name}: ${parts.join(', ') || '변화 없음'}`;
    }
    case 'mutate_faction': {
      const f = world.factions.get(c.factionId)!;
      f.influence = clamp(f.influence + c.influenceDelta, 0, 100);
      if (c.treasuryDelta) f.treasury = Math.max(0, f.treasury + c.treasuryDelta);
      world.factionChanged();
      return `${f.name}: 영향력 ${c.influenceDelta >= 0 ? '+' : ''}${c.influenceDelta}`;
    }
    case 'spawn_monument': {
      const p = world.players.get(c.playerId)!;
      const spot = monumentSpot(world, p)!;
      world.takeItem(p, c.materialItemId, 2);
      const grade = MONUMENT_MATERIALS.indexOf(c.materialItemId as (typeof MONUMENT_MATERIALS)[number]) + 1;
      const quality = Math.round(c.quality ?? 50);
      const m: MonumentState = {
        id: world.uid('mon'), ownerId: p.id, ownerName: p.name, title: c.title, motif: c.motif, materialItemId: c.materialItemId, grade, quality,
        masterpiece: quality >= 85, zoneId: zoneAt(spot.x, spot.z), x: spot.x, y: getTerrainHeight(spot.x, spot.z), z: spot.z, rotY: p.rotY + Math.PI, createdAt: world.now(),
      };
      world.monuments.push(m); world.store.insertMonument(m);
      world.mutation({ newMonument: m });
      world.addFx({ kind: 'aura', x: m.x, y: m.y, z: m.z, color: '#9fd0ff' });
      return `기념물 「${m.title}」이(가) ${world.zoneName(m.zoneId)}에 영구히 세워졌다`;
    }
    case 'alert_guards': {
      const p = world.players.get(c.targetPlayerId)!;
      const r = guardsRespond(world, p, c.reason);
      return r.arrested ? `경비대가 ${p.name}을(를) 체포했다` : `경비 호각이 울린다 — ${p.name} 수배`;
    }
    case 'propose_world_action': {
      if (c.kind === 'eclipse_ritual') {
        const z = world.zones.get('sunken_ruins')!;
        z.flags.eclipseUntil = world.now() + ECLIPSE_DURATION_MS; world.zoneChanged('sunken_ruins');
        const f = world.factions.get('faction_watchers')!; f.influence = clamp(f.influence + 8, 0, 100); world.factionChanged();
        world.mutation({ clock: world.clock() });
        world.addFx({ kind: 'awakening', x: TEMPLE_CENTER.x, y: getTerrainHeight(TEMPLE_CENTER.x, TEMPLE_CENTER.z), z: TEMPLE_CENTER.z, color: '#ff3355' });
        return '성식(蝕)이 시작된다 — 하늘이 붉게 물든다';
      }
      if (c.kind === 'faction_takeover') {
        const z = world.zones.get(c.zoneId!)!; z.controllingFactionId = c.factionId!; world.zoneChanged(c.zoneId!);
        return `${z.name}의 깃발이 ${FACTION_BY_ID[c.factionId!].name}의 색으로 바뀐다`;
      }
      if (c.kind === 'release_prisoner') { release(world, world.players.get(c.proposerId)!, 'escaped'); return '철창이 열렸다'; }
      if (c.kind === 'festival') {
        const p = world.players.get(c.proposerId); if (p) world.addGold(p, -100);
        const z = world.zones.get(c.zoneId ?? ctx.zoneId)!; z.prosperity = clamp(z.prosperity + 8, 0, 100); z.flags.festivalUntil = world.now() + 180_000; world.zoneChanged(z.id);
        return `${z.name}에 축제가 열린다`;
      }
      if (c.kind === 'curfew') {
        const z = world.zones.get(c.zoneId ?? ctx.zoneId)!; z.security = clamp(z.security + 10, 0, 100); z.prosperity = clamp(z.prosperity - 4, 0, 100); world.zoneChanged(z.id);
        return `${z.name}에 통금령이 선포되었다`;
      }
      return '세계가 제안을 묵살했다';
    }
  }
}

/**
 * 툴콜 묶음을 하네스에 통과시킨다.
 * atomic=true면 전부 검증을 통과해야만 커밋된다(거래처럼 주고받기가 한 쌍인 경우).
 */
export function executeToolCalls(world: World, rawCalls: unknown[], ctx: HarnessCtx, opts: { atomic?: boolean } = {}): ToolResult[] {
  const results: ToolResult[] = [];
  const calls = Array.isArray(rawCalls) ? rawCalls.slice(0, 8) : [];
  if (opts.atomic) {
    const validated = calls.map((raw) => validate(world, raw, ctx));
    const bad = validated.find((v) => v.error);
    if (bad) return validated.map((v) => v.error ?? fail(String(v.call?.tool), '묶음 거래의 다른 항목이 거부되어 취소됨'));
    for (const v of validated) results.push({ tool: v.call!.tool, ok: true, effect: apply(world, v.call!, ctx), call: v.call, clamped: v.clamped });
    return results;
  }
  for (const raw of calls) {
    const v = validate(world, raw, ctx); // 앞선 호출의 결과가 반영된 상태에서 순차 검증
    if (v.error) { results.push(v.error); continue; }
    try { results.push({ tool: v.call!.tool, ok: true, effect: apply(world, v.call!, ctx), call: v.call, clamped: v.clamped }); }
    catch (err) { results.push(fail(v.call!.tool, `적용 실패: ${(err as Error).message}`)); }
  }
  return results;
}

/** [원칙 5] 유저 입력 격리. injected=true면 호출 측은 LLM에 보내지 않고 즉시 무효화한다 */
export function guardUserInput(raw: string): { xml: string; clean: string; injected: boolean; nullifiedNarrative: string } {
  return { ...wrapUserAction(raw), nullifiedNarrative: INJECTION_NARRATIVE };
}
