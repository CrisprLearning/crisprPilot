import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiError, apiFieldErrors } from '../lib/api';
import useSubmitOnce from '../lib/useSubmitOnce';
import {
  DESCRIPTION_MAX,
  HOURS_MAX,
  PAYMENT_METHODS,
  RATE_MAX,
  REFERENCE_MAX,
  deletePayoutEntry,
  getInstructorLedger,
  listInstructorPayouts,
  recordInstructorWork,
  updatePayoutEntry,
} from '../lib/instructorPayoutsApi';
import { PERMS } from '../lib/permissions';
import { usePermission } from '../lib/userStore';
import useDebouncedValue from '../hooks/useDebouncedValue';
import { confirmDialog } from '../components/DialogHost';
import Icon from '../components/Icon';
import Select from '../components/Select';
import ToastRegion from '../components/ToastRegion';
import { BankStatusPill, PayoutInitiateDrawer, PayoutStatusPill, payoutBlocker } from '../components/PayoutPanels';
import './InstructorPayoutsPage.css';
import { currencySymbol, formatMoney, moneyTimes, paiseToRupeesInput, rupeesInputError, rupeesToPaise } from '../lib/money';
import { instituteToday } from '../lib/instituteTime';

// What each instructor has earned, been paid and is owed. Every figure comes
// from the API (lib/instructorPayoutsApi.js); the list is searched and paged
// on the server, and so is an instructor's ledger.

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const LEDGER_PAGE_SIZE = 20;
const STATUS_LABEL = { settled: 'Settled', partial: 'Partial', unpaid: 'Unpaid' };

// Every amount of the payouts API is in minor units, with its row's `currency` (src/lib/money.js).
const money = (minor, currency) => formatMoney(minor ?? 0, { currency });

// 'YYYY-MM-DD' -> '5 Oct 2026'
function formatDate(iso) {
  const parts = String(iso || '').split('-');
  if (parts.length !== 3) return iso || '—';
  return `${Number(parts[2])} ${MONTHS[Number(parts[1]) - 1]} ${parts[0]}`;
}

function todayIso() {
  return instituteToday();
}

// "Kiran Nair (Demo)" -> "KN": a bracketed tag is not part of the name.
function initials(name) {
  const words = String(name || '').replace(/\([^)]*\)/g, ' ').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[words.length - 1][0]).toUpperCase();
}

function hoursLabel(hours) {
  return `${hours} ${Number(hours) === 1 ? 'hour' : 'hours'}`;
}

function getPageNumbers(currentPage, totalPages) {
  const pages = [];
  if (totalPages <= 7) {
    for (let i = 1; i <= totalPages; i += 1) pages.push(i);
  } else if (currentPage <= 4) {
    for (let i = 1; i <= 5; i += 1) pages.push(i);
    pages.push('...', totalPages);
  } else if (currentPage >= totalPages - 3) {
    pages.push(1, '...');
    for (let i = totalPages - 4; i <= totalPages; i += 1) pages.push(i);
  } else {
    pages.push(1, '...');
    for (let i = currentPage - 1; i <= currentPage + 1; i += 1) pages.push(i);
    pages.push('...', totalPages);
  }
  return pages;
}

function FieldError({ children }) {
  return children ? <span className="ip-field-error">{children}</span> : null;
}

function BalancePill({ value }) {
  return (
    <span className={`ip-balance ip-num ${value > 0 ? 'is-due' : ''}`}>
      {money(value)} {value > 0 ? 'due' : 'cleared'}
    </span>
  );
}

// ── Record hours / record payment (and editing either) ───────────────────────

