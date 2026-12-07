import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from './Icon';
import Select from './Select';
import { confirmDialog } from './DialogHost';
import { apiError, apiFieldErrors } from '../lib/api';
import useSubmitOnce from '../lib/useSubmitOnce';
import { currencySymbol, formatMoney, paiseToDecimal, paiseToRupeesInput, rupeesInputError, rupeesToPaise } from '../lib/money';
import { formatInstitute } from '../lib/instituteTime';
import {
  PAYMENT_METHODS, PAYOUT_NOTE_MAX, REFERENCE_MAX, addInstructorBankAccount, approvePayout, bankStatusMeta, deleteInstructorBankAccount,
  getInstructorBankAccount, initiatePayout, payoutStatusMeta, rejectPayout, verifyInstructorBankAccount,
} from '../lib/instructorPayoutsApi';
import './RefundPanels.css';

// The side drawers of the instructor payout workflow (src/lib/instructorPayoutsApi.js):
//
//   InstructorBankDrawer   an instructor's bank account: add it, verify it with a penny
//                          drop, delete it (it is never edited)
//   PayoutInitiateDrawer   initiate a payout of all or part of the balance due
//   PayoutDecisionDrawer   a designated approver approves it (paid through RazorpayX, or
//                          recorded as already paid) or rejects it
//
// They share the look of the refund drawers (RefundPanels.css).

export function fmtPayoutMoment(epoch) {
  if (!epoch) return '—';
  return formatInstitute(epoch) || '—';
}

export function PayoutStatusPill({ status }) {
  const meta = payoutStatusMeta(status);
  return <span className={`rf-pill is-${meta.tone}`}><Icon className={`ti ${meta.icon}`} /> {meta.label}</span>;
}

export function BankStatusPill({ status }) {
  const meta = bankStatusMeta(status);
  return <span className={`rf-pill is-${meta.tone}`}><Icon className={`ti ${meta.icon}`} /> {meta.label}</span>;
}

/** Why a payout cannot be initiated for an instructor row of the payouts list now, or '' when it can. */
export function payoutBlocker(instructor) {
  if (!instructor) return '';
  if (instructor.payoutRequest) return `Payout #${instructor.payoutRequest.id} is already ${instructor.payoutRequest.status === 'processing' ? 'being paid' : 'waiting for approval'}`;
  if (!(instructor.balanceDue > 0)) return 'Nothing is due to this instructor';
  if (instructor.bankAccount === null) return 'No bank account: add one in Instructor Portfolio';
  if (instructor.bankAccount && instructor.bankAccount.status !== 'verified') return 'The bank account is not verified: run the penny drop in Instructor Portfolio';
  return '';
}

