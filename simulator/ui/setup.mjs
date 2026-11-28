import { el, box, bar, label, button, select, input, filePicker, download, stats } from './dom.mjs';
import { groups, readField, displayField, fieldApplied, sanitizeVehicle, newVehicle, prepareVehicle } from '../physics/vehicle.mjs';
import { engineFromCSV, engineToCSV } from '../io.mjs';

export const sources = [['unverified', '입력 · 출처 확인 필요'], ['measured', '실측 · 사용자가 확인'], ['example', '예제 · 가상 데이터']];
export function setupView(ctx) {
  const vehicle = ctx.vehicle;
  const name = input(vehicle.name), season = input(vehicle.season), source = select(sources, vehicle.source);
  const notes = el('textarea'); notes.value = vehicle.notes; notes.rows = 2;
  name.maxLength = 100; name.required = true; season.maxLength = 20; notes.maxLength = 2000;
  const root = el('form', null, 'stack');
  const missing = !ctx.record.id;
  root.append(box('모델 정보', bar(label('차량명', name), label('시즌', season), label('데이터 출처', source)),
    label('출처 및 가정 메모', notes), stats([['총질량 · 드라이버 포함', ctx.v.total, 'kg'],
      ['최종 감속비 · 현재 저장 값', ctx.v.final, '']]),
    el('p', 'JUST 차량의 엔진은 2009 Honda CBR600RR PC40 599 cc에 흡기 리스트릭터를 적용한 구성입니다. RPM별 토크·출력은 다이나모 데이터나 출처를 기록한 사용자 값을 입력하세요.', 'muted')));
  const controls = [];
  for (const [title, fields] of groups) {
    const grid = el('div', null, 'grid');
    for (const field of fields) {
      const [key, title, unitList, type, required] = field;
      const units = unitList.split(' ');
      let control, unitControl;
      const text = `${title}${required ? ' *' : ''}${fieldApplied(key) ? '' : ' · 기록용'}`;
      const value = vehicle.params[key];
      if (type === 'select') control = select([['', '선택'], ['RWD', 'RWD · 후륜'], ['FWD', 'FWD · 전륜'], ['AWD', 'AWD · 이상 배분']], value);
      else if (type === 'notes') {
        control = el('textarea'); control.value = value ?? ''; control.rows = key === 'hardpoints' ? 5 : 2;
      } else control = input(displayField(value, units[0]), ['text','gears'].includes(type) ? 'text' : 'number');
      control.setAttribute('aria-label', title);
      const body = el('span', null, 'units');
      body.append(control);
      if (units.length > 1 && type !== 'select') {
        unitControl = select(units.map(u => [u, u]));
        unitControl.className = 'unit-select';
        unitControl.setAttribute('aria-label', `${title} 단위`);
        let previous = units[0];
        unitControl.addEventListener('change', () => {
          try {
            if (control.value !== '') control.value = displayField(readField(field, control.value, previous), unitControl.value);
            previous = unitControl.value;
          } catch (error) { unitControl.value = previous; ctx.notice(error.message, true); }
        });
        body.append(unitControl);
      } else if (units[0] && type !== 'select') body.append(el('span', units[0], 'unit'));
      const wrapper = label(text, body);
      if (type === 'notes') wrapper.classList.add('span-all');
      grid.append(wrapper);
      controls.push({ field, control, unit: () => unitControl?.value ?? units[0] });
    }
    root.append(box(title, grid));
  }
  const engine = el('textarea');
  engine.rows = 8;
  engine.value = engineToCSV(vehicle.engine);
  engine.spellcheck = false;
  const readEngine = () => engineFromCSV(engine.value);
  root.append(box('RPM별 엔진 데이터', el('p', 'CSV를 직접 붙여넣거나 가져옵니다. 헤더는 rpm,torque_nm 또는 rpm,power_kw 또는 rpm,power_ps입니다. RPM은 오름차순입니다.', 'muted'),
    label('엔진 데이터 CSV', engine), bar(label('엔진 CSV 가져오기', filePicker('.csv,text/csv', text => {
      engine.value = engineToCSV(engineFromCSV(text));
    }, ctx.error)), button('엔진 CSV 다운로드', () => ctx.safe(() => download('jvds-engine.csv', engineToCSV(readEngine()), 'text/csv'))))));
  const submit = el('button', '차량 저장', 'primary');
  submit.type = 'submit';
  function formVehicle() {
    const params = {};
    for (const { field, control, unit } of controls) {
      const value = readField(field, control.value, unit());
      if (value !== undefined && value !== '') params[field[0]] = value;
    }
    const model = sanitizeVehicle({ name: name.value, season: season.value, source: source.value,
      notes: notes.value, params, engine: readEngine() });
    prepareVehicle(model);
    return model;
  }
  root.addEventListener('submit', event => {
    event.preventDefault();
    ctx.safe(() => ctx.saveVehicle(formVehicle(), ctx.record.id));
  });
  const tools = bar(submit, button('차량 JSON 다운로드', () => ctx.safe(() =>
    download('jvds-vehicle.json', JSON.stringify({ type: 'jvds-vehicle', version: 1, vehicle: formVehicle() }, null, 2), 'application/json'))));
  const actions = bar(button('신규 모델', () => ctx.newVehicle()),
    button('예제 차량 불러오기', () => ctx.safe(ctx.loadExample)),
    label('차량 JSON 가져오기', filePicker('.json,application/json', async text => {
      const doc = JSON.parse(text);
      if (doc?.type !== 'jvds-vehicle' || doc.version !== 1) throw new Error('JVDS 차량 JSON 버전을 확인하세요.');
      const model = sanitizeVehicle(doc.vehicle);
      prepareVehicle(model);
      await ctx.saveVehicle(model);
    }, ctx.error)));
  if (!missing) tools.append(button('현재 입력을 새 모델로 복제', () => ctx.safe(() => {
    const model = formVehicle();
    model.name = `${model.name.slice(0,90)} · 복제`;
    return ctx.saveVehicle(model);
  })));
  const headerTools = box(null, actions, el('p', '* 기본 해석에 필요한 항목입니다. 일부 값은 좌표·스프로킷으로 계산할 수 있습니다. 기록용 항목은 현재 동역학 계산에 사용하지 않습니다.', 'muted'));
  root.prepend(headerTools);
  root.append(box(null, tools));
  return root;
}
