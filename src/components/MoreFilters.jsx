import React, { useEffect, useRef, useState } from 'react';
import { DateRangePicker } from './DatePicker';
import { createPortal } from 'react-dom';
import Icon from './Icon';
import { FilterPopupContext } from './filterPopupContext';
import './MoreFilters.css';

/**
 * The last control of a crowded filter bar: a "More Filters" button that opens
 * the page's less-used filters in a popup.
 *
 * A filter bar shows the search box, at most two filters, then this. Filters in
 * the popup are the page's own controls and apply as soon as they are changed,
 * the same as the ones in the bar.
 *
 *   <MoreFilters active={[method, from || to]} onClear={clearAll}>
 *     <FilterField label="Payment mode"><FilterDropdown … /></FilterField>
 *     <FilterDateRange label="Order date" from={from} to={to} onFrom={setFrom} onTo={setTo} />
 *   </MoreFilters>
 *
 * Props:
 *  - active:  one entry per filter in the popup, truthy when it is set. The
 *             count is shown on the button, so a hidden filter is never a surprise.
 *  - onClear: resets the page's filters (the same function as the bar's Clear).
 *  - note:    a problem with the filters, e.g. "From" after "To".
 */
export default function MoreFilters({ active = [], onClear, note, children }) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef(null);
  const dialogRef = useRef(null);
  const wasOpen = useRef(false);
  const count = active.filter(Boolean).length;

  useEffect(() => {
    if (open) dialogRef.current?.focus();
    else if (wasOpen.current) buttonRef.current?.focus();
    wasOpen.current = open;
  }, [open]);

  return (
    <div className="filter-dropdown more-filters">
      <button
        ref={buttonRef}
        type="button"
        className={`filter-dropdown-btn${count ? ' active' : ''}`}
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={count ? `More Filters, ${count} applied` : 'More Filters'}
      >
        <span className="filter-dropdown-label">More Filters</span>
        {count ? <span className="more-filters-count">{count}</span> : <Icon className="ti ti-filter" />}
      </button>
      {open ? createPortal(
        <div className="legacy-modal-backdrop active" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setOpen(false); }}>
          <div className="legacy-modal-dialog more-filters-dialog" role="dialog" aria-modal="true" aria-label="More Filters" tabIndex={-1} ref={dialogRef}>
            <div className="legacy-modal-header">
              <h3><Icon className="ti ti-filter" /> More Filters</h3>
              <button type="button" className="legacy-modal-close" onClick={() => setOpen(false)} aria-label="Close"><Icon className="ti ti-close" /></button>
            </div>
            <div className="legacy-modal-body">
              <FilterPopupContext.Provider value>
                <div className="more-filters-grid">{children}</div>
              </FilterPopupContext.Provider>
              {note ? <p className="more-filters-note" role="alert"><Icon className="ti ti-alert" /> {note}</p> : null}
            </div>
            <div className="legacy-modal-footer">
              {onClear ? <button type="button" className="legacy-btn legacy-btn-default" onClick={onClear}><Icon className="ti ti-close" /> Clear All</button> : null}
              <button type="button" className="legacy-btn legacy-btn-primary" onClick={() => setOpen(false)}><Icon className="ti ti-check" /> Done</button>
            </div>
          </div>
        </div>,
        document.body,
      ) : null}
    </div>
  );
}

/** One labelled filter in the popup. `wide` takes the full width. */
export function FilterField({ label, wide = false, children }) {
  return (
    <div className={`more-filters-field${wide ? ' is-wide' : ''}`} role="group" aria-label={label}>
      <span className="more-filters-label">{label}</span>
      {children}
    </div>
  );
}

/** A From / To pair in the popup: one button, quick choices and a calendar. Either end may be left open. */
export function FilterDateRange({ label, from, to, onFrom, onTo }) {
  return (
    <FilterField label={label} wide>
      <DateRangePicker block from={from} to={to} aria-label={label}
        onChange={(range) => { if (range.from !== from) onFrom(range.from); if (range.to !== to) onTo(range.to); }} />
    </FilterField>
  );
}
