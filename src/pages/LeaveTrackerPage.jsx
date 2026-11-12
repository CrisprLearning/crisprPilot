import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiError } from '../lib/api';
import { decideLeaveRequest, listLeaveRequests, NOTE_MAX } from '../lib/leaveRequestsApi';
import { PERMS } from '../lib/permissions';
import { usePermission } from '../lib/userStore';
import Avatar from '../components/Avatar';
import FilterDropdown from '../components/FilterDropdown';
import Icon from '../components/Icon';
import ToastRegion from '../components/ToastRegion';
import './LeaveTrackerPage.css';

// Hostel leave requests, styled after the Hostel tab of the staff mobile app
// (features/students/presentation/student_view/hostel_tab.dart): KPI tiles,
// tinted icon rows, status chips and a detail sheet. The behaviour follows the
// legacy leave-requests.html.

const STATUS_OPTIONS = [
  { value: 'pending', label: 'Pending', icon: 'ti-time' },
  { value: 'approved', label: 'Approved', icon: 'ti-check' },
  { value: 'rejected', label: 'Rejected', icon: 'ti-close' },
  { value: 'cancelled', label: 'Cancelled', icon: 'ti-na' },
  { value: 'all', label: 'All', icon: 'ti-layers' },
];

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const NO_HOSTEL = 'Hostel not on record';

// 'YYYY-MM-DDTHH:MM' -> '5 Oct'
function shortDate(value) {
  const parts = String(value || '').slice(0, 10).split('-');
  if (parts.length !== 3) return '—';
  return `${Number(parts[2])} ${MONTHS[Number(parts[1]) - 1]}`;
}

// 'YYYY-MM-DDTHH:MM' -> '4:30 PM'
function shortTime(value) {
  const match = /T(\d{2}):(\d{2})/.exec(value || '');
  if (!match) return '';
  const hour = Number(match[1]);
  return `${hour % 12 || 12}:${match[2]} ${hour < 12 ? 'AM' : 'PM'}`;
}

// 'YYYY-MM-DDTHH:MM' -> '5 Oct, 4:30 PM'
function dayStamp(value) {
  return value ? [shortDate(value), shortTime(value)].filter(Boolean).join(', ') : '—';
}

// Epoch seconds -> '5 Oct, 4:30 PM'
function epochStamp(seconds) {
  if (!seconds) return '—';
  const date = new Date(seconds * 1000);
  const minutes = String(date.getMinutes()).padStart(2, '0');
  const hour = date.getHours();
  return `${date.getDate()} ${MONTHS[date.getMonth()]}, ${hour % 12 || 12}:${minutes} ${hour < 12 ? 'AM' : 'PM'}`;
}

function daysLabel(days) {
  return `${days} ${days === 1 ? 'day' : 'days'}`;
}

function capitalize(value) {
  return value ? value[0].toUpperCase() + value.slice(1) : value;
}

function whereTo(request) {
  return request.goingTo === 'Other' && request.destination ? request.destination : request.goingTo;
}

function hostelName(request) {
  return request.hostel?.name || NO_HOSTEL;
}

function searchText(request) {
  return [
    request.student?.name, request.student?.id, request.parent?.name, request.parent?.mobile, hostelName(request), `L-${request.id}`,
  ].join(' ').toLowerCase();
}

// A pending leave whose out date has already passed needs attention first.
function outPassed(request, today) {
  return request.status === 'pending' && !!request.outAt && request.outAt.slice(0, 10) < today;
}

function StatusChip({ status }) {
  return <span className={`lv-chip lv-chip-${status}`}>{capitalize(status)}</span>;
}

function InfoRow({ icon, label, children }) {
  return (
    <div className="lv-info-row">
      <span className="lv-icon-tile"><Icon className={`ti ${icon}`} /></span>
      <span className="lv-info-label">{label}</span>
      <span className="lv-info-value">{children || '—'}</span>
    </div>
  );
}

function Phone({ number }) {
  return number ? <a href={`tel:${number}`}>{number}</a> : null;
}

