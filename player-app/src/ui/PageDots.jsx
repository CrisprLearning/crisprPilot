import React from 'react';

export default function PageDots({ page, pages }) {
  if (pages < 2) return null;
  return (
    <div className="dots" aria-hidden>
      {Array.from({ length: pages }, (_, i) => <span key={i} className={i === page ? 'dots__dot is-on' : 'dots__dot'} />)}
    </div>
  );
}
