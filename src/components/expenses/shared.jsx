import React from 'react';
import { createPortal } from 'react-dom';
import ActionMenu from '../ActionMenu';
import Icon from '../Icon';
import { tilesLoading } from '../SummaryTile';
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

/** The standard row menu (components/ActionMenu.jsx), for actions given as `{ key, icon, label, onSelect }`. */
export function RowMenu({ actions, ...rest }) {
  return <ActionMenu {...rest} items={(actions || []).filter(Boolean).map(({ onSelect, ...action }) => ({ ...action, onClick: onSelect }))} />;
}

export function StatCards({ items, loading = false }) {
  return (
    <div className="orders-stats-row crp-stats exp-stats" {...tilesLoading(loading)}>
      {items.map((item) => (
        <div key={item.label} className="stat-card" data-testid={item.testId}>
          <div className={`stat-icon ${item.tone}`}><Icon className={`ti ${item.icon}`} /></div>
          <div className="stat-info"><h3 className={item.negative ? 'exp-negative' : ''}>{loading ? '—' : item.value}</h3><p>{item.label}</p></div>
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
