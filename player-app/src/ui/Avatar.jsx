import React, { useState } from 'react';

const HUES = [199, 262, 160, 28, 338, 45, 220, 290];

function initials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}
function hue(name) {
  let h = 0;
  for (const ch of String(name || '')) h = (h * 31 + ch.charCodeAt(0)) % 997;
  return HUES[h % HUES.length];
}

// Photo when there is one and it loads; initials on a tinted disc otherwise.
export default function Avatar({ name, src, className = '' }) {
  const [broken, setBroken] = useState(false);
  if (src && !broken) {
    return <img className={`avatar ${className}`} src={src} alt="" onError={() => setBroken(true)} draggable={false} />;
  }
  return (
    <div className={`avatar avatar--initials ${className}`} style={{ '--avatar-hue': hue(name) }} aria-hidden>
      {initials(name)}
    </div>
  );
}
