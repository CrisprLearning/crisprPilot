import React, { useEffect, useMemo, useRef, useState } from 'react';
import DateInput from '../components/DatePicker';
import { linkedChoice, linkedDateRange } from '../lib/linkedFilters';
import MultiSelectDropdown from '../components/MultiSelectDropdown';
import Select from '../components/Select';
import Icon from '../components/Icon';
import { fmtDay } from '../components/CommerceOrderPanels';
import { apiError } from '../lib/api';
import { escapeHtml } from '../lib/html';
import { methodLabel } from '../lib/paymentsModel';
import {
  DELIVERY_STATUSES, ORDER_LIFECYCLE, SOURCE_LABELS, deliveryStatusMeta, getCommerceFilters, getDeliveriesReport, getOrdersReport, getPaymentsReport, orderLifecycleMeta, orderStatusMeta,
} from '../lib/ordersApi';
import { downloadXlsx } from '../lib/xlsxExport';
import { currencySymbol, exportMoneyNote, formatMoney, paiseToDecimal, paiseToRupeesNumber } from '../lib/money';
import { formatInstitute, instituteToday } from '../lib/instituteTime';
import { formatPhone } from '../lib/phone';
import { getHostelPaymentsReport } from '../lib/hostelFeeApi';
import { listResidences } from '../lib/residencesApi';
import { usePermission } from '../lib/userStore';
import { PERMS } from '../lib/permissions';
import './OrdersPage.css';

// Order, payment and delivery order reports for a period (crispr-api
// /api/admin/commerce/reports). The API returns every record of the period
// with its totals and breakdowns; this page shows them and exports the same
// rows (HTML, Excel .xlsx, CSV, print to PDF). The period is a date range, a
// month, a range of months or a financial year.

// Every amount the reports API sends is in minor units of its row's `currency` (a total in the
// institute's; src/lib/money.js). On screen and in print it is shown as "₹1,25,000.50" (for INR); a CSV or
// Excel file gets a plain major-unit number with the currency's decimals (not minor units), so
// the sheet stays readable and sums correctly.
const money = (minor, currency) => formatMoney(minor ?? 0, { currency });
const isMoney = (column) => column.numeric && !column.plain;
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const pad2 = (n) => String(n).padStart(2, '0');
const localYmd = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const fyOf = (d) => (d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1); // FY starts 1 April
// Today on the institute's calendar as a Date whose year, month and day are that day's
// (only those are read from it, for presets and the month grid).
function instituteNow() {
  const [y, m, d] = instituteToday().split('-').map(Number);
  return new Date(y, m - 1, d);
}
const fyOptions = () => {
  const current = fyOf(instituteNow());
  return [current - 3, current - 2, current - 1, current];
};

// Two different things an orders report can be narrowed by:
//   the ORDER status (where the order itself stands: placed … cancelled, refunded), and
//   the PAYMENT status (how much of it is paid).
const PAYMENT_STATUSES = ['paid', 'partial', 'overdue', 'pending', 'closed'];

/** One-click period presets; each returns the wizard fields it wants set. */
const PRESETS = [
  { label: 'This month', make: (now) => ({ periodMode: 'month', monthStr: `${now.getFullYear()}-${pad2(now.getMonth() + 1)}` }) },
  { label: 'Last month', make: (now) => {
    const d = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    return { periodMode: 'month', monthStr: `${d.getFullYear()}-${pad2(d.getMonth() + 1)}` };
  } },
  { label: 'Last 3 months', make: (now) => ({
    periodMode: 'range',
    fromStr: localYmd(new Date(now.getFullYear(), now.getMonth() - 2, 1)),
    toStr: localYmd(now),
  }) },
  { label: 'This FY', make: (now) => ({ periodMode: 'fy', fyStart: fyOf(now) }) },
  { label: 'Last FY', make: (now) => ({ periodMode: 'fy', fyStart: fyOf(now) - 1 }) },
];

/** Resolves the wizard's period inputs to { from, to } days (YYYY-MM-DD) + label. */
function resolvePeriod({ periodMode, fromStr, toStr, monthStr, monthFrom, monthTo, fyStart }) {
  if (periodMode === 'range') {
    if (!fromStr || !toStr || fromStr > toStr) return null;
    return { from: fromStr, to: toStr, label: `${fmtDay(fromStr)} – ${fmtDay(toStr)}` };
  }
  if (periodMode === 'months') {
    if (!monthFrom || !monthTo || monthFrom > monthTo) return null;
    const [fromYear, fromMonth] = monthFrom.split('-').map(Number);
    const [toYear, toMonth] = monthTo.split('-').map(Number);
    return {
      from: `${fromYear}-${pad2(fromMonth)}-01`, to: localYmd(new Date(toYear, toMonth, 0)),
      label: monthFrom === monthTo ? `${MONTH_NAMES[fromMonth - 1]} ${fromYear}` : `${MONTH_NAMES[fromMonth - 1]} ${fromYear} – ${MONTH_NAMES[toMonth - 1]} ${toYear}`,
    };
  }
  if (periodMode === 'month') {
    if (!monthStr) return null;
    const [year, month] = monthStr.split('-').map(Number);
    return { from: `${year}-${pad2(month)}-01`, to: localYmd(new Date(year, month, 0)), label: `${MONTH_NAMES[month - 1]} ${year}` };
  }
  return {
    from: `${fyStart}-04-01`, to: `${fyStart + 1}-03-31`,
    label: `FY ${fyStart}–${String((fyStart + 1) % 100).padStart(2, '0')} (Apr ${fyStart} – Mar ${fyStart + 1})`,
  };
}

function periodDays(period) {
  const ms = Date.parse(`${period.to}T00:00:00Z`) - Date.parse(`${period.from}T00:00:00Z`);
  return Math.round(ms / 86400000) + 1;
}

