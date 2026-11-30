import { api } from '../api.js';
import {
  confirmAction,
  escapeHtml,
  exportToCsv,
  formatDateIN,
  formatINR,
  openCustomerProfileModal,
  openEditLoanModal,
  openPaymentModal,
  refreshIcons,
  renderStatusBadge,
  showToast
} from '../utils.js';

export async function renderMoneyGiven(root, ctx) {
  const state = { search: '', status: 'All', from: '', to: '' };

  root.innerHTML = `
    <section class="kpi-grid" id="mg-kpi-strip"></section>
    <div class="card">
      <div class="card-header">
        <div class="card-title-group">
          <h3><i data-lucide="banknote"></i>Money Given Records</h3>
          <p>Complete disbursement register of all loans issued</p>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button type="button" class="btn btn-outline btn-sm" id="mg-export-btn"><i data-lucide="download"></i>Export CSV</button>
          <a href="/add-customer" class="btn btn-primary btn-sm" data-route="/add-customer"><i data-lucide="plus"></i>Give Money / Add Loan</a>
        </div>
      </div>
      <div class="card-body">
        <div class="toolbar">
          <div class="toolbar-group">
            <div class="search-input-wrap">
              <i data-lucide="search"></i>
              <input id="mg-search" type="search" class="input" placeholder="Search loan code, customer, mobile..." />
            </div>
            <select id="mg-status" class="select select-inline">
              <option value="All">All Statuses</option>
              <option value="Overdue">Overdue</option>
              <option value="Due Today">Due Today</option>
              <option value="Upcoming">Upcoming</option>
              <option value="Active">Active (Balance &gt; 0)</option>
              <option value="Completed">Completed</option>
            </select>
            <input id="mg-from" type="date" class="input" style="width:auto" title="Given From Date" />
            <input id="mg-to" type="date" class="input" style="width:auto" title="Given To Date" />
          </div>
        </div>
        <div id="mg-table-region"><div class="spinner"></div></div>
      </div>
    </div>
  `;

  refreshIcons();
  let lastLoans = [];

  async function loadLoans() {
    const params = new URLSearchParams();
    if (state.search) params.set('search', state.search);
    if (state.status !== 'All') params.set('status', state.status);
    if (state.from) params.set('from', state.from);
    if (state.to) params.set('to', state.to);

    const data = await api.get(`/api/loans?${params.toString()}`);
    lastLoans = data.loans;
    const s = data.summary;

    root.querySelector('#mg-kpi-strip').innerHTML = `
      <div class="kpi-card kpi-navy">
        <span class="kpi-label">Loans Shown</span>
        <div class="kpi-value">${s.total_loans}</div>
        <div class="kpi-sub">${s.completed_count} completed</div>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Total Money Given</span>
        <div class="kpi-value">${formatINR(s.total_amount_given)}</div>
        <div class="kpi-sub">Collectible: ${formatINR(s.total_collectible)}</div>
      </div>
      <div class="kpi-card kpi-green">
        <span class="kpi-label">Total Collected</span>
        <div class="kpi-value">${formatINR(s.total_collected)}</div>
        <div class="kpi-sub">${s.due_today_count} due today</div>
      </div>
      <div class="kpi-card kpi-danger">
        <span class="kpi-label">Outstanding Balance</span>
        <div class="kpi-value">${formatINR(s.total_outstanding)}</div>
        <div class="kpi-sub">${s.overdue_count} overdue loans</div>
      </div>
    `;

    const region = root.querySelector('#mg-table-region');
    if (!lastLoans.length) {
      region.innerHTML = `
        <div class="empty-state">
          <i data-lucide="banknote"></i>
          <h4>No money given records match</h4>
          <p>Change filters or issue a new loan.</p>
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
              <th>Loan ID</th>
              <th>Customer</th>
              <th>Given Date</th>
              <th>Due Date</th>
              <th class="text-right">Amount Given</th>
              <th class="text-right">Collection Amt</th>
              <th class="text-right">Collected</th>
              <th class="text-right">Remaining</th>
              <th>Status</th>
              <th class="text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            ${lastLoans
              .map(
                (l) => `
              <tr>
                <td>
                  <strong>${escapeHtml(l.loan_code)}</strong>
                  <span class="cell-sub">${escapeHtml(l.collection_frequency)}</span>
                </td>
                <td>
                  <a href="#" class="cell-primary mg-view-cust" data-cust-id="${l.customer_id}">${escapeHtml(l.customer_name)}</a>
                  <span class="cell-sub">${escapeHtml(l.customer_mobile)} • ${escapeHtml(l.customer_place)}</span>
                </td>
                <td>${formatDateIN(l.money_given_date)}</td>
                <td>${formatDateIN(l.due_date)}</td>
                <td class="text-right money">${formatINR(l.amount_given)}</td>
                <td class="text-right money">${formatINR(l.collection_amount)}</td>
                <td class="text-right money text-success">${formatINR(l.total_collected)}</td>
                <td class="text-right money ${l.remaining_balance > 0 ? 'text-danger' : 'text-success'}">${formatINR(l.remaining_balance)}</td>
                <td>${renderStatusBadge(l.status, l.overdue_days)}</td>
                <td>
                  <div class="row-actions">
                    ${l.remaining_balance > 0 ? `<button type="button" class="btn btn-success btn-sm mg-collect-btn" data-id="${l.id}">Collect</button>` : ''}
                    <button type="button" class="btn btn-outline btn-sm mg-edit-btn" data-id="${l.id}" title="Edit Loan"><i data-lucide="pencil"></i></button>
                    <button type="button" class="btn btn-ghost btn-sm text-danger mg-del-btn" data-id="${l.id}" data-code="${escapeHtml(l.loan_code)}" title="Delete Loan"><i data-lucide="trash-2"></i></button>
                  </div>
                </td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>
      </div>

      <div class="mobile-cards">
        ${lastLoans
          .map(
            (l) => `
          <div class="mobile-record-card">
            <div class="mobile-record-head">
              <div>
                <strong>${escapeHtml(l.loan_code)}</strong> • <a href="#" class="mg-view-cust text-royal" data-cust-id="${l.customer_id}">${escapeHtml(l.customer_name)}</a>
                <span class="cell-sub">${escapeHtml(l.customer_mobile)} • ${escapeHtml(l.collection_frequency)}</span>
              </div>
              ${renderStatusBadge(l.status, l.overdue_days)}
            </div>
            <div class="mobile-record-grid">
              <div><label>Amount Given</label><strong>${formatINR(l.amount_given)}</strong></div>
              <div><label>Installment</label><strong>${formatINR(l.collection_amount)}</strong></div>
              <div><label>Collected</label><strong class="text-success">${formatINR(l.total_collected)}</strong></div>
              <div><label>Remaining</label><strong class="${l.remaining_balance > 0 ? 'text-danger' : 'text-success'}">${formatINR(l.remaining_balance)}</strong></div>
              <div><label>Given Date</label><span>${formatDateIN(l.money_given_date)}</span></div>
              <div><label>Due Date</label><span>${formatDateIN(l.due_date)}</span></div>
            </div>
            <div class="mobile-record-actions">
              ${l.remaining_balance > 0 ? `<button type="button" class="btn btn-success btn-sm mg-collect-btn" data-id="${l.id}">Collect</button>` : ''}
              <button type="button" class="btn btn-outline btn-sm mg-edit-btn" data-id="${l.id}">Edit</button>
              <button type="button" class="btn btn-ghost btn-sm text-danger mg-del-btn" data-id="${l.id}" data-code="${escapeHtml(l.loan_code)}">Delete</button>
            </div>
          </div>
        `
          )
          .join('')}
      </div>
    `;

    refreshIcons();

    region.querySelectorAll('.mg-view-cust').forEach((el) => {
      el.addEventListener('click', async (e) => {
        e.preventDefault();
        await openCustomerProfileModal(Number(el.dataset.custId), {
          settings: ctx.settings,
          onChanged: async () => {
            await ctx.refreshBadges();
            await loadLoans();
          }
        });
      });
    });

    region.querySelectorAll('.mg-collect-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const loan = lastLoans.find((l) => l.id === Number(btn.dataset.id));
        if (loan) {
          openPaymentModal(loan, {
            onSuccess: async () => {
              await ctx.refreshBadges();
              await loadLoans();
            }
          });
        }
      });
    });

    region.querySelectorAll('.mg-edit-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const loan = lastLoans.find((l) => l.id === Number(btn.dataset.id));
        if (loan) {
          openEditLoanModal(loan, async () => {
            await ctx.refreshBadges();
            await loadLoans();
          });
        }
      });
    });

    region.querySelectorAll('.mg-del-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const ok = await confirmAction({
          title: `Delete ${btn.dataset.code}?`,
          message: 'This removes this loan record and all payments linked to it.',
          confirmLabel: 'Delete Loan',
          danger: true
        });
        if (!ok) return;
        await api.delete(`/api/loans/${btn.dataset.id}`);
        showToast('Loan deleted.', 'success');
        await ctx.refreshBadges();
        await loadLoans();
      });
    });
  }

  let timer = null;
  root.querySelector('#mg-search')?.addEventListener('input', (e) => {
    state.search = e.target.value;
    clearTimeout(timer);
    timer = setTimeout(loadLoans, 220);
  });
  root.querySelector('#mg-status')?.addEventListener('change', (e) => {
    state.status = e.target.value;
    loadLoans();
  });
  root.querySelector('#mg-from')?.addEventListener('change', (e) => {
    state.from = e.target.value;
    loadLoans();
  });
  root.querySelector('#mg-to')?.addEventListener('change', (e) => {
    state.to = e.target.value;
    loadLoans();
  });
  root.querySelector('#mg-export-btn')?.addEventListener('click', () => {
    exportToCsv(
      `ks-finance-money-given-${ctx.todayIST}.csv`,
      [
        { label: 'Loan Code', key: 'loan_code' },
        { label: 'Customer', key: 'customer_name' },
        { label: 'Mobile', key: 'customer_mobile' },
        { label: 'Place', key: 'customer_place' },
        { label: 'Given Date', key: 'money_given_date' },
        { label: 'Due Date', key: 'due_date' },
        { label: 'Amount Given', key: 'amount_given' },
        { label: 'Total Collectible', key: 'total_collectible' },
        { label: 'Collection Amount', key: 'collection_amount' },
        { label: 'Total Collected', key: 'total_collected' },
        { label: 'Remaining Balance', key: 'remaining_balance' },
        { label: 'Status', key: 'status' },
        { label: 'Overdue Days', key: 'overdue_days' }
      ],
      lastLoans
    );
  });

  await loadLoans();
}
