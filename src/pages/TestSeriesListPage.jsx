import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ToastRegion from '../components/ToastRegion';
import FilterDropdown from '../components/FilterDropdown';
import Select from '../components/Select';
import Icon from '../components/Icon';
import { confirmDialog } from '../components/DialogHost';
import { usePermission } from '../lib/userStore';
import { PERMS } from '../lib/permissions';
import {
  SERIES_ACCESS_COMPLIMENTARY,
  SERIES_ACCESS_FULL,
  createExamSeries,
  deleteExamSeries,
  examError,
  listAllExams,
  listExamSeries,
  updateExamSeries,
} from '../lib/examApi';

// Test series (GET /admin/exam/series): a list of exams, each with how it may
// be taken. A series has no name of its own — students see the title of the
// catalog product that sells it — so a series is shown by those products, or
// by its ID and display key while it is not in the catalog.

const SEARCH_DEBOUNCE_MS = 300;
const EXAMS_PER_PAGE = 6;

function getPageNumbers(currentPage, totalPages) {
  const pages = [];
  if (totalPages <= 7) {
    for (let page = 1; page <= totalPages; page += 1) pages.push(page);
    return pages;
  }
  const from = Math.max(2, Math.min(currentPage - 1, totalPages - 4));
  const to = Math.min(totalPages - 1, Math.max(currentPage + 1, 5));
  pages.push(1);
  if (from > 2) pages.push('...');
  for (let page = from; page <= to; page += 1) pages.push(page);
  if (to < totalPages - 1) pages.push('...');
  pages.push(totalPages);
  return pages;
}

function seriesLabel(series) {
  return series.products.length > 0 ? series.products.map((product) => product.title).join(', ') : `Series #${series.id}`;
}

// The first exams of a series, to tell apart series that are not in the catalog.
function examTitles(series) {
  const titles = series.exams.map((entry) => entry.title || `Deleted exam #${entry.testId}`);
  const shown = titles.slice(0, 3).join(', ');
  return titles.length > 3 ? `${shown} +${titles.length - 3} more` : shown;
}

function isFree(entry) {
  return Number(entry.accessType) === SERIES_ACCESS_COMPLIMENTARY;
}

