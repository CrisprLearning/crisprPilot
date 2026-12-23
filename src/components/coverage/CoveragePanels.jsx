import React, { useEffect, useMemo, useState } from 'react';
import DateInput from '../DatePicker';
import { apiError, apiFieldErrors } from '../../lib/api';
import useSubmitOnce from '../../lib/useSubmitOnce';
import {
  addCoverageUnit, buildCoveragePlan, bulkUpdateCoverageUnits, clearCoveragePlan, copyCoveragePlan, deleteCoverageUnit,
  getCoverageLog, getCoverageSources, getCoverageSyllabus, markCoverage, removeCoverageEntry, setCoverageExamDate, updateCoverageUnit,
} from '../../lib/syllabusCoverageApi';
import {
  EXAM_DATE_SOURCE, MAX_ENTRY_HOURS, MAX_PLANNED_HOURS, NOTE_MAX, SUBJECT_MAX, TITLE_MAX,
  formatDate, formatHours, formatMoment, hoursInputError, hoursInputToMinutes, minutesToHoursInput,
} from '../../lib/syllabusCoverageModel';
import { confirmDialog } from '../DialogHost';
import ActionMenu from '../ActionMenu';
import Icon from '../Icon';
import Select from '../Select';
import SelectDropdown from '../SelectDropdown';

// The side drawers of Syllabus Coverage: build a plan, edit it, set the exam
// date, mark coverage by hand and read the log. Each write answers with the
// batch's tracker, which the drawer hands back through onDone.

// Above the drawer (z-index 9999), so a dropdown opened inside one shows.
const PANEL_Z = 10050;

function FieldError({ children }) {
  return children ? <span className="sc-field-error">{children}</span> : null;
}

function Drawer({ title, icon, size = '', busy, onClose, onSubmit, footer, children, testId }) {
  const close = () => { if (!busy) onClose(); };
  const Tag = onSubmit ? 'form' : 'div';
  return (
    <div className={`legacy-modal-backdrop active is-drawer ${size}`} onClick={close} data-testid={testId}>
      <Tag className="legacy-modal-dialog form-modal sc-drawer" role="dialog" aria-modal="true" aria-label={title} onClick={(event) => event.stopPropagation()} onSubmit={onSubmit} noValidate={onSubmit ? true : undefined}>
        <div className="legacy-modal-header">
          <h3><Icon className={`ti ${icon}`} /> {title}</h3>
          <button type="button" className="legacy-modal-close" aria-label="Close" onClick={close} disabled={busy}><Icon className="ti ti-close" /></button>
        </div>
        <div className="legacy-modal-body">{children}</div>
        {footer ? <div className="legacy-modal-footer sc-drawer-foot">{footer}</div> : null}
      </Tag>
    </div>
  );
}

// ── Build a plan ─────────────────────────────────────────────────────────────

