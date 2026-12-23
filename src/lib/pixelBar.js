// The app's "pixelated" easy-to-hard bar (crisprMobileApp DppDifficultyBar) as
// data: one block per question, or per few questions in a long chapter, each
// coloured by where it sits on the green → yellow → orange → red scale.

const COLORS = [[34, 197, 94], [250, 204, 21], [249, 115, 22], [239, 68, 68]];
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Where yellow and orange sit: at the end of the easy and of the medium questions. */
function stopsOf({ easy = 0, medium = 0, hard = 0 } = {}) {
  const total = easy + medium + hard;
  if (!total) return [0, 0.34, 0.67, 1];
  const easyEnd = clamp(easy / total, 0.02, 0.96);
  return [0, easyEnd, clamp((easy + medium) / total, easyEnd + 0.02, 0.98), 1];
}

function colorAt(t, stops) {
  const i = Math.max(0, [0, 1, 2].find((n) => t <= stops[n + 1]) ?? 2);
  const f = clamp((t - stops[i]) / (stops[i + 1] - stops[i]), 0, 1);
  return `rgb(${COLORS[i].map((c, n) => Math.round(c + (COLORS[i + 1][n] - c) * f)).join(', ')})`;
}

/** → [{ color, lit }], at most `max` blocks; a block is lit once any of its questions is answered. */
export function pixelBar({ questions, attempted, mix, max = 60 }) {
  const total = Math.max(0, Number(questions) || 0);
  if (!total) return [];
  const perCell = Math.ceil(total / max);
  const cells = Math.ceil(total / perCell);
  const stops = stopsOf(mix);
  return Array.from({ length: cells }, (_, i) => ({ color: colorAt((i + 0.5) / cells, stops), lit: attempted > i * perCell }));
}

/** "89.5%", "100%": one decimal place, dropped when it is zero. */
export const percentText = (part, whole) => (whole > 0 ? `${Math.round((part * 1000) / whole) / 10}%` : '—');

/** "45 s", "12 min", "1 h 05 min", as the app writes practice time. */
export function practiceTime(seconds) {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  if (s < 60) return `${s} s`;
  const minutes = Math.floor(s / 60);
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`;
}
