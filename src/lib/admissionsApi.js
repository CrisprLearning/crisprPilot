import { api } from './api';

// Admission workflow API (crispr-api app/Modules/Admission), documented in
// ADMISSIONS_API_CONTRACT.md. A course with the workflow on takes students in
// through three pools: interest -> shortlist -> selection -> batch.
const BASE = '/admin/admissions';

export const POOLS = [
  { id: 'interest', title: 'Interest Pool' },
  { id: 'shortlist', title: 'Shortlist Pool' },
  { id: 'selection', title: 'Selection Pool' },
];

export const SCREENING_TYPES = [
  { value: 'interview', label: 'Interview' },
  { value: 'exam', label: 'Online Exam' },
  { value: 'both', label: 'Both' },
  { value: 'none', label: 'None' },
];

export const SCREENING_RESULTS = { pending: 'Pending', pass: 'Pass', fail: 'Fail' };

/**
 * Email templates. `pool` is the only pool a template is sent from; `fields`
 * are what staff fill in when sending (the same for every student of a bulk
 * send).
 */
export const EMAIL_TEMPLATES = {
  interview: {
    label: 'Interview Invite',
    pool: 'interest',
    fields: [
      { key: 'date', label: 'Interview date', type: 'date', required: true },
      { key: 'time', label: 'Interview time', placeholder: '10:30 AM', required: true, max: 40 },
      { key: 'venue', label: 'Link or venue', placeholder: 'https://meet… or the room and address', required: true, max: 300, full: true },
      { key: 'instructions', label: 'Instructions', type: 'textarea', max: 2000 },
    ],
  },
  exam: {
    label: 'Online Exam Details',
    pool: 'interest',
    fields: [
      { key: 'date', label: 'Exam date', type: 'date', required: true },
      { key: 'time', label: 'Exam time', placeholder: '10:00 AM', max: 40 },
      { key: 'duration', label: 'Duration', placeholder: '60 minutes', required: true, max: 60 },
      { key: 'link', label: 'Exam link', placeholder: 'https://…', required: true, max: 300, full: true },
      { key: 'login', label: 'Login details', type: 'textarea', max: 500 },
      { key: 'syllabus', label: 'Syllabus', type: 'textarea', max: 2000 },
    ],
  },
  invite: {
    label: 'Pay & Join Invite',
    pool: 'shortlist',
    fields: [{ key: 'note', label: 'Note (optional)', type: 'textarea', max: 2000 }],
  },
  welcome: {
    label: 'Welcome Email',
    pool: 'selection',
    fields: [{ key: 'note', label: 'Note (optional)', type: 'textarea', max: 2000 }],
  },
};

/** The most students one bulk action takes (AdmissionService::BULK_MAX). */
export const BULK_MAX = 500;

function unwrap(data) {
  // Server envelope: { success, data }
  if (data && typeof data === 'object' && 'data' in data) return data.data;
  return data;
}

/** Courses with the workflow on: { id, code, title, screeningType, inviteValidDays, counts, applicationCount }. */
export async function listCourses() {
  const { data } = await api.get(`${BASE}/courses`);
  return unwrap(data) || [];
}

/** Every catalog course with its admission setup (`admissionFlow` false when it never had one). */
export async function listCatalogCourses() {
  const { data } = await api.get(`${BASE}/catalog-courses`);
  return unwrap(data) || [];
}

/** { admissionFlow, screeningType, inviteValidDays } -> the course. Needs admissions.manage. */
export async function saveCourse(courseId, setup) {
  const { data } = await api.put(`${BASE}/courses/${courseId}`, setup);
  return unwrap(data);
}

/** Every student in the course's three pools. */
export async function listApplications(courseId) {
  const { data } = await api.get(`${BASE}/courses/${courseId}/applications`);
  return unwrap(data) || [];
}

/** Active batches of the course: { id, name, dateStart, dateEnd, capacity, mappedCount }. */
export async function listBatches(courseId) {
  const { data } = await api.get(`${BASE}/courses/${courseId}/batches`);
  return unwrap(data) || [];
}

/** Leads -> Interest Pool. Returns { applications, failed: [{ id: leadId, message }] }. */
export async function addLeads(courseId, leadIds, note) {
  const { data } = await api.post(`${BASE}/courses/${courseId}/applications`, { leadIds, note });
  return unwrap(data);
}

/** { application, events } */
export async function getTimeline(id) {
  const { data } = await api.get(`${BASE}/applications/${id}/timeline`);
  return unwrap(data);
}

// The bulk actions below return { applications, failed: [{ id, message }] }:
// each student succeeds or fails alone.

export async function setScreening(ids, result, { reject = false, reason = '' } = {}) {
  const { data } = await api.post(`${BASE}/applications/screening`, { ids, result, reject, reason });
  return unwrap(data);
}

export async function moveToShortlist(ids, note) {
  const { data } = await api.post(`${BASE}/applications/move-to-shortlist`, { ids, note });
  return unwrap(data);
}

/** Shortlist -> Interest. Needs admissions.manage. Returns the application. */
export async function moveBack(id, reason) {
  const { data } = await api.post(`${BASE}/applications/${id}/move-back`, { reason });
  return unwrap(data);
}

/** Returns { removed: [id], failed }. */
export async function removeFromPool(ids, reason) {
  const { data } = await api.post(`${BASE}/applications/remove`, { ids, reason });
  return unwrap(data);
}

/** The email as one student would get it: { to, subject, html }. Sends nothing. */
export async function previewEmail(id, template, fields) {
  const { data } = await api.post(`${BASE}/applications/email-preview`, { id, template, fields });
  return unwrap(data);
}

export async function sendEmail(ids, template, fields) {
  const { data } = await api.post(`${BASE}/applications/send-email`, { ids, template, fields });
  return unwrap(data);
}

/** All or nothing. Returns { applications, batch }. */
export async function addToBatch(ids, batchId) {
  const { data } = await api.post(`${BASE}/applications/add-to-batch`, { ids, batchId });
  return unwrap(data);
}
