import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ToastRegion from '../components/ToastRegion';
import FilterDropdown from '../components/FilterDropdown';
import {
  CHAPTERS_BY_SUBJECT, SUBJECTS, getQuestion, getQuestionBankSummary, listAllQuestions,
  questionBankError, resetQuestionChallenge, setQuestionVerified, updateQuestionDetails,
} from '../lib/questionBankApi';
import {
  EARLIEST_PYQ_YEAR, PYQ_TYPES, detailProblems, filterQuestions, normaliseAnswer, sortQuestions,
  subjectOfChapterCode, takesOneOption,
} from '../lib/questionBankModel';
import Icon from '../components/Icon';
import Select from '../components/Select';

// What stops a field from saving, under the field.
function FieldError({ message }) {
  if (!message) return null;
  return <div role="alert" style={{ color: '#b91c1c', fontSize: 12, marginTop: 4 }}>{message}</div>;
}

function getPYQLabel(q) {
  if (q.pyqType && Number(q.pyqYear) > 0) return `${q.pyqType} ${q.pyqYear}`;
  if (q.pyqType) return q.pyqType;
  return '—';
}

function levelClass(level) {
  if (level === 'Easy') return 'active';
  if (level === 'Medium') return 'pending';
  return 'inactive';
}

// Loads one question in full (read-single: both images, answer, timings).
function useQuestionDetail(id) {
  const [state, setState] = useState({ detail: null, loading: true, error: '' });
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setState({ detail: null, loading: true, error: '' });
    getQuestion(id)
      .then((detail) => { if (!cancelled) setState({ detail, loading: false, error: '' }); })
      .catch((err) => { if (!cancelled) setState({ detail: null, loading: false, error: questionBankError(err).message }); });
    return () => { cancelled = true; };
  }, [id, reloadKey]);

  return { ...state, retry: () => setReloadKey((key) => key + 1) };
}

function DetailStatus({ loading, error, onRetry }) {
  if (loading) return <div className="qb-empty-cell">Loading question…</div>;
  if (!error) return null;
  return (
    <div className="empty-state">
      <Icon className="ti ti-alert" />
      <h4>Could not load the question</h4>
      <p>{error}</p>
      <button type="button" className="page-action-button" style={{ marginTop: 16 }} onClick={onRetry}>
        <Icon className="ti ti-reload" /> Retry
      </button>
    </div>
  );
}

// ─── KebabMenu ────────────────────────────────────────────────────────────────
function KebabMenu({ question, onView, onEdit, onToggleVerify, onResetChallenge }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    function handler(e) {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    }
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  return (
    <div className="kebab-menu-container" ref={ref}>
      <button
        type="button"
        className="kebab-button"
        onClick={(e) => { e.stopPropagation(); setOpen((v) => !v); }}
      >
        <Icon className="ti ti-more-alt" />
      </button>
      {open && (
        <div className="kebab-dropdown active">
          <button
            type="button"
            className="kebab-dropdown-item"
            onClick={() => { setOpen(false); onView(); }}
          >
            <Icon className="ti ti-eye" /> View Details
          </button>
          <button
            type="button"
            className="kebab-dropdown-item"
            onClick={() => { setOpen(false); onEdit(); }}
          >
            <Icon className="ti ti-pencil" /> Edit Question
          </button>
          <button
            type="button"
            className="kebab-dropdown-item"
            onClick={() => { setOpen(false); onToggleVerify(); }}
          >
            <Icon className={`ti ${question.verified ? 'ti-close' : 'ti-check'}`} /> {question.verified ? 'Unverify' : 'Mark Verified'}
          </button>
          {question.challenged && (
            <button
              type="button"
              className="kebab-dropdown-item qb-challenge-remove"
              onClick={() => { setOpen(false); onResetChallenge(); }}
            >
              <Icon className="ti ti-alert" /> Remove Challenge
            </button>
          )}
        </div>
      )}
    </div>
  );
}

