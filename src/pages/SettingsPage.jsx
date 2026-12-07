import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ToastRegion from '../components/ToastRegion';
import Icon from '../components/Icon';
import Select from '../components/Select';
import { confirmDialog } from '../components/DialogHost';
import { apiError } from '../lib/api';
import { PERMS } from '../lib/permissions';
import { usePermission } from '../lib/userStore';
import { formatPageTitle } from '../lib/pageTitle';
import { refreshSettings } from '../lib/settingsStore';
import {
  codeFromName, connectIntegration, loadIntegrationStatus, loadSettings, percentToStored, rupeesToStored,
  loadPaymentGateways, saveSettingsGroup, storedToInput, testDelhivery, testIntegration, testPaymentGateway,
} from '../lib/settingsApi';
import './SettingsPage.css';
import PhoneField from '../components/PhoneField';
import { currencySymbol, formatMoney, paiseToRupeesInput } from '../lib/money';
import { CURRENCIES, instituteCountryCode, instituteCurrency, instituteLocale, instituteTimeZone } from '../lib/localisation';
import { codeDigits, countryOptions, formatPhoneParts } from '../lib/phone';
import { instituteToday } from '../lib/instituteTime';

// The console's settings, one section at a time. Each section is a group of
// the Settings API and is saved on its own. Gateway credentials are never
// shown: the API answers only whether one is set and its last characters.

const SECTIONS = [
  { id: 'brand', label: 'Brand', icon: 'ti-brush', blurb: 'The product name shown across the console.' },
  { id: 'invoice', label: 'Invoice Settings', icon: 'ti-receipt', blurb: 'Who issues invoices and receipts, and how they are numbered.' },
  { id: 'payments', label: 'Payment Settings', icon: 'ti-credit-card', blurb: 'Payment modes offered to staff, and the payment gateways.' },
  { id: 'delivery', label: 'Delivery', icon: 'ti-truck', blurb: 'The couriers offered when an order is dispatched, and booking with Delhivery.' },
  { id: 'catalog', label: 'Catalog Charges', icon: 'ti-tag', blurb: 'The taxes and extra charges a catalog item can carry.' },
  { id: 'localisation', label: 'Localisation', icon: 'ti-world', blurb: 'The currency, language, timezone and country calling code the institute works in.' },
  { id: 'integrations', label: 'Live Class Integrations', icon: 'ti-video', blurb: 'The Google Meet and YouTube Live accounts live classes run on.' },
];

// The Google services behind live classes. Each is an OAuth client (ID and
// secret) plus the refresh token of the Google account it acts for.
const GOOGLE_SERVICES = [
  {
    id: 'googleMeet', name: 'Google Meet',
    note: 'Creates the meeting of a live classroom session. Without it, staff paste a Meet link on each class.',
    clientHint: 'Leave the client ID and secret unset to use the YouTube Live ones.',
    fields: [['clientId', 'Client ID'], ['clientSecret', 'Client secret'], ['refreshToken', 'Refresh token']],
  },
  {
    id: 'youtube', name: 'YouTube Live',
    note: 'Creates the broadcast and stream key of a webinar on your YouTube channel.',
    fields: [['clientId', 'Client ID'], ['clientSecret', 'Client secret'], ['refreshToken', 'Refresh token']],
  },
];

const MEET_ACCESS = [
  ['OPEN', 'Anyone with the link joins straight away'],
  ['TRUSTED', 'People outside your organisation ask the host to join'],
  ['RESTRICTED', 'Only invited people join without asking'],
];

const GATEWAYS = [
  {
    id: 'razorpay', name: 'Razorpay', value: 'razorpay',
    note: 'Used for payment links and for the student app checkout.',
    fields: [['key', 'Key ID'], ['secret', 'Key secret'], ['webhookSecret', 'Webhook secret'], ['xAccountNumber', 'RazorpayX account number (instructor payouts)']],
    needs: 'Enter and save the Key ID and Key secret (Razorpay Dashboard → Account & Settings → API Keys) to make payment links with Razorpay.',
    webhookHelp: 'In the Razorpay Dashboard, under Account & Settings → Webhooks, add this address with a secret of your choice, and save the same secret above as “Webhook secret”.',
    webhookSecretName: 'webhook secret',
  },
  {
    id: 'zohoPayments', name: 'Zoho Payments', value: 'zoho_payments',
    note: 'Used for payment links.',
    fields: [['accountId', 'Account ID'], ['clientId', 'Client ID'], ['clientSecret', 'Client secret'], ['refreshToken', 'Refresh token'], ['webhookSigningKey', 'Webhook signing key']],
    needs: 'Enter and save the Account ID, Client ID, Client secret and Refresh token (scopes ZohoPay.payments.CREATE, READ and UPDATE) to make payment links with Zoho Payments.',
    webhookHelp: 'In Zoho Payments, under Settings → Developer Space → Webhooks, add this address, and save the signing key Zoho shows for it above as “Webhook signing key”.',
    webhookSecretName: 'webhook signing key',
  },
];

const OTHER_COURIER = 'OTHER';
const DELHIVERY_COURIER = 'DELHIVERY';
const DELHIVERY_WEIGHT_MAX = 50000;
const GSTIN = /^[0-9]{2}[A-Za-z]{5}[0-9]{4}[A-Za-z][1-9A-Za-z][Zz][0-9A-Za-z]$/;
const PREFIX = /^[A-Za-z0-9][A-Za-z0-9-]{0,9}$/;
// What a typed BCP 47 locale must look like (the API's LocalisationSettings::LOCALE_PATTERN).
const LOCALE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

let rowSeq = 0;
const rowId = () => { rowSeq += 1; return `r${rowSeq}`; };

// ── What the API holds  <->  what the form edits ───────────────────────────
function toDraft(group, values) {
  switch (group) {
    case 'brand':
      return { brandName: values.brandName || '' };
    case 'invoice':
      return {
        companyName: values.companyName || '', address: (values.addressLines || []).join('\n'),
        gstin: values.gstin || '', email: values.email || '', phone: values.phone || '',
        // Digits; an old value saved without a code is in the institute's country.
        phoneCountryCode: codeDigits(values.phoneCountryCode) || instituteCountryCode(),
        invoicePrefix: values.invoicePrefix || '', receiptPrefix: values.receiptPrefix || '', footnote: values.footnote || '',
      };
    case 'payments':
      return {
        hostelFeeModes: (values.hostelFeeModes || []).map((row) => ({ ...row, id: rowId(), isNew: false })),
        orderModes: (values.orderModes || []).map((row) => ({ ...row, id: rowId() })),
        defaultGateway: values.defaultGateway || 'razorpay',
        secrets: {}, // path -> the new value being typed; absent means "leave as it is"
        clear: [],   // paths of saved credentials to forget on save
      };
    case 'delivery':
      return {
        couriers: (values.couriers || []).map((row) => ({ ...row, id: rowId(), isNew: false })),
        delhivery: {
          enabled: !!values.delhivery?.enabled, environment: values.delhivery?.environment || 'live', pickupLocation: values.delhivery?.pickupLocation || '',
          shippingMode: values.delhivery?.shippingMode || 'Surface', weightText: String(values.delhivery?.defaultWeightGrams ?? 500),
        },
        secrets: {},
        clear: [],
      };
    case 'catalog':
      return {
        chargeTypes: (values.chargeTypes || []).map((row) => ({ ...row, id: rowId(), isNew: false, valueText: row.mode === 'PERCENTAGE' ? storedToInput(row.defaultValue) : paiseToRupeesInput(row.defaultValue) })),
      };
    case 'localisation':
      return {
        currency: String(values?.currency || instituteCurrency()).toUpperCase(),
        locale: values?.locale || instituteLocale(),
        timezone: values?.timezone || instituteTimeZone(),
        countryCode: codeDigits(values?.countryCode) || instituteCountryCode(),
      };
    case 'integrations':
      return {
        meetAccessType: values.meetAccessType || 'OPEN',
        youtubeGoLiveMode: values.youtubeGoLiveMode || 'auto',
        secrets: {},
        clear: [],
      };
    default:
      return {};
  }
}

const addressLines = (text) => String(text || '').split('\n').map((line) => line.trim()).filter(Boolean);

