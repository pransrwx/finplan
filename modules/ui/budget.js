// Budget and Insights.
import { h, clear, card, sectionTitle, progress, money, listRow, segmented, iconButton, openPage, emptyState, badge, button } from './dom.js';
import { app, getSetting, setSetting } from '../data.js';
import { today, addMonths, addDays, diffDays, startOfMonth, endOfMonth, startOfWeek, formatMonth, formatDay, splitKey, WEEKDAYS_SHORT } from '../dates.js';
import { budgetRows, byId, rootCategoryId, isSpending, spendByCategory } from '../finance.js';
import { tips, topNames, subscriptionMonthlyTotal, periodStats, categoryChanges } from '../insights.js';
import { barChart, lineChart, donutChart, columnChart } from './charts.js';
import { txRow } from './history.js';
import { openCategoryForm } from './forms.js';
import { navigate } from './app-shell.js';

const st = { month: null, sub: 'budgets' };

function budgetsView(box) {
  const S = app.S;
  const t = today();
  const mk = st.month || t.slice(0, 7);
  const rows = budgetRows(S, mk, t);
  const prev = iconButton('chevron', 'Previous month', () => {
    st.month = addMonths(mk + '-01', -1, 1).slice(0, 7);
    rerender();
  });
  prev.firstChild.classList.add('flip');
  box.appendChild(h('div', { class: 'period-nav' }, prev, h('span', { class: 'label-strong', text: formatMonth(mk) }), iconButton('chevron', 'Next month', () => {
    st.month = addMonths(mk + '-01', 1, 1).slice(0, 7);
    rerender();
  })));
  const withBudget = rows.filter((r) => r.budget);
  const totalBudget = withBudget.reduce((n, r) => n + r.budget, 0);
  const totalSpent = withBudget.reduce((n, r) => n + r.spent, 0);
  if (withBudget.length) {
    const pct = (totalSpent / Math.max(1, totalBudget)) * 100;
    box.appendChild(card(h('div', { class: 'label', text: 'Budgeted categories' }), h('div', { class: 'big', text: money(totalBudget - totalSpent) + ' left' }), progress(pct, pct > 100 ? 'red' : pct >= 80 ? 'amber' : 'green', 'Total budget used'), h('div', { class: 'muted', text: money(totalSpent) + ' of ' + money(totalBudget) + ' spent' })));
  }
  if (!rows.length) {
    box.appendChild(card(emptyState('pie-chart', 'No budgets or spending this month yet.', 'Set a budget', () => openCategoryForm(S.categories.find((c) => c.name === 'Food') || null))));
    return;
  }
  const c = card();
  for (const r of rows) {
    const sub = r.budget
      ? (r.remaining >= 0 ? money(r.remaining) + ' left' : money(-r.remaining) + ' over') + (r.perDay && r.daysLeft ? ' \u00b7 ' + money(r.perDay) + '/day for the rest of the month' : '')
      : 'No budget \u00b7 ' + money(r.spent) + ' spent';
    const rollover = r.cat.rollover && r.carry ? (r.carry >= 0 ? '+' : '\u2212') + money(Math.abs(r.carry)) + ' rolled over' : null;
    c.appendChild(
      h(
        'button',
        { class: 'budget-row form', type: 'button', on: { click: () => openDrill(r.cat.id, mk) }, attrs: { 'aria-label': r.cat.name + ': ' + sub } },
        h('div', { class: 'row' }, badge(r.cat.iconKey, r.cat.color), h('div', { class: 'row-main' }, h('div', { class: 'row-title', text: r.cat.name }), h('div', { class: ['row-sub', r.status === 'red' ? 'neg' : ''], text: sub }), rollover ? h('div', { class: 'row-sub', text: rollover }) : null), h('div', { class: 'row-right' }, h('div', { class: 'row-amt', text: money(r.spent) }), r.budget ? h('div', { class: 'row-sub', text: 'of ' + money(r.budget) }) : null)),
        r.budget ? progress(r.pct, r.status, r.cat.name + ' budget used') : null,
      ),
    );
  }
  box.appendChild(c);
}

