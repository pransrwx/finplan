// Pure finance computations over in-memory data. All amounts in centavos.
import { addDays, diffDays, startOfMonth, endOfMonth, addMonths, occurrences, splitKey, fromParts, daysInMonth, monthKey } from './dates.js';
import { occurrenceAmount, findAdjustment } from './payroll.js';
import { holdingValueCentavos } from './money.js';

export const SPENDABLE_KINDS = ['bank', 'ewallet', 'cash'];

export function byId(list) {
  const m = new Map();
  for (const x of list) m.set(x.id, x);
  return m;
}

export function rootCategoryId(catMap, id) {
  let c = catMap.get(id);
  let guard = 0;
  while (c && c.parentId && catMap.has(c.parentId) && guard++ < 10) c = catMap.get(c.parentId);
  return c ? c.id : null;
}

// Spending excludes transfers, adjustments, debt payments and goal contributions.
export function isSpending(t) {
  return t.type === 'expense' && !t.debtId && !t.goalId;
}
export function isEarning(t) {
  return t.type === 'income' && !t.debtId;
}

// Signed effect of a transaction on a wallet
export function effectOn(t, walletId) {
  let e = 0;
  if (t.type === 'income' && t.walletId === walletId) e += t.amount;
  else if (t.type === 'expense' && t.walletId === walletId) e -= t.amount;
  else if (t.type === 'adjustment' && t.walletId === walletId) e += t.direction === 'out' ? -t.amount : t.amount;
  else if (t.type === 'transfer') {
    if (t.toWalletId) {
      if (t.walletId === walletId) e -= t.amount;
      if (t.toWalletId === walletId) e += t.amount;
    }
    // A transfer without a destination (goal set-aside) does not move money.
  }
  return e;
}

// Cash balances (startingBalance + flows on/after startingDate), optionally up to a day.
export function walletBalances(S, upTo = null) {
  const wm = byId(S.wallets);
  const bal = new Map();
  for (const w of S.wallets) bal.set(w.id, w.startingBalance);
  for (const t of S.transactions) {
    if (t.deleted) continue;
    if (upTo && t.date > upTo) continue;
    const ids = t.type === 'transfer' ? [t.walletId, t.toWalletId] : [t.walletId];
    for (const id of ids) {
      if (!id) continue;
      const w = wm.get(id);
      if (!w || t.date < w.startingDate) continue;
      bal.set(id, bal.get(id) + effectOn(t, id));
    }
  }
  for (const w of S.wallets) {
    if (w.kind === 'investment') bal.set(w.id, holdingsValue(S, w.id));
  }
  return bal;
}

export function holdingPrice(h) {
  return h.manualPrice || h.lastPrice || h.avgCost;
}

export function holdingsValue(S, walletId) {
  let v = 0;
  for (const h of S.holdings || []) if (!h.deleted && h.walletId === walletId) v += holdingValueCentavos(h.quantity, holdingPrice(h));
  return v;
}

export function holdingCost(h) {
  return holdingValueCentavos(h.quantity, h.avgCost);
}

export function creditInfo(w, balance) {
  const owed = Math.max(0, -balance);
  return { owed, available: w.creditLimit ? Math.max(0, w.creditLimit - owed) : null };
}

export function debtPaid(d, txs) {
  let p = 0;
  for (const t of txs) if (!t.deleted && t.debtId === d.id) p += t.amount;
  return p;
}

export function debtRemaining(d, txs) {
  return d.settled ? 0 : Math.max(0, d.amount - debtPaid(d, txs));
}

export function goalSaved(g, txs) {
  let s = 0;
  for (const t of txs) if (!t.deleted && t.goalId === g.id) s += t.amount;
  return s;
}

export function netWorth(S, balances, includeOwesMe = false) {
  let total = 0;
  for (const w of S.wallets) {
    if (w.deleted) continue;
    const b = balances.get(w.id) || 0;
    if (w.kind === 'credit') total -= creditInfo(w, b).owed;
    else total += b;
  }
  for (const d of S.debts) {
    if (d.deleted) continue;
    const r = debtRemaining(d, S.transactions);
    if (d.direction === 'i_owe') total -= r;
    else if (includeOwesMe) total += r;
  }
  return total;
}

export function summary(txs, from, to) {
  let spent = 0;
  let income = 0;
  for (const t of txs) {
    if (t.deleted || t.date < from || t.date > to) continue;
    if (isSpending(t)) spent += t.amount;
    else if (isEarning(t)) income += t.amount;
  }
  return { spent, income, net: income - spent };
}

