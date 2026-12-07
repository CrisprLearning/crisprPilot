import { api } from './api';
import { listLocations } from './locationsApi';
import { normalizeBatch, CATALOG_TYPE_LABELS } from './batchModel';
import { formatPhone } from './phone';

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
    // "+91 9876543210": the number with its country code, as shown and searched.
    mobile: formatPhone(row, 'mobile'),
    addedOn: row.addedOn || null,
    // Per course: { courseId, status: 'active' | 'expired' | 'revoked' | 'none', expiry }.
    access: row.access || [],
    // Every course the student has no working access to; the two below say
    // which of those were taken away or have run out.
    missingCourseIds: row.missingCourseIds || [],
    revokedCourseIds: row.revokedCourseIds || [],
    expiredCourseIds: row.expiredCourseIds || [],
  };
}

function toStudent(row) {
  return {
    id: row.id,
    candidateKey: row.candidateKey || null,
    name: row.name || 'Unnamed',
    email: row.email || '',
    // "+91 9876543210": the student's preferred number with its country code.
    mobile: formatPhone(row, 'mobile') || formatPhone(row, 'communicationMobile') || formatPhone(row, 'registeredMobile'),
  };
}

function toTeachers(rows, type) {
  return (rows || []).map((row) => ({
    type,
    id: row.id,
    name: row.name || 'Unnamed',
    // The national number and its code ("+91"); show with formatPhone / telHref.
    countryCode: row.countryCode || null,
    mobile: row.mobile || null,
    email: row.email || null,
    photo: row.photo || row.photoUrl || row.image || null,
    active: row.active !== false,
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

  // Resolves with { accessExpiry }: what a new conclude date did to the
  // course access given through the batch (null when the date did not change).
  async updateBatch(batchId, payload) {
    const { data } = await api.post(`${BASE}/update-batch`, payload, { params: { id: batchId } });
    return { accessExpiry: data.accessExpiry || null };
  },

  // What saving `dateEnd` (epoch seconds, 0 for none) as the conclude date
  // would do to the course access given through the batch:
  // { from: { dateEnd, expiry }, to: { dateEnd, expiry }, noEndExpiry, students, enrollments,
  //   extended, shortened, endingNow, followingOtherBatch, notFromBatch }
  async previewUpdateBatch(batchId, dateEnd) {
    const { data } = await api.get(`${BASE}/update-batch/preview`, { params: { id: batchId, dateEnd } });
    return data.data;
  },

  async setFrozen(batchId, frozen) {
    await api.post(`${BASE}/freeze-batch`, null, { params: { batchId, freeze: frozen ? 'true' : 'false' } });
  },

  // Archived batches are read-only and left out of the list unless asked
  // for (status 'archived'). Resolves with the batch.
  async setArchived(batchId, archived) {
    const { data } = await api.post(`${BASE}/archive-batch`, null, { params: { batchId, archive: archived ? 'true' : 'false' } });
    return normalizeBatch(data.data);
  },

  // The batch page's header and widgets:
  // { batch, access: { students, granted, pending, courses: [{ id, title, typeLabel, granted, pending }] },
  //   attendance: { last7Days, last30Days: { percent, present, absent, tracked, lowAttendance } },
  //   performance: { averageScore, averageMockScore, studentsWithTests, topPerformers: [{ id, name, photo, performance, tests }] } }
  async getOverview(batchId) {
    const { data } = await api.get(`${BASE}/batch-overview`, { params: { batchId } });
    return { ...data.data, batch: normalizeBatch(data.data.batch) };
  },

  // `from` / `to`: YYYY-MM-DD (the last 30 days without them).
  // { from, to, classDays, tracked, present, absent, percent, days: [{ date, present, absent, percent }],
  //   students: [{ id, name, tracked, present, absent, percent, lastPresentOn }] }
  async getAttendance(batchId, { from, to } = {}) {
    const { data } = await api.get(`${BASE}/batch-attendance`, { params: drop({ batchId, from, to }) });
    return data.data;
  },

  // { summary: { students, studentsWithTests, averageScore, averageMockScore, attendancePercent }, tests,
  //   students: [{ id, name, performance, mock, tests, lastTestOn, rank, attendancePercent }] }
  async getPerformance(batchId) {
    const { data } = await api.get(`${BASE}/batch-performance`, { params: { batchId } });
    return data.data;
  },

  // { members, quizzes: [{ id, title, scheduledStart, scheduledEnd, attempted, averageScore, topScore }], tests }
  async getAssessments(batchId) {
    const { data } = await api.get(`${BASE}/batch-assessments`, { params: { batchId } });
    return data.data;
  },

  // Who did what to the batch, latest first. `group`: batch | students | courses | access | teachers.
  // { rows: [{ id, action, at, actor: { id, name }, student, course, details }], total, totalPages, page }
  async listActivity(batchId, { page = 1, size = 25, group } = {}) {
    const { data } = await api.get(`${BASE}/batch-activity`, { params: drop({ batchId, page, size, group }) });
    return { rows: data.data || [], total: data.meta?.total || 0, totalPages: Math.max(1, data.meta?.totalPages || 1), page: data.meta?.page || 1 };
  },

  async listLocations() {
    const response = await listLocations({ page: 1, size: 100, filterBy: 'open' });
    return (response?.data || []).map((location) => ({ id: location.id, name: location.name }));
  },

  // Everything a batch can be linked to: courses (catalog type 1) and test
  // series (type 2), by title. Books and merchandise are never offered, and
  // the API refuses them too (catalog_type_not_linkable).
  async listCatalog() {
    const ofType = async (filterValue) => {
      const rows = [];
      let page = 1;
      let total = 0;
      do {
        // eslint-disable-next-line no-await-in-loop
        const { data } = await api.get('/admin/catalog/list', { params: { page, size: 100, filterBy: 'type', filterValue, sortBy: 'title', sortOrder: 'ASC' } });
        rows.push(...(data.data || []));
        total = data.total ?? data.meta?.total ?? 0;
        page += 1;
      } while (rows.length < total && page <= 20);
      return rows;
    };
    const [courses, testSeries] = await Promise.all([ofType('course'), ofType('exam')]);
    return [...courses, ...testSeries]
      .map((item) => ({ id: item.id, title: item.title || item.name || 'Untitled', code: item.code || null, type: Number(item.type) }))
      .filter((item) => CATALOG_TYPE_LABELS[item.type])
      .map((item) => ({ ...item, typeLabel: CATALOG_TYPE_LABELS[item.type] }))
      .sort((a, b) => a.title.localeCompare(b.title));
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

  // One page of the active students who are not in the batch, paged and
  // searched on the server. `seatsLeft` is null for a batch without a limit.
  // { students, total, totalPages, page, seatsLeft }
  async listAvailableStudents(batchId, { page = 1, size = 10, searchKey } = {}, { signal } = {}) {
    const { data } = await api.get(`${BASE}/list-batch-available-students`, { params: drop({ batchId, page, size, searchKey }), signal });
    return {
      students: (data.data || []).map(toStudent),
      total: data.meta?.total || 0,
      totalPages: Math.max(1, data.meta?.totalPages || 1),
      page: data.meta?.page || page,
      seatsLeft: data.meta?.seatsLeft ?? null,
    };
  },

  // The (non-archived) batches one student belongs to: [{ id, name, type }].
  // There is no per-student endpoint, so this lists every batch and asks
  // list-candidates-in-batches for the student (searched by candidateKey or name).
  async listStudentBatches({ id, candidateKey, name } = {}) {
    if (!id) return [];
    const batches = await this.listAllBatches();
    if (!batches.length) return [];
    const byId = new Map(batches.map((batch) => [Number(batch.id), batch]));
    const searchKey = candidateKey || name || '';
    const found = new Map();
    let page = 1;
    for (;;) {
      // eslint-disable-next-line no-await-in-loop
      const { data } = await api.get(`${BASE}/list-candidates-in-batches`, {
        params: drop({ batchIds: batches.map((batch) => batch.id).join(','), page, size: 200, searchKey }),
      });
      const rows = data?.data || [];
      rows.filter((row) => Number(row.id) === Number(id)).forEach((row) => {
        const batch = byId.get(Number(row.batchId));
        found.set(Number(row.batchId), { id: Number(row.batchId), name: row.batchName || batch?.batchName || `Batch ${row.batchId}`, type: batch?.type || null });
      });
      if (rows.length < 200 || page * 200 >= (data?.meta?.total || 0)) break;
      page += 1;
    }
    return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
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

  // Without `studentIds`, every member who lacks the course, except the ones
  // it was taken away from unless `includeRevoked`. { granted, skippedRevoked }
  async grantAccess(batchId, courseId, studentIds, { includeRevoked = false } = {}) {
    const { data } = await api.post(
      `${BASE}/grant-batch-course-access`,
      drop({ courseId, candidates: studentIds, includeRevoked: includeRevoked || undefined }),
      { params: { batchId } },
    );
    return { granted: data.granted || 0, skippedRevoked: data.skippedRevoked || 0 };
  },

  // What a bulk grant would do, for one course or (without `courseId`) all of the batch's:
  // { accessExpiry, concluded, members, grantCount, revokedCount,
  //   courses: [{ id, title, neverHad, expired, revoked }], revokedStudents: [{ id, name, email, courseIds }] }
  async previewGrantAccess(batchId, courseId) {
    const { data } = await api.get(`${BASE}/grant-batch-course-access/preview`, { params: drop({ batchId, courseId }) });
    return data.data;
  },

  // { revoked }
  async revokeAccess(batchId, courseId, studentIds) {
    const { data } = await api.post(`${BASE}/revoke-batch-course-access`, { courseId, candidates: studentIds }, { params: { batchId } });
    return { revoked: data.revoked || 0 };
  },

  // Who can be tagged as a class teacher: the active instructors and
  // mentors, sorted by name. The API leaves inactive people out and refuses
  // to tag one (teacher_inactive).
  async listTeacherCandidates() {
    const { data } = await api.get(`${BASE}/class-teacher-candidates`);
    return (data.data || []).map((row) => toTeachers([row], row.type)[0]).sort((a, b) => a.name.localeCompare(b.name));
  },

  // `teachers`: [{ type, id }]; an empty list removes them all. Resolves with the batch.
  async setClassTeachers(batchId, teachers) {
    const { data } = await api.post(`${BASE}/set-batch-class-teachers`, {
      teachers: teachers.map((teacher) => ({ type: teacher.type, id: teacher.id })),
    }, { params: { batchId } });
    return normalizeBatch(data.data);
  },
};
