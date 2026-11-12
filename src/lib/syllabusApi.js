import { api } from './api';
import syllabusFixed from '../../SYLLABUS_FIXED.json';

// Syllabus structure (segment → module → chapter) edited by the /syllabus
// wizard. See SYLLABUS_API_CONTRACT.md for the endpoints (crispr-api,
// Course module: /api/admin/syllabus).
//
// Chapter `id`s are global and stable: class notes (and course bundles)
// store them as FKs, so an edit never renumbers an existing chapter — new
// chapters take the next unused id and removed ids are never reused.

export const DEFAULT_SYLLABUS_CODE = 'IAT_SYLLABUS';

export function bundledSyllabus() {
  return normalizeSyllabus(syllabusFixed);
}

// Every syllabus: [{ id, code, name, type, segments, modules, chapters,
// bundles, lastUpdatedAt }]. Null when the API is missing/unreachable, so the
// page can fall back to the bundled SYLLABUS_FIXED.json.
export async function listSyllabi() {
  try {
    const { data } = await api.get('/admin/syllabus/list');
    return Array.isArray(data?.data) ? data.data : [];
  } catch (err) {
    if (err?.response?.status === 401 || err?.response?.status === 403) throw err;
    return null;
  }
}

// One syllabus: { syllabus, meta: { id, code, type, lastUpdatedAt, usage } }.
// usage.chapters maps a chapter id to { enabledInBundles, bundlesWithContent,
// classNotes } for every chapter something uses.
export async function getSyllabus(id) {
  const { data } = await api.get(`/admin/syllabus/${id}`);
  return fromApi(data.data);
}

// POST a new syllabus: { code, name, type, copyFromId? } — empty, or a copy
// of another syllabus's tree. Resolves like getSyllabus. Errors: 409
// syllabus_code_exists, 404 (copy source gone), 422 validation_error.
export async function createSyllabus(input) {
  const { data } = await api.post('/admin/syllabus', input);
  return fromApi(data.data);
}

// PUT the whole tree. Resolves like getSyllabus with the saved copy. Errors:
// 409 chapter_in_use (extra.chapters lists them), 409 syllabus_changed,
// 422 validation_error.
export async function publishSyllabus(id, syllabus, lastUpdatedAt) {
  const { name, syllabus: segments } = serializeSyllabus(syllabus);
  const { data } = await api.put(`/admin/syllabus/${id}`, { name, syllabus: segments, lastUpdatedAt });
  return fromApi(data.data);
}

function fromApi(row) {
  return {
    syllabus: normalizeSyllabus({ code: row.code, name: row.name, syllabus: row.syllabus }),
    meta: {
      id: row.id,
      code: row.code || '',
      type: row.type || '',
      lastUpdatedAt: row.lastUpdatedAt,
      usage: row.usage || { bundles: 0, chapters: {} },
    },
  };
}

// Fill in defaults so the editor can rely on every field being present.
export function normalizeSyllabus(raw) {
  const segments = raw?.syllabus || raw?.segments || [];
  const out = {
    code: raw?.code ?? DEFAULT_SYLLABUS_CODE,
    name: raw?.name || 'Syllabus',
    syllabus: segments.map((seg, si) => ({
      segment: Number(seg.segment) || si + 1,
      name: seg.name || `Segment ${si + 1}`,
      modules: (seg.modules || []).map((mod, mi) => ({
        id: Number(mod.id) || mi + 1,
        moduleName: mod.moduleName || `Subject ${mi + 1}`,
        chapters: (mod.chapters || []).map((ch, ci) => (
          typeof ch === 'string'
            ? { id: null, chapterNumber: String(ci + 1), title: ch }
            : { id: Number(ch.id) || null, chapterNumber: String(ch.chapterNumber ?? ci + 1), title: ch.title || '' }
        )),
      })),
    })),
  };
  // Plain-string chapters (e.g. a pasted sample) get the next free ids.
  let next = maxChapterId(out);
  out.syllabus.forEach((seg) => seg.modules.forEach((mod) => mod.chapters.forEach((ch) => {
    if (!ch.id) ch.id = ++next;
  })));
  return out;
}

// The shape the API and SYLLABUS_FIXED.json use. Chapter numbers follow the
// current order within each module; titles are trimmed.
export function serializeSyllabus(syllabus) {
  return {
    code: (syllabus.code || '').trim(),
    name: syllabus.name.trim(),
    syllabus: syllabus.syllabus.map((seg) => ({
      segment: seg.segment,
      name: seg.name.trim(),
      modules: seg.modules.map((mod) => ({
        id: mod.id,
        moduleName: mod.moduleName.trim(),
        chapters: mod.chapters.map((ch, i) => ({
          id: ch.id,
          chapterNumber: String(i + 1),
          title: ch.title.trim(),
        })),
      })),
    })),
  };
}

export function maxChapterId(syllabus) {
  let max = 0;
  syllabus.syllabus.forEach((seg) => seg.modules.forEach((mod) => mod.chapters.forEach((ch) => {
    if (ch.id > max) max = ch.id;
  })));
  return max;
}
