import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { apiErrorMessage } from '../lib/api';
import {
  createParentProfile, getParentProfile, linkStudentToParent, listParentProfiles, makeParentPrimaryContact, unlinkStudentFromParent,
} from '../lib/parentsApi';
import { searchCandidates } from '../lib/peopleApi';
import useDebouncedValue from '../hooks/useDebouncedValue';
import { usePermission } from '../lib/userStore';
import { PERMS } from '../lib/permissions';
import Avatar from '../components/Avatar';
import { confirmDialog } from '../components/DialogHost';
import FilterDropdown from '../components/FilterDropdown';
import Icon from '../components/Icon';
import ParentProfileForm from '../components/ParentProfileForm';
import Select from '../components/Select';
import ToastRegion from '../components/ToastRegion';
import { formatPhone, telHref } from '../lib/phone';
import { formatInstitute } from '../lib/instituteTime';
import { instituteLocale } from '../lib/localisation';
import './ParentProfilesPage.css';

const MAX_PAGE_BUTTONS = 5;
const TYPEAHEAD_DEBOUNCE_MS = 300;
const MIN_QUERY = 2;

const CHILDREN_OPTIONS = [
  { value: '', label: 'Any number of students' },
  { value: 'none', label: 'No linked student' },
  { value: 'one', label: 'One student' },
  { value: 'multiple', label: 'More than one child' },
];

const PRIMARY_OPTIONS = [
  { value: '', label: 'Primary or not' },
  { value: 'yes', label: 'Primary contact of a student' },
  { value: 'no', label: 'Linked, but not a primary contact' },
];

const STATUS_OPTIONS = [
  { value: '', label: 'All accounts' },
  { value: 'active', label: 'Active' },
  { value: 'blocked', label: 'Blocked' },
  { value: 'inactive', label: 'Inactive' },
];

const STATUS_META = {
  active: { label: 'Active', tone: 'good' },
  blocked: { label: 'Blocked', tone: 'bad' },
  inactive: { label: 'Inactive', tone: 'muted' },
};

function pageNumbers(current, total) {
  const end = Math.min(total, Math.max(1, current - Math.floor(MAX_PAGE_BUTTONS / 2)) + MAX_PAGE_BUTTONS - 1);
  const start = Math.max(1, end - MAX_PAGE_BUTTONS + 1);
  return Array.from({ length: end - start + 1 }, (_, index) => start + index);
}

