import React, { useState } from 'react';
import DateInput from '../DatePicker';
import Icon from '../Icon';
import Select from '../Select';
import { apiError } from '../../lib/api';
import { exportMoneyNote, formatMoney, paiseToRupeesNumber } from '../../lib/money';
import { instituteToday } from '../../lib/instituteTime';
import { getGstRegister } from '../../lib/reconciliationApi';
import { downloadXlsx } from '../../lib/xlsxExport';
import { StatCards, exportStamp, fmtDay, monthLabel } from './shared';

// The GST register for the accountant: a workbook built from how the portal
// stores tax. Columns the portal cannot fill are left empty and listed on the
// Notes sheet. No tax figure is invented here.

const money = paiseToRupeesNumber;
// An amount the portal does not hold is an empty cell, never a zero.
const known = (paise) => (paise === null || paise === undefined ? '' : money(paise));
const rate = (basisPoints) => (basisPoints === null || basisPoints === undefined ? '' : Number((basisPoints / 100).toFixed(2)));

/** The sheets of the workbook from the register the API answers. */
export function gstWorkbook(register) {
  const period = `${fmtDay(register.period.from)} to ${fmtDay(register.period.to)}`;
  const head = [
    [`Seller: ${register.seller.name || 'Not set'} | GSTIN: ${register.seller.gstin || 'Not set in Settings'}${register.centre ? ` | Centre: ${register.centre.name}` : ''}`],
    [`Period: ${period}. ${exportMoneyNote()} ${exportStamp()}`],
  ];
  const invoices = register.invoices;
  const check = register.check;
  const sum = (key) => invoices.reduce((total, row) => total + (row[key] || 0), 0);
  const invoiceRow = (row) => [
    row.invoiceNo || '', row.invoiceDate || '', row.orderNumber, row.sourceLabel, row.customerName || '', row.customerGstin || '', row.supplyType, row.placeOfSupply || '',
    row.description, '', money(row.taxableValue), rate(row.effectiveRateBp), known(row.cgst), known(row.sgst), known(row.igst), known(row.gstUnsplit), known(row.otherTax),
    row.taxStored ? money(row.taxTotal) : '', money(row.otherCharges), money(row.invoiceValue), money(row.difference), money(row.received), row.orderStatus,
  ];
  const invoiceHead = ['Invoice No.', 'Invoice Date', 'Order No.', 'Order Kind', 'Customer', 'Customer GSTIN', 'Supply Type', 'Place Of Supply', 'Description', 'HSN / SAC',
    'Taxable Value', 'Effective Rate % (computed)', 'CGST', 'SGST', 'IGST', 'GST (not split)', 'Other Tax', 'Total Tax', 'Other Charges', 'Invoice Value', 'Unexplained Difference', 'Received So Far', 'Order Status'];

  const supplies = [
    ['Outward Supplies Register (invoice-wise)'], ...head, [],
    invoiceHead,
    ...invoices.map(invoiceRow),
    [`Total (${invoices.length})`, '', '', '', '', '', '', '', '', '', money(sum('taxableValue')), '', money(sum('cgst')), money(sum('sgst')), money(sum('igst')), money(sum('gstUnsplit')), money(sum('otherTax')),
      money(sum('taxTotal')), money(sum('otherCharges')), money(sum('invoiceValue')), money(sum('difference')), money(sum('received'))],
  ];

  const refunds = [
    ['Credit Notes And Refunds Register'], ...head,
    ['The portal records refunds, not credit notes. The credit note and tax columns are empty for the accountant to fill.'], [],
    ['Refund Date', 'Credit Note No.', 'Original Invoice No.', 'Order No.', 'Order Kind', 'Customer', 'Refund Amount', 'Taxable Value', 'Tax', 'Refund Mode', 'Note'],
    ...register.refunds.map((row) => [row.refundedOn || '', '', row.originalInvoiceNo || '', row.orderNumber, row.sourceLabel, row.customerName || '', money(row.amount), '', '', row.mode || '', row.note || '']),
    [`Total (${register.refunds.length})`, '', '', '', '', '', money(register.refunds.reduce((total, row) => total + row.amount, 0))],
  ];

  const sac = [
    ['HSN / SAC Summary'], ...head,
    ['The portal holds no HSN or SAC code. Supplies are grouped by kind of order so the accountant can assign the code.'], [],
    ['HSN / SAC', 'Kind Of Supply', 'Tax Stored In Portal', 'Invoices', 'Taxable Value', 'Total Tax', 'Invoice Value'],
    ...register.sac.map((row) => ['', row.supply, row.taxStored ? 'Yes' : 'No', row.count, money(row.taxableValue), row.taxStored ? money(row.taxTotal) : '', money(row.invoiceValue)]),
    ['Total', '', '', invoices.length, money(check.taxableValue), money(check.taxTotal), money(check.invoiceValue)],
  ];

  const rates = [
    ['Rate-wise Summary'], ...head,
    ['The rate is computed as tax divided by taxable value, rounded to 0.1%. It is not a rate stored in the portal.'], [],
    ['Effective Rate % (computed)', 'Invoices', 'Taxable Value', 'CGST', 'SGST', 'IGST', 'GST (not split)', 'Other Tax', 'Total Tax', 'Invoice Value'],
    ...register.rates.map((row) => [row.rateTenths === null ? 'No tax stored (fee orders)' : Number((row.rateTenths / 10).toFixed(1)), row.count, money(row.taxableValue), money(row.cgst), money(row.sgst), money(row.igst), money(row.gstUnsplit), money(row.otherTax),
      row.rateTenths === null ? '' : money(row.taxTotal), money(row.invoiceValue)]),
    ['Total', invoices.length, money(check.taxableValue), money(sum('cgst')), money(sum('sgst')), money(sum('igst')), money(sum('gstUnsplit')), money(sum('otherTax')), money(check.taxTotal), money(check.invoiceValue)],
  ];

  // GSTR-1 shape: B2B invoice-wise, B2C summarised by place of supply and rate.
  const b2b = invoices.filter((row) => row.supplyType === 'B2B');
  const b2cGroups = new Map();
  invoices.filter((row) => row.supplyType === 'B2C').forEach((row) => {
    const rateKey = row.effectiveRateBp === null ? null : Math.round(row.effectiveRateBp / 10);
    const key = `${row.placeOfSupply || ''}|${rateKey}`;
    const group = b2cGroups.get(key) || { place: row.placeOfSupply || '', rateTenths: rateKey, count: 0, taxableValue: 0, taxTotal: 0, invoiceValue: 0 };
    group.count += 1;
    group.taxableValue += row.taxableValue;
    group.taxTotal += row.taxTotal;
    group.invoiceValue += row.invoiceValue;
    b2cGroups.set(key, group);
  });
  const b2c = [...b2cGroups.values()].sort((a, b) => a.place.localeCompare(b.place) || (a.rateTenths ?? -1) - (b.rateTenths ?? -1));
  const split = [
    ['B2B And B2C Split'], ...head,
    ['An invoice is B2B only when its billing address holds a customer GSTIN. The checkout does not collect one today.'], [],
    ['Supply Type', 'Invoices', 'Taxable Value', 'Total Tax', 'Invoice Value'],
    ...['B2B', 'B2C'].map((type) => [type, register.split[type].count, money(register.split[type].taxableValue), money(register.split[type].taxTotal), money(register.split[type].invoiceValue)]),
    [],
    ['B2B invoices (registered customers)'],
    invoiceHead,
    ...(b2b.length > 0 ? b2b.map(invoiceRow) : [['None in this period']]),
    [],
    ['B2C supplies by place of supply and rate'],
    ['Place Of Supply', 'Effective Rate % (computed)', 'Invoices', 'Taxable Value', 'Total Tax', 'Invoice Value'],
    ...b2c.map((row) => [row.place || 'Not recorded', row.rateTenths === null ? 'No tax stored' : Number((row.rateTenths / 10).toFixed(1)), row.count, money(row.taxableValue), row.rateTenths === null ? '' : money(row.taxTotal), money(row.invoiceValue)]),
  ];
  const splitBold = [0, 5, 9, 10, 10 + Math.max(1, b2b.length) + 2, 10 + Math.max(1, b2b.length) + 3];

  const checks = [
    ['Check: Register Tied To Payments Received'], ...head, [],
    ['Line', 'Amount', 'What it is'],
    ['Invoices in the register', check.invoices, 'A count'],
    ['Invoices with no number yet', check.unnumbered, 'A count. An invoice is numbered when it is first opened in the portal'],
    ['Taxable value', money(check.taxableValue), 'Cart total less discount'],
    ['Total tax stored', money(check.taxTotal), 'Sum of the tax amounts stored on the orders'],
    ['Other charges', money(check.otherCharges), 'Charges stored on the orders that are not a tax'],
    ['Unexplained difference', money(check.difference), 'Invoice value less the three lines above. Should be 0.00'],
    ['Invoice value', money(check.invoiceValue), 'What the invoices of the period are worth'],
    [],
    ['Received so far on these invoices', money(check.receivedOnInvoices), 'On any day, also after the period'],
    ['Still to receive on these invoices', money(check.outstandingOnInvoices), 'Invoice value less received. Fee orders paid in installments are here'],
    [],
    ['Payments received in the period', money(check.paymentsInPeriod), 'Every payment dated in the period, whichever period its invoice belongs to'],
    ['Refunds recorded in the period', money(check.refundsInPeriod), 'See the refunds sheet'],
    ['Payments less refunds', money(check.paymentsInPeriod - check.refundsInPeriod), 'Net money received in the period'],
    [],
    ['Invoices without stored tax', check.withoutStoredTax, 'A count. Fee orders'],
    ['Value of invoices without stored tax', money(check.withoutStoredTaxValue), 'The tax inside this value must be worked out by the accountant'],
  ];

  const fees = [
    ['Gateway Fee GST (Input Credit)'], ...head,
    ['From the gateway settlements dated in the period. Check against the tax invoices the gateway issues before claiming.'], [],
    ['Settled On', 'Gateway', 'Settlement ID', 'UTR', 'Payments Settled', 'Gateway Fee', 'GST On Fee', 'Fee With GST'],
    ...register.gatewayFees.rows.map((row) => [row.settledOn, row.gateway, row.settlementId, row.utr || '', money(row.payments), money(row.fee), money(row.tax), money(row.total)]),
    [`Total (${register.gatewayFees.rows.length})`, '', '', '', '', money(register.gatewayFees.totals.fee), money(register.gatewayFees.totals.tax), money(register.gatewayFees.totals.total)],
  ];

  const notes = [
    ['Notes: Assumptions And Gaps'], ...head, [],
    ['Assumptions'],
    ...register.gaps.assumptions.map((text, index) => [`${index + 1}. ${text}`]),
    [],
    ['Columns left empty, and why'],
    ...register.gaps.blankColumns.map((row) => [`${row.column}: ${row.why}`]),
  ];

  return [
    { sheetName: 'Outward Supplies', rows: supplies, boldRows: [0, 4, supplies.length - 1] },
    { sheetName: 'Credit Notes and Refunds', rows: refunds, boldRows: [0, 5, refunds.length - 1] },
    { sheetName: 'HSN-SAC Summary', rows: sac, boldRows: [0, 5, sac.length - 1] },
    { sheetName: 'Rate-wise Summary', rows: rates, boldRows: [0, 5, rates.length - 1] },
    { sheetName: 'B2B and B2C', rows: split, boldRows: splitBold },
    { sheetName: 'Check', rows: checks, boldRows: [0, 4] },
    { sheetName: 'Gateway Fee GST', rows: fees, boldRows: [0, 5, fees.length - 1] },
    { sheetName: 'Notes', rows: notes, boldRows: [0, 4, 4 + register.gaps.assumptions.length + 2] },
  ];
}

