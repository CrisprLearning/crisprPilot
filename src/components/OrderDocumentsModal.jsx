import React, { useEffect, useState } from 'react';
import Icon from './Icon';
import { apiError } from '../lib/api';
import { methodLabel } from '../lib/paymentsModel';
import { fetchOrderDocumentPdf, listOrderDocuments } from '../lib/ordersApi';
import './OrderDocumentsModal.css';
import { formatMoney } from '../lib/money';

// "View Invoice": the documents of one order (crispr-api
// /api/admin/commerce/orders/{source}/{id}/documents).
//
// An order paid in one go has ONE invoice, against the order, and ONE payment
// receipt for each payment made on it. A fee paid by installments is invoiced
// installment by installment: each installment that is paid or has fallen
// due has its own invoice, and its own receipt once paid.
//
// With a single document it opens straight away; with more, a list comes
// first to choose from. `initialKey` opens one document directly (a
// payment's own "View invoice" / "View receipt").


function fmtDay(day) {
  if (!day) return '';
  const date = new Date(`${String(day).slice(0, 10)}T00:00:00`);
  return Number.isNaN(date.getTime()) ? String(day) : date.toLocaleDateString('en-IN', { year: 'numeric', month: 'short', day: 'numeric' });
}

export default function OrderDocumentsModal({ order, initialKey = null, onClose }) {
  const [documents, setDocuments] = useState(null);
  const [listError, setListError] = useState('');
  const [openKey, setOpenKey] = useState(initialKey);
  const [pdf, setPdf] = useState(null); // { key, url }
  const [pdfError, setPdfError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    listOrderDocuments(order.source, order.id, { signal: controller.signal })
      .then((rows) => {
        setDocuments(rows);
        // Nothing to choose between: show the invoice itself.
        if (rows.length === 1) setOpenKey((current) => current || rows[0].key);
      })
      .catch((error) => {
        if (!controller.signal.aborted) setListError(apiError(error, 'Could not load the invoice and receipts.').message);
      });
    return () => controller.abort();
  }, [order.source, order.id]);

  // The PDF is fetched with the admin's token and shown from memory; it is let go of when another is opened or the dialog closes.
  useEffect(() => {
    if (!openKey) return undefined;
    const controller = new AbortController();
    let url = null;
    setPdf(null);
    setPdfError('');
    fetchOrderDocumentPdf(order.source, order.id, openKey, { signal: controller.signal })
      .then((blob) => {
        url = URL.createObjectURL(blob);
        setPdf({ key: openKey, url });
      })
      .catch((error) => {
        if (!controller.signal.aborted) setPdfError(apiError(error, 'Could not open this document.').message);
      });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [order.source, order.id, openKey]);

  const current = documents?.find((entry) => entry.key === openKey) || null;
  const canChoose = (documents?.length || 0) > 1;
  const invoices = (documents || []).filter((entry) => entry.kind === 'invoice').length;
  const receipts = (documents || []).filter((entry) => entry.kind === 'receipt').length;
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const fileName = current?.fileName || (openKey?.startsWith('invoice') ? `invoice-${order.orderNumber}.pdf` : `payment-receipt-${order.orderNumber}.pdf`);

  return (
    <div className="legacy-modal-backdrop active" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className={`legacy-modal-dialog odoc-dialog ${openKey ? 'is-viewing' : ''}`} role="dialog" aria-modal="true" aria-label="Invoice and payment receipts">
        <div className="legacy-modal-header">
          <h3>
            <Icon className="ti ti-receipt" /> {openKey ? (current?.title || (openKey.startsWith('invoice') ? 'Invoice' : 'Payment receipt')) : 'Invoices & Payment Receipts'} · Order #{order.orderNumber}
          </h3>
          <button type="button" className="legacy-modal-close" onClick={onClose} aria-label="Close"><Icon className="ti ti-close" /></button>
        </div>

        <div className="legacy-modal-body">
          {listError && !openKey ? <p className="co-form-error" role="alert"><Icon className="ti ti-alert" /> {listError}</p> : null}
          {!documents && !listError && !openKey ? <div className="co-drawer-state"><Icon className="ti ti-reload co-spin" /> Loading…</div> : null}

          {!openKey && documents ? (
            <>
              <p className="odoc-lead">
                {invoices > 1
                  ? <>This order is paid by installments, and each installment is invoiced on its own: {plural(invoices, 'invoice')} so far, and {plural(receipts, 'payment receipt')} for the {receipts === 1 ? 'one' : 'ones'} paid. An installment still to come is invoiced when it falls due.</>
                  : <>This order has {plural(invoices, 'invoice')} and {plural(receipts, 'payment receipt')}: a receipt for each payment made on it.</>}
                {' '}Choose the one to view.
              </p>
              <ul className="odoc-list">
                {documents.map((entry) => (
                  <li key={entry.key}>
                    <button type="button" onClick={() => setOpenKey(entry.key)}>
                      <span className={`odoc-icon is-${entry.kind}`}><Icon className={`ti ${entry.kind === 'invoice' ? 'ti-file-text' : 'ti-receipt'}`} /></span>
                      <span className="odoc-what">
                        <strong>{entry.title}</strong>
                        <span>
                          {[entry.fileName, entry.number, entry.kind === 'receipt' ? `paid ${fmtDay(entry.date)}` : `issued ${fmtDay(entry.date)}`, entry.method ? methodLabel(entry.method) : '']
                            .filter(Boolean).join(' · ')}
                        </span>
                      </span>
                      <span className="odoc-amount">{formatMoney(entry.amount)}<small>{entry.kind === 'receipt' ? 'Paid' : (entry.key === 'invoice' ? 'Order total' : 'Invoiced')}</small></span>
                      <Icon className="ti ti-angle-right" />
                    </button>
                  </li>
                ))}
              </ul>
            </>
          ) : null}

          {openKey ? (
            <div className="odoc-viewer">
              {pdfError ? <p className="co-form-error" role="alert"><Icon className="ti ti-alert" /> {pdfError}</p> : null}
              {!pdf && !pdfError ? <div className="co-drawer-state"><Icon className="ti ti-reload co-spin" /> Preparing the PDF…</div> : null}
              {pdf ? <iframe title={current?.title || 'Document'} src={pdf.url} /> : null}
            </div>
          ) : null}
        </div>

        <div className="legacy-modal-footer">
          {openKey && canChoose ? (
            <button type="button" className="legacy-btn legacy-btn-default" style={{ marginRight: 'auto' }} onClick={() => setOpenKey(null)}>
              <Icon className="ti ti-angle-left" /> All Documents ({documents.length})
            </button>
          ) : null}
          {openKey && pdf ? (
            <>
              <a className="legacy-btn legacy-btn-default" href={pdf.url} target="_blank" rel="noopener noreferrer"><Icon className="ti ti-new-window" /> Open In New Tab</a>
              <a className="legacy-btn legacy-btn-success" href={pdf.url} download={fileName}><Icon className="ti ti-download" /> Download</a>
            </>
          ) : null}
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}
