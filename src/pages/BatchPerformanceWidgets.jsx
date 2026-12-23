import React, { useEffect, useMemo, useRef, useState } from 'react';
import CachedPhoto from '../components/CachedPhoto';
import Icon from '../components/Icon';
import { formatMoney } from '../lib/money';
import { instituteLocale } from '../lib/localisation';

/**
 * The cards, tiles and charts Batch Performance is built from. Charts are
 * plain SVG / CSS (as on Student 360), take plain arrays, and carry their
 * own hover layer and an aria-label that reads the figures out.
 */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatDate(iso, { year = true } = {}) {
  if (!iso) return '—';
  const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return String(iso);
  return `${d} ${MONTHS[m - 1]}${year ? ` ${y}` : ''}`;
}
export const plural = (n, word, many = `${word}s`) => `${n} ${Number(n) === 1 ? word : many}`;
export const num1 = (v) => { const n = Number(v); return Number.isInteger(n) ? String(n) : n.toFixed(1); };
export const initials = (name = '') => name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';
export const hours = (minutes) => (minutes >= 90 ? `${num1(Math.round(minutes / 6) / 10)} h` : `${minutes} min`);

// Scores: ≥75 high, 50–74 good, else needs attention. Attendance: ≥85 high, 70–84 fair, else low.
export const scoreTone = (p) => (p == null ? 'ghost' : p >= 75 ? 'good' : p >= 50 ? 'fair' : 'low');
export const attTone = (p) => (p == null ? 'ghost' : p >= 85 ? 'good' : p >= 70 ? 'fair' : 'low');
export const attLabel = (p) => (p == null ? 'Not tracked' : p >= 85 ? 'High' : p >= 70 ? 'Fair' : 'Low');

// ── Primitives ──────────────────────────────────────────────────────────
export function Card({ title, sub, icon, action, className = '', children }) {
  return (
    <section className={`bp-card ${className}`}>
      {title && (
        <header className="bp-card-head">
          <div>
            <h3>{icon && <Icon className={icon} />}{title}</h3>
            {sub && <p>{sub}</p>}
          </div>
          {action}
        </header>
      )}
      <div className="bp-card-body">{children}</div>
    </section>
  );
}

export function Pill({ tone = 'ghost', children }) {
  return <span className={`bp-pill is-${tone}`}>{children}</span>;
}

export function Delta({ value, suffix = '%' }) {
  if (value == null) return null;
  const dir = value > 0 ? 'up' : value < 0 ? 'down' : 'flat';
  return (
    <span className={`bp-delta is-${dir}`} title="against the period before">
      {dir === 'up' && <Icon className="ti ti-arrow-up" />}
      {dir === 'down' && <Icon className="ti ti-arrow-down" />}
      {dir === 'flat' ? '±0' : Math.abs(value)}{suffix}
    </span>
  );
}

export function Bar({ percent, tone }) {
  const w = percent == null ? 0 : Math.max(percent > 0 ? 2 : 0, Math.min(100, percent));
  return <div className="bp-bar" aria-hidden="true"><i className={tone ? `is-${tone}` : ''} style={{ width: `${w}%` }} /></div>;
}

/** Headline tile: tinted icon, big figure, what it is, and one line of basis. */
export function Stat({ icon, tint = 'teal', value, unit, label, sub, pill }) {
  return (
    <div className="bp-stat">
      <span className={`bp-stat-icon is-${tint}`}><Icon className={icon} /></span>
      <div className="bp-stat-info">
        <div className="bp-stat-value"><strong>{value}{unit && <small>{unit}</small>}</strong>{pill}</div>
        <span className="bp-stat-label">{label}</span>
        {sub && <span className="bp-stat-sub">{sub}</span>}
      </div>
    </div>
  );
}

/** A small figure inside a card: label over value, optional note. */
export function Mini({ label, value, note, tone }) {
  return (
    <div className="bp-mini">
      <span>{label}</span>
      <strong className={tone ? `is-${tone}` : ''}>{value}</strong>
      {note && <small>{note}</small>}
    </div>
  );
}

/** Labelled horizontal bars, one row each: the page's workhorse for "per something" figures. */
export function BarRows({ rows, empty }) {
  if (!rows.length) return <p className="bp-empty">{empty}</p>;
  return (
    <ul className="bp-rows">
      {rows.map((r) => (
        <li key={r.key ?? r.label} title={r.title}>
          <div className="bp-row-head">
            <strong>{r.label}{r.tag && <small>{r.tag}</small>}</strong>
            <span>{r.note && <>{r.note} · </>}{r.delta != null && <><Delta value={r.delta} /> </>}<b>{r.value}</b></span>
          </div>
          <Bar percent={r.percent} tone={r.tone} />
        </li>
      ))}
    </ul>
  );
}

