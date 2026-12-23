import React, { useState } from 'react';
import Icon from '../Icon';
import { EmailFrame } from '../EmailPreviewDialog';
import { formatInstituteDateTime } from './messengerTime';
import { instituteLocale } from '../../lib/localisation';
import { formatBroadcastCost } from '../../lib/broadcastCost';

function students(n) {
  const count = Number(n) || 0;
  return `${count.toLocaleString(instituteLocale())} student${count === 1 ? '' : 's'}`;
}

const ROW_LABEL = { fontSize: '12px', fontWeight: 600, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.4px', marginBottom: '4px' };
const ROW_VALUE = { fontSize: '14px', color: 'var(--ink)' };

/**
 * The last step before a broadcast is sent or scheduled: who gets it (the
 * audience and the number of students, each counted once), on which channels,
 * when, about what it costs, and the message as one recipient gets it. Nothing is sent until
 * "Send now" / "Schedule" here is pressed.
 *
 *   summary  { audienceLabel, audienceDetail, count, channels: [label],
 *              notifyParents, scheduledIso, sample: { name, personalised,
 *              subject, message }, email: { emails, audience, previews } | null }
 *   onConfirm  () => void (guarded by the caller against a second click)
 */
export default function ConfirmBroadcastDialog({ summary, busy, onConfirm, onClose }) {
  const [showEmail, setShowEmail] = useState(false);
  if (!summary) return null;

  const { audienceLabel, audienceDetail, count, channels, notifyParents, scheduledIso, sample, email } = summary;
  const firstEmail = email?.previews?.[0] || null;
  const empty = !count;
  const confirmLabel = scheduledIso ? `Schedule for ${students(count)}` : `Send now to ${students(count)}`;

  return (
    <div className="legacy-modal-backdrop active" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div className="legacy-modal-dialog" role="dialog" aria-modal="true" aria-labelledby="msg-confirm-title" style={{ maxWidth: '720px', width: '100%' }}>
        <div className="legacy-modal-header">
          <h3 id="msg-confirm-title"><Icon className="ti ti-location-arrow" /> {scheduledIso ? 'Confirm the scheduled broadcast' : 'Confirm the broadcast'}</h3>
          <button type="button" className="legacy-modal-close" aria-label="Close" disabled={busy} onClick={onClose}><Icon className="ti ti-close" /></button>
        </div>

        <div className="legacy-modal-body" style={{ maxHeight: '65vh', overflowY: 'auto' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '16px', marginBottom: '18px' }}>
            <div>
              <div style={ROW_LABEL}>Audience</div>
              <div style={ROW_VALUE}><strong>{audienceLabel}</strong>{audienceDetail ? <div style={{ color: 'var(--ink-2)', fontSize: '13px', marginTop: '2px' }}>{audienceDetail}</div> : null}</div>
            </div>
            <div>
              <div style={ROW_LABEL}>Recipients</div>
              <div style={{ ...ROW_VALUE, fontWeight: 700, color: empty ? 'var(--danger)' : 'var(--ink)' }}>{students(count)}</div>
              <div style={{ color: 'var(--muted)', fontSize: '12px', marginTop: '2px' }}>Each student is counted once.</div>
            </div>
            <div>
              <div style={ROW_LABEL}>Channels</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                {channels.map((ch) => (
                  <span key={ch} style={{ background: 'var(--indigo-94)', color: 'var(--indigo-46)', padding: '3px 9px', borderRadius: '6px', fontSize: '12px', fontWeight: 700 }}>{ch}</span>
                ))}
                {notifyParents ? <span style={{ background: 'var(--warning-bg)', color: 'var(--orange-56)', padding: '3px 9px', borderRadius: '6px', fontSize: '12px', fontWeight: 700 }}>+ Parents on WhatsApp</span> : null}
              </div>
            </div>
            <div>
              <div style={ROW_LABEL}>When</div>
              <div style={ROW_VALUE}>{scheduledIso ? formatInstituteDateTime(scheduledIso) : 'Now, as soon as you confirm'}</div>
            </div>
            <div>
              <div style={ROW_LABEL}>Approx. cost</div>
              <div style={{ ...ROW_VALUE, fontWeight: 700 }}>{formatBroadcastCost(count, channels, notifyParents)}</div>
            </div>
          </div>

          {empty ? (
            <div role="alert" style={{ background: 'var(--danger-bg)', border: '1px solid var(--danger-line)', color: 'var(--danger)', borderRadius: '8px', padding: '10px 14px', fontSize: '13px', marginBottom: '16px' }}>
              No student is in this audience, so there is no one to send it to.
            </div>
          ) : null}

          <div style={ROW_LABEL}>The message</div>
          <div style={{ color: 'var(--muted)', fontSize: '12px', marginBottom: '8px' }}>
            {sample?.personalised
              ? <>As <strong style={{ color: 'var(--ink-2)' }}>{sample.name || 'the first student'}</strong> gets it; each student sees their own details.</>
              : 'Personalisation is shown with stand-in values.'}
          </div>
          <div style={{ background: 'var(--surface-sunken)', border: '1px solid var(--line)', borderRadius: '10px', padding: '14px 16px', marginBottom: '14px' }}>
            <div style={{ fontWeight: 700, fontSize: '15px', color: 'var(--ink)', marginBottom: '6px' }}>{sample?.subject}</div>
            <div style={{ fontSize: '14px', color: 'var(--ink)', whiteSpace: 'pre-wrap', lineHeight: 1.6 }}>{sample?.message}</div>
          </div>

          {email ? (
            <div>
              {firstEmail ? (
                <>
                  <button type="button" className="legacy-btn legacy-btn-default legacy-btn-small" onClick={() => setShowEmail((v) => !v)}>
                    <Icon className="ti ti-email" /> {showEmail ? 'Hide the email' : 'Show the email as sent'}
                  </button>
                  {showEmail ? (
                    <div style={{ marginTop: '10px' }}>
                      <div style={{ fontSize: '12px', color: 'var(--muted)', marginBottom: '6px' }}>To {firstEmail.to?.name ? `${firstEmail.to.name} ` : ''}&lt;{firstEmail.to?.email}&gt; · Subject: {firstEmail.subject}</div>
                      <EmailFrame html={firstEmail.html} title="The email as sent" />
                    </div>
                  ) : null}
                </>
              ) : (
                <div style={{ fontSize: '13px', color: 'var(--orange-56)' }}>No one in this audience has an email address, so no email will go out. The other channels are still sent.</div>
              )}
              <div style={{ fontSize: '12px', color: 'var(--muted)', marginTop: '8px' }}>A student without an email address, or who has opted out, gets no email.</div>
            </div>
          ) : null}
        </div>

        <div className="legacy-modal-footer">
          <button type="button" className="legacy-btn legacy-btn-default" disabled={busy} onClick={onClose}>Back to editing</button>
          <button type="button" className="legacy-btn legacy-btn-primary" disabled={busy || empty} onClick={onConfirm}>
            <Icon className={`ti ${scheduledIso ? 'ti-time' : 'ti-location-arrow'}`} /> {busy ? (scheduledIso ? 'Scheduling…' : 'Sending…') : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
