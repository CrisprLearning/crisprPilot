import React, { useEffect, useRef, useState } from 'react';
import { HatGlasses } from 'lucide-react';
import Icon from '../components/Icon';
import Select from '../components/Select';
import { apiErrorMessage } from '../lib/api';
import { enableInterceptor, INTERCEPTOR_DURATIONS } from '../lib/loginAttemptsApi';
import { formatPhone } from '../lib/phone';

const durationLabel = (minutes) => (minutes < 60 ? `${minutes} minutes` : `${minutes / 60} hour${minutes === 60 ? '' : 's'}`);

/**
 * Super admins: turn on Interceptor Mode for a student or parent account
 * (Login Attempts). Spells out what it does before anything happens, and
 * asks for a reason (recorded) and an explicit acknowledgement.
 * Calls onDone(row) with the updated row once it is on.
 */
export default function LoginInterceptorDialog({ row, onClose, onDone }) {
  const [reason, setReason] = useState('');
  const [minutes, setMinutes] = useState(30);
  const [understood, setUnderstood] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const reasonRef = useRef(null);

  const app = row.type === 'parent' ? 'parent' : 'student';
  const name = row.account?.name || 'this user';
  const phone = formatPhone(row);
  const canSubmit = reason.trim().length >= 5 && understood && !busy;

  useEffect(() => {
    const timer = setTimeout(() => reasonRef.current?.focus(), 0);
    const onKey = (event) => {
      if (event.key === 'Escape' && !busy) { event.preventDefault(); onClose(); }
    };
    window.addEventListener('keydown', onKey);
    return () => { clearTimeout(timer); window.removeEventListener('keydown', onKey); };
  }, [busy, onClose]);

  async function submit() {
    if (!canSubmit) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await enableInterceptor({ type: row.type, accountId: row.account.id, reason: reason.trim(), minutes });
      onDone(updated);
    } catch (err) {
      setError(apiErrorMessage(err, 'Interceptor Mode could not be turned on.'));
      setBusy(false);
    }
  }

  return (
    <div
      className="legacy-modal-backdrop active"
      role="presentation"
      onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}
    >
      <div className="legacy-modal-dialog la-intercept-dialog" role="dialog" aria-modal="true" aria-labelledby="la-intercept-title">
        <div className="legacy-modal-header legacy-danger-header">
          <h3 id="la-intercept-title"><HatGlasses size="1em" aria-hidden="true" /> Turn On Interceptor Mode</h3>
          <button type="button" className="legacy-modal-close" aria-label="Close" onClick={onClose} disabled={busy}>
            <Icon className="ti ti-close" />
          </button>
        </div>
        <form className="form-modal" onSubmit={(event) => { event.preventDefault(); submit(); }}>
          <div className="legacy-modal-body">
            <div className="la-intercept-target">
              <strong>{name}</strong>
              <span>{phone} · {app === 'parent' ? 'Parent' : 'Student'} app</span>
            </div>

            <div className="la-intercept-warning" role="alert">
              <div className="la-intercept-warning-title"><Icon className="ti ti-alert" /> You are about to sign in as someone else</div>
              <ul>
                <li>The <strong>next passcode</strong> requested for this number on the {app} app <strong>will not be sent</strong> to {name}. It will be <strong className="la-code">0000</strong>.</li>
                <li>Whoever asks for that passcode first gets 0000. If {name} tries to sign in before you do, they will get no passcode and cannot sign in with that attempt.</li>
                <li>Signed in, you see and act as {name}, with full access to their account. Anything you do there is done as them.</li>
                <li>It covers <strong>one passcode only</strong>, then switches off by itself, whether or not anyone signs in. Unused, it switches off after the time you choose below.</li>
                <li>Your name, the time, the reason and the address the passcode was requested from are recorded and shown on this page.</li>
              </ul>
            </div>

            {error && (
              <div className="la-intercept-error" role="alert"><Icon className="ti ti-alert" /> <span>{error}</span></div>
            )}

            <label className="field-cell">
              <div className="float-field">
                <textarea
                  ref={reasonRef}
                  className="float-control"
                  rows={2}
                  maxLength={255}
                  placeholder=" "
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                />
                <span className="float-label">Reason (recorded) <span className="req">*</span></span>
              </div>
            </label>

            <label className="field-cell">
              <div className="float-field float-always">
                <Select className="float-control" value={minutes} onChange={(event) => setMinutes(Number(event.target.value))}>
                  {INTERCEPTOR_DURATIONS.map((option) => <option key={option} value={option}>{`Switch off after ${durationLabel(option)} if unused`}</option>)}
                </Select>
                <span className="float-label">If unused</span>
              </div>
            </label>

            <label className="la-intercept-ack">
              <input type="checkbox" checked={understood} onChange={(event) => setUnderstood(event.target.checked)} />
              <span>I understand that the next passcode for {name} will not reach them, and that I will be signed in as them.</span>
            </label>
          </div>
          <div className="legacy-modal-footer">
            <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={busy}>Cancel</button>
            <button type="submit" className="legacy-btn legacy-btn-danger" disabled={!canSubmit} aria-busy={busy || undefined}>
              <HatGlasses size="1em" aria-hidden="true" /> {busy ? 'Turning On…' : 'Turn On Interceptor Mode'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
