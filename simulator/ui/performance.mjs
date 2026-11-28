import { el, box, stats, bar, button, input, label, select, table, download } from './dom.mjs';
import { chart, colors } from './charts.mjs';
import { fmt, fromSI, G, toSI } from '../physics/units.mjs';
import { engineSummary, available } from '../physics/vehicle.mjs';
import { allowable, environment } from '../physics/dynamics.mjs';
import { writeCSV } from '../io.mjs';

const missing = keys => keys.length ? `입력 필요 · ${keys.join(', ')}` : '해석을 실행하면 결과가 표시됩니다.';
const kmh = value => Number.isFinite(value) ? value * 3.6 : null;
const gValue = value => Number.isFinite(value) ? Math.abs(value) / G : null;
const rpms = value => Number.isFinite(value) ? fromSI(value, 'RPM') : null;
const xy = (rows, x, y) => rows.map(row => ({ x: x(row), y: y(row) }));
const series = (name, data, color) => ({ name, data, color });

export function dashboardView(ctx) {
  const { record, v, track } = ctx;
  const { power, torque } = engineSummary(v);
  const perf = record.overview?.performance, dyn = record.overview?.dynamics;
  const lap = record.lap?.trackId === track?.id ? record.lap?.result : null;
  const root = el('div', null, 'stack');
  const header = box(record.vehicle.name, el('p', record.vehicle.notes ||
    '차량 파라미터와 엔진 데이터를 저장한 뒤 성능 해석을 실행하세요.', 'muted'),
    bar(button('차량 파라미터', () => ctx.navigate('setup')), button('성능 해석 실행', () => ctx.overview(), true),
      button('예제 차량·트랙', () => ctx.safe(ctx.loadExample))));
  header.classList.add('hero');
  root.append(header, box('차량 성능',
    stats([['시즌', record.vehicle.season || '미지정'], ['총질량', v.total, 'kg'],
      ['출력 대비 중량', Number.isFinite(power) && v.total ? power / v.total : null, 'kW/t'],
      ['최대 출력 · 입력 표', power / 1000, 'kW'], ['최대 토크 · 입력 표', torque, 'N·m'],
      ['예상 최고 속도', kmh(perf?.top), 'km/h'], ['0–100 km/h', perf?.time100, 's'], ['75 m 가속', perf?.time75, 's'],
      ['횡가속 한계 · 100 km/h', gValue(dyn?.lateral), 'G'], ['제동 한계 · 100 km/h', gValue(dyn?.brake?.ax), 'G'],
      ['제동거리 · 100 km/h', dyn?.stopping, 'm'], ['랩타임 · 선택 트랙', lap?.time, 's']]),
    el('p', record.overview?.time ? `최근 성능 해석 · ${new Date(record.overview.time).toLocaleString('ko-KR')}`
      : missing(available(v, 'performance')), 'muted'),
    ...(record.overview ? [perf?.error, dyn?.error].filter(Boolean).map(text => el('p', text, 'warn')) : [])));
  const latest = record.lap
    ? `최근 주행 해석 · ${record.lap.trackName} · ${fmt(record.lap.result.time)} s`
    : '저장한 주행 해석이 없습니다.';
  const other = ctx.workspace.vehicles.find(row => row.id !== record.id && row.overview);
  const difference = (current, baseline) => Number.isFinite(current) && Number.isFinite(baseline)
    ? current - baseline : null;
  const comparison = other && record.overview ? stats([
    ['Δ 0–100 km/h', difference(perf?.time100, other.overview.performance?.time100), 's'],
    ['Δ 75 m 가속', difference(perf?.time75, other.overview.performance?.time75), 's'],
    ['Δ 최고 속도', difference(kmh(perf?.top), kmh(other.overview.performance?.top)), 'km/h'],
    ['Δ 랩타임', difference(lap?.time, other.lap?.trackId === track?.id ? other.lap?.result.time : null), 's'],
  ]) : null;
  root.append(box('해석 및 설계안 비교', el('p', latest, 'muted'),
    ...(comparison ? [el('p', `현재 모델 − ${other.vehicle.name} · 첫 번째 저장 기준 모델`, 'muted'), comparison] : []),
    bar(button('랩 시뮬레이션', () => ctx.navigate('lap')), button('저장 차량 비교', () => ctx.navigate('optimization')))));
  return root;
}
export function powerView(ctx) {
  const { v, record } = ctx;
  const power = record.overview?.power;
  const result = record.overview?.performance;
  const root = el('div', null, 'stack');
  const engineTools = bar(button('엔진 표 편집', () => ctx.navigate('setup')), button('파워트레인 해석 실행', () => ctx.overview(), true),
    button('스프로킷·감속비 비교', () => ctx.navigate('optimization')));
  root.append(box('구동 성능', engineTools, stats([
    ['최종 감속비', v.final], ['이론 최고 · RPM 제한', kmh(power?.theoretical), 'km/h'],
    ['저항 적용 최고 속도', kmh(result?.top), 'km/h'], ['0–100 km/h', result?.time100, 's'],
    ['75 m 가속', result?.time75, 's'], ['변속 시간', v.shiftTime, 's'],
  ]), ...(power?.error || result?.error || power?.missing?.length || !power ?
    [el('p', [power?.error ?? missing(power?.missing ?? available(v, 'power')), result?.error].filter(Boolean).join(' / '), 'muted')] : [])));
  if (v.engine.length) {
    const rpm = p => rpms(p.omega);
    const plots = el('div', null, 'split');
    plots.append(chart('엔진 토크', [series('토크', xy(v.engine, rpm, p => p.torque))], 'RPM', 'N·m'),
      chart('엔진 출력', [series('출력', xy(v.engine, rpm, p => p.torque * p.omega / 1000), colors[1])], 'RPM', 'kW'));
    root.append(plots);
  }
  if (power?.gearCurves) {
    const speed = p => kmh(p.speed);
    const build = fn => power.gearCurves.map((rows, i) => series(`${i + 1}단`, xy(rows, speed, fn)));
    if (result?.trace?.length) root.append(chart('기어별 최대 가속도 · 접지·저항 반영',
      build(p => { const limit = allowable(v, p.speed, 0, 'drive', p.force); return limit.ax === null ? null : limit.ax / G; }),
      'km/h', 'G'));
    root.append(chart('기어별 구동력 · 접지 제한 적용 전', build(p => p.force), 'km/h', 'N'),
      chart('기어별 엔진 회전수', build(p => rpms(p.omega)), 'km/h', 'RPM'),
      chart('기어별 구동계 동력 손실', build(p => p.loss / 1000), 'km/h', 'kW'),
      box('변속 기준', el('p', '동일 차속에서 기어별 구동력을 비교합니다. 직선 시뮬레이션은 입력한 변속 시간 동안 구동력을 차단합니다.', 'muted'),
        table(['구간', '변속 RPM', '속도 (km/h)', '판정'], power.shifts.map(point =>
          [`${point.gear + 1} → ${point.gear + 2}단`, fmt(rpms(point.omega), 0), fmt(kmh(point.speed)), point.reason]))));
  }
  if (result?.trace?.length) {
    const traces = result.trace;
    root.append(chart('직선 가속 시뮬레이션', [series('차속', xy(traces, p => p.time, p => kmh(p.speed)))], 's', 'km/h'),
      chart('가속도와 변속 구간', [series('종가속도', xy(traces, p => p.time, p => p.ax / G), colors[2])], 's', 'G'));
    const resistance = Array.from({ length: 81 }, (_, i) => {
      const speed = i * (result.top || 30) / 80;
      return { speed, ...environment(v, speed) };
    });
    root.append(chart('주행저항', [series('공기저항', xy(resistance, p => kmh(p.speed), p => p.drag)),
      series('구름저항', xy(resistance, p => kmh(p.speed), p => p.rolling))], 'km/h', 'N'));
    root.append(box(null, button('가속 해석 CSV 다운로드', () => download('jvds-acceleration.csv',
      writeCSV(['time_s','distance_m','speed_kmh','rpm','gear','ax_m_s2'], traces.map(p => ({
        time_s: p.time, distance_m: p.distance, speed_kmh: kmh(p.speed), rpm: rpms(p.omega), gear: p.gear, ax_m_s2: p.ax,
      }))), 'text/csv'))));
  }
  return root;
}
export function dynamicsView(ctx) {
  const form = el('form');
  const speed = input('60', 'number'), longitudinal = input('0', 'number'), lateral = input('0', 'number');
  const radius = input('18', 'number'), speedUnit = select([['km/h', 'km/h'], ['m/s', 'm/s']]);
  const accelerationUnit = select([['G', 'G'], ['m/s²', 'm/s²']]);
  const calculate = el('button', '동역학 계산', 'primary'); calculate.type = 'submit';
  form.append(bar(label('평가·초기 제동 속도', speed), label('속도 단위', speedUnit), label('종가속도 (+가속)', longitudinal),
    label('횡가속도 (+좌회전)', lateral), label('가속도 단위', accelerationUnit), label('코너 반경 (m)', radius), calculate));
  const output = el('div', null, 'stack'), root = el('div', null, 'stack');
  root.append(box('평가 조건', form, el('p', '정상상태 단순화 모델입니다. 입력 가속도에 대한 하중·접지 가능성을 계산하며, 코너링 강성을 입력한 경우 소횡가속도에서 슬립각을 계산합니다.', 'muted')), output);
  const viewSignal = document.jvdsViewSignal;
  form.addEventListener('submit', event => {
    event.preventDefault();
    ctx.safe(async () => {
      calculate.disabled = true;
      try {
        const r = await ctx.task('dynamics', { input: { speed: toSI(speed.value, speedUnit.value),
          ax: toSI(longitudinal.value, accelerationUnit.value), ay: toSI(lateral.value, accelerationUnit.value),
          radius: radius.value ? toSI(radius.value, 'm') : undefined } });
        if (viewSignal.aborted) return;
        const { normal, brake, linear } = r;
        const axle = [['전륜 축하중', normal.front, 'N'], ['후륜 축하중', normal.rear, 'N'],
          ['종하중 이동 · 후륜 방향 양수', normal.transfer, 'N'], ['접촉·마찰 판정', r.possible ? '가능' : '한계 초과']];
        const wheels = normal.wheels ? normal.wheels.map((n, i) => [['전좌','전우','후좌','후우'][i], n, 'N']) : [];
        output.replaceChildren(box('수직하중', stats([...axle, ...wheels]),
          ...(!normal.wheels ? [el('p', '휠별 계산에는 앞뒤 트레드와 전륜 횡하중 이동 모멘트 비율이 필요합니다.', 'muted')] : [])),
        box('코너링 및 제동', stats([['최대 횡가속도 · 평가 속도', gValue(r.lateral), 'G'],
          ['코너링 속도 한계', r.cornerBeyondRange ? '해석 범위 초과' : kmh(r.cornerSpeed), 'km/h'], ['완전 제동 감속도', gValue(brake.ax), 'G'],
          ['정지 거리', r.stopping, 'm'], ['먼저 잠기는 축', brake.locking],
          ['앞 잠김 한계 사용률', Number.isFinite(brake.utilizationF) ? brake.utilizationF * 100 : null, '%'],
          ['뒤 잠김 한계 사용률', Number.isFinite(brake.utilizationR) ? brake.utilizationR * 100 : null, '%']]),
          ...(!Number.isFinite(r.hydraulicLimit) ? [el('p', '유압 또는 최대 제동력 입력이 없어 타이어 접지로 제동력을 제한했습니다.', 'muted')] : [])),
        box('선형 조향 응답', linear ? stats([['요레이트', linear.yawRate, 'rad/s'],
          ['차체 슬립각', fromSI(linear.sideslip, 'deg'), 'deg'], ['전륜 슬립각', fromSI(linear.frontSlip, 'deg'), 'deg'], ['후륜 슬립각', fromSI(linear.rearSlip, 'deg'), 'deg'],
          ['필요 조향각', fromSI(linear.steer, 'deg'), 'deg'],
          ['언더스티어 기울기', fromSI(linear.gradient * G, 'deg'), 'deg/G'],
          ['특성', Math.abs(linear.gradient) < 1e-7 ? '중립' : linear.gradient > 0 ? '언더스티어' : '오버스티어']])
          : el('p', '앞뒤 코너링 강성과 코너 반경을 입력하세요. 선형 조향 계산은 0.4 G 이하에서 표시합니다.', 'muted')),
        chart('G-G Diagram · 속도 고정', [series('제동 한계', xy(r.points,p=>p.ay,p=>p.brake), colors[1]),
          series('접지 구동 한계', xy(r.points,p=>p.ay,p=>p.drive), colors[2])], '횡 G', '종 G'));
      } finally { calculate.disabled = false; }
    });
  });
  return root;
}
