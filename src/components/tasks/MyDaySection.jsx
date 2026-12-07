import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Icon from '../Icon';
import TaskDrawer from './TaskDrawer';
import { apiError, newIdempotencyKey } from '../../lib/api';
import { changeTaskStatus, createTask, formatDue, getMyDay, priorityLabel, tickChecklistItem } from '../../lib/tasksApi';
import './tasks.css';

// "My Day" on Home: what needs the signed-in person today.
//
// One list from GET /admin/tasks/my-day: their tasks due today or overdue,
// today's checklist, and things that are theirs elsewhere in the console
// (leads to call, open support tickets, refunds and payouts waiting for their
// approval). Tasks and checklist items are ticked off here. The others are
// links: they leave the list by themselves once the work is done on their own
// page.
const GROUPS = [
  { key: 'overdue', label: 'Overdue' },
  { key: 'today', label: 'Today' },
  { key: 'leads', label: 'Leads to Follow Up' },
  { key: 'tickets', label: 'Support Tickets' },
  { key: 'approvals', label: 'Waiting for Your Approval' },
  { key: 'checklist', label: 'Daily Checklist' },
];

const KIND_ICONS = { lead: 'ti ti-headphone-alt', ticket: 'ti ti-comments', refund: 'ti ti-receipt', payout: 'ti ti-wallet' };
// Home's pastel icon tiles (LandingPage.css), one tone per kind of row.
const KIND_TONES = { lead: 'mint', ticket: 'peach', refund: 'amber', payout: 'violet' };
const REFRESH_MS = 60 * 1000;

