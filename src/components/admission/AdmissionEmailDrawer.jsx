import DOMPurify from 'dompurify';
import React, { useMemo, useRef, useState } from 'react';
import * as client from '../../lib/admissionsApi';
import { EMAIL_TEMPLATES } from '../../lib/admissionsApi';
import { apiError } from '../../lib/api';
import EmailPreviewDialog from '../EmailPreviewDialog';
import Icon from '../Icon';
import { Drawer, Field } from './AdmissionModals';

/**
 * Composes one of the pool's emails for the chosen students: pick the
 * template (Interest Pool has two), fill its fields, preview the email as the
 * first student gets it, then send. Sending is two steps: "Review & Send"
 * opens the review popup, which shows every student's email as it will go
 * out (left / right to step through them), and only "Confirm & Send" there
 * sends. The email is always the saved template (Tools → Email Templates)
 * with these fields filled in; nothing free-form is sent. Students without an
 * email address are listed and left out.
 */
export default function AdmissionEmailDrawer({ rows, pool, course, onClose, onSent, onError }) {
  const templates = useMemo(() => Object.entries(EMAIL_TEMPLATES).filter(([, t]) => t.pool === pool), [pool]);
  const preferred = course?.screeningType === 'exam' ? 'exam' : templates[0][0];
  const [templateKey, setTemplateKey] = useState(templates.some(([key]) => key === preferred) ? preferred : templates[0][0]);
  const template = EMAIL_TEMPLATES[templateKey];
  const [fields, setFields] = useState({});
  const [errors, setErrors] = useState({});
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState('');
  // The final check before sending: the preview and the recipients, nothing editable.
  const [confirming, setConfirming] = useState(false);
  const sending = useRef(false);

  const sendable = rows.filter((r) => r.email && r.status !== 'rejected');
  const skipped = rows.filter((r) => !sendable.includes(r));

  function setField(key, value) {
    setFields((cur) => ({ ...cur, [key]: value }));
    setErrors((cur) => ({ ...cur, [key]: undefined }));
    setPreview(null);
  }

  function validate() {
    const next = {};
    template.fields.forEach((f) => {
      const value = (fields[f.key] || '').trim();
      if (f.required && !value) next[f.key] = `${f.label} is required.`;
      if (f.key === 'link' && value && !/^https?:\/\/\S+$/i.test(value)) next[f.key] = 'The link must start with http:// or https://.';
    });
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  const values = () => Object.fromEntries(template.fields.map((f) => [f.key, (fields[f.key] || '').trim()]));

  async function loadPreview() {
    if (!validate() || sendable.length === 0) return;
    setBusy('preview');
    try {
      setPreview(await client.previewEmail(sendable[0].id, templateKey, values()));
    } catch (err) {
      const { message, fields: fieldErrors } = apiError(err, 'Could not build the preview.');
      if (fieldErrors) setErrors(Object.fromEntries(Object.entries(fieldErrors).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v])));
      onError(message);
    } finally {
      setBusy('');
    }
  }

  // Step one of sending: the review popup builds every student's email exactly as it will go out.
  function review() {
    if (!validate() || sendable.length === 0) return;
    setConfirming(true);
  }

  async function send() {
    if (!confirming || sending.current || !validate() || sendable.length === 0) return;
    sending.current = true;
    setBusy('send');
    try {
      const result = await client.sendEmail(sendable.map((r) => r.id), templateKey, values());
      onSent(result, template);
    } catch (err) {
      const { message, fields: fieldErrors } = apiError(err, 'The email could not be sent.');
      if (fieldErrors) setErrors(Object.fromEntries(Object.entries(fieldErrors).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v])));
      onError(message);
      setConfirming(false);
    } finally {
      sending.current = false;
      setBusy('');
    }
  }

  const recipientCount = sendable.length === 1 ? '1 Student' : `${sendable.length} Students`;

  return (
    <Drawer
      title={templates.length > 1 ? 'Send Email' : template.label}
      icon="ti-email"
      busy={Boolean(busy)}
      onClose={onClose}
      footer={(
        <>
          <button type="button" className="legacy-btn legacy-btn-default" disabled={Boolean(busy)} onClick={onClose}>Cancel</button>
          <button type="button" className="legacy-btn legacy-btn-default" disabled={Boolean(busy) || sendable.length === 0} onClick={loadPreview}>
            <Icon className="ti ti-eye" /> {busy === 'preview' ? 'Loading…' : 'Preview'}
          </button>
          <button type="button" className="legacy-btn legacy-btn-primary" disabled={Boolean(busy) || sendable.length === 0} onClick={review}>
            <Icon className="ti ti-email" /> Review &amp; Send
          </button>
        </>
      )}
    >
      <div className="asset-form-section">
        <div className="asset-form-section-title"><Icon className="ti ti-user" /> Recipients</div>
        <p className="field-static-label">
          To <strong>{sendable.length === 1 ? `${sendable[0].name} (${sendable[0].email})` : `${sendable.length} students`}</strong>
          {course ? <> for <strong>{course.title}</strong></> : null}.
        </p>
        {skipped.length > 0 && (
          <p className="adm-notice" role="status">
            <Icon className="ti ti-alert" />
            <span>
              {skipped.length === 1 ? `${skipped[0].name} is` : `${skipped.length} students are`} left out
              ({skipped.some((r) => !r.email) ? 'no email address' : 'rejected'}{skipped.some((r) => !r.email) && skipped.some((r) => r.email) ? ' or rejected' : ''})
              {skipped.length > 1 && `: ${skipped.slice(0, 5).map((r) => r.name).join(', ')}${skipped.length > 5 ? '…' : ''}`}.
            </span>
          </p>
        )}
      </div>

      <div className="asset-form-section">
        <div className="asset-form-section-title"><Icon className="ti ti-pencil-alt" /> {template.label}</div>
        {templates.length > 1 && (
          <div className="adm-choice" role="radiogroup" aria-label="Email template">
            {templates.map(([key, t]) => (
              <label key={key} className={`adm-choice-item${templateKey === key ? ' is-selected' : ''}`}>
                <input type="radio" name="adm-template" checked={templateKey === key} disabled={Boolean(busy)} onChange={() => { setTemplateKey(key); setErrors({}); setPreview(null); }} />
                {t.label}
              </label>
            ))}
          </div>
        )}
        {templateKey === 'invite' && course && (
          <p className="field-hint adm-hint-block">
            Each student gets a personal <strong>Pay &amp; Join</strong> link to checkout with {course.title} in the cart. It works only with the account of their own mobile number and is valid for {course.inviteValidDays} day{course.inviteValidDays === 1 ? '' : 's'}. Sending again replaces a link sent earlier.
          </p>
        )}
        <div className="asset-form-grid">
          {template.fields.map((f) => (
            <Field
              key={f.key}
              full={f.type === 'textarea' || f.full}
              type={f.type || 'text'}
              label={f.label}
              required={f.required}
              error={errors[f.key]}
              maxLength={f.max}
              placeholder={f.placeholder}
              value={fields[f.key] || ''}
              disabled={Boolean(busy)}
              onChange={(value) => setField(f.key, value)}
            />
          ))}
        </div>
      </div>

      {preview && (
        <div className="asset-form-section">
          <div className="asset-form-section-title"><Icon className="ti ti-eye" /> Preview</div>
          <p className="field-static-label">To: <strong>{preview.to}</strong></p>
          <p className="field-static-label">Subject: <strong>{preview.subject}</strong></p>
          <div className="adm-preview-html" data-theme="light" aria-label="Email preview" dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(preview.html || '', { FORBID_TAGS: ['style', 'form'], FORBID_ATTR: ['srcset'] }) }} />
        </div>
      )}
      {confirming && (
        <EmailPreviewDialog
          title={`Review before sending: ${template.label}`}
          recipients={sendable.map((r) => ({ key: r.id, name: r.name, email: r.email }))}
          recipientNoun="student"
          loadPreview={(recipient) => client.previewEmail(recipient.key, templateKey, values())}
          notice={(
            <>
              <p><strong>{template.label}</strong> will be emailed to <strong>{sendable.length === 1 ? `${sendable[0].name} (${sendable[0].email})` : `${sendable.length} students`}</strong>{course ? <> for <strong>{course.title}</strong></> : null}.{sendable.length > 1 ? ' Use the arrows to see each student\'s email.' : ''}</p>
              {templateKey === 'invite' && <p>The Pay &amp; Join link reads as a sample here; each student's personal link is made when the email is sent.</p>}
              {skipped.length > 0 && <p>{skipped.length === 1 ? `${skipped[0].name} is` : `${skipped.length} students are`} left out.</p>}
            </>
          )}
          sendLabel={`Confirm & Send to ${recipientCount}`}
          onSend={send}
          onClose={() => setConfirming(false)}
        />
      )}
    </Drawer>
  );
}
