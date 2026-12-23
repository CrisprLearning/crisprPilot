import React, { useEffect, useMemo, useRef, useState } from 'react';
import DateInput from './DatePicker';
import { showToast } from '../lib/toast';
import Icon from './Icon';
import Select from './Select';
import { confirmDialog } from './DialogHost';
import { apiError, apiFieldErrors } from '../lib/api';
import useSubmitOnce from '../lib/useSubmitOnce';
import { usePermission } from '../lib/userStore';
import { PERMS } from '../lib/permissions';
import { currencySymbol, formatMoney, paiseToRupeesInput, rupeesInputError, rupeesToPaise } from '../lib/money';
import { formatInstitute } from '../lib/instituteTime';
import { formatPhone } from '../lib/phone';
import {
  REASON_MAX, approveScholarship, deleteScheme, formatPercent, getScholarship, listScholarships, listSchemes, percentInputToStored, quoteScholarship,
  raiseScholarship, rejectScholarship, revertScholarship, saveScheme, saveScholarshipSettings, scholarshipOrders, scholarshipStatusMeta,
  searchScholarshipStudents, storedPercentToInput,
} from '../lib/scholarshipsApi';
import './RefundPanels.css';
import './ScholarshipPanels.css';

// The side drawers of Commerce → Scholarships (src/lib/scholarshipsApi.js):
//
//   ScholarshipRequestDrawer   ask for a concession on a student's fee order
//   ScholarshipDrawer          read one request; a designated approver approves
//                              it (in full or for less), rejects it, or puts an
//                              applied one back
//   SchemesDrawer              the managed list of schemes, and the threshold
//                              from which a second approver is needed
//   StudentScholarships        the concessions of one student or one order, for
//                              Student 360 and the order drawer
//
// and the small status pill.

const DOCUMENT_MAX_BYTES = 5 * 1024 * 1024;

export function fmtMoment(epoch) {
  if (!epoch) return '—';
  return formatInstitute(epoch);
}

export function ScholarshipStatusPill({ status }) {
  const meta = scholarshipStatusMeta(status);
  return <span className={`rf-pill is-${meta.pill}`}><Icon className={`ti ${meta.icon}`} /> {meta.label}</span>;
}

/** "25% · ₹15,000.00" or "₹5,000.00" (the request's currency): what a request asks for. */
export function askedLabel(request) {
  return request.valueType === 'percent' && request.percent ? `${formatPercent(request.percent)} · ${formatMoney(request.amount, { currency: request.currency })}` : formatMoney(request.amount, { currency: request.currency });
}

function Drawer({ icon, title, label, busy, onClose, onSubmit, footer, children, wide = false }) {
  return (
    <div className={`legacy-modal-backdrop is-drawer active rf-drawer sch-drawer${wide ? ' is-wide' : ''}`} role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
      <div className="legacy-modal-dialog" role="dialog" aria-modal="true" aria-label={label}>
        <div className="legacy-modal-header">
          <h3><Icon className={`ti ${icon}`} /> {title}</h3>
          <button type="button" className="legacy-modal-close" onClick={onClose} disabled={busy} aria-label="Close"><Icon className="ti ti-close" /></button>
        </div>
        <form className="form-modal" onSubmit={onSubmit} noValidate>
          <div className="legacy-modal-body">{children}</div>
          <div className="legacy-modal-footer">{footer}</div>
        </form>
      </div>
    </div>
  );
}

// ── Ask for a concession ─────────────────────────────────────────────────────

/**
 * `preset` is `{ candidateId, name, orderId? }` when the drawer is opened for
 * a known student (Student 360, an order). `onRaised(request)` once it is raised.
 */
