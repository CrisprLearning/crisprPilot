import React, { useEffect, useState } from 'react';
import DateInput from '../DatePicker';
import { Link } from 'react-router-dom';
import { SCREENING_RESULTS } from '../../lib/admissionsApi';
import Icon from '../Icon';
import { instituteDateFormat } from '../../lib/instituteTime';

// The admission dialogs use the console's shared modal chrome (legacy-modal-*),
// float-label fields (form-modal / asset-form-grid) and legacy-btn buttons, the
// same as the Orders and Batch dialogs.

function useEscape(onClose, disabled) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !disabled) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, disabled]);
}

function formatDate(value) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : instituteDateFormat({ day: 'numeric', month: 'short', year: 'numeric' }).format(date);
}

export function FieldError({ children }) {
  return children ? <span className="field-error" role="alert">{children}</span> : null;
}

/**
 * One float-label field. `type` is 'textarea', 'date' or a text input type;
 * `children` replaces the control (for a Select).
 */
export function Field({ label, required, error, full, type = 'text', value, onChange, disabled, maxLength, placeholder, rows = 3, autoFocus, children }) {
  const always = type === 'date' || Boolean(children) || Boolean(placeholder);
  const classes = `float-field${type === 'textarea' ? ' float-textarea' : ''}${always ? ' float-always' : ''}${error ? ' has-error' : ''}`;
  return (
    <label className={`field-cell${full ? ' full-span' : ''}`}>
      <div className={classes}>
        {children || (type === 'textarea' ? (
          <textarea className="float-control" rows={rows} placeholder=" " maxLength={maxLength} value={value} disabled={disabled} autoFocus={autoFocus} onChange={(e) => onChange(e.target.value)} />
        ) : ['date', 'month', 'time', 'datetime-local'].includes(type) ? (
          <DateInput type={type} className="float-control" value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} />
        ) : (
          <input type={type} className="float-control" placeholder={placeholder || ' '} maxLength={maxLength} value={value} disabled={disabled} autoFocus={autoFocus} onChange={(e) => onChange(e.target.value)} />
        ))}
        <span className="float-label">{label}{required && <> <span className="req">*</span></>}</span>
      </div>
      <FieldError>{error}</FieldError>
    </label>
  );
}

/** A centred dialog. `footer` holds its legacy-btn buttons. */
export function Modal({ title, icon, danger, busy, onClose, children, footer }) {
  useEscape(onClose, busy);
  return (
    <div className="legacy-modal-backdrop active" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div className="legacy-modal-dialog adm-dialog" role="dialog" aria-modal="true" aria-label={title}>
        <div className={`legacy-modal-header ${danger ? 'legacy-danger-header' : ''}`}>
          <h3><Icon className={`ti ${icon}`} /> {title}</h3>
          <button type="button" className="legacy-modal-close" aria-label="Close" disabled={busy} onClick={onClose}><Icon className="ti ti-close" /></button>
        </div>
        <div className="form-modal">
          <div className="legacy-modal-body">{children}</div>
          <div className="legacy-modal-footer">{footer}</div>
        </div>
      </div>
    </div>
  );
}

/** A side drawer, for flows with more to fill in or read. */
export function Drawer({ title, icon, wide, busy, onClose, children, footer }) {
  useEscape(onClose, busy);
  return (
    <div className={`crispr-modal-backdrop active is-drawer${wide ? ' drawer-wide' : ''}`} role="presentation" onClick={() => { if (!busy) onClose(); }}>
      <div className="crispr-modal-dialog" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="crispr-modal-header">
          <h3><Icon className={`ti ${icon}`} /> {title}</h3>
          <button type="button" className="crispr-modal-close" aria-label="Close" disabled={busy} onClick={onClose}><Icon className="ti ti-close" /></button>
        </div>
        <div className="crispr-modal-body form-modal">{children}</div>
        {footer && <div className="legacy-modal-footer">{footer}</div>}
      </div>
    </div>
  );
}

/** A confirmation that takes a note or a reason. */
export function NoteModal({ title, icon, danger, lead, label, required, confirmLabel, busy, onClose, onConfirm }) {
  const [note, setNote] = useState('');
  const missing = required && !note.trim();
  return (
    <Modal
      title={title}
      icon={icon}
      danger={danger}
      busy={busy}
      onClose={onClose}
      footer={(
        <>
          <button type="button" className="legacy-btn legacy-btn-default" disabled={busy} onClick={onClose}>Cancel</button>
          <button type="button" className={`legacy-btn ${danger ? 'legacy-btn-danger' : 'legacy-btn-primary'}`} disabled={busy || missing} onClick={() => onConfirm(note.trim())}>
            <Icon className={`ti ${icon}`} /> {busy ? 'Working…' : confirmLabel}
          </button>
        </>
      )}
    >
      <p className="field-static-label adm-dialog-lead">{lead}</p>
      <div className="asset-form-grid">
        <Field full type="textarea" label={label} required={required} maxLength={240} value={note} disabled={busy} autoFocus onChange={setNote} />
      </div>
    </Modal>
  );
}

