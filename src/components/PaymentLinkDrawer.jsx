import React, { useEffect, useRef, useState } from 'react';
import DOMPurify from 'dompurify';
import Icon from './Icon';
import Select from './Select';
import { confirmDialog } from './DialogHost';
import { apiError } from '../lib/api';
import useSubmitOnce from '../lib/useSubmitOnce';
import { cancelPaymentLink, checkPaymentLink, previewPaymentLink, sharePaymentLink } from '../lib/ordersApi';
import { formatMoney } from '../lib/money';
import { formatDay } from '../lib/paymentsModel';
import { formatInstitute } from '../lib/instituteTime';
import { formatPhone } from '../lib/phone';
import './PaymentLinkDrawer.css';

// The payment link of one unpaid fee installment, from start to finish, in a
// side drawer:
//
//   no link yet        choose the gateway (only the ones set up in Settings →
//                      Payments; the default first), see the amount, who the
//                      link goes to and exactly the email that would be sent,
//                      then create it (emailing it or not)
//   a link exists      the link with Copy and Open, its status, who created it
//                      and when, whether and where it was emailed, when it
//                      expires; Check status (asks the gateway now), Send the
//                      email (when it never went out) and Cancel link
//
// `payment` is the installment as GET /payments shapes it; every answer of
// the API carries it again, and `onUpdated(payment, title, message)` hands it
// to the order drawer, which stays open behind this one.

const STATUS = {
  active: { label: 'Active', icon: 'ti-link' },
  paid: { label: 'Paid', icon: 'ti-check' },
  expired: { label: 'Expired', icon: 'ti-time' },
  cancelled: { label: 'Cancelled', icon: 'ti-close' },
};

const GATEWAY_LABELS = { razorpay: 'Razorpay', zoho_payments: 'Zoho Payments' };

function fmtDay(day) {
  return formatDay(day);
}

function fmtMoment(epoch) {
  return epoch ? formatInstitute(epoch) : '—';
}

/** What the link's row state is called on an installment: null when there is nothing to say. */
export function paymentLinkState(payment) {
  const link = payment?.paymentLink;
  if (!link) return null;
  if (link.status === 'active') return { tone: 'active', label: link.sentAt ? 'Link shared' : 'Link created' };
  // Paid at the gateway while the installment is not: the money came in but was not applied.
  if (link.status === 'paid' && payment.status !== 'paid') return { tone: 'warning', label: 'Link paid, not applied' };
  if (payment.status === 'paid') return null;
  return { tone: link.status, label: link.status === 'expired' ? 'Link expired' : 'Link cancelled' };
}