export default function LeaveTrackerPage() {
  const { can } = usePermission();
  const canDecide = can(PERMS.RESIDENCES_STUDENTS_EDIT);

  const [requests, setRequests] = useState([]);
  const [today, setToday] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [statusFilter, setStatusFilter] = useState('pending');
  const [hostelFilter, setHostelFilter] = useState('');
  const [search, setSearch] = useState('');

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

  const loadRequests = useCallback(async () => {
    loadIdRef.current += 1;
    const loadId = loadIdRef.current;
    setIsLoading(true);
    setLoadError('');
    try {
      const data = await listLeaveRequests();
      if (loadId !== loadIdRef.current) return;
      setRequests(data.requests);
      setToday(data.today);
    } catch (error) {
      if (loadId !== loadIdRef.current) return;
      const { message } = apiError(error, 'Could not load leave requests.');
      setRequests([]);
      setLoadError(message);
      showToast('error', 'Could not load leave requests', message);
    } finally {
      if (loadId === loadIdRef.current) setIsLoading(false);
    }
  }, [showToast]);

  useEffect(() => { loadRequests(); }, [loadRequests]);

  const hostelOptions = useMemo(() => {
    const names = [...new Set(requests.map(hostelName))].sort();
    return [{ value: '', label: 'All hostels' }, ...names.map((name) => ({ value: name, label: name }))];
  }, [requests]);

  // Hostel and search scope the counts; the status filter only narrows the list.
  const scoped = useMemo(() => {
    const query = search.trim().toLowerCase();
    return requests.filter((request) => {
      if (hostelFilter && hostelName(request) !== hostelFilter) return false;
      return !query || searchText(request).includes(query);
    });
  }, [requests, hostelFilter, search]);

  const counts = useMemo(() => {
    const next = { all: scoped.length, pending: 0, approved: 0, rejected: 0, cancelled: 0 };
    scoped.forEach((request) => { next[request.status] = (next[request.status] || 0) + 1; });
    return next;
  }, [scoped]);

  const visible = useMemo(
    () => scoped.filter((request) => statusFilter === 'all' || request.status === statusFilter),
    [scoped, statusFilter],
  );

  const detail = useMemo(() => requests.find((request) => request.id === detailId) || null, [requests, detailId]);

  const openDetail = (request, type) => {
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

  const clearFilters = () => {
    setStatusFilter('all');
    setHostelFilter('');
    setSearch('');
  };

  function reportOutcome(request, whatsapp, hostelWhatsapp) {
    const notified = [];
    if (whatsapp.sent) notified.push('parent');
    hostelWhatsapp.forEach((entry) => { if (entry.sent) notified.push(entry.role); });
    showToast(
      'success',
      request.status === 'approved' ? 'Leave approved' : 'Leave rejected',
      `${request.student.name} · ${shortDate(request.outAt)} to ${shortDate(request.inAt)}${notified.length ? ` · WhatsApp sent to ${notified.join(', ')}` : ''}`,
    );

    // The decision is saved either way; flag each failed WhatsApp so that person can be called.
    if (!whatsapp.sent) {
      showToast(
        'error',
        'Parent not notified on WhatsApp',
        `${whatsapp.error || 'Message could not be sent'}${request.parent?.mobile ? `. Please inform the parent on ${request.parent.mobile}.` : '.'}`,
        12000,
      );
    }
    hostelWhatsapp.forEach((entry) => {
      if (entry.sent) return;
      showToast(
        'error',
        `${entry.role === 'warden' ? 'Warden' : 'Hostel provider'} not notified on WhatsApp`,
        `${entry.error || 'Message could not be sent'}${entry.to ? `. Please inform them on ${entry.to.slice(-10)}.` : '.'}`,
        12000,
      );
    });
  }

  async function submitDecision(event) {
    event.preventDefault();
    const note = (decision.note || '').trim();
    if (decision.type === 'rejected' && !note) {
      setDecisionError('Reason for rejection is required. The parent will see it.');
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
    } finally {
      setIsDeciding(false);
    }
  }

  const isPendingView = statusFilter === 'pending' && !search.trim() && !hostelFilter;

  return (
    <section className="leave-tracker-page data-table-page">
      <ToastRegion toasts={toasts} onDismiss={(id) => setToasts((current) => current.filter((toast) => toast.id !== id))} />

      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="ti ti-calendar" /></span>
          <div>
            <h2>Leave Tracker</h2>
            <p>Review the leave requests parents of hostellers raise from the Hero&apos;s Portal, then approve or reject them.</p>
          </div>
        </div>
        <button type="button" className="lv-refresh" onClick={loadRequests} disabled={isLoading}>
          <Icon className="ti ti-reload" /> Refresh
        </button>
      </div>

      {isLoading && (
        <div className="lv-card" aria-busy="true">
          {Array.from({ length: 6 }, (_, index) => (
            <div className="lv-row lv-row-skeleton" key={index}>
              <div className="batch-skeleton long" />
              <div className="batch-skeleton medium" />
              <div className="batch-skeleton short" />
            </div>
          ))}
        </div>
      )}

      {!isLoading && loadError && (
        <div className="empty-state">
          <Icon className="ti ti-alert" />
          <h3>Could not load leave requests</h3>
          <p>{loadError}</p>
          <button type="button" className="lv-refresh" onClick={loadRequests}><Icon className="ti ti-reload" /> Retry</button>
        </div>
      )}

      {!isLoading && !loadError && requests.length === 0 && (
        <div className="empty-state">
          <Icon className="ti ti-calendar" />
          <h3>No Leave Requests Yet</h3>
          <p>Leave requests raised by parents from the Hero&apos;s Portal will show up here.</p>
        </div>
      )}

      {!isLoading && !loadError && requests.length > 0 && (
        <>
          <div className="lv-kpis">
            {STATUS_OPTIONS.map((option) => (
              <button
                type="button"
                key={option.value}
                className={`lv-kpi lv-kpi-${option.value} ${statusFilter === option.value ? 'selected' : ''}`}
                aria-pressed={statusFilter === option.value}
                onClick={() => setStatusFilter(option.value)}
              >
                <span className="lv-kpi-head">
                  {option.label}
                  <Icon className={`ti ${option.icon}`} />
                </span>
                <span className="lv-kpi-value">{counts[option.value] || 0}</span>
              </button>
            ))}
          </div>

          <div className="filter-bar">
            <div className="search-wrapper">
              <Icon className={`ti ${search ? 'ti-close' : 'ti-search'}`} onClick={() => setSearch('')} aria-hidden="true" />
              <input
                type="text"
                className="search-input"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search student, parent, mobile or ID"
              />
            </div>
            <FilterDropdown
              label="All hostels"
              ariaLabel="Filter by hostel"
              value={hostelFilter}
              options={hostelOptions}
              onChange={setHostelFilter}
            />
          </div>

          {visible.length === 0 ? (
            <div className="empty-state">
              <Icon className={`ti ${isPendingView ? 'ti-check-box' : 'ti-filter'}`} />
              <h3>{isPendingView ? 'All caught up. No pending leave requests.' : 'No leave requests match these filters'}</h3>
              <button type="button" className="lv-refresh" onClick={clearFilters}>Show all requests</button>
            </div>
          ) : (
            <div className="lv-card">
              {visible.map((request) => (
                <div
                  key={request.id}
                  className="lv-row"
                  role="button"
                  tabIndex={0}
                  onClick={() => openDetail(request)}
                  onKeyDown={(event) => {
                    if (event.target === event.currentTarget && event.key === 'Enter') openDetail(request);
                  }}
                >
                  <div className="lv-row-student">
                    <Avatar name={request.student?.name} className="lv-avatar" />
                    <div className="lv-row-text">
                      <div className="lv-row-title">{request.student?.name}</div>
                      <div className="lv-row-sub">
                        {hostelName(request)}{request.hostel?.roomNumber ? ` · Room ${request.hostel.roomNumber}` : ''}
                      </div>
                    </div>
                  </div>
                  <div className="lv-row-text">
                    <div className="lv-row-title">{shortDate(request.outAt)} → {shortDate(request.inAt)}</div>
                    <div className="lv-row-sub">{daysLabel(request.days)} · {request.reason} · {whereTo(request)}</div>
                    {outPassed(request, today) && <div className="lv-warn">Out date passed</div>}
                  </div>
                  <div className="lv-row-text lv-row-parent">
                    <div>{request.parent?.name || 'Parent'}{request.parent?.relation ? ` · ${request.parent.relation}` : ''}</div>
                    <div className="lv-row-sub">{request.parent?.mobile}</div>
                  </div>
                  <div className="lv-row-end">
                    {request.status === 'pending' && canDecide ? (
                      <>
                        <button
                          type="button"
                          className="lv-btn lv-btn-reject"
                          onClick={(event) => { event.stopPropagation(); openDetail(request, 'rejected'); }}
                        >
                          Reject
                        </button>
                        <button
                          type="button"
                          className="lv-btn lv-btn-approve"
                          onClick={(event) => { event.stopPropagation(); openDetail(request, 'approved'); }}
                        >
                          Approve
                        </button>
                      </>
                    ) : (
                      <StatusChip status={request.status} />
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {detail && (
        <div className="lv-sheet-backdrop" onClick={closeDetail}>
          <div className="lv-sheet" role="dialog" aria-modal="true" aria-label="Leave request" onClick={(event) => event.stopPropagation()}>
            <div className="lv-sheet-handle" />
            <div className="lv-sheet-head">
              <div>
                <h3>Leave request</h3>
                <div className="lv-row-sub">L-{detail.id} · Requested {epochStamp(detail.requestedOn)}</div>
              </div>
              <button type="button" className="lv-sheet-close" aria-label="Close" onClick={closeDetail}>
                <Icon className="ti ti-close" />
              </button>
            </div>

            <div className="lv-sheet-body">
              <div className="lv-sheet-student">
                <Avatar name={detail.student?.name} className="lv-avatar" />
                <div className="lv-row-text">
                  <div className="lv-row-title">{detail.student?.name}</div>
                  <div className="lv-row-sub">ID {detail.student?.id}</div>
                </div>
                <StatusChip status={detail.status} />
              </div>

              {outPassed(detail, today) && <div className="lv-warn lv-warn-block">The out date has already passed.</div>}

              <InfoRow icon="ti-export" label="Out">{dayStamp(detail.outAt)}</InfoRow>
              <InfoRow icon="ti-import" label="Back in">{dayStamp(detail.inAt)}</InfoRow>
              <InfoRow icon="ti-calendar" label="Days">{String(detail.days)}</InfoRow>
              <InfoRow icon="ti-info-alt" label="Reason">{detail.reason}</InfoRow>
              <InfoRow icon="ti-location-pin" label="Going to">{whereTo(detail)}</InfoRow>
              <InfoRow icon="ti-direction" label="Mode">{detail.mode}</InfoRow>
              {detail.remarks && <InfoRow icon="ti-comment-alt" label="Remarks">{detail.remarks}</InfoRow>}

              <h4 className="lv-section">Parent</h4>
              <InfoRow icon="ti-user" label="Name">
                {detail.parent?.name}{detail.parent?.relation ? ` · ${detail.parent.relation}` : ''}
              </InfoRow>
              <InfoRow icon="ti-mobile" label="Mobile"><Phone number={detail.parent?.mobile} /></InfoRow>

              <h4 className="lv-section">Hostel</h4>
              <InfoRow icon="ti-home" label="Hostel">{hostelName(detail)}</InfoRow>
              <InfoRow icon="ti-layers" label="Room">
                {[detail.hostel?.roomNumber, detail.hostel?.roomType].filter(Boolean).join(' · ')}
              </InfoRow>
              <InfoRow icon="ti-id-badge" label="Warden">
                {detail.hostel?.wardenName}
                {detail.hostel?.wardenName && detail.hostel?.wardenContact ? ' · ' : ''}
                <Phone number={detail.hostel?.wardenContact} />
              </InfoRow>
              <InfoRow icon="ti-bell" label="Hostel notified">
                {detail.notifiedOn ? epochStamp(detail.notifiedOn) : 'Not sent'}
              </InfoRow>

              {detail.status !== 'pending' && (
                <div className={`lv-decided lv-decided-${detail.status}`}>
                  <strong>{capitalize(detail.status)}</strong>
                  {detail.decidedOn ? ` on ${epochStamp(detail.decidedOn)}` : ''}
                  {detail.decidedBy ? ` by ${detail.decidedBy}` : ''}
                  {detail.decisionNote && (
                    <div className="lv-decided-note">
                      {detail.status === 'rejected' ? 'Reason: ' : ''}{detail.decisionNote}
                    </div>
                  )}
                </div>
              )}
            </div>

            {detail.status === 'pending' && canDecide && (
              <div className="lv-sheet-foot">
                {!decision ? (
                  <div className="lv-decide-actions">
                    <button type="button" className="lv-btn lv-btn-reject" onClick={() => setDecision({ type: 'rejected', note: '' })}>Reject</button>
                    <button type="button" className="lv-btn lv-btn-approve" onClick={() => setDecision({ type: 'approved', note: '' })}>Approve</button>
                  </div>
                ) : (
                  <form onSubmit={submitDecision} noValidate>
                    <label className="lv-note-label" htmlFor="lv-note">
                      {decision.type === 'rejected' ? <>Reason for rejection <span className="req">*</span></> : 'Note to parent (optional)'}
                    </label>
                    <textarea
                      id="lv-note"
                      ref={noteRef}
                      className={`lv-note ${decisionError ? 'has-error' : ''}`}
                      maxLength={NOTE_MAX}
                      value={decision.note}
                      onChange={(event) => {
                        setDecision((current) => ({ ...current, note: event.target.value }));
                        setDecisionError('');
                      }}
                      placeholder={decision.type === 'rejected' ? 'Tell the parent why the leave cannot be granted' : "e.g. Collect the student from the warden's office"}
                    />
                    {decisionError ? (
                      <div className="lv-note-error">{decisionError}</div>
                    ) : (
                      <div className="lv-row-sub">
                        {decision.type === 'rejected'
                          ? 'Sent to the parent on WhatsApp and shown in the Hero\'s Portal'
                          : 'Shown to the parent in the Hero\'s Portal. The WhatsApp message gives the leave reason.'}
                        {` · ${(decision.note || '').length}/${NOTE_MAX}`}
                      </div>
                    )}
                    <div className="lv-decide-actions">
                      <button type="button" className="lv-btn lv-btn-quiet" disabled={isDeciding} onClick={() => { setDecision(null); setDecisionError(''); }}>Back</button>
                      <button type="submit" className={`lv-btn ${decision.type === 'rejected' ? 'lv-btn-reject-solid' : 'lv-btn-approve'}`} disabled={isDeciding}>
                        {isDeciding ? 'Saving…' : decision.type === 'rejected' ? 'Reject leave' : 'Approve leave'}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
