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

async function send(method, path, body, asFile = false) {
  const headers = {};
  if (method !== 'GET') {
    csrfToken ??= (await send('GET', '/auth/csrf')).data.csrfToken;
    headers['X-CSRF-Token'] = csrfToken;
  }
  const isFile = body instanceof FormData; // the browser sets that content type itself
  if (body !== undefined && !isFile) headers['Content-Type'] = 'application/json';
  let response;
  try {
    response = await fetch(BASE + path, { method, headers, body: body === undefined || isFile ? body : JSON.stringify(body) });
  } catch {
    throw new ApiError(0, { code: 'OFFLINE', message: 'Cannot reach the server. Check your connection and try again.' });
  }
  if (asFile && response.ok) {
    const name = /filename="?([^";]+)/.exec(response.headers.get('Content-Disposition'))?.[1] ?? 'download';
    return { name, blob: await response.blob() };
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

async function withCsrfRetry(method, path, body, asFile) {
  try {
    return await send(method, path, body, asFile);
  } catch (err) {
    if (err.code !== 'CSRF_INVALID') throw err;
    csrfToken = null;
    return send(method, path, body);
  }
}

async function request(method, path, body, asFile) {
  try {
    return await withCsrfRetry(method, path, body, asFile);
  } catch (err) {
    if (err.code === 'UNAUTHENTICATED') {
      try {
        await refreshSession();
        return await withCsrfRetry(method, path, body, asFile);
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

/** Every item of a paged list, for menus. */
export async function loadAll(path, params = {}) {
  const items = [];
  for (let page = 1; ; page += 1) {
    const { data, meta } = await request('GET', path + query({ ...params, page, pageSize: 100 }));
    items.push(...data);
    if (page >= meta.totalPages) return items;
  }
}

export const api = {
  get: (path) => request('GET', path),
  post: (path, body) => request('POST', path, body),
  patch: (path, body) => request('PATCH', path, body),
  put: (path, body) => request('PUT', path, body),
  remove: (path) => request('DELETE', path),
  /** Saves a file from the server. Errors arrive like those of any other request. */
  async download(path) {
    const { name, blob } = await request('GET', path, undefined, true);
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  },
  upload(path, file) {
    const body = new FormData();
    body.append('file', file);
    return request('POST', path, body);
  },
};
