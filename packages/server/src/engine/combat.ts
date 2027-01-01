// Fast Clock 전투: 근접 공격 · 스킬 · 목인 · 피격 · 사망/부활 (LLM 비용 0)
import {
  ATTACK_ARC_COS, ATTACK_RANGE, DUEL_RING, DUMMIES, ITEMS, SPAWN_POINT, clamp, resolveMovementCollision, getTerrainHeight,
  type SkillDef,
} from '@aethel/shared';
import { checkAwakening } from './classEngine';
import { progressQuest } from './quests';
import type { MonsterEntity, NpcEntity, PlayerEntity } from './types';
import type { World } from './world';
import { isJailed } from './law';

const inDuelRing = (x: number, z: number) => Math.hypot(x - DUEL_RING.x, z - DUEL_RING.z) <= DUEL_RING.radius;

export function attackPower(world: World, p: PlayerEntity): number {
  const weapon = ITEMS[p.weaponItemId]?.attack ?? 0;
  let dmg = 8 + (world.effStat(p, 'str') - 10) * 1.1 + world.effStat(p, 'agi') * 0.15 + weapon + p.level * 0.8;
  if (p.classId === 'nameless_blademaster') dmg *= 1.2;
  if (world.hasBuff(p, 'atk_up')) dmg *= 1.35;
  if (p.classId === 'abyssal_cantor' && world.clock().astralPhase === 'eclipse') dmg *= 1.4;
  return dmg;
}
function rollDamage(world: World, p: PlayerEntity, mult: number): { dmg: number; crit: boolean } {
  const critChance = 0.05 + world.effStat(p, 'luk') * 0.006 + (p.classId === 'nameless_blademaster' ? 0.1 : 0);
  const crit = world.rand() < critChance;
  const dmg = attackPower(world, p) * mult * (0.9 + world.rand() * 0.2) * (crit ? 1.7 : 1);
  return { dmg: Math.max(1, Math.round(dmg)), crit };
}

interface Target { kind: 'dummy' | 'monster' | 'player'; id: string; x: number; z: number; dist: number; ref?: MonsterEntity | PlayerEntity; steel?: boolean }

/** (cx,cz) 기준 반경 내 적 후보. cone=true면 정면 호(arc)만 */
function findTargets(world: World, p: PlayerEntity, cx: number, cz: number, range: number, cone: boolean): Target[] {
  const out: Target[] = [];
  const fx = Math.sin(p.rotY), fz = Math.cos(p.rotY);
  const test = (x: number, z: number, pad: number): number | null => {
    const dx = x - cx, dz = z - cz; const d = Math.hypot(dx, dz);
    if (d > range + pad) return null;
    if (cone && d > 0.8) { const dot = (dx * fx + dz * fz) / d; if (dot < ATTACK_ARC_COS) return null; }
    return d;
  };
  if (p.zoneId === 'vanguard_grounds') for (const d of DUMMIES) { const dd = test(d.x, d.z, 0.5); if (dd !== null) out.push({ kind: 'dummy', id: d.id, x: d.x, z: d.z, dist: dd, steel: d.steel }); }
  for (const m of world.monsters.values()) {
    if (m.state === 'dead') continue;
    const dd = test(m.x, m.z, m.def.radius); if (dd !== null) out.push({ kind: 'monster', id: m.id, x: m.x, z: m.z, dist: dd, ref: m });
  }
  if (inDuelRing(p.x, p.z)) for (const o of world.players.values()) {
    if (o.id === p.id || !o.online || o.hp <= 0 || !inDuelRing(o.x, o.z)) continue;
    const dd = test(o.x, o.z, 0.6); if (dd !== null) out.push({ kind: 'player', id: o.id, x: o.x, z: o.z, dist: dd, ref: o });
  }
  return out.sort((a, b) => a.dist - b.dist);
}

