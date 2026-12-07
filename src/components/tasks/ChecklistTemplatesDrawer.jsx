import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Icon from '../Icon';
import Select from '../Select';
import SelectDropdown from '../SelectDropdown';
import { confirmDialog } from '../DialogHost';
import { apiError, apiFieldErrors } from '../../lib/api';
import useSubmitOnce from '../../lib/useSubmitOnce';
import { WEEKDAYS, createChecklistTemplate, deleteChecklistTemplate, listChecklistTemplates, updateChecklistTemplate } from '../../lib/tasksApi';
import './tasks.css';

// The daily checklist (needs tasks.manage): items that come back every day, or
// on chosen weekdays, for one person or for everyone who holds a role. Each
// person sees and ticks their own copy of the day's items in My Day on Home.
const BLANK = { id: null, title: '', notes: '', targetType: 'role', targetId: '', daily: true, weekdays: [1, 2, 3, 4, 5, 6], active: true };

export default function ChecklistTemplatesDrawer({ onClose, showToast }) {
  const [templates, setTemplates] = useState(null);
  const [targets, setTargets] = useState({ roles: [], users: [] });
  const [loadError, setLoadError] = useState('');
  const [form, setForm] = useState(null); // null: the list only
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submitOnce = useSubmitOnce();
  const asking = useRef(false); // a delete confirmation is open

  const load = useCallback(() => listChecklistTemplates()
    .then((data) => { setTemplates(data.templates); setTargets(data.targets); setLoadError(''); })
    .catch((err) => setLoadError(apiError(err, 'Could not load the checklist.').message)), []);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    const onKey = (event) => { if (event.key === 'Escape' && !busy) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  const targetOptions = useMemo(() => (form?.targetType === 'user'
    ? targets.users.map((u) => ({ value: u.id, label: u.name, meta: String(u.role || '').toLowerCase().replace(/_/g, ' ') }))
    : targets.roles.map((r) => ({ value: r.name, label: r.label }))), [form?.targetType, targets]);

  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));

  function edit(template) {
    setErrors({});
    setError('');
    setForm({
      id: template.id, title: template.title, notes: template.notes || '', targetType: template.target.type, targetId: template.target.id,
      daily: template.daily, weekdays: template.daily ? BLANK.weekdays : template.weekdays, active: template.active,
    });
  }

  function toggleDay(day) {
    setForm((current) => ({ ...current, weekdays: current.weekdays.includes(day) ? current.weekdays.filter((d) => d !== day) : [...current.weekdays, day].sort() }));
  }

  function submit(event) {
    event.preventDefault();
    if (busy || !form) return;
    const next = {};
    if (!form.title.trim()) next.title = 'Say what to check.';
    if (!form.targetId) next.targetId = 'Choose who the item is for.';
    if (!form.daily && form.weekdays.length === 0) next.weekdays = 'Choose at least one day.';
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    submitOnce(save);
  }

  async function save(idempotencyKey) {
    setBusy(true);
    setError('');
    const body = {
      title: form.title.trim(), notes: form.notes.trim() || null, targetType: form.targetType, targetId: form.targetId,
      weekdays: form.daily ? [] : form.weekdays, active: form.active,
    };
    try {
      if (form.id) await updateChecklistTemplate(form.id, body, { idempotencyKey });
      else await createChecklistTemplate(body, { idempotencyKey });
      showToast?.('success', form.id ? 'Checklist Item Saved' : 'Checklist Item Added', body.title);
      setForm(null);
      await load();
    } catch (err) {
      setErrors(apiFieldErrors(err));
      setError(apiError(err, 'Could not save the checklist item.').message);
      throw err;
    } finally {
      setBusy(false);
    }
  }

  async function remove(template) {
    if (busy || asking.current) return;
    asking.current = true;
    const yes = await confirmDialog({ title: 'Delete Checklist Item', message: `Delete "${template.title}"? It stops appearing from today. Items already ticked stay ticked.`, confirmLabel: 'Delete', danger: true });
    asking.current = false;
    if (!yes) return;
    setBusy(true);
    try {
      await deleteChecklistTemplate(template.id);
      showToast?.('success', 'Checklist Item Deleted', template.title);
      if (form?.id === template.id) setForm(null);
      await load();
    } catch (err) {
      showToast?.('error', 'Could Not Delete', apiError(err, 'Could not delete the checklist item.').message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="legacy-modal-backdrop is-drawer active tk-drawer" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
      <div className="legacy-modal-dialog" role="dialog" aria-modal="true" aria-label="Daily checklist" data-testid="checklist-drawer">
        <div className="legacy-modal-header">
          <h3><Icon className="ti ti-list-check" /> Daily Checklist</h3>
          <button type="button" className="legacy-modal-close" onClick={onClose} disabled={busy} aria-label="Close"><Icon className="ti ti-close" /></button>
        </div>
        <form className="form-modal" onSubmit={submit} noValidate>
          <div className="legacy-modal-body">
            <p className="tk-note"><Icon className="ti ti-info-alt" /> <span>These items come back on their days for one person or for everyone in a role. Each person ticks their own copy in My Day on Home.</span></p>
            {loadError ? <p className="tk-note is-error" role="alert"><Icon className="ti ti-alert" /> <span>{loadError}</span></p> : null}

            {form ? (
              <div className="tk-template-form" data-testid="checklist-form">
                <label className="field-cell">
                  <div className={`float-field float-always ${errors.title ? 'has-error' : ''}`}>
                    <input type="text" className="float-control" autoFocus maxLength={200} value={form.title} onChange={(event) => set('title', event.target.value)} aria-label="Checklist item" data-testid="checklist-title" />
                    <span className="float-label">What to Check <span className="req">*</span></span>
                  </div>
                  {errors.title ? <span className="tk-field-error">{errors.title}</span> : null}
                </label>
                <label className="field-cell">
                  <div className="float-field float-always">
                    <input type="text" className="float-control" maxLength={240} value={form.notes} onChange={(event) => set('notes', event.target.value)} aria-label="Hint" />
                    <span className="float-label">Hint (optional)</span>
                  </div>
                </label>
                <div className="tk-row">
                  <div className="field-cell">
                    <div className="float-field float-always">
                      <Select className="float-control" value={form.targetType} onChange={(event) => setForm((current) => ({ ...current, targetType: event.target.value, targetId: '' }))} aria-label="For a role or a person">
                        <option value="role">Everyone in a role</option>
                        <option value="user">One person</option>
                      </Select>
                      <span className="float-label">For</span>
                    </div>
                  </div>
                  <div className="field-cell">
                    <div className={`float-field float-always ${errors.targetId ? 'has-error' : ''}`}>
                      <SelectDropdown buttonClassName="float-control" value={form.targetId} onChange={(value) => set('targetId', value)} options={targetOptions} placeholder={form.targetType === 'user' ? 'Choose a person' : 'Choose a role'} searchable panelZIndex={10050} ariaLabel={form.targetType === 'user' ? 'Person' : 'Role'} />
                      <span className="float-label">{form.targetType === 'user' ? 'Person' : 'Role'} <span className="req">*</span></span>
                    </div>
                    {errors.targetId ? <span className="tk-field-error">{errors.targetId}</span> : null}
                  </div>
                </div>
                <label className="tk-check-line">
                  <input type="checkbox" checked={form.daily} onChange={(event) => set('daily', event.target.checked)} data-testid="checklist-daily" /> Every day
                </label>
                {!form.daily ? (
                  <div className="field-cell">
                    <div className="tk-days" role="group" aria-label="Days of the week">
                      {WEEKDAYS.map((label, day) => (
                        <button key={label} type="button" className={`legacy-btn legacy-btn-small ${form.weekdays.includes(day) ? 'legacy-btn-primary is-on' : 'legacy-btn-default'}`} aria-pressed={form.weekdays.includes(day)} onClick={() => toggleDay(day)}>{label}</button>
                      ))}
                    </div>
                    {errors.weekdays ? <span className="tk-field-error">{errors.weekdays}</span> : null}
                  </div>
                ) : null}
                <label className="tk-check-line">
                  <input type="checkbox" checked={form.active} onChange={(event) => set('active', event.target.checked)} data-testid="checklist-active" /> Active (appears in My Day)
                </label>
                {error ? <p className="tk-note is-error" role="alert"><Icon className="ti ti-alert" /> <span>{error}</span></p> : null}
                <div className="tk-template-form-actions">
                  <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setForm(null)} disabled={busy}>Cancel</button>
                  <button type="submit" className="legacy-btn legacy-btn-success" disabled={busy} data-testid="checklist-save"><Icon className="ti ti-check" /> {busy ? 'Saving…' : form.id ? 'Save Item' : 'Add Item'}</button>
                </div>
              </div>
            ) : (
              <div>
                <button type="button" className="legacy-btn legacy-btn-success" onClick={() => { setErrors({}); setError(''); setForm({ ...BLANK }); }} data-testid="checklist-add"><Icon className="ti ti-plus" /> Add Checklist Item</button>
              </div>
            )}

            {templates === null && !loadError ? <p className="tk-hint">Loading…</p> : null}
            {templates && templates.length === 0 ? <p className="tk-hint">No checklist items yet.</p> : null}
            {templates && templates.length > 0 ? (
              <div className="tk-templates" data-testid="checklist-templates">
                {templates.map((t) => (
                  <div key={t.id} className={`tk-template ${t.active ? '' : 'is-off'}`} data-testid={`checklist-template-${t.id}`}>
                    <div className="tk-template-text">
                      <strong>{t.title}</strong>
                      <small>
                        {t.target.type === 'role' ? 'Role' : 'Person'}: {t.target.name} · {t.daily ? 'Every day' : t.weekdays.map((d) => WEEKDAYS[d]).join(', ')}
                        {t.active ? (t.today.total > 0 ? ` · ${t.today.done} of ${t.today.total} done today` : '') : ' · Paused'}
                      </small>
                    </div>
                    <div className="tk-template-actions">
                      <button type="button" className="tk-link-btn" onClick={() => edit(t)} disabled={busy}>Edit</button>
                      <button type="button" className="tk-link-btn is-danger" onClick={() => remove(t)} disabled={busy}>Delete</button>
                    </div>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
          <div className="legacy-modal-footer">
            <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={busy}>Close</button>
          </div>
        </form>
      </div>
    </div>
  );
}
