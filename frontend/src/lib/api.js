// Thin fetch wrapper. All calls are same-origin /api (Vite proxy in dev, Nginx in Docker/production).
const TOKEN_KEY = 'chsirs.token';
const USER_KEY = 'chsirs.user';

export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const session = {
  get token() { try { return localStorage.getItem(TOKEN_KEY); } catch { return null; } },
  get user() { try { return JSON.parse(localStorage.getItem(USER_KEY) || 'null'); } catch { return null; } },
  save(token, user) { localStorage.setItem(TOKEN_KEY, token); localStorage.setItem(USER_KEY, JSON.stringify(user)); },
  clear() { localStorage.removeItem(TOKEN_KEY); localStorage.removeItem(USER_KEY); },
};

export async function api(path, { method = 'GET', body, auth = false, raw = false, timeoutMs = 15000 } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (auth && session.token) headers.Authorization = `Bearer ${session.token}`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let res;
  try {
    res = await fetch(`/api${path}`, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, signal: ctrl.signal });
  } catch (err) {
    throw new ApiError(0, 'NETWORK', 'No connection to the server.');
  } finally {
    clearTimeout(timer);
  }
  if (res.status === 401 && auth) {
    session.clear();
    if (!location.pathname.startsWith('/login')) location.assign(`/login?next=${encodeURIComponent(location.pathname)}`);
  }
  if (raw) {
    if (!res.ok) throw new ApiError(res.status, 'HTTP', `Request failed (${res.status})`);
    return res;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = data.error || {};
    throw new ApiError(res.status, e.code || 'HTTP', e.message || `Request failed (${res.status})`, e.details);
  }
  return data;
}

export const syncSend = (items) => api('/sync', { method: 'POST', body: { items }, timeoutMs: 30000 });

/** Facilities: network first, then localStorage copy so the dropdown works offline. */
export async function loadFacilities() {
  try {
    const { facilities } = await api('/facilities');
    try { localStorage.setItem('chsirs.facilities', JSON.stringify(facilities)); } catch { /* storage full */ }
    return facilities;
  } catch {
    try { return JSON.parse(localStorage.getItem('chsirs.facilities') || '[]'); } catch { return []; }
  }
}

export async function downloadFile(path, filename) {
  const res = await api(path, { auth: true, raw: true });
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
