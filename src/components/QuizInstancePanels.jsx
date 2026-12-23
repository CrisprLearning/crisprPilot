import React, { useCallback, useEffect, useMemo, useState } from 'react';
import DateInput from './DatePicker';
import ActionMenu from './ActionMenu';
import Icon from './Icon';
import Select from './Select';
import MultiSelectDropdown from './MultiSelectDropdown';
import StartKeyFields from './StartKeyFields';
import { confirmDialog } from './DialogHost';
import {
  addQuizToBatches, isStartKey, listAllStudentBatches, listQuizInstances, publishQuizInstanceResults, quizError, randomStartKey,
  removeQuizInstance, removeQuizInstanceBatch, renameQuizInstance, updateQuizInstanceBatch,
} from '../lib/quizApi';
import { formatInstitute, instituteToday, instituteWallDate } from '../lib/instituteTime';
import { instituteInputToDate } from '../lib/instituteTime';
import './QuizInstancePanels.css';

// A quiz reaches students batch by batch through its instances. An instance
// is one sitting of the quiz for a set of batches: each batch has its own
// time window and exam start code, and the instance has its own rank list.
//
//   QuizInstancesDrawer    the quiz's instances with their batches and the
//                          attempts made through each ("View Attempts"), and
//                          where a batch's start code is changed or a batch
//                          is taken off
//   AddToBatchDrawer       "Add to Batch Schedule": open the quiz to more
//                          batches, in a new instance or an existing one, on
//                          a day and time (which also puts it on the batches'
//                          timetable), in a custom window, or throughout

const STEP_MIN = 5;

function pad(n) { return String(n).padStart(2, '0'); }

function toMinutes(time) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(time || '');
  return match ? Number(match[1]) * 60 + Number(match[2]) : NaN;
}

function toTime(minutes) {
  const m = Math.max(0, Math.min(23 * 60 + 55, minutes));
  return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
}

function fmtDay(ms) {
  return formatInstitute(ms, { day: 'numeric', month: 'short', year: 'numeric' });
}

function fmtClock(ms) {
  return formatInstitute(ms, { hour: 'numeric', minute: '2-digit' });
}

// "1 Dec 2026, 9:00 am – 12:00 pm", or both days when the window spans more than one.
export function formatWindow(startAt, endAt) {
  if (!startAt && !endAt) return 'Always available';
  if (!startAt) return `Until ${fmtDay(endAt)}, ${fmtClock(endAt)}`;
  if (!endAt) return `From ${fmtDay(startAt)}, ${fmtClock(startAt)}`;
  if (fmtDay(startAt) === fmtDay(endAt)) return `${fmtDay(startAt)}, ${fmtClock(startAt)} – ${fmtClock(endAt)}`;
  return `${fmtDay(startAt)}, ${fmtClock(startAt)} – ${fmtDay(endAt)}, ${fmtClock(endAt)}`;
}

function plural(count, word, many = `${word}s`) {
  return `${count} ${count === 1 ? word : many}`;
}

// ─── Instances drawer ─────────────────────────────────────────────────────────

