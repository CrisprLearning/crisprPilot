import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import ToastRegion from '../components/ToastRegion';
import { Can, usePermission } from '../lib/userStore';
import { PERMS } from '../lib/permissions';
import { listQuizzes, quizError, setQuizStatus } from '../lib/quizApi';
import { alertDialog, confirmDialog } from '../components/DialogHost';
import { AddToBatchDrawer, QuizInstancesDrawer, formatWindow } from '../components/QuizInstancePanels';
import QuizLiveMonitor from '../components/QuizLiveMonitor';
import Icon from '../components/Icon';
import Select from '../components/Select';
import { formatInstitute } from '../lib/instituteTime';

function formatDate(timestamp) {
  if (!timestamp) return '—';
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return '—';
  return formatInstitute(date.getTime(), { year: 'numeric', month: 'short', day: 'numeric' }) || '—';
}

function show(value, suffix = '') {
  return value == null || value === '' ? '—' : `${value}${suffix}`;
}

function getPageNumbers(currentPage, totalPages) {
  const pages = [];
  const maxPages = 5;
  let start = Math.max(1, currentPage - Math.floor(maxPages / 2));
  const end = Math.min(totalPages, start + maxPages - 1);
  if (end - start < maxPages - 1) start = Math.max(1, end - maxPages + 1);
  for (let page = start; page <= end; page += 1) pages.push(page);
  return pages;
}

function sortIcon(column, activeColumn, isReverse) {
  if (activeColumn !== column) return 'ti-arrows-vertical';
  return isReverse ? 'ti-arrow-down' : 'ti-arrow-up';
}

// Debounce a fast-changing value (search boxes) before it reaches the API.
function useDebounced(value, delay = 350) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(t);
  }, [value, delay]);
  return debounced;
}

