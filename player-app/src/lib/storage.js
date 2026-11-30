// localStorage persistence. Every key starts with "kiosk:" — in the monorepo
// the player shares an origin (and so its storage) with the admin console.

const PAIRING_KEY = 'kiosk:pairing';
const payloadKey = (code) => `kiosk:payload:${code}`;
const restartKey = (code) => `kiosk:restart:${code}`;

function readJson(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}
function writeJson(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
}
function remove(key) {
  try { localStorage.removeItem(key); } catch { /* ignore */ }
}

// ── Pairing: { screen_code, token } ──────────────────────────────────
export function readPairing() {
  const p = readJson(PAIRING_KEY);
  return p && p.screen_code && p.token ? p : null;
}
export function writePairing(screen_code, token) {
  writeJson(PAIRING_KEY, { screen_code, token });
}
export function clearPairing() { remove(PAIRING_KEY); }

// ── Last good payload, kept for offline playback ─────────────────────
export function readPayload(code) {
  const v = readJson(payloadKey(code));
  return v && v.payload ? v : null;
}
export function writePayload(code, payload, clockOffsetMs) {
  writeJson(payloadKey(code), { payload, clockOffsetMs, savedAt: Date.now() });
}
export function clearPayload(code) { remove(payloadKey(code)); }

// ── Restart token ────────────────────────────────────────────────────
export function readRestartToken(code) {
  try { return localStorage.getItem(restartKey(code)); } catch { return null; }
}
export function writeRestartToken(code, token) {
  try { localStorage.setItem(restartKey(code), String(token)); } catch { /* ignore */ }
}

// ── Small preferences ────────────────────────────────────────────────
export function readPref(name) {
  try { return localStorage.getItem(`kiosk:pref:${name}`); } catch { return null; }
}
export function writePref(name, value) {
  try { localStorage.setItem(`kiosk:pref:${name}`, String(value)); } catch { /* ignore */ }
}
