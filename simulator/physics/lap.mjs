import { bestGear, speedAt } from './drivetrain.mjs';
import { accelLimit, braking, cornerSpeed, demand, requireFeature } from './dynamics.mjs';
import { number } from './units.mjs';

const delta = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
export function curvature(a, b, c) {
  const cross = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  const divisor = delta(a, b) * delta(b, c) * delta(a, c);
  if (divisor < 1e-9) throw new Error('트랙에서 점이 겹치거나 진행 방향이 즉시 반전됩니다.');
  return 2 * cross / divisor;
}
export function makeTrack(points, closed, step = 3) {
  if (!Array.isArray(points) || points.length < 3 || points.length > 12000 ||
      typeof closed !== 'boolean' || !(step > 0 && step <= 20) || !points.every(p => p &&
        Number.isFinite(p.x) && Number.isFinite(p.y) && Math.max(Math.abs(p.x), Math.abs(p.y)) < 1e8))
    throw new Error('트랙에는 3~12,000개의 유효한 XY 점이 필요합니다.');
  const raw = points.slice();
  if (closed && delta(raw[0], raw.at(-1)) < 0.001) raw.pop();
  if (raw.length < 3) throw new Error('중복을 제외하고 최소 3개 점이 필요합니다.');
  const edgeCount = closed ? raw.length : raw.length - 1;
  const lengths = Array.from({ length: edgeCount }, (_, i) => delta(raw[i], raw[(i + 1) % raw.length]));
  if (lengths.some(x => x < 0.001)) throw new Error('트랙에는 1 mm 이상 간격의 점을 입력하세요.');
  const edges = lengths.reduce((sum, length) => sum + Math.ceil(length / step), 0);
  if (edges > 15000) throw new Error('트랙 계산점이 15,000개를 넘습니다. 좌표를 정리하거나 간격을 늘리세요.');
  const kappas = raw.map((p, i) => {
    if (!closed && (i === 0 || i === raw.length - 1)) return null;
    return curvature(raw[(i + raw.length - 1) % raw.length], p, raw[(i + 1) % raw.length]);
  });
  if (!closed) {
    kappas[0] = kappas[1];
    kappas[kappas.length - 1] = kappas[kappas.length - 2];
  }
  const nodes = [];
  let distance = 0;
  for (let i = 0; i < edgeCount; i++) {
    const j = (i + 1) % raw.length, a = raw[i], b = raw[j];
    const count = Math.ceil(lengths[i] / step), ds = lengths[i] / count;
    for (let n = 0; n < count; n++) {
      const f = n / count;
      nodes.push({ x: a.x + f * (b.x - a.x), y: a.y + f * (b.y - a.y),
        kappa: kappas[i] + f * (kappas[j] - kappas[i]), distance, ds });
      distance += ds;
    }
  }
  if (!closed) nodes.push({ ...raw.at(-1), kappa: kappas.at(-1), distance });
  const warnings = [];
  if (closed) {
    const seam = lengths.at(-1), adjacent = Math.max(lengths[0], lengths.at(-2));
    if (seam > Math.max(5, 3 * adjacent)) warnings.push(`폐곡선 연결 구간이 ${seam.toFixed(1)} m입니다. 좌표 시작점과 끝점을 확인하세요.`);
  }
  if (Math.max(...lengths) > 25) warnings.push('25 m 이상 간격의 원본 점이 있습니다. 곡률이 입력점 밀도에 영향을 받습니다.');
  return { nodes, closed, distance, warnings };
}
export function projectGps(points) {
  if (!points.length || !points.every(p => Number.isFinite(p.lat) && Number.isFinite(p.lon) &&
    Math.abs(p.lat) <= 85 && Math.abs(p.lon) <= 180)) throw new Error('GPS 위도·경도 열과 범위를 확인하세요.');
  const { lat, lon } = points[0];
  const rad = Math.PI / 180, earth = 6371008.8;
  const xy = points.map(p => ({
    x: earth * ((p.lon - lon + 540) % 360 - 180) * rad * Math.cos(lat * rad),
    y: earth * (p.lat - lat) * rad,
  }));
  if (xy.some(p => Math.hypot(p.x, p.y) > 50000)) throw new Error('GPS 변환은 시작점 반경 50 km 이내에서 지원됩니다.');
  return xy;
}
export function trackFromSegments(segments) {
  if (!segments.length || segments.length > 1000) throw new Error('트랙 구간은 1~1,000개 입력하세요.');
  const points = [{ x: 0, y: 0 }];
  let x = 0, y = 0, heading = 0;
  for (const segment of segments) {
    const length = number(segment.length_m);
    const radius = number(segment.radius_m);
    const angle = number(segment.angle_deg) * Math.PI / 180;
    if (segment.type === 'straight' && length > 0) {
      const count = Math.max(2, Math.ceil(length / 2));
      if (count + points.length > 12000) throw new Error('트랙 구간의 계산점이 12,000개를 넘습니다.');
      for (let i = 1; i <= count; i++) points.push({
        x: x + length * i / count * Math.cos(heading), y: y + length * i / count * Math.sin(heading),
      });
      ({ x, y } = points.at(-1));
    } else if (segment.type === 'arc' && radius > 0 && angle !== 0 && Math.abs(angle) <= 2 * Math.PI) {
      const count = Math.max(3, Math.ceil(Math.abs(angle) * radius / 2), Math.ceil(Math.abs(angle) / 0.08));
      if (count + points.length > 12000) throw new Error('트랙 구간의 계산점이 12,000개를 넘습니다.');
      const r = Math.sign(angle) * radius;
      for (let i = 1; i <= count; i++) {
        const theta = heading + i * angle / count;
        points.push({ x: x + r * (Math.sin(theta) - Math.sin(heading)),
          y: y - r * (Math.cos(theta) - Math.cos(heading)) });
      }
      ({ x, y } = points.at(-1));
      heading += angle;
    } else throw new Error('구간은 straight + length_m 또는 arc + radius_m + 부호가 있는 angle_deg입니다.');
  }
  return points;
}
export function exampleTrack() {
  return { name: '예제 · 60 m 직선 오벌', source: 'example', closed: true, step: 3, start: 0,
    points: trackFromSegments([
      { type: 'straight', length_m: 60 }, { type: 'arc', radius_m: 18, angle_deg: 180 },
      { type: 'straight', length_m: 60 }, { type: 'arc', radius_m: 18, angle_deg: 180 },
    ]) };
}
export function simulateLap(v, track, { start = 0 } = {}) {
  requireFeature(v, 'lap');
  const { nodes, closed } = track;
  const count = nodes.length, edges = closed ? count : count - 1;
  const ceiling = speedAt(v, v.gears.length - 1, v.limit);
  if (!(ceiling > 0) || !Number.isFinite(ceiling) || !Number.isFinite(start) || start < 0)
    throw new Error('트랙 시작 속도와 최종 기어 속도 범위를 확인하세요.');
  const kappas = Array.from({ length: edges }, (_, i) => {
    const a = nodes[i].kappa, b = nodes[(i + 1) % count].kappa;
    return Math.abs(a) >= Math.abs(b) ? a : b;
  });
  const limits = nodes.map((_, i) => cornerSpeed(v,
    Math.max(Math.abs(kappas[i] ?? 0), Math.abs(kappas[i ? i - 1 : closed ? edges - 1 : edges] ?? 0)), ceiling));
  const speeds = limits.slice();
  if (!closed) {
    if (start > limits[0] + 1e-7) throw new Error('시작 속도가 첫 구간 코너링 한계를 넘습니다.');
    speeds[0] = start;
  }
  const acceleration = (i, u) => accelLimit(v, u, u ** 2 * kappas[i]).ax;
  const deceleration = (i, u) => braking(v, u, u ** 2 * kappas[i]).ax;
  const safeSquareRoot = value => Math.sqrt(Math.max(0, value));
  let converged = false, iterations = 0;
  for (; iterations < 70; iterations++) {
    let change = 0;
    for (let i = 0; i < edges; i++) {
      const j = (i + 1) % count;
      const ax = acceleration(i, speeds[i]);
      if (ax === null) throw new Error(`가속 계산 중 타이어 한계를 벗어났습니다. 구간 ${i + 1}`);
      const possible = safeSquareRoot(speeds[i] ** 2 + 2 * ax * nodes[i].ds);
      change = Math.max(change, speeds[j] - possible);
      speeds[j] = Math.min(speeds[j], possible);
    }
    for (let i = edges - 1; i >= 0; i--) {
      const j = (i + 1) % count;
      const ax = deceleration(i, speeds[j]);
      if (ax === null) throw new Error(`제동 계산 중 타이어 한계를 벗어났습니다. 구간 ${i + 1}`);
      const possible = safeSquareRoot(speeds[j] ** 2 - 2 * ax * nodes[i].ds);
      if (!closed && i === 0 && start > possible + 0.0001) throw new Error('첫 제동 구간에 필요한 감속이 불가능합니다. 시작 속도를 낮추세요.');
      change = Math.max(change, speeds[i] - possible);
      speeds[i] = Math.min(speeds[i], possible);
    }
    if (change < 1e-5) { converged = true; break; }
  }
  if (!converged) throw new Error('70회 반복 후 속도 프로파일이 수렴하지 않았습니다.');
  let time = 0;
  const trace = [];
  for (let i = 0; i < edges; i++) {
    const j = (i + 1) % count;
    const { ds } = nodes[i], u = speeds[i], next = speeds[j];
    if (!(u + next > 1e-5)) throw new Error(`구간 ${i + 1}의 주행 속도가 0입니다. 구동력과 트랙 입력을 확인하세요.`);
    const ax = (next ** 2 - u ** 2) / (2 * ds);
    const aMax = acceleration(i, u), aMin = deceleration(i, next);
    if (ax > aMax + 0.015 || ax < aMin - 0.015)
      throw new Error(`구간 ${i + 1} 힘 검증에 실패했습니다. 계산 간격을 줄이세요.`);
    const gear = bestGear(v, u);
    const atEnd = ax < 0;
    const demandSpeed = atEnd ? next : u;
    const controls = demand(v, demandSpeed, demandSpeed ** 2 * kappas[i], ax);
    trace.push({ ...nodes[i], time, speed: u, cornerLimit: limits[i], ax, ay: u ** 2 * kappas[i],
      curvature: kappas[i], gear: gear ? gear.gear + 1 : null, omega: gear?.omega ?? null, ...controls });
    time += 2 * ds / (u + next);
  }
  const finish = closed ? nodes[0] : nodes.at(-1), finishSpeed = closed ? speeds[0] : speeds.at(-1);
  const gear = bestGear(v, finishSpeed);
  trace.push({ ...finish, distance: track.distance, time, speed: finishSpeed,
    cornerLimit: closed ? limits[0] : limits.at(-1),
    gear: gear ? gear.gear + 1 : null, omega: gear?.omega ?? null });
  if (!Number.isFinite(time) || time <= 0) throw new Error('랩타임을 계산할 수 없습니다.');
  return { time, top: Math.max(...speeds), average: track.distance / time, distance: track.distance,
    trace, iterations: iterations + 1, warnings: track.warnings };
}