// ─── View Modal ───────────────────────────────────────────────────────────────
function ViewModal({ question, onClose, onEdit }) {
  const { detail, loading, error, retry } = useQuestionDetail(question.id);

  return (
    <div className="crispr-modal-backdrop active" onClick={onClose}>
      <div className="crispr-modal-dialog" style={{ maxWidth: 600 }} onClick={(e) => e.stopPropagation()}>
        <div className="crispr-modal-header">
          <h3><Icon className="ti ti-help-alt" /> {question.displayKey}</h3>
          <button type="button" className="crispr-modal-close" onClick={onClose}>
            <Icon className="ti ti-close" />
          </button>
        </div>
        <div className="crispr-modal-body" style={{ padding: 24 }}>
          <div className="qb-view-flags">
            {question.verified && (
              <span className="qb-flag verified"><Icon className="ti ti-check" /> Verified</span>
            )}
            {question.hasSolution && (
              <span className="qb-flag solution"><Icon className="ti ti-book" /> Solution Added</span>
            )}
            {question.challenged && (
              <span className="qb-flag challenged"><Icon className="ti ti-alert" /> Challenged</span>
            )}
          </div>
          <DetailStatus loading={loading} error={error} onRetry={retry} />
          {detail && (
            <>
              {detail.url ? (
                <img src={detail.url} alt={`Question ${question.id}`} style={{ maxWidth: '100%', border: '1px solid #dee2e6', borderRadius: 6, marginBottom: 16 }} />
              ) : null}
              <table className="qb-detail-table">
                <tbody>
                  <tr><td>Subject</td><td>{detail.subject ? <span className="crispr-badge">{detail.subject}</span> : '—'}</td></tr>
                  <tr><td>Chapter</td><td>{detail.chapter || '—'}</td></tr>
                  <tr>
                    <td>Level</td>
                    <td>
                      {detail.level ? <span className={`crispr-status ${levelClass(detail.level)}`}>{detail.level}</span> : '—'}
                    </td>
                  </tr>
                  <tr><td>Answer</td><td><strong>{detail.answer || '—'}</strong></td></tr>
                  {detail.pyqType && (
                    <tr><td>PYQ</td><td><span className="qb-pyq-label">{getPYQLabel(detail)}</span></td></tr>
                  )}
                  {Number(detail.averageTimeTaken) > 0 && (
                    <tr><td>Avg Time</td><td>{(Number(detail.averageTimeTaken) / 60).toFixed(1)} min</td></tr>
                  )}
                  {detail.solutionStorePath && (
                    <tr>
                      <td>Solution File</td>
                      <td className="qb-solution-text">{detail.solutionStorePath}</td>
                    </tr>
                  )}
                  {detail.solutionURL && (
                    <tr>
                      <td>Solution</td>
                      <td><img src={detail.solutionURL} alt="Solution" style={{ maxWidth: '100%', border: '1px solid #dee2e6', borderRadius: 6 }} /></td>
                    </tr>
                  )}
                </tbody>
              </table>
            </>
          )}
        </div>
        <div className="crispr-modal-footer">
          <button type="button" className="btn-modal-cancel" onClick={onClose}>Close</button>
          <button type="button" className="btn-modal-primary" onClick={() => { onClose(); onEdit(); }}>
            <Icon className="ti ti-pencil" /> Edit
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Edit Modal ───────────────────────────────────────────────────────────────
// update-question-details writes every field, so the form starts from the
// question as stored (read-single) and sends all of them back.
function EditModal({ question, onClose, onSaved, onError }) {
  const { detail, loading, error, retry } = useQuestionDetail(question.id);
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  // { field: message }: what the form found on Save, or what the server refused.
  const [problems, setProblems] = useState({});
  // A ref, not state: two clicks in the same tick must not send two saves.
  const savingRef = useRef(false);

  useEffect(() => {
    setProblems({});
    if (!detail) { setForm(null); return; }
    setForm({
      level: detail.level || '',
      chapterCode: detail.chapterCode || '',
      pyqType: detail.pyqType || '',
      pyqYear: Number(detail.pyqYear) > 0 ? String(detail.pyqYear) : '',
      averageTime: Number(detail.averageTimeTaken) > 0 ? String(detail.averageTimeTaken) : '',
      answer: detail.answer || '',
      solutionPath: detail.solutionStorePath || '',
    });
  }, [detail]);

  const subject = detail?.subject || question.subject;
  // A question filed under no subject may take a chapter of any subject.
  const groups = subject ? (CHAPTERS_BY_SUBJECT[subject] || []) : Object.values(CHAPTERS_BY_SUBJECT).flat();
  const allChapters = groups.flatMap((g) => g.items);
  const oneOption = takesOneOption(detail?.questionType, detail?.answerType);
  const thisYear = new Date().getFullYear();

  // Change a field; its message goes once it is touched again.
  function setField(name, value, problemKey = name) {
    setForm((f) => ({ ...f, [name]: value }));
    setProblems((cur) => { if (!cur[problemKey]) return cur; const next = { ...cur }; delete next[problemKey]; return next; });
  }

  async function handleSave() {
    if (!form || savingRef.current) return;
    const found = detailProblems(form, { ...detail, subject }, thisYear);
    setProblems(found);
    if (Object.keys(found).length > 0) return;

    const answer = normaliseAnswer(detail.questionType, form.answer);
    savingRef.current = true;
    setSaving(true);
    try {
      await updateQuestionDetails(question.id, {
        answer,
        pyqType: form.pyqType,
        pyqYear: form.pyqYear ? Number(form.pyqYear) : 0,
        chapter: form.chapterCode,
        level: form.level,
        solutionPath: form.solutionPath.trim(),
        averageTime: form.averageTime ? Number(form.averageTime) : 0,
        verified: Boolean(detail.verified),
      });
      onSaved({
        id: question.id,
        level: form.level,
        subject: subject || subjectOfChapterCode(form.chapterCode),
        chapter: allChapters.find((c) => c.code === form.chapterCode)?.label || '',
        pyqType: form.pyqType,
        pyqYear: form.pyqYear ? Number(form.pyqYear) : 0,
        hasSolution: Boolean(detail.solutionURL) || Boolean(form.solutionPath.trim()),
      });
    } catch (err) {
      const failure = questionBankError(err);
      // The server's messages per field go under the fields (its names are the form's).
      const fields = Object.fromEntries(Object.entries(failure.fields || {}).map(([name, messages]) => [name, Array.isArray(messages) ? messages[0] : String(messages)]));
      setProblems(fields);
      onError(Object.keys(fields).length > 0 ? 'Check the highlighted fields and save again.' : failure.message);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  const avgTimePresets = [30, 60, 90, 120, 150, 180, 240, 300, 360];

  return (
    <div className="crispr-modal-backdrop active" onClick={onClose}>
      <div className="crispr-modal-dialog" style={{ maxWidth: 700 }} onClick={(e) => e.stopPropagation()}>
        <div className="crispr-modal-header">
          <h3><Icon className="ti ti-pencil" /> Editing Question #{question.id}</h3>
          <button type="button" className="crispr-modal-close" onClick={onClose}>
            <Icon className="ti ti-close" />
          </button>
        </div>
        <div className="crispr-modal-body" style={{ padding: 24 }}>
          <DetailStatus loading={loading} error={error} onRetry={retry} />
          {form && (
            <>
              {detail.url ? (
                <img src={detail.url} alt={`Question ${question.id}`} style={{ maxWidth: '100%', border: '1px solid #dee2e6', borderRadius: 6, marginBottom: 16 }} />
              ) : null}

              {/* Level */}
              <div className="qb-form-group">
                <label>Level of Question</label>
                <div className="qb-level-buttons">
                  {['Easy', 'Medium', 'Hard'].map((lvl) => (
                    <button
                      key={lvl}
                      type="button"
                      className={`qb-level-btn ${lvl.toLowerCase()}${form.level === lvl ? ' selected' : ''}`}
                      onClick={() => setField('level', lvl)}
                    >
                      {lvl}
                    </button>
                  ))}
                </div>
                <FieldError message={problems.level} />
              </div>

              {/* Answer: one of the options for a multiple-choice question, typed for any other kind. */}
              <div className="qb-form-group">
                <label>Correct Answer</label>
                {oneOption ? (
                  <>
                    <div className="qb-answer-buttons">
                      {['A', 'B', 'C', 'D'].map((opt) => (
                        <button
                          key={opt}
                          type="button"
                          className={`qb-answer-btn${form.answer === opt ? ' selected' : ''}`}
                          onClick={() => setField('answer', opt)}
                        >
                          Option {opt}
                        </button>
                      ))}
                    </div>
                    {form.answer && !['A', 'B', 'C', 'D'].includes(form.answer) && (
                      <div style={{ fontSize: 12, color: '#6c757d', marginTop: 6 }}>Stored now: “{form.answer}”, which is not one of the options. Choose the correct option.</div>
                    )}
                    {form.answer && !detail.verified && (
                      <div className="qb-year-presets">
                        <span className="qb-preset" onClick={() => setField('answer', '')}>No answer yet</span>
                      </div>
                    )}
                  </>
                ) : (
                  <input
                    type="text"
                    className="qb-input"
                    value={form.answer}
                    maxLength={20}
                    placeholder={detail.questionType && detail.questionType !== 'MCQ' ? 'The answer, as a number' : 'The correct options, e.g. AC'}
                    onChange={(e) => setField('answer', e.target.value)}
                  />
                )}
                <FieldError message={problems.answer} />
              </div>

              <div className="qb-form-row">
                {/* PYQ Type */}
                <div className="qb-form-group">
                  <label>Previous Year Question</label>
                  <Select
                    className="qb-select"
                    value={form.pyqType}
                    onChange={(e) => { setField('pyqType', e.target.value); setProblems((cur) => ({ ...cur, pyqYear: undefined })); }}
                  >
                    <option value="">None</option>
                    {PYQ_TYPES.map((t) => (
                      <option key={t} value={t}>{t}</option>
                    ))}
                  </Select>
                  <div className="qb-year-presets">
                    <span className="qb-preset" onClick={() => { setForm((f) => ({ ...f, pyqType: '', pyqYear: '' })); setProblems((cur) => ({ ...cur, pyqType: undefined, pyqYear: undefined })); }}>None</span>
                  </div>
                  <FieldError message={problems.pyqType} />
                </div>

                {/* PYQ Year */}
                <div className="qb-form-group">
                  <label>Year Asked</label>
                  <input
                    type="text"
                    className="qb-input"
                    value={form.pyqYear}
                    maxLength={4}
                    inputMode="numeric"
                    placeholder={`${EARLIEST_PYQ_YEAR} to ${thisYear}`}
                    onChange={(e) => setField('pyqYear', e.target.value.replace(/\D/g, ''))}
                  />
                  <FieldError message={problems.pyqYear} />
                </div>
              </div>

              <div className="qb-form-row">
                {/* Chapter */}
                <div className="qb-form-group">
                  <label>Chapter{subject ? ` (${subject})` : ''}</label>
                  <Select
                    className="qb-select"
                    value={form.chapterCode}
                    onChange={(e) => setField('chapterCode', e.target.value, 'chapter')}
                  >
                    <option value="">Select chapter</option>
                    {groups.map((g) => (
                      <optgroup key={g.group} label={g.group}>
                        {g.items.map((c) => (
                          <option key={c.code} value={c.code}>{c.label}</option>
                        ))}
                      </optgroup>
                    ))}
                  </Select>
                  <FieldError message={problems.chapter} />
                </div>

                {/* Avg Time */}
                <div className="qb-form-group">
                  <label>
                    Avg Time{Number(form.averageTime) > 0 ? ` = ${(Number(form.averageTime) / 60).toFixed(1)}m` : ''}
                  </label>
                  <input
                    type="text"
                    className="qb-input"
                    value={form.averageTime}
                    maxLength={4}
                    inputMode="numeric"
                    placeholder="in seconds"
                    onChange={(e) => setField('averageTime', e.target.value.replace(/\D/g, ''))}
                  />
                  <div className="qb-year-presets">
                    {avgTimePresets.map((s) => (
                      <span key={s} className="qb-preset" onClick={() => setField('averageTime', String(s))}>
                        {s < 60 ? `${s}s` : `${s / 60}m`}
                      </span>
                    ))}
                  </div>
                  <FieldError message={problems.averageTime} />
                </div>
              </div>

              {/* Solution */}
              <div className="qb-form-group">
                <label>Solution File Path</label>
                <input
                  type="text"
                  className="qb-input"
                  value={form.solutionPath}
                  maxLength={240}
                  placeholder="Path of the stored solution file, if any"
                  onChange={(e) => setField('solutionPath', e.target.value)}
                />
                <FieldError message={problems.solutionPath} />
              </div>
            </>
          )}
        </div>
        <div className="crispr-modal-footer">
          <button type="button" className="btn-modal-cancel" onClick={onClose}>Cancel</button>
          <button type="button" className="btn-modal-primary" onClick={handleSave} disabled={!form || saving}>
            <Icon className="ti ti-save" /> {saving ? 'Saving…' : 'Save Changes'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────
export default function QuestionBankPage() {
  const [questions, setQuestions] = useState([]);
  const [summary, setSummary] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [searchText, setSearchText] = useState('');
  const [filterSubject, setFilterSubject] = useState('');
  const [filterChapter, setFilterChapter] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [sortKey, setSortKey] = useState('id');
  const [sortDir, setSortDir] = useState('asc');
  const [pageSize, setPageSize] = useState(10);
  const [currentPage, setCurrentPage] = useState(1);
  const [viewQuestion, setViewQuestion] = useState(null);
  const [editQuestion, setEditQuestion] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [toasts, setToasts] = useState([]);

  const showToast = useCallback((type, title, message) => {
    const id = Date.now() + Math.random();
    setToasts((cur) => [...cur, { id, type, title, message }]);
    window.setTimeout(() => setToasts((cur) => cur.filter((t) => t.id !== id)), 4000);
  }, []);

  // The header counts; a failure here leaves the tiles at "—" and is not
  // fatal to the page.
  const loadSummary = useCallback(async () => {
    try {
      setSummary(await getQuestionBankSummary());
    } catch {
      setSummary(null);
    }
  }, []);

  // The list endpoint only pages and filters by status, so the whole bank
  // (rows carry no images) is loaded once and searched / sorted here.
  const loadQuestions = useCallback(async () => {
    setIsLoading(true);
    setLoadError('');
    try {
      const [rows] = await Promise.all([listAllQuestions(), loadSummary()]);
      setQuestions(rows);
    } catch (err) {
      const message = questionBankError(err).message;
      setQuestions([]);
      setLoadError(message);
      showToast('error', 'Could not load the question bank', message);
    } finally {
      setIsLoading(false);
    }
  }, [loadSummary, showToast]);

  useEffect(() => { loadQuestions(); }, [loadQuestions]);

  function patchQuestion(id, patch) {
    setQuestions((cur) => cur.map((q) => (q.id === id ? { ...q, ...patch } : q)));
  }

  function handleSort(key) {
    if (sortKey === key) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else { setSortKey(key); setSortDir('asc'); }
    setCurrentPage(1);
  }

  function SortIcon({ col }) {
    if (sortKey !== col) return <Icon className="sort-icon ti ti-arrows-vertical" />;
    return <Icon className={`sort-icon ti ti-arrow-${sortDir === 'asc' ? 'up' : 'down'}`} />;
  }

  // Build subject options
  const subjectOptions = [
    { value: '', label: 'All Subjects' },
    ...SUBJECTS.map((s) => ({ value: s, label: s })),
  ];

  // Chapter options for the selected subject: the chapters its questions
  // are filed under (the list returns chapters by name).
  const chapterOptions = useMemo(() => {
    if (!filterSubject) return [];
    const names = [...new Set(questions.filter((q) => q.subject === filterSubject && q.chapter).map((q) => q.chapter))];
    names.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    return [{ value: '', label: 'All Chapters' }, ...names.map((name) => ({ value: name, label: name }))];
  }, [filterSubject, questions]);

  const statusOptions = [
    { value: '', label: 'All Questions' },
    { value: 'UNVERIFIED', label: 'Unverified Only' },
    { value: 'VERIFIED', label: 'Verified Only' },
    { value: 'NOSOLUTION', label: 'Without Solution' },
    { value: 'CHALLENGED', label: 'Challenged' },
    { value: 'PYQ', label: 'PYQs Only' },
  ];

  // Derived from the rows on every change, so a row leaves a filtered list
  // (Challenged, Unverified, …) the moment it stops matching.
  const filteredQuestions = useMemo(
    () => sortQuestions(
      filterQuestions(questions, { search: searchText, subject: filterSubject, chapter: filterChapter, status: filterStatus }),
      sortKey,
      sortDir,
    ),
    [questions, searchText, filterSubject, filterChapter, filterStatus, sortKey, sortDir],
  );

  const totalPages = Math.max(1, Math.ceil(filteredQuestions.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const startIdx = (safePage - 1) * pageSize;
  const paginatedQuestions = filteredQuestions.slice(startIdx, startIdx + pageSize);

  function goToPage(p) { setCurrentPage(Math.max(1, Math.min(p, totalPages))); }

  function pageNumbers() {
    const range = 2;
    const pages = [];
    for (let i = Math.max(1, safePage - range); i <= Math.min(totalPages, safePage + range); i++) pages.push(i);
    return pages;
  }

  function handleCopy(text) {
    navigator.clipboard.writeText(text).then(() => showToast('success', 'Copied', `"${text}" copied.`));
  }

  async function handleToggleVerify(question) {
    if (busyId) return;
    setBusyId(question.id);
    try {
      await setQuestionVerified(question.id, !question.verified);
      patchQuestion(question.id, { verified: !question.verified });
      showToast('success', 'Updated', `${question.displayKey} ${question.verified ? 'unverified' : 'verified'}.`);
      loadSummary();
    } catch (err) {
      showToast('error', 'Update failed', questionBankError(err).message);
    } finally {
      setBusyId(null);
    }
  }

  async function handleResetChallenge(question) {
    if (busyId) return;
    setBusyId(question.id);
    try {
      await resetQuestionChallenge(question.id);
      patchQuestion(question.id, { challenged: false });
      showToast('success', 'Updated', `Challenge removed from ${question.displayKey}.`);
      loadSummary();
    } catch (err) {
      showToast('error', 'Update failed', questionBankError(err).message);
    } finally {
      setBusyId(null);
    }
  }

  function handleSaved(patch) {
    const { id, ...fields } = patch;
    patchQuestion(id, fields);
    setEditQuestion(null);
    showToast('success', 'Saved', `Question #${id} updated successfully.`);
    loadSummary();
  }

  // Header counts: from list-summary where it has them; "without solution"
  // is counted over the loaded rows.
  const stats = {
    total: summary ? summary.total : null,
    verified: summary ? summary.total - summary.totalUnverified : null,
    challenged: summary ? summary.totalChallenged : null,
    withoutSolution: isLoading || loadError ? null : questions.filter((q) => !q.hasSolution).length,
  };
  const stat = (value) => (value == null ? '—' : value);

  const skeletonRows = Array.from({ length: Math.min(5, pageSize) });

  return (
    <section className="question-bank-page data-table-page">
      <ToastRegion toasts={toasts} onDismiss={(id) => setToasts((cur) => cur.filter((t) => t.id !== id))} />

      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="fa fa-database" /></span>
          <div>
            <h2>Question Bank</h2>
            <p>Browse, verify, and manage the question repository across subjects, chapters, and difficulty levels.</p>
          </div>
        </div>
      </div>

      {/* Stat tiles */}
      <div className="qb-stats-row">
        <div className="qb-stat-tile" onClick={() => setFilterStatus('')}>
          <div className="qb-stat-icon total"><Icon className="ti ti-help-alt" /></div>
          <div className="qb-stat-body">
            <div className="qb-stat-value">{stat(stats.total)}</div>
            <div className="qb-stat-label">Total Questions</div>
          </div>
        </div>
        <div className="qb-stat-tile" onClick={() => setFilterStatus('VERIFIED')}>
          <div className="qb-stat-icon verified"><Icon className="ti ti-check-box" /></div>
          <div className="qb-stat-body">
            <div className="qb-stat-value">{stat(stats.verified)}</div>
            <div className="qb-stat-label">Verified</div>
          </div>
        </div>
        <div className="qb-stat-tile" onClick={() => setFilterStatus('CHALLENGED')}>
          <div className="qb-stat-icon challenged"><Icon className="ti ti-alert" /></div>
          <div className="qb-stat-body">
            <div className="qb-stat-value">{stat(stats.challenged)}</div>
            <div className="qb-stat-label">Challenged</div>
          </div>
        </div>
        <div className="qb-stat-tile" onClick={() => setFilterStatus('NOSOLUTION')}>
          <div className="qb-stat-icon nosolution"><Icon className="ti ti-book" /></div>
          <div className="qb-stat-body">
            <div className="qb-stat-value">{stat(stats.withoutSolution)}</div>
            <div className="qb-stat-label">Without Solution</div>
          </div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="filter-bar">
        <div className="search-wrapper">
          <Icon
            className={`ti ${searchText ? 'ti-close' : 'ti-search'}`}
            onClick={() => { setSearchText(''); setCurrentPage(1); }}
            style={{ cursor: searchText ? 'pointer' : 'default' }} />
          <input
            type="text"
            className="search-input"
            placeholder="Search question ID or chapter..."
            value={searchText}
            onChange={(e) => { setSearchText(e.target.value); setCurrentPage(1); }}
          />
        </div>

        <FilterDropdown
          label="All Subjects"
          options={subjectOptions}
          value={filterSubject}
          onChange={(v) => { setFilterSubject(v); setFilterChapter(''); setCurrentPage(1); }}
        />

        {filterSubject && (
          <FilterDropdown
            label="All Chapters"
            options={chapterOptions}
            value={filterChapter}
            onChange={(v) => { setFilterChapter(v); setCurrentPage(1); }}
            maxHeight="350px"
          />
        )}

        <FilterDropdown
          label="All Questions"
          options={statusOptions}
          value={filterStatus}
          onChange={(v) => { setFilterStatus(v); setCurrentPage(1); }}
        />
      </div>

      {/* Table */}
      {loadError ? (
        <div className="empty-state">
          <Icon className="ti ti-alert" />
          <h4>Could not load the question bank</h4>
          <p>{loadError}</p>
          <button type="button" className="page-action-button" style={{ marginTop: 16 }} onClick={loadQuestions}>
            <Icon className="ti ti-reload" /> Retry
          </button>
        </div>
      ) : (
      <div className="students-table-container">
        <table className={`students-table ${isLoading ? 'thead-loading' : ''}`}>
          <thead>
            <tr>
              <th className="sortable" onClick={() => handleSort('id')}>
                Question ID <SortIcon col="id" />
              </th>
              <th>Display Key</th>
              <th className="sortable" onClick={() => handleSort('subject')}>
                Subject <SortIcon col="subject" />
              </th>
              <th className="sortable" onClick={() => handleSort('chapter')}>
                Chapter <SortIcon col="chapter" />
              </th>
              <th className="sortable" onClick={() => handleSort('level')}>
                Level <SortIcon col="level" />
              </th>
              <th></th>
              <th>Actions</th>
            </tr>
          </thead>

          {isLoading ? (
            <tbody>
              {skeletonRows.map((_, i) => (
                <tr key={`skel-${i}`}>
                  <td>
                    <div className="qb-skeleton medium" style={{ marginBottom: 5 }}><div className="qb-skeleton-shimmer" /></div>
                    <div className="qb-skeleton short" style={{ height: 12 }}><div className="qb-skeleton-shimmer" /></div>
                  </td>
                  <td><div className="qb-skeleton medium"><div className="qb-skeleton-shimmer" /></div></td>
                  <td><div className="qb-skeleton short"><div className="qb-skeleton-shimmer" /></div></td>
                  <td><div className="qb-skeleton long"><div className="qb-skeleton-shimmer" /></div></td>
                  <td><div className="qb-skeleton badge"><div className="qb-skeleton-shimmer" /></div></td>
                  <td><div className="qb-skeleton short"><div className="qb-skeleton-shimmer" /></div></td>
                  <td><div className="qb-skeleton short"><div className="qb-skeleton-shimmer" /></div></td>
                </tr>
              ))}
            </tbody>
          ) : (
            <tbody>
              {paginatedQuestions.length === 0 ? (
                <tr>
                  <td colSpan={7} className="qb-empty-cell">{questions.length === 0 ? 'The question bank has no questions yet.' : 'No questions found matching your filters.'}</td>
                </tr>
              ) : paginatedQuestions.map((q) => (
                <tr
                  key={q.id}
                  onClick={() => setViewQuestion(q)}
                  style={{ cursor: 'pointer' }}
                >
                  {/* Question ID + status icons */}
                  <td>
                    <div className="profile-name">{q.id}</div>
                    <div className="qb-id-icons">
                      {q.verified && <Icon className="ti ti-check qb-icon-verified" title="Verified" />}
                      {q.hasSolution && <Icon className="ti ti-book qb-icon-solution" title="Solution Added" />}
                      {q.challenged && <Icon className="ti ti-alert qb-icon-challenged" title="Challenged" />}
                      <span
                        className="qb-copy-icon"
                        title="Copy ID"
                        onClick={(e) => { e.stopPropagation(); handleCopy(String(q.id)); }}
                      >
                        <Icon className="ti ti-files" />
                      </span>
                    </div>
                  </td>
                  {/* Display Key */}
                  <td>
                    <div className="profile-subtext" style={{ fontSize: 13 }}>{q.displayKey}</div>
                    <span
                      className="qb-copy-icon"
                      title="Copy Key"
                      onClick={(e) => { e.stopPropagation(); handleCopy(q.displayKey); }}
                    >
                      <Icon className="ti ti-files" />
                    </span>
                  </td>
                  {/* Subject badge */}
                  <td>{q.subject ? <span className="crispr-badge">{q.subject}</span> : '—'}</td>
                  {/* Chapter */}
                  <td className="profile-subtext">{q.chapter || '—'}</td>
                  {/* Level */}
                  <td>
                    {q.level ? <span className={`crispr-status ${levelClass(q.level)}`}>{q.level}</span> : '—'}
                  </td>
                  {/* PYQ label */}
                  <td>
                    <span className="qb-pyq-label">{getPYQLabel(q)}</span>
                  </td>
                  {/* Actions */}
                  <td onClick={(e) => e.stopPropagation()}>
                    <KebabMenu
                      question={q}
                      onView={() => setViewQuestion(q)}
                      onEdit={() => setEditQuestion(q)}
                      onToggleVerify={() => handleToggleVerify(q)}
                      onResetChallenge={() => handleResetChallenge(q)}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          )}
        </table>

        {/* Pagination */}
        {!isLoading && filteredQuestions.length > 0 && (
          <div className="pagination-container">
            <div className="pagination-info">
              <span>
                Showing {startIdx + 1} to {Math.min(startIdx + pageSize, filteredQuestions.length)} of {filteredQuestions.length} questions
              </span>
              <Select
                className="page-size-select"
                value={pageSize}
                onChange={(e) => { setPageSize(Number(e.target.value)); setCurrentPage(1); }}
              >
                {[10, 20, 50, 200].map((s) => <option key={s} value={s}>Show {s}</option>)}
              </Select>
            </div>
            <div className="pagination-controls">
              <button
                type="button"
                className="pagination-btn"
                disabled={safePage === 1}
                onClick={() => goToPage(safePage - 1)}
              >
                <Icon className="ti ti-angle-left" /> Previous
              </button>
              {pageNumbers().map((p) => (
                <button
                  key={p}
                  type="button"
                  className={`pagination-btn${p === safePage ? ' active' : ''}`}
                  onClick={() => goToPage(p)}
                >
                  {p}
                </button>
              ))}
              <button
                type="button"
                className="pagination-btn"
                disabled={safePage === totalPages}
                onClick={() => goToPage(safePage + 1)}
              >
                Next <Icon className="ti ti-angle-right" />
              </button>
            </div>
          </div>
        )}
      </div>
      )}

      {/* View Modal */}
      {viewQuestion && (
        <ViewModal
          question={viewQuestion}
          onClose={() => setViewQuestion(null)}
          onEdit={() => setEditQuestion(viewQuestion)}
        />
      )}

      {/* Edit Modal */}
      {editQuestion && (
        <EditModal
          question={editQuestion}
          onClose={() => setEditQuestion(null)}
          onSaved={handleSaved}
          onError={(message) => showToast('error', 'Save failed', message)}
        />
      )}
    </section>
  );
}
