import React, { useState, useRef, useEffect, useCallback } from 'react';
import FilterDropdown from '../components/FilterDropdown';
import { getToken } from '../lib/auth';
import useDebouncedValue from '../hooks/useDebouncedValue';
import {
  listMentorSessions,
  createMentorSession,
  updateMentorSession,
  cancelMentorSession,
  goLiveMentorSession,
  endMentorSession,
  mentorSessionError,
  isStreamError,
  listSessionMentors,
  listSessionBatches,
} from '../lib/mentorSessionsApi';
import Icon from '../components/Icon';
import { confirmDialog } from '../components/DialogHost';
import Select from '../components/Select';
import { formatInstitute, instituteInputToDate, timeZoneLabel, toInstituteInput } from '../lib/instituteTime';
import { openExternal } from '../lib/html';
import { useToast } from '../lib/toast';

const STATUS_LABEL = {
  scheduled: 'Scheduled',
  live: 'Live Now',
  ended: 'Ended',
  cancelled: 'Cancelled',
};

const DURATION_OPTIONS = ['30m', '45m', '1h', '1h 30m', '2h'];

// Where the standalone Audio Room app (meeting-room-app) is served. Local dev
// runs it on :5176; production is the room.crisprlearning.com custom domain.
const ROOM_APP_URL = (() => {
  const host = window.location.hostname;
  if (host === 'localhost' || host === '127.0.0.1') return 'http://localhost:5176';
  return 'https://room.crisprlearning.in';
})();

// Hand off to the room app with the session id + the admin's access token, so
// the backend can mint getstream credentials and resolve the caller's role
// (host / co-host / listener). See docs/audio-streams-contract.md §4.8.
// The token travels in the URL fragment (`#t=`), not the query string: a
// fragment is never sent to the server, so it stays out of access logs,
// proxies and Referer headers. The room app reads `#t=` (and still accepts
// the old `?t=`), so it must be deployed before this change goes live.
function openRoom(session) {
  const params = new URLSearchParams({ id: session.id });
  const token = getToken();
  const fragment = token ? `#${new URLSearchParams({ t: token }).toString()}` : '';
  window.open(`${ROOM_APP_URL}/?${params.toString()}${fragment}`, '_blank', 'noopener');
}

function durationToMinutes(label) {
  if (!label) return null;
  let total = 0;
  const h = /(\d+)\s*h/.exec(label);
  const m = /(\d+)\s*m/.exec(label);
  if (h) total += Number(h[1]) * 60;
  if (m) total += Number(m[1]);
  return total || null;
}

// An ISO time as a datetime-local input holds it: the institute's clock, to the minute.
function toLocalInput(value) {
  return value ? toInstituteInput(new Date(value)) : '';
}

// A datetime-local input's value (the institute's wall clock) as the moment it names; an invalid Date when empty.
function fromLocalInput(value) {
  return instituteInputToDate(String(value || '').slice(0, 16)) || new Date(NaN);
}

const sameIds = (a, b) => a.length === b.length && [...a].sort().join(',') === [...b].sort().join(',');

// On the institute's clock: "Dec 8, 2026, 4:30 PM".
function formatDateTime(value) {
  if (!value) return 'Instant';
  return formatInstitute(new Date(value).getTime(), { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }, 'en-US') || 'Instant';
}

function getPageNumbers(currentPage, totalPages) {
  const pages = [];
  if (totalPages <= 7) {
    for (let i = 1; i <= totalPages; i++) pages.push(i);
  } else if (currentPage <= 4) {
    for (let i = 1; i <= 5; i++) pages.push(i);
    pages.push('...');
    pages.push(totalPages);
  } else if (currentPage >= totalPages - 3) {
    pages.push(1);
    pages.push('...');
    for (let i = totalPages - 4; i <= totalPages; i++) pages.push(i);
  } else {
    pages.push(1);
    pages.push('...');
    for (let i = currentPage - 1; i <= currentPage + 1; i++) pages.push(i);
    pages.push('...');
    pages.push(totalPages);
  }
  return pages;
}

function Avatar({ name, size = 24 }) {
  return (
    <div style={{ width: size, height: size, borderRadius: '50%', background: '#005f73', color: 'white', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: size <= 24 ? '10px' : '12px', flexShrink: 0 }}>
      {(name || '??').slice(0, 2).toUpperCase()}
    </div>
  );
}

