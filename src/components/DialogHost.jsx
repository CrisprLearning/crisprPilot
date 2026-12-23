import React, { useEffect, useRef, useState } from 'react';
import Icon from './Icon';

/**
 * In-app replacements for window.alert / window.confirm / window.prompt,
 * drawn with the shared legacy-modal chrome. Each helper returns a promise,
 * so call sites read like the native versions with an `await`:
 *
 *   if (!(await confirmDialog({ title: 'Delete note', message: '…', danger: true }))) return;
 *   await alertDialog({ title: 'Pop-up blocked', message: '…' });
 *   const url = await promptDialog({ title: 'Insert link', label: 'URL' });
 *
 * A confirmation that advises against what it asks about passes
 * `defaultCancel: true`: the cancel button (the safe choice) then has the
 * focus, so Enter keeps things as they are.
 *
 * A confirmation that does the work itself passes `onConfirm`: the dialog
 * stays open with a busy button (`busyLabel`) while it runs, closes when it
 * finishes, and stays open when it throws or returns false (the caller has
 * already said what went wrong), so the person can try again or cancel:
 *
 *   await confirmDialog({
 *     title: 'Freeze batch', message: '…', danger: true, busyLabel: 'Freezing…',
 *     onConfirm: async () => { try { await api.freeze(id); } catch (e) { showToast('error', …); return false; } },
 *   });
 *
 * `tone: 'success'` draws the confirm button green (an undo, a restore).
 *
 * <DialogHost /> is mounted once at the app root; requests made while a
 * dialog is open queue up and show one after another.
 */

let enqueue = null;
let nextId = 0;
const pending = [];

function open(kind, options) {
  return new Promise((resolve) => {
    const request = { kind, ...options, id: ++nextId, resolve };
    if (enqueue) enqueue(request);
    else pending.push(request);
  });
}

export const confirmDialog = (options) => open('confirm', options);
export const alertDialog = (options) => open('alert', options);
export const promptDialog = (options) => open('prompt', options);

// 'ti-lock' is a themify icon; a full class list ('fa fa-sign-out') is used as is.
const iconClass = (name) => (/\s/.test(name) ? name : `ti ${name}`);

const DEFAULTS = {
  confirm: { title: 'Please Confirm', icon: 'ti-help-alt', confirmLabel: 'Confirm', cancel: false },
  alert: { title: 'Notice', icon: 'ti-info-alt', confirmLabel: 'OK', cancel: undefined },
  prompt: { title: 'Enter a Value', icon: 'ti-pencil', confirmLabel: 'OK', cancel: null },
};

export default function DialogHost() {
  const [queue, setQueue] = useState([]);
  const current = queue[0];

  useEffect(() => {
    enqueue = (request) => setQueue((q) => [...q, request]);
    if (pending.length) setQueue((q) => [...q, ...pending.splice(0)]);
    return () => { enqueue = null; };
  }, []);

  if (!current) return null;

  const close = (result) => {
    current.resolve(result);
    setQueue((q) => q.slice(1));
  };

  // Key on the request so each one gets fresh input/focus state.
  return <Dialog key={current.id} request={current} onClose={close} />;
}

function Dialog({ request, onClose }) {
  const defaults = DEFAULTS[request.kind];
  const isPrompt = request.kind === 'prompt';
  const hasCancel = request.kind !== 'alert';
  const danger = !!request.danger;
  const [value, setValue] = useState(request.defaultValue ?? '');
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const confirmRef = useRef(null);
  const cancelRef = useRef(null);
  const inputRef = useRef(null);

  const cancel = () => { if (!busyRef.current) onClose(defaults.cancel); };
  const confirm = async () => {
    if (busyRef.current) return;
    const result = isPrompt ? value : request.kind === 'confirm' ? true : undefined;
    if (typeof request.onConfirm !== 'function') { onClose(result); return; }
    busyRef.current = true;
    setBusy(true);
    let done = false;
    try {
      done = (await request.onConfirm(result)) !== false;
    } catch {
      done = false;
    }
    busyRef.current = false;
    if (done) onClose(result);
    else setBusy(false);
  };

  useEffect(() => {
    // Focus after the current key event finishes: when Enter closes one dialog
    // and the next queued one mounts, an immediate focus would let that same
    // keypress activate (and dismiss) the new dialog's button.
    const focusTimer = setTimeout(() => (isPrompt ? inputRef.current : (request.defaultCancel && hasCancel ? cancelRef.current : confirmRef.current))?.focus(), 0);
    const onKey = (e) => {
      // Captured first and stopped here: Escape dismisses this dialog only,
      // not the drawer or modal it was opened from.
      if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); cancel(); }
    };
    window.addEventListener('keydown', onKey, true);
    // Browser Back / Forward while the dialog is open: dismiss it, so a
    // question about one page is never left standing over another.
    window.addEventListener('popstate', cancel);
    return () => {
      clearTimeout(focusTimer);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('popstate', cancel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const icon = request.icon || (danger ? 'ti-alert' : defaults.icon);

  return (
    <div className="legacy-modal-backdrop active app-dialog-backdrop" onClick={cancel}>
      <div
        className="legacy-modal-dialog legacy-confirm"
        role={hasCancel ? 'dialog' : 'alertdialog'}
        aria-modal="true"
        aria-labelledby="app-dialog-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className={`legacy-modal-header ${danger ? 'legacy-danger-header' : ''}`}>
          <h3 id="app-dialog-title"><Icon className={iconClass(icon)} /> {request.title || defaults.title}</h3>
          <button type="button" className="legacy-modal-close" aria-label="Close" onClick={cancel} disabled={busy}>
            <Icon className="ti ti-close" />
          </button>
        </div>
        <form
          className="form-modal"
          onSubmit={(e) => { e.preventDefault(); confirm(); }}
        >
          <div className="legacy-modal-body app-dialog-body">
            {request.message && <p className="legacy-confirm-copy app-dialog-copy">{request.message}</p>}
            {isPrompt && (
              <label className="field-cell">
                <div className="float-field">
                  <input
                    ref={inputRef}
                    className="float-control"
                    type={request.inputType || 'text'}
                    placeholder=" "
                    value={value}
                    onChange={(e) => setValue(e.target.value)}
                  />
                  <span className="float-label">{request.label || 'Value'}</span>
                </div>
              </label>
            )}
          </div>
          <div className="legacy-modal-footer">
            {hasCancel && (
              <button ref={cancelRef} type="button" className="legacy-btn legacy-btn-default" onClick={cancel} disabled={busy}>
                {request.cancelLabel || 'Cancel'}
              </button>
            )}
            <button
              ref={confirmRef}
              type="submit"
              className={`legacy-btn ${request.tone === 'success' ? 'legacy-btn-success' : danger ? 'legacy-btn-danger' : 'legacy-btn-primary'}`}
              disabled={busy || (isPrompt && request.required !== false && !value.trim())}
              aria-busy={busy || undefined}
            >
              {request.confirmIcon && <Icon className={iconClass(request.confirmIcon)} />} {busy && request.busyLabel ? request.busyLabel : (request.confirmLabel || defaults.confirmLabel)}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
