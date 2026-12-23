import React, { useEffect, useState } from 'react';
import DateInput from './DatePicker';
import { showToast } from '../lib/toast';
import Icon from './Icon';
import Select from './Select';
import { apiError, apiFieldErrors } from '../lib/api';
import useSubmitOnce from '../lib/useSubmitOnce';
import { usePermission } from '../lib/userStore';
import { PERMS } from '../lib/permissions';
import PhoneField from './PhoneField';
import { currencySymbol, formatMoney, paiseToRupeesInput, rupeesInputError, rupeesToPaise } from '../lib/money';
import { formatInstitute, instituteToday } from '../lib/instituteTime';
import { codeDigits, formatPhone, mobileProblem, phonePayload } from '../lib/phone';
import {
  NOTE_MAX, REFERRER_TYPES, REWARD_TYPES, payReferralReward, referralCreditOrders, referralOfLead, referralStatusMeta, referrerTypeLabel,
  rewardTypeLabel, saveLeadReferral, saveReferralRules, searchReferralLeads, searchReferrers,
} from '../lib/referralsApi';
import './RefundPanels.css';
import './ScholarshipPanels.css';

// The side drawers of Commerce → Referrals (src/lib/referralsApi.js):
//
//   ReferredByDrawer     record who referred a lead, or change it
//   PayRewardDrawer      record that the reward of a referral was given
//   RewardRulesDrawer    the reward rules kept in Settings
//   LeadReferral         the "Referred by" block of the lead drawer
//
// and the small status pill.

export function fmtReferralMoment(epoch) {
  if (!epoch) return '—';
  return formatInstitute(epoch, { day: 'numeric', month: 'short', year: 'numeric' }) || '—';
}

export function ReferralStatusPill({ status }) {
  const meta = referralStatusMeta(status);
  return <span className={`rf-pill is-${meta.pill}`}><Icon className={`ti ${meta.icon}`} /> {meta.label}</span>;
}

/** "paid at least ₹10,000.00" (in the institute's currency) or "30 days after joining": the rule in words. */
export function ruleInWords(rules) {
  if (!rules) return '';
  return rules.successRule === 'days_after_joining'
    ? `${rules.minDaysAfterJoining} day${rules.minDaysAfterJoining === 1 ? '' : 's'} have passed since the referred student joined, and they have paid something`
    : (rules.minPaidAmount > 0 ? `the referred student has paid at least ${formatMoney(rules.minPaidAmount, { currency: rules.currency })}` : 'the referred student has paid something');
}

