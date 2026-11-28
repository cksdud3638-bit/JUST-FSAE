const add = (a, b) => a.map((v, i) => v + b[i]);
const sub = (a, b) => a.map((v, i) => v - b[i]);
const mul = (a, k) => a.map(v => v * k);
const dot = (a, b) => a.reduce((sum, v, i) => sum + v * b[i], 0);
const cross = ([x, y, z], [u, v, w]) => [y * w - z * v, z * u - x * w, x * v - y * u];
const norm = a => Math.hypot(...a);
const unit = a => {
  const size = norm(a);
  if (size < 1e-7) throw new Error('서스펜션 축을 정의하는 점이 겹칩니다.');
  return mul(a, 1 / size);
};
function rotate(vector, axis, angle) {
  const c = Math.cos(angle), s = Math.sin(angle);
  return add(add(mul(vector, c), mul(cross(axis, vector), s)), mul(axis, dot(axis, vector) * (1 - c)));
}
function gaussian(matrix, values) {
  const a = matrix.map((row, i) => [...row, values[i]]);
  const n = a.length;
  for (let i = 0; i < n; i++) {
    let best = i;
    for (let j = i + 1; j < n; j++) if (Math.abs(a[j][i]) > Math.abs(a[best][i])) best = j;
    [a[i], a[best]] = [a[best], a[i]];
    if (Math.abs(a[i][i]) < 1e-8) throw new Error('서스펜션 구속조건의 자코비안이 특이합니다.');
    for (let j = i + 1; j < n; j++) {
      const f = a[j][i] / a[i][i];
      for (let k = i; k <= n; k++) a[j][k] -= f * a[i][k];
    }
  }
  const result = values.map(() => 0);
  for (let i = n - 1; i >= 0; i--) {
    let value = a[i][n];
    for (let j = i + 1; j < n; j++) value -= a[i][j] * result[j];
    result[i] = value / a[i][i];
  }
  return result;
}
function solve(residual, guess) {
  let state = guess;
  for (let iteration = 0; iteration < 45; iteration++) {
    const error = residual(state);
    const size = norm(error);
    const h = 1e-6;
    const columns = state.map((_, i) => {
      const plus = state.slice(), minus = state.slice();
      plus[i] += h; minus[i] -= h;
      return mul(sub(residual(plus), residual(minus)), 0.5 / h);
    });
    const jacobian = error.map((_, i) => columns.map(c => c[i]));
    const step = gaussian(jacobian, mul(error, -1));
    if (size < 1e-8) return state;
    let improved = false;
    for (let scale = 1; scale >= 1 / 128; scale /= 2) {
      const next = add(state, mul(step, scale));
      if (norm(residual(next)) < size) { state = next; improved = true; break; }
    }
    if (!improved) break;
  }
  throw new Error('서스펜션 구속조건이 수렴하지 않았습니다. 하드포인트 또는 입력 이동량을 확인하세요.');
}
export const requiredPoints = ['upper_front', 'upper_rear', 'upper_ball', 'lower_front', 'lower_rear', 'lower_ball',
  'rack', 'steer_ball', 'wheel', 'wheel_axis'];
export const rodPoints = ['rod_upright', 'rocker_axis_a', 'rocker_axis_b', 'rocker_rod', 'rocker_damper', 'damper_body'];
const baseLinks = [['upper_front', 'upper_ball'], ['upper_rear', 'upper_ball'], ['lower_front', 'lower_ball'],
  ['lower_rear', 'lower_ball'], ['rack', 'steer_ball']];
const rodLinks = [['rod_upright', 'rocker_rod'], ['rocker_axis_a', 'rocker_axis_b'],
  ['rocker_axis_a', 'rocker_rod'], ['rocker_axis_a', 'rocker_damper'], ['rocker_damper', 'damper_body']];
const lengthOf = (p, a, b) => norm(sub(p[a], p[b]));