export function QuizInstancesDrawer({ quiz, canEdit, onClose, onAdd, onViewReport, onChanged, showToast }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // The batch row whose start code is being edited: { id, key }.
  const [editingKey, setEditingKey] = useState(null);
  // The instance being renamed: { id, label }.
  const [renaming, setRenaming] = useState(null);

  const load = useCallback(async () => {
    setError('');
    try {
      setData(await listQuizInstances(quiz.id));
    } catch (err) {
      setError(quizError(err).message);
    }
  }, [quiz.id]);

  useEffect(() => { load(); }, [load, quiz.reloadKey]);

  async function run(action, title, message) {
    if (busy) return;
    setBusy(true);
    try {
      const next = await action();
      setData(next);
      onChanged?.(next);
      showToast('success', title, message);
    } catch (err) {
      showToast('error', 'Could not save', quizError(err).message);
    } finally {
      setBusy(false);
    }
  }

  async function saveKey() {
    const key = editingKey.key.trim();
    if (key !== '' && !isStartKey(key)) return;
    await run(() => updateQuizInstanceBatch(editingKey.id, { startKey: key }), 'Start code saved', key ? `Students of this batch now enter ${key} to start.` : 'This batch now starts without a code.');
    setEditingKey(null);
  }

  async function saveLabel() {
    const label = renaming.label.trim();
    if (!label) return;
    await run(() => renameQuizInstance(renaming.id, label), 'Instance renamed', `Now called "${label}".`);
    setRenaming(null);
  }

  async function takeOff(instance, batch) {
    const confirmed = await confirmDialog({
      title: 'Take Batch Off',
      message: `Take ${batch.batchName} off ${instance.label}? Its students will no longer see this quiz${batch.schedule ? `, and the entry on the schedule "${batch.schedule.name}" is removed` : ''}.${batch.attempts ? ` The ${plural(batch.attempts, 'attempt')} already made stay in the report.` : ''}`,
      confirmLabel: 'Take Off',
      danger: true,
    });
    if (confirmed) await run(() => removeQuizInstanceBatch(batch.id), 'Batch taken off', `${batch.batchName} is no longer on ${instance.label}.`);
  }

  async function publishResults(instance) {
    const again = Boolean(instance.results.publishedAt);
    const confirmed = await confirmDialog({
      title: again ? 'Publish Results Again' : 'Publish Results',
      message: again
        ? `Score the ${plural(instance.completed, 'completed attempt')} of ${instance.label} again with the answer keys as they are now, and update the class average? Students see the new scores at once.`
        : `Publish the results of ${instance.label}?\n\nThe ${plural(instance.completed, 'completed attempt')} are scored, the class average is stored, and each student can open their response sheet. Solutions open to them for 24 hours (without limit once every instance of this quiz is over).`,
      confirmLabel: again ? 'Publish Again' : 'Publish Results',
      confirmIcon: 'ti-announcement',
    });
    if (!confirmed || busy) return;
    setBusy(true);
    try {
      const result = await publishQuizInstanceResults(instance.id);
      setData(result);
      onChanged?.(result);
      showToast(
        'success', 'Results published',
        `${plural(result.evaluated, 'response sheet')} scored for ${instance.label}`
          + `${result.summary ? `: class average ${result.summary.avgTotal}/${result.summary.maxScore}, top ${result.summary.topScore}` : ''}.`
          + `${result.inProgress ? ` ${plural(result.inProgress, 'attempt is', 'attempts are')} still in progress and not included.` : ''}`,
      );
    } catch (err) {
      showToast('error', 'Could not publish the results', quizError(err).message);
    } finally {
      setBusy(false);
    }
  }

  async function removeInstance(instance) {
    const confirmed = await confirmDialog({
      title: 'Remove Instance',
      message: `Remove ${instance.label} with its ${plural(instance.batches.length, 'batch', 'batches')}? Nobody has attempted it.`,
      confirmLabel: 'Remove',
      danger: true,
    });
    if (confirmed) await run(() => removeQuizInstance(instance.id), 'Instance removed', `${instance.label} was removed.`);
  }

  const instances = data?.instances || [];

  return (
    <div className="legacy-modal-backdrop is-drawer active qi-drawer" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
      <div className="legacy-modal-dialog legacy-large" role="dialog" aria-modal="true" aria-label="Quiz batches and attempts">
        <div className="legacy-modal-header">
          <h3><Icon className="ti ti-layers" /> Batches &amp; Attempts</h3>
          <button type="button" className="legacy-modal-close" onClick={onClose} disabled={busy} aria-label="Close"><Icon className="ti ti-close" /></button>
        </div>

        <div className="legacy-modal-body">
          <div className="qi-quiz-title">{quiz.title || '—'}</div>

          {error ? (
            <div className="qi-note is-error" role="alert">
              <Icon className="ti ti-alert" />
              <span>{error} <button type="button" className="qi-link" onClick={load}>Retry</button></span>
            </div>
          ) : data === null ? (
            <div className="qi-loading"><Icon className="ti ti-reload" /> Loading…</div>
          ) : (
            <>
              {data.quiz.openToAll ? (
                <p className="qi-note is-warning">
                  <Icon className="ti ti-info-alt" />
                  <span>This is an older quiz that every student can open. Once you add it to a batch, only the batches you add can take it.</span>
                </p>
              ) : instances.length === 0 ? (
                <p className="qi-note">
                  <Icon className="ti ti-info-alt" />
                  <span>This quiz is not on any batch yet, so no student can take it. Add it to a batch schedule to open it.</span>
                </p>
              ) : null}

              {instances.map((instance) => (
                <section className="qi-instance" key={instance.id} data-testid={`quiz-instance-${instance.id}`}>
                  <header className="qi-instance-head">
                    <div className="qi-instance-name">
                      {renaming?.id === instance.id ? (
                        <span className="qi-inline-edit">
                          <input
                            type="text" className="qi-input" maxLength={80} value={renaming.label} autoFocus aria-label="Instance name"
                            onChange={(event) => setRenaming({ id: instance.id, label: event.target.value })}
                            onKeyDown={(event) => { if (event.key === 'Enter') saveLabel(); if (event.key === 'Escape') setRenaming(null); }}
                          />
                          <button type="button" className="qi-icon-btn" onClick={saveLabel} disabled={busy || !renaming.label.trim()} aria-label="Save name"><Icon className="ti ti-check" /></button>
                          <button type="button" className="qi-icon-btn" onClick={() => setRenaming(null)} aria-label="Cancel"><Icon className="ti ti-close" /></button>
                        </span>
                      ) : (
                        <>
                          <strong>{instance.label}</strong>
                          {canEdit ? <button type="button" className="qi-icon-btn" onClick={() => setRenaming({ id: instance.id, label: instance.label })} aria-label={`Rename ${instance.label}`} title="Rename"><Icon className="ti ti-pencil" /></button> : null}
                        </>
                      )}
                      <span className="qi-instance-sub">
                        {plural(instance.students, 'student')} attempted
                        {instance.averageScore != null ? ` · class average ${instance.averageScore}${quiz.maximumMarks ? `/${quiz.maximumMarks}` : ''}` : ''}
                      </span>
                    </div>
                    <div className="qi-instance-actions">
                      {instance.attempts > 0 ? (
                        <button type="button" className="legacy-btn legacy-btn-small legacy-btn-default" onClick={() => onViewReport(instance.id)}>
                          <Icon className="ti ti-bar-chart" /> Report &amp; Rank List
                        </button>
                      ) : null}
                      {canEdit ? (
                        <button type="button" className="legacy-btn legacy-btn-small legacy-btn-default" onClick={() => onAdd(instance.id)} disabled={busy}>
                          <Icon className="ti ti-plus" /> Add Batch
                        </button>
                      ) : null}
                      {canEdit && instance.attempts === 0 ? (
                        <button type="button" className="qi-icon-btn is-danger" onClick={() => removeInstance(instance)} disabled={busy} aria-label={`Remove ${instance.label}`} title="Remove instance"><Icon className="ti ti-trash" /></button>
                      ) : null}
                    </div>
                  </header>

                  <ResultsBar instance={instance} maximumMarks={quiz.maximumMarks} canEdit={canEdit} busy={busy} onPublish={() => publishResults(instance)} />

                  {instance.batches.length === 0 ? (
                    <p className="qi-empty">No batches on this instance.</p>
                  ) : (
                    <div className="qi-table-wrap">
                      <table className="qi-table">
                        <thead>
                          <tr>
                            <th>Batch</th>
                            <th>Attempts</th>
                            <th>Time window</th>
                            <th>Start code</th>
                            {canEdit ? <th aria-label="Actions" /> : null}
                          </tr>
                        </thead>
                        <tbody>
                          {instance.batches.map((batch, index) => (
                            <tr key={batch.id ?? `gone-${batch.batchId ?? index}`} className={batch.removed ? 'is-removed' : ''}>
                              <td>
                                <strong>{batch.batchName}</strong>
                                {batch.removed ? <small>No longer on this instance</small> : null}
                              </td>
                              <td>
                                <strong>{plural(batch.attempts, 'attempt')}</strong>
                                {batch.attempts > 0 ? (
                                  <small>
                                    {batch.students !== batch.attempts ? `${plural(batch.students, 'student')} · ` : ''}
                                    {batch.completed} completed{batch.inProgress ? ` · ${batch.inProgress} in progress` : ''}
                                  </small>
                                ) : null}
                              </td>
                              <td>
                                {batch.removed ? '—' : formatWindow(batch.startAt, batch.endAt)}
                                {batch.schedule ? (
                                  <small><Icon className="ti ti-calendar" /> On schedule “{batch.schedule.name}” ({batch.schedule.published ? 'published' : 'draft'})</small>
                                ) : null}
                              </td>
                              <td>
                                {batch.removed ? '—' : editingKey?.id === batch.id ? (
                                  <span className="qi-inline-edit">
                                    <input
                                      type="text" inputMode="numeric" maxLength={6} autoFocus placeholder="No code" aria-label={`Start code for ${batch.batchName}`}
                                      className={`qi-input qi-key-input ${editingKey.key && !isStartKey(editingKey.key) ? 'is-invalid' : ''}`}
                                      value={editingKey.key}
                                      onChange={(event) => setEditingKey({ id: batch.id, key: event.target.value.replace(/\D/g, '').slice(0, 6) })}
                                      onKeyDown={(event) => { if (event.key === 'Enter') saveKey(); if (event.key === 'Escape') setEditingKey(null); }}
                                    />
                                    <button type="button" className="qi-icon-btn" onClick={() => setEditingKey({ id: batch.id, key: randomStartKey() })} aria-label="Generate a code" title="Generate"><Icon className="ti ti-reload" /></button>
                                    <button type="button" className="qi-icon-btn" onClick={saveKey} disabled={busy || (editingKey.key !== '' && !isStartKey(editingKey.key))} aria-label="Save code" title="Save"><Icon className="ti ti-check" /></button>
                                    <button type="button" className="qi-icon-btn" onClick={() => setEditingKey(null)} aria-label="Cancel" title="Cancel"><Icon className="ti ti-close" /></button>
                                  </span>
                                ) : (
                                  <span className="qi-key">
                                    {batch.startKey ? <code>{batch.startKey}</code> : <span className="qi-muted">None</span>}
                                    {canEdit ? <button type="button" className="qi-icon-btn" onClick={() => setEditingKey({ id: batch.id, key: batch.startKey })} aria-label={`Change start code for ${batch.batchName}`} title="Change"><Icon className="ti ti-pencil" /></button> : null}
                                  </span>
                                )}
                              </td>
                              {canEdit ? (
                                <td className="qi-row-actions">
                                  <ActionMenu label={`Actions for ${batch.batchName}`} disabled={busy} items={[!batch.removed && { icon: 'ti-trash', label: 'Take Off', danger: true, onClick: () => takeOff(instance, batch) }]} />
                                </td>
                              ) : null}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              ))}

              {data.unassigned.attempts > 0 ? (
                <section className="qi-instance is-plain">
                  <header className="qi-instance-head">
                    <div className="qi-instance-name">
                      <strong>Other attempts</strong>
                      <span className="qi-instance-sub">{plural(data.unassigned.students, 'student')} attempted outside any instance (through a course, or before the quiz was put on batches)</span>
                    </div>
                    <div className="qi-instance-actions">
                      <button type="button" className="legacy-btn legacy-btn-small legacy-btn-default" onClick={() => onViewReport('none')}>
                        <Icon className="ti ti-bar-chart" /> Report
                      </button>
                    </div>
                  </header>
                </section>
              ) : null}
            </>
          )}
        </div>

        <div className="legacy-modal-footer">
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={busy}>Close</button>
          {canEdit && data ? (
            <button type="button" className="legacy-btn legacy-btn-success" onClick={() => onAdd(null)} disabled={busy} data-testid="quiz-add-to-batch">
              <Icon className="ti ti-calendar" /> Add to Batch Schedule
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

// Where an instance's results stand: not yet publishable, ready to publish,
// or published (with the class figures and how long solutions stay open).
function ResultsBar({ instance, maximumMarks, canEdit, busy, onPublish }) {
  const { results } = instance;
  const fmt = (ms) => `${fmtDay(ms)}, ${fmtClock(ms)}`;
  const stillOpen = results.closesAt && results.closesAt > Date.now();
  const summary = results.summary;

  if (!results.publishedAt && instance.attempts === 0 && !stillOpen) return null;

  return (
    <div className={`qi-results ${results.publishedAt ? 'is-published' : ''}`} data-testid={`quiz-instance-results-${instance.id}`}>
      <div className="qi-results-text">
        {results.publishedAt ? (
          <>
            <strong><Icon className="ti ti-check" /> Results published {fmt(results.publishedAt)}</strong>
            <small>
              {summary ? `Class average ${summary.avgTotal}/${summary.maxScore || maximumMarks || '—'} · top score ${summary.topScore} · ${plural(summary.attemptedCount, 'response sheet')}. ` : ''}
              {results.solutionsOpen
                ? results.solutionsUntil ? `Solutions are open to these students until ${fmt(results.solutionsUntil)}.` : 'Solutions are open to these students without limit: every instance of this quiz is over.'
                : 'Solutions are closed to these students until every instance of this quiz is over.'}
            </small>
          </>
        ) : stillOpen ? (
          <>
            <strong>Results not published</strong>
            <small>They can be published once every batch has finished: the last one closes {fmt(results.closesAt)}. Until then students cannot see their response sheets.</small>
          </>
        ) : (
          <>
            <strong>Results not published</strong>
            <small>
              {results.canPublish
                ? 'Every batch has finished. Publish to score the response sheets, store the class average and let students see their results.'
                : 'Nobody has completed this instance yet.'}
            </small>
          </>
        )}
      </div>
      {canEdit && results.canPublish ? (
        <button type="button" className={`legacy-btn legacy-btn-small ${results.publishedAt ? 'legacy-btn-default' : 'legacy-btn-success'}`} onClick={onPublish} disabled={busy}>
          <Icon className="ti ti-announcement" /> {results.publishedAt ? 'Publish Again' : 'Publish Results'}
        </button>
      ) : null}
    </div>
  );
}

// ─── Add to Batch Schedule ────────────────────────────────────────────────────

const MODES = [
  { id: 'timetable', label: 'On a day and time', hint: 'Opens for that time only, and shows on the batch’s schedule for the day.' },
  { id: 'window', label: 'Custom window', hint: 'Opens between two dates and times. Not shown on the schedule.' },
  { id: 'always', label: 'Always available', hint: 'No time limit: the batch can take it at any time.' },
];

export function AddToBatchDrawer({ quiz, instanceId = null, onClose, onAdded, showToast }) {
  const [instances, setInstances] = useState(null);
  const [batches, setBatches] = useState(null);
  const [loadError, setLoadError] = useState('');

  const [target, setTarget] = useState(instanceId ? String(instanceId) : 'new');
  const [label, setLabel] = useState('');
  const [batchIds, setBatchIds] = useState([]);
  const [keys, setKeys] = useState({});
  const [mode, setMode] = useState('timetable');

  const duration = Number(quiz.duration) || 60;
  // The first free slot: the next step from now today, or 09:00 tomorrow
  // when today has no room left for the whole quiz.
  const [slot] = useState(() => {
    const wall = instituteWallDate();
    const span = Math.ceil(duration / STEP_MIN) * STEP_MIN;
    const next = Math.ceil((wall.getHours() * 60 + wall.getMinutes() + 1) / STEP_MIN) * STEP_MIN;
    if (next + span <= 24 * 60 - STEP_MIN) return { date: instituteToday(), start: next, span };
    return { date: instituteToday(new Date(Date.now() + 86400000)), start: 9 * 60, span };
  });
  const [date, setDate] = useState(slot.date);
  const [startTime, setStartTime] = useState(() => toTime(slot.start));
  const [endTime, setEndTime] = useState(() => toTime(slot.start + slot.span));
  const [windowStart, setWindowStart] = useState('');
  const [windowEnd, setWindowEnd] = useState('');

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoadError('');
    try {
      const [overview, allBatches] = await Promise.all([listQuizInstances(quiz.id), listAllStudentBatches()]);
      setInstances(overview);
      setBatches(allBatches);
    } catch (err) {
      setLoadError(quizError(err).message);
    }
  }, [quiz.id]);

  useEffect(() => { load(); }, [load]);

  const batchName = useMemo(() => new Map((batches || []).map((b) => [b.id, b.name])), [batches]);
  // In the picker a batch shows with its prep journey.
  const batchLabel = useMemo(() => new Map((batches || []).map((b) => [b.id, b.label || b.name])), [batches]);
  const selected = batchIds.map((id) => ({ id, name: batchName.get(id) || `Batch ${id}` }));
  const today = instituteToday();

  // What is wrong with the form, or '' when it can be sent.
  const problem = (() => {
    if (batchIds.length === 0) return 'Pick at least one batch.';
    if (selected.some((b) => keys[b.id] && !isStartKey(keys[b.id]))) return 'A start code must be exactly 6 digits.';
    if (mode === 'timetable') {
      const start = toMinutes(startTime);
      const end = toMinutes(endTime);
      if (!date) return 'Pick the day.';
      if (date < today) return 'Pick today or a later day.';
      if (Number.isNaN(start) || Number.isNaN(end)) return 'Set the start and end time.';
      if (date === today) {
        const wall = instituteWallDate();
        if (start <= wall.getHours() * 60 + wall.getMinutes()) return 'That start time has already passed today. Pick a later time.';
      }
      if (start % STEP_MIN !== 0 || end % STEP_MIN !== 0) return `Times go in steps of ${STEP_MIN} minutes.`;
      if (end <= start) return 'The end time must be after the start time.';
    }
    if (mode === 'window') {
      if (!windowStart || !windowEnd) return 'Set when the window opens and closes.';
      if (!instituteInputToDate(windowStart) || !instituteInputToDate(windowEnd)) return 'Set when the window opens and closes.';
      if (instituteInputToDate(windowEnd).getTime() <= instituteInputToDate(windowStart).getTime()) return 'The window must close after it opens.';
      if (instituteInputToDate(windowEnd).getTime() <= Date.now()) return 'The window must close later than now.';
    }
    return '';
  })();

  function changeStart(value) {
    // The end follows the start by the quiz's duration until it is set by hand.
    const start = toMinutes(value);
    setStartTime(value);
    if (!Number.isNaN(start)) setEndTime(toTime(Math.min(24 * 60 - STEP_MIN, start + Math.ceil(duration / STEP_MIN) * STEP_MIN)));
  }

  async function submit(confirmOtherBatches = false) {
    if (saving || problem) { setError(problem); return; }
    setSaving(true);
    setError('');
    const body = {
      instanceId: target === 'new' ? null : Number(target),
      label: target === 'new' ? label.trim() : undefined,
      batches: selected.map((b) => ({ batchId: Number(b.id), startKey: keys[b.id] || '' })),
    };
    if (mode === 'timetable') body.timetable = { date, startMin: toMinutes(startTime), endMin: toMinutes(endTime), confirmOtherBatches };
    if (mode === 'window') {
      // The window is typed on the institute's clock, whatever the browser's zone.
      body.scheduledStart = Math.floor(instituteInputToDate(windowStart).getTime() / 1000);
      body.scheduledEnd = Math.floor(instituteInputToDate(windowEnd).getTime() / 1000);
    }

    try {
      const result = await addQuizToBatches(quiz.id, body);
      const instance = result.instances.find((i) => i.id === result.instanceId);
      const made = result.schedules.filter((s) => s.created);
      const where = result.schedules.length
        ? made.length
          ? ` A draft schedule “${made[0].name}” was made for ${date}: publish it from Schedules to show the quiz on the timetable.`
          : ` It is on the schedule “${result.schedules[0].name}” for ${date}.`
        : '';
      showToast('success', 'Quiz added', `Added to ${batchIds.length === 1 ? selected[0].name : `${batchIds.length} batches`} in ${instance?.label || 'the instance'}.${where}`);
      onAdded(result);
    } catch (err) {
      const e = quizError(err);
      if (e.code === 'schedule_covers_other_batches' && !confirmOtherBatches) {
        setSaving(false);
        const others = (e.extra?.schedules || []).map((s) => `“${s.name}” (${(s.batches || []).join(', ')})`).join('; ');
        const proceed = await confirmDialog({
          title: 'Schedule Shared With Other Batches',
          message: `The schedule that day also covers other batches: ${others}.\n\nAn event on a schedule applies to all its batches, so the quiz would open for them too. Add it for them as well?`,
          confirmLabel: 'Add for All of Them',
          defaultCancel: true,
        });
        if (proceed) await submit(true);
        return;
      }
      setError(e.message);
      setSaving(false);
    }
  }

  const ready = instances !== null && batches !== null;
  const nextNumber = (instances?.instances.length || 0) + 1;

  return (
    <div className="legacy-modal-backdrop is-drawer active qi-drawer" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) onClose(); }}>
      <div className="legacy-modal-dialog" role="dialog" aria-modal="true" aria-label="Add to batch schedule">
        <div className="legacy-modal-header">
          <h3><Icon className="ti ti-calendar" /> Add to Batch Schedule</h3>
          <button type="button" className="legacy-modal-close" onClick={onClose} disabled={saving} aria-label="Close"><Icon className="ti ti-close" /></button>
        </div>

        <div className="legacy-modal-body">
          <div className="qi-quiz-title">{quiz.title || '—'}</div>

          {loadError ? (
            <div className="qi-note is-error" role="alert">
              <Icon className="ti ti-alert" />
              <span>{loadError} <button type="button" className="qi-link" onClick={load}>Retry</button></span>
            </div>
          ) : !ready ? (
            <div className="qi-loading"><Icon className="ti ti-reload" /> Loading…</div>
          ) : (
            <>
              {instances.quiz.openToAll ? (
                <p className="qi-note is-warning">
                  <Icon className="ti ti-info-alt" />
                  <span>This older quiz is open to every student today. After this, only the batches you add can take it.</span>
                </p>
              ) : null}

              <div className="qi-section">
                <p className="qi-section-title"><Icon className="ti ti-layers" /> Quiz instance</p>
                <div className="qi-grid">
                  <div className="qi-cell">
                    <div className="qi-field">
                      <span>Instance</span>
                      <Select className="qi-control" value={target} onChange={(event) => setTarget(event.target.value)} disabled={saving} aria-label="Quiz instance">
                        <option value="new">New instance (Instance {nextNumber})</option>
                        {instances.instances.map((instance) => (
                          <option key={instance.id} value={instance.id}>{instance.label} · {plural(instance.batches.filter((b) => !b.removed).length, 'batch', 'batches')}</option>
                        ))}
                      </Select>
                    </div>
                  </div>
                  {target === 'new' ? (
                    <div className="qi-cell">
                      <label className="qi-field">
                        <span>Name (optional)</span>
                        <input type="text" className="qi-control" maxLength={80} placeholder={`Instance ${nextNumber}`} value={label} onChange={(event) => setLabel(event.target.value)} disabled={saving} aria-label="Instance name" />
                      </label>
                    </div>
                  ) : null}
                </div>
                <p className="field-hint">
                  {target === 'new'
                    ? 'A new instance has its own rank list and class average. Use one when these batches should be ranked apart from the others.'
                    : 'The batches you add join this instance: they are ranked together with its other batches.'}
                </p>
              </div>

              <div className="qi-section">
                <p className="qi-section-title"><Icon className="ti ti-user" /> Batches</p>
                <MultiSelectDropdown
                  value={batchIds}
                  onChange={(next) => { setBatchIds(next); setError(''); }}
                  options={batches.map((b) => b.id)}
                  getLabel={(id) => batchLabel.get(id) || `Batch ${id}`}
                  allLabel="Pick batches"
                  plural="batches"
                  searchPlaceholder="Search batches…"
                  disabled={saving}
                  buttonClassName="qi-batch-picker"
                  panelZIndex={10050}
                  panelMinWidth={320}
                />
                {selected.length > 0 ? (
                  <div className="qi-chip-row">
                    {selected.map((b) => (
                      <span key={b.id} className="qi-chip">
                        {b.name}
                        <button type="button" onClick={() => setBatchIds((current) => current.filter((id) => id !== b.id))} aria-label={`Remove ${b.name}`} disabled={saving}><Icon className="ti ti-close" /></button>
                      </span>
                    ))}
                  </div>
                ) : null}
              </div>

              <div className="qi-section">
                <p className="qi-section-title"><Icon className="ti ti-time" /> When it is open</p>
                <div className="qi-modes" role="radiogroup" aria-label="When the quiz is open">
                  {MODES.map((option) => (
                    <label key={option.id} className={`qi-mode ${mode === option.id ? 'is-on' : ''}`}>
                      <input type="radio" name="qi-mode" checked={mode === option.id} onChange={() => { setMode(option.id); setError(''); }} disabled={saving} />
                      <span><strong>{option.label}</strong><small>{option.hint}</small></span>
                    </label>
                  ))}
                </div>

                {mode === 'timetable' ? (
                  <div className="qi-grid qi-when">
                    <div className="qi-cell is-wide">
                      <label className="qi-field">
                        <span>Day</span>
                        <DateInput type="date" className="qi-control" value={date} min={today} onChange={(event) => { setDate(event.target.value); setError(''); }} disabled={saving} aria-label="Day" />
                      </label>
                    </div>
                    <div className="qi-cell">
                      <label className="qi-field">
                        <span>Opens at</span>
                        <DateInput type="time" className="qi-control" step={STEP_MIN * 60} value={startTime} onChange={(event) => { changeStart(event.target.value); setError(''); }} disabled={saving} aria-label="Start time" />
                      </label>
                    </div>
                    <div className="qi-cell">
                      <label className="qi-field">
                        <span>Closes at</span>
                        <DateInput type="time" className="qi-control" step={STEP_MIN * 60} value={endTime} onChange={(event) => { setEndTime(event.target.value); setError(''); }} disabled={saving} aria-label="End time" />
                      </label>
                    </div>
                  </div>
                ) : null}
                {mode === 'window' ? (
                  <div className="qi-grid qi-when">
                    <div className="qi-cell">
                      <label className="qi-field">
                        <span>Opens</span>
                        <DateInput type="datetime-local" className="qi-control" value={windowStart} onChange={(event) => { setWindowStart(event.target.value); setError(''); }} disabled={saving} aria-label="Window opens" />
                      </label>
                    </div>
                    <div className="qi-cell">
                      <label className="qi-field">
                        <span>Closes</span>
                        <DateInput type="datetime-local" className="qi-control" value={windowEnd} min={windowStart || undefined} onChange={(event) => { setWindowEnd(event.target.value); setError(''); }} disabled={saving} aria-label="Window closes" />
                      </label>
                    </div>
                  </div>
                ) : null}
                {mode === 'timetable' ? (
                  <p className="field-hint">
                    The quiz takes {duration} minutes. If a batch has no schedule that day, a draft one is made for it; publish it from Schedules to show the quiz on the students’ timetable. The quiz opens at this time either way.
                  </p>
                ) : null}
              </div>

              {selected.length > 0 ? (
                <div className="qi-section">
                  <p className="qi-section-title"><Icon className="ti ti-key" /> Exam start code (optional)</p>
                  <p className="field-hint">Give a batch a 6 digit code and its students must enter it to start this sitting. Batches can share a code or have their own.</p>
                  <StartKeyFields batches={selected} value={keys} onChange={(next) => { setKeys(next); setError(''); }} disabled={saving} />
                </div>
              ) : null}

              {error ? <div className="qi-note is-error" role="alert"><Icon className="ti ti-alert" /> <span>{error}</span></div> : null}
            </>
          )}
        </div>

        <div className="legacy-modal-footer">
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="button" className="legacy-btn legacy-btn-success" onClick={() => submit(false)} disabled={saving || !ready} data-testid="quiz-add-to-batch-save">
            <Icon className="ti ti-check" /> {saving ? 'Adding…' : mode === 'timetable' ? 'Add to Schedule' : 'Add to Batches'}
          </button>
        </div>
      </div>
    </div>
  );
}