export default function TestSeriesListPage() {
  const { can } = usePermission();
  const canEdit = can(PERMS.EXAMS_EDIT);
  const canDelete = can(PERMS.EXAMS_DELETE);

  const [seriesList, setSeriesList] = useState([]);
  const [total, setTotal] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  const [searchInput, setSearchInput] = useState('');
  const [searchKey, setSearchKey] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [activeKebabId, setActiveKebabId] = useState(null);
  const [busyId, setBusyId] = useState(null);
  // null (closed), { series: null } (create) or { series } (edit).
  const [editor, setEditor] = useState(null);

  const [toasts, setToasts] = useState([]);
  const toastIdRef = useRef(0);
  const tableRef = useRef(null);

  const showToast = useCallback((type, title, message) => {
    const id = toastIdRef.current + 1;
    toastIdRef.current = id;
    setToasts((current) => [...current, { id, type, title, message }]);
    window.setTimeout(() => setToasts((current) => current.filter((toast) => toast.id !== id)), 5000);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearchKey(searchInput.trim());
      setCurrentPage(1);
    }, SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    const controller = new AbortController();
    setIsLoading(true);
    setLoadError('');
    listExamSeries({ page: currentPage, size: pageSize, searchKey, status: filterStatus }, { signal: controller.signal })
      .then((list) => {
        setSeriesList(list.rows);
        setTotal(list.total);
        setIsLoading(false);
        if (list.rows.length === 0 && list.total > 0 && currentPage > 1) {
          setCurrentPage(Math.max(1, list.totalPages));
        }
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setSeriesList([]);
        setTotal(0);
        setLoadError(examError(err).message);
        setIsLoading(false);
      });
    return () => controller.abort();
  }, [currentPage, pageSize, searchKey, filterStatus, reloadKey]);

  useEffect(() => {
    const closeMenus = (event) => {
      if (tableRef.current && !tableRef.current.contains(event.target)) setActiveKebabId(null);
    };
    document.addEventListener('click', closeMenus);
    return () => document.removeEventListener('click', closeMenus);
  }, []);

  const reload = () => setReloadKey((key) => key + 1);

  function clearFilters() {
    setSearchInput('');
    setSearchKey('');
    setFilterStatus('');
    setCurrentPage(1);
  }

  function copyKey(series) {
    setActiveKebabId(null);
    if (!navigator.clipboard) {
      showToast('error', 'Copy failed', 'This browser does not allow copying to the clipboard.');
      return;
    }
    navigator.clipboard.writeText(series.displayKey)
      .then(() => showToast('success', 'Copied', 'Display key copied.'))
      .catch(() => showToast('error', 'Copy failed', 'Could not copy the display key.'));
  }

  async function handleToggleActive(series) {
    setActiveKebabId(null);
    if (busyId !== null) return;
    const activate = Number(series.active) !== 1;
    if (!activate) {
      const proceed = await confirmDialog({
        title: 'Deactivate Test Series',
        message: `Deactivate "${seriesLabel(series)}"? Students will stop seeing its progress until it is activated again.`,
        confirmLabel: 'Deactivate',
      });
      if (!proceed) return;
    }
    setBusyId(series.id);
    try {
      await updateExamSeries(series.id, { active: activate ? 1 : 0 });
      showToast('success', 'Success', `Test series ${activate ? 'activated' : 'deactivated'}.`);
      reload();
    } catch (err) {
      showToast('error', 'Could not change the status', examError(err).message);
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(series) {
    setActiveKebabId(null);
    if (busyId !== null) return;
    const proceed = await confirmDialog({
      title: 'Delete Test Series',
      message: `Delete "${seriesLabel(series)}" (${series.examCount} ${series.examCount === 1 ? 'exam' : 'exams'})? This cannot be undone.`,
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!proceed) return;
    setBusyId(series.id);
    try {
      await deleteExamSeries(series.id);
      showToast('success', 'Success', 'Test series deleted.');
      reload();
    } catch (err) {
      // 409: a catalog product still sells it.
      showToast('error', 'Could not delete the test series', examError(err).message);
    } finally {
      setBusyId(null);
    }
  }

  function handleSaved(displayKey) {
    const created = !editor?.series;
    setEditor(null);
    showToast('success', 'Success', created ? `Test series created. Display key: ${displayKey}` : 'Test series updated.');
    if (created) setCurrentPage(1);
    reload();
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const showingStart = total === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const showingEnd = Math.min((currentPage - 1) * pageSize + seriesList.length, total);
  const hasFilters = Boolean(searchKey || filterStatus);
  const showActions = canEdit || canDelete;

  return (
    <section className="test-series-list-page data-table-page">
      <ToastRegion toasts={toasts} onDismiss={(id) => setToasts((current) => current.filter((toast) => toast.id !== id))} />

      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="fa fa-tasks" /></span>
          <div>
            <h2>Test Series Management</h2>
            <p>Group exams into a test series and assign free or premium access per exam.</p>
          </div>
        </div>
        {canEdit ? (
          <button type="button" className="create-test-series-btn" onClick={() => setEditor({ series: null })}>
            <Icon className="ti ti-plus" /> Create Test Series
          </button>
        ) : null}
      </div>

      <div className="filter-bar">
        <div className="search-wrapper">
          <Icon className={`ti ${searchInput ? 'ti-close' : 'ti-search'}`} onClick={() => setSearchInput('')} />
          <input
            type="text"
            className="search-input"
            placeholder="Search by product, exam, series ID or display key..."
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
          />
        </div>
        <FilterDropdown
          label="All Status"
          value={filterStatus}
          options={[
            { value: '', label: 'All Status' },
            { value: 'active', label: 'Active' },
            { value: 'inactive', label: 'Inactive' },
          ]}
          onChange={(value) => { setFilterStatus(value); setCurrentPage(1); }}
        />
      </div>

      {loadError ? (
        <div className="empty-state">
          <Icon className="ti ti-alert" />
          <h3>Could not load the test series</h3>
          <p>{loadError}</p>
          <button type="button" className="btn btn-success" onClick={reload}>
            <Icon className="ti ti-reload" /> Retry
          </button>
        </div>
      ) : isLoading || seriesList.length > 0 ? (
        <div className="students-table-container" ref={tableRef}>
          <table className={`students-table ${isLoading ? 'thead-loading' : ''}`}>
            <thead>
              <tr>
                <th>Test Series</th>
                <th className="center-align">Total Exams</th>
                <th className="center-align">Access Type</th>
                <th className="center-align">Attempts</th>
                <th className="center-align">Status</th>
                {showActions ? <th className="center-align actions-column">Actions</th> : null}
              </tr>
            </thead>
            {isLoading ? (
              <tbody>
                {Array.from({ length: 8 }, (_, i) => (
                  <tr key={`sk-${i}`}>
                    {Array.from({ length: showActions ? 6 : 5 }, (_, j) => (
                      <td key={j}><div className="table-skeleton medium" /></td>
                    ))}
                  </tr>
                ))}
              </tbody>
            ) : (
              <tbody>
                {seriesList.map((series) => {
                  const freeCount = series.complimentaryCount;
                  const premiumCount = series.examCount - freeCount;
                  return (
                    <tr key={series.id} className={activeKebabId === series.id ? 'row-active-menu' : ''}>
                      <td>
                        <div className="series-name">
                          {series.products.length > 0 ? seriesLabel(series) : 'Not in the catalog'}
                        </div>
                        <div className="series-description">
                          Series #{series.id} · {series.displayKey}
                        </div>
                        <div className="series-description">{examTitles(series)}</div>
                      </td>
                      <td className="center-align">
                        <span className="exam-count-badge">{series.examCount} {series.examCount === 1 ? 'Exam' : 'Exams'}</span>
                      </td>
                      <td className="center-align">
                        <div className="access-badges">
                          {freeCount > 0 ? <span className="access-badge free">{freeCount} Free</span> : null}
                          {premiumCount > 0 ? <span className="access-badge premium">{premiumCount} Premium</span> : null}
                        </div>
                      </td>
                      <td className="center-align">{series.attempts}</td>
                      <td className="center-align">
                        <span className={`status-badge ${Number(series.active) === 1 ? 'active' : 'draft'}`}>
                          {Number(series.active) === 1 ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      {showActions ? (
                        <td className={`center-align actions-column ${activeKebabId === series.id ? 'cell-active-menu' : ''}`}>
                          <div className="kebab-menu-container">
                            <button
                              type="button"
                              className="kebab-button"
                              disabled={busyId === series.id}
                              onClick={(event) => {
                                event.stopPropagation();
                                setActiveKebabId((current) => (current === series.id ? null : series.id));
                              }}
                            >
                              <Icon className="ti ti-more-alt" />
                            </button>
                            <div className={`kebab-dropdown ${activeKebabId === series.id ? 'active' : ''}`}>
                              {canEdit ? (
                                <>
                                  <button type="button" className="kebab-dropdown-item edit-action" onClick={() => { setActiveKebabId(null); setEditor({ series }); }}>
                                    <Icon className="ti ti-pencil" />
                                    <span>Edit Series</span>
                                  </button>
                                  <button type="button" className="kebab-dropdown-item" onClick={() => handleToggleActive(series)}>
                                    <Icon className={`ti ${Number(series.active) === 1 ? 'ti-na' : 'ti-check'}`} />
                                    <span>{Number(series.active) === 1 ? 'Deactivate' : 'Activate'}</span>
                                  </button>
                                </>
                              ) : null}
                              <button type="button" className="kebab-dropdown-item" onClick={() => copyKey(series)}>
                                <Icon className="ti ti-files" />
                                <span>Copy Display Key</span>
                              </button>
                              {canDelete ? (
                                <button type="button" className="kebab-dropdown-item delete-action" onClick={() => handleDelete(series)}>
                                  <Icon className="ti ti-trash" />
                                  <span>Delete Series</span>
                                </button>
                              ) : null}
                            </div>
                          </div>
                        </td>
                      ) : null}
                    </tr>
                  );
                })}
              </tbody>
            )}
          </table>

          <div className="pagination-container">
            <div className="pagination-info">
              <span>Showing {showingStart} to {showingEnd} of {total} test series</span>
              <Select
                className="page-size-select"
                value={pageSize}
                onChange={(event) => { setPageSize(Number(event.target.value)); setCurrentPage(1); }}
              >
                {[10, 20, 50, 100].map((size) => <option key={size} value={size}>Show {size}</option>)}
              </Select>
            </div>
            <div className="pagination-controls">
              <button type="button" className="pagination-btn" disabled={currentPage === 1 || isLoading} onClick={() => setCurrentPage((current) => Math.max(1, current - 1))}>
                <Icon className="ti ti-angle-left" /> Previous
              </button>
              {getPageNumbers(currentPage, totalPages).map((pageNumber, index) => (
                pageNumber === '...'
                  ? <span key={`ellipsis-${index}`} className="pagination-ellipsis">...</span>
                  : (
                    <button key={pageNumber} type="button" className={`pagination-btn ${pageNumber === currentPage ? 'active' : ''}`} onClick={() => setCurrentPage(pageNumber)}>
                      {pageNumber}
                    </button>
                  )
              ))}
              <button type="button" className="pagination-btn" disabled={currentPage >= totalPages || isLoading} onClick={() => setCurrentPage((current) => Math.min(totalPages, current + 1))}>
                Next <Icon className="ti ti-angle-right" />
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="empty-state">
          <Icon className="ti ti-clipboard" />
          <h3>No Test Series Found</h3>
          {hasFilters ? (
            <>
              <p>No test series match your search or filter.</p>
              <button type="button" className="btn btn-default" onClick={clearFilters}>
                <Icon className="ti ti-reload" /> Clear Filters
              </button>
            </>
          ) : canEdit ? (
            <>
              <p>Create your first test series to get started</p>
              <button type="button" className="btn btn-success" onClick={() => setEditor({ series: null })}>
                <Icon className="ti ti-plus" /> Create Test Series
              </button>
            </>
          ) : (
            <p>No test series have been created yet.</p>
          )}
        </div>
      )}

      {editor ? (
        <SeriesEditor
          series={editor.series}
          onClose={() => setEditor(null)}
          onSaved={handleSaved}
          onError={(title, message) => showToast('error', title, message)}
        />
      ) : null}
    </section>
  );
}

// Create a series, or edit one: pick its exams from the exam list and set,
// per exam, free or premium access and whether it can be retaken.
function SeriesEditor({ series, onClose, onSaved, onError }) {
  const editMode = Boolean(series);

  const [exams, setExams] = useState(null);
  const [examsError, setExamsError] = useState('');
  const [examsReloadKey, setExamsReloadKey] = useState(0);

  // Entries whose exam still exists, in the series' order. An entry keeps
  // every field the API stored (re-attempt period, solution access, schedule).
  const [entries, setEntries] = useState(() => (series ? series.exams.filter((entry) => entry.title !== null) : []));
  const deletedCount = series ? series.exams.length - series.exams.filter((entry) => entry.title !== null).length : 0;
  const [active, setActive] = useState(series ? Number(series.active) === 1 : true);
  const [examSearch, setExamSearch] = useState('');
  const [examPage, setExamPage] = useState(1);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setExams(null);
    setExamsError('');
    listAllExams()
      .then((rows) => { if (!cancelled) setExams(rows); })
      .catch((err) => { if (!cancelled) setExamsError(examError(err).message); });
    return () => { cancelled = true; };
  }, [examsReloadKey]);

  useEffect(() => {
    const onKeyDown = (event) => { if (event.key === 'Escape' && !saving) onClose(); };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose, saving]);

  const entryByExam = useMemo(() => new Map(entries.map((entry) => [Number(entry.testId), entry])), [entries]);
  const originalIds = useMemo(() => new Set((series?.exams || []).map((entry) => Number(entry.testId))), [series]);

  // An inactive exam cannot be added; one the series already holds may stay.
  // The series' own exams come first, in its order.
  const selectable = useMemo(() => {
    const position = new Map((series?.exams || []).map((entry, index) => [Number(entry.testId), index]));
    return (exams || [])
      .filter((exam) => Number(exam.status) === 1 || originalIds.has(exam.id))
      .map((exam, index) => ({ exam, rank: position.has(exam.id) ? position.get(exam.id) : position.size + index }))
      .sort((a, b) => a.rank - b.rank)
      .map(({ exam }) => exam);
  }, [exams, originalIds, series]);
  const filteredExams = useMemo(() => {
    const query = examSearch.trim().toLowerCase();
    if (!query) return selectable;
    return selectable.filter((exam) => [exam.title, exam.brief, String(exam.id)].some((value) => String(value || '').toLowerCase().includes(query)));
  }, [selectable, examSearch]);

  const examTotalPages = Math.max(1, Math.ceil(filteredExams.length / EXAMS_PER_PAGE));
  const visiblePage = Math.min(examPage, examTotalPages);
  const examStart = (visiblePage - 1) * EXAMS_PER_PAGE;
  const pageExams = filteredExams.slice(examStart, examStart + EXAMS_PER_PAGE);

  function toggleExam(exam) {
    setEntries((current) => (
      current.some((entry) => Number(entry.testId) === exam.id)
        ? current.filter((entry) => Number(entry.testId) !== exam.id)
        : [...current, {
          testId: exam.id,
          accessType: SERIES_ACCESS_FULL,
          multipleAttemptsAllowed: 0,
          reAttemptPeriod: 0,
          solutionAccessType: 0,
        }]
    ));
  }

  function patchEntry(examId, patch) {
    setEntries((current) => current.map((entry) => (Number(entry.testId) === examId ? { ...entry, ...patch } : entry)));
  }

  const freeCount = entries.filter(isFree).length;
  const canSave = entries.length > 0 && !saving;

  async function save() {
    if (!canSave) return;
    // Only what the API stores: the fields it adds for display are dropped.
    const examsIncluded = entries.map(({ title, duration, totalQuestions, numberOfSections, examStatus, ...stored }) => ({
      ...stored,
      testId: Number(stored.testId),
      accessType: Number(stored.accessType),
      multipleAttemptsAllowed: Number(stored.multipleAttemptsAllowed) === 1 ? 1 : 0,
    }));
    setSaving(true);
    try {
      if (editMode) {
        await updateExamSeries(series.id, { examsIncluded, active: active ? 1 : 0 });
        onSaved(series.displayKey);
      } else {
        onSaved(await createExamSeries(examsIncluded));
      }
    } catch (err) {
      onError(editMode ? 'Could not update the test series' : 'Could not create the test series', examError(err).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="crispr-modal-backdrop active is-drawer drawer-wide"
      role="presentation"
      onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) onClose(); }}
    >
      <div className="crispr-modal-dialog test-series-create-dialog form-modal" role="dialog" aria-modal="true">
        <div className="crispr-modal-header">
          <h3>{editMode ? `Edit Test Series #${series.id}` : 'Create Test Series'}</h3>
          <button type="button" className="crispr-modal-close" onClick={onClose} disabled={saving}><Icon className="ti ti-close" /></button>
        </div>
        <div className="crispr-modal-body">
          {editMode ? (
            <div className="asset-form-section">
              <div className="asset-form-section-title"><Icon className="ti ti-info-circle" /> Series</div>
              <div className="asset-form-grid basic-grid">
                <div className="field-cell">
                  <div className="series-name">{series.products.length > 0 ? seriesLabel(series) : 'Not in the catalog'}</div>
                  <div className="series-description">{series.displayKey}</div>
                </div>
                <label className="field-cell">
                  <div className="float-field float-always">
                    <Select className="float-control" value={active ? '1' : '0'} onChange={(event) => setActive(event.target.value === '1')}>
                      <option value="1">Active</option>
                      <option value="0">Inactive</option>
                    </Select>
                    <span className="float-label">Status</span>
                  </div>
                </label>
              </div>
            </div>
          ) : null}

          <div className="asset-form-section">
            <div className="form-section-header">
              <div className="asset-form-section-title"><Icon className="ti ti-list-check" /> Select Exams <span className="req">*</span></div>
              <div className="selected-exams-summary">
                <SummaryItem label="Selected:" value={entries.length} tone="total" />
                <div className="summary-divider" />
                <SummaryItem label="Free:" value={freeCount} tone="free" />
                <div className="summary-divider" />
                <SummaryItem label="Premium:" value={entries.length - freeCount} tone="premium" />
              </div>
            </div>

            {deletedCount > 0 ? (
              <p className="confirm-message" style={{ color: '#b42318' }}>
                {deletedCount} exam{deletedCount === 1 ? '' : 's'} of this series {deletedCount === 1 ? 'was' : 'were'} deleted and will be dropped from it when you save.
              </p>
            ) : null}

            <div className="search-box">
              <div className="input-group">
                <span className="input-group-addon"><Icon className="ti ti-search" /></span>
                <input
                  type="text"
                  className="form-control"
                  placeholder="Search exams by name or ID..."
                  value={examSearch}
                  onChange={(event) => { setExamSearch(event.target.value); setExamPage(1); }}
                />
                {examSearch ? (
                  <button type="button" className="input-group-clear" onClick={() => { setExamSearch(''); setExamPage(1); }}>
                    <Icon className="ti ti-close" />
                  </button>
                ) : null}
              </div>
            </div>

            {examsError ? (
              <div className="modal-empty-state">
                <Icon className="ti ti-alert" />
                <p>Could not load the exams: {examsError}</p>
                <button type="button" className="btn btn-default" onClick={() => setExamsReloadKey((key) => key + 1)}>
                  <Icon className="ti ti-reload" /> Retry
                </button>
              </div>
            ) : exams === null ? (
              <div className="modal-empty-state">
                <Icon className="ti ti-reload" />
                <p>Loading exams…</p>
              </div>
            ) : pageExams.length > 0 ? (
              <div className="exam-grid">
                {pageExams.map((exam) => {
                  const entry = entryByExam.get(exam.id);
                  return (
                    <div key={exam.id} className={`exam-card ${entry ? 'selected' : ''}`} onClick={() => toggleExam(exam)}>
                      <div className="exam-card-header">
                        <input
                          type="checkbox"
                          className="exam-checkbox"
                          checked={Boolean(entry)}
                          onChange={() => toggleExam(exam)}
                          onClick={(event) => event.stopPropagation()}
                        />
                        <div className="exam-info">
                          <div className="exam-title">{exam.title}{Number(exam.status) !== 1 ? ' (inactive)' : ''}</div>
                          <div className="exam-meta">
                            <span>#{exam.id}</span>
                            <span><Icon className="ti ti-time" /> {exam.duration} min</span>
                            <span><Icon className="ti ti-help" /> {exam.totalQuestions} questions</span>
                            <span><Icon className="ti ti-layout-grid2" /> {exam.numberOfSections} sections</span>
                          </div>
                        </div>
                      </div>

                      {entry ? (
                        <div className="access-type-selector" onClick={(event) => event.stopPropagation()}>
                          <div className="radio-group">
                            {[SERIES_ACCESS_COMPLIMENTARY, SERIES_ACCESS_FULL].map((accessType) => (
                              <label key={accessType} className="radio-option">
                                <input
                                  type="radio"
                                  name={`access_${exam.id}`}
                                  checked={Number(entry.accessType) === accessType}
                                  onChange={() => patchEntry(exam.id, { accessType })}
                                />
                                {accessType === SERIES_ACCESS_COMPLIMENTARY ? 'Free Access' : 'Premium Access'}
                              </label>
                            ))}
                            <label className="radio-option">
                              <input
                                type="checkbox"
                                checked={Number(entry.multipleAttemptsAllowed) === 1}
                                onChange={(event) => patchEntry(exam.id, { multipleAttemptsAllowed: event.target.checked ? 1 : 0 })}
                              />
                              Allow multiple attempts
                            </label>
                          </div>
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="modal-empty-state">
                <Icon className="ti ti-info-alt" />
                <p>{examSearch ? `No exams found matching "${examSearch}"` : 'There are no active exams to add. Create an exam first.'}</p>
              </div>
            )}

            {exams !== null && examTotalPages > 1 ? (
              <div className="exam-pagination">
                <button type="button" className="exam-pagination-btn" disabled={visiblePage === 1} onClick={() => setExamPage(visiblePage - 1)}>
                  <Icon className="ti ti-angle-left" />
                </button>
                {getPageNumbers(visiblePage, examTotalPages).map((page, index) => (
                  page === '...'
                    ? <span key={`ellipsis-${index}`} className="exam-pagination-info">…</span>
                    : (
                      <button key={page} type="button" className={`exam-pagination-btn ${visiblePage === page ? 'active' : ''}`} onClick={() => setExamPage(page)}>
                        {page}
                      </button>
                    )
                ))}
                <button type="button" className="exam-pagination-btn" disabled={visiblePage === examTotalPages} onClick={() => setExamPage(visiblePage + 1)}>
                  <Icon className="ti ti-angle-right" />
                </button>
                <span className="exam-pagination-info">
                  Showing {examStart + 1}-{Math.min(examStart + EXAMS_PER_PAGE, filteredExams.length)} of {filteredExams.length} exams
                </span>
              </div>
            ) : null}
          </div>
        </div>
        <div className="legacy-modal-footer">
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="button" className="legacy-btn legacy-btn-success" disabled={!canSave} onClick={save}>
            {saving ? 'Saving…' : `${editMode ? 'Update' : 'Create'} Test Series`}
          </button>
        </div>
      </div>
    </div>
  );
}

function SummaryItem({ label, value, tone }) {
  return (
    <div className="summary-item">
      <span className="summary-label">{label}</span>
      <span className={`summary-badge ${tone}`}>{value}</span>
    </div>
  );
}
