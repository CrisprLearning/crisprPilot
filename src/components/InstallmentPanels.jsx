import React, { useEffect, useState } from 'react';
import Icon from './Icon';
import Select from './Select';
import { apiError, apiFieldErrors } from '../lib/api';
import { formatDay, methodLabel } from '../lib/paymentsModel';
import { formatInstitute } from '../lib/instituteTime';
import {
  AMOUNT_MAX, NOTE_MAX, PAYMENT_EVENT_LABELS, listPaymentEvents, mergePayments, updatePaymentAmount,
} from '../lib/ordersApi';
import { currencySymbol, formatMoney, paiseToDecimal, paiseToRupeesInput, rupeesInputError, rupeesToPaise } from '../lib/money';

// What an admin can do to an unpaid fee installment besides marking it paid
// and moving its due date (those are in CommerceOrderPanels): change its
// amount and merge it with another. Plus the trail of every edit. (Its payment
// link has its own side drawer: PaymentLinkDrawer.jsx.) Each dialog takes the
// payment as GET /payments shapes it ({ id, label, amount, dueOn, … }).


function fmtDay(day) {
  return formatDay(day);
}

function fmtMoment(epoch) {
  return formatInstitute(epoch);
}

function Dialog({ icon, title, label, saving, onClose, wide, children, footer, onSubmit }) {
  const Body = onSubmit ? 'form' : 'div';
  return (
    <div className="legacy-modal-backdrop active" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) onClose(); }}>
      <div className="legacy-modal-dialog" style={wide ? { width: 'min(720px, calc(100vw - 32px))' } : undefined} role="dialog" aria-modal="true" aria-label={label}>
        <div className="legacy-modal-header">
          <h3><Icon className={`ti ${icon}`} /> {title}</h3>
          <button type="button" className="legacy-modal-close" onClick={onClose} disabled={saving} aria-label="Close"><Icon className="ti ti-close" /></button>
        </div>
        <Body className="orders-modal-form form-modal" {...(onSubmit ? { onSubmit, noValidate: true } : {})}>
          <div className="legacy-modal-body">{children}</div>
          <div className="legacy-modal-footer">{footer}</div>
        </Body>
      </div>
    </div>
  );
}

// ── Change the amount of an unpaid installment ───────────────────────────────

