import React, { useEffect, useMemo, useState } from 'react';
import DateInput from '../DatePicker';
import Icon from '../Icon';
import Select from '../Select';
import SelectDropdown from '../SelectDropdown';
import { apiError } from '../../lib/api';
import useSubmitOnce from '../../lib/useSubmitOnce';
import { getDigestSettings, saveDigestSettings } from '../../lib/dailyDigestApi';
import PhoneField from '../PhoneField';
import { COUNTRY_CODES, codeDigits, formatPhone, mobileProblem, phonePayload } from '../../lib/phone';
import { instituteCountryCode } from '../../lib/localisation';
import { timeZoneLabel } from '../../lib/instituteTime';

// Daily Digest → Recipients and Schedule: who gets the digest, by which
// channels, at what time, and which sections it holds. It is the `digest`
// group of the console's Settings, saved whole.

const KINDS = [
  { value: 'user', label: 'A console user' },
  { value: 'email', label: 'An email address' },
  { value: 'mobile', label: 'A mobile number' },
];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const BLANK = { kind: 'user', userId: '', email: '', countryCode: '', mobile: '', name: '', centreId: '' };

const digitsOf = (value) => String(value ?? '').replace(/\D/g, '');

// A mobile recipient is `countryCode` beside the national `mobile`. One saved
// before the codes were split is one run of digits with its code in front and
// no `countryCode`: read it into its two parts (by the codes the picker knows).
function splitLegacy(row) {
  if (row.kind !== 'mobile' || codeDigits(row.countryCode)) return row;
  const number = digitsOf(row.mobile);
  if (!number || !mobileProblem(instituteCountryCode(), number)) return row;
  const known = COUNTRY_CODES.find(({ value }) => number.startsWith(value) && !mobileProblem(value, number.slice(value.length)));
  return known ? { ...row, countryCode: `+${known.value}`, mobile: number.slice(known.value.length) } : row;
}

// The same recipient: the user, the email, or both parts of the number.
const identity = (row) => `${row.kind}:${row.kind === 'user' ? row.userId : row.kind === 'email' ? String(row.email || '').toLowerCase() : `${codeDigits(row.countryCode) || instituteCountryCode()}-${digitsOf(row.mobile)}`}`;

