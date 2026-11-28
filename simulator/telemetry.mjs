import { parseCSV } from './io.mjs';
import { toSI, number } from './physics/units.mjs';
import { projectGps } from './physics/lap.mjs';
import { interpolate } from './physics/drivetrain.mjs';

export const channels = {
  time: ['시간', ['s', 'ms']], distance: ['거리', ['m', 'mm']], rpm: ['RPM', ['RPM']],
  speed: ['차량 속도', ['km/h', 'm/s']], tps: ['TPS', ['%']], map: ['MAP', ['kPa', 'bar']],
  lambda: ['Lambda', ['']], afr: ['AFR', ['']], coolant: ['냉각수 온도', ['°C', 'K']],
  oilTemp: ['오일 온도', ['°C', 'K']], oilPressure: ['오일 압력', ['bar', 'kPa']],
  fuelPressure: ['연료 압력', ['bar', 'kPa']], pressureF: ['전륜 브레이크 압력', ['bar', 'kPa']],
  pressureR: ['후륜 브레이크 압력', ['bar', 'kPa']], ax: ['종가속도', ['G', 'm/s²']],
  ay: ['횡가속도', ['G', 'm/s²']], az: ['수직가속도', ['G', 'm/s²']],
  yaw: ['요레이트', ['deg/s', 'rad/s']], pitch: ['피치레이트', ['deg/s', 'rad/s']],
  roll: ['롤레이트', ['deg/s', 'rad/s']], lat: ['GPS 위도', ['deg']], lon: ['GPS 경도', ['deg']],
  wheelFL: ['전좌 휠 속도', ['km/h', 'm/s', 'RPM']], wheelFR: ['전우 휠 속도', ['km/h', 'm/s', 'RPM']],
  wheelRL: ['후좌 휠 속도', ['km/h', 'm/s', 'RPM']], wheelRR: ['후우 휠 속도', ['km/h', 'm/s', 'RPM']],
  steer: ['조향각', ['deg', 'rad']], gear: ['기어', ['']], lap: ['랩 번호', ['']],
};
function convert(value, unit, key) {
  if (key === 'lat' || key === 'lon') return value; // GPS interface expects decimal degrees.
  if (unit === '°C') return value + 273.15;
  if (unit === 'K' || unit === 'rad/s') return value;
  return toSI(value, unit === 'deg/s' ? 'deg' : unit);
}
export function telemetryData(csv, mapping, sourceOffset = 0) {
  const { header, rows } = typeof csv === 'string' ? parseCSV(csv) : csv;
  if (!mapping.time?.column || !Number.isFinite(sourceOffset) || rows.length < 2)
    throw new Error('시간 채널과 최소 2개 표본이 필요합니다.');
  const selected = Object.entries(mapping).filter(([, m]) => m.column);
  if (!selected.every(([key, m]) => channels[key]?.[1].includes(m.unit) && header.includes(m.column)))
    throw new Error('CSV 열 또는 채널 단위가 올바르지 않습니다.');
  const missing = Object.fromEntries(selected.map(([k]) => [k, 0]));
  const samples = rows.map(row => Object.fromEntries(selected.map(([k, m]) => {
    const value = number(row[m.column]);
    if (!Number.isFinite(value)) { missing[k]++; return [k, null]; }
    return [k, convert(value, m.unit, k)];
  })));
  const first = samples[0].time;
  const periods = [];
  for (let i = 0; i < samples.length; i++) {
    const sample = samples[i];
    if (sample.time === null) throw new Error('시간 열에 빈 값이나 비수치 데이터가 있습니다.');
    sample.time = sample.time - first + sourceOffset;
    if (i) {
      const dt = sample.time - samples[i - 1].time;
      if (!(dt > 0)) throw new Error('시간 열은 오름차순이어야 하며 중복될 수 없습니다.');
      periods.push(dt);
    }
  }
  periods.sort((a, b) => a - b);
  const period = periods[Math.floor(periods.length / 2)];
  const gpsRows = samples.filter(p => Number.isFinite(p.lat) && Number.isFinite(p.lon));
  const gps = gpsRows.length >= 2 ? projectGps(gpsRows) : [];
  return { samples, missing, gps, period, gapCount: periods.filter(dt => dt > period * 1.5).length };
}
export function compareTrace(log, sim, axis) {
  const key = axis === 'distance' ? 'distance' : 'time';
  const valid = log.filter(p => Number.isFinite(p[key]) && Number.isFinite(p.speed));
  const pairs = valid.map(p => ({ x: p[key], measured: p.speed, predicted: interpolate(sim, p[key], key, 'speed') }))
    .filter(p => p.predicted !== null);
  const rmse = pairs.length ? Math.sqrt(pairs.reduce((s, p) => s + (p.measured - p.predicted) ** 2, 0) / pairs.length) : null;
  return { pairs, rmse };
}
