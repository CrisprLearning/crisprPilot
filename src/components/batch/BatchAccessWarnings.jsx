import React, { useEffect, useState } from 'react';
import Icon from '../Icon';
import { plural } from '../../lib/batchModel';

// Course access given through a batch ends at the end of the batch's
// conclude day in India; these are the two warnings that go with it.

// An access expiry from the API (epoch seconds) as the India calendar day it falls on.
export function formatAccessDay(seconds) {
  if (!seconds) return '';
  const millis = seconds < 10000000000 ? seconds * 1000 : seconds;
  // "Sep", as the rest of the batch screens write it (en-GB alone gives "Sept").
  return new Date(millis).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }).replace('Sept', 'Sep');
}

/**
 * Asks before a new conclude date is saved, when it moves the expiry of
 * course access already given through the batch.
 *
 * `preview` is batchesApi.previewUpdateBatch(); null keeps the dialog closed.
 */
export function ConcludeDateWarning({ preview, batchName, busy, onCancel, onConfirm }) {
  const open = Boolean(preview);
  const extends_ = open && preview.extended > 0;
  const shortens = open && preview.shortened > 0;
  const newDay = open ? formatAccessDay(preview.to.expiry || preview.noEndExpiry) : '';
  const oldDay = open ? formatAccessDay(preview.from.expiry || preview.noEndExpiry) : '';
  const title = shortens && !extends_ ? 'Shorten Course Access' : extends_ && !shortens ? 'Extend Course Access' : 'Change Course Access';

  let headline = '';
  if (open) {
    const who = `${plural(preview.students, 'student')} (${plural(preview.enrollments, 'course enrollment')})`;
    if (extends_ && !shortens) headline = `Course access will be extended for ${who} to ${newDay}.`;
    else if (shortens && !extends_) headline = `Course access will be shortened for ${who} to ${newDay}.`;
    else headline = `Course access will change for ${who}: ${preview.extended} extended and ${preview.shortened} shortened.`;
  }

  return (
    <div className={`legacy-modal-backdrop ${open ? 'active' : ''}`} onClick={() => !busy && onCancel()}>
      <div className="legacy-modal-dialog legacy-confirm" role="alertdialog" aria-modal="true" aria-label={title} onClick={(event) => event.stopPropagation()}>
        <div className={`legacy-modal-header ${shortens ? 'legacy-danger-header' : ''}`}>
          <h3>{title}</h3>
          <button type="button" className="legacy-modal-close" aria-label="Close" onClick={() => !busy && onCancel()}>
            <Icon className="ti ti-close" />
          </button>
        </div>
        <div className="legacy-modal-body">
          {open ? (
            <>
              <div className={`batch-notice ${shortens ? 'danger' : 'warning'}`} role="alert">
                <Icon className="ti ti-alert" />
                <div>
                  <strong>{headline}</strong>
                  <span>
                    {' '}Students of {batchName || 'this batch'} hold its courses and test series until the batch concludes, so their access moves with the conclude date
                    {preview.from.dateEnd ? ` (now ${oldDay})` : ` (the batch has no conclude date now, so access runs to ${oldDay})`}.
                    {!preview.to.dateEnd ? ` Without a conclude date, access runs to ${newDay}.` : ''}
                  </span>
                </div>
              </div>
              <ul className="batch-warning-points">
                {preview.endingNow > 0 ? (
                  <li><strong>{newDay} has already passed:</strong> {plural(preview.endingNow, 'enrollment')} that work{preview.endingNow === 1 ? 's' : ''} today will stop working as soon as you save.</li>
                ) : null}
                {preview.followingOtherBatch > 0 ? (
                  <li>{plural(preview.followingOtherBatch, 'enrollment')} {preview.followingOtherBatch === 1 ? 'moves' : 'move'} to the conclude date of another batch the student is in with the same course, which is later.</li>
                ) : null}
                {preview.notFromBatch > 0 ? (
                  <li>{plural(preview.notFromBatch, 'enrollment')} {preview.notFromBatch === 1 ? 'was' : 'were'} bought, given directly, or given before access was tied to the batch, and {preview.notFromBatch === 1 ? 'keeps its' : 'keep their'} own expiry.</li>
                ) : null}
              </ul>
            </>
          ) : null}
        </div>
        <div className="legacy-modal-footer">
          <button type="button" className="legacy-btn legacy-btn-default" disabled={busy} onClick={onCancel}>Cancel</button>
          <button type="button" className={`legacy-btn ${shortens ? 'legacy-btn-danger' : 'legacy-btn-success'}`} disabled={busy} onClick={onConfirm}>
            <Icon className="ti ti-check" />
            {busy ? 'Saving…' : shortens && !extends_ ? 'Save and Shorten Access' : extends_ && !shortens ? 'Save and Extend Access' : 'Save and Change Access'}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Asks before a bulk grant when some of the students it would reach had
 * their access taken away: names them, and leaves them out unless the admin
 * ticks the box.
 *
 * `preview` is batchesApi.previewGrantAccess(); null keeps the dialog closed.
 * `onConfirm(includeRevoked)`.
 */
export function RevokedAccessWarning({ preview, busy, onCancel, onConfirm }) {
  const open = Boolean(preview);
  const [include, setInclude] = useState(false);
  useEffect(() => { if (open) setInclude(false); }, [open, preview]);

  const students = preview?.revokedStudents || [];
  const count = students.length;
  const others = preview?.grantCount || 0;
  const titles = new Map((preview?.courses || []).map((course) => [course.id, course.title]));
  const several = (preview?.courses || []).length > 1;

  return (
    <div className={`legacy-modal-backdrop ${open ? 'active' : ''}`} onClick={() => !busy && onCancel()}>
      <div className="legacy-modal-dialog legacy-large" role="alertdialog" aria-modal="true" aria-label="Access was removed" onClick={(event) => event.stopPropagation()}>
        <div className="legacy-modal-header">
          <h3>Give Access</h3>
          <button type="button" className="legacy-modal-close" aria-label="Close" onClick={() => !busy && onCancel()}>
            <Icon className="ti ti-close" />
          </button>
        </div>
        <div className="legacy-modal-body">
          {open ? (
            <>
              <div className="batch-notice warning" role="alert">
                <Icon className="ti ti-alert" />
                <div>
                  <strong>{plural(count, 'student')} had their access removed.</strong>
                  <span>
                    {' '}Someone revoked or suspended it on purpose, so {count === 1 ? 'this student is' : 'these students are'} left out unless you choose to include them.
                    {others > 0
                      ? ` ${plural(others, 'other enrollment')} will be given either way.`
                      : ' Everyone else already has access.'}
                  </span>
                </div>
              </div>
              <div className="batch-impact-list">
                {students.map((student) => (
                  <div key={student.id} className="batch-impact-row">
                    <div className="batch-student-name">{student.name}</div>
                    <div className="batch-contact-line">
                      {student.email || ''}
                      {several ? `${student.email ? ' · ' : ''}Removed from ${student.courseIds.map((id) => titles.get(id) || 'a course').join(', ')}` : ''}
                    </div>
                  </div>
                ))}
              </div>
              <label className="batch-warning-check">
                <input type="checkbox" checked={include} disabled={busy} onChange={(event) => setInclude(event.target.checked)} />
                <span>Also give access back to {count === 1 ? 'this student' : `these ${count} students`}</span>
              </label>
            </>
          ) : null}
        </div>
        <div className="legacy-modal-footer">
          <button type="button" className="legacy-btn legacy-btn-default" disabled={busy} onClick={onCancel}>Cancel</button>
          <button type="button" className="legacy-btn legacy-btn-success" disabled={busy || (!include && others === 0)} onClick={() => onConfirm(include)}>
            <Icon className="ti ti-key" />
            {busy ? 'Giving access…' : include ? `Give Access, Including ${count === 1 ? 'This Student' : `These ${count}`}` : `Give Access, Skip ${count === 1 ? 'This Student' : `These ${count}`}`}
          </button>
        </div>
      </div>
    </div>
  );
}

// What a member's access to one course is: 'active' | 'expired' | 'revoked' | 'none'.
export function accessStateOf(member, courseId) {
  const id = Number(courseId);
  if (!member.missingCourseIds.includes(id)) return 'active';
  if ((member.revokedCourseIds || []).includes(id)) return 'revoked';
  if ((member.expiredCourseIds || []).includes(id)) return 'expired';
  return 'none';
}

export const ACCESS_STATE_LABELS = { active: 'Has access', expired: 'Access expired', revoked: 'Access removed', none: 'No access' };
