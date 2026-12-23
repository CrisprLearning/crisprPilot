import React, { useCallback, useEffect, useState } from 'react';
import Icon from '../Icon';
import { tilesLoading } from '../SummaryTile';
import Select from '../Select';
import { apiError, apiFieldErrors } from '../../lib/api';
import useSubmitOnce from '../../lib/useSubmitOnce';
import { MATCH_STATUSES, REASON_MAX, STATE_META } from '../../lib/reconciliationApi';
import { instituteLocale } from '../../lib/localisation';
import { formatInstitute, timeZoneLabel } from '../../lib/instituteTime';

// Small pieces the tabs and drawers of Commerce → Reconciliation share.

// The tab's actions in the page header: the same piece Commerce → Expenses uses.
export { RowMenu, TabHeaderActions, actionLabel } from '../expenses/shared';

export function fmtDay(day) {
  if (!day) return '';
  const [y, m, d] = String(day).slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return '';
  // A calendar day, not a moment: written as it is, in the institute's locale.
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(instituteLocale(), { timeZone: 'UTC', year: 'numeric', month: 'short', day: 'numeric' });
}

export function fmtTime(epoch) {
  if (!epoch) return '';
  return formatInstitute(epoch);
}

/** "Exported on 5 Dec 2026, 3:10 pm IST." (the institute's clock and zone) for the header lines of an Excel file. */
export function exportStamp() {
  return `Exported on ${fmtTime(Math.floor(Date.now() / 1000))} ${timeZoneLabel()}.`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** '2026-11' → 'Nov 2026'. */
export function monthLabel(month) {
  const [year, index] = String(month || '').split('-').map(Number);
  return year && index ? `${MONTHS[index - 1]} ${year}` : String(month || '');
}

export function MatchPill({ status }) {
  const meta = MATCH_STATUSES[status] || { label: status, tone: 'revoked', icon: 'ti-help' };
  return <span className={`rf-pill is-${meta.tone}`}><Icon className={`ti ${meta.icon}`} /> {meta.label}</span>;
}

export function StatePill({ state }) {
  const meta = STATE_META[state] || STATE_META.open;
  return <span className={`rf-pill is-${meta.tone}`}><Icon className={`ti ${meta.icon}`} /> {meta.label}</span>;
}

export function StatCards({ items, loading = false, threeUp = false }) {
  return (
    <div className={`orders-stats-row crp-stats rc-stats ${threeUp ? 'rc-stats-three' : ''}`} {...tilesLoading(loading)}>
      {items.map((item) => (
        <div key={item.label} className="stat-card" data-testid={item.testId}>
          <div className={`stat-icon ${item.tone}`}><Icon className={`ti ${item.icon}`} /></div>
          <div className="stat-info"><h3>{loading ? '—' : item.value}</h3><p>{item.label}</p></div>
        </div>
      ))}
    </div>
  );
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

export function SkeletonRows({ rows = 6, columns }) {
  return (
    <tbody>
      {Array.from({ length: rows }).map((_, i) => (
        <tr key={`skel-${i}`}>{Array.from({ length: columns }).map((__, c) => <td key={c}><div className="orders-skeleton medium"><div className="orders-skeleton-shimmer" /></div></td>)}</tr>
      ))}
    </tbody>
  );
}

function pageNumbers(current, total) {
  const max = 5;
  let start = Math.max(1, current - Math.floor(max / 2));
  const end = Math.min(total, start + max - 1);
  if (end - start + 1 < max) start = Math.max(1, end - max + 1);
  const pages = [];
  for (let p = start; p <= end; p += 1) pages.push(p);
  return pages;
}

export function Pager({ page, pageSize, total, shown, onPage, onPageSize }) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const start = total === 0 ? 0 : (page - 1) * pageSize;
  return (
    <div className="pagination-container">
      <div className="pagination-info">
        <span>Showing {start + 1} to {Math.min(start + shown, total)} of {total} entries</span>
        <Select className="page-size-select" value={pageSize} onChange={(e) => onPageSize(Number(e.target.value))} aria-label="Rows per page">
          {[10, 25, 50, 100].map((s) => <option key={s} value={s}>Show {s}</option>)}
        </Select>
      </div>
      <div className="pagination-controls">
        <button type="button" className="pagination-btn" disabled={page === 1} onClick={() => onPage(Math.max(1, page - 1))}><Icon className="ti ti-angle-left" /> Previous</button>
        {pageNumbers(page, totalPages).map((n) => <button key={n} type="button" className={`pagination-btn ${page === n ? 'active' : ''}`} onClick={() => onPage(n)}>{n}</button>)}
        <button type="button" className="pagination-btn" disabled={page >= totalPages} onClick={() => onPage(Math.min(totalPages, page + 1))}>Next <Icon className="ti ti-angle-right" /></button>
      </div>
    </div>
  );
}

/**
 * A page of a list from the API, reloaded when the filters, the page or the
 * page size change. `load(filters, page, perPage, { signal })` answers
 * { rows, total, meta }. `enabled` false loads nothing (a bad date range).
 */
export function usePagedList(load, filters, fallback, enabled = true) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const key = JSON.stringify(filters);

  useEffect(() => { setPage(1); }, [key]);

  useEffect(() => {
    if (!enabled) { setLoading(false); return undefined; }
    const controller = new AbortController();
    setLoading(true);
    setError('');
    load(JSON.parse(key), page, pageSize, { signal: controller.signal })
      .then((data) => { setResult(data); setLoading(false); })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setError(apiError(err, fallback).message);
        setLoading(false);
      });
    return () => controller.abort();
  }, [load, key, page, pageSize, reloadKey, enabled, fallback]);

  const reload = useCallback(() => setReloadKey((n) => n + 1), []);
  return { page, setPage, pageSize, setPageSize: (size) => { setPageSize(size); setPage(1); }, result, loading, error, reload };
}

