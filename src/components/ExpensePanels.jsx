import React, { useEffect, useMemo, useRef, useState } from 'react';
import DateInput from './DatePicker';
import ActionMenu from './ActionMenu';
import Icon from './Icon';
import Select from './Select';
import { confirmDialog } from './DialogHost';
import { apiError, apiFieldErrors } from '../lib/api';
import useSubmitOnce from '../lib/useSubmitOnce';
import { currencySymbol, formatMoney, paiseToRupeesInput, rupeesInputError, rupeesToPaise } from '../lib/money';
import { instituteLocale } from '../lib/localisation';
import { codeKey, phoneOf, phonePayload } from '../lib/phone';
import PhoneField from './PhoneField';
import {
  BILL_FILE_ACCEPT, BILL_FILE_MAX_BYTES, BILL_NUMBER_MAX, CATEGORY_NAME_MAX, DESCRIPTION_MAX, EXPENSE_AMOUNT_MAX, NOTE_MAX,
  PETTY_CASH_AMOUNT_MAX, REFERENCE_MAX, VENDOR_NAME_MAX, VENDOR_NOTE_MAX, addPettyCashEntry, createExpense, expenseStatusMeta,
  getExpense, payExpense, removeExpenseBill, removeExpensePayment, saveCategory, saveVendor, updateExpense, uploadExpenseBill,
} from '../lib/expensesApi';
import './RefundPanels.css';

// The side drawers of Commerce → Expenses (src/lib/expensesApi.js):
//
//   ExpenseDrawer     add or edit an expense or a vendor bill, with its bill file and payments
//   PayExpenseDrawer  mark a bill paid, in full or in part
//   VendorDrawer      add or edit a vendor
//   CategoryDrawer    add or edit an expense category
//   PettyCashDrawer   top up a centre's petty cash, or record a spend from it
//
// They share the look of the refund and payout drawers (RefundPanels.css).

export function fmtExpenseDay(day) {
  if (!day) return '';
  const [y, m, d] = String(day).slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return '';
  // A calendar day, not a moment: written as it is, in the institute's locale.
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(instituteLocale(), { timeZone: 'UTC', year: 'numeric', month: 'short', day: 'numeric' });
}

export function ExpenseStatusPill({ expense }) {
  const meta = expenseStatusMeta(expense);
  return <span className={`rf-pill is-${meta.tone}`}><Icon className={`ti ${meta.icon}`} /> {meta.label}</span>;
}

function Drawer({ icon, title, busy, onClose, onSubmit, footer, children, testId }) {
  return (
    <div className="legacy-modal-backdrop is-drawer active rf-drawer" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
      <div className="legacy-modal-dialog" role="dialog" aria-modal="true" aria-label={title} data-testid={testId}>
        <div className="legacy-modal-header">
          <h3><Icon className={`ti ${icon}`} /> {title}</h3>
          <button type="button" className="legacy-modal-close" onClick={onClose} disabled={busy} aria-label="Close"><Icon className="ti ti-close" /></button>
        </div>
        <form className="form-modal rf-drawer-body" onSubmit={onSubmit} noValidate>
          <div className="legacy-modal-body">{children}</div>
          <div className="legacy-modal-footer">{footer}</div>
        </form>
      </div>
    </div>
  );
}

