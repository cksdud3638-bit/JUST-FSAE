import { el, button, bar, download } from './dom.mjs';
import { fmt, clamp } from '../physics/units.mjs';

export const colors = ['#65c7ff', '#ff6b75', '#71e1b4', '#ffc881', '#beaaff', '#ef8fcd', '#aadb74', '#a5adbd'];
const bg = '#121419', grid = '#313740', ink = '#bdc4d2';
const finite = Number.isFinite;
const bounds = (rows, key) => {
  let min = Infinity, max = -Infinity;
  for (const row of rows) if (finite(row[key])) { min = Math.min(min, row[key]); max = Math.max(max, row[key]); }
  if (min === Infinity) return [0, 1];
  if (max === min) return [min - 0.5, max + 0.5];
  return [min, max];
};
const resize = canvas => {
  const width = Math.max(1, canvas.clientWidth), height = Math.max(1, canvas.clientHeight);
  const dpi = Math.min(2, window.devicePixelRatio || 1);
  if (canvas.width !== Math.round(width * dpi) || canvas.height !== Math.round(height * dpi)) {
    canvas.width = Math.round(width * dpi); canvas.height = Math.round(height * dpi);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpi, 0, 0, dpi, 0, 0);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);
  ctx.font = '12px system-ui';
  return { ctx, width, height };
};
function onSize(node, draw) {
  requestAnimationFrame(draw);
  window.addEventListener('resize', draw, { signal: node.ownerDocument.jvdsViewSignal });
}
export function chart(title, series, xLabel, yLabel, { scatter = false } = {}) {
  const node = el('section', null, 'cardbox chart');
  node.append(el('h2', title));
  const all = series.flatMap(s => s.data);
  if (!all.some(p => finite(p.x) && finite(p.y))) {
    node.append(el('p', '표시할 데이터가 없습니다.', 'muted'));
    return node;
  }
  const legend = el('div', null, 'legend');
  series.forEach((s, i) => {
    const name = el('span', s.name);
    name.style.setProperty('--series', s.color ?? colors[i % colors.length]);
    legend.append(name);
  });
  const canvas = el('canvas');
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', `${title} · ${xLabel} × ${yLabel}`);
  const note = el('div', '그래프 위에서 값을 확인할 수 있습니다.', 'readout');
  const full = bounds(all, 'x'), y = bounds(all, 'y');
  let x = full.slice(), pointer = null, marker = null, selected = null;
  function draw() {
    const { ctx, width, height } = resize(canvas);
    const left = width > 400 ? 66 : 49, top = 13, right = width - 15, bottom = height - 36;
    const px = u => left + (u - x[0]) * (right - left) / (x[1] - x[0]);
    const py = v => bottom - (v - y[0]) * (bottom - top) / (y[1] - y[0]);
    let focus = null;
    ctx.strokeStyle = grid;
    ctx.fillStyle = ink;
    for (let i = 0; i <= 4; i++) {
      const u = x[0] + i * (x[1] - x[0]) / 4, v = y[0] + i * (y[1] - y[0]) / 4;
      ctx.beginPath();
      ctx.moveTo(px(u), top); ctx.lineTo(px(u), bottom);
      ctx.moveTo(left, py(v)); ctx.lineTo(right, py(v));
      ctx.stroke();
      ctx.textAlign = i === 0 ? 'left' : i === 4 ? 'right' : 'center';
      ctx.fillText(fmt(u), px(u), bottom + 15);
      ctx.textAlign = 'right';
      ctx.fillText(fmt(v), left - 6, py(v) + 4);
    }
    ctx.textAlign = 'center';
    ctx.fillText(xLabel, (right + left) / 2, height - 5);
    ctx.save();
    ctx.translate(12, (bottom + top) / 2); ctx.rotate(-Math.PI / 2); ctx.fillText(yLabel, 0, 0); ctx.restore();
    ctx.save();
    ctx.beginPath(); ctx.rect(left, top, right - left, bottom - top); ctx.clip();
    series.forEach((s, i) => {
      ctx.strokeStyle = ctx.fillStyle = s.color ?? colors[i % colors.length];
      ctx.lineWidth = 2;
      ctx.beginPath();
      let active = false;
      for (const p of s.data) {
        if (!finite(p.x) || !finite(p.y)) { active = false; continue; }
        const u = px(p.x), v = py(p.y);
        if (scatter) ctx.fillRect(u - 1.5, v - 1.5, 3, 3);
        else if (active) ctx.lineTo(u, v);
        else { ctx.moveTo(u, v); active = true; }
        if (pointer && u >= left && u <= right) {
          const distance = Math.hypot(pointer[0] - u, pointer[1] - v);
          if (!focus || focus.distance > distance) focus = { p, u, v, name: s.name, distance };
        }
      }
      if (!scatter) ctx.stroke();
    });
    if (finite(marker)) {
      ctx.strokeStyle = '#fff8'; ctx.beginPath(); ctx.moveTo(px(marker),top); ctx.lineTo(px(marker),bottom); ctx.stroke();
    }
    if (selected) {
      const u = px(selected.x), v = py(selected.y);
      ctx.fillStyle = '#fff'; ctx.strokeStyle = '#111'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(u, v, 5, 0, 2 * Math.PI); ctx.fill(); ctx.stroke();
    }
    if (focus && focus.distance < 65) {
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(focus.u, focus.v, 3, 0, 2 * Math.PI); ctx.fill();
      note.textContent = `${focus.name} · ${fmt(focus.p.x, 3)} ${xLabel} · ${fmt(focus.p.y, 3)} ${yLabel}`;
    } else note.textContent = '그래프 위에서 값을 확인할 수 있습니다.';
    ctx.restore();
  }
  function zoom(factor, anchor = 0.5) {
    const span = (x[1] - x[0]) * factor, fullSpan = full[1] - full[0];
    if (span >= fullSpan) x = full.slice();
    else if (span >= fullSpan / 256) {
      const low = clamp(x[0] + ((x[1] - x[0]) - span) * anchor, full[0], full[1] - span);
      x = [low, low + span];
    }
    draw();
  }
  canvas.addEventListener('pointermove', event => { pointer = [event.offsetX, event.offsetY]; draw(); });
  canvas.addEventListener('pointerleave', () => { pointer = null; draw(); });
  canvas.addEventListener('wheel', event => {
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    zoom(event.deltaY > 0 ? 1.35 : 0.75, event.offsetX / canvas.clientWidth);
  }, { passive: false });
  const pan = direction => {
    const span = x[1] - x[0];
    const low = clamp(x[0] + span * direction / 2, full[0], full[1] - span);
    x = [low, low + span]; draw();
  };
  node.append(legend, canvas, note, bar(button('확대', () => zoom(0.5)),
    button('축소', () => zoom(2)), button('←', () => pan(-1)), button('→', () => pan(1)),
    button('전체', () => { x = full.slice(); draw(); }),
    button('PNG', () => canvas.toBlob(blob => blob && download('jvds-graph.png', blob)))));
  onSize(node, draw);
  node.setMarker = value => { marker = value; draw(); };
  node.setPoint = point => { selected = point; draw(); };
  return node;
}
export function trackMap(points, { closed = false, trace, mode = 'speed' } = {}) {
  const canvas = el('canvas', null, 'map');
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', '평면 주행 경로');
  const [xmin, xmax] = bounds(points, 'x'), [ymin, ymax] = bounds(points, 'y');
  const maxSpeed = trace?.reduce((max, p) => Math.max(max, p.speed), 0) ?? 1;
  let cursor;
  function draw() {
    const { ctx, width, height } = resize(canvas), pad = 24;
    const scale = Math.max(1e-9, Math.min((width - 2 * pad) / (xmax - xmin), (height - 2 * pad) / (ymax - ymin)));
    const x = value => width / 2 + (value - (xmax + xmin) / 2) * scale;
    const y = value => height / 2 - (value - (ymax + ymin) / 2) * scale;
    ctx.strokeStyle = '#252b34'; ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 24; i < width; i += 28) { ctx.moveTo(i, 0); ctx.lineTo(i, height); }
    for (let i = 24; i < height; i += 28) { ctx.moveTo(0, i); ctx.lineTo(width, i); }
    ctx.stroke();
    const line = trace ?? (closed ? [...points, points[0]] : points);
    ctx.lineWidth = 4; ctx.lineCap = 'round';
    for (let i = 0; i < line.length - 1; i++) {
      const a = line[i], b = line[i + 1];
      ctx.strokeStyle = !trace ? '#64c4fc' : mode === 'state'
        ? a.brake > 0.01 ? '#ff6b75' : a.throttle > 0.01 ? '#71e1b4' : '#8993a5'
        : `hsl(${235 - 185 * a.speed / maxSpeed} 82% 63%)`;
      ctx.beginPath(); ctx.moveTo(x(a.x), y(a.y)); ctx.lineTo(x(b.x), y(b.y)); ctx.stroke();
    }
    if (points.length) {
      ctx.fillStyle = '#fff'; ctx.fillRect(x(points[0].x) - 3, y(points[0].y) - 3, 6, 6);
      ctx.fillText('START', x(points[0].x) + 8, y(points[0].y) - 8);
    }
    if (cursor) {
      ctx.fillStyle = '#fff'; ctx.strokeStyle = '#262a31'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(x(cursor.x), y(cursor.y), 6, 0, 2 * Math.PI); ctx.fill(); ctx.stroke();
    }
  }
  onSize(canvas, draw);
  canvas.setPosition = point => { cursor = point; draw(); };
  return canvas;
}
export function geometryView() {
  const canvas = el('canvas', null, 'geometry');
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', '회전과 확대가 가능한 서스펜션 3D 형상');
  let azimuth = -0.53, elevation = 0.42, zoom = 1, drag, solution;
  function draw() {
    const { ctx, width, height } = resize(canvas);
    if (!solution) return;
    const { points, links } = solution;
    const all = Object.values(points);
    const center = [0, 1, 2].map(axis => (Math.max(...all.map(p => p[axis])) + Math.min(...all.map(p => p[axis]))) / 2);
    const size = Math.max(...all.map(p => Math.hypot(...p.map((x, i) => x - center[i]))));
    const scale = zoom * Math.min(width,height) * 0.44 / size;
    const project = ([a, b, c]) => {
      const x = a - center[0], y = b - center[1], z = c - center[2];
      const u = x * Math.cos(azimuth) - y * Math.sin(azimuth);
      const v = x * Math.sin(azimuth) + y * Math.cos(azimuth);
      return [width / 2 + u * scale, height / 2 - (z * Math.cos(elevation) - v * Math.sin(elevation)) * scale];
    };
    ctx.lineWidth = 3;
    links.forEach(([a, b], i) => {
      ctx.strokeStyle = colors[Math.floor(i / 2) % colors.length];
      ctx.beginPath(); ctx.moveTo(...project(points[a])); ctx.lineTo(...project(points[b])); ctx.stroke();
    });
    for (const [key, p] of Object.entries(points)) {
      const [x, y] = project(p);
      ctx.fillStyle = '#e6edf5'; ctx.beginPath(); ctx.arc(x, y, 4, 0, 2 * Math.PI); ctx.fill();
      if (['wheel', 'rack', 'upper_ball', 'lower_ball', 'rocker_damper'].includes(key)) ctx.fillText(key, x + 8, y - 4);
    }
  }
  canvas.addEventListener('pointerdown', e => { canvas.setPointerCapture(e.pointerId); drag = [e.clientX, e.clientY]; });
  canvas.addEventListener('pointermove', e => {
    if (!drag) return;
    azimuth += (e.clientX - drag[0]) * 0.01; elevation += (e.clientY - drag[1]) * 0.01;
    drag = [e.clientX, e.clientY]; draw();
  });
  for (const event of ['pointerup', 'pointercancel']) canvas.addEventListener(event, () => { drag = null; });
  canvas.addEventListener('wheel', e => { e.preventDefault(); zoom = clamp(zoom * (e.deltaY > 0 ? 0.9 : 1.1),0.3,5); draw(); }, { passive: false });
  onSize(canvas, draw);
  return { canvas, set(value) { solution = value; draw(); }, reset() { azimuth = -0.53; elevation = 0.42; zoom = 1; draw(); } };
}
