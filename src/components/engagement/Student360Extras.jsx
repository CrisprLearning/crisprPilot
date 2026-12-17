import React, { useEffect, useMemo, useState } from 'react';
import Icon from '../Icon';
import { apiErrorMessage } from '../../lib/api';
import { getStudentCourseProgress, getStudentProgressReports } from '../../lib/studentViewApi';
import { Fact, clampPct, dayText, plural } from './EngagementKit';
import './studentEngagement.css';

/**
 * The cards of the parent portal's Student 360 that the staff page lacked:
 * lectures watched per subject (with chapters), the progress reports issued
 * to the family, the recent quiz scores with accuracy, and the attendance
 * calendar with its 30-day / month / year / streak tiles.
 */

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const scoreTone = (p) => (p >= 75 ? 'good' : p >= 50 ? 'fair' : 'low');
const attLabel = (p) => (p >= 85 ? 'High' : p >= 70 ? 'Fair' : 'Low');

function useRead(read, candidateId, fallback) {
  const [state, setState] = useState({ loading: true, error: '', data: null });
  useEffect(() => {
    const controller = new AbortController();
    setState({ loading: true, error: '', data: null });
    read(candidateId, { signal: controller.signal })
      .then((data) => setState({ loading: false, error: '', data }))
      .catch((err) => { if (!controller.signal.aborted) setState({ loading: false, error: apiErrorMessage(err, fallback), data: null }); });
    return () => controller.abort();
  }, [read, candidateId, fallback]);
  return state;
}

function Panel({ title, icon, action, children }) {
  return (
    <section className="s360-card">
      <header className="s360-card-head">
        <h3>{icon && <Icon className={icon} />}{title}</h3>
        {action}
      </header>
      <div className="s360-card-body">{children}</div>
    </section>
  );
}

