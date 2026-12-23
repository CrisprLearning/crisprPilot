import React, { useEffect, useState } from 'react';
import Icon from '../Icon';
import { apiError } from '../../lib/api';
import { ATTENDANCE_STATUS, HALF_DAY_OPTIONS, LEAVE_STATUS, WEEKDAYS, getStaffAttendance } from '../../lib/staffApi';
import { Drawer, LoadError, MonthStepper, Pill, fmtDate, fmtDays, fmtMinutes, fmtTime, monthLabel, todayInstitute } from './StaffKit';

// One staff member's month as a calendar: present, absent, half day, leave,
// holiday and weekly off, with the punches of the day that is picked. Read
// only, and it needs staffAttendance.view (the pages offer it only then).
// Opened from Staff and, with `leave`, from a request in Staff Leave: it then
// starts on the month of the leave and outlines the days asked for.

const LEGEND = ['present', 'half_day', 'absent', 'on_leave', 'holiday', 'week_off'];

function dayLabel(day) {
  if (!day.status) return '';
  if (day.status === 'on_leave') return day.leave?.typeName || 'On leave';
  return ATTENDANCE_STATUS[day.status].label;
}

function shortLabel(day) {
  if (!day.status) return '';
  return day.status === 'on_leave' ? day.leave?.typeCode || 'L' : ATTENDANCE_STATUS[day.status].short;
}

export default function StaffCalendarDrawer({ staff, leave = null, onClose }) {
  const today = todayInstitute();
  const [month, setMonth] = useState((leave?.fromDate || today).slice(0, 7));
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [picked, setPicked] = useState(leave?.fromDate || today);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setError('');
    getStaffAttendance(staff.id, month, { signal: controller.signal }).then(setData)
      .catch((err) => { if (!controller.signal.aborted) setError(apiError(err, 'Could not load the attendance.').message); });
    return () => controller.abort();
  }, [staff.id, month, reloadKey]);

  // The month before stays on screen, dimmed, until the next one has come.
  const loading = !error && data?.month !== month;
  const days = data?.days || [];
  const s = data?.summary;
  const blanks = days.length ? new Date(`${days[0].date}T00:00:00Z`).getUTCDay() : 0;
  const asked = (date) => Boolean(leave) && date >= leave.fromDate && date <= leave.toDate;
  const day = days.find((entry) => entry.date === picked);
  const subtitle = [staff.staffCode, staff.designation, staff.centre?.name].filter(Boolean).join(' · ');

  return (
    <Drawer icon="ti-calendar-stats" title={`Attendance: ${staff.name}`} wide onClose={onClose}
      footer={<button type="button" className="legacy-btn legacy-btn-default" onClick={onClose}>Close</button>}>
      {leave ? (
        <div className="stf-cal-leave" data-testid="staff-calendar-leave">
          <span className="stf-cal-key" aria-hidden="true" />
          <span>
            <strong>{leave.type.name}: {leave.fromDate === leave.toDate ? fmtDate(leave.fromDate, { weekday: true }) : `${fmtDate(leave.fromDate, { year: false })} to ${fmtDate(leave.toDate)}`}</strong>
            {' '}({leave.halfDay ? HALF_DAY_OPTIONS[leave.halfDay].label.toLowerCase() : fmtDays(leave.days)})
          </span>
          <Pill meta={LEAVE_STATUS[leave.status]} />
          {month !== leave.fromDate.slice(0, 7) ? <button type="button" className="stf-link" onClick={() => { setMonth(leave.fromDate.slice(0, 7)); setPicked(leave.fromDate); }}>Show these days</button> : null}
        </div>
      ) : null}

      <div className="stf-cal-bar">
        <MonthStepper value={month} onChange={setMonth} />
        {subtitle ? <span className="stf-hint">{subtitle}</span> : null}
      </div>

      {error ? <LoadError title="Could not load the attendance" message={error} onRetry={() => setReloadKey((key) => key + 1)} /> : null}
      {!error && !data ? <div className="co-drawer-state"><Icon className="ti ti-reload co-spin" /> Loading the month…</div> : null}
      {!error && data ? (
        <div className={`stf-cal-body${loading ? ' is-loading' : ''}`} aria-busy={loading}>
          <dl className="stf-cal-totals" data-testid="staff-calendar-totals">
            <div><dt>Present</dt><dd className="stf-good">{s.present}</dd></div>
            <div><dt>Absent</dt><dd className={s.absent ? 'stf-bad' : ''}>{s.absent}</dd></div>
            <div><dt>Half days</dt><dd>{s.halfDay}</dd></div>
            <div><dt>On leave</dt><dd>{s.onLeave}</dd></div>
            <div><dt>Late</dt><dd className={s.late ? 'stf-warn' : ''}>{s.late}</dd></div>
          </dl>

          <div className="stf-cal" role="group" aria-label={`Attendance in ${monthLabel(data.month)}`} data-testid="staff-calendar">
            {WEEKDAYS.map((name) => <div key={name} className="stf-cal-head" aria-hidden="true">{name.slice(0, 3)}</div>)}
            {Array.from({ length: blanks }).map((_, index) => <span key={`blank-${index}`} aria-hidden="true" />)}
            {days.map((entry) => (
              <button key={entry.date} type="button" aria-pressed={picked === entry.date} onClick={() => setPicked(entry.date)}
                aria-label={[fmtDate(entry.date, { weekday: true }), dayLabel(entry) || 'No attendance yet', entry.late && 'late', asked(entry.date) && 'in this leave request'].filter(Boolean).join(', ')}
                className={['stf-cell stf-cal-day', entry.status && `is-${entry.status}`, entry.late && 'is-late', entry.date === today && 'is-today', asked(entry.date) && 'is-asked', picked === entry.date && 'is-picked'].filter(Boolean).join(' ')}>
                <span className="stf-cal-num">{Number(entry.date.slice(8))}</span>
                <span className="stf-cal-text">{dayLabel(entry)}</span>
                <span className="stf-cal-short">{shortLabel(entry)}</span>
              </button>
            ))}
          </div>

          <div className="stf-legend">
            {LEGEND.map((status) => <span key={status}><i className={`stf-cell is-${status}`}>{ATTENDANCE_STATUS[status].short}</i> {ATTENDANCE_STATUS[status].label}</span>)}
            <span><i className="stf-cell is-present is-late">P</i> Late</span>
          </div>

          {day ? <DayDetail day={day} /> : <p className="stf-hint">Choose a day to see its punch times.</p>}
        </div>
      ) : null}
    </Drawer>
  );
}