// ── Charts ──────────────────────────────────────────────────────────────

/** The batch score as a ring, the figure in the middle. */
export function Donut({ value, label }) {
  const size = 148; const stroke = 12; const r = (size - stroke) / 2; const c = 2 * Math.PI * r;
  const pct = value == null ? 0 : Math.max(0, Math.min(100, value));
  return (
    <div className="bp-donut" role="img" aria-label={value == null ? 'No batch score yet' : `Batch score ${value}%, ${label}`}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle className="bp-donut-track" cx={size / 2} cy={size / 2} r={r} strokeWidth={stroke} fill="none" />
        {value != null && (
          <circle
            className={`bp-donut-arc is-${scoreTone(value)}`} cx={size / 2} cy={size / 2} r={r} strokeWidth={stroke} fill="none"
            strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - pct / 100)} transform={`rotate(-90 ${size / 2} ${size / 2})`}
          />
        )}
      </svg>
      <div className="bp-donut-center">
        <strong>{value == null ? 'NA' : value}{value != null && <small>%</small>}</strong>
        <span>batch score</span>
      </div>
    </div>
  );
}

/** One bar split into labelled parts, with the legend (and counts) underneath. */
export function StackBar({ parts, unit = '', money = false, currency }) {
  const total = parts.reduce((s, p) => s + p.value, 0);
  // With `money`, the parts are amounts in minor units of `currency` (else the institute's).
  const show = (v) => (money ? formatMoney(v, { currency }) : v.toLocaleString(instituteLocale()));
  return (
    <>
      <div className="bp-stack" role="img" aria-label={parts.map((p) => `${p.label}: ${p.value}${unit}`).join(', ')}>
        {total > 0 && parts.map((p) => p.value > 0 && (
          <i key={p.key} className={`is-${p.tone}`} style={{ flex: p.value }} title={`${p.label}: ${show(p.value)}${unit} (${Math.round((p.value / total) * 100)}%)`} />
        ))}
      </div>
      <div className="bp-legend">
        {parts.map((p) => (
          <span key={p.key}><i className={`is-${p.tone}`} />{p.label} <b>{show(p.value)}</b>{total > 0 && <em>{Math.round((p.value / total) * 100)}%</em>}</span>
        ))}
      </div>
    </>
  );
}

/**
 * Vertical columns with a hover tooltip: attendance by month, students per
 * score band, active students per day. `max` fixes the scale (100 for a
 * percentage); otherwise the tallest column fills the plot.
 * columns: [{ key, label, value, display?, tone?, tip: [[name, value], …], title? }]
 */
export function Columns({ columns, max, height = 150, showValues = true, labelEvery = 1, ariaLabel }) {
  const [hover, setHover] = useState(null);
  const top = max ?? Math.max(1, ...columns.map((c) => c.value));
  const h = hover != null ? columns[hover] : null;
  return (
    <div className="bp-colchart" onMouseLeave={() => setHover(null)}>
      <div className={`bp-cols${columns.length > 14 ? ' is-dense' : ''}`} style={{ height }} role="img" aria-label={ariaLabel || columns.map((c) => `${c.label}: ${c.display ?? c.value}`).join(', ')}>
        {columns.map((c, i) => (
          <div className={`bp-col${hover === i ? ' is-hover' : ''}`} key={c.key} onMouseEnter={() => setHover(i)}>
            {showValues && <span className="bp-col-val">{c.display ?? c.value}</span>}
            <div className="bp-col-track"><div className={`bp-col-fill${c.tone ? ` is-${c.tone}` : ''}`} style={{ height: `${c.value > 0 ? Math.max(2, (c.value / top) * 100) : 0}%` }} /></div>
            <span className="bp-col-label">{(columns.length - 1 - i) % labelEvery === 0 ? c.label : ' '}</span>
          </div>
        ))}
      </div>
      {h && h.tip && (
        <div className="bp-tip" style={{ left: `${((hover + 0.5) / columns.length) * 100}%` }}>
          <strong>{h.title || h.label}</strong>
          {h.tip.map(([name, value]) => <div key={name}>{name}<b>{value}</b></div>)}
        </div>
      )}
    </div>
  );
}

