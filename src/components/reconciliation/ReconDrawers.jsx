import React, { useEffect, useMemo, useRef, useState } from 'react';
import Icon from '../Icon';
import Select from '../Select';
import { apiError } from '../../lib/api';
import useSubmitOnce from '../../lib/useSubmitOnce';
import { formatMoney } from '../../lib/money';
import { instituteToday } from '../../lib/instituteTime';
import {
  BANK_NOTE_MAX, FILE_ACCEPT, FILE_MAX_BYTES, REASON_MAX, UPLOAD_FIELDS, fetchSettlements, getSettlement, linkLine, previewSettlementFile, reopenLine,
  resolveLine, saveReconciliationSettings, searchPortalPayments, setBankCredit, unlinkLine, uploadSettlementFile,
} from '../../lib/reconciliationApi';
import { Drawer, Field, Footer, FormError, MatchPill, ReasonDrawer, RowMenu, StatePill, fmtDay, fmtTime, serverErrors } from './shared';

// The side drawers of Commerce → Reconciliation (src/lib/reconciliationApi.js):
//
//   SettlementDrawer  the lines of a settlement, its bank credit and its audit trail
//   FetchDrawer       fetch settlements from the gateway for a date range
//   UploadDrawer      upload a settlement report and choose its columns
//   BankDrawer        tick or untick "credited in bank"
//   SettingsDrawer    the reconciliation settings
//   LineActionHost    link, unlink, resolve, ignore or reopen a settlement line
//
// None of them changes a payment: they only record what was decided here.

const EVENT_LABELS = {
  imported: 'Imported', linked: 'Linked by hand', unlinked: 'Link removed', resolved: 'Marked resolved', ignored: 'Marked ignored', reopened: 'Reopened',
  bank_credited: 'Marked credited in bank', bank_uncredited: 'Bank credit removed',
};

function LineSummary({ line }) {
  return (
    <dl className="rf-summary">
      <div><dt>{line.type === 'refund' ? 'Refund id' : 'Payment id'}</dt><dd className="is-mono">{line.entityId}</dd></div>
      <div><dt>Settlement</dt><dd><span className="rc-mono">{line.settlement.settlementId}</span><small>{fmtDay(line.settlement.settledOn)}</small></dd></div>
      <div><dt>In the settlement</dt><dd className="rf-amount">{formatMoney(line.amount, { currency: line.currency })}</dd></div>
      <div><dt>In the portal</dt><dd className="rf-amount">{line.portalAmount === null ? 'Not found' : formatMoney(line.portalAmount, { currency: line.currency })}</dd></div>
      <div className="is-wide"><dt>Issue</dt><dd><MatchPill status={line.matchStatus} />{line.matchReason ? <small>{line.matchReason}</small> : null}</dd></div>
    </dl>
  );
}

/**
 * The actions a line offers. `onAction(kind, line)` opens the drawer for it.
 * `menu` folds them into the table's three-dot menu (the Issues list, where an
 * open line has three); the settlement drawer keeps them as small buttons.
 */
export function LineActions({ line, canManage, onAction, menu = false }) {
  if (!canManage) return <span className="rf-readonly">View only</span>;
  const { can } = line;
  if (!can.link && !can.unlink && !can.resolve && !can.reopen) return null;
  if (menu) {
    return (
      <RowMenu label={`Actions for ${line.entityId}`} testId={`recon-line-menu-${line.id}`} actions={[
        can.link && { key: 'link', icon: 'ti-link', label: 'Link', testId: `recon-line-link-${line.id}`, onSelect: () => onAction('link', line) },
        can.unlink && { key: 'unlink', icon: 'ti-close', label: 'Unlink', testId: `recon-line-unlink-${line.id}`, onSelect: () => onAction('unlink', line) },
        can.resolve && { key: 'resolved', icon: 'ti-check', label: 'Resolve', testId: `recon-line-resolve-${line.id}`, onSelect: () => onAction('resolved', line) },
        can.resolve && { key: 'ignored', icon: 'ti-na', label: 'Ignore', testId: `recon-line-ignore-${line.id}`, onSelect: () => onAction('ignored', line) },
        can.reopen && { key: 'reopen', icon: 'ti-reload', label: 'Reopen', testId: `recon-line-reopen-${line.id}`, onSelect: () => onAction('reopen', line) },
      ]} />
    );
  }
  return (
    <div className="rf-row-actions">
      {can.link ? <button type="button" className="legacy-btn legacy-btn-default" onClick={() => onAction('link', line)} data-testid={`recon-line-link-${line.id}`}><Icon className="ti ti-link" /> Link</button> : null}
      {can.unlink ? <button type="button" className="legacy-btn legacy-btn-default" onClick={() => onAction('unlink', line)} data-testid={`recon-line-unlink-${line.id}`}><Icon className="ti ti-close" /> Unlink</button> : null}
      {can.resolve ? <button type="button" className="legacy-btn legacy-btn-success" onClick={() => onAction('resolved', line)} data-testid={`recon-line-resolve-${line.id}`}><Icon className="ti ti-check" /> Resolve</button> : null}
      {can.resolve ? <button type="button" className="legacy-btn legacy-btn-default" onClick={() => onAction('ignored', line)} data-testid={`recon-line-ignore-${line.id}`}><Icon className="ti ti-na" /> Ignore</button> : null}
      {can.reopen ? <button type="button" className="legacy-btn legacy-btn-default" onClick={() => onAction('reopen', line)} data-testid={`recon-line-reopen-${line.id}`}><Icon className="ti ti-reload" /> Reopen</button> : null}
    </div>
  );
}

