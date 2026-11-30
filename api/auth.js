import { requireAdmin } from './_lib/auth.js';
import { getAppSettings } from './_lib/data.js';
import { ensureSchema } from './_lib/db.js';
import { getTodayIST, IST_TIMEZONE } from './_lib/finance.js';
import { assertMethod, handleApiError, sendJson } from './_lib/http.js';

export default async function handler(req, res) {
  try {
    assertMethod(req, ['GET']);
    const user = await requireAdmin(req);
    await ensureSchema();
    const settings = await getAppSettings();

    return sendJson(res, 200, {
      authorized: true,
      user,
      settings,
      timezone: IST_TIMEZONE,
      today_ist: getTodayIST()
    });
  } catch (err) {
    return handleApiError(res, err);
  }
}