function Field({ label, error, hint, required, children }) {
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

function Footer({ busy, onClose, label, busyLabel = 'Saving…', icon = 'ti-check', disabled = false }) {
  return (
    <>
      <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={busy}>Cancel</button>
      <button type="submit" className="legacy-btn legacy-btn-success" disabled={busy || disabled}><Icon className={`ti ${icon}`} /> {busy ? busyLabel : label}</button>
    </>
  );
}

// An amount field (major units of the institute's currency) as minor units, or the reason it cannot be read.
function readAmount(text, label, max) {
  const error = rupeesInputError(text, label);
  if (error) return { error };
  const paise = rupeesToPaise(text);
  if (!(paise > 0)) return { error: `${label} must be more than zero.` };
  if (paise > max) return { error: `${label} can be at most ${formatMoney(max)}.` };
  return { paise };
}

function readGst(text, amount) {
  if (String(text ?? '').trim() === '') return { paise: 0 };
  const paise = rupeesToPaise(text);
  if (paise === null) return { error: rupeesInputError(text, 'GST') || 'GST must be an amount, like 180.00.' };
  if (amount !== undefined && paise > amount) return { error: 'The GST cannot be more than the amount, which includes it.' };
  return { paise };
}

// The API names a field as it is in the request; the forms use the same names.
function serverErrors(err, fallback) {
  const fields = apiFieldErrors(err);
  return Object.keys(fields).length > 0 ? fields : { form: apiError(err, fallback).message };
}

const offered = (list, currentId) => list.filter((item) => item.active !== false || item.id === currentId);

function batchesOf(batches, locationId, currentId) {
  return batches.filter((batch) => batch.id === currentId || (batch.active !== false && (!locationId || batch.locationId === Number(locationId))));
}

// ── An expense or a vendor bill ──────────────────────────────────────────────

function emptyExpense(options, defaults) {
  return {
    expenseDate: options.today, categoryId: '', locationId: '', batchId: '', vendorId: '', description: '', amount: '', gstAmount: '', billNumber: '',
    paid: true, paymentMode: '', paidOn: '', paymentReference: '', dueOn: '', ...defaults,
  };
}

function formOf(expense) {
  return {
    expenseDate: expense.date,
    categoryId: String(expense.category?.id || ''),
    locationId: String(expense.center?.id || ''),
    batchId: String(expense.batch?.id || ''),
    vendorId: String(expense.vendor?.id || ''),
    description: expense.description || '',
    amount: paiseToRupeesInput(expense.amount, { currency: expense.currency }),
    gstAmount: expense.gstAmount ? paiseToRupeesInput(expense.gstAmount, { currency: expense.currency }) : '',
    billNumber: expense.billNumber || '',
    paid: expense.status === 'paid',
    paymentMode: expense.paymentMode || '',
    paidOn: expense.paidOn || '',
    paymentReference: expense.paymentReference || '',
    dueOn: expense.dueOn || '',
  };
}

function checkBillFile(file) {
  if (!file) return '';
  if (!/\.(pdf|jpe?g|png|webp)$/i.test(file.name)) return 'The bill must be a PDF or an image (JPG, PNG or WebP).';
  if (file.size > BILL_FILE_MAX_BYTES) return 'The bill file can be at most 10 MB.';
  return '';
}

/**
 * `expense` is a row of the list to edit, or null to add one. `defaults`
 * prefills a new one (a vendor, or `paid: false` for a vendor bill).
 * `onSaved(expense, created)` runs after a save; `onChanged()` after a
 * payment or the bill file changed while the drawer stays open.
 */
export function ExpenseDrawer({ expense, options, defaults, onClose, onSaved, onChanged, showToast }) {
  const editing = Boolean(expense);
  const [detail, setDetail] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [form, setForm] = useState(() => (expense ? formOf(expense) : emptyExpense(options, defaults)));
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [file, setFile] = useState(null);
  const [fileBusy, setFileBusy] = useState(false);
  const [paymentBusy, setPaymentBusy] = useState(0);
  const fileRef = useRef(null);
  const submitOnce = useSubmitOnce();

  useEffect(() => {
    if (!expense) return undefined;
    const controller = new AbortController();
    getExpense(expense.id, { signal: controller.signal })
      .then((loaded) => { setDetail(loaded); setForm(formOf(loaded)); })
      .catch((err) => { if (!controller.signal.aborted) setLoadError(apiError(err, 'Could not load the expense.').message); });
    return () => controller.abort();
  }, [expense]);

  const current = detail || expense;
  const fromPettyCash = current?.source === 'petty_cash';
  const payments = detail?.payments || [];
  // An expense paid at once keeps its one payment in step with the form. A bill is paid from "Mark Paid".
  const paidAtOnce = editing ? (payments.length === 1 && payments[0].amount === current.amount) : form.paid;
  const busy = saving || fileBusy || paymentBusy !== 0;
  const modes = options.modes.filter((mode) => mode.active || mode.code === form.paymentMode).filter((mode) => mode.code !== 'petty_cash' || fromPettyCash);
  const categories = offered(options.categories, Number(form.categoryId));
  const vendors = offered(options.vendors, Number(form.vendorId));
  const centers = options.centers.filter((center) => center.open !== false || center.id === Number(form.locationId));
  const batches = batchesOf(options.batches, form.locationId, Number(form.batchId));

  function setField(name, value) {
    setForm((prev) => {
      const next = { ...prev, [name]: value };
      // A batch belongs to a centre: changing the centre drops a batch of another one.
      if (name === 'locationId' && prev.batchId && !options.batches.some((batch) => batch.id === Number(prev.batchId) && batch.locationId === Number(value))) next.batchId = '';
      return next;
    });
    setErrors((prev) => ({ ...prev, [name]: '', form: '' }));
  }

  function submit(event) {
    event.preventDefault();
    if (busy || fromPettyCash) return;
    const found = {};
    if (!form.expenseDate) found.expenseDate = 'Choose the date of the expense.';
    if (!form.categoryId) found.categoryId = 'Choose a category.';
    if (!form.locationId) found.locationId = 'Choose a centre.';
    if (!form.description.trim()) found.description = 'Say what the expense was for.';
    const amount = readAmount(form.amount, 'Amount', EXPENSE_AMOUNT_MAX);
    if (amount.error) found.amount = amount.error;
    const gst = readGst(form.gstAmount, amount.paise);
    if (gst.error) found.gstAmount = gst.error;
    if (!editing && form.paid && !form.paymentMode) found.paymentMode = 'Choose how it was paid.';
    if (!paidAtOnce && !form.dueOn && !(editing && current.status === 'paid')) found.dueOn = 'Choose the day the bill is due.';
    if (!editing && file) {
      const fileError = checkBillFile(file);
      if (fileError) found.bill = fileError;
    }
    setErrors(found);
    if (Object.keys(found).length > 0) return;

    const body = {
      expenseDate: form.expenseDate,
      categoryId: Number(form.categoryId),
      locationId: Number(form.locationId),
      batchId: form.batchId ? Number(form.batchId) : null,
      vendorId: form.vendorId ? Number(form.vendorId) : null,
      description: form.description.trim(),
      amount: amount.paise,
      gstAmount: gst.paise,
      billNumber: form.billNumber.trim() || null,
    };
    if (paidAtOnce) {
      Object.assign(body, { paymentMode: form.paymentMode || null, paidOn: form.paidOn || null, paymentReference: form.paymentReference.trim() || null });
    } else {
      body.dueOn = form.dueOn || null;
    }
    if (!editing) body.paid = Boolean(form.paid);

    submitOnce(async (idempotencyKey) => {
      setSaving(true);
      try {
        let saved = editing ? await updateExpense(expense.id, body, { idempotencyKey }) : await createExpense(body, { idempotencyKey });
        if (!editing && file) {
          try {
            saved = await uploadExpenseBill(saved.id, file);
          } catch (err) {
            showToast('error', 'Bill Not Attached', `The expense was saved, but the bill file was not: ${apiError(err, 'the upload failed.').message} Open the expense to attach it again.`);
          }
        }
        onSaved(saved, !editing);
      } catch (err) {
        setErrors(serverErrors(err, 'Could not save the expense.'));
        throw err;
      } finally {
        setSaving(false);
      }
    });
  }

  async function attach(picked) {
    if (!picked) return;
    const fileError = checkBillFile(picked);
    if (fileError) { setErrors((prev) => ({ ...prev, bill: fileError })); return; }
    setErrors((prev) => ({ ...prev, bill: '' }));
    setFileBusy(true);
    try {
      const updated = await uploadExpenseBill(expense.id, picked);
      setDetail((prev) => ({ ...prev, ...updated }));
      showToast('success', 'Bill Attached', picked.name);
      onChanged?.();
    } catch (err) {
      setErrors((prev) => ({ ...prev, bill: apiError(err, 'Could not upload the bill.').message }));
    } finally {
      setFileBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function detach() {
    const ok = await confirmDialog({ title: 'Remove the bill file?', message: `${current.billName || 'The attached file'} is removed from this expense and deleted.`, confirmLabel: 'Remove File', danger: true });
    if (!ok) return;
    setFileBusy(true);
    try {
      const updated = await removeExpenseBill(expense.id);
      setDetail((prev) => ({ ...prev, ...updated }));
      showToast('success', 'Bill Removed', 'The file is no longer attached.');
      onChanged?.();
    } catch (err) {
      setErrors((prev) => ({ ...prev, bill: apiError(err, 'Could not remove the bill.').message }));
    } finally {
      setFileBusy(false);
    }
  }

  async function takeBack(payment) {
    const ok = await confirmDialog({
      title: 'Take this payment back?',
      message: `The payment of ${formatMoney(payment.amount, { currency: payment.currency })} made on ${fmtExpenseDay(payment.paidOn)} is removed, and that much is owed on the bill again.`,
      confirmLabel: 'Remove Payment',
      danger: true,
    });
    if (!ok) return;
    setPaymentBusy(payment.id);
    try {
      const updated = await removeExpensePayment(expense.id, payment.id);
      setDetail(updated);
      setForm(formOf(updated));
      showToast('success', 'Payment Removed', `${formatMoney(payment.amount, { currency: payment.currency })} is owed again.`);
      onChanged?.();
    } catch (err) {
      showToast('error', 'Could Not Remove', apiError(err, 'Could not remove the payment.').message);
    } finally {
      setPaymentBusy(0);
    }
  }

  const title = editing ? (fromPettyCash ? 'Petty Cash Expense' : 'Edit Expense') : (form.paid ? 'Add Expense' : 'Add Vendor Bill');
  const waiting = editing && !detail && !loadError;

  return (
    <Drawer
      icon="ti-receipt"
      title={title}
      busy={busy}
      onClose={onClose}
      onSubmit={submit}
      testId="expense-drawer"
      footer={fromPettyCash
        ? <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={busy}>Close</button>
        : <Footer busy={saving} onClose={onClose} label={editing ? 'Save Changes' : (form.paid ? 'Add Expense' : 'Add Bill')} disabled={waiting || Boolean(loadError) || fileBusy || paymentBusy !== 0} />}
    >
      {loadError ? <p className="rf-note is-error" role="alert"><Icon className="ti ti-alert" /> <span>{loadError}</span></p> : null}
      {fromPettyCash ? (
        <p className="rf-note"><Icon className="ti ti-info-alt" /> <span>This expense was paid from petty cash. To change or remove it, remove the spend on the Petty Cash tab and record it again. You can still attach its bill here.</span></p>
      ) : null}
      {editing && current.status !== 'paid' ? (
        <dl className="rf-summary" data-testid="expense-balance">
          <div><dt>Paid so far</dt><dd>{formatMoney(current.amountPaid, { currency: current.currency })}</dd></div>
          <div><dt>Balance</dt><dd>{formatMoney(current.balance, { currency: current.currency })}{current.overdue ? <small style={{ color: 'var(--danger)' }}>Overdue since {fmtExpenseDay(current.dueOn)}</small> : null}</dd></div>
        </dl>
      ) : null}

      {!editing ? (
        <div className="exp-seg" role="radiogroup" aria-label="Paid or to pay later">
          <button type="button" role="radio" aria-checked={form.paid} className={form.paid ? 'is-on' : ''} onClick={() => setField('paid', true)} disabled={saving}><Icon className="ti ti-check" /> Already paid</button>
          <button type="button" role="radio" aria-checked={!form.paid} className={!form.paid ? 'is-on' : ''} onClick={() => setField('paid', false)} disabled={saving}><Icon className="ti ti-time" /> Bill to pay later</button>
        </div>
      ) : null}

      <fieldset className="exp-fieldset" disabled={saving || fromPettyCash || waiting}>
        <div className="exp-grid">
          <Field label="Date" required error={errors.expenseDate}>
            <DateInput type="date" className="float-control" value={form.expenseDate} max={options.today || undefined} onChange={(e) => setField('expenseDate', e.target.value)} />
          </Field>
          <Field label="Category" required error={errors.categoryId}>
            <Select className="float-control" value={form.categoryId} onChange={(e) => setField('categoryId', e.target.value)} aria-label="Category" disabled={saving || fromPettyCash}>
              <option value="">Choose a category</option>
              {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
            </Select>
          </Field>
          <Field label="Centre" required error={errors.locationId}>
            <Select className="float-control" value={form.locationId} onChange={(e) => setField('locationId', e.target.value)} aria-label="Centre" disabled={saving || fromPettyCash}>
              <option value="">Choose a centre</option>
              {centers.map((center) => <option key={center.id} value={center.id}>{center.name}</option>)}
            </Select>
          </Field>
          <Field label="Batch" error={errors.batchId} hint="Optional. Tag a cost that belongs to one batch.">
            <Select className="float-control" value={form.batchId} onChange={(e) => setField('batchId', e.target.value)} aria-label="Batch" disabled={saving || fromPettyCash}>
              <option value="">No batch</option>
              {batches.map((batch) => <option key={batch.id} value={batch.id}>{batch.name}</option>)}
            </Select>
          </Field>
        </div>
        <Field label="Vendor" error={errors.vendorId} hint="Optional. Vendors are managed on the Vendors and Bills tab.">
          <Select className="float-control" value={form.vendorId} onChange={(e) => setField('vendorId', e.target.value)} aria-label="Vendor" disabled={saving || fromPettyCash}>
            <option value="">No vendor</option>
            {vendors.map((vendor) => <option key={vendor.id} value={vendor.id}>{vendor.name}</option>)}
          </Select>
        </Field>
        <Field label="Description" required error={errors.description}>
          <input type="text" className="float-control" value={form.description} maxLength={DESCRIPTION_MAX} onChange={(e) => setField('description', e.target.value)} placeholder="What was it for?" />
        </Field>
        <div className="exp-grid">
          <Field label={`Amount (${currencySymbol()}), GST included`} required error={errors.amount}>
            <input type="text" inputMode="decimal" className="float-control" value={form.amount} onChange={(e) => setField('amount', e.target.value)} placeholder="0.00" />
          </Field>
          <Field label={`Of which GST (${currencySymbol()})`} error={errors.gstAmount} hint="Optional. Leave empty when there is no GST.">
            <input type="text" inputMode="decimal" className="float-control" value={form.gstAmount} onChange={(e) => setField('gstAmount', e.target.value)} placeholder="0.00" />
          </Field>
          <Field label="Bill number" error={errors.billNumber}>
            <input type="text" className="float-control" value={form.billNumber} maxLength={BILL_NUMBER_MAX} onChange={(e) => setField('billNumber', e.target.value)} />
          </Field>
          {paidAtOnce ? (
            <Field label="Payment mode" required={!editing} error={errors.paymentMode}>
              <Select className="float-control" value={form.paymentMode} onChange={(e) => setField('paymentMode', e.target.value)} aria-label="Payment mode" disabled={saving || fromPettyCash}>
                <option value="">Choose a mode</option>
                {modes.map((mode) => <option key={mode.code} value={mode.code}>{mode.label}</option>)}
              </Select>
            </Field>
          ) : (
            <Field label="Due on" required={!(editing && current.status === 'paid')} error={errors.dueOn}>
              <DateInput type="date" className="float-control" value={form.dueOn} onChange={(e) => setField('dueOn', e.target.value)} />
            </Field>
          )}
          {paidAtOnce ? (
            <>
              <Field label="Paid on" error={errors.paidOn} hint="Empty means the date of the expense.">
                <DateInput type="date" className="float-control" value={form.paidOn} max={options.today || undefined} onChange={(e) => setField('paidOn', e.target.value)} />
              </Field>
              <Field label="Reference number" error={errors.paymentReference}>
                <input type="text" className="float-control" value={form.paymentReference} maxLength={REFERENCE_MAX} onChange={(e) => setField('paymentReference', e.target.value)} placeholder="UTR, cheque no." />
              </Field>
            </>
          ) : null}
        </div>
      </fieldset>

      <div className="exp-bill" data-testid="expense-bill">
        <h5>Bill attachment</h5>
        {editing && current.billUrl ? (
          <p className="exp-bill-file">
            <a href={current.billUrl} target="_blank" rel="noreferrer"><Icon className="ti ti-clip" /> {current.billName || 'Open the bill'}</a>
            <button type="button" className="legacy-btn legacy-btn-default" onClick={() => fileRef.current?.click()} disabled={busy}>{fileBusy ? 'Working…' : 'Replace'}</button>
            <button type="button" className="legacy-btn legacy-btn-default" onClick={detach} disabled={busy}><Icon className="ti ti-trash" /> Remove</button>
          </p>
        ) : null}
        {editing && !current.billUrl ? (
          <p className="exp-bill-file">
            <span className="rf-readonly">No file attached.</span>
            <button type="button" className="legacy-btn legacy-btn-default" onClick={() => fileRef.current?.click()} disabled={busy || waiting}><Icon className="ti ti-upload" /> {fileBusy ? 'Uploading…' : 'Attach a File'}</button>
          </p>
        ) : null}
        {!editing ? (
          <p className="exp-bill-file">
            {file ? <span><Icon className="ti ti-clip" /> {file.name}</span> : <span className="rf-readonly">No file chosen.</span>}
            <button type="button" className="legacy-btn legacy-btn-default" onClick={() => fileRef.current?.click()} disabled={saving}><Icon className="ti ti-upload" /> {file ? 'Choose Another' : 'Choose a File'}</button>
            {file ? <button type="button" className="legacy-btn legacy-btn-default" onClick={() => { setFile(null); if (fileRef.current) fileRef.current.value = ''; }} disabled={saving}>Clear</button> : null}
          </p>
        ) : null}
        <input
          ref={fileRef}
          type="file"
          accept={BILL_FILE_ACCEPT}
          hidden
          style={{ display: 'none' }}
          data-testid="expense-bill-input"
          onChange={(e) => {
            const picked = e.target.files?.[0] || null;
            if (editing) attach(picked);
            else { setFile(picked); setErrors((prev) => ({ ...prev, bill: checkBillFile(picked) })); }
          }}
        />
        {errors.bill ? <span className="co-field-error">{errors.bill}</span> : <span className="rf-count" style={{ alignSelf: 'flex-start' }}>A PDF or an image, at most 10 MB.</span>}
      </div>

      {editing && payments.length > 0 && !paidAtOnce ? (
        <div className="exp-bill" data-testid="expense-payments">
          <h5>Payments made</h5>
          <table className="exp-mini-table">
            <tbody>
              {payments.map((payment) => (
                <tr key={payment.id}>
                  <td>{fmtExpenseDay(payment.paidOn)}<small>{payment.modeLabel}{payment.reference ? ` · ${payment.reference}` : ''}{payment.note ? ` · ${payment.note}` : ''}</small></td>
                  <td className="crp-num">{formatMoney(payment.amount, { currency: payment.currency })}</td>
                  <td className="crp-num">
                    <ActionMenu label="Payment actions" busy={paymentBusy === payment.id} items={[!fromPettyCash && { icon: 'ti-back-left', label: 'Take Back', danger: true, disabled: busy, onClick: () => takeBack(payment) }]} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {errors.form ? <p className="rf-note is-error" role="alert"><Icon className="ti ti-alert" /> <span>{errors.form}</span></p> : null}
    </Drawer>
  );
}

// ── Mark a bill paid ─────────────────────────────────────────────────────────

export function PayExpenseDrawer({ expense, options, onClose, onPaid }) {
  const [form, setForm] = useState({ amount: paiseToRupeesInput(expense.balance, { currency: expense.currency }), paidOn: options.today, mode: '', reference: '', note: '' });
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const submitOnce = useSubmitOnce();
  const modes = options.modes.filter((mode) => mode.active && mode.code !== 'petty_cash');

  function setField(name, value) {
    setForm((prev) => ({ ...prev, [name]: value }));
    setErrors((prev) => ({ ...prev, [name]: '', form: '' }));
  }

  const typed = rupeesToPaise(form.amount);
  const left = typed !== null && typed > 0 && typed <= expense.balance ? expense.balance - typed : null;

  function submit(event) {
    event.preventDefault();
    if (saving) return;
    const found = {};
    const amount = readAmount(form.amount, 'Amount', expense.balance);
    if (amount.error) found.amount = amount.paise === undefined && rupeesToPaise(form.amount) > expense.balance ? `Only ${formatMoney(expense.balance, { currency: expense.currency })} is owed on this bill.` : amount.error;
    if (!form.paidOn) found.paidOn = 'Choose the day it was paid.';
    if (!form.mode) found.mode = 'Choose how it was paid.';
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    submitOnce(async (idempotencyKey) => {
      setSaving(true);
      try {
        const updated = await payExpense(expense.id, { amount: amount.paise, paidOn: form.paidOn, mode: form.mode, reference: form.reference.trim() || null, note: form.note.trim() || null }, { idempotencyKey });
        onPaid(updated, amount.paise);
      } catch (err) {
        setErrors(serverErrors(err, 'Could not record the payment.'));
        throw err;
      } finally {
        setSaving(false);
      }
    });
  }

  return (
    <Drawer icon="ti-wallet" title="Mark Paid" busy={saving} onClose={onClose} onSubmit={submit} testId="expense-pay-drawer" footer={<Footer busy={saving} onClose={onClose} label="Record Payment" busyLabel="Recording…" />}>
      <dl className="rf-summary">
        <div className="is-wide"><dt>Bill</dt><dd>{expense.description}<small>{[expense.vendor?.name, expense.category?.name, expense.center?.name].filter(Boolean).join(' · ')}</small></dd></div>
        <div><dt>Bill amount</dt><dd>{formatMoney(expense.amount, { currency: expense.currency })}<small>Paid so far {formatMoney(expense.amountPaid, { currency: expense.currency })}</small></dd></div>
        <div><dt>Balance</dt><dd className="rf-amount">{formatMoney(expense.balance, { currency: expense.currency })}</dd></div>
        <div><dt>Due on</dt><dd style={expense.overdue ? { color: 'var(--danger)' } : undefined}>{fmtExpenseDay(expense.dueOn) || 'Not set'}{expense.overdue ? <small>Overdue</small> : null}</dd></div>
        {expense.billNumber ? <div><dt>Bill number</dt><dd className="is-mono">{expense.billNumber}</dd></div> : null}
      </dl>
      <div className="exp-grid">
        <Field label={`Amount paid (${currencySymbol()})`} required error={errors.amount} hint={left === null ? 'Pay all of the balance, or a part of it.' : (left === 0 ? 'This pays the bill in full.' : `A part payment. ${formatMoney(left)} will still be owed.`)}>
          <input type="text" inputMode="decimal" className="float-control" value={form.amount} disabled={saving} onChange={(e) => setField('amount', e.target.value)} />
        </Field>
        <Field label="Paid on" required error={errors.paidOn}>
          <DateInput type="date" className="float-control" value={form.paidOn} max={options.today || undefined} disabled={saving} onChange={(e) => setField('paidOn', e.target.value)} />
        </Field>
        <Field label="Payment mode" required error={errors.mode}>
          <Select className="float-control" value={form.mode} onChange={(e) => setField('mode', e.target.value)} aria-label="Payment mode" disabled={saving}>
            <option value="">Choose a mode</option>
            {modes.map((mode) => <option key={mode.code} value={mode.code}>{mode.label}</option>)}
          </Select>
        </Field>
        <Field label="Reference number" error={errors.reference}>
          <input type="text" className="float-control" value={form.reference} maxLength={REFERENCE_MAX} disabled={saving} onChange={(e) => setField('reference', e.target.value)} placeholder="UTR, cheque no." />
        </Field>
      </div>
      <Field label="Note" error={errors.note}>
        <input type="text" className="float-control" value={form.note} maxLength={NOTE_MAX} disabled={saving} onChange={(e) => setField('note', e.target.value)} />
      </Field>
      {errors.form ? <p className="rf-note is-error" role="alert"><Icon className="ti ti-alert" /> <span>{errors.form}</span></p> : null}
    </Drawer>
  );
}

// ── A vendor ─────────────────────────────────────────────────────────────────

export function VendorDrawer({ vendor, onClose, onSaved }) {
  const [form, setForm] = useState({ name: vendor?.name || '', gstin: vendor?.gstin || '', countryCode: phoneOf(vendor, 'phone')?.countryCode || '', phone: vendor?.phone || '', paymentNote: vendor?.paymentNote || '', active: vendor ? vendor.active !== false : true });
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
    const found = {};
    const gstin = form.gstin.trim().toUpperCase();
    if (form.name.trim().length < 2) found.name = 'Enter the vendor\'s name.';
    if (gstin && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstin)) found.gstin = 'Enter a valid 15-character GSTIN, or leave it empty.';
    // A vendor's phone may be a landline, so it is not checked as a mobile: the API checks its length.
    const phoneDigits = form.phone.replace(/\D+/g, '');
    if (phoneDigits && (phoneDigits.length < 6 || phoneDigits.length > 15)) found.phone = 'Enter a phone number of 6 to 15 digits, without the country code.';
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    submitOnce(async (idempotencyKey) => {
      setSaving(true);
      try {
        onSaved(await saveVendor(vendor?.id, { name: form.name.trim(), gstin: gstin || null, ...phonePayload(form.countryCode, form.phone, 'phone'), paymentNote: form.paymentNote.trim() || null, active: form.active }, { idempotencyKey }), !vendor);
      } catch (err) {
        setErrors(serverErrors(err, 'Could not save the vendor.'));
        throw err;
      } finally {
        setSaving(false);
      }
    });
  }

  return (
    <Drawer icon="ti-truck" title={vendor ? 'Edit Vendor' : 'Add Vendor'} busy={saving} onClose={onClose} onSubmit={submit} testId="vendor-drawer" footer={<Footer busy={saving} onClose={onClose} label={vendor ? 'Save Changes' : 'Add Vendor'} />}>
      <Field label="Vendor name" required error={errors.name}>
        <input type="text" className="float-control" value={form.name} maxLength={VENDOR_NAME_MAX} disabled={saving} onChange={(e) => setField('name', e.target.value)} />
      </Field>
      <div className="exp-grid">
        <Field label="GSTIN" error={errors.gstin}>
          <input type="text" className="float-control" value={form.gstin} maxLength={15} disabled={saving} onChange={(e) => setField('gstin', e.target.value.toUpperCase())} placeholder="32ABCDE1234F1Z5" />
        </Field>
        <Field label="Phone" error={errors.phone || errors[codeKey('phone')]}>
          <PhoneField
            countryCode={form.countryCode}
            number={form.phone}
            disabled={saving}
            invalid={Boolean(errors.phone || errors[codeKey('phone')])}
            placeholder="Phone number"
            onChange={({ countryCode, number }) => {
              setForm((prev) => ({ ...prev, countryCode, phone: number }));
              setErrors((prev) => ({ ...prev, phone: '', [codeKey('phone')]: '', form: '' }));
            }}
          />
        </Field>
      </div>
      <Field label="Bank or UPI details" error={errors.paymentNote} hint="A note for whoever pays the vendor. It is not used to send money.">
        <textarea className="float-control" value={form.paymentNote} maxLength={VENDOR_NOTE_MAX} disabled={saving} onChange={(e) => setField('paymentNote', e.target.value)} />
      </Field>
      <label className="rf-toggle exp-toggle"><input type="checkbox" checked={form.active} disabled={saving} onChange={(e) => setField('active', e.target.checked)} /> Active. A vendor that is switched off keeps its bills but is not offered for new ones.</label>
      {errors.form ? <p className="rf-note is-error" role="alert"><Icon className="ti ti-alert" /> <span>{errors.form}</span></p> : null}
    </Drawer>
  );
}

// ── A category ───────────────────────────────────────────────────────────────

export function CategoryDrawer({ category, onClose, onSaved }) {
  const [form, setForm] = useState({ name: category?.name || '', active: category ? category.active !== false : true });
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const submitOnce = useSubmitOnce();
  const locked = Boolean(category?.isSystem);

  function submit(event) {
    event.preventDefault();
    if (saving || locked) return;
    if (form.name.trim().length < 2) { setErrors({ name: 'Enter a name for the category.' }); return; }
    submitOnce(async (idempotencyKey) => {
      setSaving(true);
      try {
        onSaved(await saveCategory(category?.id, { name: form.name.trim(), active: form.active }, { idempotencyKey }), !category);
      } catch (err) {
        setErrors(serverErrors(err, 'Could not save the category.'));
        throw err;
      } finally {
        setSaving(false);
      }
    });
  }

  return (
    <Drawer
      icon="ti-tag"
      title={category ? 'Edit Category' : 'Add Category'}
      busy={saving}
      onClose={onClose}
      onSubmit={submit}
      testId="category-drawer"
      footer={locked ? <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose}>Close</button> : <Footer busy={saving} onClose={onClose} label={category ? 'Save Changes' : 'Add Category'} />}
    >
      {locked ? <p className="rf-note"><Icon className="ti ti-lock" /> <span>This category is built in and cannot be renamed, switched off or deleted. Payroll is recorded under it.</span></p> : null}
      <Field label="Category name" required error={errors.name}>
        <input type="text" className="float-control" value={form.name} maxLength={CATEGORY_NAME_MAX} disabled={saving || locked} onChange={(e) => { setForm((prev) => ({ ...prev, name: e.target.value })); setErrors({}); }} />
      </Field>
      <label className="rf-toggle exp-toggle"><input type="checkbox" checked={form.active} disabled={saving || locked} onChange={(e) => { setForm((prev) => ({ ...prev, active: e.target.checked })); setErrors({}); }} /> Active. A category that is switched off stays on its old expenses but is not offered for new ones.</label>
      {errors.form ? <p className="rf-note is-error" role="alert"><Icon className="ti ti-alert" /> <span>{errors.form}</span></p> : null}
    </Drawer>
  );
}

// ── Petty cash: a top-up or a spend ──────────────────────────────────────────

/** `type` is 'TOPUP' or 'SPEND'; `float` the centre's row of the petty cash list. */
export function PettyCashDrawer({ type, float, options, onClose, onSaved }) {
  const spend = type === 'SPEND';
  const [form, setForm] = useState({ entryDate: options.today, amount: '', description: '', reference: '', categoryId: '', batchId: '', vendorId: '', gstAmount: '', billNumber: '' });
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const submitOnce = useSubmitOnce();
  const categories = offered(options.categories);
  const vendors = offered(options.vendors);
  const batches = useMemo(() => batchesOf(options.batches, float.locationId), [options.batches, float.locationId]);

  function setField(name, value) {
    setForm((prev) => ({ ...prev, [name]: value }));
    setErrors((prev) => ({ ...prev, [name]: '', form: '' }));
  }

  const typed = rupeesToPaise(form.amount);
  const after = typed !== null && typed > 0 ? float.balance + (spend ? -typed : typed) : null;

  function submit(event) {
    event.preventDefault();
    if (saving) return;
    const found = {};
    const amount = readAmount(form.amount, 'Amount', PETTY_CASH_AMOUNT_MAX);
    if (amount.error) found.amount = amount.error;
    else if (spend && amount.paise > float.balance) found.amount = `The float has only ${formatMoney(float.balance, { currency: float.currency })}. Top it up first.`;
    if (!form.entryDate) found.entryDate = 'Choose the date.';
    if (spend && !form.description.trim()) found.description = 'Say what the cash was spent on.';
    if (spend && !form.categoryId) found.categoryId = 'Choose a category for the spend.';
    const gst = spend ? readGst(form.gstAmount, amount.paise) : { paise: 0 };
    if (gst.error) found.gstAmount = gst.error;
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    const body = { type, locationId: float.locationId, entryDate: form.entryDate, amount: amount.paise, description: form.description.trim() || null, reference: form.reference.trim() || null };
    if (spend) Object.assign(body, { categoryId: Number(form.categoryId), batchId: form.batchId ? Number(form.batchId) : null, vendorId: form.vendorId ? Number(form.vendorId) : null, gstAmount: gst.paise, billNumber: form.billNumber.trim() || null });
    submitOnce(async (idempotencyKey) => {
      setSaving(true);
      try {
        onSaved(await addPettyCashEntry(body, { idempotencyKey }), type);
      } catch (err) {
        const failure = apiError(err, 'Could not record the entry.');
        if (failure.code === 'petty_cash_insufficient') setErrors({ amount: failure.message });
        else setErrors(serverErrors(err, 'Could not record the entry.'));
        throw err;
      } finally {
        setSaving(false);
      }
    });
  }

  return (
    <Drawer icon={spend ? 'ti-shopping-cart' : 'ti-plus'} title={spend ? 'Record a Spend' : 'Top Up Petty Cash'} busy={saving} onClose={onClose} onSubmit={submit} testId="petty-cash-drawer" footer={<Footer busy={saving} onClose={onClose} label={spend ? 'Record Spend' : 'Add Top-Up'} busyLabel="Recording…" />}>
      <dl className="rf-summary">
        <div><dt>Centre</dt><dd>{float.name}</dd></div>
        <div><dt>Cash in hand</dt><dd className="rf-amount">{formatMoney(float.balance, { currency: float.currency })}{after !== null ? <small style={after < 0 ? { color: 'var(--danger)' } : undefined}>After this entry: {formatMoney(after)}</small> : null}</dd></div>
      </dl>
      <div className="exp-grid">
        <Field label="Date" required error={errors.entryDate}>
          <DateInput type="date" className="float-control" value={form.entryDate} max={options.today || undefined} disabled={saving} onChange={(e) => setField('entryDate', e.target.value)} />
        </Field>
        <Field label={`${spend ? 'Amount spent' : 'Amount added'} (${currencySymbol()})`} required error={errors.amount}>
          <input type="text" inputMode="decimal" className="float-control" value={form.amount} disabled={saving} onChange={(e) => setField('amount', e.target.value)} placeholder="0.00" />
        </Field>
      </div>
      <Field label={spend ? 'What was it spent on?' : 'Where did the cash come from?'} required={spend} error={errors.description}>
        <input type="text" className="float-control" value={form.description} maxLength={DESCRIPTION_MAX} disabled={saving} onChange={(e) => setField('description', e.target.value)} placeholder={spend ? 'Tea and snacks' : 'Cash from the bank'} />
      </Field>
      {spend ? (
        <>
          <div className="exp-grid">
            <Field label="Category" required error={errors.categoryId}>
              <Select className="float-control" value={form.categoryId} onChange={(e) => setField('categoryId', e.target.value)} aria-label="Category" disabled={saving}>
                <option value="">Choose a category</option>
                {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
              </Select>
            </Field>
            <Field label="Batch" error={errors.batchId}>
              <Select className="float-control" value={form.batchId} onChange={(e) => setField('batchId', e.target.value)} aria-label="Batch" disabled={saving}>
                <option value="">No batch</option>
                {batches.map((batch) => <option key={batch.id} value={batch.id}>{batch.name}</option>)}
              </Select>
            </Field>
            <Field label="Vendor" error={errors.vendorId}>
              <Select className="float-control" value={form.vendorId} onChange={(e) => setField('vendorId', e.target.value)} aria-label="Vendor" disabled={saving}>
                <option value="">No vendor</option>
                {vendors.map((vendor) => <option key={vendor.id} value={vendor.id}>{vendor.name}</option>)}
              </Select>
            </Field>
            <Field label={`Of which GST (${currencySymbol()})`} error={errors.gstAmount}>
              <input type="text" inputMode="decimal" className="float-control" value={form.gstAmount} disabled={saving} onChange={(e) => setField('gstAmount', e.target.value)} placeholder="0.00" />
            </Field>
          </div>
          <Field label="Bill number" error={errors.billNumber}>
            <input type="text" className="float-control" value={form.billNumber} maxLength={BILL_NUMBER_MAX} disabled={saving} onChange={(e) => setField('billNumber', e.target.value)} />
          </Field>
          <p className="rf-note"><Icon className="ti ti-info-alt" /> <span>The spend is also listed as a paid expense in its category, so it counts in the profit view.</span></p>
        </>
      ) : (
        <Field label="Reference number" error={errors.reference}>
          <input type="text" className="float-control" value={form.reference} maxLength={REFERENCE_MAX} disabled={saving} onChange={(e) => setField('reference', e.target.value)} placeholder="Cheque or withdrawal slip no." />
        </Field>
      )}
      {errors.form ? <p className="rf-note is-error" role="alert"><Icon className="ti ti-alert" /> <span>{errors.form}</span></p> : null}
    </Drawer>
  );
}
