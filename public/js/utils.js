import { api } from './api.js';

export const IST_TIMEZONE = 'Asia/Kolkata';

const inrWholeFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0
});

const inrDecimalFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2
});

export function formatINR(amount) {
  const num = Number(amount || 0);
  if (!Number.isFinite(num)) return '₹0';
  const hasDecimals = Math.abs(num - Math.round(num)) > 0.005;
  return hasDecimals ? inrDecimalFormatter.format(num) : inrWholeFormatter.format(num);
}

export function getTodayISTClient() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: IST_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());
}

export function getCurrentISTYearMonthClient() {
  const today = getTodayISTClient();
  return {
    year: Number(today.slice(0, 4)),
    month: Number(today.slice(5, 7)),
    today
  };
}

export function formatDateIN(dateStr) {
  if (!dateStr) return '—';
  const clean = String(dateStr).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return clean;
  const dt = new Date(`${clean}T00:00:00Z`);
  return dt.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC'
  });
}

export function formatTimeShort(timeStr) {
  if (!timeStr) return '';
  const parts = String(timeStr).split(':');
  if (parts.length < 2) return timeStr;
  let hh = Number(parts[0]);
  const mm = parts[1];
  const suffix = hh >= 12 ? 'PM' : 'AM';
  hh = hh % 12 || 12;
  return `${hh}:${mm} ${suffix}`;
}

export function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderStatusBadge(status, overdueDays = 0) {
  if (status === 'Overdue') {
    const label = overdueDays > 0 ? `Overdue • ${overdueDays}d` : 'Overdue';
    return `<span class="badge badge-overdue"><i data-lucide="alert-circle" style="width:13px;height:13px"></i>${escapeHtml(label)}</span>`;
  }
  if (status === 'Due Today') {
    return `<span class="badge badge-due-today"><i data-lucide="clock" style="width:13px;height:13px"></i>Due Today</span>`;
  }
  if (status === 'Upcoming') {
    return `<span class="badge badge-upcoming"><i data-lucide="calendar" style="width:13px;height:13px"></i>Upcoming</span>`;
  }
  if (status === 'Completed') {
    return `<span class="badge badge-completed"><i data-lucide="check-circle-2" style="width:13px;height:13px"></i>Completed</span>`;
  }
  return `<span class="badge badge-neutral">${escapeHtml(status || 'No Loan')}</span>`;
}

export function refreshIcons() {
  if (window.lucide && typeof window.lucide.createIcons === 'function') {
    window.lucide.createIcons();
  }
}

export function showToast(message, type = 'info') {
  const root = document.getElementById('toast-root');
  if (!root) return;
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.textContent = message;
  root.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transform = 'translateY(8px)';
    el.style.transition = 'all 0.2s ease';
    setTimeout(() => el.remove(), 220);
  }, 3800);
}

export function closeModal() {
  const root = document.getElementById('modal-root');
  const dialog = document.getElementById('modal-dialog');
  if (root) root.classList.add('hidden');
  if (dialog) {
    dialog.innerHTML = '';
    dialog.classList.remove('modal-lg');
  }
}

export function openModal({ title, bodyHtml, footerHtml = '', size = 'md' }) {
  const root = document.getElementById('modal-root');
  const dialog = document.getElementById('modal-dialog');
  if (!root || !dialog) return;

  dialog.classList.toggle('modal-lg', size === 'lg');
  dialog.innerHTML = `
    <div class="modal-header">
      <h3>${escapeHtml(title)}</h3>
      <button type="button" class="icon-btn" id="modal-close-x" aria-label="Close">
        <i data-lucide="x"></i>
      </button>
    </div>
    <div class="modal-body">${bodyHtml}</div>
    ${footerHtml ? `<div class="modal-footer">${footerHtml}</div>` : ''}
  `;

  root.classList.remove('hidden');
  refreshIcons();

  document.getElementById('modal-close-x')?.addEventListener('click', closeModal);
  const backdrop = document.getElementById('modal-backdrop');
  if (backdrop) {
    backdrop.onclick = closeModal;
  }
  return dialog;
}

