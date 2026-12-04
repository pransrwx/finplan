// Money helpers. All amounts are integer centavos. Never floats for stored values.

export const MIN_CENTAVOS = 1;
export const MAX_CENTAVOS = 100000000 * 100; // 100,000,000 pesos

export function isValidAmount(c) {
  return Number.isSafeInteger(c) && c >= MIN_CENTAVOS && c <= MAX_CENTAVOS;
}

// Signed balance check (starting balances may be negative for credit wallets).
export function isValidSigned(c) {
  return Number.isSafeInteger(c) && c >= -MAX_CENTAVOS && c <= MAX_CENTAVOS;
}

function isDigit(ch) {
  return ch >= '0' && ch <= '9';
}

// Parse a user-entered amount string into centavos.
// Accepts: 120, 1,234, 1234.50, 1.2k, 30k, 13.7k, P120 forms with the peso sign or "php".
// Returns null when invalid. Linear-time scanner, no regex backtracking.
export function parseAmount(input, { allowZero = false } = {}) {
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) return null;
    input = String(input);
  }
  if (typeof input !== 'string') return null;
  let s = input.trim().toLowerCase();
  if (s.length === 0 || s.length > 32) return null;
  if (s.startsWith('\u20b1')) s = s.slice(1);
  else if (s.startsWith('php')) s = s.slice(3);
  s = s.trim();
  let mult = 1n;
  if (s.endsWith('k')) {
    mult = 1000n;
    s = s.slice(0, -1);
  }
  if (s.length === 0) return null;
  let intDigits = '';
  let fracDigits = '';
  let seenDot = false;
  let groupLen = -1; // digits since last comma; -1 = no comma seen
  let firstGroupLen = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (isDigit(ch)) {
      if (seenDot) fracDigits += ch;
      else {
        intDigits += ch;
        if (groupLen >= 0) groupLen++;
        else firstGroupLen++;
      }
    } else if (ch === ',') {
      if (seenDot) return null;
      if (groupLen === -1) {
        if (firstGroupLen < 1 || firstGroupLen > 3) return null;
      } else if (groupLen !== 3) return null;
      groupLen = 0;
    } else if (ch === '.') {
      if (seenDot) return null;
      seenDot = true;
    } else {
      return null;
    }
  }
  if (groupLen !== -1 && groupLen !== 3) return null;
  if (intDigits.length === 0 && fracDigits.length === 0) return null;
  if (seenDot && fracDigits.length === 0) return null;
  if (intDigits.length > 12 || fracDigits.length > 6) return null;
  const digits = BigInt((intDigits || '0') + fracDigits);
  const scale = 10n ** BigInt(fracDigits.length);
  const num = digits * 100n * mult;
  if (num % scale !== 0n) return null; // more precision than a centavo
  const c = num / scale;
  if (c > BigInt(MAX_CENTAVOS)) return null;
  const n = Number(c);
  if (allowZero && n === 0) return 0;
  return isValidAmount(n) ? n : null;
}

let fmt0 = null;
let fmt2 = null;
function nf(decimals) {
  if (decimals) {
    if (!fmt2) fmt2 = new Intl.NumberFormat('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return fmt2;
  }
  if (!fmt0) fmt0 = new Intl.NumberFormat('en-PH', { minimumFractionDigits: 0, maximumFractionDigits: 0 });
  return fmt0;
}

// Format centavos as pesos: "P1,234" (peso sign). decimals only for investments.
export function formatMoney(centavos, { decimals = false, sign = false } = {}) {
  if (!Number.isFinite(centavos)) return '\u20b10';
  const neg = centavos < 0;
  const abs = Math.abs(centavos);
  const body = decimals ? nf(true).format(abs / 100) : nf(false).format(Math.round(abs / 100));
  const prefix = neg ? '\u2212' : sign && centavos > 0 ? '+' : '';
  return prefix + '\u20b1' + body;
}

// Plain editable representation, e.g. 123450 -> "1234.50", 12000 -> "120"
export function centavosToInput(c) {
  if (!Number.isSafeInteger(c)) return '';
  const neg = c < 0;
  const a = Math.abs(c);
  const whole = Math.floor(a / 100);
  const frac = a % 100;
  return (neg ? '-' : '') + String(whole) + (frac ? '.' + String(frac).padStart(2, '0') : '');
}

export function sum(list, fn = (x) => x) {
  let t = 0;
  for (const x of list) t += fn(x);
  return t;
}

// ---------- Decimal strings for investments (quantity, prices) ----------
const DEC_SCALE = 100000000n; // 1e8

export function isDecimalString(s, { maxInt = 12, maxFrac = 8 } = {}) {
  if (typeof s !== 'string' || s.length === 0 || s.length > maxInt + maxFrac + 1) return false;
  let dot = -1;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '.') {
      if (dot !== -1 || i === 0 || i === s.length - 1) return false;
      dot = i;
    } else if (!isDigit(ch)) return false;
  }
  const intLen = dot === -1 ? s.length : dot;
  const fracLen = dot === -1 ? 0 : s.length - dot - 1;
  return intLen <= maxInt && fracLen <= maxFrac;
}

export function decToScaled(s) {
  if (!isDecimalString(s)) return null;
  const [i, f = ''] = s.split('.');
  return BigInt(i) * DEC_SCALE + BigInt((f + '00000000').slice(0, 8));
}

export function scaledToDec(b) {
  const neg = b < 0n;
  if (neg) b = -b;
  const i = b / DEC_SCALE;
  let f = (b % DEC_SCALE).toString().padStart(8, '0').replace(/0+$/, '');
  return (neg ? '-' : '') + i.toString() + (f ? '.' + f : '');
}

// quantity (decimal string) x price in pesos (decimal string) -> centavos (rounded)
export function holdingValueCentavos(quantity, pricePesos) {
  const q = decToScaled(quantity);
  const p = decToScaled(pricePesos);
  if (q === null || p === null) return 0;
  // q*p has scale 1e16; centavos = q*p*100 / 1e16
  const prod = q * p * 100n;
  const div = DEC_SCALE * DEC_SCALE;
  const c = (prod + div / 2n) / div;
  const n = Number(c);
  return Number.isSafeInteger(n) ? n : 0;
}

// Converts a price number from an API to a validated decimal string, or null.
export function priceNumberToDec(n) {
  if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0 || n > 1e9) return null;
  const s = n.toFixed(8).replace(/0+$/, '').replace(/\.$/, '');
  return isDecimalString(s) ? s : null;
}
