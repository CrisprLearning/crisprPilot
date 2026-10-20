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
