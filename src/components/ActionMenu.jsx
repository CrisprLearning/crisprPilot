import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from './Icon';

/**
 * A table row's actions behind the console's three-dot button: the standard
 * for the last column of every table, in pages, drawers and dialogs alike,
 * even when a row has a single action (PILOT_PORTAL_DESIGN_SYSTEM.md, "Row
 * actions"; styles in system.css §4).
 *
 *   <ActionMenu label={`Actions for ${row.name}`} items={[
 *     { icon: 'ti-pencil', label: 'Edit', onClick: () => edit(row) },
 *     canDelete && { icon: 'ti-trash', label: 'Delete', danger: true, onClick: () => remove(row) },
 *   ]} />
 *
 * Falsy items are skipped, so a permission check can sit inline; with none
 * left, `empty` is drawn instead. An item also takes `disabled`, `title`,
 * `testId` and `href` (opens in a new tab). `busy` shows that the row's action
 * is running. The menu is drawn on the body, so a scrolling table or a drawer
 * never clips it.
 */
export default function ActionMenu({ label = 'Row actions', items, empty = null, busy = false, disabled = false, testId }) {
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState(null);
  const buttonRef = useRef(null);
  const menuRef = useRef(null);
  const shown = (items || []).filter(Boolean);

  // Placed under the button (above it near the bottom of the screen), and kept
  // there while a drawer is still sliding in or the rows below it load.
  useLayoutEffect(() => {
    if (!open) { setPlace(null); return undefined; }
    let frame = 0;
    let last = '';
    const follow = () => {
      if (buttonRef.current && menuRef.current) {
        const button = buttonRef.current.getBoundingClientRect();
        const { width, height } = menuRef.current.getBoundingClientRect();
        const below = button.bottom + 6 + height <= window.innerHeight - 8;
        const above = button.top - 6 - height >= 8;
        // With room neither below nor above, it opens beside the button.
        const right = below || above ? Math.min(button.right, window.innerWidth - 8) : button.left - 6;
        const left = Math.max(8, right - width);
        const top = below ? button.bottom + 6 : above ? button.top - 6 - height : Math.max(8, window.innerHeight - 8 - height);
        if (`${left}|${top}` !== last) { last = `${left}|${top}`; setPlace({ left, top }); }
      }
      frame = window.requestAnimationFrame(follow);
    };
    follow();
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const menu = menuRef.current;
    const close = () => setOpen(false);
    const onDown = (event) => {
      if (!buttonRef.current?.contains(event.target) && !menu?.contains(event.target)) close();
    };
    const onKey = (event) => {
      // Escape closes this menu only, never the drawer it is in.
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        close();
        buttonRef.current?.focus();
      } else if (event.key === 'Tab') {
        close();
        buttonRef.current?.focus();
      } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const choices = [...(menu?.querySelectorAll('.action-menu-item:not(:disabled)') || [])];
        if (!choices.length) return;
        const at = choices.indexOf(document.activeElement);
        const step = event.key === 'ArrowDown' ? 1 : -1;
        choices[at < 0 ? (step > 0 ? 0 : choices.length - 1) : (at + step + choices.length) % choices.length].focus();
      }
    };
    // Presses inside the menu are not "outside clicks" to the page or drawer below.
    const keep = (event) => event.stopPropagation();
    menu?.addEventListener('mousedown', keep);
    document.addEventListener('mousedown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      menu?.removeEventListener('mousedown', keep);
      document.removeEventListener('mousedown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [open]);

  if (!shown.length) return empty;

  const pick = (item) => {
    setOpen(false);
    buttonRef.current?.focus({ preventScroll: true });
    item.onClick?.();
  };

  return (
    // The row itself is often clickable; the menu's clicks are not the row's.
    <span className="action-menu" onClick={(event) => event.stopPropagation()}>
      <button
        ref={buttonRef}
        type="button"
        className={`action-menu-button ${open ? 'is-open' : ''}`}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-busy={busy || undefined}
        disabled={disabled || busy}
        data-testid={testId}
        onClick={() => setOpen((current) => !current)}
      >
        <Icon className={busy ? 'ti ti-reload action-menu-spin' : 'ti ti-more-alt'} />
      </button>
      {open && createPortal(
        <div ref={menuRef} className="action-menu-list" role="menu" aria-label={label} data-popover-open style={place || { visibility: 'hidden', top: 0, left: 0 }}>
          {shown.map((item) => {
            const props = {
              role: 'menuitem',
              className: `action-menu-item ${item.danger ? 'is-danger' : ''}`,
              title: item.title,
              'data-testid': item.testId,
            };
            const body = (
              <>
                {typeof item.icon === 'string' ? <Icon className={`ti ${item.icon}`} /> : item.icon}
                <span>{item.label}</span>
              </>
            );
            return item.href
              ? <a key={item.key || item.label} {...props} href={item.href} target="_blank" rel="noopener noreferrer" onClick={() => setOpen(false)}>{body}</a>
              : <button key={item.key || item.label} type="button" {...props} disabled={item.disabled} onClick={() => pick(item)}>{body}</button>;
          })}
        </div>,
        document.body,
      )}
    </span>
  );
}
