import { prepareVehicle } from './vehicle.mjs';
import { topSpeed, straightLine } from './performance.mjs';
import { dynamicsAnalysis } from './dynamics.mjs';
import { simulateLap } from './lap.mjs';

export const dimensions = {
  mass: ['차량 자체 질량', 'kg'], engineScale: ['토크·출력 곡선 배율', '%'],
  final: ['최종 감속비', ''], driverTeeth: ['드라이브 스프로킷 잇수', ''],
  drivenTeeth: ['드리븐 스프로킷 잇수', ''], height: ['CG 높이', 'mm'],
  front: ['전륜 정적 하중 비율', '%'], mux: ['종방향 마찰계수', ''],
  muy: ['횡방향 마찰계수', ''], cd: ['항력계수', ''],
  cl: ['다운포스계수', ''], bias: ['전륜 브레이크 바이어스', '%'],
};
export const objectives = {
  lap: ['랩타임', 's', 'min'], time75: ['75 m 가속', 's', 'min'], time100: ['0–100 km/h', 's', 'min'],
  top: ['최고 속도', 'km/h', 'max'], stopping: ['100 km/h 제동거리', 'm', 'min'],
  lateral: ['60 km/h 횡가속도', 'G', 'max'],
};
export function metric(v, target, track, start) {
  switch (target) {
    case 'lap': if (!track) throw new Error('랩타임 비교에 사용할 트랙을 저장하세요.'); return simulateLap(v, track, { start }).time;
    case 'time75': case 'time100': return straightLine(v)[target];
    case 'top': return topSpeed(v);
    case 'stopping': return dynamicsAnalysis(v, { speed: 100 / 3.6 }).stopping;
    case 'lateral': return dynamicsAnalysis(v, { speed: 60 / 3.6 }).lateral;
    default: throw new Error('목적함수를 확인하세요.');
  }
}
export function sweep(vehicle, options, track, start) {
  const { variable, min, max, steps, target, constraint, floor, ceiling } = options;
  if (!Object.hasOwn(dimensions, variable) || !Object.hasOwn(objectives, target) ||
      !Number.isFinite(min) || !Number.isFinite(max) || min >= max ||
      !Number.isInteger(steps) || steps < 2 || steps > 25 ||
      (constraint && (!Object.hasOwn(objectives, constraint) ||
        (floor != null && !Number.isFinite(floor)) || (ceiling != null && !Number.isFinite(ceiling)) ||
        (floor != null && ceiling != null && floor > ceiling))))
    throw new Error('설계변수 범위, 제약조건과 계산점 수(2~25)를 확인하세요.');
  const countIsInteger = variable.endsWith('Teeth');
  if (countIsInteger && (!Number.isInteger(min) || !Number.isInteger(max)))
    throw new Error('스프로킷 잇수의 상한과 하한은 정수여야 합니다.');
  const values = Array.from({ length: steps }, (_, i) => min + (max - min) * i / (steps - 1));
  const rows = [...new Set(countIsInteger ? values.map(Math.round) : values)].map(x => {
    const model = structuredClone(vehicle);
    if (variable === 'engineScale') model.engine = model.engine.map(row => ({ ...row, torque: x > 0 ? x * row.torque : NaN }));
    else {
      model.params[variable] = x;
      if (variable === 'front') delete model.params.cgX;
      if (variable === 'final') { delete model.params.driverTeeth; delete model.params.drivenTeeth; }
      if (countIsInteger) delete model.params.final;
    }
    try {
      const v = prepareVehicle(model);
      const constraintValue = constraint && metric(v, constraint, track, start);
      if (constraint && (!Number.isFinite(constraintValue) || (floor != null && constraintValue < floor) ||
        (ceiling != null && constraintValue > ceiling)))
        return { x, error: '제약 불충족', value: null };
      const value = metric(v, target, track, start);
      return Number.isFinite(value) ? { x, value } : { x, error: '목표 미도달', value: null };
    } catch (error) { return { x, error: error.message, value: null }; }
  });
  const ordered = rows.filter(row => Number.isFinite(row.value));
  const sign = objectives[target][2] === 'min' ? 1 : -1;
  const best = ordered.sort((a, b) => sign * (a.value - b.value))[0];
  return { rows, best };
}
