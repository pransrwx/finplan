// Full export / import (JSON and encrypted), CSV export and CSV import mapping.
// Every imported file is untrusted: parse safely, validate each record, verify checksum.
import { DATA_STORES, validateRecord, isUUID, cleanText } from './validate.js';
import { sha256Hex, b64encode, b64decode, toBytes } from './crypto.js';
import { SCHEMA_VERSION, FORMAT_VERSION, APP_VERSION } from './version.js';
import { toCSV, parseCSV } from './csv.js';
import { parseAmount } from './money.js';
import { isValidDayKey, MONTHS, fromParts } from './dates.js';
import { byId, rootCategoryId } from './finance.js';
import { uuid } from './crypto.js';

export { SCHEMA_VERSION };
export const MAX_IMPORT_BYTES = 50 * 1024 * 1024;
export const MAX_ROWS = 200000;
const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

// Store order matters for foreign keys.
const ORDER = ['profiles', 'wallets', 'categories', 'goals', 'debts', 'recurring', 'installments', 'transactions', 'holdings', 'notes', 'attachments', 'netWorthHistory', 'learned'];

// ---------- prefs carried in a backup ----------
const PREF_VALIDATORS = {
  paydays: (v) => Array.isArray(v) && v.length <= 2 && v.every((d) => Number.isSafeInteger(d) && d >= 1 && d <= 31),
  theme: (v) => ['system', 'light', 'dark'].includes(v),
  includeOwesMe: (v) => typeof v === 'boolean',
  cryptoPrices: (v) => typeof v === 'boolean',
  activeProfileId: (v) => isUUID(v),
  takeHome: (v) => Number.isSafeInteger(v) && v >= 0 && v <= 10000000000,
};
export const PREF_KEYS = Object.keys(PREF_VALIDATORS);

export function safeReviver(key, value) {
  if (BAD_KEYS.has(key)) return undefined;
  return value;
}

export function safeJSONParse(text) {
  try {
    const v = JSON.parse(text, safeReviver);
    return { ok: true, value: v };
  } catch {
    return { ok: false, error: 'This file is not valid JSON' };
  }
}

function isPlainObject(o) {
  return o !== null && typeof o === 'object' && !Array.isArray(o);
}

export function computeCounts(data) {
  const c = {};
  for (const s of DATA_STORES) c[s] = Array.isArray(data[s]) ? data[s].length : 0;
  return c;
}

export function computeTotals(data) {
  const t = { income: 0, expense: 0, transfer: 0, adjustment: 0 };
  for (const x of data.transactions || []) if (x && Number.isSafeInteger(x.amount) && t[x.type] !== undefined) t[x.type] += x.amount;
  return t;
}

function dateRange(data) {
  let min = null;
  let max = null;
  for (const x of data.transactions || []) {
    if (!min || x.date < min) min = x.date;
    if (!max || x.date > max) max = x.date;
  }
  return { min, max };
}

// ---------- export ----------
function attachmentToJSON(a) {
  return { ...a, bytes: a.bytes ? b64encode(a.bytes) : null, thumbBytes: a.thumbBytes ? b64encode(a.thumbBytes) : null };
}

export async function exportAll(db, { includeAttachments = true, appVersion = APP_VERSION } = {}) {
  const dump = await db.dumpStores([...DATA_STORES, 'settings']);
  const data = {};
  for (const s of DATA_STORES) data[s] = dump[s] || [];
  data.attachments = includeAttachments ? data.attachments.map(attachmentToJSON) : [];
  data.settings = (dump.settings || []).filter((x) => PREF_KEYS.includes(x.key) && PREF_VALIDATORS[x.key](x.value));
  return finalizeExport(data, { appVersion });
}

export async function finalizeExport(data, { appVersion = APP_VERSION } = {}) {
  const payload = JSON.stringify(data);
  return {
    format: 'finplan-backup',
    formatVersion: FORMAT_VERSION,
    schemaVersion: SCHEMA_VERSION,
    appVersion,
    exportedAt: new Date().toISOString(),
    counts: computeCounts(data),
    totals: computeTotals(data),
    sha256: await sha256Hex(payload),
    data,
  };
}

