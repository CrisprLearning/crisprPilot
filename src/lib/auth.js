const TOKEN_KEY = 'crisprPilotAdminToken';

// Best storage available to a pure SPA is localStorage. A non-HttpOnly cookie
// is no more secure (still readable from JS) and adds CSRF surface, so we
// stick to localStorage only and clear any legacy cookie that may exist.

function clearLegacyCookie() {
  document.cookie = `${TOKEN_KEY}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`;
}

export function getToken() {
  const stored = window.localStorage.getItem(TOKEN_KEY);
  if (stored) return stored;

  // One-time migration: if a legacy cookie is present, lift it into
  // localStorage and remove the cookie.
  const cookieMatch = document.cookie.match(`(^|;)\\s*${TOKEN_KEY}=([^;]+)`);
  if (cookieMatch?.[2]) {
    const value = decodeURIComponent(cookieMatch[2]);
    window.localStorage.setItem(TOKEN_KEY, value);
    clearLegacyCookie();
    return value;
  }
  return '';
}

export function isAuthenticated() {
  return Boolean(getToken());
}

export function setToken(token) {
  if (!token) return;
  window.localStorage.setItem(TOKEN_KEY, token);
  clearLegacyCookie();
}

// Keys that describe this browser rather than the signed-in person, so they
// survive a sign-out: sidebar state and the organisation-wide console settings
// (brand name, payment modes).
const REMEMBERED_USERNAME_KEY = 'pilot_remembered_username';
const KEEP_ON_SIGN_OUT = new Set(['sb_collapsed', 'crisprPilotSettings.v1', REMEMBERED_USERNAME_KEY]);

// The sign-in form's "Remember me": only the username, never a password or
// token, so the form can be prefilled. An empty value forgets it.
export function readRememberedUsername() {
  try { return window.localStorage.getItem(REMEMBERED_USERNAME_KEY) || ''; } catch { return ''; }
}

export function rememberUsername(username) {
  try {
    if (username) window.localStorage.setItem(REMEMBERED_USERNAME_KEY, username);
    else window.localStorage.removeItem(REMEMBERED_USERNAME_KEY);
  } catch {
    // storage blocked: nothing to remember
  }
}

// End the session in this browser: the token, and everything the console
// cached for this person (profile, permissions, preferences, their own photo, a
// student record opened in another tab, wizard drafts). Nothing of theirs is
// left for the next person on a shared machine.
//
// The shared store of profile photos (photoCache.js) stays, for up to 30 days:
// the console signs out after an hour idle, and emptying it each time would
// download every photo again. It holds pictures by address only, no names.
export function clearToken() {
  clearLegacyCookie();
  try {
    const keys = [];
    for (let i = 0; i < window.localStorage.length; i += 1) keys.push(window.localStorage.key(i));
    keys.forEach((key) => { if (key && !KEEP_ON_SIGN_OUT.has(key)) window.localStorage.removeItem(key); });
  } catch {
    // Storage blocked: at least drop the token.
    try { window.localStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ }
  }
  try {
    // vp_flash carries the "why you were sent to sign in" message across the redirect.
    const flash = window.sessionStorage.getItem('vp_flash');
    const notice = window.sessionStorage.getItem('cp_signed_out_reason');
    window.sessionStorage.clear();
    if (flash) window.sessionStorage.setItem('vp_flash', flash);
    if (notice) window.sessionStorage.setItem('cp_signed_out_reason', notice);
  } catch {
    // ignore
  }
}