function formatDateTime(seconds) {
  if (!seconds) return '';
  return formatInstitute(seconds, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function formatDate(value) {
  if (!value) return '';
  const date = new Date(`${String(value).slice(0, 10)}T12:00:00`);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString(instituteLocale(), { day: 'numeric', month: 'short', year: 'numeric' });
}

const phoneOf = (parent) => formatPhone(parent);
const linkedOf = (parent) => (parent.students || []).filter((student) => student.linkStatus === 'linked');

function StatusTag({ status }) {
  const meta = STATUS_META[status] || STATUS_META.inactive;
  return <span className={`pp-tag pp-tone-${meta.tone}`}>{meta.label}</span>;
}

function PrimaryTag({ title }) {
  return <span className="pp-tag pp-tone-primary" title={title}><Icon className="ti ti-star" /> Primary contact</span>;
}

export default function ParentProfilesPage() {
  const { can } = usePermission();
  const canEdit = can(PERMS.PARENTS_EDIT);
  const canOpenStudent = can(PERMS.STUDENT_DETAIL_VIEW);
  const canSearchStudents = can(PERMS.STUDENTS_VIEW);
  const [params, setParams] = useSearchParams();

  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);

  const [search, setSearch] = useState('');
  const searchKey = useDebouncedValue(search).trim();
  // ?student= opens the page already filtered to one student's parents.
  const [student, setStudent] = useState(() => params.get('student') || '');
  const studentKey = useDebouncedValue(student).trim();
  const [children, setChildren] = useState('');
  const [primary, setPrimary] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(20);

  const [openId, setOpenId] = useState(null);
  const [adding, setAdding] = useState(false);

  const [toasts, setToasts] = useState([]);
  const toastIdRef = useRef(0);
  const showToast = useCallback((type, title, message) => {
    const id = toastIdRef.current + 1;
    toastIdRef.current = id;
    setToasts((current) => [...current, { id, type, title, message }]);
    window.setTimeout(() => setToasts((current) => current.filter((toast) => toast.id !== id)), 6000);
  }, []);

  const requestRef = useRef(0);
  const load = useCallback(async ({ quiet = false } = {}) => {
    const request = requestRef.current + 1;
    requestRef.current = request;
    if (!quiet) setLoading(true);
    setLoadError(null);
    try {
      const result = await listParentProfiles({ search: searchKey, student: studentKey, children, primary, status, page, size });
      if (requestRef.current !== request) return;
      if (result.rows.length === 0 && page > 1) {
        setPage(page - 1);
        return;
      }
      setRows(result.rows);
      setTotal(result.total);
      setTotalPages(result.totalPages);
    } catch (error) {
      if (requestRef.current !== request) return;
      setLoadError(apiErrorMessage(error, 'The parent profiles could not be loaded.'));
    } finally {
      if (requestRef.current === request) setLoading(false);
    }
  }, [searchKey, studentKey, children, primary, status, page, size]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { setPage(1); }, [searchKey, studentKey]);
  useEffect(() => {
    if ((params.get('student') || '') === studentKey) return;
    const next = new URLSearchParams(params);
    if (studentKey) next.set('student', studentKey); else next.delete('student');
    setParams(next, { replace: true });
  }, [studentKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // A change made in the drawer: keep the row in step without reloading the page of results.
  const onParentChanged = useCallback((parent) => {
    setRows((current) => current.map((row) => (row.id === parent.id ? parent : row)));
  }, []);

  const filtered = !!(searchKey || studentKey || children || primary || status);
  const clearFilters = () => { setSearch(''); setStudent(''); setChildren(''); setPrimary(''); setStatus(''); setPage(1); };
  const columnCount = 7;
  const showingStart = total === 0 ? 0 : (page - 1) * size + 1;
  const showingEnd = Math.min(page * size, total);

  const studentLink = (item) => (canOpenStudent
    ? <Link className="name-link" to={`/student-360?id=${encodeURIComponent(item.id)}`} onClick={(event) => event.stopPropagation()}>{item.name}</Link>
    : item.name);

  return (
    <section className="candidate-profile-page data-table-page parent-profiles-page">
      <ToastRegion toasts={toasts} onDismiss={(id) => setToasts((current) => current.filter((toast) => toast.id !== id))} />

      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="ti ti-id-badge" /></span>
          <div>
            <h2>Parent Profiles</h2>
            <p>Every parent account and the students linked to it. Each student has one primary contact: the parent who gets absence alerts. A hostel leave decision goes to the parent who asked for the leave. Other linked parents can only sign in to the parent portal.</p>
          </div>
        </div>
        {canEdit && (
          <button type="button" className="legacy-btn legacy-btn-primary" onClick={() => setAdding(true)}>
            <Icon className="ti ti-plus" /> Add parent
          </button>
        )}
      </div>

      <div className="filter-bar">
        <div className="search-wrapper">
          <Icon className={`ti ${search ? 'ti-close' : 'ti-search'}`} onClick={() => setSearch('')} />
          <input
            type="text"
            className="search-input"
            placeholder="Parent's name, mobile or email..."
            aria-label="Search by parent"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
        <div className="search-wrapper">
          <Icon className={`ti ${student ? 'ti-close' : 'ti-user'}`} onClick={() => setStudent('')} />
          <input
            type="text"
            className="search-input"
            placeholder="Student's name, mobile or ID..."
            aria-label="Search by student"
            value={student}
            onChange={(event) => setStudent(event.target.value)}
          />
        </div>
        <FilterDropdown label={CHILDREN_OPTIONS[0].label} value={children} options={CHILDREN_OPTIONS} ariaLabel="Filter by number of linked students" onChange={(value) => { setChildren(value); setPage(1); }} />
        <FilterDropdown label={PRIMARY_OPTIONS[0].label} value={primary} options={PRIMARY_OPTIONS} ariaLabel="Filter by primary contact" onChange={(value) => { setPrimary(value); setPage(1); }} />
        <FilterDropdown label={STATUS_OPTIONS[0].label} value={status} options={STATUS_OPTIONS} ariaLabel="Filter by account status" align="right" onChange={(value) => { setStatus(value); setPage(1); }} />
      </div>

      <div className="students-table-container">
        <table className="students-table">
          <thead>
            <tr>
              <th>Parent</th>
              <th>Mobile</th>
              <th>Email &amp; place</th>
              <th>Account</th>
              <th>Last login</th>
              <th>Linked students</th>
              <th aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {loading ? (
              [...Array(8)].map((_, index) => (
                <tr key={index}>
                  <td>
                    <div className="student-name-cell">
                      <div className="student-avatar-placeholder skeleton-circle" />
                      <div>
                        <div className="skeleton-line skeleton-medium" />
                        <div className="skeleton-line skeleton-short" />
                      </div>
                    </div>
                  </td>
                  {[...Array(columnCount - 1)].map((__, cell) => <td key={cell}><div className="skeleton-line skeleton-short" /></td>)}
                </tr>
              ))
            ) : loadError ? (
              <tr>
                <td colSpan={columnCount}>
                  <div className="empty-state" role="alert">
                    <Icon className="ti ti-alert" />
                    <h3>Could not load parent profiles</h3>
                    <p>{loadError}</p>
                    <button type="button" className="legacy-btn legacy-btn-default" onClick={() => load()}>Try Again</button>
                  </div>
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={columnCount}>
                  <div className="empty-state">
                    <Icon className="ti ti-id-badge" />
                    <h3>No parent profiles found</h3>
                    <p>{filtered ? 'Nothing matches the search and filters.' : 'No parent has an account yet. A profile is created when a parent first signs in to the parent portal, or when you add one.'}</p>
                    {filtered && <button type="button" className="legacy-btn legacy-btn-default" onClick={clearFilters}>Clear filters</button>}
                  </div>
                </td>
              </tr>
            ) : (
              rows.map((parent) => {
                const linked = linkedOf(parent);
                return (
                  <tr key={parent.id} className="pp-row" onClick={() => setOpenId(parent.id)}>
                    <td>
                      <div className="student-name-cell">
                        <Avatar src={parent.photo} name={parent.name} className="student-avatar pp-avatar" />
                        <div>
                          <div className="student-name">
                            <button type="button" className="pp-name-btn" onClick={(event) => { event.stopPropagation(); setOpenId(parent.id); }}>{parent.name}</button>
                          </div>
                          <div className="student-id">{parent.relation || 'Relation not set'} · ID: {parent.id}</div>
                        </div>
                      </div>
                    </td>
                    <td><div className="contact-info"><Icon className="ti ti-mobile" /> {phoneOf(parent)}</div></td>
                    <td>
                      <div>{parent.email || '—'}</div>
                      {parent.place && <div className="pp-sub">{parent.place}</div>}
                    </td>
                    <td><StatusTag status={parent.status} /></td>
                    <td>{parent.lastLoginAt ? formatDateTime(parent.lastLoginAt) : <span className="pp-sub">Never signed in</span>}</td>
                    <td>
                      {linked.length === 0 ? (
                        <span className="pp-tag pp-tone-warn">No linked student</span>
                      ) : (
                        <div className="pp-children">
                          <span className="pp-count">{linked.length}</span>
                          <div>
                            {linked.map((item) => (
                              <div key={item.id} className="pp-child">
                                {studentLink(item)}
                                {item.isPrimary && <Icon className="ti ti-star pp-star" title="Primary contact for this student" aria-label="Primary contact" />}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </td>
                    <td className="pp-actions">
                      <button type="button" className="legacy-btn legacy-btn-default legacy-btn-small" onClick={(event) => { event.stopPropagation(); setOpenId(parent.id); }}>
                        <Icon className="ti ti-angle-right" /> {canEdit ? 'Manage' : 'View'}
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>

        {!loading && !loadError && rows.length > 0 ? (
          <div className="pagination-container">
            <div className="pagination-info">
              <span>Showing {showingStart} to {showingEnd} of {total} parent{total === 1 ? '' : 's'}</span>
              <Select
                className="page-size-select"
                aria-label="Rows per page"
                value={size}
                onChange={(event) => { setSize(Number(event.target.value)); setPage(1); }}
              >
                {[10, 20, 50, 100].map((option) => <option key={option} value={option}>{`Show ${option}`}</option>)}
              </Select>
            </div>
            <div className="pagination-controls">
              <button type="button" className="pagination-btn" disabled={page === 1} onClick={() => setPage(page - 1)}>
                <Icon className="ti ti-angle-left" /> Previous
              </button>
              {pageNumbers(page, totalPages).map((number) => (
                <button key={number} type="button" className={`pagination-btn ${number === page ? 'active' : ''}`} onClick={() => setPage(number)}>
                  {number}
                </button>
              ))}
              <button type="button" className="pagination-btn" disabled={page === totalPages} onClick={() => setPage(page + 1)}>
                Next <Icon className="ti ti-angle-right" />
              </button>
            </div>
          </div>
        ) : null}
      </div>

      {openId !== null && (
        <ParentDrawer
          parentId={openId}
          initial={rows.find((row) => row.id === openId) || null}
          canEdit={canEdit}
          canOpenStudent={canOpenStudent}
          canSearchStudents={canSearchStudents}
          showToast={showToast}
          onChanged={onParentChanged}
          onClose={() => { setOpenId(null); load({ quiet: true }); }}
        />
      )}
      {adding && (
        <AddParentModal
          onClose={() => setAdding(false)}
          onAdded={(parent) => {
            setAdding(false);
            showToast('success', 'Parent Added', `${parent.name} has a profile now. Link a student to it so the parent sees them on first sign-in.`);
            load({ quiet: true });
            setOpenId(parent.id);
          }}
        />
      )}
    </section>
  );
}

function AddParentModal({ onClose, onAdded }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(fields) {
    setBusy(true);
    setError('');
    try {
      onAdded(await createParentProfile(fields));
    } catch (err) {
      setError(apiErrorMessage(err, 'Could not add this parent.'));
      setBusy(false);
    }
  }

  return (
    <div className="legacy-modal-backdrop active" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
      <div className="legacy-modal-dialog" role="dialog" aria-modal="true" aria-labelledby="pp-add-title">
        <div className="legacy-modal-header">
          <h3 id="pp-add-title"><Icon className="ti ti-plus" /> Add a Parent</h3>
          <button type="button" className="legacy-modal-close" aria-label="Close" disabled={busy} onClick={onClose}><Icon className="ti ti-close" /></button>
        </div>
        <div className="legacy-modal-body">
          <ParentProfileForm
            busy={busy}
            error={error}
            submitLabel="Add parent"
            note="For a parent who has not signed in to the parent portal yet. When they sign in with this mobile number, they open this profile and see the students you link to it."
            onSubmit={submit}
          />
        </div>
      </div>
    </div>
  );
}

// One parent in a side drawer: their details, the linked students as a table,
// and (with parents.edit) link another student, unlink, make primary contact.
function ParentDrawer({ parentId, initial, canEdit, canOpenStudent, canSearchStudents, showToast, onChanged, onClose }) {
  const [parent, setParent] = useState(initial);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');

  useEffect(() => {
    let cancelled = false;
    getParentProfile(parentId)
      .then((data) => { if (!cancelled && data) { setParent(data); onChanged(data); } })
      .catch((err) => { if (!cancelled) setError(apiErrorMessage(err, 'Could not load this parent.')); });
    return () => { cancelled = true; };
  }, [parentId, onChanged]);

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape' && !document.querySelector('.app-dialog-backdrop')) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const apply = (result) => { setParent(result.parent); onChanged(result.parent); return result; };
  const primaryName = (studentParents) => studentParents.find((item) => item.isPrimary)?.name || null;

  async function link(student) {
    setBusy(`link:${student.id}`);
    setError('');
    try {
      const { studentParents } = apply(await linkStudentToParent(parentId, student.id));
      const mine = studentParents.find((item) => item.id === parentId);
      const nowPrimary = primaryName(studentParents);
      showToast('success', 'Student Linked', `${student.name} is now linked to ${parent.name}${
        mine?.isPrimary ? ', as their primary contact.' : nowPrimary ? `. ${nowPrimary} stays ${student.name}'s primary contact.` : '.'}`);
      return true;
    } catch (err) {
      setError(apiErrorMessage(err, 'Could not link this student.'));
      return false;
    } finally {
      setBusy('');
    }
  }

  async function unlink(student) {
    const ok = await confirmDialog({
      title: 'Unlink Student',
      message: `Remove ${parent.name}'s link to ${student.name}? ${parent.name} will stop seeing ${student.name} in the parent app. The parent account itself is kept.${
        student.isPrimary ? ` ${parent.name} is ${student.name}'s primary contact: if another parent is linked to ${student.name}, the one linked the longest becomes the primary contact; otherwise nobody will be messaged about ${student.name}.` : ''}`,
      confirmLabel: 'Unlink',
      danger: true,
    });
    if (!ok) return;
    setBusy(`unlink:${student.id}`);
    setError('');
    try {
      const { studentParents } = apply(await unlinkStudentFromParent(parentId, student.id));
      const nowPrimary = primaryName(studentParents);
      showToast('success', 'Student Unlinked', `${student.name} is no longer linked to ${parent.name}.${
        !student.isPrimary ? '' : nowPrimary ? ` ${nowPrimary} is now ${student.name}'s primary contact.` : ` ${student.name} has no linked parent now, so nobody is messaged about them.`}`);
    } catch (err) {
      setError(apiErrorMessage(err, 'Could not unlink this student.'));
    } finally {
      setBusy('');
    }
  }

  async function makePrimary(student) {
    const ok = await confirmDialog({
      title: 'Make Primary Contact',
      message: `Make ${parent.name} the primary contact for ${student.name}? Absence alerts about ${student.name} will go to ${parent.name} only. Any other linked parent stays linked and can still sign in to the parent portal.`,
      confirmLabel: 'Make primary',
    });
    if (!ok) return;
    setBusy(`primary:${student.id}`);
    setError('');
    try {
      apply(await makeParentPrimaryContact(parentId, student.id));
      showToast('success', 'Primary Contact Changed', `${parent.name} is now the primary contact for ${student.name}.`);
    } catch (err) {
      setError(apiErrorMessage(err, 'Could not change the primary contact.'));
    } finally {
      setBusy('');
    }
  }

  const students = parent?.students || [];
  const linkedIds = new Set(students.filter((item) => item.linkStatus === 'linked').map((item) => item.id));

  return (
    <div className="legacy-modal-backdrop active is-drawer drawer-wide parent-profiles-drawer" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="legacy-modal-dialog" role="dialog" aria-modal="true" aria-labelledby="pp-drawer-title">
        <div className="legacy-modal-header">
          <h3 id="pp-drawer-title"><Icon className="ti ti-id-badge" /> Parent Profile</h3>
          <button type="button" className="legacy-modal-close" onClick={onClose} aria-label="Close"><Icon className="ti ti-close" /></button>
        </div>
        <div className="legacy-modal-body">
          {!parent ? (
            <div className="pp-empty">{error || 'Loading…'}</div>
          ) : (
            <>
              <div className="pp-head">
                <Avatar src={parent.photo} name={parent.name} className="pp-head-dp" />
                <div>
                  <div className="pp-head-name">{parent.name} <StatusTag status={parent.status} /></div>
                  <div className="pp-sub">{parent.relation || 'Relation not set'} · ID: {parent.id}</div>
                </div>
              </div>
              {parent.status !== 'active' && (
                <div className="pp-note pp-note-warn"><Icon className="ti ti-alert" /> This account is {parent.status}, so the parent cannot sign in to the parent portal.</div>
              )}
              <dl className="pp-fields">
                <div><dt>Mobile</dt><dd>{parent.mobile ? <a href={telHref(parent)}>{phoneOf(parent)}</a> : '—'}</dd></div>
                <div><dt>Email</dt><dd>{parent.email ? <a href={`mailto:${parent.email}`}>{parent.email}</a> : '—'}</dd></div>
                <div><dt>Place</dt><dd>{parent.place || '—'}</dd></div>
                <div><dt>Last login</dt><dd>{parent.lastLoginAt ? formatDateTime(parent.lastLoginAt) : 'Never signed in'}</dd></div>
                <div><dt>Profile created</dt><dd>{formatDate(parent.createdOn) || '—'}</dd></div>
                <div><dt>Primary contact for</dt><dd>{parent.primaryFor} of {parent.studentCount} linked student{parent.studentCount === 1 ? '' : 's'}</dd></div>
              </dl>

              <h4 className="pp-section-title">Linked students</h4>
              {error && <div className="pp-note pp-note-error" role="alert"><Icon className="ti ti-alert" /> {error}</div>}
              {students.length === 0 ? (
                <div className="pp-empty">No student is linked to this parent{canEdit ? '. Find one below to link.' : '.'}</div>
              ) : (
                <div className="pp-table-wrap">
                  <table className="pp-table">
                    <thead>
                      <tr><th>Student</th><th>Batch</th><th>Contact for messages</th><th>Link</th>{canEdit && <th aria-label="Actions" />}</tr>
                    </thead>
                    <tbody>
                      {students.map((item) => {
                        const linked = item.linkStatus === 'linked';
                        return (
                          <tr key={item.id} className={linked ? '' : 'pp-unlinked'}>
                            <td>
                              <strong>
                                {canOpenStudent ? <Link className="name-link" to={`/student-360?id=${encodeURIComponent(item.id)}`}>{item.name}</Link> : item.name}
                              </strong>
                              <span className="pp-sub pp-block">ID: {item.id}{item.mobile ? ` · ${formatPhone(item)}` : ''}</span>
                              {item.status !== 'active' && <span className="pp-tag pp-tone-bad">Student {item.status}</span>}
                            </td>
                            <td>{item.batches.length ? item.batches.map((batch) => batch.name).join(', ') : <span className="pp-sub">No batch</span>}</td>
                            <td>
                              {!linked ? <span className="pp-sub">—</span>
                                : item.isPrimary ? <PrimaryTag title={`Messages about ${item.name} go to ${parent.name}`} />
                                  : <span className="pp-sub">Not primary (portal access only)</span>}
                            </td>
                            <td>
                              {linked
                                ? <><span className="pp-tag pp-tone-good">Linked</span><span className="pp-sub pp-block">since {formatDate(item.linkedOn)}</span></>
                                : <><span className="pp-tag pp-tone-muted">Unlinked</span><span className="pp-sub pp-block">on {formatDate(item.unlinkedOn)}</span></>}
                            </td>
                            {canEdit && (
                              <td className="pp-row-actions">
                                {linked ? (
                                  <>
                                    {!item.isPrimary && (
                                      <button type="button" className="legacy-btn legacy-btn-default legacy-btn-small" disabled={busy !== ''} onClick={() => makePrimary(item)}>
                                        <Icon className="ti ti-star" /> {busy === `primary:${item.id}` ? 'Saving…' : 'Make primary'}
                                      </button>
                                    )}
                                    <button type="button" className="legacy-btn legacy-btn-default legacy-btn-small pp-danger-btn" disabled={busy !== ''} onClick={() => unlink(item)}>
                                      <Icon className="ti ti-na" /> {busy === `unlink:${item.id}` ? 'Unlinking…' : 'Unlink'}
                                    </button>
                                  </>
                                ) : (
                                  <button type="button" className="legacy-btn legacy-btn-default legacy-btn-small" disabled={busy !== '' || parent.status === 'inactive'} onClick={() => link(item)}>
                                    <Icon className="ti ti-link" /> {busy === `link:${item.id}` ? 'Linking…' : 'Link again'}
                                  </button>
                                )}
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {canEdit && canSearchStudents && parent.status !== 'inactive' && (
                <StudentTypeahead linkedIds={linkedIds} busy={busy !== ''} onPick={link} parentName={parent.name} />
              )}
              {canEdit && parent.status === 'inactive' && (
                <div className="pp-note pp-note-warn"><Icon className="ti ti-alert" /> An inactive parent account cannot be linked to a student.</div>
              )}
            </>
          )}
        </div>
        <div className="legacy-modal-footer">
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}

// Find a student as you type (name, mobile or email) and link them: arrow keys move, Enter links.
function StudentTypeahead({ linkedIds, busy, onPick, parentName }) {
  const [query, setQuery] = useState('');
  const term = useDebouncedValue(query.trim(), TYPEAHEAD_DEBOUNCE_MS);
  const [results, setResults] = useState({ term: '', items: [], loading: false, error: '' });
  const [active, setActive] = useState(0);
  const listRef = useRef(null);

  useEffect(() => {
    if (term.length < MIN_QUERY) {
      setResults({ term: '', items: [], loading: false, error: '' });
      return undefined;
    }
    let cancelled = false;
    setResults((current) => ({ ...current, loading: true, error: '' }));
    searchCandidates({ searchKey: term, size: 10 })
      .then((page) => { if (!cancelled) { setResults({ term, items: page.items, loading: false, error: '' }); setActive(0); } })
      .catch((err) => { if (!cancelled) setResults({ term, items: [], loading: false, error: apiErrorMessage(err, 'Could not search students.') }); });
    return () => { cancelled = true; };
  }, [term]);

  useEffect(() => {
    listRef.current?.querySelector('.pp-active')?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  async function pick(student) {
    if (busy || linkedIds.has(student.id)) return;
    if (await onPick({ id: student.id, name: student.name })) setQuery('');
  }

  function onKeyDown(event) {
    const { items } = results;
    if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && items.length) {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive((current) => (current + step + items.length) % items.length);
    } else if (event.key === 'Enter' && showResults && items[active]) {
      event.preventDefault();
      pick(items[active]);
    } else if (event.key === 'Escape' && query) {
      event.stopPropagation();
      setQuery('');
    }
  }

  const typed = query.trim();
  const waiting = typed.length >= MIN_QUERY && (results.loading || term !== typed);
  const showResults = typed.length >= MIN_QUERY && !waiting && !results.error && results.items.length > 0;

  return (
    <div className="pp-typeahead">
      <h4 className="pp-section-title">Link another student</h4>
      <div className="pp-search">
        <Icon className="ti ti-search" aria-hidden="true" />
        <input
          type="search"
          role="combobox"
          aria-expanded={showResults}
          aria-controls="pp-student-results"
          aria-activedescendant={showResults && results.items[active] ? `pp-student-${results.items[active].id}` : undefined}
          aria-autocomplete="list"
          autoComplete="off"
          aria-label="Search students to link"
          placeholder="Start typing a student's name or mobile number..."
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={onKeyDown}
        />
      </div>
      {typed.length < MIN_QUERY ? null : waiting ? (
        <div className="pp-empty" role="status">Searching…</div>
      ) : results.error ? (
        <div className="pp-empty pp-empty-error" role="alert">{results.error}</div>
      ) : results.items.length === 0 ? (
        <div className="pp-empty" role="status">No active student matches “{results.term}”.</div>
      ) : (
        <ul className="pp-results" id="pp-student-results" role="listbox" aria-label="Matching students" ref={listRef}>
          {results.items.map((student, index) => {
            const already = linkedIds.has(student.id);
            return (
              <li
                key={student.id}
                id={`pp-student-${student.id}`}
                role="option"
                aria-selected={index === active}
                aria-disabled={already}
                className={index === active ? 'pp-active' : ''}
                onMouseEnter={() => setActive(index)}
                onClick={() => pick(student)}
              >
                <Avatar src={student.photo} name={student.name} className="pp-result-dp" />
                <div className="pp-result-text">
                  <div className="pp-result-name">{student.name}</div>
                  <div className="pp-sub">ID: {student.id}{student.registeredMobile ? ` · ${formatPhone(student, 'registeredMobile')}` : ''}{student.email ? ` · ${student.email}` : ''}</div>
                </div>
                {already ? (
                  <span className="pp-tag pp-tone-good"><Icon className="ti ti-check" /> Linked</span>
                ) : (
                  <button type="button" className="legacy-btn legacy-btn-primary legacy-btn-small" tabIndex={-1} disabled={busy}>Link</button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {showResults && <div className="pp-sub pp-keys"><kbd>↑</kbd> <kbd>↓</kbd> to move, <kbd>Enter</kbd> to link to {parentName}</div>}
    </div>
  );
}
