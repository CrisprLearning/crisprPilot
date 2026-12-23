import React, { useEffect, useState } from 'react';
import Icon from '../Icon';
import FilterDropdown from '../FilterDropdown';
import { confirmDialog } from '../DialogHost';
import { apiError } from '../../lib/api';
import { exportMoneyNote, formatMoney, paiseToRupeesNumber } from '../../lib/money';
import { exportSettlements, listSettlements, rematchSettlements } from '../../lib/reconciliationApi';
import { downloadXlsx } from '../../lib/xlsxExport';
import { FetchDrawer, SettlementDrawer, UploadDrawer } from './ReconDrawers';
import { LoadError, Pager, SkeletonRows, StatCards, TabHeaderActions, actionLabel, exportStamp, fmtDay, usePagedList } from './shared';

// The settlements the gateways paid out: one row per payout, with what it
// carried, the gateway's fees, and whether the bank shows it.

const NO_FILTERS = { q: '', gateway: '', bank: '', issues: '', from: '', to: '' };
const BANK_OPTIONS = [{ value: '', label: 'Any Bank Status' }, { value: 'credited', label: 'Credited in bank' }, { value: 'pending', label: 'Not checked yet' }];
const ISSUE_OPTIONS = [{ value: '', label: 'With Or Without Issues' }, { value: 'open', label: 'With open issues' }];

