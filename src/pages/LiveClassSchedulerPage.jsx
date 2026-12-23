import React, { useMemo, useState, useRef, useEffect, useCallback } from 'react';
import DateInput from '../components/DatePicker';
import { useNavigate } from 'react-router-dom';
import FilterDropdown from '../components/FilterDropdown';
import {
  listLiveClasses,
  getLiveClass,
  createLiveClass,
  updateLiveClass,
  cancelLiveClass,
  launchLiveClass,
  endLiveClass,
  provisionYoutube,
  rotateYoutubeKey,
  getAudienceSize,
  liveClassError,
  liveClassErrorText,
  liveClassFieldError,
  isStreamSetupError,
  toLocalInputValue,
  startTimeProblem,
  fromLocalInputValue,
  instituteWallDate,
} from '../lib/liveClassApi';
import { instituteDay } from '../lib/instituteTime';
import { api, apiErrorMessage } from '../lib/api';
import { listAudienceBatches } from '../lib/audienceApi';
import useDebouncedValue from '../hooks/useDebouncedValue';
import Icon from '../components/Icon';
import SearchBar from '../components/SearchBar';
import MultiSelectDropdown from '../components/MultiSelectDropdown';
import { HostAccessModal, AttendanceReportModal, MeetLinkModal, WaitingRoomModal } from '../components/LiveClassModals';
import { confirmDialog } from '../components/DialogHost';
import Select from '../components/Select';
import { useToast } from '../lib/toast';

// Who may join: anyone with the link ("unrestricted"), every registered
// student ("all"), or the members of one or more batches ("batch").
// (A "course" audience type exists on the class but the student schedule does
// not resolve it, so it is not offered.)
const AUDIENCE_ALL = 'all';
const AUDIENCE_UNRESTRICTED = 'unrestricted';
const AUDIENCE_BATCH = 'batch';
const AUDIENCE_OPTIONS = [
  { value: AUDIENCE_UNRESTRICTED, label: 'Open for all', hint: 'Anyone with the link, signed in or not.' },
  { value: AUDIENCE_ALL, label: 'All registered students', hint: 'Every student with an account.' },
  { value: AUDIENCE_BATCH, label: 'Selected batches', hint: 'Only students of the batches you pick.' },
];
const AUDIENCE_LABEL = Object.fromEntries(AUDIENCE_OPTIONS.map((o) => [o.value, o.label]));

// Label stored on the class for a batch audience: the names, or the first one
// and a count once they no longer fit the column.
function batchesLabel(names) {
  const joined = names.join(', ');
  if (names.length <= 2 && joined.length <= 60) return joined;
  return `${names[0]} + ${names.length - 1} more`;
}

const DURATION_OPTIONS = [30, 45, 60, 75, 90, 120, 150, 180, 240];