// Synchronous builder (no checksum) used by tests that only exercise validation.
export function buildExportObject(data, { appVersion = APP_VERSION } = {}) {
  const d = { ...data };
  for (const s of DATA_STORES) if (!d[s]) d[s] = [];
  return { format: 'finplan-backup', formatVersion: FORMAT_VERSION, schemaVersion: SCHEMA_VERSION, appVersion, exportedAt: '', counts: computeCounts(d), totals: computeTotals(d), sha256: null, data: d };
}

export function serializeExport(obj) {
  // Header fields first, data last; sha256 is computed over JSON.stringify(data).
  return JSON.stringify(obj);
}

// ---------- migrations of older payloads ----------
// Each entry migrates data from version (index+1) to (index+2). Currently schema 1 is the first.
export const PAYLOAD_MIGRATIONS = [];

export function migratePayload(data, fromVersion) {
  let v = fromVersion;
  while (v < SCHEMA_VERSION) {
    const m = PAYLOAD_MIGRATIONS[v - 1];
    if (!m) throw new Error('No migration from schema ' + v);
    data = m(data);
    v++;
  }
  return data;
}

// ---------- validation ----------
export function validatePayload(data, { existingIds = null } = {}) {
  const rejected = [];
  const out = {};
  if (!isPlainObject(data)) return { fatal: 'Backup data is missing', data: null, rejected };
  let rows = 0;
  for (const s of ORDER) {
    const v = data[s];
    if (v === undefined) continue;
    if (!Array.isArray(v)) {
      rejected.push({ store: s, index: -1, reason: s + ' is not a list' });
      continue;
    }
    rows += v.length;
  }
  if (rows > MAX_ROWS) return { fatal: 'Too many rows (max ' + MAX_ROWS.toLocaleString('en-PH') + ')', data: null, rejected };

  // pass 1: per-record validation
  const pass1 = {};
  const ids = {};
  for (const s of ORDER) {
    pass1[s] = [];
    ids[s] = new Set(existingIds && existingIds[s] ? existingIds[s] : []);
    const list = Array.isArray(data[s]) ? data[s] : [];
    const seen = new Set();
    list.forEach((raw, index) => {
      let rec = raw;
      if (s === 'attachments' && isPlainObject(raw)) {
        const bytes = typeof raw.bytes === 'string' ? b64decode(raw.bytes, 1.5 * 1024 * 1024) : null;
        const thumb = typeof raw.thumbBytes === 'string' ? b64decode(raw.thumbBytes, 512 * 1024) : null;
        if (!bytes) {
          rejected.push({ store: s, index, reason: 'attachment: invalid image data' });
          return;
        }
        rec = { ...raw, bytes: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), thumbBytes: thumb ? thumb.buffer.slice(thumb.byteOffset, thumb.byteOffset + thumb.byteLength) : null };
      }
      const r = validateRecord(s, rec);
      if (!r.ok) {
        rejected.push({ store: s, index, reason: r.error });
        return;
      }
      if (seen.has(r.value.id)) {
        rejected.push({ store: s, index, reason: 'duplicate id' });
        return;
      }
      seen.add(r.value.id);
      pass1[s].push(r.value);
      ids[s].add(r.value.id);
    });
  }
  const profiles = pass1.profiles;
  const defaultProfileId = profiles[0] ? profiles[0].id : existingIds && existingIds.defaultProfileId;
  const hasAny = ORDER.some((s) => s !== 'profiles' && pass1[s].length);
  if (!defaultProfileId && hasAny) return { fatal: 'The file has no profile', data: null, rejected };

  // pass 2: foreign keys
  const fk = { ids, defaultProfileId };
  for (const s of ORDER) {
    out[s] = [];
    for (const rec of pass1[s]) {
      const r = validateRecord(s, rec, fk);
      if (!r.ok) {
        rejected.push({ store: s, index: -1, reason: r.error });
        continue;
      }
      if (s === 'attachments' && !r.value.transactionId) {
        rejected.push({ store: s, index: -1, reason: 'attachment without transaction' });
        continue;
      }
      if (s === 'holdings' && !r.value.walletId) {
        rejected.push({ store: s, index: -1, reason: 'holding without wallet' });
        continue;
      }
      out[s].push(r.value);
    }
  }
  // map missing categories on transactions to the profile's Other / Other income
  const cats = [...out.categories, ...((existingIds && existingIds.categoryRecords) || [])];
  const otherFor = (profileId, type) => {
    const name = type === 'income' ? 'other income' : 'other';
    const c = cats.find((x) => x.profileId === profileId && !x.parentId && x.type === (type === 'income' ? 'income' : 'expense') && x.name.toLowerCase() === name);
    return c ? c.id : null;
  };
  for (const t of out.transactions) {
    if (!t.categoryId && (t.type === 'expense' || t.type === 'income')) t.categoryId = otherFor(t.profileId, t.type);
  }
  // prefs
  const prefs = [];
  if (Array.isArray(data.settings)) {
    for (const p of data.settings) {
      if (isPlainObject(p) && PREF_KEYS.includes(p.key) && PREF_VALIDATORS[p.key](p.value)) prefs.push({ key: p.key, value: p.value });
    }
  }
  out.settings = prefs;
  return { fatal: null, data: out, rejected };
}