export default function GstExportTab({ options, showToast }) {
  const lastMonth = (() => {
    const [year, month] = (options.today || instituteToday()).split('-').map(Number);
    return month === 1 ? `${year - 1}-12` : `${year}-${String(month - 1).padStart(2, '0')}`;
  })();
  const [mode, setMode] = useState('month');
  const [form, setForm] = useState({ month: lastMonth, from: '', to: '', locationId: '' });
  const [errors, setErrors] = useState({});
  const [loading, setLoading] = useState(false);
  const [register, setRegister] = useState(null);

  function setField(name, value) {
    setForm((prev) => ({ ...prev, [name]: value }));
    setErrors({});
    setRegister(null);
  }

  async function build(event) {
    event.preventDefault();
    if (loading) return;
    const found = {};
    if (mode === 'month' && !/^\d{4}-\d{2}$/.test(form.month)) found.month = 'Choose the month.';
    if (mode === 'range') {
      if (!form.from) found.from = 'Choose the first day.';
      if (!form.to) found.to = 'Choose the last day.';
      if (form.from && form.to && form.from > form.to) found.to = 'The To date is before the From date.';
    }
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    setLoading(true);
    try {
      const params = mode === 'month' ? { month: form.month } : { from: form.from, to: form.to };
      setRegister(await getGstRegister({ ...params, locationId: form.locationId }));
    } catch (err) {
      const info = apiError(err, 'Could not build the GST register.');
      setErrors({ form: info.fields ? Object.values(info.fields).map((value) => (Array.isArray(value) ? value[0] : value)).join(' ') : info.message });
    } finally {
      setLoading(false);
    }
  }

  function download() {
    if (!register) return;
    const name = mode === 'month' ? form.month : `${register.period.from}-to-${register.period.to}`;
    downloadXlsx(`gst-register-${name}${register.centre ? `-centre-${register.centre.id}` : ''}.xlsx`, { sheets: gstWorkbook(register) });
    showToast('success', 'GST Register Ready', `${register.invoices.length} invoices, ${register.refunds.length} refunds, 8 sheets.`);
  }

  const check = register?.check;

  return (
    <>
      <p className="exp-lede">An Excel workbook for your accountant, built only from what the portal stores about tax. Columns the portal cannot fill are left empty and listed on the Notes sheet.</p>

      <form className="rc-gst-form" onSubmit={build} noValidate data-testid="recon-gst-form">
        <div className="crp-seg crp-seg-small" role="group" aria-label="Period">
          <button type="button" className={mode === 'month' ? 'active' : ''} onClick={() => { setMode('month'); setErrors({}); setRegister(null); }}>A month</button>
          <button type="button" className={mode === 'range' ? 'active' : ''} onClick={() => { setMode('range'); setErrors({}); setRegister(null); }} data-testid="recon-gst-range">A date range</button>
        </div>
        {mode === 'month' ? (
          <label className="co-date-filter">Month
            <DateInput type="month" value={form.month} max={(options.today || '').slice(0, 7) || undefined} onChange={(e) => setField('month', e.target.value)} aria-label="Month" data-testid="recon-gst-month" />
          </label>
        ) : (
          <>
            <label className="co-date-filter">From
              <DateInput type="date" value={form.from} max={form.to || options.today || undefined} onChange={(e) => setField('from', e.target.value)} aria-label="From" data-testid="recon-gst-from" />
            </label>
            <label className="co-date-filter">To
              <DateInput type="date" value={form.to} min={form.from || undefined} max={options.today || undefined} onChange={(e) => setField('to', e.target.value)} aria-label="To" data-testid="recon-gst-to" />
            </label>
          </>
        )}
        <Select className="rc-gst-centre" value={form.locationId} onChange={(e) => setField('locationId', e.target.value)} aria-label="Centre" data-testid="recon-gst-centre">
          <option value="">All centres</option>
          {options.centers.map((centre) => <option key={centre.id} value={centre.id}>{centre.name}</option>)}
        </Select>
        <button type="submit" className="page-action-button" disabled={loading} data-testid="recon-gst-build"><Icon className="ti ti-reload" /> {loading ? 'Building…' : 'Build Register'}</button>
      </form>
      {errors.month || errors.from || errors.to || errors.form ? <p className="rf-note is-error rc-gst-error" role="alert"><Icon className="ti ti-alert" /> <span>{errors.month || errors.from || errors.to || errors.form}</span></p> : null}

      {!register && !loading ? (
        <div className="empty-state">
          <Icon className="ti ti-file-spreadsheet" />
          <h4>GST Register</h4>
          <p>Choose a period and build the register. You see the totals here first, then download the workbook.</p>
        </div>
      ) : null}

      {register ? (
        <div data-testid="recon-gst-result">
          <div className="crp-result-header">
            <div className="crp-result-title">
              <span className="crp-result-icon"><Icon className="ti ti-file-spreadsheet" /></span>
              <div>
                <h3>GST Register</h3>
                <div className="crp-chips">
                  <span className="crp-chip crp-chip-period"><Icon className="ti ti-calendar" /> {mode === 'month' ? monthLabel(form.month) : `${fmtDay(register.period.from)} to ${fmtDay(register.period.to)}`}</span>
                  {register.centre ? <span className="crp-chip"><Icon className="ti ti-filter" /> {register.centre.name}</span> : null}
                  <span className="crp-chip">Seller GSTIN: {register.seller.gstin || 'not set in Settings → Invoice'}</span>
                </div>
              </div>
            </div>
            <div className="crp-result-actions">
              <button type="button" className="legacy-btn legacy-btn-success" onClick={download} data-testid="recon-gst-download"><Icon className="ti ti-file-spreadsheet" /> Download Workbook (.xlsx)</button>
            </div>
          </div>

          <StatCards items={[
            { icon: 'ti-receipt', tone: 'indigo', label: `Invoice Value (${check.invoices} invoices)`, value: formatMoney(check.invoiceValue, { currency: check.currency }), testId: 'recon-gst-value' },
            { icon: 'ti-layers', tone: 'teal', label: 'Taxable Value', value: formatMoney(check.taxableValue, { currency: check.currency }) },
            { icon: 'ti-minus', tone: 'orange', label: 'Tax Stored On Orders', value: formatMoney(check.taxTotal, { currency: check.currency }), testId: 'recon-gst-tax' },
            { icon: 'ti-wallet', tone: 'green', label: 'Payments Received In Period', value: formatMoney(check.paymentsInPeriod, { currency: check.currency }) },
            { icon: 'ti-back-left', tone: 'red', label: `Refunds (${register.refunds.length})`, value: formatMoney(check.refundsInPeriod, { currency: check.currency }) },
            { icon: 'ti-credit-card', tone: 'teal', label: 'Gateway Fee GST (input credit)', value: formatMoney(register.gatewayFees.totals.tax, { currency: register.gatewayFees.totals.currency }), testId: 'recon-gst-input' },
          ]} threeUp />

          {check.withoutStoredTax > 0 || check.unnumbered > 0 || check.difference !== 0 || !register.seller.gstin ? (
            <div className="rc-gst-warnings">
              {!register.seller.gstin ? <p className="rf-note is-warning"><Icon className="ti ti-alert" /> <span>No GSTIN is set in Settings → Invoice. The workbook says so in its header.</span></p> : null}
              {check.withoutStoredTax > 0 ? <p className="rf-note is-warning"><Icon className="ti ti-alert" /> <span>{check.withoutStoredTax} fee {check.withoutStoredTax === 1 ? 'order' : 'orders'} worth {formatMoney(check.withoutStoredTaxValue, { currency: check.currency })} store no tax split. Their tax columns are empty. Your accountant must work out the tax in them.</span></p> : null}
              {check.unnumbered > 0 ? <p className="rf-note is-warning"><Icon className="ti ti-alert" /> <span>{check.unnumbered} {check.unnumbered === 1 ? 'invoice has' : 'invoices have'} no number yet. An invoice gets its number when it is first opened. This export does not number them.</span></p> : null}
              {check.difference !== 0 ? <p className="rf-note is-warning"><Icon className="ti ti-alert" /> <span>{formatMoney(Math.abs(check.difference))} of invoice value is not explained by the stored taxable value, tax and charges. See the Unexplained Difference column.</span></p> : null}
            </div>
          ) : null}

          <div className="rc-gst-columns">
            <div className="students-table-container">
              <table className="students-table crp-table rc-table" data-testid="recon-gst-rates">
                <thead><tr><th>Effective rate (computed)</th><th className="crp-num">Invoices</th><th className="crp-num">Taxable Value</th><th className="crp-num">Tax</th><th className="crp-num">Invoice Value</th></tr></thead>
                <tbody>
                  {register.rates.map((row) => (
                    <tr key={row.rateTenths ?? 'none'}>
                      <td>{row.rateTenths === null ? 'No tax stored (fee orders)' : `${(row.rateTenths / 10).toFixed(1)}%`}</td>
                      <td className="crp-num">{row.count}</td>
                      <td className="crp-num">{formatMoney(row.taxableValue, { currency: row.currency })}</td>
                      <td className="crp-num">{row.rateTenths === null ? <span className="profile-subtext">Not stored</span> : formatMoney(row.taxTotal, { currency: row.currency })}</td>
                      <td className="crp-num">{formatMoney(row.invoiceValue, { currency: row.currency })}</td>
                    </tr>
                  ))}
                  {register.rates.length === 0 ? <tr><td colSpan={5} className="profile-subtext">No invoice in this period.</td></tr> : null}
                  <tr className="crp-totals-row"><td>Total</td><td className="crp-num">{check.invoices}</td><td className="crp-num">{formatMoney(check.taxableValue, { currency: check.currency })}</td><td className="crp-num">{formatMoney(check.taxTotal, { currency: check.currency })}</td><td className="crp-num">{formatMoney(check.invoiceValue, { currency: check.currency })}</td></tr>
                </tbody>
              </table>
            </div>
            <div className="rc-gst-sheets">
              <h4 className="rc-section-title">The workbook has 8 sheets</h4>
              <ol>
                <li><b>Outward Supplies</b>: {register.invoices.length} invoices, one row each</li>
                <li><b>Credit Notes and Refunds</b>: {register.refunds.length} refunds</li>
                <li><b>HSN-SAC Summary</b>: by kind of supply. The code is empty</li>
                <li><b>Rate-wise Summary</b>: the table on the left</li>
                <li><b>B2B and B2C</b>: {register.split.B2B.count} B2B, {register.split.B2C.count} B2C</li>
                <li><b>Check</b>: register totals tied to payments received</li>
                <li><b>Gateway Fee GST</b>: {register.gatewayFees.rows.length} settlements</li>
                <li><b>Notes</b>: {register.gaps.assumptions.length} assumptions and {register.gaps.blankColumns.length} columns left empty</li>
              </ol>
            </div>
          </div>

          <h4 className="rc-section-title">Columns left empty</h4>
          <ul className="rc-gaps" data-testid="recon-gst-gaps">
            {register.gaps.blankColumns.map((row) => <li key={row.column}><b>{row.column}.</b> {row.why}</li>)}
          </ul>
        </div>
      ) : null}
    </>
  );
}
