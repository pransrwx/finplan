// Settings and its sub-screens.
import { h, card, sectionTitle, button, money, openPage, listRow, toggle, segmented, toast, confirmSheet, promptSheet, emptyState, field, textInput } from './dom.js';
import { app, getSetting, setSetting, loadProfile, createProfile, save, saveMany, softDelete } from '../data.js';
import { walletBalances, creditInfo, holdingsValue } from '../finance.js';
import { storageStatus, requestPersist, DB } from '../db.js';
import { openWalletForm, openCategoryForm, openRecurringForm, openHoldingForm } from './forms.js';
import { openBackups } from './backup-ui.js';
import { openImportExport } from './importexport-ui.js';
import { openStatements } from './statements.js';
import { openDiagnostics } from './diagnostics-ui.js';
import { setupPin, removePin, pinEnabled, PIN_LABEL } from './pin.js';
import { refreshPrices } from '../prices.js';
import { APP_VERSION, TESSERACT_VERSION, SCHEMA_VERSION } from '../version.js';
import { applyTheme, navigate } from './app-shell.js';
import { guard } from '../errors.js';
import { formatDay, dayKey } from '../dates.js';

export function openSettings() {
  openPage('Settings', (body) => {
    const row = (iconKey, title, subtitle, fn) => listRow({ iconKey, color: '#5B7FC7', title, subtitle, onClick: fn, chevron: true });
    body.appendChild(card(row('users', 'Profiles', app.profiles.length + ' profile' + (app.profiles.length === 1 ? '' : 's'), openProfiles), row('wallet', 'Wallets', app.S.wallets.length + ' wallets', openWallets), row('pie-chart', 'Categories', 'Budgets, daily caps, keywords', openCategories), row('repeat', 'Recurring', 'Salary, bills, subscriptions', openRecurring)));
    body.appendChild(card(row('shield', 'Backup & Restore', 'Automatic backups on this iPhone', openBackups), row('download', 'Import & Export', 'Backup files, CSV, Notion', openImportExport), row('receipt', 'Statements', 'Income and expense statement, CSV, PDF', openStatements)));
    body.appendChild(card(row('trending-up', 'Investments', getSetting('cryptoPrices') ? 'Crypto prices on' : 'Crypto prices off', openInvestments), row('lock', 'Privacy screen', pinEnabled() ? 'PIN on' : 'Off', openPrivacy), row('sun', 'Appearance and preferences', themeLabel(), openPreferences)));
    body.appendChild(card(row('check', 'Diagnostics', 'Self-tests and error log', openDiagnostics), row('alert', 'About', 'Version ' + APP_VERSION + ', privacy', openAbout)));
    body.appendChild(card(h('p', { class: 'muted', text: 'Start over: removes every profile, entry, backup, setting and the PIN from this iPhone. Save a backup file first if you might want anything back.' }), button('Erase all data', guard(eraseAll), { kind: 'danger', iconName: 'trash' })));
  });
}

async function eraseAll() {
  const ok = await confirmSheet('Erase all FinPlan data on this iPhone? This cannot be undone. Automatic backups are erased too.', { title: 'Erase all data', danger: true, okLabel: 'Continue' });
  if (!ok) return;
  const typed = await promptSheet({ title: 'Confirm erase', label: 'Type ERASE to confirm', okLabel: 'Erase', validate: (v) => (v.trim().toUpperCase() === 'ERASE' ? null : 'Type ERASE to confirm') });
  if (!typed) return;
  const name = app.db.name;
  app.db.close();
  await DB.deleteDatabase(name);
  location.reload();
}

function themeLabel() {
  const t = getSetting('theme', 'dark');
  return t === 'system' ? 'Theme follows the iPhone' : t === 'dark' ? 'Dark blue' : 'Light';
}

