// DOM helpers. All text goes through textContent; never HTML strings.
import { icon } from '../icons.js';
import { formatMoney } from '../money.js';

export function h(tag, props = null, ...children) {
  const el = document.createElement(tag);
  if (props) {
    for (const k of Object.keys(props)) {
      const v = props[k];
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') el.className = Array.isArray(v) ? v.filter(Boolean).join(' ') : v;
      else if (k === 'text') el.textContent = String(v);
      else if (k === 'on') for (const ev of Object.keys(v)) el.addEventListener(ev, v[ev]);
      else if (k === 'attrs') for (const a of Object.keys(v)) {
        if (v[a] !== null && v[a] !== undefined && v[a] !== false) el.setAttribute(a, v[a] === true ? '' : String(v[a]));
      }
      else if (k === 'style') for (const s of Object.keys(v)) el.style.setProperty(s, v[s]);
      else if (k === 'dataset') for (const d of Object.keys(v)) el.dataset[d] = String(v[d]);
      else if (k in el) el[k] = v;
      else el.setAttribute(k, String(v));
    }
  }
  append(el, children);
  return el;
}

export function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export function clear(el) {
  while (el.firstChild) el.removeChild(el.firstChild);
  return el;
}

export function ico(name, size) {
  return icon(name, size);
}

export function iconButton(name, label, onClick, cls = '') {
  return h('button', { class: ['icon-btn', cls], type: 'button', attrs: { 'aria-label': label, title: label }, on: { click: onClick } }, icon(name));
}

export function button(label, onClick, { kind = 'secondary', iconName = null, cls = '', disabled = false, type = 'button' } = {}) {
  return h('button', { class: ['btn', 'btn-' + kind, cls], type, disabled, on: onClick ? { click: onClick } : null }, iconName ? icon(iconName, 20) : null, h('span', { text: label }));
}

export function money(c, opts) {
  return formatMoney(c, opts);
}

export function moneySpan(c, cls = '', opts) {
  return h('span', { class: ['num', cls], text: formatMoney(c, opts) });
}

export function card(...children) {
  return h('section', { class: 'card' }, ...children);
}

export function sectionTitle(text, right = null) {
  return h('div', { class: 'section-title' }, h('h2', { text }), right);
}

export function badge(iconKey, color, size = 36) {
  const b = h('span', { class: 'badge', attrs: { 'aria-hidden': 'true' } }, icon(iconKey, Math.round(size * 0.55)));
  b.style.setProperty('--badge-color', color || '#78716C');
  b.style.width = size / 16 + 'rem';
  b.style.height = size / 16 + 'rem';
  return b;
}

export function progress(pct, status = 'green', label = '') {
  const p = Math.max(0, Math.min(100, pct));
  const bar = h('div', { class: ['progress', 'progress-' + status], attrs: { role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.round(pct)), 'aria-label': label || null } }, h('div', { class: 'progress-fill' }));
  bar.firstChild.style.width = p + '%';
  return bar;
}

export function emptyState(iconName, text, actionLabel = null, action = null) {
  return h('div', { class: 'empty' }, h('div', { class: 'empty-icon' }, icon(iconName, 40)), h('p', { text }), actionLabel ? button(actionLabel, action, { kind: 'secondary' }) : null);
}

// ---------- toasts ----------
let toastRegion = null;
export function toast(message, { action = null, timeout = 5000, kind = 'info' } = {}) {
  if (!toastRegion) toastRegion = document.getElementById('toasts');
  if (!toastRegion) return;
  while (toastRegion.children.length >= 1) toastRegion.removeChild(toastRegion.firstChild);
  const el = h('div', { class: ['toast', 'toast-' + kind], attrs: { role: kind === 'error' ? 'alert' : 'status' } }, h('span', { class: 'toast-text', text: message }));
  let timer = null;
  const close = () => {
    clearTimeout(timer);
    el.classList.add('toast-out');
    setTimeout(() => el.remove(), 180);
  };
  if (action) {
    el.appendChild(
      h('button', { class: 'toast-action', type: 'button', on: { click: () => {
        close();
        action.fn();
      } } }, action.icon ? icon(action.icon, 18) : null, h('span', { text: action.label })),
    );
  }
  el.appendChild(iconButton('x', 'Dismiss', close, 'toast-close'));
  toastRegion.appendChild(el);
  timer = setTimeout(close, timeout);
  return close;
}

// ---------- overlays ----------
let overlayRoot = null;
function root() {
  if (!overlayRoot) overlayRoot = document.getElementById('overlays');
  return overlayRoot;
}

const openSheets = [];
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && openSheets.length) openSheets[openSheets.length - 1].close();
});

