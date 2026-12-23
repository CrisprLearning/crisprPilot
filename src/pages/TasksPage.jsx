import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useSearchParams } from 'react-router-dom';
import FilterDropdown from '../components/FilterDropdown';
import HeaderActions from '../components/HeaderActions';
import Icon from '../components/Icon';
import SearchBar from '../components/SearchBar';
import MoreFilters, { FilterField } from '../components/MoreFilters';
import TaskDrawer, { EntityChip } from '../components/tasks/TaskDrawer';
import ChecklistTemplatesDrawer from '../components/tasks/ChecklistTemplatesDrawer';
import { apiError, newIdempotencyKey } from '../lib/api';
import { usePermission } from '../lib/userStore';
import { PERMS } from '../lib/permissions';
import {
  TASK_ENTITY_TYPES, TASK_PRIORITIES, TASK_STATUSES,
  changeTaskStatus, createTask, formatDue, isPending, listAssignees, listTasks, priorityLabel, statusMeta,
} from '../lib/tasksApi';
import './OrdersPage.css';
import '../components/RefundPanels.css';
import './TasksPage.css';
import { useToast } from '../lib/toast';

// Tools → Tasks. A person's own tasks, the ones they gave to others, and (with
// tasks.manage) everyone's, as a board by status or as a list. See
// crispr-api docs/TASKS_API.md.
const DUE_OPTIONS = [
  { value: '', label: 'Any Due Date' },
  { value: 'overdue', label: 'Overdue' },
  { value: 'today', label: 'Due Today' },
  { value: 'week', label: 'Due This Week' },
  { value: 'none', label: 'No Due Date' },
];
const PRIORITY_OPTIONS = [{ value: '', label: 'Any Priority' }, ...TASK_PRIORITIES];
const ENTITY_OPTIONS = [{ value: '', label: 'Any Link' }, ...TASK_ENTITY_TYPES.map((t) => ({ value: t.value, label: `Linked to: ${t.label}` }))];
const STATUS_OPTIONS = [
  { value: 'pending', label: 'Open and In Progress' },
  { value: '', label: 'Every Status' },
  ...TASK_STATUSES.map((s) => ({ value: s.value, label: s.label })),
];
const BOARD_LIMIT = 100;
const PAGE_SIZE = 25;
const VIEW_KEY = 'crisprPilotTasksView';

function getPageNumbers(current, total) {
  const pages = [];
  for (let n = Math.max(1, current - 2); n <= Math.min(total, current + 2); n += 1) pages.push(n);
  return pages;
}

