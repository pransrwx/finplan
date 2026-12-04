// History: periods, summary, search + filters, virtualized day-grouped list, swipe actions, wallet detail.
import { h, clear, card, segmented, iconButton, button, moneySpan, money, toast, sheet, field, select, textInput, emptyState, badge, openPage, listRow, confirmSheet } from './dom.js';
import { icon } from '../icons.js';
import { app, softDelete, undelete, save, bulkSoftDelete } from '../data.js';
import { today, addDays, startOfWeek, startOfMonth, endOfMonth, addMonths, formatDay, relativeDay, formatMonth, timeKey } from '../dates.js';
import { summary, byId, rootCategoryId, effectOn, walletBalances, creditInfo, holdingsValue, holdingCost, holdingPrice } from '../finance.js';
import { parseAmount, holdingValueCentavos } from '../money.js';
import { openTxEditor, openWalletForm, openHoldingForm } from './forms.js';
import { guard } from '../errors.js';

const st = { mode: 'month', anchor: null, from: null, to: null, search: '', f: { walletId: '', categoryId: '', type: '', min: null, max: null } };

export function periodRange() {
  const t = today();
  const a = st.anchor || t;
  switch (st.mode) {
    case 'day':
      return { from: a, to: a, label: relativeDay(a) };
    case 'week': {
      const s = startOfWeek(a);
      return { from: s, to: addDays(s, 6), label: formatDay(s, { weekday: false }) + ' - ' + formatDay(addDays(s, 6), { weekday: false }) };
    }
    case 'custom':
      return { from: st.from || startOfMonth(t), to: st.to || t, label: 'Custom' };
    default:
      return { from: startOfMonth(a), to: endOfMonth(a), label: formatMonth(a.slice(0, 7)) };
  }
}

function shift(dir) {
  const a = st.anchor || today();
  if (st.mode === 'day') st.anchor = addDays(a, dir);
  else if (st.mode === 'week') st.anchor = addDays(a, dir * 7);
  else if (st.mode === 'month') st.anchor = addMonths(startOfMonth(a), dir, 1);
}

