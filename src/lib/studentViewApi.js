// One student as staff see them (crispr-api app/Modules/Parent/Routes/admin.php,
// served under /api/admin/people/student-view; every call takes ?candidateId=).
// Bodies are { status: "success", data }. Reads need students.view; payments
// need studentDetail.finance.view and hostel needs studentDetail.hostel.view.
// Linking or unlinking a parent account, adding a parent profile and choosing
// the primary contact need studentDetail.parents.edit.
// A student's mentor, feedback and activity are under
// /api/admin/people/candidate/{id}/… (crispr-api People module).

import { api } from './api';

const BASE = '/admin/people/student-view';

async function read(path, candidateId, config = {}) {
  const { data } = await api.get(`${BASE}/${path}`, { ...config, params: { candidateId } });
  return data?.data;
}

// GET /admin/people/candidate/profile?id= → the registered_candidates row plus
// genderText, aspirationText, classText, boardText (and isOfflineStudent 0/1).
export async function getCandidateProfile(id, config = {}) {
  const { data } = await api.get('/admin/people/candidate/profile', { ...config, params: { id } });
  return data?.data;
}

// PUT /admin/people/candidate/{id}/offline-student { isOfflineStudent } (batches.students.edit)
// → { id, isOfflineStudent }. An offline student marks biometric attendance at a centre.
export async function setCandidateOfflineStudent(id, isOfflineStudent) {
  const { data } = await api.put(`/admin/people/candidate/${id}/offline-student`, { isOfflineStudent: !!isOfflineStudent });
  return data?.data;
}

// DELETE /admin/people/candidate/{id}/photo (students.view): takes the profile
// photo down everywhere it is shown. The student can upload another.
export const removeStudentPhoto = (id) => api.delete(`/admin/people/candidate/${id}/photo`).then(() => undefined);

// → { id, candidateKey, name, photo, email, registeredMobile, communicationMobile,
//     dob, gender, place, address, fatherName, motherName, aspiration, classOfStudy,
//     board, yearOfPassing, lastInstitution, joinedOn, status, parents: [...] }
// A parent is a registered_parents account linked through candidate_parent_mapping:
//   { id, name, countryCode, mobile, email, place, gender, relation, photo,
//     status: 'active' | 'blocked' | 'inactive', linkedOn: 'YYYY-MM-DD', isPrimary }
// isPrimary is true on exactly one linked parent, the student's primary
// contact: the parent who gets the messages about the student (absence
// alerts; a hostel leave decision goes to the parent who asked). The primary contact is listed first.
export const getStudentProfile = (candidateId, config) => read('profile', candidateId, config);

// GET parents/search?candidateId=&q= (2+ characters of a name, mobile or email)
// → up to 20 parent accounts, each as above with `linked` (to this student)
// in place of `linkedOn`.
export const searchParentAccounts = (candidateId, q, config = {}) =>
  api.get(`${BASE}/parents/search`, { ...config, params: { candidateId, q } }).then(({ data }) => (Array.isArray(data?.data) ? data.data : []));

const asParents = ({ data }) => (Array.isArray(data?.data) ? data.data : []);

// Every change below answers with the student's linked parents after it.
// POST parents { candidateId, parentId }: the first parent linked becomes the primary contact.
export const linkParentAccount = (candidateId, parentId) => api.post(`${BASE}/parents`, { candidateId, parentId }).then(asParents);

// POST parents { candidateId, parent: { name, countryCode, mobile, relation? } }: adds a
// parent profile for a parent who has not signed in yet and links it. Their
// first OTP login with that number opens the same profile. 409 when the
// number already has a profile (error.message names it).
export const createAndLinkParent = (candidateId, parent) => api.post(`${BASE}/parents`, { candidateId, parent }).then(asParents);

// PUT parents/primary { candidateId, parentId }
export const makePrimaryParent = (candidateId, parentId) => api.put(`${BASE}/parents/primary`, { candidateId, parentId }).then(asParents);

// DELETE parents?candidateId=&parentId=. Unlinking the primary contact makes
// the remaining parent linked the longest the primary contact.
export const unlinkParentAccount = (candidateId, parentId) => api.delete(`${BASE}/parents`, { params: { candidateId, parentId } }).then(asParents);

// A mapping is { mappingId, session, assignedAt, endedAt, mentor: { id, name,
// photo, brief, specialisation, almaMater, graduationYear, mobile, email, active } }.
// mobile and email are null unless the caller holds mentors.edit.
const asMentors = (data) => ({ current: data?.current || null, previous: Array.isArray(data?.previous) ? data.previous : [] });

