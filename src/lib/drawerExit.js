// Slide-out for side drawers.
//
// A drawer is closed either by unmounting it or by dropping its `active`
// class, and both make it vanish at once, so CSS alone cannot animate the
// exit. This watches the document for either event and lets the drawer play
// its closing animation (styles/drawer.css, `.is-closing`) before it goes.
//
// It needs nothing from the pages: anything matching SELECTOR gets it.

const SELECTOR = '.is-drawer, .hf-panel-backdrop';
const EXIT_MS = 240; // a little longer than the CSS animation
const CLOSING = 'is-closing';

function isDrawer(node) {
  return node.nodeType === 1 && node.matches(SELECTOR);
}

function finish(node, remove) {
  window.setTimeout(() => {
    if (remove) node.remove();
    else node.classList.remove(CLOSING);
  }, EXIT_MS);
}

// Unmounted: put the detached node back where it was, inert, to animate out.
function replay(node, parent, before) {
  if (node.dataset.drawerClosing || !parent.isConnected) return;
  node.dataset.drawerClosing = '1';
  node.classList.add(CLOSING);
  node.setAttribute('aria-hidden', 'true');
  node.inert = true;
  parent.insertBefore(node, before && before.parentNode === parent ? before : null);
  finish(node, true);
}

export function installDrawerExit() {
  if (typeof MutationObserver === 'undefined') return;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

  const observer = new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === 'childList') {
        for (const node of record.removedNodes) {
          // A page-level drawer is open only while it is in the DOM (hf-panel)
          // or carries `active`; a closed one being unmounted needs no exit.
          if (!isDrawer(node)) continue;
          const wasOpen = node.classList.contains('active') || node.classList.contains('hf-panel-backdrop');
          if (wasOpen) replay(node, record.target, record.nextSibling);
        }
      } else if (record.type === 'attributes') {
        const node = record.target;
        if (!isDrawer(node) || node.dataset.drawerClosing) continue;
        const was = ` ${record.oldValue || ''} `;
        const wasOpen = was.includes(' active ') && !was.includes(` ${CLOSING} `);
        if (wasOpen && !node.classList.contains('active')) {
          node.classList.add(CLOSING);
          finish(node, false);
        } else if (node.classList.contains('active') && node.classList.contains(CLOSING)) {
          node.classList.remove(CLOSING); // reopened mid-exit
        }
      }
    }
  });

  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['class'],
    attributeOldValue: true,
  });
}
