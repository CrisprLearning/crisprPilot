// Class Notes API client.
//
// Chapter-wise PDF class notes for the student mobile app: an admin uploads a
// PDF (stored in Bunny Edge Storage via the backend, which holds the storage
// key server-side), and its metadata — chapter, visible batches, CDN URL,
// SHA-256 checksum — is persisted in the DB. Students see the file in the
// "Resources" section of the chapter they're watching, if they belong to one
// of the linked batches.
//
// Backend: crispr-api docs/CLASS_NOTES_API.md (adapted from
// CLASS_NOTES_API_CONTRACT.md). Endpoints live under /admin/classnotes behind
// the standard X-Access-Token middleware; success bodies are
// { success: true, data, … }, errors the standard { error: { code, message } }.

import { api } from './api';
import { displayNameFromStored } from './bunnyStorageApi';

const BASE = '/admin/classnotes';

// Top-level storage-zone folder that owns class notes (sent as `path`).
export const STORAGE_FOLDER = 'class-notes';

// ── Size rules ───────────────────────────────────────────────────────
// Hard ceiling for a class-note PDF. The backend re-validates.
export const MAX_PDF_BYTES = 15 * 1024 * 1024; // 15 MB

// Guidance shown next to the picker — what a well-compressed PDF weighs.
export const IDEAL_SIZE_TIERS = [
  { pages: '3–4 pages', size: '~500 KB', bytes: 500 * 1024 },
  { pages: '10–12 pages', size: '~2 MB', bytes: 2 * 1024 * 1024 },
  { pages: '20–25 pages', size: '~5 MB', bytes: 5 * 1024 * 1024 },
];

