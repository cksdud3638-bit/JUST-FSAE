import { G, clamp } from './units.mjs';
import { available } from './vehicle.mjs';
import { bestGear, solveBoundary } from './drivetrain.mjs';

export function requireFeature(v, feature) {
  const missing = available(v, feature);
  if (missing.length) throw new Error(`입력 필요 · ${missing.join(', ')}`);
}
export function environment(v, speed) {
  const qA = v.rho * v.area * speed ** 2 / 2;
  const down = qA * v.cl;
  return { down, drag: qA * v.cd, rolling: v.crr * (v.total * G + down) };
}
export function loads(v, speed, ax, ay = 0, env = environment(v, speed)) {
  const weight = v.total * G;
  const transfer = (v.total * ax + env.drag) * v.height / v.wheelbase;
  const front = weight * v.front + env.down * (v.aeroFront ?? 0) - transfer;
  const rear = weight + env.down - front;
  let wheels;
  if ([v.trackF, v.trackR, v.rollFront].every(Number.isFinite)) {
    const moment = v.total * ay * v.height;
    const df = moment * v.rollFront / v.trackF;
    const dr = moment * (1 - v.rollFront) / v.trackR;
    wheels = [front / 2 - df, front / 2 + df, rear / 2 - dr, rear / 2 + dr];
  }
  return { front, rear, transfer, wheels, total: weight + env.down };
}
const tolerance = 1e-7;
function axleCapacity(v, normal, lateral) {
  if (normal < -tolerance || Math.abs(lateral) > v.muy * Math.max(0, normal) + tolerance) return -Infinity;
  const transverse = Math.abs(lateral) / v.muy;
  return v.mux * Math.sqrt(Math.max(0, (normal - transverse) * (normal + transverse)));
}
export function contact(v, speed, ay, force, env = environment(v, speed)) {
  const ax = (force - env.drag - env.rolling) / v.total;
  const normal = loads(v, speed, ax, ay, env);
  const lateral = v.total * ay;
  const front = axleCapacity(v, normal.front, lateral * v.front);
  const rear = axleCapacity(v, normal.rear, lateral * (1 - v.front));
  const supported = front >= 0 && rear >= 0 && (!normal.wheels || Math.min(...normal.wheels) >= -tolerance);
  return { normal, front, rear, supported, ax };
}
export function allowable(v, speed, ay, mode, forceCap = Infinity) {
  const env = environment(v, speed);
  if (!contact(v, speed, ay, 0, env).supported) return { force: 0, ax: null, env };
  const braking = mode === 'brake';
  const direction = braking ? -1 : 1;
  const high = Math.min(forceCap, v.mux * (v.total * G + env.down),
    braking ? v.hydraulicLimit ?? Infinity : Infinity);
  const fits = f => {
    const c = contact(v, speed, ay, direction * f, env);
    if (!c.supported) return false;
    if (braking) return f * v.bias <= c.front + tolerance && f * (1 - v.bias) <= c.rear + tolerance;
    if (v.drive === 'RWD') return f <= c.rear + tolerance;
    if (v.drive === 'FWD') return f <= c.front + tolerance;
    return f <= c.front + c.rear + tolerance;
  };
  const force = solveBoundary(0, high, fits, 25);
  return { force, ax: (direction * force - env.drag - env.rolling) / v.total, env };
}
export function lateralLimit(v, speed) {
  const env = environment(v, speed);
  const upper = v.muy * (G + env.down / v.total);
  return solveBoundary(0, upper, ay => contact(v, speed, ay, 0, env).supported, 25);
}
export function accelLimit(v, speed, ay) {
  const gear = bestGear(v, speed);
  return { ...allowable(v, speed, ay, 'drive', gear?.force ?? 0), gear };
}
export function braking(v, speed, ay = 0) {
  const limits = allowable(v, speed, ay, 'brake');
  const c = contact(v, speed, ay, -limits.force, limits.env);
  const uf = c.front > 0 ? limits.force * v.bias / c.front : null;
  const ur = c.rear > 0 ? limits.force * (1 - v.bias) / c.rear : null;
  const locking = limits.ax === null ? '계산 불가' : Math.max(uf, ur) < 0.999 ? '접지 한계 미도달' :
    Math.abs(uf - ur) < 0.002 ? '전·후륜 동시 한계' : uf > ur ? '전륜 먼저' : '후륜 먼저';
  return { ...limits, contact: c, utilizationF: uf, utilizationR: ur, locking };
}
export function stopDistance(v, speed) {
  requireFeature(v, 'dynamics');
  if (!Number.isFinite(speed) || speed < 0) throw new Error('초기 제동 속도를 확인하세요.');
  // Integrate ds = -v dv / a; no reaction time and no brake build-up.
  let distance = 0;
  for (let n = 0; n < 120 && speed > 0; n++) {
    const u = speed * (n + 0.5) / 120;
    const a = braking(v, u).ax;
    if (!(a < 0)) return null;
    distance += u * (speed / 120) / -a;
  }
  return distance;
}
export function dynamicsAnalysis(v, { speed, ax = 0, ay = 0, radius }) {
  requireFeature(v, 'dynamics');
  if (![speed, ax, ay].every(Number.isFinite) || speed < 0 || (radius !== undefined &&
      (!Number.isFinite(radius) || radius <= 0))) throw new Error('속도·가속도·코너 반경을 확인하세요.');
  if (!contact(v, speed, 0, 0).supported) throw new Error('입력 속도에서 축하중 또는 휠 접촉 조건을 만족하지 않습니다.');
  const lateral = lateralLimit(v, speed);
  const normal = loads(v, speed, ax, ay);
  const brake = braking(v, speed);
  const wrench = v.total * ax + brake.env.drag + brake.env.rolling;
  const supported = contact(v, speed, ay, wrench).supported;
  const maxForce = wrench < 0 ? braking(v, speed, ay).force :
    v.drive ? allowable(v, speed, ay, 'drive').force : null;
  const possible = supported && (maxForce === null || Math.abs(wrench) <= maxForce + 0.01);
  let linear;
  if (radius && Number.isFinite(v.cornerF) && Number.isFinite(v.cornerR)) {
    const ayCorner = speed ** 2 / radius;
    if (ayCorner <= Math.min(lateral, 0.4 * G)) {
      const frontSlip = v.total * ayCorner * v.front / v.cornerF;
      const rearSlip = v.total * ayCorner * (1 - v.front) / v.cornerR;
      const gradient = v.total * (v.front / v.cornerF - (1 - v.front) / v.cornerR);
      linear = { frontSlip, rearSlip, gradient, yawRate: speed / radius,
        steer: v.wheelbase / radius + frontSlip - rearSlip,
        sideslip: v.front * v.wheelbase / radius - rearSlip };
    }
  }
  const points = Array.from({ length: 65 }, (_, i) => {
    const y = lateral * (i / 32 - 1);
    const coast = braking(v, speed, y);
    const drive = v.drive ? allowable(v, speed, y, 'drive') : null;
    return { ay: y / G, brake: coast.ax === null ? null : coast.ax / G,
      drive: drive?.ax == null ? null : drive.ax / G };
  });
  const corner = radius ? cornerSpeed(v, 1 / radius, 120) : undefined;
  return { lateral, normal, brake, possible, linear, points, stopping: stopDistance(v, speed),
    cornerSpeed: corner < 120 ? corner : undefined, cornerBeyondRange: corner === 120,
    hydraulicLimit: v.hydraulicLimit };
}
export function cornerSpeed(v, curvature, ceiling) {
  if (Math.abs(curvature) < 1e-10) return ceiling;
  return solveBoundary(0, ceiling,
    speed => speed ** 2 * Math.abs(curvature) <= lateralLimit(v, speed));
}
export function demand(v, speed, ay, ax) {
  const env = environment(v, speed);
  if (Math.abs(ax) < 1e-9 && speed === 0) return { throttle: 0, brake: 0 };
  const force = v.total * ax + env.drag + env.rolling;
  const capacity = force >= 0 ? accelLimit(v, speed, ay).force : braking(v, speed, ay).force;
  const fraction = capacity > 0 ? clamp(Math.abs(force) / capacity, 0, 1) : null;
  return force >= 0 ? { throttle: fraction, brake: 0 } : { throttle: 0, brake: fraction };
}