export function ScholarshipRequestDrawer({ preset, onClose, onRaised }) {
  const [student, setStudent] = useState(preset ? { id: preset.candidateId, name: preset.name } : null);
  const [term, setTerm] = useState('');
  const [matches, setMatches] = useState(null);
  const [orders, setOrders] = useState(null);
  const [orderId, setOrderId] = useState(preset?.orderId ? String(preset.orderId) : '');
  const [schemes, setSchemes] = useState([]);
  const [schemeId, setSchemeId] = useState('');
  const [valueType, setValueType] = useState('percent');
  const [value, setValue] = useState('');
  const [reason, setReason] = useState('');
  const [file, setFile] = useState(null);
  const [quote, setQuote] = useState(null);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const submitOnce = useSubmitOnce();
  const fileRef = useRef(null);

  useEffect(() => {
    const controller = new AbortController();
    listSchemes({ signal: controller.signal }).then((list) => setSchemes(list.filter((scheme) => scheme.active))).catch(() => {});
    return () => controller.abort();
  }, []);

  // Students by name, mobile or email.
  useEffect(() => {
    if (student) return undefined;
    const q = term.trim();
    if (q.length < 2) { setMatches(null); return undefined; }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      searchScholarshipStudents(q, { signal: controller.signal }).then(setMatches).catch((err) => { if (!controller.signal.aborted) { setMatches(null); showToast('error', 'Could not search students', apiError(err, 'Please try again.').message); } });
    }, 300);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [term, student]);

  // The fee orders of the chosen student.
  useEffect(() => {
    if (!student) { setOrders(null); return undefined; }
    const controller = new AbortController();
    scholarshipOrders(student.id, { signal: controller.signal })
      .then((list) => {
        setOrders(list);
        setOrderId((current) => {
          if (current && list.some((order) => String(order.id) === current)) return current;
          const free = list.find((order) => !order.openRequest && order.outstanding > 0);
          return free ? String(free.id) : '';
        });
      })
      .catch((err) => { if (!controller.signal.aborted) setErrors({ form: apiError(err, 'Could not load the fee orders of this student.').message }); });
    return () => controller.abort();
  }, [student]);

  const order = (orders || []).find((entry) => String(entry.id) === orderId) || null;
  const scheme = schemes.find((entry) => String(entry.id) === schemeId) || null;
  const stored = valueType === 'percent' ? percentInputToStored(value) : rupeesToPaise(value);

  // What it would come to, as the API works it out.
  useEffect(() => {
    setQuote(null);
    if (!order || !stored || stored < 1) return undefined;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      quoteScholarship({ orderId: order.id, schemeId: scheme?.id, valueType, value: stored }, { signal: controller.signal }).then(setQuote).catch(() => {});
    }, 250);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [order, scheme, valueType, stored]);

  function chooseScheme(id) {
    setSchemeId(id);
    const next = schemes.find((entry) => String(entry.id) === id);
    if (next) {
      setValueType(next.valueType);
      setValue(next.defaultValue > 0 ? (next.valueType === 'percent' ? storedPercentToInput(next.defaultValue) : paiseToRupeesInput(next.defaultValue)) : '');
    }
    setErrors({});
  }

  function chooseFile(event) {
    const picked = event.target.files?.[0] || null;
    if (picked && picked.size > DOCUMENT_MAX_BYTES) {
      setErrors((current) => ({ ...current, document: 'The document must be 5 MB or smaller.' }));
      event.target.value = '';
      setFile(null);
      return;
    }
    setErrors((current) => ({ ...current, document: undefined }));
    setFile(picked);
  }

  function submit(event) {
    event.preventDefault();
    submitOnce(save);
  }

  async function save(idempotencyKey) {
    const next = {};
    if (!student) next.student = 'Choose the student.';
    if (student && !order) next.orderId = 'Choose the fee order.';
    if (order?.openRequest) next.orderId = `Request #${order.openRequest.id} is already open on this order.`;
    if (valueType === 'percent') {
      if (stored === null || stored < 1) next.value = 'Enter a percentage between 0.01 and 100, with at most two decimals.';
    } else if (stored === null) next.value = rupeesInputError(value, 'Concession amount');
    else if (!(stored > 0)) next.value = 'Enter the concession amount.';
    if (!next.value && quote?.exceedsOutstanding) next.value = `Only ${formatMoney(quote.outstanding, { currency: quote.currency })} is still unpaid on this order.`;
    else if (!next.value && quote?.exceedsCap) next.value = `${scheme?.name || 'This scheme'} allows at most ${formatMoney(quote.cap, { currency: quote.currency })} on this order.`;
    if (reason.trim().length < 3) next.reason = 'Say why the concession is asked for.';
    setErrors(next);
    if (Object.keys(next).length) return;
    setSaving(true);
    try {
      onRaised(await raiseScholarship({ orderId: order.id, schemeId: scheme?.id, valueType, value: stored, reason: reason.trim(), document: file }, { idempotencyKey }));
    } catch (err) {
      setErrors({ ...apiFieldErrors(err), form: apiError(err, 'Could not raise the request.').message });
      setSaving(false);
      throw err;
    }
  }

  return (
    <Drawer icon="ti-medall" title="Request Scholarship" label="Request scholarship" busy={saving} onClose={onClose} onSubmit={submit}
      footer={(
        <>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" className="legacy-btn legacy-btn-success" disabled={saving} data-testid="scholarship-request-submit"><Icon className="ti ti-check" /> {saving ? 'Sending…' : 'Send for Approval'}</button>
        </>
      )}>
      {student ? (
        <dl className="rf-summary">
          <div className="is-wide">
            <dt>Student</dt>
            <dd>{student.name}{student.mobile ? <small>{formatPhone(student)}</small> : null}</dd>
          </div>
          {!preset ? <div className="is-wide"><button type="button" className="sch-link" onClick={() => { setStudent(null); setOrderId(''); setQuote(null); setTerm(''); setMatches(null); }} disabled={saving}>Choose another student</button></div> : null}
        </dl>
      ) : (
        <div className="field-cell">
          <div className={`float-field float-always ${errors.student ? 'has-error' : ''}`}>
            <input type="text" className="float-control" autoFocus value={term} maxLength={80} onChange={(event) => setTerm(event.target.value)} placeholder="Name, mobile or email" aria-label="Search for the student" data-testid="scholarship-student-search" />
            <span className="float-label">Student <span className="req">*</span></span>
          </div>
          {errors.student ? <span className="co-field-error">{errors.student}</span> : null}
          {matches ? (
            <ul className="sch-picks" data-testid="scholarship-student-results">
              {matches.map((entry) => (
                <li key={entry.id}><button type="button" onClick={() => { setStudent(entry); setErrors({}); }}><strong>{entry.name}</strong><small>{[formatPhone(entry), entry.email].filter(Boolean).join(' · ')}</small></button></li>
              ))}
              {matches.length === 0 ? <li className="field-static-label">No student with a fee order matches “{term.trim()}”.</li> : null}
            </ul>
          ) : <span className="rf-count sch-hint">Only students who have a fee order are listed.</span>}
        </div>
      )}

      {student && orders && orders.length === 0 ? (
        <p className="rf-note is-warning"><Icon className="ti ti-info-alt" /> <span>This student has no fee order. A scholarship is given on a fee order with installments.</span></p>
      ) : null}

      {student && orders && orders.length > 0 ? (
        <>
          <div className="field-cell">
            <div className={`float-field float-always ${errors.orderId ? 'has-error' : ''}`}>
              <Select className="float-control" value={orderId} onChange={(event) => { setOrderId(event.target.value); setErrors({}); }} aria-label="Fee order">
                <option value="">Choose a fee order</option>
                {orders.map((entry) => (
                  <option key={entry.id} value={String(entry.id)}>
                    {`Order ${entry.orderNumber} · ${entry.itemTitle} · ${formatMoney(entry.outstanding, { currency: entry.currency })} unpaid${entry.openRequest ? ' · request open' : ''}`}
                  </option>
                ))}
              </Select>
              <span className="float-label">Fee Order <span className="req">*</span></span>
            </div>
            {errors.orderId ? <span className="co-field-error">{errors.orderId}</span> : null}
          </div>

          {order ? (
            <dl className="rf-summary" data-testid="scholarship-order-summary">
              <div><dt>Order value</dt><dd>{formatMoney(order.subtotal, { currency: order.currency })}{order.discount > 0 ? <small>{formatMoney(order.discount, { currency: order.currency })} of concession already given</small> : null}</dd></div>
              <div><dt>Still unpaid</dt><dd className="rf-amount">{formatMoney(order.outstanding, { currency: order.currency })}</dd></div>
              <div><dt>Paid so far</dt><dd>{formatMoney(order.paid, { currency: order.currency })}</dd></div>
              <div><dt>Order</dt><dd>{order.orderNumber}<small>{order.itemTitle}</small></dd></div>
            </dl>
          ) : null}

          {order?.openRequest ? (
            <p className="rf-note is-warning"><Icon className="ti ti-info-alt" /> <span>Request #{order.openRequest.id} for {formatMoney(order.openRequest.amount, { currency: order.openRequest.currency })} is already open on this order. An order has one open request at a time.</span></p>
          ) : null}
          {order && !order.openRequest && order.outstanding <= 0 ? (
            <p className="rf-note is-warning"><Icon className="ti ti-info-alt" /> <span>This order is paid in full, so there is nothing left to give a concession on.</span></p>
          ) : null}

          <div className="field-cell">
            <div className="float-field float-always">
              <Select className="float-control" value={schemeId} onChange={(event) => chooseScheme(event.target.value)} aria-label="Scheme">
                <option value="">No scheme</option>
                {schemes.map((entry) => <option key={entry.id} value={String(entry.id)}>{entry.name}</option>)}
              </Select>
              <span className="float-label">Scheme</span>
            </div>
            {scheme ? (
              <span className="rf-count sch-hint">
                {scheme.description ? `${scheme.description} ` : ''}
                {scheme.capPercent > 0 || scheme.capAmount > 0
                  ? `Cap: ${[scheme.capPercent > 0 ? formatPercent(scheme.capPercent) : null, scheme.capAmount > 0 ? formatMoney(scheme.capAmount, { currency: scheme.currency }) : null].filter(Boolean).join(' and ')} of the order.`
                  : 'No cap.'}
              </span>
            ) : null}
          </div>

          <div className="sch-value-row">
            <div className="sch-toggle" role="group" aria-label="Concession as">
              <button type="button" className={valueType === 'percent' ? 'is-on' : ''} onClick={() => { setValueType('percent'); setValue(''); }}>Percent</button>
              <button type="button" className={valueType === 'amount' ? 'is-on' : ''} onClick={() => { setValueType('amount'); setValue(''); }}>Amount</button>
            </div>
            <label className="field-cell">
              <div className={`float-field float-always ${errors.value ? 'has-error' : ''}`}>
                <input type="number" className="float-control" min="0" step="any" inputMode="decimal" value={value} onChange={(event) => setValue(event.target.value)}
                  aria-label={valueType === 'percent' ? 'Concession in percent' : 'Concession amount'} data-testid="scholarship-value" />
                <span className="float-label">{valueType === 'percent' ? 'Concession (%)' : `Concession (${currencySymbol()})`} <span className="req">*</span></span>
              </div>
            </label>
          </div>
          {errors.value ? <span className="co-field-error">{errors.value}</span> : null}

          {quote && !errors.value ? (
            <p className={`rf-note${quote.exceedsCap || quote.exceedsOutstanding ? ' is-warning' : ''}`} data-testid="scholarship-quote">
              <Icon className="ti ti-info-alt" />
              <span>
                This comes to <strong>{formatMoney(quote.amount, { currency: quote.currency })}</strong>{valueType === 'percent' ? <> ({formatPercent(quote.percent)} of {formatMoney(quote.base, { currency: quote.currency })})</> : null}.
                {' '}At most {formatMoney(quote.max, { currency: quote.currency })} can be given{quote.cap != null && quote.cap < quote.outstanding ? ' under this scheme' : ' (what is unpaid)'}.
                {quote.needsSecondApproval ? ' A concession this large needs two approvers.' : ''}
              </span>
            </p>
          ) : null}

          <label className="field-cell rf-field">
            <div className={`float-field float-always ${errors.reason ? 'has-error' : ''}`}>
              <textarea className="float-control" maxLength={REASON_MAX} value={reason} onChange={(event) => setReason(event.target.value)} aria-label="Reason for the concession" data-testid="scholarship-reason" />
              <span className="float-label">Reason <span className="req">*</span></span>
            </div>
            {errors.reason ? <span className="co-field-error">{errors.reason}</span> : null}
            <span className="rf-count">{reason.length}/{REASON_MAX}</span>
          </label>

          <div className="field-cell">
            <span className="rf-section-title">Supporting document (optional)</span>
            <div className="sch-file">
              <label className={`legacy-btn legacy-btn-default sch-file-btn${saving ? ' is-off' : ''}`}>
                <input ref={fileRef} type="file" accept=".pdf,.jpg,.jpeg,.png,.webp" onChange={chooseFile} disabled={saving} aria-label="Supporting document" />
                <Icon className="ti ti-upload" /> {file ? 'Replace Document' : 'Choose Document'}
              </label>
              <span className="sch-file-name" title={file ? file.name : undefined}>{file ? file.name : 'No document chosen'}</span>
            </div>
            {errors.document ? <span className="co-field-error">{errors.document}</span> : <span className="rf-count sch-hint">A PDF or an image, 5 MB at most.</span>}
          </div>

          <p className="rf-note">
            <Icon className="ti ti-info-alt" />
            <span>Nothing changes on the order yet. The request goes to a designated approver. Once it is approved, the concession is taken off the unpaid installments, the last one first. You can revoke the request until it is decided.</span>
          </p>
        </>
      ) : null}

      {errors.form ? <p className="rf-note is-error" role="alert"><Icon className="ti ti-alert" /> <span>{errors.form}</span></p> : null}
    </Drawer>
  );
}

