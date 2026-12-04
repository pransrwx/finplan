// Input validation shared by forms, the parser and imports.
import { isValidAmount, isValidSigned, MAX_CENTAVOS, isDecimalString } from './money.js';
import { isValidDayKey, isValidTime } from './dates.js';
import { hasIcon } from './icons.js';

export const LIMITS = Object.freeze({ name: 80, note: 500, person: 60, ocr: 4000, label: 40, keyword: 30 });

export const ENUMS = Object.freeze({
  walletKind: ['bank', 'ewallet', 'cash', 'credit', 'investment'],
  txType: ['expense', 'income', 'transfer', 'adjustment'],
  catType: ['expense', 'income'],
  frequency: ['daily', 'weekly', 'semimonthly', 'monthly', 'yearly'],
  debtDirection: ['i_owe', 'owes_me'],
  market: ['US', 'PH', 'CRYPTO'],
  backupKind: ['auto-daily', 'auto-count', 'pre-import', 'pre-restore', 'pre-migration', 'pre-delete', 'manual'],
  mime: ['image/jpeg', 'image/png', 'image/webp'],
  currency: ['PHP'],
  adjDirection: ['in', 'out'],
});

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export function isUUID(v) {
  return typeof v === 'string' && v.length === 36 && UUID_RE.test(v);
}

