import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import './SyllabusPage.css';
import Icon from '../components/Icon';
import StateBlock from '../components/StateBlock';
import { WizardFooter, WizardStepper } from '../components/Wizard';
import { alertDialog, confirmDialog } from '../components/DialogHost';
import { apiError } from '../lib/api';
import {
  bundledSyllabus,
  createSyllabus,
  getSyllabus,
  listSyllabi,
  publishSyllabus,
  serializeSyllabus,
  maxChapterId,
} from '../lib/syllabusApi';
import Select from '../components/Select';
import { PageSkeletonBlocks } from '../components/FilterBarSkeleton';
import { formatInstitute } from '../lib/instituteTime';
import { useToast } from '../lib/toast';

// Admin wizard for the syllabus tree (segment → module → chapter). Laid out
// like the student-facing IAT syllabus page so admins edit what students see.

const DRAFT_KEY = 'syllabusWizardDraft:v2';
const SELECTED_KEY = 'syllabusWizardSelected';
const NO_USAGE = { bundles: 0, chapters: {} };

// `id` doubles as the ?view= value; Details is the bare /syllabus?id=….
const STEPS = [
  { id: 'details', label: 'Details', hint: 'Name the syllabus' },
  { id: 'segments', label: 'Segments', hint: 'Plus One, Plus Two…' },
  { id: 'modules', label: 'Modules', hint: 'Modules per segment' },
  { id: 'chapters', label: 'Chapters', hint: 'Chapters per module' },
  { id: 'review', label: 'Review', hint: 'Check & publish' },
];

// Older links used ?view=classes for the Segments step.
const VIEW_ALIASES = { classes: 'segments' };

function stepIndex(view) {
  const index = STEPS.findIndex((s) => s.id === (VIEW_ALIASES[view] || view));
  return index < 0 ? 0 : index;
}

// How a syllabus is named in the URL: its code, or its numeric id when it has
// none. Resolved back by code first, then by id.
function urlRef(row) {
  return row ? (row.code || String(row.id)) : null;
}

function findByRef(list, ref) {
  if (!ref) return null;
  return list.find((row) => row.code && row.code === ref) ?? list.find((row) => String(row.id) === ref) ?? null;
}

const SUBJECT_INITIALS = { Biology: 'BIO', Chemistry: 'CHEM', Mathematics: 'MATH', Physics: 'PHY' };

function subjectInitials(name) {
  const n = (name || '').trim();
  if (SUBJECT_INITIALS[n]) return SUBJECT_INITIALS[n];
  return n ? n.replace(/[^a-z]/gi, '').slice(0, 4).toUpperCase() || 'SUB' : 'SUB';
}

function move(list, index, delta) {
  const to = index + delta;
  if (to < 0 || to >= list.length) return;
  const [item] = list.splice(index, 1);
  list.splice(to, 0, item);
}

function countChapters(segment) {
  return segment.modules.reduce((sum, mod) => sum + mod.chapters.length, 0);
}

