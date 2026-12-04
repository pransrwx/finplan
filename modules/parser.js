// Quick Entry parser. Pure function: free text + context -> draft.
// Linear-time token scanning; no backtracking regular expressions. Input capped at 200 chars.
import { parseAmount } from './money.js';
import { addDays, weekday, WEEKDAYS, MONTHS, splitKey, fromParts, daysInMonth, diffDays, isValidDayKey } from './dates.js';
import { cleanText } from './validate.js';

export const PARSER_MAX = 200;

const WEEKDAY_ALIASES = new Map();
WEEKDAYS.forEach((w, i) => {
  WEEKDAY_ALIASES.set(w, i);
  WEEKDAY_ALIASES.set(w.slice(0, 3), i);
});
WEEKDAY_ALIASES.set('tues', 2);
WEEKDAY_ALIASES.set('thur', 4);
WEEKDAY_ALIASES.set('thurs', 4);
WEEKDAY_ALIASES.set('weds', 3);

const MONTH_ALIASES = new Map();
MONTHS.forEach((m, i) => {
  MONTH_ALIASES.set(m, i + 1);
  MONTH_ALIASES.set(m.slice(0, 3), i + 1);
});
MONTH_ALIASES.set('sept', 9);

const RELATIVE_DAYS = new Map([
  ['today', 0],
  ['ngayon', 0],
  ['yesterday', -1],
  ['kahapon', -1],
  ['tomorrow', 1],
  ['bukas', 1],
]);

const FREQ_WORDS = new Map([
  ['monthly', 'monthly'],
  ['weekly', 'weekly'],
  ['yearly', 'yearly'],
  ['annually', 'yearly'],
  ['annual', 'yearly'],
  ['daily', 'daily'],
  ['semimonthly', 'semimonthly'],
]);

const MONTH_UNIT = new Set(['month', 'months', 'mo', 'mos', 'mons']);
const TRANSFER_WORDS = new Set(['transfer', 'xfer', 'move', 'moved', 'transferred']);
const FILLER = new Set(['to', 'from', 'via', 'using', 'with', 'sa', 'at', 'on', 'for', 'in', '>', 'php', '\u20b1']);

export function normalizeKey(s) {
  return cleanText(String(s || ''))
    .toLowerCase()
    .slice(0, 80);
}

function tokenize(text) {
  const src = cleanText(String(text || '')).slice(0, PARSER_MAX);
  const tokens = [];
  let cur = '';
  const push = () => {
    if (cur) {
      // strip simple trailing punctuation (but keep amount commas inside)
      let t = cur;
      while (t.length > 1 && (t.endsWith(',') || t.endsWith(';') || t.endsWith('!') || t.endsWith('?'))) t = t.slice(0, -1);
      tokens.push({ raw: t, low: t.toLowerCase(), used: false });
    }
    cur = '';
  };
  for (const ch of src) {
    if (ch === ' ') push();
    else if (ch === '>') {
      push();
      tokens.push({ raw: '>', low: '>', used: false });
    } else cur += ch;
  }
  push();
  return tokens;
}

function isSmallInt(s, max) {
  if (!s || s.length > 2) return 0;
  for (const c of s) if (c < '0' || c > '9') return 0;
  const n = Number(s);
  return n >= 1 && n <= max ? n : 0;
}

function resolveMonthDay(today, m, d) {
  const [y] = splitKey(today);
  if (d > daysInMonth(y, m)) return null;
  let k = fromParts(y, m, d);
  if (diffDays(today, k) > 60) {
    const py = y - 1;
    if (d > daysInMonth(py, m)) return null;
    k = fromParts(py, m, d);
  }
  return isValidDayKey(k) ? k : null;
}

function findDate(tokens, today) {
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.used) continue;
    if (RELATIVE_DAYS.has(t.low)) {
      t.used = true;
      return addDays(today, RELATIVE_DAYS.get(t.low));
    }
    if (WEEKDAY_ALIASES.has(t.low)) {
      const target = WEEKDAY_ALIASES.get(t.low);
      t.used = true;
      const back = (weekday(today) - target + 7) % 7;
      if (i > 0 && tokens[i - 1].low === 'last') {
        tokens[i - 1].used = true;
        return addDays(today, -(back === 0 ? 7 : back));
      }
      return addDays(today, -back);
    }
    if (MONTH_ALIASES.has(t.low)) {
      const m = MONTH_ALIASES.get(t.low);
      const next = tokens[i + 1];
      const prev = tokens[i - 1];
      const dn = next && !next.used ? isSmallInt(next.low, 31) : 0;
      const dp = prev && !prev.used ? isSmallInt(prev.low, 31) : 0;
      const d = dn || dp;
      if (d) {
        const k = resolveMonthDay(today, m, d);
        if (k) {
          t.used = true;
          (dn ? next : prev).used = true;
          return k;
        }
      }
    }
    if (t.low.length === 10 && isValidDayKey(t.low)) {
      t.used = true;
      return t.low;
    }
  }
  return null;
}

