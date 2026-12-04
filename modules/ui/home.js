// Home screen.
import { h, card, sectionTitle, button, progress, moneySpan, money, listRow, toast, emptyState, shareOrDownload, badge } from './dom.js';
import { openPaydayAdjust } from './payday.js';
import { icon } from '../icons.js';
import { app, confirmRecurring, skipRecurring, payInstallment, getSetting, setSetting, save, softDelete } from '../data.js';
import { today, addDays, relativeDay, startOfMonth, formatDay, diffDays } from '../dates.js';
import { walletBalances, netWorth, summary, safeToSpend, spentInRoot, pendingRecurring, upcomingInstallments, creditDues, debtDues, goalSaved, creditInfo } from '../finance.js';
import { backupHealth, weeklyFileDue, prepareBackupFile } from '../backup.js';
import { storageStatus } from '../db.js';
import { tips } from '../insights.js';
import { guard } from '../errors.js';
import { openWalletForm, openContribute, openDebtPayment } from './forms.js';
import { openWalletDetail } from './history.js';
import { openBackups } from './backup-ui.js';
import { navigate } from './app-shell.js';

let preparedFile = null;
let preparedAt = 0;
let storageCache = null;

function healthChip(container) {
  const chip = h('button', { class: 'health', type: 'button', on: { click: () => openBackups() } }, h('span', { class: 'dot dot-green' }), h('span', { text: 'Backups' }));
  container.appendChild(chip);
  (async () => {
    storageCache = await storageStatus();
    const hl = backupHealth({ status: await app.db.getSetting('backupStatus'), lastFileExportAt: getSetting('lastFileExportAt'), onboardedAt: getSetting('onboardedAt'), persisted: storageCache.persisted });
    chip.firstChild.className = 'dot dot-' + hl.level;
    chip.lastChild.textContent = hl.level === 'green' ? 'Backups healthy' : hl.reasons[0] || 'Backups';
    chip.setAttribute('aria-label', 'Backup health: ' + hl.level + '. ' + hl.reasons.join('. '));
  })();
}

function weeklyBackupCard(container) {
  if (!getSetting('lastFileExportAt')) return false;
  if (!weeklyFileDue({ lastFileExportAt: getSetting('lastFileExportAt') })) return false;
  const btn = button('Preparing', null, { cls: 'btn-small', iconName: 'download', disabled: true });
  const c = h('section', { class: 'notice info' }, icon('shield', 22), h('p', { text: 'A week since your last backup file. Save a new one to Files.' }), btn);
  container.appendChild(c);
  const ready = () => {
    btn.disabled = false;
    btn.lastChild.textContent = 'Save';
  };
  // Prepare the File in advance so the tap can call navigator.share synchronously inside the gesture.
  if (preparedFile && Date.now() - preparedAt < 60000) ready();
  else
    prepareBackupFile(app.db).then((f) => {
      preparedFile = f;
      preparedAt = Date.now();
      ready();
    });
  btn.addEventListener('click', () => {
    if (!preparedFile) return;
    shareOrDownload(preparedFile, 'FinPlan backup').then(
      async (r) => {
        if (r === 'shared' || r === 'downloaded') {
          await setSetting('lastFileExportAt', Date.now());
          toast(r === 'shared' ? 'Backup file saved' : 'Backup file downloaded');
          c.remove();
        }
      },
      () => toast('Could not share the file. Try Settings, Import and Export.', { kind: 'error' }),
    );
  });
}

