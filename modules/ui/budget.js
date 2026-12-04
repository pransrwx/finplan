// Budget and Insights.
import { h, clear, card, sectionTitle, progress, money, listRow, segmented, iconButton, openPage, emptyState, badge, button } from './dom.js';
import { app } from '../data.js';
import { today, addMonths, startOfMonth, endOfMonth, formatMonth } from '../dates.js';
import { budgetRows, byId, rootCategoryId, isSpending, spendByCategory } from '../finance.js';
import { tips, monthOverMonth, topNames, subscriptionMonthlyTotal } from '../insights.js';
import { barChart, lineChart } from './charts.js';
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

function insightsView(box) {
  const S = app.S;
  const t = today();
  const from = startOfMonth(t);
  const byCat = spendByCategory(S, from, t);
  const cm = byId(S.categories);
  const mom = monthOverMonth(S, t);
  const rows = [...byCat.entries()]
    .map(([id, v]) => ({ label: (cm.get(id) || { name: 'Uncategorized' }).name, value: v, prev: mom.prev.get(id) || 0, color: (cm.get(id) || {}).color }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 10);
  const c1 = card(sectionTitle('Spending by category'), h('div', { class: 'muted', text: formatMonth(t.slice(0, 7)) + ', with the same days last month in grey' }));
  if (rows.length) c1.appendChild(barChart(rows, { title: 'Spending by category this month' }));
  else c1.appendChild(h('p', { class: 'muted', text: 'No spending yet this month.' }));
  box.appendChild(c1);

  const diff = mom.curTotal - mom.prevTotal;
  box.appendChild(card(sectionTitle('Month over month'), h('div', { class: 'kv' }, h('span', { text: 'This month (day ' + mom.day + ')' }), h('span', { text: money(mom.curTotal) })), h('div', { class: 'kv' }, h('span', { text: 'Same days last month' }), h('span', { text: money(mom.prevTotal) })), h('div', { class: 'kv' }, h('span', { text: 'Difference' }), h('span', { class: diff > 0 ? 'neg' : 'pos', text: money(diff, { sign: true }) })), h('div', { class: 'kv' }, h('span', { class: 'muted', text: 'All of last month' }), h('span', { class: 'muted', text: money(mom.prevFullTotal) }))));

  const top = topNames(S, from, t, 5);
  const c3 = card(sectionTitle('Top 5 this month'));
  if (!top.length) c3.appendChild(h('p', { class: 'muted', text: 'Nothing yet.' }));
  top.forEach((x, i) => c3.appendChild(listRow({ title: i + 1 + '. ' + x.name, subtitle: x.count + (x.count === 1 ? ' time' : ' times'), right: money(x.total), onClick: () => navigate('history', { filter: { from, to: t, search: x.name.toLowerCase() } }) })));
  box.appendChild(c3);

  const hist = [...S.netWorthHistory].sort((a, b) => (a.date < b.date ? -1 : 1)).slice(-180);
  const c4 = card(sectionTitle('Net worth trend'));
  if (hist.length >= 2) c4.appendChild(lineChart(hist.map((x) => ({ date: x.date, value: x.total })), { title: 'Net worth over time', zero: false }));
  else c4.appendChild(h('p', { class: 'muted', text: 'The trend appears after a few days of use. FinPlan records your net worth each day you open it.' }));
  box.appendChild(c4);

  const subs = subscriptionMonthlyTotal(S);
  const c5 = card(sectionTitle('Tips'));
  const list = tips(S, t);
  if (!list.length) c5.appendChild(h('p', { class: 'muted', text: 'No tips right now. You are on track.' }));
  for (const x of list) c5.appendChild(h('div', { class: 'tip' }, badge(x.kind === 'over' ? 'alert' : x.kind === 'subs' ? 'repeat' : 'sparkle', x.kind === 'over' ? '#DC2626' : '#3B82F6', 32), h('p', { text: x.text })));
  if (subs.items.length) c5.appendChild(h('p', { class: 'muted', text: subs.items.map((i) => i.name + ' ' + money(i.monthly)).join(' \u00b7 ') }));
  box.appendChild(c5);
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
