// Adjust one upcoming payday: absences, holiday pay, other additions or deductions.
import { h, sheet, field, button, toast, money, iconButton } from './dom.js';
import { amountInput } from './forms.js';
import { app, save } from '../data.js';
import { parseAmount } from '../money.js';
import { formatDay, today, addDays, occurrences } from '../dates.js';
import { defaultDailyRate, computeAdjusted, findAdjustment, withAdjustment } from '../payroll.js';
import { guard, friendlyMessage } from '../errors.js';

// Next `n` unposted occurrences of a recurring rule.
export function upcomingOccurrences(r, n = 4) {
  const t = today();
  const from = r.lastPostedDate ? addDays(r.lastPostedDate, 1) : r.startDate;
  return occurrences(r, from < t ? from : t, addDays(t, 400)).slice(0, n);
}

function stepper(label, hint, halfDays, onChange) {
  let v = halfDays;
  const out = h('output', { class: 'stepper-value', attrs: { 'aria-live': 'polite' } });
  const minus = iconButton('minus', 'Less ' + label.toLowerCase(), () => set(v - 1), 'stepper-btn');
  const plus = iconButton('plus', 'More ' + label.toLowerCase(), () => set(v + 1), 'stepper-btn');
  const set = (nv) => {
    v = Math.max(0, Math.min(62, nv));
    out.textContent = v % 2 ? (v / 2).toFixed(1) : String(v / 2);
    minus.disabled = v === 0;
    onChange(v);
  };
  const el = h('div', { class: 'stepper-row' }, h('div', { class: 'stepper-text' }, h('div', { class: 'stepper-label', text: label }), h('div', { class: 'field-hint', text: hint })), h('div', { class: 'stepper', attrs: { role: 'group', 'aria-label': label } }, minus, out, plus));
  set(v);
  return el;
}

export function openPaydayAdjust(r0, date, onDone = null) {
  const r = app.S.recurring.find((x) => x.id === r0.id) || r0;
  const existing = findAdjustment(r, date);
  const counts = { absent: 0, regular_holiday: 0, special_holiday: 0 };
  let addC = 0;
  let deductC = 0;
  if (existing) {
    for (const l of existing.lines) {
      if (l.kind in counts) counts[l.kind] = l.halfDays;
      if (l.kind === 'other_add') addC = l.amount;
      if (l.kind === 'other_deduct') deductC = l.amount;
    }
  }
  const rateIn = amountInput(r.dailyRate || defaultDailyRate(r));
  const addIn = amountInput(addC || null);
  const dedIn = amountInput(deductC || null);
  const err = h('p', { class: 'field-error', attrs: { 'aria-live': 'polite' } });
  const totalEl = h('div', { class: 'adjust-total-amt' });
  const diffEl = h('div', { class: 'adjust-total-sub' });
  let result = null;

  const recalc = () => {
    err.textContent = '';
    const rate = rateIn.value.trim() ? parseAmount(rateIn.value) : 0;
    const add = addIn.value.trim() ? parseAmount(addIn.value) : 0;
    const ded = dedIn.value.trim() ? parseAmount(dedIn.value) : 0;
    if (rate === null || add === null || ded === null) {
      err.textContent = 'Enter valid amounts';
      result = null;
      return;
    }
    result = { ...computeAdjusted(r.amount, rate, counts, { add, deduct: ded }), rate };
    totalEl.textContent = money(result.amount);
    const d = result.amount - r.amount;
    diffEl.textContent = d === 0 ? 'Same as usual' : (d > 0 ? money(d) + ' more than usual' : money(-d) + ' less than usual');
    diffEl.className = 'adjust-total-sub ' + (d > 0 ? 'pos' : d < 0 ? 'neg' : '');
  };
  for (const el of [rateIn, addIn, dedIn]) el.addEventListener('input', recalc);

  const doSave = async (adj) => {
    try {
      const rateVal = result && result.rate ? result.rate : null;
      await save('recurring', { ...r, dailyRate: rateVal || r.dailyRate || null, adjustments: withAdjustment(r, date, adj) });
      s.close();
      if (onDone) onDone();
      toast(adj ? r.name + ' on ' + formatDay(date, { weekday: false }) + ' set to ' + money(adj.amount) : r.name + ' back to the usual ' + money(r.amount));
    } catch (e) {
      err.textContent = friendlyMessage(e);
    }
  };

  const s = sheet({
    title: 'Adjust ' + r.name,
    full: true,
    content: h(
      'div',
      { class: 'form' },
      h('p', { class: 'muted', text: formatDay(date, { year: true }) + '. Usual pay ' + money(r.amount) + '. This changes only this payday.' }),
      h('div', { class: 'adjust-total' }, h('div', { class: 'adjust-total-label', text: 'This payday' }), totalEl, diffEl),
      field('Daily rate', rateIn, 'Estimated from your usual pay (261 working days a year). Change it if your payslip says otherwise.'),
      stepper('Days absent', 'Deducts 1 daily rate per day', counts.absent, (v) => ((counts.absent = v), recalc())),
      stepper('Regular holidays worked', 'Double pay: adds 1 daily rate per day', counts.regular_holiday, (v) => ((counts.regular_holiday = v), recalc())),
      stepper('Special holidays worked', 'Adds 30% of a daily rate per day', counts.special_holiday, (v) => ((counts.special_holiday = v), recalc())),
      h('div', { class: 'form-row' }, field('Other addition', addIn, 'Bonus, overtime'), field('Other deduction', dedIn, 'Loan, cash advance')),
      err,
      existing ? button('Use the usual amount', guard(() => doSave(null)), { iconName: 'undo' }) : null,
    ),
    actions: [button('Save', guard(async () => {
      recalc();
      if (!result) return;
      const unchanged = result.lines.length === 0;
      await doSave(unchanged ? null : { amount: result.amount, note: result.note, lines: result.lines });
    }), { kind: 'primary' })],
  });
  recalc();
}

// Small block listing the next paydays of an income rule with Adjust buttons.
export function paydayList(r0) {
  const box = h('div', { class: 'payday-list' });
  const render = () => {
    const r = app.S.recurring.find((x) => x.id === r0.id) || r0;
    box.replaceChildren();
    for (const d of upcomingOccurrences(r, 4)) {
      const adj = findAdjustment(r, d);
      const sub = adj ? money(adj.amount) + (adj.note ? ' \u00b7 ' + adj.note : '') : money(r.amount) + ' usual';
      box.appendChild(
        h(
          'div',
          { class: 'payday-item' },
          h('div', { class: 'payday-text' }, h('div', { class: 'payday-date', text: formatDay(d, { weekday: true }) }), h('div', { class: 'field-hint', text: sub })),
          button(adj ? 'Edit' : 'Adjust', () => openPaydayAdjust(r, d, render), { cls: 'btn-small', iconName: 'sliders' }),
        ),
      );
    }
  };
  render();
  return box;
}