export function openProfiles() {
  openPage('Profiles', (body, page) => {
    const c = card(h('p', { class: 'muted', text: 'Each profile has its own wallets, categories, budgets and history. Use them to keep things separate, for example personal and a side business.' }));
    for (const p of app.profiles) {
      c.appendChild(
        listRow({
          iconKey: 'users',
          color: '#5B7FC7',
          title: p.name,
          subtitle: p.id === app.S.profileId ? 'Active' : 'Tap to switch',
          onClick: guard(async () => {
            if (p.id !== app.S.profileId) {
              await loadProfile(p.id);
              toast('Switched to ' + p.name);
              page.refresh();
            } else {
              const name = await promptSheet({ title: 'Rename profile', label: 'Name', okLabel: 'Save', validate: (v) => (v.trim() ? null : 'Enter a name') });
              if (name) {
                const rec = await save('profiles', { ...p, name: name.slice(0, 40) });
                Object.assign(p, rec);
                page.refresh();
              }
            }
          }),
        }),
      );
    }
    body.appendChild(c);
    body.appendChild(
      button('Add profile', guard(async () => {
        const name = await promptSheet({ title: 'New profile', label: 'Name', okLabel: 'Create', validate: (v) => (v.trim() ? null : 'Enter a name') });
        if (!name) return;
        const p = await createProfile(name.slice(0, 40));
        await loadProfile(p.id);
        toast('Created ' + p.name + ' with a Cash wallet and default categories');
        page.refresh();
      }), { kind: 'primary', iconName: 'plus' }),
    );
    if (app.profiles.length > 1) {
      body.appendChild(
        button('Delete active profile', guard(async () => {
          const p = app.profiles.find((x) => x.id === app.S.profileId);
          if (!(await confirmSheet('Delete the profile ' + p.name + ' and hide all its data? A backup is made first. Deleted data is purged after 90 days.', { danger: true, okLabel: 'Delete profile' }))) return;
          const { autoBackup } = await import('../backup.js');
          await autoBackup(app.db, 'pre-delete');
          await saveMany([{ store: 'profiles', rec: { ...p, deleted: true } }], { silent: true });
          await loadProfile(null);
          navigate('home');
        }), { iconName: 'trash' }),
      );
    }
  });
}

function openWallets() {
  openPage('Wallets', (body) => {
    const S = app.S;
    const b = walletBalances(S);
    const c = card();
    if (!S.wallets.length) c.appendChild(emptyState('wallet', 'No wallets yet.'));
    for (const w of S.wallets) {
      const bal = b.get(w.id) || 0;
      c.appendChild(listRow({ iconKey: w.iconKey, color: w.color, title: w.name + (w.archived ? ' (archived)' : ''), subtitle: w.kind + (w.aliases.length ? ' \u00b7 ' + w.aliases.join(', ') : ''), right: w.kind === 'credit' ? money(creditInfo(w, bal).owed) + ' owed' : money(bal), onClick: () => openWalletForm(w) }));
    }
    body.appendChild(c);
    body.appendChild(button('Add wallet', () => openWalletForm(), { kind: 'primary', iconName: 'plus' }));
  });
}

function openCategories() {
  openPage('Categories', (body) => {
    const S = app.S;
    for (const type of ['expense', 'income']) {
      const c = card(sectionTitle(type === 'expense' ? 'Expense categories' : 'Income categories', button('Add', () => openCategoryForm(null, { type }), { kind: 'ghost', iconName: 'plus', cls: 'btn-small' })));
      for (const r of S.categories.filter((x) => x.type === type && !x.parentId)) {
        const bits = [];
        if (r.monthlyBudget) bits.push(money(r.monthlyBudget) + '/mo');
        if (r.dailyCap) bits.push(money(r.dailyCap) + '/day');
        if (r.rollover) bits.push('rollover');
        if (r.keywords.length) bits.push(r.keywords.slice(0, 4).join(', ') + (r.keywords.length > 4 ? '...' : ''));
        c.appendChild(listRow({ iconKey: r.iconKey, color: r.color, title: r.name, subtitle: bits.join(' \u00b7 '), onClick: () => openCategoryForm(r), chevron: true }));
        for (const s of S.categories.filter((x) => x.parentId === r.id)) c.appendChild(listRow({ iconKey: s.iconKey, color: s.color, title: '\u2003' + s.name, subtitle: s.keywords.join(', '), onClick: () => openCategoryForm(s), chevron: true }));
      }
      body.appendChild(c);
    }
    body.appendChild(h('p', { class: 'muted', text: 'Quick Entry learns from your corrections. When you change a category on an entry, the same name goes to that category next time.' }));
    if (S.learned.length)
      body.appendChild(
        button('Forget learned names (' + S.learned.length + ')', guard(async () => {
          if (await confirmSheet('Forget all learned names and wallets?', { okLabel: 'Forget' })) for (const l of [...app.S.learned]) await softDelete('learned', l.id);
        }), { kind: 'ghost' }),
      );
  });
}

