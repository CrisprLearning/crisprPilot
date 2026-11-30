import React, { useEffect, useState } from 'react';
import Icon from './Icon';
import Select from './Select';
import { apiError, apiFieldErrors } from '../lib/api';
import { methodLabel } from '../lib/paymentsModel';
import { useOrderModes, useRefundModes } from '../lib/paymentModes';
import {
  NOTE_MAX, REFERENCE_MAX, cancelOrder, deliveryStatusMeta, listOrderEvents, orderLifecycleMeta, recordManualOrderPayment, refundOrder, updateManualOrder,
} from '../lib/ordersApi';
import useSubmitOnce from '../lib/useSubmitOnce';
import { formatMoney, paiseToRupeesInput, rupeesInputError, rupeesToPaise } from '../lib/money';

// What can be done to an order from its detail drawer, beyond its installments
// and its delivery: take a later payment on a manual order, correct its
// address or note, cancel it, record a refund, and read its audit log. Cancel
// and refund work the same for online and manual orders. Which of them an
// order allows is decided by the API (`order.actions`).


function todayInIndia() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
}

function fmtMoment(epoch) {
  if (!epoch) return '';
  return new Date(epoch * 1000).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function Dialog({ icon, title, label, saving, onClose, children, footer, onSubmit, wide }) {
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

function Text({ label, value, onChange, error, max = NOTE_MAX, required, full, ...rest }) {
  return (
    <label className={`field-cell ${full ? 'full-span' : ''}`}>
      <div className={`float-field ${error ? 'has-error' : ''}`}>
        <input type="text" className="float-control" placeholder=" " maxLength={max} value={value} onChange={(event) => onChange(event.target.value)} {...rest} />
        <span className="float-label">{label}{required ? <span className="req"> *</span> : null}</span>
      </div>
      {error ? <span className="co-field-error">{error}</span> : null}
    </label>
  );
}

// ── Money received later on a manual order ───────────────────────────────────

export function ManualPaymentModal({ order, onClose, onSaved, onConflict }) {
  // The payment modes switched on in Settings → Payments.
  const methods = useOrderModes();
  const today = todayInIndia();
  // Paise; the field is typed in rupees (up to two decimals).
  const due = Number(order.outstanding) || 0;
  const [amount, setAmount] = useState(paiseToRupeesInput(due));
  const [method, setMethod] = useState('');
  const [reference, setReference] = useState('');
  const [paidOn, setPaidOn] = useState(today);
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  // One request at a time and one Idempotency-Key for as long as this form is open: a second
  // click in the same instant sends nothing, and a retry after a lost connection is not a second payment.
  const submitOnce = useSubmitOnce();

  function submit(event) {
    event.preventDefault();
    submitOnce(save);
  }

  async function save(idempotencyKey) {
    const next = {};
    const paise = rupeesToPaise(amount);
    if (paise === null) next.amount = rupeesInputError(amount, 'Amount received');
    else if (!(paise > 0)) next.amount = 'Enter the amount received.';
    else if (paise > due) next.amount = `Only ${formatMoney(due)} is pending on this order.`;
    if (!method) next.method = 'Choose how it was paid.';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(paidOn) || paidOn > today) next.paidOn = 'The payment date cannot be in the future.';
    setErrors(next);
    if (Object.keys(next).length) return;
    setSaving(true);
    try {
      onSaved(await recordManualOrderPayment(order.id, { amount: paise, method, reference: reference.trim(), paidOn, note: note.trim() }, { idempotencyKey }), paise);
    } catch (err) {
      const failure = apiError(err, 'Could not record the payment.');
      setErrors({ ...apiFieldErrors(err), form: failure.message });
      setSaving(false);
      if (failure.status === 409 && failure.code !== 'idempotency_in_progress') onConflict?.();
      throw err;
    }
  }

  const full = rupeesToPaise(amount) === due;
  return (
    <Dialog icon="ti-check" title={`Mark as Paid · Order #${order.orderNumber}`} label="Record payment" saving={saving} onClose={onClose} onSubmit={submit}
      footer={(
        <>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" className="legacy-btn legacy-btn-success" disabled={saving}><Icon className="ti ti-check" /> {saving ? 'Saving…' : (full ? 'Mark as Paid' : 'Record Part Payment')}</button>
        </>
      )}>
      <div className="asset-form-section">
        <p className="field-static-label"><strong>{formatMoney(due)}</strong> is pending of {formatMoney(order.total)}. Enter the full amount to mark the order as paid, or less to record a part payment.</p>
        <div className="asset-form-grid">
          <label className="field-cell">
            <div className={`float-field float-always ${errors.amount ? 'has-error' : ''}`}>
              <input type="number" className="float-control" autoFocus min="0.01" max={paiseToRupeesInput(due)} step="0.01" inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} />
              <span className="float-label">Amount Received (₹) <span className="req">*</span></span>
            </div>
            {errors.amount ? <span className="co-field-error">{errors.amount}</span> : null}
          </label>
          <div className="field-cell">
            <div className={`float-field float-always ${errors.method ? 'has-error' : ''}`}>
              <Select className="float-control" value={method} onChange={(event) => setMethod(event.target.value)} aria-label="Payment mode">
                <option value="">Choose a mode</option>
                {methods.map((entry) => <option key={entry.code} value={entry.code}>{entry.label}</option>)}
              </Select>
              <span className="float-label">Payment Mode <span className="req">*</span></span>
            </div>
            {errors.method ? <span className="co-field-error">{errors.method}</span> : null}
          </div>
          <label className="field-cell">
            <div className={`float-field float-always ${errors.paidOn ? 'has-error' : ''}`}>
              <input type="date" className="float-control" value={paidOn} max={today} onChange={(event) => setPaidOn(event.target.value)} />
              <span className="float-label">Paid On <span className="req">*</span></span>
            </div>
            {errors.paidOn ? <span className="co-field-error">{errors.paidOn}</span> : null}
          </label>
          <Text label="Reference / UTR / Receipt No." value={reference} onChange={setReference} max={REFERENCE_MAX} error={errors.reference} />
          <Text label="Note" value={note} onChange={setNote} error={errors.note} full />
        </div>
        {errors.form ? <p className="co-form-error" role="alert"><Icon className="ti ti-alert" /> {errors.form}</p> : null}
      </div>
    </Dialog>
  );
}

