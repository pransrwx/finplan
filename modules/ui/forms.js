// Pickers and edit forms.
import { h, sheet, field, textInput, textarea, select, toggle, segmented, button, listRow, badge, toast, confirmSheet, promptSheet, clear, money } from './dom.js';
import { paydayList } from './payday.js';
import { icon, ICON_KEYS } from '../icons.js';
import { app, save, saveMany, softDelete, undelete, learn, setLastWallet } from '../data.js';
import { parseAmount, centavosToInput, isDecimalString } from '../money.js';
import { today, addDays, formatDay, relativeDay, isValidDayKey, splitKey, timeKey } from '../dates.js';
import { byId, rootCategoryId, goalSaved, debtRemaining } from '../finance.js';
import { WALLET_TEMPLATES } from '../seed.js';
import { processImage, bytesToURL } from '../images.js';
import { uuid } from '../crypto.js';
import { guard, friendlyMessage, logError } from '../errors.js';
import { isSymbol, isPriceId } from '../validate.js';

export const PALETTE = ['#3B82F6', '#16A34A', '#0891B2', '#1E3A8A', '#7C3AED', '#DB2777', '#DC2626', '#EA580C', '#D97706', '#0891B2', '#4F46E5', '#78716C'];

// ---------- pickers ----------
export function pickCategory({ type = 'expense', selected = null, title = 'Category' } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const cats = app.S.categories.filter((c) => c.type === type);
    const roots = cats.filter((c) => !c.parentId);
    const rows = [];
    for (const r of roots) {
      rows.push(r);
      for (const c of cats.filter((x) => x.parentId === r.id)) rows.push(c);
    }
    const s = sheet({
      title,
      content: h(
        'div',
        { class: 'pick-list' },
        rows.map((c) =>
          listRow({
            iconKey: c.iconKey,
            color: c.color,
            title: (c.parentId ? '\u2003' : '') + c.name,
            right: c.id === selected ? icon('check', 20) : null,
            onClick: () => {
              done = true;
              resolve(c.id);
              s.close();
            },
          }),
        ),
      ),
      onClose: () => {
        if (!done) resolve(undefined);
      },
    });
  });
}

export function pickWallet({ selected = null, title = 'Wallet', allowNone = false, exclude = null } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const ws = app.S.wallets.filter((w) => !w.archived && w.id !== exclude);
    const s = sheet({
      title,
      content: h(
        'div',
        { class: 'pick-list' },
        allowNone ? listRow({ iconKey: 'x', color: '#78716C', title: 'No wallet', onClick: () => {
          done = true;
          resolve(null);
          s.close();
        } }) : null,
        ws.map((w) =>
          listRow({
            iconKey: w.iconKey,
            color: w.color,
            title: w.name,
            right: w.id === selected ? icon('check', 20) : null,
            onClick: () => {
              done = true;
              resolve(w.id);
              s.close();
            },
          }),
        ),
      ),
      onClose: () => {
        if (!done) resolve(undefined);
      },
    });
  });
}

export function pickDate(selected = today(), title = 'Date') {
  return new Promise((resolve) => {
    let done = false;
    const input = h('input', { type: 'date', class: 'input', value: selected, attrs: { min: '2000-01-01', max: '2100-12-31' } });
    const finish = (v) => {
      if (!isValidDayKey(v)) return;
      done = true;
      resolve(v);
      s.close();
    };
    const t = today();
    const s = sheet({
      title,
      content: h('div', { class: 'form' }, h('div', { class: 'chips' }, [0, -1, -2].map((d) => h('button', { class: 'chip', type: 'button', text: relativeDay(addDays(t, d)), on: { click: () => finish(addDays(t, d)) } }))), field('Pick a date', input)),
      actions: [button('Use date', () => finish(input.value), { kind: 'primary' })],
      onClose: () => {
        if (!done) resolve(undefined);
      },
    });
  });
}

export async function pickAmount(current = null, title = 'Amount') {
  const v = await promptSheet({
    title,
    label: 'Amount in pesos',
    okLabel: 'Use amount',
    validate: (x) => (parseAmount(x) === null ? 'Enter an amount from 0.01 to 100,000,000' : null),
  });
  return v === null ? undefined : parseAmount(v);
}

export function amountInput(c) {
  return textInput({ value: c ? centavosToInput(c) : '', maxlength: 16, inputmode: 'decimal', placeholder: '0' });
}

function walletOptions(allowNone = true, includeArchivedId = null) {
  const opts = allowNone ? [{ value: '', label: 'No wallet' }] : [];
  for (const w of app.S.wallets) if (!w.archived || w.id === includeArchivedId) opts.push({ value: w.id, label: w.name });
  return opts;
}

function categoryOptions(type) {
  const cats = app.S.categories.filter((c) => c.type === type);
  const out = [];
  for (const r of cats.filter((c) => !c.parentId)) {
    out.push({ value: r.id, label: r.name });
    for (const c of cats.filter((x) => x.parentId === r.id)) out.push({ value: c.id, label: r.name + ' / ' + c.name });
  }
  return out;
}

