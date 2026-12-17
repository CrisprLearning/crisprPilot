// Plus Jakarta Sans is the display typeface of Student 360 only
// (.student360-page in styles/app.css). It used to be a render-blocking
// stylesheet in app.html, paid for by every screen; now the page that uses it
// asks for it when its chunk loads.
const HREF = 'https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap';

let requested = false;

export function loadDisplayFont() {
  if (requested || typeof document === 'undefined') return;
  requested = true;
  const add = (attrs) => {
    const link = document.createElement('link');
    Object.assign(link, attrs);
    document.head.appendChild(link);
  };
  add({ rel: 'preconnect', href: 'https://fonts.gstatic.com', crossOrigin: 'anonymous' });
  add({ rel: 'stylesheet', href: HREF });
}