// ── Drawers ──────────────────────────────────────────────────────────────────

export function Drawer({ icon, title, busy, onClose, onSubmit, footer, children, testId, wide = false }) {
  return (
    <div className={`legacy-modal-backdrop is-drawer active rf-drawer rc-drawer ${wide ? 'rc-drawer-wide' : ''}`} role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
      <div className="legacy-modal-dialog" role="dialog" aria-modal="true" aria-label={title} data-testid={testId}>
        <div className="legacy-modal-header">
          <h3><Icon className={`ti ${icon}`} /> {title}</h3>
          <button type="button" className="legacy-modal-close" onClick={onClose} disabled={busy} aria-label="Close"><Icon className="ti ti-close" /></button>
        </div>
        <form className="form-modal rf-drawer-body" onSubmit={onSubmit || ((event) => event.preventDefault())} noValidate>
          <div className="legacy-modal-body">{children}</div>
          {footer ? <div className="legacy-modal-footer">{footer}</div> : null}
        </form>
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

export function Footer({ busy, onClose, label, busyLabel = 'Saving…', icon = 'ti-check', disabled = false, danger = false }) {
  return (
    <>
      <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={busy}>Cancel</button>
      <button type="submit" className={`legacy-btn ${danger ? 'legacy-btn-danger' : 'legacy-btn-success'}`} disabled={busy || disabled}><Icon className={`ti ${icon}`} /> {busy ? busyLabel : label}</button>
    </>
  );
}

// The API names a field as it is in the request; the forms use the same names.
export function serverErrors(err, fallback) {
  const fields = apiFieldErrors(err);
  return Object.keys(fields).length > 0 ? fields : { form: apiError(err, fallback).message };
}

export function FormError({ message }) {
  return message ? <p className="rf-note is-error" role="alert"><Icon className="ti ti-alert" /> <span>{message}</span></p> : null;
}

/**
 * A drawer that asks only for the reason of an action (resolve, ignore,
 * reopen, unlink). `send(reason, { idempotencyKey })` does the write.
 */
export function ReasonDrawer({ icon, title, label, busyLabel, summary, note, placeholder, send, onDone, onClose, testId = 'recon-reason-drawer' }) {
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const submitOnce = useSubmitOnce();

  function submit(event) {
    event.preventDefault();
    if (saving) return;
    const text = reason.trim();
    if (text.length < 3) { setErrors({ reason: 'Write the reason. It is kept in the audit trail.' }); return; }
    submitOnce(async (idempotencyKey) => {
      setSaving(true);
      try {
        onDone(await send(text, { idempotencyKey }));
      } catch (err) {
        setErrors(serverErrors(err, 'Could not save. Please try again.'));
        throw err;
      } finally {
        setSaving(false);
      }
    });
  }

  return (
    <Drawer icon={icon} title={title} busy={saving} onClose={onClose} onSubmit={submit} testId={testId} footer={<Footer busy={saving} onClose={onClose} label={label} busyLabel={busyLabel} icon={icon} />}>
      {summary}
      {note ? <p className="rf-note"><Icon className="ti ti-info-alt" /> <span>{note}</span></p> : null}
      <Field label="Reason" required error={errors.reason} hint={`${reason.length}/${REASON_MAX}. Kept in the audit trail.`}>
        <textarea className="float-control" rows={3} value={reason} maxLength={REASON_MAX} disabled={saving} placeholder={placeholder} onChange={(e) => { setReason(e.target.value); setErrors({}); }} data-testid="recon-reason-input" />
      </Field>
      <FormError message={errors.form} />
    </Drawer>
  );
}
