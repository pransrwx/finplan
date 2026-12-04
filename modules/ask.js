// Ask FinPlan: offline rule-based intent matcher. No AI, no network. Output is plain text.
import { parseEntry, normalizeKey } from './parser.js';
import { formatMoney, parseAmount } from './money.js';
import { addDays, startOfMonth, endOfMonth, addMonths, startOfWeek, formatDay, MONTHS, fromParts, daysInMonth, splitKey, formatMonth } from './dates.js';
import { byId, rootCategoryId, isSpending, netWorth, budgetRows, goalSaved, canAfford, creditInfo, safeToSpend } from './finance.js';

export const SUGGESTIONS = ['How much did I spend on food this month?', 'Biggest expenses this month', 'BDO balance', 'Net worth', 'Budget left', 'Can I afford 5000 on the 20th?', 'Malaysia trip progress', 'Grab in November'];

const QUESTION_WORDS = ['how', 'what', 'whats', "what's", 'can', 'show', 'my', 'which', 'when', 'is', 'am', 'do', 'did', 'list', 'top', 'biggest', 'largest', 'net', 'balance', 'budget', 'progress', 'afford', 'spent', 'spend', 'total'];

export function looksLikeQuestion(q) {
  const s = normalizeKey(q);
  if (s.includes('?')) return true;
  const first = s.split(' ')[0];
  if (QUESTION_WORDS.includes(first)) return true;
  return /\b(balance|net worth|budget|progress|afford|spent|spend|biggest|in (jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec))/.test(s);
}

function period(s, today) {
  if (s.includes('today')) return { from: today, to: today, label: 'today' };
  if (s.includes('yesterday')) {
    const y = addDays(today, -1);
    return { from: y, to: y, label: 'yesterday' };
  }
  if (s.includes('last week')) {
    const st = addDays(startOfWeek(today), -7);
    return { from: st, to: addDays(st, 6), label: 'last week' };
  }
  if (s.includes('this week') || s.includes('week')) return { from: startOfWeek(today), to: today, label: 'this week' };
  if (s.includes('last month')) {
    const st = addMonths(startOfMonth(today), -1, 1);
    return { from: st, to: endOfMonth(st), label: 'last month' };
  }
  if (s.includes('this year')) return { from: today.slice(0, 4) + '-01-01', to: today, label: 'this year' };
  if (s.includes('cebu')) return { from: '2026-11-01', to: today, label: 'since Nov 1 (Cebu)' };
  const words = s.split(' ');
  for (let i = 0; i < words.length; i++) {
    const w = words[i].replace(/[^a-z]/g, '');
    const mi = MONTHS.findIndex((m) => m === w || m.slice(0, 3) === w);
    if (mi >= 0 && (i === 0 || ['in', 'for', 'during', 'of'].includes(words[i - 1]) || i === words.length - 1)) {
      const [y] = splitKey(today);
      let yr = y;
      if (fromParts(y, mi + 1, 1) > today) yr = y - 1;
      const from = fromParts(yr, mi + 1, 1);
      return { from, to: fromParts(yr, mi + 1, daysInMonth(yr, mi + 1)), label: formatMonth(from.slice(0, 7)) };
    }
  }
  return { from: startOfMonth(today), to: today, label: 'this month' };
}

function findWallet(s, S) {
  for (const w of S.wallets) {
    const keys = [w.name.toLowerCase(), ...(w.aliases || [])];
    if (keys.some((k) => k && new RegExp('(^|\\s)' + escapeRe(k) + '($|\\s|\\?|\')').test(s))) return w;
  }
  return null;
}

function findCategory(s, S) {
  let best = null;
  for (const c of S.categories) {
    const keys = [c.name.toLowerCase(), ...(c.keywords || [])];
    if (keys.some((k) => k && new RegExp('(^|\\s)' + escapeRe(k) + '($|\\s|\\?)').test(s))) {
      if (!best || (!c.parentId && best.parentId)) best = c; // prefer the root category for questions
    }
  }
  return best;
}

function findGoal(s, S) {
  return S.goals.find((g) => s.includes(g.name.toLowerCase())) || null;
}

