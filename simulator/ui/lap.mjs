import { el, box, bar, button, table, input, label, select, stats, filePicker, download } from './dom.mjs';
import { chart, trackMap, colors } from './charts.mjs';
import { fmt, G, fromSI, toSI } from '../physics/units.mjs';
import { makeTrack } from '../physics/lap.mjs';
import { trackFromCSV, writeCSV, lapToCSV } from '../io.mjs';

function indexAt(trace, target) {
  let lo = 0, hi = trace.length - 1;
  while (hi - lo > 1) {
    const middle = (lo + hi) >> 1;
    if (trace[middle].time <= target) lo = middle;
    else hi = middle;
  }
  return lo;
}
function lapResults(ctx, result, track) {
  const root = el('div', null, 'stack'), trace = result.trace;
  const viewSignal = document.jvdsViewSignal;
  const chartState = select([['speed', '속도'], ['state', '구동·제동 구간']]);
  let map = trackMap(track.points, { closed: track.closed, trace });
  const holder = el('div'); holder.append(map);
  const play = button('재생', toggle, true), seek = input(0, 'range'), readout = el('div', null, 'readout');
  seek.min = 0; seek.max = result.time; seek.step = 0.001;
  seek.setAttribute('aria-label', '랩 시뮬레이션 재생 위치');
  const multiplier = select([['0.25','0.25×'],['0.5','0.5×'],['1','1×'],['2','2×'],['4','4×']], '1');
  const axis = select([['distance', '거리'], ['time', '시간']]);
  const plotSection = el('div', null, 'stack');
  const stride = Math.max(1, Math.ceil(trace.length / 2200));
  const sampled = trace.filter((_,i) => i % stride === 0 || i === trace.length - 1);
  const gg = chart('랩 G-G Diagram', [{ name: '노드별 가속도', data: sampled.map(p => ({ x: p.ay / G, y: p.ax / G })) }],
    '횡 G', '종 G', { scatter: true });
  let t = 0, playing = false, previous, plots = [];
  function charts() {
    const key = axis.value, x = key === 'distance' ? 'm' : 's';
    const make = (name, fn, color) => ({ name, color, data: sampled.map(p => ({ x: p[key], y: fn(p) })) });
    plots = [
      chart('주행 속도와 코너링 상한', [make('차속', p => p.speed * 3.6), make('코너링 상한', p => p.cornerLimit * 3.6, colors[3])], x, 'km/h'),
      chart('엔진 회전수', [make('RPM', p => p.omega == null ? null : fromSI(p.omega, 'RPM'))], x, 'RPM'),
      chart('종·횡가속도', [make('종가속도', p => p.ax / G), make('횡가속도', p => p.ay / G, colors[2])], x, 'G'),
      chart('구동 및 제동 요구량', [make('구동', p => p.throttle == null ? null : p.throttle * 100, colors[2]),
        make('제동', p => p.brake == null ? null : p.brake * 100, colors[1])], x, '%'),
    ];
    plotSection.replaceChildren(...plots);
    update();
  }
  function update() {
    const i = indexAt(trace, t), a = trace[i], b = trace[i + 1];
    const dt = Math.max(0, Math.min(b.time - a.time, t - a.time));
    const ds = a.speed * dt + 0.5 * a.ax * dt ** 2;
    const f = Math.max(0, Math.min(1, ds / (b.distance - a.distance)));
    const speed = a.speed + a.ax * dt;
    map.setPosition({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f });
    const position = a.distance + (b.distance - a.distance) * f;
    const chosen = axis.value === 'distance' ? position : t;
    for (const plot of plots) plot.setMarker?.(chosen);
    const ax = a.ax / G, ay = speed ** 2 * a.curvature / G;
    gg.setPoint?.({ x: ay, y: ax });
    seek.value = t;
    readout.textContent = `${fmt(t)} s · ${fmt(position)} m · ${fmt(speed * 3.6)} km/h · ${a.gear ?? '—'}단 · ${a.omega == null ? '—' : fmt(fromSI(a.omega, 'RPM'), 0)} RPM · 종 ${fmt(ax)} G · 횡 ${fmt(ay)} G`;
  }
  function frame(now) {
    if (!playing || viewSignal.aborted) return;
    if (previous != null && now - previous < 33) { requestAnimationFrame(frame); return; }
    if (previous != null) t = Math.min(result.time, t + Math.min(0.2, (now - previous) / 1000) * Number(multiplier.value));
    previous = now;
    update();
    if (t >= result.time) toggle();
    else requestAnimationFrame(frame);
  }
  function toggle() {
    playing = !playing;
    previous = null;
    play.textContent = playing ? '일시정지' : '재생';
    if (playing) { if (t >= result.time) t = 0; requestAnimationFrame(frame); }
  }
  seek.addEventListener('input', () => { t = Number(seek.value); update(); });
  chartState.addEventListener('change', () => {
    const next = trackMap(track.points, { closed: track.closed, trace, mode: chartState.value });
    map.replaceWith(next); map = next; update();
  });
  axis.addEventListener('change', charts);
  const brakingStarts = trace.filter((p, i) => p.brake > 0.01 && !(trace[i - 1]?.brake > 0.01));
  const corners = trace.filter((p,i) => Math.abs(p.curvature) >= 0.015 &&
    (Math.abs(trace[i - 1]?.curvature ?? 0) < 0.015 || Math.sign(trace[i - 1]?.curvature) !== Math.sign(p.curvature)));
  root.append(box(track.name,
    stats([['예상 랩타임', result.time, 's'], ['트랙 거리', result.distance, 'm'],
      ['최고 속도', result.top * 3.6, 'km/h'], ['평균 속도', result.average * 3.6, 'km/h'],
      ['수렴 반복', result.iterations]]),
    ...(result.warnings ?? []).map(text => el('p', text, 'warn')),
    bar(play, label('재생 속도', multiplier), label('트랙 색상', chartState),
      button('랩 결과 CSV 다운로드', () => download('jvds-lap.csv', lapToCSV(result), 'text/csv'))),
    holder, seek, readout, el('p', '구동·제동 색상에서 녹색은 구동, 빨간색은 제동입니다. 재생 위치의 가속도는 계산된 경로를 따릅니다.', 'hint')),
    box('코너 및 제동 시작 위치', table(['분류', '거리 (m)', '속도 (km/h)', '코너 상한 (km/h)'],
      [...corners.map(p => ['코너', p]), ...brakingStarts.map(p => ['제동', p])].sort((a,b) => a[1].distance - b[1].distance)
        .map(([name,p]) => [name,fmt(p.distance),fmt(p.speed * 3.6),fmt(p.cornerLimit * 3.6)]))),
    box(null, label('그래프 기준축', axis)), plotSection, gg);
  requestAnimationFrame(() => { if (!viewSignal.aborted) charts(); });
  return root;
}