export function confirmAction({
  title = 'Confirm Action',
  message = 'Are you sure you want to proceed?',
  confirmLabel = 'Confirm',
  danger = true
}) {
  return new Promise((resolve) => {
    const dialog = openModal({
      title,
      bodyHtml: `<p style="margin:0;line-height:1.6;color:var(--text-muted)">${escapeHtml(message)}</p>`,
      footerHtml: `
        <button type="button" class="btn btn-outline" id="confirm-cancel-btn">Cancel</button>
        <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" id="confirm-ok-btn">${escapeHtml(confirmLabel)}</button>
      `
    });
    const cleanup = (result) => {
      closeModal();
      resolve(result);
    };
    dialog.querySelector('#confirm-cancel-btn')?.addEventListener('click', () => cleanup(false));
    dialog.querySelector('#confirm-ok-btn')?.addEventListener('click', () => cleanup(true));
    document.getElementById('modal-close-x')?.addEventListener('click', () => cleanup(false));
  });
}

export function buildWhatsAppUrl(mobile, message) {
  const digits = String(mobile || '').replace(/\D/g, '');
  const intl = digits.length === 10 ? `91${digits}` : digits;
  return `https://wa.me/${intl}?text=${encodeURIComponent(message)}`;
}

export function formatWhatsappReminder(template, { name, balance, dueDate, businessName }) {
  return String(
    template ||
      'Hello {name}, reminder from {business}: Your pending balance is {balance} (Due Date: {due_date}). Kindly arrange payment. Thank you!'
  )
    .replace(/\{name\}/gi, name || '')
    .replace(/\{balance\}/gi, formatINR(balance))
    .replace(/\{due_date\}/gi, formatDateIN(dueDate))
    .replace(/\{business\}/gi, businessName || 'KS Finance');
}

