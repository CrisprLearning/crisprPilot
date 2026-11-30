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
//     students: [{ id, name, photo, mobile, batches: [{ id, name }],
//       status: 'active' | 'blocked' | 'inactive',
//       linkStatus: 'linked' | 'unlinked', isPrimary, linkedOn, unlinkedOn }] }
// Linked students come first; 'unlinked' ones are links that were removed.
//
// The primary contact is the one linked parent who gets the messages about a
// student (absence alerts; a hostel leave decision goes to the parent who asked); every student with a
// linked parent has exactly one.

import { api } from './api';

const BASE = '/admin/people/parents';

// Relations a parent profile added by staff can carry (StudentParentLinkService::RELATIONS).
export const PARENT_RELATIONS = ['Father', 'Mother', 'Guardian', 'Grandparent', 'Sibling', 'Relative', 'Other'];

// Country codes offered when adding a parent; the API takes any code.
export const PARENT_COUNTRY_CODES = [
  { value: '91', label: '+91 India' },
  { value: '971', label: '+971 UAE' },
  { value: '966', label: '+966 Saudi Arabia' },
  { value: '974', label: '+974 Qatar' },
  { value: '965', label: '+965 Kuwait' },
  { value: '968', label: '+968 Oman' },
  { value: '973', label: '+973 Bahrain' },
  { value: '65', label: '+65 Singapore' },
  { value: '60', label: '+60 Malaysia' },
  { value: '44', label: '+44 United Kingdom' },
  { value: '1', label: '+1 USA / Canada' },
  { value: '61', label: '+61 Australia' },
  { value: '64', label: '+64 New Zealand' },
  { value: '353', label: '+353 Ireland' },
  { value: '49', label: '+49 Germany' },
  { value: '33', label: '+33 France' },
  { value: '39', label: '+39 Italy' },
  { value: '31', label: '+31 Netherlands' },
  { value: '41', label: '+41 Switzerland' },
  { value: '27', label: '+27 South Africa' },
  { value: '94', label: '+94 Sri Lanka' },
  { value: '960', label: '+960 Maldives' },
  { value: '977', label: '+977 Nepal' },
  { value: '880', label: '+880 Bangladesh' },
];

// The API's rule (PrimaryParentContactService::mobileError, the same one the
// parent's OTP login applies): an Indian mobile is 10 digits starting 6 to 9,
// the Gulf countries have fixed lengths, any other is 6 digits up to what E.164
// allows after the country code (15 digits with the code). Returns
// the problem in words, or '' when the number is fine.
const NATIONAL_DIGITS = { 971: 9, 966: 9, 973: 8, 965: 8, 968: 8, 974: 8 };

export function parentMobileProblem(countryCode, mobile) {
  const code = String(countryCode || '91');
  const digits = String(mobile || '').replace(/\D+/g, '');
  if (!digits) return 'Enter the mobile number.';
  if (code === '91') {
    return /^[6-9]\d{9}$/.test(digits) ? '' : 'Enter a valid 10 digit Indian mobile number.';
  }
  if (NATIONAL_DIGITS[code]) {
    return digits.length === NATIONAL_DIGITS[code] ? '' : `Enter a valid ${NATIONAL_DIGITS[code]} digit mobile number for +${code}.`;
  }
  const most = 15 - code.length;
  return digits.length >= 6 && digits.length <= most ? '' : `Enter a valid mobile number for +${code} (6 to ${most} digits, without the country code).`;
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
