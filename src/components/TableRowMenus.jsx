import { useEffect } from 'react';

/**
 * Keeps the open three-dot menu of a table row (`.kebab-dropdown.active` in a
 * cell) placed against the window: under its button, or above it near the
 * bottom of the screen. A table that scrolls sideways would otherwise cut the
 * menu off. A cell's own pop-up list gets the same with `data-row-popover`,
 * drawn right after its button. Mounted once in Layout; draws nothing. `ActionMenu`, and the menus
 * that already place themselves, are left alone.
 */
export default function TableRowMenus() {
  useEffect(() => {
    let frame = 0;
    let placed = null;

    const release = () => {
      if (placed) ['position', 'left', 'top', 'right', 'bottom'].forEach((name) => placed.style.removeProperty(name));
      placed = null;
    };

    const follow = () => {
      frame = 0;
      const menu = document.querySelector('td .kebab-dropdown.active, td [data-row-popover]');
      if (menu !== placed) release();
      if (!menu || (menu !== placed && menu.style.position === 'fixed')) return;
      const isList = menu.hasAttribute('data-row-popover');
      const button = (isList ? menu.previousElementSibling : menu.parentElement?.querySelector('.kebab-button'))?.getBoundingClientRect();
      if (!button) return;
      if (menu !== placed) {
        placed = menu;
        Object.assign(menu.style, { position: 'fixed', right: 'auto', bottom: 'auto', left: '0px', top: '0px' });
      }
      const box = menu.getBoundingClientRect();
      const below = button.bottom + 6 + box.height <= window.innerHeight - 8;
      const above = button.top - 6 - box.height >= 8;
      // With room neither below nor above, it opens beside the button.
      const right = below || above ? Math.min(button.right, window.innerWidth - 8) : button.left - 6;
      const left = Math.max(8, isList ? Math.min(button.left, window.innerWidth - 8 - box.width) : right - box.width);
      const top = below ? button.bottom + 6 : above ? button.top - 6 - box.height : Math.max(8, window.innerHeight - 8 - box.height);
      // Moved by the difference: inside a drawer that slides in, "fixed" is
      // measured from the drawer and not from the window.
      if (Math.abs(left - box.left) > 0.5 || Math.abs(top - box.top) > 0.5) {
        menu.style.left = `${parseFloat(menu.style.left) + left - box.left}px`;
        menu.style.top = `${parseFloat(menu.style.top) + top - box.top}px`;
      }
      frame = window.requestAnimationFrame(follow);
    };

    // A menu opens or closes on a click, and is drawn by the next frame.
    const check = () => { if (!frame) frame = window.requestAnimationFrame(follow); };
    window.addEventListener('click', check, true);
    return () => {
      window.removeEventListener('click', check, true);
      window.cancelAnimationFrame(frame);
      release();
    };
  }, []);

  return null;
}
