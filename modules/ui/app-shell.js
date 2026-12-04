// App shell: top bar, tab bar, Quick Entry bar, routing, keyboard handling, theme, update banner.
import { h, clear, iconButton, sheet, listRow, refreshPages, closeAllPages, closeAllSheets, button } from './dom.js';
import { icon } from '../icons.js';
import { app, onChange, loadProfile, profile } from '../data.js';
import { mountQuickEntry } from './entry.js';
import { renderHome } from './home.js';
import { renderHistory } from './history.js';
import { renderBudget } from './budget.js';
import { renderPlan } from './plan.js';
import { renderAsk } from './ask.js';
import { openSettings, openProfiles } from './settings.js';

const TABS = [
  { id: 'home', label: 'Home', icon: 'home', title: 'FinPlan', render: renderHome },
  { id: 'history', label: 'History', icon: 'list', title: 'History', render: renderHistory },
  { id: 'budget', label: 'Budget', icon: 'pie-chart', title: 'Budget', render: renderBudget },
  { id: 'plan', label: 'Plan', icon: 'calendar', title: 'Plan', render: renderPlan },
  { id: 'ask', label: 'Ask', icon: 'message', title: 'Ask FinPlan', render: renderAsk },
];

const state = { tab: 'home', params: {}, view: null, titleEl: null, tabButtons: new Map(), handle: null, profileBtn: null };
let rafPending = false;

function greeting() {
  const hr = new Date().getHours();
  return hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening';
}

export function applyTheme(theme) {
  const root = document.documentElement;
  if (theme === 'light' || theme === 'dark') root.dataset.theme = theme;
  else delete root.dataset.theme;
  const dark = theme === 'dark' || (theme !== 'light' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  for (const m of document.querySelectorAll('meta[name="theme-color"]')) {
    m.setAttribute('content', dark ? '#07111F' : '#F3F6FB');
  }
}

export function currentTab() {
  return state.tab;
}

export function navigate(tab, params = {}) {
  closeAllSheets();
  closeAllPages();
  state.tab = tab;
  state.params = params || {};
  renderView(true);
}

function renderView(scrollTop = false) {
  const t = TABS.find((x) => x.id === state.tab) || TABS[0];
  for (const [id, b] of state.tabButtons) {
    const on = id === t.id;
    b.classList.toggle('active', on);
    if (on) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  }
  state.titleEl.textContent = t.id === 'home' ? greeting() : t.title;
  const y = window.scrollY;
  clear(state.view);
  state.handle = t.render(state.view, state.params) || null;
  if (scrollTop) window.scrollTo(0, 0);
  else window.scrollTo(0, y);
  updateProfileBtn();
}

function scheduleRefresh() {
  if (rafPending) return;
  rafPending = true;
  requestAnimationFrame(() => {
    rafPending = false;
    if (state.handle && state.handle.onData) state.handle.onData();
    else renderView(false);
    refreshPages();
  });
}

function updateProfileBtn() {
  if (!state.profileBtn) return;
  const p = profile();
  state.profileBtn.lastChild.textContent = p ? p.name : 'Profile';
}

function profileSwitcher() {
  const s = sheet({
    title: 'Profiles',
    content: () =>
      h(
        'div',
        { class: 'pick-list' },
        app.profiles.map((p) =>
          listRow({
            iconKey: 'users',
            color: '#3B82F6',
            title: p.name,
            right: p.id === app.S.profileId ? icon('check', 20) : null,
            onClick: async () => {
              s.close();
              if (p.id !== app.S.profileId) {
                await loadProfile(p.id);
                navigate('home');
              }
            },
          }),
        ),
        button('Manage profiles', () => {
          s.close();
          openProfiles();
        }, { kind: 'ghost', iconName: 'settings' }),
      ),
  });
}

function setupKeyboard() {
  const vv = window.visualViewport;
  if (!vv) return;
  const update = () => {
    const kb = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
    document.documentElement.style.setProperty('--kb', kb + 'px');
    document.body.classList.toggle('kb-open', kb > 80);
  };
  vv.addEventListener('resize', update);
  vv.addEventListener('scroll', update);
  update();
}

export function renderShell() {
  const root = clear(document.getElementById('root'));
  state.titleEl = h('div', { class: 'title', attrs: { role: 'heading', 'aria-level': '1' } });
  state.profileBtn = h('button', { class: 'profile-btn', type: 'button', attrs: { 'aria-label': 'Switch profile' }, on: { click: profileSwitcher } }, icon('users', 18), h('span', { text: '' }));
  const topbar = h(
    'header',
    { class: 'topbar' },
    state.profileBtn,
    state.titleEl,
    iconButton('search', 'Search', () => navigate('history', { focusSearch: true })),
    iconButton('settings', 'Settings', () => openSettings()),
  );
  state.view = h('main', { class: 'view', id: 'view', attrs: { tabindex: '-1' } });
  const tabbar = h('nav', { class: 'tabbar', attrs: { 'aria-label': 'Main' } });
  state.tabButtons.clear();
  for (const t of TABS) {
    const b = h('button', { class: 'tab', type: 'button', on: { click: () => navigate(t.id) } }, icon(t.icon, 24), h('span', { text: t.label }));
    state.tabButtons.set(t.id, b);
    tabbar.appendChild(b);
  }
  const qe = h('div', { class: 'quick-entry', id: 'quick-entry' });
  root.appendChild(h('div', { class: 'app' }, topbar, state.view, qe, tabbar));
  mountQuickEntry(qe);
  setupKeyboard();
  window.addEventListener('scroll', () => topbar.classList.toggle('scrolled', window.scrollY > 4), { passive: true });
  onChange(scheduleRefresh);
  renderView(true);
}

export function showUpdateBanner(worker) {
  if (document.getElementById('update-banner')) return;
  const b = h(
    'div',
    { class: 'banner', id: 'update-banner', attrs: { role: 'status' } },
    h('p', { text: 'Update available \u2014 Reload' }),
    button('Reload', () => {
      window.__finplanUpdateRequested = true;
      worker.postMessage({ type: 'SKIP_WAITING' });
      setTimeout(() => location.reload(), 3000);
    }, { kind: 'secondary', cls: 'btn-small' }),
    iconButton('x', 'Later', () => b.remove()),
  );
  document.body.appendChild(b);
}
