import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Icon from '../Icon';
import { confirmDialog } from '../DialogHost';
import { apiErrorMessage } from '../../lib/api';
import {
  ASSET_TYPES, IMAGE_MAX_BYTES, PAYMENT_MODES, getAsset, removeInvoice, setAssetStatus, uploadImage, uploadInvoice, validateInvoiceFile,
} from '../../lib/assetsApi';
import { formatDate, formatDateTime } from '../../lib/assetModel';
import { formatMoney } from '../../lib/money';
import { compressImage } from '../../lib/imageCompress';
import { downloadQrPng, downloadQrStickerPdf, qrSvg } from '../../lib/assetQr';

export function AssetQr({ code, size = 168 }) {
  const svg = useMemo(() => (code ? qrSvg(code) : null), [code]);
  if (!svg) return null;
  return (
    <figure className="as-qr" style={{ width: size }}>
      <svg viewBox={svg.viewBox} width={size} height={size} role="img" aria-label={`QR code for ${code}`} shapeRendering="crispEdges">
        <rect width="100%" height="100%" fill="#fff" />
        <path d={svg.d} fill="var(--slate-0)" />
      </svg>
      <figcaption>{code}</figcaption>
    </figure>
  );
}

const EVENT_TEXT = {
  created: { icon: 'ti-plus', text: () => 'Asset added' },
  updated: { icon: 'ti-pencil', text: (d) => `Edited ${(d?.fields || []).join(', ') || 'details'}` },
  status_changed: { icon: 'ti-na', text: (d) => (Number(d?.to) === 1 ? 'Marked active' : 'Marked inactive') },
  invoice_uploaded: { icon: 'ti-file', text: (d) => (d?.replaced ? 'Invoice replaced' : 'Invoice uploaded') },
  invoice_removed: { icon: 'ti-trash', text: () => 'Invoice removed' },
  image_updated: { icon: 'ti-image', text: (d) => (d?.replaced ? 'Image replaced' : 'Image added') },
};

function Detail({ label, children, wide }) {
  return (
    <div className={`as-dl-item${wide ? ' is-wide' : ''}`}>
      <dt>{label}</dt>
      <dd>{children ?? '—'}</dd>
    </div>
  );
}

/**
 * Asset detail (row click): every field read-only, the image large, the
 * invoice with its earlier versions, the QR code, and the history.
 */
