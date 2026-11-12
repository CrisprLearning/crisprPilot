import { api } from './api';

// Course builder client (crispr-api Course module, /api/admin/course,
// permission courses.edit). Successes are HTTP 200 { status: "success", ... };
// refusals follow the house error contract (see api.js / apiErrorMessage).
//
// A bundle is a syllabus (segment → module → chapter) plus which chapters are
// switched on. A chapter is addressed by (bundle, segment, module, chapter)
// and holds ordered parts, stored as [{ o: order, t: "V"|"M"|"Q", ref }]:
//   V → video_content_library.videoId
//   M → material_metadata.uuid
//   Q → quiz_config.displayKey

const BASE = '/admin/course';

export const PART_TYPE_FROM_API = { V: 'VIDEO', M: 'MATERIAL', Q: 'QUIZ' };
export const PART_TYPE_TO_API = { VIDEO: 'V', MATERIAL: 'M', QUIZ: 'Q' };

export function partTypeFromApi(t) {
  return PART_TYPE_FROM_API[String(t || '').trim().charAt(0).toUpperCase()] || 'UNKNOWN';
}

// GET /course/list-bundles?page=&size=(1..100)&searchKey=&sortBy=name|code|status&sortOrder=
// → { meta: { page, size, total, totalPages },
//     data: [{ id, code, title, category, modules: [name], totalModules, status: "Active"|"Draft" }] }
export async function listBundles({ page = 1, size = 10, searchKey = '', sortBy = '', sortOrder = 'ASC' } = {}) {
  const params = { page, size };
  if (searchKey) params.searchKey = searchKey;
  if (sortBy) { params.sortBy = sortBy; params.sortOrder = sortOrder; }
  const { data } = await api.get(`${BASE}/list-bundles`, { params });
  return {
    items: Array.isArray(data?.data) ? data.data : [],
    meta: data?.meta || { page, size, total: 0, totalPages: 0 },
  };
}

// Every active bundle (walks the pages, 100 at a time). A bundle sold by more
// than one catalog item comes back once per item; those rows are merged.
export async function listAllBundles() {
  const byId = new Map();
  let page = 1;
  let totalPages = 1;
  do {
    const { items, meta } = await listBundles({ page, size: 100 });
    items.forEach((row) => {
      if (!byId.has(row.id)) byId.set(row.id, row);
      else if (!byId.get(row.id).code && row.code) byId.set(row.id, row);
    });
    totalPages = Number(meta.totalPages) || 1;
    page += 1;
  } while (page <= totalPages);
  return [...byId.values()];
}

// GET /course/get-content?id= → { bundleId, title,
//   content: [{ segment, name, modules: [{ moduleId, moduleName,
//     chapters: [{ chapterId, title, enabled }] }] }] }
export async function getBundleContent(bundleId) {
  const { data } = await api.get(`${BASE}/get-content`, { params: { id: bundleId } });
  return data?.data || { bundleId, title: null, content: [] };
}

// GET /course/get-content?id=&segment=&module=&chapter= → { bundleId, enabled,
//   partsIncluded: [{ type: "V"|"M"|"Q", ref, o, title?, duration?, libraryId? }] }
// (title, duration and libraryId come only with videos found in the library.)
// Resolves to { enabled, parts } with parts in order and `type` spelled out.
export async function getChapterParts(bundleId, segment, module, chapter) {
  const { data } = await api.get(`${BASE}/get-content`, {
    params: { id: bundleId, segment, module, chapter },
  });
  const raw = Array.isArray(data?.data?.partsIncluded) ? data.data.partsIncluded : [];
  const parts = raw
    .filter((p) => p && p.ref != null)
    .map((p, i) => ({ ...p, _i: i }))
    .sort((a, b) => (Number(a.o) || 0) - (Number(b.o) || 0) || a._i - b._i)
    .map((p) => ({
      type: partTypeFromApi(p.type),
      t: p.type,
      ref: p.ref,
      title: p.title ?? null,
      duration: p.duration == null ? null : Number(p.duration),
      libraryId: p.libraryId ?? null,
    }));
  return { enabled: data?.data?.enabled === true, parts };
}