function findFrequency(tokens) {
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.used) continue;
    if (FREQ_WORDS.has(t.low)) {
      t.used = true;
      return FREQ_WORDS.get(t.low);
    }
    if (t.low === 'every' && tokens[i + 1] && MONTH_UNIT.has(tokens[i + 1].low)) {
      t.used = true;
      tokens[i + 1].used = true;
      return 'monthly';
    }
  }
  return null;
}

function findInstallmentCount(tokens) {
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.used) continue;
    const n = isSmallInt(t.low, 99);
    if (n && tokens[i + 1] && !tokens[i + 1].used && MONTH_UNIT.has(tokens[i + 1].low)) {
      t.used = true;
      tokens[i + 1].used = true;
      return n;
    }
    // "6mos" / "6months"
    let j = 0;
    while (j < t.low.length && j < 3 && t.low[j] >= '0' && t.low[j] <= '9') j++;
    if (j > 0 && j < t.low.length && MONTH_UNIT.has(t.low.slice(j))) {
      const c = Number(t.low.slice(0, j));
      if (c >= 1 && c <= 99) {
        t.used = true;
        return c;
      }
    }
  }
  return 0;
}

function findAmount(tokens) {
  for (let i = tokens.length - 1; i >= 0; i--) {
    const t = tokens[i];
    if (t.used) continue;
    const a = parseAmount(t.low);
    if (a !== null) {
      t.used = true;
      // a separate peso sign token right before
      if (i > 0 && (tokens[i - 1].low === '\u20b1' || tokens[i - 1].low === 'php')) tokens[i - 1].used = true;
      return a;
    }
  }
  return null;
}

// Phrase matching: phrases = [{words: [...], target}]; returns matches in token order (longest first at each position).
function matchPhrases(tokens, phrases, { markUsed = true, skipUsed = true } = {}) {
  const out = [];
  for (let i = 0; i < tokens.length; i++) {
    if (skipUsed && tokens[i].used) continue;
    let best = null;
    for (const p of phrases) {
      const w = p.words;
      if (w.length === 0 || w[0] !== tokens[i].low || i + w.length > tokens.length) continue;
      let ok = true;
      for (let j = 1; j < w.length; j++) {
        if (tokens[i + j].low !== w[j] || (skipUsed && tokens[i + j].used)) {
          ok = false;
          break;
        }
      }
      if (ok && (!best || w.length > best.words.length)) best = p;
    }
    if (best) {
      out.push({ index: i, len: best.words.length, target: best.target });
      if (markUsed) for (let j = 0; j < best.words.length; j++) tokens[i + j].used = true;
      i += best.words.length - 1;
    }
  }
  return out;
}

const words = (s) => normalizeKey(s).split(' ').filter(Boolean);

function walletPhrases(wallets) {
  const ps = [];
  for (const w of wallets) {
    if (w.deleted || w.archived) continue;
    ps.push({ words: words(w.name), target: w });
    for (const a of w.aliases || []) ps.push({ words: words(a), target: w });
  }
  return ps;
}