function errorLine() {
  return h('p', { class: 'field-error', attrs: { 'aria-live': 'polite' } });
}

function colorPicker(value, onPick) {
  const grid = h('div', { class: 'color-grid', attrs: { role: 'radiogroup', 'aria-label': 'Color' } });
  let cur = value;
  const render = () => {
    clear(grid);
    for (const c of PALETTE) {
      const b = h('button', { type: 'button', class: ['swatch', c === cur ? 'on' : ''], attrs: { 'aria-label': 'Color ' + c, role: 'radio', 'aria-checked': c === cur ? 'true' : 'false' }, on: { click: () => {
        cur = c;
        onPick(c);
        render();
      } } });
      b.style.background = c;
      grid.appendChild(b);
    }
  };
  render();
  return grid;
}

function iconPicker(value, onPick) {
  const grid = h('div', { class: 'icon-grid', attrs: { role: 'radiogroup', 'aria-label': 'Icon' } });
  let cur = value;
  const render = () => {
    clear(grid);
    for (const k of ICON_KEYS) {
      grid.appendChild(h('button', { type: 'button', class: ['icon-choice', k === cur ? 'on' : ''], attrs: { 'aria-label': k, role: 'radio', 'aria-checked': k === cur ? 'true' : 'false' }, on: { click: () => {
        cur = k;
        onPick(k);
        render();
      } } }, icon(k, 22)));
    }
  };
  render();
  return grid;
}