/** Renders the drawer of the action in progress on a line. `onDone(line, title, message)` after the write. */
export function LineActionHost({ action, onClose, onDone }) {
  if (!action) return null;
  const { kind, line } = action;
  const summary = <LineSummary line={line} />;
  if (kind === 'link') return <LinkDrawer line={line} onClose={onClose} onDone={(updated) => onDone(updated, 'Line Linked', updated.matchStatus === 'matched' ? 'The line is matched to the portal record you chose.' : 'Linked. The amounts still differ, so the issue stays open.')} />;
  if (kind === 'unlink') {
    return <ReasonDrawer icon="ti-close" title="Remove The Link" label="Remove Link" busyLabel="Removing…" summary={summary} note="The line is matched by the gateway id again. The payment itself is not changed." send={(reason, options) => unlinkLine(line.id, reason, options)} onClose={onClose} onDone={(updated) => onDone(updated, 'Link Removed', 'The line is matched by its gateway id again.')} />;
  }
  if (kind === 'reopen') {
    return <ReasonDrawer icon="ti-reload" title="Reopen Issue" label="Reopen" busyLabel="Reopening…" summary={summary} send={(reason, options) => reopenLine(line.id, reason, options)} onClose={onClose} onDone={(updated) => onDone(updated, 'Issue Reopened', 'It is back in the open issues.')} />;
  }
  const resolved = kind === 'resolved';
  return (
    <ReasonDrawer
      icon={resolved ? 'ti-check' : 'ti-na'}
      title={resolved ? 'Mark Resolved' : 'Mark Ignored'}
      label={resolved ? 'Mark Resolved' : 'Mark Ignored'}
      busyLabel="Saving…"
      summary={summary}
      note={resolved ? 'Use this when the difference was dealt with outside this screen. Nothing is changed on the payment.' : 'Use this when the line needs no action, such as a test payment. Nothing is changed on the payment.'}
      placeholder={resolved ? 'What was done about it' : 'Why it needs no action'}
      send={(reason, options) => resolveLine(line.id, kind, reason, options)}
      onClose={onClose}
      onDone={(updated) => onDone(updated, resolved ? 'Marked Resolved' : 'Marked Ignored', 'The reason is kept in the audit trail.')}
    />
  );
}

// ── Link a line to a portal record ───────────────────────────────────────────