function openRecurring() {
  openPage('Recurring', (body) => {
    const S = app.S;
    const c = card();
    if (!S.recurring.length) c.appendChild(emptyState('repeat', 'No recurring items.'));
    for (const r of S.recurring) c.appendChild(listRow({ iconKey: r.type === 'income' ? 'briefcase' : 'repeat', color: r.type === 'income' ? '#4E93B5' : '#7C3AED', title: r.name, subtitle: r.frequency + (r.days.length ? ' on ' + r.days.join(', ') : '') + (r.autoPost ? ' \u00b7 posts automatically' : ' \u00b7 asks to confirm'), right: money(r.amount), onClick: () => openRecurringForm(r), chevron: true }));
    body.appendChild(c);
    body.appendChild(button('Add recurring', () => openRecurringForm(), { kind: 'primary', iconName: 'plus' }));
    body.appendChild(h('p', { class: 'muted', text: 'Recurring items are posted or offered for confirmation when you open FinPlan. Nothing runs in the background.' }));
  });
}

function openInvestments() {
  openPage('Investments', (body, page) => {
    const S = app.S;
    const on = !!getSetting('cryptoPrices');
    body.appendChild(
      card(
        sectionTitle('Crypto prices'),
        toggle('Fetch crypto prices from CoinGecko', on, guard(async (v) => {
          await setSetting('cryptoPrices', v);
          page.refresh();
        })),
        h('p', { class: 'muted', text: 'Off by default. When on, FinPlan sends only the coin ids (for example bitcoin) to api.coingecko.com, with no cookies or referrer, and only when you tap Update prices. This is the only network request FinPlan can make.' }),
        on
          ? button('Update prices', guard(async () => {
              const r = await refreshPrices(app.S.holdings, { enabled: !!getSetting('cryptoPrices') });
              if (r.updated.length) await saveMany(r.updated.map((rec) => ({ store: 'holdings', rec })));
              toast(r.error ? r.error + '. Kept the last prices.' : r.updated.length ? 'Updated ' + r.updated.length + ' prices' : 'No crypto holdings with a CoinGecko id');
              page.refresh();
            }), { kind: 'primary', iconName: 'trending-up' })
          : null,
      ),
    );
    const inv = S.wallets.filter((w) => w.kind === 'investment');
    const c = card(sectionTitle('Investment wallets'));
    if (!inv.length) c.appendChild(emptyState('trending-up', 'No investment wallets. Add a wallet with the Investments type.', 'Add wallet', () => openWalletForm()));
    for (const w of inv) {
      c.appendChild(listRow({ iconKey: w.iconKey, color: w.color, title: w.name, right: money(holdingsValue(S, w.id), { decimals: true }) }));
      for (const x of S.holdings.filter((hd) => hd.walletId === w.id)) c.appendChild(listRow({ title: '\u2003' + x.symbol + ' \u00b7 ' + x.quantity, subtitle: x.lastPriceAt ? 'price from ' + formatDay(dayKey(new Date(x.lastPriceAt)), { weekday: false }) : x.manualPrice ? 'manual price' : 'cost price', onClick: () => openHoldingForm(w.id, x), chevron: true }));
      c.appendChild(button('Add holding to ' + w.name, () => openHoldingForm(w.id), { kind: 'ghost', iconName: 'plus' }));
    }
    body.appendChild(c);
  });
}

