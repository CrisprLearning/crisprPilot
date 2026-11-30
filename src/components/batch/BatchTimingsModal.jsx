import React, { useEffect, useRef, useState } from 'react';
import Icon from '../Icon';
import BatchTimingsEditor from './BatchTimingsEditor';
import { batchesApi } from '../../lib/batchesApi';
import { apiError } from '../../lib/api';
import { timingsDraft, timingsPayload, timingsDraftIsEmpty, validateTimings } from '../../lib/batchModel';

/**
 * "Batch Timings" of one batch: the weekly timetable and the attendance
 * notifying time. Saving sends only the timings; clearing them returns the
 * batch to "no timings" after a confirmation.
 */
export default function BatchTimingsModal({ open, batch, onClose, onSaved, showToast, onActionError }) {
  const [draft, setDraft] = useState(() => timingsDraft(null));
  const [errors, setErrors] = useState({});
  const [confirmClear, setConfirmClear] = useState(false);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const batchId = open ? batch?.id : null;

  useEffect(() => {
    if (!batchId) return;
    setDraft(timingsDraft(batch.timings));
    setErrors({});
    setConfirmClear(false);
    // The batch's timings are read once, when the modal opens for it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [batchId]);

  function change(next) {
    setDraft(next);
    setErrors({});
    setConfirmClear(false);
  }

  async function save() {
    if (busyRef.current) return;
    const found = validateTimings(draft);
    if (Object.keys(found).length > 0) {
      setErrors(found);
      return;
    }
    const clearing = timingsDraftIsEmpty(draft);
    if (clearing && batch.timings?.set && !confirmClear) {
      setConfirmClear(true);
      return;
    }
    busyRef.current = true;
    setBusy(true);
    try {
      await batchesApi.updateBatch(batch.id, { timings: timingsPayload(draft) });
      const saved = await batchesApi.getBatch(batch.id);
      showToast('success', clearing ? 'Batch Timings Cleared' : 'Batch Timings Saved',
        clearing ? `${batch.batchName} has no timings now; absentees are worked out from the first punch of the day.` : `Timings of ${batch.batchName} saved.`);
      onSaved(saved);
    } catch (err) {
      const { code, message, fields } = apiError(err, 'Could not save the batch timings.');
      if (code === 'validation_error' && fields) {
        const first = Object.values(fields)[0];
        setErrors({ general: Array.isArray(first) ? first[0] : String(first || message) });
      } else {
        onActionError(err, 'Could not save the batch timings.');
      }
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  return (
    <div className={`legacy-modal-backdrop ${open ? 'active' : ''}`} onClick={() => { if (!busy) onClose(); }}>
      <div className="legacy-modal-dialog legacy-large" role="dialog" aria-modal="true" aria-label="Batch Timings" onClick={(event) => event.stopPropagation()}>
        <div className="legacy-modal-header">
          <h3>Batch Timings</h3>
          <button type="button" className="legacy-modal-close" aria-label="Close" onClick={onClose} disabled={busy}>
            <Icon className="ti ti-close" />
          </button>
        </div>
        {open && batch && (
          <>
            <div className="legacy-modal-body form-modal">
              <div className="batch-modal-summary">
                <div className="batch-modal-title">{batch.batchName}</div>
                <div className="batch-modal-subtitle">
                  {batch.timings?.set
                    ? 'The days and hours this batch has class, and the time by which students must punch in.'
                    : 'No timings yet. Until they are set, a class day is any day on which at least one student of the batch punched in.'}
                </div>
              </div>
              <BatchTimingsEditor value={draft} onChange={change} errors={errors} disabled={busy} />
              {confirmClear && (
                <div className="batch-notice warning" role="alert" style={{ marginTop: 14 }}>
                  <Icon className="ti ti-alert" />
                  <div>
                    <strong>Clear this batch&apos;s timings?</strong>
                    <span> Attendance goes back to the earlier rule: a class day is a day somebody punched in, with no cutoff. Press Clear Timings to confirm.</span>
                  </div>
                </div>
              )}
            </div>
            <div className="legacy-modal-footer">
              <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={busy}>Cancel</button>
              <button type="button" className={`legacy-btn ${confirmClear ? 'legacy-btn-danger' : 'legacy-btn-success'}`} onClick={save} disabled={busy}>
                {busy ? 'Saving…' : confirmClear ? 'Clear Timings' : 'Save Timings'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
