// HTTP transport for the player API.
// Errors arrive as { success:false, error:{ code, message, fields? } } with a
// real HTTP status; they are thrown as ApiError. A request that never got an
// answer (offline, DNS, timeout) throws ApiError with code "network".

import { API_BASE, REQUEST_TIMEOUT_MS } from '../config.js';

export class ApiError extends Error {
  constructor(message, { code, status, fields } = {}) {
    super(message);
    this.name = 'ApiError';
    this.code = code || 'http_error';
    this.status = status || 0;
    this.fields = fields || null;
  }
  get isNetwork() { return this.code === 'network'; }
  // The stored token can no longer be used for this screen.
  get isAuth() { return this.status === 401 || this.status === 403; }
}

async function request(path, { method = 'GET', token, body, headers = {} } = {}) {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS) : null;
  let res;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method,
      cache: 'no-store',
      signal: ctrl?.signal,
      headers: {
        Accept: 'application/json',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    throw new ApiError(e?.message || 'Network error', { code: 'network' });
  } finally {
    if (timer) clearTimeout(timer);
  }
  if (res.status === 304 || res.status === 204) return { status: res.status, data: null };
  let json = null;
  try { json = await res.json(); } catch { /* not JSON */ }
  if (!res.ok) {
    const e = json && typeof json.error === 'object' && json.error ? json.error : {};
    throw new ApiError(e.message || `HTTP ${res.status}`, {
      code: e.code ? String(e.code).toLowerCase() : `http_${res.status}`,
      status: res.status,
      fields: e.fields,
    });
  }
  return { status: res.status, data: json?.data ?? json };
}

export const normaliseCode = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

export async function pair(screenCode, pairingCode) {
  const { data } = await request('/pair', {
    method: 'POST',
    body: { screen_code: normaliseCode(screenCode), pairing_code: normaliseCode(pairingCode) },
  });
  if (!data?.screen_token) throw new ApiError('The server did not return a screen token.', { code: 'bad_response' });
  return data;
}

// → { unchanged:true } on 304, else { unchanged:false, payload }
export async function fetchScreen(screenCode, token, configVersion) {
  const { status, data } = await request(`/screens/${encodeURIComponent(screenCode)}`, {
    token,
    headers: configVersion ? { 'If-None-Match': `"${configVersion}"` } : {},
  });
  if (status === 304) return { unchanged: true };
  if (!data || !data.screen) throw new ApiError('Unexpected response from the server.', { code: 'bad_response' });
  return { unchanged: false, payload: data };
}

export async function heartbeat(screenCode, token, body) {
  const { data } = await request(`/screens/${encodeURIComponent(screenCode)}/heartbeat`, { method: 'POST', token, body });
  return data;
}

export async function unpair(token) {
  await request('/unpair', { method: 'POST', token });
}
