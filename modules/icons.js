// Static, hardcoded line icon set. 24px grid, 1.75px stroke, currentColor.
// Icons are built with createElementNS from this map only; nothing dynamic is parsed.

const P = (d) => ['path', { d }];
const C = (cx, cy, r) => ['circle', { cx, cy, r }];
const R = (x, y, width, height, rx) => ['rect', { x, y, width, height, rx }];

export const ICONS = Object.freeze({
  home: [P('M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z')],
  list: [P('M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01')],
  'pie-chart': [P('M21 12A9 9 0 1 1 12 3v9z'), P('M15 3.5A9 9 0 0 1 20.5 9H15z')],
  calendar: [R(3, 5, 18, 16, 2), P('M16 3v4M8 3v4M3 10h18')],
  message: [P('M21 12a8 8 0 0 1-11.6 7.1L4 21l1.9-5.4A8 8 0 1 1 21 12z')],
  plus: [P('M12 5v14M5 12h14')],
  minus: [P('M5 12h14')],
  sliders: [P('M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12'), C(16, 6, 2), C(10, 12, 2), C(18, 18, 2)],
  camera: [P('M3 8a2 2 0 0 1 2-2h2.5L9 4h6l1.5 2H19a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z'), C(12, 13, 3.5)],
  mic: [R(9, 3, 6, 11, 3), P('M5 11a7 7 0 0 0 14 0M12 18v3')],
  search: [C(11, 11, 7), P('M20 20l-3.5-3.5')],
  settings: [P('M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1'), C(15, 6, 2), C(9, 12, 2), C(17, 18, 2)],
  wallet: [P('M3 7a2 2 0 0 1 2-2h13v2'), R(3, 7, 18, 13, 2), P('M16.5 13.5h.01')],
  bank: [P('M3 10l9-6 9 6M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 21h18')],
  card: [R(2, 5, 20, 14, 2), P('M2 10h20M6 15h4')],
  cash: [R(2, 6, 20, 12, 2), C(12, 12, 2.5), P('M6 12h.01M18 12h.01')],
  phone: [R(7, 2, 10, 20, 2), P('M11 18h2')],
  'trending-up': [P('M3 17l6-6 4 4 8-8M15 7h6v6')],
  target: [C(12, 12, 9), C(12, 12, 5), C(12, 12, 1)],
  users: [C(9, 8, 3.5), P('M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5a6.5 6.5 0 0 1 3.5 5.5')],
  repeat: [P('M17 2l4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 0 1-3 3H3')],
  receipt: [P('M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2zM9 8h6M9 12h6M9 16h3')],
  download: [P('M12 3v12M7 10l5 5 5-5M4 20h16')],
  upload: [P('M12 15V3M7 8l5-5 5 5M4 20h16')],
  shield: [P('M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z')],
  lock: [R(5, 11, 14, 10, 2), P('M8 11V7a4 4 0 0 1 8 0v4')],
  sun: [C(12, 12, 4), P('M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4')],
  moon: [P('M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z')],
  chevron: [P('M9 6l6 6-6 6')],
  check: [P('M5 12.5l4.5 4.5L19 7')],
  x: [P('M6 6l12 12M18 6L6 18')],
  alert: [P('M12 3L2 20h20zM12 10v4M12 17h.01')],
  undo: [P('M9 14L4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3')],
  trash: [P('M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3')],
  copy: [R(9, 9, 12, 12, 2), P('M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1')],
  filter: [P('M3 5h18l-7 8v6l-4 2v-8z')],
  food: [P('M7 3v8M4 3v5a3 3 0 0 0 6 0V3M7 11v10M17 3c-2 0-3 2.5-3 6s1 4 3 4v8')],
  bus: [R(4, 3, 16, 15, 2), P('M4 11h16M8 21v-3M16 21v-3M8 15h.01M16 15h.01')],
  wifi: [P('M2 9a15 15 0 0 1 20 0M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0M12 19.5h.01')],
  shirt: [P('M8 3L3 6l2 5 3-1v11h8V10l3 1 2-5-5-3a4 4 0 0 1-8 0z')],
  droplet: [P('M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z')],
  house: [P('M4 11l8-7 8 7M6 9.5V20h12V9.5M10 20v-5h4v5')],
  info: [C(12, 12, 9), P('M12 11v5M12 8h.01')],
  sparkle: [P('M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z')],
  box: [P('M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10')],
  heart: [P('M12 20s-7-4.5-9-9a4.8 4.8 0 0 1 9-3 4.8 4.8 0 0 1 9 3c-2 4.5-9 9-9 9z')],
  briefcase: [R(3, 7, 18, 13, 2), P('M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 13h18')],
  gift: [R(3, 8, 18, 4, 1), P('M5 12v9h14v-9M12 8v13M12 8C10 4 7 4 7 6s3 2 5 2c2 0 5 0 5-2s-3-2-5 2')],
  more: [C(6, 12, 1.25), C(12, 12, 1.25), C(18, 12, 1.25)],
});

export const ICON_KEYS = Object.freeze(Object.keys(ICONS));

export function hasIcon(key) {
  return typeof key === 'string' && Object.prototype.hasOwnProperty.call(ICONS, key);
}

const NS = 'http://www.w3.org/2000/svg';

export function icon(key, size = 24) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.75');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.classList.add('icon');
  const parts = hasIcon(key) ? ICONS[key] : ICONS.more;
  for (const [tag, attrs] of parts) {
    const el = document.createElementNS(NS, tag);
    for (const k of Object.keys(attrs)) el.setAttribute(k, String(attrs[k]));
    svg.appendChild(el);
  }
  return svg;
}