export function solveSuspension(points, { bump = 0, rack = 0, radius, spring } = {}) {
  if (!Number.isFinite(bump) || !Number.isFinite(rack) || Math.abs(bump) > 0.25 || Math.abs(rack) > 0.15)
    throw new Error('휠 트래블 ±250 mm와 랙 이동 ±150 mm 범위를 확인하세요.');
  const hasRod = rodPoints.some(name => name in points);
  const needed = [...requiredPoints, ...(hasRod ? rodPoints : [])];
  if (!needed.every(name => Array.isArray(points[name]) && points[name].length === 3 &&
      points[name].every(x => Number.isFinite(x) && Math.abs(x) <= 10)))
    throw new Error('필수 하드포인트의 이름과 XYZ 좌표를 확인하세요.');
  const pivot = points.wheel;
  const axis = hasRod && unit(sub(points.rocker_axis_b, points.rocker_axis_a));
  const links = [...baseLinks, ...(hasRod ? rodLinks : []), ['upper_ball', 'lower_ball'], ['wheel', 'wheel_axis']];
  if (links.some(([a, b]) => lengthOf(points, a, b) < 1e-5)) throw new Error('링크 길이가 0에 가깝습니다.');
  const constraints = hasRod ? [...baseLinks, rodLinks[0]] : baseLinks;
  const lengths = constraints.map(([a, b]) => lengthOf(points, a, b));
  const upright = ['upper_ball', 'lower_ball', 'steer_ball', 'wheel', 'wheel_axis', ...(hasRod ? ['rod_upright'] : [])];
  const pose = ([dx, dy, rx, ry, rz, arm], dz, dr) => {
    const p = { ...points, rack: add(points.rack, [0, dr, 0]) };
    for (const key of upright) {
      let v = sub(points[key], pivot);
      v = rotate(rotate(rotate(v, [1, 0, 0], rx), [0, 1, 0], ry), [0, 0, 1], rz);
      p[key] = add(add(v, pivot), [dx, dy, dz]);
    }
    if (hasRod) for (const key of ['rocker_rod', 'rocker_damper']) {
      const origin = points.rocker_axis_a;
      p[key] = add(origin, rotate(sub(points[key], origin), axis, arm));
    }
    return p;
  };
  const solveAt = (state, dz, dr) => solve(guess => {
    const p = pose(guess, dz, dr);
    return constraints.map(([a, b], i) => lengthOf(p, a, b) - lengths[i]);
  }, state);
  let state = constraints.map(() => 0);
  const passes = Math.max(1, Math.ceil(Math.max(Math.abs(bump), Math.abs(rack)) / 0.005));
  for (let i = 1; i <= passes; i++) state = solveAt(state, bump * i / passes, rack * i / passes);
  const p = pose(state, bump, rack);
  const wheelAxis = unit(sub(p.wheel_axis, p.wheel));
  if (wheelAxis[1] <= 0) throw new Error('wheel_axis는 바퀴의 바깥쪽 방향이어야 합니다.');
  const steer = sub(p.upper_ball, p.lower_ball);
  if (steer[2] <= 1e-6) throw new Error('어퍼 볼조인트가 로어 볼조인트보다 위에 있어야 합니다.');
  const camber = Math.atan2(-wheelAxis[2], Math.hypot(wheelAxis[0], wheelAxis[1]));
  const toe = Math.atan2(wheelAxis[0], wheelAxis[1]);
  const caster = Math.atan2(-steer[0], steer[2]), kpi = Math.atan2(-steer[1], steer[2]);
  let scrub;
  if (radius > 0) {
    const ground = points.wheel[2] - radius;
    const contactY = p.wheel[1] + wheelAxis[2] * (p.wheel[2] - ground) / wheelAxis[1];
    const steeringY = p.lower_ball[1] + (ground - p.lower_ball[2]) * steer[1] / steer[2];
    scrub = contactY - steeringY;
  }
  let motion, wheelRate;
  if (hasRod) {
    const damperLength = q => lengthOf(q, 'rocker_damper', 'damper_body');
    const h = 0.0001;
    motion = (damperLength(pose(solveAt(state, bump - h, rack), bump - h, rack)) -
      damperLength(pose(solveAt(state, bump + h, rack), bump + h, rack))) / (2 * h);
    if (spring > 0) wheelRate = spring * motion ** 2;
  }
  const residual = Math.max(...constraints.map(([a, b], i) => Math.abs(lengthOf(p, a, b) - lengths[i])));
  return { points: p, links, camber, toe, caster, kpi, scrub, motion, wheelRate, residual };
}

export const exampleHardpoints = `name,x,y,z
upper_front,135,270,340
upper_rear,-125,270,330
upper_ball,-20,572,358
lower_front,155,265,130
lower_rear,-140,267,126
lower_ball,0,600,146
rack,-115,310,183
steer_ball,-120,579,169
wheel,0,650,230
wheel_axis,0,750,230
rod_upright,32,571,176
rocker_axis_a,0,270,420
rocker_axis_b,85,270,420
rocker_rod,25,375,490
rocker_damper,25,283,480
damper_body,25,110,410
`;
