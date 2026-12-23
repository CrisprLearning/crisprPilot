import React, { useCallback, useEffect, useMemo, useState, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useLeaveGuard } from '../lib/leaveGuard';
import {
  LEVEL_CODES, addPracticeQuestion, createQuestionBundle, createQuiz, getQuizForEdit, listAllQuestionBundles,
  listBundleQuestions, quizError, updateQuiz,
} from '../lib/quizApi';
import Icon from '../components/Icon';
import StateBlock from '../components/StateBlock';
import { alertDialog, confirmDialog } from '../components/DialogHost';
import { WizardFooter, WizardStepper } from '../components/Wizard';
import Select from '../components/Select';
import LatexText from '../components/LatexText';
import { useToast } from '../lib/toast';

/* Marks awarded per correct answer. The quiz engine has no negative marking:
   a wrong or unanswered question scores 0. */
const MARKING_PRESETS = { four: 4, one: 1 };

// Limits the API enforces (crispr-api QuizAdminService).
const MAX_DURATION_MINUTES = 1440;
const MAX_MARKS_PER_QUESTION = 100;
const MAX_TITLE_LENGTH = 100;

/* The value as a number when it is a whole number typed in digits, else null. */
function wholeNumber(value) {
  const text = String(value ?? '').trim();
  return /^\d+$/.test(text) ? Number(text) : null;
}

/* "1 question is" / "3 questions are". */
function questionsAre(count, one, many) {
  return count === 1 ? `1 question ${one}` : `${count} questions ${many}`;
}

function idList(ids) {
  const shown = ids.slice(0, 10).map(id => `#${id}`).join(', ');
  return ids.length > 10 ? `${shown} and ${ids.length - 10} more` : shown;
}

/* The marking preset a saved quiz's marks per question come back as. */
function markingPresetFor(marks) {
  const found = Object.entries(MARKING_PRESETS).find(([, value]) => value === marks);
  return found ? found[0] : 'custom';
}

/* Which wizard step shows each field the API can refuse. */
const SERVER_FIELD_STEP = { questionsData: 2, totalQuestions: 2 };

/* ── Helpers ── */
function fmtDate(ts) { if (!ts) return '—'; const d = new Date(ts); const m = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']; return `${m[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`; }
/* ── Inline styles matching legacy CSS ── */
const sty = {
  pageHeader: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '30px', padding: '20px', background: 'linear-gradient(135deg, #005f73 0%, #005a6b 100%)', borderRadius: '8px', color: 'white' },
  sectionCard: { background: 'var(--panel)', padding: '25px', borderRadius: '8px', boxShadow: '0 1px 3px rgba(0,0,0,0.1)', marginBottom: '20px' },
  sectionTitle: { fontSize: '18px', fontWeight: 600, color: 'var(--ink)', marginBottom: '20px', paddingBottom: '10px', borderBottom: '2px solid var(--line)' },
  formGrid: { display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '20px' },
  formGroup: { marginBottom: '15px' },
  formLabel: { display: 'block', fontSize: '13px', fontWeight: 600, color: 'var(--ink-2)', marginBottom: '8px' },
  formInput: { width: '100%', padding: '10px 15px', border: '1px solid var(--blue-87)', borderRadius: '4px', fontSize: '14px', boxSizing: 'border-box' },
  fieldError: { marginTop: '6px', fontSize: '12px', fontWeight: 600, color: 'var(--danger)' },
  retryBtn: { marginTop: '15px', background: '#005f73', color: 'white', border: 'none', padding: '10px 20px', borderRadius: '6px', cursor: 'pointer', fontWeight: 600 },
};

