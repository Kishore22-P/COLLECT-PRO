import 'dotenv/config';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const publicDir = path.join(rootDir, 'public');
const apiDir = path.join(rootDir, 'api');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp'
};

const RESOURCE_HANDLERS = new Map([
  ['health', 'health.js'],
  ['auth', 'auth.js'],
  ['dashboard', 'dashboard.js'],
  ['customers', 'customers.js'],
  ['loans', 'loans.js'],
  ['payments', 'payments.js'],
  ['expenses', 'expenses.js'],
  ['reports', 'reports.js'],
  ['notifications', 'notifications.js'],
  ['settings', 'settings.js']
]);

async function routeApiRequest(req, res, urlObj) {
  const segments = urlObj.pathname.replace(/^\/api\/?/, '').split('/').filter(Boolean);
  const resource = segments[0] || '';
  const handlerFile = RESOURCE_HANDLERS.get(resource);

  if (!handlerFile) {
    res.statusCode = 404;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'API route not found.' } }));
    return;
  }

  req.query = Object.fromEntries(urlObj.searchParams.entries());
  if (segments[1]) {
    if (resource === 'reports') {
      req.query.type = segments[1];
    } else {
      req.query.id = segments[1];
    }
  }

  const modUrl = pathToFileURL(path.join(apiDir, handlerFile)).href;
  const { default: handler } = await import(modUrl);
  await handler(req, res);
}

async function serveStatic(res, pathname) {
  const safePath = path.normalize(pathname).replace(/^(\.\.[/\\])+/, '');
  let filePath = path.join(publicDir, safePath === '/' || safePath === '\\' ? 'index.html' : safePath);

  try {
    const stat = await fs.stat(filePath);
    if (stat.isDirectory()) {
      filePath = path.join(filePath, 'index.html');
    }
    const content = await fs.readFile(filePath);
    const ext = path.extname(filePath).toLowerCase();
    res.statusCode = 200;
    res.setHeader('Content-Type', MIME_TYPES[ext] || 'application/octet-stream');
    if (path.basename(filePath) === 'sw.js') {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    }
    res.end(content);
  } catch {
    // SPA fallback to index.html for client routes
    if (!path.extname(pathname)) {
      const html = await fs.readFile(path.join(publicDir, 'index.html'));
      res.statusCode = 200;
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end(html);
      return;
    }
    res.statusCode = 404;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.end('Not found');
  }
}

const port = Number(process.env.PORT || 3000);
const server = http.createServer(async (req, res) => {
  try {
    const urlObj = new URL(req.url || '/', `http://localhost:${port}`);
    if (urlObj.pathname.startsWith('/api/')) {
      await routeApiRequest(req, res, urlObj);
      return;
    }
    await serveStatic(res, urlObj.pathname);
  } catch (err) {
    console.error('[Dev Server Error]', err);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: { message: err.message } }));
    }
  }
});

server.listen(port, () => {
  console.log(`KS Finance local server running at http://localhost:${port}`);
});
