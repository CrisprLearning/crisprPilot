import { api } from './api';

// Students and their enrollments, as Student Management reads them
// (crispr-api People, Enrollment and Catalog modules).

// One page of students. filterBy is 'active' | 'inactive' (deactivated or
// blocked) | '' for everyone; sortBy is name | joined | email | mobile;
// order is ASC | DESC.
export async function listCandidates({ page = 1, size = 10, sortBy = 'name', order = 'ASC', searchKey, filterBy } = {}) {
  const { data } = await api.get('/admin/people/candidate/list', {
    params: { page, size, sortBy, order, searchKey: searchKey || undefined, filterBy: filterBy || undefined },
  });
  return { rows: data?.data || [], meta: data?.meta || {} };
}

// How many students there are in all, and how many are active / inactive.
// The API has no counts endpoint, so each is the `total` of a one-row page.
export async function getCandidateCounts() {
  const count = async (filterBy) => (await listCandidates({ page: 1, size: 1, filterBy })).meta.total ?? null;
  const [total, active, inactive] = await Promise.all([count(''), count('active'), count('inactive')]);
  return { total, active, inactive };
}

// Every enrollment of one student (courses and test series), newest first.
// `candidateId` is the numeric registered_candidates id, not the candidateKey.
export async function listCandidateEnrollments(candidateId) {
  const { data } = await api.get('/admin/enrollment/get-course-enrollments-for-given-candidate', {
    params: { candidateId },
  });
  return data?.data || [];
}

// Catalog items a student can be enrolled in (only active ones can be).
// Needs the catalog.edit permission.
export async function listEnrollableCatalog(searchKey = '') {
  const { data } = await api.get('/admin/catalog/list', {
    params: {
      page: 1,
      size: 100,
      sortBy: 'title',
      sortOrder: 'ASC',
      filterBy: 'status',
      filterValue: 'active',
      searchKey: searchKey || undefined,
    },
  });
  return { rows: data?.data || [], total: data?.total ?? 0 };
}

// Enroll a student in a catalog item. accessLevel is 'Free' | 'Premium';
// expiry is 'dd-mm-yyyy' (required for Premium); prepJourneyType is
// 'IAT' | 'NEST'. Resolves to the API's confirmation message.
export async function enrollCandidate({ candidateId, code, accessLevel, expiry, prepJourneyType, prepJourneyYear }) {
  const { data } = await api.post('/admin/enrollment/enroll-candidate', {
    candidateId,
    code,
    accessLevel,
    expiry: expiry || '',
    prepJourneyType,
    prepJourneyYear,
  });
  return data?.message || '';
}
