import React, { useEffect, useRef } from 'react';

// Silent video loop: always muted, plays for the slide's duration.
export default function VideoLoop({ item, onFail }) {
  const ref = useRef(null);
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    v.muted = true;                       // React does not always set the attribute
    v.defaultMuted = true;
    const p = v.play();
    if (p && p.catch) p.catch(() => {});  // autoplay refusal: the first frame still shows
  }, [item.media_url]);
  return (
    <section className="media-slide">
      <video
        ref={ref}
        className="media-slide__media"
        src={item.media_url}
        muted autoPlay loop playsInline
        preload="auto"
        disablePictureInPicture
        onError={onFail}
      />
    </section>
  );
}
