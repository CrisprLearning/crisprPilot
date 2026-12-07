import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import ToastRegion from '../components/ToastRegion';
import Select from '../components/Select';
import Icon from '../components/Icon';
import { confirmDialog } from '../components/DialogHost';
import { OrderDrawer } from '../components/CommerceOrderPanels';
import { RefundDecisionDrawer, RefundStatusPill, fmtRefundMoment } from '../components/RefundPanels';
import { apiError } from '../lib/api';
import { formatMoney } from '../lib/money';
import { SOURCE_LABELS } from '../lib/ordersApi';
import {
  REFUND_STATUSES, checkRefund, listRefunds, refundStatusMeta, revokeRefund,
} from '../lib/refundsApi';
import './OrdersPage.css';

// Every refund request (crispr-api /api/admin/commerce/refunds). Whoever can
// open Payments reads this page. A request is raised from Payments or from an
// order; here a designated approver approves or rejects it, and whoever raised
// one can revoke it while it is pending. Everyone else only reads.

const TABS = [{ value: '', label: 'All' }, ...REFUND_STATUSES.map((status) => ({ value: status, label: refundStatusMeta(status).label }))];

function getPageNumbers(current, total) {
  const max = 5;
  let start = Math.max(1, current - Math.floor(max / 2));
  const end = Math.min(total, start + max - 1);
  if (end - start + 1 < max) start = Math.max(1, end - max + 1);
  const pages = [];
  for (let p = start; p <= end; p += 1) pages.push(p);
  return pages;
}

