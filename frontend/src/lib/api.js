const PROD_API_URL = 'https://krikbuzz-live-e4cp.onrender.com';
const PROD_WS_URL = 'wss://krikbuzz-live-e4cp.onrender.com/ws';

function unwrapEnvUrl(value) {
  const raw = String(value || '').trim();
  // Defensively unwrap accidental markdown link syntax like [https://...](https://...)
  const mdMatch = raw.match(/^\[[^\]]*\]\(([^)]+)\)$/);
  return (mdMatch ? mdMatch[1] : raw).trim();
}

function resolveApiBase() {
  const raw = unwrapEnvUrl(import.meta.env.VITE_API_URL || import.meta.env.VITE_API_BASE || '');
  if (/^https?:\/\//i.test(raw)) {
    // Strip trailing slashes and any trailing /api so callers always hit <origin>/api/...
    return raw.replace(/\/+$/, '').replace(/\/api$/i, '');
  }
  return import.meta.env.PROD ? PROD_API_URL : '';
}

const API_BASE = resolveApiBase();

export function getApiBase() {
  return API_BASE;
}

export function getWsUrl() {
  const raw = unwrapEnvUrl(import.meta.env.VITE_WS_URL || '');
  if (/^wss?:\/\//i.test(raw)) {
    const clean = raw.replace(/\/+$/, '');
    try {
      const parsed = new URL(clean);
      if (!parsed.pathname || parsed.pathname === '/') {
        parsed.pathname = '/ws';
        return parsed.toString().replace(/\/+$/, '');
      }
    } catch {
      // fall through and return normalized value
    }
    return clean;
  }
  if (import.meta.env.PROD) {
    return PROD_WS_URL;
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

async function request(path, { method = 'GET', body, token } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;

  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  let res;
  try {
    res = await fetch(`${API_BASE}${normalizedPath}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (networkErr) {
    const err = new Error('Unable to reach server (network/CORS error). Please try again.');
    err.isNetworkError = true;
    err.cause = networkErr;
    throw err;
  }

  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok) {
    const serverMsg = data?.error || data?.message;
    const err = new Error(
      serverMsg ? `${serverMsg} (HTTP ${res.status})` : `Request failed (HTTP ${res.status})`
    );
    err.status = res.status;
    err.data = data;
    throw err;
  }

  return data;
}

export const api = {
  health: () => request('/api/health'),
  signup: (payload) => request('/api/auth/signup', { method: 'POST', body: payload }),
  login: (payload) => request('/api/auth/login', { method: 'POST', body: payload }),
  me: (token) => request('/api/auth/me', { token }),
  listMatches: () => request('/api/matches'),
  getMatch: (id) => request(`/api/matches/${encodeURIComponent(id)}`),
  getLeaderboard: (id) => request(`/api/matches/${encodeURIComponent(id)}/leaderboard`),
  getMyPredictions: (id, token) =>
    request(`/api/matches/${encodeURIComponent(id)}/predictions`, { token }),
  submitPrediction: (id, payload, token) =>
    request(`/api/matches/${encodeURIComponent(id)}/predictions`, {
      method: 'POST',
      body: payload,
      token,
    }),
  getChat: (id) => request(`/api/matches/${encodeURIComponent(id)}/chat`),
  sendChat: (id, text, token) =>
    request(`/api/matches/${encodeURIComponent(id)}/chat`, {
      method: 'POST',
      body: { text },
      token,
    }),
  askMatch: (id, question) =>
    request(`/api/matches/${encodeURIComponent(id)}/ask`, {
      method: 'POST',
      body: { question },
    }),
  simulate: (id, payload, token) =>
    request(`/api/matches/${encodeURIComponent(id)}/simulate`, {
      method: 'POST',
      body: payload,
      token,
    }),
};
