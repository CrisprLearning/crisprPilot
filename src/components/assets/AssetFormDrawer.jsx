import React, { useMemo, useState } from 'react';
import DateInput from '../DatePicker';
import Icon from '../Icon';
import Select from '../Select';
import LocationPicker from '../LocationPicker';
import { apiErrorMessage, apiFieldErrors } from '../../lib/api';
import {
  ASSET_TYPE_OPTIONS, IMAGE_MAX_BYTES, PAYMENT_MODE_OPTIONS, addAsset, updateAsset, uploadImage, uploadInvoice, validateInvoiceFile,
} from '../../lib/assetsApi';
import {
  assetToDraft, draftToPayload, draftValues, newDraft, paiseToRupees, validateDraft,
} from '../../lib/assetModel';
import { compressImage } from '../../lib/imageCompress';
import useSubmitOnce from '../../lib/useSubmitOnce';
import { currencySymbol, formatMoney } from '../../lib/money';
import { currencyInfo, instituteLocale } from '../../lib/localisation';

function openDatePicker(event) {
  if (event.type === 'keydown') {
    if (event.key === 'Tab') return;
    event.preventDefault();
  }
  try { event.currentTarget.showPicker?.(); } catch (_) { /* already open or unsupported */ }
}

function isoLabel(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(instituteLocale(), { day: '2-digit', month: 'short', year: 'numeric' });
}

function Field({ label, required, error, hint, children, full }) {
  return (
    <label className={`field-cell${full ? ' full-span' : ''}`}>
      {children(label, required)}
      {error ? <span className="field-error">{error}</span> : hint ? <span className="as-hint">{hint}</span> : null}
    </label>
  );
}

function TextField({ draft, field, label, required, error, hint, full, onChange, ...rest }) {
  return (
    <Field error={error} hint={hint} full={full}>
      {() => (
        <div className={`float-field ${error ? 'has-error' : ''}`}>
          <input
            className="float-control"
            placeholder=" "
            value={draft[field]}
            onChange={(e) => onChange(field, e.target.value)}
            aria-label={label}
            aria-invalid={error ? true : undefined}
            {...rest}
          />
          <span className="float-label">{label}{required ? <span className="req"> *</span> : null}</span>
        </div>
      )}
    </Field>
  );
}

function DateField({ draft, field, label, error, hint, onChange }) {
  return (
    <Field error={error} hint={hint}>
      {() => (
        <div className={`float-field float-always date-custom ${error ? 'has-error' : ''}`}>
          <DateInput type="date" className="float-control" aria-label={label} aria-invalid={error ? true : undefined} value={draft[field]} onChange={(e) => onChange(field, e.target.value)} onClick={openDatePicker} onKeyDown={openDatePicker} />
          <span className="float-label">{label}<span className="req"> *</span></span>
          <span className={`date-display ${!draft[field] ? 'is-empty' : ''}`}>{draft[field] ? isoLabel(draft[field]) : 'Set a date'}</span>
        </div>
      )}
    </Field>
  );
}

/**
 * Add / Edit Asset, as a side drawer. A photo and an invoice PDF can be
 * picked here too; they upload once the asset is saved.
 */
