import React from 'react';
import './CountryFlag.css';

// Flags are drawn here rather than typed as emoji: Windows shows a flag emoji
// as two letters. Simplified for their 21 × 14 px size. Keyed by calling code,
// the codes of COUNTRY_CODES in lib/phone.js.

const rows = (...colors) => colors.map((fill, i) => <rect key={i} y={(16 / colors.length) * i} width="24" height={16 / colors.length + 0.05} fill={fill} />);
const columns = (...colors) => colors.map((fill, i) => <rect key={i} x={(24 / colors.length) * i} width={24 / colors.length + 0.05} height="16" fill={fill} />);
const star = (cx, cy, r, fill, points = 5, inner = 0.42) => {
  const at = Array.from({ length: points * 2 }, (_, i) => {
    const radius = i % 2 ? r * inner : r;
    const angle = (Math.PI * i) / points - Math.PI / 2;
    return `${(cx + radius * Math.cos(angle)).toFixed(2)},${(cy + radius * Math.sin(angle)).toFixed(2)}`;
  });
  return <polygon points={at.join(' ')} fill={fill} />;
};
const crescent = (cx, cy, r, fill, back, shift = 0.35) => (
  <>
    <circle cx={cx} cy={cy} r={r} fill={fill} />
    <circle cx={cx + r * shift} cy={cy} r={r * 0.82} fill={back} />
  </>
);
// The Union Jack in a w × h box from the top left corner.
const unionJack = (w, h) => (
  <svg width={w} height={h} viewBox="0 0 24 16" preserveAspectRatio="none">
    <rect width="24" height="16" fill="#012169" />
    <path d="M0 0 24 16M24 0 0 16" stroke="#fff" strokeWidth="3.2" />
    <path d="M0 0 24 16M24 0 0 16" stroke="#c8102e" strokeWidth="1.2" />
    <path d="M12 0v16M0 8h24" stroke="#fff" strokeWidth="5" />
    <path d="M12 0v16M0 8h24" stroke="#c8102e" strokeWidth="3" />
  </svg>
);
// A white hoist with a serrated edge (Qatar, Bahrain).
const serrated = (fill, teeth, x) => {
  const step = 16 / teeth;
  const edge = Array.from({ length: teeth }, (_, i) => `L${x + 3} ${(step * (i + 0.5)).toFixed(2)}L${x} ${(step * (i + 1)).toFixed(2)}`).join('');
  return <><rect width="24" height="16" fill={fill} /><path d={`M0 0H${x}${edge}L0 16Z`} fill="#fff" /></>;
};

