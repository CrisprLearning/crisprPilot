import React from 'react';
import SlideFrame from '../ui/SlideFrame.jsx';

function sizeFor(text) {
  const len = String(text || '').length;
  if (len > 420) return 'text--xs';
  if (len > 240) return 'text--sm';
  if (len > 120) return 'text--md';
  return 'text--lg';
}

export default function SimpleText({ item, data }) {
  const body = typeof data.body === 'string' ? data.body.trim() : '';
  return (
    <SlideFrame tone="sky" className="slide--center">
      <div className="text-slide">
        <div className="text-slide__rule" aria-hidden />
        {item.title && <h1 className={`text-slide__title ${String(item.title).length > 40 ? 'is-long' : ''}`}>{item.title}</h1>}
        {body && <p className={`text-slide__body ${sizeFor(body)}`}>{body}</p>}
      </div>
    </SlideFrame>
  );
}
