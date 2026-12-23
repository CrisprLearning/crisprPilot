import React, { useEffect, useState } from 'react';
import DateInput from '../DatePicker';
import Icon from '../Icon';
import FilterDropdown from '../FilterDropdown';
import { apiError } from '../../lib/api';
import { exportMoneyNote, formatMoney, paiseToRupeesNumber } from '../../lib/money';
import { getGatewayFees } from '../../lib/reconciliationApi';
import { downloadXlsx } from '../../lib/xlsxExport';
import { LoadError, SkeletonRows, StatCards, TabHeaderActions, actionLabel, exportStamp, fmtDay, monthLabel } from './shared';

// What the gateways charged, and the GST on it, by month of settlement.

export default function FeesTab({ options, showToast, headerSlot }) {
  const [filters, setFilters] = useState({ gateway: '', from: '', to: '' });
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const datesValid = !filters.from || !filters.to || filters.from <= filters.to;

  useEffect(() => {
    if (!datesValid) return undefined;
    const controller = new AbortController();
    setLoading(true);
    setError('');
    getGatewayFees(filters, { signal: controller.signal })
      .then((data) => { setReport(data); setLoading(false); })
      .catch((err) => { if (!controller.signal.aborted) { setError(apiError(err, 'Could not load the gateway fees.').message); setLoading(false); } });
    return () => controller.abort();
  }, [filters, reloadKey, datesValid]);

  const setFilter = (name, value) => setFilters((current) => ({ ...current, [name]: value }));
  const rows = report?.rows || [];
  const totals = report?.totals || {};
  const firstLoad = loading && !report;
  const hasFilters = filters.gateway !== '' || filters.from !== '' || filters.to !== '';
  const gatewayOptions = [{ value: '', label: 'All Gateways' }, ...options.gateways.map((gateway) => ({ value: gateway.name, label: gateway.label }))];

  function handleExport() {
    if (rows.length === 0) return;
    const money = paiseToRupeesNumber;
    const sheet = [
      ['Gateway Fees And GST On Fees, By Month'],
      [[filters.from || filters.to ? `Settled: ${filters.from ? fmtDay(filters.from) : 'the start'} to ${filters.to ? fmtDay(filters.to) : 'today'}` : 'Settled: all dates', filters.gateway ? `Gateway: ${gatewayOptions.find((g) => g.value === filters.gateway)?.label}` : ''].filter(Boolean).join(' | ')],
      [`${exportMoneyNote()} ${exportStamp()}`],
      [],
      ['Month', 'Gateway', 'Settlements', 'Payments Settled', 'Refunds', 'Gateway Fee', 'GST On Fee', 'Fee With GST', 'Net To Bank'],
      ...rows.map((row) => [monthLabel(row.month), row.gatewayLabel, row.settlements, money(row.payments), money(row.refunds), money(row.fee), money(row.tax), money(row.feeWithTax), money(row.net)]),
      ['Total', '', totals.settlements, money(totals.payments), money(totals.refunds), money(totals.fee), money(totals.tax), money(totals.feeWithTax), money(totals.net)],
    ];
    downloadXlsx(`gateway-fees-${options.today}.xlsx`, { sheetName: 'Gateway Fees', rows: sheet, boldRows: [0, 4, sheet.length - 1] });
    showToast('success', 'Excel File Ready', `${rows.length} ${rows.length === 1 ? 'month' : 'months'} exported.`);
  }

  return (
    <>
      <TabHeaderActions slot={headerSlot} actions={[
        { key: 'xlsx', icon: 'ti-file-spreadsheet', label: actionLabel('Export to Excel (.xlsx)', 'recon-fees-export'), note: `${rows.length} ${rows.length === 1 ? 'month' : 'months'}, filters applied`, disabled: rows.length === 0, onSelect: handleExport },
      ]} />

      <p className="exp-lede">What each gateway kept from the settlements of a month: its fee, and the GST on that fee. The GST is what your accountant can claim as input credit.</p>

      <StatCards items={[
        { icon: 'ti-receipt', tone: 'indigo', label: `Payments Settled (${totals.settlements ?? 0} settlements)`, value: formatMoney(totals.payments ?? 0, { currency: totals.currency }) },
        { icon: 'ti-minus', tone: 'orange', label: 'Gateway Fees', value: formatMoney(totals.fee ?? 0, { currency: totals.currency }), testId: 'recon-fees-fee' },
        { icon: 'ti-layers', tone: 'teal', label: 'GST On Fees', value: formatMoney(totals.tax ?? 0, { currency: totals.currency }), testId: 'recon-fees-tax' },
        { icon: 'ti-wallet', tone: 'green', label: 'Net To Bank', value: formatMoney(totals.net ?? 0, { currency: totals.currency }) },
      ]} loading={firstLoad} />

      <div className="filter-bar payments-filter-bar">
        <FilterDropdown label="All Gateways" value={filters.gateway} options={gatewayOptions} onChange={(value) => setFilter('gateway', value)} />
        <label className="co-date-filter">From
          <DateInput type="date" value={filters.from} max={filters.to || undefined} onChange={(e) => setFilter('from', e.target.value)} aria-label="Settled from" />
        </label>
        <label className="co-date-filter">To
          <DateInput type="date" value={filters.to} min={filters.from || undefined} onChange={(e) => setFilter('to', e.target.value)} aria-label="Settled until" />
        </label>
        {hasFilters ? <button type="button" className="payments-clear-btn" onClick={() => setFilters({ gateway: '', from: '', to: '' })}><Icon className="ti ti-close" /> Clear</button> : null}
      </div>

      {!datesValid ? <div className="empty-state" role="alert"><Icon className="ti ti-calendar" /><h4>Check the dates</h4><p>The From date is after the To date.</p></div> : null}
      {datesValid && !loading && error ? <LoadError title="Could not load gateway fees" message={error} onRetry={() => setReloadKey((n) => n + 1)} /> : null}

      {datesValid && !error && (firstLoad || rows.length > 0) ? (
        <div className="students-table-container">
          <table className={`students-table crp-table rc-table ${firstLoad ? 'thead-loading' : ''}`} data-testid="recon-fees-table">
            <thead>
              <tr><th>Month</th><th>Gateway</th><th className="crp-num">Settlements</th><th className="crp-num">Payments Settled</th><th className="crp-num">Gateway Fee</th><th className="crp-num">GST On Fee</th><th className="crp-num">Fee With GST</th><th className="crp-num">Net To Bank</th></tr>
            </thead>
            {firstLoad ? <SkeletonRows rows={4} columns={8} /> : (
              <tbody>
                {rows.map((row) => (
                  <tr key={`${row.month}-${row.gateway}`} data-testid={`recon-fees-row-${row.month}-${row.gateway}`}>
                    <td className="rc-nowrap"><b>{monthLabel(row.month)}</b></td>
                    <td>{row.gatewayLabel}</td>
                    <td className="crp-num">{row.settlements}</td>
                    <td className="crp-num">{formatMoney(row.payments, { currency: row.currency })}{row.refunds > 0 ? <div className="profile-subtext">Refunds {formatMoney(row.refunds, { currency: row.currency })}</div> : null}</td>
                    <td className="crp-num">{formatMoney(row.fee, { currency: row.currency })}</td>
                    <td className="crp-num">{formatMoney(row.tax, { currency: row.currency })}</td>
                    <td className="crp-num">{formatMoney(row.feeWithTax, { currency: row.currency })}</td>
                    <td className="crp-num"><b>{formatMoney(row.net, { currency: row.currency })}</b></td>
                  </tr>
                ))}
                <tr className="crp-totals-row" data-testid="recon-fees-totals">
                  <td colSpan={2}>Total</td>
                  <td className="crp-num">{totals.settlements ?? 0}</td>
                  <td className="crp-num">{formatMoney(totals.payments ?? 0, { currency: totals.currency })}</td>
                  <td className="crp-num">{formatMoney(totals.fee ?? 0, { currency: totals.currency })}</td>
                  <td className="crp-num">{formatMoney(totals.tax ?? 0, { currency: totals.currency })}</td>
                  <td className="crp-num">{formatMoney(totals.feeWithTax ?? 0, { currency: totals.currency })}</td>
                  <td className="crp-num">{formatMoney(totals.net ?? 0, { currency: totals.currency })}</td>
                </tr>
              </tbody>
            )}
          </table>
        </div>
      ) : null}

      {datesValid && !loading && !error && rows.length === 0 ? (
        <div className="empty-state"><Icon className="ti ti-receipt" /><h4>No gateway fees</h4><p>No settlement {hasFilters ? 'matches the filters' : 'has been brought in yet'}.</p></div>
      ) : null}
    </>
  );
}
