import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import CachedPhoto from './CachedPhoto';
import Icon from './Icon';
import { confirmDialog } from './DialogHost';
import {
  endQuizAttempt, getLiveQuizMonitor, getQuizAttemptSheet, pauseQuizAttempt, quizError, resumeQuizAttempt,
} from '../lib/quizApi';
import { findCopyGroups, paceOf } from '../lib/quizCopyDetection';
import { formatPhone } from '../lib/phone';
import { formatInstitute, instituteDay, instituteToday } from '../lib/instituteTime';
import './QuizLiveMonitor.css';

// The invigilator's monitoring screen for a quiz that is going on, laid out
// like a hall seat map: rows of seats either side of an aisle, one seat per
// student writing the quiz. A student who gave a seat code as they started
// ("5:9": fifth row, ninth seat) sits exactly there, so the map matches the
// room, empty seats included; without seat codes the seats fill in the order
// students started. A seat shows
// how much of the paper is answered; opening it shows the breakdown, the live
// score and the time left. The panel on the right is the quick summary: how
// many are writing, how long is left, who is out of focus.
//
// The attempt page saves its progress every 10 seconds while it is in focus,
// so the screen reads the monitor again every 10 seconds, and flags a seat
// whose last save is older than 15 seconds (answers not syncing) or older
// than a minute (the screen is most likely not in focus). A flagged seat
// raises a pin with the student's face and first name. Nothing shown
// here is stored: the server works it out on each read.
//
// Pace and possible copying are worked out here, in the browser, from the
// sheets the monitor sends (lib/quizCopyDetection): students moving at a
// similar pace with similar answers, the same mistakes above all, are grouped
// and their seats carry the group's number in a red circle.

const REFRESH_MS = 10000;
// The smallest hall drawn; it grows to the furthest row and seat anyone gave.
const MIN_ROWS = 6;
const MIN_COLS = 14;

const FILTERS = [
  { id: 'all', label: 'Everyone' },
  { id: 'writing', label: 'Writing' },
  { id: 'warn', label: 'Not syncing', icon: 'ti-alert' },
  { id: 'alert', label: 'Not in focus', icon: 'ti-eye' },
  { id: 'copy', label: 'Suspected copying', icon: 'ti-files' },
  { id: 'completed', label: 'Completed' },
];

function clock(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const pad = (n) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s % 60)}` : `${pad(m)}:${pad(s % 60)}`;
}

function ago(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ${s % 60}s ago`;
  return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m ago`;
}

function timeOfDay(epoch) {
  return formatInstitute(epoch, { hour: 'numeric', minute: '2-digit' });
}

// "12:48 pm", with the day when it is not today.
function dayAndTime(epoch) {
  const today = instituteDay(epoch) === instituteToday();
  return today ? timeOfDay(epoch) : `${formatInstitute(epoch, { day: 'numeric', month: 'short' })}, ${timeOfDay(epoch)}`;
}

function cleanName(name) {
  return String(name || '').replace(/\(.*?\)/g, '').trim();
}

function firstName(name) {
  return cleanName(name).split(/\s+/)[0] || 'Student';
}

function initials(name) {
  const parts = cleanName(name).split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] || '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase() || '?';
}

const MODE_LABELS = { 0: 'Not seen', 1: 'Seen', 2: 'Marked for review', 3: 'Answered, marked for review', 4: 'Answered' };

function sheetFileName(sheet, extension) {
  const slug = (text) => String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return `response-sheet-${slug(sheet.quiz?.title) || 'quiz'}-${sheet.student?.id || 'student'}-${slug(cleanName(sheet.student?.name))}.${extension}`;
}

// The response sheet as a file: everything the server sent, the attempt's own data untouched.
function downloadSheetJson(sheet) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(sheet, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = sheetFileName(sheet, 'json');
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// The response sheet as a table with a column per option, opened for the
// browser to save as PDF (the project has no PDF library). False when the
// pop-up was blocked.
function printSheet(sheet) {
  const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  const when = (epoch) => (epoch ? formatInstitute(epoch) : '—');
  const answered = sheet.responses.filter((r) => r.answer).length;
  const state = sheet.attempt.status >= 2
    ? (sheet.attempt.endReason === 4 ? 'Ended by the invigilator' : sheet.attempt.endReason === 2 ? 'Time ran out' : 'Submitted')
    : sheet.attempt.pausedAt ? 'Paused' : 'In progress';
  const rows = sheet.responses.map((r) => `<tr>
      <td class="n">${r.number}</td>
      ${['A', 'B', 'C', 'D'].map((option) => `<td class="o${r.answer === option ? ' on' : ''}">${r.answer === option ? '&#9679;' : ''}</td>`).join('')}
      <td>${esc(r.answer ? (r.mode === 3 ? 'Marked for review' : '') : (MODE_LABELS[r.mode] || 'Not seen'))}</td>
      <td class="t">${r.secondsSpent ? `${Math.floor(r.secondsSpent / 60)}m ${String(r.secondsSpent % 60).padStart(2, '0')}s` : '—'}</td>
    </tr>`).join('');

  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(sheetFileName(sheet, 'pdf').replace(/\.pdf$/, ''))}</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: 'Segoe UI', Arial, sans-serif; color: #1e293b; margin: 28px; }
  h1 { font-size: 20px; margin: 0 0 4px; }
  .meta { display: grid; grid-template-columns: repeat(2, 1fr); gap: 4px 24px; margin: 12px 0 18px; font-size: 13px; }
  .meta b { color: #64748b; font-weight: 600; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th, td { border: 1px solid #c9d9dd; padding: 6px 10px; text-align: left; }
  thead th { background: #0b5566; color: #fff; }
  th.o, td.o { width: 54px; text-align: center; }
  td.o.on { background: #dff3e6; color: #0b5566; font-size: 15px; font-weight: 700; }
  td.n, th.n { width: 54px; text-align: center; font-weight: 600; }
  td.t { width: 90px; font-variant-numeric: tabular-nums; }
  tbody tr { break-inside: avoid; }
  .foot { margin-top: 14px; font-size: 11px; color: #64748b; }
  @media print { body { margin: 12mm; } thead { display: table-header-group; } }
</style></head><body>
  <h1>Response Sheet — ${esc(sheet.quiz?.title)}</h1>
  <div class="meta">
    <div><b>Student:</b> ${esc(cleanName(sheet.student?.name))} (ID ${esc(sheet.student?.id)})</div>
    <div><b>Roll number:</b> ${esc(sheet.student?.rollNumber || '—')}</div>
    <div><b>Started:</b> ${esc(when(sheet.attempt.startTime))}</div>
    <div><b>Status:</b> ${esc(state)}</div>
    <div><b>Answered:</b> ${answered} of ${sheet.responses.length}</div>
    <div><b>Last save:</b> ${esc(when(sheet.attempt.lastSubmissionTime))}</div>
  </div>
  <table>
    <thead><tr><th class="n">Q. No.</th><th class="o">A</th><th class="o">B</th><th class="o">C</th><th class="o">D</th><th>Note</th><th>Time spent</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
  <p class="foot">Questions are in the order this student saw them. Sheet as of ${esc(when(sheet.generatedAt))} · attempt #${esc(sheet.attempt.id)}.</p>
  <script>window.onload = function () { window.print(); };</script>
</body></html>`;

  const win = window.open('', '_blank');
  if (!win) return false;
  win.document.open();
  win.document.write(html);
  win.document.close();
  return true;
}

