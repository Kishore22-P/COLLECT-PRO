import { getActiveIdToken } from './firebase-config.js';

export class ApiClientError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function apiRequest(path, options = {}, retried = false) {
  const token = await getActiveIdToken(retried);
  const headers = new Headers(options.headers || {});
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(path, {
    ...options,
    headers
  });

  if (response.status === 401 && !retried) {
    const refreshedToken = await getActiveIdToken(true);
    if (refreshedToken) {
      return apiRequest(path, options, true);
    }
  }

  let payload = null;
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    payload = await response.json();
  } else {
    const text = await response.text();
    payload = { error: { code: 'NON_JSON', message: text || 'Unexpected response' } };
  }

  if (!response.ok) {
    const errObj = payload?.error || {};
    throw new ApiClientError(
      response.status,
      errObj.code || 'HTTP_ERROR',
      errObj.message || `Request failed with status ${response.status}`
    );
  }

  return payload;
}

export const api = {
  get: (url) => apiRequest(url, { method: 'GET' }),
  post: (url, data) => apiRequest(url, { method: 'POST', body: JSON.stringify(data) }),
  patch: (url, data) => apiRequest(url, { method: 'PATCH', body: JSON.stringify(data) }),
  put: (url, data) => apiRequest(url, { method: 'PUT', body: JSON.stringify(data) }),
  delete: (url) => apiRequest(url, { method: 'DELETE' })
};
