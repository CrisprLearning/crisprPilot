import React from 'react';
import SlideFrame, { EmptyState } from '../ui/SlideFrame.jsx';
import PageDots from '../ui/PageDots.jsx';
import { useStage } from '../ui/Stage.jsx';
import { usePaged } from '../hooks/usePaged.js';

const clampPct = (n) => Math.min(100, Math.max(0, Number(n) || 0));

function Ring({ percent }) {
  const r = 86;
  const c = 2 * Math.PI * r;
  return (
    <div className="ring">
      <svg viewBox="0 0 200 200" aria-hidden>
        <defs>
          <linearGradient id="ring-grad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" style={{ stopColor: 'var(--tone)' }} />
            <stop offset="100%" style={{ stopColor: 'var(--tone-2)' }} />
          </linearGradient>
        </defs>
        <circle className="ring__track" cx="100" cy="100" r={r} />
        <circle
          className="ring__value" cx="100" cy="100" r={r}
          stroke="url(#ring-grad)"
          strokeDasharray={c}
          style={{ '--ring-len': c, '--ring-off': c * (1 - clampPct(percent) / 100) }}
        />
      </svg>
      <div className="ring__label">
        <div className="ring__num tnum">{Math.round(clampPct(percent))}<span>%</span></div>
        <div className="ring__cap">present</div>
      </div>
    </div>
  );
}

export default function Attendance({ item, data }) {
  const { portrait } = useStage();
  const total = Number(data.total) || 0;
  const batches = Array.isArray(data.batches) ? data.batches : [];
  const { items, page, pages } = usePaged(batches, portrait ? 7 : 5, item.duration_seconds);
  const aside = data.as_of && <div className="pill">As of {data.as_of}</div>;

  return (
    <SlideFrame tone="emerald" eyebrow="Attendance" title={item.title || "Today's attendance"} aside={aside}>
      {total === 0 ? (
        <EmptyState icon="✓" title="Attendance has not been marked yet" note="Today's numbers will appear here once the first batch is marked." />
      ) : (
        <div className="attendance">
          <div className="attendance__summary">
            <Ring percent={data.percent} />
            <div className="stats">
              <div className="stat stat--good"><div className="stat__num tnum">{Number(data.present) || 0}</div><div className="stat__cap">Present</div></div>
              <div className="stat stat--bad"><div className="stat__num tnum">{Number(data.absent) || 0}</div><div className="stat__cap">Absent</div></div>
              <div className="stat"><div className="stat__num tnum">{total}</div><div className="stat__cap">Students</div></div>
            </div>
          </div>
          <div className="panel attendance__batches">
            <div className="panel__title">By batch</div>
            {batches.length === 0 ? (
              <div className="day__empty">No batch breakdown available</div>
            ) : (
              <ul className="bars" key={page}>
                {items.map((b, i) => (
                  <li key={b.name || i} className="bar" style={{ '--i': i }}>
                    <div className="bar__top">
                      <span className="bar__name">{b.name}</span>
                      <span className="bar__count tnum">{Number(b.present) || 0}/{Number(b.total) || 0}</span>
                      <span className="bar__pct tnum">{Math.round(clampPct(b.percent))}%</span>
                    </div>
                    <div className="bar__track"><div className="bar__fill" style={{ '--pct': `${clampPct(b.percent)}%` }} /></div>
                  </li>
                ))}
              </ul>
            )}
            <PageDots page={page} pages={pages} />
          </div>
        </div>
      )}
    </SlideFrame>
  );
}
