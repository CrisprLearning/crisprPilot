import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import DateInput from '../DatePicker';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import Icon from '../Icon';
import Select from '../Select';
import SelectDropdown from '../SelectDropdown';
import { confirmDialog } from '../DialogHost';
import { apiError, apiFieldErrors } from '../../lib/api';
import useSubmitOnce from '../../lib/useSubmitOnce';
import { usePermission } from '../../lib/userStore';
import { PERMS } from '../../lib/permissions';
import {
  TASK_ENTITY_TYPES, TASK_PRIORITIES, TASK_STATUSES,
  addTaskComment, changeTaskStatus, createTask, deleteTask, entityMeta, formatClock, formatDay, formatDue, formatStamp, getTask, listAssignees,
  priorityLabel, reassignTask, searchTaskEntities, statusMeta, updateTask,
} from '../../lib/tasksApi';
import './tasks.css';

const TITLE_MAX = 200;
const NOTES_MAX = 4000;
const COMMENT_MAX = 2000;

/**
 * The task drawer: a new task, or an existing one with its status, details,
 * comments and activity log.
 *
 *   <TaskDrawer taskId={12} onClose={…} onChanged={(what, task) => …} showToast={showToast} />
 *   <TaskDrawer preset={{ entity: { type: 'lead', id: 7, label: 'Asha' }, title: 'Follow up with Asha' }} … />
 *
 * `onChanged(what, task)` is called after every write; `what` is one of
 * created, updated, status, reassigned, comment, deleted.
 */
