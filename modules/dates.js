// Local-time day keys "YYYY-MM-DD". Never use toISOString() for day keys.

const pad2 = (n) => (n < 10 ? '0' : '') + n;

export function dayKey(d = new Date()) {
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
}

export function today() {
  return dayKey(new Date());
}

export function timeKey(d = new Date()) {
  return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
}

export function splitKey(k) {
  return [Number(k.slice(0, 4)), Number(k.slice(5, 7)), Number(k.slice(8, 10))];
}

export function fromParts(y, m, d) {
  return dayKey(new Date(y, m - 1, d));
}

export function isValidDayKey(k, min = '2000-01-01', max = '2100-12-31') {
  if (typeof k !== 'string' || k.length !== 10 || k[4] !== '-' || k[7] !== '-') return false;
  for (const i of [0, 1, 2, 3, 5, 6, 8, 9]) if (k[i] < '0' || k[i] > '9') return false;
  const [y, m, d] = splitKey(k);
  if (m < 1 || m > 12 || d < 1 || d > daysInMonth(y, m)) return false;
  return k >= min && k <= max;
}

export function isValidTime(t) {
  if (typeof t !== 'string' || t.length !== 5 || t[2] !== ':') return false;
  const h = Number(t.slice(0, 2));
  const m = Number(t.slice(3));
  return Number.isInteger(h) && Number.isInteger(m) && h >= 0 && h < 24 && m >= 0 && m < 60;
}

export function toDate(k) {
  const [y, m, d] = splitKey(k);
  return new Date(y, m - 1, d);
}

export function daysInMonth(y, m) {
  return new Date(y, m, 0).getDate();
}

export function addDays(k, n) {
  const [y, m, d] = splitKey(k);
  return dayKey(new Date(y, m - 1, d + n));
}

export function addMonths(k, n, dayOverride) {
  const [y, m, d] = splitKey(k);
  const target = new Date(y, m - 1 + n, 1);
  const ty = target.getFullYear();
  const tm = target.getMonth() + 1;
  const day = Math.min(dayOverride || d, daysInMonth(ty, tm));
  return fromParts(ty, tm, day);
}

// whole days from a to b (b - a), DST safe
export function diffDays(a, b) {
  const [y1, m1, d1] = splitKey(a);
  const [y2, m2, d2] = splitKey(b);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
}

export function monthKey(k) {
  return k.slice(0, 7);
}

export function startOfMonth(k) {
  return k.slice(0, 8) + '01';
}

export function endOfMonth(k) {
  const [y, m] = splitKey(k);
  return fromParts(y, m, daysInMonth(y, m));
}

export function weekday(k) {
  return toDate(k).getDay();
}

// Monday-start week
export function startOfWeek(k) {
  const wd = weekday(k);
  return addDays(k, -((wd + 6) % 7));
}

export const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
export const WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
export const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatDay(k, { weekday: wd = true, year = false } = {}) {
  const [y, m, d] = splitKey(k);
  let s = MONTHS_SHORT[m - 1] + ' ' + d;
  if (wd) s = WEEKDAYS_SHORT[weekday(k)] + ', ' + s;
  if (year) s += ', ' + y;
  return s;
}

export function formatMonth(mk) {
  const y = Number(mk.slice(0, 4));
  const m = Number(mk.slice(5, 7));
  return MONTHS_SHORT[m - 1] + ' ' + y;
}

export function relativeDay(k, ref = today()) {
  const d = diffDays(ref, k);
  if (d === 0) return 'Today';
  if (d === -1) return 'Yesterday';
  if (d === 1) return 'Tomorrow';
  return formatDay(k, { year: k.slice(0, 4) !== ref.slice(0, 4) });
}

// ---------- Recurrence ----------
// Returns occurrence day keys of a recurring rule within [from, to] inclusive.
export function occurrences(rule, from, to) {
  const out = [];
  if (!rule || !isValidDayKey(rule.startDate)) return out;
  let start = rule.startDate > from ? rule.startDate : from;
  let end = to;
  if (rule.endDate && rule.endDate < end) end = rule.endDate;
  if (start > end) return out;
  const days = Array.isArray(rule.days) ? rule.days : [];
  const sd = splitKey(rule.startDate);
  const LIMIT = 4000;
  switch (rule.frequency) {
    case 'daily': {
      for (let k = start; k <= end && out.length < LIMIT; k = addDays(k, 1)) out.push(k);
      break;
    }
    case 'weekly': {
      const wds = days.length ? days : [weekday(rule.startDate)];
      for (let k = start; k <= end && out.length < LIMIT; k = addDays(k, 1)) if (wds.includes(weekday(k))) out.push(k);
      break;
    }
    case 'semimonthly':
    case 'monthly': {
      const doms = days.length ? days : [sd[2]];
      const list = rule.frequency === 'monthly' ? [doms[0]] : doms.slice(0, 2);
      let [y, m] = splitKey(start);
      let guard = 0;
      while (guard++ < 1300) {
        const dim = daysInMonth(y, m);
        const ks = list.map((d) => fromParts(y, m, Math.min(d, dim))).sort();
        let past = false;
        for (const k of ks) {
          if (k > end) past = true;
          else if (k >= start && !out.includes(k)) out.push(k);
        }
        if (past || fromParts(y, m, 1) > end) break;
        m++;
        if (m > 12) {
          m = 1;
          y++;
        }
      }
      break;
    }
    case 'yearly': {
      let y = splitKey(start)[0];
      for (let g = 0; g < 120; g++, y++) {
        const k = fromParts(y, sd[1], Math.min(sd[2], daysInMonth(y, sd[1])));
        if (k > end) break;
        if (k >= start) out.push(k);
      }
      break;
    }
    default:
      break;
  }
  return out.sort();
}

export function nextOccurrence(rule, after) {
  const list = occurrences(rule, addDays(after, 1), addDays(after, 400));
  return list[0] || null;
}