function useWidth(initial = 520) {
  const ref = useRef(null);
  const [width, setWidth] = useState(initial);
  useEffect(() => {
    const el = ref.current;
    if (!el || !('ResizeObserver' in window)) return undefined;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.max(260, Math.round(entry.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width];
}

const PAD = { top: 16, right: 44, bottom: 28, left: 36 };
const HEIGHT = 230;
const Y_TICKS = [0, 25, 50, 75, 100];

/**
 * The batch's average on each recent test against everyone who sat it, as
 * two lines on one percentage axis (papers have different totals). Hover
 * for the raw marks. tests: latest first from the API; drawn oldest first.
 */
export function TrendChart({ tests }) {
  const [wrapRef, width] = useWidth();
  const [hover, setHover] = useState(null);

  const points = useMemo(() => [...tests].reverse()
    .filter((t) => t.max > 0 && t.averagePercent != null)
    .map((t) => ({ ...t, pct: t.averagePercent, ctx: t.everyoneAverage == null ? null : Math.max(0, Math.min(100, (t.everyoneAverage / t.max) * 100)) })), [tests]);

  const innerW = width - PAD.left - PAD.right;
  const innerH = HEIGHT - PAD.top - PAD.bottom;
  const x = (i) => PAD.left + (points.length > 1 ? (i / (points.length - 1)) * innerW : innerW / 2);
  const y = (p) => PAD.top + innerH - (p / 100) * innerH;
  const path = (key) => points
    .map((p, i) => (p[key] == null ? null : `${i === 0 || points[i - 1][key] == null ? 'M' : 'L'}${x(i).toFixed(1)},${y(p[key]).toFixed(1)}`))
    .filter(Boolean).join(' ');
  const gap = innerW / Math.max(1, points.length - 1);
  const step = gap >= 56 ? 1 : gap >= 30 ? 2 : 3;
  const showTick = (i) => (points.length - 1 - i) % step === 0;

  function onMove(e) {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = (e.touches ? e.touches[0].clientX : e.clientX) - rect.left;
    let best = 0;
    points.forEach((_, i) => { if (Math.abs(x(i) - px) < Math.abs(x(best) - px)) best = i; });
    setHover(best);
  }

  if (points.length < 2) return <p className="bp-empty">The trend appears once the batch has sat at least two tests.</p>;
  const last = points[points.length - 1];
  const h = hover != null ? points[hover] : null;

  return (
    <div className="bp-trend" ref={wrapRef}>
      <svg viewBox={`0 0 ${width} ${HEIGHT}`} width={width} height={HEIGHT} role="img" aria-label={`Batch average against everyone's average across the last ${points.length} tests: ${points.map((p) => `${p.title} ${Math.round(p.pct)}%`).join(', ')}`}>
        {Y_TICKS.map((t) => (
          <g key={t}>
            <line className="bp-grid-line" x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} />
            <text className="bp-axis" x={PAD.left - 8} y={y(t) + 4} textAnchor="end">{t}%</text>
          </g>
        ))}
        {points.map((p, i) => showTick(i) && (
          <text key={`${p.type}-${p.id}`} className="bp-axis" x={x(i)} y={HEIGHT - 8} textAnchor="middle">{formatDate(p.date, { year: false })}</text>
        ))}
        {h && <line className="bp-cross" x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={PAD.top + innerH} />}
        <path className="bp-trend-line is-ctx" d={path('ctx')} />
        <path className="bp-trend-line is-series" d={path('pct')} />
        {points.map((p, i) => (
          <g key={`${p.type}-${p.id}`}>
            {p.ctx != null && <circle className="bp-trend-dot is-ctx" cx={x(i)} cy={y(p.ctx)} r={hover === i ? 5 : 4} />}
            <circle className="bp-trend-dot is-series" cx={x(i)} cy={y(p.pct)} r={hover === i ? 5.5 : 4} />
          </g>
        ))}
        <text className="bp-trend-end" x={x(points.length - 1) + 9} y={y(last.pct) + 4}>{Math.round(last.pct)}%</text>
        <rect className="bp-hit" x={PAD.left - 10} y={0} width={innerW + 20} height={HEIGHT} onMouseMove={onMove} onMouseLeave={() => setHover(null)} onTouchStart={onMove} onTouchMove={onMove} />
      </svg>
      {h && (
        <div className="bp-tip is-free" style={{ left: Math.min(Math.max(x(hover) - 95, 0), width - 200), top: Math.max(0, y(Math.max(h.pct, h.ctx ?? 0)) - 104) }}>
          <strong>{h.title}</strong>
          <small>{formatDate(h.date)} · {h.attempted} of {h.strength} sat it</small>
          <div><i className="is-series" />Batch average<b>{h.average} / {h.max}</b></div>
          {h.everyoneAverage != null && <div><i className="is-ctx" />Everyone<b>{h.everyoneAverage} / {h.max}</b></div>}
        </div>
      )}
      <div className="bp-legend" aria-hidden="true">
        <span><i className="is-line is-series" />This batch</span>
        <span><i className="is-line is-ctx" />Everyone who sat the test</span>
      </div>
    </div>
  );
}

const SPAD = { top: 12, right: 16, bottom: 34, left: 40 };
const SHEIGHT = 250;

/**
 * Every student as a dot: attendance across, score up. The dashed lines are
 * the two "needs attention" thresholds, so the bottom-left corner is who to
 * talk to first. Click a dot to open the student.
 */
export function Scatter({ students, onOpen, scoreLine = 50, attendanceLine = 75 }) {
  const [wrapRef, width] = useWidth();
  const [hover, setHover] = useState(null);
  const dots = useMemo(() => students.filter((s) => s.performance != null && s.attendance?.tracked && s.attendance.percent != null), [students]);

  if (dots.length < 3) return <p className="bp-empty">This appears once at least three students have both test scores and tracked attendance.</p>;

  const minAtt = Math.max(0, Math.min(50, Math.floor(Math.min(...dots.map((d) => d.attendance.percent)) / 10) * 10));
  const innerW = width - SPAD.left - SPAD.right;
  const innerH = SHEIGHT - SPAD.top - SPAD.bottom;
  const x = (a) => SPAD.left + ((a - minAtt) / (100 - minAtt)) * innerW;
  const y = (p) => SPAD.top + innerH - (p / 100) * innerH;
  const xTicks = []; for (let t = minAtt; t <= 100; t += (100 - minAtt) > 50 ? 20 : 10) xTicks.push(t);
  const atRisk = (d) => d.performance < scoreLine && d.attendance.percent < attendanceLine;
  const risky = dots.filter(atRisk).length;
  const h = hover != null ? dots[hover] : null;

  return (
    <div className="bp-trend" ref={wrapRef}>
      <svg viewBox={`0 0 ${width} ${SHEIGHT}`} width={width} height={SHEIGHT} role="img" aria-label={`Score against attendance for ${dots.length} students; ${risky} are below both ${scoreLine}% score and ${attendanceLine}% attendance`}>
        {Y_TICKS.map((t) => (
          <g key={t}>
            <line className="bp-grid-line" x1={SPAD.left} x2={width - SPAD.right} y1={y(t)} y2={y(t)} />
            <text className="bp-axis" x={SPAD.left - 8} y={y(t) + 4} textAnchor="end">{t}%</text>
          </g>
        ))}
        {xTicks.map((t) => <text key={t} className="bp-axis" x={x(t)} y={SHEIGHT - 16} textAnchor="middle">{t}%</text>)}
        <text className="bp-axis" x={SPAD.left + innerW / 2} y={SHEIGHT - 2} textAnchor="middle">Attendance, last 30 days →</text>
        <rect className="bp-scatter-zone" x={x(minAtt)} y={y(scoreLine)} width={Math.max(0, x(attendanceLine) - x(minAtt))} height={y(0) - y(scoreLine)} />
        <line className="bp-threshold" x1={SPAD.left} x2={width - SPAD.right} y1={y(scoreLine)} y2={y(scoreLine)} />
        {attendanceLine > minAtt && <line className="bp-threshold" x1={x(attendanceLine)} x2={x(attendanceLine)} y1={SPAD.top} y2={SPAD.top + innerH} />}
        {dots.map((d, i) => (
          <circle
            key={d.id} className={`bp-scatter-dot${atRisk(d) ? ' is-low' : ''}${hover === i ? ' is-hover' : ''}`}
            cx={x(d.attendance.percent)} cy={y(d.performance)} r={hover === i ? 7 : 5}
            onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onClick={() => onOpen(d)}
          />
        ))}
      </svg>
      {h && (
        <div className="bp-tip is-free" style={{ left: Math.min(Math.max(x(h.attendance.percent) - 85, 0), width - 180), top: Math.max(0, y(h.performance) - 84) }}>
          <strong>{h.name}</strong>
          <div>Score<b>{h.performance}%</b></div>
          <div>Attendance<b>{h.attendance.percent}%</b></div>
        </div>
      )}
      <div className="bp-legend" aria-hidden="true">
        <span><i className="is-dot is-low" />Low on both <b>{risky}</b></span>
        <span><i className="is-dot is-series" />Everyone else <b>{dots.length - risky}</b></span>
        <span><i className="is-line is-dash" />{scoreLine}% score · {attendanceLine}% attendance</span>
      </div>
    </div>
  );
}

/** A short ranked list of students: toppers, most improved, slipping. */
export function StudentList({ students, value, empty, onOpen, tone }) {
  if (!students.length) return <p className="bp-empty">{empty}</p>;
  return (
    <ol className="bp-people">
      {students.map((s, i) => (
        <li key={s.id}>
          <button type="button" onClick={() => onOpen(s)} title={`Open ${s.name}'s Student 360`}>
            <span className="bp-people-pos">{i + 1}</span>
            <CachedPhoto className="bp-avatar" src={s.photo} fallback={<span className="bp-avatar">{initials(s.name)}</span>} />
            <span className="bp-people-name">{s.name}</span>
            <b className={tone ? `is-${tone}` : ''}>{value(s)}</b>
          </button>
        </li>
      ))}
    </ol>
  );
}