// ---------- transaction editor ----------
// tx: existing record or a draft (no id). opts.pendingImages: [{bytes, thumbBytes, mime}] to attach on save.
export function openTxEditor(tx, { isNew = !tx.id, pendingImages = [], ocr = null, onSaved = null, title = null } = {}) {
  const S = app.S;
  let type = tx.type || 'expense';
  const amount = amountInput(tx.amount);
  const name = textInput({ value: tx.name || '', maxlength: 80, placeholder: 'What was it?' });
  const date = h('input', { type: 'date', class: 'input', value: tx.date || today(), attrs: { min: '2000-01-01', max: '2100-12-31' } });
  const wallet = select(walletOptions(true, tx.walletId), tx.walletId || '');
  const toWallet = select(walletOptions(true, tx.toWalletId), tx.toWalletId || '');
  const catSelect = h('div');
  let category = null;
  const note = textarea({ value: tx.note || '', maxlength: 500 });
  const adjDir = select([{ value: 'in', label: 'Increase balance' }, { value: 'out', label: 'Decrease balance' }], tx.direction || 'in');
  const err = errorLine();
  const images = [...pendingImages];
  const existingAtt = [...(tx.attachmentIds || [])];
  const thumbs = h('div', { class: 'thumbs' });

  const renderCat = () => {
    clear(catSelect);
    if (type === 'expense' || type === 'income') {
      const opts = categoryOptions(type);
      const cur = tx.type === type && tx.categoryId ? tx.categoryId : opts[0] && opts[0].value;
      category = select(opts, cur);
      catSelect.appendChild(field('Category', category));
    } else category = null;
  };
  const walletField = field('Wallet', wallet);
  const toField = field('To wallet', toWallet);
  const adjField = field('Direction', adjDir);
  const syncType = () => {
    toField.hidden = type !== 'transfer';
    adjField.hidden = type !== 'adjustment';
    walletField.querySelector('label').textContent = type === 'transfer' ? 'From wallet' : 'Wallet';
    renderCat();
  };
  const seg = segmented(
    [
      { value: 'expense', label: 'Expense' },
      { value: 'income', label: 'Income' },
      { value: 'transfer', label: 'Transfer' },
      { value: 'adjustment', label: 'Adjust' },
    ],
    type,
    (v) => {
      type = v;
      syncType();
    },
    'Type',
  );

  const renderThumbs = async () => {
    clear(thumbs);
    for (const id of existingAtt) {
      try {
        const a = await app.db.get('attachments', id);
        if (!a) continue;
        const url = bytesToURL(a.thumbBytes || a.bytes, a.mime);
        thumbs.appendChild(h('button', { type: 'button', class: 'icon-btn', attrs: { 'aria-label': 'Open receipt photo' }, on: { click: () => viewImage(a) } }, h('img', { class: 'thumb', src: url, alt: 'Receipt photo' })));
      } catch (e) {
        logError('thumb', e);
      }
    }
    for (const im of images) {
      thumbs.appendChild(h('img', { class: 'thumb', src: bytesToURL(im.thumbBytes || im.bytes, im.mime), alt: 'New receipt photo' }));
    }
  };
  const addPhoto = h('input', { type: 'file', class: 'visually-hidden', attrs: { accept: 'image/*', 'aria-label': 'Add receipt photo' } });
  addPhoto.addEventListener(
    'change',
    guard(async () => {
      const f = addPhoto.files && addPhoto.files[0];
      if (!f) return;
      const p = await processImage(f);
      images.push(p);
      renderThumbs();
    }),
  );

  const linked = [];
  if (tx.goalId) {
    const g = S.goals.find((x) => x.id === tx.goalId);
    if (g) linked.push('Goal: ' + g.name);
  }
  if (tx.debtId) {
    const d = S.debts.find((x) => x.id === tx.debtId);
    if (d) linked.push('Debt: ' + d.person);
  }
  if (tx.recurringId) linked.push('From a recurring item');
  if (tx.installmentId) linked.push('Installment payment');

  const doSave = async () => {
    err.textContent = '';
    const amt = parseAmount(amount.value);
    if (amt === null) {
      err.textContent = 'Enter an amount from 0.01 to 100,000,000';
      return;
    }
    if (type === 'transfer' && (!wallet.value || (!toWallet.value && !tx.goalId))) {
      err.textContent = 'Pick both wallets';
      return;
    }
    const nm = name.value.trim() || (type === 'transfer' ? 'Transfer' : type === 'adjustment' ? 'Adjustment' : category ? (S.categories.find((c) => c.id === category.value) || {}).name || 'Expense' : 'Entry');
    const id = tx.id || uuid();
    const attRecs = images.map((im) => ({ store: 'attachments', rec: { id: uuid(), transactionId: id, mime: im.mime, bytes: im.bytes, thumbBytes: im.thumbBytes } }));
    const rec = {
      ...tx,
      id,
      type,
      amount: amt,
      name: nm,
      date: date.value,
      time: tx.time || (isNew && date.value === today() ? timeKey() : null),
      walletId: wallet.value || null,
      toWalletId: type === 'transfer' ? toWallet.value || null : null,
      categoryId: category ? category.value : null,
      note: note.value,
      direction: adjDir.value,
      attachmentIds: [...existingAtt, ...attRecs.map((a) => a.rec.id)],
      ocr: ocr || tx.ocr || null,
    };
    delete rec.createdAt;
    if (tx.createdAt) rec.createdAt = tx.createdAt;
    try {
      // the transaction must exist before attachments reference it
      const [saved] = await saveMany([{ store: 'transactions', rec }, ...attRecs]);
      if (type === 'expense' || type === 'income') {
        if (!isNew && (tx.categoryId !== rec.categoryId || tx.walletId !== rec.walletId)) await learn(rec.name, rec.categoryId, rec.walletId);
        else if (isNew && ocr) await learn(rec.name, rec.categoryId, rec.walletId);
      }
      if (rec.walletId) await setLastWallet(rec.walletId);
      s.close();
      if (onSaved) onSaved(saved);
      else toast(isNew ? 'Saved' : 'Updated');
    } catch (e) {
      err.textContent = friendlyMessage(e);
    }
  };

  const actions = [button('Save', guard(doSave), { kind: 'primary', iconName: 'check' })];
  const extra = !isNew
    ? h(
        'div',
        { class: 'btn-row' },
        button('Duplicate', guard(async () => {
          const copy = { ...tx, id: undefined, createdAt: undefined, updatedAt: undefined, date: today(), time: timeKey(), attachmentIds: [], ocr: null };
          const saved = await save('transactions', copy);
          s.close();
          toast('Duplicated to today', { action: { label: 'Undo', icon: 'undo', fn: () => softDelete('transactions', saved.id) } });
        }), { iconName: 'copy' }),
        button('Delete', guard(async () => {
          const prev = await softDelete('transactions', tx.id);
          s.close();
          toast('Deleted ' + tx.name, { action: { label: 'Undo', icon: 'undo', fn: () => undelete('transactions', prev) } });
        }), { iconName: 'trash', kind: 'secondary' }),
      )
    : null;

  const s = sheet({
    title: title || (isNew ? 'New entry' : 'Edit entry'),
    full: true,
    content: h(
      'div',
      { class: 'form' },
      seg,
      field('Amount', amount),
      field('Name', name),
      field('Date', date),
      walletField,
      toField,
      adjField,
      catSelect,
      field('Note', note),
      linked.length ? h('p', { class: 'muted', text: linked.join(' \u00b7 ') }) : null,
      ocr ? h('p', { class: 'muted', text: 'Read from receipt (confidence ' + ocr.confidence + '%). Check the values before saving.' }) : null,
      h('div', { class: 'field' }, h('span', { class: 'field-label', text: 'Receipt photos' }), thumbs, h('label', { class: 'btn btn-secondary' }, icon('camera', 20), h('span', { text: 'Add photo' }), addPhoto)),
      err,
      extra,
    ),
    actions,
  });
  syncType();
  renderThumbs();
  return s;
}

export function viewImage(a) {
  const url = bytesToURL(a.bytes, a.mime);
  sheet({ title: 'Receipt', full: true, content: h('img', { class: 'preview-img', src: url, alt: 'Receipt photo' }), onClose: () => URL.revokeObjectURL(url) });
}