// The body of the PUT, or the errors that stop it. Error keys match the
// API's field names (couriers.2.name), so server errors land in the same place.
function toPayload(group, draft) {
  const errors = {};
  let payload = {};

  if (group === 'brand') {
    const brandName = draft.brandName.trim();
    if (!brandName) errors.brandName = 'Enter the brand name.';
    else if (brandName.length > 40) errors.brandName = 'The brand name can be at most 40 characters.';
    payload = { brandName };
  }

  if (group === 'invoice') {
    const lines = addressLines(draft.address);
    const invoicePrefix = draft.invoicePrefix.trim().toUpperCase();
    const receiptPrefix = draft.receiptPrefix.trim().toUpperCase();
    if (!draft.companyName.trim()) errors.companyName = 'Enter the company name printed on invoices.';
    if (lines.length > 6) errors.addressLines = 'The address can have at most 6 lines.';
    else if (lines.some((line) => line.length > 120)) errors.addressLines = 'An address line can be at most 120 characters.';
    if (draft.gstin.trim() && !GSTIN.test(draft.gstin.trim())) errors.gstin = 'Enter a valid 15-character GSTIN, or leave it empty.';
    if (draft.email.trim() && !EMAIL.test(draft.email.trim())) errors.email = 'Enter a valid email address, or leave it empty.';
    // A landline is allowed, so this is the API's length rule, not a mobile check.
    const phone = draft.phone.replace(/\D+/g, '').replace(/^0+/, '');
    const code = codeDigits(draft.phoneCountryCode) || instituteCountryCode();
    if (phone && (phone.length < 6 || phone.length > 15 - code.length)) errors.phone = `Enter a valid phone number (6 to ${15 - code.length} digits, without the country code), or leave it empty.`;
    if (!PREFIX.test(invoicePrefix)) errors.invoicePrefix = 'The invoice prefix is 1 to 10 letters, digits or hyphens.';
    if (!PREFIX.test(receiptPrefix)) errors.receiptPrefix = 'The receipt prefix is 1 to 10 letters, digits or hyphens.';
    else if (receiptPrefix === invoicePrefix) errors.receiptPrefix = 'The receipt prefix must differ from the invoice prefix, or their numbers would clash.';
    if (draft.footnote.trim().length > 300) errors.footnote = 'The footnote can be at most 300 characters.';
    payload = {
      companyName: draft.companyName.trim(), addressLines: lines, gstin: draft.gstin.trim().toUpperCase(),
      email: draft.email.trim(), phone, phoneCountryCode: phone ? `+${code}` : '', invoicePrefix, receiptPrefix, footnote: draft.footnote.trim(),
    };
  }

  if (group === 'payments') {
    const seen = new Set();
    const hostelFeeModes = draft.hostelFeeModes.map((row, index) => {
      const label = row.label.trim();
      const code = row.isNew ? label : row.code;
      if (!label) errors[`hostelFeeModes.${index}.label`] = 'Enter a label.';
      else if (row.isNew && !/^[A-Za-z0-9][A-Za-z0-9 _-]*$/.test(label)) errors[`hostelFeeModes.${index}.label`] = 'Use letters, digits, spaces, hyphens and underscores.';
      else if (seen.has(code.toLowerCase())) errors[`hostelFeeModes.${index}.label`] = 'This payment mode is already on the list.';
      seen.add(code.toLowerCase());
      return { code, label, active: !!row.active };
    });
    if (!hostelFeeModes.some((row) => row.active)) errors.hostelFeeModes = 'Keep at least one Hostel Fee payment mode active.';
    const orderModes = draft.orderModes.map((row, index) => {
      if (!row.label.trim()) errors[`orderModes.${index}.label`] = 'Enter a label.';
      return { code: row.code, label: row.label.trim(), active: !!row.active };
    });
    if (!orderModes.some((row) => row.active)) errors.orderModes = 'Keep at least one order payment mode active.';
    payload = { hostelFeeModes, orderModes, defaultGateway: draft.defaultGateway };
    if (draft.clear.length) payload.clearSecrets = draft.clear;
    Object.entries(draft.secrets).forEach(([path, value]) => {
      const [gateway, field] = path.split('.');
      if (!value.trim()) errors[path] = 'Enter the new value, or cancel the replacement.';
      else if (value.trim().length > 500) errors[path] = 'At most 500 characters.';
      payload[gateway] = { ...(payload[gateway] || {}), [field]: value.trim() };
    });
  }

  if (group === 'delivery') {
    const codes = new Set();
    const names = new Set();
    const couriers = draft.couriers.map((row, index) => {
      const name = row.name.trim();
      const code = row.isNew ? codeFromName(name) : row.code;
      if (!name) errors[`couriers.${index}.name`] = 'Enter the courier name.';
      else if (!code) errors[`couriers.${index}.name`] = 'The name needs at least one letter or digit.';
      else if (codes.has(code) || names.has(name.toLowerCase())) errors[`couriers.${index}.name`] = 'This courier is already on the list.';
      codes.add(code);
      names.add(name.toLowerCase());
      return { code, name, active: !!row.active, trackingRequired: !!row.trackingRequired };
    });
    const grams = String(draft.delhivery.weightText).trim();
    const pickupLocation = draft.delhivery.pickupLocation.trim();
    if (!/^\d+$/.test(grams) || Number(grams) < 1 || Number(grams) > DELHIVERY_WEIGHT_MAX) errors['delhivery.defaultWeightGrams'] = `Enter a weight in grams, from 1 to ${DELHIVERY_WEIGHT_MAX}.`;
    if (draft.delhivery.enabled && !pickupLocation) errors['delhivery.pickupLocation'] = 'Enter the pickup location, exactly as the warehouse is named in your Delhivery account.';
    else if (pickupLocation.length > 100) errors['delhivery.pickupLocation'] = 'At most 100 characters.';
    payload = {
      couriers,
      delhivery: { enabled: !!draft.delhivery.enabled, environment: draft.delhivery.environment, pickupLocation, shippingMode: draft.delhivery.shippingMode, defaultWeightGrams: Number(grams) || 0 },
    };
    if (draft.clear.length) payload.clearSecrets = draft.clear;
    Object.entries(draft.secrets).forEach(([path, value]) => {
      const [object, field] = path.split('.');
      if (!value.trim()) errors[path] = 'Enter the new value, or cancel the replacement.';
      else if (value.trim().length > 500) errors[path] = 'At most 500 characters.';
      payload[object] = { ...(payload[object] || {}), [field]: value.trim() };
    });
  }

  if (group === 'catalog') {
    const codes = new Set();
    const chargeTypes = draft.chargeTypes.map((row, index) => {
      const code = row.code.trim().toUpperCase();
      const stored = row.mode === 'PERCENTAGE' ? percentToStored(row.valueText) : rupeesToStored(row.valueText);
      if (!row.label.trim()) errors[`chargeTypes.${index}.label`] = 'Enter a label.';
      if (!/^[A-Z][A-Z0-9_]{0,29}$/.test(code)) errors[`chargeTypes.${index}.code`] = 'Start with a letter; use capital letters, digits and underscores.';
      else if (codes.has(code)) errors[`chargeTypes.${index}.code`] = 'This code is already on the list.';
      codes.add(code);
      if (stored === null) {
        errors[`chargeTypes.${index}.defaultValue`] = row.mode === 'PERCENTAGE'
          ? 'Enter a percentage from 0 to 100, with at most 2 decimals.'
          : `Enter an amount in ${instituteCurrency()}, like 50 or 49.50.`;
      }
      return { code, label: row.label.trim(), type: row.type, mode: row.mode, defaultValue: stored ?? 0, active: !!row.active };
    });
    payload = { chargeTypes };
  }

  if (group === 'localisation') {
    const currency = draft.currency.trim().toUpperCase();
    const locale = draft.locale.trim();
    let canonical = false;
    try { canonical = Intl.getCanonicalLocales(locale).length === 1; } catch { canonical = false; }
    if (!CURRENCIES[currency]) errors.currency = 'Choose the currency.';
    if (!locale) errors.locale = 'Enter the locale, such as en-IN.';
    else if (locale.length > 35 || !LOCALE.test(locale) || !canonical) errors.locale = 'Enter the locale as a language tag, such as en-IN, en-US or ar-AE.';
    if (!draft.timezone) errors.timezone = 'Choose the timezone.';
    if (!codeDigits(draft.countryCode)) errors.countryCode = 'Choose the country calling code.';
    payload = { currency, locale, timezone: draft.timezone, countryCode: `+${codeDigits(draft.countryCode)}` };
  }

  if (group === 'integrations') {
    payload = { meetAccessType: draft.meetAccessType, youtubeGoLiveMode: draft.youtubeGoLiveMode };
    if (draft.clear.length) payload.clearSecrets = draft.clear;
    Object.entries(draft.secrets).forEach(([path, value]) => {
      const [service, field] = path.split('.');
      if (!value.trim()) errors[path] = 'Enter the new value, or cancel the replacement.';
      else if (value.trim().length > 500) errors[path] = 'At most 500 characters.';
      payload[service] = { ...(payload[service] || {}), [field]: value.trim() };
    });
  }

  return { payload, errors };
}

// Compares drafts without the bookkeeping fields.
const fingerprint = (draft) => JSON.stringify(draft, (key, value) => (key === 'id' ? undefined : value));

// ── Small shared pieces ────────────────────────────────────────────────────
function Field({ label, error, hint, required, children, wide }) {
  return (
    <label className={`st-field${wide ? ' st-field--wide' : ''}${error ? ' has-error' : ''}`}>
      <span className="st-label">{label}{required ? <span className="st-req"> *</span> : null}</span>
      {children}
      {error ? <span className="st-error" role="alert">{error}</span> : hint ? <span className="st-hint">{hint}</span> : null}
    </label>
  );
}

function Switch({ checked, onChange, disabled, label }) {
  return (
    <button
      type="button" role="switch" aria-checked={checked} aria-label={label} title={label}
      className={`st-switch${checked ? ' is-on' : ''}`} disabled={disabled} onClick={() => onChange(!checked)}
    >
      <span className="st-switch-knob" />
    </button>
  );
}

