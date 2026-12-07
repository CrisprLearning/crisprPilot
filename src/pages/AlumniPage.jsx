import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, apiError, apiErrorMessage } from '../lib/api';
import useDebouncedValue from '../hooks/useDebouncedValue';
import { usePermission } from '../lib/userStore';
import { PERMS } from '../lib/permissions';
import Avatar from '../components/Avatar';
import { confirmDialog } from '../components/DialogHost';
import FilterDropdown from '../components/FilterDropdown';
import Icon from '../components/Icon';
import ToastRegion from '../components/ToastRegion';
import './AlumniPage.css';
import Select from '../components/Select';
import { formatPhone } from '../lib/phone';
import { formatInstitute } from '../lib/instituteTime';

const BASE = '/admin/people/candidate/alumni';
const COLUMN_COUNT = 6;
const MAX_PAGE_BUTTONS = 5;
const MAX_RANK = 9999999;
const RESULT_YEARS_SHOWN = 15;
const ANY_RESULT = 'any';

const EXAMS = [
  { value: '1', label: 'IAT' },
  { value: '2', label: 'NEST' },
];

const EMPTY_RESULT_FORM = { id: null, code: '', year: '', rank: '' };

function resultLabel(result) {
  return `${result.prepJourneyType} ${result.prepJourneyYear}`;
}

function formatDate(seconds) {
  if (!seconds) return 'Unknown';
  return formatInstitute(seconds, { year: 'numeric', month: 'short', day: 'numeric' }) || '—';
}

function pageNumbers(current, total) {
  const end = Math.min(total, Math.max(1, current - Math.floor(MAX_PAGE_BUTTONS / 2)) + MAX_PAGE_BUTTONS - 1);
  const start = Math.max(1, end - MAX_PAGE_BUTTONS + 1);
  return Array.from({ length: end - start + 1 }, (_, index) => start + index);
}

function SortableHeader({ column, label, sort, onSort }) {
  const active = sort.column === column;
  const arrow = sort.order === 'DESC' ? 'ti-arrow-down' : 'ti-arrow-up';
  return (
    <th
      className={`sortable ${active ? 'active' : ''}`}
      aria-sort={active ? (sort.order === 'DESC' ? 'descending' : 'ascending') : 'none'}
      onClick={() => onSort(column)}
    >
      {label}
      <Icon className={`sort-icon ti ${active ? arrow : 'ti-arrows-vertical'}`} />
    </th>
  );
}