// ---------- wallet form ----------
export function openWalletForm(w = null) {
  const isNew = !w;
  const tpl = select(WALLET_TEMPLATES.map((t) => ({ value: t.template, label: t.template })), w ? w.template : 'Cash');
  const name = textInput({ value: w ? w.name : '', maxlength: 40, placeholder: 'Name' });
  const startDate = h('input', { type: 'date', class: 'input', value: w ? w.startingDate : today() });
  const bal = amountInput(w ? Math.abs(w.startingBalance) : 0);
  const negative = toggle('Starting balance is negative', w ? w.startingBalance < 0 && w.kind !== 'credit' : false);
  const limit = amountInput(w && w.creditLimit);
  const stmt = textInput({ value: w && w.statementDay ? String(w.statementDay) : '', maxlength: 2, inputmode: 'numeric' });
  const due = textInput({ value: w && w.dueDay ? String(w.dueDay) : '', maxlength: 2, inputmode: 'numeric' });
  const aliases = textInput({ value: w ? (w.aliases || []).join(', ') : '', maxlength: 200, placeholder: 'e.g. gc, g-cash' });
  const archived = toggle('Archived (hidden from lists)', w ? w.archived : false);
  let color = w ? w.color : '#3B82F6';
  let iconKey = w ? w.iconKey : 'wallet';
  const err = errorLine();
  const creditBox = h('div', { class: 'form' }, field('Credit limit', limit), h('div', { class: 'form-row' }, field('Statement day', stmt), field('Due day', due)));
  const balLabel = h('span');
  const sync = () => {
    const t = WALLET_TEMPLATES.find((x) => x.template === tpl.value);
    creditBox.hidden = !t || t.kind !== 'credit';
    negative.hidden = t && t.kind === 'credit';
    if (isNew && t) {
      color = t.color;
      iconKey = t.iconKey;
    }
  };
  tpl.addEventListener('change', sync);
  const day = (v) => {
    if (!v.trim()) return null;
    const n = Number(v);
    return Number.isInteger(n) && n >= 1 && n <= 31 ? n : NaN;
  };
  const doSave = async () => {
    const t = WALLET_TEMPLATES.find((x) => x.template === tpl.value);
    const sb = bal.value.trim() === '' ? 0 : parseAmount(bal.value, { allowZero: true });
    if (sb === null) return (err.textContent = 'Starting balance is not a valid amount');
    const lim = limit.value.trim() ? parseAmount(limit.value) : null;
    const sd = day(stmt.value);
    const dd = day(due.value);
    if (Number.isNaN(sd) || Number.isNaN(dd)) return (err.textContent = 'Days must be 1 to 31');
    const rec = {
      ...(w || {}),
      name: name.value.trim() || t.template,
      kind: t.kind,
      template: t.template,
      startingBalance: t.kind === 'credit' || negative.input.checked ? -sb : sb,
      startingDate: startDate.value,
      creditLimit: t.kind === 'credit' ? lim : null,
      statementDay: sd,
      dueDay: dd,
      aliases: aliases.value.split(',').map((x) => x.trim()).filter(Boolean),
      color,
      iconKey,
      order: w ? w.order : app.S.wallets.length,
      archived: archived.input.checked,
    };
    try {
      await save('wallets', rec);
      s.close();
      toast(isNew ? 'Wallet added' : 'Wallet updated');
    } catch (e) {
      err.textContent = friendlyMessage(e);
    }
  };
  const s = sheet({
    title: isNew ? 'Add wallet' : 'Edit wallet',
    full: true,
    content: h(
      'div',
      { class: 'form' },
      field('Type', tpl),
      field('Name', name),
      field('Balance on start date', bal, 'For credit cards, enter the amount you currently owe.'),
      negative,
      field('Start date', startDate, 'Transactions before this date do not change the balance.'),
      creditBox,
      field('Aliases for Quick Entry', aliases, 'Comma separated'),
      h('div', { class: 'field' }, h('span', { class: 'field-label', text: 'Color' }), colorPicker(color, (c) => (color = c))),
      h('div', { class: 'field' }, h('span', { class: 'field-label', text: 'Icon' }), iconPicker(iconKey, (k) => (iconKey = k))),
      w ? archived : null,
      balLabel,
      err,
      w
        ? button('Delete wallet', guard(async () => {
            const used = app.S.transactions.some((t) => t.walletId === w.id || t.toWalletId === w.id);
            if (used) {
              toast('This wallet has transactions. Archive it instead.');
              return;
            }
            if (await confirmSheet('Delete ' + w.name + '?', { danger: true, okLabel: 'Delete' })) {
              await softDelete('wallets', w.id);
              s.close();
            }
          }), { iconName: 'trash' })
        : null,
    ),
    actions: [button('Save', guard(doSave), { kind: 'primary' })],
  });
  sync();
}