export default function TasksPage() {
  const showToast = useToast();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { can } = usePermission();
  const canManage = can(PERMS.TASKS_MANAGE);
  const canAssign = can(PERMS.TASKS_ASSIGN);

  const tabs = useMemo(() => [
    { value: 'mine', label: 'My Tasks' },
    { value: 'assigned', label: 'Assigned by Me' },
    ...(canManage ? [{ value: 'all', label: 'Everyone' }] : []),
  ], [canManage]);

  const [scope, setScope] = useState('mine');
  const [view, setView] = useState(() => (window.localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'board'));
  const [searchInput, setSearchInput] = useState('');
  const [query, setQuery] = useState('');
  const [assigneeId, setAssigneeId] = useState('');
  const [due, setDue] = useState('');
  const [priority, setPriority] = useState('');
  const [entityType, setEntityType] = useState('');
  const [status, setStatus] = useState('pending'); // list view only
  const [page, setPage] = useState(1);

  const [rows, setRows] = useState([]);
  const [meta, setMeta] = useState({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [assignees, setAssignees] = useState([]);
  const [drawer, setDrawer] = useState(null); // { taskId } | { preset }
  const [checklistOpen, setChecklistOpen] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);
  const [dragOver, setDragOver] = useState('');
  const [movingIds, setMovingIds] = useState(() => new Set());
  const headerActionsRef = useRef(null);

  const reload = useCallback(() => setReloadKey((n) => n + 1), []);

  useEffect(() => {
    const timer = window.setTimeout(() => { setQuery(searchInput.trim()); setPage(1); }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => { window.localStorage.setItem(VIEW_KEY, view); }, [view]);

  // ?task=12 opens that task (links from other screens and from messages).
  const linkedTask = searchParams.get('task');
  useEffect(() => {
    if (!linkedTask || !/^\d+$/.test(linkedTask)) return;
    setDrawer({ taskId: Number(linkedTask) });
    setSearchParams((sp) => { const next = new URLSearchParams(sp); next.delete('task'); return next; }, { replace: true });
  }, [linkedTask, setSearchParams]);

  useEffect(() => {
    const controller = new AbortController();
    listAssignees({ signal: controller.signal }).then(setAssignees).catch(() => {});
    return () => controller.abort();
  }, []);

  const board = view === 'board';
  const showAssignee = scope !== 'mine';

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadError('');
    const statuses = board || status === '' ? [] : status === 'pending' ? ['open', 'in_progress'] : [status];
    listTasks({
      scope, status: statuses, assigneeId: showAssignee ? assigneeId : '', due, priority, entityType, q: query,
      board, page: board ? 1 : page, perPage: board ? BOARD_LIMIT : PAGE_SIZE,
    }, { signal: controller.signal })
      .then((data) => { setRows(data.rows); setMeta(data.meta); })
      .catch((err) => { if (!controller.signal.aborted) { setRows([]); setLoadError(apiError(err, 'Could not load the tasks.').message); } })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [scope, board, status, assigneeId, showAssignee, due, priority, entityType, query, page, reloadKey]);

  const today = meta.today || '';
  const total = Number(meta.total) || 0;
  const totalPages = Math.max(1, Number(meta.last_page ?? meta.lastPage ?? meta.totalPages) || Math.ceil(total / PAGE_SIZE) || 1);
  const counts = meta.counts || {};
  const hasFilters = Boolean(assigneeId || due || priority || entityType);

  const assigneeOptions = useMemo(() => [
    { value: '', label: 'Any Assignee' },
    ...assignees.map((a) => ({ value: a.id, label: a.me ? `${a.name} (me)` : a.name })),
  ], [assignees]);

  function clearFilters() {
    setAssigneeId(''); setDue(''); setPriority(''); setEntityType(''); setPage(1);
  }

  function changeScope(next) {
    setScope(next); setPage(1); setAssigneeId('');
  }

  function onQuickAdded(task) {
    showToast('success', 'Task Added', task.title);
    if (scope !== 'mine') changeScope('mine');
    reload();
  }

  async function move(task, nextStatus) {
    if (!task || task.status === nextStatus || movingIds.has(task.id)) return;
    setMovingIds((current) => new Set(current).add(task.id));
    // Move the card at once; the reload puts the server's answer in place.
    setRows((current) => current.map((r) => (r.id === task.id ? { ...r, status: nextStatus } : r)));
    try {
      await changeTaskStatus(task.id, nextStatus, { idempotencyKey: newIdempotencyKey() });
      showToast('success', `Marked ${statusMeta(nextStatus).label}`, task.title);
    } catch (err) {
      showToast('error', 'Could Not Move', apiError(err, 'Could not change the status.').message);
    } finally {
      setMovingIds((current) => { const next = new Set(current); next.delete(task.id); return next; });
      reload();
    }
  }

  function onDrop(event, nextStatus) {
    event.preventDefault();
    setDragOver('');
    const id = Number(event.dataTransfer.getData('text/plain'));
    move(rows.find((r) => r.id === id), nextStatus);
  }

  const openEntity = (entity) => { if (entity?.link && !entity.missing) navigate(entity.link); };

  // The header's actions, in the shared menu (a single plain button for those who cannot manage the checklist).
  const headerActions = [
    { key: 'new', icon: 'ti-plus', label: 'New Task', testId: 'tasks-new', onSelect: () => setDrawer({ preset: {} }) },
    canManage && { key: 'checklist', icon: 'ti-list-check', label: 'Daily Checklist', note: 'Items that come back every day in My Day', testId: 'tasks-checklist', onSelect: () => setChecklistOpen(true) },
  ].filter(Boolean);
  // HeaderActions draws its own buttons: keep their test ids on them.
  useEffect(() => {
    headerActionsRef.current?.querySelectorAll('.ha-item, .ha-single').forEach((node, index) => {
      if (headerActions[index]?.testId) node.setAttribute('data-testid', headerActions[index].testId);
    });
  });

  return (
    <section className="orders-page refunds-page commerce-reports-page tasks-page data-table-page">

      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="ti ti-check-box" /></span>
          <div>
            <h2>Tasks</h2>
            <p>Follow-ups and to-dos for you and your team. Today's list is also on Home, under My Day.</p>
          </div>
        </div>
        <div className="tasks-header-actions" ref={headerActionsRef}>
          <HeaderActions actions={headerActions} />
        </div>
      </div>

      <div className="section-tabs-row tasks-tabs-row">
        <div className="section-tabs" role="tablist" aria-label="Whose tasks">
          {tabs.map((tab) => (
            <button key={tab.value} type="button" role="tab" aria-selected={scope === tab.value} onClick={() => changeScope(tab.value)} data-testid={`tasks-tab-${tab.value}`}>
              {tab.label}
            </button>
          ))}
        </div>
        <div className="tasks-tabs-side">
          <div className="crp-seg crp-seg-small" role="group" aria-label="View">
            <button type="button" className={board ? 'active' : ''} aria-pressed={board} onClick={() => setView('board')} data-testid="tasks-view-board"><Icon className="ti ti-layout-column2" /> Board</button>
            <button type="button" className={!board ? 'active' : ''} aria-pressed={!board} onClick={() => { setView('list'); setPage(1); }} data-testid="tasks-view-list"><Icon className="ti ti-view-list" /> List</button>
          </div>
          <button type="button" className="legacy-btn legacy-btn-primary" aria-haspopup="dialog" onClick={() => setQuickOpen(true)} data-testid="tasks-quick-open"><Icon className="ti ti-plus" /> Quick Add</button>
        </div>
      </div>

      <div className="filter-bar payments-filter-bar">
        <SearchBar value={searchInput} onChange={setSearchInput} placeholder="Search tasks by title or notes…" maxLength={80} aria-label="Search tasks" />
        {!board ? <FilterDropdown label="Open and In Progress" value={status} options={STATUS_OPTIONS} onChange={(value) => { setStatus(value); setPage(1); }} ariaLabel="Status" /> : null}
        {showAssignee ? <FilterDropdown label="Any Assignee" value={assigneeId} options={assigneeOptions} maxHeight="280px" onChange={(value) => { setAssigneeId(value); setPage(1); }} ariaLabel="Assignee" /> : null}
        <FilterDropdown label="Any Due Date" value={due} options={DUE_OPTIONS} onChange={(value) => { setDue(value); setPage(1); }} ariaLabel="Due" />
        <MoreFilters active={[priority, entityType]} onClear={clearFilters}>
          <FilterField label="Priority">
            <FilterDropdown label="Any Priority" value={priority} options={PRIORITY_OPTIONS} onChange={(value) => { setPriority(value); setPage(1); }} ariaLabel="Priority" />
          </FilterField>
          <FilterField label="Linked to">
            <FilterDropdown label="Any Link" value={entityType} options={ENTITY_OPTIONS} onChange={(value) => { setEntityType(value); setPage(1); }} ariaLabel="Linked to" />
          </FilterField>
        </MoreFilters>
        {hasFilters ? <button type="button" className="filter-clear-btn" onClick={clearFilters}><Icon className="ti ti-close" /> Clear</button> : null}
      </div>

      {loadError ? (
        <div className="empty-state" role="alert">
          <Icon className="ti ti-alert" />
          <h4>Could not load the tasks</h4>
          <p>{loadError}</p>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={reload}><Icon className="ti ti-reload" /> Retry</button>
        </div>
      ) : board ? (
        <>
          <div className={`tasks-board ${loading ? 'is-loading' : ''}`} data-testid="tasks-board">
            {TASK_STATUSES.map((column) => {
              const cards = rows.filter((r) => r.status === column.value);
              return (
                <div
                  key={column.value}
                  className={`tasks-column ${dragOver === column.value ? 'is-over' : ''}`}
                  onDragEnter={(event) => { event.preventDefault(); setDragOver(column.value); }}
                  onDragOver={(event) => { event.preventDefault(); if (dragOver !== column.value) setDragOver(column.value); }}
                  onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setDragOver(''); }}
                  onDrop={(event) => onDrop(event, column.value)}
                  data-testid={`tasks-column-${column.value}`}
                >
                  <div className="tasks-column-head">
                    <span className={`rf-pill tk-status is-${column.tone}`}><Icon className={column.icon} /> {column.label}</span>
                    <span className="tasks-column-count">{counts[column.value] ?? cards.length}</span>
                  </div>
                  <div className="tasks-column-body">
                    {cards.map((task) => (
                      <TaskCard key={task.id} task={task} today={today} showAssignee={showAssignee} busy={movingIds.has(task.id)} onOpen={() => setDrawer({ taskId: task.id })} onOpenEntity={openEntity} onMove={move} />
                    ))}
                    {!loading && cards.length === 0 ? <p className="tasks-column-empty">{column.value === 'open' && !hasFilters && !query && scope === 'mine' ? 'Nothing open. Use Quick Add to add a task.' : 'Nothing here.'}</p> : null}
                  </div>
                </div>
              );
            })}
          </div>
          <p className="tasks-foot-note">
            Drag a card to another column to change its status. Done and cancelled tasks leave the board after {meta.boardClosedDays || 14} days; the list view keeps them.
            {total > rows.length ? ` Showing the first ${rows.length} of ${total}; use the filters or the list view to see the rest.` : ''}
          </p>
        </>
      ) : (
        <div className="students-table-container">
          <table className={`students-table tasks-table ${loading ? 'thead-loading' : ''}`} data-testid="tasks-table">
            <thead>
              <tr>
                <th style={{ width: 44 }} aria-label="Done" />
                <th>Task</th>
                {showAssignee ? <th>Assignee</th> : null}
                <th>Due</th>
                <th>Priority</th>
                <th>Status</th>
                <th>About</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((task) => (
                <tr key={task.id} className={`tasks-row ${task.overdue ? 'is-overdue' : ''} ${isPending(task.status) ? '' : 'is-closed'}`} onClick={() => setDrawer({ taskId: task.id })} data-testid={`tasks-row-${task.id}`}>
                  <td onClick={(event) => event.stopPropagation()}>
                    <button
                      type="button"
                      className={`tk-tick ${task.status === 'done' ? 'is-on' : ''}`}
                      role="checkbox"
                      aria-checked={task.status === 'done'}
                      aria-label={`${task.status === 'done' ? 'Reopen' : 'Mark done'}: ${task.title}`}
                      disabled={movingIds.has(task.id) || task.status === 'cancelled'}
                      onClick={() => move(task, task.status === 'done' ? 'open' : 'done')}
                    >
                      <Icon className="ti ti-check" />
                    </button>
                  </td>
                  <td>
                    <div className="tasks-title-cell">
                      <strong>{task.title}</strong>
                      <small>{rowHint(task, scope)}</small>
                    </div>
                  </td>
                  {showAssignee ? <td><span className="tasks-assignee" title={task.assignee?.name || undefined}>{task.assignee?.name || 'Unknown'}</span></td> : null}
                  <td>{task.dueDate ? <span className={`tk-due ${task.overdue ? 'is-overdue' : task.dueToday ? 'is-today' : ''}`}>{task.overdue ? <Icon className="ti ti-alert" /> : null}{formatDue(task, today)}</span> : <span className="tk-due">None</span>}</td>
                  <td><span className={`tk-priority is-${task.priority}`}>{priorityLabel(task.priority)}</span></td>
                  <td><span className={`rf-pill tk-status is-${statusMeta(task.status).tone}`}>{statusMeta(task.status).label}</span></td>
                  <td>{task.entity ? <EntityChip entity={task.entity} onOpen={openEntity} /> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!loading && rows.length === 0 ? (
            <div className="empty-state">
              <Icon className="ti ti-check-box" />
              <h4>No tasks</h4>
              <p>{hasFilters || query || status !== 'pending' ? 'No tasks match the search or filters.' : scope === 'assigned' ? 'You have not given anyone a task that is still open.' : 'Nothing is open. Add a task above.'}</p>
            </div>
          ) : null}
          {total > 0 ? (
            <div className="pagination-container">
              <div className="pagination-info">Showing {(page - 1) * PAGE_SIZE + 1} to {Math.min(page * PAGE_SIZE, total)} of {total} tasks</div>
              <div className="pagination-controls">
                <button type="button" className="pagination-btn" disabled={page === 1} onClick={() => setPage((c) => Math.max(1, c - 1))}><Icon className="ti ti-angle-left" /> Previous</button>
                {getPageNumbers(page, totalPages).map((n) => <button key={n} type="button" className={`pagination-btn ${page === n ? 'active' : ''}`} onClick={() => setPage(n)}>{n}</button>)}
                <button type="button" className="pagination-btn" disabled={page >= totalPages} onClick={() => setPage((c) => Math.min(totalPages, c + 1))}>Next <Icon className="ti ti-angle-right" /></button>
              </div>
            </div>
          ) : null}
        </div>
      )}

      {drawer ? (
        <TaskDrawer
          key={drawer.taskId || 'new'}
          taskId={drawer.taskId || null}
          preset={drawer.preset || null}
          showToast={showToast}
          onClose={() => setDrawer(null)}
          onChanged={(what, task) => {
            // A task made for someone else is under "Assigned by Me".
            if (what === 'created' && task && !task.mine && scope === 'mine' && canAssign) changeScope('assigned');
            reload();
          }}
        />
      ) : null}
      {quickOpen ? <QuickAdd onAdded={onQuickAdded} onClose={() => setQuickOpen(false)} /> : null}
      {checklistOpen ? <ChecklistTemplatesDrawer showToast={showToast} onClose={() => setChecklistOpen(false)} /> : null}
    </section>
  );
}

// Quick Add: one slim line over the page. Type a task for yourself and press
// Enter; it closes once the task is added, and on Escape or a press outside.
function QuickAdd({ onAdded, onClose }) {
  const [title, setTitle] = useState('');
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState('');
  const keyRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    const opener = document.activeElement;
    inputRef.current?.focus();
    return () => opener?.focus?.({ preventScroll: true });
  }, []);

  async function submit(event) {
    event.preventDefault();
    const text = title.trim();
    if (!text || adding) return;
    setAdding(true);
    setError('');
    if (!keyRef.current) keyRef.current = newIdempotencyKey();
    try {
      const created = await createTask({ title: text }, { idempotencyKey: keyRef.current });
      onAdded(created);
      onClose();
    } catch (err) {
      const info = apiError(err, 'Could not add the task.');
      if (info.status > 0 && info.status < 500) keyRef.current = null;
      setError(info.message);
      setAdding(false);
      inputRef.current?.focus();
    }
  }

  const dismiss = () => { if (!adding) onClose(); };

  return createPortal(
    <div
      className="tasks-quick-overlay"
      onMouseDown={(event) => { if (event.target === event.currentTarget) dismiss(); }}
      onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); dismiss(); } }}
    >
      <form className="tasks-quick" role="dialog" aria-modal="true" aria-label="Quick add a task" aria-busy={adding} onSubmit={submit}>
        <div className="tasks-quick-line">
          <Icon className={adding ? 'ti ti-reload tasks-quick-spin' : 'ti ti-plus'} />
          <input
            ref={inputRef}
            type="text"
            value={title}
            maxLength={200}
            readOnly={adding}
            autoComplete="off"
            placeholder="Type a task and press Enter"
            aria-label="Task"
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? 'tasks-quick-error' : undefined}
            onKeyDown={(event) => { if (event.key === 'Tab') event.preventDefault(); }}
            onChange={(event) => { setTitle(event.target.value); setError(''); keyRef.current = null; }}
            data-testid="tasks-quick-input"
          />
        </div>
        {error ? <p id="tasks-quick-error" className="tasks-quick-error" role="alert">{error}</p> : null}
      </form>
    </div>,
    document.body,
  );
}