// "5:9" → { row: 5, col: 9 }; null when there is no usable seat code.
function seatPosition(code) {
  const match = /^(\d{1,2}):(\d{1,2})$/.exec(String(code || ''));
  return match && Number(match[1]) > 0 && Number(match[2]) > 0 ? { row: Number(match[1]), col: Number(match[2]) } : null;
}

// Where everyone sits. With seat codes the map is the room: each student at
// their row and seat, the hall as large as the furthest of them. A student
// without a code, or whose seat someone else already has, waits in `unseated`.
// With no seat codes at all the seats simply fill in the order students started.
function layOutHall(seats) {
  const placed = new Map();
  const unseated = [];
  seats.forEach((seat) => {
    const at = seatPosition(seat.seatCode);
    const key = at ? `${at.row}:${at.col}` : '';
    if (at && !placed.has(key)) placed.set(key, seat);
    else unseated.push({ ...seat, seatClash: Boolean(at) });
  });

  if (placed.size === 0) {
    const rows = Math.max(MIN_ROWS, Math.ceil(seats.length / MIN_COLS));
    return { coded: false, rows, cols: MIN_COLS, unseated: [], at: (r, c) => seats[(r - 1) * MIN_COLS + (c - 1)] || null };
  }

  const positions = [...placed.keys()].map(seatPosition);
  return {
    coded: true,
    rows: Math.max(MIN_ROWS, ...positions.map((p) => p.row)),
    cols: Math.max(MIN_COLS, ...positions.map((p) => p.col)),
    unseated,
    at: (r, c) => placed.get(`${r}:${c}`) || null,
  };
}

// Whether a seat belongs to the view picked in the toolbar.
function matchesOne(seat, filter) {
  if (filter === 'copy') return Boolean(seat.copyGroup);
  if (filter === 'writing') return seat.state === 'writing';
  if (filter === 'warn') return seat.flag === 'warn';
  if (filter === 'alert') return seat.flag === 'alert';
  if (filter === 'completed') return seat.state === 'completed' || seat.state === 'time_up';
  return true;
}

// Several views can be picked at once: a seat shows when it belongs to any of
// them. None picked is "Everyone".
function matches(seat, filters) {
  return filters.length === 0 || filters.some((filter) => matchesOne(seat, filter));
}

