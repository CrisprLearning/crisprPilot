import React, { useEffect, useState } from 'react';
import Icon from '../Icon';
import FilterDropdown from '../FilterDropdown';
import { apiError } from '../../lib/api';
import { exportMoneyNote, formatMoney, paiseToRupeesNumber } from '../../lib/money';
import { ISSUE_TYPE_OPTIONS, MATCH_STATUSES, STATE_META, exportLines, listLines } from '../../lib/reconciliationApi';
import { downloadXlsx } from '../../lib/xlsxExport';
import { LineActionHost, LineActions, SettlementDrawer } from './ReconDrawers';
import { LoadError, MatchPill, Pager, SkeletonRows, StatCards, StatePill, TabHeaderActions, actionLabel, exportStamp, fmtDay, fmtTime, usePagedList } from './shared';

// The settlement lines that do not agree with the portal, across every
// settlement, with what was decided about each.

const NO_FILTERS = { q: '', type: '', state: 'open', gateway: '', from: '', to: '' };
const STATE_OPTIONS = [{ value: '', label: 'Any State' }, { value: 'open', label: 'Open' }, { value: 'resolved', label: 'Resolved' }, { value: 'ignored', label: 'Ignored' }];

export default function IssuesTab({ options, canManage, showToast, onChanged, headerSlot }) {
  const [filters, setFilters] = useState(NO_FILTERS);
  const [searchInput, setSearchInput] = useState('');
  const [action, setAction] = useState(null);
  const [open, setOpen] = useState(null);
  const [exporting, setExporting] = useState(false);
  const datesValid = !filters.from || !filters.to || filters.from <= filters.to;
  const query = { ...filters, type: filters.type || 'issues' };
  const list = usePagedList(listLines, query, 'Could not load the issues.', datesValid);

  useEffect(() => {
    const timer = window.setTimeout(() => setFilters((current) => (current.q === searchInput.trim() ? current : { ...current, q: searchInput.trim() })), 350);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const setFilter = (name, value) => setFilters((current) => ({ ...current, [name]: value }));
  const clearFilters = () => { setFilters({ ...NO_FILTERS, state: '' }); setSearchInput(''); };
  const changed = () => { list.reload(); onChanged(); };

  const rows = list.result?.rows || [];
  const total = list.result?.total || 0;
  const counts = list.result?.meta?.counts || { byType: {}, byState: {}, openAmount: 0 };
  const firstLoad = list.loading && !list.result;
  const hasFilters = filters.q !== '' || filters.type !== '' || filters.state !== '' || filters.gateway !== '' || filters.from !== '' || filters.to !== '' || searchInput !== '';
  const gatewayOptions = [{ value: '', label: 'All Gateways' }, ...options.gateways.map((gateway) => ({ value: gateway.name, label: gateway.label }))];

  async function handleExport() {
    if (exporting) return;
    setExporting(true);
    try {
      const all = await exportLines(query);
      if (all.length === 0) { showToast('info', 'Nothing To Export', 'No issue matches the filters.'); return; }
      const money = paiseToRupeesNumber;
      const narrowed = [
        filters.type ? `Type: ${MATCH_STATUSES[filters.type]?.label}` : 'Type: every issue',
        filters.state ? `State: ${STATE_META[filters.state]?.label}` : 'State: any',
        filters.gateway ? `Gateway: ${gatewayOptions.find((g) => g.value === filters.gateway)?.label}` : '',
        filters.from || filters.to ? `Settled: ${filters.from ? fmtDay(filters.from) : 'the start'} to ${filters.to ? fmtDay(filters.to) : 'today'}` : '',
        filters.q ? `Search: ${filters.q}` : '',
      ].filter(Boolean);
      const sheet = [
        ['Reconciliation Issues'],
        [narrowed.join(' | ')],
        [`${exportMoneyNote()} ${exportStamp()}`],
        [],
        ['Settled On', 'Gateway', 'Settlement ID', 'UTR', 'Line Type', 'Gateway ID', 'Of Payment', 'Settlement Amount', 'Portal Amount', 'Difference', 'Issue', 'Detail', 'Portal Record', 'Customer', 'Linked By Hand', 'State', 'Note', 'Marked By', 'Marked At'],
        ...all.map((row) => [
          row.settlement.settledOn, row.gatewayLabel, row.settlement.settlementId, row.settlement.utr || '', row.type, row.entityId, row.paymentId || '',
          money(row.amount), row.portalAmount === null ? '' : money(row.portalAmount), row.difference === null ? '' : money(row.difference),
          MATCH_STATUSES[row.matchStatus]?.label || row.matchStatus, row.matchReason || '', row.portal?.label || '', row.portal?.customerName || '',
          row.matchedBy === 'manual' ? 'Yes' : '', STATE_META[row.state]?.label || row.state, row.stateNote || '', row.stateBy?.name || row.stateBy?.id || '', fmtTime(row.stateAt),
        ]),
      ];
      downloadXlsx(`reconciliation-issues-${options.today}.xlsx`, { sheetName: 'Issues', rows: sheet, boldRows: [0, 4] });
      showToast('success', 'Excel File Ready', `${all.length} lines exported.`);
    } catch (error) {
      showToast('error', 'Could Not Export', apiError(error, 'Could not export the issues.').message);
    } finally {
      setExporting(false);
    }
  }

  return (
    <>
      <TabHeaderActions slot={headerSlot} actions={[
        { key: 'xlsx', icon: 'ti-file-spreadsheet', label: actionLabel(exporting ? 'Exporting…' : 'Export to Excel (.xlsx)', 'recon-issues-export'), note: `${total} matching ${total === 1 ? 'line' : 'lines'}, filters applied`, disabled: exporting || total === 0, onSelect: handleExport },
      ]} />

      <p className="exp-lede">Settlement lines that do not agree with the portal. Link a line to the right payment, or mark it resolved or ignored with a reason. Nothing here changes a payment.</p>

      <StatCards items={[
        { icon: 'ti-alert', tone: 'red', label: 'Open Issues', value: String(counts.byState.open ?? 0), testId: 'recon-issues-open' },
        { icon: 'ti-exchange-vertical', tone: 'orange', label: 'Amount Mismatch', value: String(counts.byType.amount_mismatch ?? 0) },
        { icon: 'ti-help', tone: 'indigo', label: 'Not In Portal', value: String(counts.byType.not_in_portal ?? 0) },
        { icon: 'ti-back-left', tone: 'teal', label: 'Refund Mismatch', value: String(counts.byType.refund_mismatch ?? 0) },
        { icon: 'ti-layers', tone: 'orange', label: 'Duplicate', value: String(counts.byType.duplicate ?? 0) },
        { icon: 'ti-check', tone: 'green', label: 'Resolved Or Ignored', value: String((counts.byState.resolved ?? 0) + (counts.byState.ignored ?? 0)), testId: 'recon-issues-closed' },
      ]} loading={firstLoad} />

      <div className="filter-bar payments-filter-bar">
        <div className="search-wrapper">
          <Icon className={`ti ${searchInput ? 'ti-close' : 'ti-search'}`} onClick={() => setSearchInput('')} />
          <input aria-label="Search by payment id, refund id, settlement id or UTR" type="text" className="search-input" placeholder="Search by payment id, refund id, settlement id or UTR..." value={searchInput} maxLength={80} onChange={(e) => setSearchInput(e.target.value)} />
        </div>
        <FilterDropdown label="All Issue Types" value={filters.type} options={ISSUE_TYPE_OPTIONS} onChange={(value) => setFilter('type', value)} />
        <FilterDropdown label="Any State" value={filters.state} options={STATE_OPTIONS} onChange={(value) => setFilter('state', value)} />
        <FilterDropdown label="All Gateways" value={filters.gateway} options={gatewayOptions} onChange={(value) => setFilter('gateway', value)} />
        <label className="co-date-filter">From
          <input type="date" value={filters.from} max={filters.to || undefined} onChange={(e) => setFilter('from', e.target.value)} aria-label="Settled from" />
        </label>
        <label className="co-date-filter">To
          <input type="date" value={filters.to} min={filters.from || undefined} onChange={(e) => setFilter('to', e.target.value)} aria-label="Settled until" />
        </label>
        {hasFilters ? <button type="button" className="payments-clear-btn" onClick={clearFilters}><Icon className="ti ti-close" /> Clear</button> : null}
      </div>

      {!datesValid ? <div className="empty-state" role="alert"><Icon className="ti ti-calendar" /><h4>Check The Dates</h4><p>The From date is after the To date.</p></div> : null}
      {datesValid && !list.loading && list.error ? <LoadError title="Could Not Load Issues" message={list.error} onRetry={list.reload} /> : null}

      {datesValid && !list.error && (firstLoad || rows.length > 0) ? (
        <div className="students-table-container">
          <table className={`students-table crp-table rc-table ${firstLoad ? 'thead-loading' : ''} ${list.loading && list.result ? 'co-table-refreshing' : ''}`} data-testid="recon-issues-table">
            <thead>
              <tr><th>Settlement</th><th>Gateway id</th><th className="crp-num">Settlement</th><th className="crp-num">Portal</th><th className="crp-num">Difference</th><th>Issue</th><th>State</th><th className="actions-column">Actions</th></tr>
            </thead>
            {firstLoad ? <SkeletonRows columns={8} /> : (
              <tbody>
                {rows.map((line) => (
                  <tr key={line.id} data-testid={`recon-issue-row-${line.id}`}>
                    <td>
                      <button type="button" className="rc-link rc-mono" onClick={() => setOpen(line.settlement.id)}>{line.settlement.settlementId}</button>
                      <div className="profile-subtext">{fmtDay(line.settlement.settledOn)} · {line.gatewayLabel}</div>
                    </td>
                    <td>
                      <span className="rc-mono">{line.entityId}</span>
                      <div className="profile-subtext"><span className="rc-cap">{line.type}</span>{line.type === 'refund' && line.paymentId ? <> of <span className="rc-mono">{line.paymentId}</span></> : ''}</div>
                    </td>
                    <td className="crp-num">{formatMoney(line.amount, { currency: line.currency })}</td>
                    <td className="crp-num">{line.portalAmount === null ? <span className="profile-subtext">Not found</span> : formatMoney(line.portalAmount, { currency: line.currency })}</td>
                    <td className="crp-num">{line.difference ? <b className="rc-diff">{line.difference > 0 ? '+' : '−'} {formatMoney(Math.abs(line.difference))}</b> : ''}</td>
                    <td>
                      <MatchPill status={line.matchStatus} />
                      {line.matchedBy === 'manual' ? <span className="rf-mine">By hand</span> : null}
                      {line.matchReason ? <div className="profile-subtext">{line.matchReason}</div> : null}
                      {line.portal ? <div className="profile-subtext">{line.portal.label}{line.portal.customerName ? ` · ${line.portal.customerName}` : ''}</div> : null}
                    </td>
                    <td>
                      <StatePill state={line.state} />
                      {line.stateNote ? <div className="profile-subtext">{line.stateNote}</div> : null}
                      {line.stateAt ? <div className="profile-subtext">{[line.stateBy?.name, fmtTime(line.stateAt)].filter(Boolean).join(' · ')}</div> : null}
                    </td>
                    <td className="actions-column"><LineActions menu line={line} canManage={canManage} onAction={(kind, row) => setAction({ kind, line: row })} /></td>
                  </tr>
                ))}
              </tbody>
            )}
          </table>
          {!firstLoad && total > 0 ? <Pager page={list.page} pageSize={list.pageSize} total={total} shown={rows.length} onPage={list.setPage} onPageSize={list.setPageSize} /> : null}
        </div>
      ) : null}

      {datesValid && !list.loading && !list.error && rows.length === 0 ? (
        <div className="empty-state">
          <Icon className="ti ti-check" />
          <h4>{filters.state === 'open' && !filters.type && !filters.q ? 'No Open Issues' : 'No Issues'}</h4>
          {hasFilters
            ? <p>No line matches the filters. <button type="button" onClick={clearFilters}>Clear the filters</button> to see every issue.</p>
            : <p>Every settlement line agrees with the portal.</p>}
        </div>
      ) : null}

      <LineActionHost action={action} onClose={() => setAction(null)} onDone={(updated, title, message) => { setAction(null); showToast('success', title, message); changed(); }} />
      {open ? <SettlementDrawer key={open} settlementId={open} canManage={canManage} onClose={() => setOpen(null)} onChanged={changed} showToast={showToast} /> : null}
    </>
  );
}