export function AmountModal({ payment, orderNumber, onClose, onSaved, onConflict }) {
  // Typed in major units (up to the currency's decimals), sent in minor units.
  const currency = { currency: payment.currency };
  const [amount, setAmount] = useState(paiseToRupeesInput(Number(payment.amount) || 0, currency));
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const hasLink = payment.paymentLink?.status === 'active';

  async function submit(event) {
    event.preventDefault();
    if (saving) return;
    const paise = rupeesToPaise(amount, currency);
    if (paise === null || paise < 1 || paise > AMOUNT_MAX) {
      setErrors({ amount: paise === null ? rupeesInputError(amount, 'The new amount', currency) : `Enter an amount from ${formatMoney(1, currency)} to ${formatMoney(AMOUNT_MAX, currency)}.` });
      return;
    }
    if (paise === Number(payment.amount)) {
      setErrors({ amount: 'That is the amount it already has.' });
      return;
    }
    setSaving(true);
    setErrors({});
    try {
      onSaved(await updatePaymentAmount(payment.id, { amount: paise, note: note.trim() }));
    } catch (err) {
      const failure = apiError(err, 'Could not change the amount.');
      setErrors({ ...apiFieldErrors(err), form: failure.message });
      setSaving(false);
      if (failure.status === 409) onConflict?.();
    }
  }

  const change = rupeesToPaise(amount, currency) === null ? 0 : rupeesToPaise(amount, currency) - Number(payment.amount);

  return (
    <Dialog icon="ti-pencil" title="Change Amount" label="Change installment amount" saving={saving} onClose={onClose} onSubmit={submit}
      footer={(
        <>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" className="legacy-btn legacy-btn-success" disabled={saving}><Icon className="ti ti-check" /> {saving ? 'Saving…' : 'Save Amount'}</button>
        </>
      )}>
      <div className="asset-form-section">
        <div className="asset-form-section-title"><Icon className="ti ti-wallet" /> {payment.label}</div>
        <p className="field-static-label">
          Now <strong>{formatMoney(payment.amount, { currency: payment.currency })}</strong> on order <strong>{orderNumber}</strong>{payment.dueOn ? <>, due {fmtDay(payment.dueOn)}</> : null}. The order's total changes by the same difference.
        </p>
        <div className="asset-form-grid">
          <label className="field-cell">
            <div className={`float-field float-always ${errors.amount ? 'has-error' : ''}`}>
              <input type="number" className="float-control" autoFocus min={paiseToDecimal(1, currency)} max={paiseToRupeesInput(AMOUNT_MAX, currency)} step={paiseToDecimal(1, currency)} inputMode="decimal" value={amount} onChange={(event) => { setAmount(event.target.value); setErrors({}); }} />
              <span className="float-label">New Amount ({currencySymbol(payment.currency)}) <span className="req">*</span></span>
            </div>
            {errors.amount ? <span className="co-field-error">{errors.amount}</span> : null}
          </label>
          <label className="field-cell">
            <div className="float-field">
              <input type="text" className="float-control" placeholder=" " maxLength={NOTE_MAX} value={note} onChange={(event) => setNote(event.target.value)} />
              <span className="float-label">Why (kept in the history)</span>
            </div>
          </label>
        </div>
        {change !== 0 ? <p className="field-static-label">Order total {change > 0 ? 'goes up' : 'comes down'} by <strong>{formatMoney(Math.abs(change), currency)}</strong>.</p> : null}
        {hasLink ? <p className="co-note"><Icon className="ti ti-info-alt" /> The payment link already shared for this installment is withdrawn, so the old amount cannot be paid. Share a new one afterwards.</p> : null}
        {errors.form ? <p className="co-form-error" role="alert"><Icon className="ti ti-alert" /> {errors.form}</p> : null}
      </div>
    </Dialog>
  );
}

// ── Merge two unpaid installments ────────────────────────────────────────────