// Parse + verify a full backup (plain JSON text). Async because of SHA-256.
export async function parseBackupText(text) {
  if (typeof text !== 'string') return { ok: false, error: 'Unreadable file' };
  if (text.length > MAX_IMPORT_BYTES) return { ok: false, error: 'File is larger than 50 MB' };
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const p = safeJSONParse(text);
  if (!p.ok) return { ok: false, error: p.error };
  const o = p.value;
  if (!isPlainObject(o) || o.format !== 'finplan-backup') return { ok: false, error: 'This is not a FinPlan backup file' };
  if (o.formatVersion !== FORMAT_VERSION) return { ok: false, error: 'Unsupported backup format version' };
  if (!Number.isSafeInteger(o.schemaVersion) || o.schemaVersion < 1) return { ok: false, error: 'Missing schema version' };
  if (o.schemaVersion > SCHEMA_VERSION) return { ok: false, error: 'This backup was made by a newer version of FinPlan. Update the app first.' };
  if (!isPlainObject(o.data)) return { ok: false, error: 'Backup data is missing' };
  if (typeof o.sha256 !== 'string' || o.sha256.length !== 64) return { ok: false, error: 'Backup checksum is missing' };
  const actual = await sha256Hex(JSON.stringify(o.data));
  if (actual !== o.sha256) return { ok: false, error: 'Backup checksum does not match. The file is damaged or was edited.' };
  let data = o.data;
  try {
    data = migratePayload(data, o.schemaVersion);
  } catch (e) {
    return { ok: false, error: 'Could not upgrade this backup' };
  }
  const v = validatePayload(data);
  if (v.fatal) return { ok: false, error: v.fatal };
  return {
    ok: true,
    meta: { appVersion: typeof o.appVersion === 'string' ? cleanText(o.appVersion).slice(0, 20) : '', exportedAt: typeof o.exportedAt === 'string' ? cleanText(o.exportedAt).slice(0, 40) : '', schemaVersion: o.schemaVersion },
    validated: { data: v.data, rejected: v.rejected, counts: computeCounts(v.data), totals: computeTotals(v.data), dateRange: dateRange(v.data) },
  };
}

// Detect file kind by content.
export function detectKind(bytes) {
  const b = toBytes(bytes);
  if (b.length >= 8 && String.fromCharCode(...b.slice(0, 8)) === 'FINPLAN1') return 'finplan';
  let i = 0;
  if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) i = 3;
  while (i < b.length && (b[i] === 0x20 || b[i] === 0x0a || b[i] === 0x0d || b[i] === 0x09)) i++;
  if (b[i] === 0x7b) return 'json';
  // binary check: NUL bytes in the first 4 KB means not text
  for (let j = 0; j < Math.min(b.length, 4096); j++) if (b[j] === 0) return 'unknown';
  return 'csv';
}

// ---------- write ----------
async function existingIdSets(db) {
  const dump = await db.dumpStores(DATA_STORES);
  const ids = {};
  for (const s of DATA_STORES) ids[s] = dump[s].map((x) => x.id);
  ids.defaultProfileId = dump.profiles[0] ? dump.profiles[0].id : null;
  ids.categoryRecords = dump.categories;
  return ids;
}

