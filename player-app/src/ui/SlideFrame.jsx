import React from 'react';
import { useStage } from './Stage.jsx';
import { ClockDate, ClockTime } from './Clock.jsx';

// Brand chrome shared by every data slide: a title block on top and a slim
// footer with the branch, the screen's placement and a clock.
export function ChromeBar() {
  const { screen } = useStage();
  const place = [screen?.location_name, screen?.placement].filter(Boolean);
  return (
    <footer className="chrome">
      <div className="chrome__place">
        <span className="chrome__mark" aria-hidden />
        <span className="chrome__branch">{place[0] || screen?.name || ''}</span>
        {place[1] && <span className="chrome__placement">{place[1]}</span>}
      </div>
      <div className="chrome__clock">
        <span className="chrome__date"><ClockDate short /></span>
        <span className="chrome__time"><ClockTime /></span>
      </div>
    </footer>
  );
}

export default function SlideFrame({ tone = 'sky', eyebrow, title, aside, children, className = '' }) {
  return (
    <section className={`slide tone-${tone} ${className}`}>
      <div className="slide__glow" aria-hidden />
      <header className="slide__head">
        <div className="slide__heading">
          {eyebrow && <div className="eyebrow">{eyebrow}</div>}
          {title && <h1 className="slide__title">{title}</h1>}
        </div>
        {aside && <div className="slide__aside">{aside}</div>}
      </header>
      <div className="slide__body">{children}</div>
      <ChromeBar />
    </section>
  );
}

export function EmptyState({ icon = '○', title, note }) {
  return (
    <div className="empty">
      <div className="empty__icon" aria-hidden>{icon}</div>
      <div className="empty__title">{title}</div>
      {note && <div className="empty__note">{note}</div>}
    </div>
  );
}
