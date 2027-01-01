// 공예·단조·연금·채집. 기념물 설치는 spawn_monument 툴콜로 하네스를 통과해 영구 반영된다.
import {
  GATHER_NODES, INTERACT_RANGE, ITEMS, MONUMENT_MATERIALS, MONUMENT_MOTIFS, STATIONS, clamp, itemName, sanitizeUserText, detectInjection,
  type MonumentMotif, type AstralPhase,
} from '@aethel/shared';
import { checkAwakening } from './classEngine';
import { executeToolCalls } from './harness';
import { isJailed } from './law';
import { progressQuest } from './quests';
import type { PlayerEntity } from './types';
import type { World } from './world';

const PHASE_BONUS: Record<AstralPhase, number> = { new: 0, ascendant: 8, astral_full: 20, waning: 3, eclipse: 15 };

export function craftQuality(world: World, p: PlayerEntity, roll: number): { quality: number; masterpiece: boolean; nightFull: boolean } {
  const clock = world.clock();
  const night = clock.segment === 'night' || clock.segment === 'dusk';
  const nightFull = clock.astralPhase === 'astral_full' && night;
  const nearBench = STATIONS.some((s) => s.type === 'workbench' && Math.hypot(s.x - p.x, s.z - p.z) < 8);
  let q = world.effStat(p, 'art') * 3 + roll * 0.4 + PHASE_BONUS[clock.astralPhase] + (nightFull ? 10 : 0) + (nearBench ? 8 : 0);
  if (p.classId === 'astral_engraver') q += 25;
  if (p.flags.elaraSecret) q += 6;
  const quality = clamp(Math.round(q), 1, 100);
  return { quality, masterpiece: quality >= 85 || (nightFull && quality >= 72), nightFull };
}

export interface CraftResult { ok: boolean; message: string; quality?: number; masterpiece?: boolean }

export function craftMonument(world: World, p: PlayerEntity, req: { motif: string; materialItemId: string; title: string; placeInWorld: boolean }): CraftResult {
  if (p.hp <= 0) return { ok: false, message: '쓰러진 상태다.' };
  if (isJailed(world, p)) return { ok: false, message: '철창 안에는 깎을 것이 없다.' };
  const motif = MONUMENT_MOTIFS.find((m) => m.id === req.motif);
  if (!motif) return { ok: false, message: '알 수 없는 모티프다.' };
  if (!(MONUMENT_MATERIALS as readonly string[]).includes(req.materialItemId)) return { ok: false, message: '조각할 수 없는 재료다.' };
  if (world.count(p, 'tool_chisel') < 1) return { ok: false, message: '각인 정이 필요하다. (브람·엘라라에게서 살 수 있다)' };
  if ((p.cooldowns.craft ?? 0) > world.now()) return { ok: false, message: '아직 손이 떨린다. 잠시 숨을 고르자.' };
  const need = req.placeInWorld ? 2 : 1;
  if (world.count(p, req.materialItemId) < need) return { ok: false, message: `${itemName(req.materialItemId)}이(가) ${need}개 필요하다.` };
  let title = sanitizeUserText(req.title || motif.name, 40);
  if (!title || detectInjection(req.title ?? '')) title = motif.name;
  const roll = world.roll();
  const { quality, masterpiece, nightFull } = craftQuality(world, p, roll);
  p.cooldowns.craft = world.now() + 2500;
  p.anim = 'craft'; p.animUntil = world.now() + 1800;
  world.addFx({ kind: 'craft', x: p.x, y: p.y + 1, z: p.z, sourceId: p.id });

  if (req.placeInWorld) {
    const res = executeToolCalls(world, [{ tool: 'spawn_monument', playerId: p.id, motif: motif.id as MonumentMotif, materialItemId: req.materialItemId, title, quality }], { actor: { kind: 'player', id: p.id }, zoneId: p.zoneId, source: 'craft' });
    if (!res[0].ok) return { ok: false, message: res[0].reason ?? '세울 수 없다.' };
    world.chronicleEvent('monument', p.name, `${p.name}이(가) ${world.zoneName(p.zoneId)}에 ${itemName(req.materialItemId)}(으)로 깎은 ${motif.name} 「${title}」을(를) 세웠다.${masterpiece ? ' 보는 이마다 걸작이라 수군댄다.' : ''}`, p.zoneId, masterpiece ? 3 : 2);
    world.gainStat(p, 'fame', masterpiece ? 6 : 2);
  } else {
    world.takeItem(p, req.materialItemId, 1);
    world.giveItem(p, masterpiece ? 'masterwork_carving' : 'carving', 1);
  }
  afterCraft(world, p, motif.id, quality, masterpiece, nightFull);
  const msg = `${motif.name} 「${title}」 완성 — 품질 ${quality}${masterpiece ? ' ★걸작' : ''}${nightFull ? ' (만월의 밤이 정 끝에 깃들었다)' : ''}`;
  world.system(p.id, msg);
  return { ok: true, message: msg, quality, masterpiece };
}

