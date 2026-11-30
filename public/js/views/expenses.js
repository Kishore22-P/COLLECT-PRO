import { api } from '../api.js';
import { renderDoughnutChart } from '../charts.js';
import {
  closeModal,
  confirmAction,
  escapeHtml,
  exportToCsv,
  formatDateIN,
  formatINR,
  getTodayISTClient,
  openModal,
  refreshIcons,
  showToast
} from '../utils.js';

const CATEGORIES = [
  'Fuel & Travel',
  'Office Rent',
  'Staff & Commission',
  'Phone & Internet',
  'Stationery & Printing',
  'Operations',
  'Miscellaneous'
];

export async function renderExpenses(root, ctx) {
  const todayIST = getTodayISTClient();
  const state = {
    search: '',
    category: 'All',
    month: todayIST.slice(0, 7)
  };

  root.innerHTML = `
    <section class="kpi-grid" id="exp-kpis"></section>

    <div class="grid-2" style="grid-template-columns:1.35fr 0.65fr;align-items:start">
      <div class="card">
        <div class="card-header">
          <div class="card-title-group">
            <h3><i data-lucide="credit-card"></i>Operating Expenses Ledger</h3>
            <p>Track travel, office, staff, and daily business expenses</p>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button type="button" class="btn btn-outline btn-sm" id="exp-export-btn"><i data-lucide="download"></i>Export CSV</button>
            <button type="button" class="btn btn-primary btn-sm" id="exp-add-btn"><i data-lucide="plus"></i>Add Expense</button>
          </div>
        </div>
        <div class="card-body">
          <div class="toolbar">
            <div class="toolbar-group">
              <div class="search-input-wrap">
                <i data-lucide="search"></i>
                <input id="exp-search" type="search" class="input" placeholder="Search expense title, notes..." />
              </div>
              <input id="exp-month" type="month" class="input" style="width:auto" value="${state.month}" />
              <select id="exp-cat" class="select select-inline">
                <option value="All">All Categories</option>
                ${CATEGORIES.map((c) => `<option value="${c}">${c}</option>`).join('')}
              </select>
            </div>
          </div>
          <div id="exp-list-region"><div class="spinner"></div></div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div class="card-title-group">
            <h3>Category Breakdown</h3>
            <p>Share of filtered expenses</p>
          </div>
        </div>
        <div class="card-body" id="exp-chart-card">
          <div class="chart-box"><canvas id="exp-cat-chart"></canvas></div>
        </div>
      </div>
    </div>
  `;

  refreshIcons();
  let lastExpenses = [];

  function openExpenseModal(existing = null) {
    const isEdit = Boolean(existing);
    const dialog = openModal({
      title: isEdit ? 'Edit Expense' : 'Add Expense',
      bodyHtml: `
        <form id="modal-expense-form">
          <div class="form-grid">
            <div class="form-field span-2">
              <label for="ef-title">Expense Title *</label>
              <input id="ef-title" type="text" class="input" placeholder="e.g. Petrol for collection route" value="${escapeHtml(existing?.title || '')}" required />
            </div>
            <div class="form-field">
              <label for="ef-cat">Category *</label>
              <select id="ef-cat" class="select">
                ${CATEGORIES.map((c) => `<option value="${c}" ${existing?.category === c ? 'selected' : ''}>${c}</option>`).join('')}
              </select>
            </div>
            <div class="form-field">
              <label for="ef-amount">Amount (₹) *</label>
              <input id="ef-amount" type="number" step="0.01" min="0.01" class="input" value="${existing?.amount || ''}" required />
            </div>
            <div class="form-field">
              <label for="ef-date">Expense Date (IST) *</label>
              <input id="ef-date" type="date" class="input" value="${existing?.expense_date || todayIST}" required />
            </div>
            <div class="form-field">
              <label for="ef-mode">Payment Mode</label>
              <select id="ef-mode" class="select">
                ${['Cash', 'UPI', 'Bank Transfer', 'Cheque', 'Other']
                  .map((m) => `<option value="${m}" ${existing?.payment_mode === m ? 'selected' : ''}>${m}</option>`)
                  .join('')}
              </select>
            </div>
            <div class="form-field span-2">
              <label for="ef-notes">Notes (optional)</label>
              <textarea id="ef-notes" rows="2" class="textarea">${escapeHtml(existing?.notes || '')}</textarea>
            </div>
          </div>
          <div id="ef-err" class="alert alert-danger hidden" style="margin-top:12px;margin-bottom:0"></div>
          <div class="form-actions">
            <button type="button" class="btn btn-outline" id="ef-cancel">Cancel</button>
            <button type="submit" class="btn btn-primary" id="ef-save">${isEdit ? 'Save Expense' : 'Add Expense'}</button>
          </div>
        </form>
      `
    });

    dialog.querySelector('#ef-cancel')?.addEventListener('click', closeModal);
    dialog.querySelector('#modal-expense-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const errBox = dialog.querySelector('#ef-err');
      const saveBtn = dialog.querySelector('#ef-save');
      errBox.classList.add('hidden');
      saveBtn.disabled = true;

      try {
        const payload = {
          title: dialog.querySelector('#ef-title').value.trim(),
          category: dialog.querySelector('#ef-cat').value,
          amount: Number(dialog.querySelector('#ef-amount').value),
          expense_date: dialog.querySelector('#ef-date').value,
          payment_mode: dialog.querySelector('#ef-mode').value,
          notes: dialog.querySelector('#ef-notes').value.trim()
        };
        if (isEdit) {
          await api.patch(`/api/expenses/${existing.id}`, payload);
          showToast('Expense updated.', 'success');
        } else {
          await api.post('/api/expenses', payload);
          showToast('Expense added.', 'success');
        }
        closeModal();
        await loadExpenses();
      } catch (err) {
        errBox.textContent = err.message || 'Could not save expense.';
        errBox.classList.remove('hidden');
        saveBtn.disabled = false;
      }
    });
  }

  async function loadExpenses() {
    const params = new URLSearchParams();
    if (state.search) params.set('search', state.search);
    if (state.month) params.set('month', state.month);
    if (state.category !== 'All') params.set('category', state.category);

    const data = await api.get(`/api/expenses?${params.toString()}`);
    lastExpenses = data.expenses;
    const s = data.summary;

    root.querySelector('#exp-kpis').innerHTML = `
      <div class="kpi-card kpi-gold">
        <span class="kpi-label">Today's Expenses</span>
        <div class="kpi-value">${formatINR(s.today_total)}</div>
        <div class="kpi-sub">IST today</div>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">This Month</span>
        <div class="kpi-value">${formatINR(s.month_total)}</div>
        <div class="kpi-sub">Current IST month</div>
      </div>
      <div class="kpi-card kpi-navy">
        <span class="kpi-label">This Year</span>
        <div class="kpi-value">${formatINR(s.year_total)}</div>
        <div class="kpi-sub">Annual total</div>
      </div>
      <div class="kpi-card kpi-danger">
        <span class="kpi-label">Filtered Total</span>
        <div class="kpi-value">${formatINR(s.filtered_total)}</div>
        <div class="kpi-sub">${s.filtered_count} entries shown</div>
      </div>
    `;

    const chartCard = root.querySelector('#exp-chart-card');
    if (s.by_category.length) {
      chartCard.innerHTML = `<div class="chart-box"><canvas id="exp-cat-chart"></canvas></div>`;
      renderDoughnutChart('exp-cat-chart', s.by_category, 'category', 'total');
    } else {
      chartCard.innerHTML = `<div class="empty-state"><p>No expense data in selected period.</p></div>`;
    }

    const region = root.querySelector('#exp-list-region');
    if (!lastExpenses.length) {
      region.innerHTML = `
        <div class="empty-state">
          <i data-lucide="credit-card"></i>
          <h4>No expenses found</h4>
          <p>Click "Add Expense" to record operating costs.</p>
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
              <th>Date</th>
              <th>Title</th>
              <th>Category</th>
              <th>Mode</th>
              <th class="text-right">Amount</th>
              <th class="text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            ${lastExpenses
              .map(
                (e) => `
              <tr>
                <td>${formatDateIN(e.expense_date)}</td>
                <td>
                  <strong class="cell-primary">${escapeHtml(e.title)}</strong>
                  ${e.notes ? `<span class="cell-sub">${escapeHtml(e.notes)}</span>` : ''}
                </td>
                <td><span class="badge badge-royal">${escapeHtml(e.category)}</span></td>
                <td><span class="badge badge-neutral">${escapeHtml(e.payment_mode)}</span></td>
                <td class="text-right money text-danger">${formatINR(e.amount)}</td>
                <td>
                  <div class="row-actions">
                    <button type="button" class="btn btn-outline btn-sm exp-edit-btn" data-id="${e.id}"><i data-lucide="pencil"></i></button>
                    <button type="button" class="btn btn-ghost btn-sm text-danger exp-del-btn" data-id="${e.id}" data-title="${escapeHtml(e.title)}"><i data-lucide="trash-2"></i></button>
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
        ${lastExpenses
          .map(
            (e) => `
          <div class="mobile-record-card">
            <div class="mobile-record-head">
              <div>
                <strong class="cell-primary">${escapeHtml(e.title)}</strong>
                <span class="cell-sub">${formatDateIN(e.expense_date)} • ${escapeHtml(e.category)}</span>
              </div>
              <strong class="money text-danger">${formatINR(e.amount)}</strong>
            </div>
            <div class="mobile-record-actions">
              <button type="button" class="btn btn-outline btn-sm exp-edit-btn" data-id="${e.id}">Edit</button>
              <button type="button" class="btn btn-ghost btn-sm text-danger exp-del-btn" data-id="${e.id}" data-title="${escapeHtml(e.title)}">Delete</button>
            </div>
          </div>
        `
          )
          .join('')}
      </div>
    `;

    refreshIcons();

    region.querySelectorAll('.exp-edit-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const exp = lastExpenses.find((e) => e.id === Number(btn.dataset.id));
        if (exp) openExpenseModal(exp);
      });
    });

    region.querySelectorAll('.exp-del-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const ok = await confirmAction({
          title: `Delete "${btn.dataset.title}"?`,
          message: 'This expense entry will be permanently removed.',
          confirmLabel: 'Delete',
          danger: true
        });
        if (!ok) return;
        await api.delete(`/api/expenses/${btn.dataset.id}`);
        showToast('Expense deleted.', 'success');
        await loadExpenses();
      });
    });
  }

  root.querySelector('#exp-add-btn')?.addEventListener('click', () => openExpenseModal(null));
  root.querySelector('#exp-search')?.addEventListener('input', (e) => {
    state.search = e.target.value;
    loadExpenses();
  });
  root.querySelector('#exp-month')?.addEventListener('change', (e) => {
    state.month = e.target.value;
    loadExpenses();
  });
  root.querySelector('#exp-cat')?.addEventListener('change', (e) => {
    state.category = e.target.value;
    loadExpenses();
  });
  root.querySelector('#exp-export-btn')?.addEventListener('click', () => {
    exportToCsv(
      `ks-finance-expenses-${ctx.todayIST}.csv`,
      [
        { label: 'Date', key: 'expense_date' },
        { label: 'Title', key: 'title' },
        { label: 'Category', key: 'category' },
        { label: 'Mode', key: 'payment_mode' },
        { label: 'Amount', key: 'amount' },
        { label: 'Notes', key: 'notes' }
      ],
      lastExpenses
    );
  });

  await loadExpenses();
}
