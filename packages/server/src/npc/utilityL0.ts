// L0 — Utility AI (LLM $0). 매 틱 도는 값싼 자율 행동: 순찰·일과 이동·혼잣말·현상범 추적·온보딩 장면 연출.
import { WAYPOINTS, findWaypointPath, getTerrainHeight, isWalkable, nearestWaypoint, pointInsideCollider, resolveMovementCollision, zoneAt, type OnboardingChip } from '@aethel/shared';
import { isJailed, jail } from '../engine/law';
import type { NpcEntity, PlayerEntity } from '../engine/types';
import type { World } from '../engine/world';
import { PERSONA_BY_ID } from './personas';

const WALK = 2.3, HUNT = 6.8;
const pick = <T,>(world: World, arr: T[]): T => arr[Math.floor(world.rand() * arr.length) % arr.length];

function routeTo(n: NpcEntity, x: number, z: number): void {
  const d = Math.hypot(x - n.x, z - n.z);
  if (d < 22) { n.path = [{ x, z }]; return; }
  const from = nearestWaypoint(n.x, n.z), to = nearestWaypoint(x, z);
  n.path = [...findWaypointPath(from, to).map((k) => ({ x: WAYPOINTS[k].x, z: WAYPOINTS[k].z })), { x, z }];
}

function nearestOnline(world: World, x: number, z: number, max: number): PlayerEntity | null {
  let best: PlayerEntity | null = null, bd = max;
  for (const p of world.players.values()) { if (!p.online || p.hp <= 0) continue; const d = Math.hypot(p.x - x, p.z - z); if (d < bd) { bd = d; best = p; } }
  return best;
}

function stepAlong(world: World, n: NpcEntity, dt: number, speed: number): void {
  const t = n.path[0]; if (!t) return;
  const dx = t.x - n.x, dz = t.z - n.z, d = Math.hypot(dx, dz);
  if (d < 0.7) { n.path.shift(); n.stuckT = 0; return; }
  const step = Math.min(d, speed * dt);
  const r = resolveMovementCollision(n.x, n.z, n.x + (dx / d) * step, n.z + (dz / d) * step, 0.45);
  const moved = Math.hypot(r.x - n.x, r.z - n.z);
  n.x = r.x; n.z = r.z; n.y = getTerrainHeight(n.x, n.z); n.rotY = Math.atan2(dx, dz);
  n.anim = speed > 4 ? 'run' : 'walk';
  // 끼임 방지: 3초간 거의 못 움직이면 다음 지점으로 순간 보정
  if (moved < step * 0.25) { n.stuckT += dt; if (n.stuckT > 3) { n.x = t.x; n.z = t.z; n.y = getTerrainHeight(t.x, t.z); n.path.shift(); n.stuckT = 0; } } else n.stuckT = 0;
  const z = zoneAt(n.x, n.z); if (z !== n.zoneId) { n.zoneId = z; n.dirty = true; }
}

/** 알드릭: 현상범 추적·체포 */
function huntTick(world: World, n: NpcEntity, dt: number, now: number): boolean {
  let target = n.state.huntTarget ? world.players.get(String(n.state.huntTarget)) : undefined;
  if (!target) {
    for (const p of world.players.values()) {
      if (!p.online || p.hp <= 0 || p.bounty < 60 || isJailed(world, p) || p.zoneId === 'mistveil_alley') continue;
      if (Math.hypot(p.x - n.x, p.z - n.z) < 55) { target = p; n.state.huntTarget = p.id; world.say(n, `${p.name}! 현상범이다. 거기 서라!`, 4000); world.addFx({ kind: 'whistle', x: n.x, y: n.y + 1.5, z: n.z }); break; }
    }
  }
  if (!target) return false;
  const d = Math.hypot(target.x - n.x, target.z - n.z);
  const lost = !target.online || target.hp <= 0 || isJailed(world, target) || target.bounty <= 0 || d > 130 || target.zoneId === 'mistveil_alley';
  if (lost) {
    delete n.state.huntTarget; n.dirty = true;
    if (target.zoneId === 'mistveil_alley' && target.online) world.say(n, '…뒷골목으로 숨었군. 안개가 걷히면 보자.', 5000);
    routeTo(n, n.home.x, n.home.z);
    return false;
  }
  if (d < 2.8) {
    world.say(n, '잡았다. 발드헤임의 법으로 체포한다!', 5000); n.emotion = 'angry';
    jail(world, target, Math.min(150, 40 + target.bounty / 6), '현상 수배');
    delete n.state.huntTarget; n.dirty = true; routeTo(n, n.home.x, n.home.z);
    return true;
  }
  if (now >= n.nextL0At) { n.nextL0At = now + 700; routeTo(n, target.x, target.z); }
  stepAlong(world, n, dt, HUNT);
  return true;
}