export default function QuizListingPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const canEdit = usePermission().can(PERMS.QUIZZES_EDIT);
  const [quizzes, setQuizzes] = useState([]);
  const [totalItems, setTotalItems] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [quizSearchQuery, setQuizSearchQuery] = useState('');
  // '' (all) | 'published' | 'draft'
  const [statusFilter, setStatusFilter] = useState('');
  // The quiz whose status is being changed (a second click waits for the first).
  const [statusBusyId, setStatusBusyId] = useState(null);
  const statusBusyRef = useRef(false);
  // Columns the API can sort by: title | questions | duration | createdAt.
  const [sortColumn, setSortColumn] = useState('createdAt');
  const [sortReverse, setSortReverse] = useState(true);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [activeKebabId, setActiveKebabId] = useState(null);
  const [selectedQuiz, setSelectedQuiz] = useState(null);
  // The quiz whose instances (batches and attempts) are open, and the quiz
  // being added to a batch schedule: { quiz, instanceId }.
  const [instancesQuiz, setInstancesQuiz] = useState(null);
  const [addingTo, setAddingTo] = useState(null);
  // The quiz whose live monitoring screen is open.
  const [liveQuiz, setLiveQuiz] = useState(null);
  const [toasts, setToasts] = useState([]);
  const kebabRef = useRef(null);
  const toastIdRef = useRef(0);
  const requestRef = useRef(0);
  const searchKey = useDebounced(quizSearchQuery.trim());

  useEffect(() => {
    const closeMenus = (event) => {
      if (kebabRef.current && !kebabRef.current.contains(event.target)) setActiveKebabId(null);
    };
    document.addEventListener('click', closeMenus);
    return () => document.removeEventListener('click', closeMenus);
  }, []);

  const showToast = useCallback((type, title, message) => {
    const id = toastIdRef.current + 1;
    toastIdRef.current = id;
    setToasts((current) => [...current, { id, type, title, message }]);
    window.setTimeout(() => setToasts((current) => current.filter((toast) => toast.id !== id)), 5000);
  }, []);

  // `silent` re-reads the page in the background (no skeleton, no error
  // toast): it keeps the "Quiz Going On" badges current.
  const loadQuizzes = useCallback(async (silent = false) => {
    const request = requestRef.current + 1;
    requestRef.current = request;
    if (!silent) {
      setIsLoading(true);
      setLoadError('');
    }
    try {
      const result = await listQuizzes({
        page: currentPage,
        size: pageSize,
        searchKey,
        sortBy: sortColumn,
        sortOrder: sortReverse ? 'desc' : 'asc',
        status: statusFilter,
      });
      if (requestRef.current !== request) return;
      setQuizzes(result.rows);
      setTotalItems(result.total);
    } catch (err) {
      if (requestRef.current !== request || silent) return;
      const message = quizError(err).message;
      setQuizzes([]);
      setTotalItems(0);
      setLoadError(message);
      showToast('error', 'Could not load quizzes', message);
    } finally {
      if (requestRef.current === request) setIsLoading(false);
    }
  }, [currentPage, pageSize, searchKey, sortColumn, sortReverse, statusFilter, showToast]);

  useEffect(() => { loadQuizzes(); }, [loadQuizzes]);

  // A quiz starts and ends while the page is open: look again every 30 seconds.
  useEffect(() => {
    const timer = window.setInterval(() => { if (!document.hidden) loadQuizzes(true); }, 30000);
    return () => window.clearInterval(timer);
  }, [loadQuizzes]);

  // A new search or status filter starts from the first page.
  useEffect(() => { setCurrentPage(1); }, [searchKey, statusFilter]);

  function editQuiz(quiz) {
    setActiveKebabId(null);
    if (!quiz.editable) {
      alertDialog({ title: 'This Quiz Cannot Be Edited', message: quiz.editBlockedReason || 'This quiz can no longer be edited.' });
      return;
    }
    navigate(`/quiz-creation?edit=${quiz.id}`);
  }

  // Move a published quiz to Draft (students stop seeing it), or publish a draft again.
  async function changeStatus(quiz) {
    setActiveKebabId(null);
    if (statusBusyRef.current) return;
    const toDraft = quiz.status === 'PUBLISHED';
    const confirmed = await confirmDialog(toDraft ? {
      title: 'Move to Draft',
      message: `Move "${quiz.title}" to Draft? Students will no longer see it or be able to start it. Results they already have stay as they are. You can publish it again later.`,
      confirmLabel: 'Move to Draft',
      confirmIcon: 'ti-eye-off',
      danger: true,
      defaultCancel: true,
    } : {
      title: 'Publish Quiz',
      message: `Publish "${quiz.title}"? Students of the batches it is added to can then see and take it.`,
      confirmLabel: 'Publish',
      confirmIcon: 'ti-share',
    });
    if (!confirmed) return;
    statusBusyRef.current = true;
    setStatusBusyId(quiz.id);
    try {
      const result = await setQuizStatus(quiz.id, toDraft ? 'DRAFT' : 'PUBLISHED');
      showToast('success', toDraft ? 'Moved to Draft' : 'Published', result.message);
      await loadQuizzes(true);
    } catch (err) {
      const e = quizError(err);
      if (e.code === 'quiz_has_upcoming_sittings' || e.code === 'quiz_in_progress') {
        await alertDialog({ title: 'The Quiz Stays Published', message: e.message });
      } else {
        showToast('error', 'Could not change the status', e.message);
      }
    } finally {
      statusBusyRef.current = false;
      setStatusBusyId(null);
    }
  }

  function handleSort(column) {
    setCurrentPage(1);
    if (sortColumn === column) {
      setSortReverse((current) => !current);
      return;
    }
    setSortColumn(column);
    setSortReverse(false);
  }

  function viewReport(quiz, instanceId) {
    navigate(`/quiz-attempt-report?quiz=${quiz.id}${instanceId ? `&instance=${instanceId}` : ''}`);
  }

  // A quiz that was just created arrives as ?addToBatch=<id>: it is not on
  // any batch yet, so the next step is offered at once.
  const pendingAddId = new URLSearchParams(location.search).get('addToBatch');
  useEffect(() => {
    if (!pendingAddId || isLoading) return;
    const quiz = quizzes.find((q) => String(q.id) === pendingAddId);
    if (quiz && canEdit) setAddingTo({ quiz, instanceId: null });
    navigate('/quiz-listing', { replace: true });
  }, [pendingAddId, isLoading, quizzes, canEdit, navigate]);

  // What a quiz's batches came to after a change in a drawer.
  function applyInstances(quizId, overview) {
    const live = overview.instances.flatMap((instance) => instance.batches.filter((batch) => !batch.removed));
    const students = overview.instances.reduce((sum, instance) => sum + instance.students, 0) + overview.unassigned.students;
    setQuizzes((current) => current.map((q) => (q.id === quizId ? {
      ...q,
      openToAll: overview.quiz.openToAll,
      instancesCount: overview.instances.length,
      batchesCount: new Set(live.map((batch) => batch.batchId)).size,
      startAt: live.length && live.every((batch) => batch.startAt) ? Math.min(...live.map((batch) => batch.startAt)) : null,
      endAt: live.length && live.every((batch) => batch.endAt) ? Math.max(...live.map((batch) => batch.endAt)) : null,
      attemptsCount: students || q.attemptsCount,
    } : q)));
  }

  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const page = Math.min(currentPage, totalPages);
  const startIndex = totalItems === 0 ? 0 : (page - 1) * pageSize;
  const paginationPages = getPageNumbers(page, totalPages);
  const hasSearch = Boolean(quizSearchQuery.trim()) || Boolean(statusFilter);

  return (
    <section className="quiz-listing-page data-table-page">
      <ToastRegion toasts={toasts} onDismiss={(id) => setToasts((current) => current.filter((toast) => toast.id !== id))} />

      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="fa fa-list-ul" /></span>
          <div>
            <h2>Quiz Listing</h2>
            <p>Manage practice quizzes and review student attempts.</p>
          </div>
        </div>
        <Can permission={PERMS.QUIZZES_EDIT}>
          <button type="button" className="create-quiz-button" onClick={() => navigate('/quiz-creation')}>
            <Icon className="ti ti-plus" /> Create Quiz
          </button>
        </Can>
      </div>

      {!loadError ? (
        <div className="filter-bar">
          <div className="search-wrapper">
            <Icon className={`ti ${quizSearchQuery ? 'ti-close' : 'ti-search'}`} onClick={() => setQuizSearchQuery('')} />
            <input
              className="search-input"
              type="text"
              placeholder="Search quizzes by title, description or unique ID..."
              value={quizSearchQuery}
              onChange={(event) => setQuizSearchQuery(event.target.value)}
            />
          </div>
          <Select className="filter-select" aria-label="Filter by status" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
            <option value="">All statuses</option>
            <option value="published">Published</option>
            <option value="draft">Draft</option>
          </Select>
        </div>
      ) : null}

      {loadError ? (
        <div className="empty-state">
          <Icon className="ti ti-alert" />
          <h4>Could not load quizzes</h4>
          <p>{loadError}</p>
          <button type="button" className="page-action-button" style={{ marginTop: 16 }} onClick={() => loadQuizzes()}>
            <Icon className="ti ti-reload" /> Retry
          </button>
        </div>
      ) : (isLoading || totalItems > 0) ? (
        <div className="students-table-container">
          <table className={`students-table quiz-list-table ${isLoading ? 'thead-loading' : ''}`}>
            <thead>
              <tr>
                <th className={`sortable ${sortColumn === 'title' ? 'active' : ''}`} onClick={() => handleSort('title')}>
                  Quiz Title <Icon className={`sort-icon ti ${sortIcon('title', sortColumn, sortReverse)}`} />
                </th>
                <th>Status</th>
                <th className={`sortable ${sortColumn === 'questions' ? 'active' : ''}`} onClick={() => handleSort('questions')}>
                  Questions <Icon className={`sort-icon ti ${sortIcon('questions', sortColumn, sortReverse)}`} />
                </th>
                <th className={`sortable ${sortColumn === 'duration' ? 'active' : ''}`} onClick={() => handleSort('duration')}>
                  Duration <Icon className={`sort-icon ti ${sortIcon('duration', sortColumn, sortReverse)}`} />
                </th>
                <th>Max Marks</th>
                <th className={`sortable ${sortColumn === 'schedule' ? 'active' : ''}`} onClick={() => handleSort('schedule')}>
                  Batches &amp; Schedule <Icon className={`sort-icon ti ${sortIcon('schedule', sortColumn, sortReverse)}`} />
                </th>
                <th>Attempts</th>
                <th className={`sortable ${sortColumn === 'createdAt' ? 'active' : ''}`} onClick={() => handleSort('createdAt')}>
                  Created <Icon className={`sort-icon ti ${sortIcon('createdAt', sortColumn, sortReverse)}`} />
                </th>
                <th className="center-align actions-column">Actions</th>
              </tr>
            </thead>
            {isLoading ? (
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
              {quizzes.map((quiz) => (
                <tr key={quiz.id} className={activeKebabId === quiz.id ? 'row-active-menu' : ''}>
                  <td>
                    <strong className="quiz-title">{quiz.title || '—'}</strong>
                    {quiz.description ? <div className="quiz-description-cell">{quiz.description.slice(0, 50)}{quiz.description.length > 50 ? '...' : ''}</div> : null}
                  </td>
                  <td>
                    <span className={`badge-status ${quiz.status === 'PUBLISHED' ? 'badge-published' : 'badge-draft'}`}>
                      {quiz.status === 'PUBLISHED' ? 'published' : 'draft'}
                    </span>
                  </td>
                  <td>{show(quiz.totalQuestions)}</td>
                  <td>{show(quiz.duration, ' min')}</td>
                  <td>{show(quiz.maximumMarks)}</td>
                  <td className="schedule-cell">
                    {quiz.liveNow ? (
                      <button type="button" className="quiz-live-badge" onClick={() => setLiveQuiz(quiz)} title="Open the live monitoring screen" data-testid={`quiz-live-${quiz.id}`}>
                        <span className="quiz-live-dot" /> Quiz Going On
                        {quiz.writingCount ? <small>· {quiz.writingCount} writing</small> : null}
                      </button>
                    ) : null}
                    {quiz.batchesCount > 0 ? (
                      <>
                        <button type="button" className="attempts-link" onClick={() => setInstancesQuiz(quiz)}>
                          {quiz.batchesCount} Batch{quiz.batchesCount > 1 ? 'es' : ''}
                          {quiz.instancesCount > 1 ? ` · ${quiz.instancesCount} instances` : ''}
                        </button>
                        <div>{formatWindow(quiz.startAt, quiz.endAt)}</div>
                      </>
                    ) : quiz.status !== 'PUBLISHED' ? (
                      <span className="muted-table-text">Draft: publish it to add it to a batch</span>
                    ) : quiz.openToAll ? (
                      <span className="muted-table-text">Open to all students</span>
                    ) : (
                      <Can permission={PERMS.QUIZZES_EDIT} fallback={<span className="muted-table-text">Not on any batch</span>}>
                        <button type="button" className="attempts-link" onClick={() => setAddingTo({ quiz, instanceId: null })}>
                          <Icon className="ti ti-plus" /> Add to a batch
                        </button>
                        <div>Not on any batch yet</div>
                      </Can>
                    )}
                  </td>
                  <td>
                    {quiz.attemptsCount ? (
                      <button type="button" className="attempts-link" onClick={() => setInstancesQuiz(quiz)}>
                        {quiz.attemptsCount} Student{quiz.attemptsCount > 1 ? 's' : ''}
                      </button>
                    ) : (
                      <span className="muted-table-text">No attempts</span>
                    )}
                  </td>
                  <td className="created-cell">{formatDate(quiz.createdAt)}</td>
                  <td className={`center-align actions-column ${activeKebabId === quiz.id ? 'cell-active-menu' : ''}`}>
                    <div className="kebab-menu-container" ref={kebabRef}>
                      <button
                        type="button"
                        className="kebab-button"
                        onClick={(event) => {
                          event.stopPropagation();
                          setActiveKebabId((current) => (current === quiz.id ? null : quiz.id));
                        }}
                      >
                        <Icon className="ti ti-more-alt" />
                      </button>
                      <div className={`kebab-dropdown ${activeKebabId === quiz.id ? 'active' : ''}`}>
                        <button type="button" className="kebab-dropdown-item view-action" onClick={() => { setSelectedQuiz(quiz); setActiveKebabId(null); }}>
                          <Icon className="ti ti-eye" />
                          <span>View Details</span>
                        </button>
                        <Can permission={PERMS.QUIZZES_EDIT}>
                          <button
                            type="button"
                            className="kebab-dropdown-item view-action"
                            disabled={!quiz.editable}
                            title={quiz.editable ? 'Edit the quiz' : quiz.editBlockedReason}
                            data-testid={`quiz-edit-${quiz.id}`}
                            onClick={() => editQuiz(quiz)}
                          >
                            <Icon className="ti ti-pencil" />
                            <span>
                              Edit Quiz
                              {!quiz.editable ? <small className="kebab-item-reason">{quiz.editBlockedReason}</small> : null}
                            </span>
                          </button>
                          <button
                            type="button"
                            className="kebab-dropdown-item view-action"
                            disabled={quiz.status !== 'PUBLISHED'}
                            title={quiz.status !== 'PUBLISHED' ? 'Publish the quiz before adding it to a batch.' : undefined}
                            onClick={() => { setAddingTo({ quiz, instanceId: null }); setActiveKebabId(null); }}
                          >
                            <Icon className="ti ti-calendar" />
                            <span>
                              Add to Batch Schedule
                              {quiz.status !== 'PUBLISHED' ? <small className="kebab-item-reason">Publish the quiz first.</small> : null}
                            </span>
                          </button>
                          <button
                            type="button"
                            className={`kebab-dropdown-item ${quiz.status === 'PUBLISHED' ? 'draft-action' : 'enable-action'}`}
                            disabled={statusBusyId === quiz.id}
                            data-testid={`quiz-status-${quiz.id}`}
                            onClick={() => changeStatus(quiz)}
                          >
                            <Icon className={`ti ${quiz.status === 'PUBLISHED' ? 'ti-eye-off' : 'ti-share'}`} />
                            <span>{quiz.status === 'PUBLISHED' ? 'Move to Draft' : 'Publish'}</span>
                          </button>
                        </Can>
                        <button type="button" className="kebab-dropdown-item view-action" onClick={() => { setInstancesQuiz(quiz); setActiveKebabId(null); }}>
                          <Icon className="ti ti-layers" />
                          <span>View Attempts</span>
                        </button>
                        {quiz.liveNow ? (
                          <button type="button" className="kebab-dropdown-item view-action" onClick={() => { setLiveQuiz(quiz); setActiveKebabId(null); }}>
                            <Icon className="ti ti-eye" />
                            <span>Live Monitor</span>
                          </button>
                        ) : null}
                        {quiz.attemptsCount ? (
                          <button type="button" className="kebab-dropdown-item report-action" onClick={() => viewReport(quiz)}>
                            <Icon className="ti ti-bar-chart" />
                            <span>View Report</span>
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

          <div className="pagination-container">
            <div className="pagination-info">
              <span>Showing {totalItems === 0 ? 0 : startIndex + 1} to {Math.min(startIndex + pageSize, totalItems)} of {totalItems} entries</span>
              <Select
                className="page-size-select"
                value={pageSize}
                onChange={(event) => {
                  setPageSize(Number(event.target.value));
                  setCurrentPage(1);
                }}
              >
                <option value="10">Show 10</option>
                <option value="20">Show 20</option>
                <option value="50">Show 50</option>
                <option value="100">Show 100</option>
              </Select>
            </div>
            <div className="pagination-controls">
              <button type="button" className="pagination-btn" disabled={page === 1} onClick={() => setCurrentPage((current) => Math.max(1, current - 1))}>
                <Icon className="ti ti-angle-left" /> Previous
              </button>
              {paginationPages.map((pageNumber) => (
                <button key={pageNumber} type="button" className={`pagination-btn ${pageNumber === page ? 'active' : ''}`} onClick={() => setCurrentPage(pageNumber)}>
                  {pageNumber}
                </button>
              ))}
              <button type="button" className="pagination-btn" disabled={page === totalPages} onClick={() => setCurrentPage((current) => Math.min(totalPages, current + 1))}>
                Next <Icon className="ti ti-angle-right" />
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="empty-state">
          <Icon className="ti ti-clipboard" />
          <h4>No Quizzes Found</h4>
          <p>{hasSearch ? 'No quizzes match your search and filter.' : "You haven't created any quizzes yet."}</p>
        </div>
      )}

      {selectedQuiz ? (
        <QuizDetailsModal quiz={selectedQuiz} onClose={() => setSelectedQuiz(null)} />
      ) : null}

      {instancesQuiz ? (
        <QuizInstancesDrawer
          quiz={instancesQuiz}
          canEdit={canEdit}
          showToast={showToast}
          onClose={() => setInstancesQuiz(null)}
          onAdd={(instanceId) => setAddingTo({ quiz: instancesQuiz, instanceId })}
          onViewReport={(instanceId) => viewReport(instancesQuiz, instanceId)}
          onChanged={(overview) => applyInstances(instancesQuiz.id, overview)}
        />
      ) : null}

      {liveQuiz ? <QuizLiveMonitor quiz={liveQuiz} onClose={() => setLiveQuiz(null)} /> : null}

      {addingTo ? (
        <AddToBatchDrawer
          quiz={addingTo.quiz}
          instanceId={addingTo.instanceId}
          showToast={showToast}
          onClose={() => setAddingTo(null)}
          onAdded={(overview) => {
            applyInstances(addingTo.quiz.id, overview);
            // The drawer underneath (when it is open) reads the instances again.
            setInstancesQuiz((current) => (current ? { ...current, reloadKey: (current.reloadKey || 0) + 1 } : current));
            setAddingTo(null);
          }}
        />
      ) : null}
    </section>
  );
}

function QuizDetailsModal({ quiz, onClose }) {
  return (
    <div className="crispr-modal-backdrop active" role="presentation" onClick={onClose}>
      <div className="crispr-modal-dialog" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}>
        <div className="crispr-modal-header">
          <h3><Icon className="ti ti-eye" /> Quiz Details</h3>
          <button type="button" className="crispr-modal-close" onClick={onClose}><Icon className="ti ti-close" /></button>
        </div>
        <div className="crispr-modal-body">
          <h4 className="quiz-modal-title">{quiz.title || '—'}</h4>
          {quiz.description ? (
            <div className="quiz-modal-description">
              <strong>Description:</strong>
              {quiz.description}
            </div>
          ) : null}
          <div className="quiz-info-grid">
            <InfoItem label="Total Questions" value={show(quiz.totalQuestions, ' questions')} />
            <InfoItem label="Duration" value={show(quiz.duration, ' minutes')} />
            <InfoItem label="Maximum Marks" value={show(quiz.maximumMarks, ' marks')} />
            <InfoItem label="Multiple Attempts" value={quiz.multipleAttemptsAllowed ? 'Allowed' : 'Not allowed'} />
            <InfoItem
              label="Available to"
              value={quiz.batchesCount > 0
                ? `${quiz.batchesCount} batch${quiz.batchesCount > 1 ? 'es' : ''} in ${quiz.instancesCount} instance${quiz.instancesCount > 1 ? 's' : ''}`
                : quiz.openToAll ? 'All students' : 'No batch yet'}
            />
            <InfoItem label="Open" value={quiz.batchesCount > 0 ? formatWindow(quiz.startAt, quiz.endAt) : '—'} className="date-value" />
            <div className="info-item">
              <div className="info-label">Status</div>
              <div className="info-value">
                <span className={`badge-status ${quiz.status === 'PUBLISHED' ? 'badge-published' : 'badge-draft'}`}>{quiz.status === 'PUBLISHED' ? 'published' : 'draft'}</span>
              </div>
            </div>
            <InfoItem label="Unique ID" value={show(quiz.uniqueID)} className="url-value" />
            <InfoItem label="Editing" value={quiz.editable ? 'Can be edited (no attempts, no sitting started)' : quiz.editBlockedReason} />
          </div>
        </div>
        <div className="crispr-modal-footer">
          <button type="button" className="btn btn-default" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}

function InfoItem({ label, value, className = '' }) {
  return (
    <div className="info-item">
      <div className="info-label">{label}</div>
      <div className={`info-value ${className}`}>{value}</div>
    </div>
  );
}