export function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(n >= 10 * 1024 * 1024 ? 0 : 1)} MB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KB`;
  return `${n} B`;
}

// PDF-only + ≤15 MB. Returns an error string, or null when valid.
// The largest original the page accepts for in-browser compression; what is
// uploaded must still fit MAX_PDF_BYTES.
export const MAX_ORIGINAL_PDF_BYTES = 100 * 1024 * 1024; // 100 MB

export function validateClassNotePdf(file, { maxBytes = MAX_PDF_BYTES } = {}) {
  if (!file) return 'Pick a PDF to upload.';
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name || '');
  if (!isPdf) return 'Only PDF files are allowed for class notes.';
  if (file.size > maxBytes) {
    return `File is ${formatBytes(file.size)} — the maximum allowed is ${formatBytes(maxBytes)}. Compress the PDF and try again.`;
  }
  return null;
}

// ── Title ────────────────────────────────────────────────────────────
// The admin-facing title shown to students in the app. Restricted to
// letters, digits, "-" and "_" (the Bunny object itself is named by
// checksum, so the title is the only human-readable handle). The server
// applies the same rule.
export const MAX_TITLE_LENGTH = 120;
export const TITLE_HINT = 'Letters, numbers, "-" and "_" only, with no spaces. Use "_" between words.';

// Why a title cannot be saved, in words for the form, or null when it can.
// Nothing is rewritten while typing: what is not allowed is named instead.
export function titleProblem(input) {
  const value = String(input ?? '');
  if (!value.trim()) return 'Give the note a title.';
  const bad = [...new Set(value.match(/[^A-Za-z0-9_-]/g) || [])];
  if (bad.length > 0) {
    const names = bad.map((ch) => (/\s/.test(ch) ? 'spaces' : `"${ch}"`));
    const listed = [...new Set(names)].slice(0, 6).join(', ');
    return `Not allowed in a title: ${listed}${new Set(names).size > 6 ? ' and more' : ''}. Use letters, numbers, "-" and "_" only.`;
  }
  if (!/[A-Za-z0-9]/.test(value)) return 'The title needs at least one letter or number.';
  if (value.length > MAX_TITLE_LENGTH) return `The title can be at most ${MAX_TITLE_LENGTH} characters.`;
  return null;
}

// The nearest title the rule allows: runs of spaces become "_", everything
// else that is not allowed is dropped. Only ever applied when staff ask for
// it (the "Use … instead" button), never while they type.
export function suggestTitle(input) {
  return String(input ?? '').trim().replace(/\s+/g, '_').replace(/[^A-Za-z0-9_-]/g, '').slice(0, MAX_TITLE_LENGTH);
}

// Default title from the picked file's name: strip the extension, split on
// anything outside the allowed charset, Proper-Case each word, join with "_".
// e.g. "structure of atom — revision notes.pdf" → "Structure_Of_Atom_Revision_Notes"
export function defaultTitleFromFileName(name) {
  const dot = String(name || '').lastIndexOf('.');
  const base = dot > 0 ? name.slice(0, dot) : (name || '');
  const words = base.split(/[^A-Za-z0-9]+/).filter(Boolean);
  return words.map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join('_');
}

// ── SHA-256 checksum ─────────────────────────────────────────────────
// Computed client-side over the raw bytes; sent with the upload AND the
// metadata row so the backend can reject a re-upload of the same document.
export async function sha256Hex(file) {
  const buf = await file.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

// ── Prep journeys, syllabuses, chapters and courses ──────────────────
// A note is uploaded against a prep journey (IAT, NEST) and one syllabus of
// that journey; its chapter is a chapter of that syllabus. All of it comes
// from the API (GET /admin/classnotes/syllabus-options): every live syllabus
// with its journey, its chapters and the active courses built on it.
function toChapter(ch, syllabusId) {
  const subject = ch.moduleName || '';
  const segment = ch.segmentName || '';
  return {
    id: ch.id,
    syllabusId,
    chapterNumber: ch.chapterNumber ?? '',
    title: ch.title || '',
    subject,
    segment,
    group: [subject, segment].filter(Boolean).join(' · '),
    label: `Ch ${ch.chapterNumber ?? ''} — ${ch.title || ''}`,
  };
}

export async function listClassNoteSyllabi() {
  const { data } = await api.get(`${BASE}/syllabus-options`);
  return (data?.data || []).map((s) => ({
    id: String(s.id),
    label: s.label || `Syllabus ${s.id}`,
    code: s.code || '',
    journeyType: s.journeyType || '',
    journeyCode: Number(s.journeyCode) || 0,
    chapters: (s.chapters || []).map((ch) => toChapter(ch, String(s.id))),
    courses: (s.courses || []).map((c) => ({
      id: String(c.id),
      title: c.title || `Course ${c.id}`,
      code: c.code || '',
      status: c.status || 'Draft',
      syllabusId: String(s.id),
    })),
  }));
}

// The journeys that have a syllabus, in the order the API sends them. A
// syllabus whose type is not a journey is listed under "Other".
export const NO_JOURNEY = 'OTHER';
export function journeysOf(syllabi) {
  const out = [];
  const byType = new Map();
  syllabi.forEach((s) => {
    const type = s.journeyType || NO_JOURNEY;
    if (!byType.has(type)) {
      byType.set(type, { type, label: s.journeyType || 'Other', syllabi: [] });
      out.push(byType.get(type));
    }
    byType.get(type).syllabi.push(s);
  });
  return out;
}

export const journeyOf = (syllabus) => (syllabus ? (syllabus.journeyType || NO_JOURNEY) : '');

// Several syllabuses can share a name ("IAT Syllabus"): the code, or failing
// that the id, tells them apart.
export function syllabusLabel(syllabus) {
  if (!syllabus) return '';
  return `${syllabus.label} (${syllabus.code || `#${syllabus.id}`})`;
}

// Courses can share a title too ("IAT Coaching 2026" seven times). The
// catalog code names the one that is sold; a course nothing sells yet is a
// Draft and is told apart by its id.
export function courseLabel(course) {
  if (!course) return '';
  const title = course.title || `Course ${course.id}`;
  if (course.status === 'Active' && course.code) return `${title} (${course.code})`;
  return course.code ? `${title} (${course.code}, Draft)` : `${title} (Draft, #${course.id})`;
}

const sameChapter = (a, b) => String(a.id) === String(b.id)
  && a.title.trim() === b.title.trim()
  && a.subject.trim() === b.subject.trim();