export function spendByCategory(S, from, to, { roots = true } = {}) {
  const cm = byId(S.categories);
  const m = new Map();
  for (const t of S.transactions) {
    if (t.deleted || !isSpending(t) || t.date < from || t.date > to) continue;
    const id = roots ? rootCategoryId(cm, t.categoryId) || 'none' : t.categoryId || 'none';
    m.set(id, (m.get(id) || 0) + t.amount);
  }
  return m;
}

export function spentInRoot(S, rootId, from, to) {
  const cm = byId(S.categories);
  let s = 0;
  for (const t of S.transactions) {
    if (t.deleted || !isSpending(t) || t.date < from || t.date > to) continue;
    if (rootCategoryId(cm, t.categoryId) === rootId) s += t.amount;
  }
  return s;
}

export function budgetStatusClass(pct) {
  if (pct > 100) return 'red';
  if (pct >= 80) return 'amber';
  return 'green';
}

export function budgetRows(S, mk, today) {
  const from = mk + '-01';
  const to = endOfMonth(from);
  const prevFrom = addMonths(from, -1, 1);
  const prevTo = endOfMonth(prevFrom);
  const spent = spendByCategory(S, from, to);
  const prevSpent = spendByCategory(S, prevFrom, prevTo);
  const rows = [];
  const roots = S.categories.filter((c) => !c.deleted && !c.parentId && c.type === 'expense').sort((a, b) => a.order - b.order);
  const daysLeft = today >= from && today <= to ? diffDays(today, to) + 1 : today < from ? diffDays(from, to) + 1 : 0;
  for (const c of roots) {
    const sp = spent.get(c.id) || 0;
    if (!c.monthlyBudget && !sp) continue;
    let carry = 0;
    if (c.rollover && c.monthlyBudget) carry = c.monthlyBudget - (prevSpent.get(c.id) || 0);
    const budget = c.monthlyBudget ? c.monthlyBudget + carry : 0;
    const remaining = budget - sp;
    const pct = budget > 0 ? Math.round((sp / budget) * 100) : sp > 0 ? 101 : 0;
    rows.push({
      cat: c,
      spent: sp,
      budget,
      baseBudget: c.monthlyBudget,
      carry,
      remaining,
      pct,
      status: budget ? budgetStatusClass(pct) : 'none',
      perDay: budget && daysLeft > 0 ? Math.max(0, Math.floor(remaining / daysLeft)) : 0,
      daysLeft,
    });
  }
  return rows;
}

// ---------- schedule ----------
export function salaryRules(S) {
  return S.recurring.filter((r) => !r.deleted && r.type === 'income');
}

export function nextPayday(S, today) {
  let best = null;
  for (const r of salaryRules(S)) {
    // Skip paydays already recorded (a salary confirmed early must not count as the next payday).
    const posted = r.lastPostedDate ? addDays(r.lastPostedDate, 1) : null;
    const from = posted && posted > addDays(today, 1) ? posted : addDays(today, 1);
    const list = occurrences(r, from, addDays(today, 62));
    if (list[0] && (!best || list[0] < best)) best = list[0];
  }
  if (!best) {
    const days = (S.settings && S.settings.paydays) || [];
    const [y, m, d] = splitKey(today);
    const cands = [];
    for (const off of [0, 1]) {
      const yy = m + off > 12 ? y + 1 : y;
      const mm = ((m + off - 1) % 12) + 1;
      for (const pd of days) cands.push(fromParts(yy, mm, Math.min(pd, daysInMonth(yy, mm))));
    }
    best = cands.filter((k) => k > today).sort()[0] || endOfMonth(today);
    if (best === today) best = addDays(today, 1);
  }
  return best;
}

// Unposted recurring occurrences from the rule's last posted date up to `to`.
export function pendingRecurring(S, to) {
  const out = [];
  for (const r of S.recurring) {
    if (r.deleted) continue;
    const from = r.lastPostedDate ? addDays(r.lastPostedDate, 1) : r.startDate;
    for (const d of occurrences(r, from, to)) out.push({ kind: 'recurring', item: r, date: d, amount: occurrenceAmount(r, d), adjusted: !!findAdjustment(r, d) });
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : 1));
}

export function installmentDueDate(inst, k) {
  const [y, m] = splitKey(inst.startDate);
  let first = fromParts(y, m, Math.min(inst.dueDay, daysInMonth(y, m)));
  if (first < inst.startDate) first = addMonths(fromParts(y, m, 1), 1, inst.dueDay);
  return addMonths(first, k, inst.dueDay);
}

export function upcomingInstallments(S, to) {
  const out = [];
  for (const i of S.installments) {
    if (i.deleted) continue;
    for (let k = i.paidCount; k < i.count; k++) {
      const d = installmentDueDate(i, k);
      if (d > to) break;
      out.push({ kind: 'installment', item: i, date: d, amount: i.monthlyAmount, n: k + 1 });
    }
  }
  return out;
}

