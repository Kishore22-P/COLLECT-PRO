import pg from 'pg';
import { ApiError } from './http.js';

// Keep PostgreSQL DATE (OID 1082) as exact 'YYYY-MM-DD' strings without timezone shifting.
pg.types.setTypeParser(1082, (val) => val);
pg.types.setTypeParser(1700, (val) => (val === null ? null : Number(val)));

let poolInstance = null;
let schemaReadyPromise = null;
let customDbForTests = null;

export function setDbForTests(adapter) {
  customDbForTests = adapter;
  schemaReadyPromise = null;
}

function normalizeConnectionString(raw) {
  let cleaned = String(raw || '').trim();
  // Handle accidental copy of Neon's `psql 'postgresql://...'` snippet or surrounding quotes
  if (/^psql\s+/i.test(cleaned)) {
    cleaned = cleaned.replace(/^psql\s+/i, '').trim();
  }
  if (
    (cleaned.startsWith("'") && cleaned.endsWith("'")) ||
    (cleaned.startsWith('"') && cleaned.endsWith('"'))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  return cleaned;
}

function getDatabaseUrl() {
  let url =
    process.env.DATABASE_URL ||
    process.env.POSTGRES_URL ||
    process.env.POSTGRES_PRISMA_URL ||
    process.env.POSTGRES_URL_NON_POOLING ||
    process.env.DATABASE_URL_UNPOOLED ||
    process.env.NEON_DATABASE_URL ||
    '';

  if (!url.trim()) {
    const prefixedKey = Object.keys(process.env).find(
      (k) => /(_DATABASE_URL|_POSTGRES_URL)$/i.test(k) && process.env[k]?.trim()
    );
    if (prefixedKey) {
      url = process.env[prefixedKey];
    }
  }

  const normalized = normalizeConnectionString(url);
  if (!normalized) {
    throw new ApiError(
      503,
      'DATABASE_NOT_CONFIGURED',
      'Neon PostgreSQL DATABASE_URL environment variable is not configured.'
    );
  }
  return normalized;
}

function isLocalDatabase(url) {
  return /localhost|127\.0\.0\.1|::1/i.test(url);
}

function buildPgPoolConfig(connectionString) {
  let parsed;
  try {
    parsed = new URL(connectionString);
  } catch {
    throw new ApiError(
      503,
      'INVALID_DATABASE_URL',
      'DATABASE_URL is not a valid PostgreSQL URL (expected postgresql://USER:PASSWORD@HOST/DATABASE).'
    );
  }

  if (!/^postgres(ql)?:$/i.test(parsed.protocol)) {
    throw new ApiError(
      503,
      'INVALID_DATABASE_URL',
      `Unsupported database protocol "${parsed.protocol}". Expected postgresql://.`
    );
  }

  const isLocal = isLocalDatabase(parsed.hostname);
  const database = parsed.pathname.replace(/^\//, '') || 'neondb';

  return {
    host: parsed.hostname,
    port: parsed.port ? Number(parsed.port) : 5432,
    user: decodeURIComponent(parsed.username || ''),
    password: decodeURIComponent(parsed.password || ''),
    database,
    ssl: isLocal ? false : { rejectUnauthorized: false, servername: parsed.hostname },
    max: 3,
    idleTimeoutMillis: 10000,
    connectionTimeoutMillis: 10000
  };
}

function getPool() {
  if (poolInstance) return poolInstance;
  const connectionString = getDatabaseUrl();
  const config = buildPgPoolConfig(connectionString);

  poolInstance = new pg.Pool(config);

  poolInstance.on('error', (err) => {
    console.error('[KS Finance PG Pool Error]', err?.message || err);
  });

  return poolInstance;
}

const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS customers (
    id BIGSERIAL PRIMARY KEY,
    customer_code VARCHAR(32) UNIQUE NOT NULL,
    name VARCHAR(140) NOT NULL,
    mobile VARCHAR(24) NOT NULL,
    place_address TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS loans (
    id BIGSERIAL PRIMARY KEY,
    loan_code VARCHAR(32) UNIQUE NOT NULL,
    customer_id BIGINT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    amount_given NUMERIC(14, 2) NOT NULL CHECK (amount_given > 0),
    total_collectible NUMERIC(14, 2) NOT NULL CHECK (total_collectible > 0),
    collection_amount NUMERIC(14, 2) NOT NULL CHECK (collection_amount > 0),
    collection_frequency VARCHAR(24) NOT NULL DEFAULT 'Daily',
    money_given_date DATE NOT NULL,
    due_date DATE NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (due_date >= money_given_date)
  )`,
  `CREATE TABLE IF NOT EXISTS payments (
    id BIGSERIAL PRIMARY KEY,
    receipt_number VARCHAR(40) UNIQUE NOT NULL,
    loan_id BIGINT NOT NULL REFERENCES loans(id) ON DELETE CASCADE,
    customer_id BIGINT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
    payment_date DATE NOT NULL,
    payment_time TIME NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::time,
    payment_mode VARCHAR(32) NOT NULL DEFAULT 'Cash',
    reference_note TEXT NOT NULL DEFAULT '',
    collected_by VARCHAR(140) NOT NULL DEFAULT 'Admin',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS expenses (
    id BIGSERIAL PRIMARY KEY,
    title VARCHAR(160) NOT NULL,
    category VARCHAR(64) NOT NULL DEFAULT 'Operations',
    amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
    expense_date DATE NOT NULL,
    payment_mode VARCHAR(32) NOT NULL DEFAULT 'Cash',
    notes TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS notification_reads (
    alert_key VARCHAR(160) PRIMARY KEY,
    read_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS app_settings (
    id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    business_name VARCHAR(140) NOT NULL DEFAULT 'KS Finance',
    tagline VARCHAR(180) NOT NULL DEFAULT 'Track • Collect • Grow',
    contact_phone VARCHAR(32) NOT NULL DEFAULT '',
    business_address TEXT NOT NULL DEFAULT '',
    receipt_footer TEXT NOT NULL DEFAULT 'Thank you for your payment with KS Finance.',
    default_collection_frequency VARCHAR(24) NOT NULL DEFAULT 'Daily',
    reminder_days_before INTEGER NOT NULL DEFAULT 3 CHECK (reminder_days_before >= 0 AND reminder_days_before <= 60),
    whatsapp_template TEXT NOT NULL DEFAULT 'Hello {name}, reminder from {business}: Your pending balance is {balance} (Due Date: {due_date}). Kindly arrange payment. Thank you!',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `INSERT INTO app_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING`,
  `CREATE INDEX IF NOT EXISTS idx_customers_name ON customers (LOWER(name))`,
  `CREATE INDEX IF NOT EXISTS idx_customers_mobile ON customers (mobile)`,
  `CREATE INDEX IF NOT EXISTS idx_loans_customer_id ON loans (customer_id)`,
  `CREATE INDEX IF NOT EXISTS idx_loans_due_date ON loans (due_date)`,
  `CREATE INDEX IF NOT EXISTS idx_loans_money_given_date ON loans (money_given_date)`,
  `CREATE INDEX IF NOT EXISTS idx_payments_loan_id ON payments (loan_id)`,
  `CREATE INDEX IF NOT EXISTS idx_payments_customer_id ON payments (customer_id)`,
  `CREATE INDEX IF NOT EXISTS idx_payments_payment_date ON payments (payment_date)`,
  `CREATE INDEX IF NOT EXISTS idx_expenses_expense_date ON expenses (expense_date)`
];

export async function ensureSchema() {
  if (customDbForTests) {
    if (customDbForTests.ensureSchema) {
      await customDbForTests.ensureSchema();
    }
    return;
  }

  if (!schemaReadyPromise) {
    schemaReadyPromise = (async () => {
      const pool = getPool();
      const client = await pool.connect();
      try {
        for (const sql of SCHEMA_STATEMENTS) {
          await client.query(sql);
        }
      } finally {
        client.release();
      }
    })().catch((err) => {
      schemaReadyPromise = null;
      throw err;
    });
  }
  return schemaReadyPromise;
}

export async function query(text, params = []) {
  if (customDbForTests) {
    return customDbForTests.query(text, params);
  }
  await ensureSchema();
  const pool = getPool();
  return pool.query(text, params);
}

export async function withTransaction(fn) {
  if (customDbForTests) {
    return customDbForTests.withTransaction(fn);
  }
  await ensureSchema();
  const pool = getPool();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // ignore rollback failure
    }
    throw err;
  } finally {
    client.release();
  }
}
