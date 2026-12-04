// Global error handling. Details stay in an on-device log (max 200, no financial values). Nothing is sent anywhere.
import { app } from './data.js';
import { toast } from './ui/dom.js';

const MAX = 200;
let memoryLog = [];
let lastToastAt = 0;

// Remove anything that could be a financial value or personal text: digits become #, strings are clipped.
export function scrub(s) {
  return String(s || '')
    .replace(/\d+/g, '#')
    .replace(/"[^"]{0,200}"/g, '"..."')
    .slice(0, 300);
}

function frame(e) {
  const st = e && e.stack ? String(e.stack).split('\n') : [];
  for (const line of st) {
    const m = line.match(/([a-z0-9_-]+\.js)/i);
    if (m) return m[1];
  }
  return '';
}

export async function logError(source, e) {
  const entry = { at: Date.now(), source: scrub(source).slice(0, 40), name: scrub((e && e.name) || 'Error').slice(0, 40), message: scrub(e && e.message ? e.message : e), where: frame(e) };
  try {
    console.error('[FinPlan]', source, e);
  } catch {
    /* ignore */
  }
  memoryLog.push(entry);
  if (memoryLog.length > MAX) memoryLog = memoryLog.slice(-MAX);
  try {
    if (app.db) {
      const cur = (await app.db.getSetting('errorLog', [])) || [];
      cur.push(entry);
      await app.db.setSetting('errorLog', cur.slice(-MAX));
    }
  } catch {
    /* storage unavailable */
  }
}

export async function getErrorLog() {
  try {
    if (app.db) return (await app.db.getSetting('errorLog', [])) || [];
  } catch {
    /* ignore */
  }
  return memoryLog;
}

export async function clearErrorLog() {
  memoryLog = [];
  if (app.db) await app.db.setSetting('errorLog', []);
}

export function friendlyMessage(e) {
  if (e && e.name === 'ValidationError') return e.message;
  if (e && e.name === 'DBError') return e.message;
  if (e && e.name === 'QuotaExceededError') return 'Storage is full. Delete old backups or attachments.';
  return 'Something went wrong. Your data is safe. Please try again.';
}

function notify(e) {
  const now = Date.now();
  if (now - lastToastAt < 3000) return;
  lastToastAt = now;
  toast(friendlyMessage(e), { kind: 'error' });
}

export function installErrorHandlers() {
  window.addEventListener('error', (ev) => {
    logError('error', ev.error || ev.message);
    notify(ev.error);
  });
  window.addEventListener('unhandledrejection', (ev) => {
    logError('promise', ev.reason);
    notify(ev.reason);
  });
}

// Wrap an async UI action: shows a friendly toast on failure.
export function guard(fn) {
  return async (...args) => {
    try {
      return await fn(...args);
    } catch (e) {
      logError('action', e);
      toast(friendlyMessage(e), { kind: 'error' });
      return undefined;
    }
  };
}
