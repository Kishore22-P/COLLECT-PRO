import { api } from '../api.js';
import {
  renderDailyCollectionChart,
  renderDoughnutChart,
  renderMonthlyTrendChart
} from '../charts.js';
import {
  escapeHtml,
  exportToCsv,
  formatDateIN,
  formatINR,
  getCurrentISTYearMonthClient,
  refreshIcons
} from '../utils.js';

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

export async function renderMonthlyReports(root) {
  const { year: curYear, month: curMonth } = getCurrentISTYearMonthClient();
  let selYear = curYear;
  let selMonth = curMonth;

  const years = [];
  for (let y = curYear + 1; y >= curYear - 5; y -= 1) years.push(y);

  root.innerHTML = `
    <div class="card no-print">
      <div class="card-header">
        <div class="card-title-group">
          <h3><i data-lucide="calendar-range"></i>Monthly Financial Report</h3>
          <p>Analyze collections, disbursements, operating expenses &amp; cash flow</p>
        </div>
        <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
          <select id="mr-month" class="select select-inline">
            ${MONTHS.map((m, idx) => `<option value="${idx + 1}" ${idx + 1 === selMonth ? 'selected' : ''}>${m}</option>`).join('')}
          </select>
          <select id="mr-year" class="select select-inline">
            ${years.map((y) => `<option value="${y}" ${y === selYear ? 'selected' : ''}>${y}</option>`).join('')}
          </select>
          <button type="button" class="btn btn-outline btn-sm" id="mr-export-btn"><i data-lucide="download"></i>Export CSV</button>
          <button type="button" class="btn btn-primary btn-sm" id="mr-print-btn"><i data-lucide="printer"></i>Print Report</button>
        </div>
      </div>
    </div>
    <div id="mr-content"><div class="spinner"></div></div>
  `;

  refreshIcons();
  let reportData = null;

  async function loadMonthly() {
    const content = root.querySelector('#mr-content');
    content.innerHTML = `<div class="card"><div class="card-body"><div class="spinner"></div></div></div>`;
    reportData = await api.get(`/api/reports/monthly?year=${selYear}&month=${selMonth}`);
    const s = reportData.summary;

    content.innerHTML = `
      <section class="kpi-grid">
        <div class="kpi-card kpi-green">
          <span class="kpi-label">Collected in ${MONTHS[selMonth - 1]}</span>
          <div class="kpi-value">${formatINR(s.total_collected)}</div>
          <div class="kpi-sub">${s.payments_count} payment transactions</div>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Money Given</span>
          <div class="kpi-value">${formatINR(s.total_given)}</div>
          <div class="kpi-sub">${s.new_loans} new loans • ${s.new_customers} new customers</div>
        </div>
        <div class="kpi-card kpi-gold">
          <span class="kpi-label">Operating Expenses</span>
          <div class="kpi-value">${formatINR(s.total_expenses)}</div>
          <div class="kpi-sub">Operating surplus: ${formatINR(s.operating_surplus)}</div>
        </div>
        <div class="kpi-card ${s.net_cash_flow >= 0 ? 'kpi-green' : 'kpi-danger'}">
          <span class="kpi-label">Net Cash Flow</span>
          <div class="kpi-value ${s.net_cash_flow >= 0 ? 'text-success' : 'text-danger'}">${formatINR(s.net_cash_flow)}</div>
          <div class="kpi-sub">${s.loans_completed} loan${s.loans_completed === 1 ? '' : 's'} completed in month</div>
        </div>
      </section>

      <section class="grid-2" style="grid-template-columns:1.4fr 0.6fr">
        <div class="card">
          <div class="card-header">
            <div class="card-title-group">
              <h3>Day-by-Day Collection vs Money Given</h3>
              <p>${MONTHS[selMonth - 1]} ${selYear}</p>
            </div>
          </div>
          <div class="card-body">
            <div class="chart-box"><canvas id="mr-daily-chart"></canvas></div>
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <div class="card-title-group">
              <h3>Payment Modes</h3>
              <p>Collection split by channel</p>
            </div>
          </div>
          <div class="card-body">
            ${
              reportData.payment_modes.length
                ? `<div class="chart-box"><canvas id="mr-mode-chart"></canvas></div>`
                : `<div class="empty-state"><p>No collections in this month.</p></div>`
            }
          </div>
        </div>
      </section>

      <div class="card">
        <div class="card-header">
          <div class="card-title-group">
            <h3>Daily Breakdown — ${MONTHS[selMonth - 1]} ${selYear}</h3>
            <p>Days with financial activity are highlighted</p>
          </div>
        </div>
        <div class="card-body" style="padding:0">
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Date (IST)</th>
                  <th class="text-right">Payments</th>
                  <th class="text-right">Collected</th>
                  <th class="text-right">Money Given</th>
                  <th class="text-right">Expenses</th>
                  <th class="text-right">Net Day Flow</th>
                </tr>
              </thead>
              <tbody>
                ${reportData.daily_series
                  .filter((d) => d.collected > 0 || d.given > 0 || d.expenses > 0)
                  .map((d) => {
                    const net = d.collected - d.given - d.expenses;
                    return `
                    <tr>
                      <td><strong>${formatDateIN(d.date)}</strong></td>
                      <td class="text-right">${d.payments_count}</td>
                      <td class="text-right money text-success">${formatINR(d.collected)}</td>
                      <td class="text-right money text-royal">${formatINR(d.given)}</td>
                      <td class="text-right money">${formatINR(d.expenses)}</td>
                      <td class="text-right money ${net >= 0 ? 'text-success' : 'text-danger'}">${formatINR(net)}</td>
                    </tr>
                  `;
                  })
                  .join('') || `<tr><td colspan="6" style="text-align:center;padding:24px" class="text-muted">No financial transactions recorded in ${MONTHS[selMonth - 1]} ${selYear}.</td></tr>`}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;

    refreshIcons();
    renderDailyCollectionChart('mr-daily-chart', reportData.daily_series);
    if (reportData.payment_modes.length) {
      renderDoughnutChart('mr-mode-chart', reportData.payment_modes, 'mode', 'total');
    }
  }

  root.querySelector('#mr-month')?.addEventListener('change', (e) => {
    selMonth = Number(e.target.value);
    loadMonthly();
  });
  root.querySelector('#mr-year')?.addEventListener('change', (e) => {
    selYear = Number(e.target.value);
    loadMonthly();
  });
  root.querySelector('#mr-print-btn')?.addEventListener('click', () => window.print());
  root.querySelector('#mr-export-btn')?.addEventListener('click', () => {
    if (!reportData) return;
    exportToCsv(
      `ks-finance-monthly-${selYear}-${String(selMonth).padStart(2, '0')}.csv`,
      [
        { label: 'Date', key: 'date' },
        { label: 'Payments Count', key: 'payments_count' },
        { label: 'Collected', key: 'collected' },
        { label: 'Money Given', key: 'given' },
        { label: 'Expenses', key: 'expenses' }
      ],
      reportData.daily_series
    );
  });

  await loadMonthly();
}

export async function renderYearlyReports(root) {
  const { year: curYear } = getCurrentISTYearMonthClient();
  let selYear = curYear;
  const years = [];
  for (let y = curYear + 1; y >= curYear - 7; y -= 1) years.push(y);

  root.innerHTML = `
    <div class="card no-print">
      <div class="card-header">
        <div class="card-title-group">
          <h3><i data-lucide="bar-chart-3"></i>Yearly Performance Report</h3>
          <p>12-month financial summary, collections, expenses &amp; portfolio health</p>
        </div>
        <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
          <select id="yr-year" class="select select-inline">
            ${years.map((y) => `<option value="${y}" ${y === selYear ? 'selected' : ''}>${y}</option>`).join('')}
          </select>
          <button type="button" class="btn btn-outline btn-sm" id="yr-export-btn"><i data-lucide="download"></i>Export CSV</button>
          <button type="button" class="btn btn-primary btn-sm" id="yr-print-btn"><i data-lucide="printer"></i>Print Report</button>
        </div>
      </div>
    </div>
    <div id="yr-content"><div class="spinner"></div></div>
  `;

  refreshIcons();
  let yearlyData = null;

  async function loadYearly() {
    const content = root.querySelector('#yr-content');
    content.innerHTML = `<div class="card"><div class="card-body"><div class="spinner"></div></div></div>`;
    yearlyData = await api.get(`/api/reports/yearly?year=${selYear}`);
    const s = yearlyData.summary;

    content.innerHTML = `
      <section class="kpi-grid">
        <div class="kpi-card kpi-green">
          <span class="kpi-label">${selYear} Total Collected</span>
          <div class="kpi-value">${formatINR(s.total_collected)}</div>
          <div class="kpi-sub">${s.payments_count} receipts • Efficiency: ${s.collection_efficiency_pct}%</div>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">${selYear} Money Given</span>
          <div class="kpi-value">${formatINR(s.total_given)}</div>
          <div class="kpi-sub">${s.new_loans} loans • ${s.new_customers} new customers</div>
        </div>
        <div class="kpi-card kpi-gold">
          <span class="kpi-label">${selYear} Expenses</span>
          <div class="kpi-value">${formatINR(s.total_expenses)}</div>
          <div class="kpi-sub">Operating surplus: ${formatINR(s.operating_surplus)}</div>
        </div>
        <div class="kpi-card ${s.net_cash_flow >= 0 ? 'kpi-green' : 'kpi-danger'}">
          <span class="kpi-label">${selYear} Net Cash Flow</span>
          <div class="kpi-value ${s.net_cash_flow >= 0 ? 'text-success' : 'text-danger'}">${formatINR(s.net_cash_flow)}</div>
          <div class="kpi-sub">Active portfolio: ${formatINR(s.active_portfolio_balance)}</div>
        </div>
      </section>

      <section class="grid-2" style="grid-template-columns:1.4fr 0.6fr">
        <div class="card">
          <div class="card-header">
            <div class="card-title-group">
              <h3>Monthly Comparison (${selYear})</h3>
              <p>Collections vs Money Given vs Operating Expenses</p>
            </div>
          </div>
          <div class="card-body">
            <div class="chart-box"><canvas id="yr-main-chart"></canvas></div>
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <div class="card-title-group">
              <h3>Expense Categories (${selYear})</h3>
              <p>Where operating budget went</p>
            </div>
          </div>
          <div class="card-body">
            ${
              yearlyData.expense_categories.length
                ? `<div class="chart-box"><canvas id="yr-exp-chart"></canvas></div>`
                : `<div class="empty-state"><p>No expenses recorded in ${selYear}.</p></div>`
            }
          </div>
        </div>
      </section>

      <div class="card">
        <div class="card-header">
          <div class="card-title-group">
            <h3>Month-by-Month Ledger — ${selYear}</h3>
          </div>
        </div>
        <div class="card-body" style="padding:0">
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Month</th>
                  <th class="text-right">Loans Issued</th>
                  <th class="text-right">Money Given</th>
                  <th class="text-right">Payments</th>
                  <th class="text-right">Collected</th>
                  <th class="text-right">Expenses</th>
                  <th class="text-right">Operating Surplus</th>
                  <th class="text-right">Net Cash Flow</th>
                </tr>
              </thead>
              <tbody>
                ${yearlyData.monthly_series
                  .map(
                    (m) => `
                  <tr>
                    <td><strong>${escapeHtml(MONTHS[m.month - 1])}</strong></td>
                    <td class="text-right">${m.loans_count}</td>
                    <td class="text-right money text-royal">${formatINR(m.given)}</td>
                    <td class="text-right">${m.payments_count}</td>
                    <td class="text-right money text-success">${formatINR(m.collected)}</td>
                    <td class="text-right money">${formatINR(m.expenses)}</td>
                    <td class="text-right money">${formatINR(m.operating_surplus)}</td>
                    <td class="text-right money ${m.net_cash_flow >= 0 ? 'text-success' : 'text-danger'}">${formatINR(m.net_cash_flow)}</td>
                  </tr>
                `
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;

    refreshIcons();
    renderMonthlyTrendChart('yr-main-chart', yearlyData.monthly_series, true);
    if (yearlyData.expense_categories.length) {
      renderDoughnutChart('yr-exp-chart', yearlyData.expense_categories, 'category', 'total');
    }
  }

  root.querySelector('#yr-year')?.addEventListener('change', (e) => {
    selYear = Number(e.target.value);
    loadYearly();
  });
  root.querySelector('#yr-print-btn')?.addEventListener('click', () => window.print());
  root.querySelector('#yr-export-btn')?.addEventListener('click', () => {
    if (!yearlyData) return;
    exportToCsv(
      `ks-finance-yearly-${selYear}.csv`,
      [
        { label: 'Month', key: 'label' },
        { label: 'Loans Issued', key: 'loans_count' },
        { label: 'Money Given', key: 'given' },
        { label: 'Payments Count', key: 'payments_count' },
        { label: 'Collected', key: 'collected' },
        { label: 'Expenses', key: 'expenses' },
        { label: 'Operating Surplus', key: 'operating_surplus' },
        { label: 'Net Cash Flow', key: 'net_cash_flow' }
      ],
      yearlyData.monthly_series
    );
  });

  await loadYearly();
}