function openDrill(catId, mk) {
  openPage('Category', (body, page) => {
    const S = app.S;
    const cm = byId(S.categories);
    const cat = cm.get(catId);
    if (!cat) return;
    page.setTitle(cat.name + ' \u00b7 ' + formatMonth(mk));
    const from = mk + '-01';
    const to = endOfMonth(from);
    const subs = S.categories.filter((c) => c.parentId === catId);
    const txs = S.transactions.filter((t) => isSpending(t) && t.date >= from && t.date <= to && (t.categoryId === catId || rootCategoryId(cm, t.categoryId) === catId)).sort((a, b) => (a.date < b.date ? 1 : -1));
    if (subs.length) {
      const sc = card(sectionTitle('Subcategories'));
      const direct = txs.filter((t) => t.categoryId === catId).reduce((n, t) => n + t.amount, 0);
      for (const s of subs) {
        const v = txs.filter((t) => t.categoryId === s.id).reduce((n, t) => n + t.amount, 0);
        sc.appendChild(listRow({ iconKey: s.iconKey, color: s.color, title: s.name, right: money(v) }));
      }
      if (direct) sc.appendChild(listRow({ iconKey: cat.iconKey, color: cat.color, title: cat.name + ' (general)', right: money(direct) }));
      body.appendChild(sc);
    }
    body.appendChild(button('Edit category and budget', () => openCategoryForm(cat), { iconName: 'settings' }));
    if (!txs.length) body.appendChild(emptyState('list', 'No spending here this month.'));
    for (const t of txs) body.appendChild(txRow(t));
    body.appendChild(button('Open in History', () => navigate('history', { filter: { from, to, categoryId: catId } }), { kind: 'ghost' }));
  });
}

const ins = { mode: 'month', anchor: null };
// Calm chart palette by rank; category colors are not used in charts.
const CHART_COLORS = ['#4A7BD0', '#5B9C95', '#C29B5E', '#A9707F', '#7E9F6B', '#857BB8', '#8C95A3'];

function insRange(t) {
  const a = ins.anchor || t;
  if (ins.mode === 'week') {
    const s0 = startOfWeek(a);
    return { from: s0, to: addDays(s0, 6), label: formatDay(s0, { weekday: false }) + ' - ' + formatDay(addDays(s0, 6), { weekday: false }), word: 'week' };
  }
  const m0 = startOfMonth(a);
  return { from: m0, to: endOfMonth(m0), label: formatMonth(m0.slice(0, 7)), word: 'month' };
}

function prevRange(r, t) {
  if (ins.mode === 'week') {
    const from = addDays(r.from, -7);
    let to = addDays(r.to, -7);
    if (r.to >= t && r.from <= t) to = addDays(t, -7);
    return { from, to };
  }
  const from = addMonths(r.from, -1, 1);
  let to = endOfMonth(from);
  if (r.to >= t && r.from <= t) {
    const day = Number(t.slice(8));
    const cand = addDays(from, day - 1);
    to = cand < to ? cand : to;
  }
  return { from, to };
}

function pctText(cur, prev) {
  if (!prev) return cur ? 'nothing to compare yet' : '';
  const p = Math.round(((cur - prev) / prev) * 100);
  return p === 0 ? 'same as last ' + ins.mode : (p > 0 ? p + '% more' : -p + '% less') + ' than last ' + ins.mode;
}

function stat(label, value, sub, cls = '') {
  return h('div', null, h('div', { class: 'label', text: label }), h('div', { class: ['v', cls], text: value }), sub ? h('div', { class: 'sub', text: sub }) : null);
}

