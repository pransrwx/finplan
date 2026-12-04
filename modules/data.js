// Application data layer: in-memory state for the active profile + validated writes.
import { DB } from './db.js';
import { findAdjustment, occurrenceAmount, pruneAdjustments } from './payroll.js';
import { DATA_STORES, validateRecord, ValidationError } from './validate.js';
import { uuid } from './crypto.js';
import { today, addDays, occurrences } from './dates.js';
import { SCHEMA_VERSION } from './version.js';
import { autoBackup, noteTransactionChange, createBackup } from './backup.js';
import { makeCategories, makeWallet, makeGoals, makeSalary, SEED_WALLETS, base } from './seed.js';
import { walletBalances, netWorth, installmentDueDate } from './finance.js';
import { normalizeKey } from './parser.js';

export const app = {
  db: null,
  S: null,
  settings: {},
  profiles: [],
  listeners: new Set(),
};

const PROFILE_STORES = DATA_STORES.filter((s) => s !== 'profiles' && s !== 'attachments');

export function onChange(fn) {
  app.listeners.add(fn);
  return () => app.listeners.delete(fn);
}

function emit(what) {
  for (const fn of app.listeners) {
    try {
      fn(what);
    } catch (e) {
      console.error(e);
    }
  }
}

// ---------- migrations ----------
// Each migration: { to: n, run: async (db) => {} }. A backup is created before each one.
export const MIGRATIONS = [];

export async function runMigrations(db) {
  let v = await db.getSetting('schemaVersion', null);
  const hasData = (await db.count('profiles')) > 0;
  if (v === null) {
    await db.setSetting('schemaVersion', hasData ? 1 : SCHEMA_VERSION);
    v = hasData ? 1 : SCHEMA_VERSION;
  }
  for (const m of MIGRATIONS) {
    if (m.to <= v) continue;
    await createBackup(db, 'pre-migration');
    await m.run(db);
    await db.setSetting('schemaVersion', m.to);
    v = m.to;
  }
  return v;
}

// ---------- settings ----------
export async function loadSettings() {
  const rows = await app.db.getAll('settings');
  const s = {};
  for (const r of rows) s[r.key] = r.value;
  app.settings = s;
  return s;
}

export async function setSetting(key, value) {
  await app.db.setSetting(key, value);
  app.settings[key] = value;
}

export function getSetting(key, def = null) {
  return Object.prototype.hasOwnProperty.call(app.settings, key) ? app.settings[key] : def;
}

// ---------- load ----------
export async function init(db) {
  app.db = db;
  await runMigrations(db);
  await loadSettings();
}

export async function loadProfiles() {
  app.profiles = (await app.db.getAll('profiles')).filter((p) => !p.deleted).sort((a, b) => a.createdAt - b.createdAt);
  return app.profiles;
}

export async function loadProfile(profileId = null) {
  await loadProfiles();
  let pid = profileId || getSetting('activeProfileId');
  if (!app.profiles.find((p) => p.id === pid)) pid = app.profiles[0] ? app.profiles[0].id : null;
  if (pid && pid !== getSetting('activeProfileId')) await setSetting('activeProfileId', pid);
  const dump = await app.db.dumpStores(PROFILE_STORES);
  const S = { profileId: pid, settings: app.settings };
  for (const s of PROFILE_STORES) {
    S[s] = dump[s].filter((r) => r.profileId === pid && !r.deleted);
  }
  S.wallets.sort((a, b) => a.order - b.order);
  S.categories.sort((a, b) => a.order - b.order);
  S.goals.sort((a, b) => a.order - b.order);
  S.learnedMap = new Map(S.learned.map((l) => [l.nameKey, l]));
  app.S = S;
  emit('load');
  return S;
}

export function profile() {
  return app.profiles.find((p) => p.id === app.S.profileId) || null;
}

