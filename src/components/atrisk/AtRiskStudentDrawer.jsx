import React, { useCallback, useEffect, useMemo, useState } from 'react';
import DateInput from '../DatePicker';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import Icon from '../Icon';
import Select from '../Select';
import SelectDropdown from '../SelectDropdown';
import { apiError, apiFieldErrors } from '../../lib/api';
import useSubmitOnce from '../../lib/useSubmitOnce';
import { usePermission } from '../../lib/userStore';
import { formatMoney } from '../../lib/money';
import { formatPhone } from '../../lib/phone';
import {
  LEVEL_LABELS, OWNER_SOURCE_LABELS, SIGNALS, SIGNAL_LEVEL_LABELS, STATUS_LABELS, TREND_META,
  assignFlag, dismissFlag, formatDay, formatStamp, getRadarStudent, logFlagAction, reopenFlag, resolveFlag, setFlagReviewDate, setFlagStatus, signalFigure,
} from '../../lib/atRiskApi';
import './atRisk.css';

const NOTE_MAX = 1000;
const OPEN_STATUSES = ['new', 'acting', 'monitoring'];
const SAVE_LABELS = { action: 'Log Action', review: 'Save Date', assign: 'Save Owner', resolve: 'Resolve', dismiss: 'Dismiss', reopen: 'Reopen' };
const EVENT_ICONS = {
  opened: 'ti ti-flag', reopened: 'ti ti-reload', assigned: 'ti ti-user', status: 'ti ti-target', action: 'ti ti-comment', review: 'ti ti-calendar',
  resolved: 'ti ti-check', auto_resolved: 'ti ti-check', dismissed: 'ti ti-close', level: 'ti ti-bar-chart', task: 'ti ti-check-box',
};

/**
 * One student of the At-Risk Radar: why they are on it, the last weeks, the
 * flag with its action log, and what the viewer can do about it.
 *
 *   <AtRiskStudentDrawer candidateId={6284} options={options} onClose={…} onChanged={(student) => …} showToast={showToast} />
 *
 * `options` is the answer of getRadarOptions (owners, actions, viewer, today).
 * `onChanged(student)` is called after every write with the fresh student.
 */
