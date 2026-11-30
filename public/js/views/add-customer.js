import { api } from '../api.js';
import {
  escapeHtml,
  formatINR,
  getTodayISTClient,
  refreshIcons,
  renderStatusBadge,
  showToast
} from '../utils.js';

export async function renderAddCustomer(root, ctx) {
  const urlParams = new URLSearchParams(window.location.search);
  const preselectedCustId = urlParams.get('customer_id') || '';
  const todayIST = getTodayISTClient();
  const defaultFreq = ctx.settings?.default_collection_frequency || 'Daily';

  let existingCustomers = [];
  try {
    const custRes = await api.get('/api/customers?sort=name');
    existingCustomers = custRes.customers || [];
  } catch {
    existingCustomers = [];
  }

  let mode = preselectedCustId ? 'existing' : 'new';

  function renderForm() {
    root.innerHTML = `
      <div class="grid-2" style="grid-template-columns:1.35fr 0.65fr;align-items:start">
        <div class="card">
          <div class="card-header">
            <div class="card-title-group">
              <h3><i data-lucide="user-plus"></i>${mode === 'new' ? 'Register New Customer & Loan' : 'Add New Loan for Existing Customer'}</h3>
              <p>Enter accurate register details. Dates follow Asia/Kolkata (IST).</p>
            </div>
          </div>
          <div class="card-body">
            <div class="filter-tabs" style="margin-bottom:18px">
              <button type="button" class="filter-tab ${mode === 'new' ? 'active' : ''}" id="tab-new-cust">New Customer + Loan</button>
              <button type="button" class="filter-tab ${mode === 'existing' ? 'active' : ''}" id="tab-existing-cust">Existing Customer Loan</button>
            </div>

            <form id="add-customer-form">
              <div class="form-grid">
                ${
                  mode === 'new'
                    ? `
                  <div class="form-field">
                    <label for="ac-name">Customer Name *</label>
                    <input id="ac-name" type="text" class="input" placeholder="e.g. Rajesh Kumar" required />
                  </div>
                  <div class="form-field">
                    <label for="ac-mobile">Mobile Number *</label>
                    <input id="ac-mobile" type="tel" class="input" placeholder="e.g. 9876543210" required />
                  </div>
                  <div class="form-field span-2">
                    <label for="ac-place">Place / Address *</label>
                    <input id="ac-place" type="text" class="input" placeholder="e.g. Gandhi Nagar, Main Market" required />
                  </div>
                `
                    : `
                  <div class="form-field span-2">
                    <label for="ac-customer-id">Select Customer *</label>
                    <select id="ac-customer-id" class="select" required>
                      <option value="">-- Choose customer --</option>
                      ${existingCustomers
                        .map(
                          (c) =>
                            `<option value="${c.id}" ${String(c.id) === String(preselectedCustId) ? 'selected' : ''}>${escapeHtml(c.name)} (${escapeHtml(c.customer_code)} • ${escapeHtml(c.mobile)})</option>`
                        )
                        .join('')}
                    </select>
                  </div>
                `
                }

                <div class="form-field">
                  <label for="ac-amount-given">Amount Given (₹) *</label>
                  <input id="ac-amount-given" type="number" step="0.01" min="1" class="input" placeholder="e.g. 10000" required />
                </div>

                <div class="form-field">
                  <label for="ac-collection-amt">Collection Amount per Installment (₹) *</label>
                  <input id="ac-collection-amt" type="number" step="0.01" min="1" class="input" placeholder="e.g. 500" required />
                </div>

                <div class="form-field">
                  <label for="ac-given-date">Money Given Date *</label>
                  <input id="ac-given-date" type="date" class="input" value="${todayIST}" required />
                </div>

                <div class="form-field">
                  <label for="ac-due-date">Due Date *</label>
                  <input id="ac-due-date" type="date" class="input" value="${todayIST}" required />
                </div>

                <div class="form-field">
                  <label for="ac-frequency">Collection Frequency</label>
                  <select id="ac-frequency" class="select">
                    ${['Daily', 'Weekly', 'Monthly', 'One-Time', 'Custom']
                      .map((f) => `<option value="${f}" ${defaultFreq === f ? 'selected' : ''}>${f}</option>`)
                      .join('')}
                  </select>
                </div>

                <div class="form-field">
                  <label for="ac-collectible">Total Collectible (₹) <small class="text-muted">(Optional, defaults to Amount Given)</small></label>
                  <input id="ac-collectible" type="number" step="0.01" min="1" class="input" placeholder="Same as Amount Given" />
                </div>

                <div class="form-field span-2">
                  <label for="ac-notes">Notes / Reference</label>
                  <textarea id="ac-notes" rows="2" class="textarea" placeholder="Guarantor, landmark, or agreement notes..."></textarea>
                </div>
              </div>

              <div id="ac-error" class="alert alert-danger hidden" style="margin-top:14px;margin-bottom:0"></div>

              <div class="form-actions">
                <a href="/customers" class="btn btn-outline" data-route="/customers">Cancel</a>
                <button type="submit" class="btn btn-primary btn-lg" id="ac-submit-btn">
                  <i data-lucide="save"></i>${mode === 'new' ? 'Save Customer & Loan' : 'Create Loan'}
                </button>
              </div>
            </form>
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <div class="card-title-group">
              <h3><i data-lucide="calculator"></i>Live Register Preview</h3>
              <p>Verify balance &amp; status before saving</p>
            </div>
          </div>
          <div class="card-body" id="ac-preview-box"></div>
        </div>
      </div>
    `;

    refreshIcons();

    root.querySelector('#tab-new-cust')?.addEventListener('click', () => {
      mode = 'new';
      renderForm();
    });
    root.querySelector('#tab-existing-cust')?.addEventListener('click', () => {
      mode = 'existing';
      renderForm();
    });

    const amountInput = root.querySelector('#ac-amount-given');
    const colAmtInput = root.querySelector('#ac-collection-amt');
    const collectibleInput = root.querySelector('#ac-collectible');
    const dueDateInput = root.querySelector('#ac-due-date');
    const previewBox = root.querySelector('#ac-preview-box');

    function updatePreview() {
      const given = Number(amountInput?.value || 0);
      const collectible = Number(collectibleInput?.value || 0) || given;
      const colAmt = Number(colAmtInput?.value || 0);
      const dueDate = dueDateInput?.value || todayIST;

      let status = 'Upcoming';
      let overdueDays = 0;
      if (dueDate === todayIST) status = 'Due Today';
      else if (dueDate < todayIST) {
        status = 'Overdue';
        const diff = Math.round(
          (Date.parse(`${todayIST}T00:00:00Z`) - Date.parse(`${dueDate}T00:00:00Z`)) / 86400000
        );
        overdueDays = Math.max(1, diff);
      }

      previewBox.innerHTML = `
        <div style="display:grid;gap:12px">
          <div style="display:flex;justify-content:space-between;align-items:center">
            <span class="text-muted">Initial Status (IST)</span>
            ${renderStatusBadge(status, overdueDays)}
          </div>
          <div style="display:flex;justify-content:space-between">
            <span class="text-muted">Amount Given</span>
            <strong class="money">${formatINR(given)}</strong>
          </div>
          <div style="display:flex;justify-content:space-between">
            <span class="text-muted">Total Collectible</span>
            <strong class="money">${formatINR(collectible)}</strong>
          </div>
          <div style="display:flex;justify-content:space-between">
            <span class="text-muted">Installment Target</span>
            <strong class="money">${formatINR(colAmt || collectible)}</strong>
          </div>
          <div style="display:flex;justify-content:space-between;padding-top:10px;border-top:1px dashed var(--border)">
            <span class="text-muted">Starting Balance</span>
            <strong class="money text-royal" style="font-size:1.15rem">${formatINR(collectible)}</strong>
          </div>
        </div>
      `;
      refreshIcons();
    }

    [amountInput, colAmtInput, collectibleInput, dueDateInput].forEach((el) => {
      el?.addEventListener('input', updatePreview);
    });
    updatePreview();

    root.querySelector('#add-customer-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const errBox = root.querySelector('#ac-error');
      const submitBtn = root.querySelector('#ac-submit-btn');
      errBox.classList.add('hidden');
      submitBtn.disabled = true;

      try {
        const given = Number(amountInput.value);
        const collectibleVal = collectibleInput.value ? Number(collectibleInput.value) : given;

        if (mode === 'new') {
          await api.post('/api/customers', {
            name: root.querySelector('#ac-name').value.trim(),
            mobile: root.querySelector('#ac-mobile').value.trim(),
            place_address: root.querySelector('#ac-place').value.trim(),
            amount_given: given,
            total_collectible: collectibleVal,
            collection_amount: Number(colAmtInput.value),
            collection_frequency: root.querySelector('#ac-frequency').value,
            money_given_date: root.querySelector('#ac-given-date').value,
            due_date: dueDateInput.value,
            notes: root.querySelector('#ac-notes').value.trim()
          });
          showToast('Customer & loan added successfully!', 'success');
        } else {
          await api.post('/api/loans', {
            customer_id: Number(root.querySelector('#ac-customer-id').value),
            amount_given: given,
            total_collectible: collectibleVal,
            collection_amount: Number(colAmtInput.value),
            collection_frequency: root.querySelector('#ac-frequency').value,
            money_given_date: root.querySelector('#ac-given-date').value,
            due_date: dueDateInput.value,
            notes: root.querySelector('#ac-notes').value.trim()
          });
          showToast('New loan added for customer!', 'success');
        }

        await ctx.refreshBadges();
        ctx.navigate('/customers');
      } catch (err) {
        errBox.textContent = err.message || 'Could not save record.';
        errBox.classList.remove('hidden');
        submitBtn.disabled = false;
      }
    });
  }

  renderForm();
}