// "38s" or "1m 05s" for a question.
function perQuestion(seconds) {
  if (seconds == null) return '—';
  const s = Math.round(seconds);
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`;
}

function Face({ seat, photos, className }) {
  const photo = seat.photo || photos[seat.candidateId];
  return (
    <CachedPhoto
      className={className}
      src={photo}
      fallback={<span className={`${className} is-initials`}>{initials(seat.name)}</span>}
    />
  );
}

function Donut({ value, total }) {
  const radius = 54;
  const length = 2 * Math.PI * radius;
  const share = total > 0 ? Math.min(1, value / total) : 0;
  return (
    <div className="qlm-donut">
      <svg viewBox="0 0 128 128" aria-hidden="true">
        <circle className="qlm-donut-track" cx="64" cy="64" r={radius} />
        <circle className="qlm-donut-value" cx="64" cy="64" r={radius} strokeDasharray={length} strokeDashoffset={length * (1 - share)} transform="rotate(-90 64 64)" />
      </svg>
      <div className="qlm-donut-text">
        <strong>{value} / {total}</strong>
        <span>Completed</span>
      </div>
    </div>
  );
}

export default function QuizLiveMonitor({ quiz, onClose }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  // The views picked in the toolbar; empty is "Everyone".
  const [filters, setFilters] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  // Seconds on this device's clock when the last answer arrived, and the tick that redraws the timers.
  const [receivedAt, setReceivedAt] = useState(0);
  const [, setTick] = useState(0);
  const requestRef = useRef(0);
  const screenRef = useRef(null);
  const [fullscreen, setFullscreen] = useState(false);
  // What is being done to the seat in view ('pause' | 'resume' | 'end' | 'json' | 'pdf'), and how it went.
  const [acting, setActing] = useState('');
  const [notice, setNotice] = useState(null);
  // Faces seen so far, by candidate: a picture is only sent while its seat is flagged.
  const photosRef = useRef({});

  const load = useCallback(async () => {
    const request = requestRef.current + 1;
    requestRef.current = request;
    setRefreshing(true);
    try {
      const next = await getLiveQuizMonitor(quiz.id);
      if (requestRef.current !== request) return;
      next.seats.forEach((seat) => { if (seat.photo) photosRef.current[seat.candidateId] = seat.photo; });
      setData(next);
      setReceivedAt(Date.now() / 1000);
      setError('');
    } catch (err) {
      // A missed refresh keeps the last picture; it says so and tries again.
      if (requestRef.current === request) setError(quizError(err).message);
    } finally {
      if (requestRef.current === request) setRefreshing(false);
    }
  }, [quiz.id]);

  useEffect(() => {
    load();
    const refresh = window.setInterval(load, REFRESH_MS);
    const tick = window.setInterval(() => setTick((n) => n + 1), 1000);
    return () => { window.clearInterval(refresh); window.clearInterval(tick); };
  }, [load]);

  // The monitor can take the whole display (a wall screen in the staff room).
  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === screenRef.current);
    document.addEventListener('fullscreenchange', onChange);
    return () => {
      document.removeEventListener('fullscreenchange', onChange);
      if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    };
  }, []);

  function toggleFullscreen() {
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    else screenRef.current?.requestFullscreen?.().catch(() => {});
  }

  useEffect(() => {
    const onKey = (event) => { if (event.key === 'Escape') { if (selectedId) setSelectedId(null); else onClose(); } };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose, selectedId]);

  // Seconds since the server's answer, so timers keep moving between refreshes.
  const elapsed = receivedAt ? Math.max(0, Date.now() / 1000 - receivedAt) : 0;
  const serverNow = (data?.serverTime || 0) + elapsed;

  // Who may be copying from whom: worked out here on each refresh, never stored.
  const copy = useMemo(
    () => (data ? findCopyGroups(data.seats, data.quiz, data.serverTime) : { groups: [], byAttempt: {} }),
    [data],
  );

  // In the order the students started, so nobody changes seat as others join.
  const seats = useMemo(() => [...(data?.seats || [])].sort((a, b) => a.attemptId - b.attemptId).map((seat) => {
    const writing = seat.state === 'writing';
    const sinceSync = writing ? seat.secondsSinceSync + elapsed : 0;
    // A paused seat keeps the time it had when it was paused.
    const left = writing ? Math.max(0, seat.secondsLeft - elapsed) : seat.state === 'paused' ? seat.secondsLeft : 0;
    // Flags go by the age of the last save as the server saw it at the last
    // refresh. Counting on from there would flag everyone between refreshes:
    // a page saving every 10 seconds, read every 10 seconds, looks up to 20
    // seconds old by this device's clock.
    let flag = '';
    if (writing && seat.secondsSinceSync > data.focusAlertSeconds) flag = 'alert';
    else if (writing && seat.secondsSinceSync > data.syncWarningSeconds) flag = 'warn';
    // The clock ran out between two refreshes.
    const state = writing && left <= 0 ? 'time_up' : seat.state;
    return { ...seat, state, sinceSync, left, flag, copyGroup: copy.byAttempt[seat.attemptId] || 0 };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [data, copy, Math.floor(elapsed)]);

  const counts = useMemo(() => ({
    all: seats.length,
    writing: seats.filter((s) => s.state === 'writing').length,
    warn: seats.filter((s) => s.flag === 'warn').length,
    alert: seats.filter((s) => s.flag === 'alert').length,
    copy: seats.filter((s) => s.copyGroup).length,
    completed: seats.filter((s) => s.state === 'completed' || s.state === 'time_up').length,
    paused: seats.filter((s) => s.state === 'paused').length,
    handedIn: seats.filter((s) => s.state === 'completed').length,
    timeUp: seats.filter((s) => s.state === 'time_up').length,
  }), [seats]);

  const selected = seats.find((seat) => seat.attemptId === selectedId) || null;
  const seatById = new Map(seats.map((seat) => [seat.attemptId, seat]));
  const selectedPace = selected ? paceOf(selected, data.quiz, serverNow) : null;
  const selectedGroup = selected?.copyGroup ? copy.groups.find((group) => group.number === selected.copyGroup) : null;
  const sittings = data?.sittings || [];

  // The hall: a matrix of rows and seats with an aisle down the middle.
  const hall = layOutHall(seats);
  const capacity = hall.rows * hall.cols;
  const leftCols = Math.ceil(hall.cols / 2);
  const rowNumbers = Array.from({ length: hall.rows }, (_, i) => i + 1);
  const colNumbers = Array.from({ length: hall.cols }, (_, i) => i + 1);
  // Seats and the gaps between rows shrink as the hall grows, so it stays on one screen.
  const seatWidth = hall.cols <= 14 ? 42 : hall.cols <= 18 ? 36 : hall.cols <= 24 ? 30 : 24;
  const rowGap = hall.rows <= 6 ? 46 : hall.rows <= 8 ? 34 : hall.rows <= 10 ? 24 : 16;
  const dense = rowGap < 34 || seatWidth < 36;

  // How long is left: by the schedule (the last batch window to close), and
  // by the students themselves (the last one whose own time runs out).
  const scheduleEnd = sittings.reduce((latest, s) => Math.max(latest, s.scheduledEnd || 0), 0);
  const writingSeats = seats.filter((s) => s.state === 'writing');
  const lastStudentEnd = writingSeats.reduce((latest, s) => Math.max(latest, s.endsAt || 0), 0);
  const flagged = seats.filter((s) => s.flag).sort((a, b) => b.sinceSync - a.sinceSync);

  // Pause, resume or end the attempt of the seat in view; the monitor comes back with the answer.
  async function act(action, seat) {
    if (acting) return;
    if (action === 'end') {
      const confirmed = await confirmDialog({
        title: 'End This Student’s Exam',
        message: `End the exam of ${cleanName(seat.name)} now?\n\n${seat.answered === 1 ? 'The 1 answer saved so far is handed in as it is' : `The ${seat.answered} answers saved so far are handed in as they are`} and the student cannot continue. This cannot be undone.`,
        confirmLabel: 'End Exam',
        confirmIcon: 'ti-power-off',
        danger: true,
        defaultCancel: true,
      });
      if (!confirmed) return;
    }
    setActing(action);
    setNotice(null);
    try {
      const next = await { pause: pauseQuizAttempt, resume: resumeQuizAttempt, end: endQuizAttempt }[action](seat.attemptId);
      requestRef.current += 1; // a refresh already on its way is older than this
      setData(next);
      setReceivedAt(Date.now() / 1000);
      setNotice({ tone: 'good', text: { pause: 'Paused. The student’s timer has stopped; their screen shows a pause notice within 10 seconds.', resume: 'Resumed. The paused time was given back.', end: 'Exam ended. The answers saved so far were handed in.' }[action] });
    } catch (err) {
      setNotice({ tone: 'error', text: quizError(err).message });
    } finally {
      setActing('');
    }
  }

  async function download(format, seat) {
    if (acting) return;
    setActing(format);
    setNotice(null);
    try {
      const sheet = await getQuizAttemptSheet(seat.attemptId);
      if (format === 'json') downloadSheetJson(sheet);
      else if (!printSheet(sheet)) setNotice({ tone: 'error', text: 'The pop-up was blocked. Allow pop-ups for this site to save the sheet as PDF.' });
    } catch (err) {
      setNotice({ tone: 'error', text: quizError(err).message });
    } finally {
      setActing('');
    }
  }

  function renderSeat(seat, key) {
    if (!seat) return <span key={key} className="qlm-seat is-empty" aria-hidden="true"><i /></span>;
    const tone = seat.state === 'completed' ? 'done' : seat.state === 'time_up' ? 'timeup' : seat.state === 'paused' ? 'paused' : seat.flag || 'writing';
    const dimmed = !matches(seat, filters);
    // Names only on the map and in the lists; the student's id is in their seat details.
    const label = firstName(seat.name);
    const status = seat.state === 'completed' ? 'completed' : seat.state === 'time_up' ? 'time up' : seat.state === 'paused' ? `paused, ${clock(seat.left)} left` : `${seat.progress}% answered, ${clock(seat.left)} left`;
    return (
      <button
        key={key}
        type="button"
        className={`qlm-seat is-${tone}${selectedId === seat.attemptId ? ' selected' : ''}${dimmed ? ' is-dimmed' : ''}`}
        onClick={() => { setSelectedId(seat.attemptId); setNotice(null); }}
        title={`${cleanName(seat.name)}${seat.seatCode ? ` · seat ${seat.seatCode}${seat.seatClash ? ' (already taken)' : ''}` : ''} · ${status}`}
        aria-label={`${cleanName(seat.name)}: ${status}${seat.flag === 'alert' ? ', screen not in focus' : seat.flag === 'warn' ? ', answers not syncing' : ''}${seat.copyGroup ? `, suspected copying, group ${seat.copyGroup}` : ''}`}
        data-testid={`quiz-live-seat-${seat.attemptId}`}
      >
        {seat.flag && !dimmed ? (
          <span className={`qlm-pin is-${seat.flag}`}>
            <span className="qlm-pin-label">{label}</span>
            <span className="qlm-pin-head">
              <Face seat={seat} photos={photosRef.current} className="qlm-pin-face" />
              <span className="qlm-pin-badge"><Icon className={`ti ${seat.flag === 'alert' ? 'ti-eye' : 'ti-alert'}`} /></span>
            </span>
          </span>
        ) : null}
        {seat.copyGroup ? <span className="qlm-copy-dot" title={`Suspected copying: group ${seat.copyGroup}`}>{seat.copyGroup}</span> : null}
        <span className="qlm-seat-cushion">
          {seat.state === 'completed' ? <Icon className="ti ti-check" /> : seat.state === 'time_up' ? <Icon className="ti ti-time" /> : seat.state === 'paused' ? <Icon className="ti ti-control-pause" /> : <b>{seat.progress}</b>}
        </span>
        <i><em style={{ width: `${seat.state === 'writing' || seat.state === 'paused' ? seat.progress : 100}%` }} /></i>
      </button>
    );
  }

  return (
    <div className={`qlm-backdrop${fullscreen ? ' is-fullscreen' : ''}`} role="presentation" ref={screenRef}>
      <div className="qlm-screen" role="dialog" aria-modal="true" aria-label="Live quiz monitor">
        <header className="qlm-header">
          <button type="button" className="qlm-back" onClick={onClose} aria-label="Back to the quiz listing"><Icon className="ti ti-angle-left" /></button>
          <div className="qlm-title">
            <span className="qlm-live"><span className="qlm-live-dot" /> Quiz Going On</span>
            <h3>{data?.quiz?.title || quiz.title}</h3>
            <p>
              {sittings.length
                ? sittings.map((s) => `${s.batchName} (${s.instanceLabel}) · ${dayAndTime(s.scheduledStart)} – ${dayAndTime(s.scheduledEnd)}`).join('   ·   ')
                : 'No batch window is open right now.'}
            </p>
          </div>
          <div className="qlm-header-side">
            <span className="qlm-refresh" title="This screen refreshes by itself every 10 seconds">
              <span className="qlm-breath" />
              {error ? 'Refresh failed, trying again…' : receivedAt ? `Updated ${Math.floor(elapsed)}s ago` : 'Loading…'}
            </span>
            <button type="button" className={`qlm-icon-btn ${refreshing ? 'is-busy' : ''}`} onClick={load} aria-label="Refresh now" title="Refresh now"><Icon className="ti ti-reload" /></button>
            <button type="button" className="qlm-icon-btn" onClick={toggleFullscreen} aria-label={fullscreen ? 'Leave full screen' : 'Full screen'} title={fullscreen ? 'Leave full screen' : 'Full screen'} data-testid="quiz-live-fullscreen">
              <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                {fullscreen
                  ? <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />
                  : <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />}
              </svg>
            </button>
          </div>
        </header>

        <div className="qlm-toolbar">
          <div className="qlm-filters" role="group" aria-label="Show">
            {FILTERS.map((option) => {
              // "Everyone" clears the others; the others are picked together.
              const everyone = option.id === 'all';
              const active = everyone ? filters.length === 0 : filters.includes(option.id);
              return (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={active}
                  className={`qlm-filter is-${option.id}${active ? ' active' : ''}`}
                  onClick={() => setFilters((current) => (everyone ? [] : current.includes(option.id) ? current.filter((id) => id !== option.id) : [...current, option.id]))}
                >
                  {option.icon ? <Icon className={`ti ${option.icon}`} /> : null}
                  {option.label} <span className="qlm-filter-count">{counts[option.id]}</span>
                </button>
              );
            })}
          </div>
          <div className="qlm-legend">
            <span><i className="qlm-key is-writing" /> Syncing</span>
            <span><i className="qlm-key is-warn" /> No save for 15s</span>
            <span><i className="qlm-key is-alert" /> No save for 1 min</span>
            <span><i className="qlm-key is-done" /> Completed</span>
          </div>
        </div>

        <div className="qlm-body">
          <section className="qlm-hall">
            {data === null && !error ? (
              <div className="qlm-empty"><Icon className="ti ti-reload" /> Loading the seats…</div>
            ) : data === null ? (
              <div className="qlm-empty is-error" role="alert">
                <Icon className="ti ti-alert" />
                <p>{error}</p>
                <button type="button" className="page-action-button" onClick={load}><Icon className="ti ti-reload" /> Retry</button>
              </div>
            ) : (
              <>
                <div className="qlm-desk"><Icon className="ti ti-blackboard" /> Teacher’s Desk</div>
                <div className={`qlm-rows${dense ? ' is-dense' : ''}`} style={{ '--seat-w': `${seatWidth}px`, '--row-gap': `${rowGap}px` }}>
                  <div className="qlm-row is-head" aria-hidden="true">
                    <span className="qlm-row-label is-blank" />
                    <div className="qlm-block">{colNumbers.slice(0, leftCols).map((c) => <span key={c} className="qlm-col-label">{c}</span>)}</div>
                    <div className="qlm-aisle" />
                    <div className="qlm-block">{colNumbers.slice(leftCols).map((c) => <span key={c} className="qlm-col-label">{c}</span>)}</div>
                    <span className="qlm-row-label is-blank" />
                  </div>
                  {rowNumbers.map((r) => (
                    <div className="qlm-row" key={r}>
                      <span className="qlm-row-label">R{r}</span>
                      <div className="qlm-block">{colNumbers.slice(0, leftCols).map((c) => renderSeat(hall.at(r, c), `${r}-${c}`))}</div>
                      <div className="qlm-aisle" aria-hidden="true" />
                      <div className="qlm-block">{colNumbers.slice(leftCols).map((c) => renderSeat(hall.at(r, c), `${r}-${c}`))}</div>
                      <span className="qlm-row-label">R{r}</span>
                    </div>
                  ))}
                  {hall.unseated.length ? (
                    <div className="qlm-unseated">
                      <span className="qlm-unseated-label">
                        No seat code <b>{hall.unseated.length}</b>
                        {hall.unseated.some((seat) => seat.seatClash) ? <em>· includes students who gave a seat someone else already has</em> : null}
                      </span>
                      <div className="qlm-block is-wrap">{hall.unseated.map((seat) => renderSeat(seat, `u-${seat.attemptId}`))}</div>
                    </div>
                  ) : null}
                </div>
                {seats.length === 0 ? <p className="qlm-hall-note">Nobody is writing this quiz right now. Seats fill in as students start.</p> : null}
              </>
            )}
          </section>

          <aside className="qlm-side">
            {selected ? (
              <div className="qlm-card qlm-detail" aria-label={`Seat of ${selected.name}`}>
                <div className="qlm-detail-head">
                  <Face seat={selected} photos={photosRef.current} className="qlm-avatar" />
                  <div>
                    <strong>{cleanName(selected.name)}</strong>
                    <small>{[`ID ${selected.candidateId}`, selected.seatCode ? `Seat ${selected.seatCode}` : 'No seat code', selected.rollNumber, selected.batchName, selected.instanceLabel].filter(Boolean).join(' · ')}</small>
                  </div>
                  <button type="button" className="qlm-icon-btn is-small" onClick={() => setSelectedId(null)} aria-label="Close seat details"><Icon className="ti ti-close" /></button>
                </div>

                {selected.flag === 'alert' ? (
                  <p className="qlm-callout is-alert"><Icon className="ti ti-eye" /> <span><strong>Screen Not in Focus.</strong> No save for {ago(selected.sinceSync).replace(' ago', '')}. The quiz window may be minimised or another tab is open.</span></p>
                ) : selected.flag === 'warn' ? (
                  <p className="qlm-callout is-warn"><Icon className="ti ti-alert" /> <span><strong>Answers not syncing.</strong> The last save was {ago(selected.sinceSync)}; one is expected every 10 seconds.</span></p>
                ) : null}

                {selectedGroup ? (
                  <p className="qlm-callout is-alert">
                    <span className="qlm-copy-dot is-inline">{selectedGroup.number}</span>
                    <span>
                      <strong>Suspected copying.</strong> Similar pace and answers, the same mistakes included, as{' '}
                      {selectedGroup.attemptIds.filter((id) => id !== selected.attemptId).map((id) => {
                        const other = seatById.get(id);
                        return other ? cleanName(other.name) : '';
                      }).filter(Boolean).join(', ')}.
                    </span>
                  </p>
                ) : null}

                <div className="qlm-tiles">
                  <div className="qlm-tile">
                    <span>Live score</span>
                    <strong>{selected.liveScore}<small>/{selected.scoreBase}</small></strong>
                    <em>As things stand; not final</em>
                  </div>
                  <div className="qlm-tile">
                    <span>{selected.state === 'writing' ? 'Time left' : selected.state === 'paused' ? 'Time left (paused)' : 'Status'}</span>
                    <strong>{selected.state === 'writing' || selected.state === 'paused' ? clock(selected.left) : selected.state === 'completed' ? 'Done' : 'Time up'}</strong>
                    <em>
                      {selected.state === 'completed' && selected.finishedAt
                        ? `${selected.endedByInvigilator ? 'Ended by the invigilator' : 'Handed in'} ${timeOfDay(selected.finishedAt)}`
                        : selected.state === 'paused'
                          ? `Paused since ${timeOfDay(selected.pausedAt)}`
                          : `${timeOfDay(selected.startedAt)} – ${timeOfDay(selected.endsAt)}`}
                    </em>
                  </div>
                </div>

                <div className="qlm-progress-bar" aria-hidden="true">
                  <i className="is-answered" style={{ flexGrow: selected.answered - selected.answeredForReview }} />
                  <i className="is-answered-review" style={{ flexGrow: selected.answeredForReview }} />
                  <i className="is-review" style={{ flexGrow: selected.forReview }} />
                  <i className="is-seen" style={{ flexGrow: selected.seen }} />
                  <i className="is-notseen" style={{ flexGrow: selected.notSeen }} />
                </div>
                <dl className="qlm-list">
                  <div><dt><i className="qlm-dot is-answered" /> Attempted</dt><dd>{selected.answered}<small> of {selected.total}</small></dd></div>
                  <div><dt><i className="qlm-dot is-answered-review" /> …of them marked for review</dt><dd>{selected.answeredForReview}</dd></div>
                  <div><dt><i className="qlm-dot is-review" /> Marked for review, no answer</dt><dd>{selected.forReview}</dd></div>
                  <div><dt><i className="qlm-dot is-seen" /> Seen, not attempted</dt><dd>{selected.seen}</dd></div>
                  <div><dt><i className="qlm-dot is-notseen" /> Not seen</dt><dd>{selected.notSeen}</dd></div>
                  <div>
                    <dt>Pace</dt>
                    <dd>
                      {perQuestion(selectedPace.secondsPerQuestion)}<small> per question{selectedPace.idealSecondsPerQuestion ? ` · ideal ${perQuestion(selectedPace.idealSecondsPerQuestion)}` : ''}</small>
                    </dd>
                  </div>
                  <div><dt>Pace check</dt><dd><small>{selectedPace.label}</small></dd></div>
                  <div><dt>Last save</dt><dd>{selected.state === 'writing' ? ago(selected.sinceSync) : timeOfDay(selected.lastSyncAt)}</dd></div>
                  {selected.mobile ? <div><dt>Mobile</dt><dd>{formatPhone(selected, 'mobile')}</dd></div> : null}
                </dl>

                {notice ? <p className={`qlm-callout ${notice.tone === 'error' ? 'is-alert' : 'is-good'}`} role="status"><Icon className={`ti ${notice.tone === 'error' ? 'ti-alert' : 'ti-check'}`} /> <span>{notice.text}</span></p> : null}

                <div className="qlm-actions">
                  {selected.state === 'writing' ? (
                    <button type="button" className="qlm-btn" onClick={() => act('pause', selected)} disabled={Boolean(acting)} data-testid="quiz-live-pause">
                      <Icon className="ti ti-control-pause" /> {acting === 'pause' ? 'Pausing…' : 'Pause Exam'}
                    </button>
                  ) : null}
                  {selected.state === 'paused' ? (
                    <button type="button" className="qlm-btn is-primary" onClick={() => act('resume', selected)} disabled={Boolean(acting)} data-testid="quiz-live-resume">
                      <Icon className="ti ti-control-play" /> {acting === 'resume' ? 'Resuming…' : 'Resume Exam'}
                    </button>
                  ) : null}
                  {selected.state === 'writing' || selected.state === 'paused' || selected.state === 'time_up' ? (
                    <button type="button" className="qlm-btn is-danger" onClick={() => act('end', selected)} disabled={Boolean(acting)} data-testid="quiz-live-end">
                      <Icon className="ti ti-power-off" /> {acting === 'end' ? 'Ending…' : 'End Exam'}
                    </button>
                  ) : null}
                </div>
                <div className="qlm-downloads">
                  <span><Icon className="ti ti-download" /> Download Response Sheet</span>
                  <button type="button" className="qlm-btn is-small" onClick={() => download('pdf', selected)} disabled={Boolean(acting)} data-testid="quiz-live-sheet-pdf">{acting === 'pdf' ? '…' : 'PDF'}</button>
                  <button type="button" className="qlm-btn is-small" onClick={() => download('json', selected)} disabled={Boolean(acting)} data-testid="quiz-live-sheet-json">{acting === 'json' ? '…' : 'JSON'}</button>
                </div>
              </div>
            ) : null}

            <div className="qlm-card qlm-summary">
              <Donut value={counts.handedIn} total={counts.all} />
              <ul className="qlm-stats">
                <li><Icon className="ti ti-user" /><div><strong>{counts.all}</strong><span>Total students</span></div></li>
                <li className="is-writing"><Icon className="ti ti-pencil" /><div><strong>{counts.writing}</strong><span>Writing now</span></div></li>
                {counts.paused ? <li><Icon className="ti ti-control-pause" /><div><strong>{counts.paused}</strong><span>Paused by you</span></div></li> : null}
                <li className="is-done"><Icon className="ti ti-check" /><div><strong>{counts.handedIn}</strong><span>Completed</span></div></li>
                <li className="is-warn"><Icon className="ti ti-alert" /><div><strong>{counts.warn}</strong><span>Not syncing</span></div></li>
                <li className="is-alert"><Icon className="ti ti-eye" /><div><strong>{counts.alert}</strong><span>Not in focus</span></div></li>
                <li className="is-alert"><Icon className="ti ti-files" /><div><strong>{counts.copy}</strong><span>Suspected copying{copy.groups.length ? ` · ${copy.groups.length} group${copy.groups.length > 1 ? 's' : ''}` : ''}</span></div></li>
                {counts.timeUp ? <li><Icon className="ti ti-time" /><div><strong>{counts.timeUp}</strong><span>Time up, not handed in</span></div></li> : null}
              </ul>
            </div>

            <div className="qlm-card">
              <h4><Icon className="ti ti-timer" /> Time left</h4>
              <div className="qlm-times">
                <div>
                  <span>By the schedule</span>
                  <strong>{scheduleEnd ? clock(scheduleEnd - serverNow) : '—'}</strong>
                  <em>{scheduleEnd ? `Window closes ${dayAndTime(scheduleEnd)}` : 'No batch window is open'}</em>
                </div>
                <div>
                  <span>Last student</span>
                  <strong>{lastStudentEnd ? clock(lastStudentEnd - serverNow) : '—'}</strong>
                  <em>{lastStudentEnd ? `Their time ends ${dayAndTime(lastStudentEnd)}` : 'Nobody is writing'}</em>
                </div>
              </div>
            </div>

            {copy.groups.length ? (
              <div className="qlm-card">
                <h4><Icon className="ti ti-files" /> Suspected copying</h4>
                <ul className="qlm-groups">
                  {copy.groups.map((group) => {
                    const strongest = group.pairs.reduce((best, pair) => (pair.sameWrong > best.sameWrong ? pair : best), group.pairs[0]);
                    return (
                      <li key={group.number}>
                        <span className="qlm-copy-dot is-inline">{group.number}</span>
                        <div>
                          <div className="qlm-group-members">
                            {group.attemptIds.map((id) => {
                              const seat = seatById.get(id);
                              return seat ? (
                                <button key={id} type="button" className={selectedId === id ? 'active' : ''} onClick={() => setSelectedId(id)}>
                                  {cleanName(seat.name)}
                                </button>
                              ) : null;
                            })}
                          </div>
                          <small>Similar pace · {strongest.same} of {strongest.common} shared answers identical, {strongest.sameWrong} of them the same wrong answer</small>
                        </div>
                      </li>
                    );
                  })}
                </ul>
                <p className="qlm-fineprint">A hint to go and look, worked out on this screen from pace and answers. It is not stored and is not proof.</p>
              </div>
            ) : null}

            {flagged.length ? (
              <div className="qlm-card">
                <h4><Icon className="ti ti-eye" /> Needs a look</h4>
                <ul className="qlm-watch">
                  {flagged.map((seat) => (
                    <li key={seat.attemptId}>
                      <button type="button" className={`is-${seat.flag}`} onClick={() => setSelectedId(seat.attemptId)}>
                        <Face seat={seat} photos={photosRef.current} className="qlm-watch-face" />
                        <span><strong>{cleanName(seat.name)}</strong><small>{seat.flag === 'alert' ? 'Screen not in focus' : 'Answers not syncing'}</small></span>
                        <em>{ago(seat.sinceSync).replace(' ago', '')}</em>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            <div className="qlm-card">
              <h4><Icon className="ti ti-layout-grid2" /> Seats Info</h4>
              <div className="qlm-seatinfo">
                <div><span className="qlm-seat is-empty is-sample"><i /></span><strong>{Math.max(0, capacity - counts.all)}</strong><span>Available</span></div>
                <div><span className="qlm-seat is-writing is-sample"><span className="qlm-seat-cushion" /><i /></span><strong>{counts.writing - counts.warn - counts.alert}</strong><span>Writing</span></div>
                <div><span className="qlm-seat is-done is-sample"><span className="qlm-seat-cushion"><Icon className="ti ti-check" /></span><i /></span><strong>{counts.handedIn}</strong><span>Completed</span></div>
                <div><span className="qlm-seat is-alert is-sample"><span className="qlm-seat-cushion" /><i /></span><strong>{counts.warn + counts.alert}</strong><span>Flagged</span></div>
              </div>
              <p className="qlm-fineprint">
                The number on a seat is the share of the paper answered.{' '}
                {hall.coded ? 'Students sit at the row and seat they gave as they started.' : 'No seat codes were given, so seats fill in the order students start.'}
              </p>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
