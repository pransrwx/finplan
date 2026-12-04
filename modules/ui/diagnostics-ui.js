// Diagnostics screen: in-app test runner, feature detection, error log.
import { h, clear, card, sectionTitle, button, openPage, toast } from './dom.js';
import { DB } from '../db.js';
import { uuid, hasCompression, hasSubtle } from '../crypto.js';
import { getErrorLog, clearErrorLog } from '../errors.js';
import { formatDay, dayKey } from '../dates.js';

export function diagEnv() {
  return {
    readText: async (p) => {
      const r = await fetch('./' + p, { cache: 'no-store', credentials: 'omit' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.text();
    },
    createTempDB: async () => {
      const db = new DB('finplan-diag-' + uuid());
      await db.open();
      return db;
    },
    deleteTempDB: async (db) => {
      db.close();
      await DB.deleteDatabase(db.name);
    },
  };
}

function features() {
  const f = [];
  f.push(['Web Crypto (required)', hasSubtle()]);
  f.push(['CompressionStream', hasCompression()]);
  f.push(['Persistent storage API', !!(navigator.storage && navigator.storage.persist)]);
  let share = false;
  try {
    share = !!(navigator.canShare && navigator.canShare({ files: [new File(['x'], 'x.txt', { type: 'text/plain' })] }));
  } catch {
    share = false;
  }
  f.push(['Share files', share]);
  f.push(['Print', typeof window.print === 'function']);
  f.push(['structuredClone', typeof structuredClone === 'function']);
  f.push(['visualViewport', !!window.visualViewport]);
  f.push(['Service worker active', !!(navigator.serviceWorker && navigator.serviceWorker.controller)]);
  return f;
}

export function openDiagnostics() {
  openPage('Diagnostics', (body) => {
    const results = h('div', { class: 'form' });
    const summary = h('p', { attrs: { 'aria-live': 'polite' } });
    const run = async () => {
      summary.textContent = 'Running tests...';
      clear(results);
      const { runAll } = await import('../../tests/diagnostics.js');
      const r = await runAll(diagEnv());
      summary.textContent = r.passed + ' of ' + r.total + ' tests passed';
      summary.className = r.passed === r.total ? 'test-pass' : 'test-fail';
      for (const s of r.suites) {
        const ok = s.results.filter((x) => x.pass).length;
        const c = card(h('div', { class: 'kv' }, h('strong', { text: s.name }), h('span', { class: ok === s.results.length ? 'test-pass' : 'test-fail', text: ok + '/' + s.results.length })));
        const fails = s.results.filter((x) => !x.pass);
        for (const x of fails) c.appendChild(h('p', { class: 'mono test-fail', text: 'FAIL ' + x.label + (x.detail ? ': ' + x.detail : '') }));
        const det = h('details', null, h('summary', { text: 'All cases' }), h('div', { class: 'mono' }, s.results.map((x) => (x.pass ? 'PASS ' : 'FAIL ') + x.label).join('\n')));
        c.appendChild(det);
        results.appendChild(c);
      }
    };
    body.appendChild(card(sectionTitle('Self-tests'), h('p', { class: 'muted', text: 'Parser, money and balance math, local dates, CSV safety, malicious imports, backup round trips (json and encrypted) in a temporary database, emoji scan and CSP check. Your data is not touched.' }), button('Run all tests', () => run().catch((e) => {
      summary.textContent = 'Test runner failed: ' + (e && e.message);
    }), { kind: 'primary', iconName: 'check' }), summary));
    body.appendChild(results);
    const fc = card(sectionTitle('This device'));
    for (const [k, v] of features()) fc.appendChild(h('div', { class: 'kv' }, h('span', { text: k }), h('span', { class: v ? 'test-pass' : 'test-fail', text: v ? 'Yes' : 'No' })));
    body.appendChild(fc);
    const log = card(sectionTitle('Error log', button('Clear', async () => {
      await clearErrorLog();
      toast('Error log cleared');
      clear(logList);
    }, { kind: 'ghost', cls: 'btn-small' })), h('p', { class: 'muted', text: 'Kept on this iPhone only (up to 200 entries). Numbers are removed so no financial values are stored.' }));
    const logList = h('div', { class: 'mono' });
    log.appendChild(logList);
    body.appendChild(log);
    getErrorLog().then((entries) => {
      if (!entries.length) logList.textContent = 'No errors recorded.';
      else logList.textContent = entries.slice().reverse().map((e) => formatDay(dayKey(new Date(e.at)), { weekday: false }) + ' ' + e.source + ' ' + e.name + ': ' + e.message + (e.where ? ' (' + e.where + ')' : '')).join('\n');
    });
  });
}
