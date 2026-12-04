// Inline SVG charts built with createElementNS. Text via textContent only.
import { formatMoney } from '../money.js';
import { formatDay } from '../dates.js';

const NS = 'http://www.w3.org/2000/svg';
function s(tag, attrs = {}, text = null) {
  const el = document.createElementNS(NS, tag);
  for (const k of Object.keys(attrs)) el.setAttribute(k, String(attrs[k]));
  if (text !== null) el.textContent = text;
  return el;
}

function short(c) {
  const p = Math.abs(c) / 100;
  const sign = c < 0 ? '\u2212' : '';
  if (p >= 1e6) return sign + '\u20b1' + (p / 1e6).toFixed(1) + 'M';
  if (p >= 1e4) return sign + '\u20b1' + Math.round(p / 1e3) + 'k';
  if (p >= 1e3) return sign + '\u20b1' + (p / 1e3).toFixed(1) + 'k';
  return sign + '\u20b1' + Math.round(p);
}

// Horizontal bars: rows [{label, value, prev?, color?}]
export function barChart(rows, { title = 'Bar chart' } = {}) {
  const W = 340;
  const rowH = 30;
  const labelW = 110;
  const valueW = 64;
  const H = rows.length * rowH + 8;
  const max = Math.max(1, ...rows.map((r) => Math.max(r.value, r.prev || 0)));
  const svg = s('svg', { viewBox: '0 0 ' + W + ' ' + H, class: 'chart', role: 'img', 'aria-label': title });
  svg.appendChild(s('title', {}, title));
  rows.forEach((r, i) => {
    const y = i * rowH + 4;
    const bw = W - labelW - valueW - 8;
    svg.appendChild(s('text', { x: 0, y: y + 17 }, r.label.length > 16 ? r.label.slice(0, 15) + '\u2026' : r.label));
    if (r.prev !== undefined) svg.appendChild(s('rect', { x: labelW, y: y + 16, width: Math.max(1, (r.prev / max) * bw), height: 6, rx: 3, class: 'bar-prev' }));
    const bar = s('rect', { x: labelW, y: y + 4, width: Math.max(1, (r.value / max) * bw), height: r.prev !== undefined ? 11 : 16, rx: 4, class: 'bar' });
    if (r.color) bar.style.fill = r.color;
    svg.appendChild(bar);
    svg.appendChild(s('text', { x: W, y: y + 17, 'text-anchor': 'end' }, short(r.value)));
  });
  return svg;
}

