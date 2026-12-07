import React, { useMemo, useState } from 'react';
import Icon from './Icon';
import Select from './Select';
import { apiError, apiFieldErrors } from '../lib/api';
import { methodLabel } from '../lib/paymentsModel';
import { useRefundModes } from '../lib/paymentModes';
import useSubmitOnce from '../lib/useSubmitOnce';
import { currencySymbol, formatMoney, paiseToDecimal, paiseToRupeesInput, rupeesInputError, rupeesToPaise } from '../lib/money';
import { formatInstitute } from '../lib/instituteTime';
import {
  REASON_MAX, approveRefund, raiseRefund, refundGatewayOf, refundStatusMeta, rejectRefund,
} from '../lib/refundsApi';
import './RefundPanels.css';

// The side drawers of a refund request (src/lib/refundsApi.js):
//
//   RefundRequestDrawer   raise one on a paid payment, for all or part of it
//   RefundDecisionDrawer  a designated approver approves it (which sends the
//                         money back through the gateway, or records it) or
//                         rejects it
//
// and the small status pill both pages show.

export function fmtRefundMoment(epoch) {
  return epoch ? formatInstitute(epoch) : '—';
}

export function RefundStatusPill({ status }) {
  const meta = refundStatusMeta(status);
  return <span className={`rf-pill is-${status}`}><Icon className={`ti ${meta.icon}`} /> {meta.label}</span>;
}

/** What a payments row says about its refunds: null when there is nothing to say. */
export function paymentRefundState(payment) {
  if (payment?.refundRequest) {
    return payment.refundRequest.status === 'processing'
      ? { status: 'processing', label: `Refund of ${formatMoney(payment.refundRequest.amount, { currency: payment.refundRequest.currency || payment.currency })} processing` }
      : { status: 'pending', label: `Refund of ${formatMoney(payment.refundRequest.amount, { currency: payment.refundRequest.currency || payment.currency })} awaiting approval` };
  }
  if (Number(payment?.refunded) > 0) {
    return { status: 'refunded', label: Number(payment.refundable) > 0 ? `${formatMoney(payment.refunded, { currency: payment.currency })} refunded` : 'Refunded in full' };
  }
  return null;
}

/** Whether a refund can be asked for on a payment now. */
export function canRequestRefund(payment) {
  return payment?.status === 'paid' && Number(payment.refundable) > 0 && !payment.refundRequest;
}

