// Price providers for investments. The ONLY network request FinPlan can make is the optional
// CoinGecko fetch below. It is off by default and runs only when the user turns it on in Settings.
import { priceNumberToDec } from './money.js';
import { isPriceId } from './validate.js';

const COINGECKO = 'https://api.coingecko.com/api/v3/simple/price';
const TIMEOUT_MS = 10000;
const MAX_BYTES = 100000;

// Provider signature: async (ids: string[]) => Map<id, decimalString>
export async function coingeckoProvider(ids, { fetchImpl = fetch } = {}) {
  const clean = [...new Set(ids)].filter(isPriceId).slice(0, 50);
  if (!clean.length) return new Map();
  const url = COINGECKO + '?ids=' + encodeURIComponent(clean.join(',')) + '&vs_currencies=php';
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetchImpl(url, { method: 'GET', credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', redirect: 'error', mode: 'cors', signal: ctrl.signal });
    if (!res.ok) throw new Error('Price service error');
    const text = await res.text();
    if (text.length > MAX_BYTES) throw new Error('Unexpected response');
    let data;
    try {
      data = JSON.parse(text, (k, v) => (k === '__proto__' || k === 'constructor' || k === 'prototype' ? undefined : v));
    } catch {
      throw new Error('Unexpected response');
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Unexpected response');
    const out = new Map();
    for (const id of clean) {
      const entry = data[id];
      if (!entry || typeof entry !== 'object') continue;
      const dec = priceNumberToDec(entry.php);
      if (dec) out.set(id, dec);
    }
    return out;
  } finally {
    clearTimeout(timer);
  }
}

export const PROVIDERS = { CRYPTO: coingeckoProvider };

// Returns updated holding records (does not write). Keeps the last price on failure.
export async function refreshPrices(holdings, { enabled, provider = coingeckoProvider } = {}) {
  if (!enabled) return { updated: [], error: 'Crypto prices are off' };
  const crypto = holdings.filter((h) => !h.deleted && h.market === 'CRYPTO' && h.priceId);
  if (!crypto.length) return { updated: [], error: null };
  try {
    const prices = await provider(crypto.map((h) => h.priceId));
    const now = Date.now();
    const updated = [];
    for (const h of crypto) {
      const p = prices.get(h.priceId);
      if (p) updated.push({ ...h, lastPrice: p, lastPriceAt: now });
    }
    return { updated, error: null };
  } catch (e) {
    return { updated: [], error: e && e.name === 'AbortError' ? 'Price request timed out' : 'Could not get prices' };
  }
}
