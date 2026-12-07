import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { apiError, apiErrorMessage, apiFieldErrors } from '../lib/api';
import {
  createEmailTemplate,
  defaultValues,
  deleteEmailTemplate,
  getEmailLog,
  getEmailTemplate,
  isPlaceholderKey,
  isTemplateCode,
  listEmailLogs,
  listEmailTemplates,
  placeholderKeys,
  renderHtml,
  renderSubject,
  resetEmailTemplate,
  sendEmailTemplate,
  updateEmailTemplate,
} from '../lib/emailTemplatesApi';
import useDebouncedValue from '../hooks/useDebouncedValue';
import { usePermission } from '../lib/userStore';
import { PERMS } from '../lib/permissions';
import { confirmDialog } from '../components/DialogHost';
import FilterDropdown from '../components/FilterDropdown';
import Icon from '../components/Icon';
import Select from '../components/Select';
import ToastRegion from '../components/ToastRegion';
import './EmailTemplatesPage.css';
import { formatInstitute } from '../lib/instituteTime';
import { instituteLocale } from '../lib/localisation';

const MAX_PAGE_BUTTONS = 5;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const SEND_ERRORS = {
  template_not_found: 'The template no longer exists.',
  template_inactive: 'The template is switched off.',
  invalid_recipient: 'The email address is not valid.',
  mailer_not_configured: 'Email sending is not set up on the server.',
  connection_failed: 'The mail service could not be reached.',
  attachments_not_supported: 'The mail service cannot carry attachments.',
};

// The API's short error code, in words.
function sendError(error) {
  if (!error) return 'The email could not be sent.';
  if (error.startsWith('attachment_failed: ')) return error.slice('attachment_failed: '.length);
  if (error.startsWith('http_')) return `The mail service refused the email (${error.replace('http_', 'HTTP ')}).`;
  return SEND_ERRORS[error] || 'The email could not be sent.';
}

function formatTime(seconds) {
  if (!seconds) return '—';
  return formatInstitute(seconds, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) || '—';
}

function formatSize(bytes) {
  if (!bytes) return '';
  return bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function pageNumbers(current, total) {
  const end = Math.min(total, Math.max(1, current - Math.floor(MAX_PAGE_BUTTONS / 2)) + MAX_PAGE_BUTTONS - 1);
  const start = Math.max(1, end - MAX_PAGE_BUTTONS + 1);
  return Array.from({ length: end - start + 1 }, (_, index) => start + index);
}

/**
 * The email as its reader sees it. It is shown in a frame that can run no
 * script and reach nothing of the console.
 */
function EmailFrame({ html, title }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const page = `<!doctype html><html><head><meta charset="utf-8"><base target="_blank"></head><body style="margin:16px;font-family:Arial,Helvetica,sans-serif">${html || ''}</body></html>`;
    const next = URL.createObjectURL(new Blob([page], { type: 'text/html' }));
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [html]);
  return url ? <iframe className="et-frame" title={title} src={url} sandbox="" /> : <div className="et-frame" />;
}

function Field({ label, hint, required, error, help, children }) {
  const id = useId();
  const control = React.cloneElement(children, { id, className: `form-control ${children.props.className || ''}`.trim(), 'aria-invalid': error ? true : undefined });
  return (
    <div className={`form-group ${error ? 'has-error' : ''}`}>
      <label htmlFor={id}>{label}{required ? <span className="required">*</span> : null}{hint ? <em className="et-optional">{hint}</em> : null}</label>
      {control}
      {error ? <span className="et-field-error" role="alert">{error}</span> : help ? <span className="et-field-help">{help}</span> : null}
    </div>
  );
}

// The standard row menu (kebab) of the data tables.
function RowMenu({ label, open, onToggle, children }) {
  return (
    <div className="kebab-menu-container">
      <button type="button" className="kebab-button" aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={(event) => { event.stopPropagation(); onToggle(); }}>
        <Icon className="ti ti-more-alt" />
      </button>
      <div className={`kebab-dropdown ${open ? 'active' : ''}`} role="menu">{children}</div>
    </div>
  );
}

function MenuItem({ icon, tone = '', onClick, disabled, children }) {
  return (
    <button type="button" role="menuitem" className={`kebab-dropdown-item ${tone}`} onClick={onClick} disabled={disabled}>
      <Icon className={`ti ${icon}`} />
      <span className="item-label">{children}</span>
    </button>
  );
}

// Which row's menu is open; a click anywhere else or Escape closes it.
function useRowMenu() {
  const [openId, setOpenId] = useState(null);
  useEffect(() => {
    if (openId === null) return undefined;
    const close = () => setOpenId(null);
    const onKey = (event) => { if (event.key === 'Escape') close(); };
    document.addEventListener('click', close);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('click', close); document.removeEventListener('keydown', onKey); };
  }, [openId]);
  return [openId, (id) => setOpenId((current) => (current === id ? null : id))];
}

function SkeletonRows({ rows, columns }) {
  return [...Array(rows)].map((_, row) => (
    <tr key={row}>
      {[...Array(columns)].map((__, cell) => (
        <td key={cell}>
          <div className={`table-skeleton ${cell === 0 ? 'long' : cell === columns - 1 ? 'icon centered' : 'medium'}`} />
          {cell === 0 ? <div className="table-skeleton medium small-gap" /> : null}
        </td>
      ))}
    </tr>
  ));
}

