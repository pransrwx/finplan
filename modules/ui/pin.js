// Privacy screen (PIN). Hides data from someone holding the unlocked phone. It does not encrypt data.
import { h, clear, sheet, button, toast } from './dom.js';
import { icon } from '../icons.js';
import { hashPin, verifyPin } from '../crypto.js';
import { getSetting, setSetting } from '../data.js';

export const PIN_LABEL = 'Privacy screen \u2014 hides your data from people holding your unlocked phone. It does not encrypt data.';
const BACKGROUND_LOCK_MS = 2 * 60 * 1000;
const DELAYS = [30, 60, 300]; // seconds, after 5, 6, 7+ wrong attempts

let locked = false;
let hiddenAt = null;

export function pinEnabled() {
  const p = getSetting('pin');
  return !!(p && p.hash);
}

function keypad(onDigit, onBack) {
  const pad = h('div', { class: 'keypad', attrs: { role: 'group', 'aria-label': 'Keypad' } });
  for (const d of ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'back']) {
    if (d === '') pad.appendChild(h('span', { class: 'key key-blank', attrs: { 'aria-hidden': 'true' } }));
    else if (d === 'back') pad.appendChild(h('button', { class: 'key', type: 'button', attrs: { 'aria-label': 'Delete' }, on: { click: onBack } }, icon('undo', 24)));
    else pad.appendChild(h('button', { class: 'key', type: 'button', text: d, on: { click: () => onDigit(d) } }));
  }
  return pad;
}

function dots(n, len) {
  const el = h('div', { class: 'pin-dots', attrs: { 'aria-hidden': 'true' } });
  for (let i = 0; i < len; i++) el.appendChild(h('span', { class: ['pin-dot', i < n ? 'on' : ''] }));
  return el;
}

function lockDelaySeconds(attempts) {
  if (attempts < 5) return 0;
  return DELAYS[Math.min(attempts - 5, DELAYS.length - 1)];
}

export function lockNow() {
  if (!pinEnabled() || locked) return Promise.resolve();
  locked = true;
  return new Promise((resolve) => {
    const rec = getSetting('pin');
    const len = rec.len || 4;
    let entry = '';
    const status = h('p', { class: 'muted', attrs: { 'aria-live': 'polite' }, text: 'Enter your PIN' });
    const dotBox = h('div');
    const overlay = h('div', { class: 'lock', attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'FinPlan is locked' } });
    const root = document.getElementById('root');
    const pages = document.getElementById('pages');
    const overlays = document.getElementById('overlays');
    for (const el of [root, pages, overlays]) if (el) el.setAttribute('aria-hidden', 'true');
    let busy = false;
    const render = () => {
      clear(dotBox);
      dotBox.appendChild(dots(entry.length, len));
    };
    const waitIfLocked = () => {
      const st = getSetting('pinAttempts') || { count: 0, until: 0 };
      const left = Math.ceil(((st.until || 0) - Date.now()) / 1000);
      if (left > 0) {
        status.textContent = 'Too many attempts. Try again in ' + left + ' s';
        setTimeout(waitIfLocked, 1000);
        return true;
      }
      if (status.textContent.startsWith('Too many')) status.textContent = 'Enter your PIN';
      return false;
    };
    const submit = async () => {
      busy = true;
      status.textContent = 'Checking';
      const ok = await verifyPin(entry, rec);
      entry = '';
      render();
      busy = false;
      if (ok) {
        await setSetting('pinAttempts', { count: 0, until: 0 });
        overlay.remove();
        for (const el of [root, pages, overlays]) if (el) el.removeAttribute('aria-hidden');
        locked = false;
        resolve();
        return;
      }
      const st = getSetting('pinAttempts') || { count: 0, until: 0 };
      const count = (st.count || 0) + 1;
      const delay = lockDelaySeconds(count);
      await setSetting('pinAttempts', { count, until: delay ? Date.now() + delay * 1000 : 0 });
      status.textContent = 'Wrong PIN';
      waitIfLocked();
    };
    const onDigit = (d) => {
      if (busy || waitIfLocked()) return;
      if (entry.length >= len) return;
      entry += d;
      render();
      if (entry.length === len) submit();
    };
    const onBack = () => {
      entry = entry.slice(0, -1);
      render();
    };
    overlay.appendChild(h('div', { class: 'boot-mark', attrs: { 'aria-hidden': 'true' } }, 'FP'));
    overlay.appendChild(h('h1', { class: 'page-title', text: 'FinPlan is locked' }));
    overlay.appendChild(dotBox);
    overlay.appendChild(status);
    overlay.appendChild(keypad(onDigit, onBack));
    overlay.appendChild(h('p', { class: 'muted', text: 'Forgot your PIN? Delete and reinstall the app, then restore your latest backup file.' }));
    document.body.appendChild(overlay);
    render();
    waitIfLocked();
  });
}

export async function maybeLock() {
  if (pinEnabled()) await lockNow();
}

export function watchBackground() {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') hiddenAt = Date.now();
    else if (hiddenAt && Date.now() - hiddenAt >= BACKGROUND_LOCK_MS) {
      hiddenAt = null;
      lockNow();
    }
  });
}

// Set or change PIN: enter twice.
export function setupPin(onDone = null) {
  let first = null;
  let entry = '';
  const title = h('p', { text: 'Choose a 4 to 6 digit PIN' });
  const dotBox = h('div');
  const render = () => {
    clear(dotBox);
    dotBox.appendChild(dots(entry.length, 6));
  };
  const finish = async () => {
    if (entry.length < 4) {
      toast('Use at least 4 digits');
      return;
    }
    if (first === null) {
      first = entry;
      entry = '';
      title.textContent = 'Enter the same PIN again';
      render();
      return;
    }
    if (first !== entry) {
      first = null;
      entry = '';
      title.textContent = 'PINs did not match. Choose a 4 to 6 digit PIN';
      render();
      return;
    }
    title.textContent = 'Saving';
    const rec = await hashPin(entry);
    await setSetting('pin', { ...rec, len: entry.length });
    await setSetting('pinAttempts', { count: 0, until: 0 });
    const cb = onDone;
    onDone = null;
    s.close();
    toast('Privacy screen is on');
    if (cb) cb(true);
  };
  const s = sheet({
    title: 'Privacy screen',
    content: h(
      'div',
      { class: 'form' },
      h('p', { class: 'muted', text: PIN_LABEL }),
      title,
      dotBox,
      h('div', { class: 'lock-pad' }, keypad((d) => {
        if (entry.length < 6) entry += d;
        render();
      }, () => {
        entry = entry.slice(0, -1);
        render();
      })),
    ),
    actions: [button('OK', finish, { kind: 'primary' })],
    onClose: () => {
      if (onDone) onDone(false);
      onDone = null;
    },
  });
  render();
}

export async function removePin() {
  await setSetting('pin', null);
  await setSetting('pinAttempts', { count: 0, until: 0 });
  toast('Privacy screen is off');
}
