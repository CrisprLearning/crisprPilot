import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ToastRegion from '../components/ToastRegion';
import FilterDropdown from '../components/FilterDropdown';
import MultiSelectDropdown from '../components/MultiSelectDropdown';
import useDebouncedValue from '../hooks/useDebouncedValue';
import { Can, usePermission } from '../lib/userStore';
import { PERMS } from '../lib/permissions';
import { apiError, apiErrorMessage } from '../lib/api';
import {
  IDEAL_SIZE_TIERS,
  MAX_ORIGINAL_PDF_BYTES,
  MAX_PDF_BYTES,
  defaultTitleFromFileName,
  deleteClassNote,
  findClassNoteByChecksum,
  flattenSyllabusChapters,
  formatBytes,
  listClassNoteBatches,
  listClassNoteCourses,
  listClassNotes,
  sanitizeTitle,
  saveClassNoteMetadata,
  setClassNoteHidden,
  sha256Hex,
  updateClassNoteVisibility,
  uploadClassNotePdf,
  validateClassNotePdf,
} from '../lib/classNotesApi';
import { CLASS_NOTES_DEMO, CLASS_NOTES_DEMO_BATCHES, CLASS_NOTES_DEMO_COURSES } from '../data/classNotesDemo';
import Icon from '../components/Icon';
import { COMPRESSION_LEVELS, DEFAULT_COMPRESSION_LEVEL, compressPdf, countPdfPages, previewPdf } from '../lib/pdfCompress';
import { watermarkPdf } from '../lib/pdfWatermark';

// Standard 7-slot pagination window with '…' ellipsis, shared across pages.
function getPageNumbers(currentPage, totalPages) {
  const pages = [];
  if (totalPages <= 7) {
    for (let i = 1; i <= totalPages; i += 1) pages.push(i);
    return pages;
  }
  pages.push(1);
  if (currentPage > 4) pages.push('...');
  const start = Math.max(2, currentPage - 1);
  const end = Math.min(totalPages - 1, currentPage + 1);
  for (let i = start; i <= end; i += 1) pages.push(i);
  if (currentPage < totalPages - 3) pages.push('...');
  pages.push(totalPages);
  return pages;
}

// Demo mode is only for an unreachable backend (no HTTP response at all);
// a real API error is shown as an error, not papered over with demo rows.
function isNetworkError(err) {
  return apiError(err).code === 'network_error';
}

const HIDDEN_FILTER_OPTIONS = [
  { value: '', label: 'Visible notes' },
  { value: 'all', label: 'Include hidden' },
];

