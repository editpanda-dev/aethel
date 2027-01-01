// 천체 주기: 현실 12분 = 게임 1일(낮 6 / 황혼 1 / 밤 4 / 새벽 1), 4일 주기 성좌 위상.
// 벽시계에서 결정론적으로 계산되므로 서버 재시작에도 끊기지 않는다. 성식은 유적 구역 플래그(eclipseUntil)로 영속.
import { ASTRAL_CYCLE, DAY_LENGTH_MS, type AstralPhase, type DaySegment, type WorldClockState } from '@aethel/shared';

export const CLOCK_EPOCH = Date.UTC(2026, 0, 1) - DAY_LENGTH_MS * 0.25; // 서버 기준 시각 0 = 이른 아침

export function computeClock(now: number, eclipseUntil: number, dayLengthMs = DAY_LENGTH_MS): WorldClockState {
  const t = now - CLOCK_EPOCH;
  const day = Math.floor(t / dayLengthMs);
  const timeOfDay = (t / dayLengthMs) % 1; // 0 = 새벽 시작
  // 0.000~0.083 새벽 / ~0.583 낮 / ~0.667 황혼 / ~1.0 밤
  let segment: DaySegment;
  if (timeOfDay < 1 / 12) segment = 'dawn'; else if (timeOfDay < 7 / 12) segment = 'day'; else if (timeOfDay < 8 / 12) segment = 'dusk'; else segment = 'night';
  const base = ASTRAL_CYCLE[((day % 4) + 4) % 4];
  const astralPhase: AstralPhase = eclipseUntil > now ? 'eclipse' : base;
  return { serverTime: now, day, timeOfDay, segment, astralPhase, eclipseUntil, dayLengthMs };
}
/** now 이후 원하는 위상·시간대가 시작되는 가장 가까운 시각(테스트·디버그용) */
export function nextTimeOf(now: number, phase: AstralPhase, segment: DaySegment): number {
  const step = DAY_LENGTH_MS / 24;
  for (let t = now; t < now + DAY_LENGTH_MS * 5; t += step) { const c = computeClock(t, 0); if (c.astralPhase === phase && c.segment === segment) return t + 1000; }
  return now;
}
