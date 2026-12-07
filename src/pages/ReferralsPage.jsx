import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ToastRegion from '../components/ToastRegion';
import Select from '../components/Select';
import Icon from '../components/Icon';
import FilterDropdown from '../components/FilterDropdown';
import HeaderActions from '../components/HeaderActions';
import { confirmDialog, promptDialog } from '../components/DialogHost';
import {
  PayRewardDrawer, ReferralStatusPill, ReferredByDrawer, RewardRulesDrawer, fmtReferralMoment, ruleInWords,
} from '../components/ReferralPanels';
import { apiError } from '../lib/api';
import { currencySymbol, exportMoneyNote, formatMoney, paiseToRupeesNumber } from '../lib/money';
import { formatInstitute, instituteToday, timeZoneLabel } from '../lib/instituteTime';
import { formatPhone, phonePayload } from '../lib/phone';
import {
  REFERRAL_STATUSES, REFERRER_TYPES, cancelReferral, deleteReferral, exportReferrals, listReferrals, listReferrers, referralCodeFor, referralStatusMeta,
  referrerTypeLabel, refreshReferralStatuses, reopenReferral, rewardTypeLabel, rewardsOwed,
} from '../lib/referralsApi';
import { downloadXlsx } from '../lib/xlsxExport';
import './OrdersPage.css';
import '../components/RefundPanels.css';
import '../components/ScholarshipPanels.css';
import '../components/sectionTabs.css';

// Commerce → Referrals (crispr-api /api/admin/referrals): who referred which
// lead, what became of each referral, and the rewards owed. The status of a
// referral is worked out by the API from what the referred student paid and
// kept. A reward is recorded here as given; nothing is sent.

const VIEWS = [
  { value: 'referrals', label: 'Referrals', icon: 'ti-share' },
  { value: 'owed', label: 'Rewards Owed', icon: 'ti-gift' },
  { value: 'referrers', label: 'Referrers', icon: 'ti-trophy' },
];
const STATUS_TABS = [{ value: '', label: 'All' }, ...REFERRAL_STATUSES.map((status) => ({ value: status, label: referralStatusMeta(status).label }))];
const TYPE_OPTIONS = [{ value: '', label: 'All Referrers' }, ...REFERRER_TYPES];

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

function paymentLine(payment) {
  if (!payment) return '';
  const how = payment.type === 'cash' ? (payment.modeLabel || payment.mode || 'Cash') : rewardTypeLabel(payment.type);
  return `${how}${payment.reference ? ` · ${payment.reference}` : ''}${payment.paidOn ? ` · ${payment.paidOn}` : ''}`;
}

