import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import Icon from '../components/Icon';
import MultiSelectDropdown from '../components/MultiSelectDropdown';
import SelectDropdown from '../components/SelectDropdown';
import { apiError } from '../lib/api';
import { getBatchPerformance, getBatchPerformanceOptions } from '../lib/batchPerformanceApi';
import {
  BarRows, Card, Columns, Delta, Donut, Mini, Pill, Scatter, StackBar, Stat, StudentList, TrendChart, Bar,
  attLabel, attTone, formatDate, hours, initials, num1, plural, scoreTone,
} from './BatchPerformanceWidgets';
import './BatchPerformancePage.css';
import BatchCommunity from '../components/engagement/BatchCommunity';
import Select from '../components/Select';
import { currencySymbol, formatMoneyCompact, paiseToDecimal } from '../lib/money';
import { instituteLocale } from '../lib/localisation';
import { formatInstitute } from '../lib/instituteTime';

/**
 * Batch Performance — one screen that tells a batch head, class teacher or
 * founder how a batch (or every batch in a course) is doing: scores against
 * everyone else, how the students answer, attendance, lectures and app
 * activity, the app's Community tab for everyone at once (leaderboards,
 * rings, streaks, badges), who is in the batch, and a roster that says who
 * needs attention.
 *
 * Selection lives in the URL (?batchIds=1,2&courseId=3 | &courseCode=XX) so
 * the Batch Management and Courses pages can deep-link here. The page shell
 * (header banner, table, pagination) is the shared data-table design.
 */

const mean = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);
// Fees come in minor units of `fees.currency` (the institute's when absent). Shown in
// full, or abbreviated once that reads better: ₹45,000.00 · ₹12.4 L · $1.2 M
const rupees = (minor, currency) => formatMoneyCompact(minor ?? 0, { currency });

// ── Roster ──────────────────────────────────────────────────────────────
// A student who sat tests whose papers carry no total has tests but no
// score: that is "not scored yet", never "no tests".
const isUnscored = (s) => s.performance == null && s.testsCounted > 0;

function flagsFor(s) {
  const flags = [];
  if (isUnscored(s)) flags.push(['ghost', 'Not scored yet']);
  else if (s.performance == null) flags.push(['ghost', 'No tests']);
  else if (s.performance < 50) flags.push(['low', 'Low scores']);
  if (s.performanceDelta != null && s.performanceDelta <= -10) flags.push(['fair', 'Slipping']);
  if (s.attendance.tracked && s.attendance.percent != null && s.attendance.percent < 75) flags.push(['low', 'Low attendance']);
  if (s.lectures === 0) flags.push(['fair', 'No lectures yet']);
  if (s.activity && s.activity.activeDays === 0) flags.push(['fair', 'Not on the app']);
  if (s.feesOverdue > 0) flags.push(['fair', 'Fees overdue']);
  if (s.onLeave) flags.push(['ghost', 'On leave']);
  if (s.status !== 'active') flags.push(['ghost', 'Inactive']);
  return flags;
}
const needsAttention = (s) => flagsFor(s).some(([tone]) => tone === 'low');

