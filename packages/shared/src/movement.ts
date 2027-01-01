// 서버 권위 이동과 클라이언트 예측이 공유하는 결정론적 이동 스텝
import { DODGE_DURATION, DODGE_SPEED, SPRINT_SPEED, WALK_SPEED } from './constants';
import { resolveMovementCollision } from './worldGeometry';

export interface MoveState { x: number; z: number; dodgeT: number; dodgeX: number; dodgeZ: number }
export interface MoveCommand { moveX: number; moveZ: number; sprint: boolean; rotY: number; startDodge: boolean }
export interface MoveOptions { canSprint: boolean; speedMul: number; frozen: boolean }

export function stepMovement(s: MoveState, cmd: MoveCommand, dt: number, opt: MoveOptions): { moved: number; sprinting: boolean; collided: boolean } {
  if (opt.frozen) { s.dodgeT = 0; return { moved: 0, sprinting: false, collided: false }; }
  let mx = cmd.moveX, mz = cmd.moveZ;
  const len = Math.hypot(mx, mz);
  if (len > 1) { mx /= len; mz /= len; }
  if (cmd.startDodge && s.dodgeT <= 0) {
    s.dodgeT = DODGE_DURATION;
    if (len > 0.1) { s.dodgeX = mx / Math.min(1, len || 1); s.dodgeZ = mz / Math.min(1, len || 1); const l = Math.hypot(s.dodgeX, s.dodgeZ) || 1; s.dodgeX /= l; s.dodgeZ /= l; }
    else { s.dodgeX = Math.sin(cmd.rotY); s.dodgeZ = Math.cos(cmd.rotY); }
  }
  let vx: number, vz: number, sprinting = false;
  if (s.dodgeT > 0) {
    const t = Math.min(dt, s.dodgeT);
    vx = s.dodgeX * DODGE_SPEED * (t / dt); vz = s.dodgeZ * DODGE_SPEED * (t / dt);
    s.dodgeT = Math.max(0, s.dodgeT - dt);
  } else {
    sprinting = cmd.sprint && opt.canSprint && len > 0.1;
    const sp = (sprinting ? SPRINT_SPEED : WALK_SPEED) * opt.speedMul;
    vx = mx * sp; vz = mz * sp;
  }
  if (vx === 0 && vz === 0) return { moved: 0, sprinting: false, collided: false };
  const r = resolveMovementCollision(s.x, s.z, s.x + vx * dt, s.z + vz * dt);
  const moved = Math.hypot(r.x - s.x, r.z - s.z);
  s.x = r.x; s.z = r.z;
  return { moved, sprinting, collided: r.collided };
}
