import crypto from 'node:crypto';
import { requireAdmin } from './_lib/auth.js';
import { fetchAllCustomersAggregated, fetchAllLoansWithCustomers } from './_lib/data.js';
import { query, withTransaction } from './_lib/db.js';
import {
  aggregateCustomerMetrics,
  formatCode,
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
  sanitizeMobile,
  sendJson
} from './_lib/http.js';

const ALLOWED_FREQUENCIES = ['Daily', 'Weekly', 'Monthly', 'One-Time', 'Custom'];

export default async function handler(req, res) {
  try {
    await requireAdmin(req);
    assertMethod(req, ['GET', 'POST', 'PATCH', 'PUT', 'DELETE']);

    const id = getIdFromRequest(req);
    const todayIST = getTodayIST();

    if (req.method === 'GET') {
      if (id) {
        const custRes = await query(`SELECT * FROM customers WHERE id = $1`, [id]);
        if (custRes.rows.length === 0) {
          throw new ApiError(404, 'NOT_FOUND', 'Customer not found.');
        }

        const [loans, paymentsRes] = await Promise.all([
          fetchAllLoansWithCustomers({ customerId: id, todayIST }),
          query(
            `SELECT p.*, l.loan_code
             FROM payments p
             JOIN loans l ON l.id = p.loan_id
             WHERE p.customer_id = $1
             ORDER BY p.payment_date DESC, p.created_at DESC, p.id DESC`,
            [id]
          )
        ]);

        const customer = aggregateCustomerMetrics(custRes.rows[0], loans, todayIST);
        return sendJson(res, 200, {
          today_ist: todayIST,
          customer,
          loans,
          payments: paymentsRes.rows.map((p) => ({
            ...p,
            id: Number(p.id),
            loan_id: Number(p.loan_id),
            customer_id: Number(p.customer_id),
            amount: roundMoney(p.amount)
          }))
        });
      }

      const allCustomers = await fetchAllCustomersAggregated(todayIST);
      const search = (getQueryParam(req, 'search') || '').trim().toLowerCase();
      const status = (getQueryParam(req, 'status') || 'All').trim();
      const place = (getQueryParam(req, 'place') || 'All').trim();
      const sort = (getQueryParam(req, 'sort') || 'overdue').trim();

      const placesSet = new Set(
        allCustomers.map((c) => c.place_address).filter(Boolean)
      );

      let filtered = allCustomers;

      if (search) {
        filtered = filtered.filter(
          (c) =>
            c.name.toLowerCase().includes(search) ||
            c.mobile.toLowerCase().includes(search) ||
            c.place_address.toLowerCase().includes(search) ||
            c.customer_code.toLowerCase().includes(search)
        );
      }

      if (status && status !== 'All') {
        if (status === 'Active') {
          filtered = filtered.filter((c) => c.remaining_balance > 0);
        } else {
          filtered = filtered.filter((c) => c.customer_status === status);
        }
      }

      if (place && place !== 'All') {
        filtered = filtered.filter(
          (c) => c.place_address.toLowerCase() === place.toLowerCase()
        );
      }

      const statusPriority = {
        Overdue: 0,
        'Due Today': 1,
        Upcoming: 2,
        Completed: 3,
        'No Loan': 4
      };

      filtered = [...filtered].sort((a, b) => {
        if (sort === 'name') {
          return a.name.localeCompare(b.name);
        }
        if (sort === 'balance') {
          return b.remaining_balance - a.remaining_balance;
        }
        if (sort === 'due_date') {
          return (a.due_date || '9999-12-31').localeCompare(b.due_date || '9999-12-31');
        }
        if (sort === 'newest') {
          return b.id - a.id;
        }
        // Default: overdue priority -> overdue_days DESC -> due_date ASC
        const pa = statusPriority[a.customer_status] ?? 9;
        const pb = statusPriority[b.customer_status] ?? 9;
        if (pa !== pb) return pa - pb;
        if (b.overdue_days !== a.overdue_days) return b.overdue_days - a.overdue_days;
        return (a.due_date || '9999-12-31').localeCompare(b.due_date || '9999-12-31');
      });

      const counts = {
        all: allCustomers.length,
        overdue: allCustomers.filter((c) => c.customer_status === 'Overdue').length,
        due_today: allCustomers.filter((c) => c.customer_status === 'Due Today').length,
        upcoming: allCustomers.filter((c) => c.customer_status === 'Upcoming').length,
        completed: allCustomers.filter((c) => c.customer_status === 'Completed').length
      };

      return sendJson(res, 200, {
        today_ist: todayIST,
        customers: filtered,
        places: Array.from(placesSet).sort((a, b) => a.localeCompare(b)),
        counts
      });
    }

    if (req.method === 'POST') {
      const body = await readJsonBody(req);
      const name = requireNonEmptyString(body.name, 'Customer name', 140);
      const mobile = sanitizeMobile(body.mobile);
      const placeAddress = requireNonEmptyString(body.place_address, 'Place / address', 300);
      const customerNotes = optionalString(body.notes, 1000);

      const amountGiven = parsePositiveAmount(body.amount_given, 'Amount given');
      const totalCollectible =
        body.total_collectible !== undefined &&
        body.total_collectible !== null &&
        body.total_collectible !== ''
          ? parsePositiveAmount(body.total_collectible, 'Total collectible')
          : amountGiven;

      const collectionAmount =
        body.collection_amount !== undefined &&
        body.collection_amount !== null &&
        body.collection_amount !== ''
          ? parsePositiveAmount(body.collection_amount, 'Collection amount')
          : totalCollectible;

      const collectionFrequency = ALLOWED_FREQUENCIES.includes(body.collection_frequency)
        ? body.collection_frequency
        : 'Daily';

      const moneyGivenDate = body.money_given_date ? String(body.money_given_date).trim() : todayIST;
      const dueDate = requireNonEmptyString(body.due_date, 'Due date', 20);
      const loanNotes = optionalString(body.loan_notes, 1000);

      if (!isValidDateStr(moneyGivenDate)) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid money given date format (YYYY-MM-DD).');
      }
      if (!isValidDateStr(dueDate)) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid due date format (YYYY-MM-DD).');
      }
      if (dueDate < moneyGivenDate) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'Due date cannot be earlier than money given date.');
      }

      const created = await withTransaction(async (client) => {
        const tmpCustCode = `TMP-C-${crypto.randomUUID().slice(0, 8)}`;
        const custInsert = await client.query(
          `INSERT INTO customers (customer_code, name, mobile, place_address, notes)
           VALUES ($1, $2, $3, $4, $5)
           RETURNING *`,
          [tmpCustCode, name, mobile, placeAddress, customerNotes]
        );
        const custRow = custInsert.rows[0];
        const customerCode = formatCode('KS-C', custRow.id);
        const custUpdated = await client.query(
          `UPDATE customers SET customer_code = $1 WHERE id = $2 RETURNING *`,
          [customerCode, custRow.id]
        );

        const tmpLoanCode = `TMP-L-${crypto.randomUUID().slice(0, 8)}`;
        const loanInsert = await client.query(
          `INSERT INTO loans (
            loan_code, customer_id, amount_given, total_collectible,
            collection_amount, collection_frequency, money_given_date, due_date, notes
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
          RETURNING *`,
          [
            tmpLoanCode,
            custRow.id,
            amountGiven,
            totalCollectible,
            collectionAmount,
            collectionFrequency,
            moneyGivenDate,
            dueDate,
            loanNotes
          ]
        );
        const loanRow = loanInsert.rows[0];
        const loanCode = formatCode('KS-L', loanRow.id);
        const loanUpdated = await client.query(
          `UPDATE loans SET loan_code = $1 WHERE id = $2 RETURNING *`,
          [loanCode, loanRow.id]
        );

        const loanWithZero = { ...loanUpdated.rows[0], total_collected: 0 };
        return {
          customer: aggregateCustomerMetrics(custUpdated.rows[0], [loanWithZero], todayIST),
          loan: loanUpdated.rows[0]
        };
      });

      return sendJson(res, 201, {
        message: 'Customer and loan added successfully.',
        ...created
      });
    }

    if (req.method === 'PATCH' || req.method === 'PUT') {
      if (!id) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'Customer id is required.');
      }
      const body = await readJsonBody(req);
      const name = requireNonEmptyString(body.name, 'Customer name', 140);
      const mobile = sanitizeMobile(body.mobile);
      const placeAddress = requireNonEmptyString(body.place_address, 'Place / address', 300);
      const notes = optionalString(body.notes, 1000);

      const updatedRes = await query(
        `UPDATE customers
         SET name = $1, mobile = $2, place_address = $3, notes = $4, updated_at = NOW()
         WHERE id = $5
         RETURNING *`,
        [name, mobile, placeAddress, notes, id]
      );
      if (updatedRes.rows.length === 0) {
        throw new ApiError(404, 'NOT_FOUND', 'Customer not found.');
      }

      const loans = await fetchAllLoansWithCustomers({ customerId: id, todayIST });
      return sendJson(res, 200, {
        message: 'Customer details updated.',
        customer: aggregateCustomerMetrics(updatedRes.rows[0], loans, todayIST)
      });
    }

    if (req.method === 'DELETE') {
      if (!id) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'Customer id is required.');
      }
      const delRes = await query(`DELETE FROM customers WHERE id = $1 RETURNING id, name`, [id]);
      if (delRes.rows.length === 0) {
        throw new ApiError(404, 'NOT_FOUND', 'Customer not found.');
      }
      return sendJson(res, 200, {
        message: `Customer ${delRes.rows[0].name} and related records deleted.`,
        deleted_id: Number(delRes.rows[0].id)
      });
    }
  } catch (err) {
    return handleApiError(res, err);
  }
}
