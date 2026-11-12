import { api } from './api';
import { listLocations } from './locationsApi';
import { normalizeBatch, CATALOG_TYPE_LABELS } from './batchModel';

// The Batch Management screen's calls to crispr-api (/admin/enrollment/*, see
// crispr-api docs/BATCHES_API.md). Every method resolves with data shaped by
// batchModel.js and rejects with the axios error, which apiError() reads.

const BASE = '/admin/enrollment';
const ALL = 500; // the API's largest page

const SORT_COLUMNS = { batchName: 'name', studentCount: 'mappedCandidates', startDate: 'dateStart', endDate: 'dateEnd', status: 'status' };

function drop(params) {
  return Object.fromEntries(Object.entries(params).filter(([, value]) => value !== undefined && value !== null && value !== ''));
}

function toMember(row) {
  return {
    id: row.id,
    candidateKey: row.candidateKey || null,
    name: row.name || 'Unnamed',
    email: row.email || '',
    mobile: row.mobile || '',
    addedOn: row.addedOn || null,
    access: row.access || [],
    missingCourseIds: row.missingCourseIds || [],
  };
}

function toStudent(row) {
  return {
    id: row.id,
    candidateKey: row.candidateKey || null,
    name: row.name || 'Unnamed',
    email: row.email || '',
    mobile: row.communicationMobile || row.registeredMobile || row.mobile || '',
  };
}

function toTeachers(rows, type) {
  return (rows || []).map((row) => ({
    type,
    id: row.id,
    name: row.name || 'Unnamed',
    mobile: row.mobile || row.phone || null,
    email: row.email || null,
    photo: row.photo || row.photoUrl || row.image || null,
  }));
}

