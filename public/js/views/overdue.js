import { api } from '../api.js';
import {
  buildWhatsAppUrl,
  escapeHtml,
  exportToCsv,
  formatDateIN,
  formatINR,
  formatWhatsappReminder,
  openCustomerProfileModal,
  openEditLoanModal,
  openPaymentModal,
  refreshIcons,
  renderStatusBadge
} from '../utils.js';

export async function renderOverdue(root, ctx) {
  let activeTab = 'overdue';
  let searchTerm = '';

  root.innerHTML = `
    <section class="kpi-grid" id="od-kpis"></section>
    <div class="card">
      <div class="card-header">
        <div class="card-title-group">
          <h3><i data-lucide="alert-triangle" style="color:var(--danger)"></i>Due &amp; Overdue Recovery Center</h3>
          <p>Automatic status &amp; overdue days calculated strictly in Asia/Kolkata (IST)</p>
        </div>
        <button type="button" class="btn btn-outline btn-sm" id="od-export-btn"><i data-lucide="download"></i>Export CSV</button>
      </div>
      <div class="card-body">
        <div class="filter-tabs" id="od-tabs"></div>
        <div class="toolbar">
          <div class="search-input-wrap">
            <i data-lucide="search"></i>
            <input id="od-search" type="search" class="input" placeholder="Search customer, mobile, place, loan..." />
          </div>
        </div>
        <div id="od-list-region"><div class="spinner"></div></div>
      </div>
    </div>
  `;

  refreshIcons();
  let currentDisplayed = [];

  async function loadOverdue() {
    const res = await api.get('/api/loans?status=Active');
    const allActive = res.loans;

    const overdueLoans = allActive
      .filter((l) => l.status === 'Overdue')
      .sort((a, b) => b.overdue_days - a.overdue_days || b.remaining_balance - a.remaining_balance);
    const dueTodayLoans = allActive.filter((l) => l.status === 'Due Today');
    const upcomingSoonLoans = allActive
      .filter((l) => l.status === 'Upcoming' && l.days_until_due <= 7)
      .sort((a, b) => a.days_until_due - b.days_until_due);

    const overdueBal = overdueLoans.reduce((s, l) => s + l.remaining_balance, 0);
    const dueTodayBal = dueTodayLoans.reduce((s, l) => s + l.remaining_balance, 0);
    const maxDays = overdueLoans.length ? overdueLoans[0].overdue_days : 0;

    root.querySelector('#od-kpis').innerHTML = `
      <div class="kpi-card kpi-danger">
        <span class="kpi-label">Overdue Accounts</span>
        <div class="kpi-value text-danger">${overdueLoans.length}</div>
        <div class="kpi-sub">Total overdue balance: ${formatINR(overdueBal)}</div>
      </div>
      <div class="kpi-card kpi-gold">
        <span class="kpi-label">Due Today Accounts</span>
        <div class="kpi-value">${dueTodayLoans.length}</div>
        <div class="kpi-sub">Remaining today: ${formatINR(dueTodayBal)}</div>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Upcoming (Next 7 Days)</span>
        <div class="kpi-value">${upcomingSoonLoans.length}</div>
        <div class="kpi-sub">Scheduled near-term dues</div>
      </div>
      <div class="kpi-card kpi-navy">
        <span class="kpi-label">Max Overdue Duration</span>
        <div class="kpi-value">${maxDays} day${maxDays === 1 ? '' : 's'}</div>
        <div class="kpi-sub">IST today: ${formatDateIN(res.today_ist)}</div>
      </div>
    `;

    const tabDefs = [
      { key: 'overdue', label: `Overdue (${overdueLoans.length})` },
      { key: 'due_today', label: `Due Today (${dueTodayLoans.length})` },
      { key: 'upcoming', label: `Upcoming 7 Days (${upcomingSoonLoans.length})` }
    ];

    const tabsEl = root.querySelector('#od-tabs');
    tabsEl.innerHTML = tabDefs
      .map(
        (t) =>
          `<button type="button" class="filter-tab ${activeTab === t.key ? 'active' : ''}" data-tab="${t.key}">${t.label}</button>`
      )
      .join('');

    tabsEl.querySelectorAll('.filter-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTab = btn.dataset.tab;
        loadOverdue();
      });
    });

    let list = overdueLoans;
    if (activeTab === 'due_today') list = dueTodayLoans;
    else if (activeTab === 'upcoming') list = upcomingSoonLoans;

    const q = searchTerm.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (l) =>
          l.customer_name.toLowerCase().includes(q) ||
          l.customer_mobile.toLowerCase().includes(q) ||
          l.customer_place.toLowerCase().includes(q) ||
          l.loan_code.toLowerCase().includes(q)
      );
    }
    currentDisplayed = list;

    const region = root.querySelector('#od-list-region');
    if (!list.length) {
      region.innerHTML = `
        <div class="empty-state">
          <i data-lucide="shield-check"></i>
          <h4>No accounts in this category</h4>
          <p>Everything in this segment is clear.</p>
        </div>
      `;
      refreshIcons();
      return;
    }

    region.innerHTML = `
      <div class="table-wrap desktop-table-only">
        <table class="data-table">
          <thead>
            <tr>
              <th>Customer</th>
              <th>Loan</th>
              <th>Due Date</th>
              <th>Status (IST)</th>
              <th class="text-right">Installment</th>
              <th class="text-right">Collected</th>
              <th class="text-right">Remaining</th>
              <th class="text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            ${list
              .map((l) => {
                const waMsg = formatWhatsappReminder(ctx.settings?.whatsapp_template, {
                  name: l.customer_name,
                  balance: l.remaining_balance,
                  dueDate: l.due_date,
                  businessName: ctx.settings?.business_name || 'KS Finance'
                });
                return `
                <tr>
                  <td>
                    <a href="#" class="cell-primary od-open-cust" data-cust-id="${l.customer_id}">${escapeHtml(l.customer_name)}</a>
                    <span class="cell-sub">${escapeHtml(l.customer_mobile)} • ${escapeHtml(l.customer_place)}</span>
                  </td>
                  <td>${escapeHtml(l.loan_code)}</td>
                  <td>${formatDateIN(l.due_date)}</td>
                  <td>${renderStatusBadge(l.status, l.overdue_days)}</td>
                  <td class="text-right money">${formatINR(l.collection_amount)}</td>
                  <td class="text-right money text-success">${formatINR(l.total_collected)}</td>
                  <td class="text-right money text-danger">${formatINR(l.remaining_balance)}</td>
                  <td>
                    <div class="row-actions">
                      <button type="button" class="btn btn-success btn-sm od-collect-btn" data-id="${l.id}">Collect</button>
                      <a href="tel:${escapeHtml(l.customer_mobile)}" class="btn btn-outline btn-sm" title="Call Customer"><i data-lucide="phone"></i></a>
                      <a href="${buildWhatsAppUrl(l.customer_mobile, waMsg)}" target="_blank" rel="noopener" class="btn btn-outline btn-sm" title="WhatsApp Reminder"><i data-lucide="message-circle"></i></a>
                      <button type="button" class="btn btn-outline btn-sm od-edit-btn" data-id="${l.id}" title="Edit / Extend Due Date"><i data-lucide="calendar-clock"></i></button>
                    </div>
                  </td>
                </tr>
              `;
              })
              .join('')}
          </tbody>
        </table>
      </div>

      <div class="mobile-cards">
        ${list
          .map((l) => {
            const waMsg = formatWhatsappReminder(ctx.settings?.whatsapp_template, {
              name: l.customer_name,
              balance: l.remaining_balance,
              dueDate: l.due_date,
              businessName: ctx.settings?.business_name || 'KS Finance'
            });
            return `
          <div class="mobile-record-card">
            <div class="mobile-record-head">
              <div>
                <a href="#" class="cell-primary od-open-cust" data-cust-id="${l.customer_id}">${escapeHtml(l.customer_name)}</a>
                <span class="cell-sub">${escapeHtml(l.loan_code)} • ${escapeHtml(l.customer_mobile)}</span>
              </div>
              ${renderStatusBadge(l.status, l.overdue_days)}
            </div>
            <div class="mobile-record-grid">
              <div><label>Remaining</label><strong class="text-danger">${formatINR(l.remaining_balance)}</strong></div>
              <div><label>Installment</label><strong>${formatINR(l.collection_amount)}</strong></div>
              <div><label>Due Date</label><span>${formatDateIN(l.due_date)}</span></div>
              <div><label>Place</label><span>${escapeHtml(l.customer_place)}</span></div>
            </div>
            <div class="mobile-record-actions">
              <button type="button" class="btn btn-success btn-sm od-collect-btn" data-id="${l.id}">Collect</button>
              <a href="tel:${escapeHtml(l.customer_mobile)}" class="btn btn-outline btn-sm"><i data-lucide="phone"></i>Call</a>
              <a href="${buildWhatsAppUrl(l.customer_mobile, waMsg)}" target="_blank" rel="noopener" class="btn btn-outline btn-sm"><i data-lucide="message-circle"></i>WhatsApp</a>
              <button type="button" class="btn btn-outline btn-sm od-edit-btn" data-id="${l.id}">Reschedule</button>
            </div>
          </div>
        `;
          })
          .join('')}
      </div>
    `;

    refreshIcons();

    region.querySelectorAll('.od-open-cust').forEach((el) => {
      el.addEventListener('click', async (e) => {
        e.preventDefault();
        await openCustomerProfileModal(Number(el.dataset.custId), {
          settings: ctx.settings,
          onChanged: async () => {
            await ctx.refreshBadges();
            await loadOverdue();
          }
        });
      });
    });

    region.querySelectorAll('.od-collect-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const loan = list.find((l) => l.id === Number(btn.dataset.id));
        if (loan) {
          openPaymentModal(loan, {
            onSuccess: async () => {
              await ctx.refreshBadges();
              await loadOverdue();
            }
          });
        }
      });
    });

    region.querySelectorAll('.od-edit-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const loan = list.find((l) => l.id === Number(btn.dataset.id));
        if (loan) {
          openEditLoanModal(loan, async () => {
            await ctx.refreshBadges();
            await loadOverdue();
          });
        }
      });
    });
  }

  root.querySelector('#od-search')?.addEventListener('input', (e) => {
    searchTerm = e.target.value;
    loadOverdue();
  });

  root.querySelector('#od-export-btn')?.addEventListener('click', () => {
    exportToCsv(
      `ks-finance-${activeTab}-${ctx.todayIST}.csv`,
      [
        { label: 'Loan Code', key: 'loan_code' },
        { label: 'Customer', key: 'customer_name' },
        { label: 'Mobile', key: 'customer_mobile' },
        { label: 'Place', key: 'customer_place' },
        { label: 'Due Date', key: 'due_date' },
        { label: 'Status', key: 'status' },
        { label: 'Overdue Days', key: 'overdue_days' },
        { label: 'Remaining Balance', key: 'remaining_balance' }
      ],
      currentDisplayed
    );
  });

  await loadOverdue();
}
