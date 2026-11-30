import { createRemoteJWKSet, jwtVerify } from 'jose';
import { ApiError } from './http.js';

const DEFAULT_FIREBASE_PROJECT_ID = 'collect-pro-7b55d';
const GOOGLE_JWKS_URL = new URL(
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'
);

const remoteJwks = createRemoteJWKSet(GOOGLE_JWKS_URL);
let testJwksOverride = null;

export function setJwksForTests(jwks) {
  testJwksOverride = jwks;
}

export function getFirebaseProjectId() {
  return (process.env.FIREBASE_PROJECT_ID || DEFAULT_FIREBASE_PROJECT_ID).trim();
}

export function getAuthorizedAdminEmail() {
  const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  if (!email) {
    throw new ApiError(
      503,
      'ADMIN_NOT_CONFIGURED',
      'Server configuration incomplete: ADMIN_EMAIL environment variable is not set.'
    );
  }
  return email;
}

export async function verifyFirebaseIdToken(idToken) {
  if (!idToken || typeof idToken !== 'string') {
    throw new ApiError(401, 'MISSING_TOKEN', 'Authentication token is required.');
  }

  const projectId = getFirebaseProjectId();
  const jwks = testJwksOverride || remoteJwks;

  let payload;
  try {
    const verified = await jwtVerify(idToken, jwks, {
      issuer: `https://securetoken.google.com/${projectId}`,
      audience: projectId,
      algorithms: ['RS256']
    });
    payload = verified.payload;
  } catch (err) {
    const isExpired = err?.code === 'ERR_JWT_EXPIRED';
    throw new ApiError(
      401,
      isExpired ? 'TOKEN_EXPIRED' : 'INVALID_TOKEN',
      isExpired
        ? 'Your session token expired. Refreshing authentication...'
        : 'Invalid or tampered authentication token.'
    );
  }

  if (!payload.sub || typeof payload.sub !== 'string') {
    throw new ApiError(401, 'INVALID_TOKEN', 'Token subject is missing.');
  }

  if (!payload.email || payload.email_verified !== true) {
    throw new ApiError(403, 'EMAIL_NOT_VERIFIED', 'Google account email must be verified.');
  }

  const tokenEmail = String(payload.email).trim().toLowerCase();
  const authorizedEmail = getAuthorizedAdminEmail();

  if (tokenEmail !== authorizedEmail) {
    throw new ApiError(
      403,
      'FORBIDDEN_ADMIN',
      `Access denied for ${payload.email}. Only the authorized KS Finance admin can access this application.`
    );
  }

  return {
    uid: payload.sub,
    email: payload.email,
    name: payload.name || 'KS Finance Admin',
    picture: payload.picture || null
  };
}

export async function requireAdmin(req) {
  const authHeader = req.headers?.authorization || req.headers?.Authorization || '';
  if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
    throw new ApiError(401, 'UNAUTHORIZED', 'Sign in required. Missing Bearer authorization header.');
  }
  const token = authHeader.slice(7).trim();
  return verifyFirebaseIdToken(token);
}