export function exportToCsv(filename, columns, rows) {
  const escapeCsv = (val) => {
    const s = val === null || val === undefined ? '' : String(val);
    if (/[",\n\r]/.test(s)) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  const header = columns.map((c) => escapeCsv(c.label)).join(',');
  const lines = rows.map((row) =>
    columns.map((c) => escapeCsv(typeof c.value === 'function' ? c.value(row) : row[c.key])).join(',')
  );
  const csvContent = '\uFEFF' + [header, ...lines].join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function buildReceiptHtml(payment, settings = {}) {
  const bizName = settings.business_name || 'KS Finance';
  const tagline = settings.tagline || 'Track • Collect • Grow';
  const phone = settings.contact_phone || '';
  const address = settings.business_address || '';
  const footerMsg = settings.receipt_footer || 'Thank you for your payment with KS Finance.';

  return `
    <div class="receipt-sheet">
      <div class="receipt-head">
        <div>
          <img src="/assets/ks-finance-logo.png" alt="${escapeHtml(bizName)}" />
          <div style="font-size:0.78rem;color:#475569;margin-top:4px">
            <strong>${escapeHtml(bizName)}</strong> • ${escapeHtml(tagline)}
            ${phone ? `<br/>Phone: ${escapeHtml(phone)}` : ''}
            ${address ? `<br/>${escapeHtml(address)}` : ''}
          </div>
        </div>
        <div class="receipt-meta-right">
          <span class="badge badge-completed">PAYMENT RECEIPT</span>
          <strong style="margin-top:6px">${escapeHtml(payment.receipt_number)}</strong>
          <div>Date: ${escapeHtml(formatDateIN(payment.payment_date))}</div>
          ${payment.payment_time ? `<div>Time: ${escapeHtml(formatTimeShort(payment.payment_time))} IST</div>` : ''}
        </div>
      </div>

      <div class="receipt-grid">
        <div>
          <span class="text-muted">Customer Name</span><br/>
          <strong>${escapeHtml(payment.customer_name)}</strong> (${escapeHtml(payment.customer_code || '')})
        </div>
        <div>
          <span class="text-muted">Mobile &amp; Place</span><br/>
          <strong>${escapeHtml(payment.customer_mobile || '')}</strong>
          ${payment.customer_place ? ` • ${escapeHtml(payment.customer_place)}` : ''}
        </div>
        <div>
          <span class="text-muted">Loan Reference</span><br/>
          <strong>${escapeHtml(payment.loan_code || '')}</strong>
        </div>
        <div>
          <span class="text-muted">Payment Mode</span><br/>
          <strong>${escapeHtml(payment.payment_mode || 'Cash')}</strong>
          ${payment.reference_note ? `<br/><small class="text-muted">${escapeHtml(payment.reference_note)}</small>` : ''}
        </div>
      </div>

      <div class="receipt-amount-box">
        <span>Amount Received</span>
        <strong>${formatINR(payment.amount)}</strong>
      </div>

      <div class="receipt-grid" style="background:#F8FAFC;padding:12px;border-radius:8px;margin-bottom:14px">
        <div>
          <span class="text-muted">Total Collectible</span><br/>
          <strong>${formatINR(payment.total_collectible ?? payment.amount_given)}</strong>
        </div>
        <div>
          <span class="text-muted">Total Collected (To Date)</span><br/>
          <strong class="text-success">${formatINR(payment.total_collected)}</strong>
        </div>
        <div>
          <span class="text-muted">Balance After This Payment</span><br/>
          <strong class="${Number(payment.balance_after_payment) > 0 ? 'text-danger' : 'text-success'}">${formatINR(payment.balance_after_payment)}</strong>
        </div>
        <div>
          <span class="text-muted">Collected By</span><br/>
          <strong>${escapeHtml(payment.collected_by || 'Admin')}</strong>
        </div>
      </div>

      <div class="receipt-footer">
        <div>${escapeHtml(footerMsg)}</div>
        <div style="text-align:right;white-space:nowrap">
          <div style="border-top:1px solid #94A3B8;padding-top:4px;min-width:140px">Authorized Signature</div>
        </div>
      </div>
    </div>
  `;
}

export function printReceiptHtml(receiptHtml) {
  const printRoot = document.getElementById('print-root');
  if (!printRoot) return;
  printRoot.innerHTML = receiptHtml;
  document.body.classList.add('printing-receipt');
  const cleanup = () => {
    document.body.classList.remove('printing-receipt');
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);
  window.print();
  setTimeout(cleanup, 1200);
}

export async function openReceiptModal(paymentIdOrData, settingsOverride = null) {
  let payment = paymentIdOrData;
  let settings = settingsOverride;

  if (typeof paymentIdOrData === 'number' || typeof paymentIdOrData === 'string') {
    const res = await api.get(`/api/payments/${paymentIdOrData}`);
    payment = res.payment;
    settings = res.settings;
  }

  const receiptHtml = buildReceiptHtml(payment, settings || {});
  const waMsg = `Payment Receipt (${payment.receipt_number}) - ${settings?.business_name || 'KS Finance'}: Received ${formatINR(payment.amount)} on ${formatDateIN(payment.payment_date)} against ${payment.loan_code}. Remaining balance: ${formatINR(payment.balance_after_payment)}. Thank you!`;

  const dialog = openModal({
    title: `Receipt • ${payment.receipt_number}`,
    size: 'lg',
    bodyHtml: receiptHtml,
    footerHtml: `
      ${payment.customer_mobile ? `<a class="btn btn-outline" target="_blank" rel="noopener" href="${buildWhatsAppUrl(payment.customer_mobile, waMsg)}"><i data-lucide="message-circle"></i>Share WhatsApp</a>` : ''}
      <button type="button" class="btn btn-outline" id="receipt-close-btn">Close</button>
      <button type="button" class="btn btn-primary" id="receipt-print-btn"><i data-lucide="printer"></i>Print Receipt</button>
    `
  });

  dialog.querySelector('#receipt-close-btn')?.addEventListener('click', closeModal);
  dialog.querySelector('#receipt-print-btn')?.addEventListener('click', () => {
    printReceiptHtml(receiptHtml);
  });
}

export function openPaymentModal(loan, { defaultDate, onSuccess } = {}) {
  const suggested = Math.min(Number(loan.collection_amount || loan.remaining_balance), Number(loan.remaining_balance));
  const halfBal = Math.round((Number(loan.remaining_balance) / 2) * 100) / 100;
  const today = defaultDate || getTodayISTClient();

  const dialog = openModal({
    title: `Record Payment • ${loan.customer_name}`,
    bodyHtml: `
      <div class="alert alert-info" style="margin-bottom:14px">
        <i data-lucide="wallet"></i>
        <div>
          <strong>${escapeHtml(loan.loan_code)}</strong> (${escapeHtml(loan.customer_mobile || '')})<br/>
          Remaining Balance: <strong class="money">${formatINR(loan.remaining_balance)}</strong>
          • Installment Target: <strong class="money">${formatINR(loan.collection_amount)}</strong>
        </div>
      </div>
      <form id="modal-payment-form">
        <div class="form-grid">
          <div class="form-field span-2">
            <label for="pay-amount">Payment Amount (₹) *</label>
            <input id="pay-amount" type="number" step="0.01" min="0.01" max="${Number(loan.remaining_balance)}" class="input" value="${suggested}" required />
            <div class="preset-chips">
              <button type="button" class="chip-btn" data-amt="${suggested}">Installment (${formatINR(suggested)})</button>
              ${halfBal > 0 && halfBal !== suggested ? `<button type="button" class="chip-btn" data-amt="${halfBal}">50% (${formatINR(halfBal)})</button>` : ''}
              <button type="button" class="chip-btn" data-amt="${Number(loan.remaining_balance)}">Full Balance (${formatINR(loan.remaining_balance)})</button>
            </div>
          </div>
          <div class="form-field">
            <label for="pay-date">Payment Date (IST) *</label>
            <input id="pay-date" type="date" class="input" value="${today}" required />
          </div>
          <div class="form-field">
            <label for="pay-mode">Payment Mode *</label>
            <select id="pay-mode" class="select">
              <option value="Cash">Cash</option>
              <option value="UPI">UPI</option>
              <option value="Bank Transfer">Bank Transfer</option>
              <option value="Cheque">Cheque</option>
              <option value="Other">Other</option>
            </select>
          </div>
          <div class="form-field span-2">
            <label for="pay-note">Reference / Note (optional)</label>
            <input id="pay-note" type="text" class="input" placeholder="e.g. GPay ref, partial cash installment..." />
          </div>
        </div>
        <div id="pay-form-err" class="alert alert-danger hidden" style="margin-top:12px;margin-bottom:0"></div>
        <div class="form-actions">
          <button type="button" class="btn btn-outline" id="pay-cancel-btn">Cancel</button>
          <button type="submit" class="btn btn-success" id="pay-submit-btn">
            <i data-lucide="check-circle"></i>Save Payment &amp; Generate Receipt
          </button>
        </div>
      </form>
    `
  });

  dialog.querySelectorAll('.chip-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const amtInput = dialog.querySelector('#pay-amount');
      if (amtInput) amtInput.value = btn.dataset.amt;
    });
  });

  dialog.querySelector('#pay-cancel-btn')?.addEventListener('click', closeModal);

  const form = dialog.querySelector('#modal-payment-form');
  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const submitBtn = dialog.querySelector('#pay-submit-btn');
    const errBox = dialog.querySelector('#pay-form-err');
    errBox.classList.add('hidden');
    submitBtn.disabled = true;

    try {
      const payload = {
        loan_id: loan.id,
        amount: Number(dialog.querySelector('#pay-amount').value),
        payment_date: dialog.querySelector('#pay-date').value,
        payment_mode: dialog.querySelector('#pay-mode').value,
        reference_note: dialog.querySelector('#pay-note').value.trim()
      };
      const res = await api.post('/api/payments', payload);
      showToast(res.message || 'Payment recorded!', 'success');
      closeModal();
      if (onSuccess) await onSuccess(res);
      await openReceiptModal(res.payment, res.settings);
    } catch (err) {
      errBox.textContent = err.message || 'Could not save payment.';
      errBox.classList.remove('hidden');
      submitBtn.disabled = false;
    }
  });
}