export default function PaymentLinkDrawer({ payment, orderNumber, onClose, onUpdated }) {
  const [current, setCurrent] = useState(payment);
  const link = current.paymentLink || null;
  const unpaid = current.status !== 'paid';
  // The form to make a link shows while there is none that can still be paid.
  const [composing, setComposing] = useState(!link || (link.status !== 'active' && unpaid && link.status !== 'paid'));

  const [gateway, setGateway] = useState('');
  const [preview, setPreview] = useState(null);
  const [previewError, setPreviewError] = useState('');
  const [loading, setLoading] = useState(false);
  const [sendEmail, setSendEmail] = useState(true);

  const [busy, setBusy] = useState(''); // 'create' | 'email' | 'check' | 'cancel'
  const [error, setError] = useState('');
  const [notice, setNotice] = useState(null); // { tone, text }
  const [copied, setCopied] = useState(false);
  const submitOnce = useSubmitOnce();
  const copyTimer = useRef(null);

  useEffect(() => () => window.clearTimeout(copyTimer.current), []);

  // What sharing would do: asked again when another gateway is chosen. Needed
  // while a link is being made, and to email an active link that never went out.
  const needsPreview = unpaid && (composing || (link?.status === 'active' && !link.sentAt));
  useEffect(() => {
    if (!needsPreview) return undefined;
    const controller = new AbortController();
    setLoading(true);
    setPreviewError('');
    previewPaymentLink(current.id, gateway, { signal: controller.signal })
      .then((data) => {
        setPreview(data);
        if (!data.canEmail) setSendEmail(false);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setPreviewError(apiError(err, 'Could not prepare the payment link.').message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [current.id, gateway, needsPreview]);

  // Only the gateways that are set up can be chosen; the default of Settings first.
  const configured = (preview?.gateways || []).filter((entry) => entry.configured);
  const chosenName = gateway || (configured.some((entry) => entry.name === preview?.defaultGateway) ? preview.defaultGateway : configured[0]?.name) || '';
  const chosen = configured.find((entry) => entry.name === chosenName) || null;
  const noGateway = Boolean(preview) && configured.length === 0;
  const working = busy !== '';

  function accept(result, title, message) {
    setCurrent(result.payment);
    onUpdated?.(result.payment, title, message);
  }

  function fail(err, fallback) {
    const failure = apiError(err, fallback);
    setError(failure.message);
    return failure;
  }

  async function create() {
    if (working || !chosen || !preview) return;
    const emailing = sendEmail && preview.canEmail;
    const amount = formatMoney(preview.amount, { currency: preview.currency || current.currency });
    const ok = await confirmDialog({
      title: emailing ? 'Create link and send email' : 'Create payment link',
      icon: 'ti-link',
      message: emailing
        ? `A ${chosen.label} payment link for ${amount} will be created and emailed now to ${preview.to?.name || 'the student'} <${preview.to.email}>, with the message shown in the preview. Nothing else is sent.`
        : `A ${chosen.label} payment link for ${amount} will be created. No email or message is sent: you copy the link and pass it on yourself.`,
      confirmLabel: emailing ? 'Create & Send' : 'Create Link',
    });
    if (!ok) return;

    setBusy('create');
    setError('');
    setNotice(null);
    await submitOnce(async (idempotencyKey) => {
      try {
        const result = await sharePaymentLink(current.id, { gateway: chosen.name, email: emailing }, { idempotencyKey });
        setComposing(false);
        if (emailing && !result.emailed) {
          setNotice({ tone: 'warning', text: `The link was created, but the email could not be sent${result.emailError ? ` (${result.emailError})` : ''}. Copy the link, or send the email again below.` });
        } else {
          setNotice({ tone: 'good', text: emailing ? `The link was created and emailed to ${result.payment.paymentLink?.sentTo || preview.to.email}.` : 'The link was created. Nothing was sent: copy it and pass it on.' });
        }
        accept(result, emailing && result.emailed ? 'Payment Link Sent' : 'Payment Link Created', `${result.payment.label} · ${amount}`);
      } catch (err) {
        const failure = fail(err, 'Could not create the payment link.');
        // Someone else made one in the meantime: show theirs.
        if (failure.code === 'payment_link_exists' || failure.code === 'payment_already_paid') onUpdated?.(null);
        throw err;
      } finally {
        setBusy('');
      }
    });
  }

  async function emailExisting() {
    if (working || !link || !preview?.canEmail) return;
    const ok = await confirmDialog({
      title: 'Send the link by email',
      icon: 'ti-email',
      message: `The link that already exists will be emailed now to ${preview.to?.name || 'the student'} <${preview.to.email}>, with the message shown in the preview. No new link is made.`,
      confirmLabel: 'Send Email',
    });
    if (!ok) return;

    setBusy('email');
    setError('');
    setNotice(null);
    await submitOnce(async (idempotencyKey) => {
      try {
        const result = await sharePaymentLink(current.id, { gateway: link.gateway, email: true }, { idempotencyKey });
        setNotice(result.emailed
          ? { tone: 'good', text: `The link was emailed to ${result.payment.paymentLink?.sentTo || preview.to.email}.` }
          : { tone: 'warning', text: `The email could not be sent${result.emailError ? ` (${result.emailError})` : ''}.` });
        accept(result, result.emailed ? 'Payment Link Sent' : 'Email Not Sent', result.payment.label);
      } catch (err) {
        fail(err, 'Could not send the email.');
        throw err;
      } finally {
        setBusy('');
      }
    });
  }

  async function check() {
    if (working) return;
    setBusy('check');
    setError('');
    setNotice(null);
    try {
      const result = await checkPaymentLink(current.id);
      const tone = result.result === 'paid' ? 'good' : (result.result === 'amount_mismatch' || result.result === 'unmatched' ? 'warning' : 'info');
      setNotice({ tone, text: result.message });
      accept(result, result.result === 'paid' ? 'Installment Paid' : 'Link Checked', result.message);
    } catch (err) {
      fail(err, 'Could not check the link.');
    } finally {
      setBusy('');
    }
  }

  async function cancel() {
    if (working || !link) return;
    const ok = await confirmDialog({
      title: 'Cancel payment link',
      icon: 'ti-close',
      message: `The link will stop working: it is cancelled here and at ${GATEWAY_LABELS[link.gateway] || link.gateway}. This cannot be undone, but a new link can be created afterwards. Nobody is told that the link was cancelled.`,
      confirmLabel: 'Cancel Link',
      danger: true,
      defaultCancel: true,
    });
    if (!ok) return;

    setBusy('cancel');
    setError('');
    setNotice(null);
    await submitOnce(async (idempotencyKey) => {
      try {
        const result = await cancelPaymentLink(current.id, { idempotencyKey });
        setNotice(result.cancelledAtGateway
          ? { tone: 'info', text: 'The link was cancelled here and at the gateway.' }
          : { tone: 'warning', text: 'The link was cancelled here, but the gateway did not confirm it. A payment that still arrives on it will not be applied on its own: it is flagged for you to reconcile.' });
        accept(result, 'Payment Link Cancelled', result.payment.label);
      } catch (err) {
        const failure = fail(err, 'Could not cancel the link.');
        if (failure.status === 409) onUpdated?.(null);
        throw err;
      } finally {
        setBusy('');
      }
    });
  }

  async function copy() {
    if (!link?.url) return;
    try {
      await navigator.clipboard.writeText(link.url);
      setCopied(true);
      window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('The link could not be copied. Select it and copy it by hand.');
    }
  }

  const state = link ? (STATUS[link.status] || { label: link.status, icon: 'ti-link' }) : null;
  const notApplied = Boolean(link) && link.status === 'paid' && unpaid;
  const emailPreview = preview ? (
    <div>
      <p className="pl-section-title"><Icon className="ti ti-email" /> The email, exactly as it is sent</p>
      <p className="pl-subject">To <strong>{preview.to?.name || 'the student'} &lt;{preview.to?.email}&gt;</strong> · Subject: <strong>{preview.subject}</strong></p>
      {/* Sanitised before it is shown. */}
      <div className="co-email-preview" data-theme="light" aria-label="Email preview" dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(preview.html || '', { FORBID_TAGS: ['style', 'form'], FORBID_ATTR: ['srcset'] }) }} />
      <p className="field-hint">The link reads {'{{payment_link}}'} here; the real one is put in when the email is sent.</p>
    </div>
  ) : null;

  return (
    <div className="legacy-modal-backdrop is-drawer active pl-drawer" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !working) onClose(); }}>
      <div className="legacy-modal-dialog" role="dialog" aria-modal="true" aria-label="Payment link">
        <div className="legacy-modal-header">
          <h3><Icon className="ti ti-link" /> {composing ? 'Share Payment Link' : 'Payment Link'}</h3>
          <button type="button" className="legacy-modal-close" onClick={onClose} disabled={working} aria-label="Close"><Icon className="ti ti-close" /></button>
        </div>

        <div className="legacy-modal-body">
          <dl className="pl-summary" data-testid="payment-link-summary">
            <div><dt>Installment</dt><dd>{current.label}<small>Order {orderNumber}{current.dueOn ? ` · due ${fmtDay(current.dueOn)}` : ''}</small></dd></div>
            <div><dt>{composing ? 'The link will collect' : 'Amount of the link'}</dt><dd className="pl-amount">{formatMoney(composing ? (preview?.amount ?? current.amount) : (link?.amount ?? current.amount), { currency: current.currency })}</dd></div>
            <div><dt>Student</dt><dd>{current.customer?.name || '—'}</dd></div>
            <div>
              <dt>Contact</dt>
              <dd>
                {(preview?.to?.email ?? current.customer?.email) || 'No email address'}
                <small>{(preview?.to?.mobile ? formatPhone(preview.to, 'mobile') : formatPhone(current.customer, 'mobile')) || 'No mobile number'}</small>
              </dd>
            </div>
          </dl>

          {notice ? <p className={`pl-note${notice.tone === 'info' ? '' : ` is-${notice.tone}`}`} role="status"><Icon className={`ti ${notice.tone === 'good' ? 'ti-check' : notice.tone === 'warning' ? 'ti-alert' : 'ti-info-alt'}`} /> <span>{notice.text}</span></p> : null}
          {error ? <p className="pl-note is-error" role="alert"><Icon className="ti ti-alert" /> <span>{error}</span></p> : null}

          {composing ? (
            <>
              {link && link.status !== 'active' ? (
                <p className="pl-note"><Icon className="ti ti-info-alt" /> <span>The last link ({GATEWAY_LABELS[link.gateway] || link.gateway}, {formatMoney(link.amount, { currency: link.currency || current.currency })}) is {link.status}. A new one can be created.</span></p>
              ) : null}
              {loading && !preview ? <div className="co-drawer-state"><Icon className="ti ti-reload co-spin" /> Preparing…</div> : null}
              {previewError ? <p className="pl-note is-error" role="alert"><Icon className="ti ti-alert" /> <span>{previewError}</span></p> : null}

              {noGateway ? (
                <p className="pl-note is-warning" role="alert" data-testid="payment-link-not-configured">
                  <Icon className="ti ti-alert" />
                  <span>
                    No payment gateway is set up yet, so a link cannot be created. Enter the Razorpay or Zoho Payments credentials under <a href="/settings">Settings → Payments</a>, run “Test connection” there, then come back.
                  </span>
                </p>
              ) : null}

              {preview && !noGateway ? (
                <>
                  <div className="asset-form-grid">
                    <div className="field-cell">
                      <div className="float-field float-always">
                        <Select className="float-control" value={chosenName} onChange={(event) => setGateway(event.target.value)} disabled={working} aria-label="Payment gateway">
                          {configured.map((entry) => <option key={entry.name} value={entry.name}>{entry.label}{entry.name === preview.defaultGateway ? ' (default)' : ''}</option>)}
                        </Select>
                        <span className="float-label">Payment gateway</span>
                      </div>
                      {(preview.gateways || []).some((entry) => !entry.configured) ? (
                        <span className="field-hint">{(preview.gateways || []).filter((entry) => !entry.configured).map((entry) => entry.label).join(' and ')} {(preview.gateways || []).filter((entry) => !entry.configured).length === 1 ? 'is' : 'are'} not set up in Settings → Payments, so {(preview.gateways || []).filter((entry) => !entry.configured).length === 1 ? 'it is' : 'they are'} not offered.</span>
                      ) : null}
                    </div>
                    <div className="field-cell">
                      <p className="field-static-label" style={{ margin: 0 }}>The link is for exactly <strong>{formatMoney(preview.amount, { currency: preview.currency || current.currency })}</strong> and can be paid until <strong>{fmtDay(preview.expiresOn)}</strong>. When it is paid, the installment is marked as paid on its own.</p>
                    </div>
                  </div>

                  <label className="pl-check">
                    <input type="checkbox" checked={sendEmail && preview.canEmail} disabled={!preview.canEmail || working} onChange={(event) => setSendEmail(event.target.checked)} />
                    <span>
                      Email the link to the student
                      <small>
                        {preview.canEmail
                          ? `Sent to ${preview.to.email} as soon as the link is created. Untick to only create the link and pass it on yourself.`
                          : 'This student has no email address, so nothing can be emailed: the link is created for you to copy and pass on.'}
                      </small>
                    </span>
                  </label>

                  {sendEmail && preview.canEmail ? emailPreview : (
                    <p className="pl-note"><Icon className="ti ti-info-alt" /> <span>No email, SMS or WhatsApp message is sent. After the link is created you copy it from here.</span></p>
                  )}
                </>
              ) : null}
            </>
          ) : null}

          {!composing && link ? (
            <>
              <dl className="pl-summary" data-testid="payment-link-details">
                <div>
                  <dt>Status</dt>
                  <dd><span className={`pl-status is-${notApplied ? 'warning' : link.status}`}><Icon className={`ti ${state.icon}`} /> {state.label}{notApplied ? ', not applied' : ''}</span></dd>
                </div>
                <div><dt>Gateway</dt><dd>{GATEWAY_LABELS[link.gateway] || link.gateway}</dd></div>
                <div><dt>Created</dt><dd>{fmtMoment(link.createdAt)}<small>by {link.createdByName || link.createdBy || 'the system'}</small></dd></div>
                <div>
                  <dt>Emailed</dt>
                  <dd>{link.sentAt ? fmtMoment(link.sentAt) : 'Not emailed'}{link.sentAt && link.sentTo ? <small>to {link.sentTo}</small> : null}</dd>
                </div>
                {link.status === 'paid' ? (
                  <div><dt>Paid at the gateway</dt><dd>{fmtMoment(link.paidAt)}<small>{link.amountPaid != null ? formatMoney(link.amountPaid, { currency: link.currency || current.currency }) : ''}{link.gatewayPaymentId ? ` · ${link.gatewayPaymentId}` : ''}</small></dd></div>
                ) : (
                  <div><dt>{link.status === 'active' ? 'Can be paid until' : 'Was payable until'}</dt><dd>{link.expiresAt ? fmtMoment(link.expiresAt) : '—'}</dd></div>
                )}
                <div><dt>Last checked with the gateway</dt><dd>{link.checkedAt ? fmtMoment(link.checkedAt) : 'Never'}</dd></div>
              </dl>

              {notApplied ? (
                <p className="pl-note is-warning" role="alert">
                  <Icon className="ti ti-alert" />
                  <span>
                    {link.amountPaid != null && link.amountPaid !== link.amount
                      ? `The gateway reports ${formatMoney(link.amountPaid, { currency: link.currency || current.currency })} paid on this link, which was for ${formatMoney(link.amount, { currency: link.currency || current.currency })}.`
                      : 'This link was paid at the gateway after the installment had changed.'}
                    {' '}The installment was NOT marked as paid. Check the payment{link.gatewayPaymentId ? ` ${link.gatewayPaymentId}` : ''} in the gateway’s dashboard, then mark the installment as paid by hand or refund the payment there.
                  </span>
                </p>
              ) : null}

              {link.url ? (
                <div className="pl-url">
                  <code data-testid="payment-link-url">{link.url}</code>
                  <button type="button" className="legacy-btn legacy-btn-default" onClick={copy}><Icon className={`ti ${copied ? 'ti-check' : 'ti-copy'}`} /> {copied ? 'Copied' : 'Copy'}</button>
                  <a className="legacy-btn legacy-btn-default" href={link.url} target="_blank" rel="noopener noreferrer"><Icon className="ti ti-new-window" /> Open</a>
                </div>
              ) : (
                <p className="pl-note"><Icon className="ti ti-info-alt" /> <span>This link was made at the gateway but its address never reached this system. Find it in the gateway’s dashboard.</span></p>
              )}

              <div className="pl-actions">
                <button type="button" className="legacy-btn legacy-btn-default" onClick={check} disabled={working}><Icon className={`ti ti-reload${busy === 'check' ? ' co-spin' : ''}`} /> {busy === 'check' ? 'Asking the gateway…' : 'Check status'}</button>
                {link.status === 'active' && unpaid && !link.sentAt && preview?.canEmail ? (
                  <button type="button" className="legacy-btn legacy-btn-default" onClick={emailExisting} disabled={working}><Icon className="ti ti-email" /> {busy === 'email' ? 'Sending…' : 'Send by email'}</button>
                ) : null}
                {link.status === 'active' ? (
                  <button type="button" className="legacy-btn legacy-btn-default" onClick={cancel} disabled={working}><Icon className="ti ti-close" /> {busy === 'cancel' ? 'Cancelling…' : 'Cancel link'}</button>
                ) : null}
                {link.status !== 'active' && link.status !== 'paid' && unpaid ? (
                  <button type="button" className="legacy-btn legacy-btn-default" onClick={() => { setComposing(true); setNotice(null); setError(''); }} disabled={working}><Icon className="ti ti-plus" /> Create a new link</button>
                ) : null}
              </div>

              {link.status === 'active' && unpaid && !link.sentAt && preview?.canEmail ? emailPreview : null}
            </>
          ) : null}
        </div>

        <div className="legacy-modal-footer">
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={working}>{composing ? 'Cancel' : 'Close'}</button>
          {composing && preview && !noGateway ? (
            <button type="button" className="legacy-btn legacy-btn-success" onClick={create} disabled={working || !chosen} data-testid="payment-link-create">
              <Icon className={`ti ${sendEmail && preview.canEmail ? 'ti-email' : 'ti-link'}`} /> {busy === 'create' ? 'Creating…' : (sendEmail && preview.canEmail ? 'Create Link & Send Email' : 'Create Link')}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
