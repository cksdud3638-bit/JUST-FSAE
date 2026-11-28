import { fmt } from '../physics/units.mjs';

export const $ = (id, root = document) => root.querySelector(id);
export const el = (tag, text, className) => {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
};
export function button(label, click, primary = false) {
  const node = el('button', label, primary ? 'primary' : '');
  node.type = 'button';
  node.addEventListener('click', click);
  return node;
}
export function select(options, value) {
  const node = el('select');
  for (const [key, label] of options) {
    const option = el('option', label);
    option.value = key;
    node.append(option);
  }
  if (value != null) node.value = value;
  return node;
}
export function input(value = '', type = 'text') {
  const node = el('input');
  node.type = type;
  node.value = value ?? '';
  if (type === 'number') node.step = 'any';
  return node;
}
export function label(title, control) {
  const node = el('label', null, 'field');
  node.append(el('span', title), control);
  return node;
}
export function bar(...children) {
  const node = el('div', null, 'bar');
  node.append(...children);
  return node;
}
export function box(title, ...children) {
  const node = el('section', null, 'cardbox');
  if (title) node.append(el('h2', title));
  node.append(...children);
  return node;
}
export function table(headers, rows) {
  const wrap = el('div', null, 'table-wrap');
  const node = el('table');
  const head = node.createTHead().insertRow();
  for (const h of headers) {
    const cell = el('th', h);
    cell.scope = 'col';
    head.append(cell);
  }
  const body = node.createTBody();
  for (const row of rows) {
    const tr = body.insertRow();
    for (const value of row) {
      const cell = tr.insertCell();
      if (value instanceof Node) cell.append(value);
      else cell.textContent = value ?? '—';
    }
  }
  wrap.append(node);
  return wrap;
}
export function stats(rows) {
  const node = el('div', null, 'stat-grid');
  for (const [title, value, unit, digits] of rows) {
    const card = el('div', null, 'stat');
    const number = el('strong', typeof value === 'string' ? value : fmt(value, digits));
    if (Number.isFinite(value) && unit) number.append(el('small', unit));
    card.append(el('span', title), number);
    node.append(card);
  }
  return node;
}
export function download(filename, content, type = 'application/octet-stream') {
  const blob = content instanceof Blob ? content : new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const anchor = el('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function filePicker(accept, callback, error) {
  const file = input('', 'file');
  file.accept = accept;
  file.addEventListener('change', async () => {
    try {
      if (file.files[0]?.size > 15_000_000) throw new Error('최대 15 MB 파일을 지원합니다.');
      if (file.files[0]) await callback(await file.files[0].text(), file.files[0].name);
    } catch (e) { error(e.message); }
    finally { file.value = ''; }
  });
  return file;
}
