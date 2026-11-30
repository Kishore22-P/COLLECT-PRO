import { requireAdmin } from './_lib/auth.js';
import { fetchAllLoansWithCustomers, getAppSettings } from './_lib/data.js';
import { query } from './_lib/db.js';
import { addDaysToDateStr, getTodayIST } from './_lib/finance.js';
import {
  ApiError,
  assertMethod,
  handleApiError,
  readJsonBody,
  sendJson
} from './_lib/http.js';

export default async function handler(req, res) {
  try {
    await requireAdmin(req);
    assertMethod(req, ['GET', 'POST']);

    const todayIST = getTodayIST();

    if (req.method === 'GET') {
      const [loans, settings, readsRes] = await Promise.all([
        fetchAllLoansWithCustomers({ todayIST }),
        getAppSettings(),
        query(`SELECT alert_key FROM notification_reads`)
      ]);

      const readSet = new Set(readsRes.rows.map((r) => r.alert_key));
      const reminderDays = Number(settings.reminder_days_before ?? 3);
      const sevenDaysAgo = addDaysToDateStr(todayIST, -7);

      const notifications = [];

      // 1. Overdue alerts (highest urgency)
      for (const loan of loans) {
        if (loan.status === 'Overdue') {
          const alertKey = `overdue-${loan.id}-${todayIST}`;
          notifications.push({
            alert_key: alertKey,
            type: 'overdue',
            severity: 'danger',
            title: `Overdue by ${loan.overdue_days} day${loan.overdue_days === 1 ? '' : 's'}: ${loan.customer_name}`,
            message: `${loan.loan_code} was due on ${loan.due_date}. Remaining balance is ₹${loan.remaining_balance.toLocaleString('en-IN')}.`,
            loan_id: loan.id,
            customer_id: loan.customer_id,
            customer_name: loan.customer_name,
            customer_mobile: loan.customer_mobile,
            due_date: loan.due_date,
            overdue_days: loan.overdue_days,
            remaining_balance: loan.remaining_balance,
            collection_amount: loan.collection_amount,
            is_read: readSet.has(alertKey)
          });
        }
      }

      // 2. Due Today alerts
      for (const loan of loans) {
        if (loan.status === 'Due Today') {
          const alertKey = `due-today-${loan.id}-${todayIST}`;
          notifications.push({
            alert_key: alertKey,
            type: 'due_today',
            severity: 'warning',
            title: `Due Today: ${loan.customer_name}`,
            message: `${loan.loan_code} is due today (${loan.due_date}). Expected collection ₹${Math.min(loan.collection_amount, loan.remaining_balance).toLocaleString('en-IN')}, remaining ₹${loan.remaining_balance.toLocaleString('en-IN')}.`,
            loan_id: loan.id,
            customer_id: loan.customer_id,
            customer_name: loan.customer_name,
            customer_mobile: loan.customer_mobile,
            due_date: loan.due_date,
            overdue_days: 0,
            remaining_balance: loan.remaining_balance,
            collection_amount: loan.collection_amount,
            is_read: readSet.has(alertKey)
          });
        }
      }

      // 3. Upcoming due alerts within configured reminder window
      for (const loan of loans) {
        if (
          loan.status === 'Upcoming' &&
          loan.days_until_due > 0 &&
          loan.days_until_due <= reminderDays
        ) {
          const alertKey = `upcoming-${loan.id}-${todayIST}`;
          notifications.push({
            alert_key: alertKey,
            type: 'upcoming',
            severity: 'info',
            title: `Upcoming in ${loan.days_until_due} day${loan.days_until_due === 1 ? '' : 's'}: ${loan.customer_name}`,
            message: `${loan.loan_code} is due on ${loan.due_date}. Remaining balance ₹${loan.remaining_balance.toLocaleString('en-IN')}.`,
            loan_id: loan.id,
            customer_id: loan.customer_id,
            customer_name: loan.customer_name,
            customer_mobile: loan.customer_mobile,
            due_date: loan.due_date,
            overdue_days: 0,
            remaining_balance: loan.remaining_balance,
            collection_amount: loan.collection_amount,
            is_read: readSet.has(alertKey)
          });
        }
      }

      // 4. Recently completed loans in last 7 days
      for (const loan of loans) {
        if (
          loan.status === 'Completed' &&
          loan.last_payment_date &&
          loan.last_payment_date >= sevenDaysAgo
        ) {
          const alertKey = `completed-${loan.id}`;
          notifications.push({
            alert_key: alertKey,
            type: 'completed',
            severity: 'success',
            title: `Loan Completed: ${loan.customer_name}`,
            message: `${loan.loan_code} (₹${loan.total_collectible.toLocaleString('en-IN')}) was fully collected on ${loan.last_payment_date}.`,
            loan_id: loan.id,
            customer_id: loan.customer_id,
            customer_name: loan.customer_name,
            customer_mobile: loan.customer_mobile,
            due_date: loan.due_date,
            overdue_days: 0,
            remaining_balance: 0,
            collection_amount: loan.collection_amount,
            is_read: readSet.has(alertKey)
          });
        }
      }

      // Sort overdue first by overdue_days DESC
      const orderWeight = { overdue: 0, due_today: 1, upcoming: 2, completed: 3 };
      notifications.sort((a, b) => {
        const wa = orderWeight[a.type] ?? 9;
        const wb = orderWeight[b.type] ?? 9;
        if (wa !== wb) return wa - wb;
        if (b.overdue_days !== a.overdue_days) return b.overdue_days - a.overdue_days;
        return (a.due_date || '').localeCompare(b.due_date || '');
      });

      const unreadCount = notifications.filter((n) => !n.is_read).length;
      const priorityCount = notifications.filter(
        (n) => (n.type === 'overdue' || n.type === 'due_today') && !n.is_read
      ).length;

      return sendJson(res, 200, {
        today_ist: todayIST,
        notifications,
        counts: {
          total: notifications.length,
          unread: unreadCount,
          priority_unread: priorityCount,
          overdue: notifications.filter((n) => n.type === 'overdue').length,
          due_today: notifications.filter((n) => n.type === 'due_today').length,
          upcoming: notifications.filter((n) => n.type === 'upcoming').length,
          completed: notifications.filter((n) => n.type === 'completed').length
        }
      });
    }

    if (req.method === 'POST') {
      const body = await readJsonBody(req);
      const action = body.action;

      if (action === 'mark_read') {
        if (!body.alert_key || typeof body.alert_key !== 'string') {
          throw new ApiError(400, 'VALIDATION_ERROR', 'alert_key is required.');
        }
        await query(
          `INSERT INTO notification_reads (alert_key) VALUES ($1) ON CONFLICT (alert_key) DO NOTHING`,
          [body.alert_key.slice(0, 160)]
        );
        return sendJson(res, 200, { message: 'Notification marked as read.' });
      }

      if (action === 'mark_all_read') {
        const keys = Array.isArray(body.alert_keys) ? body.alert_keys.slice(0, 500) : [];
        for (const k of keys) {
          if (typeof k === 'string' && k.trim()) {
            await query(
              `INSERT INTO notification_reads (alert_key) VALUES ($1) ON CONFLICT (alert_key) DO NOTHING`,
              [k.trim().slice(0, 160)]
            );
          }
        }
        return sendJson(res, 200, { message: 'All alerts marked as read.' });
      }

      throw new ApiError(400, 'VALIDATION_ERROR', 'Unsupported notification action.');
    }
  } catch (err) {
    return handleApiError(res, err);
  }
}
