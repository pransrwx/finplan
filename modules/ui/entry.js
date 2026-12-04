// Quick Entry bar: free text -> editable chips -> save, with feedback toast and Undo.
import { h, clear, iconButton, toast, money } from './dom.js';
import { icon } from '../icons.js';
import { app, save, saveMany, softDelete, learn, setLastWallet, parserContext, setSetting, getSetting } from '../data.js';
import { parseEntry, PARSER_MAX } from '../parser.js';
import { today, relativeDay, timeKey, weekday, splitKey } from '../dates.js';
import { walletBalances, byId, rootCategoryId, spentInRoot, goalSaved, debtRemaining, creditInfo, budgetRows } from '../finance.js';
import { pickCategory, pickWallet, pickDate, pickAmount, recordDebtPayment, openTxEditor } from './forms.js';
import { guard, logError } from '../errors.js';
import { scanReceipt } from './scan.js';

const state = { input: null, chips: null, msg: null, saveBtn: null, draft: null, overrides: {}, offerOn: true, timer: null };

export function mountQuickEntry(container) {
  state.input = h('input', {
    class: 'qe-input',
    type: 'text',
    attrs: { maxlength: String(PARSER_MAX), placeholder: 'Try: food 120', 'aria-label': 'Quick entry', autocomplete: 'off', autocorrect: 'off', autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'done' },
  });
  state.chips = h('div', { class: 'qe-chips', attrs: { 'aria-label': 'Parsed fields' } });
  state.msg = h('div', { class: 'qe-msg', attrs: { 'aria-live': 'polite' } });
  state.saveBtn = iconButton('check', 'Save entry', guard(saveDraft), 'qe-save');
  state.saveBtn.disabled = true;
  const scanInput = h('input', { type: 'file', class: 'visually-hidden', attrs: { accept: 'image/*', capture: 'environment', 'aria-hidden': 'true', tabindex: '-1' } });
  scanInput.addEventListener('change', () => {
    const f = scanInput.files && scanInput.files[0];
    scanInput.value = '';
    if (f) scanReceipt(f).catch((e) => logError('scan', e));
  });
  const scanBtn = iconButton('camera', 'Scan receipt', () => scanInput.click(), 'qe-scan');
  const micBtn = iconButton('mic', 'Use the keyboard mic to dictate', () => {
    toast('Use the keyboard mic to dictate');
    state.input.focus();
  });
  state.input.addEventListener('input', () => {
    update();
    persistDraft();
  });
  state.input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      guard(saveDraft)();
    }
  });
  container.appendChild(h('div', { class: 'qe-inner' }, state.chips, state.msg, h('div', { class: 'qe-row' }, state.input, micBtn, scanBtn, state.saveBtn), scanInput));
  const saved = getSetting('qeDraft');
  if (saved && typeof saved.text === 'string') {
    state.input.value = saved.text.slice(0, PARSER_MAX);
    state.overrides = sanitizeOverrides(saved.overrides);
    update();
  }
}

function sanitizeOverrides(o) {
  if (!o || typeof o !== 'object') return {};
  const out = {};
  for (const k of ['categoryId', 'walletId', 'toWalletId', 'date', 'type', 'amount']) if (o[k] !== undefined) out[k] = o[k];
  return out;
}

function persistDraft() {
  clearTimeout(state.timer);
  state.timer = setTimeout(() => {
    const text = state.input.value;
    setSetting('qeDraft', text ? { text, overrides: state.overrides } : null).catch(() => {});
  }, 400);
}

export function setQuickText(text) {
  state.input.value = text;
  state.overrides = {};
  update();
  persistDraft();
}

function currentDraft() {
  const text = state.input.value;
  if (!text.trim()) return null;
  const d = parseEntry(text, parserContext());
  const o = state.overrides;
  if (o.amount) d.amount = o.amount;
  if (o.date) d.date = o.date;
  if (o.type && (d.kind === 'expense' || d.kind === 'income' || d.kind === 'installment')) {
    d.type = o.type;
    d.kind = o.type === 'income' ? 'income' : d.kind === 'installment' ? 'installment' : 'expense';
  }
  if (o.categoryId) d.categoryId = o.categoryId;
  if (o.walletId !== undefined) {
    d.walletId = o.walletId;
    d.needsWallet = !o.walletId && d.kind === 'goal';
  }
  if (o.toWalletId !== undefined) d.toWalletId = o.toWalletId;
  if (d.kind === 'installment' && d.amount) d.monthlyAmount = Math.round(d.amount / d.count);
  d.ok = d.amount !== null && !(d.kind === 'transfer' && (!d.walletId || !d.toWalletId));
  return d;
}