export function afterCraft(world: World, p: PlayerEntity, motif: string, quality: number, masterpiece: boolean, nightFull: boolean): void {
  world.ledger(p, 'crafts'); if (nightFull) world.ledger(p, 'nightFullCrafts'); if (masterpiece) world.ledger(p, 'masterpieces');
  world.prof(p, 'craft', 2); world.gainStat(p, 'art', 6); world.gainXp(p, 12 + Math.round(quality / 8));
  world.tag(p, 'craft', 6); world.tag(p, `carve_${motif}`, 4); if (nightFull) world.tag(p, 'moonlit_craft', 8);
  const elara = world.npcs.get('npc_elara');
  if (elara?.alive) world.changeRel('npc_elara', p.id, masterpiece ? 12 : nightFull ? 8 : 3, 0);
  progressQuest(world, p, 'craft', 'any', 1);
  checkAwakening(world, p);
}

function forge(world: World, p: PlayerEntity): string {
  if (world.count(p, 'ore_iron') < 2) return '모루 앞에 섰지만 철광석이 2개 필요하다. (숲의 광맥에서 캘 수 있다)';
  world.takeItem(p, 'ore_iron', 2);
  const roll = world.roll() + world.effStat(p, 'str') * 2 + (p.classId === 'crucible_forgemaster' ? 30 : 0);
  p.anim = 'craft'; p.animUntil = world.now() + 1600;
  world.addFx({ kind: 'spark', x: p.x + Math.sin(p.rotY), y: p.y + 1.1, z: p.z + Math.cos(p.rotY), sourceId: p.id, text: 'anvil' });
  world.ledger(p, 'forges'); world.prof(p, 'craft', 2); world.gainStat(p, 'str', 5); world.gainXp(p, 14); world.tag(p, 'forge', 7);
  world.changeRel('npc_bram', p.id, 3, 0);
  let out: string;
  if (roll >= 105 && world.count(p, 'weapon_iron_sword') === 0) { world.giveItem(p, 'weapon_iron_sword', 1); out = '쇳물이 제 모양을 찾았다 — 변경 철검 한 자루를 벼려 냈다!'; }
  else if (roll >= 45) { world.giveItem(p, 'ingot_bronze', 1); out = '망치질 끝에 청동 주괴 하나를 얻었다.'; }
  else out = '쇠가 갈라졌다. 재료만 날렸지만 팔뚝은 기억한다.';
  checkAwakening(world, p);
  return out;
}

function brew(world: World, p: PlayerEntity): string {
  const forbidden = world.count(p, 'catalyst_forbidden') > 0 && world.count(p, 'herb_moonleaf') >= 1;
  if (!forbidden && world.count(p, 'herb_moonleaf') < 2) return '증류대 앞에 섰지만 달잎 약초가 2개 필요하다.';
  p.anim = 'craft'; p.animUntil = world.now() + 1600;
  world.addFx({ kind: 'craft', x: p.x, y: p.y + 1, z: p.z, sourceId: p.id, color: forbidden ? '#b455d6' : '#7dffa8', text: 'brew' });
  world.prof(p, 'craft', 2); world.gainStat(p, 'int', 5); world.gainXp(p, 14);
  world.changeRel('npc_vesper', p.id, forbidden ? 6 : 3, 0);
  let out: string;
  if (forbidden) {
    world.takeItem(p, 'catalyst_forbidden', 1); world.takeItem(p, 'herb_moonleaf', 1); world.giveItem(p, 'elixir_ashen', 1);
    world.ledger(p, 'forbiddenBrews'); world.gainStat(p, 'infamy', 2); world.tag(p, 'forbidden_brew', 10);
    out = '플라스크 안에서 보랏빛 연기가 운다. 잿빛 영약 완성 — 금지된 것의 맛이 난다.';
  } else {
    world.takeItem(p, 'herb_moonleaf', 2); world.giveItem(p, 'potion_minor', p.classId === 'ashen_alchemist' ? 2 : 1);
    world.ledger(p, 'alchemy'); world.tag(p, 'alchemy', 6);
    out = '달잎이 맑게 우러났다. 하급 회복약을 얻었다.';
  }
  checkAwakening(world, p);
  return out;
}

