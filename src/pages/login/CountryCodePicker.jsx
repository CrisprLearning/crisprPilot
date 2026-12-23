import React, { useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { LOGIN_COUNTRIES } from './loginIdentifier';

// Flags are drawn here rather than typed as emoji: Windows shows a flag emoji
// as two letters.
const FLAGS = {
  IN: (
    <svg viewBox="0 0 24 16" aria-hidden="true">
      <rect width="24" height="16" fill="#fff" />
      <rect width="24" height="5.34" fill="#ff9933" />
      <rect y="10.66" width="24" height="5.34" fill="var(--green-55)" />
      <circle cx="12" cy="8" r="2" fill="none" stroke="var(--blue-27)" strokeWidth="0.55" />
      <circle cx="12" cy="8" r="0.45" fill="var(--blue-27)" />
    </svg>
  ),
};

function Flag({ iso }) {
  return <span className="pl-flag">{FLAGS[iso] ?? null}</span>;
}

// Country code of a mobile number: a button showing the flag and dialling
// code that opens the list of supported countries.
export default function CountryCodePicker({ value, onChange, disabled = false }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const listId = useId();

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false);
    };
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div className="pl-country" ref={rootRef}>
      <button
        type="button"
        className="pl-country-btn"
        onClick={() => setOpen((v) => !v)}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={`Country code: ${value.name} ${value.dialCode}`}
      >
        <Flag iso={value.iso} />
        <span>{value.dialCode}</span>
        <ChevronDown className="pl-country-caret" aria-hidden="true" strokeWidth={2} />
      </button>

      {open && (
        <ul className="pl-country-list" id={listId} role="listbox" aria-label="Country code">
          {LOGIN_COUNTRIES.map((country) => {
            const selected = country.iso === value.iso;
            return (
              <li key={country.iso} role="option" aria-selected={selected}>
                <button
                  type="button"
                  className="pl-country-option"
                  onClick={() => {
                    onChange(country);
                    setOpen(false);
                  }}
                >
                  <Flag iso={country.iso} />
                  <span className="pl-country-name">{country.name}</span>
                  <span className="pl-country-code">{country.dialCode}</span>
                  {selected && <Check className="pl-country-check" aria-hidden="true" strokeWidth={2.4} />}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
