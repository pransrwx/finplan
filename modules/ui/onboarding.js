// Onboarding (installed mode only): about a minute.
import { h, clear, button, field, textInput, toast, toggle, sheet, promptSheet } from './dom.js';
import { icon } from '../icons.js';
import { app, seedFirstProfile, setSetting, getSetting } from '../data.js';
import { WALLET_TEMPLATES, SEED_WALLETS, SEED_START_DATE } from '../seed.js';
import { parseAmount, centavosToInput } from '../money.js';
import { today, diffDays } from '../dates.js';
import { detectKind, parseBackupText, importIntoDB, MAX_IMPORT_BYTES } from '../importexport.js';
import { decryptBackup, bytesToText } from '../crypto.js';
import { setupPin } from './pin.js';
import { previewText } from './backup-ui.js';
import { guard, friendlyMessage } from '../errors.js';

function screen(...children) {
  const root = clear(document.getElementById('root'));
  const main = h('main', { class: 'gate' }, h('div', { class: 'boot-mark', attrs: { 'aria-hidden': 'true' } }, 'FP'), ...children);
  root.appendChild(main);
  window.scrollTo(0, 0);
  return main;
}

export function startOnboarding({ onDone, requestPersist }) {
  const st = { mode: 'full', wallets: [], paydays: [5, 20], takeHome: 1369000, salaryWallet: 'BDO' };

  const welcome = () =>
    screen(
      h('h1', { text: 'Welcome to FinPlan' }),
      h('p', { text: 'Track spending in seconds, see what is safe to spend, and plan ahead. Everything stays on this iPhone.' }),
      button('Set up for me', () => {
        st.mode = 'full';
        st.wallets = SEED_WALLETS.map((w) => ({ ...w }));
        st.takeHome = 1369000;
        walletsStep();
      }, { kind: 'primary', cls: 'btn-block' }),
      h('p', { class: 'muted', text: 'Philippine defaults: BDO, MariBank, Cash, GCash and Chinabank, peso budgets for food, transport, load and more, paydays on the 5th and 20th, and sample goals. You can change everything later.' }),
      button('Start blank', () => {
        st.mode = 'blank';
        st.wallets = [{ template: 'Cash', balance: 0 }];
        st.takeHome = 0;
        walletsStep();
      }, { cls: 'btn-block' }),
      button('Restore from backup file', guard(restoreStep), { kind: 'ghost', cls: 'btn-block', iconName: 'upload' }),
    );

  const walletsStep = () => {
    const rows = [];
    const list = h('div', { class: 'form' });
    let showAll = false;
    const render = () => {
      clear(list);
      rows.length = 0;
      const chosen = new Map(st.wallets.map((w) => [w.template, w]));
      for (const t of WALLET_TEMPLATES) {
        if (!showAll && !chosen.has(t.template) && !['BDO', 'BPI', 'GCash', 'Maya', 'Cash', 'MariBank', 'Chinabank', 'Credit card'].includes(t.template)) continue;
        const w = chosen.get(t.template);
        const tg = toggle(t.template, !!w);
        const amt = textInput({ value: w && w.balance ? centavosToInput(w.balance) : '', inputmode: 'decimal', maxlength: 16, placeholder: t.kind === 'credit' ? 'Amount owed' : 'Balance today' });
        amt.setAttribute('aria-label', t.template + (t.kind === 'credit' ? ' amount owed' : ' balance'));
        amt.hidden = !w;
        tg.input.addEventListener('change', () => (amt.hidden = !tg.input.checked));
        rows.push({ t, tg, amt });
        list.appendChild(h('div', { class: 'card' }, h('div', { class: 'row' }, icon(t.iconKey, 22), h('div', { class: 'row-main' }, tg)), amt));
      }
    };
    render();
    const err = h('p', { class: 'field-error', attrs: { 'aria-live': 'polite' } });
    screen(
      h('h1', { text: 'Your wallets' }),
      h('p', { class: 'muted', text: 'Turn on the accounts you use and enter today\u2019s balance. You can add more later.' }),
      list,
      button('Show all banks and e-wallets', () => {
        showAll = true;
        render();
      }, { kind: 'ghost' }),
      err,
      button('Next', () => {
        const out = [];
        for (const r of rows) {
          if (!r.tg.input.checked) continue;
          const v = r.amt.value.trim() === '' ? 0 : parseAmount(r.amt.value, { allowZero: true });
          if (v === null) {
            err.textContent = 'Check the amount for ' + r.t.template;
            return;
          }
          out.push({ template: r.t.template, balance: v });
        }
        if (!out.length) {
          err.textContent = 'Turn on at least one wallet';
          return;
        }
        st.wallets = out;
        if (!out.find((w) => w.template === st.salaryWallet)) st.salaryWallet = (out.find((w) => WALLET_TEMPLATES.find((t) => t.template === w.template).kind === 'bank') || out[0]).template;
        paydayStep();
      }, { kind: 'primary', cls: 'btn-block' }),
    );
  };

  const paydayStep = () => {
    const d1 = textInput({ value: String(st.paydays[0] || ''), maxlength: 2, inputmode: 'numeric' });
    const d2 = textInput({ value: String(st.paydays[1] || ''), maxlength: 2, inputmode: 'numeric' });
    const pay = textInput({ value: st.takeHome ? centavosToInput(st.takeHome) : '', maxlength: 16, inputmode: 'decimal', placeholder: 'Optional' });
    const walletSel = h('select', { class: 'input' }, st.wallets.map((w) => h('option', { value: w.template, text: w.template, selected: w.template === st.salaryWallet })));
    const err = h('p', { class: 'field-error', attrs: { 'aria-live': 'polite' } });
    screen(
      h('h1', { text: 'Paydays' }),
      h('p', { class: 'muted', text: 'Safe to spend divides your money by the days until your next payday.' }),
      h('div', { class: 'form-row' }, field('First payday', d1), field('Second payday', d2)),
      field('Take-home pay per payday', pay),
      field('Paid into', walletSel),
      err,
      button('Next', guard(async () => {
        const days = [d1.value, d2.value].filter((x) => x.trim()).map(Number);
        if (!days.length || days.some((n) => !Number.isInteger(n) || n < 1 || n > 31)) {
          err.textContent = 'Paydays are days of the month, 1 to 31';
          return;
        }
        const th = pay.value.trim() ? parseAmount(pay.value) : 0;
        if (th === null) {
          err.textContent = 'Check the take-home amount';
          return;
        }
        st.paydays = [...new Set(days)].sort((a, b) => a - b);
        st.takeHome = th;
        st.salaryWallet = walletSel.value;
        await seedFirstProfile({ mode: st.mode, wallets: st.wallets, paydays: st.paydays, takeHome: st.takeHome, salaryWalletTemplate: st.salaryWallet, startDate: st.mode === 'full' && diffDays(SEED_START_DATE, today()) <= 31 && today() >= SEED_START_DATE ? SEED_START_DATE : today() });
        pinStep();
      }), { kind: 'primary', cls: 'btn-block' }),
    );
  };

  const pinStep = () =>
    screen(
      h('h1', { text: 'Privacy screen (optional)' }),
      h('p', { text: 'A 4 to 6 digit PIN hides FinPlan from people holding your unlocked phone. It does not encrypt data; your iPhone passcode protects it.' }),
      button('Set a PIN', () => setupPin(() => persistStep()), { kind: 'primary', cls: 'btn-block', iconName: 'lock' }),
      button('Skip for now', () => persistStep(), { cls: 'btn-block' }),
    );

  const persistStep = () => {
    const out = h('p', { attrs: { 'aria-live': 'polite' } });
    const next = button('Finish', guard(finish), { kind: 'primary', cls: 'btn-block' });
    screen(
      h('h1', { text: 'Keep your data safe' }),
      h('p', { text: 'Ask iOS to keep FinPlan\u2019s storage even when space runs low. FinPlan also makes automatic backups and reminds you to save a backup file each week.' }),
      button('Protect my data', guard(async () => {
        const ok = await requestPersist();
        await setSetting('persistRequested', true);
        out.textContent = ok ? 'Done. Storage is persistent.' : 'iOS did not confirm persistent storage. FinPlan will remind you to save backup files.';
      }), { cls: 'btn-block', iconName: 'shield' }),
      out,
      next,
    );
  };

  const finish = async () => {
    await setSetting('coachPending', true);
    await onDone();
    setTimeout(showCoachMarks, 400);
  };

  const restoreStep = async () => {
    const input = h('input', { type: 'file', class: 'visually-hidden' });
    const file = await new Promise((resolve) => {
      input.addEventListener('change', () => resolve(input.files && input.files[0]));
      document.body.appendChild(input);
      input.click();
    });
    input.remove();
    if (!file) return;
    if (file.size > MAX_IMPORT_BYTES) return toast('File is larger than 50 MB', { kind: 'error' });
    const bytes = new Uint8Array(await file.arrayBuffer());
    const kind = detectKind(bytes);
    let text;
    if (kind === 'finplan') {
      const pw = await promptSheet({ title: 'Encrypted backup', label: 'Password', type: 'password', okLabel: 'Decrypt', autocomplete: 'current-password' });
      if (pw === null) return;
      try {
        text = bytesToText(await decryptBackup(bytes, pw));
      } catch {
        return toast('Wrong password or corrupted file', { kind: 'error' });
      }
    } else if (kind === 'json') text = bytesToText(bytes);
    else return toast('Choose a FinPlan backup file (.finplan or .json)', { kind: 'error' });
    const parsed = await parseBackupText(text);
    if (!parsed.ok) return toast(parsed.error, { kind: 'error', timeout: 8000 });
    if (!parsed.validated.data.profiles.length) return toast('This backup has no profile', { kind: 'error' });
    const s = sheet({
      title: 'Restore this backup?',
      content: h('div', { class: 'form' }, h('p', { text: previewText(parsed.validated) }), parsed.validated.rejected.length ? h('p', { class: 'muted', text: parsed.validated.rejected.length + ' invalid records will be skipped.' }) : null),
      actions: [button('Restore', guard(async () => {
        s.close();
        try {
          await importIntoDB(app.db, parsed.validated, 'replace', { skipBackup: true });
          if (!getSetting('activeProfileId')) await setSetting('activeProfileId', parsed.validated.data.profiles[0].id);
          const prefs = parsed.validated.data.settings || [];
          for (const p of prefs) await setSetting(p.key, p.value);
          toast('Backup restored');
          persistStep();
        } catch (e) {
          toast(friendlyMessage(e), { kind: 'error' });
        }
      }), { kind: 'primary' })],
    });
  };

  welcome();
}

