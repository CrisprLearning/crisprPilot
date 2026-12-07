import React, { useEffect, useState } from 'react';
import * as client from '../../lib/admissionsApi';
import { apiError } from '../../lib/api';
import Icon from '../Icon';
import { Drawer } from './AdmissionModals';
import { formatMoney } from '../../lib/money';
import { formatPhone } from '../../lib/phone';
import { instituteDateFormat } from '../../lib/instituteTime';

const POOL_TITLE = { interest: 'Interest Pool', shortlist: 'Shortlist Pool', selection: 'Selection Pool' };
const RESULT = { pass: 'Pass', fail: 'Fail', pending: 'Pending' };

function formatDateTime(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : instituteDateFormat({ day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(date);
}

/** What happened, in words, with the icon for its kind. */
export function describeAdmissionEvent(event) {
  switch (event.type) {
    case 'added': return { icon: 'ti-plus', title: 'Added to Interest Pool' };
    case 'email': return { icon: 'ti-email', title: `${event.templateLabel || 'Email'} sent`, detail: event.meta?.to ? `To ${event.meta.to}` : '' };
    case 'screening_result': return { icon: 'ti-check-box', title: `Screening result: ${RESULT[event.meta?.result] || event.meta?.result || ''}` };
    case 'rejected': return { icon: 'ti-na', title: 'Rejected after screening' };
    case 'moved': return { icon: 'ti-arrow-right', title: `Moved to ${POOL_TITLE[event.toPool] || event.toPool}` };
    case 'moved_back': return { icon: 'ti-arrow-left', title: `Moved back to ${POOL_TITLE[event.toPool] || event.toPool}` };
    case 'removed': return { icon: 'ti-trash', title: `Removed from ${POOL_TITLE[event.fromPool] || 'the pool'}` };
    case 'payment': return {
      icon: 'ti-wallet',
      title: 'Payment done, moved to Selection Pool',
      detail: event.meta?.orderId ? `Order #${event.meta.orderId} · ${formatMoney(event.meta.amount ?? 0, { currency: event.meta.currency })}` : '',
    };
    case 'batch_added': return { icon: 'ti-layout-grid2', title: `Added to batch ${event.meta?.batchName || ''}`.trim() };
    default: return { icon: 'ti-info-alt', title: event.type };
  }
}

export default function AdmissionTimelineDrawer({ row, course, onClose }) {
  const [events, setEvents] = useState(null);
  const [application, setApplication] = useState(row);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    client.getTimeline(row.id)
      .then((data) => { if (!cancelled) { setEvents(data.events); setApplication(data.application); } })
      .catch((err) => { if (!cancelled) setError(apiError(err, 'Could not load the timeline.').message); });
    return () => { cancelled = true; };
  }, [row.id]);

  return (
    <Drawer title={row.name} icon="ti-time" onClose={onClose}>
      <div className="asset-form-section">
        <div className="asset-form-section-title"><Icon className="ti ti-user" /> Where They Stand</div>
        <div className="adm-tl-summary">
          <span className="status-pill status-success">{application.statusLabel}</span>
          <span className="status-pill status-info">{POOL_TITLE[application.stage]}</span>
          {course && <span className="status-pill status-info">{course.title}</span>}
        </div>
        <p className="field-static-label adm-tl-contact">{[formatPhone(application), application.email].filter(Boolean).join(' · ') || 'No contact details'}</p>
        {application.rejectReason && <p className="field-hint">Rejected: {application.rejectReason}</p>}
      </div>

      <div className="asset-form-section">
        <div className="asset-form-section-title"><Icon className="ti ti-time" /> Timeline</div>
        {error && <p className="adm-notice" role="alert"><Icon className="ti ti-alert" /><span>{error}</span></p>}
        {!error && events === null && <p className="field-hint">Loading…</p>}
        {events && (
          <ol className="adm-tl">
            {events.map((event) => {
              const d = describeAdmissionEvent(event);
              return (
                <li key={event.id}>
                  <span className="adm-tl-icon"><Icon className={`ti ${d.icon}`} /></span>
                  <div>
                    <strong>{d.title}</strong>
                    {d.detail && <p>{d.detail}</p>}
                    {event.note && <p className="adm-tl-note">“{event.note}”</p>}
                    <small>{formatDateTime(event.at)}{event.by ? ` · ${event.by}` : ''}</small>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </Drawer>
  );
}