// Bottom sheet dialog
export function sheet({ title, content, actions = null, onClose = null, full = false }) {
  const prevFocus = document.activeElement;
  const titleId = 'sheet-' + Math.random().toString(36).slice(2);
  const body = h('div', { class: 'sheet-body' });
  const panel = h(
    'div',
    { class: ['sheet', full ? 'sheet-full' : ''], attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId } },
    h('div', { class: 'sheet-head' }, h('h2', { id: titleId, text: title }), iconButton('x', 'Close', () => api.close())),
    body,
  );
  const backdrop = h('div', { class: 'sheet-backdrop', on: { click: (e) => {
    if (e.target === backdrop) api.close();
  } } }, panel);
  let closed = false;
  const api = {
    el: panel,
    body,
    close() {
      if (closed) return;
      closed = true;
      const i = openSheets.indexOf(api);
      if (i >= 0) openSheets.splice(i, 1);
      backdrop.classList.add('closing');
      setTimeout(() => backdrop.remove(), 160);
      if (onClose) onClose();
      if (prevFocus && prevFocus.focus) {
        try {
          prevFocus.focus({ preventScroll: true });
        } catch {
          /* ignore */
        }
      }
    },
    setContent(node) {
      clear(body);
      append(body, [node]);
    },
  };
  if (content) append(body, [typeof content === 'function' ? content(api) : content]);
  if (actions) panel.appendChild(h('div', { class: 'sheet-actions' }, ...actions));
  root().appendChild(backdrop);
  openSheets.push(api);
  requestAnimationFrame(() => {
    const f = panel.querySelector('input:not([type=hidden]):not([readonly]), select, textarea');
    if (f && !full) {
      /* do not auto-open the keyboard on iOS; focus the dialog instead */
    }
    panel.setAttribute('tabindex', '-1');
    panel.focus({ preventScroll: true });
  });
  return api;
}

export function closeAllSheets() {
  for (const s of [...openSheets]) s.close();
}

export function confirmSheet(message, { title = 'Are you sure?', okLabel = 'Confirm', danger = false, detail = null } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => {
      if (done) return;
      done = true;
      resolve(v);
      s.close();
    };
    const s = sheet({
      title,
      content: h('div', null, h('p', { text: message }), detail ? h('p', { class: 'muted', text: detail }) : null),
      actions: [button('Cancel', () => finish(false)), button(okLabel, () => finish(true), { kind: danger ? 'danger' : 'primary' })],
      onClose: () => {
        if (!done) {
          done = true;
          resolve(false);
        }
      },
    });
  });
}

// Prompt for a single text value (password etc.)
export function promptSheet({ title, label, type = 'text', okLabel = 'OK', hint = null, validate = null, autocomplete = 'off' }) {
  return new Promise((resolve) => {
    let done = false;
    const input = h('input', { type, class: 'input', attrs: { autocomplete, autocapitalize: 'off', spellcheck: 'false' } });
    const err = h('p', { class: 'field-error', attrs: { 'aria-live': 'polite' } });
    const submit = () => {
      const msg = validate ? validate(input.value) : null;
      if (msg) {
        err.textContent = msg;
        return;
      }
      done = true;
      resolve(input.value);
      s.close();
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') submit();
    });
    const s = sheet({
      title,
      content: h('div', null, field(label, input, hint), err),
      actions: [button('Cancel', () => s.close()), button(okLabel, submit, { kind: 'primary' })],
      onClose: () => {
        if (!done) resolve(null);
      },
    });
    setTimeout(() => input.focus(), 50);
  });
}

// ---------- full-screen pages ----------
const pages = [];
export function openPage(title, build, { onClose = null } = {}) {
  const body = h('div', { class: 'page-body' });
  const titleEl = h('h1', { class: 'page-title', text: title });
  const el = h('div', { class: 'page', attrs: { role: 'region', 'aria-label': title } }, h('header', { class: 'page-head' }, iconButton('chevron', 'Back', () => page.close(), 'back-btn'), titleEl), body);
  const page = {
    el,
    body,
    setTitle(t) {
      titleEl.textContent = t;
    },
    refresh() {
      const y = body.scrollTop;
      clear(body);
      build(body, page);
      body.scrollTop = y;
    },
    close() {
      const i = pages.indexOf(page);
      if (i >= 0) pages.splice(i, 1);
      el.classList.add('page-out');
      setTimeout(() => el.remove(), 180);
      if (onClose) onClose();
      document.body.classList.toggle('has-page', pages.length > 0);
    },
  };
  build(body, page);
  document.getElementById('pages').appendChild(el);
  pages.push(page);
  document.body.classList.add('has-page');
  return page;
}

