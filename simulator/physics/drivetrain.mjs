import { available, engineSummary } from './vehicle.mjs';
import { clamp } from './units.mjs';

export function interpolate(rows, x, key = 'omega', value = 'torque') {
  if (!rows.length || x < rows[0][key] - 1e-8 || x > rows.at(-1)[key] + 1e-8) return null;
  let low = 0;
  let high = rows.length - 1;
  while (high - low > 1) {
    const middle = (high + low) >> 1;
    if (rows[middle][key] < x) low = middle;
    else high = middle;
  }
  if (high === low) return rows[low][value];
  const a = rows[low], b = rows[high];
  const f = clamp((x - a[key]) / (b[key] - a[key]), 0, 1);
  return a[value] + f * (b[value] - a[value]);
}
export const ratio = (v, gear) => v.primary * v.gears[gear] * v.final;
export const speedAt = (v, gear, omega) => omega * v.radius / ratio(v, gear);
export const engineSpeed = (v, gear, speed) => speed * ratio(v, gear) / v.radius;
export function gearState(v, gear, speed, launch = true) {
  const wheelOmega = engineSpeed(v, gear, speed);
  if (wheelOmega > v.limit + 1e-8 || (wheelOmega < v.idle - 1e-8 && !(launch && gear === 0))) return null;
  const omega = launch && gear === 0 ? Math.max(wheelOmega, v.launch) : wheelOmega;
  const torque = interpolate(v.engine, omega);
  if (torque === null) return null;
  const tractive = torque * ratio(v, gear) / v.radius;
  return { gear, omega, force: tractive * v.efficiency,
    loss: torque * omega * (1 - v.efficiency), slipping: omega > wheelOmega + 1e-8 };
}
export function bestGear(v, speed) {
  let best = null;
  for (let gear = 0; gear < v.gears.length; gear++) {
    const state = gearState(v, gear, speed);
    if (state && (!best || best.force < state.force)) best = state;
  }
  return best;
}
export function solveBoundary(low, high, valid, iterations = 30) {
  if (valid(high)) return high;
  for (let i = 0; i < iterations; i++) {
    const middle = (low + high) / 2;
    if (valid(middle)) low = middle;
    else high = middle;
  }
  return low;
}
export function shifts(v) {
  const result = [];
  for (let gear = 0; gear < v.gears.length - 1; gear++) {
    const min = speedAt(v, gear + 1, v.idle);
    const max = speedAt(v, gear, v.limit);
    if (min > max) {
      result.push({ gear, speed: max, omega: v.limit, feasible: false, reason: '다음 단 아이들 미만' });
      continue;
    }
    let speed = max;
    if (v.shift !== undefined) speed = clamp(speedAt(v, gear, v.shift), min, max);
    else {
      const difference = u => gearState(v, gear + 1, u, false).force -
        gearState(v, gear, u, false).force;
      // Torque is piecewise linear in road speed. Checking both gears' map knots brackets every crossing.
      const knots = [min, max, ...[gear, gear + 1].flatMap(index =>
        v.engine.map(row => speedAt(v, index, row.omega)).filter(u => u > min && u < max))]
        .sort((a, b) => a - b);
      for (let i = 0; i < knots.length; i++) {
        if (difference(knots[i]) <= 1e-9) continue;
        speed = i ? solveBoundary(knots[i - 1], knots[i], u => difference(u) <= 0) : min;
        break;
      }
    }
    result.push({ gear, speed, omega: engineSpeed(v, gear, speed), feasible: true,
      reason: v.shift !== undefined ? '사용자 설정·기어 범위' : speed === max ? 'RPM 제한' : '다음 단 구동력 우세' });
  }
  return result;
}
export function powerAnalysis(v) {
  const metrics = engineSummary(v);
  const missing = available(v, 'power');
  if (missing.length) return { metrics, missing };
  const theoretical = speedAt(v, v.gears.length - 1, v.limit);
  const gearCurves = v.gears.map((_, gear) => {
    const omegas = [v.idle, ...v.engine.map(row => row.omega).filter(o => o > v.idle && o < v.limit), v.limit];
    return omegas.map(omega => {
      const speed = speedAt(v, gear, omega);
      return { speed, omega, ...gearState(v, gear, speed, false) };
    });
  });
  return { metrics, missing, theoretical, gearCurves, shifts: shifts(v) };
}
