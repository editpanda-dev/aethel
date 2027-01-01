// 필드 몬스터 AI (Fast Clock, LLM $0): 배회 → 어그로 → 추격 → 공격 → 귀환, 보스 광역 패턴
import { MONSTER_DEFS, MONSTER_SPAWNS, TEMPLE_CENTER, getTerrainHeight, resolveMovementCollision } from '@aethel/shared';
import { damagePlayer } from './combat';
import { isJailed } from './law';
import type { MonsterEntity, PlayerEntity } from './types';
import type { World } from './world';

export function initMonsters(world: World): void {
  for (const s of MONSTER_SPAWNS) {
    const def = MONSTER_DEFS[s.kind];
    world.monsters.set(s.id, {
      id: s.id, kind: s.kind, def, zoneId: s.zoneId, spawnX: s.x, spawnZ: s.z, x: s.x, y: getTerrainHeight(s.x, s.z), z: s.z, rotY: 0,
      hp: def.hp, maxHp: def.hp, anim: 'idle', animUntil: 0, state: 'idle', nextAttackAt: 0, respawnAt: 0, nextWanderAt: 0,
      wanderX: s.x, wanderZ: s.z, damageBy: new Map(), slamAt: 0, empowered: false,
    });
  }
}

const inSanctuary = (x: number, z: number) => Math.hypot(x - TEMPLE_CENTER.x, z - TEMPLE_CENTER.z) < TEMPLE_CENTER.sanctuary;
const scratch: PlayerEntity[] = [];

function moveToward(m: MonsterEntity, tx: number, tz: number, speed: number, dt: number): number {
  const dx = tx - m.x, dz = tz - m.z; const d = Math.hypot(dx, dz);
  if (d < 0.05) return d;
  const step = Math.min(d, speed * dt);
  const r = resolveMovementCollision(m.x, m.z, m.x + (dx / d) * step, m.z + (dz / d) * step, m.def.radius);
  m.x = r.x; m.z = r.z; m.y = getTerrainHeight(m.x, m.z);
  m.rotY = Math.atan2(dx, dz);
  return d;
}

export function updateMonsters(world: World, dt: number): void {
  const now = world.now();
  const eclipse = world.clock().astralPhase === 'eclipse';
  for (const m of world.monsters.values()) {
    if (m.state === 'dead') {
      if (now >= m.respawnAt) {
        m.state = 'idle'; m.x = m.spawnX; m.z = m.spawnZ; m.y = getTerrainHeight(m.x, m.z); m.anim = 'idle'; m.damageBy.clear();
        m.maxHp = Math.round(m.def.hp * (m.empowered ? 1.5 : 1)); m.hp = m.maxHp;
      }
      continue;
    }
    // 성식: 섀도우 레이스와 수호자가 강화된다
    const shouldEmpower = eclipse && (m.kind === 'wraith' || m.kind === 'eclipse_warden');
    if (shouldEmpower !== m.empowered) {
      m.empowered = shouldEmpower; const ratio = m.hp / m.maxHp;
      m.maxHp = Math.round(m.def.hp * (shouldEmpower ? 1.5 : 1)); m.hp = Math.max(1, Math.round(m.maxHp * ratio));
    }
    if (m.animUntil && now >= m.animUntil) { m.anim = 'idle'; m.animUntil = 0; }
    scratch.length = 0;
    world.playerGrid.query(m.x, m.z, 60, scratch);
    if (scratch.length === 0 && m.state === 'idle') continue; // 주변에 아무도 없으면 연산 생략
    const dmgMul = m.empowered ? 1.5 : 1;

    if (m.state === 'idle') {
      let best: PlayerEntity | undefined, bd = m.def.aggro;
      for (const p of scratch) {
        if (p.hp <= 0 || isJailed(world, p) || inSanctuary(p.x, p.z)) continue;
        const d = Math.hypot(p.x - m.x, p.z - m.z); if (d < bd) { bd = d; best = p; }
      }
      if (best && !world.quiet) { m.state = 'chase'; m.targetId = best.id; continue; }
      if (now >= m.nextWanderAt) {
        m.nextWanderAt = now + 3500 + world.rand() * 5000;
        const a = world.rand() * Math.PI * 2, r = 2 + world.rand() * 6;
        m.wanderX = m.spawnX + Math.cos(a) * r; m.wanderZ = m.spawnZ + Math.sin(a) * r;
      }
      const d = moveToward(m, m.wanderX, m.wanderZ, m.def.speed * 0.35, dt);
      if (!m.animUntil) m.anim = d > 0.3 ? 'walk' : 'idle';
      if (m.hp < m.maxHp) m.hp = Math.min(m.maxHp, m.hp + m.maxHp * 0.05 * dt);
    } else if (m.state === 'chase') {
      const t = m.targetId ? world.players.get(m.targetId) : undefined;
      const home = Math.hypot(m.x - m.spawnX, m.z - m.spawnZ);
      if (!t || !t.online || t.hp <= 0 || isJailed(world, t) || home > 42 || Math.hypot(t.x - m.x, t.z - m.z) > 48 || inSanctuary(t.x, t.z)) { m.state = 'return'; m.targetId = undefined; continue; }
      const d = Math.hypot(t.x - m.x, t.z - m.z);
      // 보스 패턴: 예고 후 광역 내려찍기
      if (m.def.isBoss) {
        if (m.slamAt > 0 && now >= m.slamAt) {
          m.slamAt = 0;
          world.addFx({ kind: 'skill', x: m.wanderX, y: getTerrainHeight(m.wanderX, m.wanderZ) + 0.2, z: m.wanderZ, color: '#ff3355', radius: 6.5, text: '성식 강타' });
          for (const p of scratch) if (p.hp > 0 && Math.hypot(p.x - m.wanderX, p.z - m.wanderZ) < 6.5) damagePlayer(world, p, m.def.damage * 1.6 * dmgMul, m.id);
        } else if (m.slamAt === 0 && now >= m.nextWanderAt && d < 16) {
          m.nextWanderAt = now + 7500; m.slamAt = now + 1300; m.wanderX = t.x; m.wanderZ = t.z;
          m.anim = 'cast'; m.animUntil = now + 1300;
          world.addFx({ kind: 'telegraph', x: t.x, y: getTerrainHeight(t.x, t.z) + 0.15, z: t.z, color: '#ff3355', radius: 6.5 });
        }
      }
      if (d > m.def.attackRange * 0.85) {
        if (m.slamAt === 0) { moveToward(m, t.x, t.z, m.def.speed * (m.empowered ? 1.15 : 1), dt); if (!m.animUntil) m.anim = 'run'; }
      } else {
        m.rotY = Math.atan2(t.x - m.x, t.z - m.z);
        if (now >= m.nextAttackAt && m.slamAt === 0) {
          m.nextAttackAt = now + m.def.attackCd * 1000; m.anim = 'attack'; m.animUntil = now + 450;
          damagePlayer(world, t, m.def.damage * dmgMul * (0.85 + world.rand() * 0.3), m.id);
        } else if (!m.animUntil) m.anim = 'idle';
      }
    } else if (m.state === 'return') {
      const d = moveToward(m, m.spawnX, m.spawnZ, m.def.speed * 1.2, dt);
      m.anim = 'run'; m.hp = Math.min(m.maxHp, m.hp + m.maxHp * 0.25 * dt);
      if (d < 1) { m.state = 'idle'; m.anim = 'idle'; m.damageBy.clear(); }
    }
  }
}
