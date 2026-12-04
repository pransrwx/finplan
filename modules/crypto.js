// WebCrypto helpers: hashing, base64, gzip, encrypted backups, PIN hashing.

export const PBKDF2_ITERATIONS = 600000;
const MAGIC = 'FINPLAN1';
const enc = new TextEncoder();
const dec = new TextDecoder('utf-8', { fatal: false });

export function hasSubtle() {
  return typeof crypto !== 'undefined' && !!crypto.subtle && typeof crypto.getRandomValues === 'function';
}

export function uuid() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
}

export function toBytes(x) {
  if (typeof x === 'string') return enc.encode(x);
  if (x instanceof Uint8Array) return x;
  if (x instanceof ArrayBuffer) return new Uint8Array(x);
  if (ArrayBuffer.isView(x)) return new Uint8Array(x.buffer, x.byteOffset, x.byteLength);
  throw new TypeError('bytes expected');
}

export function bytesToText(b) {
  return dec.decode(toBytes(b));
}

export async function sha256Hex(x) {
  const h = await crypto.subtle.digest('SHA-256', toBytes(x));
  return Array.from(new Uint8Array(h), (b) => b.toString(16).padStart(2, '0')).join('');
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_REV = (() => {
  const m = new Int16Array(128).fill(-1);
  for (let i = 0; i < 64; i++) m[B64.charCodeAt(i)] = i;
  return m;
})();

export function b64encode(x) {
  const b = toBytes(x);
  let out = '';
  let i = 0;
  const parts = [];
  for (; i + 2 < b.length; i += 3) {
    const n = (b[i] << 16) | (b[i + 1] << 8) | b[i + 2];
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + B64[(n >> 6) & 63] + B64[n & 63];
    if (out.length > 65536) {
      parts.push(out);
      out = '';
    }
  }
  const rem = b.length - i;
  if (rem === 1) {
    const n = b[i] << 16;
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + '==';
  } else if (rem === 2) {
    const n = (b[i] << 16) | (b[i + 1] << 8);
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + B64[(n >> 6) & 63] + '=';
  }
  parts.push(out);
  return parts.join('');
}

// Strict base64 decoder; returns Uint8Array or null when invalid.
export function b64decode(s, maxBytes = 64 * 1024 * 1024) {
  if (typeof s !== 'string' || s.length % 4 !== 0) return null;
  let pad = 0;
  if (s.endsWith('==')) pad = 2;
  else if (s.endsWith('=')) pad = 1;
  const len = (s.length / 4) * 3 - pad;
  if (len > maxBytes) return null;
  const out = new Uint8Array(len);
  let o = 0;
  for (let i = 0; i < s.length; i += 4) {
    let n = 0;
    for (let j = 0; j < 4; j++) {
      const c = s.charCodeAt(i + j);
      let v;
      if (c === 61 && i + j >= s.length - pad) v = 0;
      else {
        v = c < 128 ? B64_REV[c] : -1;
        if (v < 0) return null;
      }
      n = (n << 6) | v;
    }
    if (o < len) out[o++] = (n >> 16) & 255;
    if (o < len) out[o++] = (n >> 8) & 255;
    if (o < len) out[o++] = n & 255;
  }
  return out;
}

export function hasCompression() {
  return typeof CompressionStream === 'function' && typeof DecompressionStream === 'function';
}

async function streamThrough(bytes, stream) {
  const res = new Response(new Blob([toBytes(bytes)]).stream().pipeThrough(stream));
  return new Uint8Array(await res.arrayBuffer());
}

export async function gzip(bytes) {
  return streamThrough(bytes, new CompressionStream('gzip'));
}

export async function gunzip(bytes) {
  return streamThrough(bytes, new DecompressionStream('gzip'));
}

export function randomBytes(n) {
  return crypto.getRandomValues(new Uint8Array(n));
}

async function deriveKey(password, salt, iterations) {
  const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

// Encrypted backup file layout:
//   "FINPLAN1" (8 bytes ASCII) | header length (uint32 big endian) | header JSON (UTF-8) | AES-GCM ciphertext
// The header JSON bytes are the AAD, so any change to the header fails authentication.
export async function encryptBackup(plainBytes, password, { iterations = PBKDF2_ITERATIONS } = {}) {
  if (typeof password !== 'string' || password.length < 10) throw new Error('Password must be at least 10 characters');
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  let payload = toBytes(plainBytes);
  let compression = 'none';
  if (hasCompression()) {
    payload = await gzip(payload);
    compression = 'gzip';
  }
  const header = {
    format: 'finplan-encrypted',
    formatVersion: 1,
    kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations, salt: b64encode(salt) },
    cipher: 'AES-GCM',
    iv: b64encode(iv),
    compression,
  };
  const headerBytes = enc.encode(JSON.stringify(header));
  const key = await deriveKey(password, salt, iterations);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: headerBytes, tagLength: 128 }, key, payload));
  const out = new Uint8Array(8 + 4 + headerBytes.length + ct.length);
  out.set(enc.encode(MAGIC), 0);
  new DataView(out.buffer).setUint32(8, headerBytes.length, false);
  out.set(headerBytes, 12);
  out.set(ct, 12 + headerBytes.length);
  return out;
}

