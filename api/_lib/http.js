export class ApiError extends Error {
  constructor(status, code, message, details = null) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function sendJson(res, status, data) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(data));
}

function sanitizeErrorMessage(rawMsg) {
  return String(rawMsg || 'Unexpected server error')
    .replace(/postgres(ql)?:\/\/[^\s'"]+/gi, '[DATABASE_URL]')
    .slice(0, 260);
}

export function handleApiError(res, err) {
  if (err instanceof ApiError) {
    return sendJson(res, err.status, {
      error: {
        code: err.code,
        message: err.message,
        details: err.details
      }
    });
  }

  console.error('[KS Finance API Error]', err);

  const innerErr = Array.isArray(err?.errors) && err.errors.length ? err.errors[0] : err;
  const errCode = innerErr?.code || err?.code || '';
  if (errCode === '28P01' || errCode === '28000') {
    return sendJson(res, 503, {
      error: {
        code: 'DATABASE_AUTH_FAILED',
        message: 'Database authentication failed. Please verify the Neon DATABASE_URL password and username.'
      }
    });
  }
  if (errCode === '3D000') {
    return sendJson(res, 503, {
      error: {
        code: 'DATABASE_NOT_FOUND',
        message: 'Target PostgreSQL database name does not exist in DATABASE_URL.'
      }
    });
  }
  if (errCode === 'ENOTFOUND' || errCode === 'EAI_AGAIN') {
    return sendJson(res, 503, {
      error: {
        code: 'DATABASE_HOST_NOT_FOUND',
        message: 'Could not resolve the Neon database hostname. Please check DATABASE_URL.'
      }
    });
  }
  if (errCode === 'ETIMEDOUT' || errCode === 'ECONNREFUSED' || errCode === 'ENETUNREACH' || errCode === '57P01') {
    return sendJson(res, 503, {
      error: {
        code: 'DATABASE_UNREACHABLE',
        message: `Could not connect to Neon PostgreSQL (${errCode}). Check DATABASE_URL and network access.`
      }
    });
  }

  const safeDetail = sanitizeErrorMessage(innerErr?.message || err?.message);
  return sendJson(res, 500, {
    error: {
      code: errCode || err?.name || 'INTERNAL_ERROR',
      message: `Server error${errCode ? ` (${errCode})` : ''}: ${safeDetail}`
    }
  });
}

export async function readJsonBody(req) {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'string') {
      try {
        return req.body.trim() ? JSON.parse(req.body) : {};
      } catch {
        throw new ApiError(400, 'INVALID_JSON', 'Request body is not valid JSON.');
      }
    }
    if (Buffer.isBuffer(req.body)) {
      const text = req.body.toString('utf8');
      try {
        return text.trim() ? JSON.parse(text) : {};
      } catch {
        throw new ApiError(400, 'INVALID_JSON', 'Request body is not valid JSON.');
      }
    }
    return req.body;
  }

  const chunks = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw new ApiError(400, 'INVALID_JSON', 'Request body is not valid JSON.');
  }
}

export function getQueryParam(req, name) {
  if (req.query && req.query[name] !== undefined) {
    return Array.isArray(req.query[name]) ? req.query[name][0] : req.query[name];
  }
  try {
    const url = new URL(req.url, 'http://localhost');
    return url.searchParams.get(name);
  } catch {
    return null;
  }
}

export function getIdFromRequest(req) {
  const qId = getQueryParam(req, 'id');
  if (qId !== null && qId !== '') {
    return parsePositiveInt(qId, 'id');
  }
  try {
    const url = new URL(req.url, 'http://localhost');
    const parts = url.pathname.split('/').filter(Boolean);
    const last = parts[parts.length - 1];
    if (last && /^\d+$/.test(last)) {
      return parsePositiveInt(last, 'id');
    }
  } catch {
    // ignore
  }
  return null;
}

export function parsePositiveInt(val, fieldName = 'id') {
  const num = Number(val);
  if (!Number.isInteger(num) || num <= 0) {
    throw new ApiError(400, 'VALIDATION_ERROR', `Invalid ${fieldName}.`);
  }
  return num;
}

export function requireNonEmptyString(val, fieldName, maxLen = 200) {
  if (typeof val !== 'string' || !val.trim()) {
    throw new ApiError(400, 'VALIDATION_ERROR', `${fieldName} is required.`);
  }
  const cleaned = val.trim();
  if (cleaned.length > maxLen) {
    throw new ApiError(400, 'VALIDATION_ERROR', `${fieldName} must be ${maxLen} characters or less.`);
  }
  return cleaned;
}

export function optionalString(val, maxLen = 1000) {
  if (val === undefined || val === null) return '';
  if (typeof val !== 'string') {
    return String(val).trim().slice(0, maxLen);
  }
  return val.trim().slice(0, maxLen);
}

export function parsePositiveAmount(val, fieldName = 'Amount') {
  const num = Number(val);
  if (!Number.isFinite(num) || num <= 0) {
    throw new ApiError(400, 'VALIDATION_ERROR', `${fieldName} must be greater than zero.`);
  }
  return Math.round((num + Number.EPSILON) * 100) / 100;
}

export function sanitizeMobile(val) {
  const raw = requireNonEmptyString(val, 'Mobile number', 24);
  const digits = raw.replace(/[^\d+]/g, '');
  const numericOnly = digits.replace(/\D/g, '');
  if (numericOnly.length < 7 || numericOnly.length > 15) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Please enter a valid mobile number (7–15 digits).');
  }
  return raw.trim();
}

export function assertMethod(req, allowedMethods) {
  if (!allowedMethods.includes(req.method)) {
    throw new ApiError(405, 'METHOD_NOT_ALLOWED', `Method ${req.method} is not allowed.`);
  }
}