// Drafts are kept per syllabus (`bundled` when the API isn't there).
function readStored(key) {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeStored(key, value) {
  try {
    if (value != null) window.localStorage.setItem(key, JSON.stringify(value));
    else window.localStorage.removeItem(key);
  } catch {
    // Storage blocked (private window etc.) — the draft just isn't kept.
  }
}

const draftKey = (id) => `${DRAFT_KEY}:${id ?? 'bundled'}`;

// What uses a chapter, as one line ("switched on in 2 courses · 3 class notes"),
// or '' when nothing does.
function usageText(use) {
  if (!use) return '';
  const parts = [];
  if (use.enabledInBundles) parts.push(`switched on in ${use.enabledInBundles} course${use.enabledInBundles === 1 ? '' : 's'}`);
  if (use.bundlesWithContent) parts.push(`has content in ${use.bundlesWithContent} course${use.bundlesWithContent === 1 ? '' : 's'}`);
  if (use.classNotes) parts.push(`${use.classNotes} class note${use.classNotes === 1 ? '' : 's'}`);
  return parts.join(' · ');
}

function chaptersInUse(modules, usage) {
  return modules.flatMap((mod) => mod.chapters).filter((ch) => usage.chapters[ch.id]);
}

// "1 module", "2 modules".
function plural(count, word) {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

// Modules that have no chapters, as "Physics (Plus One)". A syllabus with one
// cannot be published: a course built on it would get a subject with nothing
// in it to switch on. The API refuses it too (422 empty_modules).
function emptyModuleNames(s) {
  return s.syllabus.flatMap((seg) => seg.modules
    .filter((mod) => mod.chapters.length === 0)
    .map((mod) => `${mod.moduleName.trim() || 'Untitled module'} (${seg.name.trim() || 'Untitled segment'})`));
}

function sameStructure(a, b) {
  return JSON.stringify(serializeSyllabus(a)) === JSON.stringify(serializeSyllabus(b));
}

// ── Validation per step ────────────────────────────────────────────────────
function validate(stepId, s) {
  const errors = [];
  if (stepId === 'details') {
    if (!s.name.trim()) errors.push('Syllabus name is required.');
  }
  if (stepId === 'segments' || stepId === 'review') {
    if (s.syllabus.length === 0) errors.push('Add at least one segment.');
    const names = s.syllabus.map((seg) => seg.name.trim().toLowerCase());
    if (names.some((n) => !n)) errors.push('Every segment needs a name.');
    if (new Set(names).size !== names.length) errors.push('Segment names must be unique.');
  }
  if (stepId === 'modules' || stepId === 'review') {
    s.syllabus.forEach((seg) => {
      if (seg.modules.length === 0) errors.push(`${seg.name || 'A segment'} has no modules.`);
      const names = seg.modules.map((m) => m.moduleName.trim().toLowerCase());
      if (names.some((n) => !n)) errors.push(`Every module in ${seg.name || 'a segment'} needs a name.`);
      if (new Set(names).size !== names.length) errors.push(`Module names in ${seg.name} must be unique.`);
    });
  }
  if (stepId === 'chapters' || stepId === 'review') {
    s.syllabus.forEach((seg) => seg.modules.forEach((mod) => {
      if (mod.chapters.length === 0) {
        errors.push(`${seg.name} · ${mod.moduleName} has no chapters. Add at least one, or remove the module.`);
      }
      if (mod.chapters.some((ch) => !ch.title.trim())) {
        errors.push(`${seg.name} · ${mod.moduleName} has a chapter without a title.`);
      }
    }));
  }
  return errors;
}

// ── Diff against the loaded structure ──────────────────────────────────────
function diffSyllabus(original, draft) {
  const before = new Map();
  original.syllabus.forEach((seg) => seg.modules.forEach((mod) => mod.chapters.forEach((ch) => {
    before.set(ch.id, { ...ch, where: `${seg.name} · ${mod.moduleName}`, segKey: seg.segment, modKey: mod.id });
  })));
  const added = [];
  const renamed = [];
  const moved = [];
  const seen = new Set();
  draft.syllabus.forEach((seg) => seg.modules.forEach((mod) => mod.chapters.forEach((ch) => {
    const where = `${seg.name} · ${mod.moduleName}`;
    const old = before.get(ch.id);
    seen.add(ch.id);
    if (!old) { added.push({ ...ch, where }); return; }
    if (old.title.trim() !== ch.title.trim()) renamed.push({ ...ch, from: old.title, where });
    if (old.segKey !== seg.segment || old.modKey !== mod.id) moved.push({ ...ch, from: old.where, where });
  })));
  const removed = [...before.values()].filter((ch) => !seen.has(ch.id));
  return { added, renamed, moved, removed };
}

// ── Shared presentational bits ─────────────────────────────────────────────
// The standard page banner (data-table-page .page-header-section) used across
// the admin console.
function PageHeader({ subtitle, action }) {
  return (
    <div className="page-header-section">
      <div className="page-header-title-group">
        <span className="page-header-icon-box"><Icon className="ti ti-agenda" /></span>
        <div>
          <h2>Syllabus</h2>
          <p>{subtitle}</p>
        </div>
      </div>
      {action}
    </div>
  );
}

function GradeHead({ segment, children }) {
  const total = countChapters(segment);
  return (
    <div className="syl-grade-head">
      <div>
        <h3>{segment.name || 'Untitled segment'}</h3>
        <p>{plural(segment.modules.length, 'module')} · {plural(total, 'chapter')}</p>
      </div>
      {children || <span className="syl-grade-total">{plural(total, 'chapter')}</span>}
    </div>
  );
}

function RowActions({ index, length, onMove, onRemove, removeLabel, lockedReason }) {
  return (
    <div className="syl-row-actions">
      <button type="button" className="syl-icon-btn" title="Move up" aria-label="Move up"
        disabled={index === 0} onClick={() => onMove(-1)}>
        <Icon className="ti ti-arrow-up" />
      </button>
      <button type="button" className="syl-icon-btn" title="Move down" aria-label="Move down"
        disabled={index === length - 1} onClick={() => onMove(1)}>
        <Icon className="ti ti-arrow-down" />
      </button>
      <button type="button" className="syl-icon-btn danger" title={lockedReason || removeLabel} aria-label={removeLabel}
        disabled={Boolean(lockedReason)} onClick={onRemove}>
        <Icon className="ti ti-trash" />
      </button>
    </div>
  );
}

// One-input "add" row: Enter or the button adds, then the field clears.
function AddRow({ placeholder, buttonLabel, onAdd }) {
  const [value, setValue] = useState('');
  const submit = () => {
    const v = value.trim();
    if (!v) return;
    onAdd(v);
    setValue('');
  };
  return (
    <div className="syl-add-row">
      <input
        className="syl-input"
        value={value}
        placeholder={placeholder}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } }}
      />
      <button type="button" className="syl-btn secondary" onClick={submit} disabled={!value.trim()}>
        <Icon className="ti ti-plus" /> {buttonLabel}
      </button>
    </div>
  );
}