// The courses a note on `chapterId` of `syllabusId` can be published under:
// the courses built on that syllabus, plus the courses of the journey's other
// syllabuses that hold the very same chapter (same id, title and subject: a
// copy of the syllabus). Two syllabuses can number different chapters alike,
// so the id alone is not enough; the server checks the same thing.
export function eligibleCourses(syllabi, syllabusId, chapterId) {
  const home = syllabi.find((s) => s.id === String(syllabusId));
  if (!home) return [];
  const chapter = chapterId ? home.chapters.find((c) => String(c.id) === String(chapterId)) : null;
  const out = [...home.courses];
  if (chapter) {
    syllabi.forEach((s) => {
      if (s.id === home.id || journeyOf(s) !== journeyOf(home)) return;
      if (s.chapters.some((c) => sameChapter(c, chapter))) out.push(...s.courses);
    });
  }
  return out;
}

// ── Batches ──────────────────────────────────────────────────────────
// Same enrollment endpoint the I-Card generator uses; rows are { id, name }.
export async function listClassNoteBatches() {
  const { data } = await api.get('/admin/enrollment/list-batches', {
    params: { page: 1, size: 200, sortBy: 'name', sortOrder: 'ASC' },
  });
  return (data?.data || []).map((b) => ({ id: String(b.id), name: b.name || `Batch ${b.id}` }));
}

// ── Row normalisation ────────────────────────────────────────────────
// Tolerates the alias table from the contract (§3) plus batch shapes:
// `batches: [{id,name}]`, or `batchIds` + `batchNames` in parallel.
function toEpochSeconds(v) {
  if (v == null) return null;
  if (typeof v === 'number') return v > 1e12 ? Math.round(v / 1000) : v;
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : Math.round(t / 1000);
}

export function normalizeClassNote(row) {
  if (!row) return null;
  const fileUrl = row.fileUrl ?? row.url ?? row.cdnUrl ?? '';
  const fileName = row.fileName ?? row.objectName ?? (fileUrl ? decodeURIComponent(fileUrl.split('/').pop() || '') : '');
  let batches = [];
  if (Array.isArray(row.batches)) {
    batches = row.batches.map((b) => ({ id: String(b.id ?? b.batchId ?? ''), name: b.name ?? b.batchName ?? '' }));
  } else if (Array.isArray(row.batchIds)) {
    batches = row.batchIds.map((id, i) => ({ id: String(id), name: row.batchNames?.[i] ?? '' }));
  }
  let courses = [];
  if (Array.isArray(row.courses)) {
    courses = row.courses.map((c) => ({
      id: String(c.id ?? c.courseId ?? ''),
      title: c.title ?? c.name ?? '',
      code: c.code ?? '',
      status: c.status ?? '',
    }));
  } else if (Array.isArray(row.courseIds)) {
    courses = row.courseIds.map((id, i) => ({ id: String(id), title: row.courseNames?.[i] ?? '' }));
  }
  return {
    id: row.id,
    chapterId: row.chapterId ?? row.fk_id_chapter ?? null,
    chapterTitle: row.chapterTitle ?? row.title ?? '',
    subject: row.subject ?? '',
    // Null on an old note that could not be matched to a syllabus.
    syllabusId: row.syllabusId != null ? String(row.syllabusId) : '',
    prepJourneyType: row.prepJourneyType ?? '',
    fileName,
    displayName: row.displayName ?? row.originalName ?? displayNameFromStored(fileName),
    fileUrl,
    fileSize: Number(row.fileSize ?? row.size ?? 0) || 0,
    checksumSha256: (row.checksumSha256 ?? row.checksum ?? row.sha256 ?? '').toLowerCase(),
    batches,
    courses,
    hidden: !!(row.hidden ?? row.isHidden),
    uploadedOn: toEpochSeconds(row.uploadedOn ?? row.createdOn),
  };
}

// ── API calls ────────────────────────────────────────────────────────

