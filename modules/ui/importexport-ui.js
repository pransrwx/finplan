// Import & Export screen. Every imported file is treated as untrusted.
import { h, clear, card, sectionTitle, button, money, openPage, confirmSheet, toast, formatBytes, shareOrDownload, sheet, field, select, toggle, promptSheet, textInput } from './dom.js';
import { app, loadProfile, setSetting, parserContext } from '../data.js';
import { exportAll, serializeExport, parseBackupText, detectKind, importIntoDB, transactionsCSV, tableCSV, TABLE_NAMES, parseCSV, detectColumns, isNotionHeader, buildCSVImport, CSV_FIELDS, DATE_FORMATS, MAX_IMPORT_BYTES, MAX_ROWS } from '../importexport.js';
import { encryptBackup, decryptBackup, passwordStrength, bytesToText, uuid } from '../crypto.js';
import { createBackup, restoreBackup } from '../backup.js';
import { today, startOfMonth, formatDay } from '../dates.js';
import { parseEntry } from '../parser.js';
import { validateRecord } from '../validate.js';
import { guard, friendlyMessage } from '../errors.js';
import { previewText } from './backup-ui.js';
import { openStatements } from './statements.js';

const enc = new TextEncoder();

// Show a "Save file" button so sharing happens inside a fresh tap (iOS drops the gesture after async work).
export function offerFile(file, { title = 'File ready', note = null, onSaved = null } = {}) {
  const s = sheet({
    title,
    content: h('div', { class: 'form' }, h('p', { text: file.name + ' (' + formatBytes(file.size) + ')' }), note ? h('p', { class: 'muted', text: note }) : null),
    actions: [button('Save file', () => {
      shareOrDownload(file, title).then(
        async (r) => {
          if (r !== 'cancelled') {
            if (onSaved) await onSaved(r);
            s.close();
          }
        },
        () => toast('Could not share the file', { kind: 'error' }),
      );
    }, { kind: 'primary', iconName: 'download' })],
  });
}

async function exportJSON() {
  const exp = await exportAll(app.db, { includeAttachments: true });
  const file = new File([serializeExport(exp)], 'finplan-full-' + today() + '.json', { type: 'application/json' });
  offerFile(file, { title: 'Full backup (.json)', note: 'Not encrypted. Anyone with this file can read your finances. Prefer the encrypted .finplan file for storage outside this iPhone.', onSaved: () => setSetting('lastFileExportAt', Date.now()) });
}

function askNewPassword() {
  return new Promise((resolve) => {
    let done = false;
    const p1 = h('input', { type: 'password', class: 'input', attrs: { autocomplete: 'new-password', autocapitalize: 'off' } });
    const p2 = h('input', { type: 'password', class: 'input', attrs: { autocomplete: 'new-password', autocapitalize: 'off' } });
    const hint = h('p', { class: 'field-hint', attrs: { 'aria-live': 'polite' }, text: 'At least 10 characters. A few random words work well.' });
    const err = h('p', { class: 'field-error', attrs: { 'aria-live': 'polite' } });
    p1.addEventListener('input', () => {
      const st = passwordStrength(p1.value);
      hint.textContent = 'Strength: ' + st.label;
    });
    const s = sheet({
      title: 'Encrypt backup',
      content: h('div', { class: 'form' }, h('p', { class: 'muted', text: 'FinPlan never stores this password. Without it the file cannot be opened.' }), field('Password', p1), hint, field('Type it again', p2), err),
      actions: [button('Encrypt', () => {
        if (!passwordStrength(p1.value).ok) return (err.textContent = 'Use at least 10 characters');
        if (p1.value !== p2.value) return (err.textContent = 'Passwords do not match');
        done = true;
        resolve(p1.value);
        s.close();
      }, { kind: 'primary', iconName: 'lock' })],
      onClose: () => {
        if (!done) resolve(null);
      },
    });
  });
}

