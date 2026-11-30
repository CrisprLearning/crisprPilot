import React from 'react';

// Simple image: shown whole (never cropped) over a blurred copy of itself, so
// an image of any shape fills a screen of any shape.
export default function Poster({ item, onFail }) {
  return (
    <section className="media-slide">
      <div className="media-slide__backdrop" style={{ backgroundImage: `url("${String(item.media_url).replace(/"/g, '%22')}")` }} aria-hidden />
      <img className="media-slide__media" src={item.media_url} alt="" draggable={false} onError={onFail} />
    </section>
  );
}
