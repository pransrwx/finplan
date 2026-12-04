// Payday adjustments: absences, holiday pay and one-off changes to a single
// upcoming salary. Pure functions; money in integer centavos.

// Working days per year for a 5-day week (common Philippine payroll factor).
export const WORKDAYS_PER_YEAR = 261;

export const LINE_KINDS = ['absent', 'regular_holiday', 'special_holiday', 'other_add', 'other_deduct'];

// Default multipliers of the daily rate, per day (positive adds, negative deducts).
// regular_holiday: worked a regular holiday, paid 200%, so +100% on top of the usual day.
// special_holiday: worked a special non-working day, paid 130%, so +30%.
export const LINE_RATE = { absent: -1, regular_holiday: 1, special_holiday: 0.3 };

export const LINE_LABEL = {
  absent: 'Days absent',
  regular_holiday: 'Regular holidays worked (double pay)',
  special_holiday: 'Special holidays worked (+30%)',
  other_add: 'Other addition',
  other_deduct: 'Other deduction',
};

const PAYS_PER_YEAR = { daily: 261, weekly: 52, semimonthly: 24, monthly: 12, yearly: 1 };

// Estimated daily rate from the usual pay per payday.
export function defaultDailyRate(r) {
  if (!r || !Number.isSafeInteger(r.amount)) return 0;
  const n = PAYS_PER_YEAR[r.frequency] || 12;
  if (r.frequency === 'daily') return r.amount;
  return Math.round((r.amount * n) / WORKDAYS_PER_YEAR);
}

export function findAdjustment(r, date) {
  if (!r || !Array.isArray(r.adjustments)) return null;
  return r.adjustments.find((a) => a.date === date) || null;
}

// Amount for one occurrence: the adjusted amount if there is one, else the usual amount.
export function occurrenceAmount(r, date) {
  const a = findAdjustment(r, date);
  return a ? a.amount : r.amount;
}

function halfDayText(h) {
  return (h % 2 ? (h / 2).toFixed(1) : String(h / 2)) + (h === 2 ? ' day' : ' days');
}

// counts: { absent, regular_holiday, special_holiday } in half days (integers);
// other: { add, deduct } in centavos.
// Returns { amount, lines, note } where amount never goes below 0.
export function computeAdjusted(base, dailyRate, counts = {}, other = {}) {
  const lines = [];
  let total = base;
  for (const kind of ['absent', 'regular_holiday', 'special_holiday']) {
    const hd = Math.max(0, Math.min(124, Math.floor(counts[kind] || 0)));
    if (!hd) continue;
    const delta = Math.round((LINE_RATE[kind] * dailyRate * hd) / 2);
    total += delta;
    lines.push({ kind, halfDays: hd, amount: Math.abs(delta) });
  }
  const add = Math.max(0, Math.floor(other.add || 0));
  const deduct = Math.max(0, Math.floor(other.deduct || 0));
  if (add) {
    total += add;
    lines.push({ kind: 'other_add', halfDays: 0, amount: add });
  }
  if (deduct) {
    total -= deduct;
    lines.push({ kind: 'other_deduct', halfDays: 0, amount: deduct });
  }
  const parts = lines.map((l) => {
    if (l.kind === 'absent') return halfDayText(l.halfDays) + ' absent';
    if (l.kind === 'regular_holiday') return halfDayText(l.halfDays) + ' regular holiday';
    if (l.kind === 'special_holiday') return halfDayText(l.halfDays) + ' special holiday';
    return l.kind === 'other_add' ? 'addition' : 'deduction';
  });
  return { amount: Math.max(0, total), lines, note: parts.join(', ') };
}

// Upsert or remove the adjustment for `date`, and drop ones already posted.
export function withAdjustment(r, date, adj) {
  const keep = (r.adjustments || []).filter((a) => a.date !== date && (!r.lastPostedDate || a.date > r.lastPostedDate));
  if (adj) keep.push({ date, amount: adj.amount, note: adj.note || '', lines: adj.lines || [] });
  keep.sort((a, b) => (a.date < b.date ? -1 : 1));
  return keep.slice(0, 24);
}

export function pruneAdjustments(r, postedThrough) {
  return (r.adjustments || []).filter((a) => a.date > postedThrough);
}
