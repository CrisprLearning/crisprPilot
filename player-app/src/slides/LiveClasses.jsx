import React from 'react';
import SlideFrame, { EmptyState } from '../ui/SlideFrame.jsx';
import PageDots from '../ui/PageDots.jsx';
import { useStage } from '../ui/Stage.jsx';
import { usePaged } from '../hooks/usePaged.js';

export default function LiveClasses({ item, data }) {
  const { portrait } = useStage();
  const classes = Array.isArray(data.classes) ? data.classes : [];
  const liveCount = Number.isFinite(Number(data.live_count))
    ? Number(data.live_count)
    : classes.filter((c) => c.status === 'live').length;
  const { items, page, pages } = usePaged(classes, portrait ? 8 : 5, item.duration_seconds);

  const aside = classes.length > 0 && (
    <div className={`pill ${liveCount > 0 ? 'pill--live' : ''}`}>
      {liveCount > 0 && <span className="pulse-dot" aria-hidden />}
      {liveCount > 0 ? `${liveCount} live now` : `${classes.length} coming up`}
    </div>
  );

  return (
    <SlideFrame tone="rose" eyebrow="Online classes" title={item.title || 'Live classes'} aside={aside}>
      {classes.length === 0 ? (
        <EmptyState icon="◉" title="No live classes right now" note="Upcoming sessions will appear here as soon as they are scheduled." />
      ) : (
        <>
          <ul className="rows" key={page}>
            {items.map((c, i) => {
              const live = c.status === 'live';
              const batches = Array.isArray(c.batches) ? c.batches.filter(Boolean) : [];
              return (
                <li key={c.id || i} className={`row live-row ${live ? 'is-live' : ''}`} style={{ '--i': i }}>
                  <div className={`status ${live ? 'status--live' : 'status--upcoming'}`}>
                    {live && <span className="pulse-dot" aria-hidden />}
                    {live ? 'Live' : 'Upcoming'}
                  </div>
                  <div className="row__main">
                    <div className="row__title">{c.title}</div>
                    <div className="row__sub">
                      {c.host && <span>{c.host}</span>}
                      {batches.length > 0 && <span className="row__chips">{batches.slice(0, 2).join(' · ')}{batches.length > 2 ? ` +${batches.length - 2}` : ''}</span>}
                    </div>
                  </div>
                  <div className="row__time">
                    <div className="row__time-main tnum">{c.start_time}</div>
                    {c.duration_minutes ? <div className="row__time-sub">{c.duration_minutes} min</div> : null}
                  </div>
                </li>
              );
            })}
          </ul>
          <PageDots page={page} pages={pages} />
        </>
      )}
    </SlideFrame>
  );
}
