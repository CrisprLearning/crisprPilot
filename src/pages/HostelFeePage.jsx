import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiError, apiFieldErrors } from '../lib/api';
import useSubmitOnce from '../lib/useSubmitOnce';
import {
  CUSTOM_INVOICE_MAX,
  DUE_WITHIN_DAYS,
  ISSUE_MONTHS_AHEAD,
  ISSUE_MONTHS_BACK,
  NOTE_MAX,
  RECEIPT_MAX,
  createCustomHostelInvoice,
  getHostelFeeLedger,
  issueHostelFeeInvoices,
  previewHostelFeeIssue,
  recordHostelFeePayment,
  recordHostelFeePayments,
} from '../lib/hostelFeeApi';
import { hostelFeeModeLabel, useHostelFeeModes } from '../lib/paymentModes';
import { PERMS } from '../lib/permissions';
import { usePermission } from '../lib/userStore';
import ClassHostelFees from '../components/hostel/ClassHostelFees';
import FilterDropdown from '../components/FilterDropdown';
import HeaderActions from '../components/HeaderActions';
import Icon from '../components/Icon';
import Select from '../components/Select';
import ToastRegion from '../components/ToastRegion';
import './HostelFeePage.css';
import { currencySymbol, formatMoney, paiseToRupeesInput, rupeesInputError, rupeesToPaise } from '../lib/money';
import { formatInstitute } from '../lib/instituteTime';

// The hostel fee collection sheet: one row per student, a Deposit column and
// one column per fee month. A month's cell is that month's consolidated
// invoice: the monthly invoice (rent plus the hostel's set charges) and any
// custom invoices. Clicking a cell marks it paid. Monthly invoices are issued
// for a hostel's students; a custom invoice is raised for one student.

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const STATUS_RANK = { paid: 0, pending: 1, overdue: 2 };
const STATUS_ICON = { paid: 'ti-check', pending: 'ti-time', overdue: 'ti-alert' };
const STATUS_OPTIONS = [
  { value: 'all', label: 'All statuses' },
  { value: 'overdue', label: 'Overdue' },
  { value: 'pending', label: 'Pending' },
  { value: 'paid', label: 'Fully paid' },
];

// Every amount of the hostel fee API is in minor units with its row's `currency`; shown with formatMoney (src/lib/money.js).
const money = (minor, currency) => formatMoney(minor, { currency });