export function showCoachMarks() {
  if (!getSetting('coachPending')) return;
  const steps = [
    { title: 'Log in one line', text: 'Type what you spent in the bar at the bottom, like food 120 or lunch 185 gcash, then tap the check.' },
    { title: 'Fix anything with chips', text: 'Chips above the bar show what FinPlan understood. Tap one to change the category, wallet, date or amount before saving.' },
    { title: 'Scan or dictate', text: 'Tap the camera to read a receipt offline. To dictate, use the mic on the iPhone keyboard.' },
  ];
  let i = 0;
  const overlay = h('div', { class: 'coach', attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Tips' } });
  const render = () => {
    clear(overlay);
    const s = steps[i];
    overlay.appendChild(
      h(
        'div',
        { class: 'coach-card' },
        h('span', { class: 'coach-step', text: 'Tip ' + (i + 1) + ' of ' + steps.length }),
        h('h2', { text: s.title }),
        h('p', { text: s.text }),
        h('div', { class: 'btn-row' }, button('Skip', close), button(i < steps.length - 1 ? 'Next' : 'Got it', () => {
          if (i < steps.length - 1) {
            i++;
            render();
          } else close();
        }, { kind: 'primary' })),
      ),
    );
  };
  const close = () => {
    overlay.remove();
    setSetting('coachPending', false).catch(() => {});
  };
  render();
  document.body.appendChild(overlay);
}
