import { api } from './api.js';
import { destroyAllCharts } from './charts.js';
import {
  resolvePendingRedirect,
  signInWithGooglePopup,
  signInWithGoogleRedirect,
  signOutAdmin,
  subscribeAuthState
} from './firebase-config.js';
import { escapeHtml, formatDateIN, getTodayISTClient, refreshIcons, showToast } from './utils.js';
import { renderAddCustomer } from './views/add-customer.js';
import { renderCustomers } from './views/customers.js';
import { renderDailyCollection } from './views/daily-collection.js';
import { renderDashboard } from './views/dashboard.js';
import { renderExpenses } from './views/expenses.js';
import { renderMoneyGiven } from './views/money-given.js';
import { renderNotifications } from './views/notifications.js';
import { renderOverdue } from './views/overdue.js';
import { renderPayments } from './views/payments.js';
import { renderMonthlyReports, renderYearlyReports } from './views/reports.js';
import { renderSettings } from './views/settings.js';

const ROUTES = {
  '/dashboard': { title: 'Dashboard', render: renderDashboard },
  '/customers': { title: 'Customer Management', render: renderCustomers },
  '/add-customer': { title: 'Add Customer', render: renderAddCustomer },
  '/money-given': { title: 'Money Given Records', render: renderMoneyGiven },
  '/daily-collection': { title: 'Daily Collection', render: renderDailyCollection },
  '/payments': { title: 'Payment History', render: renderPayments },
  '/overdue': { title: 'Due & Overdue Customers', render: renderOverdue },
  '/monthly-reports': { title: 'Monthly Reports', render: renderMonthlyReports },
  '/yearly-reports': { title: 'Yearly Reports', render: renderYearlyReports },
  '/expenses': { title: 'Expenses', render: renderExpenses },
  '/notifications': { title: 'Notifications', render: renderNotifications },
  '/settings': { title: 'Settings', render: renderSettings }
};

const ALREADY_LOGGED_IN_KEY = 'ks_logged_in';
const hasPriorSession = localStorage.getItem(ALREADY_LOGGED_IN_KEY) === '1';

const state = {
  authenticated: false,
  user: null,
  settings: null,
  todayIST: getTodayISTClient(),
  deferredInstallPrompt: null,
  introCompleted: hasPriorSession
};

const splashEl = document.getElementById('auth-splash');
const splashStatusEl = document.getElementById('splash-status-text');
const loginScreenEl = document.getElementById('login-screen');
const appShellEl = document.getElementById('app-shell');
const loginErrorBox = document.getElementById('login-error-box');
const loginErrorText = document.getElementById('login-error-text');
const viewRoot = document.getElementById('view-root');
const sidebarEl = document.getElementById('sidebar');
const sidebarBackdrop = document.getElementById('sidebar-backdrop');

const INTRO_DURATION_MS = 2100;
const introPromise = hasPriorSession
  ? Promise.resolve()
  : new Promise((resolve) => {
      setTimeout(() => {
        state.introCompleted = true;
        resolve();
      }, INTRO_DURATION_MS);
    });

async function waitForIntroIfNeeded() {
  if (!state.introCompleted) {
    await introPromise;
  }
}

function showLoginError(message) {
  if (!loginErrorBox || !loginErrorText) return;
  loginErrorText.textContent = message;
  loginErrorBox.classList.remove('hidden');
}

function clearLoginError() {
  loginErrorBox?.classList.add('hidden');
}

let screenTransitionTimer = null;

function showScreen(screen) {
  clearTimeout(screenTransitionTimer);
  if (screen === 'splash') {
    splashEl.classList.remove('hidden', 'splash-leaving');
    loginScreenEl.classList.add('hidden');
    appShellEl.classList.add('hidden');
    refreshIcons();
    return;
  }

  const revealTarget = () => {
    splashEl.classList.add('hidden');
    splashEl.classList.remove('splash-leaving');
    loginScreenEl.classList.toggle('hidden', screen !== 'login');
    appShellEl.classList.toggle('hidden', screen !== 'app');
    refreshIcons();
  };

  if (!splashEl.classList.contains('hidden')) {
    splashEl.classList.add('splash-leaving');
    const delay = splashEl.classList.contains('splash-fast-resume') ? 160 : 420;
    screenTransitionTimer = setTimeout(revealTarget, delay);
  } else {
    revealTarget();
  }
}

function getCleanPath(rawPath = window.location.pathname) {
  if (!rawPath || rawPath === '/' || rawPath === '/index.html') return '/dashboard';
  if (rawPath === '/login') return '/login';
  return ROUTES[rawPath] ? rawPath : '/dashboard';
}

function updateActiveNav(path) {
  document.querySelectorAll('[data-route]').forEach((el) => {
    const r = el.getAttribute('data-route');
    if (el.classList.contains('nav-item') || el.classList.contains('bottom-nav-item')) {
      el.classList.toggle('active', r === path);
    }
  });
}

