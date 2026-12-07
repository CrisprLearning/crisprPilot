import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import Icon from '../Icon';
import Select from '../Select';
import { instituteLocale } from '../../lib/localisation';
import { formatInstitute, instituteToday } from '../../lib/instituteTime';
import '../RefundPanels.css';
import './StaffKit.css';

// What the Staff, Staff Attendance, Staff Leave and Payroll pages share: the
// side drawer, a labelled field, a status pill, the stat cards, the row menu,
// the pager, a month stepper, toasts, and the date helpers. Dates are India
// dates; days are in halves.

export function Drawer({ icon, title, label, busy, wide, onClose, onSubmit, footer, children }) {
  const Body = onSubmit ? 'form' : 'div';
  return (
    <div className={`legacy-modal-backdrop is-drawer active rf-drawer stf-drawer${wide ? ' drawer-wide' : ''}`} role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
      <div className="legacy-modal-dialog" role="dialog" aria-modal="true" aria-label={label || title}>
        <div className="legacy-modal-header">
          <h3><Icon className={`ti ${icon}`} /> {title}</h3>
          <button type="button" className="legacy-modal-close" onClick={onClose} disabled={busy} aria-label="Close"><Icon className="ti ti-close" /></button>
        </div>
        <Body className="form-modal rf-drawer-body" {...(onSubmit ? { onSubmit, noValidate: true } : {})}>
          <div className="legacy-modal-body">{children}</div>
          <div className="legacy-modal-footer">{footer}</div>
        </Body>
      </div>
    </div>
  );
}

export function Field({ label, error, hint, required, children }) {
  return (
    <label className="field-cell rf-field">
      <div className={`float-field float-always ${error ? 'has-error' : ''}`}>
        {children}
        <span className="float-label">{label}{required ? <span className="req"> *</span> : null}</span>
      </div>
      {error ? <span className="co-field-error">{error}</span> : (hint ? <span className="rf-count" style={{ alignSelf: 'flex-start' }}>{hint}</span> : null)}
    </label>
  );
}

export function Pill({ meta, children }) {
  if (!meta) return null;
  return <span className={`rf-pill is-${meta.tone}`}>{meta.icon ? <Icon className={`ti ${meta.icon}`} /> : null} {children || meta.label}</span>;
}

/** A drawer section with the shared section heading. */
export function Section({ icon, title, aside, children, ...rest }) {
  return (
    <div className="asset-form-section stf-section" {...rest}>
      <div className="asset-form-section-title">{icon ? <Icon className={`ti ${icon}`} /> : null} {title}{aside ? <span className="stf-section-aside">{aside}</span> : null}</div>
      {children}
    </div>
  );
}

/** The summary row of a page: the shared stat cards. */
export function StatRow({ children, money = false, ...rest }) {
  const count = React.Children.toArray(children).length;
  return <div className={`orders-stats-row${count > 5 || (money && count > 4) ? ' is-many' : ''}${money ? ' is-money' : ''}`} style={{ '--stf-stats': Math.max(4, count) }} {...rest}>{children}</div>;
}

export function StatCard({ icon, tone = 'teal', value, label, sub }) {
  return (
    <div className="stat-card">
      <div className={`stat-icon ${tone}`}><Icon className={`ti ${icon}`} /></div>
      <div className="stat-info"><h3>{value}</h3><p>{label}</p>{sub ? <small className="stf-stat-sub">{sub}</small> : null}</div>
    </div>
  );
}

/**
 * The three-dot menu of a table row. Its children are `kebab-dropdown-item`
 * buttons. The menu is placed against the viewport, so a table that scrolls
 * sideways in its container does not cut it off; it opens upward when there
 * is no room below, and closes on Escape, a click outside, a scroll or a pick.
 */
