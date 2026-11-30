import React from 'react';
import SlideFrame, { EmptyState } from '../ui/SlideFrame.jsx';
import PageDots from '../ui/PageDots.jsx';
import { useStage } from '../ui/Stage.jsx';
import { usePaged } from '../hooks/usePaged.js';

export default function AiHighlights({ item, data }) {
  const { portrait } = useStage();
  const entries = (Array.isArray(data.entries) ? data.entries : []).filter((e) => e && (e.metric || e.name));
  const { items, page, pages } = usePaged(entries, portrait ? 5 : 6, item.duration_seconds);
  const aside = data.period && <div className="pill">{data.period}</div>;

  return (
    <SlideFrame tone="cyan" eyebrow="Highlights" title={item.title || 'This week'} aside={aside}>
      {entries.length === 0 ? (
        <EmptyState icon="✦" title="No highlights yet" note="This week's numbers will show up here as they come in." />
      ) : (
        <>
          <ul className={`highlights highlights--${items.length}`} key={page}>
            {items.map((h, i) => (
              <li key={`${h.name}-${i}`} className="highlight" style={{ '--i': i }}>
                <div className={`highlight__metric tnum ${String(h.metric || '').length > 6 ? 'is-long' : ''}`}>{h.metric}</div>
                <div className="highlight__text">
                  <div className="highlight__name">{h.name}</div>
                  {h.caption && <div className="highlight__caption">{h.caption}</div>}
                </div>
              </li>
            ))}
          </ul>
          <PageDots page={page} pages={pages} />
        </>
      )}
    </SlideFrame>
  );
}
