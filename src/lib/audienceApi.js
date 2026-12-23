import { api } from './api';
import { batchLabelWithJourney, journeyOf } from './prepJourneys';

// Batch and course options for audience pickers and filters.
//
// GET /admin/enrollment/list-batches → { status, meta: { page, size, total,
// totalPages }, data: [batch] }. Each batch carries the catalog courses it is
// enrolled to as `courses: [{ id, title }]` and its member count as
// `mappedCandidates`, so the course list (and the course → batch mapping) is
// derived from the batches themselves.

const PAGE_SIZE = 200;

export async function listAudienceBatches() {
  const rows = [];
  let page = 1;
  let totalPages = 1;
  do {
    const { data } = await api.get('/admin/enrollment/list-batches', {
      params: { page, size: PAGE_SIZE, sortBy: 'name', sortOrder: 'ASC' },
    });
    rows.push(...(Array.isArray(data?.data) ? data.data : []));
    totalPages = Number(data?.meta?.totalPages) || 1;
    page += 1;
  } while (page <= totalPages && page <= 50);

  return rows.map((b) => {
    const courses = (Array.isArray(b.courses) ? b.courses : []).map((c) => ({
      id: Number(c.id),
      name: c.title || `Course ${c.id}`,
    }));
    const name = b.name || `Batch ${b.id}`;
    return {
      id: Number(b.id),
      name,
      // What a picker shows: the name with the batch's prep journey
      // ("Alpha Batch · IAT 2027"). `name` stays the plain name for payloads.
      label: batchLabelWithJourney(name, b),
      journeyLabel: journeyOf(b).label,
      status: b.status,
      members: b.mappedCandidates == null ? null : Number(b.mappedCandidates),
      courses,
      courseIds: courses.map((c) => c.id),
    };
  });
}

// The distinct courses the given batches are enrolled to, by name.
export function coursesFromBatches(batches) {
  const byId = new Map();
  (batches || []).forEach((b) => {
    (b.courses || []).forEach((c) => { if (!byId.has(c.id)) byId.set(c.id, c); });
  });
  return Array.from(byId.values()).sort((a, b) => a.name.localeCompare(b.name));
}