function capitalize(s) {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

function remainingName(tokens) {
  return tokens
    .filter((t) => !t.used && !FILLER.has(t.low))
    .map((t) => t.raw)
    .join(' ');
}

function categoryFor(nameKey, tokens, ctx) {
  const cats = (ctx.categories || []).filter((c) => !c.deleted);
  const cmap = new Map(cats.map((c) => [c.id, c]));
  if (nameKey && ctx.learned && ctx.learned.has(nameKey)) {
    const l = ctx.learned.get(nameKey);
    if (l.categoryId && cmap.has(l.categoryId)) return { categoryId: l.categoryId, source: 'learned' };
  }
  const phrases = [];
  for (const c of cats) for (const k of c.keywords || []) phrases.push({ words: words(k), target: c });
  // also match by category name
  for (const c of cats) phrases.push({ words: words(c.name), target: c });
  // Every phrase that occurs anywhere; best = longest phrase, then subcategory over root, then earliest.
  let best = null;
  for (const p of phrases) {
    const w = p.words;
    if (!w.length) continue;
    for (let i = 0; i + w.length <= tokens.length; i++) {
      let ok = true;
      for (let j = 0; j < w.length; j++) {
        if (tokens[i + j].low !== w[j]) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      const cand = { cat: p.target, len: w.length, sub: p.target.parentId ? 1 : 0, pos: i };
      if (!best || cand.len > best.len || (cand.len === best.len && (cand.sub > best.sub || (cand.sub === best.sub && cand.pos < best.pos)))) best = cand;
      break;
    }
  }
  if (best) return { categoryId: best.cat.id, source: 'keyword' };
  const other = cats.find((c) => c.type === 'expense' && !c.parentId && normalizeKey(c.name) === 'other');
  return { categoryId: other ? other.id : null, source: 'default' };
}

function pickWallet(explicit, nameKey, ctx) {
  if (explicit) return { walletId: explicit.id, source: 'explicit' };
  const live = (ctx.wallets || []).filter((w) => !w.deleted && !w.archived);
  const ids = new Set(live.map((w) => w.id));
  if (nameKey && ctx.learned && ctx.learned.has(nameKey)) {
    const l = ctx.learned.get(nameKey);
    if (l.walletId && ids.has(l.walletId)) return { walletId: l.walletId, source: 'learned' };
  }
  if (ctx.lastWalletId && ids.has(ctx.lastWalletId)) return { walletId: ctx.lastWalletId, source: 'last' };
  const cash = live.find((w) => w.kind === 'cash') || live[0];
  return { walletId: cash ? cash.id : null, source: 'default' };
}

function findPersonDebt(person, ctx, direction) {
  const key = normalizeKey(person);
  return (ctx.debts || []).find((d) => !d.deleted && !d.settled && normalizeKey(d.person) === key && (!direction || d.direction === direction)) || null;
}

export function parseEntry(text, ctx) {
  const today = ctx.today;
  const draft = {
    kind: 'expense',
    type: 'expense',
    amount: null,
    name: '',
    nameKey: '',
    walletId: null,
    toWalletId: null,
    categoryId: null,
    date: today,
    offer: null,
    frequency: null,
    count: 0,
    monthlyAmount: null,
    person: null,
    direction: null,
    debtId: null,
    goalId: null,
    needsWallet: false,
    source: { category: null, wallet: null },
    ok: false,
    error: null,
  };
  const tokens = tokenize(text);
  if (!tokens.length) {
    draft.error = 'empty';
    return draft;
  }

  const date = findDate(tokens, today);
  if (date) draft.date = date;
  const freq = findFrequency(tokens);
  const count = findInstallmentCount(tokens);
  draft.amount = findAmount(tokens);

  const low = tokens.map((t) => t.low);

  // ----- debts -----
  const owesIdx = low.indexOf('owes');
  const oweIdx = low.indexOf('owe');
  if (owesIdx > 0 && low[owesIdx + 1] === 'me') {
    tokens[owesIdx].used = tokens[owesIdx + 1].used = true;
    const person = tokens.slice(0, owesIdx).filter((t) => !t.used).map((t) => t.raw).join(' ');
    if (person) {
      draft.kind = 'debt_new';
      draft.type = null;
      draft.direction = 'owes_me';
      draft.person = capitalize(person);
      draft.name = draft.person + ' owes me';
      return finish(draft);
    }
  }
  if (oweIdx >= 0 && (low[oweIdx - 1] === 'i' || oweIdx === 0)) {
    tokens[oweIdx].used = true;
    if (oweIdx > 0) tokens[oweIdx - 1].used = true;
    const person = tokens.slice(oweIdx + 1).filter((t) => !t.used && !FILLER.has(t.low)).map((t) => t.raw).join(' ');
    if (person) {
      draft.kind = 'debt_new';
      draft.type = null;
      draft.direction = 'i_owe';
      draft.person = capitalize(person);
      draft.name = 'I owe ' + draft.person;
      return finish(draft);
    }
  }
  if (low[0] === 'paid' || low[0] === 'bayad') {
    const rest = tokens.slice(1).filter((t) => !t.used && !FILLER.has(t.low));
    const person = rest.map((t) => t.raw).join(' ');
    const debt = person ? findPersonDebt(person, ctx, 'i_owe') : null;
    if (debt || (person && rest.length <= 2 && !matchPhrases(tokens.slice(1), walletPhrases(ctx.wallets || []), { markUsed: false }).length && !looksLikeCategory(rest, ctx))) {
      tokens[0].used = true;
      for (const t of rest) t.used = true;
      draft.kind = 'debt_payment';
      draft.type = 'expense';
      draft.direction = 'i_owe';
      draft.person = capitalize(person);
      draft.debtId = debt ? debt.id : null;
      draft.name = 'Paid ' + draft.person;
      const w = matchPhrases(tokens, walletPhrases(ctx.wallets || []));
      Object.assign(draft, walletFields(pickWallet(w[0] && w[0].target, null, ctx)));
      return finish(draft);
    }
  }
  const paidIdx = low.indexOf('paid');
  if (paidIdx > 0 && low[paidIdx + 1] === 'me') {
    const person = tokens.slice(0, paidIdx).filter((t) => !t.used).map((t) => t.raw).join(' ');
    if (person) {
      tokens[paidIdx].used = tokens[paidIdx + 1].used = true;
      for (let i = 0; i < paidIdx; i++) tokens[i].used = true;
      const debt = findPersonDebt(person, ctx, 'owes_me');
      draft.kind = 'debt_payment';
      draft.type = 'income';
      draft.direction = 'owes_me';
      draft.person = capitalize(person);
      draft.debtId = debt ? debt.id : null;
      draft.name = draft.person + ' paid me';
      const w = matchPhrases(tokens, walletPhrases(ctx.wallets || []));
      Object.assign(draft, walletFields(pickWallet(w[0] && w[0].target, null, ctx)));
      return finish(draft);
    }
  }

  // ----- transfers -----
  const hasTransferWord = tokens.some((t) => !t.used && TRANSFER_WORDS.has(t.low));
  const arrowIdx = low.indexOf('>');
  const walletMatches = matchPhrases(tokens, walletPhrases(ctx.wallets || []), { markUsed: false });
  if ((hasTransferWord || arrowIdx >= 0) && walletMatches.length >= 1) {
    for (const t of tokens) if (TRANSFER_WORDS.has(t.low) || t.low === '>') t.used = true;
    const all = matchPhrases(tokens, walletPhrases(ctx.wallets || []));
    let from = null;
    let to = null;
    const toIdx = low.indexOf('to');
    const sep = arrowIdx >= 0 ? arrowIdx : toIdx;
    for (const m of all) {
      if (sep >= 0 && m.index > sep) {
        if (!to) to = m.target;
      } else if (!from) from = m.target;
      else if (!to) to = m.target;
    }
    if (from && to && from.id === to.id) to = null;
    draft.kind = 'transfer';
    draft.type = 'transfer';
    draft.walletId = from ? from.id : null;
    draft.toWalletId = to ? to.id : null;
    draft.source.wallet = 'explicit';
    draft.name = 'Transfer';
    return finish(draft);
  }

  // ----- goals -----
  const goalPhrases = (ctx.goals || []).filter((g) => !g.deleted).map((g) => ({ words: words(g.name), target: g }));
  const gm = matchPhrases(tokens, goalPhrases);
  if (gm.length) {
    const goal = gm[0].target;
    const wm = matchPhrases(tokens, walletPhrases(ctx.wallets || []));
    draft.kind = 'goal';
    draft.type = 'transfer';
    draft.goalId = goal.id;
    draft.name = goal.name;
    draft.walletId = wm[0] ? wm[0].target.id : null;
    draft.toWalletId = goal.walletId || null;
    draft.needsWallet = !draft.walletId;
    draft.source.wallet = wm[0] ? 'explicit' : null;
    return finish(draft);
  }

  // ----- expense / income -----
  const wm = matchPhrases(tokens, walletPhrases(ctx.wallets || []));
  const name = remainingName(tokens);
  draft.name = capitalize(name);
  draft.nameKey = normalizeKey(name);
  const cat = categoryFor(draft.nameKey, tokens.filter((t) => !t.used), ctx);
  draft.categoryId = cat.categoryId;
  draft.source.category = cat.source;
  const c = (ctx.categories || []).find((x) => x.id === cat.categoryId);
  if (c && c.type === 'income') {
    draft.kind = 'income';
    draft.type = 'income';
  }
  if (!draft.name && c) draft.name = c.name;
  Object.assign(draft, walletFields(pickWallet(wm[0] && wm[0].target, draft.nameKey, ctx)));
  if (freq) {
    draft.offer = 'recurring';
    draft.frequency = freq;
  }
  if (count >= 2 && draft.type === 'expense') {
    draft.kind = 'installment';
    draft.offer = 'installment';
    draft.count = count;
    if (draft.amount) draft.monthlyAmount = Math.round(draft.amount / count);
  }
  return finish(draft);
}

function looksLikeCategory(tokens, ctx) {
  const phrases = [];
  for (const c of ctx.categories || []) for (const k of c.keywords || []) phrases.push({ words: words(k), target: c });
  return matchPhrases(tokens.map((t) => ({ ...t, used: false })), phrases, { markUsed: false }).length > 0;
}

function walletFields(p) {
  return { walletId: p.walletId, _ws: p.source };
}

function finish(d) {
  if (d._ws !== undefined) {
    d.source.wallet = d._ws;
    delete d._ws;
  }
  if (d.name) d.name = d.name.slice(0, 80);
  if (d.amount === null) d.error = 'Add an amount, like food 120';
  else if (d.kind === 'transfer' && (!d.walletId || !d.toWalletId)) d.error = 'Pick both wallets for the transfer';
  else d.ok = true;
  return d;
}
