import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import ToastRegion from '../components/ToastRegion';
import FilterDropdown from '../components/FilterDropdown';
import Select from '../components/Select';
import Icon from '../components/Icon';
import { AttentionBadge, OrderDrawer, fmtDay } from '../components/CommerceOrderPanels';
import OrderDocumentsModal from '../components/OrderDocumentsModal';
import ManualOrderDrawer from '../components/ManualOrderDrawer';
import { methodLabel } from '../lib/paymentsModel';
import { apiError } from '../lib/api';
import { usePermission } from '../lib/userStore';
import { PERMS } from '../lib/permissions';
import {
  DELIVERY_STATUS_META, ITEM_TYPE_FILTERS, ORDER_LIFECYCLE, SOURCE_ICONS, SOURCE_LABELS, deliveryStatusMeta, orderLifecycleMeta, getCommerceFilters, getOrderSummary, listOrders, orderHasProduct,
  isClosedOrder, orderItemTypes, orderStatusMeta,
} from '../lib/ordersApi';
import './OrdersPage.css';
import { formatMoney } from '../lib/money';
import { formatPhone } from '../lib/phone';
import { hasOpenAttention } from '../lib/orderAttention';

// Every order the API knows (crispr-api /api/admin/commerce): online checkouts,
// manual orders staff enter for walk-in customers ("+ Add Manual Order"), and
// course fee schedules, for courses, test series, and books & materials
// (which are delivered; the warehouse works them on the Delivery Orders page).
// Search, filters, sorting and paging are all done by the API; nothing here
// is computed from a local copy.

const ORDER_STATUS_OPTIONS = [
  { value: '', label: 'All Order Status' },
  ...ORDER_LIFECYCLE.map((value) => ({ value, label: orderLifecycleMeta(value).label })),
];

const STATUS_OPTIONS = [
  { value: '', label: 'All Payment Status' },
  { value: 'paid', label: 'Paid' },
  { value: 'partial', label: 'Partially paid' },
  { value: 'overdue', label: 'Overdue' },
  { value: 'pending', label: 'Awaiting payment' },
  // Cancelled or refunded before it was paid in full: nothing more is owed on it.
  { value: 'closed', label: 'No balance due (cancelled / refunded)' },
];

const SOURCE_OPTIONS = [
  { value: '', label: 'All Sources' },
  { value: 'online', label: SOURCE_LABELS.online },
  { value: 'manual', label: SOURCE_LABELS.manual },
  { value: 'fee', label: SOURCE_LABELS.fee },
];

const ITEM_TYPE_OPTIONS = [{ value: '', label: 'All Item Types' }, ...ITEM_TYPE_FILTERS];

// Online orders paid but not (fully) enrolled, or whose voucher had already been used.
const ATTENTION_OPTIONS = [
  { value: '', label: 'Any Attention' },
  { value: 'open', label: 'Needs attention' },
  { value: 'any', label: 'Ever flagged (incl. resolved)' },
];

const DELIVERY_OPTIONS = [
  { value: '', label: 'All Deliveries' },
  ...Object.entries(DELIVERY_STATUS_META).map(([value, meta]) => ({ value, label: meta.label })),
];

function getItemsSummary(order) {
  if (!order.items?.length) return order.itemTitle || 'No items';
  const firstTitle = order.items[0].title || 'Item';
  const truncated = firstTitle.length > 30 ? `${firstTitle.slice(0, 30)}...` : firstTitle;
  const quantity = Number(order.items[0].quantity) || 1;
  const first = quantity > 1 ? `${truncated} × ${quantity}` : truncated;
  const remaining = order.items.length - 1;
  return remaining > 0 ? `${first} +${remaining}` : first;
}

function getPageNumbers(currentPage, totalPages) {
  const pages = [];
  const maxVisible = 5;
  let start = Math.max(1, currentPage - Math.floor(maxVisible / 2));
  const end = Math.min(totalPages, start + maxVisible - 1);
  if (end - start + 1 < maxVisible) start = Math.max(1, end - maxVisible + 1);
  for (let page = start; page <= end; page += 1) pages.push(page);
  return pages;
}

