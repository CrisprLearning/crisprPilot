import React, { useId } from 'react';
import DateInput from '../DatePicker';
import { TIMING_DAYS, formatClock } from '../../lib/batchModel';
import './BatchTimings.css';
import { timeZoneLabel } from '../../lib/instituteTime';
import { instituteLocale } from '../../lib/localisation';

const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

/**
 * The batch timings form: which weekdays have class and from when to when,
 * and the attendance notifying time (the punch-in cutoff). `value` is a
 * timingsDraft(); `errors` is what validateTimings() returns.
 */
export default function BatchTimingsEditor({ value, onChange, errors = {}, disabled = false }) {
  const cutoffId = useId();
  const days = value?.days || [];
  const firstClassDay = days.find((day) => day.classDay && day.start && day.end);

  const setDay = (key, patch) => onChange({ ...value, days: days.map((day) => (day.day === key ? { ...day, ...patch } : day)) });
  const tickWeekdays = () => onChange({
    ...value,
    days: days.map((day) => (WEEKDAYS.includes(day.day)
      ? { ...day, classDay: true, start: day.start || firstClassDay?.start || '', end: day.end || firstClassDay?.end || '' }
      : day)),
  });
  const copyToAll = () => onChange({
    ...value,
    days: days.map((day) => (day.classDay ? { ...day, start: firstClassDay.start, end: firstClassDay.end } : day)),
  });
  const clearAll = () => onChange({ days: days.map((day) => ({ ...day, classDay: false, start: '', end: '' })), attendanceCutoff: '' });

  return (
    <div className="bt-editor">
      <div className="bt-quick">
        <button type="button" onClick={tickWeekdays} disabled={disabled}>Monday to Saturday</button>
        <button type="button" onClick={copyToAll} disabled={disabled || !firstClassDay} title="Give every ticked day the times of the first one">Same times every class day</button>
        <button type="button" onClick={clearAll} disabled={disabled}>Clear timings</button>
      </div>

      <div className="bt-grid" role="group" aria-label="Weekly timetable">
        <span className="bt-grid-head">Class day</span>
        <span className="bt-grid-head">Starts</span>
        <span className="bt-grid-head">Ends</span>
        {days.map((day) => {
          const name = TIMING_DAYS.find(([key]) => key === day.day)[1];
          const error = errors.days?.[day.day];
          return (
            <React.Fragment key={day.day}>
              <label className="bt-day">
                <input
                  type="checkbox"
                  checked={day.classDay}
                  disabled={disabled}
                  onChange={(event) => setDay(day.day, event.target.checked
                    ? { classDay: true, start: day.start || firstClassDay?.start || '', end: day.end || firstClassDay?.end || '' }
                    : { classDay: false })}
                />
                {name}
              </label>
              {day.classDay ? (
                <>
                  <DateInput type="time" className={`bt-time ${error ? 'has-error' : ''}`} aria-label={`${name} start time`} value={day.start} disabled={disabled} onChange={(event) => setDay(day.day, { start: event.target.value })} />
                  <DateInput type="time" className={`bt-time ${error ? 'has-error' : ''}`} aria-label={`${name} end time`} value={day.end} disabled={disabled} onChange={(event) => setDay(day.day, { end: event.target.value })} />
                </>
              ) : <span className="bt-off">No class</span>}
              {error ? <span className="bt-row-error" role="alert">{error}</span> : null}
            </React.Fragment>
          );
        })}
      </div>
      {errors.general ? <span className="bt-error" role="alert">{errors.general}</span> : null}

      <div className="bt-cutoff">
        <label className="bt-cutoff-label" htmlFor={cutoffId}>Attendance notifying time</label>
        <div>
          <DateInput
            id={cutoffId}
            type="time"
            className={`bt-time ${errors.attendanceCutoff ? 'has-error' : ''}`}
            value={value?.attendanceCutoff || ''}
            disabled={disabled}
            onChange={(event) => onChange({ ...value, attendanceCutoff: event.target.value })}
          />
          {errors.attendanceCutoff ? <span className="bt-error" role="alert">{errors.attendanceCutoff}</span> : null}
        </div>
        <span />
        <span className="bt-cutoff-help">
          The time by which a student must punch in on a class day. Until then a student without a punch shows as “Not punched in yet”;
          after it they are Absent, and a punch after it is still an absence (the late punch time is kept).
          {value?.attendanceCutoff ? ` With ${formatClock(value.attendanceCutoff)}, a punch at ${formatClock(value.attendanceCutoff)} is on time and one a minute later is not.` : ''}
          {' '}Used for offline batches; times are the institute's clock ({timeZoneLabel()}).
        </span>
      </div>
    </div>
  );
}

function formatDay(date) {
  if (!date) return '';
  const [year, month, day] = date.split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString(instituteLocale(), { day: 'numeric', month: 'short', year: 'numeric' });
}

/** The saved timings, read-only: the week's timetable and the cutoff. `timings` is a normalised batch.timings. */
export function BatchTimingsView({ timings }) {
  return (
    <>
      <table className="bt-view">
        <thead><tr><th>Day</th><th>Class</th><th>Starts</th><th>Ends</th></tr></thead>
        <tbody>
          {timings.days.map((day) => (
            <tr key={day.day} className={day.classDay ? '' : 'is-off'}>
              <td>{day.name}</td>
              <td>{day.classDay ? 'Class day' : 'No class'}</td>
              <td>{day.classDay ? formatClock(day.start) : '—'}</td>
              <td>{day.classDay ? formatClock(day.end) : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="bt-view-cutoff">
        <span>Attendance notifying time: <strong>{formatClock(timings.attendanceCutoff)}</strong></span>
        {timings.appliesFrom ? <span>Decides attendance from <strong>{formatDay(timings.appliesFrom)}</strong></span> : null}
      </div>
      <div className="bt-view-note">
        A student who has not punched in by {formatClock(timings.attendanceCutoff)} on a class day is Absent; a later punch is still an absence.
        Institutional holidays are never class days. Days before {timings.appliesFrom ? formatDay(timings.appliesFrom) : 'the timings were saved'} keep the earlier rule
        (a class day is a day on which somebody punched in).
      </div>
    </>
  );
}