// ---------- category form ----------
export function openCategoryForm(c = null, { type = 'expense', parentId = null } = {}) {
  const isNew = !c;
  const ctype = c ? c.type : type;
  const name = textInput({ value: c ? c.name : '', maxlength: 40 });
  const parentOpts = [{ value: '', label: 'None (top level)' }, ...app.S.categories.filter((x) => x.type === ctype && !x.parentId && (!c || x.id !== c.id)).map((x) => ({ value: x.id, label: x.name }))];
  const parent = select(parentOpts, c ? c.parentId || '' : parentId || '');
  const keywords = textInput({ value: c ? (c.keywords || []).join(', ') : '', maxlength: 600, placeholder: 'e.g. lunch, dinner' });
  const budget = amountInput(c && c.monthlyBudget);
  const cap = amountInput(c && c.dailyCap);
  const rollover = toggle('Roll over unused budget to next month', c ? c.rollover : false);
  let color = c ? c.color : '#3B82F6';
  let iconKey = c ? c.iconKey : 'box';
  const err = errorLine();
  const doSave = async () => {
    const b = budget.value.trim() ? parseAmount(budget.value) : 0;
    const d = cap.value.trim() ? parseAmount(cap.value) : 0;
    if (b === null || d === null) return (err.textContent = 'Budget amounts are not valid');
    const kw = keywords.value.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
    if (kw.length > 60) return (err.textContent = 'Up to 60 keywords');
    try {
      await save('categories', { ...(c || {}), name: name.value, parentId: parent.value || null, keywords: kw, iconKey, color, monthlyBudget: b, dailyCap: d, rollover: rollover.input.checked, type: ctype, order: c ? c.order : app.S.categories.length });
      s.close();
      toast(isNew ? 'Category added' : 'Category updated');
    } catch (e) {
      err.textContent = friendlyMessage(e);
    }
  };
  const s = sheet({
    title: isNew ? 'Add category' : 'Edit category',
    full: true,
    content: h(
      'div',
      { class: 'form' },
      field('Name', name),
      field('Parent', parent),
      field('Keywords for Quick Entry', keywords, 'Comma separated'),
      ctype === 'expense' ? h('div', { class: 'form-row' }, field('Monthly budget', budget), field('Daily cap', cap)) : null,
      ctype === 'expense' ? rollover : null,
      h('div', { class: 'field' }, h('span', { class: 'field-label', text: 'Color' }), colorPicker(color, (x) => (color = x))),
      h('div', { class: 'field' }, h('span', { class: 'field-label', text: 'Icon' }), iconPicker(iconKey, (k) => (iconKey = k))),
      err,
      c && !/^other( income)?$/i.test(c.name)
        ? button('Delete category', guard(async () => {
            if (await confirmSheet('Delete ' + c.name + '? Existing entries keep their history but show as uncategorized.', { danger: true, okLabel: 'Delete' })) {
              await softDelete('categories', c.id);
              s.close();
            }
          }), { iconName: 'trash' })
        : null,
    ),
    actions: [button('Save', guard(doSave), { kind: 'primary' })],
  });
}

// ---------- recurring form ----------
export function openRecurringForm(r = null, preset = {}) {
  const isNew = !r;
  const base0 = r || { type: 'expense', frequency: 'monthly', days: [], startDate: today(), autoPost: false, reminderDaysBefore: 1, ...preset };
  let type = base0.type;
  const name = textInput({ value: base0.name || '', maxlength: 80 });
  const amount = amountInput(base0.amount);
  const freq = select(['daily', 'weekly', 'semimonthly', 'monthly', 'yearly'].map((f) => ({ value: f, label: f[0].toUpperCase() + f.slice(1) })), base0.frequency);
  const days = textInput({ value: (base0.days || []).join(', '), maxlength: 20, placeholder: 'e.g. 5, 20', inputmode: 'numeric' });
  const start = h('input', { type: 'date', class: 'input', value: base0.startDate });
  const end = h('input', { type: 'date', class: 'input', value: base0.endDate || '' });
  const wallet = select(walletOptions(true), base0.walletId || '');
  const toWallet = select(walletOptions(true), base0.toWalletId || '');
  const catBox = h('div');
  let cat = null;
  const auto = toggle('Post automatically on the day', base0.autoPost);
  const err = errorLine();
  const toField = field('To wallet', toWallet);
  const renderCat = () => {
    clear(catBox);
    cat = null;
    if (type !== 'transfer') {
      cat = select(categoryOptions(type), base0.type === type ? base0.categoryId : undefined);
      catBox.appendChild(field('Category', cat));
    }
    toField.hidden = type !== 'transfer';
  };
  const seg = segmented([{ value: 'expense', label: 'Expense' }, { value: 'income', label: 'Income' }, { value: 'transfer', label: 'Transfer' }], type, (v) => {
    type = v;
    renderCat();
  });
  const doSave = async () => {
    const amt = parseAmount(amount.value);
    if (amt === null) return (err.textContent = 'Enter a valid amount');
    let ds = [];
    if (days.value.trim()) {
      ds = days.value.split(',').map((x) => Number(x.trim()));
      if (ds.some((d) => !Number.isInteger(d) || d < 0 || d > 31)) return (err.textContent = 'Days must be numbers (1-31, or 0-6 for weekdays)');
    }
    try {
      await save('recurring', { ...(r ? app.S.recurring.find((x) => x.id === r.id) || r : {}), name: name.value, amount: amt, type, walletId: wallet.value || null, toWalletId: type === 'transfer' ? toWallet.value || null : null, categoryId: cat ? cat.value : null, frequency: freq.value, days: ds, startDate: start.value, endDate: end.value || null, autoPost: auto.input.checked, reminderDaysBefore: base0.reminderDaysBefore || 0, lastPostedDate: r ? r.lastPostedDate : base0.lastPostedDate || null });
      s.close();
      toast(isNew ? 'Recurring item added' : 'Recurring item updated');
    } catch (e) {
      err.textContent = friendlyMessage(e);
    }
  };
  const s = sheet({
    title: isNew ? 'Add recurring' : 'Edit recurring',
    full: true,
    content: h('div', { class: 'form' }, seg, field('Name', name), field('Amount', amount, r && r.type === 'income' ? 'Your usual pay. To change one payday only, use Upcoming paydays below.' : null), field('Frequency', freq), field('Days', days, 'Monthly: day of month. Semimonthly: two days, e.g. 5, 20. Weekly: 0 = Sunday to 6 = Saturday. Blank uses the start date.'), h('div', { class: 'form-row' }, field('Start', start), field('End (optional)', end)), field(type === 'transfer' ? 'From wallet' : 'Wallet', wallet), toField, catBox, auto, err, r ? button('Delete', guard(async () => {
      if (await confirmSheet('Delete ' + r.name + '? Past entries stay.', { danger: true, okLabel: 'Delete' })) {
        await softDelete('recurring', r.id);
        s.close();
      }
    }), { iconName: 'trash' }) : null, r && r.type === 'income' ? h('div', { class: 'form' }, h('h3', { class: 'sub-title', text: 'Upcoming paydays' }), h('p', { class: 'field-hint', text: 'Absent, double pay or a holiday? Adjust a single payday without changing the usual amount.' }), paydayList(r)) : null),
    actions: [button('Save', guard(doSave), { kind: 'primary' })],
  });
  renderCat();
}