export function creditDues(S, balances, today, to) {
  const out = [];
  for (const w of S.wallets) {
    if (w.deleted || w.archived || w.kind !== 'credit' || !w.dueDay) continue;
    const owed = creditInfo(w, balances.get(w.id) || 0).owed;
    if (!owed) continue;
    const [y, m] = splitKey(today);
    let d = fromParts(y, m, Math.min(w.dueDay, daysInMonth(y, m)));
    if (d < today) d = addMonths(fromParts(y, m, 1), 1, w.dueDay);
    if (d <= to) out.push({ kind: 'credit', item: w, date: d, amount: owed });
  }
  return out;
}

export function debtDues(S, from, to) {
  const out = [];
  for (const d of S.debts) {
    if (d.deleted || d.settled || !d.dueDate || d.dueDate > to || d.dueDate < from) continue;
    const r = debtRemaining(d, S.transactions);
    if (r > 0) out.push({ kind: 'debt', item: d, date: d.dueDate, amount: r });
  }
  return out;
}

export function spendableBalance(S, balances) {
  let s = 0;
  for (const w of S.wallets) if (!w.deleted && !w.archived && SPENDABLE_KINDS.includes(w.kind)) s += balances.get(w.id) || 0;
  return s;
}

export function goalDueUntil(S, today, until) {
  let due = 0;
  const days = Math.max(1, diffDays(today, until));
  for (const g of S.goals) {
    if (g.deleted || !g.targetDate || g.targetDate <= today) continue;
    const remaining = Math.max(0, g.target - goalSaved(g, S.transactions));
    const totalDays = Math.max(1, diffDays(today, g.targetDate));
    due += Math.ceil((remaining * Math.min(days, totalDays)) / totalDays);
  }
  return due;
}

export function safeToSpend(S, balances, today) {
  const payday = nextPayday(S, today);
  const days = Math.max(1, diffDays(today, payday));
  const spendable = spendableBalance(S, balances);
  let bills = 0;
  for (const p of pendingRecurring(S, addDays(payday, -1))) if (p.item.type === 'expense') bills += p.amount;
  for (const p of upcomingInstallments(S, addDays(payday, -1))) bills += p.amount;
  for (const p of creditDues(S, balances, today, addDays(payday, -1))) bills += p.amount;
  const goals = goalDueUntil(S, today, payday);
  const perDay = Math.max(0, Math.floor((spendable - bills - goals) / days));
  return { perDay, payday, days, spendable, bills, goals };
}

// 60-day forecast of spendable cash.
export function forecast(S, balances, today, horizon = 60) {
  const end = addDays(today, horizon);
  const events = [];
  for (const p of pendingRecurring(S, end)) {
    if (p.item.type === 'transfer') continue;
    events.push({ date: p.date < today ? today : p.date, amount: p.item.type === 'income' ? p.amount : -p.amount, label: p.item.name, kind: p.item.type === 'income' ? 'payday' : 'recurring' });
  }
  for (const p of upcomingInstallments(S, end)) events.push({ date: p.date < today ? today : p.date, amount: -p.amount, label: p.item.name + ' ' + p.n + '/' + p.item.count, kind: 'installment' });
  for (const p of creditDues(S, balances, today, end)) events.push({ date: p.date, amount: -p.amount, label: p.item.name + ' due', kind: 'credit' });
  const byDay = new Map();
  for (const e of events) {
    if (!byDay.has(e.date)) byDay.set(e.date, []);
    byDay.get(e.date).push(e);
  }
  let bal = spendableBalance(S, balances);
  const points = [];
  let lowest = null;
  for (let k = today, i = 0; i <= horizon; i++, k = addDays(k, 1)) {
    const ev = byDay.get(k) || [];
    for (const e of ev) bal += e.amount;
    const pt = { date: k, balance: bal, events: ev };
    points.push(pt);
    if (!lowest || bal < lowest.balance) lowest = pt;
  }
  return { points, lowest, events: events.sort((a, b) => (a.date < b.date ? -1 : 1)) };
}

export function canAfford(S, balances, today, amount, date) {
  const f = forecast(S, balances, today, Math.max(60, diffDays(today, date) + 1));
  const at = f.points.find((p) => p.date === date) || f.points[f.points.length - 1];
  const projected = at.balance - amount;
  let minAfter = projected;
  for (const p of f.points) if (p.date >= date) minAfter = Math.min(minAfter, p.balance - amount);
  return { ok: projected >= 0 && minAfter >= 0, projected, minAfter };
}

export function dailySpentInRoot(S, rootId, day) {
  return spentInRoot(S, rootId, day, day);
}

export function monthRange(k) {
  return [startOfMonth(k), endOfMonth(k)];
}

export function median(arr) {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}

export { monthKey };
