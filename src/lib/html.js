// Escaping for the few places that build HTML strings by hand (print/export
// windows, ID-card templates). React escapes JSX for us; these helpers are for
// everything that bypasses JSX (document.write, dangerouslySetInnerHTML,
// template substitution).

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

// Escape a value for use as HTML text or inside a quoted attribute.
export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ESCAPES[ch]);
}

// True when a URL-shaped value uses a scheme that can run script if it lands
// in src/href. Control characters and whitespace are stripped first because
// browsers ignore them when parsing the scheme ("java\tscript:").
export function isUnsafeUrl(value) {
  const s = String(value ?? '').replace(/[\u0000- \u007f]/g, '').toLowerCase();
  return /^(javascript|vbscript|data:text\/html)/.test(s);
}

// A URL that is safe to hand to window.open(): absolute http(s) only, or a
// same-origin path. Anything else (javascript:, data:, blob: from the API,
// malformed input) comes back as '' so the caller can skip the open.
// React blocks javascript: in href, but nothing guards window.open().
export function safeHttpUrl(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  try {
    const url = new URL(raw, window.location.origin);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : '';
  } catch {
    return '';
  }
}

// window.open for a URL that came from the API or a form field.
export function openExternal(value, features = 'noopener,noreferrer') {
  const url = safeHttpUrl(value);
  return url ? window.open(url, '_blank', features) : null;
}