export default function MyDaySection({ showToast }) {
  const navigate = useNavigate();
  const [day, setDay] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [pendingKeys, setPendingKeys] = useState(() => new Set());
  const [drawer, setDrawer] = useState(null); // { taskId } | { preset }
  const [quick, setQuick] = useState('');
  const [adding, setAdding] = useState(false);
  const quickKey = useRef(null);
  const alive = useRef(true);

  const notify = useCallback((type, title, message) => { if (showToast) showToast(type, title, message); }, [showToast]);

  // `fresh` is for after a write here. Otherwise a load already on its way is
  // enough (looking at the tab again fires two events at once).
  const inFlight = useRef(null);
  const load = useCallback((fresh = false) => {
    if (inFlight.current && !fresh) return inFlight.current;
    const request = getMyDay()
      .then((data) => { if (alive.current && inFlight.current === request) { setDay(data); setError(''); } })
      .catch((err) => { if (alive.current && inFlight.current === request) setError(apiError(err, 'Could not load your day.').message); })
      .finally(() => {
        if (inFlight.current === request) inFlight.current = null;
        if (alive.current) setLoading(false);
      });
    inFlight.current = request;
    return request;
  }, []);

  // Loaded when Home opens, each minute, and when the tab is looked at again,
  // so a lead given to this person a moment ago is there without a reload.
  useEffect(() => {
    alive.current = true;
    load();
    const timer = window.setInterval(() => { if (!document.hidden) load(); }, REFRESH_MS);
    const onVisible = () => { if (!document.hidden) load(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      alive.current = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [load]);

  const groups = useMemo(() => {
    const items = Array.isArray(day?.items) ? day.items : [];
    return GROUPS.map((g) => ({ ...g, items: items.filter((i) => i.group === g.key) })).filter((g) => g.items.length > 0);
  }, [day]);

  async function tick(item) {
    if (pendingKeys.has(item.key)) return;
    const done = !item.done;
    setPendingKeys((cur) => new Set(cur).add(item.key));
    // Show the tick at once; the reload below puts the server's answer in place.
    setDay((cur) => (cur ? { ...cur, items: cur.items.map((i) => (i.key === item.key ? { ...i, done } : i)) } : cur));
    try {
      if (item.kind === 'checklist') await tickChecklistItem(item.checklistItemId, done, { idempotencyKey: newIdempotencyKey() });
      else await changeTaskStatus(item.task.id, done ? 'done' : 'open', { idempotencyKey: newIdempotencyKey() });
    } catch (err) {
      notify('error', 'Could Not Save', apiError(err, 'The tick was not saved.').message);
    } finally {
      await load(true);
      if (alive.current) setPendingKeys((cur) => { const next = new Set(cur); next.delete(item.key); return next; });
    }
  }

  async function addQuick(event) {
    event.preventDefault();
    const title = quick.trim();
    if (!title || adding || !day) return;
    setAdding(true);
    if (!quickKey.current) quickKey.current = newIdempotencyKey();
    try {
      await createTask({ title, dueDate: day.date }, { idempotencyKey: quickKey.current });
      quickKey.current = null;
      setQuick('');
      await load(true);
    } catch (err) {
      const info = apiError(err, 'Could not add the task.');
      if (info.status > 0 && info.status < 500) quickKey.current = null;
      notify('error', 'Could Not Add', info.message);
    } finally {
      if (alive.current) setAdding(false);
    }
  }

  function open(item) {
    if (item.kind === 'task') {
      if (day?.viewer?.canUse) setDrawer({ taskId: item.task.id });
      return;
    }
    if (item.link && item.canOpen) navigate(item.link);
  }

  const counts = day?.counts || {};
  const canUse = !!day?.viewer?.canUse;
  const nothing = day && groups.length === 0;

  // Someone the API refuses outright (no admin sign-in) sees no section at all.
  if (!day && !loading && !error) return null;

  return (
    <div className="home-section" data-testid="my-day">
      <div className="home-section-head">
        <h2>My Day</h2>
        <span className="tk-myday-head-actions">
          {day ? <span className="home-section-hint">{counts.pending > 0 ? `${counts.pending} to do` : 'All clear'}</span> : null}
          {canUse ? <button type="button" className="tk-myday-open" onClick={() => navigate('/tasks')}>Open Tasks <Icon className="fa fa-long-arrow-right" /></button> : null}
        </span>
      </div>
      <div className="home-card tk-myday-card">
        {loading && !day ? <p className="tk-myday-empty">Loading your day…</p> : null}
        {error && !day ? (
          <p className="tk-myday-empty">{error} <button type="button" className="tk-myday-open" onClick={() => { setLoading(true); load(); }}>Try again</button></p>
        ) : null}

        {day ? (
          <>
            <div className="tk-myday-counts" data-testid="my-day-counts">
              <span className={`home-pill ${counts.overdue > 0 ? 'is-bad' : ''}`}><b>{counts.overdue || 0}</b> overdue</span>
              <span className="home-pill"><b>{counts.today || 0}</b> due today</span>
              {counts.leads > 0 ? <span className="home-pill"><b>{counts.leads}</b> lead{counts.leads === 1 ? '' : 's'}</span> : null}
              {counts.tickets > 0 ? <span className="home-pill"><b>{counts.tickets}</b> ticket{counts.tickets === 1 ? '' : 's'}</span> : null}
              {counts.approvals > 0 ? <span className="home-pill"><b>{counts.approvals}</b> approval{counts.approvals === 1 ? '' : 's'}</span> : null}
              {counts.checklistTotal > 0 ? (
                <span className={`home-pill ${counts.checklistDone >= counts.checklistTotal ? 'is-good' : ''}`}><b>{counts.checklistDone}/{counts.checklistTotal}</b> checklist</span>
              ) : null}
            </div>

            {nothing ? <p className="tk-myday-empty">Nothing needs you today.</p> : null}

            {groups.map((group) => (
              <React.Fragment key={group.key}>
                <h3 className="tk-myday-group">{group.label} ({group.items.length})</h3>
                <ul className="home-list tk-myday-list" data-testid={`my-day-${group.key}`}>
                  {group.items.map((item) => (
                    <MyDayRow key={item.key} item={item} today={day.date} busy={pendingKeys.has(item.key)} canOpenTask={canUse} onTick={tick} onOpen={open} />
                  ))}
                </ul>
              </React.Fragment>
            ))}

            {Array.isArray(day.failed) && day.failed.length > 0 ? (
              <p className="tk-myday-empty">Some of the list could not be loaded: {day.failed.join(', ')}.</p>
            ) : null}

            {canUse ? (
              <form className="tk-myday-quick" onSubmit={addQuick}>
                <input type="text" value={quick} maxLength={200} onChange={(event) => setQuick(event.target.value)} placeholder="Add a task for today" aria-label="Add a task for today" data-testid="my-day-quick-input" />
                <button type="submit" disabled={adding || !quick.trim()} data-testid="my-day-quick-add"><Icon className="ti ti-plus" /> {adding ? 'Adding…' : 'Add Task'}</button>
              </form>
            ) : null}
          </>
        ) : null}
      </div>

      {drawer ? (
        <TaskDrawer
          taskId={drawer.taskId || null}
          preset={drawer.preset || null}
          showToast={showToast}
          onClose={() => setDrawer(null)}
          onChanged={() => load(true)}
        />
      ) : null}
    </div>
  );
}

function MyDayRow({ item, today, busy, canOpenTask, onTick, onOpen }) {
  const clickable = item.kind === 'task' ? canOpenTask : item.kind !== 'checklist' && item.link && item.canOpen;
  const text = (
    <>
      <strong className="tk-myday-title" title={item.title}>{item.title}</strong>
      {item.subtitle ? <small className="tk-myday-sub" title={item.subtitle}>{item.subtitle}</small> : null}
    </>
  );
  const due = item.kind === 'task' && item.dueDate ? formatDue(item, today) : '';

  return (
    <li className={`home-list-row tk-myday-row ${item.done ? 'is-done' : ''}`} data-testid={`my-day-item-${item.key}`}>
      {item.tickable ? (
        <span className="tk-myday-lead">
          <button type="button" className={`tk-tick ${item.done ? 'is-on' : ''}`} role="checkbox" aria-checked={!!item.done} aria-label={`${item.done ? 'Undo' : 'Mark done'}: ${item.title}`} disabled={busy} onClick={() => onTick(item)}>
            <Icon className="ti ti-check" />
          </button>
        </span>
      ) : (
        <span className={`home-icon tk-myday-lead tone-${item.overdue ? 'peach' : KIND_TONES[item.kind] || 'sky'}`}><Icon className={KIND_ICONS[item.kind] || 'ti ti-link'} /></span>
      )}
      {clickable ? (
        <button type="button" className="home-list-text tk-myday-text" onClick={() => onOpen(item)}>{text}</button>
      ) : (
        <span className="home-list-text tk-myday-text">{text}</span>
      )}
      <span className="tk-myday-side">
        {item.kind === 'task' && !item.done && (item.priority === 'high' || item.priority === 'urgent') ? <span className={`tk-priority is-${item.priority}`}>{priorityLabel(item.priority)}</span> : null}
        {due && !item.done ? <span className={`home-pill tk-myday-due ${item.overdue ? 'is-bad' : ''}`}>{due}</span> : null}
        {item.kind !== 'task' && item.kind !== 'checklist' && clickable ? <span className="home-chevron"><Icon className="fa fa-angle-right" /></span> : null}
      </span>
    </li>
  );
}