/** Records Pass / Fail / Pending; a Fail can also mark the student Rejected, with a reason. */
export function ScreeningModal({ rows, busy, onClose, onConfirm }) {
  const [result, setResult] = useState(rows.length === 1 ? rows[0].screeningResult : 'pass');
  const [reject, setReject] = useState(false);
  const [reason, setReason] = useState('');
  const who = rows.length === 1 ? rows[0].name : `${rows.length} students`;
  const rejecting = result === 'fail' && reject;

  return (
    <Modal
      title="Screening Result"
      icon="ti-check-box"
      busy={busy}
      onClose={onClose}
      footer={(
        <>
          <button type="button" className="legacy-btn legacy-btn-default" disabled={busy} onClick={onClose}>Cancel</button>
          <button type="button" className="legacy-btn legacy-btn-primary" disabled={busy || (rejecting && !reason.trim())} onClick={() => onConfirm({ result, reject: rejecting, reason: rejecting ? reason.trim() : '' })}>
            <Icon className="ti ti-check" /> {busy ? 'Saving…' : 'Save Result'}
          </button>
        </>
      )}
    >
      <p className="field-static-label adm-dialog-lead">Interview or exam result for <strong>{who}</strong>. The screening itself happens outside this system.</p>
      <div className="adm-choice" role="radiogroup" aria-label="Screening result">
        {Object.entries(SCREENING_RESULTS).map(([value, label]) => (
          <label key={value} className={`adm-choice-item${result === value ? ' is-selected' : ''}`}>
            <input type="radio" name="adm-result" checked={result === value} disabled={busy} onChange={() => setResult(value)} />
            {label}
          </label>
        ))}
      </div>
      {result === 'fail' && (
        <>
          <label className="adm-checkline">
            <input type="checkbox" checked={reject} disabled={busy} onChange={(e) => setReject(e.target.checked)} />
            <span>Also mark as Rejected. Without this the student just stays in the Interest Pool.</span>
          </label>
          {reject && (
            <div className="asset-form-grid">
              <Field full type="textarea" label="Reason for Rejecting" required maxLength={240} value={reason} disabled={busy} onChange={setReason} />
            </div>
          )}
        </>
      )}
      {result === 'pass' && <p className="field-hint">Passed students stay in the Interest Pool until you use Move to Shortlist.</p>}
    </Modal>
  );
}

/** Picks an active batch of the course for one or more paid students. */
export function AddToBatchModal({ rows, course, batches, busy, onClose, onConfirm }) {
  const [batchId, setBatchId] = useState(null);
  const chosen = batches.find((b) => b.id === batchId);
  const seatsLeft = (batch) => (batch.capacity === null || batch.capacity === undefined ? null : Math.max(0, batch.capacity - batch.mappedCount));
  const who = rows.length === 1 ? rows[0].name : `${rows.length} students`;

  return (
    <Modal
      title="Add to Batch"
      icon="ti-layout-grid2"
      busy={busy}
      onClose={onClose}
      footer={(
        <>
          <button type="button" className="legacy-btn legacy-btn-default" disabled={busy} onClick={onClose}>Cancel</button>
          <button type="button" className="legacy-btn legacy-btn-primary" disabled={!chosen || busy} onClick={() => onConfirm(chosen)}>
            <Icon className="ti ti-plus" /> {busy ? 'Adding…' : `Add ${rows.length === 1 ? 'Student' : `${rows.length} Students`}`}
          </button>
        </>
      )}
    >
      <p className="field-static-label adm-dialog-lead">Choose an active batch for <strong>{who}</strong>{course ? ` in ${course.title}` : ''}.</p>
      {batches.length === 0 ? (
        <p className="field-hint">
          No active batch has this course. Add the course to a batch in <Link to="/batch">Batch Management</Link> first.
        </p>
      ) : (
        <div className="adm-batch-list" role="radiogroup" aria-label="Active batches">
          {batches.map((batch) => {
            const left = seatsLeft(batch);
            const short = left !== null && left < rows.length;
            return (
              <label key={batch.id} className={`adm-batch${batchId === batch.id ? ' adm-batch-selected' : ''}${short ? ' adm-batch-full' : ''}`}>
                <input type="radio" name="adm-batch" checked={batchId === batch.id} disabled={short || busy} onChange={() => setBatchId(batch.id)} />
                <span className="adm-batch-info">
                  <strong>{batch.name}</strong>
                  <span>{[formatDate(batch.dateStart), formatDate(batch.dateEnd)].filter(Boolean).join(' to ')}</span>
                </span>
                <span className="adm-batch-seats">
                  {left === null
                    ? `${batch.mappedCount} students`
                    : left === 0
                      ? 'Full'
                      : short
                        ? `Only ${left} seat${left === 1 ? '' : 's'} left`
                        : `${batch.mappedCount} of ${batch.capacity} seats`}
                </span>
              </label>
            );
          })}
        </div>
      )}
    </Modal>
  );
}
