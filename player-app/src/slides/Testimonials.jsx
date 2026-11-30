import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import SlideFrame, { EmptyState } from '../ui/SlideFrame.jsx';
import PageDots from '../ui/PageDots.jsx';
import Avatar from '../ui/Avatar.jsx';
import { usePaged } from '../hooks/usePaged.js';

function useQrSvg(url) {
  const [svg, setSvg] = useState(null);
  useEffect(() => {
    let alive = true;
    setSvg(null);
    if (!url) return undefined;
    QRCode.toString(String(url), { type: 'svg', margin: 0, errorCorrectionLevel: 'M', color: { dark: '#0b1020', light: '#ffffff' } })
      .then((out) => { if (alive) setSvg(out); })
      .catch(() => { if (alive) setSvg(null); });
    return () => { alive = false; };
  }, [url]);
  return svg;
}

function Stars({ rating }) {
  const n = Math.round(Number(rating));
  if (!(n >= 1 && n <= 5)) return null;
  return (
    <div className="stars" aria-label={`${n} out of 5`}>
      {[1, 2, 3, 4, 5].map((i) => <span key={i} className={i <= n ? 'star is-on' : 'star'}>★</span>)}
    </div>
  );
}

function quoteSize(text) {
  const len = String(text || '').length;
  if (len > 320) return 'quote--xs';
  if (len > 200) return 'quote--sm';
  if (len > 110) return 'quote--md';
  return 'quote--lg';
}

export default function Testimonials({ item, data }) {
  const entries = (Array.isArray(data.entries) ? data.entries : []).filter((e) => e && e.quote);
  const { items, page, pages } = usePaged(entries, 1, item.duration_seconds);
  const qr = useQrSvg(data.review_url);
  const t = items[0];

  return (
    <SlideFrame tone="amber" eyebrow="Student voices" title={item.title || 'What our students say'}>
      <div className={`testimonial ${qr ? 'has-qr' : ''}`}>
        <div className="testimonial__main">
          {t ? (
            <figure className="quote-card" key={page}>
              <div className="quote-card__mark" aria-hidden>“</div>
              <blockquote className={`quote ${quoteSize(t.quote)}`}>{t.quote}</blockquote>
              <figcaption className="quote-card__by">
                <Avatar name={t.name} src={t.photo_url} className="avatar--md" />
                <div>
                  <div className="quote-card__name">{t.name}</div>
                  {t.course && <div className="quote-card__course">{t.course}</div>}
                </div>
                <Stars rating={t.rating} />
              </figcaption>
            </figure>
          ) : (
            <EmptyState icon="❝" title="Your story could be here" note={qr ? 'Scan the code and tell us about your experience.' : 'Student reviews will appear here soon.'} />
          )}
          <PageDots page={page} pages={pages} />
        </div>
        {qr && (
          <aside className="qr">
            <div className="qr__code" dangerouslySetInnerHTML={{ __html: qr }} />
            <div className="qr__label">Scan to leave a review</div>
          </aside>
        )}
      </div>
    </SlideFrame>
  );
}