/** 일과: alt 지점이 있는 NPC는 시간대에 따라 자리를 옮긴다 */
function wantsAlt(world: World, n: NpcEntity): boolean {
  if (!n.alt) return false;
  const seg = world.clock().segment;
  switch (n.id) {
    case 'npc_tomas': return seg === 'dusk';               // 황혼엔 항구에서 강을 본다
    case 'npc_aurelia': return seg === 'dawn';             // 새벽엔 영주관에 장부를 들고 간다
    case 'npc_vesper': return seg === 'night';             // 밤엔 뒷골목에서 금지된 촉매를 구한다
    case 'npc_ren': return seg === 'night' || seg === 'dusk'; // 밤엔 부두에서 밀수품을 내린다
    default: return false;
  }
}

function decide(world: World, n: NpcEntity, now: number): void {
  const P = PERSONA_BY_ID[n.id];
  n.nextL0At = now + 6000 + world.rand() * 9000;
  // 하네스 move_to가 지시한 목적지
  if (typeof n.state.moveToX === 'number' && typeof n.state.moveToZ === 'number') {
    routeTo(n, n.state.moveToX, n.state.moveToZ); delete n.state.moveToX; delete n.state.moveToZ; n.nextL0At = now + 30_000; return;
  }
  const alt = wantsAlt(world, n);
  if (alt !== n.atAlt) { n.atAlt = alt; const t = alt ? n.alt! : n.home; routeTo(n, t.x, t.z); return; }
  const base = n.atAlt && n.alt ? n.alt : n.home;
  const farFromBase = Math.hypot(n.x - base.x, n.z - base.z);
  if (farFromBase > 9 && n.path.length === 0) { routeTo(n, base.x, base.z); return; }
  const roll = world.rand();
  if (n.guard && roll < 0.45) {
    // 순찰: 광장 안의 웨이포인트를 돈다
    const k = pick(world, ['plaza', 'plaza_n', 'gate_s', 'gate_e', 'gate_w']);
    routeTo(n, WAYPOINTS[k].x + (world.rand() - 0.5) * 6, WAYPOINTS[k].z + (world.rand() - 0.5) * 6); return;
  }
  if (roll < 0.35 && n.id !== 'npc_tomas') {
    const a = world.rand() * Math.PI * 2, r = 1.5 + world.rand() * 3.5;
    const x = base.x + Math.sin(a) * r, z = base.z + Math.cos(a) * r;
    if (isWalkable(x, z) && !pointInsideCollider(x, z, 0.6)) n.path = [{ x, z }];
  }
  // 혼잣말(근처에 들을 사람이 있을 때만)
  if (P && n.bubbleUntil < now && world.rand() < 0.4 && nearestOnline(world, n.x, n.z, 32)) {
    const pool = world.isNight() && world.rand() < 0.5 ? P.night : world.rand() < 0.2 && P.work.length ? P.work : P.ambient;
    world.say(n, pick(world, pool), 5500);
  }
}

/** 30초 온보딩 훅: 장인구의 채권 추심 장면 + 광장 시인의 환영 */
function onboardingScene(world: World, now: number): void {
  const bram = world.npcs.get('npc_bram'), col = world.npcs.get('actor_collector');
  if (bram && col && col.alive) {
    if (bram.state.debtCleared) {
      if (!col.state.left) { col.state.left = true; world.say(col, '…쳇. 운 좋은 줄 알아, 대장장이.', 5000); routeTo(col, 66, 12); }
    } else if (bram.alive && now >= Number(col.state.nextLineAt ?? 0) && nearestOnline(world, col.x, col.z, 45)) {
      const turn = Number(col.state.turn ?? 0);
      const lines: Array<[NpcEntity, string]> = [
        [col, '브람! 삼백 크라운, 사흘 남았다고, 응?'], [bram, '조, 조금만 더 기다려 주시우… 모루만은 안 되우.'],
        [col, '부길드장님은 기다림을 싫어하셔. 공방 열쇠를 내놓든가.'], [bram, '누가… 누가 좀 도와줄 사람 없수…'],
        [col, '이자는 오늘도 불어나는 중이야, 대장장이.'], [bram, '(망치를 쥔 손이 떨린다) …별빛 단조만 다시 할 수 있다면.'],
      ];
      const [who, line] = lines[turn % lines.length];
      world.say(who, line, 5200); who.emotion = who === col ? 'angry' : 'afraid';
      col.state.turn = turn + 1; col.state.nextLineAt = now + 6500;
    }
  }
  const corvus = world.npcs.get('npc_corvus');
  if (corvus?.alive && corvus.bubbleUntil < now) {
    for (const p of world.players.values()) {
      if (!p.online || !p.isNew || p.flags.greeted || Math.hypot(p.x - corvus.x, p.z - corvus.z) > 26) continue;
      p.flags.greeted = true; p.dirty = true;
      world.say(corvus, `♪ 보라, 이름 없는 방랑자 ${p.name}! 그대의 첫 줄은 무엇으로 적을까? ♪`, 8000); corvus.emotion = 'pleased';
      world.system(p.id, '시인 코르부스가 당신을 노래한다. — 이 세계는 당신이 한 일을 영원히 기억한다. 채팅창의 추천 행동을 눌러 첫 흔적을 남겨 보자.');
      break;
    }
  }
}