export function openEditLoanModal(loan, onSaved) {
  const dialog = openModal({
    title: `Edit Loan • ${loan.loan_code}`,
    bodyHtml: `
      <form id="modal-edit-loan-form">
        <div class="form-grid">
          <div class="form-field">
            <label for="el-given">Amount Given (₹) *</label>
            <input id="el-given" type="number" step="0.01" min="1" class="input" value="${loan.amount_given}" required />
          </div>
          <div class="form-field">
            <label for="el-collectible">Total Collectible (₹) *</label>
            <input id="el-collectible" type="number" step="0.01" min="1" class="input" value="${loan.total_collectible}" required />
          </div>
          <div class="form-field">
            <label for="el-collection-amt">Collection Amount (₹) *</label>
            <input id="el-collection-amt" type="number" step="0.01" min="1" class="input" value="${loan.collection_amount}" required />
          </div>
          <div class="form-field">
            <label for="el-freq">Collection Frequency</label>
            <select id="el-freq" class="select">
              ${['Daily', 'Weekly', 'Monthly', 'One-Time', 'Custom']
                .map((f) => `<option value="${f}" ${loan.collection_frequency === f ? 'selected' : ''}>${f}</option>`)
                .join('')}
            </select>
          </div>
          <div class="form-field">
            <label for="el-given-date">Money Given Date *</label>
            <input id="el-given-date" type="date" class="input" value="${loan.money_given_date}" required />
          </div>
          <div class="form-field">
            <label for="el-due-date">Due Date *</label>
            <input id="el-due-date" type="date" class="input" value="${loan.due_date}" required />
          </div>
          <div class="form-field span-2">
            <label for="el-notes">Notes</label>
            <textarea id="el-notes" rows="2" class="textarea">${escapeHtml(loan.notes || '')}</textarea>
          </div>
        </div>
        <div id="el-err" class="alert alert-danger hidden" style="margin-top:12px;margin-bottom:0"></div>
        <div class="form-actions">
          <button type="button" class="btn btn-outline" id="el-cancel">Cancel</button>
          <button type="submit" class="btn btn-primary" id="el-save">Save Changes</button>
        </div>
      </form>
    `
  });

  dialog.querySelector('#el-cancel')?.addEventListener('click', closeModal);
  dialog.querySelector('#modal-edit-loan-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = dialog.querySelector('#el-err');
    const saveBtn = dialog.querySelector('#el-save');
    errBox.classList.add('hidden');
    saveBtn.disabled = true;

    try {
      const res = await api.patch(`/api/loans/${loan.id}`, {
        amount_given: Number(dialog.querySelector('#el-given').value),
        total_collectible: Number(dialog.querySelector('#el-collectible').value),
        collection_amount: Number(dialog.querySelector('#el-collection-amt').value),
        collection_frequency: dialog.querySelector('#el-freq').value,
        money_given_date: dialog.querySelector('#el-given-date').value,
        due_date: dialog.querySelector('#el-due-date').value,
        notes: dialog.querySelector('#el-notes').value.trim()
      });
      showToast(res.message || 'Loan updated.', 'success');
      closeModal();
      if (onSaved) await onSaved(res);
    } catch (err) {
      errBox.textContent = err.message || 'Failed to update loan.';
      errBox.classList.remove('hidden');
      saveBtn.disabled = false;
    }
  });
}

