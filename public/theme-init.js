// Sets the console's colour theme before the first paint, so a dark-theme
// user never sees a white flash. Loaded from app.html ahead of the
// stylesheets; kept as a file because the page's CSP allows no inline script.
// src/lib/theme.js owns the same key and changes the theme afterwards.
(function () {
  var choice = 'light';
  try { choice = window.localStorage.getItem('crispr.theme') || 'light'; } catch (e) { /* storage blocked */ }
  var dark = choice === 'dark'
    || (choice === 'system' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
  // Until the stylesheets arrive the page is blank: make that blank the right colour.
  document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
}());
