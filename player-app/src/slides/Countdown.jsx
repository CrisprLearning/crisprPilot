import React from 'react';
import SlideFrame from '../ui/SlideFrame.jsx';
import { useStage } from '../ui/Stage.jsx';
import { useNow } from '../hooks/useNow.js';
import { formatDate, parseInZone } from '../lib/time.js';

export default function Countdown({ item, data }) {
  const { timeZone } = useStage();
  const now = useNow(1000);
  const target = parseInZone(data.target, timeZone);
  const valid = Number.isFinite(target);
  const left = valid ? target - now : 0;
  const finished = valid && left <= 0;
  const title = data.title || item.title || 'Countdown';

  const days = Math.floor(left / 86_400_000);
  const hours = Math.floor((left % 86_400_000) / 3_600_000);
  const minutes = Math.floor((left % 3_600_000) / 60_000);
  const cells = [
    { label: days === 1 ? 'Day' : 'Days', value: days },
    { label: hours === 1 ? 'Hour' : 'Hours', value: hours },
    { label: minutes === 1 ? 'Minute' : 'Minutes', value: minutes },
  ];

  return (
    <SlideFrame tone="indigo" className="slide--center">
      <div className="countdown">
        <div className="eyebrow">{finished ? 'The wait is over' : 'Counting down to'}</div>
        <h1 className="countdown__title">{title}</h1>
        {data.subtitle && <p className="countdown__sub">{data.subtitle}</p>}
        {valid && !finished && (
          <div className="countdown__cells">
            {cells.map((c) => (
              <div key={c.label} className="countdown__cell">
                <div className="countdown__num tnum">{String(Math.max(0, c.value)).padStart(2, '0')}</div>
                <div className="countdown__label">{c.label}</div>
              </div>
            ))}
          </div>
        )}
        {finished && <div className="countdown__done">The day is here</div>}
        {valid && <div className="countdown__date">{formatDate(target, timeZone)}</div>}
      </div>
    </SlideFrame>
  );
}
