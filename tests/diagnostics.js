// FinPlan Diagnostics. Runs in the app (Settings > Diagnostics) and in Node (tests/run-node.mjs).
// env: { readText(path) -> Promise<string>, createTempDB() -> Promise<DB>|null, deleteTempDB(db) }
import { parseEntry } from '../modules/parser.js';
import { parseAmount, formatMoney, isValidAmount, holdingValueCentavos } from '../modules/money.js';
import { dayKey, addDays, addMonths, diffDays, endOfMonth, occurrences, isValidDayKey, startOfWeek } from '../modules/dates.js';
import { makeCategories, makeWallet, makeGoals, makeSalary, SEED_WALLETS, seedStrings, base } from '../modules/seed.js';
import { walletBalances, netWorth, creditInfo, summary, budgetRows, safeToSpend, forecast, goalSaved } from '../modules/finance.js';
import { toCSV, parseCSV, neutralizeCell } from '../modules/csv.js';
import { parseBackupText, validatePayload, buildExportObject, serializeExport, finalizeExport, SCHEMA_VERSION } from '../modules/importexport.js';
import { encryptBackup, decryptBackup, DecryptError, sha256Hex } from '../modules/crypto.js';
import { extractReceipt } from '../modules/receipt.js';
import { answerQuestion } from '../modules/ask.js';
import { uuid } from '../modules/crypto.js';
import { defaultDailyRate, computeAdjusted, occurrenceAmount, withAdjustment, pruneAdjustments } from '../modules/payroll.js';
import { validateRecord } from '../modules/validate.js';
import { pendingRecurring as pendingRec } from '../modules/finance.js';
import { periodStats, categoryChanges } from '../modules/insights.js';

