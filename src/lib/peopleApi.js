// Client for the People module's staff directories (crispr-api
// app/Modules/People/Routes/admin.php), served under /api/admin/people.
//
//   GET  /instructor/list      page, size (max 500), searchKey (name/email/mobile),
//                              sortBy (name | joined), order (ASC | DESC), filterBy (expertSubject contains)
//   GET  /instructor/profile   ?id=
//   GET  /instructor/metadata  → { subjects: [...], total }
//   POST /instructor/add       multipart: name*, brief*, mobile*, expertSubject*, email,
//                              qualifications, experienceYears, status, photo
//   POST /instructor/update    ?id=  multipart: any of the fields above
//
//   GET  /mentor/list          page, size, searchKey, sortBy (name | joined), order
//   GET  /mentor/profile       ?id=
//   GET  /mentor/metadata      → { specialisations: [...] }
//   GET  /mentor/get-mapped-candidates  ?id=  page, size, searchKey
//   POST /mentor/add           multipart: name*, brief*, mobile*, specialisation*, almaMater*,
//                              graduationYear*, email, adminUserId, status, photo
//   POST /mentor/update        ?id=  multipart: any of the fields above
//
// Success bodies are { status: "success", data, meta: { page, size, total, totalPages } }.
// Failures reject with the standard error body (see api.js apiError).
// There is no delete endpoint for either directory, and no endpoint that
// writes the mentor ↔ student mapping.

import { api } from './api';

const BASE = '/admin/people';

// The photo rule the API enforces: jpg / jpeg / png / webp, at most 5 MB.
export const STAFF_PHOTO_ACCEPT = 'image/jpeg,image/png,image/webp';
export const STAFF_PHOTO_MAX_BYTES = 5 * 1024 * 1024;

// Returns a message when the file would be refused, else ''.
export function staffPhotoProblem(file) {
  if (!file) return '';
  if (!STAFF_PHOTO_ACCEPT.split(',').includes(file.type)) return 'The photo must be a JPG, PNG or WEBP image.';
  if (file.size > STAFF_PHOTO_MAX_BYTES) return 'The photo must be 5 MB or smaller.';
  return '';
}

function toFormData(fields, photo) {
  const form = new FormData();
  Object.entries(fields || {}).forEach(([key, value]) => {
    if (value === undefined || value === null) return;
    form.append(key, value);
  });
  if (photo) form.append('photo', photo);
  return form;
}

function listParams({ page = 1, size = 10, searchKey = '', sortBy = 'name', order = 'ASC', filterBy = '' } = {}) {
  const params = { page, size, sortBy, order };
  if (searchKey) params.searchKey = searchKey;
  if (filterBy) params.filterBy = filterBy;
  return params;
}

function asPage(body, { page = 1, size = 10 } = {}) {
  const items = Array.isArray(body?.data) ? body.data : [];
  const meta = body?.meta || {};
  return {
    items,
    total: Number(meta.total ?? items.length),
    totalPages: Math.max(1, Number(meta.totalPages ?? 1)),
    page: Number(meta.page ?? page),
    size: Number(meta.size ?? size),
  };
}

function directory(kind) {
  return {
    async list(options = {}) {
      const { data } = await api.get(`${BASE}/${kind}/list`, { params: listParams(options) });
      return asPage(data, options);
    },
    async profile(id) {
      const { data } = await api.get(`${BASE}/${kind}/profile`, { params: { id } });
      return data?.data || null;
    },
    async metadata() {
      const { data } = await api.get(`${BASE}/${kind}/metadata`);
      return data?.data || {};
    },
    // → { id, photo, message }
    async add(fields, photo) {
      const { data } = await api.post(`${BASE}/${kind}/add`, toFormData(fields, photo));
      return data;
    },
    async update(id, fields, photo) {
      const { data } = await api.post(`${BASE}/${kind}/update`, toFormData(fields, photo), { params: { id } });
      return data;
    },
  };
}

const instructors = directory('instructor');
const mentors = directory('mentor');

export const listInstructors = instructors.list;
export const getInstructorProfile = instructors.profile;
export const getInstructorsMetadata = instructors.metadata;
export const addInstructor = instructors.add;
export const updateInstructor = instructors.update;

export const listMentors = mentors.list;
export const getMentorProfile = mentors.profile;
export const addMentor = mentors.add;
export const updateMentor = mentors.update;

// One page of the students mapped to a mentor. Rows are registered_candidates
// columns (id, name, email, registeredMobile, communicationMobile, …) plus
// statusText, mappingSession, prepJourneyType and prepJourneyYear.
export async function listMentorMappedCandidates(mentorId, { page = 1, size = 10, searchKey = '' } = {}) {
  const params = { id: mentorId, page, size };
  if (searchKey) params.searchKey = searchKey;
  const { data } = await api.get(`${BASE}/mentor/get-mapped-candidates`, { params });
  return asPage(data, { page, size });
}