export function lapView(ctx) {
  const current = ctx.track;
  const root = el('div', null, 'stack');
  const name = input(current?.name ?? ''), mode = select([['m', 'XY (m)'], ['mm', 'XY (mm)'], ['gps', 'GPS (위도·경도)'], ['segments', '직선·원호']]);
  const closed = input('', 'checkbox'); closed.checked = current?.closed ?? true;
  const spacing = input(current?.step ?? 3, 'number');
  const start = input(current ? current.start * 3.6 : 0, 'number');
  const csv = el('textarea'); csv.rows = 6; csv.spellcheck = false;
  const initial = current?.points ? writeCSV(['x','y'], current.points) : 'x,y\n';
  csv.value = initial;
  const formats = { m: 'x,y', mm: 'x,y', gps: 'lat,lon', segments: 'type,length_m,radius_m,angle_deg' };
  const example = { m: 'x,y\n0,0\n10,0\n20,0', mm: 'x,y\n0,0\n10000,0\n20000,0',
    gps: 'lat,lon\n35.00000,127.00000\n35.00005,127.00010\n35.00010,127.00020',
    segments: 'type,length_m,radius_m,angle_deg\nstraight,60,,\narc,,18,180\nstraight,60,,\narc,,18,180' };
  const format = el('code', formats[mode.value]);
  mode.addEventListener('change', () => { format.textContent = formats[mode.value]; });
  const trackOptions = select([['', '새 트랙'], ...ctx.workspace.tracks.map(track => [track.id, track.name])], current?.id ?? '');
  trackOptions.addEventListener('change', () => ctx.selectTrack(trackOptions.value));
  name.maxLength = 100;
  function getTrack() {
    if (!name.value.trim()) throw new Error('트랙 이름을 입력하세요.');
    const points = trackFromCSV(csv.value, mode.value), step = toSI(spacing.value, 'm'), u = toSI(start.value, 'km/h');
    if (u < 0) throw new Error('구간 시작 속도를 확인하세요.');
    makeTrack(points, closed.checked, step);
    return { name: name.value.trim(), points, closed: closed.checked, step, start: u,
      source: current?.source === 'example' && csv.value === initial ? 'example' : 'entered' };
  }
  root.append(box('트랙 및 주행 조건', bar(label('저장 트랙', trackOptions),
    button('예제 트랙 불러오기', () => ctx.safe(ctx.loadExampleTrack)),
    label('트랙 JSON 가져오기', filePicker('.json,application/json', text => {
      const doc = JSON.parse(text);
      if (doc?.type !== 'jvds-track' || doc.version !== 1) throw new Error('JVDS 트랙 JSON 버전을 확인하세요.');
      return ctx.saveTrack(doc.track);
    }, ctx.error))),
  bar(label('트랙 이름', name), label('좌표 형식', mode), label('해석 최대 간격 (m)', spacing),
    label('개방 트랙 시작 속도 (km/h)', start), label('폐곡선', closed)),
  el('p', 'CSV 헤더 ', 'muted'), format, label('트랙 좌표·구간 CSV', csv),
  bar(label('트랙 CSV 가져오기', filePicker('.csv,text/csv', text => { trackFromCSV(text, mode.value); csv.value = text; }, ctx.error)),
    button('입력 형식 예시 채우기', () => { csv.value = example[mode.value]; }),
    button('트랙 저장', () => ctx.safe(() => ctx.saveTrack(getTrack(), current?.id))),
    button('입력한 트랙으로 랩 계산', () => ctx.safe(() => ctx.lap(getTrack(), current?.id)), true),
    button('좌표 CSV 다운로드', () => ctx.safe(() => download('jvds-track.csv', writeCSV(['x','y'], getTrack().points), 'text/csv'))),
    button('트랙 JSON 다운로드', () => ctx.safe(() => download('jvds-track.json',
      JSON.stringify({ type: 'jvds-track', version: 1, track: getTrack() }, null, 2), 'application/json'))))));
  if (current?.source === 'example') root.append(box(null, el('p', '예제 · 가상 트랙', 'warn')));
  if (ctx.record.lap && ctx.record.lap.trackId === current?.id) root.append(lapResults(ctx, ctx.record.lap.result, current));
  else if (current) {
    const path = makeTrack(current.points, current.closed, current.step);
    root.append(box('저장 트랙 미리보기', stats([['트랙 거리', path.distance, 'm']]),
      ...path.warnings.map(msg => el('p', msg, 'warn')), trackMap(current.points, { closed: current.closed })));
  }
  return root;
}