// 90 → "1h 30m"
function durationLabel(minutes) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m}m`;
  return m ? `${h}h ${m}m` : `${h}h`;
}

// Every profile of GET /admin/people/{instructor|mentor}/list, across pages.
async function listAllPeople(kind) {
  const rows = [];
  let page = 1;
  let totalPages = 1;
  do {
    // eslint-disable-next-line no-await-in-loop
    const { data } = await api.get(`/admin/people/${kind}/list`, { params: { page, size: 200, sortBy: 'name' } });
    rows.push(...(Array.isArray(data?.data) ? data.data : []));
    totalPages = Number(data?.meta?.totalPages) || 1;
    page += 1;
  } while (page <= totalPages && page <= 50);
  return rows.filter((p) => p && p.name).map((p) => ({ id: Number(p.id), name: p.name }));
}

const MODE_LABEL = { system: 'System', youtube: 'YouTube Live', meet: 'Google Meet' };

// A webinar is a one-way stream on YouTube Live; a live classroom is a two-way
// session on Google Meet. The session type fixes the streaming mode.
const SESSION_WEBINAR = 'webinar';
const SESSION_CLASSROOM = 'classroom';
const SESSION_TYPES = [
  { value: SESSION_WEBINAR, mode: 'youtube', label: 'Webinar', hint: 'One-way stream on YouTube Live. Any audience size.' },
  { value: SESSION_CLASSROOM, mode: 'meet', label: 'Live classroom', hint: 'Two-way on Google Meet: students can unmute and talk.' },
];
const MEET_LIMIT = 150;
const MEET_URL = /^https:\/\/meet\.google\.com\/[a-z0-9][a-z0-9-]{2,}(\?\S*)?$/i;

const STATUS_OPTIONS = [
  { value: 'created', label: 'Created' },
  { value: 'scheduled', label: 'Scheduled' },
  { value: 'live', label: 'Live Now' },
  { value: 'completed', label: 'Completed' },
  { value: 'cancelled', label: 'Cancelled' },
];
const KNOWN_STATUSES = STATUS_OPTIONS.map((o) => o.value);
// Rows left by an older version carry a status the scheduler no longer sets
// (e.g. "ongoing"). They are shown with that status as it is, and the API
// lists them under ?status=other.
const STATUS_FILTER_OPTIONS = [...STATUS_OPTIONS, { value: 'other', label: 'Other' }];

// "ongoing" → "Ongoing", "on_hold" → "On hold"
function rawStatusLabel(status) {
  const text = String(status || '').replace(/[_-]+/g, ' ').trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : 'Unknown';
}

// "INSTRUCTOR:12" for a class whose host is a known instructor or mentor.
function hostKeyOf(cls) {
  return cls && cls.host_type && cls.host_ref_id ? `${String(cls.host_type).toUpperCase()}:${cls.host_ref_id}` : '';
}

// Which part of the Schedule / Edit form a server field error belongs to.
function formSlotFor(field) {
  if (field === 'title') return 'title';
  if (field.startsWith('host_')) return 'host';
  if (field === 'audience_type' || field === 'audience_ref' || field === 'batches' || field === 'participants_label') return 'audience';
  if (field === 'scheduled_at') return 'time';
  if (field.startsWith('duration_')) return 'duration';
  if (field === 'meet_url') return 'meet';
  return null;
}

function FieldError({ message }) {
  if (!message) return null;
  return <span role="alert" style={{ fontSize: '12px', color: 'var(--danger)' }}>{message}</span>;
}

const YT_LIFECYCLE_LABEL = {
  created: 'Created',
  ready: 'Ready',
  testing: 'Testing',
  live: 'Live',
  complete: 'Complete',
  revoked: 'Revoked',
};

function maskKey(key) {
  if (!key) return '';
  return key.replace(/[^-]/g, '•');
}

// Times show on the institute's clock, whatever the browser's zone.
function formatDateTime(value) {
  if (!value) return 'Not set';
  const d = instituteWallDate(value) || new Date(NaN);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const hours = d.getHours();
  const minutes = d.getMinutes();
  const ampm = hours >= 12 ? 'PM' : 'AM';
  const h12 = hours % 12 || 12;
  const mm = String(minutes).padStart(2, '0');
  return `${months[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()} ${h12}:${mm} ${ampm}`;
}

// "4:05 PM"
function formatTimeOnly(value) {
  const d = instituteWallDate(value) || new Date(NaN);
  const h12 = d.getHours() % 12 || 12;
  return `${h12}:${String(d.getMinutes()).padStart(2, '0')} ${d.getHours() >= 12 ? 'PM' : 'AM'}`;
}

// "12 Jun", with the year when it is not this year.
function formatDay(value) {
  const d = instituteWallDate(value) || new Date(NaN);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const year = d.getFullYear() === instituteWallDate(new Date()).getFullYear() ? '' : ` ${d.getFullYear()}`;
  return `${d.getDate()} ${months[d.getMonth()]}${year}`;
}

function sameDay(a, b) {
  return instituteDay(new Date(a).getTime()) === instituteDay(new Date(b).getTime());
}

// A class still "scheduled" this long after its start time is flagged as overdue.
const OVERDUE_GRACE_MS = 5 * 60 * 1000;
// A class still live this long past its planned length is flagged as left running.
const LIVE_OVERRUN_MINUTES = 60;
const LIVE_DEFAULT_MINUTES = 180; // when the class has no duration

const TIME_NOTE = { fontSize: '11px', color: 'var(--muted)' };
const TIME_FLAG = {
  fontSize: '11px', fontWeight: 'bold', color: 'var(--warning)', background: 'var(--amber-98)', border: '1px solid var(--warning-line)',
  padding: '2px 6px', borderRadius: '4px', display: 'inline-flex', alignItems: 'center', gap: '4px',
};

// When the class is, was, or actually ran: a completed class shows the time
// it ran, a cancelled one its scheduled time struck through; a class that
// should have started, or has been live far past its length, is flagged.
// Nothing is ended or changed from here except through the usual confirmation.
function ClassTimeCell({ cls, onAction }) {
  const now = Date.now();
  const time = (value) => {
    const t = value ? new Date(value).getTime() : NaN;
    return Number.isNaN(t) ? null : t;
  };
  const scheduled = time(cls.scheduled_at);
  const started = time(cls.started_at);
  const ended = time(cls.ended_at);
  const column = { display: 'flex', flexDirection: 'column', gap: '3px', alignItems: 'flex-start' };

  if (cls.status === 'completed') {
    if (!started) {
      return (
        <div style={column}>
          <span>{formatDateTime(cls.scheduled_at)}</span>
          <span style={TIME_NOTE}>Scheduled time; when it ran was not recorded</span>
        </div>
      );
    }
    const until = ended ? ` – ${sameDay(started, ended) ? formatTimeOnly(ended) : formatDateTime(ended)}` : '';
    return (
      <div style={column}>
        <span>Ran {formatDateTime(started)}{until}</span>
        {scheduled && Math.abs(scheduled - started) > 15 * 60 * 1000 && (
          <span style={TIME_NOTE}>Was scheduled for {formatDateTime(scheduled)}</span>
        )}
      </div>
    );
  }

  if (cls.status === 'cancelled') {
    return (
      <div style={column}>
        <span style={{ textDecoration: 'line-through', color: '#8aa0a5' }}>{formatDateTime(cls.scheduled_at)}</span>
        <span style={TIME_NOTE}>{started ? 'Cancelled while live' : 'Cancelled, did not run'}</span>
      </div>
    );
  }

  if (cls.status === 'live') {
    const since = started || scheduled;
    const planned = Number(cls.duration_minutes) > 0 ? Number(cls.duration_minutes) : LIVE_DEFAULT_MINUTES;
    const leftRunning = since && (now - since) / 60000 > planned + LIVE_OVERRUN_MINUTES;
    return (
      <div style={column}>
        {leftRunning ? (
          <button
            type="button"
            style={{ ...TIME_FLAG, cursor: 'pointer' }}
            title={`Live since ${formatDateTime(since)}, well past its planned length. Click to end it.`}
            onClick={() => onAction(cls, 'end')}
          >
            <Icon className="ti ti-alert-triangle" /> Live since {sameDay(since, now) ? formatTimeOnly(since) : formatDay(since)} &mdash; end it?
          </button>
        ) : (
          <span>{since ? `Live since ${sameDay(since, now) ? formatTimeOnly(since) : formatDateTime(since)}` : 'Live'}</span>
        )}
        {scheduled && (!started || Math.abs(scheduled - started) > 15 * 60 * 1000) && (
          <span style={TIME_NOTE}>Scheduled for {formatDateTime(scheduled)}</span>
        )}
      </div>
    );
  }

  const overdue = (cls.status === 'scheduled' || cls.status === 'created') && scheduled && now - scheduled > OVERDUE_GRACE_MS;
  return (
    <div style={column}>
      <span>{formatDateTime(cls.scheduled_at)}</span>
      {overdue && (
        <span style={TIME_FLAG} title="Its start time has passed and it has not been started. Start it, reschedule it or cancel it.">
          <Icon className="ti ti-alert-triangle" /> Overdue &middot; not started
        </span>
      )}
    </div>
  );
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

function StarRating({ rating }) {
  if (!rating) return <span className="ear-td-muted">-</span>;
  return (
    <div style={{ display: 'flex', color: '#ffb703', fontSize: '15px', gap: '2px', alignItems: 'center' }}>
      <strong>{rating}</strong>
      <Icon className="ti ti-star" style={{ fontWeight: 'bold' }} />
    </div>
  );
}

function KebabMenu({ cls, onAction }) {
  const [menuOpen, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    function handler(event) {
      if (ref.current && !ref.current.contains(event.target)) setOpen(false);
    }
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  // A cancelled class has nothing left to do.
  if (cls.status === 'cancelled') return null;
  const upcoming = cls.status === 'created' || cls.status === 'scheduled';
  const open = upcoming || cls.status === 'live';
  // A row with a status from an older version can only be cancelled.
  const unknown = !KNOWN_STATUSES.includes(cls.status);

  return (
    <div className="kebab-menu-container" ref={ref}>
      <button
        type="button"
        aria-label={`Actions for ${cls.title}`}
        className="kebab-button"
        onClick={(event) => { event.stopPropagation(); setOpen((v) => !v); }}
      >
        <Icon className="ti ti-more-alt" />
      </button>
        <div className={`kebab-dropdown${menuOpen ? ' active' : ''}`}>
          {open && (
            <button
              type="button"
              className="kebab-dropdown-item"
              onClick={() => { setOpen(false); onAction(cls, 'host-access'); }}
            >
              <Icon className="ti ti-key" /> Host Link &amp; Start Secret
            </button>
          )}

          {(cls.status === 'live' || cls.status === 'completed') && (
            <button
              type="button"
              className="kebab-dropdown-item"
              onClick={() => { setOpen(false); onAction(cls, 'attendance'); }}
            >
              <Icon className="ti ti-user" /> View Attendance Report
            </button>
          )}

          {cls.status === 'live' && cls.ask_to_join && (
            <button
              type="button"
              className="kebab-dropdown-item"
              onClick={() => { setOpen(false); onAction(cls, 'waiting-room'); }}
            >
              <Icon className="ti ti-user" /> Waiting Room
            </button>
          )}

          {cls.mode === 'youtube' && open && (
            <button
              type="button"
              className="kebab-dropdown-item"
              onClick={() => { setOpen(false); onAction(cls, 'stream-setup'); }}
            >
              <Icon className="ti ti-brand-youtube" /> Stream Setup (OBS)
            </button>
          )}

          {cls.mode === 'meet' && open && (
            <button
              type="button"
              className="kebab-dropdown-item"
              onClick={() => { setOpen(false); onAction(cls, 'meet-link'); }}
            >
              <Icon className="ti ti-video-clapper" /> Google Meet Link
            </button>
          )}

          {open && (
            <button
              type="button"
              className="kebab-dropdown-item"
              onClick={() => { setOpen(false); onAction(cls, 'plan-activity'); }}
            >
              <Icon className="ti ti-layout-media-overlay" /> Plan Activity
            </button>
          )}

          {cls.status === 'completed' && (
            <button
              type="button"
              className="kebab-dropdown-item"
              onClick={() => { setOpen(false); onAction(cls, 'feedback'); }}
            >
              <Icon className="ti ti-comments" /> Feedback Summary
            </button>
          )}

          {cls.status === 'live' && (
            <button
              type="button"
              className="kebab-dropdown-item danger-action"
              onClick={() => { setOpen(false); onAction(cls, 'end'); }}
            >
              <Icon className="ti ti-player-stop" /> End Class
            </button>
          )}

          {cls.status === 'scheduled' && (
            <button
              type="button"
              className="kebab-dropdown-item"
              onClick={() => { setOpen(false); onAction(cls, 'launch'); }}
            >
              <Icon className="ti ti-player-play" /> Go Live Now
            </button>
          )}

          {upcoming && (
            <button
              type="button"
              className="kebab-dropdown-item"
              onClick={() => { setOpen(false); onAction(cls, 'edit'); }}
            >
              <Icon className="ti ti-pencil" /> Edit Class
            </button>
          )}

          {upcoming && (
            <button
              type="button"
              className="kebab-dropdown-item"
              onClick={() => { setOpen(false); onAction(cls, 'reschedule'); }}
            >
              <Icon className="ti ti-calendar" /> Reschedule
            </button>
          )}

          {(open || unknown) && (
            <button
              type="button"
              className="kebab-dropdown-item danger-action"
              onClick={() => { setOpen(false); onAction(cls, 'cancel'); }}
            >
              <Icon className="ti ti-close" /> Cancel Class
            </button>
          )}
        </div>
    </div>
  );
}

export default function LiveClassSchedulerPage() {
  const showToast = useToast();
  const navigate = useNavigate();
  const [classesList, setClassesList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const debouncedSearchQuery = useDebouncedValue(searchQuery);
  const [statusFilter, setStatusFilter] = useState('');
  const [modeFilter, setModeFilter] = useState('');

  // Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  // Schedule Live form: a new class, or `editingClass` being edited.
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editingClass, setEditingClass] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  // React state alone lets two clicks in the same tick through, so each
  // submit also holds a ref while its request is in flight.
  const submitLockRef = useRef(false);
  const rescheduleLockRef = useRef(false);
  // Inline messages of the form, by part: title, host, audience, time, duration, meet.
  const [formErrors, setFormErrors] = useState({});
  // A class that was saved while its stream could not be set up: { id, title, mode, reason, cls }.
  const [streamNotice, setStreamNotice] = useState(null);

  // Form State
  const [formTitle, setFormTitle] = useState('');
  const [formHost, setFormHost] = useState(''); // "INSTRUCTOR:<id>" | "MENTOR:<id>"
  const [formAudience, setFormAudience] = useState(AUDIENCE_ALL); // "unrestricted" | "all" | "batch"
  const [formBatchIds, setFormBatchIds] = useState([]); // batch ids, when the audience is "batch"

  // Host / participant options for the create form
  const [instructors, setInstructors] = useState([]);
  const [mentors, setMentors] = useState([]);
  const [batches, setBatches] = useState([]);
  const [optionsLoading, setOptionsLoading] = useState(false);
  const [optionsErrors, setOptionsErrors] = useState([]);
  const [optionsAttempt, setOptionsAttempt] = useState(0);
  const optionsLoadedRef = useRef(false);

  // Reschedule modal
  const [rescheduleClass, setRescheduleClass] = useState(null);
  const [rescheduleAt, setRescheduleAt] = useState('');
  const [rescheduling, setRescheduling] = useState(false);
  const [rescheduleError, setRescheduleError] = useState(null);

  // Server pagination meta
  const [totalClasses, setTotalClasses] = useState(0);
  // Webinar (YouTube Live, the default) or live classroom (Google Meet).
  const [formSessionType, setFormSessionType] = useState(SESSION_WEBINAR);
  const formMode = SESSION_TYPES.find((t) => t.value === formSessionType).mode;
  const [formMeetUrl, setFormMeetUrl] = useState('');
  // How many students the chosen audience reaches, for the Google Meet limit.
  const [audienceSize, setAudienceSize] = useState(null);
  const [formIsInstant, setFormIsInstant] = useState(false);
  const [formScheduledAt, setFormScheduledAt] = useState('');
  const [formDuration, setFormDuration] = useState(60); // minutes; '' for an edited class that has none

  // Toggles
  const [tglStrictModeration, setTglStrictModeration] = useState(false);
  const [tglAutoFeedback, setTglAutoFeedback] = useState(false);
  const [tglAskToJoin, setTglAskToJoin] = useState(false);

  // OBS / YouTube stream setup panel
  const [obsClassId, setObsClassId] = useState(null);
  const [showStreamKey, setShowStreamKey] = useState(false);

  // Host link / attendance / Meet link / waiting room dialogs (the class they are open for)
  const [hostAccessClass, setHostAccessClass] = useState(null);
  const [attendanceClass, setAttendanceClass] = useState(null);
  const [meetLinkClassId, setMeetLinkClassId] = useState(null);
  const [waitingRoomClass, setWaitingRoomClass] = useState(null);

  // ── Data loading (server-side search/status/mode filters) ─────────────────
  const loadClasses = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await listLiveClasses({
        search: debouncedSearchQuery || undefined,
        status: statusFilter || undefined,
        mode: modeFilter || undefined,
        page: currentPage,
        per_page: pageSize,
      });
      const rows = Array.isArray(res?.data) ? res.data : [];
      const total = Number(res?.meta?.total) || 0;
      const lastPage = Math.max(1, Number(res?.meta?.last_page) || 1);
      setTotalClasses(total);
      if (rows.length === 0 && currentPage > lastPage) {
        // The page emptied (e.g. after a cancel): step back to the last one.
        setCurrentPage(lastPage);
        return;
      }
      setClassesList(rows);
    } catch (err) {
      const e = liveClassError(err);
      setLoadError(e.message);
      setClassesList([]);
      setTotalClasses(0);
      showToast('error', "Couldn't load live classes", e.message);
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedSearchQuery, statusFilter, modeFilter, currentPage, pageSize]);

  // Hosts (instructors + mentors) and batches for the create form, loaded
  // the first time the form opens. Each list has its own permission, so one
  // failing does not hide the others.
  useEffect(() => {
    if (!showCreateModal) return undefined;
    if (optionsLoadedRef.current) return undefined;
    let cancelled = false;
    setOptionsLoading(true);
    setOptionsErrors([]);
    Promise.allSettled([listAllPeople('instructor'), listAllPeople('mentor'), listAudienceBatches()])
      .then(([ins, men, bat]) => {
        if (cancelled) return;
        const errors = [];
        if (ins.status === 'fulfilled') setInstructors(ins.value); else errors.push(`Instructors: ${apiErrorMessage(ins.reason, 'could not be loaded')}`);
        if (men.status === 'fulfilled') setMentors(men.value); else errors.push(`Mentors: ${apiErrorMessage(men.reason, 'could not be loaded')}`);
        if (bat.status === 'fulfilled') setBatches(bat.value); else errors.push(`Batches: ${apiErrorMessage(bat.reason, 'could not be loaded')}`);
        setOptionsErrors(errors);
        if (errors.length === 0) optionsLoadedRef.current = true;
        else showToast('error', 'Could not load all options', errors.join(' '));
      })
      .finally(() => { if (!cancelled) setOptionsLoading(false); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showCreateModal, optionsAttempt]);

  // Google Meet takes 150 people: for a live classroom, count the audience so
  // the form can warn before the class is scheduled for more than that.
  const batchKey = formAudience === AUDIENCE_BATCH ? [...formBatchIds].sort((a, b) => a - b).join(',') : '';
  useEffect(() => {
    setAudienceSize(null);
    if (!showCreateModal || formSessionType !== SESSION_CLASSROOM) return undefined;
    if (formAudience === AUDIENCE_BATCH && !batchKey) return undefined;
    let cancelled = false;
    getAudienceSize({ audienceType: formAudience, batches: batchKey ? batchKey.split(',').map(Number) : [] })
      .then((size) => { if (!cancelled) setAudienceSize(size); })
      .catch(() => { /* the warning is advisory; the room enforces the limit */ });
    return () => { cancelled = true; };
  }, [showCreateModal, formSessionType, formAudience, batchKey]);

  // searchQuery is debounced (2s) into debouncedSearchQuery, so typing in the
  // search box no longer fires a request per keystroke.
  useEffect(() => {
    loadClasses();
  }, [loadClasses]);

  function replaceClass(updated) {
    if (!updated) return;
    setClassesList((current) => current.map((c) => (c.id === updated.id ? updated : c)));
  }

  // Derive the live class object the OBS panel is showing from the list so it
  // always reflects the latest provisioning state.
  const obsClass = useMemo(
    () => classesList.find((c) => c.id === obsClassId) || null,
    [classesList, obsClassId],
  );
  const meetLinkClass = useMemo(
    () => classesList.find((c) => c.id === meetLinkClassId) || null,
    [classesList, meetLinkClassId],
  );

  function copyToClipboard(text, label) {
    if (!text) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text)
        .then(() => showToast('success', 'Copied', `${label} copied to clipboard.`))
        .catch(() => showToast('error', 'Copy failed', 'Could not access the clipboard.'));
    } else {
      showToast('error', 'Copy failed', 'Clipboard is not available in this browser.');
    }
  }

  // POST /{id}/youtube/provision (§6.4). force=true regenerates the broadcast.
  async function handleProvision(cls, force = false) {
    try {
      const updated = await provisionYoutube(cls.id, { force });
      replaceClass(updated);
      showToast('success', 'Stream provisioned', 'YouTube broadcast created and bound. OBS credentials are ready.');
    } catch (err) {
      const e = liveClassError(err);
      showToast('error', 'Provisioning failed', e.message);
    }
  }

  // POST /{id}/youtube/rotate-key (§6.4) — new stream key, same broadcast.
  async function handleRotateKey(cls) {
    if (!cls.youtube || !cls.youtube.provisioned_at) return;
    const ok = await confirmDialog({
      title: 'Rotate Stream Key',
      message: 'Rotate the stream key? This invalidates the key currently configured in OBS — the teacher will need to paste the new one.',
      confirmLabel: 'Rotate Key', confirmIcon: 'ti-reload', danger: true,
    });
    if (!ok) return;
    try {
      const updated = await rotateYoutubeKey(cls.id);
      replaceClass(updated);
      setShowStreamKey(true);
      showToast('success', 'Key rotated', 'A new stream key was generated. Update OBS with the new key.');
    } catch (err) {
      const e = liveClassError(err);
      showToast('error', 'Rotate failed', e.message);
    }
  }

  function openStreamSetup(cls) {
    setShowStreamKey(false);
    setObsClassId(cls.id);
  }

  // Search, status / mode filters, sorting and paging are all done by the API.
  const filteredClasses = classesList;
  const paginatedClasses = classesList;

  // ── Pagination derivations ────────────────────────────────────────────────
  const totalPages = Math.max(1, Math.ceil(totalClasses / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const startIndex = totalClasses === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const endIndex = Math.min((safePage - 1) * pageSize + classesList.length, totalClasses);

  // Reset to the first page whenever the filters change the result set.
  useEffect(() => {
    setCurrentPage(1);
  }, [debouncedSearchQuery, statusFilter, modeFilter]);

  async function handleAction(cls, actionName) {
    if (actionName === 'cancel') {
      const live = cls.status === 'live';
      const ok = await confirmDialog({
        title: 'Cancel Class',
        message: live
          ? `Cancel "${cls.title}" while it is live? The room closes for the host and every participant, and the class is marked cancelled instead of completed. This cannot be undone.`
          : `Cancel "${cls.title}"? Students will no longer see it, and it cannot be scheduled again.`,
        confirmLabel: 'Cancel Class', cancelLabel: 'Keep Class', confirmIcon: 'ti-close', danger: true,
      });
      if (!ok) return;
      try {
        await cancelLiveClass(cls.id);
        showToast('success', 'Class Cancelled', `"${cls.title}" has been cancelled.`);
        loadClasses();
      } catch (err) {
        const e = liveClassError(err);
        showToast('error', 'Cancel failed', e.message);
      }
    } else if (actionName === 'launch') {
      const ahead = cls.scheduled_at && new Date(cls.scheduled_at).getTime() > Date.now();
      const ok = await confirmDialog({
        title: 'Go Live Now',
        message: `Start "${cls.title}" now? The room opens to students straight away${ahead ? `, ahead of its scheduled time (${formatDateTime(cls.scheduled_at)})` : ''}. To stop it afterwards you have to end the class.`,
        confirmLabel: 'Go Live Now', confirmIcon: 'ti-player-play',
      });
      if (!ok) return;
      try {
        const updated = await launchLiveClass(cls.id);
        replaceClass(updated);
        showToast('success', 'Class Live', `"${cls.title}" is now live.`);
      } catch (err) {
        const e = liveClassError(err);
        showToast('error', 'Launch failed', e.message);
      }
    } else if (actionName === 'end') {
      const ok = await confirmDialog({
        title: 'End Class',
        message: `End "${cls.title}" now? The live session closes for the host and every participant, and it cannot be reopened.`,
        confirmLabel: 'End Class', confirmIcon: 'ti-player-stop', danger: true,
      });
      if (!ok) return;
      try {
        const updated = await endLiveClass(cls.id);
        replaceClass(updated);
        showToast('success', 'Class Ended', `"${cls.title}" was ended for the host and all participants.`);
      } catch (err) {
        const e = liveClassError(err);
        showToast('error', 'End failed', e.message);
      }
    } else if (actionName === 'feedback') {
      navigate('/feedback-summary');
    } else if (actionName === 'plan-activity') {
      navigate(`/live-class-activity-planner?classId=${cls.id}`);
    } else if (actionName === 'stream-setup') {
      openStreamSetup(cls);
    } else if (actionName === 'host-access') {
      setHostAccessClass(cls);
    } else if (actionName === 'attendance') {
      setAttendanceClass(cls);
    } else if (actionName === 'meet-link') {
      setMeetLinkClassId(cls.id);
    } else if (actionName === 'waiting-room') {
      setWaitingRoomClass(cls);
    } else if (actionName === 'reschedule') {
      setRescheduleAt(toLocalInputValue(cls.scheduled_at));
      setRescheduleError(null);
      setRescheduleClass(cls);
    } else if (actionName === 'edit') {
      openEditForm(cls);
    }
  }

  function resetForm() {
    setFormTitle('');
    setFormHost('');
    setFormAudience(AUDIENCE_ALL);
    setFormBatchIds([]);
    setFormSessionType(SESSION_WEBINAR);
    setFormMeetUrl('');
    setFormIsInstant(false);
    setFormScheduledAt('');
    setFormDuration(60);
    setTglStrictModeration(false);
    setTglAutoFeedback(false);
    setTglAskToJoin(false);
    setFormErrors({});
  }

  function openCreateForm() {
    setEditingClass(null);
    setFormErrors({});
    setShowCreateModal(true);
  }

  // The Schedule Live form, filled with a class that has not started yet.
  function openEditForm(cls) {
    setFormTitle(cls.title || '');
    setFormHost(hostKeyOf(cls));
    setFormAudience(AUDIENCE_LABEL[cls.audience_type] ? cls.audience_type : '');
    setFormBatchIds(Array.isArray(cls.batches) ? cls.batches.map(Number) : []);
    setFormSessionType(cls.mode === 'meet' ? SESSION_CLASSROOM : SESSION_WEBINAR);
    setFormMeetUrl('');
    setFormIsInstant(false);
    setFormScheduledAt(toLocalInputValue(cls.scheduled_at));
    setFormDuration(Number(cls.duration_minutes) > 0 ? Number(cls.duration_minutes) : '');
    setTglStrictModeration(Boolean(cls.strict_moderation));
    setTglAutoFeedback(Boolean(cls.auto_feedback));
    setTglAskToJoin(Boolean(cls.ask_to_join));
    setFormErrors({});
    setEditingClass(cls);
    setShowCreateModal(true);
  }

  // Closing an edit drops what was typed, so the next "Schedule Live" starts empty.
  function closeForm() {
    if (submitLockRef.current) return;
    setShowCreateModal(false);
    if (editingClass) {
      resetForm();
      setEditingClass(null);
    }
  }

  function clearFormError(slot) {
    setFormErrors((current) => (current[slot] ? { ...current, [slot]: null } : current));
  }

  // Show a problem on its field, and as a toast in case the field is scrolled out of view.
  function failForm(slot, message, title = 'Check the form') {
    if (slot) setFormErrors((current) => ({ ...current, [slot]: message }));
    showToast('error', title, message);
  }

  // A validation error from the server goes onto its field; anything else is a toast.
  function showFormServerError(e, title) {
    const problem = liveClassFieldError(e);
    if (problem) failForm(formSlotFor(problem.field), problem.message, title);
    else showToast('error', title, e.message);
  }

  // PATCH /admin/live-classes/{id} { scheduled_at } — only a class that has
  // not started can be moved, and only to a time that is still ahead.
  async function handleRescheduleSubmit(e) {
    e.preventDefault();
    if (!rescheduleClass || rescheduleLockRef.current) return;
    if (!rescheduleAt) { setRescheduleError('Start time is required.'); return; }
    const problem = startTimeProblem(rescheduleAt);
    if (problem) { setRescheduleError(problem); return; }
    if (rescheduleAt === toLocalInputValue(rescheduleClass.scheduled_at)) {
      setRescheduleError('This is the current start time. Pick a different one.');
      return;
    }
    rescheduleLockRef.current = true;
    setRescheduling(true);
    setRescheduleError(null);
    try {
      const updated = await updateLiveClass(rescheduleClass.id, { scheduled_at: fromLocalInputValue(rescheduleAt).toISOString() });
      replaceClass(updated);
      showToast('success', 'Class Rescheduled', `"${rescheduleClass.title}" now starts ${formatDateTime(updated?.scheduled_at)}.`);
      // Saved here, but the YouTube broadcast kept its old time.
      if (updated?.youtube_sync_error) showToast('error', 'YouTube not updated', updated.youtube_sync_error, 12000);
      setRescheduleClass(null);
    } catch (err) {
      const e2 = liveClassError(err);
      // A problem with the time is shown on the field; anything else as a toast.
      if (liveClassFieldError(e2)) setRescheduleError(liveClassErrorText(e2));
      else showToast('error', 'Reschedule failed', e2.message);
    } finally {
      rescheduleLockRef.current = false;
      setRescheduling(false);
    }
  }

  // POST /admin/live-classes for a new class; PATCH /admin/live-classes/{id}
  // with the editable fields for a class being edited (the session type and
  // streaming mode are fixed when a class is created).
  async function handleCreateSubmit(e) {
    e.preventDefault();
    if (submitLockRef.current) return;
    const editing = editingClass;
    const title = formTitle.trim();
    if (!title) return failForm('title', 'Class title is required.');

    const body = {
      title,
      // These describe the live room participants get, not the video.
      strict_moderation: tglStrictModeration,
      auto_feedback: tglAutoFeedback,
      ask_to_join: tglAskToJoin,
    };
    if (formDuration !== '') {
      body.duration_minutes = Number(formDuration);
      body.duration_label = durationLabel(Number(formDuration));
    }

    // Host: always for a new class; for an edit only when another one was picked.
    if (!editing || formHost !== hostKeyOf(editing)) {
      const [hostType, hostRefId] = formHost.split(':');
      const hostPerson = (hostType === 'MENTOR' ? mentors : instructors).find((p) => String(p.id) === hostRefId);
      if (!hostPerson) return failForm('host', 'Please select a host.');
      body.host_name = hostPerson.name;
      body.host_type = hostType;
      body.host_ref_id = hostPerson.id;
    }

    // Audience: always for a new class; for an edit only when it was changed.
    const sortedIds = (ids) => [...ids].map(Number).sort((a, b) => a - b).join(',');
    const audienceChanged = !editing
      || formAudience !== (AUDIENCE_LABEL[editing.audience_type] ? editing.audience_type : '')
      || (formAudience === AUDIENCE_BATCH && sortedIds(formBatchIds) !== sortedIds(editing.batches || []));
    if (audienceChanged) {
      body.audience_type = formAudience;
      if (formAudience === AUDIENCE_BATCH) {
        const picked = batches.filter((b) => formBatchIds.includes(b.id));
        if (picked.length === 0) return failForm('audience', 'Please pick at least one batch.');
        body.participants_label = batchesLabel(picked.map((b) => b.name));
        body.batches = picked.map((b) => b.id);
      } else {
        body.participants_label = AUDIENCE_LABEL[formAudience];
        if (editing) body.batches = []; // the class is no longer for particular batches
      }
    }

    // Start time: only a time that is still ahead. An edit that leaves the
    // time alone does not send it, so a class whose time has passed can still
    // be saved.
    const timeChanged = !editing || formScheduledAt !== toLocalInputValue(editing.scheduled_at);
    if (!formIsInstant && timeChanged) {
      if (!formScheduledAt) return failForm('time', 'Start time is required.');
      const problem = startTimeProblem(formScheduledAt);
      if (problem) return failForm('time', problem);
      body.scheduled_at = fromLocalInputValue(formScheduledAt).toISOString();
    }

    if (editing) {
      submitLockRef.current = true;
      setSubmitting(true);
      try {
        const updated = await updateLiveClass(editing.id, body);
        replaceClass(updated);
        showToast('success', 'Class Updated', `"${updated?.title || title}" was saved.`);
        // Saved here, but the YouTube broadcast kept its old title or time.
        if (updated?.youtube_sync_error) showToast('error', 'YouTube not updated', updated.youtube_sync_error, 12000);
        setShowCreateModal(false);
        setEditingClass(null);
        resetForm();
      } catch (err) {
        const e2 = liveClassError(err);
        showFormServerError(e2, 'Could not save changes');
        // The class changed underneath (started, ended, cancelled): show where it stands now.
        if (e2.status === 409 || e2.status === 404) loadClasses();
      } finally {
        submitLockRef.current = false;
        setSubmitting(false);
      }
      return;
    }

    const meetUrl = formMode === 'meet' ? formMeetUrl.trim() : '';
    if (meetUrl && !MEET_URL.test(meetUrl)) {
      return failForm('meet', 'Enter a Google Meet link, like https://meet.google.com/abc-defg-hij, or leave it empty.');
    }
    body.session_type = formSessionType;
    body.mode = formMode;
    body.is_instant = formIsInstant;
    // Webinar mode is the session type: on for a webinar, off for a live classroom.
    body.webinar_mode = formSessionType === SESSION_WEBINAR;
    if (meetUrl) body.meet_url = meetUrl;

    submitLockRef.current = true;
    setSubmitting(true);
    try {
      const created = await createLiveClass(body);
      setClassesList((current) => [created, ...current.filter((c) => c.id !== created.id)]);
      setTotalClasses((n) => n + 1);
      setShowCreateModal(false);
      if (created.status === 'created') {
        // A live classroom with no Google Meet link yet: that is the next step.
        showToast('success', 'Class Created', `"${title}" is saved. Add its Google Meet link to schedule it.`);
        setMeetLinkClassId(created.id);
      } else {
        showToast('success', 'Class Created', `"${title}" is successfully added.`);
        // The next thing the admin needs is the link and secret to send the host.
        setHostAccessClass(created);
      }
      resetForm();
    } catch (err) {
      const e2 = liveClassError(err);
      if (isStreamSetupError(e2.code)) {
        // The class exists, with status "Created"; only its YouTube broadcast
        // or Google Meet could not be set up. The form is closed and emptied
        // so that it cannot be submitted a second time, and the page says
        // where to finish the set-up.
        const menu = formMode === 'meet' ? 'Google Meet Link' : 'Stream Setup (OBS)';
        setShowCreateModal(false);
        resetForm();
        const saved = e2.extra.class_id ? await getLiveClass(e2.extra.class_id).catch(() => null) : null;
        if (saved) {
          setClassesList((current) => [saved, ...current.filter((c) => c.id !== saved.id)]);
          setTotalClasses((n) => n + 1);
        } else {
          loadClasses();
        }
        setStreamNotice({ id: saved?.id || e2.extra.class_id || null, title, mode: formMode, reason: e2.message, cls: saved });
        showToast('error', 'Class created, stream not set up', `"${title}" is saved as "Created". Open ${menu} from its row menu to finish. Do not schedule it again.`);
      } else if (e2.code === 'duplicate_class') {
        // The same class went through a moment ago: show it instead of adding another.
        showToast('error', 'Class already created', e2.message);
        loadClasses();
      } else {
        showFormServerError(e2, 'Could not create class');
      }
    } finally {
      submitLockRef.current = false;
      setSubmitting(false);
    }
  }

  // Open the place where a class's stream is set up, from the notice above the table.
  function openStreamNotice() {
    if (!streamNotice || !streamNotice.id) return;
    if (streamNotice.cls) {
      setClassesList((current) => (current.some((c) => c.id === streamNotice.id) ? current : [streamNotice.cls, ...current]));
    }
    if (streamNotice.mode === 'meet') {
      setMeetLinkClassId(streamNotice.id);
    } else {
      setShowStreamKey(false);
      setObsClassId(streamNotice.id);
    }
  }

  // The notice goes once that class has its stream (it is no longer "Created").
  const streamNoticeClass = streamNotice ? classesList.find((c) => c.id === streamNotice.id) : null;
  const showStreamNotice = Boolean(streamNotice) && (!streamNoticeClass || streamNoticeClass.status === 'created');

  // What the form shows for the class being edited.
  const editingHostKey = hostKeyOf(editingClass);
  const editingHostListed = !editingClass || !editingHostKey
    || (editingHostKey.startsWith('MENTOR:') ? mentors : instructors).some((p) => `${editingHostKey.split(':')[0]}:${p.id}` === editingHostKey);
  const shownMode = editingClass ? editingClass.mode : formMode;
  const durationOptions = formDuration !== '' && !DURATION_OPTIONS.includes(Number(formDuration))
    ? [...DURATION_OPTIONS, Number(formDuration)].sort((a, b) => a - b)
    : DURATION_OPTIONS;
  const startTimeChanged = !editingClass || formScheduledAt !== toLocalInputValue(editingClass.scheduled_at);
  const startTimeError = formErrors.time || (!formIsInstant && startTimeChanged ? startTimeProblem(formScheduledAt) : null);
  const rescheduleProblem = rescheduleError || (rescheduleClass ? startTimeProblem(rescheduleAt) : null);
  const nowInputValue = toLocalInputValue(new Date());

  const hasActiveFilters = Boolean(statusFilter || modeFilter);

  function clearFilters() {
    setStatusFilter('');
    setModeFilter('');
  }

  return (
    <section className="courses-list-page exam-attempt-report-page data-table-page" style={{ position: 'relative', minHeight: '100vh', paddingBottom: '40px' }}>

      {/* ── Standard Page Header ── */}
      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="fa fa-video-camera" /></span>
          <div>
            <h2>Live Class Scheduler</h2>
            <p>Schedule, manage, and monitor live streaming classes and interactive webinars.</p>
          </div>
        </div>
        <button type="button" className="page-action-button" onClick={openCreateForm}>
          <Icon className="ti ti-video-clapper" /> Schedule Live
        </button>
      </div>

      {/* ── Search bar + quick filters (standard) ── */}
      <div className="filter-bar">
        <SearchBar value={searchQuery} onChange={setSearchQuery} placeholder="Search by title or host..." />
        <FilterDropdown
          label="All Statuses"
          ariaLabel="Filter by status"
          value={statusFilter}
          options={[{ value: '', label: 'All Statuses' }, ...STATUS_FILTER_OPTIONS]}
          onChange={(value) => setStatusFilter(value)}
        />
        <FilterDropdown
          label="All Modes"
          ariaLabel="Filter by mode"
          value={modeFilter}
          options={[
            { value: '', label: 'All Modes' },
            { value: 'youtube', label: 'YouTube Live' },
            { value: 'meet', label: 'Google Meet' },
            { value: 'system', label: 'System' },
          ]}
          onChange={(value) => setModeFilter(value)}
        />
        {hasActiveFilters && (
          <button type="button" className="filter-clear-btn" onClick={clearFilters}>
            <Icon className="ti ti-reload" /> Clear
          </button>
        )}
      </div>

      {showStreamNotice && (
        <div role="alert" style={{ margin: '16px 0 0', fontSize: '13px', color: 'var(--warning)', background: 'var(--amber-98)', border: '1px solid var(--warning-line)', borderRadius: '10px', padding: '12px 14px', display: 'flex', gap: '10px', alignItems: 'flex-start' }}>
          <Icon className="ti ti-alert-triangle" style={{ marginTop: '2px' }} />
          <div style={{ flex: 1 }}>
            <strong>&ldquo;{streamNotice.title}&rdquo; was created, but its {streamNotice.mode === 'meet' ? 'Google Meet link' : 'YouTube stream'} is not set up yet.</strong>
            <div style={{ marginTop: '4px' }}>
              {streamNotice.reason} The class is in the list below with status &ldquo;Created&rdquo;. To finish, open{' '}
              <strong>{streamNotice.mode === 'meet' ? 'Google Meet Link' : 'Stream Setup (OBS)'}</strong> from its row menu. Do not schedule it again: that would add a second class.
            </div>
          </div>
          {streamNotice.id && (
            <button type="button" className="btn btn-default" onClick={openStreamNotice}>
              <Icon className={streamNotice.mode === 'meet' ? 'ti ti-video-clapper' : 'ti ti-brand-youtube'} /> {streamNotice.mode === 'meet' ? 'Add Google Meet Link' : 'Open Stream Setup'}
            </button>
          )}
          <button type="button" className="btn btn-default" onClick={() => setStreamNotice(null)} aria-label="Dismiss">
            <Icon className="ti ti-close" /> Dismiss
          </button>
        </div>
      )}

      {/* ── Table (Exam-attempt-report style) ── */}
      {loadError ? (
        <div className="ear-empty-state" style={{ background: 'var(--panel)', border: '1px solid var(--line)', marginTop: '24px' }}>
          <Icon className="ti ti-alert-triangle" style={{ color: 'var(--rose-55)' }} />
          <h4>Could not load live classes</h4>
          <p>{loadError}</p>
          <button type="button" onClick={loadClasses} style={{ marginTop: '8px', background: '#005f73', color: 'white', border: 'none', padding: '8px 16px', borderRadius: '8px', cursor: 'pointer', fontWeight: 'bold' }}>
            <Icon className="ti ti-reload" /> Retry
          </button>
        </div>
      ) : (loading || filteredClasses.length > 0) ? (
        <div className="students-table-container" style={{ background: 'var(--panel)', border: '1px solid var(--line)' }}>
          <table className={`students-table ${loading ? 'thead-loading' : ''}`}>
            <thead>
              <tr>
                <th>Title</th>
                <th>Host</th>
                <th>Participants</th>
                <th>Status</th>
                <th>Scheduled Time / Live</th>
                <th>Duration</th>
                <th>Mode</th>
                <th>Rating</th>
                <th style={{ width: 50 }} aria-label="Actions" />
              </tr>
            </thead>
            {loading ? (
            <tbody>
              {Array.from({ length: 8 }, (_, i) => (
                <tr key={`sk-${i}`}>
                  {Array.from({ length: 9 }, (_, j) => (
                    <td key={j}><div className="table-skeleton medium" /></td>
                  ))}
                </tr>
              ))}
            </tbody>
            ) : (
            <tbody>
              {paginatedClasses.map((cls) => (
                <tr key={cls.id}>
                  <td>
                    <strong>{cls.title}</strong>
                  </td>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <div style={{ width: 24, height: 24, borderRadius: '50%', background: '#005f73', color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '10px' }}>
                        {(cls.host_name || '??').slice(0, 2).toUpperCase()}
                      </div>
                      {cls.host_name}
                    </div>
                  </td>
                  <td className="ear-td-muted">
                    <span style={{ display: 'inline-block', background: 'var(--bg)', padding: '4px 8px', borderRadius: '4px', fontSize: '12px' }}>
                      {cls.participants_label}
                    </span>
                  </td>
                  <td>
                    {cls.status === 'live' && <span className="status-pill status-danger"><span className="pulsing-dot" style={{ display: 'inline-block', width: '6px', height: '6px', borderRadius: '50%', background: '#d1174a', marginRight: '4px', animation: 'blink 1.5s infinite' }}></span>Live Now</span>}
                    {cls.status === 'created' && <span className="status-pill status-draft" title={cls.mode === 'meet' ? 'Add the Google Meet link to schedule it' : 'Set up the stream to schedule it'}>Created</span>}
                    {cls.status === 'scheduled' && <span className="status-pill status-upcoming">Scheduled</span>}
                    {cls.status === 'completed' && <span className="status-pill status-completed">Completed</span>}
                    {cls.status === 'cancelled' && <span className="status-pill status-inactive">Cancelled</span>}
                    {!KNOWN_STATUSES.includes(cls.status) && (
                      <span className="status-pill status-draft" title="A status from an older version of the scheduler. Find these rows under the Other status filter.">
                        {rawStatusLabel(cls.status)}
                      </span>
                    )}
                  </td>
                  <td className="ear-td-datetime"><ClassTimeCell cls={cls} onAction={handleAction} /></td>
                  <td>{cls.duration_label}</td>
                  <td>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'flex-start' }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                        {cls.mode === 'youtube' && <Icon className="ti ti-brand-youtube" style={{ color: 'var(--rose-55)' }} />}
                        {MODE_LABEL[cls.mode] || cls.mode}
                      </span>
                      {cls.mode === 'meet' && cls.status !== 'cancelled' && (
                        cls.meet?.meet_url ? (
                          <span style={{ fontSize: '10px', fontWeight: 'bold', textTransform: 'uppercase', color: 'var(--info)', background: 'var(--info-bg)', padding: '2px 6px', borderRadius: '4px' }}>
                            Link Set
                          </span>
                        ) : (
                          <span style={{ fontSize: '10px', fontWeight: 'bold', textTransform: 'uppercase', color: 'var(--orange-56)', background: 'var(--warning-bg)', padding: '2px 6px', borderRadius: '4px' }}>
                            No Link
                          </span>
                        )
                      )}
                      {cls.mode === 'youtube' && cls.status !== 'cancelled' && (
                        cls.youtube && cls.youtube.provisioned_at ? (
                          <span style={{ fontSize: '10px', fontWeight: 'bold', textTransform: 'uppercase', color: 'var(--info)', background: 'var(--info-bg)', padding: '2px 6px', borderRadius: '4px' }}>
                            {YT_LIFECYCLE_LABEL[cls.youtube.lifecycle_status] || 'Provisioned'}
                          </span>
                        ) : (
                          <span style={{ fontSize: '10px', fontWeight: 'bold', textTransform: 'uppercase', color: 'var(--orange-56)', background: 'var(--warning-bg)', padding: '2px 6px', borderRadius: '4px' }}>
                            Not Provisioned
                          </span>
                        )
                      )}
                    </div>
                  </td>
                  <td><StarRating rating={cls.rating} /></td>
                  <td>
                    <KebabMenu cls={cls} onAction={handleAction} />
                  </td>
                </tr>
              ))}
            </tbody>
            )}
          </table>

          {/* Pagination */}
          <div className="pagination-container">
            <div className="pagination-info">
              <span>Showing {startIndex} to {endIndex} of {totalClasses} entries</span>
              <Select
                className="page-size-select"
                value={pageSize}
                onChange={(event) => { setPageSize(Number(event.target.value)); setCurrentPage(1); }}
              >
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
                  : (
                    <button
                      key={page}
                      type="button"
                      className={`pagination-btn${safePage === page ? ' active' : ''}`}
                      onClick={() => setCurrentPage(page)}
                    >
                      {page}
                    </button>
                  )
              ))}
              <button type="button" className="pagination-btn" disabled={safePage === totalPages} onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}>
                Next <Icon className="ti ti-angle-right" />
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="ear-empty-state" style={{ background: 'var(--panel)', border: '1px solid var(--line)', marginTop: '24px' }}>
          <Icon className="ti ti-search" />
          <h4>No live classes found</h4>
          <p>No classes match the search and filters. Schedule one to get started!</p>
        </div>
      )}

      {/* ── Create Modal ── */}
      {showCreateModal && (
        <div className="crispr-modal-backdrop active is-drawer drawer-wide" role="presentation" onClick={closeForm}>
          <div className="crispr-modal-dialog" style={{ maxWidth: '620px' }} role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <div className="crispr-modal-header">
              <h3>
                {editingClass
                  ? <><Icon className="ti ti-pencil" /> Edit Live Class</>
                  : <><Icon className="ti ti-video-clapper" /> Schedule Live Class</>}
              </h3>
              <button type="button" className="crispr-modal-close" onClick={closeForm}>
                <Icon className="ti ti-close" />
              </button>
            </div>
            <form onSubmit={handleCreateSubmit} style={{ display: 'contents' }}>
              <div className="crispr-modal-body">
                <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <label style={{ fontWeight: 'bold', fontSize: '13px' }}>Class Title <span style={{ color: 'var(--rose-55)' }}>*</span></label>
                    <input
                      type="text"
                      className="ear-filter-input"
                      value={formTitle}
                      onChange={(e) => { setFormTitle(e.target.value); clearFormError('title'); }}
                      placeholder="e.g. Physics Revision Class"
                      maxLength={200}
                      autoFocus
                      required
                    />
                    <FieldError message={formErrors.title} />
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <label style={{ fontWeight: 'bold', fontSize: '13px' }}>Host (Instructor) <span style={{ color: 'var(--rose-55)' }}>*</span></label>
                    <Select
                      className="ear-filter-input"
                      value={formHost}
                      onChange={(e) => { setFormHost(e.target.value); clearFormError('host'); }}
                      disabled={optionsLoading}
                      required={!editingClass || Boolean(editingHostKey)}
                    >
                      <option value="">
                        {optionsLoading
                          ? 'Loading hosts…'
                          : (editingClass && !editingHostKey && editingClass.host_name ? `Keep ${editingClass.host_name}` : 'Select who will run the class')}
                      </option>
                      {/* The class's host when it is no longer in the lists below (e.g. made inactive). */}
                      {editingClass && editingHostKey && !editingHostListed && !optionsLoading && (
                        <option value={editingHostKey}>{editingClass.host_name} (current host)</option>
                      )}
                      {instructors.length > 0 && (
                        <optgroup label="Instructors">
                          {instructors.map((p) => <option key={`INSTRUCTOR:${p.id}`} value={`INSTRUCTOR:${p.id}`}>{p.name}</option>)}
                        </optgroup>
                      )}
                      {mentors.length > 0 && (
                        <optgroup label="Mentors">
                          {mentors.map((p) => <option key={`MENTOR:${p.id}`} value={`MENTOR:${p.id}`}>{p.name}</option>)}
                        </optgroup>
                      )}
                    </Select>
                    <FieldError message={formErrors.host} />
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }} role="radiogroup" aria-label="Participants">
                    <span style={{ fontWeight: 'bold', fontSize: '13px' }}>Participants</span>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
                      {AUDIENCE_OPTIONS.map((o) => {
                        const active = formAudience === o.value;
                        return (
                          <label
                            key={o.value}
                            style={{
                              display: 'flex', flexDirection: 'column', gap: '2px', padding: '10px 12px', borderRadius: '8px', cursor: 'pointer',
                              border: `1px solid ${active ? '#005f73' : 'var(--line)'}`, background: active ? 'var(--brand-50)' : 'var(--panel)',
                            }}
                          >
                            <span style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 'bold', fontSize: '13px' }}>
                              <input type="radio" name="lc-audience" value={o.value} checked={active} onChange={() => { setFormAudience(o.value); clearFormError('audience'); }} />
                              {o.label}
                            </span>
                            <span style={{ fontSize: '11px', color: 'var(--muted)' }}>{o.hint}</span>
                          </label>
                        );
                      })}
                    </div>
                    {editingClass && formAudience === '' && (
                      <span style={{ fontSize: '11px', color: 'var(--muted)' }}>
                        This class uses an older audience setting ({editingClass.participants_label || editingClass.audience_type}). It stays as it is unless you pick one of the options above.
                      </span>
                    )}
                    {formAudience === AUDIENCE_BATCH && (
                      <MultiSelectDropdown
                        value={formBatchIds}
                        onChange={(ids) => { setFormBatchIds(ids); clearFormError('audience'); }}
                        options={batches.map((b) => b.id)}
                        getLabel={(id) => { const batch = batches.find((b) => b.id === id); return batch?.label || batch?.name || `Batch ${id}`; }}
                        allLabel={optionsLoading ? 'Loading batches…' : 'Pick one or more batches'}
                        plural="batches"
                        searchPlaceholder="Search batches…"
                        disabled={optionsLoading || batches.length === 0}
                        buttonClassName="ear-filter-input"
                        joinSelected
                        panelZIndex={100000}
                      />
                    )}
                    <FieldError message={formErrors.audience} />
                  </div>

                  {optionsErrors.length > 0 && !optionsLoading && (
                    <div style={{ fontSize: '12px', color: 'var(--danger)', background: 'var(--danger-bg)', border: '1px solid var(--danger-line)', borderRadius: '8px', padding: '10px 12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
                      <span>{optionsErrors.join(' ')}</span>
                      <button type="button" className="btn btn-default" onClick={() => setOptionsAttempt((n) => n + 1)}>
                        <Icon className="ti ti-reload" /> Retry
                      </button>
                    </div>
                  )}

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }} role="radiogroup" aria-label="Session type">
                    <span style={{ fontWeight: 'bold', fontSize: '13px' }}>Session Type</span>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '8px' }}>
                      {SESSION_TYPES.map((t) => {
                        const active = formSessionType === t.value;
                        return (
                          <label
                            key={t.value}
                            style={{
                              display: 'flex', flexDirection: 'column', gap: '2px', padding: '10px 12px', borderRadius: '8px', cursor: editingClass ? 'not-allowed' : 'pointer',
                              border: `1px solid ${active ? '#005f73' : 'var(--line)'}`, background: active ? 'var(--brand-50)' : 'var(--panel)',
                              opacity: editingClass && !active ? 0.55 : 1,
                            }}
                          >
                            <span style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 'bold', fontSize: '13px' }}>
                              <input type="radio" name="lc-session-type" value={t.value} checked={active} disabled={Boolean(editingClass)} onChange={() => setFormSessionType(t.value)} />
                              {t.label}
                            </span>
                            <span style={{ fontSize: '11px', color: 'var(--muted)' }}>{t.hint}</span>
                          </label>
                        );
                      })}
                    </div>
                    {editingClass && (
                      <span style={{ fontSize: '11px', color: 'var(--muted)' }}>
                        <Icon className="ti ti-lock" /> The session type and streaming mode are fixed once a class is created{editingClass.stream_ready ? ' (its stream is already set up)' : ''}. To change them, cancel this class and schedule a new one.
                      </span>
                    )}
                  </div>

                  {formMode === 'meet' && audienceSize && audienceSize.count > (audienceSize.meet_limit || MEET_LIMIT) && (
                    <div role="alert" style={{ fontSize: '12px', color: 'var(--warning)', background: 'var(--amber-98)', border: '1px solid var(--warning-line)', borderRadius: '8px', padding: '10px 12px', display: 'flex', gap: '8px', alignItems: 'flex-start' }}>
                      <Icon className="ti ti-alert-triangle" style={{ marginTop: '1px' }} />
                      <span style={{ flex: 1 }}>
                        This audience has <strong>{audienceSize.count}</strong> students, but Google Meet takes {audienceSize.meet_limit || MEET_LIMIT}. The rest would be turned away once the room is full.
                      </span>
                      {!editingClass && <button type="button" className="btn btn-default" onClick={() => setFormSessionType(SESSION_WEBINAR)}>Use Webinar</button>}
                    </div>
                  )}

                  <div style={{ display: 'flex', gap: '16px' }}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', flex: 1 }}>
                      <label style={{ fontWeight: 'bold', fontSize: '13px' }}>Streaming Mode</label>
                      <Select
                        className="ear-filter-input"
                        value={shownMode}
                        disabled={Boolean(editingClass)}
                        onChange={(e) => setFormSessionType(SESSION_TYPES.find((t) => t.mode === e.target.value).value)}
                      >
                        <option value="youtube">YouTube Live (private)</option>
                        <option value="meet">Google Meet</option>
                        {editingClass && editingClass.mode === 'system' && <option value="system">System</option>}
                      </Select>
                      <span style={{ fontSize: '11px', color: 'var(--muted)' }}>
                        {editingClass
                          ? 'Cannot be changed after the class is created.'
                          : formMode === 'meet'
                            ? `Up to ${audienceSize?.meet_limit || MEET_LIMIT} people. Opens in Google Meet from the live room.`
                            : 'Created on the connected channel when you save. Not listed on YouTube; shown only inside the class.'}
                      </span>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', flex: 1 }}>
                      <label style={{ fontWeight: 'bold', fontSize: '13px' }}>Duration</label>
                      <Select className="ear-filter-input" value={formDuration} onChange={(e) => { setFormDuration(e.target.value === '' ? '' : Number(e.target.value)); clearFormError('duration'); }}>
                        {formDuration === '' && <option value="">Not set</option>}
                        {durationOptions.map((m) => <option key={m} value={m}>{durationLabel(m)}</option>)}
                      </Select>
                      <FieldError message={formErrors.duration} />
                    </div>
                  </div>

                  {editingClass && editingClass.mode === 'meet' && (
                    <span style={{ fontSize: '11px', color: 'var(--muted)' }}>
                      The Google Meet link is changed from the row menu, under Google Meet Link.
                    </span>
                  )}

                  {!editingClass && formMode === 'meet' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      <label style={{ fontWeight: 'bold', fontSize: '13px' }} htmlFor="lc-form-meet-url">Google Meet Link <span style={{ fontWeight: 'normal', color: 'var(--muted)' }}>(optional)</span></label>
                      <input
                        id="lc-form-meet-url"
                        type="url"
                        className="ear-filter-input"
                        value={formMeetUrl}
                        onChange={(e) => { setFormMeetUrl(e.target.value); clearFormError('meet'); }}
                        placeholder="https://meet.google.com/abc-defg-hij"
                      />
                      <FieldError message={formErrors.meet} />
                      <span style={{ fontSize: '11px', color: 'var(--muted)' }}>
                        Leave empty to have a meeting created when Google Meet is connected. Otherwise the class is saved as &ldquo;Created&rdquo; until you add the link.
                      </span>
                    </div>
                  )}

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <label style={{ fontWeight: 'bold', fontSize: '13px', display: 'flex', justifyContent: 'space-between' }}>
                      Start Time
                      {!editingClass && (
                        <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 'normal', cursor: 'pointer' }}>
                          <input type="checkbox" checked={formIsInstant} onChange={(e) => { setFormIsInstant(e.target.checked); clearFormError('time'); }} /> Go live instantly
                        </label>
                      )}
                    </label>
                    {/* Only a time that is still ahead. An edit may keep the class's own time, even when that has passed. */}
                    <DateInput
                      type="datetime-local"
                      className="ear-filter-input"
                      value={formScheduledAt}
                      onChange={(e) => { setFormScheduledAt(e.target.value); clearFormError('time'); }}
                      min={startTimeChanged ? nowInputValue : undefined}
                      disabled={formIsInstant}
                      aria-invalid={startTimeError ? 'true' : undefined}
                      style={{ opacity: formIsInstant ? 0.5 : 1, borderColor: startTimeError && !formIsInstant ? 'var(--rose-55)' : undefined }}
                    />
                    {formIsInstant && <span style={{ fontSize: '11px', color: 'var(--muted)' }}>The class starts the moment you create it.</span>}
                    {!formIsInstant && <FieldError message={startTimeError} />}
                    {editingClass && !startTimeChanged && !startTimeError && editingClass.scheduled_at && new Date(editingClass.scheduled_at).getTime() <= Date.now() && (
                      <span style={{ fontSize: '11px', color: 'var(--warning)' }}>This start time has already passed. You can save other changes as it is, or pick a new time that is still ahead.</span>
                    )}
                  </div>

                  <hr style={{ borderTop: '1px solid var(--line)', borderBottom: 'none', margin: '8px 0' }} />

                  <div style={{ fontWeight: 'bold', fontSize: '14px' }}>Live Room Settings</div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                    <label style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', cursor: 'pointer' }}>
                      <input type="checkbox" checked={tglStrictModeration} onChange={(e) => setTglStrictModeration(e.target.checked)} style={{ marginTop: '4px' }} />
                      <div>
                        <div style={{ fontWeight: 'bold', fontSize: '13px' }}>Strict Moderation</div>
                        <div style={{ fontSize: '11px', color: 'var(--muted)' }}>Each participant earns 1 chat credit every 5 minutes; a message costs 1. Emoji reactions stay unlimited.</div>
                      </div>
                    </label>
                    <label style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', cursor: 'pointer' }}>
                      <input type="checkbox" checked={tglAutoFeedback} onChange={(e) => setTglAutoFeedback(e.target.checked)} style={{ marginTop: '4px' }} />
                      <div>
                        <div style={{ fontWeight: 'bold', fontSize: '13px' }}>Auto Send Feedback</div>
                        <div style={{ fontSize: '11px', color: 'var(--muted)' }}>Every participant gets a feedback prompt when the class ends.</div>
                      </div>
                    </label>
                    <label style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', cursor: 'pointer' }}>
                      <input type="checkbox" checked={tglAskToJoin} onChange={(e) => setTglAskToJoin(e.target.checked)} style={{ marginTop: '4px' }} />
                      <div>
                        <div style={{ fontWeight: 'bold', fontSize: '13px' }}>Ask To Join</div>
                        <div style={{ fontSize: '11px', color: 'var(--muted)' }}>Participants wait until the host or an admin lets them in.</div>
                      </div>
                    </label>
                  </div>

                </div>
              </div>
              <div className="crispr-modal-footer">
                <button type="button" className="btn btn-default" disabled={submitting} onClick={closeForm}>
                  <Icon className="ti ti-close" /> Cancel
                </button>
                <button type="submit" className="btn btn-success" disabled={submitting}>
                  <Icon className="ti ti-check" /> {submitting ? 'Saving…' : (editingClass ? 'Save Changes' : (formIsInstant ? 'Launch Live Now' : 'Schedule Class'))}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Reschedule Modal ── */}
      {rescheduleClass && (
        <div className="crispr-modal-backdrop active" role="presentation" onClick={() => { if (!rescheduling) setRescheduleClass(null); }}>
          <div className="crispr-modal-dialog" style={{ maxWidth: '440px' }} role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <div className="crispr-modal-header">
              <h3><Icon className="ti ti-calendar" /> Reschedule &mdash; {rescheduleClass.title}</h3>
              <button type="button" className="crispr-modal-close" disabled={rescheduling} onClick={() => setRescheduleClass(null)}>
                <Icon className="ti ti-close" />
              </button>
            </div>
            <form onSubmit={handleRescheduleSubmit} style={{ display: 'contents' }}>
              <div className="crispr-modal-body">
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <div style={{ fontSize: '12px', color: 'var(--muted)' }}>Currently: {formatDateTime(rescheduleClass.scheduled_at)}</div>
                  <label style={{ fontWeight: 'bold', fontSize: '13px' }}>New Schedule Time <span style={{ color: 'var(--rose-55)' }}>*</span></label>
                  <DateInput
                    type="datetime-local"
                    className="ear-filter-input"
                    value={rescheduleAt}
                    onChange={(e) => { setRescheduleAt(e.target.value); setRescheduleError(null); }}
                    min={nowInputValue}
                    aria-invalid={rescheduleProblem ? 'true' : undefined}
                    style={{ borderColor: rescheduleProblem ? 'var(--rose-55)' : undefined }}
                    required
                    autoFocus
                  />
                  <FieldError message={rescheduleProblem} />
                  <span style={{ fontSize: '11px', color: 'var(--muted)' }}>A class can only be moved to a time that is still ahead.</span>
                </div>
              </div>
              <div className="crispr-modal-footer">
                <button type="button" className="btn btn-default" disabled={rescheduling} onClick={() => setRescheduleClass(null)}>
                  <Icon className="ti ti-close" /> Cancel
                </button>
                <button type="submit" className="btn btn-success" disabled={rescheduling}>
                  <Icon className="ti ti-check" /> {rescheduling ? 'Saving…' : 'Reschedule'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── OBS / YouTube Stream Setup Panel ── */}
      {obsClass && (
        <div className="ear-modal-scrim" style={{ zIndex: 9999, background: 'rgba(0,0,0,0.6)' }} role="presentation" onClick={() => setObsClassId(null)}>
          <div className="ear-modal" style={{ maxWidth: '620px' }} role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <div className="ear-modal-header" style={{ background: '#1e293b', color: 'white' }}>
              <h3><Icon className="ti ti-brand-youtube" style={{ color: '#f87171' }} /> Stream Setup &mdash; {obsClass.title}</h3>
              <button type="button" className="ear-modal-close" style={{ color: 'white' }} onClick={() => setObsClassId(null)}>
                <Icon className="ti ti-close" />
              </button>
            </div>
            <div className="ear-modal-body" style={{ padding: '24px' }}>
              {(!obsClass.youtube || !obsClass.youtube.provisioned_at) ? (
                /* Not provisioned → Provision / Retry (§6.4) */
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '14px', textAlign: 'center', padding: '20px' }}>
                  <div style={{ width: '56px', height: '56px', borderRadius: '50%', background: 'var(--warning-bg)', color: 'var(--orange-56)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '26px' }}>
                    <Icon className="ti ti-alert-triangle" />
                  </div>
                  <div style={{ fontWeight: 'bold', fontSize: '16px' }}>Stream not provisioned</div>
                  <div style={{ fontSize: '13px', color: 'var(--muted)', maxWidth: '380px' }}>
                    This YouTube class has no broadcast yet. Provision the stream to generate the OBS server URL and stream key the teacher needs.
                  </div>
                  <button type="button" onClick={() => handleProvision(obsClass)} style={{ background: '#005f73', color: 'white', border: 'none', padding: '12px 22px', borderRadius: '8px', fontWeight: 'bold', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <Icon className="ti ti-bolt" /> Provision Stream
                  </button>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                  {/* Status row */}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: 'var(--green-98)', border: '1px solid var(--success-line)', borderRadius: '8px', padding: '10px 14px' }}>
                    <span style={{ fontSize: '13px', color: 'var(--teal-32)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <Icon className="ti ti-circle-check" /> Provisioned &middot; Privacy: <strong>Unlisted</strong>
                    </span>
                    <span style={{ fontSize: '11px', fontWeight: 'bold', textTransform: 'uppercase', color: 'var(--info)', background: 'var(--info-bg)', padding: '3px 8px', borderRadius: '4px' }}>
                      {YT_LIFECYCLE_LABEL[obsClass.youtube.lifecycle_status] || 'Ready'}
                    </span>
                  </div>

                  <div style={{ fontWeight: 'bold', fontSize: '13px', color: 'var(--ink)' }}>OBS Studio configuration</div>

                  {/* RTMP server URL */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <label style={{ fontWeight: 'bold', fontSize: '12px', color: 'var(--muted)' }}>Server (RTMP URL)</label>
                    <div style={{ display: 'flex', gap: '8px' }}>
                      <input readOnly value={obsClass.youtube.rtmp_url || ''} style={{ flex: 1, border: '1px solid var(--line)', borderRadius: '8px', padding: '10px 12px', fontFamily: 'monospace', fontSize: '13px', background: 'var(--surface-sunken)' }} />
                      <button type="button" onClick={() => copyToClipboard(obsClass.youtube.rtmp_url, 'RTMP URL')} style={{ border: '1px solid var(--line)', background: 'var(--panel)', padding: '0 14px', borderRadius: '8px', cursor: 'pointer' }} title="Copy"><Icon className="ti ti-copy" /></button>
                    </div>
                  </div>

                  {/* Stream key (masked) */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <label style={{ fontWeight: 'bold', fontSize: '12px', color: 'var(--muted)' }}>Stream Key <span style={{ color: 'var(--rose-55)' }}>(secret)</span></label>
                    <div style={{ display: 'flex', gap: '8px' }}>
                      <input readOnly value={showStreamKey ? (obsClass.youtube.stream_key || '') : maskKey(obsClass.youtube.stream_key)} style={{ flex: 1, border: '1px solid var(--line)', borderRadius: '8px', padding: '10px 12px', fontFamily: 'monospace', fontSize: '13px', background: 'var(--surface-sunken)', letterSpacing: showStreamKey ? 'normal' : '1px' }} />
                      <button type="button" onClick={() => setShowStreamKey((v) => !v)} style={{ border: '1px solid var(--line)', background: 'var(--panel)', padding: '0 14px', borderRadius: '8px', cursor: 'pointer' }} title={showStreamKey ? 'Hide' : 'Reveal'}>
                        <Icon className={showStreamKey ? 'ti ti-eye-off' : 'ti ti-eye'} />
                      </button>
                      <button type="button" onClick={() => copyToClipboard(obsClass.youtube.stream_key, 'Stream key')} style={{ border: '1px solid var(--line)', background: 'var(--panel)', padding: '0 14px', borderRadius: '8px', cursor: 'pointer' }} title="Copy"><Icon className="ti ti-copy" /></button>
                    </div>
                  </div>

                  <hr style={{ borderTop: '1px solid var(--line)', borderBottom: 'none', margin: '4px 0' }} />

                  {/* Watch / embed */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <label style={{ fontWeight: 'bold', fontSize: '12px', color: 'var(--muted)' }}>Embed URL (students)</label>
                    <div style={{ display: 'flex', gap: '8px' }}>
                      <input readOnly value={obsClass.youtube.embed_url || ''} style={{ flex: 1, border: '1px solid var(--line)', borderRadius: '8px', padding: '10px 12px', fontFamily: 'monospace', fontSize: '13px', background: 'var(--surface-sunken)' }} />
                      <button type="button" onClick={() => copyToClipboard(obsClass.youtube.embed_url, 'Embed URL')} style={{ border: '1px solid var(--line)', background: 'var(--panel)', padding: '0 14px', borderRadius: '8px', cursor: 'pointer' }} title="Copy"><Icon className="ti ti-copy" /></button>
                    </div>
                  </div>

                  <div style={{ fontSize: '11px', color: 'var(--warning)', background: 'var(--amber-98)', border: '1px solid var(--warning-line)', borderRadius: '8px', padding: '10px 12px', display: 'flex', gap: '8px' }}>
                    <Icon className="ti ti-shield-lock" style={{ marginTop: '1px' }} />
                    <span>The RTMP URL and stream key are secrets &mdash; share them only with the host. The Unlisted broadcast is link-accessible, so never expose the embed URL outside the class audience.</span>
                  </div>
                </div>
              )}
            </div>
            <div className="ear-modal-footer">
              {obsClass.youtube && obsClass.youtube.provisioned_at && (
                <>
                  <button type="button" className="ear-btn-default" onClick={() => handleRotateKey(obsClass)}>
                    <Icon className="ti ti-refresh" /> Rotate Key
                  </button>
                  <button type="button" className="ear-btn-default" onClick={() => { setShowStreamKey(false); handleProvision(obsClass, true); }}>
                    <Icon className="ti ti-reload" /> Re-provision
                  </button>
                </>
              )}
              <button type="button" style={{ background: '#005f73', color: 'white', border: 'none', padding: '10px 20px', borderRadius: '8px', fontWeight: 'bold', cursor: 'pointer' }} onClick={() => setObsClassId(null)}>Done</button>
            </div>
          </div>
        </div>
      )}

      {hostAccessClass && (
        <HostAccessModal cls={hostAccessClass} onClose={() => setHostAccessClass(null)} showToast={showToast} />
      )}
      {attendanceClass && (
        <AttendanceReportModal cls={attendanceClass} onClose={() => setAttendanceClass(null)} />
      )}
      {meetLinkClass && (
        <MeetLinkModal cls={meetLinkClass} onClose={() => setMeetLinkClassId(null)} onSaved={replaceClass} showToast={showToast} />
      )}
      {waitingRoomClass && (
        <WaitingRoomModal cls={waitingRoomClass} onClose={() => setWaitingRoomClass(null)} showToast={showToast} />
      )}

      <style dangerouslySetInnerHTML={{__html: `
        @keyframes blink {
          0% { opacity: 1; }
          50% { opacity: 0.4; }
          100% { opacity: 1; }
        }
      `}} />
    </section>
  );
}
