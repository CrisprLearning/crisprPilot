import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import ToastRegion from '../components/ToastRegion';
import { Can } from '../lib/userStore';
import { PERMS } from '../lib/permissions';
import {
  getQuizAttemptStats, listAllStudentBatches, listQuizAttempts, listQuizzes, quizError,
} from '../lib/quizApi';
import Icon from '../components/Icon';
import Select from '../components/Select';

function formatDate(timestamp) {
  if (!timestamp) return '—';
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-IN', { year: 'numeric', month: 'short', day: 'numeric' });
}

function formatDateTime(value) {
  if (!value) return 'Not set';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Not set';
  return `${date.toLocaleDateString('en-IN', { year: 'numeric', month: 'short', day: 'numeric' })} ${date.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}`;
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
  const [quizzes, setQuizzes] = useState([]);
  const [totalItems, setTotalItems] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [quizSearchQuery, setQuizSearchQuery] = useState('');
  // Columns the API can sort by: title | questions | duration | createdAt.
  const [sortColumn, setSortColumn] = useState('createdAt');
  const [sortReverse, setSortReverse] = useState(true);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [activeKebabId, setActiveKebabId] = useState(null);
  const [selectedQuiz, setSelectedQuiz] = useState(null);
  const [attemptsQuiz, setAttemptsQuiz] = useState(null);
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

  const loadQuizzes = useCallback(async () => {
    const request = requestRef.current + 1;
    requestRef.current = request;
    setIsLoading(true);
    setLoadError('');
    try {
      const result = await listQuizzes({
        page: currentPage,
        size: pageSize,
        searchKey,
        sortBy: sortColumn,
        sortOrder: sortReverse ? 'desc' : 'asc',
      });
      if (requestRef.current !== request) return;
      setQuizzes(result.rows);
      setTotalItems(result.total);
    } catch (err) {
      if (requestRef.current !== request) return;
      const message = quizError(err).message;
      setQuizzes([]);
      setTotalItems(0);
      setLoadError(message);
      showToast('error', 'Could not load quizzes', message);
    } finally {
      if (requestRef.current === request) setIsLoading(false);
    }
  }, [currentPage, pageSize, searchKey, sortColumn, sortReverse, showToast]);

  useEffect(() => { loadQuizzes(); }, [loadQuizzes]);

  // A new search starts from the first page.
  useEffect(() => { setCurrentPage(1); }, [searchKey]);

  function handleSort(column) {
    setCurrentPage(1);
    if (sortColumn === column) {
      setSortReverse((current) => !current);
      return;
    }
    setSortColumn(column);
    setSortReverse(false);
  }

  function viewReport(quiz) {
    navigate(`/quiz-attempt-report?quiz=${quiz.id}`);
  }

  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const page = Math.min(currentPage, totalPages);
  const startIndex = totalItems === 0 ? 0 : (page - 1) * pageSize;
  const paginationPages = getPageNumbers(page, totalPages);
  const hasSearch = Boolean(quizSearchQuery.trim());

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
        </div>
      ) : null}

      {loadError ? (
        <div className="empty-state">
          <Icon className="ti ti-alert" />
          <h4>Could not load quizzes</h4>
          <p>{loadError}</p>
          <button type="button" className="page-action-button" style={{ marginTop: 16 }} onClick={loadQuizzes}>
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
                  Schedule <Icon className={`sort-icon ti ${sortIcon('schedule', sortColumn, sortReverse)}`} />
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
                    <span className={`badge-status ${quiz.active ? 'badge-published' : 'badge-draft'}`}>
                      {quiz.active ? 'published' : 'inactive'}
                    </span>
                  </td>
                  <td>{show(quiz.totalQuestions)}</td>
                  <td>{show(quiz.duration, ' min')}</td>
                  <td>{show(quiz.maximumMarks)}</td>
                  <td className="schedule-cell">
                    <div>Start: {formatDateTime(quiz.startAt)}</div>
                    <div>End: {formatDateTime(quiz.endAt)}</div>
                  </td>
                  <td>
                    {quiz.attemptsCount ? (
                      <button type="button" className="attempts-link" onClick={() => setAttemptsQuiz(quiz)}>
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
          <p>{hasSearch ? 'No quizzes match your search.' : "You haven't created any quizzes yet."}</p>
        </div>
      )}

      {selectedQuiz ? (
        <QuizDetailsModal quiz={selectedQuiz} onClose={() => setSelectedQuiz(null)} />
      ) : null}

      {attemptsQuiz ? (
        <AttemptsModal quiz={attemptsQuiz} onClose={() => setAttemptsQuiz(null)} />
      ) : null}
    </section>
  );
}

