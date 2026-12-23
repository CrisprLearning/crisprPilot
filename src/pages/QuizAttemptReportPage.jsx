import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import DateInput from '../components/DatePicker';
import { useLocation, useNavigate } from 'react-router-dom';
import RankPosterFlow from '../components/RankPosterDesigner';
import {
  findQuiz, forceEvaluateQuizAttempts, listAllQuizAttempts, listAllStudentBatches,
  listCandidateIdsInBatches, listQuizInstances, quizError,
} from '../lib/quizApi';
import { formatWindow } from '../components/QuizInstancePanels';
import Icon from '../components/Icon';
import { tilesLoading } from '../components/SummaryTile';
import SearchBar from '../components/SearchBar';
import PrepJourneyFilter, { PrepJourneyTag } from '../components/PrepJourneyFilter';
import { NO_JOURNEY, matchesJourney, parseJourneyKey, journeyLabel } from '../lib/prepJourneys';
import Select from '../components/Select';
import './QuizAttemptReportScope.css';
import { formatInstitute } from '../lib/instituteTime';
import { instituteInputToDate } from '../lib/instituteTime';
import { useToast } from '../lib/toast';

// ─── Helpers ──────────────────────────────────────────────────────────────────
function formatDateTime(value) {
  if (!value) return '-';
  const d = new Date(value);
  return formatInstitute(d.getTime(), { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) || '-';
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

function getScoreClass(pct) {
  if (pct >= 75) return 'score-excellent';
  if (pct >= 50) return 'score-good';
  if (pct >= 25) return 'score-average';
  return 'score-poor';
}

function getRankClass(rank) {
  if (rank === 1) return 'rank-1';
  if (rank === 2) return 'rank-2';
  if (rank === 3) return 'rank-3';
  return 'rank-other';
}

function getSortIcon(col, sortCol, sortDir) {
  if (sortCol !== col) return 'ti-arrows-vertical';
  return sortDir === 'asc' ? 'ti-arrow-up' : 'ti-arrow-down';
}

function getPageNumbers(current, total) {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const pages = [];
  if (current <= 4) {
    pages.push(1, 2, 3, 4, 5, '...', total);
  } else if (current >= total - 3) {
    pages.push(1, '...', total - 4, total - 3, total - 2, total - 1, total);
  } else {
    pages.push(1, '...', current - 1, current, current + 1, '...', total);
  }
  return pages;
}

// ─── BatchMultiSelect ──────────────────────────────────────────────────────────
function BatchMultiSelect({ batches, selected, onChange, disabled }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    function handleClickOutside(e) {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  function toggle(id) {
    if (selected.includes(id)) onChange(selected.filter((s) => s !== id));
    else onChange([...selected, id]);
  }

  function getLabel() {
    if (!selected.length) return 'Select Batches';
    if (selected.length === 1) return batches.find((b) => b.id === selected[0])?.name || '1 selected';
    return `${selected.length} batches selected`;
  }

  return (
    <div className="qar-batch-multiselect" ref={ref}>
      <div
        className={`qar-batch-trigger${disabled ? ' disabled' : ''}`}
        onClick={() => !disabled && setOpen((o) => !o)}
      >
        <span>{getLabel()}</span>
        <span style={{ display: 'flex', alignItems: 'center' }}>
          {selected.length > 0 && <span className="qar-batch-count">{selected.length}</span>}
          <Icon className="ti ti-angle-down" style={{ marginLeft: 8 }} />
        </span>
      </div>
      {open && !disabled && (
        <div className="qar-batch-dropdown">
          <div className="qar-batch-actions">
            <button type="button" className="qar-batch-select-all" onClick={() => onChange(batches.map((b) => b.id))}>Select All</button>
            <button type="button" className="qar-batch-clear-all" onClick={() => onChange([])}>Clear All</button>
          </div>
          {batches.length === 0 ? (
            <div className="qar-batch-empty">No batches available for this course</div>
          ) : (
            batches.map((batch) => (
              <label key={batch.id} className={`qar-batch-item${selected.includes(batch.id) ? ' selected' : ''}`}>
                <input
                  type="checkbox"
                  checked={selected.includes(batch.id)}
                  onChange={() => toggle(batch.id)}
                  onClick={(e) => e.stopPropagation()}
                />
                <span>{batch.label || batch.name}</span>
              </label>
            ))
          )}
        </div>
      )}
    </div>
  );
}

// ─── Export Columns Modal ──────────────────────────────────────────────────────
const ALL_EXPORT_COLS = [
  { key: 'rank', label: 'Rank' },
  { key: 'studentName', label: 'Student Name' },
  { key: 'rollNumber', label: 'Roll Number' },
  { key: 'journey', label: 'Prep Journey' },
  { key: 'totalScore', label: 'Total Score' },
  { key: 'percentage', label: 'Percentage' },
  { key: 'strikeRate', label: 'Strike Rate' },
];

function canToggleColumn(key, exportColumns) {
  // Either Rank or Total Score must be selected
  if (key === 'rank' && !exportColumns.totalScore) return false;
  if (key === 'totalScore' && !exportColumns.rank) return false;
  // Either Student Name or Roll Number must be selected
  if (key === 'studentName' && !exportColumns.rollNumber) return false;
  if (key === 'rollNumber' && !exportColumns.studentName) return false;
  return true;
}

// ─── Main Page ──────────────────────────────────────────────────────────────
export default function QuizAttemptReportPage() {
  const showToast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const quizId = new URLSearchParams(location.search).get('quiz') || '';
  // Which sitting the report is for: an instance id, 'none' (attempts outside
  // any instance) or '' for every attempt. null until the report has loaded.
  const instanceParam = new URLSearchParams(location.search).get('instance');

  const [quiz, setQuiz] = useState(null);
  const [attempts, setAttempts] = useState([]);
  const [instances, setInstances] = useState(null);
  const [scopeInstance, setScopeInstance] = useState(null);
  const [scopeBatchIds, setScopeBatchIds] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  // '' = every journey ranked together; a journey key or NO_JOURNEY = its own rank list.
  const [scopeJourney, setScopeJourney] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [dateRangeNote, setDateRangeNote] = useState({ type: '', text: '' });

  // The range never ends before it starts: a later From moves To along, and
  // a To before From is not taken.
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
  const [selectedCourseFilter, setSelectedCourseFilter] = useState('');
  const [selectedBatchFilters, setSelectedBatchFilters] = useState([]);

  // Batches (with the courses each is enrolled to) for the course / batch
  // filters, and the candidates in the batches being filtered by.
  const [batches, setBatches] = useState(null);
  const [batchesError, setBatchesError] = useState('');
  const [batchMemberIds, setBatchMemberIds] = useState(null);
  const [membersLoading, setMembersLoading] = useState(false);
  const [membersError, setMembersError] = useState('');

  // Table
  const [sortColumn, setSortColumn] = useState('rank');
  const [sortDirection, setSortDirection] = useState('asc');
  const [pageSize, setPageSize] = useState(20);
  const [currentPage, setCurrentPage] = useState(1);

  // Modals
  const [showFilterModal, setShowFilterModal] = useState(false);
  const [showReEvaluateModal, setShowReEvaluateModal] = useState(false);
  const [isReEvaluating, setIsReEvaluating] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [showPosterFlow, setShowPosterFlow] = useState(false);
  const [exportColumns, setExportColumns] = useState({
    rank: true, studentName: true, rollNumber: true, totalScore: true, percentage: true, strikeRate: true,
  });

  const loadReport = useCallback(async () => {
    if (!quizId) {
      setIsLoading(false);
      setLoadError('No quiz was selected. Open a report from the Quiz Listing page.');
      return;
    }
    setIsLoading(true);
    setLoadError('');
    try {
      const [quizRow, attemptRows, overview] = await Promise.all([findQuiz(quizId), listAllQuizAttempts(quizId), listQuizInstances(quizId)]);
      if (!quizRow) {
        setQuiz(null);
        setAttempts([]);
        setLoadError('This quiz was not found.');
        return;
      }
      setQuiz(quizRow);
      setAttempts(attemptRows);
      setInstances(overview);
      // Each instance is ranked on its own, so the report opens on one: the
      // instance asked for, else the first that has attempts. "All attempts"
      // stays a click away.
      setScopeInstance((current) => {
        if (current !== null) return current;
        const known = (id) => id === 'none' || overview.instances.some((instance) => String(instance.id) === id);
        if (instanceParam !== null) return known(instanceParam) ? instanceParam : '';
        const attempted = overview.instances.filter((instance) => instance.attempts > 0);
        const scopes = attempted.length + (overview.unassigned.attempts > 0 ? 1 : 0);
        return scopes > 1 && attempted.length ? String(attempted[0].id) : '';
      });
    } catch (err) {
      const message = quizError(err).message;
      setQuiz(null);
      setAttempts([]);
      setLoadError(message);
      showToast('error', 'Could not load the report', message);
    } finally {
      setIsLoading(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quizId, showToast]);

  useEffect(() => { loadReport(); }, [loadReport]);

  function changeScope(instance) {
    setScopeInstance(instance);
    setScopeBatchIds([]);
    setCurrentPage(1);
    navigate(`/quiz-attempt-report?quiz=${quizId}${instance ? `&instance=${instance}` : ''}`, { replace: true });
  }

  function toggleScopeBatch(batchId) {
    setScopeBatchIds((current) => (current.includes(batchId) ? current.filter((id) => id !== batchId) : [...current, batchId]));
    setCurrentPage(1);
  }

  const scopedInstance = useMemo(
    () => (instances?.instances || []).find((instance) => String(instance.id) === scopeInstance) || null,
    [instances, scopeInstance],
  );
  // The batches of the instance in view, one chip each (a batch on it twice shows once).
  const scopeBatches = useMemo(() => {
    const byId = new Map();
    (scopedInstance?.batches || []).forEach((batch) => {
      if (!batch.batchId) return;
      const seen = byId.get(batch.batchId);
      if (seen) seen.windows.push(batch);
      else byId.set(batch.batchId, { id: batch.batchId, name: batch.batchName, attempts: batch.attempts, windows: [batch] });
    });
    return [...byId.values()];
  }, [scopedInstance]);

  // The attempts of the sitting in view. Ranks, the average and the exports
  // are worked out over these, so each instance has its own rank list, and
  // picking batches ranks those batches among themselves.
  const scopedAttempts = useMemo(() => attempts.filter((a) => {
    if (scopeInstance === 'none') return a.instanceId == null;
    if (scopeInstance && String(a.instanceId) !== scopeInstance) return false;
    if (scopeInstance && scopeBatchIds.length && !scopeBatchIds.includes(a.batchId)) return false;
    return matchesJourney(a.journeyKey, scopeJourney);
  }), [attempts, scopeInstance, scopeBatchIds, scopeJourney]);

  // The prep journeys the attempts were made under. With more than one (or
  // some attempts carrying none) the journey picker narrows the rank list.
  const attemptJourneyKeys = useMemo(() => [...new Set(attempts.map((a) => a.journeyKey).filter(Boolean))], [attempts]);
  const hasUntaggedAttempts = useMemo(() => attempts.some((a) => !a.journeyKey), [attempts]);
  const scopeJourneyLabel = scopeJourney === NO_JOURNEY
    ? 'No journey'
    : scopeJourney ? journeyLabel(parseJourneyKey(scopeJourney)?.type, parseJourneyKey(scopeJourney)?.year) : '';

  const scopeLabel = scopeInstance === 'none'
    ? 'Other attempts'
    : scopedInstance
      ? `${scopedInstance.label}${scopeBatchIds.length ? ` (${scopeBatches.filter((b) => scopeBatchIds.includes(b.id)).map((b) => b.name).join(' + ')})` : ''}`
      : '';
  const reportTitle = `${quiz?.title || ''}${scopeLabel ? ` — ${scopeLabel}` : ''}${scopeJourneyLabel ? ` — ${scopeJourneyLabel}` : ''}`;

  const loadBatches = useCallback(async () => {
    setBatchesError('');
    try {
      setBatches(await listAllStudentBatches());
    } catch (err) {
      const message = quizError(err).message;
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

  const filteredBatchesForCourse = useMemo(
    () => (batches || []).filter((b) => !selectedCourseFilter || b.courses.some((c) => c.id === selectedCourseFilter)),
    [batches, selectedCourseFilter],
  );

  // Attempts carry no course or batch, so a course / batch filter is applied
  // through the members of the batches concerned: the chosen batches, or
  // every batch of the chosen course.
  const memberBatchIds = useMemo(() => {
    if (selectedBatchFilters.length) return selectedBatchFilters;
    if (selectedCourseFilter) return filteredBatchesForCourse.map((b) => b.id);
    return [];
  }, [selectedBatchFilters, selectedCourseFilter, filteredBatchesForCourse]);
  const memberBatchKey = memberBatchIds.join(',');
  const [membersReloadKey, setMembersReloadKey] = useState(0);

  useEffect(() => {
    if (!selectedCourseFilter && !selectedBatchFilters.length) {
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
        const message = quizError(err).message;
        setBatchMemberIds(null);
        setMembersError(message);
        showToast('error', 'Could not apply the batch filter', message);
      })
      .finally(() => { if (!cancelled) setMembersLoading(false); });
    return () => { cancelled = true; };
  }, [memberBatchKey, selectedCourseFilter, selectedBatchFilters.length, membersReloadKey, showToast]);

  const maxMarks = quiz?.maximumMarks || null;

  // Rankings with rank/percentage/timeTaken computed.
  const rankings = useMemo(() => {
    const withResult = (a) => ({
      ...a,
      percentage: maxMarks && a.score != null ? Math.round((a.score / maxMarks) * 100) : null,
      timeTaken: a.startedAt && a.completedAt
        ? `${Math.floor((a.completedAt - a.startedAt) / 60000)} min`
        : '-',
    });
    const ranked = [];
    scopedAttempts
      .filter((a) => a.status === 'completed')
      .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
      .forEach((a, i) => {
        const prev = ranked[i - 1];
        ranked.push({ ...withResult(a), rank: prev && prev.score === a.score ? prev.rank : i + 1 });
      });
    const inProgress = scopedAttempts
      .filter((a) => a.status !== 'completed')
      .map((a) => ({ ...a, rank: '-', percentage: null, timeTaken: '-' }));
    return [...ranked, ...inProgress];
  }, [scopedAttempts, maxMarks]);

  const batchFilterActive = Boolean(selectedCourseFilter || selectedBatchFilters.length);

  const filteredRankings = useMemo(() => {
    let next = [...rankings];
    if (statusFilter !== 'all') next = next.filter((r) => r.status === statusFilter);
    if (batchFilterActive) {
      // Until the members are known (loading, or the lookup failed) nothing
      // can be said to match.
      next = batchMemberIds ? next.filter((r) => batchMemberIds.has(String(r.studentId))) : [];
    }
    if (dateFrom) next = next.filter((r) => r.startedAt && r.startedAt >= (instituteInputToDate(dateFrom)?.getTime() ?? 0));
    if (dateTo) next = next.filter((r) => r.startedAt && r.startedAt <= (instituteInputToDate(dateTo)?.getTime() ?? Infinity));
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      next = next.filter((r) =>
        [r.studentName, r.studentEmail, r.rollNumber].some((v) => String(v || '').toLowerCase().includes(q)),
      );
    }
    next.sort((a, b) => {
      const av = a[sortColumn] ?? '';
      const bv = b[sortColumn] ?? '';
      if (av < bv) return sortDirection === 'asc' ? -1 : 1;
      if (av > bv) return sortDirection === 'asc' ? 1 : -1;
      return 0;
    });
    return next;
  }, [rankings, statusFilter, batchFilterActive, batchMemberIds, dateFrom, dateTo, searchQuery, sortColumn, sortDirection]);

  const totalPages = Math.max(1, Math.ceil(filteredRankings.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const visibleRankings = filteredRankings.slice((safePage - 1) * pageSize, safePage * pageSize);
  // What the PDF export and rank poster are built from.
  const rankListRows = filteredRankings;
  // Only ended attempts can be re-scored.
  const reEvaluateIds = filteredRankings.filter((r) => r.status === 'completed').map((r) => r.id);

  function toggleSort(col) {
    setCurrentPage(1);
    if (sortColumn === col) { setSortDirection((d) => d === 'asc' ? 'desc' : 'asc'); return; }
    setSortColumn(col);
    setSortDirection('asc');
  }

  const completedRows = rankings.filter((r) => r.status === 'completed');
  const completedCount = completedRows.length;
  const inProgressCount = rankings.length - completedCount;
  const scoredRows = completedRows.filter((r) => r.percentage != null);
  const avgScore = scoredRows.length > 0
    ? `${Math.round(scoredRows.reduce((s, r) => s + r.percentage, 0) / scoredRows.length)}%`
    : '—';

  const hasActiveFilters = Boolean(statusFilter !== 'all' || dateFrom || dateTo || selectedCourseFilter || selectedBatchFilters.length);
  const modalFilterCount = (statusFilter !== 'all' ? 1 : 0) + (dateFrom ? 1 : 0) + (dateTo ? 1 : 0) + (selectedCourseFilter ? 1 : 0) + (selectedBatchFilters.length ? 1 : 0);
  const hasModalFilters = modalFilterCount > 0;

  function clearFilters() {
    setStatusFilter('all'); setDateFrom(''); setDateTo(''); setDateRangeNote({ type: '', text: '' });
    setSelectedCourseFilter(''); setSelectedBatchFilters([]); setCurrentPage(1);
  }

  function toggleExportColumn(key) {
    if (!canToggleColumn(key, exportColumns)) return;
    setExportColumns((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  function selectAllExportColumns() {
    setExportColumns({ rank: true, studentName: true, rollNumber: true, journey: true, totalScore: true, percentage: true, strikeRate: true });
  }

  async function handleReEvaluate() {
    if (isReEvaluating || reEvaluateIds.length === 0) return;
    setIsReEvaluating(true);
    try {
      const result = await forceEvaluateQuizAttempts(quiz.id, reEvaluateIds);
      setShowReEvaluateModal(false);
      showToast(
        Number(result.failed) > 0 ? 'error' : 'success',
        'Re-evaluation Complete',
        `${result.processed} of ${result.totalRequested} attempt(s) were re-evaluated${Number(result.failed) > 0 ? `; ${result.failed} could not be.` : '.'}`,
      );
      await loadReport();
    } catch (err) {
      showToast('error', 'Re-evaluation failed', quizError(err).message);
    } finally {
      setIsReEvaluating(false);
    }
  }

  const scoreText = (r) => (r.score == null ? '-' : `${r.score}${maxMarks ? `/${maxMarks}` : ''}`);

  // Build a printable HTML rank-list and open it in a new tab so the browser's
  // "Save as PDF" can capture it (no PDF dependency in the project).
  function handleExportPdf() {
    const cols = ALL_EXPORT_COLS.filter((c) => exportColumns[c.key]);
    if (cols.length === 0) return;

    const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (ch) => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]
    ));

    const cellValue = (r, key) => {
      switch (key) {
        case 'rank': return r.rank;
        case 'studentName': return r.studentName;
        case 'rollNumber': return r.rollNumber;
        case 'journey': return r.journeyLabel || '-';
        case 'totalScore': return r.status === 'completed' ? scoreText(r) : '-';
        case 'percentage': return r.status === 'completed' && r.percentage != null ? `${r.percentage}%` : '-';
        case 'strikeRate': return r.status === 'completed' && r.strikeRate != null ? `${r.strikeRate}%` : '-';
        default: return '';
      }
    };

    const headRow = cols.map((c) => `<th>${esc(c.label)}</th>`).join('');
    const bodyRows = rankListRows.map((r) => (
      `<tr>${cols.map((c) => `<td>${esc(cellValue(r, c.key))}</td>`).join('')}</tr>`
    )).join('');

    const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(reportTitle)} — Rank List</title>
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
  <h1>${esc(reportTitle)} — Rank List</h1>
  <div class="meta">${rankListRows.length} record(s) · Generated ${formatInstitute(Date.now())}</div>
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

  const show = (value, suffix = '') => (value == null || value === '' ? '—' : `${value}${suffix}`);

  if (loadError) {
    return (
      <div className="quiz-attempt-report-page data-table-page">
        <div className="qar-empty-state" role="alert">
          <Icon className="ti ti-alert" />
          <h4>Could not load the report</h4>
          <p>{loadError}</p>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'center', marginTop: 16 }}>
            <button type="button" className="qar-back-btn" onClick={() => navigate('/quiz-listing')}>
              <Icon className="ti ti-arrow-left" /> Back
            </button>
            {quizId && (
              <button type="button" className="page-action-button" onClick={loadReport}>
                <Icon className="ti ti-reload" /> Retry
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="quiz-attempt-report-page data-table-page">

      {/* ── Quiz Header Card ── */}
      <div className="qar-header-card">
        <div className="qar-header-top">
          <div className="qar-header-main">
            <h2><Icon className="ti ti-bar-chart" /> {quiz ? quiz.title || '—' : 'Loading…'}</h2>
            <p className="qar-description">{quiz?.description}</p>
          </div>

          <div className="qar-header-info-group">
            <div className="qar-info-item">
              <div className="qar-info-icon"><Icon className="ti ti-help-alt" /></div>
              <div className="qar-info-content">
                <div className="qar-info-label">Questions</div>
                <div className="qar-info-value">{show(quiz?.totalQuestions)}</div>
              </div>
            </div>
            <div className="qar-info-item">
              <div className="qar-info-icon"><Icon className="ti ti-timer" /></div>
              <div className="qar-info-content">
                <div className="qar-info-label">Duration</div>
                <div className="qar-info-value">{show(quiz?.duration, ' min')}</div>
              </div>
            </div>
            <div className="qar-info-item">
              <div className="qar-info-icon"><Icon className="ti ti-cup" /></div>
              <div className="qar-info-content">
                <div className="qar-info-label">Max Marks</div>
                <div className="qar-info-value">{show(quiz?.maximumMarks)}</div>
              </div>
            </div>
            <div className="qar-info-item">
              <div className="qar-info-icon"><Icon className="ti ti-info-alt" /></div>
              <div className="qar-info-content">
                <div className="qar-info-label">Status</div>
                <div className="qar-info-value">{quiz ? (quiz.active ? 'Published' : 'Inactive') : '—'}</div>
              </div>
            </div>
          </div>

          <div className="qar-header-actions">
            <button type="button" className="qar-back-btn" onClick={() => navigate('/quiz-listing')}>
              <Icon className="ti ti-arrow-left" /> Back
            </button>
          </div>
        </div>

        {/* Stats Row */}
        <div className="qar-header-body">
          <div className="qar-stats-row" {...tilesLoading(isLoading)}>
            <div className="qar-stat-card">
              <div className="qar-stat-icon indigo"><Icon className="ti ti-user" /></div>
              <div className="qar-stat-info">
                <h3>{isLoading ? '—' : rankings.length}</h3>
                <p>Total Attempts</p>
              </div>
            </div>
            <div className="qar-stat-card">
              <div className="qar-stat-icon green"><Icon className="ti ti-check" /></div>
              <div className="qar-stat-info">
                <h3>{isLoading ? '—' : completedCount}</h3>
                <p>Completed</p>
              </div>
            </div>
            <div className="qar-stat-card">
              <div className="qar-stat-icon orange"><Icon className="ti ti-timer" /></div>
              <div className="qar-stat-info">
                <h3>{isLoading ? '—' : inProgressCount}</h3>
                <p>In Progress</p>
              </div>
            </div>
            <div className="qar-stat-card">
              <div className="qar-stat-icon teal"><Icon className="ti ti-bar-chart" /></div>
              <div className="qar-stat-info">
                <h3>{avgScore}</h3>
                <p>Avg Score</p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ── Which sitting: instance tabs, then the batches of the instance ── */}
      {instances && (instances.instances.length > 0) ? (
        <div className="qar-scope" data-testid="quiz-report-scope">
          <div className="section-tabs qar-scope-tabs" role="tablist" aria-label="Quiz instance">
            {instances.instances.map((instance) => (
              <button
                key={instance.id}
                type="button"
                role="tab"
                aria-selected={scopeInstance === String(instance.id)}
                onClick={() => changeScope(String(instance.id))}
              >
                {instance.label} <span>{instance.attempts}</span>
              </button>
            ))}
            {instances.unassigned.attempts > 0 ? (
              <button type="button" role="tab" aria-selected={scopeInstance === 'none'} onClick={() => changeScope('none')} title="Attempts made outside any instance: through a course, or before the quiz was put on batches">
                Other attempts <span>{instances.unassigned.attempts}</span>
              </button>
            ) : null}
            <button type="button" role="tab" aria-selected={scopeInstance === ''} onClick={() => changeScope('')}>
              All attempts <span>{attempts.length}</span>
            </button>
          </div>

          {scopedInstance ? (
            <div className="qar-scope-batches">
              <span className="qar-scope-label">Batches</span>
              <button type="button" className={`qar-scope-chip${scopeBatchIds.length === 0 ? ' active' : ''}`} aria-pressed={scopeBatchIds.length === 0} onClick={() => { setScopeBatchIds([]); setCurrentPage(1); }}>
                All <span className="qar-scope-count">{scopedInstance.attempts}</span>
              </button>
              {scopeBatches.map((batch) => (
                <button
                  key={batch.id}
                  type="button"
                  className={`qar-scope-chip${scopeBatchIds.includes(batch.id) ? ' active' : ''}`}
                  aria-pressed={scopeBatchIds.includes(batch.id)}
                  title={batch.windows.map((w) => (w.removed ? 'No longer on this instance' : formatWindow(w.startAt, w.endAt))).join(' · ')}
                  onClick={() => toggleScopeBatch(batch.id)}
                >
                  {batch.name} <span className="qar-scope-count">{batch.attempts}</span>
                </button>
              ))}
              <span className="qar-scope-hint">
                {scopeBatchIds.length
                  ? 'Ranks and the average are among the batches picked.'
                  : `Ranks and the average are for ${scopedInstance.label} only.`}
              </span>
            </div>
          ) : scopeInstance === '' && instances.instances.length + (instances.unassigned.attempts > 0 ? 1 : 0) > 1 ? (
            <div className="qar-scope-batches">
              <span className="qar-scope-hint">Every attempt on this quiz, ranked together across its instances. Pick an instance for its own rank list.</span>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* ── Filter Bar (standard) ── */}
      <div className="filter-bar">
        <SearchBar value={searchQuery} onChange={(text) => { setSearchQuery(text); setCurrentPage(1); }} placeholder="Search by student name or email..." />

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
          <Icon className="ti ti-filter" /> Filters
          {hasModalFilters && <span className="filter-count">{modalFilterCount}</span>}
        </button>

        {hasActiveFilters && (
          <button type="button" className="filter-clear-btn" onClick={clearFilters}>
            <Icon className="ti ti-close" /> Clear
          </button>
        )}

        <div className="qar-action-btns" style={{ marginLeft: 'auto' }}>
          <button
            type="button"
            className="qar-btn-reevaluate"
            disabled={reEvaluateIds.length === 0}
            onClick={() => setShowReEvaluateModal(true)}
          >
            <Icon className="ti ti-reload" /> Re-evaluate Responses
          </button>
          <button
            type="button"
            className="qar-btn-export"
            disabled={rankListRows.length === 0}
            onClick={() => setShowExportModal(true)}
          >
            <Icon className="ti ti-download" /> Export Rank List to PDF
          </button>
          <button
            type="button"
            className="qar-btn-poster"
            title="Create rank poster"
            aria-label="Create rank poster"
            disabled={rankListRows.length === 0}
            onClick={() => setShowPosterFlow(true)}
          >
            <Icon className="ti ti-cup" />
          </button>
        </div>
      </div>

      {/* ── Rank Table ── */}
      {isLoading ? (
        <div className="students-table-container">
          <table className="students-table qar-loading">
            <thead><tr>{[...Array(10)].map((_, i) => <th key={i}><div className="qar-skel qar-skel-th" /></th>)}</tr></thead>
            <tbody>
              {[...Array(8)].map((_, i) => (
                <tr key={i}>
                  {[...Array(9)].map((_, j) => (
                    <td key={j}><div className={`qar-skel qar-skel-td${j === 1 ? ' wide' : ''}`} /></td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : filteredRankings.length > 0 ? (
        <div className="students-table-container qar-rank-table">
          <table className="students-table">
            <thead>
              <tr>
                <th className={`sortable${sortColumn === 'rank' ? ' active' : ''}`} style={{ width: 80 }} onClick={() => toggleSort('rank')}>
                  Rank <Icon className={`ti ${getSortIcon('rank', sortColumn, sortDirection)} sort-icon`} />
                </th>
                <th className={`sortable${sortColumn === 'studentName' ? ' active' : ''}`} onClick={() => toggleSort('studentName')}>
                  Student Name <Icon className={`ti ${getSortIcon('studentName', sortColumn, sortDirection)} sort-icon`} />
                </th>
                <th className={`sortable${sortColumn === 'rollNumber' ? ' active' : ''}`} onClick={() => toggleSort('rollNumber')}>
                  Roll Number <Icon className={`ti ${getSortIcon('rollNumber', sortColumn, sortDirection)} sort-icon`} />
                </th>
                <th>Prep Journey</th>
                <th>Email</th>
                <th>Status</th>
                <th>Score</th>
                <th className={`sortable${sortColumn === 'percentage' ? ' active' : ''}`} onClick={() => toggleSort('percentage')}>
                  Percentage <Icon className={`ti ${getSortIcon('percentage', sortColumn, sortDirection)} sort-icon`} />
                </th>
                <th>Time Taken</th>
                <th>Started At</th>
              </tr>
            </thead>
            <tbody>
              {visibleRankings.map((r) => (
                <tr key={r.id}>
                  <td>
                    <div className={`qar-rank-badge ${getRankClass(r.rank)}`}>{r.rank}</div>
                  </td>
                  <td><strong>{r.studentName || '—'}</strong></td>
                  <td className="qar-roll">{r.rollNumber || '—'}</td>
                  <td>{r.journeyLabel ? <PrepJourneyTag label={r.journeyLabel} /> : <span className="qar-muted">—</span>}</td>
                  <td className="qar-email">{r.studentEmail || '—'}</td>
                  <td>
                    <span className={`qar-status-badge${r.status === 'completed' ? ' status-completed' : ' status-in-progress'}`}>
                      {r.status === 'completed' ? 'Completed' : 'In Progress'}
                    </span>
                  </td>
                  <td>
                    {r.status === 'completed' && r.score != null ? (
                      <span className={`qar-score-badge ${r.percentage != null ? getScoreClass(r.percentage) : ''}`}>
                        {scoreText(r)}
                      </span>
                    ) : <span className="qar-muted">-</span>}
                  </td>
                  <td>
                    {r.status === 'completed' && r.percentage != null
                      ? <strong>{r.percentage}%</strong>
                      : <span className="qar-muted">-</span>}
                  </td>
                  <td>
                    {r.status === 'completed' ? r.timeTaken : <span className="qar-muted">-</span>}
                  </td>
                  <td className="qar-datetime">{formatDateTime(r.startedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          {/* Pagination */}
          <div className="pagination-container">
            <div className="pagination-info">
              <span>
                Showing {(safePage - 1) * pageSize + 1} to {Math.min(safePage * pageSize, filteredRankings.length)} of {filteredRankings.length} entries
              </span>
              <Select className="page-size-select" value={pageSize} onChange={(e) => { setPageSize(Number(e.target.value)); setCurrentPage(1); }}>
                {[20, 50, 100, 200].map((s) => <option key={s} value={s}>Show {s}</option>)}
              </Select>
            </div>
            <div className="pagination-controls">
              <button type="button" className="pagination-btn" disabled={safePage === 1} onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}>
                <Icon className="ti ti-angle-left" /> Previous
              </button>
              {getPageNumbers(safePage, totalPages).map((page, idx) =>
                page === '...' ? (
                  <span key={`ellipsis-${idx}`} className="pagination-ellipsis">...</span>
                ) : (
                  <button
                    key={page}
                    type="button"
                    className={`pagination-btn${safePage === page ? ' active' : ''}`}
                    onClick={() => setCurrentPage(page)}
                  >
                    {page}
                  </button>
                ),
              )}
              <button type="button" className="pagination-btn" disabled={safePage === totalPages} onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}>
                Next <Icon className="ti ti-angle-right" />
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="qar-empty-state">
          <Icon className="ti ti-search" />
          <h4>No results found</h4>
          {batchFilterActive && membersLoading ? (
            <p>Applying the course / batch filter…</p>
          ) : batchFilterActive && membersError ? (
            <>
              <p>The course / batch filter could not be applied: {membersError}</p>
              <button type="button" className="page-action-button" style={{ marginTop: 16 }} onClick={() => setMembersReloadKey((key) => key + 1)}>
                <Icon className="ti ti-reload" /> Retry
              </button>
            </>
          ) : hasActiveFilters || searchQuery
            ? <p>Try adjusting your search or filters.</p>
            : <p>No students have attempted this quiz yet.</p>}
        </div>
      )}

      {/* ── Rank Poster (type chooser → designer) ── */}
      <RankPosterFlow
        open={showPosterFlow}
        rankings={rankListRows}
        maxMarks={maxMarks}
        title={reportTitle}
        hasActiveFilters={hasActiveFilters || Boolean(searchQuery.trim())}
        onClose={() => setShowPosterFlow(false)}
        onExported={(how) => showToast('success', how === 'copy' ? 'Poster Copied' : 'Poster Downloaded', how === 'copy' ? 'The poster image is on your clipboard.' : 'The poster PNG has been saved.')}
      />

      {/* ── Filter Modal ── */}
      {showFilterModal && (
        <div className="crispr-modal-backdrop active" onClick={() => setShowFilterModal(false)}>
          <div className="crispr-modal-dialog" style={{ maxWidth: 560 }} onClick={(e) => e.stopPropagation()}>
            <div className="crispr-modal-header">
              <h3><Icon className="ti ti-filter" /> Filter Attempts</h3>
              <button className="crispr-modal-close" onClick={() => setShowFilterModal(false)}>
                <Icon className="ti ti-close" />
              </button>
            </div>
            <div className="crispr-modal-body form-modal">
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
                        {availableCourses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                      </Select>
                      <span className="float-label">Course</span>
                    </div>
                  </label>
                  <div className="field-cell full-span">
                    <div className={`float-field float-always float-multiselect${!selectedCourseFilter ? ' is-disabled' : ''}`}>
                      <BatchMultiSelect
                        batches={filteredBatchesForCourse}
                        selected={selectedBatchFilters}
                        onChange={(val) => { setSelectedBatchFilters(val); setCurrentPage(1); }}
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
            <div className="crispr-modal-footer">
              <button type="button" className="crispr-btn crispr-btn-default" onClick={clearFilters}>
                <Icon className="ti ti-reload" /> Clear Filters
              </button>
              <button type="button" className="crispr-btn crispr-btn-primary" onClick={() => setShowFilterModal(false)}>
                <Icon className="ti ti-check" /> Apply Filters
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Re-evaluate Modal ── */}
      {showReEvaluateModal && (
        <div className="crispr-modal-backdrop active" onClick={() => setShowReEvaluateModal(false)}>
          <div className="crispr-modal-dialog" style={{ maxWidth: 500 }} onClick={(e) => e.stopPropagation()}>
            <div className="crispr-modal-header" style={{ background: 'linear-gradient(135deg, #f39c12 0%, #e67e22 100%)' }}>
              <h3><Icon className="ti ti-reload" /> Confirm Re-evaluation</h3>
              <button className="crispr-modal-close" onClick={() => setShowReEvaluateModal(false)}>
                <Icon className="ti ti-close" />
              </button>
            </div>
            <div className="crispr-modal-body">
              <div className="qar-modal-center">
                <div className="qar-modal-icon warning">
                  <Icon className="ti ti-alert" style={{ fontSize: 32, color: 'var(--warning)' }} />
                </div>
                <h4 className="qar-modal-title">Re-evaluate all student attempts?</h4>
                <p className="qar-modal-desc">
                  This will re-evaluate <strong style={{ color: 'var(--brand-ink)' }}>{reEvaluateIds.length}</strong> completed
                  attempt(s) based on the current answer keys.
                </p>
                <div className="qar-info-box">
                  <div className="qar-info-box-title">
                    <Icon className="ti ti-info-circle" style={{ color: 'var(--brand-ink)' }} />
                    <strong>What this does:</strong>
                  </div>
                  <ul>
                    <li>Recalculates scores for the completed attempts in the current filter</li>
                    <li>Updates rankings based on new scores</li>
                    <li>Reflects any changes made to answer keys</li>
                  </ul>
                </div>
                <div className="qar-warning-box">
                  <Icon className="ti ti-alert-circle" style={{ color: 'var(--warning)', fontSize: 18, marginTop: 2 }} />
                  <div>
                    <strong>Note:</strong> This action cannot be undone. Attempts still in progress are not re-evaluated.
                  </div>
                </div>
              </div>
            </div>
            <div className="crispr-modal-footer">
              <button type="button" className="crispr-btn crispr-btn-default" onClick={() => setShowReEvaluateModal(false)}>Cancel</button>
              <button
                type="button"
                className="crispr-btn crispr-btn-warning"
                disabled={isReEvaluating}
                onClick={handleReEvaluate}
              >
                <Icon className="ti ti-check" /> {isReEvaluating ? 'Re-evaluating…' : 'Yes, Re-evaluate'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Export Modal ── */}
      {showExportModal && (
        <div className="crispr-modal-backdrop active" onClick={() => setShowExportModal(false)}>
          <div className="crispr-modal-dialog" style={{ maxWidth: 500 }} onClick={(e) => e.stopPropagation()}>
            <div className="crispr-modal-header" style={{ background: 'linear-gradient(135deg, #005f73 0%, #005a6b 100%)' }}>
              <h3><Icon className="ti ti-download" /> Export Rank List</h3>
              <button className="crispr-modal-close" onClick={() => setShowExportModal(false)}>
                <Icon className="ti ti-close" />
              </button>
            </div>
            <div className="crispr-modal-body">
              <div className="qar-modal-center">
                <div className="qar-modal-icon teal">
                  <Icon className="ti ti-file-pdf" style={{ fontSize: 32, color: 'var(--brand-ink)' }} />
                </div>
                <h4 className="qar-modal-title">Confirm PDF Export</h4>
                <p className="qar-modal-desc">
                  You are about to export <strong style={{ color: 'var(--brand-ink)' }}>{rankListRows.length}</strong> record(s) to PDF.
                </p>
                <div className="qar-info-box">
                  <div className="qar-export-col-header">
                    <span>
                      <Icon className="ti ti-layout-list" style={{ color: 'var(--brand-ink)', marginRight: 5 }} />
                      <strong>Select columns to include:</strong>
                    </span>
                    <button type="button" className="qar-select-all-btn" onClick={selectAllExportColumns}>Select All</button>
                  </div>
                  <div className="qar-export-cols-grid">
                    {ALL_EXPORT_COLS.map(({ key, label }) => {
                      const locked = !canToggleColumn(key, exportColumns);
                      return (
                        <label
                          key={key}
                          className={`qar-export-col-item${exportColumns[key] ? ' checked' : ''}${locked ? ' locked' : ''}`}
                        >
                          <input
                            type="checkbox"
                            checked={exportColumns[key]}
                            onChange={() => toggleExportColumn(key)}
                            disabled={locked}
                          />
                          <span>{label}</span>
                          {locked && <Icon className="ti ti-lock" title="Required — see note below" />}
                        </label>
                      );
                    })}
                  </div>
                  <div className="qar-export-note">
                    <Icon className="ti ti-info-circle" />
                    <span>Either Student Name or Roll Number must be selected. Either Rank or Total Score must be selected.</span>
                  </div>
                </div>
                {(hasActiveFilters || searchQuery.trim()) && (
                  <div className="qar-filter-notice">
                    <Icon className="ti ti-filter" style={{ color: 'var(--brand-ink)', fontSize: 18, marginTop: 2 }} />
                    <div><strong>Note:</strong> Only the students who match your search and filters will be exported.</div>
                  </div>
                )}
              </div>
            </div>
            <div className="crispr-modal-footer">
              <button type="button" className="crispr-btn crispr-btn-default" onClick={() => setShowExportModal(false)}>Cancel</button>
              <button
                type="button"
                className="crispr-btn crispr-btn-primary"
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
    </div>
  );
}