// ── Correct the address or the note of a manual order ────────────────────────

export function EditManualOrderModal({ order, hasProduct, onClose, onSaved, onConflict }) {
  const billing = order.billingAddress || {};
  const [address, setAddress] = useState({
    name: billing.name || '', mobile: billing.mobile || '', address: billing.address || '', locality: billing.locality || '',
    city: billing.city || '', state: billing.state || '', pincode: billing.pincode ? String(billing.pincode) : '',
  });
  const [note, setNote] = useState(order.note || '');
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const set = (key) => (value) => setAddress((current) => ({ ...current, [key]: value }));

  async function submit(event) {
    event.preventDefault();
    if (saving) return;
    const next = {};
    if (hasProduct) {
      if (!address.address.trim()) next.address = 'Enter the delivery address.';
      if (!address.city.trim()) next.city = 'Enter the city.';
      if (!/^\d{6}$/.test(address.pincode.trim())) next.pincode = 'Enter the 6-digit pincode.';
    }
    setErrors(next);
    if (Object.keys(next).length) return;
    const cleanAddress = Object.fromEntries(Object.entries(address).map(([key, value]) => [key, value.trim()]).filter(([, value]) => value));
    setSaving(true);
    try {
      // An address is sent when the order is delivered, or when one was actually typed for an order that is not.
      onSaved(await updateManualOrder(order.id, { note: note.trim(), ...(hasProduct || address.address.trim() ? { address: cleanAddress } : {}) }));
    } catch (err) {
      const failure = apiError(err, 'Could not save the order.');
      const fields = apiFieldErrors(err);
      setErrors({ ...Object.fromEntries(Object.entries(fields).map(([key, value]) => [key.split('.').pop(), value])), form: failure.message });
      setSaving(false);
      if (failure.status === 409) onConflict?.();
    }
  }

  return (
    <Dialog icon="ti-pencil" title={`Edit · Order #${order.orderNumber}`} label="Edit order" saving={saving} onClose={onClose} onSubmit={submit}
      footer={(
        <>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" className="legacy-btn legacy-btn-success" disabled={saving}><Icon className="ti ti-check" /> {saving ? 'Saving…' : 'Save'}</button>
        </>
      )}>
      <div className="asset-form-section">
        <p className="field-static-label">The address and the note can be changed until the order is dispatched. A payment is added with “Mark as paid”; items and amounts are not edited.</p>
        <div className="asset-form-grid">
          <Text label="Recipient Name" value={address.name} onChange={set('name')} max={120} />
          <Text label="Recipient Mobile" value={address.mobile} onChange={set('mobile')} max={10} inputMode="numeric" />
          <Text label="Address" value={address.address} onChange={set('address')} max={240} required={hasProduct} error={errors.address} full />
          <Text label="Locality" value={address.locality} onChange={set('locality')} max={120} />
          <Text label="City" value={address.city} onChange={set('city')} max={80} required={hasProduct} error={errors.city} />
          <Text label="State" value={address.state} onChange={set('state')} max={80} />
          <Text label="Pincode" value={address.pincode} onChange={(value) => set('pincode')(value.replace(/\D/g, ''))} max={6} inputMode="numeric" required={hasProduct} error={errors.pincode} />
          <Text label="Notes / Remarks" value={note} onChange={setNote} full error={errors.note} />
        </div>
        {errors.form ? <p className="co-form-error" role="alert"><Icon className="ti ti-alert" /> {errors.form}</p> : null}
      </div>
    </Dialog>
  );
}