// mode: 'merge' (by id, newer updatedAt wins) | 'replace'. One IndexedDB transaction, all or nothing.
export async function importIntoDB(db, validated, mode, { skipBackup = false, createBackup = null } = {}) {
  let data = validated.data;
  if (mode === 'merge') {
    const ex = await existingIdSets(db);
    const v = validatePayload(data, { existingIds: ex });
    if (v.fatal) throw new Error(v.fatal);
    data = v.data;
  }
  let backupId = null;
  if (!skipBackup && createBackup) backupId = await createBackup('pre-import');
  const counter = { added: 0, updated: 0, skipped: 0 };
  await db.tx([...DATA_STORES, 'settings'], 'readwrite', (t) => {
    if (mode === 'replace') {
      for (const s of DATA_STORES) if (s !== 'attachments') t.objectStore(s).clear();
      for (const s of DATA_STORES) {
        const os = t.objectStore(s);
        for (const rec of data[s] || []) {
          os.put(rec);
          counter.added++;
        }
      }
      for (const p of data.settings || []) t.objectStore('settings').put(p);
    } else {
      for (const s of DATA_STORES) {
        const os = t.objectStore(s);
        for (const rec of data[s] || []) {
          const r = os.get(rec.id);
          r.onsuccess = () => {
            const cur = r.result;
            if (!cur) {
              os.put(rec);
              counter.added++;
            } else if (rec.updatedAt > cur.updatedAt) {
              os.put(rec);
              counter.updated++;
            } else counter.skipped++;
          };
        }
      }
      const so = t.objectStore('settings');
      for (const p of data.settings || []) {
        if (p.key === 'activeProfileId') continue;
        const r = so.get(p.key);
        r.onsuccess = () => {
          if (!r.result) so.put(p);
        };
      }
    }
  });
  return { ...counter, rejected: (validated.rejected || []).length, rejectedList: validated.rejected || [], backupId, mode };
}

// ---------- CSV export ----------
export function transactionsCSVRows(S, from, to) {
  const wm = byId(S.wallets);
  const cm = byId(S.categories);
  const rows = [['date', 'type', 'name', 'amount', 'wallet', 'to_wallet', 'category', 'subcategory', 'note']];
  const list = S.transactions.filter((t) => !t.deleted && (!from || t.date >= from) && (!to || t.date <= to)).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  for (const t of list) {
    const c = cm.get(t.categoryId);
    const root = c ? cm.get(rootCategoryId(cm, c.id)) : null;
    const sub = c && c.parentId ? c.name : '';
    const type = t.type === 'adjustment' ? 'adjustment-' + t.direction : t.type;
    rows.push([t.date, type, t.name, t.amount / 100, (wm.get(t.walletId) || {}).name || '', (wm.get(t.toWalletId) || {}).name || '', root ? root.name : '', sub, t.note || '']);
  }
  return rows;
}

export function transactionsCSV(S, from, to) {
  return toCSV(transactionsCSVRows(S, from, to));
}

const TABLE_COLUMNS = {
  wallets: ['id', 'name', 'kind', 'template', 'startingBalance', 'startingDate', 'creditLimit', 'statementDay', 'dueDay', 'aliases', 'color', 'iconKey', 'archived'],
  categories: ['id', 'name', 'parentId', 'type', 'keywords', 'monthlyBudget', 'dailyCap', 'rollover', 'iconKey', 'color'],
  recurring: ['id', 'name', 'type', 'amount', 'frequency', 'days', 'startDate', 'endDate', 'walletId', 'categoryId', 'autoPost', 'lastPostedDate'],
  installments: ['id', 'name', 'totalAmount', 'monthlyAmount', 'count', 'paidCount', 'startDate', 'dueDay', 'walletId', 'categoryId'],
  goals: ['id', 'name', 'target', 'targetDate', 'walletId'],
  debts: ['id', 'person', 'direction', 'amount', 'dueDate', 'note', 'settled'],
  holdings: ['id', 'walletId', 'symbol', 'market', 'quantity', 'avgCost', 'manualPrice', 'lastPrice'],
};
const MONEY_FIELDS = new Set(['startingBalance', 'creditLimit', 'monthlyBudget', 'dailyCap', 'amount', 'totalAmount', 'monthlyAmount', 'target']);
export const TABLE_NAMES = Object.keys(TABLE_COLUMNS);

export function tableCSV(store, records) {
  const cols = TABLE_COLUMNS[store];
  const rows = [cols.map((c) => (MONEY_FIELDS.has(c) ? c + '_php' : c))];
  for (const r of records.filter((x) => !x.deleted)) {
    rows.push(
      cols.map((c) => {
        const v = r[c];
        if (v === null || v === undefined) return '';
        if (MONEY_FIELDS.has(c)) return v / 100;
        if (Array.isArray(v)) return v.join('; ');
        if (typeof v === 'boolean') return v ? 'yes' : 'no';
        return v;
      }),
    );
  }
  return toCSV(rows);
}