export default function DigestSettingsDrawer({ onClose, onSaved, showToast }) {
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [form, setForm] = useState(null);
  const [adding, setAdding] = useState(BLANK);
  const [addError, setAddError] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const submitOnce = useSubmitOnce();

  useEffect(() => {
    const controller = new AbortController();
    getDigestSettings({ signal: controller.signal })
      .then((result) => {
        setData(result);
        setForm({
          enabled: !!result.settings.enabled,
          sendTime: result.settings.sendTime || '07:30',
          channels: { email: !!result.settings.channels?.email, whatsapp: !!result.settings.channels?.whatsapp },
          sections: { ...result.settings.sections },
          recipients: (result.settings.recipients || []).map((row) => splitLegacy({ ...row })),
          portalUrl: result.settings.portalUrl || '',
        });
      })
      .catch((err) => { if (!controller.signal.aborted) setLoadError(apiError(err, 'Could not load the digest settings.').message); });
    return () => controller.abort();
  }, []);

  const userById = useMemo(() => new Map((data?.users || []).map((user) => [user.id, user])), [data]);
  const centreName = (id) => (data?.centres || []).find((centre) => centre.id === Number(id))?.name || `Centre #${id}`;
  // What the server resolved for the saved rows, so a console user who was switched off still shows by name.
  const resolved = useMemo(() => new Map((data?.recipients || []).map((row) => [identity(row.kind === 'user' ? row : { ...row, userId: null }), row])), [data]);

  const set = (patch) => { setForm((current) => ({ ...current, ...patch })); setError(''); };

  function describe(row) {
    const known = resolved.get(identity(row));
    if (row.kind === 'user') {
      const user = userById.get(row.userId);
      if (!user) return { name: known?.name || 'Console user', lines: [], problem: 'This console user is deleted or switched off, so nothing is sent.' };
      const lines = [user.email, formatPhone(user)].filter(Boolean);
      return { name: user.name, lines, problem: lines.length === 0 ? 'This user has no email address or mobile number.' : null, role: user.role };
    }
    const address = row.kind === 'email' ? row.email : formatPhone(row);
    return { name: row.name || address, lines: row.name ? [address] : [], problem: null };
  }

  function addRecipient() {
    const row = { kind: adding.kind, userId: null, email: null, countryCode: null, mobile: null, name: adding.name.trim(), centreId: adding.centreId ? Number(adding.centreId) : null };
    if (adding.kind === 'user') {
      if (!adding.userId) return setAddError('Choose the console user.');
      row.userId = adding.userId;
      row.name = '';
    } else if (adding.kind === 'email') {
      if (!EMAIL.test(adding.email.trim())) return setAddError('Enter a valid email address.');
      row.email = adding.email.trim().toLowerCase();
    } else {
      const problem = mobileProblem(adding.countryCode, adding.mobile);
      if (problem) return setAddError(problem);
      Object.assign(row, phonePayload(adding.countryCode, adding.mobile));
    }
    if (form.recipients.some((existing) => identity(existing) === identity(row))) return setAddError('This recipient is already on the list.');
    set({ recipients: [...form.recipients, row] });
    setAdding({ ...BLANK, kind: adding.kind });
    return setAddError('');
  }

  function submit(event) {
    event.preventDefault();
    if (saving) return;
    if (form.enabled && form.recipients.length === 0) { setError('Add at least one recipient before switching the daily digest on.'); return; }
    if (!form.channels.email && !form.channels.whatsapp) { setError('Keep at least one channel on.'); return; }
    submitOnce(async (idempotencyKey) => {
      setSaving(true);
      setError('');
      try {
        const result = await saveDigestSettings(form, { idempotencyKey });
        showToast?.('success', 'Digest Settings Saved', result.settings.enabled
          ? `The digest goes out every day at ${result.settings.sendTime} ${timeZoneLabel()} to ${result.recipients.length} ${result.recipients.length === 1 ? 'recipient' : 'recipients'}.`
          : 'The daily digest is switched off. Nothing is sent on its own.');
        onSaved?.(result);
        onClose();
      } catch (err) {
        const info = apiError(err, 'Could not save the digest settings.');
        const first = info.fields ? Object.values(info.fields)[0] : null;
        setError(first ? (Array.isArray(first) ? first[0] : String(first)) : info.message);
        throw err;
      } finally {
        setSaving(false);
      }
    });
  }

  const userOptions = (data?.users || []).map((user) => ({ value: user.id, label: user.name, meta: [user.email, formatPhone(user)].filter(Boolean).join(' · ') || 'No email address or mobile number' }));

  return (
    <div className="legacy-modal-backdrop is-drawer active dg-drawer" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) onClose(); }}>
      <form className="legacy-modal-dialog" role="dialog" aria-modal="true" aria-label="Recipients and schedule" onSubmit={submit} data-testid="digest-settings-drawer">
        <div className="legacy-modal-header">
          <h3><Icon className="ti ti-settings" /> Recipients and Schedule</h3>
          <button type="button" className="legacy-modal-close" onClick={onClose} disabled={saving} aria-label="Close"><Icon className="ti ti-close" /></button>
        </div>

        <div className="legacy-modal-body form-modal">
          {loadError ? <p className="rf-note is-error" role="alert"><Icon className="ti ti-alert" /> <span>{loadError}</span></p> : null}
          {!form && !loadError ? <p className="field-static-label">Loading the settings…</p> : null}

          {form ? (
            <>
              <h4 className="asset-form-section-title dg-block-title"><Icon className="ti ti-time" /> Schedule</h4>
              <label className="dg-check">
                <input type="checkbox" checked={form.enabled} disabled={saving} onChange={(event) => set({ enabled: event.target.checked })} data-testid="digest-enabled" />
                <span>
                  Send the digest every morning
                  <small>{form.enabled ? 'Yesterday\'s digest goes to everyone on the list once a day, at the time below.' : 'Switched off: nothing is sent on its own. Send Now and Send Test To Me still work.'}</small>
                </span>
              </label>
              <div className="asset-form-grid">
                <div className="field-cell">
                  <div className="float-field float-always">
                    <DateInput type="time" className="float-control" value={form.sendTime} disabled={saving} required onChange={(event) => set({ sendTime: event.target.value })} aria-label="Send time" data-testid="digest-send-time" />
                    <span className="float-label">Send time ({timeZoneLabel()})</span>
                  </div>
                  <span className="field-hint">The server checks every ten minutes, so it leaves within ten minutes of this time.</span>
                </div>
                <div className="field-cell">
                  <div className="float-field float-always">
                    <input type="url" className="float-control" value={form.portalUrl} maxLength={200} disabled={saving} required onChange={(event) => set({ portalUrl: event.target.value })} aria-label="Console address" />
                    <span className="float-label">Console address for the links</span>
                  </div>
                  <span className="field-hint">The links in the message open pages of this address.</span>
                </div>
              </div>

              <h4 className="asset-form-section-title dg-block-title"><Icon className="ti ti-email" /> Channels</h4>
              <label className="dg-check">
                <input type="checkbox" checked={form.channels.email} disabled={saving} onChange={(event) => set({ channels: { ...form.channels, email: event.target.checked } })} data-testid="digest-channel-email" />
                <span>Email<small>The full digest, to each recipient who has an email address.</small></span>
              </label>
              <label className="dg-check">
                <input type="checkbox" checked={form.channels.whatsapp} disabled={saving} onChange={(event) => set({ channels: { ...form.channels, whatsapp: event.target.checked } })} data-testid="digest-channel-whatsapp" />
                <span>WhatsApp<small>A short summary with a link to the full digest, to each recipient who has a mobile number.</small></span>
              </label>
              {form.channels.whatsapp || !data.whatsapp.configured ? (
                <p className={`rf-note ${data.whatsapp.configured ? '' : 'is-warning'}`} data-testid="digest-whatsapp-note"><Icon className={`ti ${data.whatsapp.configured ? 'ti-info-alt' : 'ti-alert'}`} /> <span>{data.whatsapp.note}</span></p>
              ) : null}

              <h4 className="asset-form-section-title dg-block-title"><Icon className="ti ti-user" /> Recipients ({form.recipients.length})</h4>
              <ul className="dg-recipients" data-testid="digest-recipients">
                {form.recipients.map((row, index) => {
                  const info = describe(row);
                  return (
                    <li key={identity(row)} className={info.problem ? 'has-problem' : ''}>
                      <span className="dg-recipient-main">
                        <strong>{info.name}</strong>
                        {info.lines.map((line) => <small key={line}>{line}</small>)}
                        {info.problem ? <small className="dg-warn">{info.problem}</small> : null}
                      </span>
                      <span className="dg-recipient-tags">
                        <span className="rf-pill is-processing">{row.kind === 'user' ? 'Console user' : row.kind === 'email' ? 'Email' : 'Mobile'}</span>
                        <span className="rf-pill is-revoked" title={row.centreId ? centreName(row.centreId) : undefined}>{row.centreId ? centreName(row.centreId) : 'All centres'}</span>
                      </span>
                      <button type="button" className="legacy-btn legacy-btn-default" disabled={saving} onClick={() => set({ recipients: form.recipients.filter((_, i) => i !== index) })} title="Remove" aria-label={`Remove ${info.name}`}><Icon className="ti ti-trash" /></button>
                    </li>
                  );
                })}
                {form.recipients.length === 0 ? <li className="field-static-label">Nobody is on the list yet.</li> : null}
              </ul>

              <div className="dg-add" data-testid="digest-add-recipient">
                <div className="asset-form-grid">
                  <div className="field-cell">
                    <div className="float-field float-always">
                      <Select className="float-control" value={adding.kind} disabled={saving} onChange={(event) => { setAdding({ ...BLANK, kind: event.target.value, centreId: adding.centreId }); setAddError(''); }} aria-label="Kind of recipient">
                        {KINDS.map((kind) => <option key={kind.value} value={kind.value}>{kind.label}</option>)}
                      </Select>
                      <span className="float-label">Add</span>
                    </div>
                  </div>
                  <div className="field-cell">
                    <div className="float-field float-always">
                      <Select className="float-control" value={adding.centreId} disabled={saving} onChange={(event) => setAdding({ ...adding, centreId: event.target.value })} aria-label="Centre of the recipient">
                        <option value="">All centres</option>
                        {(data.centres || []).map((centre) => <option key={centre.id} value={centre.id}>{centre.name} only</option>)}
                      </Select>
                      <span className="float-label">Gets the digest of</span>
                    </div>
                  </div>
                  {adding.kind === 'user' ? (
                    <div className="field-cell dg-span">
                      <div className="float-field float-always">
                        <SelectDropdown buttonClassName="float-control" value={adding.userId} options={userOptions} placeholder="Choose a console user" searchable searchPlaceholder="Search users…" panelZIndex={3000} disabled={saving} ariaLabel="Console user" onChange={(value) => { setAdding({ ...adding, userId: value }); setAddError(''); }} />
                        <span className="float-label">Console user</span>
                      </div>
                      <span className="field-hint">Their own email address and mobile number are used, as they are on the day.</span>
                    </div>
                  ) : (
                    <>
                      {adding.kind === 'email' ? (
                        <div className="field-cell">
                          <div className="float-field float-always">
                            <input type="email" className="float-control" value={adding.email} maxLength={190} disabled={saving} placeholder="name@example.com" onChange={(event) => { setAdding({ ...adding, email: event.target.value }); setAddError(''); }} aria-label="Email address" data-testid="digest-add-email" />
                            <span className="float-label">Email address</span>
                          </div>
                        </div>
                      ) : (
                        <div className="field-cell" data-testid="digest-add-mobile">
                          <span className="field-static-label">Mobile number</span>
                          <PhoneField countryCode={adding.countryCode} number={adding.mobile} disabled={saving} ariaLabel="Mobile number" invalid={!!addError} onChange={({ countryCode, number }) => { setAdding({ ...adding, countryCode, mobile: number }); setAddError(''); }} />
                        </div>
                      )}
                      <div className="field-cell">
                        <div className="float-field float-always">
                          <input type="text" className="float-control" value={adding.name} maxLength={120} disabled={saving} placeholder="Optional" onChange={(event) => setAdding({ ...adding, name: event.target.value })} aria-label="Name" data-testid="digest-add-name" />
                          <span className="float-label">Name</span>
                        </div>
                      </div>
                    </>
                  )}
                </div>
                {addError ? <p className="rf-note is-error" role="alert"><Icon className="ti ti-alert" /> <span>{addError}</span></p> : null}
                <button type="button" className="legacy-btn legacy-btn-default" disabled={saving} onClick={addRecipient} data-testid="digest-add-button"><Icon className="ti ti-plus" /> Add To The List</button>
              </div>

              <h4 className="asset-form-section-title dg-block-title"><Icon className="ti ti-list" /> Sections</h4>
              <div className="dg-section-toggles">
                {(data.sections || []).map((section) => (
                  <label key={section.key} className="dg-check is-compact">
                    <input type="checkbox" checked={form.sections[section.key] !== false} disabled={saving} onChange={(event) => set({ sections: { ...form.sections, [section.key]: event.target.checked } })} data-testid={`digest-section-toggle-${section.key}`} />
                    <span>{section.label}</span>
                  </label>
                ))}
              </div>

              {error ? <p className="rf-note is-error" role="alert" data-testid="digest-settings-error"><Icon className="ti ti-alert" /> <span>{error}</span></p> : null}
            </>
          ) : null}
        </div>

        <div className="legacy-modal-footer">
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" className="legacy-btn legacy-btn-success" disabled={saving || !form} data-testid="digest-settings-save"><Icon className="ti ti-check" /> {saving ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </div>
  );
}