// The small line under a task's title in the list: where it came from, and its comments.
function rowHint(task, scope) {
  const parts = [];
  if (scope === 'mine') {
    if (task.assignedBy && task.assignedBy.id !== task.assignee?.id) parts.push(`From ${task.assignedBy.name || 'someone'}`);
    else if (!task.assignedBy && task.source !== 'manual') parts.push(`Added automatically (${task.source})`);
  }
  if (task.commentCount > 0) parts.push(`${task.commentCount} comment${task.commentCount === 1 ? '' : 's'}`);
  return parts.join(' · ');
}

function TaskCard({ task, today, showAssignee, busy, onOpen, onOpenEntity, onMove }) {
  const pending = isPending(task.status);
  return (
    <div
      className={`tasks-card ${task.overdue ? 'is-overdue' : ''} ${pending ? '' : 'is-closed'} ${busy ? 'is-busy' : ''}`}
      draggable={!busy}
      onDragStart={(event) => { event.dataTransfer.setData('text/plain', String(task.id)); event.dataTransfer.effectAllowed = 'move'; }}
      onClick={onOpen}
      onKeyDown={(event) => { if (event.key === 'Enter') onOpen(); }}
      role="button"
      tabIndex={0}
      data-testid={`tasks-card-${task.id}`}
    >
      <div className="tasks-card-top">
        <strong>{task.title}</strong>
        {pending ? (
          <button type="button" className="tk-tick" aria-label={`Mark done: ${task.title}`} title="Mark done" disabled={busy} onClick={(event) => { event.stopPropagation(); onMove(task, 'done'); }}>
            <Icon className="ti ti-check" />
          </button>
        ) : null}
      </div>
      {task.entity ? <div><EntityChip entity={task.entity} onOpen={onOpenEntity} /></div> : null}
      <div className="tasks-card-meta">
        {task.dueDate ? (
          <span className={`tk-due ${task.overdue ? 'is-overdue' : task.dueToday ? 'is-today' : ''}`}><Icon className={task.overdue ? 'ti ti-alert' : 'ti ti-calendar'} /> {task.overdue ? 'Overdue: ' : ''}{formatDue(task, today)}</span>
        ) : <span className="tk-due">No due date</span>}
        <span className={`tk-priority is-${task.priority}`}>{priorityLabel(task.priority)}</span>
        {task.commentCount > 0 ? <span className="tk-due"><Icon className="ti ti-comment" /> {task.commentCount}</span> : null}
      </div>
      {showAssignee || (task.assignedBy && task.assignedBy.id !== task.assignee?.id) || (!task.assignedBy && task.source !== 'manual') ? (
        <div className="tasks-card-who">
          {showAssignee ? <>For <b>{task.assignee?.name || 'Unknown'}</b></> : null}
          {!showAssignee && task.assignedBy && task.assignedBy.id !== task.assignee?.id ? <>From <b>{task.assignedBy.name || 'someone'}</b></> : null}
          {!showAssignee && !task.assignedBy && task.source !== 'manual' ? <>Added automatically ({task.source})</> : null}
        </div>
      ) : null}
    </div>
  );
}
