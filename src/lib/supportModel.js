import { formatInstitute } from './instituteTime.js';
import { instituteLocale } from './localisation.js';

// What the Support screens share: the fixed values of a ticket and how they
// are shown.

// The values the API stores; 'None' is a ticket nobody has tagged yet.
export const TAGS = ['None', 'Purchase', 'Escalation', 'Feedback', 'Complaint', 'Legal', 'Technical Issue', 'Other'];

const TAG_LABELS = { None: 'Untagged', Legal: 'Legal Issue' };
export const tagLabel = (tag) => TAG_LABELS[tag] || tag || 'Untagged';

export const TICKET_STATUSES = ['DRAFT', 'IN_PROGRESS', 'RESOLVED'];
export const TICKET_STATUS_LABEL = { DRAFT: 'Draft', IN_PROGRESS: 'In Progress', RESOLVED: 'Resolved' };
export const statusLabel = (status) => TICKET_STATUS_LABEL[status] || status || '';
export const isOpenStatus = (status) => status === 'DRAFT' || status === 'IN_PROGRESS';

// Where a ticket came from. Website tickets are not raised yet; the entry is
// here so they show correctly the day the API sends them.
export const SOURCES = {
  APP: { label: 'Mobile App', icon: 'ti-mobile', className: 'app_ticket' },
  WHATSAPP: { label: 'WhatsApp', icon: 'ti-comment-alt', className: 'whatsapp' },
  WEBSITE: { label: 'Website', icon: 'ti-world', className: 'website' },
};
export const sourceMeta = (source) => SOURCES[String(source || '').toUpperCase()] || SOURCES.WHATSAPP;

// The Support screen with one ticket's drawer open.
export const ticketPath = (ticket) => `/support?tab=tickets&ticket=${encodeURIComponent(ticket.ticketCode)}`;

export function toDate(value) {
  if (!value) return null;
  if (value instanceof Date) return value;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

// A moment on the institute's clock (lib/instituteTime.js), never the browser's.
export function formatDateTime(value) {
  const d = toDate(value);
  return d ? formatInstitute(d.getTime(), { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
}

/** A moment's day on the institute's calendar; a bare YYYY-MM-DD is that calendar day as it is. */
export function formatDay(value) {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return new Intl.DateTimeFormat(instituteLocale(), { timeZone: 'UTC', day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(`${value}T00:00:00Z`));
  }
  const d = toDate(value);
  return d ? formatInstitute(d.getTime(), { day: '2-digit', month: 'short', year: 'numeric' }) : '';
}

// Created to resolved, as the report shows it: hours under two days, days after.
export function formatDuration(hours) {
  if (hours === null || hours === undefined || hours === '') return '';
  const h = Number(hours);
  if (!Number.isFinite(h)) return '';
  if (h < 1) return `${Math.max(1, Math.round(h * 60))} min`;
  if (h < 48) return `${Math.round(h * 10) / 10} h`;
  return `${Math.round((h / 24) * 10) / 10} days`;
}
