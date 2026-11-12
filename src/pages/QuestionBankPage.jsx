import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ToastRegion from '../components/ToastRegion';
import FilterDropdown from '../components/FilterDropdown';
import {
  CHAPTERS_BY_SUBJECT, SUBJECTS, getQuestion, getQuestionBankSummary, listAllQuestions,
  questionBankError, resetQuestionChallenge, setQuestionVerified, updateQuestionDetails,
} from '../lib/questionBankApi';
import Icon from '../components/Icon';
import Select from '../components/Select';

// The exams the API knows a previous-year question can be from.
const PYQ_TYPES = ['IAT', 'NEET', 'JEE Mains'];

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

  useEffect(() => {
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
  const groups = CHAPTERS_BY_SUBJECT[subject] || [];
  const allChapters = groups.flatMap((g) => g.items);

  async function handleSave() {
    if (!form || saving) return;
    setSaving(true);
    try {
      await updateQuestionDetails(question.id, {
        answer: form.answer.trim(),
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
        chapter: allChapters.find((c) => c.code === form.chapterCode)?.label || '',
        pyqType: form.pyqType,
        pyqYear: form.pyqYear ? Number(form.pyqYear) : 0,
        hasSolution: Boolean(detail.solutionURL) || Boolean(form.solutionPath.trim()),
      });
    } catch (err) {
      onError(questionBankError(err).message);
    } finally {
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
                      onClick={() => setForm((f) => ({ ...f, level: lvl }))}
                    >
                      {lvl}
                    </button>
                  ))}
                </div>
              </div>

              {/* Answer */}
              <div className="qb-form-group">
                <label>Correct Answer</label>
                <div className="qb-answer-buttons">
                  {['A', 'B', 'C', 'D'].map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      className={`qb-answer-btn${form.answer === opt ? ' selected' : ''}`}
                      onClick={() => setForm((f) => ({ ...f, answer: opt }))}
                    >
                      Option {opt}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  className="qb-input"
                  style={{ marginTop: 8 }}
                  value={form.answer}
                  maxLength={10}
                  placeholder="Or type the answer (e.g. an integer)"
                  onChange={(e) => setForm((f) => ({ ...f, answer: e.target.value }))}
                />
              </div>

              <div className="qb-form-row">
                {/* PYQ Type */}
                <div className="qb-form-group">
                  <label>Previous Year Question</label>
                  <Select
                    className="qb-select"
                    value={form.pyqType}
                    onChange={(e) => setForm((f) => ({ ...f, pyqType: e.target.value }))}
                  >
                    <option value="">None</option>
                    {PYQ_TYPES.map((t) => (
                      <option key={t} value={t}>{t}</option>
                    ))}
                  </Select>
                  <div className="qb-year-presets">
                    <span className="qb-preset" onClick={() => setForm((f) => ({ ...f, pyqType: '', pyqYear: '' }))}>None</span>
                  </div>
                </div>

                {/* PYQ Year */}
                <div className="qb-form-group">
                  <label>Year Asked</label>
                  <input
                    type="text"
                    className="qb-input"
                    value={form.pyqYear}
                    maxLength={4}
                    placeholder="e.g. 2022"
                    onChange={(e) => setForm((f) => ({ ...f, pyqYear: e.target.value.replace(/\D/g, '') }))}
                  />
                </div>
              </div>

              <div className="qb-form-row">
                {/* Chapter */}
                <div className="qb-form-group">
                  <label>Chapter{subject ? ` (${subject})` : ''}</label>
                  <Select
                    className="qb-select"
                    value={form.chapterCode}
                    onChange={(e) => setForm((f) => ({ ...f, chapterCode: e.target.value }))}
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
                    placeholder="in seconds"
                    onChange={(e) => setForm((f) => ({ ...f, averageTime: e.target.value.replace(/\D/g, '') }))}
                  />
                  <div className="qb-year-presets">
                    {avgTimePresets.map((s) => (
                      <span key={s} className="qb-preset" onClick={() => setForm((f) => ({ ...f, averageTime: String(s) }))}>
                        {s < 60 ? `${s}s` : `${s / 60}m`}
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              {/* Solution */}
              <div className="qb-form-group">
                <label>Solution File Path</label>
                <input
                  type="text"
                  className="qb-input"
                  value={form.solutionPath}
                  placeholder="Path of the stored solution file, if any"
                  onChange={(e) => setForm((f) => ({ ...f, solutionPath: e.target.value }))}
                />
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

  const filteredQuestions = useMemo(() => {
    let result = questions.filter((q) => {
      if (filterSubject && q.subject !== filterSubject) return false;
      if (filterChapter && q.chapter !== filterChapter) return false;
      if (filterStatus === 'UNVERIFIED' && q.verified) return false;
      if (filterStatus === 'VERIFIED' && !q.verified) return false;
      if (filterStatus === 'NOSOLUTION' && q.hasSolution) return false;
      if (filterStatus === 'CHALLENGED' && !q.challenged) return false;
      if (filterStatus === 'PYQ' && !q.pyqType) return false;
      if (searchText.trim()) {
        const q2 = searchText.trim().toLowerCase();
        if (![q.id, q.displayKey, q.chapter, q.subject].some((v) => String(v ?? '').toLowerCase().includes(q2))) return false;
      }
      return true;
    });

    result = [...result].sort((a, b) => {
      let av = a[sortKey] ?? '';
      let bv = b[sortKey] ?? '';
      if (typeof av === 'number') {
        if (av < bv) return sortDir === 'asc' ? -1 : 1;
        if (av > bv) return sortDir === 'asc' ? 1 : -1;
      } else {
        av = String(av).toLowerCase(); bv = String(bv).toLowerCase();
        if (av < bv) return sortDir === 'asc' ? -1 : 1;
        if (av > bv) return sortDir === 'asc' ? 1 : -1;
      }
      return 0;
    });
    return result;
  }, [questions, searchText, filterSubject, filterChapter, filterStatus, sortKey, sortDir]);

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