function QuizDetailsModal({ quiz, onClose }) {
  // Batch names for the ids the quiz is limited to: null while loading,
  // an error string in `batchError` if the batch list could not be read.
  const [batchNames, setBatchNames] = useState(quiz.batchIds.length ? null : []);
  const [batchError, setBatchError] = useState('');

  useEffect(() => {
    if (!quiz.batchIds.length) return undefined;
    let cancelled = false;
    listAllStudentBatches()
      .then((batches) => {
        if (cancelled) return;
        const byId = new Map(batches.map((b) => [b.id, b.name]));
        setBatchNames(quiz.batchIds.map((id) => byId.get(id) || `Batch ${id}`));
      })
      .catch((err) => { if (!cancelled) setBatchError(quizError(err).message); });
    return () => { cancelled = true; };
  }, [quiz]);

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
            <InfoItem label="Start Date & Time" value={formatDateTime(quiz.startAt)} />
            <InfoItem label="End Date & Time" value={formatDateTime(quiz.endAt)} />
            <div className="info-item">
              <div className="info-label">Status</div>
              <div className="info-value">
                <span className={`badge-status ${quiz.active ? 'badge-published' : 'badge-draft'}`}>{quiz.active ? 'published' : 'inactive'}</span>
              </div>
            </div>
            <InfoItem label="Unique ID" value={show(quiz.uniqueID)} className="url-value" />
          </div>
          <div className="selected-batches">
            <div className="info-label">Limited to Batches</div>
            <div className="batch-pill-row">
              {batchError ? (
                <span className="muted-table-text">Could not load batch names: {batchError}</span>
              ) : batchNames === null ? (
                <span className="muted-table-text">Loading…</span>
              ) : batchNames.length === 0 ? (
                <span className="muted-table-text">Not limited to specific batches</span>
              ) : (
                batchNames.map((name, index) => <span key={`${name}-${index}`} className="batch-pill">{name}</span>)
              )}
            </div>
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

const ATTEMPTS_PAGE_SIZE = 5;

function AttemptsModal({ quiz, onClose }) {
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);
  const [attempts, setAttempts] = useState([]);
  const [totalAttempts, setTotalAttempts] = useState(0);
  const [stats, setStats] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const searchKey = useDebounced(searchQuery.trim());

  useEffect(() => { setPage(1); }, [searchKey]);

  useEffect(() => {
    let cancelled = false;
    getQuizAttemptStats(quiz.id)
      .then((next) => { if (!cancelled) setStats(next); })
      .catch(() => { if (!cancelled) setStats(null); });
    return () => { cancelled = true; };
  }, [quiz.id, reloadKey]);

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    setLoadError('');
    listQuizAttempts(quiz.id, { page, size: ATTEMPTS_PAGE_SIZE, searchKey, sortBy: 'time', sortOrder: 'desc' })
      .then((result) => {
        if (cancelled) return;
        setAttempts(result.rows);
        setTotalAttempts(result.total);
      })
      .catch((err) => {
        if (cancelled) return;
        setAttempts([]);
        setTotalAttempts(0);
        setLoadError(quizError(err).message);
      })
      .finally(() => { if (!cancelled) setIsLoading(false); });
    return () => { cancelled = true; };
  }, [quiz.id, page, searchKey, reloadKey]);

  const totalPages = Math.max(1, Math.ceil(totalAttempts / ATTEMPTS_PAGE_SIZE));
  const startIndex = (page - 1) * ATTEMPTS_PAGE_SIZE;

  return (
    <div className="crispr-modal-backdrop active" role="presentation" onClick={onClose}>
      <div className="crispr-modal-dialog attempts-modal" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}>
        <div className="crispr-modal-header">
          <h3><Icon className="ti ti-user" /> Quiz Attempts: {quiz.title}</h3>
          <button type="button" className="crispr-modal-close" onClick={onClose}><Icon className="ti ti-close" /></button>
        </div>
        <div className="crispr-modal-body">
          <div className="attempt-stats-row">
            <AttemptStat label="Total Attempts" value={stats ? stats.total : '—'} />
            <AttemptStat label="Completed" value={stats ? stats.completed : '—'} tone="completed" />
            <AttemptStat label="In Progress" value={stats ? stats.pending : '—'} tone="progress" />
          </div>
          <div className="attempt-search">
            <input
              type="text"
              className="search-input"
              placeholder="Search by student name or email..."
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
            />
          </div>
          {loadError ? (
            <div className="attempts-empty-state">
              <Icon className="ti ti-alert" />
              <p>{loadError}</p>
              <button type="button" className="page-action-button" onClick={() => setReloadKey((key) => key + 1)}>
                <Icon className="ti ti-reload" /> Retry
              </button>
            </div>
          ) : isLoading ? (
            <div className="attempts-empty-state">
              <Icon className="ti ti-reload" />
              <p>Loading attempts…</p>
            </div>
          ) : totalAttempts > 0 ? (
            <>
              <div className="students-table-container attempts-table-container">
                <table className="students-table attempts-table">
                  <thead>
                    <tr>
                      <th>Student Name</th>
                      <th>Status</th>
                      <th>Score</th>
                      <th>Started At</th>
                      <th>Completed At</th>
                    </tr>
                  </thead>
                  <tbody>
                    {attempts.map((attempt) => (
                      <tr key={attempt.id}>
                        <td>
                          <strong>{attempt.studentName || '—'}</strong>
                          {attempt.rollNumber ? <div className="attempt-id">ID: {attempt.rollNumber}</div> : null}
                        </td>
                        <td>
                          <span className={`attempt-status ${attempt.status === 'completed' ? 'is-completed' : 'is-progress'}`}>
                            <span className="attempt-status-dot" />
                            {attempt.status === 'completed' ? 'Completed' : 'In Progress'}
                          </span>
                        </td>
                        <td>
                          {attempt.status === 'completed' && attempt.score != null ? (
                            <span className="score-badge">
                              {attempt.score}{quiz.maximumMarks ? `/${quiz.maximumMarks}` : ''}
                              {quiz.maximumMarks ? <span> ({Math.round((attempt.score / quiz.maximumMarks) * 100)}%)</span> : null}
                            </span>
                          ) : (
                            <span className="muted-table-text">-</span>
                          )}
                        </td>
                        <td className="attempt-date">{attempt.startedAt ? formatDateTime(attempt.startedAt) : '—'}</td>
                        <td className="attempt-date">{attempt.completedAt ? formatDateTime(attempt.completedAt) : <span className="muted-table-text">-</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="pagination-container attempts-pagination">
                <div className="pagination-info">
                  Showing {startIndex + 1} to {Math.min(startIndex + attempts.length, totalAttempts)} of {totalAttempts} attempts
                </div>
                <div className="pagination-controls">
                  <button type="button" className="pagination-btn" disabled={page === 1} onClick={() => setPage((current) => Math.max(1, current - 1))}>
                    <Icon className="ti ti-angle-left" /> Previous
                  </button>
                  {getPageNumbers(page, totalPages).map((pageNumber) => (
                    <button key={pageNumber} type="button" className={`pagination-btn ${pageNumber === page ? 'active' : ''}`} onClick={() => setPage(pageNumber)}>
                      {pageNumber}
                    </button>
                  ))}
                  <button type="button" className="pagination-btn" disabled={page >= totalPages} onClick={() => setPage((current) => Math.min(totalPages, current + 1))}>
                    Next <Icon className="ti ti-angle-right" />
                  </button>
                </div>
              </div>
            </>
          ) : (
            <div className="attempts-empty-state">
              <Icon className="ti ti-search" />
              <p>{searchKey ? 'No attempts found matching your search.' : 'No attempts on this quiz yet.'}</p>
            </div>
          )}
        </div>
        <div className="legacy-modal-footer">
          <button type="button" className="legacy-btn legacy-btn-success" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}

function AttemptStat({ label, value, tone = '' }) {
  return (
    <div className={`attempt-stat ${tone}`}>
      <div>{label}</div>
      <strong>{value}</strong>
    </div>
  );
}