// GET candidate/{id}/mentor (students.view) → { current: mapping | null, previous: [mapping] }
export const getStudentMentor = (candidateId, config = {}) =>
  api.get(`/admin/people/candidate/${candidateId}/mentor`, config).then(({ data }) => asMentors(data?.data));

// PUT candidate/{id}/mentor { mentorId } and DELETE candidate/{id}/mentor
// (studentDetail.mentor.edit) both answer with the student's mentors.
export const assignStudentMentor = (candidateId, mentorId) =>
  api.put(`/admin/people/candidate/${candidateId}/mentor`, { mentorId }).then(({ data }) => asMentors(data?.data));

export const removeStudentMentor = (candidateId) =>
  api.delete(`/admin/people/candidate/${candidateId}/mentor`).then(({ data }) => asMentors(data?.data));

// GET candidate/{id}/feedback?page=&size= (students.view + feedback.view) →
// the feedback the student sent under their name (anonymous feedback is never
// listed): { items: [{ id, type, title, rating, comments, createdAt }], total, totalPages }
export async function getStudentFeedback(candidateId, { page = 1, size = 20 } = {}, config = {}) {
  const { data } = await api.get(`/admin/people/candidate/${candidateId}/feedback`, { ...config, params: { page, size } });
  return {
    items: Array.isArray(data?.data) ? data.data : [],
    total: Number(data?.meta?.total) || 0,
    totalPages: Math.max(1, Number(data?.meta?.totalPages) || 1),
  };
}

// GET candidate/{id}/activity?limit= (students.view) → newest first
// [{ type: 'enrollment' | 'exam' | 'quiz' | 'attendance' | 'feedback', title, detail, at (epoch seconds) }]
export const getStudentActivity = (candidateId, limit = 50, config = {}) =>
  api.get(`/admin/people/candidate/${candidateId}/activity`, { ...config, params: { limit } }).then(({ data }) => (Array.isArray(data?.data) ? data.data : []));

// GET candidate/{id}/app-settings (students.view) → what the student chose under My Profile
// in the app: { focusMode, doNotCompare, compareAlias, notifications, otpMode: 'SMS' | 'Email' |
// 'WhatsApp', pinLogin: { enabled, devices: [{ name, platform, lastLoginAt }] },
// devices: [{ name, model, platform, osVersion, appVersion, appBuild, signedIn, pinLogin,
// firstLoginAt, lastActiveAt }] } (every device they signed in on, signed-in ones first; times in
// epoch seconds; describeDevice in studentDevices.js puts one in words).
// compareAlias is the random name other students see while doNotCompare is on, else null.
export const getStudentAppSettings = (candidateId, config = {}) =>
  api.get(`/admin/people/candidate/${candidateId}/app-settings`, config).then(({ data }) => data?.data || null);

// → { overall, attendance, lastTests, subjects, examTrend, summary, quizzes }
export const getStudent360 = (candidateId, config) => read('student-360', candidateId, config);

// GET engagement?candidateId=[&journey=IAT/2027] → what the student sees of themself in the app:
// { journey, journeys: [key], goals: { learnMinutes, questions, targetScore },
//   rings: { learn, practice } (today, 0–100), points,
//   streak: { current, best, lastActiveOn },
//   progress: null | the app's Progress tab ({ readiness, mockAvg, targetScore, percentile, batchRank,
//     streak, today: { date, learnSeconds, practiceSeconds, questions, correct },
//     week: [{ date, learn, practice } ×7, 0–1], watchTimeMinutes, quizzesDone, questionsSolved,
//     scoreTrend: [{ id, label, score, date }], scoreDeltaPoints, subjects: [{ key, name, mastery }] }),
//   leaderboard: { community: { week, season }, practice: { week, season } } each { rank, score } | null,
//   badges: [{ type, count, lastAwardedAt, awards }], focus: { todaySeconds, streak, bestStreak,
//     weekSeconds, lastWeekSeconds, sessionsThisWeek, week: [{ date, LEARNING, PRACTICING, READING_OFFLINE }] },
//   insights: [{ id, kind, tone: 'good' | 'watch' | 'tip', title, body }],
//   improvementHub: null | { recoverableMarks, urgency, weakAreaCount, priorityAreas, actions },
//   history: [{ date, active, learnSeconds, questions, correct, learn, practice, points } ×84, oldest first],
//   last30Days: { activeDays, learnSeconds, questions, correct, points } }
export async function getStudentEngagement(candidateId, journey = '', config = {}) {
  const params = { candidateId };
  if (journey) params.journey = journey;
  const { data } = await api.get(`${BASE}/engagement`, { ...config, params });
  return data?.data;
}