export function updateNpcs(world: World, dt: number): void {
  if (world.quiet) return;
  const now = world.now();
  for (const n of world.npcs.values()) {
    if (!n.alive) continue;
    if (n.busyUntil > now) { n.anim = 'idle'; continue; } // 대화 중엔 멈춰 선다
    if (n.id === 'npc_aldric' && huntTick(world, n, dt, now)) continue;
    if (now >= n.nextL0At && n.path.length === 0) decide(world, n, now);
    else if (now >= n.nextL0At && n.path.length > 0 && typeof n.state.moveToX === 'number') decide(world, n, now);
    if (n.path.length > 0) stepAlong(world, n, dt, WALK);
    else {
      n.anim = n.animUntil > now ? n.anim : 'idle';
      const near = nearestOnline(world, n.x, n.z, 7);
      if (near) n.rotY = Math.atan2(near.x - n.x, near.z - n.z);
    }
    if (Math.abs(n.x - n.lastX) + Math.abs(n.z - n.lastZ) > 4) { n.lastX = n.x; n.lastZ = n.z; n.dirty = true; }
  }
  if (world.tickCount % 10 === 0) onboardingScene(world, now);
}

/** 채팅창 위에 뜨는 3개의 맥락 추천 행동 칩 */
export function buildOnboardingChips(world: World, p: PlayerEntity): OnboardingChip[] {
  if (isJailed(world, p)) return [
    { label: '🔓 자물쇠를 딴다', text: '간수가 등을 돌린 틈에 철창 자물쇠를 따고 하수도로 탈옥한다' },
    { label: '🧱 쇠창살을 흔든다', text: '헐거운 쇠창살을 찾아 온 힘으로 흔들어 탈출한다' },
    { label: '🧘 형기를 기다린다', text: '벽에 기대앉아 눈을 감고 호흡을 고르며 명상한다' },
  ];
  const near = (id: string, r = 18) => { const n = world.npcs.get(id); return !!n?.alive && Math.hypot(n.x - p.x, n.z - p.z) < r; };
  if (near('npc_bram', 20) && !world.npcs.get('npc_bram')!.state.debtCleared) return [
    { label: '⚖️ 브람의 빚을 갚는다', text: '아우렐리아에게 브람의 빚 300크라운을 대신 갚는다', targetId: 'npc_aurelia' },
    { label: '🗣️ 수금원의 악행을 소문낸다', text: '"황금저울이 장인의 모루를 빼앗으려 한다"는 소문을 퍼뜨린다' },
    { label: '🗡️ 수금원을 위협한다', text: '수금원 가스톤의 멱살을 잡고 공격한다', targetId: 'actor_collector' },
  ];
  if (p.zoneId === 'sunken_ruins') return [
    { label: '🌑 성식 의식을 올린다', text: '제단에 손을 얹고 금지된 성식 의식을 올린다' },
    { label: '📜 비문을 읽는다', text: '무너진 기둥의 비문을 읽고 조사한다' },
    { label: '🗿 흑요석을 깎는다', text: '룬 흑요석을 깎아 유적에 오벨리스크를 세운다' },
  ];
  if (p.zoneId === 'mistveil_alley') return [
    { label: '🕯️ 정보를 산다', text: '실바에게 30크라운을 내고 내게 맞는 히든 직업의 정보를 산다', targetId: 'npc_sylva' },
    { label: '🤫 주머니를 턴다', text: '어둠 속에서 렌의 주머니를 몰래 훔친다', targetId: 'npc_ren' },
    { label: '🔥 창고에 불을 지른다', text: '암시장 창고에 불을 지른다' },
  ];
  if (p.zoneId === 'vanguard_grounds') return [
    { label: '⚔️ 목인을 친다', text: '목인 앞에서 묵묵히 기본 베기를 훈련한다' },
    { label: '🙇 크렐에게 가르침을 청한다', text: '교관 크렐에게 스튜를 건네며 가르침을 청한다', targetId: 'npc_krell' },
    { label: '🗿 맹세의 검을 세운다', text: '자작나무 고목을 깎아 훈련장에 맹세의 검 「첫 맹세」를 세운다' },
  ];
  return [
    { label: '🥣 노인에게 스튜를 건넨다', text: '벤치의 노인 토마스에게 내 스튜를 대가 없이 건넨다', targetId: 'npc_tomas' },
    { label: '🗿 광장에 첫 기념물을 세운다', text: '자작나무 고목을 깎아 광장에 방랑자 석상 「첫 발자국」을 세운다' },
    { label: '🗣️ 내 이름을 소문낸다', text: `"${p.name}라는 방랑자가 변경에 왔다"는 소문을 퍼뜨린다`, targetId: 'npc_corvus' },
  ];
}
