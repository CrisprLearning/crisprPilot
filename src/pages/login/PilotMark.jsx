import React from 'react';

// Pilot's product mark: a filled yellow rocket. Drawn here (not a Lucide
// outline) because the brand uses a solid, slightly tilted rocket.
export function RocketGlyph({ size = 32, className = '' }) {
  return (
    <svg
      className={`pl-rocket ${className}`}
      width={size}
      height={size}
      viewBox="0 0 40 40"
      aria-hidden="true"
      focusable="false"
    >
      <g transform="rotate(45 20 20)">
        {/* exhaust */}
        <path d="M16.2 30.5 L20 38 L23.8 30.5 Z" fill="#FFD166" />
        {/* fins */}
        <path d="M13.2 21.5 L7.5 28.5 L13.4 28.2 Z" fill="#E09A00" />
        <path d="M26.8 21.5 L32.5 28.5 L26.6 28.2 Z" fill="#E09A00" />
        {/* body */}
        <path d="M20 2 C26 7 28 14 27 22 L26 30 L14 30 L13 22 C12 14 14 7 20 2 Z" fill="#FEB602" />
        {/* window */}
        <circle cx="20" cy="15" r="3.6" fill="#064D57" />
        <circle cx="21" cy="14" r="1.1" fill="#ffffff" opacity="0.7" />
      </g>
    </svg>
  );
}

// Rocket + "Pilot" wordmark with the "BY CRISPR LEARNING" line.
// tone="light" sits on the teal brand panel, tone="dark" on the white form.
export default function PilotMark({ tone = 'dark', size = 'md', showTagline = true }) {
  return (
    <div className={`pl-mark pl-mark--${tone} pl-mark--${size}`}>
      <div className="pl-mark-row">
        <RocketGlyph className="pl-mark-rocket" />
        <span className="pl-mark-word">Pilot</span>
      </div>
      {showTagline && <span className="pl-mark-tagline">By Crispr Learning</span>}
    </div>
  );
}