// ── Cancel an order ──────────────────────────────────────────────────────────

export function CancelOrderModal({ order, onClose, onSaved, onConflict }) {
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const submitOnce = useSubmitOnce();

  const confirm = () => submitOnce(async () => {
    setSaving(true);
    setError('');
    try {
      onSaved(await cancelOrder(order.source, order.id, note.trim()));
    } catch (err) {
      const failure = apiError(err, 'Could not cancel the order.');
      setError(failure.message);
      setSaving(false);
      if (failure.status === 409) onConflict?.();
      throw err;
    }
  });

  return (
    <Dialog icon="ti-close" title={`Cancel Order #${order.orderNumber}`} label="Cancel order" saving={saving} onClose={onClose}
      footer={(
        <>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={saving}>Keep It</button>
          <button type="button" className="legacy-btn legacy-btn-danger" onClick={confirm} disabled={saving}><Icon className="ti ti-close" /> {saving ? 'Cancelling…' : 'Cancel Order'}</button>
        </>
      )}>
      <p className="field-static-label">
        The order is marked as cancelled and stays in the list. If it has a delivery that has not been dispatched, that is cancelled too.
      </p>
      <p className="field-static-label">
        {Number(order.paid) > 0 ? <>{formatMoney(order.paid)} has been paid on it. Cancelling does not return that: record it with <strong>Refund</strong>. </> : null}
        Course access and batch membership are not changed by this.
      </p>
      <div className="asset-form-grid"><Text label="Why it is cancelled" value={note} onChange={setNote} full autoFocus /></div>
      {error ? <p className="co-form-error" role="alert"><Icon className="ti ti-alert" /> {error}</p> : null}
    </Dialog>
  );
}

// ── Record a refund ──────────────────────────────────────────────────────────

