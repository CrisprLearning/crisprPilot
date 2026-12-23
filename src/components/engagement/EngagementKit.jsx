import React from 'react';
import Icon from '../Icon';
import { instituteLocale } from '../../lib/localisation';
import artTopper from '../../assets/badges/topper.webp';
import artHero from '../../assets/badges/hero.webp';
import artBiology from '../../assets/badges/biology.webp';
import artChemistry from '../../assets/badges/chemistry.webp';
import artPhysics from '../../assets/badges/physics.webp';
import artMaths from '../../assets/badges/maths.webp';
import artHardWorker from '../../assets/badges/hard-worker.webp';
import artWeeklyMaster from '../../assets/badges/weekly-master.webp';
import CachedPhoto from '../CachedPhoto';
import './engagement.css';

/**
 * What the student app's rings, streaks and badges look like, for the staff
 * screens that show them (Student 360, Batch Performance → Community).
 * The Learn ring is the outer one (teal), Practice the inner one (gold), as
 * in the app; both run 0 to 100 against the batch's daily targets.
 */

// The app's badge catalogue, in its order (community.dart). `art` is the app's own
// medal illustration (CrisprMobileApp assets/images/badges), scaled down.
export const BADGES = [
  { type: 'TOPPER', art: artTopper, name: 'Topper', icon: 'ti ti-trophy', how: 'Scored in the top 3 in a mock test.' },
  { type: 'HERO', art: artHero, name: 'Hero', icon: 'ti ti-crown', how: 'Most consistent: top 95th percentile overall.' },
  { type: 'BIOLOGY', art: artBiology, name: 'Biology Champ', icon: 'ti ti-heart', how: '90%+ accuracy in Biology questions.' },
  { type: 'CHEMISTRY', art: artChemistry, name: 'Chemistry Champ', icon: 'ti ti-star', how: '90%+ accuracy in Chemistry questions.' },
  { type: 'PHYSICS', art: artPhysics, name: 'Physics Champ', icon: 'ti ti-bolt', how: '90%+ accuracy in Physics questions.' },
  { type: 'MATHS', art: artMaths, name: 'Maths Champ', icon: 'ti ti-target', how: '90%+ accuracy in Maths questions.' },
  { type: 'HARD_WORKER', art: artHardWorker, name: 'Hard Worker', icon: 'ti ti-rocket', how: 'Completed all Previous Year Questions.' },
  { type: 'WEEKLY_MASTER', art: artWeeklyMaster, name: 'Weekly Master', icon: 'ti ti-medal', how: 'Completed weekly streaks consistently.' },
];
const BADGE_BY_TYPE = Object.fromEntries(BADGES.map((b) => [b.type, b]));
export const badgeInfo = (type) => BADGE_BY_TYPE[String(type || '').toUpperCase()]
  || { type, name: String(type || 'Badge').replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase()), icon: 'ti ti-medal', how: '' };

export const clampPct = (v) => Math.max(0, Math.min(100, Math.round(Number(v) || 0)));
export const plural = (n, word, many = `${word}s`) => `${Number(n).toLocaleString(instituteLocale())} ${Number(n) === 1 ? word : many}`;
export const initials = (name = '') => name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';

/** Seconds as "8h 40m", "45m" or "0m". */
export function duration(seconds) {
  const minutes = Math.round((Number(seconds) || 0) / 60);
  if (minutes < 60) return `${minutes}m`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

/** 'YYYY-MM-DD' (a day, no time zone) as "17 Dec" / "17 Dec 2026" / "Thu". */
export function dayText(iso, options = { day: 'numeric', month: 'short' }) {
  if (!iso) return '—';
  const date = new Date(`${String(iso).slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(date.getTime())) return String(iso);
  return date.toLocaleDateString(instituteLocale(), { ...options, timeZone: 'UTC' });
}

/** Epoch seconds as a day on the institute's calendar. */
export function epochDayText(epoch, options = { day: 'numeric', month: 'short', year: 'numeric' }) {
  if (!epoch) return '—';
  return new Date(Number(epoch) * 1000).toLocaleDateString(instituteLocale(), options);
}

function Arc({ size, radius, stroke, value, className }) {
  const c = 2 * Math.PI * radius;
  return (
    <>
      <circle className="eg-ring-track" cx={size / 2} cy={size / 2} r={radius} strokeWidth={stroke} />
      {value > 0 && (
        <circle
          className={`eg-ring-arc ${className}`}
          cx={size / 2} cy={size / 2} r={radius} strokeWidth={stroke}
          strokeDasharray={c} strokeDashoffset={c * (1 - value / 100)}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      )}
    </>
  );
}

/** The app's twin ring: Learn outside, Practice inside. `children` sit in the middle. */
export function TwinRing({ learn, practice, size = 120, stroke, children, label }) {
  const l = clampPct(learn);
  const p = clampPct(practice);
  const w = stroke || Math.max(3, Math.round(size / 11));
  const outer = (size - w) / 2;
  const inner = outer - w - Math.max(1.5, w / 4);
  return (
    <span className="eg-ring" style={{ width: size, height: size }} role="img" aria-label={label || `Learn ${l}%, Practice ${p}%`} title={label || `Learn ${l}% · Practice ${p}%`}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <Arc size={size} radius={outer} stroke={w} value={l} className="is-learn" />
        <Arc size={size} radius={inner} stroke={w} value={p} className="is-practice" />
      </svg>
      {children != null && <span className="eg-ring-center">{children}</span>}
    </span>
  );
}

export function RingLegend({ learn, practice, learnNote, practiceNote }) {
  return (
    <ul className="eg-legend">
      <li><i className="is-learn" /><span>Learn{learn != null && <b> {clampPct(learn)}%</b>}{learnNote && <small>{learnNote}</small>}</span></li>
      <li><i className="is-practice" /><span>Practice{practice != null && <b> {clampPct(practice)}%</b>}{practiceNote && <small>{practiceNote}</small>}</span></li>
    </ul>
  );
}

export function Avatar({ name, photo, size = 34 }) {
  return (
    <CachedPhoto
      className="eg-avatar"
      src={photo}
      style={{ width: size, height: size }}
      fallback={<span className="eg-avatar is-initials" style={{ width: size, height: size, fontSize: Math.round(size * 0.38) }}>{initials(name)}</span>}
    />
  );
}

/** A flame with the streak beside it; greyed out at zero. */
export function Streak({ days, suffix = true }) {
  const n = Number(days) || 0;
  return (
    <span className={`eg-streak${n > 0 ? '' : ' is-none'}`} title={`${plural(n, 'day')} in a row`}>
      <Icon className="fa fa-fire" /> {n}{suffix && <small> {n === 1 ? 'day' : 'days'}</small>}
    </span>
  );
}

/** A badge medallion with how many times it was earned. */
export function BadgeDot({ type, count, title }) {
  const info = badgeInfo(type);
  return (
    <span className={`eg-badge-dot is-${String(info.type).toLowerCase()}${info.art ? ' has-art' : ''}`} title={title || `${info.name}${count > 1 ? ` ×${count}` : ''}`}>
      {info.art ? <img src={info.art} alt="" draggable="false" /> : <Icon className={info.icon} />}
      {count > 1 && <b>{count}</b>}
    </span>
  );
}

/** A small labelled figure. */
export function Fact({ label, value, note, tone }) {
  return (
    <div className={`eg-fact${tone ? ` is-${tone}` : ''}`}>
      <span>{label}</span>
      <strong>{value}</strong>
      {note && <small>{note}</small>}
    </div>
  );
}
