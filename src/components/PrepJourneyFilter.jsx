import React, { useMemo } from 'react';
import FilterDropdown from './FilterDropdown';
import { NO_JOURNEY, journeyChoices } from '../lib/prepJourneys';
import { usePrepJourneys } from '../lib/usePrepJourneys';

/**
 * The prep journey filter that sits next to a page's search bar.
 *
 * Offers the configured journeys (current ones first, completed ones under
 * "Earlier"), plus any journey the rows on screen already use.
 *
 * Props:
 *  - value / onChange: '' (all), a journey key ("IAT:2027") or NO_JOURNEY.
 *  - usedKeys:   journey keys present in the rows, so one missing from the
 *                master list can still be picked.
 *  - onlyUsed:   offer just the journeys in `usedKeys` (a report over rows
 *                already loaded, where any other journey would be empty).
 *  - allowNone:  offer "No journey", for rows that carry none.
 *  - label:      text when nothing is picked.
 */
export default function PrepJourneyFilter({ value, onChange, usedKeys, onlyUsed = false, allowNone = false, label = 'All Prep Journeys', className = '', align }) {
  const master = usePrepJourneys();
  const options = useMemo(() => {
    const all = journeyChoices(master, usedKeys || []);
    const choices = onlyUsed ? all.filter((journey) => (usedKeys || []).includes(journey.key)) : all;
    const option = (journey) => ({ value: journey.key, label: journey.label });
    const current = choices.filter((journey) => journey.active).map(option);
    const earlier = choices.filter((journey) => !journey.active).map(option);
    return [
      { value: '', label },
      ...current,
      ...(allowNone ? [{ value: NO_JOURNEY, label: 'No journey' }] : []),
      ...(earlier.length ? [{ group: 'Earlier', options: earlier }] : []),
    ];
  }, [master, usedKeys, onlyUsed, allowNone, label]);

  return (
    <FilterDropdown
      label={label}
      ariaLabel="Prep journey"
      value={value}
      options={options}
      onChange={onChange}
      maxHeight="320px"
      align={align}
      className={className}
    />
  );
}

// The journey of a row as a small tag ("IAT 2027"); nothing when it has none.
export function PrepJourneyTag({ label, title = 'Prep journey' }) {
  return label ? <span className="prep-journey-tag" title={title}>{label}</span> : null;
}