// GET /course/preview-metadata?course=<catalog code>
// → { courseName, modules: [{ id, name, chapters: [{ id, title, enabled }] }] }
export async function getCourseMetadata(courseCode) {
  const { data } = await api.get(`${BASE}/preview-metadata`, { params: { course: courseCode } });
  return data?.data || { courseName: null, modules: [] };
}

// POST /course/create-bundle { courseCode, title, syllabusId }
// → { bundleId, displayKey, catalogUpdated } — catalogUpdated is false when no
// catalog item has that code (the bundle then stays a Draft).
export async function createBundle({ courseCode, title, syllabusId }) {
  const { data } = await api.post(`${BASE}/create-bundle`, { courseCode, title, syllabusId });
  return data;
}

// POST /course/toggle-content?id=&segment=&module=&chapter= → newValue (bool)
export async function toggleChapter(bundleId, segment, module, chapter) {
  const { data } = await api.post(`${BASE}/toggle-content`, null, {
    params: { id: bundleId, segment, module, chapter },
  });
  return data?.newValue === true;
}

// POST /course/save-chapter-config?bundle=&segment=&module=&chapter=
// body: the chapter's parts, [{ o, t, ref }], replacing any saved before.
// `parts` here is the ordered list of { type: "VIDEO"|"MATERIAL"|"QUIZ", ref }
// (a part of a type this client does not know keeps the `t` it was read with).
export async function saveChapterParts(bundleId, segment, module, chapter, parts) {
  const body = parts.map((p, i) => ({ o: i + 1, t: PART_TYPE_TO_API[p.type] || p.t, ref: p.ref }));
  const { data } = await api.post(`${BASE}/save-chapter-config`, body, {
    params: { bundle: bundleId, segment, module, chapter },
  });
  return data;
}

// POST /course/assign-instructor-to-chapter?instructor=&bundle=&segment=&module=&chapter=
// The chapter must already have saved parts ("Chapter config not found" otherwise).
export async function assignInstructorToChapter(instructorId, bundleId, segment, module, chapter) {
  const { data } = await api.post(`${BASE}/assign-instructor-to-chapter`, null, {
    params: { instructor: instructorId, bundle: bundleId, segment, module, chapter },
  });
  return data;
}

// GET /syllabus/list (courses.view) → [{ id, code, name, type, segments,
// modules, chapters, bundles, lastUpdatedAt }]. Throws on failure.
export async function listSyllabusOptions() {
  const { data } = await api.get('/admin/syllabus/list');
  return Array.isArray(data?.data) ? data.data : [];
}

// GET /quiz/list-all-quizzes?page=&size=(1..100)&searchKey=&sortBy=&sortOrder=
// → { meta, data: quiz_config rows (+ calculatedTotalMarks, attemptsCount) }.
// A chapter's quiz part points at the row's displayKey.
export async function listQuizOptions({ page = 1, size = 100, searchKey = '' } = {}) {
  const params = { page, size, sortBy: 'title', sortOrder: 'ASC' };
  if (searchKey) params.searchKey = searchKey;
  const { data } = await api.get('/admin/quiz/list-all-quizzes', { params });
  return {
    items: Array.isArray(data?.data) ? data.data : [],
    meta: data?.meta || { page, size, total: 0, totalPages: 0 },
  };
}

// GET /people/instructor/list?page=&size=(1..500)&sortBy=name&searchKey=
// (instructors.view) → instructor_portfolio rows: { id, name, brief, mobile,
// email, expertSubject, qualifications, experienceYears, status, ... }.
export async function listInstructorOptions({ searchKey = '', size = 500 } = {}) {
  const params = { page: 1, size, sortBy: 'name' };
  if (searchKey) params.searchKey = searchKey;
  const { data } = await api.get('/admin/people/instructor/list', { params });
  return Array.isArray(data?.data) ? data.data : [];
}