function downloadCsv(students, batchName) {
  const head = ['Rank', 'Student', 'Batch', 'Score %', 'Change', 'Tests counted', 'Last test', 'Accuracy %', 'Attempt rate %', 'Negative marks', 'Attendance % (30d)', 'Present days', 'Absent days', 'Lectures %', 'Active days (30d)', 'Learning minutes (30d)', 'Mentor', 'Residence', `Fees overdue (${currencySymbol()})`, 'Flags'];
  const cell = (v) => { const t = v == null ? '' : String(v); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const rows = students.map((s) => [
    s.rank, s.name, s.batchIds.map(batchName).join(' / '), s.performance, s.performanceDelta, s.testsCounted, s.lastTestOn, s.accuracy, s.attemptRate, s.negativeMarks,
    s.attendance.tracked ? s.attendance.percent : '', s.attendance.tracked ? s.attendance.present : '', s.attendance.tracked ? s.attendance.absent : '',
    s.lectures, s.activity?.activeDays, s.activity?.learnMinutes, s.mentor, s.residence, paiseToDecimal(s.feesOverdue ?? 0, { currency: s.currency }), flagsFor(s).map(([, label]) => label).join('; '),
  ]);
  const csv = [head, ...rows].map((r) => r.map(cell).join(',')).join('\n');
  const url = URL.createObjectURL(new Blob([`﻿${csv}`], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url; a.download = 'batch-performance.csv'; a.click();
  URL.revokeObjectURL(url);
}

function Roster({ students, batches, hasActivity, hasMentors, onOpen }) {
  const [sort, setSort] = useState({ key: 'rank', dir: 'asc' });
  const [query, setQuery] = useState('');
  const [onlyFlagged, setOnlyFlagged] = useState(false);
  const [pageSize, setPageSize] = useState(25);
  const [page, setPage] = useState(1);
  const batchName = (id) => batches.find((b) => b.id === id)?.name || `Batch ${id}`;

  const columns = [
    ['rank', '#', 'num'],
    ['name', 'Student'],
    ['performance', 'Score'],
    ['accuracy', 'Accuracy', 'num'],
    ['attemptRate', 'Attempted', 'num'],
    ['attendance', 'Attendance', 'num'],
    ['lectures', 'Lectures', 'num'],
    ...(hasActivity ? [['activeDays', 'App · 30d', 'num']] : []),
    ...(hasMentors ? [['mentor', 'Mentor']] : []),
  ];

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const value = (s) => {
      switch (sort.key) {
        case 'attendance': return s.attendance.tracked ? s.attendance.percent : null;
        case 'activeDays': return s.activity?.activeDays ?? null;
        case 'name': return s.name.toLowerCase();
        case 'mentor': return s.mentor ? s.mentor.toLowerCase() : null;
        default: return s[sort.key];
      }
    };
    return students
      .filter((s) => !q || s.name.toLowerCase().includes(q) || (s.mentor || '').toLowerCase().includes(q))
      .filter((s) => !onlyFlagged || needsAttention(s))
      .sort((a, b) => {
        const av = value(a); const bv = value(b);
        if (av == null && bv == null) return a.name.localeCompare(b.name);
        if (av == null) return 1;            // unknowns sink whichever way we sort
        if (bv == null) return -1;
        const c = typeof av === 'string' ? av.localeCompare(bv) : av - bv;
        return (sort.dir === 'asc' ? c : -c) || a.name.localeCompare(b.name);
      });
  }, [students, sort, query, onlyFlagged]);

  useEffect(() => { setPage(1); }, [query, onlyFlagged, pageSize, sort, students]);
  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
  const current = Math.min(page, totalPages);
  const visible = rows.slice((current - 1) * pageSize, current * pageSize);
  const flagged = students.filter(needsAttention).length;
  const toggleSort = (key) => setSort((s) => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' }));
  const sortIcon = (key) => (sort.key !== key ? 'ti-arrows-vertical' : sort.dir === 'asc' ? 'ti-arrow-up' : 'ti-arrow-down');

  return (
    <>
      <div className="filter-bar bp-roster-bar">
        <div className="search-wrapper">
          <Icon className="ti ti-search" />
          <input className="search-input" type="search" placeholder="Search students or mentors…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search students" />
        </div>
        <button type="button" className={`filter-toggle-btn${onlyFlagged ? ' active' : ''}`} onClick={() => setOnlyFlagged((v) => !v)} aria-pressed={onlyFlagged}>
          <Icon className="ti ti-alert" /> Needs attention <span className="filter-count">{flagged}</span>
        </button>
        <button type="button" className="filter-toggle-btn bp-export" onClick={() => downloadCsv(rows, batchName)} disabled={!rows.length} title="Download the students listed below as a spreadsheet">
          <Icon className="ti ti-download" /> Export CSV
        </button>
      </div>

      <div className="students-table-container">
        <div className="bp-table-scroll">
          <table className="students-table bp-roster">
            <thead>
              <tr>
                {columns.map(([key, label, kind]) => (
                  <th key={key} className={`sortable${sort.key === key ? ' active' : ''}${kind === 'num' ? ' bp-num' : ''}`} onClick={() => toggleSort(key)} aria-sort={sort.key === key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
                    {label}
                    <Icon className={`sort-icon ti ${sortIcon(key)}`} />
                  </th>
                ))}
                <th>Flags</th>
              </tr>
            </thead>
            <tbody>
              {visible.length === 0 && (
                <tr><td colSpan={columns.length + 1} className="bp-muted bp-table-empty">{students.length === 0 ? 'No students in this selection.' : 'No students match.'}</td></tr>
              )}
              {visible.map((s) => (
                <tr key={s.id} className="bp-row-link" onClick={() => onOpen(s)} tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') onOpen(s); }} title={`Open ${s.name}'s Student 360${s.residence ? ` · stays at ${s.residence}` : ''}`}>
                  <td className="bp-num bp-rank">{s.rank ?? '—'}</td>
                  <td>
                    <div className="bp-student">
                      {s.photo ? <img className="bp-avatar" src={s.photo} alt="" /> : <span className="bp-avatar">{initials(s.name)}</span>}
                      <div className="bp-student-meta">
                        <strong>{s.name}</strong>
                        <small>
                          {batches.length > 1 ? `${s.batchIds.map(batchName).join(' · ')} · ` : ''}
                          {s.testsCounted ? `${plural(s.testsCounted, 'test')} · last ${formatDate(s.lastTestOn, { year: false })}` : 'no tests yet'}
                        </small>
                      </div>
                    </div>
                  </td>
                  <td>
                    <div className="bp-cell-bar">
                      <Bar percent={s.performance} tone={scoreTone(s.performance)} />
                      <b title={isUnscored(s) ? 'The papers this student sat have no total marks on record, so a percentage cannot be worked out.' : undefined}>{s.performance == null ? '—' : `${s.performance}%`}</b>
                      <span className="bp-cell-delta"><Delta value={s.performanceDelta} /></span>
                    </div>
                  </td>
                  <td className="bp-num" title="Right answers of the questions attempted in the last five tests">{s.accuracy == null ? '—' : `${num1(s.accuracy)}%`}</td>
                  <td className="bp-num">{s.attemptRate == null ? '—' : `${Math.round(s.attemptRate)}%`}</td>
                  <td className="bp-num">
                    {!s.attendance.tracked ? <span className="bp-muted">Not tracked</span>
                      : s.attendance.percent == null ? <span className="bp-muted">No class days</span>
                        : <Pill tone={attTone(s.attendance.percent)}>{s.attendance.percent}%</Pill>}
                  </td>
                  <td className="bp-num">{s.lectures == null ? '—' : `${s.lectures}%`}</td>
                  {hasActivity && (
                    <td className="bp-num" title={s.activity?.lastActiveOn ? `Last active ${formatDate(s.activity.lastActiveOn)} · ${hours(s.activity.learnMinutes)} of lectures · ${plural(s.activity.questions, 'question')}` : 'No app activity in the last 30 days'}>
                      {s.activity?.activeDays ? <>{s.activity.activeDays}<span className="bp-muted"> d</span></> : <span className="bp-muted">—</span>}
                    </td>
                  )}
                  {hasMentors && <td>{s.mentor || <span className="bp-muted">None</span>}</td>}
                  <td><div className="bp-flags">{flagsFor(s).map(([tone, label]) => <Pill key={label} tone={tone}>{label}</Pill>)}</div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="pagination-container">
          <div className="pagination-info">
            <span>Showing {rows.length ? (current - 1) * pageSize + 1 : 0} to {Math.min(current * pageSize, rows.length)} of {rows.length} entries</span>
            <Select className="page-size-select" value={pageSize} onChange={(e) => setPageSize(Number(e.target.value))} aria-label="Rows per page">
              {[10, 25, 50, 200].map((n) => <option key={n} value={n}>Show {n}</option>)}
            </Select>
          </div>
          <div className="pagination-controls">
            <button type="button" className="pagination-btn" disabled={current === 1} onClick={() => setPage(current - 1)}><Icon className="ti ti-angle-left" /> Previous</button>
            <button type="button" className="pagination-btn active">{current}</button>
            <button type="button" className="pagination-btn" disabled={current === totalPages} onClick={() => setPage(current + 1)}>Next <Icon className="ti ti-angle-right" /></button>
          </div>
        </div>
      </div>
    </>
  );
}

// ── What stands out: a few sentences a batch head would say first ────────
function highlightsFor(report) {
  const out = [];
  const { overall, tests, subjects, attendance, questions, engagement, scope } = report;
  const latest = tests[0];

  if (latest && latest.everyoneAverage != null && latest.max) {
    const gap = Math.round(((latest.average - latest.everyoneAverage) / latest.max) * 100);
    out.push([gap >= 0 ? 'good' : 'low', gap >= 0 ? 'ti-stats-up' : 'ti-stats-down',
      <>On <b>{latest.title}</b> the batch averaged <b>{latest.averagePercent}%</b>, {gap === 0 ? 'level with' : <><b>{Math.abs(gap)} points {gap > 0 ? 'above' : 'below'}</b></>} everyone who sat it.</>]);
  }
  if (subjects.length > 1) {
    const top = subjects[0]; const bottom = subjects[subjects.length - 1];
    out.push([scoreTone(bottom.percent) === 'low' ? 'low' : 'fair', 'ti-book',
      <><b>{top.name}</b> is the strongest subject ({top.percent}%); <b>{bottom.name}</b> needs the most work ({bottom.percent}%).</>]);
  }
  if (overall.distribution.needsAttention > 0) {
    out.push(['low', 'ti-alert', <><b>{plural(overall.distribution.needsAttention, 'student')}</b> {overall.distribution.needsAttention === 1 ? 'is' : 'are'} scoring below 50% across their last five tests.</>]);
  }
  if (attendance.tracked > 0 && attendance.lowAttendance > 0) {
    out.push(['low', 'ti-calendar', <><b>{plural(attendance.lowAttendance, 'student')}</b> attended under 75% of class days in the last 30 days.</>]);
  } else if (attendance.tracked > 0 && attendance.percent != null) {
    out.push(['good', 'ti-calendar', <>Attendance is <b>{attendance.percent}%</b> over the last 30 days, with nobody under 75%.</>]);
  }
  if (latest && latest.strength > 0 && latest.attempted / latest.strength < 0.8) {
    out.push(['fair', 'ti-write', <>Only <b>{latest.attempted} of {latest.strength}</b> sat the latest test.</>]);
  }
  const weakest = questions?.chapters?.[0];
  if (weakest && weakest.percent < 50) {
    out.push(['fair', 'ti-target', <>Weakest chapter: <b>{weakest.name.replace(/^Chapter \d+:\s*/, '')}</b> ({weakest.subject.replace(/^Plus (One|Two) - /, '')}), answered right {weakest.percent}% of the time.</>]);
  }
  if (engagement && engagement.inactiveStudents > 0) {
    out.push(['fair', 'ti-mobile', <><b>{plural(engagement.inactiveStudents, 'student')}</b> {engagement.inactiveStudents === 1 ? 'has' : 'have'} not used the app in 30 days.</>]);
  }
  if (report.fees && report.fees.overdueStudents > 0) {
    out.push(['fair', 'ti-wallet', <><b>{plural(report.fees.overdueStudents, 'student')}</b> {report.fees.overdueStudents === 1 ? 'has' : 'have'} fees overdue, {rupees(report.fees.overdue, report.fees.currency)} in all.</>]);
  }
  if (!out.length && scope.students > 0) out.push(['ghost', 'ti-info-alt', <>Figures will fill in as the batch sits tests and attendance is marked.</>]);
  return out.slice(0, 6);
}

// ── Page ────────────────────────────────────────────────────────────────
export default function BatchPerformancePage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const batchIdsParam = searchParams.get('batchIds') || '';
  const courseIdParam = Number(searchParams.get('courseId')) || 0;
  const courseCodeParam = searchParams.get('courseCode') || '';
  const selectedBatchIds = useMemo(() => batchIdsParam.split(',').map(Number).filter((n) => n > 0), [batchIdsParam]);

  const [options, setOptions] = useState(null);
  const [optionsError, setOptionsError] = useState('');
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [chapterView, setChapterView] = useState('weak');
  const [peopleView, setPeopleView] = useState('top');

  useEffect(() => {
    getBatchPerformanceOptions().then(setOptions).catch((e) => {
      setOptionsError(apiError(e, 'Could not load batches and courses.').message);
    });
  }, []);

  // The course in play: ?courseId, or ?courseCode resolved through the options.
  const course = useMemo(() => {
    if (!options) return null;
    if (courseIdParam) return options.courses.find((c) => c.id === courseIdParam) || null;
    if (courseCodeParam) return options.courses.find((c) => c.code === courseCodeParam) || null;
    return null;
  }, [options, courseIdParam, courseCodeParam]);

  const hasSelection = selectedBatchIds.length > 0 || courseIdParam > 0 || courseCodeParam !== '';

  useEffect(() => {
    if (!hasSelection) { setReport(null); setError(''); return undefined; }
    const controller = new AbortController();
    const selection = { batchIds: selectedBatchIds, courseId: courseIdParam, courseCode: courseCodeParam };
    setLoading(true);
    setError('');
    getBatchPerformance(selection, { signal: controller.signal })
      .then((data) => { setReport(data); setLoading(false); })
      .catch((e) => {
        if (controller.signal.aborted) return;
        setError(apiError(e, 'Could not load the batch performance.').message);
        setLoading(false);
      });
    return () => controller.abort();
  }, [batchIdsParam, courseIdParam, courseCodeParam, hasSelection]); // eslint-disable-line react-hooks/exhaustive-deps

  function update(next) {
    setSearchParams((sp) => {
      const out = new URLSearchParams(sp);
      Object.entries(next).forEach(([k, v]) => (v ? out.set(k, v) : out.delete(k)));
      return out;
    });
  }
  // Picking a course shows every batch enrolled in it; the batch picker then narrows within it.
  const pickCourse = (id) => update({ courseId: id || '', courseCode: '', batchIds: '' });
  const pickBatches = (ids) => update({ batchIds: ids.join(',') });

  const batchOptions = useMemo(() => {
    if (!options) return [];
    const inCourse = course ? options.batches.filter((b) => b.courseIds.includes(course.id)) : options.batches;
    // Keep anything already selected visible even if it is outside the course
    // or, for an archived batch opened by a link, outside the picker.
    const listed = new Set(inCourse.map((b) => b.id));
    return [...inCourse, ...selectedBatchIds.filter((id) => !listed.has(id)).map((id) => options.batches.find((b) => b.id === id) || { id })];
  }, [options, course, selectedBatchIds]);
  // The pickers offer batches in use; an archived batch opened by a link is
  // named from the report instead.
  const batchById = useMemo(() => new Map([
    ...(report?.scope?.batches || []).map((b) => [b.id, b]),
    ...(options?.batches || []).map((b) => [b.id, b]),
  ]), [options, report]);
  const batchLabel = (id) => {
    const b = batchById.get(id);
    if (!b) return `Batch ${id}`;
    const state = { Frozen: ' · frozen', Inactive: ' · frozen', Archived: ' · archived' }[b.status] || '';
    return `${b.name} · ${b.typeLabel}${state}`;
  };
  const courseChoices = useMemo(() => (options?.courses || []).map((c) => ({
    value: c.id, label: c.title, meta: `${c.code || 'no code'} · ${plural(c.batchIds.length, 'batch', 'batches')}${c.status === 'Draft' ? ' · draft' : ''}`,
  })), [options]);

  const openStudent = (s) => navigate(`/student-360?id=${encodeURIComponent(s.id ?? s.candidateKey)}`);
  const openTest = (t) => navigate(t.type === 'exam' ? `/exam-attempt-report?exam=${t.id}` : `/quiz-attempt-report?quiz=${t.id}`);

  // Everything below is derived from the report once, for the cards.
  const view = useMemo(() => {
    if (!report) return null;
    const students = report.students || [];
    const scopeBatches = report.scope.batches || [];
    const scored = students.filter((s) => s.performance != null);
    const byScore = [...scored].sort((a, b) => b.performance - a.performance || a.name.localeCompare(b.name));
    const moved = scored.filter((s) => s.performanceDelta != null);
    const tracked = students.filter((s) => s.attendance.tracked && s.attendance.percent != null);
    const tests = report.tests || [];
    const turnout = tests.filter((t) => t.strength > 0).map((t) => (t.attempted / t.strength) * 100);

    const bands = Array.from({ length: 10 }, (_, i) => ({ from: i * 10, count: 0 }));
    scored.forEach((s) => { bands[Math.min(9, Math.floor(s.performance / 10))].count++; });

    const lectureBands = [['none', 'Not started', (p) => p === 0], ['low', 'Under 25%', (p) => p > 0 && p < 25], ['fair', '25–49%', (p) => p >= 25 && p < 50], ['mid', '50–74%', (p) => p >= 50 && p < 75], ['good', '75% and up', (p) => p >= 75]]
      .map(([tone, label, test]) => ({ key: label, tone, label, value: students.filter((s) => s.lectures != null && test(s.lectures)).length }));

    return {
      students, scopeBatches, scored, tests,
      strength: scopeBatches.reduce((s, b) => s + (b.strength || 0), 0),
      top: byScore.slice(0, 5),
      improved: [...moved].filter((s) => s.performanceDelta > 0).sort((a, b) => b.performanceDelta - a.performanceDelta).slice(0, 5),
      slipping: [...moved].filter((s) => s.performanceDelta < 0).sort((a, b) => a.performanceDelta - b.performanceDelta).slice(0, 5),
      median: byScore.length ? byScore[Math.floor((byScore.length - 1) / 2)].performance : null,
      best: byScore[0]?.performance ?? null,
      lowest: byScore[byScore.length - 1]?.performance ?? null,
      turnout: turnout.length ? Math.round(mean(turnout)) : null,
      bands,
      lectureBands,
      attendanceBands: [
        { key: 'good', tone: 'good', label: 'High (85%+)', value: tracked.filter((s) => s.attendance.percent >= 85).length },
        { key: 'fair', tone: 'fair', label: 'Fair (70–84%)', value: tracked.filter((s) => s.attendance.percent >= 70 && s.attendance.percent < 85).length },
        { key: 'low', tone: 'low', label: 'Low (under 70%)', value: tracked.filter((s) => s.attendance.percent < 70).length },
        { key: 'none', tone: 'none', label: 'Not tracked', value: students.length - tracked.length },
      ],
      lowAttendance: [...tracked].filter((s) => s.attendance.percent < 75).sort((a, b) => a.attendance.percent - b.attendance.percent).slice(0, 5),
      hasActivity: students.some((s) => s.activity),
      hasMentors: (report.mentors?.mentors || []).length > 0,
      highlights: highlightsFor(report),
    };
  }, [report]);

  const q = report?.questions;
  const eng = report?.engagement;
  const comp = report?.composition;
  const fees = report?.fees;
  const fb = report?.feedback;
  const cls = report?.classes;
  // Some test reports say only how many answers were right. Their questions
  // count as asked and right, but which of the rest were wrong and which left
  // out is not on record, so attempt rate and accuracy leave them out.
  const qSplit = q ? (q.breakdownAsked ?? q.asked) : 0;
  const qUnsplit = q ? Math.max(0, q.asked - qSplit) : 0;
  const qUnknown = q ? Math.max(0, q.asked - q.correct - q.wrong - q.skipped) : 0;
  const chapters = q?.chapters || [];
  const chapterRows = (chapterView === 'weak' ? chapters.slice(0, 6) : [...chapters].reverse().slice(0, 6)).map((c) => ({
    key: c.number, label: c.name.replace(/^Chapter \d+:\s*/, ''), tag: c.subject.replace(/^Plus (One|Two) - /, (_, y) => `${y === 'One' ? '+1' : '+2'} `).replace('Mathemtatics', 'Maths'),
    percent: c.percent, tone: scoreTone(c.percent), value: `${c.percent}%`, note: `${c.asked} asked`,
    title: `${c.name} · ${c.correct} right of ${c.asked} asked · ${plural(c.students, 'student')}`,
  }));
  const people = view && { top: [view.top, (s) => `${s.performance}%`, 'Rankings appear after the first reported test.', undefined], improved: [view.improved, (s) => `+${s.performanceDelta}%`, 'Nobody has improved against their previous five tests yet.', 'up'], slipping: [view.slipping, (s) => `${s.performanceDelta}%`, 'Nobody is slipping against their previous five tests.', 'down'] }[peopleView];

  return (
    <section className={`batch-performance-page data-table-page${loading && report ? ' is-refreshing' : ''}`}>
      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="ti ti-bar-chart" /></span>
          <div>
            <h2>Batch Performance</h2>
            <p>Scores, attendance, learning and wellbeing for a batch, or for every batch in a course, in one place.</p>
          </div>
        </div>
        <button type="button" className="bp-head-btn" onClick={() => window.print()} disabled={!report} title="Print or save as PDF">
          <Icon className="ti ti-printer" /> Print report
        </button>
      </div>

      <div className="bp-filterbar">
        <div className="bp-filter">
          <label>Course</label>
          <SelectDropdown
            buttonClassName="filter-dropdown-btn"
            value={course?.id || ''}
            onChange={(v) => pickCourse(v)}
            options={[{ value: '', label: 'Any course', meta: 'pick batches directly' }, ...courseChoices]}
            placeholder={options ? 'Any course' : 'Loading…'}
            searchable
            searchPlaceholder="Search courses…"
            disabled={!options}
            ariaLabel="Course"
          />
        </div>
        <div className="bp-filter">
          <label>Batches</label>
          <MultiSelectDropdown
            buttonClassName="filter-dropdown-btn"
            value={selectedBatchIds}
            onChange={pickBatches}
            options={batchOptions.map((b) => b.id)}
            getLabel={batchLabel}
            allLabel={course ? 'All batches in the course' : 'Pick batches'}
            plural="batches"
            searchPlaceholder="Search batches…"
            disabled={!options}
          />
        </div>
        {report && (
          <p className="bp-filter-note">
            {report.scope.scoped && <><Icon className="ti ti-lock" /> Only your mentees · </>}
            {plural(report.scope.students, 'student')} in view · updated {formatInstitute(Date.parse(report.scope.generatedAt), { hour: 'numeric', minute: '2-digit' })}
          </p>
        )}
      </div>

      {optionsError && <div className="bp-error">{optionsError}</div>}

      {!hasSelection && (
        <div className="empty-state bp-pick">
          <Icon className="ti ti-bar-chart" />
          <h3>Pick a course or one or more batches</h3>
          <p>You will see test scores against everyone who sat the same papers, how the batch answers, attendance, lectures, app activity and which students need attention.</p>
          {options && (
            <div className="bp-quick">
              {options.batches.filter((b) => b.status === 'Active' && b.members > 0).slice(0, 6).map((b) => (
                <button key={b.id} type="button" className="bp-chip" onClick={() => pickBatches([b.id])}>{b.name} <small>{plural(b.members, 'student')}</small></button>
              ))}
            </div>
          )}
        </div>
      )}

      {hasSelection && error && (
        <div className="empty-state">
          <Icon className="ti ti-alert" />
          <h3>Couldn't load this view</h3>
          <p>{error}</p>
        </div>
      )}

      {hasSelection && !error && !report && (
        <div className="bp-stats" aria-busy="true">
          {[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="bp-skeleton" />)}
        </div>
      )}

      {report && view && !error && (
        <>
          {/* ── Overview: which batch, its score, what stands out ── */}
          <div className="bp-hero">
            <div className="bp-hero-main">
              <div className="bp-hero-names">
                {view.scopeBatches.length === 0 && <h3>No batch is enrolled in this course yet</h3>}
                {view.scopeBatches.length === 1 && <h3>{view.scopeBatches[0].name}</h3>}
                {view.scopeBatches.length > 1 && <h3>{plural(view.scopeBatches.length, 'batch', 'batches')} together</h3>}
                {view.scopeBatches.length === 1 && <span className={`bp-mode is-${view.scopeBatches[0].typeLabel.toLowerCase()}`}>{view.scopeBatches[0].typeLabel}</span>}
                {view.scopeBatches.length === 1 && ['Frozen', 'Inactive'].includes(view.scopeBatches[0].status) && <Pill tone="ghost">Frozen</Pill>}
                {view.scopeBatches.length === 1 && view.scopeBatches[0].status === 'Archived' && <Pill tone="ghost">Archived</Pill>}
              </div>
              {view.scopeBatches.length > 1 && (
                <div className="bp-hero-chips">
                  {view.scopeBatches.map((b) => <span className="bp-chip" key={b.id}>{b.name} <small>{b.typeLabel} · {b.students}</small></span>)}
                </div>
              )}
              <ul className="bp-hero-meta">
                {report.scope.course && <li><Icon className="ti ti-book" /> {report.scope.course.title}</li>}
                <li><Icon className="ti ti-user" /> {plural(report.scope.students, 'student')}{view.strength > 0 && <> of {view.strength} seats</>}</li>
                {view.scopeBatches.length === 1 && view.scopeBatches[0].dateStart && (
                  <li><Icon className="ti ti-calendar" /> {formatDate(view.scopeBatches[0].dateStart)}{view.scopeBatches[0].dateEnd ? ` – ${formatDate(view.scopeBatches[0].dateEnd)}` : ''}</li>
                )}
              </ul>
              <ul className="bp-highlights">
                {view.highlights.map(([tone, icon, text], i) => (
                  <li key={i}><span className={`bp-highlight-icon is-${tone}`}><Icon className={`ti ${icon}`} /></span><p>{text}</p></li>
                ))}
              </ul>
            </div>
            <div className="bp-hero-score">
              <Donut value={report.overall.performance} label={report.overall.label} />
              {report.overall.label && <Pill tone={scoreTone(report.overall.performance)}>{report.overall.label}</Pill>}
              <p>
                {report.overall.studentsWithTests > 0
                  ? `Mean of ${report.overall.studentsWithTests === 1 ? "1 student's" : `${report.overall.studentsWithTests} students'`} last five tests`
                  : view.students.some(isUnscored) ? 'No scored tests yet' : 'No completed tests yet'}
              </p>
              {view.median != null && (
                <dl className="bp-hero-range">
                  <div><dt>Top</dt><dd>{view.best}%</dd></div>
                  <div><dt>Median</dt><dd>{view.median}%</dd></div>
                  <div><dt>Lowest</dt><dd>{view.lowest}%</dd></div>
                </dl>
              )}
            </div>
          </div>

          <div className="bp-stats">
            <Stat icon="ti ti-target" tint="teal" label="Accuracy" value={report.overall.accuracy == null ? 'NA' : num1(report.overall.accuracy)} unit={report.overall.accuracy == null ? '' : '%'}
              sub={report.overall.accuracy == null ? 'no test records which questions were attempted' : 'right answers of the questions attempted'} />
            <Stat icon="ti ti-write" tint="purple" label="Test turnout" value={view.turnout ?? 'NA'} unit={view.turnout == null ? '' : '%'}
              sub={view.tests.length ? `average over the last ${plural(view.tests.length, 'test')}` : 'no tests yet'} />
            <Stat icon="ti ti-calendar" tint="green" label="Attendance · 30 days" value={report.attendance.percent ?? 'NA'} unit={report.attendance.percent == null ? '' : '%'}
              pill={report.attendance.percentDelta != null && <Delta value={report.attendance.percentDelta} />}
              sub={report.attendance.tracked > 0 ? `${report.attendance.tracked} of ${report.scope.students} tracked` : 'not tracked for these students'} />
            <Stat icon="ti ti-control-play" tint="blue" label="Lectures watched" value={report.lectures ? report.lectures.percent : 'NA'} unit={report.lectures ? '%' : ''}
              sub={report.lectures ? `${report.lectures.studentsStarted} of ${report.scope.students} have started` : 'no video course to measure'} />
            <Stat icon="ti ti-bolt" tint="orange" label="Active this week" value={eng ? eng.activeThisWeek : 'NA'} unit={eng ? ` / ${report.scope.students}` : ''}
              sub={eng ? 'used the app in the last 7 days' : 'no app activity recorded'} />
            <Stat icon="ti ti-alert" tint="red" label="Need attention" value={view.students.filter(needsAttention).length}
              sub="low scores or low attendance" />
          </div>

          {/* ── Scores ── */}
          <div className="bp-section"><h2>Scores</h2><p>Mock exams and weekly quizzes, each student by their last five tests</p></div>
          <div className="bp-grid bp-grid-wide">
            <Card title="Test trend" icon="ti ti-stats-up" sub="Batch average against everyone who sat the same paper, as a share of the total">
              <TrendChart tests={view.tests} />
            </Card>
            <Card title="Subject average" icon="ti ti-book" sub="Share of marks per section">
              <BarRows
                empty="Subject averages appear after the first reported test."
                rows={report.subjects.map((s) => ({ label: s.name, percent: s.percent, tone: scoreTone(s.percent), value: `${s.percent}%`, delta: s.delta, note: plural(s.students, 'student') }))}
              />
            </Card>
          </div>

          <div className="bp-grid bp-grid-3">
            <Card title="Score spread" icon="ti ti-bar-chart" sub="Students in each 10-point band">
              {view.scored.length === 0 ? <p className="bp-empty">The spread appears after the first reported test.</p> : (
                <>
                  <Columns
                    height={130} labelEvery={2}
                    columns={view.bands.map((b) => ({ key: b.from, label: `${b.from}`, value: b.count, tone: scoreTone(b.from), title: `${b.from}–${b.from === 90 ? 100 : b.from + 9}%`, tip: [['Students', b.count]] }))}
                    ariaLabel={`Students per 10-point score band: ${view.bands.map((b) => `${b.from}s ${b.count}`).join(', ')}`}
                  />
                  <div className="bp-legend">
                    <span><i className="is-good" />High (75%+) <b>{report.overall.distribution.high}</b></span>
                    <span><i className="is-fair" />Good (50–74%) <b>{report.overall.distribution.good}</b></span>
                    <span><i className="is-low" />Needs attention <b>{report.overall.distribution.needsAttention}</b></span>
                    {report.overall.distribution.notScored > 0 && <span title="Sat tests whose papers have no total marks on record"><i className="is-none" />Not scored yet <b>{report.overall.distribution.notScored}</b></span>}
                    {report.overall.distribution.noTests > 0 && <span><i className="is-none" />No tests yet <b>{report.overall.distribution.noTests}</b></span>}
                  </div>
                </>
              )}
            </Card>
            <Card
              title="Students to know" icon="ti ti-medall"
              action={(
                <div className="bp-seg" role="tablist">
                  {[['top', 'Toppers'], ['improved', 'Improved'], ['slipping', 'Slipping']].map(([key, label]) => (
                    <button key={key} type="button" role="tab" aria-selected={peopleView === key} className={peopleView === key ? 'active' : ''} onClick={() => setPeopleView(key)}>{label}</button>
                  ))}
                </div>
              )}
            >
              <StudentList students={people[0]} value={people[1]} empty={people[2]} tone={people[3]} onOpen={openStudent} />
            </Card>
            <Card title="Scores and attendance" icon="ti ti-target" sub="Each dot is a student">
              <Scatter students={view.students} onOpen={openStudent} />
            </Card>
          </div>

          <Card title="Recent tests" icon="ti ti-clipboard" sub="Latest first · click a test for its attempt report" action={<Pill tone="ghost">{plural(view.tests.length, 'test')}</Pill>} className="bp-card-flush">
            {view.tests.length === 0 ? <p className="bp-empty bp-pad">No reported tests yet for these students.</p> : (
              <div className="bp-table-scroll">
                <table className="bp-table">
                  <thead>
                    <tr><th>Test</th><th>Date</th><th>Turnout</th><th className="bp-num">Average</th><th className="bp-num">Median</th><th className="bp-num">Top</th><th className="bp-num">Lowest</th><th className="bp-num">Everyone</th><th className="bp-num">Gap</th></tr>
                  </thead>
                  <tbody>
                    {view.tests.map((t) => {
                      const gap = t.everyoneAverage != null && t.max ? Math.round(((t.average - t.everyoneAverage) / t.max) * 100) : null;
                      const turnout = t.strength > 0 ? Math.round((t.attempted / t.strength) * 100) : null;
                      return (
                        <tr key={`${t.type}-${t.id}`} className="bp-row-link" onClick={() => openTest(t)}>
                          <td><Pill tone={t.type}>{t.type === 'exam' ? 'Exam' : 'Quiz'}</Pill> <strong>{t.title}</strong></td>
                          <td className="bp-muted bp-nowrap">{formatDate(t.date)}</td>
                          <td>
                            <div className="bp-cell-bar is-narrow" title={`${t.attempted} of ${t.strength} students sat it`}>
                              <Bar percent={turnout} tone={turnout != null && turnout < 80 ? 'fair' : undefined} />
                              <b>{t.attempted}<span className="bp-muted"> / {t.strength}</span></b>
                            </div>
                          </td>
                          <td className="bp-num"><b>{t.average}</b>{t.max ? <span className="bp-muted"> / {t.max}</span> : null}{t.averagePercent != null && <> <Pill tone={scoreTone(t.averagePercent)}>{t.averagePercent}%</Pill></>}</td>
                          <td className="bp-num">{t.median ?? '—'}</td>
                          <td className="bp-num">{t.top}</td>
                          <td className="bp-num">{t.lowest}</td>
                          <td className="bp-num" title={t.everyoneAttempted ? `${t.everyoneAttempted} students sat it in all` : undefined}>{t.everyoneAverage ?? '—'}</td>
                          <td className="bp-num">{gap == null ? '—' : <Delta value={gap} suffix=" pts" />}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          {/* ── How they answer ── */}
          {q && (
            <>
              <div className="bp-section"><h2>How they answer</h2><p>Every question in each student's last five tests · {q.asked.toLocaleString(instituteLocale())} questions</p></div>
              <div className="bp-grid bp-grid-3">
                <Card title="Question outcomes" icon="ti ti-check-box" sub="Right, wrong and left out, of every question asked">
                  <StackBar parts={[
                    { key: 'correct', tone: 'good', label: 'Right', value: q.correct },
                    { key: 'wrong', tone: 'low', label: 'Wrong', value: q.wrong },
                    { key: 'skipped', tone: 'none', label: 'Left out', value: q.skipped },
                    ...(qUnknown > 0 ? [{ key: 'unknown', tone: 'fair', label: 'Wrong or left out', value: qUnknown }] : []),
                  ]} />
                  <div className="bp-minis">
                    {q.correctPercent != null && <Mini label="Correct of all questions" value={`${num1(q.correctPercent)}%`} note={`${q.correct.toLocaleString(instituteLocale())} right of ${q.asked.toLocaleString(instituteLocale())} asked`} />}
                    {qSplit > 0 && (
                      <>
                        <Mini label="Attempt rate" value={q.attemptRate == null ? 'NA' : `${num1(q.attemptRate)}%`} note={qUnsplit > 0 ? `of ${qSplit.toLocaleString(instituteLocale())} questions with answers on record` : 'of questions asked'} />
                        <Mini label="Accuracy" value={q.accuracy == null ? 'NA' : `${num1(q.accuracy)}%`} note="right answers of the questions attempted" />
                        <Mini label="Marks lost to negatives" value={num1(q.negativeMarksPerTest)} note="per test, per student" tone={q.negativeMarksPerTest > 0 ? 'low' : undefined} />
                        {q.pace && <Mini label="Time per question" value={`${q.pace.secondsPerQuestion}s`} note={`ideal ${q.pace.idealSecondsPerQuestion}s · quizzes`} tone={q.pace.secondsPerQuestion > q.pace.idealSecondsPerQuestion * 1.15 ? 'fair' : undefined} />}
                      </>
                    )}
                  </div>
                  {qUnsplit > 0 && (
                    <p className="bp-foot">
                      <Icon className="ti ti-info-alt" />{' '}
                      {qSplit === 0
                        ? 'These test reports record only how many answers were right, not which questions were attempted. The attempt rate, the accuracy on attempted questions and the split between wrong and left out cannot be worked out from them.'
                        : `${qUnsplit.toLocaleString(instituteLocale())} of the ${q.asked.toLocaleString(instituteLocale())} questions come from test reports that record only how many answers were right, so they show as "Wrong or left out" when not right. The attempt rate and the accuracy cover the other ${qSplit.toLocaleString(instituteLocale())}.`}
                    </p>
                  )}
                </Card>
                <Card title="By difficulty" icon="ti ti-stats-up" sub="Accuracy on the questions attempted">
                  <BarRows
                    empty="Difficulty appears once a test with graded questions is reported."
                    rows={q.levels.map((l) => ({ label: l.name, percent: l.accuracy, tone: scoreTone(l.accuracy), value: l.accuracy == null ? '—' : `${num1(l.accuracy)}%`, note: `${l.attemptRate == null ? '—' : Math.round(l.attemptRate)}% attempted`, title: `${l.asked.toLocaleString(instituteLocale())} ${l.name.toLowerCase()} questions asked` }))}
                  />
                </Card>
                <Card
                  title="Chapters" icon="ti ti-agenda" sub="How often a chapter's questions are answered right · quizzes"
                  action={chapters.length > 0 && (
                    <div className="bp-seg" role="tablist">
                      {[['weak', 'Weakest'], ['strong', 'Strongest']].map(([key, label]) => (
                        <button key={key} type="button" role="tab" aria-selected={chapterView === key} className={chapterView === key ? 'active' : ''} onClick={() => setChapterView(key)}>{label}</button>
                      ))}
                    </div>
                  )}
                >
                  <BarRows rows={chapterRows} empty="Chapter figures appear once the batch has sat a quiz tagged by chapter." />
                </Card>
              </div>
            </>
          )}

          {/* ── Attendance ── */}
          <div className="bp-section"><h2>Attendance</h2><p>Classroom attendance marked at the centre, every tracked student together</p></div>
          {report.attendance.tracked === 0 ? (
            <div className="bp-card bp-note"><Icon className="ti ti-calendar" /><div><strong>Attendance is not tracked for these students yet</strong><p>It appears here once the centre maps the batch's students for attendance and starts marking it.</p></div></div>
          ) : (
            <div className="bp-grid bp-grid-3">
              <Card title="By month" icon="ti ti-calendar" sub="Present days out of class days">
                <Columns
                  max={100}
                  columns={[...report.attendance.months].reverse().filter((m) => m.total > 0).map((m) => ({ key: m.key, label: `${m.label.slice(0, 3)} ${String(m.key).slice(2, 4)}`, value: m.percent, display: `${m.percent}%`, title: m.label, tip: [['Present', m.present.toLocaleString(instituteLocale())], ['Absent', m.absent.toLocaleString(instituteLocale())], ['Attendance', `${m.percent}%`]] }))}
                />
              </Card>
              <Card title="Students by attendance" icon="ti ti-user" sub="Each student's last 30 days">
                <StackBar parts={view.attendanceBands} />
                <div className="bp-minis">
                  <Mini label="Academic year" value={report.attendance.year.percent == null ? 'NA' : `${report.attendance.year.percent}%`} note={`${report.attendance.year.absent.toLocaleString(instituteLocale())} days missed in all`} />
                  <Mini label="Under 75%" value={report.attendance.lowAttendance} note={`of ${report.attendance.tracked} tracked`} tone={report.attendance.lowAttendance > 0 ? 'low' : undefined} />
                </div>
              </Card>
              <Card title="Lowest attendance" icon="ti ti-alert" sub="Under 75% in the last 30 days">
                <StudentList students={view.lowAttendance} value={(s) => `${s.attendance.percent}%`} tone="down" onOpen={openStudent} empty="Nobody is under 75%." />
              </Card>
            </div>
          )}

          {/* ── Learning ── */}
          <div className="bp-section"><h2>Learning on the app</h2><p>Recorded lectures watched, and day-to-day activity over the last 30 days</p></div>
          <div className="bp-grid bp-grid-3">
            <Card title="Lectures watched" icon="ti ti-control-play" sub={report.lectures ? `${plural(report.lectures.videosTotal, 'video')} · ${report.lectures.courseName}` : 'Videos watched per subject'}>
              {!report.lectures ? <p className="bp-empty">{report.scope.course ? 'No video lectures are published for this course yet.' : 'Pick a course to measure lectures watched.'}</p> : (
                <BarRows rows={report.lectures.subjects.map((s) => ({ key: s.id, label: s.name, percent: s.percent, value: `${s.percent}%`, note: `${plural(s.videosTotal, 'video')} · ${s.studentsStarted} started` }))} empty="No subjects in this course." />
              )}
            </Card>
            <Card title="Students by lectures watched" icon="ti ti-user" sub="How far each student has got">
              {!report.lectures ? <p className="bp-empty">Appears once the course has video lectures.</p> : (
                <Columns height={130} columns={view.lectureBands.map((b) => ({ key: b.key, label: b.label, value: b.value, tone: b.tone === 'none' ? 'none' : undefined, tip: [['Students', b.value]] }))} />
              )}
            </Card>
            <Card title="App activity" icon="ti ti-bolt" sub="Students active each day">
              {!eng ? <p className="bp-empty">No app activity has been recorded for these students in the last 30 days.</p> : (
                <>
                  <Columns
                    height={96} showValues={false} labelEvery={7}
                    columns={eng.daily.map((d) => ({ key: d.date, label: formatDate(d.date, { year: false }), value: d.activeStudents, title: formatDate(d.date), tip: [['Active students', d.activeStudents], ['Lectures', hours(d.learnMinutes)], ['Questions', d.attempted.toLocaleString(instituteLocale())]] }))}
                    ariaLabel={`Students active per day over the last ${eng.days} days, from ${Math.min(...eng.daily.map((d) => d.activeStudents))} to ${Math.max(...eng.daily.map((d) => d.activeStudents))}`}
                  />
                  <div className="bp-minis">
                    <Mini label="Lecture time" value={hours(eng.learnMinutesPerStudent)} note="per student, 30 days" />
                    <Mini label="Questions" value={eng.questionsPerStudent.toLocaleString(instituteLocale())} note={eng.practiceAccuracy == null ? 'per student' : `per student · ${num1(eng.practiceAccuracy)}% right`} />
                    <Mini label="Not on the app" value={eng.inactiveStudents} note="in 30 days" tone={eng.inactiveStudents > 0 ? 'fair' : undefined} />
                  </div>
                </>
              )}
            </Card>
          </div>

          {/* ── Community: the app's leaderboards, rings, streaks and badges ── */}
          <BatchCommunity
            batchIds={report.scope.batches.map((b) => b.id)}
            courseId={selectedBatchIds.length ? undefined : courseIdParam || undefined}
            courseCode={selectedBatchIds.length ? undefined : courseCodeParam || undefined}
            onOpen={openStudent}
          />

          {/* ── The batch ── */}
          <div className="bp-section"><h2>The batch</h2><p>Who the students are, who mentors them and who stays in the hostel</p></div>
          <div className="bp-grid bp-grid-auto">
            <Card title="Who is in it" icon="ti ti-users">
              {comp && [['Gender', comp.gender], ['Class', comp.classOfStudy], ['Board', comp.board], ['Aspiration', comp.aspiration]].some(([, list]) => list?.length) ? (
                <div className="bp-comp">
                  {[['Gender', comp.gender], ['Class', comp.classOfStudy], ['Board', comp.board], ['Aspiration', comp.aspiration]].filter(([, list]) => list?.length).map(([label, list]) => (
                    <div key={label} className="bp-comp-row">
                      <span>{label}</span>
                      <div>{list.map((item) => <em key={item.label}>{item.label.replace(/^Aspiring /, '')} <b>{item.count}</b></em>)}</div>
                    </div>
                  ))}
                </div>
              ) : <p className="bp-empty">Students have not filled in their profiles yet.</p>}
            </Card>
            <Card title="Mentors" icon="ti ti-id-badge" sub="Students mapped to each mentor">
              {!report.mentors || (report.mentors.mentors.length === 0) ? <p className="bp-empty">No student in this selection is mapped to a mentor.</p> : (
                <>
                  <BarRows rows={report.mentors.mentors.map((m) => ({ key: m.id, label: m.name, percent: (m.students / report.scope.students) * 100, value: m.students }))} empty="" />
                  {report.mentors.unassigned > 0 && <p className="bp-foot"><Pill tone="fair">{plural(report.mentors.unassigned, 'student')}</Pill> without a mentor</p>}
                </>
              )}
            </Card>
            {report.hostel && (
              <Card title="Hostel and leave" icon="ti ti-home" sub="Residence, and hostel leave raised by parents">
                <StackBar parts={[
                  { key: 'hostel', tone: 'series', label: 'Hostellers', value: report.hostel.hostellers },
                  { key: 'day', tone: 'none', label: 'Day scholars', value: report.hostel.dayScholars },
                ]} />
                {report.hostel.residences.length > 0 && (
                  <p className="bp-foot">{report.hostel.residences.map((r) => `${r.name} ${r.students}`).join(' · ')}</p>
                )}
                <div className="bp-minis">
                  <Mini label="Away today" value={report.hostel.leaves.awayToday} note="on approved leave" />
                  <Mini label="Awaiting decision" value={report.hostel.leaves.pending} note="leave requests" tone={report.hostel.leaves.pending > 0 ? 'fair' : undefined} />
                  <Mini label="Leave · 30 days" value={report.hostel.leaves.last30Days} note={plural(report.hostel.leaves.daysLast30Days, 'day')} />
                </div>
              </Card>
            )}
            {fees && (
              <Card title="Course fees" icon="ti ti-wallet" sub={`Installments billed to ${plural(fees.students, 'student')}`} action={<Pill tone={fees.paidPercent >= 75 ? 'good' : 'ghost'}>{fees.paidPercent}% received</Pill>}>
                <StackBar money currency={fees.currency} parts={[
                  { key: 'paid', tone: 'good', label: 'Received', value: fees.paid },
                  { key: 'overdue', tone: 'low', label: 'Overdue', value: fees.overdue },
                  { key: 'later', tone: 'none', label: 'Not yet due', value: fees.outstanding - fees.overdue },
                ]} />
                <div className="bp-minis">
                  <Mini label="Billed" value={rupees(fees.billed, fees.currency)} note="in all" />
                  <Mini label="Students overdue" value={fees.overdueStudents} note={fees.overdue > 0 ? rupees(fees.overdue, fees.currency) : 'nothing overdue'} tone={fees.overdueStudents > 0 ? 'low' : undefined} />
                  <Mini label="Due in 30 days" value={rupees(fees.dueNext30Days, fees.currency)} note="coming installments" />
                </div>
              </Card>
            )}
          </div>

          {/* ── Teaching ── */}
          {(cls || fb) && (
            <>
              <div className="bp-section"><h2>Teaching and feedback</h2><p>What was on the published timetable in the last 30 days, and how students rate what they are taught</p></div>
              <div className="bp-grid bp-grid-3">
                <Card title="Classes held" icon="ti ti-calendar-stats" sub="Sessions on the timetable, by kind">
                  {!cls ? <p className="bp-empty">No published timetable for these batches in the last 30 days.</p> : (
                    <>
                      <BarRows rows={cls.types.map((t) => ({ key: t.type, label: t.label, percent: (t.hours / Math.max(...cls.types.map((x) => x.hours), 1)) * 100, value: `${num1(t.hours)} h`, note: plural(t.sessions, 'session') }))} empty="No sessions on the timetable." />
                      <div className="bp-minis">
                        <Mini label="Days scheduled" value={cls.scheduledDays} note={`of the last ${cls.days}`} />
                        <Mini label="Sessions" value={cls.sessions} />
                        <Mini label="Hours" value={num1(cls.hours)} note="timetabled" />
                      </div>
                    </>
                  )}
                </Card>
                <Card title="Who taught" icon="ti ti-id-badge" sub="Timetabled hours per instructor">
                  {!cls || cls.instructors.length === 0 ? <p className="bp-empty">No instructor is named on the timetable for this period.</p> : (
                    <BarRows rows={cls.instructors.map((i) => ({ key: i.name, label: i.name, percent: (i.hours / Math.max(...cls.instructors.map((x) => x.hours), 1)) * 100, value: `${num1(i.hours)} h`, note: plural(i.sessions, 'session') }))} empty="" />
                  )}
                </Card>
                <Card title="Student feedback" icon="ti ti-star" sub="Ratings these students have given">
                  {!fb ? <p className="bp-empty">These students have not rated a lecture, live class or quiz yet.</p> : (
                    <>
                      <div className="bp-rating">
                        <strong>{num1(fb.average)}<small> / 5</small></strong>
                        <span>{plural(fb.count, 'rating')} from {plural(fb.students, 'student')}{fb.low > 0 && <> · <b>{fb.low}</b> of 2 stars or fewer</>}</span>
                      </div>
                      <BarRows rows={[...fb.stars].reverse().map((r) => ({ key: r.stars, label: `${r.stars} star${r.stars === 1 ? '' : 's'}`, percent: (r.count / fb.count) * 100, tone: r.stars <= 2 ? 'low' : undefined, value: r.count }))} empty="" />
                      <div className="bp-minis">
                        {fb.types.map((t) => <Mini key={t.label} label={t.label} value={num1(t.average)} note={plural(t.count, 'rating')} />)}
                      </div>
                    </>
                  )}
                </Card>
              </div>
            </>
          )}

          {/* ── Roster ── */}
          <div className="bp-section"><h2>Students</h2><p>Sort any column · click a row for the student's own Student 360</p></div>
          <Roster students={view.students} batches={view.scopeBatches} hasActivity={view.hasActivity} hasMentors={view.hasMentors} onOpen={openStudent} />
        </>
      )}
    </section>
  );
}
