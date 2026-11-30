import { api } from '../api.js';
import { escapeHtml, formatDateIN, refreshIcons, showToast } from '../utils.js';

export async function renderSettings(root, ctx) {
  const data = await api.get('/api/settings');
  const { settings, admin, timezone, today_ist } = data;

  root.innerHTML = `
    <div class="grid-2" style="grid-template-columns:1.25fr 0.75fr;align-items:start">
      <div class="card">
        <div class="card-header">
          <div class="card-title-group">
            <h3><i data-lucide="sliders"></i>Business &amp; Register Settings</h3>
            <p>Customize receipt details, reminder window &amp; WhatsApp message template</p>
          </div>
        </div>
        <div class="card-body">
          <form id="settings-form">
            <div class="form-grid">
              <div class="form-field">
                <label for="st-biz">Business Name *</label>
                <input id="st-biz" type="text" class="input" value="${escapeHtml(settings.business_name)}" required />
              </div>
              <div class="form-field">
                <label for="st-tagline">Tagline *</label>
                <input id="st-tagline" type="text" class="input" value="${escapeHtml(settings.tagline)}" required />
              </div>
              <div class="form-field">
                <label for="st-phone">Contact Phone</label>
                <input id="st-phone" type="tel" class="input" value="${escapeHtml(settings.contact_phone || '')}" placeholder="Shown on printed receipts" />
              </div>
              <div class="form-field">
                <label for="st-freq">Default Collection Frequency</label>
                <select id="st-freq" class="select">
                  ${['Daily', 'Weekly', 'Monthly', 'One-Time', 'Custom']
                    .map(
                      (f) =>
                        `<option value="${f}" ${settings.default_collection_frequency === f ? 'selected' : ''}>${f}</option>`
                    )
                    .join('')}
                </select>
              </div>
              <div class="form-field span-2">
                <label for="st-address">Business Address</label>
                <input id="st-address" type="text" class="input" value="${escapeHtml(settings.business_address || '')}" placeholder="Office address printed on receipts" />
              </div>
              <div class="form-field">
                <label for="st-rem-days">Upcoming Reminder Window (Days)</label>
                <input id="st-rem-days" type="number" min="0" max="60" class="input" value="${settings.reminder_days_before}" required />
                <span class="form-hint">Surface upcoming due alerts within N days before due date.</span>
              </div>
              <div class="form-field">
                <label for="st-footer">Receipt Footer Message</label>
                <input id="st-footer" type="text" class="input" value="${escapeHtml(settings.receipt_footer || '')}" />
              </div>
              <div class="form-field span-2">
                <label for="st-wa">WhatsApp Reminder Template</label>
                <textarea id="st-wa" rows="3" class="textarea">${escapeHtml(settings.whatsapp_template || '')}</textarea>
                <span class="form-hint">Placeholders: {name}, {balance}, {due_date}, {business}</span>
              </div>
            </div>
            <div class="form-actions">
              <button type="submit" class="btn btn-primary" id="st-save-btn"><i data-lucide="save"></i>Save Settings</button>
            </div>
          </form>
        </div>
      </div>

      <div style="display:grid;gap:20px">
        <div class="card" style="margin-bottom:0">
          <div class="card-header">
            <div class="card-title-group">
              <h3><i data-lucide="shield-check"></i>Admin Session &amp; Security</h3>
              <p>Protected single-admin Firebase authentication</p>
            </div>
          </div>
          <div class="card-body">
            <div style="display:grid;gap:10px;font-size:0.9rem">
              <div><span class="text-muted">Authorized Email:</span><br/><strong>${escapeHtml(admin.email)}</strong></div>
              <div><span class="text-muted">Display Name:</span><br/><strong>${escapeHtml(admin.name || 'KS Admin')}</strong></div>
              <div><span class="text-muted">Timezone &amp; Today:</span><br/><strong>${escapeHtml(timezone)} • ${formatDateIN(today_ist)}</strong></div>
              <div><span class="text-muted">Persistence:</span><br/><span class="badge badge-completed">Persistent Login Active</span></div>
            </div>
            <div style="margin-top:16px">
              <button type="button" class="btn btn-danger" id="st-logout-btn" style="width:100%"><i data-lucide="log-out"></i>Sign Out of KS Finance</button>
            </div>
          </div>
        </div>

        <div class="card" style="margin-bottom:0">
          <div class="card-header">
            <div class="card-title-group">
              <h3><i data-lucide="database"></i>Backup &amp; PWA App</h3>
              <p>Export full database snapshot or install app</p>
            </div>
          </div>
          <div class="card-body" style="display:grid;gap:10px">
            <button type="button" class="btn btn-outline" id="st-backup-btn">
              <i data-lucide="download"></i>Download Full JSON Backup
            </button>
            <button type="button" class="btn btn-primary ${ctx.canInstallPWA() ? '' : 'hidden'}" id="st-install-pwa-btn">
              <i data-lucide="smartphone"></i>Install KS Finance PWA
            </button>
          </div>
        </div>
      </div>
    </div>
  `;

  refreshIcons();

  root.querySelector('#settings-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = root.querySelector('#st-save-btn');
    btn.disabled = true;
    try {
      const res = await api.put('/api/settings', {
        business_name: root.querySelector('#st-biz').value.trim(),
        tagline: root.querySelector('#st-tagline').value.trim(),
        contact_phone: root.querySelector('#st-phone').value.trim(),
        business_address: root.querySelector('#st-address').value.trim(),
        receipt_footer: root.querySelector('#st-footer').value.trim(),
        default_collection_frequency: root.querySelector('#st-freq').value,
        reminder_days_before: Number(root.querySelector('#st-rem-days').value),
        whatsapp_template: root.querySelector('#st-wa').value.trim()
      });
      ctx.updateSettings(res.settings);
      showToast('Settings saved successfully!', 'success');
    } catch (err) {
      showToast(err.message || 'Could not save settings.', 'danger');
    } finally {
      btn.disabled = false;
    }
  });

  root.querySelector('#st-logout-btn')?.addEventListener('click', () => ctx.logout());

  root.querySelector('#st-backup-btn')?.addEventListener('click', async () => {
    const backup = await api.get('/api/settings?export=backup');
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ks-finance-backup-${today_ist}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('Full backup JSON downloaded.', 'success');
  });

  root.querySelector('#st-install-pwa-btn')?.addEventListener('click', () => {
    ctx.promptInstallPWA();
  });
}
