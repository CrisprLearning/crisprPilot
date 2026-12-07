import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { apiError } from '../lib/api';
import { batchesApi } from '../lib/batchesApi';
import { BATCH_PHASE_LABELS, batchPhase, formatClock, lockedReason, plural } from '../lib/batchModel';
import { PERMS } from '../lib/permissions';
import { usePageName } from '../lib/pageTitle';
import { usePermission } from '../lib/userStore';
import { downloadCsv, fileSlug, printReport } from '../lib/reportExport';
import useDebouncedValue from '../hooks/useDebouncedValue';
import Avatar from '../components/Avatar';
import Icon from '../components/Icon';
import Select from '../components/Select';
import ToastRegion from '../components/ToastRegion';
import AddStudentsModal from '../components/batch/AddStudentsModal';
import BatchCoursesModal from '../components/batch/BatchCoursesModal';
import BatchStudentsModal from '../components/batch/BatchStudentsModal';
import { RevokedAccessWarning, accessStateOf, formatAccessDay } from '../components/batch/BatchAccessWarnings';
import BatchTeachersModal from '../components/batch/BatchTeachersModal';
import { BatchTimingsView } from '../components/batch/BatchTimingsEditor';
import BatchTimingsModal from '../components/batch/BatchTimingsModal';
import BatchCoverageSummary from '../components/coverage/BatchCoverageSummary';
import './BatchManagementPage.css';
import './BatchDetailPage.css';
import { formatPhone, telHref } from '../lib/phone';
import { formatInstitute, instituteDay, instituteToday } from '../lib/instituteTime';

// The page of one batch (/batch-detail?id=): who is in it, what they have
// access to, how they attend and perform, who teaches it and what was done
// to it. Changes go through the same modals as the Batch Management list.

const FULL_REASON = 'Batch is full. Maximum capacity reached.';

const TABS = [
  { id: 'students', label: 'Students', icon: 'ti-users' },
  { id: 'courses', label: 'Courses', icon: 'ti-book' },
  { id: 'assessments', label: 'Quizzes / Exams', icon: 'ti-clipboard' },
  { id: 'attendance', label: 'Attendance', icon: 'ti-check-box' },
  { id: 'timings', label: 'Timings', icon: 'ti-alarm-clock' },
  { id: 'performance', label: 'Reports / Performance', icon: 'ti-bar-chart' },
  { id: 'teachers', label: 'Teachers', icon: 'ti-id-badge' },
  { id: 'activity', label: 'Activity', icon: 'ti-time', needs: PERMS.BATCHES_VIEW },
];

const DAY = 86400000;

const dash = (value, suffix = '') => (value === null || value === undefined ? '—' : `${value}${suffix}`);

// A calendar day YYYY-MM-DD as the Date of its UTC midnight, so it is written as that same day.
function calendarDay(day) {
  const date = new Date(`${day}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

// Epoch seconds or milliseconds (on the institute's calendar), or YYYY-MM-DD, as "23 Jun 2026".
function formatDate(value, options = { day: 'numeric', month: 'short', year: 'numeric' }) {
  if (!value) return '—';
  if (typeof value === 'number') return formatInstitute(value, options, 'en-GB') || '—';
  const date = calendarDay(value);
  return date ? date.toLocaleDateString('en-GB', { ...options, timeZone: 'UTC' }) : '—';
}

function formatTime(seconds) {
  return seconds ? formatInstitute(seconds, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }, 'en-GB') : '';
}

function formatDateTime(seconds) {
  return seconds ? `${formatDate(seconds)}, ${formatTime(seconds)}` : '—';
}

// "Today", "Yesterday" or the date (on the institute's calendar), for the activity timeline.
function dayLabel(seconds) {
  const days = Math.round((calendarDay(instituteToday()) - calendarDay(instituteDay(seconds))) / DAY);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return formatDate(seconds, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

// A calendarDay() Date back as YYYY-MM-DD.
function inputDate(date) {
  return date.toISOString().slice(0, 10);
}

function percentTone(percent) {
  if (percent === null || percent === undefined) return 'muted';
  if (percent >= 75) return 'good';
  return percent >= 50 ? 'fair' : 'low';
}

function initials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter((part) => /^[\p{L}\p{N}]/u.test(part));
  if (parts.length === 0) return '?';
  return (parts.length > 1 ? `${parts[0][0]}${parts[1][0]}` : parts[0].slice(0, 2)).toUpperCase();
}

/* ───────────────────────────── Shared pieces ───────────────────────────── */

// Loads `load()` whenever `deps` change. While a reload runs the previous
// data stays on screen (`isRefreshing`), so a search or a grant does not
// blank the table.
function useLoader(load, deps) {
  const [state, setState] = useState({ data: null, isLoading: true, isRefreshing: false, error: '' });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let cancelled = false;
    setState((current) => ({ ...current, isLoading: current.data === null, isRefreshing: current.data !== null, error: '' }));
    load()
      .then((data) => { if (!cancelled) setState({ data, isLoading: false, isRefreshing: false, error: '' }); })
      .catch((error) => { if (!cancelled) setState({ data: null, isLoading: false, isRefreshing: false, error: apiError(error, 'Could not load this.').message }); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
  return { ...state, reload: () => setTick((value) => value + 1) };
}

// Rows sorted by one of `columns` ({ key: row => value }); empty values last.
function useSorted(rows, columns, initial) {
  const [sort, setSort] = useState(initial);
  const sorted = useMemo(() => {
    const read = columns[sort.key];
    if (!read) return rows;
    const direction = sort.dir === 'desc' ? -1 : 1;
    return [...rows].sort((a, b) => {
      const x = read(a);
      const y = read(b);
      const xEmpty = x === null || x === undefined || x === '';
      const yEmpty = y === null || y === undefined || y === '';
      if (xEmpty || yEmpty) return xEmpty === yEmpty ? 0 : (xEmpty ? 1 : -1);
      return (typeof x === 'string' ? x.localeCompare(String(y)) : x - y) * direction;
    });
  }, [rows, columns, sort]);
  const toggle = (key, firstDir = 'asc') => setSort((current) => (
    current.key === key ? { key, dir: current.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: firstDir }
  ));
  return { sorted, sort, toggle };
}

function SortTh({ label, sortKey, sorting, firstDir = 'asc', className = '' }) {
  const active = sorting.sort.key === sortKey;
  const icon = !active ? 'ti-arrows-vertical' : (sorting.sort.dir === 'desc' ? 'ti-arrow-down' : 'ti-arrow-up');
  return (
    <th className={`sortable ${active ? 'active' : ''} ${className}`} aria-sort={active ? (sorting.sort.dir === 'desc' ? 'descending' : 'ascending') : 'none'}>
      <button type="button" className="bd-sort-btn" onClick={() => sorting.toggle(sortKey, firstDir)}>
        {label} <Icon className={`sort-icon ti ${icon}`} />
      </button>
    </th>
  );
}

function TableSkeleton({ rows = 6, columns = 5 }) {
  return (
    <div className="students-table-container" aria-busy="true" aria-label="Loading">
      <table className="students-table">
        <tbody>
          {Array.from({ length: rows }, (_, row) => (
            <tr key={row}>
              {Array.from({ length: columns }, (_, column) => (
                <td key={column}><div className="bd-skel" style={{ width: column === 0 ? '70%' : '45%' }} /></td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TabState({ isLoading, error, onRetry, skeleton, children }) {
  if (isLoading) return skeleton || <TableSkeleton />;
  if (error) {
    return (
      <div className="empty-state" role="alert">
        <Icon className="ti ti-alert" />
        <h3>Could not load this</h3>
        <p>{error}</p>
        <button type="button" className="legacy-btn legacy-btn-default" style={{ marginTop: 12 }} onClick={onRetry}><Icon className="ti ti-reload" /> Retry</button>
      </div>
    );
  }
  return children;
}

function EmptyState({ icon, title, children, action }) {
  return (
    <div className="empty-state">
      <Icon className={`ti ${icon}`} />
      <h3>{title}</h3>
      <p>{children}</p>
      {action || null}
    </div>
  );
}

function SearchBox({ value, onChange, placeholder }) {
  return (
    <div className="search-wrapper">
      <Icon className={`ti ${value ? 'ti-close' : 'ti-search'}`} onClick={() => onChange('')} aria-hidden="true" />
      <input type="text" className="search-input" value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} />
    </div>
  );
}

function ExportButtons({ disabled, onCsv, onPdf }) {
  return (
    <div className="bd-export">
      <button type="button" className="legacy-btn legacy-btn-default" disabled={disabled} onClick={onCsv} title="Download as a spreadsheet"><Icon className="ti ti-download" /> CSV</button>
      <button type="button" className="legacy-btn legacy-btn-default" disabled={disabled} onClick={onPdf} title="Open a printable report; save it as PDF from the print dialog"><Icon className="ti ti-printer" /> PDF</button>
    </div>
  );
}

// A student's name with an initials avatar, opening their profile.
function StudentCell({ student, sub }) {
  return (
    <div className="bd-person">
      <span className={`bd-person-avatar hue-${(Number(student.id) || 0) % 6}`} aria-hidden="true">{initials(student.name)}</span>
      <div className="bd-person-text">
        <a className="bd-student-link" href={`/candidate-detail?id=${student.id}`} target="_blank" rel="noopener noreferrer" title="Open the student's profile">
          {student.name || 'Unnamed'}
        </a>
        {sub ? <div className="bd-person-sub">{sub}</div> : null}
      </div>
    </div>
  );
}

function Meter({ percent, label }) {
  return (
    <div className="bd-meter">
      <div className="bd-meter-track"><div className={`bd-meter-fill tone-${percentTone(percent)}`} style={{ width: `${Math.max(0, Math.min(100, percent ?? 0))}%` }} /></div>
      <span>{label ?? dash(percent, '%')}</span>
    </div>
  );
}

// A percentage as a ring.
function Ring({ percent, size = 76 }) {
  const radius = (size - 10) / 2;
  const circumference = 2 * Math.PI * radius;
  const filled = percent === null || percent === undefined ? 0 : Math.max(0, Math.min(100, percent));
  return (
    <div className={`bd-ring tone-${percentTone(percent)}`} style={{ width: size, height: size }} role="img" aria-label={percent === null || percent === undefined ? 'No data' : `${percent}%`}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle className="bd-ring-track" cx={size / 2} cy={size / 2} r={radius} />
        <circle
          className="bd-ring-fill"
          cx={size / 2}
          cy={size / 2}
          r={radius}
          strokeDasharray={`${(filled / 100) * circumference} ${circumference}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <strong>{dash(percent, '%')}</strong>
    </div>
  );
}

