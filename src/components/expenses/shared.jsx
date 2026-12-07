import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from '../Icon';
import HeaderActions from '../HeaderActions';
import { formatInstitute, timeZoneLabel } from '../../lib/instituteTime';

// Small pieces the tabs of Commerce → Expenses share.

/**
 * The actions of the open tab, drawn in the page header (the portal's standard
 * place for them) through the slot the page keeps there. One action is the
 * header's usual button, several fold into the round actions menu.
 */
export function TabHeaderActions({ slot, actions }) {
  return slot ? createPortal(<HeaderActions actions={actions} />, slot) : null;
}

/** A header action's label that still carries the action's test id. */
export function actionLabel(text, testId) {
  return <span data-testid={testId}>{text}</span>;
}

/**
 * A row's actions behind the table's usual three-dot button (the shared kebab
 * classes of the data tables), for a row with more than two of them. Falsy
 * entries are skipped, so a permission check can sit inline; with no action
 * left, `empty` is drawn instead.
 */
export function RowMenu({ label, actions, empty = null, testId }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const items = (actions || []).filter(Boolean);

  useEffect(() => {
    // The open menu's cell sits above the rows below it, as on the other data tables.
    const cell = rootRef.current?.closest('td');
    cell?.classList.toggle('cell-active-menu', open);
    if (!open) return undefined;
    function onDown(event) { if (rootRef.current && !rootRef.current.contains(event.target)) setOpen(false); }
    function onKey(event) { if (event.key === 'Escape') setOpen(false); }
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      cell?.classList.remove('cell-active-menu');
    };
  }, [open]);

  if (!items.length) return empty;

  return (
    <div className="kebab-menu-container" ref={rootRef}>
      <button type="button" className="kebab-button" aria-label={label} aria-haspopup="menu" aria-expanded={open} data-testid={testId} onClick={(event) => { event.stopPropagation(); setOpen((current) => !current); }}>
        <Icon className="ti ti-more-alt" />
      </button>
      <div className={`kebab-dropdown ${open ? 'active' : ''}`} role="menu">
        {items.map((action) => (
          <button key={action.key} type="button" role="menuitem" className={`kebab-dropdown-item ${action.danger ? 'danger-action' : ''}`} disabled={action.disabled} title={action.title} aria-label={action.ariaLabel} data-testid={action.testId} onClick={() => { setOpen(false); action.onSelect(); }}>
            <Icon className={`ti ${action.icon}`} />
            <span className="item-label">{action.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

export function StatCards({ items, loading = false }) {
  return (
    <div className="orders-stats-row crp-stats exp-stats">
      {items.map((item) => (
        <div key={item.label} className="stat-card" data-testid={item.testId}>
          <div className={`stat-icon ${item.tone}`}><Icon className={`ti ${item.icon}`} /></div>
          <div className="stat-info"><h3 className={item.negative ? 'exp-negative' : ''}>{loading ? '…' : item.value}</h3><p>{item.label}</p></div>
        </div>
      ))}
    </div>
  );
}

/** "Exported on 5 Dec 2026, 3:10 pm IST." (the institute's clock and zone) for the header lines of an Excel file. */
export function exportStamp() {
  return `Exported on ${formatInstitute(Date.now())} ${timeZoneLabel()}.`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** '2026-11' → 'Nov 2026'. */
export function monthLabel(month) {
  const [year, index] = String(month || '').split('-').map(Number);
  return year && index ? `${MONTHS[index - 1]} ${year}` : String(month || '');
}

export function LoadError({ title, message, onRetry }) {
  return (
    <div className="empty-state" role="alert">
      <Icon className="ti ti-alert" />
      <h4>{title}</h4>
      <p>{message}</p>
      <button type="button" className="legacy-btn legacy-btn-default" onClick={onRetry}><Icon className="ti ti-reload" /> Retry</button>
    </div>
  );
}

export function SkeletonRows({ rows = 5, columns }) {
  return (
    <tbody>
      {Array.from({ length: rows }).map((_, i) => (
        <tr key={`skel-${i}`}>{Array.from({ length: columns }).map((__, c) => <td key={c}><div className="orders-skeleton medium"><div className="orders-skeleton-shimmer" /></div></td>)}</tr>
      ))}
    </tbody>
  );
}