// Reusable multi-select styled as a floating-label field (matches the standard
// modal form system). Searchable dropdown + selected chips.
function MultiSelect({ label, required, placeholder, options, selectedIds, onChange, emptyHint }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const ref = useRef(null);

  useEffect(() => {
    function handler(e) {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    }
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const selectedSet = new Set(selectedIds);
  const selectedOptions = options.filter((o) => selectedSet.has(o.id));
  const filtered = options.filter(
    (o) => !selectedSet.has(o.id) && o.name.toLowerCase().includes(query.trim().toLowerCase()),
  );

  function toggle(id) {
    if (selectedSet.has(id)) onChange(selectedIds.filter((x) => x !== id));
    else onChange([...selectedIds, id]);
  }

  return (
    <label className="field-cell full-span" ref={ref} style={{ position: 'relative' }}>
      <div className="float-field float-always ms-field">
        <div className="ms-control" onClick={() => setOpen(true)}>
          {selectedOptions.map((o) => (
            <span key={o.id} className="ms-chip">
              {o.name}
              <Icon className="ti ti-close" onClick={(e) => { e.stopPropagation(); toggle(o.id); }} />
            </span>
          ))}
          <input
            placeholder={selectedOptions.length ? '' : placeholder}
            value={query}
            onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
            onFocus={() => setOpen(true)}
          />
        </div>
        <span className="float-label">{label}{required && <span className="req"> *</span>}</span>
      </div>
      {open && (
        <div className="ms-dropdown">
          {filtered.length === 0 ? (
            <div className="ms-empty">{emptyHint || 'No matches'}</div>
          ) : (
            filtered.map((o) => (
              <button
                key={o.id}
                type="button"
                className="ms-option"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => { toggle(o.id); setQuery(''); }}
              >
                <span className="ms-avatar">{(o.name || '??').slice(0, 2).toUpperCase()}</span>
                <span>{o.name}</span>
                {o.detail && <span className="ms-option-detail">{o.detail}</span>}
              </button>
            ))
          )}
        </div>
      )}
    </label>
  );
}

function KebabMenu({ session, onAction }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    function handler(event) {
      if (ref.current && !ref.current.contains(event.target)) setOpen(false);
    }
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  return (
    <div className="kebab-menu-container" ref={ref}>
      <button aria-label="Row actions" aria-haspopup="menu" type="button" className="kebab-button" onClick={(e) => { e.stopPropagation(); setOpen((v) => !v); }}>
        <Icon className="ti ti-more-alt" />
      </button>
      <div className={`kebab-dropdown${open ? ' active' : ''}`}>
        {(session.status === 'scheduled' || session.status === 'live') && (
          <button type="button" className="kebab-dropdown-item" onClick={() => { setOpen(false); onAction(session, 'join'); }}>
            <Icon className="ti ti-headphone" /> {session.status === 'live' ? 'Join Room' : 'Enter Room as Host'}
          </button>
        )}

        <button type="button" className="kebab-dropdown-item" onClick={() => { setOpen(false); onAction(session, 'participants'); }}>
          <Icon className="ti ti-users" /> View Participants
        </button>

        {/* Only a room that has not started can be edited or moved to another time. */}
        {session.status === 'scheduled' && (
          <button type="button" className="kebab-dropdown-item" onClick={() => { setOpen(false); onAction(session, 'edit'); }}>
            <Icon className="ti ti-pencil" /> Edit
          </button>
        )}

        {session.status === 'scheduled' && (
          <button type="button" className="kebab-dropdown-item" onClick={() => { setOpen(false); onAction(session, 'go-live'); }}>
            <Icon className="ti ti-microphone" /> Open Room Now
          </button>
        )}

        {(session.status === 'live' || (session.stream && session.stream.join_url)) && (
          <button type="button" className="kebab-dropdown-item" onClick={() => { setOpen(false); onAction(session, 'copy-link'); }}>
            <Icon className="ti ti-link" /> Copy Join Link
          </button>
        )}

        {session.status === 'live' && (
          <button type="button" className="kebab-dropdown-item" onClick={() => { setOpen(false); onAction(session, 'end'); }}>
            <Icon className="ti ti-player-stop" /> End Room
          </button>
        )}

        {session.status === 'ended' && session.stream?.recording_url && (
          <button type="button" className="kebab-dropdown-item" onClick={() => { setOpen(false); onAction(session, 'recording'); }}>
            <Icon className="ti ti-volume" /> Listen to Recording
          </button>
        )}

        {session.status === 'scheduled' && (
          <button type="button" className="kebab-dropdown-item danger-action" onClick={() => { setOpen(false); onAction(session, 'cancel'); }}>
            <Icon className="ti ti-close" /> Cancel Session
          </button>
        )}
      </div>
    </div>
  );
}

export default function MentorSessionsPage() {
  const showToast = useToast();
  const [sessions, setSessions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [totalSessions, setTotalSessions] = useState(0);
  const [totalPages, setTotalPages] = useState(1);

  // Reference data for the form pickers.
  const [mentorOptions, setMentorOptions] = useState([]);
  const [batchOptions, setBatchOptions] = useState([]);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const debouncedSearchQuery = useDebouncedValue(searchQuery);
  const [statusFilter, setStatusFilter] = useState('');

  // Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  // Create modal + form
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editingSession, setEditingSession] = useState(null); // the scheduled room being edited; null while scheduling a new one
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false); // set at once, so a second submit in the same instant is dropped
  const [formTitle, setFormTitle] = useState('');
  const [formBrief, setFormBrief] = useState('');
  const [formHostId, setFormHostId] = useState('');
  const [formCohostIds, setFormCohostIds] = useState([]);
  const [formIsInstant, setFormIsInstant] = useState(false);
  const [formScheduledAt, setFormScheduledAt] = useState('');
  const [formDuration, setFormDuration] = useState('1h');
  const [formRequestToJoin, setFormRequestToJoin] = useState(true);
  const [formAudienceIds, setFormAudienceIds] = useState([]);

  // Participants drawer
  const [participantsSession, setParticipantsSession] = useState(null);

  // ── Data loading ──────────────────────────────────────────────────────────
  // One server page; the API orders live rooms first, then latest scheduled.
  const requestSeqRef = useRef(0);
  const loadSessions = useCallback(async () => {
    const seq = requestSeqRef.current + 1;
    requestSeqRef.current = seq;
    setLoading(true);
    setLoadError(null);
    try {
      const res = await listMentorSessions({
        search: debouncedSearchQuery.trim() || undefined,
        status: statusFilter || undefined,
        page: currentPage,
        per_page: pageSize,
      });
      if (requestSeqRef.current !== seq) return;
      const rows = Array.isArray(res?.data) ? res.data : [];
      const total = Number(res?.meta?.total ?? rows.length);
      const pages = Math.max(1, Number(res?.meta?.totalPages ?? 1));
      setSessions(rows);
      setTotalSessions(total);
      setTotalPages(pages);
      // The last row of the last page was removed: step back to a page that exists.
      if (rows.length === 0 && total > 0 && currentPage > pages) setCurrentPage(pages);
    } catch (err) {
      if (requestSeqRef.current !== seq) return;
      const e = mentorSessionError(err);
      setSessions([]);
      setTotalSessions(0);
      setTotalPages(1);
      setLoadError(e.message);
      showToast('error', "Couldn't load mentor sessions", e.message);
    } finally {
      if (requestSeqRef.current === seq) setLoading(false);
    }
  }, [debouncedSearchQuery, statusFilter, currentPage, pageSize, showToast]);

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  // Load mentors (Host + Co-hosts) and batches (Audience) for the create form.
  useEffect(() => {
    let cancelled = false;
    listSessionMentors()
      .then((rows) => { if (!cancelled) setMentorOptions(rows); })
      .catch((err) => { if (!cancelled) showToast('error', "Couldn't load mentors", mentorSessionError(err).message); });
    listSessionBatches()
      .then((rows) => { if (!cancelled) setBatchOptions(rows); })
      .catch((err) => { if (!cancelled) showToast('error', "Couldn't load batches", mentorSessionError(err).message); });
    return () => { cancelled = true; };
  }, [showToast]);

  function replaceSession(updated) {
    if (!updated) return;
    setSessions((current) => current.map((s) => (s.id === updated.id ? updated : s)));
  }

  function copyToClipboard(text, lbl) {
    if (!text) return showToast('error', 'Nothing to copy', 'This room has no join link yet.');
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text)
        .then(() => showToast('success', 'Copied', `${lbl} copied to clipboard.`))
        .catch(() => showToast('error', 'Copy failed', 'Could not access the clipboard.'));
    } else {
      showToast('error', 'Copy failed', 'Clipboard is not available in this browser.');
    }
  }

  const safePage = Math.min(currentPage, totalPages);
  const startIndex = totalSessions === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const endIndex = Math.min((safePage - 1) * pageSize + sessions.length, totalSessions);

  async function handleAction(session, actionName) {
    if (actionName === 'cancel') {
      const ok = await confirmDialog({ title: 'Cancel Session', message: `Cancel "${session.title}"? Invited mentees will no longer see this room.`, confirmLabel: 'Cancel Session', cancelLabel: 'Keep', danger: true });
      if (!ok) return;
      try {
        await cancelMentorSession(session.id);
        showToast('success', 'Session cancelled', `"${session.title}" has been cancelled.`);
      } catch (err) {
        showToast('error', 'Cancel failed', mentorSessionError(err).message);
      }
      // Either way, show what the server now holds.
      loadSessions();
    } else if (actionName === 'go-live') {
      try {
        replaceSession(await goLiveMentorSession(session.id));
        showToast('success', 'Room open', `"${session.title}" is now live.`);
      } catch (err) {
        const e = mentorSessionError(err);
        showToast('error', isStreamError(e.code) ? 'Stream provisioning failed' : 'Could not open room', e.message);
      }
    } else if (actionName === 'end') {
      // Ending a live room cuts everyone off and cannot be undone: ask first.
      const ok = await confirmDialog({ title: 'End Room', message: `End "${session.title}" now? Everyone in the room is disconnected and it cannot be reopened.`, confirmLabel: 'End Room', cancelLabel: 'Keep Open', danger: true, defaultCancel: true });
      if (!ok) return;
      try {
        replaceSession(await endMentorSession(session.id));
        showToast('success', 'Room ended', `"${session.title}" has been closed.`);
      } catch (err) {
        showToast('error', 'End failed', mentorSessionError(err).message);
      }
    } else if (actionName === 'edit') {
      openEdit(session);
    } else if (actionName === 'join') {
      openRoom(session);
    } else if (actionName === 'copy-link') {
      copyToClipboard(session.stream?.join_url, 'Join link');
    } else if (actionName === 'recording') {
      openExternal(session.stream.recording_url, 'noopener');
    } else if (actionName === 'participants') {
      setParticipantsSession(session);
    }
  }

  // The schedule form, filled with a scheduled room's details.
  function openEdit(session) {
    setEditingSession(session);
    setFormTitle(session.title || '');
    setFormBrief(session.brief || '');
    setFormHostId(session.host?.id ? String(session.host.id) : '');
    setFormCohostIds((session.cohosts || []).map((c) => String(c.id)));
    setFormIsInstant(!!session.is_instant);
    setFormScheduledAt(toLocalInput(session.scheduled_at));
    setFormDuration(session.duration_label || '1h');
    setFormRequestToJoin(session.request_to_join !== false);
    setFormAudienceIds((session.audience_batches || []).map((b) => String(b.id)));
    setShowCreateModal(true);
  }

  function closeForm() {
    if (submittingRef.current) return;
    setShowCreateModal(false);
    setEditingSession(null);
  }

  function resetForm() {
    setEditingSession(null);
    setFormTitle('');
    setFormBrief('');
    setFormHostId('');
    setFormCohostIds([]);
    setFormIsInstant(false);
    setFormScheduledAt('');
    setFormDuration('1h');
    setFormRequestToJoin(true);
    setFormAudienceIds([]);
  }

  // Save the changes to a scheduled room: only what was changed is sent.
  async function handleEditSubmit() {
    const original = editingSession;
    if (!formTitle.trim()) return showToast('error', 'Missing title', 'Please enter a title.');
    if (!formHostId) return showToast('error', 'Missing host', 'Please select a host.');
    if (formAudienceIds.length === 0) return showToast('error', 'Missing audience', 'Select at least one batch as the audience.');

    const body = {};
    if (formTitle.trim() !== (original.title || '')) body.title = formTitle.trim();
    if (formBrief.trim() !== (original.brief || '')) body.brief = formBrief.trim() || null;
    if (formHostId !== String(original.host?.id ?? '')) body.host_id = formHostId;
    // The host cannot also be a co-host.
    const cohostIds = formCohostIds.filter((id) => id !== formHostId);
    if (!sameIds(cohostIds, (original.cohosts || []).map((c) => String(c.id)))) body.cohost_ids = cohostIds;
    if (!sameIds(formAudienceIds, (original.audience_batches || []).map((b) => String(b.id)))) body.audience_batch_ids = formAudienceIds;
    if (formDuration !== (original.duration_label || '')) {
      body.duration_label = formDuration;
      body.duration_minutes = durationToMinutes(formDuration);
    }
    if (formRequestToJoin !== (original.request_to_join !== false)) body.request_to_join = formRequestToJoin;
    if (!original.is_instant && formScheduledAt !== toLocalInput(original.scheduled_at)) {
      if (!formScheduledAt) return showToast('error', 'Missing schedule', 'Pick a start time.');
      const when = fromLocalInput(formScheduledAt);
      if (Number.isNaN(when.getTime()) || when.getTime() <= Date.now()) return showToast('error', 'Start time has passed', 'Pick a start time in the future.');
      body.scheduled_at = when.toISOString();
    }
    if (Object.keys(body).length === 0) {
      setShowCreateModal(false);
      setEditingSession(null);
      return showToast('success', 'No changes', `"${original.title}" was left as it is.`);
    }

    submittingRef.current = true;
    setSubmitting(true);
    try {
      const updated = await updateMentorSession(original.id, body);
      setShowCreateModal(false);
      setEditingSession(null);
      showToast('success', 'Session updated', `"${updated?.title || formTitle.trim()}" was saved${body.scheduled_at ? `. It now starts ${formatDateTime(updated?.scheduled_at || body.scheduled_at)}` : ''}.`);
      // Reload so a moved room lands where the list's order puts it.
      loadSessions();
    } catch (err) {
      const e = mentorSessionError(err);
      if (isStreamError(e.code)) {
        // The room was saved; only the audio call behind it did not follow.
        setShowCreateModal(false);
        setEditingSession(null);
        showToast('error', 'Saved, but the audio room did not update', e.message);
        loadSessions();
      } else if (e.status === 409 || e.status === 404) {
        setShowCreateModal(false);
        setEditingSession(null);
        showToast('error', 'This room can no longer be edited', e.status === 404 ? 'It was cancelled.' : 'It has already started or ended.');
        loadSessions();
      } else if (e.fields) {
        showToast('error', 'Check the details', e.fields.scheduled_at ? 'Pick a start time in the future.' : (e.message || Object.values(e.fields)[0]));
      } else {
        showToast('error', 'Could not save', e.message);
      }
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  async function handleCreateSubmit(e) {
    e.preventDefault();
    if (submittingRef.current) return;
    if (editingSession) return handleEditSubmit();
    if (!formTitle.trim()) return showToast('error', 'Missing title', 'Please enter a title.');
    if (!formHostId) return showToast('error', 'Missing host', 'Please select a host.');
    if (!formIsInstant && !formScheduledAt) return showToast('error', 'Missing schedule', 'Pick a start time or choose "Start instantly".');
    if (formAudienceIds.length === 0) return showToast('error', 'Missing audience', 'Select at least one batch as the audience.');
    if (!formIsInstant && !(fromLocalInput(formScheduledAt).getTime() > Date.now())) return showToast('error', 'Start time has passed', 'Pick a start time in the future.');

    const body = {
      title: formTitle.trim(),
      brief: formBrief.trim() || null,
      host_id: formHostId,
      cohost_ids: formCohostIds,
      mode: 'audio_room',
      is_instant: formIsInstant,
      scheduled_at: formIsInstant ? null : fromLocalInput(formScheduledAt).toISOString(),
      duration_label: formDuration,
      duration_minutes: durationToMinutes(formDuration),
      request_to_join: formRequestToJoin,
      audience_batch_ids: formAudienceIds,
    };

    submittingRef.current = true;
    setSubmitting(true);
    try {
      const created = await createMentorSession(body);
      setShowCreateModal(false);
      showToast('success', 'Session scheduled', `"${created?.title || body.title}" ${created?.status === 'live' ? 'is live now' : 'has been scheduled'}.`);
      resetForm();
      // Reload from the server so the new room lands where the list's order puts it.
      if (currentPage !== 1) setCurrentPage(1); else loadSessions();
    } catch (err) {
      const e = mentorSessionError(err);
      if (isStreamError(e.code)) {
        setShowCreateModal(false);
        showToast('error', 'Room not provisioned', `${e.message} You can retry from the session menu.`);
        if (currentPage !== 1) setCurrentPage(1); else loadSessions();
      } else if (e.fields) {
        showToast('error', 'Validation failed', Object.values(e.fields)[0] || e.message);
      } else {
        showToast('error', 'Could not schedule', e.message);
      }
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  // The mentors the form offers: the active ones, plus the host and co-hosts the room being edited
  // already has (one of them may have been made inactive since), so their names still show.
  const formMentorOptions = editingSession
    ? [...mentorOptions, ...[editingSession.host, ...(editingSession.cohosts || [])]
      .filter((m) => m?.id && !mentorOptions.some((o) => o.id === String(m.id)))
      .map((m) => ({ id: String(m.id), name: m.name || `Mentor ${m.id}`, detail: '' }))]
    : mentorOptions;

  const hasActiveFilters = searchQuery || statusFilter;
  function clearFilters() { setSearchQuery(''); setStatusFilter(''); setCurrentPage(1); }

  return (
    <section className="courses-list-page exam-attempt-report-page data-table-page" style={{ position: 'relative', minHeight: '100vh', paddingBottom: '40px' }}>

      {/* ── Header ── */}
      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="fa fa-microphone" /></span>
          <div>
            <h2>Mentor Sessions</h2>
            <p>Schedule and track Audio Rooms where mentors connect with their student mentees.</p>
          </div>
        </div>
        <button type="button" className="page-action-button" onClick={() => { resetForm(); setShowCreateModal(true); }}>
          <Icon className="ti ti-microphone" /> Schedule Audio Room
        </button>
      </div>

      {/* ── Filters ── */}
      <div className="filter-bar">
        <div className="search-wrapper">
          <Icon className={`ti ${searchQuery ? 'ti-close' : 'ti-search'} search-icon`} onClick={() => { setSearchQuery(''); setCurrentPage(1); }} aria-hidden="true" />
          <input aria-label="Search by title"
            type="text"
            className="search-input"
            placeholder="Search by title..."
            value={searchQuery}
            onChange={(e) => { setSearchQuery(e.target.value); setCurrentPage(1); }}
          />
        </div>
        <FilterDropdown
          label="All Statuses"
          ariaLabel="Filter by status"
          value={statusFilter}
          options={[
            { value: '', label: 'All Statuses' },
            { value: 'scheduled', label: 'Scheduled' },
            { value: 'live', label: 'Live Now' },
            { value: 'ended', label: 'Ended' },
          ]}
          onChange={(value) => { setStatusFilter(value); setCurrentPage(1); }}
        />
        {hasActiveFilters && (
          <button type="button" className="filter-clear-btn" onClick={clearFilters}>
            <Icon className="ti ti-reload" /> Clear
          </button>
        )}
      </div>

      {/* ── Table ── */}
      {loadError ? (
        <div className="ear-empty-state" style={{ background: 'white', border: '1px solid var(--line)', marginTop: '24px' }}>
          <Icon className="ti ti-alert-triangle" style={{ color: '#d1174a' }} />
          <h4>Couldn't load mentor sessions</h4>
          <p>{loadError}</p>
          <button type="button" onClick={loadSessions} style={{ marginTop: '8px', background: '#005f73', color: 'white', border: 'none', padding: '8px 16px', borderRadius: '8px', cursor: 'pointer', fontWeight: 'bold' }}>
            <Icon className="ti ti-reload" /> Retry
          </button>
        </div>
      ) : (loading || sessions.length > 0) ? (
        <div className="students-table-container" style={{ background: 'white', border: '1px solid var(--line)' }}>
          <table className={`students-table ${loading ? 'thead-loading' : ''}`}>
            <thead>
              <tr>
                <th>Title</th>
                <th>Host</th>
                <th>Audience</th>
                <th>Status</th>
                <th>Scheduled Start</th>
                <th>Duration</th>
                <th>Engagement</th>
                <th style={{ width: 50 }}></th>
              </tr>
            </thead>
            {loading ? (
              <tbody>
                {Array.from({ length: 8 }, (_, i) => (
                  <tr key={`sk-${i}`}>
                    {Array.from({ length: 8 }, (_, j) => (
                      <td key={j}><div className="table-skeleton medium" /></td>
                    ))}
                  </tr>
                ))}
              </tbody>
            ) : (
              <tbody>
                {sessions.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <strong>{s.title}</strong>
                      {s.request_to_join && (
                        <span title="Listeners must request to join the stage" style={{ marginLeft: 6, fontSize: '10px', fontWeight: 'bold', textTransform: 'uppercase', color: '#7c3aed', background: '#f3e8ff', padding: '2px 6px', borderRadius: '4px' }}>
                          <Icon className="ti ti-hand-stop" /> Request to Join
                        </span>
                      )}
                      {s.brief && <div className="ear-td-muted" style={{ fontSize: '12px', marginTop: 2, maxWidth: 280, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.brief}</div>}
                    </td>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <Avatar name={s.host?.name} />
                        <div>
                          {s.host?.name || '—'}
                          {s.cohosts?.length > 0 && <div className="ear-td-muted" style={{ fontSize: '11px' }}>+{s.cohosts.length} co-host{s.cohosts.length > 1 ? 's' : ''}</div>}
                        </div>
                      </div>
                    </td>
                    <td className="ear-td-muted">
                      <span style={{ display: 'inline-block', background: '#f3f7fa', padding: '4px 8px', borderRadius: '4px', fontSize: '12px' }}>
                        {(s.audience_batches || []).length === 0
                          ? '—'
                          : (s.audience_batches.length === 1
                            ? s.audience_batches[0].name
                            : `${s.audience_batches[0].name} +${s.audience_batches.length - 1}`)}
                      </span>
                    </td>
                    <td>
                      {s.status === 'live' && <span className="status-pill status-danger"><span style={{ display: 'inline-block', width: '6px', height: '6px', borderRadius: '50%', background: '#d1174a', marginRight: '4px', animation: 'msblink 1.5s infinite' }} />Live Now</span>}
                      {s.status === 'scheduled' && <span className="status-pill status-upcoming">Scheduled</span>}
                      {s.status === 'ended' && <span className="status-pill status-completed">Ended</span>}
                      {s.status === 'cancelled' && <span className="status-pill status-inactive">Cancelled</span>}
                    </td>
                    <td className="ear-td-datetime">{s.is_instant && s.status !== 'scheduled' ? 'Instant' : formatDateTime(s.scheduled_at)}</td>
                    <td>{s.duration_label || '—'}</td>
                    <td>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '13px' }} title="Joined / peak listeners">
                        <Icon className="ti ti-headphones" style={{ color: '#005f73' }} />
                        <strong>{s.stats?.joined_count ?? 0}</strong>
                        <span className="ear-td-muted">/ {s.stats?.peak_listeners ?? 0} peak</span>
                      </span>
                    </td>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', justifyContent: 'flex-end' }}>
                        {s.status === 'live' && (
                          <button
                            type="button"
                            onClick={() => openRoom(s)}
                            title="Join this live audio room"
                            style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', background: '#005f73', color: 'white', border: 'none', borderRadius: '6px', padding: '5px 11px', fontSize: '12px', fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}
                          >
                            <Icon className="ti ti-microphone" /> Join
                          </button>
                        )}
                        <KebabMenu session={s} onAction={handleAction} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            )}
          </table>

          <div className="pagination-container">
            <div className="pagination-info">
              <span>Showing {startIndex} to {endIndex} of {totalSessions} entries</span>
              <Select className="page-size-select" value={pageSize} onChange={(e) => { setPageSize(Number(e.target.value)); setCurrentPage(1); }}>
                {[20, 50, 100, 200].map((size) => <option key={size} value={size}>Show {size}</option>)}
              </Select>
            </div>
            <div className="pagination-controls">
              <button type="button" className="pagination-btn" disabled={safePage === 1} onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}>
                <Icon className="ti ti-angle-left" /> Previous
              </button>
              {getPageNumbers(safePage, totalPages).map((page, index) => (
                page === '...'
                  ? <span key={`ellipsis-${index}`} className="pagination-ellipsis">...</span>
                  : <button key={page} type="button" className={`pagination-btn${safePage === page ? ' active' : ''}`} onClick={() => setCurrentPage(page)}>{page}</button>
              ))}
              <button type="button" className="pagination-btn" disabled={safePage === totalPages} onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}>
                Next <Icon className="ti ti-angle-right" />
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="ear-empty-state" style={{ background: 'white', border: '1px solid var(--line)', marginTop: '24px' }}>
          <Icon className="ti ti-microphone" />
          <h4>No Mentor Sessions Found</h4>
          <p>{hasActiveFilters ? 'No audio rooms match your current filters.' : 'No audio rooms yet. Schedule one to get started!'}</p>
        </div>
      )}

      {/* ── Create Modal ── */}
      <div className={`legacy-modal-backdrop is-drawer ${showCreateModal ? 'active' : ''}`} onClick={closeForm}>
        <div className="legacy-modal-dialog legacy-large" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
          <div className="legacy-modal-header">
            <h3><Icon className={`ti ${editingSession ? 'ti-pencil' : 'ti-microphone'}`} /> {editingSession ? 'Edit Audio Room' : 'Schedule Audio Room'}</h3>
            <button type="button" className="legacy-modal-close" aria-label="Close" onClick={closeForm}>
              <Icon className="ti ti-close" />
            </button>
          </div>
          <form className="audio-room-modal-form form-modal" onSubmit={handleCreateSubmit}>
            <div className="legacy-modal-body">

              <div className="asset-form-section">
                <div className="asset-form-section-title"><Icon className="ti ti-info-circle" /> Session Details</div>
                <div className="asset-form-grid">
                  <label className="field-cell full-span">
                    <div className="float-field">
                      <input type="text" className="float-control" placeholder=" " value={formTitle} onChange={(e) => setFormTitle(e.target.value)} autoFocus />
                      <span className="float-label">Title <span className="req">*</span></span>
                    </div>
                  </label>
                  <label className="field-cell full-span">
                    <div className="float-field float-textarea">
                      <textarea className="float-control" placeholder=" " value={formBrief} onChange={(e) => setFormBrief(e.target.value)} />
                      <span className="float-label">Brief</span>
                    </div>
                    <span className="field-hint">A short summary of what this session covers.</span>
                  </label>
                </div>
              </div>

              <div className="asset-form-section">
                <div className="asset-form-section-title"><Icon className="ti ti-microphone" /> Hosts &amp; Audience</div>
                <div className="asset-form-grid">
                  <label className="field-cell">
                    <div className="float-field float-always">
                      <Select className="float-control" value={formHostId} onChange={(e) => setFormHostId(e.target.value)}>
                        <option value="">Select a mentor…</option>
                        {formMentorOptions.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                      </Select>
                      <span className="float-label">Host <span className="req">*</span></span>
                    </div>
                  </label>
                  <label className="field-cell">
                    <div className="float-field float-always">
                      <Select className="float-control" value={formDuration} onChange={(e) => setFormDuration(e.target.value)}>
                        {DURATION_OPTIONS.map((d) => <option key={d} value={d}>{d}</option>)}
                      </Select>
                      <span className="float-label">Duration</span>
                    </div>
                  </label>

                  <MultiSelect
                    label="Co-hosts"
                    placeholder="Add co-host mentors…"
                    options={formMentorOptions.filter((m) => m.id !== formHostId)}
                    selectedIds={formCohostIds}
                    onChange={setFormCohostIds}
                    emptyHint="No more mentors"
                  />

                  <MultiSelect
                    label="Audience (batches)"
                    required
                    placeholder="Select batches that can listen…"
                    options={batchOptions}
                    selectedIds={formAudienceIds}
                    onChange={setFormAudienceIds}
                    emptyHint="No batches found"
                  />
                </div>
              </div>

              <div className="asset-form-section">
                <div className="asset-form-section-title"><Icon className="ti ti-calendar" /> Schedule &amp; Access</div>
                <div className="asset-form-grid">
                  <label className="field-cell">
                    <div className="float-field float-always" style={{ opacity: formIsInstant ? 0.5 : 1 }}>
                      <input type="datetime-local" className="float-control" value={formScheduledAt} min={toLocalInput(new Date().toISOString())} onChange={(e) => setFormScheduledAt(e.target.value)} disabled={formIsInstant} />
                      <span className="float-label">Scheduled Start ({timeZoneLabel()}) {!formIsInstant && <span className="req">*</span>}</span>
                    </div>
                    {editingSession && (
                      <span className="field-hint">{formIsInstant ? 'This room was set to start instantly: open it from the row menu.' : 'Change it to move the room. Only a time in the future can be set.'}</span>
                    )}
                  </label>
                  {/* A room is instant or scheduled from the start: that cannot be changed on an edit. */}
                  <div className="field-cell field-cell-inline" style={editingSession ? { display: 'none' } : undefined}>
                    <span className="static-field-label">Start instantly</span>
                    <button
                      type="button"
                      className={`mas-switch ${formIsInstant ? 'on' : ''}`}
                      role="switch"
                      aria-checked={formIsInstant}
                      onClick={() => setFormIsInstant((v) => !v)}
                    >
                      <span className="mas-switch-track" />
                      <span className="mas-switch-label">{formIsInstant ? 'Yes' : 'No'}</span>
                    </button>
                  </div>

                  <div className="field-cell full-span ar-toggle-cell">
                    <div className="ar-toggle-copy">
                      <strong>Request to Join</strong>
                      <span>Listeners join muted and must raise a hand; the host admits them to speak. Turn off to let mentees speak freely.</span>
                    </div>
                    <button
                      type="button"
                      className={`mas-switch ${formRequestToJoin ? 'on' : ''}`}
                      role="switch"
                      aria-checked={formRequestToJoin}
                      onClick={() => setFormRequestToJoin((v) => !v)}
                    >
                      <span className="mas-switch-track" />
                      <span className="mas-switch-label">{formRequestToJoin ? 'On' : 'Off'}</span>
                    </button>
                  </div>
                </div>
              </div>

            </div>
            <div className="legacy-modal-footer">
              <button type="button" className="legacy-btn legacy-btn-default" disabled={submitting} onClick={closeForm}>Cancel</button>
              <button type="submit" className="legacy-btn legacy-btn-success" disabled={submitting}>
                {submitting ? 'Saving…' : editingSession ? 'Save Changes' : (formIsInstant ? 'Open Room Now' : 'Schedule Room')}
              </button>
            </div>
          </form>
        </div>
      </div>

      {/* ── Participants modal ── */}
      <div className={`legacy-modal-backdrop ${participantsSession ? 'active' : ''}`} onClick={() => setParticipantsSession(null)}>
        {participantsSession && (
          <div className="legacy-modal-dialog form-modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <div className="legacy-modal-header">
              <h3><Icon className="ti ti-users" /> {participantsSession.title}</h3>
              <button type="button" className="legacy-modal-close" onClick={() => setParticipantsSession(null)}><Icon className="ti ti-close" /></button>
            </div>
            <div className="legacy-modal-body">

              <div className="ar-stat-grid">
                {[
                  { label: 'Invited', value: participantsSession.stats?.invited_count ?? 0, icon: 'ti-mail' },
                  { label: 'Joined', value: participantsSession.stats?.joined_count ?? 0, icon: 'ti-headphone' },
                  { label: 'Peak', value: participantsSession.stats?.peak_listeners ?? 0, icon: 'ti-stats-up' },
                ].map((m) => (
                  <div key={m.label} className="ar-stat">
                    <Icon className={`ti ${m.icon}`} />
                    <div className="ar-stat-value">{m.value}</div>
                    <div className="ar-stat-label">{m.label}</div>
                  </div>
                ))}
              </div>

              <div className="asset-form-section">
                <div className="asset-form-section-title"><Icon className="ti ti-microphone" /> On the stage</div>
                <div className="ar-people-row">
                  <span className="ms-avatar">{(participantsSession.host?.name || '??').slice(0, 2).toUpperCase()}</span>
                  <span className="ar-people-name">{participantsSession.host?.name}</span>
                  <span className="ar-role-pill ar-role-host">Host</span>
                </div>
                {(participantsSession.cohosts || []).map((c) => (
                  <div key={c.id} className="ar-people-row">
                    <span className="ms-avatar">{(c.name || '??').slice(0, 2).toUpperCase()}</span>
                    <span className="ar-people-name">{c.name}</span>
                    <span className="ar-role-pill ar-role-cohost">Co-host</span>
                  </div>
                ))}
              </div>

              <div className="asset-form-section">
                <div className="asset-form-section-title"><Icon className="ti ti-users" /> Audience</div>
                <div className="ar-batch-wrap">
                  {(participantsSession.audience_batches || []).length === 0
                    ? <span className="ms-empty" style={{ padding: 0 }}>No batches assigned</span>
                    : participantsSession.audience_batches.map((b) => (
                      <span key={b.id} className="ar-batch-chip">{b.name}</span>
                    ))}
                </div>

                {participantsSession.request_to_join && (
                  <div className="ar-note">
                    <Icon className="ti ti-hand-stop" />
                    <span>Request-to-join is on — listeners raise a hand and the host admits them to speak.</span>
                  </div>
                )}
              </div>

            </div>
            <div className="legacy-modal-footer">
              {participantsSession.stream?.join_url && (
                <button type="button" className="legacy-btn legacy-btn-default" onClick={() => copyToClipboard(participantsSession.stream.join_url, 'Join link')}>
                  <Icon className="ti ti-link" /> Copy Join Link
                </button>
              )}
              <button type="button" className="legacy-btn legacy-btn-primary" onClick={() => setParticipantsSession(null)}>Done</button>
            </div>
          </div>
        )}
      </div>

      <style dangerouslySetInnerHTML={{ __html: `
        @keyframes msblink { 0% { opacity: 1; } 50% { opacity: 0.4; } 100% { opacity: 1; } }
      ` }} />
    </section>
  );
}
