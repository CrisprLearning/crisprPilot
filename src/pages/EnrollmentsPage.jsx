import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiError } from '../lib/api';
import {
  exportEnrollments,
  listEnrollmentCourses,
  listEnrollments,
  restoreEnrollment,
  suspendEnrollment,
} from '../lib/enrollmentsApi';
import { PERMS } from '../lib/permissions';
import { usePermission } from '../lib/userStore';
import useDebouncedValue from '../hooks/useDebouncedValue';
import { confirmDialog } from '../components/DialogHost';
import FilterDropdown from '../components/FilterDropdown';
import Icon from '../components/Icon';
import MultiSelectDropdown from '../components/MultiSelectDropdown';
import Select from '../components/Select';
import { formatPhone } from '../lib/phone';
import { instituteLocale } from '../lib/localisation';
import './EnrollmentsPage.css';
import { useToast } from '../lib/toast';

// Every enrollment across all courses: who has which course, at what access
// level and until when. Access can be suspended (and restored) per student
// and course, and the filtered list exported.

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const ACCESS_OPTIONS = [
  { value: '', label: 'All access' },
  { value: 'Free', label: 'Free' },
  { value: 'Premium', label: 'Premium' },
];
const STATE_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: 'active', label: 'Active' },
  { value: 'expired', label: 'Expired' },
  { value: 'suspended', label: 'Suspended' },
];
const STATE_LABEL = { active: 'Active', expired: 'Expired', suspended: 'Suspended' };
const COLUMNS = 8;

// 'YYYY-MM-DD' -> '5 Oct 2026'
function formatDate(iso) {
  const parts = String(iso || '').split('-');
  if (parts.length !== 3) return '—';
  return `${Number(parts[2])} ${MONTHS[Number(parts[1]) - 1]} ${parts[0]}`;
}

function plural(count, noun) {
  return `${count.toLocaleString(instituteLocale())} ${noun}${count === 1 ? '' : 's'}`;
}

// Standard 7-slot pagination window with '…' ellipsis, shared across pages.
function getPageNumbers(currentPage, totalPages) {
  const pages = [];
  if (totalPages <= 7) {
    for (let i = 1; i <= totalPages; i += 1) pages.push(i);
    return pages;
  }
  pages.push(1);
  if (currentPage > 4) pages.push('...');
  const start = Math.max(2, currentPage - 1);
  const end = Math.min(totalPages - 1, currentPage + 1);
  for (let i = start; i <= end; i += 1) pages.push(i);
  if (currentPage < totalPages - 3) pages.push('...');
  pages.push(totalPages);
  return pages;
}

function Pagination({ page, pageSize, total, totalPages, onPage, onPageSize }) {
  const start = (page - 1) * pageSize;
  return (
    <div className="pagination-container">
      <div className="pagination-info">
        <span>Showing {(start + 1).toLocaleString(instituteLocale())} to {Math.min(start + pageSize, total).toLocaleString(instituteLocale())} of {total.toLocaleString(instituteLocale())} entries</span>
        <Select className="page-size-select" value={pageSize} onChange={(e) => onPageSize(Number(e.target.value))}>
          {[10, 20, 50, 100].map((s) => <option key={s} value={s}>Show {s}</option>)}
        </Select>
      </div>
      <div className="pagination-controls">
        <button type="button" className="pagination-btn" disabled={page === 1} onClick={() => onPage(Math.max(1, page - 1))}>
          <Icon className="ti ti-angle-left" /> Previous
        </button>
        {getPageNumbers(page, totalPages).map((n, i) => (
          n === '...'
            ? <span key={`el-${i}`} className="pagination-ellipsis">…</span>
            : <button key={n} type="button" className={`pagination-btn ${page === n ? 'active' : ''}`} onClick={() => onPage(n)}>{n}</button>
        ))}
        <button type="button" className="pagination-btn" disabled={page >= totalPages} onClick={() => onPage(Math.min(totalPages, page + 1))}>
          Next <Icon className="ti ti-angle-right" />
        </button>
      </div>
    </div>
  );
}