async function exportEncrypted() {
  const pw = await askNewPassword();
  if (!pw) return;
  const wait = sheet({ title: 'Encrypting', content: h('p', { text: 'Encrypting your backup on this iPhone. This takes a few seconds.' }) });
  try {
    const exp = await exportAll(app.db, { includeAttachments: true });
    const bytes = await encryptBackup(enc.encode(serializeExport(exp)), pw);
    wait.close();
    const file = new File([bytes], 'finplan-' + today() + '.finplan', { type: 'application/octet-stream' });
    offerFile(file, { title: 'Encrypted backup (.finplan)', note: 'Encrypted with AES-256-GCM. Store it in Files or iCloud Drive.', onSaved: () => setSetting('lastFileExportAt', Date.now()) });
  } catch (e) {
    wait.close();
    toast(friendlyMessage(e), { kind: 'error' });
  }
}

function exportCSVSheet() {
  const t = today();
  const from = h('input', { type: 'date', class: 'input', value: startOfMonth(t) });
  const to = h('input', { type: 'date', class: 'input', value: t });
  const prof = select(app.profiles.map((p) => ({ value: p.id, label: p.name })), app.S.profileId);
  const s = sheet({
    title: 'Transactions CSV',
    content: h('div', { class: 'form' }, field('Profile', prof), h('div', { class: 'form-row' }, field('From', from), field('To', to)), h('p', { class: 'muted', text: 'Opens in Google Sheets, Numbers or Excel. Cells that look like formulas are saved as text.' })),
    actions: [button('Create CSV', guard(async () => {
      const S = await profileData(prof.value);
      const file = new File([transactionsCSV(S, from.value, to.value)], 'finplan-transactions-' + from.value + '-to-' + to.value + '.csv', { type: 'text/csv' });
      s.close();
      offerFile(file, { title: 'Transactions CSV' });
    }), { kind: 'primary' })],
  });
}

export async function profileData(profileId) {
  if (profileId === app.S.profileId) return app.S;
  const dump = await app.db.dumpStores(['wallets', 'categories', 'transactions', 'recurring', 'installments', 'goals', 'debts', 'holdings']);
  const S = { profileId };
  for (const k of Object.keys(dump)) S[k] = dump[k].filter((r) => r.profileId === profileId && !r.deleted);
  return S;
}

function exportTableSheet() {
  const table = select(TABLE_NAMES.map((t) => ({ value: t, label: t[0].toUpperCase() + t.slice(1) })), 'wallets');
  const s = sheet({
    title: 'Table CSV',
    content: h('div', { class: 'form' }, field('Table', table)),
    actions: [button('Create CSV', () => {
      const file = new File([tableCSV(table.value, app.S[table.value] || [])], 'finplan-' + table.value + '-' + today() + '.csv', { type: 'text/csv' });
      s.close();
      offerFile(file, { title: 'Table CSV' });
    }, { kind: 'primary' })],
  });
}

// ---------- import ----------
function pickAnyFile() {
  return new Promise((resolve) => {
    // No restrictive accept list: iOS greys out unknown types such as .finplan.
    const input = h('input', { type: 'file', class: 'visually-hidden' });
    input.addEventListener('change', () => {
      resolve(input.files && input.files[0] ? input.files[0] : null);
      input.remove();
    });
    document.body.appendChild(input);
    input.click();
  });
}