function csvEscape(value) {
  let s = String(value ?? '');
  // A cell starting with = + - @ would run as a formula in a spreadsheet.
  // (A plain number such as a negative amount, "-120.50", is not one.)
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function downloadCsv(filename, headerRows, columns, rows, totalsRow) {
  const lines = [
    ...headerRows.map((r) => csvEscape(r)),
    columns.map(csvEscape).join(','),
    ...rows.map((row) => row.map(csvEscape).join(',')),
    totalsRow.map(csvEscape).join(','),
  ];
  // BOM so Excel opens UTF-8 (a currency symbol in labels) correctly.
  const blob = new Blob(['﻿', lines.join('\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

/** Standalone printable HTML document for the View / PDF actions. */
function openReportWindow({ title, meta, highlights, columns, rows, totalsRow, print }) {
  const esc = escapeHtml;
  const th = columns.map((c) => `<th class="${c.numeric ? 'num' : ''}">${esc(c.label)}</th>`).join('');
  const body = rows.map((row) => `<tr>${row.map((cell, i) => `<td class="${columns[i].numeric ? 'num' : ''}">${esc(cell)}</td>`).join('')}</tr>`).join('');
  const totals = `<tr class="totals">${totalsRow.map((cell, i) => `<td class="${columns[i].numeric ? 'num' : ''}">${esc(cell)}</td>`).join('')}</tr>`;

  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: 'Segoe UI', Arial, sans-serif; color: #1e293b; margin: 28px; }
  h2 { margin: 0 0 2px; }
  .brand { color: #64748b; font-size: 12px; margin: 0 0 14px; }
  .meta { font-size: 13px; color: #1e293b; margin: 0 0 4px; }
  .meta strong { display: inline-block; min-width: 110px; }
  .highlights { display: flex; gap: 12px; margin: 16px 0; }
  .highlight { border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px 16px; }
  .highlight small { display: block; color: #64748b; font-size: 11px; text-transform: uppercase; letter-spacing: 0.5px; }
  .highlight strong { font-size: 16px; }
  table { width: 100%; border-collapse: collapse; font-size: 11.5px; margin-top: 6px; }
  th, td { border: 1px solid #e2e8f0; padding: 6px 8px; text-align: left; }
  thead th { background: #005f73; color: #fff; }
  td.num, th.num { text-align: right; white-space: nowrap; }
  tr.totals td { font-weight: 700; background: #f4f9fa; }
  .footer { margin-top: 18px; font-size: 11px; color: #64748b; }
  @media print { body { margin: 10mm; } }
</style></head><body>
  <h2>${esc(title)}</h2>
  <p class="brand">Crispr Pilot · Educational Platform · www.crisprlearning.com</p>
  ${meta.map((m) => `<p class="meta"><strong>${esc(m[0])}:</strong> ${esc(m[1])}</p>`).join('')}
  <div class="highlights">
    ${highlights.map((h) => `<div class="highlight"><small>${esc(h.label)}</small><strong>${esc(h.value)}</strong></div>`).join('')}
  </div>
  <table><thead><tr>${th}</tr></thead><tbody>${body}${totals}</tbody></table>
  <p class="footer">Generated on ${esc(formatInstitute(Date.now()))} — computer-generated report, no signature required.</p>
  ${print ? '<script>window.onload = function () { window.print(); };</script>' : ''}
</body></html>`;

  const win = window.open('', '_blank');
  if (!win) return false;
  win.document.open();
  win.document.write(html);
  win.document.close();
  return true;
}

const customerName = (row) => row.customer?.name || `Student #${row.customer?.candidateId ?? ''}`;

/** The orders report from the API as columns, rows and summary figures. */
function buildOrdersReport(data) {
  // A total is in the institute's currency; each row and group carries its own.
  const cur = data.totals?.currency || data.currency;
  const columns = [
    { label: 'Order ID' }, { label: 'Order Date' }, { label: 'Customer' }, { label: 'Item' },
    { label: 'Source' }, { label: 'Plan' }, { label: 'Payment Status' }, { label: 'Order Status' }, { label: 'Payment Mode' }, { label: 'Created By' }, { label: 'Batch' },
    { label: 'Subtotal', numeric: true, total: data.totals.subtotal },
    { label: 'Discount', numeric: true, total: data.totals.discount },
    { label: 'Taxes & Charges', numeric: true, total: data.totals.extras },
    { label: 'Total', numeric: true, total: data.totals.total },
    { label: 'Paid', numeric: true, total: data.totals.paid },
    { label: 'Refunded', numeric: true, total: data.totals.refunded },
    // Paid less refunded: what was kept.
    { label: 'Net Received', numeric: true, total: data.totals.received },
    // Nothing is outstanding on a cancelled or refunded order.
    { label: 'Outstanding', numeric: true, total: data.totals.outstanding },
  ];
  const rows = data.rows.map((o) => [
    o.orderNumber, fmtDay(o.orderDate), customerName(o), o.itemTitle,
    SOURCE_LABELS[o.source] || o.source, o.paymentMode === 'INSTALLMENTS' ? 'Installments' : 'Full',
    orderStatusMeta(o.status).label, o.orderStatus ? orderLifecycleMeta(o.orderStatus).label : '—', o.paymentMethod ? methodLabel(o.paymentMethod) : '—', o.createdBy?.name || '—',
    (o.batches || []).join(', ') || '—',
    o.subtotal, o.discount, o.extras, o.total, o.paid, o.refunded || 0, o.received ?? o.paid, o.outstanding,
  ]);
  const refunded = Number(data.totals.refunded) || 0;
  return {
    kind: 'orders', currency: cur, rowCurrencies: data.rows.map((o) => o.currency), title: 'Orders Report', columns, rows,
    highlights: [
      { icon: 'ti-list', tone: 'indigo', label: 'Orders', value: String(data.totals.records) },
      { icon: 'ti-layout-list-thumb', tone: 'green', label: 'Order Value', value: money(data.totals.total, cur) },
      // Received is what was kept: paid less refunded. The two are shown apart when anything was refunded.
      ...(refunded > 0 ? [
        { icon: 'ti-wallet', tone: 'green', label: 'Paid', value: money(data.totals.paid, cur) },
        { icon: 'ti-back-left', tone: 'orange', label: 'Refunded', value: money(refunded, cur) },
      ] : []),
      { icon: 'ti-money', tone: 'teal', label: refunded > 0 ? 'Net Received (Paid − Refunded)' : 'Received', value: money(data.totals.received, cur) },
      { icon: 'ti-time', tone: 'orange', label: 'Not Paid', value: money(data.totals.outstanding, cur) },
    ],
    breakdowns: [
      { title: 'By payment status', rows: data.byStatus.map((g) => [orderStatusMeta(g.status).label, `${g.orders} order${g.orders === 1 ? '' : 's'}`, money(g.total, g.currency || cur)]) },
      {
        title: 'By order status',
        rows: (data.byOrderStatus || []).map((g) => [orderLifecycleMeta(g.orderStatus).label, `${g.orders} order${g.orders === 1 ? '' : 's'}${g.refunded > 0 ? ` · ${money(g.refunded, g.currency || cur)} refunded` : ''}`, money(g.received, g.currency || cur)]),
        note: 'The amount is what was kept on those orders: paid less refunded.',
      },
      { title: 'By source', rows: data.bySource.map((g) => [SOURCE_LABELS[g.source] || g.source, `${g.orders} order${g.orders === 1 ? '' : 's'}`, money(g.total, g.currency || cur)]) },
      {
        title: 'By course / item',
        rows: data.byCourse.map((g) => [g.code ? `${g.title} (${g.code})` : g.title, `${g.orders} order${g.orders === 1 ? '' : 's'}`, money(g.gross, g.currency || cur)]),
        note: 'List price of the item on those orders, before any cart discount.',
      },
      {
        title: 'By batch',
        rows: data.byBatch.map((g) => [g.batch, `${g.orders} order${g.orders === 1 ? '' : 's'}`, money(g.total, g.currency || cur)]),
        note: 'By the student’s current batches; a student in two batches counts in both.',
      },
    ],
  };
}

/** The payments report from the API as columns, rows and summary figures. */
function buildPaymentsReport(data, method) {
  // A total is in the institute's currency; each row and group carries its own.
  const cur = data.totals?.currency || data.currency;
  const columns = [
    { label: 'Paid On' }, { label: 'Order ID' }, { label: 'Customer' }, { label: 'Item' }, { label: 'Towards' },
    { label: 'Source' }, { label: 'Method' }, { label: 'Reference' }, { label: 'Invoice No.' }, { label: 'Batch' },
    { label: 'Amount', numeric: true, total: data.totals.amount },
  ];
  const rows = data.rows.map((p) => [
    fmtDay(p.paidOn), p.orderNumber, customerName(p), p.itemTitle, p.label,
    SOURCE_LABELS[p.source] || p.source, methodLabel(p.method), p.reference || '—', p.invoiceNo || '—',
    (p.batches || []).join(', ') || '—', p.amount,
  ]);
  const sourceAmount = (source) => data.bySource.find((g) => g.source === source)?.amount || 0;
  const count = (g) => `${g.payments} payment${g.payments === 1 ? '' : 's'}`;
  const refunds = Array.isArray(data.refunds) ? data.refunds : [];
  const refunded = Number(data.totals.refunded) || 0;
  return {
    kind: 'payments', currency: cur, rowCurrencies: data.rows.map((p) => p.currency), title: method ? `Payments Report — ${methodLabel(method)}` : 'Payments Report', columns, rows,
    highlights: [
      { icon: 'ti-list', tone: 'indigo', label: 'Payments', value: String(data.totals.records) },
      { icon: 'ti-money', tone: 'teal', label: 'Received', value: money(data.totals.amount, cur) },
      // The three sources add up to Received exactly.
      { icon: 'ti-credit-card', tone: 'green', label: 'Online Checkouts', value: money(sourceAmount('online'), cur) },
      { icon: 'ti-layout-list-thumb', tone: 'orange', label: 'Fee Schedules', value: money(sourceAmount('fee'), cur) },
      { icon: 'ti-pencil', tone: 'indigo', label: 'Manual Orders', value: money(sourceAmount('manual'), cur) },
      // Money that went back out in the period, told beside what came in.
      ...(refunded > 0 ? [
        { icon: 'ti-back-left', tone: 'orange', label: `Refunded (${refunds.length} refund${refunds.length === 1 ? '' : 's'})`, value: money(refunded, cur) },
        { icon: 'ti-money', tone: 'teal', label: 'Net Received (Received − Refunded)', value: money(data.totals.net, cur) },
      ] : []),
    ],
    breakdowns: [
      { title: 'By source', rows: data.bySource.map((g) => [SOURCE_LABELS[g.source] || g.source, count(g), money(g.amount, g.currency || cur)]), note: 'Online, fee schedules and manual orders add up to Received.' },
      { title: 'By method', rows: data.byMethod.map((g) => [methodLabel(g.method), count(g), money(g.amount, g.currency || cur)]) },
      { title: 'By course / item', rows: data.byItem.map((g) => [g.title, count(g), money(g.amount, g.currency || cur)]) },
      {
        title: 'By batch',
        rows: data.byBatch.map((g) => [g.batch, count(g), money(g.amount, g.currency || cur)]),
        note: 'By the student’s current batches; a student in two batches counts in both.',
      },
      {
        title: 'Refunds recorded in the period',
        rows: refunds.map((r, index) => [`${index + 1}. Order ${r.orderNumber}`, `${fmtDay(r.refundedOn)} · ${methodLabel(r.mode)}${r.note ? ` · ${r.note}` : ''}`, `-${money(r.amount, r.currency || cur)}`]),
        note: 'Refunds are records of money paid back by other means; they are not taken out of the payment rows above.',
      },
    ],
  };
}

/** The delivery orders report from the API as columns, rows and summary figures. No amounts but what a call back cost. */
function buildDeliveriesReport(data, status) {
  // A total is in the institute's currency; each row and group carries its own.
  const cur = data.totals?.currency || data.currency;
  const columns = [
    { label: 'Order ID' }, { label: 'Order Date' }, { label: 'Customer' }, { label: 'Phone' }, { label: 'Items' },
    { label: 'Units', numeric: true, plain: true, total: data.totals.units },
    { label: 'Status' }, { label: 'Courier' }, { label: 'Tracking No.' }, { label: 'City' }, { label: 'Pincode' },
    { label: 'Call-back Cost', numeric: true, total: data.totals.callbackCost },
    { label: 'Call-back Note' },
  ];
  const rows = data.rows.map((o) => [
    o.orderNumber, fmtDay(o.orderDate), o.address?.name || customerName(o), (o.address?.mobile ? formatPhone(o.address, 'mobile') : formatPhone(o.customer, 'mobile')) || '—',
    o.items.map((item) => `${item.quantity} × ${item.title}`).join('; '), o.units,
    deliveryStatusMeta(o.delivery.status).label, o.delivery.courier || '—', o.delivery.trackingNumber || '—',
    o.address?.city || '—', o.address?.pincode ? String(o.address.pincode) : '—',
    o.delivery.callbackCost ?? 0, o.delivery.callbackNote || '—',
  ]);
  const of = (key) => data.byStatus.find((g) => g.status === key)?.orders || 0;
  const count = (n) => `${n} order${n === 1 ? '' : 's'}`;
  return {
    kind: 'deliveries', currency: cur, rowCurrencies: data.rows.map((o) => o.delivery?.currency || o.currency), title: status ? `Delivery Orders Report — ${deliveryStatusMeta(status).label}` : 'Delivery Orders Report', columns, rows,
    highlights: [
      { icon: 'ti-truck', tone: 'indigo', label: 'Delivery Orders', value: String(data.totals.records) },
      { icon: 'ti-package', tone: 'teal', label: 'Units', value: String(data.totals.units) },
      { icon: 'ti-check', tone: 'green', label: 'Dispatched Or Completed', value: String(of('despatched') + of('completed')) },
      { icon: 'ti-back-left', tone: 'orange', label: 'Cancelled Or Called Back', value: String(of('cancelled') + of('called_back') + of('returned')) },
    ],
    breakdowns: [
      { title: 'By status', rows: data.byStatus.map((g) => [deliveryStatusMeta(g.status).label, count(g.orders), `${g.units} unit${g.units === 1 ? '' : 's'}`]) },
      { title: 'By item', rows: data.byItem.map((g) => [g.code ? `${g.title} (${g.code})` : g.title, count(g.orders), `${g.quantity} unit${g.quantity === 1 ? '' : 's'}`]) },
      { title: 'By courier', rows: data.byCourier.map((g) => [g.courier, count(g.orders), '']), note: 'Only orders that have a courier noted.' },
    ],
  };
}

/** The hostel payments report (crispr-api /api/admin/hostel-fee/reports/payments): what each student of a hostel paid in the period. */
function buildHostelReport(data) {
  // A total is in the institute's currency; each row and group carries its own.
  const cur = data.totals?.currency || data.currency;
  const typeLabel = { RENT: 'Monthly fee', OTHER: 'Other', DEPOSIT: 'Caution deposit' };
  const columns = [
    { label: 'Paid On' }, { label: 'Student' }, { label: 'Hostel' }, { label: 'For' }, { label: 'Fee Month' }, { label: 'Type' },
    { label: 'Mode' }, { label: 'Receipt No.' }, { label: 'Note' }, { label: 'Recorded By' },
    { label: 'Amount', numeric: true, total: data.totals.amount },
  ];
  const rows = data.rows.map((p) => [
    fmtDay(p.paidOn), p.name || `Student #${p.candidateId}`, p.residence || '—', p.title || '—', p.month || '—', typeLabel[p.type] || p.type || '—',
    p.mode || '—', p.receiptNo || '—', p.note || '—', p.recordedBy || '—', p.amount,
  ]);
  const count = (g) => `${g.payments} payment${g.payments === 1 ? '' : 's'}`;
  const students = new Set(data.rows.map((p) => p.candidateId)).size;
  return {
    kind: 'hostel', currency: cur, rowCurrencies: data.rows.map((p) => p.currency), title: data.residence ? `Hostel Payments Report — ${data.residence.name}` : 'Hostel Payments Report', columns, rows,
    highlights: [
      { icon: 'ti-list', tone: 'indigo', label: 'Payments', value: String(data.totals.records) },
      { icon: 'ti-money', tone: 'teal', label: 'Received', value: money(data.totals.amount, cur) },
      { icon: 'ti-user', tone: 'green', label: 'Students Who Paid', value: String(students) },
      { icon: 'ti-home', tone: 'orange', label: 'Hostels', value: String(data.byResidence.length) },
    ],
    breakdowns: [
      { title: 'By hostel', rows: data.byResidence.map((g) => [g.residence, count(g), money(g.amount, g.currency || cur)]) },
      { title: 'By payment mode', rows: data.byMode.map((g) => [g.mode || '—', count(g), money(g.amount, g.currency || cur)]) },
      { title: 'By type', rows: data.byType.map((g) => [typeLabel[g.type] || g.type, count(g), money(g.amount, g.currency || cur)]) },
      { title: 'By day', rows: data.byDay.map((g) => [fmtDay(g.date), count(g), money(g.amount, g.currency || cur)]) },
    ],
  };
}

const REPORT_TYPES = [
  { value: 'orders', label: 'Orders', icon: 'ti-receipt', hint: 'Every order placed during the period' },
  { value: 'payments', label: 'Payments', icon: 'ti-wallet', hint: 'Every payment received during the period' },
  { value: 'deliveries', label: 'Delivery Orders', icon: 'ti-truck', hint: 'What was dispatched, completed, cancelled or called back' },
  // Shown to those who can see hostel fees (hostelFee.view).
  { value: 'hostel', label: 'Hostel Payments', icon: 'ti-home', hint: 'What each student in a hostel paid during the period' },
];

export default function CommerceReportsPage() {
  // A link (the Daily Digest's) can open a report with its dates filled in: ?report=payments&from=…&to=…
  const [reportType, setReportType] = useState(() => linkedChoice('report', ['orders', 'payments', 'deliveries', 'hostel'], 'orders'));
  const [monthFrom, setMonthFrom] = useState('');
  const [monthTo, setMonthTo] = useState('');
  const [deliveryStatus, setDeliveryStatus] = useState('');
  // Where the orders came from: '' = every source, or online | manual | fee.
  const [reportSource, setReportSource] = useState('');
  const { can } = usePermission();
  const canHostel = can(PERMS.HOSTEL_FEE_VIEW);
  const [residenceId, setResidenceId] = useState('');
  const [residences, setResidences] = useState([]);

  useEffect(() => {
    if (!canHostel) return undefined;
    let live = true;
    listResidences({ activeOnly: 0, perPage: 100 })
      .then((body) => { if (live) setResidences(Array.isArray(body?.data) ? body.data : []); })
      .catch(() => { if (live) setResidences([]); });
    return () => { live = false; };
  }, [canHostel]);
  const [periodMode, setPeriodMode] = useState('range');
  const [fromStr, setFromStr] = useState(() => linkedDateRange()?.from || '');
  const [toStr, setToStr] = useState(() => linkedDateRange()?.to || '');
  const [monthStr, setMonthStr] = useState('');
  const [fyStart, setFyStart] = useState(() => fyOf(instituteNow()));
  const [courseCodes, setCourseCodes] = useState([]); // [] = all courses / items
  const [batchIds, setBatchIds] = useState([]); // [] = all students
  const [method, setMethod] = useState('');
  const [orderStatus, setOrderStatus] = useState('');     // the order's own status (life cycle)
  const [paymentStatus, setPaymentStatus] = useState(''); // how much of it is paid
  const [report, setReport] = useState(null);
  const [error, setError] = useState('');
  const [generating, setGenerating] = useState(false);
  const [options, setOptions] = useState({ catalog: [], batches: [], methods: [] });
  const [optionsError, setOptionsError] = useState('');
  const [optionsKey, setOptionsKey] = useState(0);
  const requestRef = useRef(null);

  useEffect(() => {
    const controller = new AbortController();
    setOptionsError('');
    getCommerceFilters({ signal: controller.signal })
      .then(setOptions)
      .catch((err) => {
        if (controller.signal.aborted) return;
        setOptionsError(apiError(err, 'Could not load the courses and batches.').message);
      });
    return () => controller.abort();
  }, [optionsKey]);

  useEffect(() => () => requestRef.current?.abort(), []);

  const catalogByCode = useMemo(() => new Map(options.catalog.map((c) => [c.code, c])), [options.catalog]);
  const batchById = useMemo(() => new Map(options.batches.map((b) => [b.id, b])), [options.batches]);
  const period = resolvePeriod({ periodMode, fromStr, toStr, monthStr, monthFrom, monthTo, fyStart });
  // Delivery orders carry no course, batch or method to narrow by: only where they stand.
  const isDeliveries = reportType === 'deliveries';
  const isHostel = reportType === 'hostel';
  // Neither carries a course, batch or method to narrow by.
  const ownFilters = isDeliveries || isHostel;

  function applyPreset(preset) {
    const patch = preset.make(instituteNow());
    setPeriodMode(patch.periodMode);
    if (patch.fromStr != null) setFromStr(patch.fromStr);
    if (patch.toStr != null) setToStr(patch.toStr);
    if (patch.monthStr != null) setMonthStr(patch.monthStr);
    if (patch.fyStart != null) setFyStart(patch.fyStart);
    setError('');
  }

  async function generate() {
    if (!period) {
      setError({ range: 'Pick a valid from / to date (from must not be after to).', months: 'Pick the first and the last month (the first must not be after the last).' }[periodMode] || 'Pick a month.');
      return;
    }
    setError('');

    const filters = [];
    if (!isHostel && reportSource) filters.push(['Source', SOURCE_LABELS[reportSource] || reportSource]);
    if (isDeliveries && deliveryStatus) filters.push(['Delivery status', deliveryStatusMeta(deliveryStatus).label]);
    if (isHostel && residenceId) filters.push(['Hostel', residences.find((r) => String(r.id) === String(residenceId))?.name || `Hostel #${residenceId}`]);
    if (!ownFilters && courseCodes.length) {
      filters.push([
        courseCodes.length === 1 ? 'Course / item' : 'Courses / items',
        courseCodes.map((code) => `${catalogByCode.get(code)?.title || code} (${code})`).join(', '),
      ]);
    }
    if (!ownFilters && batchIds.length) {
      filters.push([batchIds.length === 1 ? 'Student batch' : 'Student batches', batchIds.map((id) => batchById.get(id)?.name || id).join(', ')]);
    }
    if (reportType === 'payments' && method) filters.push(['Payment method', methodLabel(method)]);
    if (reportType === 'orders' && orderStatus) filters.push(['Order status', orderLifecycleMeta(orderStatus).label]);
    if (reportType === 'orders' && paymentStatus) filters.push(['Payment status', orderStatusMeta(paymentStatus).label]);

    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    setGenerating(true);
    try {
      const query = { from: period.from, to: period.to, catalogCodes: courseCodes, batchIds, source: reportSource };
      let built;
      if (isDeliveries) built = buildDeliveriesReport(await getDeliveriesReport({ from: period.from, to: period.to, status: deliveryStatus, source: reportSource }, { signal: controller.signal }), deliveryStatus);
      else if (isHostel) built = buildHostelReport(await getHostelPaymentsReport({ from: period.from, to: period.to, residenceId: residenceId || undefined }, { signal: controller.signal }));
      else if (reportType === 'orders') built = buildOrdersReport(await getOrdersReport({ ...query, orderStatus, status: paymentStatus }, { signal: controller.signal }));
      else built = buildPaymentsReport(await getPaymentsReport({ ...query, method }, { signal: controller.signal }), method);
      setReport({ ...built, periodLabel: period.label, filters });
    } catch (err) {
      if (controller.signal.aborted) return;
      // Never leave an older report on screen under an error for a new one.
      setReport(null);
      setError(apiError(err, 'Could not generate the report.').message);
    } finally {
      if (!controller.signal.aborted) setGenerating(false);
    }
  }

  function slug(r) {
    return `${r.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${r.periodLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`.replace(/-+$/, '');
  }

  // The currency of a row of the report (each row carries its own; the report's when it does not).
  const rowCurrency = (r) => report?.rowCurrencies?.[r] || report?.currency;

  function handleView(print) {
    const ok = openReportWindow({
      title: report.title,
      meta: [['Period', report.periodLabel], ...report.filters],
      highlights: report.highlights,
      columns: report.columns,
      rows: report.rows.map((row, r) => row.map((cell, i) => (report.columns[i].numeric && !report.columns[i].plain ? money(cell, rowCurrency(r)) : cell))),
      totalsRow: report.columns.map((col, i) => (i === 0 ? 'TOTAL' : col.total == null ? '' : col.plain ? String(col.total) : money(col.total, report.currency))),
      print,
    });
    if (!ok) setError('Pop-up blocked — allow pop-ups for this site to view or download the report.');
  }

  // The rows of a file: money columns in major units. `asMoney` is paiseToDecimal ("2500.50") for
  // CSV text and paiseToRupeesNumber (2500.5, a real number cell) for Excel.
  const exportRows = (asMoney) => report.rows.map((row, r) => row.map((cell, i) => (isMoney(report.columns[i]) ? asMoney(cell, { currency: rowCurrency(r) }) : cell)));
  const exportTotals = (asMoney) => report.columns.map((col, i) => (i === 0 ? 'TOTAL' : col.total == null ? '' : isMoney(col) ? asMoney(col.total, { currency: report.currency }) : col.total));
  const exportLabels = () => report.columns.map((c) => (isMoney(c) ? `${c.label} (${currencySymbol(report.currency)})` : c.label));

  function handleCsv() {
    downloadCsv(
      `${slug(report)}.csv`,
      [report.title, `Period: ${report.periodLabel}`, ...report.filters.map(([k, v]) => `${k}: ${v}`), exportMoneyNote(report.currency), ''],
      exportLabels(),
      exportRows(paiseToDecimal),
      exportTotals(paiseToDecimal),
    );
  }

  // A real workbook: the heading lines, the columns, every row, then the totals. Amounts stay numbers.
  function handleXlsx() {
    const heading = [[report.title], [`Period: ${report.periodLabel}`], ...report.filters.map(([k, v]) => [`${k}: ${v}`]), [exportMoneyNote(report.currency)], []];
    downloadXlsx(`${slug(report)}.xlsx`, {
      sheetName: report.title,
      rows: [...heading, exportLabels(), ...exportRows(paiseToRupeesNumber), exportTotals(paiseToRupeesNumber)],
      boldRows: [0, heading.length, heading.length + 1 + report.rows.length],
    });
  }

  function changeType(type) {
    requestRef.current?.abort();
    setGenerating(false);
    setReportType(type);
    setReport(null);
    setError('');
  }

  return (
    <section className="commerce-reports-page data-table-page">
      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="fa fa-bar-chart" /></span>
          <div>
            <h2>Commerce Reports</h2>
            <p>Order, payment and delivery order reports for any period, filtered by course, payment method, student batch or status. Download as PDF or Excel.</p>
          </div>
        </div>
      </div>

      <div className="crp-wizard form-modal">
        <div className="crp-step">
          <div className="crp-step-head">
            <span className="crp-step-num">1</span>
            <div>
              <h4>Report type</h4>
              <p>What do you want to report on?</p>
            </div>
          </div>
          <div className="crp-step-body">
            <div className="crp-seg">
              {REPORT_TYPES.filter((type) => type.value !== 'hostel' || canHostel).map((type) => (
                <button key={type.value} type="button" className={reportType === type.value ? 'active' : ''} onClick={() => changeType(type.value)}>
                  <span className="crp-seg-icon"><Icon className={`ti ${type.icon}`} /></span>
                  <span className="crp-seg-text">{type.label}<span>{type.hint}</span></span>
                  <Icon className="ti ti-check crp-seg-check" />
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="crp-step">
          <div className="crp-step-head">
            <span className="crp-step-num">2</span>
            <div>
              <h4>Period</h4>
              <p>Pick a date range, a month, a range of months, or a financial year</p>
            </div>
          </div>
          <div className="crp-step-body">
            <div className="crp-period-toolbar">
              <div className="crp-seg crp-seg-small">
                <button type="button" className={periodMode === 'range' ? 'active' : ''} onClick={() => setPeriodMode('range')}><Icon className="ti ti-direction-alt" /> Date range</button>
                <button type="button" className={periodMode === 'month' ? 'active' : ''} onClick={() => setPeriodMode('month')}><Icon className="ti ti-calendar" /> Month</button>
                <button type="button" className={periodMode === 'months' ? 'active' : ''} onClick={() => setPeriodMode('months')}><Icon className="ti ti-calendar" /> Month range</button>
                <button type="button" className={periodMode === 'fy' ? 'active' : ''} onClick={() => setPeriodMode('fy')}><Icon className="ti ti-briefcase" /> Financial year</button>
              </div>
              <div className="crp-presets">
                <span>Quick picks</span>
                {PRESETS.map((preset) => (
                  <button key={preset.label} type="button" onClick={() => applyPreset(preset)}>{preset.label}</button>
                ))}
              </div>
            </div>

            {periodMode === 'range' && (
              <div className="crp-range-group">
                <label className="crp-range-field">
                  <span>From <b className="req">*</b></span>
                  <DateInput type="date" value={fromStr} max={toStr || undefined} onChange={(e) => { setFromStr(e.target.value); setError(''); }} />
                </label>
                <span className="crp-range-arrow"><Icon className="ti ti-arrow-right" /></span>
                <label className="crp-range-field">
                  <span>To <b className="req">*</b></span>
                  <DateInput type="date" value={toStr} min={fromStr || undefined} onChange={(e) => { setToStr(e.target.value); setError(''); }} />
                </label>
              </div>
            )}

            {periodMode === 'month' && (
              <MonthGridPicker value={monthStr} onChange={(v) => { setMonthStr(v); setError(''); }} />
            )}

            {periodMode === 'months' && (
              <div className="crp-range-group">
                <label className="crp-range-field">
                  <span>From month <b className="req">*</b></span>
                  <DateInput type="month" value={monthFrom} max={monthTo || undefined} onChange={(e) => { setMonthFrom(e.target.value); setError(''); }} />
                </label>
                <span className="crp-range-arrow"><Icon className="ti ti-arrow-right" /></span>
                <label className="crp-range-field">
                  <span>To month <b className="req">*</b></span>
                  <DateInput type="month" value={monthTo} min={monthFrom || undefined} onChange={(e) => { setMonthTo(e.target.value); setError(''); }} />
                </label>
              </div>
            )}

            {periodMode === 'fy' && (
              <div className="crp-fy-chips">
                {fyOptions().map((y) => (
                  <button key={y} type="button" className={fyStart === y ? 'active' : ''} onClick={() => setFyStart(y)}>
                    <strong>FY {y}–{String((y + 1) % 100).padStart(2, '0')}</strong>
                    <span>Apr {y} – Mar {y + 1}</span>
                    <Icon className="ti ti-check" />
                  </button>
                ))}
              </div>
            )}

            {period ? (
              <div className="crp-period-echo">
                <Icon className="ti ti-calendar" /> Reporting period: <strong>{period.label}</strong>
                <em>{periodDays(period)} {periodDays(period) === 1 ? 'day' : 'days'}</em>
              </div>
            ) : (
              <div className="crp-period-echo is-empty">
                <Icon className="ti ti-info-alt" /> {periodMode === 'range' && fromStr && toStr && fromStr > toStr
                  ? `“From” (${fmtDay(fromStr)}) is after “To” (${fmtDay(toStr)}): choose a “To” date on or after “From”.`
                  : ({ range: 'Pick both dates to set the period', months: 'Pick the first and the last month to set the period' }[periodMode] || 'Pick a month to set the period')}
              </div>
            )}
          </div>
        </div>

        <div className="crp-step">
          <div className="crp-step-head">
            <span className="crp-step-num">3</span>
            <div>
              <h4>Narrow it down <em>optional</em></h4>
              <p>{isHostel ? 'Limit the report to one hostel' : isDeliveries ? 'Limit the report to where the delivery stands' : <>Limit the report to a course, a batch, or {reportType === 'payments' ? 'a payment method' : 'an order status'}</>}</p>
            </div>
          </div>
          <div className="crp-step-body">
            {optionsError ? (
              <p className="co-form-error" role="alert">
                <Icon className="ti ti-alert" /> {optionsError}{' '}
                <button type="button" className="opc-link" onClick={() => setOptionsKey((key) => key + 1)}>Retry</button>
              </p>
            ) : null}
            {isHostel ? (
              <div className="asset-form-grid">
                <div className="field-cell">
                  <div className="float-field float-always">
                    <Select className="float-control" value={residenceId} onChange={(e) => setResidenceId(e.target.value)} aria-label="Hostel">
                      <option value="">All hostels</option>
                      {residences.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                    </Select>
                    <span className="float-label">Hostel</span>
                  </div>
                </div>
              </div>
            ) : null}
            {isHostel ? null : isDeliveries ? (
              <div className="asset-form-grid">
                <div className="field-cell">
                  <div className="float-field float-always">
                    <Select className="float-control" value={deliveryStatus} onChange={(e) => setDeliveryStatus(e.target.value)} aria-label="Delivery status">
                      <option value="">All delivery orders</option>
                      {DELIVERY_STATUSES.map((s) => <option key={s} value={s}>{deliveryStatusMeta(s).label}</option>)}
                    </Select>
                    <span className="float-label">Delivery Status</span>
                  </div>
                </div>
                <div className="field-cell">
                  <div className="float-field float-always">
                    <Select className="float-control" value={reportSource === 'fee' ? '' : reportSource} onChange={(e) => setReportSource(e.target.value)} aria-label="Order source">
                      <option value="">Online and manual</option>
                      <option value="online">{SOURCE_LABELS.online}</option>
                      <option value="manual">{SOURCE_LABELS.manual}</option>
                    </Select>
                    <span className="float-label">Source</span>
                  </div>
                </div>
              </div>
            ) : (
            <div className="asset-form-grid">
              <div className="field-cell">
                <div className="float-field float-always msd-field">
                  <MultiSelectDropdown
                    value={courseCodes}
                    onChange={setCourseCodes}
                    options={options.catalog.map((c) => c.code)}
                    getLabel={(code) => {
                      const c = catalogByCode.get(code);
                      return c ? `${c.title} (${c.code})` : code;
                    }}
                    allLabel="All courses / items"
                    plural="items"
                    searchPlaceholder="Search courses and items…"
                    buttonClassName="float-control"
                  />
                  <span className="float-label">Course / Catalog Item</span>
                </div>
              </div>
              <div className="field-cell">
                <div className="float-field float-always msd-field">
                  <MultiSelectDropdown
                    value={batchIds}
                    onChange={setBatchIds}
                    options={options.batches.map((b) => b.id)}
                    getLabel={(id) => batchById.get(id)?.name || id}
                    allLabel="All students"
                    plural="batches"
                    searchPlaceholder="Search batches…"
                    buttonClassName="float-control"
                  />
                  <span className="float-label">Student Batch</span>
                </div>
              </div>
              <div className="field-cell">
                <div className="float-field float-always">
                  <Select className="float-control" value={reportSource} onChange={(e) => setReportSource(e.target.value)} aria-label="Order source">
                    <option value="">All sources</option>
                    {['online', 'manual', 'fee'].map((value) => <option key={value} value={value}>{SOURCE_LABELS[value]}</option>)}
                  </Select>
                  <span className="float-label">Source</span>
                </div>
              </div>
              {reportType === 'payments' ? (
                <div className="field-cell">
                  <div className="float-field float-always">
                    <Select className="float-control" value={method} onChange={(e) => setMethod(e.target.value)} aria-label="Payment method">
                      <option value="">All payment methods</option>
                      {options.methods.map((m) => <option key={m} value={m}>{methodLabel(m)}</option>)}
                    </Select>
                    <span className="float-label">Payment Method</span>
                  </div>
                </div>
              ) : (
                <>
                  <div className="field-cell">
                    <div className="float-field float-always">
                      <Select className="float-control" value={orderStatus} onChange={(e) => setOrderStatus(e.target.value)} aria-label="Order status">
                        <option value="">All orders</option>
                        {ORDER_LIFECYCLE.map((s) => <option key={s} value={s}>{orderLifecycleMeta(s).label}</option>)}
                      </Select>
                      <span className="float-label">Order Status</span>
                    </div>
                  </div>
                  <div className="field-cell">
                    <div className="float-field float-always">
                      <Select className="float-control" value={paymentStatus} onChange={(e) => setPaymentStatus(e.target.value)} aria-label="Payment status">
                        <option value="">Any payment status</option>
                        {PAYMENT_STATUSES.map((s) => <option key={s} value={s}>{orderStatusMeta(s).label}</option>)}
                      </Select>
                      <span className="float-label">Payment Status</span>
                    </div>
                  </div>
                </>
              )}
            </div>
            )}
          </div>
        </div>

        <div className="crp-generate-row">
          {error
            ? <p className="field-error" role="alert"><Icon className="ti ti-alert" /> {error}</p>
            : (
              <p className="crp-generate-summary">
                <Icon className="ti ti-info-alt" />
                {REPORT_TYPES.find((type) => type.value === reportType)?.label}
                {period ? <> · {period.label}</> : <> · pick a period</>}
                {!isHostel && reportSource ? ` · ${SOURCE_LABELS[reportSource] || reportSource}` : ''}
                {isDeliveries && deliveryStatus ? ` · ${deliveryStatusMeta(deliveryStatus).label}` : ''}
                {isHostel && residenceId ? ` · ${residences.find((r) => String(r.id) === String(residenceId))?.name || 'one hostel'}` : ''}
                {ownFilters ? '' : courseCodes.length ? ` · ${courseCodes.length} item${courseCodes.length === 1 ? '' : 's'}` : ''}
                {!ownFilters && batchIds.length ? ` · ${batchIds.length} batch${batchIds.length === 1 ? '' : 'es'}` : ''}
                {reportType === 'payments' && method ? ` · ${methodLabel(method)}` : ''}
                {reportType === 'orders' && orderStatus ? ` · ${orderLifecycleMeta(orderStatus).label}` : ''}
                {reportType === 'orders' && paymentStatus ? ` · ${orderStatusMeta(paymentStatus).label}` : ''}
              </p>
            )}
          <button type="button" className="page-action-button" onClick={generate} disabled={generating}>
            <Icon className="ti ti-bar-chart" /> {generating ? 'Generating…' : 'Generate Report'}
          </button>
        </div>
      </div>

      {report ? (
        <div className={`crp-result ${generating ? 'co-table-refreshing' : ''}`}>
          <div className="crp-result-header">
            <div className="crp-result-title">
              <span className="crp-result-icon"><Icon className={report.kind === 'orders' ? 'ti ti-receipt' : 'ti ti-wallet'} /></span>
              <div>
                <h3>{report.title}</h3>
                <div className="crp-chips">
                  <span className="crp-chip crp-chip-period"><Icon className="ti ti-calendar" /> {report.periodLabel}</span>
                  {report.filters.map(([k, v]) => <span key={k} className="crp-chip"><Icon className="ti ti-filter" /> {v}</span>)}
                </div>
              </div>
            </div>
            {report.rows.length > 0 ? (
              <div className="crp-result-actions">
                <button type="button" className="legacy-btn legacy-btn-default" onClick={() => handleView(false)}><Icon className="ti ti-new-window" /> View HTML</button>
                <button type="button" className="legacy-btn legacy-btn-default" onClick={handleXlsx}><Icon className="ti ti-file-spreadsheet" /> Excel (.xlsx)</button>
                <button type="button" className="legacy-btn legacy-btn-default" onClick={handleCsv}><Icon className="ti ti-download" /> CSV</button>
                <button type="button" className="legacy-btn legacy-btn-success" onClick={() => handleView(true)}><Icon className="ti ti-printer" /> PDF</button>
              </div>
            ) : null}
          </div>

          <div className="orders-stats-row crp-stats">
            {report.highlights.map((h) => (
              <div key={h.label} className="stat-card"><div className={`stat-icon ${h.tone}`}><Icon className={`ti ${h.icon}`} /></div><div className="stat-info"><h3>{h.value}</h3><p>{h.label}</p></div></div>
            ))}
          </div>

          {report.rows.length === 0 ? (
            <div className="empty-state">
              <Icon className="ti ti-bar-chart" />
              <h4>No records in this period</h4>
              <p>Nothing matched the selected period and filters — widen the period or clear a filter.</p>
            </div>
          ) : (
            <>
              <div className="crp-breakdowns">
                {report.breakdowns.filter((b) => b.rows.length > 0).map((b) => (
                  <div key={b.title} className="crp-breakdown">
                    <h5>{b.title}</h5>
                    <table>
                      <tbody>
                        {b.rows.map((row, rowIndex) => (
                          <tr key={`${rowIndex}-${row[0]}`}><td>{row[0]} <small>· {row[1]}</small></td><td className="crp-num">{row[2]}</td></tr>
                        ))}
                      </tbody>
                    </table>
                    {b.note ? <p className="crp-breakdown-note">{b.note}</p> : null}
                  </div>
                ))}
              </div>

              <div className="students-table-container">
                <table className="students-table crp-table">
                  <thead>
                    <tr>{report.columns.map((c) => <th key={c.label} className={c.numeric ? 'crp-num' : ''}>{c.label}</th>)}</tr>
                  </thead>
                  <tbody>
                    {report.rows.map((row, rIndex) => (
                      <tr key={rIndex}>
                        {row.map((cell, i) => (
                          <td key={i} className={report.columns[i].numeric ? 'crp-num' : ''}>
                            {report.columns[i].numeric && !report.columns[i].plain ? money(cell, rowCurrency(rIndex)) : cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                    <tr className="crp-totals-row">
                      {report.columns.map((col, i) => (i === 0 ? 'TOTAL' : col.total == null ? '' : col.plain ? String(col.total) : money(col.total, report.currency))).map((cell, i) => (
                        <td key={i} className={report.columns[i].numeric ? 'crp-num' : ''}>{cell}</td>
                      ))}
                    </tr>
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      ) : null}
    </section>
  );
}

/** Year stepper + 12-month grid — replaces the native month input. */
function MonthGridPicker({ value, onChange }) {
  const now = instituteNow();
  const selYear = value ? Number(value.split('-')[0]) : null;
  const selMonth = value ? Number(value.split('-')[1]) : null;
  const [viewYear, setViewYear] = useState(selYear || now.getFullYear());
  return (
    <div className="crp-month-picker">
      <div className="crp-month-picker-head">
        <button type="button" aria-label="Previous year" onClick={() => setViewYear((y) => y - 1)}><Icon className="ti ti-angle-left" /></button>
        <strong>{viewYear}</strong>
        <button type="button" aria-label="Next year" onClick={() => setViewYear((y) => y + 1)}><Icon className="ti ti-angle-right" /></button>
      </div>
      <div className="crp-month-grid">
        {MONTH_NAMES.map((name, i) => {
          const isSel = selYear === viewYear && selMonth === i + 1;
          const isNow = now.getFullYear() === viewYear && now.getMonth() === i;
          return (
            <button
              key={name}
              type="button"
              className={`${isSel ? 'active' : ''} ${isNow ? 'is-current' : ''}`}
              title={`${name} ${viewYear}`}
              onClick={() => onChange(`${viewYear}-${pad2(i + 1)}`)}
            >
              {name.slice(0, 3)}
            </button>
          );
        })}
      </div>
    </div>
  );
}
