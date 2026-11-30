import React from 'react';
import SlideFrame from '../ui/SlideFrame.jsx';
import PageDots from '../ui/PageDots.jsx';
import { useStage } from '../ui/Stage.jsx';
import { usePaged } from '../hooks/usePaged.js';
import { useNow } from '../hooks/useNow.js';
import { formatIsoDay } from '../lib/time.js';

// "9:00 AM" → minutes since midnight (NaN when it cannot be read).
function toMinutes(label) {
  const m = /^\s*(\d{1,2}):(\d{2})\s*([AP]M)?\s*$/i.exec(String(label || ''));
  if (!m) return NaN;
  let h = Number(m[1]) % 12;
  if (m[3] && m[3].toUpperCase() === 'PM') h += 12;
  if (!m[3]) h = Number(m[1]);
  return h * 60 + Number(m[2]);
}

function minutesNow(now, timeZone) {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone }).formatToParts(now);
    const get = (t) => Number(parts.find((p) => p.type === t)?.value);
    return get('hour') * 60 + get('minute');
  } catch {
    return NaN;
  }
}

function Day({ day, perPage, duration, nowMinutes }) {
  const entries = Array.isArray(day?.entries) ? day.entries : [];
  const { items, page, pages } = usePaged(entries, perPage, duration);
  const isToday = String(day?.label || '').toLowerCase() === 'today';
  return (
    <div className={`panel day ${isToday ? 'day--today' : ''}`}>
      <div className="day__head">
        <div className="day__label">{day?.label || ''}</div>
        <div className="day__date">{formatIsoDay(day?.date)}</div>
        <div className="day__count">{entries.length ? `${entries.length} ${entries.length === 1 ? 'session' : 'sessions'}` : ''}</div>
      </div>
      {entries.length === 0 ? (
        <div className="day__empty">No classes scheduled</div>
      ) : (
        <ul className="day__list" key={page}>
          {items.map((e, i) => {
            const start = Number.isFinite(e.start_min) ? e.start_min : toMinutes(e.start);
            const end = toMinutes(e.end);
            const done = isToday && Number.isFinite(end) && nowMinutes >= end;
            const on = isToday && Number.isFinite(start) && Number.isFinite(end) && nowMinutes >= start && nowMinutes < end;
            const type = String(e.type || '').toLowerCase();
            const batches = Array.isArray(e.batches) ? e.batches.filter(Boolean) : [];
            const meta = [e.instructor, e.venue].filter(Boolean).join(' · ');
            return (
              <li key={i} className={`slot ${done ? 'is-done' : ''} ${on ? 'is-now' : ''}`} style={{ '--i': i }}>
                <div className="slot__time">
                  <div className="slot__start tnum">{e.start}</div>
                  {e.end && <div className="slot__end tnum">{e.end}</div>}
                </div>
                <div className="slot__main">
                  <div className="slot__title">
                    {on && <span className="tag tag--now">Now</span>}
                    {type && type !== 'class' && <span className="tag">{type}</span>}
                    <span className="slot__name">{e.title}</span>
                  </div>
                  <div className="slot__meta">
                    {meta}
                    {batches.length > 0 && <span className="slot__batch">{meta ? ' · ' : ''}{batches[0]}{batches.length > 1 ? ` +${batches.length - 1}` : ''}</span>}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <PageDots page={page} pages={pages} />
    </div>
  );
}

export default function ClassSchedule({ item, data }) {
  const { portrait, timeZone } = useStage();
  const now = useNow(30_000);
  const nowMinutes = minutesNow(now, timeZone);
  const days = (Array.isArray(data.days) ? data.days : []).slice(0, 2);
  return (
    <SlideFrame tone="violet" eyebrow="Timetable" title={item.title || 'Class schedule'}>
      <div className="days">
        {days.map((d, i) => (
          <Day key={d?.date || i} day={d} perPage={portrait ? 6 : 5} duration={item.duration_seconds} nowMinutes={nowMinutes} />
        ))}
      </div>
    </SlideFrame>
  );
}