export function RefundOrderModal({ order, onClose, onSaved, onConflict }) {
  // The payment modes switched on in Settings → Payments, and back through the gateway.
  const modes = useRefundModes();
  // Paise; the field is typed in rupees (up to two decimals). An order can be refunded in
  // parts: what can still be refunded is what was paid less what has been refunded already.
  const paid = Number(order.paid) || 0;
  const already = Number(order.refunded) || 0;
  const left = Math.max(0, paid - already);
  const refunds = Array.isArray(order.refunds) ? order.refunds : [];
  const [amount, setAmount] = useState(paiseToRupeesInput(left));
  const [mode, setMode] = useState('');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const submitOnce = useSubmitOnce();

  function submit(event) {
    event.preventDefault();
    submitOnce(save);
  }

  async function save(idempotencyKey) {
    const next = {};
    const paise = rupeesToPaise(amount);
    if (paise === null) next.amount = rupeesInputError(amount, 'Amount refunded');
    else if (!(paise > 0)) next.amount = 'Enter the amount refunded.';
    else if (paise > left) {
      next.amount = already > 0
        ? `Only ${formatMoney(left)} is left to refund: ${formatMoney(paid)} was paid and ${formatMoney(already)} has been refunded.`
        : `Only ${formatMoney(paid)} was paid on this order.`;
    }
    if (!mode) next.mode = 'Choose how it was refunded.';
    setErrors(next);
    if (Object.keys(next).length) return;
    setSaving(true);
    try {
      onSaved(await refundOrder(order.source, order.id, { amount: paise, mode, note: note.trim() }, { idempotencyKey }), paise);
    } catch (err) {
      const failure = apiError(err, 'Could not record the refund.');
      setErrors({ ...apiFieldErrors(err), form: failure.message });
      setSaving(false);
      if (failure.status === 409 && failure.code !== 'idempotency_in_progress') onConflict?.();
      throw err;
    }
  }

  const whole = rupeesToPaise(amount) === left;

  return (
    <Dialog icon="ti-back-left" title={`Refund · Order #${order.orderNumber}`} label="Record refund" saving={saving} onClose={onClose} onSubmit={submit}
      footer={(
        <>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" className="legacy-btn legacy-btn-danger" disabled={saving}><Icon className="ti ti-check" /> {saving ? 'Saving…' : 'Record Refund'}</button>
        </>
      )}>
      <div className="asset-form-section">
        <p className="co-note"><Icon className="ti ti-info-alt" /> This records a refund that you have made or will make yourself. It does not send any money: nothing is returned through the payment gateway by this.</p>
        <p className="field-static-label">
          {formatMoney(paid)} was paid on this order{already > 0 ? <>, and {formatMoney(already)} of it has been refunded: <strong>{formatMoney(left)}</strong> can still be refunded</> : null}.
          {' '}{whole
            ? 'Refunding all of it marks the order as Refunded.'
            : 'Refunding a part of it marks the order as Partially Refunded; the rest can be refunded later.'}
          {' '}Course access and batch membership are not changed.
        </p>
        {refunds.length > 0 ? (
          <ul className="co-refund-history" aria-label="Refunds recorded so far">
            {refunds.map((entry) => (
              <li key={entry.id}>
                <strong>{formatMoney(entry.amount)}</strong> by {methodLabel(entry.mode)} · {fmtMoment(entry.at)}
                {entry.by?.name ? <> · {entry.by.name}</> : null}{entry.note ? <> · {entry.note}</> : null}
              </li>
            ))}
          </ul>
        ) : null}
        <div className="asset-form-grid">
          <label className="field-cell">
            <div className={`float-field float-always ${errors.amount ? 'has-error' : ''}`}>
              <input type="number" className="float-control" autoFocus min="0.01" max={paiseToRupeesInput(left)} step="0.01" inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} />
              <span className="float-label">Amount Refunded (₹) <span className="req">*</span></span>
            </div>
            {errors.amount ? <span className="co-field-error">{errors.amount}</span> : null}
          </label>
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
          <Text label="Note (reference, reason)" value={note} onChange={setNote} full error={errors.note} />
        </div>
        {errors.form ? <p className="co-form-error" role="alert"><Icon className="ti ti-alert" /> {errors.form}</p> : null}
      </div>
    </Dialog>
  );
}

// ── The order's audit log ────────────────────────────────────────────────────

const EVENT_LABELS = { created: 'Order created', payment_recorded: 'Payment recorded', edited: 'Order edited', cancelled: 'Order cancelled', refunded: 'Refund recorded' };

// What the log stores is written for the system (field names, codes). It is shown
// in words: every field has a label, and its value is said the way the rest of the
// console says it (money, dates, the names of statuses and payment modes).
const FIELD_LABELS = {
  customer: 'Customer', candidateId: 'Student ID', name: 'Name', mobile: 'Mobile', email: 'Email', new: 'New customer', leadId: 'Lead ID',
  items: 'Items', subtotal: 'Subtotal', discount: 'Discount', discountNote: 'Discount reason', extras: 'Taxes and charges', total: 'Total',
  orderDate: 'Order date', batchId: 'Batch ID', address: 'Address', locality: 'Locality', city: 'City', state: 'State', pincode: 'Pincode',
  payment: 'Payment', status: 'Payment status', amountPaid: 'Amount paid', method: 'Payment mode', mode: 'Refund mode', reference: 'Reference', paidOn: 'Paid on',
  notEnrolled: 'Could not be enrolled in', backOrder: 'Taken as a back-order', before: 'Before', after: 'After',
  orderStatus: 'Order status', delivery: 'Delivery', refund: 'This refund', refunded: 'Refunded so far', paid: 'Paid so far', outstanding: 'Still pending',
  completed: 'Paid in full', amount: 'Amount', note: 'Note',
};
const PAYMENT_STATE_LABELS = { paid: 'Paid', partial: 'Partially paid', pending: 'Pending' };
// The amounts an event stores (paise), shown as money.
const MONEY_KEYS = new Set(['unitPrice', 'subtotal', 'discount', 'extras', 'total', 'amountPaid', 'amount', 'paid', 'outstanding', 'refunded']);
const DATE_KEYS = new Set(['orderDate', 'paidOn']);

