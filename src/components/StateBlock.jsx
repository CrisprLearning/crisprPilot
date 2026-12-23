import React from 'react';
import Icon from './Icon';

/**
 * The console's one "nothing here" / "could not load" block. Its look lives in
 * styles/system.css, section 4, which also covers the older empty-state class
 * names, so a page can use either.
 *
 *   <StateBlock icon="ti-calendar" title="No schedules yet">Create one…</StateBlock>
 *   <StateBlock error title="Could not load schedules" onRetry={load}>{message}</StateBlock>
 *
 * A failed load must use `error`: never show it as an empty list.
 * `compact` is for panels, drawers and side lists. `action` is an optional button.
 */
export default function StateBlock({ icon, title, children, error = false, onRetry, action, compact = false }) {
  return (
    <div className={`empty-state${compact ? ' compact' : ''}`} role={error ? 'alert' : undefined}>
      <Icon className={`ti ${icon || (error ? 'ti-alert' : 'ti-info-alt')}`} />
      {title ? <h3>{title}</h3> : null}
      {children ? <p>{children}</p> : null}
      {onRetry ? (
        <button type="button" onClick={() => onRetry()}><Icon className="ti ti-reload" /> Retry</button>
      ) : null}
      {action}
    </div>
  );
}