export default function SyllabusPage() {
  const showToast = useToast();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [source, setSource] = useState(null);
  const [syllabi, setSyllabi] = useState([]);
  const [meta, setMeta] = useState(null);
  const [original, setOriginal] = useState(null);
  const [draft, setDraft] = useState(null);
  const [lastId, setLastId] = useState(0);
  const [restoredAt, setRestoredAt] = useState(null);
  const [step, setStep] = useState(0);
  const [furthest, setFurthest] = useState(0);
  const [errors, setErrors] = useState([]);
  // segment number → id of the module whose chapters the Chapters and
  // Review steps show (default: the segment's first module)
  const [selectedModules, setSelectedModules] = useState({});
  const [pasteFor, setPasteFor] = useState(null);
  const [pasteText, setPasteText] = useState('');
  const [publishing, setPublishing] = useState(false);
  const [creating, setCreating] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const idParam = searchParams.get('id');
  const viewParam = searchParams.get('view');
  // The URL ref of the syllabus loaded (or being loaded), so the URL effect
  // below doesn't reload what is already on screen.
  const loadedRefRef = useRef(undefined);

  // Point the URL at a syllabus and step. Moving through the wizard pushes
  // history entries, so Back/Forward walk the steps.
  const setUrl = useCallback((ref, index, { replace = false } = {}) => {
    const params = {};
    if (ref) params.id = ref;
    if (index > 0) params.view = STEPS[index].id;
    setSearchParams(params, { replace });
  }, [setSearchParams]);

  // Load the syllabus named by `ref` (?id=: code or numeric id; default: the
  // one picked last time, else the one most courses use), or the bundled copy
  // when the API isn't there. `view` (?view=) wins over a draft's saved step.
  const load = useCallback(async ({ ref = null, view = null, ignoreDraft = false } = {}) => {
    loadedRefRef.current = ref;
    setLoading(true);
    setLoadError('');
    try {
      const list = await listSyllabi();
      let syllabus;
      let loadedMeta;
      if (list === null) {
        syllabus = bundledSyllabus();
        loadedMeta = { id: null, code: syllabus.code, type: '', lastUpdatedAt: null, usage: NO_USAGE };
        setSyllabi([]);
        setSource('bundled');
      } else {
        if (list.length === 0) {
          // Nothing to edit yet: the page shows only the "new syllabus" form.
          setSyllabi([]);
          setSource('api');
          setMeta(null);
          setDraft(null);
          setOriginal(null);
          setCreating(true);
          return;
        }
        const asked = findByRef(list, ref);
        if (ref && !asked) showToast('error', 'Syllabus not found', `No syllabus "${ref}". Showing another one instead.`);
        const pick = asked?.id
          ?? list.find((row) => row.id === readStored(SELECTED_KEY))?.id
          ?? [...list].sort((a, b) => b.bundles - a.bundles || a.id - b.id)[0].id;
        ({ syllabus, meta: loadedMeta } = await getSyllabus(pick));
        writeStored(SELECTED_KEY, pick);
        setSyllabi(list);
        setSource('api');
      }
      setOriginal(syllabus);
      setMeta(loadedMeta);
      setSelectedModules({});
      const saved = ignoreDraft ? null : readStored(draftKey(loadedMeta.id));
      let nextStep;
      if (saved?.draft?.syllabus && !sameStructure(saved.draft, syllabus)) {
        setDraft(saved.draft);
        setLastId(Math.max(saved.lastId || 0, maxChapterId(syllabus), maxChapterId(saved.draft)));
        nextStep = view ? stepIndex(view) : (saved.step || 0);
        setFurthest(Math.max(saved.furthest || 0, nextStep));
        setRestoredAt(saved.savedAt || null);
      } else {
        setDraft(structuredClone(syllabus));
        setLastId(maxChapterId(syllabus));
        nextStep = stepIndex(view);
        setFurthest(nextStep);
        setRestoredAt(null);
      }
      setStep(nextStep);
      setErrors([]);
      // Settle the URL on what was loaded (e.g. the default pick, or a
      // numeric id for a syllabus that has a code) without a history entry.
      const loadedRef = urlRef(loadedMeta.id == null ? null : loadedMeta);
      loadedRefRef.current = loadedRef;
      setUrl(loadedRef, nextStep, { replace: true });
    } catch (err) {
      const { message } = apiError(err);
      setLoadError(message);
      showToast('error', 'Could not load syllabus', message);
    } finally {
      setLoading(false);
    }
  }, [showToast, setUrl]);

  // The URL drives what is shown: a new ?id= loads that syllabus, a new
  // ?view= (Back/Forward, a pasted link) opens that step.
  useEffect(() => {
    if (loadedRefRef.current !== undefined && (idParam ?? null) === (loadedRefRef.current ?? null)) return;
    if (loadedRefRef.current !== undefined && idParam == null) {
      // A bare /syllabus (e.g. the menu link) while one is open: keep it, name it in the URL.
      setUrl(loadedRefRef.current, step, { replace: true });
      return;
    }
    load({ ref: idParam, view: viewParam });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idParam]);

  useEffect(() => {
    if (loading || !draft) return;
    const index = stepIndex(viewParam);
    if (index !== step) {
      setErrors([]);
      setStep(index);
      setFurthest((f) => Math.max(f, index));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewParam]);

  const dirty = useMemo(
    () => Boolean(original && draft && !sameStructure(original, draft)),
    [original, draft],
  );

  // Keep an unpublished draft across reloads; drop it once it matches again.
  useEffect(() => {
    if (!draft || !original || !meta) return;
    writeStored(draftKey(meta.id), dirty ? { draft, lastId, step, furthest, savedAt: new Date().toISOString() } : null);
  }, [draft, original, meta, dirty, lastId, step, furthest]);

  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const diff = useMemo(
    () => (original && draft ? diffSyllabus(original, draft) : null),
    [original, draft],
  );

  // Every edit goes through here: clone, mutate, set.
  const edit = useCallback((fn) => {
    setDraft((cur) => {
      const next = structuredClone(cur);
      fn(next);
      return next;
    });
    setErrors([]);
  }, []);

  function nextChapterIds(count) {
    const ids = Array.from({ length: count }, (_, i) => lastId + i + 1);
    setLastId(lastId + count);
    return ids;
  }

  function goTo(index) {
    if (index > step) {
      // Moving forward checks every step in between.
      for (let i = step; i < index; i += 1) {
        const errs = validate(STEPS[i].id, draft);
        if (errs.length) {
          setStep(i);
          setErrors(errs);
          if (i !== step) setUrl(urlRef(meta?.id == null ? null : meta), i);
          return;
        }
      }
    }
    setErrors([]);
    setStep(index);
    setFurthest((f) => Math.max(f, index));
    if (index !== step) setUrl(urlRef(meta?.id == null ? null : meta), index);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function discardDraft() {
    const ok = await confirmDialog({
      title: 'Discard changes',
      message: 'Throw away every unpublished change and reload the current syllabus?',
      confirmLabel: 'Discard',
      danger: true,
    });
    if (!ok) return;
    writeStored(draftKey(meta.id), null);
    load({ ref: urlRef(meta.id == null ? null : meta), view: STEPS[step].id, ignoreDraft: true });
  }

  // Drafts are kept per syllabus, so switching never loses one.
  function switchSyllabus(id) {
    if (id === meta?.id) return;
    setCreating(false);
    setUrl(urlRef(syllabi.find((row) => row.id === id)), 0);
  }

  // The form lives on the Details step.
  function openCreate() {
    setCreating(true);
    if (step !== 0) goTo(0);
  }

  async function handleCreate(input) {
    const created = await createSyllabus(input);
    setCreating(false);
    showToast('success', 'Syllabus created', input.copyFromId
      ? `${created.syllabus.name} starts as a copy. Edit it and publish.`
      : `${created.syllabus.name} is empty. Add its segments, modules and chapters.`);
    setUrl(urlRef(created.meta), 0);
  }

  function downloadJson() {
    const blob = new Blob([`${JSON.stringify(serializeSyllabus(draft), null, 2)}\n`], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(draft.code || '').trim() || `syllabus-${meta?.id ?? 'bundled'}`}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  async function publish() {
    const errs = validate('review', draft).concat(validate('details', draft));
    if (errs.length) { setErrors(errs); return; }
    const parts = [];
    if (diff.added.length) parts.push(`${diff.added.length} added`);
    if (diff.renamed.length) parts.push(`${diff.renamed.length} renamed`);
    if (diff.moved.length) parts.push(`${diff.moved.length} moved`);
    if (diff.removed.length) parts.push(`${diff.removed.length} removed`);
    const ok = await confirmDialog({
      title: 'Publish syllabus',
      message: `${parts.length ? `Chapters: ${parts.join(', ')}. ` : ''}`
        + (diff.removed.length
          ? 'Removed chapters disappear from class notes and course pickers. '
          : '')
        + 'Publish this structure now?',
      confirmLabel: 'Publish',
      danger: diff.removed.length > 0,
    });
    if (!ok) return;
    setPublishing(true);
    try {
      // The version the edits started from: the API refuses the save if
      // someone else published since.
      const saved = await publishSyllabus(meta.id, draft, meta.lastUpdatedAt);
      writeStored(draftKey(meta.id), null);
      setOriginal(saved.syllabus);
      setMeta(saved.meta);
      setDraft(structuredClone(saved.syllabus));
      setRestoredAt(null);
      setSyllabi(await listSyllabi() ?? syllabi);
      showToast('success', 'Syllabus published', `${saved.syllabus.name} is live.`);
    } catch (err) {
      const info = apiError(err, 'Could not publish the syllabus.');
      if (info.code === 'chapter_in_use') {
        const lines = (info.extra?.chapters || []).map((c) => `• ${c.title} — ${usageText(c)}${c.moved ? ' (moved)' : ''}`);
        await alertDialog({
          title: 'Chapters still in use',
          message: `${info.message}\n\n${lines.join('\n')}\n\nSwitch them off and remove their content and class notes first, or keep them.`,
        });
      } else if (info.code === 'syllabus_changed') {
        await alertDialog({
          title: 'Syllabus changed elsewhere',
          message: `${info.message} Download JSON first if you want a copy of your edits.`,
        });
      } else if (info.code === 'empty_modules') {
        // The server's own check of the same rule the Review step shows.
        setErrors([info.message]);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else {
        showToast('error', 'Publish failed', info.message);
      }
    } finally {
      setPublishing(false);
    }
  }

  if (loading) {
    return (
      <section className="syllabus-page data-table-page">
        <PageHeader subtitle="Segments, modules and chapters of each syllabus." />
        <PageSkeletonBlocks label="Loading the syllabus" heights={[64, 180, 180]} />
      </section>
    );
  }

  if (loadError && (!draft || !meta)) {
    return (
      <section className="syllabus-page data-table-page">
        <PageHeader subtitle="Segments, modules and chapters of each syllabus." />
        <StateBlock error title="Could not load the syllabus" onRetry={() => load({ ref: idParam, view: viewParam })}>{loadError}</StateBlock>
      </section>
    );
  }

  if (!draft || !meta) {
    return (
      <section className="syllabus-page data-table-page">
        <PageHeader subtitle="No syllabus exists yet. Create the first one." />
        {source === 'api' && <NewSyllabusForm current={null} onCreate={handleCreate} />}
      </section>
    );
  }

  const stepId = STEPS[step].id;
  const emptyModules = emptyModuleNames(draft);

  return (
    <section className="syllabus-page data-table-page">
      <div className="syl-wrap">
        <PageHeader
          subtitle={`${draft.name || 'Untitled syllabus'}${draft.code ? ` (${draft.code})` : ''} — update its segments, modules and chapters step by step.`}
          action={source === 'api' && !creating && (
            <button type="button" className="syl-header-btn" onClick={openCreate}>
              <Icon className="ti ti-plus" /> New Syllabus
            </button>
          )}
        />

        {(source === 'bundled' || restoredAt || dirty) && (
          <div className="syl-notices">
            {source === 'bundled' && (
              <div className="syl-notice">
                <Icon className="ti ti-info-alt" />
                <span>The saved syllabus could not be loaded, so this is the built-in copy. Changes cannot be published from here; they can only be downloaded.</span>
              </div>
            )}
            {(restoredAt || dirty) && (
              <div className="syl-notice warn">
                <Icon className="ti ti-pencil" />
                <span>
                  {restoredAt
                    ? `Restored your unpublished draft from ${formatInstitute(new Date(restoredAt).getTime())}.`
                    : 'You have unpublished changes. They are kept in this browser until you publish.'}
                </span>
                <button type="button" className="syl-link-btn" onClick={discardDraft}>Discard changes</button>
              </div>
            )}
          </div>
        )}

        <WizardStepper
          steps={STEPS.map((x) => ({ key: x.id, label: x.label, hint: x.hint }))}
          current={step}
          onSelect={goTo}
          isDisabled={(i) => i > furthest + 1}
        />

        {errors.length > 0 && (
          <div className="syl-errors" role="alert">
            <strong>Fix these before continuing:</strong>
            <ul>{errors.map((e) => <li key={e}>{e}</li>)}</ul>
          </div>
        )}

        {stepId === 'details' && (
          <DetailsStep
            draft={draft}
            edit={edit}
            meta={meta}
            syllabi={syllabi}
            onSwitch={switchSyllabus}
            creating={creating}
            setCreating={setCreating}
            onCreate={handleCreate}
          />
        )}
        {stepId === 'segments' && (
          <SegmentsStep draft={draft} edit={edit} usage={meta.usage} />
        )}
        {stepId === 'modules' && (
          <ModulesStep draft={draft} edit={edit} usage={meta.usage} />
        )}
        {stepId === 'chapters' && (
          <ChaptersStep
            draft={draft}
            original={original}
            usage={meta.usage}
            edit={edit}
            nextChapterIds={nextChapterIds}
            selectedModules={selectedModules}
            setSelectedModules={setSelectedModules}
            pasteFor={pasteFor}
            setPasteFor={setPasteFor}
            pasteText={pasteText}
            setPasteText={setPasteText}
          />
        )}
        {stepId === 'review' && (
          <ReviewStep
            draft={draft}
            diff={diff}
            dirty={dirty}
            emptyModules={emptyModules}
            selectedModules={selectedModules}
            setSelectedModules={setSelectedModules}
          />
        )}

        <WizardFooter current={step} total={STEPS.length} onBack={() => goTo(step - 1)}>
          {stepId !== 'review' ? (
            <button type="button" className="wz-btn primary" onClick={() => goTo(step + 1)}>
              Next: {STEPS[step + 1].label} <Icon className="ti ti-arrow-right" />
            </button>
          ) : (
            <>
              <button type="button" className="wz-btn secondary" onClick={downloadJson}>
                <Icon className="ti ti-download" /> Download JSON
              </button>
              <button type="button" className="wz-btn primary" disabled={!dirty || publishing || source !== 'api' || emptyModules.length > 0}
                title={source !== 'api'
                  ? 'The syllabus cannot be published right now. Download a copy instead.'
                  : emptyModules.length > 0 ? 'Every module needs at least one chapter before the syllabus can be published.' : undefined}
                onClick={publish}>
                <Icon className="ti ti-cloud-up" /> {publishing ? 'Publishing…' : 'Publish'}
              </button>
            </>
          )}
        </WizardFooter>
      </div>
    </section>
  );
}

// ── Step 1: details ────────────────────────────────────────────────────────
function DetailsStep({ draft, edit, meta, syllabi, onSwitch, creating, setCreating, onCreate }) {
  return (
    <>
    {creating && (
      <NewSyllabusForm
        current={{ id: meta.id, name: draft.name, type: meta.type }}
        onCreate={onCreate}
        onCancel={() => setCreating(false)}
      />
    )}
    <div className="syl-card">
      <div className="syl-toolbar">
        <h2>Syllabus details</h2>
        <div className="syl-hint">This is the heading students see above the syllabus.</div>
      </div>
      {syllabi.length > 0 && (
        <div className="syl-picker-row">
          <label className="syl-field syl-picker">
            <span>Syllabus to edit</span>
            <Select className="syl-input" value={meta.id ?? ''} onChange={(e) => onSwitch(Number(e.target.value))}>
              {syllabi.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.name}{row.code ? ` (${row.code})` : ''} · {plural(Number(row.chapters) || 0, 'chapter')} · used by {row.bundles} course{row.bundles === 1 ? '' : 's'}
                </option>
              ))}
            </Select>
            <small>Unpublished edits are kept separately for each syllabus.</small>
          </label>
        </div>
      )}
      <div className="syl-form-grid">
        <label className="syl-field">
          <span>Syllabus name</span>
          <input className="syl-input" value={draft.name}
            onChange={(e) => edit((d) => { d.name = e.target.value; })} />
        </label>
        <label className="syl-field">
          <span>Code</span>
          <input className="syl-input mono" value={draft.code || '—'} readOnly
            title="The code identifies this syllabus to course bundles and can't be changed here." />
          <small>Set when the syllabus is created — read only.</small>
        </label>
      </div>
    </div>
    </>
  );
}

// ── New syllabus (empty, or a copy of the one being edited) ───────────────
function suggestCode(name) {
  return name.trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 80);
}

