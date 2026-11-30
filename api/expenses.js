import { requireAdmin } from './_lib/auth.js';
import { query } from './_lib/db.js';
import {
  getCurrentISTYearMonth,
  getMonthDateRange,
  getTodayIST,
  isValidDateStr,
  roundMoney
} from './_lib/finance.js';
import {
  ApiError,
  assertMethod,
  getIdFromRequest,
  getQueryParam,
  handleApiError,
  optionalString,
  parsePositiveAmount,
  readJsonBody,
  requireNonEmptyString,
  sendJson
} from './_lib/http.js';

const EXPENSE_CATEGORIES = [
  'Fuel & Travel',
  'Office Rent',
  'Staff & Commission',
  'Phone & Internet',
  'Stationery & Printing',
  'Operations',
  'Miscellaneous'
];

const PAYMENT_MODES = ['Cash', 'UPI', 'Bank Transfer', 'Cheque', 'Other'];

export default async function handler(req, res) {
  try {
    await requireAdmin(req);
    assertMethod(req, ['GET', 'POST', 'PATCH', 'PUT', 'DELETE']);

    const id = getIdFromRequest(req);
    const { year, month, today } = getCurrentISTYearMonth();

    if (req.method === 'GET') {
      const search = (getQueryParam(req, 'search') || '').trim().toLowerCase();
      const category = (getQueryParam(req, 'category') || 'All').trim();
      const monthParam = (getQueryParam(req, 'month') || '').trim();
      const from = (getQueryParam(req, 'from') || '').trim();
      const to = (getQueryParam(req, 'to') || '').trim();

      const params = [];
      const where = [];

      if (monthParam && /^\d{4}-\d{2}$/.test(monthParam)) {
        const [yy, mm] = monthParam.split('-').map(Number);
        const { startDate, endDate } = getMonthDateRange(yy, mm);
        params.push(startDate, endDate);
        where.push(`expense_date >= $${params.length - 1} AND expense_date <= $${params.length}`);
      } else {
        if (from && isValidDateStr(from)) {
          params.push(from);
          where.push(`expense_date >= $${params.length}`);
        }
        if (to && isValidDateStr(to)) {
          params.push(to);
          where.push(`expense_date <= $${params.length}`);
        }
      }

      if (category && category !== 'All') {
        params.push(category);
        where.push(`category = $${params.length}`);
      }

      const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
      const { startDate: curMonthStart, endDate: curMonthEnd } = getMonthDateRange(year, month);
      const curYearStart = `${year}-01-01`;
      const curYearEnd = `${year}-12-31`;

      const [rowsRes, kpisRes] = await Promise.all([
        query(
          `SELECT * FROM expenses ${whereSql} ORDER BY expense_date DESC, created_at DESC, id DESC`,
          params
        ),
        query(
          `SELECT
             COALESCE(SUM(CASE WHEN expense_date = $1 THEN amount ELSE 0 END), 0) AS today_total,
             COALESCE(SUM(CASE WHEN expense_date >= $2 AND expense_date <= $3 THEN amount ELSE 0 END), 0) AS month_total,
             COALESCE(SUM(CASE WHEN expense_date >= $4 AND expense_date <= $5 THEN amount ELSE 0 END), 0) AS year_total,
             COALESCE(SUM(amount), 0) AS all_time_total
           FROM expenses`,
          [today, curMonthStart, curMonthEnd, curYearStart, curYearEnd]
        )
      ]);

      let expenses = rowsRes.rows.map((e) => ({
        ...e,
        id: Number(e.id),
        amount: roundMoney(e.amount)
      }));

      if (search) {
        expenses = expenses.filter(
          (e) =>
            e.title.toLowerCase().includes(search) ||
            e.category.toLowerCase().includes(search) ||
            (e.notes || '').toLowerCase().includes(search)
        );
      }

      const byCategoryMap = new Map();
      for (const e of expenses) {
        byCategoryMap.set(e.category, roundMoney((byCategoryMap.get(e.category) || 0) + e.amount));
      }

      const byCategory = Array.from(byCategoryMap.entries())
        .map(([cat, total]) => ({ category: cat, total }))
        .sort((a, b) => b.total - a.total);

      return sendJson(res, 200, {
        today_ist: today,
        categories: EXPENSE_CATEGORIES,
        expenses,
        summary: {
          today_total: roundMoney(kpisRes.rows[0]?.today_total || 0),
          month_total: roundMoney(kpisRes.rows[0]?.month_total || 0),
          year_total: roundMoney(kpisRes.rows[0]?.year_total || 0),
          all_time_total: roundMoney(kpisRes.rows[0]?.all_time_total || 0),
          filtered_total: roundMoney(expenses.reduce((s, e) => s + e.amount, 0)),
          filtered_count: expenses.length,
          by_category: byCategory
        }
      });
    }

    if (req.method === 'POST') {
      const body = await readJsonBody(req);
      const title = requireNonEmptyString(body.title, 'Expense title', 160);
      const category = EXPENSE_CATEGORIES.includes(body.category)
        ? body.category
        : requireNonEmptyString(body.category || 'Operations', 'Category', 64);
      const amount = parsePositiveAmount(body.amount, 'Expense amount');
      const expenseDate = body.expense_date ? String(body.expense_date).trim() : getTodayIST();
      const paymentMode = PAYMENT_MODES.includes(body.payment_mode) ? body.payment_mode : 'Cash';
      const notes = optionalString(body.notes, 1000);

      if (!isValidDateStr(expenseDate)) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid expense date format (YYYY-MM-DD).');
      }

      const resRow = await query(
        `INSERT INTO expenses (title, category, amount, expense_date, payment_mode, notes)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING *`,
        [title, category, amount, expenseDate, paymentMode, notes]
      );

      return sendJson(res, 201, {
        message: 'Expense recorded.',
        expense: {
          ...resRow.rows[0],
          id: Number(resRow.rows[0].id),
          amount: roundMoney(resRow.rows[0].amount)
        }
      });
    }

    if (req.method === 'PATCH' || req.method === 'PUT') {
      if (!id) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'Expense id is required.');
      }
      const body = await readJsonBody(req);
      const title = requireNonEmptyString(body.title, 'Expense title', 160);
      const category = requireNonEmptyString(body.category || 'Operations', 'Category', 64);
      const amount = parsePositiveAmount(body.amount, 'Expense amount');
      const expenseDate = body.expense_date ? String(body.expense_date).trim() : getTodayIST();
      const paymentMode = PAYMENT_MODES.includes(body.payment_mode) ? body.payment_mode : 'Cash';
      const notes = optionalString(body.notes, 1000);

      if (!isValidDateStr(expenseDate)) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid expense date format (YYYY-MM-DD).');
      }

      const resRow = await query(
        `UPDATE expenses
         SET title = $1, category = $2, amount = $3, expense_date = $4,
             payment_mode = $5, notes = $6, updated_at = NOW()
         WHERE id = $7
         RETURNING *`,
        [title, category, amount, expenseDate, paymentMode, notes, id]
      );
      if (resRow.rows.length === 0) {
        throw new ApiError(404, 'NOT_FOUND', 'Expense not found.');
      }

      return sendJson(res, 200, {
        message: 'Expense updated.',
        expense: {
          ...resRow.rows[0],
          id: Number(resRow.rows[0].id),
          amount: roundMoney(resRow.rows[0].amount)
        }
      });
    }

    if (req.method === 'DELETE') {
      if (!id) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'Expense id is required.');
      }
      const delRes = await query(`DELETE FROM expenses WHERE id = $1 RETURNING id`, [id]);
      if (delRes.rows.length === 0) {
        throw new ApiError(404, 'NOT_FOUND', 'Expense not found.');
      }
      return sendJson(res, 200, {
        message: 'Expense deleted.',
        deleted_id: Number(delRes.rows[0].id)
      });
    }
  } catch (err) {
    return handleApiError(res, err);
  }
}
