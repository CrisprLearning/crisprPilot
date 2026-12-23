import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import FilterDropdown from '../components/FilterDropdown';
import Select from '../components/Select';
import Icon from '../components/Icon';
import { tilesLoading } from '../components/SummaryTile';
import NoMatches from '../components/NoMatches';
import SearchBar from '../components/SearchBar';
import MoreFilters, { FilterField } from '../components/MoreFilters';
import {
  AttentionBadge, DueDateModal, OrderDrawer, RecordPaymentModal, fmtDay,
} from '../components/CommerceOrderPanels';
import { RefundRequestDrawer, RefundStatusPill, canRequestRefund, paymentRefundState } from '../components/RefundPanels';
import { apiError } from '../lib/api';
import { usePermission } from '../lib/userStore';
import { PERMS } from '../lib/permissions';
import { methodIcon, methodLabel, statusMeta } from '../lib/paymentsModel';
import {
  SOURCE_LABELS, getCommerceFilters, getOrder, getPaymentSummary, listPayments,
} from '../lib/ordersApi';
import './OrdersPage.css';
import { hasOpenAttention } from '../lib/orderAttention';
import { formatMoney } from '../lib/money';
import { formatPhone } from '../lib/phone';
import { useToast } from '../lib/toast';

// Every payment the API knows (crispr-api /api/admin/commerce/payments): each
// installment of a course fee schedule, paid or still due, and the payment of
// each paid online checkout. Filtering, sorting and paging are done by the API.

const STATUS_OPTIONS = [
  { value: '', label: 'All Status' },
  { value: 'paid', label: 'Paid' },
  { value: 'scheduled', label: 'Upcoming' },
  { value: 'pending', label: 'Pending' },
  { value: 'overdue', label: 'Overdue' },
  { value: 'failed', label: 'Failed' },
];

const MODE_OPTIONS = [
  { value: '', label: 'All Types' },
  { value: 'FULL', label: 'Full payment' },
  { value: 'INSTALLMENTS', label: 'Installments' },
];

const SOURCE_OPTIONS = [
  { value: '', label: 'All Sources' },
  { value: 'online', label: SOURCE_LABELS.online },
  { value: 'manual', label: SOURCE_LABELS.manual },
  { value: 'fee', label: SOURCE_LABELS.fee },
];

function sortIcon(column, active, direction) {
  if (active !== column) return 'ti-arrows-vertical';
  return direction === 'desc' ? 'ti-arrow-down' : 'ti-arrow-up';
}

function getPageNumbers(current, total) {
  const max = 5;
  let start = Math.max(1, current - Math.floor(max / 2));
  const end = Math.min(total, start + max - 1);
  if (end - start + 1 < max) start = Math.max(1, end - max + 1);
  const pages = [];
  for (let p = start; p <= end; p += 1) pages.push(p);
  return pages;
}