function hitTarget(world: World, p: PlayerEntity, t: Target, mult: number, color?: string): void {
  const { dmg, crit } = rollDamage(world, p, mult);
  const y = getTerrainHeight(t.x, t.z);
  p.lastCombatAt = world.now();
  if (t.kind === 'dummy') {
    world.addFx({ kind: 'hit', x: t.x, y: y + 1.3, z: t.z, targetId: t.id, sourceId: p.id, text: `${dmg}${crit ? '!' : ''}`, color: crit ? '#ffd24a' : color });
    if (t.steel) world.addFx({ kind: 'spark', x: t.x, y: y + 1.3, z: t.z });
    world.ledger(p, 'dummyHits'); world.prof(p, 'combat');
    world.gainStat(p, 'str', t.steel ? 1.5 : 1); world.gainStat(p, 'agi', 0.3);
    if (p.ledger.dummyHits % 4 === 0) world.gainXp(p, 2);
    if (p.ledger.dummyHits === 1 || p.ledger.dummyHits % 20 === 0) world.tag(p, 'dummy_training', 6);
    progressQuest(world, p, 'dummy_hits', 'dummy', 1);
    // 크렐은 묵묵히 목인을 치는 방랑자를 지켜본다
    const krell = world.npcs.get('npc_krell');
    if (krell?.alive && p.ledger.dummyHits % 10 === 0 && Math.hypot(krell.x - p.x, krell.z - p.z) < 45) {
      world.changeRel('npc_krell', p.id, 5, 0);
      const n = p.ledger.dummyHits;
      world.say(krell, n >= 80 ? '…여든 번. 이제 말해도 되겠군.' : n >= 40 ? '축이 잡히기 시작했다.' : n >= 20 ? '…계속.' : '자세.', 4500);
    }
    if (p.ledger.dummyHits % 10 === 0) checkAwakening(world, p);
    return;
  }
  world.addFx({ kind: 'hit', x: t.x, y: y + 1.4, z: t.z, targetId: t.id, sourceId: p.id, text: `${dmg}${crit ? '!' : ''}`, color: crit ? '#ffd24a' : color });
  if (t.kind === 'monster') damageMonster(world, t.ref as MonsterEntity, dmg, p);
  else {
    const o = t.ref as PlayerEntity;
    damagePlayer(world, o, dmg, p.id, { duel: true });
  }
}

export function playerAttack(world: World, p: PlayerEntity): void {
  const now = world.now();
  p.anim = 'attack'; p.animUntil = now + 380;
  world.addFx({ kind: 'slash', x: p.x, y: p.y + 1.2, z: p.z, sourceId: p.id });
  const targets = findTargets(world, p, p.x, p.z, ATTACK_RANGE, true);
  for (const t of targets.slice(0, 3)) hitTarget(world, p, t, 1);
}

export function useSkill(world: World, p: PlayerEntity, slot: 0 | 1, targetId?: string): void {
  const s: SkillDef | undefined = p.skills[slot]; if (!s) return;
  const now = world.now(); const key = `skill${slot + 1}`;
  if ((p.cooldowns[key] ?? 0) > now) return;
  if (p.mp < s.mpCost) { world.system(p.id, 'MP가 부족하다.'); p.cooldowns[key] = now + 600; return; }
  p.mp -= s.mpCost; p.cooldowns[key] = now + s.cooldownSec * 1000; p.selfDirty = true;
  p.anim = s.kind === 'melee' || s.kind === 'dash' ? 'attack' : 'cast'; p.animUntil = now + 520;
  const fx = Math.sin(p.rotY), fz = Math.cos(p.rotY);
  let dm = s.damageMultiplier;
  if (s.id === 'drift_dice') dm = 0.5 + world.rand() * 1.9; // 운명의 주사위 (상한 2.4)
  const cast = (x: number, z: number, radius: number) => world.addFx({ kind: 'skill', x, y: getTerrainHeight(x, z) + 0.2, z, color: s.color, text: s.name, sourceId: p.id, radius });
  switch (s.kind) {
    case 'melee': {
      cast(p.x + fx * 1.6, p.z + fz * 1.6, 2.2);
      world.addFx({ kind: 'slash', x: p.x, y: p.y + 1.2, z: p.z, sourceId: p.id, color: s.color });
      for (const t of findTargets(world, p, p.x, p.z, s.range || ATTACK_RANGE, true).slice(0, 2)) hitTarget(world, p, t, dm, s.color);
      break;
    }
    case 'aoe': {
      const cx = p.x + fx * s.range * 0.7, cz = p.z + fz * s.range * 0.7;
      cast(cx, cz, s.radius || 5);
      for (const t of findTargets(world, p, cx, cz, s.radius || 5, false)) hitTarget(world, p, t, dm, s.color);
      break;
    }
    case 'ranged': {
      let targets = findTargets(world, p, p.x, p.z, s.range, true);
      if (targetId) { const pick = targets.find((t) => t.id === targetId); if (pick) targets = [pick]; }
      const t = targets[0];
      const tx = t ? t.x : p.x + fx * s.range, tz = t ? t.z : p.z + fz * s.range;
      world.addFx({ kind: 'skill', x: tx, y: getTerrainHeight(tx, tz) + 1.2, z: tz, color: s.color, text: s.name, sourceId: p.id, radius: 1.6, targetId: t?.id });
      if (t) hitTarget(world, p, t, dm, s.color);
      break;
    }
    case 'dash': {
      let x = p.x, z = p.z; const hitIds = new Set<string>();
      const steps = Math.ceil(s.range / 0.8);
      for (let i = 0; i < steps; i++) {
        const r = resolveMovementCollision(x, z, x + fx * 0.8, z + fz * 0.8); x = r.x; z = r.z;
        for (const t of findTargets(world, p, x, z, 2.4, false)) { if (hitIds.has(t.id)) continue; hitIds.add(t.id); hitTarget(world, p, t, dm, s.color); }
        if (r.collided && Math.hypot(r.x - (x), r.z - z) < 0.01 && i > 1) break;
      }
      world.addFx({ kind: 'dodge', x: p.x, y: p.y + 1, z: p.z, sourceId: p.id, color: s.color });
      cast(x, z, 2.4);
      world.teleport(p, x, z);
      break;
    }
    case 'heal': {
      const amount = Math.round((22 + world.effStat(p, 'wis') * 2.2) * dm);
      const heal = (o: PlayerEntity) => { o.hp = Math.min(o.maxHp, o.hp + amount); o.stamina = Math.min(o.maxStamina, o.stamina + 40); world.addFx({ kind: 'heal', x: o.x, y: o.y + 1.4, z: o.z, targetId: o.id, text: `+${amount}`, color: s.color }); };
      heal(p);
      if (s.radius > 0) for (const o of world.players.values()) if (o.id !== p.id && o.online && o.hp > 0 && Math.hypot(o.x - p.x, o.z - p.z) <= s.radius) heal(o);
      cast(p.x, p.z, Math.max(2.5, s.radius));
      break;
    }
    case 'buff': {
      world.addBuff(p, 'atk_up', s.name, '공격력 +35%', 12_000);
      cast(p.x, p.z, 3);
      world.addFx({ kind: 'aura', x: p.x, y: p.y, z: p.z, color: s.color, targetId: p.id });
      break;
    }
  }
}