function filtered(S, range) {
  const q = st.search.trim().toLowerCase();
  const cm = byId(S.categories);
  const f = st.f;
  return S.transactions.filter((t) => {
    if (t.date < range.from || t.date > range.to) return false;
    if (f.walletId && t.walletId !== f.walletId && t.toWalletId !== f.walletId) return false;
    if (f.categoryId && t.categoryId !== f.categoryId && rootCategoryId(cm, t.categoryId) !== f.categoryId) return false;
    if (f.type && t.type !== f.type) return false;
    if (f.min !== null && t.amount < f.min) return false;
    if (f.max !== null && t.amount > f.max) return false;
    if (q) {
      const c = cm.get(t.categoryId);
      const hay = (t.name + ' ' + (t.note || '') + ' ' + (c ? c.name : '')).toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function sortTx(list) {
  return list.sort((a, b) => (a.date !== b.date ? (a.date < b.date ? 1 : -1) : (b.time || '') < (a.time || '') ? -1 : (b.time || '') > (a.time || '') ? 1 : b.createdAt - a.createdAt));
}

// ---------- virtual list ----------
// items: [{h: px, render: () => Node}]; scrollEl: window or an element
export function virtualList(items, scrollEl = window) {
  const container = h('div', { class: 'vlist' });
  const offsets = new Array(items.length + 1);
  offsets[0] = 0;
  for (let i = 0; i < items.length; i++) offsets[i + 1] = offsets[i] + items[i].h;
  container.style.height = offsets[items.length] + 'px';
  let rendered = new Map();
  let ticking = false;
  const draw = () => {
    ticking = false;
    if (!container.isConnected) {
      detach();
      return;
    }
    const viewH = scrollEl === window ? window.innerHeight : scrollEl.clientHeight;
    const rect = container.getBoundingClientRect();
    const rootTop = scrollEl === window ? 0 : scrollEl.getBoundingClientRect().top;
    const top = rootTop - rect.top - 400;
    const bottom = rootTop - rect.top + viewH + 400;
    let lo = 0;
    let hi = items.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (offsets[mid + 1] < top) lo = mid + 1;
      else hi = mid;
    }
    const next = new Map();
    for (let i = lo; i < items.length && offsets[i] < bottom; i++) {
      let node = rendered.get(i);
      if (!node) {
        node = h('div', { class: 'vrow' }, items[i].render());
        node.style.transform = 'translateY(' + offsets[i] + 'px)';
        node.style.height = items[i].h + 'px';
        container.appendChild(node);
      }
      next.set(i, node);
    }
    for (const [i, node] of rendered) if (!next.has(i)) node.remove();
    rendered = next;
  };
  const onScroll = () => {
    if (!ticking) {
      ticking = true;
      requestAnimationFrame(draw);
    }
  };
  const detach = () => {
    scrollEl.removeEventListener('scroll', onScroll);
    window.removeEventListener('resize', onScroll);
  };
  scrollEl.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll, { passive: true });
  requestAnimationFrame(draw);
  container.redraw = onScroll;
  return container;
}

// ---------- rows ----------
export function txRow(t, { balance = null } = {}) {
  const S = app.S;
  const cm = byId(S.categories);
  const wm = byId(S.wallets);
  const c = cm.get(t.categoryId);
  const w = wm.get(t.walletId);
  const tw = wm.get(t.toWalletId);
  let iconKey = c ? c.iconKey : 'more';
  let color = c ? c.color : '#78716C';
  let sub = c ? c.name : '';
  let amtCls = '';
  let sign = '\u2212';
  if (t.type === 'income') {
    amtCls = 'inc';
    sign = '+';
  } else if (t.type === 'transfer') {
    iconKey = t.goalId ? 'target' : 'repeat';
    color = '#5B7FC7';
    sub = (w ? w.name : '?') + ' to ' + (tw ? tw.name : t.goalId ? 'goal' : '?');
    sign = '';
  } else if (t.type === 'adjustment') {
    iconKey = 'sliders';
    color = '#78716C';
    sub = 'Balance adjustment';
    sign = t.direction === 'out' ? '\u2212' : '+';
  }
  if (t.type !== 'transfer' && w) sub += (sub ? ' \u00b7 ' : '') + w.name;
  if (t.time) sub += ' \u00b7 ' + t.time;
  if (t.attachmentIds && t.attachmentIds.length) sub += ' \u00b7 receipt';
  const inner = h(
    'button',
    { class: 'tx-inner', type: 'button', attrs: { 'aria-label': t.name + ', ' + sign + money(t.amount) + ', ' + formatDay(t.date) + '. Open to edit' } },
    badge(iconKey, color, 36),
    h('div', { class: 'row-main' }, h('div', { class: 'row-title', text: t.name }), h('div', { class: 'row-sub', text: sub })),
    h('div', { class: 'row-right' }, h('div', { class: ['row-amt', amtCls], text: sign + money(t.amount) }), balance !== null ? h('div', { class: 'row-sub num', text: money(balance) }) : null),
  );
  const actions = h(
    'div',
    { class: 'tx-actions', attrs: { 'aria-hidden': 'true' } },
    h('button', { class: 'dup', type: 'button', attrs: { tabindex: '-1' }, on: { click: guard(() => duplicateTx(t)) } }, icon('copy', 20), h('span', { text: 'Copy' })),
    h('button', { class: 'del', type: 'button', attrs: { tabindex: '-1' }, on: { click: guard(() => deleteTx(t)) } }, icon('trash', 20), h('span', { text: 'Delete' })),
  );
  const row = h('div', { class: 'tx-row' }, actions, inner);
  attachSwipe(inner, () => openTxEditor(t));
  return row;
}

async function duplicateTx(t) {
  const copy = { ...t, id: undefined, createdAt: undefined, updatedAt: undefined, date: today(), time: timeKey(), attachmentIds: [], ocr: null };
  const saved = await save('transactions', copy);
  toast('Duplicated to today', { action: { label: 'Undo', icon: 'undo', fn: guard(() => softDelete('transactions', saved.id)) } });
}

async function deleteTx(t) {
  const prev = await softDelete('transactions', t.id);
  toast('Deleted ' + t.name, { action: { label: 'Undo', icon: 'undo', fn: guard(() => undelete('transactions', prev)) } });
}

// Horizontal swipe to reveal actions, ignored within 24px of screen edges (iOS back swipe).
function attachSwipe(el, onTap) {
  let sx = 0;
  let sy = 0;
  let dx = 0;
  let active = false;
  let horizontal = null;
  let open = false;
  const EDGE = 24;
  const OPEN_X = -144;
  el.style.touchAction = 'pan-y';
  el.addEventListener('pointerdown', (e) => {
    if (e.clientX < EDGE || e.clientX > window.innerWidth - EDGE) return;
    active = true;
    horizontal = null;
    sx = e.clientX;
    sy = e.clientY;
    dx = 0;
  });
  el.addEventListener('pointermove', (e) => {
    if (!active) return;
    const mx = e.clientX - sx;
    const my = e.clientY - sy;
    if (horizontal === null && (Math.abs(mx) > 8 || Math.abs(my) > 8)) horizontal = Math.abs(mx) > Math.abs(my);
    if (!horizontal) return;
    dx = Math.max(OPEN_X - 20, Math.min(0, (open ? OPEN_X : 0) + mx));
    el.style.transition = 'none';
    el.style.transform = 'translateX(' + dx + 'px)';
  });
  const end = () => {
    if (!active) return;
    active = false;
    el.style.transition = '';
    if (horizontal) {
      open = dx < OPEN_X / 2;
      el.style.transform = open ? 'translateX(' + OPEN_X + 'px)' : '';
      el.parentElement.querySelector('.tx-actions').setAttribute('aria-hidden', open ? 'false' : 'true');
    }
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  el.addEventListener('click', (e) => {
    if (horizontal) {
      e.preventDefault();
      horizontal = null;
      return;
    }
    if (open) {
      open = false;
      el.style.transform = '';
      return;
    }
    onTap();
  });
}

function buildItems(list) {
  const items = [];
  let curDay = null;
  let dayTxs = [];
  const flush = () => {
    if (!curDay) return;
    const sm = summary(dayTxs, curDay, curDay);
    const day = curDay;
    items.push({
      h: 44,
      render: () => h('div', { class: 'day-head' }, h('span', { text: relativeDay(day) }), h('span', { class: 'num', text: (sm.spent ? '\u2212' + money(sm.spent) : '') + (sm.income ? '  +' + money(sm.income) : '') })),
    });
    for (const t of dayTxs) items.push({ h: 68, render: () => txRow(t) });
  };
  for (const t of list) {
    if (t.date !== curDay) {
      flush();
      curDay = t.date;
      dayTxs = [];
    }
    dayTxs.push(t);
  }
  flush();
  return items;
}

function filtersActive() {
  const f = st.f;
  return !!(f.walletId || f.categoryId || f.type || f.min !== null || f.max !== null);
}

function openFilters(onApply) {
  const S = app.S;
  const wallet = select([{ value: '', label: 'All wallets' }, ...S.wallets.map((w) => ({ value: w.id, label: w.name }))], st.f.walletId);
  const cats = [{ value: '', label: 'All categories' }];
  for (const c of S.categories.filter((x) => !x.parentId)) {
    cats.push({ value: c.id, label: c.name });
    for (const s of S.categories.filter((x) => x.parentId === c.id)) cats.push({ value: s.id, label: c.name + ' / ' + s.name });
  }
  const category = select(cats, st.f.categoryId);
  const type = select([{ value: '', label: 'All types' }, { value: 'expense', label: 'Expense' }, { value: 'income', label: 'Income' }, { value: 'transfer', label: 'Transfer' }, { value: 'adjustment', label: 'Adjustment' }], st.f.type);
  const min = textInput({ value: st.f.min ? String(st.f.min / 100) : '', inputmode: 'decimal', maxlength: 16 });
  const max = textInput({ value: st.f.max ? String(st.f.max / 100) : '', inputmode: 'decimal', maxlength: 16 });
  const s = sheet({
    title: 'Filters',
    content: h('div', { class: 'form' }, field('Wallet', wallet), field('Category', category), field('Type', type), h('div', { class: 'form-row' }, field('Min amount', min), field('Max amount', max))),
    actions: [
      button('Clear', () => {
        st.f = { walletId: '', categoryId: '', type: '', min: null, max: null };
        s.close();
        onApply();
      }),
      button('Apply', () => {
        st.f = { walletId: wallet.value, categoryId: category.value, type: type.value, min: min.value.trim() ? parseAmount(min.value) : null, max: max.value.trim() ? parseAmount(max.value) : null };
        s.close();
        onApply();
      }, { kind: 'primary' }),
    ],
  });
}

export function renderHistory(view, params = {}) {
  if (params.filter) {
    const f = params.filter;
    st.mode = f.from ? 'custom' : st.mode;
    st.from = f.from || null;
    st.to = f.to || null;
    st.search = f.search || '';
    st.f = { walletId: f.walletId || '', categoryId: f.categoryId || '', type: f.type || '', min: null, max: null };
    params.filter = null;
  }
  const navBox = h('div');
  const summaryBox = h('div');
  const listBox = h('div');
  const search = h('input', { class: 'input', type: 'search', value: st.search, attrs: { placeholder: 'Search name, note, category', 'aria-label': 'Search', autocomplete: 'off', maxlength: '80' } });
  const filterBtn = iconButton('filter', 'Filters', () => openFilters(refresh));
  const rangeBtn = iconButton('calendar', 'Pick a date range', () => {
    const r0 = periodRange();
    st.from = r0.from;
    st.to = r0.to;
    st.mode = 'custom';
    seg.setValue('');
    refresh();
  });
  const seg = segmented(
    [
      { value: 'day', label: 'Day' },
      { value: 'week', label: 'Week' },
      { value: 'month', label: 'Month' },
    ],
    st.mode,
    (v) => {
      st.mode = v;
      st.anchor = null;
      refresh();
    },
    'Period',
  );
  let searchTimer = null;
  search.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      st.search = search.value;
      refresh();
    }, 150);
  });

  function renderNav() {
    clear(navBox);
    const r = periodRange();
    if (st.mode === 'custom') {
      const from = h('input', { type: 'date', class: 'input', value: r.from, attrs: { 'aria-label': 'From' } });
      const to = h('input', { type: 'date', class: 'input', value: r.to, attrs: { 'aria-label': 'To' } });
      const apply = () => {
        st.from = from.value || null;
        st.to = to.value || null;
        refresh();
      };
      from.addEventListener('change', apply);
      to.addEventListener('change', apply);
      navBox.appendChild(h('div', { class: 'form' }, h('div', { class: 'form-row' }, from, to), button('Back to months', () => {
        st.mode = 'month';
        st.anchor = null;
        seg.setValue('month');
        refresh();
      }, { kind: 'ghost', cls: 'btn-small' })));
    } else {
      const prev = iconButton('chevron', 'Previous', () => {
        shift(-1);
        refresh();
      });
      prev.firstChild.classList.add('flip');
      navBox.appendChild(h('div', { class: 'period-nav' }, prev, h('span', { class: 'label-strong', text: r.label }), iconButton('chevron', 'Next', () => {
        shift(1);
        refresh();
      })));
    }
  }

  function refresh() {
    const S = app.S;
    renderNav();
    filterBtn.classList.toggle('chip-on', filtersActive());
    rangeBtn.classList.toggle('chip-on', st.mode === 'custom');
    const r = periodRange();
    const list = sortTx(filtered(S, r));
    const sm = summary(list, r.from, r.to);
    clear(summaryBox);
    summaryBox.appendChild(
      card(
        h('div', { class: 'grid2' }, h('div', { class: 'stat' }, h('span', { class: 'label', text: 'Spent' }), h('span', { class: 'v', text: money(sm.spent) })), h('div', { class: 'stat' }, h('span', { class: 'label', text: 'In' }), h('span', { class: 'v inc', text: money(sm.income) }))),
        h('div', { class: 'kv' }, h('span', { class: 'label', text: 'Net (transfers excluded)' }), h('span', { class: sm.net >= 0 ? 'pos' : 'neg', text: money(sm.net, { sign: true }) })),
        filtersActive() || st.search ? button('Delete ' + list.length + ' shown', guard(async () => {
          if (!list.length) return;
          if (await confirmSheet('Delete ' + list.length + ' entries? A backup is made first and you can undo.', { danger: true, okLabel: 'Delete all' })) {
            const ids = list.map((t) => t.id);
            await bulkSoftDelete('transactions', ids);
            toast('Deleted ' + ids.length + ' entries', { action: { label: 'Undo', icon: 'undo', fn: guard(async () => {
              for (const t of list) await undelete('transactions', t);
            }) } });
          }
        }), { cls: 'btn-small', iconName: 'trash' }) : null,
      ),
    );
    clear(listBox);
    if (!list.length) listBox.appendChild(emptyState('list', st.search || filtersActive() ? 'No matches. Try a different search or clear filters.' : 'No entries in this period. Try: food 120'));
    else listBox.appendChild(virtualList(buildItems(list)));
  }

  view.appendChild(seg);
  view.appendChild(navBox);
  view.appendChild(h('div', { class: 'toolbar' }, search, rangeBtn, filterBtn));
  view.appendChild(summaryBox);
  view.appendChild(listBox);
  refresh();
  if (params.focusSearch) {
    params.focusSearch = false;
    setTimeout(() => search.focus(), 50);
  }
  return { onData: refresh };
}

