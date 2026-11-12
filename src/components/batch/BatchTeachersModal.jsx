import React, { useEffect, useMemo, useState } from 'react';
import Avatar from '../Avatar';
import Icon from '../Icon';
import MultiSelectDropdown from '../MultiSelectDropdown';
import { apiError } from '../../lib/api';
import { batchesApi } from '../../lib/batchesApi';
import { teacherKey } from '../../lib/batchModel';

const ROLE_LABELS = { instructor: 'Instructor', mentor: 'Mentor' };

/**
 * Tag the class teachers of a batch: any number of instructors and mentors.
 * Saving replaces the whole list, so an empty selection removes them all.
 */
export default function BatchTeachersModal({ open, batch, onClose, onSaved, showToast, onActionError }) {
  const [candidates, setCandidates] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [chosen, setChosen] = useState([]);
  const [busy, setBusy] = useState(false);

  const batchId = open ? batch?.id : null;
  const current = batch?.classTeachers || [];

  useEffect(() => {
    if (!batchId) return undefined;
    let cancelled = false;
    setChosen(current.map(teacherKey));
    setIsLoading(true);
    setError('');
    batchesApi.listTeacherCandidates()
      .then((rows) => { if (!cancelled) setCandidates(rows); })
      .catch((err) => {
        if (cancelled) return;
        setCandidates([]);
        setError(apiError(err, 'Could not load instructors and mentors.').message);
      })
      .finally(() => { if (!cancelled) setIsLoading(false); });
    return () => { cancelled = true; };
    // `current` is read once, when the modal opens for a batch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [batchId]);

  // Someone tagged earlier may no longer be in the pickers; keep them selectable.
  const byKey = useMemo(() => {
    const map = new Map(current.map((teacher) => [teacherKey(teacher), teacher]));
    candidates.forEach((teacher) => map.set(teacherKey(teacher), teacher));
    return map;
  }, [candidates, current]);

  const optionKeys = useMemo(
    () => [...byKey.values()].sort((a, b) => a.name.localeCompare(b.name)).map(teacherKey),
    [byKey],
  );
  const label = (key) => {
    const teacher = byKey.get(key);
    return teacher ? `${teacher.name} (${ROLE_LABELS[teacher.type] || teacher.type})` : key;
  };

  const before = current.map(teacherKey).sort().join('|');
  const unchanged = [...chosen].sort().join('|') === before;

  async function save() {
    if (busy) return;
    setBusy(true);
    try {
      const teachers = chosen.map((key) => byKey.get(key)).filter(Boolean);
      const saved = await batchesApi.setClassTeachers(batch.id, teachers);
      showToast(
        'success',
        teachers.length === 0 ? 'Class Teachers Removed' : 'Class Teachers Saved',
        teachers.length === 0
          ? `${batch.batchName} no longer has a class teacher.`
          : `${teachers.map((teacher) => teacher.name).join(', ')} ${teachers.length === 1 ? 'is' : 'are'} now tagged to ${batch.batchName}.`,
      );
      onSaved(saved);
    } catch (err) {
      onActionError(err, 'Could not save the class teachers.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={`legacy-modal-backdrop ${open ? 'active' : ''}`} onClick={onClose}>
      <div className="legacy-modal-dialog" role="dialog" aria-modal="true" aria-label="Class Teachers" onClick={(event) => event.stopPropagation()}>
        <div className="legacy-modal-header">
          <h3>Class Teachers</h3>
          <button type="button" className="legacy-modal-close" aria-label="Close" onClick={onClose}>
            <Icon className="ti ti-close" />
          </button>
        </div>
        {open && batch && (
          <>
            <div className="legacy-modal-body form-modal">
              <div className="batch-modal-summary">
                <div className="batch-modal-title">{batch.batchName}</div>
                <div className="batch-modal-subtitle">Tag one or more instructors or mentors as this batch&apos;s class teachers.</div>
              </div>

              {error ? (
                <div className="batch-empty-panel" role="alert">{error}</div>
              ) : (
                <div className="float-field float-always batch-teacher-field">
                  <MultiSelectDropdown
                    value={chosen}
                    onChange={setChosen}
                    options={optionKeys}
                    getLabel={label}
                    allLabel={isLoading ? 'Loading…' : 'Select class teachers'}
                    plural="class teachers"
                    searchPlaceholder="Search by name…"
                    buttonClassName="float-control"
                    disabled={isLoading}
                    panelZIndex={10050}
                  />
                  <span className="float-label">Class Teachers</span>
                </div>
              )}

              <div className="batch-teacher-chosen">
                {chosen.length === 0 ? (
                  <div className="batch-empty-panel">No class teacher is tagged.</div>
                ) : chosen.map((key) => {
                  const teacher = byKey.get(key);
                  if (!teacher) return null;
                  return (
                    <div key={key} className="batch-teacher-row">
                      <Avatar src={teacher.photo} name={teacher.name} className="ct-avatar" />
                      <div className="batch-teacher-row-text">
                        <div className="ct-teacher-name">{teacher.name}</div>
                        <div className="ct-teacher-role">{[ROLE_LABELS[teacher.type], teacher.mobile].filter(Boolean).join(' · ')}</div>
                      </div>
                      <button type="button" className="batch-link-button danger" aria-label={`Remove ${teacher.name}`} onClick={() => setChosen((keys) => keys.filter((item) => item !== key))}>
                        Remove
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
            <div className="legacy-modal-footer">
              <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose}>Cancel</button>
              <button type="button" className="legacy-btn legacy-btn-success" disabled={busy || unchanged || Boolean(error)} onClick={save}>
                {busy ? 'Saving…' : 'Save'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
