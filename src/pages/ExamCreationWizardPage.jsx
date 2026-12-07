import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useLeaveGuard } from '../lib/leaveGuard';
import ToastRegion from '../components/ToastRegion';
import { confirmDialog } from '../components/DialogHost';
import {
  EXAM_MARKING_PRESETS, EXAM_MARKS_CORRECT_DEFAULT, EXAM_MARKS_CORRECT_MAX, EXAM_MARKS_WRONG_DEFAULT, EXAM_MARKS_WRONG_MAX,
  EXAM_STATUS_ACTIVE, EXAM_STATUS_DRAFT, EXAM_TITLE_MAX,
  createExam, examError, examMarking, getExam, markingLabel, markingProblem, updateExam,
} from '../lib/examApi';
import { SUBJECTS, getQuestion, listAllQuestions, questionBankError } from '../lib/questionBankApi';
import Select from '../components/Select';

// ─── Constants ────────────────────────────────────────────────────────────────

const LEVELS = ['Easy', 'Medium', 'Hard'];

// Shown wherever a control is switched off on an attempted exam.
const LOCK_REASON = 'Locked: students have attempted this exam, so its sections and questions cannot be changed.';
const MARKING_LOCK_REASON = 'Locked: students have attempted this exam, so its marking scheme cannot be changed.';
const LEVEL_COLOR = { Easy: '#15803d', Medium: '#b45309', Hard: '#b42318' };

const STEPS = [
  { num: 1, label: 'Exam Details'  },
  { num: 2, label: 'Sections'      },
  { num: 3, label: 'Questions'     },
  { num: 4, label: 'Summary'       },
];

// ─── Helpers ──────────────────────────────────────────────────────────────────

function blankSection(order) {
  return {
    id: `s-${Date.now()}-${Math.random()}`,
    name: '',
    order,
    duration: 30,
    totalQuestions: 10,
    questions: [],
    filters: { subject: '', level: '' },
  };
}

// Section names are compared trimmed and whatever the case, as the API does.
function nameKey(name) {
  return String(name || '').trim().toLowerCase();
}

// What the admin can change, as one string: two equal strings mean nothing
// is unsaved. A section's filters and its id are not part of the exam.
function formSnapshot(form) {
  return JSON.stringify({
    title: form.title,
    brief: form.brief,
    specialTerms: form.specialTerms,
    challengeQuestionAllowed: Number(form.challengeQuestionAllowed),
    switchSectionsAllowed: Number(form.switchSectionsAllowed),
    marksCorrect: String(form.marksCorrect),
    marksWrong: String(form.marksWrong),
    sections: form.sections.map((sec) => [sec.name, Number(sec.duration), Number(sec.totalQuestions), sec.questions.map((q) => q.qi)]),
  });
}

// The API joins everything it refuses with "; ": one line for each.
function errorLines(message) {
  return String(message || '').split(/;\s+/).map((line) => line.trim()).filter(Boolean);
}

// "12,15 are not verified questions" (the API's refusal) as a question to the admin.
function unverifiedQuestion(message, action) {
  const ids = (String(message).match(/^([\d,\s]+) are not verified questions$/)?.[1] || '').split(',').map((id) => id.trim()).filter(Boolean);
  if (ids.length === 0) return `Some questions are not verified yet. ${action} the exam anyway?`;
  if (ids.length === 1) return `Question ${ids[0]} is not verified yet. ${action} the exam anyway?`;
  const shown = ids.slice(0, 10).join(', ');
  return `${ids.length} questions are not verified yet (${shown}${ids.length > 10 ? ` and ${ids.length - 10} more` : ''}). ${action} the exam anyway?`;
}

const BLANK_EXAM = {
  title: '', brief: '', specialTerms: '',
  challengeQuestionAllowed: 1,
  switchSectionsAllowed: 1,
  // The marking scheme; marksWrong is kept as the marks deducted (0 or more)
  // while editing and sent to the API as 0 or less.
  marksCorrect: EXAM_MARKS_CORRECT_DEFAULT,
  marksWrong: -EXAM_MARKS_WRONG_DEFAULT,
  sections: [],
};

// ─── Sub-components ───────────────────────────────────────────────────────────

// An exam read from the API (GET /exams/{id}) as the wizard's form. Each
// section keeps, in `extra`, the fields the wizard does not edit, and its
// questions as stored, so saving sends back what the API holds.
function examToForm(detail) {
  return {
    title: detail.title || '',
    brief: detail.brief || '',
    specialTerms: detail.terms || '',
    challengeQuestionAllowed: Number(detail.challengeQuestionAllowed) ? 1 : 0,
    switchSectionsAllowed: Number(detail.switchSectionsAllowed) ? 1 : 0,
    marksCorrect: examMarking(detail).correct,
    marksWrong: -examMarking(detail).wrong,
    sections: (detail.sectionsData || []).map((section, index) => {
      const { order, name, duration, totalQuestions, questions, ...extra } = section;
      const stored = Array.isArray(questions) ? questions : [];
      return {
        id: `loaded-${index}`,
        name: name || '',
        order: order ?? index + 1,
        duration: Number(duration) || 0,
        totalQuestions: Number(totalQuestions) || stored.length,
        questions: stored.map((q, qIndex) => ({ ...q, o: q.o ?? qIndex + 1, qi: Number(q.qi) })),
        filters: { subject: '', level: '' },
        extra,
      };
    }),
  };
}

// The marking scheme: a preset or a custom pair. `deducted` is the marks lost
// for a wrong answer, as a number of 0 or more.
function MarkingSchemeField({ correct, deducted, error, locked, onChange }) {
  const labelStyle = { fontSize: '0.8rem', fontWeight: 600, color: 'var(--muted)', textTransform: 'uppercase' };
  const preset = EXAM_MARKING_PRESETS.find((p) => String(p.correct) === String(correct) && String(-p.wrong) === String(deducted));
  return (
    <div style={{ display: 'grid', gap: 8, marginBottom: 16 }} title={locked ? MARKING_LOCK_REASON : undefined}>
      <span style={labelStyle}>Marking Scheme</span>
      <div className="action-row" role="radiogroup" aria-label="Marking scheme presets" style={{ flexWrap: 'wrap', gap: 8 }}>
        {EXAM_MARKING_PRESETS.map((p) => {
          const selected = preset === p;
          return (
            <button key={`${p.correct}/${p.wrong}`} type="button" role="radio" aria-checked={selected} disabled={locked}
              className={selected ? 'primary-button' : 'ghost-button'} style={{ padding: '6px 12px' }}
              onClick={() => onChange(p.correct, -p.wrong)}>
              {markingLabel(p.correct, p.wrong)}
            </button>
          );
        })}
        <span className="muted-copy" style={{ fontSize: '0.8rem', alignSelf: 'center' }}>{preset ? '' : 'Custom'}</span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <label style={{ display: 'grid', gap: 4 }}>
          <span className="muted-copy" style={{ fontSize: '0.78rem' }}>Marks for a correct answer</span>
          <input className="search-input" type="number" inputMode="numeric" min={1} max={EXAM_MARKS_CORRECT_MAX} step={1} value={correct} disabled={locked}
            onChange={(e) => onChange(e.target.value, deducted)} />
        </label>
        <label style={{ display: 'grid', gap: 4 }}>
          <span className="muted-copy" style={{ fontSize: '0.78rem' }}>Marks deducted for a wrong answer</span>
          <input className="search-input" type="number" inputMode="numeric" min={0} max={EXAM_MARKS_WRONG_MAX} step={1} value={deducted} disabled={locked}
            onChange={(e) => onChange(correct, e.target.value)} />
        </label>
      </div>
      {error && <span role="alert" style={{ color: 'var(--danger)', fontSize: '0.8rem' }}>{error}</span>}
      <span className="muted-copy" style={{ fontSize: '0.78rem' }}>
        {locked ? `${MARKING_LOCK_REASON} ` : ''}
        An unanswered question scores 0. Every question type is marked all or nothing: an answer that matches the answer key exactly
        (all the correct options of a multiple-correct question, the exact value of a numeric one) earns the marks for a correct answer;
        any other answer loses the marks deducted. Scores, maximum marks and every report use this exam's scheme.
      </span>
    </div>
  );
}

function Toggle({ checked, onChange, label }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 0', borderBottom: '1px solid #edf3f4' }}>
      <span style={{ fontWeight: 500 }}>{label}</span>
      <button
        type="button"
        onClick={() => onChange(!checked)}
        style={{
          width: 44, height: 24, borderRadius: 12, border: 'none', cursor: 'pointer', position: 'relative',
          background: checked ? 'var(--brand)' : '#d1d5db', transition: 'background 0.2s',
        }}
      >
        <span style={{
          position: 'absolute', top: 3, left: checked ? 23 : 3, width: 18, height: 18,
          borderRadius: '50%', background: 'white', transition: 'left 0.2s',
        }} />
      </button>
    </div>
  );
}

