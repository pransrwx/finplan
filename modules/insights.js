// Rule-based insights and tips. Pure functions; text only.
import { addDays, startOfMonth, endOfMonth, diffDays, daysInMonth, splitKey, addMonths } from './dates.js';
import { byId, rootCategoryId, isSpending, budgetRows, median, spendByCategory } from './finance.js';
import { formatMoney } from './money.js';

const MONTHLY_FACTOR = { daily: 30, weekly: 4.33, semimonthly: 2, monthly: 1, yearly: 1 / 12 };

export function subscriptionMonthlyTotal(S) {
  const cm = byId(S.categories);
  let total = 0;
  const items = [];
  for (const r of S.recurring) {
    if (r.deleted || r.type !== 'expense') continue;
    const root = cm.get(rootCategoryId(cm, r.categoryId));
    if (!root || root.name.toLowerCase() !== 'subscriptions') continue;
    const m = Math.round(r.amount * (MONTHLY_FACTOR[r.frequency] || 1));
    total += m;
    items.push({ name: r.name, monthly: m });
  }
  return { total, items };
}

export function tips(S, today) {
  const out = [];
  const cm = byId(S.categories);
  const [y, m, d] = splitKey(today);
  const dim = daysInMonth(y, m);
  const monthPct = (d / dim) * 100;
  // over-pace budgets
  for (const r of budgetRows(S, today.slice(0, 7), today)) {
    if (!r.budget) continue;
    if (r.pct > 100) out.push({ id: 'over-' + r.cat.id + '-' + today.slice(0, 7), kind: 'over', text: r.cat.name + ' is over budget by ' + formatMoney(-r.remaining) + ' this month.' });
    else if (r.pct > monthPct + 15 && d < dim) out.push({ id: 'pace-' + r.cat.id + '-' + today, kind: 'pace', text: r.cat.name + ' is at ' + r.pct + '% of budget with ' + Math.round(100 - monthPct) + '% of the month left. Keep to ' + formatMoney(r.perDay) + '/day to stay on track.' });
  }
  // frequency spikes: names used much more this week than the weekly average of the 4 weeks before
  const weekFrom = addDays(today, -6);
  const prevFrom = addDays(today, -34);
  const counts = new Map();
  const prev = new Map();
  for (const t of S.transactions) {
    if (t.deleted || !isSpending(t)) continue;
    const k = t.name.toLowerCase();
    if (t.date >= weekFrom && t.date <= today) counts.set(k, (counts.get(k) || 0) + 1);
    else if (t.date >= prevFrom && t.date < weekFrom) prev.set(k, (prev.get(k) || 0) + 1);
  }
  for (const [k, c] of counts) {
    const avg = (prev.get(k) || 0) / 4;
    if (c >= 3 && c >= 2 * Math.max(1, avg)) out.push({ id: 'freq-' + k + '-' + today, kind: 'freq', text: k[0].toUpperCase() + k.slice(1) + ' ' + c + ' times this week, more than usual.' });
  }
  // unusual expense vs 30-day category median
  const from30 = addDays(today, -30);
  const byCat = new Map();
  for (const t of S.transactions) {
    if (t.deleted || !isSpending(t) || t.date < from30 || t.date > today) continue;
    const rid = rootCategoryId(cm, t.categoryId) || 'none';
    if (!byCat.has(rid)) byCat.set(rid, []);
    byCat.get(rid).push(t.amount);
  }
  for (const t of S.transactions) {
    if (t.deleted || !isSpending(t) || t.date < addDays(today, -2) || t.date > today) continue;
    const list = byCat.get(rootCategoryId(cm, t.categoryId) || 'none') || [];
    if (list.length < 5) continue;
    const med = median(list);
    if (t.amount >= 3 * med && t.amount >= 50000) out.push({ id: 'unusual-' + t.id, kind: 'unusual', text: t.name + ' (' + formatMoney(t.amount) + ') is about ' + Math.round(t.amount / Math.max(1, med)) + 'x your usual for this category.' });
  }
  // subscriptions total
  const subs = subscriptionMonthlyTotal(S);
  if (subs.items.length) out.push({ id: 'subs-' + today.slice(0, 7), kind: 'subs', text: 'Subscriptions cost about ' + formatMoney(subs.total) + ' a month (' + subs.items.length + (subs.items.length === 1 ? ' item).' : ' items).') });
  return out;
}