// ---------- installment form ----------
export function openInstallmentForm(i = null, preset = {}) {
  const b0 = i || { count: 6, paidCount: 0, startDate: today(), dueDay: Number(today().slice(8)), ...preset };
  const name = textInput({ value: b0.name || '', maxlength: 80 });
  const total = amountInput(b0.totalAmount);
  const count = textInput({ value: String(b0.count || 6), maxlength: 3, inputmode: 'numeric' });
  const monthly = amountInput(b0.monthlyAmount);
  const paid = textInput({ value: String(b0.paidCount || 0), maxlength: 3, inputmode: 'numeric' });
  const start = h('input', { type: 'date', class: 'input', value: b0.startDate });
  const due = textInput({ value: String(b0.dueDay || 1), maxlength: 2, inputmode: 'numeric' });
  const wallet = select(walletOptions(true), b0.walletId || '');
  const cat = select(categoryOptions('expense'), b0.categoryId || undefined);
  const err = errorLine();
  const autoMonthly = () => {
    const t = parseAmount(total.value);
    const n = Number(count.value);
    if (t && Number.isInteger(n) && n > 0 && !monthly.dataset.touched) monthly.value = centavosToInput(Math.round(t / n));
  };
  total.addEventListener('input', autoMonthly);
  count.addEventListener('input', autoMonthly);
  monthly.addEventListener('input', () => (monthly.dataset.touched = '1'));
  const doSave = async () => {
    const t = parseAmount(total.value);
    const m = parseAmount(monthly.value);
    const n = Number(count.value);
    const p = Number(paid.value || 0);
    const d = Number(due.value);
    if (t === null || m === null) return (err.textContent = 'Enter valid amounts');
    if (!Number.isInteger(n) || n < 1 || n > 360 || !Number.isInteger(p) || p < 0 || p > n || !Number.isInteger(d) || d < 1 || d > 31) return (err.textContent = 'Check the counts and due day');
    try {
      await save('installments', { ...(i || {}), name: name.value, totalAmount: t, monthlyAmount: m, count: n, paidCount: p, startDate: start.value, dueDay: d, walletId: wallet.value || null, categoryId: cat.value || null });
      s.close();
      toast('Installment saved');
    } catch (e) {
      err.textContent = friendlyMessage(e);
    }
  };
  const s = sheet({
    title: i ? 'Edit installment' : 'Add installment',
    full: true,
    content: h('div', { class: 'form' }, field('Name', name), field('Total amount', total), h('div', { class: 'form-row' }, field('Months', count), field('Paid so far', paid)), field('Monthly payment', monthly), h('div', { class: 'form-row' }, field('Start', start), field('Due day', due)), field('Pay from', wallet), field('Category', cat), err, i ? button('Delete', guard(async () => {
      if (await confirmSheet('Delete ' + i.name + '?', { danger: true, okLabel: 'Delete' })) {
        await softDelete('installments', i.id);
        s.close();
      }
    }), { iconName: 'trash' }) : null),
    actions: [button('Save', guard(doSave), { kind: 'primary' })],
  });
}

