// Parent Profiles (Tools): every parent account with the students linked to
// it. crispr-api app/Modules/Parent/Routes/admin.php, under
// /api/admin/people/parents. Reads need parents.view, changes parents.edit.
// Bodies are { status: "success", data, meta? }.
//
// A parent is
//   { id, name, countryCode ('+91'), mobile, email, place, relation, photo,
//     status: 'active' | 'blocked' | 'inactive', createdOn, lastLoginAt (epoch
//     seconds of the last completed OTP login, or null), studentCount,
//     primaryFor (how many students they are the primary contact of),
//     students: [{ id, name, photo, countryCode, mobile, batches: [{ id, name }],
//       status: 'active' | 'blocked' | 'inactive',
//       linkStatus: 'linked' | 'unlinked', isPrimary, linkedOn, unlinkedOn }] }
// Linked students come first; 'unlinked' ones are links that were removed.
//
// The primary contact is the one linked parent who gets the messages about a
// student (absence alerts; a hostel leave decision goes to the parent who asked); every student with a
// linked parent has exactly one.

import { api } from './api';
import { COUNTRY_CODES, mobileProblem } from './phone';

const BASE = '/admin/people/parents';

// Relations a parent profile added by staff can carry (StudentParentLinkService::RELATIONS).
export const PARENT_RELATIONS = ['Father', 'Mother', 'Guardian', 'Grandparent', 'Sibling', 'Relative', 'Other'];

// Country codes and the mobile rule are shared with every phone field (lib/phone.js).
export const PARENT_COUNTRY_CODES = COUNTRY_CODES;

export function parentMobileProblem(countryCode, mobile) {
  return mobileProblem(countryCode, mobile);
}

// GET /?search=&student=&children=&primary=&status=&page=&size=
//   search:   part of the parent's name, mobile or email
//   student:  part of a linked student's name or mobile, or the student's id
//   children: 'none' | 'one' | 'multiple'
//   primary:  'yes' | 'no'
//   status:   'active' | 'blocked' | 'inactive'
// → { rows, total, totalPages }
export async function listParentProfiles({ search = '', student = '', children = '', primary = '', status = '', page = 1, size = 20 } = {}, config = {}) {
  const params = { page, size };
  if (search) params.search = search;
  if (student) params.student = student;
  if (children) params.children = children;
  if (primary) params.primary = primary;
  if (status) params.status = status;
  const { data } = await api.get(BASE, { ...config, params });
  return {
    rows: Array.isArray(data?.data) ? data.data : [],
    total: Number(data?.meta?.total) || 0,
    totalPages: Math.max(1, Number(data?.meta?.totalPages) || 1),
  };
}

export const getParentProfile = (parentId, config = {}) => api.get(`${BASE}/${parentId}`, config).then(({ data }) => data?.data);

// POST / { name, countryCode, mobile, relation?, email?, place? } → the new parent.
// 409 when the number already has a profile (error.message names it).
export const createParentProfile = (body) => api.post(BASE, body).then(({ data }) => data?.data);

// The three link changes answer { parent, studentParents }: the parent as
// above, and the student's linked parents after the change (each with isPrimary).
const changed = ({ data }) => ({ parent: data?.data, studentParents: Array.isArray(data?.studentParents) ? data.studentParents : [] });

// POST /{parentId}/students { candidateId }. A student's first parent becomes their primary contact.
export const linkStudentToParent = (parentId, candidateId) => api.post(`${BASE}/${parentId}/students`, { candidateId }).then(changed);

// DELETE /{parentId}/students/{candidateId}. If the parent was the primary
// contact, the remaining parent linked the longest becomes it.
export const unlinkStudentFromParent = (parentId, candidateId) => api.delete(`${BASE}/${parentId}/students/${candidateId}`).then(changed);

// PUT /{parentId}/students/{candidateId}/primary
export const makeParentPrimaryContact = (parentId, candidateId) => api.put(`${BASE}/${parentId}/students/${candidateId}/primary`).then(changed);