function chip(label, { iconKey = null, onClick, cls = '', aria = null }) {
  return h('button', { type: 'button', class: ['chip', cls], attrs: { 'aria-label': aria || label }, on: { click: guard(onClick) } }, iconKey ? icon(iconKey, 16) : null, h('span', { text: label }));
}

function update() {
  const d = currentDraft();
  state.draft = d;
  clear(state.chips);
  state.msg.textContent = '';
  state.saveBtn.disabled = !d || !d.ok;
  if (!d) return;
  const S = app.S;
  const wm = byId(S.wallets);
  const cm = byId(S.categories);
  const walletChip = (id, field, label) => {
    const w = wm.get(id);
    return chip(w ? (label ? label + ' ' : '') + w.name : 'Pick wallet', {
      iconKey: w ? w.iconKey : 'wallet',
      cls: w ? '' : 'chip-warn',
      aria: (label || 'Wallet') + ': ' + (w ? w.name : 'none') + '. Tap to change',
      onClick: async () => {
        const v = await pickWallet({ selected: id, title: label || 'Wallet', allowNone: d.kind === 'debt_payment' });
        if (v !== undefined) {
          state.overrides[field] = v;
          update();
          persistDraft();
        }
      },
    });
  };
  const kindLabel = { expense: 'Expense', income: 'Income', transfer: 'Transfer', goal: 'Goal', debt_new: d.direction === 'owes_me' ? 'Owes me' : 'I owe', debt_payment: 'Debt payment', installment: 'Installment' }[d.kind];
  const typeChip = chip(kindLabel, {
    iconKey: d.kind === 'income' ? 'trending-up' : d.kind === 'transfer' ? 'repeat' : d.kind === 'goal' ? 'target' : d.kind.startsWith('debt') ? 'users' : 'receipt',
    cls: d.kind === 'income' ? 'chip-income' : '',
    aria: 'Type: ' + kindLabel + (d.kind === 'expense' || d.kind === 'income' ? '. Tap to switch' : ''),
    onClick: () => {
      if (d.kind === 'expense' || d.kind === 'income') {
        state.overrides.type = d.type === 'income' ? 'expense' : 'income';
        state.overrides.categoryId = undefined;
        delete state.overrides.categoryId;
        update();
        persistDraft();
      }
    },
  });
  const amountChip = chip(d.amount ? money(d.amount) : 'Amount?', {
    cls: d.amount ? '' : 'chip-warn',
    aria: 'Amount: ' + (d.amount ? money(d.amount) : 'missing') + '. Tap to change',
    onClick: async () => {
      const v = await pickAmount(d.amount);
      if (v !== undefined) {
        state.overrides.amount = v;
        update();
        persistDraft();
      }
    },
  });
  const dateChip = chip(relativeDay(d.date), {
    iconKey: 'calendar',
    aria: 'Date: ' + relativeDay(d.date) + '. Tap to change',
    onClick: async () => {
      const v = await pickDate(d.date);
      if (v) {
        state.overrides.date = v;
        update();
        persistDraft();
      }
    },
  });
  const parts = [typeChip, amountChip];
  if (d.kind === 'expense' || d.kind === 'income' || d.kind === 'installment') {
    const c = cm.get(d.categoryId);
    parts.push(
      chip(c ? c.name : 'Category', {
        iconKey: c ? c.iconKey : 'more',
        aria: 'Category: ' + (c ? c.name : 'none') + '. Tap to change',
        onClick: async () => {
          const v = await pickCategory({ type: d.type === 'income' ? 'income' : 'expense', selected: d.categoryId });
          if (v) {
            state.overrides.categoryId = v;
            update();
            persistDraft();
          }
        },
      }),
    );
    parts.push(walletChip(d.walletId, 'walletId'));
  } else if (d.kind === 'transfer') {
    parts.push(walletChip(d.walletId, 'walletId', 'From'), walletChip(d.toWalletId, 'toWalletId', 'To'));
  } else if (d.kind === 'goal') {
    parts.push(chip(d.name, { iconKey: 'target', onClick: () => {} }), walletChip(d.walletId, 'walletId', 'From'));
  } else if (d.kind === 'debt_new') {
    parts.push(chip(d.person, { iconKey: 'users', onClick: () => {} }));
  } else if (d.kind === 'debt_payment') {
    parts.push(chip(d.person + (d.debtId ? '' : ' (no open debt)'), { iconKey: 'users', onClick: () => {} }), walletChip(d.walletId, 'walletId'));
  }
  parts.push(dateChip);
  if (d.offer === 'recurring') {
    parts.push(chip(state.offerOn ? 'Repeat ' + d.frequency : 'One time', { iconKey: 'repeat', cls: state.offerOn ? 'chip-on' : '', aria: 'Repeat ' + d.frequency + (state.offerOn ? ' on' : ' off'), onClick: () => {
      state.offerOn = !state.offerOn;
      update();
    } }));
  }
  if (d.kind === 'installment') {
    parts.push(chip(state.offerOn ? d.count + ' x ' + money(d.monthlyAmount || 0) + '/mo' : 'Pay in full', { iconKey: 'card', cls: state.offerOn ? 'chip-on' : '', aria: 'Installment ' + (state.offerOn ? 'on' : 'off'), onClick: () => {
      state.offerOn = !state.offerOn;
      update();
    } }));
  }
  for (const p of parts) state.chips.appendChild(p);
  if (!d.ok) state.msg.textContent = d.error || (d.amount === null ? 'Add an amount, like food 120' : 'Pick both wallets');
  else if (d.needsWallet) state.msg.textContent = 'Pick the wallet this comes from';
}

