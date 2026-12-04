// Default (Philippines) seed data. No emojis: categories use iconKey + color.
import { uuid } from './crypto.js';

export const SEED_START_DATE = '2026-12-03';

export const WALLET_TEMPLATES = [
  { template: 'BDO', kind: 'bank', color: '#1E3A8A', iconKey: 'bank', aliases: ['bdo'] },
  { template: 'BPI', kind: 'bank', color: '#B91C1C', iconKey: 'bank', aliases: ['bpi'] },
  { template: 'Metrobank', kind: 'bank', color: '#1D4ED8', iconKey: 'bank', aliases: ['metrobank', 'metro'] },
  { template: 'Chinabank', kind: 'bank', color: '#9F1239', iconKey: 'bank', aliases: ['chinabank', 'china bank', 'cbc'] },
  { template: 'Security Bank', kind: 'bank', color: '#15803D', iconKey: 'bank', aliases: ['security bank', 'secbank'] },
  { template: 'UnionBank', kind: 'bank', color: '#C2410C', iconKey: 'bank', aliases: ['unionbank', 'ub'] },
  { template: 'Landbank', kind: 'bank', color: '#166534', iconKey: 'bank', aliases: ['landbank', 'lbp'] },
  { template: 'PNB', kind: 'bank', color: '#1E40AF', iconKey: 'bank', aliases: ['pnb'] },
  { template: 'RCBC', kind: 'bank', color: '#1E3A8A', iconKey: 'bank', aliases: ['rcbc'] },
  { template: 'MariBank', kind: 'bank', color: '#EA580C', iconKey: 'bank', aliases: ['maribank', 'mari'] },
  { template: 'Maya', kind: 'ewallet', color: '#047857', iconKey: 'phone', aliases: ['maya', 'paymaya'] },
  { template: 'GoTyme', kind: 'bank', color: '#0E7490', iconKey: 'bank', aliases: ['gotyme', 'go tyme'] },
  { template: 'Tonik', kind: 'bank', color: '#6D28D9', iconKey: 'bank', aliases: ['tonik'] },
  { template: 'SeaBank', kind: 'bank', color: '#C2410C', iconKey: 'bank', aliases: ['seabank'] },
  { template: 'GCash', kind: 'ewallet', color: '#2563EB', iconKey: 'phone', aliases: ['gcash', 'gc'] },
  { template: 'Cash', kind: 'cash', color: '#16A34A', iconKey: 'cash', aliases: ['cash'] },
  { template: 'Credit card', kind: 'credit', color: '#DC2626', iconKey: 'card', aliases: ['credit card', 'cc'] },
  { template: 'Investments', kind: 'investment', color: '#7C3AED', iconKey: 'trending-up', aliases: ['investments'] },
];

export const SEED_WALLETS = [
  { template: 'BDO', balance: 960000 },
  { template: 'MariBank', balance: 490000 },
  { template: 'Cash', balance: 125000 },
  { template: 'GCash', balance: 0 },
  { template: 'Chinabank', balance: 0 },
];

const P = 100; // centavos per peso

export const SEED_CATEGORIES = [
  {
    name: 'Food', iconKey: 'food', color: '#EA580C', monthlyBudget: 12000 * P, dailyCap: 400 * P,
    keywords: ['food', 'coffee', 'snack', 'drink', 'milk tea', 'lunch', 'dinner', 'breakfast'],
    subs: [
      { name: 'Meals', iconKey: 'food', color: '#EA580C', keywords: ['meal', 'lunch', 'dinner', 'breakfast'] },
      { name: 'Coffee & drinks', iconKey: 'droplet', color: '#B45309', keywords: ['coffee', 'drink', 'milk tea'] },
      { name: 'Snacks', iconKey: 'gift', color: '#D97706', keywords: ['snack'] },
    ],
  },
  { name: 'Transport', iconKey: 'bus', color: '#0891B2', keywords: ['moveit', 'indrive', 'grab', 'angkas', 'jeep', 'taxi', 'fare'] },
  { name: 'Load & internet', iconKey: 'wifi', color: '#4F46E5', monthlyBudget: 800 * P, keywords: ['load', 'internet', 'wifi', 'data'] },
  { name: 'Laundry', iconKey: 'shirt', color: '#0284C7', monthlyBudget: 1040 * P, keywords: ['laundry'] },
  { name: 'Toiletries', iconKey: 'droplet', color: '#0D9488', monthlyBudget: 250 * P, keywords: ['watsons', 'shampoo', 'soap'] },
  { name: 'Subscriptions', iconKey: 'repeat', color: '#7C3AED', keywords: ['claude', 'yt premium', 'youtube', 'spotify', 'netflix', 'htb'] },
  { name: 'Rent', iconKey: 'house', color: '#78716C', keywords: ['rent'] },
  { name: 'Fun & Shopping', iconKey: 'sparkle', color: '#DB2777', monthlyBudget: 610 * P, keywords: ['shopee', 'lazada', 'uniqlo', 'badminton', 'pickleball', 'photobooth'] },
  { name: 'Health', iconKey: 'heart', color: '#E11D48', keywords: ['health', 'medicine', 'doctor', 'pharmacy'] },
  { name: 'One-off', iconKey: 'box', color: '#57534E', keywords: [] },
  { name: 'Other', iconKey: 'more', color: '#78716C', keywords: [], other: true },
];