export default function QuizCreationPage() {
  const showToast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const preselectedBundles = useMemo(
    () => (new URLSearchParams(location.search).get('bundlesSelected') || '').replace(/[\[\]\s]/g, '').split(',').filter(Boolean),
    [location.search],
  );
  // /quiz-creation?edit=<quiz id> reopens a saved quiz and saves it in place.
  const editId = useMemo(() => new URLSearchParams(location.search).get('edit') || '', [location.search]);
  const isEdit = Boolean(editId);
  // The quiz being edited: { status: 'loading' | 'ready' | 'error' | 'blocked', message, quiz, questions }.
  const [editState, setEditState] = useState(isEdit ? { status: 'loading', message: '', quiz: null, questions: [] } : null);

  const [currentStep, setCurrentStep] = useState(1);
  const customFileRef = useRef(null);
  const customSeqRef = useRef(0);
  // The bundle created on publish to hold this quiz's custom questions; kept
  // so a retried publish does not create it (or upload the questions) twice.
  const customBundleIdRef = useRef(null);

  // Question bundles (practice question bank), from the API.
  const [bundles, setBundles] = useState([]);
  const [bundlesLoading, setBundlesLoading] = useState(true);
  const [bundlesError, setBundlesError] = useState('');
  // Questions per selected bundle: { [bundleId]: { status: 'loading' | 'ready' | 'error', rows, error } }
  const [bundleQuestions, setBundleQuestions] = useState({});

  const [customQuestions, setCustomQuestions] = useState([]);

  // A quiz is made without a schedule or batches: those are set afterwards,
  // batch by batch, from the Quiz Listing ("Add to Batch Schedule").
  const [quizConfig, setQuizConfig] = useState({
    title: '', description: '', duration: 180,
    markingScheme: 'four',
    customMarks: 2,
    allowMultipleAttempts: false,
  });

  // Messages the API returned for the last publish, by field; shown beside the
  // field and cleared as soon as anything is changed.
  const [serverErrors, setServerErrors] = useState({});
  const clearServerErrors = () => setServerErrors(cur => (Object.keys(cur).length ? {} : cur));

  const upd = (field, val) => { setQuizConfig(c => ({ ...c, [field]: val })); clearServerErrors(); };

  /* ── Load bundles ── */
  const loadBundles = useCallback(async () => {
    setBundlesLoading(true);
    setBundlesError('');
    try {
      setBundles(await listAllQuestionBundles());
    } catch (err) {
      const message = quizError(err).message;
      setBundles([]);
      setBundlesError(message);
      showToast('error', 'Could not load question bundles', message);
    } finally {
      setBundlesLoading(false);
    }
  }, [showToast]);

  useEffect(() => { loadBundles(); }, [loadBundles]);

  const loadBundleQuestions = useCallback(async (bundleId) => {
    setBundleQuestions(prev => ({ ...prev, [bundleId]: { status: 'loading', rows: [], error: '' } }));
    try {
      const rows = await listBundleQuestions(bundleId);
      setBundleQuestions(prev => ({ ...prev, [bundleId]: { status: 'ready', rows, error: '' } }));
    } catch (err) {
      const message = quizError(err).message;
      setBundleQuestions(prev => ({ ...prev, [bundleId]: { status: 'error', rows: [], error: message } }));
      showToast('error', 'Could not load bundle questions', message);
    }
  }, [showToast]);

  /* ── Bundles ── */
  // If preselectedBundles provided via URL, show only those bundles
  const availableBundles = useMemo(() => {
    if (preselectedBundles.length > 0) return bundles.filter(b => preselectedBundles.includes(String(b.id)));
    return bundles;
  }, [bundles, preselectedBundles]);

  const [selectedBundleIds, setSelectedBundleIds] = useState([]);
  // The selection the page opened with (bundles named in the URL): not a change the admin made.
  const [initialBundleIds, setInitialBundleIds] = useState([]);

  // Pre-select the bundles named in the URL once the bundle list is in.
  const preselectedAppliedRef = useRef(false);
  useEffect(() => {
    if (preselectedAppliedRef.current || bundlesLoading || bundlesError || preselectedBundles.length === 0) return;
    preselectedAppliedRef.current = true;
    const ids = bundles.filter(b => preselectedBundles.includes(String(b.id))).map(b => b.id);
    setSelectedBundleIds(ids);
    setInitialBundleIds(ids);
    ids.forEach(id => loadBundleQuestions(id));
  }, [bundles, bundlesLoading, bundlesError, preselectedBundles, loadBundleQuestions]);

  const toggleBundle = (bid) => {
    clearServerErrors();
    if (selectedBundleIds.includes(bid)) {
      setSelectedBundleIds(prev => prev.filter(id => id !== bid));
      // Deselecting a bundle forgets the questions removed from it, so
      // selecting it again brings all of them back.
      const ids = (bundleQuestions[bid]?.rows || []).map(q => q.id);
      setRemovedQuestionIds(prev => prev.filter(id => !ids.includes(id)));
      return;
    }
    setSelectedBundleIds(prev => [...prev, bid]);
    if (bundleQuestions[bid]?.status !== 'ready') loadBundleQuestions(bid);
  };

  const selectedBundleCount = selectedBundleIds.length;
  const selectedBundlesReady = selectedBundleIds.every(id => bundleQuestions[id]?.status === 'ready');
  const bundleTitle = (id) => bundles.find(b => b.id === id)?.title || `Bundle ${id}`;

  /* ── Questions from selected bundles ── */
  const [removedQuestionIds, setRemovedQuestionIds] = useState([]);
  // Editing: the saved quiz's questions keep their order; questions added now follow them.
  const savedOrder = useMemo(
    () => new Map((editState?.questions || []).map((q, i) => [String(q.qi), i])),
    [editState]
  );
  const questionsFromBundles = useMemo(() => {
    const rows = selectedBundleIds
      .flatMap(id => bundleQuestions[id]?.rows || [])
      .filter(q => !removedQuestionIds.includes(q.id));
    if (savedOrder.size === 0) return rows;
    const rank = (q) => (savedOrder.has(String(q.id)) ? savedOrder.get(String(q.id)) : Number.MAX_SAFE_INTEGER);
    return rows.map((q, i) => ({ q, i })).sort((a, b) => rank(a.q) - rank(b.q) || a.i - b.i).map(({ q }) => q);
  }, [selectedBundleIds, bundleQuestions, removedQuestionIds, savedOrder]);
  // Questions taken out in step 2, kept so they can be put back.
  const removedQuestions = useMemo(
    () => selectedBundleIds
      .flatMap(id => bundleQuestions[id]?.rows || [])
      .filter(q => removedQuestionIds.includes(q.id)),
    [selectedBundleIds, bundleQuestions, removedQuestionIds]
  );
  const restoreQuestions = (ids) => { setRemovedQuestionIds(prev => prev.filter(id => !ids.includes(id))); clearServerErrors(); };

  /* ── Editing a saved quiz ── */
  // Settings the wizard has no field for, sent back as they were.
  const keptSettingsRef = useRef({ terms: '', challengeQuestionAllowed: 1 });
  const loadQuizToEdit = useCallback(async () => {
    if (!editId) return;
    setEditState({ status: 'loading', message: '', quiz: null, questions: [] });
    try {
      const loaded = await getQuizForEdit(editId);
      if (!loaded.quiz) throw new Error('Quiz not found');
      if (!loaded.editable) {
        setEditState({ status: 'blocked', message: loaded.editBlockedReason, quiz: loaded.quiz, questions: [] });
        return;
      }
      const { quiz } = loaded;
      keptSettingsRef.current = { terms: quiz.terms || '', challengeQuestionAllowed: Number(quiz.challengeQuestionAllowed) === 0 ? 0 : 1 };
      const preset = markingPresetFor(Number(quiz.markingScheme));
      setQuizConfig({
        title: quiz.title || '',
        description: quiz.brief || '',
        duration: Number(quiz.duration) || 1,
        markingScheme: preset,
        customMarks: preset === 'custom' ? Number(quiz.markingScheme) : 2,
        allowMultipleAttempts: Number(quiz.multipleAttemptsAllowed) === 1,
      });
      setEditState({ status: 'ready', message: '', quiz, questions: loaded.questions });
    } catch (err) {
      setEditState({ status: 'error', message: quizError(err).message, quiz: null, questions: [] });
    }
  }, [editId]);
  useEffect(() => { loadQuizToEdit(); }, [loadQuizToEdit]);

  // Once the quiz and the bundle list are in: select the bundles its questions are in.
  const editBundlesAppliedRef = useRef(false);
  // The bundles chosen for the saved quiz, kept in a ref: the state update of
  // initialBundleIds has not landed yet when the next effect first runs.
  const editBundleIdsRef = useRef(null);
  useEffect(() => {
    if (editBundlesAppliedRef.current || editState?.status !== 'ready' || bundlesLoading || bundlesError) return;
    editBundlesAppliedRef.current = true;
    const active = new Set(bundles.map(b => String(b.id)));
    const ids = [];
    editState.questions.forEach((q) => {
      if (!q.inBank || q.bundleId == null || !active.has(String(q.bundleId))) return;
      const id = bundles.find(b => String(b.id) === String(q.bundleId)).id;
      if (!ids.includes(id)) ids.push(id);
    });
    editBundleIdsRef.current = ids;
    setSelectedBundleIds(ids);
    setInitialBundleIds(ids);
    ids.forEach(id => loadBundleQuestions(id));
  }, [editState, bundles, bundlesLoading, bundlesError, loadBundleQuestions]);

  // ...and once those bundles' questions are in, take out the ones the quiz does not have.
  const [editBaseline, setEditBaseline] = useState(null);
  useEffect(() => {
    const editIds = editBundleIdsRef.current;
    if (editBaseline !== null || editState?.status !== 'ready' || !editBundlesAppliedRef.current || !editIds) return;
    if (!editIds.every(id => bundleQuestions[id]?.status === 'ready')) return;
    const inQuiz = new Set(editState.questions.map(q => String(q.qi)));
    const removed = editIds
      .flatMap(id => bundleQuestions[id]?.rows || [])
      .filter(q => !inQuiz.has(String(q.id)))
      .map(q => q.id);
    setRemovedQuestionIds(removed);
    setEditBaseline({ removed });
  }, [editBaseline, editState, bundleQuestions]);

  // Questions of the saved quiz that are no longer in the bank (their bundle was removed).
  const droppedQuestions = useMemo(() => {
    if (editState?.status !== 'ready') return [];
    const active = new Set(bundles.map(b => String(b.id)));
    return editState.questions.filter(q => !q.inBank || q.bundleId == null || !active.has(String(q.bundleId)));
  }, [editState, bundles]);
  // Bundle questions whose content is opened for a look in step 2.
  const [previewIds, setPreviewIds] = useState([]);
  const togglePreview = (id) => setPreviewIds(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));

  const totalQuestions = questionsFromBundles.length + customQuestions.length;
  const totalQuestionsFromBundles = useMemo(
    () => selectedBundleIds.reduce((sum, id) => sum + (bundleQuestions[id]?.rows.length || 0), 0),
    [selectedBundleIds, bundleQuestions]
  );

  /* ── Step 3 checks (the API repeats them) ── */
  const title = quizConfig.title.trim();
  const titleError = title.length > MAX_TITLE_LENGTH ? `Quiz title can be at most ${MAX_TITLE_LENGTH} characters.` : '';

  const durationValue = wholeNumber(quizConfig.duration);
  const durationError = durationValue === null || durationValue < 1 || durationValue > MAX_DURATION_MINUTES
    ? `Duration must be a whole number of minutes between 1 and ${MAX_DURATION_MINUTES}.`
    : '';

  // Marks are whole numbers: the quiz stores them that way and the student
  // app shows totalQuestions × marks. A decimal is refused, not rounded.
  const customMarksValue = wholeNumber(quizConfig.customMarks);
  const marksError = quizConfig.markingScheme === 'custom' && (customMarksValue === null || customMarksValue < 1 || customMarksValue > MAX_MARKS_PER_QUESTION)
    ? `Marks must be a whole number between 1 and ${MAX_MARKS_PER_QUESTION} (no decimals).`
    : '';
  const marksPerQuestion = quizConfig.markingScheme === 'custom'
    ? (marksError ? 0 : customMarksValue)
    : MARKING_PRESETS[quizConfig.markingScheme];
  const maxMarks = totalQuestions * marksPerQuestion;

  const isConfigValid = Boolean(title) && !titleError && !durationError && !marksError;

  /* ── Step Navigation ── */
  const steps = [
    { num: 1, title: 'Select Questions', hint: 'Pick question bundles' },
    { num: 2, title: 'Review & Add Custom', hint: 'Check and add questions' },
    { num: 3, title: 'Configure Quiz', hint: 'Title, timing, marking' },
    isEdit ? { num: 4, title: 'Preview & Save', hint: 'Check & save' } : { num: 4, title: 'Preview & Publish', hint: 'Check & publish' },
  ];

  // What still has to be put right on a step, or '' when it is complete.
  const stepProblem = (step) => {
    if (step === 1) {
      if (selectedBundleCount === 0) return 'Please select at least one bundle to continue.';
      if (!selectedBundlesReady) return 'The selected bundles are still loading, or one failed to load.';
    }
    if (step === 2) {
      if (totalQuestions === 0) return 'Add at least one question to the quiz.';
      if (customQuestions.some(q => !q.correctAnswer)) return 'Set the correct answer for every custom question.';
    }
    if (step === 3) {
      if (!title) return 'Quiz title is required.';
      if (titleError) return titleError;
      if (durationError) return durationError;
      if (marksError) return marksError;
    }
    return '';
  };

  // The first incomplete step before `target`: moving forward (by Next or by
  // the step bar) and publishing both go through every earlier step.
  const firstProblemBefore = (target) => {
    for (let step = 1; step < target; step += 1) {
      const message = stepProblem(step);
      if (message) return { step, message };
    }
    return null;
  };

  // True when the way to `target` is clear; otherwise says why and opens the step to fix.
  const stepsCompleteBefore = (target) => {
    const problem = firstProblemBefore(target);
    if (!problem) return true;
    showToast(problem.step === 1 ? 'info' : 'error', problem.step === 1 ? 'Info' : `Step ${problem.step} is not complete`, problem.message);
    if (problem.step !== currentStep) setCurrentStep(problem.step);
    return false;
  };

  const goToStep = (s) => {
    if (s > currentStep && !stepsCompleteBefore(s)) return;
    setCurrentStep(s);
  };
  const nextStep = () => goToStep(Math.min(4, currentStep + 1));
  const prevStep = () => { if (currentStep > 1) goToStep(currentStep - 1); };

  /* ── Custom questions upload ── */
  const handleCustomImageUpload = (e) => {
    const files = e.target.files;
    if (!files) return;
    Array.from(files).forEach(file => {
      if (!file.type.startsWith('image/')) { showToast('info', 'Info', `"${file.name}" is not an image.`); return; }
      if (file.size > 10 * 1024 * 1024) { showToast('info', 'Info', `"${file.name}" exceeds 10MB.`); return; }
      const reader = new FileReader();
      reader.onload = () => {
        customSeqRef.current += 1;
        setCustomQuestions(prev => [...prev, {
          key: `custom-${customSeqRef.current}`,
          imageData: reader.result,
          correctAnswer: '',
          level: '',
          fileName: file.name,
          serverId: null,
        }]);
      };
      reader.readAsDataURL(file);
    });
    e.target.value = '';
  };

  /* ── Remove question ── */
  const removeQuestion = (idx, type) => {
    clearServerErrors();
    if (type === 'batch') {
      const q = questionsFromBundles[idx];
      if (q) setRemovedQuestionIds(prev => [...prev, q.id]);
    } else {
      setCustomQuestions(prev => prev.filter((_, i) => i !== idx));
    }
  };

  const [submitting, setSubmitting] = useState(false);

  /* ── Publish ── */
  // Custom questions are stored in the practice question bank first (in a
  // bundle of their own), then the quiz is created from the question ids.
  const uploadCustomQuestions = async () => {
    const pending = customQuestions.filter(q => !q.serverId);
    if (pending.length === 0) return customQuestions;
    if (!customBundleIdRef.current) {
      customBundleIdRef.current = await createQuestionBundle(`${quizConfig.title.trim()} — custom questions`);
    }
    const uploaded = [];
    for (const q of customQuestions) {
      if (q.serverId) { uploaded.push(q); continue; }
      const { id } = await addPracticeQuestion({
        questionSetReferenceNumber: customBundleIdRef.current,
        imageData: q.imageData,
        questionType: 'MCQ',
        answerType: 'SINGLE_CORRECT',
        questionMode: 'IMAGE',
        answerValue: q.correctAnswer,
        level: LEVEL_CODES[q.level] || 0,
        // Written and keyed by the admin in this wizard: there is nothing left to verify.
        verified: 1,
      });
      const saved = { ...q, serverId: id };
      uploaded.push(saved);
      // Record each upload as it lands so a failure part-way is not repeated.
      setCustomQuestions(prev => prev.map(cq => (cq.key === q.key ? saved : cq)));
    }
    return uploaded;
  };

  // Bundle questions that need a second look before the quiz goes out. Custom
  // questions are not in the bank yet; their answer is required in step 2.
  const unverifiedQuestions = questionsFromBundles.filter(q => !q.verified);
  const answerlessQuestions = questionsFromBundles.filter(q => !q.answer);

  // Field messages from the API: shown beside the fields, on the step that has them.
  const showServerErrors = (e) => {
    const fields = Object.fromEntries(Object.entries(e.fields || {}).map(([k, v]) => [k, Array.isArray(v) ? v.join(' ') : String(v)]));
    setServerErrors(fields);
    const names = Object.keys(fields);
    showToast('error', 'The quiz was not published', names.length > 1 ? Object.values(fields).join(' ') : e.message);
    if (names.length > 0) setCurrentStep(names.every(name => SERVER_FIELD_STEP[name] === 2) ? 2 : 3);
  };

  const [published, setPublished] = useState(false);

  const publishQuiz = async () => {
    if (submitting) return;
    // Every step again, however this step was reached.
    if (!stepsCompleteBefore(4)) return;

    // One confirmation. Questions that are not verified, or that no student
    // can score on, are named in it; nothing is uploaded or created before it.
    const concerns = [];
    if (unverifiedQuestions.length > 0) {
      concerns.push(`${questionsAre(unverifiedQuestions.length, 'is not verified', 'are not verified')} (${idList(unverifiedQuestions.map(q => q.id))}).`);
    }
    if (answerlessQuestions.length > 0) {
      concerns.push(`${questionsAre(answerlessQuestions.length, 'has no answer key', 'have no answer key')} (${idList(answerlessQuestions.map(q => q.id))}), so students cannot score on ${answerlessQuestions.length === 1 ? 'it' : 'them'}.`);
    }
    if (isEdit && droppedQuestions.length > 0) {
      concerns.push(`${questionsAre(droppedQuestions.length, 'of this quiz is', 'of this quiz are')} no longer in the question bank (${idList(droppedQuestions.map(q => q.qi))}) and will be left out.`);
    }
    const sittingsNote = 'Sittings already planned for this quiz will use the changes.';
    const confirmed = concerns.length > 0
      ? await confirmDialog({
        title: answerlessQuestions.length > 0 ? 'Questions Without an Answer Key' : (unverifiedQuestions.length > 0 ? 'Unverified Questions' : 'Save Changes'),
        message: isEdit
          ? `${concerns.join('\n')}\n\nSave the quiz anyway? ${sittingsNote}`
          : `${concerns.join('\n')}\n\nPublish the quiz anyway? Students can take it once you add it to their batch.`,
        confirmLabel: isEdit ? 'Save Anyway' : 'Publish Anyway',
        confirmIcon: isEdit ? 'ti-check' : 'ti-share',
        danger: answerlessQuestions.length > 0,
        defaultCancel: true,
      })
      : await confirmDialog(isEdit
        ? { title: 'Save Changes', message: `Save the changes to this quiz? ${sittingsNote}`, confirmLabel: 'Save Changes', confirmIcon: 'ti-check' }
        : { title: 'Publish Quiz', message: 'Publish this quiz? Next you add it to the batches that should take it; until then no student can open it.', confirmLabel: 'Publish', confirmIcon: 'ti-share' });
    if (!confirmed) return;

    setSubmitting(true);
    try {
      const customs = await uploadCustomQuestions();
      const questionIds = [...questionsFromBundles.map(q => q.id), ...customs.map(q => q.serverId)];
      const payload = {
        title,
        brief: quizConfig.description || '',
        // Not set in the wizard: a quiz being edited keeps its own.
        terms: isEdit ? keptSettingsRef.current.terms : '',
        duration: durationValue,
        totalQuestions: questionIds.length,
        markingScheme: marksPerQuestion,
        challengeQuestionAllowed: isEdit ? keptSettingsRef.current.challengeQuestionAllowed : 1,
        multipleAttemptsAllowed: quizConfig.allowMultipleAttempts ? 1 : 0,
        questionsData: questionIds.map((qi, i) => ({ o: i + 1, qi, ms: marksPerQuestion })),
      };
      const save = (options) => (isEdit ? updateQuiz(editId, payload, options) : createQuiz(payload, options));

      let created;
      try {
        // What the admin has just confirmed is not asked again by the server.
        created = await save({ skipVerification: unverifiedQuestions.length > 0 || answerlessQuestions.length > 0 });
      } catch (err) {
        const e = quizError(err);
        if (e.code === 'validation_error') { showServerErrors(e); return; }
        // A student started it, or a sitting opened, since the wizard was opened.
        if (e.code === 'quiz_locked') {
          await alertDialog({ title: 'This Quiz Cannot Be Edited Now', message: e.message });
          return;
        }
        // The bank changed since the questions were loaded (or a custom
        // question was saved unverified earlier): the server names them.
        if (e.code !== 'unverified_questions' && e.code !== 'questions_without_answer') throw err;
        const proceed = await confirmDialog({
          title: e.code === 'unverified_questions' ? 'Unverified Questions' : 'Questions Without an Answer Key',
          message: `${e.message}\n\n${isEdit ? 'Save' : 'Publish'} the quiz anyway?`,
          confirmLabel: isEdit ? 'Save Anyway' : 'Publish Anyway',
          confirmIcon: isEdit ? 'ti-check' : 'ti-share',
          danger: (e.extra?.withoutAnswer || []).length > 0,
          defaultCancel: true,
        });
        if (!proceed) return;
        try {
          created = await save({ skipVerification: true });
        } catch (retryErr) {
          const retry = quizError(retryErr);
          if (retry.code === 'quiz_locked') {
            await alertDialog({ title: 'This Quiz Cannot Be Edited Now', message: retry.message });
            return;
          }
          if (retry.code !== 'validation_error') throw retryErr;
          showServerErrors(retry);
          return;
        }
      }

      setPublished(true);
      if (isEdit) {
        showToast('success', 'Saved', 'The quiz was saved.');
        setTimeout(() => navigate('/quiz-listing'), 1200);
        return;
      }
      showToast('success', 'Published', created.uniqueID ? `Quiz published. Unique ID: ${created.uniqueID}` : 'Quiz published.');
      // On to the next step: adding the quiz to a batch schedule.
      setTimeout(() => navigate(created.id ? `/quiz-listing?addToBatch=${created.id}` : '/quiz-listing'), 1200);
    } catch (err) {
      showToast('error', isEdit ? 'Save failed' : 'Publish failed', quizError(err).message);
    } finally {
      setSubmitting(false);
    }
  };

  /* ── Leaving with a half-built quiz asks first ── */
  const sameBundles = selectedBundleIds.length === initialBundleIds.length && selectedBundleIds.every(id => initialBundleIds.includes(id));
  // Editing: what the wizard holds, compared with the quiz as it was opened.
  const editSignature = JSON.stringify([
    questionsFromBundles.map(q => q.id), customQuestions.length, quizConfig.title, quizConfig.description,
    String(quizConfig.duration), quizConfig.markingScheme, String(quizConfig.customMarks), quizConfig.allowMultipleAttempts,
  ]);
  const [editBaselineSignature, setEditBaselineSignature] = useState(null);
  useEffect(() => {
    if (editBaseline !== null && editBaselineSignature === null) setEditBaselineSignature(editSignature);
  }, [editBaseline, editBaselineSignature, editSignature]);
  const dirty = !published && (isEdit
    ? editBaselineSignature !== null && editSignature !== editBaselineSignature
    : (
      !sameBundles || removedQuestionIds.length > 0 || customQuestions.length > 0
      || quizConfig.title.trim() !== '' || quizConfig.description.trim() !== ''
    ));

  const askingToLeaveRef = useRef(false);
  const leaveConfirmedRef = useRef(false);
  const confirmLeave = useCallback(() => confirmDialog(isEdit ? {
    title: 'Leave Without Saving',
    message: 'Your changes to this quiz have not been saved. If you leave now, they will be lost.',
    confirmLabel: 'Leave',
    cancelLabel: 'Stay',
    danger: true,
    defaultCancel: true,
  } : {
    title: 'Leave Quiz Creation',
    message: 'This quiz has not been published. If you leave now, everything you have set up here will be lost.',
    confirmLabel: 'Leave',
    cancelLabel: 'Stay',
    danger: true,
    defaultCancel: true,
  }), [isEdit]);
  const leaveTo = useCallback(async (to) => {
    if (askingToLeaveRef.current) return;
    if (dirty && !leaveConfirmedRef.current) {
      askingToLeaveRef.current = true;
      const leave = await confirmLeave();
      askingToLeaveRef.current = false;
      if (!leave) return;
      leaveConfirmedRef.current = true;
    }
    navigate(to);
  }, [dirty, navigate, confirmLeave]);

  // The browser's Back and Forward buttons, and navigation started by the
  // shell (Spotlight search, the logo, the profile menu), ask first too.
  const markLeaveConfirmed = useCallback(() => { leaveConfirmedRef.current = true; }, []);
  useLeaveGuard(dirty, confirmLeave, markLeaveConfirmed);

  useEffect(() => {
    if (!dirty) return undefined;
    // Closing the tab, reloading, or typing another address.
    const warn = (event) => { event.preventDefault(); event.returnValue = ''; };
    // Links to other pages of the console (the sidebar): the router has no
    // way to hold a navigation, so the click is caught before it reaches it.
    const onLinkClick = (event) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
      if (!link || (link.target && link.target !== '_self') || link.hasAttribute('download')) return;
      const url = new URL(link.href, window.location.href);
      if (url.origin !== window.location.origin || url.pathname === window.location.pathname) return;
      event.preventDefault();
      event.stopPropagation();
      leaveTo(`${url.pathname}${url.search}${url.hash}`);
    };
    window.addEventListener('beforeunload', warn);
    document.addEventListener('click', onLinkClick, true);
    return () => {
      window.removeEventListener('beforeunload', warn);
      document.removeEventListener('click', onLinkClick, true);
    };
  }, [dirty, leaveTo]);

  /* ─── Marking Scheme Label ─── */
  const markingLabel = `+${marksPerQuestion} per correct answer, no negative marking`;

  const pageHeader = (
    <div data-page-header="" style={sty.pageHeader}>
      <div>
        <h2 style={{ margin: '0 0 8px 0', fontSize: '28px', fontWeight: 600, color: 'white' }}>
          <Icon className={`ti ${isEdit ? 'ti-pencil' : 'ti-clipboard'}`} style={{ marginRight: '8px' }} />{isEdit ? 'Edit Quiz' : 'Quiz Creation'}
        </h2>
        <p style={{ margin: 0, opacity: 0.9, fontSize: '14px', color: 'rgba(255,255,255,0.9)' }}>
          {isEdit
            ? `${editState?.quiz?.title ? `${editState.quiz.title}: ` : ''}change the questions and settings, then save the quiz in place`
            : 'Create and configure quizzes from your question bundles'}
        </p>
      </div>
      <button onClick={() => leaveTo('/quiz-listing')} style={{ background: 'rgba(255,255,255,0.15)', color: 'white', border: '1px solid rgba(255,255,255,0.3)', padding: '10px 18px', borderRadius: '6px', fontWeight: 600, cursor: 'pointer', fontSize: '14px', display: 'flex', alignItems: 'center', gap: '8px' }}>
        <Icon className="ti ti-arrow-left" /> Back to Quiz Listing
      </button>
    </div>
  );

  // Editing: nothing to change until the saved quiz is in (or when it can no longer be edited).
  if (isEdit && (editState?.status !== 'ready' || editBaseline === null)) {
    const failed = editState?.status === 'error' || editState?.status === 'blocked';
    const failedBundle = initialBundleIds.find(id => bundleQuestions[id]?.status === 'error');
    const bundlesFailed = editState?.status === 'ready' && (bundlesError || (failedBundle != null ? bundleQuestions[failedBundle].error : ''));
    return (
      <div className="container-fluid" style={{ paddingTop: '1%' }}>
        {pageHeader}
        <div style={{ ...sty.sectionCard, textAlign: 'center', color: 'var(--muted)', padding: '40px' }}>
          <Icon className={`ti ${failed || bundlesFailed ? 'ti-alert' : 'ti-reload'}`} style={{ fontSize: '40px', marginBottom: '15px', display: 'block' }} />
          {editState?.status === 'blocked' ? (
            <>
              <p style={{ fontSize: '16px', marginBottom: '10px', color: 'var(--ink)' }}>This quiz cannot be edited</p>
              <p role="alert" style={{ fontSize: '14px' }}>{editState.message}</p>
              <button type="button" onClick={() => navigate('/quiz-listing')} style={sty.retryBtn}><Icon className="ti ti-arrow-left" /> Back to Quiz Listing</button>
            </>
          ) : editState?.status === 'error' || bundlesFailed ? (
            <>
              <p style={{ fontSize: '16px', marginBottom: '10px', color: 'var(--ink)' }}>Could not open the quiz</p>
              <p role="alert" style={{ fontSize: '14px' }}>{editState?.status === 'error' ? editState.message : bundlesFailed}</p>
              <button
                type="button"
                onClick={() => {
                  if (editState?.status === 'error') loadQuizToEdit();
                  else if (bundlesError) loadBundles();
                  else loadBundleQuestions(failedBundle);
                }}
                style={sty.retryBtn}
              >
                <Icon className="ti ti-reload" /> Retry
              </button>
            </>
          ) : (
            <p style={{ fontSize: '14px' }}>Opening the quiz…</p>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="container-fluid" style={{ paddingTop: '1%' }}>
      <input ref={customFileRef} type="file" accept="image/*" multiple style={{ display: 'none' }} onChange={handleCustomImageUpload} />

      {/* ═══ Page Header ═══ */}
      {pageHeader}

      {/* ═══ Step Navigation ═══ */}
      <WizardStepper
        steps={steps.map(st => ({ key: st.num, label: st.title, hint: st.hint }))}
        current={currentStep - 1}
        onSelect={i => goToStep(i + 1)}
      />

      {/* ═══ Step 1: Select Questions from Bundles ═══ */}
      {currentStep === 1 && (
        <>
          <div style={sty.sectionCard}>
            <div style={sty.sectionTitle}><Icon className="ti ti-package" style={{ marginRight: '8px' }} />Select Question Bundles</div>
            {bundlesLoading ? (
              <div style={{ padding: '40px', textAlign: 'center', color: 'var(--muted)' }}>
                <Icon className="ti ti-reload" style={{ fontSize: '32px', marginBottom: '15px', display: 'block' }} />
                <p style={{ fontSize: '14px' }}>Loading question bundles…</p>
              </div>
            ) : bundlesError ? (
              <div className="is-plain"><StateBlock error title="Could not load question bundles" onRetry={loadBundles}>{bundlesError}</StateBlock></div>
            ) : availableBundles.length === 0 ? (
              <div className="is-plain">
                <StateBlock icon="ti-package" title="No bundles available"
                  action={<button type="button" onClick={() => navigate('/practice-questions')}><Icon className="ti ti-upload" /> Go to Practice Questions</button>}>
                  Upload questions on the Practice Questions page first.
                </StateBlock>
              </div>
            ) : (
              <div>
                <p style={{ marginBottom: '20px', color: 'var(--muted)' }}>Click on a bundle to select or deselect it for this quiz</p>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: '15px', marginBottom: '20px' }}>
                  {availableBundles.map(bundle => {
                    const sel = selectedBundleIds.includes(bundle.id);
                    const loaded = bundleQuestions[bundle.id];
                    return (
                      <div key={bundle.id} onClick={() => toggleBundle(bundle.id)} style={{ border: `2px solid ${sel ? '#005f73' : '#e2e8f0'}`, borderRadius: '6px', padding: '15px', cursor: 'pointer', transition: 'all 0.2s', background: sel ? 'var(--info-bg)' : 'var(--panel)' }}>
                        <div style={{ display: 'flex', alignItems: 'center', marginBottom: '10px' }}>
                          <input type="checkbox" checked={sel} onChange={() => toggleBundle(bundle.id)} onClick={e => e.stopPropagation()} style={{ width: '18px', height: '18px', cursor: 'pointer', marginRight: '10px' }} />
                          <strong style={{ fontSize: '15px' }}>{bundle.title || `Bundle ${bundle.id}`}</strong>
                        </div>
                        <div style={{ fontSize: '13px', color: 'var(--muted)' }}>
                          {sel && loaded?.status === 'loading' && <div><Icon className="ti ti-reload" /> Loading questions…</div>}
                          {sel && loaded?.status === 'ready' && <div><Icon className="ti ti-files" /> {loaded.rows.length} question(s)</div>}
                          {sel && loaded?.status === 'error' && (
                            <div style={{ color: 'var(--danger)' }}>
                              <Icon className="ti ti-alert" /> {loaded.error}{' '}
                              <button type="button" onClick={e => { e.stopPropagation(); loadBundleQuestions(bundle.id); }} style={{ background: 'none', border: 'none', color: 'var(--brand-ink)', cursor: 'pointer', fontWeight: 600, padding: 0 }}>Retry</button>
                            </div>
                          )}
                          <div style={{ marginTop: '5px' }}><Icon className="ti ti-calendar" /> {fmtDate(bundle.createdAt)}</div>
                        </div>
                      </div>
                    );
                  })}
                </div>
                {selectedBundleCount > 0 ? (
                  <div style={{ marginTop: '20px', padding: '15px', background: 'var(--info-bg)', borderRadius: '6px', borderLeft: '4px solid var(--brand-ink)' }}>
                    <strong style={{ color: 'var(--brand-ink)' }}><Icon className="ti ti-check" /> Selected: </strong>
                    <span>{selectedBundleCount} bundle(s){selectedBundlesReady ? `, ${totalQuestionsFromBundles} question(s) ready` : ''}</span>
                  </div>
                ) : (
                  <div style={{ marginTop: '20px', padding: '15px', background: 'var(--warning-bg)', borderRadius: '6px', borderLeft: '4px solid #ffc107' }}>
                    <strong style={{ color: 'var(--warning)' }}><Icon className="ti ti-alert-triangle" /> No bundles selected: </strong>
                    <span style={{ color: 'var(--warning)' }}>Please select at least one bundle to continue</span>
                  </div>
                )}
              </div>
            )}
          </div>
        </>
      )}

      {/* ═══ Step 2: Review & Add Custom Questions ═══ */}
      {currentStep === 2 && (
        <>
          <div style={sty.sectionCard}>
            <div style={sty.sectionTitle}><Icon className="ti ti-list" style={{ marginRight: '8px' }} />Questions from Bundles ({questionsFromBundles.length})</div>
            {isEdit && droppedQuestions.length > 0 && (
              <div role="alert" style={{ padding: '12px 15px', background: 'var(--warning-bg)', borderLeft: '4px solid #ffc107', borderRadius: '4px', marginBottom: '15px', color: 'var(--warning)', fontSize: '13px' }}>
                <Icon className="ti ti-alert" /> {questionsAre(droppedQuestions.length, 'of this quiz is', 'of this quiz are')} no longer in the question bank ({idList(droppedQuestions.map(q => q.qi))}): {droppedQuestions.length === 1 ? 'its bundle was' : 'their bundles were'} removed, so {droppedQuestions.length === 1 ? 'it' : 'they'} will be left out when you save.
              </div>
            )}
            {(serverErrors.questionsData || serverErrors.totalQuestions) && (
              <div role="alert" style={{ padding: '12px 15px', background: 'var(--danger-bg)', borderLeft: '4px solid var(--danger)', borderRadius: '4px', marginBottom: '15px', color: 'var(--danger)', fontSize: '13px', fontWeight: 600 }}>
                <Icon className="ti ti-alert" /> {[serverErrors.questionsData, serverErrors.totalQuestions].filter(Boolean).join(' ')}
              </div>
            )}
            {(unverifiedQuestions.length > 0 || answerlessQuestions.length > 0) && (
              <div style={{ padding: '12px 15px', background: 'var(--warning-bg)', borderLeft: '4px solid #ffc107', borderRadius: '4px', marginBottom: '15px', color: 'var(--warning)', fontSize: '13px' }}>
                <Icon className="ti ti-alert" />{' '}
                {[
                  unverifiedQuestions.length > 0 ? `${questionsAre(unverifiedQuestions.length, 'is not verified', 'are not verified')}.` : '',
                  answerlessQuestions.length > 0 ? `${questionsAre(answerlessQuestions.length, 'has no answer key', 'have no answer key')}, so students cannot score on ${answerlessQuestions.length === 1 ? 'it' : 'them'}.` : '',
                ].filter(Boolean).join(' ')}{' '}
                Open a question to check it, remove it, or set its answer in Practice Questions. You will be asked to confirm before publishing.
              </div>
            )}
            {questionsFromBundles.length > 0 ? (
              <div style={{ maxHeight: '600px', overflowY: 'auto' }}>
                {questionsFromBundles.map((q, idx) => {
                  const open = previewIds.includes(q.id);
                  const solutionUrl = /^https?:\/\//i.test(q.solutionUrl || '') ? q.solutionUrl : null;
                  return (
                    <div key={q.id} style={{ background: 'var(--panel)', border: '1px solid var(--line)', borderRadius: '6px', padding: '15px', marginBottom: '15px' }}>
                      <div style={{ display: 'flex', gap: '15px' }}>
                        <div style={{ flex: 1 }}>
                          <div style={{ marginBottom: '8px' }}>
                            <span style={{ display: 'inline-block', padding: '4px 8px', borderRadius: '4px', fontSize: '11px', fontWeight: 600, marginRight: '5px', background: 'var(--info-bg)', color: 'var(--brand-ink)' }}><Icon className="ti ti-package" /> {bundleTitle(q.bundleId)}</span>
                            <strong>Question #{q.id}</strong>
                            <span style={{ display: 'inline-block', padding: '4px 8px', borderRadius: '4px', fontSize: '11px', fontWeight: 600, marginLeft: '8px', background: q.verified ? 'var(--success-bg)' : 'var(--warning-bg)', color: q.verified ? 'var(--teal-32)' : 'var(--warning)' }}>{q.verified ? 'Verified' : 'Unverified'}</span>
                            {q.answer
                              ? <span style={{ display: 'inline-block', padding: '4px 8px', borderRadius: '4px', fontSize: '11px', fontWeight: 600, marginLeft: '8px', background: 'var(--line)', color: 'var(--ink)' }}>Answer: {q.answer}</span>
                              : <span style={{ display: 'inline-block', padding: '4px 8px', borderRadius: '4px', fontSize: '11px', fontWeight: 600, marginLeft: '8px', background: 'var(--danger-bg)', color: 'var(--danger)' }}>No answer key</span>}
                          </div>
                          <div style={{ fontSize: '12px', color: 'var(--muted)', marginBottom: '8px' }}>
                            Level: <strong>{q.level || 'Not set'}</strong> • Subject: <strong>{q.subject || 'Not set'}</strong> • Chapter: <strong>{q.chapter || 'Not set'}</strong>
                          </div>
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                          <button type="button" aria-expanded={open} onClick={() => togglePreview(q.id)} style={{ padding: '4px 8px', fontSize: '11px', background: 'var(--panel)', color: 'var(--brand-ink)', border: '1px solid var(--brand-ink)', borderRadius: '4px', cursor: 'pointer' }}>
                            <Icon className="ti ti-eye" /> {open ? 'Hide question' : 'View question'}
                          </button>
                          <button type="button" onClick={() => removeQuestion(idx, 'batch')} style={{ padding: '4px 8px', fontSize: '11px', background: '#d1174a', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer' }}>
                            <Icon className="ti ti-trash" /> Remove
                          </button>
                        </div>
                      </div>
                      {open && (
                        <div style={{ marginTop: '10px', padding: '15px', background: 'var(--surface-sunken)', border: '1px solid var(--line)', borderRadius: '6px' }}>
                          {q.imageUrl ? (
                            <div style={{ display: 'flex', justifyContent: 'center' }}>
                              <img src={q.imageUrl} alt={`Question ${q.id}`} style={{ maxWidth: '100%', height: 'auto', maxHeight: '600px', border: '1px solid var(--line)', borderRadius: '6px', background: 'var(--panel)' }} />
                            </div>
                          ) : q.text ? (
                            <div style={{ fontSize: '14px', color: 'var(--ink)', whiteSpace: 'pre-wrap', lineHeight: 1.6 }}><LatexText text={q.text} /></div>
                          ) : (
                            <div style={{ fontSize: '13px', color: 'var(--muted)' }}>This question has no image or text stored.</div>
                          )}
                          <div style={{ marginTop: '12px', fontSize: '13px', color: 'var(--ink)' }}>
                            {q.answer
                              ? <>Marked answer: <strong>{q.answer}</strong></>
                              : <span style={{ color: 'var(--danger)', fontWeight: 600 }}>No answer is stored for this question, so students cannot score on it.</span>}
                            {' • '}{q.verified ? 'Verified' : 'Not verified yet'}
                          </div>
                          {solutionUrl && (
                            <details style={{ marginTop: '10px' }}>
                              <summary style={{ cursor: 'pointer', fontSize: '13px', fontWeight: 600, color: 'var(--brand-ink)' }}><Icon className="ti ti-light-bulb" /> Show solution</summary>
                              <div style={{ display: 'flex', justifyContent: 'center', marginTop: '10px' }}>
                                <img src={solutionUrl} alt={`Solution to question ${q.id}`} style={{ maxWidth: '100%', height: 'auto', maxHeight: '600px', border: '1px solid var(--line)', borderRadius: '6px', background: 'var(--panel)' }} />
                              </div>
                            </details>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div style={{ padding: '20px', textAlign: 'center', color: 'var(--muted)' }}>No questions from selected bundles.</div>
            )}
            {removedQuestions.length > 0 && (
              <div style={{ marginTop: '15px', padding: '15px', background: 'var(--surface-sunken)', border: '1px dashed var(--blue-87)', borderRadius: '6px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                  <strong style={{ fontSize: '14px', color: 'var(--ink)' }}><Icon className="ti ti-trash" /> Removed from this quiz ({removedQuestions.length})</strong>
                  <button type="button" onClick={() => restoreQuestions(removedQuestions.map(q => q.id))} style={{ padding: '4px 10px', fontSize: '12px', background: 'var(--panel)', color: 'var(--brand-ink)', border: '1px solid var(--brand-ink)', borderRadius: '4px', cursor: 'pointer', fontWeight: 600 }}>
                    <Icon className="ti ti-back-left" /> Restore all
                  </button>
                </div>
                {removedQuestions.map(q => (
                  <div key={q.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', padding: '8px 0', borderTop: '1px solid var(--line)', fontSize: '13px', color: 'var(--muted)' }}>
                    <span><strong style={{ color: 'var(--ink)' }}>Question #{q.id}</strong> • {bundleTitle(q.bundleId)}</span>
                    <button type="button" onClick={() => restoreQuestions([q.id])} style={{ padding: '4px 10px', fontSize: '12px', background: 'var(--panel)', color: 'var(--brand-ink)', border: '1px solid var(--brand-ink)', borderRadius: '4px', cursor: 'pointer' }}>
                      <Icon className="ti ti-back-left" /> Restore
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div style={sty.sectionCard}>
            <div style={sty.sectionTitle}><Icon className="ti ti-plus" style={{ marginRight: '8px' }} />Add Custom Questions</div>
            <div onClick={() => customFileRef.current?.click()} style={{ border: '2px dashed var(--brand-ink)', borderRadius: '8px', padding: '40px', textAlign: 'center', cursor: 'pointer', transition: 'all 0.2s' }} onMouseEnter={e => e.currentTarget.style.background = '#f0f8fa'} onMouseLeave={e => e.currentTarget.style.background = 'white'}>
              <Icon className="ti ti-image" style={{ fontSize: '48px', color: 'var(--brand-ink)', marginBottom: '15px', display: 'block' }} />
              <div style={{ fontSize: '16px', fontWeight: 600, color: 'var(--ink)', marginBottom: '8px' }}>Upload Custom Question Images</div>
              <div style={{ fontSize: '14px', color: 'var(--muted)' }}>Click to browse for image files</div>
              <div style={{ fontSize: '12px', color: '#94a3b8', marginTop: '8px' }}>Supported formats: JPG, PNG • Maximum 10MB per image • Saved to the practice question bank when the quiz is published</div>
            </div>

            {customQuestions.length > 0 && (
              <div style={{ marginTop: '20px' }}>
                <h5 style={{ marginBottom: '15px', color: 'var(--ink)' }}>Custom Questions ({customQuestions.length})</h5>
                <div style={{ maxHeight: '500px', overflowY: 'auto' }}>
                  {customQuestions.map((q, idx) => (
                    <div key={q.key} style={{ background: 'var(--panel)', border: '1px solid var(--line)', borderRadius: '6px', padding: '15px', marginBottom: '15px', display: 'flex', gap: '15px' }}>
                      {q.imageData && <img src={q.imageData} alt={`CQ${idx + 1}`} style={{ width: '150px', height: '150px', objectFit: 'cover', borderRadius: '4px', border: '1px solid var(--line)' }} />}
                      <div style={{ flex: 1 }}>
                        <div style={{ marginBottom: '8px' }}>
                          <span style={{ display: 'inline-block', padding: '4px 8px', borderRadius: '4px', fontSize: '11px', fontWeight: 600, marginRight: '5px', background: 'var(--warning-bg)', color: 'var(--warning)' }}><Icon className="ti ti-image" /> Custom</span>
                          <strong>{q.fileName}</strong>
                        </div>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '10px', marginTop: '10px' }}>
                          <div>
                            <label style={{ fontSize: '11px', color: 'var(--muted)' }}>Correct Answer *</label>
                            <Select value={q.correctAnswer} disabled={Boolean(q.serverId)} onChange={e => setCustomQuestions(prev => prev.map((cq, i) => i === idx ? { ...cq, correctAnswer: e.target.value } : cq))} className="form-control" style={{ padding: '5px', fontSize: '13px' }}>
                              <option value="">Select</option>
                              <option value="A">A</option><option value="B">B</option><option value="C">C</option><option value="D">D</option>
                            </Select>
                          </div>
                          <div>
                            <label style={{ fontSize: '11px', color: 'var(--muted)' }}>Level</label>
                            <Select value={q.level} disabled={Boolean(q.serverId)} onChange={e => setCustomQuestions(prev => prev.map((cq, i) => i === idx ? { ...cq, level: e.target.value } : cq))} className="form-control" style={{ padding: '5px', fontSize: '13px' }}>
                              <option value="">Not set</option>
                              <option value="Easy">Easy</option><option value="Medium">Medium</option><option value="Hard">Hard</option>
                            </Select>
                          </div>
                        </div>
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                        <button onClick={() => removeQuestion(idx, 'custom')} style={{ padding: '4px 8px', fontSize: '11px', background: '#d1174a', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer' }}>
                          <Icon className="ti ti-trash" /> Remove
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

        </>
      )}

      {/* ═══ Step 3: Configure Quiz ═══ */}
      {currentStep === 3 && (
        <>
          {/* Quiz Details */}
          <div style={sty.sectionCard}>
            <div style={sty.sectionTitle}><Icon className="ti ti-settings" style={{ marginRight: '8px' }} />Quiz Details</div>
            <div style={sty.formGrid}>
              <div style={sty.formGroup}>
                <label style={sty.formLabel}><Icon className="ti ti-clipboard" /> Quiz Title *</label>
                <input type="text" value={quizConfig.title} onChange={e => upd('title', e.target.value)} placeholder="e.g., NEET Mock Test 2024" maxLength={MAX_TITLE_LENGTH} style={sty.formInput} />
                {(titleError || serverErrors.title) && <div role="alert" style={sty.fieldError}>{titleError || serverErrors.title}</div>}
              </div>
              <div style={sty.formGroup}>
                <label style={sty.formLabel}><Icon className="ti ti-timer" /> Total Duration (minutes) *</label>
                <input type="number" value={quizConfig.duration} onChange={e => upd('duration', e.target.value)} placeholder="e.g., 180" min="1" max={MAX_DURATION_MINUTES} step="1" style={sty.formInput} />
                {(durationError || serverErrors.duration) && <div role="alert" style={sty.fieldError}>{durationError || serverErrors.duration}</div>}
              </div>
            </div>
            <div style={sty.formGroup}>
              <label style={sty.formLabel}><Icon className="ti ti-text" /> Description</label>
              <textarea value={quizConfig.description} onChange={e => upd('description', e.target.value)} placeholder="Optional description for students" style={{ ...sty.formInput, resize: 'vertical', minHeight: '80px' }} />
            </div>
          </div>

          {/* Marking Scheme */}
          <div style={sty.sectionCard}>
            <div style={sty.sectionTitle}><Icon className="ti ti-check-box" style={{ marginRight: '8px' }} />Marking Scheme</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '15px' }}>
              {[
                { key: 'four', title: '4 Marks per Question', icon: 'ti-check', details: '+4 marks for correct answer\n0 marks for incorrect answer\n0 marks for unanswered' },
                { key: 'one', title: '1 Mark per Question', icon: 'ti-check', details: '+1 mark for correct answer\n0 marks for incorrect answer\n0 marks for unanswered' },
                { key: 'custom', title: 'Custom Marks', icon: 'ti-pencil', details: 'Set the marks for a correct answer' },
              ].map(preset => (
                <div key={preset.key} onClick={() => upd('markingScheme', preset.key)} style={{ border: `2px solid ${quizConfig.markingScheme === preset.key ? '#005f73' : '#e2e8f0'}`, borderRadius: '6px', padding: '15px', cursor: 'pointer', transition: 'all 0.2s', background: quizConfig.markingScheme === preset.key ? 'var(--info-bg)' : 'var(--panel)' }}>
                  <div style={{ fontWeight: 600, color: 'var(--ink)', marginBottom: '8px' }}><Icon className={`ti ${preset.icon}`} /> {preset.title}</div>
                  <div style={{ fontSize: '13px', color: 'var(--muted)', whiteSpace: 'pre-line' }}>{preset.details}</div>
                </div>
              ))}
            </div>
            {quizConfig.markingScheme === 'custom' && (
              <div style={{ marginTop: '20px', padding: '20px', background: 'var(--surface-sunken)', borderRadius: '6px' }}>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '15px' }}>
                  <div style={sty.formGroup}><label style={sty.formLabel}>Correct Answer Marks (whole number)</label><input type="number" min="1" max={MAX_MARKS_PER_QUESTION} step="1" value={quizConfig.customMarks} onChange={e => upd('customMarks', e.target.value)} style={sty.formInput} /></div>
                </div>
                {marksError && <div role="alert" style={{ ...sty.fieldError, marginTop: 0 }}>{marksError}</div>}
              </div>
            )}
            {serverErrors.markingScheme && <div role="alert" style={sty.fieldError}>{serverErrors.markingScheme}</div>}
            <div style={{ marginTop: '15px', fontSize: '12px', color: 'var(--muted)' }}>
              <Icon className="ti ti-info-alt" /> Quizzes have no negative marking: incorrect and unanswered questions score 0.
            </div>
          </div>

          {/* Attempts */}
          <div style={sty.sectionCard}>
            <div style={sty.sectionTitle}><Icon className="ti ti-reload" style={{ marginRight: '8px' }} />Attempts</div>
            <div style={{ padding: '15px', background: 'var(--surface-sunken)', borderRadius: '6px', border: '1px solid var(--line)' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '12px', cursor: 'pointer', margin: 0 }}>
                <input type="checkbox" checked={quizConfig.allowMultipleAttempts} onChange={e => upd('allowMultipleAttempts', e.target.checked)} style={{ width: '18px', height: '18px', cursor: 'pointer' }} />
                <span style={{ fontSize: '14px', color: 'var(--ink)' }}>
                  <strong>Allow Multiple Attempts for given Candidate</strong>
                  <span style={{ display: 'block', fontSize: '12px', color: 'var(--muted)', marginTop: '3px' }}>When enabled, candidates can retake this quiz while it is open to their batch</span>
                </span>
              </label>
            </div>
          </div>

          {/* Batches and schedule come after publishing */}
          <div style={sty.sectionCard}>
            <div style={{ padding: '15px', background: 'var(--brand-100)', borderLeft: '4px solid #17a2b8', borderRadius: '4px' }}>
              <strong style={{ color: 'var(--teal-41b)' }}><Icon className="ti ti-calendar" /> Batches, schedule and exam start codes</strong>
              <p style={{ margin: '8px 0 0 0', color: 'var(--teal-41b)', fontSize: '13px' }}>
                These are not set here. After publishing, use <strong>Add to Batch Schedule</strong> on the Quiz Listing to open the quiz to a batch for a day and time, with its own start code. The same quiz can be given to more batches later, at other times, without creating it again.
              </p>
            </div>
          </div>

        </>
      )}

      {/* ═══ Step 4: Preview & Publish ═══ */}
      {currentStep === 4 && (
        <>
          <div style={sty.sectionCard}>
            <div style={sty.sectionTitle}><Icon className="ti ti-eye" style={{ marginRight: '8px' }} />Quiz Preview</div>
            <div style={{ background: 'var(--surface-sunken)', padding: '20px', borderRadius: '6px', marginBottom: '20px' }}>
              <h3 style={{ margin: '0 0 15px 0', color: 'var(--ink)' }}>{quizConfig.title}</h3>
              {quizConfig.description && <p style={{ color: 'var(--muted)', marginBottom: '15px' }}>{quizConfig.description}</p>}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '20px' }}>
                <div><div style={{ fontSize: '12px', color: 'var(--muted)', marginBottom: '5px' }}>Total Questions</div><div style={{ fontSize: '24px', fontWeight: 600, color: 'var(--brand-ink)' }}>{totalQuestions}</div></div>
                <div><div style={{ fontSize: '12px', color: 'var(--muted)', marginBottom: '5px' }}>Duration</div><div style={{ fontSize: '24px', fontWeight: 600, color: 'var(--brand-ink)' }}>{quizConfig.duration} min</div></div>
                <div><div style={{ fontSize: '12px', color: 'var(--muted)', marginBottom: '5px' }}>Maximum Marks</div><div style={{ fontSize: '24px', fontWeight: 600, color: 'var(--brand-ink)' }}>{maxMarks}</div></div>
              </div>
              <div style={{ marginTop: '20px', paddingTop: '20px', borderTop: '1px solid var(--line)' }}>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '15px', fontSize: '13px' }}>
                  <div><strong>Marking Scheme:</strong> <span>{markingLabel}</span></div>
                  <div><strong>Multiple Attempts:</strong> {quizConfig.allowMultipleAttempts ? 'Allowed' : 'Not allowed'}</div>
                  <div><strong>Batches &amp; Schedule:</strong> {isEdit ? 'unchanged (set from the Quiz Listing)' : 'set after publishing'}</div>
                </div>
              </div>
            </div>
            <div style={{ background: 'var(--panel)', border: '1px solid var(--line)', borderRadius: '6px', padding: '20px' }}>
              <h5 style={{ margin: '0 0 15px 0' }}>Questions Breakdown</h5>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '15px', fontSize: '14px' }}>
                <div><Icon className="ti ti-package" style={{ color: 'var(--brand-ink)' }} /> <strong>From Bundles:</strong> {questionsFromBundles.length} questions</div>
                <div><Icon className="ti ti-image" style={{ color: 'var(--warning)' }} /> <strong>Custom Questions:</strong> {customQuestions.length} questions</div>
              </div>
            </div>
          </div>

          <div style={sty.sectionCard}>
            <div style={{ padding: '15px', background: 'var(--brand-100)', borderLeft: '4px solid #17a2b8', borderRadius: '4px' }}>
              <strong style={{ color: 'var(--teal-41b)' }}><Icon className="ti ti-info-alt" /> {isEdit ? 'Saving the Changes' : 'Next Steps'}</strong>
              {isEdit ? (
                <ul style={{ margin: '8px 0 0 20px', color: 'var(--teal-41b)', fontSize: '13px' }}>
                  <li>Click "Save Changes" to save the quiz in place; its unique ID stays {editState?.quiz?.uniqueID || 'the same'}</li>
                  <li>Sittings already planned for this quiz keep it and use the new questions and settings</li>
                  <li>Once a student attempts the quiz, or one of its sittings starts, it can no longer be edited</li>
                </ul>
              ) : (
              <ul style={{ margin: '8px 0 0 20px', color: 'var(--teal-41b)', fontSize: '13px' }}>
                <li>Click "Publish Quiz" to create the quiz; its unique ID is assigned automatically</li>
                <li>You are then taken to "Add to Batch Schedule": pick the batches, the day and time, and a start code for each</li>
                <li>Students of a batch can take the quiz only during the time set for that batch</li>
                <li>Review quiz attempts and results from the Quiz Listing page</li>
              </ul>
              )}
            </div>
          </div>

        </>
      )}
      {/* ═══ Wizard navigator (pinned to the bottom) ═══ */}
      <WizardFooter current={currentStep - 1} total={steps.length} onBack={prevStep}>
        {currentStep === 1 && (
          <button type="button" className="wz-btn primary" onClick={nextStep} disabled={selectedBundleCount === 0 || !selectedBundlesReady}>
            Next: Review Questions <Icon className="ti ti-arrow-right" />
          </button>
        )}
        {currentStep === 2 && (
          <button type="button" className="wz-btn primary" onClick={nextStep}>
            Next: Configure Quiz <Icon className="ti ti-arrow-right" />
          </button>
        )}
        {currentStep === 3 && (
          <button type="button" className="wz-btn primary" onClick={nextStep} disabled={!isConfigValid}>
            {isEdit ? 'Next: Preview & Save' : 'Next: Preview & Publish'} <Icon className="ti ti-arrow-right" />
          </button>
        )}
        {currentStep === 4 && (
          <button type="button" className="wz-btn primary" onClick={publishQuiz} disabled={submitting}>
            <Icon className={`ti ${submitting ? 'ti-reload' : 'ti-check'}`} /> {isEdit ? (submitting ? 'Saving…' : 'Save Changes') : (submitting ? 'Publishing…' : 'Publish Quiz')}
          </button>
        )}
      </WizardFooter>
    </div>
  );
}