function resetBar() {
  state.input.value = '';
  state.overrides = {};
  state.offerOn = true;
  update();
  setSetting('qeDraft', null).catch(() => {});
}

function catCaption(S, categoryId, date) {
  const cm = byId(S.categories);
  const rootId = rootCategoryId(cm, categoryId);
  const root = cm.get(rootId);
  if (!root) return null;
  if (root.dailyCap) {
    const spent = spentInRoot(S, rootId, date, date);
    const left = root.dailyCap - spent;
    const dayLabel = date === today() ? 'today' : relativeDay(date);
    return root.name + ' ' + dayLabel + ' ' + money(spent) + ' / ' + money(root.dailyCap) + ' \u00b7 ' + (left >= 0 ? money(left) + ' left' : money(-left) + ' over');
  }
  return null;
}

function walletCaption(S, id) {
  const w = S.wallets.find((x) => x.id === id);
  if (!w) return null;
  const b = walletBalances(S).get(id) || 0;
  if (w.kind === 'credit') return w.name + ' owed ' + money(creditInfo(w, b).owed);
  return w.name + ' now ' + money(b);
}

function overBudgetCheck(S, categoryId, date) {
  const cm = byId(S.categories);
  const rootId = rootCategoryId(cm, categoryId);
  const row = budgetRows(S, date.slice(0, 7), today()).find((r) => r.cat.id === rootId);
  if (row && row.budget && row.remaining < 0) setTimeout(() => toast(row.cat.name + ' is over this month\u2019s budget by ' + money(-row.remaining) + '. A gentle heads-up.'), 5600);
}