// → [{ id, catalogId, name, type: 'course' | 'test-series', enrolledOn, accessEndsOn,
//      progress, lessonsDone, lessonsTotal, testsDone, testsTotal,
//      source: 'Purchase' | 'Batch' | 'Granted', viaBatch, order: { source, id, number } | null }]
export const getStudentCourses = (candidateId, config) => read('courses', candidateId, config);

// Everything the student can open right now (expired and suspended access is left out) →
// [{ key, type: 'course' | 'test-series' | 'ebook', itemId, title, code, accessLevel: 'Free' | 'Premium',
//    journeyType, journeyYear, givenOn, expiresOn ('YYYY-MM-DD'; null = never ends),
//    source: 'Purchase' | 'Batch' | 'Granted', batch: { id, name } | null, order: { source, id, number } | null }]
export const getStudentAccess = (candidateId, config) => read('access', candidateId, config).then((items) => (Array.isArray(items) ? items : []));

export const getStudentCourseProgress = (candidateId, config) => read('course-progress', candidateId, config);

// → [{ id, title, url, issuedOn, fileType }]
export const getStudentProgressReports = (candidateId, config) => read('progress-reports', candidateId, config);

// → [{ orderId, orderNumber, catalogId, courseName, orderDate, paymentMode,
//      totalAmount, currency, payments: [{ id, installmentNo, label, amount, dueOn, paidOn,
//      status, method, reference, invoiceNo, note, late }] }]
export const getStudentCoursePayments = (candidateId, config) => read('course-payments', candidateId, config);

export const getStudentHostel = (candidateId, config) => read('hostel', candidateId, config);
export const getStudentHostelLeaves = (candidateId, config) => read('hostel-leaves', candidateId, config);

// GET /admin/enrollment/get-course-enrollments-for-given-candidate?candidateId=
// (needs students.enroll) → { candidate, data: [{ enrollmentId, courseId,
// courseCode, courseTitle, courseType, expiry, enrollmentDate, enrollmentStatus }] }
export async function getCandidateEnrollments(candidateId, config = {}) {
  const { data } = await api.get('/admin/enrollment/get-course-enrollments-for-given-candidate', { ...config, params: { candidateId } });
  return Array.isArray(data?.data) ? data.data : [];
}

// 'YYYY-MM-DD' (a day of the institute's calendar) → UNIX seconds at noon UTC, which the
// institute's clock shows as that same day (null when there is no date).
function dateToSec(value) {
  if (!value) return null;
  const ms = new Date(`${String(value).slice(0, 10)}T12:00:00Z`).getTime();
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
}

// course-payments → the { orders, payments } shape of src/lib/paymentsModel.js
// (summarizeOrder) and OrderPaymentsCard. Only what the API sends is filled in.
export function toOrdersAndPayments(coursePayments) {
  const orders = [];
  const payments = [];
  (Array.isArray(coursePayments) ? coursePayments : []).forEach((order) => {
    const mode = String(order.paymentMode || '').toUpperCase().startsWith('INSTAL') ? 'INSTALLMENTS' : 'FULL';
    orders.push({
      id: order.orderNumber,
      orderNumber: order.orderNumber,
      // A fee payment of the order: /orders?order=fee:<this> opens the order on Orders.
      feeOrderId: Number(order.orderId) || null,
      catalogId: order.catalogId ?? null,
      paymentMode: mode,
      orderDate: dateToSec(order.orderDate),
      totalAmount: Number(order.totalAmount) || 0, // minor units of `currency`
      currency: order.currency || null,
      item: { title: order.courseName || '—' },
    });
    (order.payments || []).forEach((p) => {
      payments.push({
        id: p.id,
        orderId: order.orderNumber,
        paymentMode: mode,
        installmentNo: p.installmentNo,
        label: p.label,
        amount: Number(p.amount) || 0,
        currency: p.currency || order.currency || null,
        dueDate: dateToSec(p.dueOn),
        paidAt: dateToSec(p.paidOn),
        status: p.status,
        method: p.method ? String(p.method).toLowerCase() : null,
        reference: p.reference || '',
        invoiceNo: p.invoiceNo || '',
        note: p.note || '',
        late: !!p.late,
      });
    });
  });
  return { orders, payments };
}