function Drawer({ title, icon, size = '', page = false, onClose, busy, children, footer }) {
  useEffect(() => {
    const onKey = (event) => { if (event.key === 'Escape' && !busy) onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [busy, onClose]);
  return (
    <div className={`legacy-modal-backdrop is-drawer ${size} active`} role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
      <div className={`legacy-modal-dialog et-drawer ${page ? 'data-table-page et-drawer-flat' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="legacy-modal-header">
          <h3><Icon className={`ti ${icon}`} /> {title}</h3>
          <button type="button" className="legacy-modal-close" onClick={onClose} disabled={busy} aria-label="Close"><Icon className="ti ti-close" /></button>
        </div>
        <div className="legacy-modal-body et-form">{children}</div>
        {footer ? <div className="legacy-modal-footer">{footer}</div> : null}
      </div>
    </div>
  );
}

/* ── Template editor ──────────────────────────────────────────────────── */

const BLANK = {
  code: '', name: '', description: '', subject: '', active: true, system: false, edited: false,
  html: '<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1c1c1c;max-width:560px">\n  <p>Dear {{name}},</p>\n  <p></p>\n  <p>Thank you,<br>Crispr Learning</p>\n</div>',
  placeholders: [{ key: 'name', defaultValue: 'Student', description: '', sensitive: false }],
};

function TemplateDrawer({ templateId, canEdit, onClose, onSaved, showToast }) {
  const isNew = templateId === null;
  const [form, setForm] = useState(isNew ? BLANK : null);
  const [loadError, setLoadError] = useState(null);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const saved = useRef(isNew ? JSON.stringify(BLANK) : '');

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const template = await getEmailTemplate(templateId);
      saved.current = JSON.stringify(template);
      setForm(template);
    } catch (error) {
      setLoadError(apiErrorMessage(error, 'The template could not be loaded.'));
    }
  }, [templateId]);
  useEffect(() => { if (!isNew) load(); }, [isNew, load]);

  const set = (key, value) => { setForm((current) => ({ ...current, [key]: value })); setErrors((current) => ({ ...current, [key]: '', form: '' })); };
  const setPlaceholder = (index, patch) => {
    setForm((current) => ({ ...current, placeholders: current.placeholders.map((item, at) => (at === index ? { ...item, ...patch } : item)) }));
    setErrors((current) => ({ ...current, placeholders: '', form: '' }));
  };

  const used = useMemo(() => (form ? placeholderKeys(form.subject, form.html) : []), [form]);
  const usedKey = used.join(',');
  // A placeholder typed into the subject or HTML gets its row for a default straight away.
  useEffect(() => {
    if (!form || !canEdit) return;
    const missing = used.filter((key) => !form.placeholders.some((item) => item.key === key));
    if (missing.length) {
      setForm((current) => ({ ...current, placeholders: [...current.placeholders, ...missing.map((key) => ({ key, defaultValue: '', description: '', sensitive: false }))] }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [usedKey, canEdit]);

  const preview = useMemo(() => {
    if (!form) return { subject: '', html: '' };
    const values = defaultValues(form.placeholders);
    return { subject: renderSubject(form.subject, values), html: renderHtml(form.html, values) };
  }, [form]);

  const dirty = form !== null && JSON.stringify(form) !== saved.current;

  async function close() {
    if (busy) return;
    if (dirty && canEdit && !(await confirmDialog({ title: 'Discard Changes', message: 'The changes to this template are not saved. Close without saving?', confirmLabel: 'Discard', danger: true }))) return;
    onClose();
  }

  function validate() {
    const found = {};
    if (!form.system && !isTemplateCode(form.code.trim().toUpperCase())) found.code = 'Use 3 to 80 capital letters, digits or underscores, starting with a letter.';
    if (!form.name.trim()) found.name = 'Give the template a name.';
    if (!form.subject.trim()) found.subject = 'The subject is required.';
    if (!form.html.trim()) found.html = 'The HTML of the email is required.';
    const keys = form.placeholders.map((item) => item.key.trim());
    if (keys.some((key) => !isPlaceholderKey(key))) found.placeholders = 'A placeholder name can have letters, digits and underscores only, and cannot start with a digit.';
    else if (new Set(keys).size !== keys.length) found.placeholders = 'A placeholder is listed twice.';
    return found;
  }

  async function save() {
    if (busy) return;
    const found = validate();
    if (Object.keys(found).length) { setErrors(found); return; }
    setBusy(true);
    setErrors({});
    const payload = {
      code: form.code.trim().toUpperCase(), name: form.name.trim(), description: form.description.trim(), subject: form.subject.trim(), html: form.html, active: form.active,
      placeholders: form.placeholders.map((item) => ({ key: item.key.trim(), defaultValue: item.defaultValue ?? '', description: item.description || '', sensitive: !!item.sensitive })),
    };
    try {
      const template = isNew ? await createEmailTemplate(payload) : await updateEmailTemplate(templateId, payload);
      showToast('success', isNew ? 'Template Created' : 'Template Saved', !(template.active ?? payload.active)
        ? `${template.code} is switched off; it will not be used until it is switched on.`
        : `${template.code} is used from the next email.`);
      onSaved();
      onClose();
    } catch (error) {
      const fields = apiFieldErrors(error);
      setErrors(Object.keys(fields).length ? fields : { form: apiError(error, 'The template could not be saved.').message });
    } finally {
      setBusy(false);
    }
  }

  async function reset() {
    if (!(await confirmDialog({ title: 'Reset to Default', message: `Put ${form.code} back to the wording it came with? Your changes to its subject, HTML and placeholders are lost.`, confirmLabel: 'Reset', danger: true }))) return;
    setBusy(true);
    try {
      const template = await resetEmailTemplate(templateId);
      saved.current = JSON.stringify(template);
      setForm(template);
      setErrors({});
      showToast('success', 'Template Reset', `${template.code} is back to its default.`);
      onSaved();
    } catch (error) {
      showToast('error', 'Could Not Reset', apiErrorMessage(error, 'The template could not be reset.'));
    } finally {
      setBusy(false);
    }
  }

  const title = isNew ? 'New Email Template' : canEdit ? 'Edit Email Template' : 'Email Template';
  const footer = form ? (
    <>
      {canEdit && form.system && form.edited ? <button type="button" className="legacy-btn legacy-btn-default et-footer-left" onClick={reset} disabled={busy}><Icon className="ti ti-back-left" /> Reset to Default</button> : null}
      <button type="button" className="legacy-btn legacy-btn-default" onClick={close} disabled={busy}>{canEdit ? 'Cancel' : 'Close'}</button>
      {canEdit ? <button type="button" className="legacy-btn legacy-btn-success" onClick={save} disabled={busy || (!dirty && !isNew)}><Icon className="ti ti-check" /> {busy ? 'Saving…' : isNew ? 'Create Template' : 'Save Template'}</button> : null}
    </>
  ) : null;

  return (
    <Drawer title={title} icon="ti-email" size="drawer-xl" onClose={close} busy={busy} footer={footer}>
      {loadError ? (
        <div className="empty-state" role="alert">
          <Icon className="ti ti-alert" /><h3>Could not load the template</h3><p>{loadError}</p>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={load}><Icon className="ti ti-reload" /> Try Again</button>
        </div>
      ) : !form ? (
        <div className="et-state"><Icon className="ti ti-reload et-spin" /> Loading the template…</div>
      ) : (
        <div className="et-editor">
          <div className="et-editor-form">
            {form.system ? <p className="et-note"><Icon className="ti ti-shield" /> The system sends this template itself, so its id is fixed and it cannot be deleted or switched off. Its placeholders are filled in by the flow that sends it.</p> : null}
            <Field label="Template id" required error={errors.code} help={form.system ? null : 'The id a flow sends with, for example PAYMENT_SUCCESS_FOR_ONLINE_ORDER.'}>
              <input type="text" className="et-mono" value={form.code} maxLength={80} disabled={!canEdit || form.system} placeholder="PAYMENT_SUCCESS_FOR_ONLINE_ORDER" onChange={(event) => set('code', event.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, '_'))} />
            </Field>
            <Field label="Name" required error={errors.name}>
              <input type="text" value={form.name} maxLength={120} disabled={!canEdit} onChange={(event) => set('name', event.target.value)} />
            </Field>
            <Field label="Description" hint="Optional" error={errors.description}>
              <input type="text" value={form.description} maxLength={500} disabled={!canEdit} placeholder="When this email is sent" onChange={(event) => set('description', event.target.value)} />
            </Field>
            <Field label="Subject" required error={errors.subject}>
              <input type="text" value={form.subject} maxLength={255} disabled={!canEdit} placeholder="Order {{orderId}} is paid" onChange={(event) => set('subject', event.target.value)} />
            </Field>
            <Field label="HTML" required error={errors.html} help={<>Write a placeholder as <code>{'{{orderId}}'}</code>. Its value is escaped; use <code>{'{{{details}}}'}</code> only where a flow sends HTML.</>}>
              <textarea className="et-mono et-html" value={form.html} disabled={!canEdit} spellCheck={false} onChange={(event) => set('html', event.target.value)} />
            </Field>

            <div className="et-ph-head">
              <h4>Placeholders and their defaults</h4>
              {canEdit ? <button type="button" className="legacy-btn legacy-btn-default legacy-btn-small" onClick={() => set('placeholders', [...form.placeholders, { key: '', defaultValue: '', description: '', sensitive: false }])}><Icon className="ti ti-plus" /> Add</button> : null}
            </div>
            <p className="et-field-help et-ph-lead">The default is used when the sender does not send a value. Tick <strong>Hide in log</strong> for codes and passwords: the email carries the value, the log shows dots.</p>
            {form.placeholders.length === 0 ? <p className="et-empty-line">This template has no placeholders.</p> : (
              <div className="et-ph-list">
                {form.placeholders.map((item, index) => {
                  const unused = item.key !== '' && !used.includes(item.key);
                  return (
                    <div className="et-ph" key={index}>
                      <div className="et-ph-row">
                        <input type="text" className="form-control et-mono" aria-label="Placeholder name" value={item.key} maxLength={60} disabled={!canEdit} placeholder="orderId" onChange={(event) => setPlaceholder(index, { key: event.target.value.replace(/[^A-Za-z0-9_]/g, '') })} />
                        <input type="text" className="form-control" aria-label={`Default value of ${item.key || 'the placeholder'}`} value={item.defaultValue} disabled={!canEdit} placeholder="Default value" onChange={(event) => setPlaceholder(index, { defaultValue: event.target.value })} />
                        {canEdit ? <button type="button" className="et-icon-btn danger" onClick={() => set('placeholders', form.placeholders.filter((_, at) => at !== index))} disabled={!unused && item.key !== ''} title={unused || item.key === '' ? 'Remove' : 'Used in the template'} aria-label={`Remove ${item.key || 'placeholder'}`}><Icon className="ti ti-trash" /></button> : null}
                      </div>
                      <div className="et-ph-row et-ph-meta">
                        <input type="text" className="form-control" aria-label={`What ${item.key || 'the placeholder'} is`} value={item.description} maxLength={300} disabled={!canEdit} placeholder="What it is (optional)" onChange={(event) => setPlaceholder(index, { description: event.target.value })} />
                        <label className="et-check"><input type="checkbox" checked={!!item.sensitive} disabled={!canEdit} onChange={(event) => setPlaceholder(index, { sensitive: event.target.checked })} /> Hide in log</label>
                      </div>
                      {unused ? <span className="et-ph-warn"><Icon className="ti ti-alert" /> Not used in the subject or HTML</span> : null}
                    </div>
                  );
                })}
              </div>
            )}
            {errors.placeholders ? <p className="et-form-error" role="alert"><Icon className="ti ti-alert" /> {errors.placeholders}</p> : null}

            {!form.system ? (
              <label className="et-check et-active"><input type="checkbox" checked={form.active} disabled={!canEdit} onChange={(event) => set('active', event.target.checked)} /> Active. A template that is switched off sends nothing.</label>
            ) : null}
            {errors.form ? <p className="et-form-error" role="alert"><Icon className="ti ti-alert" /> {errors.form}</p> : null}
          </div>

          <div className="et-editor-preview">
            <h4>Preview with the default values</h4>
            <div className="et-preview-subject"><span>Subject</span>{preview.subject || <em>No subject</em>}</div>
            <EmailFrame html={preview.html} title="Preview of the email" />
          </div>
        </div>
      )}
    </Drawer>
  );
}

/* ── Send a template ──────────────────────────────────────────────────── */

function SendDrawer({ template, onClose, onSent, showToast }) {
  const [full, setFull] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [to, setTo] = useState('');
  const [name, setName] = useState('');
  const [values, setValues] = useState({});
  const [links, setLinks] = useState('');
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoadError(null);
    try { setFull(await getEmailTemplate(template.id)); } catch (error) { setLoadError(apiErrorMessage(error, 'The template could not be loaded.')); }
  }, [template.id]);
  useEffect(() => { load(); }, [load]);

  const placeholders = full?.placeholders || [];
  // Only what was typed is sent; the rest takes its default, as for a flow.
  const sent = useMemo(() => Object.fromEntries(Object.entries(values).filter(([, value]) => value !== '')), [values]);
  const attachments = useMemo(() => links.split('\n').map((line) => line.trim()).filter(Boolean), [links]);
  const preview = useMemo(() => {
    if (!full) return { subject: '', html: '' };
    const merged = { ...defaultValues(placeholders), ...sent };
    return { subject: renderSubject(full.subject, merged), html: renderHtml(full.html, merged) };
  }, [full, placeholders, sent]);

  async function send() {
    if (busy) return;
    const found = {};
    if (!EMAIL.test(to.trim())) found.to = 'Enter the email address to send to.';
    if (attachments.some((link) => !/^https:\/\/\S+$/i.test(link))) found.attachments = 'Each attachment must be an https link, one per line.';
    if (Object.keys(found).length) { setErrors(found); return; }
    setBusy(true);
    setErrors({});
    try {
      const result = await sendEmailTemplate(template.id, { to: to.trim(), name: name.trim(), placeholders: sent, attachments });
      if (result?.sent) {
        showToast('success', 'Email Sent', `${template.code} went to ${to.trim()}.`);
        onSent();
        onClose();
      } else {
        setErrors({ form: sendError(result?.error) });
        onSent();
      }
    } catch (error) {
      const fields = apiFieldErrors(error);
      setErrors(Object.keys(fields).length ? fields : { form: apiErrorMessage(error, 'The email could not be sent.') });
    } finally {
      setBusy(false);
    }
  }

  const footer = full ? (
    <>
      <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={busy}>Cancel</button>
      <button type="button" className="legacy-btn legacy-btn-success" onClick={send} disabled={busy}><Icon className="ti ti-location-arrow" /> {busy ? 'Sending…' : 'Send Email'}</button>
    </>
  ) : null;

  return (
    <Drawer title={`Send ${template.code}`} icon="ti-location-arrow" size="drawer-xl" onClose={onClose} busy={busy} footer={footer}>
      {loadError ? (
        <div className="empty-state" role="alert">
          <Icon className="ti ti-alert" /><h3>Could not load the template</h3><p>{loadError}</p>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={load}><Icon className="ti ti-reload" /> Try Again</button>
        </div>
      ) : !full ? (
        <div className="et-state"><Icon className="ti ti-reload et-spin" /> Loading the template…</div>
      ) : (
        <div className="et-editor">
          <div className="et-editor-form">
            <p className="et-note"><Icon className="ti ti-info-alt" /> This sends a real email from the company address, exactly as a flow would, and records it in the log.</p>
            {errors.form ? <p className="et-form-error et-form-error-box" role="alert" ref={(node) => node?.scrollIntoView({ block: 'nearest' })}><Icon className="ti ti-alert" /> {errors.form}</p> : null}
            <div className="et-grid">
              <Field label="Send to" required error={errors.to}>
                <input type="text" inputMode="email" value={to} maxLength={191} placeholder="name@example.com" onChange={(event) => { setTo(event.target.value); setErrors({}); }} />
              </Field>
              <Field label="Recipient name" hint="Optional">
                <input type="text" value={name} maxLength={120} onChange={(event) => setName(event.target.value)} />
              </Field>
            </div>

            <h4>Placeholder values</h4>
            {placeholders.length === 0 ? <p className="et-empty-line">This template has no placeholders.</p> : (
              <>
                <p className="et-field-help et-ph-lead">Leave a value empty to use its default.</p>
                {placeholders.map((item) => (
                  <Field key={item.key} label={<span className="et-mono">{item.key}</span>} help={item.description || null}>
                    <input type="text" value={values[item.key] ?? ''} placeholder={item.defaultValue === '' ? 'Default: empty' : `Default: ${item.defaultValue}`} onChange={(event) => setValues((current) => ({ ...current, [item.key]: event.target.value }))} />
                  </Field>
                ))}
              </>
            )}

            <Field label="Attachments" hint="Optional" error={errors.attachments} help="Links to the documents to attach, one https link per line. Each is downloaded and attached to the email.">
              <textarea value={links} rows={3} spellCheck={false} placeholder="https://…/invoice-22045305.pdf" onChange={(event) => { setLinks(event.target.value); setErrors({}); }} />
            </Field>

            <h4>What a flow sends</h4>
            <pre className="et-json">{JSON.stringify({ templateId: full.code, to: to.trim() || 'name@example.com', placeholders: sent, ...(attachments.length ? { attachments } : {}) }, null, 2)}</pre>
          </div>

          <div className="et-editor-preview">
            <h4>The email that will be sent</h4>
            <div className="et-preview-subject"><span>Subject</span>{preview.subject || <em>No subject</em>}</div>
            <EmailFrame html={preview.html} title="The email that will be sent" />
          </div>
        </div>
      )}
    </Drawer>
  );
}

/* ── Templates tab ────────────────────────────────────────────────────── */

const SORTS = {
  name: (row) => row.name.toLowerCase(),
  code: (row) => row.code,
  updatedAt: (row) => row.updatedAt,
};

function TemplatesTab({ templates, canEdit, canSend, showToast, onOpen, onSend }) {
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [sort, setSort] = useState({ column: '', reverse: false });
  const [menuId, toggleMenu] = useRowMenu();

  const rows = useMemo(() => {
    const term = search.trim().toLowerCase();
    const found = (templates.value || []).filter((row) => (kind === '' || (kind === 'system') === row.system)
      && (term === '' || [row.code, row.name, row.subject, row.description].some((text) => String(text).toLowerCase().includes(term))));
    const key = SORTS[sort.column];
    if (!key) return found;
    const sorted = [...found].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
    return sort.reverse ? sorted.reverse() : sorted;
  }, [templates.value, search, kind, sort]);

  const sortBy = (column) => setSort((current) => ({ column, reverse: current.column === column ? !current.reverse : false }));
  const sortIcon = (column) => (sort.column !== column ? 'ti-arrows-vertical' : sort.reverse ? 'ti-arrow-down' : 'ti-arrow-up');
  const sortHead = (column, label) => (
    <th key={column} className={`sortable ${sort.column === column ? 'active' : ''}`} aria-sort={sort.column === column ? (sort.reverse ? 'descending' : 'ascending') : 'none'} onClick={() => sortBy(column)}>
      {label}
      <Icon className={`sort-icon ti ${sortIcon(column)}`} />
    </th>
  );

  async function remove(row) {
    const ok = await confirmDialog({ title: 'Delete Template', message: `Delete ${row.code}? A flow that still sends it will fail to send its email.`, confirmLabel: 'Delete', danger: true });
    if (!ok) return;
    setBusyId(row.id);
    try {
      await deleteEmailTemplate(row.id);
      showToast('success', 'Template Deleted', `${row.code} is removed.`);
      await templates.reload({ quiet: true });
    } catch (error) {
      showToast('error', 'Could Not Delete', apiErrorMessage(error, 'The template could not be deleted.'));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <>
      <div className="filter-bar">
        <div className="search-wrapper">
          <Icon className={`ti ${search ? 'ti-close' : 'ti-search'}`} onClick={() => setSearch('')} />
          <input type="text" className="search-input" placeholder="Search by id, name or subject..." value={search} onChange={(event) => setSearch(event.target.value)} />
        </div>
        <FilterDropdown label="All templates" value={kind} ariaLabel="Filter by type" onChange={setKind} options={[{ value: '', label: 'All templates' }, { value: 'system', label: 'System templates' }, { value: 'custom', label: 'Custom templates' }]} />
      </div>

      <div className="students-table-container">
        <table className={`students-table et-table ${templates.loading ? 'thead-loading' : ''}`}>
          <thead>
            <tr>
              {sortHead('name', 'Template')}
              <th>Subject</th>
              <th>Placeholders</th>
              <th>Type</th>
              <th className="center-align">Status</th>
              {sortHead('updatedAt', 'Updated')}
              <th className="center-align actions-column">Actions</th>
            </tr>
          </thead>
          <tbody>
            {templates.loading ? <SkeletonRows rows={8} columns={7} /> : templates.error ? (
              <tr><td colSpan={7}><div className="empty-state" role="alert"><Icon className="ti ti-alert" /><h3>Could not load the templates</h3><p>{templates.error}</p><button type="button" className="legacy-btn legacy-btn-default" onClick={() => templates.reload()}>Try Again</button></div></td></tr>
            ) : rows.length === 0 ? (
              <tr><td colSpan={7}><div className="empty-state"><Icon className="ti ti-email" /><h3>No templates found</h3><p>Nothing matches the search and filter.</p></div></td></tr>
            ) : rows.map((row) => (
              <tr key={row.id} className={menuId === row.id ? 'row-active-menu' : ''}>
                <td>
                  <button type="button" className="name-link et-name" onClick={() => onOpen(row.id)}>{row.name}</button>
                  <div><code className="et-code">{row.code}</code></div>
                  {row.description ? <div className="et-sub et-clamp">{row.description}</div> : null}
                </td>
                <td><div className="et-clamp et-subject">{row.subject}</div></td>
                <td>
                  <div className="et-chips">
                    {row.placeholders.length === 0 ? <span className="et-sub">None</span> : row.placeholders.map((item) => (
                      <span key={item.key} className="et-chip" title={`Default: ${item.defaultValue === '' ? 'empty' : item.defaultValue}`}>{item.sensitive ? <Icon className="ti ti-lock" /> : null}{item.key}</span>
                    ))}
                  </div>
                </td>
                <td>
                  {row.system ? 'System' : 'Custom'}
                  {row.edited ? <div className="et-sub">Wording edited</div> : null}
                </td>
                <td className="center-align"><span className={`status-pill ${row.active ? 'status-active' : 'status-inactive'}`}>{row.active ? 'Active' : 'Off'}</span></td>
                <td className="et-nowrap">{formatTime(row.updatedAt)}</td>
                <td className={`center-align ${menuId === row.id ? 'cell-active-menu' : ''}`}>
                  <RowMenu label={`Actions for ${row.code}`} open={menuId === row.id} onToggle={() => toggleMenu(row.id)}>
                    <MenuItem icon={canEdit ? 'ti-pencil' : 'ti-eye'} onClick={() => onOpen(row.id)}>{canEdit ? 'Edit Template' : 'View Template'}</MenuItem>
                    {canSend && row.active ? <MenuItem icon="ti-location-arrow" onClick={() => onSend(row)}>Send Email</MenuItem> : null}
                    {canEdit && !row.system ? <MenuItem icon="ti-trash" tone="delete-action" onClick={() => remove(row)} disabled={busyId !== null}>Delete Template</MenuItem> : null}
                  </RowMenu>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

/* ── Sent emails tab ──────────────────────────────────────────────────── */

const SENDER_TYPES = { admin: 'Admin', student: 'Student', parent: 'Parent', system: 'System' };

function senderName(sentBy) {
  if (sentBy.type === 'system') return 'System';
  return sentBy.name || `${SENDER_TYPES[sentBy.type] || 'User'} ${sentBy.id}`;
}

function LogDrawer({ logId, onClose }) {
  const [log, setLog] = useState(null);
  const [error, setError] = useState(null);
  const load = useCallback(async () => {
    setError(null);
    try { setLog(await getEmailLog(logId)); } catch (failure) { setError(apiErrorMessage(failure, 'The email could not be loaded.')); }
  }, [logId]);
  useEffect(() => { load(); }, [load]);

  const values = log ? Object.entries(log.placeholders || {}) : [];
  return (
    <Drawer title="Sent Email" icon="ti-email" size="drawer-wide" page onClose={onClose} busy={false} footer={<button type="button" className="legacy-btn legacy-btn-default" onClick={onClose}>Close</button>}>
      {error ? (
        <div className="empty-state" role="alert">
          <Icon className="ti ti-alert" /><h3>Could not load the email</h3><p>{error}</p>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={load}><Icon className="ti ti-reload" /> Try Again</button>
        </div>
      ) : !log ? (
        <div className="et-state"><Icon className="ti ti-reload et-spin" /> Loading the email…</div>
      ) : (
        <>
          <dl className="et-facts">
            <div><dt>Status</dt><dd><span className={`status-pill ${log.status === 'sent' ? 'status-success' : 'status-danger'}`}>{log.status === 'sent' ? 'Sent' : 'Failed'}</span>{log.status === 'failed' ? <span className="et-sub"> {sendError(log.error)}</span> : null}</dd></div>
            <div><dt>Sent at</dt><dd>{formatTime(log.sentAt)}</dd></div>
            <div><dt>To</dt><dd>{log.to.name ? `${log.to.name} · ` : ''}{log.to.address}</dd></div>
            <div><dt>Sent by</dt><dd>{senderName(log.sentBy)} <span className="et-sub">({SENDER_TYPES[log.sentBy.type] || log.sentBy.type})</span></dd></div>
            <div><dt>Template</dt><dd><code className="et-code">{log.templateCode}</code></dd></div>
            <div><dt>Subject</dt><dd>{log.subject || '—'}</dd></div>
          </dl>

          {log.attachments.length ? (
            <>
              <h4>Attachments</h4>
              <ul className="et-attachments">
                {log.attachments.map((file, index) => (
                  <li key={index}><Icon className="ti ti-clip" /> <a href={file.url} target="_blank" rel="noopener noreferrer">{file.name || file.url}</a>{file.size ? <span className="et-sub"> {formatSize(file.size)}</span> : null}</li>
                ))}
              </ul>
            </>
          ) : null}

          {values.length ? (
            <>
              <h4>Placeholder values</h4>
              <table className="et-values"><tbody>
                {values.map(([key, value]) => <tr key={key}><th className="et-mono">{key}</th><td>{value === '' ? <em>empty</em> : String(value).length > 160 ? `${String(value).slice(0, 160)}…` : value}</td></tr>)}
              </tbody></table>
            </>
          ) : null}

          <h4>Content sent</h4>
          {log.html ? <EmailFrame html={log.html} title="The email that was sent" /> : <p className="et-empty-line">Nothing was written: the email failed before its content was put together.</p>}
          <p className="et-field-help">Values marked Hide in log (sign-in codes, passwords) are shown as dots here; the email itself carried them.</p>
        </>
      )}
    </Drawer>
  );
}

// How often the sent-email log is read again while it is on screen.
const LOG_POLL_MS = 20000;

function LogsTab({ templates, version }) {
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [limit, setLimit] = useState(10000);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [search, setSearch] = useState('');
  const searchKey = useDebouncedValue(search).trim();
  const [template, setTemplate] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(20);
  const [openId, setOpenId] = useState(null);
  const [menuId, toggleMenu] = useRowMenu();

  const requestRef = useRef(0);
  // quiet: a background re-read (polling, focus) that keeps the rows on
  // screen and stays silent when it fails.
  const load = useCallback(async ({ quiet = false } = {}) => {
    const request = requestRef.current + 1;
    requestRef.current = request;
    if (!quiet) {
      setLoading(true);
      setLoadError(null);
    }
    try {
      const result = await listEmailLogs({ q: searchKey, template, status, page, perPage: size });
      if (requestRef.current !== request) return;
      setRows(result.rows);
      setTotal(result.total);
      setTotalPages(result.lastPage);
      setLimit(result.limit);
      setLoadError(null);
    } catch (error) {
      if (quiet || requestRef.current !== request) return;
      setLoadError(apiErrorMessage(error, 'The sent emails could not be loaded.'));
    } finally {
      if (requestRef.current === request) setLoading(false);
    }
  }, [searchKey, template, status, page, size]);
  useEffect(() => { load(); }, [load, version]);
  useEffect(() => { setPage(1); }, [searchKey]);

  // New emails appear on their own: a gentle poll while the page is visible,
  // and a re-read when the window or browser tab comes back.
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === 'visible') load({ quiet: true }); };
    const timer = window.setInterval(refresh, LOG_POLL_MS);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [load]);

  const templateOptions = [{ value: '', label: 'All templates' }, ...(templates || []).map((row) => ({ value: row.code, label: row.code }))];
  const showingStart = total === 0 ? 0 : (page - 1) * size + 1;
  const showingEnd = Math.min(page * size, total);

  return (
    <>
      <div className="filter-bar">
        <div className="search-wrapper">
          <Icon className={`ti ${search ? 'ti-close' : 'ti-search'}`} onClick={() => setSearch('')} />
          <input type="text" className="search-input" placeholder="Search by recipient, subject or sender..." value={search} onChange={(event) => setSearch(event.target.value)} />
        </div>
        <FilterDropdown label="All templates" value={template} options={templateOptions} maxHeight="320px" ariaLabel="Filter by template" onChange={(value) => { setTemplate(value); setPage(1); }} />
        <FilterDropdown label="Sent & failed" value={status} ariaLabel="Filter by status" onChange={(value) => { setStatus(value); setPage(1); }} options={[{ value: '', label: 'Sent & failed' }, { value: 'sent', label: 'Sent' }, { value: 'failed', label: 'Failed' }]} />
      </div>
      <p className="et-log-note">The last {limit.toLocaleString(instituteLocale())} emails are kept. Open one to see what it said.</p>

      <div className="students-table-container">
        <table className={`students-table et-table ${loading ? 'thead-loading' : ''}`}>
          <thead>
            <tr><th>Sent at</th><th>Recipient</th><th>Template</th><th>Subject</th><th>Sent by</th><th className="center-align">Status</th><th className="center-align actions-column">Actions</th></tr>
          </thead>
          <tbody>
            {loading ? <SkeletonRows rows={8} columns={7} /> : loadError ? (
              <tr><td colSpan={7}><div className="empty-state" role="alert"><Icon className="ti ti-alert" /><h3>Could not load the sent emails</h3><p>{loadError}</p><button type="button" className="legacy-btn legacy-btn-default" onClick={() => load()}>Try Again</button></div></td></tr>
            ) : rows.length === 0 ? (
              <tr><td colSpan={7}><div className="empty-state"><Icon className="ti ti-email" /><h3>No emails found</h3><p>{searchKey || template || status ? 'Nothing matches the search and filters.' : 'No email has been sent yet.'}</p></div></td></tr>
            ) : rows.map((row) => (
              <tr key={row.id} className={menuId === row.id ? 'row-active-menu' : ''}>
                <td className="et-nowrap">{formatTime(row.sentAt)}</td>
                <td>
                  <button type="button" className="name-link et-name" onClick={() => setOpenId(row.id)}>{row.to.address}</button>
                  {row.to.name ? <div className="et-sub">{row.to.name}</div> : null}
                </td>
                <td><code className="et-code">{row.templateCode}</code></td>
                <td>
                  <div className="et-clamp et-subject">{row.subject || '—'}</div>
                  {row.attachments.length ? <div className="et-sub"><Icon className="ti ti-clip" /> {row.attachments.length} attachment{row.attachments.length === 1 ? '' : 's'}</div> : null}
                </td>
                <td>
                  <div>{senderName(row.sentBy)}</div>
                  {row.sentBy.type !== 'system' ? <div className="et-sub">{SENDER_TYPES[row.sentBy.type] || row.sentBy.type}</div> : null}
                </td>
                <td className="center-align">
                  <span className={`status-pill ${row.status === 'sent' ? 'status-success' : 'status-danger'}`}>{row.status === 'sent' ? 'Sent' : 'Failed'}</span>
                  {row.status === 'failed' ? <div className="et-sub et-clamp">{sendError(row.error)}</div> : null}
                </td>
                <td className={`center-align ${menuId === row.id ? 'cell-active-menu' : ''}`}>
                  <RowMenu label={`Actions for the email to ${row.to.address}`} open={menuId === row.id} onToggle={() => toggleMenu(row.id)}>
                    <MenuItem icon="ti-eye" onClick={() => setOpenId(row.id)}>View Email</MenuItem>
                  </RowMenu>
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {!loading && !loadError && rows.length > 0 ? (
          <div className="pagination-container">
            <div className="pagination-info">
              <span>Showing {showingStart} to {showingEnd} of {total} {total === 1 ? 'email' : 'emails'}</span>
              <Select className="page-size-select" aria-label="Rows per page" value={size} onChange={(event) => { setSize(Number(event.target.value)); setPage(1); }}>
                {[10, 20, 50, 100].map((option) => <option key={option} value={option}>{`Show ${option}`}</option>)}
              </Select>
            </div>
            <div className="pagination-controls">
              <button type="button" className="pagination-btn" disabled={page === 1} onClick={() => setPage(page - 1)}><Icon className="ti ti-angle-left" /> Previous</button>
              {pageNumbers(page, totalPages).map((number) => (
                <button key={number} type="button" className={`pagination-btn ${number === page ? 'active' : ''}`} onClick={() => setPage(number)}>{number}</button>
              ))}
              <button type="button" className="pagination-btn" disabled={page === totalPages} onClick={() => setPage(page + 1)}>Next <Icon className="ti ti-angle-right" /></button>
            </div>
          </div>
        ) : null}
      </div>

      {openId !== null ? <LogDrawer logId={openId} onClose={() => setOpenId(null)} /> : null}
    </>
  );
}

/* ── Page ─────────────────────────────────────────────────────────────── */

export default function EmailTemplatesPage() {
  const { can } = usePermission();
  const canEdit = can(PERMS.EMAIL_TEMPLATES_EDIT);
  const canSend = can(PERMS.EMAIL_TEMPLATES_SEND);
  const canLog = can(PERMS.EMAIL_LOG_VIEW);

  const [searchParams, setSearchParams] = useSearchParams();
  const tab = canLog && searchParams.get('tab') === 'log' ? 'log' : 'templates';

  const [templates, setTemplates] = useState({ loading: true, error: null, value: null });
  const reload = useCallback(async ({ quiet = false } = {}) => {
    if (!quiet) setTemplates((current) => ({ ...current, loading: true, error: null }));
    try {
      const value = await listEmailTemplates();
      setTemplates({ loading: false, error: null, value });
    } catch (error) {
      setTemplates((current) => ({ ...current, loading: false, error: apiErrorMessage(error, 'The templates could not be loaded.') }));
    }
  }, []);
  useEffect(() => { reload(); }, [reload]);

  const [editing, setEditing] = useState(undefined); // undefined: closed, null: a new template, else its id
  const [sending, setSending] = useState(null);
  const [logVersion, setLogVersion] = useState(0);

  const [toasts, setToasts] = useState([]);
  const toastIdRef = useRef(0);
  const showToast = useCallback((type, title, message) => {
    const id = toastIdRef.current + 1;
    toastIdRef.current = id;
    setToasts((current) => [...current, { id, type, title, message }]);
    window.setTimeout(() => setToasts((current) => current.filter((toast) => toast.id !== id)), 4500);
  }, []);

  const tabs = [{ key: 'templates', label: 'Templates', icon: 'ti-layout-list-thumb' }, ...(canLog ? [{ key: 'log', label: 'Sent Emails', icon: 'ti-time' }] : [])];

  return (
    <section className="candidate-profile-page data-table-page email-templates-page">
      <ToastRegion toasts={toasts} onDismiss={(id) => setToasts((current) => current.filter((toast) => toast.id !== id))} />

      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="ti ti-email" /></span>
          <div>
            <h2>Email Templates</h2>
            <p>Every email the system sends goes out from one of these templates. A flow sends the template id with its placeholder values; a value it leaves out takes the default recorded here.</p>
          </div>
        </div>
        {canEdit ? <button type="button" className="page-action-button" onClick={() => setEditing(null)}><Icon className="ti ti-plus" /> New Template</button> : null}
      </div>

      {tabs.length > 1 ? (
        <div className="et-tabs" role="tablist" aria-label="Email Templates sections">
          {tabs.map((entry) => (
            <button key={entry.key} type="button" role="tab" aria-selected={tab === entry.key} className={tab === entry.key ? 'active' : ''} onClick={() => setSearchParams(entry.key === 'templates' ? {} : { tab: entry.key }, { replace: true })}>
              <Icon className={`ti ${entry.icon}`} /> {entry.label}
            </button>
          ))}
        </div>
      ) : null}

      <div role="tabpanel">
        {tab === 'templates'
          ? <TemplatesTab templates={{ ...templates, reload }} canEdit={canEdit} canSend={canSend} showToast={showToast} onOpen={setEditing} onSend={setSending} />
          : <LogsTab templates={templates.value} version={logVersion} />}
      </div>

      {editing !== undefined ? <TemplateDrawer key={editing ?? 'new'} templateId={editing} canEdit={canEdit} onClose={() => setEditing(undefined)} onSaved={() => reload({ quiet: true })} showToast={showToast} /> : null}
      {sending ? <SendDrawer template={sending} onClose={() => setSending(null)} onSent={() => setLogVersion((version) => version + 1)} showToast={showToast} /> : null}
    </section>
  );
}
