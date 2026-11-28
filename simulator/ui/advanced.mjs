import { el, box, bar, label, button, select, input, filePicker, download, stats, table } from './dom.mjs';
import { chart, geometryView, trackMap, colors } from './charts.mjs';
import { fmt, toSI, fromSI, number } from '../physics/units.mjs';
import { dimensions, objectives } from '../physics/optimization.mjs';
import { solveSuspension, exampleHardpoints, requiredPoints, rodPoints } from '../physics/suspension.mjs';
import { hardpointsFromCSV, parseCSV, writeCSV } from '../io.mjs';
import { telemetryData, channels, compareTrace } from '../telemetry.mjs';

export function suspensionView(ctx) {
  const root = el('div', null, 'stack'), csv = el('textarea');
  csv.value = ctx.vehicle.params.hardpoints ?? 'name,x,y,z\n'; csv.rows = 8; csv.spellcheck = false;
  const isExample = () => csv.value.trim() === exampleHardpoints.trim();
  const bump = input(0, 'range'), rack = input(0, 'range');
  bump.min = -60; bump.max = 60; bump.step = 1;
  rack.min = -25; rack.max = 25; rack.step = 0.5;
  const axle = select([['F', '전륜 스프링'], ['R', '후륜 스프링']]);
  const solved = el('div'), plots = el('div', null, 'stack'), view = geometryView();
  let points;
  function options(z = Number(bump.value)) {
    return { bump: z / 1000, rack: Number(rack.value) / 1000, radius: ctx.v.radius, spring: ctx.v['spring' + axle.value] };
  }
  function render() {
    if (!points) return;
    try {
      const opts = options(), r = solveSuspension(points, opts);
      view.set(r);
      solved.replaceChildren(
        ...(isExample() ? [el('p', '예제 · 가상 하드포인트', 'warn')] : []),
        stats([['휠 이동', Number(bump.value), 'mm'], ['랙 이동', Number(rack.value), 'mm'],
          ['캠버', fromSI(r.camber, 'deg'), 'deg'], ['토 · 토인 양수', fromSI(r.toe, 'deg'), 'deg'],
          ['캐스터', fromSI(r.caster, 'deg'), 'deg'], ['킹핀 경사', fromSI(r.kpi, 'deg'), 'deg'],
          ['스크럽 반경 · 정적 지면 기준', Number.isFinite(r.scrub) ? r.scrub * 1000 : null, 'mm'],
          ['모션 레이시오', r.motion], ['휠 레이트', Number.isFinite(r.wheelRate) ? r.wheelRate / 1000 : null, 'N/mm'],
          ['최대 링크 잔차', r.residual * 1e6, 'µm', 4]]));
    } catch (error) {
      view.set(null); solved.replaceChildren(el('p', error.message, 'warn'));
    }
  }
  bump.addEventListener('input', render); rack.addEventListener('input', render);
  rack.addEventListener('change', () => plots.replaceChildren());
  axle.addEventListener('change', render);
  function loadPoints() {
    points = null;
    solved.replaceChildren(); plots.replaceChildren(); view.set(null);
    points = hardpointsFromCSV(csv.value);
    render();
  }
  const totalTravel = Number.isFinite(ctx.v.travel) && ctx.v.travel > 0 ? Math.min(250, ctx.v.travel * 500) : 60;
  bump.min = -totalTravel; bump.max = totalTravel;
  const format = el('details');
  format.append(el('summary', 'CATIA 하드포인트 이름과 좌표계'), el('p', 'name,x,y,z · mm · X 전방, Y 바깥쪽, Z 위쪽. wheel_axis는 휠 중심에서 바깥쪽으로 향하는 축을 정의합니다.'),
    el('code', requiredPoints.join(', ')), el('p', '선택 로드·로커·댐퍼 세트'), el('code', rodPoints.join(', ')));
  const staticRate = side => {
    const spring = ctx.v['spring' + side], motion = ctx.v['motion' + side];
    return Number.isFinite(spring) && Number.isFinite(motion) ? spring * motion ** 2 / 1000 : null;
  };
  root.append(box('입력 모션 레이시오의 휠 레이트',
    stats([['전륜 휠 레이트', staticRate('F'), 'N/mm'], ['후륜 휠 레이트', staticRate('R'), 'N/mm']]),
    el('p', '차량 파라미터의 댐퍼/휠 모션 레이시오와 스프링 강성으로 계산합니다.', 'muted')),
  box('더블 위시본 · 단일 코너', format, label('현가 하드포인트 CSV', csv),
    bar(label('하드포인트 CSV 가져오기', filePicker('.csv,text/csv', text => {
      hardpointsFromCSV(text); csv.value = text; loadPoints();
    }, ctx.error)), button('예제 하드포인트', () => ctx.safe(() => { csv.value = exampleHardpoints; loadPoints(); })),
    button('기구학 계산', () => ctx.safe(loadPoints), true),
    button('차량의 하드포인트로 저장', () => ctx.safe(() => {
      const p = hardpointsFromCSV(csv.value);
      solveSuspension(p);
      const model = structuredClone(ctx.vehicle);
      model.params.hardpoints = csv.value;
      return ctx.saveVehicle(model, ctx.record.id);
    }))), el('p', '현재 범위는 단일 코너의 랙 이동과 휠 트래블입니다. 롤센터와 좌우 애커먼은 미구현입니다.', 'muted')),
    box('3D 형상 및 기구학', bar(label('스프링 입력', axle), button('시점 초기화', () => view.reset())),
      label('휠 트래블 (mm)', bump), label('랙 이동 (mm)', rack), view.canvas, solved,
      button('캠버 게인 · 범프 스티어 곡선', () => ctx.safe(() => {
        if (!points) throw new Error('기구학을 먼저 계산하세요.');
        const trace = Array.from({ length: 25 }, (_, i) => {
          const x = totalTravel * (i / 12 - 1);
          try { return { x, ...solveSuspension(points, options(x)) }; }
          catch { return { x, error: true }; }
        });
        const center = trace[12];
        const slope = trace[11].error || trace[13].error ? null :
          fromSI(trace[13].camber - trace[11].camber, 'deg') / (trace[13].x - trace[11].x);
        plots.replaceChildren(box('범프 곡선 검증',
          stats([['중립 높이 캠버 게인', slope, 'deg/mm', 4], ['수렴 점', trace.filter(p => !p.error).length]]),
          ...(trace.some(p => p.error) ? [el('p', '수렴하지 않은 점은 곡선에서 비워 두었습니다.', 'warn')] : [])),
        chart('휠 이동에 따른 캠버 및 토', [
          { name: '캠버', data: trace.map(p => ({ x: p.x, y: fromSI(p.camber, 'deg') })) },
          { name: '토 변화', data: trace.map(p => ({ x: p.x, y: fromSI(p.toe - center.toe, 'deg') })) },
        ], 'mm', 'deg'));
      }))), plots);
  csv.addEventListener('input', () => { points = null; view.set(null); solved.replaceChildren(); plots.replaceChildren(); });
  return root;
}

