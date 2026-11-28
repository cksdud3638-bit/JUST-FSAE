import { speedAt, shifts, gearState, bestGear, solveBoundary } from './drivetrain.mjs';
import { allowable, environment, requireFeature } from './dynamics.mjs';

export function straightLine(v) {
  requireFeature(v, 'straight');
  const shiftPoints = shifts(v);
  const target = 100 / 3.6;
  const dt = 0.01;
  const trace = [];
  let speed = 0, position = 0, time = 0, gear = 0, shiftRemaining = 0;
  let time100 = null, time75 = null, stuck = 0;
  while (time < 45 && !(time100 !== null && time75 !== null)) {
    const point = shiftPoints[gear];
    if (!shiftRemaining && point?.feasible && speed >= point.speed - 1e-7) {
      if (gearState(v, gear + 1, speed, false)) {
        // At low RPM a long cut can pull the next gear below idle. Delay it until the gear can engage.
        const env = environment(v, speed);
        const coasting = (env.drag + env.rolling) / v.total;
        const engagementSpeed = speed - coasting * v.shiftTime;
        if (gearState(v, gear + 1, engagementSpeed, false)) {
          gear++;
          shiftRemaining = v.shiftTime;
        }
      }
    }
    const state = gearState(v, gear, speed);
    const cap = shiftRemaining > 0 ? 0 : state?.force ?? 0;
    const limit = allowable(v, speed, 0, 'drive', cap);
    if (limit.ax === null) throw new Error('직선 가속 중 유효한 타이어 접촉을 잃었습니다.');
    const step = shiftRemaining > 0 ? Math.min(dt, shiftRemaining) : dt;
    const max = speedAt(v, gear, v.limit);
    const next = Math.max(0, Math.min(max, speed + limit.ax * step));
    const traveled = (speed + next) * step / 2;
    if (time100 === null && speed < target && next >= target)
      time100 = time + step * (target - speed) / (next - speed);
    if (time75 === null && position < 75 && position + traveled >= 75) {
      const remaining = 75 - position;
      const a = (next - speed) / step;
      time75 = time + 2 * remaining / (speed + Math.sqrt(Math.max(0, speed ** 2 + 2 * a * remaining)));
    }
    if (Math.floor(time / 0.05) !== Math.floor((time + step) / 0.05) || time === 0)
      trace.push({ time, distance: position, speed, gear: gear + 1,
        omega: shiftRemaining > 0 ? null : state?.omega ?? null, ax: (next - speed) / step });
    if (!(next > 0) && position === 0) break;
    stuck = next > speed + 1e-7 ? 0 : stuck + step;
    if (stuck > 4 && time75 !== null) break;
    speed = next;
    position += traveled;
    time += step;
    shiftRemaining = Math.max(0, shiftRemaining - step);
  }
  return { time100, time75, trace };
}
export function topSpeed(v) {
  requireFeature(v, 'top');
  const acceleration = u => allowable(v, u, 0, 'drive', bestGear(v, u)?.force ?? 0).ax;
  const reachable = u => (acceleration(u) ?? -1) >= 0;
  const end = speedAt(v, v.gears.length - 1, v.limit);
  if (!(acceleration(0) > 0)) return null;
  const knots = [0, end, ...Array.from({ length: 511 }, (_, i) => (i + 1) * end / 512),
    ...v.gears.flatMap((_, index) => [speedAt(v, index, v.idle), speedAt(v, index, v.limit) + 1e-6])]
    .filter(speed => speed >= 0 && speed <= end).sort((a, b) => a - b);
  for (let i = 1; i < knots.length; i++) {
    if (!reachable(knots[i])) return solveBoundary(knots[i - 1], knots[i], reachable);
  }
  return end;
}
export function performanceAnalysis(v) {
  const errors = [];
  let top, straight;
  try { top = topSpeed(v); } catch (error) { errors.push(error.message); }
  try { straight = straightLine(v); } catch (error) { errors.push(error.message); }
  return { ...straight, top, error: [...new Set(errors)].join(' / ') };
}
