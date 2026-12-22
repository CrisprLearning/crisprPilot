// Clickjacking guard for the console. GitHub Pages cannot send a
// frame-ancestors CSP or X-Frame-Options header (a <meta> CSP ignores
// frame-ancestors), so the console checks for itself: inside another site's
// frame it does not render, and tries to take over the whole tab instead.
// Frames from the console's own origin are allowed.

export function isFramedByAnotherSite() {
  try {
    return window.top !== window.self && window.top.location.origin !== window.location.origin;
  } catch {
    // Reading a cross-origin top window's location throws.
    return true;
  }
}

// Replaces the frame's top window with the console, or, when the frame is
// sandboxed against that, shows a link that opens the console on its own.
export function leaveForeignFrame(root) {
  try {
    window.top.location.replace(window.location.href);
    return;
  } catch { /* sandboxed: fall through to the link */ }
  const link = document.createElement('a');
  link.href = window.location.href;
  link.target = '_top';
  link.rel = 'noopener';
  link.textContent = 'Open Crispr Pilot in its own tab';
  link.style.cssText = 'display:block;margin:48px auto;max-width:320px;text-align:center;font:600 15px system-ui,sans-serif;color:#1b5e6b;';
  root.replaceChildren(link);
}
