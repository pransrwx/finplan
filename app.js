// FinPlan entry module.
import { hasSubtle } from './modules/crypto.js';
import { DB, requestPersist } from './modules/db.js';
import { app, init, loadProfile, getSetting, setSetting, postAutoRecurring, purgeDeleted, snapshotNetWorth } from './modules/data.js';
import { maybeDailyBackup } from './modules/backup.js';
import { installErrorHandlers, logError } from './modules/errors.js';
import { h, clear, toast } from './modules/ui/dom.js';
import { icon } from './modules/icons.js';
import { renderShell, applyTheme, showUpdateBanner } from './modules/ui/app-shell.js';
import { startOnboarding } from './modules/ui/onboarding.js';
import { maybeLock, watchBackground } from './modules/ui/pin.js';

installErrorHandlers();

export function isStandalone() {
  try {
    if (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) return true;
    if (window.matchMedia && window.matchMedia('(display-mode: fullscreen)').matches) return true;
  } catch {
    /* ignore */
  }
  return window.navigator.standalone === true;
}

function rootEl() {
  return clear(document.getElementById('root'));
}

function renderUnsupported() {
  rootEl().appendChild(
    h('main', { class: 'gate' }, h('div', { class: 'boot-mark', attrs: { 'aria-hidden': 'true' } }, 'FP'), h('h1', { text: 'This browser is not supported' }), h('p', { text: 'FinPlan needs secure storage and encryption features (Web Crypto) that this browser does not provide. Use Safari on iOS 16.4 or later, opened from the FinPlan home screen icon.' })),
  );
}

function renderInstallGuide() {
  rootEl().appendChild(
    h(
      'main',
      { class: 'gate' },
      h('div', { class: 'boot-mark', attrs: { 'aria-hidden': 'true' } }, 'FP'),
      h('h1', { text: 'Install FinPlan first' }),
      h('p', { text: 'FinPlan keeps your data on this iPhone, inside the installed app. A Safari tab has separate storage, so data entered here would not appear in the app. Add FinPlan to your Home Screen, then open it from there.' }),
      h(
        'ol',
        { class: 'steps' },
        h('li', null, h('span', { class: 'step-num', text: '1' }), h('span', null, 'Tap the Share button in Safari\u2019s toolbar '), icon('upload', 22)),
        h('li', null, h('span', { class: 'step-num', text: '2' }), h('span', { text: 'Scroll down and tap Add to Home Screen' }), icon('plus', 22)),
        h('li', null, h('span', { class: 'step-num', text: '3' }), h('span', { text: 'Tap Add, then open FinPlan from your Home Screen' }), icon('home', 22)),
      ),
      h('p', { class: 'muted', text: 'Nothing is stored and no data entry is possible in this tab.' }),
    ),
  );
}

function renderFatal(message) {
  rootEl().appendChild(h('main', { class: 'gate' }, h('h1', { text: 'FinPlan could not start' }), h('p', { text: message }), h('button', { class: 'btn btn-primary', type: 'button', text: 'Try again', on: { click: () => location.reload() } })));
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker
    .register('./sw.js', { scope: './' })
    .then((reg) => {
      const check = () => {
        if (reg.waiting && navigator.serviceWorker.controller) showUpdateBanner(reg.waiting);
      };
      check();
      reg.addEventListener('updatefound', () => {
        const w = reg.installing;
        if (!w) return;
        w.addEventListener('statechange', () => {
          if (w.state === 'installed') check();
        });
      });
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') reg.update().catch(() => {});
      });
    })
    .catch((e) => logError('sw-register', e));
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloading || !window.__finplanUpdateRequested) return;
    reloading = true;
    location.reload();
  });
}

async function startApp() {
  await loadProfile();
  await maybeLock();
  renderShell();
  // background housekeeping after first paint
  setTimeout(async () => {
    try {
      const n = await postAutoRecurring();
      if (n) toast('Posted scheduled items');
    } catch (e) {
      logError('recurring', e);
    }
    try {
      await maybeDailyBackup(app.db);
    } catch (e) {
      logError('auto-backup', e);
      toast('Automatic backup failed. Export a backup file from Settings.', { kind: 'error', timeout: 8000 });
    }
    purgeDeleted().catch((e) => logError('purge', e));
    snapshotNetWorth().catch((e) => logError('snapshot', e));
  }, 50);
}

async function main() {
  applyTheme('system');
  if (!hasSubtle() || typeof indexedDB === 'undefined') return renderUnsupported();
  if (!isStandalone()) return renderInstallGuide();
  registerServiceWorker();
  const db = new DB();
  try {
    await init(db);
  } catch (e) {
    logError('init', e);
    return renderFatal('Storage could not be opened. Close FinPlan completely and open it again. If this keeps happening, check that the iPhone is not out of storage.');
  }
  applyTheme(getSetting('theme', 'system'));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      // iOS may close IndexedDB connections while backgrounded
      db.close();
      db.open().catch((e) => logError('reopen', e));
    }
  });
  watchBackground();
  if (!getSetting('onboarded')) {
    startOnboarding({
      onDone: async () => {
        await setSetting('onboarded', true);
        if (!getSetting('onboardedAt')) await setSetting('onboardedAt', Date.now());
        await startApp();
      },
      requestPersist,
    });
    return;
  }
  await startApp();
}

main().catch((e) => {
  logError('main', e);
  renderFatal('Something went wrong while starting. Close and reopen FinPlan.');
});
