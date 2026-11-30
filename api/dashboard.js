import { requireAdmin } from './_lib/auth.js';
import { fetchAllLoansWithCustomers } from './_lib/data.js';
import { query } from './_lib/db.js';
import {
  addDaysToDateStr,
  getCurrentISTYearMonth,
  getMonthDateRange,
  roundMoney
} from './_lib/finance.js';
import { assertMethod, handleApiError, sendJson } from './_lib/http.js';

export default async function handler(req, res) {
  try {
    assertMethod(req, ['GET']);
    await requireAdmin(req);

    const { year, month, today } = getCurrentISTYearMonth();
    const { startDate: monthStart, endDate: monthEnd } = getMonthDateRange(year, month);
    const dailyStart = addDaysToDateStr(today, -13);

    // Build 12-month window starting 11 months ago in IST
    const monthKeys = [];
    for (let offset = 11; offset >= 0; offset -= 1) {
      let m = month - offset;
      let y = year;
      while (m <= 0) {
        m += 12;
        y -= 1;
      }
      monthKeys.push(`${y}-${String(m).padStart(2, '0')}`);
    }
    const yearlyWindowStart = `${monthKeys[0]}-01`;

    const [
      customersCountRes,
      loans,
      todayPaymentsRes,
      monthPaymentsRes,
      monthExpensesRes,
      recentPaymentsRes,
      dailyPaymentsRes,
      dailyLoansRes,
      monthlyPaymentsSeriesRes,
      monthlyLoansSeriesRes,
      monthlyExpensesSeriesRes
    ] = await Promise.all([
      query(`SELECT COUNT(*)::int AS total FROM customers`),
      fetchAllLoansWithCustomers({ todayIST: today }),
      query(
        `SELECT COALESCE(SUM(amount), 0) AS total, COUNT(*)::int AS count
         FROM payments WHERE payment_date = $1`,
        [today]
      ),
      query(
        `SELECT COALESCE(SUM(amount), 0) AS total, COUNT(*)::int AS count
         FROM payments WHERE payment_date >= $1 AND payment_date <= $2`,
        [monthStart, monthEnd]
      ),
      query(
        `SELECT COALESCE(SUM(amount), 0) AS total
         FROM expenses WHERE expense_date >= $1 AND expense_date <= $2`,
        [monthStart, monthEnd]
      ),
      query(
        `SELECT p.*, c.name AS customer_name, c.mobile AS customer_mobile,
                c.customer_code, l.loan_code
         FROM payments p
         JOIN customers c ON c.id = p.customer_id
         JOIN loans l ON l.id = p.loan_id
         ORDER BY p.payment_date DESC, p.created_at DESC, p.id DESC
         LIMIT 10`
      ),
      query(
        `SELECT payment_date AS date, COALESCE(SUM(amount), 0) AS total
         FROM payments
         WHERE payment_date >= $1 AND payment_date <= $2
         GROUP BY payment_date`,
        [dailyStart, today]
      ),
      query(
        `SELECT money_given_date AS date, COALESCE(SUM(amount_given), 0) AS total
         FROM loans
         WHERE money_given_date >= $1 AND money_given_date <= $2
         GROUP BY money_given_date`,
        [dailyStart, today]
      ),
      query(
        `SELECT TO_CHAR(payment_date, 'YYYY-MM') AS month_key, COALESCE(SUM(amount), 0) AS total
         FROM payments
         WHERE payment_date >= $1
         GROUP BY TO_CHAR(payment_date, 'YYYY-MM')`,
        [yearlyWindowStart]
      ),
      query(
        `SELECT TO_CHAR(money_given_date, 'YYYY-MM') AS month_key, COALESCE(SUM(amount_given), 0) AS total
         FROM loans
         WHERE money_given_date >= $1
         GROUP BY TO_CHAR(money_given_date, 'YYYY-MM')`,
        [yearlyWindowStart]
      ),
      query(
        `SELECT TO_CHAR(expense_date, 'YYYY-MM') AS month_key, COALESCE(SUM(amount), 0) AS total
         FROM expenses
         WHERE expense_date >= $1
         GROUP BY TO_CHAR(expense_date, 'YYYY-MM')`,
        [yearlyWindowStart]
      )
    ]);

    const totalCustomers = customersCountRes.rows[0]?.total || 0;
    const totalMoneyGiven = roundMoney(loans.reduce((s, l) => s + l.amount_given, 0));
    const totalCollectible = roundMoney(loans.reduce((s, l) => s + l.total_collectible, 0));
    const totalCollected = roundMoney(loans.reduce((s, l) => s + l.total_collected, 0));
    const outstandingBalance = roundMoney(loans.reduce((s, l) => s + l.remaining_balance, 0));

    const todaysDueLoans = loans.filter((l) => l.status === 'Due Today');
    const overdueLoans = loans
      .filter((l) => l.status === 'Overdue')
      .sort((a, b) => b.overdue_days - a.overdue_days || b.remaining_balance - a.remaining_balance);

    const todaysDueAmount = roundMoney(
      todaysDueLoans.reduce((s, l) => s + Math.min(l.collection_amount, l.remaining_balance), 0)
    );
    const overdueAmount = roundMoney(
      overdueLoans.reduce((s, l) => s + l.remaining_balance, 0)
    );

    const dailyCollectedMap = new Map(dailyPaymentsRes.rows.map((r) => [r.date, Number(r.total)]));
    const dailyGivenMap = new Map(dailyLoansRes.rows.map((r) => [r.date, Number(r.total)]));
    const dailySeries = [];
    for (let i = 0; i < 14; i += 1) {
      const d = addDaysToDateStr(dailyStart, i);
      const dt = new Date(`${d}T00:00:00Z`);
      const label = dt.toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        timeZone: 'UTC'
      });
      dailySeries.push({
        date: d,
        label,
        collected: roundMoney(dailyCollectedMap.get(d) || 0),
        given: roundMoney(dailyGivenMap.get(d) || 0)
      });
    }

    const mCollectedMap = new Map(monthlyPaymentsSeriesRes.rows.map((r) => [r.month_key, Number(r.total)]));
    const mGivenMap = new Map(monthlyLoansSeriesRes.rows.map((r) => [r.month_key, Number(r.total)]));
    const mExpenseMap = new Map(monthlyExpensesSeriesRes.rows.map((r) => [r.month_key, Number(r.total)]));

    const monthlySeries = monthKeys.map((mk) => {
      const [yy, mm] = mk.split('-').map(Number);
      const dt = new Date(Date.UTC(yy, mm - 1, 1));
      const label = dt.toLocaleDateString('en-IN', {
        month: 'short',
        year: '2-digit',
        timeZone: 'UTC'
      });
      return {
        month_key: mk,
        label,
        collected: roundMoney(mCollectedMap.get(mk) || 0),
        given: roundMoney(mGivenMap.get(mk) || 0),
        expenses: roundMoney(mExpenseMap.get(mk) || 0)
      };
    });

    return sendJson(res, 200, {
      today_ist: today,
      kpis: {
        total_customers: totalCustomers,
        total_loans: loans.length,
        total_money_given: totalMoneyGiven,
        total_collectible: totalCollectible,
        todays_collection: roundMoney(todayPaymentsRes.rows[0]?.total || 0),
        todays_payment_count: todayPaymentsRes.rows[0]?.count || 0,
        this_month_collection: roundMoney(monthPaymentsRes.rows[0]?.total || 0),
        this_month_payment_count: monthPaymentsRes.rows[0]?.count || 0,
        this_month_expenses: roundMoney(monthExpensesRes.rows[0]?.total || 0),
        total_collected: totalCollected,
        outstanding_balance: outstandingBalance,
        todays_due_count: todaysDueLoans.length,
        todays_due_amount: todaysDueAmount,
        overdue_count: overdueLoans.length,
        overdue_amount: overdueAmount
      },
      todays_due_loans: todaysDueLoans,
      overdue_loans: overdueLoans,
      recent_transactions: recentPaymentsRes.rows.map((p) => ({
        ...p,
        id: Number(p.id),
        loan_id: Number(p.loan_id),
        customer_id: Number(p.customer_id),
        amount: roundMoney(p.amount)
      })),
      charts: {
        daily_collections: dailySeries,
        monthly_collections: monthlySeries
      }
    });
  } catch (err) {
    return handleApiError(res, err);
  }
}