export function RowMenu({ label, children }) {
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState(null);
  const rootRef = useRef(null);
  const menuRef = useRef(null);
  useLayoutEffect(() => {
    if (!open) { setPlace(null); return; }
    const button = rootRef.current.querySelector('.kebab-button').getBoundingClientRect();
    const menu = menuRef.current.getBoundingClientRect();
    const below = button.bottom + 6 + menu.height <= window.innerHeight - 8;
    setPlace({
      position: 'fixed', right: 'auto',
      left: Math.max(8, Math.min(button.right, window.innerWidth - 8) - menu.width),
      top: below ? button.bottom + 6 : Math.max(8, button.top - 6 - menu.height),
    });
  }, [open]);
  useEffect(() => {
    if (!open) return undefined;
    const close = () => setOpen(false);
    const onDown = (event) => { if (rootRef.current && !rootRef.current.contains(event.target)) close(); };
    const onKey = (event) => { if (event.key === 'Escape') close(); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [open]);
  return (
    <div className="kebab-menu-container" ref={rootRef}>
      <button type="button" className="kebab-button" aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((current) => !current)}><Icon className="ti ti-more-alt" /></button>
      <div ref={menuRef} className={`kebab-dropdown ${open ? 'active' : ''}`} role="menu" style={open ? (place || { position: 'fixed', visibility: 'hidden' }) : undefined} onClick={() => setOpen(false)}>{children}</div>
    </div>
  );
}

export function FormError({ message }) {
  return message ? <p className="rf-note is-error" role="alert"><Icon className="ti ti-alert" /> <span>{message}</span></p> : null;
}

export function LoadError({ title, message, onRetry }) {
  return (
    <div className="empty-state" role="alert">
      <Icon className="ti ti-alert" />
      <h4>{title}</h4>
      <p>{message}</p>
      <button type="button" className="legacy-btn legacy-btn-default" onClick={onRetry}><Icon className="ti ti-reload" /> Retry</button>
    </div>
  );
}

export function SkeletonRows({ rows = 5, columns }) {
  return (
    <tbody>
      {Array.from({ length: rows }).map((_, r) => (
        <tr key={r}>{Array.from({ length: columns }).map((__, c) => <td key={c}><div className="orders-skeleton medium"><div className="orders-skeleton-shimmer" /></div></td>)}</tr>
      ))}
    </tbody>
  );
}

export function Pager({ page, lastPage, total, shown, pageSize, onPage, onPageSize }) {
  if (!total) return null;
  const start = (page - 1) * pageSize;
  const max = 5;
  let first = Math.max(1, page - Math.floor(max / 2));
  const last = Math.min(lastPage, first + max - 1);
  if (last - first + 1 < max) first = Math.max(1, last - max + 1);
  const numbers = [];
  for (let n = first; n <= last; n += 1) numbers.push(n);
  return (
    <div className="pagination-container">
      <div className="pagination-info">
        <span>Showing {start + 1} to {Math.min(start + shown, total)} of {total} entries</span>
        <Select className="page-size-select" value={pageSize} onChange={(event) => onPageSize(Number(event.target.value))} aria-label="Rows per page">
          {[10, 20, 50, 100].map((size) => <option key={size} value={size}>Show {size}</option>)}
        </Select>
      </div>
      <div className="pagination-controls">
        <button type="button" className="pagination-btn" disabled={page === 1} onClick={() => onPage(page - 1)}><Icon className="ti ti-angle-left" /> Previous</button>
        {numbers.map((n) => <button key={n} type="button" className={`pagination-btn ${page === n ? 'active' : ''}`} onClick={() => onPage(n)}>{n}</button>)}
        <button type="button" className="pagination-btn" disabled={page >= lastPage} onClick={() => onPage(page + 1)}>Next <Icon className="ti ti-angle-right" /></button>
      </div>
    </div>
  );
}

/** Previous month, the month itself (the toolbar's date field), next month. */
export function MonthStepper({ value, max, onChange }) {
  return (
    <div className="stf-month" role="group" aria-label="Month">
      <button type="button" className="pagination-btn" onClick={() => onChange(shiftMonth(value, -1))} aria-label="Previous month" title="Previous month"><Icon className="ti ti-angle-left" /></button>
      <label className="co-date-filter">Month
        <input type="month" value={value} max={max} onChange={(event) => { if (event.target.value) onChange(event.target.value); }} aria-label="Month" />
      </label>
      <button type="button" className="pagination-btn" disabled={Boolean(max) && value >= max} onClick={() => onChange(shiftMonth(value, 1))} aria-label="Next month" title="Next month"><Icon className="ti ti-angle-right" /></button>
    </div>
  );
}

export function useToasts() {
  const [toasts, setToasts] = useState([]);
  const idRef = useRef(0);
  const showToast = useCallback((type, title, message) => {
    idRef.current += 1;
    const id = idRef.current;
    setToasts((current) => [...current, { id, type, title, message }]);
    window.setTimeout(() => setToasts((current) => current.filter((toast) => toast.id !== id)), 6000);
  }, []);
  const dismiss = useCallback((id) => setToasts((current) => current.filter((toast) => toast.id !== id)), []);
  return { toasts, showToast, dismiss };
}

// ── Dates ─────────────────────────────────────────────────────────────────────

// Days and times are the institute's (Settings → Localisation, src/lib/instituteTime.js).
// A YYYY-MM-DD is a calendar day, not a moment, so it is written as it is (on UTC).

/** Today on the institute's calendar as YYYY-MM-DD. */
export function todayInstitute() {
  return instituteToday();
}

export function shiftMonth(month, by) {
  const [year, m] = month.split('-').map(Number);
  const date = new Date(Date.UTC(year, m - 1 + by, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** "2026-11" as "November 2026". */
export function monthLabel(month) {
  if (!month) return '';
  const [year, m] = month.split('-').map(Number);
  return new Date(Date.UTC(year, m - 1, 1)).toLocaleString(instituteLocale(), { timeZone: 'UTC', month: 'long', year: 'numeric' });
}

/** "2026-11-05" as "5 Nov 2026" (or "Thu, 5 Nov 2026" with the weekday). */
export function fmtDate(date, { weekday = false, year = true } = {}) {
  if (!date) return '-';
  const [y, m, d] = String(date).slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(instituteLocale(), { timeZone: 'UTC', day: 'numeric', month: 'short', ...(year ? { year: 'numeric' } : {}), ...(weekday ? { weekday: 'short' } : {}) });
}

/** Epoch seconds as a date and time on the institute's clock. */
export function fmtMoment(epoch) {
  if (!epoch) return '-';
  return formatInstitute(epoch) || '-';
}

/** Epoch milliseconds as a time of day on the institute's clock, such as 9:20 am. */
export function fmtTime(ms) {
  if (!ms) return '-';
  return formatInstitute(ms, { hour: 'numeric', minute: '2-digit' }) || '-';
}

export function fmtMinutes(minutes) {
  if (minutes === null || minutes === undefined) return '-';
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`;
}

/** 1 as "1 day", 0.5 as "0.5 day", 2.5 as "2.5 days". */
export function fmtDays(days) {
  const n = Number(days) || 0;
  return `${n} day${n > 1 ? 's' : ''}`;
}

/** Open a Blob in a new tab, or save it when a filename is given. */
export function openBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  if (filename) anchor.download = filename; else { anchor.target = '_blank'; anchor.rel = 'noopener'; }
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60000);
}
