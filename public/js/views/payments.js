import { api } from '../api.js';
import {
  confirmAction,
  escapeHtml,
  exportToCsv,
  formatDateIN,
  formatINR,
  formatTimeShort,
  openCustomerProfileModal,
  openPaymentModal,
  openReceiptModal,
  refreshIcons,
  showToast
} from '../utils.js';

export async function renderPayments(root, ctx) {
  const state = { search: '', from: '', to: '', mode: 'All' };

  root.innerHTML = `
    <section class="kpi-grid" id="pay-kpis"></section>
    <div class="card">
      <div class="card-header">
        <div class="card-title-group">
          <h3><i data-lucide="receipt"></i>Complete Payment History</h3>
          <p>Every recorded installment &amp; partial payment with printable receipts</p>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button type="button" class="btn btn-outline btn-sm" id="pay-export-btn"><i data-lucide="download"></i>Export CSV</button>
          <button type="button" class="btn btn-success btn-sm" id="pay-new-btn"><i data-lucide="plus"></i>Record Payment</button>
        </div>
      </div>
      <div class="card-body">
        <div class="toolbar">
          <div class="toolbar-group">
            <div class="search-input-wrap">
              <i data-lucide="search"></i>
              <input id="pay-search" type="search" class="input" placeholder="Search receipt #, customer, mobile, loan..." />
            </div>
            <select id="pay-mode" class="select select-inline">
              <option value="All">All Modes</option>
              <option value="Cash">Cash</option>
              <option value="UPI">UPI</option>
              <option value="Bank Transfer">Bank Transfer</option>
              <option value="Cheque">Cheque</option>
              <option value="Other">Other</option>
            </select>
            <input id="pay-from" type="date" class="input" style="width:auto" title="From Date" />
            <input id="pay-to" type="date" class="input" style="width:auto" title="To Date" />
          </div>
        </div>
        <div id="pay-table-region"><div class="spinner"></div></div>
      </div>
    </div>
  `;

  refreshIcons();
  let lastPayments = [];

  async function loadPayments() {
    const params = new URLSearchParams();
    if (state.search) params.set('search', state.search);
    if (state.from) params.set('from', state.from);
    if (state.to) params.set('to', state.to);
    if (state.mode !== 'All') params.set('mode', state.mode);

    const data = await api.get(`/api/payments?${params.toString()}`);
    lastPayments = data.payments;

    const topMode = data.summary.by_mode[0];
    root.querySelector('#pay-kpis').innerHTML = `
      <div class="kpi-card kpi-green">
        <span class="kpi-label">Filtered Total Collected</span>
        <div class="kpi-value">${formatINR(data.summary.total_amount)}</div>
        <div class="kpi-sub">${data.summary.total_count} receipt${data.summary.total_count === 1 ? '' : 's'}</div>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Average Receipt</span>
        <div class="kpi-value">${formatINR(data.summary.total_count ? data.summary.total_amount / data.summary.total_count : 0)}</div>
        <div class="kpi-sub">Per transaction</div>
      </div>
      <div class="kpi-card kpi-navy">
        <span class="kpi-label">Top Payment Mode</span>
        <div class="kpi-value" style="font-size:1.3rem">${topMode ? escapeHtml(topMode.mode) : '—'}</div>
        <div class="kpi-sub">${topMode ? `${topMode.count} txns • ${formatINR(topMode.total)}` : 'No payments'}</div>
      </div>
      <div class="kpi-card kpi-gold">
        <span class="kpi-label">Cash vs Digital</span>
        <div class="kpi-value" style="font-size:1.25rem">${formatINR(data.summary.by_mode.find((m) => m.mode === 'Cash')?.total || 0)}</div>
        <div class="kpi-sub">Cash collected in filter</div>
      </div>
    `;

    const region = root.querySelector('#pay-table-region');
    if (!lastPayments.length) {
      region.innerHTML = `
        <div class="empty-state">
          <i data-lucide="receipt"></i>
          <h4>No payments match your filters</h4>
          <p>Try clearing date or search filters.</p>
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
              <th>Receipt No.</th>
              <th>Date &amp; Time (IST)</th>
              <th>Customer</th>
              <th>Loan</th>
              <th>Mode</th>
              <th>Note</th>
              <th class="text-right">Amount</th>
              <th class="text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            ${lastPayments
              .map(
                (p) => `
              <tr>
                <td><strong>${escapeHtml(p.receipt_number)}</strong></td>
                <td>
                  <span>${formatDateIN(p.payment_date)}</span>
                  <span class="cell-sub">${formatTimeShort(p.payment_time)}</span>
                </td>
                <td>
                  <a href="#" class="cell-primary pay-open-cust" data-cust-id="${p.customer_id}">${escapeHtml(p.customer_name)}</a>
                  <span class="cell-sub">${escapeHtml(p.customer_mobile)}</span>
                </td>
                <td>${escapeHtml(p.loan_code)}</td>
                <td><span class="badge badge-neutral">${escapeHtml(p.payment_mode)}</span></td>
                <td>${escapeHtml(p.reference_note || '—')}</td>
                <td class="text-right money text-success">${formatINR(p.amount)}</td>
                <td>
                  <div class="row-actions">
                    <button type="button" class="btn btn-outline btn-sm pay-receipt-btn" data-id="${p.id}">
                      <i data-lucide="printer"></i>Receipt
                    </button>
                    <button type="button" class="btn btn-ghost btn-sm text-danger pay-del-btn" data-id="${p.id}" data-rec="${escapeHtml(p.receipt_number)}" title="Delete Payment">
                      <i data-lucide="trash-2"></i>
                    </button>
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
        ${lastPayments
          .map(
            (p) => `
          <div class="mobile-record-card">
            <div class="mobile-record-head">
              <div>
                <strong>${escapeHtml(p.receipt_number)}</strong>
                <span class="cell-sub">${escapeHtml(p.customer_name)} (${escapeHtml(p.loan_code)})</span>
              </div>
              <strong class="money text-success" style="font-size:1.05rem">${formatINR(p.amount)}</strong>
            </div>
            <div class="mobile-record-grid">
              <div><label>Date (IST)</label><span>${formatDateIN(p.payment_date)}</span></div>
              <div><label>Mode</label><span>${escapeHtml(p.payment_mode)}</span></div>
            </div>
            <div class="mobile-record-actions">
              <button type="button" class="btn btn-outline btn-sm pay-receipt-btn" data-id="${p.id}"><i data-lucide="printer"></i>Print Receipt</button>
              <button type="button" class="btn btn-ghost btn-sm text-danger pay-del-btn" data-id="${p.id}" data-rec="${escapeHtml(p.receipt_number)}">Delete</button>
            </div>
          </div>
        `
          )
          .join('')}
      </div>
    `;

    refreshIcons();

    region.querySelectorAll('.pay-receipt-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await openReceiptModal(Number(btn.dataset.id));
      });
    });

    region.querySelectorAll('.pay-open-cust').forEach((el) => {
      el.addEventListener('click', async (e) => {
        e.preventDefault();
        await openCustomerProfileModal(Number(el.dataset.custId), {
          settings: ctx.settings,
          onChanged: async () => {
            await ctx.refreshBadges();
            await loadPayments();
          }
        });
      });
    });

    region.querySelectorAll('.pay-del-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const ok = await confirmAction({
          title: `Delete ${btn.dataset.rec}?`,
          message: 'Deleting this payment recalculates the loan remaining balance and overdue status.',
          confirmLabel: 'Delete Payment',
          danger: true
        });
        if (!ok) return;
        await api.delete(`/api/payments/${btn.dataset.id}`);
        showToast('Payment deleted and balance recalculated.', 'success');
        await ctx.refreshBadges();
        await loadPayments();
      });
    });
  }

  root.querySelector('#pay-new-btn')?.addEventListener('click', async () => {
    const activeRes = await api.get('/api/loans?status=Active');
    if (!activeRes.loans.length) {
      showToast('No active loans with remaining balance found.', 'warning');
      return;
    }
    const { openModal, closeModal } = await import('../utils.js');
    const dlg = openModal({
      title: 'Select Loan to Record Payment',
      bodyHtml: `
        <div class="form-field">
          <label for="pick-loan-select">Active Customer Loan</label>
          <select id="pick-loan-select" class="select">
            ${activeRes.loans
              .map(
                (l) =>
                  `<option value="${l.id}">${escapeHtml(l.customer_name)} — ${escapeHtml(l.loan_code)} (Bal: ${formatINR(l.remaining_balance)})</option>`
              )
              .join('')}
          </select>
        </div>
        <div class="form-actions">
          <button type="button" class="btn btn-outline" id="pick-loan-cancel">Cancel</button>
          <button type="button" class="btn btn-primary" id="pick-loan-next">Continue</button>
        </div>
      `
    });
    dlg.querySelector('#pick-loan-cancel')?.addEventListener('click', closeModal);
    dlg.querySelector('#pick-loan-next')?.addEventListener('click', () => {
      const selectedId = Number(dlg.querySelector('#pick-loan-select').value);
      const loan = activeRes.loans.find((l) => l.id === selectedId);
      if (loan) {
        openPaymentModal(loan, {
          onSuccess: async () => {
            await ctx.refreshBadges();
            await loadPayments();
          }
        });
      }
    });
  });

  let timer = null;
  root.querySelector('#pay-search')?.addEventListener('input', (e) => {
    state.search = e.target.value;
    clearTimeout(timer);
    timer = setTimeout(loadPayments, 220);
  });
  root.querySelector('#pay-mode')?.addEventListener('change', (e) => {
    state.mode = e.target.value;
    loadPayments();
  });
  root.querySelector('#pay-from')?.addEventListener('change', (e) => {
    state.from = e.target.value;
    loadPayments();
  });
  root.querySelector('#pay-to')?.addEventListener('change', (e) => {
    state.to = e.target.value;
    loadPayments();
  });
  root.querySelector('#pay-export-btn')?.addEventListener('click', () => {
    exportToCsv(
      `ks-finance-payments-${ctx.todayIST}.csv`,
      [
        { label: 'Receipt Number', key: 'receipt_number' },
        { label: 'Payment Date', key: 'payment_date' },
        { label: 'Payment Time', key: 'payment_time' },
        { label: 'Customer', key: 'customer_name' },
        { label: 'Mobile', key: 'customer_mobile' },
        { label: 'Loan Code', key: 'loan_code' },
        { label: 'Mode', key: 'payment_mode' },
        { label: 'Amount', key: 'amount' },
        { label: 'Reference Note', key: 'reference_note' }
      ],
      lastPayments
    );
  });

  await loadPayments();
}