async function startImport(page) {
  const file = await pickAnyFile();
  if (!file) return;
  if (file.size > MAX_IMPORT_BYTES) {
    toast('File is larger than 50 MB', { kind: 'error' });
    return;
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = detectKind(bytes);
  if (kind === 'finplan') {
    const pw = await promptSheet({ title: 'Encrypted backup', label: 'Password', type: 'password', okLabel: 'Decrypt', autocomplete: 'current-password' });
    if (pw === null) return;
    const wait = sheet({ title: 'Decrypting', content: h('p', { text: 'Checking the password on this iPhone.' }) });
    let plain;
    try {
      plain = await decryptBackup(bytes, pw);
    } catch (e) {
      wait.close();
      toast('Wrong password or corrupted file', { kind: 'error' });
      return;
    }
    wait.close();
    return backupPreview(await parseBackupText(bytesToText(plain)), page);
  }
  if (kind === 'json') return backupPreview(await parseBackupText(bytesToText(bytes)), page);
  if (kind === 'csv') return csvFlow(bytesToText(bytes), file.name, page);
  toast('This file type is not supported. Use a FinPlan backup (.json or .finplan) or a CSV file.', { kind: 'error' });
}

function rejectedList(rej) {
  if (!rej.length) return null;
  return h('details', null, h('summary', { text: rej.length + ' rejected record' + (rej.length === 1 ? '' : 's') }), h('div', { class: 'mono' }, rej.slice(0, 50).map((r) => r.store + (r.index >= 0 ? ' #' + (r.index + 1) : '') + ': ' + r.reason).join('\n') + (rej.length > 50 ? '\n...' : '')));
}

function backupPreview(parsed, page) {
  if (!parsed.ok) {
    toast(parsed.error, { kind: 'error', timeout: 8000 });
    return;
  }
  const v = parsed.validated;
  const sample = v.data.transactions.slice(0, 5);
  let mode = 'merge';
  const s = sheet({
    title: 'Import backup',
    full: true,
    content: h(
      'div',
      { class: 'form' },
      h('p', { text: previewText(v) }),
      parsed.meta && parsed.meta.exportedAt ? h('p', { class: 'muted', text: 'Exported ' + parsed.meta.exportedAt.slice(0, 10) + (parsed.meta.appVersion ? ' by FinPlan ' + parsed.meta.appVersion : '') }) : null,
      sample.length ? h('div', { class: 'scroll-x' }, h('table', { class: 'table' }, h('thead', null, h('tr', null, h('th', { text: 'Date' }), h('th', { text: 'Name' }), h('th', { class: 'r', text: 'Amount' }))), h('tbody', null, sample.map((t) => h('tr', null, h('td', { text: t.date }), h('td', { text: t.name }), h('td', { class: 'r', text: money(t.amount) })))))) : null,
      rejectedList(v.rejected),
      field('How to import', (() => {
        const sel = select([{ value: 'merge', label: 'Merge: keep my data, add new, newer edits win' }, { value: 'replace', label: 'Replace: make FinPlan match this file' }], mode);
        sel.addEventListener('change', () => (mode = sel.value));
        return sel;
      })()),
      h('p', { class: 'muted', text: 'An automatic backup is made first. You can undo the import.' }),
    ),
    actions: [button('Import', guard(async () => {
      if (mode === 'replace' && !(await confirmSheet('Replace all FinPlan data with this file?', { danger: true, okLabel: 'Replace' }))) return;
      s.close();
      const rep = await importIntoDB(app.db, v, mode, { createBackup: (k) => createBackup(app.db, k) });
      await loadProfile();
      importReport({ added: rep.added, updated: rep.updated, skipped: rep.skipped, rejected: rep.rejectedList, backupId: rep.backupId }, page);
    }), { kind: 'primary' })],
  });
}

function importReport(rep, page) {
  const s = sheet({
    title: 'Import finished',
    content: h(
      'div',
      { class: 'form' },
      h('div', { class: 'kv' }, h('span', { text: 'Added' }), h('span', { text: String(rep.added) })),
      rep.updated !== undefined ? h('div', { class: 'kv' }, h('span', { text: 'Updated' }), h('span', { text: String(rep.updated) })) : null,
      h('div', { class: 'kv' }, h('span', { text: 'Skipped (duplicates or older)' }), h('span', { text: String(rep.skipped) })),
      h('div', { class: 'kv' }, h('span', { text: 'Rejected' }), h('span', { text: String(rep.rejected.length) })),
      rejectedList(rep.rejected.map((r) => (r.store ? r : { store: 'row ' + r.row, index: -1, reason: r.reason }))),
      rep.backupId
        ? button('Undo import', guard(async () => {
            s.close();
            await restoreBackup(app.db, rep.backupId);
            await loadProfile();
            toast('Import undone');
            if (page) page.refresh();
          }), { iconName: 'undo' })
        : null,
    ),
  });
}

function csvFlow(text, filename, page) {
  const parsed = parseCSV(text, { maxRows: MAX_ROWS + 1 });
  if (parsed.tooMany || parsed.rows.length > MAX_ROWS + 1) {
    toast('Too many rows (max 200,000)', { kind: 'error' });
    return;
  }
  if (parsed.rows.length < 2) {
    toast('The CSV has no data rows', { kind: 'error' });
    return;
  }
  const header = parsed.rows[0];
  let notion = isNotionHeader(header);
  let mapping = detectColumns(header);
  let dateFormat = 'auto';
  let skipDup = true;
  const box = h('div', { class: 'form' });
  const colOpts = [{ value: '-1', label: 'Not in file' }, ...header.map((hd, i) => ({ value: String(i), label: String(hd || 'Column ' + (i + 1)).slice(0, 40) }))];
  const resolutions = { wallets: {}, categories: {} };
  const S = app.S;
  const guessCategory = (name, type) => {
    const d = parseEntry(name + ' 1', parserContext());
    const c = S.categories.find((x) => x.id === d.categoryId);
    if (c && c.type === type) return c.id;
    const other = S.categories.find((x) => !x.parentId && x.type === type && /^other( income)?$/i.test(x.name));
    return other ? other.id : null;
  };
  let result = null;
  const build = () => {
    result = buildCSVImport(parsed.rows, { mapping, dateFormat, notion, S, profileId: S.profileId, guessCategory });
    render();
  };
  const render = () => {
    clear(box);
    box.appendChild(h('p', { class: 'muted', text: filename + ': ' + (parsed.rows.length - 1) + ' rows' }));
    box.appendChild(toggle('Notion preset (Name, Amount, Date as expenses)', notion, (v) => {
      notion = v;
      build();
    }));
    if (!notion) {
      for (const f of CSV_FIELDS) {
        const sel = select(colOpts, String(mapping[f]));
        sel.addEventListener('change', () => {
          mapping = { ...mapping, [f]: Number(sel.value) };
          build();
        });
        box.appendChild(field(f[0].toUpperCase() + f.slice(1) + ' column', sel));
      }
    }
    const df = select(DATE_FORMATS.map((d) => ({ value: d.id, label: d.label })), dateFormat);
    df.addEventListener('change', () => {
      dateFormat = df.value;
      build();
    });
    box.appendChild(field('Date format', df));
    box.appendChild(toggle('Skip duplicates (same date, amount and name)', skipDup, (v) => (skipDup = v)));
    const rows = result.records.slice(0, 20);
    box.appendChild(h('h3', { text: 'Preview (first 20)' }));
    box.appendChild(h('div', { class: 'scroll-x' }, h('table', { class: 'table' }, h('thead', null, h('tr', null, h('th', { text: 'Date' }), h('th', { text: 'Name' }), h('th', { text: 'Type' }), h('th', { class: 'r', text: 'Amount' }))), h('tbody', null, rows.map((t) => h('tr', null, h('td', { text: t.date }), h('td', { text: t.name }), h('td', { text: t.type }), h('td', { class: 'r', text: money(t.amount) })))))));
    box.appendChild(h('p', { text: result.records.length + ' ready \u00b7 ' + result.duplicates.length + ' duplicates \u00b7 ' + result.errors.length + ' with errors' }));
    if (result.errors.length) box.appendChild(h('details', null, h('summary', { text: 'Rows with errors' }), h('div', { class: 'mono' }, result.errors.slice(0, 100).map((e) => 'Row ' + e.row + ': ' + e.reason).join('\n'))));
    const unknownBox = (kind, names, existing) => {
      if (!names.length) return;
      box.appendChild(h('h3', { text: 'Unknown ' + kind }));
      for (const n of names) {
        const sel = select([{ value: '__create', label: 'Create "' + n + '"' }, ...existing.map((x) => ({ value: x.id, label: 'Use ' + x.name }))], resolutions[kind][n] || '__create');
        resolutions[kind][n] = sel.value;
        sel.addEventListener('change', () => (resolutions[kind][n] = sel.value));
        box.appendChild(field(n, sel));
      }
    };
    unknownBox('wallets', result.unknownWallets, S.wallets);
    unknownBox('categories', result.unknownCategories, S.categories);
  };
  build();
  const s = sheet({
    title: 'Import CSV',
    full: true,
    content: box,
    actions: [button('Import', guard(async () => {
      const recs = skipDup ? result.records : [...result.records, ...result.duplicates];
      if (!recs.length) {
        toast('Nothing to import');
        return;
      }
      const now = Date.now();
      const newWallets = {};
      const newCats = {};
      const extra = [];
      for (const [n, v] of Object.entries(resolutions.wallets)) {
        if (v !== '__create') continue;
        const w = { id: uuid(), profileId: S.profileId, createdAt: now, updatedAt: now, deleted: false, name: n, kind: 'bank', template: 'Custom', startingBalance: 0, startingDate: '2000-01-01', creditLimit: null, statementDay: null, dueDay: null, aliases: [n.toLowerCase()], color: '#3B82F6', iconKey: 'wallet', order: S.wallets.length + extra.length, archived: false };
        newWallets[n] = w.id;
        extra.push({ store: 'wallets', rec: w });
      }
      for (const [n, v] of Object.entries(resolutions.categories)) {
        if (v !== '__create') continue;
        const c = { id: uuid(), profileId: S.profileId, createdAt: now, updatedAt: now, deleted: false, name: n, parentId: null, keywords: [], iconKey: 'box', color: '#78716C', monthlyBudget: 0, dailyCap: 0, rollover: false, type: 'expense', order: S.categories.length + extra.length };
        newCats[n] = c.id;
        extra.push({ store: 'categories', rec: c });
      }
      const rejected = [];
      const writes = [];
      for (const e of extra) {
        const v = validateRecord(e.store, e.rec);
        if (v.ok) writes.push({ store: e.store, rec: v.value });
        else rejected.push({ row: '-', reason: e.store + ': ' + v.error });
      }
      for (const r of recs) {
        const t = { ...r };
        if (t._walletName && !t.walletId) t.walletId = newWallets[t._walletName] || (resolutions.wallets[t._walletName] !== '__create' ? resolutions.wallets[t._walletName] : null) || null;
        if (t._catName && !t.categoryId) t.categoryId = newCats[t._catName] || (resolutions.categories[t._catName] !== '__create' ? resolutions.categories[t._catName] : null) || null;
        if (!t.categoryId) t.categoryId = guessCategory(t.name, t.type);
        const row = t._row;
        delete t._walletName;
        delete t._catName;
        delete t._row;
        const v = validateRecord('transactions', t);
        if (v.ok) writes.push({ store: 'transactions', rec: v.value });
        else rejected.push({ row, reason: v.error });
      }
      s.close();
      const backupId = await createBackup(app.db, 'pre-import');
      await app.db.tx(['wallets', 'categories', 'transactions'], 'readwrite', (tx) => {
        for (const w of writes) tx.objectStore(w.store).put(w.rec);
      });
      await loadProfile();
      const added = writes.filter((w) => w.store === 'transactions').length;
      importReport({ added, skipped: skipDup ? result.duplicates.length : 0, rejected: [...result.errors, ...rejected], backupId }, page);
    }), { kind: 'primary' })],
  });
}

export function openImportExport() {
  openPage('Import & Export', (body, page) => {
    body.appendChild(
      card(
        sectionTitle('Export'),
        button('Encrypted full backup (.finplan)', guard(exportEncrypted), { kind: 'primary', iconName: 'lock' }),
        h('p', { class: 'muted', text: 'Recommended. Includes receipt photos. Protected with your password (PBKDF2 600,000 rounds, AES-256-GCM).' }),
        button('Full backup (.json, not encrypted)', guard(exportJSON), { iconName: 'download' }),
        button('Transactions CSV', exportCSVSheet, { iconName: 'list' }),
        button('Other tables CSV', exportTableSheet, { iconName: 'list' }),
        button('Statement PDF', () => openStatements(), { iconName: 'receipt' }),
      ),
    );
    body.appendChild(
      card(
        sectionTitle('Import'),
        h('p', { class: 'muted', text: 'Choose a FinPlan backup (.finplan or .json) or a CSV file, including a Notion export. You will see a preview first, and an automatic backup is made before anything changes.' }),
        button('Choose file to import', guard(() => startImport(page)), { kind: 'primary', iconName: 'upload' }),
      ),
    );
  });
}

export { startImport, backupPreview, textInput, formatDay };
