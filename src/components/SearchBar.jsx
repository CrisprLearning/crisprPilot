import React, { useRef } from 'react';
import Icon from './Icon';
import './SearchBar.css';

/**
 * The one search bar of the console: a magnifier, the text, and a cross on the
 * right that empties it.
 *
 *   <SearchBar value={search} onChange={setSearch} placeholder="Search by name or mobile..." />
 *
 * Searching is not filtering. A typed search never counts as an applied filter:
 * it does not bring up the filter bar's Clear button, and Clear leaves it alone.
 * The cross is what empties it.
 *
 * `onChange` is given the text itself, not the event. `className` and `style` go
 * on the box; any other prop (maxLength, disabled, data-testid, role…) on the input.
 * `busy` turns the magnifier into a spinner; `onClear` replaces onChange('') for the cross.
 */
export default function SearchBar({ value, onChange, placeholder = 'Search...', className = '', style, inputRef, onClear, busy = false, invalid = false, 'aria-label': ariaLabel, ...rest }) {
  const ownRef = useRef(null);
  const ref = inputRef || ownRef;
  return (
    <div className={`search-wrapper search-bar${rest.disabled ? ' is-disabled' : ''}${invalid ? ' is-invalid' : ''}${className ? ` ${className}` : ''}`} style={style}>
      <Icon className={`ti ${busy ? 'ti-reload co-spin' : 'ti-search'} search-bar-icon`} aria-hidden="true" />
      <input
        {...rest}
        ref={ref}
        type="text"
        aria-invalid={invalid || undefined}
        className="search-input"
        value={value}
        placeholder={placeholder}
        aria-label={ariaLabel || placeholder.replace(/(\.\.\.|…)$/, '')}
        onChange={(event) => onChange(event.target.value)}
      />
      {value && !rest.disabled ? (
        <button type="button" className="search-bar-clear" aria-label="Clear search" title="Clear search" onClick={() => { (onClear || onChange)(''); ref.current?.focus(); }}>
          <Icon className="ti ti-close" />
        </button>
      ) : null}
    </div>
  );
}
