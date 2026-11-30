import { api } from '../api.js';
import {
  confirmAction,
  escapeHtml,
  formatDateIN,
  formatINR,
  getTodayISTClient,
  openPaymentModal,
  openReceiptModal,
  refreshIcons,
  renderStatusBadge,
  showToast
} from '../utils.js';

export async function renderDailyCollection(root, ctx) {
  const state = {
    date: getTodayISTClient(),
    tab: 'actionable', // actionable | due_today | overdue | all_active
    search: '',
    modeQuick: 'Cash'
  };

  root.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div class="card-title-group">
          <h3><i data-lucide="wallet"></i>Daily Collection Register</h3>
          <p>Fast field collection — one-tap full installment or partial payments</p>
        </div>
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
          <label for="dc-date" style="font-size:0.84rem;font-weight:600">Collection Date (IST):</label>
          <input id="dc-date" type="date" class="input" style="width:auto" value="${state.date}" />
          <select id="dc-quick-mode" class="select" style="width:auto" title="Default mode for quick 1-tap collect">
            <option value="Cash">1-Tap Mode: Cash</option>
            <option value="UPI">1-Tap Mode: UPI</option>
            <option value="Bank Transfer">1-Tap Mode: Bank Transfer</option>
          </select>
        </div>
      </div>
    </div>

    <section class="kpi-grid" id="dc-kpis"></section>

    <div class="card">
      <div class="card-header">
        <div class="card-title-group">
          <h3><i data-lucide="list-checks"></i>Collection Queue</h3>
          <p>Tap "Quick Collect" for scheduled installment or "Custom / Partial" for any amount</p>
        </div>
      </div>
      <div class="card-body">
        <div class="filter-tabs" id="dc-tabs"></div>
        <div class="toolbar">
          <div class="search-input-wrap">
            <i data-lucide="search"></i>
            <input id="dc-search" type="search" class="input" placeholder="Search customer name, mobile, place, loan..." />
          </div>
        </div>
        <div id="dc-queue-region"><div class="spinner"></div></div>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <div class="card-title-group">
          <h3><i data-lucide="receipt"></i>Collections Logged on <span id="dc-logged-date-label">${formatDateIN(state.date)}</span></h3>
          <p>Transactions saved for the selected register date</p>
        </div>
      </div>
      <div class="card-body" style="padding:0" id="dc-logged-region"></div>
    </div>
  `;

  refreshIcons();

  async function loadRegister() {
    const [loansRes, paymentsRes] = await Promise.all([
      api.get('/api/loans?status=Active'),
      api.get(`/api/payments?date=${encodeURIComponent(state.date)}`)
    ]);

    const activeLoans = loansRes.loans;
    const dayPayments = paymentsRes.payments;
    const collectedTodayLoanIds = new Set(dayPayments.map((p) => p.loan_id));

    const dueTodayList = activeLoans.filter((l) => l.status === 'Due Today');
    const overdueList = activeLoans.filter((l) => l.status === 'Overdue');
    const actionableList = activeLoans
      .filter((l) => l.status === 'Overdue' || l.status === 'Due Today')
      .sort((a, b) => b.overdue_days - a.overdue_days);

    const dueTargetAmt = dueTodayList.reduce(
      (s, l) => s + Math.min(l.collection_amount, l.remaining_balance),
      0
    );
    const overduePendingAmt = overdueList.reduce((s, l) => s + l.remaining_balance, 0);

    root.querySelector('#dc-logged-date-label').textContent = formatDateIN(state.date);
    root.querySelector('#dc-kpis').innerHTML = `
      <div class="kpi-card kpi-green">
        <span class="kpi-label">Collected (${formatDateIN(state.date)})</span>
        <div class="kpi-value">${formatINR(paymentsRes.summary.total_amount)}</div>
        <div class="kpi-sub">${paymentsRes.summary.total_count} receipt${paymentsRes.summary.total_count === 1 ? '' : 's'} logged</div>
      </div>
      <div class="kpi-card kpi-gold">
        <span class="kpi-label">Due Today Accounts</span>
        <div class="kpi-value">${dueTodayList.length}</div>
        <div class="kpi-sub">Installment target: ${formatINR(dueTargetAmt)}</div>
      </div>
      <div class="kpi-card kpi-danger">
        <span class="kpi-label">Overdue Accounts</span>
        <div class="kpi-value text-danger">${overdueList.length}</div>
        <div class="kpi-sub">Pending balance: ${formatINR(overduePendingAmt)}</div>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">All Active Loans</span>
        <div class="kpi-value">${activeLoans.length}</div>
        <div class="kpi-sub">Total open portfolio</div>
      </div>
    `;

    const tabDefs = [
      { key: 'actionable', label: `Overdue & Due Today (${actionableList.length})` },
      { key: 'due_today', label: `Due Today (${dueTodayList.length})` },
      { key: 'overdue', label: `Overdue (${overdueList.length})` },
      { key: 'all_active', label: `All Active Loans (${activeLoans.length})` }
    ];

    const tabsEl = root.querySelector('#dc-tabs');
    tabsEl.innerHTML = tabDefs
      .map(
        (t) =>
          `<button type="button" class="filter-tab ${state.tab === t.key ? 'active' : ''}" data-tab="${t.key}">${t.label}</button>`
      )
      .join('');

    tabsEl.querySelectorAll('.filter-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.tab = btn.dataset.tab;
        loadRegister();
      });
    });

    let queue = actionableList;
    if (state.tab === 'due_today') queue = dueTodayList;
    else if (state.tab === 'overdue') queue = overdueList;
    else if (state.tab === 'all_active') queue = activeLoans;

    const q = state.search.trim().toLowerCase();
    if (q) {
      queue = queue.filter(
        (l) =>
          l.customer_name.toLowerCase().includes(q) ||
          l.customer_mobile.toLowerCase().includes(q) ||
          l.customer_place.toLowerCase().includes(q) ||
          l.loan_code.toLowerCase().includes(q)
      );
    }

    const queueEl = root.querySelector('#dc-queue-region');
    if (!queue.length) {
      queueEl.innerHTML = `
        <div class="empty-state">
          <i data-lucide="check-circle-2"></i>
          <h4>No pending loans in this queue</h4>
          <p>Switch to "All Active Loans" if collecting an advance or upcoming installment.</p>
        </div>
      `;
    } else {
      queueEl.innerHTML = `
        <div class="table-wrap desktop-table-only">
          <table class="data-table">
            <thead>
              <tr>
                <th>Customer</th>
                <th>Due Date</th>
                <th>Status</th>
                <th class="text-right">Installment</th>
                <th class="text-right">Remaining</th>
                <th class="text-right">Quick Actions</th>
              </tr>
            </thead>
            <tbody>
              ${queue
                .map((l) => {
                  const tapAmt = Math.min(l.collection_amount, l.remaining_balance);
                  const collectedBadge = collectedTodayLoanIds.has(l.id)
                    ? `<span class="badge badge-completed" style="margin-left:6px">Paid Today</span>`
                    : '';
                  return `
                  <tr>
                    <td>
                      <strong class="cell-primary">${escapeHtml(l.customer_name)} ${collectedBadge}</strong>
                      <span class="cell-sub">${escapeHtml(l.loan_code)} • ${escapeHtml(l.customer_mobile)} • ${escapeHtml(l.customer_place)}</span>
                    </td>
                    <td>${formatDateIN(l.due_date)}</td>
                    <td>${renderStatusBadge(l.status, l.overdue_days)}</td>
                    <td class="text-right money">${formatINR(tapAmt)}</td>
                    <td class="text-right money text-danger">${formatINR(l.remaining_balance)}</td>
                    <td>
                      <div class="row-actions">
                        <button type="button" class="btn btn-success btn-sm dc-quick-tap" data-loan-id="${l.id}" data-amt="${tapAmt}">
                          <i data-lucide="zap"></i>Collect ${formatINR(tapAmt)}
                        </button>
                        <button type="button" class="btn btn-outline btn-sm dc-custom-pay" data-loan-id="${l.id}">
                          Custom / Partial
                        </button>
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
          ${queue
            .map((l) => {
              const tapAmt = Math.min(l.collection_amount, l.remaining_balance);
              return `
            <div class="mobile-record-card">
              <div class="mobile-record-head">
                <div>
                  <strong class="cell-primary">${escapeHtml(l.customer_name)}</strong>
                  <span class="cell-sub">${escapeHtml(l.loan_code)} • ${escapeHtml(l.customer_mobile)} • ${escapeHtml(l.customer_place)}</span>
                </div>
                ${renderStatusBadge(l.status, l.overdue_days)}
              </div>
              <div class="mobile-record-grid">
                <div><label>Installment</label><strong>${formatINR(tapAmt)}</strong></div>
                <div><label>Remaining</label><strong class="text-danger">${formatINR(l.remaining_balance)}</strong></div>
                <div><label>Due Date</label><span>${formatDateIN(l.due_date)}</span></div>
                <div><label>Status on Date</label><span>${collectedTodayLoanIds.has(l.id) ? '<span class="text-success">Paid on Date</span>' : 'Pending'}</span></div>
              </div>
              <div class="mobile-record-actions">
                <button type="button" class="btn btn-success btn-sm dc-quick-tap" data-loan-id="${l.id}" data-amt="${tapAmt}">
                  <i data-lucide="zap"></i>Collect ${formatINR(tapAmt)}
                </button>
                <button type="button" class="btn btn-outline btn-sm dc-custom-pay" data-loan-id="${l.id}">
                  Custom / Partial
                </button>
              </div>
            </div>
          `;
            })
            .join('')}
        </div>
      `;
    }

    const loggedEl = root.querySelector('#dc-logged-region');
    if (!dayPayments.length) {
      loggedEl.innerHTML = `
        <div class="empty-state">
          <i data-lucide="receipt"></i>
          <h4>No collections recorded on ${formatDateIN(state.date)}</h4>
          <p>Use the queue above to record payments for this date.</p>
        </div>
      `;
    } else {
      loggedEl.innerHTML = `
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Receipt No.</th>
                <th>Customer</th>
                <th>Loan</th>
                <th>Mode</th>
                <th class="text-right">Amount</th>
                <th class="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              ${dayPayments
                .map(
                  (p) => `
                <tr>
                  <td><strong>${escapeHtml(p.receipt_number)}</strong></td>
                  <td>
                    <strong class="cell-primary">${escapeHtml(p.customer_name)}</strong>
                    <span class="cell-sub">${escapeHtml(p.customer_mobile)}</span>
                  </td>
                  <td>${escapeHtml(p.loan_code)}</td>
                  <td><span class="badge badge-neutral">${escapeHtml(p.payment_mode)}</span></td>
                  <td class="text-right money text-success">${formatINR(p.amount)}</td>
                  <td class="text-right">
                    <div class="row-actions">
                      <button type="button" class="btn btn-outline btn-sm dc-receipt-btn" data-id="${p.id}"><i data-lucide="printer"></i>Receipt</button>
                      <button type="button" class="btn btn-ghost btn-sm text-danger dc-del-pay" data-id="${p.id}" data-rec="${escapeHtml(p.receipt_number)}"><i data-lucide="trash-2"></i></button>
                    </div>
                  </td>
                </tr>
              `
                )
                .join('')}
            </tbody>
          </table>
        </div>
      `;
    }

    refreshIcons();

    queueEl.querySelectorAll('.dc-quick-tap').forEach((btn) => {
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        try {
          const res = await api.post('/api/payments', {
            loan_id: Number(btn.dataset.loanId),
            amount: Number(btn.dataset.amt),
            payment_date: state.date,
            payment_mode: state.modeQuick,
            reference_note: 'Daily collection quick entry'
          });
          showToast(res.message || 'Collection saved!', 'success');
          await ctx.refreshBadges();
          await loadRegister();
        } catch (err) {
          showToast(err.message || 'Failed to record collection.', 'danger');
          btn.disabled = false;
        }
      });
    });

    queueEl.querySelectorAll('.dc-custom-pay').forEach((btn) => {
      btn.addEventListener('click', () => {
        const loan = activeLoans.find((l) => l.id === Number(btn.dataset.loanId));
        if (loan) {
          openPaymentModal(loan, {
            defaultDate: state.date,
            onSuccess: async () => {
              await ctx.refreshBadges();
              await loadRegister();
            }
          });
        }
      });
    });

    loggedEl.querySelectorAll('.dc-receipt-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await openReceiptModal(Number(btn.dataset.id));
      });
    });

    loggedEl.querySelectorAll('.dc-del-pay').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const ok = await confirmAction({
          title: `Reverse ${btn.dataset.rec}?`,
          message: 'This removes the payment entry and restores the loan remaining balance.',
          confirmLabel: 'Remove Entry',
          danger: true
        });
        if (!ok) return;
        await api.delete(`/api/payments/${btn.dataset.id}`);
        showToast('Payment reversed.', 'success');
        await ctx.refreshBadges();
        await loadRegister();
      });
    });
  }

  root.querySelector('#dc-date')?.addEventListener('change', (e) => {
    state.date = e.target.value || getTodayISTClient();
    loadRegister();
  });
  root.querySelector('#dc-quick-mode')?.addEventListener('change', (e) => {
    state.modeQuick = e.target.value;
  });
  root.querySelector('#dc-search')?.addEventListener('input', (e) => {
    state.search = e.target.value;
    loadRegister();
  });

  await loadRegister();
}