export function refreshPages() {
  for (const p of pages) p.refresh();
}

export function closeAllPages() {
  for (const p of [...pages]) p.close();
}

// ---------- form fields ----------
let fieldSeq = 0;
export function field(label, input, hint = null) {
  const id = input.id || 'f' + ++fieldSeq;
  input.id = id;
  const hintEl = hint ? h('p', { class: 'field-hint', id: id + '-hint', text: hint }) : null;
  if (hintEl) input.setAttribute('aria-describedby', id + '-hint');
  return h('div', { class: 'field' }, h('label', { class: 'field-label', attrs: { for: id }, text: label }), input, hintEl);
}

export function textInput({ value = '', maxlength = 80, placeholder = '', inputmode = null, type = 'text', autocomplete = 'off' } = {}) {
  return h('input', { class: 'input', type, value, attrs: { maxlength, placeholder, inputmode, autocomplete, autocorrect: 'off', spellcheck: 'false' } });
}

export function textarea({ value = '', maxlength = 500, rows = 3 } = {}) {
  const t = h('textarea', { class: 'input', attrs: { maxlength, rows } });
  t.value = value;
  return t;
}

export function select(options, value) {
  const s = h('select', { class: 'input' });
  for (const o of options) {
    const opt = h('option', { value: o.value, text: o.label });
    if (o.value === value) opt.selected = true;
    s.appendChild(opt);
  }
  return s;
}

export function toggle(label, checked, onChange = null) {
  const input = h('input', { type: 'checkbox', class: 'switch-input', checked: !!checked, attrs: { role: 'switch' } });
  if (onChange) input.addEventListener('change', () => onChange(input.checked));
  const el = h('label', { class: 'switch' }, h('span', { class: 'switch-label', text: label }), input, h('span', { class: 'switch-track', attrs: { 'aria-hidden': 'true' } }));
  el.input = input;
  return el;
}

export function segmented(options, value, onChange, label = 'Options') {
  const wrap = h('div', { class: 'segmented', attrs: { role: 'tablist', 'aria-label': label } });
  const render = (v) => {
    for (const b of wrap.children) {
      const on = b.dataset.value === v;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    }
  };
  for (const o of options) {
    wrap.appendChild(h('button', { type: 'button', class: 'seg', dataset: { value: o.value }, attrs: { role: 'tab' }, text: o.label, on: { click: () => {
      render(o.value);
      onChange(o.value);
    } } }));
  }
  render(value);
  wrap.setValue = render;
  return wrap;
}

export function listRow({ iconKey = null, color = null, title, subtitle = null, right = null, rightSub = null, onClick = null, chevron = false, cls = '' }) {
  const el = h(
    onClick ? 'button' : 'div',
    { class: ['row', cls, onClick ? 'row-btn' : ''], type: onClick ? 'button' : null, on: onClick ? { click: onClick } : null },
    iconKey ? badge(iconKey, color) : null,
    h('div', { class: 'row-main' }, h('div', { class: 'row-title', text: title }), subtitle ? h('div', { class: 'row-sub', text: subtitle }) : null),
    right !== null || rightSub ? h('div', { class: 'row-right' }, right instanceof Node ? right : right !== null ? h('div', { class: 'row-amt', text: right }) : null, rightSub ? h('div', { class: 'row-sub', text: rightSub }) : null) : null,
    chevron ? h('span', { class: 'row-chev' }, icon('chevron', 18)) : null,
  );
  return el;
}

export function downloadFile(file) {
  const url = URL.createObjectURL(file);
  const a = h('a', { href: url, attrs: { download: file.name, rel: 'noopener' } });
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
    a.remove();
  }, 4000);
}

// Share a prepared file. Must be called synchronously inside the user's tap handler.
export function shareOrDownload(file, title) {
  try {
    if (navigator.canShare && navigator.share && navigator.canShare({ files: [file] })) {
      return navigator.share({ files: [file], title }).then(
        () => 'shared',
        (e) => (e && e.name === 'AbortError' ? 'cancelled' : Promise.reject(e)),
      );
    }
  } catch {
    /* fall through */
  }
  downloadFile(file);
  return Promise.resolve('downloaded');
}

export function formatBytes(n) {
  if (!Number.isFinite(n)) return '-';
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
  return (n / 1024 / 1024).toFixed(1) + ' MB';
}

export function pickFile({ accept = null, capture = null } = {}) {
  return new Promise((resolve) => {
    const input = h('input', { type: 'file', class: 'visually-hidden', attrs: { accept, capture } });
    input.addEventListener('change', () => {
      resolve(input.files && input.files[0] ? input.files[0] : null);
      input.remove();
    });
    document.body.appendChild(input);
    input.click();
  });
}