export default function TaskDrawer({ taskId = null, preset = null, onClose, onChanged, showToast }) {
  const navigate = useNavigate();
  const { can } = usePermission();
  const mayAssign = can(PERMS.TASKS_ASSIGN);
  const isNew = !taskId;

  const [task, setTask] = useState(null);
  const [loading, setLoading] = useState(!isNew);
  const [loadError, setLoadError] = useState('');
  const [assignees, setAssignees] = useState([]);
  const [form, setForm] = useState(() => blank(preset));
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [comment, setComment] = useState('');
  const [commenting, setCommenting] = useState(false);
  const submitOnce = useSubmitOnce();
  const commentOnce = useSubmitOnce();
  const statusOnce = useSubmitOnce();
  const asking = useRef(false); // a delete confirmation is open

  const notify = useCallback((type, title, message) => { if (showToast) showToast(type, title, message); }, [showToast]);

  useEffect(() => {
    if (isNew) return undefined;
    const controller = new AbortController();
    setLoading(true);
    setLoadError('');
    getTask(taskId, { signal: controller.signal })
      .then((data) => { setTask(data); setForm(fromTask(data)); })
      .catch((err) => { if (!controller.signal.aborted) setLoadError(apiError(err, 'Could not open the task.').message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [taskId, isNew]);

  // Who the task can be given to. Not needed when the task can only be one's own.
  useEffect(() => {
    if (!mayAssign) return undefined;
    const controller = new AbortController();
    listAssignees({ signal: controller.signal }).then(setAssignees).catch(() => {});
    return () => controller.abort();
  }, [mayAssign]);

  useEffect(() => {
    const onKey = (event) => { if (event.key === 'Escape' && !busy) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  const canEdit = isNew || !!task?.can?.edit;
  const canReassign = mayAssign && (isNew || !!task?.can?.reassign);
  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));

  const assigneeOptions = useMemo(() => assignees.map((a) => ({ value: a.id, label: a.me ? `${a.name} (me)` : a.name, meta: roleText(a.role) })), [assignees]);

  function validate() {
    const next = {};
    if (!form.title.trim()) next.title = 'Give the task a title.';
    if (form.dueTime && !form.dueDate) next.dueDate = 'Choose the day for this time.';
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  function body() {
    return {
      title: form.title.trim(),
      notes: form.notes.trim() || null,
      dueDate: form.dueDate || null,
      dueTime: form.dueDate && form.dueTime ? form.dueTime : null,
      priority: form.priority,
      entity: form.entity ? { type: form.entity.type, id: form.entity.id, ...(form.entity.type === 'order' ? { source: form.entity.source || 'online' } : {}) } : null,
    };
  }

  function submit(event) {
    event.preventDefault();
    if (busy || !canEdit && !canReassign) return;
    if (canEdit && !validate()) return;
    submitOnce(save);
  }

  async function save(idempotencyKey) {
    setBusy(true);
    setError('');
    try {
      if (isNew) {
        const created = await createTask({ ...body(), ...(mayAssign && form.assigneeId ? { assigneeId: form.assigneeId } : {}) }, { idempotencyKey });
        notify('success', 'Task Added', created.mine ? created.title : `${created.title} · given to ${created.assignee?.name || 'the assignee'}`);
        onChanged?.('created', created);
        onClose();
        return;
      }
      let saved = task;
      if (canEdit) saved = await updateTask(task.id, body(), { idempotencyKey });
      const moved = canReassign && form.assigneeId && form.assigneeId !== task.assignee?.id;
      if (moved) saved = await reassignTask(task.id, form.assigneeId, { idempotencyKey: `${idempotencyKey}-assignee` });
      if (saved?.reassigned) {
        notify('success', 'Task Reassigned', 'The task is no longer in your list.');
        onChanged?.('reassigned', saved);
        onClose();
        return;
      }
      setTask(saved);
      setForm(fromTask(saved));
      notify('success', moved ? 'Task Reassigned' : 'Task Saved', moved ? `Given to ${saved.assignee?.name || 'the new assignee'}.` : saved.title);
      onChanged?.(moved ? 'reassigned' : 'updated', saved);
    } catch (err) {
      const info = apiError(err, 'Could not save the task.');
      setErrors(apiFieldErrors(err));
      setError(info.message);
      throw err;
    } finally {
      setBusy(false);
    }
  }

  function setStatus(status) {
    if (!task || busy || status === task.status) return;
    statusOnce(async (idempotencyKey) => {
      setBusy(true);
      setError('');
      try {
        const saved = await changeTaskStatus(task.id, status, { idempotencyKey });
        setTask(saved);
        notify('success', `Marked ${statusMeta(status).label}`, saved.title);
        onChanged?.('status', saved);
      } catch (err) {
        setError(apiError(err, 'Could not change the status.').message);
        throw err;
      } finally {
        setBusy(false);
      }
    });
  }

  function sendComment() {
    const text = comment.trim();
    if (!text || commenting || !task) return;
    commentOnce(async (idempotencyKey) => {
      setCommenting(true);
      setError('');
      try {
        const saved = await addTaskComment(task.id, text, { idempotencyKey });
        setTask(saved);
        setComment('');
        onChanged?.('comment', saved);
      } catch (err) {
        setError(apiError(err, 'Could not add the comment.').message);
        throw err;
      } finally {
        setCommenting(false);
      }
    });
  }

  async function remove() {
    if (!task || busy || asking.current) return;
    asking.current = true;
    const yes = await confirmDialog({ title: 'Delete Task', message: `Delete "${task.title}"? It leaves everyone's list.`, confirmLabel: 'Delete', danger: true });
    asking.current = false;
    if (!yes) return;
    setBusy(true);
    setError('');
    try {
      await deleteTask(task.id);
      notify('success', 'Task Deleted', task.title);
      onChanged?.('deleted', task);
      onClose();
    } catch (err) {
      setError(apiError(err, 'Could not delete the task.').message);
      setBusy(false);
    }
  }

  function openEntity(entity) {
    if (!entity?.link || entity.missing) return;
    onClose();
    navigate(entity.link);
  }

  const title = isNew ? 'New Task' : 'Task';
  const dirty = isNew || (task && JSON.stringify(fromTask(task)) !== JSON.stringify(form));

  // Drawn on the body, so it also works when opened from inside another drawer.
  return createPortal(
    <div className="legacy-modal-backdrop is-drawer active tk-drawer" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
      <div className="legacy-modal-dialog" role="dialog" aria-modal="true" aria-label={title} data-testid="task-drawer">
        <div className="legacy-modal-header">
          <h3><Icon className="ti ti-check-box" /> {title}</h3>
          <button type="button" className="legacy-modal-close" onClick={onClose} disabled={busy} aria-label="Close"><Icon className="ti ti-close" /></button>
        </div>
        <form className="form-modal" onSubmit={submit} noValidate>
          <div className="legacy-modal-body">
            {loading ? <p className="tk-hint">Loading the task…</p> : null}
            {loadError ? <p className="tk-note is-error" role="alert"><Icon className="ti ti-alert" /> <span>{loadError}</span></p> : null}

            {task ? (
              <>
                <div className="tk-status-switch" role="group" aria-label="Status">
                  {TASK_STATUSES.map((s) => (
                    <button key={s.value} type="button" className={`legacy-btn ${task.status === s.value ? 'legacy-btn-primary is-on' : 'legacy-btn-default'}`} aria-pressed={task.status === s.value} disabled={busy || task.status === s.value} onClick={() => setStatus(s.value)} data-testid={`task-status-${s.value}`}>
                      <Icon className={s.icon} /> {s.label}
                    </button>
                  ))}
                </div>
                {!canEdit ? (
                  <div className="tk-summary">
                    <h4>{task.title}</h4>
                    {task.notes ? <p>{task.notes}</p> : null}
                    <div className="tk-summary-meta">
                      <span className={`tk-priority is-${task.priority}`}>{priorityLabel(task.priority)} priority</span>
                      {task.dueDate ? <span className={`tk-due ${task.overdue ? 'is-overdue' : task.dueToday ? 'is-today' : ''}`}><Icon className="ti ti-calendar" /> {task.overdue ? 'Overdue: ' : 'Due '}{formatDue(task)}</span> : <span className="tk-due">No due date</span>}
                      {task.entity ? <EntityChip entity={task.entity} onOpen={openEntity} /> : null}
                    </div>
                    <p className="tk-hint">Only {task.assignedBy?.name || 'whoever gave this task'} or a manager can change these details. You can change the status and comment.</p>
                  </div>
                ) : null}
                <div className="tk-who">
                  For <strong>{task.assignee?.name || 'Unknown'}</strong>
                  {task.assignedBy && task.assignedBy.id !== task.assignee?.id ? <> · given by <strong>{task.assignedBy.name || 'Unknown'}</strong></> : null}
                  {!task.assignedBy && task.source && task.source !== 'manual' ? <> · added automatically ({task.source})</> : null}
                  {task.completedAt ? <> · done {formatStamp(task.completedAt)}{task.completedBy?.name ? ` by ${task.completedBy.name}` : ''}</> : null}
                </div>
              </>
            ) : null}

            {(isNew || task) && canEdit ? (
              <>
                <label className="field-cell">
                  <div className={`float-field float-always ${errors.title ? 'has-error' : ''}`}>
                    <input type="text" className="float-control" autoFocus={isNew} maxLength={TITLE_MAX} value={form.title} onChange={(event) => set('title', event.target.value)} aria-label="Task title" data-testid="task-title" />
                    <span className="float-label">Title <span className="req">*</span></span>
                  </div>
                  {errors.title ? <span className="tk-field-error">{errors.title}</span> : null}
                </label>

                <label className="field-cell">
                  <div className="float-field float-always">
                    <textarea className="float-control" maxLength={NOTES_MAX} value={form.notes} onChange={(event) => set('notes', event.target.value)} aria-label="Notes" data-testid="task-notes" />
                    <span className="float-label">Notes</span>
                  </div>
                </label>

                <div className="tk-row is-three">
                  <label className="field-cell">
                    <div className={`float-field float-always ${errors.dueDate ? 'has-error' : ''}`}>
                      <DateInput type="date" className="float-control" value={form.dueDate} onChange={(event) => set('dueDate', event.target.value)} aria-label="Due date" data-testid="task-due-date" />
                      <span className="float-label">Due Date</span>
                    </div>
                    {errors.dueDate ? <span className="tk-field-error">{errors.dueDate}</span> : null}
                  </label>
                  <label className="field-cell">
                    <div className={`float-field float-always ${errors.dueTime ? 'has-error' : ''}`}>
                      <DateInput type="time" className="float-control" value={form.dueTime} onChange={(event) => set('dueTime', event.target.value)} aria-label="Due time" data-testid="task-due-time" />
                      <span className="float-label">Time (optional)</span>
                    </div>
                    {errors.dueTime ? <span className="tk-field-error">{errors.dueTime}</span> : null}
                  </label>
                  <div className="field-cell">
                    <div className="float-field float-always">
                      <Select className="float-control" value={form.priority} onChange={(event) => set('priority', event.target.value)} aria-label="Priority">
                        {TASK_PRIORITIES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
                      </Select>
                      <span className="float-label">Priority</span>
                    </div>
                  </div>
                </div>
              </>
            ) : null}

            {(isNew || task) && canReassign ? (
              <div className="field-cell">
                <div className={`float-field float-always ${errors.assigneeId ? 'has-error' : ''}`}>
                  <SelectDropdown
                    buttonClassName="float-control"
                    value={form.assigneeId}
                    onChange={(value) => set('assigneeId', value)}
                    options={assigneeOptions}
                    placeholder={isNew ? 'Me' : 'Choose a person'}
                    searchable
                    searchPlaceholder="Search staff…"
                    panelZIndex={10050}
                    ariaLabel="Assignee"
                  />
                  <span className="float-label">{isNew ? 'Give To' : 'Assignee'}</span>
                </div>
                {errors.assigneeId ? <span className="tk-field-error">{errors.assigneeId}</span> : <span className="tk-hint">{isNew ? 'Leave it empty to keep the task for yourself.' : 'Choose someone else and save to pass the task on.'}</span>}
              </div>
            ) : null}

            {(isNew || task) && canEdit ? (
              <EntityPicker value={form.entity} onChange={(entity) => set('entity', entity)} onOpen={isNew ? null : openEntity} linked={task?.entity} error={errors.entity || errors['entity.id'] || errors['entity.type']} />
            ) : null}

            {error ? <p className="tk-note is-error" role="alert"><Icon className="ti ti-alert" /> <span>{error}</span></p> : null}

            {task ? (
              <>
                <h4 className="asset-form-section-title"><Icon className="ti ti-comment" /> Comments and Activity</h4>
                <ul className="tk-events" data-testid="task-events">
                  {(task.events || []).map((e) => <EventRow key={e.id} event={e} />)}
                </ul>
                <div className="tk-comment-box">
                  <div className="float-field float-always">
                    <textarea
                      className="float-control"
                      maxLength={COMMENT_MAX}
                      value={comment}
                      onChange={(event) => setComment(event.target.value)}
                      onKeyDown={(event) => { if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) { event.preventDefault(); sendComment(); } }}
                      aria-label="Comment"
                      data-testid="task-comment"
                    />
                    <span className="float-label">Add a Comment</span>
                  </div>
                  <button type="button" className="legacy-btn legacy-btn-default" onClick={sendComment} disabled={commenting || !comment.trim()} data-testid="task-comment-send"><Icon className="ti ti-comment" /> {commenting ? 'Adding…' : 'Comment'}</button>
                </div>
              </>
            ) : null}
          </div>
          <div className="legacy-modal-footer">
            {task?.can?.delete ? <button type="button" className="legacy-btn legacy-btn-danger tk-footer-left" onClick={remove} disabled={busy} data-testid="task-delete"><Icon className="ti ti-trash" /> Delete</button> : null}
            <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={busy}>{isNew || dirty ? 'Cancel' : 'Close'}</button>
            {(isNew || task) && (canEdit || canReassign) ? (
              <button type="submit" className="legacy-btn legacy-btn-success" disabled={busy || !dirty} data-testid="task-save"><Icon className="ti ti-check" /> {busy ? 'Saving…' : isNew ? 'Add Task' : 'Save'}</button>
            ) : null}
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}

function blank(preset) {
  return {
    title: preset?.title || '',
    notes: preset?.notes || '',
    assigneeId: preset?.assigneeId || '',
    dueDate: preset?.dueDate || '',
    dueTime: preset?.dueTime || '',
    priority: preset?.priority || 'normal',
    entity: preset?.entity ? { type: preset.entity.type, id: Number(preset.entity.id), source: preset.entity.source || null, label: preset.entity.label || '' } : null,
  };
}

function fromTask(task) {
  return {
    title: task.title || '',
    notes: task.notes || '',
    assigneeId: task.assignee?.id || '',
    dueDate: task.dueDate || '',
    dueTime: task.dueTime ? String(task.dueTime).slice(0, 5) : '',
    priority: task.priority || 'normal',
    entity: task.entity ? { type: task.entity.type, id: Number(task.entity.id), source: task.entity.source || null, label: task.entity.label || '' } : null,
  };
}

function roleText(role) {
  return String(role || '').toLowerCase().split('_').map((w) => (w ? w[0].toUpperCase() + w.slice(1) : '')).join(' ');
}

export function EntityChip({ entity, onOpen }) {
  const meta = entityMeta(entity.type);
  if (entity.missing || !onOpen) {
    return <span className={`tk-entity ${entity.missing ? 'is-missing' : ''}`} title={entity.missing ? 'This no longer exists.' : meta?.label}><Icon className={meta?.icon || 'ti ti-link'} /> <span>{entity.label}</span></span>;
  }
  return (
    <button type="button" className="tk-entity" title={`Open this ${String(meta?.label || 'item').toLowerCase()}`} onClick={(event) => { event.stopPropagation(); onOpen(entity); }}>
      <Icon className={meta?.icon || 'ti ti-link'} /> <span>{entity.label}</span>
    </button>
  );
}

// The one thing the task is about: choose the kind, search, pick a result.
function EntityPicker({ value, onChange, onOpen, linked, error }) {
  const [type, setType] = useState(value?.type || 'student');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState(null); // null: not searched yet
  const [searching, setSearching] = useState(false);
  const [failed, setFailed] = useState('');
  const seq = useRef(0);

  useEffect(() => {
    const q = query.trim();
    if (value || q.length < 2) { setResults(null); setSearching(false); setFailed(''); return undefined; }
    const controller = new AbortController();
    const mine = ++seq.current;
    setSearching(true);
    const timer = window.setTimeout(() => {
      searchTaskEntities(type, q, { signal: controller.signal })
        .then((rows) => { if (seq.current === mine) { setResults(rows); setFailed(''); } })
        .catch((err) => {
          if (controller.signal.aborted || seq.current !== mine) return;
          setResults([]);
          setFailed(err?.response?.status === 403 ? `You do not have access to search ${plural(type)}.` : apiError(err, 'The search failed.').message);
        })
        .finally(() => { if (seq.current === mine) setSearching(false); });
    }, 280);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [type, query, value]);

  const meta = entityMeta(value?.type);
  // The link the task already has can be opened; a newly picked one cannot yet.
  const openable = linked && value && linked.type === value.type && Number(linked.id) === Number(value.id) && !linked.missing ? linked : null;

  return (
    <div className="tk-picker">
      <h4 className="asset-form-section-title"><Icon className="ti ti-link" /> About (optional)</h4>
      {value ? (
        <div className="tk-picker-chosen" data-testid="task-entity-chosen">
          <div>
            <strong><Icon className={meta?.icon || 'ti ti-link'} /> {value.label}</strong>
            <small>{meta?.label}</small>
          </div>
          <span style={{ display: 'inline-flex', gap: 14 }}>
            {openable && onOpen ? <button type="button" className="tk-link-btn" onClick={() => onOpen(openable)}>Open</button> : null}
            <button type="button" className="tk-link-btn is-danger" onClick={() => { onChange(null); setQuery(''); }} data-testid="task-entity-remove">Remove</button>
          </span>
        </div>
      ) : (
        <>
          <div className="tk-picker-row">
            <div className="float-field float-always">
              <Select className="float-control" value={type} onChange={(event) => { setType(event.target.value); setResults(null); }} aria-label="Kind of link">
                {TASK_ENTITY_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
              </Select>
              <span className="float-label">Link To</span>
            </div>
            <div className="float-field float-always">
              <input type="search" className="float-control" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={`Search ${plural(type)} by name or number`} aria-label="Search" data-testid="task-entity-search" />
              <span className="float-label">Search</span>
            </div>
          </div>
          {failed ? <div className="tk-picker-empty">{failed}</div> : null}
          {!failed && searching && !results ? <div className="tk-picker-empty">Searching…</div> : null}
          {!failed && results && results.length === 0 ? <div className="tk-picker-empty">Nothing matches "{query.trim()}".</div> : null}
          {results && results.length > 0 ? (
            <div className="tk-picker-results" data-testid="task-entity-results">
              {results.map((r) => (
                <button key={`${r.type}:${r.source || ''}:${r.id}`} type="button" className="tk-picker-option" onClick={() => { onChange(r); setQuery(''); setResults(null); }}>
                  <strong>{r.label}</strong>
                  {r.hint ? <small>{r.hint}</small> : null}
                </button>
              ))}
            </div>
          ) : null}
        </>
      )}
      {error ? <span className="tk-field-error">{error}</span> : null}
    </div>
  );
}

function plural(type) {
  return { student: 'students', lead: 'leads', order: 'orders', ticket: 'support tickets' }[type] || 'items';
}

function EventRow({ event }) {
  const when = formatStamp(event.at);
  if (event.type === 'comment') {
    return (
      <li className={`tk-event is-comment ${event.mine ? 'is-mine' : ''}`}>
        <span className="tk-event-dot"><Icon className="ti ti-comment" /></span>
        <div className="tk-event-body">
          <div className="tk-event-head"><strong>{event.mine ? 'You' : event.byName || 'Someone'}</strong><span>{when}</span></div>
          {event.text}
        </div>
      </li>
    );
  }
  const who = <strong>{event.mine ? 'You' : event.byName || 'The system'}</strong>;
  let text;
  let icon = 'ti ti-pencil';
  if (event.type === 'created') { icon = 'ti ti-plus'; text = <>{who} added the task{event.to ? <> for <strong>{event.to}</strong></> : null}.</>; }
  else if (event.type === 'status') { icon = 'ti ti-flag'; text = <>{who} moved it from {statusMeta(event.from).label} to <strong>{statusMeta(event.to).label}</strong>.</>; }
  else if (event.type === 'reassign') { icon = 'ti ti-share'; text = <>{who} passed it from {event.from || 'nobody'} to <strong>{event.to}</strong>.</>; }
  else {
    const shown = event.text === 'Due time' ? formatClock(event.to) : event.text === 'Due date' ? formatDay(event.to) : event.text === 'Priority' ? priorityLabel(event.to) : event.to;
    text = <>{who} changed {String(event.text || 'the task').toLowerCase()}{event.to ? <> to <strong>{shown || event.to}</strong></> : event.from ? ' (cleared)' : ''}.</>;
  }
  return (
    <li className="tk-event">
      <span className="tk-event-dot"><Icon className={icon} /></span>
      <div>{text}<time>{when}</time></div>
    </li>
  );
}
