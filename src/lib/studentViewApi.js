// One student as staff see them (crispr-api app/Modules/Parent/Routes/admin.php,
// served under /api/admin/people/student-view; every call takes ?candidateId=).
// Bodies are { status: "success", data }. Reads need students.view; payments
// need studentDetail.finance.view and hostel needs studentDetail.hostel.view.
// Linking or unlinking a parent account needs studentDetail.parents.edit.
// The API has no endpoint that reads or writes a student's mentor, feedback
// history or activity log.

import { api } from './api';

const BASE = '/admin/people/student-view';

async function read(path, candidateId, config = {}) {
  const { data } = await api.get(`${BASE}/${path}`, { ...config, params: { candidateId } });
  return data?.data;
}

// GET /admin/people/candidate/profile?id= → the registered_candidates row plus
// genderText, aspirationText, classText, boardText.
export async function getCandidateProfile(id, config = {}) {
  const { data } = await api.get('/admin/people/candidate/profile', { ...config, params: { id } });
  return data?.data;
}

// → { id, candidateKey, name, photo, email, registeredMobile, communicationMobile,
//     dob, gender, place, address, fatherName, motherName, aspiration, classOfStudy,
//     board, yearOfPassing, lastInstitution, joinedOn, status, parents: [...] }
// A parent is a registered_parents account linked through candidate_parent_mapping:
//   { id, name, countryCode, mobile, email, place, gender, relation, photo,
//     status: 'active' | 'blocked' | 'inactive', linkedOn: 'YYYY-MM-DD' }
export const getStudentProfile = (candidateId, config) => read('profile', candidateId, config);

// GET parents/search?candidateId=&q= (3+ characters of a name, mobile or email)
// → up to 20 parent accounts, each as above with `linked` (to this student)
// in place of `linkedOn`.
export const searchParentAccounts = (candidateId, q, config = {}) =>
  api.get(`${BASE}/parents/search`, { ...config, params: { candidateId, q } }).then(({ data }) => (Array.isArray(data?.data) ? data.data : []));

// POST parents { candidateId, parentId } and DELETE parents?candidateId=&parentId=
// both answer with the student's linked parents after the change.
export const linkParentAccount = (candidateId, parentId) =>
  api.post(`${BASE}/parents`, { candidateId, parentId }).then(({ data }) => (Array.isArray(data?.data) ? data.data : []));

export const unlinkParentAccount = (candidateId, parentId) =>
  api.delete(`${BASE}/parents`, { params: { candidateId, parentId } }).then(({ data }) => (Array.isArray(data?.data) ? data.data : []));

// → { overall, attendance, lastTests, subjects, examTrend, summary, quizzes }
export const getStudent360 = (candidateId, config) => read('student-360', candidateId, config);

// → [{ id, catalogId, name, type: 'course' | 'test-series', enrolledOn, accessEndsOn,
//      progress, lessonsDone, lessonsTotal, testsDone, testsTotal }]
export const getStudentCourses = (candidateId, config) => read('courses', candidateId, config);

export const getStudentCourseProgress = (candidateId, config) => read('course-progress', candidateId, config);

// → [{ id, title, url, issuedOn, fileType }]
export const getStudentProgressReports = (candidateId, config) => read('progress-reports', candidateId, config);

// → [{ orderId, orderNumber, catalogId, courseName, orderDate, paymentMode,
//      totalAmount, payments: [{ id, installmentNo, label, amount, dueOn, paidOn,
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

// 'YYYY-MM-DD' → UNIX seconds at local noon (null when there is no date).
function dateToSec(value) {
  if (!value) return null;
  const ms = new Date(`${String(value).slice(0, 10)}T12:00:00`).getTime();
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
      catalogId: order.catalogId ?? null,
      paymentMode: mode,
      orderDate: dateToSec(order.orderDate),
      totalAmount: Number(order.totalAmount) || 0,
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