const FLAGS = {
  91: <>{rows('#ff9933', '#fff', '#138808')}<circle cx="12" cy="8" r="2" fill="none" stroke="#000080" strokeWidth="0.55" /><circle cx="12" cy="8" r="0.45" fill="#000080" /></>,
  971: <>{rows('#00732f', '#fff', '#000')}<rect width="6" height="16" fill="#f00" /></>,
  966: <><rect width="24" height="16" fill="#006c35" /><path d="M6 5.2h12M7 7.2h10" stroke="#fff" strokeWidth="1.2" strokeDasharray="1.8 .5" /><path d="M7 11h9.5" stroke="#fff" strokeWidth="0.9" /></>,
  974: serrated('#8a1538', 7, 7),
  965: <>{rows('#007a3d', '#fff', '#ce1126')}<path d="M0 0 6 5.33v5.34L0 16Z" fill="#000" /></>,
  968: <>{rows('#fff', '#db161b', '#008000')}<rect width="6" height="16" fill="#db161b" /><circle cx="3" cy="3" r="1.3" fill="none" stroke="#fff" strokeWidth="0.7" /></>,
  973: serrated('#ce1126', 5, 6),
  65: <>{rows('#ed2939', '#fff')}{crescent(4.6, 4, 2.6, '#fff', '#ed2939')}{star(7.4, 2.7, 0.7, '#fff')}{star(9, 4, 0.7, '#fff')}{star(8.4, 5.7, 0.7, '#fff')}{star(6.5, 5.7, 0.7, '#fff')}{star(5.9, 4, 0.7, '#fff')}</>,
  60: <>{rows('#cc0001', '#fff', '#cc0001', '#fff', '#cc0001', '#fff', '#cc0001', '#fff')}<rect width="12" height="10" fill="#010066" />{crescent(4.6, 5, 3.1, '#fc0', '#010066')}{star(8.4, 5, 2.2, '#fc0', 11, 0.55)}</>,
  44: unionJack(24, 16),
  1: <>{rows('#b22234', '#fff', '#b22234', '#fff', '#b22234', '#fff', '#b22234')}<rect width="10.5" height="9.1" fill="#3c3b6e" />{[1.8, 4.5, 7.2].map((y) => [1.8, 4.1, 6.4, 8.7].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="0.6" fill="#fff" />))}</>,
  61: <><rect width="24" height="16" fill="#012169" />{unionJack(12, 8)}{star(6, 12, 2, '#fff', 7)}{star(18, 13.2, 1.1, '#fff', 7)}{star(15.2, 7.2, 1.1, '#fff', 7)}{star(18, 3, 1.1, '#fff', 7)}{star(20.8, 6.2, 1.1, '#fff', 7)}</>,
  64: <><rect width="24" height="16" fill="#012169" />{unionJack(12, 8)}{[[18, 3], [15.4, 7], [20.6, 6.4], [18, 12.4]].map(([x, y]) => <React.Fragment key={x + y}>{star(x, y, 1.7, '#fff')}{star(x, y, 1.1, '#c8102e')}</React.Fragment>)}</>,
  353: columns('#169b62', '#fff', '#ff883e'),
  49: rows('#000', '#d00', '#ffce00'),
  33: columns('#0055a4', '#fff', '#ef4135'),
  39: columns('#009246', '#fff', '#ce2b37'),
  31: rows('#ae1c28', '#fff', '#21468b'),
  41: <><rect width="24" height="16" fill="#d52b1e" /><path d="M12 3.2v9.6M7.2 8h9.6" stroke="#fff" strokeWidth="3" /></>,
  27: <><rect width="24" height="8" fill="#e03c31" /><rect y="8" width="24" height="8" fill="#001489" /><path d="M0 0 10 8 0 16M10 8h14" fill="none" stroke="#fff" strokeWidth="5.6" /><path d="M0 0 10 8 0 16Z" fill="#000" /><path d="M0 0 10 8 0 16M10 8h14" fill="none" stroke="#007749" strokeWidth="3.4" /><path d="M0 3.2 6 8 0 12.8Z" fill="#000" stroke="#ffb81c" strokeWidth="0.9" /></>,
  94: <><rect width="24" height="16" fill="#ffbe29" /><rect x="1.2" y="1.2" width="3.2" height="13.6" fill="#00534e" /><rect x="4.4" y="1.2" width="3.2" height="13.6" fill="#eb7400" /><rect x="9" y="1.2" width="13.8" height="13.6" fill="#8d153a" /><path d="M12.4 12.2V8.4l1.5-2.6 1.9 1.7h3.6v4.7h-1.5V9.9h-3.6v2.3Z" fill="#ffbe29" /></>,
  960: <><rect width="24" height="16" fill="#d21034" /><rect x="5" y="4" width="14" height="8" fill="#007e3a" />{crescent(12.4, 8, 2.6, '#fff', '#007e3a')}</>,
  977: <><rect width="24" height="16" fill="#fff" /><path d="M5.6 1 16 7.4H9.6L16 14.6H5.6Z" fill="#dc143c" stroke="#003893" strokeWidth="1" /><circle cx="8.4" cy="5.8" r="0.95" fill="#fff" /><circle cx="8.6" cy="11.6" r="1.35" fill="#fff" /></>,
  880: <><rect width="24" height="16" fill="#006a4e" /><circle cx="10.8" cy="8" r="4.6" fill="#f42a41" /></>,
};

/** The flag of a calling code ("91"); a globe outline for one without a drawing. */
export default function CountryFlag({ code }) {
  return (
    <span className="country-flag" aria-hidden="true">
      <svg viewBox="0 0 24 16" preserveAspectRatio="none">
        {FLAGS[code] ?? <><rect width="24" height="16" fill="#e8eff1" /><g fill="none" stroke="#64748b" strokeWidth="0.9"><circle cx="12" cy="8" r="5" /><ellipse cx="12" cy="8" rx="2" ry="5" /><path d="M7 8h10" /></g></>}
      </svg>
    </span>
  );
}

/**
 * A country option (lib/phone.js) for a Select's `renderOption`: flag, name and
 * code in the list; on the button the flag and code, with the name when `named`.
 */
export function renderCountry(option, inTrigger, named = false) {
  const name = option.label.replace(/^\+\d+\s*/, '');
  if (inTrigger) return <><CountryFlag code={option.value} /> <span>+{option.value}{named && name ? ` ${name}` : ''}</span></>;
  return (
    <span className="country-option">
      <CountryFlag code={option.value} />
      <span className="country-option-name">{name || 'Other'}</span>
      <span className="country-option-code">+{option.value}</span>
    </span>
  );
}
