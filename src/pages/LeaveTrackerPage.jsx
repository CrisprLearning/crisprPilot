import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiError } from '../lib/api';
import {
  decideLeaveRequest, getLeaveOccupancy, listLeaveRequests, NOTE_MAX, RANGE_MAX_DAYS,
} from '../lib/leaveRequestsApi';
import { PERMS } from '../lib/permissions';
import { usePermission } from '../lib/userStore';
import { brandName, useSettings } from '../lib/settingsStore';
import FilterDropdown from '../components/FilterDropdown';
import HeaderActions from '../components/HeaderActions';
import Icon from '../components/Icon';
import Select from '../components/Select';
import ToastRegion from '../components/ToastRegion';
import { instituteToday } from '../lib/instituteTime';
import { formatPhone, telHref } from '../lib/phone';
import './LeaveTrackerPage.css';

// Residences → Leave Tracker: hostel leave parents raise from the parents
// portal for students staying in one of the residences (not academic leave). The
// admin approves or rejects it with the curfew overlap in view; the Day by Day
// view shows how many students each residence has in on each night. Laid out
// like the other console list pages: count tabs, filter bar, table, drawer.

const STATUS_TABS = [
  { value: 'pending', label: 'Pending', icon: 'ti-time' },
  { value: 'approved', label: 'Approved', icon: 'ti-check' },
  { value: 'rejected', label: 'Rejected', icon: 'ti-close' },
  { value: 'cancelled', label: 'Cancelled', icon: 'ti-na' },
  { value: 'all', label: 'All', icon: 'ti-layout-list' },
];

const STATUS_PILL = { pending: 'status-pending', approved: 'status-success', rejected: 'status-danger', cancelled: 'status-disabled' };
const PAGE_SIZE_OPTIONS = [10, 20, 50, 100];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const NO_RESIDENCE = 'Residence not on record';
const ROLE_LABEL = { warden: 'Warden', owner: 'Property owner', provider: 'Property owner' };

// ── dates ('YYYY-MM-DD' strings, calendar days on the institute's calendar) ──

function addDays(date, days) {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

function daysBetween(from, to) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);
}

function monthEnd(date) {
  const [y, m] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

// 'YYYY-MM-DD[THH:MM]' -> '5 Oct'
function shortDate(value) {
  const parts = String(value || '').slice(0, 10).split('-');
  if (parts.length !== 3) return '—';
  return `${Number(parts[2])} ${MONTHS[Number(parts[1]) - 1]}`;
}

function weekday(date) {
  const [y, m, d] = date.split('-').map(Number);
  return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}

// 'YYYY-MM-DDTHH:MM' -> '4:30 PM'
function shortTime(value) {
  const match = /T(\d{2}):(\d{2})/.exec(value || '');
  if (!match) return '';
  const hour = Number(match[1]);
  return `${hour % 12 || 12}:${match[2]} ${hour < 12 ? 'AM' : 'PM'}`;
}

function dayStamp(value) {
  return value ? [shortDate(value), shortTime(value)].filter(Boolean).join(', ') : '—';
}

function capitalize(value) {
  return value ? value[0].toUpperCase() + value.slice(1) : value;
}

function whereTo(request) {
  return request.goingTo === 'Other' && request.destination ? request.destination : request.goingTo;
}

function residenceName(request) {
  return request.residence?.name || NO_RESIDENCE;
}

function withWhom(request) {
  if (request.companion?.name) {
    return `${request.companion.name}${request.companion.relation ? ` (${request.companion.relation})` : ''}`;
  }
  return request.mode || '—';
}

function searchText(request) {
  return [
    request.student?.name, request.student?.id, request.parent?.name, request.parent?.mobile, formatPhone(request.parent), residenceName(request),
    request.code, request.companion?.name, request.companion?.mobile, formatPhone(request.companion), request.reason,
  ].join(' ').toLowerCase();
}

// A pending leave whose check-out date has already passed needs attention first.
function outPassed(request, today) {
  return request.status === 'pending' && !!request.outAt && request.outAt.slice(0, 10) < today;
}

function pageNumbers(current, total) {
  const start = Math.max(1, Math.min(current - 2, total - 4));
  return Array.from({ length: Math.min(5, total) }, (_, index) => start + index);
}

function StatusPill({ status }) {
  return <span className={`status-pill ${STATUS_PILL[status] || 'status-info'}`}>{capitalize(status)}</span>;
}

// Curfew Overlap / No Overlap; a dash when the residence has no curfew set.
function CurfewPill({ overlap }) {
  if (overlap === null || overlap === undefined) return <span className="lt-muted" title="No curfew set for this residence">—</span>;
  return overlap
    ? <span className="lt-curfew is-overlap"><Icon className="ti ti-alert" /> Curfew Overlap</span>
    : <span className="lt-curfew is-clear"><Icon className="ti ti-check" /> No Overlap</span>;
}

function InfoItem({ icon, label, value, full }) {
  return (
    <div className={`rd-info-item ${full ? 'rd-info-full' : ''}`}>
      <span className="rd-info-icon"><Icon className={`ti ${icon}`} /></span>
      <div className="rd-info-text">
        <small>{label}</small>
        <div className="rd-info-value">{value || '—'}</div>
      </div>
    </div>
  );
}

// A number with its country code beside it on `row` (`mobile` + `countryCode`, `wardenContact` + `wardenContactCountryCode`).
function Phone({ row, field = 'mobile' }) {
  const text = formatPhone(row, field);
  return text ? <a href={telHref(row, field)}>{text}</a> : null;
}

function Pagination({ page, pageSize, total, onPage, onPageSize, noun }) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const start = total ? (page - 1) * pageSize + 1 : 0;
  const end = Math.min(total, page * pageSize);
  return (
    <div className="pagination-container">
      <div className="pagination-info">
        <span>Showing {start} to {end} of {total} {noun}</span>
        <Select className="page-size-select" value={pageSize} onChange={(event) => onPageSize(Number(event.target.value))}>
          {PAGE_SIZE_OPTIONS.map((n) => <option key={n} value={n}>Show {n}</option>)}
        </Select>
      </div>
      <div className="pagination-controls">
        <button type="button" className="pagination-btn" disabled={page === 1} onClick={() => onPage(page - 1)}>
          <Icon className="ti ti-angle-left" /> Previous
        </button>
        {pageNumbers(page, totalPages).map((p) => (
          <button key={p} type="button" className={`pagination-btn ${page === p ? 'active' : ''}`} onClick={() => onPage(p)}>{p}</button>
        ))}
        <button type="button" className="pagination-btn" disabled={page === totalPages} onClick={() => onPage(page + 1)}>
          Next <Icon className="ti ti-angle-right" />
        </button>
      </div>
    </div>
  );
}

