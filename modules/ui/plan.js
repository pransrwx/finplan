// Plan: 60-day cash-flow forecast, affordability check, recurring, installments, goals, debts, credit cards.
import { h, clear, card, sectionTitle, button, money, listRow, segmented, field, textInput, progress, emptyState, toast } from './dom.js';
import { app, payInstallment, nextInstallmentDate } from '../data.js';
import { today, formatDay, relativeDay, nextOccurrence, isValidDayKey } from '../dates.js';
import { walletBalances, forecast, canAfford, goalSaved, debtRemaining, creditInfo, byId } from '../finance.js';
import { parseAmount } from '../money.js';
import { subscriptionMonthlyTotal } from '../insights.js';
import { lineChart } from './charts.js';
import { openRecurringForm, openInstallmentForm, openGoalForm, openContribute, openDebtForm, openDebtPayment, openTxEditor, amountInput } from './forms.js';
import { guard } from '../errors.js';

const st = { sub: 'recurring' };

function forecastCard(S, balances, t) {
  const f = forecast(S, balances, t, 60);
  const markers = [];
  f.points.forEach((p, i) => {
    if (p.events.some((e) => e.kind === 'payday')) markers.push({ index: i, cls: 'pay', label: 'Payday ' + formatDay(p.date) });
  });
  const lowIdx = f.points.indexOf(f.lowest);
  markers.push({ index: lowIdx, cls: 'low', label: 'Lowest ' + money(f.lowest.balance) });
  const c = card(
    sectionTitle('Next 60 days'),
    lineChart(f.points.map((p) => ({ date: p.date, value: p.balance })), { title: 'Projected spendable balance for 60 days', markers }),
    h('div', { class: 'legend' }, h('span', null, h('span', { class: 'dot dot-red' }), 'Lowest point'), h('span', null, h('span', { class: 'dot dot-income' }), 'Payday')),
    h('div', { class: 'kv' }, h('span', { text: 'Lowest point' }), h('span', { class: f.lowest.balance < 0 ? 'neg' : '', text: money(f.lowest.balance) + ' on ' + formatDay(f.lowest.date, { weekday: false }) })),
  );
  const upcoming = f.events.filter((e) => e.date >= t).slice(0, 8);
  for (const e of upcoming) c.appendChild(listRow({ iconKey: e.kind === 'payday' ? 'briefcase' : e.kind === 'installment' ? 'card' : e.kind === 'credit' ? 'card' : 'repeat', color: e.amount > 0 ? '#4E93B5' : '#7C3AED', title: e.label, subtitle: relativeDay(e.date, t), right: money(e.amount, { sign: true }) }));
  return c;
}

function affordCard(S, balances, t) {
  const amt = amountInput(null);
  amt.setAttribute('aria-label', 'Amount');
  const date = h('input', { type: 'date', class: 'input', value: t, attrs: { min: t, 'aria-label': 'Date' } });
  const out = h('p', { attrs: { 'aria-live': 'polite' } });
  const check = () => {
    const a = parseAmount(amt.value);
    if (a === null || !isValidDayKey(date.value)) {
      out.textContent = 'Enter an amount and a date.';
      return;
    }
    const d = date.value < t ? t : date.value;
    const r = canAfford(S, balances, t, a, d);
    out.className = r.ok ? 'pos' : 'neg';
    out.textContent = (r.ok ? 'Yes. ' : 'No. ') + 'Projected balance on ' + formatDay(d) + ' after spending ' + money(a) + ': ' + money(r.projected) + '.' + (r.ok ? '' : ' Lowest after that: ' + money(r.minAfter) + '.');
  };
  return card(sectionTitle('Can I afford it?'), h('div', { class: 'form-row' }, field('Amount', amt), field('On', date)), button('Check', check, { kind: 'primary' }), out);
}