function insightsView(box) {
  const S = app.S;
  const t = today();
  const r = insRange(t);
  const pr = prevRange(r, t);
  const cm = byId(S.categories);
  const stats = periodStats(S, r.from, r.to, t);
  const pstats = periodStats(S, pr.from, pr.to, t);

  // period picker
  const prev = iconButton('chevron', 'Previous ' + ins.mode, () => {
    ins.anchor = ins.mode === 'week' ? addDays(r.from, -7) : addMonths(r.from, -1, 1);
    rerender();
  });
  prev.firstChild.classList.add('flip');
  const next = iconButton('chevron', 'Next ' + ins.mode, () => {
    ins.anchor = ins.mode === 'week' ? addDays(r.from, 7) : addMonths(r.from, 1, 1);
    rerender();
  });
  next.disabled = r.to >= t;
  box.appendChild(
    h('div', { class: 'form' },
      segmented([{ value: 'week', label: 'Week' }, { value: 'month', label: 'Month' }], ins.mode, (v) => {
        ins.mode = v;
        ins.anchor = null;
        rerender();
      }, 'Insights period'),
      h('div', { class: 'period-nav' }, prev, h('span', { class: 'label-strong', text: r.label }), next),
    ),
  );

  if (!stats.spent && !stats.income) {
    box.appendChild(card(emptyState('pie-chart', 'Nothing recorded for this ' + r.word + '.')));
    return;
  }

  // summary
  const current = r.from <= t && r.to >= t;
  const dim = ins.mode === 'month' ? diffDays(r.from, r.to) + 1 : 7;
  const projected = current ? stats.dailyAvg * dim : null;
  box.appendChild(
    card(
      sectionTitle('Summary'),
      h('div', { class: 'stat-grid' },
        stat('Spent', money(stats.spent), pctText(stats.spent, pstats.spent)),
        stat('Daily average', money(stats.dailyAvg), stats.days + (stats.days === 1 ? ' day' : ' days') + ' counted'),
        stat('Income', money(stats.income), null, stats.income ? 'inc' : ''),
        stat('Net', money(stats.net, { sign: true }), null, stats.net >= 0 ? 'pos' : 'neg'),
        stat('Biggest day', stats.biggest ? money(stats.biggest.value) : '-', stats.biggest ? formatDay(stats.biggest.date) : null),
        projected !== null ? stat('On pace for', money(projected), 'by the end of this ' + r.word) : stat('No-spend days', String(stats.noSpend), null),
      ),
    ),
  );

  // where it went
  const byCat = spendByCategory(S, r.from, r.to);
  const prevCat = spendByCategory(S, pr.from, pr.to);
  const all = [...byCat.entries()].map(([id, v]) => {
    const c = cm.get(id);
    return { id, label: c ? c.name : 'Uncategorized', value: v, prev: prevCat.get(id) || 0, color: null };
  }).sort((a, b) => b.value - a.value);
  all.forEach((x, i) => (x.color = CHART_COLORS[Math.min(i, CHART_COLORS.length - 1)]));
  let rows = all;
  if (all.length > 7) {
    const rest = all.slice(6);
    rows = [...all.slice(0, 6), { id: null, label: 'Everything else', value: rest.reduce((n, x) => n + x.value, 0), prev: rest.reduce((n, x) => n + x.prev, 0), color: CHART_COLORS[CHART_COLORS.length - 1] }];
  }
  const chartBox = h('div');
  const chartKind = getSetting('insightsChart') || 'pie';
  const drawChart = (kind) => {
    clear(chartBox);
    if (!rows.length) return chartBox.appendChild(h('p', { class: 'muted', text: 'No spending in this ' + r.word + '.' }));
    if (kind === 'bars') chartBox.appendChild(barChart(rows, { title: 'Spending by category, with last ' + ins.mode + ' in grey' }));
    else chartBox.appendChild(donutChart(rows, { title: 'Spending by category', centerLabel: 'Spent', centerValue: money(stats.spent) }));
  };
  drawChart(chartKind);
  const legend = h('div', { class: 'legend-list' });
  for (const x of rows) {
    const dot = h('span', { class: 'swatch-dot' });
    dot.style.background = x.color;
    const pct = stats.spent ? Math.round((x.value / stats.spent) * 100) : 0;
    legend.appendChild(
      h('button', { class: 'legend-row', type: 'button', on: { click: () => (x.id && x.id !== 'none' ? navigate('history', { filter: { from: r.from, to: r.to, categoryId: x.id } }) : navigate('history', { filter: { from: r.from, to: r.to } })) } },
        dot, h('span', { class: 'ln', text: x.label }), h('span', { class: 'lp', text: pct + '%' }), h('span', { class: 'la', text: money(x.value) })),
    );
  }
  box.appendChild(
    card(
      sectionTitle('Where it went'),
      segmented([{ value: 'pie', label: 'Pie' }, { value: 'bars', label: 'Bars' }], chartKind, (v) => {
        drawChart(v);
        setSetting('insightsChart', v);
      }, 'Chart type'),
      chartBox,
      legend,
    ),
  );

  // daily spending
  const days = stats.daily.filter((x) => x.date <= t || r.to < t);
  const hiIdx = stats.biggest ? days.findIndex((x) => x.date === stats.biggest.date) : -1;
  const pts = days.map((x) => ({ label: ins.mode === 'week' ? WEEKDAYS_SHORT[new Date(...splitKey(x.date).map((v, k) => (k === 1 ? v - 1 : v))).getDay()] : String(Number(x.date.slice(8))), value: x.value }));
  box.appendChild(card(sectionTitle('Day by day'), h('div', { class: 'muted', text: 'Dashed line is your daily average. The brighter bar is your biggest day.' }), columnChart(pts, { title: 'Spending per day', avg: stats.dailyAvg, highlight: hiIdx, labelEvery: ins.mode === 'week' ? 1 : 5 })));

  // changes vs last period
  const changes = categoryChanges(byCat, prevCat).slice(0, 5);
  if (changes.length && pstats.spent) {
    const c = card(sectionTitle('Compared with last ' + ins.mode), h('div', { class: 'muted', text: formatDay(pr.from, { weekday: false }) + ' to ' + formatDay(pr.to, { weekday: false }) }));
    for (const x of changes) {
      const name = (cm.get(x.id) || { name: 'Uncategorized' }).name;
      c.appendChild(h('div', { class: 'change-row' }, h('span', { class: 'cn', text: name }), h('span', { class: 'muted', text: money(x.prev) + ' to ' + money(x.cur) }), h('span', { class: ['cv', x.diff > 0 ? 'neg' : 'pos'], text: money(x.diff, { sign: true }) })));
    }
    box.appendChild(c);
  }

  // weekday pattern (month only)
  if (ins.mode === 'month' && stats.days >= 7) {
    const order = [1, 2, 3, 4, 5, 6, 0];
    const wpts = order.map((d) => ({ label: WEEKDAYS_SHORT[d], value: stats.weekdayAvg[d] }));
    const maxIdx = wpts.reduce((bi, p, i) => (p.value > wpts[bi].value ? i : bi), 0);
    box.appendChild(card(sectionTitle('Your spending week'), h('div', { class: 'muted', text: 'Average spent on each day of the week. You spend the most on ' + ['Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays', 'Sundays'][maxIdx] + '.' }), columnChart(wpts, { title: 'Average spending by weekday', highlight: maxIdx })));
  }

  // top places
  const top = topNames(S, r.from, r.to, 5);
  if (top.length) {
    const c3 = card(sectionTitle('Top 5'));
    top.forEach((x, i) => c3.appendChild(listRow({ title: i + 1 + '. ' + x.name, subtitle: x.count + (x.count === 1 ? ' time' : ' times'), right: money(x.total), onClick: () => navigate('history', { filter: { from: r.from, to: r.to, search: x.name.toLowerCase() } }) })));
    box.appendChild(c3);
  }

  const hist = [...S.netWorthHistory].sort((a, b) => (a.date < b.date ? -1 : 1)).slice(-180);
  if (hist.length >= 2) box.appendChild(card(sectionTitle('Net worth trend'), lineChart(hist.map((x) => ({ date: x.date, value: x.total })), { title: 'Net worth over time', zero: false })));

  const list = current ? tips(S, t) : [];
  if (list.length) {
    const subs = subscriptionMonthlyTotal(S);
    const c5 = card(sectionTitle('Tips'));
    for (const x of list) c5.appendChild(h('p', { class: ['tip-row', x.kind === 'over' ? 'tip-over' : ''], text: x.text }));
    if (subs.items.length) c5.appendChild(h('p', { class: 'muted', text: subs.items.map((i) => i.name + ' ' + money(i.monthly)).join(' · ') }));
    box.appendChild(c5);
  }
}

let container = null;
function rerender() {
  if (!container) return;
  const box = container.querySelector('.budget-box');
  clear(box);
  if (st.sub === 'budgets') budgetsView(box);
  else insightsView(box);
}

export function renderBudget(view) {
  container = view;
  view.appendChild(segmented([{ value: 'budgets', label: 'Budgets' }, { value: 'insights', label: 'Insights' }], st.sub, (v) => {
    st.sub = v;
    rerender();
  }, 'Budget sections'));
  view.appendChild(h('div', { class: 'budget-box form' }));
  rerender();
  return { onData: rerender };
}