// ── Read, approve, reject, revert ────────────────────────────────────────────

const ACTION_COPY = {
  view: { icon: 'ti-medall', title: 'Scholarship', label: 'Scholarship request' },
  approve: { icon: 'ti-check', title: 'Approve Scholarship', label: 'Approve scholarship' },
  reject: { icon: 'ti-close', title: 'Reject Scholarship', label: 'Reject scholarship' },
  revert: { icon: 'ti-reload', title: 'Revert Scholarship', label: 'Revert scholarship' },
};

/**
 * `request` is a row of the list; `action` is 'view', 'approve', 'reject' or
 * 'revert'. `onDecided(request, action)` with the request as the API answers
 * it; `onChanged()` when the list is out of date.
 */
export function ScholarshipDrawer({ request, action, onClose, onDecided, onChanged }) {
  const copy = ACTION_COPY[action] || ACTION_COPY.view;
  const second = request.status === 'approved';
  const [detail, setDetail] = useState(null);
  const [amount, setAmount] = useState(() => paiseToRupeesInput(request.amount, { currency: request.currency }));
  const [note, setNote] = useState('');
  const [dueOn, setDueOn] = useState('');
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [stale, setStale] = useState(false);
  const submitOnce = useSubmitOnce();

  useEffect(() => {
    const controller = new AbortController();
    getScholarship(request.id, { signal: controller.signal }).then(setDetail).catch(() => {});
    return () => controller.abort();
  }, [request.id]);

  const shown = detail || request;
  const allocations = detail?.allocations || [];

  function submit(event) {
    event.preventDefault();
    if (action === 'view' || stale) return;
    submitOnce(save);
  }

  async function save(idempotencyKey) {
    const next = {};
    let paise = null;
    if (action === 'approve' && !second) {
      paise = rupeesToPaise(amount, { currency: request.currency });
      if (paise === null) next.amount = rupeesInputError(amount, 'Approved amount', { currency: request.currency });
      else if (!(paise > 0)) next.amount = 'Enter the amount to approve.';
      else if (paise > request.amount) next.amount = `Approve ${formatMoney(request.amount, { currency: request.currency })} or less.`;
    }
    if (action !== 'approve' && note.trim().length < 3) next.note = action === 'reject' ? 'Say why the request is rejected.' : 'Say why the concession is put back.';
    setErrors(next);
    if (Object.keys(next).length) return;
    setSaving(true);
    try {
      let result;
      if (action === 'approve') result = await approveScholarship(request.id, { amount: second ? undefined : paise, note: note.trim() }, { idempotencyKey });
      else if (action === 'reject') result = await rejectScholarship(request.id, note.trim(), { idempotencyKey });
      else result = await revertScholarship(request.id, { note: note.trim(), dueOn }, { idempotencyKey });
      onDecided(result, action);
    } catch (err) {
      const failure = apiError(err, 'Could not save the decision.');
      setErrors({ ...apiFieldErrors(err), form: failure.message });
      setSaving(false);
      if (failure.status === 409 && failure.code !== 'idempotency_in_progress') { setStale(true); onChanged?.(); }
      throw err;
    }
  }

  const submitLabel = action === 'approve'
    ? (second ? `Give Second Approval · ${formatMoney(request.approvedAmount || request.amount, { currency: request.currency })}` : 'Approve')
    : (action === 'reject' ? 'Reject Request' : 'Revert Concession');

  return (
    <Drawer icon={copy.icon} title={`${copy.title} #${request.id}`} label={copy.label} busy={saving} onClose={onClose} onSubmit={submit}
      footer={(
        <>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={saving}>{action === 'view' || stale ? 'Close' : 'Cancel'}</button>
          {action !== 'view' && !stale ? (
            <button type="submit" className={`legacy-btn ${action === 'approve' ? 'legacy-btn-success' : 'legacy-btn-danger'}`} disabled={saving} data-testid="scholarship-decision-submit">
              <Icon className={`ti ${copy.icon}`} /> {saving ? 'Saving…' : submitLabel}
            </button>
          ) : null}
        </>
      )}>
      <dl className="rf-summary" data-testid="scholarship-summary">
        <div><dt>Asked for</dt><dd className="rf-amount">{formatMoney(shown.amount, { currency: shown.currency })}{shown.valueType === 'percent' && shown.percent ? <small>{formatPercent(shown.percent)} of the order</small> : null}</dd></div>
        <div><dt>Status</dt><dd><ScholarshipStatusPill status={shown.status} />{shown.approvedAmount ? <small>{formatMoney(shown.approvedAmount, { currency: shown.currency })} approved</small> : null}</dd></div>
        <div><dt>Student</dt><dd>{shown.student?.name || '—'}{shown.batch ? <small>{shown.batch.name}</small> : null}</dd></div>
        <div><dt>Scheme</dt><dd>{shown.source === 'referral' ? 'Referral reward' : (shown.scheme?.name || 'No scheme')}</dd></div>
        <div><dt>Order</dt><dd>{shown.order.orderNumber}<small>{shown.order.itemTitle}</small></dd></div>
        <div><dt>Order when asked</dt><dd>{formatMoney(shown.order.total, { currency: shown.order.currency })}<small>{formatMoney(shown.order.outstanding, { currency: shown.order.currency })} unpaid</small></dd></div>
        <div className="is-wide"><dt>Reason</dt><dd className="sch-plain">{shown.reason}</dd></div>
        {shown.document ? <div className="is-wide"><dt>Supporting document</dt><dd><a href={shown.document.url} target="_blank" rel="noopener noreferrer">{shown.document.name}</a></dd></div> : null}
      </dl>

      <ul className="sch-trail" data-testid="scholarship-trail">
        <li><Icon className="ti ti-pencil-alt" /> <span>Requested by <strong>{shown.requestedBy?.name || '—'}</strong> · {fmtMoment(shown.requestedAt)}</span></li>
        {shown.decidedBy ? (
          <li>
            <Icon className={`ti ${shown.status === 'rejected' ? 'ti-close' : (shown.status === 'revoked' ? 'ti-back-left' : 'ti-check')}`} />
            <span>{shown.status === 'rejected' && !shown.secondDecidedBy ? 'Rejected' : (shown.status === 'revoked' ? 'Revoked' : 'Approved')} by <strong>{shown.decidedBy.name || '—'}</strong> · {fmtMoment(shown.decidedAt)}{shown.decisionNote ? <em>“{shown.decisionNote}”</em> : null}</span>
          </li>
        ) : null}
        {shown.secondDecidedBy ? (
          <li>
            <Icon className={`ti ${shown.status === 'rejected' ? 'ti-close' : 'ti-check'}`} />
            <span>{shown.status === 'rejected' ? 'Rejected' : 'Second approval'} by <strong>{shown.secondDecidedBy.name || '—'}</strong> · {fmtMoment(shown.secondDecidedAt)}{shown.secondDecisionNote ? <em>“{shown.secondDecisionNote}”</em> : null}</span>
          </li>
        ) : null}
        {shown.appliedAt ? <li><Icon className="ti ti-check-box" /> <span>Taken off the order · {fmtMoment(shown.appliedAt)}</span></li> : null}
        {shown.revertedBy ? <li><Icon className="ti ti-reload" /> <span>Put back by <strong>{shown.revertedBy.name || '—'}</strong> · {fmtMoment(shown.revertedAt)}{shown.revertNote ? <em>“{shown.revertNote}”</em> : null}</span></li> : null}
      </ul>

      {allocations.length > 0 ? (
        <div>
          <p className="rf-section-title">How it was taken off the order</p>
          <table className="sch-mini-table" data-testid="scholarship-allocations">
            <thead><tr><th>Installment</th><th className="is-num">Was</th><th className="is-num">Concession</th><th className="is-num">Now</th></tr></thead>
            <tbody>
              {allocations.map((row) => (
                <tr key={row.paymentId}>
                  <td>{row.label}</td>
                  <td className="is-num">{formatMoney(row.amountBefore, { currency: row.currency })}</td>
                  <td className="is-num">− {formatMoney(row.amount, { currency: row.currency })}</td>
                  <td className="is-num">{row.reverted ? 'Put back' : (row.outcome === 'reduced' ? formatMoney(row.amountBefore - row.amount, { currency: row.currency }) : (row.outcome === 'settled' ? 'Nothing to pay' : 'Cancelled'))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {action === 'approve' && second ? (
        <p className="rf-note"><Icon className="ti ti-info-alt" /> <span>{shown.decidedBy?.name || 'The first approver'} approved <strong>{formatMoney(shown.approvedAmount || shown.amount, { currency: shown.currency })}</strong>. A concession this large needs a second approver. On your approval it is taken off the unpaid installments of the order.</span></p>
      ) : null}

      {action === 'approve' && !second ? (
        <label className="field-cell">
          <div className={`float-field float-always ${errors.amount ? 'has-error' : ''}`}>
            <input type="number" className="float-control" autoFocus min="0.01" max={paiseToRupeesInput(request.amount, { currency: request.currency })} step="any" inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} aria-label="Approved amount" data-testid="scholarship-approve-amount" />
            <span className="float-label">Approved Amount ({currencySymbol(request.currency)}) <span className="req">*</span></span>
          </div>
          {errors.amount ? <span className="co-field-error">{errors.amount}</span> : <span className="rf-count sch-hint">What was asked, or less. It is taken off the unpaid installments, the last one first.</span>}
        </label>
      ) : null}

      {action === 'revert' ? (
        <>
          <p className="rf-note is-warning"><Icon className="ti ti-alert" /> <span>Reverting puts <strong>{formatMoney(shown.approvedAmount || shown.amount, { currency: shown.currency })}</strong> back on the order as fee to be paid. Where an installment it was taken from has been paid since, it goes onto another unpaid installment, or a new one is made.</span></p>
          <label className="field-cell">
            <div className={`float-field float-always ${errors.dueOn ? 'has-error' : ''}`}>
              <DateInput type="date" className="float-control" value={dueOn} onChange={(event) => setDueOn(event.target.value)} aria-label="Due date of a new installment" />
              <span className="float-label">New Installment Due On</span>
            </div>
            {errors.dueOn ? <span className="co-field-error">{errors.dueOn}</span> : <span className="rf-count sch-hint">Only used if a new installment is made.</span>}
          </label>
        </>
      ) : null}

      {action !== 'view' ? (
        <label className="field-cell rf-field">
          <div className={`float-field float-always ${errors.note ? 'has-error' : ''}`}>
            <textarea className="float-control" maxLength={REASON_MAX} value={note} onChange={(event) => setNote(event.target.value)} aria-label={action === 'approve' ? 'Note' : 'Reason'} autoFocus={action !== 'approve' || second} data-testid="scholarship-decision-note" />
            <span className="float-label">{action === 'approve' ? 'Note (optional)' : <>{action === 'reject' ? 'Reason for Rejecting' : 'Reason for Reverting'} <span className="req">*</span></>}</span>
          </div>
          {errors.note ? <span className="co-field-error">{errors.note}</span> : null}
        </label>
      ) : null}

      {errors.form ? <p className="rf-note is-error" role="alert"><Icon className="ti ti-alert" /> <span>{errors.form}</span></p> : null}
    </Drawer>
  );
}

// ── Schemes ──────────────────────────────────────────────────────────────────

const BLANK_SCHEME = { id: null, name: '', description: '', valueType: 'percent', defaultValue: '', capPercent: '', capAmount: '', active: true };

function schemeToForm(scheme) {
  return {
    id: scheme.id,
    name: scheme.name,
    description: scheme.description || '',
    valueType: scheme.valueType,
    defaultValue: scheme.defaultValue > 0 ? (scheme.valueType === 'percent' ? storedPercentToInput(scheme.defaultValue) : paiseToRupeesInput(scheme.defaultValue)) : '',
    capPercent: storedPercentToInput(scheme.capPercent),
    capAmount: scheme.capAmount > 0 ? paiseToRupeesInput(scheme.capAmount) : '',
    active: scheme.active,
  };
}

function schemeTerms(scheme) {
  const usual = scheme.defaultValue > 0 ? (scheme.valueType === 'percent' ? formatPercent(scheme.defaultValue) : formatMoney(scheme.defaultValue, { currency: scheme.currency })) : 'No usual value';
  const caps = [scheme.capPercent > 0 ? formatPercent(scheme.capPercent) : null, scheme.capAmount > 0 ? formatMoney(scheme.capAmount, { currency: scheme.currency }) : null].filter(Boolean);
  return `${usual} · ${caps.length ? `cap ${caps.join(' and ')}` : 'no cap'}`;
}

/** `canManage` (scholarships.approve) adds, edits and removes schemes; `threshold` is the paise from which two approvers are needed. */
export function SchemesDrawer({ canManage, threshold, onClose, onChanged, showToast }) {
  const { can } = usePermission();
  const canSettings = can(PERMS.SETTINGS_EDIT);
  const [schemes, setSchemes] = useState(null);
  const [form, setForm] = useState(null);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [limit, setLimit] = useState(() => (threshold > 0 ? paiseToRupeesInput(threshold) : ''));
  const [limitError, setLimitError] = useState('');
  const [savedLimit, setSavedLimit] = useState(threshold || 0);
  const submitOnce = useSubmitOnce();
  const submitLimitOnce = useSubmitOnce();

  function load() {
    return listSchemes().then(setSchemes).catch((err) => setErrors({ form: apiError(err, 'Could not load the schemes.').message }));
  }
  useEffect(() => { load(); }, []);

  function submit(event) {
    event.preventDefault();
    if (form) submitOnce(save);
  }

  async function save(idempotencyKey) {
    const next = {};
    const name = form.name.trim();
    if (name.length < 2) next.name = 'Enter a name.';
    let defaultValue = 0;
    if (String(form.defaultValue).trim() !== '') {
      defaultValue = form.valueType === 'percent' ? percentInputToStored(form.defaultValue) : rupeesToPaise(form.defaultValue);
      if (defaultValue === null) next.defaultValue = form.valueType === 'percent' ? 'Enter a percentage up to 100, with at most two decimals.' : rupeesInputError(form.defaultValue, 'Usual amount');
    }
    let capPercent = 0;
    if (String(form.capPercent).trim() !== '') {
      capPercent = percentInputToStored(form.capPercent);
      if (capPercent === null) next.capPercent = 'Enter a percentage up to 100, with at most two decimals.';
    }
    let capAmount = 0;
    if (String(form.capAmount).trim() !== '') {
      capAmount = rupeesToPaise(form.capAmount);
      if (capAmount === null) next.capAmount = rupeesInputError(form.capAmount, 'Cap');
    }
    setErrors(next);
    if (Object.keys(next).length) return;
    setSaving(true);
    try {
      const saved = await saveScheme(form.id, { name, description: form.description.trim() || null, valueType: form.valueType, defaultValue, capPercent, capAmount, active: form.active }, { idempotencyKey });
      showToast?.('success', form.id ? 'Scheme Saved' : 'Scheme Added', saved.name);
      setForm(null);
      await load();
      onChanged?.();
    } catch (err) {
      setErrors({ ...apiFieldErrors(err), form: apiError(err, 'Could not save the scheme.').message });
      throw err;
    } finally {
      setSaving(false);
    }
  }

  async function remove(scheme) {
    const ok = await confirmDialog({
      title: `Remove ${scheme.name}?`,
      message: scheme.givenCount > 0
        ? `${scheme.givenCount} concession${scheme.givenCount === 1 ? ' was' : 's were'} given under this scheme. They keep its name. It can no longer be chosen for a new request.`
        : 'It can no longer be chosen for a new request.',
      confirmLabel: 'Remove Scheme',
      danger: true,
    });
    if (!ok) return;
    try {
      await deleteScheme(scheme.id);
      showToast?.('success', 'Scheme Removed', scheme.name);
      await load();
      onChanged?.();
    } catch (err) {
      showToast?.('error', 'Could Not Remove', apiError(err, 'Could not remove the scheme.').message);
    }
  }

  async function saveLimit(idempotencyKey) {
    const paise = String(limit).trim() === '' ? 0 : rupeesToPaise(limit);
    if (paise === null) { setLimitError(rupeesInputError(limit, 'Threshold')); return; }
    setLimitError('');
    try {
      await saveScholarshipSettings({ secondApprovalThreshold: paise }, { idempotencyKey });
      setSavedLimit(paise);
      showToast?.('success', 'Threshold Saved', paise > 0 ? `A concession of ${formatMoney(paise)} or more needs two approvers.` : 'One approver is enough for every concession.');
      onChanged?.();
    } catch (err) {
      setLimitError(apiError(err, 'Could not save the threshold.').message);
      throw err;
    }
  }

  const set = (patch) => setForm((current) => ({ ...current, ...patch }));

  return (
    <Drawer icon="ti-layout-list-thumb" title="Scholarship Schemes" label="Scholarship schemes" busy={saving} onClose={onClose} onSubmit={submit}
      footer={form ? (
        <>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={() => { setForm(null); setErrors({}); }} disabled={saving}>Back to the List</button>
          <button key="scheme-save" type="submit" className="legacy-btn legacy-btn-success" disabled={saving} data-testid="scheme-save"><Icon className="ti ti-check" /> {saving ? 'Saving…' : (form.id ? 'Save Scheme' : 'Add Scheme')}</button>
        </>
      ) : (
        <>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose}>Close</button>
          {canManage ? <button key="scheme-add" type="button" className="legacy-btn legacy-btn-success" onClick={() => { setForm({ ...BLANK_SCHEME }); setErrors({}); }} data-testid="scheme-add"><Icon className="ti ti-plus" /> Add Scheme</button> : null}
        </>
      )}>
      {form ? (
        <>
          <label className="field-cell">
            <div className={`float-field float-always ${errors.name ? 'has-error' : ''}`}>
              <input type="text" className="float-control" autoFocus maxLength={80} value={form.name} onChange={(event) => set({ name: event.target.value })} aria-label="Scheme name" data-testid="scheme-name" />
              <span className="float-label">Name <span className="req">*</span></span>
            </div>
            {errors.name ? <span className="co-field-error">{errors.name}</span> : null}
          </label>
          <label className="field-cell">
            <div className="float-field float-always">
              <input type="text" className="float-control" maxLength={240} value={form.description} onChange={(event) => set({ description: event.target.value })} aria-label="Who it is for" />
              <span className="float-label">Who It Is For</span>
            </div>
          </label>
          <div className="sch-value-row">
            <div className="sch-toggle" role="group" aria-label="Usually given as">
              <button type="button" className={form.valueType === 'percent' ? 'is-on' : ''} onClick={() => set({ valueType: 'percent', defaultValue: '' })}>Percent</button>
              <button type="button" className={form.valueType === 'amount' ? 'is-on' : ''} onClick={() => set({ valueType: 'amount', defaultValue: '' })}>Amount</button>
            </div>
            <label className="field-cell">
              <div className={`float-field float-always ${errors.defaultValue ? 'has-error' : ''}`}>
                <input type="number" className="float-control" min="0" step="any" inputMode="decimal" value={form.defaultValue} onChange={(event) => set({ defaultValue: event.target.value })} aria-label="Usual value" data-testid="scheme-default" />
                <span className="float-label">{form.valueType === 'percent' ? 'Usual Concession (%)' : `Usual Concession (${currencySymbol()})`}</span>
              </div>
            </label>
          </div>
          {errors.defaultValue ? <span className="co-field-error">{errors.defaultValue}</span> : null}
          <div className="sch-two">
            <label className="field-cell">
              <div className={`float-field float-always ${errors.capPercent ? 'has-error' : ''}`}>
                <input type="number" className="float-control" min="0" max="100" step="0.01" inputMode="decimal" value={form.capPercent} onChange={(event) => set({ capPercent: event.target.value })} aria-label="Cap in percent" data-testid="scheme-cap-percent" />
                <span className="float-label">Cap (% of the order)</span>
              </div>
              {errors.capPercent ? <span className="co-field-error">{errors.capPercent}</span> : null}
            </label>
            <label className="field-cell">
              <div className={`float-field float-always ${errors.capAmount ? 'has-error' : ''}`}>
                <input type="number" className="float-control" min="0" step="any" inputMode="decimal" value={form.capAmount} onChange={(event) => set({ capAmount: event.target.value })} aria-label="Cap amount" />
                <span className="float-label">Cap ({currencySymbol()})</span>
              </div>
              {errors.capAmount ? <span className="co-field-error">{errors.capAmount}</span> : null}
            </label>
          </div>
          <span className="rf-count sch-hint">Leave a cap empty for none. When both are set, the lower one applies.</span>
          <label className="rf-toggle sch-check"><input type="checkbox" checked={form.active} onChange={(event) => set({ active: event.target.checked })} /> Can be chosen for a new request</label>
        </>
      ) : (
        <>
          {!schemes && !errors.form ? <p className="field-static-label">Loading schemes…</p> : null}
          {schemes ? (
            <ul className="sch-schemes" data-testid="scheme-list">
              {schemes.map((scheme) => (
                <li key={scheme.id} className={scheme.active ? '' : 'is-off'}>
                  <div className="sch-scheme-main">
                    <strong>{scheme.name}{scheme.active ? null : <span className="sch-off-tag">Switched off</span>}</strong>
                    <small>{schemeTerms(scheme)}</small>
                    {scheme.description ? <small>{scheme.description}</small> : null}
                    <small>{scheme.givenCount > 0 ? `${scheme.givenCount} given · ${formatMoney(scheme.givenAmount, { currency: scheme.currency })}` : 'None given yet'}</small>
                  </div>
                  {canManage ? (
                    <div className="sch-scheme-actions">
                      <button type="button" className="legacy-btn legacy-btn-default" onClick={() => { setForm(schemeToForm(scheme)); setErrors({}); }} aria-label={`Edit ${scheme.name}`}><Icon className="ti ti-pencil" /> Edit</button>
                      <button type="button" className="legacy-btn legacy-btn-default" onClick={() => remove(scheme)} aria-label={`Remove ${scheme.name}`}><Icon className="ti ti-trash" /></button>
                    </div>
                  ) : null}
                </li>
              ))}
              {schemes.length === 0 ? <li className="field-static-label">No scheme yet.</li> : null}
            </ul>
          ) : null}

          <div className="sch-threshold">
            <p className="rf-section-title">Second approver</p>
            {canSettings ? (
              <>
                <div className="sch-value-row">
                  <label className="field-cell">
                    <div className={`float-field float-always ${limitError ? 'has-error' : ''}`}>
                      <input type="number" className="float-control" min="0" step="any" inputMode="decimal" value={limit} onChange={(event) => setLimit(event.target.value)} aria-label="Second approver threshold" data-testid="scholarship-threshold" />
                      <span className="float-label">Needed From ({currencySymbol()})</span>
                    </div>
                  </label>
                  <button type="button" className="legacy-btn legacy-btn-default" onClick={() => submitLimitOnce(saveLimit)} data-testid="scholarship-threshold-save"><Icon className="ti ti-check" /> Save</button>
                </div>
                {limitError ? <span className="co-field-error">{limitError}</span> : null}
              </>
            ) : null}
            <span className="rf-count sch-hint">
              {savedLimit > 0 ? `A concession of ${formatMoney(savedLimit)} or more is applied only after two different approvers approve it.` : 'One approver is enough for every concession. Enter an amount to ask for a second approver on large ones.'}
              {canSettings ? ' Leave it empty to switch this off.' : ' Changing this needs the permission to edit Settings.'}
            </span>
          </div>
        </>
      )}
      {errors.form ? <p className="rf-note is-error" role="alert"><Icon className="ti ti-alert" /> <span>{errors.form}</span></p> : null}
    </Drawer>
  );
}

// ── On Student 360 and the order drawer ──────────────────────────────────────

/**
 * The concessions of one student (`candidateId`), or of one of their orders
 * (`orderNumber` too). Renders nothing for a viewer without scholarships.view,
 * and nothing when there is none.
 */
export function StudentScholarships({ candidateId, orderNumber, title = 'Scholarships', reloadKey = 0 }) {
  const { can } = usePermission();
  const allowed = can(PERMS.SCHOLARSHIPS_VIEW);
  const [rows, setRows] = useState(null);
  const filters = useMemo(() => ({ candidateId, orderNumber, perPage: 50 }), [candidateId, orderNumber]);

  useEffect(() => {
    if (!allowed || !candidateId) return undefined;
    const controller = new AbortController();
    listScholarships(filters, { signal: controller.signal })
      .then((result) => setRows(result.rows))
      .catch(() => {});
    return () => controller.abort();
  }, [allowed, candidateId, filters, reloadKey]);

  if (!allowed || !rows || rows.length === 0) return null;
  return (
    <div className="sch-student" data-testid="student-scholarships">
      <p className="rf-section-title"><Icon className="ti ti-medall" /> {title}</p>
      <div className="sch-student-scroll">
      <table className="sch-mini-table">
        <thead><tr><th>Scheme</th><th>Order</th><th className="is-num">Amount</th><th>Status</th><th>Decided</th></tr></thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <td>{row.source === 'referral' ? 'Referral reward' : (row.scheme?.name || 'No scheme')}<small>{row.reason}</small></td>
              <td>{row.order.orderNumber}</td>
              <td className="is-num">{formatMoney(row.approvedAmount || row.amount, { currency: row.currency })}{row.valueType === 'percent' && row.percent ? <small>{formatPercent(row.percent)}</small> : null}</td>
              <td><ScholarshipStatusPill status={row.status} /></td>
              <td>{row.decidedBy?.name || '—'}<small>{row.decidedAt ? fmtMoment(row.decidedAt) : ''}</small></td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </div>
  );
}