// Step 1 of 2 — push the PDF to Bunny Storage through the backend proxy.
// The stored object is named by its checksum (`<sha256>.pdf`), so identical
// content can never exist twice in the zone. Returns the CDN URL + name.
export async function uploadClassNotePdf(file, { checksumSha256, onProgress } = {}) {
  const fileName = `${checksumSha256}.pdf`;
  const fd = new FormData();
  fd.append('file', file);
  fd.append('path', STORAGE_FOLDER);
  fd.append('fileName', fileName);
  fd.append('checksumSha256', checksumSha256);
  const res = await api.post(`${BASE}/upload`, fd, {
    onUploadProgress: (e) => {
      if (onProgress && e.total) onProgress(Math.round((e.loaded / e.total) * 100));
    },
  });
  const data = res?.data?.data ?? {};
  return {
    fileUrl: data.fileUrl ?? '',
    fileName: data.fileName ?? fileName,
    fileSize: Number(data.fileSize ?? file.size) || file.size,
  };
}

// Step 2 of 2 — persist the metadata row linking file → chapter → courses → batches.
// Returns the saved row (normalized).
export async function saveClassNoteMetadata({ syllabusId, chapterId, courseIds, fileUrl, fileName, displayName, fileSize, checksumSha256, batchIds }) {
  const { data } = await api.post(`${BASE}/save`, {
    syllabusId,
    chapterId,
    courseIds,
    fileUrl,
    fileName,
    displayName,
    fileSize,
    checksumSha256,
    batchIds,
  });
  return normalizeClassNote(data?.data);
}

// Update an existing note: its title and where it sits (syllabus, chapter,
// courses, batches). Same endpoint as the create call; the presence of `id`
// makes it an update (the PDF itself is immutable: re-upload to change it).
export async function updateClassNote({ id, displayName, syllabusId, chapterId, courseIds, batchIds }) {
  const { data } = await api.post(`${BASE}/save`, {
    id,
    displayName,
    syllabusId,
    chapterId,
    courseIds,
    batchIds,
  });
  return normalizeClassNote(data?.data);
}

// Hide a note from students (it stays in the admin list under "Include
// hidden"), or show it again.
export async function setClassNoteHidden(id, hidden) {
  const { data } = await api.patch(`${BASE}/${id}/visibility`, { hidden: !!hidden });
  return normalizeClassNote(data?.data);
}

// Deletes the note everywhere (its checksum is free again) and removes its
// PDF from storage. Resolves to { fileRemoved, cachePurged }: whether the
// file was removed, and whether the server also cleared the content network's
// saved copy (false when it is not set up to: the old link can go on opening
// for a while).
export async function deleteClassNote(id) {
  const { data } = await api.delete(`${BASE}/${id}`);
  const fileRemoved = data?.data?.fileRemoved !== false;
  return { fileRemoved, cachePurged: fileRemoved && data?.data?.cachePurged !== false };
}

// Server-side duplicate probe by checksum. Returns the normalized existing
// row, or null when no duplicate. Throws only on unexpected errors — callers
// treat a failed probe as "unknown" and rely on the 409 at save time.
export async function findClassNoteByChecksum(checksumSha256) {
  try {
    const { data } = await api.get(`${BASE}/check-checksum`, {
      params: { checksum: checksumSha256 },
    });
    const row = data?.data;
    return row ? normalizeClassNote(row) : null;
  } catch (err) {
    if (err?.response?.status === 404) return null; // endpoint says "no such row"
    return undefined; // probe unavailable — dedupe enforced at save time instead
  }
}

// Server-side list with paging + filters. Returns { rows, total, totalPages }.
// prepJourneyCode: only notes of that exam (1 IAT, 2 NEST); a note carries the exam, not a year.
export async function listClassNotes({ page = 1, size = 20, syllabusId, prepJourneyCode, chapterId, courseId, batchId, searchKey, includeHidden } = {}) {
  const params = { page, size };
  if (includeHidden) params.includeHidden = true;
  if (syllabusId) params.syllabusId = syllabusId;
  if (prepJourneyCode) params.prepJourneyCode = prepJourneyCode;
  if (chapterId) params.chapterId = chapterId;
  if (courseId) params.courseId = courseId;
  if (batchId) params.batchId = batchId;
  if (searchKey) params.searchKey = searchKey;
  const { data } = await api.get(`${BASE}/list`, { params });
  const rows = (data?.data ?? []).map(normalizeClassNote).filter(Boolean);
  const total = Number(data?.total ?? rows.length) || rows.length;
  return {
    rows,
    total,
    totalPages: Number(data?.totalPages) || Math.max(1, Math.ceil(total / size)),
  };
}