// ---------- CSV import ----------
const SYNONYMS = {
  name: ['name', 'description', 'item', 'title', 'merchant', 'payee', 'details', 'particulars', 'expense'],
  amount: ['amount', 'value', 'price', 'cost', 'total', 'amount (php)', 'amount_php'],
  date: ['date', 'day', 'transaction date', 'created', 'date posted', 'posted'],
  wallet: ['wallet', 'account', 'source', 'payment method', 'paid with', 'from'],
  category: ['category', 'categories', 'tag', 'tags', 'group'],
  type: ['type', 'kind', 'direction', 'in/out'],
  note: ['note', 'notes', 'memo', 'remarks', 'comment', 'comments'],
};
export const CSV_FIELDS = Object.keys(SYNONYMS);

export function detectColumns(header) {
  const map = {};
  const norm = header.map((h) => cleanText(String(h || '')).toLowerCase());
  for (const f of CSV_FIELDS) {
    const idx = norm.findIndex((h) => SYNONYMS[f].includes(h));
    map[f] = idx;
  }
  return map;
}

export function isNotionHeader(header) {
  const n = header.map((h) => cleanText(String(h || '')).toLowerCase());
  return n.includes('name') && n.includes('amount') && n.includes('date') && !n.includes('wallet') && !n.includes('account');
}

const MONTH_LOOKUP = new Map();
MONTHS.forEach((m, i) => {
  MONTH_LOOKUP.set(m, i + 1);
  MONTH_LOOKUP.set(m.slice(0, 3), i + 1);
});
MONTH_LOOKUP.set('sept', 9);

export const DATE_FORMATS = [
  { id: 'auto', label: 'Detect automatically' },
  { id: 'ymd', label: 'YYYY-MM-DD' },
  { id: 'mdy', label: 'MM/DD/YYYY' },
  { id: 'dmy', label: 'DD/MM/YYYY' },
  { id: 'text', label: 'December 3, 2026' },
];

export function parseDateFlexible(s, format = 'auto') {
  if (typeof s !== 'string') return null;
  s = cleanText(s).toLowerCase();
  // Notion ranges "December 3, 2026 \u2192 December 4, 2026": take the first part
  const arrow = s.indexOf('\u2192');
  if (arrow > 0) s = s.slice(0, arrow).trim();
  // drop time portion
  const sp = s.search(/\d{1,2}:\d{2}/);
  if (sp > 0) s = s.slice(0, sp).trim();
  const nums = [];
  const words = [];
  let cur = '';
  let curType = null;
  const flush = () => {
    if (cur) (curType === 'n' ? nums : words).push(cur);
    cur = '';
    curType = null;
  };
  for (const ch of s) {
    const t = ch >= '0' && ch <= '9' ? 'n' : ch >= 'a' && ch <= 'z' ? 'w' : null;
    if (t !== curType) flush();
    if (t) {
      cur += ch;
      curType = t;
    }
  }
  flush();
  let y;
  let m;
  let d;
  const monthWord = words.map((w) => MONTH_LOOKUP.get(w)).find(Boolean);
  if ((format === 'text' || format === 'auto') && monthWord && nums.length >= 2) {
    m = monthWord;
    const yi = nums.findIndex((n) => n.length === 4);
    if (yi === -1) return null;
    y = Number(nums[yi]);
    d = Number(nums.find((n, i) => i !== yi));
  } else if (nums.length === 3) {
    const [a, b, c] = nums;
    if (format === 'ymd' || (format === 'auto' && a.length === 4)) [y, m, d] = [a, b, c].map(Number);
    else if (format === 'dmy') [d, m, y] = [a, b, c].map(Number);
    else if (format === 'mdy') [m, d, y] = [a, b, c].map(Number);
    else {
      // auto with year last
      const A = Number(a);
      const B = Number(b);
      if (A > 12) [d, m] = [A, B];
      else [m, d] = [A, B];
      y = Number(c);
    }
    if (y < 100) y += 2000;
  } else return null;
  if (!y || !m || !d || m > 12 || d > 31) return null;
  const k = fromParts(y, m, d);
  return isValidDayKey(k) && Number(k.slice(8)) === d ? k : null;
}

