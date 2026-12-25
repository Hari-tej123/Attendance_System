const BASE = '/api/v1';

export class ApiError extends Error {
  constructor(status, { code, message, details }) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

let csrfToken = null;
let refreshing = null;

async function send(method, path, body) {
  const headers = {};
  if (method !== 'GET') {
    csrfToken ??= (await send('GET', '/auth/csrf')).data.csrfToken;
    headers['X-CSRF-Token'] = csrfToken;
  }
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let response;
  try {
    response = await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError(0, { code: 'OFFLINE', message: 'Cannot reach the server. Check your connection and try again.' });
  }
  const payload = await response.json().catch(() => null);
  if (!payload) throw new ApiError(response.status, { code: 'BAD_RESPONSE', message: 'The server gave an unexpected answer. Please try again.' });
  if (!payload.success) throw new ApiError(response.status, payload.error);
  return payload;
}

/** One refresh at a time in this tab. If another tab got there first, its new cookie is used. */
function refreshSession() {
  refreshing ??= withCsrfRetry('POST', '/auth/refresh')
    .catch((err) => { if (err.code !== 'REFRESH_RACE') throw err; })
    .finally(() => { refreshing = null; });
  return refreshing;
}

async function withCsrfRetry(method, path, body) {
  try {
    return await send(method, path, body);
  } catch (err) {
    if (err.code !== 'CSRF_INVALID') throw err;
    csrfToken = null;
    return send(method, path, body);
  }
}

async function request(method, path, body) {
  try {
    return await withCsrfRetry(method, path, body);
  } catch (err) {
    if (err.code === 'UNAUTHENTICATED') {
      try {
        await refreshSession();
        return await withCsrfRetry(method, path, body);
      } catch (retryError) {
        if (retryError.status === 401) window.dispatchEvent(new CustomEvent('session-ended'));
        throw retryError;
      }
    }
    if (err.code === 'PASSWORD_CHANGE_REQUIRED') window.dispatchEvent(new CustomEvent('password-change-required'));
    throw err;
  }
}

export function query(params) {
  const used = Object.entries(params).filter(([, v]) => v !== '' && v !== null && v !== undefined);
  return used.length ? `?${new URLSearchParams(used)}` : '';
}

export const api = {
  get: (path) => request('GET', path),
  post: (path, body) => request('POST', path, body),
  patch: (path, body) => request('PATCH', path, body),
  put: (path, body) => request('PUT', path, body),
};
