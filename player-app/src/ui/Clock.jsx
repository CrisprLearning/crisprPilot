import React from 'react';
import { useNow } from '../hooks/useNow.js';
import { formatDate, formatShortDate, formatTime } from '../lib/time.js';
import { useStage } from './Stage.jsx';

// Time and date in the SCREEN's time zone (never the device's).
export function ClockTime() {
  const { timeZone } = useStage();
  const now = useNow(1000);
  return <span className="tnum">{formatTime(now, timeZone)}</span>;
}

export function ClockDate({ short = false }) {
  const { timeZone } = useStage();
  const now = useNow(30_000);
  return <span>{short ? formatShortDate(now, timeZone) : formatDate(now, timeZone)}</span>;
}
