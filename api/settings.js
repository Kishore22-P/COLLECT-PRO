import { requireAdmin } from './_lib/auth.js';
import { getAppSettings } from './_lib/data.js';
import { query } from './_lib/db.js';
import { getTodayIST, IST_TIMEZONE } from './_lib/finance.js';
import {
  ApiError,
  assertMethod,
  getQueryParam,
  handleApiError,
  optionalString,
  readJsonBody,
  requireNonEmptyString,
  sendJson
} from './_lib/http.js';

const ALLOWED_FREQUENCIES = ['Daily', 'Weekly', 'Monthly', 'One-Time', 'Custom'];

export default async function handler(req, res) {
  try {
    const admin = await requireAdmin(req);
    assertMethod(req, ['GET', 'PUT', 'PATCH']);

    if (req.method === 'GET') {
      const exportType = getQueryParam(req, 'export');
      const settings = await getAppSettings();

      if (exportType === 'backup') {
        const [customers, loans, payments, expenses] = await Promise.all([
          query(`SELECT * FROM customers ORDER BY id ASC`),
          query(`SELECT * FROM loans ORDER BY id ASC`),
          query(`SELECT * FROM payments ORDER BY id ASC`),
          query(`SELECT * FROM expenses ORDER BY id ASC`)
        ]);

        return sendJson(res, 200, {
          exported_at: new Date().toISOString(),
          timezone: IST_TIMEZONE,
          today_ist: getTodayIST(),
          settings,
          customers: customers.rows,
          loans: loans.rows,
          payments: payments.rows,
          expenses: expenses.rows
        });
      }

      return sendJson(res, 200, {
        settings,
        admin,
        timezone: IST_TIMEZONE,
        today_ist: getTodayIST()
      });
    }

    const body = await readJsonBody(req);
    const businessName = requireNonEmptyString(body.business_name || 'KS Finance', 'Business name', 140);
    const tagline = requireNonEmptyString(body.tagline || 'Track • Collect • Grow', 'Tagline', 180);
    const contactPhone = optionalString(body.contact_phone, 32);
    const businessAddress = optionalString(body.business_address, 500);
    const receiptFooter = optionalString(
      body.receipt_footer ?? 'Thank you for your payment with KS Finance.',
      400
    );
    const defaultCollectionFrequency = ALLOWED_FREQUENCIES.includes(body.default_collection_frequency)
      ? body.default_collection_frequency
      : 'Daily';

    const reminderDays = Number(body.reminder_days_before ?? 3);
    if (!Number.isInteger(reminderDays) || reminderDays < 0 || reminderDays > 60) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Reminder days must be between 0 and 60.');
    }

    const whatsappTemplate = optionalString(body.whatsapp_template, 1000) ||
      'Hello {name}, reminder from {business}: Your pending balance is {balance} (Due Date: {due_date}). Kindly arrange payment. Thank you!';

    let updated = await query(
      `UPDATE app_settings
       SET business_name = $1,
           tagline = $2,
           contact_phone = $3,
           business_address = $4,
           receipt_footer = $5,
           default_collection_frequency = $6,
           reminder_days_before = $7,
           whatsapp_template = $8,
           updated_at = NOW()
       WHERE id = 1
       RETURNING *`,
      [
        businessName,
        tagline,
        contactPhone,
        businessAddress,
        receiptFooter,
        defaultCollectionFrequency,
        reminderDays,
        whatsappTemplate
      ]
    );

    if (updated.rows.length === 0) {
      updated = await query(
        `INSERT INTO app_settings (
          id, business_name, tagline, contact_phone, business_address,
          receipt_footer, default_collection_frequency, reminder_days_before,
          whatsapp_template, updated_at
        ) VALUES (1, $1, $2, $3, $4, $5, $6, $7, $8, NOW())
        RETURNING *`,
        [
          businessName,
          tagline,
          contactPhone,
          businessAddress,
          receiptFooter,
          defaultCollectionFrequency,
          reminderDays,
          whatsappTemplate
        ]
      );
    }

    return sendJson(res, 200, {
      message: 'Settings saved successfully.',
      settings: updated.rows[0]
    });
  } catch (err) {
    return handleApiError(res, err);
  }
}