function DayDetail({ day }) {
  const notes = [
    day.late ? `Late by ${day.lateByMinutes} min` : '',
    day.leave ? `${day.leave.typeName}${day.leave.half ? ` (${HALF_DAY_OPTIONS[day.leave.halfDay]?.label.toLowerCase() || 'half day'})` : ''}${day.leave.paid ? '' : ', unpaid'}` : '',
    day.holidayName || '',
    day.manual ? `Set by hand by ${day.manual.by?.name || 'someone'}: ${day.manual.reason}` : '',
  ].filter(Boolean);
  return (
    <div className="stf-cal-detail" aria-live="polite" data-testid="staff-calendar-day">
      <div className="stf-cal-detail-head">
        <strong>{fmtDate(day.date, { weekday: true })}</strong>
        {day.status ? <span className={`stf-cell is-chip is-${day.status}`}>{ATTENDANCE_STATUS[day.status].label}</span> : <span className="stf-hint">No attendance yet</span>}
      </div>
      {day.firstIn ? (
        <p>In {fmtTime(day.firstIn)}{day.lastOut && day.lastOut !== day.firstIn ? ` · Out ${fmtTime(day.lastOut)} · ${fmtMinutes(day.workedMinutes)}` : ' · No second punch'}</p>
      ) : null}
      {notes.map((note) => <p key={note}>{note}</p>)}
    </div>
  );
}