function EntryFormModal({ mode, instructor, entry, onClose, onSaved, onStale }) {
  const isWork = mode === 'work';
  const today = todayIso();
  const [form, setForm] = useState(() => (isWork
    ? {
      description: entry?.description || '',
      hours: entry ? String(entry.hours) : '',
      // Typed in major units (the currency's decimals at most), sent in minor units.
      hourlyRate: entry ? paiseToRupeesInput(entry.hourlyRate, { currency: entry.currency }) : '',
      entryDate: entry?.entryDate || today,
    }
    : {
      amount: entry ? paiseToRupeesInput(entry.amount, { currency: entry.currency }) : '',
      paymentMethod: entry?.paymentMethod || PAYMENT_METHODS[0],
      paymentReference: entry?.paymentReference || '',
      // The API writes "Payment via <method>" when no note is given: keep the note empty then.
      description: entry && entry.description !== `Payment via ${entry.paymentMethod}` ? entry.description : '',
      entryDate: entry?.entryDate || today,
    }));
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  // What can be paid: the balance due, plus this payment itself when editing it.
  // The API's figure replaces it when a payment is refused for being above it
  // (someone else recorded one since this form opened).
  const [payableNow, setPayableNow] = useState(null);
  const payable = payableNow ?? instructor.balanceDue + (!isWork && entry ? entry.amount : 0);
  // A preview of what the API will store: hours × rate, half up to the paisa.
  const ratePaise = rupeesToPaise(form.hourlyRate);
  const amountPaise = rupeesToPaise(form.amount);
  const workAmount = moneyTimes(ratePaise, form.hours);
  const showWorkAmount = isWork && workAmount !== null && workAmount > 0;

  function setField(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
    setErrors((current) => ({ ...current, [name]: '', form: '' }));
  }

  function validate() {
    const found = {};
    if (!form.entryDate) found.entryDate = 'Choose a date.';
    else if (form.entryDate > today) found.entryDate = 'Date cannot be in the future.';

    if (isWork) {
      const hours = Number(form.hours);
      const rate = ratePaise;
      if (!form.description.trim()) found.description = 'Describe the work.';
      if (!form.hours || !(hours > 0)) found.hours = 'Enter the hours worked.';
      else if (hours > HOURS_MAX) found.hours = `Hours cannot be more than ${HOURS_MAX}.`;
      else if (!/^\d+(\.\d{1,2})?$/.test(form.hours.trim())) found.hours = 'Use at most two decimals.';
      if (!form.hourlyRate) found.hourlyRate = 'Enter the hourly rate.';
      else if (rate === null) found.hourlyRate = rupeesInputError(form.hourlyRate, 'Rate');
      else if (!(rate > 0)) found.hourlyRate = 'Enter the hourly rate.';
      else if (rate > RATE_MAX) found.hourlyRate = `Rate cannot be more than ${money(RATE_MAX)}.`;
    } else {
      const amount = amountPaise;
      if (!form.amount) found.amount = 'Enter the amount paid.';
      else if (amount === null) found.amount = rupeesInputError(form.amount, 'Amount');
      else if (!(amount > 0)) found.amount = 'Enter the amount paid.';
      else if (amount > payable) found.amount = payable > 0 ? `Amount is more than the balance due (${money(payable)}).` : 'Nothing is due to this instructor.';
      if (!form.paymentMethod) found.paymentMethod = 'Choose how it was paid.';
    }
    return found;
  }

  // One request at a time (a ref, so two clicks in one tick send one) and one Idempotency-Key
  // while this form is open, renewed once the server has answered.
  const submitOnce = useSubmitOnce();
  function submit(event) {
    event.preventDefault();
    submitOnce((idempotencyKey) => send(idempotencyKey));
  }

  async function send(idempotencyKey) {
    const found = validate();
    if (Object.keys(found).length > 0) {
      setErrors(found);
      return;
    }

    const fields = isWork
      ? { description: form.description.trim(), hours: Number(form.hours), hourlyRate: ratePaise, entryDate: form.entryDate }
      : {
        amount: amountPaise,
        paymentMethod: form.paymentMethod,
        paymentReference: form.paymentReference.trim() || null,
        description: form.description.trim() || null,
        entryDate: form.entryDate,
      };

    setSaving(true);
    try {
      let result;
      if (entry) result = await updatePayoutEntry(entry.id, fields);
      else if (isWork) result = await recordInstructorWork(instructor.id, fields, { idempotencyKey });
      // A new payment is never recorded from this form: a payout is initiated and approved (PayoutInitiateDrawer).
      else return;
      onSaved(result, { mode, edited: Boolean(entry) });
    } catch (error) {
      const { code, message, extra } = apiError(error, isWork ? 'Could not record the hours.' : 'Could not record the payment.');
      const fields = apiFieldErrors(error);
      // A message already shown under its field is not repeated below the form.
      setErrors(Object.keys(fields).length > 0 ? fields : { form: message });
      if (code === 'payout_exceeds_balance' && Number.isFinite(Number(extra.balanceDue))) {
        setPayableNow(Number(extra.balanceDue));
        onStale();
      }
      setSaving(false);
      throw error;
    }
  }

  const close = () => { if (!saving) onClose(); };
  let title = isWork ? 'Record Hours' : 'Record Payment';
  if (entry) title = isWork ? 'Edit Hours' : 'Edit Payment';
  let submitLabel = isWork ? 'Record Hours' : 'Confirm Payment';
  if (entry) submitLabel = 'Save Changes';

  return (
    <div className="legacy-modal-backdrop active" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}>
      <div className="legacy-modal-dialog ip-form-dialog" role="dialog" aria-modal="true" aria-labelledby="ip-form-title">
        <div className="legacy-modal-header">
          <h3 id="ip-form-title"><Icon className={`ti ${isWork ? 'ti-time' : 'ti-money'}`} /> {title}</h3>
          <button type="button" className="legacy-modal-close" aria-label="Close" onClick={close} disabled={saving}>
            <Icon className="ti ti-close" />
          </button>
        </div>
        <form className="form-modal" onSubmit={submit} noValidate>
          <div className="legacy-modal-body">
            <div className="ip-form-who">
              <p>{isWork ? 'Logging work for' : 'Recording payment for'}</p>
              <h4>{instructor.name}</h4>
              {isWork
                ? <p>{instructor.expertSubject}</p>
                : <p className={payable > 0 ? 'ip-due' : 'ip-cleared'}>{entry ? 'Can be paid' : 'Balance due'}: {money(payable)}</p>}
            </div>

            {isWork ? (
              <div className="ip-form-grid">
                <label className="field-cell ip-span-2">
                  <div className={`float-field float-always ${errors.description ? 'has-error' : ''}`}>
                    <input type="text" className="float-control" placeholder="e.g. Chapter 3: Thermodynamics" maxLength={DESCRIPTION_MAX} value={form.description} disabled={saving} autoFocus onChange={(event) => setField('description', event.target.value)} />
                    <span className="float-label">Description <span className="ip-req">*</span></span>
                  </div>
                  <FieldError>{errors.description}</FieldError>
                </label>
                <label className="field-cell">
                  <div className={`float-field float-always ${errors.hours ? 'has-error' : ''}`}>
                    <input type="number" className="float-control" placeholder="e.g. 5" min="0.25" step="0.25" max={HOURS_MAX} value={form.hours} disabled={saving} onChange={(event) => setField('hours', event.target.value)} />
                    <span className="float-label">Hours <span className="ip-req">*</span></span>
                  </div>
                  <FieldError>{errors.hours}</FieldError>
                </label>
                <label className="field-cell">
                  <div className={`float-field float-always ${errors.hourlyRate ? 'has-error' : ''}`}>
                    <input type="number" className="float-control" placeholder="e.g. 1000" min="0" step="any" max={paiseToRupeesInput(RATE_MAX)} value={form.hourlyRate} disabled={saving} onChange={(event) => setField('hourlyRate', event.target.value)} />
                    <span className="float-label">Rate / hr ({currencySymbol()}) <span className="ip-req">*</span></span>
                  </div>
                  <FieldError>{errors.hourlyRate}</FieldError>
                </label>
                <label className="field-cell ip-span-2">
                  <div className={`float-field float-always ${errors.entryDate ? 'has-error' : ''}`}>
                    <input type="date" className="float-control" max={today} value={form.entryDate} disabled={saving} onChange={(event) => setField('entryDate', event.target.value)} />
                    <span className="float-label">Worked on <span className="ip-req">*</span></span>
                  </div>
                  <FieldError>{errors.entryDate}</FieldError>
                </label>
              </div>
            ) : (
              <div className="ip-form-grid">
                <label className="field-cell">
                  <div className={`float-field float-always ${errors.amount ? 'has-error' : ''}`}>
                    <input type="number" className="float-control" placeholder="e.g. 5000" min="0" step="any" max={paiseToRupeesInput(payable)} value={form.amount} disabled={saving} autoFocus onChange={(event) => setField('amount', event.target.value)} />
                    <span className="float-label">Amount ({currencySymbol()}) <span className="ip-req">*</span></span>
                  </div>
                  <FieldError>{errors.amount}</FieldError>
                  {!errors.amount && amountPaise > 0 && amountPaise < payable && (
                    <span className="ip-hint">{money(payable - amountPaise)} will remain due</span>
                  )}
                </label>
                <label className="field-cell">
                  <div className={`float-field float-always ${errors.entryDate ? 'has-error' : ''}`}>
                    <input type="date" className="float-control" max={today} value={form.entryDate} disabled={saving} onChange={(event) => setField('entryDate', event.target.value)} />
                    <span className="float-label">Paid on <span className="ip-req">*</span></span>
                  </div>
                  <FieldError>{errors.entryDate}</FieldError>
                </label>
                <div className="field-cell">
                  <div className={`float-field float-always ${errors.paymentMethod ? 'has-error' : ''}`}>
                    <Select className="float-control" aria-label="Payment method" value={form.paymentMethod} disabled={saving} onChange={(event) => setField('paymentMethod', event.target.value)}>
                      {PAYMENT_METHODS.map((method) => <option key={method} value={method}>{method}</option>)}
                    </Select>
                    <span className="float-label">Method <span className="ip-req">*</span></span>
                  </div>
                  <FieldError>{errors.paymentMethod}</FieldError>
                </div>
                <label className="field-cell">
                  <div className={`float-field float-always ${errors.paymentReference ? 'has-error' : ''}`}>
                    <input type="text" className="float-control" placeholder="Txn ID / cheque no." maxLength={REFERENCE_MAX} value={form.paymentReference} disabled={saving} onChange={(event) => setField('paymentReference', event.target.value)} />
                    <span className="float-label">Reference</span>
                  </div>
                  <FieldError>{errors.paymentReference}</FieldError>
                </label>
                <label className="field-cell ip-span-2">
                  <div className={`float-field float-always ${errors.description ? 'has-error' : ''}`}>
                    <input type="text" className="float-control" placeholder={`Payment via ${form.paymentMethod}`} maxLength={DESCRIPTION_MAX} value={form.description} disabled={saving} onChange={(event) => setField('description', event.target.value)} />
                    <span className="float-label">Note</span>
                  </div>
                  <FieldError>{errors.description}</FieldError>
                </label>
              </div>
            )}

            {showWorkAmount && (
              <div className="ip-amount-preview">
                <span>{entry ? 'Amount' : 'Amount to add'}</span>
                <strong className="ip-num">{money(workAmount)}</strong>
              </div>
            )}
            {errors.form && <div className="ip-form-error" role="alert">{errors.form}</div>}
          </div>
          <div className="legacy-modal-footer">
            <button type="button" className="legacy-btn legacy-btn-default" onClick={close} disabled={saving}>Cancel</button>
            <button type="submit" className="legacy-btn legacy-btn-success" disabled={saving}>
              <Icon className="ti ti-check" /> {saving ? 'Saving…' : submitLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ── One instructor's ledger, in a side drawer ────────────────────────────────

function LedgerDrawer({ instructorId, fallbackName, refreshKey, canManage, canPay, onClose, onOpenForm, onChanged, showToast }) {
  const [page, setPage] = useState(1);
  const [ledger, setLedger] = useState(null); // { instructor, entries, total, lastPage }
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [deletingId, setDeletingId] = useState(null);
  const loadIdRef = useRef(0);

  const load = useCallback(async () => {
    loadIdRef.current += 1;
    const loadId = loadIdRef.current;
    setIsLoading(true);
    setLoadError('');
    try {
      const data = await getInstructorLedger(instructorId, { page, size: LEDGER_PAGE_SIZE });
      if (loadId !== loadIdRef.current) return;
      // The last entry of the last page was deleted: step back a page.
      if (data.entries.length === 0 && data.total > 0 && page > 1) {
        setPage(Math.max(1, data.lastPage));
        return;
      }
      setLedger(data);
    } catch (error) {
      if (loadId !== loadIdRef.current) return;
      setLoadError(apiError(error, 'Could not load the ledger.').message);
    } finally {
      if (loadId === loadIdRef.current) setIsLoading(false);
    }
  }, [instructorId, page]);

  useEffect(() => { load(); }, [load, refreshKey]);
  useEffect(() => () => { loadIdRef.current += 1; }, []);

  const instructor = ledger?.instructor;
  const entries = ledger?.entries || [];
  const lastPage = Math.max(1, ledger?.lastPage || 1);

  async function removeEntry(entry) {
    const isWork = entry.type === 'WORK';
    const confirmed = await confirmDialog({
      title: isWork ? 'Delete Hours' : 'Delete Payment',
      message: isWork
        ? `Delete "${entry.description}" (${hoursLabel(entry.hours)}, ${money(entry.amount, entry.currency)}) from ${formatDate(entry.entryDate)}? ${instructor.name} will be owed ${money(entry.amount, entry.currency)} less.`
        : `Delete the payment of ${money(entry.amount, entry.currency)} from ${formatDate(entry.entryDate)}? ${instructor.name} will be owed ${money(entry.amount, entry.currency)} more.`,
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!confirmed) return;

    setDeletingId(entry.id);
    try {
      await deletePayoutEntry(entry.id);
      showToast('success', isWork ? 'Hours Deleted' : 'Payment Deleted', `The entry was removed from ${instructor.name}'s ledger.`);
      onChanged();
    } catch (error) {
      showToast('error', 'Could Not Delete', apiError(error, 'Could not delete the entry.').message);
    } finally {
      setDeletingId(null);
    }
  }

  // A payment written by an approved payout request is that request's record: it is not edited or deleted here.
  const canChange = (entry) => (entry.type === 'WORK' ? canManage : canPay && !entry.payoutRequestId);
  const showActions = canManage || canPay;

  return (
    <div className="legacy-modal-backdrop active is-drawer drawer-wide" onClick={onClose}>
      <div className="legacy-modal-dialog" role="dialog" aria-modal="true" aria-labelledby="ip-ledger-title" onClick={(event) => event.stopPropagation()}>
        <div className="legacy-modal-header">
          <h3 id="ip-ledger-title"><Icon className="ti ti-agenda" /> Payout Ledger: {instructor?.name || fallbackName}</h3>
          <button type="button" className="legacy-modal-close" aria-label="Close" onClick={onClose}>
            <Icon className="ti ti-close" />
          </button>
        </div>

        <div className="legacy-modal-body">
          {loadError && !isLoading && (
            <div className="ip-ledger-state" role="alert">
              <Icon className="ti ti-alert" />
              <p>{loadError}</p>
              <button type="button" className="legacy-btn legacy-btn-default" onClick={load}><Icon className="ti ti-reload" /> Retry</button>
            </div>
          )}

          {!ledger && isLoading && (
            <div aria-busy="true" aria-label="Loading the ledger">
              {Array.from({ length: 6 }, (_, index) => <div key={index} className="ip-skeleton-line" />)}
            </div>
          )}

          {ledger && !loadError && (
            <>
              <div className="ip-ledger-totals">
                <div className="ip-card">
                  <span className="ip-card-label">Total earnings</span>
                  <span className="ip-card-value ip-num">{money(instructor.totalEarned, instructor.currency)}</span>
                </div>
                <div className="ip-card is-paid">
                  <span className="ip-card-label">Total paid out</span>
                  <span className="ip-card-value ip-num">{money(instructor.totalPaid, instructor.currency)}</span>
                </div>
                <div className={`ip-card ${instructor.balanceDue > 0 ? 'is-due' : ''}`}>
                  <span className="ip-card-label">Current balance due</span>
                  <span className="ip-card-value ip-num">{money(instructor.balanceDue, instructor.currency)}</span>
                </div>
              </div>

              {ledger.total === 0 ? (
                <div className="ip-ledger-state">
                  <Icon className="ti ti-agenda" />
                  <p>No hours or payments have been recorded for {instructor.name} yet.</p>
                </div>
              ) : (
                <>
                  <div className="ip-ledger-toolbar">
                    <span>{ledger.total} {ledger.total === 1 ? 'entry' : 'entries'}, newest first{isLoading ? ' · refreshing…' : ''}</span>
                  </div>
                  <div className="ip-ledger-table-wrap">
                    <table className="ip-ledger-table">
                      <thead>
                        <tr>
                          <th>Date</th>
                          <th>Description</th>
                          <th>Hours</th>
                          <th className="ip-right">Amount</th>
                          <th className="ip-center">Status</th>
                          <th className="ip-right">Balance</th>
                          {showActions && <th aria-label="Actions" />}
                        </tr>
                      </thead>
                      <tbody>
                        {entries.map((entry) => {
                          const isPayment = entry.type === 'PAYMENT';
                          const sub = isPayment
                            ? [entry.paymentMethod, entry.paymentReference].filter(Boolean).join(' · ')
                            : `@ ${money(entry.hourlyRate, entry.currency)} / hr`;
                          return (
                            <tr key={entry.id} className={isPayment ? 'is-payment' : ''}>
                              <td className="ip-date">{formatDate(entry.entryDate)}</td>
                              <td>
                                <span className="ip-desc">
                                  {isPayment && <Icon className="ti ti-money" style={{ marginRight: 5 }} />}
                                  {entry.description}
                                </span>
                                {sub && <span className="ip-desc-sub">{sub}</span>}
                              </td>
                              <td>{isPayment ? '—' : hoursLabel(entry.hours)}</td>
                              <td className="ip-right ip-num">{isPayment ? '−' : '+'} {money(entry.amount, entry.currency)}</td>
                              <td className="ip-center">
                                {isPayment
                                  ? <span className="ip-status payment">Payment</span>
                                  : <span className={`ip-status ${entry.status}`} title={entry.status === 'partial' ? `${money(entry.settledAmount, entry.currency)} of ${money(entry.amount, entry.currency)} paid` : undefined}>{STATUS_LABEL[entry.status] || entry.status}</span>}
                              </td>
                              <td className="ip-right ip-num">{money(entry.balanceAfter, entry.currency)}</td>
                              {showActions && (
                                <td className="ip-right">
                                  {canChange(entry) && (
                                    <span className="ip-row-actions">
                                      <button type="button" className="ip-icon-btn" title="Edit" aria-label={`Edit ${entry.description}`} disabled={deletingId !== null} onClick={() => onOpenForm(isPayment ? 'payment' : 'work', instructor, entry)}>
                                        <Icon className="ti ti-pencil" />
                                      </button>
                                      <button type="button" className="ip-icon-btn danger" title="Delete" aria-label={`Delete ${entry.description}`} disabled={deletingId !== null} onClick={() => removeEntry(entry)}>
                                        <Icon className={`ti ${deletingId === entry.id ? 'ti-reload' : 'ti-trash'}`} />
                                      </button>
                                    </span>
                                  )}
                                </td>
                              )}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  {lastPage > 1 && (
                    <div className="ip-ledger-pager">
                      <span>Page {page} of {lastPage}</span>
                      <button type="button" className="legacy-btn legacy-btn-default" disabled={page <= 1 || isLoading} onClick={() => setPage((current) => Math.max(1, current - 1))}>
                        <Icon className="ti ti-angle-left" /> Newer
                      </button>
                      <button type="button" className="legacy-btn legacy-btn-default" disabled={page >= lastPage || isLoading} onClick={() => setPage((current) => Math.min(lastPage, current + 1))}>
                        Older <Icon className="ti ti-angle-right" />
                      </button>
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </div>

        <div className="legacy-modal-footer">
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose}>Close Ledger</button>
          {canManage && (
            <button type="button" className="legacy-btn legacy-btn-default" disabled={!instructor || Boolean(loadError)} onClick={() => onOpenForm('work', instructor, null)}>
              <Icon className="ti ti-time" /> Record Hours
            </button>
          )}
          {/* Anyone who opens the page initiates a payout; a designated approver pays it. */}
          <button
            type="button"
            className="legacy-btn legacy-btn-success"
            disabled={!instructor || Boolean(loadError) || instructor.balanceDue <= 0}
            title={instructor && instructor.balanceDue <= 0 ? 'Nothing is due to this instructor' : undefined}
            onClick={() => onOpenForm('payment', instructor, null)}
          >
            <Icon className="ti ti-money" /> Initiate a Payout
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Page ─────────────────────────────────────────────────────────────────────

export default function InstructorPayoutsPage() {
  const { can } = usePermission();
  const canManage = can(PERMS.PAYOUTS_MANAGE);
  const canPay = can(PERMS.PAYOUTS_PAY);

  const [searchQuery, setSearchQuery] = useState('');
  const debouncedSearch = useDebouncedValue(searchQuery.trim());
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  const [instructors, setInstructors] = useState([]);
  const [total, setTotal] = useState(0);
  const [summary, setSummary] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [activeKebabId, setActiveKebabId] = useState(null);
  const [ledgerFor, setLedgerFor] = useState(null); // { id, name }
  const [ledgerRefreshKey, setLedgerRefreshKey] = useState(0);
  const [form, setForm] = useState(null); // { mode: 'work' | 'payment', instructor, entry }
  const [initiateFor, setInitiateFor] = useState(null); // the instructor a payout is being initiated for

  const [toasts, setToasts] = useState([]);
  const toastIdRef = useRef(0);
  const loadIdRef = useRef(0);
  const kebabRef = useRef(null);

  const showToast = useCallback((type, title, message, duration = 5000) => {
    toastIdRef.current += 1;
    const id = toastIdRef.current;
    setToasts((current) => [...current, { id, type, title, message }]);
    window.setTimeout(() => setToasts((current) => current.filter((toast) => toast.id !== id)), duration);
  }, []);

  const loadInstructors = useCallback(async () => {
    loadIdRef.current += 1;
    const loadId = loadIdRef.current;
    setIsLoading(true);
    setLoadError('');
    try {
      const data = await listInstructorPayouts({ page: currentPage, size: pageSize, searchKey: debouncedSearch });
      if (loadId !== loadIdRef.current) return;
      // Past the last page (the list shrank): go to the last one there is.
      if (data.items.length === 0 && data.total > 0 && currentPage > 1) {
        setCurrentPage(Math.max(1, data.lastPage));
        return;
      }
      setInstructors(data.items);
      setTotal(data.total);
      setSummary(data.summary);
    } catch (error) {
      if (loadId !== loadIdRef.current) return;
      setInstructors([]);
      setTotal(0);
      setSummary(null);
      setLoadError(apiError(error, 'Could not load instructor payouts.').message);
    } finally {
      if (loadId === loadIdRef.current) setIsLoading(false);
    }
  }, [currentPage, pageSize, debouncedSearch]);

  useEffect(() => { loadInstructors(); }, [loadInstructors]);
  useEffect(() => () => { loadIdRef.current += 1; }, []);

  useEffect(() => {
    function closeKebab(event) {
      if (kebabRef.current && !kebabRef.current.contains(event.target)) setActiveKebabId(null);
    }
    document.addEventListener('mousedown', closeKebab);
    return () => document.removeEventListener('mousedown', closeKebab);
  }, []);

  const openLedger = (instructor) => {
    setActiveKebabId(null);
    setLedgerFor({ id: instructor.id, name: instructor.name });
  };

  const openForm = (mode, instructor, entry = null) => {
    setActiveKebabId(null);
    // A new payment is a payout to initiate; the form is for hours and for correcting an old payment.
    if (mode === 'payment' && !entry) {
      setInitiateFor(instructor);
      return;
    }
    setForm({ mode, instructor, entry });
  };

  // After any write: the list (and its summary) and the open ledger are read again.
  const refresh = useCallback(() => {
    loadInstructors();
    setLedgerRefreshKey((key) => key + 1);
  }, [loadInstructors]);

  function onSaved(result, { mode, edited }) {
    const { entry, instructor } = result;
    setForm(null);
    if (mode === 'work') {
      showToast('success', edited ? 'Hours Updated' : 'Hours Recorded', `${hoursLabel(entry.hours)} (${money(entry.amount, entry.currency)}) for ${instructor.name}. Balance due: ${money(instructor.balanceDue, instructor.currency)}.`);
    } else {
      showToast('success', edited ? 'Payment Updated' : 'Payment Recorded', `${money(entry.amount, entry.currency)} paid to ${instructor.name}. Balance due: ${money(instructor.balanceDue, instructor.currency)}.`);
    }
    refresh();
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const startIndex = total === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const endIndex = Math.min(currentPage * pageSize, total);
  const columnCount = 6;

  return (
    <section className="instructor-payouts-page data-table-page">
      <ToastRegion toasts={toasts} onDismiss={(id) => setToasts((current) => current.filter((toast) => toast.id !== id))} />

      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="fa fa-money" /></span>
          <div>
            <h2>Instructor Payouts</h2>
            <p>Track payments made and pending settlements for instructors.</p>
          </div>
        </div>
        <Link to="/payout-requests" className="page-action-button" style={{ textDecoration: 'none' }}><Icon className="ti ti-agenda" /> Payout Requests</Link>
      </div>

      {!loadError && (
        <div className="ip-summary">
          {[
            { key: 'due', label: 'Balance due', value: summary && money(summary.balanceDue, summary.currency), sub: summary && `${summary.instructorsWithDue} of ${summary.instructors} ${summary.instructors === 1 ? 'instructor' : 'instructors'} owed`, tone: summary && summary.balanceDue > 0 ? 'is-due' : '' },
            { key: 'earned', label: 'Total earnings', value: summary && money(summary.totalEarned, summary.currency), sub: 'Hours recorded, all instructors', tone: '' },
            { key: 'paid', label: 'Total paid out', value: summary && money(summary.totalPaid, summary.currency), sub: 'Payments recorded', tone: 'is-paid' },
            { key: 'count', label: 'Instructors', value: summary && String(summary.instructors), sub: 'Active and inactive', tone: '' },
          ].map((card) => (
            <div key={card.key} className={`ip-card ${card.tone}`}>
              <span className="ip-card-label">{card.label}</span>
              {summary ? <span className="ip-card-value ip-num">{card.value}</span> : <span className="ip-card-skeleton" />}
              <span className="ip-card-sub">{summary ? card.sub : ' '}</span>
            </div>
          ))}
        </div>
      )}

      <div className="filter-bar">
        <div className="search-wrapper">
          <Icon className={`ti ${searchQuery ? 'ti-close' : 'ti-search'} search-icon`} onClick={() => { setSearchQuery(''); setCurrentPage(1); }} aria-hidden="true" />
          <input
            type="text"
            className="search-input"
            placeholder="Search by instructor or subject..."
            value={searchQuery}
            onChange={(event) => { setSearchQuery(event.target.value); setCurrentPage(1); }}
          />
        </div>
      </div>

      {(isLoading || instructors.length > 0) && !loadError && (
        <div className="students-table-container">
          <table className={`students-table ${isLoading ? 'thead-loading' : ''}`}>
            <thead>
              <tr>
                <th>Instructor</th>
                <th>Total Earnings</th>
                <th>Total Paid</th>
                <th>Balance Due</th>
                <th>Bank &amp; Payout</th>
                <th style={{ textAlign: 'center', width: '100px' }}>Actions</th>
              </tr>
            </thead>
            {isLoading ? (
              <tbody>
                {Array.from({ length: 8 }, (_, row) => (
                  <tr key={`skeleton-${row}`}>
                    {Array.from({ length: columnCount }, (_, cell) => (
                      <td key={cell}><div className="table-skeleton medium" /></td>
                    ))}
                  </tr>
                ))}
              </tbody>
            ) : (
              <tbody ref={kebabRef}>
                {instructors.map((instructor) => (
                  <tr key={instructor.id}>
                    <td>
                      <div className="ip-profile">
                        <span className="ip-avatar" aria-hidden="true">{initials(instructor.name)}</span>
                        <div>
                          <button type="button" className="name-link" title="View ledger" onClick={() => openLedger(instructor)}>
                            {instructor.name}
                          </button>
                          {Number(instructor.status) !== 1 && <span className="ip-inactive">Inactive</span>}
                          <span className="ip-subject">{instructor.expertSubject}</span>
                        </div>
                      </div>
                    </td>
                    <td className="ip-num ip-earned">{money(instructor.totalEarned, instructor.currency)}</td>
                    <td className="ip-num ip-paid">{money(instructor.totalPaid, instructor.currency)}</td>
                    <td><BalancePill value={instructor.balanceDue} /></td>
                    <td>
                      <BankStatusPill status={instructor.bankAccount?.status} />
                      {instructor.bankAccount ? <div className="ip-subject">A/c ••••{instructor.bankAccount.accountLast4}</div> : null}
                      {instructor.payoutRequest ? (
                        <div style={{ marginTop: 4 }} title={`Payout #${instructor.payoutRequest.id}`}>
                          <PayoutStatusPill status={instructor.payoutRequest.status} />
                          <div className="ip-subject">{money(instructor.payoutRequest.amount, instructor.payoutRequest.currency)} · <Link to="/payout-requests">#{instructor.payoutRequest.id}</Link></div>
                        </div>
                      ) : null}
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      <div className="kebab-menu-container">
                        <button type="button" className="kebab-button" aria-label={`Actions for ${instructor.name}`} onClick={() => setActiveKebabId((current) => (current === instructor.id ? null : instructor.id))}>
                          <Icon className="ti ti-more-alt" />
                        </button>
                        <div className={`kebab-dropdown ${activeKebabId === instructor.id ? 'active' : ''}`}>
                          <button type="button" className="kebab-dropdown-item" onClick={() => openLedger(instructor)}>
                            <Icon className="ti ti-eye" /> View Ledger
                          </button>
                          {canManage && (
                            <button type="button" className="kebab-dropdown-item" onClick={() => openForm('work', instructor)}>
                              <Icon className="ti ti-time" /> Record Hours
                            </button>
                          )}
                          <button
                            type="button"
                            className="kebab-dropdown-item"
                            disabled={Boolean(payoutBlocker(instructor))}
                            title={payoutBlocker(instructor) || undefined}
                            style={payoutBlocker(instructor) ? { opacity: 0.5, cursor: 'not-allowed' } : undefined}
                            onClick={() => openForm('payment', instructor)}
                          >
                            <Icon className="ti ti-money" /> Initiate a Payout
                          </button>
                        </div>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            )}
          </table>

          {!isLoading && total > 0 && (
            <div className="pagination-container">
              <div className="pagination-info">
                <span>Showing {startIndex} to {endIndex} of {total} instructors</span>
                <Select className="page-size-select" value={pageSize} onChange={(event) => { setPageSize(Number(event.target.value)); setCurrentPage(1); }}>
                  {[10, 20, 50, 100].map((size) => <option key={size} value={size}>Show {size}</option>)}
                </Select>
              </div>
              <div className="pagination-controls">
                <button type="button" className="pagination-btn" onClick={() => setCurrentPage((page) => Math.max(1, page - 1))} disabled={currentPage === 1}>
                  <Icon className="ti ti-angle-left" /> Previous
                </button>
                {getPageNumbers(currentPage, totalPages).map((page, index) => (
                  page === '...'
                    ? <span key={`ellipsis-${index}`} className="pagination-ellipsis">...</span>
                    : <button key={page} type="button" className={`pagination-btn ${currentPage === page ? 'active' : ''}`} onClick={() => setCurrentPage(page)}>{page}</button>
                ))}
                <button type="button" className="pagination-btn" onClick={() => setCurrentPage((page) => Math.min(totalPages, page + 1))} disabled={currentPage >= totalPages}>
                  Next <Icon className="ti ti-angle-right" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {!isLoading && loadError && (
        <div className="students-table-container">
          <div className="empty-state" role="alert">
            <Icon className="ti ti-alert" />
            <h4>Unable to load instructor payouts</h4>
            <p>{loadError}</p>
            <button type="button" className="legacy-btn legacy-btn-default" style={{ marginTop: 12 }} onClick={loadInstructors}>
              <Icon className="ti ti-reload" /> Retry
            </button>
          </div>
        </div>
      )}

      {!isLoading && !loadError && instructors.length === 0 && (
        <div className="students-table-container">
          <div className="empty-state">
            <Icon className="ti ti-money" />
            <h4>No Instructors Found</h4>
            <p>{debouncedSearch ? 'No instructors match your search.' : 'No instructors have been added yet. Add them under Instructor Management to track their payouts.'}</p>
          </div>
        </div>
      )}

      {ledgerFor && (
        <LedgerDrawer
          key={ledgerFor.id}
          instructorId={ledgerFor.id}
          fallbackName={ledgerFor.name}
          refreshKey={ledgerRefreshKey}
          canManage={canManage}
          canPay={canPay}
          onClose={() => setLedgerFor(null)}
          onOpenForm={openForm}
          onChanged={refresh}
          showToast={showToast}
        />
      )}

      {initiateFor && (
        <PayoutInitiateDrawer
          key={initiateFor.id}
          instructor={initiateFor}
          onClose={() => setInitiateFor(null)}
          onStale={refresh}
          onInitiated={(request) => {
            setInitiateFor(null);
            showToast('success', 'Payout Initiated', `${money(request.amount, request.currency)} to ${request.instructor?.name} · payout #${request.id} is waiting for a designated approver.`);
            refresh();
          }}
        />
      )}

      {form && (
        <EntryFormModal
          key={`${form.mode}-${form.instructor.id}-${form.entry?.id || 'new'}`}
          mode={form.mode}
          instructor={form.instructor}
          entry={form.entry}
          onClose={() => setForm(null)}
          onSaved={onSaved}
          onStale={refresh}
        />
      )}
    </section>
  );
}