function plural(count, noun) {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

function percent(part, whole) {
  return whole ? Math.round((part / whole) * 100) : 0;
}

// 'YYYY-MM-DD' -> '5 Oct 2026'
function formatDate(iso) {
  const parts = String(iso || '').split('-');
  if (parts.length !== 3) return iso || '—';
  return `${Number(parts[2])} ${MONTHS[Number(parts[1]) - 1]} ${parts[0]}`;
}

// 'YYYY-MM' -> 'Oct 2026'
function monthName(month) {
  const parts = String(month || '').split('-');
  return `${MONTHS[Number(parts[1]) - 1]} ${parts[0]}`;
}

function formatTimestamp(seconds) {
  if (!seconds) return '';
  return formatInstitute(seconds);
}

// 'YYYY-MM' shifted by a number of months.
function shiftMonth(month, by) {
  const [year, index] = month.split('-').map(Number);
  const date = new Date(Date.UTC(year, index - 1 + by, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

// 'YYYY-MM-DD' shifted by a number of days.
function shiftDay(iso, by) {
  const [year, month, day] = iso.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day + by)).toISOString().slice(0, 10);
}

function daysBetween(fromIso, toIso) {
  return Math.round((Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / 86400000);
}

// A part payment leaves an invoice pending with amountPaid < amount.
function paidOf(entry) {
  return entry.status === 'paid' ? entry.amount : (entry.amountPaid || 0);
}

function balanceOf(entry) {
  return entry.amount - paidOf(entry);
}

function typeLabel(entry) {
  if (entry.type === 'DEPOSIT') return 'Caution deposit (refundable)';
  return `${entry.type === 'RENT' ? 'Monthly invoice' : 'Custom invoice'} · ${monthName(entry.month)}`;
}

// Sum a cell's invoices; its colour is the worst status among them.
function buildCell(entries) {
  if (!entries || entries.length === 0) return null;
  const cell = { entries, amount: 0, paid: 0, status: 'paid' };
  entries.forEach((entry) => {
    cell.amount += entry.amount;
    cell.paid += paidOf(entry);
    if (STATUS_RANK[entry.status] > STATUS_RANK[cell.status]) cell.status = entry.status;
  });
  return cell;
}

function deriveStudent(student, cellKeys) {
  const cells = {};
  let invoiced = 0;
  let balance = 0;
  let overdue = 0;
  let pending = 0;
  let invoiceCount = 0;
  let pendingCount = 0;
  let overdueCount = 0;

  cellKeys.forEach((key) => {
    const cell = buildCell(key === 'deposit' ? student.deposit : student.months?.[key]);
    cells[key] = cell;
    if (!cell) return;
    cell.entries.forEach((entry) => {
      invoiced += entry.amount;
      invoiceCount += 1;
      if (entry.status === 'overdue') { overdue += balanceOf(entry); overdueCount += 1; }
      if (entry.status === 'pending') { pending += balanceOf(entry); pendingCount += 1; }
    });
    balance += cell.amount - cell.paid;
  });

  return {
    ...student, cells, invoiced, balance, overdue, pending, invoiceCount, pendingCount, overdueCount,
    searchText: `${student.name} ${student.candidateId}`.toLowerCase(),
  };
}

function matchesStatus(student, status) {
  if (status === 'overdue') return student.overdue > 0;
  if (status === 'pending') return student.pending > 0;
  if (status === 'paid') return student.balance === 0;
  return true;
}

function StatusBadge({ status }) {
  return <span className={`hf-badge hf-st-${status}`}>{status}</span>;
}

function FieldError({ children }) {
  return children ? <span className="hf-field-error">{children}</span> : null;
}

// ── Record a payment against one invoice ─────────────────────────────────────

function PaymentForm({ entry, today, onCancel, onPaid, onBusy }) {
  // The Hostel Fee payment modes switched on in Settings → Payments.
  const modes = useHostelFeeModes();
  const balance = balanceOf(entry);
  // The amount is typed in major units (the currency's decimals at most) and sent in minor units.
  const [form, setForm] = useState({ amount: paiseToRupeesInput(balance, { currency: entry.currency }), paidOn: today, mode: '', receiptNo: '', note: '' });
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  const setField = (field, value) => {
    setForm((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: '', form: '' }));
  };

  const amount = rupeesToPaise(form.amount);
  const isPart = amount !== null && amount > 0 && amount < balance;

  // One request at a time (a ref, so two clicks in one tick send one) and one Idempotency-Key
  // while this form is open, renewed once the server has answered.
  const submitOnce = useSubmitOnce();
  function submit(event) {
    event.preventDefault();
    submitOnce((idempotencyKey) => send(idempotencyKey));
  }

  async function send(idempotencyKey) {
    const next = {};
    if (amount === null) {
      next.amount = rupeesInputError(form.amount, 'The amount');
    } else if (amount <= 0) {
      next.amount = 'Enter the amount received.';
    } else if (amount > balance) {
      next.amount = `Cannot be more than the balance due (${money(balance)}).`;
    } else if (entry.amountPaid > 0 && amount !== balance) {
      // At most two payments per invoice: the second must clear it.
      next.amount = `A part payment was already made. Pay the full balance (${money(balance)}).`;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(form.paidOn)) {
      next.paidOn = 'Enter the date the payment was received.';
    } else if (form.paidOn > today) {
      next.paidOn = 'Payment date cannot be in the future.';
    }
    if (!form.mode) next.mode = 'Choose how it was paid.';
    setErrors(next);
    if (Object.keys(next).length) return;

    setSaving(true);
    onBusy(true);
    try {
      const updated = await recordHostelFeePayment({
        id: entry.id, amount, paidOn: form.paidOn, mode: form.mode, receiptNo: form.receiptNo.trim(), note: form.note.trim(),
      }, { idempotencyKey });
      onPaid(updated, amount);
    } catch (error) {
      const { message } = apiError(error, 'Could not record the payment.');
      setErrors({ ...apiFieldErrors(error), form: message });
      throw error;
    } finally {
      setSaving(false);
      onBusy(false);
    }
  }

  return (
    <form className="hf-pay-form form-modal" onSubmit={submit} noValidate>
      <div className="hf-form-grid">
        <label className="field-cell">
          <div className={`float-field float-always ${errors.amount ? 'has-error' : ''}`}>
            <input
              type="number"
              min="0"
              step="any"
              max={paiseToRupeesInput(balance)}
              className="float-control"
              placeholder=" "
              value={form.amount}
              disabled={saving || entry.amountPaid > 0}
              onChange={(event) => setField('amount', event.target.value)}
            />
            <span className="float-label">Amount ({currencySymbol()}) <span className="hf-req">*</span></span>
          </div>
          <FieldError>{errors.amount}</FieldError>
          {!errors.amount && isPart && <span className="hf-hint">Part payment · {money(balance - amount)} will remain pending</span>}
        </label>
        <label className="field-cell">
          <div className={`float-field float-always ${errors.paidOn ? 'has-error' : ''}`}>
            <input
              type="date"
              className="float-control"
              max={today}
              value={form.paidOn}
              disabled={saving}
              onChange={(event) => setField('paidOn', event.target.value)}
            />
            <span className="float-label">Paid on <span className="hf-req">*</span></span>
          </div>
          <FieldError>{errors.paidOn}</FieldError>
        </label>
        <div className="field-cell">
          <div className={`float-field float-always ${errors.mode ? 'has-error' : ''}`}>
            <Select className="float-control" aria-label="Payment mode" value={form.mode} disabled={saving} onChange={(event) => setField('mode', event.target.value)}>
              <option value="">Select mode</option>
              {modes.map((mode) => <option key={mode.code} value={mode.code}>{mode.label}</option>)}
            </Select>
            <span className="float-label">Mode <span className="hf-req">*</span></span>
          </div>
          <FieldError>{errors.mode}</FieldError>
        </div>
        <label className="field-cell">
          <div className={`float-field float-always ${errors.receiptNo ? 'has-error' : ''}`}>
            <input
              type="text"
              className="float-control"
              placeholder="Optional"
              maxLength={RECEIPT_MAX}
              value={form.receiptNo}
              disabled={saving}
              onChange={(event) => setField('receiptNo', event.target.value)}
            />
            <span className="float-label">Receipt no.</span>
          </div>
          <FieldError>{errors.receiptNo}</FieldError>
        </label>
        <label className="field-cell hf-span-2">
          <div className={`float-field float-always ${errors.note ? 'has-error' : ''}`}>
            <input
              type="text"
              className="float-control"
              placeholder="Optional"
              maxLength={NOTE_MAX}
              value={form.note}
              disabled={saving}
              onChange={(event) => setField('note', event.target.value)}
            />
            <span className="float-label">Note</span>
          </div>
          <FieldError>{errors.note}</FieldError>
        </label>
      </div>
      {errors.form && <div className="hf-form-error" role="alert">{errors.form}</div>}
      <div className="hf-pay-actions">
        <button type="button" className="legacy-btn legacy-btn-default" onClick={onCancel} disabled={saving}>Cancel</button>
        <button type="submit" className="legacy-btn legacy-btn-success" disabled={saving}>
          <Icon className="ti ti-check" /> {saving ? 'Saving…' : isPart ? 'Record part payment' : 'Mark as paid'}
        </button>
      </div>
    </form>
  );
}

// Mark every unpaid invoice of a cell paid in full, with one mode and note:
// the month's consolidated invoice (rent plus the custom ones) in one go.
function CellPaymentForm({ entries, today, onCancel, onPaid, onBusy }) {
  // The Hostel Fee payment modes switched on in Settings → Payments.
  const modes = useHostelFeeModes();
  const total = entries.reduce((sum, entry) => sum + balanceOf(entry), 0);
  const [form, setForm] = useState({ paidOn: today, mode: '', receiptNo: '', note: '' });
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  const setField = (field, value) => {
    setForm((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: '', form: '' }));
  };

  // One request at a time (a ref, so two clicks in one tick send one) and one Idempotency-Key
  // while this form is open, renewed once the server has answered.
  const submitOnce = useSubmitOnce();
  function submit(event) {
    event.preventDefault();
    submitOnce((idempotencyKey) => send(idempotencyKey));
  }

  async function send(idempotencyKey) {
    const next = {};
    if (!/^\d{4}-\d{2}-\d{2}$/.test(form.paidOn)) next.paidOn = 'Enter the date the payment was received.';
    else if (form.paidOn > today) next.paidOn = 'Payment date cannot be in the future.';
    if (!form.mode) next.mode = 'Choose how it was paid.';
    setErrors(next);
    if (Object.keys(next).length) return;

    setSaving(true);
    onBusy(true);
    try {
      const result = await recordHostelFeePayments({
        ids: entries.map((entry) => entry.id), paidOn: form.paidOn, mode: form.mode, receiptNo: form.receiptNo.trim(), note: form.note.trim(),
      }, { idempotencyKey });
      onPaid(result);
    } catch (error) {
      const { message } = apiError(error, 'Could not record the payment.');
      setErrors({ ...apiFieldErrors(error), form: message });
      throw error;
    } finally {
      setSaving(false);
      onBusy(false);
    }
  }

  return (
    <form className="hf-pay-form hf-cell-pay form-modal" onSubmit={submit} noValidate>
      <div className="hf-cell-pay-head">
        <span>Mark all {entries.length} invoices as paid</span>
        <strong>{money(total)}</strong>
      </div>
      <div className="hf-form-grid">
        <label className="field-cell">
          <div className={`float-field float-always ${errors.paidOn ? 'has-error' : ''}`}>
            <input type="date" className="float-control" aria-label="Paid on" max={today} value={form.paidOn} disabled={saving} onChange={(event) => setField('paidOn', event.target.value)} />
            <span className="float-label">Paid on <span className="hf-req">*</span></span>
          </div>
          <FieldError>{errors.paidOn}</FieldError>
        </label>
        <div className="field-cell">
          <div className={`float-field float-always ${errors.mode ? 'has-error' : ''}`}>
            <Select className="float-control" aria-label="Payment mode for all" value={form.mode} disabled={saving} onChange={(event) => setField('mode', event.target.value)}>
              <option value="">Select mode</option>
              {modes.map((mode) => <option key={mode.code} value={mode.code}>{mode.label}</option>)}
            </Select>
            <span className="float-label">Mode <span className="hf-req">*</span></span>
          </div>
          <FieldError>{errors.mode}</FieldError>
        </div>
        <label className="field-cell hf-span-2">
          <div className={`float-field float-always ${errors.note ? 'has-error' : ''}`}>
            <input type="text" className="float-control" aria-label="Payment notes" placeholder="Optional" maxLength={NOTE_MAX} value={form.note} disabled={saving} onChange={(event) => setField('note', event.target.value)} />
            <span className="float-label">Notes</span>
          </div>
          <FieldError>{errors.note}</FieldError>
        </label>
      </div>
      {(errors.form || errors.ids) && <div className="hf-form-error" role="alert">{errors.form || errors.ids}</div>}
      <div className="hf-pay-actions">
        <button type="button" className="legacy-btn legacy-btn-default" onClick={onCancel} disabled={saving}>Cancel</button>
        <button type="submit" className="legacy-btn legacy-btn-success" disabled={saving}>
          <Icon className="ti ti-check" /> {saving ? 'Saving…' : `Mark ${money(total)} as paid`}
        </button>
      </div>
    </form>
  );
}

function InvoiceCard({ entry, today, canRecord, paying, onStartPayment, onCancelPayment, onPaid, onBusy }) {
  const settled = entry.status === 'paid' || entry.amountPaid > 0;
  const partPaid = entry.status !== 'paid' && entry.amountPaid > 0;

  return (
    <div className={`hf-invoice hf-st-${entry.status}`}>
      <div className="hf-invoice-top">
        <div>
          <div className="hf-invoice-type">{typeLabel(entry)}</div>
          <div className="hf-invoice-amt">{money(entry.amount, entry.currency)}</div>
        </div>
        <StatusBadge status={entry.status} />
      </div>
      {entry.breakdown?.length > 0 && (
        <ul className="hf-breakdown" aria-label="What the invoice is made of">
          {entry.breakdown.map((line) => <li key={line.label}><span>{line.label}</span><span>{money(line.amount, line.currency)}</span></li>)}
        </ul>
      )}
      <dl className="hf-kv">
        {partPaid && (
          <>
            <div><dt>Paid so far</dt><dd className="hf-good">{money(entry.amountPaid, entry.currency)}</dd></div>
            <div><dt>Balance</dt><dd className="hf-bad">{money(balanceOf(entry), entry.currency)}</dd></div>
          </>
        )}
        <div>
          <dt>Due on</dt>
          <dd>
            {formatDate(entry.dueOn)}
            {entry.status === 'overdue' && <div className="hf-late">{plural(Math.max(0, daysBetween(entry.dueOn, today)), 'day')} overdue</div>}
          </dd>
        </div>
        {settled && (
          <>
            <div>
              <dt>{entry.status === 'paid' ? 'Paid on' : 'Last paid on'}</dt>
              <dd>
                {entry.paidOn ? formatDate(entry.paidOn) : '—'}
                {entry.status === 'paid' && entry.paidOn && entry.paidOn > entry.dueOn && <div className="hf-late">Paid late</div>}
              </dd>
            </div>
            <div><dt>Mode</dt><dd>{entry.mode ? hostelFeeModeLabel(entry.mode) : '—'}</dd></div>
            <div><dt>Receipt no.</dt><dd>{entry.receiptNo || '—'}</dd></div>
          </>
        )}
        {entry.note && <div className="hf-span-2"><dt>Note</dt><dd>{entry.note}</dd></div>}
        {settled && entry.updatedAt && (
          <div className="hf-span-2">
            <dt>Recorded</dt>
            <dd className="hf-sub">{formatTimestamp(entry.updatedAt)}{entry.updatedBy ? ` by ${entry.updatedBy}` : ''}</dd>
          </div>
        )}
      </dl>

      {entry.status !== 'paid' && canRecord && (
        paying ? (
          <PaymentForm entry={entry} today={today} onCancel={onCancelPayment} onPaid={(updated, amount) => onPaid(entry, updated, amount)} onBusy={onBusy} />
        ) : (
          <div className="hf-pay-actions">
            <button type="button" className="legacy-btn legacy-btn-success" onClick={() => onStartPayment(entry.id)}>
              <Icon className="ti ti-money" /> Record payment
            </button>
          </div>
        )
      )}
    </div>
  );
}

// ── Issue a hostel's rent invoices for a month ───────────────────────────────

// In minor units (1,00,000.00 of the institute's currency).
const ADDITIONAL_MAX = 10000000;

// A student can be invoiced when their house has a rent and the month is not invoiced yet.
function canInvoice(row) {
  return !row.invoice && row.rent > 0;
}

function IssueInvoicesPanel({ hostels, students, today, onClose, onIssued }) {
  const currentMonth = today.slice(0, 7);
  const monthOptions = useMemo(() => {
    const options = [];
    for (let by = -ISSUE_MONTHS_BACK; by <= ISSUE_MONTHS_AHEAD; by += 1) options.push(shiftMonth(currentMonth, by));
    return options;
  }, [currentMonth]);

  // The month after the last one this hostel was invoiced for, and never before this month.
  const suggestedMonth = useCallback((residenceId) => {
    let latest = '';
    students.forEach((student) => {
      if (student.residenceId !== residenceId) return;
      Object.entries(student.months || {}).forEach(([month, entries]) => {
        if (month > latest && entries.some((entry) => entry.type === 'RENT')) latest = month;
      });
    });
    const next = latest ? shiftMonth(latest, 1) : currentMonth;
    const last = monthOptions[monthOptions.length - 1];
    return next < currentMonth ? currentMonth : next > last ? last : next;
  }, [students, currentMonth, monthOptions]);

  // Due on the 5th of the fee month, or today when that has passed.
  const suggestedDueOn = useCallback((month) => (`${month}-05` >= today ? `${month}-05` : today), [today]);

  const firstHostel = hostels.length === 1 ? hostels[0].id : null;
  const [residenceId, setResidenceId] = useState(firstHostel);
  const [month, setMonth] = useState(firstHostel ? suggestedMonth(firstHostel) : currentMonth);
  const [dueOn, setDueOn] = useState(suggestedDueOn(firstHostel ? suggestedMonth(firstHostel) : currentMonth));
  const [preview, setPreview] = useState(null);
  const [previewError, setPreviewError] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);
  const [checked, setChecked] = useState({}); // candidateId -> true
  const [additional, setAdditional] = useState({}); // candidateId -> text
  const [errors, setErrors] = useState({});
  const [issuing, setIssuing] = useState(false);

  const latestDue = shiftDay(today, DUE_WITHIN_DAYS);

  useEffect(() => {
    setPreview(null);
    setPreviewError('');
    if (!residenceId) return undefined;
    const controller = new AbortController();
    setPreviewLoading(true);
    previewHostelFeeIssue({ residenceId, month }, { signal: controller.signal })
      .then((data) => {
        setPreview(data);
        // Everyone who can be invoiced starts ticked.
        setChecked(Object.fromEntries(data.students.filter(canInvoice).map((row) => [row.candidateId, true])));
        setAdditional({});
        setPreviewLoading(false);
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setPreviewError(apiError(error, 'Could not load the students of this hostel.').message);
        setPreviewLoading(false);
      });
    return () => controller.abort();
  }, [residenceId, month]);

  const close = useCallback(() => { if (!issuing) onClose(); }, [issuing, onClose]);

  useEffect(() => {
    const onKeyDown = (event) => { if (event.key === 'Escape') close(); };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [close]);

  const pickHostel = (value) => {
    const id = Number(value) || null;
    const nextMonth = id ? suggestedMonth(id) : currentMonth;
    setResidenceId(id);
    setMonth(nextMonth);
    setDueOn(suggestedDueOn(nextMonth));
    setErrors({});
  };

  const pickMonth = (value) => {
    setMonth(value);
    setDueOn(suggestedDueOn(value));
    setErrors({});
  };

  const rows = preview?.students || [];
  const eligible = rows.filter(canInvoice);
  const selected = eligible.filter((row) => checked[row.candidateId]);
  const invoicedCount = rows.filter((row) => row.invoice).length;
  const noFeeCount = rows.filter((row) => !row.invoice && row.rent <= 0).length;
  // Typed in major units, added up and sent in minor units.
  const extraOf = (row) => rupeesToPaise(additional[row.candidateId] ?? '') || 0;
  const badExtra = (row) => {
    const text = additional[row.candidateId];
    if (text === undefined || text === '') return false;
    const value = rupeesToPaise(text);
    return value === null || value > ADDITIONAL_MAX;
  };
  const charges = preview?.monthlyCharges || [];
  const amountOf = (row) => row.amount ?? row.rent;
  const total = selected.reduce((sum, row) => sum + amountOf(row) + (badExtra(row) ? 0 : extraOf(row)), 0);
  const allChecked = eligible.length > 0 && selected.length === eligible.length;

  const toggleAll = () => {
    setChecked(allChecked ? {} : Object.fromEntries(eligible.map((row) => [row.candidateId, true])));
    setErrors((current) => ({ ...current, form: '' }));
  };

  const toggle = (candidateId) => {
    setChecked((current) => ({ ...current, [candidateId]: !current[candidateId] }));
    setErrors((current) => ({ ...current, form: '' }));
  };

  // One request at a time (a ref, so two clicks in one tick send one) and one Idempotency-Key
  // while this form is open, renewed once the server has answered.
  const submitOnce = useSubmitOnce();
  function submit(event) {
    event.preventDefault();
    submitOnce((idempotencyKey) => send(idempotencyKey));
  }

  async function send(idempotencyKey) {
    const next = {};
    if (!residenceId) next.residenceId = 'Choose a hostel.';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dueOn)) next.dueOn = 'Choose the due date.';
    else if (dueOn < today) next.dueOn = 'Due date cannot be in the past.';
    else if (dueOn > latestDue) next.dueOn = `Due date cannot be more than ${DUE_WITHIN_DAYS} days away.`;
    if (preview && selected.length === 0) next.form = 'Tick at least one student to invoice.';
    else if (selected.some(badExtra)) next.form = `An additional amount must be from ${money(0)} to ${money(ADDITIONAL_MAX)}.`;
    setErrors(next);
    if (Object.keys(next).length || !preview) return;

    setIssuing(true);
    try {
      onIssued(await issueHostelFeeInvoices({
        residenceId, month, dueOn, students: selected.map((row) => ({ candidateId: row.candidateId, additional: extraOf(row) })),
      }, { idempotencyKey }));
    } catch (error) {
      const { message } = apiError(error, 'Could not issue the invoices.');
      setErrors({ ...apiFieldErrors(error), form: message });
      setIssuing(false);
      throw error;
    }
  }

  return (
    <div className="hf-panel-backdrop" onClick={close}>
      <form
        className="hf-panel form-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="hf-issue-title"
        onClick={(event) => event.stopPropagation()}
        onSubmit={submit}
        noValidate
      >
        <div className="hf-panel-head">
          <div>
            <h3 id="hf-issue-title"><Icon className="ti ti-receipt" /> Issue Invoices</h3>
            <p>Raises one pending invoice for each ticked student: the monthly fee of their house plus the hostel&apos;s set charges.</p>
          </div>
          <button type="button" className="hf-panel-close" aria-label="Close" onClick={close} disabled={issuing}>
            <Icon className="ti ti-close" />
          </button>
        </div>

        <div className="hf-panel-body">
          <div className="hf-issue-fields">
            <div className="field-cell hf-issue-hostel">
              <div className={`float-field float-always ${errors.residenceId ? 'has-error' : ''}`}>
                <Select className="float-control" aria-label="Hostel" value={residenceId ? String(residenceId) : ''} disabled={issuing} onChange={(event) => pickHostel(event.target.value)}>
                  <option value="">Select hostel</option>
                  {hostels.map((hostel) => <option key={hostel.id} value={String(hostel.id)}>{hostel.name}</option>)}
                </Select>
                <span className="float-label">Hostel <span className="hf-req">*</span></span>
              </div>
              <FieldError>{errors.residenceId}</FieldError>
            </div>
            <div className="field-cell">
              <div className={`float-field float-always ${errors.month ? 'has-error' : ''}`}>
                <Select className="float-control" aria-label="Fee month" value={month} disabled={issuing} onChange={(event) => pickMonth(event.target.value)}>
                  {monthOptions.map((option) => <option key={option} value={option}>{monthName(option)}</option>)}
                </Select>
                <span className="float-label">Fee month <span className="hf-req">*</span></span>
              </div>
              <FieldError>{errors.month}</FieldError>
            </div>
            <label className="field-cell">
              <div className={`float-field float-always ${errors.dueOn ? 'has-error' : ''}`}>
                <input
                  type="date"
                  className="float-control"
                  min={today}
                  max={latestDue}
                  value={dueOn}
                  disabled={issuing}
                  onChange={(event) => { setDueOn(event.target.value); setErrors((current) => ({ ...current, dueOn: '', form: '' })); }}
                />
                <span className="float-label">Due date <span className="hf-req">*</span></span>
              </div>
              <FieldError>{errors.dueOn}</FieldError>
            </label>
          </div>

          {!residenceId && (
            <div className={`hf-issue-note ${hostels.length === 0 ? 'hf-issue-warn' : ''}`}>
              {hostels.length === 0
                ? 'There are no active hostels. Add one under People → Residences.'
                : 'Choose a hostel to see its students and what each will be invoiced.'}
            </div>
          )}
          {residenceId && previewLoading && <div className="hf-issue-note" aria-busy="true">Loading the students mapped to this hostel…</div>}
          {residenceId && !previewLoading && previewError && <div className="hf-issue-note hf-issue-warn" role="alert">{previewError}</div>}

          {preview && rows.length === 0 && (
            <div className="hf-issue-note hf-issue-warn">No students are mapped to {preview.residenceName}.</div>
          )}

          {preview && rows.length > 0 && (
            <>
              <div className="hf-issue-meta">
                <span><strong>{rows.length}</strong> mapped</span>
                <span><strong>{invoicedCount}</strong> already invoiced for {monthName(month)}</span>
                {preview.cautionDeposit > 0 && <span>Caution deposit <strong>{money(preview.cautionDeposit, preview.currency)}</strong></span>}
                {charges.map((charge) => <span key={charge.label}>{charge.label} <strong>{money(charge.amount, charge.currency)}</strong></span>)}
              </div>
              {noFeeCount > 0 && (
                <div className="hf-issue-note hf-issue-warn">
                  {plural(noFeeCount, 'student')} {noFeeCount === 1 ? 'is in a house' : 'are in houses'} with no monthly fee, so cannot be invoiced.
                  Set the fee for the house under People → Residences.
                </div>
              )}
              <div className="hf-issue-table-wrap">
                <table className="hf-issue-table">
                  <thead>
                    <tr>
                      <th>Room</th>
                      <th>Student</th>
                      <th>Type</th>
                      <th className="hf-num">Rent</th>
                      {charges.length > 0 && <th className="hf-num">Charges</th>}
                      {charges.length > 0 && <th className="hf-num">Invoice</th>}
                      <th className="hf-num">Additional</th>
                      <th className="hf-check-col">
                        <input
                          type="checkbox"
                          aria-label="Select all students"
                          checked={allChecked}
                          disabled={issuing || eligible.length === 0}
                          onChange={toggleAll}
                        />
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => {
                      const open = canInvoice(row);
                      const isChecked = open && !!checked[row.candidateId];
                      return (
                        <tr key={row.candidateId} className={row.invoice ? 'is-invoiced' : !open ? 'is-blocked' : isChecked ? '' : 'is-off'}>
                          <td className="hf-room">{row.house || '—'}</td>
                          <td>
                            <span className="hf-name">{row.name}</span>
                            <div className="hf-sub">ID {row.candidateId}</div>
                          </td>
                          <td>{row.type || '—'}</td>
                          <td className="hf-num">
                            {row.rent > 0 ? money(row.rent, row.currency) : <span className="hf-no-fee">Not set</span>}
                          </td>
                          {charges.length > 0 && <td className="hf-num">{row.rent > 0 ? money(row.charges, row.currency) : <span className="hf-empty-cell">—</span>}</td>}
                          {charges.length > 0 && <td className="hf-num">{row.rent > 0 ? <strong>{money(amountOf(row))}</strong> : <span className="hf-empty-cell">—</span>}</td>}
                          <td className="hf-num">
                            {open ? (
                              <input
                                type="number"
                                min="0"
                                step="any"
                                max={paiseToRupeesInput(ADDITIONAL_MAX)}
                                className={`hf-extra ${isChecked && badExtra(row) ? 'has-error' : ''}`}
                                aria-label={`Additional amount for ${row.name}`}
                                placeholder="0"
                                value={additional[row.candidateId] ?? ''}
                                disabled={issuing || !isChecked}
                                onChange={(event) => {
                                  setAdditional((current) => ({ ...current, [row.candidateId]: event.target.value }));
                                  setErrors((current) => ({ ...current, form: '' }));
                                }}
                              />
                            ) : <span className="hf-empty-cell">—</span>}
                          </td>
                          <td className="hf-check-col">
                            {row.invoice ? (
                              <span className="hf-done" title={`Already invoiced for ${monthName(month)} · ${money(row.invoice.amount, row.invoice.currency)} · ${row.invoice.status}`}>
                                <Icon className="ti ti-checks" />
                                <span className="hf-visually-hidden">Already invoiced, {row.invoice.status}</span>
                              </span>
                            ) : (
                              <input
                                type="checkbox"
                                aria-label={`Invoice ${row.name}`}
                                checked={isChecked}
                                disabled={issuing || !open}
                                title={open ? '' : 'The house has no monthly fee'}
                                onChange={() => toggle(row.candidateId)}
                              />
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="hf-issue-legend">
                <span><Icon className="ti ti-checks" /> Already invoiced or paid for this month</span>
                <span>An additional amount is raised as a separate invoice for the same month; both show in the month&apos;s cell.</span>
              </div>
            </>
          )}

          {errors.form && <div className="hf-form-error" role="alert">{errors.form}</div>}
        </div>

        <div className="hf-panel-foot">
          <div className="hf-issue-total">
            <span>{plural(selected.length, 'student')} selected</span>
            <strong>{money(total)}</strong>
          </div>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={close} disabled={issuing}>Cancel</button>
          <button type="submit" className="legacy-btn legacy-btn-success" disabled={issuing || !preview || selected.length === 0}>
            <Icon className="ti ti-check" />{' '}
            {issuing ? 'Issuing…' : selected.length ? `Issue ${plural(selected.length, 'invoice')}` : 'Issue invoices'}
          </button>
        </div>
      </form>
    </div>
  );
}

// ── A custom invoice for one student of a hostel ─────────────────────────────

const CUSTOM_TYPES = [
  { value: 'OTHER', label: 'Extra service' },
  { value: 'DEPOSIT', label: 'Caution deposit' },
];

function CustomInvoicePanel({ hostels, today, onClose, onCreated }) {
  const currentMonth = today.slice(0, 7);
  const monthOptions = useMemo(() => {
    const options = [];
    for (let by = -ISSUE_MONTHS_BACK; by <= ISSUE_MONTHS_AHEAD; by += 1) options.push(shiftMonth(currentMonth, by));
    return options;
  }, [currentMonth]);
  const latestDue = shiftDay(today, DUE_WITHIN_DAYS);

  const [form, setForm] = useState({
    residenceId: hostels.length === 1 ? String(hostels[0].id) : '', candidateId: '', type: 'OTHER', month: currentMonth, dueOn: shiftDay(today, 7), amount: '', description: '',
  });
  const [students, setStudents] = useState(null); // the students staying in the chosen hostel
  const [cautionDeposit, setCautionDeposit] = useState(0);
  const [studentsError, setStudentsError] = useState('');
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  const setField = (field, value) => {
    setForm((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: '', form: '' }));
  };

  useEffect(() => {
    setStudents(null);
    setStudentsError('');
    if (!form.residenceId) return undefined;
    const controller = new AbortController();
    previewHostelFeeIssue({ residenceId: Number(form.residenceId), month: currentMonth }, { signal: controller.signal })
      .then((data) => { setStudents(data.students); setCautionDeposit(Number(data.cautionDeposit) || 0); })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setStudents([]);
        setStudentsError(apiError(error, 'Could not load the students of this hostel.').message);
      });
    return () => controller.abort();
  }, [form.residenceId, currentMonth]);

  const close = useCallback(() => { if (!saving) onClose(); }, [saving, onClose]);

  useEffect(() => {
    const onKeyDown = (event) => { if (event.key === 'Escape') close(); };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [close]);

  const pickType = (value) => {
    setForm((current) => ({
      ...current,
      type: value,
      // The caution deposit is the hostel's: offer it as the amount.
      amount: value === 'DEPOSIT' && !current.amount && cautionDeposit > 0 ? paiseToRupeesInput(cautionDeposit) : current.amount,
    }));
    setErrors({});
  };

  // One request at a time (a ref, so two clicks in one tick send one) and one Idempotency-Key
  // while this form is open, renewed once the server has answered.
  const submitOnce = useSubmitOnce();
  function submit(event) {
    event.preventDefault();
    submitOnce((idempotencyKey) => send(idempotencyKey));
  }

  async function send(idempotencyKey) {
    const amount = rupeesToPaise(form.amount); // typed in major units, sent in minor units
    const next = {};
    if (!form.residenceId) next.residenceId = 'Choose a hostel.';
    if (!form.candidateId) next.candidateId = 'Choose a student.';
    if (amount === null) next.amount = rupeesInputError(form.amount, 'The amount');
    else if (amount < 1 || amount > CUSTOM_INVOICE_MAX) next.amount = `Enter an amount up to ${money(CUSTOM_INVOICE_MAX)}.`;
    if (form.type === 'OTHER' && !form.description.trim()) next.description = 'Say what the invoice is for.';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(form.dueOn)) next.dueOn = 'Choose the due date.';
    else if (form.dueOn < today) next.dueOn = 'Due date cannot be in the past.';
    else if (form.dueOn > latestDue) next.dueOn = `Due date cannot be more than ${DUE_WITHIN_DAYS} days away.`;
    setErrors(next);
    if (Object.keys(next).length) return;

    setSaving(true);
    try {
      const invoice = await createCustomHostelInvoice({
        residenceId: Number(form.residenceId), candidateId: Number(form.candidateId), type: form.type, month: form.month, dueOn: form.dueOn, amount, description: form.description.trim(),
      }, { idempotencyKey });
      const student = (students || []).find((row) => String(row.candidateId) === form.candidateId);
      onCreated(invoice, student?.name || 'the student');
    } catch (error) {
      const { message } = apiError(error, 'Could not raise the invoice.');
      setErrors({ ...apiFieldErrors(error), form: message });
      setSaving(false);
      throw error;
    }
  }

  return (
    <div className="legacy-modal-backdrop active is-drawer" onClick={close}>
      <form className="legacy-modal-dialog form-modal" role="dialog" aria-modal="true" aria-labelledby="hf-custom-title" onClick={(event) => event.stopPropagation()} onSubmit={submit} noValidate>
        <div className="legacy-modal-header">
          <h3 id="hf-custom-title"><Icon className="ti ti-receipt" /> Custom Invoice</h3>
          <button type="button" className="legacy-modal-close" aria-label="Close" onClick={close} disabled={saving}><Icon className="ti ti-close" /></button>
        </div>
        <div className="legacy-modal-body">
          <p className="hf-custom-intro">One invoice for one student of a hostel, for an extra service the hostel provided. It shows in the fee month&apos;s cell next to the monthly invoice, and in the student&apos;s own account.</p>
          <div className="hf-form-grid">
            <div className="field-cell hf-span-2">
              <div className={`float-field float-always ${errors.residenceId ? 'has-error' : ''}`}>
                <Select className="float-control" aria-label="Hostel" value={form.residenceId} disabled={saving} onChange={(event) => { setField('residenceId', event.target.value); setField('candidateId', ''); }}>
                  <option value="">Select hostel</option>
                  {hostels.map((hostel) => <option key={hostel.id} value={String(hostel.id)}>{hostel.name}</option>)}
                </Select>
                <span className="float-label">Hostel <span className="hf-req">*</span></span>
              </div>
              <FieldError>{errors.residenceId}</FieldError>
            </div>
            <div className="field-cell hf-span-2">
              <div className={`float-field float-always ${errors.candidateId ? 'has-error' : ''}`}>
                <Select className="float-control" aria-label="Student" value={form.candidateId} disabled={saving || !form.residenceId || students === null} onChange={(event) => setField('candidateId', event.target.value)}>
                  <option value="">{!form.residenceId ? 'Choose a hostel first' : students === null ? 'Loading students…' : students.length ? 'Select student' : 'No student stays in this hostel'}</option>
                  {(students || []).map((row) => <option key={row.candidateId} value={String(row.candidateId)}>{row.name} · {row.house || 'no house'} · ID {row.candidateId}</option>)}
                </Select>
                <span className="float-label">Student <span className="hf-req">*</span></span>
              </div>
              <FieldError>{errors.candidateId || studentsError}</FieldError>
            </div>
            <div className="field-cell">
              <div className={`float-field float-always ${errors.type ? 'has-error' : ''}`}>
                <Select className="float-control" aria-label="Invoice for" value={form.type} disabled={saving} onChange={(event) => pickType(event.target.value)}>
                  {CUSTOM_TYPES.map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}
                </Select>
                <span className="float-label">Invoice for <span className="hf-req">*</span></span>
              </div>
              <FieldError>{errors.type}</FieldError>
            </div>
            <label className="field-cell">
              <div className={`float-field float-always ${errors.amount ? 'has-error' : ''}`}>
                <input type="number" min="0" step="any" max={paiseToRupeesInput(CUSTOM_INVOICE_MAX)} className="float-control" aria-label="Amount" placeholder=" " value={form.amount} disabled={saving} onChange={(event) => setField('amount', event.target.value)} />
                <span className="float-label">Amount ({currencySymbol()}) <span className="hf-req">*</span></span>
              </div>
              <FieldError>{errors.amount}</FieldError>
            </label>
            <label className="field-cell hf-span-2">
              <div className={`float-field float-always ${errors.description ? 'has-error' : ''}`}>
                <input type="text" className="float-control" aria-label="Description" placeholder={form.type === 'DEPOSIT' ? 'Optional' : 'e.g. Laundry, airport pickup'} maxLength={NOTE_MAX} value={form.description} disabled={saving} onChange={(event) => setField('description', event.target.value)} />
                <span className="float-label">Description {form.type === 'OTHER' && <span className="hf-req">*</span>}</span>
              </div>
              <FieldError>{errors.description}</FieldError>
            </label>
            <div className="field-cell">
              <div className={`float-field float-always ${errors.month ? 'has-error' : ''}`}>
                <Select className="float-control" aria-label="Fee month" value={form.month} disabled={saving} onChange={(event) => setField('month', event.target.value)}>
                  {monthOptions.map((option) => <option key={option} value={option}>{monthName(option)}</option>)}
                </Select>
                <span className="float-label">Fee month <span className="hf-req">*</span></span>
              </div>
              <FieldError>{errors.month}</FieldError>
            </div>
            <label className="field-cell">
              <div className={`float-field float-always ${errors.dueOn ? 'has-error' : ''}`}>
                <input type="date" className="float-control" aria-label="Due date" min={today} max={latestDue} value={form.dueOn} disabled={saving} onChange={(event) => setField('dueOn', event.target.value)} />
                <span className="float-label">Due date <span className="hf-req">*</span></span>
              </div>
              <FieldError>{errors.dueOn}</FieldError>
            </label>
          </div>
          {errors.form && <div className="hf-form-error" role="alert">{errors.form}</div>}
        </div>
        <div className="legacy-modal-footer" style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', padding: 16 }}>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={close} disabled={saving}>Cancel</button>
          <button type="submit" className="legacy-btn legacy-btn-success" disabled={saving}>
            <Icon className="ti ti-check" /> {saving ? 'Raising…' : 'Raise invoice'}
          </button>
        </div>
      </form>
    </div>
  );
}

