import { toSI, number, fromSI } from './physics/units.mjs';
import { validateEngine } from './physics/vehicle.mjs';
import { projectGps, trackFromSegments } from './physics/lap.mjs';

export function parseCSV(input, maxRows = 120000) {
  const source = String(input).replace(/^\uFEFF/, '');
  if (source.length > 15_000_000) throw new Error('CSV 최대 크기는 15 MB입니다.');
  const rows = [];
  let row = [], cell = '', quoted = false, closedQuote = false;
  function field() { row.push(cell.trim()); cell = ''; closedQuote = false; }
  function line() {
    field();
    if (row.some(Boolean)) rows.push(row);
    if (rows.length > maxRows + 1) throw new Error(`CSV 데이터 최대 ${maxRows}행을 지원합니다.`);
    row = [];
  }
  for (let index = 0; index < source.length; index++) {
    const char = source[index];
    if (quoted) {
      if (char === '"' && source[index + 1] === '"') { cell += '"'; index++; }
      else if (char === '"') { quoted = false; closedQuote = true; }
      else cell += char;
    } else if (char === '"' && !cell.trim() && !closedQuote) { quoted = true; cell = ''; }
    else if (char === ',') field();
    else if (char === '\r' || char === '\n') {
      if (char === '\r' && source[index + 1] === '\n') index++;
      line();
    } else if (char === '"' || (closedQuote && char.trim())) throw new Error('CSV 따옴표 형식이 잘못되었습니다.');
    else if (!closedQuote) cell += char;
  }
  if (quoted) throw new Error('CSV 따옴표가 닫히지 않았습니다.');
  if (row.length || cell.length || closedQuote) line();
  const header = rows.shift();
  if (!header?.length || header.some(name => !name) || new Set(header).size !== header.length)
    throw new Error('CSV 첫 줄에 겹치지 않는 열 이름을 입력하세요.');
  if (rows.some(row => row.length !== header.length)) throw new Error('CSV 열 개수가 헤더와 일치하지 않습니다.');
  return { header, rows: rows.map(row => Object.fromEntries(header.map((key, i) => [key, row[i]]))) };
}
export function writeCSV(header, rows) {
  const cell = value => {
    let text = value ?? '';
    if (typeof text === 'string' && /^[\s]*[=+\-@]/.test(text)) text = "'" + text;
    return /[",\r\n]/.test(String(text)) ? '"' + String(text).replaceAll('"', '""') + '"' : String(text);
  };
  return [header.map(cell).join(','), ...rows.map(row => header.map(k => cell(row[k])).join(','))].join('\r\n') + '\r\n';
}
export function engineFromCSV(text) {
  const { header, rows } = parseCSV(text, 5000);
  const torqueColumn = header.includes('torque_nm');
  const powerColumn = ['power_kw', 'power_ps'].find(k => header.includes(k));
  if (!header.includes('rpm') || (!torqueColumn && !powerColumn))
    throw new Error('엔진 헤더는 rpm,torque_nm 또는 rpm,power_kw 또는 rpm,power_ps입니다.');
  return validateEngine(rows.map((row, i) => {
    const omega = toSI(row.rpm, 'RPM');
    if (omega <= 0) throw new Error(`엔진 ${i + 2}행 RPM은 양수여야 합니다.`);
    const power = powerColumn && row[powerColumn] !== '' ? toSI(row[powerColumn], powerColumn === 'power_kw' ? 'kW' : 'PS') : null;
    const torque = torqueColumn && row.torque_nm !== '' ? toSI(row.torque_nm, 'N·m') : power === null ? NaN : power / omega;
    if (power !== null && (power < 0 || Math.abs(power - torque * omega) > Math.max(50, 0.02 * power)))
      throw new Error(`엔진 ${i + 2}행 토크와 출력이 일치하지 않습니다.`);
    return { omega, torque };
  }));
}
export function engineToCSV(rows) {
  return writeCSV(['rpm', 'torque_nm', 'power_kw'], rows.map(({ omega, torque }) => ({
    rpm: Number(fromSI(omega, 'RPM').toPrecision(12)), torque_nm: torque, power_kw: omega * torque / 1000,
  })));
}
export function trackFromCSV(text, mode) {
  const { header, rows } = parseCSV(text, 12000);
  const required = mode === 'gps' ? ['lat', 'lon'] : mode === 'segments' ? ['type'] : ['x', 'y'];
  if (!required.every(k => header.includes(k))) throw new Error(`트랙 CSV 헤더에 ${required.join(', ')} 열이 필요합니다.`);
  if (mode === 'gps') return projectGps(rows.map(({ lat, lon }) => ({ lat: number(lat), lon: number(lon) })));
  if (mode === 'segments') return trackFromSegments(rows);
  return rows.map(({ x, y }) => ({ x: toSI(x, mode === 'mm' ? 'mm' : 'm'), y: toSI(y, mode === 'mm' ? 'mm' : 'm') }));
}
export function lapToCSV(lap) {
  const header = ['time_s', 'distance_m', 'x_m', 'y_m', 'curvature_1_m', 'speed_kmh', 'corner_limit_kmh',
    'gear', 'rpm', 'ax_m_s2', 'ay_m_s2', 'drive_demand', 'brake_demand'];
  return writeCSV(header, lap.trace.map(p => ({ time_s: p.time, distance_m: p.distance, x_m: p.x, y_m: p.y,
    curvature_1_m: p.curvature, speed_kmh: p.speed * 3.6, corner_limit_kmh: p.cornerLimit * 3.6,
    gear: p.gear, rpm: p.omega == null ? '' : fromSI(p.omega, 'RPM'),
    ax_m_s2: p.ax, ay_m_s2: p.ay, drive_demand: p.throttle, brake_demand: p.brake })));
}

export function hardpointsFromCSV(text) {
  const { header, rows } = parseCSV(text, 80);
  if (!['name', 'x', 'y', 'z'].every(k => header.includes(k))) throw new Error('하드포인트 헤더는 name,x,y,z입니다.');
  const result = Object.create(null);
  for (const { name, x, y, z } of rows) {
    if (!/^[a-z][a-z0-9_]{0,39}$/.test(name) || Object.hasOwn(result, name))
      throw new Error('하드포인트 이름을 영문 소문자와 밑줄로 입력하세요. 중복 이름은 사용할 수 없습니다.');
    result[name] = [toSI(x, 'mm'), toSI(y, 'mm'), toSI(z, 'mm')];
  }
  return result;
}