function fmtDate(epochSeconds) {
  if (!epochSeconds) return '—';
  return new Date(epochSeconds * 1000).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

// Size tone against the guidance tiers: fine up to the 20–25-page ideal
// (5 MB), "heavy" up to the 15 MB ceiling, blocked above it.
function sizeTone(bytes) {
  if (bytes > MAX_PDF_BYTES) return 'blocked';
  if (bytes > IDEAL_SIZE_TIERS[IDEAL_SIZE_TIERS.length - 1].bytes) return 'heavy';
  return 'ok';
}

// Size meter: 0 → 20 MB, with the ideal (under 5 MB) and the 15 MB limit marked.
const IDEAL_PDF_BYTES = 5 * 1024 * 1024;
const METER_MAX_BYTES = 20 * 1024 * 1024;
const meterPos = (bytes) => `${Math.min(100, Math.max(0, (bytes / METER_MAX_BYTES) * 100))}%`;

// The "Final file" ring (viewBox 48×48).
const RING_R = 20;
const RING_C = 2 * Math.PI * RING_R;

// Selected multi-select values rendered as removable chips under the field —
// the trigger alone only says "2 courses", the chips show which ones.
function SelectedChips({ ids, getLabel, onRemove, chipClassName = '', disabled = false }) {
  if (!ids.length) return null;
  return (
    <div className="cn-selected-chips">
      {ids.map((id) => (
        <span key={id} className={`cn-batch-chip ${chipClassName}`} title={getLabel(id)}>
          {getLabel(id)}
          <button type="button" className="cn-chip-remove" onClick={() => onRemove(id)} disabled={disabled} title="Remove">
            <Icon className="ti ti-close" />
          </button>
        </span>
      ))}
    </div>
  );
}

/**
 * Edit where an already-uploaded note lives: its chapter, the courses it is
 * published under, and the batches it is visible to. The file itself is
 * immutable — re-upload to replace the PDF.
 */
// Searchable chapter picker: type a chapter number, title or subject. The
// syllabus has hundreds of chapters, which a plain <select> makes hard to find.
function ChapterPicker({ chapters, value, onChange, disabled = false, id }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const rootRef = useRef(null);
  const listRef = useRef(null);
  const selected = chapters.find((c) => String(c.id) === String(value)) || null;

  const matches = useMemo(() => {
    const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (terms.length === 0) return chapters;
    return chapters.filter((c) => {
      const hay = `${c.chapterNumber} ${c.title} ${c.subject} ${c.segment}`.toLowerCase();
      return terms.every((t) => hay.includes(t));
    });
  }, [chapters, query]);

  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  useEffect(() => { setActive(0); }, [query]);
  useEffect(() => {
    listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const openMenu = () => {
    if (disabled) return;
    setQuery('');
    setOpen(true);
  };
  const choose = (chapter) => {
    onChange(String(chapter.id));
    setOpen(false);
  };
  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => Math.min(matches.length - 1, i + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(0, i - 1)); }
    else if (e.key === 'Enter') { e.preventDefault(); if (matches[active]) choose(matches[active]); }
    else if (e.key === 'Escape') { setOpen(false); }
  };

  let lastGroup = null;
  return (
    <div className={`cn-chapter-picker${open ? ' is-open' : ''}`} ref={rootRef}>
      <button
        type="button"
        id={id}
        className={`cn-chapter-trigger${selected ? '' : ' is-placeholder'}`}
        onClick={() => (open ? setOpen(false) : openMenu())}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        {selected ? (
          <span className="cn-chapter-trigger-text">
            <strong>Ch {selected.chapterNumber} — {selected.title}</strong>
            <small>{selected.subject} · {selected.segment}</small>
          </span>
        ) : (
          <span className="cn-chapter-trigger-text">Search for the chapter…</span>
        )}
        <Icon className="ti ti-angle-down" />
      </button>
      {open ? (
        <div className="cn-chapter-menu">
          <div className="msd-search">
            <Icon className="ti ti-search" />
            <input
              autoFocus
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={onKeyDown}
              placeholder="Chapter number, title or subject…"
              aria-label="Search chapters"
            />
          </div>
          <ul className="cn-chapter-list" role="listbox" ref={listRef}>
            {matches.length === 0 ? <li className="cn-chapter-empty">No chapter matches “{query}”.</li> : null}
            {matches.map((c, index) => {
              const header = c.group !== lastGroup ? c.group : null;
              lastGroup = c.group;
              return (
                <React.Fragment key={c.id}>
                  {header ? <li className="cn-chapter-group" aria-hidden="true">{header}</li> : null}
                  <li
                    role="option"
                    data-index={index}
                    aria-selected={String(c.id) === String(value)}
                    className={`cn-chapter-option${index === active ? ' is-active' : ''}${String(c.id) === String(value) ? ' is-selected' : ''}`}
                    onMouseEnter={() => setActive(index)}
                    onMouseDown={(e) => { e.preventDefault(); choose(c); }}
                  >
                    <span className="cn-chapter-num">Ch {c.chapterNumber}</span> {c.title}
                  </li>
                </React.Fragment>
              );
            })}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

function VisibilityModal({ note, chapterGroups, courses, courseById, batches, batchById, saving, onClose, onSave }) {
  const [chapterId, setChapterId] = useState(String(note.chapterId ?? ''));
  const [courseIds, setCourseIds] = useState(() => (note.courses || []).map((c) => String(c.id)));
  const [batchIds, setBatchIds] = useState(() => (note.batches || []).map((b) => String(b.id)));

  const canSave = !!chapterId && courseIds.length > 0 && !saving;

  return (
    <div className="crispr-modal-backdrop active" role="presentation" onClick={onClose}>
      <div className="crispr-modal-dialog cn-visibility-dialog" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div className="crispr-modal-header">
          <h3><Icon className="ti ti-eye" /> Visibility — {note.displayName}</h3>
          <button type="button" className="crispr-modal-close" onClick={onClose}><Icon className="ti ti-close" /></button>
        </div>
        <form
          className="form-modal"
          onSubmit={(e) => {
            e.preventDefault();
            if (canSave) onSave({ chapterId: Number(chapterId), courseIds, batchIds });
          }}
        >
          <div className="crispr-modal-body cn-visibility-body">
            <div className="cn-field">
              <label>Chapter <span className="cn-required">*</span></label>
              <select className="cn-select" value={chapterId} onChange={(e) => setChapterId(e.target.value)} disabled={saving}>
                <option value="">Select the chapter…</option>
                {chapterGroups.map((g) => (
                  <optgroup key={g.group} label={g.group}>
                    {g.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </optgroup>
                ))}
              </select>
            </div>
            <div className="cn-field">
              <label>Courses <span className="cn-required">*</span></label>
              <MultiSelectDropdown
                value={courseIds}
                onChange={setCourseIds}
                options={courses.map((c) => String(c.id))}
                getLabel={(id) => courseById.get(String(id))?.title || id}
                allLabel="Select courses…"
                plural="courses"
                searchPlaceholder="Search courses…"
                disabled={saving}
                buttonClassName={courseIds.length ? '' : 'is-placeholder'}
              />
              <SelectedChips
                ids={courseIds}
                getLabel={(id) => courseById.get(String(id))?.title || id}
                onRemove={(id) => setCourseIds((cur) => cur.filter((x) => x !== id))}
                chipClassName="cn-course-chip"
                disabled={saving}
              />
            </div>
            <div className="cn-field">
              <label>Visible to batches</label>
              <MultiSelectDropdown
                value={batchIds}
                onChange={setBatchIds}
                options={batches.map((b) => String(b.id))}
                getLabel={(id) => batchById.get(String(id))?.name || id}
                allLabel="All batches"
                plural="batches"
                searchPlaceholder="Search batches…"
                disabled={saving}
                buttonClassName={batchIds.length ? '' : 'is-placeholder'}
              />
              <SelectedChips
                ids={batchIds}
                getLabel={(id) => batchById.get(String(id))?.name || id}
                onRemove={(id) => setBatchIds((cur) => cur.filter((x) => x !== id))}
                disabled={saving}
              />
            </div>
          </div>
          <div className="crispr-modal-footer">
            <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={saving}>Cancel</button>
            <button type="submit" className="legacy-btn legacy-btn-success" disabled={!canSave}>
              <Icon className="ti ti-check" /> {saving ? 'Saving…' : 'Save Visibility'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function ClassNotesPage() {
  const { can } = usePermission();
  const canEdit = can(PERMS.CLASS_NOTES_EDIT);
  const chapters = useMemo(() => flattenSyllabusChapters(), []);
  const chapterById = useMemo(() => {
    const m = new Map();
    chapters.forEach((c) => m.set(String(c.id), c));
    return m;
  }, [chapters]);

  // Toasts
  const [toasts, setToasts] = useState([]);
  const toastIdRef = useRef(0);
  const showToast = useCallback((type, title, message) => {
    const id = toastIdRef.current + 1;
    toastIdRef.current = id;
    setToasts((cur) => [...cur, { id, type, title, message }]);
    window.setTimeout(() => setToasts((cur) => cur.filter((t) => t.id !== id)), 4500);
  }, []);

  // ── Batches ─────────────────────────────────────────────────────────
  const [batches, setBatches] = useState([]);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const rows = await listClassNoteBatches();
        if (!cancelled) setBatches(rows);
      } catch (err) {
        if (cancelled) return;
        // Backend unreachable → demo batches so the form stays usable.
        if (isNetworkError(err)) setBatches(CLASS_NOTES_DEMO_BATCHES);
        else showToast('error', 'Could not load batches', apiErrorMessage(err, 'Could not load the batches.'));
      }
    })();
    return () => { cancelled = true; };
  }, [showToast]);
  const batchById = useMemo(() => {
    const m = new Map();
    batches.forEach((b) => m.set(String(b.id), b));
    return m;
  }, [batches]);

  // ── Courses ─────────────────────────────────────────────────────────
  const [courses, setCourses] = useState([]);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const rows = await listClassNoteCourses();
        if (!cancelled) setCourses(rows);
      } catch (err) {
        if (cancelled) return;
        // Backend unreachable → demo courses so the form stays usable.
        if (isNetworkError(err)) setCourses(CLASS_NOTES_DEMO_COURSES);
        else showToast('error', 'Could not load courses', apiErrorMessage(err, 'Could not load the courses.'));
      }
    })();
    return () => { cancelled = true; };
  }, [showToast]);
  const courseById = useMemo(() => {
    const m = new Map();
    courses.forEach((c) => m.set(String(c.id), c));
    return m;
  }, [courses]);

  // ── Upload form ─────────────────────────────────────────────────────
  const [formChapterId, setFormChapterId] = useState('');
  const [formCourseIds, setFormCourseIds] = useState([]);
  const [formBatchIds, setFormBatchIds] = useState([]);
  // `original` is the picked PDF; `file` is what will be uploaded — the
  // compressed copy when compression made it smaller, else the original.
  const [original, setOriginal] = useState(null);
  const [pageCount, setPageCount] = useState(null);
  const originalRef = useRef(null);
  const [compressionLevel, setCompressionLevel] = useState(DEFAULT_COMPRESSION_LEVEL);
  const [addWatermark, setAddWatermark] = useState(false);
  // { status: 'busy' | 'done' | 'skipped' | 'failed', done, total, result, message,
  //   watermark: 'busy' | 'done', tooLarge, blocked }
  const [compression, setCompression] = useState(null);
  const compressionRunRef = useRef(0);
  const [file, setFile] = useState(null);
  const [title, setTitle] = useState('');
  const [checksum, setChecksum] = useState('');
  const [checksumBusy, setChecksumBusy] = useState(false);
  const [duplicateOf, setDuplicateOf] = useState(null);
  const [dragOver, setDragOver] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  // 'uploading' while the PDF goes to storage, 'saving' while its details are saved.
  const [uploadPhase, setUploadPhase] = useState('uploading');
  const fileInputRef = useRef(null);

  // ── List ────────────────────────────────────────────────────────────
  const [notes, setNotes] = useState([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [isDemo, setIsDemo] = useState(false);
  // Demo-mode uploads are appended here so the page stays explorable offline.
  const demoRowsRef = useRef(CLASS_NOTES_DEMO);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [searchQuery, setSearchQuery] = useState('');
  const debouncedSearch = useDebouncedValue(searchQuery, 400);
  const [filterChapter, setFilterChapter] = useState('');
  const [filterCourse, setFilterCourse] = useState('');
  const [filterBatch, setFilterBatch] = useState('');
  const [filterHidden, setFilterHidden] = useState('');

  // Row kebab menu + visibility modal
  const [openKebabId, setOpenKebabId] = useState(null);
  const [visibilityNote, setVisibilityNote] = useState(null);
  const [visibilitySaving, setVisibilitySaving] = useState(false);
  useEffect(() => {
    const close = () => setOpenKebabId(null);
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, []);

  const loadNotes = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await listClassNotes({
        page,
        size: pageSize,
        chapterId: filterChapter || undefined,
        courseId: filterCourse || undefined,
        batchId: filterBatch || undefined,
        searchKey: debouncedSearch.trim() || undefined,
        includeHidden: filterHidden === 'all',
      });
      setNotes(res.rows);
      setTotal(res.total);
      setTotalPages(res.totalPages);
      setIsDemo(false);
    } catch (err) {
      if (!isNetworkError(err)) {
        // A real API error (403, 422, 5xx…) — say so instead of faking rows.
        setNotes([]);
        setTotal(0);
        setTotalPages(1);
        setIsDemo(false);
        showToast('error', 'Could not load class notes', apiErrorMessage(err, 'Could not load the class notes.'));
        return;
      }
      // Backend unreachable → demo rows, filtered + paged locally.
      const q = debouncedSearch.trim().toLowerCase();
      let rows = demoRowsRef.current;
      if (filterHidden !== 'all') rows = rows.filter((n) => !n.hidden);
      if (filterChapter) rows = rows.filter((n) => String(n.chapterId) === String(filterChapter));
      if (filterCourse) rows = rows.filter((n) => (n.courses || []).some((c) => String(c.id) === String(filterCourse)));
      if (filterBatch) rows = rows.filter((n) => n.batches.length === 0 || n.batches.some((b) => String(b.id) === String(filterBatch)));
      if (q) {
        rows = rows.filter((n) =>
          [n.displayName, n.fileName, n.chapterTitle, n.subject, ...(n.courses || []).map((c) => c.title)]
            .filter(Boolean).some((v) => String(v).toLowerCase().includes(q)));
      }
      const start = (page - 1) * pageSize;
      setNotes(rows.slice(start, start + pageSize));
      setTotal(rows.length);
      setTotalPages(Math.max(1, Math.ceil(rows.length / pageSize)));
      setIsDemo(true);
    } finally {
      setIsLoading(false);
    }
  }, [page, pageSize, filterChapter, filterCourse, filterBatch, filterHidden, debouncedSearch, showToast]);

  useEffect(() => { loadNotes(); }, [loadNotes]);
  useEffect(() => { setPage(1); }, [debouncedSearch, filterChapter, filterCourse, filterBatch, filterHidden]);

  // ── File selection + checksum + duplicate probe ─────────────────────
  // Checksum + duplicate probe of the file that will be uploaded.
  const probeUpload = useCallback(async (picked) => {
    setFile(picked);
    setChecksum('');
    setDuplicateOf(null);
    setChecksumBusy(true);
    try {
      const hex = await sha256Hex(picked);
      setChecksum(hex);
      // Duplicate probe: ask the backend; if the probe is unavailable, fall
      // back to whatever rows we can see (dedupe is re-enforced at save time).
      let dup;
      if (!isDemo) dup = await findClassNoteByChecksum(hex);
      if (dup === undefined || isDemo) {
        dup = demoRowsRef.current.concat(notes).find((n) => n.checksumSha256 === hex) || null;
      }
      setDuplicateOf(dup || null);
      if (dup) {
        showToast('error', 'Duplicate PDF', `This exact file is already uploaded as “${dup.displayName}” (${dup.chapterTitle || 'unknown chapter'}).`);
      }
    } catch {
      showToast('error', 'Checksum failed', 'Could not compute the file checksum. Try picking the file again.');
      setFile(null);
    } finally {
      setChecksumBusy(false);
    }
  }, [isDemo, notes, showToast]);

  // Compress the picked PDF at `level` ('none' uploads it as it is), add the
  // watermark when asked, then probe whichever copy will be uploaded. A newer
  // run supersedes an older one.
  const prepareUpload = useCallback(async (picked, level, watermark) => {
    const run = ++compressionRunRef.current;
    setFile(null);
    setChecksum('');
    setDuplicateOf(null);

    let output = picked;
    if (level === 'none') {
      setCompression({ status: 'skipped' });
    } else {
      setCompression({ status: 'busy', done: 0, total: 0, estimate: picked.size });
      try {
        const result = await compressPdf(picked, {
          level,
          onProgress: (done, total, estimate) => {
            if (run === compressionRunRef.current) setCompression({ status: 'busy', done, total, estimate });
          },
        });
        if (run !== compressionRunRef.current) return;
        if (result.size < picked.size) {
          output = new File([result.blob], picked.name, { type: 'application/pdf' });
        }
        setCompression({ status: 'done', result });
      } catch (err) {
        if (run !== compressionRunRef.current) return;
        // Encrypted or unusual PDFs: upload the original if it fits.
        setCompression({ status: 'failed', message: err?.name === 'EncryptedPDFError' ? 'This PDF is password-protected, so it can’t be compressed here.' : 'This PDF couldn’t be compressed.' });
      }
    }
    if (run !== compressionRunRef.current) return;

    if (watermark) {
      setCompression((current) => ({ ...current, watermark: 'busy' }));
      try {
        output = new File([await watermarkPdf(output)], picked.name, { type: 'application/pdf' });
      } catch (err) {
        if (run !== compressionRunRef.current) return;
        const blocked = err?.name === 'EncryptedPDFError'
          ? 'This PDF is password-protected, so the watermark can’t be added. Untick “Add watermark” or use an unprotected copy.'
          : 'The watermark couldn’t be added to this PDF. Untick “Add watermark” to upload it without one.';
        setCompression((current) => ({ ...current, watermark: null, blocked }));
        showToast('error', 'Watermark failed', blocked);
        return;
      }
      if (run !== compressionRunRef.current) return;
      setCompression((current) => ({ ...current, watermark: 'done' }));
    }

    if (output.size > MAX_PDF_BYTES) {
      const advice = level === 'none' ? 'pick a compression level'
        : level === 'extreme' ? 'split the PDF into parts'
          : 'try Extreme compression';
      setCompression((current) => ({ ...current, tooLarge: { size: output.size, advice } }));
      showToast('error', 'Still too large', `${formatBytes(output.size)} is over the 15 MB limit — ${advice}.`);
      return;
    }
    await probeUpload(output);
  }, [probeUpload, showToast]);

  const acceptFile = useCallback((picked) => {
    if (!picked) return;
    const error = validateClassNotePdf(picked, { maxBytes: MAX_ORIGINAL_PDF_BYTES });
    if (error) {
      showToast('error', 'Cannot use this file', error);
      return;
    }
    setOriginal(picked);
    originalRef.current = picked;
    setPageCount(null);
    countPdfPages(picked)
      .then((n) => { if (originalRef.current === picked) setPageCount(n); })
      .catch(() => {});
    setTitle(defaultTitleFromFileName(picked.name));
    prepareUpload(picked, compressionLevel, addWatermark);
  }, [compressionLevel, addWatermark, prepareUpload, showToast]);

  const changeCompressionLevel = useCallback((level) => {
    setCompressionLevel(level);
    if (original) prepareUpload(original, level, addWatermark);
  }, [original, addWatermark, prepareUpload]);

  const changeWatermark = useCallback((enabled) => {
    setAddWatermark(enabled);
    if (original) prepareUpload(original, compressionLevel, enabled);
  }, [original, compressionLevel, prepareUpload]);

  const openPreview = useCallback((blob) => {
    if (!previewPdf(blob)) showToast('error', 'Preview blocked', 'Allow pop-ups for this site to preview the PDF in a new tab.');
  }, [showToast]);

  const clearFile = useCallback(() => {
    compressionRunRef.current += 1;
    setOriginal(null);
    originalRef.current = null;
    setPageCount(null);
    setCompression(null);
    setFile(null);
    setTitle('');
    setChecksum('');
    setDuplicateOf(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  }, []);

  // ── Upload ──────────────────────────────────────────────────────────
  const canSubmit = !!file && !!title && !!formChapterId && formCourseIds.length > 0 && !!checksum && !checksumBusy && !duplicateOf && !uploading && compression?.status !== 'busy' && compression?.watermark !== 'busy';

  const handleUpload = useCallback(async () => {
    if (!file || !title || !formChapterId || formCourseIds.length === 0) {
      showToast('error', 'Missing details',
        !file ? 'Attach a PDF to upload.'
        : !title ? 'Give the note a title.'
        : !formChapterId ? 'Pick the chapter this note belongs to.'
        : 'Pick at least one course the note is published under.');
      return;
    }
    if (checksumBusy || !checksum) return;
    if (duplicateOf) {
      showToast('error', 'Duplicate PDF', 'This file already exists — it was not uploaded again.');
      return;
    }
    const chapter = chapterById.get(String(formChapterId));
    setUploading(true);
    setUploadPhase('uploading');
    setProgress(0);
    try {
      if (isDemo) {
        // Backend unreachable — simulate so the flow stays demonstrable.
        demoRowsRef.current = [{
          id: Date.now(),
          chapterId: Number(formChapterId),
          chapterTitle: chapter?.title || '',
          subject: chapter?.subject || '',
          fileName: `${checksum}.pdf`,
          displayName: title,
          fileUrl: '#',
          fileSize: file.size,
          checksumSha256: checksum,
          batches: formBatchIds.map((id) => ({ id, name: batchById.get(id)?.name || id })),
          courses: formCourseIds.map((id) => ({ id, title: courseById.get(id)?.title || id })),
          uploadedOn: Math.round(Date.now() / 1000),
        }, ...demoRowsRef.current];
        showToast('warning', 'Demo mode', 'Backend unreachable — the upload was simulated locally.');
      } else {
        const stored = await uploadClassNotePdf(file, {
          checksumSha256: checksum,
          onProgress: setProgress,
        });
        setUploadPhase('saving');
        await saveClassNoteMetadata({
          chapterId: Number(formChapterId),
          courseIds: formCourseIds,
          fileUrl: stored.fileUrl,
          fileName: stored.fileName,
          displayName: title,
          fileSize: stored.fileSize,
          checksumSha256: checksum,
          batchIds: formBatchIds,
        });
        showToast('success', 'Class note uploaded', `“${title}” is now in ${chapter?.title || 'the chapter'}. The chapter, courses and batches are kept for your next note.`);
      }
      // Keep chapter, courses and batches: notes usually go up several at a time for the same class.
      clearFile();
      setPage(1);
      loadNotes();
    } catch (err) {
      const e = apiError(err, 'Could not upload the class note.');
      if (e.status === 409 || e.code === 'duplicate_file') {
        showToast('error', 'Duplicate PDF', e.message || 'This exact file has already been uploaded.');
      } else {
        showToast('error', 'Upload failed', e.message);
      }
    } finally {
      setUploading(false);
      setProgress(0);
    }
  }, [file, title, formChapterId, formCourseIds, formBatchIds, checksum, checksumBusy, duplicateOf, isDemo, chapterById, courseById, batchById, clearFile, loadNotes, showToast]);

  const handleVisibilitySave = useCallback(async ({ chapterId, courseIds, batchIds }) => {
    const note = visibilityNote;
    if (!note) return;
    const chapter = chapterById.get(String(chapterId));
    setVisibilitySaving(true);
    try {
      if (isDemo) {
        // Backend unreachable — apply the change to the local demo rows.
        demoRowsRef.current = demoRowsRef.current.map((n) => (n.id === note.id ? {
          ...n,
          chapterId,
          chapterTitle: chapter?.title || n.chapterTitle,
          subject: chapter?.subject || n.subject,
          courses: courseIds.map((id) => ({ id, title: courseById.get(id)?.title || id })),
          batches: batchIds.map((id) => ({ id, name: batchById.get(id)?.name || id })),
        } : n));
        showToast('warning', 'Demo mode', 'Backend unreachable — the visibility change was applied locally.');
      } else {
        await updateClassNoteVisibility({ id: note.id, chapterId, courseIds, batchIds });
        showToast('success', 'Visibility updated', `“${note.displayName}” now sits under ${chapter?.title || 'the selected chapter'}.`);
      }
      setVisibilityNote(null);
      loadNotes();
    } catch (err) {
      showToast('error', 'Update failed', apiErrorMessage(err, 'Could not update the visibility.'));
    } finally {
      setVisibilitySaving(false);
    }
  }, [visibilityNote, isDemo, chapterById, courseById, batchById, loadNotes, showToast]);

  const handleToggleHidden = useCallback(async (note) => {
    setOpenKebabId(null);
    const hidden = !note.hidden;
    try {
      if (isDemo) {
        demoRowsRef.current = demoRowsRef.current.map((n) => (n.id === note.id ? { ...n, hidden } : n));
      } else {
        await setClassNoteHidden(note.id, hidden);
      }
      showToast('success', hidden ? 'Note hidden' : 'Note visible',
        hidden ? `“${note.displayName}” is hidden from students.` : `“${note.displayName}” is visible to students again.`);
      loadNotes();
    } catch (err) {
      showToast('error', 'Update failed', apiErrorMessage(err, 'Could not change the note.'));
    }
  }, [isDemo, loadNotes, showToast]);

  const handleDelete = useCallback(async (note) => {
    setOpenKebabId(null);
    if (!window.confirm(`Delete “${note.displayName}”? Students will no longer see it.`)) return;
    try {
      if (isDemo) {
        demoRowsRef.current = demoRowsRef.current.filter((n) => n.id !== note.id);
      } else {
        await deleteClassNote(note.id);
      }
      showToast('success', 'Note deleted', `“${note.displayName}” was deleted.`);
      loadNotes();
    } catch (err) {
      showToast('error', 'Delete failed', apiErrorMessage(err, 'Could not delete the note.'));
    }
  }, [isDemo, loadNotes, showToast]);

  const copyLink = useCallback((note) => {
    if (!note.fileUrl || note.fileUrl === '#') return;
    navigator.clipboard?.writeText(note.fileUrl)
      .then(() => showToast('success', 'Link copied', 'The CDN link is on your clipboard.'))
      .catch(() => showToast('error', 'Copy failed', 'Could not copy the link.'));
  }, [showToast]);

  // Grouped options for the chapter filter (and flat groups for the form select).
  const chapterGroups = useMemo(() => {
    const groups = [];
    const idx = new Map();
    chapters.forEach((c) => {
      if (!idx.has(c.group)) {
        idx.set(c.group, { group: c.group, options: [] });
        groups.push(idx.get(c.group));
      }
      idx.get(c.group).options.push({ value: String(c.id), label: c.label });
    });
    return groups;
  }, [chapters]);

  const chapterFilterOptions = useMemo(
    () => [{ value: '', label: 'All Chapters' }, ...chapterGroups],
    [chapterGroups]
  );
  const courseFilterOptions = useMemo(
    () => [{ value: '', label: 'All Courses' }, ...courses.map((c) => ({ value: String(c.id), label: c.title }))],
    [courses]
  );
  const batchFilterOptions = useMemo(
    () => [{ value: '', label: 'All Batches' }, ...batches.map((b) => ({ value: String(b.id), label: b.name }))],
    [batches]
  );

  const hasFilters = Boolean(searchQuery || filterChapter || filterCourse || filterBatch || filterHidden);
  const clearAllFilters = useCallback(() => {
    setSearchQuery('');
    setFilterChapter('');
    setFilterCourse('');
    setFilterBatch('');
    setFilterHidden('');
    setPage(1);
  }, []);

  const start = total === 0 ? 0 : (page - 1) * pageSize;
  const tone = file ? sizeTone(file.size) : null;
  const preparing = compression?.status === 'busy' || compression?.watermark === 'busy' || checksumBusy;
  const selectedChapter = formChapterId ? chapterById.get(String(formChapterId)) : null;
  // Step 2 opens once step 1 has a PDF ready to upload: processed, within the
  // size limit and not a duplicate.
  const pdfReady = !!file && !!checksum && !preparing && !duplicateOf;
  const detailsLocked = uploading || !pdfReady;
  const courseNames = formCourseIds.map((id) => courseById.get(String(id))?.title || id);
  const batchNames = formBatchIds.map((id) => batchById.get(String(id))?.name || id);
  const listNames = (names, max = 2) => (names.length <= max ? names.join(', ') : `${names.slice(0, max).join(', ')} +${names.length - max} more`);
  let busyLabel = '';
  if (compression?.status === 'busy') busyLabel = compression.total ? `Compressing… image ${compression.done} of ${compression.total}` : 'Compressing…';
  else if (compression?.watermark === 'busy') busyLabel = 'Adding the watermark…';
  else if (checksumBusy) busyLabel = 'Checking it isn’t uploaded already…';
  // "Final file" ring: the upload's size as a share of the original. While
  // compressing it follows the running estimate down from 100%.
  let finalSize = original?.size || 0;
  if (compression?.status === 'busy') finalSize = compression.estimate ?? finalSize;
  else if (file) finalSize = file.size;
  else if (compression?.tooLarge) finalSize = compression.tooLarge.size;
  else if (compression?.status === 'done') finalSize = Math.min(compression.result.size, finalSize);
  const finalShare = original?.size ? Math.min(1, finalSize / original.size) : 1;
  const meterTone = finalSize <= IDEAL_PDF_BYTES ? 'ok' : finalSize <= MAX_PDF_BYTES ? 'warn' : 'error';
  const finalTone = preparing ? 'busy'
    : compression?.blocked || compression?.tooLarge || duplicateOf ? 'error'
      : tone === 'heavy' ? 'warn' : 'ok';
  const levelOptions = [...COMPRESSION_LEVELS, { id: 'none', label: 'None', hint: 'Upload the original as it is' }];

  return (
    <section className="class-notes-page data-table-page">
      <ToastRegion toasts={toasts} onDismiss={(id) => setToasts((cur) => cur.filter((t) => t.id !== id))} />

      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="fa fa-file-pdf-o" /></span>
          <div>
            <h2>Class Notes</h2>
            <p>Chapter-wise PDF notes, shown under Resources in the app.</p>
          </div>
        </div>
      </div>

      {isDemo ? <div className="courses-demo-banner">Showing demo class notes because the class-notes APIs are currently unreachable.</div> : null}

      <Can permission={PERMS.CLASS_NOTES_EDIT}>
        <div className="cn-upload-card">
          <div className="cn-upload-head">
            <h3>Upload a class note</h3>
          </div>

          <div className="cn-upload-grid">
            {/* ── Step 1: the PDF ─────────────────────────────────────── */}
            <div
              className={`cn-step cn-step-file${dragOver ? ' is-dragover' : ''}`}
              onDragOver={(e) => { e.preventDefault(); if (!uploading) setDragOver(true); }}
              onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDragOver(false); }}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                if (!uploading) acceptFile(e.dataTransfer.files?.[0]);
              }}
            >
              <div className="cn-step-title"><span className="cn-step-num">1</span> PDF</div>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/pdf,.pdf"
                style={{ display: 'none' }}
                onChange={(e) => { acceptFile(e.target.files?.[0]); e.target.value = ''; }}
              />
              {!original ? (
                <div
                  className={`cn-dropzone${dragOver ? ' is-dragover' : ''}`}
                  role="button"
                  tabIndex={0}
                  onClick={() => !uploading && fileInputRef.current?.click()}
                  onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && !uploading) { e.preventDefault(); fileInputRef.current?.click(); } }}
                >
                  <Icon className="ti ti-cloud-up" />
                  <h4>Drop a PDF here or click to browse</h4>
                  <p>PDF, up to 100 MB</p>
                </div>
              ) : (
                <div className="cn-file-panel">
                  <div className="cn-file-row">
                    <Icon className="fa fa-file-pdf-o" />
                    <div className="cn-file-row-text">
                      <span className="cn-file-name" title={original.name}>{original.name}</span>
                      <span className="cn-file-sub">Original · {formatBytes(original.size)}{pageCount ? ` · ${pageCount} page${pageCount === 1 ? '' : 's'}` : ''}</span>
                    </div>
                    <button type="button" className="cn-link-btn" onClick={() => fileInputRef.current?.click()} disabled={uploading}>Replace</button>
                    <button type="button" className="cn-file-remove" onClick={clearFile} disabled={uploading} title="Remove file" aria-label="Remove file">
                      <Icon className="ti ti-close" />
                    </button>
                  </div>

                  <div className="cn-options-row">
                    <div className="cn-option">
                      <span className="cn-option-label" id="cn-compression-label">Compression</span>
                      <div className="cn-segmented" role="radiogroup" aria-labelledby="cn-compression-label">
                        {levelOptions.map((l) => (
                          <button
                            key={l.id}
                            type="button"
                            role="radio"
                            aria-checked={compressionLevel === l.id}
                            className={`cn-segment${compressionLevel === l.id ? ' is-active' : ''}`}
                            onClick={() => changeCompressionLevel(l.id)}
                            disabled={uploading || preparing}
                            title={l.hint}
                          >
                            {l.label.replace(' compression', '')}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="cn-option">
                      <span className="cn-option-label" id="cn-watermark-label">Watermark</span>
                      <div className="cn-segmented" role="radiogroup" aria-labelledby="cn-watermark-label" title="A faint Crispr Learning logo and name on every page">
                        {[{ value: false, label: 'No' }, { value: true, label: 'Yes' }].map((o) => (
                          <button
                            key={o.label}
                            type="button"
                            role="radio"
                            aria-checked={addWatermark === o.value}
                            className={`cn-segment${addWatermark === o.value ? ' is-active' : ''}`}
                            onClick={() => { if (addWatermark !== o.value) changeWatermark(o.value); }}
                            disabled={uploading || preparing}
                          >
                            {o.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="cn-option">
                    <span className="cn-option-label">Final file</span>
                    <div className={`cn-final is-${finalTone}`} role={preparing ? 'status' : undefined}>
                      <svg className="cn-ring" viewBox="0 0 48 48" aria-hidden="true">
                        <circle className="cn-ring-track" cx="24" cy="24" r={RING_R} />
                        <circle
                          className="cn-ring-fill"
                          cx="24"
                          cy="24"
                          r={RING_R}
                          strokeDasharray={RING_C}
                          strokeDashoffset={RING_C * (1 - finalShare)}
                          transform="rotate(-90 24 24)"
                        />
                        <text x="24" y="24" className="cn-ring-text">{Math.round(finalShare * 100)}%</text>
                      </svg>
                      <div className="cn-final-text">
                        <span className="cn-final-size">
                          {formatBytes(finalSize)}
                          {compression?.watermark === 'done' && !preparing ? (
                            <span className="cn-final-mark" title="Watermarked: a faint Crispr Learning logo and name on every page">
                              <Icon className="ti ti-check" />
                            </span>
                          ) : null}
                        </span>
                        <span className="cn-final-sub">
                          {preparing ? busyLabel
                            : compression?.blocked ? compression.blocked
                              : compression?.tooLarge ? `Over the 15 MB limit — ${compression.tooLarge.advice}.`
                                : duplicateOf ? `Already uploaded as “${duplicateOf.displayName}”${duplicateOf.chapterTitle ? ` in ${duplicateOf.chapterTitle}` : ''}.`
                                  : finalSize <= IDEAL_PDF_BYTES ? 'Ideal size'
                                    : 'Above the 5 MB ideal — try a stronger level'}
                        </span>
                      </div>
                    </div>
                    {/* Where the size sits against the 5 MB ideal and the 15 MB limit; the
                        marker moves left as compression runs. */}
                    <div className="cn-meter" aria-hidden="true">
                      <div className="cn-meter-track">
                        <span className="cn-meter-zone is-ideal" style={{ width: meterPos(IDEAL_PDF_BYTES) }} />
                        <span className="cn-meter-zone is-ok" style={{ width: `calc(${meterPos(MAX_PDF_BYTES)} - ${meterPos(IDEAL_PDF_BYTES)})` }} />
                        <span className="cn-meter-zone is-over" />
                        {finalSize < original.size ? <span className="cn-meter-marker is-start" style={{ left: meterPos(original.size) }} title={`Original ${formatBytes(original.size)}`} /> : null}
                        <span className={`cn-meter-marker is-now is-${meterTone}`} style={{ left: meterPos(finalSize) }} />
                      </div>
                      <div className="cn-meter-scale">
                        <span style={{ left: meterPos(IDEAL_PDF_BYTES) }}>5 MB ideal</span>
                        <span style={{ left: meterPos(MAX_PDF_BYTES) }}>15 MB max</span>
                      </div>
                    </div>
                  </div>

                  <div className="cn-preview-row">
                    <button type="button" className="cn-preview-btn" onClick={() => openPreview(file)} disabled={!file || preparing}>
                      <Icon className="ti ti-eye" /> Preview what students get
                    </button>
                    {file && file !== original ? (
                      <button type="button" className="cn-link-btn" onClick={() => openPreview(original)}>
                        <Icon className="ti ti-new-window" /> Open original
                      </button>
                    ) : null}
                  </div>
                </div>
              )}
            </div>

            {/* ── Step 2: where it goes ───────────────────────────────── */}
            <div className={`cn-step${pdfReady ? '' : ' is-locked'}`} aria-disabled={!pdfReady}>
              <div className="cn-step-title"><span className="cn-step-num">2</span> Details</div>
              <div className="cn-field">
                <label htmlFor="cn-title-input">Title <span className="cn-required">*</span></label>
                <input
                  id="cn-title-input"
                  type="text"
                  className="cn-title-input"
                  value={title}
                  maxLength={120}
                  placeholder={original ? 'Title shown to students' : 'Filled in from the file name'}
                  onChange={(e) => setTitle(sanitizeTitle(e.target.value.replace(/\s+/g, '_')))}
                  disabled={detailsLocked}
                />
              </div>
              <div className="cn-field">
                <label htmlFor="cn-chapter-picker">Chapter <span className="cn-required">*</span></label>
                <ChapterPicker id="cn-chapter-picker" chapters={chapters} value={formChapterId} onChange={setFormChapterId} disabled={detailsLocked} />
              </div>
              <div className="cn-field">
                <label>Courses <span className="cn-required">*</span></label>
                <MultiSelectDropdown
                  value={formCourseIds}
                  onChange={setFormCourseIds}
                  options={courses.map((c) => String(c.id))}
                  getLabel={(id) => courseById.get(String(id))?.title || id}
                  allLabel="Select courses…"
                  plural="courses"
                  searchPlaceholder="Search courses…"
                  disabled={detailsLocked}
                  buttonClassName={formCourseIds.length ? '' : 'is-placeholder'}
                />
                <SelectedChips
                  ids={formCourseIds}
                  getLabel={(id) => courseById.get(String(id))?.title || id}
                  onRemove={(id) => setFormCourseIds((cur) => cur.filter((x) => x !== id))}
                  chipClassName="cn-course-chip"
                  disabled={detailsLocked}
                />
              </div>
              <div className="cn-field">
                <label>Visible to batches</label>
                <MultiSelectDropdown
                  value={formBatchIds}
                  onChange={setFormBatchIds}
                  options={batches.map((b) => String(b.id))}
                  getLabel={(id) => batchById.get(String(id))?.name || id}
                  allLabel="All batches"
                  plural="batches"
                  searchPlaceholder="Search batches…"
                  disabled={detailsLocked}
                  buttonClassName={formBatchIds.length ? '' : 'is-placeholder'}
                />
                <SelectedChips
                  ids={formBatchIds}
                  getLabel={(id) => batchById.get(String(id))?.name || id}
                  onRemove={(id) => setFormBatchIds((cur) => cur.filter((x) => x !== id))}
                  disabled={detailsLocked}
                />
              </div>
            </div>
          </div>

          {/* ── Footer: upload progress, or a summary once everything is set ── */}
          <div className="cn-upload-footer">
            {uploading ? (
              <div className="cn-progress" role="status">
                <div className="cn-progress-bar">
                  <div className={`cn-progress-fill${uploadPhase === 'saving' ? ' is-indeterminate' : ''}`} style={uploadPhase === 'saving' ? undefined : { width: `${progress}%` }} />
                </div>
                <span>{uploadPhase === 'saving' ? 'Saving details…' : progress > 0 ? `Uploading… ${progress}%` : 'Uploading…'}</span>
              </div>
            ) : !canSubmit ? (
              <span />
            ) : (
              <span className="cn-footer-summary">
                <Icon className="ti ti-check" />
                <span>
                  <strong>{title}</strong> goes to <strong>Ch {selectedChapter?.chapterNumber} — {selectedChapter?.title}</strong>
                  {' '}in {listNames(courseNames)}, visible to {formBatchIds.length ? listNames(batchNames) : 'all batches'}.
                </span>
              </span>
            )}
            <button type="button" className="cn-upload-btn" disabled={!canSubmit} onClick={handleUpload}>
              <Icon className="ti ti-upload" /> {uploading ? 'Uploading…' : 'Upload class note'}
            </button>
          </div>
        </div>
      </Can>

      <div className="filter-bar cn-filter-bar">
        <div className="search-wrapper">
          <Icon className={`ti ${searchQuery ? 'ti-close' : 'ti-search'}`} onClick={() => setSearchQuery('')} />
          <input
            type="text"
            className="search-input"
            placeholder="Search by file name, chapter, or subject..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>
        <FilterDropdown label="All Chapters" value={filterChapter} options={chapterFilterOptions} maxHeight="300px" onChange={setFilterChapter} />
        <FilterDropdown label="All Courses" value={filterCourse} options={courseFilterOptions} maxHeight="280px" onChange={setFilterCourse} />
        <FilterDropdown label="All Batches" value={filterBatch} options={batchFilterOptions} maxHeight="280px" onChange={setFilterBatch} />
        <FilterDropdown label="Visible notes" value={filterHidden} options={HIDDEN_FILTER_OPTIONS} onChange={setFilterHidden} />
        {hasFilters ? (
          <button type="button" className="payments-clear-btn" onClick={clearAllFilters}><Icon className="ti ti-close" /> Clear</button>
        ) : null}
      </div>

      {(isLoading || notes.length > 0) ? (
        <div className="students-table-container">
          <table className={`students-table ${isLoading ? 'thead-loading' : ''}`}>
            <thead>
              <tr>
                <th>File</th>
                <th>Chapter</th>
                <th>Courses</th>
                <th>Visible to</th>
                <th>Size</th>
                <th>Checksum</th>
                <th>Uploaded</th>
                <th className="actions-column">Actions</th>
              </tr>
            </thead>
            {isLoading ? (
              <tbody>
                {Array.from({ length: 5 }).map((_, i) => (
                  <tr key={`skel-${i}`}>
                    <td><div className="orders-skeleton long"><div className="orders-skeleton-shimmer" /></div></td>
                    <td><div className="orders-skeleton medium"><div className="orders-skeleton-shimmer" /></div></td>
                    <td><div className="orders-skeleton medium"><div className="orders-skeleton-shimmer" /></div></td>
                    <td><div className="orders-skeleton medium"><div className="orders-skeleton-shimmer" /></div></td>
                    <td><div className="orders-skeleton short"><div className="orders-skeleton-shimmer" /></div></td>
                    <td><div className="orders-skeleton medium"><div className="orders-skeleton-shimmer" /></div></td>
                    <td><div className="orders-skeleton short"><div className="orders-skeleton-shimmer" /></div></td>
                    <td />
                  </tr>
                ))}
              </tbody>
            ) : (
              <tbody>
                {notes.map((n) => {
                  const chapter = chapterById.get(String(n.chapterId));
                  const chapterTitle = n.chapterTitle || chapter?.title || `Chapter #${n.chapterId}`;
                  const subject = n.subject || chapter?.subject || '';
                  return (
                    <tr key={n.id}>
                      <td>
                        <div className="cn-cell-file">
                          <Icon className="fa fa-file-pdf-o" />
                          <div>
                            <span className="cn-cell-file-name" title={n.fileName}>{n.displayName}</span>
                            {n.hidden ? <div className="profile-subtext"><Icon className="ti ti-eye" /> Hidden from students</div> : null}
                          </div>
                        </div>
                      </td>
                      <td>
                        <span>{chapterTitle}</span>
                        {subject ? <div className="profile-subtext">{subject}{chapter?.segment ? ` · ${chapter.segment}` : ''}</div> : null}
                      </td>
                      <td>
                        {(n.courses || []).length === 0 ? (
                          <span className="profile-subtext">—</span>
                        ) : (
                          <div className="cn-batch-chips">
                            {n.courses.map((c) => (
                              <span key={c.id} className="cn-batch-chip cn-course-chip" title={c.title || courseById.get(String(c.id))?.title}>
                                {c.title || courseById.get(String(c.id))?.title || c.id}
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                      <td>
                        {n.batches.length === 0 ? (
                          <span className="profile-subtext">All batches</span>
                        ) : (
                          <div className="cn-batch-chips">
                            {n.batches.map((b) => (
                              <span key={b.id} className="cn-batch-chip" title={b.name || batchById.get(String(b.id))?.name}>
                                {b.name || batchById.get(String(b.id))?.name || b.id}
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                      <td><span className={`cn-size is-${sizeTone(n.fileSize)}`}>{formatBytes(n.fileSize)}</span></td>
                      <td>
                        {n.checksumSha256 ? (
                          <span className="cn-checksum" title={n.checksumSha256}>{n.checksumSha256.slice(0, 10)}…</span>
                        ) : <span className="profile-subtext">—</span>}
                      </td>
                      <td><div className="info-cell"><Icon className="ti ti-calendar" /> {fmtDate(n.uploadedOn)}</div></td>
                      <td className="actions-column">
                        <div className="cn-row-actions">
                          <a
                            className={`cn-icon-btn ${!n.fileUrl || n.fileUrl === '#' ? 'is-disabled' : ''}`}
                            href={n.fileUrl && n.fileUrl !== '#' ? n.fileUrl : undefined}
                            target="_blank"
                            rel="noreferrer"
                            title="Open PDF"
                          >
                            <Icon className="ti ti-new-window" />
                          </a>
                          <button type="button" className="cn-icon-btn" onClick={() => copyLink(n)} title="Copy CDN link" disabled={!n.fileUrl || n.fileUrl === '#'}>
                            <Icon className="ti ti-link" />
                          </button>
                          {canEdit ? (
                            <div className="kebab-menu-container" onClick={(e) => e.stopPropagation()}>
                              <button
                                type="button"
                                className="kebab-button"
                                onClick={() => setOpenKebabId((cur) => (cur === n.id ? null : n.id))}
                              >
                                <Icon className="ti ti-more-alt" />
                              </button>
                              <div className={`kebab-dropdown ${openKebabId === n.id ? 'active' : ''}`}>
                                <button
                                  type="button"
                                  className="kebab-dropdown-item"
                                  onClick={() => { setVisibilityNote(n); setOpenKebabId(null); }}
                                >
                                  <Icon className="ti ti-eye" /> Visibility
                                </button>
                                <button type="button" className="kebab-dropdown-item" onClick={() => handleToggleHidden(n)}>
                                  <Icon className={`ti ${n.hidden ? 'ti-eye' : 'ti-na'}`} /> {n.hidden ? 'Show to students' : 'Hide from students'}
                                </button>
                                <button type="button" className="kebab-dropdown-item" onClick={() => handleDelete(n)}>
                                  <Icon className="ti ti-trash" /> Delete
                                </button>
                              </div>
                            </div>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            )}
          </table>

          {!isLoading && total > 0 && (
            <div className="pagination-container">
              <div className="pagination-info">
                <span>Showing {start + 1} to {Math.min(start + pageSize, total)} of {total} entries</span>
                <select className="page-size-select" value={pageSize} onChange={(e) => { setPageSize(Number(e.target.value)); setPage(1); }}>
                  {[10, 20, 50, 100].map((s) => <option key={s} value={s}>Show {s}</option>)}
                </select>
              </div>
              <div className="pagination-controls">
                <button type="button" className="pagination-btn" disabled={page === 1} onClick={() => setPage((c) => Math.max(1, c - 1))}><Icon className="ti ti-angle-left" /> Previous</button>
                {getPageNumbers(page, totalPages).map((n, i) => (
                  n === '...'
                    ? <span key={`el-${i}`} className="pagination-ellipsis">…</span>
                    : <button key={n} type="button" className={`pagination-btn ${page === n ? 'active' : ''}`} onClick={() => setPage(n)}>{n}</button>
                ))}
                <button type="button" className="pagination-btn" disabled={page >= totalPages} onClick={() => setPage((c) => Math.min(totalPages, c + 1))}>Next <Icon className="ti ti-angle-right" /></button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="empty-state">
          <Icon className="fa fa-file-pdf-o" />
          <h4>No Class Notes Found</h4>
          {hasFilters ? (
            <p>No class notes match your search or filters. <button type="button" onClick={clearAllFilters}>Clear all filters</button> to see every note.</p>
          ) : (
            <p>No class notes have been uploaded yet. Pick a chapter and upload the first PDF above.</p>
          )}
        </div>
      )}

      {visibilityNote ? (
        <VisibilityModal
          note={visibilityNote}
          chapterGroups={chapterGroups}
          courses={courses}
          courseById={courseById}
          batches={batches}
          batchById={batchById}
          saving={visibilitySaving}
          onClose={() => !visibilitySaving && setVisibilityNote(null)}
          onSave={handleVisibilitySave}
        />
      ) : null}
    </section>
  );
}