function comingUp(S, balances, t) {
  const to = addDays(t, 7);
  const items = [
    ...pendingRecurring(S, to).map((p) => ({ ...p, sortDate: p.date })),
    ...upcomingInstallments(S, to).map((p) => ({ ...p, sortDate: p.date })),
    ...creditDues(S, balances, t, to),
    ...debtDues(S, '2000-01-01', to),
  ].sort((a, b) => (a.date < b.date ? -1 : 1));
  const c = card(sectionTitle('Coming up'));
  if (!items.length) {
    c.appendChild(h('p', { class: 'muted', text: 'Nothing due in the next 7 days.' }));
    return c;
  }
  for (const it of items.slice(0, 12)) {
    const overdue = it.date < t;
    const sub = (overdue ? 'Overdue \u00b7 ' : '') + relativeDay(it.date, t) + (it.adjusted ? ' \u00b7 adjusted' : '');
    let actions = null;
    let iconKey = 'calendar';
    let color = '#5B7FC7';
    let title = '';
    let amtCls = '';
    if (it.kind === 'recurring') {
      const r = it.item;
      title = r.name;
      iconKey = r.type === 'income' ? 'briefcase' : 'repeat';
      color = r.type === 'income' ? '#4E93B5' : '#7C3AED';
      amtCls = r.type === 'income' ? 'inc' : '';
      actions = h(
        'div',
        { class: 'btn-row' },
        button('Skip', guard(async () => {
          await skipRecurring(r, it.date);
          toast('Skipped ' + r.name);
        }), { cls: 'btn-small' }),
        r.type === 'income' ? button('Adjust', () => openPaydayAdjust(r, it.date), { cls: 'btn-small', iconName: 'sliders' }) : null,
        button('Confirm', guard(async () => {
          const tx = await confirmRecurring(r, it.date);
          if (!tx) {
            toast(r.name + ' marked as no pay this time');
            return;
          }
          toast(r.name + ' ' + money(tx.amount) + ' recorded', { action: { label: 'Undo', icon: 'undo', fn: guard(async () => {
            await softDelete('transactions', tx.id);
            await save('recurring', { ...app.S.recurring.find((x) => x.id === r.id), lastPostedDate: r.lastPostedDate });
          }) } });
        }), { kind: 'primary', cls: 'btn-small', iconName: 'check' }),
      );
    } else if (it.kind === 'installment') {
      title = it.item.name + ' ' + it.n + '/' + it.item.count;
      iconKey = 'card';
      color = '#D97706';
      actions = button('Pay', guard(async () => {
        await payInstallment(it.item, it.date > t ? t : it.date);
        toast('Installment payment recorded');
      }), { kind: 'primary', cls: 'btn-small', iconName: 'check' });
    } else if (it.kind === 'credit') {
      title = it.item.name + ' due';
      iconKey = 'card';
      color = '#DC2626';
      actions = button('Pay', () => navigate('plan', { sub: 'credit' }), { kind: 'primary', cls: 'btn-small' });
    } else if (it.kind === 'debt') {
      title = it.item.direction === 'i_owe' ? 'Pay ' + it.item.person : it.item.person + ' owes you';
      iconKey = 'users';
      actions = button('Record', () => openDebtPayment(it.item), { kind: 'primary', cls: 'btn-small' });
    }
    c.appendChild(h('div', { class: 'form' }, listRow({ iconKey, color, title, subtitle: sub, right: moneySpan(it.amount, amtCls) }), actions));
  }
  return c;
}

