// Ask FinPlan chat UI. Offline intent matcher; entries typed here are logged like Quick Entry.
import { h, clear, iconButton, button } from './dom.js';
import { app } from '../data.js';
import { today } from '../dates.js';
import { walletBalances } from '../finance.js';
import { answerQuestion, looksLikeQuestion, SUGGESTIONS } from '../ask.js';
import { parseEntry } from '../parser.js';
import { parserContext } from '../data.js';
import { quickSave } from './entry.js';
import { navigate } from './app-shell.js';
import { guard } from '../errors.js';

const history = [];

function bubble(msg) {
  const el = h('div', { class: ['bubble', msg.me ? 'bubble-me' : 'bubble-bot'] }, h('span', { text: msg.text }));
  if (msg.link) {
    const l = msg.link;
    el.appendChild(h('div', null, button(l.tab === 'history' ? 'Show in History' : l.tab === 'plan' ? 'Open Plan' : 'Open Budget', () => navigate(l.tab, l.filter ? { filter: l.filter } : l.sub ? { sub: l.sub } : {}), { kind: 'ghost', cls: 'btn-small' })));
  }
  return el;
}

export function renderAsk(view) {
  document.body.classList.add('tab-ask');
  const chat = h('div', { class: 'chat', attrs: { 'aria-live': 'polite' } });
  const chips = h('div', { class: 'chips' }, SUGGESTIONS.map((s) => h('button', { class: 'chip', type: 'button', text: s, on: { click: () => send(s) } })));
  const input = h('input', { class: 'qe-input', type: 'text', attrs: { maxlength: '200', placeholder: 'Ask, or log: food 120', 'aria-label': 'Ask FinPlan', autocomplete: 'off', autocorrect: 'off', enterkeyhint: 'send' } });
  const sendBtn = iconButton('check', 'Send', () => send(input.value), 'qe-save');
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      send(input.value);
    }
  });
  const composer = h('div', { class: 'quick-entry ask-composer' }, h('div', { class: 'qe-inner' }, h('div', { class: 'qe-row' }, input, sendBtn)));

  function render() {
    clear(chat);
    if (!history.length) chat.appendChild(h('div', { class: 'bubble bubble-bot' }, h('span', { text: 'Ask about your spending, balances, budgets, goals, or whether you can afford something. Everything is answered on this iPhone, offline.' })));
    for (const m of history) chat.appendChild(bubble(m));
    requestAnimationFrame(() => window.scrollTo(0, document.body.scrollHeight));
  }

  const send = guard(async (text) => {
    const q = String(text || '').trim().slice(0, 200);
    if (!q) return;
    input.value = '';
    history.push({ me: true, text: q });
    const S = app.S;
    const balances = walletBalances(S);
    let reply = null;
    if (!looksLikeQuestion(q)) {
      const d = parseEntry(q, parserContext());
      if (d.ok) {
        const caption = await quickSave(q);
        reply = { text: caption ? 'Logged. ' + caption : 'Logged.' };
      }
    }
    if (!reply) reply = answerQuestion(q, { S, balances, today: today() }) || { text: 'I did not catch that. Try one of the suggestions, or log an entry like: lunch 185 gcash' };
    history.push({ me: false, ...reply });
    if (history.length > 60) history.splice(0, history.length - 60);
    render();
  });

  view.appendChild(chips);
  view.appendChild(chat);
  view.appendChild(composer);
  render();
  const obs = new MutationObserver(() => {
    if (!view.contains(chat)) {
      document.body.classList.remove('tab-ask');
      obs.disconnect();
    }
  });
  obs.observe(view, { childList: true });
  return { onData: () => {} };
}
