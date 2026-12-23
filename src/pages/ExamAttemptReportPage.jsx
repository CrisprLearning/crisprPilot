import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import DateInput from '../components/DatePicker';
import { useLocation, useNavigate } from 'react-router-dom';
import { examError, getExam, listAllExamAttempts, listAllExams } from '../lib/examApi';
import { listAllStudentBatches, listCandidateIdsInBatches } from '../lib/quizApi';
import Icon from '../components/Icon';
import { tilesLoading } from '../components/SummaryTile';
import SearchBar from '../components/SearchBar';
import PrepJourneyFilter, { PrepJourneyTag } from '../components/PrepJourneyFilter';
import { NO_JOURNEY, matchesJourney, parseJourneyKey, journeyLabel } from '../lib/prepJourneys';
import Select from '../components/Select';
import { formatInstitute } from '../lib/instituteTime';
import { instituteInputToDate } from '../lib/instituteTime';
import { useToast } from '../lib/toast';

// ─── Helpers ──────────────────────────────────────────────────────────────────

function formatDateTime(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  // On the institute's clock: "Jun 17, 2026 3:45 PM".
  return formatInstitute(d.getTime(), { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }, 'en-US').replace(/, (\d+:)/, ' $1');
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// Render a datetime-local value (e.g. "2026-06-17T03:45") as "17 Jun, 2026, 03:45 am".
function formatDateTimeLabel(value) {
  if (!value) return '';
  const [datePart, timePart = '00:00'] = value.split('T');
  const [year, month, day] = datePart.split('-').map(Number);
  if (!year || !month || !day) return '';
  let [hh, mm] = timePart.split(':').map(Number);
  const ampm = hh >= 12 ? 'pm' : 'am';
  hh = hh % 12 || 12;
  return `${day} ${MONTH_SHORT[month - 1]}, ${year}, ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')} ${ampm}`;
}

// Open the native picker on click/focus and block manual segment typing.
function openDateTimePicker(event) {
  if (event.type === 'keydown') {
    if (event.key === 'Tab') return;
    event.preventDefault();
  }
  try {
    event.currentTarget.showPicker?.();
  } catch (_) {
    // showPicker throws if already open or unsupported — safe to ignore.
  }
}

function formatMinutes(startedAt, completedAt) {
  if (!startedAt || !completedAt) return '-';
  const diff = new Date(completedAt).getTime() - new Date(startedAt).getTime();
  const mins = Math.floor(diff / 60000);
  const secs = Math.floor((diff % 60000) / 1000);
  return `${mins} min ${secs} sec`;
}

// Marks as a share of the exam's maximum, e.g. "71.7%"; '' when there is none.
function formatPercent(score, maxMarks) {
  if (score == null || !(maxMarks > 0)) return '';
  return `${(Math.round((score / maxMarks) * 1000) / 10).toFixed(1).replace(/\.0$/, '')}%`;
}

function getRankClass(rank) {
  if (rank === 1) return 'ear-rank-1';
  if (rank === 2) return 'ear-rank-2';
  if (rank === 3) return 'ear-rank-3';
  return 'ear-rank-other';
}

function getPageNumbers(currentPage, totalPages) {
  const pages = [];
  if (totalPages <= 7) {
    for (let i = 1; i <= totalPages; i++) pages.push(i);
  } else if (currentPage <= 4) {
    for (let i = 1; i <= 5; i++) pages.push(i);
    pages.push('...');
    pages.push(totalPages);
  } else if (currentPage >= totalPages - 3) {
    pages.push(1);
    pages.push('...');
    for (let i = totalPages - 4; i <= totalPages; i++) pages.push(i);
  } else {
    pages.push(1);
    pages.push('...');
    for (let i = currentPage - 1; i <= currentPage + 1; i++) pages.push(i);
    pages.push('...');
    pages.push(totalPages);
  }
  return pages;
}

// ─── BatchMultiselect ──────────────────────────────────────────────────────────

function BatchMultiselect({ batches, selected, onChange, disabled }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    function handler(event) {
      if (ref.current && !ref.current.contains(event.target)) setOpen(false);
    }
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  function getLabel() {
    if (!selected.length) return 'All Batches';
    if (selected.length === 1) {
      const b = batches.find((batch) => batch.id === selected[0]);
      return b ? b.name : '1 selected';
    }
    return `${selected.length} batches selected`;
  }

  function toggleBatch(id) {
    onChange(selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id]);
  }

  return (
    <div className="ear-batch-multiselect" ref={ref}>
      <button
        type="button"
        className={`ear-batch-trigger${disabled ? ' disabled' : ''}`}
        onClick={() => !disabled && setOpen((v) => !v)}
      >
        <span>{getLabel()}</span>
        <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {selected.length > 0 && <span className="ear-batch-count">{selected.length}</span>}
          <Icon className="ti ti-angle-down" />
        </span>
      </button>
      {open && !disabled && (
        <div className="ear-batch-dropdown">
          <div className="ear-batch-actions">
            <button type="button" className="ear-batch-select-all" onClick={() => onChange(batches.map((b) => b.id))}>Select All</button>
            <button type="button" className="ear-batch-clear-all" onClick={() => onChange([])}>Clear All</button>
          </div>
          {batches.length === 0 ? (
            <div className="ear-batch-empty">No batches available for this course</div>
          ) : (
            batches.map((batch) => (
              <label key={batch.id} className={`ear-batch-item${selected.includes(batch.id) ? ' selected' : ''}`}>
                <input type="checkbox" checked={selected.includes(batch.id)} onChange={() => toggleBatch(batch.id)} />
                <span>{batch.label || batch.name}</span>
              </label>
            ))
          )}
        </div>
      )}
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function ExamAttemptReportPage() {
  const showToast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const examId = new URLSearchParams(location.search).get('exam') || '';

  // The exam being reported on (title, maximum marks, sections).
  const [exam, setExam] = useState(null);
  // Exams to choose from while none is chosen: null until loaded.
  const [examOptions, setExamOptions] = useState(null);
  const [examOptionsError, setExamOptionsError] = useState('');

  const [attempts, setAttempts] = useState([]);
  const [isLoading, setIsLoading] = useState(Boolean(examId));
  const [loadError, setLoadError] = useState('');

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  // '' = every journey ranked together; a journey key or NO_JOURNEY = its own rank list.
  const [scopeJourney, setScopeJourney] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  // What the date range filter last corrected or refused, shown under the fields.
  const [dateRangeNote, setDateRangeNote] = useState({ type: '', text: '' });
  const [selectedCourseFilter, setSelectedCourseFilter] = useState('');
  const [selectedBatchFilters, setSelectedBatchFilters] = useState([]);
  const [pageSize, setPageSize] = useState(20);
  const [currentPage, setCurrentPage] = useState(1);
  const [sortColumn, setSortColumn] = useState('rank');
  const [sortDirection, setSortDirection] = useState('asc');

  // Batches (with the courses each is enrolled to) for the course / batch
  // filters, and the candidates in the batches being filtered by.
  const [batches, setBatches] = useState(null);
  const [batchesError, setBatchesError] = useState('');
  const [batchMemberIds, setBatchMemberIds] = useState(null);
  const [membersLoading, setMembersLoading] = useState(false);
  const [membersError, setMembersError] = useState('');
  const [membersReloadKey, setMembersReloadKey] = useState(0);

  // Modal states
  const [showFilterModal, setShowFilterModal] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [viewAttemptItem, setViewAttemptItem] = useState(null);

  const [exportColumns, setExportColumns] = useState({
    rank: true,
    studentName: true,
    rollNumber: true,
    journey: false,
    totalScore: true,
    percentage: true,
    strikeRate: true,
  });

  const loadAttempts = useCallback(async () => {
    if (!examId) return;
    setIsLoading(true);
    setLoadError('');
    setExam(null);
    setAttempts([]);
    try {
      const [details, rows] = await Promise.all([getExam(examId), listAllExamAttempts(examId)]);
      setExam(details);
      setAttempts(rows);
    } catch (err) {
      const message = examError(err).message;
      setExam(null);
      setAttempts([]);
      setLoadError(message);
      showToast('error', 'Could not load the report', message);
    } finally {
      setIsLoading(false);
    }
  }, [examId, showToast]);

  useEffect(() => { loadAttempts(); }, [loadAttempts]);

  const loadExamOptions = useCallback(async () => {
    setExamOptions(null);
    setExamOptionsError('');
    try {
      setExamOptions(await listAllExams());
    } catch (err) {
      setExamOptionsError(examError(err).message);
    }
  }, []);

  // The exam list is only needed while no exam is chosen.
  useEffect(() => {
    if (!examId) loadExamOptions();
  }, [examId, loadExamOptions]);

  const loadBatches = useCallback(async () => {
    setBatchesError('');
    try {
      setBatches(await listAllStudentBatches());
    } catch (err) {
      const message = examError(err).message;
      setBatchesError(message);
      showToast('error', 'Could not load courses and batches', message);
    }
  }, [showToast]);

  // The course / batch lists are only needed once the filter dialog is opened.
  useEffect(() => {
    if (showFilterModal && batches === null && !batchesError) loadBatches();
  }, [showFilterModal, batches, batchesError, loadBatches]);

  const availableCourses = useMemo(() => {
    const byId = new Map();
    (batches || []).forEach((b) => b.courses.forEach((c) => byId.set(c.id, c.title)));
    return [...byId.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [batches]);

  const filteredBatches = useMemo(
    () => (batches || []).filter((b) => !selectedCourseFilter || b.courses.some((c) => c.id === selectedCourseFilter)),
    [batches, selectedCourseFilter],
  );

  // Attempts carry no course or batch, so a course / batch filter is applied
  // through the members of the batches concerned: the chosen batches, or
  // every batch of the chosen course.
  const memberBatchIds = useMemo(() => {
    if (selectedBatchFilters.length) return selectedBatchFilters;
    if (selectedCourseFilter) return filteredBatches.map((b) => b.id);
    return [];
  }, [selectedBatchFilters, selectedCourseFilter, filteredBatches]);
  const memberBatchKey = memberBatchIds.join(',');
  const batchFilterActive = Boolean(selectedCourseFilter || selectedBatchFilters.length);

  useEffect(() => {
    if (!batchFilterActive) {
      setBatchMemberIds(null);
      setMembersError('');
      setMembersLoading(false);
      return undefined;
    }
    let cancelled = false;
    setMembersLoading(true);
    setMembersError('');
    listCandidateIdsInBatches(memberBatchKey ? memberBatchKey.split(',') : [])
      .then((ids) => { if (!cancelled) setBatchMemberIds(ids); })
      .catch((err) => {
        if (cancelled) return;
        const message = examError(err).message;
        setBatchMemberIds(null);
        setMembersError(message);
        showToast('error', 'Could not apply the batch filter', message);
      })
      .finally(() => { if (!cancelled) setMembersLoading(false); });
    return () => { cancelled = true; };
  }, [memberBatchKey, batchFilterActive, membersReloadKey, showToast]);

  const maxMarks = Number(exam?.maxMarks) || 0;

  // The prep journeys the attempts were made under. Picking one ranks that
  // journey among itself: ranks, the average and the exports follow it.
  const attemptJourneyKeys = useMemo(() => [...new Set(attempts.map((a) => a.journeyKey).filter(Boolean))], [attempts]);
  const hasUntaggedAttempts = useMemo(() => attempts.some((a) => !a.journeyKey), [attempts]);
  const scopedAttempts = useMemo(() => attempts.filter((a) => matchesJourney(a.journeyKey, scopeJourney)), [attempts, scopeJourney]);
  const scopeJourneyLabel = scopeJourney === NO_JOURNEY
    ? 'No journey'
    : scopeJourney ? journeyLabel(parseJourneyKey(scopeJourney)?.type, parseJourneyKey(scopeJourney)?.year) : '';

  const rankings = useMemo(() => {
    const completed = scopedAttempts
      .filter((a) => a.status === 'completed')
      .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
      .reduce((list, a, i) => {
        const prev = list[i - 1];
        list.push({
          ...a,
          rank: prev && prev.score === a.score ? prev.rank : i + 1,
          timeTaken: formatMinutes(a.startedAt, a.completedAt),
        });
        return list;
      }, []);
    const progress = scopedAttempts
      .filter((a) => a.status !== 'completed')
      .map((a) => ({ ...a, rank: '-', timeTaken: '-' }));
    return [...completed, ...progress];
  }, [scopedAttempts]);

  const completedRows = rankings.filter((r) => r.status === 'completed' && r.score != null);
  const averageScore = completedRows.length
    ? (completedRows.reduce((sum, r) => sum + r.score, 0) / completedRows.length).toFixed(1).replace(/\.0$/, '')
    : '—';
  const averagePercent = completedRows.length
    ? formatPercent(completedRows.reduce((sum, r) => sum + r.score, 0) / completedRows.length, maxMarks)
    : '';

  const filteredRankings = useMemo(() => {
    let next = [...rankings];
    if (statusFilter !== 'all') next = next.filter((r) => r.status === statusFilter);
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      next = next.filter((r) => [r.studentName, r.studentEmail, r.rollNumber].some((v) => String(v || '').toLowerCase().includes(q)));
    }
    // An inverted range (To before From) is never applied.
    const rangeInverted = Boolean(dateFrom && dateTo && dateTo < dateFrom);
    if (dateFrom) next = next.filter((r) => r.startedAt && r.startedAt >= (instituteInputToDate(dateFrom)?.getTime() ?? 0));
    if (dateTo && !rangeInverted) next = next.filter((r) => r.startedAt && r.startedAt <= (instituteInputToDate(dateTo)?.getTime() ?? Infinity));
    if (batchFilterActive) {
      // Until the members are known (loading, or the lookup failed) nothing
      // can be said to match.
      next = batchMemberIds ? next.filter((r) => batchMemberIds.has(String(r.studentId))) : [];
    }
    // Attempts with nothing in the sorted column (no rank or score while in
    // progress) stay at the end in either direction.
    const missing = (value) => value === null || value === undefined || value === '' || value === '-';
    next.sort((a, b) => {
      const av = a[sortColumn];
      const bv = b[sortColumn];
      if (missing(av) || missing(bv)) return Number(missing(av)) - Number(missing(bv));
      if (av < bv) return sortDirection === 'asc' ? -1 : 1;
      if (av > bv) return sortDirection === 'asc' ? 1 : -1;
      return 0;
    });
    return next;
  }, [rankings, statusFilter, searchQuery, dateFrom, dateTo, batchFilterActive, batchMemberIds, sortColumn, sortDirection]);

  const totalPages = Math.max(1, Math.ceil(filteredRankings.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedRankings = filteredRankings.slice((safePage - 1) * pageSize, safePage * pageSize);
  const startIndex = filteredRankings.length === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const endIndex = Math.min(safePage * pageSize, filteredRankings.length);

  function toggleSort(col) {
    setCurrentPage(1);
    if (sortColumn === col) { setSortDirection((d) => (d === 'asc' ? 'desc' : 'asc')); return; }
    setSortColumn(col);
    setSortDirection('asc');
  }

  function getSortIcon(col) {
    if (sortColumn !== col) return 'ti-exchange-vertical';
    return sortDirection === 'asc' ? 'ti-angle-up' : 'ti-angle-down';
  }

  // The range is kept the right way round: a From later than To moves To
  // with it, and a To earlier than From is refused.
  function changeDateFrom(value) {
    setDateFrom(value);
    setCurrentPage(1);
    if (value && dateTo && dateTo < value) {
      setDateTo(value);
      setDateRangeNote({ type: 'info', text: 'To was moved forward to match the new From, so the range stays valid.' });
    } else {
      setDateRangeNote({ type: '', text: '' });
    }
  }

  function changeDateTo(value) {
    if (value && dateFrom && value < dateFrom) {
      setDateRangeNote({ type: 'error', text: `To cannot be earlier than From (${formatDateTimeLabel(dateFrom)}). The filter was not changed.` });
      return;
    }
    setDateTo(value);
    setCurrentPage(1);
    setDateRangeNote({ type: '', text: '' });
  }

  function clearFilters() {
    setStatusFilter('all'); setDateFrom(''); setDateTo(''); setDateRangeNote({ type: '', text: '' });
    setSelectedCourseFilter(''); setSelectedBatchFilters([]); setCurrentPage(1);
  }

  const hasActiveFilters = Boolean(statusFilter !== 'all' || dateFrom || dateTo || selectedCourseFilter || selectedBatchFilters.length);

  const modalFilterCount = (statusFilter !== 'all' ? 1 : 0) + (dateFrom ? 1 : 0) + (dateTo ? 1 : 0) + (selectedCourseFilter ? 1 : 0) + (selectedBatchFilters.length ? 1 : 0);
  const hasModalFilters = modalFilterCount > 0;

  function handleExportPdf() {
    const cols = Object.keys(exportColumnLabels).filter((key) => exportColumns[key]);
    if (cols.length === 0) return false;

    const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (ch) => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]
    ));

    const cellValue = (r, key) => {
      switch (key) {
        case 'rank': return r.rank;
        case 'studentName': return r.studentName;
        case 'rollNumber': return r.rollNumber;
        case 'journey': return r.journeyLabel || '-';
        case 'totalScore': return r.status === 'completed' && r.score != null ? r.score : '-';
        case 'percentage': return r.status === 'completed' ? (formatPercent(r.score, maxMarks) || '-') : '-';
        case 'strikeRate': return r.status === 'completed' && r.strikeRate != null ? `${r.strikeRate}%` : '-';
        default: return '';
      }
    };

    const headRow = cols.map((key) => `<th>${esc(exportColumnLabels[key])}</th>`).join('');
    const bodyRows = filteredRankings.map((r) => (
      `<tr>${cols.map((key) => `<td>${esc(cellValue(r, key))}</td>`).join('')}</tr>`
    )).join('');

    const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(examTitle)} — Rank List</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: 'Segoe UI', Arial, sans-serif; color: #1e293b; margin: 32px; }
  h1 { font-size: 20px; margin: 0 0 4px; }
  .meta { color: #64748b; font-size: 13px; margin-bottom: 18px; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th, td { border: 1px solid #e2e8f0; padding: 7px 10px; text-align: left; }
  thead th { background: #005f73; color: #fff; }
  tbody tr:nth-child(even) { background: #f4f9fa; }
  @media print { body { margin: 12mm; } }
</style></head><body>
  <h1>${esc(examTitle)}${scopeJourneyLabel ? ` — ${esc(scopeJourneyLabel)}` : ''} — Rank List</h1>
  <div class="meta">${maxMarks > 0 ? `Maximum marks ${maxMarks} · ` : ''}${filteredRankings.length} record(s) · Generated ${formatInstitute(Date.now())}</div>
  <table><thead><tr>${headRow}</tr></thead><tbody>${bodyRows}</tbody></table>
  <script>window.onload = function () { window.print(); };</script>
</body></html>`;

    const win = window.open('', '_blank');
    if (!win) {
      showToast('error', 'Pop-up blocked', 'Allow pop-ups for this site to export the PDF.');
      return false;
    }
    win.document.open();
    win.document.write(html);
    win.document.close();
    return true;
  }

  function canToggleColumn(col) {
    if (col === 'studentName') return !exportColumns.studentName || exportColumns.rollNumber;
    if (col === 'rollNumber') return !exportColumns.rollNumber || exportColumns.studentName;
    if (col === 'rank') return !exportColumns.rank || exportColumns.totalScore;
    if (col === 'totalScore') return !exportColumns.totalScore || exportColumns.rank;
    return true;
  }

  function toggleExportColumn(col) {
    if (!canToggleColumn(col)) return;
    setExportColumns((c) => ({ ...c, [col]: !c[col] }));
  }

  const exportColumnLabels = {
    rank: 'Rank', studentName: 'Student Name', rollNumber: 'Roll Number', journey: 'Prep Journey',
    totalScore: 'Total Score', percentage: 'Percentage', strikeRate: 'Strike Rate',
  };
  const examTitle = exam?.title || `Exam #${examId}`;

  // No exam chosen: pick one from the exam list.
  if (!examId) {
    return (
      <section className="report-page exam-attempt-report-page data-table-page">
        {examOptions && examOptions.length > 0 ? (
          <div className="filter-bar">
            <Select
              value=""
              onChange={(event) => { if (event.target.value) navigate(`/exam-attempt-report?exam=${event.target.value}`); }}
              style={{ minWidth: 360 }}
            >
              <option value="">Select an exam</option>
              {examOptions.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.title} (#{option.id}) · {option.attempts} attempt{option.attempts === 1 ? '' : 's'}
                </option>
              ))}
            </Select>
          </div>
        ) : null}
        <div className="ear-empty-state">
          <Icon className="ti ti-bar-chart" />
          <h4>Exam Attempt Report</h4>
          {examOptionsError ? (
            <>
              <p>Could not load the exams: {examOptionsError}</p>
              <button type="button" className="ear-btn-export" style={{ marginTop: 16 }} onClick={loadExamOptions}>
                <Icon className="ti ti-reload" /> Retry
              </button>
            </>
          ) : examOptions === null ? (
            <p>Loading exams…</p>
          ) : examOptions.length === 0 ? (
            <>
              <p>No exams have been created yet.</p>
              <button type="button" className="ear-back-btn" style={{ marginTop: 16 }} onClick={() => navigate('/exam-listing')}>
                <Icon className="ti ti-arrow-left" /> Exam Listing
              </button>
            </>
          ) : (
            <p>Choose the exam whose attempts you want to see.</p>
          )}
        </div>
      </section>
    );
  }

  if (loadError) {
    return (
      <section className="report-page exam-attempt-report-page data-table-page">
        <div className="ear-empty-state" role="alert">
          <Icon className="ti ti-alert" />
          <h4>Could not load the report</h4>
          <p>{loadError}</p>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'center', marginTop: 16 }}>
            <button type="button" className="ear-back-btn" onClick={() => navigate('/exam-attempt-report')}>
              <Icon className="ti ti-arrow-left" /> Another Exam
            </button>
            <button type="button" className="ear-btn-export" onClick={loadAttempts}>
              <Icon className="ti ti-reload" /> Retry
            </button>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="report-page exam-attempt-report-page data-table-page">

      {/* ── Exam Header Card ── */}
      <div className="ear-header-card">
        <div className="ear-header-top">
          <div className="ear-header-main">
            <h2 className="ear-header-title">
              <Icon className="ti ti-bar-chart" /> {examTitle}
            </h2>
            <p className="ear-header-desc">
              {exam ? (
                <>
                  Exam #{exam.id} · {exam.duration} min · {exam.totalQuestions} questions · Maximum marks {exam.maxMarks}
                  {exam.sections.length > 0 ? ` · ${exam.sections.map((section) => section.name).join(', ')}` : ''}
                  {Number(exam.status) === 1 ? '' : ' · Inactive'}
                </>
              ) : 'Loading the exam…'}
            </p>
          </div>

          <div className="ear-header-actions">
            <button type="button" className="ear-back-btn" onClick={() => navigate('/exam-attempt-report')}>
              <Icon className="ti ti-exchange-vertical" /> Another Exam
            </button>
            <button type="button" className="ear-back-btn" onClick={() => navigate('/exam-listing')}>
              <Icon className="ti ti-arrow-left" /> Back
            </button>
          </div>
        </div>

        <div className="ear-header-body">
          <div className="ear-stats-row" {...tilesLoading(isLoading)}>
            <div className="ear-stat-card">
              <div className="ear-stat-icon ear-stat-indigo"><Icon className="ti ti-user" /></div>
              <div className="ear-stat-info">
                <h3>{isLoading ? '—' : rankings.length}</h3>
                <p>Total Attempts</p>
              </div>
            </div>
            <div className="ear-stat-card">
              <div className="ear-stat-icon ear-stat-green"><Icon className="ti ti-check" /></div>
              <div className="ear-stat-info">
                <h3>{isLoading ? '—' : rankings.filter((r) => r.status === 'completed').length}</h3>
                <p>Completed</p>
              </div>
            </div>
            <div className="ear-stat-card">
              <div className="ear-stat-icon ear-stat-orange"><Icon className="ti ti-timer" /></div>
              <div className="ear-stat-info">
                <h3>{isLoading ? '—' : rankings.filter((r) => r.status !== 'completed').length}</h3>
                <p>In Progress</p>
              </div>
            </div>
            <div className="ear-stat-card">
              <div className="ear-stat-icon ear-stat-teal"><Icon className="ti ti-bar-chart" /></div>
              <div className="ear-stat-info">
                <h3>{isLoading ? '—' : averageScore}{!isLoading && averagePercent ? <small style={{ fontSize: '0.6em', marginLeft: 6 }}>{averagePercent}</small> : null}</h3>
                <p>Avg Score{maxMarks > 0 ? ` (of ${maxMarks})` : ''}</p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ── Filter Bar ── */}
      <div className="filter-bar">
        <SearchBar value={searchQuery} onChange={(text) => { setSearchQuery(text); setCurrentPage(1); }} placeholder="Search by student name or roll number..." />

        {attemptJourneyKeys.length > 0 ? (
          <span title="Ranks and the average are worked out within the prep journey picked.">
            <PrepJourneyFilter
              value={scopeJourney}
              usedKeys={attemptJourneyKeys}
              onlyUsed
              allowNone={hasUntaggedAttempts}
              onChange={(value) => { setScopeJourney(value); setCurrentPage(1); }}
            />
          </span>
        ) : null}

        <button
          type="button"
          className={`filter-toggle-btn${hasModalFilters ? ' active' : ''}`}
          onClick={() => setShowFilterModal(true)}
        >
          <Icon className="ti ti-filter" /> Filter
          {hasModalFilters && <span className="filter-count">{modalFilterCount}</span>}
        </button>

        {hasActiveFilters && (
          <button type="button" className="filter-clear-btn" onClick={clearFilters}>
            <Icon className="ti ti-reload" /> Clear Filters
          </button>
        )}

        <div className="ear-action-buttons" style={{ marginLeft: 'auto' }}>
          <button
            type="button"
            className="ear-btn-export"
            disabled={filteredRankings.length === 0}
            onClick={() => setShowExportModal(true)}
          >
            <Icon className="ti ti-download" /> Export Rank List to PDF
          </button>
        </div>
      </div>

      {/* ── Rank Table ── */}
      {(isLoading || filteredRankings.length > 0) ? (
        <div className="students-table-container">
          <table className={`students-table ${isLoading ? 'thead-loading' : ''}`}>
            <thead>
              <tr>
                <th className={`sortable${sortColumn === 'rank' ? ' active' : ''}`} style={{ width: 80 }} onClick={() => toggleSort('rank')}>
                  Rank <Icon className={`ti ${getSortIcon('rank')} sort-icon`} />
                </th>
                <th className={`sortable${sortColumn === 'studentName' ? ' active' : ''}`} onClick={() => toggleSort('studentName')}>
                  Student Name <Icon className={`ti ${getSortIcon('studentName')} sort-icon`} />
                </th>
                <th className={`sortable${sortColumn === 'rollNumber' ? ' active' : ''}`} onClick={() => toggleSort('rollNumber')}>
                  Roll Number <Icon className={`ti ${getSortIcon('rollNumber')} sort-icon`} />
                </th>
                <th>Prep Journey</th>
                <th>Email</th>
                <th>Status</th>
                <th className={`sortable${sortColumn === 'score' ? ' active' : ''}`} onClick={() => toggleSort('score')}>
                  Score <Icon className={`ti ${getSortIcon('score')} sort-icon`} />
                </th>
                <th>Percentage</th>
                <th className={`sortable${sortColumn === 'strikeRate' ? ' active' : ''}`} onClick={() => toggleSort('strikeRate')}>
                  Strike Rate <Icon className={`ti ${getSortIcon('strikeRate')} sort-icon`} />
                </th>
                <th>Time Taken</th>
                <th>Started At</th>
              </tr>
            </thead>
            {isLoading ? (
              <tbody>
                {Array.from({ length: 8 }, (_, i) => (
                  <tr key={`sk-${i}`}>
                    {Array.from({ length: 10 }, (_, j) => (
                      <td key={j}><div className="table-skeleton medium" /></td>
                    ))}
                  </tr>
                ))}
              </tbody>
            ) : (
            <tbody>
              {paginatedRankings.map((ranking) => (
                <tr key={ranking.id}>
                  <td>
                    <div className={`ear-rank-badge ${getRankClass(ranking.rank)}`}>{ranking.rank}</div>
                  </td>
                  <td>
                    <button
                      type="button"
                      className="name-link"
                      title="View attempt"
                      onClick={(e) => { e.stopPropagation(); setViewAttemptItem(ranking); }}
                    >
                      {ranking.studentName || '—'}
                    </button>
                  </td>
                  <td className="ear-td-mono">{ranking.rollNumber || '—'}</td>
                  <td>{ranking.journeyLabel ? <PrepJourneyTag label={ranking.journeyLabel} /> : <span className="ear-td-muted">—</span>}</td>
                  <td className="ear-td-muted">{ranking.studentEmail || '—'}</td>
                  <td>
                    <span className={`ear-status-badge ${ranking.status === 'completed' ? 'ear-status-completed' : 'ear-status-in-progress'}`}>
                      {ranking.status === 'completed' ? 'Completed' : 'In Progress'}
                    </span>
                  </td>
                  <td>
                    {ranking.status === 'completed' && ranking.score != null ? (
                      <span className="ear-score-badge" style={{ whiteSpace: 'nowrap' }}>
                        {ranking.score}{maxMarks > 0 ? ` / ${maxMarks}` : ''}
                      </span>
                    ) : (
                      <span className="ear-td-muted">-</span>
                    )}
                  </td>
                  <td>
                    {ranking.status === 'completed' && formatPercent(ranking.score, maxMarks)
                      ? <strong>{formatPercent(ranking.score, maxMarks)}</strong>
                      : <span className="ear-td-muted">-</span>}
                  </td>
                  <td>
                    {ranking.status === 'completed' && ranking.strikeRate != null ? (
                      <strong>{ranking.strikeRate}%</strong>
                    ) : (
                      <span className="ear-td-muted">-</span>
                    )}
                  </td>
                  <td>{ranking.timeTaken}</td>
                  <td className="ear-td-datetime">{formatDateTime(ranking.startedAt)}</td>
                </tr>
              ))}
            </tbody>
            )}
          </table>

          {/* Pagination */}
          <div className="pagination-container">
            <div className="pagination-info">
              <span>Showing {startIndex} to {endIndex} of {filteredRankings.length} entries</span>
              <Select
                className="page-size-select"
                value={pageSize}
                onChange={(event) => { setPageSize(Number(event.target.value)); setCurrentPage(1); }}
              >
                {[20, 50, 100, 200].map((size) => <option key={size} value={size}>Show {size}</option>)}
              </Select>
            </div>
            <div className="pagination-controls">
              <button type="button" className="pagination-btn" disabled={safePage === 1} onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}>
                <Icon className="ti ti-angle-left" /> Previous
              </button>
              {getPageNumbers(safePage, totalPages).map((page, index) => (
                page === '...'
                  ? <span key={`ellipsis-${index}`} className="pagination-ellipsis">...</span>
                  : (
                    <button
                      key={page}
                      type="button"
                      className={`pagination-btn${safePage === page ? ' active' : ''}`}
                      onClick={() => setCurrentPage(page)}
                    >
                      {page}
                    </button>
                  )
              ))}
              <button type="button" className="pagination-btn" disabled={safePage === totalPages} onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}>
                Next <Icon className="ti ti-angle-right" />
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="ear-empty-state">
          <Icon className="ti ti-search" />
          <h4>No results found</h4>
          {batchFilterActive && membersLoading ? (
            <p>Applying the course / batch filter…</p>
          ) : batchFilterActive && membersError ? (
            <>
              <p>The course / batch filter could not be applied: {membersError}</p>
              <button type="button" className="ear-btn-export" style={{ marginTop: 16 }} onClick={() => setMembersReloadKey((key) => key + 1)}>
                <Icon className="ti ti-reload" /> Retry
              </button>
            </>
          ) : (
            <p>{hasActiveFilters || searchQuery ? 'Try adjusting your search or filters.' : 'No students have attempted this exam yet.'}</p>
          )}
        </div>
      )}

      {/* ══════════════ MODALS ══════════════ */}

      {/* Filter Modal */}
      {showFilterModal && (
        <div className="ear-modal-scrim" role="presentation" onClick={() => setShowFilterModal(false)}>
          <div className="ear-modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <div className="ear-modal-header ear-modal-header-teal">
              <h3><Icon className="ti ti-filter" /> Filter Attempts</h3>
              <button type="button" className="ear-modal-close" onClick={() => setShowFilterModal(false)}>
                <Icon className="ti ti-close" />
              </button>
            </div>
            <div className="ear-modal-body form-modal">
              <div className="asset-form-section">
                <div className="asset-form-section-title"><Icon className="ti ti-info-circle" /> Status</div>
                <div className="asset-form-grid">
                  <label className="field-cell full-span">
                    <div className="float-field float-always">
                      <Select className="float-control" value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setCurrentPage(1); }}>
                        <option value="all">All Status</option>
                        <option value="completed">Completed</option>
                        <option value="in-progress">In Progress</option>
                      </Select>
                      <span className="float-label">Status</span>
                    </div>
                  </label>
                </div>
              </div>

              <div className="asset-form-section">
                <div className="asset-form-section-title"><Icon className="ti ti-calendar" /> Date Range</div>
                <div className="asset-form-grid">
                  <label className="field-cell">
                    <div className="float-field float-always date-custom">
                      <DateInput type="datetime-local" className="float-control" value={dateFrom} onChange={(e) => changeDateFrom(e.target.value)} onClick={openDateTimePicker} onKeyDown={openDateTimePicker} />
                      <span className="float-label">From Date &amp; Time</span>
                      <span className={`date-display ${!dateFrom ? 'is-empty' : ''}`}>{dateFrom ? formatDateTimeLabel(dateFrom) : 'Set Date & Time'}</span>
                    </div>
                  </label>
                  <label className="field-cell">
                    <div className="float-field float-always date-custom">
                      <DateInput type="datetime-local" className="float-control" value={dateTo} min={dateFrom || undefined} aria-invalid={dateRangeNote.type === 'error'} onChange={(e) => changeDateTo(e.target.value)} onClick={openDateTimePicker} onKeyDown={openDateTimePicker} />
                      <span className="float-label">To Date &amp; Time</span>
                      <span className={`date-display ${!dateTo ? 'is-empty' : ''}`}>{dateTo ? formatDateTimeLabel(dateTo) : 'Set Date & Time'}</span>
                    </div>
                  </label>
                </div>
                {dateRangeNote.text ? (
                  <p role={dateRangeNote.type === 'error' ? 'alert' : 'status'} style={{ margin: '8px 0 0', fontSize: 12, fontWeight: 600, color: dateRangeNote.type === 'error' ? 'var(--danger)' : 'var(--muted)' }}>
                    {dateRangeNote.text}
                  </p>
                ) : null}
              </div>

              <div className="asset-form-section">
                <div className="asset-form-section-title"><Icon className="ti ti-book" /> Course &amp; Batch</div>
                <div className="asset-form-grid">
                  <label className="field-cell full-span">
                    <div className="float-field float-always">
                      <Select
                        className="float-control"
                        value={selectedCourseFilter}
                        onChange={(e) => { setSelectedCourseFilter(e.target.value); setSelectedBatchFilters([]); setCurrentPage(1); }}
                      >
                        <option value="">{batchesError ? 'Courses could not be loaded' : batches === null ? 'Loading courses…' : 'All Courses'}</option>
                        {availableCourses.map((course) => <option key={course.id} value={course.id}>{course.name}</option>)}
                      </Select>
                      <span className="float-label">Course</span>
                    </div>
                  </label>
                  <div className="field-cell full-span">
                    <div className={`float-field float-always float-multiselect${!selectedCourseFilter ? ' is-disabled' : ''}`}>
                      <BatchMultiselect
                        batches={filteredBatches}
                        selected={selectedBatchFilters}
                        onChange={(next) => { setSelectedBatchFilters(next); setCurrentPage(1); }}
                        disabled={!selectedCourseFilter}
                      />
                      <span className="float-label">Batch</span>
                    </div>
                  </div>
                  {batchesError && (
                    <div className="field-cell full-span" style={{ fontSize: 12, color: 'var(--danger)' }}>
                      Could not load courses and batches: {batchesError}{' '}
                      <button type="button" className="filter-clear-btn" onClick={loadBatches}>
                        <Icon className="ti ti-reload" /> Retry
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
            <div className="ear-modal-footer">
              <button type="button" className="ear-btn-default" onClick={() => { clearFilters(); }}>Clear Filters</button>
              <button type="button" className="ear-btn-export" onClick={() => setShowFilterModal(false)}>
                <Icon className="ti ti-check" /> Apply Filters
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Export Modal */}
      {showExportModal && (
        <div className="ear-modal-scrim" role="presentation" onClick={() => setShowExportModal(false)}>
          <div className="ear-modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <div className="ear-modal-header ear-modal-header-teal">
              <h3><Icon className="ti ti-download" /> Export Rank List</h3>
              <button type="button" className="ear-modal-close" onClick={() => setShowExportModal(false)}>
                <Icon className="ti ti-close" />
              </button>
            </div>
            <div className="ear-modal-body">
              <div className="ear-modal-center">
                <div className="ear-modal-icon-circle ear-icon-teal">
                  <Icon className="ti ti-file-pdf" style={{ fontSize: 32, color: 'var(--brand-ink)' }} />
                </div>
                <h4 className="ear-modal-heading">Confirm PDF Export</h4>
                <p className="ear-modal-subtext">
                  You are about to export <strong style={{ color: 'var(--brand-ink)' }}>{filteredRankings.length}</strong> record(s) to PDF.
                </p>
                <div className="ear-modal-info-box">
                  <div className="ear-modal-info-title" style={{ justifyContent: 'space-between' }}>
                    <span>
                      <Icon className="ti ti-layout-list" style={{ color: 'var(--brand-ink)', marginRight: 5 }} />
                      <strong>Select columns to include:</strong>
                    </span>
                    <button
                      type="button"
                      className="ear-select-all-btn"
                      onClick={() => setExportColumns(Object.fromEntries(Object.keys(exportColumns).map((k) => [k, true])))}
                    >
                      Select All
                    </button>
                  </div>
                  <div className="ear-export-columns-grid">
                    {Object.keys(exportColumns).map((col) => {
                      const locked = !canToggleColumn(col);
                      return (
                        <label
                          key={col}
                          className={`ear-export-col-label${exportColumns[col] ? ' checked' : ''}${locked ? ' locked' : ''}`}
                        >
                          <input
                            type="checkbox"
                            checked={exportColumns[col]}
                            onChange={() => toggleExportColumn(col)}
                            disabled={locked}
                          />
                          <span>{exportColumnLabels[col]}</span>
                          {locked && <Icon className="ti ti-lock" style={{ fontSize: 10, color: 'var(--muted)', marginLeft: 'auto' }} />}
                        </label>
                      );
                    })}
                  </div>
                  <div className="ear-export-hint">
                    <Icon className="ti ti-info-alt" /> Either Student Name or Roll Number must be selected. Either Rank or Total Score must be selected.
                  </div>
                </div>
                {(hasActiveFilters || searchQuery.trim()) && (
                  <div className="ear-modal-filter-notice">
                    <Icon className="ti ti-filter" style={{ color: 'var(--brand-ink)', fontSize: 18 }} />
                    <div style={{ fontSize: 12, color: 'var(--brand-ink)', lineHeight: 1.5 }}>
                      Only the students who match your search and filters will be exported.
                    </div>
                  </div>
                )}
              </div>
            </div>
            <div className="ear-modal-footer">
              <button type="button" className="ear-btn-default" onClick={() => setShowExportModal(false)}>Cancel</button>
              <button
                type="button"
                className="ear-btn-export"
                onClick={() => {
                  const ok = handleExportPdf();
                  if (ok) {
                    setShowExportModal(false);
                    showToast('success', 'Export Ready', 'Opened the rank list in a new tab — use your browser to save as PDF.');
                  }
                }}
              >
                <Icon className="ti ti-download" /> Export PDF
              </button>
            </div>
          </div>
        </div>
      )}

      {/* View Attempt Modal */}
      {viewAttemptItem && (
        <div className="ear-modal-scrim" role="presentation" onClick={() => setViewAttemptItem(null)}>
          <div className="ear-modal ear-modal-wide" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <div className="ear-modal-header ear-modal-header-teal">
              <h3><Icon className="ti ti-eye" /> Attempt Details</h3>
              <button type="button" className="ear-modal-close" onClick={() => setViewAttemptItem(null)}>
                <Icon className="ti ti-close" />
              </button>
            </div>
            <div className="ear-modal-body">
              <div className="ear-attempt-detail-grid">
                <div className="ear-attempt-detail-group">
                  <div className="ear-attempt-detail-label">Student Name</div>
                  <div className="ear-attempt-detail-value"><strong>{viewAttemptItem.studentName || '—'}</strong></div>
                </div>
                <div className="ear-attempt-detail-group">
                  <div className="ear-attempt-detail-label">Roll Number</div>
                  <div className="ear-attempt-detail-value ear-td-mono">{viewAttemptItem.rollNumber || '—'}</div>
                </div>
                <div className="ear-attempt-detail-group">
                  <div className="ear-attempt-detail-label">Prep Journey</div>
                  <div className="ear-attempt-detail-value">{viewAttemptItem.journeyLabel || '—'}</div>
                </div>
                <div className="ear-attempt-detail-group">
                  <div className="ear-attempt-detail-label">Email</div>
                  <div className="ear-attempt-detail-value">{viewAttemptItem.studentEmail || '—'}</div>
                </div>
                <div className="ear-attempt-detail-group">
                  <div className="ear-attempt-detail-label">Status</div>
                  <div className="ear-attempt-detail-value">
                    <span className={`ear-status-badge ${viewAttemptItem.status === 'completed' ? 'ear-status-completed' : 'ear-status-in-progress'}`}>
                      {viewAttemptItem.status === 'completed' ? 'Completed' : 'In Progress'}
                    </span>
                  </div>
                </div>
                <div className="ear-attempt-detail-group">
                  <div className="ear-attempt-detail-label">Rank</div>
                  <div className="ear-attempt-detail-value">
                    <div className={`ear-rank-badge ${getRankClass(viewAttemptItem.rank)}`}>{viewAttemptItem.rank}</div>
                  </div>
                </div>
                <div className="ear-attempt-detail-group">
                  <div className="ear-attempt-detail-label">Score</div>
                  <div className="ear-attempt-detail-value">
                    {viewAttemptItem.status === 'completed' ? (
                      <span className="ear-score-badge">
                        {viewAttemptItem.score ?? '-'}{viewAttemptItem.score != null && maxMarks > 0 ? ` / ${maxMarks}` : ''}
                      </span>
                    ) : '-'}
                  </div>
                </div>
                <div className="ear-attempt-detail-group">
                  <div className="ear-attempt-detail-label">Percentage</div>
                  <div className="ear-attempt-detail-value">
                    {viewAttemptItem.status === 'completed' && formatPercent(viewAttemptItem.score, maxMarks)
                      ? <strong>{formatPercent(viewAttemptItem.score, maxMarks)}</strong>
                      : '-'}
                  </div>
                </div>
                <div className="ear-attempt-detail-group">
                  <div className="ear-attempt-detail-label">Strike Rate</div>
                  <div className="ear-attempt-detail-value">
                    {viewAttemptItem.status === 'completed' && viewAttemptItem.strikeRate != null ? <strong>{viewAttemptItem.strikeRate}%</strong> : '-'}
                  </div>
                </div>
                <div className="ear-attempt-detail-group">
                  <div className="ear-attempt-detail-label">Time Taken</div>
                  <div className="ear-attempt-detail-value">{viewAttemptItem.timeTaken}</div>
                </div>
                <div className="ear-attempt-detail-group">
                  <div className="ear-attempt-detail-label">Started At</div>
                  <div className="ear-attempt-detail-value">{formatDateTime(viewAttemptItem.startedAt)}</div>
                </div>
                {viewAttemptItem.completedAt && (
                  <div className="ear-attempt-detail-group">
                    <div className="ear-attempt-detail-label">Completed At</div>
                    <div className="ear-attempt-detail-value">{formatDateTime(viewAttemptItem.completedAt)}</div>
                  </div>
                )}
              </div>
            </div>
            <div className="ear-modal-footer">
              <button type="button" className="ear-btn-default" onClick={() => setViewAttemptItem(null)}>Close</button>
            </div>
          </div>
        </div>
      )}

    </section>
  );
}
