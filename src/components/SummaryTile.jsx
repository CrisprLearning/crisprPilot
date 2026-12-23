import React from 'react';
import Icon from './Icon';

/**
 * The console's summary tiles: the row of figures under a page header
 * (PILOT_PORTAL_DESIGN_SYSTEM.md, "Summary tile"; styles in system.css §3).
 *
 *   <SummaryTiles>
 *     <SummaryTile icon="ti-check" tone="green" value={12} label="Paid" />
 *   </SummaryTiles>
 *
 * With `onClick` a tile is a filter shortcut and `active` outlines it; inside
 * a row with role="tablist" pass `tab` so it is announced as a tab.
 *
 * While the figures load, the row shimmers (system.css §3b): pass `loading` to
 * `SummaryTiles`, or spread `tilesLoading(loading)` on a row of other tiles.
 * `TileSkeletons` stands in for a row that is not there until its data is.
 * A failed load is not loading: show "—".
 */
export const tilesLoading = (loading) => (loading ? { 'data-tiles-loading': '', 'aria-busy': true } : {});

export function SummaryTiles({ children, className = '', loading = false, ...rest }) {
  const count = React.Children.toArray(children).length;
  return <div className={`summary-tiles ${className}`} style={{ '--tiles': count }} {...rest} {...tilesLoading(loading)}>{children}</div>;
}

export function SummaryTile({ icon, tone = 'teal', value, label, sub, onClick, active = false, tab = false, title }) {
  const body = (
    <>
      <span className={`summary-tile-icon is-${tone}`}>{icon ? <Icon className={`ti ${icon}`} /> : null}</span>
      <span className="summary-tile-text">
        <span className="summary-tile-value">{value}</span>
        <span className="summary-tile-label">{label}</span>
        {sub ? <span className="summary-tile-sub">{sub}</span> : null}
      </span>
    </>
  );
  if (!onClick) return <div className="summary-tile" title={title}>{body}</div>;
  const state = tab ? { role: 'tab', 'aria-selected': active } : { 'aria-pressed': active };
  return <button type="button" className={`summary-tile ${active ? 'is-active' : ''}`} title={title} onClick={onClick} {...state}>{body}</button>;
}

export function TileSkeletons({ count = 4, columns = count }) {
  return (
    <SummaryTiles loading role="status" aria-label="Loading" style={{ '--tiles': columns }}>
      {Array.from({ length: count }, (_, i) => <SummaryTile key={i} value="—" label="Loading" />)}
    </SummaryTiles>
  );
}
