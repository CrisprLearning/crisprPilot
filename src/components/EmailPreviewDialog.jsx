import React, { useCallback, useEffect, useRef, useState } from 'react';
import Icon from './Icon';
import { formatInstitute } from '../lib/instituteTime';
import './EmailPreviewDialog.css';

// The name every email arrives from (crispr-api config/mail_zepto.php, from_name).
const SENDER = 'Crispr Learning';

/**
 * The email as its reader sees it, in a frame that can run no script and
 * reach nothing of the console.
 */
export function EmailFrame({ html, title }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const page = `<!doctype html><html><head><meta charset="utf-8"><base target="_blank"></head><body style="margin:16px;font-family:Arial,Helvetica,sans-serif">${html || ''}</body></html>`;
    const next = URL.createObjectURL(new Blob([page], { type: 'text/html' }));
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [html]);
  return url ? <iframe className="epd-frame" title={title} src={url} sandbox="" /> : <div className="epd-frame" />;
}

/**
 * The last step before any email leaves the console: the email as it arrives
 * in each recipient's Gmail inbox, and Send. Nothing else is explained here:
 * what a caller has to say goes on its own screen or on the Send button. With
 * several recipients the arrows (or the left / right keys) step through them.
 *
 *   recipients       [{ key, name, email, preview?: { subject, html } }]
 *   loadPreview      async (recipient, index) => { subject, html, to? } for a
 *                    recipient without `preview`; asked for once per recipient
 *   totalRecipients  how many get the email, when more than are listed here
 *   onSend           async () => void; the caller closes the dialog
 */
export default function EmailPreviewDialog({
  title = 'Review the email before sending',
  recipients,
  loadPreview,
  totalRecipients,
  sendLabel,
  sendIcon = 'ti-email',
  recipientNoun = 'recipient',
  emptyText = 'No one here has an email address, so no email will be sent.',
  onSend,
  onClose,
}) {
  const [index, setIndex] = useState(0);
  // key → { status: 'loading' | 'ready' | 'error', subject, html, error }
  const [loaded, setLoaded] = useState({});
  const [sending, setSending] = useState(false);
  const [openedAt] = useState(() => Date.now());
  const asked = useRef(new Set());
  const dialogRef = useRef(null);

  const count = recipients.length;
  const total = Math.max(totalRecipients ?? count, count);
  const current = recipients[Math.min(index, count - 1)] || null;
  const shown = current ? (current.preview ? { status: 'ready', ...current.preview } : loaded[current.key]) : null;

  const load = useCallback((recipient, at) => {
    if (!recipient || recipient.preview || !loadPreview || asked.current.has(recipient.key)) return;
    asked.current.add(recipient.key);
    setLoaded((cur) => ({ ...cur, [recipient.key]: { status: 'loading' } }));
    Promise.resolve()
      .then(() => loadPreview(recipient, at))
      .then((preview) => setLoaded((cur) => ({ ...cur, [recipient.key]: { status: 'ready', subject: preview?.subject || '', html: preview?.html || '' } })))
      .catch((err) => {
        asked.current.delete(recipient.key);
        setLoaded((cur) => ({ ...cur, [recipient.key]: { status: 'error', error: err?.apiError?.message || err?.response?.data?.error?.message || err?.message || 'Could not build the preview.' } }));
      });
  }, [loadPreview]);

  useEffect(() => { load(current, index); }, [current, index, load]);

  const go = useCallback((step) => {
    setIndex((cur) => Math.min(count - 1, Math.max(0, cur + step)));
  }, [count]);

  useEffect(() => {
    dialogRef.current?.focus();
    function onKey(event) {
      if (event.key === 'Escape' && !sending) { event.stopPropagation(); onClose(); }
      if (event.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName)) return;
      if (event.key === 'ArrowLeft') go(-1);
      if (event.key === 'ArrowRight') go(1);
    }
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [go, onClose, sending]);

  async function send() {
    if (sending) return;
    setSending(true);
    try {
      await onSend();
    } finally {
      setSending(false);
    }
  }

  const plural = total === 1 ? recipientNoun : `${recipientNoun}s`;
  // Nothing goes out before the sender has seen an email as it will be sent.
  const canSend = !sending && (count === 0 || shown?.status === 'ready');

  return (
    <div className="epd-backdrop" role="presentation" onClick={sending ? undefined : onClose}>
      <div className="epd-dialog" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={dialogRef} onClick={(event) => event.stopPropagation()}>
        <div className="epd-bar">
          <button type="button" className="epd-icon-btn" aria-label="Close" onClick={onClose} disabled={sending}><Icon className="ti ti-arrow-left" /></button>
          {count > 1 ? (
            <div className="epd-pager">
              <span aria-live="polite">{index + 1} of {count.toLocaleString()}</span>
              <button type="button" className="epd-icon-btn" aria-label="Previous recipient" onClick={() => go(-1)} disabled={index === 0}><Icon className="ti ti-angle-left" /></button>
              <button type="button" className="epd-icon-btn" aria-label="Next recipient" onClick={() => go(1)} disabled={index >= count - 1}><Icon className="ti ti-angle-right" /></button>
            </div>
          ) : null}
        </div>

        {count === 0 ? (
          <div className="epd-state"><p>{emptyText}</p></div>
        ) : shown?.status === 'ready' ? (
          <>
            <div className="epd-subject">
              <h2>{shown.subject || '(no subject)'}</h2>
              <span className="epd-label">Inbox</span>
            </div>
            <div className="epd-sender">
              <span className="epd-avatar" aria-hidden="true">{SENDER.charAt(0)}</span>
              <div className="epd-who">
                <strong>{SENDER}</strong>
                <span>to {current.email || current.name}</span>
              </div>
              <span className="epd-time">{formatInstitute(openedAt, { hour: 'numeric', minute: '2-digit' })}</span>
              <span className="epd-marks" aria-hidden="true"><Icon className="ti ti-star" /><Icon className="ti ti-back-left" /><Icon className="ti ti-more-alt" /></span>
            </div>
            <EmailFrame html={shown.html} title={`Email to ${current.name || current.email}`} />
          </>
        ) : shown?.status === 'error' ? (
          <div className="epd-state" role="alert">
            <p>{shown.error}</p>
            <button type="button" className="legacy-btn legacy-btn-default" onClick={() => load(current, index)}><Icon className="ti ti-reload" /> Retry</button>
          </div>
        ) : (
          <div className="epd-state" role="status"><p>Loading…</p></div>
        )}

        <div className="epd-footer">
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={sending}>Back</button>
          <button type="button" className="legacy-btn legacy-btn-primary" onClick={send} disabled={!canSend}>
            <Icon className={`ti ${sendIcon}`} /> {sending ? 'Sending…' : (sendLabel || (total === 1 ? 'Send Email' : `Send to ${total} ${plural}`))}
          </button>
        </div>
      </div>
    </div>
  );
}