export default function AtRiskStudentDrawer({ candidateId, options, onClose, onChanged, showToast }) {
  const navigate = useNavigate();
  const { canAny } = usePermission();
  const [student, setStudent] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [mode, setMode] = useState(''); // '', action, review, assign, resolve, dismiss, reopen
  const [form, setForm] = useState({ action: 'called_parent', note: '', reviewDate: '', ownerId: '' });
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submitOnce = useSubmitOnce();
  const statusOnce = useSubmitOnce();

  const today = options?.today || '';
  const seesFeeAmounts = Boolean(options?.viewer?.seesFeeAmounts);
  const notify = useCallback((type, title, message) => { if (showToast) showToast(type, title, message); }, [showToast]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadError('');
    getRadarStudent(candidateId, { signal: controller.signal })
      .then(setStudent)
      .catch((err) => { if (!controller.signal.aborted) setLoadError(apiError(err, 'Could not load this student.').message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [candidateId]);

  useEffect(() => {
    function onKey(event) { if (event.key === 'Escape' && !busy) onClose(); }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  const flag = student?.flag || null;
  const can = flag?.can || {};
  const ownerOptions = useMemo(() => [
    { value: '', label: 'Nobody (leave unassigned)' },
    ...(options?.owners || []).map((owner) => ({ value: owner.id, label: owner.me ? `${owner.name} (me)` : owner.name })),
  ], [options]);
  const maxReview = useMemo(() => {
    if (!today) return undefined;
    const date = new Date(`${today}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + 180);
    return date.toISOString().slice(0, 10);
  }, [today]);

  function open(next) {
    setErrors({});
    setError('');
    setForm({ action: 'called_parent', note: '', reviewDate: next === 'review' ? flag?.reviewDate || '' : '', ownerId: flag?.owner?.id || '' });
    setMode((current) => (current === next ? '' : next));
  }

  function done(fresh, title, message) {
    setStudent(fresh);
    setMode('');
    notify('success', title, message);
    if (onChanged) onChanged(fresh);
  }

  function failed(err, fallback) {
    const info = apiError(err, fallback);
    const fields = apiFieldErrors(err);
    setErrors(fields);
    setError(Object.keys(fields).length ? '' : info.message);
  }

  async function save(idempotencyKey) {
    const name = student.name;
    const note = form.note.trim();
    const local = {};
    if (mode === 'action' && form.action === 'note' && !note) local.note = 'Write the note.';
    if (mode === 'dismiss' && !note) local.reason = 'Say why this flag needs no action.';
    if (mode === 'review' && !form.reviewDate && !flag.reviewDate) local.reviewDate = 'Choose a date.';
    if (Object.keys(local).length) { setErrors(local); return; }

    setBusy(true);
    setErrors({});
    setError('');
    try {
      if (mode === 'action') {
        const fresh = await logFlagAction(flag.id, { action: form.action, note: note || null, reviewDate: form.reviewDate || null }, { idempotencyKey });
        done(fresh, 'Action Logged', name);
      } else if (mode === 'review') {
        const fresh = await setFlagReviewDate(flag.id, form.reviewDate || null, { idempotencyKey });
        done(fresh, form.reviewDate ? 'Review Date Set' : 'Review Date Cleared', form.reviewDate ? `${name}: ${formatDay(form.reviewDate)}` : name);
      } else if (mode === 'assign') {
        const fresh = await assignFlag(flag.id, form.ownerId || null, { idempotencyKey });
        done(fresh, form.ownerId ? 'Flag Assigned' : 'Flag Left Unassigned', fresh.flag?.owner?.name ? `${name} is with ${fresh.flag.owner.name}. A task was added for them.` : name);
      } else if (mode === 'resolve') {
        done(await resolveFlag(flag.id, note, { idempotencyKey }), 'Flag Resolved', name);
      } else if (mode === 'dismiss') {
        done(await dismissFlag(flag.id, note, { idempotencyKey }), 'Flag Dismissed', name);
      } else if (mode === 'reopen') {
        done(await reopenFlag(flag.id, note, { idempotencyKey }), 'Flag Reopened', name);
      }
    } catch (err) {
      failed(err, 'Could not save the change.');
      throw err;
    } finally {
      setBusy(false);
    }
  }

  function changeStatus(status) {
    if (!flag || flag.status === status || busy) return;
    statusOnce(async (idempotencyKey) => {
      setBusy(true);
      setError('');
      try {
        done(await setFlagStatus(flag.id, status, { idempotencyKey }), `Marked ${STATUS_LABELS[status]}`, student.name);
      } catch (err) {
        failed(err, 'Could not change the status.');
        throw err;
      } finally {
        setBusy(false);
      }
    });
  }

  const links = useMemo(() => {
    if (!student) return [];
    const flagged = (key) => ['watch', 'risk'].includes(student.signals?.[key]?.level);
    const out = [];
    if (canAny(['studentDetail.view'])) out.push({ label: 'Student 360', icon: 'ti ti-user', to: `/student-360?id=${student.candidateId}` });
    if (flagged('attendance') && student.signals.attendance.source !== 'live_classes' && canAny(['attendance.view', 'batches.own.view'])) out.push({ label: 'Attendance', icon: 'ti ti-calendar', to: '/offline-attendance' });
    if (flagged('tests') && student.batch?.id && canAny(['students.view'])) out.push({ label: 'Batch Performance', icon: 'ti ti-bar-chart', to: `/batch-performance?batchIds=${student.batch.id}` });
    if (flagged('leaves') && canAny(['residences.view', 'hostelLeave.own.manage'])) out.push({ label: 'Leave Tracker', icon: 'ti ti-home', to: '/leave-tracker' });
    if (flagged('fees') && student.signals.leaves?.level !== 'na' && canAny(['hostelFee.view', 'hostelFee.own.view'])) out.push({ label: 'Hostel Fee', icon: 'ti ti-money', to: '/hostel-fee' });
    if (flag && canAny(['tasks.view', 'tasks.assign', 'tasks.manage'])) out.push({ label: 'Tasks', icon: 'ti ti-check-box', to: '/tasks' });
    return out;
  }, [student, flag, canAny]);

  const title = student?.name || 'Student';
  const history = student?.history || [];
  const maxPoints = Math.max(4, ...history.map((day) => day.points));
  const isOpen = Boolean(flag?.open);
  const formTitles = { action: 'Log an Action', review: 'Review Date', assign: 'Assign the Flag', resolve: 'Resolve the Flag', dismiss: 'Dismiss the Flag', reopen: 'Reopen the Flag' };

  return createPortal(
    <div className="legacy-modal-backdrop is-drawer drawer-wide active arr-drawer" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
      <div className="legacy-modal-dialog" role="dialog" aria-modal="true" aria-label={title} data-testid="at-risk-drawer">
        <div className="legacy-modal-header">
          <h3><Icon className="ti ti-target" /> {title}</h3>
          <button type="button" className="legacy-modal-close" onClick={onClose} disabled={busy} aria-label="Close"><Icon className="ti ti-close" /></button>
        </div>
        <div className="legacy-modal-body form-modal">
          {loading ? <p className="arr-hint">Loading the student…</p> : null}
          {loadError ? <p className="arr-note is-error" role="alert"><Icon className="ti ti-alert" /> <span>{loadError}</span></p> : null}

          {student ? (
            <>
              <div className="arr-head">
                <div className="arr-head-top">
                  <span className={`arr-level is-${student.level}`} data-testid="at-risk-drawer-level">{LEVEL_LABELS[student.level]} risk</span>
                  <span className={`arr-trend is-${student.trend}`}><Icon className={TREND_META[student.trend]?.icon} /> {TREND_META[student.trend]?.label}</span>
                  <span className="arr-head-meta">{student.points} point{student.points === 1 ? '' : 's'}</span>
                </div>
                <div className="arr-head-meta">
                  <strong>{(student.batches || []).map((batch) => batch.name).join(', ') || student.batch?.name || 'No batch'}</strong>
                  {student.centre?.name ? ` · ${student.centre.name}` : ''}
                  {student.mobile ? ` · ${formatPhone(student, 'mobile')}` : ''}
                  {student.mentor ? <> · Mentor: <strong>{student.mentor}</strong></> : null}
                </div>
                {links.length ? (
                  <div className="arr-links">
                    {links.map((link) => <button key={link.label} type="button" onClick={() => navigate(link.to)}><Icon className={link.icon} /> {link.label}</button>)}
                  </div>
                ) : null}
              </div>

              <div className="asset-form-section-title arr-section-title"><Icon className="ti ti-info-alt" /> Why</div>
              {student.reasons.length ? (
                <ul className="arr-reasons" data-testid="at-risk-drawer-reasons">
                  {student.reasons.map((reason) => (
                    <li key={reason.signal}><span className={`arr-chip is-${reason.level}`}>{SIGNALS.find((s) => s.value === reason.signal)?.short}</span> <span>{reason.text}</span></li>
                  ))}
                </ul>
              ) : <p className="arr-hint">No signal is on watch or at risk today.</p>}
              <p className="arr-hint">{student.rule}</p>

              <div className="asset-form-section-title arr-section-title"><Icon className="ti ti-bar-chart" /> Signals <span>As of {formatDay(student.snapshotDate)}</span></div>
              <div className="arr-signals">
                {SIGNALS.map((meta) => {
                  const signal = student.signals?.[meta.value] || { level: 'na' };
                  return (
                    <div key={meta.value} className={`arr-signal is-${signal.level}`} data-testid={`at-risk-signal-${meta.value}`}>
                      <div className="arr-signal-top">
                        <strong><Icon className={meta.icon} /> {meta.label}</strong>
                        <span className={`arr-chip is-${signal.level}`}>{SIGNAL_LEVEL_LABELS[signal.level]}</span>
                      </div>
                      <p>{signal.reason || signal.note || signalLine(meta.value, signal, seesFeeAmounts)}</p>
                    </div>
                  );
                })}
              </div>

              {history.length > 1 ? (
                <>
                  <div className="asset-form-section-title arr-section-title"><Icon className="ti ti-stats-up" /> Trend</div>
                  <div>
                    <div className="arr-history" role="img" aria-label={`Risk over the last ${history.length} days`} data-testid="at-risk-drawer-history">
                      {history.map((day) => <span key={day.date} className={`is-${day.level}`} style={{ height: `${Math.max(10, Math.round((day.points / maxPoints) * 100))}%` }} title={`${formatDay(day.date)}: ${LEVEL_LABELS[day.level]}, ${day.points} point${day.points === 1 ? '' : 's'}`} />)}
                    </div>
                    <div className="arr-history-foot"><span>{formatDay(history[0].date)}</span><span>{formatDay(history[history.length - 1].date)}</span></div>
                  </div>
                </>
              ) : null}

              <div className="asset-form-section-title arr-section-title"><Icon className="ti ti-flag" /> Flag</div>
              {flag ? (
                <div className="arr-flag" data-testid="at-risk-drawer-flag">
                  <div className="arr-flag-facts">
                    <div>Status<strong><span className={`arr-status is-${flag.status}`} data-testid="at-risk-drawer-status">{STATUS_LABELS[flag.status]}</span>{flag.autoResolved ? ' Closed by itself' : ''}</strong></div>
                    <div>Owner<strong data-testid="at-risk-drawer-owner">{flag.owner ? `${flag.owner.name}${flag.owner.me ? ' (me)' : ''}` : 'Unassigned'}</strong>{flag.owner?.source ? OWNER_SOURCE_LABELS[flag.owner.source] : ''}</div>
                    <div>{isOpen ? 'Open since' : 'Closed on'}<strong>{formatDay(isOpen ? flag.openedOn : flag.closedOn)}</strong>{flag.reopenCount > 0 ? `Reopened ${flag.reopenCount} time${flag.reopenCount === 1 ? '' : 's'}` : ''}</div>
                    <div>{isOpen ? 'Review date' : 'Reason'}<strong data-testid="at-risk-drawer-review">{isOpen ? (flag.reviewDate ? formatDay(flag.reviewDate) : 'Not set') : (flag.closeReason || 'None given')}</strong></div>
                  </div>

                  {isOpen && can.act ? (
                    <div className="arr-status-switch" role="group" aria-label="Status">
                      {OPEN_STATUSES.map((status) => (
                        <button key={status} type="button" className={flag.status === status ? 'is-on' : ''} aria-pressed={flag.status === status} disabled={busy || flag.status === status} onClick={() => changeStatus(status)} data-testid={`at-risk-status-${status}`}>
                          {STATUS_LABELS[status]}
                        </button>
                      ))}
                    </div>
                  ) : null}

                  {can.act || can.assign || can.reopen ? (
                    <div className="arr-actions">
                      {isOpen && can.act ? <button type="button" className={mode === 'action' ? 'is-on' : ''} onClick={() => open('action')} disabled={busy} data-testid="at-risk-do-action"><Icon className="ti ti-comment" /> Log Action</button> : null}
                      {isOpen && can.act ? <button type="button" className={mode === 'review' ? 'is-on' : ''} onClick={() => open('review')} disabled={busy} data-testid="at-risk-do-review"><Icon className="ti ti-calendar" /> Review Date</button> : null}
                      {isOpen && can.assign ? <button type="button" className={mode === 'assign' ? 'is-on' : ''} onClick={() => open('assign')} disabled={busy} data-testid="at-risk-do-assign"><Icon className="ti ti-user" /> {flag.owner ? 'Reassign' : 'Assign'}</button> : null}
                      {isOpen && can.act ? <button type="button" className={mode === 'resolve' ? 'is-on' : ''} onClick={() => open('resolve')} disabled={busy} data-testid="at-risk-do-resolve"><Icon className="ti ti-check" /> Resolve</button> : null}
                      {isOpen && can.act ? <button type="button" className={`is-danger ${mode === 'dismiss' ? 'is-on' : ''}`} onClick={() => open('dismiss')} disabled={busy} data-testid="at-risk-do-dismiss"><Icon className="ti ti-close" /> Dismiss</button> : null}
                      {!isOpen && can.reopen ? <button type="button" className={mode === 'reopen' ? 'is-on' : ''} onClick={() => open('reopen')} disabled={busy} data-testid="at-risk-do-reopen"><Icon className="ti ti-reload" /> Reopen</button> : null}
                    </div>
                  ) : <p className="arr-hint">You can see this flag. Its owner, the class teacher and managers act on it.</p>}

                  {mode ? (
                    <form className="arr-form" onSubmit={(event) => { event.preventDefault(); submitOnce(save); }} noValidate data-testid={`at-risk-form-${mode}`}>
                      <strong className="arr-form-title">{formTitles[mode]}</strong>

                      {mode === 'action' ? (
                        <div className="arr-form-row">
                          <div className="field-cell">
                            <div className="float-field float-always">
                              <Select className="float-control" value={form.action} onChange={(event) => setForm((f) => ({ ...f, action: event.target.value }))} aria-label="What was done" data-testid="at-risk-action-kind">
                                {(options?.actions || []).map((action) => <option key={action.value} value={action.value}>{action.label}</option>)}
                              </Select>
                              <span className="float-label">What Was Done</span>
                            </div>
                            {errors.action ? <span className="arr-field-error">{errors.action}</span> : null}
                          </div>
                          <label className="field-cell">
                            <div className={`float-field float-always ${errors.reviewDate ? 'has-error' : ''}`}>
                              <DateInput type="date" className="float-control" value={form.reviewDate} min={today} max={maxReview} onChange={(event) => setForm((f) => ({ ...f, reviewDate: event.target.value }))} aria-label="Review date" data-testid="at-risk-action-review" />
                              <span className="float-label">Review On (optional)</span>
                            </div>
                            {errors.reviewDate ? <span className="arr-field-error">{errors.reviewDate}</span> : null}
                          </label>
                        </div>
                      ) : null}

                      {mode === 'review' ? (
                        <label className="field-cell">
                          <div className={`float-field float-always ${errors.reviewDate ? 'has-error' : ''}`}>
                            <DateInput type="date" className="float-control" value={form.reviewDate} min={today} max={maxReview} onChange={(event) => setForm((f) => ({ ...f, reviewDate: event.target.value }))} aria-label="Review date" data-testid="at-risk-review-date" />
                            <span className="float-label">Look Again On</span>
                          </div>
                          {errors.reviewDate ? <span className="arr-field-error">{errors.reviewDate}</span> : <span className="arr-hint">On that day the owner gets a task to look at this student again. Clear the date and save to remove it.</span>}
                        </label>
                      ) : null}

                      {mode === 'assign' ? (
                        <div className="field-cell">
                          <div className={`float-field float-always ${errors.ownerId ? 'has-error' : ''}`}>
                            <SelectDropdown buttonClassName="float-control" value={form.ownerId} onChange={(value) => setForm((f) => ({ ...f, ownerId: value }))} options={ownerOptions} placeholder="Choose a person" searchable searchPlaceholder="Search staff…" panelZIndex={10050} ariaLabel="Owner" />
                            <span className="float-label">Owner</span>
                          </div>
                          {errors.ownerId ? <span className="arr-field-error">{errors.ownerId}</span> : <span className="arr-hint">The owner gets a task for this student. The previous owner's open task is cancelled.</span>}
                        </div>
                      ) : null}

                      {mode !== 'review' && mode !== 'assign' ? (
                        <label className="field-cell">
                          <div className={`float-field float-always ${errors.note || errors.reason ? 'has-error' : ''}`}>
                            <textarea className="float-control" maxLength={NOTE_MAX} value={form.note} onChange={(event) => setForm((f) => ({ ...f, note: event.target.value }))} aria-label="Note" data-testid="at-risk-note" />
                            <span className="float-label">{mode === 'dismiss' ? <>Why No Action Is Needed <span className="req">*</span></> : mode === 'action' ? 'What Was Said or Agreed' : 'Note (optional)'}</span>
                          </div>
                          {errors.note || errors.reason ? <span className="arr-field-error">{errors.note || errors.reason}</span> : null}
                          {mode === 'dismiss' ? <span className="arr-hint">A dismissed flag stays closed unless the student's risk rises above what it is now.</span> : null}
                          {mode === 'resolve' ? <span className="arr-hint">The owner's open task is marked done. The flag opens again if the risk rises, or returns after a low spell.</span> : null}
                        </label>
                      ) : null}

                      {error ? <p className="arr-note is-error" role="alert"><Icon className="ti ti-alert" /> <span>{error}</span></p> : null}
                      <div className="arr-form-buttons">
                        <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setMode('')} disabled={busy}>Cancel</button>
                        <button type="submit" className={`legacy-btn ${mode === 'dismiss' ? 'legacy-btn-danger' : 'legacy-btn-success'}`} disabled={busy} data-testid="at-risk-save"><Icon className="ti ti-check" /> {busy ? 'Saving…' : SAVE_LABELS[mode]}</button>
                      </div>
                    </form>
                  ) : error ? <p className="arr-note is-error" role="alert"><Icon className="ti ti-alert" /> <span>{error}</span></p> : null}
                </div>
              ) : <p className="arr-hint">No flag. A flag opens when a student reaches medium or high risk.</p>}

              {student.events?.length ? (
                <>
                  <div className="asset-form-section-title arr-section-title"><Icon className="ti ti-history" /> Action Log</div>
                  <ul className="arr-events" data-testid="at-risk-drawer-events">
                    {student.events.map((event) => <EventLine key={event.id} event={event} />)}
                  </ul>
                </>
              ) : null}
            </>
          ) : null}
        </div>
        <div className="legacy-modal-footer">
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={busy}>Close</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

// What a signal that is fine says: its numbers in a sentence.
function signalLine(key, signal, seesFeeAmounts) {
  if (signal.level === 'na') return 'Not applicable.';
  const figure = signalFigure(key, signal);
  if (key === 'attendance') return `Present ${signal.present} of the last ${signal.days} ${signal.source === 'live_classes' ? 'live classes' : 'class days'} (${figure}).`;
  if (key === 'tests') return `Last tests average ${figure}${signal.batch !== null && signal.batch !== undefined ? `, batch average ${signal.batch}%` : ''}.`;
  if (key === 'practice') return `Practised on ${signal.practised} of the last ${signal.days} days.`;
  if (key === 'leaves') return `On leave ${signal.leaveDays} day${signal.leaveDays === 1 ? '' : 's'} in the window.`;
  if (key === 'fees') return seesFeeAmounts && signal.amount > 0 ? `${formatMoney(signal.amount, { currency: signal.currency })} overdue.` : 'Nothing overdue.';
  if (key === 'activity') return signal.daysInactive === 0 ? 'Active on the latest day counted.' : `Last active ${signal.daysInactive} day${signal.daysInactive === 1 ? '' : 's'} ago.`;
  return '';
}

function EventLine({ event }) {
  const who = event.bySystem ? 'The radar' : event.mine ? 'You' : event.byName || 'Someone';
  let text = '';
  if (event.type === 'opened') text = `opened the flag at ${event.to} risk.`;
  else if (event.type === 'reopened') text = event.bySystem ? `opened the flag again at ${event.to} risk.` : 'opened the flag again.';
  else if (event.type === 'assigned') text = event.to ? `gave the flag to ${event.to}${event.from ? ` (was with ${event.from})` : ''}.` : `left the flag unassigned${event.from ? ` (was with ${event.from})` : ''}.`;
  else if (event.type === 'status') text = `moved the flag from ${STATUS_LABELS[event.from] || event.from} to ${STATUS_LABELS[event.to] || event.to}.`;
  else if (event.type === 'action') text = `logged: ${event.actionLabel || event.action}.`;
  else if (event.type === 'review') text = event.to ? `set the review date to ${formatDay(event.to)}.` : 'cleared the review date.';
  else if (event.type === 'resolved') text = 'resolved the flag.';
  else if (event.type === 'auto_resolved') text = 'closed the flag by itself.';
  else if (event.type === 'dismissed') text = 'dismissed the flag.';
  else if (event.type === 'level') text = `saw the risk go from ${event.from} to ${event.to}.`;
  else if (event.type === 'task') text = 'added a task for the owner because the review date arrived.';
  const quoted = ['action', 'resolved', 'dismissed', 'reopened'].includes(event.type) && !event.bySystem;
  return (
    <li className={`arr-event ${event.type === 'action' ? 'is-action' : ''}`}>
      <span className="arr-event-dot"><Icon className={EVENT_ICONS[event.type] || 'ti ti-info-alt'} /></span>
      <div className="arr-event-body">
        <strong>{who}</strong> {text}
        {event.note && event.type !== 'task' ? (quoted ? <q>{event.note}</q> : <> {event.note}</>) : null}
        <time>{formatStamp(event.at)}</time>
      </div>
    </li>
  );
}
