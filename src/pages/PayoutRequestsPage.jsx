import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import ToastRegion from '../components/ToastRegion';
import Select from '../components/Select';
import Icon from '../components/Icon';
import { confirmDialog } from '../components/DialogHost';
import { PayoutDecisionDrawer, PayoutStatusPill, fmtPayoutMoment } from '../components/PayoutPanels';
import { apiError } from '../lib/api';
import { formatMoney } from '../lib/money';
import {
  PAYOUT_STATUSES, checkPayout, listPayoutRequests, payoutStatusMeta, revokePayout,
} from '../lib/instructorPayoutsApi';
import './OrdersPage.css';
import '../components/RefundPanels.css';

// Every instructor payout that was initiated (crispr-api
// /api/admin/instructor-payouts/requests). Whoever can open Instructor Payouts
// reads this page and initiates payouts there; here a designated payout
// approver approves or rejects one, and whoever initiated one can revoke it
// while it is pending. Everyone else only reads.

const TABS = [{ value: '', label: 'All' }, ...PAYOUT_STATUSES.map((status) => ({ value: status, label: payoutStatusMeta(status).label }))];

function getPageNumbers(current, total) {
  const max = 5;
  let start = Math.max(1, current - Math.floor(max / 2));
  const end = Math.min(total, start + max - 1);
  if (end - start + 1 < max) start = Math.max(1, end - max + 1);
  const pages = [];
  for (let p = start; p <= end; p += 1) pages.push(p);
  return pages;
}

