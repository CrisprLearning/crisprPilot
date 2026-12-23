import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from './Icon';
import './Select.css';

/**
 * Drop-in replacement for a native <select>, in the standard dropdown style
 * (the FilterDropdown look: see "All Types" on the Catalog page).
 *
 * It takes the same JSX a native select does, so call sites stay unchanged:
 *
 *   <Select value={v} onChange={(e) => setV(e.target.value)}>
 *     <option value="">All</option>
 *     <optgroup label="Group"><option value="a">A</option></optgroup>
 *   </Select>
 *
 * - onChange receives `{ target: { value, name, id } }`; value is a string,
 *   as it is from a native select.
 * - The trigger is the only element rendered in place (the menu is a fixed
 *   panel in a portal), so it sits exactly where the <select> sat. That keeps
 *   floating-label fields working and lets the menu escape scrolling modals.
 * - `className="float-control"` keeps the floating-label field chrome; any
 *   other class becomes a `ui-select--<class>` hook (e.g. the compact
 *   `page-size-select`). Only layout properties of `style` are applied.
 * - `tone` is written to `data-tone` on the trigger, for variants that
 *   colour themselves by the current value (the leads table pills).
 * - `renderOption(option, inTrigger)` draws an option with more than its text,
 *   e.g. a flag; the option's text still names and searches it.
 * - In a row (filter bar, toolbar, pagination) the trigger sizes to content;
 *   anywhere else (a form field) it fills its container.
 */

const LAYOUT_STYLE_KEYS = [
  'width', 'minWidth', 'maxWidth', 'flex', 'flexGrow', 'flexShrink', 'flexBasis',
  'margin', 'marginTop', 'marginRight', 'marginBottom', 'marginLeft',
  'gridColumn', 'gridArea', 'alignSelf', 'justifySelf', 'order',
];

function textOf(node) {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (React.isValidElement(node)) return textOf(node.props.children);
  return '';
}

// Flatten <option>/<optgroup> children (through arrays and fragments) into rows.
function readOptions(children, group, out = []) {
  React.Children.forEach(children, (child) => {
    if (!React.isValidElement(child)) return;
    if (child.type === React.Fragment) {
      readOptions(child.props.children, group, out);
    } else if (child.type === 'optgroup') {
      readOptions(child.props.children, child.props.label || '', out);
    } else if (child.type === 'option') {
      const label = textOf(child.props.children);
      const value = child.props.value === undefined || child.props.value === null ? label : String(child.props.value);
      out.push({ value, label, group, disabled: Boolean(child.props.disabled), hidden: Boolean(child.props.hidden) });
    }
  });
  return out;
}

