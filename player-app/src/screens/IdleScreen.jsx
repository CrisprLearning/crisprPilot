import React from 'react';
import { ClockDate, ClockTime } from '../ui/Clock.jsx';
import { useStage } from '../ui/Stage.jsx';

// Nothing is scheduled for this screen right now: a calm branded holding
// screen, not an error.
export default function IdleScreen({ note = 'Nothing is scheduled right now' }) {
  const { screen } = useStage();
  return (
    <section className="idle">
      <div className="idle__glow" aria-hidden />
      <div className="idle__top">
        <span className="chrome__mark" aria-hidden />
        <span>{screen?.location_name || ''}</span>
      </div>
      <div className="idle__centre">
        <div className="idle__time"><ClockTime /></div>
        <div className="idle__date"><ClockDate /></div>
      </div>
      <div className="idle__bottom">
        <div className="idle__name">{[screen?.name, screen?.placement].filter(Boolean).join(' · ')}</div>
        <div className="idle__note">{note}</div>
      </div>
    </section>
  );
}

// Before the first payload has ever arrived on this device.
export function ConnectingScreen({ screenCode, offline }) {
  return (
    <section className="idle idle--connecting">
      <div className="idle__glow" aria-hidden />
      <div className="idle__centre">
        <div className="spinner" aria-hidden />
        <div className="idle__date">{offline ? 'Waiting for the network…' : 'Connecting…'}</div>
        <div className="idle__note">Screen {screenCode}{offline ? ' · trying again shortly' : ''}</div>
      </div>
    </section>
  );
}
