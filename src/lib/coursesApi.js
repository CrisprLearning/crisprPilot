import { api } from './api';

// Course bundles and their enrollments (crispr-api Course, Enrollment and
// Catalog modules).

// One page of course bundles. Rows carry id, code, title, category, modules,
// totalModules and status only; sortBy is name | code | status.
export async function listCourseBundles({ page = 1, size = 10, sortBy, sortOrder, searchKey } = {}) {
  const { data } = await api.get('/admin/course/list-bundles', {
    params: { page, size, sortBy, sortOrder, searchKey: searchKey || undefined },
  });
  return { rows: data?.data || [], meta: data?.meta || {} };
}

// One page of a course's enrollments, by catalog code. sortBy is
// name | email | mobile | enrollmentDate | candidateKey.
export async function listCourseEnrollments({ course, page = 1, size = 10, sortBy, sortOrder, searchKey } = {}) {
  const { data } = await api.get('/admin/enrollment/get-course-enrollments', {
    params: { course, page, size, sortBy, sortOrder, searchKey: searchKey || undefined },
  });
  return { rows: data?.data || [], meta: data?.meta || {} };
}

// A course is "Active" while its catalog item is on (catalog.status 1) and
// "Draft" otherwise, so its status is changed on the catalog item. The item is
// found by its code; rejects when the course has none.
export async function setCourseCatalogStatus(courseCode, active) {
  const { data } = await api.get('/admin/catalog/list', {
    params: { page: 1, size: 100, searchKey: courseCode },
  });
  const item = (data?.data || []).find((row) => row.code === courseCode);
  if (!item) throw new Error('This course has no catalog item, so its status cannot be changed.');
  await api.post('/admin/catalog/update', { status: active ? 1 : 0 }, { params: { id: item.id } });
}
