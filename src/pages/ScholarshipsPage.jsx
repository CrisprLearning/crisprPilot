import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ToastRegion from '../components/ToastRegion';
import Select from '../components/Select';
import Icon from '../components/Icon';
import MultiSelectDropdown from '../components/MultiSelectDropdown';
import HeaderActions from '../components/HeaderActions';
import { confirmDialog } from '../components/DialogHost';
import { OrderDrawer } from '../components/CommerceOrderPanels';
import {
  SchemesDrawer, ScholarshipDrawer, ScholarshipRequestDrawer, ScholarshipStatusPill, askedLabel, fmtMoment,
} from '../components/ScholarshipPanels';
import { apiError } from '../lib/api';
import { currencySymbol, exportMoneyNote, formatMoney, paiseToRupeesNumber } from '../lib/money';
import { formatInstitute, instituteToday, timeZoneLabel } from '../lib/instituteTime';
import {
  SCHOLARSHIP_STATUSES, exportScholarships, formatPercent, listSchemes, listScholarships, revokeScholarship, scholarshipStatusMeta, scholarshipSummary,
} from '../lib/scholarshipsApi';
import { downloadXlsx } from '../lib/xlsxExport';
import './OrdersPage.css';

// Commerce → Scholarships (crispr-api /api/admin/scholarships): every fee
// concession that was asked for and what became of it. Staff with
// scholarships.request ask for one on a student's fee order. A designated
// approver, never the one who asked, approves it (in full or for less) or
// rejects it. An approved concession is taken off the order's unpaid
// installments, and can be put back with a reason.

const TABS = [{ value: '', label: 'All' }, ...SCHOLARSHIP_STATUSES.map((status) => ({ value: status, label: scholarshipStatusMeta(status).label }))];

function getPageNumbers(current, total) {
  const max = 5;
  let start = Math.max(1, current - Math.floor(max / 2));
  const end = Math.min(total, start + max - 1);
  if (end - start + 1 < max) start = Math.max(1, end - max + 1);
  const pages = [];
  for (let p = start; p <= end; p += 1) pages.push(p);
  return pages;
}

function exportStamp() {
  return `Exported on ${formatInstitute(Date.now())} ${timeZoneLabel()}.`;
}

function StatCard({ icon, tone, value, label }) {
  return (
    <div className="stat-card">
      <div className={`stat-icon ${tone}`}><Icon className={`ti ${icon}`} /></div>
      <div className="stat-info"><h3>{value}</h3><p>{label}</p></div>
    </div>
  );
}