export default function ReferralsPage() {
  const [view, setView] = useState('referrals');
  const [status, setStatus] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [referrerType, setReferrerType] = useState('');
  const [referrer, setReferrer] = useState(null); // { key, name }: one referrer's referrals
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  const [result, setResult] = useState(null);
  const [owed, setOwed] = useState(null);
  const [referrers, setReferrers] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  const [recording, setRecording] = useState(null); // { lead, referral } | {}
  const [paying, setPaying] = useState(null);
  const [showRules, setShowRules] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [openKebabId, setOpenKebabId] = useState(null);
  const [kebabPlace, setKebabPlace] = useState(null); // where the open row menu sits in the window
  const [refreshing, setRefreshing] = useState(false);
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
    const closeMenus = (event) => {
      if (!event.target.closest?.('.kebab-menu-container')) setOpenKebabId(null);
    };
    // The row menu is placed in the window, so it is closed when what is under it moves.
    const closeOnMove = () => setOpenKebabId(null);
    document.addEventListener('click', closeMenus);
    window.addEventListener('scroll', closeOnMove, true);
    window.addEventListener('resize', closeOnMove);
    return () => {
      document.removeEventListener('click', closeMenus);
      window.removeEventListener('scroll', closeOnMove, true);
      window.removeEventListener('resize', closeOnMove);
    };
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearchQuery(searchInput.trim());
      setCurrentPage(1);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const datesValid = !from || !to || from <= to;
  const filters = useMemo(() => ({ q: searchQuery, referrerType, referrerKey: referrer?.key || '', from, to }), [searchQuery, referrerType, referrer, from, to]);

  // The list is always loaded: it carries the counts, the rules and what the viewer may do.
  useEffect(() => {
    if (!datesValid) return undefined;
    const controller = new AbortController();
    setIsLoading(true);
    setLoadError('');
    listReferrals({ ...filters, status, page: currentPage, perPage: pageSize }, { signal: controller.signal })
      .then((data) => {
        setResult(data);
        if (data.rows.length === 0 && data.total > 0 && currentPage > data.lastPage) setCurrentPage(data.lastPage);
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setResult(null);
        setLoadError(apiError(error, 'Could not load the referrals.').message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });
    return () => controller.abort();
  }, [filters, status, currentPage, pageSize, reloadKey, datesValid]);

  useEffect(() => {
    const controller = new AbortController();
    rewardsOwed({ signal: controller.signal }).then(setOwed).catch(() => { if (!controller.signal.aborted) setOwed(null); });
    listReferrers({ signal: controller.signal }).then(setReferrers).catch(() => { if (!controller.signal.aborted) setReferrers(null); });
    return () => controller.abort();
  }, [reloadKey]);

  const reload = () => setReloadKey((key) => key + 1);

  async function refresh() {
    if (refreshing) return;
    setRefreshing(true);
    try {
      const outcome = await refreshReferralStatuses();
      showToast('success', 'Statuses Refreshed', outcome.changed > 0 ? `${outcome.changed} of ${outcome.checked} open referral${outcome.checked === 1 ? '' : 's'} changed.` : `${outcome.checked} open referral${outcome.checked === 1 ? ' is' : 's are'} up to date.`);
    } catch (error) {
      showToast('error', 'Could Not Refresh', apiError(error, 'Could not work out the statuses.').message);
    } finally {
      setRefreshing(false);
      reload();
    }
  }

  async function cancel(referral) {
    const reason = (await promptDialog({
      title: 'Cancel This Referral?',
      icon: 'ti-close',
      message: `No reward will be owed to ${referral.referrer.name} for referring ${referral.lead.name}. It can be opened again later.`,
      label: 'Reason for cancelling',
      confirmLabel: 'Cancel Referral',
    }))?.trim();
    if (reason === undefined) return;
    if (reason.length < 3) { showToast('error', 'Reason Needed', 'Say why the referral is cancelled, in a few words.'); return; }
    setBusyId(referral.id);
    try {
      await cancelReferral(referral.id, reason);
      showToast('success', 'Referral Cancelled', `${referral.lead.name} · referred by ${referral.referrer.name}`);
    } catch (error) {
      showToast('error', 'Could Not Cancel', apiError(error, 'Could not cancel the referral.').message);
    } finally {
      setBusyId(null);
      reload();
    }
  }

  async function reopen(referral) {
    setBusyId(referral.id);
    try {
      const updated = await reopenReferral(referral.id);
      if (updated.status === 'cancelled') showToast('info', 'Still Cancelled', updated.cancelReason || 'The referral was cancelled again when its status was worked out.');
      else showToast('success', 'Referral Opened Again', `It is now ${referralStatusMeta(updated.status).label.toLowerCase()}.`);
    } catch (error) {
      showToast('error', 'Could Not Reopen', apiError(error, 'Could not open the referral again.').message);
    } finally {
      setBusyId(null);
      reload();
    }
  }

  async function remove(referral) {
    const ok = await confirmDialog({
      title: 'Remove this referral?',
      message: `The record that ${referral.referrer.name} referred ${referral.lead.name} is removed, as if it was never entered. To keep the record and owe no reward, cancel it instead.`,
      confirmLabel: 'Remove Referral',
      danger: true,
    });
    if (!ok) return;
    setBusyId(referral.id);
    try {
      await deleteReferral(referral.id);
      showToast('success', 'Referral Removed', `${referral.lead.name} · referred by ${referral.referrer.name}`);
    } catch (error) {
      showToast('error', 'Could Not Remove', apiError(error, 'Could not remove the referral.').message);
    } finally {
      setBusyId(null);
      reload();
    }
  }

  async function giveCode(entry) {
    try {
      const made = await referralCodeFor({ referrerType: entry.referrer.type, referrerRefId: entry.referrer.refId, referrerName: entry.referrer.name, ...(entry.referrer.mobile ? phonePayload(entry.referrer.countryCode, entry.referrer.mobile, 'referrerMobile') : {}) });
      showToast('success', 'Referral Code', `${entry.referrer.name}: ${made.code}`);
      reload();
    } catch (error) {
      showToast('error', 'Could Not Make A Code', apiError(error, 'Could not make the referral code.').message);
    }
  }

  async function exportExcel() {
    if (exporting) return;
    setExporting(true);
    try {
      const rows = await exportReferrals({ ...filters, status });
      const money = (minor, currency) => paiseToRupeesNumber(minor, { currency });
      const sym = currencySymbol();
      const narrowed = [
        status ? `Status: ${referralStatusMeta(status).label}` : 'Every status',
        referrerType ? `Referrer: ${referrerTypeLabel(referrerType)}` : null,
        referrer ? `Referred by ${referrer.name}` : null,
        from || to ? `Referred ${from || 'the start'} to ${to || 'today'}` : null,
        searchQuery ? `Search: ${searchQuery}` : null,
      ].filter(Boolean);
      const sheet = [
        ['Referrals'],
        [narrowed.join(' | ')],
        [`${exportMoneyNote()} ${exportStamp()}`],
        [],
        ['Referral', 'Lead', 'Lead phone', 'Student', 'Course', 'Referrer', 'Referrer type', 'Referrer mobile', 'Code', 'Status', `Paid by the student (${sym})`, `Reward (${sym})`, 'Referred on', 'Joined on', 'Eligible on', 'Reward given as', 'Mode', 'Reference', 'Given on', 'Given by', 'Cancel reason', 'Note'],
        ...rows.map((row) => [
          row.id, row.lead.name, formatPhone(row.lead, 'phone'), row.student?.name || '', row.course?.title || '', row.referrer.name, referrerTypeLabel(row.referrer.type), formatPhone(row.referrer), row.referralCode || '',
          referralStatusMeta(row.status).label, money(row.paidByReferred, row.currency), money(row.rewardAmount, row.currency), fmtReferralMoment(row.referredAt), row.joinedAt ? fmtReferralMoment(row.joinedAt) : '', row.eligibleAt ? fmtReferralMoment(row.eligibleAt) : '',
          row.payment ? rewardTypeLabel(row.payment.type) : '', row.payment?.modeLabel || '', row.payment?.reference || '', row.payment?.paidOn || '', row.payment?.paidBy?.name || '', row.cancelReason || '', row.note || '',
        ]),
      ];
      const owedSheet = [
        ['Rewards owed'],
        [`${exportMoneyNote()} ${exportStamp()}`],
        [],
        ['Referrer', 'Type', 'Mobile', 'Referrals owed', `Owed (${sym})`],
        ...(owed?.referrers || []).map((group) => [group.referrer.name, referrerTypeLabel(group.referrer.type), formatPhone(group.referrer), group.count, money(group.amount, group.currency)]),
        [`Total (${owed?.count || 0})`, '', '', owed?.count || 0, money(owed?.amount || 0, owed?.currency)],
      ];
      const boardSheet = [
        ['Referrers'],
        [`${exportMoneyNote()} ${exportStamp()}`],
        [],
        ['Rank', 'Referrer', 'Type', 'Mobile', 'Code', 'Referred', 'Joined', 'Rewards owed', 'Rewards paid', `Owed (${sym})`, `Paid (${sym})`],
        ...(referrers || []).map((entry) => [entry.rank, entry.referrer.name, referrerTypeLabel(entry.referrer.type), formatPhone(entry.referrer), entry.code || '', entry.referred, entry.joined, entry.eligible, entry.paid, money(entry.owedAmount, entry.currency), money(entry.paidAmount, entry.currency)]),
      ];
      downloadXlsx(`referrals-${instituteToday()}.xlsx`, {
        sheets: [
          { sheetName: 'Referrals', rows: sheet, boldRows: [0, 4] },
          { sheetName: 'Rewards owed', rows: owedSheet, boldRows: [0, 3, owedSheet.length - 1] },
          { sheetName: 'Referrers', rows: boardSheet, boldRows: [0, 3] },
        ],
      });
      showToast('success', 'Excel File Ready', `${rows.length} referral${rows.length === 1 ? '' : 's'} exported.`);
    } catch (error) {
      showToast('error', 'Could Not Export', apiError(error, 'Could not export the referrals.').message);
    } finally {
      setExporting(false);
    }
  }

  function clearFilters() {
    setSearchInput(''); setSearchQuery(''); setReferrerType(''); setReferrer(null); setFrom(''); setTo(''); setCurrentPage(1);
  }

  const rows = result?.rows || [];
  const total = result?.total || 0;
  const counts = result?.counts || {};
  const viewer = result?.viewer || { canManage: false, canPay: false };
  const rules = result?.rules || null;
  const totalPages = Math.max(1, result?.lastPage || 1);
  const start = total === 0 ? 0 : (currentPage - 1) * pageSize;
  const firstLoad = isLoading && !result;
  const allCount = REFERRAL_STATUSES.reduce((sum, key) => sum + (Number(counts[key]) || 0), 0);
  const hasFilters = Boolean(searchQuery || referrerType || referrer || from || to);
  const page = (setter) => (value) => { setter(value); setCurrentPage(1); };

  function rowActions(referral) {
    const busy = busyId === referral.id;
    const can = referral.can || {};
    const pick = (run) => () => { setOpenKebabId(null); run(); };
    const pay = viewer.canPay && can.pay;
    const manage = viewer.canManage && (can.edit || can.cancel || can.reopen || can.delete);
    if (!pay && !manage) return <span className="rf-readonly">—</span>;
    return (
      <div className="kebab-menu-container">
        <button type="button" className="kebab-button" disabled={busy} aria-label={`Actions for the referral of ${referral.lead.name}`} aria-haspopup="menu" aria-expanded={openKebabId === referral.id} onClick={(event) => {
          event.stopPropagation();
          const box = event.currentTarget.getBoundingClientRect();
          const up = window.innerHeight - box.bottom < 220 && box.top > 220;
          setKebabPlace({ right: Math.max(8, window.innerWidth - box.right), ...(up ? { bottom: window.innerHeight - box.top + 6 } : { top: box.bottom + 6 }) });
          setOpenKebabId((current) => (current === referral.id ? null : referral.id));
        }}>
          <Icon className="ti ti-more-alt" />
        </button>
        <div className={`kebab-dropdown ${openKebabId === referral.id ? 'active' : ''}`} role="menu" style={openKebabId === referral.id && kebabPlace ? { position: 'fixed', top: 'auto', ...kebabPlace } : undefined}>
          {pay ? <button type="button" role="menuitem" className="kebab-dropdown-item enable-action" onClick={pick(() => setPaying(referral))} data-testid={`referral-pay-${referral.id}`}><Icon className="ti ti-gift" /> Mark Reward Paid</button> : null}
          {manage && can.edit ? <button type="button" role="menuitem" className="kebab-dropdown-item" onClick={pick(() => setRecording({ lead: { id: referral.lead.id, name: referral.lead.name, phone: referral.lead.phone, countryCode: referral.lead.countryCode }, referral }))}><Icon className="ti ti-pencil" /> Change</button> : null}
          {manage && can.cancel ? <button type="button" role="menuitem" className="kebab-dropdown-item" onClick={pick(() => cancel(referral))}><Icon className="ti ti-close" /> Cancel</button> : null}
          {manage && can.reopen ? <button type="button" role="menuitem" className="kebab-dropdown-item" onClick={pick(() => reopen(referral))}><Icon className="ti ti-reload" /> Reopen</button> : null}
          {manage && can.delete ? <button type="button" role="menuitem" className="kebab-dropdown-item danger-action" onClick={pick(() => remove(referral))}><Icon className="ti ti-trash" /> Remove</button> : null}
        </div>
      </div>
    );
  }

  return (
    <section className="orders-page refunds-page sch-page data-table-page">
      <ToastRegion toasts={toasts} onDismiss={(id) => setToasts((current) => current.filter((t) => t.id !== id))} />

      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="ti ti-share" /></span>
          <div>
            <h2>Referrals</h2>
            <p>Who referred whom, what became of each referral, and the rewards owed for them.</p>
          </div>
        </div>
        <HeaderActions
          actions={[
            viewer.canManage && { key: 'record', icon: 'ti-plus', label: <span data-testid="referral-record-open">Record Referral</span>, note: 'Who referred a lead', onSelect: () => setRecording({}) },
            { key: 'rules', icon: 'ti-settings', label: <span data-testid="referral-rules-open">Reward Rules</span>, note: 'The reward and when it is earned', disabled: !rules, onSelect: () => setShowRules(true) },
            viewer.canManage && { key: 'refresh', icon: 'ti-reload', label: <span data-testid="referral-refresh">{refreshing ? 'Working…' : 'Refresh Statuses'}</span>, note: 'Work out every open referral again', disabled: refreshing, onSelect: refresh },
            { key: 'export', icon: 'ti-download', label: <span data-testid="referral-export">{exporting ? 'Exporting…' : 'Export Excel'}</span>, note: 'Referrals, rewards owed and referrers', disabled: exporting || !result, onSelect: exportExcel },
          ]}
        />
      </div>

      {rules ? (
        <p className="rf-note sch-rules" data-testid="referral-rules-banner">
          <Icon className="ti ti-info-alt" />
          <span>
            {rules.rewardAmount > 0 || rules.courseRewards.length > 0
              ? <>A referral earns <strong>{formatMoney(rules.rewardAmount, { currency: rules.currency })}</strong>{rules.courseRewards.length > 0 ? ` (a different amount for ${rules.courseRewards.length} course${rules.courseRewards.length === 1 ? '' : 's'})` : ''} once {ruleInWords(rules)}. </>
              : <>No reward amount is set yet, so a successful referral is owed {formatMoney(0, { currency: rules.currency })}. Set it under Reward Rules. </>}
            A refund to the referred student moves the referral back by itself.
          </span>
        </p>
      ) : null}

      <div className="section-tabs" role="tablist" aria-label="Referrals view">
        {VIEWS.map((entry) => (
          <button key={entry.value} type="button" role="tab" aria-selected={view === entry.value} className={view === entry.value ? 'is-on' : ''} onClick={() => setView(entry.value)} data-testid={`referral-view-${entry.value}`}>
            <Icon className={`ti ${entry.icon}`} /> {entry.label}
            {entry.value === 'owed' && owed ? <span>{formatMoney(owed.amount, { currency: owed.currency })}</span> : null}
            {entry.value === 'referrers' && referrers ? <span>{referrers.length}</span> : null}
            {entry.value === 'referrals' && result ? <span>{allCount}</span> : null}
          </button>
        ))}
      </div>

      {view === 'referrals' ? (
        <>
          <div className="rf-tabs" role="tablist" aria-label="Referral status">
            {STATUS_TABS.map((tab) => (
              <button key={tab.value || 'all'} type="button" role="tab" aria-selected={status === tab.value} className={`rf-tab ${status === tab.value ? 'is-on' : ''}`} onClick={() => { setStatus(tab.value); setCurrentPage(1); }} data-testid={`referral-tab-${tab.value || 'all'}`}>
                {tab.label} <span>{result ? (tab.value ? (Number(counts[tab.value]) || 0) : allCount) : '…'}</span>
              </button>
            ))}
          </div>

          <div className="filter-bar payments-filter-bar">
            <div className="search-wrapper">
              <Icon className={`ti ${searchInput ? 'ti-close' : 'ti-search'}`} onClick={() => setSearchInput('')} />
              <input type="text" className="search-input" placeholder="Search by lead, referrer, phone, or referral code..." value={searchInput} maxLength={80} onChange={(e) => setSearchInput(e.target.value)} />
            </div>
            <FilterDropdown label="All Referrers" value={referrerType} options={TYPE_OPTIONS} onChange={page(setReferrerType)} />
            <label className="co-date-filter">From
              <input type="date" value={from} max={to || undefined} onChange={(event) => page(setFrom)(event.target.value)} aria-label="Referred from" />
            </label>
            <label className="co-date-filter">To
              <input type="date" value={to} min={from || undefined} onChange={(event) => page(setTo)(event.target.value)} aria-label="Referred until" />
            </label>
            {referrer ? <span className="rf-mine" data-testid="referral-referrer-chip">Referred by {referrer.name}</span> : null}
            {hasFilters ? <button type="button" className="payments-clear-btn" onClick={clearFilters}><Icon className="ti ti-close" /> Clear</button> : null}
          </div>

          {!datesValid ? (
            <div className="empty-state" role="alert"><Icon className="ti ti-calendar" /><h4>Check The Dates</h4><p>The From date is after the To date.</p></div>
          ) : null}

          {datesValid && !isLoading && loadError ? (
            <div className="empty-state" role="alert">
              <Icon className="ti ti-alert" />
              <h4>Could Not Load Referrals</h4>
              <p>{loadError}</p>
              <button type="button" className="legacy-btn legacy-btn-default" onClick={reload}><Icon className="ti ti-reload" /> Retry</button>
            </div>
          ) : null}

          {datesValid && !loadError && (firstLoad || rows.length > 0) ? (
            <div className="students-table-container">
              <table className={`students-table ${firstLoad ? 'thead-loading' : ''} ${isLoading && result ? 'co-table-refreshing' : ''}`}>
                <thead>
                  <tr>
                    <th>Lead Referred</th>
                    <th>Referred By</th>
                    <th>Joined</th>
                    <th>Paid By Them</th>
                    <th>Reward</th>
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
                    {rows.map((referral) => (
                      <tr key={referral.id} className={openKebabId === referral.id ? 'row-active-menu' : ''} data-testid={`referral-row-${referral.id}`}>
                        <td className="sch-col-person">
                          <div className="profile-name" title={referral.lead.name}>{referral.lead.name}</div>
                          <div className="profile-subtext">{formatPhone(referral.lead, 'phone')}{referral.lead.status ? ` · ${referral.lead.status}` : ''}{referral.lead.deleted ? ' · lead removed' : ''}</div>
                          <div className="profile-subtext">Referred {fmtReferralMoment(referral.referredAt)}{referral.referralCode ? <> · <span className="sch-code">{referral.referralCode}</span></> : null}</div>
                        </td>
                        <td className="sch-col-person">
                          <div className="profile-name" title={referral.referrer.name}>{referral.referrer.name}</div>
                          <div className="profile-subtext"><span className="sch-type-tag">{referrerTypeLabel(referral.referrer.type)}</span>{referral.referrer.mobile ? ` ${formatPhone(referral.referrer)}` : ''}</div>
                        </td>
                        <td className="sch-col-person">
                          {referral.joinedAt ? (
                            <>
                              <div className="sch-ellipsis" title={referral.student?.name || undefined}>{referral.student?.name || 'Joined'}</div>
                              <div className="profile-subtext" title={referral.course?.title || ''}>{referral.course?.title || ''}</div>
                              <div className="profile-subtext">{fmtReferralMoment(referral.joinedAt)}</div>
                            </>
                          ) : <span className="profile-subtext">Not yet</span>}
                        </td>
                        <td><span className="order-amount">{referral.joinedAt ? formatMoney(referral.paidByReferred, { currency: referral.currency }) : '—'}</span></td>
                        <td className="sch-col-wrap">
                          <span className="order-amount">{referral.rewardAmount > 0 || referral.status === 'eligible' ? formatMoney(referral.rewardAmount, { currency: referral.currency }) : '—'}</span>
                          {referral.payment ? <div className="profile-subtext" title={paymentLine(referral.payment)}>{paymentLine(referral.payment)}</div> : null}
                          {referral.payment?.paidBy?.name ? <div className="profile-subtext" title={referral.payment.paidBy.name}>by {referral.payment.paidBy.name}</div> : null}
                        </td>
                        <td className="sch-col-status">
                          <ReferralStatusPill status={referral.status} />
                          {referral.status === 'eligible' && referral.eligibleAt ? <div className="profile-subtext">since {fmtReferralMoment(referral.eligibleAt)}</div> : null}
                          {referral.status === 'cancelled' && referral.cancelReason ? <div className="profile-subtext">“{referral.cancelReason}”</div> : null}
                          {referral.note ? <div className="profile-subtext">{referral.note}</div> : null}
                        </td>
                        <td className={`actions-column ${openKebabId === referral.id ? 'cell-active-menu' : ''}`}>{rowActions(referral)}</td>
                      </tr>
                    ))}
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
              <Icon className="ti ti-share" />
              <h4>No Referrals</h4>
              {hasFilters
                ? <p>No referrals match these filters. <button type="button" onClick={clearFilters}>Clear the filters</button> to see them all.</p>
                : <p>{status ? `There are no referrals that are ${referralStatusMeta(status).label.toLowerCase()}.` : 'No referral has been recorded yet.'}{viewer.canManage ? ' Use Record Referral, or the Referred By button on a lead.' : ''}</p>}
            </div>
          ) : null}
        </>
      ) : null}

      {view === 'owed' ? (
        <div data-testid="referral-owed">
          {!owed ? <p className="field-static-label">Loading the rewards owed…</p> : null}
          {owed && owed.referrers.length === 0 ? (
            <div className="empty-state"><Icon className="ti ti-gift" /><h4>No Rewards Owed</h4><p>Every reward that became due has been given, or no referral is successful yet.</p></div>
          ) : null}
          {owed && owed.referrers.length > 0 ? (
            <>
              <p className="rf-note is-good rf-banner" data-testid="referral-owed-total"><Icon className="ti ti-gift" /> <span><strong>{formatMoney(owed.amount, { currency: owed.currency })}</strong> is owed for {owed.count} referral{owed.count === 1 ? '' : 's'}, to {owed.referrers.length} referrer{owed.referrers.length === 1 ? '' : 's'}.</span></p>
              {owed.referrers.map((group) => (
                <div key={group.referrer.key} className="sch-owed-group" data-testid="referral-owed-group">
                  <div className="sch-owed-head">
                    <strong>{group.referrer.name}</strong>
                    <span className="sch-type-tag">{referrerTypeLabel(group.referrer.type)}</span>
                    {group.referrer.mobile ? <small>{formatPhone(group.referrer)}</small> : null}
                    <small>{group.count} referral{group.count === 1 ? '' : 's'}</small>
                    <span className="sch-owed-sum">{formatMoney(group.amount, { currency: group.currency })}</span>
                  </div>
                  <div className="sch-owed-scroll">
                  <table className="sch-mini-table">
                    <thead><tr><th>Referred</th><th>Course</th><th className="is-num">They paid</th><th>Owed since</th><th className="is-num">Reward</th><th /></tr></thead>
                    <tbody>
                      {group.referrals.map((referral) => (
                        <tr key={referral.id}>
                          <td>{referral.lead.name}<small>{formatPhone(referral.lead, 'phone')}</small></td>
                          <td>{referral.course?.title || '—'}</td>
                          <td className="is-num">{formatMoney(referral.paidByReferred, { currency: referral.currency })}</td>
                          <td>{fmtReferralMoment(referral.eligibleAt)}</td>
                          <td className="is-num"><strong>{formatMoney(referral.rewardAmount, { currency: referral.currency })}</strong></td>
                          <td className="is-num">
                            {viewer.canPay && referral.can?.pay ? <button type="button" className="legacy-btn legacy-btn-success" onClick={() => setPaying(referral)} data-testid={`referral-owed-pay-${referral.id}`}><Icon className="ti ti-gift" /> Mark Reward Paid</button> : null}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  </div>
                </div>
              ))}
            </>
          ) : null}
        </div>
      ) : null}

      {view === 'referrers' ? (
        <div data-testid="referral-referrers">
          {!referrers ? <p className="field-static-label">Loading the referrers…</p> : null}
          {referrers && referrers.length === 0 ? (
            <div className="empty-state"><Icon className="ti ti-trophy" /><h4>No Referrers Yet</h4><p>People who refer a lead are listed here, the one with the most students joined first.</p></div>
          ) : null}
          {referrers && referrers.length > 0 ? (
            <div className="students-table-container">
              <table className="students-table">
                <thead>
                  <tr><th>Rank</th><th>Referrer</th><th>Code</th><th>Referred</th><th>Joined</th><th>Owed</th><th>Paid</th><th>Last Referral</th><th className="actions-column">Actions</th></tr>
                </thead>
                <tbody>
                  {referrers.map((entry) => (
                    <tr key={entry.referrer.key} data-testid="referrer-row">
                      <td><span className={`sch-rank${entry.rank <= 3 && entry.joined > 0 ? ' is-top' : ''}`}>{entry.rank}</span></td>
                      <td>
                        <div className="profile-name">{entry.referrer.name}</div>
                        <div className="profile-subtext"><span className="sch-type-tag">{referrerTypeLabel(entry.referrer.type)}</span>{entry.referrer.mobile ? ` ${formatPhone(entry.referrer)}` : ''}</div>
                      </td>
                      <td>{entry.code ? <span className="sch-code">{entry.code}</span> : (viewer.canManage ? <button type="button" className="sch-link" onClick={() => giveCode(entry)}>Give a code</button> : '—')}</td>
                      <td>{entry.referred}{entry.cancelled > 0 ? <div className="profile-subtext">{entry.cancelled} cancelled</div> : null}</td>
                      <td>{entry.joined}</td>
                      <td><span className="order-amount">{formatMoney(entry.owedAmount, { currency: entry.currency })}</span>{entry.eligible > 0 ? <div className="profile-subtext">{entry.eligible} referral{entry.eligible === 1 ? '' : 's'}</div> : null}</td>
                      <td><span className="order-amount">{formatMoney(entry.paidAmount, { currency: entry.currency })}</span>{entry.paid > 0 ? <div className="profile-subtext">{entry.paid} referral{entry.paid === 1 ? '' : 's'}</div> : null}</td>
                      <td>{entry.lastReferredAt ? fmtReferralMoment(entry.lastReferredAt) : '—'}</td>
                      <td className="actions-column">
                        <div className="rf-row-actions">
                          <button type="button" className="legacy-btn legacy-btn-default" onClick={() => { setReferrer({ key: entry.referrer.key, name: entry.referrer.name }); setStatus(''); setCurrentPage(1); setView('referrals'); }}><Icon className="ti ti-list" /> Their Referrals</button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>
      ) : null}

      {recording ? (
        <ReferredByDrawer
          key={recording.referral?.id || 'new'}
          lead={recording.lead}
          referral={recording.referral}
          onClose={() => setRecording(null)}
          onSaved={(saved) => {
            setRecording(null);
            showToast('success', 'Referral Saved', `${saved.lead.name} was referred by ${saved.referrer.name}. It is ${referralStatusMeta(saved.status).label.toLowerCase()}.`);
            reload();
          }}
        />
      ) : null}

      {paying ? (
        <PayRewardDrawer
          key={paying.id}
          referral={paying}
          paymentModes={result?.paymentModes || []}
          rules={rules}
          onClose={() => setPaying(null)}
          onChanged={reload}
          onPaid={(updated) => {
            setPaying(null);
            showToast('success', 'Reward Recorded', `${formatMoney(updated.rewardAmount, { currency: updated.currency })} to ${updated.referrer.name} · ${paymentLine(updated.payment)}`);
            reload();
          }}
        />
      ) : null}

      {showRules ? (
        <RewardRulesDrawer rules={rules} onClose={() => setShowRules(false)}
          onSaved={() => { setShowRules(false); showToast('success', 'Reward Rules Saved', 'Open referrals are worked out again with the new rules.'); if (viewer.canManage) refresh(); else reload(); }} />
      ) : null}
    </section>
  );
}
