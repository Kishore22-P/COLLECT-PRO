# KS Finance — Track • Collect • Grow

A complete, responsive, mobile-first finance & daily collection management web application built with **HTML, CSS, Vanilla JavaScript**, **Firebase Authentication (Google Sign-In)**, **Chart.js**, **Lucide Icons**, **Vercel Serverless Functions**, and **Neon PostgreSQL**.

## Features & Modules

1. **Login** — Single authorized admin portal via Firebase Google Sign-In with persistent authentication (`browserLocalPersistence`) and backend RS256 Firebase ID token verification.
2. **Dashboard** — Total customers, total money given, today's collection (IST), this month's collection, total collected, outstanding balance, today's due payments, overdue alerts with red badges, recent transactions, and interactive Chart.js daily & 12-month charts.
3. **Customer Management** — Search, status tabs, area/place filtering, sorting, CSV export, and full Customer Profile view (loans, payment ledger, tap-to-call, WhatsApp reminder, edit/delete).
4. **Add Customer** — Register a new customer + initial loan or add a new loan to an existing repeat customer with live preview.
5. **Money Given Records** — Complete disbursement ledger with date/status/search filters, edit/delete loan, and CSV export.
6. **Daily Collection** — Mobile-friendly daily register with IST date selector, 1-tap installment collect, custom/partial payment entry, and instant receipt printing.
7. **Payment History** — Full transaction ledger with date/mode/search filters, printable receipts, WhatsApp receipt sharing, payment reversal, and CSV export.
8. **Due & Overdue Customers** — Automated `Asia/Kolkata` status classification (`Upcoming`, `Due Today`, `Overdue`, `Completed`) with exact overdue day counts, red badges, call/WhatsApp actions, and due-date rescheduling.
9. **Monthly Reports** — Monthly cash flow summary, daily activity chart, payment mode doughnut chart, printable view, and CSV export.
10. **Yearly Reports** — 12-month performance comparison chart, expense breakdown, collection efficiency, printable view, and CSV export.
11. **Expenses** — Track operating expenses by category and month with breakdown chart and CSV export.
12. **Notifications** — Priority alerts for overdue accounts, today's dues, upcoming reminders, and completed loans with read tracking.
13. **Settings** — Customize business details, receipt footer, reminder window, WhatsApp template, full JSON backup export, and PWA installation.

## Automatic Overdue Rules (`Asia/Kolkata`)

- Remaining balance `<= 0` → **Completed**
- Future due date (`due_date > today_ist`) → **Upcoming**
- Due date is today (`due_date === today_ist`) → **Due Today**
- Due date passed (`due_date < today_ist`) with remaining balance `> 0` → **Overdue** (`overdue_days` computed in `Asia/Kolkata`)

## Setup & Deployment

### 1. Environment Variables
Copy `.env.example` to `.env` (for local dev) and set the same variables in **Vercel Project Settings → Environment Variables**:

- `DATABASE_URL` — Your Neon PostgreSQL pooled connection string (`postgresql://...?sslmode=require`)
- `ADMIN_EMAIL` — The single authorized admin Google email address
- `FIREBASE_PROJECT_ID` — `collect-pro-7b55d`

### 2. Initialize Database
The API automatically creates tables on first authenticated request (`ensureSchema()`), or you can initialize manually:
```bash
npm run db:init
```
Or run `db/schema.sql` directly in the Neon SQL Editor.

### 3. Firebase Authorized Domains
In **Firebase Console → Authentication → Settings → Authorized domains**, make sure to add:
- `localhost` (for local testing)
- Your Vercel production domain (e.g., `ks-finance.vercel.app`) and any custom domain.

### 4. Local Development & Tests
```bash
npm install
npm test
npm run dev
```

### 5. Deploy to Vercel
Push to GitHub and import into Vercel (or run `vercel --prod` with Vercel CLI). `vercel.json` is preconfigured for `public/` static hosting, SPA routing, PWA headers, and the 10 `/api/*` Serverless Functions.
