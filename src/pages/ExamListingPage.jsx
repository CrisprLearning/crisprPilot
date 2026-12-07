import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import ToastRegion from '../components/ToastRegion';
import FilterDropdown from '../components/FilterDropdown';
import Select from '../components/Select';
import Icon from '../components/Icon';
import { alertDialog, confirmDialog } from '../components/DialogHost';
import { usePermission } from '../lib/userStore';
import { PERMS } from '../lib/permissions';
import {
  EXAM_STATUS_ACTIVE,
  EXAM_STATUS_DRAFT,
  EXAM_STATUS_INACTIVE,
  deleteExam,
  duplicateExam,
  examError,
  examMarking,
  getExam,
  listExams,
  markingLabel,
  setExamStatus,
} from '../lib/examApi';
import { formatInstitute } from '../lib/instituteTime';

// The exams that exist (GET /admin/exam/exams), paged, searched, filtered and
// sorted by the API. An exam is active (students see it in the test series
// that list it), inactive, or a draft (being prepared: students do not see it
// and cannot start it). A draft is published from its row; a published exam
// goes back to draft only while no student has started it.

const SEARCH_DEBOUNCE_MS = 300;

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

// Epoch seconds → "17 Jun 2026, 3:45 pm".
function formatDate(seconds) {
  if (!seconds) return '—';
  return formatInstitute(seconds, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) || '—';
}

function isActive(exam) {
  return Number(exam.status) === EXAM_STATUS_ACTIVE;
}

function isDraft(exam) {
  return Number(exam.status) === EXAM_STATUS_DRAFT;
}

function StatusBadge({ exam, larger }) {
  const [className, label] = isDraft(exam) ? ['status-draft', 'Draft'] : isActive(exam) ? ['status-active', 'Active'] : ['status-inactive', 'Inactive'];
  return (
    <span className={`status-badge ${className}${larger ? ' larger' : ''}`}>{label}</span>
  );
}

// Said when a started exam cannot go back to draft (the API says the same).
function startedSentence(exam) {
  return `Students have already started "${exam.title}", so it cannot go back to draft. Make it inactive instead to hide it from students.`;
}

