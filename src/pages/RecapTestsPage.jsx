import React, { useCallback, useEffect, useRef, useState } from 'react';
import ToastRegion from '../components/ToastRegion';
import Icon from '../components/Icon';
import Select from '../components/Select';
import LatexText, { hasLatex } from '../components/LatexText';
import { confirmDialog } from '../components/DialogHost';
import { usePermission } from '../lib/userStore';
import { PERMS } from '../lib/permissions';
import { apiError, apiErrorMessage, apiFieldErrors } from '../lib/api';
import {
  DEFAULT_LIMITS, MAX_IMAGE_BYTES, OPTION_KEYS, SCORING_SCHEMES,
  deleteRecapTest, formatTimer, getRecapTest, listRecapTests, saveRecapTest, uploadRecapTestImage,
} from '../lib/recapTestsApi';
import './RecapTestsPage.css';
import { formatInstitute } from '../lib/instituteTime';

const MAX_TITLE = 160;
const MAX_BRIEF = 500;
const MAX_QUESTION_TEXT = 2000;
const MAX_OPTION_TEXT = 500;
const IMAGE_ACCEPT = 'image/jpeg,image/png,image/webp,image/gif';

function formatDate(epochSeconds) {
  const n = Number(epochSeconds);
  if (!n) return '—';
  return formatInstitute(n, { year: 'numeric', month: 'short', day: 'numeric' });
}

function schemeLabel(id) {
  return SCORING_SCHEMES.find((s) => s.id === id)?.label || '—';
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

function useDebounced(value, delay = 350) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(t);
  }, [value, delay]);
  return debounced;
}

