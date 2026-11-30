import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import ToastRegion from '../components/ToastRegion';
import {
  getLiveClass,
  listActivities,
  createActivity,
  updateActivity,
  deleteActivity,
  liveClassError,
  liveClassErrorText,
  liveClassFieldError,
} from '../lib/liveClassApi';
import Icon from '../components/Icon';
import { confirmDialog } from '../components/DialogHost';

const EMPTY_QUESTION = { question: '', imageUrl: '', options: ['', '', '', ''], correctIndex: 0 };

// "Dec 8, 2026 9:00 AM"
function formatDateTime(value) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const h12 = d.getHours() % 12 || 12;
  return `${months[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()} ${h12}:${String(d.getMinutes()).padStart(2, '0')} ${d.getHours() >= 12 ? 'PM' : 'AM'}`;
}

// When the class is, in the words of its status.
function classWhen(cls) {
  if (cls.status === 'live') return `live now${cls.started_at ? `, since ${formatDateTime(cls.started_at)}` : ''}`;
  if (cls.status === 'completed') return `completed${cls.ended_at ? ` ${formatDateTime(cls.ended_at)}` : ''}`;
  if (cls.status === 'cancelled') return 'cancelled';
  return cls.scheduled_at ? `starts ${formatDateTime(cls.scheduled_at)}` : 'no start time yet';
}

// Which part of the poll / quiz form a server field error belongs to:
// title, duration, options, questions, or q<index> for one question.
function formSlotFor(field) {
  if (field === 'title') return 'title';
  if (field === 'duration_minutes') return 'duration';
  if (field.startsWith('payload.options')) return 'options';
  const question = /^payload\.questions\.(\d+)/.exec(field);
  if (question) return `q${question[1]}`;
  if (field === 'payload' || field === 'payload.questions') return 'questions';
  return null;
}