function moved(list, index, delta) {
  const next = [...list];
  const target = index + delta;
  if (target < 0 || target >= next.length) return list;
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

function RowMoves({ index, count, onMove, disabled }) {
  return (
    <span className="st-moves">
      <button type="button" className="st-icon-btn" disabled={disabled || index === 0} onClick={() => onMove(-1)} aria-label="Move up" title="Move up"><Icon className="ti ti-arrow-up" /></button>
      <button type="button" className="st-icon-btn" disabled={disabled || index === count - 1} onClick={() => onMove(1)} aria-label="Move down" title="Move down"><Icon className="ti ti-arrow-down" /></button>
    </span>
  );
}

// ── Sections ───────────────────────────────────────────────────────────────
function BrandSection({ draft, set, errors, readOnly }) {
  const name = draft.brandName.trim() || '…';
  return (
    <div className="st-split">
      <div className="st-form">
        <Field label="Brand name" required error={errors.brandName} hint="Shown in the browser tab of every page and wherever the product is named.">
          <input type="text" className="st-input" maxLength={40} value={draft.brandName} disabled={readOnly} onChange={(e) => set({ brandName: e.target.value })} />
        </Field>
      </div>
      <aside className="st-preview" aria-label="Preview">
        <div className="st-preview-title">Preview</div>
        <div className="st-tab">
          <span className="st-tab-dot" />
          <span className="st-tab-text">{formatPageTitle(name, 'Orders')}</span>
        </div>
        <p className="st-preview-note">The sign-in page reads “© {new Date().getFullYear()} {name} Pilot”. Logos are not changed by this setting.</p>
      </aside>
    </div>
  );
}

function InvoiceSection({ draft, set, errors, readOnly }) {
  const lines = addressLines(draft.address);
  const contact = [draft.email.trim(), formatPhoneParts(draft.phoneCountryCode, draft.phone)].filter(Boolean);
  // The financial year (from April) of today on the institute's calendar.
  const [todayYear, todayMonth] = instituteToday().split('-').map(Number);
  const year = todayMonth >= 4 ? todayYear : todayYear - 1;
  const fy = `${String(year % 100).padStart(2, '0')}-${String((year + 1) % 100).padStart(2, '0')}`;
  const text = (key) => ({ value: draft[key], disabled: readOnly, onChange: (e) => set({ [key]: e.target.value }) });

  return (
    <div className="st-split">
      <div className="st-form st-form--grid">
        <Field label="Company name" required wide error={errors.companyName} hint="The issuer printed at the top of every invoice and receipt.">
          <input type="text" className="st-input" maxLength={120} {...text('companyName')} />
        </Field>
        <Field label="Address" wide error={errors.addressLines} hint={`One line per row, up to 6 lines (${lines.length} used). Leave empty to print no address.`}>
          <textarea className="st-input st-textarea" rows={4} {...text('address')} placeholder={'Building and street\nCity, State - PIN'} />
        </Field>
        <Field label="GSTIN" error={errors.gstin} hint="15 characters. Leave empty if not registered.">
          <input type="text" className="st-input st-mono" maxLength={15} {...text('gstin')} onChange={(e) => set({ gstin: e.target.value.toUpperCase() })} />
        </Field>
        <Field label="Phone" error={errors.phone || errors.phoneCountryCode} hint="A landline or a mobile, without the country code.">
          <PhoneField
            countryCode={draft.phoneCountryCode} number={draft.phone} disabled={readOnly} ariaLabel="Invoice phone number"
            placeholder="Phone number without the country code" invalid={!!(errors.phone || errors.phoneCountryCode)}
            onChange={({ countryCode, number }) => set({ phoneCountryCode: countryCode, phone: number })}
          />
        </Field>
        <Field label="Email" wide error={errors.email}>
          <input type="email" className="st-input" maxLength={120} {...text('email')} />
        </Field>
        <Field label="Invoice number prefix" required error={errors.invoicePrefix} hint={`Next numbers look like ${(draft.invoicePrefix.trim() || 'INV').toUpperCase()}/${fy}/00042.`}>
          <input type="text" className="st-input st-mono" maxLength={10} {...text('invoicePrefix')} onChange={(e) => set({ invoicePrefix: e.target.value.toUpperCase() })} />
        </Field>
        <Field label="Receipt number prefix" required error={errors.receiptPrefix} hint={`Next numbers look like ${(draft.receiptPrefix.trim() || 'RCP').toUpperCase()}/${fy}/00042.`}>
          <input type="text" className="st-input st-mono" maxLength={10} {...text('receiptPrefix')} onChange={(e) => set({ receiptPrefix: e.target.value.toUpperCase() })} />
        </Field>
        <Field label="Footnote" wide error={errors.footnote} hint="Printed under the totals of every invoice and receipt. Leave empty for none.">
          <textarea className="st-input st-textarea" rows={2} maxLength={300} {...text('footnote')} />
        </Field>
        <p className="st-note st-field--wide"><Icon className="ti ti-info-alt" /> A prefix change applies to documents numbered from now on. Numbers already issued keep theirs.</p>
      </div>

      <aside className="st-preview" aria-label="Invoice header preview" aria-live="polite">
        <div className="st-preview-title">Invoice header, as it will print</div>
        <div className="st-paper">
          <div className="st-paper-head">
            <div className="st-paper-from">
              <strong>{draft.companyName.trim() || <span className="st-missing">Company name</span>}</strong>
              {lines.map((line, index) => <span key={`${index}-${line}`}>{line}</span>)}
              {contact.map((line) => <span key={line}>{line}</span>)}
              {draft.gstin.trim() ? <span className="st-paper-gstin">GSTIN {draft.gstin.trim().toUpperCase()}</span> : null}
            </div>
            <div className="st-paper-doc">
              <span className="st-paper-kind">INVOICE</span>
              <span>{(draft.invoicePrefix.trim() || 'INV').toUpperCase()}/{fy}/00042</span>
            </div>
          </div>
          <div className="st-paper-rule" />
          <div className="st-paper-lines" aria-hidden="true"><i /><i /><i /></div>
          {draft.footnote.trim() ? <div className="st-paper-foot">{draft.footnote.trim()}</div> : null}
        </div>
        {!lines.length ? <p className="st-preview-note">No address is set: invoices print the company name without one.</p> : null}
      </aside>
    </div>
  );
}

function SecretRow({ path, label, state, value, clearing, error, readOnly, onStart, onChange, onCancel, onClear }) {
  const replacing = value !== undefined;
  const where = state?.source === 'env' ? 'Set in server config' : 'Set';
  return (
    <div className={`st-secret${error ? ' has-error' : ''}`}>
      <div className="st-secret-label">{label}</div>
      {replacing ? (
        <div className="st-secret-edit">
          <input
            type="password" className="st-input st-mono" autoComplete="new-password" autoFocus spellCheck={false}
            aria-label={`New ${label}`} placeholder={`Paste the new ${label.toLowerCase()}`} value={value} onChange={(e) => onChange(path, e.target.value)}
          />
          <button type="button" className="st-btn st-btn--ghost" onClick={() => onCancel(path)}>Cancel</button>
        </div>
      ) : clearing ? (
        <div className="st-secret-state">
          <span className="st-pill st-pill--warn">Will be removed on save</span>
          <button type="button" className="st-btn st-btn--ghost" onClick={() => onCancel(path)}>Keep</button>
        </div>
      ) : (
        <div className="st-secret-state">
          {state?.set
            ? <span className="st-pill st-pill--ok" title={state.source === 'env' ? 'This value comes from the server configuration. Replacing it here takes over.' : undefined}><Icon className="ti ti-lock" /> {state.hint ? `${where} (ends in ${state.hint})` : where}</span>
            : <span className="st-pill st-pill--off">Not set</span>}
          {!readOnly ? (
            <span className="st-secret-actions">
              <button type="button" className="st-btn st-btn--ghost" onClick={() => onStart(path)}>{state?.set ? 'Replace' : 'Set'}</button>
              {state?.source === 'saved' ? <button type="button" className="st-btn st-btn--ghost st-btn--danger" onClick={() => onClear(path)}>Remove</button> : null}
            </span>
          ) : null}
        </div>
      )}
      {error ? <span className="st-error" role="alert">{error}</span> : null}
    </div>
  );
}

function ModeList({ title, hint, rows, errors, prefix, listError, readOnly, onChange, fixedCodes, onAdd, onRemove }) {
  return (
    <div className="st-block">
      <div className="st-block-head">
        <div>
          <h4>{title}</h4>
          <p>{hint}</p>
        </div>
        {onAdd && !readOnly ? <button type="button" className="st-btn" onClick={onAdd}><Icon className="ti ti-plus" /> Add mode</button> : null}
      </div>
      {listError ? <div className="st-error st-error--block" role="alert">{listError}</div> : null}
      <div className="st-list">
        {rows.map((row, index) => (
          <div key={row.id} className={`st-row st-row--mode${row.active ? '' : ' is-off'}`}>
            <RowMoves index={index} count={rows.length} disabled={readOnly} onMove={(delta) => onChange(moved(rows, index, delta))} />
            <div className="st-row-main">
              <input
                type="text" className="st-input" maxLength={fixedCodes || !row.isNew ? 40 : 30} aria-label="Label" placeholder="Label" value={row.label} disabled={readOnly}
                onChange={(e) => onChange(rows.map((r) => (r.id === row.id ? { ...r, label: e.target.value } : r)))}
              />
              {errors[`${prefix}.${index}.label`] ? <span className="st-error" role="alert">{errors[`${prefix}.${index}.label`]}</span> : null}
            </div>
            <code className="st-code" title="The code stored on each payment">{row.isNew ? (row.label.trim() || 'new') : row.code}</code>
            <span className="st-toggle-cell">
              <Switch checked={row.active} disabled={readOnly} label={row.active ? 'Offered' : 'Not offered'} onChange={(active) => onChange(rows.map((r) => (r.id === row.id ? { ...r, active } : r)))} />
              <span className="st-toggle-text">{row.active ? 'Offered' : 'Off'}</span>
            </span>
            {onRemove && !readOnly
              ? <button type="button" className="st-icon-btn st-icon-btn--danger" onClick={() => onRemove(row)} aria-label={`Remove ${row.label || 'mode'}`} title="Remove"><Icon className="ti ti-trash" /></button>
              : <span className="st-icon-gap" />}
          </div>
        ))}
      </div>
    </div>
  );
}

function PaymentsSection({ draft, set, errors, readOnly, values, dirty, canEdit }) {
  const without = (path) => { const { [path]: _dropped, ...rest } = draft.secrets; return rest; };
  const setSecret = (path, value) => set({ secrets: { ...draft.secrets, [path]: value }, clear: draft.clear.filter((p) => p !== path) });
  const cancelSecret = (path) => set({ secrets: without(path), clear: draft.clear.filter((p) => p !== path) });
  const clearSecret = (path) => set({ secrets: without(path), clear: [...draft.clear.filter((p) => p !== path), path] });

  // What the server says about each gateway: whether its SAVED credentials are complete,
  // the webhook address to give it, and the events to subscribe to.
  const [gatewayStatus, setGatewayStatus] = useState(null); // name -> row
  const [gatewayError, setGatewayError] = useState('');
  const [testing, setTesting] = useState('');               // the gateway being tested
  const [results, setResults] = useState({});               // name -> { ok, message, detail } | 'copy:<name>' -> { ok, message }

  const loadGateways = useCallback(async () => {
    try {
      const data = await loadPaymentGateways();
      setGatewayStatus(Object.fromEntries((data.gateways || []).map((row) => [row.name, row])));
      setGatewayError('');
    } catch (error) {
      setGatewayError(apiError(error, 'Could not read the state of the payment gateways.').message);
    }
  }, []);

  // The saved credentials decide the state: read it again whenever they change.
  useEffect(() => { loadGateways(); }, [loadGateways, values]);

  // A real, authenticated READ at the gateway with the saved credentials. It creates no link and takes no payment.
  async function testGateway(name) {
    setTesting(name);
    setResults((cur) => ({ ...cur, [name]: null }));
    try {
      const result = await testPaymentGateway(name);
      setResults((cur) => ({ ...cur, [name]: result }));
    } catch (error) {
      setResults((cur) => ({ ...cur, [name]: { ok: false, message: apiError(error, 'Could not run the check.').message } }));
    } finally {
      setTesting('');
    }
  }

  async function copyWebhook(name, url) {
    try {
      await navigator.clipboard.writeText(url);
      setResults((cur) => ({ ...cur, [`copy:${name}`]: { ok: true, message: 'Copied.' } }));
    } catch (_error) {
      setResults((cur) => ({ ...cur, [`copy:${name}`]: { ok: false, message: 'Could not copy. Select the address and copy it by hand.' } }));
    }
  }

  async function removeHostelMode(row) {
    if (!row.isNew && !(await confirmDialog({
      title: 'Remove payment mode', danger: true, confirmLabel: 'Remove',
      message: `Remove “${row.label}” from the Hostel Fee payment modes? Payments already recorded with it keep it. If it was ever used, turning it off instead keeps its label for those records.`,
    }))) return;
    set({ hostelFeeModes: draft.hostelFeeModes.filter((r) => r.id !== row.id) });
  }

  return (
    <div className="st-stack">
      <ModeList
        title="Hostel Fee payment modes" hint="Offered when a Hostel Fee payment is recorded."
        rows={draft.hostelFeeModes} errors={errors} prefix="hostelFeeModes" listError={errors.hostelFeeModes} readOnly={readOnly}
        onChange={(hostelFeeModes) => set({ hostelFeeModes })}
        onAdd={() => set({ hostelFeeModes: [...draft.hostelFeeModes, { id: rowId(), code: '', label: '', active: true, isNew: true }] })}
        onRemove={removeHostelMode}
      />
      <ModeList
        title="Order and fee installment payment modes" hint="Offered for manual orders and when a fee payment is recorded. The codes are fixed; choose the label, the order and which are offered."
        rows={draft.orderModes} errors={errors} prefix="orderModes" listError={errors.orderModes} readOnly={readOnly} fixedCodes
        onChange={(orderModes) => set({ orderModes })}
      />

      <div className="st-block">
        <div className="st-block-head">
          <div>
            <h4>Payment gateways</h4>
            <p>The gateway a payment link is made with when staff do not choose one, and each gateway’s credentials.</p>
          </div>
        </div>
        <div className="st-form">
          <Field label="Default payment-link gateway" error={errors.defaultGateway} hint="If the default is not set up, the first gateway that is set up is used.">
            <Select value={draft.defaultGateway} disabled={readOnly} onChange={(e) => set({ defaultGateway: e.target.value })} aria-label="Default payment-link gateway">
              {GATEWAYS.map((gateway) => <option key={gateway.value} value={gateway.value}>{gateway.name}{gatewayStatus?.[gateway.value]?.configured === false ? ' (not set up)' : ''}</option>)}
            </Select>
          </Field>
        </div>
        {gatewayError ? <div className="st-error st-error--block" role="alert">{gatewayError}</div> : null}
        <div className="st-gateways">
          {GATEWAYS.map((gateway) => {
            const state = gatewayStatus?.[gateway.value];
            const result = results[gateway.value];
            const copied = results[`copy:${gateway.value}`];
            return (
            <div key={gateway.id} className="st-gateway" data-gateway={gateway.value}>
              <div className="st-gateway-head">
                <strong>{gateway.name}</strong>
                {state ? (
                  state.configured
                    ? <span className="st-pill st-pill--ok"><Icon className="ti ti-check" /> Set up</span>
                    : <span className="st-pill st-pill--off">Not set up</span>
                ) : null}
                {draft.defaultGateway === gateway.value ? <span className="st-pill st-pill--brand">Default</span> : null}
              </div>
              <p className="st-gateway-note">{gateway.note}</p>
              {gateway.fields.map(([field, label]) => {
                const path = `${gateway.id}.${field}`;
                return (
                  <SecretRow
                    key={path} path={path} label={label} state={values?.[gateway.id]?.[field]} value={draft.secrets[path]} clearing={draft.clear.includes(path)} error={errors[path]} readOnly={readOnly}
                    onStart={(p) => setSecret(p, '')} onChange={setSecret} onCancel={cancelSecret} onClear={clearSecret}
                  />
                );
              })}

              {canEdit ? (
                <div className="st-secret-actions st-integration-actions">
                  <button type="button" className="st-btn st-btn--ghost" disabled={readOnly || dirty || !!testing || !state?.configured} onClick={() => testGateway(gateway.value)} title={state && !state.configured ? 'Enter and save the credentials first' : undefined}>
                    <Icon className={`ti ${testing === gateway.value ? 'ti-reload st-spin' : 'ti-shield-check'}`} /> {testing === gateway.value ? 'Checking…' : 'Test connection'}
                  </button>
                </div>
              ) : null}
              {canEdit && dirty ? <span className="st-hint">Save your changes to test the connection.</span> : null}
              {canEdit && !dirty && state && !state.configured ? <span className="st-hint">{gateway.needs}</span> : null}
              {canEdit && !dirty && state?.configured && !result ? <span className="st-hint">The test signs in to {gateway.name} with the saved credentials and reads one record. It creates no link and takes no payment.</span> : null}
              {result ? (
                <div className={result.ok ? 'st-note' : 'st-error st-error--block'} role="status" data-testid={`gateway-test-${gateway.value}`}>
                  {result.ok ? <Icon className="ti ti-check" /> : null} {result.message}{result.detail ? ` ${result.detail}` : ''}
                </div>
              ) : null}

              {state ? (
                <div className="st-webhook">
                  <div className="st-secret-label">Webhook address for the {gateway.name} dashboard</div>
                  <div className="st-secret-state">
                    <code className="st-code st-mono" data-testid={`gateway-webhook-${gateway.value}`}>{state.webhookUrl}</code>
                    <button type="button" className="st-btn st-btn--ghost" onClick={() => copyWebhook(gateway.value, state.webhookUrl)}><Icon className="ti ti-files" /> Copy</button>
                  </div>
                  {copied ? <span className={copied.ok ? 'st-hint' : 'st-error'}>{copied.message}</span> : null}
                  <span className="st-hint">{gateway.webhookHelp} Subscribe it to: {state.webhookEvents.map((event, index) => <React.Fragment key={event}>{index ? ', ' : ''}<code>{event}</code></React.Fragment>)}.</span>
                  {!state.webhookUrlReachable ? <span className="st-hint">This console is connected to a server address a gateway cannot reach from the internet (not public https). On the live site this shows the public address.</span> : null}
                  {state.configured && !state.webhookSecretSet ? <span className="st-error">No {gateway.webhookSecretName} is saved, so every webhook from {gateway.name} is refused: a paid link is then only noticed when staff press “Check status”.</span> : null}
                </div>
              ) : null}
            </div>
            );
          })}
        </div>
        <p className="st-note"><Icon className="ti ti-lock" /> Credentials are stored encrypted and are never shown again, here or anywhere else. To change one, replace it. Removing a saved one falls back to the server configuration, if it has one.</p>
      </div>
    </div>
  );
}

// Booking with Delhivery when an order is dispatched by it: the account's API
// token, the warehouse it picks up from, and what a consignment is sent as.
function DelhiveryBlock({ draft, set, errors, readOnly, values, dirty, canEdit }) {
  const delhivery = draft.delhivery;
  const patch = (change) => set({ delhivery: { ...delhivery, ...change } });
  const without = (path) => { const { [path]: _dropped, ...rest } = draft.secrets; return rest; };
  const setSecret = (path, value) => set({ secrets: { ...draft.secrets, [path]: value }, clear: draft.clear.filter((p) => p !== path) });
  const cancelSecret = (path) => set({ secrets: without(path), clear: draft.clear.filter((p) => p !== path) });
  const clearSecret = (path) => set({ secrets: without(path), clear: [...draft.clear.filter((p) => p !== path), path] });

  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState(null); // { ok, message, detail }
  const tokenSet = !!values?.delhivery?.apiToken?.set;
  const onList = draft.couriers.find((row) => row.code === DELHIVERY_COURIER);

  // A real, authenticated READ at Delhivery with the saved token. Nothing is booked.
  async function test() {
    setTesting(true);
    setResult(null);
    try {
      setResult(await testDelhivery());
    } catch (error) {
      setResult({ ok: false, message: apiError(error, 'Could not run the check.').message });
    } finally {
      setTesting(false);
    }
  }

  return (
    <div className="st-block">
      <div className="st-block-head">
        <div>
          <h4>Delhivery booking</h4>
          <p>When an order is dispatched by Delhivery without a tracking number, the consignment is booked with Delhivery and the AWB it gives is saved as the tracking number.</p>
        </div>
        <span className="st-toggle-cell">
          <Switch checked={delhivery.enabled} disabled={readOnly} label={`Booking with Delhivery is ${delhivery.enabled ? 'on' : 'off'}`} onChange={(enabled) => patch({ enabled })} />
          <span className="st-toggle-text">{delhivery.enabled ? 'On' : 'Off'}</span>
        </span>
      </div>
      {delhivery.enabled && !onList ? <div className="st-error st-error--block" role="alert">There is no courier with the code DELHIVERY on the list above. Add a courier named “Delhivery” for booking to apply.</div> : null}
      {delhivery.enabled && onList && !onList.active ? <div className="st-error st-error--block" role="alert">Delhivery is switched off on the list above, so staff cannot choose it.</div> : null}
      <div className="st-gateway st-gateway--flat">
        <SecretRow
          path="delhivery.apiToken" label="API token" state={values?.delhivery?.apiToken} value={draft.secrets['delhivery.apiToken']} clearing={draft.clear.includes('delhivery.apiToken')} error={errors['delhivery.apiToken']} readOnly={readOnly}
          onStart={(p) => setSecret(p, '')} onChange={setSecret} onCancel={cancelSecret} onClear={clearSecret}
        />
        <div className="st-form st-form--grid st-delhivery-fields">
          <Field label="Pickup location" required={delhivery.enabled} error={errors['delhivery.pickupLocation']} hint="The warehouse name exactly as it is registered in your Delhivery account. Capitals and spaces matter.">
            <input type="text" className="st-input" maxLength={100} value={delhivery.pickupLocation} disabled={readOnly} placeholder="e.g. Crispr Calicut Warehouse" onChange={(e) => patch({ pickupLocation: e.target.value })} />
          </Field>
          <Field label="Environment" error={errors['delhivery.environment']} hint={delhivery.environment === 'test' ? 'Staging: bookings are not picked up. Needs a staging token.' : 'Every dispatch by Delhivery books a real consignment.'}>
            <Select value={delhivery.environment} disabled={readOnly} onChange={(e) => patch({ environment: e.target.value })} aria-label="Delhivery environment">
              <option value="live">Live</option>
              <option value="test">Test (staging)</option>
            </Select>
          </Field>
          <Field label="Shipping mode" error={errors['delhivery.shippingMode']}>
            <Select value={delhivery.shippingMode} disabled={readOnly} onChange={(e) => patch({ shippingMode: e.target.value })} aria-label="Delhivery shipping mode">
              <option value="Surface">Surface</option>
              <option value="Express">Express (air)</option>
            </Select>
          </Field>
          <Field label="Default packed weight" required error={errors['delhivery.defaultWeightGrams']} hint="Offered on each dispatch; staff can change it for a heavier parcel.">
            <span className="st-affix">
              <input type="text" inputMode="numeric" className="st-input" maxLength={5} value={delhivery.weightText} disabled={readOnly} onChange={(e) => patch({ weightText: e.target.value.replace(/\D/g, '') })} />
              <span className="st-affix-text">g</span>
            </span>
          </Field>
        </div>
        {canEdit ? (
          <div className="st-secret-actions st-integration-actions">
            <button type="button" className="st-btn st-btn--ghost" disabled={readOnly || dirty || testing || !tokenSet} onClick={test} title={!tokenSet ? 'Enter and save the API token first' : undefined}>
              <Icon className={`ti ${testing ? 'ti-reload st-spin' : 'ti-shield-check'}`} /> {testing ? 'Checking…' : 'Test connection'}
            </button>
          </div>
        ) : null}
        {canEdit && dirty ? <span className="st-hint">Save your changes to test the connection.</span> : null}
        {canEdit && !dirty && !tokenSet ? <span className="st-hint">Enter and save the API token (Delhivery One → Settings → API Setup) to book from here.</span> : null}
        {canEdit && !dirty && tokenSet && !result ? <span className="st-hint">The test reads one PIN code from Delhivery with the saved token. It books nothing.</span> : null}
        {result ? (
          <div className={result.ok ? 'st-note' : 'st-error st-error--block'} role="status" data-testid="delhivery-test">
            {result.ok ? <Icon className="ti ti-check" /> : null} {result.message}{result.detail ? ` ${result.detail}` : ''}
          </div>
        ) : null}
      </div>
      <p className="st-note"><Icon className="ti ti-info-alt" /> The consignment is booked as prepaid, to the delivery address of the order. If Delhivery refuses it, the order is not dispatched and the reason is shown. A tracking number typed on the dispatch form means it was booked by hand: nothing is booked then.</p>
    </div>
  );
}

function DeliverySection({ draft, set, errors, readOnly, values, dirty, canEdit }) {
  const rows = draft.couriers;
  const patch = (id, change) => set({ couriers: rows.map((row) => (row.id === id ? { ...row, ...change } : row)) });

  async function remove(row) {
    if (!row.isNew && !(await confirmDialog({
      title: 'Remove courier', danger: true, confirmLabel: 'Remove',
      message: `Remove “${row.name}” from the couriers? Orders already dispatched with it keep its name. To stop offering it without removing it, turn it off instead.`,
    }))) return;
    set({ couriers: rows.filter((r) => r.id !== row.id) });
  }

  function add() {
    // New couriers go above "Other", which stays last.
    const other = rows.findIndex((row) => row.code === OTHER_COURIER);
    const next = [...rows];
    next.splice(other === -1 ? rows.length : other, 0, { id: rowId(), code: '', name: '', active: true, trackingRequired: true, isNew: true });
    set({ couriers: next });
  }

  return (
    <div className="st-stack">
    <div className="st-block">
      <div className="st-block-head">
        <div>
          <h4>Couriers</h4>
          <p>Offered when a delivery order is dispatched. “Tracking required” means staff must enter a tracking number for that courier.</p>
        </div>
        {!readOnly ? <button type="button" className="st-btn" onClick={add}><Icon className="ti ti-plus" /> Add courier</button> : null}
      </div>
      {errors.couriers ? <div className="st-error st-error--block" role="alert">{errors.couriers}</div> : null}
      <div className="st-list">
        <div className="st-row st-row--courier st-row--head" aria-hidden="true">
          <span /><span>Courier</span><span>Tracking required</span><span>Offered</span><span />
        </div>
        {rows.map((row, index) => {
          const isOther = row.code === OTHER_COURIER;
          const error = errors[`couriers.${index}.name`] || errors[`couriers.${index}.code`];
          return (
            <div key={row.id} className={`st-row st-row--courier${row.active ? '' : ' is-off'}`}>
              <RowMoves index={index} count={rows.length} disabled={readOnly} onMove={(delta) => set({ couriers: moved(rows, index, delta) })} />
              <div className="st-row-main">
                <input type="text" className="st-input" maxLength={60} aria-label="Courier name" placeholder="Courier name" value={row.name} disabled={readOnly} onChange={(e) => patch(row.id, { name: e.target.value })} />
                {error ? <span className="st-error" role="alert">{error}</span> : null}
                {isOther ? <span className="st-hint">Always offered, for a carrier that is not on this list. It cannot be removed.</span> : null}
              </div>
              <span className="st-toggle-cell">
                <Switch checked={row.trackingRequired} disabled={readOnly || isOther} label={`Tracking number ${row.trackingRequired ? 'required' : 'not required'} for ${row.name || 'this courier'}`} onChange={(trackingRequired) => patch(row.id, { trackingRequired })} />
                <span className="st-toggle-text">{row.trackingRequired ? 'Required' : 'Not required'}</span>
              </span>
              <span className="st-toggle-cell">
                <Switch checked={row.active} disabled={readOnly || isOther} label={`${row.name || 'This courier'} is ${row.active ? 'offered' : 'not offered'}`} onChange={(active) => patch(row.id, { active })} />
                <span className="st-toggle-text">{row.active ? 'Offered' : 'Off'}</span>
              </span>
              {isOther || readOnly
                ? <span className="st-icon-gap" title={isOther ? 'The “Other” courier cannot be removed' : undefined}>{isOther ? <Icon className="ti ti-lock" /> : null}</span>
                : <button type="button" className="st-icon-btn st-icon-btn--danger" onClick={() => remove(row)} aria-label={`Remove ${row.name || 'courier'}`} title="Remove"><Icon className="ti ti-trash" /></button>}
            </div>
          );
        })}
      </div>
    </div>
    <DelhiveryBlock draft={draft} set={set} errors={errors} readOnly={readOnly} values={values} dirty={dirty} canEdit={canEdit} />
    </div>
  );
}

function CatalogSection({ draft, set, errors, readOnly }) {
  const rows = draft.chargeTypes;
  const patch = (id, change) => set({ chargeTypes: rows.map((row) => (row.id === id ? { ...row, ...change } : row)) });

  async function remove(row) {
    if (!row.isNew && !(await confirmDialog({
      title: 'Remove charge type', danger: true, confirmLabel: 'Remove',
      message: `Remove “${row.label}” (${row.code}) from the charge types? Catalog items that already carry it keep it. To stop offering it for new items, turn it off instead.`,
    }))) return;
    set({ chargeTypes: rows.filter((r) => r.id !== row.id) });
  }

  return (
    <div className="st-block">
      <div className="st-block-head">
        <div>
          <h4>Charge types</h4>
          <p>The taxes and extra charges that can be attached to a catalog item, with the value each starts with. Enter a percentage as 5 or 5.25, and a flat charge in {instituteCurrency()}.</p>
        </div>
        {!readOnly ? (
          <button type="button" className="st-btn" onClick={() => set({ chargeTypes: [...rows, { id: rowId(), code: '', label: '', type: 'EXTRA', mode: 'PERCENTAGE', valueText: '', defaultValue: 0, active: true, isNew: true }] })}>
            <Icon className="ti ti-plus" /> Add charge type
          </button>
        ) : null}
      </div>
      {errors.chargeTypes ? <div className="st-error st-error--block" role="alert">{errors.chargeTypes}</div> : null}
      {!rows.length ? <p className="st-empty">No charge types. Catalog items can carry no tax or extra charge until one is added.</p> : null}
      <div className="st-list">
        {rows.map((row, index) => {
          const percent = row.mode === 'PERCENTAGE';
          const stored = percent ? percentToStored(row.valueText) : rupeesToStored(row.valueText);
          return (
            <div key={row.id} className={`st-charge${row.active ? '' : ' is-off'}`}>
              <div className="st-charge-top">
                <RowMoves index={index} count={rows.length} disabled={readOnly} onMove={(delta) => set({ chargeTypes: moved(rows, index, delta) })} />
                <Field label="Label" required error={errors[`chargeTypes.${index}.label`]}>
                  <input type="text" className="st-input" maxLength={60} value={row.label} disabled={readOnly} placeholder="e.g. Total GST" onChange={(e) => patch(row.id, { label: e.target.value })} />
                </Field>
                <Field label="Code" required error={errors[`chargeTypes.${index}.code`]} hint={row.isNew ? 'Cannot be changed after saving.' : undefined}>
                  <input type="text" className="st-input st-mono" maxLength={30} value={row.code} disabled={readOnly || !row.isNew} placeholder="e.g. GST" onChange={(e) => patch(row.id, { code: e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, '') })} />
                </Field>
                <span className="st-toggle-cell st-toggle-cell--top">
                  <Switch checked={row.active} disabled={readOnly} label={`${row.label || 'This charge'} is ${row.active ? 'offered' : 'not offered'}`} onChange={(active) => patch(row.id, { active })} />
                  <span className="st-toggle-text">{row.active ? 'Offered' : 'Off'}</span>
                </span>
                {!readOnly
                  ? <button type="button" className="st-icon-btn st-icon-btn--danger" onClick={() => remove(row)} aria-label={`Remove ${row.label || 'charge type'}`} title="Remove"><Icon className="ti ti-trash" /></button>
                  : <span className="st-icon-gap" />}
              </div>
              <div className="st-charge-bottom">
                <Field label="Kind">
                  <Select value={row.type} disabled={readOnly} onChange={(e) => patch(row.id, { type: e.target.value })} aria-label="Kind of charge">
                    <option value="TAX">Tax</option>
                    <option value="EXTRA">Extra charge</option>
                  </Select>
                </Field>
                <Field label="Calculated as">
                  <Select value={row.mode} disabled={readOnly} onChange={(e) => patch(row.id, { mode: e.target.value, valueText: '' })} aria-label="How the charge is calculated">
                    <option value="PERCENTAGE">Percentage of the price</option>
                    <option value="FLAT">Flat amount</option>
                  </Select>
                </Field>
                <Field
                  label={percent ? 'Default value (%)' : `Default value (${currencySymbol()})`} required error={errors[`chargeTypes.${index}.defaultValue`]}
                  hint={stored === null ? undefined : percent ? `${storedToInput(stored)}% of the price` : `${formatMoney(stored)} per item`}
                >
                  <span className="st-affix">
                    {!percent ? <span className="st-affix-text">{currencySymbol()}</span> : null}
                    <input type="text" inputMode="decimal" className="st-input" maxLength={10} value={row.valueText} disabled={readOnly} placeholder={percent ? '18' : '50.00'} onChange={(e) => patch(row.id, { valueText: e.target.value })} />
                    {percent ? <span className="st-affix-text">%</span> : null}
                  </span>
                </Field>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function IntegrationsSection({ draft, set, errors, readOnly, values, dirty, canEdit, adopt }) {
  const without = (path) => { const { [path]: _dropped, ...rest } = draft.secrets; return rest; };
  const setSecret = (path, value) => set({ secrets: { ...draft.secrets, [path]: value }, clear: draft.clear.filter((p) => p !== path) });
  const cancelSecret = (path) => set({ secrets: without(path), clear: draft.clear.filter((p) => p !== path) });
  const clearSecret = (path) => set({ secrets: without(path), clear: [...draft.clear.filter((p) => p !== path), path] });

  const [status, setStatus] = useState(null);
  const [statusError, setStatusError] = useState('');
  const [busy, setBusy] = useState('');       // "<service>:test" | "<service>:connect"
  const [results, setResults] = useState({}); // service -> { ok, message }
  const waiting = useRef('');                 // the service whose Google tab is open

  const loadStatus = useCallback(async () => {
    try {
      setStatus(await loadIntegrationStatus());
      setStatusError('');
    } catch (error) {
      setStatusError(apiError(error, 'Could not check the connections.').message);
    }
  }, []);

  // The saved keys decide the status: read it again whenever they change.
  useEffect(() => { loadStatus(); }, [loadStatus, values]);

  // Back from Google's consent tab: pick up the refresh token it stored.
  const refreshAfterConnect = useCallback(async (service, ok) => {
    waiting.current = '';
    try {
      const data = await loadSettings();
      adopt('integrations', data.groups.integrations);
    } catch (_error) { /* the status below still tells the truth */ }
    await loadStatus();
    if (ok !== undefined) {
      const name = GOOGLE_SERVICES.find((g) => g.id === service)?.name || 'The service';
      setResults((cur) => ({ ...cur, [service]: ok ? { ok: true, message: `${name} is connected.` } : { ok: false, message: `${name} was not connected. See the Google tab for the reason, then try again.` } }));
    }
  }, [adopt, loadStatus]);

  useEffect(() => {
    function onMessage(event) {
      if (event.data?.type !== 'crispr-integration' || !waiting.current) return;
      refreshAfterConnect(event.data.service || waiting.current, !!event.data.ok);
    }
    function onFocus() {
      if (waiting.current) refreshAfterConnect(waiting.current);
    }
    window.addEventListener('message', onMessage);
    window.addEventListener('focus', onFocus);
    return () => { window.removeEventListener('message', onMessage); window.removeEventListener('focus', onFocus); };
  }, [refreshAfterConnect]);

  async function test(service) {
    setBusy(`${service}:test`);
    try {
      const result = await testIntegration(service);
      setResults((cur) => ({ ...cur, [service]: result }));
    } catch (error) {
      setResults((cur) => ({ ...cur, [service]: { ok: false, message: apiError(error, 'Could not run the check.').message } }));
    } finally {
      setBusy('');
    }
  }

  async function connect(service) {
    // Opened before the request so the browser does not block it as a pop-up.
    const tab = window.open('', '_blank');
    setBusy(`${service}:connect`);
    try {
      const { url } = await connectIntegration(service);
      waiting.current = service;
      if (tab) tab.location.href = url; else window.location.href = url;
      setResults((cur) => ({ ...cur, [service]: { ok: null, message: 'Finish signing in on the Google tab. This page updates when you come back.' } }));
    } catch (error) {
      if (tab) tab.close();
      setResults((cur) => ({ ...cur, [service]: { ok: false, message: apiError(error, 'Could not start the Google sign-in.').message } }));
    } finally {
      setBusy('');
    }
  }

  async function copyRedirect() {
    try {
      await navigator.clipboard.writeText(status.redirectUri);
      setResults((cur) => ({ ...cur, redirect: { ok: true, message: 'Copied.' } }));
    } catch (_error) {
      setResults((cur) => ({ ...cur, redirect: { ok: false, message: 'Could not copy. Select the address and copy it by hand.' } }));
    }
  }

  return (
    <div className="st-stack">
      <div className="st-block">
        <div className="st-block-head">
          <div>
            <h4>Before you start</h4>
            <p>In Google Cloud, create an OAuth client of type “Web application” and add this address to its authorised redirect URIs. Enable the Google Meet REST API and the YouTube Data API v3 on the same project.</p>
          </div>
        </div>
        <div className="st-secret">
          <div className="st-secret-label">Redirect URI</div>
          <div className="st-secret-state">
            <code className="st-code st-mono">{status?.redirectUri || (statusError ? 'Unavailable' : 'Loading…')}</code>
            {status?.redirectUri ? <button type="button" className="st-btn st-btn--ghost" onClick={copyRedirect}><Icon className="ti ti-files" /> Copy</button> : null}
          </div>
          {results.redirect ? <span className={results.redirect.ok ? 'st-hint' : 'st-error'}>{results.redirect.message}</span> : null}
        </div>
        {statusError ? <div className="st-error st-error--block" role="alert">{statusError}</div> : null}
      </div>

      <div className="st-gateways">
        {GOOGLE_SERVICES.map((service) => {
          const state = status?.[service.id];
          const result = results[service.id];
          const actionsOff = readOnly || dirty || !!busy;
          return (
            <div key={service.id} className="st-gateway">
              <div className="st-gateway-head">
                <strong>{service.name}</strong>
                {state ? (
                  state.connected
                    ? <span className="st-pill st-pill--ok"><Icon className="ti ti-check" /> Connected</span>
                    : <span className="st-pill st-pill--off">{state.hasClient ? 'No Google account connected' : 'Not set up'}</span>
                ) : null}
              </div>
              <p className="st-gateway-note">{service.note}{service.clientHint ? ` ${service.clientHint}` : ''}</p>
              {service.fields.map(([field, label]) => {
                const path = `${service.id}.${field}`;
                return (
                  <SecretRow
                    key={path} path={path} label={label} state={values?.[service.id]?.[field]} value={draft.secrets[path]} clearing={draft.clear.includes(path)} error={errors[path]} readOnly={readOnly}
                    onStart={(p) => setSecret(p, '')} onChange={setSecret} onCancel={cancelSecret} onClear={clearSecret}
                  />
                );
              })}
              {canEdit ? (
                <div className="st-secret-actions st-integration-actions">
                  <button type="button" className="st-btn st-btn--primary" disabled={actionsOff || !state?.hasClient} onClick={() => connect(service.id)} title={!state?.hasClient ? 'Save the client ID and client secret first' : undefined}>
                    <Icon className={`ti ${busy === `${service.id}:connect` ? 'ti-reload st-spin' : 'ti-link'}`} /> {state?.connected ? 'Reconnect Google account' : 'Connect Google account'}
                  </button>
                  <button type="button" className="st-btn st-btn--ghost" disabled={actionsOff || !state?.hasClient} onClick={() => test(service.id)}>
                    <Icon className={`ti ${busy === `${service.id}:test` ? 'ti-reload st-spin' : 'ti-shield-check'}`} /> {busy === `${service.id}:test` ? 'Checking…' : 'Test connection'}
                  </button>
                </div>
              ) : null}
              {canEdit && dirty ? <span className="st-hint">Save your changes to connect or test.</span> : null}
              {canEdit && !dirty && state && !state.hasClient ? <span className="st-hint">Set and save the client ID and client secret, then connect the Google account. The refresh token is filled in for you.</span> : null}
              {result ? <div className={result.ok === false ? 'st-error st-error--block' : 'st-note'} role="status">{result.ok ? <Icon className="ti ti-check" /> : null} {result.message}</div> : null}
            </div>
          );
        })}
      </div>

      <div className="st-block">
        <div className="st-block-head">
          <div>
            <h4>How classes run</h4>
            <p>Applied to meetings and broadcasts created from now on.</p>
          </div>
        </div>
        <div className="st-form st-form--grid">
          <Field label="Who can join a Google Meet" error={errors.meetAccessType} hint="The live room only shows the Meet link to students it has let in.">
            <Select value={draft.meetAccessType} disabled={readOnly} onChange={(e) => set({ meetAccessType: e.target.value })} aria-label="Who can join a Google Meet">
              {MEET_ACCESS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </Select>
          </Field>
          <Field label="YouTube broadcast start" error={errors.youtubeGoLiveMode} hint="Automatic: the broadcast goes live when the encoder starts streaming and ends when it stops.">
            <Select value={draft.youtubeGoLiveMode} disabled={readOnly} onChange={(e) => set({ youtubeGoLiveMode: e.target.value })} aria-label="YouTube broadcast start">
              <option value="auto">Automatic, with the stream</option>
              <option value="manual">Manual, from the Live Class Scheduler</option>
            </Select>
          </Field>
        </div>
        <p className="st-note"><Icon className="ti ti-lock" /> Keys are stored encrypted and are never shown again. Removing a saved one falls back to the server configuration, if it has one. Razorpay keys are under Payment Settings.</p>
      </div>
    </div>
  );
}

// Every IANA zone the browser knows, with the saved one first added when it lacks it.
function timeZoneOptions(current) {
  let zones = [];
  try { zones = Intl.supportedValuesOf('timeZone'); } catch { zones = []; }
  return current && !zones.includes(current) ? [current, ...zones] : zones;
}

function LocalisationSection({ draft, set, errors, readOnly, values }) {
  const savedCurrency = String(values?.currency || '').toUpperCase();
  const currencyChanged = !!savedCurrency && draft.currency !== savedCurrency;
  const zones = useMemo(() => timeZoneOptions(draft.timezone), [draft.timezone]);
  const code = codeDigits(draft.countryCode);

  // The sample amount and moment as the draft would show them; '' while the locale cannot be read.
  let sampleDate = '';
  try {
    sampleDate = new Intl.DateTimeFormat(draft.locale.trim() || 'en', { timeZone: draft.timezone, day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(new Date());
  } catch { sampleDate = ''; }
  const info = CURRENCIES[draft.currency];
  const sampleMinor = 1234567 * 10 ** (info?.exponent ?? 2); // 12,34,567 whole units

  return (
    <div className="st-split">
      <div className="st-form st-form--grid">
        <Field label="Currency" required error={errors.currency} hint={currencyChanged ? 'It cannot change once amounts are stored in another currency: there is no conversion between currencies.' : 'What every new amount is charged, paid and stored in.'}>
          <Select value={draft.currency} disabled={readOnly} onChange={(e) => set({ currency: e.target.value })} aria-label="Currency">
            {draft.currency && !CURRENCIES[draft.currency] ? <option value={draft.currency}>{draft.currency}</option> : null}
            {Object.entries(CURRENCIES).map(([iso, c]) => <option key={iso} value={iso}>{iso} · {c.name} ({c.symbol.trim()})</option>)}
          </Select>
        </Field>
        <Field label="Locale" required error={errors.locale} hint="A language tag, such as en-IN, en-US or ar-AE: how dates and numbers are written.">
          <input type="text" className="st-input st-mono" maxLength={35} value={draft.locale} disabled={readOnly} placeholder="en-IN" onChange={(e) => set({ locale: e.target.value })} />
        </Field>
        <Field label="Timezone" required error={errors.timezone} hint="Decides the calendar day of everything: what today is, due dates, attendance, day filters.">
          <Select value={draft.timezone} disabled={readOnly} onChange={(e) => set({ timezone: e.target.value })} aria-label="Timezone">
            {zones.map((zone) => <option key={zone} value={zone}>{zone.replace(/_/g, ' ')}</option>)}
          </Select>
        </Field>
        <Field label="Country calling code" required error={errors.countryCode} hint="The code of a phone number entered without one, and the one forms start with.">
          <Select value={code} disabled={readOnly} onChange={(e) => set({ countryCode: e.target.value })} aria-label="Country calling code">
            {countryOptions(code).map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </Select>
        </Field>
        <p className="st-note st-field--wide"><Icon className="ti ti-info-alt" /> Amounts already stored keep their own currency. A timezone change moves which day a moment falls on from now on; the moments themselves do not change.</p>
      </div>

      <aside className="st-preview" aria-label="Preview" aria-live="polite">
        <div className="st-preview-title">Preview</div>
        <div className="st-paper">
          <div className="st-paper-from st-locale-sample">
            <span>Amount: <strong>{info ? formatMoney(sampleMinor, { currency: draft.currency }) : '…'}</strong></span>
            <span>Now: <strong>{sampleDate || '…'}</strong></span>
            <span>A number entered without a code: <strong>+{code || '…'}</strong></span>
          </div>
        </div>
      </aside>
    </div>
  );
}

const SECTION_VIEWS = { brand: BrandSection, invoice: InvoiceSection, payments: PaymentsSection, delivery: DeliverySection, catalog: CatalogSection, localisation: LocalisationSection, integrations: IntegrationsSection };

// ── Page ───────────────────────────────────────────────────────────────────
export default function SettingsPage() {
  const { can } = usePermission();
  const canEdit = can(PERMS.SETTINGS_EDIT);

  const [active, setActive] = useState(SECTIONS[0].id);
  const [groups, setGroups] = useState(null);   // as saved on the server
  const [saved, setSaved] = useState({});       // which groups were ever saved
  const [drafts, setDrafts] = useState({});
  const [clean, setClean] = useState({});       // fingerprint of each draft as loaded
  const [errors, setErrors] = useState({});     // by group
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState('');

  const [toasts, setToasts] = useState([]);
  const toastId = useRef(0);
  const toast = useCallback((type, title, message) => {
    toastId.current += 1;
    const id = toastId.current;
    setToasts((cur) => [...cur, { id, type, title, message }]);
    window.setTimeout(() => setToasts((cur) => cur.filter((t) => t.id !== id)), 5000);
  }, []);

  const adopt = useCallback((group, values) => {
    const draft = toDraft(group, values);
    setGroups((cur) => ({ ...(cur || {}), [group]: values }));
    setDrafts((cur) => ({ ...cur, [group]: draft }));
    setClean((cur) => ({ ...cur, [group]: fingerprint(draft) }));
    setErrors((cur) => ({ ...cur, [group]: {} }));
  }, []);

  const load = useCallback(async () => {
    setLoadError('');
    try {
      const data = await loadSettings();
      SECTIONS.forEach((section) => adopt(section.id, data.groups[section.id] || {}));
      setSaved(data.saved || {});
    } catch (error) {
      setLoadError(apiError(error, 'Could not load the settings.').message);
    }
  }, [adopt]);

  useEffect(() => { load(); }, [load]);

  const dirty = useMemo(() => {
    const map = {};
    SECTIONS.forEach((section) => { map[section.id] = !!drafts[section.id] && fingerprint(drafts[section.id]) !== clean[section.id]; });
    return map;
  }, [drafts, clean]);

  // Leaving the page with unsaved edits asks first.
  const anyDirty = Object.values(dirty).some(Boolean);
  useEffect(() => {
    if (!anyDirty) return undefined;
    const warn = (event) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [anyDirty]);

  const section = SECTIONS.find((s) => s.id === active);
  const draft = drafts[active];
  const sectionErrors = errors[active] || {};
  const View = SECTION_VIEWS[active];

  function setDraft(change) {
    setDrafts((cur) => ({ ...cur, [active]: { ...cur[active], ...change } }));
    // The messages were about what was typed before: they come back on the next save if still true.
    setErrors((cur) => (Object.keys(cur[active] || {}).length ? { ...cur, [active]: {} } : cur));
  }

  async function save(event) {
    event.preventDefault();
    if (!canEdit || saving) return;
    const { payload, errors: found } = toPayload(active, draft);
    if (Object.keys(found).length) {
      setErrors((cur) => ({ ...cur, [active]: found }));
      toast('error', 'Check the highlighted fields', Object.values(found)[0]);
      return;
    }

    setSaving(active);
    try {
      const result = await saveSettingsGroup(active, payload);
      adopt(active, result.values);
      setSaved((cur) => ({ ...cur, [active]: true }));
      // Every other screen reads the settings from the store: tell it now.
      await refreshSettings().catch(() => {});
      toast('success', 'Saved', `${section.label} saved.`);
    } catch (error) {
      const failure = apiError(error, 'Could not save the settings.');
      const fields = {};
      Object.entries(failure.fields || {}).forEach(([key, messages]) => { fields[key] = Array.isArray(messages) ? messages[0] : String(messages); });
      setErrors((cur) => ({ ...cur, [active]: fields }));
      toast('error', 'Not saved', failure.message);
    } finally {
      setSaving('');
    }
  }

  function discard() {
    adopt(active, groups[active]);
  }

  // Errors the section did not place next to a field (a server rule the form does not know).
  const shown = new Set(['brandName', 'companyName', 'addressLines', 'gstin', 'email', 'phone', 'phoneCountryCode', 'invoicePrefix', 'receiptPrefix', 'footnote', 'hostelFeeModes', 'orderModes', 'defaultGateway', 'couriers', 'chargeTypes', 'meetAccessType', 'youtubeGoLiveMode', 'currency', 'locale', 'timezone', 'countryCode', 'delhivery.pickupLocation', 'delhivery.environment', 'delhivery.shippingMode', 'delhivery.defaultWeightGrams', 'delhivery.apiToken']);
  const loose = Object.entries(sectionErrors).filter(([key]) => !shown.has(key) && !/^(hostelFeeModes|orderModes)\.\d+\.label$|^couriers\.\d+\.(name|code)$|^chargeTypes\.\d+\.(label|code|defaultValue)$|^(razorpay|zohoPayments|googleMeet|youtube)\.\w+$/.test(key));

  return (
    <section className="settings-page data-table-page">
      <ToastRegion toasts={toasts} onDismiss={(id) => setToasts((cur) => cur.filter((t) => t.id !== id))} />

      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="ti ti-adjustments" /></span>
          <div>
            <h2>Settings</h2>
            <p>How the console names itself, what invoices print, and what staff are offered when they take payments and dispatch orders.</p>
          </div>
        </div>
      </div>

      {loadError ? (
        <div className="st-load-error" role="alert">
          <Icon className="ti ti-alert" />
          <span>{loadError}</span>
          <button type="button" className="st-btn" onClick={load}><Icon className="ti ti-reload" /> Retry</button>
        </div>
      ) : null}

      {!loadError ? (
        <div className="st-layout">
          <nav className="st-nav" aria-label="Settings sections">
            {SECTIONS.map((item) => (
              <button key={item.id} type="button" className={`st-nav-item${item.id === active ? ' is-active' : ''}`} aria-current={item.id === active ? 'page' : undefined} onClick={() => setActive(item.id)}>
                <Icon className={`ti ${item.icon}`} />
                <span className="st-nav-label">{item.label}</span>
                {dirty[item.id] ? <span className="st-nav-dot" title="Unsaved changes" aria-label="Unsaved changes" /> : null}
              </button>
            ))}
          </nav>

          <form className="st-panel" onSubmit={save} noValidate aria-busy={!draft}>
            <header className="st-panel-head">
              <div>
                <h3>{section.label}</h3>
                <p>{section.blurb}</p>
              </div>
              {groups && !saved[active] ? <span className="st-pill st-pill--off" title="Nothing has been saved for this section yet: it shows the values the server was set up with.">Using defaults</span> : null}
            </header>

            {!draft ? (
              <div className="st-skeleton" aria-label="Loading"><i /><i /><i /></div>
            ) : (
              <>
                {!canEdit ? <p className="st-note st-note--warn"><Icon className="ti ti-lock" /> You can view these settings but not change them.</p> : null}
                {loose.length ? (
                  <div className="st-error st-error--block" role="alert">{loose.map(([key, message]) => <div key={key}>{message}</div>)}</div>
                ) : null}
                <View draft={draft} set={setDraft} errors={sectionErrors} readOnly={!canEdit || saving === active} values={groups?.[active]} dirty={dirty[active]} canEdit={canEdit} adopt={adopt} />
              </>
            )}

            {draft && canEdit ? (
              // A div, not a <footer>: the legacy stylesheet pins every <footer> to 32px high.
              <div className="st-panel-foot">
                <button type="submit" className="st-btn st-btn--primary" disabled={!dirty[active] || !!saving}>
                  <Icon className={`ti ${saving === active ? 'ti-reload st-spin' : 'ti-save'}`} /> {saving === active ? 'Saving…' : `Save ${section.label}`}
                </button>
                <button type="button" className="st-btn" disabled={!dirty[active] || !!saving} onClick={discard}>Discard changes</button>
                <span className={`st-foot-state${dirty[active] ? ' is-dirty' : ''}`} aria-live="polite">{dirty[active] ? 'Unsaved changes' : 'No changes to save'}</span>
              </div>
            ) : null}
          </form>
        </div>
      ) : null}
    </section>
  );
}