function fkContext() {
  const S = app.S;
  const ids = {
    profiles: new Set(app.profiles.map((p) => p.id)),
    wallets: new Set(S.wallets.map((x) => x.id)),
    categories: new Set(S.categories.map((x) => x.id)),
    recurring: new Set(S.recurring.map((x) => x.id)),
    installments: new Set(S.installments.map((x) => x.id)),
    goals: new Set(S.goals.map((x) => x.id)),
    debts: new Set(S.debts.map((x) => x.id)),
    transactions: new Set(S.transactions.map((x) => x.id)),
  };
  const other = S.categories.find((c) => !c.parentId && c.type === 'expense' && c.name.toLowerCase() === 'other');
  const otherIncome = S.categories.find((c) => !c.parentId && c.type === 'income' && c.name.toLowerCase() === 'other income');
  return { ids, defaultProfileId: S.profileId, otherExpenseId: other && other.id, otherIncomeId: otherIncome && otherIncome.id };
}

export function prepare(store, rec, { fk = true } = {}) {
  const now = Date.now();
  const full = { ...rec };
  if (!full.id) full.id = uuid();
  if (store !== 'profiles' && !full.profileId) full.profileId = app.S.profileId;
  if (!full.createdAt) full.createdAt = now;
  full.updatedAt = Math.max(now, (rec.updatedAt || 0) + 1);
  if (full.deleted === undefined) full.deleted = false;
  const r = validateRecord(store, full, fk ? fkContext() : null);
  if (!r.ok) throw new ValidationError(r.error);
  return r.value;
}

function upsertLocal(store, rec) {
  if (!app.S || !app.S[store]) return;
  const arr = app.S[store];
  const i = arr.findIndex((x) => x.id === rec.id);
  if (rec.deleted || rec.profileId !== app.S.profileId) {
    if (i >= 0) arr.splice(i, 1);
  } else if (i >= 0) arr[i] = rec;
  else arr.push(rec);
  if (store === 'learned') app.S.learnedMap = new Map(app.S.learned.map((l) => [l.nameKey, l]));
}

export async function save(store, rec, { silent = false } = {}) {
  const v = prepare(store, rec);
  await app.db.put(store, v);
  upsertLocal(store, v);
  if (store === 'transactions') noteTransactionChange(app.db).catch(() => {});
  if (!silent) emit(store);
  return v;
}

export async function saveMany(items, { silent = false } = {}) {
  // items: [{store, rec}] written in one transaction
  const prepared = items.map(({ store, rec }) => ({ store, rec: prepare(store, rec) }));
  const stores = [...new Set(prepared.map((p) => p.store))];
  await app.db.tx(stores, 'readwrite', (t) => {
    for (const p of prepared) t.objectStore(p.store).put(p.rec);
  });
  for (const p of prepared) upsertLocal(p.store, p.rec);
  const txCount = prepared.filter((p) => p.store === 'transactions').length;
  if (txCount) noteTransactionChange(app.db, txCount).catch(() => {});
  if (!silent) emit('many');
  return prepared.map((p) => p.rec);
}

export async function softDelete(store, id) {
  const cur = await app.db.get(store, id);
  if (!cur) return null;
  const rec = { ...cur, deleted: true, updatedAt: Math.max(Date.now(), cur.updatedAt + 1) };
  await app.db.put(store, rec);
  upsertLocal(store, rec);
  if (store === 'transactions') noteTransactionChange(app.db).catch(() => {});
  emit(store);
  return cur;
}

export async function undelete(store, rec) {
  const r = { ...rec, deleted: false, updatedAt: Date.now() };
  await app.db.put(store, r);
  upsertLocal(store, r);
  emit(store);
  return r;
}

// Bulk delete: automatic backup first.
export async function bulkSoftDelete(store, ids) {
  await autoBackup(app.db, 'pre-delete').catch(() => {});
  const now = Date.now();
  const recs = [];
  await app.db.tx([store], 'readwrite', (t) => {
    const os = t.objectStore(store);
    for (const id of ids) {
      const r = os.get(id);
      r.onsuccess = () => {
        if (r.result) {
          const v = { ...r.result, deleted: true, updatedAt: now };
          os.put(v);
          recs.push(v);
        }
      };
    }
  });
  for (const r of recs) upsertLocal(store, r);
  emit(store);
  return recs.length;
}