export default function EnrollmentsPage() {
  const showToast = useToast();
  const { can } = usePermission();
  const canEdit = can(PERMS.ENROLLMENTS_EDIT);
  const canExport = can(PERMS.ENROLLMENTS_EXPORT);

  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [searchInput, setSearchInput] = useState('');
  const searchKey = useDebouncedValue(searchInput);
  const [courses, setCourses] = useState([]);
  const [catalogIds, setCatalogIds] = useState([]);
  const [accessLevel, setAccessLevel] = useState('');
  const [state, setState] = useState('');
  const [expiryFrom, setExpiryFrom] = useState('');
  const [expiryTo, setExpiryTo] = useState('');
  const [sort, setSort] = useState({ by: 'enrolledOn', order: 'DESC' });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  const [busyId, setBusyId] = useState(null);
  const [exporting, setExporting] = useState(false);
  const loadIdRef = useRef(0);

  // A range typed back to front cannot match anything; hold the request until it is fixed.
  const rangeError = expiryFrom && expiryTo && expiryFrom > expiryTo ? 'The "to" date is before the "from" date.' : '';

  const filters = useMemo(
    () => ({ searchKey, catalogIds, accessLevel, state, expiryFrom, expiryTo }),
    [searchKey, catalogIds, accessLevel, state, expiryFrom, expiryTo],
  );

  // Any change of filter goes back to the first page.
  useEffect(() => { setPage(1); }, [filters, pageSize, sort]);

  const load = useCallback(async () => {
    if (rangeError) return;
    loadIdRef.current += 1;
    const loadId = loadIdRef.current;
    setLoading(true);
    setLoadError('');
    try {
      const result = await listEnrollments(filters, { page, size: pageSize, sortBy: sort.by, sortOrder: sort.order });
      if (loadId !== loadIdRef.current) return;
      setRows(result.rows);
      setTotal(result.total);
      setTotalPages(Math.max(1, result.totalPages));
    } catch (error) {
      if (loadId !== loadIdRef.current) return;
      setRows([]);
      setTotal(0);
      setLoadError(apiError(error, 'Could not load enrollments.').message);
    } finally {
      if (loadId === loadIdRef.current) setLoading(false);
    }
  }, [filters, page, pageSize, sort, rangeError]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    let alive = true;
    listEnrollmentCourses()
      .then((list) => { if (alive) setCourses(list); })
      .catch(() => { /* the list still works without the course filter */ });
    return () => { alive = false; };
  }, []);

  const courseById = useMemo(() => new Map(courses.map((course) => [course.id, course])), [courses]);
  const courseIds = useMemo(() => courses.map((course) => course.id), [courses]);

  const filtered = !!searchInput.trim() || catalogIds.length > 0 || !!accessLevel || !!state || !!expiryFrom || !!expiryTo;

  const clearFilters = () => {
    setSearchInput('');
    setCatalogIds([]);
    setAccessLevel('');
    setState('');
    setExpiryFrom('');
    setExpiryTo('');
  };

  const changeSort = (by) => {
    setSort((current) => (current.by === by
      ? { by, order: current.order === 'ASC' ? 'DESC' : 'ASC' }
      : { by, order: by === 'student' || by === 'course' ? 'ASC' : 'DESC' }));
  };

  const sortHeader = (by, label) => (
    <th
      className={`sortable ${sort.by === by ? 'active' : ''}`}
      onClick={() => changeSort(by)}
      aria-sort={sort.by === by ? (sort.order === 'ASC' ? 'ascending' : 'descending') : 'none'}
    >
      {label}
      <Icon className={`ti sort-icon ${sort.by !== by ? 'ti-exchange-vertical' : sort.order === 'ASC' ? 'ti-arrow-up' : 'ti-arrow-down'}`} />
    </th>
  );

  async function changeAccess(row, suspend) {
    const confirmed = await confirmDialog(suspend ? {
      title: 'Suspend access',
      message: `${row.student.name} will lose “${row.course.title}” straight away. Their progress is kept, and access can be restored from this page.`,
      confirmLabel: 'Suspend Access',
      danger: true,
    } : {
      title: 'Restore access',
      message: row.expiresOn
        ? `${row.student.name} will get “${row.course.title}” back, with the same expiry (${formatDate(row.expiresOn)}).`
        : `${row.student.name} will get “${row.course.title}” back.`,
      confirmLabel: 'Restore Access',
    });
    if (!confirmed) return;

    setBusyId(row.id);
    try {
      const updated = await (suspend ? suspendEnrollment(row.id) : restoreEnrollment(row.id));
      setRows((current) => current.map((item) => (item.id === updated.id ? updated : item)));
      showToast('success', suspend ? 'Access suspended' : 'Access restored', `${row.student.name} · ${row.course.title}`);
    } catch (error) {
      showToast('error', suspend ? 'Could not suspend access' : 'Could not restore access', apiError(error, 'Please try again.').message);
      // Someone else may have changed it; show what is true now.
      if (apiError(error).status === 409) load();
    } finally {
      setBusyId(null);
    }
  }

  async function runExport() {
    if (rangeError) return;
    setExporting(true);
    try {
      await exportEnrollments(filters);
      showToast('success', 'Export ready', `${plural(total, 'enrollment')}${filtered ? ' matching the filters' : ''}.`);
    } catch (error) {
      showToast('error', 'Could not export', apiError(error, 'Please try again.').message);
    } finally {
      setExporting(false);
    }
  }

  return (
    <section className="enrollments-page data-table-page">

      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="ti ti-id-badge" /></span>
          <div>
            <h2>Enrollments</h2>
            <p>Every student&apos;s access to every course: the access level, when it expires, and whether it is active.</p>
          </div>
        </div>
        {canExport && (
          <button type="button" className="page-action-button" onClick={runExport} disabled={exporting || loading || total === 0 || !!rangeError}>
            <Icon className="ti ti-download" /> {exporting ? 'Exporting…' : filtered ? 'Export Filtered' : 'Export'}
          </button>
        )}
      </div>

      <div className="filter-bar">
        <div className="search-wrapper">
          <Icon className={`ti ${searchInput ? 'ti-close' : 'ti-search'}`} onClick={() => setSearchInput('')} aria-hidden="true" />
          <input aria-label="Search student name, mobile, email or ID"
            type="text"
            className="search-input"
            placeholder="Search student name, mobile, email or ID"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
          />
        </div>
        <MultiSelectDropdown
          buttonClassName="filter-dropdown-btn"
          value={catalogIds}
          onChange={setCatalogIds}
          options={courseIds}
          getLabel={(id) => { const course = courseById.get(id); return course ? `${course.title} · ${course.code}` : `Course ${id}`; }}
          allLabel="All courses"
          plural="courses"
          searchPlaceholder="Search courses…"
          panelMinWidth={340}
        />
        <FilterDropdown label="All access" ariaLabel="Filter by type of access" value={accessLevel} options={ACCESS_OPTIONS} onChange={setAccessLevel} />
        <FilterDropdown label="All statuses" ariaLabel="Filter by status" value={state} options={STATE_OPTIONS} onChange={setState} />
        <div className={`en-date-range ${rangeError ? 'has-error' : ''}`}>
          <span className="en-date-label">Expires</span>
          <input type="date" aria-label="Expiry from" value={expiryFrom} max={expiryTo || undefined} onChange={(event) => setExpiryFrom(event.target.value)} />
          <span className="en-date-sep">to</span>
          <input type="date" aria-label="Expiry to" value={expiryTo} min={expiryFrom || undefined} onChange={(event) => setExpiryTo(event.target.value)} />
        </div>
        {filtered && (
          <button type="button" className="payments-clear-btn" onClick={clearFilters}><Icon className="ti ti-close" /> Clear</button>
        )}
      </div>
      {rangeError && <div className="en-range-error" role="alert">{rangeError}</div>}

      {loadError ? (
        <div className="empty-state" role="alert">
          <Icon className="ti ti-alert" />
          <h3>Could not load enrollments</h3>
          <p>{loadError}</p>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={load}><Icon className="ti ti-reload" /> Retry</button>
        </div>
      ) : !loading && rows.length === 0 ? (
        <div className="empty-state">
          <Icon className={`ti ${filtered ? 'ti-filter' : 'ti-id-badge'}`} />
          <h3>{filtered ? 'No enrollments match these filters' : 'No enrollments yet'}</h3>
          {filtered
            ? <button type="button" className="legacy-btn legacy-btn-default" onClick={clearFilters}>Clear filters</button>
            : <p>Students appear here once they are enrolled in a course.</p>}
        </div>
      ) : (
        <>
          <div className="students-table-container en-table-wrap">
            <table className={`students-table ${loading && rows.length === 0 ? 'thead-loading' : ''}`}>
              <thead>
                <tr>
                  {sortHeader('student', 'Student')}
                  {sortHeader('course', 'Course')}
                  <th>Access</th>
                  {sortHeader('enrolledOn', 'Enrolled')}
                  {sortHeader('expiry', 'Expires')}
                  <th>Status</th>
                  <th>Source</th>
                  <th className="en-action-column">Actions</th>
                </tr>
              </thead>
              <tbody className={loading ? 'en-loading' : ''}>
                {loading && rows.length === 0 && Array.from({ length: 8 }, (_, r) => (
                  <tr key={`skel-${r}`}>
                    {Array.from({ length: COLUMNS }, (__, c) => <td key={c}><div className={`table-skeleton ${c < 2 ? 'long' : 'short'}`} /></td>)}
                  </tr>
                ))}
                {rows.map((row) => (
                  <tr key={row.id} className={row.state === 'suspended' ? 'is-suspended' : ''}>
                    <td>
                      <a className="en-student-link" href={`/candidate-detail?id=${row.student.id}`} target="_blank" rel="noopener noreferrer" title="Open the student's profile">
                        {row.student.name}
                      </a>
                      <div className="en-sub">ID {row.student.id}{row.student.mobile ? ` · ${formatPhone(row.student)}` : ''}</div>
                    </td>
                    <td>
                      <div className="en-course">{row.course.title}</div>
                      <div className="en-sub">{row.course.code} · {row.course.type}</div>
                    </td>
                    <td><span className={`en-pill en-access-${row.accessLevel.toLowerCase()}`}>{row.accessLevel}</span></td>
                    <td className="en-nowrap">{formatDate(row.enrolledOn)}</td>
                    <td className="en-nowrap">{row.expiresOn ? formatDate(row.expiresOn) : <span className="en-sub">No expiry</span>}</td>
                    <td><span className={`en-pill en-state-${row.state}`}>{STATE_LABEL[row.state] || row.state}</span></td>
                    <td>
                      {/* Purchase / Batch with the order that paid for it, or Granted when nothing was paid. */}
                      {row.source}{row.source === 'Granted' && row.viaBatch ? ' through a batch' : ''}
                      {row.order ? (
                        <>
                          {' · '}
                          <a className="en-student-link" href={`/orders?order=${row.order.source}:${row.order.id}`} target="_blank" rel="noopener noreferrer" title="Open the order that paid for this access">
                            Order #{row.order.number}
                          </a>
                        </>
                      ) : null}
                    </td>
                    <td className="en-action-column">
                      {!canEdit ? <span className="en-sub">—</span> : row.state === 'suspended' ? (
                        <button type="button" className="legacy-btn legacy-btn-small legacy-btn-default" disabled={busyId === row.id} onClick={() => changeAccess(row, false)}>
                          <Icon className="ti ti-unlock" /> {busyId === row.id ? 'Restoring…' : 'Restore'}
                        </button>
                      ) : (
                        <button type="button" className="legacy-btn legacy-btn-small en-btn-suspend" disabled={busyId === row.id} onClick={() => changeAccess(row, true)}>
                          <Icon className="ti ti-na" /> {busyId === row.id ? 'Suspending…' : 'Suspend'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {total > 0 && (
            <Pagination page={page} pageSize={pageSize} total={total} totalPages={totalPages} onPage={setPage} onPageSize={setPageSize} />
          )}
        </>
      )}
    </section>
  );
}