// ---------- wallet detail ----------
export function openWalletDetail(walletId) {
  openPage('Wallet', (body, page) => {
    const S = app.S;
    const w = S.wallets.find((x) => x.id === walletId);
    if (!w) {
      body.appendChild(emptyState('wallet', 'This wallet was removed.'));
      return;
    }
    page.setTitle(w.name);
    const bal = walletBalances(S).get(w.id) || 0;
    const head = card(h('div', { class: 'label', text: w.kind === 'credit' ? 'Owed' : 'Balance' }), h('div', { class: 'hero', text: money(w.kind === 'credit' ? creditInfo(w, bal).owed : bal) }));
    if (w.kind === 'credit') {
      const ci = creditInfo(w, bal);
      if (ci.available !== null) head.appendChild(h('div', { class: 'muted', text: money(ci.available) + ' available of ' + money(w.creditLimit) }));
      if (w.dueDay) head.appendChild(h('div', { class: 'muted', text: 'Due every ' + w.dueDay + (w.statementDay ? ', statement on the ' + w.statementDay : '') }));
    }
    head.appendChild(h('div', { class: 'btn-row' }, button('Edit wallet', () => openWalletForm(w), { iconName: 'settings' }), button('Adjust balance', () => openTxEditor({ type: 'adjustment', walletId: w.id, date: today(), name: 'Adjustment', attachmentIds: [] }, { isNew: true }), { iconName: 'sliders' })));
    body.appendChild(head);
    if (w.kind === 'investment') {
      const hs = S.holdings.filter((x) => x.walletId === w.id);
      const c = card(h('div', { class: 'section-title' }, h('h2', { text: 'Holdings' }), button('Add', () => openHoldingForm(w.id), { kind: 'ghost', iconName: 'plus', cls: 'btn-small' })));
      if (!hs.length) c.appendChild(h('p', { class: 'muted', text: 'No holdings yet.' }));
      for (const x of hs) {
        const value = holdingValueCentavos(x.quantity, holdingPrice(x));
        const cost = holdingCost(x);
        const gain = value - cost;
        c.appendChild(listRow({ iconKey: 'trending-up', color: w.color, title: x.symbol + ' \u00b7 ' + x.quantity, subtitle: x.market + ' \u00b7 price ' + money(Math.round(Number(holdingPrice(x)) * 100), { decimals: true }), right: money(value, { decimals: true }), rightSub: (gain >= 0 ? '+' : '\u2212') + money(Math.abs(gain), { decimals: true }), onClick: () => openHoldingForm(w.id, x) }));
      }
      c.appendChild(h('div', { class: 'kv' }, h('span', { text: 'Total value' }), h('span', { text: money(holdingsValue(S, w.id), { decimals: true }) })));
      body.appendChild(c);
    }
    // running balance (oldest -> newest), shown newest first
    const txs = S.transactions.filter((t) => (t.walletId === w.id || t.toWalletId === w.id) && t.date >= w.startingDate);
    const asc = [...txs].sort((a, b) => (a.date !== b.date ? (a.date < b.date ? -1 : 1) : (a.time || '') < (b.time || '') ? -1 : (a.time || '') > (b.time || '') ? 1 : a.createdAt - b.createdAt));
    let run = w.startingBalance;
    const withBal = asc.map((t) => {
      run += effectOn(t, w.id);
      return { t, bal: run };
    });
    withBal.reverse();
    if (!withBal.length) {
      body.appendChild(emptyState('list', 'No entries for this wallet yet.'));
      return;
    }
    body.appendChild(h('div', { class: 'section-title' }, h('h2', { text: 'Running balance' })));
    const items = [];
    let cur = null;
    for (const { t, bal: b } of withBal) {
      if (t.date !== cur) {
        cur = t.date;
        const d = cur;
        items.push({ h: 44, render: () => h('div', { class: 'day-head' }, h('span', { text: relativeDay(d) })) });
      }
      items.push({ h: 68, render: () => txRow(t, { balance: w.kind === 'credit' ? -b : b }) });
    }
    items.push({ h: 44, render: () => h('div', { class: 'day-head' }, h('span', { text: 'Starting balance on ' + formatDay(w.startingDate, { year: true }) }), h('span', { class: 'num', text: money(w.startingBalance) })) });
    body.appendChild(virtualList(items, body));
  });
}
