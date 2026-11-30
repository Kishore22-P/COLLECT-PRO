import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregateCustomerMetrics,
  computeLoanMetrics,
  daysBetweenDateStrings,
  formatCode,
  formatReceiptNumber,
  getTodayIST,
  isValidDateStr,
  roundMoney
} from '../api/_lib/finance.js';

test('getTodayIST converts UTC timestamps accurately to Asia/Kolkata calendar date', () => {
  // 2026-11-30 18:29:59 UTC is 2026-11-30 23:59:59 IST
  const justBeforeMidnightIST = new Date('2026-11-30T18:29:59Z');
  assert.equal(getTodayIST(justBeforeMidnightIST), '2026-11-30');

  // 2026-11-30 18:30:01 UTC is 2026-12-01 00:00:01 IST
  const justAfterMidnightIST = new Date('2026-11-30T18:30:01Z');
  assert.equal(getTodayIST(justAfterMidnightIST), '2026-12-01');
});

test('computeLoanMetrics enforces all 4 KS Finance overdue rules in IST', () => {
  const todayIST = '2026-11-30';

  // 1. Future due date -> Upcoming
  const upcoming = computeLoanMetrics(
    {
      id: 1,
      customer_id: 10,
      amount_given: 10000,
      total_collectible: 10000,
      collection_amount: 500,
      money_given_date: '2026-11-20',
      due_date: '2026-12-05',
      total_collected: 2000
    },
    todayIST
  );
  assert.equal(upcoming.status, 'Upcoming');
  assert.equal(upcoming.overdue_days, 0);
  assert.equal(upcoming.remaining_balance, 8000);
  assert.equal(upcoming.days_until_due, 5);

  // 2. Due date today -> Due Today
  const dueToday = computeLoanMetrics(
    {
      id: 2,
      customer_id: 10,
      amount_given: 5000,
      total_collectible: 5000,
      collection_amount: 500,
      money_given_date: '2026-11-01',
      due_date: '2026-11-30',
      total_collected: 1500
    },
    todayIST
  );
  assert.equal(dueToday.status, 'Due Today');
  assert.equal(dueToday.overdue_days, 0);
  assert.equal(dueToday.remaining_balance, 3500);

  // 3. Due date passed and balance remaining -> Overdue with exact overdue days
  const overdue = computeLoanMetrics(
    {
      id: 3,
      customer_id: 10,
      amount_given: 12000,
      total_collectible: 12000,
      collection_amount: 1000,
      money_given_date: '2026-10-01',
      due_date: '2026-11-23',
      total_collected: 4000
    },
    todayIST
  );
  assert.equal(overdue.status, 'Overdue');
  assert.equal(overdue.overdue_days, 7);
  assert.equal(overdue.remaining_balance, 8000);

  // 4. Balance is zero (even if due date is in the past) -> Completed
  const completed = computeLoanMetrics(
    {
      id: 4,
      customer_id: 10,
      amount_given: 8000,
      total_collectible: 8000,
      collection_amount: 1000,
      money_given_date: '2026-10-01',
      due_date: '2026-11-10',
      total_collected: 8000
    },
    todayIST
  );
  assert.equal(completed.status, 'Completed');
  assert.equal(completed.overdue_days, 0);
  assert.equal(completed.remaining_balance, 0);
  assert.equal(completed.progress_percent, 100);
});

test('aggregateCustomerMetrics prioritizes overdue status and sums balances across multiple loans', () => {
  const todayIST = '2026-11-30';
  const customer = { id: 7, customer_code: 'KS-C0007', name: 'Suresh', mobile: '9876543210', place_address: 'Market' };
  const loans = [
    {
      id: 11,
      customer_id: 7,
      amount_given: 5000,
      total_collectible: 5000,
      collection_amount: 500,
      money_given_date: '2026-10-10',
      due_date: '2026-11-20',
      total_collected: 5000 // Completed
    },
    {
      id: 12,
      customer_id: 7,
      amount_given: 10000,
      total_collectible: 10000,
      collection_amount: 500,
      money_given_date: '2026-11-01',
      due_date: '2026-11-25',
      total_collected: 3000 // Overdue by 5 days
    },
    {
      id: 13,
      customer_id: 7,
      amount_given: 4000,
      total_collectible: 4000,
      collection_amount: 400,
      money_given_date: '2026-11-28',
      due_date: '2026-12-10',
      total_collected: 0 // Upcoming
    }
  ];

  const agg = aggregateCustomerMetrics(customer, loans, todayIST);
  assert.equal(agg.customer_status, 'Overdue');
  assert.equal(agg.overdue_days, 5);
  assert.equal(agg.amount_given, 19000);
  assert.equal(agg.total_collected, 8000);
  assert.equal(agg.remaining_balance, 11000);
  assert.equal(agg.collection_amount, 900);
  assert.equal(agg.due_date, '2026-11-25');
  assert.equal(agg.loan_count, 3);
  assert.equal(agg.active_loan_count, 2);
});

test('date validation, money rounding, and code/receipt formatters', () => {
  assert.equal(isValidDateStr('2026-11-30'), true);
  assert.equal(isValidDateStr('2026-02-30'), false);
  assert.equal(isValidDateStr('30-11-2026'), false);
  assert.equal(daysBetweenDateStrings('2026-11-20', '2026-11-30'), 10);
  assert.equal(roundMoney(100.1 + 200.2), 300.3);
  assert.equal(formatCode('KS-C', 12), 'KS-C0012');
  assert.equal(formatReceiptNumber('2026-11-30', 42), 'KS-20261130-0042');
});
