import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const schemaPath = path.resolve(__dirname, '..', 'db', 'schema.sql');

async function main() {
  const databaseUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!databaseUrl) {
    console.error('Error: DATABASE_URL is missing in environment / .env file.');
    process.exit(1);
  }

  const sql = await fs.readFile(schemaPath, 'utf8');
  const isLocal = /localhost|127\.0\.0\.1/i.test(databaseUrl);
  const pool = new pg.Pool({
    connectionString: databaseUrl,
    ssl: isLocal ? false : { rejectUnauthorized: false }
  });

  try {
    await pool.query(sql);
    console.log('KS Finance PostgreSQL schema initialized successfully.');
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('Failed to initialize schema:', err);
  process.exit(1);
});