function sortIcon(column, activeColumn, direction) {
  if (activeColumn !== column) return 'ti-arrows-vertical';
  return direction === 'desc' ? 'ti-arrow-down' : 'ti-arrow-up';
}

export default function OrdersPage() {
  const navigate = useNavigate();
  const { can } = usePermission();
  const canInvoice = can(PERMS.ORDERS_INVOICE_DOWNLOAD);
  const canDeliver = can(PERMS.ORDERS_DELIVER);
  const canCreate = can(PERMS.ORDERS_CREATE);
  const [manualOpen, setManualOpen] = useState(false);
  const [filterOrderStatus, setFilterOrderStatus] = useState('');
  const [filterMethod, setFilterMethod] = useState('');
  const [filterBatch, setFilterBatch] = useState('');
  const [filterCreator, setFilterCreator] = useState('');

  const [searchInput, setSearchInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [filterSource, setFilterSource] = useState('');
  const [filterItemType, setFilterItemType] = useState('');
  const [filterCourse, setFilterCourse] = useState('');
  const [filterDelivery, setFilterDelivery] = useState('');
  const [filterAttention, setFilterAttention] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [sortColumn, setSortColumn] = useState('date');
  const [sortDirection, setSortDirection] = useState('desc');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [result, setResult] = useState(null); // { rows, total, lastPage }
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [summary, setSummary] = useState(null);
  const [summaryError, setSummaryError] = useState('');
  const [options, setOptions] = useState({ catalog: [], batches: [], methods: [], recordableMethods: [], manualMethods: [], creators: [], attentionReasons: {} });
  const [reloadKey, setReloadKey] = useState(0);

  const [openKebabId, setOpenKebabId] = useState(null);
  const [drawerTarget, setDrawerTarget] = useState(null);
  const [invoiceOrder, setInvoiceOrder] = useState(null);
  const [toasts, setToasts] = useState([]);
  const menuRef = useRef(null);
  const toastIdRef = useRef(0);

  const showToast = useCallback((type, title, message) => {
    const id = toastIdRef.current + 1;
    toastIdRef.current = id;
    setToasts((current) => [...current, { id, type, title, message }]);
    window.setTimeout(() => setToasts((current) => current.filter((toast) => toast.id !== id)), 5000);
  }, []);

  // Search as the user types, once they pause.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearchQuery(searchInput.trim());
      setCurrentPage(1);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    const closeMenus = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) setOpenKebabId(null);
    };
    document.addEventListener('click', closeMenus);
    return () => document.removeEventListener('click', closeMenus);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    getCommerceFilters({ signal: controller.signal })
      .then(setOptions)
      .catch((error) => {
        if (controller.signal.aborted) return;
        showToast('error', 'Filters', apiError(error, 'Could not load the item filter.').message);
      });
    return () => controller.abort();
  }, [showToast]);

  const datesValid = !fromDate || !toDate || fromDate <= toDate;
  const filters = useMemo(() => ({
    q: searchQuery,
    source: filterSource,
    itemType: filterItemType,
    delivery: filterDelivery,
    attention: filterAttention,
    catalogCodes: filterCourse ? [filterCourse] : [],
    batchIds: filterBatch ? [filterBatch] : [],
    orderStatus: filterOrderStatus,
    method: filterMethod,
    createdBy: filterCreator,
    from: fromDate,
    to: toDate,
  }), [searchQuery, filterSource, filterItemType, filterDelivery, filterAttention, filterCourse, filterBatch, filterOrderStatus, filterMethod, filterCreator, fromDate, toDate]);

  useEffect(() => {
    if (!datesValid) return undefined;
    const controller = new AbortController();
    setIsLoading(true);
    setLoadError('');
    listOrders({ ...filters, status: filterStatus, sort: sortColumn, direction: sortDirection, page: currentPage, perPage: pageSize }, { signal: controller.signal })
      .then((data) => {
        setResult(data);
        // The last page can empty out after a filter change made elsewhere.
        if (data.rows.length === 0 && data.total > 0 && currentPage > data.lastPage) setCurrentPage(data.lastPage);
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setResult(null);
        setLoadError(apiError(error, 'Could not load orders.').message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });
    return () => controller.abort();
  }, [filters, filterStatus, sortColumn, sortDirection, currentPage, pageSize, datesValid, reloadKey]);

  useEffect(() => {
    if (!datesValid) return undefined;
    const controller = new AbortController();
    setSummaryError('');
    getOrderSummary(filters, { signal: controller.signal })
      .then(setSummary)
      .catch((error) => {
        if (controller.signal.aborted) return;
        setSummary(null);
        setSummaryError(apiError(error, 'Could not load the totals.').message);
      });
    return () => controller.abort();
  }, [filters, datesValid, reloadKey]);

  function handleSort(column) {
    setCurrentPage(1);
    if (sortColumn === column) {
      setSortDirection((current) => (current === 'asc' ? 'desc' : 'asc'));
      return;
    }
    setSortColumn(column);
    setSortDirection('desc');
  }

  function clearAllFilters() {
    setSearchInput('');
    setSearchQuery('');
    setFilterStatus('');
    setFilterSource('');
    setFilterItemType('');
    setFilterCourse('');
    setFilterDelivery('');
    setFilterAttention('');
    setFilterOrderStatus('');
    setFilterMethod('');
    setFilterBatch('');
    setFilterCreator('');
    setFromDate('');
    setToDate('');
    setCurrentPage(1);
  }

  function viewOrder(order, event) {
    event?.stopPropagation();
    setDrawerTarget({ source: order.source, id: order.id });
    setOpenKebabId(null);
  }

  // /orders?order=<source>:<id> opens that order's drawer (a task about an order links here).
  const [searchParams, setSearchParams] = useSearchParams();
  const orderParam = searchParams.get('order');
  useEffect(() => {
    if (!orderParam) return;
    const match = /^(online|manual|fee):(\d+)$/.exec(orderParam);
    if (match) setDrawerTarget({ source: match[1], id: Number(match[2]) });
    setSearchParams((sp) => { const next = new URLSearchParams(sp); next.delete('order'); return next; }, { replace: true });
  }, [orderParam, setSearchParams]);

  const rows = result?.rows || [];
  const total = result?.total || 0;
  const totalPages = Math.max(1, result?.lastPage || 1);
  const startIndex = total === 0 ? 0 : (currentPage - 1) * pageSize;
  const hasFilters = Boolean(searchQuery || filterStatus || filterSource || filterItemType || filterCourse || filterDelivery || filterAttention || filterOrderStatus || filterMethod || filterBatch || filterCreator || fromDate || toDate);
  const methodOptions = useMemo(() => [
    { value: '', label: 'All Payment Modes' },
    ...[...new Set([...(options.manualMethods || []), ...(options.methods || [])])].map((value) => ({ value, label: methodLabel(value) })),
  ], [options.manualMethods, options.methods]);
  const batchOptions = useMemo(() => [{ value: '', label: 'All Batches' }, ...options.batches.map((batch) => ({ value: String(batch.id), label: batch.name }))], [options.batches]);
  const creatorOptions = useMemo(() => [{ value: '', label: 'Created By: Anyone' }, ...options.creators.map((creator) => ({ value: String(creator.id), label: creator.name || `Staff #${creator.id}` }))], [options.creators]);
  const firstLoad = isLoading && !result;
  const stat = (value) => (summary ? value : (summaryError ? '—' : '…'));
  const courseOptions = useMemo(() => [
    { value: '', label: 'All Items' },
    ...options.catalog.map((item) => ({ value: item.code, label: `${item.title} (${item.code})` })),
  ], [options.catalog]);

  return (
    <section className="orders-page data-table-page">
      <ToastRegion toasts={toasts} onDismiss={(id) => setToasts((current) => current.filter((toast) => toast.id !== id))} />

      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="fa fa-shopping-cart" /></span>
          <div>
            <h2>Orders Management</h2>
            <p>Every order in one place, online and manual: courses, test series, and books &amp; materials, with what has been paid on each.</p>
          </div>
        </div>
        {canCreate ? (
          <button type="button" className="page-action-button" onClick={() => setManualOpen(true)}><Icon className="ti ti-plus" /> Add Manual Order</button>
        ) : null}
      </div>

      <div className="orders-stats-row has-attention-card" title={summaryError || undefined}>
        <StatCard icon="ti-receipt" tone="indigo" value={stat(summary?.orders)} label="Total Orders" />
        <StatCard icon="ti-check" tone="green" value={stat(summary?.paid)} label="Paid" />
        <StatCard icon="ti-time" tone="orange" value={stat((summary?.pending || 0) + (summary?.partial || 0) + (summary?.overdue || 0))} label={summary?.overdue ? `Not fully paid (${summary.overdue} overdue)` : 'Not fully paid'} />
        {/* Everything paid on these orders, with what was refunded on them listed below. */}
        <StatCard icon="ti-money" tone="teal" value={stat(formatMoney(summary?.paidGross ?? 0, { currency: summary?.currency }))} label="Collected" note={summary?.refunded > 0 ? `− ${formatMoney(summary.refunded, { currency: summary?.currency })} refunds` : null} />
        {/* Paid but not (fully) enrolled, or the voucher was already used: click to list them. */}
        <StatCard
          icon="ti-alert"
          tone={summary?.needsAttention > 0 ? 'red' : 'gray'}
          value={stat(summary?.needsAttention ?? 0)}
          label="Needs attention"
          note={filterAttention === 'open' ? 'Showing these only' : null}
          active={filterAttention === 'open'}
          onClick={() => { setFilterAttention((current) => (current === 'open' ? '' : 'open')); setCurrentPage(1); }}
        />
      </div>

      <div className="filter-bar payments-filter-bar">
        <div className="search-wrapper">
          <Icon className={`ti ${searchInput ? 'ti-close' : 'ti-search'}`} onClick={() => setSearchInput('')} />
          <input
            type="text"
            className="search-input"
            placeholder="Search by order ID, customer name, email, phone, or payment reference..."
            value={searchInput}
            maxLength={80}
            onChange={(event) => setSearchInput(event.target.value)}
          />
        </div>
        <FilterDropdown label="All Sources" value={filterSource} options={SOURCE_OPTIONS} onChange={(value) => { setFilterSource(value); setCurrentPage(1); }} />
        <FilterDropdown label="All Order Status" value={filterOrderStatus} options={ORDER_STATUS_OPTIONS} onChange={(value) => { setFilterOrderStatus(value); setCurrentPage(1); }} />
        <FilterDropdown label="All Payment Status" value={filterStatus} options={STATUS_OPTIONS} onChange={(value) => { setFilterStatus(value); setCurrentPage(1); }} />
        <FilterDropdown label="All Payment Modes" value={filterMethod} options={methodOptions} onChange={(value) => { setFilterMethod(value); setCurrentPage(1); }} />
        <FilterDropdown label="All Item Types" value={filterItemType} options={ITEM_TYPE_OPTIONS} onChange={(value) => { setFilterItemType(value); setCurrentPage(1); }} />
        <FilterDropdown label="All Items" value={filterCourse} options={courseOptions} maxHeight="280px" onChange={(value) => { setFilterCourse(value); setCurrentPage(1); }} />
        <FilterDropdown label="All Batches" value={filterBatch} options={batchOptions} maxHeight="280px" onChange={(value) => { setFilterBatch(value); setCurrentPage(1); }} />
        <FilterDropdown label="Any Attention" value={filterAttention} options={ATTENTION_OPTIONS} onChange={(value) => { setFilterAttention(value); setCurrentPage(1); }} />
        <FilterDropdown label="All Deliveries" value={filterDelivery} options={DELIVERY_OPTIONS} onChange={(value) => { setFilterDelivery(value); setCurrentPage(1); }} />
        {options.creators.length > 0 ? (
          <FilterDropdown label="Created By: Anyone" value={filterCreator} options={creatorOptions} maxHeight="280px" onChange={(value) => { setFilterCreator(value); setCurrentPage(1); }} />
        ) : null}
        <label className="co-date-filter">From
          <input type="date" value={fromDate} max={toDate || undefined} onChange={(event) => { setFromDate(event.target.value); setCurrentPage(1); }} aria-label="Ordered from" />
        </label>
        <label className="co-date-filter">To
          <input type="date" value={toDate} min={fromDate || undefined} onChange={(event) => { setToDate(event.target.value); setCurrentPage(1); }} aria-label="Ordered until" />
        </label>
        {hasFilters ? (
          <button type="button" className="payments-clear-btn" onClick={clearAllFilters}><Icon className="ti ti-close" /> Clear</button>
        ) : null}
      </div>

      {!datesValid ? (
        <div className="empty-state" role="alert">
          <Icon className="ti ti-calendar" />
          <h4>Check The Dates</h4>
          <p>“From” ({fmtDay(fromDate)}) is after “To” ({fmtDay(toDate)}), so no order can fall between them. Choose a “To” date on or after “From”, or clear one of the two.</p>
        </div>
      ) : null}

      {datesValid && !isLoading && loadError ? (
        <div className="empty-state" role="alert">
          <Icon className="ti ti-alert" />
          <h4>Could Not Load Orders</h4>
          <p>{loadError}</p>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setReloadKey((key) => key + 1)}><Icon className="ti ti-reload" /> Retry</button>
        </div>
      ) : null}

      {datesValid && !loadError && (firstLoad || rows.length > 0) ? (
        <div className="students-table-container" ref={menuRef}>
          <table className={`students-table ${firstLoad ? 'thead-loading' : ''} ${isLoading && result ? 'co-table-refreshing' : ''}`}>
            <thead>
              <tr>
                <th>Order ID</th>
                <th>Customer</th>
                <th className={`sortable ${sortColumn === 'date' ? 'active' : ''}`} onClick={() => handleSort('date')}>Date <Icon className={`sort-icon ti ${sortIcon('date', sortColumn, sortDirection)}`} /></th>
                <th>Item / Course</th>
                <th>Batch</th>
                <th>Source</th>
                <th className={`sortable ${sortColumn === 'total' ? 'active' : ''}`} onClick={() => handleSort('total')}>Amount <Icon className={`sort-icon ti ${sortIcon('total', sortColumn, sortDirection)}`} /></th>
                <th>Payment</th>
                <th>Order Status</th>
                <th>Created By</th>
                <th className="actions-column">Actions</th>
              </tr>
            </thead>
            {firstLoad ? (
              <tbody>
                {Array.from({ length: 5 }).map((_, index) => (
                  <tr key={`skel-${index}`}>
                    <td><div className="orders-skeleton short"><div className="orders-skeleton-shimmer" /></div></td>
                    <td>
                      <div className="orders-skeleton medium" style={{ marginBottom: 5 }}><div className="orders-skeleton-shimmer" /></div>
                      <div className="orders-skeleton short" style={{ height: 12, width: 100 }}><div className="orders-skeleton-shimmer" /></div>
                    </td>
                    <td><div className="orders-skeleton medium" style={{ width: 110 }}><div className="orders-skeleton-shimmer" /></div></td>
                    <td><div className="orders-skeleton long"><div className="orders-skeleton-shimmer" /></div></td>
                    <td><div className="orders-skeleton amount"><div className="orders-skeleton-shimmer" /></div></td>
                    <td><div className="orders-skeleton badge"><div className="orders-skeleton-shimmer" /></div></td>
                    <td><div className="orders-skeleton short" style={{ width: 70 }}><div className="orders-skeleton-shimmer" /></div></td>
                    <td><div className="orders-skeleton short" style={{ width: 70 }}><div className="orders-skeleton-shimmer" /></div></td>
                    <td><div className="orders-skeleton badge"><div className="orders-skeleton-shimmer" /></div></td>
                    <td><div className="orders-skeleton short" style={{ width: 70 }}><div className="orders-skeleton-shimmer" /></div></td>
                    <td />
                  </tr>
                ))}
              </tbody>
            ) : (
              <tbody>
                {rows.map((order) => {
                  const key = `${order.source}:${order.id}`;
                  const status = orderStatusMeta(order.status);
                  const flagged = hasOpenAttention(order);
                  return (
                    <tr key={key} onClick={() => viewOrder(order)} className={[openKebabId === key ? 'row-active-menu' : '', flagged ? 'co-row-attention' : ''].filter(Boolean).join(' ')}>
                      <td>
                        <span className="order-number-link">{order.orderNumber}</span>
                        {flagged ? <AttentionBadge attention={order.attention} labels={options.attentionReasons} /> : null}
                      </td>
                      <td>
                        <div className="profile-cell">
                          <div className="profile-info">
                            <div className="profile-name">{order.customer.name || `Student #${order.customer.candidateId}`}</div>
                            <div className="profile-subtext">{formatPhone(order.customer, 'mobile') || order.customer.email || ''}</div>
                          </div>
                        </div>
                      </td>
                      <td><div className="info-cell"><Icon className="ti ti-calendar" /> {fmtDay(order.orderDate)}</div></td>
                      <td>
                        <div className="info-cell" title={order.itemTitle}>{getItemsSummary(order)}</div>
                        <div className="co-item-types">
                          {orderItemTypes(order).map((type) => <span key={type} className="co-source is-type">{type}</span>)}
                          {order.delivery ? (
                            <span className={`co-source is-delivery-${order.delivery.status}`} title="Delivery status"><Icon className="ti ti-truck" /> {deliveryStatusMeta(order.delivery.status).label}</span>
                          ) : orderHasProduct(order) ? (
                            <span className="co-source is-type" title="Delivered once it is paid"><Icon className="ti ti-truck" /> Not paid yet</span>
                          ) : null}
                        </div>
                      </td>
                      <td>{order.batches?.length ? <span title={order.batches.join(', ')}>{order.batches[0]}{order.batches.length > 1 ? ` +${order.batches.length - 1}` : ''}</span> : <span className="co-cell-sub">—</span>}</td>
                      <td>
                        <span className={`co-source is-${order.source}`}>
                          <Icon className={`ti ${SOURCE_ICONS[order.source] || 'ti-receipt'}`} /> {SOURCE_LABELS[order.source] || order.source}
                        </span>
                        {order.paymentMode === 'INSTALLMENTS' ? <div className="profile-subtext">Installments</div> : null}
                      </td>
                      <td>
                        <span className="order-amount">{formatMoney(order.total, { currency: order.currency })}</span>
                        {order.outstanding > 0 && order.paid > 0 ? (
                          <div className="order-amount-due">{formatMoney(order.paid, { currency: order.currency })} paid · {formatMoney(order.outstanding, { currency: order.currency })} due</div>
                        ) : null}
                        {/* A cancelled or refunded order owes nothing more: it shows what was paid and refunded instead. */}
                        {order.refunded > 0 ? (
                          <div className="order-amount-due">{formatMoney(order.paid, { currency: order.currency })} paid · {formatMoney(order.refunded, { currency: order.currency })} refunded</div>
                        ) : (isClosedOrder(order) && order.paid > 0 && order.paid < order.total ? <div className="order-amount-due">{formatMoney(order.paid, { currency: order.currency })} paid</div> : null)}
                      </td>
                      <td>
                        <span className={`status-pill status-${status.pill}`}>{status.label}</span>
                        {order.paymentMethod ? <span className="co-cell-sub">{methodLabel(order.paymentMethod)}</span> : null}
                      </td>
                      <td>
                        {order.orderStatus ? <span className={`status-pill status-${orderLifecycleMeta(order.orderStatus).pill}`}>{orderLifecycleMeta(order.orderStatus).label}</span> : <span className="co-cell-sub">—</span>}
                      </td>
                      <td>{order.createdBy?.name ? order.createdBy.name : <span className="co-cell-sub">{order.source === 'online' ? 'Customer' : '—'}</span>}</td>
                      <td className={`actions-column ${openKebabId === key ? 'cell-active-menu' : ''}`} onClick={(event) => event.stopPropagation()}>
                        <div className="kebab-menu-container">
                          <button type="button" className="kebab-button" aria-label="Order actions" onClick={(event) => { event.stopPropagation(); setOpenKebabId((current) => (current === key ? null : key)); }}>
                            <Icon className="ti ti-more-alt" />
                          </button>
                          <div className={`kebab-dropdown ${openKebabId === key ? 'active' : ''}`}>
                            <button type="button" className="kebab-dropdown-item" onClick={(event) => viewOrder(order, event)}><Icon className="ti ti-eye" /> View Order &amp; Payments</button>
                            <button type="button" className="kebab-dropdown-item" onClick={() => navigate(`/payments?order=${encodeURIComponent(order.orderNumber)}`)}><Icon className="ti ti-wallet" /> View In Payments</button>
                            {order.delivery && canDeliver ? (
                              <button type="button" className="kebab-dropdown-item" onClick={() => navigate(`/delivery-orders?order=${encodeURIComponent(order.orderNumber)}`)}><Icon className="ti ti-truck" /> Open In Delivery Orders</button>
                            ) : null}
                            {canInvoice ? (
                              <button type="button" className="kebab-dropdown-item" onClick={() => { setInvoiceOrder(order); setOpenKebabId(null); }}><Icon className="ti ti-receipt" /> View Invoice</button>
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
                <span>Showing {startIndex + 1} to {Math.min(startIndex + rows.length, total)} of {total} entries</span>
                <Select className="page-size-select" value={pageSize} onChange={(event) => { setPageSize(Number(event.target.value)); setCurrentPage(1); }} aria-label="Rows per page">
                  {[10, 20, 50, 100].map((size) => <option key={size} value={size}>Show {size}</option>)}
                </Select>
              </div>
              <div className="pagination-controls">
                <button type="button" className="pagination-btn" disabled={currentPage === 1} onClick={() => setCurrentPage((current) => Math.max(1, current - 1))}><Icon className="ti ti-angle-left" /> Previous</button>
                {getPageNumbers(currentPage, totalPages).map((pageNumber) => <button key={pageNumber} type="button" className={`pagination-btn ${currentPage === pageNumber ? 'active' : ''}`} onClick={() => setCurrentPage(pageNumber)}>{pageNumber}</button>)}
                <button type="button" className="pagination-btn" disabled={currentPage >= totalPages} onClick={() => setCurrentPage((current) => Math.min(totalPages, current + 1))}>Next <Icon className="ti ti-angle-right" /></button>
              </div>
            </div>
          )}
        </div>
      ) : null}

      {datesValid && !isLoading && !loadError && rows.length === 0 ? (
        <div className="empty-state">
          <Icon className="ti ti-shopping-cart" />
          <h4>No Orders Found</h4>
          {hasFilters ? (
            <p>No orders match your search or filters. <button type="button" onClick={clearAllFilters}>Clear all filters</button> to see all orders.</p>
          ) : (
            <p>No orders have been placed yet.</p>
          )}
        </div>
      ) : null}

      {drawerTarget ? (
        <OrderDrawer
          target={drawerTarget}
          showToast={showToast}
          onClose={() => setDrawerTarget(null)}
          onChanged={() => setReloadKey((key) => key + 1)}
        />
      ) : null}

      {manualOpen ? (
        <ManualOrderDrawer
          batches={options.batches}
          onClose={() => setManualOpen(false)}
          onCreated={(order) => {
            setManualOpen(false);
            setCurrentPage(1);
            setReloadKey((key) => key + 1);
            const skipped = order.notEnrolled?.length ? ` Not enrolled (no access period set on the item): ${order.notEnrolled.join(', ')}.` : '';
            showToast(skipped ? 'error' : 'success', `Order #${order.orderNumber} Created`, `${order.customer?.name || 'Customer'} · ${formatMoney(order.total, { currency: order.currency })}.${skipped}`);
            setDrawerTarget({ source: order.source || 'manual', id: order.id });
          }}
        />
      ) : null}

      {invoiceOrder ? (
        <OrderDocumentsModal order={invoiceOrder} onClose={() => setInvoiceOrder(null)} />
      ) : null}
    </section>
  );
}

function StatCard({ icon, tone, value, label, note, onClick, active }) {
  const body = (
    <>
      <div className={`stat-icon ${tone}`}><Icon className={`ti ${icon}`} /></div>
      <div className="stat-info"><h3>{value}</h3><p>{label}</p>{note ? <p className="orders-stat-note">{note}</p> : null}</div>
    </>
  );
  if (!onClick) return <div className="stat-card">{body}</div>;
  return (
    <button type="button" className={`stat-card co-stat-button ${active ? 'is-active' : ''}`} onClick={onClick} aria-pressed={Boolean(active)}>{body}</button>
  );
}