function Drawer({ icon, title, label, busy, onClose, onSubmit, footer, children }) {
  const Body = onSubmit ? 'form' : 'div';
  return (
    <div className="legacy-modal-backdrop is-drawer active rf-drawer" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
      <div className="legacy-modal-dialog" role="dialog" aria-modal="true" aria-label={label}>
        <div className="legacy-modal-header">
          <h3><Icon className={`ti ${icon}`} /> {title}</h3>
          <button type="button" className="legacy-modal-close" onClick={onClose} disabled={busy} aria-label="Close"><Icon className="ti ti-close" /></button>
        </div>
        <Body className="form-modal rf-drawer-body" {...(onSubmit ? { onSubmit, noValidate: true } : {})}>
          <div className="legacy-modal-body">{children}</div>
          <div className="legacy-modal-footer">{footer}</div>
        </Body>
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

function BankSummary({ bank }) {
  return (
    <dl className="rf-summary" data-testid="bank-account-summary">
      <div><dt>Account holder</dt><dd>{bank.accountHolderName}</dd></div>
      <div><dt>Account number</dt><dd className="is-mono">{bank.accountNumberMasked || `••••••${bank.accountLast4}`}</dd></div>
      <div><dt>IFSC</dt><dd className="is-mono">{bank.ifsc}{bank.bankName ? <small>{bank.bankName}</small> : null}</dd></div>
      <div><dt>Status</dt><dd><BankStatusPill status={bank.status} />{bank.verifiedAt ? <small>on {fmtPayoutMoment(bank.verifiedAt)}</small> : null}</dd></div>
      {bank.registeredName ? <div className="is-wide"><dt>Name at the bank</dt><dd>{bank.registeredName}{bank.nameMatchScore ? <small>Name match: {bank.nameMatchScore}%</small> : null}</dd></div> : null}
    </dl>
  );
}

// ── An instructor's bank account ─────────────────────────────────────────────

const EMPTY_BANK = { accountHolderName: '', accountNumber: '', confirmAccountNumber: '', ifsc: '' };

export function InstructorBankDrawer({ instructor, canEdit, onClose, onChanged, showToast }) {
  const [state, setState] = useState(null); // { bankAccount, gateway }
  const [loadError, setLoadError] = useState('');
  const [form, setForm] = useState({ ...EMPTY_BANK, accountHolderName: instructor.name || '' });
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(''); // 'add' | 'verify' | 'delete'
  const [notice, setNotice] = useState(null); // { tone, text }

  const load = useCallback((signal) => {
    setLoadError('');
    return getInstructorBankAccount(instructor.id, { signal })
      .then(setState)
      .catch((err) => { if (!signal?.aborted) setLoadError(apiError(err, 'Could not load the bank account.').message); });
  }, [instructor.id]);

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const bank = state?.bankAccount || null;
  const gateway = state?.gateway || null;
  const working = busy !== '';

  function setField(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
    setErrors((current) => ({ ...current, [name]: '', form: '' }));
  }

  function accept(result) {
    setState(result);
    onChanged?.(result.bankAccount);
  }

  async function add(event) {
    event.preventDefault();
    if (working) return;
    const number = form.accountNumber.replace(/\s+/g, '');
    const found = {};
    if (form.accountHolderName.trim().length < 3) found.accountHolderName = 'Enter the name as the bank has it.';
    if (!/^[A-Za-z0-9]{5,35}$/.test(number)) found.accountNumber = 'Enter the bank account number (5 to 35 letters and digits).';
    if (form.confirmAccountNumber.replace(/\s+/g, '') !== number) found.confirmAccountNumber = 'The two account numbers are not the same.';
    if (!/^[A-Za-z]{4}0[A-Za-z0-9]{6}$/.test(form.ifsc.trim())) found.ifsc = 'Enter the 11-character IFSC, such as HDFC0001234.';
    setErrors(found);
    if (Object.keys(found).length) return;
    setBusy('add');
    setNotice(null);
    try {
      accept(await addInstructorBankAccount(instructor.id, { accountHolderName: form.accountHolderName.trim(), accountNumber: number, confirmAccountNumber: number, ifsc: form.ifsc.trim().toUpperCase() }));
      setForm({ ...EMPTY_BANK, accountHolderName: instructor.name || '' });
      setNotice({ tone: 'info', text: 'Bank account saved. Verify it with a penny drop before a payout can be initiated.' });
      showToast?.('success', 'Bank Account Added', `${instructor.name} · verify it with a penny drop next`);
    } catch (err) {
      const failure = apiError(err, 'Could not save the bank account.');
      const fields = apiFieldErrors(err);
      setErrors(Object.keys(fields).length ? fields : { form: failure.message });
      if (failure.code === 'bank_account_exists') load();
    } finally {
      setBusy('');
    }
  }

  async function verify() {
    if (working || !bank) return;
    if (bank.status !== 'verifying') {
      const ok = await confirmDialog({
        title: 'Run a penny drop?',
        message: `${gateway?.label || 'The gateway'} sends a token deposit (one unit of the account's currency) to the account ending ${bank.accountLast4} to confirm it exists and whose it is. The deposit and the gateway's fee are charged to your account each time.`,
        confirmLabel: 'Send Deposit & Verify',
      });
      if (!ok) return;
    }
    setBusy('verify');
    setNotice(null);
    try {
      const result = await verifyInstructorBankAccount(instructor.id);
      accept(result);
      const status = result.bankAccount.status;
      if (status === 'verified') {
        setNotice({ tone: 'good', text: `Verified. The bank holds this account in the name of ${result.bankAccount.registeredName || 'the account holder'}.` });
        showToast?.('success', 'Bank Account Verified', `${instructor.name} · account ending ${result.bankAccount.accountLast4}`);
      } else if (status === 'verifying') {
        setNotice({ tone: 'info', text: 'The penny drop is on its way. Check again in a minute.' });
      } else {
        setNotice({ tone: 'error', text: result.bankAccount.verificationError || 'The penny drop failed.' });
      }
    } catch (err) {
      setNotice({ tone: 'error', text: apiError(err, 'Could not run the penny drop.').message });
      load();
    } finally {
      setBusy('');
    }
  }

  async function remove() {
    if (working || !bank) return;
    const ok = await confirmDialog({
      title: 'Delete this bank account?',
      message: `The account ending ${bank.accountLast4} is removed from ${instructor.name}. A bank account cannot be edited, so this is how it is changed: add the new one afterwards and verify it again. No payout can be initiated until then.`,
      confirmLabel: 'Delete Bank Account',
      danger: true,
    });
    if (!ok) return;
    setBusy('delete');
    setNotice(null);
    try {
      accept(await deleteInstructorBankAccount(instructor.id));
      showToast?.('success', 'Bank Account Deleted', `${instructor.name} has no bank account now`);
    } catch (err) {
      setNotice({ tone: 'error', text: apiError(err, 'Could not delete the bank account.').message });
    } finally {
      setBusy('');
    }
  }

  const adding = state && !bank && canEdit;

  return (
    <Drawer icon="ti-wallet" title="Bank Account" label="Instructor bank account" busy={working} onClose={onClose} onSubmit={adding ? add : undefined}
      footer={(
        <>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={working}>{adding ? 'Cancel' : 'Close'}</button>
          {adding ? <button type="submit" className="legacy-btn legacy-btn-success" disabled={working} data-testid="bank-account-save"><Icon className="ti ti-check" /> {busy === 'add' ? 'Saving…' : 'Save Bank Account'}</button> : null}
        </>
      )}>
      <div>
        <p className="rf-section-title">{instructor.name}</p>
        <p className="field-static-label" style={{ margin: '6px 0 0' }}>
          Payouts to this instructor are paid into this account. It has to be verified by a penny drop first, and it cannot be edited: to change it, delete it and add the new one.
        </p>
      </div>

      {loadError ? <p className="rf-note is-error" role="alert"><Icon className="ti ti-alert" /> <span>{loadError}</span></p> : null}
      {!state && !loadError ? <p className="field-static-label">Loading…</p> : null}
      {notice ? <p className={`rf-note${notice.tone === 'info' ? '' : ` is-${notice.tone}`}`} role="status"><Icon className={`ti ${notice.tone === 'good' ? 'ti-check' : notice.tone === 'error' ? 'ti-alert' : 'ti-info-alt'}`} /> <span>{notice.text}</span></p> : null}

      {bank ? (
        <>
          <BankSummary bank={bank} />
          {bank.status === 'failed' && bank.verificationError && !notice ? <p className="rf-note is-error"><Icon className="ti ti-alert" /> <span>{bank.verificationError} Delete this account and add the correct one, or try the penny drop again.</span></p> : null}
          {bank.status !== 'verified' && gateway && !gateway.configured ? (
            <p className="rf-note is-warning"><Icon className="ti ti-alert" /> <span>{gateway.label} is not set up, so a penny drop cannot be run. Enter the Razorpay keys and the RazorpayX account number under <Link to="/settings">Settings → Payments</Link>.</span></p>
          ) : null}
          {canEdit ? (
            <div className="rf-row-actions" style={{ justifyContent: 'flex-start', display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {bank.status !== 'verified' ? (
                <button type="button" className="legacy-btn legacy-btn-success" onClick={verify} disabled={working || !gateway?.configured} data-testid="bank-account-verify">
                  <Icon className={`ti ${busy === 'verify' ? 'ti-reload co-spin' : 'ti-check'}`} />{' '}
                  {busy === 'verify' ? 'Asking the bank…' : (bank.status === 'verifying' ? 'Check Penny Drop' : (bank.status === 'failed' ? 'Try Penny Drop Again' : 'Verify with Penny Drop'))}
                </button>
              ) : null}
              <button type="button" className="legacy-btn legacy-btn-default" onClick={remove} disabled={working} data-testid="bank-account-delete"><Icon className="ti ti-trash" /> {busy === 'delete' ? 'Deleting…' : 'Delete Bank Account'}</button>
            </div>
          ) : <p className="rf-note"><Icon className="ti ti-lock" /> <span>You can see the bank account. Adding, verifying or deleting it needs permission to edit instructors.</span></p>}
        </>
      ) : null}

      {state && !bank && !canEdit ? <p className="rf-note is-warning"><Icon className="ti ti-info-alt" /> <span>No bank account is on record, so no payout can be initiated. Adding one needs permission to edit instructors.</span></p> : null}

      {adding ? (
        <>
          <p className="rf-note is-warning"><Icon className="ti ti-info-alt" /> <span>Check every digit: once saved, the account cannot be edited, only deleted and added again.</span></p>
          <Field label="Account Holder Name" required error={errors.accountHolderName} hint="As printed on the passbook or cheque.">
            <input type="text" className="float-control" maxLength={120} value={form.accountHolderName} disabled={working} onChange={(event) => setField('accountHolderName', event.target.value)} autoComplete="off" />
          </Field>
          <Field label="Account Number" required error={errors.accountNumber}>
            <input type="password" className="float-control" maxLength={45} inputMode="numeric" value={form.accountNumber} disabled={working} onChange={(event) => setField('accountNumber', event.target.value)} autoComplete="off" aria-label="Account number" />
          </Field>
          <Field label="Confirm Account Number" required error={errors.confirmAccountNumber} hint="Type it again; it is shown here so you can compare.">
            <input type="text" className="float-control" maxLength={45} inputMode="numeric" value={form.confirmAccountNumber} disabled={working} onChange={(event) => setField('confirmAccountNumber', event.target.value)} onPaste={(event) => event.preventDefault()} autoComplete="off" aria-label="Confirm account number" />
          </Field>
          <Field label="IFSC" required error={errors.ifsc} hint="11 characters, such as HDFC0001234.">
            <input type="text" className="float-control" maxLength={11} value={form.ifsc} disabled={working} onChange={(event) => setField('ifsc', event.target.value.toUpperCase())} autoComplete="off" style={{ textTransform: 'uppercase' }} />
          </Field>
          {errors.form ? <p className="rf-note is-error" role="alert"><Icon className="ti ti-alert" /> <span>{errors.form}</span></p> : null}
        </>
      ) : null}
    </Drawer>
  );
}

// ── Initiate a payout ────────────────────────────────────────────────────────

/** `instructor` is { id, name, balanceDue }. `onInitiated(request)`; `onStale()` when the page's figures are out of date. */
export function PayoutInitiateDrawer({ instructor, onClose, onInitiated, onStale }) {
  const [bankState, setBankState] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [payable, setPayable] = useState(Number(instructor.balanceDue) || 0);
  const [amount, setAmount] = useState(() => paiseToRupeesInput(Number(instructor.balanceDue) || 0, { currency: instructor.currency }));
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const submitOnce = useSubmitOnce();

  useEffect(() => {
    const controller = new AbortController();
    getInstructorBankAccount(instructor.id, { signal: controller.signal })
      .then(setBankState)
      .catch((err) => { if (!controller.signal.aborted) setLoadError(apiError(err, 'Could not load the bank account.').message); });
    return () => controller.abort();
  }, [instructor.id]);

  const bank = bankState?.bankAccount || null;
  const ready = bank?.status === 'verified' && payable > 0;

  function submit(event) {
    event.preventDefault();
    submitOnce(save);
  }

  async function save(idempotencyKey) {
    if (!ready) return;
    const found = {};
    const paise = rupeesToPaise(amount);
    if (paise === null) found.amount = rupeesInputError(amount, 'Amount');
    else if (!(paise > 0)) found.amount = 'Enter the amount to pay.';
    else if (paise > payable) found.amount = `Amount is more than the balance due (${formatMoney(payable)}).`;
    setErrors(found);
    if (Object.keys(found).length) return;
    setSaving(true);
    try {
      onInitiated(await initiatePayout(instructor.id, { amount: paise, note: note.trim() }, { idempotencyKey }));
    } catch (err) {
      const failure = apiError(err, 'Could not initiate the payout.');
      const fields = apiFieldErrors(err);
      setErrors(Object.keys(fields).length ? fields : { form: failure.message });
      if (failure.code === 'payout_exceeds_balance' && Number.isFinite(Number(failure.extra?.balanceDue))) setPayable(Number(failure.extra.balanceDue));
      if (failure.status === 409 || failure.code === 'payout_exceeds_balance') onStale?.();
      setSaving(false);
      throw err;
    }
  }

  const paise = rupeesToPaise(amount);

  return (
    <Drawer icon="ti-money" title="Initiate a Payout" label="Initiate a payout" busy={saving} onClose={onClose} onSubmit={submit}
      footer={(
        <>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={saving}>Cancel</button>
          {ready ? <button type="submit" className="legacy-btn legacy-btn-success" disabled={saving} data-testid="payout-initiate-submit"><Icon className="ti ti-check" /> {saving ? 'Sending…' : 'Send for Approval'}</button> : null}
        </>
      )}>
      <dl className="rf-summary" data-testid="payout-initiate-summary">
        <div><dt>Instructor</dt><dd>{instructor.name}</dd></div>
        <div><dt>Balance due</dt><dd className="rf-amount">{formatMoney(payable)}</dd></div>
      </dl>

      {loadError ? <p className="rf-note is-error" role="alert"><Icon className="ti ti-alert" /> <span>{loadError}</span></p> : null}
      {!bankState && !loadError ? <p className="field-static-label">Checking the bank account…</p> : null}

      {bankState && !bank ? (
        <p className="rf-note is-warning"><Icon className="ti ti-alert" /> <span>This instructor has no bank account, so a payout cannot be initiated. Add one in <Link to="/instructor-portfolio">Instructor Portfolio</Link> (Bank Account) and verify it with a penny drop.</span></p>
      ) : null}
      {bank ? <BankSummary bank={bank} /> : null}
      {bank && bank.status !== 'verified' ? (
        <p className="rf-note is-warning"><Icon className="ti ti-alert" /> <span>This bank account is not verified, so a payout cannot be initiated. Run the penny drop in <Link to="/instructor-portfolio">Instructor Portfolio</Link> (Bank Account).</span></p>
      ) : null}
      {bank?.status === 'verified' && !(payable > 0) ? <p className="rf-note is-warning"><Icon className="ti ti-info-alt" /> <span>Nothing is due to this instructor.</span></p> : null}

      {ready ? (
        <>
          <p className="rf-note">
            <Icon className="ti ti-info-alt" />
            <span>Nothing is paid yet. The payout goes to a designated approver; once approved it is paid into this bank account through {bankState.gateway?.label || 'the gateway'}. You can revoke it until it is decided.</span>
          </p>
          <Field label={`Amount (${currencySymbol()})`} required error={errors.amount} hint={paise > 0 && paise < payable ? `${formatMoney(payable - paise)} will remain due` : 'The whole balance due.'}>
            <input type="number" className="float-control" autoFocus min={paiseToDecimal(1)} max={paiseToRupeesInput(payable)} step={paiseToDecimal(1)} inputMode="decimal" value={amount} disabled={saving} onChange={(event) => setAmount(event.target.value)} aria-label="Payout amount" />
          </Field>
          <Field label="Note" error={errors.note}>
            <textarea className="float-control" maxLength={PAYOUT_NOTE_MAX} value={note} disabled={saving} onChange={(event) => setNote(event.target.value)} aria-label="Note" placeholder="e.g. November classes" />
          </Field>
        </>
      ) : null}
      {errors.form ? <p className="rf-note is-error" role="alert"><Icon className="ti ti-alert" /> <span>{errors.form}</span></p> : null}
    </Drawer>
  );
}

// ── Approve or reject ────────────────────────────────────────────────────────

/** `request` is a row of GET /requests; `action` 'approve' | 'reject'. */
export function PayoutDecisionDrawer({ request, action, paymentMethods = PAYMENT_METHODS, onClose, onDecided, onChanged }) {
  const approving = action === 'approve';
  const gateway = request.gateway;
  const [via, setVia] = useState(gateway?.configured ? 'gateway' : 'record');
  const [method, setMethod] = useState('');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  // No longer pending (the gateway's answer was lost, or someone else decided it): nothing more to do here.
  const [stale, setStale] = useState(false);
  const submitOnce = useSubmitOnce();
  const sends = approving && via === 'gateway';

  function submit(event) {
    event.preventDefault();
    submitOnce(save);
  }

  async function save(idempotencyKey) {
    if (stale) return;
    const found = {};
    if (approving && !sends && !method) found.paymentMethod = 'Choose how the instructor was paid.';
    if (!approving && note.trim().length < 3) found.note = 'Say why the payout is rejected.';
    setErrors(found);
    if (Object.keys(found).length) return;
    setSaving(true);
    try {
      const result = approving
        ? await approvePayout(request.id, sends ? { via: 'gateway', note: note.trim() } : { via: 'record', paymentMethod: method, paymentReference: reference.trim(), note: note.trim() }, { idempotencyKey })
        : await rejectPayout(request.id, note.trim(), { idempotencyKey });
      onDecided(result);
    } catch (err) {
      const failure = apiError(err, approving ? 'Could not approve the payout.' : 'Could not reject the payout.');
      setErrors({ ...apiFieldErrors(err), form: failure.message });
      setSaving(false);
      if (['payout_outcome_unknown', 'payout_request_not_open', 'payout_request_changed'].includes(failure.code)) setStale(true);
      if (failure.status !== 422 && failure.code !== 'idempotency_in_progress') onChanged?.();
      throw err;
    }
  }

  return (
    <Drawer icon={approving ? 'ti-check' : 'ti-close'} title={approving ? `Approve Payout #${request.id}` : `Reject Payout #${request.id}`} label={approving ? 'Approve payout' : 'Reject payout'}
      busy={saving} onClose={onClose} onSubmit={submit}
      footer={(
        <>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={saving}>{stale ? 'Close' : 'Cancel'}</button>
          {stale ? null : (
            <button type="submit" className={`legacy-btn ${approving ? 'legacy-btn-success' : 'legacy-btn-danger'}`} disabled={saving} data-testid="payout-decision-submit">
              <Icon className={`ti ${approving ? 'ti-check' : 'ti-close'}`} />{' '}
              {saving ? (sends ? `Asking ${gateway.label}…` : 'Saving…') : (approving ? (sends ? `Approve & Pay ${formatMoney(request.amount, { currency: request.currency })}` : 'Approve & Record Payment') : 'Reject Payout')}
            </button>
          )}
        </>
      )}>
      <dl className="rf-summary" data-testid="payout-decision-summary">
        <div><dt>Payout</dt><dd className="rf-amount">{formatMoney(request.amount, { currency: request.currency })}</dd></div>
        <div><dt>Instructor</dt><dd>{request.instructor?.name || '—'}</dd></div>
        <div><dt>To the account</dt><dd>{request.bankAccount?.accountHolderName || '—'}<small className="is-mono">••••••{request.bankAccount?.accountLast4} · {request.bankAccount?.ifsc}</small></dd></div>
        <div><dt>Initiated by</dt><dd>{request.requestedBy?.name || '—'}<small>{fmtPayoutMoment(request.requestedAt)}</small></dd></div>
        {request.note ? <div className="is-wide"><dt>Note</dt><dd style={{ fontWeight: 400 }}>{request.note}</dd></div> : null}
      </dl>

      {request.gatewayError ? <p className="rf-note is-warning"><Icon className="ti ti-alert" /> <span>Last attempt: {request.gatewayError}</span></p> : null}

      {approving ? (
        <fieldset className="rf-choice">
          <legend>How is the instructor paid?</legend>
          <label className={`${via === 'gateway' ? 'is-on' : ''} ${gateway?.configured ? '' : 'is-off'}`}>
            <input type="radio" name="payout-via" value="gateway" checked={via === 'gateway'} disabled={!gateway?.configured || saving} onChange={() => setVia('gateway')} />
            <span>
              Pay through {gateway?.label || 'the gateway'} now
              <small>{gateway?.configured
                ? `${gateway.label} sends ${formatMoney(request.amount, { currency: request.currency })} from your ${gateway.label} balance to the verified account ending ${request.bankAccount?.accountLast4}. This moves real money and cannot be undone.`
                : `${gateway?.label || 'The gateway'} is not set up under Settings → Payments (Razorpay keys and the RazorpayX account number), so it cannot be asked.`}</small>
            </span>
          </label>
          <label className={via === 'record' ? 'is-on' : ''}>
            <input type="radio" name="payout-via" value="record" checked={via === 'record'} disabled={saving} onChange={() => setVia('record')} />
            <span>
              Already paid by other means: record it only
              <small>Nothing is sent to {gateway?.label || 'the gateway'}. Use this for cash, a cheque, or a transfer made at the bank.</small>
            </span>
          </label>
        </fieldset>
      ) : null}

      {approving && !sends ? (
        <>
          <div className="field-cell">
            <div className={`float-field float-always ${errors.paymentMethod ? 'has-error' : ''}`}>
              <Select className="float-control" value={method} onChange={(event) => setMethod(event.target.value)} aria-label="Payment method">
                <option value="">Choose a method</option>
                {paymentMethods.map((entry) => <option key={entry} value={entry}>{entry}</option>)}
              </Select>
              <span className="float-label">Paid By <span className="req">*</span></span>
            </div>
            {errors.paymentMethod ? <span className="co-field-error">{errors.paymentMethod}</span> : null}
          </div>
          <Field label="Reference" error={errors.paymentReference} hint="Transaction id or cheque number.">
            <input type="text" className="float-control" maxLength={REFERENCE_MAX} value={reference} disabled={saving} onChange={(event) => setReference(event.target.value)} />
          </Field>
        </>
      ) : null}

      <Field label={approving ? 'Note (optional)' : 'Reason for Rejecting'} required={!approving} error={errors.note}>
        <textarea className="float-control" maxLength={PAYOUT_NOTE_MAX} value={note} disabled={saving} onChange={(event) => setNote(event.target.value)} aria-label={approving ? 'Note' : 'Reason for rejecting'} autoFocus={!approving} />
      </Field>

      {errors.form ? <p className="rf-note is-error" role="alert"><Icon className="ti ti-alert" /> <span>{errors.form}</span></p> : null}
    </Drawer>
  );
}
