import React from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';
import { setThemeChoice, useThemeChoice } from '../lib/theme';

const OPTIONS = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'system', label: 'Auto', icon: Monitor, title: 'Follow this device' },
];

/** Light / Dark / Auto, shown in the sidebar's profile menu. */
export default function ThemeSwitch() {
  const choice = useThemeChoice();
  return (
    <div className="theme-switch" role="radiogroup" aria-label="Colour theme">
      {OPTIONS.map(({ value, label, icon: Glyph, title }) => (
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={choice === value}
          title={title}
          className={`theme-switch-option${choice === value ? ' is-active' : ''}`}
          onClick={() => setThemeChoice(value)}
        >
          <Glyph size={14} strokeWidth={2} aria-hidden="true" />
          <span>{label}</span>
        </button>
      ))}
    </div>
  );
}