export function optimizationView(ctx) {
  const root = el('div', null, 'stack');
  const defs = Object.entries(objectives).map(([key, [name]]) => [key, name]);
  const variable = select(Object.entries(dimensions).map(([key, [name]]) => [key, name]), 'final');
  const target = select(defs, ctx.track ? 'lap' : 'time75'), steps = input(9, 'number');
  const min = input(2.7, 'number'), max = input(3.8, 'number');
  const constraint = select([['', '없음'], ...defs]), floor = input('', 'number'), ceiling = input('', 'number');
  const variableHelp = el('span', '최종 감속비 · 무차원', 'hint');
  variable.addEventListener('change', () => {
    const [name, unit] = dimensions[variable.value]; variableHelp.textContent = `${name} · ${unit || '무차원'}`;
    min.value = ''; max.value = '';
  });
  const constraintHelp = el('span', '', 'hint');
  constraint.addEventListener('change', () => { constraintHelp.textContent = objectives[constraint.value]?.[1] ?? ''; });
  const output = el('div', null, 'stack'), compareOutput = el('div', null, 'stack');
  const viewSignal = document.jvdsViewSignal;
  const run = button('스윕 실행', () => ctx.safe(async () => {
    const key = variable.value, obj = target.value, condition = constraint.value;
    const [, xUnit] = dimensions[key], [name, yUnit] = objectives[obj];

    const cUnit = objectives[condition]?.[1] ?? '';
    run.disabled = true; output.replaceChildren();
    ctx.notice('설계안을 계산하고 있습니다…');
    try {
      const r = await ctx.task('sweep', { track: ctx.track, input: { variable: key, min: toSI(min.value, xUnit),
        max: toSI(max.value, xUnit), steps: number(steps.value), target: obj, constraint: condition,
        floor: condition && floor.value !== '' ? toSI(floor.value, cUnit) : null,
        ceiling: condition && ceiling.value !== '' ? toSI(ceiling.value, cUnit) : null } });
      if (viewSignal.aborted) return;
      const rows = r.rows.map(row => ({ input: fromSI(row.x, xUnit),
        result: Number.isFinite(row.value) ? fromSI(row.value, yUnit) : null, status: row.error ?? '계산 완료' }));
      output.append(box('설계 스윕 결과', r.best ? stats([[dimensions[key][0], fromSI(r.best.x, xUnit), xUnit],
        [name, fromSI(r.best.value, yUnit), yUnit]]) : el('p', '제약조건을 충족하는 결과가 없습니다.', 'warn'),
      table([xUnit || '설계변수', yUnit, '상태'], rows.map(row => [fmt(row.input,3), fmt(row.result,3), row.status])),
      button('스윕 CSV 다운로드', () => download('jvds-sweep.csv', writeCSV(['input','result','status'], rows), 'text/csv'))),
      chart(name, [{ name: '입력 범위 내 민감도', data: rows.map(row => ({ x: row.input, y: row.result })) }],
        xUnit || '설계변수', yUnit));
      ctx.notice('설계 스윕을 완료했습니다.');
    } finally { run.disabled = false; }
  }), true);
  const baseline = select([['', '기준 모델 선택'], ...ctx.workspace.vehicles.filter(r => r.id !== ctx.record.id)
    .map(r => [r.id, r.vehicle.name])]);
  const compare = button('두 차량 비교', () => ctx.safe(async () => {
    const other = ctx.workspace.vehicles.find(r => r.id === baseline.value);
    if (!other) throw new Error('비교할 기준 모델을 선택하세요.');
    compare.disabled = true; compareOutput.replaceChildren();
    try {
      const rows = await ctx.task('compare', { track: ctx.track, input: { other: other.vehicle } });
      if (viewSignal.aborted) return;
      const format = (value, unit) => Number.isFinite(value) ? fmt(fromSI(value, unit), 3) : value?.error ?? '미계산';
      compareOutput.append(box('설계안 성능 차이', table(['항목', ctx.vehicle.name, other.vehicle.name, '현재 − 기준'],
        rows.map(({ key, current, baseline }) => {
          const [name, unit] = objectives[key];
          return [`${name} (${unit})`, format(current, unit), format(baseline, unit),
            Number.isFinite(current) && Number.isFinite(baseline) ? format(current - baseline, unit) : '—'];
        }))));
    } finally { compare.disabled = false; }
  }));
  root.append(box('저장 차량 비교', el('p', ctx.track ? `랩 비교 트랙 · ${ctx.track.name}` : '랩타임 비교에는 트랙을 저장하세요.', 'muted'),
    bar(label('기준 모델', baseline), compare)), compareOutput,
  box('Parameter Sweep', el('p', '한 번에 한 설계변수를 바꿉니다. 스프링 강성 및 하드포인트 영향은 현재 랩·성능 모델 범위 밖입니다.', 'muted'),
    bar(label('설계변수', variable), label('하한', min), label('상한', max), label('계산점 수', steps), variableHelp),
    bar(label('목적함수', target), label('제약 지표', constraint), label('허용 최솟값', floor),
      label('허용 최댓값', ceiling), constraintHelp, run)), output);
  return root;
}

