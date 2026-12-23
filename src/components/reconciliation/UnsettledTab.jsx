import React, { useEffect, useState } from 'react';
import Icon from '../Icon';
import FilterDropdown from '../FilterDropdown';
import { apiError } from '../../lib/api';
import { exportMoneyNote, formatMoney, paiseToRupeesNumber } from '../../lib/money';
import { STATE_META, exportUnsettled, listUnsettled, reopenUnsettled, resolveUnsettled } from '../../lib/reconciliationApi';
import { downloadXlsx } from '../../lib/xlsxExport';
import { LoadError, Pager, ReasonDrawer, SkeletonRows, StatCards, StatePill, TabHeaderActions, actionLabel, exportStamp, fmtDay, fmtTime, usePagedList } from './shared';

// Gateway payments the portal recorded that no settlement carries yet.

const NO_FILTERS = { q: '', scope: 'overdue', state: 'open', source: '', gateway: '' };
const SOURCE_OPTIONS = [{ value: '', label: 'All Payment Kinds' }, { value: 'online', label: 'Online orders' }, { value: 'fee', label: 'Fee installments' }, { value: 'hostel', label: 'Hostel fees' }];
const STATE_OPTIONS = [{ value: 'open', label: 'Open' }, { value: 'resolved', label: 'Resolved' }, { value: 'ignored', label: 'Ignored' }, { value: 'all', label: 'Any State' }];