function Drawer({ icon, title, label, busy, onClose, onSubmit, footer, children }) {
  return (
    <div className="legacy-modal-backdrop is-drawer active rf-drawer sch-drawer" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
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

// ── Who referred a lead ──────────────────────────────────────────────────────

/**
 * `lead` is `{ id, name, phone }` when the lead is known (the lead drawer, or
 * a row being edited); without it the lead is searched for. `referral` is the
 * lead's referral when it has one. `onSaved(referral)` once it is saved.
 */
export function ReferredByDrawer({ lead: givenLead, referral, onClose, onSaved }) {
  const [lead, setLead] = useState(givenLead || null);
  const [leadTerm, setLeadTerm] = useState('');
  const [leadMatches, setLeadMatches] = useState(null);
  const [mode, setMode] = useState('person'); // person | code
  const [type, setType] = useState(referral?.referrer?.type || 'student');
  const [person, setPerson] = useState(referral && referral.referrer.type !== 'external'
    ? { refId: referral.referrer.refId, name: referral.referrer.name, mobile: referral.referrer.mobile || '', countryCode: referral.referrer.countryCode || '' } : null);
  const [term, setTerm] = useState('');
  const [matches, setMatches] = useState(null);
  const [name, setName] = useState(referral?.referrer?.type === 'external' ? referral.referrer.name : '');
  const [mobile, setMobile] = useState(referral?.referrer?.type === 'external' ? (referral.referrer.mobile || '') : '');
  const [mobileCode, setMobileCode] = useState(referral?.referrer?.type === 'external' ? codeDigits(referral.referrer.countryCode) : '');
  const [code, setCode] = useState('');
  const [note, setNote] = useState(referral?.note || '');
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const submitOnce = useSubmitOnce();

  useEffect(() => {
    if (lead) return undefined;
    const q = leadTerm.trim();
    if (q.length < 2) { setLeadMatches(null); return undefined; }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      searchReferralLeads(q, { signal: controller.signal }).then(setLeadMatches).catch((err) => { if (!controller.signal.aborted) { setLeadMatches(null); showToast('error', 'Could not search leads', apiError(err, 'Please try again.').message); } });
    }, 300);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [leadTerm, lead]);

  useEffect(() => {
    if (person || type === 'external' || mode !== 'person') return undefined;
    const q = term.trim();
    if (q.length < 2) { setMatches(null); return undefined; }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      searchReferrers(type, q, { signal: controller.signal }).then(setMatches).catch((err) => { if (!controller.signal.aborted) { setMatches(null); showToast('error', 'Could not search referrers', apiError(err, 'Please try again.').message); } });
    }, 300);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [term, type, person, mode]);

  function chooseType(next) {
    setType(next);
    setPerson(null);
    setTerm('');
    setMatches(null);
    setErrors({});
  }

  function submit(event) {
    event.preventDefault();
    submitOnce(save);
  }

  async function save(idempotencyKey) {
    const next = {};
    if (!lead) next.lead = 'Choose the lead who was referred.';
    let body;
    if (mode === 'code') {
      if (code.trim().length < 3) next.code = 'Enter the referral code.';
      body = { code: code.trim() };
    } else if (type === 'external') {
      if (name.trim().length < 2) next.referrerName = 'Enter the name of the person who referred.';
      const problem = mobileProblem(mobileCode, mobile);
      if (problem) next.referrerMobile = problem;
      body = { referrerType: 'external', referrerName: name.trim(), ...phonePayload(mobileCode, mobile, 'referrerMobile') };
    } else {
      if (!person) next.referrerRefId = `Choose the ${referrerTypeLabel(type).toLowerCase()} who referred.`;
      body = { referrerType: type, referrerRefId: String(person?.refId || '') };
    }
    setErrors(next);
    if (Object.keys(next).length) return;
    setSaving(true);
    try {
      onSaved(await saveLeadReferral(lead.id, { ...body, note: note.trim() || null }, { idempotencyKey }));
    } catch (err) {
      setErrors({ ...apiFieldErrors(err), form: apiError(err, 'Could not save the referral.').message });
      setSaving(false);
      throw err;
    }
  }

  return (
    <Drawer icon="ti-share" title={referral ? 'Change Who Referred' : 'Record Referral'} label="Referred by" busy={saving} onClose={onClose} onSubmit={submit}
      footer={(
        <>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" className="legacy-btn legacy-btn-success" disabled={saving} data-testid="referral-save"><Icon className="ti ti-check" /> {saving ? 'Saving…' : 'Save Referral'}</button>
        </>
      )}>
      {lead ? (
        <dl className="rf-summary">
          <div className="is-wide"><dt>Lead referred</dt><dd>{lead.name}<small>{formatPhone(lead, 'phone')}</small></dd></div>
          {!givenLead ? <div className="is-wide"><button type="button" className="sch-link" onClick={() => setLead(null)} disabled={saving}>Choose another lead</button></div> : null}
        </dl>
      ) : (
        <div className="field-cell">
          <div className={`float-field float-always ${errors.lead ? 'has-error' : ''}`}>
            <input type="text" className="float-control" autoFocus value={leadTerm} maxLength={80} onChange={(event) => setLeadTerm(event.target.value)} placeholder="Name or phone of the lead" aria-label="Search for the lead" data-testid="referral-lead-search" />
            <span className="float-label">Lead Referred <span className="req">*</span></span>
          </div>
          {errors.lead ? <span className="co-field-error">{errors.lead}</span> : null}
          {leadMatches ? (
            <ul className="sch-picks" data-testid="referral-lead-results">
              {leadMatches.map((entry) => (
                <li key={entry.id}>
                  <button type="button" disabled={Boolean(entry.referralId)} onClick={() => { setLead(entry); setErrors({}); }}>
                    <strong>{entry.name}</strong>
                    <small>{[formatPhone(entry, 'phone'), entry.status].filter(Boolean).join(' · ')}</small>
                    {entry.referralId ? <small className="sch-taken">Already has referral #{entry.referralId}. Change it from the Referrals list.</small> : null}
                  </button>
                </li>
              ))}
              {leadMatches.length === 0 ? <li className="field-static-label">No lead matches “{leadTerm.trim()}”. Add the lead under Leads first.</li> : null}
            </ul>
          ) : <span className="rf-count sch-hint">A lead has one referral.</span>}
        </div>
      )}

      <fieldset className="rf-choice">
        <legend>Who referred them?</legend>
        <label className={mode === 'person' ? 'is-on' : ''}>
          <input type="radio" name="referral-mode" checked={mode === 'person'} disabled={saving} onChange={() => { setMode('person'); setErrors({}); }} />
          <span>Choose the person<small>A student, an alumnus, a parent, a staff member, or someone outside.</small></span>
        </label>
        <label className={mode === 'code' ? 'is-on' : ''}>
          <input type="radio" name="referral-mode" checked={mode === 'code'} disabled={saving} onChange={() => { setMode('code'); setErrors({}); }} />
          <span>The lead gave a referral code<small>The code names its owner as the referrer.</small></span>
        </label>
      </fieldset>

      {mode === 'code' ? (
        <label className="field-cell">
          <div className={`float-field float-always ${errors.code ? 'has-error' : ''}`}>
            <input type="text" className="float-control" maxLength={20} value={code} onChange={(event) => setCode(event.target.value.toUpperCase())} aria-label="Referral code" data-testid="referral-code-input" />
            <span className="float-label">Referral Code <span className="req">*</span></span>
          </div>
          {errors.code ? <span className="co-field-error">{errors.code}</span> : null}
        </label>
      ) : (
        <>
          <div className="field-cell">
            <div className="float-field float-always">
              <Select className="float-control" value={type} onChange={(event) => chooseType(event.target.value)} aria-label="Referrer is a" data-testid="referral-type">
                {REFERRER_TYPES.map((entry) => <option key={entry.value} value={entry.value}>{entry.label}</option>)}
              </Select>
              <span className="float-label">Referrer Is <span className="req">*</span></span>
            </div>
          </div>

          {type === 'external' ? (
            <div className="sch-two">
              <label className="field-cell">
                <div className={`float-field float-always ${errors.referrerName ? 'has-error' : ''}`}>
                  <input type="text" className="float-control" maxLength={125} value={name} onChange={(event) => setName(event.target.value)} aria-label="Referrer name" data-testid="referral-external-name" />
                  <span className="float-label">Name <span className="req">*</span></span>
                </div>
                {errors.referrerName ? <span className="co-field-error">{errors.referrerName}</span> : null}
              </label>
              <div className="field-cell">
                <span className="field-static-label">Mobile <span className="req">*</span></span>
                <PhoneField
                  countryCode={mobileCode} number={mobile} ariaLabel="Referrer mobile" invalid={!!(errors.referrerMobile || errors.referrerMobileCountryCode)}
                  onChange={({ countryCode, number }) => { setMobileCode(countryCode); setMobile(number); }}
                />
                {errors.referrerMobile || errors.referrerMobileCountryCode ? <span className="co-field-error">{errors.referrerMobile || errors.referrerMobileCountryCode}</span> : null}
              </div>
            </div>
          ) : null}

          {type !== 'external' && person ? (
            <dl className="rf-summary">
              <div className="is-wide"><dt>{referrerTypeLabel(type)}</dt><dd>{person.name}{person.mobile ? <small>{formatPhone(person)}</small> : null}</dd></div>
              <div className="is-wide"><button type="button" className="sch-link" onClick={() => setPerson(null)} disabled={saving}>Choose someone else</button></div>
            </dl>
          ) : null}

          {type !== 'external' && !person ? (
            <div className="field-cell">
              <div className={`float-field float-always ${errors.referrerRefId ? 'has-error' : ''}`}>
                <input type="text" className="float-control" value={term} maxLength={80} onChange={(event) => setTerm(event.target.value)} placeholder="Name or mobile" aria-label={`Search for the ${referrerTypeLabel(type).toLowerCase()}`} data-testid="referral-referrer-search" />
                <span className="float-label">{referrerTypeLabel(type)} <span className="req">*</span></span>
              </div>
              {errors.referrerRefId ? <span className="co-field-error">{errors.referrerRefId}</span> : null}
              {matches ? (
                <ul className="sch-picks" data-testid="referral-referrer-results">
                  {matches.map((entry) => (
                    <li key={entry.refId}><button type="button" onClick={() => { setPerson(entry); setErrors({}); }}><strong>{entry.name}</strong><small>{[formatPhone(entry), entry.detail].filter(Boolean).join(' · ')}</small></button></li>
                  ))}
                  {matches.length === 0 ? <li className="field-static-label">No {referrerTypeLabel(type).toLowerCase()} matches “{term.trim()}”.</li> : null}
                </ul>
              ) : null}
            </div>
          ) : null}
        </>
      )}

      <label className="field-cell rf-field">
        <div className="float-field float-always">
          <textarea className="float-control" maxLength={NOTE_MAX} value={note} onChange={(event) => setNote(event.target.value)} aria-label="Note" />
          <span className="float-label">Note (optional)</span>
        </div>
      </label>

      {referral && (referral.status === 'eligible' || referral.status === 'paid') ? (
        <p className="rf-note is-warning"><Icon className="ti ti-info-alt" /> <span>The reward of this referral is already {referral.status === 'paid' ? 'paid' : 'owed'}, so its referrer cannot be changed. The note can.</span></p>
      ) : null}
      {errors.form ? <p className="rf-note is-error" role="alert"><Icon className="ti ti-alert" /> <span>{errors.form}</span></p> : null}
    </Drawer>
  );
}

// ── Mark a reward paid ───────────────────────────────────────────────────────

/** `referral` is an eligible row; `paymentModes` and `rules` come with the list. `onPaid(referral)` once it is recorded. */
export function PayRewardDrawer({ referral, paymentModes = [], rules, onClose, onPaid, onChanged }) {
  const canCredit = Boolean(referral.can?.feeCredit);
  const [type, setType] = useState(() => (rules?.rewardType === 'fee_credit' && !canCredit ? 'cash' : (rules?.rewardType || 'cash')));
  const [mode, setMode] = useState('');
  const [reference, setReference] = useState('');
  const [paidOn, setPaidOn] = useState(instituteToday);
  const [note, setNote] = useState('');
  const [orders, setOrders] = useState(null);
  const [orderId, setOrderId] = useState('');
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const submitOnce = useSubmitOnce();

  useEffect(() => {
    if (type !== 'fee_credit' || orders) return undefined;
    const controller = new AbortController();
    referralCreditOrders(referral.id, { signal: controller.signal })
      .then((list) => { setOrders(list); if (list.length === 1) setOrderId(String(list[0].id)); })
      .catch((err) => { if (!controller.signal.aborted) { setOrders([]); setErrors({ form: apiError(err, 'Could not load the fee orders of the referrer.').message }); } });
    return () => controller.abort();
  }, [type, orders, referral.id]);

  const order = (orders || []).find((entry) => String(entry.id) === orderId) || null;

  function submit(event) {
    event.preventDefault();
    submitOnce(save);
  }

  async function save(idempotencyKey) {
    const next = {};
    if (type === 'cash' && !mode) next.mode = 'Choose how it was paid.';
    if (type === 'voucher' && reference.trim().length < 1) next.reference = 'Enter the code of the voucher that was given.';
    if (type === 'fee_credit' && !order) next.orderId = 'Choose the fee order to credit.';
    if (type === 'fee_credit' && order && order.outstanding < referral.rewardAmount) next.orderId = `Only ${formatMoney(order.outstanding, { currency: order.currency })} is unpaid on this order, less than the reward.`;
    if (type !== 'fee_credit' && (!paidOn || paidOn > instituteToday())) next.paidOn = 'Enter the day it was given, today or earlier.';
    setErrors(next);
    if (Object.keys(next).length) return;
    setSaving(true);
    try {
      const body = { type, note: note.trim() || null };
      if (type === 'cash') Object.assign(body, { mode, reference: reference.trim() || null, paidOn });
      if (type === 'voucher') Object.assign(body, { reference: reference.trim(), paidOn });
      if (type === 'fee_credit') Object.assign(body, { orderId: order.id });
      onPaid(await payReferralReward(referral.id, body, { idempotencyKey }));
    } catch (err) {
      const failure = apiError(err, 'Could not record the reward.');
      setErrors({ ...apiFieldErrors(err), form: failure.message });
      setSaving(false);
      if (failure.status === 409 && failure.code !== 'idempotency_in_progress') onChanged?.();
      throw err;
    }
  }

  return (
    <Drawer icon="ti-gift" title="Mark Reward Paid" label="Mark reward paid" busy={saving} onClose={onClose} onSubmit={submit}
      footer={(
        <>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" className="legacy-btn legacy-btn-success" disabled={saving} data-testid="referral-pay-submit"><Icon className="ti ti-check" /> {saving ? 'Saving…' : (type === 'fee_credit' ? `Credit ${formatMoney(referral.rewardAmount, { currency: referral.currency })} To The Fee` : `Record ${formatMoney(referral.rewardAmount, { currency: referral.currency })} As Given`)}</button>
        </>
      )}>
      <dl className="rf-summary" data-testid="referral-pay-summary">
        <div><dt>Reward</dt><dd className="rf-amount">{formatMoney(referral.rewardAmount, { currency: referral.currency })}</dd></div>
        <div><dt>To</dt><dd>{referral.referrer.name}<small>{referrerTypeLabel(referral.referrer.type)}{referral.referrer.mobile ? ` · ${formatPhone(referral.referrer)}` : ''}</small></dd></div>
        <div><dt>For referring</dt><dd>{referral.lead.name}<small>{referral.course?.title || ''}</small></dd></div>
        <div><dt>They have paid</dt><dd>{formatMoney(referral.paidByReferred, { currency: referral.currency })}</dd></div>
      </dl>

      <fieldset className="rf-choice">
        <legend>How is the reward given?</legend>
        {REWARD_TYPES.map((entry) => {
          const off = entry.value === 'fee_credit' && !canCredit;
          return (
            <label key={entry.value} className={`${type === entry.value ? 'is-on' : ''} ${off ? 'is-off' : ''}`}>
              <input type="radio" name="reward-type" value={entry.value} checked={type === entry.value} disabled={off || saving} onChange={() => { setType(entry.value); setErrors({}); }} />
              <span>
                {entry.label}
                <small>{entry.value === 'cash' ? 'You paid it outside the console. It is recorded here with the date, mode and reference.'
                  : (entry.value === 'voucher' ? 'A voucher was handed over. Its code is noted here.'
                    : (off ? 'Only a student, an alumnus or a parent has a fee order to credit.' : 'It is taken off an unpaid fee order of the referrer (or their child) as a concession.'))}</small>
              </span>
            </label>
          );
        })}
      </fieldset>

      {type === 'cash' ? (
        <div className="field-cell">
          <div className={`float-field float-always ${errors.mode ? 'has-error' : ''}`}>
            <Select className="float-control" value={mode} onChange={(event) => setMode(event.target.value)} aria-label="Paid by" data-testid="referral-pay-mode">
              <option value="">Choose a mode</option>
              {paymentModes.map((entry) => <option key={entry.code} value={entry.code}>{entry.label}</option>)}
            </Select>
            <span className="float-label">Paid By <span className="req">*</span></span>
          </div>
          {errors.mode ? <span className="co-field-error">{errors.mode}</span> : null}
        </div>
      ) : null}

      {type !== 'fee_credit' ? (
        <>
          <label className="field-cell">
            <div className={`float-field float-always ${errors.reference ? 'has-error' : ''}`}>
              <input type="text" className="float-control" maxLength={80} value={reference} onChange={(event) => setReference(event.target.value)} aria-label={type === 'voucher' ? 'Voucher code' : 'Payment reference'} data-testid="referral-pay-reference" />
              <span className="float-label">{type === 'voucher' ? <>Voucher Code <span className="req">*</span></> : 'Reference (optional)'}</span>
            </div>
            {errors.reference ? <span className="co-field-error">{errors.reference}</span> : null}
          </label>
          <label className="field-cell">
            <div className={`float-field float-always ${errors.paidOn ? 'has-error' : ''}`}>
              <DateInput type="date" className="float-control" value={paidOn} max={instituteToday()} onChange={(event) => setPaidOn(event.target.value)} aria-label="Date given" />
              <span className="float-label">Given On <span className="req">*</span></span>
            </div>
            {errors.paidOn ? <span className="co-field-error">{errors.paidOn}</span> : null}
          </label>
        </>
      ) : null}

      {type === 'fee_credit' ? (
        <>
          {!orders ? <p className="field-static-label">Loading the fee orders…</p> : null}
          {orders && orders.length === 0 ? <p className="rf-note is-warning"><Icon className="ti ti-info-alt" /> <span>{referral.referrer.name} has no fee order with something unpaid, so there is nothing to credit. Give the reward another way.</span></p> : null}
          {orders && orders.length > 0 ? (
            <div className="field-cell">
              <div className={`float-field float-always ${errors.orderId ? 'has-error' : ''}`}>
                <Select className="float-control" value={orderId} onChange={(event) => setOrderId(event.target.value)} aria-label="Fee order to credit" data-testid="referral-pay-order">
                  <option value="">Choose a fee order</option>
                  {orders.map((entry) => <option key={entry.id} value={String(entry.id)}>{`${entry.studentName} · Order ${entry.orderNumber} · ${entry.itemTitle} · ${formatMoney(entry.outstanding, { currency: entry.currency })} unpaid`}</option>)}
                </Select>
                <span className="float-label">Fee Order <span className="req">*</span></span>
              </div>
              {errors.orderId ? <span className="co-field-error">{errors.orderId}</span> : null}
            </div>
          ) : null}
          <p className="rf-note"><Icon className="ti ti-info-alt" /> <span>{formatMoney(referral.rewardAmount, { currency: referral.currency })} is taken off the last unpaid installment of the order. It shows on the order and on Scholarships as a referral reward.</span></p>
        </>
      ) : null}

      <label className="field-cell rf-field">
        <div className="float-field float-always">
          <textarea className="float-control" maxLength={NOTE_MAX} value={note} onChange={(event) => setNote(event.target.value)} aria-label="Note" />
          <span className="float-label">Note (optional)</span>
        </div>
      </label>

      <p className="rf-note is-warning"><Icon className="ti ti-alert" /> <span>Nothing is sent from here. Once it is marked paid, the referral is closed and cannot be changed.</span></p>
      {errors.form ? <p className="rf-note is-error" role="alert"><Icon className="ti ti-alert" /> <span>{errors.form}</span></p> : null}
    </Drawer>
  );
}

// ── Reward rules ─────────────────────────────────────────────────────────────

let rowSeq = 0;
const rowId = () => { rowSeq += 1; return `r${rowSeq}`; };

/** `rules` as the list carries them. Saving needs settings.edit; without it the drawer only reads. */
export function RewardRulesDrawer({ rules, onClose, onSaved }) {
  const { can } = usePermission();
  const canEdit = can(PERMS.SETTINGS_EDIT);
  const [rewardAmount, setRewardAmount] = useState(() => (rules?.rewardAmount > 0 ? paiseToRupeesInput(rules.rewardAmount) : ''));
  const [courses, setCourses] = useState(() => (rules?.courseRewards || []).map((row) => ({ id: rowId(), catalogCode: row.catalogCode, amount: paiseToRupeesInput(row.amount) })));
  const [successRule, setSuccessRule] = useState(rules?.successRule || 'paid_amount');
  const [minPaid, setMinPaid] = useState(() => (rules?.minPaidAmount > 0 ? paiseToRupeesInput(rules.minPaidAmount) : ''));
  const [minDays, setMinDays] = useState(String(rules?.minDaysAfterJoining ?? 30));
  const [rewardType, setRewardType] = useState(rules?.rewardType || 'cash');
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const submitOnce = useSubmitOnce();

  function submit(event) {
    event.preventDefault();
    if (canEdit) submitOnce(save);
  }

  async function save(idempotencyKey) {
    const next = {};
    const money = (text, key, label) => {
      if (String(text).trim() === '') return 0;
      const paise = rupeesToPaise(text);
      if (paise === null) { next[key] = rupeesInputError(text, label); return 0; }
      return paise;
    };
    const reward = money(rewardAmount, 'rewardAmount', 'Reward');
    const paid = money(minPaid, 'minPaidAmount', 'Amount paid');
    const days = /^\d{1,3}$/.test(minDays.trim()) ? Number(minDays.trim()) : null;
    if (days === null || days > 730) next.minDaysAfterJoining = 'Enter a number of days up to 730.';
    const courseRewards = courses.map((row, index) => {
      const codeText = row.catalogCode.trim();
      if (!codeText) next[`courseRewards.${index}.catalogCode`] = 'Enter the catalog code of the course.';
      return { catalogCode: codeText, amount: money(row.amount, `courseRewards.${index}.amount`, 'Reward') };
    });
    setErrors(next);
    if (Object.keys(next).length) return;
    setSaving(true);
    try {
      await saveReferralRules({ rewardAmount: reward, courseRewards, successRule, minPaidAmount: paid, minDaysAfterJoining: days ?? 0, rewardType }, { idempotencyKey });
      onSaved();
    } catch (err) {
      setErrors({ ...apiFieldErrors(err), form: apiError(err, 'Could not save the reward rules.').message });
      setSaving(false);
      throw err;
    }
  }

  const setCourse = (id, patch) => setCourses((current) => current.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  const first = (key) => (Array.isArray(errors[key]) ? errors[key][0] : errors[key]);

  return (
    <Drawer icon="ti-settings" title="Reward Rules" label="Referral reward rules" busy={saving} onClose={onClose} onSubmit={submit}
      footer={(
        <>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={saving}>{canEdit ? 'Cancel' : 'Close'}</button>
          {canEdit ? <button type="submit" className="legacy-btn legacy-btn-success" disabled={saving} data-testid="referral-rules-save"><Icon className="ti ti-check" /> {saving ? 'Saving…' : 'Save Rules'}</button> : null}
        </>
      )}>
      {!canEdit ? <p className="rf-note is-warning"><Icon className="ti ti-lock" /> <span>These rules are part of Settings. Changing them needs the permission to edit Settings.</span></p> : null}

      <label className="field-cell">
        <div className={`float-field float-always ${errors.rewardAmount ? 'has-error' : ''}`}>
          <input type="number" className="float-control" min="0" step="any" inputMode="decimal" value={rewardAmount} disabled={!canEdit} onChange={(event) => setRewardAmount(event.target.value)} aria-label="Reward for a successful referral" data-testid="referral-rules-amount" />
          <span className="float-label">Reward Per Successful Referral ({currencySymbol()})</span>
        </div>
        {errors.rewardAmount ? <span className="co-field-error">{first('rewardAmount')}</span> : null}
      </label>

      <div className="field-cell">
        <span className="rf-section-title">A different reward for a course</span>
        {courses.map((row, index) => (
          <div key={row.id} className="sch-value-row">
            <label className="field-cell">
              <div className={`float-field float-always ${errors[`courseRewards.${index}.catalogCode`] ? 'has-error' : ''}`}>
                <input type="text" className="float-control" maxLength={40} value={row.catalogCode} disabled={!canEdit} onChange={(event) => setCourse(row.id, { catalogCode: event.target.value.toUpperCase() })} aria-label="Catalog code" />
                <span className="float-label">Catalog Code</span>
              </div>
              {errors[`courseRewards.${index}.catalogCode`] ? <span className="co-field-error">{first(`courseRewards.${index}.catalogCode`)}</span> : null}
            </label>
            <label className="field-cell">
              <div className={`float-field float-always ${errors[`courseRewards.${index}.amount`] ? 'has-error' : ''}`}>
                <input type="number" className="float-control" min="0" step="any" inputMode="decimal" value={row.amount} disabled={!canEdit} onChange={(event) => setCourse(row.id, { amount: event.target.value })} aria-label="Reward" />
                <span className="float-label">Reward ({currencySymbol()})</span>
              </div>
              {errors[`courseRewards.${index}.amount`] ? <span className="co-field-error">{first(`courseRewards.${index}.amount`)}</span> : null}
            </label>
            {canEdit ? <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setCourses((current) => current.filter((entry) => entry.id !== row.id))} aria-label="Remove this course"><Icon className="ti ti-trash" /></button> : null}
          </div>
        ))}
        {canEdit ? <button type="button" className="sch-link sch-hint" onClick={() => setCourses((current) => [...current, { id: rowId(), catalogCode: '', amount: '' }])}>+ Add a course</button> : null}
        {courses.length === 0 ? <span className="rf-count sch-hint">Every course earns the reward above.</span> : null}
      </div>

      <fieldset className="rf-choice">
        <legend>A referral is successful when</legend>
        <label className={successRule === 'paid_amount' ? 'is-on' : ''}>
          <input type="radio" name="success-rule" checked={successRule === 'paid_amount'} disabled={!canEdit || saving} onChange={() => setSuccessRule('paid_amount')} />
          <span>The referred student has paid at least an amount<small>What they paid less what was refunded to them.</small></span>
        </label>
        <label className={successRule === 'days_after_joining' ? 'is-on' : ''}>
          <input type="radio" name="success-rule" checked={successRule === 'days_after_joining'} disabled={!canEdit || saving} onChange={() => setSuccessRule('days_after_joining')} />
          <span>Some days have passed since they joined<small>And they have paid something that was not refunded.</small></span>
        </label>
      </fieldset>

      {successRule === 'paid_amount' ? (
        <label className="field-cell">
          <div className={`float-field float-always ${errors.minPaidAmount ? 'has-error' : ''}`}>
            <input type="number" className="float-control" min="0" step="any" inputMode="decimal" value={minPaid} disabled={!canEdit} onChange={(event) => setMinPaid(event.target.value)} aria-label="Amount the referred student must have paid" data-testid="referral-rules-min-paid" />
            <span className="float-label">Paid At Least ({currencySymbol()})</span>
          </div>
          {errors.minPaidAmount ? <span className="co-field-error">{first('minPaidAmount')}</span> : null}
        </label>
      ) : (
        <label className="field-cell">
          <div className={`float-field float-always ${errors.minDaysAfterJoining ? 'has-error' : ''}`}>
            <input type="number" className="float-control" min="0" max="730" step="1" inputMode="numeric" value={minDays} disabled={!canEdit} onChange={(event) => setMinDays(event.target.value)} aria-label="Days after joining" />
            <span className="float-label">Days After Joining</span>
          </div>
          {errors.minDaysAfterJoining ? <span className="co-field-error">{first('minDaysAfterJoining')}</span> : null}
        </label>
      )}

      <div className="field-cell">
        <div className="float-field float-always">
          <Select className="float-control" value={rewardType} disabled={!canEdit} onChange={(event) => setRewardType(event.target.value)} aria-label="Usual way to give the reward">
            {REWARD_TYPES.map((entry) => <option key={entry.value} value={entry.value}>{entry.label}</option>)}
          </Select>
          <span className="float-label">Usually Given As</span>
        </div>
        <span className="rf-count sch-hint">The way that is chosen first when a reward is marked paid.</span>
      </div>

      <p className="rf-note"><Icon className="ti ti-info-alt" /> <span>The reward amount is fixed at the moment a referral becomes successful, so a new amount applies to later referrals only. The rule for success is checked again on every open referral: a reward that is owed but not yet paid can move back if the referral no longer meets it. Paid rewards never change.</span></p>
      {errors.form ? <p className="rf-note is-error" role="alert"><Icon className="ti ti-alert" /> <span>{errors.form}</span></p> : null}
    </Drawer>
  );
}

// ── The lead drawer ──────────────────────────────────────────────────────────

/**
 * "Referred by" on a lead: who referred it and what became of the referral,
 * with a button to record or change it. Renders nothing for a viewer without
 * referrals.view. `lead` is `{ id, name, phone }`.
 */
export function LeadReferral({ lead, showToast }) {
  const { can } = usePermission();
  const canView = can(PERMS.REFERRALS_VIEW);
  const canManage = can(PERMS.REFERRALS_MANAGE);
  const [referral, setReferral] = useState(undefined);
  const [editing, setEditing] = useState(false);
  const leadId = lead?.id;

  useEffect(() => {
    if (!canView || !leadId) return undefined;
    setReferral(undefined);
    const controller = new AbortController();
    referralOfLead(leadId, { signal: controller.signal }).then(setReferral).catch(() => { if (!controller.signal.aborted) setReferral(null); });
    return () => controller.abort();
  }, [canView, leadId]);

  if (!canView || !leadId || referral === undefined) return null;
  if (!referral && !canManage) return null;

  return (
    <div className="sch-lead-referral" data-testid="lead-referral">
      <p className="rf-section-title"><Icon className="ti ti-share" /> Referred by</p>
      {referral ? (
        <div className="sch-lead-line">
          <strong>{referral.referrer.name}</strong>
          <span className="sch-type-tag">{referrerTypeLabel(referral.referrer.type)}</span>
          {referral.referrer.mobile ? <small>{formatPhone(referral.referrer)}</small> : null}
          <ReferralStatusPill status={referral.status} />
          {referral.rewardAmount > 0 ? <small>{referral.status === 'paid' ? `${formatMoney(referral.rewardAmount, { currency: referral.currency })} given as ${rewardTypeLabel(referral.payment?.type).toLowerCase()}` : `${formatMoney(referral.rewardAmount, { currency: referral.currency })} owed`}</small> : null}
          {canManage && referral.can?.edit ? <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setEditing(true)} data-testid="lead-referral-edit"><Icon className="ti ti-pencil" /> Change</button> : null}
        </div>
      ) : (
        <div className="sch-lead-line">
          <small>Nobody is recorded as having referred this lead.</small>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setEditing(true)} data-testid="lead-referral-add"><Icon className="ti ti-plus" /> Referred By</button>
        </div>
      )}
      {editing ? (
        <ReferredByDrawer lead={lead} referral={referral} onClose={() => setEditing(false)}
          onSaved={(saved) => { setReferral(saved); setEditing(false); showToast?.('success', 'Referral Saved', `${lead.name} was referred by ${saved.referrer.name}.`); }} />
      ) : null}
    </div>
  );
}