function closeMobileSidebar() {
  sidebarEl.classList.remove('mobile-open');
  sidebarBackdrop.classList.add('hidden');
}

function openMobileSidebar() {
  sidebarEl.classList.add('mobile-open');
  sidebarBackdrop.classList.remove('hidden');
}

async function refreshBadges() {
  if (!state.authenticated) return;
  try {
    const res = await api.get('/api/notifications');
    const c = res.counts;

    const notifBadges = [
      document.getElementById('nav-badge-notifications'),
      document.getElementById('topbar-badge-notifications')
    ];
    notifBadges.forEach((b) => {
      if (!b) return;
      b.textContent = String(c.unread);
      b.classList.toggle('hidden', c.unread <= 0);
    });

    const overdueBadges = [
      document.getElementById('nav-badge-overdue'),
      document.getElementById('mobile-badge-overdue')
    ];
    overdueBadges.forEach((b) => {
      if (!b) return;
      b.textContent = String(c.overdue);
      b.classList.toggle('hidden', c.overdue <= 0);
    });
  } catch {
    // non-fatal badge poll error
  }
}

function updateSettingsUI(newSettings) {
  if (!newSettings) return;
  state.settings = newSettings;
  const taglineEl = document.getElementById('topbar-tagline');
  if (taglineEl && newSettings.tagline) {
    taglineEl.textContent = newSettings.tagline;
  }
  document.title = `${newSettings.business_name || 'KS Finance'} — ${newSettings.tagline || 'Track • Collect • Grow'}`;
}

async function renderCurrentRoute() {
  if (!state.authenticated) return;

  let path = getCleanPath();
  if (path === '/login') {
    path = '/dashboard';
    window.history.replaceState({}, '', '/dashboard');
  }

  const routeDef = ROUTES[path] || ROUTES['/dashboard'];
  document.getElementById('page-title').textContent = routeDef.title;
  document.getElementById('topbar-ist-date').textContent = `IST • ${formatDateIN(state.todayIST)}`;
  updateActiveNav(path);
  closeMobileSidebar();
  destroyAllCharts();

  const ctx = {
    user: state.user,
    settings: state.settings,
    todayIST: state.todayIST,
    navigate,
    refreshBadges,
    updateSettings: updateSettingsUI,
    logout: handleLogout,
    canInstallPWA: () => Boolean(state.deferredInstallPrompt),
    promptInstallPWA: triggerPwaInstall
  };

  try {
    await routeDef.render(viewRoot, ctx);
  } catch (err) {
    console.error('View render error:', err);
    if (err.status === 401 || err.status === 403) {
      await handleUnauthorized(err.message);
      return;
    }
    viewRoot.innerHTML = `
      <div class="alert alert-danger">
        <i data-lucide="alert-circle"></i>
        <div>
          <strong>Could not load ${escapeHtml(routeDef.title)}</strong><br/>
          <span>${escapeHtml(err.message || 'Please check database/network connection and try again.')}</span>
        </div>
      </div>
    `;
    refreshIcons();
  }
}

function navigate(targetUrl) {
  if (!state.authenticated) return;
  const url = new URL(targetUrl, window.location.origin);
  window.history.pushState({}, '', url.pathname + url.search);
  renderCurrentRoute();
}

window.__ksNavigate = navigate;

async function handleUnauthorized(message) {
  state.authenticated = false;
  state.user = null;
  localStorage.removeItem(ALREADY_LOGGED_IN_KEY);
  try {
    await signOutAdmin();
  } catch {
    // ignore
  }
  window.history.replaceState({}, '', '/login');
  showScreen('login');
  if (message) showLoginError(message);
}

async function handleLogout() {
  state.authenticated = false;
  state.user = null;
  localStorage.removeItem(ALREADY_LOGGED_IN_KEY);
  await signOutAdmin();
  window.history.replaceState({}, '', '/login');
  showScreen('login');
  showToast('Signed out of KS Finance.', 'info');
}

function updateAdminProfileUI(user) {
  const nameEl = document.getElementById('sidebar-admin-name');
  const emailEl = document.getElementById('sidebar-admin-email');
  const avatarEl = document.getElementById('sidebar-admin-avatar');
  if (nameEl) nameEl.textContent = user.name || 'KS Admin';
  if (emailEl) emailEl.textContent = user.email || '';
  if (avatarEl) {
    if (user.picture) {
      avatarEl.innerHTML = `<img src="${user.picture}" alt="Admin" referrerpolicy="no-referrer" />`;
    } else {
      const initials = (user.name || user.email || 'KS').slice(0, 2).toUpperCase();
      avatarEl.textContent = initials;
    }
  }
}