function isWebLink(text) {
  try {
    const url = new URL(text);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function FieldError({ message }) {
  if (!message) return null;
  return <span role="alert" style={{ fontSize: '12px', color: '#b91c1c' }}>{message}</span>;
}

export default function LiveClassActivityPlannerPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  const classId = params.get('classId') || '';

  const [toasts, setToasts] = useState([]);
  // The class the activities are planned for; null with no, or an unknown, class.
  const [liveClass, setLiveClass] = useState(null);
  const [activities, setActivities] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [saving, setSaving] = useState(false);
  // React state alone lets two clicks in the same tick through, so a save
  // also holds a ref while its request is in flight.
  const saveLockRef = useRef(false);
  // The draft being edited in the poll / quiz form; null when adding a new one.
  const [editingActivity, setEditingActivity] = useState(null);
  // The inline message of the open form: { slot, message } (see formSlotFor).
  const [formError, setFormError] = useState(null);

  const [showPollModal, setShowPollModal] = useState(false);
  const [showQuizModal, setShowQuizModal] = useState(false);
  const [viewingActivity, setViewingActivity] = useState(null);

  // Poll Form
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptions, setPollOptions] = useState(['', '']);

  // Quiz Form
  const [quizTitle, setQuizTitle] = useState('');
  const [quizDuration, setQuizDuration] = useState(10);
  const [quizQuestions, setQuizQuestions] = useState([{ ...EMPTY_QUESTION }]);

  function showToast(type, title, message) {
    const id = Date.now() + Math.random();
    setToasts((current) => [...current, { id, type, title, message }]);
    window.setTimeout(() => setToasts((current) => current.filter((t) => t.id !== id)), 5000);
  }

  const loadActivities = useCallback(async () => {
    if (!classId) {
      setLiveClass(null);
      setLoadError('No class selected. Open the planner from a class in the Live Class Scheduler (row menu, Plan Activity).');
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const [cls, rows] = await Promise.all([getLiveClass(classId), listActivities(classId)]);
      setLiveClass(cls || null);
      setActivities(Array.isArray(rows) ? rows : []);
    } catch (err) {
      const e = liveClassError(err);
      setLiveClass(null);
      setLoadError(e.message);
      setActivities([]);
    } finally {
      setLoading(false);
    }
  }, [classId]);

  useEffect(() => { loadActivities(); }, [loadActivities]);

  // Activities can be planned for a class that exists and is not over.
  const classOver = Boolean(liveClass) && (liveClass.status === 'completed' || liveClass.status === 'cancelled');
  const canPlan = Boolean(liveClass) && !classOver;
  const planBlockedReason = !liveClass
    ? (loading ? 'Loading the class…' : 'Open the planner from a class in the Live Class Scheduler first.')
    : (classOver ? `This class is ${liveClass.status}, so nothing more can be planned for it.` : '');

  function resetPollForm() {
    setPollQuestion('');
    setPollOptions(['', '']);
  }

  function resetQuizForm() {
    setQuizTitle('');
    setQuizDuration(10);
    setQuizQuestions([{ ...EMPTY_QUESTION }]);
  }

  function openNewPoll() {
    if (!canPlan) return;
    setEditingActivity(null);
    setFormError(null);
    setShowPollModal(true);
  }

  function openNewQuiz() {
    if (!canPlan) return;
    setEditingActivity(null);
    setFormError(null);
    setShowQuizModal(true);
  }

  // The poll / quiz form, filled with a draft.
  function openEditActivity(act) {
    setFormError(null);
    setEditingActivity(act);
    if (act.type === 'poll') {
      setPollQuestion(act.title || '');
      const options = (act.payload?.options || []).map((o) => String(o));
      setPollOptions(options.length >= 2 ? options : [...options, '', ''].slice(0, 2));
      setShowPollModal(true);
    } else {
      setQuizTitle(act.title || '');
      setQuizDuration(act.duration_minutes ?? 10);
      const questions = (act.payload?.questions || []).map((q) => ({
        question: q.question || '',
        imageUrl: q.image_url || '',
        options: [0, 1, 2, 3].map((i) => String(q.options?.[i] ?? '')),
        correctIndex: Number(q.correct_index) || 0,
      }));
      setQuizQuestions(questions.length ? questions : [{ ...EMPTY_QUESTION }]);
      setShowQuizModal(true);
    }
  }

  // Closing an edit drops what was typed, so the next "Add" starts empty.
  function closeActivityForm() {
    if (saveLockRef.current) return;
    setShowPollModal(false);
    setShowQuizModal(false);
    setFormError(null);
    if (editingActivity) {
      if (editingActivity.type === 'poll') resetPollForm(); else resetQuizForm();
      setEditingActivity(null);
    }
  }

  // Show a problem on its field, and as a toast in case the field is scrolled out of view.
  function failForm(slot, message, title = 'Check the form') {
    setFormError(slot ? { slot, message } : null);
    showToast('error', title, message);
  }

  function formErrorAt(slot) {
    return formError && formError.slot === slot ? formError.message : null;
  }

  // Create the activity, or save the draft being edited.
  async function saveActivity(kind, body) {
    const label = kind === 'poll' ? 'Poll' : 'Quiz';
    saveLockRef.current = true;
    setSaving(true);
    setFormError(null);
    try {
      if (editingActivity) {
        const updated = await updateActivity(classId, editingActivity.id, body);
        setActivities((curr) => curr.map((a) => (a.id === updated.id ? updated : a)));
        showToast('success', 'Draft Updated', `${label} draft "${updated.title}" was saved.`);
      } else {
        const created = await createActivity(classId, { type: kind, ...body, position: activities.length });
        setActivities((curr) => [...curr, created]);
        showToast('success', 'Draft Saved', `${label} activity has been pre-configured successfully.`);
      }
      setShowPollModal(false);
      setShowQuizModal(false);
      setEditingActivity(null);
      if (kind === 'poll') resetPollForm(); else resetQuizForm();
    } catch (err) {
      const e = liveClassError(err);
      const problem = liveClassFieldError(e);
      failForm(problem ? formSlotFor(problem.field) : null, liveClassErrorText(e), `Could not save ${kind}`);
      // The draft changed underneath (released in the class, or deleted): show where it stands now.
      if (e.status === 409 || e.status === 404) loadActivities();
    } finally {
      saveLockRef.current = false;
      setSaving(false);
    }
  }

  async function handleSavePoll() {
    if (saveLockRef.current) return;
    if (!pollQuestion.trim()) return failForm('title', 'Poll question cannot be empty.');
    if (pollOptions.some(opt => !opt.trim())) return failForm('options', 'All options must be filled.');
    if (pollOptions.length < 2) return failForm('options', 'A poll requires at least 2 options.');

    return saveActivity('poll', {
      title: pollQuestion.trim(),
      payload: { options: pollOptions.map((o) => o.trim()) },
    });
  }

  function addPollOption() {
    setPollOptions([...pollOptions, '']);
  }

  function updatePollOption(val, idx) {
    const next = [...pollOptions];
    next[idx] = val;
    setPollOptions(next);
  }

  function removePollOption(idx) {
    setPollOptions(pollOptions.filter((_, i) => i !== idx));
  }

  async function handleSaveQuiz() {
    if (saveLockRef.current) return;
    if (!quizTitle.trim()) return failForm('title', 'Quiz title cannot be empty.');
    const minutes = Number(quizDuration);
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 120) {
      return failForm('duration', 'Quiz duration must be between 1 and 120 minutes.');
    }
    for (let i = 0; i < quizQuestions.length; i++) {
      const q = quizQuestions[i];
      if (!q.question.trim()) return failForm(`q${i}`, `Question ${i + 1} is empty.`);
      if (q.imageUrl.trim() && (!isWebLink(q.imageUrl.trim()) || q.imageUrl.trim().length > 2048)) {
        return failForm(`q${i}`, `Image URL of question ${i + 1} must be a valid link of at most 2048 characters.`);
      }
      if (q.options.some(o => !o.trim())) return failForm(`q${i}`, `All 4 options must be filled for Question ${i + 1}.`);
    }

    return saveActivity('quiz', {
      title: quizTitle.trim(),
      duration_minutes: minutes,
      payload: {
        questions: quizQuestions.map((q) => ({
          question: q.question.trim(),
          image_url: q.imageUrl.trim() || null,
          options: q.options.map((o) => o.trim()),
          correct_index: q.correctIndex,
        })),
      },
    });
  }

  function addQuizQuestion() {
    setQuizQuestions([...quizQuestions, { ...EMPTY_QUESTION }]);
  }

  function removeQuizQuestion(idx) {
    if (quizQuestions.length === 1) return showToast('error', 'Error', 'You must have at least 1 question.');
    setQuizQuestions(quizQuestions.filter((_, i) => i !== idx));
  }

  function updateQuizQuestion(idx, field, value) {
    const next = [...quizQuestions];
    next[idx] = { ...next[idx], [field]: value };
    setQuizQuestions(next);
  }

  function updateQuizOption(qIdx, optIdx, val) {
    const next = [...quizQuestions];
    const newOptions = [...next[qIdx].options];
    newOptions[optIdx] = val;
    next[qIdx] = { ...next[qIdx], options: newOptions };
    setQuizQuestions(next);
  }

  async function handleDeleteActivity(act) {
    const kind = act.type === 'poll' ? 'Poll' : 'Quiz';
    const ok = await confirmDialog({
      title: `Delete ${kind}`,
      message: `Delete the ${kind.toLowerCase()} "${act.title}"? It is removed from this class's planned activities and cannot be brought back.${act.status === 'draft' ? '' : ' The answers students gave to it will no longer be shown in the class.'}`,
      confirmLabel: `Delete ${kind}`, cancelLabel: `Keep ${kind}`, confirmIcon: 'ti-trash', danger: true,
    });
    if (!ok) return;
    try {
      await deleteActivity(classId, act.id);
      setActivities((curr) => curr.filter((a) => a.id !== act.id));
      showToast('success', 'Deleted', 'Activity removed.');
    } catch (err) {
      const e = liveClassError(err);
      showToast('error', 'Delete failed', e.message);
    }
  }

  function renderActivityCard(act) {
    const isPoll = act.type === 'poll';
    const options = act.payload?.options || [];
    const questions = act.payload?.questions || [];
    return (
      <div key={act.id} style={{
        background: '#fff', border: '1px solid var(--line)', borderRadius: '12px', padding: '20px',
        display: 'flex', flexDirection: 'column', gap: '12px', flex: 1, minWidth: '300px', maxWidth: '400px'
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span className={`ear-status-badge ${isPoll ? 'ear-stat-indigo' : 'ear-stat-teal'}`} style={{ color: '#fff', padding: '4px 8px', borderRadius: '4px', fontSize: '11px', textTransform: 'uppercase', fontWeight: 'bold' }}>
            {isPoll ? 'Poll' : 'Quiz'}
          </span>
          <span style={{ fontSize: '12px', background: '#eef4f5', color: '#59757b', padding: '4px 8px', borderRadius: '4px' }}>
            {act.status === 'published' ? 'Open In Class' : act.status === 'closed' ? 'Closed' : 'Draft Configured'}
          </span>
        </div>

        <h4 style={{ margin: 0, color: 'var(--ink)' }}>{act.title}</h4>

        {isPoll ? (
          <div style={{ fontSize: '13px', color: '#59757b' }}>
            <strong>{options.length}</strong> options defined.
          </div>
        ) : (
          <div style={{ fontSize: '13px', color: '#59757b' }}>
            <span style={{ marginRight: '16px' }}><Icon className="ti ti-timer" /> {act.duration_minutes} Minutes Timer</span>
            <span><Icon className="ti ti-hand-drag" /> {questions.length} Questions</span>
          </div>
        )}

        <div style={{ marginTop: 'auto', paddingTop: '12px', display: 'flex', gap: '8px' }}>
          <button type="button" onClick={() => setViewingActivity(act)} style={{ padding: '8px 12px', borderRadius: '6px', border: '1px solid #006073', background: 'transparent', color: '#006073', cursor: 'pointer', fontSize: '13px', flex: 1 }}>
            Quick View
          </button>
          {act.status === 'draft' && (
            <button type="button" onClick={() => openEditActivity(act)} style={{ padding: '8px 12px', borderRadius: '6px', border: 'none', background: '#006073', color: 'white', cursor: 'pointer', fontSize: '13px', flex: 1 }}>
              Edit
            </button>
          )}
          <button type="button" onClick={() => handleDeleteActivity(act)} style={{ padding: '8px 12px', borderRadius: '6px', border: '1px solid #fca5a5', background: '#fef2f2', color: '#dc2626', cursor: 'pointer', fontSize: '13px', flex: 1 }}>
            Delete
          </button>
        </div>
        {/* A draft is not published from here: the host releases it in the live room. */}
        <div style={{ fontSize: '11px', color: '#59757b', display: 'flex', gap: '6px', alignItems: 'flex-start' }}>
          <Icon className="ti ti-info-alt" style={{ marginTop: '1px' }} />
          <span>
            {act.status === 'draft' && 'Not shown to students yet. The host launches it from the live room while the class is live.'}
            {act.status === 'published' && 'Open in the class now: students are answering it. It can no longer be edited.'}
            {act.status === 'closed' && 'Launched and closed in the class. It can no longer be edited.'}
          </span>
        </div>
      </div>
    );
  }

  return (
    <section className="courses-list-page data-table-page" style={{ position: 'relative', minHeight: '100vh', paddingBottom: '40px' }}>
      <ToastRegion toasts={toasts} onDismiss={(id) => setToasts((current) => current.filter((toast) => toast.id !== id))} />

      {/* ── Page Header ── */}
      <div className="page-header-section" style={{ flexWrap: 'wrap' }}>
        <div>
          <h2><Icon className="ti ti-layout-media-overlay" /> Activity Planner</h2>
          <p>
            {liveClass ? (
              <>Pre-configure polls and quizzes for <strong>{liveClass.title}</strong> ({classWhen(liveClass)}). </>
            ) : (
              <>Pre-configure polls and quizzes for a live class. </>
            )}
            Drafts are not published from this page: the host launches each one from the live room while the class is live.
          </p>
        </div>
        <button type="button" className="page-action-button" onClick={() => navigate(-1)}>
          <Icon className="ti ti-arrow-left" /> Back to Scheduler
        </button>
      </div>

      <div style={{ display: 'flex', gap: '16px', marginBottom: '24px' }}>
        <button type="button" onClick={openNewPoll} disabled={!canPlan} title={planBlockedReason || undefined} style={{ background: '#f1f5f9', border: '1px dashed #cbd5e1', padding: '20px', borderRadius: '12px', flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px', cursor: canPlan ? 'pointer' : 'not-allowed', opacity: canPlan ? 1 : 0.5, transition: 'background 0.2s', color: 'var(--ink)' }}>
          <div style={{ width: '48px', height: '48px', borderRadius: '50%', background: '#006073', color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '24px' }}>
            <Icon className="ti ti-bar-chart" />
          </div>
          <strong style={{ fontSize: '16px' }}>Add a New Poll</strong>
          <span style={{ fontSize: '13px', color: '#59757b', textAlign: 'center' }}>Quick single-question check-in with multiple options. Ideal for gauging audience sentiment instantly.</span>
        </button>
        <button type="button" onClick={openNewQuiz} disabled={!canPlan} title={planBlockedReason || undefined} style={{ background: '#f1f5f9', border: '1px dashed #cbd5e1', padding: '20px', borderRadius: '12px', flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px', cursor: canPlan ? 'pointer' : 'not-allowed', opacity: canPlan ? 1 : 0.5, transition: 'background 0.2s', color: 'var(--ink)' }}>
          <div style={{ width: '48px', height: '48px', borderRadius: '50%', background: '#fbbf24', color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '24px' }}>
            <Icon className="ti ti-hand-point-up" />
          </div>
          <strong style={{ fontSize: '16px' }}>Configure a Quiz</strong>
          <span style={{ fontSize: '13px', color: '#59757b', textAlign: 'center' }}>Set up multi-question timed assessments. The studio automates marking and leaderboard delivery.</span>
        </button>
      </div>
      {!canPlan && !loading && planBlockedReason && (
        <div style={{ margin: '-12px 0 24px', fontSize: '12px', color: '#59757b' }}>
          <Icon className="ti ti-info-alt" /> {planBlockedReason}
        </div>
      )}

      <div style={{ background: 'white', border: '1px solid var(--line)', borderRadius: '18px', padding: '24px' }}>
        <h3 style={{ margin: '0 0 20px 0', display: 'flex', alignItems: 'center', gap: '8px' }}><Icon className="ti ti-layers" /> Planned Drafts ({activities.length})</h3>

        {loading ? (
          <div style={{ textAlign: 'center', padding: '40px 20px', color: '#59757b' }}>
            <Icon className="ti ti-loader" style={{ fontSize: '36px', opacity: 0.4, marginBottom: '12px', display: 'block' }} />
            Loading activities…
          </div>
        ) : loadError ? (
          <div style={{ textAlign: 'center', padding: '40px 20px', color: '#dc2626' }}>
            <Icon className="ti ti-alert-triangle" style={{ fontSize: '36px', opacity: 0.5, marginBottom: '12px', display: 'block' }} />
            {loadError}
            <div>
              <button type="button" onClick={loadActivities} style={{ marginTop: '12px', background: '#006073', color: 'white', border: 'none', padding: '8px 16px', borderRadius: '8px', cursor: 'pointer', fontWeight: 'bold' }}>
                <Icon className="ti ti-reload" /> Retry
              </button>
            </div>
          </div>
        ) : activities.length > 0 ? (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '16px' }}>
            {activities.map(renderActivityCard)}
          </div>
        ) : (
          <div style={{ textAlign: 'center', padding: '40px 20px', color: '#59757b' }}>
            <Icon className="ti ti-layout-media-overlay" style={{ fontSize: '48px', opacity: 0.3, marginBottom: '12px', display: 'block' }} />
            No activities have been planned for this live class yet. Pre-configure polls or quizzes above.
          </div>
        )}
      </div>

      {/* ── Poll Configuration Modal ── */}
      {showPollModal && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div style={{ background: 'white', width: '100%', maxWidth: '500px', borderRadius: '18px', overflow: 'hidden' }}>
            <div style={{ padding: '20px 24px', background: '#006073', color: 'white', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: '18px' }}><Icon className="ti ti-bar-chart" /> {editingActivity ? 'Edit Poll Draft' : 'Configure Poll'}</h3>
              <button type="button" onClick={closeActivityForm} style={{ background: 'transparent', border: 'none', color: 'white', cursor: 'pointer' }}><Icon className="ti ti-close" /></button>
            </div>

            <div style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '16px', maxHeight: '70vh', overflowY: 'auto' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <label style={{ fontWeight: 'bold', fontSize: '13px' }}>Question Prompt <span style={{ color: '#dc2626' }}>*</span></label>
                <input
                  type="text"
                  value={pollQuestion}
                  onChange={(e) => setPollQuestion(e.target.value)}
                  style={{ width: '100%', border: `1px solid ${formErrorAt('title') ? '#dc2626' : 'var(--line)'}`, borderRadius: '8px', padding: '10px 12px' }}
                  placeholder="e.g. Is everyone able to hear me clearly?"
                  maxLength={300}
                  autoFocus
                />
                <FieldError message={formErrorAt('title')} />
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <label style={{ fontWeight: 'bold', fontSize: '13px' }}>Options <span style={{ color: '#dc2626' }}>*</span></label>
                {pollOptions.map((opt, index) => (
                  <div key={`opt-${index}`} style={{ display: 'flex', gap: '8px' }}>
                    <input
                      type="text"
                      value={opt}
                      onChange={(e) => updatePollOption(e.target.value, index)}
                      style={{ flex: 1, border: '1px solid var(--line)', borderRadius: '8px', padding: '10px 12px' }}
                      placeholder={`Option ${index + 1}`}
                    />
                    {pollOptions.length > 2 && (
                      <button type="button" onClick={() => removePollOption(index)} style={{ background: '#fef2f2', border: '1px solid #fca5a5', color: '#dc2626', padding: '0 12px', borderRadius: '8px', cursor: 'pointer' }}>
                        <Icon className="ti ti-trash" />
                      </button>
                    )}
                  </div>
                ))}
                {pollOptions.length < 8 && (
                  <button type="button" onClick={addPollOption} style={{ marginTop: '8px', background: 'transparent', border: '1px dashed #006073', color: '#006073', padding: '8px', borderRadius: '8px', cursor: 'pointer', fontWeight: 'bold' }}>
                    <Icon className="ti ti-plus" /> Add Option
                  </button>
                )}
                <FieldError message={formErrorAt('options')} />
              </div>
            </div>

            <div style={{ padding: '16px 24px', borderTop: '1px solid var(--line)', display: 'flex', justifyContent: 'flex-end', gap: '12px', background: '#f8fafc' }}>
              <button type="button" onClick={closeActivityForm} disabled={saving} style={{ border: '1px solid var(--line)', background: 'white', padding: '10px 16px', borderRadius: '8px', cursor: 'pointer' }}>Cancel</button>
              <button type="button" onClick={handleSavePoll} disabled={saving} style={{ border: 'none', background: '#006073', color: 'white', padding: '10px 16px', borderRadius: '8px', cursor: saving ? 'not-allowed' : 'pointer', fontWeight: 'bold', opacity: saving ? 0.6 : 1 }}>{saving ? 'Saving…' : (editingActivity ? 'Save Changes' : 'Save as Draft')}</button>
            </div>
          </div>
        </div>
      )}

      {/* ── Quiz Configuration Modal ── */}
      {showQuizModal && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div style={{ background: 'white', width: '100%', maxWidth: '800px', borderRadius: '18px', overflow: 'hidden' }}>
            <div style={{ padding: '20px 24px', background: '#006073', color: 'white', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: '18px' }}><Icon className="ti ti-hand-point-up" /> {editingActivity ? 'Edit Quiz Draft' : 'Configure Quiz'}</h3>
              <button type="button" onClick={closeActivityForm} style={{ background: 'transparent', border: 'none', color: 'white', cursor: 'pointer' }}><Icon className="ti ti-close" /></button>
            </div>

            <div style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '24px', maxHeight: '75vh', overflowY: 'auto' }}>

              <div style={{ display: 'flex', gap: '16px' }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', flex: 2 }}>
                  <label style={{ fontWeight: 'bold', fontSize: '13px' }}>Quiz Title <span style={{ color: '#dc2626' }}>*</span></label>
                  <input
                    type="text"
                    value={quizTitle}
                    onChange={(e) => setQuizTitle(e.target.value)}
                    style={{ width: '100%', border: `1px solid ${formErrorAt('title') ? '#dc2626' : 'var(--line)'}`, borderRadius: '8px', padding: '10px 12px' }}
                    placeholder="e.g. End of Session Exam"
                    maxLength={300}
                    autoFocus
                  />
                  <FieldError message={formErrorAt('title')} />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', flex: 1 }}>
                  <label style={{ fontWeight: 'bold', fontSize: '13px' }}>Duration (Minutes) <span style={{ color: '#dc2626' }}>*</span></label>
                  <input
                    type="number"
                    value={quizDuration}
                    onChange={(e) => setQuizDuration(e.target.value === '' ? '' : Number(e.target.value))}
                    style={{ width: '100%', border: `1px solid ${formErrorAt('duration') ? '#dc2626' : 'var(--line)'}`, borderRadius: '8px', padding: '10px 12px' }}
                    min={1}
                    max={120}
                    step={1}
                  />
                  <FieldError message={formErrorAt('duration')} />
                </div>
              </div>

              <div style={{ borderBottom: '1px solid var(--line)' }}></div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
                {quizQuestions.map((q, qIndex) => (
                  <div key={`q-${qIndex}`} style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '16px', position: 'relative' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                      <strong style={{ color: '#006073' }}>Question {qIndex + 1}</strong>
                      <button type="button" onClick={() => removeQuizQuestion(qIndex)} style={{ background: 'transparent', border: 'none', color: '#dc2626', cursor: 'pointer', fontSize: '16px' }} title="Remove Question">
                        <Icon className="ti ti-trash" />
                      </button>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                      <textarea
                        value={q.question}
                        onChange={(e) => updateQuizQuestion(qIndex, 'question', e.target.value)}
                        style={{ width: '100%', border: '1px solid var(--line)', borderRadius: '8px', padding: '10px 12px', minHeight: '60px', resize: 'vertical', fontFamily: 'inherit' }}
                        placeholder="Type the question content here..."
                      />
                      <input
                        type="url"
                        value={q.imageUrl}
                        onChange={(e) => updateQuizQuestion(qIndex, 'imageUrl', e.target.value)}
                        style={{ width: '100%', border: '1px solid var(--line)', borderRadius: '8px', padding: '10px 12px', fontSize: '13px' }}
                        placeholder="Optional: Enter an image URL for the question context"
                      />

                      <div style={{ marginTop: '8px', display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: '12px' }}>
                        {q.options.map((opt, oIndex) => (
                          <div key={`q${qIndex}-o${oIndex}`} style={{ display: 'flex', alignItems: 'center', gap: '8px', background: q.correctIndex === oIndex ? '#ecfdf5' : 'white', border: `1px solid ${q.correctIndex === oIndex ? '#10b981' : 'var(--line)'}`, borderRadius: '8px', padding: '8px 12px' }}>
                            <input
                              type="radio"
                              name={`correct-q${qIndex}`}
                              checked={q.correctIndex === oIndex}
                              onChange={() => updateQuizQuestion(qIndex, 'correctIndex', oIndex)}
                              style={{ width: '16px', height: '16px', cursor: 'pointer' }}
                            />
                            <input
                              type="text"
                              value={opt}
                              onChange={(e) => updateQuizOption(qIndex, oIndex, e.target.value)}
                              style={{ flex: 1, border: 'none', background: 'transparent', outline: 'none', fontSize: '14px' }}
                              placeholder={`Option ${['A','B','C','D'][oIndex]}`}
                            />
                            {q.correctIndex === oIndex && <Icon className="ti ti-check" style={{ color: '#10b981' }} />}
                          </div>
                        ))}
                      </div>
                      <div style={{ fontSize: '11px', color: '#59757b' }}>* Select the radio button to mark the correct option.</div>
                      <FieldError message={formErrorAt(`q${qIndex}`)} />
                    </div>
                  </div>
                ))}

                <button type="button" onClick={addQuizQuestion} style={{ alignSelf: 'flex-start', background: '#eef4f5', border: '1px solid #006073', color: '#006073', padding: '10px 16px', borderRadius: '8px', cursor: 'pointer', fontWeight: 'bold' }}>
                  <Icon className="ti ti-plus" /> Add Next Question
                </button>
                <FieldError message={formErrorAt('questions')} />

              </div>
            </div>

            <div style={{ padding: '16px 24px', borderTop: '1px solid var(--line)', display: 'flex', justifyContent: 'flex-end', gap: '12px', background: '#f8fafc' }}>
              <button type="button" onClick={closeActivityForm} disabled={saving} style={{ border: '1px solid var(--line)', background: 'white', padding: '10px 16px', borderRadius: '8px', cursor: 'pointer' }}>Cancel</button>
              <button type="button" onClick={handleSaveQuiz} disabled={saving} style={{ border: 'none', background: '#006073', color: 'white', padding: '10px 16px', borderRadius: '8px', cursor: saving ? 'not-allowed' : 'pointer', fontWeight: 'bold', opacity: saving ? 0.6 : 1 }}>{saving ? 'Saving…' : (editingActivity ? 'Save Changes' : 'Save Quiz Draft')}</button>
            </div>
          </div>
        </div>
      )}

      {/* ── Quick View Modal ── */}
      {viewingActivity && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 1050, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div style={{ background: 'white', width: '100%', maxWidth: '600px', borderRadius: '18px', overflow: 'hidden' }}>
            <div style={{ padding: '20px 24px', background: '#006073', color: 'white', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: '18px' }}><Icon className="ti ti-eye" /> Quick View: {viewingActivity.type === 'poll' ? 'Poll' : 'Quiz'}</h3>
              <button type="button" onClick={() => setViewingActivity(null)} style={{ background: 'transparent', border: 'none', color: 'white', cursor: 'pointer' }}><Icon className="ti ti-close" /></button>
            </div>

            <div style={{ padding: '24px', maxHeight: '75vh', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '20px' }}>
              <div>
                <h4 style={{ margin: '0 0 8px 0', color: 'var(--ink)' }}>{viewingActivity.title}</h4>
                {viewingActivity.type === 'quiz' && (
                  <div style={{ fontSize: '13px', color: '#59757b' }}>
                    <Icon className="ti ti-timer" /> Duration: {viewingActivity.duration_minutes} Minutes
                  </div>
                )}
              </div>

              {viewingActivity.type === 'poll' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {(viewingActivity.payload?.options || []).map((opt, i) => (
                    <div key={i} style={{ padding: '12px 16px', background: '#f8fafc', border: '1px solid var(--line)', borderRadius: '8px', fontSize: '14px' }}>
                      {opt}
                    </div>
                  ))}
                </div>
              )}

              {viewingActivity.type === 'quiz' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                  {(viewingActivity.payload?.questions || []).map((q, i) => {
                    const content = q.question;
                    const correctIdx = q.correct_index;
                    const imageUrl = q.image_url;

                    return (
                      <div key={i} style={{ border: '1px solid var(--line)', borderRadius: '12px', padding: '16px' }}>
                        <div style={{ fontWeight: 'bold', marginBottom: '12px', color: '#006073' }}>Question {i + 1}</div>
                        <div style={{ marginBottom: '16px', whiteSpace: 'pre-wrap', fontSize: '14px' }}>{content}</div>
                        {imageUrl && (
                          <div style={{ marginBottom: '16px' }}>
                            <img src={imageUrl} alt={`Img ${i}`} style={{ maxWidth: '100%', borderRadius: '8px', border: '1px solid var(--line)' }} />
                          </div>
                        )}
                        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: '8px' }}>
                          {q.options.map((opt, oItx) => (
                            <div key={oItx} style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '10px 12px', borderRadius: '8px', background: correctIdx === oItx ? '#ecfdf5' : '#f8fafc', border: `1px solid ${correctIdx === oItx ? '#10b981' : 'var(--line)'}` }}>
                              <span style={{ fontWeight: 'bold', width: '20px', color: '#59757b' }}>{['A','B','C','D'][oItx]}</span>
                              <span style={{ fontSize: '14px', flex: 1 }}>{opt}</span>
                              {correctIdx === oItx && <Icon className="ti ti-check" style={{ color: '#10b981' }} />}
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

            </div>
            <div style={{ padding: '16px 24px', borderTop: '1px solid var(--line)', background: '#f8fafc', display: 'flex', justifyContent: 'flex-end' }}>
              <button type="button" onClick={() => setViewingActivity(null)} style={{ border: 'none', background: '#006073', color: 'white', padding: '10px 20px', borderRadius: '8px', cursor: 'pointer', fontWeight: 'bold' }}>Close Quick View</button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
