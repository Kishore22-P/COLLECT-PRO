import crypto from 'node:crypto';
import { requireAdmin } from './_lib/auth.js';
import { fetchAllLoansWithCustomers } from './_lib/data.js';
import { query, withTransaction } from './_lib/db.js';
import {
  computeLoanMetrics,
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
  parsePositiveInt,
  readJsonBody,
  requireNonEmptyString,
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
        const loans = await fetchAllLoansWithCustomers({ loanId: id, todayIST });
        if (loans.length === 0) {
          throw new ApiError(404, 'NOT_FOUND', 'Loan record not found.');
        }
        const paymentsRes = await query(
          `SELECT * FROM payments WHERE loan_id = $1 ORDER BY payment_date DESC, created_at DESC, id DESC`,
          [id]
        );
        return sendJson(res, 200, {
          today_ist: todayIST,
          loan: loans[0],
          payments: paymentsRes.rows.map((p) => ({
            ...p,
            id: Number(p.id),
            loan_id: Number(p.loan_id),
            customer_id: Number(p.customer_id),
            amount: roundMoney(p.amount)
          }))
        });
      }

      const customerIdParam = getQueryParam(req, 'customer_id');
      const customerId = customerIdParam ? parsePositiveInt(customerIdParam, 'customer_id') : null;
      const search = (getQueryParam(req, 'search') || '').trim().toLowerCase();
      const status = (getQueryParam(req, 'status') || 'All').trim();
      const from = (getQueryParam(req, 'from') || '').trim();
      const to = (getQueryParam(req, 'to') || '').trim();

      let loans = await fetchAllLoansWithCustomers({ customerId, todayIST });

      if (search) {
        loans = loans.filter(
          (l) =>
            l.loan_code.toLowerCase().includes(search) ||
            l.customer_name.toLowerCase().includes(search) ||
            l.customer_mobile.toLowerCase().includes(search) ||
            l.customer_place.toLowerCase().includes(search) ||
            l.customer_code.toLowerCase().includes(search)
        );
      }

      if (status && status !== 'All') {
        if (status === 'Active') {
          loans = loans.filter((l) => l.remaining_balance > 0);
        } else {
          loans = loans.filter((l) => l.status === status);
        }
      }

      if (from && isValidDateStr(from)) {
        loans = loans.filter((l) => l.money_given_date >= from);
      }
      if (to && isValidDateStr(to)) {
        loans = loans.filter((l) => l.money_given_date <= to);
      }

      const summary = {
        total_loans: loans.length,
        total_amount_given: roundMoney(loans.reduce((s, l) => s + l.amount_given, 0)),
        total_collectible: roundMoney(loans.reduce((s, l) => s + l.total_collectible, 0)),
        total_collected: roundMoney(loans.reduce((s, l) => s + l.total_collected, 0)),
        total_outstanding: roundMoney(loans.reduce((s, l) => s + l.remaining_balance, 0)),
        overdue_count: loans.filter((l) => l.status === 'Overdue').length,
        due_today_count: loans.filter((l) => l.status === 'Due Today').length,
        completed_count: loans.filter((l) => l.status === 'Completed').length
      };

      return sendJson(res, 200, {
        today_ist: todayIST,
        loans,
        summary
      });
    }

    if (req.method === 'POST') {
      const body = await readJsonBody(req);
      const customerId = parsePositiveInt(body.customer_id, 'customer_id');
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
      const notes = optionalString(body.notes, 1000);

      if (!isValidDateStr(moneyGivenDate)) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid money given date format.');
      }
      if (!isValidDateStr(dueDate)) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid due date format.');
      }
      if (dueDate < moneyGivenDate) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'Due date cannot be earlier than money given date.');
      }

      const createdLoan = await withTransaction(async (client) => {
        const custRes = await client.query(`SELECT id, name FROM customers WHERE id = $1`, [customerId]);
        if (custRes.rows.length === 0) {
          throw new ApiError(404, 'NOT_FOUND', 'Selected customer does not exist.');
        }

        const tmpCode = `TMP-L-${crypto.randomUUID().slice(0, 8)}`;
        const insertRes = await client.query(
          `INSERT INTO loans (
            loan_code, customer_id, amount_given, total_collectible,
            collection_amount, collection_frequency, money_given_date, due_date, notes
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
          RETURNING *`,
          [
            tmpCode,
            customerId,
            amountGiven,
            totalCollectible,
            collectionAmount,
            collectionFrequency,
            moneyGivenDate,
            dueDate,
            notes
          ]
        );
        const row = insertRes.rows[0];
        const loanCode = formatCode('KS-L', row.id);
        const updatedRes = await client.query(
          `UPDATE loans SET loan_code = $1 WHERE id = $2 RETURNING *`,
          [loanCode, row.id]
        );
        return computeLoanMetrics({ ...updatedRes.rows[0], total_collected: 0 }, todayIST);
      });

      return sendJson(res, 201, {
        message: 'New loan record created.',
        loan: createdLoan
      });
    }

    if (req.method === 'PATCH' || req.method === 'PUT') {
      if (!id) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'Loan id is required.');
      }
      const body = await readJsonBody(req);

      const updatedLoan = await withTransaction(async (client) => {
        const existingRes = await client.query(`SELECT * FROM loans WHERE id = $1 FOR UPDATE`, [id]);
        if (existingRes.rows.length === 0) {
          throw new ApiError(404, 'NOT_FOUND', 'Loan record not found.');
        }
        const existing = existingRes.rows[0];

        const paidRes = await client.query(
          `SELECT COALESCE(SUM(amount), 0) AS collected FROM payments WHERE loan_id = $1`,
          [id]
        );
        const alreadyCollected = roundMoney(paidRes.rows[0]?.collected || 0);

        const amountGiven =
          body.amount_given !== undefined
            ? parsePositiveAmount(body.amount_given, 'Amount given')
            : Number(existing.amount_given);

        const totalCollectible =
          body.total_collectible !== undefined
            ? parsePositiveAmount(body.total_collectible, 'Total collectible')
            : body.amount_given !== undefined && Number(existing.total_collectible) === Number(existing.amount_given)
              ? amountGiven
              : Number(existing.total_collectible);

        if (totalCollectible + 0.001 < alreadyCollected) {
          throw new ApiError(
            400,
            'VALIDATION_ERROR',
            `Total collectible (₹${totalCollectible}) cannot be less than already collected amount (₹${alreadyCollected}).`
          );
        }

        const collectionAmount =
          body.collection_amount !== undefined
            ? parsePositiveAmount(body.collection_amount, 'Collection amount')
            : Number(existing.collection_amount);

        const collectionFrequency = body.collection_frequency
          ? ALLOWED_FREQUENCIES.includes(body.collection_frequency)
            ? body.collection_frequency
            : existing.collection_frequency
          : existing.collection_frequency;

        const moneyGivenDate = body.money_given_date
          ? String(body.money_given_date).trim()
          : existing.money_given_date;
        const dueDate = body.due_date ? String(body.due_date).trim() : existing.due_date;

        if (!isValidDateStr(moneyGivenDate) || !isValidDateStr(dueDate)) {
          throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid date format (YYYY-MM-DD).');
        }
        if (dueDate < moneyGivenDate) {
          throw new ApiError(400, 'VALIDATION_ERROR', 'Due date cannot be earlier than money given date.');
        }

        const notes =
          body.notes !== undefined ? optionalString(body.notes, 1000) : existing.notes;

        const resRow = await client.query(
          `UPDATE loans
           SET amount_given = $1,
               total_collectible = $2,
               collection_amount = $3,
               collection_frequency = $4,
               money_given_date = $5,
               due_date = $6,
               notes = $7,
               updated_at = NOW()
           WHERE id = $8
           RETURNING *`,
          [
            amountGiven,
            totalCollectible,
            collectionAmount,
            collectionFrequency,
            moneyGivenDate,
            dueDate,
            notes,
            id
          ]
        );

        return computeLoanMetrics(
          { ...resRow.rows[0], total_collected: alreadyCollected },
          todayIST
        );
      });

      return sendJson(res, 200, {
        message: 'Loan updated successfully.',
        loan: updatedLoan
      });
    }

    if (req.method === 'DELETE') {
      if (!id) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'Loan id is required.');
      }
      const delRes = await query(`DELETE FROM loans WHERE id = $1 RETURNING id, loan_code`, [id]);
      if (delRes.rows.length === 0) {
        throw new ApiError(404, 'NOT_FOUND', 'Loan record not found.');
      }
      return sendJson(res, 200, {
        message: `Loan ${delRes.rows[0].loan_code} deleted.`,
        deleted_id: Number(delRes.rows[0].id)
      });
    }
  } catch (err) {
    return handleApiError(res, err);
  }
}
