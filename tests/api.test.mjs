import test from 'node:test';
import assert from 'node:assert/strict';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { setJwksForTests } from '../api/_lib/auth.js';
import { setDbForTests } from '../api/_lib/db.js';
import { addDaysToDateStr, getTodayIST } from '../api/_lib/finance.js';

import healthHandler from '../api/health.js';
import authHandler from '../api/auth.js';
import customersHandler from '../api/customers.js';
import loansHandler from '../api/loans.js';
import paymentsHandler from '../api/payments.js';
import expensesHandler from '../api/expenses.js';
import dashboardHandler from '../api/dashboard.js';
import reportsHandler from '../api/reports.js';
import notificationsHandler from '../api/notifications.js';
import settingsHandler from '../api/settings.js';

/**
 * Lightweight SQL-faithful in-memory database adapter matching all queries
 * executed by the KS Finance API handlers for deterministic offline integration testing.
 */
function createInMemoryDb() {
  const state = {
    seq: { customers: 0, loans: 0, payments: 0, expenses: 0 },
    customers: [],
    loans: [],
    payments: [],
    expenses: [],
    notification_reads: new Set(),
    app_settings: {
      id: 1,
      business_name: 'KS Finance',
      tagline: 'Track • Collect • Grow',
      contact_phone: '',
      business_address: '',
      receipt_footer: 'Thank you for your payment with KS Finance.',
      default_collection_frequency: 'Daily',
      reminder_days_before: 3,
      whatsapp_template: 'Hello {name}, balance {balance} due {due_date} - {business}',
      updated_at: new Date().toISOString()
    }
  };

  async function runQuery(sqlText, params = []) {
    const sql = sqlText.replace(/\s+/g, ' ').trim();

    if (/SELECT \* FROM app_settings/i.test(sql)) {
      return { rows: [{ ...state.app_settings }] };
    }
    if (/UPDATE app_settings SET/i.test(sql) || (/INSERT INTO app_settings/i.test(sql) && params.length > 0)) {
      if (params.length === 0) {
        return { rows: [{ ...state.app_settings }] };
      }
      state.app_settings = {
        ...state.app_settings,
        business_name: params[0],
        tagline: params[1],
        contact_phone: params[2],
        business_address: params[3],
        receipt_footer: params[4],
        default_collection_frequency: params[5],
        reminder_days_before: params[6],
        whatsapp_template: params[7],
        updated_at: new Date().toISOString()
      };
      return { rows: [{ ...state.app_settings }] };
    }

    if (/SELECT COUNT\(\*\)::int AS total FROM customers/i.test(sql)) {
      return { rows: [{ total: state.customers.length }] };
    }
    if (/SELECT COUNT\(\*\)::int AS count FROM customers/i.test(sql)) {
      const [start, end] = params;
      const count = state.customers.filter((c) => c.created_ist >= start && c.created_ist <= end).length;
      return { rows: [{ count }] };
    }

    if (/SELECT \* FROM customers ORDER BY id DESC/i.test(sql)) {
      return { rows: [...state.customers].sort((a, b) => b.id - a.id) };
    }
    if (/SELECT \* FROM customers ORDER BY id ASC/i.test(sql)) {
      return { rows: [...state.customers].sort((a, b) => a.id - b.id) };
    }
    if (/SELECT \* FROM customers WHERE id = \$1/i.test(sql) || /SELECT id, name FROM customers WHERE id = \$1/i.test(sql)) {
      const row = state.customers.find((c) => c.id === Number(params[0]));
      return { rows: row ? [{ ...row }] : [] };
    }

    if (/INSERT INTO customers/i.test(sql)) {
      const id = ++state.seq.customers;
      const row = {
        id,
        customer_code: params[0],
        name: params[1],
        mobile: params[2],
        place_address: params[3],
        notes: params[4],
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        created_ist: getTodayIST()
      };
      state.customers.push(row);
      return { rows: [{ ...row }] };
    }
    if (/UPDATE customers SET customer_code = \$1 WHERE id = \$2/i.test(sql)) {
      const c = state.customers.find((x) => x.id === Number(params[1]));
      c.customer_code = params[0];
      return { rows: [{ ...c }] };
    }
    if (/UPDATE customers SET name = \$1/i.test(sql)) {
      const c = state.customers.find((x) => x.id === Number(params[4]));
      if (!c) return { rows: [] };
      c.name = params[0];
      c.mobile = params[1];
      c.place_address = params[2];
      c.notes = params[3];
      return { rows: [{ ...c }] };
    }
    if (/DELETE FROM customers WHERE id = \$1/i.test(sql)) {
      const idx = state.customers.findIndex((x) => x.id === Number(params[0]));
      if (idx === -1) return { rows: [] };
      const [removed] = state.customers.splice(idx, 1);
      state.loans = state.loans.filter((l) => l.customer_id !== removed.id);
      state.payments = state.payments.filter((p) => p.customer_id !== removed.id);
      return { rows: [{ id: removed.id, name: removed.name }] };
    }

    if (/INSERT INTO loans/i.test(sql)) {
      const id = ++state.seq.loans;
      const row = {
        id,
        loan_code: params[0],
        customer_id: Number(params[1]),
        amount_given: Number(params[2]),
        total_collectible: Number(params[3]),
        collection_amount: Number(params[4]),
        collection_frequency: params[5],
        money_given_date: params[6],
        due_date: params[7],
        notes: params[8],
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      };
      state.loans.push(row);
      return { rows: [{ ...row }] };
    }
    if (/UPDATE loans SET loan_code = \$1 WHERE id = \$2/i.test(sql)) {
      const l = state.loans.find((x) => x.id === Number(params[1]));
      l.loan_code = params[0];
      return { rows: [{ ...l }] };
    }
    if (/SELECT \* FROM loans WHERE id = \$1/i.test(sql)) {
      const l = state.loans.find((x) => x.id === Number(params[0]));
      return { rows: l ? [{ ...l }] : [] };
    }
    if (/SELECT \* FROM loans ORDER BY id ASC/i.test(sql)) {
      return { rows: [...state.loans].sort((a, b) => a.id - b.id) };
    }
    if (/FROM loans l JOIN customers c ON c\.id = l\.customer_id WHERE l\.id = \$1/i.test(sql)) {
      const l = state.loans.find((x) => x.id === Number(params[0]));
      if (!l) return { rows: [] };
      const c = state.customers.find((x) => x.id === l.customer_id);
      return {
        rows: [
          {
            ...l,
            customer_code: c.customer_code,
            customer_name: c.name,
            customer_mobile: c.mobile,
            customer_place: c.place_address
          }
        ]
      };
    }
    if (/FROM loans l LEFT JOIN payments p ON p\.loan_id = l\.id WHERE l\.id = \$1/i.test(sql)) {
      const l = state.loans.find((x) => x.id === Number(params[0]));
      if (!l) return { rows: [] };
      const collected = state.payments
        .filter((p) => p.loan_id === l.id)
        .reduce((s, p) => s + p.amount, 0);
      return { rows: [{ ...l, total_collected: collected }] };
    }
    if (/FROM loans l JOIN customers c ON c\.id = l\.customer_id LEFT JOIN payments p/i.test(sql)) {
      let rows = state.loans.map((l) => {
        const c = state.customers.find((x) => x.id === l.customer_id);
        const lp = state.payments.filter((p) => p.loan_id === l.id);
        const totalCollected = lp.reduce((s, p) => s + p.amount, 0);
        const lastDate = lp.length ? [...lp].sort((a, b) => b.payment_date.localeCompare(a.payment_date))[0].payment_date : null;
        return {
          ...l,
          customer_code: c.customer_code,
          customer_name: c.name,
          customer_mobile: c.mobile,
          customer_place: c.place_address,
          total_collected: totalCollected,
          payment_count: lp.length,
          last_payment_date: lastDate
        };
      });
      if (/l\.customer_id = \$1/i.test(sql)) {
        rows = rows.filter((r) => r.customer_id === Number(params[0]));
      }
      if (/l\.id = \$1/i.test(sql)) {
        rows = rows.filter((r) => r.id === Number(params[0]));
      }
      return { rows };
    }
    if (/UPDATE loans SET amount_given = \$1/i.test(sql)) {
      const l = state.loans.find((x) => x.id === Number(params[7]));
      if (!l) return { rows: [] };
      l.amount_given = Number(params[0]);
      l.total_collectible = Number(params[1]);
      l.collection_amount = Number(params[2]);
      l.collection_frequency = params[3];
      l.money_given_date = params[4];
      l.due_date = params[5];
      l.notes = params[6];
      return { rows: [{ ...l }] };
    }
    if (/DELETE FROM loans WHERE id = \$1/i.test(sql)) {
      const idx = state.loans.findIndex((x) => x.id === Number(params[0]));
      if (idx === -1) return { rows: [] };
      const [removed] = state.loans.splice(idx, 1);
      state.payments = state.payments.filter((p) => p.loan_id !== removed.id);
      return { rows: [{ id: removed.id, loan_code: removed.loan_code }] };
    }
    if (/FROM loans l JOIN customers c ON c\.id = l\.customer_id WHERE l\.money_given_date >= \$1/i.test(sql)) {
      const [s, e] = params;
      return {
        rows: state.loans
          .filter((l) => l.money_given_date >= s && l.money_given_date <= e)
          .map((l) => {
            const c = state.customers.find((x) => x.id === l.customer_id);
            return { ...l, customer_code: c.customer_code, customer_name: c.name, customer_mobile: c.mobile };
          })
      };
    }
    if (/SELECT id, amount_given, total_collectible, money_given_date FROM loans/i.test(sql)) {
      const [s, e] = params;
      return { rows: state.loans.filter((l) => l.money_given_date >= s && l.money_given_date <= e) };
    }
    if (/SELECT money_given_date AS date/i.test(sql)) {
      const [s, e] = params;
      const map = new Map();
      for (const l of state.loans.filter((x) => x.money_given_date >= s && x.money_given_date <= e)) {
        map.set(l.money_given_date, (map.get(l.money_given_date) || 0) + l.amount_given);
      }
      return { rows: Array.from(map.entries()).map(([date, total]) => ({ date, total })) };
    }
    if (/SELECT TO_CHAR\(money_given_date/i.test(sql)) {
      const [s] = params;
      const map = new Map();
      for (const l of state.loans.filter((x) => x.money_given_date >= s)) {
        const mk = l.money_given_date.slice(0, 7);
        map.set(mk, (map.get(mk) || 0) + l.amount_given);
      }
      return { rows: Array.from(map.entries()).map(([month_key, total]) => ({ month_key, total })) };
    }

    if (/SELECT COALESCE\(SUM\(amount\), 0\) AS collected FROM payments WHERE loan_id = \$1/i.test(sql)) {
      const total = state.payments
        .filter((p) => p.loan_id === Number(params[0]))
        .reduce((s, p) => s + p.amount, 0);
      return { rows: [{ collected: total }] };
    }
    if (/collected_up_to_receipt/i.test(sql)) {
      const [loanId, pDate, pId] = params;
      const lp = state.payments.filter((p) => p.loan_id === Number(loanId));
      const all = lp.reduce((s, p) => s + p.amount, 0);
      const upTo = lp
        .filter((p) => p.payment_date < pDate || (p.payment_date === pDate && p.id <= Number(pId)))
        .reduce((s, p) => s + p.amount, 0);
      return { rows: [{ total_collected_all: all, collected_up_to_receipt: upTo }] };
    }
    if (/INSERT INTO payments/i.test(sql)) {
      const id = ++state.seq.payments;
      const row = {
        id,
        receipt_number: params[0],
        loan_id: Number(params[1]),
        customer_id: Number(params[2]),
        amount: Number(params[3]),
        payment_date: params[4],
        payment_time: params[5],
        payment_mode: params[6],
        reference_note: params[7],
        collected_by: params[8],
        created_at: new Date().toISOString()
      };
      state.payments.push(row);
      return { rows: [{ ...row }] };
    }
    if (/UPDATE payments SET receipt_number = \$1 WHERE id = \$2/i.test(sql)) {
      const p = state.payments.find((x) => x.id === Number(params[1]));
      p.receipt_number = params[0];
      return { rows: [{ ...p }] };
    }
    if (/DELETE FROM payments WHERE id = \$1/i.test(sql)) {
      const idx = state.payments.findIndex((x) => x.id === Number(params[0]));
      if (idx === -1) return { rows: [] };
      const [removed] = state.payments.splice(idx, 1);
      return { rows: [{ ...removed }] };
    }
    if (/SELECT \* FROM payments WHERE loan_id = \$1/i.test(sql)) {
      return { rows: state.payments.filter((p) => p.loan_id === Number(params[0])).reverse() };
    }
    if (/SELECT \* FROM payments ORDER BY id ASC/i.test(sql)) {
      return { rows: [...state.payments].sort((a, b) => a.id - b.id) };
    }
    if (/FROM payments p JOIN customers c ON c\.id = p\.customer_id JOIN loans l ON l\.id = p\.loan_id WHERE p\.id = \$1/i.test(sql)) {
      const p = state.payments.find((x) => x.id === Number(params[0]));
      if (!p) return { rows: [] };
      const c = state.customers.find((x) => x.id === p.customer_id);
      const l = state.loans.find((x) => x.id === p.loan_id);
      return {
        rows: [
          {
            ...p,
            customer_code: c.customer_code,
            customer_name: c.name,
            customer_mobile: c.mobile,
            customer_place: c.place_address,
            loan_code: l.loan_code,
            amount_given: l.amount_given,
            total_collectible: l.total_collectible,
            collection_amount: l.collection_amount,
            money_given_date: l.money_given_date,
            due_date: l.due_date
          }
        ]
      };
    }
    if (/FROM payments p JOIN customers c ON c\.id = p\.customer_id JOIN loans l ON l\.id = p\.loan_id/i.test(sql)) {
      let rows = state.payments.map((p) => {
        const c = state.customers.find((x) => x.id === p.customer_id);
        const l = state.loans.find((x) => x.id === p.loan_id);
        return {
          ...p,
          customer_code: c.customer_code,
          customer_name: c.name,
          customer_mobile: c.mobile,
          customer_place: c.place_address,
          loan_code: l.loan_code,
          total_collectible: l.total_collectible
        };
      });
      if (/WHERE p\.payment_date = \$1/i.test(sql)) {
        rows = rows.filter((r) => r.payment_date === params[0]);
      } else if (/WHERE p\.payment_date >= \$1 AND p\.payment_date <= \$2/i.test(sql)) {
        rows = rows.filter((r) => r.payment_date >= params[0] && r.payment_date <= params[1]);
      } else if (/WHERE p\.customer_id = \$1/i.test(sql)) {
        rows = rows.filter((r) => r.customer_id === Number(params[0]));
      }
      return { rows: rows.reverse() };
    }
    if (/FROM payments p JOIN loans l ON l\.id = p\.loan_id WHERE p\.customer_id = \$1/i.test(sql)) {
      return {
        rows: state.payments
          .filter((p) => p.customer_id === Number(params[0]))
          .map((p) => ({
            ...p,
            loan_code: state.loans.find((l) => l.id === p.loan_id)?.loan_code || ''
          }))
          .reverse()
      };
    }
    if (/SELECT COALESCE\(SUM\(amount\), 0\) AS total, COUNT\(\*\)::int AS count FROM payments WHERE payment_date = \$1/i.test(sql)) {
      const m = state.payments.filter((p) => p.payment_date === params[0]);
      return { rows: [{ total: m.reduce((s, p) => s + p.amount, 0), count: m.length }] };
    }
    if (/SELECT COALESCE\(SUM\(amount\), 0\) AS total, COUNT\(\*\)::int AS count FROM payments WHERE payment_date >= \$1/i.test(sql)) {
      const m = state.payments.filter((p) => p.payment_date >= params[0] && p.payment_date <= params[1]);
      return { rows: [{ total: m.reduce((s, p) => s + p.amount, 0), count: m.length }] };
    }
    if (/SELECT payment_date AS date, COALESCE/i.test(sql)) {
      const [s, e] = params;
      const map = new Map();
      for (const p of state.payments.filter((x) => x.payment_date >= s && x.payment_date <= e)) {
        map.set(p.payment_date, (map.get(p.payment_date) || 0) + p.amount);
      }
      return { rows: Array.from(map.entries()).map(([date, total]) => ({ date, total })) };
    }
    if (/SELECT TO_CHAR\(payment_date/i.test(sql)) {
      const [s] = params;
      const map = new Map();
      for (const p of state.payments.filter((x) => x.payment_date >= s)) {
        const mk = p.payment_date.slice(0, 7);
        map.set(mk, (map.get(mk) || 0) + p.amount);
      }
      return { rows: Array.from(map.entries()).map(([month_key, total]) => ({ month_key, total })) };
    }
    if (/SELECT id, amount, payment_date, payment_mode FROM payments/i.test(sql)) {
      const [s, e] = params;
      return { rows: state.payments.filter((p) => p.payment_date >= s && p.payment_date <= e) };
    }

    if (/INSERT INTO expenses/i.test(sql)) {
      const id = ++state.seq.expenses;
      const row = {
        id,
        title: params[0],
        category: params[1],
        amount: Number(params[2]),
        expense_date: params[3],
        payment_mode: params[4],
        notes: params[5],
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      };
      state.expenses.push(row);
      return { rows: [{ ...row }] };
    }
    if (/UPDATE expenses SET title = \$1/i.test(sql)) {
      const e = state.expenses.find((x) => x.id === Number(params[6]));
      if (!e) return { rows: [] };
      e.title = params[0];
      e.category = params[1];
      e.amount = Number(params[2]);
      e.expense_date = params[3];
      e.payment_mode = params[4];
      e.notes = params[5];
      return { rows: [{ ...e }] };
    }
    if (/DELETE FROM expenses WHERE id = \$1/i.test(sql)) {
      const idx = state.expenses.findIndex((x) => x.id === Number(params[0]));
      if (idx === -1) return { rows: [] };
      const [removed] = state.expenses.splice(idx, 1);
      return { rows: [{ id: removed.id }] };
    }
    if (/SELECT COALESCE\(SUM\(amount\), 0\) AS total FROM expenses/i.test(sql)) {
      const [s, e] = params;
      const total = state.expenses
        .filter((x) => x.expense_date >= s && x.expense_date <= e)
        .reduce((sum, x) => sum + x.amount, 0);
      return { rows: [{ total }] };
    }
    if (/SELECT COALESCE\(SUM\(CASE WHEN expense_date = \$1/i.test(sql)) {
      const [td, ms, me, ys, ye] = params;
      return {
        rows: [
          {
            today_total: state.expenses.filter((x) => x.expense_date === td).reduce((s, x) => s + x.amount, 0),
            month_total: state.expenses.filter((x) => x.expense_date >= ms && x.expense_date <= me).reduce((s, x) => s + x.amount, 0),
            year_total: state.expenses.filter((x) => x.expense_date >= ys && x.expense_date <= ye).reduce((s, x) => s + x.amount, 0),
            all_time_total: state.expenses.reduce((s, x) => s + x.amount, 0)
          }
        ]
      };
    }
    if (/SELECT TO_CHAR\(expense_date/i.test(sql)) {
      const [s] = params;
      const map = new Map();
      for (const x of state.expenses.filter((e) => e.expense_date >= s)) {
        const mk = x.expense_date.slice(0, 7);
        map.set(mk, (map.get(mk) || 0) + x.amount);
      }
      return { rows: Array.from(map.entries()).map(([month_key, total]) => ({ month_key, total })) };
    }
    if (/SELECT id, amount, expense_date, category FROM expenses/i.test(sql)) {
      const [s, e] = params;
      return { rows: state.expenses.filter((x) => x.expense_date >= s && x.expense_date <= e) };
    }
    if (/SELECT \* FROM expenses/i.test(sql)) {
      if (/ORDER BY id ASC/i.test(sql)) return { rows: [...state.expenses].sort((a, b) => a.id - b.id) };
      if (params.length >= 2 && /^\d{4}-\d{2}-\d{2}$/.test(String(params[0]))) {
        return { rows: state.expenses.filter((x) => x.expense_date >= params[0] && x.expense_date <= params[1]) };
      }
      return { rows: [...state.expenses].reverse() };
    }

    if (/SELECT alert_key FROM notification_reads/i.test(sql)) {
      return { rows: Array.from(state.notification_reads).map((k) => ({ alert_key: k })) };
    }
    if (/INSERT INTO notification_reads/i.test(sql)) {
      state.notification_reads.add(params[0]);
      return { rows: [] };
    }

    throw new Error(`Unhandled test SQL: ${sql}`);
  }

  return {
    ensureSchema: async () => {},
    query: runQuery,
    withTransaction: async (fn) => fn({ query: runQuery })
  };
}

function invokeHandler(handler, { method = 'GET', url = '/', headers = {}, body = null, query = {} } = {}) {
  return new Promise((resolve) => {
    const req = {
      method,
      url,
      headers,
      body,
      query
    };
    const resHeaders = {};
    const res = {
      statusCode: 200,
      setHeader(k, v) {
        resHeaders[k.toLowerCase()] = v;
      },
      end(raw) {
        resolve({
          status: res.statusCode,
          headers: resHeaders,
          body: raw ? JSON.parse(raw) : null
        });
      }
    };
    Promise.resolve(handler(req, res)).catch((err) => {
      resolve({ status: 500, body: { error: err.message } });
    });
  });
}

test('Full KS Finance API authentication, CRUD, payments, overdue, reports & notifications flow', async () => {
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const jwk = await exportJWK(publicKey);
  jwk.kid = 'test-key-1';
  jwk.alg = 'RS256';
  jwk.use = 'sig';
  setJwksForTests(createLocalJWKSet({ keys: [jwk] }));
  setDbForTests(createInMemoryDb());

  process.env.FIREBASE_PROJECT_ID = 'collect-pro-7b55d';
  process.env.ADMIN_EMAIL = 'admin@ksfinance.in';

  async function mintToken({ email = 'admin@ksfinance.in', emailVerified = true, exp = '1h', aud = 'collect-pro-7b55d' } = {}) {
    return new SignJWT({ email, email_verified: emailVerified, name: 'KS Admin' })
      .setProtectedHeader({ alg: 'RS256', kid: 'test-key-1' })
      .setSubject('uid-admin-1')
      .setIssuer('https://securetoken.google.com/collect-pro-7b55d')
      .setAudience(aud)
      .setIssuedAt()
      .setExpirationTime(exp)
      .sign(privateKey);
  }

  // 1. Public health check works without auth
  const healthRes = await invokeHandler(healthHandler, { url: '/api/health' });
  assert.equal(healthRes.status, 200);
  assert.equal(healthRes.body.timezone, 'Asia/Kolkata');

  // 2. Protected routes reject missing/tampered/wrong-email tokens
  const unauthRes = await invokeHandler(authHandler, { url: '/api/auth' });
  assert.equal(unauthRes.status, 401);

  const otherUserToken = await mintToken({ email: 'intruder@gmail.com' });
  const forbiddenRes = await invokeHandler(authHandler, {
    url: '/api/auth',
    headers: { authorization: `Bearer ${otherUserToken}` }
  });
  assert.equal(forbiddenRes.status, 403);
  assert.equal(forbiddenRes.body.error.code, 'FORBIDDEN_ADMIN');

  const expiredToken = await mintToken({ exp: Math.floor(Date.now() / 1000) - 60 });
  const expiredRes = await invokeHandler(authHandler, {
    url: '/api/auth',
    headers: { authorization: `Bearer ${expiredToken}` }
  });
  assert.equal(expiredRes.status, 401);
  assert.equal(expiredRes.body.error.code, 'TOKEN_EXPIRED');

  // 3. Valid admin token authenticates
  const adminToken = await mintToken();
  const authHeaders = { authorization: `Bearer ${adminToken}` };
  const authOk = await invokeHandler(authHandler, { url: '/api/auth', headers: authHeaders });
  assert.equal(authOk.status, 200);
  assert.equal(authOk.body.authorized, true);
  const todayIST = authOk.body.today_ist;

  // 4. Create overdue customer + due-today customer
  const pastDueDate = addDaysToDateStr(todayIST, -4);
  const pastGivenDate = addDaysToDateStr(todayIST, -20);
  const cust1 = await invokeHandler(customersHandler, {
    method: 'POST',
    url: '/api/customers',
    headers: authHeaders,
    body: {
      name: 'Ramesh Traders',
      mobile: '9876543210',
      place_address: 'Main Bazaar',
      amount_given: 10000,
      collection_amount: 1000,
      collection_frequency: 'Daily',
      money_given_date: pastGivenDate,
      due_date: pastDueDate
    }
  });
  assert.equal(cust1.status, 201);
  assert.equal(cust1.body.customer.customer_status, 'Overdue');
  assert.equal(cust1.body.customer.overdue_days, 4);

  const cust2 = await invokeHandler(customersHandler, {
    method: 'POST',
    url: '/api/customers',
    headers: authHeaders,
    body: {
      name: 'Meena Stores',
      mobile: '9123456789',
      place_address: 'Station Road',
      amount_given: 5000,
      collection_amount: 1000,
      collection_frequency: 'Weekly',
      money_given_date: pastGivenDate,
      due_date: todayIST
    }
  });
  assert.equal(cust2.status, 201);
  assert.equal(cust2.body.customer.customer_status, 'Due Today');

  // 5. Partial payment reduces remaining balance & rejects overpayment
  const loan1Id = cust1.body.loan.id;
  const overpay = await invokeHandler(paymentsHandler, {
    method: 'POST',
    url: '/api/payments',
    headers: authHeaders,
    body: { loan_id: loan1Id, amount: 15000, payment_date: todayIST, payment_mode: 'Cash' }
  });
  assert.equal(overpay.status, 400);
  assert.equal(overpay.body.error.code, 'EXCEEDS_BALANCE');

  const partialPay = await invokeHandler(paymentsHandler, {
    method: 'POST',
    url: '/api/payments',
    headers: authHeaders,
    body: { loan_id: loan1Id, amount: 3000, payment_date: todayIST, payment_mode: 'UPI' }
  });
  assert.equal(partialPay.status, 201);
  assert.equal(partialPay.body.loan.remaining_balance, 7000);
  assert.equal(partialPay.body.loan.status, 'Overdue');
  assert.match(partialPay.body.payment.receipt_number, /^KS-\d{8}-\d{4}$/);

  // 6. Full payment settles loan -> Completed
  const loan2Id = cust2.body.loan.id;
  const fullPay = await invokeHandler(paymentsHandler, {
    method: 'POST',
    url: '/api/payments',
    headers: authHeaders,
    body: { loan_id: loan2Id, amount: 5000, payment_date: todayIST, payment_mode: 'Cash' }
  });
  assert.equal(fullPay.status, 201);
  assert.equal(fullPay.body.loan.remaining_balance, 0);
  assert.equal(fullPay.body.loan.status, 'Completed');

  // 7. Add expense & verify Dashboard KPIs
  const expRes = await invokeHandler(expensesHandler, {
    method: 'POST',
    url: '/api/expenses',
    headers: authHeaders,
    body: {
      title: 'Fuel',
      category: 'Fuel & Travel',
      amount: 450,
      expense_date: todayIST,
      payment_mode: 'Cash'
    }
  });
  assert.equal(expRes.status, 201);

  const dashRes = await invokeHandler(dashboardHandler, { url: '/api/dashboard', headers: authHeaders });
  assert.equal(dashRes.status, 200);
  assert.equal(dashRes.body.kpis.total_customers, 2);
  assert.equal(dashRes.body.kpis.total_money_given, 15000);
  assert.equal(dashRes.body.kpis.todays_collection, 8000);
  assert.equal(dashRes.body.kpis.total_collected, 8000);
  assert.equal(dashRes.body.kpis.outstanding_balance, 7000);
  assert.equal(dashRes.body.kpis.overdue_count, 1);
  assert.equal(dashRes.body.kpis.todays_due_count, 0);

  // 8. Monthly & Yearly Reports
  const [yy, mm] = todayIST.split('-').map(Number);
  const mRep = await invokeHandler(reportsHandler, {
    url: `/api/reports?type=monthly&year=${yy}&month=${mm}`,
    headers: authHeaders,
    query: { type: 'monthly', year: String(yy), month: String(mm) }
  });
  assert.equal(mRep.status, 200);
  assert.equal(mRep.body.summary.total_collected, 8000);
  assert.equal(mRep.body.summary.total_expenses, 450);

  const yRep = await invokeHandler(reportsHandler, {
    url: `/api/reports?type=yearly&year=${yy}`,
    headers: authHeaders,
    query: { type: 'yearly', year: String(yy) }
  });
  assert.equal(yRep.status, 200);
  assert.equal(yRep.body.summary.total_collected, 8000);
  assert.equal(yRep.body.monthly_series.length, 12);

  // 9. Notifications & mark read
  const notifRes = await invokeHandler(notificationsHandler, { url: '/api/notifications', headers: authHeaders });
  assert.equal(notifRes.status, 200);
  assert.equal(notifRes.body.counts.overdue, 1);
  assert.equal(notifRes.body.counts.completed, 1);
  const firstKey = notifRes.body.notifications[0].alert_key;

  await invokeHandler(notificationsHandler, {
    method: 'POST',
    url: '/api/notifications',
    headers: authHeaders,
    body: { action: 'mark_read', alert_key: firstKey }
  });
  const notifAfter = await invokeHandler(notificationsHandler, { url: '/api/notifications', headers: authHeaders });
  assert.equal(notifAfter.body.counts.unread, notifRes.body.counts.unread - 1);

  // 10. Settings update & backup export
  const putSettings = await invokeHandler(settingsHandler, {
    method: 'PUT',
    url: '/api/settings',
    headers: authHeaders,
    body: {
      business_name: 'KS Finance',
      tagline: 'Track • Collect • Grow',
      contact_phone: '9876500000',
      reminder_days_before: 5
    }
  });
  assert.equal(putSettings.status, 200);
  assert.equal(putSettings.body.settings.reminder_days_before, 5);

  const backupRes = await invokeHandler(settingsHandler, {
    url: '/api/settings?export=backup',
    headers: authHeaders,
    query: { export: 'backup' }
  });
  assert.equal(backupRes.status, 200);
  assert.equal(backupRes.body.customers.length, 2);
  assert.equal(backupRes.body.payments.length, 2);
});