function Drawer({ icon, title, label, busy, onClose, onSubmit, footer, children }) {
  return (
    <div className="legacy-modal-backdrop is-drawer active rf-drawer" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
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

// ── Raise a request ──────────────────────────────────────────────────────────

/**
 * `payments` are rows as GET /payments shapes them (one, from the payments
 * list; or the paid payments of an order, to choose from). `onRaised(request,
 * payment)` once it is raised; `onConflict()` when the payment changed meanwhile.
 */
export function RefundRequestDrawer({ payments, orderNumber, onClose, onRaised, onConflict }) {
  const choices = useMemo(() => (payments || []).filter(canRequestRefund), [payments]);
  const [chosenKey, setChosenKey] = useState(() => (choices[0] ? `${choices[0].source}:${choices[0].id}` : ''));
  const payment = choices.find((entry) => `${entry.source}:${entry.id}` === chosenKey) || null;
  const left = Number(payment?.refundable) || 0;
  // Typed in major units of the payment's currency, sent in minor units.
  const currency = { currency: payment?.currency };
  const [amount, setAmount] = useState(() => paiseToRupeesInput(Number(choices[0]?.refundable) || 0, { currency: choices[0]?.currency }));
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const submitOnce = useSubmitOnce();
  const gateway = refundGatewayOf(payment);

  function choose(key) {
    setChosenKey(key);
    const next = choices.find((entry) => `${entry.source}:${entry.id}` === key);
    setAmount(paiseToRupeesInput(Number(next?.refundable) || 0, { currency: next?.currency }));
    setErrors({});
  }

  function submit(event) {
    event.preventDefault();
    submitOnce(save);
  }

  async function save(idempotencyKey) {
    if (!payment) return;
    const next = {};
    const paise = rupeesToPaise(amount, currency);
    if (paise === null) next.amount = rupeesInputError(amount, 'Refund amount', currency);
    else if (!(paise > 0)) next.amount = 'Enter the amount to refund.';
    else if (paise > left) next.amount = `Only ${formatMoney(left, { currency: payment.currency })} can still be refunded on this payment.`;
    if (reason.trim().length < 3) next.reason = 'Say why the refund is asked for.';
    setErrors(next);
    if (Object.keys(next).length) return;
    setSaving(true);
    try {
      onRaised(await raiseRefund({ source: payment.source, paymentId: payment.id, amount: paise, reason: reason.trim() }, { idempotencyKey }), payment);
    } catch (err) {
      const failure = apiError(err, 'Could not raise the refund request.');
      setErrors({ ...apiFieldErrors(err), form: failure.message });
      setSaving(false);
      if (failure.status === 409 && failure.code !== 'idempotency_in_progress') onConflict?.();
      throw err;
    }
  }

  const whole = rupeesToPaise(amount, currency) === left && left === Number(payment?.amount);

  return (
    <Drawer icon="ti-back-left" title="Request Refund" label="Request refund" busy={saving} onClose={onClose} onSubmit={submit}
      footer={(
        <>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={saving}>Cancel</button>
          {payment ? <button type="submit" className="legacy-btn legacy-btn-success" disabled={saving} data-testid="refund-request-submit"><Icon className="ti ti-check" /> {saving ? 'Sending…' : 'Send for Approval'}</button> : null}
        </>
      )}>
      {!payment ? (
        <p className="rf-note is-warning"><Icon className="ti ti-info-alt" /> <span>Nothing on this order can be refunded right now: its payments are unpaid, already refunded, or already have a refund request open.</span></p>
      ) : (
        <>
          {choices.length > 1 ? (
            <div className="field-cell">
              <div className="float-field float-always">
                <Select className="float-control" value={chosenKey} onChange={(event) => choose(event.target.value)} aria-label="Payment to refund">
                  {choices.map((entry) => (
                    <option key={`${entry.source}:${entry.id}`} value={`${entry.source}:${entry.id}`}>
                      {`${entry.label} · ${formatMoney(entry.amount, { currency: entry.currency })}${entry.method ? ` · ${methodLabel(entry.method)}` : ''}`}
                    </option>
                  ))}
                </Select>
                <span className="float-label">Payment to Refund <span className="req">*</span></span>
              </div>
            </div>
          ) : null}

          <dl className="rf-summary" data-testid="refund-request-summary">
            <div><dt>Payment</dt><dd>{payment.label}<small>Order {orderNumber || payment.orderNumber}</small></dd></div>
            <div><dt>Paid</dt><dd className="rf-amount">{formatMoney(payment.amount, { currency: payment.currency })}</dd></div>
            <div><dt>Student</dt><dd>{payment.customer?.name || '—'}</dd></div>
            <div><dt>Paid by</dt><dd>{payment.method ? methodLabel(payment.method) : '—'}{payment.reference ? <small>{payment.reference}</small> : null}</dd></div>
            {Number(payment.refunded) > 0 ? <div className="is-wide"><dt>Already refunded</dt><dd>{formatMoney(payment.refunded, { currency: payment.currency })}<small>{formatMoney(left, { currency: payment.currency })} can still be refunded</small></dd></div> : null}
          </dl>

          <p className="rf-note">
            <Icon className="ti ti-info-alt" />
            <span>
              Nothing is refunded yet. The request goes to a designated approver; once it is approved,
              {gateway
                ? <> the money is sent back to the payer through <strong>{gateway}</strong>.</>
                : <> the refund is recorded with the mode the approver names (the money is paid back outside the console).</>}
              {' '}You can revoke the request until it is decided.
            </span>
          </p>

          <label className="field-cell">
            <div className={`float-field float-always ${errors.amount ? 'has-error' : ''}`}>
              <input type="number" className="float-control" autoFocus min={paiseToDecimal(1, currency)} max={paiseToRupeesInput(left, currency)} step={paiseToDecimal(1, currency)} inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} aria-label="Refund amount" />
              <span className="float-label">Refund Amount ({currencySymbol(payment?.currency)}) <span className="req">*</span></span>
            </div>
            {errors.amount ? <span className="co-field-error">{errors.amount}</span> : <span className="rf-count" style={{ alignSelf: 'flex-start' }}>{whole ? 'The whole payment.' : `A part of it; up to ${formatMoney(left, { currency: payment.currency })}.`}</span>}
          </label>

          <label className="field-cell rf-field">
            <div className={`float-field float-always ${errors.reason ? 'has-error' : ''}`}>
              <textarea className="float-control" maxLength={REASON_MAX} value={reason} onChange={(event) => setReason(event.target.value)} aria-label="Reason for the refund" />
              <span className="float-label">Reason <span className="req">*</span></span>
            </div>
            {errors.reason ? <span className="co-field-error">{errors.reason}</span> : null}
            <span className="rf-count">{reason.length}/{REASON_MAX}</span>
          </label>

          {errors.form ? <p className="rf-note is-error" role="alert"><Icon className="ti ti-alert" /> <span>{errors.form}</span></p> : null}
        </>
      )}
    </Drawer>
  );
}

// ── Approve or reject ────────────────────────────────────────────────────────

/**
 * `request` is a row of GET /refunds; `action` is 'approve' or 'reject'.
 * `onDecided(request)` with the request as the API answers it; `onChanged()`
 * when the list is out of date (someone else decided it, or the gateway's
 * answer changed the request without settling it).
 */
export function RefundDecisionDrawer({ request, action, onClose, onDecided, onChanged }) {
  const approving = action === 'approve';
  const modes = useRefundModes();
  const gateway = request.gateway;
  // A gateway payment is sent back through its gateway unless the approver says it was refunded already.
  const [via, setVia] = useState(gateway && gateway.configured ? 'gateway' : 'record');
  const [mode, setMode] = useState(gateway ? 'gateway' : '');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  // The request is no longer pending (the gateway's answer was lost and it is processing, or someone
  // else decided it): nothing more can be done from this form.
  const [stale, setStale] = useState(false);
  const submitOnce = useSubmitOnce();
  const sends = approving && gateway && via === 'gateway';

  function submit(event) {
    event.preventDefault();
    submitOnce(save);
  }

  async function save(idempotencyKey) {
    if (stale) return;
    const next = {};
    if (approving && !sends && !mode) next.mode = 'Choose how the money was paid back.';
    if (!approving && note.trim().length < 3) next.note = 'Say why the request is rejected.';
    setErrors(next);
    if (Object.keys(next).length) return;
    setSaving(true);
    try {
      const result = approving
        ? await approveRefund(request.id, { via: gateway ? via : undefined, mode: sends ? undefined : mode, note: note.trim() }, { idempotencyKey })
        : await rejectRefund(request.id, note.trim(), { idempotencyKey });
      onDecided(result);
    } catch (err) {
      const failure = apiError(err, approving ? 'Could not approve the refund.' : 'Could not reject the request.');
      setErrors({ ...apiFieldErrors(err), form: failure.message });
      setSaving(false);
      if (['refund_outcome_unknown', 'refund_request_not_open', 'refund_request_changed'].includes(failure.code)) setStale(true);
      // The gateway refused or did not answer, or someone else decided it: the row has changed.
      if (failure.status !== 422 && failure.code !== 'idempotency_in_progress') onChanged?.();
      throw err;
    }
  }

  return (
    <Drawer icon={approving ? 'ti-check' : 'ti-close'} title={approving ? `Approve Refund #${request.id}` : `Reject Refund #${request.id}`} label={approving ? 'Approve refund' : 'Reject refund'}
      busy={saving} onClose={onClose} onSubmit={submit}
      footer={(
        <>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={saving}>{stale ? 'Close' : 'Cancel'}</button>
          {stale ? null : (
            <button type="submit" className={`legacy-btn ${approving ? 'legacy-btn-success' : 'legacy-btn-danger'}`} disabled={saving} data-testid="refund-decision-submit">
              <Icon className={`ti ${approving ? 'ti-check' : 'ti-close'}`} />{' '}
              {saving ? (sends ? `Asking ${gateway.label}…` : 'Saving…') : (approving ? (sends ? `Approve & Refund ${formatMoney(request.amount, { currency: request.currency })}` : 'Approve & Record Refund') : 'Reject Request')}
            </button>
          )}
        </>
      )}>
      <dl className="rf-summary" data-testid="refund-decision-summary">
        <div><dt>Refund asked for</dt><dd className="rf-amount">{formatMoney(request.amount, { currency: request.currency })}</dd></div>
        <div><dt>Of the payment</dt><dd>{formatMoney(request.payment.amount, { currency: request.payment.currency || request.currency })}<small>{request.payment.label} · Order {request.payment.orderNumber}</small></dd></div>
        <div><dt>Student</dt><dd>{request.customer?.name || '—'}</dd></div>
        <div><dt>Paid by</dt><dd>{request.payment.methodLabel || request.payment.method || '—'}{request.payment.reference ? <small>{request.payment.reference}</small> : null}</dd></div>
        <div><dt>Requested by</dt><dd>{request.requestedBy?.name || '—'}<small>{fmtRefundMoment(request.requestedAt)}</small></dd></div>
        <div className="is-wide"><dt>Reason</dt><dd style={{ fontWeight: 400 }}>{request.reason}</dd></div>
      </dl>

      {request.gatewayError ? <p className="rf-note is-warning"><Icon className="ti ti-alert" /> <span>Last attempt: {request.gatewayError}</span></p> : null}

      {approving && gateway ? (
        <fieldset className="rf-choice">
          <legend>How is the money going back?</legend>
          <label className={`${via === 'gateway' ? 'is-on' : ''} ${gateway.configured ? '' : 'is-off'}`}>
            <input type="radio" name="refund-via" value="gateway" checked={via === 'gateway'} disabled={!gateway.configured || saving} onChange={() => setVia('gateway')} />
            <span>
              Send it back through {gateway.label} now
              <small>{gateway.configured
                ? `${gateway.label} returns ${formatMoney(request.amount, { currency: request.currency })} to the payer from your ${gateway.label} balance. This moves real money and cannot be undone.`
                : `${gateway.label} is not set up under Settings → Payments, so it cannot be asked.`}</small>
            </span>
          </label>
          <label className={via === 'record' ? 'is-on' : ''}>
            <input type="radio" name="refund-via" value="record" checked={via === 'record'} disabled={saving} onChange={() => setVia('record')} />
            <span>
              It was already paid back: record it only
              <small>Nothing is sent to {gateway.label}. Use this when the refund was made from the {gateway.label} dashboard or by other means.</small>
            </span>
          </label>
        </fieldset>
      ) : null}

      {approving && !sends ? (
        <>
          {!gateway ? <p className="rf-note"><Icon className="ti ti-info-alt" /> <span>This payment was not taken by a gateway, so approving <strong>records</strong> the refund: pay the money back by the mode you choose here.</span></p> : null}
          <div className="field-cell">
            <div className={`float-field float-always ${errors.mode ? 'has-error' : ''}`}>
              <Select className="float-control" value={mode} onChange={(event) => setMode(event.target.value)} aria-label="Refund mode">
                <option value="">Choose a mode</option>
                {modes.map((entry) => <option key={entry.code} value={entry.code}>{entry.label}</option>)}
              </Select>
              <span className="float-label">Refunded By <span className="req">*</span></span>
            </div>
            {errors.mode ? <span className="co-field-error">{errors.mode}</span> : null}
          </div>
        </>
      ) : null}

      <label className="field-cell rf-field">
        <div className={`float-field float-always ${errors.note ? 'has-error' : ''}`}>
          <textarea className="float-control" maxLength={REASON_MAX} value={note} onChange={(event) => setNote(event.target.value)} aria-label={approving ? 'Note' : 'Reason for rejecting'} autoFocus={!approving} />
          <span className="float-label">{approving ? 'Note (optional)' : <>Reason for Rejecting <span className="req">*</span></>}</span>
        </div>
        {errors.note ? <span className="co-field-error">{errors.note}</span> : null}
      </label>

      {errors.form ? <p className="rf-note is-error" role="alert"><Icon className="ti ti-alert" /> <span>{errors.form}</span></p> : null}
    </Drawer>
  );
}