// ---------- goal form ----------
export function openGoalForm(g = null) {
  const name = textInput({ value: g ? g.name : '', maxlength: 80 });
  const target = amountInput(g && g.target);
  const date = h('input', { type: 'date', class: 'input', value: g && g.targetDate ? g.targetDate : '' });
  const wallet = select(walletOptions(true), g && g.walletId ? g.walletId : '');
  const err = errorLine();
  const doSave = async () => {
    const t = parseAmount(target.value);
    if (t === null) return (err.textContent = 'Enter a valid target');
    try {
      await save('goals', { ...(g || {}), name: name.value, target: t, targetDate: date.value || null, walletId: wallet.value || null, order: g ? g.order : app.S.goals.length });
      s.close();
      toast('Goal saved');
    } catch (e) {
      err.textContent = friendlyMessage(e);
    }
  };
  const s = sheet({
    title: g ? 'Edit goal' : 'Add goal',
    full: true,
    content: h('div', { class: 'form' }, field('Name', name), field('Target', target), field('Target date (optional)', date), field('Savings wallet (optional)', wallet, 'Contributions move money into this wallet. Without one, contributions are set aside without moving money.'), err, g ? button('Delete goal', guard(async () => {
      if (await confirmSheet('Delete ' + g.name + '? Contributions stay in History.', { danger: true, okLabel: 'Delete' })) {
        await softDelete('goals', g.id);
        s.close();
      }
    }), { iconName: 'trash' }) : null),
    actions: [button('Save', guard(doSave), { kind: 'primary' })],
  });
}

export function openContribute(goal) {
  const amount = amountInput(null);
  const wallet = select(walletOptions(false), app.S.wallets[0] && app.S.wallets[0].id);
  const err = errorLine();
  const s = sheet({
    title: 'Add to ' + goal.name,
    content: h('div', { class: 'form' }, field('Amount', amount), field('From wallet', wallet), err),
    actions: [button('Add', guard(async () => {
      const a = parseAmount(amount.value);
      if (a === null) return (err.textContent = 'Enter a valid amount');
      await save('transactions', { type: 'transfer', amount: a, date: today(), time: timeKey(), name: goal.name, walletId: wallet.value, toWalletId: goal.walletId && goal.walletId !== wallet.value ? goal.walletId : null, goalId: goal.id, note: '', attachmentIds: [] });
      s.close();
      const saved = goalSaved(goal, app.S.transactions);
      toast(goal.name + ' ' + Math.min(100, Math.floor((saved / goal.target) * 100)) + '% \u00b7 ' + money(Math.max(0, goal.target - saved)) + ' to go');
    }), { kind: 'primary' })],
  });
}

// ---------- debt form ----------
export function openDebtForm(d = null, preset = {}) {
  const b0 = d || { direction: 'owes_me', ...preset };
  let dir = b0.direction;
  const person = textInput({ value: b0.person || '', maxlength: 60 });
  const amount = amountInput(b0.amount);
  const due = h('input', { type: 'date', class: 'input', value: b0.dueDate || '' });
  const note = textarea({ value: b0.note || '' });
  const settled = toggle('Settled', b0.settled);
  const err = errorLine();
  const doSave = async () => {
    const a = parseAmount(amount.value);
    if (a === null) return (err.textContent = 'Enter a valid amount');
    try {
      await save('debts', { ...(d || {}), person: person.value, direction: dir, amount: a, dueDate: due.value || null, note: note.value, settled: settled.input.checked });
      s.close();
      toast('Saved');
    } catch (e) {
      err.textContent = friendlyMessage(e);
    }
  };
  const s = sheet({
    title: d ? 'Edit debt' : 'Add debt',
    full: true,
    content: h('div', { class: 'form' }, segmented([{ value: 'owes_me', label: 'Owes me' }, { value: 'i_owe', label: 'I owe' }], dir, (v) => (dir = v)), field('Person', person), field('Amount', amount), field('Due date (optional)', due), field('Note', note), d ? settled : null, err, d ? button('Delete', guard(async () => {
      if (await confirmSheet('Delete this debt?', { danger: true, okLabel: 'Delete' })) {
        await softDelete('debts', d.id);
        s.close();
      }
    }), { iconName: 'trash' }) : null),
    actions: [button('Save', guard(doSave), { kind: 'primary' })],
  });
}

export function openDebtPayment(d) {
  const remaining = debtRemaining(d, app.S.transactions);
  const amount = amountInput(remaining);
  const wallet = select(walletOptions(true), '');
  const err = errorLine();
  const s = sheet({
    title: d.direction === 'i_owe' ? 'Pay ' + d.person : d.person + ' paid you',
    content: h('div', { class: 'form' }, h('p', { class: 'muted', text: money(remaining) + ' remaining' }), field('Amount', amount), field(d.direction === 'i_owe' ? 'Paid from' : 'Received in', wallet), err),
    actions: [button('Record payment', guard(async () => {
      const a = parseAmount(amount.value);
      if (a === null) return (err.textContent = 'Enter a valid amount');
      await recordDebtPayment(d, a, wallet.value || null);
      s.close();
    }), { kind: 'primary' })],
  });
}