export function usePotion(world: World, p: PlayerEntity, itemId?: string): boolean {
  const order = itemId ? [itemId] : ['potion_minor', 'meal_stew', 'elixir_ashen', 'potion_stamina'];
  const now = world.now();
  if ((p.cooldowns.potion ?? 0) > now) return false;
  const id = order.find((i) => world.count(p, i) > 0 && ITEMS[i]?.kind === 'consumable');
  if (!id) { world.system(p.id, '쓸 수 있는 물약이 없다.'); p.cooldowns.potion = now + 800; return false; }
  world.takeItem(p, id, 1);
  const boost = p.classId === 'ashen_alchemist' ? 1.5 : 1;
  let text = '';
  if (id === 'potion_minor') { p.hp = Math.min(p.maxHp, p.hp + 60 * boost); text = `+${Math.round(60 * boost)}`; }
  else if (id === 'potion_stamina') { p.stamina = Math.min(p.maxStamina, p.stamina + 80 * boost); text = '기력 회복'; }
  else if (id === 'meal_stew') { p.hp = Math.min(p.maxHp, p.hp + 35 * boost); p.mp = Math.min(p.maxMp, p.mp + 20 * boost); text = `+${Math.round(35 * boost)}`; }
  else if (id === 'elixir_ashen') { p.hp = p.maxHp; p.mp = p.maxMp; world.gainStat(p, 'infamy', 2); text = '완전 회복'; }
  p.cooldowns.potion = now + 4000; p.selfDirty = true;
  world.addFx({ kind: 'heal', x: p.x, y: p.y + 1.4, z: p.z, targetId: p.id, text, color: '#7dffa8' });
  return true;
}

