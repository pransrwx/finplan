// On-device automatic backups (IndexedDB "backups" store) and backup health.
import { exportAll, parseBackupText, importIntoDB } from './importexport.js';
import { gzip, gunzip, hasCompression, uuid, bytesToText } from './crypto.js';
import { today, diffDays, monthKey, weekday, dayKey } from './dates.js';

const enc = new TextEncoder();

export async function createBackup(db, kind) {
  const exp = await exportAll(db, { includeAttachments: false });
  let bytes = enc.encode(JSON.stringify(exp));
  let compressed = false;
  if (hasCompression()) {
    try {
      bytes = await gzip(bytes);
      compressed = true;
    } catch {
      compressed = false;
    }
  }
  const rec = {
    id: uuid(),
    profileId: null,
    createdAt: Date.now(),
    day: today(),
    kind,
    sizeBytes: bytes.byteLength,
    counts: exp.counts,
    totals: exp.totals,
    compressed,
    data: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  };
  await db.put('backups', rec);
  await applyRetention(db);
  return rec.id;
}

// Safe wrapper used for automatic backups: never throws, records status.
export async function autoBackup(db, kind) {
  try {
    const id = await createBackup(db, kind);
    await db.setSetting('backupStatus', { lastAutoAt: Date.now(), lastAutoDay: today(), ok: true });
    return id;
  } catch (e) {
    await db.setSetting('backupStatus', { lastAutoAt: Date.now(), lastAutoDay: today(), ok: false }).catch(() => {});
    throw e;
  }
}

export async function listBackups(db) {
  const all = await db.getAll('backups');
  return all.sort((a, b) => b.createdAt - a.createdAt);
}

export async function backupToText(rec) {
  const bytes = new Uint8Array(rec.data);
  return bytesToText(rec.compressed ? await gunzip(bytes) : bytes);
}

export async function readBackup(db, id) {
  const rec = await db.get('backups', id);
  if (!rec) return { ok: false, error: 'Backup not found' };
  const text = await backupToText(rec);
  const parsed = await parseBackupText(text);
  return { ...parsed, rec, text };
}

export async function restoreBackup(db, id) {
  const r = await readBackup(db, id);
  if (!r.ok) throw new Error(r.error);
  const pre = await createBackup(db, 'pre-restore');
  const rep = await importIntoDB(db, r.validated, 'replace', { skipBackup: true });
  return { ...rep, backupId: pre };
}

export function retentionPlan(backups, now = Date.now(), todayKey = today()) {
  const keep = new Set();
  const sorted = [...backups].sort((a, b) => b.createdAt - a.createdAt);
  const DAY = 86400000;
  // last 30 daily (distinct days)
  const days = new Set();
  for (const b of sorted) {
    if (b.kind !== 'auto-daily') continue;
    if (days.size < 30 && !days.has(b.day)) {
      days.add(b.day);
      keep.add(b.id);
    }
  }
  // one per month for 24 months (newest in each month)
  const months = new Set();
  const cutoffMonth = monthKey(dayKey(new Date(now - 731 * DAY)));
  for (const b of sorted) {
    const mk = monthKey(b.day || todayKey);
    if (mk < cutoffMonth || months.has(mk)) continue;
    if (b.kind === 'auto-daily' || b.kind === 'auto-count' || b.kind === 'manual') {
      months.add(mk);
      keep.add(b.id);
    }
  }
  let counts = 0;
  for (const b of sorted) {
    if (b.kind.startsWith('pre-') && now - b.createdAt <= 30 * DAY) keep.add(b.id);
    if (b.kind === 'manual') keep.add(b.id);
    if (b.kind === 'auto-count' && counts < 10 && now - b.createdAt <= 30 * DAY) {
      keep.add(b.id);
      counts++;
    }
  }
  return sorted.filter((b) => !keep.has(b.id)).map((b) => b.id);
}

export async function applyRetention(db) {
  const all = await db.getAll('backups');
  const drop = retentionPlan(all);
  if (drop.length) {
    await db.tx(['backups'], 'readwrite', (t) => {
      const os = t.objectStore('backups');
      for (const id of drop) os.delete(id);
    });
  }
  return drop.length;
}

export async function maybeDailyBackup(db) {
  const all = await db.getAll('backups');
  const t = today();
  if (all.some((b) => b.kind === 'auto-daily' && b.day === t)) return null;
  return autoBackup(db, 'auto-daily');
}

export async function noteTransactionChange(db, n = 1) {
  const c = ((await db.getSetting('editsSinceBackup', 0)) || 0) + n;
  if (c >= 25) {
    await db.setSetting('editsSinceBackup', 0);
    return autoBackup(db, 'auto-count');
  }
  await db.setSetting('editsSinceBackup', c);
  return null;
}

export function daysSince(ts, now = Date.now()) {
  if (!ts) return Infinity;
  return diffDays(dayKey(new Date(ts)), dayKey(new Date(now)));
}

// green: auto backup today and file export within 7 days; amber 8-14; red > 14, persistence denied or last auto failed.
export function backupHealth({ status, lastFileExportAt, onboardedAt, persisted, now = Date.now() }) {
  const reasons = [];
  const todayKey = dayKey(new Date(now));
  const exportAge = daysSince(lastFileExportAt || onboardedAt || now, now);
  let level = 'green';
  if (status && status.ok === false) {
    level = 'red';
    reasons.push('Last automatic backup failed');
  }
  if (persisted === false) {
    level = 'red';
    reasons.push('Storage is not persistent');
  }
  if (exportAge > 14) {
    level = 'red';
    reasons.push('No backup file saved in ' + (lastFileExportAt ? exportAge + ' days' : 'a while'));
  } else if (exportAge > 7) {
    if (level === 'green') level = 'amber';
    reasons.push('Backup file is ' + exportAge + ' days old');
  }
  if (!status || status.lastAutoDay !== todayKey) {
    if (level === 'green') level = 'amber';
    reasons.push('No automatic backup yet today');
  }
  if (!lastFileExportAt && level === 'green') {
    level = 'amber';
    reasons.push('No backup file saved yet');
  }
  return { level, reasons };
}

export function weeklyFileDue({ lastFileExportAt, now = Date.now() }) {
  const t = dayKey(new Date(now));
  const exportedToday = lastFileExportAt && dayKey(new Date(lastFileExportAt)) === t;
  if (exportedToday) return false;
  if (weekday(t) === 0) return true;
  return daysSince(lastFileExportAt, now) > 7;
}

export async function prepareBackupFile(db) {
  const exp = await exportAll(db, { includeAttachments: true });
  const text = JSON.stringify(exp);
  const name = 'finplan-backup-' + today() + '.json';
  return new File([text], name, { type: 'application/json' });
}
