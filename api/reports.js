import { requireAdmin } from './_lib/auth.js';
import { fetchAllLoansWithCustomers } from './_lib/data.js';
import { query } from './_lib/db.js';
import {
  getCurrentISTYearMonth,
  getMonthDateRange,
  roundMoney
} from './_lib/finance.js';
import { ApiError, assertMethod, getQueryParam, handleApiError, sendJson } from './_lib/http.js';

function resolveReportType(req) {
  const qType = getQueryParam(req, 'type');
  if (qType) return qType.toLowerCase();
  try {
    const url = new URL(req.url, 'http://localhost');
    const last = url.pathname.split('/').filter(Boolean).pop();
    if (last === 'monthly' || last === 'yearly') return last;
  } catch {
    // ignore
  }
  return 'monthly';
}

export default async function handler(req, res) {
  try {
    await requireAdmin(req);
    assertMethod(req, ['GET']);

    const type = resolveReportType(req);
    const { year: curYear, month: curMonth, today } = getCurrentISTYearMonth();

    if (type === 'monthly') {
      const year = Number(getQueryParam(req, 'year') || curYear);
      const month = Number(getQueryParam(req, 'month') || curMonth);
      if (!Number.isInteger(year) || year < 2000 || year > 2100 || !Number.isInteger(month) || month < 1 || month > 12) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid year or month.');
      }

      const { startDate, endDate, daysInMonth } = getMonthDateRange(year, month);

      const [
        loansInMonthRes,
        paymentsInMonthRes,
        expensesInMonthRes,
        newCustomersRes,
        allLoans
      ] = await Promise.all([
        query(
          `SELECT l.*, c.customer_code, c.name AS customer_name, c.mobile AS customer_mobile
           FROM loans l
           JOIN customers c ON c.id = l.customer_id
           WHERE l.money_given_date >= $1 AND l.money_given_date <= $2
           ORDER BY l.money_given_date DESC, l.id DESC`,
          [startDate, endDate]
        ),
        query(
          `SELECT p.*, c.customer_code, c.name AS customer_name, c.mobile AS customer_mobile,
                  l.loan_code
           FROM payments p
           JOIN customers c ON c.id = p.customer_id
           JOIN loans l ON l.id = p.loan_id
           WHERE p.payment_date >= $1 AND p.payment_date <= $2
           ORDER BY p.payment_date DESC, p.created_at DESC, p.id DESC`,
          [startDate, endDate]
        ),
        query(
          `SELECT * FROM expenses
           WHERE expense_date >= $1 AND expense_date <= $2
           ORDER BY expense_date DESC, id DESC`,
          [startDate, endDate]
        ),
        query(
          `SELECT COUNT(*)::int AS count FROM customers
           WHERE (created_at AT TIME ZONE 'Asia/Kolkata')::date >= $1
             AND (created_at AT TIME ZONE 'Asia/Kolkata')::date <= $2`,
          [startDate, endDate]
        ),
        fetchAllLoansWithCustomers({ todayIST: today })
      ]);

      const loansInMonth = loansInMonthRes.rows.map((l) => ({
        ...l,
        id: Number(l.id),
        amount_given: roundMoney(l.amount_given),
        total_collectible: roundMoney(l.total_collectible)
      }));
      const paymentsInMonth = paymentsInMonthRes.rows.map((p) => ({
        ...p,
        id: Number(p.id),
        amount: roundMoney(p.amount)
      }));
      const expensesInMonth = expensesInMonthRes.rows.map((e) => ({
        ...e,
        id: Number(e.id),
        amount: roundMoney(e.amount)
      }));

      const totalGiven = roundMoney(loansInMonth.reduce((s, l) => s + l.amount_given, 0));
      const totalCollected = roundMoney(paymentsInMonth.reduce((s, p) => s + p.amount, 0));
      const totalExpenses = roundMoney(expensesInMonth.reduce((s, e) => s + e.amount, 0));
      const operatingSurplus = roundMoney(totalCollected - totalExpenses);
      const netCashFlow = roundMoney(totalCollected - totalGiven - totalExpenses);

      const loansCompletedInMonth = allLoans.filter(
        (l) =>
          l.status === 'Completed' &&
          l.last_payment_date &&
          l.last_payment_date >= startDate &&
          l.last_payment_date <= endDate
      ).length;

      const dailyMap = new Map();
      for (let day = 1; day <= daysInMonth; day += 1) {
        const dStr = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        dailyMap.set(dStr, {
          date: dStr,
          day,
          label: `${day}`,
          collected: 0,
          given: 0,
          expenses: 0,
          payments_count: 0
        });
      }

      for (const p of paymentsInMonth) {
        const bucket = dailyMap.get(p.payment_date);
        if (bucket) {
          bucket.collected = roundMoney(bucket.collected + p.amount);
          bucket.payments_count += 1;
        }
      }
      for (const l of loansInMonth) {
        const bucket = dailyMap.get(l.money_given_date);
        if (bucket) {
          bucket.given = roundMoney(bucket.given + l.amount_given);
        }
      }
      for (const e of expensesInMonth) {
        const bucket = dailyMap.get(e.expense_date);
        if (bucket) {
          bucket.expenses = roundMoney(bucket.expenses + e.amount);
        }
      }

      const modeMap = new Map();
      for (const p of paymentsInMonth) {
        const cur = modeMap.get(p.payment_mode) || { mode: p.payment_mode, count: 0, total: 0 };
        cur.count += 1;
        cur.total = roundMoney(cur.total + p.amount);
        modeMap.set(p.payment_mode, cur);
      }

      const expCatMap = new Map();
      for (const e of expensesInMonth) {
        const cur = expCatMap.get(e.category) || { category: e.category, count: 0, total: 0 };
        cur.count += 1;
        cur.total = roundMoney(cur.total + e.amount);
        expCatMap.set(e.category, cur);
      }

      return sendJson(res, 200, {
        type: 'monthly',
        year,
        month,
        start_date: startDate,
        end_date: endDate,
        summary: {
          total_given: totalGiven,
          total_collected: totalCollected,
          total_expenses: totalExpenses,
          operating_surplus: operatingSurplus,
          net_cash_flow: netCashFlow,
          new_customers: newCustomersRes.rows[0]?.count || 0,
          new_loans: loansInMonth.length,
          payments_count: paymentsInMonth.length,
          loans_completed: loansCompletedInMonth
        },
        daily_series: Array.from(dailyMap.values()),
        payment_modes: Array.from(modeMap.values()).sort((a, b) => b.total - a.total),
        expense_categories: Array.from(expCatMap.values()).sort((a, b) => b.total - a.total),
        loans_in_month: loansInMonth,
        payments_in_month: paymentsInMonth,
        expenses_in_month: expensesInMonth
      });
    }

    if (type === 'yearly') {
      const year = Number(getQueryParam(req, 'year') || curYear);
      if (!Number.isInteger(year) || year < 2000 || year > 2100) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid year.');
      }

      const startDate = `${year}-01-01`;
      const endDate = `${year}-12-31`;

      const [loansRes, paymentsRes, expensesRes, newCustomersRes, allLoans] = await Promise.all([
        query(
          `SELECT id, amount_given, total_collectible, money_given_date
           FROM loans WHERE money_given_date >= $1 AND money_given_date <= $2`,
          [startDate, endDate]
        ),
        query(
          `SELECT id, amount, payment_date, payment_mode
           FROM payments WHERE payment_date >= $1 AND payment_date <= $2`,
          [startDate, endDate]
        ),
        query(
          `SELECT id, amount, expense_date, category
           FROM expenses WHERE expense_date >= $1 AND expense_date <= $2`,
          [startDate, endDate]
        ),
        query(
          `SELECT COUNT(*)::int AS count FROM customers
           WHERE (created_at AT TIME ZONE 'Asia/Kolkata')::date >= $1
             AND (created_at AT TIME ZONE 'Asia/Kolkata')::date <= $2`,
          [startDate, endDate]
        ),
        fetchAllLoansWithCustomers({ todayIST: today })
      ]);

      const monthlyMap = new Map();
      const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      for (let m = 1; m <= 12; m += 1) {
        const key = `${year}-${String(m).padStart(2, '0')}`;
        monthlyMap.set(key, {
          month: m,
          month_key: key,
          label: monthNames[m - 1],
          given: 0,
          collected: 0,
          expenses: 0,
          operating_surplus: 0,
          net_cash_flow: 0,
          payments_count: 0,
          loans_count: 0
        });
      }

      for (const l of loansRes.rows) {
        const key = String(l.money_given_date).slice(0, 7);
        const bucket = monthlyMap.get(key);
        if (bucket) {
          bucket.given = roundMoney(bucket.given + Number(l.amount_given));
          bucket.loans_count += 1;
        }
      }
      for (const p of paymentsRes.rows) {
        const key = String(p.payment_date).slice(0, 7);
        const bucket = monthlyMap.get(key);
        if (bucket) {
          bucket.collected = roundMoney(bucket.collected + Number(p.amount));
          bucket.payments_count += 1;
        }
      }
      for (const e of expensesRes.rows) {
        const key = String(e.expense_date).slice(0, 7);
        const bucket = monthlyMap.get(key);
        if (bucket) {
          bucket.expenses = roundMoney(bucket.expenses + Number(e.amount));
        }
      }

      const monthlySeries = Array.from(monthlyMap.values()).map((row) => ({
        ...row,
        operating_surplus: roundMoney(row.collected - row.expenses),
        net_cash_flow: roundMoney(row.collected - row.given - row.expenses)
      }));

      const totalGiven = roundMoney(monthlySeries.reduce((s, r) => s + r.given, 0));
      const totalCollected = roundMoney(monthlySeries.reduce((s, r) => s + r.collected, 0));
      const totalExpenses = roundMoney(monthlySeries.reduce((s, r) => s + r.expenses, 0));
      const operatingSurplus = roundMoney(totalCollected - totalExpenses);
      const netCashFlow = roundMoney(totalCollected - totalGiven - totalExpenses);

      const modeMap = new Map();
      for (const p of paymentsRes.rows) {
        const amt = Number(p.amount);
        const cur = modeMap.get(p.payment_mode) || { mode: p.payment_mode, count: 0, total: 0 };
        cur.count += 1;
        cur.total = roundMoney(cur.total + amt);
        modeMap.set(p.payment_mode, cur);
      }

      const expCatMap = new Map();
      for (const e of expensesRes.rows) {
        const amt = Number(e.amount);
        const cur = expCatMap.get(e.category) || { category: e.category, count: 0, total: 0 };
        cur.count += 1;
        cur.total = roundMoney(cur.total + amt);
        expCatMap.set(e.category, cur);
      }

      const activeBalance = roundMoney(allLoans.reduce((s, l) => s + l.remaining_balance, 0));
      const overdueBalance = roundMoney(
        allLoans.filter((l) => l.status === 'Overdue').reduce((s, l) => s + l.remaining_balance, 0)
      );

      return sendJson(res, 200, {
        type: 'yearly',
        year,
        summary: {
          total_given: totalGiven,
          total_collected: totalCollected,
          total_expenses: totalExpenses,
          operating_surplus: operatingSurplus,
          net_cash_flow: netCashFlow,
          new_customers: newCustomersRes.rows[0]?.count || 0,
          new_loans: loansRes.rows.length,
          payments_count: paymentsRes.rows.length,
          collection_efficiency_pct:
            totalGiven > 0 ? Math.round((totalCollected / totalGiven) * 1000) / 10 : 0,
          active_portfolio_balance: activeBalance,
          overdue_portfolio_balance: overdueBalance
        },
        monthly_series: monthlySeries,
        payment_modes: Array.from(modeMap.values()).sort((a, b) => b.total - a.total),
        expense_categories: Array.from(expCatMap.values()).sort((a, b) => b.total - a.total)
      });
    }

    throw new ApiError(400, 'VALIDATION_ERROR', 'Report type must be "monthly" or "yearly".');
  } catch (err) {
    return handleApiError(res, err);
  }
}
