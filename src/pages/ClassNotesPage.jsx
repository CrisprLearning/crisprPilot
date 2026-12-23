import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import FilterDropdown from '../components/FilterDropdown';
import MultiSelectDropdown from '../components/MultiSelectDropdown';
import useDebouncedValue from '../hooks/useDebouncedValue';
import { Can, usePermission } from '../lib/userStore';
import { PERMS } from '../lib/permissions';
import { apiError, apiErrorMessage } from '../lib/api';
import {
  IDEAL_SIZE_TIERS,
  MAX_PDF_BYTES,
  MAX_TITLE_LENGTH,
  TITLE_HINT,
  courseLabel,
  defaultTitleFromFileName,
  deleteClassNote,
  eligibleCourses,
  findClassNoteByChecksum,
  formatBytes,
  journeyOf,
  journeysOf,
  listClassNoteBatches,
  listClassNoteSyllabi,
  listClassNotes,
  saveClassNoteMetadata,
  setClassNoteHidden,
  sha256Hex,
  suggestTitle,
  syllabusLabel,
  titleProblem,
  updateClassNote,
  uploadClassNotePdf,
} from '../lib/classNotesApi';
import Icon from '../components/Icon';
import PdfPrepPanel, { usePdfPrep } from '../components/PdfPrepPanel';
import { confirmDialog } from '../components/DialogHost';
import Select from '../components/Select';
import { formatInstitute } from '../lib/instituteTime';
import { useToast } from '../lib/toast';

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

const HIDDEN_FILTER_OPTIONS = [
  { value: '', label: 'Visible notes' },
  { value: 'all', label: 'Include hidden' },
];

function fmtDate(epochSeconds) {
  if (!epochSeconds) return '—';
  return formatInstitute(epochSeconds, { day: '2-digit', month: 'short', year: 'numeric' }) || '—';
}

// Size tone against the guidance tiers: fine up to the 20–25-page ideal
// (5 MB), "heavy" up to the 15 MB ceiling, blocked above it.
function sizeTone(bytes) {
  if (bytes > MAX_PDF_BYTES) return 'blocked';
  if (bytes > IDEAL_SIZE_TIERS[IDEAL_SIZE_TIERS.length - 1].bytes) return 'heavy';
  return 'ok';
}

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

