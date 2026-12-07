import { api } from './api';

// The Forms page (crispr-api, /api/admin/forms). Reading the catalog,
// submissions and recipients needs forms.view; form sets and sharing a form
// need forms.edit. Every time is epoch seconds.
const BASE = '/admin/forms';

export const AUDIENCES = ['STUDENTS', 'INSTRUCTORS', 'MENTORS', 'USERS'];
export const SET_NAME_MAX = 120;
export const DISPATCH_MAX = 100;

// The fixed forms of the public forms app:
// [{ id, title, version, audiences: ['STUDENTS'], fields: [{ key, label, type, required }],
//    submissions, recipients, previewUrl }]
export async function listForms(config) {
  const { data } = await api.get(BASE, config);
  return data?.data || [];
}

// Submissions, newest first: of one form (formId), of one mobile across forms
// (mobile), or matching a name or mobile (search). Resolves with
// { rows: [{ id, formId, formTitle, name, countryCode, mobile, submittedAt, student: null | { id, name } }], total, lastPage }.
export async function listSubmissions({ formId, mobile, countryCode, search, page = 1, perPage = 20 } = {}, config) {
  const params = { page, perPage };
  if (formId) params.formId = formId;
  if (mobile) params.mobile = mobile;
  // The number's country code beside it (the institute's when left out).
  if (mobile && countryCode) params.countryCode = countryCode;
  if (search) params.search = search;
  const { data } = await api.get(`${BASE}/submissions`, { ...config, params });
  return { rows: data?.data || [], total: data?.meta?.total || 0, lastPage: data?.meta?.last_page || 1 };
}

// One submission: the list row plus formVersion and
// answers: [{ key, label, type, value }] in the order the form asks them.
// A signature's value is a PNG data URL; a checkbox's a boolean; blank is null.
export async function getSubmission(id, config) {
  const { data } = await api.get(`${BASE}/submissions/${encodeURIComponent(id)}`, config);
  return { ...data.data, answers: data.data?.answers || [] };
}

// Who a form was shared with. status: 'all' | 'submitted' | 'pending'.
// { rows: [{ id, recipientType, recipientId, name, mobile, sharedAt, setName,
//            submitted, submissionId, submittedAt, link }],
//   total, lastPage, summary: { shared, submitted, pending } }
// `link` is the person's own form link (null when the server cannot make links).
export async function listRecipients(formId, { search, status = 'all', page = 1, perPage = 20 } = {}, config) {
  const params = { page, perPage, status };
  if (search) params.search = search;
  const { data } = await api.get(`${BASE}/${encodeURIComponent(formId)}/recipients`, { ...config, params });
  return {
    rows: data?.data || [],
    total: data?.meta?.total || 0,
    lastPage: data?.meta?.last_page || 1,
    summary: data?.meta?.summary || { shared: 0, submitted: 0, pending: 0 },
  };
}

// People to look up the forms of, the closest first (at most 8), by name,
// mobile number, student ID, email or candidate key:
// [{ studentId, name, mobile, email, candidateKey, shared, submitted }].
// studentId is null for someone who submitted from a number no student has;
// countryCode and mobile are null for a student whose number is not a mobile
// number of its country, who has no forms.
export async function searchFormCandidates(search, config) {
  const { data } = await api.get(`${BASE}/candidates`, { ...config, params: { search } });
  return data?.data || [];
}

// The forms one mobile number (with its countryCode) was sent or has submitted, the latest first:
// { person: { name, mobile, student: null | { id, name } },
//   forms: [{ formId, formTitle, sharedAt, setName, submitted, submissionId, submittedAt }] }
// sharedAt is null for a form submitted without being shared from here.
export async function getCandidateForms(mobile, config, countryCode) {
  const params = countryCode ? { mobile, countryCode } : { mobile };
  const { data } = await api.get(`${BASE}/candidates/forms`, { ...config, params });
  return { person: data.data?.person || { name: '', countryCode: countryCode || null, mobile, student: null }, forms: data.data?.forms || [] };
}

// Form sets: [{ id, name, formIds, forms: [{ id, title }], audiences, updatedAt }]
export async function listFormSets(config) {
  const { data } = await api.get(`${BASE}/sets`, config);
  return data?.data || [];
}

export async function createFormSet({ name, formIds }) {
  const { data } = await api.post(`${BASE}/sets`, { name, formIds });
  return data.data;
}

export async function updateFormSet(id, { name, formIds }) {
  const { data } = await api.put(`${BASE}/sets/${encodeURIComponent(id)}`, { name, formIds });
  return data.data;
}

export async function deleteFormSet(id) {
  await api.delete(`${BASE}/sets/${encodeURIComponent(id)}`);
}

// People of one audience, searched on the server by name, email or mobile
// (first 25): [{ id, name, detail, mobile }]. `mobile` is null for someone
// whose number is not a mobile number of its country, who cannot be sent a form.
export async function searchFormPeople({ type, search }, config) {
  const params = { type };
  if (search) params.search = search;
  const { data } = await api.get(`${BASE}/people`, { ...config, params });
  return data?.data || [];
}

// Share one form (formId) or a set (setId) with people of one audience.
// Nothing is sent: the share is recorded and each person's links come back.
// { forms: [{ id, title }],
//   shared: [{ id, name, mobile, whatsappNumber, sharedAt, links: [{ formId, title, url }] }],
//   skipped: [{ id, name, reason }] }
export async function dispatchForms({ formId, setId, recipientType, recipientIds }) {
  const body = { recipientType, recipientIds };
  if (setId) body.setId = setId;
  else body.formId = formId;
  const { data } = await api.post(`${BASE}/dispatch`, body);
  return { forms: data.data?.forms || [], shared: data.data?.shared || [], skipped: data.data?.skipped || [] };
}