export function openEditCustomerModal(customer, onSaved) {
  const dialog = openModal({
    title: `Edit Customer • ${customer.customer_code}`,
    bodyHtml: `
      <form id="modal-edit-cust-form">
        <div class="form-grid">
          <div class="form-field">
            <label for="ec-name">Customer Name *</label>
            <input id="ec-name" type="text" class="input" value="${escapeHtml(customer.name)}" required />
          </div>
          <div class="form-field">
            <label for="ec-mobile">Mobile Number *</label>
            <input id="ec-mobile" type="tel" class="input" value="${escapeHtml(customer.mobile)}" required />
          </div>
          <div class="form-field span-2">
            <label for="ec-place">Place / Address *</label>
            <input id="ec-place" type="text" class="input" value="${escapeHtml(customer.place_address)}" required />
          </div>
          <div class="form-field span-2">
            <label for="ec-notes">Notes</label>
            <textarea id="ec-notes" rows="2" class="textarea">${escapeHtml(customer.notes || '')}</textarea>
          </div>
        </div>
        <div id="ec-err" class="alert alert-danger hidden" style="margin-top:12px;margin-bottom:0"></div>
        <div class="form-actions">
          <button type="button" class="btn btn-outline" id="ec-cancel">Cancel</button>
          <button type="submit" class="btn btn-primary" id="ec-save">Save Customer</button>
        </div>
      </form>
    `
  });

  dialog.querySelector('#ec-cancel')?.addEventListener('click', closeModal);
  dialog.querySelector('#modal-edit-cust-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = dialog.querySelector('#ec-err');
    const saveBtn = dialog.querySelector('#ec-save');
    errBox.classList.add('hidden');
    saveBtn.disabled = true;

    try {
      const res = await api.patch(`/api/customers/${customer.id}`, {
        name: dialog.querySelector('#ec-name').value.trim(),
        mobile: dialog.querySelector('#ec-mobile').value.trim(),
        place_address: dialog.querySelector('#ec-place').value.trim(),
        notes: dialog.querySelector('#ec-notes').value.trim()
      });
      showToast(res.message || 'Customer updated.', 'success');
      closeModal();
      if (onSaved) await onSaved(res);
    } catch (err) {
      errBox.textContent = err.message || 'Failed to update customer.';
      errBox.classList.remove('hidden');
      saveBtn.disabled = false;
    }
  });
}