export default function UnsettledTab({ options, canManage, showToast, onOpenSettings, headerSlot }) {
  const [filters, setFilters] = useState(NO_FILTERS);
  const [searchInput, setSearchInput] = useState('');
  const [action, setAction] = useState(null);
  const [exporting, setExporting] = useState(false);
  const list = usePagedList(listUnsettled, filters, 'Could not load the payments.');

  useEffect(() => {
    const timer = window.setTimeout(() => setFilters((current) => (current.q === searchInput.trim() ? current : { ...current, q: searchInput.trim() })), 350);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  // The settings drawer changes what "late" means.
  const settingsKey = `${options.settings.unsettledAfterDays}|${options.settings.since}`;
  const { reload } = list;
  useEffect(() => { reload(); }, [settingsKey, reload]);

  const setFilter = (name, value) => setFilters((current) => ({ ...current, [name]: value }));
  const clearFilters = () => { setFilters(NO_FILTERS); setSearchInput(''); };

  const rows = list.result?.rows || [];
  const total = list.result?.total || 0;
  const meta = list.result?.meta || {};
  const totals = meta.totals || { overdue: {}, recent: {}, byState: {}, listed: {} };
  const afterDays = meta.afterDays ?? options.settings.unsettledAfterDays;
  const firstLoad = list.loading && !list.result;
  const hasFilters = Object.keys(NO_FILTERS).some((key) => filters[key] !== NO_FILTERS[key]) || searchInput !== '';
  const gatewayOptions = [{ value: '', label: 'All Gateways' }, ...options.gateways.filter((gateway) => gateway.name !== 'other').map((gateway) => ({ value: gateway.name, label: gateway.label }))];
  const scopeOptions = [{ value: 'overdue', label: `Older than ${afterDays} ${afterDays === 1 ? 'day' : 'days'}` }, { value: 'recent', label: 'Still within the limit' }, { value: 'all', label: 'All unsettled' }];

  async function handleExport() {
    if (exporting) return;
    setExporting(true);
    try {
      const { rows: all } = await exportUnsettled(filters);
      if (all.length === 0) { showToast('info', 'Nothing To Export', 'No payment matches the filters.'); return; }
      const money = paiseToRupeesNumber;
      const sheet = [
        ['Payments Not Yet Settled'],
        [[scopeOptions.find((s) => s.value === filters.scope)?.label, `State: ${STATE_OPTIONS.find((s) => s.value === filters.state)?.label}`, meta.since ? `Counting payments from ${fmtDay(meta.since)}` : '', filters.q ? `Search: ${filters.q}` : ''].filter(Boolean).join(' | ')],
        [`${exportMoneyNote()} ${exportStamp()}`],
        [],
        ['Paid On', 'Days Since', 'Late', 'Kind', 'Gateway', 'Gateway Payment ID', 'Amount', 'Customer', 'Portal Record', 'Gateway Account', 'State', 'Note', 'Marked By', 'Marked At'],
        ...all.map((row) => [
          row.paidOn, row.ageDays, row.overdue ? 'Yes' : 'No', row.sourceLabel, row.gatewayLabel, row.gatewayPaymentId, money(row.amount), row.customerName || '', row.label, row.account || '',
          STATE_META[row.state]?.label || row.state, row.stateNote || '', row.stateBy?.name || row.stateBy?.id || '', fmtTime(row.stateAt),
        ]),
        [`Total (${all.length})`, '', '', '', '', '', money(all.reduce((sum, row) => sum + row.amount, 0))],
      ];
      downloadXlsx(`not-yet-settled-${options.today}.xlsx`, { sheetName: 'Not Yet Settled', rows: sheet, boldRows: [0, 4, sheet.length - 1] });
      showToast('success', 'Excel File Ready', `${all.length} payments exported.`);
    } catch (error) {
      showToast('error', 'Could Not Export', apiError(error, 'Could not export the payments.').message);
    } finally {
      setExporting(false);
    }
  }

  function done(title, message) {
    setAction(null);
    showToast('success', title, message);
    list.reload();
  }

  const summary = action ? (
    <dl className="rf-summary">
      <div><dt>Gateway payment id</dt><dd className="is-mono">{action.row.gatewayPaymentId}</dd></div>
      <div><dt>Amount</dt><dd className="rf-amount">{formatMoney(action.row.amount, { currency: action.row.currency })}</dd></div>
      <div className="is-wide"><dt>Portal record</dt><dd>{action.row.label}<small>{[action.row.customerName, `Paid ${fmtDay(action.row.paidOn)}`, `${action.row.ageDays} days ago`].filter(Boolean).join(' · ')}</small></dd></div>
    </dl>
  ) : null;

  return (
    <>
      <TabHeaderActions slot={headerSlot} actions={[
        { key: 'xlsx', icon: 'ti-file-spreadsheet', label: actionLabel(exporting ? 'Exporting…' : 'Export to Excel (.xlsx)', 'recon-unsettled-export'), note: `${total} matching ${total === 1 ? 'payment' : 'payments'}, filters applied`, disabled: exporting || total === 0, onSelect: handleExport },
        canManage && { key: 'settings', icon: 'ti-settings', label: actionLabel('Settings', 'recon-settings'), note: 'When a payment counts as late', onSelect: onOpenSettings },
      ]} />

      <p className="exp-lede">
        Gateway payments recorded in the portal that are on no settlement. A payment is late after {afterDays} {afterDays === 1 ? 'day' : 'days'}.
        {meta.since ? ` Payments before ${fmtDay(meta.since)} are left out.` : ''}
      </p>

      <StatCards items={[
        { icon: 'ti-alert', tone: 'red', label: `Late, Open (${totals.overdue.count ?? 0})`, value: formatMoney(totals.overdue.amount ?? 0, { currency: totals.overdue.currency }), testId: 'recon-unsettled-overdue' },
        { icon: 'ti-time', tone: 'orange', label: `Within The Limit (${totals.recent.count ?? 0})`, value: formatMoney(totals.recent.amount ?? 0, { currency: totals.recent.currency }), testId: 'recon-unsettled-recent' },
        { icon: 'ti-check', tone: 'green', label: 'Late, Resolved', value: String(totals.byState.resolved ?? 0) },
        { icon: 'ti-na', tone: 'teal', label: 'Late, Ignored', value: String(totals.byState.ignored ?? 0) },
      ]} loading={firstLoad} />

      <div className="filter-bar payments-filter-bar">
        <div className="search-wrapper">
          <Icon className={`ti ${searchInput ? 'ti-close' : 'ti-search'}`} onClick={() => setSearchInput('')} />
          <input aria-label="Search by gateway payment id or student name" type="text" className="search-input" placeholder="Search by gateway payment id or student name..." value={searchInput} maxLength={80} onChange={(e) => setSearchInput(e.target.value)} />
        </div>
        <FilterDropdown label="Age" value={filters.scope} options={scopeOptions} onChange={(value) => setFilter('scope', value || 'overdue')} />
        <FilterDropdown label="State" value={filters.state} options={STATE_OPTIONS} onChange={(value) => setFilter('state', value || 'open')} />
        <FilterDropdown label="All Payment Kinds" value={filters.source} options={SOURCE_OPTIONS} onChange={(value) => setFilter('source', value)} />
        <FilterDropdown label="All Gateways" value={filters.gateway} options={gatewayOptions} onChange={(value) => setFilter('gateway', value)} />
        {hasFilters ? <button type="button" className="payments-clear-btn" onClick={clearFilters}><Icon className="ti ti-close" /> Reset</button> : null}
      </div>

      {!list.loading && list.error ? <LoadError title="Could Not Load Payments" message={list.error} onRetry={list.reload} /> : null}

      {!list.error && (firstLoad || rows.length > 0) ? (
        <div className="students-table-container">
          <table className={`students-table crp-table rc-table ${firstLoad ? 'thead-loading' : ''} ${list.loading && list.result ? 'co-table-refreshing' : ''}`} data-testid="recon-unsettled-table">
            <thead>
              <tr><th>Paid On</th><th>Payment</th><th>Gateway payment id</th><th className="crp-num">Amount</th><th>State</th><th className="actions-column">Actions</th></tr>
            </thead>
            {firstLoad ? <SkeletonRows columns={6} /> : (
              <tbody>
                {rows.map((row) => (
                  <tr key={`${row.source}-${row.ref}`} data-testid={`recon-unsettled-row-${row.source}-${row.ref}`} className={row.overdue && row.state === 'open' ? 'rc-row-issue' : ''}>
                    <td className="rc-nowrap">{fmtDay(row.paidOn)}<div className={`profile-subtext ${row.overdue ? 'rc-late' : ''}`}>{row.ageDays === 0 ? 'Today' : `${row.ageDays} ${row.ageDays === 1 ? 'day' : 'days'} ago`}</div></td>
                    <td>
                      <div className="profile-name">{row.customerName || 'No name'}</div>
                      <div className="profile-subtext">{row.label}{row.account ? <span className="rf-mine" title="This payment went into the hostel's own gateway account. Upload that account's report to settle it.">{row.account}</span> : null}</div>
                    </td>
                    <td><span className="rc-mono">{row.gatewayPaymentId}</span><div className="profile-subtext">{row.gatewayLabel}</div></td>
                    <td className="crp-num"><span className="order-amount">{formatMoney(row.amount, { currency: row.currency })}</span></td>
                    <td>
                      {row.state === 'open' ? (row.overdue ? <span className="rf-pill is-rejected"><Icon className="ti ti-alert" /> Late</span> : <span className="rf-pill is-pending"><Icon className="ti ti-time" /> Waiting</span>) : <StatePill state={row.state} />}
                      {row.stateNote ? <div className="profile-subtext">{row.stateNote}</div> : null}
                      {row.stateAt && row.state !== 'open' ? <div className="profile-subtext">{[row.stateBy?.name, fmtTime(row.stateAt)].filter(Boolean).join(' · ')}</div> : null}
                    </td>
                    <td className="actions-column">
                      {canManage ? (
                        <div className="rf-row-actions">
                          {row.can.resolve ? <button type="button" className="legacy-btn legacy-btn-success" onClick={() => setAction({ kind: 'resolved', row })} data-testid={`recon-unsettled-resolve-${row.source}-${row.ref}`}><Icon className="ti ti-check" /> Resolve</button> : null}
                          {row.can.resolve ? <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setAction({ kind: 'ignored', row })} data-testid={`recon-unsettled-ignore-${row.source}-${row.ref}`}><Icon className="ti ti-na" /> Ignore</button> : null}
                          {row.can.reopen ? <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setAction({ kind: 'reopen', row })} data-testid={`recon-unsettled-reopen-${row.source}-${row.ref}`}><Icon className="ti ti-reload" /> Reopen</button> : null}
                        </div>
                      ) : <span className="rf-readonly">View only</span>}
                    </td>
                  </tr>
                ))}
                <tr className="crp-totals-row">
                  <td colSpan={3}>Total of {totals.listed.count ?? total} {(totals.listed.count ?? total) === 1 ? 'payment' : 'payments'}{total > rows.length ? ' (all pages)' : ''}</td>
                  <td className="crp-num">{formatMoney(totals.listed.amount ?? 0, { currency: totals.listed.currency })}</td>
                  <td colSpan={2} />
                </tr>
              </tbody>
            )}
          </table>
          {!firstLoad && total > 0 ? <Pager page={list.page} pageSize={list.pageSize} total={total} shown={rows.length} onPage={list.setPage} onPageSize={list.setPageSize} /> : null}
        </div>
      ) : null}

      {!list.loading && !list.error && rows.length === 0 ? (
        <div className="empty-state">
          <Icon className="ti ti-check" />
          <h4>Nothing Waiting</h4>
          {hasFilters
            ? <p>No payment matches the filters. <button type="button" onClick={clearFilters}>Reset the filters</button>.</p>
            : <p>Every gateway payment older than {afterDays} {afterDays === 1 ? 'day' : 'days'} is on a settlement.</p>}
        </div>
      ) : null}

      {action && action.kind === 'reopen' ? (
        <ReasonDrawer icon="ti-reload" title="Reopen" label="Reopen" busyLabel="Reopening…" summary={summary} send={(reason, opts) => reopenUnsettled(action.row, reason, opts)} onClose={() => setAction(null)} onDone={() => done('Reopened', 'The payment is back in the open list.')} />
      ) : null}
      {action && action.kind !== 'reopen' ? (
        <ReasonDrawer
          icon={action.kind === 'resolved' ? 'ti-check' : 'ti-na'}
          title={action.kind === 'resolved' ? 'Mark Resolved' : 'Mark Ignored'}
          label={action.kind === 'resolved' ? 'Mark Resolved' : 'Mark Ignored'}
          summary={summary}
          note="This only takes the payment off the open list. The payment itself is not changed. If a settlement carries it later, it is matched as usual."
          placeholder={action.kind === 'resolved' ? 'What you found out, such as the gateway ticket number' : 'Why it needs no follow-up'}
          send={(reason, opts) => resolveUnsettled(action.row, action.kind, reason, opts)}
          onClose={() => setAction(null)}
          onDone={() => done(action.kind === 'resolved' ? 'Marked Resolved' : 'Marked Ignored', 'The reason is kept in the audit trail.')}
        />
      ) : null}
    </>
  );
}
