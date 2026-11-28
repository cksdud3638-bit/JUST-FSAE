import { factors, toSI, fromSI, number } from './units.mjs';

// Display units and editable fields. An asterisk is shown in the form for core model inputs.
export const groups = [
  ['차량 제원', [
    ['mass', '차량 자체 질량', 'kg', 'positive', true], ['driver', '드라이버 질량', 'kg', 'nonnegative', true],
    ['front', '전륜 정적 하중 비율', '%', 'fractionOpen', true],
    ['cgX', 'CG X · 전륜 축 기준 뒤쪽', 'mm m', 'positive'], ['cgY', 'CG Y · 중앙선 기준 좌측', 'mm m', 'signed'],
    ['height', 'CG Z · 지면 기준 높이', 'mm m', 'nonnegative', true],
    ['wheelbase', '휠베이스', 'mm m', 'positive', true], ['trackF', '전륜 트레드', 'mm m', 'positive'],
    ['trackR', '후륜 트레드', 'mm m', 'positive'], ['ix', '관성모멘트 Iₓ', 'kg·m²', 'positive'],
    ['iy', '관성모멘트 Iᵧ', 'kg·m²', 'positive'], ['iz', '관성모멘트 I𝓏', 'kg·m²', 'positive'],
    ['drive', '구동 방식', 'RWD FWD AWD', 'select', true],
  ]],
  ['파워트레인', [
    ['engine', '엔진', '', 'text'], ['displacement', '배기량', 'cc', 'positive'],
    ['idle', '아이들 RPM', 'RPM', 'positive', true], ['limit', '최대 RPM', 'RPM', 'positive', true],
    ['launch', '출발 RPM · 비우면 아이들', 'RPM', 'positive'], ['shift', '변속 RPM · 비우면 자동', 'RPM', 'positive'],
    ['primary', '1차 감속비', '', 'positive', true], ['gears', '기어비 · 1단부터 쉼표로 구분', '', 'gears', true],
    ['final', '최종 감속비 · 비우면 잇수로 계산', '', 'positive', true],
    ['driverTeeth', '드라이브 스프로킷 잇수', '', 'integer'], ['drivenTeeth', '드리븐 스프로킷 잇수', '', 'integer'],
    ['efficiency', '구동계 효율', '%', 'fractionPositive', true], ['shiftTime', '변속 동력 단절 시간', 's ms', 'nonnegative', true],
  ]],
  ['타이어', [
    ['tire', '타이어 규격', '', 'text'], ['diameter', '타이어 외경', 'mm m', 'positive'],
    ['radius', '타이어 유효 구름 반경', 'mm m', 'positive', true],
    ['mux', '종방향 마찰계수 μₓ', '', 'positive', true], ['muy', '횡방향 마찰계수 μᵧ', '', 'positive', true],
    ['crr', '구름저항계수 Cᵣᵣ', '', 'nonnegative', true], ['cornerF', '전륜 축 코너링 강성', 'N/rad', 'positive'],
    ['cornerR', '후륜 축 코너링 강성', 'N/rad', 'positive'],
    ['tireLoad', '수직하중별 타이어 특성 기록', '', 'notes'], ['tireSlipAngle', '슬립각별 횡력 기록', '', 'notes'],
    ['tireSlipRatio', '슬립률별 종력 기록', '', 'notes'],
  ]],
  ['현가장치', [
    ['springF', '전륜 스프링 강성', 'N/mm lb/in', 'positive'], ['springR', '후륜 스프링 강성', 'N/mm lb/in', 'positive'],
    ['motionF', '전륜 모션 레이시오 · 댐퍼/휠', '', 'positive'], ['motionR', '후륜 모션 레이시오 · 댐퍼/휠', '', 'positive'],
    ['damping', '댐퍼 특성 기록', '', 'notes'],
    ['camber', '캠버', 'deg rad', 'signed'], ['caster', '캐스터', 'deg rad', 'signed'],
    ['toe', '토', 'deg rad', 'signed'], ['kpi', '킹핀 경사각', 'deg rad', 'signed'],
    ['rollCenterF', '전륜 롤센터 높이', 'mm m', 'signed'], ['rollCenterR', '후륜 롤센터 높이', 'mm m', 'signed'],
    ['arbF', '전륜 안티롤바 강성', 'N·m/rad', 'nonnegative'], ['arbR', '후륜 안티롤바 강성', 'N·m/rad', 'nonnegative'],
    ['rollFront', '전륜 횡하중 이동 모멘트 비율 · 입력 가정', '%', 'fraction'],
    ['travel', '휠 트래블', 'mm m', 'nonnegative'], ['hardpoints', '하드포인트 CSV · name,x,y,z (mm)', '', 'notes'],
  ]],
  ['공력 특성', [
    ['cd', '항력계수 Cᴅ', '', 'nonnegative', true], ['cl', '다운포스계수 · 아래 방향 양수', '', 'nonnegative', true],
    ['area', '기준 면적', 'm²', 'positive', true], ['rho', '공기 밀도', 'kg/m³', 'positive', true],
    ['aeroFront', '전륜 다운포스 비율', '%', 'fraction'], ['aeroX', '공력 중심 X · 전륜 축 기준 뒤쪽', 'mm m', 'nonnegative'],
    ['aeroY', '공력 중심 Y · 중앙선 기준 좌측', 'mm m', 'signed'], ['aeroZ', '공력 중심 Z · 지면 기준', 'mm m', 'signed'],
  ]],
  ['제동 시스템', [
    ['bias', '전륜 브레이크 바이어스', '%', 'fraction', true], ['brakeMax', '최대 제동력 · 앞뒤 합계', 'N', 'positive'],
    ['rotorF', '전륜 디스크 유효 반경', 'mm m', 'positive'], ['rotorR', '후륜 디스크 유효 반경', 'mm m', 'positive'],
    ['pistonF', '전륜 캘리퍼 유효 면적 · 양 패드 합산', 'mm²', 'positive'],
    ['pistonR', '후륜 캘리퍼 유효 면적 · 양 패드 합산', 'mm²', 'positive'],
    ['master', '마스터 실린더 직경', 'mm m', 'positive'], ['pedal', '페달비', '', 'positive'],
    ['pedalForce', '페달 입력 힘 · 단일 마스터 가정', 'N', 'positive'],
    ['pad', '브레이크 패드 마찰계수', '', 'positive'], ['pressure', '공급 가능 제동압', 'bar kPa', 'positive'],
  ]],
];
export const fields = new Map(groups.flatMap(([, list]) => list).map(field => [field[0], field]));
const applied = new Set(('mass driver front cgX height wheelbase trackF trackR drive idle limit launch shift primary gears final driverTeeth drivenTeeth efficiency shiftTime radius mux muy crr cornerF cornerR springF springR motionF motionR rollFront travel hardpoints cd cl area rho aeroFront aeroX bias brakeMax rotorF rotorR pistonF pistonR master pedal pedalForce pad pressure').split(' '));
export const fieldApplied = key => applied.has(key);
const isSupported = value => Number.isFinite(value) && Math.abs(value) <= 1e9;
const checks = {
  positive: n => n > 0, nonnegative: n => n >= 0, signed: () => true,
  fraction: n => n >= 0 && n <= 1, fractionOpen: n => n > 0 && n < 1,
  fractionPositive: n => n > 0 && n <= 1, integer: n => Number.isInteger(n) && n >= 3 && n <= 500,
};
export function readField(field, raw, unit) {
  if (raw === '' || raw == null) return undefined;
  const [, label, units, type] = field;
  if (type === 'text' || type === 'notes') return String(raw).slice(0, type === 'text' ? 180 : 30000);
  if (type === 'select') {
    if (units.split(' ').includes(raw)) return raw;
  } else if (type === 'gears') {
    const ratios = String(raw).split(',').map(number);
    if (validGears(ratios)) return ratios;
  } else if (unit in factors && units.split(' ').includes(unit)) {
    const value = toSI(raw, unit);
    if (isSupported(value) && checks[type](value)) return value;
  }
  throw new Error(`${label} 입력 범위를 확인하세요.`);
}
function validGears(values) {
  return Array.isArray(values) && values.length >= 1 && values.length <= 12 &&
    values.every((x, i) => Number.isFinite(x) && x >= 0.1 && x <= 30 && (!i || x < values[i - 1]));
}
export function newVehicle(name = 'JUST · 신규 차량') {
  return { name, season: '', source: 'unverified', notes: '', params: {},
    engine: [] };
}
export function sanitizeVehicle(input) {
  if (!input || typeof input !== 'object' || typeof input.name !== 'string' || !input.name.trim() ||
      !input.params || typeof input.params !== 'object' || Array.isArray(input.params))
    throw new Error('차량 JSON 형식을 확인하세요.');
  const vehicle = newVehicle(input.name.trim().slice(0, 100));
  vehicle.season = String(input.season ?? '').slice(0, 20);
  vehicle.notes = String(input.notes ?? '').slice(0, 2000);
  vehicle.source = ['example', 'measured', 'unverified'].includes(input.source) ? input.source : 'unverified';
  for (const [key, field] of fields) {
    const value = Object.hasOwn(input.params, key) ? input.params[key] : undefined;
    if (value == null) continue;
    const type = field[3];
    if (type === 'text' || type === 'notes' || type === 'select')
      vehicle.params[key] = readField(field, value, '');
    else if (type === 'gears' && validGears(value)) vehicle.params[key] = [...value];
    else if (isSupported(value) && checks[type]?.(value)) vehicle.params[key] = value;
    else throw new Error(`${field[1]}의 SI 값을 확인하세요.`);
  }
  vehicle.engine = validateEngine(input.engine ?? []);
  return vehicle;
}
export function validateEngine(rows) {
  if (!Array.isArray(rows) || rows.length > 5000 || !rows.every((row, i) =>
    row && Number.isFinite(row.omega) && row.omega > 0 && row.omega <= toSI(40000, 'RPM') &&
    Number.isFinite(row.torque) && row.torque >= 0 && row.torque <= 1e6 && Number.isFinite(row.torque * row.omega) &&
    (!i || rows[i - 1].omega < row.omega))) throw new Error('엔진 표의 오름차순 RPM과 0 이상의 토크를 확인하세요.');
  return rows.map(({ omega, torque }) => ({ omega, torque }));
}
const finite = Number.isFinite;
export function prepareVehicle(vehicle) {
  const { params, engine } = sanitizeVehicle(vehicle);
  const v = { ...params, engine, warnings: [] };
  if (finite(v.mass) && finite(v.driver)) v.total = v.mass + v.driver;
  if (finite(v.wheelbase)) {
    if (finite(v.cgX)) {
      if (v.cgX >= v.wheelbase) throw new Error('CG X는 전후륜 축 사이에 있어야 합니다.');
      const front = 1 - v.cgX / v.wheelbase;
      if (finite(v.front) && Math.abs(front - v.front) > 0.005)
        throw new Error('CG X와 전륜 정적 하중 비율이 일치하지 않습니다.');
      v.front ??= front;
    }
    if (finite(v.aeroX)) {
      if (v.aeroX > v.wheelbase) throw new Error('공력 중심 X는 전후륜 축 사이에 있어야 합니다.');
      const aeroFront = 1 - v.aeroX / v.wheelbase;
      if (finite(v.aeroFront) && Math.abs(aeroFront - v.aeroFront) > 0.005)
        throw new Error('공력 중심 X와 전륜 다운포스 비율이 일치하지 않습니다.');
      v.aeroFront ??= aeroFront;
    }
  }
  if (finite(v.driverTeeth) && finite(v.drivenTeeth)) {
    const ratio = v.drivenTeeth / v.driverTeeth;
    if (finite(v.final) && Math.abs(ratio - v.final) > 0.005)
      throw new Error('최종 감속비와 스프로킷 잇수의 비율이 일치하지 않습니다.');
    v.final ??= ratio;
  }
  for (const key of ['primary', 'final']) {
    if (finite(v[key]) && (v[key] < 0.1 || v[key] > 30)) throw new Error('감속비 범위는 0.1~30입니다.');
  }
  v.launch ??= v.idle;
  if (finite(v.idle) && finite(v.limit)) {
    if (v.idle >= v.limit || v.limit > toSI(40000, 'RPM'))
      throw new Error('아이들 RPM은 최대 RPM보다 낮아야 합니다. 최대 허용치는 40,000 RPM입니다.');
    for (const key of ['launch', 'shift']) {
      if (finite(v[key]) && (v[key] < v.idle || v[key] > v.limit))
        throw new Error('출발 및 변속 RPM을 아이들~최대 RPM 범위 안으로 설정하세요.');
    }
  }
  if (engine.length >= 2 && finite(v.idle) && finite(v.limit) &&
      (engine[0].omega > v.idle + 1e-8 || engine.at(-1).omega < v.limit - 1e-8))
    v.warnings.push('엔진 표의 범위가 아이들~최대 RPM을 모두 포함해야 구동 성능을 계산할 수 있습니다.');
  if (finite(v.cgY) && v.cgY !== 0) v.warnings.push('현재 축하중 모델은 횡방향 CG 오프셋을 사용하지 않습니다.');
  if (finite(v.brakeMax)) v.hydraulicLimit = v.brakeMax;
  const pressure = v.pressure ?? (finite(v.pedalForce) && finite(v.pedal) && finite(v.master)
    ? v.pedalForce * v.pedal / (Math.PI * v.master ** 2 / 4) : undefined);
  if ([pressure, v.pad, v.radius, v.rotorF, v.rotorR, v.pistonF, v.pistonR, v.bias].every(finite)) {
    const capacity = axle => 2 * pressure * v.pad * v['rotor' + axle] * v['piston' + axle] / v.radius;
    const hydraulic = Math.min(v.bias ? capacity('F') / v.bias : Infinity,
      v.bias < 1 ? capacity('R') / (1 - v.bias) : Infinity);
    v.hydraulicLimit = Math.min(v.hydraulicLimit ?? Infinity, hydraulic);
  }
  return v;
}
export function available(v, feature) {
  const base = ['total', 'front', 'height', 'wheelbase', 'cd', 'cl', 'area', 'rho', 'crr'];
  const engineInput = ['idle', 'limit', 'primary', 'final', 'efficiency', 'radius'];
  const contact = [...base, 'mux', 'muy', ...(v.cl > 0 ? ['aeroFront'] : [])];
  const keys = {
    power: engineInput, dynamics: [...contact, 'bias'],
    top: [...contact, ...engineInput], straight: [...contact, ...engineInput, 'shiftTime'],
    performance: [...contact, ...engineInput, 'shiftTime'], lap: [...contact, ...engineInput, 'bias'],
  }[feature];
  const missing = keys.filter(key => !finite(v[key])).map(key =>
    key === 'total' ? '차량·드라이버 질량' : fields.get(key)?.[1] ?? key);
  if (feature !== 'dynamics') {
    if (!v.gears?.length) missing.push('기어비');
    if (v.engine.length < 2) missing.push('엔진 데이터 2행 이상');
    else if (v.warnings.some(warning => warning.startsWith('엔진 표'))) missing.push('아이들~최대 RPM 엔진 데이터');
  }
  if (['top', 'straight', 'performance', 'lap'].includes(feature) && !v.drive) missing.push('구동 방식');
  return missing;
}
export function engineSummary(v) {
  if (!v.engine.length) return {};
  return { power: Math.max(...v.engine.map(row => row.omega * row.torque)),
    torque: Math.max(...v.engine.map(row => row.torque)) };
}
export function exampleVehicle() {
  const vehicle = newVehicle('예제 · FS 내연기관');
  vehicle.season = 'DEMO';
  vehicle.source = 'example';
  vehicle.notes = '검증과 사용법 예시용 가상 데이터. 순정 CBR600RR 및 JUST 실측 성능과 무관합니다.';
  vehicle.params = {
    mass: 225, driver: 85, front: 0.46, height: 0.29, wheelbase: 1.58, trackF: 1.22,
    trackR: 1.19, drive: 'RWD', engine: '예제 · 599 cc + 흡기 리스트릭터', displacement: 0.000599,
    idle: toSI(2000, 'RPM'), limit: toSI(12000, 'RPM'), launch: toSI(4500, 'RPM'),
    primary: 2.1, gears: [2.75, 2.0, 1.55, 1.27, 1.1, 0.96], driverTeeth: 14, drivenTeeth: 45,
    efficiency: 0.9, shiftTime: 0.09, radius: 0.228, mux: 1.35, muy: 1.45, crr: 0.016,
    cornerF: 43000, cornerR: 48000, springF: toSI(450, 'lb/in'), springR: toSI(300, 'lb/in'),
    motionF: 0.86, motionR: 0.9, rollFront: 0.52, cd: 0.93, cl: 0.65, area: 0.98,
    rho: 1.225, aeroFront: 0.47, bias: 0.62,
  };
  vehicle.engine = [[2000, 20], [4000, 31], [6000, 41], [8000, 44], [10000, 39], [12000, 29]]
    .map(([rpm, torque]) => ({ omega: toSI(rpm, 'RPM'), torque }));
  return vehicle;
}
export const displayField = (value, unit) => Number.isFinite(value) ? Number(fromSI(value, unit).toPrecision(12)) : value ?? '';