// ── Page ─────────────────────────────────────────────────────────────────────

// A class teacher (hostelFee.own.view without hostelFee.view) gets the month of
// their own class, read-only; everyone else the collection sheet.
export default function HostelFeePage() {
  const { can } = usePermission();
  return can(PERMS.HOSTEL_FEE_VIEW) ? <HostelFeeLedger /> : <ClassHostelFees />;
}

function HostelFeeLedger() {
  const { can } = usePermission();
  const canRecord = can(PERMS.HOSTEL_FEE_PAYMENTS_RECORD);
  const canIssue = can(PERMS.HOSTEL_FEE_INVOICES_ISSUE);

  const [ledger, setLedger] = useState({ today: '', modes: [], months: [], residences: [], hostels: [], students: [] });
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [search, setSearch] = useState('');
  const [residenceFilter, setResidenceFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [sort, setSort] = useState({ key: 'name', dir: 1 });

  const [detailRef, setDetailRef] = useState(null); // { candidateId, key }
  const [payingId, setPayingId] = useState(null);
  const [isPaying, setIsPaying] = useState(false);
  const [issueOpen, setIssueOpen] = useState(false);
  const [customOpen, setCustomOpen] = useState(false);
  const [payingAll, setPayingAll] = useState(false);

  const [toasts, setToasts] = useState([]);
  const toastIdRef = useRef(0);
  const loadIdRef = useRef(0);

  const showToast = useCallback((type, title, message, duration = 5000) => {
    toastIdRef.current += 1;
    const id = toastIdRef.current;
    setToasts((current) => [...current, { id, type, title, message }]);
    window.setTimeout(() => setToasts((current) => current.filter((toast) => toast.id !== id)), duration);
  }, []);

  const loadLedger = useCallback(async () => {
    loadIdRef.current += 1;
    const loadId = loadIdRef.current;
    setIsLoading(true);
    setLoadError('');
    try {
      const data = await getHostelFeeLedger();
      if (loadId !== loadIdRef.current) return;
      setLedger(data);
    } catch (error) {
      if (loadId !== loadIdRef.current) return;
      setLoadError(apiError(error, 'Could not load hostel fees.').message);
    } finally {
      if (loadId === loadIdRef.current) setIsLoading(false);
    }
  }, []);

  useEffect(() => { loadLedger(); }, [loadLedger]);

  const { today } = ledger;
  const cellKeys = useMemo(() => ['deposit', ...ledger.months], [ledger.months]);
  const students = useMemo(() => ledger.students.map((student) => deriveStudent(student, cellKeys)), [ledger.students, cellKeys]);

  const residenceOptions = useMemo(
    () => [{ value: '', label: 'All hostels' }, ...ledger.residences.map((residence) => ({ value: String(residence.id), label: residence.name }))],
    [ledger.residences],
  );

  // Hostel and search scope the summary cards; the status filter only narrows
  // the table (the cards themselves are the status filter).
  const scoped = useMemo(() => {
    const query = search.trim().toLowerCase();
    return students.filter((student) => {
      if (residenceFilter && String(student.residenceId) !== residenceFilter) return false;
      return !query || student.searchText.includes(query);
    });
  }, [students, residenceFilter, search]);

  const summary = useMemo(() => {
    const next = {
      studentCount: scoped.length, invoiceCount: 0, invoiced: 0, paid: 0, pending: 0, overdue: 0,
      pendingCount: 0, overdueCount: 0, overdueStudents: 0, paidStudents: 0,
    };
    scoped.forEach((student) => {
      next.invoiced += student.invoiced;
      next.pending += student.pending;
      next.overdue += student.overdue;
      next.invoiceCount += student.invoiceCount;
      next.pendingCount += student.pendingCount;
      next.overdueCount += student.overdueCount;
      if (student.overdue > 0) next.overdueStudents += 1;
      if (student.balance === 0) next.paidStudents += 1;
    });
    next.paid = next.invoiced - next.pending - next.overdue;
    return next;
  }, [scoped]);

  const { groups, totals, visibleCount } = useMemo(() => {
    const visible = scoped.filter((student) => matchesStatus(student, statusFilter));
    visible.sort((a, b) => {
      let av = a[sort.key];
      let bv = b[sort.key];
      if (sort.key === 'name') { av = (av || '').toLowerCase(); bv = (bv || '').toLowerCase(); }
      if (av == null && bv != null) return 1;
      if (bv == null && av != null) return -1;
      if (av < bv) return -sort.dir;
      if (av > bv) return sort.dir;
      return a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1;
    });

    const nextTotals = { cells: {}, balance: 0 };
    cellKeys.forEach((key) => { nextTotals.cells[key] = { invoiced: 0, paid: 0 }; });

    const byResidence = new Map();
    visible.forEach((student) => {
      if (!byResidence.has(student.residenceId)) {
        byResidence.set(student.residenceId, { id: student.residenceId, name: student.residenceName, students: [], overdue: 0 });
      }
      const group = byResidence.get(student.residenceId);
      group.students.push(student);
      group.overdue += student.overdue;

      nextTotals.balance += student.balance;
      cellKeys.forEach((key) => {
        const cell = student.cells[key];
        if (!cell) return;
        nextTotals.cells[key].invoiced += cell.amount;
        nextTotals.cells[key].paid += cell.paid;
      });
    });

    return {
      // Keep the API's residence order.
      groups: ledger.residences.map((residence) => byResidence.get(residence.id)).filter(Boolean),
      totals: nextTotals,
      visibleCount: visible.length,
    };
  }, [scoped, statusFilter, sort, cellKeys, ledger.residences]);

  const detail = useMemo(() => {
    if (!detailRef) return null;
    const student = students.find((row) => row.candidateId === detailRef.candidateId);
    const cell = student?.cells[detailRef.key];
    if (!cell) return null;
    return { student, cell, key: detailRef.key, title: detailRef.key === 'deposit' ? 'Deposit' : monthName(detailRef.key) };
  }, [detailRef, students]);

  const openCell = (student, key) => {
    const cell = student.cells[key];
    if (!cell) return;
    setDetailRef({ candidateId: student.candidateId, key });
    // A single unpaid invoice is almost always why the cell was clicked: open
    // its payment form straight away. With several (the monthly invoice and
    // custom ones), offer to mark the whole cell paid.
    const unpaid = cell.entries.filter((entry) => entry.status !== 'paid');
    setPayingId(canRecord && unpaid.length === 1 ? unpaid[0].id : null);
    setPayingAll(canRecord && unpaid.length > 1);
  };

  const closeDetail = useCallback(() => {
    if (isPaying) return;
    setDetailRef(null);
    setPayingId(null);
    setPayingAll(false);
  }, [isPaying]);

  useEffect(() => {
    if (!detailRef) return undefined;
    const onKeyDown = (event) => { if (event.key === 'Escape') closeDetail(); };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [detailRef, closeDetail]);

  function onPaid(entry, updated, paidNow) {
    const merged = { ...entry, ...updated };
    const swap = (entries) => (entries || []).map((row) => (row.id === merged.id ? merged : row));
    setLedger((current) => ({
      ...current,
      students: current.students.map((student) => (student.candidateId !== detail.student.candidateId ? student : {
        ...student,
        deposit: swap(student.deposit),
        months: Object.fromEntries(Object.entries(student.months || {}).map(([month, entries]) => [month, swap(entries)])),
      })),
    }));

    const where = `${detail.title} · ${detail.student.name}`;
    if (merged.status !== 'paid') {
      // Part payment: keep the dialog open showing paid-so-far and balance.
      setPayingId(null);
      showToast('success', 'Part payment recorded', `${money(paidNow)} · ${where} · ${money(balanceOf(merged), merged.currency)} still due`);
      return;
    }

    showToast('success', 'Payment recorded', `${money(paidNow)} · ${where}`);
    const stillUnpaid = detail.cell.entries.filter((row) => row.id !== merged.id && row.status !== 'paid');
    if (stillUnpaid.length === 0) {
      setDetailRef(null);
      setPayingId(null);
    } else {
      setPayingId(stillUnpaid.length === 1 ? stillUnpaid[0].id : null);
    }
  }

  // Every unpaid invoice of the open cell was marked paid together.
  function onCellPaid(result) {
    const updated = new Map((result.invoices || []).map((invoice) => [invoice.id, invoice]));
    const swap = (entries) => (entries || []).map((row) => (updated.has(row.id) ? { ...row, ...updated.get(row.id) } : row));
    setLedger((current) => ({
      ...current,
      students: current.students.map((student) => (student.candidateId !== detail.student.candidateId ? student : {
        ...student,
        deposit: swap(student.deposit),
        months: Object.fromEntries(Object.entries(student.months || {}).map(([month, entries]) => [month, swap(entries)])),
      })),
    }));
    showToast('success', 'Marked as paid', `${money(result.amount, result.currency)} · ${detail.title} · ${detail.student.name} · ${plural(result.paid, 'invoice')}`);
    setDetailRef(null);
    setPayingId(null);
    setPayingAll(false);
  }

  function onCustomCreated(invoice, studentName) {
    setCustomOpen(false);
    showToast('success', 'Invoice raised', `${money(invoice.amount, invoice.currency)} · ${invoice.type === 'DEPOSIT' ? 'Caution deposit' : (invoice.note || 'Custom invoice')} · ${studentName} · due ${formatDate(invoice.dueOn)}`, 7000);
    loadLedger();
  }

  function onIssued(result) {
    setIssueOpen(false);
    showToast(
      'success',
      `${plural(result.created, 'invoice')} issued`,
      `${result.residenceName} · ${monthName(result.month)} · ${money(result.total, result.currency)} in all, due ${formatDate(result.dueOn)}`
        + `${result.additional ? ` · ${plural(result.additional, 'additional charge')}` : ''}`
        + `${result.skipped ? ` · ${result.skipped} already invoiced` : ''}`,
      7000,
    );
    loadLedger();
  }

  const changeSort = (key) => {
    // Largest balance first is the useful default for money.
    setSort((current) => (current.key === key ? { key, dir: -current.dir } : { key, dir: key === 'balance' ? -1 : 1 }));
  };

  const sortHeader = (key, label, className = '') => (
    <th
      className={`sortable ${className} ${sort.key === key ? 'active' : ''}`}
      onClick={() => changeSort(key)}
      aria-sort={sort.key === key ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}
    >
      {label}
      <Icon className={`ti sort-icon ${sort.key !== key ? 'ti-exchange-vertical' : sort.dir === 1 ? 'ti-arrow-up' : 'ti-arrow-down'}`} />
    </th>
  );

  const clearFilters = () => {
    setSearch('');
    setResidenceFilter('');
    setStatusFilter('all');
  };

  const filtered = !!search.trim() || !!residenceFilter || statusFilter !== 'all';
  const hasData = !isLoading && !loadError && students.length > 0;
  const columnCount = 5 + cellKeys.length;

  const cards = [
    { status: 'all', icon: 'ti-receipt', tone: 'indigo', label: 'Invoiced', value: summary.invoiced, sub: `${plural(summary.studentCount, 'student')} · ${plural(summary.invoiceCount, 'invoice')}` },
    { status: 'paid', icon: 'ti-check', tone: 'green', label: 'Collected', value: summary.paid, sub: `${percent(summary.paid, summary.invoiced)}% of invoiced · ${summary.paidStudents} fully paid` },
    { status: 'pending', icon: 'ti-time', tone: 'orange', label: 'Pending', value: summary.pending, sub: `${plural(summary.pendingCount, 'invoice')} not yet due` },
    { status: 'overdue', icon: 'ti-alert', tone: 'red', label: 'Overdue', value: summary.overdue, sub: `${plural(summary.overdueCount, 'invoice')} · ${plural(summary.overdueStudents, 'student')}` },
  ];

  return (
    <section className="hostel-fee-page data-table-page">
      <ToastRegion toasts={toasts} onDismiss={(id) => setToasts((current) => current.filter((toast) => toast.id !== id))} />

      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="ti ti-home" /></span>
          <div>
            <h2>Hostel Fees</h2>
            <p>Fee collection per student: the deposit and each month&apos;s invoice (rent plus any custom invoices), what is paid, pending and overdue.</p>
          </div>
        </div>
        <HeaderActions
          actions={[
            canIssue && { key: 'custom', icon: 'ti-plus', label: 'Post Custom Invoice', note: 'A one-off charge for one student', disabled: isLoading || !!loadError, onSelect: () => setCustomOpen(true) },
            canIssue && { key: 'monthly', icon: 'ti-receipt', label: 'Generate Monthly Invoices', note: 'Rent invoices for a fee month', disabled: isLoading || !!loadError, onSelect: () => setIssueOpen(true) },
          ]}
        />
      </div>

      {isLoading && (
        <div className="students-table-container hf-loading" aria-busy="true">
          {Array.from({ length: 8 }, (_, index) => (
            <div className="hf-skeleton-row" key={index}>
              <div className="table-skeleton long" />
              <div className="table-skeleton short" />
              <div className="table-skeleton medium" />
              <div className="table-skeleton medium" />
            </div>
          ))}
        </div>
      )}

      {!isLoading && loadError && (
        <div className="empty-state" role="alert">
          <Icon className="ti ti-alert" />
          <h3>Could not load hostel fees</h3>
          <p>{loadError}</p>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={loadLedger}><Icon className="ti ti-reload" /> Retry</button>
        </div>
      )}

      {!isLoading && !loadError && students.length === 0 && (
        <div className="empty-state">
          <Icon className="ti ti-home" />
          <h3>No Hostel Fees Yet</h3>
          <p>{canIssue ? 'No hostel fee invoices have been raised. Issue the first month’s invoices for a hostel to begin.' : 'No hostel fee invoices have been raised.'}</p>
          {canIssue && (
            <button type="button" className="legacy-btn legacy-btn-success" onClick={() => setIssueOpen(true)}><Icon className="ti ti-receipt" /> Issue Invoices</button>
          )}
        </div>
      )}

      {hasData && (
        <>
          <div className="hf-summary">
            {cards.map((card) => (
              <button
                type="button"
                key={card.status}
                className={`stat-card hf-card hf-st-${card.status} ${statusFilter === card.status ? 'selected' : ''}`}
                aria-pressed={statusFilter === card.status}
                onClick={() => setStatusFilter(card.status)}
              >
                <span className={`stat-icon ${card.tone}`}><Icon className={`ti ${card.icon}`} /></span>
                <span className="stat-info">
                  <span className="hf-card-value">{money(card.value, card.currency)}</span>
                  <span className="hf-card-label">{card.label}</span>
                  <span className="hf-card-sub">{card.sub}</span>
                </span>
              </button>
            ))}
          </div>

          <div className="filter-bar">
            <div className="search-wrapper">
              <Icon className={`ti ${search ? 'ti-close' : 'ti-search'}`} onClick={() => setSearch('')} aria-hidden="true" />
              <input
                type="text"
                className="search-input"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search name or student ID"
              />
            </div>
            <FilterDropdown label="All hostels" ariaLabel="Filter by hostel" value={residenceFilter} options={residenceOptions} onChange={setResidenceFilter} />
            <FilterDropdown
              label="All statuses"
              ariaLabel="Filter by status"
              value={statusFilter === 'all' ? '' : statusFilter}
              options={STATUS_OPTIONS.map((option) => (option.value === 'all' ? { ...option, value: '' } : option))}
              onChange={(value) => setStatusFilter(value || 'all')}
            />
            {filtered && (
              <button type="button" className="payments-clear-btn" onClick={clearFilters}><Icon className="ti ti-close" /> Clear</button>
            )}
            <div className="hf-legend" aria-hidden="true">
              <span className="hf-st-paid"><i /> Paid</span>
              <span className="hf-st-pending"><i /> Pending</span>
              <span className="hf-st-overdue"><i /> Overdue</span>
            </div>
          </div>

          <div className="students-table-container hf-table-wrap">
            <table className="students-table hf-table">
              <thead>
                <tr>
                  {sortHeader('name', 'Student', 'hf-col-name')}
                  {sortHeader('candidateId', 'ID')}
                  <th>Room</th>
                  {sortHeader('doj', 'DOJ')}
                  {cellKeys.map((key) => (
                    <th key={key} className="hf-num">
                      {key === 'deposit' ? 'Deposit' : MONTHS[Number(key.split('-')[1]) - 1]}
                      <span className="hf-yr">{key === 'deposit' ? 'Refundable' : key.split('-')[0]}</span>
                    </th>
                  ))}
                  {sortHeader('balance', 'Balance', 'hf-num')}
                </tr>
              </thead>

              {groups.length === 0 && (
                <tbody>
                  <tr>
                    <td colSpan={columnCount} className="hf-no-match">
                      <Icon className="ti ti-filter" />
                      <h3>No students match these filters</h3>
                      <button type="button" className="legacy-btn legacy-btn-default" onClick={clearFilters}>Clear filters</button>
                    </td>
                  </tr>
                </tbody>
              )}

              {groups.map((group) => (
                <tbody key={group.id}>
                  <tr className="hf-group">
                    <td colSpan={columnCount}>
                      <span className="hf-group-label">
                        <Icon className="ti ti-home" /> {group.name}
                        <span className="hf-group-meta">
                          {plural(group.students.length, 'student')}
                          {group.overdue > 0 ? ` · ${money(group.overdue, group.currency)} overdue` : ''}
                        </span>
                      </span>
                    </td>
                  </tr>
                  {group.students.map((student) => (
                    <tr key={student.candidateId}>
                      <td className="hf-col-name"><span className="hf-name">{student.name}</span></td>
                      <td>{student.candidateId}</td>
                      <td>{student.roomType || student.house || '—'}</td>
                      <td>{student.doj ? formatDate(student.doj) : '—'}</td>
                      {cellKeys.map((key) => {
                        const cell = student.cells[key];
                        if (!cell) return <td key={key} className="hf-cell"><span className="hf-empty-cell">—</span></td>;
                        const partPaid = cell.status !== 'paid' && cell.paid > 0;
                        return (
                          <td key={key} className="hf-cell">
                            <button
                              type="button"
                              className={`hf-amt hf-st-${cell.status}`}
                              onClick={() => openCell(student, key)}
                              title={`${cell.status.toUpperCase()}${partPaid ? ` · ${money(cell.paid, cell.currency)} paid of ${money(cell.amount, cell.currency)}` : ''} · click for details`}
                            >
                              <Icon className={`ti ${STATUS_ICON[cell.status]}`} />
                              {cell.entries.length > 1 && <span className="hf-count">{cell.entries.length}</span>}
                              {/* Part paid: strike the invoiced amount, show what is still due. */}
                              {partPaid ? <span><s className="hf-struck">{money(cell.amount, cell.currency)}</s> {money(cell.amount - cell.paid)}</span> : <span>{money(cell.amount, cell.currency)}</span>}
                            </button>
                          </td>
                        );
                      })}
                      <td className="hf-num">
                        <span
                          className={`hf-balance ${student.balance === 0 ? 'zero' : student.overdue === 0 ? 'not-due' : ''}`}
                          title={student.overdue > 0 ? `${money(student.overdue, student.currency)} overdue` : 'Nothing overdue'}
                        >
                          {student.balance === 0 ? 'Nil' : money(student.balance, student.currency)}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              ))}

              {groups.length > 0 && (
                <tfoot>
                  <tr>
                    <td className="hf-col-name">Collected / invoiced</td>
                    <td colSpan={3} className="hf-sub">{plural(visibleCount, 'student')} shown</td>
                    {cellKeys.map((key) => {
                      const total = totals.cells[key];
                      return (
                        <td key={key} className="hf-num">
                          {total.invoiced > 0 ? (
                            <div title={`${money(total.paid, total.currency)} collected of ${money(total.invoiced, total.currency)}`}>
                              {money(total.paid, total.currency)}
                              <div className="hf-sub">of {money(total.invoiced, total.currency)}</div>
                              <div className="hf-progress"><div style={{ width: `${percent(total.paid, total.invoiced)}%` }} /></div>
                            </div>
                          ) : <span className="hf-empty-cell">—</span>}
                        </td>
                      );
                    })}
                    <td className="hf-num"><span className={`hf-balance ${totals.balance === 0 ? 'zero' : ''}`}>{money(totals.balance, totals.currency)}</span></td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </>
      )}

      {detail && (
        <div className="legacy-modal-backdrop active is-drawer" onClick={closeDetail}>
          <div className="legacy-modal-dialog hf-detail-dialog" role="dialog" aria-modal="true" aria-labelledby="hf-detail-title" onClick={(event) => event.stopPropagation()}>
            <div className="legacy-modal-header">
              <h3 id="hf-detail-title"><Icon className="ti ti-receipt" /> {detail.title}</h3>
              <button type="button" className="legacy-modal-close" aria-label="Close" onClick={closeDetail} disabled={isPaying}>
                <Icon className="ti ti-close" />
              </button>
            </div>
            <div className="legacy-modal-body">
              <div className="hf-detail-head">
                <div>
                  <div className="hf-name">{detail.student.name}</div>
                  <div className="hf-sub">
                    ID {detail.student.candidateId} · {detail.student.residenceName}{detail.student.roomType || detail.student.house ? ` · ${detail.student.roomType || detail.student.house}` : ''}
                  </div>
                </div>
                <StatusBadge status={detail.cell.status} />
              </div>
              {detail.cell.entries.length > 1 && (
                <div className="hf-cell-total">
                  <span>{detail.key === 'deposit' ? 'Deposit invoices' : `${detail.title} consolidated`} · {plural(detail.cell.entries.length, 'invoice')}</span>
                  <strong>{money(detail.cell.amount, detail.cell.currency)}</strong>
                  {detail.cell.paid > 0 && detail.cell.paid < detail.cell.amount && <span className="hf-sub">{money(detail.cell.paid, detail.cell.currency)} paid · {money(detail.cell.amount - detail.cell.paid)} due</span>}
                </div>
              )}
              {canRecord && detail.cell.entries.filter((entry) => entry.status !== 'paid').length > 1 && (
                payingAll ? (
                  <CellPaymentForm
                    entries={detail.cell.entries.filter((entry) => entry.status !== 'paid')}
                    today={today}
                    onCancel={() => setPayingAll(false)}
                    onPaid={onCellPaid}
                    onBusy={setIsPaying}
                  />
                ) : (
                  <div className="hf-pay-actions hf-cell-pay-open">
                    <button type="button" className="legacy-btn legacy-btn-success" onClick={() => { setPayingAll(true); setPayingId(null); }}>
                      <Icon className="ti ti-checks" /> Mark all as paid
                    </button>
                  </div>
                )
              )}
              {detail.cell.entries.map((entry) => (
                <InvoiceCard
                  key={entry.id}
                  entry={entry}
                  today={today}
                  canRecord={canRecord}
                  paying={payingId === entry.id}
                  onStartPayment={(id) => { setPayingId(id); setPayingAll(false); }}
                  onCancelPayment={() => setPayingId(null)}
                  onPaid={onPaid}
                  onBusy={setIsPaying}
                />
              ))}
            </div>
          </div>
        </div>
      )}

      {customOpen && (
        <CustomInvoicePanel hostels={ledger.hostels} today={today} onClose={() => setCustomOpen(false)} onCreated={onCustomCreated} />
      )}

      {issueOpen && (
        <IssueInvoicesPanel hostels={ledger.hostels} students={ledger.students} today={today} onClose={() => setIssueOpen(false)} onIssued={onIssued} />
      )}
    </section>
  );
}