export default function Select({
  value,
  defaultValue,
  onChange,
  children,
  className = '',
  style,
  disabled = false,
  name,
  id,
  title,
  placeholder,
  tone,
  renderOption,
  'aria-label': ariaLabel,
}) {
  const controlled = value !== undefined;
  const [inner, setInner] = useState(defaultValue === undefined ? undefined : String(defaultValue));
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [query, setQuery] = useState('');
  const [rect, setRect] = useState(null);
  const [block, setBlock] = useState(false);
  const btnRef = useRef(null);
  const panelRef = useRef(null);
  const searchRef = useRef(null);

  const all = readOptions(children);
  const options = all.filter((o) => !o.hidden);
  // Like a native select, fall back to the first option when nothing matches.
  const raw = controlled ? value : inner;
  const currentValue = raw === undefined || raw === null ? undefined : String(raw);
  const current = all.find((o) => o.value === currentValue) || all[0];
  const isEmpty = !current || current.value === '';

  const showSearch = options.length >= 12;
  const q = query.trim().toLowerCase();
  const rows = q ? options.filter((o) => o.label.toLowerCase().includes(q)) : options;

  const classes = className.split(/\s+/).filter(Boolean);
  const isFloat = classes.includes('float-control');
  const hooks = classes.filter((c) => c !== 'float-control').map((c) => `ui-select--${c}`).join(' ');
  const layoutStyle = style
    ? Object.fromEntries(Object.entries(style).filter(([key]) => LAYOUT_STYLE_KEYS.includes(key)))
    : undefined;

  // A form field fills its container; a control in a row sizes to its content.
  useLayoutEffect(() => {
    const parent = btnRef.current?.parentElement;
    if (!parent) return;
    const cs = window.getComputedStyle(parent);
    const inRow = cs.display.includes('flex') && !cs.flexDirection.startsWith('column');
    setBlock(!inRow);
  }, []);

  function close(returnFocus) {
    setOpen(false);
    setQuery('');
    if (returnFocus) btnRef.current?.focus();
  }

  function openMenu() {
    if (disabled) return;
    const index = options.findIndex((o) => o.value === current?.value);
    setActive(index >= 0 ? index : 0);
    setOpen(true);
  }

  function choose(option) {
    if (option.disabled) return;
    if (!controlled) setInner(option.value);
    if (option.value !== current?.value || !controlled) {
      const target = { value: option.value, name, id };
      onChange?.({ target, currentTarget: target });
    }
    close(true);
  }

  function step(delta) {
    if (!rows.length) return;
    let next = active;
    for (let i = 0; i < rows.length; i += 1) {
      next = (next + delta + rows.length) % rows.length;
      if (!rows[next].disabled) break;
    }
    setActive(next);
  }

  function onKeyDown(e) {
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
        e.preventDefault();
        openMenu();
      }
      return;
    }
    if (e.key === 'ArrowDown') { e.preventDefault(); step(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); step(-1); }
    else if (e.key === 'Enter') { e.preventDefault(); if (rows[active]) choose(rows[active]); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); }
    else if (e.key === 'Tab') close(false);
  }

  // Close on outside press; keep the panel's own presses away from page-level
  // "click outside" handlers, which would otherwise treat the portal as outside.
  useEffect(() => {
    if (!open) return undefined;
    function onDown(e) {
      if (btnRef.current?.contains(e.target) || panelRef.current?.contains(e.target)) return;
      setOpen(false);
      setQuery('');
    }
    document.addEventListener('mousedown', onDown, true);
    return () => document.removeEventListener('mousedown', onDown, true);
  }, [open]);

  useEffect(() => {
    const panel = panelRef.current;
    if (!open || !panel) return undefined;
    const stop = (e) => e.stopPropagation();
    panel.addEventListener('mousedown', stop);
    return () => panel.removeEventListener('mousedown', stop);
  }, [open, rect]);

  // Follow the trigger while the menu is open: scrolling, resizing, and a
  // modal that is still animating into place all move it.
  useEffect(() => {
    if (!open) return undefined;
    let frame = 0;
    let last = '';
    const tick = () => {
      const r = btnRef.current?.getBoundingClientRect();
      if (r) {
        const key = `${r.left}|${r.top}|${r.width}|${r.height}`;
        if (key !== last) { last = key; setRect(r); }
      }
      frame = window.requestAnimationFrame(tick);
    };
    tick();
    if (showSearch) window.setTimeout(() => searchRef.current?.focus(), 0);
    return () => window.cancelAnimationFrame(frame);
  }, [open, showSearch]);

  useEffect(() => { setActive(0); }, [q]);

  useEffect(() => {
    if (open) panelRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [open, active, rect]);

  let panel = null;
  if (open && rect) {
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const openUp = spaceBelow < 200 && spaceAbove > spaceBelow;
    const maxHeight = Math.min(320, Math.max(140, openUp ? spaceAbove : spaceBelow));
    // Keep the panel on screen when the trigger sits near the right edge.
    const minWidth = Math.max(rect.width, 160);
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - minWidth - 8));
    let lastGroup = '';
    panel = createPortal(
      <div
        ref={panelRef}
        className="filter-dropdown-menu active ui-select-menu"
        style={{
          ...(openUp ? { bottom: window.innerHeight - rect.top + 6 } : { top: rect.bottom + 6 }),
          left,
          minWidth,
          maxHeight,
        }}
        onKeyDown={onKeyDown}
      >
        {showSearch && (
          <div className="ui-select-search">
            <Icon className="ti ti-search" />
            <input
              ref={searchRef}
              type="text"
              value={query}
              placeholder="Search…"
              aria-label="Search options"
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
        )}
        <div className="ui-select-list" role="listbox">
          {rows.length === 0 && <div className="ui-select-empty">No options</div>}
          {rows.map((option, index) => {
            const heading = option.group && option.group !== lastGroup ? option.group : '';
            lastGroup = option.group || '';
            return (
              <React.Fragment key={`${option.value}-${index}`}>
                {heading && <div className="filter-dropdown-group">{heading}</div>}
                <button
                  type="button"
                  role="option"
                  aria-selected={option.value === current?.value}
                  data-active={index === active}
                  disabled={option.disabled}
                  className={`filter-dropdown-item${option.value === current?.value ? ' active' : ''}${index === active ? ' is-focus' : ''}`}
                  onMouseEnter={() => setActive(index)}
                  onClick={() => choose(option)}
                >
                  {renderOption ? renderOption(option, false) : option.label || ' '}
                </button>
              </React.Fragment>
            );
          })}
        </div>
      </div>,
      document.body,
    );
  }

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        id={id}
        title={title}
        data-tone={tone}
        disabled={disabled}
        className={`ui-select ${isFloat ? 'sd-trigger float-control' : 'filter-dropdown-btn'}${hooks ? ` ${hooks}` : ''}${block ? ' is-block' : ''}${open ? ' open' : ''}${isEmpty ? ' is-empty' : ''}`}
        style={layoutStyle}
        onClick={() => (open ? close(false) : openMenu())}
        onKeyDown={onKeyDown}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <span className="filter-dropdown-label">{current ? (renderOption ? renderOption(current, true) : current.label) : placeholder || ' '}</span>
        <Icon className={`ti ti-angle-${open ? 'up' : 'down'}`} />
      </button>
      {panel}
    </>
  );
}
