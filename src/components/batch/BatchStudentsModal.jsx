import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Icon from '../Icon';
import { confirmDialog } from '../DialogHost';
import { apiError } from '../../lib/api';
import { batchesApi } from '../../lib/batchesApi';
import { plural } from '../../lib/batchModel';
import Select from '../Select';
import { RevokedAccessWarning, accessStateOf, ACCESS_STATE_LABELS, formatAccessDay } from './BatchAccessWarnings';
import { formatInstitute } from '../../lib/instituteTime';

function initials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter((part) => /^[\p{L}\p{N}]/u.test(part));
  if (parts.length === 0) return '??';
  return (parts.length > 1 ? `${parts[0][0]}${parts[parts.length - 1][0]}` : parts[0].slice(0, 2)).toUpperCase();
}

function formatAddedOn(seconds) {
  if (!seconds) return '—';
  return formatInstitute(seconds, { day: 'numeric', month: 'short', year: 'numeric' }, 'en-GB') || '—';
}

const KEPT_REASONS = {
  purchased: () => 'bought it themselves',
  other_batch: (kept) => (kept.viaBatch ? `also in ${kept.viaBatch}` : 'also in another batch'),
};

/**
 * The students of a batch and their access to its courses and test series.
 *
 * Linking a course gives it to the students who are in the batch at that
 * moment, so someone who joins later shows up here without access until it is
 * given. Removing students goes through a warning that lists the course
 * access they lose with it.
 */