export default function AssetFormDrawer({ asset, canUploadInvoice, onClose, onSaved, notify }) {
  const isEditing = Boolean(asset);
  const [draft, setDraft] = useState(() => (asset ? assetToDraft(asset) : newDraft()));
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [image, setImage] = useState(null); // { blob, fileName, previewUrl, originalBytes, compressed }
  const [imageBusy, setImageBusy] = useState(false);
  const [invoice, setInvoice] = useState(null);
  const submitOnce = useSubmitOnce();

  // The asset's own currency when editing; a new asset is in the institute's.
  const currency = asset?.currency;
  const values = useMemo(() => draftValues(draft), [draft]);

  function change(field, value) {
    setDraft((cur) => ({ ...cur, [field]: value }));
    setErrors((cur) => {
      if (!cur[field] && !(field === 'purchasedDate' && cur.putToUseDate)) return cur;
      const next = { ...cur };
      delete next[field];
      if (field === 'purchasedDate') delete next.putToUseDate;
      return next;
    });
  }

  async function pickImage(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setImageBusy(true);
    try {
      const out = await compressImage(file, IMAGE_MAX_BYTES);
      if (image?.previewUrl) URL.revokeObjectURL(image.previewUrl);
      setImage({ ...out, previewUrl: URL.createObjectURL(out.blob) });
      setErrors((cur) => { const n = { ...cur }; delete n.image; return n; });
    } catch (error) {
      setErrors((cur) => ({ ...cur, image: error.message }));
    } finally {
      setImageBusy(false);
    }
  }

  function pickInvoice(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const problem = validateInvoiceFile(file);
    if (problem) { setErrors((cur) => ({ ...cur, invoice: problem })); return; }
    setInvoice(file);
    setErrors((cur) => { const n = { ...cur }; delete n.invoice; return n; });
  }

  async function submit(event) {
    event.preventDefault();
    const found = validateDraft(draft);
    setErrors(found);
    if (Object.keys(found).length) {
      notify('info', 'Check the form', 'Fix the highlighted fields to save.');
      return;
    }
    // A ref guard (useSubmitOnce): two clicks in the same tick both see
    // `saving` as false, but only the first one gets through.
    submitOnce(save);
  }

  async function save(idempotencyKey) {
    setSaving(true);
    let saved;
    try {
      const payload = draftToPayload(draft);
      saved = isEditing ? await updateAsset(payload, { idempotencyKey }) : await addAsset(payload, { idempotencyKey });
    } catch (error) {
      const fields = apiFieldErrors(error);
      // The API names the manual value `currentValueOverride`; the form calls it `currentValue`.
      if (fields.currentValueOverride && !fields.currentValue) { fields.currentValue = fields.currentValueOverride; delete fields.currentValueOverride; }
      if (Object.keys(fields).length) setErrors(fields);
      notify('error', 'Could not save', apiErrorMessage(error, 'The asset was not saved.'));
      setSaving(false);
      throw error;
    }

    const problems = [];
    if (image) {
      try { saved = { ...saved, ...(await uploadImage(saved.id, image.blob, image.fileName)) }; } catch (error) { problems.push(`Image: ${apiErrorMessage(error)}`); }
    }
    if (invoice) {
      try { saved = { ...saved, ...(await uploadInvoice(saved.id, invoice)) }; } catch (error) { problems.push(`Invoice: ${apiErrorMessage(error)}`); }
    }
    setSaving(false);
    if (image?.previewUrl) URL.revokeObjectURL(image.previewUrl);
    notify(
      problems.length ? 'info' : 'success',
      isEditing ? 'Asset updated' : `Asset ${saved.assetCode || ''} added`,
      problems.length ? `Saved, but: ${problems.join(' · ')}` : `${saved.name} is saved.`,
    );
    onSaved(saved);
  }

  const close = () => { if (!saving) onClose(); };
  const totalLabel = values.excl === null && values.gst === null ? '—' : formatMoney(values.total, { currency });
  const pctSet = String(draft.yearlyDepreciationPercentage || '').trim() !== '' && Number(draft.yearlyDepreciationPercentage) > 0;

  return (
    <div className="legacy-modal-backdrop is-drawer drawer-wide active" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="legacy-modal-dialog" role="dialog" aria-modal="true" aria-label={isEditing ? 'Edit asset' : 'Add asset'}>
        <div className="legacy-modal-header">
          <h3>
            <Icon className={`ti ${isEditing ? 'ti-pencil' : 'ti-plus'}`} />
            {isEditing ? <>Edit Asset <span className="as-code-chip">{asset.assetCode}</span></> : 'Add Asset'}
          </h3>
          <button type="button" className="legacy-modal-close" onClick={close} disabled={saving} aria-label="Close"><Icon className="ti ti-close" /></button>
        </div>
        <form className="asset-modal-form form-modal" onSubmit={submit} noValidate>
          <div className="legacy-modal-body">
            {!isEditing ? <p className="as-lead">The Asset ID (A001, A002 …) is given when you save, and is what the QR sticker carries.</p> : null}

            <div className="asset-form-section">
              <div className="asset-form-section-title"><Icon className="ti ti-package" /> Basic Details</div>
              <div className="asset-form-grid">
                <TextField draft={draft} field="name" label="Asset Name" required error={errors.name} full maxLength={120} autoFocus={!isEditing} onChange={change} hint="e.g. HP Laptop, Projector, Whiteboard" />
                <Field error={errors.type}>
                  {() => (
                    <div className={`float-field float-always ${errors.type ? 'has-error' : ''}`}>
                      <Select className="float-control" value={draft.type} onChange={(e) => change('type', e.target.value)} aria-label="Type of asset">
                        <option value="">Select type</option>
                        {ASSET_TYPE_OPTIONS.map((o) => <option key={o.value} value={String(o.value)}>{o.label}</option>)}
                      </Select>
                      <span className="float-label">Type of Asset<span className="req"> *</span></span>
                    </div>
                  )}
                </Field>
                <TextField draft={draft} field="brand" label="Brand Name" error={errors.brand} maxLength={80} onChange={change} hint="e.g. HP, Dell, Godrej" />
                <TextField draft={draft} field="serialNumber" label="Serial Number / Code" error={errors.serialNumber} maxLength={80} onChange={change} hint="Recommended, e.g. SN-HP-2026-12345" />
                <label className="field-cell">
                  <span className="field-static-label">Location <span className="req">*</span></span>
                  <div className={errors.locationId ? 'as-picker-error' : ''}>
                    <LocationPicker
                      value={draft.locationId || null}
                      initialLabel={draft.locationLabel}
                      placeholder="Where it is primarily kept…"
                      onChange={(sel) => {
                        setDraft((cur) => ({ ...cur, locationId: sel ? String(sel.id) : '', locationLabel: sel ? sel.name : '' }));
                        setErrors((cur) => { const n = { ...cur }; delete n.locationId; return n; });
                      }}
                    />
                  </div>
                  {errors.locationId ? <span className="field-error">{errors.locationId}</span> : null}
                </label>
              </div>
            </div>

            <div className="asset-form-section">
              <div className="asset-form-section-title"><Icon className="ti ti-calendar" /> Dates</div>
              <div className="asset-form-grid">
                <DateField draft={draft} field="purchasedDate" label="Purchase / Invoice Date" error={errors.purchasedDate} hint="The exact date on the invoice" onChange={change} />
                <DateField draft={draft} field="putToUseDate" label="Date Put to Use" error={errors.putToUseDate} hint="Depreciation runs from this day" onChange={change} />
              </div>
            </div>

            <div className="asset-form-section">
              <div className="asset-form-section-title"><Icon className="ti ti-money" /> Value &amp; Tax</div>
              <div className="asset-form-grid">
                <TextField draft={draft} field="valueExclGst" label={`Purchase Value Excl. GST (${currencySymbol(currency)})`} required error={errors.valueExclGst} inputMode="decimal" onChange={change} />
                <TextField draft={draft} field="gstAmount" label={`GST Amount (${currencySymbol(currency)})`} required error={errors.gstAmount} inputMode="decimal" hint="Enter 0 if no GST" onChange={change} />
                <div className="as-calc full-span" aria-live="polite">
                  <div>
                    <span>Total Invoice Amount</span>
                    <strong>{totalLabel}</strong>
                    <small>Excl. GST + GST · kept as the original invoice value</small>
                  </div>
                </div>
                <TextField
                  draft={draft}
                  field="yearlyDepreciationPercentage"
                  label="Yearly Depreciation (%)"
                  error={errors.yearlyDepreciationPercentage}
                  inputMode="numeric"
                  maxLength={3}
                  hint="Leave empty for no depreciation"
                  onChange={change}
                />
                <div className="field-cell">
                  <div className={`as-current ${draft.manualCurrent ? 'is-manual' : ''}`}>
                    <div className="as-current-head">
                      <span>Current Value</span>
                      <label className="as-switch">
                        <input type="checkbox" checked={draft.manualCurrent} onChange={(e) => change('manualCurrent', e.target.checked)} />
                        <span>Enter manually</span>
                      </label>
                    </div>
                    {draft.manualCurrent ? (
                      <>
                        <div className={`float-field ${errors.currentValue ? 'has-error' : ''}`}>
                          <input className="float-control" placeholder=" " inputMode="decimal" value={draft.currentValue} onChange={(e) => change('currentValue', e.target.value)} aria-label={`Current value in ${currencyInfo(currency).name}`} />
                          <span className="float-label">Current Value ({currencySymbol(currency)})</span>
                        </div>
                        {errors.currentValue ? <span className="field-error">{errors.currentValue}</span> : (
                          <span className="as-hint">Calculated would be {formatMoney(values.suggested, { currency })}. <button type="button" className="as-link" onClick={() => change('currentValue', paiseToRupees(values.suggested, { currency }))}>Use it</button></span>
                        )}
                      </>
                    ) : (
                      <>
                        <strong>{values.total ? formatMoney(values.suggested, { currency }) : '—'}</strong>
                        <span className="as-hint">{pctSet ? `Original − (Original × ${draft.yearlyDepreciationPercentage}% × years since put to use)` : 'Same as the original value (no depreciation entered)'}</span>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </div>

            <div className="asset-form-section">
              <div className="asset-form-section-title"><Icon className="ti ti-truck" /> Vendor &amp; Payment</div>
              <div className="asset-form-grid">
                <TextField draft={draft} field="vendorName" label="Vendor Name" required error={errors.vendorName} maxLength={120} onChange={change} />
                <TextField draft={draft} field="vendorGstin" label="Vendor GSTIN" error={errors.vendorGstin} maxLength={15} onChange={(f, v) => change(f, v.toUpperCase())} hint="Optional, 15 characters" />
                <Field error={errors.paymentMode}>
                  {() => (
                    <div className={`float-field float-always ${errors.paymentMode ? 'has-error' : ''}`}>
                      <Select className="float-control" value={draft.paymentMode} onChange={(e) => change('paymentMode', e.target.value)} aria-label="Mode of payment">
                        <option value="">Select mode</option>
                        {PAYMENT_MODE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                      </Select>
                      <span className="float-label">Mode of Payment<span className="req"> *</span></span>
                    </div>
                  )}
                </Field>
                <Field>
                  {() => (
                    <div className="float-field float-always">
                      <Select className="float-control" value={String(draft.status)} onChange={(e) => change('status', Number(e.target.value))} aria-label="Status">
                        <option value="1">Active</option>
                        <option value="0">Inactive</option>
                      </Select>
                      <span className="float-label">Status</span>
                    </div>
                  )}
                </Field>
              </div>
            </div>

            <div className="asset-form-section">
              <div className="asset-form-section-title"><Icon className="ti ti-clip" /> Image &amp; Invoice <span className="as-optional">optional</span></div>
              <div className="as-attach-grid">
                <div className={`as-attach ${errors.image ? 'has-error' : ''}`}>
                  <div className="as-attach-thumb">
                    {image ? <img src={image.previewUrl} alt="" /> : asset?.imageURL ? <img src={asset.imageURL} alt="" /> : <Icon className="ti ti-image" />}
                  </div>
                  <div className="as-attach-body">
                    <strong>{image ? 'New image ready' : asset?.imageURL ? 'Current image' : 'Asset image'}</strong>
                    <span className="as-hint">
                      {image
                        ? `${Math.round(image.blob.size / 1024)} KB${image.compressed ? ` (from ${Math.round(image.originalBytes / 1024)} KB)` : ''} · uploads on save`
                        : 'JPEG, PNG or WebP · compressed to ≤ 100 KB'}
                    </span>
                    {errors.image ? <span className="field-error">{errors.image}</span> : null}
                    <label className="as-file-btn">
                      <input type="file" accept="image/jpeg,image/png,image/webp" onChange={pickImage} disabled={imageBusy || saving} />
                      <Icon className={`ti ${imageBusy ? 'ti-reload as-spin' : 'ti-upload'}`} /> {imageBusy ? 'Compressing…' : image || asset?.imageURL ? 'Replace image' : 'Choose image'}
                    </label>
                  </div>
                </div>
                {canUploadInvoice ? (
                  <div className={`as-attach ${errors.invoice ? 'has-error' : ''}`}>
                    <div className="as-attach-thumb is-pdf"><Icon className="ti ti-file" /></div>
                    <div className="as-attach-body">
                      <strong>{invoice ? invoice.name : asset?.invoiceURL ? 'Invoice attached' : 'Invoice PDF'}</strong>
                      <span className="as-hint">{invoice ? `${Math.round(invoice.size / 1024)} KB · uploads on save${asset?.invoiceURL ? ', replacing the current one' : ''}` : 'PDF, up to 10 MB · one per asset'}</span>
                      {errors.invoice ? <span className="field-error">{errors.invoice}</span> : null}
                      <label className="as-file-btn">
                        <input type="file" accept="application/pdf,.pdf" onChange={pickInvoice} disabled={saving} />
                        <Icon className="ti ti-upload" /> {invoice || asset?.invoiceURL ? 'Replace invoice' : 'Choose PDF'}
                      </label>
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          </div>
          <div className="legacy-modal-footer">
            <button type="button" className="legacy-btn legacy-btn-default" disabled={saving} onClick={close}>Cancel</button>
            <button type="submit" className="legacy-btn legacy-btn-success" disabled={saving || imageBusy}>
              {saving ? (<><Icon className="ti ti-reload as-spin" /> Saving…</>) : (<><Icon className="ti ti-check" /> {isEditing ? 'Save Changes' : 'Add Asset'}</>)}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
