import React, { useEffect, useRef, useState } from 'react';
import Icon from './Icon';
import './HeaderActions.css';

/**
 * A page header's actions behind one round button. The actions drop down one
 * after the other on hover, on click (touch) and on keyboard focus, and the
 * menu closes on Escape, on a click outside or once an action is picked.
 *
 *   <HeaderActions actions={[
 *     canEdit && { key: 'add', icon: 'ti-plus', label: 'Add Asset', onSelect: openForm },
 *     { key: 'refresh', icon: 'ti-reload', label: 'Refresh', disabled: loading, onSelect: reload },
 *   ]} />
 *
 * Falsy entries are skipped, so a permission check can sit inline. Each action
 * takes an optional `note` (a second line) and `disabled`. A single action is
 * drawn as a plain button, and with no actions left nothing is drawn.
 */
export default function HeaderActions({ actions, label = 'Actions' }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const closeTimer = useRef(0);
  const pinned = useRef(false); // opened by a click: stays until dismissed
  const items = (actions || []).filter(Boolean);

  const hoverOpen = () => { window.clearTimeout(closeTimer.current); setOpen(true); };
  // A short grace period, so crossing the gap to the menu does not close it.
  const hoverClose = () => { if (!pinned.current) closeTimer.current = window.setTimeout(() => setOpen(false), 180); };
  const dismiss = () => { pinned.current = false; setOpen(false); };

  useEffect(() => () => window.clearTimeout(closeTimer.current), []);

  useEffect(() => {
    if (!open) return undefined;
    function onDown(event) {
      if (rootRef.current && !rootRef.current.contains(event.target)) dismiss();
    }
    function onKey(event) {
      if (event.key !== 'Escape') return;
      dismiss();
      rootRef.current?.querySelector('.ha-fab')?.focus();
    }
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (!items.length) return null;

  // One action needs no menu: it is drawn as the header's usual button.
  if (items.length === 1) {
    const only = items[0];
    return (
      <button type="button" className="ha-single" disabled={only.disabled} title={only.title || only.note} onClick={only.onSelect}>
        <Icon className={only.icon.startsWith('fa-') ? `fa ${only.icon}` : `ti ${only.icon}`} /> {only.label}
      </button>
    );
  }

  return (
    <div
      className={`ha-root ${open ? 'is-open' : ''}`}
      ref={rootRef}
      onMouseEnter={hoverOpen}
      onMouseLeave={hoverClose}
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) dismiss(); }}
    >
      <button
        type="button"
        className="ha-fab"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          window.clearTimeout(closeTimer.current);
          // A first click keeps a hover-opened menu open; a second one closes it.
          if (pinned.current) dismiss();
          else { pinned.current = true; setOpen(true); }
        }}
      >
        <Icon className="ti ti-more-alt" />
      </button>
      <div className="ha-menu" role="menu" aria-hidden={!open}>
        {items.map((action, index) => (
          <button
            key={action.key}
            type="button"
            role="menuitem"
            className="ha-item"
            style={{ '--ha-i': index }}
            disabled={action.disabled}
            title={action.title}
            tabIndex={open ? 0 : -1}
            onClick={() => { dismiss(); action.onSelect(); }}
          >
            <span className="ha-icon"><Icon className={action.icon.startsWith('fa-') ? `fa ${action.icon}` : `ti ${action.icon}`} /></span>
            <span className="ha-text">
              <strong>{action.label}</strong>
              {action.note ? <small>{action.note}</small> : null}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
