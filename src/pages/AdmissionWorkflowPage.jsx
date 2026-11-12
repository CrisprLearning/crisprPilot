import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import Avatar from '../components/Avatar';
import { confirmDialog } from '../components/DialogHost';
import Icon from '../components/Icon';
import SelectDropdown from '../components/SelectDropdown';
import ToastRegion from '../components/ToastRegion';
import * as client from '../lib/admissionsApi';
import { apiError } from '../lib/api';
import { PERMS } from '../lib/permissions';
import { usePermission } from '../lib/userStore';
import './AdmissionWorkflowPage.css';

const STAGES = [
  { id: 'interest', title: 'Interest Pool', hint: 'Invite to the interview or screening test', icon: 'ti-email', dropLabel: '' },
  { id: 'shortlist', title: 'Shortlist Pool', hint: 'Send the selection letter and confirm once paid', icon: 'ti-star', dropLabel: 'Drop to move to Shortlist' },
  { id: 'selection', title: 'Selection Pool', hint: 'Map each student to an open batch', icon: 'ti-medall', dropLabel: 'Drop to confirm selection' },
];

// The workflow only moves forward, one pool at a time.
const NEXT_STAGE = { interest: 'shortlist', shortlist: 'selection' };

function formatDate(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

function isFull(batch) {
  return batch.capacity !== null && batch.capacity !== undefined && batch.mappedCount >= batch.capacity;
}

export default function AdmissionWorkflowPage() {
  const { can } = usePermission();
  const canEdit = can(PERMS.ADMISSIONS_EDIT);
  const [searchParams, setSearchParams] = useSearchParams();

  const [courses, setCourses] = useState([]);
  const [applications, setApplications] = useState([]);
  const [batches, setBatches] = useState([]);
  const [isLoadingCourses, setIsLoadingCourses] = useState(true);
  const [isLoadingBoard, setIsLoadingBoard] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [search, setSearch] = useState('');
  const [pendingIds, setPendingIds] = useState(() => new Set());
  const [dragging, setDragging] = useState(null);
  const [dropStage, setDropStage] = useState(null);
  const [mapTarget, setMapTarget] = useState(null);
  const [toasts, setToasts] = useState([]);
  const toastId = useRef(0);

  const courseParam = Number(searchParams.get('courseId')) || null;
  const courseId = courses.some((c) => c.id === courseParam) ? courseParam : courses[0]?.id ?? null;

  const showToast = useCallback((type, title, message) => {
    const id = ++toastId.current;
    setToasts((cur) => [...cur, { id, type, title, message }]);
    window.setTimeout(() => setToasts((cur) => cur.filter((t) => t.id !== id)), 4500);
  }, []);

  const reload = useCallback(() => setReloadKey((k) => k + 1), []);

  useEffect(() => {
    let cancelled = false;
    setIsLoadingCourses(true);
    setLoadError('');
    client.listCourses()
      .then((rows) => {
        if (!cancelled) setCourses(rows);
      })
      .catch((err) => {
        if (cancelled) return;
        const { message } = apiError(err, 'Could not load courses.');
        setLoadError(message);
        showToast('error', 'Could not load admissions', message);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingCourses(false);
      });
    return () => { cancelled = true; };
  }, [reloadKey, showToast]);

  useEffect(() => {
    if (!courseId) {
      setApplications([]);
      setBatches([]);
      return undefined;
    }
    let cancelled = false;
    setIsLoadingBoard(true);
    setLoadError('');
    Promise.all([client.listApplications(courseId), client.listBatches(courseId)])
      .then(([rows, batchRows]) => {
        if (cancelled) return;
        setApplications(rows);
        setBatches(batchRows);
      })
      .catch((err) => {
        if (cancelled) return;
        setApplications([]);
        setBatches([]);
        setLoadError(apiError(err, 'Could not load this course.').message);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingBoard(false);
      });
    return () => { cancelled = true; };
  }, [courseId, reloadKey]);

  const visible = useMemo(() => {
    const query = search.trim().toLowerCase();
    const rows = !query
      ? applications
      : applications.filter((a) => [a.name, a.email, a.mobile].filter(Boolean).join(' ').toLowerCase().includes(query));
    return [...rows].sort((a, b) => String(b.stageEnteredAt).localeCompare(String(a.stageEnteredAt)));
  }, [applications, search]);

  const totals = useMemo(() => {
    const out = { interest: 0, shortlist: 0, selection: 0 };
    applications.forEach((a) => { out[a.stage] = (out[a.stage] || 0) + 1; });
    return out;
  }, [applications]);

  const invitable = useMemo(
    () => visible.filter((a) => a.stage === 'interest' && a.email && !a.invitedAt),
    [visible],
  );

  function mergeApplications(updated) {
    const byId = new Map(updated.map((a) => [a.id, a]));
    setApplications((cur) => cur.map((a) => byId.get(a.id) || a));
  }

  // Runs one server action with the affected cards locked until it settles.
  async function runAction(ids, action) {
    setPendingIds((cur) => new Set([...cur, ...ids]));
    try {
      await action();
      return true;
    } catch (err) {
      const parsed = apiError(err, 'That did not go through. Please try again.');
      showToast('error', 'Could not update', parsed.message);
      // The board is out of date (someone else moved this student): refresh it.
      if (parsed.status === 404 || parsed.status === 409) reload();
      return false;
    } finally {
      setPendingIds((cur) => {
        const next = new Set(cur);
        ids.forEach((id) => next.delete(id));
        return next;
      });
    }
  }

  async function sendInvites(rows) {
    const ids = rows.map((a) => a.id);
    await runAction(ids, async () => {
      const result = await client.sendInvites(ids);
      const sent = result?.applications || [];
      const failed = result?.failed || [];
      mergeApplications(sent);
      if (sent.length > 0) {
        const who = sent.length === 1 ? sent[0].name : `${sent.length} students`;
        showToast('success', 'Invite sent', `Invited ${who}.`);
      }
      if (failed.length > 0) {
        const detail = failed.length === 1 ? failed[0].message : `${failed.length} invites could not be sent. ${failed[0].message}`;
        showToast('error', 'Invite not sent', detail);
      }
    });
  }

  async function inviteAllPending() {
    const count = invitable.length;
    const confirmed = await confirmDialog({
      title: 'Send invites',
      icon: 'ti-email',
      message: `Email the interview or screening test invite to ${count} student${count === 1 ? '' : 's'} who ${count === 1 ? 'has' : 'have'} not been invited yet${search.trim() ? ' and match your search' : ''}?`,
      confirmLabel: `Send ${count} Invite${count === 1 ? '' : 's'}`,
    });
    if (confirmed) await sendInvites(invitable);
  }

  async function sendLetter(row) {
    await runAction([row.id], async () => {
      const updated = await client.sendSelectionLetter(row.id);
      mergeApplications([updated]);
      showToast('success', 'Selection letter sent', `Sent to ${row.name}.`);
    });
  }

  async function moveForward(row) {
    const toSelection = row.stage === 'shortlist';
    const message = toSelection
      ? `Move ${row.name} to the Selection Pool?${row.selectionLetterSentAt ? '' : ' No selection letter has been sent to this student yet.'} This cannot be undone.`
      : `Move ${row.name} to the Shortlist Pool? This cannot be undone.`;
    const confirmed = await confirmDialog({
      title: toSelection ? 'Confirm Selection' : 'Move to Shortlist',
      icon: toSelection ? 'ti-medall' : 'ti-star',
      message,
      confirmLabel: toSelection ? 'Confirm Selection' : 'Move to Shortlist',
    });
    if (!confirmed) return;
    await runAction([row.id], async () => {
      const updated = await (toSelection ? client.confirmSelection(row.id) : client.moveToShortlist(row.id));
      mergeApplications([updated]);
      showToast('success', toSelection ? 'Selection confirmed' : 'Moved to Shortlist', `${row.name} is now in the ${toSelection ? 'Selection' : 'Shortlist'} Pool.`);
    });
  }

  async function mapToBatch(row, batch) {
    const done = await runAction([row.id], async () => {
      const updated = await client.mapToBatch(row.id, batch.id);
      mergeApplications([updated]);
      setBatches((cur) => cur.map((b) => (b.id === batch.id ? { ...b, mappedCount: b.mappedCount + 1 } : b)));
      showToast('success', 'Mapped to batch', `${row.name} is now in ${batch.name}.`);
    });
    if (done) setMapTarget(null);
  }

  function handleDrop(event, stage) {
    event.preventDefault();
    const row = dragging;
    setDragging(null);
    setDropStage(null);
    if (row && NEXT_STAGE[row.stage] === stage.id) moveForward(row);
  }

  const course = courses.find((c) => c.id === courseId);

  return (
    <div className="container-fluid admission-page">
      <ToastRegion toasts={toasts} onDismiss={(id) => setToasts((cur) => cur.filter((t) => t.id !== id))} />

      <div className="adm-header">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="ti ti-direction-alt" /></span>
          <div>
            <h2>Admission Workflow</h2>
            <p>Move students from Interest to Shortlist to Selection, then map them to a batch.</p>
          </div>
        </div>
      </div>

      <div className="adm-toolbar">
        <div className="adm-course-select">
          <span className="adm-field-label">Course</span>
          <SelectDropdown
            value={courseId ?? ''}
            onChange={(value) => {
              setSearch('');
              setSearchParams({ courseId: String(value) }, { replace: true });
            }}
            options={courses.map((c) => ({
              value: c.id,
              label: `${c.code} - ${c.title}`,
              meta: `${c.applicationCount ?? 0} student${c.applicationCount === 1 ? '' : 's'}`,
            }))}
            placeholder={isLoadingCourses ? 'Loading courses…' : 'Select a course'}
            ariaLabel="Course"
            disabled={isLoadingCourses || courses.length === 0}
          />
        </div>
        <div className="adm-search">
          <Icon className="ti ti-search" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, email or mobile"
            aria-label="Search students"
          />
        </div>
      </div>

      {loadError ? (
        <div className="adm-state adm-state-error" role="alert">
          <Icon className="ti ti-alert" />
          <p>{loadError}</p>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={reload}>
            <Icon className="ti ti-reload" /> Retry
          </button>
        </div>
      ) : !isLoadingCourses && courses.length === 0 ? (
        <div className="adm-state">
          <Icon className="ti ti-layers" />
          <p>No courses have admissions open yet.</p>
        </div>
      ) : (
        <div className={`adm-board${dragging ? ' adm-board-dragging' : ''}`} aria-busy={isLoadingBoard || isLoadingCourses}>
          {STAGES.map((stage, index) => {
            const rows = visible.filter((a) => a.stage === stage.id);
            const canDrop = dragging && NEXT_STAGE[dragging.stage] === stage.id;
            const isSource = dragging?.stage === stage.id;
            const mapped = stage.id === 'selection' ? applications.filter((a) => a.stage === 'selection' && a.batch).length : 0;
            return (
              <section
                key={stage.id}
                aria-label={stage.title}
                className={[
                  'adm-column',
                  canDrop ? 'adm-column-target' : '',
                  dropStage === stage.id ? 'adm-column-over' : '',
                  dragging && !canDrop && !isSource ? 'adm-column-locked' : '',
                ].filter(Boolean).join(' ')}
                onDragOver={(e) => {
                  // Without preventDefault the browser refuses the drop, which
                  // is what keeps backward and two-step moves impossible.
                  if (!canDrop) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  setDropStage(stage.id);
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget)) setDropStage(null);
                }}
                onDrop={(e) => handleDrop(e, stage)}
              >
                <header className="adm-column-head">
                  <div className="adm-column-title">
                    <span className="adm-column-icon"><Icon className={`ti ${stage.icon}`} /></span>
                    <h3>{stage.title}</h3>
                    <span className="adm-count">{totals[stage.id] || 0}</span>
                    {index < STAGES.length - 1 && <Icon className="ti ti-arrow-right adm-column-arrow" />}
                  </div>
                  <p>{stage.hint}</p>
                  {stage.id === 'interest' && canEdit && invitable.length > 0 && (
                    <button type="button" className="legacy-btn legacy-btn-default legacy-btn-small adm-bulk-btn" onClick={inviteAllPending}>
                      <Icon className="ti ti-email" /> Invite {invitable.length} not yet invited
                    </button>
                  )}
                  {stage.id === 'selection' && totals.selection > 0 && (
                    <p className="adm-column-progress">{mapped} of {totals.selection} mapped to a batch</p>
                  )}
                </header>

                <div className="adm-column-body">
                  {rows.map((row) => (
                    <ApplicationCard
                      key={row.id}
                      row={row}
                      canEdit={canEdit}
                      pending={pendingIds.has(row.id)}
                      isDragging={dragging?.id === row.id}
                      onDragStart={() => setDragging(row)}
                      onDragEnd={() => { setDragging(null); setDropStage(null); }}
                      onInvite={() => sendInvites([row])}
                      onMove={() => moveForward(row)}
                      onSendLetter={() => sendLetter(row)}
                      onMap={() => setMapTarget(row)}
                    />
                  ))}
                  {rows.length === 0 && !isLoadingBoard && !isLoadingCourses && (
                    <div className="adm-column-empty">
                      {search.trim() ? 'No students match your search.' : `No students in the ${stage.title}.`}
                    </div>
                  )}
                  {canDrop && <div className="adm-drop-hint"><Icon className="ti ti-arrow-right" /> {stage.dropLabel}</div>}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {mapTarget && (
        <MapToBatchModal
          row={mapTarget}
          course={course}
          batches={batches}
          pending={pendingIds.has(mapTarget.id)}
          onClose={() => setMapTarget(null)}
          onConfirm={(batch) => mapToBatch(mapTarget, batch)}
        />
      )}
    </div>
  );
}

function ApplicationCard({
  row, canEdit, pending, isDragging, onDragStart, onDragEnd, onInvite, onMove, onSendLetter, onMap,
}) {
  const movable = canEdit && !pending && Boolean(NEXT_STAGE[row.stage]);
  const noEmail = !row.email;
  return (
    <article
      className={`adm-card${movable ? ' adm-card-movable' : ''}${isDragging ? ' adm-card-dragging' : ''}${pending ? ' adm-card-pending' : ''}`}
      draggable={movable}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', String(row.id));
        onDragStart();
      }}
      onDragEnd={onDragEnd}
    >
      <div className="adm-card-top">
        <Avatar name={row.name} className="adm-avatar" />
        <div className="adm-card-identity">
          <strong>{row.name}</strong>
          <span className={noEmail ? 'adm-missing' : undefined}>{row.email || 'No email on file'}</span>
          {row.mobile && <span>{row.mobile}</span>}
        </div>
        {movable && <Icon className="ti ti-hand-drag adm-grip" aria-hidden="true" />}
      </div>

      <div className="adm-chips">
        {row.stage === 'interest' && row.invitedAt && (
          <span className="adm-chip adm-chip-done"><Icon className="ti ti-check" /> Invited {formatDate(row.invitedAt)}</span>
        )}
        {row.stage === 'shortlist' && (
          row.selectionLetterSentAt
            ? <span className="adm-chip adm-chip-done"><Icon className="ti ti-check" /> Letter sent {formatDate(row.selectionLetterSentAt)}</span>
            : <span className="adm-chip">Letter not sent</span>
        )}
        {row.stage === 'selection' && (
          row.batch
            ? <span className="adm-chip adm-chip-done"><Icon className="ti ti-check" /> {row.batch.name}</span>
            : <span className="adm-chip adm-chip-waiting">Needs a batch</span>
        )}
      </div>

      {canEdit && (
        <div className="adm-card-actions">
          {row.stage === 'interest' && (
            <>
              <button type="button" className="legacy-btn legacy-btn-default legacy-btn-small" disabled={pending || noEmail} onClick={onInvite}>
                <Icon className="ti ti-email" /> {row.invitedAt ? 'Resend Invite' : 'Send Invite'}
              </button>
              <button type="button" className="legacy-btn legacy-btn-primary legacy-btn-small" disabled={pending} onClick={onMove}>
                Move to Shortlist
              </button>
            </>
          )}
          {row.stage === 'shortlist' && (
            <>
              <button type="button" className="legacy-btn legacy-btn-default legacy-btn-small" disabled={pending || noEmail} onClick={onSendLetter}>
                <Icon className="ti ti-email" /> {row.selectionLetterSentAt ? 'Resend Letter' : 'Send Selection Letter'}
              </button>
              <button type="button" className="legacy-btn legacy-btn-primary legacy-btn-small" disabled={pending} onClick={onMove}>
                Confirm Selection
              </button>
            </>
          )}
          {row.stage === 'selection' && !row.batch && (
            <button type="button" className="legacy-btn legacy-btn-primary legacy-btn-small" disabled={pending} onClick={onMap}>
              <Icon className="ti ti-layout-grid2" /> Map to Batch
            </button>
          )}
        </div>
      )}
    </article>
  );
}

function MapToBatchModal({ row, course, batches, pending, onClose, onConfirm }) {
  const [batchId, setBatchId] = useState(null);
  const selected = batches.find((b) => b.id === batchId);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape' && !pending) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pending, onClose]);

  return (
    <div className="crispr-modal-backdrop active" onClick={() => { if (!pending) onClose(); }}>
      <div
        className="crispr-modal-dialog adm-map-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="adm-map-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="crispr-modal-header">
          <h3 id="adm-map-title"><Icon className="ti ti-layout-grid2" /> Map to Batch</h3>
          <button type="button" className="crispr-modal-close" aria-label="Close" disabled={pending} onClick={onClose}>
            <Icon className="ti ti-close" />
          </button>
        </div>
        <div className="crispr-modal-body">
          <p className="adm-map-lead">
            Choose an open batch for <strong>{row.name}</strong>{course ? ` in ${course.code} - ${course.title}` : ''}.
          </p>
          {batches.length === 0 ? (
            <div className="adm-column-empty">
              No open batches for this course. Create or unfreeze one in <Link to="/batch">Batch Management</Link>.
            </div>
          ) : (
            <div className="adm-batch-list" role="radiogroup" aria-label="Open batches">
              {batches.map((batch) => {
                const full = isFull(batch);
                return (
                  <label key={batch.id} className={`adm-batch${batchId === batch.id ? ' adm-batch-selected' : ''}${full ? ' adm-batch-full' : ''}`}>
                    <input
                      type="radio"
                      name="adm-batch"
                      checked={batchId === batch.id}
                      disabled={full || pending}
                      onChange={() => setBatchId(batch.id)}
                    />
                    <span className="adm-batch-info">
                      <strong>{batch.name}</strong>
                      <span>{[formatDate(batch.dateStart), formatDate(batch.dateEnd)].filter(Boolean).join(' to ')}</span>
                    </span>
                    <span className="adm-batch-seats">
                      {full
                        ? 'Full'
                        : batch.capacity === null || batch.capacity === undefined
                          ? `${batch.mappedCount} mapped`
                          : `${batch.mappedCount} of ${batch.capacity} seats`}
                    </span>
                  </label>
                );
              })}
            </div>
          )}
        </div>
        <div className="crispr-modal-footer">
          <button type="button" className="btn btn-default" disabled={pending} onClick={onClose}>Cancel</button>
          <button type="button" className="btn btn-primary" disabled={!selected || pending} onClick={() => onConfirm(selected)}>
            {pending ? 'Mapping…' : 'Map to Batch'}
          </button>
        </div>
      </div>
    </div>
  );
}
