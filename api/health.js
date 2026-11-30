import { getTodayIST, IST_TIMEZONE } from './_lib/finance.js';
import { sendJson } from './_lib/http.js';

export default async function handler(req, res) {
  return sendJson(res, 200, {
    ok: true,
    service: 'KS Finance API',
    tagline: 'Track • Collect • Grow',
    timezone: IST_TIMEZONE,
    today_ist: getTodayIST()
  });
}