export default function RecapTestsPage() {
  const { can } = usePermission();
  const canEdit = can(PERMS.COURSE_AUTHORING_EDIT);

  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [limits, setLimits] = useState(DEFAULT_LIMITS);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  // ?code=… (a chapter's recap part links here) starts with that search.
  const [search, setSearch] = useState(() => new URLSearchParams(window.location.search).get('code') || '');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [activeKebabId, setActiveKebabId] = useState(null);
  // null = closed, { id: null } = new test, { id } = an existing one.
  const [editor, setEditor] = useState(null);
  // The test being previewed (a list row), or null.
  const [preview, setPreview] = useState(null);
  const [toasts, setToasts] = useState([]);
  const toastIdRef = useRef(0);
  const requestRef = useRef(0);
  const searchKey = useDebounced(search.trim());

  useEffect(() => {
    const closeMenus = (event) => {
      if (!event.target.closest?.('.kebab-menu-container')) setActiveKebabId(null);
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

  const load = useCallback(async () => {
    const request = requestRef.current + 1;
    requestRef.current = request;
    setIsLoading(true);
    setLoadError('');
    try {
      const result = await listRecapTests({ page: currentPage, size: pageSize, searchKey });
      if (requestRef.current !== request) return;
      setRows(result.rows);
      setTotal(result.total);
      setLimits(result.limits);
    } catch (err) {
      if (requestRef.current !== request) return;
      setRows([]);
      setTotal(0);
      setLoadError(apiErrorMessage(err, 'Could not load recap tests.'));
    } finally {
      if (requestRef.current === request) setIsLoading(false);
    }
  }, [currentPage, pageSize, searchKey]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { setCurrentPage(1); }, [searchKey]);

  async function copyCode(code) {
    try {
      await navigator.clipboard.writeText(code);
      showToast('success', 'Code copied', code);
    } catch {
      showToast('info', 'Could not copy', `The code is ${code}.`);
    }
  }

  async function removeTest(test) {
    setActiveKebabId(null);
    const ok = await confirmDialog({
      title: 'Delete recap test',
      message: `Delete "${test.title}" (${test.code})? Students will no longer be shown it.`,
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!ok) return;
    try {
      await deleteRecapTest(test.id);
      showToast('success', 'Recap test deleted', test.title);
      if (rows.length === 1 && currentPage > 1) setCurrentPage((p) => p - 1);
      else load();
    } catch (err) {
      showToast('error', 'Could not delete', apiErrorMessage(err));
    }
  }

  function onSaved(test, created) {
    setEditor(null);
    showToast('success', created ? 'Recap test created' : 'Recap test updated', `${test.title} · code ${test.code}`);
    if (created && currentPage !== 1) setCurrentPage(1);
    else load();
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(currentPage, totalPages);
  const startIndex = total === 0 ? 0 : (page - 1) * pageSize;
  const columns = 8;

  return (
    <section className="quiz-listing-page data-table-page recap-tests-page">
      <ToastRegion toasts={toasts} onDismiss={(id) => setToasts((current) => current.filter((toast) => toast.id !== id))} />

      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="ti ti-timer" /></span>
          <div>
            <h2>Recap Tests</h2>
            <p>Short quizzes shown when a chapter video ends, to check how closely it was watched.</p>
          </div>
        </div>
        {canEdit ? (
          <button type="button" className="create-quiz-button" onClick={() => setEditor({ id: null })}>
            <Icon className="ti ti-plus" /> New Recap Test
          </button>
        ) : null}
      </div>

      {!loadError ? (
        <div className="filter-bar">
          <div className="search-wrapper">
            <Icon className={`ti ${search ? 'ti-close' : 'ti-search'}`} onClick={() => setSearch('')} />
            <input
              className="search-input"
              type="text"
              aria-label="Search recap tests"
              placeholder="Search by title, brief or code..."
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
        </div>
      ) : null}

      {loadError ? (
        <div className="empty-state" role="alert">
          <Icon className="ti ti-alert" />
          <h4>Could not load recap tests</h4>
          <p>{loadError}</p>
          <button type="button" className="page-action-button" style={{ marginTop: 16 }} onClick={load}>
            <Icon className="ti ti-reload" /> Retry
          </button>
        </div>
      ) : (isLoading || total > 0) ? (
        <div className="students-table-container">
          <table className={`students-table rt-table ${isLoading ? 'thead-loading' : ''}`}>
            <thead>
              <tr>
                <th>Code</th>
                <th>Title</th>
                <th>Questions</th>
                <th>Timer</th>
                <th>Scoring</th>
                <th>Max Marks</th>
                <th>Updated</th>
                <th className="center-align actions-column">Actions</th>
              </tr>
            </thead>
            {isLoading ? (
              <tbody>
                {Array.from({ length: 6 }, (_, i) => (
                  <tr key={`sk-${i}`}>
                    {Array.from({ length: columns }, (_, j) => <td key={j}><div className="table-skeleton medium" /></td>)}
                  </tr>
                ))}
              </tbody>
            ) : (
              <tbody>
                {rows.map((test) => (
                  <tr key={test.id} className={activeKebabId === test.id ? 'row-active-menu' : ''}>
                    <td>
                      <button type="button" className="rt-code" title="Copy code" onClick={() => copyCode(test.code)}>
                        {test.code} <Icon className="ti ti-files" />
                      </button>
                    </td>
                    <td>
                      <button type="button" className="rt-title-link" onClick={() => setEditor({ id: test.id })}>
                        {test.title || '—'}
                      </button>
                      {test.brief ? <div className="quiz-description-cell rt-brief-cell">{test.brief}</div> : null}
                      {test.latexEnabled ? <span className="rt-tag">LaTeX</span> : null}
                    </td>
                    <td>{test.totalQuestions}</td>
                    <td className="rt-nowrap">{test.timed ? formatTimer(test.durationSeconds) : <span className="muted-table-text">Not timed</span>}</td>
                    <td className="rt-nowrap">{schemeLabel(test.scoringScheme)}</td>
                    <td>{test.maximumMarks}</td>
                    <td className="created-cell">{formatDate(test.lastUpdatedOn)}</td>
                    <td className={`center-align actions-column ${activeKebabId === test.id ? 'cell-active-menu' : ''}`}>
                      <div className="kebab-menu-container">
                        <button
                          type="button"
                          className="kebab-button"
                          aria-label={`Actions for ${test.title}`}
                          onClick={(event) => {
                            event.stopPropagation();
                            setActiveKebabId((current) => (current === test.id ? null : test.id));
                          }}
                        >
                          <Icon className="ti ti-more-alt" />
                        </button>
                        <div className={`kebab-dropdown ${activeKebabId === test.id ? 'active' : ''}`}>
                          <button type="button" className="kebab-dropdown-item view-action" onClick={() => { setPreview(test); setActiveKebabId(null); }}>
                            <Icon className="ti ti-control-play" />
                            <span>Preview</span>
                          </button>
                          <button type="button" className="kebab-dropdown-item view-action" onClick={() => { setEditor({ id: test.id }); setActiveKebabId(null); }}>
                            <Icon className={`ti ${canEdit ? 'ti-pencil' : 'ti-eye'}`} />
                            <span>{canEdit ? 'Edit' : 'View'}</span>
                          </button>
                          {canEdit ? (
                            <button type="button" className="kebab-dropdown-item rt-delete-action" onClick={() => removeTest(test)}>
                              <Icon className="ti ti-trash" />
                              <span>Delete</span>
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
              <span>Showing {total === 0 ? 0 : startIndex + 1} to {Math.min(startIndex + pageSize, total)} of {total} entries</span>
              <Select
                className="page-size-select"
                value={pageSize}
                onChange={(event) => { setPageSize(Number(event.target.value)); setCurrentPage(1); }}
              >
                <option value="10">Show 10</option>
                <option value="20">Show 20</option>
                <option value="50">Show 50</option>
                <option value="100">Show 100</option>
              </Select>
            </div>
            <div className="pagination-controls">
              <button type="button" className="pagination-btn" disabled={page === 1} onClick={() => setCurrentPage((c) => Math.max(1, c - 1))}>
                <Icon className="ti ti-angle-left" /> Previous
              </button>
              {getPageNumbers(page, totalPages).map((n) => (
                <button key={n} type="button" className={`pagination-btn ${n === page ? 'active' : ''}`} onClick={() => setCurrentPage(n)}>{n}</button>
              ))}
              <button type="button" className="pagination-btn" disabled={page === totalPages} onClick={() => setCurrentPage((c) => Math.min(totalPages, c + 1))}>
                Next <Icon className="ti ti-angle-right" />
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="empty-state">
          <Icon className="ti ti-timer" />
          <h4>No Recap Tests Found</h4>
          <p>{search.trim() ? 'No recap tests match your search.' : 'No recap tests have been created yet.'}</p>
        </div>
      )}

      {editor ? (
        <RecapTestEditor
          testId={editor.id}
          limits={limits}
          readOnly={!canEdit}
          onClose={() => setEditor(null)}
          onSaved={onSaved}
          showToast={showToast}
        />
      ) : null}

      {preview ? <RecapTestPreview testId={preview.id} onClose={() => setPreview(null)} /> : null}
    </section>
  );
}

// ── Preview ──────────────────────────────────────────────────────────────────

function clock(seconds) {
  const s = Math.max(0, seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// The test as a student would take it: one question at a time, the timer
// running if the test is timed, and a timeline of the questions below
// (right, wrong, or not attempted yet). Nothing is recorded.
function RecapTestPreview({ testId, onClose }) {
  const [test, setTest] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState({});
  const [secondsLeft, setSecondsLeft] = useState(0);
  // null while running; 'done' or 'timeout' once it has ended.
  const [ended, setEnded] = useState(null);
  // When this run started and how long it took (seconds), for the result.
  const startedAtRef = useRef(Date.now());
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setTest(null);
    setLoadError('');
    getRecapTest(testId)
      .then((loaded) => {
        if (cancelled) return;
        setTest(loaded);
        setSecondsLeft(loaded.timed ? Number(loaded.durationSeconds) || 0 : 0);
        startedAtRef.current = Date.now();
      })
      .catch((err) => { if (!cancelled) setLoadError(apiErrorMessage(err, 'Could not load the recap test.')); });
    return () => { cancelled = true; };
  }, [testId, reloadKey]);

  useEffect(() => {
    const onKey = (event) => { if (event.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const timed = !!test?.timed;
  const running = !!test && !ended;

  useEffect(() => {
    if (!timed || !running) return undefined;
    const timer = window.setInterval(() => setSecondsLeft((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [timed, running]);

  function finish(reason) {
    const total = Number(test?.durationSeconds) || 0;
    setElapsed(reason === 'timeout' ? total : Math.max(0, Math.round((Date.now() - startedAtRef.current) / 1000)));
    setEnded(reason);
  }

  useEffect(() => {
    if (timed && running && secondsLeft === 0) finish('timeout');
  }, [timed, running, secondsLeft]); // eslint-disable-line react-hooks/exhaustive-deps

  function restart() {
    startedAtRef.current = Date.now();
    setAnswers({});
    setIndex(0);
    setEnded(null);
    setSecondsLeft(timed ? Number(test.durationSeconds) || 0 : 0);
  }

  const questions = test?.questions || [];
  const question = questions[index];
  const picked = answers[index];
  const stateOf = (i) => (answers[i] == null ? 'pending' : answers[i] === questions[i].answer ? 'right' : 'wrong');
  const isLast = index === questions.length - 1;
  const latex = !!test?.latexEnabled;
  const show = (text) => (latex ? <LatexText text={text} /> : text);

  const right = questions.filter((_, i) => stateOf(i) === 'right').length;
  const wrong = questions.filter((_, i) => stateOf(i) === 'wrong').length;
  const marks = test?.marks || { right: 1, wrong: 0, unattempted: 0 };
  const unattempted = questions.length - right - wrong;
  const score = right * marks.right + wrong * marks.wrong + unattempted * marks.unattempted;

  const timeline = (
    <ol className="rtp-timeline" aria-label="Questions">
      {questions.map((q, i) => {
        const state = stateOf(i);
        const label = `Question ${i + 1}: ${state === 'right' ? 'right' : state === 'wrong' ? 'wrong' : 'not attempted'}`;
        return (
          <li key={q.id ?? i} className="rtp-step">
            <button
              type="button"
              className={`rtp-node is-${state} ${!ended && i === index ? 'is-current' : ''}`}
              aria-label={label}
              aria-current={!ended && i === index ? 'step' : undefined}
              title={label}
              disabled={!!ended}
              onClick={() => setIndex(i)}
            >
              {state === 'right' ? <Icon className="ti ti-check" /> : state === 'wrong' ? <Icon className="ti ti-close" /> : null}
            </button>
          </li>
        );
      })}
    </ol>
  );

  return (
    <div className="legacy-modal-backdrop active" onClick={onClose}>
      <div className="legacy-modal-dialog rtp-dialog" role="dialog" aria-modal="true" aria-labelledby="rtp-title" onClick={(e) => e.stopPropagation()}>
        <div className="legacy-modal-header">
          <h3 id="rtp-title"><Icon className="ti ti-control-play" /> Preview{test ? `: ${test.title}` : ''}</h3>
          <button type="button" className="legacy-modal-close" aria-label="Close" onClick={onClose}><Icon className="ti ti-close" /></button>
        </div>

        <div className="legacy-modal-body rtp-body">
          {!test ? (
            loadError ? (
              <div className="rt-state" role="alert">
                <Icon className="ti ti-alert" />
                <p>{loadError}</p>
                <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setReloadKey((k) => k + 1)}>
                  <Icon className="ti ti-reload" /> Retry
                </button>
              </div>
            ) : <div className="rt-state"><p>Loading recap test…</p></div>
          ) : ended ? (
            <div className="rtp-result">
              <div className={`rtp-result-head ${ended === 'timeout' ? 'is-timeout' : ''}`}>
                <span className="rtp-result-badge"><Icon className={`ti ${ended === 'timeout' ? 'ti-time' : 'ti-check'}`} /></span>
                <div>
                  <h4>{ended === 'timeout' ? 'Time is up' : 'Recap complete'}</h4>
                  <p>{right} of {questions.length} answered correctly</p>
                </div>
              </div>

              <div className="rtp-tiles">
                <div className="rtp-tile is-score">
                  <span className="rtp-tile-label">Score</span>
                  <span className="rtp-tile-value">{score}<small> / {test.maximumMarks}</small></span>
                  <span className="rtp-tile-note">{test.maximumMarks > 0 ? `${Math.max(0, Math.round((score / test.maximumMarks) * 100))}%` : '—'} · scoring {schemeLabel(test.scoringScheme)}</span>
                </div>
                <div className="rtp-tile is-right">
                  <span className="rtp-tile-label"><Icon className="ti ti-check" /> Right</span>
                  <span className="rtp-tile-value">{right}</span>
                  <span className="rtp-tile-note">{right * marks.right > 0 ? '+' : ''}{right * marks.right} marks</span>
                </div>
                <div className="rtp-tile is-wrong">
                  <span className="rtp-tile-label"><Icon className="ti ti-close" /> Wrong</span>
                  <span className="rtp-tile-value">{wrong}</span>
                  <span className="rtp-tile-note">{wrong * marks.wrong < 0 ? '−' : ''}{Math.abs(wrong * marks.wrong)} marks</span>
                </div>
                <div className="rtp-tile">
                  <span className="rtp-tile-label">Not attempted</span>
                  <span className="rtp-tile-value">{unattempted}</span>
                  <span className="rtp-tile-note">{unattempted * marks.unattempted} marks</span>
                </div>
                <div className="rtp-tile">
                  <span className="rtp-tile-label"><Icon className="ti ti-time" /> Time taken</span>
                  <span className="rtp-tile-value">{clock(elapsed)}</span>
                  <span className="rtp-tile-note">{timed ? `of ${clock(Number(test.durationSeconds) || 0)}` : 'Not timed'}</span>
                </div>
              </div>

              <p className="rt-hint">This is a preview: nothing was recorded.</p>
            </div>
          ) : question ? (
            <>
              <div className="rtp-meta">
                <span className="rtp-progress">Question {index + 1} of {questions.length}</span>
                {timed ? (
                  <span className={`rtp-timer ${secondsLeft <= 10 ? 'is-low' : ''}`} role="timer" aria-label="Time left">
                    <Icon className="ti ti-time" /> {clock(secondsLeft)}
                  </span>
                ) : <span className="rt-hint">Not timed</span>}
              </div>

              <div className="rtp-question">
                {question.type === 'image'
                  ? <img className="rtp-image" src={question.imageUrl} alt={`Question ${index + 1}`} />
                  : <div className="rtp-question-text">{show(question.text)}</div>}
              </div>

              <div className="rtp-options" role="radiogroup" aria-label="Options">
                {question.options.map((option) => {
                  const isPicked = picked === option.key;
                  const isAnswer = question.answer === option.key;
                  const tone = picked == null ? '' : isAnswer ? 'is-right' : isPicked ? 'is-wrong' : 'is-dim';
                  return (
                    <button
                      key={option.key}
                      type="button"
                      role="radio"
                      aria-checked={isPicked}
                      className={`rtp-option ${tone}`}
                      disabled={picked != null}
                      onClick={() => setAnswers((current) => ({ ...current, [index]: option.key }))}
                    >
                      <span className="rtp-option-key">{option.key}</span>
                      <span className="rtp-option-text">{show(option.text)}</span>
                      {picked != null && isAnswer ? <Icon className="ti ti-check" /> : null}
                      {picked != null && isPicked && !isAnswer ? <Icon className="ti ti-close" /> : null}
                    </button>
                  );
                })}
              </div>
            </>
          ) : (
            <div className="rt-state"><p>This recap test has no questions.</p></div>
          )}

          {test && questions.length ? timeline : null}
        </div>

        <div className="legacy-modal-footer">
          {test && ended ? (
            <>
              <button type="button" className="legacy-btn legacy-btn-default" onClick={restart}><Icon className="ti ti-reload" /> Run again</button>
              <button type="button" className="legacy-btn legacy-btn-success" onClick={onClose}>Close</button>
            </>
          ) : test && question ? (
            <>
              <button type="button" className="legacy-btn legacy-btn-default" disabled={index === 0} onClick={() => setIndex((i) => i - 1)}>Previous</button>
              <button type="button" className="legacy-btn legacy-btn-success" onClick={() => (isLast ? finish('done') : setIndex((i) => i + 1))}>
                {isLast ? 'Finish' : picked == null ? 'Skip' : 'Next'} {isLast ? null : <Icon className="ti ti-angle-right" />}
              </button>
            </>
          ) : (
            <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose}>Close</button>
          )}
        </div>
      </div>
    </div>
  );
}

// ── Editor ───────────────────────────────────────────────────────────────────

let nextUid = 0;
const uid = () => { nextUid += 1; return `q${nextUid}`; };

function blankQuestion() {
  return { uid: uid(), type: 'text', text: '', imageUrl: '', options: [{ text: '' }, { text: '' }, { text: '' }, { text: '' }], answer: '' };
}

function blankForm() {
  return {
    title: '', brief: '', timed: false, minutes: 1, seconds: 0,
    scoringScheme: 'plus4_minus1', latexEnabled: false, questions: [blankQuestion()],
  };
}

function formFromTest(test) {
  const duration = test.timed ? Number(test.durationSeconds) || 0 : 60;
  return {
    title: test.title || '',
    brief: test.brief || '',
    timed: !!test.timed,
    minutes: Math.floor(duration / 60),
    seconds: duration % 60,
    scoringScheme: test.scoringScheme || 'plus4_minus1',
    latexEnabled: !!test.latexEnabled,
    questions: (test.questions || []).map((q) => ({
      uid: uid(),
      type: q.type === 'image' ? 'image' : 'text',
      text: q.text || '',
      imageUrl: q.imageUrl || '',
      options: (q.options || []).map((o) => ({ text: o.text || '' })),
      answer: q.answer || '',
    })),
  };
}

// The same checks the API makes, keyed the way it keys its field errors.
function validate(form, limits) {
  const errors = {};
  if (!form.title.trim()) errors.title = 'Give the test a title.';
  if (form.timed) {
    const duration = form.minutes * 60 + form.seconds;
    if (duration < limits.durationStep) errors.durationSeconds = `Set a timer of at least ${limits.durationStep} seconds.`;
    else if (duration > limits.maxDuration) errors.durationSeconds = `The timer can be at most ${formatTimer(limits.maxDuration)}.`;
  }
  if (form.questions.length === 0) errors.questions = 'Add at least one question.';
  form.questions.forEach((q, i) => {
    const n = i + 1;
    if (q.uploading) errors[`questions.${i}.imageUrl`] = `Question ${n}: wait for the image to finish uploading.`;
    else if (q.type === 'image' && !q.imageUrl) errors[`questions.${i}.imageUrl`] = `Question ${n}: upload its image.`;
    if (q.type === 'text' && !q.text.trim()) errors[`questions.${i}.text`] = `Question ${n}: type the question.`;
    if (q.type === 'text') {
      const blank = q.options.findIndex((o) => !o.text.trim());
      if (blank !== -1) errors[`questions.${i}.options.${blank}.text`] = `Question ${n}: type option ${OPTION_KEYS[blank]}.`;
    }
    if (!OPTION_KEYS.slice(0, q.options.length).includes(q.answer)) {
      errors[`questions.${i}.answer`] = `Question ${n}: mark one of its options as the right answer.`;
    }
  });
  return errors;
}

function questionError(errors, index) {
  const prefix = `questions.${index}.`;
  const key = Object.keys(errors).find((k) => k.startsWith(prefix));
  return key ? errors[key] : '';
}

function RecapTestEditor({ testId, limits, readOnly, onClose, onSaved, showToast }) {
  const isNew = testId == null;
  const [form, setForm] = useState(isNew ? blankForm : null);
  const [code, setCode] = useState('');
  const [loadError, setLoadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const dirtyRef = useRef(false);
  const listEndRef = useRef(null);

  useEffect(() => {
    if (isNew) return undefined;
    let cancelled = false;
    setLoadError('');
    getRecapTest(testId)
      .then((test) => {
        if (cancelled) return;
        setCode(test.code);
        setForm(formFromTest(test));
      })
      .catch((err) => { if (!cancelled) setLoadError(apiErrorMessage(err, 'Could not load the recap test.')); });
    return () => { cancelled = true; };
  }, [testId, isNew, reloadKey]);

  const requestClose = useCallback(async () => {
    if (saving) return;
    if (dirtyRef.current && !readOnly) {
      const ok = await confirmDialog({ title: 'Discard changes', message: 'Close without saving this recap test?', confirmLabel: 'Discard', danger: true });
      if (!ok) return;
    }
    onClose();
  }, [saving, readOnly, onClose]);

  useEffect(() => {
    const onKey = (event) => { if (event.key === 'Escape') requestClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [requestClose]);

  function patch(changes) {
    dirtyRef.current = true;
    setErrors((current) => (Object.keys(current).length ? {} : current));
    setForm((current) => ({ ...current, ...changes }));
  }

  function patchQuestion(questionUid, change) {
    dirtyRef.current = true;
    setErrors((current) => (Object.keys(current).length ? {} : current));
    setForm((current) => ({
      ...current,
      questions: current.questions.map((q) => (q.uid === questionUid ? { ...q, ...(typeof change === 'function' ? change(q) : change) } : q)),
    }));
  }

  function addQuestion() {
    dirtyRef.current = true;
    setForm((current) => ({ ...current, questions: [...current.questions, blankQuestion()] }));
    window.setTimeout(() => listEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }), 50);
  }

  function removeQuestion(questionUid) {
    dirtyRef.current = true;
    setErrors({});
    setForm((current) => ({ ...current, questions: current.questions.filter((q) => q.uid !== questionUid) }));
  }

  function moveQuestion(index, delta) {
    dirtyRef.current = true;
    setErrors({});
    setForm((current) => {
      const questions = [...current.questions];
      const target = index + delta;
      if (target < 0 || target >= questions.length) return current;
      [questions[index], questions[target]] = [questions[target], questions[index]];
      return { ...current, questions };
    });
  }

  async function pickImage(questionUid, file) {
    if (!file) return;
    if (!IMAGE_ACCEPT.split(',').includes(file.type)) {
      showToast('error', 'Unsupported image', 'Use a JPEG, PNG, WebP or GIF image.');
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      showToast('error', 'Image too large', 'The image must be 2 MB or smaller.');
      return;
    }
    patchQuestion(questionUid, { uploading: true });
    try {
      const imageUrl = await uploadRecapTestImage(file);
      patchQuestion(questionUid, { imageUrl, uploading: false });
    } catch (err) {
      patchQuestion(questionUid, { uploading: false });
      showToast('error', 'Could not upload the image', apiErrorMessage(err));
    }
  }

  async function submit(event) {
    event.preventDefault();
    if (readOnly || saving || !form) return;
    const found = validate(form, limits);
    setErrors(found);
    const first = Object.values(found)[0];
    if (first) {
      showToast('error', 'Check the recap test', first);
      return;
    }
    setSaving(true);
    try {
      const saved = await saveRecapTest({
        ...(isNew ? {} : { id: testId }),
        title: form.title.trim(),
        brief: form.brief.trim(),
        timed: form.timed,
        durationSeconds: form.timed ? form.minutes * 60 + form.seconds : 0,
        scoringScheme: form.scoringScheme,
        latexEnabled: form.latexEnabled,
        questions: form.questions.map((q) => ({
          type: q.type,
          text: q.type === 'text' ? q.text.trim() : '',
          imageUrl: q.type === 'image' ? q.imageUrl : null,
          options: q.options.map((o) => ({ text: o.text.trim() })),
          answer: q.answer,
        })),
      });
      dirtyRef.current = false;
      onSaved(saved, isNew);
    } catch (err) {
      setErrors(apiFieldErrors(err));
      showToast('error', 'Could not save', apiError(err).message);
    } finally {
      setSaving(false);
    }
  }

  const scheme = SCORING_SCHEMES.find((s) => s.id === form?.scoringScheme) || SCORING_SCHEMES[0];
  const questionCount = form?.questions.length || 0;
  const atLimit = questionCount >= limits.maxQuestions;
  const maxMinutes = Math.floor(limits.maxDuration / 60);
  const title = readOnly ? 'Recap Test' : isNew ? 'New Recap Test' : 'Edit Recap Test';

  return (
    <div className="legacy-modal-backdrop active is-drawer drawer-wide" onClick={requestClose}>
      <div className="legacy-modal-dialog legacy-large" role="dialog" aria-modal="true" aria-labelledby="rt-editor-title" onClick={(e) => e.stopPropagation()}>
        <div className="legacy-modal-header">
          <h3 id="rt-editor-title">
            <Icon className="ti ti-timer" /> {title}
            {code ? <span className="rt-code rt-code-static">{code}</span> : null}
          </h3>
          <button type="button" className="legacy-modal-close" aria-label="Close" onClick={requestClose} disabled={saving}>
            <Icon className="ti ti-close" />
          </button>
        </div>

        {!form ? (
          <div className="legacy-modal-body">
            {loadError ? (
              <div className="rt-state" role="alert">
                <Icon className="ti ti-alert" />
                <p>{loadError}</p>
                <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setReloadKey((k) => k + 1)}>
                  <Icon className="ti ti-reload" /> Retry
                </button>
              </div>
            ) : (
              <div className="rt-state"><p>Loading recap test…</p></div>
            )}
          </div>
        ) : (
          <form className="form-modal rt-form" onSubmit={submit} noValidate>
            <div className="legacy-modal-body">
              <fieldset className="rt-fieldset" disabled={readOnly || saving}>
                <div className="rt-field">
                  <label htmlFor="rt-title">Title</label>
                  <input id="rt-title" value={form.title} maxLength={MAX_TITLE} onChange={(e) => patch({ title: e.target.value })} aria-invalid={!!errors.title} />
                  {errors.title ? <span className="rt-error">{errors.title}</span> : null}
                </div>

                <div className="rt-field">
                  <label htmlFor="rt-brief">Brief <span className="rt-optional">(optional)</span></label>
                  <textarea id="rt-brief" rows={2} value={form.brief} maxLength={MAX_BRIEF} onChange={(e) => patch({ brief: e.target.value })} />
                  {errors.brief ? <span className="rt-error">{errors.brief}</span> : null}
                </div>

                <div className="rt-settings">
                  <div className="rt-field">
                    <span className="rt-label" id="rt-scoring-label">Scoring <span className="rt-optional">(right / wrong / unattempted)</span></span>
                    <div className="rt-segments" role="radiogroup" aria-labelledby="rt-scoring-label">
                      {SCORING_SCHEMES.map((s) => (
                        <label key={s.id} className={`rt-segment ${form.scoringScheme === s.id ? 'is-on' : ''}`}>
                          <input type="radio" name="rt-scoring" checked={form.scoringScheme === s.id} onChange={() => patch({ scoringScheme: s.id })} />
                          {s.label}
                        </label>
                      ))}
                    </div>
                  </div>

                  <div className="rt-field">
                    <label className="rt-check">
                      <input type="checkbox" checked={form.timed} onChange={(e) => patch({ timed: e.target.checked })} />
                      Timed
                    </label>
                    {form.timed ? (
                      <div className="rt-timer">
                        <Select aria-label="Timer minutes" style={{ width: '100%', minWidth: 0 }} value={form.minutes} disabled={readOnly || saving} onChange={(e) => patch({ minutes: Number(e.target.value) })}>
                          {Array.from({ length: maxMinutes + 1 }, (_, m) => <option key={m} value={m}>{m} min</option>)}
                        </Select>
                        <Select aria-label="Timer seconds" style={{ width: '100%', minWidth: 0 }} value={form.seconds} disabled={readOnly || saving} onChange={(e) => patch({ seconds: Number(e.target.value) })}>
                          {Array.from({ length: 60 / limits.durationStep }, (_, i) => i * limits.durationStep).map((s) => <option key={s} value={s}>{s} sec</option>)}
                        </Select>
                      </div>
                    ) : (
                      <span className="rt-hint">Students can take as long as they need.</span>
                    )}
                    {errors.durationSeconds ? <span className="rt-error">{errors.durationSeconds}</span> : null}
                  </div>

                  <div className="rt-field">
                    <label className="rt-check">
                      <input type="checkbox" checked={form.latexEnabled} onChange={(e) => patch({ latexEnabled: e.target.checked })} />
                      Enable LaTeX
                    </label>
                    <span className="rt-hint">
                      {form.latexEnabled ? 'Write maths between $…$, or $$…$$ for a line of its own.' : 'Questions and options are shown as typed.'}
                    </span>
                  </div>
                </div>

                <div className="rt-questions-head">
                  <h4>Questions <span className="rt-count">{questionCount} of {limits.maxQuestions}</span></h4>
                  <span className="rt-hint">Maximum marks: {questionCount * scheme.marks.right}</span>
                </div>
                {errors.questions ? <span className="rt-error">{errors.questions}</span> : null}

                <div className="rt-questions">
                  {form.questions.map((q, index) => (
                    <QuestionCard
                      key={q.uid}
                      question={q}
                      index={index}
                      count={questionCount}
                      limits={limits}
                      latex={form.latexEnabled}
                      error={questionError(errors, index)}
                      readOnly={readOnly}
                      onChange={(change) => patchQuestion(q.uid, change)}
                      onRemove={() => removeQuestion(q.uid)}
                      onMove={(delta) => moveQuestion(index, delta)}
                      onPickImage={(file) => pickImage(q.uid, file)}
                    />
                  ))}
                  <div ref={listEndRef} />
                </div>

                {!readOnly ? (
                  <button type="button" className="rt-add-question" onClick={addQuestion} disabled={atLimit}>
                    <Icon className="ti ti-plus" /> {atLimit ? `A recap test holds at most ${limits.maxQuestions} questions` : 'Add question'}
                  </button>
                ) : null}
              </fieldset>
            </div>
            <div className="legacy-modal-footer">
              <button type="button" className="legacy-btn legacy-btn-default" onClick={requestClose} disabled={saving}>{readOnly ? 'Close' : 'Cancel'}</button>
              {!readOnly ? (
                <button type="submit" className="legacy-btn legacy-btn-success" disabled={saving}>
                  {saving ? 'Saving…' : isNew ? 'Create Recap Test' : 'Save Changes'}
                </button>
              ) : null}
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

function QuestionCard({ question: q, index, count, limits, latex, error, readOnly, onChange, onRemove, onMove, onPickImage }) {
  const fileRef = useRef(null);
  const name = `rt-answer-${q.uid}`;
  const isImage = q.type === 'image';

  function setOption(position, text) {
    onChange((current) => ({ options: current.options.map((o, i) => (i === position ? { text } : o)) }));
  }

  function removeOption(position) {
    onChange((current) => {
      const options = current.options.filter((_, i) => i !== position);
      const answerAt = OPTION_KEYS.indexOf(current.answer);
      // Options are lettered by position, so the right answer follows its option.
      const answer = answerAt === position ? '' : answerAt > position ? OPTION_KEYS[answerAt - 1] : current.answer;
      return { options, answer };
    });
  }

  return (
    <div className={`rt-question ${error ? 'has-error' : ''}`}>
      <div className="rt-question-head">
        <span className="rt-question-number">Q{index + 1}</span>
        <div className="rt-segments rt-segments-small" role="radiogroup" aria-label={`Question ${index + 1} type`}>
          {[['text', 'Text'], ['image', 'Image']].map(([type, label]) => (
            <label key={type} className={`rt-segment ${q.type === type ? 'is-on' : ''}`}>
              <input type="radio" name={`rt-type-${q.uid}`} checked={q.type === type} onChange={() => onChange({ type })} />
              {label}
            </label>
          ))}
        </div>
        {!readOnly ? (
          <div className="rt-question-tools">
            <button type="button" className="rt-icon-button" aria-label={`Move question ${index + 1} up`} title="Move up" disabled={index === 0} onClick={() => onMove(-1)}>
              <Icon className="ti ti-arrow-up" />
            </button>
            <button type="button" className="rt-icon-button" aria-label={`Move question ${index + 1} down`} title="Move down" disabled={index === count - 1} onClick={() => onMove(1)}>
              <Icon className="ti ti-arrow-down" />
            </button>
            <button type="button" className="rt-icon-button rt-danger" aria-label={`Remove question ${index + 1}`} title="Remove question" disabled={count <= 1} onClick={onRemove}>
              <Icon className="ti ti-trash" />
            </button>
          </div>
        ) : null}
      </div>

      {isImage ? (
        <div className="rt-image-row">
          {q.imageUrl ? <img className="rt-image" src={q.imageUrl} alt={`Question ${index + 1}`} /> : null}
          {!readOnly ? (
            <div className="rt-image-actions">
              <button type="button" className="legacy-btn legacy-btn-default" disabled={q.uploading} onClick={() => fileRef.current?.click()}>
                <Icon className="ti ti-upload" /> {q.uploading ? 'Uploading…' : q.imageUrl ? 'Replace image' : 'Upload image'}
              </button>
              <span className="rt-hint">JPEG, PNG, WebP or GIF, up to 2 MB.</span>
              <input
                ref={fileRef}
                type="file"
                accept={IMAGE_ACCEPT}
                className="rt-file-input"
                onChange={(e) => { onPickImage(e.target.files?.[0]); e.target.value = ''; }}
              />
            </div>
          ) : null}
        </div>
      ) : (
        <>
          <textarea
            className="rt-question-text"
            rows={2}
            aria-label={`Question ${index + 1} text`}
            placeholder="Type the question"
            value={q.text}
            maxLength={MAX_QUESTION_TEXT}
            onChange={(e) => onChange({ text: e.target.value })}
          />
          {latex && hasLatex(q.text) ? <div className="rt-preview"><LatexText text={q.text} /></div> : null}
        </>
      )}

      <div className="rt-options">
        <span className="rt-options-label">Options <span className="rt-optional">— select the right answer</span></span>
        {q.options.map((option, position) => {
          const key = OPTION_KEYS[position];
          return (
            <div key={key} className={`rt-option ${q.answer === key ? 'is-right' : ''}`}>
              <label className="rt-option-pick" title={`Mark ${key} as the right answer`}>
                <input type="radio" name={name} checked={q.answer === key} onChange={() => onChange({ answer: key })} aria-label={`Option ${key} is the right answer`} />
                <span className="rt-option-key">{key}</span>
              </label>
              <div className="rt-option-body">
                <input
                  type="text"
                  aria-label={`Question ${index + 1} option ${key}`}
                  placeholder={isImage ? `Option ${key} (optional if the image shows it)` : `Option ${key}`}
                  value={option.text}
                  maxLength={MAX_OPTION_TEXT}
                  onChange={(e) => setOption(position, e.target.value)}
                />
                {latex && hasLatex(option.text) ? <div className="rt-preview rt-preview-small"><LatexText text={option.text} /></div> : null}
              </div>
              {!readOnly ? (
                <button
                  type="button"
                  className="rt-icon-button"
                  aria-label={`Remove option ${key}`}
                  title={q.options.length <= limits.minOptions ? `A question needs at least ${limits.minOptions} options` : 'Remove option'}
                  disabled={q.options.length <= limits.minOptions}
                  onClick={() => removeOption(position)}
                >
                  <Icon className="ti ti-close" />
                </button>
              ) : null}
            </div>
          );
        })}
        {!readOnly && q.options.length < limits.maxOptions ? (
          <button type="button" className="rt-link" onClick={() => onChange((current) => ({ options: [...current.options, { text: '' }] }))}>
            <Icon className="ti ti-plus" /> Add option {OPTION_KEYS[q.options.length]}
          </button>
        ) : null}
      </div>

      {error ? <span className="rt-error">{error}</span> : null}
    </div>
  );
}