export function renderHome(view) {
  const S = app.S;
  const t = today();
  const balances = walletBalances(S);
  const nw = netWorth(S, balances, !!getSetting('includeOwesMe'));
  const month = summary(S.transactions, startOfMonth(t), t);
  const top = h('div', { class: 'toolbar' });
  healthChip(top);
  view.appendChild(top);
  weeklyBackupCard(view);

  // hero: net worth, safe to spend, next payday
  const sts = S.wallets.length ? safeToSpend(S, balances, t) : null;
  const nextPay = S.wallets.length ? pendingRecurring(S, addDays(t, 62)).find((p) => p.item.type === 'income' && p.date >= t) : null;
  const hero = h(
    'section',
    { class: 'hero-plain', attrs: { 'aria-label': 'Summary' } },
    h('div', { class: 'hero-label', text: 'Net worth' }),
    h('div', { class: 'hero', text: money(nw) }),
    h('div', { class: 'hero-delta' }, h('span', { class: ['num', month.net >= 0 ? 'up' : 'down'], text: money(month.net, { sign: true }) }), h('span', { text: ' this month' })),
  );
  view.appendChild(hero);
  if (sts) {
    view.appendChild(
      card(
        listRow({ title: 'Safe to spend today', subtitle: sts.bills ? money(sts.bills) + ' set aside for bills' : 'Per day until payday', right: money(sts.perDay) }),
        nextPay
          ? listRow({ title: 'Next payday', subtitle: relativeDay(nextPay.date, t) + (nextPay.adjusted ? ', adjusted' : '') + '. Tap to adjust', right: moneySpan(nextPay.amount, 'inc'), chevron: true, onClick: () => openPaydayAdjust(nextPay.item, nextPay.date) })
          : listRow({ title: 'Next payday', subtitle: sts.days + (sts.days === 1 ? ' day' : ' days') + ' away', right: formatDay(sts.payday, { weekday: false }) }),
      ),
    );
  }

  if (!S.wallets.length) {
    view.appendChild(card(emptyState('wallet', 'Add a wallet to start tracking balances.', 'Add wallet', () => openWalletForm())));
    return null;
  }

  // daily caps
  const capCards = [];
  for (const c of S.categories.filter((x) => !x.parentId && x.type === 'expense' && x.dailyCap > 0)) {
    const spent = spentInRoot(S, c.id, t, t);
    const pct = (spent / c.dailyCap) * 100;
    capCards.push(
      h('div', { class: 'form' }, h('div', { class: 'kv' }, h('span', { text: c.name + ' today' }), h('span', { text: money(spent) + ' / ' + money(c.dailyCap) })), progress(pct, pct > 100 ? 'red' : pct >= 80 ? 'amber' : 'green', c.name + ' today')),
    );
  }
  if (capCards.length) view.appendChild(card(sectionTitle('Daily limits'), ...capCards));

  // wallets
  const strip = h('div', { class: 'wallet-strip', attrs: { role: 'list' } });
  for (const w of S.wallets.filter((x) => !x.archived)) {
    const b = balances.get(w.id) || 0;
    const ci = w.kind === 'credit' ? creditInfo(w, b) : null;
    const el = h(
      'button',
      { class: 'wallet-card', type: 'button', attrs: { role: 'listitem' }, on: { click: () => openWalletDetail(w.id) } },
      h('span', { class: 'wn' }, icon(w.iconKey, 16), h('span', { text: w.name })),
      h('span', { class: ['wb', ci ? 'neg' : ''], text: ci ? money(ci.owed) : money(b) }),
      ci ? h('span', { class: 'label', text: ci.available !== null ? money(ci.available) + ' available' : 'owed' }) : null,
    );
    el.style.setProperty('--wc', w.color);
    strip.appendChild(el);
  }
  strip.appendChild(h('button', { class: 'wallet-card', type: 'button', on: { click: () => openWalletForm() } }, h('span', { class: 'wn' }, icon('plus', 16), h('span', { text: 'Add wallet' }))));
  view.appendChild(h('section', { attrs: { 'aria-label': 'Wallets' } }, sectionTitle('Wallets'), strip));

  view.appendChild(comingUp(S, balances, t));

  // goals
  if (S.goals.length) {
    const gc = card(sectionTitle('Goals', button('All goals', () => navigate('plan', { sub: 'goals' }), { kind: 'ghost', cls: 'btn-small' })));
    for (const g of S.goals) {
      const saved = goalSaved(g, S.transactions);
      const pct = (saved / g.target) * 100;
      gc.appendChild(
        h('button', { class: 'goal-row', type: 'button', on: { click: () => openContribute(g) }, attrs: { 'aria-label': g.name + ', ' + Math.floor(pct) + '%. Tap to add money' } },
          h('div', { class: 'kv' }, h('span', { text: g.name }), h('span', { text: money(saved) + ' of ' + money(g.target) })),
          progress(pct, 'income', g.name + ' progress'),
          g.targetDate ? h('div', { class: 'row-sub', text: 'By ' + formatDay(g.targetDate, { weekday: false, year: true }) }) : null),
      );
    }
    view.appendChild(gc);
  }

  // today
  const todaySum = summary(S.transactions, t, t);
  const note = S.notes.find((n) => n.date === t);
  const noteInput = h('input', { class: 'input', type: 'text', value: note ? note.text : '', attrs: { maxlength: '500', placeholder: 'One line about today (optional)', 'aria-label': 'Note for today' } });
  noteInput.addEventListener(
    'change',
    guard(async () => {
      const text = noteInput.value.trim();
      const cur = app.S.notes.find((n) => n.date === t);
      if (!text && cur) await softDelete('notes', cur.id);
      else if (text) await save('notes', { ...(cur || {}), date: t, text }, { silent: true });
    }),
  );
  view.appendChild(
    card(
      sectionTitle('Today'),
      h('div', { class: 'kv' }, h('span', { text: 'Spent' }), h('span', { text: money(todaySum.spent) })),
      todaySum.income ? h('div', { class: 'kv' }, h('span', { text: 'Received' }), h('span', { class: 'inc', text: money(todaySum.income) })) : null,
      noteInput,
      todaySum.spent === 0 && todaySum.income === 0 ? h('p', { class: 'muted', text: 'Nothing logged today. Try: food 120' }) : null,
    ),
  );

  void diffDays;
  return null;
}