async function saveDraft() {
  const d = currentDraft();
  if (!d || !d.ok) {
    if (d && d.error) toast(d.error);
    return;
  }
  const S = app.S;
  const now = timeKey();
  const time = d.date === today() ? now : null;
  let undo = null;
  let caption = '';

  if (d.kind === 'goal') {
    let walletId = d.walletId;
    if (!walletId) {
      walletId = await pickWallet({ title: 'Which wallet is this from?' });
      if (!walletId) return;
    }
    const goal = S.goals.find((g) => g.id === d.goalId);
    const tx = await save('transactions', { type: 'transfer', amount: d.amount, date: d.date, time, name: goal.name, walletId, toWalletId: goal.walletId && goal.walletId !== walletId ? goal.walletId : null, goalId: goal.id, note: '', attachmentIds: [] });
    const saved = goalSaved(goal, app.S.transactions);
    caption = goal.name + ' ' + Math.min(100, Math.floor((saved / goal.target) * 100)) + '% \u00b7 ' + money(Math.max(0, goal.target - saved)) + ' to go';
    undo = () => softDelete('transactions', tx.id);
  } else if (d.kind === 'debt_new') {
    const debt = await save('debts', { person: d.person, direction: d.direction, amount: d.amount, dueDate: null, note: '', settled: false });
    caption = d.direction === 'owes_me' ? d.person + ' owes you ' + money(d.amount) : 'You owe ' + d.person + ' ' + money(d.amount);
    undo = () => softDelete('debts', debt.id);
  } else if (d.kind === 'debt_payment' && d.debtId) {
    const debt = S.debts.find((x) => x.id === d.debtId);
    resetBar();
    await recordDebtPayment(debt, d.amount, d.walletId, d.date);
    return d.person + ' payment recorded';
  } else if (d.kind === 'transfer') {
    const tx = await save('transactions', { type: 'transfer', amount: d.amount, date: d.date, time, name: 'Transfer', walletId: d.walletId, toWalletId: d.toWalletId, note: '', attachmentIds: [] });
    caption = [walletCaption(app.S, d.walletId), walletCaption(app.S, d.toWalletId)].filter(Boolean).join(' \u00b7 ');
    undo = () => softDelete('transactions', tx.id);
  } else if (d.kind === 'installment' && state.offerOn) {
    const day = splitKey(d.date)[2];
    const inst = await save('installments', { name: d.name || 'Installment', totalAmount: d.amount, monthlyAmount: d.monthlyAmount, count: d.count, paidCount: 0, startDate: d.date, dueDay: day, walletId: d.walletId, categoryId: d.categoryId });
    caption = inst.name + ': ' + d.count + ' payments of ' + money(d.monthlyAmount) + ' added to Plan';
    undo = () => softDelete('installments', inst.id);
  } else {
    // expense / income / debt payment without an open debt
    const type = d.type === 'income' ? 'income' : 'expense';
    const items = [{ store: 'transactions', rec: { type, amount: d.amount, date: d.date, time, name: d.name || 'Entry', walletId: d.walletId, categoryId: d.categoryId, note: '', attachmentIds: [] } }];
    if (d.offer === 'recurring' && state.offerOn) {
      const days = d.frequency === 'weekly' ? [weekday(d.date)] : d.frequency === 'monthly' ? [Number(d.date.slice(8))] : [];
      items.push({ store: 'recurring', rec: { name: d.name, amount: d.amount, type, walletId: d.walletId, toWalletId: null, categoryId: d.categoryId, frequency: d.frequency, days, startDate: d.date, endDate: null, autoPost: false, reminderDaysBefore: 1, lastPostedDate: d.date } });
    }
    const saved = await saveMany(items);
    const tx = saved[0];
    if (state.overrides.categoryId || state.overrides.walletId !== undefined) await learn(d.nameKey || d.name, d.categoryId, d.walletId).catch(() => {});
    caption = (type === 'expense' && catCaption(app.S, d.categoryId, d.date)) || walletCaption(app.S, d.walletId) || 'Saved ' + money(d.amount);
    if (saved[1]) caption += ' \u00b7 repeats ' + d.frequency;
    undo = async () => {
      for (const r of saved) await softDelete(r.frequency ? 'recurring' : 'transactions', r.id);
    };
    if (type === 'expense') overBudgetCheck(app.S, d.categoryId, d.date);
    undo.tx = tx;
  }
  if (d.walletId) await setLastWallet(d.walletId);
  resetBar();
  toast(caption, { timeout: 5000, action: undo ? { label: 'Undo', icon: 'undo', fn: guard(undo) } : null });
  return caption;
}

// Used by Ask FinPlan: log an entry typed in the chat exactly like Quick Entry.
export async function quickSave(text) {
  const prevText = state.input.value;
  const prevOverrides = state.overrides;
  state.input.value = String(text || '').slice(0, PARSER_MAX);
  state.overrides = {};
  const caption = await saveDraft();
  if (caption === undefined) {
    state.input.value = prevText;
    state.overrides = prevOverrides;
    update();
  }
  return caption;
}

export function openManualEntry() {
  openTxEditor({ type: 'expense', date: today(), walletId: null, attachmentIds: [] }, { isNew: true });
}
