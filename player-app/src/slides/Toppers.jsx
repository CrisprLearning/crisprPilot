import React from 'react';
import SlideFrame, { EmptyState } from '../ui/SlideFrame.jsx';
import PageDots from '../ui/PageDots.jsx';
import Avatar from '../ui/Avatar.jsx';
import { useStage } from '../ui/Stage.jsx';
import { usePaged } from '../hooks/usePaged.js';

export default function Toppers({ item, data }) {
  const { portrait } = useStage();
  const entries = (Array.isArray(data.entries) ? data.entries : []).filter((e) => e && e.name);
  const { items, page, pages } = usePaged(entries, portrait ? 6 : 4, item.duration_seconds);

  return (
    <SlideFrame tone="gold" eyebrow="Our achievers" title={item.title || 'Hall of fame'}>
      {entries.length === 0 ? (
        <EmptyState icon="★" title="Results are on their way" note="Our toppers will be celebrated here." />
      ) : (
        <>
          <ul className={`toppers toppers--${items.length}`} key={page}>
            {items.map((t, i) => (
              <li key={`${t.name}-${i}`} className="topper" style={{ '--i': i }}>
                <Avatar name={t.name} src={t.photo_url} className="avatar--xl" />
                <div className="topper__text">
                  {t.rank && <div className="topper__rank">{t.rank}</div>}
                  <div className="topper__name">{t.name}</div>
                  {(t.exam || t.year) && <div className="topper__exam">{[t.exam, t.exam && String(t.exam).includes(String(t.year)) ? null : t.year].filter(Boolean).join(' · ')}</div>}
                  {t.college && <div className="topper__college">{t.college}</div>}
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