// Remove soft-deleted records older than 90 days (all profiles), plus their attachments.
export async function purgeDeleted(now = Date.now()) {
  const cutoff = now - 90 * 86400000;
  const stores = [...DATA_STORES];
  let n = 0;
  await app.db.tx(stores, 'readwrite', (t) => {
    for (const s of stores) {
      const os = t.objectStore(s);
      const req = os.openCursor();
      req.onsuccess = () => {
        const c = req.result;
        if (!c) return;
        const v = c.value;
        if (v.deleted && v.updatedAt < cutoff) {
          c.delete();
          n++;
          if (s === 'transactions' && Array.isArray(v.attachmentIds)) {
            for (const a of v.attachmentIds) t.objectStore('attachments').delete(a);
          }
        }
        c.continue();
      };
    }
  });
  return n;
}

// ---------- learning ----------
export async function learn(nameKey, categoryId, walletId) {
  const key = normalizeKey(nameKey);
  if (!key) return;
  const cur = app.S.learnedMap.get(key);
  if (cur && cur.categoryId === categoryId && cur.walletId === walletId) return;
  await save('learned', { ...(cur || {}), nameKey: key, categoryId: categoryId || null, walletId: walletId || null }, { silent: true });
}

export function lastWalletId() {
  return getSetting('lastWallet:' + app.S.profileId);
}

export async function setLastWallet(id) {
  if (id) await setSetting('lastWallet:' + app.S.profileId, id);
}

export function parserContext() {
  const S = app.S;
  return { today: today(), wallets: S.wallets, categories: S.categories, goals: S.goals, debts: S.debts, learned: S.learnedMap, lastWalletId: lastWalletId() };
}

// ---------- recurring ----------
function txFromRecurring(r, date) {
  const adj = findAdjustment(r, date);
  return {
    type: r.type,
    amount: adj ? adj.amount : r.amount,
    date,
    time: null,
    name: r.name,
    walletId: r.walletId,
    toWalletId: r.type === 'transfer' ? r.toWalletId : null,
    categoryId: r.type === 'transfer' ? null : r.categoryId,
    note: adj && adj.note ? 'Adjusted: ' + adj.note : '',
    attachmentIds: [],
    recurringId: r.id,
  };
}

// Auto-post due rules; returns count posted.
export async function postAutoRecurring() {
  const t = today();
  const items = [];
  for (const r of app.S.recurring) {
    if (!r.autoPost) continue;
    const from = r.lastPostedDate ? addDays(r.lastPostedDate, 1) : r.startDate;
    const occ = occurrences(r, from, t).slice(-366);
    if (!occ.length) continue;
    for (const d of occ) if (occurrenceAmount(r, d) > 0) items.push({ store: 'transactions', rec: txFromRecurring(r, d) });
    const last = occ[occ.length - 1];
    items.push({ store: 'recurring', rec: { ...r, lastPostedDate: last, adjustments: pruneAdjustments(r, last) } });
  }
  if (items.length) await saveMany(items);
  return items.length;
}

export async function confirmRecurring(r, date) {
  if (occurrenceAmount(r, date) <= 0) {
    await skipRecurring(r, date);
    return null;
  }
  const [tx] = await saveMany([
    { store: 'transactions', rec: txFromRecurring(r, date) },
    { store: 'recurring', rec: { ...r, lastPostedDate: date > (r.lastPostedDate || '') ? date : r.lastPostedDate, adjustments: pruneAdjustments(r, date > (r.lastPostedDate || '') ? date : r.lastPostedDate) } },
  ]);
  return tx;
}

export async function skipRecurring(r, date) {
  return save('recurring', { ...r, lastPostedDate: date, adjustments: pruneAdjustments(r, date) });
}

