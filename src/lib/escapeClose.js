// Escape closes the top-most open modal or side drawer, everywhere.
//
// Many dialogs were built without their own Escape handling. Rather than add
// it page by page, this presses the dialog's own close button, so whatever
// that button guards (a save in flight disables it) still applies.
//
// A dialog without a close button is closed through its backdrop instead.
//
// It waits a tick first: a dialog that handles Escape itself has already gone
// by then, and nothing more is closed underneath it.

const OPEN = [
  '.legacy-modal-backdrop.active:not(.is-closing)',
  '.crispr-modal-backdrop.active:not(.is-closing)',
  '.hf-panel-backdrop:not(.is-closing)',
  '.ba-modal-backdrop.ba-active',
  '.ear-modal-scrim',
  '.modal-scrim',
].join(', ');
const CLOSE_BUTTON = '.legacy-modal-close, .crispr-modal-close, .hf-panel-close, .ear-modal-close, button[aria-label="Close"], button[aria-label="close"], button[title="Close"]';

// A dropdown or picker that is open over the dialog takes the first Escape;
// the dialog itself closes on the next one.
const POPOVER = '.msd-panel, .filter-dropdown-menu.active, .ui-select-menu, [data-popover-open]';

function topMost() {
  const open = document.querySelectorAll(OPEN);
  return open.length ? open[open.length - 1] : null;
}

function close(target) {
  const button = target.querySelector(CLOSE_BUTTON);
  if (button) {
    // A disabled close button means the dialog is busy (a save in flight).
    if (!button.disabled) button.click();
    return;
  }
  // No close button of its own: these dialogs close on a backdrop click.
  target.click();
}

export function installEscapeClose() {
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return;
    const target = topMost();
    if (!target) return;
    if (document.querySelector(POPOVER)) return;
    window.setTimeout(() => {
      if (!target.isConnected || topMost() !== target) return;
      close(target);
    }, 0);
  });
}
