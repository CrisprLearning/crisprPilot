import React, { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import Icon from './Icon';
import { FilterPopupContext } from './filterPopupContext';

/**
 * Standard inline search-bar filter dropdown.
 *
 * The single source of truth for the filter dropdowns that sit inline next to a
 * page's search bar (the design originally established on the Orders page).
 *
 * Props:
 *  - label:    fallback text shown on the button when nothing is selected.
 *  - value:    currently selected option value.
 *  - options:  array of either `{ value, label }` or grouped
 *              `{ group, options: [{ value, label }] }` entries.
 *  - onChange: called with the selected value.
 *  - maxHeight: optional CSS max-height for long menus (enables scroll).
 *  - align:    'left' (default) or 'right' menu alignment.
 *  - className / ariaLabel: optional passthroughs.
 */
export default function FilterDropdown({
  label,
  value,
  options = [],
  onChange,
  maxHeight,
  align = 'left',
  className = '',
  ariaLabel,
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const inPopup = useContext(FilterPopupContext);
  const [popupStyle, setPopupStyle] = useState(null);

  useEffect(() => {
    function handler(event) {
      if (ref.current && !ref.current.contains(event.target)) setOpen(false);
    }
    function onKey(event) {
      if (event.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', handler);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', handler);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  // Inside the More Filters popup the menu is placed against the window, so the
  // popup's edges do not cut it off; it opens upwards when there is no room below.
  useLayoutEffect(() => {
    if (!open || !inPopup) return undefined;
    function place() {
      const rect = ref.current.getBoundingClientRect();
      const below = window.innerHeight - rect.bottom - 20;
      const above = rect.top - 20;
      const up = below < 220 && above > below;
      setPopupStyle({
        position: 'fixed',
        left: rect.left,
        right: 'auto',
        width: rect.width,
        ...(up ? { top: 'auto', bottom: window.innerHeight - rect.top + 4 } : { top: rect.bottom + 4 }),
        maxHeight: Math.min(300, Math.max(140, up ? above : below)),
        overflowY: 'auto',
      });
    }
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, inPopup]);

  const flat = options.flatMap((option) => (option.group ? option.options : [option]));
  const current = flat.find((option) => option.value === value);
  const display = current ? current.label : label;
  const hasSelection = value !== undefined && value !== null && value !== '';

  function select(nextValue) {
    onChange(nextValue);
    setOpen(false);
  }

  function renderItem(option) {
    return (
      <button
        key={option.value}
        type="button"
        className={`filter-dropdown-item${option.value === value ? ' active' : ''}`}
        onClick={() => select(option.value)}
      >
        {option.label}
      </button>
    );
  }

  return (
    <div className={`filter-dropdown ${className}`.trim()} ref={ref}>
      <button
        type="button"
        className={`filter-dropdown-btn${open ? ' open' : ''}${hasSelection ? ' active' : ''}`}
        onClick={() => setOpen((current) => !current)}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <span className="filter-dropdown-label">{display}</span>
        <Icon className={`ti ti-angle-${open ? 'up' : 'down'}`} />
      </button>
      <div
        className={`filter-dropdown-menu${open ? ' active' : ''}${align === 'right' ? ' align-right' : ''}`}
        style={(inPopup && popupStyle) || (maxHeight ? { maxHeight, overflowY: 'auto' } : undefined)}
        role="listbox"
      >
        {options.map((option, index) =>
          option.group ? (
            <React.Fragment key={`group-${index}`}>
              <div className="filter-dropdown-group">{option.group}</div>
              {option.options.map(renderItem)}
            </React.Fragment>
          ) : (
            renderItem(option)
          ),
        )}
      </div>
    </div>
  );
}
