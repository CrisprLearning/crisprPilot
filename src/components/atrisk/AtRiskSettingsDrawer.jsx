import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from '../Icon';
import { apiError, apiFieldErrors } from '../../lib/api';
import { loadSettings, saveSettingsGroup } from '../../lib/settingsApi';
import './atRisk.css';

// The thresholds of the At-Risk Radar: the `atRisk` group of the Settings API
// (crispr-api docs/AT_RISK_API.md). Whole numbers. Saving needs settings.edit.
const GROUPS = [
  { title: 'Attendance', fields: [
    ['attendanceDays', 'Class Days to Look At', 'The latest class days that are counted.'],
    ['attendanceWatchPercent', 'Watch Below (%)', 'Attendance under this is on watch.'],
    ['attendanceRiskPercent', 'At Risk Below (%)', 'Attendance under this is at risk.'],
    ['attendanceWatchStreak', 'Watch After Absences in a Row', ''],
    ['attendanceRiskStreak', 'At Risk After Absences in a Row', ''],
  ] },
  { title: 'Test Scores', fields: [
    ['testsRecent', 'Latest Tests to Average', ''],
    ['testsDropWatch', 'Watch: Points Below Own Average', ''],
    ['testsDropRisk', 'At Risk: Points Below Own Average', ''],
    ['testsBelowBatchWatch', 'Watch: Points Below Batch Average', ''],
    ['testsBelowBatchRisk', 'At Risk: Points Below Batch Average', ''],
  ] },
  { title: 'Daily Practice', fields: [
    ['practiceDays', 'Days to Look At', ''],
    ['practiceWatchBelow', 'Watch Below (days practised)', ''],
    ['practiceRiskBelow', 'At Risk Below (days practised)', '1 means no practice at all.'],
  ] },
  { title: 'Leaves', fields: [
    ['leaveDays', 'Days to Look At', ''],
    ['leaveWatchDays', 'Watch From (leave days)', ''],
    ['leaveRiskDays', 'At Risk From (leave days)', ''],
  ] },
  { title: 'Fee Dues', fields: [
    ['feeWatchDays', 'Watch From (days overdue)', ''],
    ['feeRiskDays', 'At Risk From (days overdue)', ''],
  ] },
  { title: 'App Activity', fields: [
    ['inactivityWatchDays', 'Watch From (days inactive)', ''],
    ['inactivityRiskDays', 'At Risk From (days inactive)', ''],
  ] },
  { title: 'Overall Risk', note: 'A signal on watch counts its weight, one at risk twice its weight. A weight of 0 leaves a signal out.', fields: [
    ['weightAttendance', 'Weight: Attendance', ''],
    ['weightTests', 'Weight: Test Scores', ''],
    ['weightPractice', 'Weight: Daily Practice', ''],
    ['weightLeaves', 'Weight: Leaves', ''],
    ['weightFees', 'Weight: Fee Dues', ''],
    ['weightActivity', 'Weight: App Activity', ''],
    ['mediumPoints', 'Medium From (points)', ''],
    ['highPoints', 'High From (points)', ''],
  ] },
  { title: 'Flags', fields: [
    ['resolveAfterLowDays', 'Close a Flag After Low Days in a Row', ''],
  ] },
];

/**
 * <AtRiskSettingsDrawer onClose={…} onSaved={(values) => …} showToast={showToast} />
 */
export default function AtRiskSettingsDrawer({ onClose, onSaved, showToast }) {
  const [draft, setDraft] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    let alive = true;
    loadSettings()
      .then((data) => { if (alive) setDraft(Object.fromEntries(Object.entries(data.groups?.atRisk || {}).map(([key, value]) => [key, String(value)]))); })
      .catch((err) => { if (alive) setLoadError(apiError(err, 'Could not load the thresholds.').message); });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    function onKey(event) { if (event.key === 'Escape' && !busy) onClose(); }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  async function submit(event) {
    event.preventDefault();
    if (busy || !draft) return;
    const found = {};
    const values = {};
    Object.entries(draft).forEach(([key, text]) => {
      if (!/^\d+$/.test(text.trim())) found[key] = 'Enter a whole number.';
      else values[key] = Number(text.trim());
    });
    if (Object.keys(found).length) { setErrors(found); setError('Some values are not whole numbers.'); return; }
    setBusy(true);
    setErrors({});
    setError('');
    try {
      const saved = await saveSettingsGroup('atRisk', values);
      if (showToast) showToast('success', 'Thresholds Saved', 'They apply from the next time the radar is worked out. Press Refresh to apply them now.');
      if (onSaved) onSaved(saved?.values || values);
      onClose();
    } catch (err) {
      const fields = apiFieldErrors(err);
      setErrors(fields);
      setError(Object.keys(fields).length ? 'Check the highlighted values.' : apiError(err, 'Could not save the thresholds.').message);
    } finally {
      setBusy(false);
    }
  }

  return createPortal(
    <div className="legacy-modal-backdrop is-drawer drawer-wide active arr-drawer" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
      <div className="legacy-modal-dialog" role="dialog" aria-modal="true" aria-label="At-Risk Radar thresholds" data-testid="at-risk-settings-drawer">
        <div className="legacy-modal-header">
          <h3><Icon className="ti ti-settings" /> Radar Thresholds</h3>
          <button type="button" className="legacy-modal-close" onClick={onClose} disabled={busy} aria-label="Close"><Icon className="ti ti-close" /></button>
        </div>
        <form className="form-modal" onSubmit={submit} noValidate>
          <div className="legacy-modal-body">
            {loadError ? <p className="arr-note is-error" role="alert"><Icon className="ti ti-alert" /> <span>{loadError}</span></p> : null}
            {!draft && !loadError ? <p className="arr-hint">Loading the thresholds…</p> : null}
            {draft ? GROUPS.map((group) => (
              <div key={group.title} className="asset-form-section">
                <div className="asset-form-section-title">{group.title}</div>
                {group.note ? <p className="arr-hint">{group.note}</p> : null}
                <div className="arr-settings-grid">
                  {group.fields.map(([key, label, hint]) => (
                    <label key={key} className="field-cell">
                      <div className={`float-field float-always ${errors[key] ? 'has-error' : ''}`}>
                        <input type="text" inputMode="numeric" className="float-control" maxLength={3} value={draft[key] ?? ''} onChange={(event) => { setDraft((d) => ({ ...d, [key]: event.target.value })); setDirty(true); }} aria-label={label} data-testid={`at-risk-setting-${key}`} />
                        <span className="float-label">{label}</span>
                      </div>
                      {errors[key] ? <span className="arr-field-error">{errors[key]}</span> : hint ? <small>{hint}</small> : null}
                    </label>
                  ))}
                </div>
              </div>
            )) : null}
            {error ? <p className="arr-note is-error" role="alert"><Icon className="ti ti-alert" /> <span>{error}</span></p> : null}
          </div>
          <div className="legacy-modal-footer">
            <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={busy}>Cancel</button>
            <button type="submit" className="legacy-btn legacy-btn-success" disabled={busy || !draft || !dirty} data-testid="at-risk-settings-save"><Icon className="ti ti-check" /> {busy ? 'Saving…' : 'Save Thresholds'}</button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