function ResultsModal({ student, onClose, onChanged, showToast }) {
  const [results, setResults] = useState(student.results || []);
  const [form, setForm] = useState(EMPTY_RESULT_FORM);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  // Two clicks in the same tick both read `saving` as false; a ref stops the second.
  const savingRef = useRef(false);
  const editing = form.id !== null;

  const thisYear = new Date().getFullYear();
  const yearOptions = Array.from({ length: RESULT_YEARS_SHOWN }, (_, index) => {
    const year = String(thisYear - index);
    return { value: year, label: year };
  });

  const setField = (key, value) => {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };

  const validate = () => {
    const found = {};
    if (!form.code) found.code = 'Choose an exam.';
    if (!form.year) found.year = 'Choose a year.';
    const rank = Number(form.rank);
    if (!Number.isInteger(rank) || rank < 1 || rank > MAX_RANK) found.rank = 'Enter a rank as a whole number, like 393.';
    return found;
  };

  const submit = async (event) => {
    event.preventDefault();
    const found = validate();
    setErrors(found);
    if (Object.keys(found).length > 0 || savingRef.current) return;

    savingRef.current = true;
    setSaving(true);
    try {
      const rank = Number(form.rank);
      if (editing) {
        const { data } = await api.put(`${BASE}/results/${form.id}`, { rank });
        setResults((current) => current.map((result) => (result.id === form.id ? data.data : result)));
      } else {
        const { data } = await api.post(`${BASE}/${student.id}/results`, {
          prepJourneyCode: Number(form.code), prepJourneyYear: Number(form.year), rank,
        });
        setResults((current) => [...current, data.data].sort((a, b) => b.prepJourneyYear - a.prepJourneyYear || a.prepJourneyCode - b.prepJourneyCode));
      }
      setForm(EMPTY_RESULT_FORM);
      onChanged();
    } catch (error) {
      showToast('error', 'Not saved', apiError(error, 'The result could not be saved.').message);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const remove = async (result) => {
    const confirmed = await confirmDialog({
      title: 'Remove result',
      message: `Remove ${resultLabel(result)} (Rank #${result.rank}) from ${student.name}?`,
      confirmLabel: 'Remove',
      danger: true,
    });
    if (!confirmed) return;
    try {
      await api.delete(`${BASE}/results/${result.id}`);
      setResults((current) => current.filter((item) => item.id !== result.id));
      if (form.id === result.id) setForm(EMPTY_RESULT_FORM);
      onChanged();
    } catch (error) {
      showToast('error', 'Not removed', apiError(error, 'The result could not be removed.').message);
    }
  };

  return (
    <div className="legacy-modal-backdrop active" onClick={() => !saving && onClose()}>
      <div className="legacy-modal-dialog" role="dialog" aria-modal="true" aria-labelledby="alumni-results-title" onClick={(event) => event.stopPropagation()}>
        <div className="legacy-modal-header">
          <h3 id="alumni-results-title"><Icon className="ti ti-medal" /> Results - {student.name}</h3>
          <button type="button" className="legacy-modal-close" aria-label="Close" onClick={onClose} disabled={saving}>
            <Icon className="ti ti-close" />
          </button>
        </div>
        <form className="form-modal alumni-modal-form" onSubmit={submit} noValidate>
          <div className="legacy-modal-body alumni-results-body">
            {results.length > 0 ? (
              <ul className="alumni-result-list">
                {results.map((result) => (
                  <li key={result.id} className={form.id === result.id ? 'editing' : ''}>
                    <span className="alumni-result-exam">{resultLabel(result)}</span>
                    <span className="alumni-result-rank">Rank #{result.rank}</span>
                    <button
                      type="button"
                      className="alumni-link-btn"
                      onClick={() => {
                        setForm({ id: result.id, code: String(result.prepJourneyCode), year: String(result.prepJourneyYear), rank: String(result.rank) });
                        setErrors({});
                      }}
                    >
                      Edit
                    </button>
                    <button type="button" className="alumni-link-btn danger" onClick={() => remove(result)}>Remove</button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="alumni-results-empty">No results recorded yet.</p>
            )}

            <h4 className="alumni-form-title">{editing ? `Change rank in ${EXAMS.find((e) => e.value === form.code)?.label} ${form.year}` : 'Add a result'}</h4>
            <div className="alumni-result-fields">
              {!editing && (
                <>
                  <div className="alumni-field">
                    <span className="alumni-field-label">Exam</span>
                    <FilterDropdown label="Select" value={form.code} options={EXAMS} ariaLabel="Exam" onChange={(value) => setField('code', value)} />
                    {errors.code && <span className="alumni-field-error">{errors.code}</span>}
                  </div>
                  <div className="alumni-field">
                    <span className="alumni-field-label">Year</span>
                    <FilterDropdown label="Select" value={form.year} options={yearOptions} maxHeight="170px" ariaLabel="Year" onChange={(value) => setField('year', value)} />
                    {errors.year && <span className="alumni-field-error">{errors.year}</span>}
                  </div>
                </>
              )}
              <div className="alumni-field">
                <label className="alumni-field-label" htmlFor="alumni-rank">Rank</label>
                <input
                  id="alumni-rank"
                  type="number"
                  min="1"
                  max={MAX_RANK}
                  step="1"
                  placeholder="393"
                  value={form.rank}
                  onChange={(event) => setField('rank', event.target.value)}
                />
                {errors.rank && <span className="alumni-field-error">{errors.rank}</span>}
              </div>
            </div>
            <p className="alumni-field-hint">
              {editing ? 'If the exam or year is wrong, remove this result and add it again.' : 'Results stay on the student even if they enroll again.'}
            </p>
          </div>
          <div className="legacy-modal-footer">
            {editing ? (
              <button type="button" className="legacy-btn legacy-btn-default" onClick={() => { setForm(EMPTY_RESULT_FORM); setErrors({}); }} disabled={saving}>
                Cancel Edit
              </button>
            ) : (
              <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={saving}>Close</button>
            )}
            <button type="submit" className="legacy-btn legacy-btn-success" disabled={saving}>
              <Icon className="ti ti-check" /> {saving ? 'Saving…' : (editing ? 'Save Rank' : 'Add Result')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function AlumniPage() {
  const { can } = usePermission();
  const canOpenStudent = can(PERMS.STUDENT_DETAIL_VIEW);
  const canEditResults = can(PERMS.ALUMNI_RESULTS_EDIT);

  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);

  const [search, setSearch] = useState('');
  const searchKey = useDebouncedValue(search).trim();
  const [sort, setSort] = useState({ column: 'lastEnrolled', order: 'DESC' });
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(10);
  // '' = all alumni, ANY_RESULT = every rank holder, 'code:year' = one exam.
  const [resultFilter, setResultFilter] = useState('');
  const [resultOptions, setResultOptions] = useState([]);
  const [resultsFor, setResultsFor] = useState(null);

  const [toasts, setToasts] = useState([]);
  const toastIdRef = useRef(0);

  const showToast = useCallback((type, title, message) => {
    const id = toastIdRef.current + 1;
    toastIdRef.current = id;
    setToasts((current) => [...current, { id, type, title, message }]);
    window.setTimeout(() => setToasts((current) => current.filter((toast) => toast.id !== id)), 4500);
  }, []);

  // Only the newest request may fill the table, so a slow response to an older
  // search can't overwrite the current one.
  const requestRef = useRef(0);

  const load = useCallback(async () => {
    const request = requestRef.current + 1;
    requestRef.current = request;
    setLoading(true);
    setLoadError(null);
    try {
      const [resultCode, resultYear] = resultFilter && resultFilter !== ANY_RESULT ? resultFilter.split(':') : [];
      const { data } = await api.get(BASE, {
        params: {
          page,
          size,
          sortBy: sort.column,
          order: sort.order,
          searchKey: searchKey || undefined,
          rankHolders: resultFilter === ANY_RESULT ? 1 : undefined,
          resultCode,
          resultYear,
        },
      });
      if (requestRef.current !== request) return;
      // Removing the last result on the last page of a filter empties that page.
      if ((data.data || []).length === 0 && page > 1) {
        setPage(page - 1);
        return;
      }
      setRows(data.data || []);
      setTotal(data.meta?.total || 0);
      setTotalPages(Math.max(1, data.meta?.totalPages || 1));
    } catch (error) {
      if (requestRef.current !== request) return;
      setLoadError(apiErrorMessage(error, 'The alumni could not be loaded.'));
    } finally {
      if (requestRef.current === request) setLoading(false);
    }
  }, [page, size, sort, searchKey, resultFilter]);

  useEffect(() => { load(); }, [load]);

  const loadResultOptions = useCallback(async () => {
    try {
      const { data } = await api.get(`${BASE}/result-filters`);
      const options = data.data || [];
      setResultOptions(options);
      // The last result of the exam being filtered on may have just gone.
      setResultFilter((current) => {
        if (!current || current === ANY_RESULT) return current;
        if (options.some((option) => `${option.prepJourneyCode}:${option.prepJourneyYear}` === current)) return current;
        setSort({ column: 'lastEnrolled', order: 'DESC' });
        setPage(1);
        return '';
      });
    } catch {
      // The filter keeps its options; the list reports its own errors.
    }
  }, []);

  useEffect(() => { loadResultOptions(); }, [loadResultOptions]);

  const handleResultsChanged = () => {
    load();
    loadResultOptions();
  };

  const handleResultFilter = (value) => {
    setResultFilter(value);
    setPage(1);
    // Rank holders read best first; the rank column has nothing to sort otherwise.
    setSort(value ? { column: 'rank', order: 'ASC' } : { column: 'lastEnrolled', order: 'DESC' });
  };

  const resultFilterOptions = [
    { value: '', label: 'All Alumni' },
    { value: ANY_RESULT, label: 'All Rank Holders' },
    ...resultOptions.map((option) => ({
      value: `${option.prepJourneyCode}:${option.prepJourneyYear}`,
      label: resultLabel(option),
    })),
  ];

  useEffect(() => { setPage(1); }, [searchKey]);

  const handleSort = (column) => {
    setSort((current) => (current.column === column
      ? { column, order: current.order === 'ASC' ? 'DESC' : 'ASC' }
      : { column, order: column === 'name' ? 'ASC' : 'DESC' }));
    setPage(1);
  };

  const showingStart = total === 0 ? 0 : (page - 1) * size + 1;
  const showingEnd = Math.min(page * size, total);

  return (
    <section className="candidate-profile-page data-table-page">
      <ToastRegion toasts={toasts} onDismiss={(id) => setToasts((current) => current.filter((toast) => toast.id !== id))} />

      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="ti ti-medal" /></span>
          <div>
            <h2>Alumni</h2>
            <p>Students who were enrolled in a paid course earlier and have no current paid course.</p>
          </div>
        </div>
      </div>

      <div className="filter-bar">
        <div className="search-wrapper">
          <Icon className={`ti ${search ? 'ti-close' : 'ti-search'}`} onClick={() => setSearch('')} />
          <input
            type="text"
            className="search-input"
            placeholder="Search by name, email or mobile number..."
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
        <FilterDropdown
          label="All Alumni"
          value={resultFilter}
          options={resultFilterOptions}
          maxHeight="280px"
          ariaLabel="Filter by result"
          onChange={handleResultFilter}
        />
      </div>

      <div className="students-table-container">
        <table className="students-table">
          <thead>
            <tr>
              <SortableHeader column="name" label="Student" sort={sort} onSort={handleSort} />
              <th>Contact</th>
              <SortableHeader column="lastEnrolled" label="Last Course" sort={sort} onSort={handleSort} />
              {resultFilter
                ? <SortableHeader column="rank" label="Results" sort={sort} onSort={handleSort} />
                : <th>Results</th>}
              <SortableHeader column="joined" label="Joined" sort={sort} onSort={handleSort} />
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              [...Array(size > 10 ? 10 : size)].map((_, index) => (
                <tr key={`loading-${index}`}>
                  <td>
                    <div className="student-name-cell">
                      <div className="student-avatar-placeholder skeleton-circle" />
                      <div>
                        <div className="skeleton-line skeleton-medium" />
                        <div className="skeleton-line skeleton-short" />
                      </div>
                    </div>
                  </td>
                  <td><div className="skeleton-line skeleton-medium" /></td>
                  <td><div className="skeleton-line skeleton-medium" /></td>
                  <td><div className="skeleton-line skeleton-medium" /></td>
                  <td><div className="skeleton-line skeleton-short" /></td>
                  <td><div className="skeleton-line skeleton-short" /></td>
                </tr>
              ))
            ) : loadError ? (
              <tr>
                <td colSpan={COLUMN_COUNT}>
                  <div className="empty-state" role="alert">
                    <Icon className="ti ti-alert" />
                    <h3>Alumni could not be loaded</h3>
                    <p>{loadError}</p>
                    <button type="button" className="legacy-btn legacy-btn-default" onClick={load}>Try Again</button>
                  </div>
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={COLUMN_COUNT}>
                  <div className="empty-state">
                    <Icon className="ti ti-medal" />
                    <h3>No Alumni Found</h3>
                    <p>
                      {searchKey || resultFilter
                        ? 'No alumni match your search or filter.'
                        : 'Students appear here once their last paid course has ended.'}
                    </p>
                  </div>
                </td>
              </tr>
            ) : rows.map((student) => {
              const key = student.candidateKey || student.id;
              const status = student.statusText || 'Inactive';
              return (
                <tr key={student.id}>
                  <td>
                    <div className="student-name-cell">
                      <Avatar
                        src={student.photo}
                        name={student.name}
                        className="student-avatar"
                        placeholderClassName="student-avatar-placeholder"
                      />
                      <div>
                        {canOpenStudent ? (
                          <Link className="student-name name-link" to={`/student-360?id=${encodeURIComponent(student.id ?? key)}`}>
                            {student.name || 'Unknown'}
                          </Link>
                        ) : (
                          <div className="student-name">{student.name || 'Unknown'}</div>
                        )}
                        <div className="student-id">ID: {key}</div>
                      </div>
                    </div>
                  </td>
                  <td>
                    {student.email && (
                      <div className="contact-info"><Icon className="ti ti-email" /> {student.email}</div>
                    )}
                    <div className="contact-info">
                      <Icon className="ti ti-mobile" /> {formatPhone(student, 'registeredMobile') || formatPhone(student, 'communicationMobile') || 'Unknown'}
                    </div>
                  </td>
                  <td>
                    <div>{student.lastCourse || 'Unknown'}</div>
                    <div className="enrollment-date">
                      Ended {formatDate(student.lastEnrolledAt)} · {student.pastCourses} course{Number(student.pastCourses) === 1 ? '' : 's'} in all
                    </div>
                  </td>
                  <td>
                    <div className="alumni-result-chips">
                      {(student.results || []).map((result) => (
                        <span key={result.id} className="alumni-result-chip">{resultLabel(result)} · Rank #{result.rank}</span>
                      ))}
                      {!canEditResults && !(student.results || []).length && <span className="enrollment-date">None</span>}
                      {canEditResults && (
                        <button type="button" className="alumni-link-btn" onClick={() => setResultsFor(student)}>
                          {(student.results || []).length ? 'Manage' : '+ Add result'}
                        </button>
                      )}
                    </div>
                  </td>
                  <td><div className="enrollment-date">{formatDate(student.createdAt)}</div></td>
                  <td>
                    <span className={`status-badge ${status === 'Active' ? 'active' : 'inactive'}`}>{status}</span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>

        {!loading && !loadError && rows.length > 0 ? (
          <div className="pagination-container">
            <div className="pagination-info">
              <span>Showing {showingStart} to {showingEnd} of {total} alumni</span>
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

      {resultsFor && (
        <ResultsModal
          key={resultsFor.id}
          student={resultsFor}
          onClose={() => setResultsFor(null)}
          onChanged={handleResultsChanged}
          showToast={showToast}
        />
      )}
    </section>
  );
}