export default function AssetDetailDrawer({ assetId, can, onClose, onEdit, onChanged, notify }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(''); // '' | 'status' | 'image' | 'invoice' | 'remove' | 'qr'
  const [showQr, setShowQr] = useState(false);
  const imageInput = useRef(null);
  const invoiceInput = useRef(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setData(await getAsset(assetId));
    } catch (err) {
      setError(apiErrorMessage(err, 'Could not load the asset.'));
    }
  }, [assetId]);

  useEffect(() => { setData(null); setShowQr(false); load(); }, [load]);

  const asset = data?.asset;
  const afterChange = async () => { await load(); onChanged?.(); };

  async function toggleStatus() {
    const next = asset.active ? 0 : 1;
    if (!next && !(await confirmDialog({
      title: 'Mark as inactive',
      message: `${asset.assetCode} · ${asset.name} will be marked inactive. You can mark it active again later.`,
      confirmLabel: 'Mark Inactive',
    }))) return;
    setBusy('status');
    try {
      await setAssetStatus(asset.id, next);
      notify('success', 'Status updated', `${asset.assetCode} is now ${next ? 'active' : 'inactive'}.`);
      await afterChange();
    } catch (err) {
      notify('error', 'Could not update status', apiErrorMessage(err));
    } finally {
      setBusy('');
    }
  }

  async function onImage(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setBusy('image');
    try {
      const out = await compressImage(file, IMAGE_MAX_BYTES);
      await uploadImage(asset.id, out.blob, out.fileName);
      notify('success', 'Image updated', `${Math.round(out.blob.size / 1024)} KB${out.compressed ? `, compressed from ${Math.round(out.originalBytes / 1024)} KB` : ''}.`);
      await afterChange();
    } catch (err) {
      notify('error', 'Image not uploaded', apiErrorMessage(err, err.message));
    } finally {
      setBusy('');
    }
  }

  async function onInvoice(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const problem = validateInvoiceFile(file);
    if (problem) { notify('error', 'Invalid file', problem); return; }
    setBusy('invoice');
    try {
      await uploadInvoice(asset.id, file);
      notify('success', asset.invoiceURL ? 'Invoice replaced' : 'Invoice uploaded', asset.invoiceURL ? 'The earlier invoice stays listed under versions.' : `Attached to ${asset.assetCode}.`);
      await afterChange();
    } catch (err) {
      notify('error', 'Invoice not uploaded', apiErrorMessage(err));
    } finally {
      setBusy('');
    }
  }

  async function onRemoveInvoice() {
    if (!(await confirmDialog({
      title: 'Remove invoice',
      message: `Remove the invoice from ${asset.assetCode} · ${asset.name}? The file is deleted from storage and cannot be recovered.`,
      confirmLabel: 'Remove Invoice',
      danger: true,
    }))) return;
    setBusy('remove');
    try {
      await removeInvoice(asset.id);
      notify('success', 'Invoice removed', `${asset.assetCode} has no invoice now.`);
      await afterChange();
    } catch (err) {
      notify('error', 'Could not remove invoice', apiErrorMessage(err));
    } finally {
      setBusy('');
    }
  }

  async function stickerPdf() {
    setBusy('qr');
    try {
      await downloadQrStickerPdf([asset.assetCode], `Assets_QR_${asset.assetCode}.pdf`);
    } catch (err) {
      notify('error', 'Could not build the PDF', err.message);
    } finally {
      setBusy('');
    }
  }

  const close = () => { if (!busy) onClose(); };
  const versions = data?.invoices || [];

  return (
    <div className="legacy-modal-backdrop is-drawer drawer-wide active" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="legacy-modal-dialog" role="dialog" aria-modal="true" aria-label="Asset details">
        <div className="legacy-modal-header">
          <h3>
            <Icon className="ti ti-package" /> {asset ? <><span className="as-code-chip">{asset.assetCode}</span> {asset.name}</> : 'Asset'}
          </h3>
          <button type="button" className="legacy-modal-close" onClick={close} aria-label="Close"><Icon className="ti ti-close" /></button>
        </div>
        <div className="legacy-modal-body as-detail">
          {error ? (
            <div className="empty-state" role="alert">
              <Icon className="ti ti-alert" />
              <h4>Could not load this asset</h4>
              <p>{error}</p>
              <button type="button" className="legacy-btn legacy-btn-primary" onClick={load}><Icon className="ti ti-reload" /> Retry</button>
            </div>
          ) : !asset ? (
            <div className="as-detail-loading"><div className="table-skeleton wide" /><div className="table-skeleton medium" /><div className="table-skeleton wide" /></div>
          ) : (
            <>
              <div className="as-detail-top">
                <div className="as-detail-image">
                  {asset.imageURL ? (
                    <a href={asset.imageURL} target="_blank" rel="noopener noreferrer" title="Open full image"><img src={asset.imageURL} alt={asset.name} /></a>
                  ) : (
                    <div className="as-detail-noimg"><Icon className="ti ti-image" /><span>No image yet</span></div>
                  )}
                  {can.edit ? (
                    <>
                      <input ref={imageInput} type="file" accept="image/jpeg,image/png,image/webp" style={{ display: "none" }} onChange={onImage} />
                      <button type="button" className="as-btn-ghost" disabled={!!busy} onClick={() => imageInput.current?.click()}>
                        <Icon className={`ti ${busy === 'image' ? 'ti-reload as-spin' : 'ti-upload'}`} /> {busy === 'image' ? 'Uploading…' : asset.imageURL ? 'Update image' : 'Upload image'}
                      </button>
                      <span className="as-hint">Compressed to ≤ 100 KB, stored on Bunny</span>
                    </>
                  ) : null}
                </div>

                <div className="as-detail-summary">
                  <div className="as-detail-badges">
                    <span className={`status-pill status-${asset.active ? "active" : "inactive"}`}>{asset.active ? 'Active' : 'Inactive'}</span>
                    <span className="batch-course-badge">{asset.typeLabel || ASSET_TYPES[asset.type] || 'No type'}</span>
                  </div>
                  <div className="as-value-cards">
                    <div><span>Total Invoice Amount</span><strong>{formatMoney(asset.totalInvoiceAmount, { currency: asset.currency })}</strong></div>
                    <div className="is-current">
                      <span>Current Value {asset.currentValueIsManual ? <em>manual</em> : null}</span>
                      <strong>{formatMoney(asset.currentValue, { currency: asset.currency })}</strong>
                    </div>
                  </div>
                  <p className="as-detail-where"><Icon className="ti ti-location-pin" /> {asset.locationName || `Location #${asset.locationId}`}</p>
                  <div className="as-detail-actions">
                    {can.edit ? <button type="button" className="legacy-btn legacy-btn-primary" onClick={() => onEdit(asset)} disabled={!!busy}><Icon className="ti ti-pencil" /> Edit</button> : null}
                    <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setShowQr((v) => !v)} aria-expanded={showQr}><Icon className="ti ti-qr" /> {showQr ? 'Hide QR Code' : 'View QR Code'}</button>
                    {can.edit ? (
                      <button type="button" className={`legacy-btn ${asset.active ? "legacy-btn-default" : "legacy-btn-success"}`} onClick={toggleStatus} disabled={!!busy}>
                        <Icon className={`ti ${busy === 'status' ? 'ti-reload as-spin' : asset.active ? 'ti-na' : 'ti-check'}`} /> {asset.active ? 'Mark Inactive' : 'Mark Active'}
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>

              {showQr ? (
                <section className="as-card as-qr-card">
                  <AssetQr code={asset.assetCode} size={176} />
                  <div>
                    <h4>QR Code</h4>
                    <p className="as-hint">Encodes <strong>{asset.assetCode}</strong>. Scan a sticker with any phone camera to identify the asset.</p>
                    <div className="as-detail-actions">
                      <button type="button" className="legacy-btn legacy-btn-default" onClick={() => downloadQrPng(asset.assetCode)}><Icon className="ti ti-download" /> Download PNG</button>
                      <button type="button" className="legacy-btn legacy-btn-default" onClick={stickerPdf} disabled={busy === 'qr'}><Icon className="ti ti-printer" /> 1″ Sticker PDF</button>
                    </div>
                  </div>
                </section>
              ) : null}

              <section className="as-card">
                <h4><Icon className="ti ti-package" /> Details</h4>
                <dl className="as-dl">
                  <Detail label="Asset ID">{asset.assetCode}</Detail>
                  <Detail label="Type">{asset.typeLabel || ASSET_TYPES[asset.type]}</Detail>
                  <Detail label="Brand">{asset.brand}</Detail>
                  <Detail label="Serial / Code">{asset.serialNumber ? <code>{asset.serialNumber}</code> : null}</Detail>
                  <Detail label="Location">{asset.locationName || `#${asset.locationId}`}</Detail>
                  <Detail label="Status">{asset.active ? 'Active' : 'Inactive'}</Detail>
                  <Detail label="Purchase / Invoice Date">{formatDate(asset.purchasedDate)}</Detail>
                  <Detail label="Date Put to Use">{asset.putToUseDate ? formatDate(asset.putToUseDate) : null}</Detail>
                </dl>
              </section>

              <section className="as-card">
                <h4><Icon className="ti ti-money" /> Value &amp; Tax</h4>
                <dl className="as-dl">
                  <Detail label="Purchase Value Excl. GST">{asset.valueExclGst != null ? formatMoney(asset.valueExclGst, { currency: asset.currency }) : null}</Detail>
                  <Detail label="GST Amount">{asset.gstAmount != null ? formatMoney(asset.gstAmount, { currency: asset.currency }) : null}</Detail>
                  <Detail label="Total Invoice Amount">{formatMoney(asset.totalInvoiceAmount, { currency: asset.currency })}</Detail>
                  <Detail label="Original Invoice Value">{formatMoney(asset.valueOriginal, { currency: asset.currency })}</Detail>
                  <Detail label="Yearly Depreciation">{asset.yearlyDepreciationPercentage ? `${asset.yearlyDepreciationPercentage}% a year` : 'None'}</Detail>
                  <Detail label="Current Value">
                    {formatMoney(asset.currentValue, { currency: asset.currency })}
                    {asset.currentValueIsManual ? <span className="as-hint"> · entered manually (calculated {formatMoney(asset.depreciatedValue, { currency: asset.currency })})</span> : <span className="as-hint"> · calculated</span>}
                  </Detail>
                </dl>
              </section>

              <section className="as-card">
                <h4><Icon className="ti ti-truck" /> Vendor &amp; Payment</h4>
                <dl className="as-dl">
                  <Detail label="Vendor Name">{asset.vendorName}</Detail>
                  <Detail label="Vendor GSTIN">{asset.vendorGstin ? <code>{asset.vendorGstin}</code> : null}</Detail>
                  <Detail label="Mode of Payment">{asset.paymentModeLabel || PAYMENT_MODES[asset.paymentMode]}</Detail>
                </dl>
              </section>

              <section className="as-card">
                <div className="as-card-head">
                  <h4><Icon className="ti ti-file" /> Invoice</h4>
                  {can.invoice ? (
                    <div className="as-detail-actions">
                      <input ref={invoiceInput} type="file" accept="application/pdf,.pdf" style={{ display: "none" }} onChange={onInvoice} />
                      <button type="button" className="legacy-btn legacy-btn-default" disabled={!!busy} onClick={() => invoiceInput.current?.click()}>
                        <Icon className={`ti ${busy === 'invoice' ? 'ti-reload as-spin' : 'ti-upload'}`} /> {asset.invoiceURL ? 'Replace PDF' : 'Upload PDF'}
                      </button>
                      {asset.invoiceURL ? (
                        <button type="button" className="legacy-btn legacy-btn-default as-danger-text" disabled={!!busy} onClick={onRemoveInvoice}><Icon className="ti ti-trash" /> Remove</button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
                {asset.invoiceURL ? (
                  <div className="as-invoice-current">
                    <Icon className="ti ti-file-pdf" />
                    <div>
                      <strong>{versions.find((v) => v.current)?.fileName || 'Invoice.pdf'}</strong>
                      <span className="as-hint">{versions.find((v) => v.current) ? `Uploaded ${formatDateTime(versions.find((v) => v.current).uploadedAt)}` : 'Current invoice'}</span>
                    </div>
                    <a className="legacy-btn legacy-btn-default" href={asset.invoiceURL} target="_blank" rel="noopener noreferrer"><Icon className="ti ti-eye" /> View</a>
                    <a className="legacy-btn legacy-btn-default" href={asset.invoiceURL} download={`${asset.assetCode}_invoice.pdf`}><Icon className="ti ti-download" /> Download</a>
                  </div>
                ) : <p className="as-empty-line">No invoice uploaded.</p>}
                {versions.filter((v) => !v.current).length ? (
                  <details className="as-versions">
                    <summary>Earlier versions ({versions.filter((v) => !v.current).length})</summary>
                    <ul>
                      {versions.filter((v) => !v.current).map((v) => (
                        <li key={`${v.url}-${v.uploadedAt}`}>
                          <span>{v.fileName || 'Invoice.pdf'}</span>
                          <span className="as-hint">{formatDateTime(v.uploadedAt)}{v.uploadedByName ? ` · ${v.uploadedByName}` : ''}</span>
                          {v.url && !v.removed ? <a href={v.url} target="_blank" rel="noopener noreferrer">Open</a> : <span className="as-hint">File removed</span>}
                        </li>
                      ))}
                    </ul>
                  </details>
                ) : null}
              </section>

              <section className="as-card">
                <h4><Icon className="ti ti-history" /> History</h4>
                <dl className="as-dl">
                  <Detail label="Created On">{formatDateTime(asset.createdAt)}</Detail>
                  <Detail label="Created By">{asset.createdByName || asset.createdBy}</Detail>
                  <Detail label="Last Updated On">{formatDateTime(asset.lastModifiedAt)}</Detail>
                  <Detail label="Last Updated By">{asset.lastUpdatedByName || asset.lastUpdatedBy}</Detail>
                </dl>
                {data.history?.length ? (
                  <ol className="as-timeline">
                    {data.history.map((row) => {
                      const meta = EVENT_TEXT[row.event] || { icon: 'ti-time', text: () => row.event };
                      return (
                        <li key={row.id} className={`is-${row.event}`}>
                          <span className="as-timeline-dot"><Icon className={`ti ${meta.icon}`} /></span>
                          <div>
                            <strong>{meta.text(row.detail)}</strong>
                            <span className="as-hint">{formatDateTime(row.at)}{row.byName || row.by ? ` · ${row.byName || row.by}` : ''}</span>
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                ) : <p className="as-empty-line">No changes recorded yet.</p>}
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