// Line chart: points [{date, value}], markers [{index, cls, label}]
export function lineChart(points, { title = 'Line chart', markers = [], zero = true, height = 170 } = {}) {
  const W = 340;
  const H = height;
  const padL = 44;
  const padB = 20;
  const padT = 10;
  const svg = s('svg', { viewBox: '0 0 ' + W + ' ' + H, class: 'chart', role: 'img', 'aria-label': title });
  svg.appendChild(s('title', {}, title));
  if (!points.length) return svg;
  const vals = points.map((p) => p.value);
  let min = Math.min(...vals, zero ? 0 : Infinity);
  let max = Math.max(...vals, zero ? 0 : -Infinity);
  if (min === max) {
    min -= 100;
    max += 100;
  }
  const x = (i) => padL + (points.length === 1 ? 0 : (i / (points.length - 1)) * (W - padL - 4));
  const y = (v) => padT + (1 - (v - min) / (max - min)) * (H - padT - padB);
  // axes labels
  for (const v of [max, (max + min) / 2, min]) {
    svg.appendChild(s('text', { x: padL - 6, y: y(v) + 3, 'text-anchor': 'end' }, short(Math.round(v))));
    svg.appendChild(s('line', { x1: padL, x2: W, y1: y(v), y2: y(v), class: 'axis' }));
  }
  if (zero && min < 0 && max > 0) svg.appendChild(s('line', { x1: padL, x2: W, y1: y(0), y2: y(0), class: 'zero' }));
  let d = '';
  points.forEach((p, i) => {
    d += (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(p.value).toFixed(1);
  });
  const area = d + 'L' + x(points.length - 1).toFixed(1) + ' ' + y(Math.max(min, 0)).toFixed(1) + 'L' + x(0).toFixed(1) + ' ' + y(Math.max(min, 0)).toFixed(1) + 'Z';
  svg.appendChild(s('path', { d: area, class: 'area' }));
  svg.appendChild(s('path', { d, class: 'line' }));
  for (const m of markers) {
    const p = points[m.index];
    if (!p) continue;
    const c = s('circle', { cx: x(m.index), cy: y(p.value), r: m.cls === 'low' ? 4.5 : 3, class: m.cls });
    if (m.label) c.appendChild(s('title', {}, m.label));
    svg.appendChild(c);
  }
  const first = points[0];
  const last = points[points.length - 1];
  if (first.date) {
    svg.appendChild(s('text', { x: padL, y: H - 4 }, formatDay(first.date, { weekday: false })));
    svg.appendChild(s('text', { x: W, y: H - 4, 'text-anchor': 'end' }, formatDay(last.date, { weekday: false })));
  }
  return svg;
}

export { formatMoney };

// Donut chart: rows [{label, value, color}]; total shown in the middle.
export function donutChart(rows, { title = 'Donut chart', centerLabel = 'Total', centerValue = null } = {}) {
  const size = 200;
  const r = 78;
  const sw = 26;
  const C = 2 * Math.PI * r;
  const total = rows.reduce((n, x) => n + x.value, 0);
  const svg = s('svg', { viewBox: '0 0 ' + size + ' ' + size, class: 'chart donut', role: 'img', 'aria-label': title });
  svg.appendChild(s('title', {}, title));
  svg.appendChild(s('circle', { cx: 100, cy: 100, r, fill: 'none', 'stroke-width': sw, class: 'donut-track' }));
  let acc = 0;
  const gap = rows.length > 1 ? 1.5 : 0;
  for (const x of rows) {
    if (!total || x.value <= 0) continue;
    const len = (x.value / total) * C;
    const seg = s('circle', { cx: 100, cy: 100, r, fill: 'none', 'stroke-width': sw, 'stroke-dasharray': Math.max(0.5, len - gap).toFixed(2) + ' ' + C.toFixed(2), 'stroke-dashoffset': (-acc).toFixed(2), transform: 'rotate(-90 100 100)' });
    seg.style.stroke = x.color || 'var(--accent)';
    svg.appendChild(seg);
    acc += len;
  }
  svg.appendChild(s('text', { x: 100, y: 94, 'text-anchor': 'middle', class: 'donut-label' }, centerLabel));
  svg.appendChild(s('text', { x: 100, y: 116, 'text-anchor': 'middle', class: 'donut-value' }, centerValue !== null ? centerValue : formatMoney(total)));
  return svg;
}

// Vertical columns: points [{label, value}], optional average line and highlighted index.
export function columnChart(points, { title = 'Column chart', avg = null, highlight = -1, labelEvery = 1 } = {}) {
  const W = 340;
  const H = 160;
  const padL = 36;
  const padB = 18;
  const padT = 8;
  const svg = s('svg', { viewBox: '0 0 ' + W + ' ' + H, class: 'chart', role: 'img', 'aria-label': title });
  svg.appendChild(s('title', {}, title));
  if (!points.length) return svg;
  const max = Math.max(1, ...points.map((p) => p.value), avg || 0);
  const n = points.length;
  const slot = (W - padL) / n;
  const bw = Math.max(2, Math.min(28, slot * 0.66));
  const y = (v) => padT + (1 - v / max) * (H - padT - padB);
  for (const v of [max, max / 2]) {
    svg.appendChild(s('line', { x1: padL, x2: W, y1: y(v), y2: y(v), class: 'axis' }));
    svg.appendChild(s('text', { x: padL - 4, y: y(v) + 3, 'text-anchor': 'end' }, short(Math.round(v))));
  }
  svg.appendChild(s('line', { x1: padL, x2: W, y1: y(0), y2: y(0), class: 'axis' }));
  points.forEach((p, i) => {
    const cx = padL + slot * i + slot / 2;
    if (p.value > 0) svg.appendChild(s('rect', { x: (cx - bw / 2).toFixed(1), y: y(p.value).toFixed(1), width: bw.toFixed(1), height: Math.max(1, y(0) - y(p.value)).toFixed(1), rx: Math.min(3, bw / 3).toFixed(1), class: i === highlight ? 'bar bar-hi' : 'bar' }));
    if (i % labelEvery === 0 || i === n - 1) svg.appendChild(s('text', { x: cx.toFixed(1), y: H - 4, 'text-anchor': 'middle' }, p.label));
  });
  if (avg) {
    svg.appendChild(s('line', { x1: padL, x2: W, y1: y(avg), y2: y(avg), class: 'avg' }));
    svg.appendChild(s('text', { x: W, y: y(avg) - 4, 'text-anchor': 'end', class: 'avg-text' }, 'avg ' + short(avg)));
  }
  return svg;
}
