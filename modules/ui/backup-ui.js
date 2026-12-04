// Backup & Restore screen.
import { h, card, sectionTitle, button, money, openPage, confirmSheet, toast, formatBytes, shareOrDownload, emptyState, sheet } from './dom.js';
import { app, getSetting, loadProfile } from '../data.js';
import { listBackups, autoBackup, readBackup, restoreBackup, backupHealth, backupToText } from '../backup.js';
import { storageStatus, requestPersist } from '../db.js';
import { formatDay, dayKey } from '../dates.js';
import { guard } from '../errors.js';

const KIND_LABEL = { 'auto-daily': 'Daily', 'auto-count': 'After 25 edits', 'pre-import': 'Before import', 'pre-restore': 'Before restore', 'pre-migration': 'Before update', 'pre-delete': 'Before bulk delete', manual: 'Manual' };

function when(ts) {
  const d = new Date(ts);
  return formatDay(dayKey(d), { year: true }) + ', ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}

function txCount(b) {
  return (b.counts && b.counts.transactions) || 0;
}

export function previewText(v) {
  const c = v.counts;
  const t = v.totals;
  return c.transactions + ' transactions, ' + c.wallets + ' wallets, ' + c.categories + ' categories, ' + c.goals + ' goals. Income ' + money(t.income) + ', expenses ' + money(t.expense) + (v.dateRange && v.dateRange.min ? '. Dates ' + formatDay(v.dateRange.min, { weekday: false, year: true }) + ' to ' + formatDay(v.dateRange.max, { weekday: false, year: true }) : '') + '.';
}

export function openBackups() {
  openPage('Backup & Restore', (body, page) => {
    const head = card(sectionTitle('Status'));
    body.appendChild(head);
    const listBox = h('div', { class: 'form' });
    body.appendChild(
      card(
        h('p', { class: 'muted', text: 'FinPlan backs up automatically on this iPhone: on the first open each day, after every 25 changes, and before imports, restores, bulk deletes and updates. These backups live in the app, so also save a backup file to Files each week.' }),
        button('Back up now', guard(async () => {
          await autoBackup(app.db, 'manual');
          toast('Backup created');
          page.refresh();
        }), { kind: 'primary', iconName: 'shield' }),
      ),
    );
    body.appendChild(listBox);
    (async () => {
      const [list, st] = await Promise.all([listBackups(app.db), storageStatus()]);
      const used = list.reduce((n, b) => n + (b.sizeBytes || 0), 0);
      const hl = backupHealth({ status: await app.db.getSetting('backupStatus'), lastFileExportAt: getSetting('lastFileExportAt'), onboardedAt: getSetting('onboardedAt'), persisted: st.persisted });
      head.appendChild(h('div', { class: 'kv' }, h('span', null, h('span', { class: 'dot dot-' + hl.level }), ' Backup health'), h('span', { text: hl.level === 'green' ? 'Healthy' : hl.level === 'amber' ? 'Needs attention' : 'At risk' })));
      for (const r of hl.reasons) head.appendChild(h('p', { class: 'muted', text: r }));
      head.appendChild(h('div', { class: 'kv' }, h('span', { text: 'Backups stored' }), h('span', { text: list.length + ' (' + formatBytes(used) + ')' })));
      if (st.usage !== null) head.appendChild(h('div', { class: 'kv' }, h('span', { text: 'Total app storage' }), h('span', { text: formatBytes(st.usage) })));
      head.appendChild(h('div', { class: 'kv' }, h('span', { text: 'Persistent storage' }), h('span', { text: st.persisted === true ? 'Yes' : st.persisted === false ? 'No' : 'Unknown' })));
      if (st.persisted === false && st.supported) head.appendChild(button('Request persistent storage', guard(async () => {
        const ok = await requestPersist();
        toast(ok ? 'Storage is now persistent' : 'iOS did not grant persistent storage. Keep backup files in Files.');
        page.refresh();
      })));
      const lf = getSetting('lastFileExportAt');
      head.appendChild(h('div', { class: 'kv' }, h('span', { text: 'Last backup file' }), h('span', { text: lf ? when(lf) : 'Never' })));
      if (!list.length) listBox.appendChild(emptyState('shield', 'No backups yet.'));
      for (const b of list) {
        listBox.appendChild(
          card(
            h('div', { class: 'kv' }, h('strong', { text: when(b.createdAt) }), h('span', { class: 'muted', text: KIND_LABEL[b.kind] || b.kind })),
            h('div', { class: 'muted', text: txCount(b) + ' transactions \u00b7 income ' + money(b.totals.income) + ' \u00b7 expenses ' + money(b.totals.expense) + ' \u00b7 ' + formatBytes(b.sizeBytes) }),
            h(
              'div',
              { class: 'btn-row' },
              button('Restore', guard(() => restoreFlow(b, page)), { cls: 'btn-small', iconName: 'undo' }),
              button('Export', guard(() => exportFlow(b)), { cls: 'btn-small', iconName: 'download' }),
              button('Delete', guard(async () => {
                if (await confirmSheet('Delete the backup from ' + when(b.createdAt) + '?', { danger: true, okLabel: 'Delete' })) {
                  await app.db.delete('backups', b.id);
                  page.refresh();
                }
              }), { cls: 'btn-small', iconName: 'trash' }),
            ),
          ),
        );
      }
    })();
  });
}

async function restoreFlow(b, page) {
  const r = await readBackup(app.db, b.id);
  if (!r.ok) {
    toast(r.error, { kind: 'error' });
    return;
  }
  const ok = await confirmSheet('Restore the backup from ' + when(b.createdAt) + '? Your current data is backed up first, so you can undo this.', { title: 'Restore backup', okLabel: 'Restore', detail: previewText(r.validated) });
  if (!ok) return;
  const rep = await restoreBackup(app.db, b.id);
  await loadProfile();
  toast('Backup restored', { timeout: 8000, action: { label: 'Undo', icon: 'undo', fn: guard(async () => {
    await restoreBackup(app.db, rep.backupId);
    await loadProfile();
    toast('Restore undone');
  }) } });
  page.refresh();
}

async function exportFlow(b) {
  const text = await backupToText(b);
  const name = 'finplan-backup-' + dayKey(new Date(b.createdAt)) + '-' + b.kind + '.json';
  const file = new File([text], name, { type: 'application/json' });
  // File is ready; a fresh tap shares it inside a user gesture.
  const s = sheet({
    title: 'Backup file ready',
    content: h('p', { text: name + ' (' + formatBytes(file.size) + '). Receipt photos are not included in automatic backups.' }),
    actions: [button('Save file', () => {
      shareOrDownload(file, 'FinPlan backup').then(() => s.close(), () => toast('Could not share the file', { kind: 'error' }));
    }, { kind: 'primary', iconName: 'download' })],
  });
}
