import React from 'react';

// The brand panel's illustration: a laptop showing the Pilot dashboard.
// Plain SVG animated with CSS (login.css, the `pl-anim-*` rules): the laptop
// rises in, the bars grow, the ring draws and the checklist ticks in, then
// the laptop floats gently. prefers-reduced-motion shows the still picture.

const BARS = [
  { x: 196, h: 14 },
  { x: 210, h: 22 },
  { x: 224, h: 30 },
  { x: 238, h: 40 },
];

const NAV = [62, 80, 98, 116, 134];
const TASKS = [176, 190, 204];

// Donut: r=17 → circumference ≈ 106.8; the yellow arc covers ~70%.
const RING_C = 106.8;

export default function InstituteDashboardAnimation() {
  return (
    <svg className="pl-anim" viewBox="0 0 440 290" role="img" aria-label="Pilot dashboard on a laptop">
      <defs>
        <linearGradient id="plLid" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f4f9fa" />
          <stop offset="1" stopColor="#d7e6e8" />
        </linearGradient>
        <linearGradient id="plBase" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f7fbfb" />
          <stop offset="1" stopColor="#c9dcdf" />
        </linearGradient>
        <radialGradient id="plShadow" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#002a31" stopOpacity="0.55" />
          <stop offset="1" stopColor="#002a31" stopOpacity="0" />
        </radialGradient>
      </defs>

      <ellipse cx="216" cy="266" rx="190" ry="16" fill="url(#plShadow)" />

      <g className="pl-anim-laptop">
        <g className="pl-anim-float">
          {/* lid, slightly tilted for depth */}
          <path d="M88 32 Q90 24 99 24 L368 24 Q377 24 376 33 L362 226 Q361 234 352 234 L82 234 Q73 234 74 225 Z" fill="url(#plLid)" />
          <path d="M96 36 L362 36 L350 222 L86 222 Z" fill="#064d57" />

          {/* window dots + sidebar */}
          <circle cx="108" cy="46" r="2.6" fill="#feb602" />
          <rect x="116" y="44" width="16" height="4" rx="2" fill="#8fc4cb" />
          <circle cx="330" cy="46" r="2" fill="#8fc4cb" />
          <circle cx="338" cy="46" r="2" fill="#8fc4cb" />
          <circle cx="346" cy="46" r="2" fill="#8fc4cb" />
          {NAV.map((y, i) => (
            <g key={y}>
              <circle cx={107 - i * 1.1} cy={y} r="3" fill={i === 0 ? '#feb602' : '#8fc4cb'} />
              <rect x={114 - i * 1.1} y={y - 2} width="22" height="4" rx="2" fill="#5f9ea6" />
            </g>
          ))}

          {/* main surface */}
          <path d="M150 58 L350 58 L340 212 L140 212 Z" fill="#eef6f7" />

          {/* bar chart card */}
          <rect x="160" y="68" width="100" height="78" rx="6" fill="#ffffff" />
          <rect x="170" y="78" width="30" height="4" rx="2" fill="#cfe1e4" />
          <rect x="170" y="86" width="20" height="4" rx="2" fill="#e2eef0" />
          <g transform="translate(0 134)">
            {BARS.map((b, i) => (
              <rect key={b.x} className={`pl-anim-bar pl-anim-bar--${i}`} x={b.x} y={-b.h} width="10" height={b.h} rx="1.5" fill="#0f8a99" />
            ))}
          </g>

          {/* ring card */}
          <rect x="268" y="68" width="70" height="78" rx="6" fill="#ffffff" />
          <circle cx="303" cy="107" r="17" fill="none" stroke="#d9ebee" strokeWidth="7" />
          <circle
            className="pl-anim-ring"
            cx="303"
            cy="107"
            r="17"
            fill="none"
            stroke="#feb602"
            strokeWidth="7"
            strokeLinecap="round"
            strokeDasharray={`${RING_C * 0.7} ${RING_C}`}
            transform="rotate(-90 303 107)"
          />

          {/* checklist card */}
          <rect x="156" y="156" width="178" height="52" rx="6" fill="#ffffff" />
          {TASKS.map((y, i) => (
            <g key={y}>
              <circle cx="168" cy={y} r="3.2" fill="#c3d7da" />
              <rect x="176" y={y - 2} width={86 - i * 14} height="4" rx="2" fill="#d4e4e7" />
              <path
                className={`pl-anim-check pl-anim-check--${i}`}
                d={`M312 ${y} l4 4 l7 -8`}
                fill="none"
                stroke="#14a38b"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </g>
          ))}

          {/* base */}
          <path d="M44 236 L396 236 Q404 236 404 244 L404 246 Q404 254 392 254 L56 254 Q36 254 36 246 L36 244 Q36 236 44 236 Z" fill="url(#plBase)" />
          <rect x="190" y="236" width="56" height="6" rx="3" fill="#bdd2d5" />
        </g>
      </g>
    </svg>
  );
}