function fieldLabel(key) {
  if (FIELD_LABELS[key]) return FIELD_LABELS[key];
  // A field this screen does not know yet: its name, spaced out, rather than the raw identifier.
  const words = String(key).replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/_/g, ' ').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function fmtDay(value) {
  const date = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

function fieldValue(key, value) {
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (MONEY_KEYS.has(key) && typeof value === 'number') return formatMoney(value);
  if (DATE_KEYS.has(key)) return fmtDay(value);
  if (key === 'method' || key === 'mode') return methodLabel(value);
  if (key === 'orderStatus') return orderLifecycleMeta(value).label;
  if (key === 'delivery') return deliveryStatusMeta(value).label;
  if (key === 'status') return PAYMENT_STATE_LABELS[value] || String(value);
  return String(value);
}

// One entry of a list the log stores: an item line, a back-ordered line, or a plain value.
function listEntry(key, entry) {
  if (!entry || typeof entry !== 'object') return String(entry);
  const title = entry.title || entry.code || '';
  if (key === 'backOrder') return `${title} (${entry.inStock} in stock, ${entry.ordered} ordered)`;
  return [entry.quantity ? `${entry.quantity} ×` : '', title].filter(Boolean).join(' ');
}

// The stored values of an event as "Label: value" lines. Nested values carry the
// labels of what they are inside ("Customer · Mobile: …"); empty ones are left out.
function describe(values) {
  const out = [];
  const add = (path, key, value) => {
    if (value === null || value === undefined || value === '') return;
    const label = [...path, fieldLabel(key)].join(' · ');
    if (Array.isArray(value)) {
      if (value.length > 0) out.push(`${label}: ${value.map((entry) => listEntry(key, entry)).join(', ')}`);
    } else if (typeof value === 'object') {
      Object.entries(value).forEach(([inner, innerValue]) => add([...path, fieldLabel(key)], inner, innerValue));
    } else {
      out.push(`${label}: ${fieldValue(key, value)}`);
    }
  };
  if (values && typeof values === 'object') Object.entries(values).forEach(([key, value]) => add([], key, value));
  return out;
}

export function OrderHistoryModal({ order, onClose }) {
  const [events, setEvents] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    listOrderEvents(order.source, order.id, { signal: controller.signal })
      .then(setEvents)
      .catch((err) => { if (!controller.signal.aborted) setError(apiError(err, 'Could not load the audit log.').message); });
    return () => controller.abort();
  }, [order.source, order.id]);

  return (
    <Dialog icon="ti-agenda" title={`Audit Log · Order #${order.orderNumber}`} label="Order audit log" onClose={onClose} wide
      footer={<button type="button" className="legacy-btn legacy-btn-default" onClick={onClose}>Close</button>}>
      <p className="field-static-label">Who did what to this order, and when, newest first.</p>
      {!events && !error ? <div className="co-drawer-state"><Icon className="ti ti-reload co-spin" /> Loading…</div> : null}
      {error ? <p className="co-form-error" role="alert"><Icon className="ti ti-alert" /> {error}</p> : null}
      {events && events.length === 0 ? <p className="field-static-label">Nothing has been logged for this order.</p> : null}
      {events && events.length > 0 ? (
        <ol className="opc-steps">
          {events.map((entry) => (
            <li key={entry.id} className="opc-step is-info">
              <span className="opc-step-dot"><Icon className="ti ti-pencil" /></span>
              <div className="opc-step-body">
                <div className="opc-step-top">
                  <span className="opc-step-label">{EVENT_LABELS[entry.action] || entry.action}</span>
                  <span className="opc-step-amt" style={{ fontWeight: 500, fontSize: 12.5 }}>{fmtMoment(entry.at)}</span>
                </div>
                <div className="opc-step-meta">
                  <span><Icon className="ti ti-user" /> {entry.actorName || entry.actor || 'System'}</span>
                  {entry.note ? <span className="opc-note"><Icon className="ti ti-comment-alt" /> {entry.note}</span> : null}
                  {describe(entry.values).map((line) => <span key={line}>{line}</span>)}
                </div>
              </div>
            </li>
          ))}
        </ol>
      ) : null}
    </Dialog>
  );
}