/** `others` are the order's other unpaid fee installments. */
export function MergeModal({ payment, others, orderNumber, onClose, onSaved, onConflict }) {
  const [withId, setWithId] = useState(others.length === 1 ? String(others[0].id) : '');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const other = others.find((entry) => String(entry.id) === withId);
  const sum = Number(payment.amount) + Number(other?.amount || 0);

  async function submit(event) {
    event.preventDefault();
    if (saving) return;
    if (!other) {
      setError('Choose the installment to merge in.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      onSaved(await mergePayments(payment.id, other.id), other);
    } catch (err) {
      const failure = apiError(err, 'Could not merge the installments.');
      setError(failure.message);
      setSaving(false);
      if (failure.status === 409) onConflict?.();
    }
  }

  return (
    <Dialog icon="ti-layers" title="Merge Installments" label="Merge installments" saving={saving} onClose={onClose} onSubmit={submit}
      footer={(
        <>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" className="legacy-btn legacy-btn-success" disabled={saving || !other}><Icon className="ti ti-check" /> {saving ? 'Merging…' : 'Merge'}</button>
        </>
      )}>
      <div className="asset-form-section">
        <div className="asset-form-section-title"><Icon className="ti ti-wallet" /> {payment.label}</div>
        <p className="field-static-label">
          <strong>{formatMoney(payment.amount, { currency: payment.currency })}</strong> on order <strong>{orderNumber}</strong>{payment.dueOn ? <>, due {fmtDay(payment.dueOn)}</> : null}. It keeps its due date and takes the other installment's amount; the other one is cancelled. The order's total does not change.
        </p>
        <div className="asset-form-grid">
          <div className="field-cell full-span">
            <div className={`float-field float-always ${error ? 'has-error' : ''}`}>
              <Select className="float-control" value={withId} onChange={(event) => { setWithId(event.target.value); setError(''); }} aria-label="Installment to merge in">
                <option value="">Choose an installment</option>
                {others.map((entry) => <option key={entry.id} value={entry.id}>{entry.label} · {formatMoney(entry.amount, { currency: entry.currency || payment.currency })}{entry.dueOn ? ` · due ${fmtDay(entry.dueOn)}` : ''}</option>)}
              </Select>
              <span className="float-label">Merge In <span className="req">*</span></span>
            </div>
          </div>
        </div>
        {other ? <p className="field-static-label">After merging: <strong>{payment.label}</strong> is <strong>{formatMoney(sum, { currency: payment.currency })}</strong>, due {fmtDay(payment.dueOn)}; {other.label} is cancelled.</p> : null}
        {other && (payment.paymentLink?.status === 'active' || other.paymentLink?.status === 'active') ? <p className="co-note"><Icon className="ti ti-info-alt" /> Payment links already shared for these installments are withdrawn.</p> : null}
        {error ? <p className="co-form-error" role="alert"><Icon className="ti ti-alert" /> {error}</p> : null}
      </div>
    </Dialog>
  );
}

// ── Every edit of an installment ─────────────────────────────────────────────

const FIELD_LABELS = { amount: 'Amount', dueOn: 'Due', paymentStatus: 'Status', status: 'Status', method: 'Method', paidOn: 'Paid on', gateway: 'Gateway', sentTo: 'Sent to' };

function describe(values, currency) {
  if (!values || typeof values !== 'object') return '';
  return Object.entries(values)
    .filter(([key, value]) => FIELD_LABELS[key] && value !== null && value !== '' && typeof value !== 'object')
    .map(([key, value]) => {
      if (key === 'amount') return `${FIELD_LABELS[key]} ${formatMoney(value, { currency: values.currency || currency })}`;
      if (key === 'dueOn' || key === 'paidOn') return `${FIELD_LABELS[key]} ${fmtDay(value)}`;
      if (key === 'method' || key === 'gateway') return `${FIELD_LABELS[key]} ${methodLabel(value)}`;
      return `${FIELD_LABELS[key]} ${value}`;
    })
    .join(' · ');
}

export function PaymentHistoryModal({ payment, orderNumber, onClose }) {
  const [events, setEvents] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    listPaymentEvents(payment.id, { signal: controller.signal })
      .then(setEvents)
      .catch((err) => {
        if (!controller.signal.aborted) setError(apiError(err, 'Could not load the history.').message);
      });
    return () => controller.abort();
  }, [payment.id]);

  return (
    <Dialog icon="ti-agenda" title={`History · ${payment.label}`} label="Installment history" onClose={onClose} wide
      footer={<button type="button" className="legacy-btn legacy-btn-default" onClick={onClose}>Close</button>}>
      <p className="field-static-label">Every edit of this installment on order <strong>{orderNumber}</strong>, newest first.</p>
      {!events && !error ? <div className="co-drawer-state"><Icon className="ti ti-reload co-spin" /> Loading…</div> : null}
      {error ? <p className="co-form-error" role="alert"><Icon className="ti ti-alert" /> {error}</p> : null}
      {events && events.length === 0 ? <p className="field-static-label">Nothing has been changed on this installment yet.</p> : null}
      {events && events.length > 0 ? (
        <ol className="opc-steps">
          {events.map((entry) => {
            const before = describe(entry.before, payment.currency);
            const after = describe(entry.after, payment.currency);
            return (
              <li key={entry.id} className="opc-step is-info">
                <span className="opc-step-dot"><Icon className="ti ti-pencil" /></span>
                <div className="opc-step-body">
                  <div className="opc-step-top">
                    <span className="opc-step-label">{PAYMENT_EVENT_LABELS[entry.action] || entry.action}</span>
                    <span className="opc-step-amt" style={{ fontWeight: 500, fontSize: 12.5 }}>{fmtMoment(entry.at)}</span>
                  </div>
                  <div className="opc-step-meta">
                    {before ? <span>Was: {before}</span> : null}
                    {after ? <span>Now: {after}</span> : null}
                    {entry.note ? <span className="opc-note"><Icon className="ti ti-comment-alt" /> {entry.note}</span> : null}
                    <span><Icon className="ti ti-user" /> {entry.actorName || entry.actor || 'System'}</span>
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      ) : null}
    </Dialog>
  );
}