function gather(world: World, p: PlayerEntity, nodeId: string): string {
  const node = GATHER_NODES.find((n) => n.id === nodeId)!;
  const now = world.now();
  if ((p.lastGatherAt[nodeId] ?? 0) + 18_000 > now) return '이 자리는 방금 거두었다. 잠시 뒤에 다시 오자.';
  p.lastGatherAt[nodeId] = now;
  const qty = p.classId === 'hollow_stalker' ? 2 : 1 + (world.rand() < world.effStat(p, 'luk') / 100 ? 1 : 0);
  world.giveItem(p, node.itemId, qty);
  p.anim = 'craft'; p.animUntil = now + 1100;
  world.addFx({ kind: 'gather', x: node.x, y: p.y + 0.6, z: node.z, sourceId: p.id, text: `${itemName(node.itemId)} +${qty}` });
  world.ledger(p, 'gathers'); world.prof(p, 'gather', 2); world.gainStat(p, 'wis', 3); world.gainXp(p, 6);
  if (p.ledger.gathers % 3 === 1) world.tag(p, `gather_${node.kind}`, 5);
  if (world.npcs.get('npc_orla')?.alive && Math.hypot(node.x + 110, node.z + 125) < 75) world.changeRel('npc_orla', p.id, 2, 0);
  progressQuest(world, p, 'gather', node.itemId, qty);
  if (p.ledger.gathers % 5 === 0) checkAwakening(world, p);
  return `${itemName(node.itemId)} ×${qty}을(를) 얻었다.`;
}

/** 5번 슬롯(도구): 가장 가까운 채집 노드·작업 설비와 상호작용 */
export function useTool(world: World, p: PlayerEntity, targetId?: string): void {
  const now = world.now();
  if ((p.cooldowns.tool ?? 0) > now || p.hp <= 0 || isJailed(world, p)) return;
  p.cooldowns.tool = now + 1200;
  let best: { kind: 'node' | 'station'; id: string; d: number } | null = null;
  for (const n of GATHER_NODES) { const d = Math.hypot(n.x - p.x, n.z - p.z); if (d <= INTERACT_RANGE && (!best || d < best.d || n.id === targetId)) best = { kind: 'node', id: n.id, d: n.id === targetId ? -1 : d }; }
  for (const s of STATIONS) { const d = Math.hypot(s.x - p.x, s.z - p.z); if (d <= INTERACT_RANGE + 1 && (!best || d < best.d)) best = { kind: 'station', id: s.id, d }; }
  if (!best) { world.system(p.id, '주변에 도구를 쓸 만한 것이 없다. (채집 노드·모루·작업대·증류대 근처에서 사용)'); return; }
  if (best.kind === 'node') { world.system(p.id, gather(world, p, best.id)); return; }
  const station = STATIONS.find((s) => s.id === best!.id)!;
  if (station.type === 'anvil') world.system(p.id, forge(world, p));
  else if (station.type === 'alchemy') world.system(p.id, brew(world, p));
  else if (station.type === 'workbench') {
    const mat = MONUMENT_MATERIALS.find((m) => world.count(p, m) > 0);
    if (!mat) { world.system(p.id, '작업대에 올릴 재료가 없다. (자작나무 고목·화강암 등)'); return; }
    p.cooldowns.craft = 0;
    craftMonument(world, p, { motif: 'statue', materialItemId: mat, title: `${ITEMS[mat].name} 습작`, placeInWorld: false });
  } else if (station.type === 'altar') world.system(p.id, '제단의 룬이 맥동한다. 자유 행동(/act)으로 "제단에서 성식 의식을 올린다"처럼 시도해 볼 수 있다.');
  else if (station.type === 'notice') {
    const bounties = [...world.players.values()].filter((o) => o.bounty > 0).sort((a, b) => b.bounty - a.bounty).slice(0, 3).map((o) => `${o.name} ${o.bounty}CR`).join(' / ');
    world.system(p.id, `[광장 공고판] 현상범: ${bounties || '없음'} · 약탈자 표식 매입(알드릭) · 성식 수호자 토벌대 모집(다리우스)`);
  }
}