export async function openCustomerProfileModal(customerId, { onChanged, settings } = {}) {
  const data = await api.get(`/api/customers/${customerId}`);
  const { customer, loans, payments } = data;
  const waText = formatWhatsappReminder(settings?.whatsapp_template, {
    name: customer.name,
    balance: customer.remaining_balance,
    dueDate: customer.due_date,
    businessName: settings?.business_name || 'KS Finance'
  });

  const loansHtml = loans.length
    ? loans
        .map(
          (l) => `
      <div class="mobile-record-card" style="display:block;margin-bottom:10px">
        <div class="mobile-record-head">
          <div>
            <strong>${escapeHtml(l.loan_code)}</strong>
            <span class="cell-sub">Given: ${formatDateIN(l.money_given_date)} • Due: ${formatDateIN(l.due_date)} (${escapeHtml(l.collection_frequency)})</span>
          </div>
          ${renderStatusBadge(l.status, l.overdue_days)}
        </div>
        <div class="mobile-record-grid">
          <div><label>Amount Given</label><strong>${formatINR(l.amount_given)}</strong></div>
          <div><label>Collectible</label><strong>${formatINR(l.total_collectible)}</strong></div>
          <div><label>Collected</label><strong class="text-success">${formatINR(l.total_collected)}</strong></div>
          <div><label>Remaining</label><strong class="${l.remaining_balance > 0 ? 'text-danger' : 'text-success'}">${formatINR(l.remaining_balance)}</strong></div>
        </div>
        <div class="progress-track" style="margin-bottom:10px">
          <div class="progress-fill" style="width:${l.progress_percent}%"></div>
        </div>
        <div class="mobile-record-actions">
          ${
            l.remaining_balance > 0
              ? `<button type="button" class="btn btn-success btn-sm cp-collect-loan" data-loan-id="${l.id}"><i data-lucide="indian-rupee"></i>Collect</button>`
              : ''
          }
          <button type="button" class="btn btn-outline btn-sm cp-edit-loan" data-loan-id="${l.id}"><i data-lucide="pencil"></i>Edit Loan</button>
          <button type="button" class="btn btn-ghost btn-sm text-danger cp-delete-loan" data-loan-id="${l.id}" data-code="${escapeHtml(l.loan_code)}"><i data-lucide="trash-2"></i>Delete</button>
        </div>
      </div>
    `
        )
        .join('')
    : `<p class="text-muted">No loans recorded for this customer yet.</p>`;

  const paymentsHtml = payments.length
    ? `
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Receipt</th>
              <th>Date</th>
              <th>Loan</th>
              <th>Mode</th>
              <th class="text-right">Amount</th>
              <th class="text-right">Receipt</th>
            </tr>
          </thead>
          <tbody>
            ${payments
              .map(
                (p) => `
              <tr>
                <td><strong>${escapeHtml(p.receipt_number)}</strong></td>
                <td>${formatDateIN(p.payment_date)}</td>
                <td>${escapeHtml(p.loan_code)}</td>
                <td><span class="badge badge-neutral">${escapeHtml(p.payment_mode)}</span></td>
                <td class="text-right money text-success">${formatINR(p.amount)}</td>
                <td class="text-right">
                  <button type="button" class="btn btn-outline btn-sm cp-print-receipt" data-pay-id="${p.id}">
                    <i data-lucide="printer"></i>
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
    : `<p class="text-muted">No payments recorded yet.</p>`;

  const dialog = openModal({
    title: `Customer Profile • ${customer.name}`,
    size: 'lg',
    bodyHtml: `
      <div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:12px;align-items:flex-start;margin-bottom:16px">
        <div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
            <span class="badge badge-royal">${escapeHtml(customer.customer_code)}</span>
            ${renderStatusBadge(customer.customer_status, customer.overdue_days)}
          </div>
          <p style="margin:8px 0 4px;font-weight:600">
            <i data-lucide="phone" style="width:14px;height:14px;vertical-align:middle"></i>
            <a href="tel:${escapeHtml(customer.mobile)}" class="text-royal">${escapeHtml(customer.mobile)}</a>
          </p>
          <p style="margin:0;color:var(--text-muted);font-size:0.88rem">
            <i data-lucide="map-pin" style="width:14px;height:14px;vertical-align:middle"></i>
            ${escapeHtml(customer.place_address)}
          </p>
          ${customer.notes ? `<p style="margin:6px 0 0;font-size:0.82rem;color:var(--text-subtle)">Note: ${escapeHtml(customer.notes)}</p>` : ''}
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:8px">
          <a href="tel:${escapeHtml(customer.mobile)}" class="btn btn-outline btn-sm"><i data-lucide="phone"></i>Call</a>
          <a href="${buildWhatsAppUrl(customer.mobile, waText)}" target="_blank" rel="noopener" class="btn btn-outline btn-sm"><i data-lucide="message-circle"></i>WhatsApp</a>
          <button type="button" class="btn btn-outline btn-sm" id="cp-edit-cust"><i data-lucide="pencil"></i>Edit Profile</button>
          <button type="button" class="btn btn-primary btn-sm" id="cp-add-loan"><i data-lucide="plus"></i>Add Loan</button>
        </div>
      </div>

      <div class="kpi-grid" style="grid-template-columns:repeat(3, minmax(0, 1fr));margin-bottom:16px">
        <div class="kpi-card">
          <span class="kpi-label">Total Given</span>
          <div class="kpi-value" style="font-size:1.25rem">${formatINR(customer.amount_given)}</div>
        </div>
        <div class="kpi-card kpi-green">
          <span class="kpi-label">Total Collected</span>
          <div class="kpi-value" style="font-size:1.25rem">${formatINR(customer.total_collected)}</div>
        </div>
        <div class="kpi-card ${customer.remaining_balance > 0 ? 'kpi-danger' : 'kpi-green'}">
          <span class="kpi-label">Remaining Balance</span>
          <div class="kpi-value" style="font-size:1.25rem">${formatINR(customer.remaining_balance)}</div>
        </div>
      </div>

      <h4 style="margin-bottom:10px">Loans (${loans.length})</h4>
      ${loansHtml}

      <h4 style="margin:18px 0 10px">Payment History (${payments.length})</h4>
      ${paymentsHtml}
    `,
    footerHtml: `
      <button type="button" class="btn btn-ghost text-danger" id="cp-delete-cust"><i data-lucide="trash-2"></i>Delete Customer</button>
      <button type="button" class="btn btn-outline" id="cp-close">Close</button>
    `
  });

  dialog.querySelector('#cp-close')?.addEventListener('click', closeModal);

  dialog.querySelector('#cp-edit-cust')?.addEventListener('click', () => {
    openEditCustomerModal(customer, async () => {
      if (onChanged) await onChanged();
      await openCustomerProfileModal(customer.id, { onChanged, settings });
    });
  });

  dialog.querySelector('#cp-add-loan')?.addEventListener('click', () => {
    window.__ksNavigate?.(`/add-customer?customer_id=${customer.id}`);
    closeModal();
  });

  dialog.querySelector('#cp-delete-cust')?.addEventListener('click', async () => {
    const ok = await confirmAction({
      title: `Delete ${customer.name}?`,
      message: 'This will permanently delete this customer, all their loans, and their payment history.',
      confirmLabel: 'Delete Customer',
      danger: true
    });
    if (!ok) return;
    try {
      await api.delete(`/api/customers/${customer.id}`);
      showToast('Customer deleted.', 'success');
      if (onChanged) await onChanged();
    } catch (err) {
      showToast(err.message || 'Failed to delete customer.', 'danger');
    }
  });

  dialog.querySelectorAll('.cp-collect-loan').forEach((btn) => {
    btn.addEventListener('click', () => {
      const loan = loans.find((l) => l.id === Number(btn.dataset.loanId));
      if (loan) {
        openPaymentModal({ ...loan, customer_name: customer.name, customer_mobile: customer.mobile }, {
          onSuccess: async () => {
            if (onChanged) await onChanged();
          }
        });
      }
    });
  });

  dialog.querySelectorAll('.cp-edit-loan').forEach((btn) => {
    btn.addEventListener('click', () => {
      const loan = loans.find((l) => l.id === Number(btn.dataset.loanId));
      if (loan) {
        openEditLoanModal(loan, async () => {
          if (onChanged) await onChanged();
          await openCustomerProfileModal(customer.id, { onChanged, settings });
        });
      }
    });
  });

  dialog.querySelectorAll('.cp-delete-loan').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const loanId = Number(btn.dataset.loanId);
      const ok = await confirmAction({
        title: `Delete ${btn.dataset.code}?`,
        message: 'Deleting this loan also removes all payments recorded against it.',
        confirmLabel: 'Delete Loan',
        danger: true
      });
      if (!ok) return;
      try {
        await api.delete(`/api/loans/${loanId}`);
        showToast('Loan deleted.', 'success');
        if (onChanged) await onChanged();
        await openCustomerProfileModal(customer.id, { onChanged, settings });
      } catch (err) {
        showToast(err.message || 'Failed to delete loan.', 'danger');
      }
    });
  });

  dialog.querySelectorAll('.cp-print-receipt').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await openReceiptModal(Number(btn.dataset.payId));
      } catch (err) {
        showToast(err.message || 'Could not load receipt.', 'danger');
      }
    });
  });
}