export default function PayoutRequestsPage() {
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
    listPayoutRequests({ status, q: searchQuery, mine, page: currentPage, perPage: pageSize }, { signal: controller.signal })
      .then((data) => {
        setResult(data);
        if (data.rows.length === 0 && data.total > 0 && currentPage > data.lastPage) setCurrentPage(data.lastPage);
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setResult(null);
        setLoadError(apiError(error, 'Could not load the payout requests.').message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });
    return () => controller.abort();
  }, [status, searchQuery, mine, currentPage, pageSize, reloadKey]);

  const reload = () => setReloadKey((key) => key + 1);

  async function revoke(request) {
    const ok = await confirmDialog({
      title: 'Revoke this payout?',
      message: `Your payout of ${formatMoney(request.amount, { currency: request.currency })} to ${request.instructor?.name || 'the instructor'} is taken back. Nothing is paid. You can initiate it again later.`,
      confirmLabel: 'Revoke Payout',
      danger: true,
    });
    if (!ok) return;
    setBusyId(request.id);
    try {
      await revokePayout(request.id);
      showToast('success', 'Payout Revoked', `Payout #${request.id} · ${formatMoney(request.amount, { currency: request.currency })}`);
    } catch (error) {
      showToast('error', 'Could Not Revoke', apiError(error, 'Could not revoke the payout.').message);
    } finally {
      setBusyId(null);
      reload();
    }
  }

  async function check(request) {
    setBusyId(request.id);
    try {
      const updated = await checkPayout(request.id);
      if (updated.status === 'paid') showToast('success', 'Payout Paid', `${formatMoney(request.amount, { currency: request.currency })} has reached ${request.instructor?.name || 'the instructor'}${updated.utr ? ` · UTR ${updated.utr}` : ''}`);
      else showToast('info', 'Still Processing', `${request.gateway?.label || 'The gateway'} is still paying it. Check again later.`);
    } catch (error) {
      showToast('error', 'Payout Not Paid', apiError(error, 'Could not ask the gateway.').message);
    } finally {
      setBusyId(null);
      reload();
    }
  }

  function decided(updated) {
    const request = decision.request;
    setDecision(null);
    if (updated.status === 'paid') {
      showToast('success', 'Payout Approved', updated.via === 'gateway'
        ? `${formatMoney(updated.amount, { currency: updated.currency })} paid to ${request.instructor?.name} through ${request.gateway?.label}${updated.utr ? ` · UTR ${updated.utr}` : ''}`
        : `${formatMoney(updated.amount, { currency: updated.currency })} recorded as paid by ${updated.paymentMethod}`);
    } else if (updated.status === 'processing') {
      showToast('info', 'Payout Sent', `${request.gateway?.label || 'The gateway'} has taken the payout and is paying it. Use Check Status to confirm it has arrived.`);
    } else {
      showToast('success', 'Payout Rejected', `Payout #${updated.id} · nothing was paid`);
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
  const allCount = PAYOUT_STATUSES.reduce((sum, key) => sum + (Number(counts[key]) || 0), 0);
  const hasFilters = Boolean(searchQuery || mine);

  return (
    <section className="orders-page refunds-page payout-requests-page data-table-page">
      <ToastRegion toasts={toasts} onDismiss={(id) => setToasts((current) => current.filter((t) => t.id !== id))} />

      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="ti ti-money" /></span>
          <div>
            <h2>Payout Requests</h2>
            <p>Every instructor payout that was initiated and what became of it. A payout is initiated from <Link to="/instructor-payouts">Instructor Payouts</Link> and paid only when a designated approver approves it.</p>
          </div>
        </div>
        <Link to="/instructor-payouts" className="page-action-button" style={{ textDecoration: 'none' }}><Icon className="ti ti-wallet" /> Instructor Payouts</Link>
      </div>

      {result ? (
        <p className={`rf-note rf-banner${viewer.canApprove ? ' is-good' : ''}`} data-testid="payouts-role-banner">
          <Icon className={`ti ${viewer.canApprove ? 'ti-check' : 'ti-eye'}`} />
          <span>{viewer.canApprove
            ? 'You are designated to approve payouts: you can approve or reject every pending payout except the ones you initiated yourself.'
            : 'You can read every payout here and revoke the ones you initiated. Approving and rejecting is for the users designated under Roles & Permissions → Designated Users.'}</span>
        </p>
      ) : null}

      <div className="rf-tabs" role="tablist" aria-label="Payout status">
        {TABS.map((tab) => (
          <button key={tab.value || 'all'} type="button" role="tab" aria-selected={status === tab.value} className={`rf-tab ${status === tab.value ? 'is-on' : ''}`} onClick={() => { setStatus(tab.value); setCurrentPage(1); }}>
            {tab.label} <span>{result ? (tab.value ? (Number(counts[tab.value]) || 0) : allCount) : '…'}</span>
          </button>
        ))}
      </div>

      <div className="filter-bar payments-filter-bar">
        <div className="search-wrapper">
          <Icon className={`ti ${searchInput ? 'ti-close' : 'ti-search'}`} onClick={() => setSearchInput('')} />
          <input type="text" className="search-input" placeholder="Search by instructor, UTR, reference, or payout #..." value={searchInput} maxLength={80} onChange={(e) => setSearchInput(e.target.value)} />
        </div>
        <label className="rf-toggle"><input type="checkbox" checked={mine} onChange={(e) => { setMine(e.target.checked); setCurrentPage(1); }} /> Initiated by me</label>
      </div>

      {!isLoading && loadError ? (
        <div className="empty-state" role="alert">
          <Icon className="ti ti-alert" />
          <h4>Could Not Load Payout Requests</h4>
          <p>{loadError}</p>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={reload}><Icon className="ti ti-reload" /> Retry</button>
        </div>
      ) : null}

      {!loadError && (firstLoad || rows.length > 0) ? (
        <div className="students-table-container">
          <table className={`students-table ${firstLoad ? 'thead-loading' : ''} ${isLoading && result ? 'co-table-refreshing' : ''}`}>
            <thead>
              <tr>
                <th>Payout</th>
                <th>Instructor</th>
                <th>Bank Account</th>
                <th>Amount</th>
                <th>Initiated</th>
                <th>Status</th>
                <th className="actions-column">Actions</th>
              </tr>
            </thead>
            {firstLoad ? (
              <tbody>
                {Array.from({ length: 5 }).map((_, i) => (
                  <tr key={`skel-${i}`}>
                    {Array.from({ length: 6 }).map((__, c) => <td key={c}><div className="orders-skeleton medium"><div className="orders-skeleton-shimmer" /></div></td>)}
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
                    <tr key={request.id} data-testid={`payout-row-${request.id}`}>
                      <td>
                        <span className="order-number-link">#{request.id}</span>
                        {request.mine ? <span className="rf-mine">Mine</span> : null}
                      </td>
                      <td>
                        <div className="profile-name">{request.instructor?.name || `Instructor #${request.instructor?.id}`}</div>
                        {request.note ? <div className="profile-subtext rf-reason">{request.note}</div> : null}
                      </td>
                      <td>
                        <div>{request.bankAccount?.accountHolderName || '—'}</div>
                        <div className="profile-subtext is-mono">••••••{request.bankAccount?.accountLast4} · {request.bankAccount?.ifsc}</div>
                      </td>
                      <td>
                        <span className="order-amount">{formatMoney(request.amount, { currency: request.currency })}</span>
                        <div className="profile-subtext">{request.status === 'paid'
                          ? (request.via === 'gateway' ? `through ${request.gateway?.label}${request.gatewayMode ? ` · ${request.gatewayMode}` : ''}` : `by ${request.paymentMethod || '—'}`)
                          : (request.status === 'processing' ? `through ${request.gateway?.label}${request.gatewayMode ? ` · ${request.gatewayMode}` : ''}` : '')}</div>
                      </td>
                      <td>
                        <div>{request.requestedBy?.name || '—'}</div>
                        <div className="profile-subtext">{fmtPayoutMoment(request.requestedAt)}</div>
                      </td>
                      <td>
                        <PayoutStatusPill status={request.status} />
                        {request.decidedBy && request.status !== 'pending' ? (
                          <div className="profile-subtext">{request.status === 'revoked' ? 'by' : (request.status === 'rejected' ? 'rejected by' : 'approved by')} {request.decidedBy.name || '—'} · {fmtPayoutMoment(request.decidedAt)}</div>
                        ) : null}
                        {request.decisionNote ? <div className="profile-subtext">“{request.decisionNote}”</div> : null}
                        {request.utr || request.paymentReference ? <div className="profile-subtext is-mono">{request.utr ? `UTR ${request.utr}` : request.paymentReference}</div> : null}
                        {request.gatewayPayoutId && !request.utr ? <div className="profile-subtext is-mono">{request.gatewayPayoutId}</div> : null}
                        {request.gatewayError && (request.status === 'pending' || request.status === 'processing') ? <div className="profile-subtext" style={{ color: '#856404' }}><Icon className="ti ti-alert" /> {request.gatewayError}</div> : null}
                      </td>
                      <td className="actions-column">
                        <div className="rf-row-actions">
                          {can.approve ? <button type="button" className="legacy-btn legacy-btn-success" disabled={busy} onClick={() => setDecision({ request, action: 'approve' })}><Icon className="ti ti-check" /> Approve</button> : null}
                          {can.reject ? <button type="button" className="legacy-btn legacy-btn-default" disabled={busy} onClick={() => setDecision({ request, action: 'reject' })}><Icon className="ti ti-close" /> Reject</button> : null}
                          {can.check ? <button type="button" className="legacy-btn legacy-btn-default" disabled={busy} onClick={() => check(request)}><Icon className={`ti ti-reload${busy ? ' co-spin' : ''}`} /> {busy ? 'Asking…' : 'Check Status'}</button> : null}
                          {can.revoke ? <button type="button" className="legacy-btn legacy-btn-default" disabled={busy} onClick={() => revoke(request)}><Icon className="ti ti-back-left" /> Revoke</button> : null}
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
          <Icon className="ti ti-money" />
          <h4>No Payout Requests</h4>
          {hasFilters
            ? <p>No payouts match your search. <button type="button" onClick={() => { setSearchInput(''); setSearchQuery(''); setMine(false); }}>Clear the filters</button> to see them all.</p>
            : <p>{status ? `There are no payouts that are ${payoutStatusMeta(status).label.toLowerCase()}.` : 'No payout has been initiated yet.'} To initiate one, open <Link to="/instructor-payouts">Instructor Payouts</Link> and choose Initiate a Payout.</p>}
        </div>
      ) : null}

      {decision ? (
        <PayoutDecisionDrawer
          key={`${decision.request.id}:${decision.action}`}
          request={decision.request}
          action={decision.action}
          paymentMethods={result?.paymentMethods}
          onClose={() => setDecision(null)}
          onChanged={reload}
          onDecided={decided}
        />
      ) : null}
    </section>
  );
}
