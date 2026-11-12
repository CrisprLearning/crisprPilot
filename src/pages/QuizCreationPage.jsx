import React, { useCallback, useEffect, useMemo, useState, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import ToastRegion from '../components/ToastRegion';
import {
  LEVEL_CODES, addPracticeQuestion, createQuestionBundle, createQuiz, listAllQuestionBundles,
  listAllStudentBatches, listBundleQuestions, quizError,
} from '../lib/quizApi';
import Icon from '../components/Icon';
import { confirmDialog } from '../components/DialogHost';
import { WizardFooter, WizardStepper } from '../components/Wizard';
import Select from '../components/Select';

/* Marks awarded per correct answer. The quiz engine has no negative marking:
   a wrong or unanswered question scores 0. */
const MARKING_PRESETS = { four: 4, one: 1 };

/* Convert a date (YYYY-MM-DD) + time (HH:MM) pair to a unix-seconds timestamp. */
function toUnixSeconds(dateVal, timeVal) {
  const t = new Date(`${dateVal}T${timeVal}`).getTime();
  return Number.isNaN(t) ? 0 : Math.floor(t / 1000);
}

/* ── Helpers ── */
function fmtDate(ts) { if (!ts) return '—'; const d = new Date(ts); const m = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']; return `${m[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`; }
function fmtDateTime(dateVal, timeVal) {
  if (!dateVal || !timeVal) return 'Not set';
  const d = new Date(`${dateVal}T${timeVal}`);
  if (isNaN(d.getTime())) return 'Invalid date';
  const m = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  let h = d.getHours(), min = d.getMinutes(), ap = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${m[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()} at ${h}:${String(min).padStart(2,'0')} ${ap}`;
}

/* ── Inline styles matching legacy CSS ── */
const sty = {
  pageHeader: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '30px', padding: '20px', background: 'linear-gradient(135deg, #006073 0%, #005a6b 100%)', borderRadius: '8px', color: 'white' },
  sectionCard: { background: 'white', padding: '25px', borderRadius: '8px', boxShadow: '0 1px 3px rgba(0,0,0,0.1)', marginBottom: '20px' },
  sectionTitle: { fontSize: '18px', fontWeight: 600, color: '#333', marginBottom: '20px', paddingBottom: '10px', borderBottom: '2px solid #e9ecef' },
  formGrid: { display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '20px' },
  formGroup: { marginBottom: '15px' },
  formLabel: { display: 'block', fontSize: '13px', fontWeight: 600, color: '#495057', marginBottom: '8px' },
  formInput: { width: '100%', padding: '10px 15px', border: '1px solid #ced4da', borderRadius: '4px', fontSize: '14px', boxSizing: 'border-box' },
  retryBtn: { marginTop: '15px', background: '#006073', color: 'white', border: 'none', padding: '10px 20px', borderRadius: '6px', cursor: 'pointer', fontWeight: 600 },
};

export default function QuizCreationPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const preselectedBundles = useMemo(
    () => (new URLSearchParams(location.search).get('bundlesSelected') || '').replace(/[\[\]\s]/g, '').split(',').filter(Boolean),
    [location.search],
  );

  const [currentStep, setCurrentStep] = useState(1);
  const [toasts, setToasts] = useState([]);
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

  // Student batches the quiz can be limited to (enrollment module).
  const [studentBatches, setStudentBatches] = useState([]);
  const [studentBatchesLoading, setStudentBatchesLoading] = useState(true);
  const [studentBatchesError, setStudentBatchesError] = useState('');
  const [limitedBatchIds, setLimitedBatchIds] = useState([]);

  const [customQuestions, setCustomQuestions] = useState([]);

  const [quizConfig, setQuizConfig] = useState(() => {
    const today = new Date();
    const tomorrow = new Date(today.getTime() + 86400000);
    return {
      title: '', description: '', duration: 180,
      markingScheme: 'four',
      customMarks: 2,
      startDate: today.toISOString().slice(0, 10), startTime: '09:00',
      endDate: tomorrow.toISOString().slice(0, 10), endTime: '18:00',
      allowMultipleAttempts: false,
    };
  });

  const showToast = useCallback((type, title, msg) => {
    const id = Date.now() + Math.random();
    setToasts(c => [...c, { id, type, title, message: msg }]);
    setTimeout(() => setToasts(c => c.filter(t => t.id !== id)), 5000);
  }, []);

  const upd = (field, val) => setQuizConfig(c => ({ ...c, [field]: val }));

  /* ── Load bundles and student batches ── */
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

  const loadStudentBatches = useCallback(async () => {
    setStudentBatchesLoading(true);
    setStudentBatchesError('');
    try {
      setStudentBatches(await listAllStudentBatches());
    } catch (err) {
      const message = quizError(err).message;
      setStudentBatches([]);
      setStudentBatchesError(message);
      showToast('error', 'Could not load batches', message);
    } finally {
      setStudentBatchesLoading(false);
    }
  }, [showToast]);

  useEffect(() => { loadBundles(); }, [loadBundles]);
  useEffect(() => { loadStudentBatches(); }, [loadStudentBatches]);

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

  // Pre-select the bundles named in the URL once the bundle list is in.
  const preselectedAppliedRef = useRef(false);
  useEffect(() => {
    if (preselectedAppliedRef.current || bundlesLoading || bundlesError || preselectedBundles.length === 0) return;
    preselectedAppliedRef.current = true;
    const ids = bundles.filter(b => preselectedBundles.includes(String(b.id))).map(b => b.id);
    setSelectedBundleIds(ids);
    ids.forEach(id => loadBundleQuestions(id));
  }, [bundles, bundlesLoading, bundlesError, preselectedBundles, loadBundleQuestions]);

  const toggleBundle = (bid) => {
    if (selectedBundleIds.includes(bid)) {
      setSelectedBundleIds(prev => prev.filter(id => id !== bid));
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
  const questionsFromBundles = useMemo(
    () => selectedBundleIds
      .flatMap(id => bundleQuestions[id]?.rows || [])
      .filter(q => !removedQuestionIds.includes(q.id)),
    [selectedBundleIds, bundleQuestions, removedQuestionIds]
  );

  const totalQuestions = questionsFromBundles.length + customQuestions.length;
  const totalQuestionsFromBundles = useMemo(
    () => selectedBundleIds.reduce((sum, id) => sum + (bundleQuestions[id]?.rows.length || 0), 0),
    [selectedBundleIds, bundleQuestions]
  );

  const marksPerQuestion = quizConfig.markingScheme === 'custom'
    ? Math.floor(Number(quizConfig.customMarks) || 0)
    : MARKING_PRESETS[quizConfig.markingScheme];
  const maxMarks = totalQuestions * marksPerQuestion;

  const isConfigValid = quizConfig.title && quizConfig.duration > 0 && marksPerQuestion >= 1 && quizConfig.startDate && quizConfig.startTime && quizConfig.endDate && quizConfig.endTime;

  /* ── Step Navigation ── */
  const steps = [
    { num: 1, title: 'Select Questions', hint: 'Pick question bundles' },
    { num: 2, title: 'Review & Add Custom', hint: 'Check and add questions' },
    { num: 3, title: 'Configure Quiz', hint: 'Title, timing, marking' },
    { num: 4, title: 'Preview & Publish', hint: 'Check & publish' },
  ];

  const validateStep = () => {
    if (currentStep === 1 && selectedBundleCount === 0) { showToast('info', 'Info', 'Please select at least one bundle to continue.'); return false; }
    if (currentStep === 1 && !selectedBundlesReady) { showToast('info', 'Info', 'The selected bundles are still loading, or one failed to load.'); return false; }
    return true;
  };

  const goToStep = (s) => {
    if (s > currentStep && !validateStep()) return;
    setCurrentStep(s);
  };
  const nextStep = () => { if (validateStep()) goToStep(Math.min(4, currentStep + 1)); };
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
      });
      const saved = { ...q, serverId: id };
      uploaded.push(saved);
      // Record each upload as it lands so a failure part-way is not repeated.
      setCustomQuestions(prev => prev.map(cq => (cq.key === q.key ? saved : cq)));
    }
    return uploaded;
  };

  const publishQuiz = async () => {
    if (submitting) return;
    if (!quizConfig.title.trim()) { showToast('error', 'Error', 'Quiz title is required.'); return; }
    if (totalQuestions === 0) { showToast('error', 'Error', 'Add at least one question.'); return; }
    if (customQuestions.some(q => !q.correctAnswer)) { showToast('error', 'Error', 'Set the correct answer for every custom question.'); return; }
    if (!(await confirmDialog({ title: 'Publish Quiz', message: 'Publish this quiz? Students will be able to access it.', confirmLabel: 'Publish', confirmIcon: 'ti-share' }))) return;

    setSubmitting(true);
    try {
      const customs = await uploadCustomQuestions();
      const questionIds = [...questionsFromBundles.map(q => q.id), ...customs.map(q => q.serverId)];
      const payload = {
        title: quizConfig.title.trim(),
        brief: quizConfig.description || '',
        terms: '',
        duration: Number(quizConfig.duration),
        totalQuestions: questionIds.length,
        markingScheme: marksPerQuestion,
        challengeQuestionAllowed: 1,
        multipleAttemptsAllowed: quizConfig.allowMultipleAttempts ? 1 : 0,
        quizLimitedToBatches: limitedBatchIds.map(Number),
        scheduledStart: toUnixSeconds(quizConfig.startDate, quizConfig.startTime),
        scheduledEnd: toUnixSeconds(quizConfig.endDate, quizConfig.endTime),
        questionsData: questionIds.map((qi, i) => ({ o: i + 1, qi, ms: marksPerQuestion })),
      };

      let created;
      try {
        created = await createQuiz(payload);
      } catch (err) {
        const e = quizError(err);
        if (e.code !== 'unverified_questions') throw err;
        const proceed = await confirmDialog({
          title: 'Unverified Questions',
          message: `${e.message}. Publish the quiz anyway?`,
          confirmLabel: 'Publish Anyway',
          confirmIcon: 'ti-share',
        });
        if (!proceed) return;
        created = await createQuiz(payload, { skipVerification: true });
      }

      showToast('success', 'Published', created.uniqueID ? `Quiz published. Unique ID: ${created.uniqueID}` : 'Quiz published.');
      setTimeout(() => navigate('/quiz-listing'), 1200);
    } catch (err) {
      showToast('error', 'Publish failed', quizError(err).message);
    } finally {
      setSubmitting(false);
    }
  };

  /* ─── Marking Scheme Label ─── */
  const markingLabel = `+${marksPerQuestion} per correct answer, no negative marking`;
  const limitedBatchNames = studentBatches.filter(b => limitedBatchIds.includes(b.id)).map(b => b.name);

  return (
    <div className="container-fluid" style={{ paddingTop: '1%' }}>
      <ToastRegion toasts={toasts} onDismiss={(id) => setToasts(c => c.filter(t => t.id !== id))} />
      <input ref={customFileRef} type="file" accept="image/*" multiple style={{ display: 'none' }} onChange={handleCustomImageUpload} />

      {/* ═══ Page Header ═══ */}
      <div style={sty.pageHeader}>
        <div>
          <h2 style={{ margin: '0 0 8px 0', fontSize: '28px', fontWeight: 600, color: 'white' }}>
            <Icon className="ti ti-clipboard" style={{ marginRight: '8px' }} />Quiz Creation
          </h2>
          <p style={{ margin: 0, opacity: 0.9, fontSize: '14px', color: 'rgba(255,255,255,0.9)' }}>Create and configure quizzes from your question batches</p>
        </div>
        <button onClick={() => navigate('/practice-questions')} style={{ background: 'rgba(255,255,255,0.15)', color: 'white', border: '1px solid rgba(255,255,255,0.3)', padding: '10px 18px', borderRadius: '6px', fontWeight: 600, cursor: 'pointer', fontSize: '14px', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Icon className="ti ti-arrow-left" /> Back to Questions
        </button>
      </div>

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
              <div style={{ padding: '40px', textAlign: 'center', color: '#6c757d' }}>
                <Icon className="ti ti-reload" style={{ fontSize: '32px', marginBottom: '15px', display: 'block' }} />
                <p style={{ fontSize: '14px' }}>Loading question bundles…</p>
              </div>
            ) : bundlesError ? (
              <div style={{ padding: '40px', textAlign: 'center', color: '#6c757d' }}>
                <Icon className="ti ti-alert" style={{ fontSize: '48px', marginBottom: '15px', display: 'block' }} />
                <p style={{ fontSize: '16px', marginBottom: '10px' }}>Could not load question bundles</p>
                <p style={{ fontSize: '14px' }}>{bundlesError}</p>
                <button onClick={loadBundles} style={sty.retryBtn}>
                  <Icon className="ti ti-reload" /> Retry
                </button>
              </div>
            ) : availableBundles.length === 0 ? (
              <div style={{ padding: '40px', textAlign: 'center', color: '#6c757d' }}>
                <Icon className="ti ti-info-alt" style={{ fontSize: '48px', marginBottom: '15px', display: 'block' }} />
                <p style={{ fontSize: '16px', marginBottom: '10px' }}>No bundles available</p>
                <p style={{ fontSize: '14px' }}>Please upload questions in Practice Questions page first.</p>
                <button onClick={() => navigate('/practice-questions')} style={sty.retryBtn}>
                  <Icon className="ti ti-upload" /> Go to Practice Questions
                </button>
              </div>
            ) : (
              <div>
                <p style={{ marginBottom: '20px', color: '#6c757d' }}>Click on a bundle to select or deselect it for this quiz</p>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: '15px', marginBottom: '20px' }}>
                  {availableBundles.map(bundle => {
                    const sel = selectedBundleIds.includes(bundle.id);
                    const loaded = bundleQuestions[bundle.id];
                    return (
                      <div key={bundle.id} onClick={() => toggleBundle(bundle.id)} style={{ border: `2px solid ${sel ? '#006073' : '#e9ecef'}`, borderRadius: '6px', padding: '15px', cursor: 'pointer', transition: 'all 0.2s', background: sel ? '#e3f2f5' : 'white' }}>
                        <div style={{ display: 'flex', alignItems: 'center', marginBottom: '10px' }}>
                          <input type="checkbox" checked={sel} onChange={() => toggleBundle(bundle.id)} onClick={e => e.stopPropagation()} style={{ width: '18px', height: '18px', cursor: 'pointer', marginRight: '10px' }} />
                          <strong style={{ fontSize: '15px' }}>{bundle.title || `Bundle ${bundle.id}`}</strong>
                        </div>
                        <div style={{ fontSize: '13px', color: '#6c757d' }}>
                          {sel && loaded?.status === 'loading' && <div><Icon className="ti ti-reload" /> Loading questions…</div>}
                          {sel && loaded?.status === 'ready' && <div><Icon className="ti ti-files" /> {loaded.rows.length} question(s)</div>}
                          {sel && loaded?.status === 'error' && (
                            <div style={{ color: '#b42318' }}>
                              <Icon className="ti ti-alert" /> {loaded.error}{' '}
                              <button type="button" onClick={e => { e.stopPropagation(); loadBundleQuestions(bundle.id); }} style={{ background: 'none', border: 'none', color: '#006073', cursor: 'pointer', fontWeight: 600, padding: 0 }}>Retry</button>
                            </div>
                          )}
                          <div style={{ marginTop: '5px' }}><Icon className="ti ti-calendar" /> {fmtDate(bundle.createdAt)}</div>
                        </div>
                      </div>
                    );
                  })}
                </div>
                {selectedBundleCount > 0 ? (
                  <div style={{ marginTop: '20px', padding: '15px', background: '#e3f2f5', borderRadius: '6px', borderLeft: '4px solid #006073' }}>
                    <strong style={{ color: '#006073' }}><Icon className="ti ti-check" /> Selected: </strong>
                    <span>{selectedBundleCount} bundle(s){selectedBundlesReady ? `, ${totalQuestionsFromBundles} question(s) ready` : ''}</span>
                  </div>
                ) : (
                  <div style={{ marginTop: '20px', padding: '15px', background: '#fff3cd', borderRadius: '6px', borderLeft: '4px solid #ffc107' }}>
                    <strong style={{ color: '#856404' }}><Icon className="ti ti-alert-triangle" /> No bundles selected: </strong>
                    <span style={{ color: '#856404' }}>Please select at least one bundle to continue</span>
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
            {questionsFromBundles.length > 0 ? (
              <div style={{ maxHeight: '500px', overflowY: 'auto' }}>
                {questionsFromBundles.map((q, idx) => (
                  <div key={q.id} style={{ background: 'white', border: '1px solid #dee2e6', borderRadius: '6px', padding: '15px', marginBottom: '15px', display: 'flex', gap: '15px' }}>
                    <div style={{ flex: 1 }}>
                      <div style={{ marginBottom: '8px' }}>
                        <span style={{ display: 'inline-block', padding: '4px 8px', borderRadius: '4px', fontSize: '11px', fontWeight: 600, marginRight: '5px', background: '#e3f2f5', color: '#006073' }}><Icon className="ti ti-package" /> {bundleTitle(q.bundleId)}</span>
                        <strong>Question #{q.id}</strong>
                        <span style={{ display: 'inline-block', padding: '4px 8px', borderRadius: '4px', fontSize: '11px', fontWeight: 600, marginLeft: '8px', background: q.verified ? '#d4edda' : '#fff3cd', color: q.verified ? '#155724' : '#856404' }}>{q.verified ? 'Verified' : 'Unverified'}</span>
                      </div>
                      <div style={{ fontSize: '12px', color: '#6c757d', marginBottom: '8px' }}>
                        Level: <strong>{q.level || 'Not set'}</strong> • Subject: <strong>{q.subject || 'Not set'}</strong> • Chapter: <strong>{q.chapter || 'Not set'}</strong>
                      </div>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                      <button onClick={() => removeQuestion(idx, 'batch')} style={{ padding: '4px 8px', fontSize: '11px', background: '#dc3545', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer' }}>
                        <Icon className="ti ti-trash" /> Remove
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ padding: '20px', textAlign: 'center', color: '#6c757d' }}>No questions from selected bundles.</div>
            )}
          </div>

          <div style={sty.sectionCard}>
            <div style={sty.sectionTitle}><Icon className="ti ti-plus" style={{ marginRight: '8px' }} />Add Custom Questions</div>
            <div onClick={() => customFileRef.current?.click()} style={{ border: '2px dashed #006073', borderRadius: '8px', padding: '40px', textAlign: 'center', cursor: 'pointer', transition: 'all 0.2s' }} onMouseEnter={e => e.currentTarget.style.background = '#f0f8fa'} onMouseLeave={e => e.currentTarget.style.background = 'white'}>
              <Icon className="ti ti-image" style={{ fontSize: '48px', color: '#006073', marginBottom: '15px', display: 'block' }} />
              <div style={{ fontSize: '16px', fontWeight: 600, color: '#333', marginBottom: '8px' }}>Upload Custom Question Images</div>
              <div style={{ fontSize: '14px', color: '#6c757d' }}>Click to browse for image files</div>
              <div style={{ fontSize: '12px', color: '#adb5bd', marginTop: '8px' }}>Supported formats: JPG, PNG • Maximum 10MB per image • Saved to the practice question bank when the quiz is published</div>
            </div>

            {customQuestions.length > 0 && (
              <div style={{ marginTop: '20px' }}>
                <h5 style={{ marginBottom: '15px', color: '#333' }}>Custom Questions ({customQuestions.length})</h5>
                <div style={{ maxHeight: '500px', overflowY: 'auto' }}>
                  {customQuestions.map((q, idx) => (
                    <div key={q.key} style={{ background: 'white', border: '1px solid #dee2e6', borderRadius: '6px', padding: '15px', marginBottom: '15px', display: 'flex', gap: '15px' }}>
                      {q.imageData && <img src={q.imageData} alt={`CQ${idx + 1}`} style={{ width: '150px', height: '150px', objectFit: 'cover', borderRadius: '4px', border: '1px solid #dee2e6' }} />}
                      <div style={{ flex: 1 }}>
                        <div style={{ marginBottom: '8px' }}>
                          <span style={{ display: 'inline-block', padding: '4px 8px', borderRadius: '4px', fontSize: '11px', fontWeight: 600, marginRight: '5px', background: '#fff3cd', color: '#856404' }}><Icon className="ti ti-image" /> Custom</span>
                          <strong>{q.fileName}</strong>
                        </div>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '10px', marginTop: '10px' }}>
                          <div>
                            <label style={{ fontSize: '11px', color: '#6c757d' }}>Correct Answer *</label>
                            <Select value={q.correctAnswer} disabled={Boolean(q.serverId)} onChange={e => setCustomQuestions(prev => prev.map((cq, i) => i === idx ? { ...cq, correctAnswer: e.target.value } : cq))} className="form-control" style={{ padding: '5px', fontSize: '13px' }}>
                              <option value="">Select</option>
                              <option value="A">A</option><option value="B">B</option><option value="C">C</option><option value="D">D</option>
                            </Select>
                          </div>
                          <div>
                            <label style={{ fontSize: '11px', color: '#6c757d' }}>Level</label>
                            <Select value={q.level} disabled={Boolean(q.serverId)} onChange={e => setCustomQuestions(prev => prev.map((cq, i) => i === idx ? { ...cq, level: e.target.value } : cq))} className="form-control" style={{ padding: '5px', fontSize: '13px' }}>
                              <option value="">Not set</option>
                              <option value="Easy">Easy</option><option value="Medium">Medium</option><option value="Hard">Hard</option>
                            </Select>
                          </div>
                        </div>
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                        <button onClick={() => removeQuestion(idx, 'custom')} style={{ padding: '4px 8px', fontSize: '11px', background: '#dc3545', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer' }}>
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
                <input type="text" value={quizConfig.title} onChange={e => upd('title', e.target.value)} placeholder="e.g., NEET Mock Test 2024" style={sty.formInput} />
              </div>
              <div style={sty.formGroup}>
                <label style={sty.formLabel}><Icon className="ti ti-timer" /> Total Duration (minutes) *</label>
                <input type="number" value={quizConfig.duration} onChange={e => upd('duration', e.target.value)} placeholder="e.g., 180" min="1" style={sty.formInput} />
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
                <div key={preset.key} onClick={() => upd('markingScheme', preset.key)} style={{ border: `2px solid ${quizConfig.markingScheme === preset.key ? '#006073' : '#e9ecef'}`, borderRadius: '6px', padding: '15px', cursor: 'pointer', transition: 'all 0.2s', background: quizConfig.markingScheme === preset.key ? '#e3f2f5' : 'white' }}>
                  <div style={{ fontWeight: 600, color: '#333', marginBottom: '8px' }}><Icon className={`ti ${preset.icon}`} /> {preset.title}</div>
                  <div style={{ fontSize: '13px', color: '#6c757d', whiteSpace: 'pre-line' }}>{preset.details}</div>
                </div>
              ))}
            </div>
            {quizConfig.markingScheme === 'custom' && (
              <div style={{ marginTop: '20px', padding: '20px', background: '#f8f9fa', borderRadius: '6px' }}>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '15px' }}>
                  <div style={sty.formGroup}><label style={sty.formLabel}>Correct Answer Marks (whole number)</label><input type="number" min="1" step="1" value={quizConfig.customMarks} onChange={e => upd('customMarks', e.target.value)} style={sty.formInput} /></div>
                </div>
              </div>
            )}
            <div style={{ marginTop: '15px', fontSize: '12px', color: '#6c757d' }}>
              <Icon className="ti ti-info-alt" /> Quizzes have no negative marking: incorrect and unanswered questions score 0.
            </div>
          </div>

          {/* Schedule */}
          <div style={sty.sectionCard}>
            <div style={sty.sectionTitle}><Icon className="ti ti-calendar" style={{ marginRight: '8px' }} />Schedule</div>
            <div style={sty.formGrid}>
              <div style={sty.formGroup}><label style={sty.formLabel}><Icon className="ti ti-calendar" /> Start Date *</label><input type="date" value={quizConfig.startDate} onChange={e => upd('startDate', e.target.value)} style={sty.formInput} /></div>
              <div style={sty.formGroup}><label style={sty.formLabel}><Icon className="ti ti-time" /> Start Time *</label><input type="time" value={quizConfig.startTime} onChange={e => upd('startTime', e.target.value)} style={sty.formInput} /></div>
              <div style={sty.formGroup}><label style={sty.formLabel}><Icon className="ti ti-calendar" /> End Date *</label><input type="date" value={quizConfig.endDate} onChange={e => upd('endDate', e.target.value)} style={sty.formInput} /></div>
              <div style={sty.formGroup}><label style={sty.formLabel}><Icon className="ti ti-time" /> End Time *</label><input type="time" value={quizConfig.endTime} onChange={e => upd('endTime', e.target.value)} style={sty.formInput} /></div>
            </div>
            {quizConfig.startDate && quizConfig.startTime && quizConfig.endDate && quizConfig.endTime && (
              <div style={{ padding: '15px', background: '#fff3cd', borderLeft: '4px solid #ffc107', borderRadius: '4px', marginTop: '15px' }}>
                <strong style={{ color: '#856404' }}><Icon className="ti ti-info-alt" /> Schedule Window</strong>
                <p style={{ margin: '8px 0 0 0', color: '#856404', fontSize: '13px' }}>
                  Students can take the quiz anytime between <strong>{fmtDateTime(quizConfig.startDate, quizConfig.startTime)}</strong> and <strong>{fmtDateTime(quizConfig.endDate, quizConfig.endTime)}</strong>
                </p>
              </div>
            )}
            <div style={{ marginTop: '20px', padding: '15px', background: '#f8f9fa', borderRadius: '6px', border: '1px solid #e9ecef' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '12px', cursor: 'pointer', margin: 0 }}>
                <input type="checkbox" checked={quizConfig.allowMultipleAttempts} onChange={e => upd('allowMultipleAttempts', e.target.checked)} style={{ width: '18px', height: '18px', cursor: 'pointer' }} />
                <span style={{ fontSize: '14px', color: '#333' }}>
                  <strong>Allow Multiple Attempts for given Candidate</strong>
                  <span style={{ display: 'block', fontSize: '12px', color: '#6c757d', marginTop: '3px' }}>When enabled, candidates can retake this quiz multiple times within the schedule window</span>
                </span>
              </label>
            </div>
          </div>

          {/* Batches */}
          <div style={sty.sectionCard}>
            <div style={sty.sectionTitle}><Icon className="ti ti-user" style={{ marginRight: '8px' }} />Limit to Batches (optional)</div>
            {studentBatchesLoading ? (
              <div style={{ color: '#6c757d', fontSize: '14px' }}><Icon className="ti ti-reload" /> Loading batches…</div>
            ) : studentBatchesError ? (
              <div style={{ color: '#6c757d', fontSize: '14px' }}>
                <Icon className="ti ti-alert" /> Could not load batches: {studentBatchesError}
                <div><button onClick={loadStudentBatches} style={sty.retryBtn}><Icon className="ti ti-reload" /> Retry</button></div>
              </div>
            ) : studentBatches.length === 0 ? (
              <div style={{ color: '#6c757d', fontSize: '14px' }}>No student batches exist yet.</div>
            ) : (
              <>
                <p style={{ marginBottom: '15px', color: '#6c757d', fontSize: '13px' }}>Select the student batches this quiz is limited to. Leave all unselected for no batch limit.</p>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: '10px', maxHeight: '260px', overflowY: 'auto' }}>
                  {studentBatches.map(batch => {
                    const sel = limitedBatchIds.includes(batch.id);
                    return (
                      <label key={batch.id} style={{ display: 'flex', alignItems: 'center', gap: '10px', border: `1px solid ${sel ? '#006073' : '#e9ecef'}`, background: sel ? '#e3f2f5' : 'white', borderRadius: '6px', padding: '10px 12px', cursor: 'pointer', margin: 0, fontSize: '13px' }}>
                        <input type="checkbox" checked={sel} onChange={() => setLimitedBatchIds(prev => sel ? prev.filter(id => id !== batch.id) : [...prev, batch.id])} style={{ width: '16px', height: '16px', cursor: 'pointer' }} />
                        <span>{batch.name}</span>
                      </label>
                    );
                  })}
                </div>
              </>
            )}
          </div>

        </>
      )}

      {/* ═══ Step 4: Preview & Publish ═══ */}
      {currentStep === 4 && (
        <>
          <div style={sty.sectionCard}>
            <div style={sty.sectionTitle}><Icon className="ti ti-eye" style={{ marginRight: '8px' }} />Quiz Preview</div>
            <div style={{ background: '#f8f9fa', padding: '20px', borderRadius: '6px', marginBottom: '20px' }}>
              <h3 style={{ margin: '0 0 15px 0', color: '#333' }}>{quizConfig.title}</h3>
              {quizConfig.description && <p style={{ color: '#6c757d', marginBottom: '15px' }}>{quizConfig.description}</p>}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '20px' }}>
                <div><div style={{ fontSize: '12px', color: '#6c757d', marginBottom: '5px' }}>Total Questions</div><div style={{ fontSize: '24px', fontWeight: 600, color: '#006073' }}>{totalQuestions}</div></div>
                <div><div style={{ fontSize: '12px', color: '#6c757d', marginBottom: '5px' }}>Duration</div><div style={{ fontSize: '24px', fontWeight: 600, color: '#006073' }}>{quizConfig.duration} min</div></div>
                <div><div style={{ fontSize: '12px', color: '#6c757d', marginBottom: '5px' }}>Maximum Marks</div><div style={{ fontSize: '24px', fontWeight: 600, color: '#006073' }}>{maxMarks}</div></div>
              </div>
              <div style={{ marginTop: '20px', paddingTop: '20px', borderTop: '1px solid #dee2e6' }}>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '15px', fontSize: '13px' }}>
                  <div><strong>Marking Scheme:</strong> <span>{markingLabel}</span></div>
                  <div><strong>Schedule:</strong> {fmtDateTime(quizConfig.startDate, quizConfig.startTime)} to {fmtDateTime(quizConfig.endDate, quizConfig.endTime)}</div>
                  <div><strong>Multiple Attempts:</strong> {quizConfig.allowMultipleAttempts ? 'Allowed' : 'Not allowed'}</div>
                  <div><strong>Limited to Batches:</strong> {limitedBatchNames.length > 0 ? limitedBatchNames.join(', ') : 'No batch limit'}</div>
                </div>
              </div>
            </div>
            <div style={{ background: 'white', border: '1px solid #dee2e6', borderRadius: '6px', padding: '20px' }}>
              <h5 style={{ margin: '0 0 15px 0' }}>Questions Breakdown</h5>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '15px', fontSize: '14px' }}>
                <div><Icon className="ti ti-package" style={{ color: '#006073' }} /> <strong>From Bundles:</strong> {questionsFromBundles.length} questions</div>
                <div><Icon className="ti ti-image" style={{ color: '#856404' }} /> <strong>Custom Questions:</strong> {customQuestions.length} questions</div>
              </div>
            </div>
          </div>

          <div style={sty.sectionCard}>
            <div style={{ padding: '15px', background: '#d1ecf1', borderLeft: '4px solid #17a2b8', borderRadius: '4px' }}>
              <strong style={{ color: '#0c5460' }}><Icon className="ti ti-info-alt" /> Next Steps</strong>
              <ul style={{ margin: '8px 0 0 20px', color: '#0c5460', fontSize: '13px' }}>
                <li>Click "Publish Quiz" to create the quiz; the server assigns its unique ID</li>
                <li>Students can access the quiz during the scheduled window</li>
                <li>Review quiz attempts and results from the Quiz Listing page</li>
              </ul>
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
            Next: Preview & Publish <Icon className="ti ti-arrow-right" />
          </button>
        )}
        {currentStep === 4 && (
          <button type="button" className="wz-btn primary" onClick={publishQuiz} disabled={submitting}>
            <Icon className={`ti ${submitting ? 'ti-reload' : 'ti-check'}`} /> {submitting ? 'Publishing…' : 'Publish Quiz'}
          </button>
        )}
      </WizardFooter>
    </div>
  );
}