// The question as stored in the bank (read-single returns its image).
function QuestionImage({ questionId }) {
  const [state, setState] = useState({ url: '', loading: true, error: '' });
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setState({ url: '', loading: true, error: '' });
    getQuestion(questionId)
      .then((detail) => { if (!cancelled) setState({ url: detail?.url || '', loading: false, error: '' }); })
      .catch((err) => { if (!cancelled) setState({ url: '', loading: false, error: questionBankError(err).message }); });
    return () => { cancelled = true; };
  }, [questionId, reloadKey]);

  const box = { padding: '14px 18px', background: '#e8f4f5', borderRadius: 10, color: 'var(--muted)', fontSize: '0.9rem', textAlign: 'center' };
  if (state.loading) return <div style={box}>Loading question…</div>;
  if (state.error) {
    return (
      <div style={box}>
        Could not load the question: {state.error}{' '}
        <button className="ghost-button compact" type="button" onClick={() => setReloadKey((key) => key + 1)}>Retry</button>
      </div>
    );
  }
  if (!state.url) return <div style={box}>This question has no image.</div>;
  return <img src={state.url} alt={`Question ${questionId}`} style={{ maxWidth: '100%', border: '1px solid var(--line)', borderRadius: 10 }} />;
}

function StepHeader({ current }) {
  return (
    <div style={{ display: 'flex', gap: 0, marginBottom: 28, borderRadius: 16, overflow: 'hidden', border: '1px solid var(--line)' }}>
      {STEPS.map((step) => {
        const done = step.num < current;
        const active = step.num === current;
        return (
          <div
            key={step.num}
            style={{
              flex: 1, padding: '12px 16px', textAlign: 'center',
              background: active ? 'var(--brand)' : done ? '#e6f4f6' : '#f9fbfb',
              color: active ? 'white' : done ? 'var(--brand)' : 'var(--muted)',
              fontWeight: active ? 700 : 500, fontSize: '0.85rem',
              borderRight: step.num < STEPS.length ? '1px solid var(--line)' : 'none',
            }}
          >
            <div style={{ fontSize: '0.75rem', marginBottom: 2, opacity: 0.75 }}>Step {step.num}</div>
            {done && <span style={{ marginRight: 4 }}>✓</span>}
            {step.label}
          </div>
        );
      })}
    </div>
  );
}

// ─── Main Component ───────────────────────────────────────────────────────────