function parseCSVAmount(s) {
  if (typeof s !== 'string') return { amount: null };
  let t = cleanText(s).toLowerCase().replace(/\s+/g, '');
  let negative = false;
  if (t.startsWith('(') && t.endsWith(')')) {
    negative = true;
    t = t.slice(1, -1);
  }
  if (t.startsWith('-')) {
    negative = true;
    t = t.slice(1);
  } else if (t.startsWith('+')) t = t.slice(1);
  if (t.startsWith('-')) {
    negative = true;
    t = t.slice(1);
  }
  return { amount: parseAmount(t), negative };
}

function parseTypeCell(s) {
  const t = cleanText(String(s || '')).toLowerCase();
  if (['expense', 'expenses', 'debit', 'out', 'spent', 'spend', 'withdrawal'].includes(t)) return 'expense';
  if (['income', 'credit', 'in', 'deposit', 'earned'].includes(t)) return 'income';
  return null;
}

// Build transaction drafts from CSV rows. Returns records + per-row errors + unknown names.
export function buildCSVImport(rows, { mapping, dateFormat = 'auto', notion = false, S, profileId, guessCategory, now = Date.now() }) {
  const header = rows[0] || [];
  const body = rows.slice(1);
  const errors = [];
  const records = [];
  const duplicates = [];
  const unknownWallets = new Set();
  const unknownCategories = new Set();
  const wallets = S.wallets.filter((w) => !w.deleted);
  const cats = S.categories.filter((c) => !c.deleted);
  const findWallet = (name) => {
    const k = cleanText(name).toLowerCase();
    return wallets.find((w) => w.name.toLowerCase() === k || (w.aliases || []).includes(k));
  };
  const findCat = (name) => {
    const k = cleanText(name).toLowerCase();
    return cats.find((c) => c.name.toLowerCase() === k);
  };
  const dupKeys = new Set(S.transactions.filter((t) => !t.deleted).map((t) => t.date + '|' + t.amount + '|' + t.name.toLowerCase()));
  const get = (row, f) => (mapping[f] >= 0 && mapping[f] < row.length ? row[mapping[f]] : '');
  body.forEach((row, i) => {
    const line = i + 2;
    const name = cleanText(get(row, 'name')).slice(0, 80);
    const { amount, negative } = parseCSVAmount(get(row, 'amount'));
    const date = parseDateFlexible(get(row, 'date'), dateFormat);
    if (!name && amount === null && !date) return; // blank line
    if (amount === null) return errors.push({ row: line, reason: 'Amount is missing or invalid' });
    if (!date) return errors.push({ row: line, reason: 'Date is missing or invalid' });
    let type = notion ? 'expense' : parseTypeCell(get(row, 'type')) || 'expense';
    if (!notion && mapping.type < 0 && negative) type = 'expense';
    const walletName = notion ? '' : cleanText(get(row, 'wallet'));
    const catName = notion ? '' : cleanText(get(row, 'category'));
    let walletId = null;
    if (walletName) {
      const w = findWallet(walletName);
      if (w) walletId = w.id;
      else unknownWallets.add(walletName.slice(0, 40));
    }
    let categoryId = null;
    if (catName) {
      const c = findCat(catName);
      if (c) categoryId = c.id;
      else unknownCategories.add(catName.slice(0, 40));
    }
    if (!categoryId && !catName && guessCategory) categoryId = guessCategory(name || '', type);
    const rec = {
      id: uuid(),
      profileId,
      createdAt: now,
      updatedAt: now,
      deleted: false,
      type,
      amount,
      date,
      time: null,
      name: name || 'Imported',
      walletId,
      toWalletId: null,
      categoryId,
      note: cleanText(get(row, 'note'), { newline: true }).slice(0, 500),
      attachmentIds: [],
      recurringId: null,
      installmentId: null,
      goalId: null,
      debtId: null,
      direction: 'in',
      ocr: null,
      _walletName: walletName.slice(0, 40),
      _catName: catName.slice(0, 40),
      _row: line,
    };
    const key = date + '|' + amount + '|' + rec.name.toLowerCase();
    if (dupKeys.has(key)) duplicates.push(rec);
    else {
      dupKeys.add(key);
      records.push(rec);
    }
  });
  return { header, records, errors, duplicates, unknownWallets: [...unknownWallets], unknownCategories: [...unknownCategories] };
}

export { parseCSV };
