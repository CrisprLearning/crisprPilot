import React, { useEffect, useRef, useState } from 'react';
import Icon from './Icon';
import './SelectDropdown.css';

/**
 * Standard single-select dropdown — the non-native replacement for <select>.
 *
 * Single-select sibling of MultiSelectDropdown: same trigger, same fixed
 * panel (so it escapes scrolling modal bodies) and same flip-up rule, minus
 * the checkboxes. Drops into a floating-label field by passing
 * `buttonClassName="float-control"` inside a `.float-field.float-always`.
 *
 * Props:
 *  - value / onChange(value): the selected option value ('' for none).
 *  - options: [{ value, label, meta? }] — `meta` is a muted second line.
 *  - placeholder: trigger text when nothing is selected.
 *  - searchable: show a filter box (defaults to on for 8+ options).
 *  - footerAction: { label, icon?, onClick } — a pinned row under the list,
 *    e.g. "+ Add Syllabus".
 *  - panelZIndex: lift the panel above a modal.
 *  - buttonClassName / ariaLabel / disabled: passthroughs.
 */
export default function SelectDropdown({
  value,
  onChange,
  options = [],
  placeholder = 'Select…',
  searchable,
  searchPlaceholder = 'Search…',
  footerAction,
  panelZIndex,
  buttonClassName = '',
  ariaLabel,
  disabled = false,
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [rect, setRect] = useState(null);
  const ref = useRef(null);
  const btnRef = useRef(null);
  const panelRef = useRef(null);
  const searchRef = useRef(null);
  const listId = useRef(`sd-list-${Math.random().toString(36).slice(2, 9)}`).current;

  const showSearch = searchable ?? options.length >= 8;
  const q = query.trim().toLowerCase();
  const filtered = q
    ? options.filter((o) => `${o.label} ${o.meta || ''}`.toLowerCase().includes(q))
    : options;
  // Rows the keyboard can land on: the options, then the footer action.
  const rowCount = filtered.length + (footerAction ? 1 : 0);
  const current = options.find((o) => o.value === value);

  function close(returnFocus) {
    setOpen(false);
    if (returnFocus) btnRef.current?.focus();
  }

  function openPanel() {
    if (disabled) return;
    const idx = filtered.findIndex((o) => o.value === value);
    setActive(idx >= 0 ? idx : 0);
    setOpen(true);
  }

  function choose(option) {
    onChange(option.value);
    close(true);
  }

  function runFooter() {
    close(false);
    footerAction.onClick();
  }

  function activate(index) {
    if (index < filtered.length) choose(filtered[index]);
    else if (footerAction) runFooter();
  }

  function onKeyDown(e) {
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openPanel();
      }
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (rowCount) setActive((a) => (a + 1) % rowCount);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (rowCount) setActive((a) => (a - 1 + rowCount) % rowCount);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (rowCount) activate(Math.min(active, rowCount - 1));
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close(true);
    } else if (e.key === 'Tab') {
      close(false);
    }
  }

  // Close on outside click.
  useEffect(() => {
    if (!open) return undefined;
    function onDown(e) {
      if (ref.current?.contains(e.target) || panelRef.current?.contains(e.target)) return;
      setOpen(false);
    }
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  // Track the trigger so the fixed panel follows it through scroll/resize.
  useEffect(() => {
    if (!open) return undefined;
    function update() {
      if (btnRef.current) setRect(btnRef.current.getBoundingClientRect());
    }
    update();
    setQuery('');
    if (showSearch) window.setTimeout(() => searchRef.current?.focus(), 0);
    window.addEventListener('scroll', update, true);
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update, true);
      window.removeEventListener('resize', update);
    };
  }, [open, showSearch]);

  // Typing a filter highlights the first match.
  useEffect(() => { setActive(0); }, [q]);

  // Keep the highlighted row in view.
  useEffect(() => {
    if (!open) return;
    panelRef.current?.querySelector(`[data-row="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [open, active]);

  const activeId = open && rowCount ? `${listId}-row-${Math.min(active, rowCount - 1)}` : undefined;

  return (
    <div ref={ref} className="sd" onKeyDown={onKeyDown}>
      <button
        ref={btnRef}
        type="button"
        className={`sd-trigger ${buttonClassName}${current ? '' : ' is-placeholder'}${open ? ' is-open' : ''}`}
        onClick={() => (open ? close(false) : openPanel())}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={!showSearch ? activeId : undefined}
      >
        <span className="sd-trigger-label">{current ? current.label : placeholder}</span>
        <Icon className="ti ti-angle-down sd-caret" />
      </button>

      {open && rect && (() => {
        // Flip above the trigger when there isn't room below (same rule as MultiSelectDropdown).
        const spaceBelow = window.innerHeight - rect.bottom - 16;
        const spaceAbove = rect.top - 16;
        const openUp = spaceBelow < 220 && spaceAbove > spaceBelow;
        const maxHeight = Math.min(340, Math.max(180, openUp ? spaceAbove : spaceBelow));
        return (
          <div
            ref={panelRef}
            className="sd-panel"
            style={{
              position: 'fixed',
              ...(openUp ? { bottom: window.innerHeight - rect.top + 4 } : { top: rect.bottom + 4 }),
              left: rect.left,
              width: rect.width,
              maxHeight,
              ...(panelZIndex ? { zIndex: panelZIndex } : null),
            }}
          >
            {showSearch && (
              <div className="sd-search">
                {query ? (
                  <button type="button" className="sd-search-clear" aria-label="Clear search" onClick={() => { setQuery(''); searchRef.current?.focus(); }}>
                    <Icon className="ti ti-close" />
                  </button>
                ) : (
                  <Icon className="ti ti-search" />
                )}
                <input
                  ref={searchRef}
                  type="text"
                  value={query}
                  placeholder={searchPlaceholder}
                  onChange={(e) => setQuery(e.target.value)}
                  role="combobox"
                  aria-expanded="true"
                  aria-controls={listId}
                  aria-activedescendant={activeId}
                />
              </div>
            )}

            <ul className="sd-options" id={listId} role="listbox">
              {filtered.length === 0 ? (
                <li className="sd-empty" role="presentation">
                  {q ? `No match for "${query.trim()}"` : 'No options available'}
                </li>
              ) : filtered.map((o, i) => {
                const selected = o.value === value;
                return (
                  <li
                    key={o.value}
                    id={`${listId}-row-${i}`}
                    data-row={i}
                    role="option"
                    aria-selected={selected}
                    className={`sd-option${selected ? ' is-selected' : ''}${i === active ? ' is-active' : ''}`}
                    onMouseEnter={() => setActive(i)}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => choose(o)}
                  >
                    <span className="sd-option-text">
                      <span className="sd-option-label">{o.label}</span>
                      {o.meta ? <span className="sd-option-meta">{o.meta}</span> : null}
                    </span>
                    {selected ? <Icon className="ti ti-check sd-option-check" /> : null}
                  </li>
                );
              })}
            </ul>

            {footerAction && (
              <button
                type="button"
                id={`${listId}-row-${filtered.length}`}
                data-row={filtered.length}
                className={`sd-footer-action${active === filtered.length ? ' is-active' : ''}`}
                onMouseEnter={() => setActive(filtered.length)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={runFooter}
              >
                <Icon className={`ti ${footerAction.icon || 'ti-plus'}`} /> {footerAction.label}
              </button>
            )}
          </div>
        );
      })()}
    </div>
  );
}
