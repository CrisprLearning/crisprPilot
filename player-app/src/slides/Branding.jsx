import React, { useEffect, useMemo, useState } from 'react';
import { BrandingScreen } from '../branding';
import { useStage } from '../ui/Stage.jsx';

// 'ok' | 'pending' | 'failed' for an optional image URL.
function useImageStatus(url) {
  const [status, setStatus] = useState(url ? 'pending' : 'ok');
  useEffect(() => {
    if (!url) { setStatus('ok'); return undefined; }
    let alive = true;
    setStatus('pending');
    const img = new Image();
    img.onload = () => { if (alive) setStatus('ok'); };
    img.onerror = () => { if (alive) setStatus('failed'); };
    img.src = url;
    return () => { alive = false; };
  }, [url]);
  return status;
}

// The branding engine was drawn for a 1920-wide canvas with pixel spacing. It
// is rendered on a fixed design canvas and scaled to the stage, so it looks
// the same at 720p, 1080p and 4K and in a rotated portrait stage.
export default function Branding({ item, data }) {
  const { width, height, portrait } = useStage();
  const designWidth = portrait ? 1080 : 1920;
  const scale = width / designWidth;
  const designHeight = height / scale;
  // A logo that will not load is dropped, so every scene falls back to the
  // engine's initials mark instead of showing broken images.
  const logoUrl = data?.branding?.logo_url || null;
  const logo = useImageStatus(logoUrl);
  const synthetic = useMemo(() => {
    const payload = data || {};
    if (logoUrl && logo !== 'ok') {
      return { payload: { ...payload, branding: { ...payload.branding, logo_url: null } }, title: item?.title };
    }
    return { payload, title: item?.title };
  }, [item, data, logoUrl, logo]);
  return (
    <section className="brand-slide">
      <div
        className="brand-slide__canvas"
        style={{
          width: `${designWidth}px`,
          height: `${designHeight}px`,
          transform: `scale(${scale})`,
          '--bs-vw': `${designWidth / 100}px`,
        }}
      >
        <BrandingScreen item={synthetic} />
      </div>
    </section>
  );
}