export function damagePlayer(world: World, p: PlayerEntity, amount: number, sourceId: string, opts: { ignoreDodge?: boolean; duel?: boolean } = {}): boolean {
  if (p.hp <= 0) return false;
  const now = world.now();
  if (!opts.ignoreDodge && p.move.dodgeT > 0) { world.addFx({ kind: 'dodge', x: p.x, y: p.y + 1.6, z: p.z, targetId: p.id, text: '회피' }); return false; }
  let dmg = amount;
  if (p.classId === 'crucible_forgemaster') dmg *= 0.85;
  dmg = Math.max(1, Math.round(dmg));
  p.hp -= dmg; p.lastCombatAt = now; p.dirty = true;
  world.addFx({ kind: 'blood', x: p.x, y: p.y + 1.3, z: p.z, targetId: p.id, text: `-${dmg}`, sourceId });
  if (p.hp > 0 && p.hp / p.maxHp <= 0.1) p.wasLowHp = true;
  if (p.hp <= 0) {
    if (opts.duel) {
      // 결투장: 목숨은 심판이 지킨다
      p.hp = 1; p.wasLowHp = false;
      const winner = world.players.get(sourceId);
      if (winner) {
        world.ledger(winner, 'duelWins'); world.tag(winner, 'duel', 10); world.gainXp(winner, 25); world.gainStat(winner, 'fame', 2);
        world.changeRel('npc_darius', winner.id, 6, 0); world.changeRel('npc_krell', winner.id, 4, 0);
        world.chat('combat', '다리우스', `승부 있음! ${winner.name}이(가) ${p.name}을(를) 꺾었소!`, { zoneId: 'vanguard_grounds' });
        checkAwakening(world, winner);
      }
      world.teleport(p, DUEL_RING.x + DUEL_RING.radius + 3, DUEL_RING.z);
      return true;
    }
    if (p.classId === 'fortune_drifter' && (p.cooldowns.lastStand ?? 0) < now) {
      p.hp = 1; p.cooldowns.lastStand = now + 30_000; p.wasLowHp = true;
      world.addFx({ kind: 'aura', x: p.x, y: p.y, z: p.z, color: '#6fe0d0', targetId: p.id, text: '구사일생' });
      return true;
    }
    killPlayer(world, p, sourceId);
  }
  return true;
}

export function killPlayer(world: World, p: PlayerEntity, sourceId: string): void {
  p.hp = 0; p.anim = 'dead'; p.animUntil = 0; p.deadUntil = world.now() + 5000; p.wasLowHp = false; p.move.dodgeT = 0; p.inputQueue.length = 0;
  const lost = Math.floor(p.gold * 0.1); world.addGold(p, -lost);
  world.ledger(p, 'deaths'); p.selfDirty = true;
  const killer = world.monsters.get(sourceId)?.def.name ?? world.npcs.get(sourceId)?.name ?? world.players.get(sourceId)?.name ?? '세계';
  world.system(p.id, `${killer}에게 쓰러졌다. ${lost > 0 ? `${lost}CR을 잃었다. ` : ''}곧 은빛 술잔 앞에서 눈을 뜬다…`);
  world.chat('combat', '전투', `${p.name}이(가) ${killer}에게 쓰러졌다.`, { zoneId: p.zoneId });
}

export function respawnPlayer(world: World, p: PlayerEntity): void {
  p.deadUntil = 0; p.anim = 'idle';
  if (isJailed(world, p)) { p.hp = Math.round(p.maxHp * 0.3); p.anim = 'jailed'; return; }
  world.teleport(p, SPAWN_POINT.x - 14 + world.rand() * 4, SPAWN_POINT.z - 28 + world.rand() * 3);
  p.hp = Math.round(p.maxHp * 0.6); p.mp = Math.round(p.maxMp * 0.5); p.stamina = p.maxStamina; p.selfDirty = true;
  world.addFx({ kind: 'heal', x: p.x, y: p.y + 1, z: p.z, targetId: p.id, color: '#cfe8ff' });
}

export function damageMonster(world: World, m: MonsterEntity, amount: number, by?: PlayerEntity): void {
  if (m.state === 'dead') return;
  let dmg = amount;
  if (by) {
    if (by.classId === 'silent_justiciar') dmg *= 1.25;
    if (by.classId === 'banneret_of_valdheim' && m.def.isBoss) dmg *= 1.2;
    m.damageBy.set(by.id, (m.damageBy.get(by.id) ?? 0) + dmg);
    if (m.state !== 'chase') { m.state = 'chase'; m.targetId = by.id; }
  }
  m.hp -= dmg;
  if (m.hp <= 0) killMonster(world, m);
}