function NewSyllabusForm({ current, onCreate, onCancel }) {
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [codeTouched, setCodeTouched] = useState(false);
  const [type, setType] = useState(current?.type || 'IAT');
  const [copy, setCopy] = useState(Boolean(current));
  const [fields, setFields] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const shownCode = codeTouched ? code : suggestCode(name);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setFields({});
    setError('');
    try {
      await onCreate({
        code: shownCode.trim(),
        name: name.trim(),
        type: type.trim(),
        ...(copy && current ? { copyFromId: current.id } : {}),
      });
    } catch (err) {
      const info = apiError(err, 'Could not create the syllabus.');
      if (info.code === 'syllabus_code_exists') setFields({ code: 'This code is already taken.' });
      else if (info.fields) setFields(Object.fromEntries(Object.entries(info.fields).map(([k, v]) => [k, [].concat(v)[0]])));
      else setError(info.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="syl-card syl-new" onSubmit={submit}>
      <div className="syl-toolbar">
        <h2>New syllabus</h2>
        <div className="syl-hint">Create it here, then build it out in the next steps.</div>
      </div>
      <div className="syl-new-grid">
        <label className="syl-field">
          <span>Name</span>
          <input className="syl-input" value={name} autoFocus placeholder="e.g. NEET 2027"
            onChange={(e) => setName(e.target.value)} />
          {fields.name && <em className="syl-field-error">{fields.name}</em>}
        </label>
        <label className="syl-field">
          <span>Code</span>
          <input className="syl-input mono" value={shownCode} placeholder="NEET_2027"
            onChange={(e) => { setCodeTouched(true); setCode(e.target.value); }} />
          {fields.code ? <em className="syl-field-error">{fields.code}</em> : <small>Letters, numbers, - and _. Can't be changed later.</small>}
        </label>
        <label className="syl-field">
          <span>Type</span>
          <input className="syl-input" value={type} placeholder="IAT" onChange={(e) => setType(e.target.value)} />
          {fields.type && <em className="syl-field-error">{fields.type}</em>}
        </label>
      </div>
      {current && (
        <fieldset className="syl-start-from">
          <legend>Start from</legend>
          <label><input type="radio" checked={copy} onChange={() => setCopy(true)} /> A copy of “{current.name}”</label>
          <label><input type="radio" checked={!copy} onChange={() => setCopy(false)} /> An empty syllabus</label>
        </fieldset>
      )}
      {error && <div className="syl-errors" role="alert">{error}</div>}
      <div className="syl-paste-actions">
        {onCancel && <button type="button" className="syl-btn ghost" onClick={onCancel}>Cancel</button>}
        <button type="submit" className="syl-btn primary" disabled={busy || !name.trim() || !shownCode.trim() || !type.trim()}>
          <Icon className="ti ti-plus" /> {busy ? 'Creating…' : 'Create syllabus'}
        </button>
      </div>
    </form>
  );
}

// ── Step 2: segments (Plus One, Plus Two…) ────────────────────────────────
function SegmentsStep({ draft, edit, usage }) {
  async function remove(index) {
    const seg = draft.syllabus[index];
    const chapters = countChapters(seg);
    const used = chaptersInUse(seg.modules, usage);
    if (used.length) {
      await alertDialog({
        title: "Can't remove segment",
        message: `${used.length} chapter${used.length === 1 ? ' in' : 's in'} "${seg.name}" ${used.length === 1 ? 'is' : 'are'} still used by courses or class notes (e.g. "${used[0].title}").`,
      });
      return;
    }
    if (seg.modules.length) {
      const ok = await confirmDialog({
        title: 'Remove segment',
        message: `Remove "${seg.name}" with its ${plural(seg.modules.length, 'module')} and ${plural(chapters, 'chapter')}?`,
        confirmLabel: 'Remove',
        danger: true,
      });
      if (!ok) return;
    }
    edit((d) => { d.syllabus.splice(index, 1); });
  }

  return (
    <div className="syl-card">
      <div className="syl-toolbar">
        <h2>Segments</h2>
        <div className="syl-hint">Segments appear in this order. Rename, reorder or add one.</div>
      </div>
      <ol className="syl-rows">
        {draft.syllabus.map((seg, i) => (
          <li key={seg.segment} className="syl-row">
            <span className="syl-chapter-number">{i + 1}</span>
            <input className="syl-input" value={seg.name} aria-label={`Segment ${i + 1} name`}
              onChange={(e) => edit((d) => { d.syllabus[i].name = e.target.value; })} />
            <span className="syl-row-meta">{plural(seg.modules.length, 'module')} · {plural(countChapters(seg), 'chapter')}</span>
            <RowActions
              index={i}
              length={draft.syllabus.length}
              onMove={(delta) => edit((d) => move(d.syllabus, i, delta))}
              onRemove={() => remove(i)}
              removeLabel="Remove segment"
            />
          </li>
        ))}
      </ol>
      {draft.syllabus.length === 0 && <div className="syl-empty">No segments yet. Add the first one below.</div>}
      <AddRow
        placeholder="New segment name, e.g. Repeaters"
        buttonLabel="Add segment"
        onAdd={(name) => edit((d) => {
          const segment = d.syllabus.reduce((m, s) => Math.max(m, s.segment), 0) + 1;
          d.syllabus.push({ segment, name, modules: [] });
        })}
      />
    </div>
  );
}

// ── Step 3: modules (subjects) ─────────────────────────────────────────────
function ModulesStep({ draft, edit, usage }) {
  async function remove(si, mi) {
    const mod = draft.syllabus[si].modules[mi];
    const used = chaptersInUse([mod], usage);
    if (used.length) {
      await alertDialog({
        title: "Can't remove module",
        message: `${used.length} chapter${used.length === 1 ? ' in' : 's in'} "${mod.moduleName}" ${used.length === 1 ? 'is' : 'are'} still used by courses or class notes (e.g. "${used[0].title}").`,
      });
      return;
    }
    if (mod.chapters.length) {
      const ok = await confirmDialog({
        title: 'Remove module',
        message: `Remove "${mod.moduleName}" and its ${plural(mod.chapters.length, 'chapter')} from ${draft.syllabus[si].name}?`,
        confirmLabel: 'Remove',
        danger: true,
      });
      if (!ok) return;
    }
    edit((d) => { d.syllabus[si].modules.splice(mi, 1); });
  }

  function addModule(si, moduleName) {
    edit((d) => {
      const seg = d.syllabus[si];
      const id = seg.modules.reduce((m, x) => Math.max(m, x.id), 0) + 1;
      seg.modules.push({ id, moduleName, chapters: [] });
    });
  }

  return (
    <>
      <div className="syl-toolbar">
        <h2>Modules per segment</h2>
        <div className="syl-hint">Each segment lists its modules (subjects) in this order.</div>
      </div>
      {draft.syllabus.map((seg, si) => (
        <section key={seg.segment} className="syl-grade">
          <GradeHead segment={seg} />
          <ol className="syl-rows padded">
            {seg.modules.map((mod, mi) => (
              <li key={mod.id} className="syl-row">
                <span className="syl-subject-icon" aria-hidden="true">{subjectInitials(mod.moduleName)}</span>
                <input className="syl-input" value={mod.moduleName} aria-label={`${seg.name} module ${mi + 1}`}
                  onChange={(e) => edit((d) => { d.syllabus[si].modules[mi].moduleName = e.target.value; })} />
                <span className="syl-row-meta">{plural(mod.chapters.length, 'chapter')}</span>
                <RowActions
                  index={mi}
                  length={seg.modules.length}
                  onMove={(delta) => edit((d) => move(d.syllabus[si].modules, mi, delta))}
                  onRemove={() => remove(si, mi)}
                  removeLabel="Remove module"
                />
              </li>
            ))}
          </ol>
          {seg.modules.length === 0 && <div className="syl-empty">No modules in {seg.name} yet.</div>}
          <div className="syl-grade-foot">
            <AddRow placeholder={`New module in ${seg.name}, e.g. Physics`} buttonLabel="Add module"
              onAdd={(name) => addModule(si, name)} />
          </div>
        </section>
      ))}
    </>
  );
}

// ── Step 4: chapters ───────────────────────────────────────────────────────
function ChaptersStep({
  draft, original, usage, edit, nextChapterIds, selectedModules, setSelectedModules,
  pasteFor, setPasteFor, pasteText, setPasteText,
}) {
  const originalTitles = useMemo(() => {
    const map = new Map();
    original.syllabus.forEach((seg) => seg.modules.forEach((mod) => mod.chapters.forEach((ch) => {
      map.set(ch.id, ch.title);
    })));
    return map;
  }, [original]);

  function addChapters(si, mi, titles) {
    const ids = nextChapterIds(titles.length);
    edit((d) => {
      titles.forEach((title, i) => {
        d.syllabus[si].modules[mi].chapters.push({ id: ids[i], chapterNumber: '', title });
      });
    });
  }

  async function removeChapter(si, mi, ci) {
    const ch = draft.syllabus[si].modules[mi].chapters[ci];
    if (originalTitles.has(ch.id)) {
      const ok = await confirmDialog({
        title: 'Remove chapter',
        message: `Remove "${ch.title}"? Class notes linked to this chapter will no longer show in the app.`,
        confirmLabel: 'Remove',
        danger: true,
      });
      if (!ok) return;
    }
    edit((d) => { d.syllabus[si].modules[mi].chapters.splice(ci, 1); });
  }

  function submitPaste(si, mi) {
    const titles = pasteText.split('\n').map((t) => t.replace(/^\s*\d+[.)-]\s*/, '').trim()).filter(Boolean);
    if (titles.length) addChapters(si, mi, titles);
    setPasteText('');
    setPasteFor(null);
  }

  return (
    <>
      <div className="syl-toolbar">
        <h2>Chapters</h2>
        <div className="syl-hint">Select a module to edit its chapters.</div>
      </div>
      {draft.syllabus.map((seg, si) => (
        <section key={seg.segment} className="syl-grade">
          <GradeHead segment={seg} />
          {seg.modules.length === 0 ? (
            <div className="syl-empty">Add modules to {seg.name} in the previous step.</div>
          ) : (
            <ModuleBrowser
              segment={seg}
              activeId={selectedModules[seg.segment]}
              onSelect={(id) => { setSelectedModules((cur) => ({ ...cur, [seg.segment]: id })); setPasteFor(null); }}
              renderPanel={(mod, mi) => {
                const key = `${seg.segment}-${mod.id}`;
                return (
                  <>
                    <ol className="syl-chapter-list">
                      {mod.chapters.map((ch, ci) => {
                        const was = originalTitles.get(ch.id);
                        const badge = was === undefined ? 'new' : was.trim() !== ch.title.trim() ? 'edited' : null;
                        const inUse = usageText(usage.chapters[ch.id]);
                        return (
                          <li key={ch.id} className="syl-chapter editable">
                            <span className="syl-chapter-number">{ci + 1}</span>
                            <input
                              className="syl-input compact"
                              value={ch.title}
                              aria-label={`Chapter ${ci + 1} title`}
                              onChange={(e) => edit((d) => {
                                d.syllabus[si].modules[mi].chapters[ci].title = e.target.value;
                              })}
                            />
                            {badge && <span className={`syl-badge ${badge}`}>{badge}</span>}
                            {inUse && <span className="syl-badge in-use" title={inUse}>in use</span>}
                            <RowActions
                              index={ci}
                              length={mod.chapters.length}
                              onMove={(delta) => edit((d) => move(d.syllabus[si].modules[mi].chapters, ci, delta))}
                              onRemove={() => removeChapter(si, mi, ci)}
                              removeLabel="Remove chapter"
                              lockedReason={inUse ? `In use (${inUse}) — can't be removed` : ''}
                            />
                          </li>
                        );
                      })}
                    </ol>
                    {mod.chapters.length === 0 && <div className="syl-empty">No chapters yet.</div>}
                    {pasteFor === key ? (
                      <div className="syl-paste">
                        <textarea
                          className="syl-input"
                          rows={6}
                          value={pasteText}
                          placeholder={'One chapter per line, e.g.\nSets\nRelations and Functions'}
                          onChange={(e) => setPasteText(e.target.value)}
                          autoFocus
                        />
                        <div className="syl-paste-actions">
                          <button type="button" className="syl-btn ghost" onClick={() => { setPasteFor(null); setPasteText(''); }}>
                            Cancel
                          </button>
                          <button type="button" className="syl-btn secondary" disabled={!pasteText.trim()}
                            onClick={() => submitPaste(si, mi)}>
                            <Icon className="ti ti-plus" /> Add {pasteText.split('\n').filter((t) => t.trim()).length || ''} {pasteText.split('\n').filter((t) => t.trim()).length === 1 ? 'chapter' : 'chapters'}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <AddRow key={key} placeholder={`New chapter in ${mod.moduleName}`} buttonLabel="Add"
                          onAdd={(title) => addChapters(si, mi, [title])} />
                        <button type="button" className="syl-link-btn" onClick={() => { setPasteFor(key); setPasteText(''); }}>
                          <Icon className="ti ti-clipboard" /> Paste a list of chapters
                        </button>
                      </>
                    )}
                  </>
                );
              }}
            />
          )}
        </section>
      ))}
    </>
  );
}

// ── Module list (left) + the selected module's chapters (right) ───────────
// Used by the Chapters step (editable) and the Review step (read-only).
function ModuleBrowser({ segment, activeId, onSelect, renderPanel }) {
  const mi = Math.max(0, segment.modules.findIndex((m) => m.id === activeId));
  const active = segment.modules[mi];
  const panelId = `syl-browse-panel-${segment.segment}`;
  return (
    <div className="syl-browse">
      <div className="syl-browse-list" role="tablist" aria-orientation="vertical" aria-label={`${segment.name} modules`}>
        {segment.modules.map((mod) => {
          const isActive = mod === active;
          return (
            <button
              key={mod.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-controls={panelId}
              className={`syl-browse-item${isActive ? ' active' : ''}`}
              onClick={() => onSelect(mod.id)}
            >
              <span className="syl-subject-icon" aria-hidden="true">{subjectInitials(mod.moduleName)}</span>
              <span className="syl-module-copy">
                <span className="syl-module-name">{mod.moduleName}</span>
                <span className="syl-module-meta">{plural(mod.chapters.length, 'chapter')}</span>
              </span>
              <Icon className="ti ti-angle-right syl-browse-arrow" aria-hidden="true" />
            </button>
          );
        })}
      </div>
      <div className="syl-browse-panel" role="tabpanel" id={panelId} aria-label={`${active.moduleName} chapters`}>
        <div className="syl-browse-head">
          <strong>{active.moduleName}</strong>
          <span>{plural(active.chapters.length, 'chapter')}</span>
        </div>
        {renderPanel(active, mi)}
      </div>
    </div>
  );
}

// ── Step 5: review (the student view, read-only) ───────────────────────────
function ReviewStep({ draft, diff, dirty, emptyModules, selectedModules, setSelectedModules }) {
  const groups = [
    { key: 'added', label: 'Added', items: diff.added, render: (c) => <>{c.title} <em>· {c.where}</em></> },
    { key: 'renamed', label: 'Renamed', items: diff.renamed, render: (c) => <><s>{c.from}</s> → {c.title} <em>· {c.where}</em></> },
    { key: 'moved', label: 'Moved', items: diff.moved, render: (c) => <>{c.title} <em>· {c.from} → {c.where}</em></> },
    { key: 'removed', label: 'Removed', items: diff.removed, render: (c) => <>{c.title} <em>· {c.where}</em></> },
  ];

  return (
    <>
      {emptyModules.length > 0 && (
        <div className="syl-errors" role="alert">
          <strong>This syllabus cannot be published yet.</strong>{' '}
          {emptyModules.length === 1 ? 'This module has no chapters:' : 'These modules have no chapters:'}
          <ul>{emptyModules.map((name) => <li key={name}>{name}</li>)}</ul>
          Add at least one chapter to {emptyModules.length === 1 ? 'it' : 'each'} on the Chapters step, or remove {emptyModules.length === 1 ? 'the module' : 'them'} on the Modules step.
        </div>
      )}
      <div className="syl-card">
        <div className="syl-toolbar">
          <h2>Changes</h2>
          <div className="syl-hint">{dirty ? 'Compared with the current published syllabus.' : 'No changes to publish.'}</div>
        </div>
        <div className="syl-diff-chips">
          {groups.map((g) => (
            <span key={g.key} className={`syl-diff-chip ${g.key}`}>{g.items.length} {g.label.toLowerCase()}</span>
          ))}
        </div>
        {groups.filter((g) => g.items.length).map((g) => (
          <details key={g.key} className={`syl-diff ${g.key}`} open={g.key === 'removed'}>
            <summary>{g.label} chapters ({g.items.length})</summary>
            <ul>{g.items.map((c) => <li key={c.id}>{g.render(c)}</li>)}</ul>
          </details>
        ))}
        {diff.removed.length > 0 && (
          <p className="syl-warn-text">
            <Icon className="ti ti-alert" /> Removed chapters may still have class notes attached. Those notes stop showing in the app.
          </p>
        )}
      </div>

      <div className="syl-toolbar">
        <h2>Syllabus structure</h2>
        <div className="syl-hint">This is how students will see it. Select a module to view its chapters.</div>
      </div>
      {draft.syllabus.map((seg) => (
        <section key={seg.segment} className="syl-grade">
          <GradeHead segment={seg} />
          {seg.modules.length === 0 ? (
            <div className="syl-empty">No modules in {seg.name}.</div>
          ) : (
            <ModuleBrowser
              segment={seg}
              activeId={selectedModules[seg.segment]}
              onSelect={(id) => setSelectedModules((cur) => ({ ...cur, [seg.segment]: id }))}
              renderPanel={(mod) => (mod.chapters.length === 0 ? (
                <div className="syl-empty">No chapters yet.</div>
              ) : (
                <ol className="syl-chapter-list">
                  {mod.chapters.map((ch, ci) => (
                    <li key={ch.id} className="syl-chapter">
                      <span className="syl-chapter-number">{ci + 1}</span>
                      <span className="syl-chapter-title">{ch.title}</span>
                    </li>
                  ))}
                </ol>
              ))}
            />
          )}
        </section>
      ))}
    </>
  );
}