// The header's "More" menu.
function MoreMenu({ items }) {
  const [isOpen, setIsOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!isOpen) return undefined;
    const close = (event) => { if (!ref.current?.contains(event.target)) setIsOpen(false); };
    const onKey = (event) => { if (event.key === 'Escape') setIsOpen(false); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', onKey); };
  }, [isOpen]);
  if (items.length === 0) return null;
  return (
    <div className="bd-more" ref={ref}>
      <button type="button" className="bd-hero-btn" aria-haspopup="menu" aria-expanded={isOpen} onClick={() => setIsOpen((value) => !value)}>
        <Icon className="ti ti-more-alt" /> More
      </button>
      {isOpen ? (
        <div className="bd-more-menu" role="menu">
          {items.map((item) => (
            <button key={item.label} type="button" role="menuitem" className={item.danger ? 'is-danger' : ''} onClick={() => { setIsOpen(false); item.onClick(); }}>
              <Icon className={`ti ${item.icon}`} /> <span><strong>{item.label}</strong><small>{item.hint}</small></span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/* ───────────────────────────── Students ───────────────────────────── */

// A student's access to one course: [pill class, icon, what the tooltip says].
const ACCESS_PILLS = {
  active: ['is-held', 'ti-check', 'has access'],
  expired: ['is-expired', 'ti-alarm-clock', 'access has expired'],
  revoked: ['is-revoked', 'ti-na', 'access was removed'],
  none: ['is-pending', 'ti-time', 'pending access'],
};

const STUDENT_SORTS = {
  name: (member) => member.name.toLowerCase(),
  addedOn: (member) => member.addedOn,
  access: (member) => member.missingCourseIds.length,
};

function StudentsTab({ batch, refreshKey, canEdit, onAdd, onManage, onGranted, showToast, onActionError }) {
  const [search, setSearch] = useState('');
  const [access, setAccess] = useState('');
  const [grantingId, setGrantingId] = useState(null);
  const searchKey = useDebouncedValue(search).trim();
  const { data, isLoading, isRefreshing, error, reload } = useLoader(
    () => batchesApi.listMembers(batch.id, { searchKey, access }),
    [batch.id, searchKey, access, refreshKey],
  );
  const courses = data?.courses || [];
  const sorting = useSorted(data?.members || [], STUDENT_SORTS, { key: 'name', dir: 'asc' });
  const locked = lockedReason(batch);
  const isFull = batch.seatsLeft === 0;
  const blocked = locked || (isFull ? FULL_REASON : '');

  // Everything the student is missing, in one click.
  async function grantAll(member) {
    if (grantingId) return;
    setGrantingId(member.id);
    try {
      for (const courseId of member.missingCourseIds) {
        // eslint-disable-next-line no-await-in-loop
        await batchesApi.grantAccess(batch.id, courseId, [member.id]);
      }
      showToast('success', 'Access Granted', `${member.name} now has access to ${plural(member.missingCourseIds.length, 'course')} of this batch.`);
      onGranted();
    } catch (err) {
      onActionError(err, 'Could not grant access.');
    } finally {
      setGrantingId(null);
    }
  }

  return (
    <>
      <div className="bd-toolbar">
        <SearchBox value={search} onChange={setSearch} placeholder="Search by name, mobile or email…" />
        <div className="bd-segment" role="group" aria-label="Course access">
          {[['', 'All'], ['granted', 'With access'], ['pending', 'Pending access']].map(([value, label]) => (
            <button key={value} type="button" className={access === value ? 'active' : ''} aria-pressed={access === value} onClick={() => setAccess(value)}>{label}</button>
          ))}
        </div>
        <div className="bd-toolbar-actions">
          {canEdit ? (
            <button type="button" className="legacy-btn legacy-btn-default" onClick={onManage} title="Remove students, or grant and revoke access course by course"><Icon className="ti ti-settings" /> Manage Students</button>
          ) : null}
        </div>
      </div>
      {isFull && !locked && canEdit ? (
        <div className="bd-inline-note is-warn" role="status"><Icon className="ti ti-alert" /> {FULL_REASON} Raise the capacity under Edit Batch, or remove a student, to add more.</div>
      ) : null}

      <TabState isLoading={isLoading} error={error} onRetry={reload} skeleton={<TableSkeleton rows={8} columns={4} />}>
        {data && data.members.length === 0 ? (
          <EmptyState
            icon="ti-users"
            title={search || access ? 'No Matching Students' : 'No Students Yet'}
            action={!search && !access && canEdit && !blocked ? <button type="button" className="legacy-btn legacy-btn-success" style={{ marginTop: 12 }} onClick={onAdd}><Icon className="ti ti-plus" /> Add Student</button> : null}
          >
            {search || access ? 'No student of this batch matches the search and filter.' : 'Add registered students to start this batch.'}
          </EmptyState>
        ) : (
          <div className={`students-table-container ${isRefreshing ? 'is-refreshing' : ''}`}>
            <table className="students-table">
              <thead>
                <tr>
                  <SortTh label="Student" sortKey="name" sorting={sorting} />
                  <th>Contact</th>
                  <SortTh label="Added on" sortKey="addedOn" sorting={sorting} firstDir="desc" />
                  {courses.length > 0 ? <SortTh label="Course access" sortKey="access" sorting={sorting} firstDir="desc" /> : null}
                  {canEdit && courses.length > 0 ? <th className="center-align">Action</th> : null}
                </tr>
              </thead>
              <tbody>
                {sorting.sorted.map((member) => {
                  const missing = member.missingCourseIds;
                  return (
                    <tr key={member.id}>
                      <td><StudentCell student={member} sub={member.candidateKey} /></td>
                      <td><div className="course-info">{member.mobile || '—'}</div><div className="course-info muted">{member.email}</div></td>
                      <td><div className="course-info">{formatDate(member.addedOn)}</div></td>
                      {courses.length > 0 ? (
                        <td>
                          <div className="bd-access-pills">
                            {courses.map((course) => {
                              const [tone, icon, label] = ACCESS_PILLS[accessStateOf(member, course.id)];
                              return (
                                <span key={course.id} className={`bd-access-pill ${tone}`} title={`${course.title}: ${label}`}>
                                  <Icon className={`ti ${icon}`} /> {course.title}{tone === 'is-expired' ? ' (expired)' : tone === 'is-revoked' ? ' (removed)' : ''}
                                </span>
                              );
                            })}
                          </div>
                        </td>
                      ) : null}
                      {canEdit && courses.length > 0 ? (
                        <td className="center-align">
                          {missing.length > 0 ? (
                            <button type="button" className="legacy-btn legacy-btn-default bd-row-btn" disabled={Boolean(locked) || grantingId !== null} title={locked || `Grant access to ${plural(missing.length, 'course')}`} onClick={() => grantAll(member)}>
                              <Icon className="ti ti-key" /> {grantingId === member.id ? 'Granting…' : 'Grant Access'}
                            </button>
                          ) : <span className="tone-muted" title="Has access to everything">—</span>}
                        </td>
                      ) : null}
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div className="bd-table-foot">
              Showing {plural(data?.total || 0, 'student')}{search || access ? ` of ${batch.mappedCandidates}` : ''}
            </div>
          </div>
        )}
      </TabState>
    </>
  );
}

/* ───────────────────────────── Courses ───────────────────────────── */

// One linked course: who has it, who waits, and granting it to them.
function CourseAccessCard({ batch, course, canGrant, onGranted, showToast, onActionError }) {
  const [isOpen, setIsOpen] = useState(false);
  const [pending, setPending] = useState(null);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState({});
  const [busy, setBusy] = useState(false);
  const [grantWarning, setGrantWarning] = useState(null); // the preview of a bulk grant that would reach students whose access was removed
  const blocked = lockedReason(batch);
  const total = course.granted + course.pending;
  const lapsed = [
    course.expired > 0 ? `${course.expired} expired` : '',
    course.revoked > 0 ? `${course.revoked} removed` : '',
  ].filter(Boolean).join(', ');
  const share = total > 0 ? Math.round((course.granted / total) * 100) : 0;

  const loadPending = useCallback(async () => {
    setError('');
    try {
      const result = await batchesApi.listMembers(batch.id, { courseId: course.id, access: 'pending' });
      setPending(result.members);
      setSelected({});
    } catch (err) {
      setPending(null);
      setError(apiError(err, 'Could not load the students waiting for access.').message);
    }
  }, [batch.id, course.id]);

  useEffect(() => {
    if (isOpen) loadPending();
  }, [isOpen, loadPending, course.pending]);

  const selectedIds = Object.keys(selected).map(Number);
  const allSelected = Boolean(pending?.length) && selectedIds.length === pending.length;

  // Without students: everyone waiting, leaving out the ones whose access was removed unless `includeRevoked`.
  async function grant(studentIds, { includeRevoked = false } = {}) {
    if (busy) return;
    setBusy(true);
    try {
      const { granted, skippedRevoked } = await batchesApi.grantAccess(batch.id, course.id, studentIds, { includeRevoked });
      const left = skippedRevoked > 0 ? ` ${plural(skippedRevoked, 'student')} with access removed ${skippedRevoked === 1 ? 'was' : 'were'} left out.` : '';
      showToast('success', 'Access Granted', `${plural(granted, 'student')} now ${granted === 1 ? 'has' : 'have'} access to ${course.title}${batch.accessExpiry ? ` until ${formatAccessDay(batch.accessExpiry)}` : ''}.${left}`);
      setSelected({});
      setGrantWarning(null);
      onGranted();
    } catch (err) {
      onActionError(err, 'Could not grant access.');
    } finally {
      setBusy(false);
    }
  }

  // "Grant Access to All": when it would reach students whose access was
  // removed on purpose, name them and ask whether to include them.
  async function grantToAll() {
    if (busy) return;
    setBusy(true);
    let preview = null;
    try {
      preview = await batchesApi.previewGrantAccess(batch.id, course.id);
    } catch (err) {
      onActionError(err, 'Could not check who would be given access.');
      return;
    } finally {
      setBusy(false);
    }
    if (preview.revokedCount > 0) setGrantWarning(preview);
    else await grant(undefined);
  }

  return (
    <div className={`bd-card bd-course-card ${course.pending > 0 ? 'has-pending' : ''}`}>
      <RevokedAccessWarning preview={grantWarning} busy={busy} onCancel={() => setGrantWarning(null)} onConfirm={(includeRevoked) => grant(undefined, { includeRevoked })} />
      <div className="bd-course-head">
        <span className="bd-course-icon"><Icon className={`ti ${course.type === 2 ? 'ti-clipboard' : 'ti-book'}`} /></span>
        <div className="bd-course-name">
          <div className="bd-course-title">{course.title}</div>
          <div className="course-info muted">{[course.typeLabel, course.code].filter(Boolean).join(' · ')}</div>
        </div>
        <div className="bd-course-counts">
          <div><span>Total Students</span><strong>{total}</strong></div>
          <div><span>With Access</span><strong className="tone-good">{course.granted}</strong></div>
          <div><span>Pending Access</span><strong className={course.pending > 0 ? 'tone-fair' : 'tone-muted'}>{course.pending}</strong></div>
        </div>
      </div>

      <div className="bd-split-bar" role="img" aria-label={`${course.granted} of ${total} students have access`}>
        <div className="bd-split-fill" style={{ width: `${share}%` }} />
      </div>

      {course.pending > 0 ? (
        <div className="bd-course-pending">
          <span className="bd-pending-text">
            <Icon className="ti ti-alert" /> {plural(course.pending, 'student')} without access to {course.title}{lapsed ? ` (${lapsed})` : ''}
          </span>
          <button type="button" className="legacy-btn legacy-btn-default" aria-expanded={isOpen} onClick={() => setIsOpen((value) => !value)}>
            <Icon className={`ti ${isOpen ? 'ti-angle-up' : 'ti-angle-down'}`} /> {isOpen ? 'Hide List' : 'View List'}
          </button>
          {canGrant ? (
            <button type="button" className="legacy-btn legacy-btn-success" disabled={busy || Boolean(blocked)} title={blocked || undefined} onClick={grantToAll}>
              <Icon className="ti ti-key" /> Grant Access to All {course.pending}
            </button>
          ) : null}
        </div>
      ) : (
        <div className="bd-course-pending"><span className="bd-all-set"><Icon className="ti ti-check" /> Every student has access</span></div>
      )}

      {isOpen && course.pending > 0 ? (
        <div className="bd-pending-list">
          {error ? <div className="field-error">{error}</div> : null}
          {!error && pending === null ? <div className="bd-skel" style={{ width: '60%', margin: '14px 4px' }} /> : null}
          {canGrant && pending && pending.length > 1 ? (
            <label className="bd-pending-row is-head">
              <input
                type="checkbox"
                checked={allSelected}
                disabled={Boolean(blocked)}
                onChange={() => setSelected(allSelected ? {} : Object.fromEntries(pending.map((student) => [student.id, true])))}
              />
              <span className="bd-pending-name">Select all {pending.length}</span>
              <button type="button" className="legacy-btn legacy-btn-success bd-row-btn" disabled={busy || selectedIds.length === 0 || Boolean(blocked)} onClick={(event) => { event.preventDefault(); grant(selectedIds); }}>
                Grant Access to Selected ({selectedIds.length})
              </button>
            </label>
          ) : null}
          {(pending || []).map((student) => (
            <label key={student.id} className="bd-pending-row">
              {canGrant ? (
                <input
                  type="checkbox"
                  checked={Boolean(selected[student.id])}
                  disabled={Boolean(blocked)}
                  onChange={() => setSelected((current) => {
                    const next = { ...current };
                    if (next[student.id]) delete next[student.id]; else next[student.id] = true;
                    return next;
                  })}
                />
              ) : null}
              <span className={`bd-person-avatar is-small hue-${(Number(student.id) || 0) % 6}`} aria-hidden="true">{initials(student.name)}</span>
              <span className="bd-pending-name">{student.name}</span>
              {accessStateOf(student, course.id) === 'revoked' ? <span className="bd-state-chip is-revoked" title="Someone revoked or suspended this student's access">Access removed</span> : null}
              {accessStateOf(student, course.id) === 'expired' ? <span className="bd-state-chip is-expired" title="The enrollment has passed its expiry">Expired</span> : null}
              <span className="course-info muted bd-hide-narrow">{student.mobile || student.email || ''}</span>
              <span className="course-info muted">Added {formatDate(student.addedOn)}</span>
              {canGrant ? (
                <button type="button" className="legacy-btn legacy-btn-default bd-row-btn" disabled={busy || Boolean(blocked)} title={blocked || undefined} onClick={(event) => { event.preventDefault(); grant([student.id]); }}>
                  Grant Access
                </button>
              ) : null}
            </label>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function CoursesTab({ batch, access, canGrant, canEditCourses, onManage, onGranted, showToast, onActionError }) {
  const blocked = lockedReason(batch);
  const manageButton = canEditCourses ? (
    <button type="button" className="legacy-btn legacy-btn-success" disabled={Boolean(blocked)} title={blocked || undefined} onClick={onManage}>
      <Icon className="ti ti-plus" /> Assign / Remove Courses
    </button>
  ) : null;
  return (
    <>
      <div className="bd-toolbar">
        <div className="bd-inline-note">
          <Icon className="ti ti-info-alt" /> A course goes to the students who are in the batch when it is assigned. A student who joins later has no access until it is granted here.
          {' '}{batch.accessExpiry
            ? `Access given through this batch ends with it, on ${formatAccessDay(batch.accessExpiry)}.`
            : 'This batch has no conclude date, so access given through it runs to 31 Dec 2030.'}
        </div>
        <div className="bd-toolbar-actions">{manageButton}</div>
      </div>
      {access.courses.length === 0 ? (
        <EmptyState icon="ti-book" title="Nothing Assigned" action={manageButton ? <div style={{ marginTop: 12 }}>{manageButton}</div> : null}>
          No course or test series is assigned to this batch.
        </EmptyState>
      ) : access.courses.map((course) => (
        <CourseAccessCard key={course.id} batch={batch} course={course} canGrant={canGrant} onGranted={onGranted} showToast={showToast} onActionError={onActionError} />
      ))}
    </>
  );
}

/* ─────────────────────────── Quizzes / Exams ─────────────────────────── */

function quizWindow(quiz, now = Date.now() / 1000) {
  if (quiz.scheduledStart && now < quiz.scheduledStart) return ['Upcoming', 'is-upcoming'];
  if (quiz.scheduledEnd && now > quiz.scheduledEnd) return ['Closed', 'is-closed'];
  return ['Open', 'is-open'];
}

function AssessmentsTab({ batch }) {
  const navigate = useNavigate();
  const { data, isLoading, error, reload } = useLoader(() => batchesApi.getAssessments(batch.id), [batch.id]);
  const openReport = (type, id) => navigate(type === 'exam' ? `/exam-attempt-report?exam=${id}` : `/quiz-attempt-report?quiz=${id}`);
  const share = (count, total) => (total > 0 ? Math.round((count / total) * 100) : 0);

  return (
    <TabState isLoading={isLoading} error={error} onRetry={reload}>
      {data ? (
        <>
          <div className="bd-toolbar">
            <div className="bd-inline-note"><Icon className="ti ti-info-alt" /> A quiz limited to this batch is open to whoever is in the batch when they take it. Exams reach the batch through the test series assigned under Courses.</div>
            <div className="bd-toolbar-actions">
              <button type="button" className="legacy-btn legacy-btn-default" onClick={() => navigate('/quiz-listing')}><Icon className="ti ti-clipboard" /> Quizzes</button>
              <button type="button" className="legacy-btn legacy-btn-default" onClick={() => navigate('/exam-listing')}><Icon className="ti ti-write" /> Exams</button>
            </div>
          </div>

          <h4 className="bd-section-title">Quizzes assigned to this batch <span>{data.quizzes.length}</span></h4>
          {data.quizzes.length === 0 ? (
            <div className="bd-empty-line">No quiz is limited to this batch. Limit a quiz to it from the quiz's settings.</div>
          ) : (
            <div className="students-table-container">
              <table className="students-table">
                <thead><tr><th>Quiz</th><th>Window</th><th>Taken by</th><th className="center-align">Average</th><th className="center-align">Top</th><th /></tr></thead>
                <tbody>
                  {data.quizzes.map((quiz) => {
                    const [label, tone] = quizWindow(quiz);
                    return (
                      <tr key={quiz.id}>
                        <td><div className="batch-name">{quiz.title}</div><div className="course-info muted">{plural(quiz.totalQuestions, 'question')} · {quiz.duration} min</div></td>
                        <td>
                          <span className={`bd-chip ${tone}`}>{label}</span>
                          <div className="course-info muted">{formatDateTime(quiz.scheduledStart)} to {formatDateTime(quiz.scheduledEnd)}</div>
                        </td>
                        <td><Meter percent={share(quiz.attempted, data.members)} label={`${quiz.attempted} / ${data.members}`} /></td>
                        <td className="center-align">{dash(quiz.averageScore)}</td>
                        <td className="center-align">{dash(quiz.topScore)}</td>
                        <td className="center-align"><button type="button" className="legacy-btn legacy-btn-default bd-row-btn" onClick={() => openReport('quiz', quiz.id)}>Report <Icon className="ti ti-angle-right" /></button></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <h4 className="bd-section-title">Recent papers this batch sat <span>{data.tests.length}</span></h4>
          {data.tests.length === 0 ? (
            <div className="bd-empty-line">No student of this batch has a finished exam or quiz yet.</div>
          ) : (
            <div className="students-table-container">
              <table className="students-table">
                <thead><tr><th>Paper</th><th>Date</th><th>Sat by</th><th>Batch average</th><th className="center-align">Top</th><th className="center-align">Lowest</th><th /></tr></thead>
                <tbody>
                  {data.tests.map((test) => (
                    <tr key={`${test.type}:${test.id}`}>
                      <td>
                        <div className="batch-name">{test.title}</div>
                        <div className="course-info muted"><span className={`bd-chip ${test.type === 'exam' ? 'is-exam' : 'is-quiz'}`}>{test.type === 'exam' ? 'Exam' : 'Quiz'}</span>{test.max ? ` out of ${test.max}` : ''}</div>
                      </td>
                      <td>{formatDate(test.date)}</td>
                      <td><Meter percent={share(test.attempted, test.strength)} label={`${test.attempted} / ${test.strength}`} /></td>
                      <td>{test.averagePercent === null ? dash(test.average) : <Meter percent={test.averagePercent} label={`${test.average} (${test.averagePercent}%)`} />}</td>
                      <td className="center-align">{dash(test.top)}</td>
                      <td className="center-align">{dash(test.lowest)}</td>
                      <td className="center-align"><button type="button" className="legacy-btn legacy-btn-default bd-row-btn" onClick={() => openReport(test.type, test.id)}>Students <Icon className="ti ti-angle-right" /></button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      ) : null}
    </TabState>
  );
}

/* ───────────────────────────── Attendance ───────────────────────────── */

const ATTENDANCE_SORTS = {
  name: (student) => student.name.toLowerCase(),
  present: (student) => (student.tracked ? student.present : null),
  absent: (student) => (student.tracked ? student.absent : null),
  percent: (student) => (student.tracked ? student.percent : null),
  lastPresentOn: (student) => student.lastPresentOn,
};

// `today` is calendarDay(instituteToday()): the presets are days of the institute's calendar.
function attendancePresets(today) {
  const monthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
  const lastMonthEnd = new Date(monthStart.getTime() - DAY);
  return [
    { id: '7', label: 'Last 7 days', from: inputDate(new Date(today.getTime() - 6 * DAY)), to: inputDate(today) },
    { id: '30', label: 'Last 30 days', from: inputDate(new Date(today.getTime() - 29 * DAY)), to: inputDate(today) },
    { id: 'month', label: 'This month', from: inputDate(monthStart), to: inputDate(today) },
    { id: 'lastMonth', label: 'Last month', from: inputDate(new Date(Date.UTC(lastMonthEnd.getUTCFullYear(), lastMonthEnd.getUTCMonth(), 1))), to: inputDate(lastMonthEnd) },
  ];
}

// The batch's attendance day by day, one bar per class day.
function DailyChart({ days: allDays }) {
  // Days before anyone was set up for attendance have nothing to draw.
  const days = allDays.filter((day) => day.percent !== null);
  if (days.length === 0) return null;
  return (
    <div className="bd-card bd-daily">
      <div className="bd-card-title">Day by day <span>share of tracked students present on each class day</span></div>
      <div className="bd-daily-bars">
        {days.map((day) => {
          const date = typeof day.date === 'number' ? calendarDay(instituteDay(day.date)) : calendarDay(day.date);
          const label = date.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
          return (
            <div key={day.date} className="bd-daily-col" title={`${label}: ${day.present} present, ${day.absent} absent${day.percent === null ? '' : ` (${day.percent}%)`}`}>
              <div className="bd-daily-track"><div className={`bd-daily-bar tone-${percentTone(day.percent)}`} style={{ height: `${day.percent ?? 0}%` }} /></div>
              {days.length <= 31 ? <span>{date.getUTCDate()}</span> : null}
            </div>
          );
        })}
      </div>
      <div className="bd-daily-axis"><span>{formatDate(days[0].date)}</span><span>{formatDate(days[days.length - 1].date)}</span></div>
    </div>
  );
}

function AttendanceTab({ batch, onPopupBlocked }) {
  const navigate = useNavigate();
  const today = useMemo(() => calendarDay(instituteToday()), []);
  const presets = useMemo(() => attendancePresets(today), [today]);
  const [from, setFrom] = useState(presets[1].from);
  const [to, setTo] = useState(presets[1].to);
  const [search, setSearch] = useState('');
  const [onlyLow, setOnlyLow] = useState(false);
  const valid = Boolean(from && to && from <= to);
  const { data, isLoading, isRefreshing, error, reload } = useLoader(
    () => (valid ? batchesApi.getAttendance(batch.id, { from, to }) : Promise.reject(new Error('Choose a from date on or before the to date.'))),
    [batch.id, from, to],
  );
  const lowCount = (data?.students || []).filter((student) => student.tracked && student.percent !== null && student.percent < 75).length;
  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return (data?.students || []).filter((student) => (
      (!needle || student.name.toLowerCase().includes(needle))
      && (!onlyLow || (student.tracked && student.percent !== null && student.percent < 75))
    ));
  }, [data, search, onlyLow]);
  const sorting = useSorted(visible, ATTENDANCE_SORTS, { key: 'name', dir: 'asc' });

  function report() {
    return {
      meta: [['Batch', batch.batchName], ['Period', `${formatDate(data.from)} to ${formatDate(data.to)}`], ['Class days', String(data.classDays)]],
      columns: [{ label: 'Student' }, { label: 'Present', numeric: true }, { label: 'Absent', numeric: true }, { label: 'Attendance %', numeric: true }, { label: 'Last present' }],
      rows: sorting.sorted.map((student) => (student.tracked
        ? [student.name, student.present, student.absent, student.percent ?? '', student.lastPresentOn || '']
        : [student.name, '', '', 'Not tracked', ''])),
    };
  }

  return (
    <>
      <div className="bd-toolbar">
        <div className="bd-segment" role="group" aria-label="Period">
          {presets.map((preset) => (
            <button key={preset.id} type="button" className={from === preset.from && to === preset.to ? 'active' : ''} onClick={() => { setFrom(preset.from); setTo(preset.to); }}>{preset.label}</button>
          ))}
        </div>
        <label className="bd-date-field">From<input type="date" value={from} max={to || undefined} onChange={(event) => setFrom(event.target.value)} /></label>
        <label className="bd-date-field">To<input type="date" value={to} min={from || undefined} max={inputDate(today)} onChange={(event) => setTo(event.target.value)} /></label>
        <div className="bd-toolbar-actions">
          <button type="button" className="legacy-btn legacy-btn-default" title="Open the biometric day register for this batch" onClick={() => navigate(`/offline-attendance?batch=${encodeURIComponent(batch.id)}&from=${to}&to=${to}`)}>
            <Icon className="ti ti-calendar" /> Day Register
          </button>
          <ExportButtons
            disabled={!data || sorting.sorted.length === 0}
            onCsv={() => downloadCsv(`${fileSlug(batch.batchName)}-attendance-${data.from}-to-${data.to}.csv`, report())}
            onPdf={() => {
              const ok = printReport({
                title: 'Batch Attendance Report',
                highlights: [{ label: 'Attendance', value: dash(data.percent, '%') }, { label: 'Present days', value: data.present }, { label: 'Absent days', value: data.absent }, { label: 'Students tracked', value: `${data.tracked} / ${data.students.length}` }],
                ...report(),
              });
              if (!ok) onPopupBlocked();
            }}
          />
        </div>
      </div>

      <TabState isLoading={isLoading} error={error} onRetry={reload}>
        {data ? (
          <div className={isRefreshing ? 'is-refreshing' : ''}>
            <div className="bd-tiles">
              <div className="bd-tile is-ring"><Ring percent={data.percent} size={64} /><div><span>Attendance</span><small>{formatDate(data.from)} to {formatDate(data.to)}</small></div></div>
              <div className="bd-tile"><span>Present days</span><strong className="tone-good">{data.present}</strong></div>
              <div className="bd-tile"><span>Absent days</span><strong className={data.absent > 0 ? 'tone-low' : ''}>{data.absent}</strong>{data.late > 0 ? <small style={{ display: 'block' }}>{data.late} punched in late</small> : null}</div>
              {data.notPunched > 0 ? <div className="bd-tile"><span>Not punched in yet</span><strong>{data.notPunched}</strong><small style={{ display: 'block' }}>today, before {formatClock(data.timings?.attendanceCutoff)}</small></div> : null}
              <div className="bd-tile"><span>Class days</span><strong>{data.classDays}</strong></div>
              <div className="bd-tile"><span>Students tracked</span><strong>{data.tracked} <small>/ {data.students.length}</small></strong></div>
            </div>

            <DailyChart days={data.days} />

            {data.students.length === 0 ? (
              <EmptyState icon="ti-users" title="No Students Yet">This batch has no students to take attendance for.</EmptyState>
            ) : (
              <>
                <div className="bd-toolbar is-sub">
                  <SearchBox value={search} onChange={setSearch} placeholder="Find a student…" />
                  <button type="button" className={`bd-filter-chip ${onlyLow ? 'active' : ''}`} aria-pressed={onlyLow} onClick={() => setOnlyLow((value) => !value)} disabled={lowCount === 0 && !onlyLow}>
                    <Icon className="ti ti-alert" /> Below 75% <span>{lowCount}</span>
                  </button>
                  <span className="bd-toolbar-hint">
                    {!data.timings
                      ? 'Class days are Monday to Saturday, counted from the day a student was set up for attendance. Attendance is recorded per day, not per subject or teacher.'
                      : data.timings.set
                        ? `Class days follow the batch timings (holidays left out). A student must punch in by ${formatClock(data.timings.attendanceCutoff)}; a later punch is still an absence. Days before the timings were saved count a class day when somebody punched in.`
                        : 'Batch timings are not set: a class day is any day on which at least one student punched in (holidays left out), with no punch-in cutoff. Set them under Timings.'}
                  </span>
                </div>
                {sorting.sorted.length === 0 ? <div className="bd-empty-line">No student matches the search and filter.</div> : (
                  <div className="students-table-container">
                    <table className="students-table">
                      <thead>
                        <tr>
                          <SortTh label="Student" sortKey="name" sorting={sorting} />
                          <SortTh label="Present" sortKey="present" sorting={sorting} firstDir="desc" className="center-align" />
                          <SortTh label="Absent" sortKey="absent" sorting={sorting} firstDir="desc" className="center-align" />
                          <SortTh label="Attendance" sortKey="percent" sorting={sorting} />
                          <SortTh label="Last present" sortKey="lastPresentOn" sorting={sorting} firstDir="desc" />
                        </tr>
                      </thead>
                      <tbody>
                        {sorting.sorted.map((student) => (
                          <tr key={student.id}>
                            <td><StudentCell student={student} /></td>
                            {student.tracked ? (
                              <>
                                <td className="center-align">{student.present}</td>
                                <td className="center-align">{student.absent}{student.late > 0 ? <small title="Punched in after the attendance notifying time"> ({student.late} late)</small> : null}</td>
                                <td><Meter percent={student.percent} /></td>
                                <td>{formatDate(student.lastPresentOn)}</td>
                              </>
                            ) : (
                              <td colSpan={4}><span className="bd-chip is-closed">Not set up for attendance</span></td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )}
          </div>
        ) : null}
      </TabState>
    </>
  );
}

/* ───────────────────────────── Performance ───────────────────────────── */

const PERFORMANCE_SORTS = {
  rank: (student) => student.rank,
  name: (student) => student.name.toLowerCase(),
  performance: (student) => student.performance,
  mock: (student) => student.mock,
  tests: (student) => student.tests,
  lastTestOn: (student) => student.lastTestOn,
  attendancePercent: (student) => student.attendancePercent,
};

// A student who sat tests whose papers carry no total has tests but no
// score: "not scored yet", never "no tests yet".
const hasTests = (student) => Number(student.tests) > 0;
const BANDS = [
  { id: 'high', label: 'High (75%+)', tone: 'good', test: ({ performance: score }) => score !== null && score >= 75 },
  { id: 'good', label: 'Good (50–74%)', tone: 'fair', test: ({ performance: score }) => score !== null && score >= 50 && score < 75 },
  { id: 'low', label: 'Needs attention (under 50%)', tone: 'low', test: ({ performance: score }) => score !== null && score < 50 },
  { id: 'unscored', label: 'Not scored yet', tone: 'muted', test: (student) => student.performance === null && hasTests(student) },
  { id: 'none', label: 'No tests yet', tone: 'muted', test: (student) => student.performance === null && !hasTests(student) },
];

function PerformanceTab({ batch, onPopupBlocked }) {
  const navigate = useNavigate();
  const { can } = usePermission();
  const [search, setSearch] = useState('');
  const [band, setBand] = useState('');
  const { data, isLoading, error, reload } = useLoader(() => batchesApi.getPerformance(batch.id), [batch.id]);
  const all = data?.students || [];
  const bands = BANDS.map((item) => ({ ...item, count: all.filter((student) => item.test(student)).length }));
  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const inBand = BANDS.find((item) => item.id === band);
    return all.filter((student) => (!needle || student.name.toLowerCase().includes(needle)) && (!inBand || inBand.test(student)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, search, band]);
  const sorting = useSorted(visible, PERFORMANCE_SORTS, { key: 'rank', dir: 'asc' });

  function report() {
    return {
      meta: [['Batch', batch.batchName], ['Students', String(data.summary.students)]],
      columns: [{ label: 'Rank', numeric: true }, { label: 'Student' }, { label: 'Avg score %', numeric: true }, { label: 'Avg mock score %', numeric: true }, { label: 'Tests counted', numeric: true }, { label: 'Last test' }, { label: 'Attendance % (30 days)', numeric: true }],
      rows: sorting.sorted.map((student) => [student.rank ?? '', student.name, student.performance ?? '', student.mock ?? '', student.tests, student.lastTestOn || '', student.attendancePercent ?? '']),
    };
  }

  return (
    <TabState isLoading={isLoading} error={error} onRetry={reload}>
      {data ? (
        <>
          <div className="bd-toolbar">
            <div className="bd-inline-note"><Icon className="ti ti-info-alt" /> A student's score is their average over their last five tests, as a share of each paper's total. The mock score counts the exams among them.</div>
            <div className="bd-toolbar-actions">
              {can(PERMS.STUDENTS_VIEW) ? (
                <button type="button" className="legacy-btn legacy-btn-default" onClick={() => navigate(`/batch-performance?batchIds=${encodeURIComponent(batch.id)}`)}>
                  <Icon className="ti ti-bar-chart" /> Full Performance Report
                </button>
              ) : null}
              <ExportButtons
                disabled={sorting.sorted.length === 0}
                onCsv={() => downloadCsv(`${fileSlug(batch.batchName)}-performance.csv`, report())}
                onPdf={() => {
                  const ok = printReport({
                    title: 'Batch Performance Report',
                    highlights: [{ label: 'Average score', value: dash(data.summary.averageScore, '%') }, { label: 'Average mock score', value: dash(data.summary.averageMockScore, '%') }, { label: 'Students with a score', value: `${data.summary.studentsWithTests} / ${data.summary.students}` }, { label: 'Attendance (30 days)', value: dash(data.summary.attendancePercent, '%') }],
                    ...report(),
                  });
                  if (!ok) onPopupBlocked();
                }}
              />
            </div>
          </div>

          <div className="bd-tiles">
            <div className="bd-tile is-ring"><Ring percent={data.summary.averageScore} size={64} /><div><span>Average score</span><small>all tests</small></div></div>
            <div className="bd-tile is-ring"><Ring percent={data.summary.averageMockScore} size={64} /><div><span>Average mock score</span><small>exams only</small></div></div>
            <div className="bd-tile" title="Students with at least one test that has a score out of a known total"><span>Students with a score</span><strong>{data.summary.studentsWithTests} <small>/ {data.summary.students}</small></strong></div>
            <div className="bd-tile"><span>Attendance (30 days)</span><strong className={`tone-${percentTone(data.summary.attendancePercent)}`}>{dash(data.summary.attendancePercent, '%')}</strong></div>
          </div>

          {all.length === 0 ? (
            <EmptyState icon="ti-users" title="No Students Yet">This batch has no students to report on.</EmptyState>
          ) : (
            <>
              <div className="bd-card bd-bands">
                <div className="bd-card-title">Where the batch stands <span>click a band to list its students</span></div>
                <div className="bd-band-bar">
                  {bands.filter((item) => item.count > 0).map((item) => (
                    <button key={item.id} type="button" className={`bd-band-seg tone-bg-${item.tone} ${band === item.id ? 'active' : ''}`} style={{ flexGrow: item.count }} title={`${item.label}: ${plural(item.count, 'student')}`} onClick={() => setBand(band === item.id ? '' : item.id)}>
                      {item.count}
                    </button>
                  ))}
                </div>
                <div className="bd-band-legend">
                  {bands.map((item) => (
                    <button key={item.id} type="button" className={band === item.id ? 'active' : ''} disabled={item.count === 0} onClick={() => setBand(band === item.id ? '' : item.id)}>
                      <i className={`tone-bg-${item.tone}`} /> {item.label} <strong>{item.count}</strong>
                    </button>
                  ))}
                </div>
              </div>

              <div className="bd-toolbar is-sub">
                <SearchBox value={search} onChange={setSearch} placeholder="Find a student…" />
                {band ? <button type="button" className="bd-filter-chip active" onClick={() => setBand('')}>{BANDS.find((item) => item.id === band).label} <Icon className="ti ti-close" /></button> : null}
              </div>
              {sorting.sorted.length === 0 ? <div className="bd-empty-line">No student matches the search and filter.</div> : (
                <div className="students-table-container">
                  <table className="students-table">
                    <thead>
                      <tr>
                        <SortTh label="Rank" sortKey="rank" sorting={sorting} className="center-align" />
                        <SortTh label="Student" sortKey="name" sorting={sorting} />
                        <SortTh label="Average score" sortKey="performance" sorting={sorting} firstDir="desc" />
                        <SortTh label="Mock score" sortKey="mock" sorting={sorting} firstDir="desc" className="center-align" />
                        <SortTh label="Tests" sortKey="tests" sorting={sorting} firstDir="desc" className="center-align" />
                        <SortTh label="Last test" sortKey="lastTestOn" sorting={sorting} firstDir="desc" />
                        <SortTh label="Attendance" sortKey="attendancePercent" sorting={sorting} className="center-align" />
                      </tr>
                    </thead>
                    <tbody>
                      {sorting.sorted.map((student) => (
                        <tr key={student.id}>
                          <td className="center-align">{student.rank === null ? <span className="tone-muted">—</span> : <span className={`bd-rank ${student.rank <= 3 ? `is-top is-${student.rank}` : ''}`}>{student.rank}</span>}</td>
                          <td><StudentCell student={student} /></td>
                          <td>
                            {student.performance !== null ? <Meter percent={student.performance} />
                              : hasTests(student) ? <span className="bd-chip is-closed" title="The papers this student sat have no total marks on record, so a percentage cannot be worked out.">Not scored yet</span>
                                : <span className="bd-chip is-closed">No tests yet</span>}
                          </td>
                          <td className="center-align">{dash(student.mock, '%')}</td>
                          <td className="center-align">{student.tests}</td>
                          <td>{formatDate(student.lastTestOn)}</td>
                          <td className="center-align"><span className={`tone-${percentTone(student.attendancePercent)}`}>{dash(student.attendancePercent, '%')}</span></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </>
      ) : null}
    </TabState>
  );
}

/* ───────────────────────────── Teachers ───────────────────────────── */

/* ─────────────────────────────── Timings ─────────────────────────────── */

function TimingsTab({ batch, canEdit, onManage }) {
  const blocked = lockedReason(batch);
  const manageButton = canEdit ? (
    <button type="button" className="legacy-btn legacy-btn-success" disabled={Boolean(blocked)} title={blocked || undefined} onClick={onManage}>
      <Icon className="ti ti-alarm-clock" /> {batch.timings.set ? 'Edit Timings' : 'Set Timings'}
    </button>
  ) : null;
  return (
    <>
      <div className="bd-toolbar">
        <div className="bd-inline-note">
          <Icon className="ti ti-info-alt" /> The days and hours this batch has class, and the time by which students must punch in.
          {batch.type === 'OFFLINE' ? ' Offline attendance is decided by these timings.' : ' Attendance by these timings applies to offline batches only.'}
        </div>
        <div className="bd-toolbar-actions">{manageButton}</div>
      </div>
      {batch.timings.set ? (
        <div className="bd-card" style={{ padding: 0, overflow: 'hidden' }}><BatchTimingsView timings={batch.timings} /></div>
      ) : (
        <EmptyState icon="ti-alarm-clock" title="Timings Not Set" action={manageButton ? <div style={{ marginTop: 12 }}>{manageButton}</div> : null}>
          This batch has no timings. {batch.type === 'OFFLINE'
            ? 'Until they are set, a class day is any day on which at least one student of the batch punched in, and everyone else is absent that day; there is no punch-in cutoff.'
            : 'Set the weekly timetable to show when it has class.'}
        </EmptyState>
      )}
    </>
  );
}

function TeachersTab({ batch, canEdit, onManage }) {
  const blocked = lockedReason(batch);
  const manageButton = canEdit ? (
    <button type="button" className="legacy-btn legacy-btn-success" disabled={Boolean(blocked)} title={blocked || undefined} onClick={onManage}>
      <Icon className="ti ti-id-badge" /> Assign Class Teachers
    </button>
  ) : null;
  return (
    <>
      <div className="bd-toolbar">
        <div className="bd-inline-note"><Icon className="ti ti-info-alt" /> Class teachers are assigned to the batch as a whole. They can see this page, but cannot change the batch.</div>
        <div className="bd-toolbar-actions">{manageButton}</div>
      </div>
      {batch.classTeachers.length === 0 ? (
        <EmptyState icon="ti-id-badge" title="No Class Teacher" action={manageButton ? <div style={{ marginTop: 12 }}>{manageButton}</div> : null}>
          No class teacher is assigned to this batch.
        </EmptyState>
      ) : (
        <div className="bd-teacher-grid">
          {batch.classTeachers.map((teacher) => (
            <div key={`${teacher.type}:${teacher.id}`} className="bd-card bd-teacher-card">
              <Avatar src={teacher.photo} name={teacher.name} className="bd-teacher-avatar" />
              <div className="bd-teacher-body">
                <div className="bd-teacher-name">{teacher.name}</div>
                <span className={`bd-chip ${teacher.type === 'mentor' ? 'is-quiz' : 'is-exam'}`}>{teacher.type === 'mentor' ? 'Mentor' : 'Instructor'}</span>
                <div className="bd-teacher-contact">
                  {teacher.mobile ? <a href={telHref(teacher)}><Icon className="ti ti-mobile" /> {formatPhone(teacher)}</a> : null}
                  {teacher.email ? <a href={`mailto:${teacher.email}`}><Icon className="ti ti-email" /> {teacher.email}</a> : null}
                </div>
              </div>
            </div>
          ))}
          <div className="bd-card bd-duties">
            <div className="bd-card-title">What a class teacher does</div>
            <ul>
              <li><Icon className="ti ti-check-box" /> Takes attendance</li>
              <li><Icon className="ti ti-bar-chart" /> Monitors the students' performance</li>
              <li><Icon className="ti ti-calendar" /> Runs the batch day to day</li>
            </ul>
          </div>
        </div>
      )}
    </>
  );
}

/* ───────────────────────────── Activity ───────────────────────────── */

const FIELD_LABELS = { timings: 'batch timings', attendanceCutoff: 'attendance notifying time', timingsFrom: 'timings start day', name: 'name', brief: 'description', dateStart: 'commence date', dateEnd: 'conclude date', type: 'type', locationId: 'location', prepJourneyCode: 'prep journey', prepJourneyYear: 'prep journey year' };

// What an activity entry says happened.
function describeActivity(entry) {
  const student = entry.student?.name || 'A student';
  const course = entry.course?.title || 'a course';
  const details = entry.details || {};
  switch (entry.action) {
    case 'batch.created': return `Created the batch${details.strength ? ` with a capacity of ${details.strength}` : ''}`;
    case 'batch.updated': return `Changed the ${Object.keys(details.changes || {}).map((field) => FIELD_LABELS[field] || field).join(', ') || 'details'}`;
    case 'batch.capacity_changed': return `Changed the capacity from ${details.from} to ${details.to}`;
    case 'batch.frozen': return 'Froze the batch';
    case 'batch.unfrozen': return 'Unfroze the batch';
    case 'batch.archived': return 'Archived the batch';
    case 'batch.unarchived': return 'Unarchived the batch';
    case 'course.linked': return `Assigned ${course}; ${plural(details.studentsEnrolled || 0, 'student')} got access`;
    case 'course.unlinked': return `Removed ${course}; ${plural(details.accessRevoked || 0, 'student')} lost access${details.accessKept ? `, ${details.accessKept} kept it` : ''}`;
    case 'student.added': return `${details.rejoined ? 'Added back' : 'Added'} ${student}`;
    case 'student.removed': return `Removed ${student}${details.accessRevoked ? `; access to ${plural(details.accessRevoked, 'course')} revoked` : ''}`;
    case 'access.granted': return `Granted ${student} access to ${course}`;
    case 'access.revoked': return `Revoked ${student}'s access to ${course}`;
    case 'teachers.changed': return [
      details.added?.length ? `Assigned ${details.added.join(', ')} as class teacher` : '',
      details.removed?.length ? `Removed ${details.removed.join(', ')} as class teacher` : '',
    ].filter(Boolean).join('; ') || 'Changed the class teachers';
    default: return entry.action;
  }
}

const ACTIVITY_ICONS = { batch: 'ti-layout-grid2', course: 'ti-book', student: 'ti-user', access: 'ti-key', teachers: 'ti-id-badge' };
const ACTIVITY_GROUPS = [['', 'All'], ['students', 'Students'], ['access', 'Access'], ['courses', 'Courses'], ['batch', 'Batch'], ['teachers', 'Teachers']];
const NEGATIVE_ACTIONS = ['student.removed', 'access.revoked', 'course.unlinked', 'batch.frozen', 'batch.archived'];

function ActivityTab({ batch, refreshKey }) {
  const [group, setGroup] = useState('');
  const [page, setPage] = useState(1);
  const { data, isLoading, isRefreshing, error, reload } = useLoader(() => batchesApi.listActivity(batch.id, { page, group }), [batch.id, page, group, refreshKey]);
  // Entries under the day they happened on, latest day first.
  const days = useMemo(() => {
    const out = [];
    (data?.rows || []).forEach((entry) => {
      const label = dayLabel(entry.at);
      if (out.length === 0 || out[out.length - 1].label !== label) out.push({ label, entries: [] });
      out[out.length - 1].entries.push(entry);
    });
    return out;
  }, [data]);

  return (
    <>
      <div className="bd-toolbar">
        <div className="bd-segment" role="group" aria-label="Kind of activity">
          {ACTIVITY_GROUPS.map(([value, label]) => (
            <button key={value} type="button" className={group === value ? 'active' : ''} aria-pressed={group === value} onClick={() => { setGroup(value); setPage(1); }}>{label}</button>
          ))}
        </div>
        {data ? <span className="bd-toolbar-hint">{plural(data.total, 'entry', 'entries')}</span> : null}
      </div>
      <TabState isLoading={isLoading} error={error} onRetry={reload}>
        {data && data.rows.length === 0 ? (
          <EmptyState icon="ti-time" title="No Activity">Nothing has been recorded for this batch{group ? ' under this filter' : ''} yet.</EmptyState>
        ) : (
          <div className={`bd-card bd-timeline ${isRefreshing ? 'is-refreshing' : ''}`}>
            {days.map((day) => (
              <div key={day.label} className="bd-timeline-day">
                <div className="bd-timeline-date">{day.label}</div>
                {day.entries.map((entry) => {
                  const kind = entry.action.split('.')[0];
                  return (
                    <div key={entry.id} className="bd-timeline-row">
                      <span className={`bd-timeline-icon kind-${kind} ${NEGATIVE_ACTIONS.includes(entry.action) ? 'is-negative' : ''}`}><Icon className={`ti ${ACTIVITY_ICONS[kind] || 'ti-time'}`} /></span>
                      <div className="bd-timeline-text">
                        <div>{describeActivity(entry)}</div>
                        <div className="course-info muted">by {entry.actor?.name || (entry.actor?.id ? 'System' : 'Unknown')}</div>
                      </div>
                      <time className="course-info muted" dateTime={new Date(entry.at * 1000).toISOString()} title={formatDateTime(entry.at)}>{formatTime(entry.at)}</time>
                    </div>
                  );
                })}
              </div>
            ))}
            {data && data.totalPages > 1 ? (
              <div className="bd-pager">
                <button type="button" className="pagination-btn" disabled={page <= 1} onClick={() => setPage(page - 1)}><Icon className="ti ti-angle-left" /> Newer</button>
                <span className="course-info muted">Page {data.page} of {data.totalPages}</span>
                <button type="button" className="pagination-btn" disabled={page >= data.totalPages} onClick={() => setPage(page + 1)}>Older <Icon className="ti ti-angle-right" /></button>
              </div>
            ) : null}
          </div>
        )}
      </TabState>
    </>
  );
}

/* ───────────────────────────── The page ───────────────────────────── */

function PageSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading the batch">
      <div className="bd-hero is-skeleton"><div className="bd-skel" style={{ width: '38%', height: 26 }} /><div className="bd-skel" style={{ width: '62%' }} /></div>
      <div className="bd-kpis">
        {Array.from({ length: 5 }, (_, index) => (
          <div key={index} className="bd-card bd-kpi"><div className="bd-skel" style={{ width: '50%' }} /><div className="bd-skel" style={{ width: '35%', height: 30 }} /><div className="bd-skel" style={{ width: '80%' }} /></div>
        ))}
      </div>
      <TableSkeleton rows={6} columns={4} />
    </div>
  );
}

export default function BatchDetailPage() {
  const { can } = usePermission();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const batchId = Number(searchParams.get('id')) || 0;
  const tabs = TABS.filter((tab) => !tab.needs || can(tab.needs));
  const activeTab = tabs.some((tab) => tab.id === searchParams.get('tab')) ? searchParams.get('tab') : 'students';

  const [overview, setOverview] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [attendanceWindow, setAttendanceWindow] = useState('last30Days');
  const [openModal, setOpenModal] = useState(null); // 'students' | 'addStudents' | 'courses' | 'teachers'
  const [statusChange, setStatusChange] = useState(null); // 'freeze' | 'unfreeze' | 'archive' | 'unarchive'
  const [isChangingStatus, setIsChangingStatus] = useState(false);
  // Stops a second click on the confirm button that lands in the same tick.
  const changingStatusRef = useRef(false);
  const [toasts, setToasts] = useState([]);
  const toastId = useRef(0);
  const tabRefs = useRef({});

  const showToast = useCallback((type, title, message) => {
    toastId.current += 1;
    const id = toastId.current;
    setToasts((current) => [...current, { id, type, title, message }]);
    window.setTimeout(() => setToasts((current) => current.filter((toast) => toast.id !== id)), 5500);
  }, []);

  const load = useCallback(async () => {
    if (!batchId) {
      setLoadError('No batch was chosen.');
      setIsLoading(false);
      return;
    }
    try {
      setOverview(await batchesApi.getOverview(batchId));
      setLoadError('');
    } catch (error) {
      setLoadError(apiError(error, 'Could not load the batch.').message);
    } finally {
      setIsLoading(false);
    }
  }, [batchId]);

  useEffect(() => {
    setIsLoading(true);
    setOverview(null);
    load();
  }, [load]);

  const batchName = overview?.batch?.batchName;
  usePageName(batchName ? `${batchName} · Batch` : '');

  // After any change: fresh figures, and the open tab reads again.
  const refresh = useCallback(() => {
    load();
    setRefreshKey((value) => value + 1);
  }, [load]);

  const showActionError = useCallback((error, fallback) => {
    const { code, message } = apiError(error, fallback);
    if (code === 'batch_frozen') showToast('error', 'Batch Frozen', `${message}. Unfreeze it to make changes.`);
    else if (code === 'batch_archived') showToast('error', 'Batch Archived', `${message}. Unarchive it to make changes.`);
    else if (code === 'batch_full') showToast('error', 'Batch Full', `${FULL_REASON} Raise the capacity or remove a student first.`);
    else showToast('error', 'Error', message);
    refresh();
  }, [showToast, refresh]);

  function selectTab(tab) {
    const next = new URLSearchParams(searchParams);
    next.set('tab', tab);
    setSearchParams(next, { replace: true });
  }

  // Arrow keys move between tabs, as in any tab list.
  function onTabKeyDown(event) {
    const index = tabs.findIndex((tab) => tab.id === activeTab);
    const move = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    const target = event.key === 'Home' ? tabs[0] : event.key === 'End' ? tabs[tabs.length - 1] : move ? tabs[(index + move + tabs.length) % tabs.length] : null;
    if (!target) return;
    event.preventDefault();
    selectTab(target.id);
    tabRefs.current[target.id]?.focus();
  }

  async function confirmStatusChange() {
    if (!statusChange || changingStatusRef.current) return;
    const name = overview.batch.batchName;
    changingStatusRef.current = true;
    setIsChangingStatus(true);
    try {
      if (statusChange === 'freeze' || statusChange === 'unfreeze') await batchesApi.setFrozen(batchId, statusChange === 'freeze');
      else await batchesApi.setArchived(batchId, statusChange === 'archive');
      const done = { freeze: 'frozen', unfreeze: 'unfrozen', archive: 'archived', unarchive: 'unarchived' }[statusChange];
      showToast('success', 'Batch Updated', `${name} has been ${done}.`);
      setStatusChange(null);
      refresh();
    } catch (error) {
      setStatusChange(null);
      showActionError(error, 'Could not change the status of the batch.');
    } finally {
      changingStatusRef.current = false;
      setIsChangingStatus(false);
    }
  }

  const popupBlocked = () => showToast('error', 'Pop-up Blocked', 'Allow pop-ups for this site to open the printable report.');
  const toastRegion = <ToastRegion toasts={toasts} onDismiss={(id) => setToasts((current) => current.filter((toast) => toast.id !== id))} />;

  if (isLoading || !overview) {
    return (
      <section className="batch-management-page batch-detail-page data-table-page">
        {toastRegion}
        {isLoading ? <PageSkeleton /> : (
          <>
            <Link className="bd-crumb is-plain" to="/batch"><Icon className="ti ti-angle-left" /> Batch Management</Link>
            <div className="empty-state" role="alert">
              <Icon className="ti ti-alert" />
              <h3>Could not load the batch</h3>
              <p>{loadError}</p>
              {batchId ? <button type="button" className="legacy-btn legacy-btn-default" style={{ marginTop: 12 }} onClick={() => { setIsLoading(true); load(); }}><Icon className="ti ti-reload" /> Retry</button> : null}
            </div>
          </>
        )}
      </section>
    );
  }

  const { batch, access, attendance, performance } = overview;
  const phase = batchPhase(batch);
  const blocked = lockedReason(batch);
  const isFull = batch.seatsLeft === 0;
  const hasLimit = batch.numberOfStudents > 0;
  const fill = hasLimit ? Math.min(100, Math.round((batch.mappedCandidates / batch.numberOfStudents) * 100)) : 0;
  const window_ = attendance[attendanceWindow];
  const canEditStudents = can(PERMS.BATCHES_STUDENTS_EDIT);
  const addBlocked = blocked || (isFull ? FULL_REASON : '');
  const accessShare = access.students > 0 ? Math.round((access.granted / access.students) * 100) : 0;

  const moreItems = can(PERMS.BATCHES_FREEZE) ? [
    ...(batch.isArchived ? [] : [batch.isFrozen
      ? { label: 'Unfreeze Batch', hint: 'Allow changes again', icon: 'ti-unlock', onClick: () => setStatusChange('unfreeze') }
      : { label: 'Freeze Batch', hint: 'Stop every change for now', icon: 'ti-lock', onClick: () => setStatusChange('freeze') }]),
    batch.isArchived
      ? { label: 'Unarchive Batch', hint: 'Make it an active batch again', icon: 'ti-back-left', onClick: () => setStatusChange('unarchive') }
      : { label: 'Archive Batch', hint: 'Read-only, out of the batch list', icon: 'ti-archive', danger: true, onClick: () => setStatusChange('archive') },
  ] : [];

  const STATUS_COPY = {
    freeze: ['Freeze Batch', `Freeze "${batch.batchName}"? Its details, students and courses can't be changed until it is unfrozen. Students stay enrolled.`, 'ti-lock', true],
    unfreeze: ['Unfreeze Batch', `Unfreeze "${batch.batchName}"? Its details, students and courses can be changed again.`, 'ti-unlock', false],
    archive: ['Archive Batch', `Archive "${batch.batchName}"? It becomes read-only and leaves the batch list and every batch picker; you find it under the Archived filter. Students keep their membership and their course access.`, 'ti-archive', true],
    unarchive: ['Unarchive Batch', `Unarchive "${batch.batchName}"? It becomes an active batch again.`, 'ti-back-left', false],
  };

  return (
    <section className="batch-management-page batch-detail-page data-table-page">
      {toastRegion}

      <header className="bd-hero">
        <Link className="bd-crumb" to="/batch"><Icon className="ti ti-angle-left" /> Batch Management</Link>
        <div className="bd-hero-main">
          <span className="page-header-icon-box"><Icon className="ti ti-layout-grid2" /></span>
          <div className="bd-hero-text">
            <div className="bd-title-line">
              <h2>{batch.batchName}</h2>
              <span className={`bd-status is-${phase}`}><span className="bd-status-dot" />{BATCH_PHASE_LABELS[phase]}</span>
              {isFull ? <span className="bd-status is-full">Full</span> : null}
            </div>
            {batch.description ? <p className="bd-description">{batch.description}</p> : null}
            <div className="bd-facts">
              <span title="Students / capacity"><Icon className="ti ti-users" /> <strong>{batch.mappedCandidates} / {batch.numberOfStudents || '∞'}</strong> students</span>
              {batch.prepJourneyType && batch.prepJourneyYear ? <span title="Prep journey"><Icon className="ti ti-flag" /> {batch.prepJourneyType} {batch.prepJourneyYear}</span> : null}
              <span title={batch.type === 'ONLINE' ? 'Online batch' : 'Location'}><Icon className={`ti ${batch.type === 'ONLINE' ? 'ti-world' : 'ti-location-pin'}`} /> {batch.type === 'ONLINE' ? 'Online' : (batch.locationName || 'Offline')}</span>
              <span title="Commence to conclude"><Icon className="ti ti-calendar" /> {formatDate(batch.startDate)} to {formatDate(batch.endDate)}</span>
            </div>
            <div className="bd-hero-teachers">
              <span className="bd-hero-label">Class teachers</span>
              {batch.classTeachers.length === 0 ? <span className="bd-hero-none">None assigned</span> : batch.classTeachers.map((teacher) => (
                <button key={`${teacher.type}:${teacher.id}`} type="button" className="bd-hero-teacher" title={teacher.type === 'mentor' ? 'Mentor' : 'Instructor'} onClick={() => selectTab('teachers')}>
                  <Avatar src={teacher.photo} name={teacher.name} className="bd-hero-avatar" />{teacher.name}
                </button>
              ))}
            </div>
          </div>
          <div className="bd-hero-actions">
            {canEditStudents ? (
              <button type="button" className="page-action-button" disabled={Boolean(addBlocked)} title={addBlocked || undefined} onClick={() => setOpenModal('addStudents')}>
                <Icon className="ti ti-plus" /> Add Student
              </button>
            ) : null}
            {can(PERMS.BATCHES_EDIT) ? (
              <button type="button" className="bd-hero-btn" disabled={Boolean(blocked)} title={blocked || undefined} onClick={() => navigate(`/batch?edit=${batch.id}`)}>
                <Icon className="ti ti-pencil" /> Edit Batch
              </button>
            ) : null}
            <MoreMenu items={moreItems} />
          </div>
        </div>
      </header>

      {blocked ? <div className="bd-banner" role="status"><Icon className="ti ti-lock" /> {blocked}</div> : null}

      <BatchCoverageSummary batchId={batch.id} />

      <div className="bd-kpis">
        <div className="bd-card bd-kpi">
          <div className="bd-kpi-head"><span><Icon className="ti ti-users" /> Capacity</span></div>
          <div className="bd-kpi-figure">{batch.mappedCandidates}<small> / {batch.numberOfStudents || '∞'}</small></div>
          {hasLimit ? <div className="bd-split-bar"><div className={`bd-split-fill ${isFull ? 'is-full' : ''}`} style={{ width: `${fill}%` }} /></div> : null}
          <div className="bd-kpi-sub">{!hasLimit ? 'No seat limit' : isFull ? 'Batch is full' : `${plural(batch.seatsLeft, 'seat')} left`}</div>
          <button type="button" className="bd-kpi-link" onClick={() => selectTab('students')}>View students <Icon className="ti ti-angle-right" /></button>
        </div>

        <div className="bd-card bd-kpi">
          <div className="bd-kpi-head">
            <span><Icon className="ti ti-check-box" /> Attendance</span>
            <div className="bd-toggle" role="group" aria-label="Attendance period">
              <button type="button" className={attendanceWindow === 'last7Days' ? 'active' : ''} aria-pressed={attendanceWindow === 'last7Days'} onClick={() => setAttendanceWindow('last7Days')}>7d</button>
              <button type="button" className={attendanceWindow === 'last30Days' ? 'active' : ''} aria-pressed={attendanceWindow === 'last30Days'} onClick={() => setAttendanceWindow('last30Days')}>30d</button>
            </div>
          </div>
          <div className="bd-kpi-row">
            <Ring percent={window_.percent} />
            <div className="bd-kpi-sub">
              {window_.tracked === 0 ? 'No student is set up for attendance' : (
                <>
                  <div><strong>{window_.present}</strong> present</div>
                  <div><strong>{window_.absent}</strong> absent</div>
                  <div className={window_.lowAttendance > 0 ? 'tone-low' : ''}><strong>{window_.lowAttendance}</strong> under 75%</div>
                </>
              )}
            </div>
          </div>
          <button type="button" className="bd-kpi-link" onClick={() => selectTab('attendance')}>Attendance report <Icon className="ti ti-angle-right" /></button>
        </div>

        <div className="bd-card bd-kpi">
          <div className="bd-kpi-head"><span><Icon className="ti ti-bar-chart" /> Performance</span></div>
          <div className="bd-kpi-scores">
            <div><span>Average score</span><Meter percent={performance.averageScore} /></div>
            <div><span>Average mock score</span><Meter percent={performance.averageMockScore} /></div>
          </div>
          <div className="bd-kpi-sub">{performance.studentsWithTests} of {plural(access.students, 'student')} with a score</div>
          <button type="button" className="bd-kpi-link" onClick={() => selectTab('performance')}>Performance report <Icon className="ti ti-angle-right" /></button>
        </div>

        <div className={`bd-card bd-kpi ${access.pending > 0 ? 'is-attention' : ''}`}>
          <div className="bd-kpi-head"><span><Icon className="ti ti-key" /> Course Access</span></div>
          {access.courses.length === 0 ? <div className="bd-kpi-sub">No course is assigned to this batch.</div> : (
            <>
              <div className="bd-kpi-pair">
                <div><div className="bd-kpi-figure tone-good">{access.granted}</div><span>Granted</span></div>
                <div><div className={`bd-kpi-figure ${access.pending > 0 ? 'tone-fair' : 'tone-muted'}`}>{access.pending}</div><span>Pending</span></div>
              </div>
              <div className="bd-split-bar is-access"><div className="bd-split-fill" style={{ width: `${accessShare}%` }} /></div>
              <div className="bd-kpi-sub">{access.pending > 0 ? `${plural(access.pending, 'student')} pending access` : 'Every student has access to every course'}</div>
            </>
          )}
          <button type="button" className="bd-kpi-link" onClick={() => selectTab('courses')}>{access.pending > 0 && canEditStudents ? 'Review and grant access' : 'Courses and access'} <Icon className="ti ti-angle-right" /></button>
        </div>

        <div className="bd-card bd-kpi">
          <div className="bd-kpi-head"><span><Icon className="ti ti-cup" /> Top Performers</span></div>
          {performance.topPerformers.length === 0 ? <div className="bd-kpi-sub">No student has a scored test yet.</div> : (
            <ol className="bd-top-list">
              {performance.topPerformers.map((student, index) => (
                <li key={student.id}>
                  <span className={`bd-rank ${index < 3 ? `is-top is-${index + 1}` : ''}`}>{index + 1}</span>
                  <a className="bd-student-link" href={`/candidate-detail?id=${student.id}`} target="_blank" rel="noopener noreferrer">{student.name}</a>
                  <strong className={`tone-${percentTone(student.performance)}`}>{student.performance}%</strong>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>

      <div className="bd-tabs" role="tablist" aria-label="Batch sections" onKeyDown={onTabKeyDown}>
        {tabs.map((tab) => (
          <button
            key={tab.id}
            ref={(node) => { tabRefs.current[tab.id] = node; }}
            type="button"
            role="tab"
            id={`bd-tab-${tab.id}`}
            aria-selected={activeTab === tab.id}
            aria-controls="bd-tab-panel"
            tabIndex={activeTab === tab.id ? 0 : -1}
            className={`bd-tab ${activeTab === tab.id ? 'active' : ''}`}
            onClick={() => selectTab(tab.id)}
          >
            <Icon className={`ti ${tab.icon}`} /> {tab.label}
            {tab.id === 'students' ? <span className="bd-tab-count">{batch.mappedCandidates}</span> : null}
            {tab.id === 'courses' ? <span className={`bd-tab-count ${access.pending > 0 ? 'warn' : ''}`} title={access.pending > 0 ? `${plural(access.pending, 'student')} pending access` : 'Courses assigned'}>{access.pending > 0 ? `${access.pending} pending` : access.courses.length}</span> : null}
            {tab.id === 'teachers' ? <span className="bd-tab-count">{batch.classTeachers.length}</span> : null}
          </button>
        ))}
      </div>

      <div className="bd-tab-panel" role="tabpanel" id="bd-tab-panel" aria-labelledby={`bd-tab-${activeTab}`}>
        {activeTab === 'students' ? (
          <StudentsTab
            batch={batch}
            refreshKey={refreshKey}
            canEdit={canEditStudents}
            onAdd={() => setOpenModal('addStudents')}
            onManage={() => setOpenModal('students')}
            onGranted={refresh}
            showToast={showToast}
            onActionError={showActionError}
          />
        ) : null}
        {activeTab === 'courses' ? (
          <CoursesTab
            batch={batch}
            access={access}
            canGrant={canEditStudents}
            canEditCourses={can(PERMS.BATCHES_COURSES_EDIT)}
            onManage={() => setOpenModal('courses')}
            onGranted={refresh}
            showToast={showToast}
            onActionError={showActionError}
          />
        ) : null}
        {activeTab === 'assessments' ? <AssessmentsTab batch={batch} /> : null}
        {activeTab === 'attendance' ? <AttendanceTab batch={batch} onPopupBlocked={popupBlocked} /> : null}
        {activeTab === 'performance' ? <PerformanceTab batch={batch} onPopupBlocked={popupBlocked} /> : null}
        {activeTab === 'timings' ? <TimingsTab batch={batch} canEdit={can(PERMS.BATCHES_EDIT)} onManage={() => setOpenModal('timings')} /> : null}
        {activeTab === 'teachers' ? <TeachersTab batch={batch} canEdit={can(PERMS.BATCHES_EDIT)} onManage={() => setOpenModal('teachers')} /> : null}
        {activeTab === 'activity' ? <ActivityTab batch={batch} refreshKey={refreshKey} /> : null}
      </div>

      <BatchTimingsModal
        open={openModal === 'timings'}
        batch={batch}
        onClose={() => setOpenModal(null)}
        onSaved={() => { setOpenModal(null); refresh(); }}
        showToast={showToast}
        onActionError={showActionError}
      />
      <BatchTeachersModal
        open={openModal === 'teachers'}
        batch={batch}
        onClose={() => setOpenModal(null)}
        onSaved={() => { setOpenModal(null); refresh(); }}
        showToast={showToast}
        onActionError={showActionError}
      />
      <BatchCoursesModal
        open={openModal === 'courses'}
        batch={batch}
        onClose={() => setOpenModal(null)}
        onChanged={refresh}
        showToast={showToast}
        onActionError={showActionError}
      />
      <BatchStudentsModal
        open={openModal === 'students'}
        batch={batch}
        canEdit={canEditStudents}
        initialAccess="all"
        onClose={() => setOpenModal(null)}
        onAddStudents={() => setOpenModal('addStudents')}
        onChanged={refresh}
        showToast={showToast}
        onActionError={showActionError}
      />
      <AddStudentsModal
        open={openModal === 'addStudents'}
        batch={batch}
        onClose={() => setOpenModal(null)}
        onAdded={(result) => {
          const waiting = result.coursesPendingAccess > 0;
          showToast('success', 'Students Added', `${plural(result.added, 'student')} added to ${batch.batchName}.${waiting ? ` They do not have access to its ${plural(result.coursesPendingAccess, 'course')} yet: grant it under Courses.` : ''}`);
          setOpenModal(null);
          refresh();
          selectTab(waiting ? 'courses' : 'students');
        }}
        showToast={showToast}
        onActionError={showActionError}
      />

      <div className={`legacy-modal-backdrop ${statusChange ? 'active' : ''}`} onClick={() => setStatusChange(null)}>
        <div className="legacy-modal-dialog legacy-confirm" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}>
          {statusChange ? (
            <>
              <div className={`legacy-modal-header ${STATUS_COPY[statusChange][3] ? 'legacy-danger-header' : ''}`}>
                <h3>{STATUS_COPY[statusChange][0]}</h3>
                <button type="button" className="legacy-modal-close" aria-label="Close" onClick={() => setStatusChange(null)}><Icon className="ti ti-close" /></button>
              </div>
              <div className="legacy-modal-body"><p className="batch-freeze-copy">{STATUS_COPY[statusChange][1]}</p></div>
              <div className="legacy-modal-footer">
                <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setStatusChange(null)}>Cancel</button>
                <button type="button" className={`legacy-btn ${STATUS_COPY[statusChange][3] ? 'legacy-btn-danger' : 'legacy-btn-success'}`} disabled={isChangingStatus} onClick={confirmStatusChange}>
                  <Icon className={`ti ${STATUS_COPY[statusChange][2]}`} /> {STATUS_COPY[statusChange][0]}
                </button>
              </div>
            </>
          ) : null}
        </div>
      </div>
    </section>
  );
}
