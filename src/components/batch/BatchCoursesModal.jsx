import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Icon from '../Icon';
import SelectDropdown from '../SelectDropdown';
import { apiError } from '../../lib/api';
import { batchesApi } from '../../lib/batchesApi';
import { plural } from '../../lib/batchModel';

const OUTCOMES = [
  { key: 'revoked', title: 'Lose access', tone: 'revoked' },
  { key: 'kept', title: 'Keep access', tone: 'kept' },
  { key: 'no_access', title: 'Had no access', tone: '' },
];

// What the unlink confirmation says, for each way it can turn out: someone
// loses access, the students who have it all keep it, nobody had it, or the
// batch has no students.
function unlinkCopy(preview, batchName) {
  const course = preview.course.title;
  const kind = String(preview.course.typeLabel || 'course').toLowerCase();
  const { revokeCount, keptCount, members } = preview;
  const keepers = `${plural(keptCount, 'student')} ${keptCount === 1 ? 'keeps' : 'keep'} it, having bought it or being in another batch that has it`;

  if (revokeCount > 0) {
    return {
      tone: 'danger',
      title: `${plural(revokeCount, 'student')} of ${batchName} will lose access to ${course}.`,
      body: ` It disappears from ${revokeCount === 1 ? 'that student\'s' : 'their'} app straight away.${keptCount > 0 ? ` ${keepers}.` : ''}`,
    };
  }
  if (members === 0) {
    return {
      tone: 'info',
      title: `${batchName} has no students, so nobody loses access.`,
      body: ` Only the link between the batch and the ${kind} is removed.`,
    };
  }
  if (keptCount > 0) {
    return {
      tone: 'info',
      title: `No student of ${batchName} loses access to ${course}.`,
      body: ` ${keepers}. Only the link between the batch and the ${kind} is removed.`,
    };
  }
  return {
    tone: 'info',
    title: `No student of ${batchName} has access to ${course}, so nobody loses anything.`,
    body: ` Only the link between the batch and the ${kind} is removed.`,
  };
}

function keptReason(student) {
  if (student.reason === 'purchased') return 'Bought it themselves';
  if (student.reason === 'other_batch') return student.viaBatch ? `Also in ${student.viaBatch}` : 'Also in another batch';
  return '';
}

/**
 * The courses and test series a batch is linked to.
 *
 * Linking one enrolls every student who is in the batch right now. Unlinking
 * it takes that access away again, so it goes through a confirmation that
 * shows who loses the course and who keeps it.
 */
