import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import FilterDropdown from '../components/FilterDropdown';
import HeaderActions from '../components/HeaderActions';
import Icon from '../components/Icon';
import SelectDropdown from '../components/SelectDropdown';
import ToastRegion from '../components/ToastRegion';
import { BuildPlanDrawer, CoverageLogDrawer, EditPlanDrawer, ExamDateDrawer, MarkCoverageDrawer } from '../components/coverage/CoveragePanels';
import { apiError } from '../lib/api';
import { getCoverageOverview, getCoverageTracker } from '../lib/syllabusCoverageApi';
import {
  EXAM_DATE_SOURCE, UNIT_STATUS, formatDate, formatHours, formatMoment, overviewSheet, trackerSheet, verdictRank, verdictTone,
} from '../lib/syllabusCoverageModel';
import { downloadXlsx } from '../lib/xlsxExport';
import './OrdersPage.css';
import '../components/RefundPanels.css';
import './SyllabusCoveragePage.css';

// Academics → Syllabus Coverage. Without ?batch it lists every active batch
// the admin may see (percent covered, verdict against the exam date, the
// subject furthest behind). With ?batch=ID it is that batch's tracker: the
// plan, what was taught, the pace and the projected finish.

function Bar({ percent, tone = 'brand', label }) {
  const width = Math.max(0, Math.min(100, Number(percent) || 0));
  return (
    <div className={`sc-bar is-${tone}`} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={width} aria-label={label}>
      <span style={{ width: `${width}%` }} />
    </div>
  );
}

// The shared summary card of the Orders pages.
function StatCard({ icon, tone, value, label, note }) {
  return (
    <div className="stat-card">
      <div className={`stat-icon ${tone}`}><Icon className={`ti ${icon}`} /></div>
      <div className="stat-info"><h3>{value}</h3><p>{label}</p>{note ? <p className="sc-stat-note">{note}</p> : null}</div>
    </div>
  );
}

function Verdict({ verdict }) {
  if (!verdict) return null;
  return <span className={`sc-pill is-${verdictTone(verdict)}`}>{verdict.label}</span>;
}

function useToasts() {
  const [toasts, setToasts] = useState([]);
  const nextId = useRef(0);
  const push = useCallback((type, title, message) => {
    nextId.current += 1;
    const id = nextId.current;
    setToasts((cur) => [...cur, { id, type, title, message }]);
    window.setTimeout(() => setToasts((cur) => cur.filter((t) => t.id !== id)), 5000);
  }, []);
  const dismiss = useCallback((id) => setToasts((cur) => cur.filter((t) => t.id !== id)), []);
  return { toasts, push, dismiss };
}

export default function SyllabusCoveragePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const batchId = /^\d+$/.test(searchParams.get('batch') || '') ? Number(searchParams.get('batch')) : null;
  const { toasts, push, dismiss } = useToasts();

  const openBatch = useCallback((id) => {
    setSearchParams((cur) => {
      const next = new URLSearchParams(cur);
      if (id) next.set('batch', String(id)); else next.delete('batch');
      return next;
    });
  }, [setSearchParams]);

  return (
    <section className="syllabus-coverage-page orders-page refunds-page data-table-page">
      <ToastRegion toasts={toasts} onDismiss={dismiss} />
      {batchId
        ? <Tracker key={batchId} batchId={batchId} openBatch={openBatch} toast={push} />
        : <Overview openBatch={openBatch} toast={push} />}
    </section>
  );
}

// ── Overview: every active batch ─────────────────────────────────────────────

const SORTS = {
  name: (row) => row.name.toLowerCase(),
  percent: (row) => (row.hasPlan ? row.percent : -1),
  pace: (row) => (row.hasPlan ? row.weeklyMinutes : -1),
  finish: (row) => row.projectedFinish || '9999',
  exam: (row) => row.examDate || '9999',
  verdict: (row) => verdictRank(row.verdict),
  behind: (row) => (row.hasPlan ? row.unitsBehind : -1),
};

