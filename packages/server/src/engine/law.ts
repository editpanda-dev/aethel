// 치안: 현상금 · 체포 · 지하 감옥 · 탈옥 · 현상금 세탁
import { JAIL_CELL, SEWER_EXIT, SPAWN_POINT, clamp } from '@aethel/shared';
import type { PlayerEntity } from './types';
import type { World } from './world';

export function isJailed(world: World, p: PlayerEntity): boolean { return p.jailedUntil > world.now(); }

export function addBounty(world: World, p: PlayerEntity, amount: number, reason: string): void {
  if (amount <= 0) return;
  p.bounty = clamp(Math.round(p.bounty + amount), 0, 5000); p.dirty = true; p.selfDirty = true;
  world.gainStat(p, 'infamy', Math.max(1, Math.round(amount / 40)));
  world.system(p.id, `현상금 ${amount}CR이 걸렸다. (${reason}) — 총 ${p.bounty}CR`);
}
export function clearBounty(world: World, p: PlayerEntity): void { p.bounty = 0; p.dirty = true; p.selfDirty = true; }

export function jail(world: World, p: PlayerEntity, seconds: number, reason: string): void {
  const sec = clamp(Math.round(seconds), 10, 180);
  const cell = { x: JAIL_CELL.x + (world.rand() - 0.5) * 3, z: JAIL_CELL.z + (world.rand() - 0.5) * 2.4 };
  world.teleport(p, cell.x, cell.z);
  p.jailedUntil = world.now() + sec * 1000; p.anim = 'jailed'; p.animUntil = 0; p.selfDirty = true; p.dirty = true;
  if (p.hp <= 0) { p.hp = Math.round(p.maxHp * 0.3); p.deadUntil = 0; }
  world.ledger(p, 'jailed');
  world.addFx({ kind: 'whistle', x: p.x, y: p.y + 1, z: p.z, targetId: p.id });
  world.system(p.id, `철창이 닫혔다. ${sec}초 동안 지하 감옥에 갇힌다. (${reason}) — 자유 행동으로 탈옥을 시도할 수 있다.`);
  world.chat('zone', '경비대', `${p.name}이(가) 체포되어 지하 감옥에 수감되었다. 죄목: ${reason}`, { zoneId: 'astrolabe_plaza' });
  world.store.savePlayer(p, world.now()); p.dirty = false;
}

export function release(world: World, p: PlayerEntity, how: 'served' | 'escaped' | 'pardoned'): void {
  p.jailedUntil = 0; p.anim = 'idle'; p.selfDirty = true; p.dirty = true;
  if (how === 'escaped') {
    world.teleport(p, SEWER_EXIT.x, SEWER_EXIT.z);
    world.ledger(p, 'jailbreaks'); world.tag(p, 'jailbreak', 12);
    p.bounty = clamp(p.bounty + 80, 0, 5000);
    world.system(p.id, '하수도의 악취 속에서 뒷골목으로 기어 나왔다. 자유다 — 하지만 현상금이 80CR 올랐다.');
    world.chronicleEvent('jailbreak', p.name, `${p.name}이(가) 지하 감옥을 탈출해 안개 낀 뒷골목으로 사라졌다.`, 'astrolabe_plaza', 2);
    const z = world.zones.get('astrolabe_plaza')!; z.security = clamp(z.security - 3, 0, 100); world.zoneChanged('astrolabe_plaza');
  } else {
    world.teleport(p, SPAWN_POINT.x + 6, SPAWN_POINT.z + 14);
    if (how === 'served') { p.bounty = 0; world.system(p.id, '형기를 마쳤다. 현상금이 말소되고 광장으로 풀려났다.'); }
    else world.system(p.id, '석방되었다.');
  }
}

/** 경비 출동: 치안이 높거나 알드릭이 가까우면 즉시 체포, 아니면 현상금만 오르고 추적이 시작된다 */
export function guardsRespond(world: World, p: PlayerEntity, reason: string): { arrested: boolean } {
  const aldric = world.npcs.get('npc_aldric');
  const zone = world.zones.get(p.zoneId)!;
  world.addFx({ kind: 'whistle', x: p.x, y: p.y + 1, z: p.z });
  const near = aldric?.alive && Math.hypot(aldric.x - p.x, aldric.z - p.z) < 45;
  if (aldric?.alive && (near || zone.security >= 60)) {
    world.say(aldric, '거기 서라! 발드헤임의 법으로 체포한다!', 5000); aldric.emotion = 'angry';
    jail(world, p, clamp(40 + p.bounty / 6, 40, 150), reason);
    return { arrested: true };
  }
  addBounty(world, p, 40, reason);
  if (aldric?.alive) aldric.state.huntTarget = p.id;
  return { arrested: false };
}

/** 렌의 현상금 세탁: 현상금의 절반을 내고 전단을 걷는다 */
export function launderCost(p: PlayerEntity, trust: number): number { return Math.ceil(p.bounty * (trust >= 40 ? 0.4 : 0.5)); }