export function monthOverMonth(S, today) {
  const curFrom = startOfMonth(today);
  const prevFrom = addMonths(curFrom, -1, 1);
  const day = Number(today.slice(8));
  const prevTo = addDays(prevFrom, Math.min(day, daysInMonth(...splitKey(prevFrom).slice(0, 2))) - 1);
  const cur = spendByCategory(S, curFrom, today);
  const prev = spendByCategory(S, prevFrom, prevTo);
  const prevFull = spendByCategory(S, prevFrom, endOfMonth(prevFrom));
  const sum = (m) => [...m.values()].reduce((a, b) => a + b, 0);
  return { cur, prev, prevFull, curTotal: sum(cur), prevTotal: sum(prev), prevFullTotal: sum(prevFull), day };
}

export function topNames(S, from, to, n = 5) {
  const m = new Map();
  for (const t of S.transactions) {
    if (t.deleted || !isSpending(t) || t.date < from || t.date > to) continue;
    const k = t.name.trim().toLowerCase();
    const cur = m.get(k) || { name: t.name, total: 0, count: 0 };
    cur.total += t.amount;
    cur.count++;
    m.set(k, cur);
  }
  return [...m.values()].sort((a, b) => b.total - a.total).slice(0, n);
}

// Spending stats for a period [from, to] (to is clamped to today for averages).
export function periodStats(S, from, to, today) {
  const end = to > today ? today : to;
  const days = Math.max(1, diffDays(from, end) + 1);
  const byDay = new Map();
  let spent = 0;
  let income = 0;
  let count = 0;
  for (const t of S.transactions) {
    if (t.deleted || t.date < from || t.date > to) continue;
    if (isSpending(t)) {
      spent += t.amount;
      count++;
      byDay.set(t.date, (byDay.get(t.date) || 0) + t.amount);
    } else if (t.type === 'income' && !t.debtId) income += t.amount;
  }
  const daily = [];
  for (let d = from; d <= to; d = addDays(d, 1)) daily.push({ date: d, value: byDay.get(d) || 0 });
  let biggest = null;
  for (const x of daily) if (x.value > 0 && (!biggest || x.value > biggest.value)) biggest = x;
  const noSpend = daily.filter((x) => x.date <= end && x.value === 0).length;
  const weekday = [0, 0, 0, 0, 0, 0, 0];
  const weekdayN = [0, 0, 0, 0, 0, 0, 0];
  for (const x of daily) {
    if (x.date > end) continue;
    const [y, m, d] = splitKey(x.date);
    const wd = new Date(y, m - 1, d).getDay();
    weekday[wd] += x.value;
    weekdayN[wd]++;
  }
  const weekdayAvg = weekday.map((v, i) => (weekdayN[i] ? Math.round(v / weekdayN[i]) : 0));
  return { spent, income, net: income - spent, count, days, dailyAvg: Math.round(spent / days), daily, biggest, noSpend, weekdayAvg };
}

// Per-category change between two maps of root category id -> amount.
export function categoryChanges(cur, prev) {
  const ids = new Set([...cur.keys(), ...prev.keys()]);
  const out = [];
  for (const id of ids) {
    const a = cur.get(id) || 0;
    const b = prev.get(id) || 0;
    if (a === b) continue;
    out.push({ id, cur: a, prev: b, diff: a - b, pct: b ? Math.round(((a - b) / b) * 100) : null });
  }
  return out.sort((x, y) => Math.abs(y.diff) - Math.abs(x.diff));
}

export { diffDays };
