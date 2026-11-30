import { api } from '../api.js';
import { renderDailyCollectionChart, renderMonthlyTrendChart } from '../charts.js';
import {
  escapeHtml,
  formatDateIN,
  formatINR,
  openCustomerProfileModal,
  openPaymentModal,
  openReceiptModal,
  refreshIcons,
  renderStatusBadge
} from '../utils.js';

export async function renderDashboard(root, ctx) {
  root.innerHTML = `<div class="card"><div class="card-body"><div class="spinner"></div></div></div>`;
  const data = await api.get('/api/dashboard');
  const { kpis, todays_due_loans, overdue_loans, recent_transactions, charts, today_ist } = data;

  const recoveryPct =
    kpis.total_collectible > 0
      ? Math.round((kpis.total_collected / kpis.total_collectible) * 1000) / 10
      : 0;

  root.innerHTML = `
    ${
      kpis.overdue_count > 0
        ? `
      <div class="alert alert-danger" role="alert">
        <i data-lucide="alert-triangle"></i>
        <div style="flex:1;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px">
          <div>
            <strong>Overdue Alert (${formatDateIN(today_ist)} • IST):</strong>
            ${kpis.overdue_count} loan account${kpis.overdue_count === 1 ? '' : 's'} overdue with
            <strong class="money">${formatINR(kpis.overdue_amount)}</strong> pending balance.
          </div>
          <a href="/overdue" class="btn btn-danger btn-sm" data-route="/overdue">Review Overdue</a>
        </div>
      </div>
    `
        : ''
    }

    <section class="kpi-grid">
      <div class="kpi-card kpi-navy">
        <div class="kpi-top">
          <span class="kpi-label">Total Customers</span>
          <div class="kpi-icon"><i data-lucide="users"></i></div>
        </div>
        <div class="kpi-value">${kpis.total_customers}</div>
        <div class="kpi-sub">${kpis.total_loans} total loan account${kpis.total_loans === 1 ? '' : 's'}</div>
      </div>

      <div class="kpi-card">
        <div class="kpi-top">
          <span class="kpi-label">Total Money Given</span>
          <div class="kpi-icon"><i data-lucide="banknote"></i></div>
        </div>
        <div class="kpi-value">${formatINR(kpis.total_money_given)}</div>
        <div class="kpi-sub">Total collectible: ${formatINR(kpis.total_collectible)}</div>
      </div>

      <div class="kpi-card kpi-green">
        <div class="kpi-top">
          <span class="kpi-label">Today's Collection</span>
          <div class="kpi-icon"><i data-lucide="indian-rupee"></i></div>
        </div>
        <div class="kpi-value">${formatINR(kpis.todays_collection)}</div>
        <div class="kpi-sub">${kpis.todays_payment_count} payment${kpis.todays_payment_count === 1 ? '' : 's'} today (IST)</div>
      </div>

      <div class="kpi-card kpi-green">
        <div class="kpi-top">
          <span class="kpi-label">This Month's Collection</span>
          <div class="kpi-icon"><i data-lucide="calendar-check"></i></div>
        </div>
        <div class="kpi-value">${formatINR(kpis.this_month_collection)}</div>
        <div class="kpi-sub">${kpis.this_month_payment_count} entries • Expenses: ${formatINR(kpis.this_month_expenses)}</div>
      </div>

      <div class="kpi-card kpi-green">
        <div class="kpi-top">
          <span class="kpi-label">Total Collected</span>
          <div class="kpi-icon"><i data-lucide="trending-up"></i></div>
        </div>
        <div class="kpi-value">${formatINR(kpis.total_collected)}</div>
        <div class="kpi-sub">Recovery rate: ${recoveryPct}%</div>
      </div>

      <div class="kpi-card kpi-gold">
        <div class="kpi-top">
          <span class="kpi-label">Outstanding Balance</span>
          <div class="kpi-icon"><i data-lucide="hourglass"></i></div>
        </div>
        <div class="kpi-value">${formatINR(kpis.outstanding_balance)}</div>
        <div class="kpi-sub">Across active accounts</div>
      </div>

      <div class="kpi-card kpi-gold">
        <div class="kpi-top">
          <span class="kpi-label">Today's Due Payments</span>
          <div class="kpi-icon"><i data-lucide="clock"></i></div>
        </div>
        <div class="kpi-value">${kpis.todays_due_count}</div>
        <div class="kpi-sub">Expected target: ${formatINR(kpis.todays_due_amount)}</div>
      </div>

      <div class="kpi-card kpi-danger">
        <div class="kpi-top">
          <span class="kpi-label">Overdue Customers</span>
          <div class="kpi-icon"><i data-lucide="alert-octagon"></i></div>
        </div>
        <div class="kpi-value text-danger">${kpis.overdue_count}</div>
        <div class="kpi-sub">Pending: ${formatINR(kpis.overdue_amount)}</div>
      </div>
    </section>

    <section class="grid-2">
      <div class="card">
        <div class="card-header">
          <div class="card-title-group">
            <h3><i data-lucide="bar-chart-2"></i>Daily Collection (Last 14 Days IST)</h3>
            <p>Collections vs money given per day</p>
          </div>
        </div>
        <div class="card-body">
          <div class="chart-box"><canvas id="dash-daily-chart"></canvas></div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div class="card-title-group">
            <h3><i data-lucide="line-chart"></i>Monthly Collection Trend (12 Months)</h3>
            <p>Collections, money given &amp; operating expenses</p>
          </div>
        </div>
        <div class="card-body">
          <div class="chart-box"><canvas id="dash-monthly-chart"></canvas></div>
        </div>
      </div>
    </section>

    <section class="grid-2">
      <div class="card">
        <div class="card-header">
          <div class="card-title-group">
            <h3><i data-lucide="clock"></i>Today's Due Payments (${todays_due_loans.length})</h3>
            <p>Due today (${formatDateIN(today_ist)})</p>
          </div>
          <a href="/daily-collection" class="btn btn-outline btn-sm" data-route="/daily-collection">Open Daily Register</a>
        </div>
        <div class="card-body" style="padding:0">
          ${
            todays_due_loans.length
              ? `
            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Customer</th>
                    <th class="text-right">Installment</th>
                    <th class="text-right">Balance</th>
                    <th class="text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  ${todays_due_loans
                    .slice(0, 8)
                    .map(
                      (l) => `
                    <tr>
                      <td>
                        <a href="#" class="cell-primary dash-open-cust" data-cust-id="${l.customer_id}">${escapeHtml(l.customer_name)}</a>
                        <span class="cell-sub">${escapeHtml(l.loan_code)} • ${escapeHtml(l.customer_mobile)}</span>
                      </td>
                      <td class="text-right money">${formatINR(Math.min(l.collection_amount, l.remaining_balance))}</td>
                      <td class="text-right money text-danger">${formatINR(l.remaining_balance)}</td>
                      <td class="text-right">
                        <button type="button" class="btn btn-success btn-sm dash-collect-btn" data-loan-id="${l.id}">Collect</button>
                      </td>
                    </tr>
                  `
                    )
                    .join('')}
                </tbody>
              </table>
            </div>
          `
              : `
            <div class="empty-state">
              <i data-lucide="check-circle-2"></i>
              <h4>No dues scheduled for today</h4>
              <p>All accounts due today are settled or none fall on ${formatDateIN(today_ist)}.</p>
            </div>
          `
          }
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div class="card-title-group">
            <h3><i data-lucide="alert-triangle" style="color:var(--danger)"></i>Overdue Customers (${overdue_loans.length})</h3>
            <p>Sorted by most days overdue (Asia/Kolkata)</p>
          </div>
          <a href="/overdue" class="btn btn-outline btn-sm" data-route="/overdue">View All</a>
        </div>
        <div class="card-body" style="padding:0">
          ${
            overdue_loans.length
              ? `
            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Customer</th>
                    <th>Status</th>
                    <th class="text-right">Balance</th>
                    <th class="text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  ${overdue_loans
                    .slice(0, 8)
                    .map(
                      (l) => `
                    <tr>
                      <td>
                        <a href="#" class="cell-primary dash-open-cust" data-cust-id="${l.customer_id}">${escapeHtml(l.customer_name)}</a>
                        <span class="cell-sub">Due: ${formatDateIN(l.due_date)} • ${escapeHtml(l.customer_mobile)}</span>
                      </td>
                      <td>${renderStatusBadge(l.status, l.overdue_days)}</td>
                      <td class="text-right money text-danger">${formatINR(l.remaining_balance)}</td>
                      <td class="text-right">
                        <button type="button" class="btn btn-success btn-sm dash-collect-btn" data-loan-id="${l.id}">Collect</button>
                      </td>
                    </tr>
                  `
                    )
                    .join('')}
                </tbody>
              </table>
            </div>
          `
              : `
            <div class="empty-state">
              <i data-lucide="shield-check"></i>
              <h4>Zero Overdue Accounts</h4>
              <p>Great job! Every active account is up to date.</p>
            </div>
          `
          }
        </div>
      </div>
    </section>

    <div class="card">
      <div class="card-header">
        <div class="card-title-group">
          <h3><i data-lucide="receipt"></i>Recent Transactions</h3>
          <p>Latest 10 collections recorded</p>
        </div>
        <a href="/payments" class="btn btn-outline btn-sm" data-route="/payments">Full Payment History</a>
      </div>
      <div class="card-body" style="padding:0">
        ${
          recent_transactions.length
            ? `
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Receipt No.</th>
                  <th>Customer</th>
                  <th>Loan</th>
                  <th>Date</th>
                  <th>Mode</th>
                  <th class="text-right">Amount</th>
                  <th class="text-right">Receipt</th>
                </tr>
              </thead>
              <tbody>
                ${recent_transactions
                  .map(
                    (p) => `
                  <tr>
                    <td><strong>${escapeHtml(p.receipt_number)}</strong></td>
                    <td>
                      <a href="#" class="cell-primary dash-open-cust" data-cust-id="${p.customer_id}">${escapeHtml(p.customer_name)}</a>
                      <span class="cell-sub">${escapeHtml(p.customer_mobile)}</span>
                    </td>
                    <td>${escapeHtml(p.loan_code)}</td>
                    <td>${formatDateIN(p.payment_date)}</td>
                    <td><span class="badge badge-neutral">${escapeHtml(p.payment_mode)}</span></td>
                    <td class="text-right money text-success">${formatINR(p.amount)}</td>
                    <td class="text-right">
                      <button type="button" class="btn btn-outline btn-sm dash-receipt-btn" data-pay-id="${p.id}">
                        <i data-lucide="printer"></i>Print
                      </button>
                    </td>
                  </tr>
                `
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        `
            : `
          <div class="empty-state">
            <i data-lucide="inbox"></i>
            <h4>No transactions yet</h4>
            <p>Add a customer and record your first collection to see activity here.</p>
            <a href="/add-customer" class="btn btn-primary" data-route="/add-customer">Add First Customer</a>
          </div>
        `
        }
      </div>
    </div>
  `;

  refreshIcons();
  renderDailyCollectionChart('dash-daily-chart', charts.daily_collections);
  renderMonthlyTrendChart('dash-monthly-chart', charts.monthly_collections, true);

  const allActionableLoans = [...todays_due_loans, ...overdue_loans];

  root.querySelectorAll('.dash-collect-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const loan = allActionableLoans.find((l) => l.id === Number(btn.dataset.loanId));
      if (loan) {
        openPaymentModal(loan, {
          onSuccess: async () => {
            await ctx.refreshBadges();
            await renderDashboard(root, ctx);
          }
        });
      }
    });
  });

  root.querySelectorAll('.dash-open-cust').forEach((link) => {
    link.addEventListener('click', async (e) => {
      e.preventDefault();
      await openCustomerProfileModal(Number(link.dataset.custId), {
        settings: ctx.settings,
        onChanged: async () => {
          await ctx.refreshBadges();
          await renderDashboard(root, ctx);
        }
      });
    });
  });

  root.querySelectorAll('.dash-receipt-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await openReceiptModal(Number(btn.dataset.payId));
    });
  });
}