export async function payInstallment(inst, date = today()) {
  const [tx] = await saveMany([
    { store: 'transactions', rec: { type: 'expense', amount: inst.monthlyAmount, date, name: inst.name + ' ' + (inst.paidCount + 1) + '/' + inst.count, walletId: inst.walletId, categoryId: inst.categoryId, installmentId: inst.id, note: '', attachmentIds: [] } },
    { store: 'installments', rec: { ...inst, paidCount: Math.min(inst.count, inst.paidCount + 1) } },
  ]);
  return tx;
}

export function nextInstallmentDate(inst) {
  return inst.paidCount < inst.count ? installmentDueDate(inst, inst.paidCount) : null;
}

// ---------- net worth snapshots ----------
export async function snapshotNetWorth() {
  const S = app.S;
  const b = walletBalances(S);
  const total = netWorth(S, b, !!getSetting('includeOwesMe'));
  const t = today();
  const cur = S.netWorthHistory.find((x) => x.date === t);
  if (cur && cur.total === total) return;
  await save('netWorthHistory', { ...(cur || {}), date: t, total }, { silent: true });
}

// ---------- profiles & seeding ----------
export function seedRecords(profileId, { mode = 'full', wallets = null, paydays = [5, 20], takeHome = 1369000, salaryWalletTemplate = 'BDO', startDate = null } = {}) {
  const now = Date.now();
  const recs = [];
  const categories = makeCategories(profileId, now);
  recs.push(...categories.map((rec) => ({ store: 'categories', rec })));
  const walletList = wallets || (mode === 'full' ? SEED_WALLETS : [{ template: 'Cash', balance: 0 }]);
  const ws = walletList.map((w, i) => makeWallet(profileId, now, w.template, w.balance, i, w.name, startDate || undefined));
  recs.push(...ws.map((rec) => ({ store: 'wallets', rec })));
  if (mode === 'full') recs.push(...makeGoals(profileId, now).map((rec) => ({ store: 'goals', rec })));
  if (takeHome > 0 && paydays && paydays.length) {
    const salaryCat = categories.find((c) => c.name === 'Salary');
    const w = ws.find((x) => x.template === salaryWalletTemplate) || ws.find((x) => x.kind === 'bank') || ws[0];
    recs.push({ store: 'recurring', rec: makeSalary(profileId, now, { walletId: w ? w.id : null, categoryId: salaryCat.id, amount: takeHome, days: paydays, startDate: startDate || today() }) });
  }
  return recs;
}

export async function createProfile(name, opts = {}) {
  const now = Date.now();
  const p = { id: uuid(), createdAt: now, updatedAt: now, deleted: false, name, currency: 'PHP' };
  const v = validateRecord('profiles', p);
  if (!v.ok) throw new ValidationError(v.error);
  const recs = seedRecords(p.id, { mode: 'blank', takeHome: 0, ...opts });
  await app.db.tx(['profiles', ...new Set(recs.map((r) => r.store))], 'readwrite', (t) => {
    t.objectStore('profiles').put(v.value);
    for (const r of recs) {
      const rv = validateRecord(r.store, r.rec);
      if (!rv.ok) throw new ValidationError(rv.error);
      t.objectStore(r.store).put(rv.value);
    }
  });
  await loadProfiles();
  return v.value;
}

// Fresh install seeding during onboarding.
export async function seedFirstProfile(opts) {
  const p = await createProfile('Personal', opts);
  await setSetting('activeProfileId', p.id);
  await setSetting('paydays', opts.paydays || [5, 20]);
  if (opts.takeHome) await setSetting('takeHome', opts.takeHome);
  return p;
}

