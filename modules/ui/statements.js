// Income & expense statements: totals by category and wallet, net, list. CSV, print to PDF, or .html fallback.
import { h, clear, card, sectionTitle, button, money, openPage, field, select, toast } from './dom.js';
import { app } from '../data.js';
import { today, startOfMonth, formatDay } from '../dates.js';
import { summary, byId, rootCategoryId, isSpending, isEarning } from '../finance.js';
import { transactionsCSV } from '../importexport.js';
import { profileData, offerFile } from './importexport-ui.js';
import { guard } from '../errors.js';

export function buildStatement(S, from, to) {
  const cm = byId(S.categories);
  const wm = byId(S.wallets);
  const txs = S.transactions.filter((t) => !t.deleted && t.date >= from && t.date <= to).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const sm = summary(txs, from, to);
  const byCat = new Map();
  const byWallet = new Map();
  for (const t of txs) {
    if (!isSpending(t) && !isEarning(t)) continue;
    const root = cm.get(rootCategoryId(cm, t.categoryId));
    const key = (t.type === 'income' ? 'Income: ' : '') + (root ? root.name : 'Uncategorized');
    byCat.set(key, (byCat.get(key) || 0) + t.amount);
    const w = wm.get(t.walletId);
    const wk = w ? w.name : 'No wallet';
    const cur = byWallet.get(wk) || { in: 0, out: 0 };
    if (t.type === 'income') cur.in += t.amount;
    else cur.out += t.amount;
    byWallet.set(wk, cur);
  }
  return { from, to, txs, sm, byCat: [...byCat.entries()].sort((a, b) => b[1] - a[1]), byWallet: [...byWallet.entries()], cm, wm };
}

function table(head, rows) {
  return h('table', { class: 'table' }, h('thead', null, h('tr', null, head.map((x, i) => h('th', { class: (i > 0 && i === head.length - 1) || x.r ? 'r' : '', text: x.t || x })))), h('tbody', null, rows.map((r) => h('tr', null, r.map((c, i) => h('td', { class: i > 0 && i === r.length - 1 ? 'r' : '', text: c }))))));
}

function statementNodes(st, profileName) {
  const nodes = [];
  nodes.push(h('h1', { text: 'FinPlan statement \u00b7 ' + profileName }));
  nodes.push(h('p', { text: formatDay(st.from, { year: true }) + ' to ' + formatDay(st.to, { year: true }) }));
  nodes.push(table(['', { t: 'Amount', r: true }], [['Income', money(st.sm.income)], ['Expenses', money(st.sm.spent)], ['Net', money(st.sm.net)]]));
  nodes.push(h('h2', { text: 'By category' }));
  nodes.push(table(['Category', { t: 'Amount', r: true }], st.byCat.map(([k, v]) => [k, money(v)])));
  nodes.push(h('h2', { text: 'By wallet' }));
  nodes.push(table(['Wallet', 'In', { t: 'Out', r: true }], st.byWallet.map(([k, v]) => [k, money(v.in), money(v.out)])));
  nodes.push(h('h2', { text: 'Transactions (' + st.txs.length + ')' }));
  nodes.push(
    table(
      ['Date', 'Name', 'Type', { t: 'Amount', r: true }],
      st.txs.map((t) => [t.date, t.name, t.type, (t.type === 'income' ? '+' : t.type === 'expense' ? '\u2212' : '') + money(t.amount)]),
    ),
  );
  nodes.push(h('p', { text: 'Transfers between wallets are listed but not counted as income or expenses.' }));
  return nodes;
}

function esc(s) {
  return String(s).split('&').join('&amp;').split('<').join('&lt;').split('>').join('&gt;').split('"').join('&quot;');
}

// Fallback when printing is unavailable: a standalone .html file built as escaped text.
function statementHTML(st, profileName) {
  const rows = (arr) => arr.map((r) => '<tr>' + r.map((c) => '<td>' + esc(c) + '</td>').join('') + '</tr>').join('');
  return (
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>FinPlan statement</title>' +
    '<style>body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;margin:24px;color:#1C1917}table{border-collapse:collapse;width:100%;margin-bottom:16px}td,th{border-bottom:1px solid #ddd;padding:4px;text-align:left;font-size:13px}</style></head><body>' +
    '<h1>FinPlan statement &middot; ' + esc(profileName) + '</h1><p>' + esc(st.from) + ' to ' + esc(st.to) + '</p>' +
    '<table>' + rows([['Income', money(st.sm.income)], ['Expenses', money(st.sm.spent)], ['Net', money(st.sm.net)]]) + '</table>' +
    '<h2>By category</h2><table>' + rows(st.byCat.map(([k, v]) => [k, money(v)])) + '</table>' +
    '<h2>By wallet</h2><table>' + rows(st.byWallet.map(([k, v]) => [k, 'in ' + money(v.in), 'out ' + money(v.out)])) + '</table>' +
    '<h2>Transactions</h2><table>' + rows(st.txs.map((t) => [t.date, t.name, t.type, money(t.amount)])) + '</table></body></html>'
  );
}

export function openStatements() {
  openPage('Statements', (body) => {
    const t = today();
    const from = h('input', { type: 'date', class: 'input', value: startOfMonth(t) });
    const to = h('input', { type: 'date', class: 'input', value: t });
    const prof = select(app.profiles.map((p) => ({ value: p.id, label: p.name })), app.S.profileId);
    const out = h('div', { class: 'form' });
    let current = null;
    const run = guard(async () => {
      const S = await profileData(prof.value);
      current = { st: buildStatement(S, from.value, to.value), S, name: (app.profiles.find((p) => p.id === prof.value) || {}).name || 'Profile' };
      clear(out);
      out.appendChild(card(...statementNodes(current.st, current.name)));
    });
    for (const el of [from, to, prof]) el.addEventListener('change', run);
    body.appendChild(card(field('Profile', prof), h('div', { class: 'form-row' }, field('From', from), field('To', to))));
    body.appendChild(
      h(
        'div',
        { class: 'btn-row' },
        button('CSV', () => {
          if (!current) return;
          offerFile(new File([transactionsCSV(current.S, from.value, to.value)], 'finplan-statement-' + from.value + '-to-' + to.value + '.csv', { type: 'text/csv' }), { title: 'Statement CSV' });
        }, { iconName: 'download' }),
        button('PDF', () => {
          if (!current) return;
          if (typeof window.print === 'function') {
            const pr = document.getElementById('print-root') || document.body.appendChild(h('div', { id: 'print-root' }));
            clear(pr);
            for (const n of statementNodes(current.st, current.name)) pr.appendChild(n);
            window.print();
          } else {
            offerFile(new File([statementHTML(current.st, current.name)], 'finplan-statement-' + from.value + '.html', { type: 'text/html' }), { title: 'Statement' });
            toast('Printing is not available here, so the statement was saved as a web page.');
          }
        }, { kind: 'primary', iconName: 'receipt' }),
      ),
    );
    body.appendChild(out);
    run();
  });
}
