export const G = 9.80665;
export const factors = {
  '': 1, '%': 0.01, kg: 1, mm: 0.001, m: 1, N: 1, 'N·m': 1,
  'kg·m²': 1, 'kg/m³': 1, 'm²': 1, 'mm²': 1e-6, 'N·s/m': 1,
  'N/rad': 1, 'N·m/rad': 1, 'N/mm': 1000, 'lb/in': 175.126835246,
  RPM: Math.PI / 30, 'km/h': 1 / 3.6, 'm/s': 1, kW: 1000, PS: 735.49875,
  bar: 1e5, kPa: 1000, Pa: 1, deg: Math.PI / 180, rad: 1,
  G, 'm/s²': 1, s: 1, ms: 0.001, cc: 1e-6,
};
export const number = raw => raw === '' || raw == null || typeof raw === 'boolean' ||
  (typeof raw === 'string' && !raw.trim()) ? NaN : Number(raw);
export function toSI(value, unit) {
  const result = number(value) * factors[unit];
  if (!Number.isFinite(result)) throw new Error('숫자와 단위를 확인하세요.');
  return result;
}
export const fromSI = (value, unit) => value / factors[unit];
export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
export const fmt = (value, digits = 2) => Number.isFinite(value)
  ? new Intl.NumberFormat('ko-KR', { maximumFractionDigits: digits }).format(value) : '미계산';
