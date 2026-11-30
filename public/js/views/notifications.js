import { api } from '../api.js';
import {
  buildWhatsAppUrl,
  escapeHtml,
  formatINR,
  formatWhatsappReminder,
  openCustomerProfileModal,
  openPaymentModal,
  refreshIcons,
  showToast
} from '../utils.js';

export async function renderNotifications(root, ctx) {
  let activeFilter = 'all';

  root.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div class="card-title-group">
          <h3><i data-lucide="bell"></i>Notifications &amp; Due Alerts</h3>
          <p>Automated IST alerts for overdue loans, today's dues, upcoming reminders &amp; completions</p>
        </div>
        <button type="button" class="btn btn-outline btn-sm" id="notif-mark-all-btn">
          <i data-lucide="check-check"></i>Mark All Read
        </button>
      </div>
      <div class="card-body">
        <div class="filter-tabs" id="notif-tabs"></div>
        <div id="notif-list-region"><div class="spinner"></div></div>
      </div>
    </div>
  `;

  refreshIcons();
  let allNotifications = [];

  async function loadNotifications() {
    const data = await api.get('/api/notifications');
    allNotifications = data.notifications;
    const c = data.counts;

    const tabDefs = [
      { key: 'all', label: `All (${c.total})` },
      { key: 'unread', label: `Unread (${c.unread})` },
      { key: 'overdue', label: `Overdue (${c.overdue})` },
      { key: 'due_today', label: `Due Today (${c.due_today})` },
      { key: 'upcoming', label: `Upcoming (${c.upcoming})` },
      { key: 'completed', label: `Completed (${c.completed})` }
    ];

    const tabsEl = root.querySelector('#notif-tabs');
    tabsEl.innerHTML = tabDefs
      .map(
        (t) =>
          `<button type="button" class="filter-tab ${activeFilter === t.key ? 'active' : ''}" data-filter="${t.key}">${t.label}</button>`
      )
      .join('');

    tabsEl.querySelectorAll('.filter-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeFilter = btn.dataset.filter;
        loadNotifications();
      });
    });

    let items = allNotifications;
    if (activeFilter === 'unread') items = items.filter((n) => !n.is_read);
    else if (activeFilter !== 'all') items = items.filter((n) => n.type === activeFilter);

    const region = root.querySelector('#notif-list-region');
    if (!items.length) {
      region.innerHTML = `
        <div class="empty-state">
          <i data-lucide="bell-off"></i>
          <h4>No notifications in this view</h4>
          <p>You're all caught up!</p>
        </div>
      `;
      refreshIcons();
      return;
    }

    const iconFor = (type) => {
      if (type === 'overdue') return 'alert-triangle';
      if (type === 'due_today') return 'clock';
      if (type === 'upcoming') return 'calendar';
      return 'check-circle-2';
    };

    region.innerHTML = `
      <div class="notif-list">
        ${items
          .map((n) => {
            const waText = formatWhatsappReminder(ctx.settings?.whatsapp_template, {
              name: n.customer_name,
              balance: n.remaining_balance,
              dueDate: n.due_date,
              businessName: ctx.settings?.business_name || 'KS Finance'
            });
            return `
          <div class="notif-card severity-${n.severity} ${n.is_read ? '' : 'unread'}">
            <div class="notif-main">
              <div class="notif-icon"><i data-lucide="${iconFor(n.type)}"></i></div>
              <div>
                <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
                  <strong>${escapeHtml(n.title)}</strong>
                  ${!n.is_read ? `<span class="badge badge-royal">New</span>` : ''}
                </div>
                <p style="margin:4px 0 0;color:var(--text-muted);font-size:0.88rem">${escapeHtml(n.message)}</p>
              </div>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
              ${
                n.remaining_balance > 0
                  ? `<button type="button" class="btn btn-success btn-sm notif-collect-btn" data-loan-id="${n.loan_id}">Collect</button>
                     <a href="${buildWhatsAppUrl(n.customer_mobile, waText)}" target="_blank" rel="noopener" class="btn btn-outline btn-sm"><i data-lucide="message-circle"></i>WA</a>`
                  : ''
              }
              <button type="button" class="btn btn-outline btn-sm notif-profile-btn" data-cust-id="${n.customer_id}">Profile</button>
              ${
                !n.is_read
                  ? `<button type="button" class="btn btn-ghost btn-sm notif-read-btn" data-key="${escapeHtml(n.alert_key)}">Mark Read</button>`
                  : ''
              }
            </div>
          </div>
        `;
          })
          .join('')}
      </div>
    `;

    refreshIcons();

    region.querySelectorAll('.notif-read-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await api.post('/api/notifications', { action: 'mark_read', alert_key: btn.dataset.key });
        await ctx.refreshBadges();
        await loadNotifications();
      });
    });

    region.querySelectorAll('.notif-profile-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await openCustomerProfileModal(Number(btn.dataset.custId), {
          settings: ctx.settings,
          onChanged: async () => {
            await ctx.refreshBadges();
            await loadNotifications();
          }
        });
      });
    });

    region.querySelectorAll('.notif-collect-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const res = await api.get(`/api/loans/${btn.dataset.loanId}`);
        openPaymentModal(res.loan, {
          onSuccess: async () => {
            await ctx.refreshBadges();
            await loadNotifications();
          }
        });
      });
    });
  }

  root.querySelector('#notif-mark-all-btn')?.addEventListener('click', async () => {
    const unreadKeys = allNotifications.filter((n) => !n.is_read).map((n) => n.alert_key);
    if (!unreadKeys.length) {
      showToast('All alerts are already marked read.', 'info');
      return;
    }
    await api.post('/api/notifications', { action: 'mark_all_read', alert_keys: unreadKeys });
    showToast('All alerts marked as read.', 'success');
    await ctx.refreshBadges();
    await loadNotifications();
  });

  await loadNotifications();
}