export default function PaymentsPage() {
  const showToast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const { can } = usePermission();
  const canRecord = can(PERMS.PAYMENTS_RECORD);

  const [searchInput, setSearchInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortColumn, setSortColumn] = useState('date');
  const [sortDirection, setSortDirection] = useState('desc');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [result, setResult] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [summary, setSummary] = useState(null);
  const [summaryError, setSummaryError] = useState('');
  const [options, setOptions] = useState({ methods: [], recordableMethods: [] });
  const [reloadKey, setReloadKey] = useState(0);

  const [openKebabId, setOpenKebabId] = useState(null);
  const [drawer, setDrawer] = useState(null); // { target, highlightPaymentId }
  const [recordTarget, setRecordTarget] = useState(null);
  // The later unpaid installments of the payment being recorded, so a part
  // payment can carry the rest to the next one (as it can from the order drawer).
  const [recordLater, setRecordLater] = useState([]);
  async function openRecord(p) {
    let later = [];
    if (p.source === 'fee') {
      try {
        const order = await getOrder('fee', p.id);
        later = (order?.payments || []).filter((entry) => entry.source === 'fee' && entry.status !== 'paid'
          && entry.id !== p.id && entry.installmentNo > p.installmentNo);
      } catch {
        later = [];
      }
    }
    setRecordLater(later);
    setRecordTarget(p);
  }
  const [dueTarget, setDueTarget] = useState(null);
  const [refundTarget, setRefundTarget] = useState(null);

  // Filters live in the URL so other pages (Orders, student detail) can deep-link.
  const filterOrder = searchParams.get('order') || '';
  const filterStudent = /^\d+$/.test(searchParams.get('student') || '') ? searchParams.get('student') : '';
  const filterMode = searchParams.get('mode') || '';
  const filterSource = searchParams.get('source') || '';
  const filterStatus = searchParams.get('status') || '';
  const filterMethod = searchParams.get('method') || '';

  function setFilter(key, value) {
    const next = new URLSearchParams(searchParams);
    if (value) next.set(key, value); else next.delete(key);
    setSearchParams(next, { replace: true });
    setCurrentPage(1);
  }
  function clearAll() {
    setSearchParams({}, { replace: true });
    setCurrentPage(1);
  }

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearchQuery(searchInput.trim());
      setCurrentPage(1);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    const closeMenus = () => setOpenKebabId(null);
    document.addEventListener('click', closeMenus);
    return () => document.removeEventListener('click', closeMenus);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    getCommerceFilters({ signal: controller.signal })
      .then(setOptions)
      .catch((error) => {
        if (controller.signal.aborted) return;
        showToast('error', 'Filters', apiError(error, 'Could not load the payment methods.').message);
      });
    return () => controller.abort();
  }, [showToast]);

  const filters = useMemo(() => ({
    q: searchQuery,
    orderNumber: filterOrder,
    candidateId: filterStudent,
    mode: filterMode,
    source: filterSource,
    status: filterStatus,
    method: filterMethod,
  }), [searchQuery, filterOrder, filterStudent, filterMode, filterSource, filterStatus, filterMethod]);

  useEffect(() => {
    const controller = new AbortController();
    setIsLoading(true);
    setLoadError('');
    listPayments({ ...filters, sort: sortColumn, direction: sortDirection, page: currentPage, perPage: pageSize }, { signal: controller.signal })
      .then((data) => {
        setResult(data);
        if (data.rows.length === 0 && data.total > 0 && currentPage > data.lastPage) setCurrentPage(data.lastPage);
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setResult(null);
        setLoadError(apiError(error, 'Could not load payments.').message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });
    return () => controller.abort();
  }, [filters, sortColumn, sortDirection, currentPage, pageSize, reloadKey]);

  useEffect(() => {
    const controller = new AbortController();
    setSummaryError('');
    getPaymentSummary(filters, { signal: controller.signal })
      .then(setSummary)
      .catch((error) => {
        if (controller.signal.aborted) return;
        setSummary(null);
        setSummaryError(apiError(error, 'Could not load the totals.').message);
      });
    return () => controller.abort();
  }, [filters, reloadKey]);

  function handleSort(column) {
    setCurrentPage(1);
    if (sortColumn === column) {
      setSortDirection((current) => (current === 'asc' ? 'desc' : 'asc'));
      return;
    }
    setSortColumn(column);
    setSortDirection(column === 'status' ? 'asc' : 'desc');
  }

  function afterChange(title, message) {
    setRecordTarget(null);
    setDueTarget(null);
    setRefundTarget(null);
    showToast('success', title, message);
    setReloadKey((key) => key + 1);
  }

  const rows = result?.rows || [];
  const total = result?.total || 0;
  const totalPages = Math.max(1, result?.lastPage || 1);
  const start = total === 0 ? 0 : (currentPage - 1) * pageSize;
  const hasFilters = Boolean(filterOrder || filterStudent || filterMode || filterSource || filterStatus || filterMethod);
  const firstLoad = isLoading && !result;
  const stat = (value) => (summary ? value : '—');
  const methodOptions = useMemo(() => [
    { value: '', label: 'All Methods' },
    ...options.methods.map((method) => ({ value: method, label: methodLabel(method) })),
  ], [options.methods]);
  const studentName = filterStudent ? rows.find((p) => String(p.customer.candidateId) === filterStudent)?.customer.name : '';

  return (
    <section className="orders-page payments-page data-table-page">

      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="fa fa-credit-card" /></span>
          <div>
            <h2>Payments</h2>
            <p>Every payment across orders — online checkouts, fee installments, and what is still due.</p>
          </div>
        </div>
        <Link to="/refunds" className="page-action-button" style={{ textDecoration: 'none' }}><Icon className="ti ti-back-left" /> Refunds</Link>
      </div>

      <div className="orders-stats-row" title={summaryError || undefined} {...tilesLoading(!summary && !summaryError)}>
        <StatCard icon="ti-check" tone="green" value={stat(`${formatMoney(summary?.collected, { currency: summary?.currency })}`)} label="Collected" note={summary?.refunded > 0 ? `− ${formatMoney(summary.refunded, { currency: summary?.currency })} refunds` : null} />
        <StatCard icon="ti-time" tone="orange" value={stat(`${formatMoney(summary?.upcoming, { currency: summary?.currency })}`)} label="Upcoming / Pending" />
        <StatCard icon="ti-alert" tone="red" value={stat(`${formatMoney(summary?.overdue, { currency: summary?.currency })}`)} label={`Overdue${summary?.overdueCount ? ` (${summary.overdueCount})` : ''}`} />
        <StatCard icon="ti-list" tone="indigo" value={stat(summary?.payments)} label="Payments listed" />
      </div>

      <div className="filter-bar payments-filter-bar">
        <SearchBar value={searchInput} onChange={setSearchInput} placeholder="Search by order #, reference, invoice no., or student..." maxLength={80} />
        <FilterDropdown label="All Status" value={filterStatus} options={STATUS_OPTIONS} onChange={(v) => setFilter('status', v)} />
        <FilterDropdown label="All Types" value={filterMode} options={MODE_OPTIONS} onChange={(v) => setFilter('mode', v)} />
        <MoreFilters active={[filterSource, filterMethod]} onClear={clearAll}>
          <FilterField label="Source">
            <FilterDropdown label="All Sources" value={filterSource} options={SOURCE_OPTIONS} onChange={(v) => setFilter('source', v)} />
          </FilterField>
          <FilterField label="Method">
            <FilterDropdown label="All Methods" value={filterMethod} options={methodOptions} onChange={(v) => setFilter('method', v)} />
          </FilterField>
        </MoreFilters>
        {filterOrder ? (
          <button type="button" className="payments-clear-btn" onClick={() => setFilter('order', '')} title="Show every order"><Icon className="ti ti-receipt" /> Order {filterOrder} <Icon className="ti ti-close" /></button>
        ) : null}
        {filterStudent ? (
          <button type="button" className="payments-clear-btn" onClick={() => setFilter('student', '')} title="Show every student"><Icon className="ti ti-user" /> {studentName || `Student #${filterStudent}`} <Icon className="ti ti-close" /></button>
        ) : null}
        {hasFilters ? (
          <button type="button" className="payments-clear-btn" onClick={clearAll}><Icon className="ti ti-close" /> Clear</button>
        ) : null}
      </div>

      {!isLoading && loadError ? (
        <div className="empty-state" role="alert">
          <Icon className="ti ti-alert" />
          <h4>Could not load payments</h4>
          <p>{loadError}</p>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setReloadKey((key) => key + 1)}><Icon className="ti ti-reload" /> Retry</button>
        </div>
      ) : null}

      {!loadError && (firstLoad || rows.length > 0) ? (
        <div className="students-table-container">
          <table className={`students-table ${firstLoad ? 'thead-loading' : ''} ${isLoading && result ? 'co-table-refreshing' : ''}`}>
            <thead>
              <tr>
                <th>Payment</th>
                <th>Order</th>
                <th>Student</th>
                <th>Type</th>
                <th className={`sortable ${sortColumn === 'amount' ? 'active' : ''}`} onClick={() => handleSort('amount')}>Amount <Icon className={`sort-icon ti ${sortIcon('amount', sortColumn, sortDirection)}`} /></th>
                <th>Method</th>
                <th className={`sortable ${sortColumn === 'date' ? 'active' : ''}`} onClick={() => handleSort('date')}>Paid / Due <Icon className={`sort-icon ti ${sortIcon('date', sortColumn, sortDirection)}`} /></th>
                <th className={`sortable ${sortColumn === 'status' ? 'active' : ''}`} onClick={() => handleSort('status')}>Status <Icon className={`sort-icon ti ${sortIcon('status', sortColumn, sortDirection)}`} /></th>
                <th className="actions-column" aria-label="Actions" />
              </tr>
            </thead>
            {firstLoad ? (
              <tbody>
                {Array.from({ length: 5 }).map((_, i) => (
                  <tr key={`skel-${i}`}>
                    <td><div className="orders-skeleton short"><div className="orders-skeleton-shimmer" /></div></td>
                    <td><div className="orders-skeleton medium"><div className="orders-skeleton-shimmer" /></div></td>
                    <td><div className="orders-skeleton medium"><div className="orders-skeleton-shimmer" /></div></td>
                    <td><div className="orders-skeleton long"><div className="orders-skeleton-shimmer" /></div></td>
                    <td><div className="orders-skeleton amount"><div className="orders-skeleton-shimmer" /></div></td>
                    <td><div className="orders-skeleton short" style={{ width: 70 }}><div className="orders-skeleton-shimmer" /></div></td>
                    <td><div className="orders-skeleton medium" style={{ width: 110 }}><div className="orders-skeleton-shimmer" /></div></td>
                    <td><div className="orders-skeleton badge"><div className="orders-skeleton-shimmer" /></div></td>
                    <td />
                  </tr>
                ))}
              </tbody>
            ) : (
              <tbody>
                {rows.map((p) => {
                  const key = `${p.source}:${p.id}`;
                  const m = statusMeta(p.status);
                  const isDue = p.status !== 'paid';
                  const canChange = canRecord && p.source === 'fee' && isDue;
                  const refundState = paymentRefundState(p);
                  const open = () => setDrawer({ target: { source: p.source, id: p.orderId }, highlightPaymentId: p.id });
                  return (
                    <tr key={key} onClick={open} className={[openKebabId === key ? 'row-active-menu' : '', hasOpenAttention(p) ? 'co-row-attention' : ''].filter(Boolean).join(' ')}>
                      <td>
                        <span className="order-number-link">{p.label}</span>
                        {hasOpenAttention(p) ? <AttentionBadge attention={p.attention} labels={options.attentionReasons} /> : null}
                        {p.reference ? <div className="profile-subtext is-mono">{p.reference}</div> : null}
                        {p.invoiceNo ? <div className="profile-subtext is-mono">Invoice {p.invoiceNo}</div> : null}
                      </td>
                      <td>
                        <button type="button" className="payments-order-link" onClick={(e) => { e.stopPropagation(); setFilter('order', p.orderNumber); }} title="Filter by this order">
                          {p.orderNumber}
                        </button>
                        <div className="profile-subtext" title={p.itemTitle}>{p.itemTitle}</div>
                      </td>
                      <td>
                        <div className="profile-cell">
                          <div className="profile-info">
                            <button type="button" className="profile-name payments-student-link" onClick={(e) => { e.stopPropagation(); setFilter('student', String(p.customer.candidateId)); }} title="Filter by this student">{p.customer.name || `Student #${p.customer.candidateId}`}</button>
                            <div className="profile-subtext">{p.customer.email || formatPhone(p.customer, 'mobile') || ''}</div>
                          </div>
                        </div>
                      </td>
                      <td>
                        <span className={`payments-mode is-${p.paymentMode === 'INSTALLMENTS' ? 'installments' : 'full'}`}>{p.paymentMode === 'INSTALLMENTS' ? 'Installments' : 'Full'}</span>
                        <div className="profile-subtext">{SOURCE_LABELS[p.source] || p.source}</div>
                      </td>
                      <td><span className="order-amount">{formatMoney(p.amount, { currency: p.currency })}</span></td>
                      <td>
                        {p.method
                          ? <span className="crispr-badge"><Icon className={`ti ${methodIcon(p.method)}`} /> {methodLabel(p.method)}</span>
                          : <span className="profile-subtext">Not yet paid</span>}
                      </td>
                      <td>
                        <div className="info-cell"><Icon className="ti ti-calendar" /> {fmtDay(isDue ? p.dueOn : p.paidOn)}</div>
                        {isDue && p.dueOn ? <div className="profile-subtext">{p.status === 'overdue' ? 'was due' : 'due date'}</div> : null}
                        {p.late ? <div className="profile-subtext">paid late · due {fmtDay(p.dueOn)}</div> : null}
                      </td>
                      <td>
                        <span className={`status-pill status-${m.pill} payments-status is-${m.tone}`}>{m.label}</span>
                        {refundState ? <span className="payments-refund-tag" title={refundState.label}><RefundStatusPill status={refundState.status} /><span className="profile-subtext" style={{ display: 'block' }}>{refundState.label}</span></span> : null}
                      </td>
                      <td className={`actions-column ${openKebabId === key ? 'cell-active-menu' : ''}`} onClick={(e) => e.stopPropagation()}>
                        <div className="kebab-menu-container">
                          <button type="button" className="kebab-button" aria-label="Payment actions" onClick={(e) => { e.stopPropagation(); setOpenKebabId((current) => (current === key ? null : key)); }}>
                            <Icon className="ti ti-more-alt" />
                          </button>
                          <div className={`kebab-dropdown ${openKebabId === key ? 'active' : ''}`}>
                            <button type="button" className="kebab-dropdown-item" onClick={() => { open(); setOpenKebabId(null); }}><Icon className="ti ti-wallet" /> View Order &amp; Payments</button>
                            {canRequestRefund(p) ? (
                              <button type="button" className="kebab-dropdown-item" onClick={() => { setRefundTarget(p); setOpenKebabId(null); }}><Icon className="ti ti-back-left" /> Request Refund</button>
                            ) : null}
                            {p.refundRequest || Number(p.refunded) > 0 ? (
                              <Link className="kebab-dropdown-item" to="/refunds" onClick={() => setOpenKebabId(null)}><Icon className="ti ti-agenda" /> View Refund Requests</Link>
                            ) : null}
                            {canChange ? (
                              <button type="button" className="kebab-dropdown-item" onClick={() => { setOpenKebabId(null); openRecord(p); }}><Icon className="ti ti-check" /> Mark as Paid</button>
                            ) : null}
                            {canChange && p.status !== 'failed' ? (
                              <button type="button" className="kebab-dropdown-item" onClick={() => { setDueTarget(p); setOpenKebabId(null); }}><Icon className="ti ti-calendar" /> Change Due Date</button>
                            ) : null}
                          </div>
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

      {!isLoading && !loadError && rows.length === 0 ? (
        <div className="empty-state">
          <Icon className="ti ti-credit-card" />
          <h4>No payments found</h4>
          {hasFilters || searchQuery ? (
            <NoMatches what="payments" search={searchQuery} filtered={hasFilters} onClearSearch={() => setSearchInput('')} onClearFilters={clearAll} />
          ) : (
            <p>No payments have been recorded yet.</p>
          )}
        </div>
      ) : null}

      {drawer ? (
        <OrderDrawer
          target={drawer.target}
          highlightPaymentId={drawer.highlightPaymentId}
          showToast={showToast}
          onClose={() => setDrawer(null)}
          onChanged={() => setReloadKey((key) => key + 1)}
        />
      ) : null}

      {recordTarget ? (
        <RecordPaymentModal
          payment={recordTarget}
          orderNumber={recordTarget.orderNumber}
          later={recordLater}
          onClose={() => setRecordTarget(null)}
          onConflict={() => setReloadKey((key) => key + 1)}
          onRecorded={(payment) => afterChange('Payment Recorded', `${formatMoney(payment.amount, { currency: payment.currency })} · ${payment.label} · ${payment.orderNumber}`)}
        />
      ) : null}

      {refundTarget ? (
        <RefundRequestDrawer
          payments={[refundTarget]}
          orderNumber={refundTarget.orderNumber}
          onClose={() => setRefundTarget(null)}
          onConflict={() => setReloadKey((key) => key + 1)}
          onRaised={(request) => afterChange('Refund Requested', `${formatMoney(request.amount, { currency: request.currency })} · request #${request.id} is waiting for a designated approver`)}
        />
      ) : null}

      {dueTarget ? (
        <DueDateModal
          payment={dueTarget}
          orderNumber={dueTarget.orderNumber}
          onClose={() => setDueTarget(null)}
          onConflict={() => setReloadKey((key) => key + 1)}
          onSaved={(payment) => afterChange('Due Date Updated', `${payment.label} · now due ${fmtDay(payment.dueOn)}`)}
        />
      ) : null}
    </section>
  );
}

function StatCard({ icon, tone, value, label, note }) {
  return (
    <div className="stat-card">
      <div className={`stat-icon ${tone}`}><Icon className={`ti ${icon}`} /></div>
      <div className="stat-info"><h3>{value}</h3><p>{label}</p>{note ? <p className="orders-stat-note">{note}</p> : null}</div>
    </div>
  );
}