export default function BatchCoursesModal({ open, batch, onClose, onChanged, showToast, onActionError }) {
  const [catalog, setCatalog] = useState([]);
  const [catalogError, setCatalogError] = useState('');
  const [isCatalogLoading, setIsCatalogLoading] = useState(false);
  const [choice, setChoice] = useState('');
  const [busy, setBusy] = useState(false);
  // Set while a link or unlink is on its way, so a second click in the same tick does nothing.
  const busyRef = useRef(false);
  const [unlink, setUnlink] = useState(null); // { course, preview, isLoading, error }

  const batchId = open ? batch?.id : null;
  const linked = batch?.enrolledCourses || [];
  const frozen = Boolean(batch?.isFrozen || batch?.isArchived);

  const loadCatalog = useCallback(async () => {
    setIsCatalogLoading(true);
    setCatalogError('');
    try {
      setCatalog(await batchesApi.listCatalog());
    } catch (err) {
      setCatalog([]);
      setCatalogError(apiError(err, 'Could not load courses and test series.').message);
    } finally {
      setIsCatalogLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!batchId) return;
    setChoice('');
    setUnlink(null);
    loadCatalog();
  }, [batchId, loadCatalog]);

  const options = useMemo(() => {
    const taken = new Set(linked.map((course) => String(course.id)));
    return catalog
      .filter((item) => !taken.has(String(item.id)))
      .map((item) => ({ value: String(item.id), label: item.title, meta: [item.typeLabel, item.code].filter(Boolean).join(' · ') }));
  }, [catalog, linked]);

  async function link() {
    const course = catalog.find((item) => String(item.id) === choice);
    if (!course || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const { candidatesEnrolled } = await batchesApi.linkCourse(batch.id, course.id);
      showToast('success', `${course.typeLabel} Linked`, `${course.title} is now linked to ${batch.batchName}; ${plural(candidatesEnrolled, 'student')} got access.`);
      setChoice('');
      onChanged();
    } catch (err) {
      onActionError(err, 'Could not link the course.');
      // Refused as not a course or test series: the list on screen is out of date.
      if (apiError(err).code === 'catalog_type_not_linkable') { setChoice(''); loadCatalog(); }
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function openUnlink(course) {
    setUnlink({ course, preview: null, isLoading: true, error: '' });
    try {
      const preview = await batchesApi.previewUnlinkCourse(batch.id, course.id);
      setUnlink({ course, preview, isLoading: false, error: '' });
    } catch (err) {
      setUnlink({ course, preview: null, isLoading: false, error: apiError(err, 'Could not work out who would lose access.').message });
    }
  }

  async function confirmUnlink() {
    if (!unlink?.preview || busyRef.current) return;
    const { course } = unlink;
    busyRef.current = true;
    setBusy(true);
    try {
      const result = await batchesApi.unlinkCourse(batch.id, course.id);
      const outcome = result.unenrolledCount > 0 ? `${plural(result.unenrolledCount, 'student')} lost access` : 'nobody lost access';
      const kept = result.keptCount > 0 ? `, ${plural(result.keptCount, 'student')} kept it` : '';
      showToast('success', `${course.typeLabel} Unlinked`, `${course.title} was removed from ${batch.batchName}; ${outcome}${kept}.`);
      setUnlink(null);
      onChanged();
    } catch (err) {
      setUnlink(null);
      onActionError(err, 'Could not unlink the course.');
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  const preview = unlink?.preview;
  const copy = preview ? unlinkCopy(preview, batch?.batchName || 'this batch') : null;

  return (
    <>
      <div className={`legacy-modal-backdrop is-drawer drawer-wide ${open ? 'active' : ''}`} onClick={onClose}>
        <div className="legacy-modal-dialog legacy-large" role="dialog" aria-modal="true" aria-label="Manage Courses" onClick={(event) => event.stopPropagation()}>
          <div className="legacy-modal-header">
            <h3>Manage Courses &amp; Test Series</h3>
            <button type="button" className="legacy-modal-close" aria-label="Close" onClick={onClose}>
              <Icon className="ti ti-close" />
            </button>
          </div>
          <div className="legacy-modal-body form-modal">
            {open && batch ? (
              <>
                <div className="batch-modal-summary">
                  <div className="batch-modal-title">{batch.batchName}</div>
                  <div className="batch-modal-subtitle">
                    Linking a course gives access to the {plural(batch.mappedCandidates, 'student')} in the batch today. Students added later are given access separately.
                  </div>
                </div>

                <div className="asset-form-section">
                  <div className="asset-form-section-title"><Icon className="ti ti-plus" /> Link a Course or Test Series</div>
                  {catalogError ? (
                    <div className="batch-empty-panel" role="alert">
                      <p>{catalogError}</p>
                      <button type="button" className="legacy-btn legacy-btn-default" onClick={loadCatalog}>
                        <Icon className="ti ti-reload" /> Retry
                      </button>
                    </div>
                  ) : (
                    <div className="batch-course-toolbar">
                      <div className="float-field float-always">
                        <SelectDropdown
                          value={choice}
                          onChange={setChoice}
                          options={options}
                          placeholder={isCatalogLoading ? 'Loading…' : options.length === 0 ? 'Everything is already linked' : 'Select a course or test series'}
                          searchable
                          searchPlaceholder="Search by title or code…"
                          buttonClassName="float-control"
                          ariaLabel="Course or test series"
                          disabled={isCatalogLoading || frozen || options.length === 0}
                          panelZIndex={10050}
                        />
                        <span className="float-label">Course / Test Series</span>
                      </div>
                      <button type="button" className="legacy-btn legacy-btn-success" onClick={link} disabled={frozen || busy || !choice} title={frozen ? 'Batch is frozen. Unfreeze it to make changes.' : undefined}>
                        {busy && !unlink ? 'Linking…' : 'Link & Give Access'}
                      </button>
                    </div>
                  )}
                </div>

                <div className="asset-form-section">
                  <div className="asset-form-section-title"><Icon className="ti ti-book" /> Linked to This Batch</div>
                  {linked.length > 0 ? (
                    <div className="batch-course-cards">
                      {linked.map((course) => (
                        <div key={course.id} className="batch-course-card">
                          <div className="batch-course-card-info">
                            <span className="batch-course-card-icon"><Icon className={`ti ${course.type === 2 ? 'ti-clipboard' : 'ti-book'}`} /></span>
                            <div>
                              <div className="batch-course-card-title">{course.title}</div>
                              <div className="batch-course-card-meta">{course.typeLabel}{course.code ? ` · ${course.code}` : ''}</div>
                            </div>
                          </div>
                          <button
                            type="button"
                            className="legacy-btn legacy-btn-small batch-course-revoke"
                            onClick={() => openUnlink(course)}
                            disabled={frozen || busy}
                            title={frozen ? 'Batch is frozen. Unfreeze it to make changes.' : undefined}
                          >
                            Unlink
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="batch-empty-panel">No course or test series is linked to this batch.</div>
                  )}
                </div>
              </>
            ) : null}
          </div>
        </div>
      </div>

      <div className={`legacy-modal-backdrop ${unlink ? 'active' : ''}`} onClick={() => !busy && setUnlink(null)}>
        <div className="legacy-modal-dialog legacy-large" role="alertdialog" aria-modal="true" aria-label="Unlink course" onClick={(event) => event.stopPropagation()}>
          <div className="legacy-modal-header legacy-danger-header">
            <h3>Unlink {unlink?.course.typeLabel || 'Course'}</h3>
            <button type="button" className="legacy-modal-close" aria-label="Close" onClick={() => !busy && setUnlink(null)}>
              <Icon className="ti ti-close" />
            </button>
          </div>
          <div className="legacy-modal-body">
            {unlink?.isLoading && <div className="batch-empty-panel">Checking who would lose access…</div>}
            {unlink?.error && <div className="batch-empty-panel" role="alert">{unlink.error}</div>}
            {preview && (
              <>
                <div className={`batch-notice ${copy.tone}`} role="alert">
                  <Icon className={`ti ${copy.tone === 'danger' ? 'ti-alert' : 'ti-info-alt'}`} />
                  <div>
                    <strong>{copy.title}</strong>
                    <span>{copy.body}</span>
                  </div>
                </div>

                <div className="batch-impact-tiles">
                  <div className="batch-impact-tile revoked">
                    <span className="batch-impact-number">{preview.revokeCount}</span>
                    <span className="batch-impact-label">lose access</span>
                  </div>
                  <div className="batch-impact-tile kept">
                    <span className="batch-impact-number">{preview.keptCount}</span>
                    <span className="batch-impact-label">keep access</span>
                  </div>
                  <div className="batch-impact-tile">
                    <span className="batch-impact-number">{preview.noAccessCount}</span>
                    <span className="batch-impact-label">had no access</span>
                  </div>
                  <div className="batch-impact-tile">
                    <span className="batch-impact-number">{preview.members}</span>
                    <span className="batch-impact-label">students in batch</span>
                  </div>
                </div>

                {OUTCOMES.map((outcome) => {
                  const students = preview.students.filter((student) => student.outcome === outcome.key);
                  if (students.length === 0) return null;
                  return (
                    <div key={outcome.key} className="batch-impact-group">
                      <div className={`batch-impact-group-title ${outcome.tone}`}>{outcome.title} ({students.length})</div>
                      <div className="batch-impact-list">
                        {students.map((student) => (
                          <div key={student.id} className="batch-impact-row">
                            <div className="batch-student-name">{student.name}</div>
                            <div className="batch-contact-line">{[student.email, keptReason(student)].filter(Boolean).join(' · ') || '—'}</div>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
                {preview.members > preview.students.length && (
                  <div className="batch-contact-line">Showing the first {preview.students.length} of {preview.members} students.</div>
                )}
              </>
            )}
          </div>
          <div className="legacy-modal-footer">
            <button type="button" className="legacy-btn legacy-btn-default" disabled={busy} onClick={() => setUnlink(null)}>Cancel</button>
            <button type="button" className="legacy-btn legacy-btn-danger" disabled={busy || !preview} onClick={confirmUnlink}>
              <Icon className="ti ti-na" />
              {busy ? 'Unlinking…' : preview?.revokeCount > 0 ? `Unlink and Revoke for ${plural(preview.revokeCount, 'Student')}` : 'Unlink'}
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