function recurringList(box, S) {
  const t = today();
  const subs = subscriptionMonthlyTotal(S);
  const c = card(sectionTitle('Recurring & subscriptions', button('Add', () => openRecurringForm(), { kind: 'ghost', iconName: 'plus', cls: 'btn-small' })));
  if (subs.items.length) c.appendChild(h('div', { class: 'kv' }, h('span', { text: 'Subscriptions per month' }), h('span', { text: money(subs.total) })));
  if (!S.recurring.length) c.appendChild(emptyState('repeat', 'No recurring items. Try: netflix 549 monthly'));
  for (const r of S.recurring) {
    const next = nextOccurrence(r, r.lastPostedDate && r.lastPostedDate >= t ? r.lastPostedDate : addDaysSafe(t, -1));
    c.appendChild(listRow({ iconKey: r.type === 'income' ? 'briefcase' : 'repeat', color: r.type === 'income' ? '#4E93B5' : '#7C3AED', title: r.name, subtitle: r.frequency + (next ? ' \u00b7 next ' + relativeDay(next, t) : ' \u00b7 ended') + (r.autoPost ? ' \u00b7 auto' : ''), right: money(r.amount), onClick: () => openRecurringForm(r), chevron: true }));
  }
  box.appendChild(c);
}

function addDaysSafe(k, n) {
  const d = new Date(Number(k.slice(0, 4)), Number(k.slice(5, 7)) - 1, Number(k.slice(8)) + n);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function installmentList(box, S) {
  const t = today();
  const c = card(sectionTitle('Installments', button('Add', () => openInstallmentForm(), { kind: 'ghost', iconName: 'plus', cls: 'btn-small' })));
  if (!S.installments.length) c.appendChild(emptyState('card', 'No installments. Try: phone 12000 6 months'));
  for (const i of S.installments) {
    const next = nextInstallmentDate(i);
    c.appendChild(
      h(
        'div',
        { class: 'form' },
        listRow({ iconKey: 'card', color: '#D97706', title: i.name, subtitle: i.paidCount + ' of ' + i.count + ' paid' + (next ? ' \u00b7 next ' + relativeDay(next, t) : ' \u00b7 done'), right: money(i.monthlyAmount), rightSub: money(i.monthlyAmount * (i.count - i.paidCount)) + ' left', onClick: () => openInstallmentForm(i) }),
        progress((i.paidCount / i.count) * 100, 'green', i.name + ' paid'),
        next ? button('Pay ' + money(i.monthlyAmount), guard(async () => {
          await payInstallment(i, t);
          toast('Payment ' + (i.paidCount + 1) + ' of ' + i.count + ' recorded');
        }), { kind: 'primary', cls: 'btn-small' }) : null,
      ),
    );
  }
  box.appendChild(c);
}

function goalList(box, S) {
  const c = card(sectionTitle('Goals', button('Add', () => openGoalForm(), { kind: 'ghost', iconName: 'plus', cls: 'btn-small' })));
  if (!S.goals.length) c.appendChild(emptyState('target', 'No goals yet. Try: emergency fund 3750 after adding one.'));
  const wm = byId(S.wallets);
  for (const g of S.goals) {
    const saved = goalSaved(g, S.transactions);
    const pct = (saved / g.target) * 100;
    const w = wm.get(g.walletId);
    c.appendChild(
      h(
        'div',
        { class: 'form' },
        listRow({ iconKey: 'target', color: '#5B7FC7', title: g.name, subtitle: Math.floor(pct) + '% \u00b7 ' + money(Math.max(0, g.target - saved)) + ' to go' + (g.targetDate ? ' \u00b7 by ' + formatDay(g.targetDate, { weekday: false, year: true }) : '') + (w ? ' \u00b7 in ' + w.name : ''), right: money(saved), rightSub: 'of ' + money(g.target), onClick: () => openGoalForm(g) }),
        progress(pct, pct >= 100 ? 'green' : 'income', g.name + ' progress'),
        button('Add money', () => openContribute(g), { cls: 'btn-small', iconName: 'plus' }),
      ),
    );
  }
  box.appendChild(c);
}

function debtList(box, S) {
  const c = card(sectionTitle('Debts', button('Add', () => openDebtForm(), { kind: 'ghost', iconName: 'plus', cls: 'btn-small' })));
  const open = S.debts.filter((d) => !d.settled);
  const settled = S.debts.filter((d) => d.settled);
  if (!S.debts.length) c.appendChild(emptyState('users', 'No debts. Try: ian owes me 300'));
  const owesMe = open.filter((d) => d.direction === 'owes_me');
  const iOwe = open.filter((d) => d.direction === 'i_owe');
  const group = (title, list) => {
    if (!list.length) return;
    const total = list.reduce((n, d) => n + debtRemaining(d, S.transactions), 0);
    c.appendChild(h('div', { class: 'kv' }, h('span', { class: 'label', text: title }), h('span', { text: money(total) })));
    for (const d of list) {
      c.appendChild(h('div', { class: 'form' }, listRow({ iconKey: 'users', color: d.direction === 'owes_me' ? '#4E93B5' : '#DC2626', title: d.person, subtitle: (d.dueDate ? 'due ' + formatDay(d.dueDate, { weekday: false }) : 'no due date') + (d.note ? ' \u00b7 ' + d.note : ''), right: money(debtRemaining(d, S.transactions)), rightSub: 'of ' + money(d.amount), onClick: () => openDebtForm(d) }), button(d.direction === 'owes_me' ? 'Record payment received' : 'Record payment', () => openDebtPayment(d), { cls: 'btn-small' })));
    }
  };
  group('Owed to you', owesMe);
  group('You owe', iOwe);
  if (settled.length) c.appendChild(h('p', { class: 'muted', text: settled.length + ' settled' }));
  box.appendChild(c);
}

function creditList(box, S, balances) {
  const cards = S.wallets.filter((w) => w.kind === 'credit' && !w.archived);
  const c = card(sectionTitle('Credit cards'));
  if (!cards.length) c.appendChild(emptyState('card', 'No credit cards. Add one in Settings, Wallets.'));
  const spendable = S.wallets.find((w) => w.kind === 'bank' && !w.archived) || S.wallets.find((w) => w.kind !== 'credit');
  for (const w of cards) {
    const ci = creditInfo(w, balances.get(w.id) || 0);
    c.appendChild(
      h(
        'div',
        { class: 'form' },
        listRow({ iconKey: 'card', color: w.color, title: w.name, subtitle: (w.dueDay ? 'due on the ' + w.dueDay : 'no due day set') + (ci.available !== null ? ' \u00b7 ' + money(ci.available) + ' available' : ''), right: money(ci.owed), rightSub: 'owed' }),
        w.creditLimit ? progress((ci.owed / w.creditLimit) * 100, ci.owed / w.creditLimit > 0.8 ? 'amber' : 'green', w.name + ' used') : null,
        ci.owed ? button('Pay ' + money(ci.owed), () => openTxEditor({ type: 'transfer', amount: ci.owed, walletId: spendable ? spendable.id : null, toWalletId: w.id, date: today(), name: 'Pay ' + w.name, attachmentIds: [] }, { isNew: true, title: 'Pay credit card' }), { kind: 'primary', cls: 'btn-small' }) : null,
      ),
    );
  }
  box.appendChild(c);
}

export function renderPlan(view, params = {}) {
  if (params.sub) {
    st.sub = params.sub;
    params.sub = null;
  }
  const top = h('div', { class: 'form' });
  const subBox = h('div', { class: 'form' });
  const seg = segmented(
    [
      { value: 'recurring', label: 'Recurring' },
      { value: 'installments', label: 'Installments' },
      { value: 'goals', label: 'Goals' },
      { value: 'debts', label: 'Debts' },
      { value: 'credit', label: 'Cards' },
    ],
    st.sub,
    (v) => {
      st.sub = v;
      renderSub();
    },
    'Plan sections',
  );
  function renderSub() {
    const S = app.S;
    const balances = walletBalances(S);
    clear(subBox);
    if (st.sub === 'recurring') recurringList(subBox, S);
    else if (st.sub === 'installments') installmentList(subBox, S);
    else if (st.sub === 'goals') goalList(subBox, S);
    else if (st.sub === 'debts') debtList(subBox, S);
    else creditList(subBox, S, balances);
  }
  function renderTop() {
    const S = app.S;
    const balances = walletBalances(S);
    clear(top);
    top.appendChild(forecastCard(S, balances, today()));
    top.appendChild(affordCard(S, balances, today()));
  }
  view.appendChild(top);
  view.appendChild(seg);
  view.appendChild(subBox);
  renderTop();
  renderSub();
  return {
    onData: () => {
      renderTop();
      renderSub();
    },
  };
}

export { textInput };