const channelGuess = {
  time: ['time','time_s','timestamp','t'], distance: ['distance','distance_m'], rpm: ['rpm','engine_speed'],
  speed: ['speed','speed_kmh','vehicle_speed','speed_mps'], lat: ['gps_lat','latitude','lat'],
  lon: ['gps_lon','longitude','lon'], ax: ['ax','ax_g','ax_m_s2'], ay: ['ay','ay_g','ay_m_s2'], lap: ['lap','lap_number'],
};
function guess(header, key) {
  return header.find(name => (channelGuess[key] ?? [key.toLowerCase()]).includes(name.toLowerCase())) ?? '';
}
function defaultUnit(column, units) {
  const key = column.toLowerCase();
  if (key.endsWith('_ms') && units.includes('ms')) return 'ms';
  if (key.endsWith('_mps') && units.includes('m/s')) return 'm/s';
  if (key.endsWith('_m_s2') && units.includes('m/s²')) return 'm/s²';
  return units[0];
}
const maxPlotPoints = 8000;
function samplesForPlot(samples) {
  const stride = Math.max(1, Math.ceil(samples.length / maxPlotPoints));
  return stride === 1 ? samples : samples.filter((_, i) => i % stride === 0 || i === samples.length - 1);
}

export function telemetryView(ctx) {
  const root = el('div', null, 'stack'), controls = el('div', null, 'stack'), output = el('div', null, 'stack');
  const name = input(''), driver = input(''), offset = input(0, 'number');
  const stored = select([['', '저장 로그 선택'], ...ctx.workspace.logs.map(r => [r.id, r.name])]);
  const logs = [...ctx.workspace.logs];
  let csv, raw, settings;
  function load(text, file, log) {
    const parsed = parseCSV(text);
    if (parsed.rows.length < 2) throw new Error('실차 로그에는 최소 2개의 표본이 필요합니다.');
    csv = text; raw = parsed;
    name.value = log?.name ?? file;
    driver.value = log?.driver ?? '';
    offset.value = log?.offset ?? 0;
    output.replaceChildren();
    const columns = [['', '미선택'], ...raw.header.map(h => [h, h])];
    settings = Object.fromEntries(Object.entries(channels).map(([key, [title, units]]) => {
      const column = select(columns, log?.mapping?.[key]?.column ?? guess(raw.header, key));
      const unit = select(units.map(u => [u, u || '무차원']), log?.mapping?.[key]?.unit ?? defaultUnit(column.value, units));
      column.setAttribute('aria-label', `${title} CSV 열`);
      unit.setAttribute('aria-label', `${title} 단위`);
      return [key, { title, column, unit }];
    }));
    const mapping = () => Object.fromEntries(Object.entries(settings).map(([key, { column, unit }]) =>
      [key, { column: column.value, unit: unit.value }]));
    function analyze() {
      const shift = toSI(offset.value, 's');
      show(telemetryData(raw, mapping(), shift));
    }
    const rows = Object.values(settings).map(({ title, column, unit }) => [title, column, unit]);
    controls.replaceChildren(box('CSV 채널 매핑', table(['채널', 'CSV 열', '입력 단위'], rows),
      bar(button('실차 로그 분석', () => ctx.safe(analyze), true), button('매핑과 원본 로그 저장', () => ctx.safe(async () => {
        analyze();
        const row = await ctx.saveLog({ name: name.value.trim().slice(0,100), driver: driver.value.trim().slice(0,100),
          csv, mapping: mapping(), offset: Number(offset.value) });
        logs.push(row);
        const option = el('option', row.name);
        option.value = row.id;
        stored.append(option);
        stored.value = row.id;
        analyze();
      })))));
  }
  function show(data) {
    output.replaceChildren();
    const names = Object.keys(data.missing), isDistance = names.includes('distance');
    const axis = select([['time','시간'], ...(isDistance ? [['distance','거리']] : [])]);
    const channelOptions = [['', '채널 선택'], ...names.filter(k => !['time','distance','lat','lon','lap'].includes(k))
      .map(k => [k, `${channels[k][0]} · ${displayUnit(k)}`])];
    const left = select(channelOptions, channelOptions[1]?.[0]), right = select(channelOptions);
    const laps = [...new Set(data.samples.map(p => p.lap).filter(Number.isFinite))].slice(0,100);
    const stint = select([['', '전체'], ...laps.map(x => [x, `랩 ${x}`])]);
    const compareLog = select([['','저장 로그 선택'], ...logs.map(r => [r.id, `${r.name}${r.driver ? ' · ' + r.driver : ''}`])]);
    const start = input('', 'number'), finish = input('', 'number'), plots = el('div', null, 'stack');
    const useSim = input('', 'checkbox');
    const sim = ctx.record.lap?.result.trace;
    useSim.disabled = !sim;
    function displayUnit(k) {
      return ({ coolant: '°C', oilTemp: '°C', rpm: 'RPM', speed: 'km/h', ax: 'G', ay: 'G', az: 'G',
        tps: '%', map: 'kPa', oilPressure: 'kPa', fuelPressure: 'kPa', pressureF: 'kPa', pressureR: 'kPa',
        yaw: 'rad/s', roll: 'rad/s', pitch: 'rad/s', steer: 'deg' })[k] ??
        (k.startsWith('wheel') ? settings[k].unit.value === 'RPM' ? 'RPM' : 'km/h' : '');
    }
    function value(k, x) {
      if (!Number.isFinite(x)) return null;
      const unit = displayUnit(k);
      return unit === '°C' ? x - 273.15 : unit === 'rad/s' ? x : fromSI(x, unit);
    }
    function draw() {
      const k = axis.value;
      const minimum = start.value === '' ? -Infinity : toSI(start.value, k === 'time' ? 's' : 'm');
      const maximum = finish.value === '' ? Infinity : toSI(finish.value, k === 'time' ? 's' : 'm');
      if (minimum > maximum) throw new Error('구간 시작은 종료보다 작아야 합니다.');
      const filtered = data.samples.filter(p => Number.isFinite(p[k]) && p[k] >= minimum && p[k] <= maximum &&
        (!stint.value || p.lap === Number(stint.value)));
      const plotted = samplesForPlot(filtered);
      const selected = [left.value, right.value].filter(Boolean);
      const series = selected.map(ch => ({ name: `${channels[ch][0]} (${displayUnit(ch) || '무차원'})`,
        data: plotted.map(p => ({ x: p[k], y: value(ch, p[ch]) })) }));
      const other = logs.find(r => r.id === compareLog.value);
      if (other && left.value) {
        const converted = telemetryData(other.csv, other.mapping, other.offset);
        const channel = left.value;
        const targetUnits = displayUnit(channel);
        const otherUnit = other.mapping[channel]?.unit;
        if (channel.startsWith('wheel') && (otherUnit === 'RPM') !== (targetUnits === 'RPM'))
          throw new Error('휠 속도를 비교하려면 양쪽 로그에 같은 종류의 단위를 지정하세요.');
        series.push({ name: `${other.driver || other.name} · ${channels[channel][0]}`, color: colors[2],
          data: samplesForPlot(converted.samples.filter(p => Number.isFinite(p[k]) && p[k] >= minimum && p[k] <= maximum &&
            (!stint.value || p.lap === Number(stint.value)))).map(p => ({ x: p[k], y: value(channel, p[channel]) })) });
      }
      plots.replaceChildren(chart('선택 채널', series, k === 'time' ? 's' : 'm',
        selected.length === 1 ? displayUnit(selected[0]) : '계열별 단위'));
      if (names.includes('ay') && names.includes('ax')) plots.append(chart('실측 G-G Diagram', [
        { name: '로그', data: plotted.map(p => ({ x: value('ay', p.ay), y: value('ax', p.ax) })) }], '횡 G', '종 G', { scatter: true }));
      if (useSim.checked && sim && names.includes('speed')) {
        const compared = compareTrace(filtered, sim, k);
        plots.append(box('모델 오차 · 속도', stats([['RMSE', compared.rmse == null ? null : compared.rmse * 3.6, 'km/h'],
          ['비교 표본', compared.pairs.length]]), el('p', '같은 출발 기준과 주행 경로에 맞춘 로그를 사용하세요. 시간 오프셋을 수동으로 조정할 수 있습니다.', 'muted')),
        chart('실측·시뮬레이션 비교', [
          { name: '실측', data: samplesForPlot(compared.pairs).map(p => ({ x: p.x, y: p.measured * 3.6 })) },
          { name: '예측', data: samplesForPlot(compared.pairs).map(p => ({ x: p.x, y: p.predicted * 3.6 })) },
        ], k === 'time' ? 's' : 'm', 'km/h'));
      }
    }
    output.append(box('로그 품질 및 선택 구간', stats([['중앙 샘플링 주기', data.period, 's', 4],
      ['긴 간격', data.gapCount], ['입력 표본', data.samples.length],
      ['빈 채널 셀', Object.values(data.missing).reduce((sum,n) => sum + n, 0)]]),
    el('p', '누락 값은 보간 없이 빈 구간으로 남깁니다. 다른 단위 채널을 중첩하면 계열별 단위를 확인하세요.', 'muted'),
    bar(label('기준축', axis), label('채널 1', left), label('채널 2', right), label('주행 랩', stint)),
    bar(label('구간 시작', start), label('구간 끝', finish), label('드라이버·로그 비교', compareLog),
      label('현재 차량의 랩 결과 비교', useSim), button('그래프 갱신', () => ctx.safe(draw), true))), plots);
    if (data.gps.length) output.append(box('GPS 평면 경로', trackMap(samplesForPlot(data.gps))));
    draw();
  }
  root.append(box('실차 CSV · 오프라인 분석',
    bar(label('로그 파일', filePicker('.csv,text/csv', (text, file) => load(text, file), ctx.error)),
      label('저장 로그', stored), button('선택 로그 열기', () => ctx.safe(() => {
        const log = logs.find(l => l.id === stored.value);
        if (!log) throw new Error('저장 로그를 선택하세요.');
        load(log.csv, log.name, log);
      }))),
    bar(label('로그 이름', name), label('드라이버', driver), label('시간 기준 오프셋 (s)', offset)),
    el('p', '첫 표본을 0초로 환산한 뒤 입력한 오프셋을 더합니다. 거리 비교는 CSV 거리 채널을 사용합니다. 실시간 CAN·텔레메트리는 미구현입니다.', 'muted')),
    controls, output);
  return root;
}