export const batchesApi = {
  // { rows, total, totalPages, page }
  async listBatches({ page = 1, size = 10, sortBy = 'batchName', sortOrder = 'ASC', searchKey, status, type, prepJourneyType, prepJourneyYear } = {}) {
    const { data } = await api.get(`${BASE}/list-batches`, {
      params: drop({ page, size, sortBy: SORT_COLUMNS[sortBy] || 'name', sortOrder, searchKey, status, type, prepJourneyType, prepJourneyYear }),
    });
    return {
      rows: (data.data || []).map(normalizeBatch),
      total: data.meta?.total || 0,
      totalPages: Math.max(1, data.meta?.totalPages || 1),
      page: data.meta?.page || 1,
    };
  },

  async listAllBatches() {
    const rows = [];
    let page = 1;
    let totalPages = 1;
    do {
      // eslint-disable-next-line no-await-in-loop
      const result = await this.listBatches({ page, size: 200 });
      rows.push(...result.rows);
      totalPages = result.totalPages;
      page += 1;
    } while (page <= totalPages);
    return rows;
  },

  async getBatch(batchId) {
    const { data } = await api.get(`${BASE}/batch-details`, { params: { batchId } });
    return normalizeBatch(data.data);
  },

  // `payload`: { name, brief, strength, dateStart, dateEnd, prepJourneyType, prepJourneyYear, type, locationId }
  async createBatch(payload) {
    const { data } = await api.post(`${BASE}/add-new-batch`, payload);
    return data.id;
  },

  async updateBatch(batchId, payload) {
    await api.post(`${BASE}/update-batch`, payload, { params: { id: batchId } });
  },

  async setFrozen(batchId, frozen) {
    await api.post(`${BASE}/freeze-batch`, null, { params: { batchId, freeze: frozen ? 'true' : 'false' } });
  },

  async listLocations() {
    const response = await listLocations({ page: 1, size: 100, filterBy: 'open' });
    return (response?.data || []).map((location) => ({ id: location.id, name: location.name }));
  },

  // Everything a batch can be linked to: courses and test series.
  async listCatalog() {
    const { data } = await api.get('/admin/catalog/list', { params: { page: 1, size: 100, sortBy: 'name' } });
    return (data.data || []).map((item) => {
      const type = Number(item.type) || 1;
      return { id: item.id, title: item.title || item.name || 'Untitled', code: item.code || null, type, typeLabel: CATALOG_TYPE_LABELS[type] || 'Course' };
    });
  },

  // { candidatesEnrolled }
  async linkCourse(batchId, courseId) {
    const { data } = await api.post(`${BASE}/enroll-course-to-a-batch`, null, { params: { batchId, courseId } });
    return { candidatesEnrolled: data.candidatesEnrolled || 0 };
  },

  // { course, members, revokeCount, keptCount, noAccessCount, students: [{ id, name, outcome, reason, viaBatch }] }
  async previewUnlinkCourse(batchId, courseId) {
    const { data } = await api.get(`${BASE}/remove-course-from-a-batch/preview`, { params: { batchId, courseId } });
    return data.data;
  },

  // { unenrolledCount, keptCount }
  async unlinkCourse(batchId, courseId) {
    const { data } = await api.post(`${BASE}/remove-course-from-a-batch`, null, { params: { batchId, courseId } });
    return { unenrolledCount: data.unenrolledCount || 0, keptCount: data.keptCount || 0 };
  },

  // Current members with their access to the batch's courses.
  // `access`: 'granted' | 'pending'; `courseId` narrows it to one course.
  // { courses, members, total }
  async listMembers(batchId, { searchKey, courseId, access } = {}) {
    const { data } = await api.get(`${BASE}/list-batch-members`, {
      params: drop({ batchId, page: 1, size: ALL, searchKey, courseId, access }),
    });
    return { courses: data.courses || [], members: (data.data || []).map(toMember), total: data.meta?.total || 0 };
  },

  // Active students who are not in the batch.
  async listAvailableStudents(batchId, searchKey) {
    const [candidates, members] = await Promise.all([
      api.get('/admin/people/candidate/list', { params: drop({ page: 1, size: 200, sortBy: 'name', filterBy: 'active', searchKey }) }),
      api.get(`${BASE}/list-batch-members`, { params: { batchId, page: 1, size: ALL } }),
    ]);
    const inBatch = new Set((members.data.data || []).map((member) => member.id));
    return (candidates.data.data || []).filter((row) => !inBatch.has(row.id)).map(toStudent);
  },

  // { added, seatsLeft, coursesPendingAccess }
  async addStudents(batchId, studentIds) {
    const { data } = await api.post(`${BASE}/add-candidates-to-a-batch`, { candidates: studentIds }, { params: { batchId } });
    return { added: data.added || 0, seatsLeft: data.seatsLeft ?? null, coursesPendingAccess: data.coursesPendingAccess || 0 };
  },

  // { candidates, revokeCount, keptCount, courses: [{ id, title, typeLabel, revokeCount, keptCount }], students }
  async previewRemoveStudents(batchId, studentIds) {
    const { data } = await api.post(`${BASE}/remove-candidates-from-a-batch/preview`, { candidates: studentIds }, { params: { batchId } });
    return data.data;
  },

  // { removed, enrollmentsDeactivated, keptCount }
  async removeStudents(batchId, studentIds) {
    const { data } = await api.post(`${BASE}/remove-candidates-from-a-batch`, { candidates: studentIds }, { params: { batchId } });
    return { removed: data.removed || 0, enrollmentsDeactivated: data.enrollmentsDeactivated || 0, keptCount: data.keptCount || 0 };
  },

  // Without `studentIds`, every member who lacks the course. { granted }
  async grantAccess(batchId, courseId, studentIds) {
    const { data } = await api.post(`${BASE}/grant-batch-course-access`, drop({ courseId, candidates: studentIds }), { params: { batchId } });
    return { granted: data.granted || 0 };
  },

  // { revoked }
  async revokeAccess(batchId, courseId, studentIds) {
    const { data } = await api.post(`${BASE}/revoke-batch-course-access`, { courseId, candidates: studentIds }, { params: { batchId } });
    return { revoked: data.revoked || 0 };
  },

  // Instructors and mentors, sorted by name. Either list can be refused on
  // its own (instructors.view / mentors.view); it rejects only when both are.
  async listTeacherCandidates() {
    const params = { page: 1, size: 200, sortBy: 'name' };
    const [instructors, mentors] = await Promise.allSettled([
      api.get('/admin/people/instructor/list', { params }),
      api.get('/admin/people/mentor/list', { params }),
    ]);
    if (instructors.status === 'rejected' && mentors.status === 'rejected') throw instructors.reason;
    return [
      ...(instructors.status === 'fulfilled' ? toTeachers(instructors.value.data?.data, 'instructor') : []),
      ...(mentors.status === 'fulfilled' ? toTeachers(mentors.value.data?.data, 'mentor') : []),
    ].sort((a, b) => a.name.localeCompare(b.name));
  },

  // `teachers`: [{ type, id }]; an empty list removes them all. Resolves with the batch.
  async setClassTeachers(batchId, teachers) {
    const { data } = await api.post(`${BASE}/set-batch-class-teachers`, {
      teachers: teachers.map((teacher) => ({ type: teacher.type, id: teacher.id })),
    }, { params: { batchId } });
    return normalizeBatch(data.data);
  },
};
