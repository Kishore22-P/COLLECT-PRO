import { query } from './db.js';
import {
  aggregateCustomerMetrics,
  computeLoanMetrics,
  getTodayIST
} from './finance.js';

export async function getAppSettings(dbClient = null) {
  const runner = dbClient || { query };
  const result = await runner.query(`SELECT * FROM app_settings WHERE id = 1`);
  if (result.rows.length > 0) {
    return result.rows[0];
  }
  const inserted = await runner.query(
    `INSERT INTO app_settings (id) VALUES (1) ON CONFLICT (id) DO UPDATE SET id = 1 RETURNING *`
  );
  return inserted.rows[0];
}

export async function fetchAllLoansWithCustomers(filters = {}) {
  const todayIST = filters.todayIST || getTodayIST();
  const params = [];
  const where = [];

  if (filters.customerId) {
    params.push(filters.customerId);
    where.push(`l.customer_id = $${params.length}`);
  }
  if (filters.loanId) {
    params.push(filters.loanId);
    where.push(`l.id = $${params.length}`);
  }

  const whereClause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const sql = `
    SELECT
      l.*,
      c.customer_code,
      c.name AS customer_name,
      c.mobile AS customer_mobile,
      c.place_address AS customer_place,
      COALESCE(SUM(p.amount), 0) AS total_collected,
      COUNT(p.id)::int AS payment_count,
      MAX(p.payment_date) AS last_payment_date
    FROM loans l
    JOIN customers c ON c.id = l.customer_id
    LEFT JOIN payments p ON p.loan_id = l.id
    ${whereClause}
    GROUP BY l.id, c.id
    ORDER BY l.due_date ASC, l.id DESC
  `;

  const result = await query(sql, params);
  return result.rows.map((row) => computeLoanMetrics(row, todayIST));
}

export async function fetchAllCustomersAggregated(todayIST = getTodayIST()) {
  const [customersRes, loans] = await Promise.all([
    query(`SELECT * FROM customers ORDER BY id DESC`),
    fetchAllLoansWithCustomers({ todayIST })
  ]);

  const loansByCustomer = new Map();
  for (const loan of loans) {
    if (!loansByCustomer.has(loan.customer_id)) {
      loansByCustomer.set(loan.customer_id, []);
    }
    loansByCustomer.get(loan.customer_id).push(loan);
  }

  return customersRes.rows.map((cust) =>
    aggregateCustomerMetrics(cust, loansByCustomer.get(Number(cust.id)) || [], todayIST)
  );
}