export const SEED_INCOME_CATEGORIES = [
  { name: 'Salary', iconKey: 'briefcase', color: '#0891B2', keywords: ['salary', 'sahod', 'payroll'] },
  { name: '13th month', iconKey: 'gift', color: '#1D4ED8', keywords: ['13th month', 'bonus'] },
  { name: 'Refund', iconKey: 'undo', color: '#0369A1', keywords: ['refund'] },
  { name: 'Other income', iconKey: 'more', color: '#1E40AF', keywords: [], other: true },
];

export const SEED_GOALS = [
  { name: 'Emergency fund', target: 48420 * P, targetDate: null },
  { name: 'Malaysia trip', target: 28000 * P, targetDate: '2027-07-01' },
  { name: 'Trip home', target: 4900 * P, targetDate: null },
  { name: 'Cert exam fund', target: 6000 * P, targetDate: null },
];

export function base(profileId, now) {
  return { id: uuid(), profileId, createdAt: now, updatedAt: now, deleted: false };
}

export function makeCategories(profileId, now) {
  const out = [];
  let order = 0;
  const push = (c, type, parentId = null) => {
    const rec = {
      ...base(profileId, now),
      name: c.name,
      parentId,
      keywords: c.keywords || [],
      iconKey: c.iconKey,
      color: c.color,
      monthlyBudget: c.monthlyBudget || 0,
      dailyCap: c.dailyCap || 0,
      rollover: false,
      type,
      order: order++,
    };
    out.push(rec);
    for (const s of c.subs || []) push(s, type, rec.id);
    return rec;
  };
  for (const c of SEED_CATEGORIES) push(c, 'expense');
  for (const c of SEED_INCOME_CATEGORIES) push(c, 'income');
  return out;
}

export function makeWallet(profileId, now, template, balance, order, name, startingDate = SEED_START_DATE) {
  const t = WALLET_TEMPLATES.find((x) => x.template === template) || WALLET_TEMPLATES.find((x) => x.template === 'Cash');
  return {
    ...base(profileId, now),
    name: name || t.template,
    kind: t.kind,
    template: t.template,
    startingBalance: t.kind === 'credit' ? -Math.abs(balance) : balance,
    startingDate,
    creditLimit: null,
    statementDay: null,
    dueDay: null,
    aliases: [...t.aliases],
    color: t.color,
    iconKey: t.iconKey,
    order,
    archived: false,
  };
}

export function makeGoals(profileId, now) {
  return SEED_GOALS.map((g, i) => ({ ...base(profileId, now), name: g.name, target: g.target, targetDate: g.targetDate, walletId: null, order: i }));
}

export function makeSalary(profileId, now, { walletId, categoryId, amount = 13690 * P, days = [5, 20], startDate = SEED_START_DATE }) {
  return {
    ...base(profileId, now),
    name: 'Salary',
    amount,
    type: 'income',
    walletId,
    toWalletId: null,
    categoryId,
    frequency: 'semimonthly',
    days,
    startDate,
    endDate: null,
    autoPost: false,
    reminderDaysBefore: 1,
    lastPostedDate: null,
  };
}

// All seed strings, for the emoji scan.
export function seedStrings() {
  const s = [];
  for (const t of WALLET_TEMPLATES) s.push(t.template, ...t.aliases);
  const walk = (c) => {
    s.push(c.name, ...(c.keywords || []));
    (c.subs || []).forEach(walk);
  };
  SEED_CATEGORIES.forEach(walk);
  SEED_INCOME_CATEGORIES.forEach(walk);
  SEED_GOALS.forEach((g) => s.push(g.name));
  s.push('Personal', 'Salary');
  return s;
}
