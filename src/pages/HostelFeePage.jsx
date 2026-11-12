import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiError, apiFieldErrors } from '../lib/api';
import {
  DUE_WITHIN_DAYS,
  ISSUE_MONTHS_AHEAD,
  ISSUE_MONTHS_BACK,
  NOTE_MAX,
  PAYMENT_MODES,
  RECEIPT_MAX,
  getHostelFeeLedger,
  issueHostelFeeInvoices,
  previewHostelFeeIssue,
  recordHostelFeePayment,
} from '../lib/hostelFeeApi';
import { PERMS } from '../lib/permissions';
import { usePermission } from '../lib/userStore';
import FilterDropdown from '../components/FilterDropdown';
import Icon from '../components/Icon';
import Select from '../components/Select';
import ToastRegion from '../components/ToastRegion';
import './HostelFeePage.css';

// The hostel fee collection sheet: one row per student, a Deposit column and
// one column per fee month. The behaviour follows the legacy hostel-fee.html;
// issuing a hostel's monthly invoices is new here.

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const STATUS_RANK = { paid: 0, pending: 1, overdue: 2 };
const STATUS_ICON = { paid: 'ti-check', pending: 'ti-time', overdue: 'ti-alert' };
const STATUS_OPTIONS = [
  { value: 'all', label: 'All statuses' },
  { value: 'overdue', label: 'Overdue' },
  { value: 'pending', label: 'Pending' },
  { value: 'paid', label: 'Fully paid' },
];

