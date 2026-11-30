export const IST_TIMEZONE = 'Asia/Kolkata';

const istDateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: IST_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
});

const istTimeFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: IST_TIMEZONE,
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false
});

export function getTodayIST(date = new Date()) {
  return istDateFormatter.format(date);
}

export function getNowTimeIST(date = new Date()) {
  const formatted = istTimeFormatter.format(date);
  return formatted.startsWith('24:') ? `00:${formatted.slice(3)}` : formatted;
}

export function getCurrentISTYearMonth(date = new Date()) {
  const today = getTodayIST(date);
  return {
    year: Number(today.slice(0, 4)),
    month: Number(today.slice(5, 7)),
    today
  };
}

export function roundMoney(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.round((num + Number.EPSILON) * 100) / 100;
}

export function normalizeDateStr(val) {
  if (!val) return null;
  if (typeof val === 'string') {
    const match = val.match(/^(\d{4}-\d{2}-\d{2})/);
    return match ? match[1] : null;
  }
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return getTodayIST(val);
  }
  return null;
}

export function isValidDateStr(str) {
  if (typeof str !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    return false;
  }
  const [y, m, d] = str.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function parseDateParts(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

export function daysBetweenDateStrings(fromDateStr, toDateStr) {
  const start = parseDateParts(fromDateStr);
  const end = parseDateParts(toDateStr);
  return Math.round((end - start) / 86400000);
}

export function addDaysToDateStr(dateStr, days) {
  const utcMs = parseDateParts(dateStr) + days * 86400000;
  const dt = new Date(utcMs);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getMonthDateRange(year, month) {
  const y = Number(year);
  const m = Number(month);
  const startDate = `${y}-${String(m).padStart(2, '0')}-01`;
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const endDate = `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
  return { startDate, endDate, daysInMonth: lastDay };
}

/**
 * Computes deterministic loan status and overdue days strictly in Asia/Kolkata calendar dates.
 * Rules:
 * - Balance is zero -> Completed
 * - Future due date -> Upcoming
 * - Due date today -> Due Today
 * - Due date passed and balance remaining -> Overdue
 */
export function computeLoanMetrics(loan, todayIST = getTodayIST()) {
  const amountGiven = roundMoney(loan.amount_given);
  const totalCollectible = roundMoney(loan.total_collectible ?? loan.amount_given);
  const collectionAmount = roundMoney(loan.collection_amount);
  const totalCollected = roundMoney(loan.total_collected ?? 0);
  const remainingBalance = roundMoney(Math.max(0, totalCollectible - totalCollected));
  const moneyGivenDate = normalizeDateStr(loan.money_given_date);
  const dueDate = normalizeDateStr(loan.due_date);

  let status = 'Upcoming';
  let overdueDays = 0;
  let daysUntilDue = 0;

  if (remainingBalance <= 0) {
    status = 'Completed';
    overdueDays = 0;
    daysUntilDue = 0;
  } else if (dueDate) {
    const diff = daysBetweenDateStrings(todayIST, dueDate);
    daysUntilDue = diff;
    if (diff > 0) {
      status = 'Upcoming';
      overdueDays = 0;
    } else if (diff === 0) {
      status = 'Due Today';
      overdueDays = 0;
    } else {
      status = 'Overdue';
      overdueDays = Math.abs(diff);
    }
  }

  const progressPercent =
    totalCollectible > 0
      ? Math.min(100, Math.round((totalCollected / totalCollectible) * 1000) / 10)
      : 100;

  return {
    ...loan,
    id: Number(loan.id),
    customer_id: Number(loan.customer_id),
    amount_given: amountGiven,
    total_collectible: totalCollectible,
    collection_amount: collectionAmount,
    total_collected: totalCollected,
    remaining_balance: remainingBalance,
    money_given_date: moneyGivenDate,
    due_date: dueDate,
    status,
    overdue_days: overdueDays,
    days_until_due: daysUntilDue,
    progress_percent: progressPercent
  };
}

/**
 * Aggregates a customer's loans into Customer Management summary fields.
 */
export function aggregateCustomerMetrics(customer, loans = [], todayIST = getTodayIST()) {
  const computedLoans = loans.map((l) => computeLoanMetrics(l, todayIST));
  const activeLoans = computedLoans.filter((l) => l.remaining_balance > 0);
  const overdueLoans = activeLoans.filter((l) => l.status === 'Overdue');
  const dueTodayLoans = activeLoans.filter((l) => l.status === 'Due Today');
  const upcomingLoans = activeLoans.filter((l) => l.status === 'Upcoming');

  const amountGiven = roundMoney(computedLoans.reduce((sum, l) => sum + l.amount_given, 0));
  const totalCollectible = roundMoney(computedLoans.reduce((sum, l) => sum + l.total_collectible, 0));
  const totalCollected = roundMoney(computedLoans.reduce((sum, l) => sum + l.total_collected, 0));
  const remainingBalance = roundMoney(computedLoans.reduce((sum, l) => sum + l.remaining_balance, 0));

  let customerStatus = 'Completed';
  let overdueDays = 0;

  if (computedLoans.length === 0) {
    customerStatus = 'No Loan';
  } else if (overdueLoans.length > 0) {
    customerStatus = 'Overdue';
    overdueDays = Math.max(...overdueLoans.map((l) => l.overdue_days));
  } else if (dueTodayLoans.length > 0) {
    customerStatus = 'Due Today';
  } else if (upcomingLoans.length > 0) {
    customerStatus = 'Upcoming';
  } else {
    customerStatus = 'Completed';
  }

  // Pick the most urgent active loan for summary display (or latest loan if all completed)
  const sortedActive = [...activeLoans].sort((a, b) =>
    (a.due_date || '').localeCompare(b.due_date || '')
  );
  const sortedLatest = [...computedLoans].sort((a, b) =>
    (b.money_given_date || '').localeCompare(a.money_given_date || '') || b.id - a.id
  );
  const primaryLoan = sortedActive[0] || sortedLatest[0] || null;

  const collectionAmount = activeLoans.length > 0
    ? roundMoney(activeLoans.reduce((sum, l) => sum + l.collection_amount, 0))
    : primaryLoan
      ? primaryLoan.collection_amount
      : 0;

  return {
    ...customer,
    id: Number(customer.id),
    amount_given: amountGiven,
    total_collectible: totalCollectible,
    collection_amount: collectionAmount,
    total_collected: totalCollected,
    remaining_balance: remainingBalance,
    money_given_date: primaryLoan ? primaryLoan.money_given_date : null,
    due_date: primaryLoan ? primaryLoan.due_date : null,
    customer_status: customerStatus,
    overdue_days: overdueDays,
    loan_count: computedLoans.length,
    active_loan_count: activeLoans.length,
    overdue_loan_count: overdueLoans.length,
    primary_loan_id: primaryLoan ? primaryLoan.id : null
  };
}

export function formatCode(prefix, idNumber, width = 4) {
  return `${prefix}${String(idNumber).padStart(width, '0')}`;
}

export function formatReceiptNumber(paymentDateStr, sequenceNumber) {
  const compact = (paymentDateStr || getTodayIST()).replace(/-/g, '');
  return `KS-${compact}-${String(sequenceNumber).padStart(4, '0')}`;
}