function TotalList({ title, rows, testId }) {
  return (
    <div className="crp-breakdown" data-testid={testId}>
      <h5>{title}</h5>
      {rows.length === 0 ? <p className="crp-breakdown-note">Nothing given yet.</p> : (
        <div className="sch-breakdown-scroll">
          <table>
            <tbody>
              {rows.map((row) => (
                <tr key={row.key}><td title={row.label}>{row.label} <small>· {row.count}</small></td><td className="crp-num">{formatMoney(row.amount, { currency: row.currency })}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default function ScholarshipsPage() {
  const [status, setStatus] = useState('pending');
  const [searchInput, setSearchInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [mine, setMine] = useState(false);
  const [schemeIds, setSchemeIds] = useState([]);
  const [batchIds, setBatchIds] = useState([]);
  const [catalogIds, setCatalogIds] = useState([]);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  const [result, setResult] = useState(null);
  const [summary, setSummary] = useState(null);
  const [schemes, setSchemes] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  const [requesting, setRequesting] = useState(false);
  const [showSchemes, setShowSchemes] = useState(false);
  const [open, setOpen] = useState(null); // { request, action }
  const [orderDrawer, setOrderDrawer] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [exporting, setExporting] = useState(false);
  const [toasts, setToasts] = useState([]);
  const toastIdRef = useRef(0);

  const showToast = useCallback((type, title, message) => {
    const id = toastIdRef.current + 1;
    toastIdRef.current = id;
    setToasts((current) => [...current, { id, type, title, message }]);
    window.setTimeout(() => setToasts((current) => current.filter((t) => t.id !== id)), 6000);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearchQuery(searchInput.trim());
      setCurrentPage(1);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const datesValid = !from || !to || from <= to;
  const filters = useMemo(() => ({ q: searchQuery, mine, schemeIds, batchIds, catalogIds, from, to }), [searchQuery, mine, schemeIds, batchIds, catalogIds, from, to]);

  useEffect(() => {
    if (!datesValid) return undefined;
    const controller = new AbortController();
    setIsLoading(true);
    setLoadError('');
    listScholarships({ ...filters, status, page: currentPage, perPage: pageSize }, { signal: controller.signal })
      .then((data) => {
        setResult(data);
        if (data.rows.length === 0 && data.total > 0 && currentPage > data.lastPage) setCurrentPage(data.lastPage);
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setResult(null);
        setLoadError(apiError(error, 'Could not load the scholarship requests.').message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });
    return () => controller.abort();
  }, [filters, status, currentPage, pageSize, reloadKey, datesValid]);

  // The totals follow the filters, not the status tab: they are always of what was given.
  useEffect(() => {
    if (!datesValid) return undefined;
    const controller = new AbortController();
    scholarshipSummary(filters, { signal: controller.signal }).then(setSummary).catch(() => { if (!controller.signal.aborted) setSummary(null); });
    return () => controller.abort();
  }, [filters, reloadKey, datesValid]);

  useEffect(() => {
    const controller = new AbortController();
    listSchemes({ signal: controller.signal }).then(setSchemes).catch(() => {});
    return () => controller.abort();
  }, [reloadKey]);

  const reload = () => setReloadKey((key) => key + 1);

  async function revoke(request) {
    const ok = await confirmDialog({
      title: 'Revoke this scholarship request?',
      message: `Your request for ${formatMoney(request.amount, { currency: request.currency })} for ${request.student?.name || 'the student'} (order ${request.order.orderNumber}) is taken back. Nothing changes on the order. You can ask again later.`,
      confirmLabel: 'Revoke Request',
      danger: true,
    });
    if (!ok) return;
    setBusyId(request.id);
    try {
      await revokeScholarship(request.id);
      showToast('success', 'Request Revoked', `Scholarship #${request.id} · ${formatMoney(request.amount, { currency: request.currency })}`);
    } catch (error) {
      showToast('error', 'Could Not Revoke', apiError(error, 'Could not revoke the request.').message);
    } finally {
      setBusyId(null);
      reload();
    }
  }

  function decided(updated, action) {
    setOpen(null);
    if (action === 'reject') showToast('success', 'Request Rejected', `Scholarship #${updated.id} · nothing changed on the order`);
    else if (action === 'revert') showToast('success', 'Concession Reverted', `${formatMoney(updated.approvedAmount || updated.amount, { currency: updated.currency })} is back on order ${updated.order.orderNumber}`);
    else if (updated.status === 'approved') showToast('info', 'Approved · Needs A Second Approver', `${formatMoney(updated.approvedAmount, { currency: updated.currency })} is applied once another designated approver approves it.`);
    else showToast('success', 'Scholarship Applied', `${formatMoney(updated.approvedAmount, { currency: updated.currency })} taken off order ${updated.order.orderNumber}`);
    reload();
  }

  async function exportExcel() {
    if (exporting) return;
    setExporting(true);
    try {
      const rows = await exportScholarships({ ...filters, status });
      const money = (minor, currency) => paiseToRupeesNumber(minor, { currency });
      const narrowed = [
        status ? `Status: ${scholarshipStatusMeta(status).label}` : 'Every status',
        from || to ? `Requested ${from || 'the start'} to ${to || 'today'}` : null,
        searchQuery ? `Search: ${searchQuery}` : null,
        mine ? 'Raised by me' : null,
        schemeIds.length ? `${schemeIds.length} scheme(s)` : null,
        batchIds.length ? `${batchIds.length} batch(es)` : null,
        catalogIds.length ? `${catalogIds.length} course(s)` : null,
      ].filter(Boolean);
      const head = ['Request', 'Student', 'Batch', 'Course', 'Order', 'Scheme', 'Asked as', `Asked (${currencySymbol()})`, `Approved (${currencySymbol()})`, 'Status', 'Reason', 'Requested by', 'Requested at', 'Decided by', 'Decided at', 'Decision note', 'Second approver', 'Applied at', 'Reverted by', 'Revert note'];
      const sheet = [
        ['Scholarships'],
        [narrowed.join(' | ')],
        [`${exportMoneyNote()} ${exportStamp()}`],
        [],
        head,
        ...rows.map((row) => [
          row.id, row.student?.name || '', row.batch?.name || '', row.course?.title || '', row.order.orderNumber,
          row.source === 'referral' ? 'Referral reward' : (row.scheme?.name || ''), row.valueType === 'percent' && row.percent ? formatPercent(row.percent) : 'Amount',
          money(row.amount, row.currency), row.approvedAmount ? money(row.approvedAmount, row.currency) : '', scholarshipStatusMeta(row.status).label, row.reason,
          row.requestedBy?.name || '', fmtMoment(row.requestedAt), row.decidedBy?.name || '', row.decidedAt ? fmtMoment(row.decidedAt) : '', row.decisionNote || '',
          row.secondDecidedBy?.name || '', row.appliedAt ? fmtMoment(row.appliedAt) : '', row.revertedBy?.name || '', row.revertNote || '',
        ]),
        [`Total (${rows.length})`, '', '', '', '', '', '', money(rows.reduce((sum, row) => sum + row.amount, 0)), money(rows.reduce((sum, row) => sum + (row.approvedAmount || 0), 0))],
      ];
      const group = (title, list) => [[title], ['', 'Concessions', `Amount (${currencySymbol()})`], ...list.map((row) => [row.label, row.count, money(row.amount, row.currency)]), []];
      const totals = summary ? [
        ['Scholarships given'],
        [`${exportMoneyNote()} Only applied concessions are counted. ${exportStamp()}`],
        [],
        ['All', summary.count, money(summary.amount, summary.currency)],
        [],
        ...group('By scheme', summary.byScheme), ...group('By batch', summary.byBatch), ...group('By month', summary.byMonth),
      ] : null;
      downloadXlsx(`scholarships-${instituteToday()}.xlsx`, {
        sheets: [
          { sheetName: 'Requests', rows: sheet, boldRows: [0, 4, sheet.length - 1] },
          ...(totals ? [{ sheetName: 'Totals', rows: totals, boldRows: [0, 3] }] : []),
        ],
      });
      showToast('success', 'Excel File Ready', `${rows.length} scholarship request${rows.length === 1 ? '' : 's'} exported.`);
    } catch (error) {
      showToast('error', 'Could Not Export', apiError(error, 'Could not export the scholarships.').message);
    } finally {
      setExporting(false);
    }
  }

  function clearFilters() {
    setSearchInput(''); setSearchQuery(''); setMine(false); setSchemeIds([]); setBatchIds([]); setCatalogIds([]); setFrom(''); setTo(''); setCurrentPage(1);
  }

  const rows = result?.rows || [];
  const total = result?.total || 0;
  const counts = result?.counts || {};
  const viewer = result?.viewer || { canRequest: false, canApprove: false, canManageSchemes: false, secondApprovalThreshold: 0 };
  const options = result?.filters || { batches: [], courses: [] };
  const totalPages = Math.max(1, result?.lastPage || 1);
  const start = total === 0 ? 0 : (currentPage - 1) * pageSize;
  const firstLoad = isLoading && !result;
  const allCount = SCHOLARSHIP_STATUSES.reduce((sum, key) => sum + (Number(counts[key]) || 0), 0);
  const hasFilters = Boolean(searchQuery || mine || schemeIds.length || batchIds.length || catalogIds.length || from || to);
  const schemeName = (id) => schemes.find((scheme) => scheme.id === id)?.name || `Scheme #${id}`;
  const batchName = (id) => options.batches.find((batch) => batch.id === id)?.name || `Batch #${id}`;
  const courseName = (id) => options.courses.find((course) => course.id === id)?.title || `Course #${id}`;
  const page = (setter) => (value) => { setter(value); setCurrentPage(1); };

  return (
    <section className="orders-page refunds-page sch-page data-table-page">
      <ToastRegion toasts={toasts} onDismiss={(id) => setToasts((current) => current.filter((t) => t.id !== id))} />

      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="ti ti-medall" /></span>
          <div>
            <h2>Scholarships</h2>
            <p>Fee concessions asked for on a student&apos;s fee order, who approved them, and what was given.</p>
          </div>
        </div>
        <HeaderActions
          actions={[
            viewer.canRequest && { key: 'request', icon: 'ti-plus', label: <span data-testid="scholarship-request-open">Request Scholarship</span>, note: 'Ask for a concession on a fee order', onSelect: () => setRequesting(true) },
            { key: 'schemes', icon: 'ti-layout-list-thumb', label: <span data-testid="scholarship-schemes-open">Schemes</span>, note: 'The schemes and the second approver', onSelect: () => setShowSchemes(true) },
            { key: 'export', icon: 'ti-download', label: <span data-testid="scholarship-export">{exporting ? 'Exporting…' : 'Export Excel'}</span>, note: 'The requests under these filters, and the totals', disabled: exporting || !result, onSelect: exportExcel },
          ]}
        />
      </div>

      {result ? (
        <p className={`rf-note rf-banner${viewer.canApprove ? ' is-good' : ''}`} data-testid="scholarships-role-banner">
          <Icon className={`ti ${viewer.canApprove ? 'ti-check' : 'ti-eye'}`} />
          <span>{viewer.canApprove
            ? `You are designated to approve scholarships: you can approve or reject every open request except the ones you raised yourself.${viewer.secondApprovalThreshold > 0 ? ` A concession of ${formatMoney(viewer.secondApprovalThreshold, { currency: viewer.currency })} or more needs two approvers.` : ''}`
            : `${viewer.canRequest ? 'You can ask for a scholarship and revoke the requests you raised.' : 'You can read every request here.'} Approving and rejecting is for the users designated under Roles & Permissions → Designated Users.`}</span>
        </p>
      ) : null}

      <div data-testid="scholarship-totals">
        <div className="orders-stats-row" aria-live="polite">
          <StatCard icon="ti-medall" tone="teal" value={summary ? formatMoney(summary.amount, { currency: summary.currency }) : '…'} label={`Scholarships Given${hasFilters ? ' (under these filters)' : ''}`} />
          <StatCard icon="ti-check" tone="green" value={summary ? summary.count : '…'} label={`Concession${summary?.count === 1 ? '' : 's'} Applied`} />
          <StatCard icon="ti-time" tone="orange" value={result ? (Number(counts.pending) || 0) : '…'} label="Awaiting Approval" />
          <StatCard icon="ti-user" tone="indigo" value={result ? (Number(counts.approved) || 0) : '…'} label="Awaiting Second Approver" />
        </div>
        <div className="crp-breakdowns">
          <TotalList title="By Scheme" rows={summary?.byScheme || []} testId="scholarship-totals-scheme" />
          <TotalList title="By Batch" rows={summary?.byBatch || []} testId="scholarship-totals-batch" />
          <TotalList title="By Month" rows={summary?.byMonth || []} testId="scholarship-totals-month" />
        </div>
      </div>

      <div className="rf-tabs" role="tablist" aria-label="Scholarship status">
        {TABS.map((tab) => (
          <button key={tab.value || 'all'} type="button" role="tab" aria-selected={status === tab.value} className={`rf-tab ${status === tab.value ? 'is-on' : ''}`} onClick={() => { setStatus(tab.value); setCurrentPage(1); }} data-testid={`scholarship-tab-${tab.value || 'all'}`}>
            {tab.label} <span>{result ? (tab.value ? (Number(counts[tab.value]) || 0) : allCount) : '…'}</span>
          </button>
        ))}
      </div>

      <div className="filter-bar payments-filter-bar">
        <div className="search-wrapper">
          <Icon className={`ti ${searchInput ? 'ti-close' : 'ti-search'}`} onClick={() => setSearchInput('')} />
          <input type="text" className="search-input" placeholder="Search by student, order #, reason, or request #..." value={searchInput} maxLength={80} onChange={(e) => setSearchInput(e.target.value)} />
        </div>
        <MultiSelectDropdown value={schemeIds} onChange={page(setSchemeIds)} options={schemes.map((scheme) => scheme.id)} getLabel={schemeName} allLabel="All Schemes" plural="schemes" searchPlaceholder="Search schemes…" buttonClassName="filter-dropdown-btn" panelMinWidth={240} />
        <MultiSelectDropdown value={batchIds} onChange={page(setBatchIds)} options={options.batches.map((batch) => batch.id)} getLabel={batchName} allLabel="All Batches" plural="batches" searchPlaceholder="Search batches…" buttonClassName="filter-dropdown-btn" panelMinWidth={240} />
        <MultiSelectDropdown value={catalogIds} onChange={page(setCatalogIds)} options={options.courses.map((course) => course.id)} getLabel={courseName} allLabel="All Courses" plural="courses" searchPlaceholder="Search courses…" buttonClassName="filter-dropdown-btn" panelMinWidth={240} />
        <label className="co-date-filter">From
          <input type="date" value={from} max={to || undefined} onChange={(event) => page(setFrom)(event.target.value)} aria-label="Requested from" />
        </label>
        <label className="co-date-filter">To
          <input type="date" value={to} min={from || undefined} onChange={(event) => page(setTo)(event.target.value)} aria-label="Requested until" />
        </label>
        <label className="rf-toggle"><input type="checkbox" checked={mine} onChange={(e) => page(setMine)(e.target.checked)} /> Raised by me</label>
        {hasFilters ? <button type="button" className="payments-clear-btn" onClick={clearFilters}><Icon className="ti ti-close" /> Clear</button> : null}
      </div>

      {!datesValid ? (
        <div className="empty-state" role="alert">
          <Icon className="ti ti-calendar" />
          <h4>Check The Dates</h4>
          <p>The From date is after the To date.</p>
        </div>
      ) : null}

      {datesValid && !isLoading && loadError ? (
        <div className="empty-state" role="alert">
          <Icon className="ti ti-alert" />
          <h4>Could Not Load Scholarships</h4>
          <p>{loadError}</p>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={reload}><Icon className="ti ti-reload" /> Retry</button>
        </div>
      ) : null}

      {datesValid && !loadError && (firstLoad || rows.length > 0) ? (
        <div className="students-table-container">
          <table className={`students-table ${firstLoad ? 'thead-loading' : ''} ${isLoading && result ? 'co-table-refreshing' : ''}`}>
            <thead>
              <tr>
                <th>Request</th>
                <th>Student &amp; Order</th>
                <th>Scheme</th>
                <th>Concession</th>
                <th>Reason</th>
                <th>Requested</th>
                <th>Status</th>
                <th className="actions-column">Actions</th>
              </tr>
            </thead>
            {firstLoad ? (
              <tbody>
                {Array.from({ length: 5 }).map((_, i) => (
                  <tr key={`skel-${i}`}>
                    {Array.from({ length: 7 }).map((__, c) => <td key={c}><div className="orders-skeleton medium"><div className="orders-skeleton-shimmer" /></div></td>)}
                    <td />
                  </tr>
                ))}
              </tbody>
            ) : (
              <tbody>
                {rows.map((request) => {
                  const busy = busyId === request.id;
                  const can = request.can || {};
                  const anyAction = can.approve || can.reject || can.revoke || can.revert;
                  const open_ = request.status === 'pending' || request.status === 'approved';
                  return (
                    <tr key={request.id} data-testid={`scholarship-row-${request.id}`}>
                      <td>
                        <button type="button" className="payments-order-link" onClick={() => setOpen({ request, action: 'view' })} title="Open the request">#{request.id}</button>
                        {request.mine ? <span className="rf-mine">Mine</span> : null}
                      </td>
                      <td className="sch-col-person">
                        <div className="profile-name">{request.student?.name || `Student #${request.student?.candidateId}`}</div>
                        <button type="button" className="payments-order-link" onClick={() => setOrderDrawer({ source: request.order.source, id: request.order.id })} title="Open the order">Order {request.order.orderNumber}</button>
                        <div className="profile-subtext" title={request.order.itemTitle || ''}>{request.order.itemTitle}</div>
                        {request.batch ? <div className="profile-subtext" title={request.batch.name}>{request.batch.name}</div> : null}
                      </td>
                      <td>{request.source === 'referral' ? 'Referral reward' : (request.scheme?.name || <span className="profile-subtext">No scheme</span>)}</td>
                      <td>
                        <span className="order-amount">{formatMoney(request.approvedAmount || request.amount, { currency: request.currency })}</span>
                        <div className="profile-subtext">{request.approvedAmount && request.approvedAmount !== request.amount ? `asked ${askedLabel(request)}` : (request.valueType === 'percent' && request.percent ? `${formatPercent(request.percent)} of ${formatMoney(request.order.total, { currency: request.order.currency })}` : `of ${formatMoney(request.order.total, { currency: request.order.currency })}`)}</div>
                        {request.document ? <div className="profile-subtext"><a href={request.document.url} target="_blank" rel="noopener noreferrer"><Icon className="ti ti-clip" /> Document</a></div> : null}
                      </td>
                      <td className="sch-col-reason"><div className="rf-reason" title={request.reason}>{request.reason}</div></td>
                      <td className="sch-col-by">
                        <div>{request.requestedBy?.name || '—'}</div>
                        <div className="profile-subtext">{fmtMoment(request.requestedAt)}</div>
                      </td>
                      <td className="sch-col-status">
                        <ScholarshipStatusPill status={request.status} />
                        {request.decidedBy && request.status !== 'pending' ? (
                          <div className="profile-subtext">{request.status === 'revoked' ? 'by' : (request.status === 'rejected' && !request.secondDecidedBy ? 'rejected by' : 'approved by')} {request.decidedBy.name || '—'} · {fmtMoment(request.decidedAt)}</div>
                        ) : null}
                        {request.secondDecidedBy ? <div className="profile-subtext">{request.status === 'rejected' ? 'rejected by' : 'and'} {request.secondDecidedBy.name || '—'}</div> : null}
                        {request.revertedBy ? <div className="profile-subtext">put back by {request.revertedBy.name || '—'}</div> : null}
                        {request.decisionNote ? <div className="profile-subtext" title={request.decisionNote}>“{request.decisionNote}”</div> : null}
                      </td>
                      <td className="actions-column">
                        <div className="rf-row-actions">
                          {can.approve ? <button type="button" className="legacy-btn legacy-btn-success" disabled={busy} onClick={() => setOpen({ request, action: 'approve' })}><Icon className="ti ti-check" /> {request.status === 'approved' ? 'Second Approval' : 'Approve'}</button> : null}
                          {can.reject ? <button type="button" className="legacy-btn legacy-btn-default" disabled={busy} onClick={() => setOpen({ request, action: 'reject' })}><Icon className="ti ti-close" /> Reject</button> : null}
                          {can.revert ? <button type="button" className="legacy-btn legacy-btn-default" disabled={busy} onClick={() => setOpen({ request, action: 'revert' })}><Icon className="ti ti-reload" /> Revert</button> : null}
                          {can.revoke ? <button type="button" className="legacy-btn legacy-btn-default" disabled={busy} onClick={() => revoke(request)}><Icon className="ti ti-back-left" /> Revoke Request</button> : null}
                          {!anyAction ? <span className="rf-readonly">{open_ ? (viewer.canApprove ? 'Needs another approver' : 'Awaiting an approver') : '—'}</span> : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            )}
          </table>

          {!firstLoad && total > 0 && (
            <div className="pagination-container">
              <div className="pagination-info">
                <span>Showing {start + 1} to {Math.min(start + rows.length, total)} of {total} entries</span>
                <Select className="page-size-select" value={pageSize} onChange={(e) => { setPageSize(Number(e.target.value)); setCurrentPage(1); }} aria-label="Rows per page">
                  {[10, 20, 50, 100].map((s) => <option key={s} value={s}>Show {s}</option>)}
                </Select>
              </div>
              <div className="pagination-controls">
                <button type="button" className="pagination-btn" disabled={currentPage === 1} onClick={() => setCurrentPage((c) => Math.max(1, c - 1))}><Icon className="ti ti-angle-left" /> Previous</button>
                {getPageNumbers(currentPage, totalPages).map((n) => <button key={n} type="button" className={`pagination-btn ${currentPage === n ? 'active' : ''}`} onClick={() => setCurrentPage(n)}>{n}</button>)}
                <button type="button" className="pagination-btn" disabled={currentPage >= totalPages} onClick={() => setCurrentPage((c) => Math.min(totalPages, c + 1))}>Next <Icon className="ti ti-angle-right" /></button>
              </div>
            </div>
          )}
        </div>
      ) : null}

      {datesValid && !isLoading && !loadError && rows.length === 0 ? (
        <div className="empty-state">
          <Icon className="ti ti-medall" />
          <h4>No Scholarship Requests</h4>
          {hasFilters
            ? <p>No requests match these filters. <button type="button" onClick={clearFilters}>Clear the filters</button> to see them all.</p>
            : <p>{status ? `There are no requests that are ${scholarshipStatusMeta(status).label.toLowerCase()}.` : 'No scholarship has been asked for yet.'}{viewer.canRequest ? ' Use Request Scholarship to ask for one on a student\'s fee order.' : ''}</p>}
        </div>
      ) : null}

      {requesting ? (
        <ScholarshipRequestDrawer
          onClose={() => setRequesting(false)}
          onRaised={(request) => {
            setRequesting(false);
            showToast('success', 'Sent For Approval', `Scholarship #${request.id} · ${formatMoney(request.amount, { currency: request.currency })} for ${request.student?.name || 'the student'}`);
            setStatus('pending');
            setCurrentPage(1);
            reload();
          }}
        />
      ) : null}

      {open ? (
        <ScholarshipDrawer key={`${open.request.id}:${open.action}`} request={open.request} action={open.action} onClose={() => setOpen(null)} onChanged={reload} onDecided={decided} />
      ) : null}

      {showSchemes ? (
        <SchemesDrawer canManage={viewer.canManageSchemes} threshold={viewer.secondApprovalThreshold} onClose={() => setShowSchemes(false)} onChanged={reload} showToast={showToast} />
      ) : null}

      {orderDrawer ? (
        <OrderDrawer target={orderDrawer} showToast={showToast} onClose={() => setOrderDrawer(null)} onChanged={reload} />
      ) : null}
    </section>
  );
}