export default function ExamCreationWizardPage() {
  const navigate  = useNavigate();
  const location  = useLocation();
  // ?edit=<exam id> opens an existing exam instead of a blank one.
  const editParam = new URLSearchParams(location.search).get('edit') || '';
  const editId    = /^\d+$/.test(editParam) ? Number(editParam) : null;

  // The exam being edited, as the API returned it: null until loaded.
  const [original, setOriginal]       = useState(null);
  const [examLoading, setExamLoading] = useState(editId !== null);
  const [loadExamError, setExamError]    = useState(editParam && editId === null ? 'The exam ID in the link is not valid.' : '');
  const [examReloadKey, setExamReloadKey] = useState(0);

  const [step, setStep]     = useState(1);
  const [toasts, setToasts] = useState([]);
  const [publishing, setPublishing] = useState(false);
  // State alone lets two clicks in one tick through: the ref is the lock.
  const publishingRef = useRef(false);
  // What the API refused on the last save, one line each.
  const [saveErrors, setSaveErrors] = useState([]);

  const [exam, setExam] = useState(BLANK_EXAM);
  // The form as last loaded or saved: anything different is unsaved.
  const [baseline, setBaseline] = useState(() => formSnapshot(BLANK_EXAM));

  // The question bank (rows without images): { id, displayKey, subject,
  // chapter, level, verified, … }.
  const [bank, setBank]               = useState([]);
  const [bankLoading, setBankLoading] = useState(true);
  const [bankError, setBankError]     = useState('');

  // Section management
  const [draft, setDraft]               = useState(() => blankSection(1));
  const [editingSectionId, setEditingId] = useState(null);
  const [selectedSectionId, setSelId]   = useState(null);

  // Preview modal
  const [showPreview, setShowPreview]   = useState(false);
  const [previewIdx, setPreviewIdx]     = useState(0);

  // Random Select modal
  const [showRandomModal, setShowRandomModal] = useState(false);
  const [randomConfig, setRandomConfig]       = useState([
    { label: 'Easy',   count: '', chapters: [] },
    { label: 'Medium', count: '', chapters: [] },
    { label: 'Hard',   count: '', chapters: [] },
  ]);

  // ── Derived ────────────────────────────────────────────────────────────────

  const isEdit = editParam !== '';
  // Once an exam has attempts the API refuses a change to its sections.
  const sectionsLocked = isEdit && Number(original?.attempts) > 0;

  const totalDuration  = exam.sections.reduce((s, sec) => s + Number(sec.duration  || 0), 0);
  const totalQuestions = exam.sections.reduce((s, sec) => s + sec.questions.length,        0);
  const totalRequired  = exam.sections.reduce((s, sec) => s + Number(sec.totalQuestions || 0), 0);

  const selectedSection = exam.sections.find((s) => s.id === selectedSectionId) || exam.sections[0] || null;

  // Unsaved work: a changed exam, or a section being typed into the form.
  const dirty = formSnapshot(exam) !== baseline || (!sectionsLocked && !editingSectionId && draft.name.trim() !== '');
  const dirtyRef = useRef(false);
  dirtyRef.current = dirty;

  // Another section already using the name being typed.
  const draftNameTaken = draft.name.trim() !== ''
    && exam.sections.some((sec) => sec.id !== editingSectionId && nameKey(sec.name) === nameKey(draft.name));

  // Question id → the section holding it: a question is used once in an exam.
  const sectionOfQuestion = useMemo(() => {
    const map = new Map();
    exam.sections.forEach((sec) => sec.questions.forEach((q) => { if (!map.has(q.qi)) map.set(q.qi, sec); }));
    return map;
  }, [exam.sections]);

  // The scheme as the API takes it, and what is wrong with it ('' when fine).
  const marksCorrect = Number(exam.marksCorrect);
  const marksWrong = -Number(exam.marksWrong);
  const markingError = markingProblem(exam.marksCorrect, String(exam.marksWrong).trim() === '' ? '' : marksWrong);
  const marksPerQuestion = markingError ? 0 : marksCorrect;
  const maxMarks = totalQuestions * marksPerQuestion;
  const isDraft = isEdit && Number(original?.status) === EXAM_STATUS_DRAFT;

  const bankById = useMemo(() => new Map(bank.map((q) => [q.id, q])), [bank]);

  const sectionFilters = selectedSection?.filters;
  const filteredQuestions = useMemo(() => {
    if (!sectionFilters) return bank;
    return bank.filter((q) => {
      if (sectionFilters.subject && q.subject !== sectionFilters.subject) return false;
      if (sectionFilters.level && q.level !== sectionFilters.level) return false;
      return true;
    });
  }, [bank, sectionFilters]);

  // Chapters available for random select (subject filtered, level-agnostic)
  const randomSelectChapters = useMemo(() => {
    if (!sectionFilters) return [];
    const pool = bank.filter((q) => !sectionFilters.subject || q.subject === sectionFilters.subject);
    return [...new Set(pool.map((q) => q.chapter).filter(Boolean))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }, [bank, sectionFilters]);

  // Flat list of all questions for preview
  const previewList = useMemo(() =>
    exam.sections.flatMap((sec) =>
      sec.questions.map((q) => ({ ...q, ...(bankById.get(q.qi) || {}), sectionName: sec.name }))
    ),
  [exam.sections, bankById]);

  // ── Helpers ────────────────────────────────────────────────────────────────

  const toast = useCallback((type, title, msg) => {
    const id = Date.now() + Math.random();
    setToasts((p) => [...p, { id, type, title, message: msg }]);
    setTimeout(() => setToasts((p) => p.filter((t) => t.id !== id)), 5000);
  }, []);

  const loadBank = useCallback(async () => {
    setBankLoading(true);
    setBankError('');
    try {
      setBank(await listAllQuestions());
    } catch (err) {
      const message = questionBankError(err).message;
      setBank([]);
      setBankError(message);
      toast('error', 'Could not load the question bank', message);
    } finally {
      setBankLoading(false);
    }
  }, [toast]);

  useEffect(() => { loadBank(); }, [loadBank]);

  useEffect(() => {
    if (editId === null) return undefined;
    const controller = new AbortController();
    setExamLoading(true);
    setExamError('');
    getExam(editId, { signal: controller.signal })
      .then((detail) => {
        const form = examToForm(detail);
        setOriginal(detail);
        setExam(form);
        setBaseline(formSnapshot(form));
        setSelId(form.sections[0]?.id || null);
        setEditingId(null);
        setDraft(blankSection(form.sections.length + 1));
        setExamLoading(false);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setExamError(examError(err).message);
        setExamLoading(false);
      });
    return () => controller.abort();
  }, [editId, examReloadKey]);

  // ── Unsaved changes ────────────────────────────────────────────────────────

  const confirmDiscard = useCallback(() => confirmDialog({
    title: 'Discard unsaved changes?',
    message: 'This exam has changes that are not saved. If you leave now they are lost.',
    confirmLabel: 'Discard Changes',
    cancelLabel: 'Keep Editing',
    danger: true,
    defaultCancel: true,
  }), []);

  // Leave the wizard, asking first when there is unsaved work.
  const leaveTo = useCallback(async (to) => {
    if (dirtyRef.current && !(await confirmDiscard())) return;
    dirtyRef.current = false;
    navigate(to);
  }, [confirmDiscard, navigate]);

  // The browser's Back and Forward buttons, and navigation started by the
  // shell (Spotlight search, the logo, the profile menu), ask first too.
  const releaseDirty = useCallback(() => { dirtyRef.current = false; }, []);
  useLeaveGuard(dirty, confirmDiscard, releaseDirty);

  // Closing or reloading the tab asks first (the browser's own prompt).
  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (event) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  // A link to another screen (the sidebar, the header) asks first too. The
  // click is caught before the router sees it and replayed once confirmed.
  useEffect(() => {
    if (!dirty) return undefined;
    const onClick = (event) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target.closest?.('a[href]');
      if (!link || (link.target && link.target !== '_self') || link.hasAttribute('download')) return;
      const url = new URL(link.href, window.location.href);
      if (url.origin !== window.location.origin || url.pathname === window.location.pathname) return;
      event.preventDefault();
      event.stopPropagation();
      leaveTo(`${url.pathname}${url.search}${url.hash}`);
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [dirty, leaveTo]);

  function setExamField(field, value) {
    setExam((p) => ({ ...p, [field]: value }));
  }

  function updateSection(id, fn) {
    setExam((p) => ({ ...p, sections: p.sections.map((s) => s.id === id ? fn(s) : s) }));
  }

  function updateSelected(fn) { if (selectedSection) updateSection(selectedSection.id, fn); }

  // ── Section actions ────────────────────────────────────────────────────────

  // The API refuses a section with fewer than 2 questions or no duration.
  function validDraft() {
    if (!draft.name.trim()) { toast('error', 'Missing Name', 'Provide a section name.'); return false; }
    // Shown under the field as well.
    if (draftNameTaken) { toast('error', 'Name Already Used', `Another section is already called "${draft.name.trim()}".`); return false; }
    if (!(Number(draft.totalQuestions) >= 2)) { toast('error', 'Too Few Questions', 'A section needs at least 2 questions.'); return false; }
    if (!(Number(draft.duration) > 0)) { toast('error', 'Missing Duration', 'Give the section a duration in minutes.'); return false; }
    return true;
  }

  function addSection() {
    if (sectionsLocked || !validDraft()) return;
    const newSec = {
      ...draft,
      id: `s-${Date.now()}-${Math.random()}`,
      order: exam.sections.length + 1,
      name: draft.name.trim(),
      totalQuestions: Number(draft.totalQuestions),
      duration: Number(draft.duration),
    };
    setExam((p) => ({ ...p, sections: [...p.sections, newSec] }));
    setSelId(newSec.id);
    setDraft(blankSection(exam.sections.length + 2));
    toast('success', 'Section Added', `"${newSec.name}" added.`);
  }

  function saveEditedSection() {
    if (sectionsLocked || !validDraft()) return;
    const total = Number(draft.totalQuestions);
    updateSection(editingSectionId, () => ({
      ...draft,
      name: draft.name.trim(),
      totalQuestions: total,
      duration: Number(draft.duration),
      // A section shrunk below what it holds keeps its first questions.
      questions: draft.questions.slice(0, total),
    }));
    setEditingId(null);
    setDraft(blankSection(exam.sections.length + 1));
    toast('success', 'Section Updated', 'Changes saved.');
  }

  function startEdit(sec) {
    if (sectionsLocked) return;
    setEditingId(sec.id);
    setDraft({ ...sec });
  }

  function cancelEdit() {
    setEditingId(null);
    setDraft(blankSection(exam.sections.length + 1));
  }

  async function removeSection(id) {
    if (sectionsLocked) return;
    const section = exam.sections.find((s) => s.id === id);
    if (!section) return;
    // Its picked questions go with it.
    const picked = section.questions.length;
    if (picked > 0) {
      const proceed = await confirmDialog({
        title: 'Remove Section',
        message: `Remove the section "${section.name}"? The ${picked === 1 ? '1 question' : `${picked} questions`} picked for it will be removed with it.`,
        confirmLabel: 'Remove Section',
        danger: true,
      });
      if (!proceed) return;
    }
    setExam((p) => {
      const secs = p.sections.filter((s) => s.id !== id).map((s, i) => ({ ...s, order: i + 1 }));
      return { ...p, sections: secs };
    });
    if (selectedSectionId === id) setSelId(null);
    if (editingSectionId === id) cancelEdit();
  }

  function moveSection(id, dir) {
    if (sectionsLocked) return;
    setExam((p) => {
      const arr = [...p.sections];
      const idx = arr.findIndex((s) => s.id === id);
      const target = idx + dir;
      if (target < 0 || target >= arr.length) return p;
      [arr[idx], arr[target]] = [arr[target], arr[idx]];
      return { ...p, sections: arr.map((s, i) => ({ ...s, order: i + 1 })) };
    });
  }

  // ── Question selection ─────────────────────────────────────────────────────

  function toggleQuestion(q) {
    if (!selectedSection || sectionsLocked) return;
    const already = selectedSection.questions.some((x) => x.qi === q.id);
    const holder = sectionOfQuestion.get(q.id);
    if (!already && holder && holder.id !== selectedSection.id) {
      toast('error', 'Already Used', `Question #${q.id} is already in section "${holder.name}". A question can be used only once in an exam.`);
      return;
    }
    updateSelected((sec) => {
      if (already) {
        return { ...sec, questions: sec.questions.filter((x) => x.qi !== q.id).map((x, i) => ({ ...x, o: i + 1 })) };
      }
      if (sec.questions.length >= Number(sec.totalQuestions)) {
        toast('error', 'Section Full', `Max ${sec.totalQuestions} questions allowed.`);
        return sec;
      }
      return { ...sec, questions: [...sec.questions, { o: sec.questions.length + 1, qi: q.id }] };
    });
  }

  function randomSelect() {
    if (!selectedSection || sectionsLocked) return;
    const remaining = Number(selectedSection.totalQuestions) - selectedSection.questions.length;
    if (remaining <= 0) { toast('info', 'Already Full', 'Section already has all required questions.'); return; }
    setRandomConfig([
      { label: 'Easy',   count: '', chapters: [] },
      { label: 'Medium', count: '', chapters: [] },
      { label: 'Hard',   count: '', chapters: [] },
    ]);
    setShowRandomModal(true);
  }

  function applyRandomSelect() {
    if (!selectedSection || sectionsLocked) return;
    const remaining = Number(selectedSection.totalQuestions) - selectedSection.questions.length;
    const totalRequested = randomConfig.reduce((s, row) => s + (Number(row.count) || 0), 0);

    if (totalRequested === 0) { toast('error', 'No Questions', 'Specify at least one question to select.'); return; }
    if (totalRequested > remaining) {
      toast('error', 'Too Many', `Only ${remaining} slot(s) remaining. You requested ${totalRequested}.`);
      return;
    }

    // Questions any section already holds are left out, not only this one's.
    const already = new Set(sectionOfQuestion.keys());
    const batchPicked = new Set();
    const picks = [];
    const warnings = [];

    for (const row of randomConfig) {
      const n = Number(row.count) || 0;
      if (n === 0) continue;
      const pool = bank.filter((q) => {
        if (already.has(q.id) || batchPicked.has(q.id)) return false;
        if (q.level !== row.label) return false;
        if (selectedSection.filters.subject && q.subject !== selectedSection.filters.subject) return false;
        if (row.chapters.length > 0 && !row.chapters.includes(q.chapter)) return false;
        return true;
      });
      const shuffled = [...pool].sort(() => 0.5 - Math.random()).slice(0, n);
      shuffled.forEach((q) => batchPicked.add(q.id));
      picks.push(...shuffled);
      if (shuffled.length < n) {
        warnings.push(`${row.label}: only ${shuffled.length}/${n} found${row.chapters.length > 0 ? ' in selected chapters' : ''}`);
      }
    }

    if (picks.length === 0) { toast('error', 'No Match', 'No questions found matching your criteria.'); return; }

    updateSelected((sec) => ({
      ...sec,
      questions: [
        ...sec.questions,
        ...picks.map((q, i) => ({ o: sec.questions.length + i + 1, qi: q.id })),
      ],
    }));

    if (warnings.length > 0) {
      toast('warning', 'Partial Pick', warnings.join(' · '));
    } else {
      toast('success', 'Random Select', `${picks.length} question(s) added.`);
    }
    setShowRandomModal(false);
  }

  function clearSection() {
    if (sectionsLocked) return;
    updateSelected((sec) => ({ ...sec, questions: [] }));
  }

  // ── Validation ─────────────────────────────────────────────────────────────

  function isStep1Valid() { return exam.title.trim().length > 0 && !markingError; }
  function isStep2Valid() { return exam.sections.length > 0; }
  function isStep3Valid() { return exam.sections.length > 0 && exam.sections.every((s) => s.questions.length === Number(s.totalQuestions)); }
  // An attempted exam keeps its sections as they are stored: only step 1 can be wrong.
  function isExamReady()  { return isStep1Valid() && (sectionsLocked || (isStep2Valid() && isStep3Valid())); }

  function tryNext() {
    if (step === 1 && !isStep1Valid()) { toast('error', 'Incomplete', markingError || 'Please enter an exam title.'); return; }
    if (!sectionsLocked && step === 2 && !isStep2Valid()) { toast('error', 'No Sections', 'Add at least one section.'); return; }
    if (!sectionsLocked && step === 3 && !isStep3Valid()) { toast('error', 'Incomplete', 'Fill all sections before proceeding.'); return; }
    setStep((s) => Math.min(4, s + 1));
  }

  // ── Publish / save ─────────────────────────────────────────────────────────

  // `status`: EXAM_STATUS_ACTIVE publishes, EXAM_STATUS_DRAFT saves a draft
  // students do not see; null (editing an exam that is not a draft) keeps the
  // exam's status as it is.
  async function publishExam(status) {
    if (publishingRef.current || (isEdit && !original)) return;
    const asDraft = status === EXAM_STATUS_DRAFT;
    if (!isExamReady()) { toast('error', 'Incomplete Exam', markingError || `Complete all steps before ${asDraft ? 'saving' : 'publishing'}.`); return; }
    const sent = formSnapshot(exam);
    const scheme = { marksCorrect, marksWrong, ...(status === null ? {} : { status }) };
    const payload = sectionsLocked ? {
      // The API refuses any change to an attempted exam's sections, so they
      // go back exactly as it stored them, with the totals it holds.
      title: exam.title.trim(),
      brief: exam.brief,
      terms: exam.specialTerms,
      duration: Number(original.duration),
      totalQuestions: Number(original.totalQuestions),
      numberOfSections: Number(original.numberOfSections),
      challengeQuestionAllowed: Number(exam.challengeQuestionAllowed),
      switchSectionsAllowed: Number(exam.switchSectionsAllowed),
      markingSchemeOverall: Number(original.markingSchemeOverall),
      ...scheme,
      sectionsData: original.sectionsData || [],
    } : {
      title: exam.title.trim(),
      brief: exam.brief,
      terms: exam.specialTerms,
      // An edit leaves the exam's image as it is (the wizard does not set one).
      ...(isEdit ? {} : { image: '' }),
      duration: totalDuration,
      totalQuestions,
      numberOfSections: exam.sections.length,
      challengeQuestionAllowed: Number(exam.challengeQuestionAllowed),
      switchSectionsAllowed: Number(exam.switchSectionsAllowed),
      markingSchemeOverall: isEdit ? Number(original.markingSchemeOverall) : 1,
      ...scheme,
      sectionsData: exam.sections.map((s) => ({
        ...(s.extra || {}),
        order: s.order,
        name: s.name,
        duration: Number(s.duration),
        totalQuestions: Number(s.totalQuestions),
        questions: s.questions.map((q) => ({ ...q, o: q.o, qi: q.qi })),
      })),
    };
    const save = (options) => (isEdit ? updateExam(editId, payload, options) : createExam(payload, options));
    const verb = asDraft ? 'Save' : (isEdit && status === null ? 'Save' : 'Publish');

    publishingRef.current = true;
    setPublishing(true);
    setSaveErrors([]);
    try {
      try {
        await save();
      } catch (err) {
        // The API refuses unverified questions unless told to skip the check.
        const e = examError(err);
        if (!/are not verified questions/.test(e.message)) throw err;
        const proceed = await confirmDialog({
          title: 'Unverified Questions',
          message: unverifiedQuestion(e.message, verb),
          confirmLabel: `${verb} Anyway`,
        });
        if (!proceed) return;
        await save({ skipVerification: true });
      }
      // Saved: nothing is unsaved any more, so leaving does not ask.
      setBaseline(sent);
      dirtyRef.current = false;
      toast('success', asDraft ? 'Saved as draft' : (verb === 'Publish' ? 'Published' : 'Saved'), exam.title);
      setTimeout(() => navigate('/exam-listing'), 800);
    } catch (err) {
      const e = examError(err);
      const lines = errorLines(e.message);
      // A refused exam (422) says what to fix, one sentence each: they stay on the page.
      if (e.status === 422) setSaveErrors(lines);
      toast('error', verb === 'Publish' ? 'Publish failed' : 'Save failed', lines.length > 1 ? `${lines.length} things need fixing. They are listed on the Summary step.` : e.message);
    } finally {
      publishingRef.current = false;
      setPublishing(false);
    }
  }

  // ── Render: Section Form ───────────────────────────────────────────────────

  function SectionForm({ isEditing }) {
    return (
      <div style={{ display: 'grid', gap: 14 }}>
        <div className="form-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
          <label style={{ display: 'grid', gap: 6 }}>
            <span style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--muted)', textTransform: 'uppercase' }}>Section Name *</span>
            <input className="search-input" placeholder="e.g. Physics" value={draft.name} disabled={sectionsLocked}
              aria-invalid={draftNameTaken} style={draftNameTaken ? { borderColor: 'var(--danger)' } : undefined}
              onChange={(e) => setDraft((p) => ({ ...p, name: e.target.value }))} />
            {draftNameTaken && (
              <span role="alert" style={{ color: 'var(--danger)', fontSize: '0.78rem' }}>
                Another section is already called "{draft.name.trim()}". Give each section its own name.
              </span>
            )}
          </label>
          <label style={{ display: 'grid', gap: 6 }}>
            <span style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--muted)', textTransform: 'uppercase' }}>Duration (min) *</span>
            <input className="search-input" type="number" min="1" value={draft.duration} disabled={sectionsLocked}
              onChange={(e) => setDraft((p) => ({ ...p, duration: e.target.value }))} />
          </label>
          <label style={{ display: 'grid', gap: 6 }}>
            <span style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--muted)', textTransform: 'uppercase' }}>Total Questions *</span>
            <input className="search-input" type="number" min="2" value={draft.totalQuestions} disabled={sectionsLocked}
              onChange={(e) => setDraft((p) => ({ ...p, totalQuestions: e.target.value }))} />
          </label>
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          {isEditing ? (
            <>
              <button className="primary-button" type="button" onClick={saveEditedSection} disabled={sectionsLocked || draftNameTaken} style={{ flex: 1 }}>Save Changes</button>
              <button className="ghost-button" type="button" onClick={cancelEdit}>Cancel</button>
            </>
          ) : (
            <button className="primary-button" type="button" onClick={addSection} disabled={sectionsLocked || draftNameTaken} style={{ flex: 1 }}>
              + Add Section
            </button>
          )}
        </div>
      </div>
    );
  }

  // ── Render ─────────────────────────────────────────────────────────────────

  if (isEdit && (examLoading || loadExamError)) {
    return (
      <section className="screen-card wizard-page">
        <ToastRegion toasts={toasts} onDismiss={(id) => setToasts((p) => p.filter((t) => t.id !== id))} />
        <div className="hero-row" style={{ marginBottom: 24 }}>
          <div>
            <p className="eyebrow">Exam Creation Wizard</p>
            <h3 style={{ margin: '4px 0 0' }}>Edit Exam</h3>
          </div>
          <button className="ghost-button" type="button" onClick={() => navigate('/exam-listing')}>← Back to Exams</button>
        </div>
        <div className="detail-panel" style={{ textAlign: 'center', padding: 40 }}>
          {loadExamError ? (
            <>
              <h4 style={{ marginTop: 0 }}>Could not load the exam</h4>
              <p className="muted-copy">{loadExamError}</p>
              {editId !== null && (
                <button className="primary-button" type="button" onClick={() => setExamReloadKey((key) => key + 1)}>Retry</button>
              )}
            </>
          ) : (
            <p className="muted-copy" style={{ margin: 0 }}>Loading the exam…</p>
          )}
        </div>
      </section>
    );
  }

  return (
    <section className="screen-card wizard-page">
      <ToastRegion toasts={toasts} onDismiss={(id) => setToasts((p) => p.filter((t) => t.id !== id))} />

      {/* Page header */}
      <div className="hero-row" style={{ marginBottom: 24 }}>
        <div>
          <p className="eyebrow">Exam Creation Wizard</p>
          <h3 style={{ margin: '4px 0 0' }}>{isEdit ? `Edit Exam${original ? ` #${original.id}` : ''}` : 'Create New Exam'}</h3>
        </div>
        <button className="ghost-button" type="button" onClick={() => leaveTo('/exam-listing')}>← Back to Exams</button>
      </div>

      {sectionsLocked && (
        <div className="info-banner" style={{ background: '#fff7ed', borderColor: '#fcd34d', color: '#92400e', marginBottom: 20 }}>
          This exam has {original.attempts} attempt{original.attempts === 1 ? '' : 's'}, so its sections and questions can no longer be changed
          (the title, description, terms and settings can). To change the questions, duplicate the exam from the exam listing and edit the copy.
        </div>
      )}

      <StepHeader current={step} />

      {/* ════════════════════ STEP 1 – EXAM DETAILS ════════════════════ */}
      {step === 1 && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20 }}>
          {/* Basics */}
          <div className="detail-panel">
            <h4 style={{ marginTop: 0 }}>Exam Basics</h4>
            <div style={{ display: 'grid', gap: 16 }}>
              <label style={{ display: 'grid', gap: 6 }}>
                <span style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--muted)', textTransform: 'uppercase' }}>Title *</span>
                <input className="search-input" placeholder="e.g. IAT Mock Test - 1" maxLength={EXAM_TITLE_MAX} value={exam.title}
                  onChange={(e) => setExamField('title', e.target.value)} />
              </label>
              <label style={{ display: 'grid', gap: 6 }}>
                <span style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--muted)', textTransform: 'uppercase' }}>Brief / Description</span>
                <textarea className="search-input" rows={3} placeholder="Short description of the exam..."
                  style={{ resize: 'vertical' }} value={exam.brief}
                  onChange={(e) => setExamField('brief', e.target.value)} />
              </label>
              <label style={{ display: 'grid', gap: 6 }}>
                <span style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--muted)', textTransform: 'uppercase' }}>Instructions / Special Terms</span>
                <textarea className="search-input" rows={3} placeholder="Rules, instructions shown to students..."
                  style={{ resize: 'vertical' }} value={exam.specialTerms}
                  onChange={(e) => setExamField('specialTerms', e.target.value)} />
              </label>
            </div>
          </div>

          {/* Configs */}
          <div className="detail-panel">
            <h4 style={{ marginTop: 0 }}>Exam Configuration</h4>

            <MarkingSchemeField
              correct={exam.marksCorrect}
              deducted={exam.marksWrong}
              error={markingError}
              locked={sectionsLocked}
              onChange={(correct, deducted) => setExam((prev) => ({ ...prev, marksCorrect: correct, marksWrong: deducted }))}
            />

            <Toggle
              label="Question Challenge Allowed"
              checked={Boolean(exam.challengeQuestionAllowed)}
              onChange={(v) => setExamField('challengeQuestionAllowed', v ? 1 : 0)}
            />
            <p className="muted-copy" style={{ fontSize: '0.78rem', margin: '4px 0 12px 0' }}>
              Students can flag a question as incorrect during the exam.
            </p>

            <Toggle
              label="Section Switching Allowed"
              checked={Boolean(exam.switchSectionsAllowed)}
              onChange={(v) => setExamField('switchSectionsAllowed', v ? 1 : 0)}
            />
            <p className="muted-copy" style={{ fontSize: '0.78rem', margin: '4px 0 0 0' }}>
              Students can move between sections freely. When off, each section must be completed before advancing.
            </p>
          </div>
        </div>
      )}

      {/* ════════════════════ STEP 2 – SECTIONS ════════════════════ */}
      {step === 2 && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20 }}>
          {sectionsLocked && (
            <p className="muted-copy" role="note" style={{ gridColumn: '1 / -1', margin: 0, padding: '10px 14px', background: '#fff7ed', border: '1px solid #fcd34d', borderRadius: 10, color: '#92400e', fontSize: '0.85rem' }}>
              🔒 {LOCK_REASON}
            </p>
          )}
          {/* Sections list */}
          <div className="detail-panel" style={{ alignSelf: 'start' }}>
            <h4 style={{ marginTop: 0 }}>Sections ({exam.sections.length})</h4>

            {exam.sections.length === 0 && (
              <div className="empty-row standalone" style={{ textAlign: 'center', padding: 32 }}>
                <div style={{ fontSize: 32, marginBottom: 8 }}>📋</div>
                <p className="muted-copy">No sections yet. Add one using the form.</p>
              </div>
            )}

            {exam.sections.map((sec) => (
              <div
                key={sec.id}
                className={`detail-panel ${selectedSectionId === sec.id ? 'active-panel' : ''}`}
                style={{ marginBottom: 12, padding: 14 }}
              >
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }}>
                  <div style={{ flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={{ background: 'var(--brand)', color: 'white', borderRadius: 6, padding: '2px 8px', fontSize: '0.75rem', fontWeight: 700 }}>
                        #{sec.order}
                      </span>
                      <strong>{sec.name}</strong>
                    </div>
                    <div className="muted-copy" style={{ fontSize: '0.82rem', marginTop: 6, display: 'flex', gap: 14 }}>
                      <span>⏱ {sec.duration} min</span>
                      <span>❓ {sec.totalQuestions} Qs</span>
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                    <button className="table-button" type="button" title={sectionsLocked ? LOCK_REASON : 'Move up'}   disabled={sectionsLocked} onClick={() => moveSection(sec.id, -1)} style={{ padding: '4px 8px' }}>↑</button>
                    <button className="table-button" type="button" title={sectionsLocked ? LOCK_REASON : 'Move down'} disabled={sectionsLocked} onClick={() => moveSection(sec.id,  1)} style={{ padding: '4px 8px' }}>↓</button>
                    <button className="ghost-button compact" type="button" title={sectionsLocked ? LOCK_REASON : undefined} disabled={sectionsLocked} onClick={() => { setSelId(sec.id); startEdit(sec); }}>Edit</button>
                    <button className="table-button danger"  type="button" title={sectionsLocked ? LOCK_REASON : 'Remove section'} aria-label={`Remove section ${sec.name}`} disabled={sectionsLocked} onClick={() => removeSection(sec.id)}>✕</button>
                  </div>
                </div>
              </div>
            ))}

            {exam.sections.length > 0 && (
              <div style={{ marginTop: 12, padding: '10px 14px', background: '#f0f9f9', borderRadius: 10, fontSize: '0.85rem' }}>
                <strong>Total:</strong> {totalDuration} min &nbsp;·&nbsp; {totalRequired} questions
              </div>
            )}
          </div>

          {/* Add / Edit form */}
          <div className="detail-panel" style={{ alignSelf: 'start' }}>
            <h4 style={{ marginTop: 0 }}>{editingSectionId ? `Editing: ${draft.name || 'Section'}` : 'Add Section'}</h4>
            {/* Called, not mounted as a component: it is defined inside this render, so as
                <SectionForm /> it would remount, and its inputs lose focus, on every keystroke. */}
            {SectionForm({ isEditing: Boolean(editingSectionId) })}
          </div>
        </div>
      )}

      {/* ════════════════════ STEP 3 – QUESTIONS ════════════════════ */}
      {step === 3 && (
        <div style={{ display: 'grid', gridTemplateColumns: '220px 1fr', gap: 20 }}>
          {sectionsLocked && (
            <p className="muted-copy" role="note" style={{ gridColumn: '1 / -1', margin: 0, padding: '10px 14px', background: '#fff7ed', border: '1px solid #fcd34d', borderRadius: 10, color: '#92400e', fontSize: '0.85rem' }}>
              🔒 {LOCK_REASON}
            </p>
          )}
          {/* Section tabs */}
          <div className="detail-panel" style={{ alignSelf: 'start' }}>
            <h4 style={{ marginTop: 0, marginBottom: 12 }}>Sections</h4>
            <div style={{ display: 'grid', gap: 8 }}>
              {exam.sections.map((sec) => {
                const filled  = sec.questions.length;
                const needed  = Number(sec.totalQuestions);
                const pct     = needed > 0 ? Math.round((filled / needed) * 100) : 0;
                const done    = filled === needed;
                return (
                  <button
                    key={sec.id}
                    type="button"
                    className={`outline-trigger ${selectedSection?.id === sec.id ? 'active-page' : ''}`}
                    style={{ textAlign: 'left', padding: '10px 14px', borderRadius: 12, border: `1px solid ${done ? '#15803d' : 'var(--line)'}`, background: done ? '#f0fdf4' : 'white', cursor: 'pointer' }}
                    onClick={() => setSelId(sec.id)}
                  >
                    <div style={{ fontWeight: 600, fontSize: '0.88rem' }}>{sec.name}</div>
                    <div style={{ fontSize: '0.75rem', color: done ? '#15803d' : 'var(--muted)', marginTop: 3 }}>
                      {filled}/{needed} · {pct}%
                    </div>
                    <div style={{ height: 4, background: '#e5e7eb', borderRadius: 2, marginTop: 6, overflow: 'hidden' }}>
                      <div style={{ height: '100%', width: `${pct}%`, background: done ? '#15803d' : 'var(--brand)', transition: 'width 0.3s' }} />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Question bank */}
          <div className="detail-panel">
            {!selectedSection ? (
              <p className="muted-copy">Select a section on the left.</p>
            ) : (
              <>
                {/* Section header */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
                  <div>
                    <h4 style={{ margin: 0 }}>{selectedSection.name}</h4>
                    <span className="muted-copy" style={{ fontSize: '0.82rem' }}>
                      {selectedSection.questions.length} / {selectedSection.totalQuestions} questions selected
                    </span>
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button className="ghost-button compact" type="button" onClick={randomSelect} disabled={sectionsLocked} title={sectionsLocked ? LOCK_REASON : undefined}>
                      🎲 Random Select
                    </button>
                    {selectedSection.questions.length > 0 && (
                      <button className="table-button danger" type="button" onClick={clearSection} disabled={sectionsLocked} title={sectionsLocked ? LOCK_REASON : undefined}>Clear</button>
                    )}
                  </div>
                </div>

                {/* Selected questions chips */}
                {selectedSection.questions.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 14, padding: 10, background: '#f0f9f9', borderRadius: 10 }}>
                    {selectedSection.questions.map((q) => {
                      return (
                        <span key={q.qi} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '3px 10px', borderRadius: 999, background: 'var(--brand)', color: 'white', fontSize: '0.78rem', fontWeight: 600 }}>
                          Q{q.o}: #{q.qi}
                          {!sectionsLocked && (
                            <button type="button" aria-label={`Remove question ${q.qi}`} onClick={() => toggleQuestion({ id: q.qi })}
                              style={{ background: 'none', border: 'none', color: 'white', cursor: 'pointer', padding: 0, lineHeight: 1, marginLeft: 2 }}>×</button>
                          )}
                        </span>
                      );
                    })}
                  </div>
                )}

                {/* Filters */}
                <div style={{ display: 'flex', gap: 10, marginBottom: 14, flexWrap: 'wrap' }}>
                  <Select className="filter-select" value={selectedSection.filters.subject}
                    onChange={(e) => updateSelected((s) => ({ ...s, filters: { ...s.filters, subject: e.target.value } }))}>
                    <option value="">All Subjects</option>
                    {SUBJECTS.map((subject) => <option key={subject} value={subject}>{subject}</option>)}
                  </Select>
                  <Select className="filter-select" value={selectedSection.filters.level}
                    onChange={(e) => updateSelected((s) => ({ ...s, filters: { ...s.filters, level: e.target.value } }))}>
                    <option value="">All Levels</option>
                    {LEVELS.map((level) => <option key={level} value={level}>{level}</option>)}
                  </Select>
                  <span className="muted-copy" style={{ lineHeight: '46px', fontSize: '0.82rem' }}>{filteredQuestions.length} questions</span>
                </div>

                {/* Question table */}
                <div className="student-table-shell" style={{ maxHeight: 420, overflowY: 'auto' }}>
                  <table className="student-table">
                    <thead>
                      <tr>
                        <th style={{ width: 40 }}></th>
                        <th>Question ID</th>
                        <th>Subject</th>
                        <th>Chapter</th>
                        <th>Level</th>
                        <th>Verified</th>
                      </tr>
                    </thead>
                    <tbody>
                      {bankLoading && (
                        <tr><td colSpan={6} className="empty-row">Loading the question bank…</td></tr>
                      )}
                      {!bankLoading && bankError && (
                        <tr>
                          <td colSpan={6} className="empty-row">
                            Could not load the question bank: {bankError}{' '}
                            <button className="ghost-button compact" type="button" onClick={loadBank}>Retry</button>
                          </td>
                        </tr>
                      )}
                      {!bankLoading && !bankError && filteredQuestions.length === 0 && (
                        <tr><td colSpan={6} className="empty-row">{bank.length === 0 ? 'The question bank has no questions yet.' : 'No questions match the filters.'}</td></tr>
                      )}
                      {filteredQuestions.map((q) => {
                        const checked = selectedSection.questions.some((x) => x.qi === q.id);
                        const full    = !checked && selectedSection.questions.length >= Number(selectedSection.totalQuestions);
                        // A question another section holds cannot be picked again.
                        const holder  = checked ? null : sectionOfQuestion.get(q.id) || null;
                        const blocked = full || sectionsLocked || Boolean(holder);
                        return (
                          <tr key={q.id} style={{ background: checked ? '#f0fdf4' : undefined, opacity: full || holder ? 0.55 : 1 }}>
                            <td>
                              <input type="checkbox" checked={checked} disabled={blocked}
                                title={sectionsLocked ? LOCK_REASON : holder ? `Already in section "${holder.name}"` : undefined}
                                onChange={() => toggleQuestion(q)} style={{ width: 16, height: 16, cursor: blocked ? 'not-allowed' : 'pointer' }} />
                            </td>
                            <td>
                              <strong>#{q.id}</strong>
                              {holder && <div style={{ fontSize: '0.75rem', color: '#92400e', fontWeight: 600 }}>In section {holder.name}</div>}
                            </td>
                            <td>{q.subject || '—'}</td>
                            <td>{q.chapter || '—'}</td>
                            <td>{q.level ? <span className="status-pill" style={{ background: LEVEL_COLOR[q.level] }}>{q.level}</span> : '—'}</td>
                            <td>{q.verified ? 'Yes' : 'No'}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ════════════════════ STEP 4 – SUMMARY ════════════════════ */}
      {step === 4 && (
        <div style={{ display: 'grid', gap: 20 }}>
          {/* Exam config strip */}
          <div className="detail-panel" style={{ background: 'linear-gradient(135deg, var(--brand) 0%, #004954 100%)', color: 'white' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 16 }}>
              <div>
                <p style={{ margin: '0 0 4px', opacity: 0.75, fontSize: '0.82rem' }}>Exam</p>
                <h3 style={{ margin: 0, color: 'white' }}>{exam.title || '—'}</h3>
                {exam.brief && <p style={{ margin: '6px 0 0', opacity: 0.85, fontSize: '0.88rem' }}>{exam.brief}</p>}
              </div>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                {[
                  { label: 'Marking Scheme', value: markingError ? '—' : markingLabel(marksCorrect, marksWrong) },
                  { label: 'Challenge',      value: exam.challengeQuestionAllowed ? 'Allowed' : 'Disabled' },
                  { label: 'Switching',      value: exam.switchSectionsAllowed    ? 'Allowed' : 'Locked'   },
                ].map((item) => (
                  <div key={item.label} style={{ background: 'rgba(255,255,255,0.15)', borderRadius: 10, padding: '8px 14px', minWidth: 100, textAlign: 'center' }}>
                    <div style={{ fontSize: '0.72rem', opacity: 0.75, marginBottom: 2 }}>{item.label}</div>
                    <div style={{ fontWeight: 700, fontSize: '0.88rem' }}>{item.value}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Section cards */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 16 }}>
            {exam.sections.map((sec) => {
              const secMax = sec.questions.length * marksPerQuestion;
              return (
                <div key={sec.id} className="detail-panel" style={{ borderTop: '3px solid var(--brand)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                    <span style={{ background: 'var(--brand)', color: 'white', borderRadius: 6, padding: '2px 8px', fontSize: '0.75rem', fontWeight: 700 }}>#{sec.order}</span>
                    {sec.questions.length === Number(sec.totalQuestions)
                      ? <span style={{ color: '#15803d', fontWeight: 700, fontSize: '0.82rem' }}>✓ Complete</span>
                      : <span style={{ color: 'var(--danger)', fontWeight: 700, fontSize: '0.82rem' }}>⚠ Incomplete</span>
                    }
                  </div>
                  <strong style={{ fontSize: '1rem' }}>{sec.name}</strong>
                  <div className="muted-copy" style={{ fontSize: '0.82rem', marginTop: 8, display: 'grid', gap: 4 }}>
                    <div>⏱ Duration: <strong>{sec.duration} min</strong></div>
                    <div>❓ Questions: <strong>{sec.questions.length} / {sec.totalQuestions}</strong></div>
                    <div>🏆 Max Marks: <strong>{secMax}</strong></div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Totals */}
          <div className="detail-panel">
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 20 }}>
              {[
                { label: 'Sections',        value: exam.sections.length },
                { label: 'Total Duration',  value: `${totalDuration} min` },
                { label: 'Total Questions', value: totalQuestions },
                { label: 'Maximum Marks',   value: maxMarks },
              ].map((stat) => (
                <div key={stat.label} style={{ textAlign: 'center' }}>
                  <div className="muted-copy" style={{ fontSize: '0.8rem', textTransform: 'uppercase', fontWeight: 600 }}>{stat.label}</div>
                  <div className="big-stat" style={{ fontSize: '2rem' }}>{stat.value}</div>
                </div>
              ))}
            </div>
          </div>

          {/* What the API refused on the last save */}
          {saveErrors.length > 0 && (
            <div className="info-banner" role="alert" style={{ background: '#fef2f2', borderColor: '#fca5a5', color: '#991b1b' }}>
              <strong>The exam was not saved. Fix {saveErrors.length === 1 ? 'this' : 'these'} and try again:</strong>
              <ul style={{ margin: '8px 0 0', paddingLeft: 20 }}>
                {saveErrors.map((line) => <li key={line}>{line}</li>)}
              </ul>
            </div>
          )}

          {/* Readiness */}
          {!isExamReady() && (
            <div className="info-banner" style={{ background: '#fff7ed', borderColor: '#fcd34d', color: '#92400e' }}>
              ⚠ Some sections are incomplete. Fill all questions before publishing.
            </div>
          )}

          {/* Preview button */}
          {previewList.length > 0 && (
            <div style={{ textAlign: 'center' }}>
              <button
                className="primary-button"
                type="button"
                onClick={() => { setPreviewIdx(0); setShowPreview(true); }}
                style={{ padding: '14px 40px', fontSize: '1rem' }}
              >
                👁 Preview Exam
              </button>
            </div>
          )}
        </div>
      )}

      {/* ── Bottom navigation ──────────────────────────────────────────── */}
      <div className="pagination-bar" style={{ marginTop: 28, paddingTop: 16, borderTop: '1px solid var(--line)' }}>
        <div className="pagination-controls">
          <button className="ghost-button" type="button" disabled={step === 1} onClick={() => setStep((s) => s - 1)}>← Previous</button>
          {step < 4 && (
            <button className="primary-button" type="button" onClick={tryNext}>Next →</button>
          )}
        </div>
        <div className="action-row">
          {/* A new exam or a draft: save as a draft (hidden from students) or publish. */}
          {step === 4 && (!isEdit || isDraft) && (
            <>
              <button className="ghost-button" type="button" onClick={() => publishExam(EXAM_STATUS_DRAFT)} disabled={publishing}
                title="Students do not see a draft. Publish it from here or from the exam listing when it is ready.">
                {publishing ? 'Saving…' : (isDraft ? 'Save Draft' : 'Save as Draft')}
              </button>
              <button className="primary-button" type="button" onClick={() => publishExam(EXAM_STATUS_ACTIVE)} disabled={publishing}>
                {publishing ? 'Publishing…' : (isDraft ? 'Save and Publish' : '🚀 Publish Exam')}
              </button>
            </>
          )}
          {step === 4 && isEdit && !isDraft && (
            <button className="primary-button" type="button" onClick={() => publishExam(null)} disabled={publishing}>
              {publishing ? 'Saving…' : 'Save Changes'}
            </button>
          )}
        </div>
      </div>

      {/* ════════════════════ RANDOM SELECT MODAL ════════════════════ */}
      {showRandomModal && selectedSection && (() => {
        const remaining      = Number(selectedSection.totalQuestions) - selectedSection.questions.length;
        const totalRequested = randomConfig.reduce((s, row) => s + (Number(row.count) || 0), 0);
        const isOver         = totalRequested > remaining;
        const isEmpty        = totalRequested === 0;

        return (
          <div className="modal-scrim" onClick={() => setShowRandomModal(false)}>
            <div className="modal-card" onClick={(e) => e.stopPropagation()}
              style={{ padding: 0, maxWidth: 580, width: '92%', maxHeight: '90vh', display: 'flex', flexDirection: 'column' }}>

              {/* Header */}
              <div style={{ padding: '18px 24px', borderBottom: '1px solid var(--line)', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexShrink: 0 }}>
                <div>
                  <strong style={{ fontSize: '1.05rem' }}>🎲 Random Select</strong>
                  <p style={{ margin: '3px 0 0', fontSize: '0.82rem', color: 'var(--muted)' }}>
                    Section: <strong>{selectedSection.name}</strong> &nbsp;·&nbsp;
                    <strong style={{ color: 'var(--brand)' }}>{remaining}</strong> slot(s) remaining
                  </p>
                </div>
                <button type="button" onClick={() => setShowRandomModal(false)}
                  style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: '1.2rem', color: 'var(--muted)', padding: '0 4px', lineHeight: 1 }}>✕</button>
              </div>

              {/* Body */}
              <div style={{ flex: 1, overflowY: 'auto', padding: 24, display: 'grid', gap: 16 }}>
                <div style={{ padding: '10px 14px', background: '#f0f9f9', borderRadius: 10, fontSize: '0.84rem', color: 'var(--muted)' }}>
                  For each difficulty level, enter the count and choose which chapters to draw from.
                  Leaving chapters empty picks from all available chapters.
                </div>

                {randomConfig.map((row, ri) => {
                  const levelColor = LEVEL_COLOR[row.label];
                  return (
                    <div key={row.label} style={{ border: '1px solid var(--line)', borderRadius: 14, padding: 18 }}>
                      {/* Level + count row */}
                      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14 }}>
                        <span style={{ background: levelColor, color: 'white', borderRadius: 8, padding: '4px 14px', fontWeight: 700, fontSize: '0.82rem', minWidth: 64, textAlign: 'center' }}>
                          {row.label}
                        </span>
                        <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--muted)', textTransform: 'uppercase', whiteSpace: 'nowrap' }}>No. of questions</span>
                          <input
                            type="number" min="0" placeholder="0"
                            value={row.count}
                            className="search-input"
                            style={{ width: 72, textAlign: 'center' }}
                            onChange={(e) => setRandomConfig((prev) => prev.map((r, i) => i === ri ? { ...r, count: e.target.value } : r))}
                          />
                        </label>
                      </div>

                      {/* Chapter multi-select */}
                      <div>
                        <div style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--muted)', textTransform: 'uppercase', marginBottom: 8 }}>
                          Chapters
                          {row.chapters.length > 0
                            ? <span style={{ fontWeight: 400, textTransform: 'none', color: levelColor, marginLeft: 6 }}>{row.chapters.length} selected</span>
                            : <span style={{ fontWeight: 400, textTransform: 'none', marginLeft: 6 }}>— all chapters</span>
                          }
                        </div>
                        {randomSelectChapters.length === 0 ? (
                          <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--muted)' }}>No chapters available for the current filters.</p>
                        ) : (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, maxHeight: 108, overflowY: 'auto', padding: 2 }}>
                            {randomSelectChapters.map((ch) => {
                              const selected = row.chapters.includes(ch);
                              return (
                                <button
                                  key={ch}
                                  type="button"
                                  onClick={() => setRandomConfig((prev) => prev.map((r, i) => {
                                    if (i !== ri) return r;
                                    const chapters = selected
                                      ? r.chapters.filter((c) => c !== ch)
                                      : [...r.chapters, ch];
                                    return { ...r, chapters };
                                  }))}
                                  style={{
                                    padding: '4px 12px', borderRadius: 999, fontSize: '0.8rem', cursor: 'pointer',
                                    border: `1px solid ${selected ? levelColor : 'var(--line)'}`,
                                    background: selected ? levelColor : 'white',
                                    color: selected ? 'white' : 'inherit',
                                    fontWeight: selected ? 600 : 400,
                                    transition: 'all 0.15s',
                                  }}
                                >
                                  {ch}
                                </button>
                              );
                            })}
                          </div>
                        )}
                        {row.chapters.length > 0 && (
                          <button type="button"
                            onClick={() => setRandomConfig((prev) => prev.map((r, i) => i === ri ? { ...r, chapters: [] } : r))}
                            style={{ marginTop: 6, fontSize: '0.78rem', color: 'var(--muted)', background: 'none', border: 'none', cursor: 'pointer', textDecoration: 'underline', padding: 0 }}>
                            Clear selection
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}

                {/* Total indicator */}
                <div style={{
                  display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                  padding: '10px 16px', borderRadius: 10,
                  background: isOver ? '#fff1f0' : '#f0f9f9',
                  border: `1px solid ${isOver ? '#fca5a5' : 'var(--line)'}`,
                }}>
                  <span style={{ fontSize: '0.88rem' }}>
                    Total requested: <strong>{totalRequested}</strong> of {remaining} available
                  </span>
                  {isOver && (
                    <span style={{ fontSize: '0.85rem', color: 'var(--danger)', fontWeight: 700 }}>
                      ⚠ Exceeds {remaining} remaining slot(s)
                    </span>
                  )}
                  {!isOver && totalRequested > 0 && remaining - totalRequested > 0 && (
                    <span style={{ fontSize: '0.85rem', color: 'var(--muted)' }}>
                      {remaining - totalRequested} slot(s) stay unfilled
                    </span>
                  )}
                  {!isOver && totalRequested === remaining && (
                    <span style={{ fontSize: '0.85rem', color: '#15803d', fontWeight: 700 }}>✓ Fills section exactly</span>
                  )}
                </div>
              </div>

              {/* Footer */}
              <div style={{ padding: '16px 24px', borderTop: '1px solid var(--line)', display: 'flex', justifyContent: 'flex-end', gap: 10, flexShrink: 0 }}>
                <button className="ghost-button" type="button" onClick={() => setShowRandomModal(false)}>Cancel</button>
                <button className="primary-button" type="button" onClick={applyRandomSelect}
                  disabled={isOver || isEmpty}
                  style={{ opacity: (isOver || isEmpty) ? 0.5 : 1 }}>
                  Apply Random Select
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ════════════════════ PREVIEW MODAL ════════════════════ */}
      {showPreview && previewList.length > 0 && (() => {
        const current = previewList[previewIdx];
        // Figure out which section this question belongs to (for the header indicator)
        let sectionStart = 0;
        let sectionLocal = previewIdx;
        let currentSecObj = null;
        for (const sec of exam.sections) {
          if (sectionLocal < sec.questions.length) { currentSecObj = sec; break; }
          sectionStart += sec.questions.length;
          sectionLocal -= sec.questions.length;
        }
        const secIdx      = currentSecObj ? exam.sections.indexOf(currentSecObj) : 0;
        const secFilled   = currentSecObj?.questions.length || 0;

        return (
          <div className="modal-scrim" onClick={() => setShowPreview(false)}>
            <div className="modal-card large" onClick={(e) => e.stopPropagation()}
              style={{ padding: 0, display: 'flex', flexDirection: 'column', maxHeight: '85vh' }}>

              {/* Modal header */}
              <div style={{ padding: '18px 24px', borderBottom: '1px solid var(--line)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'linear-gradient(135deg, var(--brand) 0%, #004954 100%)', borderRadius: '24px 24px 0 0', color: 'white' }}>
                <div>
                  <div style={{ fontSize: '0.78rem', opacity: 0.75 }}>Preview</div>
                  <strong style={{ fontSize: '1.1rem' }}>{exam.title}</strong>
                </div>
                <button type="button" onClick={() => setShowPreview(false)}
                  style={{ background: 'rgba(255,255,255,0.15)', border: 'none', color: 'white', borderRadius: 8, padding: '6px 12px', cursor: 'pointer', fontSize: '1rem' }}>✕ Close</button>
              </div>

              {/* Section tabs */}
              <div style={{ display: 'flex', gap: 0, borderBottom: '1px solid var(--line)', overflowX: 'auto' }}>
                {exam.sections.map((sec, si) => {
                  const isActive = si === secIdx;
                  const qStart   = exam.sections.slice(0, si).reduce((s, x) => s + x.questions.length, 0);
                  return (
                    <button key={sec.id} type="button"
                      onClick={() => setPreviewIdx(qStart)}
                      style={{ padding: '10px 18px', border: 'none', borderBottom: isActive ? '3px solid var(--brand)' : '3px solid transparent', background: 'white', color: isActive ? 'var(--brand)' : 'var(--muted)', fontWeight: isActive ? 700 : 400, cursor: 'pointer', whiteSpace: 'nowrap', fontSize: '0.88rem' }}>
                      {sec.name} ({sec.questions.length})
                    </button>
                  );
                })}
              </div>

              {/* Question display */}
              <div style={{ flex: 1, overflowY: 'auto', padding: 32 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 }}>
                  <span className="muted-copy" style={{ fontSize: '0.82rem' }}>
                    Section: <strong>{current.sectionName}</strong> · Q{sectionLocal + 1}/{secFilled}
                  </span>
                  <span className="muted-copy" style={{ fontSize: '0.82rem' }}>
                    Overall: Q{previewIdx + 1} / {previewList.length}
                  </span>
                </div>

                {/* Question card */}
                <div style={{ border: '1px solid var(--line)', borderRadius: 18, padding: 28, background: '#fafbfb' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 20 }}>
                    <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                      <span style={{ background: 'var(--brand)', color: 'white', borderRadius: 8, padding: '4px 12px', fontWeight: 700, fontSize: '0.88rem' }}>Question #{current.qi}</span>
                      {current.level && (
                        <span className="status-pill" style={{ background: LEVEL_COLOR[current.level] }}>{current.level}</span>
                      )}
                      {current.verified === false && <span className="status-pill" style={{ background: '#b45309' }}>Unverified</span>}
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 20 }}>
                    {[
                      { label: 'Subject',  value: current.subject  || '—' },
                      { label: 'Chapter',  value: current.chapter  || '—' },
                      { label: 'Section',  value: current.sectionName },
                      { label: 'Order in Section', value: `Q${sectionLocal + 1}` },
                    ].map((r) => (
                      <div key={r.label} style={{ background: 'white', border: '1px solid var(--line)', borderRadius: 10, padding: '10px 14px' }}>
                        <div style={{ fontSize: '0.72rem', color: 'var(--muted)', textTransform: 'uppercase', fontWeight: 600, marginBottom: 4 }}>{r.label}</div>
                        <div style={{ fontWeight: 600 }}>{r.value}</div>
                      </div>
                    ))}
                  </div>

                  <QuestionImage questionId={current.qi} />
                </div>

                {/* Progress dots */}
                <div style={{ display: 'flex', justifyContent: 'center', gap: 5, marginTop: 20, flexWrap: 'wrap' }}>
                  {previewList.map((_, i) => (
                    <button key={i} type="button" onClick={() => setPreviewIdx(i)}
                      style={{ width: i === previewIdx ? 24 : 10, height: 10, borderRadius: 5, border: 'none', cursor: 'pointer', transition: 'all 0.2s',
                        background: i === previewIdx ? 'var(--brand)' : '#d1d5db' }} />
                  ))}
                </div>
              </div>

              {/* Navigation footer */}
              <div style={{ padding: '16px 24px', borderTop: '1px solid var(--line)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <button className="ghost-button" type="button" disabled={previewIdx === 0}
                  onClick={() => setPreviewIdx((i) => i - 1)}>
                  ← Previous
                </button>
                <span className="muted-copy" style={{ fontSize: '0.88rem' }}>{previewIdx + 1} / {previewList.length}</span>
                <button className="ghost-button" type="button" disabled={previewIdx === previewList.length - 1}
                  onClick={() => setPreviewIdx((i) => i + 1)}>
                  Next →
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </section>
  );
}