// Searchable chapter picker: type a chapter number, title or subject. A
// syllabus has a hundred chapters or more, which a plain <select> makes hard
// to find. `chapters` are those of the chosen syllabus, from the API.
function ChapterPicker({ chapters, value, onChange, disabled = false, id, placeholder = 'Search for the chapter…' }) {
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
          <span className="cn-chapter-trigger-text">{placeholder}</span>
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

// The title field of the upload drawer and of the edit dialog. Nothing is
// rewritten while typing: what is not allowed is named under the field, with
// a button that applies the nearest allowed title when staff want it.
function TitleField({ id, value, onChange, disabled = false, placeholder, showProblem = true }) {
  const problem = titleProblem(value);
  const suggestion = problem && value.trim() ? suggestTitle(value) : '';
  const canSuggest = !!suggestion && suggestion !== value && !titleProblem(suggestion);
  return (
    <div className="cn-field">
      <label htmlFor={id}>Title <span className="cn-required">*</span></label>
      <input
        id={id}
        type="text"
        className={`cn-title-input${problem && showProblem ? ' is-invalid' : ''}`}
        value={value}
        maxLength={MAX_TITLE_LENGTH}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        aria-invalid={problem && showProblem ? 'true' : undefined}
        aria-describedby={`${id}-help`}
      />
      <span id={`${id}-help`} className={problem && showProblem ? 'cn-field-error' : 'cn-field-hint'} role={problem && showProblem ? 'alert' : undefined}>
        {problem && showProblem ? problem : TITLE_HINT}
        {canSuggest && showProblem ? (
          <>
            {' '}
            <button type="button" className="cn-link-btn" onClick={() => onChange(suggestion)} disabled={disabled}>
              Use “{suggestion}” instead
            </button>
          </>
        ) : null}
      </span>
    </div>
  );
}

// Where a note sits: prep journey, then a syllabus of that journey, then a
// chapter of that syllabus, then the courses that hold the chapter and the
// batches that may see it. Shared by the upload drawer and the edit dialog.
//
// `value` is { journey, syllabusId, chapterId, courseIds, batchIds }. A
// choice higher up clears what no longer fits below it, so the chapter on
// screen is always a chapter of the syllabus on screen.
const EMPTY_PLACEMENT = { journey: '', syllabusId: '', chapterId: '', courseIds: [], batchIds: [] };

function placementCourses(syllabi, placement) {
  return eligibleCourses(syllabi, placement.syllabusId, placement.chapterId);
}

function PlacementFields({ idPrefix, syllabi, syllabiState, onRetrySyllabi, value, onChange, batches, batchById, disabled = false }) {
  const journeys = useMemo(() => journeysOf(syllabi), [syllabi]);
  const journey = journeys.find((j) => j.type === value.journey) || null;
  const syllabus = journey?.syllabi.find((s) => s.id === value.syllabusId) || null;
  const courses = useMemo(() => placementCourses(syllabi, value), [syllabi, value]);
  const courseById = useMemo(() => new Map(courses.map((c) => [c.id, c])), [courses]);
  const otherSyllabusCourses = syllabus ? courses.filter((c) => c.syllabusId !== syllabus.id).length : 0;

  const pickJourney = (type) => {
    const next = journeys.find((j) => j.type === type) || null;
    // A journey with one syllabus needs no second choice.
    const only = next && next.syllabi.length === 1 ? next.syllabi[0].id : '';
    onChange({ ...value, journey: type, syllabusId: only, chapterId: '', courseIds: [] });
  };
  const pickSyllabus = (syllabusId) => onChange({ ...value, syllabusId, chapterId: '', courseIds: [] });
  const pickChapter = (chapterId) => {
    const allowed = new Set(eligibleCourses(syllabi, value.syllabusId, chapterId).map((c) => c.id));
    onChange({ ...value, chapterId, courseIds: value.courseIds.filter((id) => allowed.has(id)) });
  };

  if (syllabiState.error) {
    return (
      <div className="cn-field" role="alert">
        <span className="cn-field-error">The prep journeys and syllabuses could not be loaded: {syllabiState.error}</span>
        <button type="button" className="legacy-btn legacy-btn-default" onClick={onRetrySyllabi} style={{ alignSelf: 'flex-start' }}>
          <Icon className="ti ti-reload" /> Try Again
        </button>
      </div>
    );
  }

  return (
    <>
      <div className="cn-field">
        <label htmlFor={`${idPrefix}-journey`}>Prep journey <span className="cn-required">*</span></label>
        <Select id={`${idPrefix}-journey`} className="cn-select" value={value.journey} onChange={(e) => pickJourney(e.target.value)} disabled={disabled || syllabiState.loading}>
          <option value="">{syllabiState.loading ? 'Loading…' : 'Select the prep journey…'}</option>
          {journeys.map((j) => <option key={j.type} value={j.type}>{j.label}</option>)}
        </Select>
        {!syllabiState.loading && journeys.length === 0 ? (
          <span className="cn-field-error">No syllabus has been created yet. Create one under Syllabus first.</span>
        ) : null}
      </div>
      {journey && journey.syllabi.length > 1 ? (
        <div className="cn-field">
          <label htmlFor={`${idPrefix}-syllabus`}>Syllabus <span className="cn-required">*</span></label>
          <Select id={`${idPrefix}-syllabus`} className="cn-select" value={value.syllabusId} onChange={(e) => pickSyllabus(e.target.value)} disabled={disabled}>
            <option value="">Select the syllabus…</option>
            {journey.syllabi.map((s) => (
              <option key={s.id} value={s.id}>{syllabusLabel(s)} · {s.chapters.length} chapters, {s.courses.length} {s.courses.length === 1 ? 'course' : 'courses'}</option>
            ))}
          </Select>
          <span className="cn-field-hint">{journey.label} has {journey.syllabi.length} syllabuses. The chapters below are those of the one you pick.</span>
        </div>
      ) : null}
      <div className="cn-field">
        <label htmlFor={`${idPrefix}-chapter`}>Chapter <span className="cn-required">*</span></label>
        <ChapterPicker
          id={`${idPrefix}-chapter`}
          chapters={syllabus?.chapters || []}
          value={value.chapterId}
          onChange={pickChapter}
          disabled={disabled || !syllabus}
          placeholder={!journey ? 'Pick the prep journey first' : !syllabus ? 'Pick the syllabus first' : 'Search for the chapter…'}
        />
        {syllabus ? (
          <span className="cn-field-hint">
            {syllabus.chapters.length === 0
              ? `${syllabusLabel(syllabus)} has no chapters yet.`
              : `Chapters of ${syllabusLabel(syllabus)}.`}
          </span>
        ) : null}
      </div>
      <div className="cn-field">
        <label>Courses <span className="cn-required">*</span></label>
        <MultiSelectDropdown
          value={value.courseIds}
          onChange={(courseIds) => onChange({ ...value, courseIds })}
          options={courses.map((c) => c.id)}
          getLabel={(id) => courseLabel(courseById.get(String(id))) || id}
          allLabel={!syllabus ? 'Pick the syllabus first' : 'Select courses…'}
          plural="courses"
          searchPlaceholder="Search courses by name or code…"
          disabled={disabled || !syllabus}
          buttonClassName={value.courseIds.length ? '' : 'is-placeholder'}
        />
        <SelectedChips
          ids={value.courseIds}
          getLabel={(id) => courseLabel(courseById.get(String(id))) || id}
          onRemove={(id) => onChange({ ...value, courseIds: value.courseIds.filter((x) => x !== id) })}
          chipClassName="cn-course-chip"
          disabled={disabled}
        />
        {syllabus ? (
          <span className="cn-field-hint">
            {courses.length === 0
              ? 'No active course is built on this syllabus yet.'
              : otherSyllabusCourses > 0
                ? `Courses built on this syllabus, and ${otherSyllabusCourses} on another ${journey.label} syllabus that has this same chapter.`
                : 'Courses built on this syllabus. A course with no code yet is marked Draft.'}
          </span>
        ) : null}
      </div>
      <div className="cn-field">
        <label>Visible to batches</label>
        <MultiSelectDropdown
          value={value.batchIds}
          onChange={(batchIds) => onChange({ ...value, batchIds })}
          options={batches.map((b) => String(b.id))}
          getLabel={(id) => batchById.get(String(id))?.name || id}
          allLabel="All batches"
          plural="batches"
          searchPlaceholder="Search batches…"
          disabled={disabled}
          buttonClassName={value.batchIds.length ? '' : 'is-placeholder'}
        />
        <SelectedChips
          ids={value.batchIds}
          getLabel={(id) => batchById.get(String(id))?.name || id}
          onRemove={(id) => onChange({ ...value, batchIds: value.batchIds.filter((x) => x !== id) })}
          disabled={disabled}
        />
      </div>
    </>
  );
}

// Whether every required part of a placement is chosen.
const placementReady = (p) => !!p.journey && !!p.syllabusId && !!p.chapterId && p.courseIds.length > 0;

/**
 * Edit an already-uploaded note: its title, and where it sits (prep journey,
 * syllabus, chapter, the courses it is published under and the batches it is
 * visible to). The file itself is immutable: re-upload to replace the PDF.
 */
function EditNoteModal({ note, syllabi, syllabiState, onRetrySyllabi, batches, batchById, saving, onClose, onSave }) {
  const [title, setTitle] = useState(note.displayName || '');
  // Filled in once the syllabuses are here: the note's own syllabus, its
  // chapter if that syllabus still has it, and its courses that can still
  // take the note.
  const [placement, setPlacement] = useState(null);
  const [dropped, setDropped] = useState([]);
  useEffect(() => {
    if (placement || syllabiState.loading || syllabiState.error) return;
    const syllabus = syllabi.find((s) => s.id === String(note.syllabusId)) || null;
    const chapterId = syllabus?.chapters.some((c) => String(c.id) === String(note.chapterId)) ? String(note.chapterId) : '';
    const allowed = new Set(eligibleCourses(syllabi, syllabus?.id, chapterId).map((c) => c.id));
    const mine = (note.courses || []).map((c) => String(c.id));
    setDropped((note.courses || []).filter((c) => !allowed.has(String(c.id))));
    setPlacement({
      journey: journeyOf(syllabus),
      syllabusId: syllabus?.id || '',
      chapterId,
      courseIds: mine.filter((id) => allowed.has(id)),
      batchIds: (note.batches || []).map((b) => String(b.id)),
    });
  }, [placement, syllabi, syllabiState.loading, syllabiState.error, note]);

  const value = placement || EMPTY_PLACEMENT;
  const problem = titleProblem(title);
  const canSave = !!placement && placementReady(value) && !problem && !saving;

  return (
    <div className="crispr-modal-backdrop active" role="presentation" onClick={onClose}>
      <div className="crispr-modal-dialog cn-visibility-dialog" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div className="crispr-modal-header">
          <h3><Icon className="ti ti-pencil" /> Edit note — {note.displayName}</h3>
          <button type="button" className="crispr-modal-close" aria-label="Close" onClick={onClose} disabled={saving}><Icon className="ti ti-close" /></button>
        </div>
        <form
          className="form-modal"
          onSubmit={(e) => {
            e.preventDefault();
            if (canSave) onSave({ displayName: title, ...value });
          }}
        >
          <div className="crispr-modal-body cn-visibility-body">
            <TitleField id="cn-edit-title" value={title} onChange={setTitle} disabled={saving} placeholder="Title shown to students" />
            {!note.syllabusId && placement ? (
              <span className="cn-field-hint">This note was uploaded before notes were kept against a prep journey. Pick its journey and chapter to save it.</span>
            ) : null}
            {note.syllabusId && placement && !value.chapterId && value.syllabusId ? (
              <span className="cn-field-error">Its chapter “{note.chapterTitle}” is no longer in this syllabus. Pick the chapter it belongs to now.</span>
            ) : null}
            <PlacementFields
              idPrefix="cn-edit"
              syllabi={syllabi}
              syllabiState={syllabiState}
              onRetrySyllabi={onRetrySyllabi}
              value={value}
              onChange={setPlacement}
              batches={batches}
              batchById={batchById}
              disabled={saving || !placement}
            />
            {dropped.length > 0 ? (
              <span className="cn-field-hint">
                No longer offered for this chapter, and left out when you save: {dropped.map((c) => courseLabel(c)).join(', ')}.
              </span>
            ) : null}
          </div>
          <div className="crispr-modal-footer">
            <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={saving}>Cancel</button>
            <button type="submit" className="legacy-btn legacy-btn-success" disabled={!canSave}>
              <Icon className="ti ti-check" /> {saving ? 'Saving…' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function ClassNotesPage() {
  const showToast = useToast();
  const { can } = usePermission();
  const canEdit = can(PERMS.CLASS_NOTES_EDIT);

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
        showToast('error', 'Could not load batches', apiErrorMessage(err, 'Could not load the batches.'));
      }
    })();
    return () => { cancelled = true; };
  }, [showToast]);
  const batchById = useMemo(() => {
    const m = new Map();
    batches.forEach((b) => m.set(String(b.id), b));
    return m;
  }, [batches]);

  // ── Prep journeys, syllabuses, chapters, courses ────────────────────
  // Live from the API: each syllabus with its journey, its chapters and the
  // courses built on it. Every picker and filter below is filled from this.
  const [syllabi, setSyllabi] = useState([]);
  const [syllabiState, setSyllabiState] = useState({ loading: true, error: '' });
  const loadSyllabi = useCallback(async () => {
    setSyllabiState({ loading: true, error: '' });
    try {
      setSyllabi(await listClassNoteSyllabi());
      setSyllabiState({ loading: false, error: '' });
    } catch (err) {
      const message = apiErrorMessage(err, 'Could not load the syllabuses.');
      setSyllabi([]);
      setSyllabiState({ loading: false, error: message });
      showToast('error', 'Could not load syllabuses', message);
    }
  }, [showToast]);
  useEffect(() => { loadSyllabi(); }, [loadSyllabi]);
  const syllabusById = useMemo(() => new Map(syllabi.map((s) => [s.id, s])), [syllabi]);
  const courses = useMemo(() => syllabi.flatMap((s) => s.courses), [syllabi]);
  const courseById = useMemo(() => new Map(courses.map((c) => [c.id, c])), [courses]);

  // ── Upload form ─────────────────────────────────────────────────────
  // Where the note goes: { journey, syllabusId, chapterId, courseIds, batchIds }.
  const [placement, setPlacement] = useState(EMPTY_PLACEMENT);
  // With a single journey that has a single syllabus there is nothing to choose.
  useEffect(() => {
    if (placement.journey || syllabi.length !== 1) return;
    setPlacement((cur) => (cur.journey ? cur : { ...cur, journey: journeyOf(syllabi[0]), syllabusId: syllabi[0].id }));
  }, [syllabi, placement.journey]);
  const [title, setTitle] = useState('');
  // One upload at a time, even for two clicks in the same tick.
  const uploadingRef = useRef(false);
  // Checksum + duplicate probe of a processed file: { file, checksum, duplicateOf }.
  const [probe, setProbe] = useState(null);
  const [uploading, setUploading] = useState(false);
  // The upload sheet (a right-side drawer). It stays mounted while closed, so a
  // half-prepared PDF survives closing and reopening it.
  const [uploadOpen, setUploadOpen] = useState(false);
  const closeUpload = useCallback(() => { if (!uploading) setUploadOpen(false); }, [uploading]);
  useEffect(() => {
    if (!uploadOpen) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') closeUpload(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [uploadOpen, closeUpload]);
  const [progress, setProgress] = useState(0);
  // 'uploading' while the PDF goes to storage, 'saving' while its details are saved.
  const [uploadPhase, setUploadPhase] = useState('uploading');

  // ── List ────────────────────────────────────────────────────────────
  const [notes, setNotes] = useState([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [searchQuery, setSearchQuery] = useState('');
  const debouncedSearch = useDebouncedValue(searchQuery, 400);
  const [filterSyllabus, setFilterSyllabus] = useState('');
  const [filterChapter, setFilterChapter] = useState('');
  const [filterCourse, setFilterCourse] = useState('');
  const [filterBatch, setFilterBatch] = useState('');
  const [filterHidden, setFilterHidden] = useState('');
  // The syllabus whose chapters the chapter filter lists: the one picked, or
  // the only one there is. A chapter id means nothing without its syllabus.
  const chapterSource = syllabusById.get(filterSyllabus) || (syllabi.length === 1 ? syllabi[0] : null);
  const chapterSourceId = chapterSource?.id || '';
  // How many notes match the search and filters but are hidden from students,
  // counted only when the list comes back empty with hidden notes left out.
  const [hiddenMatches, setHiddenMatches] = useState(0);

  // Row kebab menu + edit dialog
  const [openKebabId, setOpenKebabId] = useState(null);
  const [visibilityNote, setVisibilityNote] = useState(null);
  const [visibilitySaving, setVisibilitySaving] = useState(false);
  useEffect(() => {
    const close = () => setOpenKebabId(null);
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, []);

  // Only the newest request may fill the list.
  const loadRequestRef = useRef(0);
  const loadNotes = useCallback(async () => {
    const request = loadRequestRef.current + 1;
    loadRequestRef.current = request;
    setIsLoading(true);
    setLoadError('');
    const filters = {
      syllabusId: filterSyllabus || (filterChapter ? chapterSourceId : '') || undefined,
      chapterId: filterChapter || undefined,
      courseId: filterCourse || undefined,
      batchId: filterBatch || undefined,
      searchKey: debouncedSearch.trim() || undefined,
    };
    try {
      const res = await listClassNotes({ ...filters, page, size: pageSize, includeHidden: filterHidden === 'all' });
      // Nothing to show with hidden notes left out: are there hidden ones that match?
      let hidden = 0;
      if (res.total === 0 && filterHidden !== 'all') {
        hidden = (await listClassNotes({ ...filters, page: 1, size: 1, includeHidden: true })).total;
      }
      if (loadRequestRef.current !== request) return;
      setNotes(res.rows);
      setTotal(res.total);
      setTotalPages(res.totalPages);
      setHiddenMatches(hidden);
    } catch (err) {
      if (loadRequestRef.current !== request) return;
      const message = apiErrorMessage(err, 'Could not load the class notes.');
      setNotes([]);
      setTotal(0);
      setTotalPages(1);
      setHiddenMatches(0);
      setLoadError(message);
      showToast('error', 'Could not load class notes', message);
    } finally {
      if (loadRequestRef.current === request) setIsLoading(false);
    }
  }, [page, pageSize, filterSyllabus, filterChapter, chapterSourceId, filterCourse, filterBatch, filterHidden, debouncedSearch, showToast]);

  useEffect(() => { loadNotes(); }, [loadNotes]);
  useEffect(() => { setPage(1); }, [debouncedSearch, filterSyllabus, filterChapter, filterCourse, filterBatch, filterHidden]);
  // A chapter belongs to one syllabus: changing the syllabus drops the chapter filter.
  const pickFilterSyllabus = useCallback((value) => { setFilterSyllabus(value); setFilterChapter(''); }, []);

  // ── File selection + checksum + duplicate probe ─────────────────────
  // Runs on the processed PDF (compressed / watermarked, within the limit)
  // before step 2 opens: checksum it and make sure it isn't uploaded already.
  const probeUpload = useCallback(async (picked, { isCurrent }) => {
    try {
      const hex = await sha256Hex(picked);
      // Duplicate probe: ask the backend; if the probe is unavailable, fall
      // back to whatever rows we can see (dedupe is re-enforced at save time).
      let dup = await findClassNoteByChecksum(hex);
      if (dup === undefined) {
        dup = notes.find((n) => n.checksumSha256 === hex) || null;
      }
      if (!isCurrent()) return;
      setProbe({ file: picked, checksum: hex, duplicateOf: dup || null });
      if (dup) {
        showToast('error', 'Duplicate PDF', `This exact file is already uploaded as “${dup.displayName}” (${dup.chapterTitle || 'unknown chapter'}).`);
      }
    } catch {
      if (isCurrent()) showToast('error', 'Checksum failed', 'Could not compute the file checksum. Try picking the file again.');
      return false;
    }
  }, [notes, showToast]);

  // Pick, compress, watermark and size-check the PDF (shared with the Attach
  // Material modal on /course-management); `prep.file` is what gets uploaded.
  const prep = usePdfPrep({ onError: (t, message) => showToast('error', t, message), onReady: probeUpload });
  const { original, file } = prep;
  const probed = probe && file && probe.file === file ? probe : null;
  const checksum = probed?.checksum || '';
  const duplicateOf = probed?.duplicateOf || null;
  const preparing = prep.preparing;

  // The title follows the picked file and goes when the file does.
  useEffect(() => { if (!original) setTitle(''); }, [original]);

  const clearFile = useCallback(() => {
    prep.clear();
    setProbe(null);
    setTitle('');
  }, [prep.clear]);

  // ── Upload ──────────────────────────────────────────────────────────
  const titleError = titleProblem(title);
  const formSyllabus = syllabusById.get(placement.syllabusId) || null;
  const selectedChapter = formSyllabus?.chapters.find((c) => String(c.id) === String(placement.chapterId)) || null;
  const canSubmit = !!file && !titleError && placementReady(placement) && !!selectedChapter && !!checksum && !preparing && !duplicateOf && !uploading;

  const handleUpload = useCallback(async () => {
    if (!file || titleError || !placementReady(placement) || !selectedChapter) {
      showToast('error', 'Missing details',
        !file ? 'Attach a PDF to upload.'
        : titleError ? titleError
        : !placement.journey ? 'Pick the prep journey this note is for.'
        : !placement.syllabusId ? 'Pick the syllabus.'
        : !selectedChapter ? 'Pick the chapter this note belongs to.'
        : 'Pick at least one course the note is published under.');
      return;
    }
    if (preparing || !checksum) return;
    if (duplicateOf) {
      showToast('error', 'Duplicate PDF', 'This file already exists — it was not uploaded again.');
      return;
    }
    if (uploadingRef.current) return;
    uploadingRef.current = true;
    setUploading(true);
    setUploadPhase('uploading');
    setProgress(0);
    try {
      const stored = await uploadClassNotePdf(file, {
        checksumSha256: checksum,
        onProgress: setProgress,
      });
      setUploadPhase('saving');
      const saved = await saveClassNoteMetadata({
        syllabusId: Number(placement.syllabusId),
        chapterId: Number(placement.chapterId),
        courseIds: placement.courseIds,
        fileUrl: stored.fileUrl,
        fileName: stored.fileName,
        displayName: title,
        fileSize: stored.fileSize,
        checksumSha256: checksum,
        batchIds: placement.batchIds,
      });
      // Named from what the server stored, which is what the list will show.
      showToast('success', 'Class note uploaded', `“${title}” is now in ${saved?.chapterTitle || selectedChapter.title}. The journey, chapter, courses and batches are kept for your next note.`);
      // Keep the placement: notes usually go up several at a time for the same class.
      clearFile();
      setPage(1);
      loadNotes();
    } catch (err) {
      const e = apiError(err, 'Could not upload the class note.');
      if (e.status === 409 || e.code === 'duplicate_file') {
        showToast('error', 'Duplicate PDF', e.message || 'This exact file has already been uploaded.');
      } else {
        showToast('error', 'Upload failed', e.message);
        // The chapter or a course changed under the form: fetch them again.
        if (['chapter_not_in_syllabus', 'chapter_not_in_course', 'chapter_differs_in_course'].includes(e.code)) loadSyllabi();
      }
    } finally {
      uploadingRef.current = false;
      setUploading(false);
      setProgress(0);
    }
  }, [file, title, titleError, placement, selectedChapter, checksum, preparing, duplicateOf, clearFile, loadNotes, loadSyllabi, showToast]);

  const editSavingRef = useRef(false);
  const handleEditSave = useCallback(async ({ displayName, syllabusId, chapterId, courseIds, batchIds }) => {
    const note = visibilityNote;
    if (!note || editSavingRef.current) return;
    editSavingRef.current = true;
    setVisibilitySaving(true);
    try {
      const saved = await updateClassNote({ id: note.id, displayName, syllabusId: Number(syllabusId), chapterId: Number(chapterId), courseIds, batchIds });
      showToast('success', 'Note updated', `“${saved?.displayName || displayName}” sits under ${saved?.chapterTitle || 'the selected chapter'}.`);
      setVisibilityNote(null);
      loadNotes();
    } catch (err) {
      const e = apiError(err, 'Could not update the note.');
      showToast('error', 'Update failed', e.message);
      if (['chapter_not_in_syllabus', 'chapter_not_in_course', 'chapter_differs_in_course'].includes(e.code)) loadSyllabi();
    } finally {
      editSavingRef.current = false;
      setVisibilitySaving(false);
    }
  }, [visibilityNote, loadNotes, loadSyllabi, showToast]);

  const handleToggleHidden = useCallback(async (note) => {
    setOpenKebabId(null);
    const hidden = !note.hidden;
    // Hiding takes the note away from students at once: ask first. Showing it again does not.
    if (hidden && !(await confirmDialog({ title: 'Hide Note', message: `Hide “${note.displayName}” from students? They stop seeing it straight away. You can show it again later.`, confirmLabel: 'Hide Note', icon: 'ti-na' }))) return;
    try {
      await setClassNoteHidden(note.id, hidden);
      showToast('success', hidden ? 'Note hidden' : 'Note visible',
        hidden ? `“${note.displayName}” is hidden from students.` : `“${note.displayName}” is visible to students again.`);
      loadNotes();
    } catch (err) {
      showToast('error', 'Update failed', apiErrorMessage(err, 'Could not change the note.'));
    }
  }, [loadNotes, showToast]);

  const handleDelete = useCallback(async (note) => {
    setOpenKebabId(null);
    if (!(await confirmDialog({ title: 'Delete Note', message: `Delete “${note.displayName}”? Students will no longer see it, and its PDF is removed from storage. This cannot be undone.`, confirmLabel: 'Delete', confirmIcon: 'ti-trash', danger: true }))) return;
    try {
      const { fileRemoved, cachePurged } = await deleteClassNote(note.id);
      if (fileRemoved && !cachePurged) {
        showToast('info', 'Note deleted, link may still open', `“${note.displayName}” and its PDF were deleted, but anyone who already has the PDF’s link may still be able to open it for some time: this server is not set up to clear the saved copy on the content network. Ask the technical team if it must be gone now.`, 12000);
      } else {
        showToast('success', 'Note deleted', fileRemoved
          ? `“${note.displayName}” and its PDF were deleted.`
          : `“${note.displayName}” was deleted. Its PDF could not be removed from storage just now; the technical team can see this in the server log.`);
      }
      loadNotes();
    } catch (err) {
      showToast('error', 'Delete failed', apiErrorMessage(err, 'Could not delete the note.'));
    }
  }, [loadNotes, showToast]);

  const copyLink = useCallback((note) => {
    if (!note.fileUrl || note.fileUrl === '#') return;
    navigator.clipboard?.writeText(note.fileUrl)
      .then(() => showToast('success', 'Link copied', 'The CDN link is on your clipboard.'))
      .catch(() => showToast('error', 'Copy failed', 'Could not copy the link.'));
  }, [showToast]);

  // The syllabus filter, grouped by prep journey, and the chapters of the
  // syllabus it points at, grouped by subject.
  const syllabusFilterOptions = useMemo(
    () => [{ value: '', label: 'All Syllabuses' }, ...journeysOf(syllabi).map((j) => ({
      group: j.label,
      options: j.syllabi.map((s) => ({ value: s.id, label: syllabusLabel(s) })),
    }))],
    [syllabi]
  );
  const chapterFilterOptions = useMemo(() => {
    const groups = [];
    const idx = new Map();
    (chapterSource?.chapters || []).forEach((c) => {
      if (!idx.has(c.group)) {
        idx.set(c.group, { group: c.group, options: [] });
        groups.push(idx.get(c.group));
      }
      idx.get(c.group).options.push({ value: String(c.id), label: c.label });
    });
    return [{ value: '', label: 'All Chapters' }, ...groups];
  }, [chapterSource]);
  const courseFilterOptions = useMemo(
    () => [{ value: '', label: 'All Courses' }, ...courses.map((c) => ({ value: String(c.id), label: courseLabel(c) }))],
    [courses]
  );
  const batchFilterOptions = useMemo(
    () => [{ value: '', label: 'All Batches' }, ...batches.map((b) => ({ value: String(b.id), label: b.name }))],
    [batches]
  );

  const hasFilters = Boolean(searchQuery || filterSyllabus || filterChapter || filterCourse || filterBatch || filterHidden);
  const clearAllFilters = useCallback(() => {
    setSearchQuery('');
    setFilterSyllabus('');
    setFilterChapter('');
    setFilterCourse('');
    setFilterBatch('');
    setFilterHidden('');
    setPage(1);
  }, []);

  const start = total === 0 ? 0 : (page - 1) * pageSize;
  // Step 2 opens once step 1 has a PDF ready to upload: processed, within the
  // size limit and not a duplicate.
  const pdfReady = !!file && !!checksum && !preparing && !duplicateOf;
  const detailsLocked = uploading || !pdfReady;
  const courseNames = placement.courseIds.map((id) => courseLabel(courseById.get(String(id))) || id);
  const batchNames = placement.batchIds.map((id) => batchById.get(String(id))?.name || id);
  const listNames = (names, max = 2) => (names.length <= max ? names.join(', ') : `${names.slice(0, max).join(', ')} +${names.length - max} more`);
  // Shown on the size line in place of the size verdict.
  const duplicateVerdict = duplicateOf
    ? { tone: 'error', text: `Already uploaded as “${duplicateOf.displayName}”${duplicateOf.chapterTitle ? ` in ${duplicateOf.chapterTitle}` : ''}`, showSize: false, icon: 'ti-alert' }
    : null;

  return (
    <section className="class-notes-page data-table-page">

      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="fa fa-file-pdf-o" /></span>
          <div>
            <h2>Class Notes</h2>
            <p>Chapter-wise PDF notes, shown under Resources in the app.</p>
          </div>
        </div>
        <Can permission={PERMS.CLASS_NOTES_EDIT}>
          <button type="button" className="page-action-button" onClick={() => setUploadOpen(true)}>
            <Icon className="ti ti-upload" /> Upload Note
          </button>
        </Can>
      </div>

      <Can permission={PERMS.CLASS_NOTES_EDIT}>
        <div className={`legacy-modal-backdrop is-drawer cn-upload-drawer ${uploadOpen ? 'active' : ''}`} onClick={closeUpload}>
        <div className="legacy-modal-dialog" role="dialog" aria-modal="true" aria-labelledby="cn-upload-title" onClick={(e) => e.stopPropagation()}>
          <div className="legacy-modal-header">
            <h3 id="cn-upload-title"><Icon className="ti ti-upload" /> Upload a class note</h3>
            <button type="button" className="legacy-modal-close" aria-label="Close" onClick={closeUpload} disabled={uploading}>
              <Icon className="ti ti-close" />
            </button>
          </div>

          <div className="legacy-modal-body">
          <div className="cn-upload-grid">
            {/* ── Step 1: the PDF ─────────────────────────────────────── */}
            <div className="cn-step cn-step-file">
              <div className="cn-step-title"><span className="cn-step-num">1</span> PDF</div>
              <PdfPrepPanel
                prep={prep}
                onPicked={(picked) => setTitle(defaultTitleFromFileName(picked.name))}
                onPreviewBlocked={() => showToast('error', 'Preview blocked', 'Allow pop-ups for this site to preview the PDF in a new tab.')}
                disabled={uploading}
                readyLabel="Checking it isn’t uploaded already…"
                extraVerdict={duplicateVerdict}
              />
            </div>

            {/* ── Step 2: where it goes ───────────────────────────────── */}
            <div className={`cn-step${pdfReady ? '' : ' is-locked'}`} aria-disabled={!pdfReady}>
              <div className="cn-step-title"><span className="cn-step-num">2</span> Details</div>
              <TitleField
                id="cn-title-input"
                value={title}
                onChange={setTitle}
                disabled={detailsLocked}
                placeholder={original ? 'Title shown to students' : 'Filled in from the file name'}
                showProblem={pdfReady}
              />
              <PlacementFields
                idPrefix="cn-upload"
                syllabi={syllabi}
                syllabiState={syllabiState}
                onRetrySyllabi={loadSyllabi}
                value={placement}
                onChange={setPlacement}
                batches={batches}
                batchById={batchById}
                disabled={detailsLocked}
              />
            </div>
          </div>

          </div>

          {/* ── Footer: upload progress, or a summary once everything is set ── */}
          <div className="legacy-modal-footer cn-upload-footer">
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
                  {' '}({selectedChapter?.group}; {syllabusLabel(formSyllabus)})
                  {' '}in {listNames(courseNames)}, visible to {placement.batchIds.length ? listNames(batchNames) : 'all batches'}.
                </span>
              </span>
            )}
            <button type="button" className="legacy-btn legacy-btn-default" onClick={closeUpload} disabled={uploading}>Close</button>
            <button type="button" className="cn-upload-btn" disabled={!canSubmit} onClick={handleUpload}>
              <Icon className="ti ti-upload" /> {uploading ? 'Uploading…' : 'Upload class note'}
            </button>
          </div>
        </div>
        </div>
      </Can>

      <div className="filter-bar cn-filter-bar">
        <div className="search-wrapper">
          <Icon className={`ti ${searchQuery ? 'ti-close' : 'ti-search'}`} onClick={() => setSearchQuery('')} />
          <input aria-label="Search by file name, chapter, or subject"
            type="text"
            className="search-input"
            placeholder="Search by file name, chapter, or subject..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>
        {syllabi.length > 1 ? (
          <FilterDropdown label="All Syllabuses" value={filterSyllabus} options={syllabusFilterOptions} maxHeight="300px" ariaLabel="Filter by syllabus" onChange={pickFilterSyllabus} />
        ) : null}
        {chapterSource ? (
          <FilterDropdown label="All Chapters" value={filterChapter} options={chapterFilterOptions} maxHeight="300px" ariaLabel="Filter by chapter" onChange={setFilterChapter} />
        ) : null}
        <FilterDropdown label="All Courses" value={filterCourse} options={courseFilterOptions} maxHeight="280px" onChange={setFilterCourse} />
        <FilterDropdown label="All Batches" value={filterBatch} options={batchFilterOptions} maxHeight="280px" onChange={setFilterBatch} />
        <FilterDropdown label="Visible notes" value={filterHidden} options={HIDDEN_FILTER_OPTIONS} onChange={setFilterHidden} />
        {hasFilters ? (
          <button type="button" className="payments-clear-btn" onClick={clearAllFilters}><Icon className="ti ti-close" /> Clear</button>
        ) : null}
      </div>

      {(!isLoading && loadError) ? (
        <div className="empty-state" role="alert">
          <Icon className="ti ti-alert" />
          <h4>Could not load class notes</h4>
          <p>{loadError}</p>
          <button type="button" className="legacy-btn legacy-btn-default" style={{ marginTop: 12 }} onClick={() => loadNotes()}>
            <Icon className="ti ti-reload" /> Retry
          </button>
        </div>
      ) : (isLoading || notes.length > 0) ? (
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
                  // What the server stored is what is shown; the live syllabus only adds the segment.
                  const noteSyllabus = syllabusById.get(n.syllabusId) || null;
                  const chapter = noteSyllabus?.chapters.find((c) => String(c.id) === String(n.chapterId) && c.title === n.chapterTitle) || null;
                  const chapterTitle = n.chapterTitle || `Chapter #${n.chapterId}`;
                  const subject = n.subject || '';
                  const journeyLine = [n.prepJourneyType, noteSyllabus ? syllabusLabel(noteSyllabus) : ''].filter(Boolean).join(' · ');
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
                        {journeyLine ? <div className="profile-subtext">{journeyLine}</div> : null}
                      </td>
                      <td>
                        {(n.courses || []).length === 0 ? (
                          <span className="profile-subtext">—</span>
                        ) : (
                          <div className="cn-batch-chips">
                            {n.courses.map((c) => (
                              <span key={c.id} className="cn-batch-chip cn-course-chip" title={courseLabel(c)}>
                                {courseLabel(c)}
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
                              <button aria-label="Row actions" aria-haspopup="menu"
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
                                  <Icon className="ti ti-pencil" /> Edit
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
                <Select className="page-size-select" value={pageSize} onChange={(e) => { setPageSize(Number(e.target.value)); setPage(1); }}>
                  {[10, 20, 50, 100].map((s) => <option key={s} value={s}>Show {s}</option>)}
                </Select>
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
          {hiddenMatches > 0 ? (
            <p>
              {hasFilters
                ? `No visible note matches your search or filters, but ${hiddenMatches} hidden ${hiddenMatches === 1 ? 'note does' : 'notes do'}.`
                : `${hiddenMatches === 1 ? '1 note exists but is' : `${hiddenMatches} notes exist but are`} hidden from students.`}
              {' '}<button type="button" onClick={() => setFilterHidden('all')}>Include hidden notes</button> to see {hiddenMatches === 1 ? 'it' : 'them'}.
            </p>
          ) : hasFilters ? (
            <p>No class notes match your search or filters. <button type="button" onClick={clearAllFilters}>Clear all filters</button> to see every note.</p>
          ) : (
            <p>No class notes have been uploaded yet. Use Upload Note to add the first PDF.</p>
          )}
        </div>
      )}

      {visibilityNote ? (
        <EditNoteModal
          key={visibilityNote.id}
          note={visibilityNote}
          syllabi={syllabi}
          syllabiState={syllabiState}
          onRetrySyllabi={loadSyllabi}
          batches={batches}
          batchById={batchById}
          saving={visibilitySaving}
          onClose={() => !visibilitySaving && setVisibilityNote(null)}
          onSave={handleEditSave}
        />
      ) : null}
    </section>
  );
}