function Overview({ openBatch, toast }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [search, setSearch] = useState('');
  const [locationId, setLocationId] = useState('');
  const [courseId, setCourseId] = useState('');
  const [instructorId, setInstructorId] = useState('');
  const [sortBy, setSortBy] = useState('verdict');
  const [sortDir, setSortDir] = useState('desc');
  const [reloadKey, setReloadKey] = useState(0);
  const filterLists = useRef(null);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    getCoverageOverview({ locationId, courseId, instructorId })
      .then((answer) => {
        if (!alive) return;
        // The filter lists come with every answer and do not depend on the
        // filters, so the first one is kept.
        if (!filterLists.current) filterLists.current = answer.filters;
        setData(answer);
        setLoadError('');
      })
      .catch((err) => { if (alive) setLoadError(apiError(err, 'Could not load the syllabus coverage.').message); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [locationId, courseId, instructorId, reloadKey]);

  const lists = filterLists.current || { locations: [], courses: [], instructors: [] };
  const anyFilter = Boolean(search || locationId || courseId || instructorId);
  const clearAll = () => { setSearch(''); setLocationId(''); setCourseId(''); setInstructorId(''); };

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = (data?.rows || []).filter((row) => !q
      || `${row.name} ${row.locationName || ''} ${(row.courses || []).map((c) => c.title).join(' ')} ${row.mostBehind?.subject || ''}`.toLowerCase().includes(q));
    const key = SORTS[sortBy] || SORTS.verdict;
    const sign = sortDir === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      const x = key(a);
      const y = key(b);
      if (x < y) return -sign;
      if (x > y) return sign;
      return a.name.localeCompare(b.name);
    });
  }, [data, search, sortBy, sortDir]);

  const counts = useMemo(() => {
    const all = data?.rows || [];
    return {
      total: all.length,
      onTrack: all.filter((r) => r.verdict?.code === 'on_track' || r.verdict?.code === 'done').length,
      late: all.filter((r) => r.verdict?.code === 'late').length,
      noPlan: all.filter((r) => !r.hasPlan).length,
    };
  }, [data]);

  function toggleSort(key) {
    if (sortBy === key) setSortDir((dir) => (dir === 'asc' ? 'desc' : 'asc'));
    else { setSortBy(key); setSortDir(key === 'name' || key === 'finish' || key === 'exam' ? 'asc' : 'desc'); }
  }
  const sortIcon = (key) => (sortBy !== key ? 'ti-arrows-vertical' : sortDir === 'asc' ? 'ti-arrow-up' : 'ti-arrow-down');
  const th = (key, label, className = '') => (
    <th className={`sortable ${className} ${sortBy === key ? 'active' : ''}`} onClick={() => toggleSort(key)} aria-sort={sortBy === key ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}>
      {label} <Icon className={`sort-icon ti ${sortIcon(key)}`} />
    </th>
  );

  async function exportXlsx() {
    try {
      await downloadXlsx(`syllabus-coverage-${data?.today || 'export'}.xlsx`, overviewSheet(rows));
      toast('success', 'Exported', `${rows.length} batch${rows.length === 1 ? '' : 'es'} written to Excel.`);
    } catch (err) {
      toast('error', 'Export failed', err?.message || 'Could not build the Excel file.');
    }
  }

  const options = (all, list, label = 'name') => [{ value: '', label: all }, ...list.map((item) => ({ value: String(item.id), label: item[label] }))];

  return (
    <>
      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="ti ti-list-check" /></span>
          <div>
            <h2>Syllabus Coverage</h2>
            <p>How much of its planned syllabus each active batch has been taught, and whether it will finish before the exam.</p>
          </div>
        </div>
        <HeaderActions
          actions={[
            { key: 'xlsx', icon: 'ti-download', label: 'Export to Excel (.xlsx)', note: `${rows.length} batch${rows.length === 1 ? '' : 'es'}, filters and sorting applied`, disabled: !rows.length, onSelect: exportXlsx },
            { key: 'refresh', icon: 'ti-reload', label: 'Refresh', disabled: loading, onSelect: () => setReloadKey((n) => n + 1) },
          ]}
        />
      </div>

      <div className="orders-stats-row" aria-live="polite">
        <StatCard icon="ti-layers" tone="teal" value={data ? counts.total : '…'} label="Active batches" note={anyFilter && (locationId || courseId || instructorId) ? 'Matching the filters' : 'That you can see'} />
        <StatCard icon="ti-check" tone="green" value={data ? counts.onTrack : '…'} label="On track" note="Will finish before the exam" />
        <StatCard icon="ti-alert" tone="red" value={data ? counts.late : '…'} label="Running late" note="Will finish after the exam" />
        <StatCard icon="ti-list-check" tone="orange" value={data ? counts.noPlan : '…'} label="No plan yet" note="Open the batch to build one" />
      </div>

      <div className="filter-bar payments-filter-bar">
        <div className="search-wrapper">
          <Icon className={`ti ${search ? 'ti-close' : 'ti-search'}`} onClick={() => setSearch('')} />
          <input type="text" className="search-input" placeholder="Search by batch, centre, course or subject..." value={search} maxLength={80} onChange={(event) => setSearch(event.target.value)} aria-label="Search batches" />
        </div>
        <FilterDropdown label="All Centres" ariaLabel="Filter by centre" value={locationId} options={options('All Centres', lists.locations)} onChange={setLocationId} maxHeight="320px" />
        <FilterDropdown label="All Courses" ariaLabel="Filter by course" value={courseId} options={options('All Courses', lists.courses, 'title')} onChange={setCourseId} maxHeight="320px" />
        <FilterDropdown label="All Instructors" ariaLabel="Filter by instructor" value={instructorId} options={options('All Instructors', lists.instructors)} onChange={setInstructorId} maxHeight="320px" />
        {anyFilter ? <button type="button" className="payments-clear-btn" onClick={clearAll}><Icon className="ti ti-close" /> Clear</button> : null}
      </div>

      {!loading && loadError ? (
        <div className="empty-state" role="alert">
          <Icon className="ti ti-alert" />
          <h4>Could Not Load Syllabus Coverage</h4>
          <p>{loadError} <button type="button" onClick={() => setReloadKey((n) => n + 1)}>Retry</button></p>
        </div>
      ) : null}

      {!loading && !loadError && rows.length === 0 ? (
        <div className="empty-state">
          <Icon className="ti ti-list-check" />
          <h4>{anyFilter ? 'No Batches Found' : 'No Active Batches'}</h4>
          {anyFilter
            ? <p>No batch matches your search or filters. <button type="button" onClick={clearAll}>Clear all filters</button></p>
            : <p>Coverage is tracked for active batches. There is none you can see yet.</p>}
        </div>
      ) : null}

      {!loadError && (loading || rows.length > 0) ? (
        <div className="students-table-container">
            <table className={`students-table sc-table sc-overview${loading ? ' thead-loading' : ''}`} data-testid="sc-overview-table">
              <thead>
                <tr>
                  {th('name', 'Batch')}
                  <th>Course</th>
                  {th('percent', 'Covered')}
                  {th('pace', 'Pace')}
                  {th('finish', 'Projected Finish')}
                  {th('exam', 'Exam Date')}
                  {th('verdict', 'Verdict')}
                  {th('behind', 'Units Behind', 'sc-num')}
                  <th>Most-Behind Subject</th>
                  <th className="center-align actions-column">Actions</th>
                </tr>
              </thead>
              <tbody>
                {loading && !rows.length ? <tr><td colSpan={10} className="sc-loading">Loading…</td></tr> : null}
                {rows.map((row) => (
                  <tr key={row.batchId} className="sc-row" onClick={() => openBatch(row.batchId)}>
                    <td>
                      <button type="button" className="payments-order-link" onClick={(event) => { event.stopPropagation(); openBatch(row.batchId); }}>{row.name}</button>
                      <span className="sc-sub">{row.locationName || (row.type === 'ONLINE' ? 'Online' : 'No centre')}</span>
                    </td>
                    <td className="sc-col-course"><span className="sc-clip" title={(row.courses || []).map((c) => c.title).join(', ') || undefined}>{(row.courses || []).map((c) => c.title).join(', ') || '—'}</span></td>
                    <td className="sc-progress-cell">
                      {row.hasPlan ? (
                        <>
                          <div className="sc-progress-line"><strong>{row.percent}%</strong><span>{formatHours(row.coveredMinutes)} of {formatHours(row.plannedMinutes)}</span></div>
                          <Bar percent={row.percent} tone={verdictTone(row.verdict) === 'bad' ? 'bad' : 'brand'} label={`${row.name} covered`} />
                          <span className="sc-sub">{row.unitsDone} of {row.units} units done</span>
                        </>
                      ) : <span className="sc-muted">No plan</span>}
                    </td>
                    <td>
                      {row.hasPlan ? <>{formatHours(row.weeklyMinutes)} a week{row.requiredWeeklyMinutes !== null && row.requiredWeeklyMinutes !== undefined ? <span className="sc-sub">{formatHours(row.requiredWeeklyMinutes)} a week needed</span> : null}</> : '—'}
                    </td>
                    <td>{row.projectedFinish ? formatDate(row.projectedFinish) : '—'}</td>
                    <td>{row.examDate ? formatDate(row.examDate) : '—'}{row.examDate ? <span className="sc-sub">{EXAM_DATE_SOURCE[row.examDateSource]}</span> : null}</td>
                    <td><Verdict verdict={row.verdict} /></td>
                    <td className="sc-num">{row.hasPlan ? row.unitsBehind : '—'}</td>
                    <td>
                      {row.mostBehind ? <>{row.mostBehind.subject}<span className="sc-sub">{row.mostBehind.percent}% covered · {row.mostBehind.verdict?.label}</span></> : '—'}
                    </td>
                    <td className="center-align actions-column">
                      <div className="rf-row-actions">
                        <button type="button" className="legacy-btn legacy-btn-default" onClick={(event) => { event.stopPropagation(); openBatch(row.batchId); }}>
                          <Icon className="ti ti-arrow-right" /> {row.hasPlan ? 'Open' : 'Plan'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
        </div>
      ) : null}
    </>
  );
}

// ── Tracker: one batch ───────────────────────────────────────────────────────

function Tracker({ batchId, openBatch, toast }) {
  const [tracker, setTracker] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [batches, setBatches] = useState([]);
  const [drawer, setDrawer] = useState(null); // { kind, item? }
  const [closed, setClosed] = useState(() => new Set()); // subjects folded shut
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    getCoverageTracker(batchId)
      .then((answer) => { if (alive) { setTracker(answer); setLoadError(''); } })
      .catch((err) => { if (alive) setLoadError(apiError(err, 'Could not load the batch.').message); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [batchId, reloadKey]);

  // The batch picker lists the same batches as the overview.
  useEffect(() => {
    let alive = true;
    getCoverageOverview().then((answer) => { if (alive) setBatches(answer.rows); }).catch(() => {});
    return () => { alive = false; };
  }, []);

  const canManage = Boolean(tracker?.canManage);
  const applied = useCallback((next, message) => {
    if (next) setTracker(next);
    if (message) toast('success', 'Saved', message);
  }, [toast]);
  const done = useCallback((next, message) => { applied(next, message); setDrawer(null); }, [applied]);

  async function exportXlsx() {
    try {
      await downloadXlsx(`syllabus-coverage-${tracker.batch.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-${tracker.today}.xlsx`, trackerSheet(tracker));
      toast('success', 'Exported', 'The tracker was written to Excel.');
    } catch (err) {
      toast('error', 'Export failed', err?.message || 'Could not build the Excel file.');
    }
  }

  const pickerOptions = useMemo(() => {
    const list = batches.map((row) => ({ value: String(row.batchId), label: row.name, meta: row.hasPlan ? `${row.percent}% covered · ${row.verdict?.label}` : 'No plan yet' }));
    if (tracker && !list.some((o) => o.value === String(batchId))) list.unshift({ value: String(batchId), label: tracker.batch.name });
    return list;
  }, [batches, tracker, batchId]);

  const o = tracker?.overall;
  const hasPlan = Boolean(tracker?.hasPlan);
  const toggleSubject = (subject) => setClosed((cur) => { const next = new Set(cur); if (next.has(subject)) next.delete(subject); else next.add(subject); return next; });

  return (
    <>
      <div className="page-header-section">
        <div className="page-header-title-group">
          <button type="button" className="page-back-button" onClick={() => openBatch(null)} aria-label="Back to all batches" title="All batches"><Icon className="ti ti-arrow-left" /></button>
          <div>
            <h2>{tracker ? tracker.batch.name : 'Syllabus Coverage'}</h2>
            <p>
              {tracker
                ? [tracker.batch.locationName || (tracker.batch.type === 'ONLINE' ? 'Online' : null), (tracker.batch.courses || []).map((c) => c.title).join(', '), `${formatDate(tracker.batch.dateStart)} to ${formatDate(tracker.batch.dateEnd)}`].filter(Boolean).join(' · ')
                : 'Planned against taught for one batch.'}
            </p>
          </div>
        </div>
        <div className="sc-head-tools">
          <div className="sc-picker">
            <SelectDropdown value={String(batchId)} onChange={(value) => { if (value) openBatch(Number(value)); }} options={pickerOptions} placeholder="Select batch" ariaLabel="Batch" searchable />
          </div>
          {tracker ? (
            <HeaderActions
              actions={[
                canManage && hasPlan && { key: 'mark', icon: 'ti-check-box', label: 'Mark Coverage', note: 'For a class that is not on the schedule', onSelect: () => setDrawer({ kind: 'mark' }) },
                canManage && hasPlan && { key: 'edit', icon: 'ti-pencil', label: 'Edit Plan', note: 'Hours, target dates, order and units', onSelect: () => setDrawer({ kind: 'edit' }) },
                canManage && { key: 'build', icon: 'ti-wand', label: hasPlan ? 'Add to or Replace the Plan' : 'Build the Plan', note: 'From a syllabus or another batch', onSelect: () => setDrawer({ kind: 'build' }) },
                canManage && { key: 'exam', icon: 'ti-flag', label: 'Target Exam Date', onSelect: () => setDrawer({ kind: 'exam' }) },
                hasPlan && { key: 'log', icon: 'ti-history', label: 'Coverage Log', note: 'Classes held and marks made by hand', onSelect: () => setDrawer({ kind: 'log' }) },
                hasPlan && { key: 'xlsx', icon: 'ti-download', label: 'Export to Excel (.xlsx)', onSelect: exportXlsx },
                { key: 'refresh', icon: 'ti-reload', label: 'Refresh', disabled: loading, onSelect: () => setReloadKey((n) => n + 1) },
              ]}
            />
          ) : null}
        </div>
      </div>

      {loading && !tracker ? <div className="empty-state"><Icon className="ti ti-reload" /><h4>Loading…</h4></div> : null}

      {!loading && loadError && !tracker ? (
        <div className="empty-state" role="alert">
          <Icon className="ti ti-alert" />
          <h4>Could Not Load the Batch</h4>
          <p>{loadError}</p>
        </div>
      ) : null}
      {!loading && loadError && !tracker ? (
        <div className="sc-empty-actions">
          <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setReloadKey((n) => n + 1)}><Icon className="ti ti-reload" /> Retry</button>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={() => openBatch(null)}><Icon className="ti ti-arrow-left" /> All batches</button>
        </div>
      ) : null}

      {tracker && !hasPlan ? (
        <>
          <div className="sc-cards sc-cards-2">
            <ExamCard tracker={tracker} canManage={canManage} onEdit={() => setDrawer({ kind: 'exam' })} />
            <div className="sc-card"><span className="sc-card-label"><Icon className="ti ti-info-alt" /> Verdict</span><strong className="sc-card-text">No plan yet</strong><span className="sc-card-sub">Nothing can be projected until the batch has a plan.</span></div>
          </div>
          <div className="empty-state" data-testid="sc-no-plan">
            <Icon className="ti ti-list-check" />
            <h4>No Plan Yet</h4>
            <p>{canManage ? 'List what this batch will teach and the hours planned for each unit. Start from a syllabus or copy the plan of another batch.' : 'This batch has no coverage plan yet. Someone who can plan coverage has to build one.'}</p>
          </div>
          {canManage ? <div className="sc-empty-actions"><button type="button" className="legacy-btn legacy-btn-success" onClick={() => setDrawer({ kind: 'build' })}><Icon className="ti ti-wand" /> Build the plan</button></div> : null}
        </>
      ) : null}

      {tracker && hasPlan ? (
        <>
          <div className={`sc-verdict is-${verdictTone(o.verdict)}`} role="status" data-testid="sc-verdict">
            <Icon className={`ti ${verdictTone(o.verdict) === 'good' ? 'ti-check' : verdictTone(o.verdict) === 'bad' ? 'ti-alert' : 'ti-info-alt'}`} />
            <div>
              <strong>{o.verdict.label}</strong>
              <span>{verdictSentence(tracker)}</span>
            </div>
          </div>

          <div className="sc-cards sc-cards-4" data-testid="sc-summary">
            <div className="sc-card">
              <span className="sc-card-label"><Icon className="ti ti-list-check" /> Covered</span>
              <strong>{o.percent}%</strong>
              <Bar percent={o.percent} label="Overall coverage" />
              <span className="sc-card-sub">{formatHours(o.coveredMinutes)} of {formatHours(o.plannedMinutes)} planned · {formatHours(o.taughtMinutes)} taught</span>
              <span className="sc-card-sub">{o.unitsDone} of {o.units} units done · {o.unitsInProgress} in progress · {o.unitsBehind} behind plan · {o.unitsNotStarted} not started</span>
            </div>
            <div className="sc-card">
              <span className="sc-card-label"><Icon className="ti ti-timer" /> Pace</span>
              <strong>{formatHours(o.weeklyMinutes)}<small> a week</small></strong>
              <span className="sc-card-sub">{formatHours(o.minutesLast4Weeks)} taught in the last 4 weeks ({formatDate(tracker.window.from)} to {formatDate(tracker.window.to)}), over {tracker.window.workingDays} working day{tracker.window.workingDays === 1 ? '' : 's'}. Holidays are left out.</span>
              {o.requiredWeeklyMinutes !== null && o.requiredWeeklyMinutes !== undefined
                ? <span className={`sc-card-sub ${o.requiredWeeklyMinutes > o.weeklyMinutes ? 'is-bad' : 'is-good'}`}><strong>{formatHours(o.requiredWeeklyMinutes)} a week</strong> needed to finish by the exam.</span>
                : null}
            </div>
            <div className="sc-card">
              <span className="sc-card-label"><Icon className="ti ti-calendar" /> Projected finish</span>
              <strong className="sc-card-text">{o.completedOn ? formatDate(o.completedOn) : o.projectedFinish ? formatDate(o.projectedFinish) : 'Cannot be projected'}</strong>
              <span className="sc-card-sub">
                {o.completedOn ? 'Every unit of the plan is done.'
                  : o.projectedFinish ? (o.projectedFinishBasis === 'batch_pace' ? 'At the current pace. A subject with no classes in the last 4 weeks is taken at the pace of the whole batch.' : 'At the current pace: the day the last subject finishes.')
                    : 'No classes were held in the last 4 weeks.'}
              </span>
              {!o.completedOn ? (
                <span className="sc-card-sub">
                  {o.scheduleFinish
                    ? <>From the classes already scheduled: <strong>{formatDate(o.scheduleFinish)}</strong>.</>
                    : o.scheduledMinutes > 0
                      ? `The ${formatHours(o.scheduledMinutes)} of classes scheduled ahead cover part of the ${formatHours(o.remainingMinutes)} that remain.`
                      : `No tagged classes are scheduled ahead for the ${formatHours(o.remainingMinutes)} that remain.`}
                </span>
              ) : null}
            </div>
            <ExamCard tracker={tracker} canManage={canManage} onEdit={() => setDrawer({ kind: 'exam' })} />
          </div>

          <div className="sc-plan-meta">
            <span>{tracker.plan?.syllabusName ? `Plan built from ${tracker.plan.syllabusName}.` : 'Plan made of free units.'}</span>
            {tracker.plan?.lastUpdatedAt ? <span>Last changed {formatMoment(tracker.plan.lastUpdatedAt)}{tracker.plan.lastUpdatedByName ? ` by ${tracker.plan.lastUpdatedByName}` : ''}.</span> : null}
            {tracker.mostBehind ? <span>Most behind: <strong>{tracker.mostBehind.subject}</strong> ({tracker.mostBehind.verdict.label}).</span> : null}
          </div>

          {tracker.subjects.map((subject) => {
            const open = !closed.has(subject.subject);
            return (
              <div key={subject.subject} className="sc-subject" data-testid={`sc-subject-${subject.subject}`}>
                <button type="button" className="sc-subject-head" aria-expanded={open} onClick={() => toggleSubject(subject.subject)}>
                  <Icon className={`ti ${open ? 'ti-angle-down' : 'ti-angle-right'}`} />
                  <div className="sc-subject-name">
                    <strong>{subject.subject}</strong>
                    <span>{subject.unitsDone} of {subject.units} units done{subject.unitsBehind ? ` · ${subject.unitsBehind} behind plan` : ''}</span>
                  </div>
                  <div className="sc-subject-bar">
                    <div className="sc-progress-line"><strong>{subject.percent}%</strong><span>{formatHours(subject.coveredMinutes)} of {formatHours(subject.plannedMinutes)} planned · {formatHours(subject.taughtMinutes)} taught</span></div>
                    <Bar percent={subject.percent} tone={verdictTone(subject.verdict) === 'bad' ? 'bad' : 'brand'} label={`${subject.subject} coverage`} />
                  </div>
                  <div className="sc-subject-pace">
                    <span>{formatHours(subject.weeklyMinutes)} a week{subject.requiredWeeklyMinutes !== null && subject.requiredWeeklyMinutes !== undefined ? ` · ${formatHours(subject.requiredWeeklyMinutes)} needed` : ''}</span>
                    <span>{subject.completedOn ? `Finished ${formatDate(subject.completedOn)}` : subject.projectedFinish ? `Finishes ${formatDate(subject.projectedFinish)}` : 'Finish cannot be projected'}</span>
                  </div>
                  <Verdict verdict={subject.verdict} />
                </button>
                {open ? (
                  <div className="sc-table-wrap">
                    <table className="students-table sc-table sc-unit-table">
                      <thead>
                        <tr>
                          <th className="sc-col-n">#</th>
                          <th>Unit</th>
                          <th>Status</th>
                          <th>Progress</th>
                          <th className="sc-num">Planned</th>
                          <th className="sc-num">Taught</th>
                          <th className="sc-num">Scheduled</th>
                          <th>Target Date</th>
                          <th>Started</th>
                          <th>Completed</th>
                          <th className="center-align actions-column">Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {subject.items.map((item, index) => {
                          const status = UNIT_STATUS[item.status] || UNIT_STATUS.not_started;
                          const late = item.completedOn && item.targetDate && item.completedOn > item.targetDate;
                          return (
                            <tr key={item.id}>
                              <td className="sc-col-n">{index + 1}</td>
                              <td><strong className="sc-unit-title">{item.title}</strong>{item.chapterId ? null : <span className="sc-tag">Free unit</span>}</td>
                              <td><span className={`sc-pill is-${status.tone}`}><Icon className={`ti ${status.icon}`} /> {status.label}</span></td>
                              <td className="sc-progress-cell"><div className="sc-progress-line"><strong>{item.percent}%</strong></div><Bar percent={item.percent} tone={item.status === 'behind' ? 'bad' : item.status === 'done' ? 'good' : 'brand'} label={`${item.title} coverage`} /></td>
                              <td className="sc-num">{formatHours(item.plannedMinutes)}</td>
                              <td className="sc-num">{formatHours(item.taughtMinutes)}</td>
                              <td className="sc-num">{item.scheduledMinutes ? formatHours(item.scheduledMinutes) : '—'}</td>
                              <td>{item.targetDate ? formatDate(item.targetDate) : '—'}</td>
                              <td>{item.startedOn ? formatDate(item.startedOn) : '—'}</td>
                              <td>{item.completedOn ? <>{formatDate(item.completedOn)}{late ? <span className="sc-sub sc-late">After the target date</span> : null}</> : '—'}</td>
                              <td className="center-align actions-column sc-actions">
                                <div className="rf-row-actions">
                                {canManage ? <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setDrawer({ kind: 'mark', item })} aria-label={`Mark coverage of ${item.title}`}><Icon className="ti ti-check-box" /> Mark</button> : null}
                                <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setDrawer({ kind: 'log', item })} aria-label={`Log of ${item.title}`}><Icon className="ti ti-history" /> Log</button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : null}
              </div>
            );
          })}
        </>
      ) : null}

      {tracker && drawer?.kind === 'build' ? <BuildPlanDrawer tracker={tracker} onClose={() => setDrawer(null)} onDone={done} /> : null}
      {tracker && drawer?.kind === 'edit' ? <EditPlanDrawer tracker={tracker} onClose={() => setDrawer(null)} onDone={done} onChanged={applied} /> : null}
      {tracker && drawer?.kind === 'exam' ? <ExamDateDrawer tracker={tracker} onClose={() => setDrawer(null)} onDone={done} /> : null}
      {tracker && drawer?.kind === 'mark' ? <MarkCoverageDrawer tracker={tracker} itemId={drawer.item?.id} onClose={() => setDrawer(null)} onDone={done} /> : null}
      {tracker && drawer?.kind === 'log' ? <CoverageLogDrawer tracker={tracker} item={drawer.item} canManage={canManage} onClose={() => setDrawer(null)} onChanged={applied} /> : null}
    </>
  );
}

function ExamCard({ tracker, canManage, onEdit }) {
  const days = tracker.overall?.daysToExam;
  return (
    <div className="sc-card" data-testid="sc-exam-card">
      <span className="sc-card-label"><Icon className="ti ti-flag" /> Target exam date</span>
      <strong className="sc-card-text">{tracker.examDate ? formatDate(tracker.examDate) : 'No date'}</strong>
      <span className="sc-card-sub">
        {tracker.examDate ? `${EXAM_DATE_SOURCE[tracker.examDateSource] ? `${EXAM_DATE_SOURCE[tracker.examDateSource][0].toUpperCase()}${EXAM_DATE_SOURCE[tracker.examDateSource].slice(1)}` : ''}${Number.isFinite(days) ? (days >= 0 ? `. ${days} day${days === 1 ? '' : 's'} from today.` : `. ${-days} day${days === -1 ? '' : 's'} ago.`) : '.'}` : 'The preparation journey has no exam date and the batch has no end date.'}
      </span>
      {canManage ? <button type="button" className="sc-card-action" onClick={onEdit}><Icon className="ti ti-pencil" /> Change</button> : null}
    </div>
  );
}

// One sentence under the verdict that says what it rests on.
function verdictSentence(tracker) {
  const o = tracker.overall;
  const exam = tracker.examDate ? formatDate(tracker.examDate) : null;
  switch (o.verdict.code) {
    case 'done': return `Every unit of the plan was done by ${formatDate(o.completedOn)}.`;
    case 'on_track': return `At the current pace the plan finishes on ${formatDate(o.projectedFinish)}, before the exam on ${exam}.`;
    case 'late': return o.projectedFinish
      ? `At the current pace the plan finishes on ${formatDate(o.projectedFinish)}, after the exam on ${exam}.${o.requiredWeeklyMinutes !== null && o.requiredWeeklyMinutes !== undefined ? ` It needs ${formatHours(o.requiredWeeklyMinutes)} a week from now on; it is doing ${formatHours(o.weeklyMinutes)}.` : ''}`
      : `At the current pace the ${formatHours(o.remainingMinutes)} that remain would take more than two years.`;
    case 'no_pace': return `No class counted in the last 4 weeks, so a finish date cannot be projected. ${formatHours(o.remainingMinutes)} remain${exam && o.requiredWeeklyMinutes !== null && o.requiredWeeklyMinutes !== undefined ? `; ${formatHours(o.requiredWeeklyMinutes)} a week are needed to finish by ${exam}` : ''}.`;
    case 'no_hours': return 'The units of the plan have no planned hours yet. Set them in Edit Plan.';
    case 'no_exam_date': return o.projectedFinish ? `At the current pace the plan finishes on ${formatDate(o.projectedFinish)}. Set a target exam date to compare it with.` : 'Set a target exam date to compare the finish with.';
    default: return '';
  }
}