function money(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '—';
  return `₹${Number(value).toLocaleString('en-IN')}`;
}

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
  return new Date(seconds * 1000).toLocaleString('en-IN', {
    day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit',
  });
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
  if (entry.type === 'DEPOSIT') return 'Security deposit (refundable)';
  return `${entry.type === 'RENT' ? 'Rent' : 'Other'} · ${monthName(entry.month)}`;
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
  const balance = balanceOf(entry);
  const [form, setForm] = useState({ amount: String(balance), paidOn: today, mode: '', receiptNo: '', note: '' });
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  const setField = (field, value) => {
    setForm((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: '', form: '' }));
  };

  const amount = Number(form.amount);
  const isPart = form.amount !== '' && Number.isInteger(amount) && amount > 0 && amount < balance;

  async function submit(event) {
    event.preventDefault();
    const next = {};
    if (form.amount === '' || !Number.isInteger(amount) || amount <= 0) {
      next.amount = 'Enter a whole amount of at least ₹1.';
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
      });
      onPaid(updated, amount);
    } catch (error) {
      const { message } = apiError(error, 'Could not record the payment.');
      setErrors({ ...apiFieldErrors(error), form: message });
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
              min="1"
              step="1"
              max={balance}
              className="float-control"
              placeholder=" "
              value={form.amount}
              disabled={saving || entry.amountPaid > 0}
              onChange={(event) => setField('amount', event.target.value)}
            />
            <span className="float-label">Amount (₹) <span className="hf-req">*</span></span>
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
              {PAYMENT_MODES.map((mode) => <option key={mode} value={mode}>{mode}</option>)}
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

function InvoiceCard({ entry, today, canRecord, paying, onStartPayment, onCancelPayment, onPaid, onBusy }) {
  const settled = entry.status === 'paid' || entry.amountPaid > 0;
  const partPaid = entry.status !== 'paid' && entry.amountPaid > 0;

  return (
    <div className={`hf-invoice hf-st-${entry.status}`}>
      <div className="hf-invoice-top">
        <div>
          <div className="hf-invoice-type">{typeLabel(entry)}</div>
          <div className="hf-invoice-amt">{money(entry.amount)}</div>
        </div>
        <StatusBadge status={entry.status} />
      </div>
      <dl className="hf-kv">
        {partPaid && (
          <>
            <div><dt>Paid so far</dt><dd className="hf-good">{money(entry.amountPaid)}</dd></div>
            <div><dt>Balance</dt><dd className="hf-bad">{money(balanceOf(entry))}</dd></div>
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
            <div><dt>Mode</dt><dd>{entry.mode || '—'}</dd></div>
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

const ADDITIONAL_MAX = 100000;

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
  const extraOf = (row) => Number(additional[row.candidateId] || 0);
  const badExtra = (row) => {
    const text = additional[row.candidateId];
    if (text === undefined || text === '') return false;
    const value = Number(text);
    return !Number.isInteger(value) || value < 0 || value > ADDITIONAL_MAX;
  };
  const total = selected.reduce((sum, row) => sum + row.rent + (badExtra(row) ? 0 : extraOf(row)), 0);
  const allChecked = eligible.length > 0 && selected.length === eligible.length;

  const toggleAll = () => {
    setChecked(allChecked ? {} : Object.fromEntries(eligible.map((row) => [row.candidateId, true])));
    setErrors((current) => ({ ...current, form: '' }));
  };

  const toggle = (candidateId) => {
    setChecked((current) => ({ ...current, [candidateId]: !current[candidateId] }));
    setErrors((current) => ({ ...current, form: '' }));
  };

  async function submit(event) {
    event.preventDefault();
    const next = {};
    if (!residenceId) next.residenceId = 'Choose a hostel.';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dueOn)) next.dueOn = 'Choose the due date.';
    else if (dueOn < today) next.dueOn = 'Due date cannot be in the past.';
    else if (dueOn > latestDue) next.dueOn = `Due date cannot be more than ${DUE_WITHIN_DAYS} days away.`;
    if (preview && selected.length === 0) next.form = 'Tick at least one student to invoice.';
    else if (selected.some(badExtra)) next.form = `An additional amount must be a whole number from 0 to ${ADDITIONAL_MAX.toLocaleString('en-IN')}.`;
    setErrors(next);
    if (Object.keys(next).length || !preview) return;

    setIssuing(true);
    try {
      onIssued(await issueHostelFeeInvoices({
        residenceId, month, dueOn, students: selected.map((row) => ({ candidateId: row.candidateId, additional: extraOf(row) })),
      }));
    } catch (error) {
      const { message } = apiError(error, 'Could not issue the invoices.');
      setErrors({ ...apiFieldErrors(error), form: message });
      setIssuing(false);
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
            <p>Raises a pending rent invoice for each ticked student, for the monthly fee of their house.</p>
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
                {preview.cautionDeposit > 0 && <span>Caution deposit <strong>{money(preview.cautionDeposit)}</strong></span>}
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
                            {row.rent > 0 ? money(row.rent) : <span className="hf-no-fee">Not set</span>}
                          </td>
                          <td className="hf-num">
                            {open ? (
                              <input
                                type="number"
                                min="0"
                                step="1"
                                max={ADDITIONAL_MAX}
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
                              <span className="hf-done" title={`Already invoiced for ${monthName(month)} · ${money(row.invoice.amount)} · ${row.invoice.status}`}>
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
                <span>An additional amount is raised as a separate invoice for the same month.</span>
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

// ── Page ─────────────────────────────────────────────────────────────────────

export default function HostelFeePage() {
  const { can } = usePermission();
  const canRecord = can(PERMS.HOSTEL_FEE_PAYMENTS_RECORD);
  const canIssue = can(PERMS.HOSTEL_FEE_INVOICES_ISSUE);

  const [ledger, setLedger] = useState({ today: '', months: [], residences: [], hostels: [], students: [] });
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
    // its payment form straight away.
    const unpaid = cell.entries.filter((entry) => entry.status !== 'paid');
    setPayingId(canRecord && unpaid.length === 1 ? unpaid[0].id : null);
  };

  const closeDetail = useCallback(() => {
    if (isPaying) return;
    setDetailRef(null);
    setPayingId(null);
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
      showToast('success', 'Part payment recorded', `${money(paidNow)} · ${where} · ${money(balanceOf(merged))} still due`);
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

  function onIssued(result) {
    setIssueOpen(false);
    showToast(
      'success',
      `${plural(result.created, 'invoice')} issued`,
      `${result.residenceName} · ${monthName(result.month)} · ${money(result.total)} in all, due ${formatDate(result.dueOn)}`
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
    { status: 'all', label: 'Invoiced', value: summary.invoiced, sub: `${plural(summary.studentCount, 'student')} · ${plural(summary.invoiceCount, 'invoice')}` },
    { status: 'paid', label: 'Collected', value: summary.paid, sub: `${percent(summary.paid, summary.invoiced)}% of invoiced · ${summary.paidStudents} fully paid` },
    { status: 'pending', label: 'Pending', value: summary.pending, sub: `${plural(summary.pendingCount, 'invoice')} not yet due` },
    { status: 'overdue', label: 'Overdue', value: summary.overdue, sub: `${plural(summary.overdueCount, 'invoice')} · ${plural(summary.overdueStudents, 'student')}` },
  ];

  return (
    <section className="hostel-fee-page data-table-page">
      <ToastRegion toasts={toasts} onDismiss={(id) => setToasts((current) => current.filter((toast) => toast.id !== id))} />

      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="ti ti-home" /></span>
          <div>
            <h2>Hostel Fee</h2>
            <p>Fee collection per student: the deposit and each month&apos;s rent, what is paid, pending and overdue.</p>
          </div>
        </div>
        <div className="hf-header-actions">
          <button type="button" className="page-back-button" onClick={loadLedger} disabled={isLoading}>
            <Icon className="ti ti-reload" /> Refresh
          </button>
          {canIssue && (
            <button type="button" className="page-action-button" onClick={() => setIssueOpen(true)} disabled={isLoading || !!loadError}>
              <Icon className="ti ti-receipt" /> Issue Invoices
            </button>
          )}
        </div>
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
                className={`hf-card hf-st-${card.status} ${statusFilter === card.status ? 'selected' : ''}`}
                aria-pressed={statusFilter === card.status}
                onClick={() => setStatusFilter(card.status)}
              >
                <span className="hf-card-label">{card.label}</span>
                <span className="hf-card-value">{money(card.value)}</span>
                <span className="hf-card-sub">{card.sub}</span>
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
                  <th>Type</th>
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
                          {group.overdue > 0 ? ` · ${money(group.overdue)} overdue` : ''}
                        </span>
                      </span>
                    </td>
                  </tr>
                  {group.students.map((student) => (
                    <tr key={student.candidateId}>
                      <td className="hf-col-name"><span className="hf-name">{student.name}</span></td>
                      <td>{student.candidateId}</td>
                      <td>{student.roomType || '—'}</td>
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
                              title={`${cell.status.toUpperCase()}${partPaid ? ` · ${money(cell.paid)} paid of ${money(cell.amount)}` : ''} · click for details`}
                            >
                              <Icon className={`ti ${STATUS_ICON[cell.status]}`} />
                              {cell.entries.length > 1 && <span className="hf-count">{cell.entries.length}</span>}
                              {/* Part paid: strike the invoiced amount, show what is still due. */}
                              {partPaid ? <span><s className="hf-struck">{money(cell.amount)}</s> {money(cell.amount - cell.paid)}</span> : <span>{money(cell.amount)}</span>}
                            </button>
                          </td>
                        );
                      })}
                      <td className="hf-num">
                        <span
                          className={`hf-balance ${student.balance === 0 ? 'zero' : student.overdue === 0 ? 'not-due' : ''}`}
                          title={student.overdue > 0 ? `${money(student.overdue)} overdue` : 'Nothing overdue'}
                        >
                          {student.balance === 0 ? 'Nil' : money(student.balance)}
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
                            <div title={`${money(total.paid)} collected of ${money(total.invoiced)}`}>
                              {money(total.paid)}
                              <div className="hf-sub">of {money(total.invoiced)}</div>
                              <div className="hf-progress"><div style={{ width: `${percent(total.paid, total.invoiced)}%` }} /></div>
                            </div>
                          ) : <span className="hf-empty-cell">—</span>}
                        </td>
                      );
                    })}
                    <td className="hf-num"><span className={`hf-balance ${totals.balance === 0 ? 'zero' : ''}`}>{money(totals.balance)}</span></td>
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
                    ID {detail.student.candidateId} · {detail.student.residenceName}{detail.student.roomType ? ` · ${detail.student.roomType}` : ''}
                  </div>
                </div>
                <StatusBadge status={detail.cell.status} />
              </div>
              {detail.cell.entries.map((entry) => (
                <InvoiceCard
                  key={entry.id}
                  entry={entry}
                  today={today}
                  canRecord={canRecord}
                  paying={payingId === entry.id}
                  onStartPayment={setPayingId}
                  onCancelPayment={() => setPayingId(null)}
                  onPaid={onPaid}
                  onBusy={setIsPaying}
                />
              ))}
            </div>
          </div>
        </div>
      )}

      {issueOpen && (
        <IssueInvoicesPanel hostels={ledger.hostels} students={ledger.students} today={today} onClose={() => setIssueOpen(false)} onIssued={onIssued} />
      )}
    </section>
  );
}