function SkeletonRows({ columns, rows = 6 }) {
  return Array.from({ length: rows }, (_, index) => (
    <tr key={index} aria-hidden="true">
      {Array.from({ length: columns }, (__, cell) => (
        <td key={cell}><div className={`table-skeleton ${cell === 0 ? 'long' : cell % 2 ? 'medium' : 'short'}`} /></td>
      ))}
    </tr>
  ));
}

export default function LeaveTrackerPage() {
  const { can } = usePermission();
  // A class teacher (hostelLeave.own.manage) sees and decides the leave of their
  // own class only, and has no day-by-day view of the residences.
  const canDecide = can(PERMS.RESIDENCES_STUDENTS_EDIT) || can(PERMS.HOSTEL_LEAVE_OWN_MANAGE);
  const canSeeResidences = can(PERMS.RESIDENCES_VIEW);
  const brand = brandName(useSettings()); // the brand name set under Settings

  const [view, setView] = useState('requests'); // 'requests' | 'occupancy'
  const [requests, setRequests] = useState([]);
  const [residences, setResidences] = useState([]);
  const [today, setToday] = useState(instituteToday());
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [statusFilter, setStatusFilter] = useState('pending');
  const [residenceFilter, setResidenceFilter] = useState('');
  const [search, setSearch] = useState('');
  const [range, setRange] = useState({ from: '', to: '' }); // narrows the requests list
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [activeKebabId, setActiveKebabId] = useState(null);

  const [detailId, setDetailId] = useState(null);
  const [decision, setDecision] = useState(null); // { type: 'approved' | 'rejected', note }
  const [decisionError, setDecisionError] = useState('');
  const [isDeciding, setIsDeciding] = useState(false);
  const noteRef = useRef(null);

  const [toasts, setToasts] = useState([]);
  const toastIdRef = useRef(0);
  const loadIdRef = useRef(0);

  const showToast = useCallback((type, title, message, duration = 4500) => {
    toastIdRef.current += 1;
    const id = toastIdRef.current;
    setToasts((current) => [...current, { id, type, title, message }]);
    window.setTimeout(() => {
      setToasts((current) => current.filter((toast) => toast.id !== id));
    }, duration);
  }, []);

  const rangeError = range.from && range.to && range.to < range.from ? 'The end date is before the start date.' : '';

  const loadRequests = useCallback(async () => {
    loadIdRef.current += 1;
    const loadId = loadIdRef.current;
    setIsLoading(true);
    setLoadError('');
    try {
      const data = await listLeaveRequests({ residenceId: residenceFilter, from: range.from, to: range.to });
      if (loadId !== loadIdRef.current) return;
      setRequests(data.requests);
      setResidences(data.residences);
      if (data.today) setToday(data.today);
    } catch (error) {
      if (loadId !== loadIdRef.current) return;
      const { message } = apiError(error, 'Could not load leave requests.');
      setRequests([]);
      setLoadError(message);
      showToast('error', 'Could not load leave requests', message);
    } finally {
      if (loadId === loadIdRef.current) setIsLoading(false);
    }
  }, [residenceFilter, range.from, range.to, showToast]);

  useEffect(() => {
    if (!rangeError) loadRequests();
  }, [loadRequests, rangeError]);

  useEffect(() => { setPage(1); }, [statusFilter, residenceFilter, search, range.from, range.to, pageSize]);

  // A click anywhere outside a row menu closes it.
  useEffect(() => {
    if (activeKebabId === null) return undefined;
    const close = (event) => { if (!event.target.closest?.('.kebab-menu-container')) setActiveKebabId(null); };
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, [activeKebabId]);

  const residenceOptions = useMemo(
    () => [{ value: '', label: 'All residences' }, ...residences.map((r) => ({ value: String(r.id), label: r.name }))],
    [residences],
  );
  const selectedResidence = residences.find((r) => String(r.id) === residenceFilter) || null;

  // Residence, dates and search scope the counts; the status tabs only narrow the list.
  const scoped = useMemo(() => {
    const query = search.trim().toLowerCase();
    return query ? requests.filter((request) => searchText(request).includes(query)) : requests;
  }, [requests, search]);

  const counts = useMemo(() => {
    const next = { all: scoped.length, pending: 0, approved: 0, rejected: 0, cancelled: 0 };
    scoped.forEach((request) => { next[request.status] = (next[request.status] || 0) + 1; });
    return next;
  }, [scoped]);

  const visible = useMemo(
    () => scoped.filter((request) => statusFilter === 'all' || request.status === statusFilter),
    [scoped, statusFilter],
  );
  const totalPages = Math.max(1, Math.ceil(visible.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageRows = visible.slice((safePage - 1) * pageSize, safePage * pageSize);

  const detail = useMemo(() => requests.find((request) => request.id === detailId) || null, [requests, detailId]);

  const openDetail = (request, type) => {
    setActiveKebabId(null);
    setDetailId(request.id);
    setDecision(type ? { type, note: '' } : null);
    setDecisionError('');
  };

  const closeDetail = useCallback(() => {
    if (isDeciding) return;
    setDetailId(null);
    setDecision(null);
    setDecisionError('');
  }, [isDeciding]);

  useEffect(() => {
    if (detailId === null) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape') closeDetail();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [detailId, closeDetail]);

  const decisionType = decision?.type;
  useEffect(() => {
    if (decisionType === 'rejected') noteRef.current?.focus();
  }, [decisionType]);

  const isFiltered = !!(search.trim() || residenceFilter || range.from || range.to);
  const clearFilters = () => {
    setResidenceFilter('');
    setSearch('');
    setRange({ from: '', to: '' });
  };

  function reportOutcome(request, whatsapp, hostelWhatsapp) {
    const notified = [];
    // The decision goes to the parent who raised the request; the primary contact only when the request has no parent on it.
    const primary = whatsapp.recipient === 'primary_contact';
    if (whatsapp.sent) notified.push(primary && whatsapp.parentName ? `${whatsapp.parentName} (primary contact)` : 'parent');
    hostelWhatsapp.forEach((entry) => { if (entry.sent) notified.push((ROLE_LABEL[entry.role] || entry.role).toLowerCase()); });
    showToast(
      'success',
      request.status === 'approved' ? 'Leave approved' : 'Leave rejected',
      `${request.student.name} · ${shortDate(request.outAt)} to ${shortDate(request.inAt)}${notified.length ? ` · WhatsApp sent to ${notified.join(', ')}` : ''}`,
    );

    // The decision is saved either way; flag each failed WhatsApp so that person can be called.
    if (!whatsapp.sent) {
      showToast(
        'error',
        primary ? `Primary contact${whatsapp.parentName ? ` (${whatsapp.parentName})` : ''} not notified on WhatsApp` : 'Parent not notified on WhatsApp',
        `${whatsapp.error || 'Message could not be sent'}${request.parent?.mobile ? `. Please inform the parent on ${formatPhone(request.parent)}.` : '.'}`,
        12000,
      );
    }
    hostelWhatsapp.forEach((entry) => {
      if (entry.sent) return;
      showToast(
        'error',
        `${ROLE_LABEL[entry.role] || 'Hostel'} not notified on WhatsApp`,
        `${entry.error || 'Message could not be sent'}${entry.to ? `. Please inform them on ${entry.mobile ? formatPhone(entry) : `+${entry.to}`}.` : '.'}`,
        12000,
      );
    });
  }

  async function submitDecision(event) {
    event.preventDefault();
    const note = (decision.note || '').trim();
    if (decision.type === 'rejected' && !note) {
      setDecisionError('A reason for rejection is required. The parent will see it.');
      noteRef.current?.focus();
      return;
    }
    if (note.length > NOTE_MAX) {
      setDecisionError(`Keep it within ${NOTE_MAX} characters.`);
      return;
    }
    setDecisionError('');

    setIsDeciding(true);
    try {
      const { request, whatsapp, hostelWhatsapp } = await decideLeaveRequest(detail.id, decision.type, note);
      const updated = { ...detail, ...request };
      setRequests((current) => current.map((row) => (row.id === updated.id ? updated : row)));
      reportOutcome(updated, whatsapp, hostelWhatsapp);
      setDetailId(null);
      setDecision(null);
    } catch (error) {
      const { message } = apiError(error, 'Could not update the leave request.');
      setDecisionError(message);
      showToast('error', 'Could not update leave request', message);
      // Someone else may have decided it meanwhile.
      if (error?.response?.status === 409) loadRequests();
    } finally {
      setIsDeciding(false);
    }
  }

  const isPendingView = statusFilter === 'pending' && !isFiltered;
  const COLUMNS = 7;

  return (
    <section className="leave-tracker-page data-table-page">
      <ToastRegion toasts={toasts} onDismiss={(id) => setToasts((current) => current.filter((toast) => toast.id !== id))} />

      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className={`ti ${view === 'requests' ? 'ti-calendar' : 'ti-bar-chart'}`} /></span>
          <div>
            <h2>{view === 'requests' ? 'Leave Tracker' : 'Leave Tracker · Day by Day'}</h2>
            <p>
              {view === 'requests'
                ? (canSeeResidences
                  ? `Hostel leave for students staying in ${brand} residences (not academic leave). Approve or reject what parents ask for.`
                  : 'Hostel leave the parents of your class have asked for (not academic leave). Approve it, or reject it with a reason the parent will see.')
                : 'How many students each residence has in on each night, and who is away.'}
            </p>
          </div>
        </div>
        <HeaderActions
          actions={view === 'requests' ? [
            canSeeResidences && { key: 'occupancy', icon: 'ti-bar-chart', label: 'Day by Day', note: 'Who is in each residence, night by night', onSelect: () => setView('occupancy') },
          ] : [
            { key: 'requests', icon: 'ti-email', label: `Leave Requests${counts.pending ? ` (${counts.pending} pending)` : ''}`, onSelect: () => setView('requests') },
          ]}
        />
      </div>

      {view === 'occupancy' ? (
        <OccupancyView
          residences={residences}
          residenceFilter={residenceFilter}
          residenceOptions={residenceOptions}
          onResidenceChange={setResidenceFilter}
          today={today}
          onOpenLeave={(id) => {
            const match = requests.find((request) => request.id === id);
            if (match) openDetail(match);
          }}
          showToast={showToast}
        />
      ) : (
        <>
          <div className="lt-tabs" role="tablist" aria-label="Leave status">
            {STATUS_TABS.map((tab) => (
              <button
                key={tab.value}
                type="button"
                role="tab"
                aria-selected={statusFilter === tab.value}
                className={`lt-tab is-${tab.value} ${statusFilter === tab.value ? 'active' : ''}`}
                onClick={() => setStatusFilter(tab.value)}
              >
                <Icon className={`ti ${tab.icon}`} />
                <span className="lt-tab-label">{tab.label}</span>
                <span className="lt-tab-count">{isLoading && !requests.length ? '…' : counts[tab.value] || 0}</span>
              </button>
            ))}
          </div>

          <div className="filter-bar lt-filter-bar">
            <div className="search-wrapper">
              <Icon className={`ti ${search ? 'ti-close' : 'ti-search'}`} onClick={() => setSearch('')} aria-hidden="true" />
              <input
                type="text"
                className="search-input"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search student, parent, mobile, companion or L-ID..."
              />
            </div>
            <FilterDropdown
              label="All residences"
              ariaLabel="Filter by residence"
              value={residenceFilter}
              options={residenceOptions}
              onChange={setResidenceFilter}
            />
            <label className={`lt-date ${rangeError ? 'has-error' : ''}`}>
              <span>From</span>
              <input
                type="date"
                value={range.from}
                onChange={(event) => {
                  // A From later than To moves To along with it, so the range never runs backwards.
                  const from = event.target.value;
                  setRange((current) => ({ from, to: current.to && from && current.to < from ? from : current.to }));
                }}
              />
            </label>
            <label className={`lt-date ${rangeError ? 'has-error' : ''}`}>
              <span>To</span>
              <input type="date" value={range.to} min={range.from || undefined} onChange={(event) => setRange((current) => ({ ...current, to: event.target.value }))} />
            </label>
            {isFiltered && (
              <button type="button" className="filter-clear-btn" onClick={clearFilters}><Icon className="ti ti-close" /> Clear</button>
            )}
          </div>
          {rangeError && <div className="lt-note is-error"><Icon className="ti ti-alert" /> {rangeError}</div>}
          {selectedResidence && (
            <div className="lt-note">
              <Icon className="ti ti-time" />
              {selectedResidence.curfew
                ? <span>Curfew at {selectedResidence.name}: <strong>{selectedResidence.curfew.label}</strong></span>
                : <span>No curfew set for {selectedResidence.name}. Set it under Residences to flag curfew overlaps.</span>}
            </div>
          )}

          {rangeError ? null : !isLoading && loadError ? (
            <div className="empty-state" role="alert">
              <Icon className="ti ti-alert" />
              <h3>Could not load leave requests</h3>
              <p>{loadError}</p>
              <button type="button" className="legacy-btn legacy-btn-default" onClick={loadRequests}><Icon className="ti ti-reload" /> Retry</button>
            </div>
          ) : (
            <div className="students-table-container">
              <table className="students-table lt-table">
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Check-out → Return</th>
                    <th>With Whom · Purpose</th>
                    <th>Curfew</th>
                    <th>Submitted By</th>
                    <th className="center-align">Status</th>
                    <th className="actions-column center-align">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {isLoading && <SkeletonRows columns={COLUMNS} />}
                  {!isLoading && pageRows.length === 0 && (
                    <tr>
                      <td colSpan={COLUMNS}>
                        <div className="empty-state lt-empty">
                          <Icon className={`ti ${isPendingView ? 'ti-check-box' : requests.length ? 'ti-filter' : 'ti-calendar'}`} />
                          <h3>
                            {isPendingView
                              ? 'All caught up. No pending leave requests.'
                              : requests.length ? 'No leave requests match these filters' : 'No Leave Requests Yet'}
                          </h3>
                          <p>{requests.length ? '' : 'Leave requests raised by parents from the parents portal will show up here.'}</p>
                          {(isFiltered || statusFilter !== 'all') && requests.length > 0 && (
                            <button type="button" className="legacy-btn legacy-btn-default" onClick={() => { clearFilters(); setStatusFilter('all'); }}>
                              Show all requests
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )}
                  {!isLoading && pageRows.map((request) => {
                    const menuOpen = activeKebabId === request.id;
                    return (
                      <tr key={request.id} className={`lt-row ${menuOpen ? 'row-active-menu' : ''}`} onClick={() => openDetail(request)}>
                        <td>
                          <button type="button" className="lt-link" onClick={(event) => { event.stopPropagation(); openDetail(request); }}>
                            {request.student?.name}
                          </button>
                          <div className="lt-sub">
                            {request.code} · {residenceName(request)}{request.residence?.house ? ` · ${request.residence.house}` : ''}
                          </div>
                        </td>
                        <td className="lt-nowrap">
                          <div>{dayStamp(request.outAt)}</div>
                          <div className="lt-sub">→ {dayStamp(request.inAt)} · {request.days} {request.days === 1 ? 'day' : 'days'}</div>
                          {outPassed(request, today) && <div className="lt-warn">Check-out date passed</div>}
                        </td>
                        <td>
                          <div>{withWhom(request)}</div>
                          <div className="lt-sub">{request.reason}{request.goingTo === 'Other' ? ` · ${whereTo(request)}` : ''}</div>
                        </td>
                        <td><CurfewPill overlap={request.curfewOverlap} /></td>
                        <td>
                          <div>{request.parent?.name || 'Parent'}{request.parent?.relation ? ` · ${request.parent.relation}` : ''}</div>
                          <div className="lt-sub">{dayStamp(request.requestedOn)}</div>
                        </td>
                        <td className="center-align"><StatusPill status={request.status} /></td>
                        <td className={`center-align ${menuOpen ? 'cell-active-menu' : ''}`} onClick={(event) => event.stopPropagation()}>
                          <div className="kebab-menu-container">
                            <button
                              type="button"
                              className="kebab-button"
                              aria-label={`Actions for ${request.code}`}
                              aria-expanded={menuOpen}
                              onClick={() => setActiveKebabId(menuOpen ? null : request.id)}
                            >
                              <Icon className="ti ti-more-alt" />
                            </button>
                            <div className={`kebab-dropdown ${menuOpen ? 'active' : ''}`}>
                              <button type="button" className="kebab-dropdown-item view-profile" onClick={() => openDetail(request)}>
                                <Icon className="ti ti-eye" />
                                <span className="item-label">View Details</span>
                              </button>
                              {request.status === 'pending' && canDecide && (
                                <>
                                  <button type="button" className="kebab-dropdown-item enable-action" onClick={() => openDetail(request, 'approved')}>
                                    <Icon className="ti ti-check" />
                                    <span className="item-label">Approve</span>
                                  </button>
                                  <button type="button" className="kebab-dropdown-item danger-action" onClick={() => openDetail(request, 'rejected')}>
                                    <Icon className="ti ti-close" />
                                    <span className="item-label">Reject</span>
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {!isLoading && visible.length > 0 && (
                <Pagination
                  page={safePage}
                  pageSize={pageSize}
                  total={visible.length}
                  onPage={setPage}
                  onPageSize={setPageSize}
                  noun="requests"
                />
              )}
            </div>
          )}
        </>
      )}

      {detail && (
        <div className="legacy-modal-backdrop active is-drawer" onClick={closeDetail}>
          <div className="legacy-modal-dialog form-modal lt-drawer" role="dialog" aria-modal="true" aria-labelledby="lt-detail-title" onClick={(event) => event.stopPropagation()}>
            <div className="legacy-modal-header">
              <h3 id="lt-detail-title"><Icon className="ti ti-calendar" /> Leave Request {detail.code}</h3>
              <button type="button" className="legacy-modal-close" aria-label="Close" onClick={closeDetail} disabled={isDeciding}>
                <Icon className="ti ti-close" />
              </button>
            </div>

            <div className="legacy-modal-body">
              <div className="lt-detail-head">
                <div>
                  <div className="lt-detail-name">{detail.student?.name}</div>
                  <div className="lt-sub">ID {detail.student?.id} · Submitted {dayStamp(detail.requestedOn)}</div>
                </div>
                <StatusPill status={detail.status} />
              </div>

              <div className={`lt-curfew-box ${detail.curfewOverlap ? 'is-overlap' : detail.curfewOverlap === false ? 'is-clear' : ''}`}>
                <Icon className={`ti ${detail.curfewOverlap ? 'ti-alert' : detail.curfewOverlap === false ? 'ti-check' : 'ti-help-alt'}`} />
                <div>
                  <strong>
                    {detail.curfewOverlap ? 'Curfew Overlap' : detail.curfewOverlap === false ? 'No Curfew Overlap' : 'Curfew not set for this residence'}
                  </strong>
                  {detail.residence?.curfew && (
                    <div>
                      Curfew at {detail.residence.name}: {detail.residence.curfew.label}.{' '}
                      {detail.curfewOverlap ? 'The student will be away during curfew hours.' : 'The student is back before curfew.'}
                    </div>
                  )}
                </div>
              </div>

              {outPassed(detail, today) && <div className="lt-note is-error"><Icon className="ti ti-alert" /> The check-out date has already passed.</div>}

              <h4 className="lt-section">Leave</h4>
              <div className="rd-info-grid">
                <InfoItem icon="ti-export" label="Check-out" value={dayStamp(detail.outAt)} />
                <InfoItem icon="ti-import" label="Return" value={dayStamp(detail.inAt)} />
                <InfoItem icon="ti-info-alt" label="Purpose" value={detail.reason} />
                <InfoItem icon="ti-calendar" label="Days" value={String(detail.days)} />
                <InfoItem icon="ti-user" label="With Whom" value={withWhom(detail)} />
                <InfoItem icon="ti-mobile" label="Their Mobile" value={<Phone row={detail.companion} />} />
                <InfoItem icon="ti-location-pin" label="Going To" value={whereTo(detail)} />
                {detail.remarks && <InfoItem icon="ti-comment-alt" label="Notes" value={detail.remarks} full />}
              </div>

              <h4 className="lt-section">Submitted By</h4>
              <div className="rd-info-grid">
                <InfoItem icon="ti-user" label="Parent" value={`${detail.parent?.name || 'Parent'}${detail.parent?.relation ? ` · ${detail.parent.relation}` : ''}`} />
                <InfoItem icon="ti-mobile" label="Mobile" value={<Phone row={detail.parent} />} />
              </div>

              <h4 className="lt-section">Residence</h4>
              <div className="rd-info-grid">
                <InfoItem icon="ti-home" label="Residence" value={`${residenceName(detail)}${detail.residence?.house ? ` · ${detail.residence.house}` : ''}`} />
                <InfoItem icon="ti-bell" label="Hostel Told" value={detail.notifiedOn ? dayStamp(detail.notifiedOn) : 'Not sent'} />
                <InfoItem
                  icon="ti-id-badge"
                  label="Warden"
                  value={detail.residence?.wardenName || detail.residence?.wardenContact
                    ? <>{detail.residence?.wardenName}{detail.residence?.wardenName && detail.residence?.wardenContact ? ' · ' : ''}<Phone row={detail.residence} field="wardenContact" /></>
                    : ''}
                />
                <InfoItem
                  icon="ti-key"
                  label="Property Owner"
                  value={detail.residence?.providerName || detail.residence?.providerContact
                    ? <>{detail.residence?.providerName}{detail.residence?.providerName && detail.residence?.providerContact ? ' · ' : ''}<Phone row={detail.residence} field="providerContact" /></>
                    : ''}
                />
              </div>

              {detail.status !== 'pending' && (
                <div className={`lt-decided is-${detail.status}`}>
                  <strong>{capitalize(detail.status)}</strong>
                  {detail.decidedOn ? ` on ${dayStamp(detail.decidedOn)}` : ''}
                  {detail.decidedBy ? ` by ${detail.decidedBy}` : ''}
                  {detail.decisionNote && <div>{detail.status === 'rejected' ? 'Reason: ' : 'Note: '}{detail.decisionNote}</div>}
                </div>
              )}

              {detail.status === 'pending' && canDecide && decision && (
                <form id="lt-decision-form" className="lt-decision" onSubmit={submitDecision} noValidate>
                  {decision.type === 'approved' && detail.curfewOverlap && (
                    <div className="lt-note is-warning"><Icon className="ti ti-alert" /> This leave overlaps curfew hours ({detail.residence?.curfew?.label}).</div>
                  )}
                  <label className="field-cell">
                    <div className={`float-field float-textarea ${decisionError ? 'has-error' : ''}`}>
                      <textarea
                        ref={noteRef}
                        className="float-control"
                        placeholder=" "
                        rows={3}
                        maxLength={NOTE_MAX}
                        value={decision.note}
                        onChange={(event) => {
                          setDecision((current) => ({ ...current, note: event.target.value }));
                          setDecisionError('');
                        }}
                      />
                      <span className="float-label">
                        {decision.type === 'rejected' ? <>Reason for Rejection <span className="req">*</span></> : 'Note to Parent (optional)'}
                      </span>
                    </div>
                    {decisionError
                      ? <span className="field-error">{decisionError}</span>
                      : (
                        <span className="lt-sub">
                          {decision.type === 'rejected'
                            ? 'Sent to the parent on WhatsApp and shown in the parents portal'
                            : 'WhatsApp goes to the parent, the warden and the property owner.'}
                          {` · ${(decision.note || '').length}/${NOTE_MAX}`}
                        </span>
                      )}
                  </label>
                </form>
              )}
            </div>

            {detail.status === 'pending' && canDecide && (
              <div className="legacy-modal-footer lt-drawer-footer">
                {!decision ? (
                  <>
                    <button type="button" className="legacy-btn legacy-btn-default" onClick={closeDetail}>Close</button>
                    <button type="button" className="legacy-btn legacy-btn-danger" onClick={() => setDecision({ type: 'rejected', note: '' })}>
                      <Icon className="ti ti-close" /> Reject
                    </button>
                    <button type="button" className="legacy-btn legacy-btn-success" onClick={() => setDecision({ type: 'approved', note: '' })}>
                      <Icon className="ti ti-check" /> Approve
                    </button>
                  </>
                ) : (
                  <>
                    <button type="button" className="legacy-btn legacy-btn-default" disabled={isDeciding} onClick={() => { setDecision(null); setDecisionError(''); }}>
                      Back
                    </button>
                    <button
                      type="submit"
                      form="lt-decision-form"
                      className={`legacy-btn ${decision.type === 'rejected' ? 'legacy-btn-danger' : 'legacy-btn-success'}`}
                      disabled={isDeciding}
                    >
                      {isDeciding ? 'Saving…' : decision.type === 'rejected' ? 'Reject Leave' : 'Approve Leave'}
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

const PRESETS = [
  { key: 'tonight', label: 'Tonight', range: (today) => [today, today] },
  { key: 'week', label: 'Next 7 days', range: (today) => [today, addDays(today, 6)] },
  { key: 'month', label: 'Rest of month', range: (today) => [today, monthEnd(today)] },
  { key: 'next30', label: 'Next 30 days', range: (today) => [today, addDays(today, 29)] },
];

// Night by night: total students, on approved leave, present, and the leave
// (approved and pending) covering each night.
function OccupancyView({ residences, residenceFilter, residenceOptions, onResidenceChange, today, onOpenLeave, showToast }) {
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(addDays(today, 6));
  const [data, setData] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(() => new Set([today]));
  const loadIdRef = useRef(0);

  const span = from && to ? daysBetween(from, to) + 1 : 0;
  const rangeError = !from || !to
    ? 'Pick a start and an end date.'
    : to < from ? 'The end date is before the start date.'
      : span > RANGE_MAX_DAYS ? `Pick a range of up to ${RANGE_MAX_DAYS} days (one month).` : '';

  const load = useCallback(async () => {
    loadIdRef.current += 1;
    const loadId = loadIdRef.current;
    setIsLoading(true);
    setError('');
    try {
      const next = await getLeaveOccupancy({ residenceId: residenceFilter, from, to });
      if (loadId !== loadIdRef.current) return;
      setData(next);
    } catch (err) {
      if (loadId !== loadIdRef.current) return;
      const { message } = apiError(err, 'Could not load the day-by-day view.');
      setError(message);
      showToast('error', 'Could not load occupancy', message);
    } finally {
      if (loadId === loadIdRef.current) setIsLoading(false);
    }
  }, [residenceFilter, from, to, showToast]);

  useEffect(() => {
    if (!rangeError) load();
  }, [load, rangeError]);

  const toggle = (date) => setOpen((current) => {
    const next = new Set(current);
    if (next.has(date)) next.delete(date); else next.add(date);
    return next;
  });

  const preset = PRESETS.find((p) => {
    const [a, b] = p.range(today);
    return a === from && b === to;
  })?.key;

  const days = data?.days || [];
  const single = residenceFilter ? residences.find((r) => String(r.id) === residenceFilter) : null;
  const tonight = days.find((day) => day.date === today) || days[0];
  const tiles = tonight ? [
    { key: 'total', label: 'Staying', icon: 'ti-home', value: tonight.total },
    { key: 'leave', label: 'On Leave', icon: 'ti-export', value: tonight.onLeave },
    { key: 'present', label: 'Present', icon: 'ti-check', value: tonight.present },
    { key: 'pending', label: 'Pending', icon: 'ti-time', value: tonight.pending },
  ] : [];

  return (
    <>
      {tonight && (
        <>
          <div className="lt-tiles-title">{tonight.date === today ? 'Tonight' : weekday(tonight.date)}, {shortDate(tonight.date)}</div>
          <div className="lt-tabs lt-tiles">
            {tiles.map((tile) => (
              <div key={tile.key} className={`lt-tab is-${tile.key} active-static`}>
                <Icon className={`ti ${tile.icon}`} />
                <span className="lt-tab-label">{tile.label}</span>
                <span className="lt-tab-count">{tile.value}</span>
              </div>
            ))}
          </div>
        </>
      )}

      <div className="filter-bar lt-filter-bar">
        <FilterDropdown
          label="All residences"
          ariaLabel="Filter by residence"
          value={residenceFilter}
          options={residenceOptions}
          onChange={onResidenceChange}
        />
        <label className={`lt-date ${rangeError && from && to ? 'has-error' : ''}`}>
          <span>From</span>
          <input
            type="date"
            value={from}
            onChange={(event) => {
              // A From later than To moves To along with it.
              const next = event.target.value;
              setFrom(next);
              if (next && to && to < next) setTo(next);
            }}
          />
        </label>
        <label className={`lt-date ${rangeError && from && to ? 'has-error' : ''}`}>
          <span>To</span>
          <input type="date" value={to} min={from || undefined} max={from ? addDays(from, RANGE_MAX_DAYS - 1) : undefined} onChange={(event) => setTo(event.target.value)} />
        </label>
        <div className="lt-presets" role="group" aria-label="Quick ranges">
          {PRESETS.map((p) => (
            <button
              type="button"
              key={p.key}
              className={`filter-toggle-btn ${preset === p.key ? 'active' : ''}`}
              onClick={() => {
                const [a, b] = p.range(today);
                setFrom(a);
                setTo(b);
              }}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>
      {rangeError && <div className="lt-note is-error"><Icon className="ti ti-alert" /> {rangeError}</div>}
      {single && (
        <div className="lt-note">
          <Icon className="ti ti-time" />
          <span>
            {single.curfew
              ? <>A student counts as on leave for a night when their approved leave overlaps the curfew ({single.curfew.label}).</>
              : <>No curfew set for {single.name}: a student counts as on leave for any day their approved leave touches.</>}
          </span>
        </div>
      )}

      {!isLoading && error ? (
        <div className="empty-state" role="alert">
          <Icon className="ti ti-alert" />
          <h3>Could not load the day-by-day view</h3>
          <p>{error}</p>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={load}><Icon className="ti ti-reload" /> Retry</button>
        </div>
      ) : (
        <div className={`students-table-container ${isLoading && data ? 'lt-refreshing' : ''}`}>
          <table className="students-table lt-occ-table">
            <thead>
              <tr>
                <th>Date</th>
                <th className="lt-num">Total</th>
                <th className="lt-num">On Leave</th>
                <th className="lt-num">Present</th>
                <th className="lt-num">Pending</th>
                <th className="lt-bar-col">In Hostel</th>
              </tr>
            </thead>
            <tbody>
              {isLoading && !data && <SkeletonRows columns={6} rows={7} />}
              {days.map((day) => {
                const isOpen = open.has(day.date);
                const canOpen = day.leaves.length > 0 || (!residenceFilter && day.residences.length > 1);
                return (
                  <React.Fragment key={day.date}>
                    <tr className={`lt-occ-day ${day.date === today ? 'is-today' : ''}`}>
                      <td>
                        <button type="button" className="lt-occ-toggle" aria-expanded={isOpen} onClick={() => toggle(day.date)} disabled={!canOpen}>
                          <Icon className={`ti ${isOpen ? 'ti-angle-down' : 'ti-angle-right'}`} />
                          {weekday(day.date)}, {shortDate(day.date)}
                          {day.date === today && <span className="status-pill status-info lt-tonight">Tonight</span>}
                        </button>
                      </td>
                      <td className="lt-num">{day.total}</td>
                      <td className={`lt-num ${day.onLeave ? 'is-leave' : ''}`}>{day.onLeave}</td>
                      <td className="lt-num is-present">{day.present}</td>
                      <td className={`lt-num ${day.pending ? 'is-pending' : ''}`}>{day.pending}</td>
                      <td className="lt-bar-col">
                        <span className="lt-bar" title={`${day.present} of ${day.total} in`}>
                          <span style={{ width: `${day.total ? (day.present / day.total) * 100 : 0}%` }} />
                        </span>
                      </td>
                    </tr>
                    {isOpen && (
                      <tr className="lt-occ-detail">
                        <td colSpan={6}>
                          {!residenceFilter && day.residences.length > 1 && (
                            <div className="lt-occ-split">
                              {day.residences.map((r) => (
                                <span key={r.residenceId}>
                                  <strong>{r.name}</strong> {r.present}/{r.total} present{r.onLeave ? ` · ${r.onLeave} on leave` : ''}{r.pending ? ` · ${r.pending} pending` : ''}
                                </span>
                              ))}
                            </div>
                          )}
                          {day.leaves.length > 0 ? (
                            <table className="lt-occ-leaves">
                              <thead>
                                <tr><th>Student</th><th>Residence</th><th>Check-out</th><th>Return</th><th>Purpose</th><th>Status</th></tr>
                              </thead>
                              <tbody>
                                {day.leaves.map((leave) => (
                                  <tr key={leave.id} onClick={() => onOpenLeave(leave.id)}>
                                    <td><span className="lt-link">{leave.student.name}</span><div className="lt-sub">{leave.code}</div></td>
                                    <td>{leave.residence.name}{leave.residence.house ? <div className="lt-sub">{leave.residence.house}</div> : null}</td>
                                    <td>{dayStamp(leave.outAt)}</td>
                                    <td>{dayStamp(leave.inAt)}</td>
                                    <td>{leave.reason}</td>
                                    <td><StatusPill status={leave.status} /></td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          ) : (
                            <div className="lt-sub">Nobody is on leave this night.</div>
                          )}
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
