// Pure receipt text extraction (OCR output -> draft fields). Never saves anything.
import { parseAmount } from './money.js';
import { parseDateFlexible } from './importexport.js';
import { cleanText } from './validate.js';
import { addDays } from './dates.js';

const AMOUNT_RE = /\d{1,3}(?:,\d{3})+\.\d{2}|\d+\.\d{2}/g;
const DATE_RE = /\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|[A-Za-z]{3,9}\.? \d{1,2},? \d{4}/;

const TOTAL_KEYS = [
  ['grand total', 3],
  ['amount due', 2],
  ['total due', 2],
  ['total amount', 2],
  ['total sales', 1],
  ['total', 1],
];
const NOT_TOTAL = ['subtotal', 'sub total', 'sub-total', 'total qty', 'total items', 'total item', 'items total', 'vatable', 'total discount'];
const SKIP_FALLBACK = ['cash', 'change', 'tendered', 'payment', 'vat', 'tin', 'gcash', 'card'];
const SKIP_MERCHANT = ['receipt', 'official', 'invoice', 'tin', 'vat reg', 'or#', 'or #', 'si#', 'min#', 'serial', 'date', 'cashier', 'welcome', 'thank'];

function amountsIn(line) {
  const out = [];
  const m = line.match(AMOUNT_RE);
  if (m) for (const s of m) {
    const a = parseAmount(s);
    if (a !== null) out.push(a);
  }
  return out;
}

function titleCase(s) {
  return s
    .toLowerCase()
    .split(' ')
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w))
    .join(' ');
}

export function extractReceipt(text, todayKey) {
  const lines = String(text || '')
    .slice(0, 4000)
    .split('\n')
    .map((l) => cleanText(l))
    .filter(Boolean);
  const lower = lines.map((l) => l.toLowerCase());
  // total
  let best = null;
  for (let i = 0; i < lines.length; i++) {
    const l = lower[i];
    if (NOT_TOTAL.some((k) => l.includes(k))) continue;
    for (const [k, prio] of TOTAL_KEYS) {
      if (!l.includes(k)) continue;
      let am = amountsIn(lines[i]);
      if (!am.length && lines[i + 1]) am = amountsIn(lines[i + 1]);
      if (am.length && (!best || prio > best.prio)) best = { amount: am[am.length - 1], prio };
      break;
    }
  }
  let amount = best ? best.amount : null;
  if (amount === null) {
    let max = 0;
    for (let i = 0; i < lines.length; i++) {
      if (SKIP_FALLBACK.some((k) => lower[i].includes(k))) continue;
      for (const a of amountsIn(lines[i])) if (a > max) max = a;
    }
    amount = max || null;
  }
  // merchant: first meaningful line
  let merchant = '';
  for (let i = 0; i < Math.min(lines.length, 8); i++) {
    const l = lower[i];
    let letters = 0;
    let digits = 0;
    for (const ch of l) {
      if (ch >= 'a' && ch <= 'z') letters++;
      else if (ch >= '0' && ch <= '9') digits++;
    }
    if (letters < 3 || digits > letters) continue;
    if (SKIP_MERCHANT.some((k) => l.includes(k))) continue;
    merchant = titleCase(lines[i]).slice(0, 80);
    break;
  }
  // date
  let date = null;
  for (const l of lines) {
    const m = l.match(DATE_RE);
    if (!m) continue;
    const d = parseDateFlexible(m[0], 'auto');
    if (d && (!todayKey || d <= addDays(todayKey, 1))) {
      date = d;
      break;
    }
  }
  return { amount, merchant, date };
}
