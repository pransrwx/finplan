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
