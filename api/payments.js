import crypto from 'node:crypto';
import { requireAdmin } from './_lib/auth.js';
import { getAppSettings } from './_lib/data.js';
import { query, withTransaction } from './_lib/db.js';
import {
  computeLoanMetrics,
  formatReceiptNumber,
  getNowTimeIST,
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
  sendJson
} from './_lib/http.js';

const ALLOWED_MODES = ['Cash', 'UPI', 'Bank Transfer', 'Cheque', 'Other'];

export default async function handler(req, res) {
  try {
    const admin = await requireAdmin(req);
    assertMethod(req, ['GET', 'POST', 'DELETE']);

    const id = getIdFromRequest(req);
    const todayIST = getTodayIST();

    if (req.method === 'GET') {
      if (id) {
        const payRes = await query(
          `SELECT p.*, c.customer_code, c.name AS customer_name, c.mobile AS customer_mobile,
                  c.place_address AS customer_place,
                  l.loan_code, l.amount_given, l.total_collectible, l.collection_amount,
                  l.money_given_date, l.due_date
           FROM payments p
           JOIN customers c ON c.id = p.customer_id
           JOIN loans l ON l.id = p.loan_id
           WHERE p.id = $1`,
          [id]
        );
        if (payRes.rows.length === 0) {
          throw new ApiError(404, 'NOT_FOUND', 'Payment receipt not found.');
        }

        const p = payRes.rows[0];
        const [totalsRes, settings] = await Promise.all([
          query(
            `SELECT
               COALESCE(SUM(amount), 0) AS total_collected_all,
               COALESCE(SUM(CASE WHEN payment_date < $2 OR (payment_date = $2 AND id <= $3) THEN amount ELSE 0 END), 0) AS collected_up_to_receipt
             FROM payments WHERE loan_id = $1`,
            [p.loan_id, p.payment_date, p.id]
          ),
          getAppSettings()
        ]);

        const totalCollectible = roundMoney(p.total_collectible);
        const totalCollected = roundMoney(totalsRes.rows[0]?.total_collected_all || 0);
        const collectedUpToReceipt = roundMoney(totalsRes.rows[0]?.collected_up_to_receipt || 0);
        const balanceAfterPayment = roundMoney(Math.max(0, totalCollectible - collectedUpToReceipt));
        const currentBalance = roundMoney(Math.max(0, totalCollectible - totalCollected));

        return sendJson(res, 200, {
          payment: {
            ...p,
            id: Number(p.id),
            loan_id: Number(p.loan_id),
            customer_id: Number(p.customer_id),
            amount: roundMoney(p.amount),
            amount_given: roundMoney(p.amount_given),
            total_collectible: totalCollectible,
            total_collected: totalCollected,
            balance_after_payment: balanceAfterPayment,
            current_remaining_balance: currentBalance
          },
          settings
        });
      }

      const search = (getQueryParam(req, 'search') || '').trim().toLowerCase();
      const date = (getQueryParam(req, 'date') || '').trim();
      const from = (getQueryParam(req, 'from') || '').trim();
      const to = (getQueryParam(req, 'to') || '').trim();
      const mode = (getQueryParam(req, 'mode') || 'All').trim();
      const customerIdParam = getQueryParam(req, 'customer_id');
      const loanIdParam = getQueryParam(req, 'loan_id');

      const params = [];
      const where = [];

      if (date && isValidDateStr(date)) {
        params.push(date);
        where.push(`p.payment_date = $${params.length}`);
      } else {
        if (from && isValidDateStr(from)) {
          params.push(from);
          where.push(`p.payment_date >= $${params.length}`);
        }
        if (to && isValidDateStr(to)) {
          params.push(to);
          where.push(`p.payment_date <= $${params.length}`);
        }
      }

      if (mode && mode !== 'All') {
        params.push(mode);
        where.push(`p.payment_mode = $${params.length}`);
      }

      if (customerIdParam) {
        params.push(parsePositiveInt(customerIdParam, 'customer_id'));
        where.push(`p.customer_id = $${params.length}`);
      }

      if (loanIdParam) {
        params.push(parsePositiveInt(loanIdParam, 'loan_id'));
        where.push(`p.loan_id = $${params.length}`);
      }

      const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
      const rowsRes = await query(
        `SELECT p.*, c.customer_code, c.name AS customer_name, c.mobile AS customer_mobile,
                c.place_address AS customer_place, l.loan_code, l.total_collectible
         FROM payments p
         JOIN customers c ON c.id = p.customer_id
         JOIN loans l ON l.id = p.loan_id
         ${whereSql}
         ORDER BY p.payment_date DESC, p.created_at DESC, p.id DESC`,
        params
      );

      let payments = rowsRes.rows.map((p) => ({
        ...p,
        id: Number(p.id),
        loan_id: Number(p.loan_id),
        customer_id: Number(p.customer_id),
        amount: roundMoney(p.amount),
        total_collectible: roundMoney(p.total_collectible)
      }));

      if (search) {
        payments = payments.filter(
          (p) =>
            p.receipt_number.toLowerCase().includes(search) ||
            p.customer_name.toLowerCase().includes(search) ||
            p.customer_mobile.toLowerCase().includes(search) ||
            p.loan_code.toLowerCase().includes(search) ||
            p.customer_place.toLowerCase().includes(search) ||
            (p.reference_note || '').toLowerCase().includes(search)
        );
      }

      const summary = {
        total_count: payments.length,
        total_amount: roundMoney(payments.reduce((s, p) => s + p.amount, 0)),
        by_mode: ALLOWED_MODES.map((m) => ({
          mode: m,
          count: payments.filter((p) => p.payment_mode === m).length,
          total: roundMoney(
            payments.filter((p) => p.payment_mode === m).reduce((s, p) => s + p.amount, 0)
          )
        })).filter((m) => m.count > 0)
      };

      return sendJson(res, 200, {
        today_ist: todayIST,
        payments,
        summary
      });
    }

    if (req.method === 'POST') {
      const body = await readJsonBody(req);
      const loanId = parsePositiveInt(body.loan_id, 'loan_id');
      const amount = parsePositiveAmount(body.amount, 'Payment amount');
      const paymentDate = body.payment_date ? String(body.payment_date).trim() : todayIST;
      const paymentTime = body.payment_time ? String(body.payment_time).trim() : getNowTimeIST();
      const paymentMode = ALLOWED_MODES.includes(body.payment_mode) ? body.payment_mode : 'Cash';
      const referenceNote = optionalString(body.reference_note, 500);

      if (!isValidDateStr(paymentDate)) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid payment date format (YYYY-MM-DD).');
      }

      const result = await withTransaction(async (client) => {
        const loanRes = await client.query(
          `SELECT l.*, c.customer_code, c.name AS customer_name, c.mobile AS customer_mobile,
                  c.place_address AS customer_place
           FROM loans l
           JOIN customers c ON c.id = l.customer_id
           WHERE l.id = $1
           FOR UPDATE OF l`,
          [loanId]
        );
        if (loanRes.rows.length === 0) {
          throw new ApiError(404, 'NOT_FOUND', 'Loan record not found.');
        }

        const loanRow = loanRes.rows[0];
        const sumRes = await client.query(
          `SELECT COALESCE(SUM(amount), 0) AS collected FROM payments WHERE loan_id = $1`,
          [loanId]
        );
        const alreadyCollected = roundMoney(sumRes.rows[0]?.collected || 0);
        const totalCollectible = roundMoney(loanRow.total_collectible);
        const currentRemaining = roundMoney(Math.max(0, totalCollectible - alreadyCollected));

        if (currentRemaining <= 0) {
          throw new ApiError(
            400,
            'LOAN_ALREADY_COMPLETED',
            `Loan ${loanRow.loan_code} is already fully paid (₹0 remaining).`
          );
        }

        if (amount > currentRemaining + 0.001) {
          throw new ApiError(
            400,
            'EXCEEDS_BALANCE',
            `Payment amount (₹${amount}) exceeds remaining balance (₹${currentRemaining}).`
          );
        }

        const tmpReceipt = `TMP-R-${crypto.randomUUID().slice(0, 10)}`;
        const insertRes = await client.query(
          `INSERT INTO payments (
            receipt_number, loan_id, customer_id, amount,
            payment_date, payment_time, payment_mode, reference_note, collected_by
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
          RETURNING *`,
          [
            tmpReceipt,
            loanId,
            loanRow.customer_id,
            amount,
            paymentDate,
            paymentTime,
            paymentMode,
            referenceNote,
            admin.email || 'Admin'
          ]
        );

        const paymentRow = insertRes.rows[0];
        const receiptNumber = formatReceiptNumber(paymentDate, paymentRow.id);
        const updatedPaymentRes = await client.query(
          `UPDATE payments SET receipt_number = $1 WHERE id = $2 RETURNING *`,
          [receiptNumber, paymentRow.id]
        );

        const newTotalCollected = roundMoney(alreadyCollected + amount);
        const updatedLoan = computeLoanMetrics(
          { ...loanRow, total_collected: newTotalCollected },
          todayIST
        );
        const settings = await getAppSettings(client);

        return {
          payment: {
            ...updatedPaymentRes.rows[0],
            id: Number(updatedPaymentRes.rows[0].id),
            loan_id: Number(updatedPaymentRes.rows[0].loan_id),
            customer_id: Number(updatedPaymentRes.rows[0].customer_id),
            amount: roundMoney(updatedPaymentRes.rows[0].amount),
            customer_code: loanRow.customer_code,
            customer_name: loanRow.customer_name,
            customer_mobile: loanRow.customer_mobile,
            customer_place: loanRow.customer_place,
            loan_code: loanRow.loan_code,
            amount_given: roundMoney(loanRow.amount_given),
            total_collectible: totalCollectible,
            total_collected: newTotalCollected,
            balance_after_payment: updatedLoan.remaining_balance,
            current_remaining_balance: updatedLoan.remaining_balance
          },
          loan: updatedLoan,
          settings
        };
      });

      return sendJson(res, 201, {
        message: `Payment of ₹${amount} recorded (Receipt ${result.payment.receipt_number}).`,
        ...result
      });
    }

    if (req.method === 'DELETE') {
      if (!id) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'Payment id is required.');
      }

      const deleted = await withTransaction(async (client) => {
        const payRes = await client.query(`DELETE FROM payments WHERE id = $1 RETURNING *`, [id]);
        if (payRes.rows.length === 0) {
          throw new ApiError(404, 'NOT_FOUND', 'Payment transaction not found.');
        }
        const payment = payRes.rows[0];
        const loanRes = await client.query(
          `SELECT l.*, COALESCE(SUM(p.amount), 0) AS total_collected
           FROM loans l
           LEFT JOIN payments p ON p.loan_id = l.id
           WHERE l.id = $1
           GROUP BY l.id`,
          [payment.loan_id]
        );
        const updatedLoan = loanRes.rows.length
          ? computeLoanMetrics(loanRes.rows[0], todayIST)
          : null;
        return { payment, updatedLoan };
      });

      return sendJson(res, 200, {
        message: `Payment ${deleted.payment.receipt_number} removed and balance recalculated.`,
        deleted_id: Number(deleted.payment.id),
        loan: deleted.updatedLoan
      });
    }
  } catch (err) {
    return handleApiError(res, err);
  }
}
