import { useLayoutEffect } from 'react';

/**
 * While a page loads for the first time, everything under its teal header
 * shimmers: search, filters, tabs, tiles and table head as well as the rows
 * the page draws skeletons for itself.
 *
 * It lives in the shell (Layout), so pages need no code for it. A page counts
 * as loading while it shows any loading mark: a skeleton, aria-busy, or a
 * "Loading…" text. Each control and piece of text on it is then given a
 * `data-shimmer` attribute, which styles/firstLoad.css draws as a block of the
 * same size, so nothing moves when the data arrives.
 *
 * It ends when the marks are gone. A page that starts loading a little late, or
 * in two steps, is covered again within WATCH_MS of opening, but never after the
 * person has clicked or typed in it: a search or filter must leave the bar
 * usable while it loads. MAX_MS is the longest the controls may be covered,
 * however slow a section is.
 */
const MAX_MS = 8000;
const WATCH_MS = 3000;
// Marks can go for a moment between two requests of the same page.
const SETTLE_MS = 80;

const MARKS = '[class*="skeleton" i], [class*="shimmer" i], [aria-busy="true"], .is-loading, .thead-loading, [placeholder^="Loading"]';
const LOADING_TEXT = /^\s*loading\b/i;
// The teal header at the top of a page, under each name it goes by.
const HEADER = '.page-header-section, .leads-page-header, .cd-hero, .bd-hero, [data-page-header]';
// Never covered: the header, what is already a skeleton, and anything over the page.
const SKIP = `${HEADER}, ` + '[class*="skeleton" i], [class*="shimmer" i], thead, style, script, .route-state, .offline-banner, '
  + '[role="dialog"], [role="alert"], .legacy-modal-backdrop, .crispr-modal-overlay, [data-no-shimmer]';
const OVERLAY = '[role="dialog"], .legacy-modal-backdrop, .crispr-modal-overlay';
// Covered as one block, whatever is inside.
const BLOCKS = 'button, input, select, textarea, a, label, img, svg, canvas, video, iframe, .search-wrapper, [role="tab"], .status-pill';
// A taller "button" is a card (a summary tile that filters): cover its parts instead.
const MAX_BLOCK_HEIGHT = 72;

const visible = (element) => element.getClientRects().length > 0;
const hasOwnText = (element) => Array.from(element.childNodes).some((node) => node.nodeType === Node.TEXT_NODE && node.data.trim());

function isLoading(root) {
  for (const mark of root.querySelectorAll(MARKS)) {
    if (!mark.closest(OVERLAY) && visible(mark)) return true;
  }
  const texts = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) {
    const { data, parentElement } = texts.currentNode;
    if (LOADING_TEXT.test(data) && !parentElement.closest(OVERLAY) && visible(parentElement)) return true;
  }
  return false;
}

function cover(element) {
  if (element.matches(SKIP) || element.hasAttribute('data-shimmer')) return;
  const block = element.matches(BLOCKS) && (element.childElementCount === 0 || !(element.offsetHeight > MAX_BLOCK_HEIGHT));
  const iconBox = element.childElementCount === 1 && element.firstElementChild.matches('svg');
  if (block || iconBox || hasOwnText(element)) {
    element.setAttribute('data-shimmer', '');
    return;
  }
  for (const child of element.children) cover(child);
}

export default function useFirstLoadShimmer(rootRef, pageKey) {
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return undefined;
    let covered = false;
    let touched = false;
    let settle = 0;
    let limit = 0;
    let watch = 0;

    const uncover = () => {
      settle = 0;
      covered = false;
      root.removeAttribute('data-first-load');
      root.querySelectorAll('[data-shimmer]').forEach((element) => element.removeAttribute('data-shimmer'));
      if (touched || Date.now() - watch > WATCH_MS) stop();
    };
    const touch = () => {
      touched = true;
      if (!covered) stop();
    };
    const stop = () => {
      observer.disconnect();
      clearTimeout(settle);
      clearTimeout(limit);
      root.removeEventListener('pointerdown', touch, true);
      root.removeEventListener('keydown', touch, true);
      if (covered) uncover();
    };

    // Runs before the browser paints the change, so the bare controls never flash.
    const check = () => {
      if (root.querySelector('.route-state--loading')) return; // The page's code is still on its way.
      if (!watch) {
        watch = Date.now();
        limit = setTimeout(stop, MAX_MS);
      }
      if (isLoading(root)) {
        clearTimeout(settle);
        settle = 0;
        if (!covered) {
          if (Date.now() - watch > WATCH_MS) { stop(); return; }
          covered = true;
          root.setAttribute('data-first-load', '');
        }
        for (const child of root.children) cover(child);
      } else if (covered && !settle) {
        settle = setTimeout(uncover, SETTLE_MS);
      }
    };

    const observer = new MutationObserver(check);
    observer.observe(root, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['class', 'aria-busy'] });
    root.addEventListener('pointerdown', touch, true);
    root.addEventListener('keydown', touch, true);
    check();
    return stop;
  }, [rootRef, pageKey]);
}