// App files to scan come from the service worker precache list, plus the worker itself.
export async function appFiles(env) {
  const text = await env.readText('precache.js');
  const list = JSON.parse(text.slice(text.indexOf('['), text.lastIndexOf(']') + 1));
  const files = list.filter((p) => p !== './' && !p.endsWith('.png')).map((p) => p.replace(/^\.\//, ''));
  return [...files, 'sw.js', 'precache.js'];
}

// ---------- fixture ----------
export function fixture(today = '2026-12-04') {
  const now = 1764806400000;
  const profileId = uuid();
  const categories = makeCategories(profileId, now);
  const TEST_BAL = { BDO: 960000, MariBank: 490000, Cash: 125000 };
  const wallets = SEED_WALLETS.map((w, i) => makeWallet(profileId, now, w.template, TEST_BAL[w.template] || 0, i));
  const cc = makeWallet(profileId, now, 'Credit card', 500000, 9, 'Visa');
  cc.creditLimit = 3000000;
  cc.dueDay = 15;
  wallets.push(cc);
  const goals = makeGoals(profileId, now);
  const cat = (n) => categories.find((c) => c.name === n);
  const wal = (n) => wallets.find((w) => w.name === n);
  const recurring = [makeSalary(profileId, now, { walletId: wal('BDO').id, categoryId: cat('Salary').id })];
  const debts = [{ ...base(profileId, now), person: 'Ian', direction: 'i_owe', amount: 50000, dueDate: null, note: '', settled: false }];
  const S = { profileId, wallets, categories, goals, recurring, debts, installments: [], holdings: [], transactions: [], notes: [], settings: { paydays: [5, 20] } };
  const ctx = {
    today,
    wallets,
    categories,
    goals,
    debts,
    learned: new Map(),
    lastWalletId: wal('Cash').id,
  };
  return { S, ctx, cat, wal, profileId, now };
}

function tx(f, o) {
  return { ...base(f.profileId, f.now), type: 'expense', amount: 100, date: '2026-12-04', time: null, name: 'x', walletId: null, toWalletId: null, categoryId: null, note: '', attachmentIds: [], recurringId: null, installmentId: null, goalId: null, debtId: null, direction: 'in', ocr: null, ...o };
}

function eq(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

class Suite {
  constructor(name) {
    this.name = name;
    this.results = [];
  }
  check(label, cond, detail = '') {
    this.results.push({ label, pass: !!cond, detail: cond ? '' : String(detail) });
  }
  equal(label, actual, expected) {
    this.check(label, eq(actual, expected), 'expected ' + JSON.stringify(expected) + ', got ' + JSON.stringify(actual));
  }
}

// ---------- payday adjustments ----------
function paydaySuite() {
  const s = new Suite('Payday adjustments and insights');
  const f = fixture();
  const r = f.S.recurring[0];
  const semi = { ...r, amount: 1369000, frequency: 'semimonthly' };
  s.equal('daily rate semimonthly 13,690', defaultDailyRate(semi), Math.round((1369000 * 24) / 261));
  s.equal('daily rate monthly 30,000', defaultDailyRate({ amount: 3000000, frequency: 'monthly' }), Math.round((3000000 * 12) / 261));
  const rate = 100000;
  s.equal('no changes keeps amount', computeAdjusted(1369000, rate).amount, 1369000);
  s.equal('2 days absent', computeAdjusted(1369000, rate, { absent: 4 }).amount, 1169000);
  s.equal('half day absent', computeAdjusted(1369000, rate, { absent: 1 }).amount, 1319000);
  s.equal('1 regular holiday doubles a day', computeAdjusted(1369000, rate, { regular_holiday: 2 }).amount, 1469000);
  s.equal('1 special holiday +30%', computeAdjusted(1369000, rate, { special_holiday: 2 }).amount, 1399000);
  s.equal('other add and deduct', computeAdjusted(1369000, rate, {}, { add: 50000, deduct: 20000 }).amount, 1399000);
  s.equal('never below zero', computeAdjusted(100000, rate, { absent: 20 }).amount, 0);
  s.equal('note text', computeAdjusted(1369000, rate, { absent: 2, special_holiday: 3 }).note, '1 day absent, 1.5 days special holiday');
  const adj = computeAdjusted(semi.amount, rate, { absent: 2 });
  const r2 = { ...semi, lastPostedDate: '2026-11-20', adjustments: withAdjustment(semi, '2026-12-05', adj) };
  s.equal('occurrence uses adjusted amount', occurrenceAmount(r2, '2026-12-05'), 1269000);
  s.equal('other occurrences unchanged', occurrenceAmount(r2, '2026-12-20'), 1369000);
  const S2 = { ...f.S, recurring: [r2] };
  const pend = pendingRec(S2, '2026-12-20');
  s.equal('pending list carries adjusted amount', pend.map((p) => p.amount), [1269000, 1369000]);
  s.check('pending marks adjusted', pend[0].adjusted === true && pend[1].adjusted === false);
  s.equal('remove adjustment', withAdjustment(r2, '2026-12-05', null).length, 0);
  s.equal('prune after posting', pruneAdjustments(r2, '2026-12-05').length, 0);
  const v = validateRecord('recurring', r2);
  s.check('valid adjustments pass schema', v.ok && v.value.adjustments.length === 1, v.error);
  const bad = (a) => validateRecord('recurring', { ...r2, adjustments: a }).ok === false;
  s.check('rejects negative amount', bad([{ date: '2026-12-05', amount: -1, note: '', lines: [] }]));
  s.check('rejects bad date', bad([{ date: '2026-13-05', amount: 1, note: '', lines: [] }]));
  s.check('rejects duplicate dates', bad([{ date: '2026-12-05', amount: 1 }, { date: '2026-12-05', amount: 2 }]));
  s.check('rejects unknown line kind', bad([{ date: '2026-12-05', amount: 1, lines: [{ kind: 'bonus', halfDays: 0, amount: 1 }] }]));
  const f3 = fixture();
  f3.S.transactions = [tx(f3, { amount: 10000, date: '2026-12-01' }), tx(f3, { amount: 5000, date: '2026-12-01' }), tx(f3, { amount: 30000, date: '2026-12-03' }), tx(f3, { type: 'income', amount: 100000, date: '2026-12-02' }), tx(f3, { amount: 999, date: '2026-12-05' }), tx(f3, { amount: 777, date: '2026-12-02', deleted: true })];
  const ps = periodStats(f3.S, '2026-12-01', '2026-12-31', '2026-12-04');
  s.equal('period spent', ps.spent, 45999);
  s.equal('period income', ps.income, 100000);
  s.equal('daily average counts days up to today', ps.dailyAvg, Math.round(45999 / 4));
  s.equal('biggest day', ps.biggest && ps.biggest.date, '2026-12-03');
  s.equal('no-spend days so far', ps.noSpend, 2);
  s.equal('daily series covers the month', ps.daily.length, 31);
  const ch = categoryChanges(new Map([['a', 500], ['b', 100]]), new Map([['a', 1000], ['c', 300]]));
  s.equal('changes sorted by size', ch.map((x) => x.id + ':' + x.diff), ['a:-500', 'c:-300', 'b:100']);
  s.check('rejects too many', bad(Array.from({ length: 25 }, (_, i) => ({ date: addDays('2027-01-01', i), amount: 1 }))));
  return s;
}

// ---------- parser ----------
export const PARSER_CASES = [
  { input: 'food 120', expect: { kind: 'expense', type: 'expense', amount: 12000, category: 'Food', wallet: 'Cash', date: '2026-12-04', name: 'Food' } },
  { input: 'lunch 185 gcash', expect: { kind: 'expense', amount: 18500, category: 'Meals', wallet: 'GCash', name: 'Lunch' } },
  { input: 'salary 13.7k', expect: { kind: 'income', type: 'income', amount: 1370000, category: 'Salary' } },
  { input: 'sahod 13,690 bdo', expect: { kind: 'income', amount: 1369000, category: 'Salary', wallet: 'BDO' } },
  { input: 'moveit 52 cash', expect: { kind: 'expense', amount: 5200, category: 'Transport', wallet: 'Cash', name: 'Moveit' } },
  { input: 'transfer 2000 bdo to maribank', expect: { kind: 'transfer', amount: 200000, wallet: 'BDO', toWallet: 'MariBank' } },
  { input: 'bdo > maribank 2000', expect: { kind: 'transfer', amount: 200000, wallet: 'BDO', toWallet: 'MariBank' } },
  { input: 'uniqlo 1382 yesterday', expect: { amount: 138200, category: 'Fun & Shopping', date: '2026-12-03', name: 'Uniqlo' } },
  { input: 'uniqlo 1382 kahapon', expect: { amount: 138200, date: '2026-12-03' } },
  { input: 'coffee 150 today', expect: { amount: 15000, category: 'Coffee & drinks', date: '2026-12-04' } },
  { input: 'grab 230 monday', expect: { amount: 23000, category: 'Transport', date: '2026-11-30' } },
  { input: 'jeep 13 thursday', expect: { amount: 1300, date: '2026-12-03' } },
  { input: 'jeep 13 friday', expect: { amount: 1300, date: '2026-12-04' } },
  { input: 'uniqlo 1382 dec 5', expect: { amount: 138200, date: '2026-12-05' } },
  { input: 'watsons 250 nov 28', expect: { amount: 25000, date: '2026-11-28', category: 'Toiletries' } },
  { input: 'ian owes me 300', expect: { kind: 'debt_new', direction: 'owes_me', person: 'Ian', amount: 30000 } },
  { input: 'paid ian 300', expect: { kind: 'debt_payment', direction: 'i_owe', person: 'Ian', amount: 30000, hasDebt: true } },
  { input: 'emergency fund 3750', expect: { kind: 'goal', amount: 375000, goal: 'Emergency fund', needsWallet: true } },
  { input: 'netflix 549 monthly', expect: { kind: 'expense', amount: 54900, category: 'Subscriptions', offer: 'recurring', frequency: 'monthly' } },
  { input: 'phone 12000 6 months', expect: { kind: 'installment', amount: 1200000, count: 6, monthlyAmount: 200000, offer: 'installment' } },
  { input: 'milk tea 120 gcash', expect: { amount: 12000, category: 'Coffee & drinks', wallet: 'GCash', name: 'Milk tea' } },
  { input: 'snack \u20b145', expect: { amount: 4500, category: 'Snacks' } },
  { input: 'load 30k', expect: { amount: 3000000, category: 'Load & internet' } },
  { input: 'random thing 99', expect: { amount: 9900, category: 'Other' } },
  { input: 'food', expect: { ok: false } },
];

export function runParserCase(c, f) {
  const d = parseEntry(c.input, f.ctx);
  const catName = (id) => (f.S.categories.find((x) => x.id === id) || {}).name;
  const walName = (id) => (f.S.wallets.find((x) => x.id === id) || {}).name;
  const got = {
    kind: d.kind,
    type: d.type,
    amount: d.amount,
    category: catName(d.categoryId),
    wallet: walName(d.walletId),
    toWallet: walName(d.toWalletId),
    date: d.date,
    name: d.name,
    direction: d.direction,
    person: d.person,
    hasDebt: !!d.debtId,
    goal: (f.S.goals.find((g) => g.id === d.goalId) || {}).name,
    needsWallet: d.needsWallet,
    offer: d.offer,
    frequency: d.frequency,
    count: d.count,
    monthlyAmount: d.monthlyAmount,
    ok: d.ok,
  };
  const diffs = [];
  for (const k of Object.keys(c.expect)) if (!eq(got[k], c.expect[k])) diffs.push(k + ': expected ' + JSON.stringify(c.expect[k]) + ' got ' + JSON.stringify(got[k]));
  return { pass: diffs.length === 0, detail: diffs.join('; '), got };
}

function parserSuite() {
  const s = new Suite('Quick Entry parser');
  const f = fixture();
  for (const c of PARSER_CASES) {
    const r = runParserCase(c, f);
    s.check('"' + c.input + '"', r.pass, r.detail);
  }
  // learning: a learned mapping overrides keywords
  const f2 = fixture();
  f2.ctx.learned.set('moveit', { categoryId: f2.cat('One-off').id, walletId: f2.wal('GCash').id });
  const d = parseEntry('moveit 52', f2.ctx);
  s.check('learned category and wallet win', d.categoryId === f2.cat('One-off').id && d.walletId === f2.wal('GCash').id);
  // input cap + linear time on hostile input
  const long = 'a'.repeat(5000) + ' 1'.repeat(5000);
  const t0 = Date.now();
  const dl = parseEntry(long, f.ctx);
  s.check('200-char cap and fast on hostile input', Date.now() - t0 < 200 && dl.name.length <= 200);
  const evil = '1,'.repeat(100) + '1';
  const t1 = Date.now();
  parseEntry(evil, f.ctx);
  s.check('no catastrophic backtracking', Date.now() - t1 < 100);
  return s;
}

// ---------- money ----------
function moneySuite() {
  const s = new Suite('Money and balance math');
  s.equal('parse 120', parseAmount('120'), 12000);
  s.equal('parse 1,234', parseAmount('1,234'), 123400);
  s.equal('parse 1.2k', parseAmount('1.2k'), 120000);
  s.equal('parse 30k', parseAmount('30k'), 3000000);
  s.equal('parse peso sign', parseAmount('\u20b1549'), 54900);
  s.equal('parse 0.01', parseAmount('0.01'), 1);
  s.equal('reject 0.001', parseAmount('0.001'), null);
  s.equal('reject negative', parseAmount('-5'), null);
  s.equal('reject NaN', parseAmount('NaN'), null);
  s.equal('reject Infinity', parseAmount('Infinity'), null);
  s.equal('reject bad grouping 1,23', parseAmount('1,23'), null);
  s.equal('reject over 100M', parseAmount('100000001'), null);
  s.equal('accept 100M', parseAmount('100,000,000'), 10000000000);
  s.check('0.1 + 0.2 exact in centavos', parseAmount('0.1') + parseAmount('0.2') === parseAmount('0.3'));
  s.check('isValidAmount rejects float', !isValidAmount(10.5));
  s.equal('format', formatMoney(941500), '\u20b19,415');
  s.equal('format negative', formatMoney(-12000), '\u2212\u20b1120');
  s.equal('holding value 0.5 x 3,000,000.25', holdingValueCentavos('0.5', '3000000.25'), 150000013);

  const f = fixture();
  const S = f.S;
  const bdo = f.wal('BDO');
  const mari = f.wal('MariBank');
  const cash = f.wal('Cash');
  const visa = f.wal('Visa');
  S.transactions.push(tx(f, { type: 'expense', amount: 18500, walletId: bdo.id, date: '2026-12-04' }));
  S.transactions.push(tx(f, { type: 'income', amount: 1369000, walletId: bdo.id, date: '2026-12-05' }));
  S.transactions.push(tx(f, { type: 'transfer', amount: 200000, walletId: bdo.id, toWalletId: mari.id, date: '2026-12-05' }));
  S.transactions.push(tx(f, { type: 'adjustment', direction: 'out', amount: 5000, walletId: cash.id, date: '2026-12-04' }));
  S.transactions.push(tx(f, { type: 'adjustment', direction: 'in', amount: 100, walletId: cash.id, date: '2026-12-04' }));
  S.transactions.push(tx(f, { type: 'expense', amount: 99999, walletId: bdo.id, date: '2026-12-01' })); // before startingDate: ignored
  S.transactions.push(tx(f, { type: 'expense', amount: 300000, walletId: visa.id, date: '2026-12-04' }));
  S.transactions.push(tx(f, { type: 'transfer', amount: 100000, walletId: bdo.id, toWalletId: visa.id, date: '2026-12-06' }));
  S.transactions.push(tx(f, { type: 'expense', amount: 7777, walletId: bdo.id, deleted: true }));
  const b = walletBalances(S);
  s.equal('BDO = 9600 - 185 + 13690 - 2000 - 1000', b.get(bdo.id), 960000 - 18500 + 1369000 - 200000 - 100000);
  s.equal('MariBank = 4900 + 2000', b.get(mari.id), 690000);
  s.equal('Cash adjustments', b.get(cash.id), 125000 - 5000 + 100);
  const ci = creditInfo(visa, b.get(visa.id));
  s.equal('credit owed 5000 + 3000 - 1000', ci.owed, 700000);
  s.equal('credit available', ci.available, 3000000 - 700000);
  const nw = netWorth(S, b);
  const assets = b.get(bdo.id) + b.get(mari.id) + b.get(cash.id) + b.get(f.wal('GCash').id) + b.get(f.wal('Chinabank').id);
  s.equal('net worth = assets - credit - debts I owe', nw, assets - 700000 - 50000);
  const sm = summary(S.transactions, '2026-12-01', '2026-12-31');
  s.equal('summary excludes transfers and adjustments', [sm.spent, sm.income], [18500 + 99999 + 300000, 1369000]);
  const bupTo = walletBalances(S, '2026-12-04');
  s.equal('balance up to a day', bupTo.get(mari.id), 490000);
  const sts = safeToSpend(S, b, '2026-12-04');
  s.check('safe to spend is non-negative integer', Number.isSafeInteger(sts.perDay) && sts.perDay >= 0);
  s.equal('next payday from salary rule', sts.payday, '2026-12-05');
  // Salary for Dec 5 confirmed early on Dec 4: the next payday is Dec 20, so the money must last 16 days.
  const sal = S.recurring[0];
  const S3 = { ...S, recurring: [{ ...sal, lastPostedDate: '2026-12-05' }] };
  const sts3 = safeToSpend(S3, b, '2026-12-04');
  s.equal('early-confirmed salary: next payday moves on', sts3.payday, '2026-12-20');
  s.equal('early-confirmed salary: spread over 16 days', sts3.days, 16);
  s.check('early-confirmed salary: per day is not the whole balance', sts3.perDay <= Math.ceil(sts3.spendable / 16));
  const fc = forecast(S, b, '2026-12-04', 60);
  s.equal('forecast has 61 points', fc.points.length, 61);
  const goal = S.goals[1];
  S.transactions.push(tx(f, { type: 'transfer', amount: 1176000, walletId: bdo.id, goalId: goal.id }));
  s.equal('goal contributions sum', goalSaved(goal, S.transactions), 1176000);
  const rows = budgetRows(S, '2026-12', '2026-12-04');
  s.check('budget rows computed', rows.some((r) => r.cat.name === 'Food'));
  return s;
}

// ---------- dates ----------
function dateSuite() {
  const s = new Suite('Local dates');
  s.equal('23:59 local stays on the day', dayKey(new Date(2026, 11, 31, 23, 59, 59)), '2026-12-31');
  s.equal('00:00 local is the new day', dayKey(new Date(2027, 0, 1, 0, 0, 0)), '2027-01-01');
  s.equal('00:30 local on the 1st', dayKey(new Date(2026, 11, 1, 0, 30)), '2026-12-01');
  s.equal('add day across month end', addDays('2026-11-30', 1), '2026-12-01');
  s.equal('add day across year end', addDays('2026-12-31', 1), '2027-01-01');
  s.equal('subtract day across month start', addDays('2026-03-01', -1), '2026-02-28');
  s.equal('leap day', addDays('2028-02-28', 1), '2028-02-29');
  s.equal('add month clamps to month end', addMonths('2027-01-31', 1), '2027-02-28');
  s.equal('diff across DST-like boundary', diffDays('2026-03-07', '2026-03-09'), 2);
  s.equal('end of month', endOfMonth('2026-02-10'), '2026-02-28');
  s.equal('week starts Monday', startOfWeek('2026-12-06'), '2026-11-30');
  s.check('invalid date rejected', !isValidDayKey('2026-02-30') && !isValidDayKey('1999-12-31') && !isValidDayKey('2101-01-01'));
  s.equal('semimonthly 5/20 occurrences', occurrences({ frequency: 'semimonthly', days: [5, 20], startDate: '2026-12-03' }, '2026-12-01', '2027-01-31'), ['2026-12-05', '2026-12-20', '2027-01-05', '2027-01-20']);
  s.equal('monthly on 31 clamps in Feb', occurrences({ frequency: 'monthly', days: [31], startDate: '2027-01-01' }, '2027-01-01', '2027-03-31'), ['2027-01-31', '2027-02-28', '2027-03-31']);
  // day key never comes from UTC
  const d = new Date(2026, 11, 4, 0, 15);
  s.check('day key uses local fields, not UTC', dayKey(d) === '2026-12-04');
  return s;
}

// ---------- CSV ----------
function csvSuite() {
  const s = new Suite('CSV safety');
  for (const v of ['=SUM(A1)', '+1', '-1', '@x', '\tx', '\rx']) s.check('neutralize ' + JSON.stringify(v), neutralizeCell(v).startsWith("'"));
  s.equal('normal text untouched', neutralizeCell('Lunch'), 'Lunch');
  const out = toCSV([['name', 'note'], ['=HYPERLINK("http://x")', 'a,b'], ['he said "hi"', 'line1\nline2']]);
  s.check('BOM present', out.charCodeAt(0) === 0xfeff);
  s.check('formula neutralized in output', out.includes('"\'=HYPERLINK(""http://x"")"'));
  s.check('comma quoted', out.includes('"a,b"'));
  const parsed = parseCSV(out.slice(1));
  s.equal('round trip rows', parsed.rows.length, 3);
  s.equal('newline in quotes preserved', parsed.rows[2][1], 'line1\nline2');
  s.equal('quotes unescaped', parsed.rows[2][0], 'he said "hi"');
  return s;
}

// ---------- malicious imports ----------
async function maliciousSuite() {
  const s = new Suite('Malicious import rejection');
  const f = fixture();
  const good = () => buildExportObject({ profiles: [{ id: f.profileId, createdAt: f.now, updatedAt: f.now, deleted: false, name: 'Personal', currency: 'PHP' }], wallets: f.S.wallets, categories: f.S.categories, transactions: [] }, { appVersion: 'test' });
  const proto = '{"format":"finplan-backup","__proto__":{"polluted":true},"constructor":{"prototype":{"x":1}}}';
  const r1 = await parseBackupText(proto);
  s.check('__proto__ / constructor keys stripped', r1.ok === false && {}.polluted === undefined && !Object.prototype.hasOwnProperty.call(r1, 'polluted'));
  const base0 = good();
  const bad = (mut) => {
    const o = JSON.parse(JSON.stringify(base0));
    mut(o.data);
    return validatePayload(o.data, { verifyHash: false });
  };
  const w0 = f.S.wallets[0];
  let r = bad((d) => d.transactions.push(tx(f, { name: 'x'.repeat(5000), walletId: w0.id })));
  s.check('oversized string rejected', r.rejected.length === 1 && r.data.transactions.length === 0, JSON.stringify(r.rejected));
  r = bad((d) => d.transactions.push(tx(f, { amount: '120', walletId: w0.id })));
  s.check('wrong type rejected', r.rejected.length === 1);
  r = bad((d) => d.transactions.push(tx(f, { id: 'not-a-uuid' })));
  s.check('bad UUID rejected', r.rejected.length === 1);
  r = bad((d) => d.transactions.push(tx(f, { amount: 1e300 })));
  s.check('huge number rejected', r.rejected.length === 1);
  r = bad((d) => d.transactions.push(tx(f, { amount: -500 })));
  s.check('negative amount rejected', r.rejected.length === 1);
  r = bad((d) => d.transactions.push(tx(f, { date: '2026-13-45' })));
  s.check('invalid date rejected', r.rejected.length === 1);
  r = bad((d) => (d.wallets[0].color = 'red; background:url(x)'));
  s.check('bad color rejected', r.rejected.length === 1);
  r = bad((d) => (d.categories[0].iconKey = '<script>'));
  s.check('unknown icon rejected', r.rejected.length === 1);
  r = bad((d) => d.transactions.push(tx(f, { name: 'ok\u202egnp.exe', walletId: w0.id, categoryId: f.S.categories[0].id })));
  s.check('bidi override stripped', r.data.transactions.length === 1 && !r.data.transactions[0].name.includes('\u202e'));
  r = bad((d) => d.transactions.push(tx(f, { walletId: uuid(), categoryId: uuid() })));
  s.check('unknown foreign keys mapped to null / Other', r.data.transactions.length === 1 && r.data.transactions[0].walletId === null && r.data.transactions[0].categoryId !== null);
  r = bad((d) => (d.transactions = 'nope'));
  s.check('non-array store rejected', r.fatal || r.rejected.length >= 1);
  const newer = JSON.parse(JSON.stringify(base0));
  newer.schemaVersion = SCHEMA_VERSION + 1;
  const rn = await parseBackupText(JSON.stringify(newer));
  s.check('newer schemaVersion refused', rn.ok === false && /newer/i.test(rn.error));
  const signed = await finalizeExport(JSON.parse(JSON.stringify(base0.data)));
  const tampered = JSON.parse(JSON.stringify(signed));
  tampered.data.wallets[0].startingBalance = 999999999;
  const rt = await parseBackupText(JSON.stringify(tampered));
  const rgood = await parseBackupText(JSON.stringify(signed));
  s.check('untampered signed file accepted', rgood.ok, rgood.error);
  s.check('hash mismatch detected', rt.ok === false && /checksum/i.test(rt.error));
  return s;
}

// ---------- receipt / ask ----------
function receiptSuite() {
  const s = new Suite('Receipt extraction');
  const r = extractReceipt('JOLLIBEE BGC\nOR# 12345\n12/03/2026 12:31\n1 Chickenjoy 99.00\n1 Coke 45.00\nSUBTOTAL 144.00\nVAT 15.43\nTOTAL 144.00\nCASH 200.00\nCHANGE 56.00', '2026-12-04');
  s.equal('total near TOTAL', r.amount, 14400);
  s.equal('merchant first meaningful line', r.merchant, 'Jollibee Bgc');
  s.equal('date', r.date, '2026-12-03');
  const r2 = extractReceipt('7-ELEVEN\nitem 35.00\nitem 1,250.50\n', '2026-12-04');
  s.equal('largest amount fallback', r2.amount, 125050);
  return s;
}

function askSuite() {
  const s = new Suite('Ask FinPlan');
  const f = fixture();
  f.S.transactions.push(tx(f, { amount: 18500, categoryId: f.cat('Meals').id, walletId: f.wal('GCash').id, name: 'Lunch', date: '2026-12-04' }));
  const b = walletBalances(f.S);
  const a = answerQuestion('how much did I spend on food this month', { S: f.S, balances: b, today: '2026-12-04' });
  s.check('spend by category', a && /185/.test(a.text), a && a.text);
  const a2 = answerQuestion('bdo balance', { S: f.S, balances: b, today: '2026-12-04' });
  s.check('wallet balance', a2 && /9,600/.test(a2.text), a2 && a2.text);
  const a3 = answerQuestion('can I afford 5000 on dec 20', { S: f.S, balances: b, today: '2026-12-04' });
  s.check('afford check', a3 && /(Yes|No)/.test(a3.text), a3 && a3.text);
  return s;
}

// ---------- emoji + CSP ----------
const EMOJI_RE = /[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u{FE0F}\u{200D}\u{20E3}]/u;

export function findEmoji(text) {
  const lines = text.split('\n');
  const hits = [];
  for (let i = 0; i < lines.length; i++) if (EMOJI_RE.test(lines[i])) hits.push(i + 1);
  return hits;
}

async function emojiSuite(env) {
  const s = new Suite('Emoji scan');
  const seedHits = seedStrings().filter((x) => EMOJI_RE.test(x));
  s.check('seed data has no emoji', seedHits.length === 0, seedHits.join(', '));
  s.check('scanner detects emoji (self-test)', EMOJI_RE.test('ok \u{1F600}') && EMOJI_RE.test(String.fromCodePoint(0x2764, 0xfe0f)));
  const files = await appFiles(env);
  s.check('precache list includes all modules', files.includes('modules/ui/entry.js') && files.includes('tests/diagnostics.js'));
  for (const p of files) {
    let text;
    try {
      text = await env.readText(p);
    } catch (e) {
      s.check(p, false, 'could not read');
      continue;
    }
    const hits = findEmoji(text);
    s.check(p, hits.length === 0, 'emoji on lines ' + hits.join(', '));
  }
  return s;
}

export function cspCheck(html) {
  const problems = [];
  const lower = html.toLowerCase();
  // scripts must have src and no body
  let i = 0;
  while ((i = lower.indexOf('<script', i)) !== -1) {
    const end = lower.indexOf('>', i);
    const tag = lower.slice(i, end + 1);
    const close = lower.indexOf('</script>', end);
    if (!/\ssrc\s*=/.test(tag)) problems.push('inline <script> at ' + i);
    else if (close !== -1 && lower.slice(end + 1, close).trim() !== '') problems.push('script with body at ' + i);
    i = end + 1;
  }
  if (lower.includes('<style')) problems.push('inline <style> element');
  // attributes: style= and on*=
  const tagRe = /<[a-z][^>]*>/g;
  let m;
  while ((m = tagRe.exec(lower))) {
    const tag = m[0];
    if (/\sstyle\s*=/.test(tag)) problems.push('style attribute: ' + tag.slice(0, 60));
    if (/\son[a-z]+\s*=/.test(tag)) problems.push('inline handler: ' + tag.slice(0, 60));
    if (/javascript:/.test(tag)) problems.push('javascript: URL');
  }
  const cspIdx = lower.indexOf('content-security-policy');
  if (cspIdx === -1) problems.push('CSP meta missing');
  else {
    const metaEnd = lower.indexOf('>', cspIdx);
    const meta = lower.slice(cspIdx, metaEnd);
    if (meta.includes('unsafe-inline')) problems.push("CSP has 'unsafe-inline'");
    if (meta.includes("'unsafe-eval'")) problems.push("CSP has 'unsafe-eval'");
    for (const d of ["default-src 'none'", "script-src 'self' 'wasm-unsafe-eval'", "style-src 'self'", "object-src 'none'", "base-uri 'none'", "form-action 'none'"]) if (!meta.includes(d)) problems.push('CSP missing ' + d);
  }
  return problems;
}

async function cspSuite(env) {
  const s = new Suite('CSP check');
  const html = await env.readText('index.html');
  const p = cspCheck(html);
  s.check('index.html has no inline scripts, handlers or styles; CSP strict', p.length === 0, p.join('; '));
  s.check('checker self-test catches inline handler', cspCheck('<meta http-equiv="Content-Security-Policy" content="x"><div onclick="x()">').length > 0);
  // JS sources must not use dangerous sinks
  const sinks = ['inner' + 'HTML', 'outer' + 'HTML', 'insertAdjacent' + 'HTML', 'document.' + 'write', 'eval' + '(', 'new ' + 'Function', 'getUser' + 'Media', 'local' + 'Storage', 'document.' + 'cookie', 'Notification.' + 'request', 'geo' + 'location', 'clipboard.' + 'read'];
  for (const p2 of (await appFiles(env)).filter((x) => x.endsWith('.js'))) {
    const t = await env.readText(p2);
    const hits = sinks.filter((k) => t.includes(k));
    s.check(p2 + ' has no dangerous sinks or permission APIs', hits.length === 0, hits.join(', '));
  }
  return s;
}

// ---------- round trip ----------
async function roundTripSuite(env) {
  const s = new Suite('Export / import round trip');
  if (!env.createTempDB) {
    s.check('IndexedDB available', false, 'skipped: no IndexedDB in this environment');
    return s;
  }
  const { exportAll, importIntoDB } = await import('../modules/importexport.js');
  const { seedDemo } = await import('../modules/data.js');
  const src = await env.createTempDB();
  const dst = await env.createTempDB();
  const dst2 = await env.createTempDB();
  try {
    await seedDemo(src);
    const exp = await exportAll(src, { includeAttachments: true, appVersion: 'diag' });
    const text = serializeExport(exp);
    const parsed = await parseBackupText(text);
    s.check('json parses and validates', parsed.ok, parsed.error);
    const rep = await importIntoDB(dst, parsed.validated, 'replace', { skipBackup: true });
    const exp2 = await exportAll(dst, { includeAttachments: true, appVersion: 'diag' });
    s.equal('json counts match', exp2.counts, exp.counts);
    s.equal('json totals match', exp2.totals, exp.totals);
    s.check('json import report', rep.added > 0, JSON.stringify(rep));
    const pw = 'correct horse battery';
    const encBytes = await encryptBackup(new TextEncoder().encode(text), pw);
    let wrongOk = false;
    try {
      await decryptBackup(encBytes, 'wrong password!!');
    } catch (e) {
      wrongOk = e instanceof DecryptError && e.message === 'Wrong password or corrupted file';
    }
    s.check('.finplan wrong password gives generic error', wrongOk);
    const tamperedBytes = encBytes.slice();
    tamperedBytes[20] ^= 1;
    let tamperOk = false;
    try {
      await decryptBackup(tamperedBytes, pw);
    } catch (e) {
      tamperOk = e instanceof DecryptError;
    }
    s.check('.finplan tampered header rejected', tamperOk);
    const plain = await decryptBackup(encBytes, pw);
    const parsed2 = await parseBackupText(new TextDecoder().decode(plain));
    s.check('.finplan decrypts and validates', parsed2.ok, parsed2.error);
    await importIntoDB(dst2, parsed2.validated, 'replace', { skipBackup: true });
    const exp3 = await exportAll(dst2, { includeAttachments: true, appVersion: 'diag' });
    s.equal('.finplan counts match', exp3.counts, exp.counts);
    s.equal('.finplan totals match', exp3.totals, exp.totals);
    // merge is idempotent
    const rep2 = await importIntoDB(dst, parsed.validated, 'merge', { skipBackup: true });
    s.check('merge of identical data adds nothing', rep2.added === 0 && rep2.updated === 0, JSON.stringify(rep2));
    s.check('sha256 known vector', (await sha256Hex('abc')) === 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  } finally {
    await env.deleteTempDB(src);
    await env.deleteTempDB(dst);
    await env.deleteTempDB(dst2);
  }
  return s;
}

export async function runAll(env) {
  const suites = [];
  const runners = [parserSuite, moneySuite, paydaySuite, dateSuite, csvSuite, maliciousSuite, receiptSuite, askSuite, emojiSuite, cspSuite, roundTripSuite];
  for (const r of runners) {
    try {
      suites.push(await r(env));
    } catch (e) {
      const s = new Suite(r.name);
      s.check('suite crashed', false, (e && e.stack) || String(e));
      suites.push(s);
    }
  }
  const total = suites.reduce((n, s) => n + s.results.length, 0);
  const passed = suites.reduce((n, s) => n + s.results.filter((x) => x.pass).length, 0);
  return { suites, total, passed };
}
