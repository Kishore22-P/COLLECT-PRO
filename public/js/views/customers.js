import { api } from '../api.js';
import {
  buildWhatsAppUrl,
  escapeHtml,
  exportToCsv,
  formatDateIN,
  formatINR,
  formatWhatsappReminder,
  openCustomerProfileModal,
  openEditCustomerModal,
  openPaymentModal,
  refreshIcons,
  renderStatusBadge
} from '../utils.js';

export async function renderCustomers(root, ctx) {
  const state = {
    search: '',
    status: 'All',
    place: 'All',
    sort: 'overdue'
  };

  root.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div class="card-title-group">
          <h3><i data-lucide="users"></i>Customer Directory</h3>
          <p>Search, filter, view profiles, and manage customer loans</p>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button type="button" class="btn btn-outline btn-sm" id="cust-export-btn"><i data-lucide="download"></i>Export CSV</button>
          <a href="/add-customer" class="btn btn-primary btn-sm" data-route="/add-customer"><i data-lucide="user-plus"></i>Add Customer</a>
        </div>
      </div>
      <div class="card-body">
        <div class="filter-tabs" id="cust-status-tabs"></div>
        <div class="toolbar">
          <div class="toolbar-group">
            <div class="search-input-wrap">
              <i data-lucide="search"></i>
              <input id="cust-search-input" type="search" class="input" placeholder="Search name, mobile, place, code..." />
            </div>
            <select id="cust-place-select" class="select select-inline">
              <option value="All">All Places</option>
            </select>
            <select id="cust-sort-select" class="select select-inline">
              <option value="overdue">Sort: Priority / Overdue</option>
              <option value="due_date">Sort: Nearest Due Date</option>
              <option value="balance">Sort: Highest Balance</option>
              <option value="name">Sort: Name (A–Z)</option>
              <option value="newest">Sort: Newest Added</option>
            </select>
          </div>
        </div>
        <div id="cust-list-region"><div class="spinner"></div></div>
      </div>
    </div>
  `;

  refreshIcons();
  let lastCustomers = [];
  let placesLoaded = false;

  async function loadCustomers() {
    const params = new URLSearchParams({
      search: state.search,
      status: state.status,
      place: state.place,
      sort: state.sort
    });
    const data = await api.get(`/api/customers?${params.toString()}`);
    lastCustomers = data.customers;

    if (!placesLoaded) {
      const placeSel = root.querySelector('#cust-place-select');
      placeSel.innerHTML = `<option value="All">All Places (${data.places.length})</option>` +
        data.places.map((p) => `<option value="${escapeHtml(p)}">${escapeHtml(p)}</option>`).join('');
      placesLoaded = true;
    }

    const tabs = [
      { key: 'All', label: `All (${data.counts.all})` },
      { key: 'Overdue', label: `Overdue (${data.counts.overdue})` },
      { key: 'Due Today', label: `Due Today (${data.counts.due_today})` },
      { key: 'Upcoming', label: `Upcoming (${data.counts.upcoming})` },
      { key: 'Completed', label: `Completed (${data.counts.completed})` }
    ];
    const tabRoot = root.querySelector('#cust-status-tabs');
    tabRoot.innerHTML = tabs
      .map(
        (t) =>
          `<button type="button" class="filter-tab ${state.status === t.key ? 'active' : ''}" data-status="${t.key}">${t.label}</button>`
      )
      .join('');

    tabRoot.querySelectorAll('.filter-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.status = btn.dataset.status;
        loadCustomers();
      });
    });

    const listRegion = root.querySelector('#cust-list-region');
    if (!data.customers.length) {
      listRegion.innerHTML = `
        <div class="empty-state">
          <i data-lucide="user-x"></i>
          <h4>No matching customers found</h4>
          <p>Try adjusting your search or filter, or add a new customer.</p>
          <a href="/add-customer" class="btn btn-primary" data-route="/add-customer">Add Customer</a>
        </div>
      `;
      refreshIcons();
      return;
    }

    listRegion.innerHTML = `
      <div class="table-wrap desktop-table-only">
        <table class="data-table">
          <thead>
            <tr>
              <th>Customer</th>
              <th>Place / Address</th>
              <th>Given Date</th>
              <th>Due Date</th>
              <th class="text-right">Given</th>
              <th class="text-right">Installment</th>
              <th class="text-right">Collected</th>
              <th class="text-right">Remaining</th>
              <th>Status</th>
              <th class="text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            ${data.customers
              .map(
                (c) => `
              <tr>
                <td>
                  <a href="#" class="cell-primary cust-view-btn" data-id="${c.id}">${escapeHtml(c.name)}</a>
                  <span class="cell-sub">${escapeHtml(c.customer_code)} • <a href="tel:${escapeHtml(c.mobile)}" class="text-royal">${escapeHtml(c.mobile)}</a></span>
                </td>
                <td>${escapeHtml(c.place_address)}</td>
                <td>${formatDateIN(c.money_given_date)}</td>
                <td>${formatDateIN(c.due_date)}</td>
                <td class="text-right money">${formatINR(c.amount_given)}</td>
                <td class="text-right money">${formatINR(c.collection_amount)}</td>
                <td class="text-right money text-success">${formatINR(c.total_collected)}</td>
                <td class="text-right money ${c.remaining_balance > 0 ? 'text-danger' : 'text-success'}">${formatINR(c.remaining_balance)}</td>
                <td>${renderStatusBadge(c.customer_status, c.overdue_days)}</td>
                <td>
                  <div class="row-actions">
                    ${
                      c.remaining_balance > 0 && c.primary_loan_id
                        ? `<button type="button" class="btn btn-success btn-sm cust-collect-btn" data-id="${c.id}" data-loan-id="${c.primary_loan_id}">Collect</button>`
                        : ''
                    }
                    <button type="button" class="btn btn-outline btn-sm cust-view-btn" data-id="${c.id}" title="View Profile">
                      <i data-lucide="eye"></i>
                    </button>
                    <button type="button" class="btn btn-outline btn-sm cust-edit-btn" data-id="${c.id}" title="Edit Customer">
                      <i data-lucide="pencil"></i>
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
        ${data.customers
          .map((c) => {
            const waText = formatWhatsappReminder(ctx.settings?.whatsapp_template, {
              name: c.name,
              balance: c.remaining_balance,
              dueDate: c.due_date,
              businessName: ctx.settings?.business_name || 'KS Finance'
            });
            return `
          <div class="mobile-record-card">
            <div class="mobile-record-head">
              <div>
                <a href="#" class="cell-primary cust-view-btn" data-id="${c.id}">${escapeHtml(c.name)}</a>
                <span class="cell-sub">${escapeHtml(c.customer_code)} • ${escapeHtml(c.mobile)} • ${escapeHtml(c.place_address)}</span>
              </div>
              ${renderStatusBadge(c.customer_status, c.overdue_days)}
            </div>
            <div class="mobile-record-grid">
              <div><label>Amount Given</label><strong>${formatINR(c.amount_given)}</strong></div>
              <div><label>Collection Amt</label><strong>${formatINR(c.collection_amount)}</strong></div>
              <div><label>Total Collected</label><strong class="text-success">${formatINR(c.total_collected)}</strong></div>
              <div><label>Remaining</label><strong class="${c.remaining_balance > 0 ? 'text-danger' : 'text-success'}">${formatINR(c.remaining_balance)}</strong></div>
              <div><label>Given Date</label><span>${formatDateIN(c.money_given_date)}</span></div>
              <div><label>Due Date</label><span>${formatDateIN(c.due_date)}</span></div>
            </div>
            <div class="mobile-record-actions">
              ${
                c.remaining_balance > 0 && c.primary_loan_id
                  ? `<button type="button" class="btn btn-success btn-sm cust-collect-btn" data-id="${c.id}" data-loan-id="${c.primary_loan_id}"><i data-lucide="indian-rupee"></i>Collect</button>`
                  : ''
              }
              <button type="button" class="btn btn-outline btn-sm cust-view-btn" data-id="${c.id}"><i data-lucide="user"></i>Profile</button>
              <a href="tel:${escapeHtml(c.mobile)}" class="btn btn-outline btn-sm"><i data-lucide="phone"></i>Call</a>
              <a href="${buildWhatsAppUrl(c.mobile, waText)}" target="_blank" rel="noopener" class="btn btn-outline btn-sm"><i data-lucide="message-circle"></i>WA</a>
            </div>
          </div>
        `;
          })
          .join('')}
      </div>
    `;

    refreshIcons();

    listRegion.querySelectorAll('.cust-view-btn').forEach((el) => {
      el.addEventListener('click', async (e) => {
        e.preventDefault();
        await openCustomerProfileModal(Number(el.dataset.id), {
          settings: ctx.settings,
          onChanged: async () => {
            await ctx.refreshBadges();
            await loadCustomers();
          }
        });
      });
    });

    listRegion.querySelectorAll('.cust-edit-btn').forEach((el) => {
      el.addEventListener('click', () => {
        const cust = lastCustomers.find((c) => c.id === Number(el.dataset.id));
        if (cust) {
          openEditCustomerModal(cust, loadCustomers);
        }
      });
    });

    listRegion.querySelectorAll('.cust-collect-btn').forEach((el) => {
      el.addEventListener('click', async () => {
        const loanData = await api.get(`/api/loans/${el.dataset.loanId}`);
        openPaymentModal(loanData.loan, {
          onSuccess: async () => {
            await ctx.refreshBadges();
            await loadCustomers();
          }
        });
      });
    });
  }

  let searchTimer = null;
  root.querySelector('#cust-search-input')?.addEventListener('input', (e) => {
    state.search = e.target.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(loadCustomers, 220);
  });

  root.querySelector('#cust-place-select')?.addEventListener('change', (e) => {
    state.place = e.target.value;
    loadCustomers();
  });

  root.querySelector('#cust-sort-select')?.addEventListener('change', (e) => {
    state.sort = e.target.value;
    loadCustomers();
  });

  root.querySelector('#cust-export-btn')?.addEventListener('click', () => {
    exportToCsv(
      `ks-finance-customers-${ctx.todayIST}.csv`,
      [
        { label: 'Code', key: 'customer_code' },
        { label: 'Name', key: 'name' },
        { label: 'Mobile', key: 'mobile' },
        { label: 'Place/Address', key: 'place_address' },
        { label: 'Given Date', key: 'money_given_date' },
        { label: 'Due Date', key: 'due_date' },
        { label: 'Amount Given', key: 'amount_given' },
        { label: 'Collection Amount', key: 'collection_amount' },
        { label: 'Total Collected', key: 'total_collected' },
        { label: 'Remaining Balance', key: 'remaining_balance' },
        { label: 'Status', key: 'customer_status' },
        { label: 'Overdue Days', key: 'overdue_days' }
      ],
      lastCustomers
    );
  });

  await loadCustomers();
}