export default function BatchStudentsModal({ open, batch, canEdit, initialAccess = 'all', onClose, onAddStudents, onChanged, showToast, onActionError }) {
  const [members, setMembers] = useState([]);
  const [total, setTotal] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [courseId, setCourseId] = useState('');
  const [access, setAccess] = useState('all');
  const [selected, setSelected] = useState({});
  const [busy, setBusy] = useState(false);
  // Set while a change is on its way, so a second click in the same tick does nothing.
  const busyRef = useRef(false);
  const [removal, setRemoval] = useState(null); // { ids, preview, isLoading, error }
  const [grantWarning, setGrantWarning] = useState(null); // the preview of a bulk grant that would reach students whose access was removed

  const batchId = open ? batch?.id : null;
  const courses = batch?.enrolledCourses || [];
  const frozen = Boolean(batch?.isFrozen || batch?.isArchived);
  const editable = canEdit && !frozen;

  const load = useCallback(async () => {
    if (!batchId) return;
    setIsLoading(true);
    setError('');
    try {
      const result = await batchesApi.listMembers(batchId);
      setMembers(result.members);
      setTotal(result.total);
    } catch (err) {
      setMembers([]);
      setError(apiError(err, 'Could not load the students of this batch.').message);
    } finally {
      setIsLoading(false);
    }
  }, [batchId]);

  useEffect(() => {
    if (!batchId) return;
    setMembers([]);
    setSearch('');
    setCourseId('');
    setAccess(initialAccess);
    setSelected({});
    setRemoval(null);
    setGrantWarning(null);
    load();
  }, [batchId, initialAccess, load]);

  // The courses a row is judged on: the one picked, or all of the batch's.
  const lacks = useCallback(
    (member) => (courseId ? member.missingCourseIds.includes(Number(courseId)) : member.missingCourseIds.length > 0),
    [courseId],
  );

  // Waiting to be given a course: lacks one that was never given or has run
  // out. A course that was taken away (revoked) is a decision, not a wait.
  const isWaiting = useCallback(
    (member) => member.missingCourseIds.some((id) => (!courseId || id === Number(courseId)) && !member.revokedCourseIds.includes(id)),
    [courseId],
  );

  const visible = useMemo(() => {
    const query = search.trim().toLowerCase();
    const inState = (member, ids) => (courseId ? ids.includes(Number(courseId)) : ids.length > 0);
    return members.filter((member) => {
      if (access === 'pending' && !lacks(member)) return false;
      if (access === 'waiting' && !isWaiting(member)) return false;
      if (access === 'granted' && lacks(member)) return false;
      if (access === 'revoked' && !inState(member, member.revokedCourseIds)) return false;
      if (access === 'expired' && !inState(member, member.expiredCourseIds)) return false;
      if (!query) return true;
      return [member.name, member.email, member.mobile, member.candidateKey].some((value) => String(value || '').toLowerCase().includes(query));
    });
  }, [members, search, access, lacks, isWaiting, courseId]);

  const waitingCount = useMemo(() => members.filter((member) => member.missingCourseIds.some((id) => !member.revokedCourseIds.includes(id))).length, [members]);
  const revokedCount = useMemo(() => members.filter((member) => member.revokedCourseIds.length > 0).length, [members]);
  const expiredCount = useMemo(() => members.filter((member) => member.expiredCourseIds.length > 0).length, [members]);
  const selectedIds = Object.keys(selected).map(Number);
  const allVisibleSelected = visible.length > 0 && visible.every((member) => selected[member.id]);

  function toggle(member) {
    setSelected((current) => {
      const next = { ...current };
      if (next[member.id]) delete next[member.id];
      else next[member.id] = true;
      return next;
    });
  }

  function toggleAll(checked) {
    setSelected(checked ? Object.fromEntries(visible.map((member) => [member.id, true])) : {});
  }

  async function afterChange() {
    await load();
    onChanged();
  }

  // Give `studentIds` (or, without them, everyone waiting) the given courses.
  // Without students, the ones whose access was removed are left out unless `includeRevoked`.
  async function grant(courseIds, studentIds, { includeRevoked = false } = {}) {
    if (busyRef.current || courseIds.length === 0) return;
    busyRef.current = true;
    setBusy(true);
    try {
      let granted = 0;
      let skipped = 0;
      for (const id of courseIds) {
        // eslint-disable-next-line no-await-in-loop
        const result = await batchesApi.grantAccess(batch.id, id, studentIds, { includeRevoked });
        granted += result.granted;
        skipped += result.skippedRevoked;
      }
      const left = skipped > 0 ? ` ${plural(skipped, 'enrollment')} whose access was revoked ${skipped === 1 ? 'was' : 'were'} left out.` : '';
      showToast('success', 'Access Given', granted === 0
        ? `${skipped > 0 ? 'Nobody else was waiting.' : 'Everyone already had access.'}${left}`
        : `${plural(granted, 'enrollment')} activated in ${plural(courseIds.length, 'course')}.${left}`);
      setGrantWarning(null);
      await afterChange();
    } catch (err) {
      onActionError(err, 'Could not give access.');
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  // "Give access to all": when it would reach students whose access was
  // removed on purpose, name them and ask whether to include them.
  async function grantToAll() {
    if (busyRef.current) return;
    const courseIds = courses.map((course) => course.id);
    busyRef.current = true;
    setBusy(true);
    let preview = null;
    try {
      preview = await batchesApi.previewGrantAccess(batch.id);
    } catch (err) {
      onActionError(err, 'Could not check who would be given access.');
      return;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
    if (preview.revokedCount > 0) setGrantWarning(preview);
    else await grant(courseIds);
  }

  // Revoke asks first: the student stops seeing the course straight away.
  // Asks first; the dialog stays busy while the access is revoked, then
  // closes either way (a refusal is reported by onActionError).
  function askRevocation(member, course) {
    return confirmDialog({
      title: 'Revoke Access',
      icon: 'ti-na',
      danger: true,
      message: `Do you want to revoke ${member.name}'s access to "${courseTitle(course.id)}"? It disappears from the student's app straight away. The student stays in ${batch?.batchName || 'the batch'}, and you can give the access back from this list.`,
      confirmIcon: 'ti-na',
      confirmLabel: 'Revoke Access',
      busyLabel: 'Revoking…',
      onConfirm: async () => {
        if (busyRef.current) return false;
        busyRef.current = true;
        setBusy(true);
        try {
          await batchesApi.revokeAccess(batch.id, course.id, [member.id]);
          showToast('success', 'Access Revoked', `${member.name} no longer has access to ${course.title}.`);
          await afterChange();
        } catch (err) {
          onActionError(err, 'Could not revoke access.');
        } finally {
          busyRef.current = false;
          setBusy(false);
        }
        return true;
      },
    });
  }

  async function openRemoval() {
    const ids = selectedIds;
    if (ids.length === 0) return;
    setRemoval({ ids, preview: null, isLoading: true, error: '' });
    try {
      const preview = await batchesApi.previewRemoveStudents(batch.id, ids);
      setRemoval({ ids, preview, isLoading: false, error: '' });
    } catch (err) {
      setRemoval({ ids, preview: null, isLoading: false, error: apiError(err, 'Could not work out what removing these students would revoke.').message });
    }
  }

  async function confirmRemoval() {
    if (!removal?.preview || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const result = await batchesApi.removeStudents(batch.id, removal.ids);
      showToast(
        'success',
        'Students Removed',
        `${plural(result.removed, 'student')} removed from ${batch.batchName}; ${plural(result.enrollmentsDeactivated, 'course enrollment')} revoked.`,
      );
      setRemoval(null);
      setSelected({});
      await afterChange();
    } catch (err) {
      setRemoval(null);
      onActionError(err, 'Could not remove the students.');
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  // Two linked items can share a title (a course and its test series); say which is which.
  const courseTitle = (id) => {
    const course = courses.find((item) => String(item.id) === String(id));
    if (!course) return 'Course';
    return courses.some((item) => item !== course && item.title === course.title) ? `${course.title} (${course.typeLabel})` : course.title;
  };
  const pickedCourse = courseId ? courses.find((course) => String(course.id) === String(courseId)) : null;

  return (
    <>
      <div className={`legacy-modal-backdrop is-drawer drawer-xl ${open ? 'active' : ''}`} onClick={onClose}>
        <div className="legacy-modal-dialog legacy-xl" role="dialog" aria-modal="true" aria-label="Batch Students" onClick={(event) => event.stopPropagation()}>
          <div className="legacy-modal-header">
            <h3>Batch Students</h3>
            <button type="button" className="legacy-modal-close" aria-label="Close" onClick={onClose}>
              <Icon className="ti ti-close" />
            </button>
          </div>
          <div className="legacy-modal-body">
            {open && batch ? (
              <>
                <div className="batch-modal-summary">
                  <div className="batch-modal-title">{batch.batchName}</div>
                  <div className="batch-modal-subtitle">
                    {batch.mappedCandidates} of {batch.numberOfStudents || '∞'} seats taken
                    {courses.length > 0 ? ` · ${plural(courses.length, 'course')} linked` : ' · no courses linked yet'}
                    {frozen ? ' · frozen, so nothing here can be changed' : ''}
                  </div>
                </div>

                {courses.length > 0 && (
                  <div className="batch-contact-line" style={{ marginBottom: 12 }}>
                    <Icon className="ti ti-calendar" />{' '}
                    {batch.accessExpiry
                      ? `Access given through this batch ends with it, on ${formatAccessDay(batch.accessExpiry)} (the conclude date).`
                      : 'This batch has no conclude date, so access given through it runs to 31 Dec 2030. Set a conclude date to end it with the batch.'}
                  </div>
                )}

                {!isLoading && !error && waitingCount > 0 && (
                  <div className="batch-notice warning" role="status">
                    <Icon className="ti ti-alert" />
                    <div>
                      <strong>{plural(waitingCount, 'student')} {waitingCount === 1 ? 'is' : 'are'} waiting for access to a course of this batch.</strong>
                      <span> Access is given to the students who are in the batch when a course is linked; anyone added later has to be given it.</span>
                      {expiredCount > 0 && (
                        <span> {expiredCount} of them hold{expiredCount === 1 ? 's' : ''} access that has expired.</span>
                      )}
                    </div>
                    {editable && (
                      <button type="button" className="legacy-btn legacy-btn-success legacy-btn-small" disabled={busy} onClick={grantToAll}>
                        Give access to all
                      </button>
                    )}
                  </div>
                )}

                {!isLoading && !error && revokedCount > 0 && (
                  <div className="batch-notice info" role="status">
                    <Icon className="ti ti-na" />
                    <div>
                      <strong>{plural(revokedCount, 'student')} had access revoked.</strong>
                      <span> Someone took it away on purpose, so {revokedCount === 1 ? 'this student is' : 'these students are'} not counted as waiting and "Give access to all" leaves them out unless you choose to include them. Use "Give access back" on a student to restore it.</span>
                    </div>
                    {access !== 'revoked' && (
                      <button type="button" className="legacy-btn legacy-btn-small" onClick={() => setAccess('revoked')}>Show</button>
                    )}
                  </div>
                )}

                <div className="batch-students-toolbar">
                  <div className="search-wrapper">
                    <Icon className="ti ti-search" />
                    <input aria-label="Search students" type="text" className="search-input" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search students..." />
                  </div>
                  <div className="search-wrapper" style={{ width: 'auto', minWidth: '220px' }}>
                    <Icon className="ti ti-book" />
                    <Select className="search-input" aria-label="Course" value={courseId} onChange={(event) => setCourseId(event.target.value)} style={{ paddingLeft: '36px' }}>
                      <option value="">{courses.length === 0 ? 'No courses linked' : 'All courses'}</option>
                      {courses.map((course) => (
                        <option key={course.id} value={course.id}>{course.title}</option>
                      ))}
                    </Select>
                  </div>
                  <div className="search-wrapper" style={{ width: 'auto', minWidth: '170px' }}>
                    <Icon className="ti ti-filter" />
                    <Select className="search-input" aria-label="Access" value={access} onChange={(event) => setAccess(event.target.value)} style={{ paddingLeft: '36px' }}>
                      <option value="all">All students</option>
                      <option value="granted">Has access</option>
                      <option value="waiting">Waiting for access</option>
                      <option value="revoked">Access revoked</option>
                      <option value="expired">Access expired</option>
                    </Select>
                  </div>
                </div>

                <table className="legacy-modal-table batch-students-table">
                  <thead>
                    <tr>
                      {editable && (
                        <th className="checkbox-column">
                          <input type="checkbox" aria-label="Select all" checked={allVisibleSelected} onChange={(event) => toggleAll(event.target.checked)} />
                        </th>
                      )}
                      <th>Student</th>
                      <th>Contact</th>
                      <th>{pickedCourse ? 'Access' : 'Course Access'}</th>
                      <th>Added On</th>
                    </tr>
                  </thead>
                  <tbody>
                    {isLoading ? (
                      <tr>
                        <td colSpan={5} className="center-align" style={{ padding: '40px' }}>
                          <Icon className="ti ti-reload rotate" style={{ marginRight: '8px' }} />
                          Loading students...
                        </td>
                      </tr>
                    ) : error ? (
                      <tr>
                        <td colSpan={5}>
                          <div className="batch-empty-panel" role="alert">
                            <p>{error}</p>
                            <button type="button" className="legacy-btn legacy-btn-default" onClick={load}>
                              <Icon className="ti ti-reload" /> Retry
                            </button>
                          </div>
                        </td>
                      </tr>
                    ) : visible.length === 0 ? (
                      <tr>
                        <td colSpan={5}>
                          <div className="batch-empty-panel">
                            {members.length === 0 ? 'This batch has no students yet.' : 'No students match the search and filters.'}
                          </div>
                        </td>
                      </tr>
                    ) : visible.map((member) => (
                      <tr key={member.id}>
                        {editable && (
                          <td className="checkbox-column">
                            <input type="checkbox" aria-label={`Select ${member.name}`} checked={Boolean(selected[member.id])} onChange={() => toggle(member)} />
                          </td>
                        )}
                        <td>
                          <div className="batch-student-cell">
                            <div className="batch-student-avatar">{initials(member.name)}</div>
                            <div>
                              <div className="batch-student-name">{member.name}</div>
                              <div className="batch-student-id">{member.candidateKey || member.id}</div>
                            </div>
                          </div>
                        </td>
                        <td>
                          <div className="batch-contact-line">{member.email || '—'}</div>
                          <div className="batch-contact-line">{member.mobile || '—'}</div>
                        </td>
                        <td>
                          {courses.length === 0 ? (
                            <span className="batch-contact-line">—</span>
                          ) : pickedCourse ? (
                            <div className="batch-access-cell">
                              <span className={`batch-student-status ${{ active: 'enrolled', expired: 'expired', revoked: 'revoked', none: 'not-enrolled' }[accessStateOf(member, pickedCourse.id)]}`}>
                                {ACCESS_STATE_LABELS[accessStateOf(member, pickedCourse.id)]}
                              </span>
                              {editable && (lacks(member) ? (
                                <button type="button" className="batch-link-button" disabled={busy} onClick={() => grant([pickedCourse.id], [member.id])}>
                                  {accessStateOf(member, pickedCourse.id) === 'none' ? 'Give access' : 'Give access back'}
                                </button>
                              ) : (
                                <button type="button" className="batch-link-button danger" disabled={busy} onClick={() => askRevocation(member, pickedCourse)}>Revoke</button>
                              ))}
                            </div>
                          ) : (
                            <div className="batch-access-cell">
                              {member.missingCourseIds.length === 0 ? (
                                <span className="batch-student-status enrolled">All {courses.length > 1 ? `${courses.length} courses` : 'access'}</span>
                              ) : (
                                <>
                                  <span className="batch-student-status not-enrolled" title={member.missingCourseIds.map((id) => `${courseTitle(id)}: ${ACCESS_STATE_LABELS[accessStateOf(member, id)].toLowerCase()}`).join(', ')}>
                                    Missing {member.missingCourseIds.length} of {courses.length}
                                  </span>
                                  {member.revokedCourseIds.length + member.expiredCourseIds.length > 0 && (
                                    <span className="batch-access-detail">
                                      {[
                                        member.revokedCourseIds.length > 0 ? `${member.revokedCourseIds.length} revoked` : '',
                                        member.expiredCourseIds.length > 0 ? `${member.expiredCourseIds.length} expired` : '',
                                      ].filter(Boolean).join(', ')}
                                    </span>
                                  )}
                                  {editable && (
                                    <button type="button" className="batch-link-button" disabled={busy} onClick={() => grant(member.missingCourseIds, [member.id])}>
                                      {member.missingCourseIds.every((id) => member.revokedCourseIds.includes(id)) ? 'Give access back' : 'Give access'}
                                    </button>
                                  )}
                                </>
                              )}
                            </div>
                          )}
                        </td>
                        <td>{formatAddedOn(member.addedOn)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {total > members.length && (
                  <div className="batch-contact-line" style={{ marginTop: 10 }}>Showing the first {members.length} of {total} students.</div>
                )}
              </>
            ) : null}
          </div>
          <div className="legacy-modal-footer">
            {editable && <div className="batch-selection-count">{selectedIds.length} selected</div>}
            {canEdit && (
              <>
                <button type="button" className="legacy-btn legacy-btn-default" onClick={() => onAddStudents(batch)} disabled={frozen} title={frozen ? 'Batch is frozen. Unfreeze it to make changes.' : undefined}>
                  <Icon className="ti ti-user" /> Add Students
                </button>
                <button type="button" className="legacy-btn legacy-btn-danger" onClick={openRemoval} disabled={!editable || selectedIds.length === 0} title={frozen ? 'Batch is frozen. Unfreeze it to make changes.' : undefined}>
                  <Icon className="ti ti-trash" /> Remove Selected
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      <RevokedAccessWarning
        preview={grantWarning}
        busy={busy}
        onCancel={() => setGrantWarning(null)}
        onConfirm={(includeRevoked) => grant(courses.map((course) => course.id), undefined, { includeRevoked })}
      />

      <div className={`legacy-modal-backdrop ${removal ? 'active' : ''}`} onClick={() => !busy && setRemoval(null)}>
        <div className="legacy-modal-dialog legacy-large" role="alertdialog" aria-modal="true" aria-label="Remove students" onClick={(event) => event.stopPropagation()}>
          <div className="legacy-modal-header legacy-danger-header">
            <h3>Remove {removal ? plural(removal.ids.length, 'Student') : 'Students'}</h3>
            <button type="button" className="legacy-modal-close" aria-label="Close" onClick={() => !busy && setRemoval(null)}>
              <Icon className="ti ti-close" />
            </button>
          </div>
          <div className="legacy-modal-body">
            {removal?.isLoading && <div className="batch-empty-panel">Checking which course access will be revoked…</div>}
            {removal?.error && <div className="batch-empty-panel" role="alert">{removal.error}</div>}
            {removal?.preview && (
              <>
                <div className="batch-notice danger" role="alert">
                  <Icon className="ti ti-alert" />
                  <div>
                    <strong>
                      {plural(removal.preview.candidates, 'student')} will be removed from {batch?.batchName}
                      {removal.preview.revokeCount > 0 ? ` and lose ${plural(removal.preview.revokeCount, 'course enrollment')}.` : '.'}
                    </strong>
                    <span>
                      {removal.preview.revokeCount > 0
                        ? ' They stop seeing these courses in the app straight away. Adding them back later does not restore the access.'
                        : ' None of them holds a course through this batch, so no access changes.'}
                    </span>
                  </div>
                </div>

                {removal.preview.courses.length > 0 && (
                  <table className="legacy-modal-table batch-impact-table">
                    <thead>
                      <tr>
                        <th>Course / Test Series</th>
                        <th className="center-align">Access revoked</th>
                        <th className="center-align">Access kept</th>
                      </tr>
                    </thead>
                    <tbody>
                      {removal.preview.courses.map((course) => (
                        <tr key={course.id}>
                          <td>
                            <div className="batch-student-name">{course.title}</div>
                            <div className="batch-contact-line">{course.typeLabel}{course.code ? ` · ${course.code}` : ''}</div>
                          </td>
                          <td className="center-align"><span className={`batch-impact-count ${course.revokeCount ? 'revoked' : ''}`}>{course.revokeCount}</span></td>
                          <td className="center-align"><span className="batch-impact-count">{course.keptCount}</span></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}

                <div className="batch-impact-list">
                  {removal.preview.students.map((student) => (
                    <div key={student.id} className="batch-impact-row">
                      <div className="batch-student-name">{student.name}</div>
                      <div className="batch-contact-line">
                        {student.revokedCourseIds.length > 0
                          ? `Loses ${student.revokedCourseIds.map(courseTitle).join(', ')}`
                          : 'Loses no course access'}
                        {student.kept.map((kept) => ` · keeps ${courseTitle(kept.courseId)} (${(KEPT_REASONS[kept.reason] || (() => 'held another way'))(kept)})`).join('')}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
          <div className="legacy-modal-footer">
            <button type="button" className="legacy-btn legacy-btn-default" disabled={busy} onClick={() => setRemoval(null)}>Cancel</button>
            <button type="button" className="legacy-btn legacy-btn-danger" disabled={busy || !removal?.preview || removal.preview.candidates === 0} onClick={confirmRemoval}>
              <Icon className="ti ti-trash" />
              {busy ? 'Removing…' : removal?.preview?.revokeCount > 0 ? 'Remove and Revoke Access' : 'Remove from Batch'}
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