export function BuildPlanDrawer({ tracker, onClose, onDone }) {
  const batchId = tracker.batch.id;
  const hasPlan = tracker.hasPlan;
  const submitOnce = useSubmitOnce();
  const [sources, setSources] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [mode, setMode] = useState('syllabus'); // 'syllabus' | 'copy'
  const [syllabusId, setSyllabusId] = useState('');
  const [syllabus, setSyllabus] = useState(null); // { subjects } of the picked syllabus
  const [picked, setPicked] = useState([]); // subject names
  const [hours, setHours] = useState('2');
  const [replace, setReplace] = useState(false);
  const [fromBatchId, setFromBatchId] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    getCoverageSources(batchId)
      .then((data) => {
        if (!alive) return;
        setSources(data);
        const first = tracker.plan?.syllabusId || data.suggestedSyllabusId || '';
        setSyllabusId(first ? String(first) : '');
      })
      .catch((err) => { if (alive) setLoadError(apiError(err, 'Could not load the syllabuses.').message); });
    return () => { alive = false; };
  }, [batchId, tracker.plan?.syllabusId]);

  useEffect(() => {
    if (!syllabusId) { setSyllabus(null); return undefined; }
    let alive = true;
    setSyllabus(null);
    getCoverageSyllabus(syllabusId)
      .then((data) => {
        if (!alive) return;
        setSyllabus(data);
        setPicked(data.subjects.filter((s) => s.chapters.length).map((s) => s.subject));
      })
      .catch((err) => { if (alive) setError(apiError(err, 'Could not load the syllabus.').message); });
    return () => { alive = false; };
  }, [syllabusId]);

  const otherSyllabus = hasPlan && tracker.plan?.syllabusId && String(tracker.plan.syllabusId) !== String(syllabusId);
  const mustReplace = mode === 'copy' ? hasPlan : otherSyllabus;
  const chapterCount = (syllabus?.subjects || []).filter((s) => picked.includes(s.subject)).reduce((sum, s) => sum + s.chapters.length, 0);
  const hoursError = hoursInputError(hours, { max: MAX_PLANNED_HOURS, required: true, label: 'Hours per chapter' });
  const source = (sources?.batches || []).find((b) => String(b.id) === String(fromBatchId));
  const ready = mode === 'syllabus'
    ? Boolean(syllabusId && syllabus && picked.length && !hoursError && (!mustReplace || replace))
    : Boolean(fromBatchId && (!mustReplace || replace));

  function toggle(subject) {
    setPicked((cur) => (cur.includes(subject) ? cur.filter((s) => s !== subject) : [...cur, subject]));
  }

  async function save(idempotencyKey) {
    setSaving(true);
    setError('');
    try {
      const all = syllabus && picked.length === syllabus.subjects.filter((s) => s.chapters.length).length;
      const answer = mode === 'syllabus'
        ? await buildCoveragePlan(batchId, { syllabusId: Number(syllabusId), defaultMinutes: hoursInputToMinutes(hours), subjects: all ? null : picked, replace }, { idempotencyKey })
        : await copyCoveragePlan(batchId, { fromBatchId: Number(fromBatchId), replace }, { idempotencyKey });
      const added = answer.result?.added ?? 0;
      const skipped = answer.result?.skipped ?? 0;
      onDone(answer.tracker, mode === 'syllabus'
        ? `${added} unit${added === 1 ? '' : 's'} added${skipped ? `, ${skipped} already in the plan` : ''}.`
        : `${added} unit${added === 1 ? '' : 's'} copied from ${source?.name || 'the other batch'}.`);
    } catch (err) {
      setError(apiError(err, 'Could not build the plan.').message);
      setSaving(false);
      throw err;
    }
  }

  return (
    <Drawer
      title={hasPlan ? 'Add to or Replace the Plan' : 'Build the Plan'}
      icon="ti-wand"
      busy={saving}
      onClose={onClose}
      onSubmit={(event) => { event.preventDefault(); if (ready) submitOnce(save); }}
      testId="sc-build-drawer"
      footer={(
        <>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" className="legacy-btn legacy-btn-success" disabled={saving || !ready}>
            <Icon className="ti ti-check" /> {saving ? 'Building…' : mode === 'copy' ? 'Copy plan' : hasPlan && !replace ? 'Add the missing chapters' : `${hasPlan ? 'Replace with' : 'Add'} ${chapterCount || ''} chapter${chapterCount === 1 ? '' : 's'}`}
          </button>
        </>
      )}
    >
      <p className="sc-drawer-intro">A plan lists what {tracker.batch.name} will teach, subject by subject, with the hours planned for each unit. Start from a syllabus or from another batch, then adjust it in Edit Plan.</p>

      <div className="sc-seg" role="tablist" aria-label="Build from">
        <button type="button" role="tab" aria-selected={mode === 'syllabus'} className={mode === 'syllabus' ? 'is-on' : ''} onClick={() => { setMode('syllabus'); setReplace(false); setError(''); }}><Icon className="ti ti-agenda" /> From a syllabus</button>
        <button type="button" role="tab" aria-selected={mode === 'copy'} className={mode === 'copy' ? 'is-on' : ''} onClick={() => { setMode('copy'); setReplace(false); setError(''); }}><Icon className="ti ti-copy" /> From another batch</button>
      </div>

      {loadError ? <div className="sc-form-error" role="alert">{loadError}</div> : null}
      {!sources && !loadError ? <p className="sc-muted">Loading…</p> : null}

      {sources && mode === 'syllabus' ? (
        <div className="sc-form-grid">
          <div className="field-cell sc-span-2">
            <div className="float-field float-always">
              <SelectDropdown
                value={syllabusId}
                onChange={(value) => { setSyllabusId(value); setReplace(false); setError(''); }}
                options={sources.syllabuses.map((s) => ({ value: String(s.id), label: s.name, meta: s.usedByBatch ? 'Used by this batch\'s course' : (s.code || s.type) }))}
                placeholder="Select syllabus"
                buttonClassName="float-control"
                ariaLabel="Syllabus"
                panelZIndex={PANEL_Z}
                disabled={saving}
              />
              <span className="float-label">Syllabus <span className="req">*</span></span>
            </div>
          </div>
          <label className="field-cell">
            <div className={`float-field float-always ${hoursError ? 'has-error' : ''}`}>
              <input type="number" min="0" step="0.5" className="float-control" aria-label="Hours per chapter" value={hours} disabled={saving} onChange={(event) => setHours(event.target.value)} />
              <span className="float-label">Hours per chapter <span className="req">*</span></span>
            </div>
            <FieldError>{hoursError}</FieldError>
            <span className="sc-hint">Every chapter starts with these hours. Change them unit by unit, or in bulk, in Edit Plan.</span>
          </label>
          <div className="field-cell sc-plan-total">
            {syllabus ? <span><strong>{chapterCount}</strong> chapter{chapterCount === 1 ? '' : 's'} · <strong>{formatHours(chapterCount * (hoursInputToMinutes(hours) || 0))}</strong> planned</span> : null}
          </div>

          <div className="field-cell sc-span-2">
            <span className="field-static-label sc-label">Subjects</span>
            {!syllabusId ? <p className="sc-muted">Pick a syllabus first.</p> : null}
            {syllabusId && !syllabus && !error ? <p className="sc-muted">Loading the chapters…</p> : null}
            {syllabus && !syllabus.subjects.some((s) => s.chapters.length) ? <p className="sc-muted">This syllabus has no chapters yet.</p> : null}
            <div className="sc-checks">
              {(syllabus?.subjects || []).filter((s) => s.chapters.length).map((s) => (
                <label key={s.subject} className="sc-check">
                  <input type="checkbox" checked={picked.includes(s.subject)} disabled={saving} onChange={() => toggle(s.subject)} />
                  <span>{s.subject}</span>
                  <em>{s.chapters.length} chapter{s.chapters.length === 1 ? '' : 's'}</em>
                </label>
              ))}
            </div>
          </div>

          {hasPlan ? (
            <div className="field-cell sc-span-2">
              <span className="field-static-label sc-label">The plan has {tracker.overall.units} unit{tracker.overall.units === 1 ? '' : 's'} already</span>
              {!otherSyllabus ? (
                <label className="sc-check">
                  <input type="radio" name="sc-build-mode" checked={!replace} disabled={saving} onChange={() => setReplace(false)} />
                  <span>Add only the chapters the plan does not have yet</span>
                </label>
              ) : <p className="sc-muted">The plan was built from another syllabus, so it can only be replaced.</p>}
              <label className="sc-check">
                <input type={otherSyllabus ? 'checkbox' : 'radio'} name="sc-build-mode" checked={replace} disabled={saving} onChange={(event) => setReplace(otherSyllabus ? event.target.checked : true)} />
                <span>Replace the plan</span>
              </label>
              {replace ? <p className="sc-warn"><Icon className="ti ti-alert" /> Replacing removes the {tracker.overall.units} units of the plan and the coverage marked on them by hand. Classes held stay on the schedule and are counted again where the new plan has their chapter.</p> : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {sources && mode === 'copy' ? (
        <div className="sc-form-grid">
          <div className="field-cell sc-span-2">
            <div className="float-field float-always">
              <SelectDropdown
                value={fromBatchId}
                onChange={(value) => { setFromBatchId(value); setError(''); }}
                options={sources.batches.map((b) => ({ value: String(b.id), label: b.name, meta: `${b.units} units · ${formatHours(b.plannedMinutes)} planned` }))}
                placeholder={sources.batches.length ? 'Select batch' : 'No other batch has a plan yet'}
                buttonClassName="float-control"
                ariaLabel="Copy from batch"
                panelZIndex={PANEL_Z}
                disabled={saving || !sources.batches.length}
              />
              <span className="float-label">Copy the plan of <span className="req">*</span></span>
            </div>
            <span className="sc-hint">Units, their order and planned hours are copied. Target dates move by the difference between the two batches&apos; start dates. Coverage is not copied.</span>
          </div>
          {hasPlan ? (
            <div className="field-cell sc-span-2">
              <label className="sc-check">
                <input type="checkbox" checked={replace} disabled={saving} onChange={(event) => setReplace(event.target.checked)} />
                <span>Replace the {tracker.overall.units} units this batch has now</span>
              </label>
              {replace ? <p className="sc-warn"><Icon className="ti ti-alert" /> Replacing also removes the coverage marked by hand on those units.</p> : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {error ? <div className="sc-form-error" role="alert">{error}</div> : null}
    </Drawer>
  );
}

// ── Edit the plan: hours, target dates, order, add and remove units ──────────

export function EditPlanDrawer({ tracker, onClose, onDone, onChanged }) {
  const batchId = tracker.batch.id;
  const submitOnce = useSubmitOnce();
  const flat = useMemo(() => tracker.subjects.flatMap((s) => s.items.map((item) => ({ ...item, subject: s.subject }))), [tracker]);
  const [rows, setRows] = useState(() => flat.map((item) => ({ id: item.id, subject: item.subject, title: item.title, hours: minutesToHoursInput(item.plannedMinutes), targetDate: item.targetDate || '', chapterId: item.chapterId, taughtMinutes: item.taughtMinutes })));
  const [selected, setSelected] = useState(() => new Set());
  const [bulkHours, setBulkHours] = useState('');
  const [bulkShift, setBulkShift] = useState('');
  const [saving, setSaving] = useState(false);
  const [busyRow, setBusyRow] = useState(null);
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(false);

  // The tracker changes under the drawer when a unit is added or removed:
  // keep what was typed for the units that are still there.
  useEffect(() => {
    setRows((cur) => {
      const typed = new Map(cur.map((row) => [row.id, row]));
      return flat.map((item) => typed.get(item.id) || { id: item.id, subject: item.subject, title: item.title, hours: minutesToHoursInput(item.plannedMinutes), targetDate: item.targetDate || '', chapterId: item.chapterId, taughtMinutes: item.taughtMinutes });
    });
    setSelected((cur) => new Set([...cur].filter((id) => flat.some((item) => item.id === id))));
  }, [flat]);

  const original = useMemo(() => new Map(flat.map((item) => [item.id, item])), [flat]);
  const subjects = useMemo(() => [...new Set(rows.map((row) => row.subject))], [rows]);
  const rowErrors = useMemo(() => Object.fromEntries(rows.map((row) => [row.id, {
    hours: hoursInputError(row.hours, { max: MAX_PLANNED_HOURS, required: true, label: 'Hours' }),
    title: row.title.trim() ? '' : 'Give the unit a title.',
  }])), [rows]);
  const hasErrors = Object.values(rowErrors).some((e) => e.hours || e.title);
  const changes = rows.filter((row) => {
    const was = original.get(row.id);
    return was && (hoursInputToMinutes(row.hours) !== was.plannedMinutes || (row.targetDate || null) !== (was.targetDate || null));
  });
  const retitled = rows.filter((row) => original.get(row.id) && row.title.trim() !== original.get(row.id).title);
  const reordered = rows.some((row, index) => flat[index]?.id !== row.id);
  const dirty = changes.length > 0 || retitled.length > 0 || reordered;
  const totalMinutes = rows.reduce((sum, row) => sum + (hoursInputToMinutes(row.hours) || 0), 0);

  const setRow = (id, patch) => setRows((cur) => cur.map((row) => (row.id === id ? { ...row, ...patch } : row)));

  // Move a unit one place up or down among the units of its own subject.
  function move(id, step) {
    setRows((cur) => {
      const index = cur.findIndex((row) => row.id === id);
      let other = index + step;
      while (other >= 0 && other < cur.length && cur[other].subject !== cur[index].subject) other += step;
      if (other < 0 || other >= cur.length) return cur;
      const next = [...cur];
      [next[index], next[other]] = [next[other], next[index]];
      return next;
    });
  }

  function toggle(id) {
    setSelected((cur) => { const next = new Set(cur); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  }
  function toggleSubject(subject) {
    const ids = rows.filter((row) => row.subject === subject).map((row) => row.id);
    setSelected((cur) => {
      const next = new Set(cur);
      const all = ids.every((id) => next.has(id));
      ids.forEach((id) => { if (all) next.delete(id); else next.add(id); });
      return next;
    });
  }

  const bulkHoursError = hoursInputError(bulkHours, { max: MAX_PLANNED_HOURS, label: 'Hours' });
  function applyHours() {
    if (!selected.size || bulkHours.trim() === '' || bulkHoursError) return;
    setRows((cur) => cur.map((row) => (selected.has(row.id) ? { ...row, hours: bulkHours.trim() } : row)));
  }
  function applyShift() {
    const days = Number(bulkShift);
    if (!selected.size || !Number.isInteger(days) || days === 0) return;
    setRows((cur) => cur.map((row) => {
      if (!selected.has(row.id) || !row.targetDate) return row;
      const [y, m, d] = row.targetDate.split('-').map(Number);
      const moved = new Date(Date.UTC(y, m - 1, d + days));
      return { ...row, targetDate: moved.toISOString().slice(0, 10) };
    }));
  }

  async function save(idempotencyKey) {
    setSaving(true);
    setError('');
    try {
      let latest = null;
      for (const row of retitled) {
        // eslint-disable-next-line no-await-in-loop
        latest = (await updateCoverageUnit(batchId, row.id, { title: row.title.trim() })).tracker;
      }
      if (changes.length || reordered) {
        latest = (await bulkUpdateCoverageUnits(batchId, {
          items: changes.map((row) => ({ id: row.id, plannedMinutes: hoursInputToMinutes(row.hours), targetDate: row.targetDate || null })),
          order: reordered ? rows.map((row) => row.id) : undefined,
        }, { idempotencyKey })).tracker;
      }
      onDone(latest, 'Plan saved.');
    } catch (err) {
      setError(apiError(err, 'Could not save the plan.').message);
      setSaving(false);
      throw err;
    }
  }

  async function remove(row) {
    const taught = row.taughtMinutes > 0 ? ` ${formatHours(row.taughtMinutes)} have been taught on it; coverage marked by hand on it is removed too.` : '';
    if (!(await confirmDialog({ title: 'Remove Unit', message: `Remove "${row.title}" from the plan?${taught}`, confirmLabel: 'Remove', danger: true }))) return;
    setBusyRow(row.id);
    setError('');
    try {
      onChanged((await deleteCoverageUnit(batchId, row.id)).tracker, `"${row.title}" removed from the plan.`);
    } catch (err) {
      setError(apiError(err, 'Could not remove the unit.').message);
    } finally {
      setBusyRow(null);
    }
  }

  async function removeAll() {
    if (!(await confirmDialog({
      title: 'Remove the Whole Plan',
      message: `Remove all ${rows.length} units of ${tracker.batch.name}'s plan? The coverage marked on them by hand is removed too. Classes on the schedule are not touched.`,
      confirmLabel: 'Remove plan',
      danger: true,
      defaultCancel: true,
    }))) return;
    setSaving(true);
    try {
      onDone((await clearCoveragePlan(batchId)).tracker, 'The plan was removed.');
    } catch (err) {
      setError(apiError(err, 'Could not remove the plan.').message);
      setSaving(false);
    }
  }

  return (
    <Drawer
      title="Edit Plan"
      icon="ti-pencil"
      size="drawer-xl"
      busy={saving}
      onClose={onClose}
      onSubmit={(event) => { event.preventDefault(); if (dirty && !hasErrors) submitOnce(save); }}
      testId="sc-edit-drawer"
      footer={(
        <>
          <button type="button" className="legacy-btn legacy-btn-danger sc-foot-left" onClick={removeAll} disabled={saving || !rows.length}><Icon className="ti ti-trash" /> Remove plan</button>
          <span className="sc-foot-total">{rows.length} unit{rows.length === 1 ? '' : 's'} · {formatHours(totalMinutes)} planned</span>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={saving}>{dirty ? 'Cancel' : 'Close'}</button>
          <button type="submit" className="legacy-btn legacy-btn-success" disabled={saving || !dirty || hasErrors}><Icon className="ti ti-check" /> {saving ? 'Saving…' : 'Save changes'}</button>
        </>
      )}
    >
      <div className="sc-bulk" data-testid="sc-bulk-bar">
        <span className="sc-bulk-count">{selected.size ? `${selected.size} selected` : 'Tick units to change them together'}</span>
        <label>Planned hours
          <input type="number" min="0" step="0.5" value={bulkHours} onChange={(event) => setBulkHours(event.target.value)} aria-label="Planned hours for the selected units" disabled={saving} />
        </label>
        <button type="button" className="legacy-btn legacy-btn-default" onClick={applyHours} disabled={saving || !selected.size || bulkHours.trim() === '' || !!bulkHoursError}>Set hours</button>
        <label>Move target dates by
          <input type="number" step="1" value={bulkShift} onChange={(event) => setBulkShift(event.target.value)} aria-label="Days to move the target dates of the selected units by" placeholder="days" disabled={saving} />
        </label>
        <button type="button" className="legacy-btn legacy-btn-default" onClick={applyShift} disabled={saving || !selected.size || !Number.isInteger(Number(bulkShift)) || Number(bulkShift) === 0}>Move dates</button>
      </div>
      {bulkHoursError ? <FieldError>{bulkHoursError}</FieldError> : null}

      {subjects.map((subject) => {
        const own = rows.filter((row) => row.subject === subject);
        const allTicked = own.every((row) => selected.has(row.id));
        return (
          <div key={subject} className="sc-edit-subject">
            <div className="sc-edit-subject-head">
              <label className="sc-check"><input type="checkbox" checked={allTicked} onChange={() => toggleSubject(subject)} disabled={saving} aria-label={`Select every unit of ${subject}`} /><strong>{subject}</strong></label>
              <span>{own.length} unit{own.length === 1 ? '' : 's'} · {formatHours(own.reduce((sum, row) => sum + (hoursInputToMinutes(row.hours) || 0), 0))}</span>
            </div>
            <table className="sc-edit-table">
              <thead>
                <tr><th aria-label="Select" /><th>Order</th><th>Unit</th><th>Planned hours</th><th>Target date</th><th aria-label="Remove" /></tr>
              </thead>
              <tbody>
                {own.map((row, index) => (
                  <tr key={row.id} className={selected.has(row.id) ? 'is-selected' : ''}>
                    <td><input type="checkbox" checked={selected.has(row.id)} onChange={() => toggle(row.id)} disabled={saving} aria-label={`Select ${row.title}`} /></td>
                    <td className="sc-order">
                      <button type="button" aria-label={`Move ${row.title} up`} disabled={saving || index === 0} onClick={() => move(row.id, -1)}><Icon className="ti ti-arrow-up" /></button>
                      <button type="button" aria-label={`Move ${row.title} down`} disabled={saving || index === own.length - 1} onClick={() => move(row.id, 1)}><Icon className="ti ti-arrow-down" /></button>
                    </td>
                    <td>
                      <input type="text" className={`sc-cell-input ${rowErrors[row.id]?.title ? 'has-error' : ''}`} value={row.title} maxLength={TITLE_MAX} aria-label="Unit title" disabled={saving} onChange={(event) => setRow(row.id, { title: event.target.value })} />
                      {row.chapterId ? null : <span className="sc-tag">Free unit</span>}
                      <FieldError>{rowErrors[row.id]?.title}</FieldError>
                    </td>
                    <td>
                      <input type="number" min="0" step="0.5" className={`sc-cell-input sc-num ${rowErrors[row.id]?.hours ? 'has-error' : ''}`} value={row.hours} aria-label={`Planned hours of ${row.title}`} disabled={saving} onChange={(event) => setRow(row.id, { hours: event.target.value })} />
                      <FieldError>{rowErrors[row.id]?.hours}</FieldError>
                    </td>
                    <td><DateInput type="date" className="sc-cell-input" value={row.targetDate} aria-label={`Target date of ${row.title}`} disabled={saving} onChange={(event) => setRow(row.id, { targetDate: event.target.value })} /></td>
                    <td>
                      <ActionMenu label={`Actions for ${row.title}`} disabled={saving} busy={busyRow === row.id} items={[{ icon: 'ti-trash', label: 'Remove from Plan', danger: true, onClick: () => remove(row) }]} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })}

      {adding
        ? <AddUnitForm tracker={tracker} subjects={subjects} onCancel={() => setAdding(false)} onAdded={(next, message) => { setAdding(false); onChanged(next, message); }} />
        : <button type="button" className="legacy-btn legacy-btn-default sc-add-unit" onClick={() => setAdding(true)} disabled={saving}><Icon className="ti ti-plus" /> Add a unit</button>}

      {dirty ? <p className="sc-muted">You have unsaved changes{reordered ? ', including a new order' : ''}.</p> : null}
      {error ? <div className="sc-form-error" role="alert">{error}</div> : null}
    </Drawer>
  );
}

// A chapter of the plan's syllabus that is not in the plan yet, or a free
// unit (a topic, a revision block). Saved at once, on its own.
function AddUnitForm({ tracker, subjects, onCancel, onAdded }) {
  const batchId = tracker.batch.id;
  const submitOnce = useSubmitOnce();
  const [kind, setKind] = useState(tracker.plan?.syllabusId ? 'chapter' : 'free');
  const [syllabus, setSyllabus] = useState(null);
  const [chapterId, setChapterId] = useState('');
  const [subject, setSubject] = useState(subjects[0] || '');
  const [newSubject, setNewSubject] = useState('');
  const [title, setTitle] = useState('');
  const [hours, setHours] = useState('2');
  const [targetDate, setTargetDate] = useState('');
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!tracker.plan?.syllabusId) return undefined;
    let alive = true;
    getCoverageSyllabus(tracker.plan.syllabusId).then((data) => { if (alive) setSyllabus(data); }).catch(() => { if (alive) setSyllabus({ subjects: [] }); });
    return () => { alive = false; };
  }, [tracker.plan?.syllabusId]);

  const inPlan = useMemo(() => new Set(tracker.subjects.flatMap((s) => s.items.map((item) => item.chapterId)).filter(Boolean)), [tracker]);
  const missing = useMemo(() => (syllabus?.subjects || []).flatMap((s) => s.chapters.filter((c) => !inPlan.has(c.id)).map((c) => ({ ...c, subject: s.subject }))), [syllabus, inPlan]);
  const chapter = missing.find((c) => String(c.id) === String(chapterId));

  async function save(idempotencyKey) {
    const next = {};
    const theSubject = kind === 'chapter' ? chapter?.subject : (subject === '__new' ? newSubject.trim() : subject);
    if (kind === 'chapter' && !chapter) next.chapterId = 'Pick a chapter.';
    if (kind === 'free' && !theSubject) next.subject = 'Pick or name a subject.';
    if (kind === 'free' && !title.trim()) next.title = 'Give the unit a title.';
    const hoursError = hoursInputError(hours, { max: MAX_PLANNED_HOURS, required: true, label: 'Planned hours' });
    if (hoursError) next.plannedMinutes = hoursError;
    setErrors(next);
    if (Object.keys(next).length) return;

    setSaving(true);
    try {
      const body = { subject: theSubject, plannedMinutes: hoursInputToMinutes(hours), targetDate: targetDate || null, ...(kind === 'chapter' ? { chapterId: chapter.id } : { title: title.trim() }) };
      const answer = await addCoverageUnit(batchId, body, { idempotencyKey });
      onAdded(answer.tracker, `"${kind === 'chapter' ? chapter.title : title.trim()}" added to ${theSubject}.`);
    } catch (err) {
      setErrors({ ...apiFieldErrors(err), form: apiError(err, 'Could not add the unit.').message });
      setSaving(false);
      throw err;
    }
  }

  return (
    <div className="sc-add-form" data-testid="sc-add-unit-form">
      <strong>Add a unit</strong>
      <div className="sc-seg sc-seg-small" role="tablist" aria-label="Kind of unit">
        <button type="button" role="tab" aria-selected={kind === 'chapter'} className={kind === 'chapter' ? 'is-on' : ''} disabled={!tracker.plan?.syllabusId} onClick={() => setKind('chapter')}>A chapter of the syllabus</button>
        <button type="button" role="tab" aria-selected={kind === 'free'} className={kind === 'free' ? 'is-on' : ''} onClick={() => setKind('free')}>A topic or revision block</button>
      </div>
      <div className="sc-form-grid">
        {kind === 'chapter' ? (
          <div className="field-cell sc-span-2">
            <div className={`float-field float-always ${errors.chapterId ? 'has-error' : ''}`}>
              <SelectDropdown
                value={chapterId}
                onChange={setChapterId}
                options={missing.map((c) => ({ value: String(c.id), label: c.title, meta: c.subject }))}
                placeholder={!syllabus ? 'Loading…' : missing.length ? 'Select chapter' : 'Every chapter of the syllabus is in the plan'}
                buttonClassName="float-control"
                ariaLabel="Chapter"
                panelZIndex={PANEL_Z}
                disabled={saving || !missing.length}
              />
              <span className="float-label">Chapter <span className="req">*</span></span>
            </div>
            <FieldError>{errors.chapterId}</FieldError>
          </div>
        ) : (
          <>
            <div className="field-cell">
              <div className={`float-field float-always ${errors.subject ? 'has-error' : ''}`}>
                <Select className="float-control" aria-label="Subject" value={subject} disabled={saving} onChange={(event) => setSubject(event.target.value)}>
                  {subjects.map((s) => <option key={s} value={s}>{s}</option>)}
                  <option value="__new">New subject…</option>
                </Select>
                <span className="float-label">Subject <span className="req">*</span></span>
              </div>
              {subject === '__new' ? <input type="text" className="sc-cell-input sc-new-subject" placeholder="Subject name" aria-label="New subject name" maxLength={SUBJECT_MAX} value={newSubject} disabled={saving} onChange={(event) => setNewSubject(event.target.value)} /> : null}
              <FieldError>{errors.subject}</FieldError>
            </div>
            <label className="field-cell">
              <div className={`float-field float-always ${errors.title ? 'has-error' : ''}`}>
                <input type="text" className="float-control" aria-label="Unit title" placeholder="e.g. Biology revision week" maxLength={TITLE_MAX} value={title} disabled={saving} onChange={(event) => setTitle(event.target.value)} />
                <span className="float-label">Title <span className="req">*</span></span>
              </div>
              <FieldError>{errors.title}</FieldError>
            </label>
          </>
        )}
        <label className="field-cell">
          <div className={`float-field float-always ${errors.plannedMinutes ? 'has-error' : ''}`}>
            <input type="number" min="0" step="0.5" className="float-control" aria-label="Planned hours of the new unit" value={hours} disabled={saving} onChange={(event) => setHours(event.target.value)} />
            <span className="float-label">Planned hours <span className="req">*</span></span>
          </div>
          <FieldError>{errors.plannedMinutes}</FieldError>
        </label>
        <label className="field-cell">
          <div className={`float-field float-always ${errors.targetDate ? 'has-error' : ''}`}>
            <DateInput type="date" className="float-control" aria-label="Target date of the new unit" value={targetDate} disabled={saving} onChange={(event) => setTargetDate(event.target.value)} />
            <span className="float-label">Target date</span>
          </div>
          <FieldError>{errors.targetDate}</FieldError>
        </label>
      </div>
      {errors.form ? <div className="sc-form-error" role="alert">{errors.form}</div> : null}
      <div className="sc-add-actions">
        <button type="button" className="legacy-btn legacy-btn-default" onClick={onCancel} disabled={saving}>Cancel</button>
        <button type="button" className="legacy-btn legacy-btn-success" onClick={() => submitOnce(save)} disabled={saving}><Icon className="ti ti-plus" /> {saving ? 'Adding…' : 'Add unit'}</button>
      </div>
    </div>
  );
}

// ── Target exam date ─────────────────────────────────────────────────────────

export function ExamDateDrawer({ tracker, onClose, onDone }) {
  const submitOnce = useSubmitOnce();
  const [date, setDate] = useState(tracker.plan?.examDateOverride || tracker.examDate || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const own = tracker.plan?.examDateOverride || null;

  async function send(value, idempotencyKey) {
    setSaving(true);
    setError('');
    try {
      const answer = await setCoverageExamDate(tracker.batch.id, value, { idempotencyKey });
      onDone(answer.tracker, value ? `Exam date set to ${formatDate(value)}.` : 'The batch follows its preparation journey\'s exam date again.');
    } catch (err) {
      setError(apiFieldErrors(err).examDate || apiError(err, 'Could not save the exam date.').message);
      setSaving(false);
      throw err;
    }
  }

  return (
    <Drawer
      title="Target Exam Date"
      icon="ti-flag"
      busy={saving}
      onClose={onClose}
      onSubmit={(event) => { event.preventDefault(); if (date) submitOnce((key) => send(date, key)); }}
      testId="sc-exam-drawer"
      footer={(
        <>
          {own ? <button type="button" className="legacy-btn legacy-btn-default sc-foot-left" disabled={saving} onClick={() => submitOnce((key) => send(null, key))}><Icon className="ti ti-back-left" /> Use the default date</button> : null}
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" className="legacy-btn legacy-btn-success" disabled={saving || !date || date === own}><Icon className="ti ti-check" /> {saving ? 'Saving…' : 'Save date'}</button>
        </>
      )}
    >
      <p className="sc-drawer-intro">The day {tracker.batch.name} must have finished its syllabus by. The projected finish is compared with it.</p>
      <dl className="sc-kv">
        <div><dt>In use now</dt><dd>{tracker.examDate ? `${formatDate(tracker.examDate)} (${EXAM_DATE_SOURCE[tracker.examDateSource] || ''})` : 'No date'}</dd></div>
        <div><dt>Preparation journey</dt><dd>{tracker.journeyExamDate ? `${formatDate(tracker.journeyExamDate)} · ${tracker.batch.journey} ${tracker.batch.journeyYear}` : 'No exam date on the journey'}</dd></div>
        <div><dt>Batch ends</dt><dd>{formatDate(tracker.batch.dateEnd)}</dd></div>
      </dl>
      <div className="sc-form-grid">
        <label className="field-cell">
          <div className={`float-field float-always ${error ? 'has-error' : ''}`}>
            <DateInput type="date" className="float-control" aria-label="Target exam date" value={date} disabled={saving} onChange={(event) => { setDate(event.target.value); setError(''); }} />
            <span className="float-label">Exam date for this batch <span className="req">*</span></span>
          </div>
          <FieldError>{error}</FieldError>
        </label>
      </div>
    </Drawer>
  );
}

// ── Mark coverage by hand ────────────────────────────────────────────────────

const MARK_KINDS = [
  { value: 'covered', label: 'Covered', hint: 'The unit is finished.' },
  { value: 'partly', label: 'Partly covered', hint: 'Say how much of the unit is covered now.' },
  { value: 'hours', label: 'Hours only', hint: 'Add the hours taught; progress follows the planned hours.' },
];

export function MarkCoverageDrawer({ tracker, itemId, onClose, onDone }) {
  const batchId = tracker.batch.id;
  const submitOnce = useSubmitOnce();
  const [instructors, setInstructors] = useState(null);
  const [form, setForm] = useState({ itemId: itemId ? String(itemId) : '', date: tracker.today, kind: 'covered', percent: '50', hours: '', instructorId: '', note: '' });
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    getCoverageSources(batchId).then((data) => { if (alive) setInstructors(data.instructors || []); }).catch(() => { if (alive) setInstructors([]); });
    return () => { alive = false; };
  }, [batchId]);

  const items = useMemo(() => tracker.subjects.flatMap((s) => s.items.map((item) => ({ ...item, subject: s.subject }))), [tracker]);
  const item = items.find((i) => String(i.id) === String(form.itemId));
  const setField = (name, value) => { setForm((cur) => ({ ...cur, [name]: value })); setErrors((cur) => ({ ...cur, [name]: '', form: '' })); };

  async function save(idempotencyKey) {
    const next = {};
    if (!item) next.itemId = 'Pick the unit that was taught.';
    if (!form.date) next.date = 'Pick the day it was taught.';
    else if (form.date > tracker.today) next.date = 'Coverage cannot be marked for a day that has not come yet.';
    const hoursError = hoursInputError(form.hours, { max: MAX_ENTRY_HOURS, required: form.kind === 'hours', label: 'Hours taught' });
    if (hoursError) next.minutes = hoursError;
    else if (form.kind === 'hours' && hoursInputToMinutes(form.hours) === 0) next.minutes = 'Enter the hours taught.';
    const percent = Number(form.percent);
    if (form.kind === 'partly' && (!/^\d{1,3}$/.test(String(form.percent).trim()) || percent < 1 || percent > 99)) next.percent = 'Enter a whole percentage from 1 to 99.';
    setErrors(next);
    if (Object.keys(next).length) return;

    setSaving(true);
    try {
      const answer = await markCoverage(batchId, {
        itemId: item.id,
        date: form.date,
        minutes: form.hours.trim() === '' ? 0 : hoursInputToMinutes(form.hours),
        percent: form.kind === 'covered' ? 100 : form.kind === 'partly' ? percent : null,
        instructorId: form.instructorId ? Number(form.instructorId) : null,
        note: form.note.trim() || null,
      }, { idempotencyKey });
      onDone(answer.tracker, form.kind === 'covered' ? `"${item.title}" marked covered.` : form.kind === 'partly' ? `"${item.title}" marked ${percent}% covered.` : `${formatHours(hoursInputToMinutes(form.hours))} added to "${item.title}".`);
    } catch (err) {
      setErrors({ ...apiFieldErrors(err), form: apiError(err, 'Could not mark the coverage.').message });
      setSaving(false);
      throw err;
    }
  }

  return (
    <Drawer
      title="Mark Coverage"
      icon="ti-check-box"
      busy={saving}
      onClose={onClose}
      onSubmit={(event) => { event.preventDefault(); submitOnce(save); }}
      testId="sc-mark-drawer"
      footer={(
        <>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" className="legacy-btn legacy-btn-success" disabled={saving}><Icon className="ti ti-check" /> {saving ? 'Saving…' : 'Mark coverage'}</button>
        </>
      )}
    >
      <p className="sc-drawer-intro">For a class that is not on the schedule, such as an offline or extra class. Classes on a published schedule that are tagged with a chapter are counted by themselves.</p>
      <div className="sc-form-grid">
        <div className="field-cell sc-span-2">
          <div className={`float-field float-always ${errors.itemId ? 'has-error' : ''}`}>
            <SelectDropdown
              value={form.itemId}
              onChange={(value) => setField('itemId', value)}
              options={items.map((i) => ({ value: String(i.id), label: i.title, meta: `${i.subject} · ${i.percent}% covered · ${formatHours(i.taughtMinutes)} of ${formatHours(i.plannedMinutes)}` }))}
              placeholder="Select unit"
              buttonClassName="float-control"
              ariaLabel="Unit"
              panelZIndex={PANEL_Z}
              searchable
              disabled={saving}
            />
            <span className="float-label">Unit <span className="req">*</span></span>
          </div>
          <FieldError>{errors.itemId}</FieldError>
        </div>

        <div className="field-cell sc-span-2">
          <span className="field-static-label sc-label">What to record</span>
          <div className="sc-seg" role="radiogroup" aria-label="What to record">
            {MARK_KINDS.map((kind) => (
              <button key={kind.value} type="button" role="radio" aria-checked={form.kind === kind.value} className={form.kind === kind.value ? 'is-on' : ''} disabled={saving} onClick={() => setField('kind', kind.value)}>{kind.label}</button>
            ))}
          </div>
          <span className="sc-hint">{MARK_KINDS.find((kind) => kind.value === form.kind).hint}</span>
        </div>

        <label className="field-cell">
          <div className={`float-field float-always ${errors.date ? 'has-error' : ''}`}>
            <DateInput type="date" className="float-control" aria-label="Date taught" max={tracker.today} value={form.date} disabled={saving} onChange={(event) => setField('date', event.target.value)} />
            <span className="float-label">Date taught <span className="req">*</span></span>
          </div>
          <FieldError>{errors.date}</FieldError>
        </label>
        <label className="field-cell">
          <div className={`float-field float-always ${errors.minutes ? 'has-error' : ''}`}>
            <input type="number" min="0" step="0.25" max={MAX_ENTRY_HOURS} className="float-control" aria-label="Hours taught" placeholder={form.kind === 'hours' ? ' ' : 'Optional'} value={form.hours} disabled={saving} onChange={(event) => { setField('hours', event.target.value); setErrors((cur) => ({ ...cur, minutes: '' })); }} />
            <span className="float-label">Hours taught {form.kind === 'hours' ? <span className="req">*</span> : null}</span>
          </div>
          <FieldError>{errors.minutes}</FieldError>
        </label>
        {form.kind === 'partly' ? (
          <label className="field-cell">
            <div className={`float-field float-always ${errors.percent ? 'has-error' : ''}`}>
              <input type="number" min="1" max="99" step="1" className="float-control" aria-label="Percent covered now" value={form.percent} disabled={saving} onChange={(event) => setField('percent', event.target.value)} />
              <span className="float-label">Covered now (%) <span className="req">*</span></span>
            </div>
            <FieldError>{errors.percent}</FieldError>
          </label>
        ) : null}
        <div className={`field-cell ${form.kind === 'partly' ? '' : 'sc-span-2'}`}>
          <div className={`float-field float-always ${errors.instructorId ? 'has-error' : ''}`}>
            <SelectDropdown
              value={form.instructorId}
              onChange={(value) => setField('instructorId', value)}
              options={[{ value: '', label: 'Not recorded' }, ...(instructors || []).map((i) => ({ value: String(i.id), label: i.name }))]}
              placeholder={instructors === null ? 'Loading…' : 'Not recorded'}
              buttonClassName="float-control"
              ariaLabel="Instructor"
              panelZIndex={PANEL_Z}
              searchable
              disabled={saving || instructors === null}
            />
            <span className="float-label">Taught by</span>
          </div>
          <FieldError>{errors.instructorId}</FieldError>
        </div>
        <label className="field-cell sc-span-2">
          <div className={`float-field float-always ${errors.note ? 'has-error' : ''}`}>
            <input type="text" className="float-control" aria-label="Note" placeholder="e.g. Sunday extra class at the hostel" maxLength={NOTE_MAX} value={form.note} disabled={saving} onChange={(event) => setField('note', event.target.value)} />
            <span className="float-label">Note</span>
          </div>
          <FieldError>{errors.note}</FieldError>
        </label>
      </div>
      {item ? <p className="sc-muted">{item.title}: {item.percent}% covered so far, {formatHours(item.taughtMinutes)} taught of {formatHours(item.plannedMinutes)} planned.</p> : null}
      {errors.form ? <div className="sc-form-error" role="alert">{errors.form}</div> : null}
    </Drawer>
  );
}

// ── The log: who marked what ─────────────────────────────────────────────────

const CLASS_TYPES = { CLASSROOM_LECTURE: 'Classroom lecture', LIVE_STREAM: 'Live stream', RECORDED_LECTURE: 'Recorded lecture' };

export function CoverageLogDrawer({ tracker, item, canManage, onClose, onChanged }) {
  const batchId = tracker.batch.id;
  const [log, setLog] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let alive = true;
    getCoverageLog(batchId, item?.id)
      .then((rows) => { if (alive) { setLog(rows); setError(''); } })
      .catch((err) => { if (alive) setError(apiError(err, 'Could not load the log.').message); });
    return () => { alive = false; };
  }, [batchId, item?.id, reloadKey]);

  async function takeBack(entry) {
    if (!(await confirmDialog({ title: 'Take Back This Mark', message: `Take back the coverage marked on "${entry.title}" for ${formatDate(entry.date)}? It stays in the log as taken back.`, confirmLabel: 'Take back', danger: true }))) return;
    setBusy(entry.id);
    try {
      onChanged((await removeCoverageEntry(batchId, entry.id)).tracker, `The mark on "${entry.title}" was taken back.`);
      setReloadKey((n) => n + 1);
    } catch (err) {
      setError(apiError(err, 'Could not take the mark back.').message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <Drawer title={item ? `Log: ${item.title}` : 'Coverage Log'} icon="ti-history" size="drawer-wide" onClose={onClose} testId="sc-log-drawer"
      footer={<button type="button" className="legacy-btn legacy-btn-default" onClick={onClose}>Close</button>}>
      <p className="sc-drawer-intro">What was taught{item ? ' on this unit' : ''}, newest first: classes held on the batch&apos;s published schedules, and coverage marked by hand with who marked it.</p>
      {error ? <div className="sc-form-error" role="alert">{error}</div> : null}
      {log === null && !error ? <p className="sc-muted">Loading…</p> : null}
      {log && !log.length ? <p className="sc-muted">Nothing has been taught or marked yet.</p> : null}
      {log && log.length ? (
        <table className="sc-log-table">
          <thead><tr><th>Date</th><th>Unit</th><th>Taught</th><th>Source</th><th>Marked by</th><th aria-label="Actions" /></tr></thead>
          <tbody>
            {log.map((entry) => (
              <tr key={`${entry.kind}-${entry.id}`} className={entry.removed ? 'is-removed' : ''}>
                <td>{formatDate(entry.date)}</td>
                <td><strong>{entry.title}</strong><span className="sc-sub">{entry.subject}</span></td>
                <td>
                  {entry.minutes ? formatHours(entry.minutes) : '—'}
                  {entry.percentAfter !== null ? <span className="sc-sub">{entry.percentAfter === 100 ? 'Marked covered' : `Marked ${entry.percentAfter}% covered`}</span> : null}
                </td>
                <td>
                  {entry.kind === 'class'
                    ? <><span className="sc-tag is-class">{CLASS_TYPES[entry.source?.type] || 'Class'}</span><span className="sc-sub">{entry.source?.title}{entry.instructorName ? ` · ${entry.instructorName}` : ''}</span><span className="sc-sub">{entry.source?.scheduleName}</span></>
                    : <><span className="sc-tag">Marked by hand</span>{entry.instructorName ? <span className="sc-sub">Taught by {entry.instructorName}</span> : null}{entry.note ? <span className="sc-sub">“{entry.note}”</span> : null}</>}
                </td>
                <td>
                  {entry.kind === 'manual' ? <>{entry.markedByName || '—'}<span className="sc-sub">{formatMoment(entry.markedAt)}</span></> : <span className="sc-sub">From the schedule</span>}
                  {entry.removed ? <span className="sc-sub sc-removed">Taken back by {entry.removedByName || '—'} · {formatMoment(entry.removedAt)}</span> : null}
                </td>
                <td>
                  <ActionMenu label="Entry actions" busy={busy === entry.id} items={[entry.kind === 'manual' && !entry.removed && canManage && { icon: 'ti-back-left', label: 'Take Back', danger: true, onClick: () => takeBack(entry) }]} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </Drawer>
  );
}