function killMonster(world: World, m: MonsterEntity): void {
  const now = world.now();
  m.hp = 0; m.state = 'dead'; m.anim = 'dead'; m.animUntil = 0; m.respawnAt = now + m.def.respawnSec * 1000; m.targetId = undefined;
  const total = [...m.damageBy.values()].reduce((a, b) => a + b, 0) || 1;
  const contributors = [...m.damageBy.entries()].filter(([, d]) => d / total >= 0.15).map(([id]) => world.players.get(id)).filter((p): p is PlayerEntity => !!p);
  const top = [...m.damageBy.entries()].sort((a, b) => b[1] - a[1])[0];
  const topPlayer = top ? world.players.get(top[0]) : undefined;
  world.addFx({ kind: 'smoke', x: m.x, y: m.y + 0.8, z: m.z, color: m.kind === 'wraith' ? '#8a5cff' : '#888' });
  for (const p of contributors) {
    world.gainXp(p, m.def.xp); world.ledger(p, 'monstersSlain'); world.ledger(p, 'combatWins'); world.prof(p, 'combat', 3);
    world.gainStat(p, 'str', 2); world.gainStat(p, 'agi', 1.5);
    world.tag(p, `slay_${m.kind}`, m.def.isBoss ? 40 : 7);
    if (m.zoneId === 'birchwood') { world.ledger(p, 'forestHunts'); world.changeRel('npc_orla', p.id, m.kind === 'raider' ? 3 : 1.5, 0); }
    if (m.kind === 'raider') {
      world.ledger(p, 'criminalsSlain'); world.gainStat(p, 'fame', 2); world.changeRel('npc_aldric', p.id, 3, 0);
      if (p.ledger.criminalsSlain % 6 === 0) { world.ledger(p, 'threatsRepelled'); world.changeRel('npc_darius', p.id, 10, 0); world.chronicleEvent('threat_repelled', p.name, `${p.name}이(가) 숲의 약탈자 무리를 소탕해 상단 길을 다시 열었다.`, 'birchwood', 2); }
    }
    if (m.def.isBoss) {
      world.ledger(p, 'bossKills'); world.ledger(p, 'threatsRepelled'); world.gainStat(p, 'fame', 12); world.changeRel('npc_darius', p.id, 25, 0);
    }
    progressQuest(world, p, 'kill', m.kind, 1);
  }
  if (topPlayer) {
    const gold = Math.round(m.def.gold[0] + world.rand() * (m.def.gold[1] - m.def.gold[0]));
    world.addGold(topPlayer, gold);
    let lootText = `${gold}CR`;
    if (world.rand() < m.def.lootChance) { world.giveItem(topPlayer, m.def.loot, 1); lootText += `, ${ITEMS[m.def.loot].name}`; }
    world.chat('combat', '전투', `${m.def.name} 처치! 전리품: ${lootText}`, { playerId: topPlayer.id });
    topPlayer.selfDirty = true;
  }
  if (m.def.isBoss) {
    const names = contributors.map((p) => p.name).join(', ') || '이름 모를 영웅';
    world.chronicleEvent('boss_slain', names, `${names}이(가) 침몰 유적의 성식 수호자를 쓰러뜨렸다! 기사단의 오랜 한이 풀렸다.`, 'sunken_ruins', 3);
    const z = world.zones.get('sunken_ruins')!; z.security = clamp(z.security + 15, 0, 100); world.zoneChanged('sunken_ruins');
  }
  m.damageBy.clear();
  for (const p of contributors) checkAwakening(world, p);
}

export function killNpc(world: World, n: NpcEntity, killerId?: string): void {
  n.alive = false; n.hp = 0; n.anim = 'dead'; n.animUntil = 0; n.path = []; n.dirty = true;
  n.respawnAt = world.now() + 180_000; n.speechBubble = undefined; n.bubbleUntil = 0;
  const killer = killerId ? world.players.get(killerId) : undefined;
  const z = world.zones.get(n.zoneId)!; z.security = clamp(z.security - (n.guard ? 20 : 8), 0, 100); world.zoneChanged(n.zoneId);
  world.chronicleEvent('npc_slain', killer?.name ?? '누군가', `${n.role} ${n.name}이(가) ${killer ? `${killer.name}의 손에 ` : ''}쓰러졌다. ${world.zoneName(n.zoneId)}이(가) 술렁인다.`, n.zoneId, 3);
  if (n.persistent) world.store.saveNpc(n, world.now());
}

export function reviveNpc(world: World, n: NpcEntity): void {
  n.alive = true; n.hp = Math.round(n.maxHp * 0.6); n.anim = 'idle'; n.respawnAt = 0; n.emotion = 'afraid'; n.dirty = true;
  n.x = n.home.x; n.z = n.home.z; n.y = getTerrainHeight(n.x, n.z);
  world.chronicleEvent('npc_recovered', n.name, `${n.name}이(가) 치유사들의 손에 간신히 목숨을 건져 자리로 돌아왔다.`, n.homeZone, 1);
}

export { inDuelRing };