// Demo data in a separate DB (Diagnostics round trip). Writes directly, no app state.
export async function seedDemo(db) {
  const now = Date.now();
  const profileId = uuid();
  const prof = { id: profileId, createdAt: now, updatedAt: now, deleted: false, name: 'Diag', currency: 'PHP' };
  const recs = seedRecords(profileId, { mode: 'full', startDate: '2026-12-03' });
  const cats = recs.filter((r) => r.store === 'categories').map((r) => r.rec);
  const ws = recs.filter((r) => r.store === 'wallets').map((r) => r.rec);
  const goals = recs.filter((r) => r.store === 'goals').map((r) => r.rec);
  const cat = (n) => cats.find((c) => c.name === n).id;
  const mk = (o) => ({ ...base(profileId, now), time: null, toWalletId: null, note: '', attachmentIds: [], recurringId: null, installmentId: null, goalId: null, debtId: null, direction: 'in', ocr: null, ...o });
  const txs = [
    mk({ type: 'expense', amount: 12000, date: '2026-12-03', name: 'Food', walletId: ws[2].id, categoryId: cat('Food') }),
    mk({ type: 'expense', amount: 18500, date: '2026-12-04', name: 'Lunch, "special"', walletId: ws[3].id, categoryId: cat('Meals'), note: 'line one\nline two' }),
    mk({ type: 'income', amount: 1369000, date: '2026-12-05', name: 'Salary', walletId: ws[0].id, categoryId: cat('Salary') }),
    mk({ type: 'transfer', amount: 200000, date: '2026-12-05', name: 'Transfer', walletId: ws[0].id, toWalletId: ws[1].id }),
    mk({ type: 'adjustment', amount: 500, direction: 'out', date: '2026-12-05', name: 'Adjustment', walletId: ws[2].id }),
    mk({ type: 'transfer', amount: 375000, date: '2026-12-05', name: 'Emergency fund', walletId: ws[0].id, goalId: goals[0].id }),
    mk({ type: 'expense', amount: 9900, date: '2026-12-06', name: '=cmd|calc', walletId: ws[2].id, categoryId: cat('Other') }),
  ];
  const att = { ...base(profileId, now), transactionId: txs[0].id, mime: 'image/jpeg', bytes: new Uint8Array([255, 216, 255, 224, 1, 2, 3, 4]).buffer, thumbBytes: null };
  txs[0].attachmentIds = [att.id];
  const debt = { ...base(profileId, now), person: 'Ian', direction: 'owes_me', amount: 30000, dueDate: null, note: '', settled: false };
  const invest = makeWallet(profileId, now, 'Investments', 0, 9);
  const hold = { ...base(profileId, now), walletId: invest.id, symbol: 'BTC', market: 'CRYPTO', priceId: 'bitcoin', quantity: '0.01234567', avgCost: '3500000', manualPrice: null, lastPrice: '3600000.5', lastPriceAt: now };
  const inst = { ...base(profileId, now), name: 'Phone', totalAmount: 1200000, monthlyAmount: 200000, count: 6, paidCount: 1, startDate: '2026-12-04', dueDay: 15, walletId: ws[0].id, categoryId: cat('One-off') };
  const note = { ...base(profileId, now), date: '2026-12-04', text: 'Payday soon' };
  const nwh = { ...base(profileId, now), date: '2026-12-04', total: 1500000 };
  const learned = { ...base(profileId, now), nameKey: 'moveit', categoryId: cat('Transport'), walletId: ws[2].id };
  const all = [
    { store: 'profiles', rec: prof },
    ...recs,
    { store: 'wallets', rec: invest },
    ...txs.map((rec) => ({ store: 'transactions', rec })),
    { store: 'attachments', rec: att },
    { store: 'debts', rec: debt },
    { store: 'holdings', rec: hold },
    { store: 'installments', rec: inst },
    { store: 'notes', rec: note },
    { store: 'netWorthHistory', rec: nwh },
    { store: 'learned', rec: learned },
  ];
  await db.tx(DATA_STORES, 'readwrite', (t) => {
    for (const r of all) {
      const v = validateRecord(r.store, r.rec);
      if (!v.ok) throw new ValidationError(r.store + ': ' + v.error);
      t.objectStore(r.store).put(v.value);
    }
  });
  return all.length;
}

export function tempDB(name) {
  return new DB(name);
}