/** Videos watched per subject of the student's course; a subject opens to its chapters. */
export function LecturesWatchedCard({ candidateId }) {
  const { loading, error, data } = useRead(getStudentCourseProgress, candidateId, 'Could not load the lectures watched.');
  const [open, setOpen] = useState(null);
  const subjects = data?.subjects || [];
  const done = subjects.reduce((sum, s) => sum + (s.modulesDone || 0), 0);
  const total = subjects.reduce((sum, s) => sum + (s.modulesTotal || 0), 0);

  return (
    <Panel title="Lectures Watched" icon="fa fa-play-circle-o" action={total > 0 ? <span className="s360-count-chip">{done} / {total} videos</span> : null}>
      {loading && <p className="s360-attend-note"><Icon className="fa fa-spinner fa-spin" /> Loading…</p>}
      {error && <p className="s360-attend-note" role="alert">{error}</p>}
      {!loading && !error && subjects.length === 0 && <p className="s360-attend-note">No video progress yet. It appears once the student starts watching course modules.</p>}
      {subjects.length > 0 && (
        <>
          {data.courseName && <p className="s360-muted" style={{ margin: '0 0 8px' }}>{data.courseName}</p>}
          <ul className="se-lectures">
            {subjects.map((s) => (
              <li key={s.id}>
                <button type="button" className="se-lecture-row" aria-expanded={open === s.id} onClick={() => setOpen(open === s.id ? null : s.id)}>
                  <span>
                    <strong>{s.name}</strong>
                    <small>{s.modulesDone} of {plural(s.modulesTotal, 'video')}{s.totalHours ? ` · ${s.watchHours ?? 0} of ${s.totalHours} h` : ''}</small>
                  </span>
                  <span className="se-bar" aria-hidden="true"><i style={{ width: `${clampPct(s.percent)}%` }} /></span>
                  <b>{s.percent}%</b>
                  <Icon className="ti ti-angle-right" />
                </button>
                {open === s.id && (
                  <ul className="se-chapters">
                    {(s.chapters || []).map((c) => (
                      <li key={c.id}>
                        <span title={c.name}>{c.name}</span>
                        <span className="se-bar" aria-hidden="true"><i style={{ width: `${clampPct(c.percent)}%` }} /></span>
                        <em>{c.modulesDone} / {c.modulesTotal} · {c.percent}%</em>
                      </li>
                    ))}
                    {(s.chapters || []).length === 0 && <li><span>No chapters in this subject.</span></li>}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </Panel>
  );
}

/** The progress reports (PDFs) the centre issued, newest first. */
export function ProgressReportsCard({ candidateId }) {
  const { loading, error, data } = useRead(getStudentProgressReports, candidateId, 'Could not load the progress reports.');
  const reports = Array.isArray(data) ? data : [];
  const [all, setAll] = useState(false);
  const shown = all ? reports : reports.slice(0, 4);

  return (
    <Panel title="Progress Reports" icon="fa fa-file-pdf-o" action={<span className="s360-count-chip">{plural(reports.length, 'report')}</span>}>
      {loading && <p className="s360-attend-note"><Icon className="fa fa-spinner fa-spin" /> Loading…</p>}
      {error && <p className="s360-attend-note" role="alert">{error}</p>}
      {!loading && !error && reports.length === 0 && <p className="s360-attend-note">No progress report has been issued to this student yet.</p>}
      {shown.length > 0 && (
        <ul className="se-reports">
          {shown.map((r) => (
            <li key={r.id}>
              <Icon className="fa fa-file-pdf-o" />
              <div>
                <strong title={r.title}>{r.title}</strong>
                <small>Issued {dayText(r.issuedOn, { day: 'numeric', month: 'short', year: 'numeric' })}</small>
              </div>
              {r.url && <a href={r.url} target="_blank" rel="noopener noreferrer">Open <Icon className="ti ti-external-link" /></a>}
            </li>
          ))}
        </ul>
      )}
      {reports.length > 4 && (
        <div className="se-pager"><span /><button type="button" onClick={() => setAll((v) => !v)}>{all ? 'Show fewer' : `Show all ${reports.length}`}</button></div>
      )}
    </Panel>
  );
}

const QUIZ_PAGE = 6;

/** Attempted quizzes, newest first, with the score and the accuracy. */
export function RecentScoresCard({ quizzes = [] }) {
  const [page, setPage] = useState(0);
  useEffect(() => { setPage(0); }, [quizzes]);
  const pages = Math.max(1, Math.ceil(quizzes.length / QUIZ_PAGE));
  const current = Math.min(page, pages - 1);
  const rows = quizzes.slice(current * QUIZ_PAGE, (current + 1) * QUIZ_PAGE);

  return (
    <Panel title="Recent Scores" icon="fa fa-list-ul" action={<span className="s360-count-chip">{plural(quizzes.length, 'attempt')}</span>}>
      {quizzes.length === 0 ? <p className="s360-attend-note">No quizzes attempted yet.</p> : (
        <>
          <div className="se-table-wrap">
            <table className="se-table">
              <thead><tr><th>Quiz</th><th>Date</th><th className="is-num">Score</th><th className="is-num">Accuracy</th></tr></thead>
              <tbody>
                {rows.map((q) => (
                  <tr key={q.attemptId}>
                    <td><strong>{q.title}</strong></td>
                    <td className="is-muted">{dayText(q.dateOfExam, { day: 'numeric', month: 'short', year: 'numeric' })}</td>
                    <td className="is-num">{q.score}{q.max ? <span className="is-muted"> / {q.max}</span> : null}</td>
                    <td className="is-num">{q.accuracy == null ? '—' : <span className={`se-pill is-${scoreTone(Number(q.accuracy))}`}>{q.accuracy}%</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {quizzes.length > QUIZ_PAGE && (
            <div className="se-pager">
              <span>Showing {current * QUIZ_PAGE + 1}–{current * QUIZ_PAGE + rows.length} of {quizzes.length}</span>
              <div>
                <button type="button" disabled={current === 0} onClick={() => setPage(current - 1)}>Previous</button>
                <span>Page {current + 1} of {pages}</span>
                <button type="button" disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>Next</button>
              </div>
            </div>
          )}
        </>
      )}
    </Panel>
  );
}

/**
 * The month calendar (present / absent / off) and the attendance tiles,
 * under the monthly bars. `attendance` is student-360's: months newest first,
 * each with its days.
 */
export function AttendanceCalendar({ attendance }) {
  const months = attendance?.months || [];
  const [index, setIndex] = useState(0);
  useEffect(() => { setIndex(0); }, [attendance]);
  const month = months[Math.min(index, months.length - 1)];

  const cells = useMemo(() => {
    if (!month?.days?.length) return [];
    const lead = (month.days[0].weekday + 6) % 7;   // weekday 0 = Sunday; Monday first
    return [...Array.from({ length: lead }, () => null), ...month.days];
  }, [month]);

  const year = useMemo(() => {
    const present = months.reduce((sum, m) => sum + (m.present || 0), 0);
    const absent = months.reduce((sum, m) => sum + (m.absent || 0), 0);
    return { present, absent, counted: present + absent, percent: present + absent ? Math.round((present / (present + absent)) * 100) : null };
  }, [months]);

  // Consecutive class days attended, counting back from the latest marked day.
  const streak = useMemo(() => {
    const days = months.flatMap((m) => m.days || []).filter((d) => d.status === 'present' || d.status === 'absent').sort((a, b) => (a.date < b.date ? 1 : -1));
    let n = 0;
    for (const d of days) { if (d.status === 'present') n += 1; else break; }
    return n;
  }, [months]);
  const lastAbsent = useMemo(
    () => months.flatMap((m) => m.days || []).filter((d) => d.status === 'absent').map((d) => d.date).sort().pop() || null,
    [months]
  );

  if (!month) return null;
  const since = months.length ? String(months[months.length - 1].label || '').split(' ')[0] : '';

  return (
    <div className="se-att">
      <div>
        <div className="se-att-head">
          <strong>{month.label}</strong>
          <div className="se-att-nav">
            <button type="button" onClick={() => setIndex(index + 1)} disabled={index >= months.length - 1} aria-label="Previous month" title="Previous month"><Icon className="ti ti-angle-left" /></button>
            <button type="button" onClick={() => setIndex(index - 1)} disabled={index <= 0} aria-label="Next month" title="Next month"><Icon className="ti ti-angle-right" /></button>
          </div>
        </div>
        <div className="se-att-week" aria-hidden="true">{WEEKDAYS.map((d) => <span key={d}>{d}</span>)}</div>
        <div className="se-att-grid">
          {cells.map((c, i) => {
            if (!c) return <span key={`pad-${i}`} className="se-att-cell is-empty" />;
            const title = `${dayText(c.date, { weekday: 'short', day: 'numeric', month: 'short' })} · ${c.status}${c.late ? ' · late' : ''}`;
            return <span key={c.date} className={`se-att-cell is-${c.status}${c.late ? ' is-late' : ''}`} title={title} aria-label={title}>{c.day}</span>;
          })}
        </div>
        <div className="se-att-key">
          <span><i className="is-present" />Present {month.present ?? 0}</span>
          <span><i className="is-absent" />Absent {month.absent ?? 0}</span>
          <span><i />Holiday, off or upcoming</span>
        </div>
      </div>
      <div className="se-att-tiles">
        <Fact label="Last 30 days" value={`${attendance.percent}%`} note={`${attLabel(attendance.percent)}${attendance.percentDelta ? ` · ${attendance.percentDelta > 0 ? '+' : ''}${attendance.percentDelta}% on the 30 days before` : ''}`} tone={attendance.percent < 70 ? 'low' : undefined} />
        <Fact label="This month" value={`${months[0]?.present ?? 0} / ${months[0]?.total ?? 0}`} note={`classes attended in ${months[0]?.label || 'this month'}`} />
        <Fact label={since ? `Since ${since}` : 'Academic year'} value={year.percent == null ? '—' : `${year.percent}%`} note={`${year.present} present · ${year.absent} absent`} />
        <Fact label="Attendance streak" value={plural(streak, 'class day')} note={lastAbsent ? `last absent on ${dayText(lastAbsent)}` : 'never marked absent'} />
      </div>
    </div>
  );
}