export function isColor(v) {
  if (typeof v !== 'string' || v.length !== 7 || v[0] !== '#') return false;
  for (let i = 1; i < 7; i++) {
    const c = v[i].toLowerCase();
    if (!((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f'))) return false;
  }
  return true;
}

export function isSymbol(v) {
  if (typeof v !== 'string' || v.length < 1 || v.length > 15) return false;
  for (const ch of v) {
    if (!((ch >= 'A' && ch <= 'Z') || (ch >= '0' && ch <= '9') || ch === '.' || ch === '-')) return false;
  }
  return true;
}

export function isPriceId(v) {
  if (typeof v !== 'string' || v.length < 1 || v.length > 60) return false;
  for (const ch of v) if (!((ch >= 'a' && ch <= 'z') || (ch >= '0' && ch <= '9') || ch === '-')) return false;
  return true;
}

// Strip control chars (except newline when allowed) and bidi overrides, trim, collapse whitespace.
export function cleanText(v, { newline = false } = {}) {
  if (typeof v !== 'string') return '';
  let out = '';
  let lastSpace = false;
  for (const ch of v) {
    const cp = ch.codePointAt(0);
    if (ch === '\n' && newline) {
      // trim trailing spaces before newline, avoid >2 consecutive newlines
      out = out.replace(/ +$/, '');
      if (!out.endsWith('\n\n')) out += '\n';
      lastSpace = true;
      continue;
    }
    if (cp <= 0x1f || cp === 0x7f) {
      if (ch === '\t' || ch === '\n' || ch === '\r') {
        if (!lastSpace) out += ' ';
        lastSpace = true;
      }
      continue;
    }
    if ((cp >= 0x202a && cp <= 0x202e) || (cp >= 0x2066 && cp <= 0x2069) || cp === 0x200e || cp === 0x200f) continue;
    if (ch === ' ' || cp === 0xa0 || cp === 0x3000) {
      if (!lastSpace) out += ' ';
      lastSpace = true;
      continue;
    }
    out += ch;
    lastSpace = false;
  }
  return out.trim();
}

export function clip(s, max) {
  const arr = Array.from(s);
  return arr.length > max ? arr.slice(0, max).join('') : s;
}

export class ValidationError extends Error {
  constructor(msg) {
    super(msg);
    this.name = 'ValidationError';
  }
}
const fail = (m) => {
  throw new ValidationError(m);
};

// ---------- field types ----------
const T = {
  uuid: (v, f) => (isUUID(v) ? v : fail(f + ': invalid id')),
  uuidNull: (v, f) => (v === null || v === undefined || v === '' ? null : isUUID(v) ? v : fail(f + ': invalid id')),
  ts: (v, f) => (Number.isSafeInteger(v) && v >= 0 && v <= 4102444800000 ? v : fail(f + ': invalid timestamp')),
  tsNull: (v, f) => (v === null || v === undefined ? null : T.ts(v, f)),
  bool: (v, f) => (v === undefined ? false : typeof v === 'boolean' ? v : fail(f + ': must be true/false')),
  amount: (v, f) => (isValidAmount(v) ? v : fail(f + ': amount out of range')),
  amountNull: (v, f) => (v === null || v === undefined ? null : T.amount(v, f)),
  amount0: (v, f) => (v === undefined || v === null ? 0 : Number.isSafeInteger(v) && v >= 0 && v <= MAX_CENTAVOS ? v : fail(f + ': amount out of range')),
  signed: (v, f) => (v === undefined ? 0 : isValidSigned(v) ? v : fail(f + ': amount out of range')),
  day: (v, f) => (isValidDayKey(v) ? v : fail(f + ': invalid date')),
  dayNull: (v, f) => (v === null || v === undefined || v === '' ? null : T.day(v, f)),
  timeNull: (v, f) => (v === null || v === undefined || v === '' ? null : isValidTime(v) ? v : fail(f + ': invalid time')),
  color: (v, f) => (isColor(v) ? v.toUpperCase() : fail(f + ': invalid color')),
  icon: (v, f) => (hasIcon(v) ? v : fail(f + ': unknown icon')),
  symbol: (v, f) => (typeof v === 'string' && isSymbol(v.toUpperCase()) ? v.toUpperCase() : fail(f + ': invalid symbol')),
  priceIdNull: (v, f) => (v === null || v === undefined || v === '' ? null : isPriceId(v) ? v : fail(f + ': invalid price id')),
  decimal: (v, f) => (isDecimalString(v) ? v : fail(f + ': invalid number')),
  decimalNull: (v, f) => (v === null || v === undefined || v === '' ? null : T.decimal(v, f)),
};

function str(max, { req = false, newline = false } = {}) {
  return (v, f) => {
    if (v === undefined || v === null) v = '';
    if (typeof v !== 'string') fail(f + ': must be text');
    if (v.length > max * 4 + 64) fail(f + ': too long');
    const c = cleanText(v, { newline });
    if (Array.from(c).length > max) fail(f + ': too long (max ' + max + ')');
    if (req && c.length === 0) fail(f + ': required');
    return c;
  };
}
function int(min, max, { nullable = false, def } = {}) {
  return (v, f) => {
    if ((v === null || v === undefined) && nullable) return null;
    if (v === undefined && def !== undefined) return def;
    return Number.isSafeInteger(v) && v >= min && v <= max ? v : fail(f + ': out of range');
  };
}
function oneOf(list, { def } = {}) {
  return (v, f) => {
    if ((v === undefined || v === null) && def !== undefined) return def;
    return list.includes(v) ? v : fail(f + ': not allowed');
  };
}
function strArr(maxItems, maxLen) {
  return (v, f) => {
    if (v === undefined || v === null) return [];
    if (!Array.isArray(v) || v.length > maxItems) fail(f + ': invalid list');
    const out = [];
    for (const x of v) {
      if (typeof x !== 'string') fail(f + ': invalid list item');
      const c = cleanText(x).toLowerCase();
      if (Array.from(c).length > maxLen) fail(f + ': item too long');
      if (c && !out.includes(c)) out.push(c);
    }
    return out;
  };
}
function intArr(maxItems, min, max) {
  return (v, f) => {
    if (v === undefined || v === null) return [];
    if (!Array.isArray(v) || v.length > maxItems) fail(f + ': invalid list');
    for (const x of v) if (!Number.isSafeInteger(x) || x < min || x > max) fail(f + ': invalid list item');
    return Array.from(new Set(v)).sort((a, b) => a - b);
  };
}
function uuidArr(maxItems) {
  return (v, f) => {
    if (v === undefined || v === null) return [];
    if (!Array.isArray(v) || v.length > maxItems) fail(f + ': invalid list');
    for (const x of v) if (!isUUID(x)) fail(f + ': invalid id in list');
    return Array.from(new Set(v));
  };
}
const ADJ_KINDS = ['absent', 'regular_holiday', 'special_holiday', 'other_add', 'other_deduct'];
function adjustmentsField(v, f) {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > 24) fail(f + ': invalid list');
  const out = [];
  const seen = new Set();
  for (const [i, a] of v.entries()) {
    const g = f + '[' + i + ']';
    if (!a || typeof a !== 'object' || Array.isArray(a)) fail(g + ': invalid');
    const date = T.day(a.date, g + '.date');
    if (seen.has(date)) fail(g + ': duplicate date');
    seen.add(date);
    const amount = T.amount0(a.amount, g + '.amount');
    const note = str(160)(a.note, g + '.note');
    const lines = [];
    if (a.lines !== undefined && a.lines !== null) {
      if (!Array.isArray(a.lines) || a.lines.length > 6) fail(g + '.lines: invalid list');
      for (const l of a.lines) {
        if (!l || typeof l !== 'object' || Array.isArray(l)) fail(g + '.lines: invalid item');
        lines.push({ kind: oneOf(ADJ_KINDS)(l.kind, g + '.kind'), halfDays: int(0, 124, { def: 0 })(l.halfDays, g + '.halfDays'), amount: T.amount0(l.amount, g + '.lineAmount') });
      }
    }
    out.push({ date, amount, note, lines });
  }
  return out.sort((x, y) => (x.date < y.date ? -1 : 1));
}
function ocrField(v, f) {
  if (v === undefined || v === null) return null;
  if (typeof v !== 'object' || Array.isArray(v)) fail(f + ': invalid');
  const text = str(LIMITS.ocr, { newline: true })(v.text, f + '.text');
  const confidence = typeof v.confidence === 'number' && Number.isFinite(v.confidence) && v.confidence >= 0 && v.confidence <= 100 ? Math.round(v.confidence) : fail(f + '.confidence: invalid');
  return { text, confidence };
}
function bytesField(v, f) {
  if (v === undefined || v === null) return null;
  if (v instanceof ArrayBuffer) {
    if (v.byteLength > 1.5 * 1024 * 1024) fail(f + ': image too large');
    return v;
  }
  fail(f + ': invalid image data');
}

const COMMON = { id: T.uuid, profileId: T.uuid, createdAt: T.ts, updatedAt: T.ts, deleted: T.bool };

export const SCHEMAS = {
  profiles: { id: T.uuid, createdAt: T.ts, updatedAt: T.ts, deleted: T.bool, name: str(40, { req: true }), currency: oneOf(ENUMS.currency, { def: 'PHP' }) },
  wallets: {
    ...COMMON,
    name: str(40, { req: true }),
    kind: oneOf(ENUMS.walletKind),
    template: str(40),
    startingBalance: T.signed,
    startingDate: T.day,
    creditLimit: T.amountNull,
    statementDay: int(1, 31, { nullable: true }),
    dueDay: int(1, 31, { nullable: true }),
    aliases: strArr(10, LIMITS.keyword),
    color: T.color,
    iconKey: T.icon,
    order: int(0, 100000, { def: 0 }),
    archived: T.bool,
  },
  categories: {
    ...COMMON,
    name: str(40, { req: true }),
    parentId: T.uuidNull,
    keywords: strArr(60, LIMITS.keyword),
    iconKey: T.icon,
    color: T.color,
    monthlyBudget: T.amount0,
    dailyCap: T.amount0,
    rollover: T.bool,
    type: oneOf(ENUMS.catType),
    order: int(0, 100000, { def: 0 }),
  },
  transactions: {
    ...COMMON,
    type: oneOf(ENUMS.txType),
    amount: T.amount,
    date: T.day,
    time: T.timeNull,
    name: str(LIMITS.name, { req: true }),
    walletId: T.uuidNull,
    toWalletId: T.uuidNull,
    categoryId: T.uuidNull,
    note: str(LIMITS.note, { newline: true }),
    attachmentIds: uuidArr(10),
    recurringId: T.uuidNull,
    installmentId: T.uuidNull,
    goalId: T.uuidNull,
    debtId: T.uuidNull,
    direction: oneOf(ENUMS.adjDirection, { def: 'in' }),
    ocr: ocrField,
  },
  recurring: {
    ...COMMON,
    name: str(LIMITS.name, { req: true }),
    amount: T.amount,
    type: oneOf(['expense', 'income', 'transfer']),
    walletId: T.uuidNull,
    toWalletId: T.uuidNull,
    categoryId: T.uuidNull,
    frequency: oneOf(ENUMS.frequency),
    days: intArr(7, 0, 31),
    startDate: T.day,
    endDate: T.dayNull,
    autoPost: T.bool,
    reminderDaysBefore: int(0, 30, { def: 0 }),
    lastPostedDate: T.dayNull,
    dailyRate: T.amountNull,
    adjustments: adjustmentsField,
  },
  installments: {
    ...COMMON,
    name: str(LIMITS.name, { req: true }),
    totalAmount: T.amount,
    monthlyAmount: T.amount,
    count: int(1, 360),
    paidCount: int(0, 360, { def: 0 }),
    startDate: T.day,
    dueDay: int(1, 31),
    walletId: T.uuidNull,
    categoryId: T.uuidNull,
  },
  goals: { ...COMMON, name: str(LIMITS.name, { req: true }), target: T.amount, targetDate: T.dayNull, walletId: T.uuidNull, order: int(0, 100000, { def: 0 }) },
  debts: {
    ...COMMON,
    person: str(LIMITS.person, { req: true }),
    direction: oneOf(ENUMS.debtDirection),
    amount: T.amount,
    dueDate: T.dayNull,
    note: str(LIMITS.note, { newline: true }),
    settled: T.bool,
  },
  holdings: {
    ...COMMON,
    walletId: T.uuid,
    symbol: T.symbol,
    market: oneOf(ENUMS.market),
    priceId: T.priceIdNull,
    quantity: T.decimal,
    avgCost: T.decimal,
    manualPrice: T.decimalNull,
    lastPrice: T.decimalNull,
    lastPriceAt: T.tsNull,
  },
  notes: { ...COMMON, date: T.day, text: str(LIMITS.note, { req: true, newline: true }) },
  attachments: { ...COMMON, transactionId: T.uuid, mime: oneOf(ENUMS.mime), bytes: bytesField, thumbBytes: bytesField },
  netWorthHistory: { ...COMMON, date: T.day, total: T.signed },
  learned: { ...COMMON, nameKey: str(LIMITS.name, { req: true }), categoryId: T.uuidNull, walletId: T.uuidNull },
};

export const DATA_STORES = Object.keys(SCHEMAS);

const FK = {
  wallets: {},
  categories: { parentId: 'categories' },
  transactions: { walletId: 'wallets', toWalletId: 'wallets', categoryId: 'categories', recurringId: 'recurring', installmentId: 'installments', goalId: 'goals', debtId: 'debts' },
  recurring: { walletId: 'wallets', toWalletId: 'wallets', categoryId: 'categories' },
  installments: { walletId: 'wallets', categoryId: 'categories' },
  goals: { walletId: 'wallets' },
  holdings: { walletId: 'wallets' },
  learned: { walletId: 'wallets', categoryId: 'categories' },
  attachments: { transactionId: 'transactions' },
};

// Validate and normalize a record for a store. Unknown keys are dropped.
// fk (optional): { ids: {storeName: Set}, defaultProfileId, otherExpenseId, otherIncomeId }
export function validateRecord(store, raw, fk = null) {
  const schema = SCHEMAS[store];
  if (!schema) return { ok: false, error: 'unknown store' };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'record must be an object' };
  const out = {};
  try {
    for (const key of Object.keys(schema)) {
      out[key] = schema[key](Object.prototype.hasOwnProperty.call(raw, key) ? raw[key] : undefined, key);
    }
    // cross-field rules
    if (store === 'transactions') {
      if (out.type === 'transfer' && out.walletId && out.toWalletId === out.walletId) fail('transfer: same wallet');
      if (out.type !== 'transfer') out.toWalletId = null;
      if (out.type !== 'adjustment') out.direction = 'in';
    }
    if (store === 'wallets' && out.kind !== 'credit') {
      out.creditLimit = null;
      out.statementDay = null;
      out.dueDay = null;
    }
    if (store === 'installments' && out.paidCount > out.count) fail('paidCount exceeds count');
    if (store === 'recurring' && out.endDate && out.endDate < out.startDate) fail('endDate before startDate');
    if (store === 'categories' && out.parentId === out.id) out.parentId = null;
  } catch (e) {
    if (e instanceof ValidationError) return { ok: false, error: e.message };
    return { ok: false, error: 'invalid record' };
  }
  if (fk) applyForeignKeys(store, out, fk);
  return { ok: true, value: out };
}

function applyForeignKeys(store, rec, fk) {
  if (store !== 'profiles' && fk.ids && fk.ids.profiles && !fk.ids.profiles.has(rec.profileId)) {
    rec.profileId = fk.defaultProfileId;
  }
  const map = FK[store];
  if (!map || !fk.ids) return;
  for (const field of Object.keys(map)) {
    const target = map[field];
    const v = rec[field];
    if (v && fk.ids[target] && !fk.ids[target].has(v)) {
      if (field === 'categoryId') {
        const income = rec.type === 'income';
        rec[field] = (income ? fk.otherIncomeId : fk.otherExpenseId) || null;
      } else rec[field] = null;
    }
  }
}

// Validate a form-entered amount string; returns centavos or throws.
export function requireAmount(c) {
  if (!isValidAmount(c)) throw new ValidationError('Enter an amount from \u20b10.01 to \u20b1100,000,000');
  return c;
}