export default function ExamListingPage() {
  const navigate = useNavigate();
  const { can } = usePermission();
  const canEdit = can(PERMS.EXAMS_EDIT);
  const canDelete = can(PERMS.EXAMS_DELETE);

  const [exams, setExams] = useState([]);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  const [searchInput, setSearchInput] = useState('');
  const [searchKey, setSearchKey] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [sortColumn, setSortColumn] = useState('id');
  const [sortOrder, setSortOrder] = useState('desc');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [activeKebabId, setActiveKebabId] = useState(null);
  const [busyId, setBusyId] = useState(null);
  // One write at a time. State alone lets two clicks in one tick through: the ref is the lock.
  const busyRef = useRef(false);
  // The exam open in the details drawer: { id, exam | null, error }.
  const [detail, setDetail] = useState(null);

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
    listExams(
      { page: currentPage, size: pageSize, searchKey, status: filterStatus, sortBy: sortColumn, sortOrder },
      { signal: controller.signal },
    )
      .then((list) => {
        setExams(list.rows);
        setTotal(list.total);
        setCounts(list.counts);
        setIsLoading(false);
        // The last page emptied (a delete, or a narrower filter): step back.
        if (list.rows.length === 0 && list.total > 0 && currentPage > 1) {
          setCurrentPage(Math.max(1, list.totalPages));
        }
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setExams([]);
        setTotal(0);
        setCounts(null);
        setLoadError(examError(err).message);
        setIsLoading(false);
      });
    return () => controller.abort();
  }, [currentPage, pageSize, searchKey, filterStatus, sortColumn, sortOrder, reloadKey]);

  useEffect(() => {
    const handleClick = (event) => {
      if (tableRef.current && !tableRef.current.contains(event.target)) setActiveKebabId(null);
    };
    document.addEventListener('click', handleClick);
    return () => document.removeEventListener('click', handleClick);
  }, []);

  // Details drawer: the exam in full (sections with their questions, terms).
  const detailId = detail?.id ?? null;
  const detailReload = detail?.reload ?? 0;
  useEffect(() => {
    if (detailId === null) return undefined;
    const controller = new AbortController();
    getExam(detailId, { signal: controller.signal })
      .then((exam) => setDetail((current) => (current && current.id === detailId ? { ...current, exam, error: '' } : current)))
      .catch((err) => {
        if (controller.signal.aborted) return;
        const message = examError(err).message;
        setDetail((current) => (current && current.id === detailId ? { ...current, exam: null, error: message } : current));
      });
    return () => controller.abort();
  }, [detailId, detailReload]);

  useEffect(() => {
    if (detailId === null) return undefined;
    const onKeyDown = (event) => { if (event.key === 'Escape') setDetail(null); };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [detailId]);

  const reload = () => setReloadKey((key) => key + 1);

  function applyStatusFilter(value) {
    setFilterStatus(value);
    setCurrentPage(1);
  }

  function clearFilters() {
    setSearchInput('');
    setSearchKey('');
    setFilterStatus('');
    setCurrentPage(1);
  }

  function handleSort(column) {
    setCurrentPage(1);
    if (sortColumn === column) {
      setSortOrder((order) => (order === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortColumn(column);
      setSortOrder('asc');
    }
  }

  function sortIcon(column) {
    if (sortColumn !== column) return 'ti-arrows-vertical';
    return sortOrder === 'asc' ? 'ti-arrow-up' : 'ti-arrow-down';
  }

  function viewExam(exam) {
    setActiveKebabId(null);
    setDetail({ id: exam.id, exam: null, error: '', reload: 0 });
  }

  function viewAttempts(exam) {
    navigate(`/exam-attempt-report?exam=${exam.id}`);
  }

  function editExam(exam) {
    navigate(`/exam-creation-wizard?edit=${exam.id}`);
  }

  async function handleDuplicate(exam) {
    setActiveKebabId(null);
    if (busyRef.current) return;
    busyRef.current = true;
    setBusyId(exam.id);
    try {
      const copy = await duplicateExam(exam.id);
      showToast('success', 'Exam Duplicated', `"${copy.title}" was created as a draft.`);
      setDetail(null);
      reload();
    } catch (err) {
      showToast('error', 'Could not duplicate the exam', examError(err).message);
    } finally {
      busyRef.current = false;
      setBusyId(null);
    }
  }

  // Publish a draft, or move an exam back to draft.
  async function handleDraftStatus(exam, toDraft) {
    setActiveKebabId(null);
    if (busyRef.current) return;
    if (toDraft && Number(exam.attempts) > 0) {
      await alertDialog({ title: 'Cannot Move to Draft', message: startedSentence(exam) });
      return;
    }
    busyRef.current = true;
    const proceed = await confirmDialog(toDraft ? {
      title: 'Move to Draft',
      message: `Move "${exam.title}" to draft? Students will not see it or be able to start it until it is published again.`,
      confirmLabel: 'Move to Draft',
    } : {
      title: 'Publish Exam',
      message: exam.seriesCount > 0
        ? `Publish "${exam.title}"? Students will see it in the ${exam.seriesCount} test series that list it.`
        : `Publish "${exam.title}"? It can then be added to a test series, where students will see it.`,
      confirmLabel: 'Publish',
    });
    if (!proceed) { busyRef.current = false; return; }
    setBusyId(exam.id);
    try {
      await setExamStatus(exam.id, toDraft ? EXAM_STATUS_DRAFT : EXAM_STATUS_ACTIVE);
      showToast('success', toDraft ? 'Moved to Draft' : 'Exam Published', `"${exam.title}" is now ${toDraft ? 'a draft' : 'published'}.`);
      setDetail((current) => (current && current.id === exam.id ? { ...current, reload: current.reload + 1 } : current));
      reload();
    } catch (err) {
      // 409 exam_has_attempts: a student started it since the list was loaded.
      showToast('error', toDraft ? 'Could not move to draft' : 'Could not publish', examError(err).message);
    } finally {
      busyRef.current = false;
      setBusyId(null);
    }
  }

  async function handleToggleStatus(exam) {
    setActiveKebabId(null);
    if (busyRef.current) return;
    busyRef.current = true;
    const activate = !isActive(exam);
    if (!activate) {
      const proceed = await confirmDialog({
        title: 'Make Exam Inactive',
        message: exam.seriesCount > 0
          ? `"${exam.title}" is part of ${exam.seriesCount} test series. Students will stop seeing it there until it is made active again.`
          : `Make "${exam.title}" inactive? It cannot be added to a test series while inactive.`,
        confirmLabel: 'Make Inactive',
      });
      if (!proceed) { busyRef.current = false; return; }
    }
    setBusyId(exam.id);
    try {
      await setExamStatus(exam.id, activate ? EXAM_STATUS_ACTIVE : EXAM_STATUS_INACTIVE);
      showToast('success', activate ? 'Exam Activated' : 'Exam Deactivated', `"${exam.title}" is now ${activate ? 'active' : 'inactive'}.`);
      setDetail((current) => (current && current.id === exam.id ? { ...current, reload: current.reload + 1 } : current));
      reload();
    } catch (err) {
      showToast('error', 'Could not change the status', examError(err).message);
    } finally {
      busyRef.current = false;
      setBusyId(null);
    }
  }

  async function handleDelete(exam) {
    setActiveKebabId(null);
    if (busyRef.current) return;
    busyRef.current = true;
    const proceed = await confirmDialog({
      title: 'Delete Exam',
      message: `Delete "${exam.title}"? This cannot be undone.`,
      confirmLabel: 'Delete Exam',
      danger: true,
    });
    if (!proceed) { busyRef.current = false; return; }
    setBusyId(exam.id);
    try {
      await deleteExam(exam.id);
      showToast('success', 'Exam Deleted', `"${exam.title}" was deleted.`);
      setDetail(null);
      reload();
    } catch (err) {
      // 409: still in a test series, or already attempted.
      showToast('error', 'Could not delete the exam', examError(err).message);
    } finally {
      busyRef.current = false;
      setBusyId(null);
    }
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const showingStart = total === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const showingEnd = Math.min((currentPage - 1) * pageSize + exams.length, total);
  const hasFilters = Boolean(searchKey || filterStatus);
  const count = (value) => (counts ? value : '—');
  const detailExam = detail?.exam || null;

  return (
    <section className="exam-listing-page data-table-page">
      <ToastRegion toasts={toasts} onDismiss={(id) => setToasts((current) => current.filter((toast) => toast.id !== id))} />

      <div className="page-header-section">
        <div>
          <h2><Icon className="ti ti-clipboard" /> Exam Listing</h2>
          <p>Manage exams, their status and their attempt reports.</p>
        </div>
        {canEdit ? (
          <button type="button" className="create-exam-button" onClick={() => navigate('/exam-creation-wizard')}>
            <Icon className="ti ti-plus" /> Create New Exam
          </button>
        ) : null}
      </div>

      <div className="stats-row">
        <button type="button" className={`stat-card ${!filterStatus ? 'filterAppliedTile' : ''}`} onClick={() => applyStatusFilter('')}>
          <div className="stat-icon blue"><Icon className="ti ti-clipboard" /></div>
          <div className="stat-info"><h3>{count(counts?.all)}</h3><p>{searchKey ? 'Matching Exams' : 'Total Exams'}</p></div>
        </button>
        <button type="button" className={`stat-card ${filterStatus === 'active' ? 'filterAppliedTile' : ''}`} onClick={() => applyStatusFilter('active')}>
          <div className="stat-icon orange"><Icon className="ti ti-check-box" /></div>
          <div className="stat-info"><h3>{count(counts?.active)}</h3><p>Active</p></div>
        </button>
        <button type="button" className={`stat-card ${filterStatus === 'inactive' ? 'filterAppliedTile' : ''}`} onClick={() => applyStatusFilter('inactive')}>
          <div className="stat-icon indigo"><Icon className="ti ti-na" /></div>
          <div className="stat-info"><h3>{count(counts?.inactive)}</h3><p>Inactive</p></div>
        </button>
        <button type="button" className={`stat-card ${filterStatus === 'draft' ? 'filterAppliedTile' : ''}`} onClick={() => applyStatusFilter('draft')}>
          <div className="stat-icon orange"><Icon className="ti ti-pencil-alt" /></div>
          <div className="stat-info"><h3>{count(counts?.draft)}</h3><p>Drafts</p></div>
        </button>
      </div>

      <div className="filter-bar">
        <div className="search-wrapper">
          <Icon className={`ti ${searchInput ? 'ti-close' : 'ti-search'}`} onClick={() => setSearchInput('')} />
          <input
            type="text"
            className="search-input"
            placeholder="Search exams by title, description, ID or display key..."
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
            { value: 'draft', label: 'Draft' },
          ]}
          onChange={applyStatusFilter}
        />
      </div>

      {loadError ? (
        <div className="students-table-container">
          <div className="exam-empty-state">
            <Icon className="ti ti-alert" />
            <h3>Could not load the exams</h3>
            <p>{loadError}</p>
            <p><button type="button" className="inline-link" onClick={reload}>Retry</button></p>
          </div>
        </div>
      ) : (
        <div className="students-table-container" ref={tableRef}>
          <table className={`students-table ${isLoading ? 'thead-loading' : ''}`}>
            <thead>
              <tr>
                <th className={`sortable ${sortColumn === 'id' ? 'active' : ''}`} onClick={() => handleSort('id')}>
                  Exam ID
                  <Icon className={`sort-icon ti ${sortIcon('id')}`} />
                </th>
                <th className={`sortable ${sortColumn === 'title' ? 'active' : ''}`} onClick={() => handleSort('title')}>
                  Exam Name
                  <Icon className={`sort-icon ti ${sortIcon('title')}`} />
                </th>
                <th>Sections</th>
                <th className={`sortable center-align ${sortColumn === 'totalQuestions' ? 'active' : ''}`} onClick={() => handleSort('totalQuestions')}>
                  Questions
                  <Icon className={`sort-icon ti ${sortIcon('totalQuestions')}`} />
                </th>
                <th className={`sortable ${sortColumn === 'duration' ? 'active' : ''}`} onClick={() => handleSort('duration')}>
                  Duration
                  <Icon className={`sort-icon ti ${sortIcon('duration')}`} />
                </th>
                <th className="center-align">Attempts</th>
                <th className={`sortable ${sortColumn === 'status' ? 'active' : ''}`} onClick={() => handleSort('status')}>
                  Status
                  <Icon className={`sort-icon ti ${sortIcon('status')}`} />
                </th>
                <th className="center-align">Actions</th>
              </tr>
            </thead>
            {isLoading ? (
              <tbody>
                {Array.from({ length: Math.min(pageSize, 10) }, (_, index) => (
                  <tr key={`skeleton-${index}`}>
                    <td><div className="exam-skeleton short" /></td>
                    <td><div className="exam-skeleton long" /><div className="exam-skeleton medium top-gap" /></td>
                    <td><div className="exam-skeleton medium" /></td>
                    <td><div className="exam-skeleton short centered" /></td>
                    <td><div className="exam-skeleton short" /></td>
                    <td><div className="exam-skeleton short centered" /></td>
                    <td><div className="exam-skeleton short" /></td>
                    <td><div className="exam-skeleton icon centered" /></td>
                  </tr>
                ))}
              </tbody>
            ) : (
              <tbody>
                {exams.map((exam) => (
                  <tr key={exam.id}>
                    <td><div className="exam-id">#{exam.id}</div></td>
                    <td>
                      <button type="button" className="name-link exam-name" onClick={() => viewExam(exam)}>{exam.title}</button>
                      {exam.brief ? <div className="exam-description">{exam.brief}</div> : null}
                    </td>
                    <td>
                      <div>
                        {exam.sections.slice(0, 3).map((section) => (
                          <span key={`${exam.id}-${section.order}`} className="section-badge">{section.name}</span>
                        ))}
                        {exam.sections.length > 3 ? <span className="section-badge">+{exam.sections.length - 3} more</span> : null}
                      </div>
                    </td>
                    <td className="center-align"><div className="questions-count">{exam.totalQuestions}</div></td>
                    <td><div className="time-info"><Icon className="ti ti-time" /> {exam.duration} min</div></td>
                    <td className="center-align">
                      {canEdit && exam.attempts > 0 ? (
                        <button type="button" className="name-link" title="View attempts" onClick={() => viewAttempts(exam)}>{exam.attempts}</button>
                      ) : exam.attempts}
                    </td>
                    <td><StatusBadge exam={exam} /></td>
                    <td className="center-align">
                      <div className="kebab-menu-container">
                        <button
                          type="button"
                          className="kebab-button"
                          disabled={busyId === exam.id}
                          onClick={(event) => {
                            event.stopPropagation();
                            setActiveKebabId((current) => (current === exam.id ? null : exam.id));
                          }}
                        >
                          <Icon className="ti ti-more-alt" />
                        </button>
                        <div className={`kebab-dropdown ${activeKebabId === exam.id ? 'active' : ''}`}>
                          <button type="button" className="kebab-dropdown-item" onClick={() => viewExam(exam)}>
                            <Icon className="ti ti-eye" />
                            <span>View Details</span>
                          </button>
                          {canEdit ? (
                            <>
                              {/* list-exam-attempts needs exams.edit. */}
                              <button type="button" className="kebab-dropdown-item report-action" onClick={() => viewAttempts(exam)}>
                                <Icon className="ti ti-bar-chart" />
                                <span>View Attempts</span>
                              </button>
                              <button type="button" className="kebab-dropdown-item edit-action" onClick={() => editExam(exam)}>
                                <Icon className="ti ti-pencil" />
                                <span>Edit Exam</span>
                              </button>
                              <button type="button" className="kebab-dropdown-item duplicate-action" onClick={() => handleDuplicate(exam)}>
                                <Icon className="ti ti-files" />
                                <span>Duplicate Exam</span>
                              </button>
                              {isDraft(exam) ? (
                                <button type="button" className="kebab-dropdown-item" onClick={() => handleDraftStatus(exam, false)}>
                                  <Icon className="ti ti-rocket" />
                                  <span>Publish Exam</span>
                                </button>
                              ) : (
                                <>
                                  <button type="button" className="kebab-dropdown-item" onClick={() => handleToggleStatus(exam)}>
                                    <Icon className={`ti ${isActive(exam) ? 'ti-na' : 'ti-check'}`} />
                                    <span>{isActive(exam) ? 'Make Inactive' : 'Make Active'}</span>
                                  </button>
                                  <button type="button" className="kebab-dropdown-item" onClick={() => handleDraftStatus(exam, true)}>
                                    <Icon className="ti ti-pencil-alt" />
                                    <span>Move to Draft</span>
                                  </button>
                                </>
                              )}
                            </>
                          ) : null}
                          {canDelete ? (
                            <button type="button" className="kebab-dropdown-item delete-action" onClick={() => handleDelete(exam)}>
                              <Icon className="ti ti-trash" />
                              <span>Delete Exam</span>
                            </button>
                          ) : null}
                        </div>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            )}
          </table>

          {!isLoading && exams.length === 0 ? (
            <div className="exam-empty-state">
              <Icon className="ti ti-list" />
              <h3>No exams found</h3>
              {hasFilters ? (
                <p>Try adjusting your search criteria or <button type="button" className="inline-link" onClick={clearFilters}>clear all filters</button></p>
              ) : canEdit ? (
                <p><button type="button" className="inline-link" onClick={() => navigate('/exam-creation-wizard')}>Create your first exam</button> to get started</p>
              ) : (
                <p>No exams have been created yet.</p>
              )}
            </div>
          ) : null}

          {/* Nothing to page through when there are no exams to show. */}
          {isLoading || exams.length > 0 ? (
          <div className="pagination-container">
            <div className="pagination-info">
              <span>Showing {showingStart} to {showingEnd} of {total} exams</span>
              <Select
                className="page-size-select"
                value={pageSize}
                onChange={(event) => { setPageSize(Number(event.target.value)); setCurrentPage(1); }}
              >
                {[10, 20, 50, 100].map((size) => <option key={size} value={size}>Show {size}</option>)}
              </Select>
            </div>
            <div className="pagination-controls">
              <button type="button" className="pagination-btn" onClick={() => setCurrentPage((page) => Math.max(1, page - 1))} disabled={currentPage === 1 || isLoading}>
                <Icon className="ti ti-angle-left" /> Previous
              </button>
              {getPageNumbers(currentPage, totalPages).map((page, index) => (
                page === '...'
                  ? <span key={`ellipsis-${index}`} className="pagination-ellipsis">...</span>
                  : (
                    <button key={page} type="button" className={`pagination-btn ${page === currentPage ? 'active' : ''}`} onClick={() => setCurrentPage(page)}>
                      {page}
                    </button>
                  )
              ))}
              <button type="button" className="pagination-btn" onClick={() => setCurrentPage((page) => Math.min(totalPages, page + 1))} disabled={currentPage >= totalPages || isLoading}>
                Next <Icon className="ti ti-angle-right" />
              </button>
            </div>
          </div>
          ) : null}
        </div>
      )}

      {detail ? (
        <div className="legacy-modal-backdrop active is-drawer drawer-wide" onClick={() => setDetail(null)}>
          <div className="legacy-modal-dialog exam-view-dialog" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}>
            <div className="legacy-modal-header">
              <h3><Icon className="ti ti-eye" /> Exam Details</h3>
              <button type="button" className="legacy-modal-close" onClick={() => setDetail(null)}>
                <Icon className="ti ti-close" />
              </button>
            </div>
            <div className="legacy-modal-body">
              {detail.error ? (
                <div className="exam-empty-state">
                  <Icon className="ti ti-alert" />
                  <h3>Could not load the exam</h3>
                  <p>{detail.error}</p>
                  <p>
                    <button type="button" className="inline-link" onClick={() => setDetail((current) => (current ? { ...current, error: '', reload: current.reload + 1 } : current))}>
                      Retry
                    </button>
                  </p>
                </div>
              ) : !detailExam ? (
                <div>
                  <div className="exam-skeleton long" />
                  <div className="exam-skeleton medium top-gap" />
                  <div className="exam-skeleton long top-gap" />
                </div>
              ) : (
                <>
                  <div className="exam-view-header">
                    <div className="exam-view-copy">
                      <h3>{detailExam.title}</h3>
                      {detailExam.brief ? <p>{detailExam.brief}</p> : null}
                      <p className="exam-view-meta">
                        <strong>Exam ID:</strong> #{detailExam.id} | <strong>Display key:</strong> {detailExam.displayKey}
                      </p>
                      <p className="exam-view-meta">
                        <strong>Created:</strong> {formatDate(detailExam.createdAt)} | <strong>Last updated:</strong> {formatDate(detailExam.lastUpdatedAt)}
                      </p>
                    </div>
                    <div className="exam-view-status">
                      <StatusBadge exam={detailExam} larger />
                    </div>
                  </div>

                  <div className="exam-view-stats">
                    <div className="exam-view-stat"><div className="value">{detailExam.duration}</div><div className="label">Minutes</div></div>
                    <div className="exam-view-stat"><div className="value green">{detailExam.totalQuestions}</div><div className="label">Questions</div></div>
                    <div className="exam-view-stat"><div className="value blue">{detailExam.maxMarks}</div><div className="label">Max Marks</div></div>
                    <div className="exam-view-stat"><div className="value orange">{detailExam.attempts}</div><div className="label">Attempts</div></div>
                  </div>

                  <div className="exam-section-block">
                    <h5><Icon className="ti ti-layout" /> Exam Sections</h5>
                    {detailExam.sectionsData.map((section, index) => {
                      const questions = section.questions || [];
                      return (
                        <div key={`${detailExam.id}-${section.order ?? index}`} className="exam-section-card">
                          <div className="exam-section-main">
                            <div className="exam-section-copy">
                              <h6><span className="section-order-pill">{section.order ?? index + 1}</span>{section.name}</h6>
                              <div className="exam-section-meta">
                                <Icon className="ti ti-clock" /> {section.duration} min
                                <span>|</span>
                                <Icon className="ti ti-help-alt" /> {section.totalQuestions ?? questions.length} questions
                              </div>
                              {questions.length > 0 ? (
                                <div className="exam-section-meta" style={{ flexWrap: 'wrap' }}>
                                  Question IDs: {questions.map((question) => `#${question.qi}`).join(', ')}
                                </div>
                              ) : null}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {detailExam.terms ? (
                    <div className="exam-terms-block">
                      <h5><Icon className="ti ti-info" /> Special Terms &amp; Conditions</h5>
                      <div className="exam-terms-box">{detailExam.terms.replace(/<[^>]+>/g, ' ')}</div>
                    </div>
                  ) : null}

                  <div className="exam-settings-block">
                    <h5><Icon className="ti ti-settings" /> Exam Settings</h5>
                    <table className="exam-settings-table">
                      <tbody>
                        <tr><td>Switch Sections Allowed:</td><td>{detailExam.switchSectionsAllowed ? 'Yes' : 'No'}</td></tr>
                        <tr><td>Challenge Questions Allowed:</td><td>{detailExam.challengeQuestionAllowed ? 'Yes' : 'No'}</td></tr>
                        <tr>
                          <td>Marking Scheme:</td>
                          <td>
                            {markingLabel(examMarking(detailExam).correct, examMarking(detailExam).wrong)}: +{examMarking(detailExam).correct} for a correct answer,
                            {' '}{examMarking(detailExam).wrong === 0 ? 'nothing deducted' : `${examMarking(detailExam).wrong}`} for a wrong one, 0 when unanswered
                          </td>
                        </tr>
                        <tr><td>Completed Attempts:</td><td>{detailExam.completedAttempts} of {detailExam.attempts}</td></tr>
                        <tr>
                          <td>Test Series:</td>
                          <td>
                            {detailExam.series.length === 0
                              ? 'Not in any test series'
                              : detailExam.series.map((series) => `#${series.id}`).join(', ')}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
            <div className="legacy-modal-footer">
              {detailExam && canEdit ? (
                <>
                  <button type="button" className="legacy-btn legacy-btn-success" onClick={() => editExam(detailExam)}>
                    <Icon className="ti ti-pencil" /> Edit Exam
                  </button>
                  <button type="button" className="legacy-btn legacy-btn-default" onClick={() => viewAttempts(detailExam)}>
                    <Icon className="ti ti-bar-chart" /> Attempts
                  </button>
                  <button type="button" className="legacy-btn legacy-btn-default exam-duplicate-btn" disabled={busyId !== null} onClick={() => handleDuplicate(detailExam)}>
                    <Icon className="ti ti-files" /> Duplicate
                  </button>
                </>
              ) : null}
              <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setDetail(null)}>
                <Icon className="ti ti-close" /> Close
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