async function verifySessionWithBackend(firebaseUser) {
  if (!firebaseUser) {
    localStorage.removeItem(ALREADY_LOGGED_IN_KEY);
    await waitForIntroIfNeeded();
    state.authenticated = false;
    state.user = null;
    if (window.location.pathname !== '/login') {
      window.history.replaceState({}, '', '/login');
    }
    showScreen('login');
    return;
  }

  if (!state.introCompleted) {
    showScreen('splash');
  } else if (splashStatusEl && !splashEl.classList.contains('hidden')) {
    splashStatusEl.textContent = 'Opening KS Finance...';
  }

  try {
    const [session] = await Promise.all([api.get('/api/auth'), waitForIntroIfNeeded()]);
    state.authenticated = true;
    state.user = session.user;
    state.todayIST = session.today_ist || getTodayISTClient();
    localStorage.setItem(ALREADY_LOGGED_IN_KEY, '1');
    updateSettingsUI(session.settings);
    updateAdminProfileUI(session.user);
    clearLoginError();
    showScreen('app');
    await Promise.all([renderCurrentRoute(), refreshBadges()]);
  } catch (err) {
    await waitForIntroIfNeeded();
    if (err.status === 401 || err.status === 403) {
      await handleUnauthorized(err.message || 'Authorization failed.');
      return;
    }
    // Preserve persistent login if this is a transient server/network error
    state.authenticated = false;
    showScreen('login');
    showLoginError(err.message || 'Could not reach server. Please retry without re-authenticating.');
  }
}

async function triggerPwaInstall() {
  if (!state.deferredInstallPrompt) return;
  state.deferredInstallPrompt.prompt();
  const choice = await state.deferredInstallPrompt.userChoice;
  if (choice?.outcome === 'accepted') {
    showToast('KS Finance installed!', 'success');
  }
  state.deferredInstallPrompt = null;
  document.getElementById('install-pwa-btn')?.classList.add('hidden');
}

function bindGlobalEvents() {
  // Desktop sidebar collapse state persistence
  const savedCollapsed = localStorage.getItem('ks_sidebar_collapsed') === '1';
  if (savedCollapsed && window.innerWidth > 900) {
    sidebarEl.classList.add('collapsed');
  }

  document.getElementById('sidebar-collapse-btn')?.addEventListener('click', () => {
    sidebarEl.classList.toggle('collapsed');
    localStorage.setItem('ks_sidebar_collapsed', sidebarEl.classList.contains('collapsed') ? '1' : '0');
  });

  document.getElementById('mobile-menu-btn')?.addEventListener('click', openMobileSidebar);
  document.getElementById('mobile-more-btn')?.addEventListener('click', openMobileSidebar);
  sidebarBackdrop?.addEventListener('click', closeMobileSidebar);

  document.getElementById('sidebar-logout-btn')?.addEventListener('click', handleLogout);

  // Intercept SPA route links
  document.addEventListener('click', (e) => {
    const link = e.target.closest('a[data-route]');
    if (!link) return;
    e.preventDefault();
    const target = link.getAttribute('href') || link.getAttribute('data-route');
    navigate(target);
  });

  window.addEventListener('popstate', () => {
    if (state.authenticated) renderCurrentRoute();
  });

  // Google Sign-In
  const popupBtn = document.getElementById('google-signin-btn');
  const redirectBtn = document.getElementById('google-redirect-btn');

  popupBtn?.addEventListener('click', async () => {
    clearLoginError();
    popupBtn.disabled = true;
    try {
      await signInWithGooglePopup();
    } catch (err) {
      if (err?.code === 'auth/popup-blocked') {
        showLoginError('Popup was blocked by your browser. Click the redirect sign-in button below.');
      } else if (err?.code !== 'auth/popup-closed-by-user') {
        showLoginError(err.message || 'Google Sign-In failed.');
      }
    } finally {
      popupBtn.disabled = false;
    }
  });

  redirectBtn?.addEventListener('click', async () => {
    clearLoginError();
    try {
      await signInWithGoogleRedirect();
    } catch (err) {
      showLoginError(err.message || 'Redirect Sign-In failed.');
    }
  });

  // PWA Install event
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    state.deferredInstallPrompt = e;
    document.getElementById('install-pwa-btn')?.classList.remove('hidden');
  });

  document.getElementById('install-pwa-btn')?.addEventListener('click', triggerPwaInstall);

  // Service Worker registration
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch((err) => {
      console.warn('SW registration skipped:', err);
    });
  }
}

async function initApp() {
  bindGlobalEvents();
  refreshIcons();

  try {
    await resolvePendingRedirect();
  } catch (err) {
    showLoginError(err.message || 'Sign-in redirect failed.');
  }

  subscribeAuthState((firebaseUser) => {
    verifySessionWithBackend(firebaseUser);
  });

  // Periodically refresh IST date & alert badges while open
  setInterval(() => {
    if (state.authenticated) {
      state.todayIST = getTodayISTClient();
      refreshBadges();
    }
  }, 120000);
}

initApp();