function LinkDrawer({ line, onClose, onDone }) {
  const isRefund = line.type === 'refund';
  const [query, setQuery] = useState('');
  const [results, setResults] = useState(null);
  const [searching, setSearching] = useState(false);
  const [picked, setPicked] = useState(null);
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const submitOnce = useSubmitOnce();

  useEffect(() => {
    const text = query.trim();
    if (text.length < 3) { setResults(null); setSearching(false); return undefined; }
    const controller = new AbortController();
    setSearching(true);
    const timer = window.setTimeout(() => {
      searchPortalPayments(isRefund ? 'refund' : 'payment', text, { signal: controller.signal })
        .then((rows) => { setResults(rows); setSearching(false); })
        .catch((err) => { if (!controller.signal.aborted) { setErrors({ form: apiError(err, 'Could not search the portal.').message }); setSearching(false); } });
    }, 300);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [query, isRefund]);

  function submit(event) {
    event.preventDefault();
    if (saving) return;
    const found = {};
    if (!picked) found.ref = `Search and choose the ${isRefund ? 'refund' : 'payment'} to link.`;
    if (reason.trim().length < 3) found.reason = 'Write the reason. It is kept in the audit trail.';
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    submitOnce(async (idempotencyKey) => {
      setSaving(true);
      try {
        onDone(await linkLine(line.id, { source: picked.source, ref: picked.ref, reason: reason.trim() }, { idempotencyKey }));
      } catch (err) {
        setErrors(serverErrors(err, 'Could not link the line.'));
        throw err;
      } finally {
        setSaving(false);
      }
    });
  }

  const differs = picked && picked.amount !== line.amount;

  return (
    <Drawer icon="ti-link" title="Link To A Portal Record" busy={saving} onClose={onClose} onSubmit={submit} testId="recon-link-drawer" footer={<Footer busy={saving} onClose={onClose} label="Link" busyLabel="Linking…" icon="ti-link" />}>
      <LineSummary line={line} />
      <Field label={isRefund ? 'Find the refund' : 'Find the payment'} required error={errors.ref || errors.source} hint={isRefund ? 'Search by refund id, payment id or student name.' : 'Search by gateway payment id, order number or student name.'}>
        <input type="text" className="float-control" value={query} maxLength={80} disabled={saving} placeholder="At least 3 characters" onChange={(e) => { setQuery(e.target.value); setPicked(null); setErrors({}); }} data-testid="recon-link-search" />
      </Field>
      {searching ? <p className="rf-count">Searching…</p> : null}
      {results && results.length === 0 && !searching ? <p className="rf-note is-warning"><Icon className="ti ti-alert" /> <span>No {isRefund ? 'refund' : 'gateway payment'} in the portal matches.</span></p> : null}
      {results && results.length > 0 ? (
        <ul className="rc-pick-list" data-testid="recon-link-results">
          {results.map((row) => {
            const on = picked && picked.source === row.source && picked.ref === row.ref;
            return (
              <li key={`${row.source}-${row.ref}`}>
                <button type="button" className={`rc-pick ${on ? 'is-on' : ''}`} disabled={saving || row.settled} onClick={() => { setPicked(row); setErrors({}); }} data-testid={`recon-link-pick-${row.source}-${row.ref}`}>
                  <span className="rc-pick-main"><b>{row.label}</b><small>{[row.customerName, row.gatewayRefundId || row.gatewayPaymentId, fmtDay(row.paidOn)].filter(Boolean).join(' · ')}</small></span>
                  <span className="rc-pick-amount">{formatMoney(row.amount, { currency: row.currency })}{row.settled ? <small>Already on a settlement</small> : null}</span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
      {differs ? <p className="rf-note is-warning"><Icon className="ti ti-alert" /> <span>The portal recorded {formatMoney(picked.amount, { currency: picked.currency })} and the settlement says {formatMoney(line.amount, { currency: line.currency })}. After linking, the line stays an open {isRefund ? 'refund' : 'amount'} mismatch.</span></p> : null}
      <Field label="Reason" required error={errors.reason} hint={`${reason.length}/${REASON_MAX}. Kept in the audit trail.`}>
        <textarea className="float-control" rows={3} value={reason} maxLength={REASON_MAX} disabled={saving} placeholder="Why this record is the one the gateway settled" onChange={(e) => { setReason(e.target.value); setErrors((prev) => ({ ...prev, reason: '', form: '' })); }} data-testid="recon-reason-input" />
      </Field>
      <p className="rf-note"><Icon className="ti ti-info-alt" /> <span>Linking does not change the payment. It only tells this screen which record the line belongs to.</span></p>
      <FormError message={errors.form} />
    </Drawer>
  );
}

// ── A settlement ─────────────────────────────────────────────────────────────

export function SettlementDrawer({ settlementId, canManage, onClose, onChanged, showToast }) {
  const [settlement, setSettlement] = useState(null);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [action, setAction] = useState(null);
  const [bank, setBank] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setError('');
    getSettlement(settlementId, { signal: controller.signal })
      .then(setSettlement)
      .catch((err) => { if (!controller.signal.aborted) setError(apiError(err, 'Could not load the settlement.').message); });
    return () => controller.abort();
  }, [settlementId, reloadKey]);

  function changed(title, message) {
    setAction(null);
    setBank(false);
    showToast('success', title, message);
    setReloadKey((n) => n + 1);
    onChanged();
  }

  const lines = settlement?.lines || [];

  return (
    <>
      <Drawer icon="ti-receipt" title="Settlement" onClose={onClose} testId="recon-settlement-drawer" wide footer={<button type="button" className="legacy-btn legacy-btn-default" onClick={onClose}>Close</button>}>
        {error ? <FormError message={error} /> : null}
        {!settlement && !error ? <p className="rf-count">Loading…</p> : null}
        {settlement ? (
          <>
            <dl className="rf-summary rc-summary-4">
              <div><dt>Settlement id</dt><dd><span className="rc-mono">{settlement.settlementId}</span><small>{settlement.gatewayLabel} · {settlement.source === 'upload' ? `Uploaded${settlement.fileName ? ` (${settlement.fileName})` : ''}` : 'Fetched from the gateway'}</small></dd></div>
              <div><dt>Settled on</dt><dd>{fmtDay(settlement.settledOn)}<small>{settlement.utr ? <>UTR <span className="rc-mono">{settlement.utr}</span></> : 'No UTR'}</small></dd></div>
              <div><dt>Gross</dt><dd>{formatMoney(settlement.gross, { currency: settlement.currency })}<small>Payments {formatMoney(settlement.payments, { currency: settlement.currency })}{settlement.refunds > 0 ? `, refunds ${formatMoney(settlement.refunds, { currency: settlement.currency })}` : ''}{settlement.adjustments !== 0 ? `, adjustments ${settlement.adjustments < 0 ? '− ' : ''}${formatMoney(Math.abs(settlement.adjustments))}` : ''}</small></dd></div>
              <div><dt>Net to bank</dt><dd className="rf-amount">{formatMoney(settlement.net, { currency: settlement.currency })}<small>Fees {formatMoney(settlement.fee, { currency: settlement.currency })} + GST {formatMoney(settlement.tax, { currency: settlement.currency })}</small></dd></div>
            </dl>

            <div className="rc-bank-row" data-testid="recon-bank-row">
              {settlement.bank.credited
                ? <span className="rf-pill is-refunded"><Icon className="ti ti-check" /> Credited in bank on {fmtDay(settlement.bank.creditedOn)}</span>
                : <span className="rf-pill is-pending"><Icon className="ti ti-time" /> Not checked against the bank yet</span>}
              {settlement.bank.note ? <span className="rf-count">{settlement.bank.note}</span> : null}
              {canManage ? <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setBank(true)} data-testid="recon-bank-button"><Icon className="ti ti-credit-card" /> {settlement.bank.credited ? 'Change Bank Credit' : 'Mark Credited In Bank'}</button> : null}
            </div>

            <h4 className="rc-section-title">Lines ({lines.length}){settlement.openIssues > 0 ? <span className="rf-pill is-rejected">{settlement.openIssues} open {settlement.openIssues === 1 ? 'issue' : 'issues'}</span> : null}</h4>
            <div className="rc-lines-wrap">
              <table className="students-table crp-table rc-table rc-lines-table" data-testid="recon-settlement-lines">
                <thead>
                  <tr><th>Type</th><th>Gateway id</th><th className="crp-num">Amount</th><th className="crp-num">Fee + GST</th><th>Portal record</th><th>Match</th><th className="actions-column">Actions</th></tr>
                </thead>
                <tbody>
                  {lines.map((line) => (
                    <tr key={line.id} data-testid={`recon-line-${line.id}`}>
                      <td className="rc-cap">{line.type}</td>
                      <td><span className="rc-mono">{line.entityId}</span>{line.type === 'refund' && line.paymentId ? <div className="profile-subtext rc-mono">of {line.paymentId}</div> : null}{line.description ? <div className="profile-subtext">{line.description}</div> : null}</td>
                      <td className="crp-num">{line.type === 'payment' ? formatMoney(line.amount, { currency: line.currency }) : `− ${formatMoney(line.debit || line.amount)}`}</td>
                      <td className="crp-num">{line.fee + line.tax > 0 ? <>{formatMoney(line.fee, { currency: line.currency })}<div className="profile-subtext">GST {formatMoney(line.tax, { currency: line.currency })}</div></> : ''}</td>
                      <td>
                        {line.portal ? <><div>{line.portal.label}</div><div className="profile-subtext">{[line.portal.customerName, formatMoney(line.portal.amount, { currency: line.portal.currency })].filter(Boolean).join(' · ')}</div></> : <span className="profile-subtext">{line.type === 'adjustment' ? 'Nothing to match' : 'None'}</span>}
                      </td>
                      <td>
                        <MatchPill status={line.matchStatus} />
                        {line.matchedBy === 'manual' ? <span className="rf-mine">By hand</span> : null}
                        {line.state !== 'ok' && line.state !== 'open' ? <div className="rc-state-line"><StatePill state={line.state} /></div> : null}
                        {line.matchReason && line.matchStatus !== 'matched' ? <div className="profile-subtext">{line.matchReason}</div> : null}
                        {line.stateNote ? <div className="profile-subtext">Note: {line.stateNote}</div> : null}
                      </td>
                      <td className="actions-column"><LineActions line={line} canManage={canManage} onAction={(kind, row) => setAction({ kind, line: row })} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <h4 className="rc-section-title">Audit trail</h4>
            <ul className="rc-events" data-testid="recon-settlement-events">
              {settlement.events.map((event) => {
                const line = event.lineId ? lines.find((row) => row.id === event.lineId) : null;
                return (
                  <li key={event.id}>
                    <b>{EVENT_LABELS[event.action] || event.action}</b>
                    {line ? <span className="rc-mono"> {line.entityId}</span> : null}
                    <span className="rf-count"> · {event.by?.name || (event.by?.id === 'SYSTEM' ? 'Scheduled fetch' : event.by?.id) || 'System'} · {fmtTime(event.at)}</span>
                    {event.note ? <div className="profile-subtext">{event.note}</div> : null}
                  </li>
                );
              })}
            </ul>
          </>
        ) : null}
      </Drawer>
      <LineActionHost action={action} onClose={() => setAction(null)} onDone={(updated, title, message) => changed(title, message)} />
      {bank && settlement ? <BankDrawer settlement={settlement} onClose={() => setBank(false)} onDone={(updated) => changed(updated.bank.credited ? 'Marked Credited In Bank' : 'Bank Credit Removed', `${updated.settlementId} · ${formatMoney(updated.net, { currency: updated.currency })}`)} /> : null}
    </>
  );
}

// The unit a settlement file's amounts are in: 'major' (1,234.50) or 'minor'
// (123450) units of the institute's currency. 'rupees' / 'paise' are the
// older names, still read by the API; a preset that sends one is mapped.
const AMOUNT_UNIT_EXAMPLE = 123450;
function amountUnitOf(unit) {
  if (unit === 'rupees') return 'major';
  if (unit === 'paise') return 'minor';
  return unit === 'minor' ? 'minor' : 'major';
}

// ── Bank credit ──────────────────────────────────────────────────────────────

export function BankDrawer({ settlement, today, onClose, onDone }) {
  const was = settlement.bank.credited;
  const [form, setForm] = useState({ credited: true, creditedOn: settlement.bank.creditedOn || '', note: settlement.bank.note || '' });
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const submitOnce = useSubmitOnce();
  const max = today || instituteToday();

  function setField(name, value) {
    setForm((prev) => ({ ...prev, [name]: value }));
    setErrors((prev) => ({ ...prev, [name]: '', form: '' }));
  }

  function submit(event) {
    event.preventDefault();
    if (saving) return;
    const found = {};
    if (form.credited && !form.creditedOn) found.creditedOn = 'Enter the day the bank shows the credit.';
    if (form.credited && form.creditedOn > max) found.creditedOn = 'The bank date is in the future.';
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    submitOnce(async (idempotencyKey) => {
      setSaving(true);
      try {
        onDone(await setBankCredit(settlement.id, form.credited ? { credited: true, creditedOn: form.creditedOn, note: form.note.trim() || null } : { credited: false, note: form.note.trim() || null }, { idempotencyKey }));
      } catch (err) {
        setErrors(serverErrors(err, 'Could not save the bank credit.'));
        throw err;
      } finally {
        setSaving(false);
      }
    });
  }

  return (
    <Drawer icon="ti-credit-card" title="Credited In Bank" busy={saving} onClose={onClose} onSubmit={submit} testId="recon-bank-drawer" footer={<Footer busy={saving} onClose={onClose} label={form.credited ? 'Mark Credited' : 'Remove Bank Credit'} danger={!form.credited} />}>
      <dl className="rf-summary">
        <div><dt>Settlement</dt><dd><span className="rc-mono">{settlement.settlementId}</span><small>{fmtDay(settlement.settledOn)}</small></dd></div>
        <div><dt>UTR</dt><dd className="is-mono">{settlement.utr || 'None'}</dd></div>
        <div className="is-wide"><dt>Net the bank should show</dt><dd className="rf-amount">{formatMoney(settlement.net, { currency: settlement.currency })}</dd></div>
      </dl>
      {was ? (
        <div className="exp-seg rc-seg" role="group" aria-label="Bank credit">
          <button type="button" className={form.credited ? 'is-on' : ''} disabled={saving} onClick={() => setField('credited', true)}>Credited</button>
          <button type="button" className={!form.credited ? 'is-on' : ''} disabled={saving} onClick={() => setField('credited', false)} data-testid="recon-bank-untick">Not credited</button>
        </div>
      ) : null}
      {form.credited ? (
        <Field label="Date in the bank statement" required error={errors.creditedOn}>
          <input type="date" className="float-control" value={form.creditedOn} max={max} disabled={saving} onChange={(e) => setField('creditedOn', e.target.value)} data-testid="recon-bank-date" />
        </Field>
      ) : <p className="rf-note is-warning"><Icon className="ti ti-alert" /> <span>The tick and its bank date are removed. The audit trail keeps both.</span></p>}
      <Field label="Note" error={errors.note} hint="Optional. The bank account, or what you checked.">
        <input type="text" className="float-control" value={form.note} maxLength={BANK_NOTE_MAX} disabled={saving} onChange={(e) => setField('note', e.target.value)} data-testid="recon-bank-note" />
      </Field>
      <FormError message={errors.form} />
    </Drawer>
  );
}

// ── Fetch from the gateway ───────────────────────────────────────────────────

function shiftDay(day, by) {
  const [y, m, d] = day.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + by));
  return date.toISOString().slice(0, 10);
}

export function FetchDrawer({ options, onClose, onDone }) {
  const fetchable = options.gateways.filter((gateway) => gateway.canFetch);
  const [form, setForm] = useState({ gateway: fetchable[0]?.name || '', from: options.today ? shiftDay(options.today, -6) : '', to: options.today });
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const submitOnce = useSubmitOnce();
  const gateway = fetchable.find((item) => item.name === form.gateway);

  function setField(name, value) {
    setForm((prev) => ({ ...prev, [name]: value }));
    setErrors((prev) => ({ ...prev, [name]: '', form: '' }));
  }

  function submit(event) {
    event.preventDefault();
    if (saving) return;
    const found = {};
    if (!form.from) found.from = 'Choose the first day.';
    if (!form.to) found.to = 'Choose the last day.';
    if (form.from && form.to && form.from > form.to) found.to = 'The To date is before the From date.';
    if (form.from && form.to && form.from <= form.to && (Date.parse(form.to) - Date.parse(form.from)) / 86400000 + 1 > options.maxFetchDays) found.to = `Fetch at most ${options.maxFetchDays} days at a time.`;
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    submitOnce(async (idempotencyKey) => {
      setSaving(true);
      try {
        onDone(await fetchSettlements({ gateway: form.gateway, from: form.from, to: form.to }, { idempotencyKey }));
      } catch (err) {
        setErrors(serverErrors(err, 'Could not fetch the settlements.'));
        throw err;
      } finally {
        setSaving(false);
      }
    });
  }

  return (
    <Drawer icon="ti-download" title="Fetch Settlements" busy={saving} onClose={onClose} onSubmit={submit} testId="recon-fetch-drawer" footer={<Footer busy={saving} onClose={onClose} label="Fetch" busyLabel="Fetching…" icon="ti-download" disabled={!gateway || !gateway.configured} />}>
      <p className="rf-note"><Icon className="ti ti-info-alt" /> <span>Reads what the gateway paid out on each day of the range and matches every line against the payments recorded in the portal. A settlement already stored is updated, never added twice.</span></p>
      <Field label="Gateway" required error={errors.gateway}>
        <Select className="float-control" value={form.gateway} onChange={(e) => setField('gateway', e.target.value)} aria-label="Gateway" disabled={saving}>
          {fetchable.map((item) => <option key={item.name} value={item.name}>{item.label}</option>)}
        </Select>
      </Field>
      {gateway && !gateway.configured ? <p className="rf-note is-warning"><Icon className="ti ti-alert" /> <span>{gateway.label} has no API key in Settings → Payments. Add it there, or upload the settlement report instead.</span></p> : null}
      <div className="exp-grid rc-grid">
        <Field label="From" required error={errors.from}>
          <input type="date" className="float-control" value={form.from} max={form.to || options.today || undefined} disabled={saving} onChange={(e) => setField('from', e.target.value)} data-testid="recon-fetch-from" />
        </Field>
        <Field label="To" required error={errors.to}>
          <input type="date" className="float-control" value={form.to} min={form.from || undefined} max={options.today || undefined} disabled={saving} onChange={(e) => setField('to', e.target.value)} data-testid="recon-fetch-to" />
        </Field>
      </div>
      <p className="rf-count" style={{ alignSelf: 'flex-start' }}>Up to {options.maxFetchDays} days at a time. Other gateways have no settlement API here: upload their report.</p>
      <FormError message={errors.form} />
    </Drawer>
  );
}

// ── Upload a report ──────────────────────────────────────────────────────────

export function UploadDrawer({ options, onClose, onDone }) {
  const fileRef = useRef(null);
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [reading, setReading] = useState(false);
  const [presetKey, setPresetKey] = useState('razorpay');
  const [form, setForm] = useState({ gateway: 'razorpay', amountUnit: 'major', feeIncludesTax: true, settledOn: '' });
  const [mapping, setMapping] = useState({});
  const [errors, setErrors] = useState({});
  const [rowErrors, setRowErrors] = useState(null);
  const [saving, setSaving] = useState(false);
  const submitOnce = useSubmitOnce();
  const preset = useMemo(() => options.presets.find((item) => item.key === presetKey), [options.presets, presetKey]);

  function applyPreset(key, from = preview) {
    const chosen = options.presets.find((item) => item.key === key);
    setPresetKey(key);
    if (chosen) setForm((prev) => ({ ...prev, gateway: chosen.gateway || 'other', amountUnit: amountUnitOf(chosen.amountUnit), feeIncludesTax: chosen.feeIncludesTax }));
    if (from) setMapping(Object.fromEntries(Object.entries(from.suggestions[key] || {}).map(([field, column]) => [field, column || ''])));
    setErrors({});
    setRowErrors(null);
  }

  async function choose(event) {
    const picked = event.target.files?.[0];
    event.target.value = '';
    if (!picked) return;
    setErrors({});
    setRowErrors(null);
    if (!/\.(csv|xlsx)$/i.test(picked.name)) { setErrors({ file: 'Choose a .csv or .xlsx file.' }); return; }
    if (picked.size > FILE_MAX_BYTES) { setErrors({ file: 'The file is larger than 5 MB.' }); return; }
    setReading(true);
    try {
      const read = await previewSettlementFile(picked);
      setFile(picked);
      setPreview(read);
      applyPreset(presetKey, read);
    } catch (err) {
      setFile(null);
      setPreview(null);
      setErrors({ file: apiError(err, 'Could not read the file.').message });
    } finally {
      setReading(false);
    }
  }

  function setColumn(field, column) {
    setMapping((prev) => ({ ...prev, [field]: column }));
    setErrors({});
    setRowErrors(null);
  }

  function submit(event) {
    event.preventDefault();
    if (saving || !file || !preview) return;
    const found = {};
    if (!mapping.entityId) found['mapping.entityId'] = 'Choose the column that holds the payment or refund id.';
    if (!mapping.amount) found['mapping.amount'] = 'Choose the column that holds the amount.';
    if (!mapping.settlementId && !mapping.utr) found['mapping.settlementId'] = 'Choose the settlement id column, or the UTR column.';
    if (!mapping.settledOn && !form.settledOn) found.settledOn = 'Choose the settlement date column, or enter the date the settlement was paid out.';
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    submitOnce(async (idempotencyKey) => {
      setSaving(true);
      setRowErrors(null);
      try {
        const sent = Object.fromEntries(Object.entries(mapping).filter(([, column]) => column));
        onDone(await uploadSettlementFile(file, { gateway: form.gateway, mapping: sent, amountUnit: form.amountUnit, feeIncludesTax: form.feeIncludesTax, settledOn: mapping.settledOn ? '' : form.settledOn }, { idempotencyKey }));
      } catch (err) {
        const body = err?.response?.data;
        if (Array.isArray(body?.rowErrors)) setRowErrors({ rows: body.rowErrors, count: body.rowErrorCount || body.rowErrors.length });
        setErrors(serverErrors(err, 'Could not import the file.'));
        throw err;
      } finally {
        setSaving(false);
      }
    });
  }

  const uploadGateways = options.gateways;

  return (
    <Drawer icon="ti-upload" title="Upload Settlement Report" busy={saving} onClose={onClose} onSubmit={submit} testId="recon-upload-drawer" wide footer={<Footer busy={saving} onClose={onClose} label="Import" busyLabel="Importing…" icon="ti-upload" disabled={!preview || reading} />}>
      <p className="rf-note"><Icon className="ti ti-info-alt" /> <span>Upload the settlement report of any gateway as CSV or Excel. Choose which column holds each field. Importing the same report again adds nothing twice.</span></p>
      <div className="rc-file-row">
        <input ref={fileRef} type="file" accept={FILE_ACCEPT} hidden style={{ display: 'none' }} onChange={choose} data-testid="recon-upload-input" />
        <button type="button" className="legacy-btn legacy-btn-default" disabled={saving || reading} onClick={() => fileRef.current?.click()}><Icon className="ti ti-file" /> {reading ? 'Reading…' : (file ? 'Choose Another File' : 'Choose File')}</button>
        {file && preview ? <span className="rc-file-name" data-testid="recon-upload-file"><b>{preview.fileName}</b> · {preview.rowCount} {preview.rowCount === 1 ? 'row' : 'rows'} · {preview.headers.length} columns</span> : <span className="rf-count">.csv or .xlsx, up to 5 MB</span>}
      </div>
      {errors.file ? <FormError message={errors.file} /> : null}

      {preview ? (
        <>
          <div className="exp-grid rc-grid">
            <Field label="Report layout" hint={preset?.note}>
              <Select className="float-control" value={presetKey} onChange={(e) => applyPreset(e.target.value)} aria-label="Report layout" disabled={saving}>
                {options.presets.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}
              </Select>
            </Field>
            <Field label="Gateway" required error={errors.gateway}>
              <Select className="float-control" value={form.gateway} onChange={(e) => setForm((prev) => ({ ...prev, gateway: e.target.value }))} aria-label="Gateway" disabled={saving}>
                {uploadGateways.map((item) => <option key={item.name} value={item.name}>{item.label}</option>)}
              </Select>
            </Field>
            <Field label="Amounts are in" required>
              <Select className="float-control" value={form.amountUnit} onChange={(e) => setForm((prev) => ({ ...prev, amountUnit: e.target.value }))} aria-label="Amounts are in" disabled={saving}>
                <option value="major">Major units ({formatMoney(AMOUNT_UNIT_EXAMPLE)})</option>
                <option value="minor">Minor units ({AMOUNT_UNIT_EXAMPLE})</option>
              </Select>
            </Field>
            <Field label="The fee column" required>
              <Select className="float-control" value={form.feeIncludesTax ? '1' : '0'} onChange={(e) => setForm((prev) => ({ ...prev, feeIncludesTax: e.target.value === '1' }))} aria-label="The fee column" disabled={saving}>
                <option value="1">Includes the GST on it</option>
                <option value="0">Does not include the GST</option>
              </Select>
            </Field>
          </div>

          <h4 className="rc-section-title">Columns</h4>
          <div className="rc-map" data-testid="recon-upload-mapping">
            {UPLOAD_FIELDS.map((field) => {
              const error = errors[`mapping.${field.key}`];
              return (
                <label key={field.key} className={`rc-map-row ${error ? 'has-error' : ''}`}>
                  <span className="rc-map-label">{field.label}{field.need === 'yes' ? <span className="req"> *</span> : null}{field.need === 'one' ? <small>id or UTR</small> : null}</span>
                  <Select value={mapping[field.key] || ''} onChange={(e) => setColumn(field.key, e.target.value)} aria-label={`Column for ${field.label}`} disabled={saving} data-testid={`recon-map-${field.key}`}>
                    <option value="">Not in the file</option>
                    {preview.headers.map((header) => <option key={header} value={header}>{header}</option>)}
                  </Select>
                  {error ? <span className="co-field-error">{error}</span> : (mapping[field.key] && preview.sample[0] ? <span className="rc-map-sample">e.g. {String(preview.sample[0][mapping[field.key]] ?? '') || 'empty'}</span> : <span className="rc-map-sample" />)}
                </label>
              );
            })}
          </div>
          {!mapping.settledOn ? (
            <Field label="Settlement date" required error={errors.settledOn} hint="The file has no date column chosen. Every row is filed under this day.">
              <input type="date" className="float-control" value={form.settledOn} max={options.today || undefined} disabled={saving} onChange={(e) => { setForm((prev) => ({ ...prev, settledOn: e.target.value })); setErrors({}); }} />
            </Field>
          ) : null}
        </>
      ) : null}

      {rowErrors ? (
        <div className="rf-note is-error rc-row-errors" role="alert" data-testid="recon-upload-row-errors">
          <Icon className="ti ti-alert" />
          <div>
            <b>Nothing was imported. {rowErrors.count} {rowErrors.count === 1 ? 'row' : 'rows'} could not be read.</b>
            <ul>{rowErrors.rows.map((row) => <li key={`${row.row}-${row.message}`}>Row {row.row}: {row.message}</li>)}</ul>
            {rowErrors.count > rowErrors.rows.length ? <span>And {rowErrors.count - rowErrors.rows.length} more.</span> : null}
          </div>
        </div>
      ) : <FormError message={errors.form || errors.mapping || errors.amountUnit} />}
    </Drawer>
  );
}

// ── Settings ─────────────────────────────────────────────────────────────────

export function SettingsDrawer({ options, onClose, onSaved }) {
  const [form, setForm] = useState({ unsettledAfterDays: String(options.settings.unsettledAfterDays ?? 3), autoFetch: options.settings.autoFetch !== false, since: options.settings.since || '' });
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const submitOnce = useSubmitOnce();

  function setField(name, value) {
    setForm((prev) => ({ ...prev, [name]: value }));
    setErrors((prev) => ({ ...prev, [name]: '', form: '' }));
  }

  function submit(event) {
    event.preventDefault();
    if (saving) return;
    const days = Number(form.unsettledAfterDays);
    if (!/^\d+$/.test(form.unsettledAfterDays.trim()) || days < 1 || days > 60) { setErrors({ unsettledAfterDays: 'Enter a whole number of days from 1 to 60.' }); return; }
    submitOnce(async (idempotencyKey) => {
      setSaving(true);
      try {
        onSaved(await saveReconciliationSettings({ unsettledAfterDays: days, autoFetch: form.autoFetch, since: form.since || '' }, { idempotencyKey }));
      } catch (err) {
        setErrors(serverErrors(err, 'Could not save the settings.'));
        throw err;
      } finally {
        setSaving(false);
      }
    });
  }

  return (
    <Drawer icon="ti-settings" title="Reconciliation Settings" busy={saving} onClose={onClose} onSubmit={submit} testId="recon-settings-drawer" footer={<Footer busy={saving} onClose={onClose} label="Save Settings" />}>
      <Field label="Flag a payment as not settled after (days)" required error={errors.unsettledAfterDays} hint="A gateway payment recorded in the portal that is on no settlement after this many days is listed as overdue.">
        <input type="text" inputMode="numeric" className="float-control" value={form.unsettledAfterDays} maxLength={2} disabled={saving} onChange={(e) => setField('unsettledAfterDays', e.target.value)} data-testid="recon-settings-days" />
      </Field>
      <Field label="Start day" error={errors.since} hint="Payments before this day are left out of Not Yet Settled. Leave empty to include them all.">
        <input type="date" className="float-control" value={form.since} max={options.today || undefined} disabled={saving} onChange={(e) => setField('since', e.target.value)} data-testid="recon-settings-since" />
      </Field>
      <label className="exp-toggle rc-toggle">
        <input type="checkbox" checked={form.autoFetch} disabled={saving} onChange={(e) => setField('autoFetch', e.target.checked)} data-testid="recon-settings-autofetch" />
        <span><b>Fetch from Razorpay every morning</b><br />Reads the last 3 days of settlements at 9:15 am. Needs the Razorpay API key in Settings → Payments.</span>
      </label>
      <FormError message={errors.form} />
    </Drawer>
  );
}