export function isEncryptedBackup(bytes) {
  const b = toBytes(bytes);
  if (b.length < 12) return false;
  for (let i = 0; i < 8; i++) if (b[i] !== MAGIC.charCodeAt(i)) return false;
  return true;
}

export class DecryptError extends Error {
  constructor() {
    super('Wrong password or corrupted file');
    this.name = 'DecryptError';
  }
}

export async function decryptBackup(bytes, password) {
  try {
    const b = toBytes(bytes);
    if (!isEncryptedBackup(b)) throw new Error('magic');
    const hlen = new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(8, false);
    if (hlen < 2 || hlen > 4096 || 12 + hlen >= b.length) throw new Error('header');
    const headerBytes = b.slice(12, 12 + hlen);
    const header = JSON.parse(bytesToText(headerBytes));
    if (!header || header.format !== 'finplan-encrypted' || header.formatVersion !== 1) throw new Error('format');
    const k = header.kdf || {};
    if (k.name !== 'PBKDF2' || k.hash !== 'SHA-256') throw new Error('kdf');
    if (!Number.isSafeInteger(k.iterations) || k.iterations < 100000 || k.iterations > 5000000) throw new Error('iterations');
    const salt = b64decode(k.salt, 64);
    const iv = b64decode(header.iv, 64);
    if (!salt || salt.length !== 16 || !iv || iv.length !== 12) throw new Error('params');
    if (header.compression !== 'gzip' && header.compression !== 'none') throw new Error('compression');
    const key = await deriveKey(String(password), salt, k.iterations);
    const pt = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: headerBytes, tagLength: 128 }, key, b.slice(12 + hlen)));
    if (header.compression === 'gzip') {
      if (!hasCompression()) throw new Error('This device cannot decompress the file');
      return await gunzip(pt);
    }
    return pt;
  } catch (e) {
    throw new DecryptError();
  }
}

export function passwordStrength(pw) {
  if (typeof pw !== 'string' || pw.length < 10) return { ok: false, label: 'Too short (min 10 characters)', score: 0 };
  let classes = 0;
  if (/[a-z]/.test(pw)) classes++;
  if (/[A-Z]/.test(pw)) classes++;
  if (/[0-9]/.test(pw)) classes++;
  if (/[^A-Za-z0-9]/.test(pw)) classes++;
  const unique = new Set(pw).size;
  let score = 1;
  if (pw.length >= 14) score++;
  if (classes >= 3) score++;
  if (pw.length >= 20 || (pw.length >= 16 && classes >= 3)) score++;
  if (unique < 5) score = 1;
  const labels = ['', 'Fair', 'Good', 'Strong', 'Very strong'];
  return { ok: true, label: labels[score], score };
}

// ---------- PIN ----------
export async function hashPin(pin, saltB64 = null, iterations = PBKDF2_ITERATIONS) {
  const salt = saltB64 ? b64decode(saltB64, 64) : randomBytes(16);
  const base = await crypto.subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, base, 256);
  return { salt: b64encode(salt), hash: b64encode(new Uint8Array(bits)), iterations };
}

export async function verifyPin(pin, record) {
  if (!record || !record.salt || !record.hash) return false;
  const r = await hashPin(pin, record.salt, record.iterations || PBKDF2_ITERATIONS);
  // constant-time-ish comparison
  const a = r.hash;
  const b = record.hash;
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