export default function SettlementsTab({ options, canManage, showToast, onChanged, headerSlot }) {
  const [filters, setFilters] = useState(NO_FILTERS);
  const [searchInput, setSearchInput] = useState('');
  const [open, setOpen] = useState(null);
  const [drawer, setDrawer] = useState('');
  const [exporting, setExporting] = useState(false);
  const [rematching, setRematching] = useState(false);
  const datesValid = !filters.from || !filters.to || filters.from <= filters.to;
  const list = usePagedList(listSettlements, filters, 'Could not load the settlements.', datesValid);

  useEffect(() => {
    const timer = window.setTimeout(() => setFilters((current) => (current.q === searchInput.trim() ? current : { ...current, q: searchInput.trim() })), 350);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const setFilter = (name, value) => setFilters((current) => ({ ...current, [name]: value }));
  const clearFilters = () => { setFilters(NO_FILTERS); setSearchInput(''); };
  const changed = () => { list.reload(); onChanged(); };

  const rows = list.result?.rows || [];
  const total = list.result?.total || 0;
  const totals = list.result?.meta?.totals || {};
  const firstLoad = list.loading && !list.result;
  const hasFilters = Object.keys(NO_FILTERS).some((key) => filters[key] !== '') || searchInput !== '';
  const gatewayOptions = [{ value: '', label: 'All Gateways' }, ...options.gateways.map((gateway) => ({ value: gateway.name, label: gateway.label }))];

  function imported(result, how) {
    setDrawer('');
    showToast(result.openIssues > 0 ? 'info' : 'success', how === 'fetch' ? 'Settlements Fetched' : 'Report Imported',
      result.settlements === 0
        ? 'The gateway paid out nothing on those days.'
        : `${result.settlements} ${result.settlements === 1 ? 'settlement' : 'settlements'} (${result.created} new), ${result.lines} lines (${result.newLines} new). ${result.openIssues} open ${result.openIssues === 1 ? 'issue' : 'issues'}.`);
    changed();
  }

  async function rematch() {
    const ok = await confirmDialog({
      title: 'Match again?',
      message: `Every line of the ${filters.from || filters.to ? 'settlements in the chosen dates' : 'settlements'} is matched against the portal's payments again. Use this after payments were recorded late. What was marked resolved or ignored stays that way.`,
      confirmLabel: 'Match Again',
    });
    if (!ok) return;
    setRematching(true);
    try {
      const result = await rematchSettlements({ from: filters.from, to: filters.to });
      showToast('success', 'Matched Again', `${result.settlements} ${result.settlements === 1 ? 'settlement' : 'settlements'} checked. ${result.openIssues} open ${result.openIssues === 1 ? 'issue' : 'issues'}.`);
      changed();
    } catch (error) {
      showToast('error', 'Could Not Match', apiError(error, 'Could not match the settlements again.').message);
    } finally {
      setRematching(false);
    }
  }

  async function handleExport() {
    if (exporting) return;
    setExporting(true);
    try {
      const { rows: all, totals: sum } = await exportSettlements(filters);
      if (all.length === 0) { showToast('info', 'Nothing To Export', 'No settlement matches the filters.'); return; }
      const money = paiseToRupeesNumber;
      const narrowed = [
        filters.from || filters.to ? `Settled: ${filters.from ? fmtDay(filters.from) : 'the start'} to ${filters.to ? fmtDay(filters.to) : 'today'}` : 'Settled: all dates',
        filters.gateway ? `Gateway: ${gatewayOptions.find((g) => g.value === filters.gateway)?.label}` : '',
        filters.bank ? `Bank: ${BANK_OPTIONS.find((b) => b.value === filters.bank)?.label}` : '',
        filters.issues ? 'With open issues' : '',
        filters.q ? `Search: ${filters.q}` : '',
      ].filter(Boolean);
      const sheet = [
        ['Gateway Settlements'],
        [narrowed.join(' | ')],
        [`${exportMoneyNote()} ${exportStamp()}`],
        [],
        ['Settled On', 'Gateway', 'Settlement ID', 'UTR', 'Payments', 'Refunds', 'Adjustments', 'Gross', 'Gateway Fee', 'GST On Fee', 'Net To Bank', 'Lines', 'Open Issues', 'Credited In Bank', 'Bank Date', 'Bank Note', 'Source'],
        ...all.map((row) => [
          row.settledOn, row.gatewayLabel, row.settlementId, row.utr || '', money(row.payments), money(row.refunds), money(row.adjustments), money(row.gross),
          money(row.fee), money(row.tax), money(row.net), row.lineCount, row.openIssues, row.bank.credited ? 'Yes' : 'No', row.bank.creditedOn || '', row.bank.note || '',
          row.source === 'upload' ? `Upload${row.fileName ? ` (${row.fileName})` : ''}` : 'Gateway API',
        ]),
        [`Total (${all.length})`, '', '', '', money(sum.payments), money(sum.refunds), money(sum.adjustments), money(sum.gross), money(sum.fee), money(sum.tax), money(sum.net), sum.lines, sum.openIssues],
      ];
      downloadXlsx(`settlements-${options.today}.xlsx`, { sheetName: 'Settlements', rows: sheet, boldRows: [0, 4, sheet.length - 1] });
      showToast('success', 'Excel File Ready', `${all.length} settlements exported.`);
    } catch (error) {
      showToast('error', 'Could Not Export', apiError(error, 'Could not export the settlements.').message);
    } finally {
      setExporting(false);
    }
  }

  return (
    <>
      <TabHeaderActions slot={headerSlot} actions={[
        canManage && { key: 'fetch', icon: 'ti-download', label: actionLabel('Fetch Settlements', 'recon-fetch'), note: 'Bring them in from a gateway', onSelect: () => setDrawer('fetch') },
        canManage && { key: 'upload', icon: 'ti-upload', label: actionLabel('Upload Report', 'recon-upload'), note: 'A settlement report file from a gateway', onSelect: () => setDrawer('upload') },
        canManage && { key: 'rematch', icon: 'ti-reload', label: actionLabel(rematching ? 'Matching…' : 'Match Again', 'recon-rematch'), note: 'Match the lines against the portal again', disabled: rematching || total === 0, onSelect: rematch },
        { key: 'xlsx', icon: 'ti-file-spreadsheet', label: actionLabel(exporting ? 'Exporting…' : 'Export to Excel (.xlsx)', 'recon-settlements-export'), note: `${total} matching ${total === 1 ? 'settlement' : 'settlements'}, filters applied`, disabled: exporting || total === 0, onSelect: handleExport },
      ]} />

      <p className="exp-lede">Each payout a gateway made, matched line by line against the payments recorded in the portal. Open one to see its lines.</p>

      <StatCards items={[
        { icon: 'ti-receipt', tone: 'indigo', label: `Gross Settled (${totals.settlements ?? 0})`, value: formatMoney(totals.gross ?? 0, { currency: totals.currency }), testId: 'recon-stat-gross' },
        { icon: 'ti-minus', tone: 'orange', label: 'Gateway Fees', value: formatMoney(totals.fee ?? 0, { currency: totals.currency }) },
        { icon: 'ti-layers', tone: 'teal', label: 'GST On Fees', value: formatMoney(totals.tax ?? 0, { currency: totals.currency }) },
        { icon: 'ti-wallet', tone: 'green', label: 'Net To Bank', value: formatMoney(totals.net ?? 0, { currency: totals.currency }) },
        { icon: 'ti-alert', tone: 'red', label: 'Open Issues', value: String(totals.openIssues ?? 0), testId: 'recon-stat-issues' },
        { icon: 'ti-credit-card', tone: 'orange', label: `Not Checked In Bank (${totals.bankPendingCount ?? 0})`, value: formatMoney(totals.bankPending ?? 0, { currency: totals.currency }) },
      ]} loading={firstLoad} threeUp />

      <div className="filter-bar payments-filter-bar">
        <div className="search-wrapper">
          <Icon className={`ti ${searchInput ? 'ti-close' : 'ti-search'}`} onClick={() => setSearchInput('')} />
          <input aria-label="Search by settlement id or UTR" type="text" className="search-input" placeholder="Search by settlement id or UTR..." value={searchInput} maxLength={80} onChange={(e) => setSearchInput(e.target.value)} data-testid="recon-settlements-search" />
        </div>
        <FilterDropdown label="All Gateways" value={filters.gateway} options={gatewayOptions} onChange={(value) => setFilter('gateway', value)} />
        <FilterDropdown label="Any Bank Status" value={filters.bank} options={BANK_OPTIONS} onChange={(value) => setFilter('bank', value)} />
        <FilterDropdown label="With Or Without Issues" value={filters.issues} options={ISSUE_OPTIONS} onChange={(value) => setFilter('issues', value)} />
        <label className="co-date-filter">From
          <input type="date" value={filters.from} max={filters.to || undefined} onChange={(e) => setFilter('from', e.target.value)} aria-label="Settled from" />
        </label>
        <label className="co-date-filter">To
          <input type="date" value={filters.to} min={filters.from || undefined} onChange={(e) => setFilter('to', e.target.value)} aria-label="Settled until" />
        </label>
        {hasFilters ? <button type="button" className="payments-clear-btn" onClick={clearFilters}><Icon className="ti ti-close" /> Clear</button> : null}
      </div>

      {!datesValid ? <div className="empty-state" role="alert"><Icon className="ti ti-calendar" /><h4>Check The Dates</h4><p>The From date is after the To date.</p></div> : null}
      {datesValid && !list.loading && list.error ? <LoadError title="Could Not Load Settlements" message={list.error} onRetry={list.reload} /> : null}

      {datesValid && !list.error && (firstLoad || rows.length > 0) ? (
        <div className="students-table-container">
          <table className={`students-table crp-table rc-table ${firstLoad ? 'thead-loading' : ''} ${list.loading && list.result ? 'co-table-refreshing' : ''}`} data-testid="recon-settlements-table">
            <thead>
              <tr>
                <th>Settled On</th><th>Settlement</th><th className="crp-num">Gross</th><th className="crp-num">Fees</th><th className="crp-num">GST On Fees</th><th className="crp-num">Net</th>
                <th className="crp-num">Lines</th><th>Issues</th><th>Bank</th><th className="actions-column">Actions</th>
              </tr>
            </thead>
            {firstLoad ? <SkeletonRows columns={10} /> : (
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id} data-testid={`recon-settlement-row-${row.id}`} className={row.openIssues > 0 ? 'rc-row-issue' : ''}>
                    <td className="rc-nowrap">{fmtDay(row.settledOn)}</td>
                    <td>
                      <div className="profile-name rc-mono">{row.settlementId}</div>
                      <div className="profile-subtext">{row.gatewayLabel}{row.utr ? <> · UTR <span className="rc-mono">{row.utr}</span></> : ''}{row.source === 'upload' ? <span className="rf-mine">Uploaded</span> : null}</div>
                    </td>
                    <td className="crp-num"><span className="order-amount">{formatMoney(row.gross, { currency: row.currency })}</span>{row.refunds > 0 ? <div className="profile-subtext">Refunds {formatMoney(row.refunds, { currency: row.currency })}</div> : null}</td>
                    <td className="crp-num">{formatMoney(row.fee, { currency: row.currency })}</td>
                    <td className="crp-num">{formatMoney(row.tax, { currency: row.currency })}</td>
                    <td className="crp-num"><b>{formatMoney(row.net, { currency: row.currency })}</b></td>
                    <td className="crp-num">{row.lineCount}</td>
                    <td>{row.openIssues > 0 ? <span className="rf-pill is-rejected"><Icon className="ti ti-alert" /> {row.openIssues} open</span> : <span className="rf-pill is-refunded"><Icon className="ti ti-check" /> None open</span>}</td>
                    <td>{row.bank.credited ? <><span className="rf-pill is-refunded"><Icon className="ti ti-check" /> Credited</span><div className="profile-subtext">{fmtDay(row.bank.creditedOn)}</div></> : <span className="rf-pill is-pending"><Icon className="ti ti-time" /> Not checked</span>}</td>
                    <td className="actions-column">
                      <div className="rf-row-actions">
                        <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setOpen(row.id)} data-testid={`recon-settlement-open-${row.id}`}><Icon className="ti ti-eye" /> Lines</button>
                      </div>
                    </td>
                  </tr>
                ))}
                <tr className="crp-totals-row" data-testid="recon-settlements-totals">
                  <td colSpan={2}>Total of {totals.settlements ?? total} {(totals.settlements ?? total) === 1 ? 'settlement' : 'settlements'}{total > rows.length ? ' (all pages)' : ''}</td>
                  <td className="crp-num">{formatMoney(totals.gross ?? 0, { currency: totals.currency })}</td>
                  <td className="crp-num">{formatMoney(totals.fee ?? 0, { currency: totals.currency })}</td>
                  <td className="crp-num">{formatMoney(totals.tax ?? 0, { currency: totals.currency })}</td>
                  <td className="crp-num">{formatMoney(totals.net ?? 0, { currency: totals.currency })}</td>
                  <td className="crp-num">{totals.lines ?? 0}</td>
                  <td>{totals.openIssues > 0 ? `${totals.openIssues} open` : ''}</td>
                  <td colSpan={2}>{totals.bankPending > 0 ? `${formatMoney(totals.bankPending, { currency: totals.currency })} not checked` : ''}</td>
                </tr>
              </tbody>
            )}
          </table>
          {!firstLoad && total > 0 ? <Pager page={list.page} pageSize={list.pageSize} total={total} shown={rows.length} onPage={list.setPage} onPageSize={list.setPageSize} /> : null}
        </div>
      ) : null}

      {datesValid && !list.loading && !list.error && rows.length === 0 ? (
        <div className="empty-state">
          <Icon className="ti ti-receipt" />
          <h4>No Settlements</h4>
          {hasFilters
            ? <p>No settlement matches the filters. <button type="button" onClick={clearFilters}>Clear the filters</button> to see them all.</p>
            : <p>No settlement has been brought in yet.{canManage ? ' Use Fetch Settlements, or upload the gateway\'s report.' : ''}</p>}
        </div>
      ) : null}

      {open ? <SettlementDrawer key={open} settlementId={open} canManage={canManage} onClose={() => setOpen(null)} onChanged={changed} showToast={showToast} /> : null}
      {drawer === 'fetch' ? <FetchDrawer options={options} onClose={() => setDrawer('')} onDone={(result) => imported(result, 'fetch')} /> : null}
      {drawer === 'upload' ? <UploadDrawer options={options} onClose={() => setDrawer('')} onDone={(result) => imported(result, 'upload')} /> : null}
    </>
  );
}