export async function recordDebtPayment(d, amount, walletId, date = today()) {
  const S = app.S;
  const otherName = d.direction === 'i_owe' ? 'other' : 'other income';
  const cat = S.categories.find((c) => !c.parentId && c.name.toLowerCase() === otherName);
  const items = [{ store: 'transactions', rec: { type: d.direction === 'i_owe' ? 'expense' : 'income', amount, date, time: timeKey(), name: d.direction === 'i_owe' ? 'Paid ' + d.person : d.person + ' paid me', walletId, categoryId: cat ? cat.id : null, debtId: d.id, note: '', attachmentIds: [] } }];
  const remaining = debtRemaining(d, S.transactions) - amount;
  if (remaining <= 0) items.push({ store: 'debts', rec: { ...d, settled: true } });
  const [tx] = await saveMany(items);
  toast(remaining <= 0 ? d.person + ' is settled' : d.person + ': ' + money(remaining) + ' left', { action: { label: 'Undo', icon: 'undo', fn: guard(async () => {
    await softDelete('transactions', tx.id);
    if (remaining <= 0) await save('debts', { ...d, settled: false });
  }) } });
  return tx;
}

// ---------- holding form ----------
export function openHoldingForm(walletId, hd = null) {
  const sym = textInput({ value: hd ? hd.symbol : '', maxlength: 15, placeholder: 'e.g. BTC, AAPL, JFC' });
  const market = select([{ value: 'CRYPTO', label: 'Crypto' }, { value: 'US', label: 'US stock' }, { value: 'PH', label: 'PH stock' }], hd ? hd.market : 'CRYPTO');
  const priceId = textInput({ value: hd && hd.priceId ? hd.priceId : '', maxlength: 60, placeholder: 'e.g. bitcoin' });
  const qty = textInput({ value: hd ? hd.quantity : '', maxlength: 21, inputmode: 'decimal' });
  const cost = textInput({ value: hd ? hd.avgCost : '', maxlength: 21, inputmode: 'decimal', placeholder: 'Pesos per unit' });
  const price = textInput({ value: hd && hd.manualPrice ? hd.manualPrice : '', maxlength: 21, inputmode: 'decimal', placeholder: 'Pesos per unit' });
  const err = errorLine();
  const pidField = field('CoinGecko id (crypto only)', priceId, 'Used only if crypto prices are turned on in Settings, Investments.');
  const sync = () => (pidField.hidden = market.value !== 'CRYPTO');
  market.addEventListener('change', sync);
  const doSave = async () => {
    const s0 = sym.value.trim().toUpperCase();
    if (!isSymbol(s0)) return (err.textContent = 'Symbol: letters, digits, dot or dash, up to 15');
    if (!isDecimalString(qty.value.trim()) || !isDecimalString(cost.value.trim())) return (err.textContent = 'Quantity and cost must be plain numbers like 0.5 or 1250.75');
    if (price.value.trim() && !isDecimalString(price.value.trim())) return (err.textContent = 'Price must be a plain number');
    const pid = market.value === 'CRYPTO' ? priceId.value.trim().toLowerCase() : '';
    if (pid && !isPriceId(pid)) return (err.textContent = 'CoinGecko id: lowercase letters, digits and dashes');
    try {
      await save('holdings', { ...(hd || {}), walletId, symbol: s0, market: market.value, priceId: pid || null, quantity: qty.value.trim(), avgCost: cost.value.trim(), manualPrice: price.value.trim() || null, lastPrice: hd ? hd.lastPrice : null, lastPriceAt: hd ? hd.lastPriceAt : null });
      s.close();
      toast('Holding saved');
    } catch (e) {
      err.textContent = friendlyMessage(e);
    }
  };
  const s = sheet({
    title: hd ? 'Edit holding' : 'Add holding',
    full: true,
    content: h('div', { class: 'form' }, field('Symbol', sym), field('Market', market), pidField, field('Quantity', qty), field('Average cost (PHP per unit)', cost), field('Current price (PHP, manual)', price, 'For stocks, update this yourself. For crypto it overrides the fetched price.'), err, hd ? button('Delete', guard(async () => {
      if (await confirmSheet('Delete ' + hd.symbol + '?', { danger: true, okLabel: 'Delete' })) {
        await softDelete('holdings', hd.id);
        s.close();
      }
    }), { iconName: 'trash' }) : null),
    actions: [button('Save', guard(doSave), { kind: 'primary' })],
  });
  sync();
}

export function categoryLabel(id) {
  const cm = byId(app.S.categories);
  const c = cm.get(id);
  if (!c) return { name: 'Uncategorized', color: '#78716C', iconKey: 'more' };
  const root = cm.get(rootCategoryId(cm, id));
  return { name: c.parentId && root ? root.name + ' / ' + c.name : c.name, color: c.color, iconKey: c.iconKey, root };
}

export { badge, splitKey, formatDay };
