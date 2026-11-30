import React, { useEffect } from 'react';
import { ClockTime } from '../ui/Clock.jsx';
import { useStage } from '../ui/Stage.jsx';
import { startSiren, stopSiren } from '../lib/siren.js';

const SEVERITY = {
  info: { label: 'Notice', icon: 'i' },
  warning: { label: 'Warning', icon: '!' },
  critical: { label: 'Emergency', icon: '!' },
};

// Full-screen takeover while an alert is in force.
export default function AlertTakeover({ alert }) {
  const { screen } = useStage();
  const severity = SEVERITY[alert.severity] ? alert.severity : 'info';
  const meta = SEVERITY[severity];
  const audio = alert.audio_enabled === true;

  useEffect(() => {
    if (!audio) return undefined;
    startSiren(severity);
    return () => stopSiren();
  }, [audio, severity, alert.id]);

  const ticker = typeof alert.ticker === 'string' && alert.ticker.trim()
    ? alert.ticker.trim()
    : (alert.ticker === true ? [alert.title, alert.message].filter(Boolean).join(' — ') : '');

  return (
    <section className={`alert alert--${severity} ${ticker ? 'has-ticker' : ''}`} role="alert">
      <div className="alert__bg" aria-hidden />
      <div className="alert__frame" aria-hidden />
      <header className="alert__head">
        <div className="alert__badge"><span className="alert__icon" aria-hidden>{meta.icon}</span>{meta.label}</div>
        <div className="alert__clock"><ClockTime /></div>
      </header>
      <div className="alert__body">
        <h1 className={`alert__title ${String(alert.title || '').length > 36 ? 'is-long' : ''}`}>{alert.title}</h1>
        {alert.message && <p className={`alert__message ${String(alert.message).length > 160 ? 'is-long' : ''}`}>{alert.message}</p>}
      </div>
      <footer className="alert__foot">
        {ticker ? (
          <div className="ticker"><div className="ticker__track" style={{ '--ticker-seconds': `${Math.max(14, ticker.length * 0.22)}s` }}><span>{ticker}</span><span aria-hidden>{ticker}</span></div></div>
        ) : (
          <div className="alert__place">{[screen?.location_name, screen?.placement].filter(Boolean).join(' · ')}</div>
        )}
      </footer>
    </section>
  );
}