export default function RefundsPage() {
  const [status, setStatus] = useState('pending');
  const [searchInput, setSearchInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [mine, setMine] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  const [result, setResult] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  const [decision, setDecision] = useState(null); // { request, action }
  const [busyId, setBusyId] = useState(null);
  const [drawer, setDrawer] = useState(null);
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

  useEffect(() => {
    const controller = new AbortController();
    setIsLoading(true);
    setLoadError('');
    listRefunds({ status, q: searchQuery, mine, page: currentPage, perPage: pageSize }, { signal: controller.signal })
      .then((data) => {
        setResult(data);
        if (data.rows.length === 0 && data.total > 0 && currentPage > data.lastPage) setCurrentPage(data.lastPage);
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setResult(null);
        setLoadError(apiError(error, 'Could not load the refund requests.').message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });
    return () => controller.abort();
  }, [status, searchQuery, mine, currentPage, pageSize, reloadKey]);

  const reload = () => setReloadKey((key) => key + 1);

  async function revoke(request) {
    const ok = await confirmDialog({
      title: 'Revoke this refund request?',
      message: `Your request to refund ${formatMoney(request.amount, { currency: request.currency })} to ${request.customer?.name || 'the student'} (order ${request.payment.orderNumber}) is taken back. Nothing is refunded. You can raise it again later.`,
      confirmLabel: 'Revoke Request',
      danger: true,
    });
    if (!ok) return;
    setBusyId(request.id);
    try {
      await revokeRefund(request.id);
      showToast('success', 'Request Revoked', `Refund #${request.id} · ${formatMoney(request.amount, { currency: request.currency })}`);
    } catch (error) {
      showToast('error', 'Could Not Revoke', apiError(error, 'Could not revoke the request.').message);
    } finally {
      setBusyId(null);
      reload();
    }
  }

  async function check(request) {
    setBusyId(request.id);
    try {
      const updated = await checkRefund(request.id);
      if (updated.status === 'refunded') showToast('success', 'Refund Confirmed', `${request.gateway?.label || 'The gateway'} has refunded ${formatMoney(request.amount, { currency: request.currency })} · refund #${request.id}`);
      else if (updated.status === 'pending') showToast('info', 'Not Refunded', updated.gatewayError || 'The gateway made no refund. The request is pending again.');
      else showToast('info', 'Still Processing', `${request.gateway?.label || 'The gateway'} has accepted the refund but not completed it yet. Check again later.`);
    } catch (error) {
      showToast('error', 'Could Not Check', apiError(error, 'Could not ask the gateway.').message);
    } finally {
      setBusyId(null);
      reload();
    }
  }

  function decided(updated) {
    const request = decision.request;
    setDecision(null);
    if (updated.status === 'refunded') {
      showToast('success', 'Refund Approved', updated.refundMode === 'gateway' && updated.gatewayRefundId
        ? `${formatMoney(updated.amount, { currency: updated.currency || request.currency })} is on its way back through ${request.gateway?.label || 'the gateway'} · ${updated.gatewayRefundId}`
        : `${formatMoney(updated.amount, { currency: updated.currency || request.currency })} recorded as refunded by ${updated.refundModeLabel || updated.refundMode}`);
    } else if (updated.status === 'processing') {
      showToast('info', 'Refund Accepted', `${request.gateway?.label || 'The gateway'} accepted the refund and is processing it. Use Check Status to confirm it.`);
    } else {
      showToast('success', 'Request Rejected', `Refund #${updated.id} · nothing was refunded`);
    }
    reload();
  }

  const rows = result?.rows || [];
  const total = result?.total || 0;
  const counts = result?.counts || {};
  const viewer = result?.viewer || { canApprove: false };
  const totalPages = Math.max(1, result?.lastPage || 1);
  const start = total === 0 ? 0 : (currentPage - 1) * pageSize;
  const firstLoad = isLoading && !result;
  const allCount = REFUND_STATUSES.reduce((sum, key) => sum + (Number(counts[key]) || 0), 0);
  const hasFilters = Boolean(searchQuery || mine);

  return (
    <section className="orders-page refunds-page data-table-page">
      <ToastRegion toasts={toasts} onDismiss={(id) => setToasts((current) => current.filter((t) => t.id !== id))} />

      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="ti ti-back-left" /></span>
          <div>
            <h2>Refunds</h2>
            <p>Every refund request and what became of it. A refund is asked for from <Link to="/payments">Payments</Link> and made only when a designated approver approves it.</p>
          </div>
        </div>
      </div>

      {result ? (
        <p className={`rf-note rf-banner${viewer.canApprove ? ' is-good' : ''}`} data-testid="refunds-role-banner">
          <Icon className={`ti ${viewer.canApprove ? 'ti-check' : 'ti-eye'}`} />
          <span>{viewer.canApprove
            ? 'You are designated to approve refunds: you can approve or reject every pending request except the ones you raised yourself.'
            : 'You can read every request here and revoke the ones you raised. Approving and rejecting is for the users designated under Roles & Permissions → Designated Users.'}</span>
        </p>
      ) : null}

      <div className="rf-tabs" role="tablist" aria-label="Refund status">
        {TABS.map((tab) => (
          <button key={tab.value || 'all'} type="button" role="tab" aria-selected={status === tab.value} className={`rf-tab ${status === tab.value ? 'is-on' : ''}`} onClick={() => { setStatus(tab.value); setCurrentPage(1); }}>
            {tab.label} <span>{result ? (tab.value ? (Number(counts[tab.value]) || 0) : allCount) : '…'}</span>
          </button>
        ))}
      </div>

      <div className="filter-bar payments-filter-bar">
        <div className="search-wrapper">
          <Icon className={`ti ${searchInput ? 'ti-close' : 'ti-search'}`} onClick={() => setSearchInput('')} />
          <input type="text" className="search-input" placeholder="Search by student, order #, payment reference, or request #..." value={searchInput} maxLength={80} onChange={(e) => setSearchInput(e.target.value)} />
        </div>
        <label className="rf-toggle"><input type="checkbox" checked={mine} onChange={(e) => { setMine(e.target.checked); setCurrentPage(1); }} /> Raised by me</label>
      </div>

      {!isLoading && loadError ? (
        <div className="empty-state" role="alert">
          <Icon className="ti ti-alert" />
          <h4>Could Not Load Refunds</h4>
          <p>{loadError}</p>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={reload}><Icon className="ti ti-reload" /> Retry</button>
        </div>
      ) : null}

      {!loadError && (firstLoad || rows.length > 0) ? (
        <div className="students-table-container">
          <table className={`students-table ${firstLoad ? 'thead-loading' : ''} ${isLoading && result ? 'co-table-refreshing' : ''}`}>
            <thead>
              <tr>
                <th>Request</th>
                <th>Student &amp; Order</th>
                <th>Payment</th>
                <th>Refund</th>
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
                  const anyAction = can.approve || can.reject || can.revoke || can.check;
                  return (
                    <tr key={request.id} data-testid={`refund-row-${request.id}`}>
                      <td>
                        <span className="order-number-link">#{request.id}</span>
                        {request.mine ? <span className="rf-mine">Mine</span> : null}
                      </td>
                      <td>
                        <div className="profile-name">{request.customer?.name || `Student #${request.customer?.candidateId}`}</div>
                        <button type="button" className="payments-order-link" onClick={() => setDrawer({ target: { source: request.payment.source, id: request.payment.orderId }, highlightPaymentId: request.payment.id })} title="Open the order">
                          Order {request.payment.orderNumber}
                        </button>
                        <div className="profile-subtext" title={request.payment.itemTitle || ''}>{request.payment.itemTitle}</div>
                      </td>
                      <td>
                        <div>{request.payment.label}</div>
                        <div className="profile-subtext">{formatMoney(request.payment.amount, { currency: request.payment.currency || request.currency })} · {request.payment.methodLabel || request.payment.method || '—'}</div>
                        <div className="profile-subtext">{SOURCE_LABELS[request.payment.source] || request.payment.source}{request.payment.reference ? <> · <span className="is-mono">{request.payment.reference}</span></> : null}</div>
                      </td>
                      <td>
                        <span className="order-amount">{formatMoney(request.amount, { currency: request.currency })}</span>
                        <div className="profile-subtext">{request.amount >= request.payment.amount ? 'Full refund' : 'Partial refund'}</div>
                        <div className="profile-subtext">{request.status === 'refunded'
                          ? `by ${request.refundModeLabel || request.refundMode || '—'}`
                          : (request.gateway ? `through ${request.gateway.label}` : 'to be recorded')}</div>
                      </td>
                      <td><div className="rf-reason">{request.reason}</div></td>
                      <td>
                        <div>{request.requestedBy?.name || '—'}</div>
                        <div className="profile-subtext">{fmtRefundMoment(request.requestedAt)}</div>
                      </td>
                      <td>
                        <RefundStatusPill status={request.status} />
                        {request.decidedBy && request.status !== 'pending' ? (
                          <div className="profile-subtext">{request.status === 'revoked' ? 'by' : (request.status === 'rejected' ? 'rejected by' : 'approved by')} {request.decidedBy.name || '—'} · {fmtRefundMoment(request.decidedAt)}</div>
                        ) : null}
                        {request.decisionNote ? <div className="profile-subtext">“{request.decisionNote}”</div> : null}
                        {request.gatewayRefundId ? <div className="profile-subtext is-mono">{request.gatewayRefundId}</div> : null}
                        {request.gatewayError && (request.status === 'pending' || request.status === 'processing') ? <div className="profile-subtext" style={{ color: '#856404' }}><Icon className="ti ti-alert" /> {request.gatewayError}</div> : null}
                      </td>
                      <td className="actions-column">
                        <div className="rf-row-actions">
                          {can.approve ? <button type="button" className="legacy-btn legacy-btn-success" disabled={busy} onClick={() => setDecision({ request, action: 'approve' })}><Icon className="ti ti-check" /> Approve</button> : null}
                          {can.reject ? <button type="button" className="legacy-btn legacy-btn-default" disabled={busy} onClick={() => setDecision({ request, action: 'reject' })}><Icon className="ti ti-close" /> Reject</button> : null}
                          {can.check ? <button type="button" className="legacy-btn legacy-btn-default" disabled={busy} onClick={() => check(request)}><Icon className={`ti ti-reload${busy ? ' co-spin' : ''}`} /> {busy ? 'Asking…' : 'Check Status'}</button> : null}
                          {can.revoke ? <button type="button" className="legacy-btn legacy-btn-default" disabled={busy} onClick={() => revoke(request)}><Icon className="ti ti-back-left" /> Revoke Request</button> : null}
                          {!anyAction ? <span className="rf-readonly">{request.status === 'pending' ? (request.mine && viewer.canApprove ? 'Needs another approver' : 'Awaiting an approver') : '—'}</span> : null}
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
          <Icon className="ti ti-back-left" />
          <h4>No Refund Requests</h4>
          {hasFilters
            ? <p>No refund requests match your search. <button type="button" onClick={() => { setSearchInput(''); setSearchQuery(''); setMine(false); }}>Clear the filters</button> to see them all.</p>
            : <p>{status ? `There are no requests that are ${refundStatusMeta(status).label.toLowerCase()}.` : 'No refund has been asked for yet.'} To ask for one, open <Link to="/payments">Payments</Link> and choose Request Refund on a paid payment.</p>}
        </div>
      ) : null}

      {decision ? (
        <RefundDecisionDrawer
          key={`${decision.request.id}:${decision.action}`}
          request={decision.request}
          action={decision.action}
          onClose={() => setDecision(null)}
          onChanged={reload}
          onDecided={decided}
        />
      ) : null}

      {drawer ? (
        <OrderDrawer target={drawer.target} highlightPaymentId={drawer.highlightPaymentId} showToast={showToast} onClose={() => setDrawer(null)} onChanged={reload} />
      ) : null}
    </section>
  );
}