function openPrivacy() {
  openPage('Privacy screen', (body, page) => {
    const on = pinEnabled();
    body.appendChild(
      card(
        h('p', { text: PIN_LABEL }),
        h('p', { class: 'muted', text: 'When on, FinPlan asks for your PIN when it opens and after 2 minutes in the background. After 5 wrong tries it waits 30 seconds, then 60 seconds, then 5 minutes. Your data is protected by the iPhone passcode, so keep one set.' }),
        on ? button('Change PIN', () => setupPin(() => page.refresh()), { iconName: 'lock' }) : button('Turn on privacy screen', () => setupPin(() => page.refresh()), { kind: 'primary', iconName: 'lock' }),
        on
          ? button('Turn off', guard(async () => {
              if (await confirmSheet('Turn off the privacy screen?', { okLabel: 'Turn off' })) {
                await removePin();
                page.refresh();
              }
            }))
          : null,
      ),
    );
  });
}

function openPreferences() {
  openPage('Appearance and preferences', (body, page) => {
    const seg = segmented([{ value: 'dark', label: 'Dark blue' }, { value: 'light', label: 'Light' }, { value: 'system', label: 'Automatic' }], getSetting('theme', 'dark'), guard(async (v) => {
      await setSetting('theme', v);
      applyTheme(v);
    }), 'Theme');
    body.appendChild(card(sectionTitle('Theme'), seg, h('p', { class: 'muted', text: 'Text size follows the iPhone setting. Animations turn off when Reduce Motion is on.' })));
    const pd = getSetting('paydays') || [5, 20];
    const d1 = textInput({ value: String(pd[0] || ''), maxlength: 2, inputmode: 'numeric' });
    const d2 = textInput({ value: String(pd[1] || ''), maxlength: 2, inputmode: 'numeric' });
    body.appendChild(
      card(
        sectionTitle('Net worth and paydays'),
        toggle('Count money owed to me in net worth', !!getSetting('includeOwesMe'), guard(async (v) => {
          await setSetting('includeOwesMe', v);
          app.S.settings = app.settings;
        })),
        h('div', { class: 'form-row' }, field('Payday 1', d1), field('Payday 2', d2)),
        h('p', { class: 'muted', text: 'Used for Safe to spend when there is no recurring income item. Edit your salary under Recurring.' }),
        button('Save paydays', guard(async () => {
          const days = [d1.value, d2.value].map((x) => Number(x)).filter((n) => Number.isInteger(n) && n >= 1 && n <= 31);
          await setSetting('paydays', days);
          app.S.settings = app.settings;
          toast('Paydays saved');
        })),
      ),
    );
    (async () => {
      const st = await storageStatus();
      const c = card(sectionTitle('Storage'), h('div', { class: 'kv' }, h('span', { text: 'Persistent' }), h('span', { text: st.persisted === true ? 'Yes' : st.persisted === false ? 'No' : 'Unknown' })));
      if (st.persisted === false && st.supported) c.appendChild(button('Request persistent storage', guard(async () => {
        const ok = await requestPersist();
        toast(ok ? 'Storage is now persistent' : 'Not granted. Keep backup files in Files.');
        page.refresh();
      })));
      body.appendChild(c);
    })();
  });
}

function openAbout() {
  openPage('About', (body) => {
    body.appendChild(
      card(
        sectionTitle('FinPlan ' + APP_VERSION),
        h('div', { class: 'kv' }, h('span', { text: 'Data schema' }), h('span', { text: String(SCHEMA_VERSION) })),
        h('div', { class: 'kv' }, h('span', { text: 'Text recognition' }), h('span', { text: 'Tesseract.js (vendored)' })),
        h('p', { class: 'muted', text: TESSERACT_VERSION + '. Versions and SHA-256 hashes are listed in the README.' }),
      ),
    );
    body.appendChild(
      card(
        sectionTitle('Privacy'),
        h('p', { text: 'FinPlan has no servers, accounts, analytics or tracking. Your data stays in this app on this iPhone, and leaves it only when you export or share a file yourself.' }),
        h('p', { text: 'FinPlan never asks for notifications, location, contacts, motion, Bluetooth, clipboard, push or background access. The camera opens only through the iOS photo picker when you tap Scan.' }),
        h('p', { text: 'The only network request FinPlan can make is the optional crypto price lookup (CoinGecko). It is off unless you turn it on in Settings, Investments.' }),
        h('p', { text: 'Data on the iPhone is protected by your iPhone passcode. Keep one set. The privacy screen PIN hides data but does not encrypt it.' }),
      ),
    );
  });
}