function escapeRe(k) {
  let o = '';
  for (const ch of k) o += /[a-z0-9 ]/.test(ch) ? ch : '\\' + ch;
  return o;
}

const STOP = new Set(['how', 'much', 'did', 'i', 'spend', 'spent', 'on', 'in', 'for', 'this', 'last', 'month', 'week', 'today', 'yesterday', 'year', 'what', 'my', 'total', 'the', 'was', 'is', 'at', 'show', 'me', '?']);

export function answerQuestion(q, { S, balances, today }) {
  const s = normalizeKey(q).replace(/\?/g, ' ?').trim();
  const cm = byId(S.categories);
  const sum = (list) => list.reduce((n, t) => n + t.amount, 0);

  // afford
  if (s.includes('afford')) {
    const p = parseEntry(q.replace(/\?/g, ''), { today, wallets: [], categories: [], goals: [], debts: [], learned: new Map() });
    let amount = p.amount;
    if (!amount) {
      for (const tok of s.split(' ')) {
        const a = parseAmount(tok);
        if (a) amount = a;
      }
    }
    if (!amount) return { text: 'Tell me an amount, like: can I afford 5000 on the 20th?' };
    let date = p.date;
    const m = s.match(/the (\d{1,2})(st|nd|rd|th)?\b/);
    if (m) {
      const d = Number(m[1]);
      const [y, mo] = splitKey(today);
      if (d >= 1 && d <= 31) {
        let k = fromParts(y, mo, Math.min(d, daysInMonth(y, mo)));
        if (k < today) k = addMonths(fromParts(y, mo, 1), 1, d);
        date = k;
      }
    }
    if (date < today) date = today;
    const r = canAfford(S, balances, today, amount, date);
    const head = r.ok ? 'Yes.' : 'No.';
    return {
      text: head + ' Spending ' + formatMoney(amount) + ' on ' + formatDay(date) + ' leaves a projected ' + formatMoney(r.projected) + ' across your spendable wallets' + (r.ok ? '' : ', and your balance would dip to ' + formatMoney(r.minAfter) + ' before your next income') + '.',
      link: { tab: 'plan' },
    };
  }

  if (s.includes('net worth')) {
    const nw = netWorth(S, balances, !!(S.settings && S.settings.includeOwesMe));
    return { text: 'Your net worth is ' + formatMoney(nw) + '.' };
  }

  if (s.includes('safe to spend')) {
    const st = safeToSpend(S, balances, today);
    return { text: 'Safe to spend today: ' + formatMoney(st.perDay) + ' (' + st.days + ' days to payday on ' + formatDay(st.payday) + ').' };
  }

  const goal = findGoal(s, S);
  if (goal || s.includes('goal')) {
    const list = goal ? [goal] : S.goals;
    if (!list.length) return { text: 'You have no goals yet. Add one in Plan, Goals.' };
    const parts = list.map((g) => {
      const saved = goalSaved(g, S.transactions);
      const pct = Math.min(100, Math.floor((saved / g.target) * 100));
      return g.name + ': ' + pct + '% (' + formatMoney(saved) + ' of ' + formatMoney(g.target) + ', ' + formatMoney(Math.max(0, g.target - saved)) + ' to go)';
    });
    return { text: parts.join('. ') + '.', link: { tab: 'plan', sub: 'goals' } };
  }

  const wallet = findWallet(s, S);
  if (wallet && (s.includes('balance') || s.includes('how much is in') || s.includes('left in') || s.split(' ').length <= 2)) {
    const b = balances.get(wallet.id) || 0;
    if (wallet.kind === 'credit') {
      const ci = creditInfo(wallet, b);
      return { text: wallet.name + ': ' + formatMoney(ci.owed) + ' owed' + (ci.available !== null ? ', ' + formatMoney(ci.available) + ' available' : '') + '.', link: { tab: 'history', filter: { walletId: wallet.id } } };
    }
    return { text: wallet.name + ' balance is ' + formatMoney(b) + '.', link: { tab: 'history', filter: { walletId: wallet.id } } };
  }

  if (s.includes('budget') || (s.includes('left') && !wallet)) {
    const rows = budgetRows(S, today.slice(0, 7), today);
    const cat = findCategory(s, S);
    if (cat) {
      const root = cm.get(rootCategoryId(cm, cat.id));
      const r = rows.find((x) => x.cat.id === root.id);
      if (!r || !r.budget) return { text: root.name + ' has no monthly budget. Set one in Settings, Categories.' };
      return { text: root.name + ': ' + formatMoney(r.remaining) + ' left of ' + formatMoney(r.budget) + ' this month' + (r.perDay ? ' (' + formatMoney(r.perDay) + '/day for the rest of the month)' : '') + '.', link: { tab: 'budget' } };
    }
    const withBudget = rows.filter((r) => r.budget);
    if (!withBudget.length) return { text: 'No budgets set yet.' };
    const left = withBudget.reduce((n, r) => n + r.remaining, 0);
    const over = withBudget.filter((r) => r.remaining < 0).map((r) => r.cat.name);
    return { text: formatMoney(left) + ' left across ' + withBudget.length + ' budgets this month.' + (over.length ? ' Over budget: ' + over.join(', ') + '.' : ''), link: { tab: 'budget' } };
  }

  const per = period(s, today);
  const inRange = S.transactions.filter((t) => !t.deleted && t.date >= per.from && t.date <= per.to);

  if (s.includes('biggest') || s.includes('largest') || s.includes('top')) {
    const top = inRange.filter(isSpending).sort((a, b) => b.amount - a.amount).slice(0, 5);
    if (!top.length) return { text: 'No expenses ' + per.label + '.' };
    return { text: 'Biggest expenses ' + per.label + ': ' + top.map((t) => t.name + ' ' + formatMoney(t.amount) + ' (' + formatDay(t.date, { weekday: false }) + ')').join('; ') + '.', link: { tab: 'history', filter: { from: per.from, to: per.to } } };
  }

  if (s.includes('income') || s.includes('earn')) {
    const inc = sum(inRange.filter((t) => t.type === 'income' && !t.debtId));
    return { text: 'Income ' + per.label + ': ' + formatMoney(inc) + '.', link: { tab: 'history', filter: { from: per.from, to: per.to, type: 'income' } } };
  }

  // spending by category / wallet / name
  const cat = findCategory(s, S);
  if (cat) {
    const root = cat.parentId ? cat : cm.get(rootCategoryId(cm, cat.id));
    const list = inRange.filter((t) => isSpending(t) && (t.categoryId === root.id || rootCategoryId(cm, t.categoryId) === root.id));
    return { text: 'You spent ' + formatMoney(sum(list)) + ' on ' + root.name + ' ' + per.label + ' (' + list.length + ' ' + (list.length === 1 ? 'entry' : 'entries') + ').', link: { tab: 'history', filter: { from: per.from, to: per.to, categoryId: root.id } } };
  }
  if (wallet) {
    const list = inRange.filter((t) => isSpending(t) && t.walletId === wallet.id);
    return { text: 'You spent ' + formatMoney(sum(list)) + ' from ' + wallet.name + ' ' + per.label + '.', link: { tab: 'history', filter: { from: per.from, to: per.to, walletId: wallet.id } } };
  }
  const terms = s.split(' ').filter((w) => w && !STOP.has(w) && !MONTHS.some((m) => m === w || m.slice(0, 3) === w));
  if (terms.length) {
    const term = terms.join(' ');
    const list = inRange.filter((t) => isSpending(t) && t.name.toLowerCase().includes(term));
    if (list.length) return { text: term[0].toUpperCase() + term.slice(1) + ' ' + per.label + ': ' + formatMoney(sum(list)) + ' across ' + list.length + ' ' + (list.length === 1 ? 'entry' : 'entries') + '.', link: { tab: 'history', filter: { from: per.from, to: per.to, search: term } } };
  }
  if (s.includes('spend') || s.includes('spent')) {
    return { text: 'You spent ' + formatMoney(sum(inRange.filter(isSpending))) + ' ' + per.label + '.', link: { tab: 'history', filter: { from: per.from, to: per.to } } };
  }
  return null;
}
