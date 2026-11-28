import { $, el } from './ui/dom.mjs';
import { prepareVehicle, exampleVehicle, newVehicle, sanitizeVehicle } from './physics/vehicle.mjs';
import { makeTrack, exampleTrack } from './physics/lap.mjs';
import { setupView } from './ui/setup.mjs';
import { dashboardView, powerView, dynamicsView } from './ui/performance.mjs';
import { lapView } from './ui/lap.mjs';
import { suspensionView, optimizationView, telemetryView } from './ui/advanced.mjs';
import { referenceView } from './ui/reference.mjs';
import { openWorkspace, emptyWorkspace } from './storage.mjs';

const menus = [
  ['dashboard','Dashboard','대시보드', dashboardView],
  ['setup','Vehicle Setup','차량 파라미터', setupView],
  ['power','Powertrain','파워트레인 해석', powerView],
  ['suspension','Suspension','현가장치 해석', suspensionView],
  ['dynamics','Vehicle Dynamics','차량 동역학', dynamicsView],
  ['lap','Lap Simulation','주행 시뮬레이션', lapView],
  ['optimization','Optimization','설계 최적화', optimizationView],
  ['data','Data Analysis','실차 데이터 분석', telemetryView],
  ['reference','Engineering Reference','공학적 계산 근거', ctx => referenceView(ctx.vehicle, ctx.v)],
];
const byId = new Map(menus.map(menu => [menu[0], menu]));
let workspace = emptyWorkspace(), storage, view, selectedVehicle, selectedTrack;
let viewLifecycle, worker, workerReject;
let saving = false, busy = false;
const draft = () => ({ id: null, vehicle: newVehicle() });
const currentRecord = () => workspace.vehicles.find(row => row.id === selectedVehicle) ?? draft();
const currentTrack = () => workspace.tracks.find(row => row.id === selectedTrack);
const error = message => notice(message, true);
function notice(message, isError = false) {
  const node = $('#notice');
  node.hidden = !message;
  node.textContent = message ?? '';
  node.dataset.error = String(isError);
}
async function safe(fn) {
  try { return await fn(); }
  catch (e) { if (e.name !== 'AbortError') error(e.message || '작업을 완료하지 못했습니다.'); }
}
function permitted() {
  if (!authUid) throw new Error('팀 인증을 다시 확인해 주세요.');
}
async function persist(next) {
  permitted();
  if (!storage) throw new Error('브라우저 저장소를 열 수 없습니다. 브라우저 설정을 확인하세요.');
  if (saving) throw new Error('이전 저장이 진행 중입니다.');
  saving = true;
  try {
    const saved = await storage.save(next);
    permitted();
    workspace = saved;
  } finally { saving = false; }
}
function upsert(rows, row) {
  return rows.some(old => old.id === row.id) ? rows.map(old => old.id === row.id ? row : old) : [...rows, row];
}
function trackRecord(track, id) {
  if (!track || typeof track.name !== 'string' || !track.name.trim() || !Number.isFinite(track.start) ||
      track.start < 0 || !Number.isFinite(track.step)) throw new Error('트랙 JSON의 이름·해석 간격·시작 속도를 확인하세요.');
  makeTrack(track.points, track.closed, track.step);
  return { id: id ?? crypto.randomUUID(), name: track.name.trim().slice(0,100), closed: track.closed,
    step: track.step, start: track.start, source: track.source === 'example' ? 'example' : 'entered',
    points: track.points.map(({ x,y }) => ({ x,y })) };
}
async function saveVehicle(vehicle, id) {
  const model = sanitizeVehicle(vehicle);
  prepareVehicle(model);
  const record = { id: id ?? crypto.randomUUID(), vehicle: model };
  await persist({ ...workspace, vehicles: upsert(workspace.vehicles, record), activeVehicle: record.id });
  selectedVehicle = record.id;
  render();
  notice('차량을 저장했습니다. 입력을 변경한 차량은 새로 해석하세요.');
}
function trackChange(track, id) {
  const row = trackRecord(track, id);
  const previous = workspace.tracks.find(t => t.id === row.id);
  if (previous && JSON.stringify(previous) === JSON.stringify(row)) return { row: previous, next: workspace };
  return { row, next: { ...workspace, activeTrack: row.id, tracks: upsert(workspace.tracks, row),
    vehicles: workspace.vehicles.map(r => r.lap?.trackId === row.id ? { ...r, lap: undefined } : r) } };
}
async function saveTrack(track, id) {
  const { row, next } = trackChange(track, id);
  await persist(next);
  selectedTrack = row.id;
  render();
  notice('트랙을 저장했습니다.');
}
async function loadExampleTrack() {
  const existing = workspace.tracks.find(t => t.source === 'example' && t.name === exampleTrack().name);
  if (existing) return selectTrack(existing.id);
  return saveTrack(exampleTrack());
}
async function loadExample() {
  const previous = workspace.vehicles.find(r => r.vehicle.source === 'example' && r.vehicle.name === exampleVehicle().name);
  const builtTrack = exampleTrack();
  const row = workspace.tracks.find(t => t.source === 'example' && t.name === builtTrack.name) ?? trackRecord(builtTrack);
  const vehicle = previous ?? { id: crypto.randomUUID(), vehicle: exampleVehicle() };
  await persist({ ...workspace, activeVehicle: vehicle.id, activeTrack: row.id,
    vehicles: upsert(workspace.vehicles, vehicle), tracks: upsert(workspace.tracks, row) });
  selectedTrack = row.id; selectedVehicle = vehicle.id;
  render();
  notice('예제 차량과 가상 트랙을 불러왔습니다.');
}
function cancelTask() {
  worker?.terminate();
  worker = undefined;
  workerReject?.(new DOMException('해석 화면이 닫혔습니다.', 'AbortError'));
  workerReject = undefined;
  busy = false;
}
function task(operation, options = {}) {
  permitted();
  if (busy) throw new Error('해석이 진행 중입니다. 결과가 표시된 뒤 다시 실행하세요.');
  const vehicle = currentRecord().vehicle;
  worker = new Worker(new URL('./worker.mjs', import.meta.url), { type: 'module' });
  busy = true;
  return new Promise((resolve, reject) => {
    workerReject = reject;
    const settle = (error, value) => {
      worker?.terminate(); worker = undefined; workerReject = undefined; busy = false;
      if (error) reject(new Error(error)); else resolve(value);
    };
    worker.onmessage = event => settle(event.data.error, event.data.value);
    worker.onerror = () => settle('계산 모듈을 불러오지 못했습니다.');
    worker.postMessage({ operation, payload: { vehicle, ...options } });
  });
}
async function overview() {
  await safe(async () => {
    const record = currentRecord();
    if (!record.id) throw new Error('차량을 먼저 저장하세요.');
    const state = document.jvdsViewSignal;
    notice('파워트레인과 차량 동역학을 계산하고 있습니다…');
    const outcome = await task('overview');
    if (state.aborted) return;
    const row = { ...record, overview: { ...outcome, time: new Date().toISOString() } };
    await persist({ ...workspace, vehicles: upsert(workspace.vehicles, row) });
    if (selectedVehicle === row.id) {
      render();
      notice(outcome.performance.error || outcome.dynamics.error ? '입력이 충분한 항목만 계산했습니다.' : '성능 해석을 저장했습니다.');
    }
  });
}
async function lap(track, id) {
  const record = currentRecord();
  if (!record.id) throw new Error('차량을 먼저 저장하세요.');
  const state = document.jvdsViewSignal;
  notice('트랙의 구간별 가속·제동 한계를 계산하고 있습니다…');
  const revision = workspace.revision;
  const { next, row } = trackChange(track, id);
  const result = await task('lap', { track: row });
  if (state.aborted) return;
  if (revision !== workspace.revision) throw new Error('계산 중 차량 또는 트랙이 바뀌었습니다. 다시 실행하세요.');
  const save = { ...record, lap: { trackId: row.id, trackName: row.name, result } };
  await persist({ ...next, activeTrack: row.id, vehicles: upsert(next.vehicles, save) });
  selectedTrack = row.id;
  render();
  notice('랩 해석을 완료하고 트랙과 해석 결과를 저장했습니다.');
}
async function saveLog(log) {
  if (!log.name) throw new Error('로그 이름을 입력하세요.');
  const row = { ...log, id: crypto.randomUUID() };
  await persist({ ...workspace, logs: [...workspace.logs, row] });
  notice('실차 로그를 저장했습니다.');
  return row;
}
function selectTrack(id) {
  selectedTrack = id || null;
  render();
}
function navigate(id, updateHash = true) {
  if (!byId.has(id)) return;
  if (updateHash && location.hash !== '#' + id) history.pushState(null, '', '#' + id);
  view = id;
  render();
  $('#sidebar').classList.remove('open');
  $('#menu-toggle').setAttribute('aria-expanded', 'false');
  if (updateHash) { $('#page-title').focus({ preventScroll: true }); window.scrollTo(0, 0); }
}
function render() {
  if (!authUid || !view) return;
  viewLifecycle?.abort();
  if (worker) cancelTask();
  viewLifecycle = new AbortController();
  document.jvdsViewSignal = viewLifecycle.signal;
  const [id, english, korean, show] = byId.get(view);
  $('#page-en').textContent = english;
  $('#page-title').textContent = korean;
  $('#navigation').querySelectorAll('button').forEach(button => {
    if (button.dataset.view === id) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });
  const top = $('#vehicle-select');
  const options = [[null, '새 차량'], ...workspace.vehicles.map(row => [row.id, row.vehicle.source === 'example'
    ? `[예제] ${row.vehicle.name}` : row.vehicle.name])];
  top.replaceChildren(...options.map(([id, name]) => { const opt = el('option', name); opt.value = id ?? ''; return opt; }));
  top.value = selectedVehicle ?? '';
  const record = currentRecord(), track = currentTrack(), { vehicle } = record;
  const tag = $('#vehicle-origin');
  tag.textContent = ({ example: '예제 · 가상 데이터', measured: '실측 · 사용자 지정', unverified: '입력 · 출처 확인 필요' })[vehicle.source];
  tag.classList.toggle('example', vehicle.source === 'example');
  try {
    const v = prepareVehicle(vehicle);
    $('#panel').replaceChildren(show({
      workspace, record, track, vehicle, v, navigate, task, notice, safe, error, saveVehicle,
      loadExample, loadExampleTrack, saveTrack, selectTrack, saveLog, overview, lap,
      newVehicle() { selectedVehicle = null; render(); },
    }));
    notice(v.warnings.join(' '), !!v.warnings.length);
  } catch (e) {
    $('#panel').replaceChildren();
    error(e.message);
  }
}
function lock() {
  cancelTask();
  viewLifecycle?.abort();
  storage?.close();
  storage = undefined;
  workspace = emptyWorkspace();
  $('#panel').replaceChildren();
}
async function start() {
  const uid = authUid;
  authWatch(`members/${uid}`, snap => {
    if (snap.val() === true) return;
    lock();
    authDeny('팀 접근 권한이 만료되었습니다. 팀 관리자에게 문의하세요.');
  });
  const observer = new MutationObserver(() => {
    if ($('#auth-app').hidden) { observer.disconnect(); lock(); }
  });
  observer.observe($('#auth-app'), { attributes: true, attributeFilter: ['hidden'] });
  window.addEventListener('pagehide', event => { cancelTask(); if (event.persisted) lock(); });
  window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
  try {
    const repository = await openWorkspace(uid);
    if (authUid !== uid) { repository.close(); return; }
    storage = repository;
    workspace = await storage.read();
    if (authUid !== uid) return;
  } catch (e) {
    $('#panel').replaceChildren(el('p', e.message, 'warn'));
    error(e.message);
    return;
  }
  selectedVehicle = workspace.activeVehicle ?? workspace.vehicles[0]?.id ?? null;
  selectedTrack = workspace.activeTrack ?? workspace.tracks[0]?.id ?? null;
  const nav = $('#navigation');
  for (const [id, en, ko] of menus) {
    const button = el('button', ko); button.type = 'button'; button.dataset.view = id;
    button.append(el('span', en));
    button.addEventListener('click', () => navigate(id));
    nav.append(button);
  }
  $('#vehicle-select').addEventListener('change', event => {
    selectedVehicle = event.target.value || null;
    render();
  });
  $('#menu-toggle').addEventListener('click', event => event.target.setAttribute('aria-expanded',
    String($('#sidebar').classList.toggle('open'))));
  const hash = () => navigate(byId.has(location.hash.slice(1)) ? location.hash.slice(1) : 'dashboard', false);
  window.addEventListener('hashchange', hash);
  hash();
}

document.addEventListener('DOMContentLoaded', () => {
  if (typeof db === 'undefined' || typeof initAuth !== 'function') {
    $('#auth-status').textContent = 'Firebase 로그인 서비스를 불러오지 못했습니다. 연결을 확인한 뒤 새로고침하세요.';
    return;
  }
  initAuth(start, async user => (await user.getIdTokenResult()).signInProvider === 'password');
});
