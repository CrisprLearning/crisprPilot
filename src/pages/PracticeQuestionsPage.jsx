import React, { useState, useMemo, useCallback, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import Icon from '../components/Icon';
import LatexText from '../components/LatexText';
import { confirmDialog } from '../components/DialogHost';
import { openPdf, loadTesseract } from '../lib/pdfOcr';
import {
  LEVEL_CODES, SUBJECT_CODES, addPracticeQuestion, chapterNumberForCode, createQuestionBundle,
  listBundleQuestions, listQuestionBundles, quizError, removeQuestionBundle, updatePracticeQuestion,
} from '../lib/quizApi';
import { CHAPTERS_BY_SUBJECT as chaptersBySubject, chapterCodeForName } from '../lib/questionBankApi';
import Select from '../components/Select';
import { newIdempotencyKey } from '../lib/api';
import { useToast } from '../lib/toast';

/* ── Helpers ── */
function fmtDate(ts) { if (!ts) return '—'; const d = new Date(ts); const m = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']; return `${m[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()} ${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`; }

/* ── Find last content line for image cropping ── */
function findLastContentLine(ctx, w, h) {
  const data = ctx.getImageData(0, 0, w, h).data;
  for (let y = h - 1; y >= 0; y--) { for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; if (data[i] < 250 || data[i+1] < 250 || data[i+2] < 250) return y; } }
  return h;
}

const BUNDLES_PER_PAGE = 6;

// The question text the server keeps with a question, at most.
const MAX_OCR_TEXT = 20000;

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

// Why a page was not saved, as a sentence for staff. The API's own refusals
// are already plain sentences; anything else (a response that is not in the
// API's error format, such as a crash page) is never shown as it came.
function pageFailureMessage(err) {
  const e = quizError(err);
  if (e.code === 'error') return 'The server could not save this page. Try again; if it keeps failing, tell the tech team.';
  return e.message;
}

// [{ message, pages: [1, 2] }], one entry per distinct reason, in page order.
function groupFailures(failures) {
  const groups = [];
  failures.forEach((failure) => {
    const group = groups.find((g) => g.message === failure.message);
    if (group) group.pages.push(failure.page);
    else groups.push({ message: failure.message, pages: [failure.page] });
  });
  return groups;
}

export default function PracticeQuestionsPage() {
  const showToast = useToast();
  const navigate = useNavigate();

  // Bundles: one page at a time from the API.
  const [bundles, setBundles] = useState([]);
  const [bundlesTotal, setBundlesTotal] = useState(0);
  const [bundleTotalPages, setBundleTotalPages] = useState(1);
  const [bundlesLoading, setBundlesLoading] = useState(true);
  const [bundlesError, setBundlesError] = useState('');
  const [bundleSearch, setBundleSearch] = useState('');
  const [bundleSearchKey, setBundleSearchKey] = useState('');
  const [bundlePage, setBundlePage] = useState(1);
  const bundlesRequestRef = useRef(0);

  // Selected bundles ({ [id]: bundle }) and their questions
  // ({ [id]: { status: 'loading' | 'ready' | 'error', rows, error } }).
  const [selectedBundles, setSelectedBundles] = useState({});
  const [bundleQuestions, setBundleQuestions] = useState({});
  // What this session knows beyond the list API, which returns neither the
  // image nor the answer: the stored URL of images uploaded here, and the
  // answers set here.
  const [sessionImages, setSessionImages] = useState({});
  const [sessionAnswers, setSessionAnswers] = useState({});

  // Processing
  const [processingMessage, setProcessingMessage] = useState('');
  const [processingProgress, setProcessingProgress] = useState(0);

  // Question viewer
  const [currentQIdx, setCurrentQIdx] = useState(0);
  const [verificationFilter, setVerificationFilter] = useState('all');
  const [savingField, setSavingField] = useState('');
  const [avgTimeDraft, setAvgTimeDraft] = useState('');

  const modalFileInputRef = useRef(null);
  const uploadingRef = useRef(false);
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [uploadModalName, setUploadModalName] = useState('');
  const [uploadModalFile, setUploadModalFile] = useState(null);
  const [uploadModalProcessing, setUploadModalProcessing] = useState(false);
  const [uploadModalResult, setUploadModalResult] = useState(null);

  /* ── Bundles ── */
  useEffect(() => {
    const t = setTimeout(() => { setBundleSearchKey(bundleSearch.trim()); setBundlePage(1); }, 350);
    return () => clearTimeout(t);
  }, [bundleSearch]);

  const loadBundles = useCallback(async () => {
    const request = bundlesRequestRef.current + 1;
    bundlesRequestRef.current = request;
    setBundlesLoading(true);
    setBundlesError('');
    try {
      const result = await listQuestionBundles({ page: bundlePage, size: BUNDLES_PER_PAGE, searchKey: bundleSearchKey });
      if (bundlesRequestRef.current !== request) return;
      setBundles(result.rows);
      setBundlesTotal(result.total);
      setBundleTotalPages(Math.max(1, result.totalPages));
    } catch (err) {
      if (bundlesRequestRef.current !== request) return;
      const message = quizError(err).message;
      setBundles([]);
      setBundlesTotal(0);
      setBundlesError(message);
      showToast('error', 'Could not load bundles', message);
    } finally {
      if (bundlesRequestRef.current === request) setBundlesLoading(false);
    }
  }, [bundlePage, bundleSearchKey, showToast]);

  useEffect(() => { loadBundles(); }, [loadBundles]);

  const loadBundleQuestions = useCallback(async (bundleId, { silent = false } = {}) => {
    if (!silent) setBundleQuestions(prev => ({ ...prev, [bundleId]: { status: 'loading', rows: [], error: '' } }));
    try {
      const rows = await listBundleQuestions(bundleId);
      setBundleQuestions(prev => ({ ...prev, [bundleId]: { status: 'ready', rows, error: '' } }));
    } catch (err) {
      const message = quizError(err).message;
      if (!silent) setBundleQuestions(prev => ({ ...prev, [bundleId]: { status: 'error', rows: [], error: message } }));
      showToast('error', 'Could not load questions', message);
    }
  }, [showToast]);

  const selectedBundleIds = useMemo(() => Object.keys(selectedBundles).map(Number), [selectedBundles]);
  const selectedBundleCount = selectedBundleIds.length;
  const selectedBundlesReady = selectedBundleIds.every(id => bundleQuestions[id]?.status === 'ready');
  const failedBundleIds = selectedBundleIds.filter(id => bundleQuestions[id]?.status === 'error');

  /* ── Filtered Questions ── */
  const selectedQuestions = useMemo(
    () => selectedBundleIds.flatMap(id => bundleQuestions[id]?.rows || []),
    [selectedBundleIds, bundleQuestions]
  );
  const filteredQuestions = useMemo(() => {
    if (verificationFilter === 'verified') return selectedQuestions.filter(q => q.verified);
    if (verificationFilter === 'unverified') return selectedQuestions.filter(q => !q.verified);
    return selectedQuestions;
  }, [selectedQuestions, verificationFilter]);

  const unverifiedCount = useMemo(() => selectedQuestions.filter(q => !q.verified).length, [selectedQuestions]);
  const allVerified = selectedBundlesReady && selectedQuestions.length > 0 && unverifiedCount === 0;

  // Ensure currentQIdx is in bounds
  useEffect(() => { if (currentQIdx >= filteredQuestions.length) setCurrentQIdx(0); }, [filteredQuestions.length, currentQIdx]);

  const currentQ = filteredQuestions[currentQIdx] || null;
  const currentQId = currentQ?.id;
  const currentAvgTime = currentQ?.avgTime;
  useEffect(() => { setAvgTimeDraft(currentAvgTime ? String(currentAvgTime) : ''); }, [currentQId, currentAvgTime]);

  /* ── Bundle helpers ── */
  const toggleBundle = (bundle) => {
    setCurrentQIdx(0);
    if (selectedBundles[bundle.id]) {
      setSelectedBundles(prev => { const n = { ...prev }; delete n[bundle.id]; return n; });
      return;
    }
    setSelectedBundles(prev => ({ ...prev, [bundle.id]: bundle }));
    if (bundleQuestions[bundle.id]?.status !== 'ready') loadBundleQuestions(bundle.id);
  };

  const deleteBundle = async (bundle) => {
    const ok = await confirmDialog({
      title: 'Delete Bundle',
      message: `Delete bundle "${bundle.title}"? This will permanently delete its questions and their images.`,
      confirmLabel: 'Delete', confirmIcon: 'ti-trash', danger: true,
    });
    if (!ok) return;
    let removed;
    try {
      removed = await removeQuestionBundle(bundle.id);
    } catch (err) {
      showToast('error', 'Delete failed', quizError(err).message);
      return;
    }
    setSelectedBundles(prev => { const n = { ...prev }; delete n[bundle.id]; return n; });
    setBundleQuestions(prev => { const n = { ...prev }; delete n[bundle.id]; return n; });
    if (removed?.bunnyCachePurged === false) {
      showToast('info', 'Deleted, image links may still open', `Bundle "${bundle.title}" and its images were deleted, but anyone who already has an image’s link may still be able to open it for some time: this server is not set up to clear the saved copies on the content network. Ask the technical team if they must be gone now.`, 12000);
    } else {
      showToast('success', 'Deleted', `Bundle "${bundle.title}" deleted.`);
    }
    if (bundles.length === 1 && bundlePage > 1) setBundlePage(p => p - 1);
    else loadBundles();
  };

  /* ── PDF Processing: every page becomes a question in a new bundle ── */
  const processPdf = async (file, title) => {
    setProcessingMessage('Loading PDF...');
    setProcessingProgress(0);

    const arrayBuffer = await file.arrayBuffer();
    const pdf = await openPdf(new Uint8Array(arrayBuffer));
    const totalPages = pdf.numPages;

    // OCR is best-effort: the text is stored with the question when available.
    let recognize = null;
    try { ({ recognize } = await loadTesseract()); } catch { recognize = null; }

    setProcessingMessage('Creating bundle...');
    const bundleId = await createQuestionBundle(title);

    let uploaded = 0;
    const failures = [];
    const uploadedImages = {};

    for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
      setProcessingMessage(`Uploading question ${pageNum} of ${totalPages}...`);

      // A page that cannot be read or saved is reported; the rest still go up.
      try {
        const page = await pdf.getPage(pageNum);
        const scale = 2.5;
        const viewport = page.getViewport({ scale });
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        await page.render({ canvasContext: ctx, viewport }).promise;

        // Crop
        const cropW = Math.min(6 * 300 * (scale / 2.5), canvas.width);
        const lastLine = findLastContentLine(ctx, canvas.width, canvas.height);
        const paddedH = Math.min(lastLine + 1 + 66, canvas.height);
        const cropped = document.createElement('canvas');
        const cctx = cropped.getContext('2d');
        cropped.width = cropW;
        cropped.height = paddedH;
        cctx.drawImage(canvas, 0, 0, cropW, paddedH, 0, 0, cropW, paddedH);
        const imageData = cropped.toDataURL('image/jpeg', 0.92);

        let ocrText = '';
        if (recognize) {
          try {
            const result = await recognize(imageData, 'eng');
            ocrText = (result.data.text || '').split('\n').map(l => l.trim()).filter(l => l.length >= 2 && /[a-zA-Z0-9]/.test(l)).join('\n').slice(0, MAX_OCR_TEXT);
          } catch { ocrText = ''; }
        }

        // No answer yet: it is set while reviewing the question.
        const saved = await addPracticeQuestion({
          questionSetReferenceNumber: bundleId,
          imageData,
          questionType: 'MCQ',
          answerType: 'SINGLE_CORRECT',
          questionMode: 'IMAGE',
          ocrText,
          verified: 0,
        }, { idempotencyKey: newIdempotencyKey() });
        uploaded += 1;
        if (saved.id && saved.questionURL) uploadedImages[saved.id] = saved.questionURL;
      } catch (err) {
        console.error(`Question bundle upload: page ${pageNum} failed`, err?.message || err);
        failures.push({ page: pageNum, message: pageFailureMessage(err) });
      }

      setProcessingProgress(Math.round((pageNum / totalPages) * 100));
    }

    // A bundle that got no question is not kept.
    let bundleRemoved = false;
    if (uploaded === 0) {
      try { await removeQuestionBundle(bundleId); bundleRemoved = true; } catch (err) { console.error('Could not remove the empty bundle', err?.message || err); }
    }

    setSessionImages(prev => ({ ...prev, ...uploadedImages }));
    return { title, totalPages, uploaded, failures, bundleRemoved };
  };

  /* ── Upload Question Bundle modal ── */
  const openUploadModal = () => { setUploadModalName(''); setUploadModalFile(null); setUploadModalProcessing(false); setUploadModalResult(null); setUploadModalOpen(true); };
  const closeUploadModal = () => {
    if (uploadModalProcessing) return;
    setUploadModalOpen(false); setUploadModalName(''); setUploadModalFile(null); setUploadModalResult(null);
  };
  const handleModalFileSelect = (e) => {
    const file = e.target.files?.[0];
    if (!file || file.type !== 'application/pdf') { if (file) showToast('info', 'Info', 'Please select a valid PDF file.'); setUploadModalFile(null); return; }
    setUploadModalFile(file);
  };
  const proceedUploadModal = async () => {
    // A ref, not state: two clicks in the same tick must not start two uploads.
    if (!uploadModalFile || !uploadModalName.trim() || uploadingRef.current) return;
    uploadingRef.current = true;
    const file = uploadModalFile;
    const name = uploadModalName.trim();
    setUploadModalResult(null);
    setUploadModalProcessing(true);
    try {
      const result = await processPdf(file, name);
      setUploadModalResult(result);
      if (result.failures.length === 0) showToast('success', 'Upload Complete', `${plural(result.uploaded, 'question')} created in "${name}".`);
      else if (result.uploaded === 0) showToast('error', 'Upload failed', `No question was created from "${file.name}".`);
      else showToast('error', 'Upload Incomplete', `${result.uploaded} of ${plural(result.totalPages, 'question')} uploaded.`);
    } catch (err) {
      // Before any page: the PDF could not be opened, or the bundle could not be created.
      console.error('PDF processing error:', err?.message || err);
      const message = err?.isAxiosError || err?.apiError ? pageFailureMessage(err) : 'This PDF could not be read. Check that the file opens, then try again.';
      setUploadModalResult({ title: name, error: message });
      showToast('error', 'Upload failed', message);
    } finally {
      uploadingRef.current = false;
      setUploadModalProcessing(false);
      setProcessingProgress(0);
      // Show the new bundle: newest first, on the first page.
      setBundleSearch('');
      if (bundlePage !== 1 || bundleSearchKey) { setBundleSearchKey(''); setBundlePage(1); } else loadBundles();
    }
  };

  /* ── Question field update ── */
  // `changes` is what update-single-quiz-question takes; `patch` is how the
  // same change reads in a list row. With `reload` the bundle is re-read so
  // the row carries the server's own names (chapter).
  const saveCurrentQ = async (field, changes, patch, { reload = false } = {}) => {
    if (!currentQ || savingField) return false;
    const question = currentQ;
    setSavingField(field);
    try {
      await updatePracticeQuestion(question.id, changes);
      setBundleQuestions(prev => {
        const entry = prev[question.bundleId];
        if (!entry) return prev;
        return { ...prev, [question.bundleId]: { ...entry, rows: entry.rows.map(q => (q.id === question.id ? { ...q, ...patch } : q)) } };
      });
      if (reload) await loadBundleQuestions(question.bundleId, { silent: true });
      return true;
    } catch (err) {
      showToast('error', 'Update failed', quizError(err).message);
      return false;
    } finally {
      setSavingField('');
    }
  };

  const saveAvgTime = (value) => {
    const seconds = Math.max(0, Math.floor(Number(value) || 0));
    setAvgTimeDraft(seconds ? String(seconds) : '');
    if (!currentQ || seconds === (Number(currentQ.avgTime) || 0)) return;
    saveCurrentQ('avgTime', { averageTimeToSolveProblem: seconds }, { avgTime: seconds });
  };
  const saveLevel = (level) => saveCurrentQ('level', { level: LEVEL_CODES[level] }, { level });
  const saveAnswer = async (answer) => {
    const question = currentQ;
    if (await saveCurrentQ('answer', { answerValue: answer }, {})) setSessionAnswers(prev => ({ ...prev, [question.id]: answer }));
  };
  const saveSubject = (subject) => saveCurrentQ(
    'subject',
    { classificationLevel1: SUBJECT_CODES[subject] || 0, classificationLevel2: 0 },
    { subject, chapter: '' },
  );
  const saveChapter = (code) => saveCurrentQ('chapter', { classificationLevel2: chapterNumberForCode(code) }, {}, { reload: true });
  const toggleVerified = () => { if (currentQ) saveCurrentQ('verified', { verified: currentQ.verified ? 0 : 1 }, { verified: !currentQ.verified }); };

  /* ── Create quiz ── */
  const createQuiz = () => {
    if (selectedBundleCount === 0) { showToast('info', 'Info', 'Select at least one bundle.'); return; }
    const param = encodeURIComponent('[' + selectedBundleIds.join(',') + ']');
    navigate(`/quiz-creation?bundlesSelected=${param}`);
  };

  const currentChapterCode = currentQ ? chapterCodeForName(currentQ.subject, currentQ.chapter) : '';
  // What was uploaded or picked in this session, else what the API has stored.
  const currentImage = currentQ ? (sessionImages[currentQ.id] || currentQ.imageUrl || null) : null;
  const currentAnswer = currentQ ? (sessionAnswers[currentQ.id] || currentQ.answer || null) : null;
  const hasBundleFilter = Boolean(bundleSearchKey);
  return (
    <div className="container-fluid data-table-page">

      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="fa fa-file-text-o" /></span>
          <div>
            <h2>Practice Questions</h2>
            <p>Upload question bundles, organize them into practice sets, and manage the practice repository.</p>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="page-action-button" onClick={openUploadModal}>
            <Icon className="ti ti-cloud-up" /> Upload Question Bundle
          </button>
        </div>
      </div>

      {/* ═══ Bundle Management Section ═══ */}
      <div style={{ background: 'white', padding: '20px', borderRadius: '8px', marginBottom: '30px', boxShadow: '0 1px 3px rgba(0,0,0,0.1)' }}>

        {/* Bundle Search */}
        {!bundlesError && (bundlesTotal > 0 || hasBundleFilter || bundleSearch) && (
          <div style={{ marginBottom: '15px', display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div style={{ position: 'relative', flex: 1, maxWidth: '300px' }}>
              <Icon className="ti ti-search" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: '#64748b' }} />
              <input type="text" value={bundleSearch} onChange={e => setBundleSearch(e.target.value)} className="form-control" placeholder="Search Bundles..." style={{ fontSize: '13px', padding: '8px 12px 8px 35px' }} />
            </div>
            {hasBundleFilter && !bundlesLoading && <span style={{ fontSize: '12px', color: '#64748b' }}>Found {bundlesTotal} bundle{bundlesTotal !== 1 ? 's' : ''}</span>}
          </div>
        )}

        {/* Bundles Grid */}
        {bundlesError ? (
          <div className="empty-state">
            <Icon className="ti ti-alert" />
            <h4>Could not load bundles</h4>
            <p>{bundlesError}</p>
            <button type="button" className="page-action-button" style={{ marginTop: 16 }} onClick={loadBundles}>
              <Icon className="ti ti-reload" /> Retry
            </button>
          </div>
        ) : bundlesLoading ? (
          <div style={{ textAlign: 'center', padding: '30px 20px', color: '#64748b' }}>
            <Icon className="ti ti-reload" style={{ fontSize: '28px', opacity: 0.5, display: 'block', marginBottom: '10px', animation: 'spin 1s linear infinite' }} />
            <div style={{ fontSize: '14px' }}>Loading bundles…</div>
          </div>
        ) : bundles.length > 0 ? (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: '15px' }}>
            {bundles.map(bundle => {
              const sel = !!selectedBundles[bundle.id];
              const loaded = bundleQuestions[bundle.id];
              return (
                <div key={bundle.id} onClick={() => toggleBundle(bundle)} style={{ border: `2px solid ${sel ? '#005f73' : '#e2e8f0'}`, borderRadius: '6px', padding: '15px', background: sel ? '#f0f8fa' : 'white', cursor: 'pointer', transition: 'all 0.2s' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <input type="checkbox" checked={sel} onChange={() => toggleBundle(bundle)} onClick={e => e.stopPropagation()} style={{ width: '18px', height: '18px', cursor: 'pointer' }} />
                      <strong style={{ fontSize: '15px', color: '#1e293b' }}>{bundle.title || `Bundle ${bundle.id}`}</strong>
                    </div>
                    <button onClick={e => { e.stopPropagation(); deleteBundle(bundle); }} style={{ padding: '4px 8px', fontSize: '11px', background: '#d1174a', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer' }}>
                      <Icon className="ti ti-trash" /> Delete
                    </button>
                  </div>
                  <div style={{ fontSize: '13px', color: '#64748b' }}>
                    {loaded?.status === 'ready' && <div><Icon className="ti ti-files" /> {plural(loaded.rows.length, 'question')}</div>}
                    {sel && loaded?.status === 'loading' && <div><Icon className="ti ti-reload" /> Loading questions…</div>}
                    <div style={{ marginTop: '5px' }}><Icon className="ti ti-calendar" /> {fmtDate(bundle.createdAt)}</div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div style={{ textAlign: 'center', padding: '30px 20px', color: '#64748b' }}>
            <Icon className="ti ti-package" style={{ fontSize: '40px', opacity: 0.5, display: 'block', marginBottom: '10px' }} />
            <div style={{ fontSize: '14px' }}>{hasBundleFilter ? 'No bundles match your search.' : 'No bundles yet. Upload a PDF to create your first bundle.'}</div>
          </div>
        )}

        {/* Bottom: Pagination + Create Quiz */}
        {!bundlesError && (bundlesTotal > 0 || selectedBundleCount > 0) && (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '20px', paddingTop: '15px', borderTop: '1px solid #e2e8f0' }}>
            {bundleTotalPages > 1 ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <button onClick={() => setBundlePage(p => Math.max(1, p - 1))} disabled={bundlePage === 1} className="btn btn-sm" style={{ padding: '6px 12px', fontSize: '12px' }}><Icon className="ti ti-angle-left" /> Prev</button>
                <span style={{ fontSize: '13px', color: '#334155' }}>Page {bundlePage} of {bundleTotalPages}</span>
                <button onClick={() => setBundlePage(p => Math.min(bundleTotalPages, p + 1))} disabled={bundlePage >= bundleTotalPages} className="btn btn-sm" style={{ padding: '6px 12px', fontSize: '12px' }}>Next <Icon className="ti ti-angle-right" /></button>
              </div>
            ) : <div />}
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '5px' }}>
              <button onClick={createQuiz} disabled={selectedBundleCount === 0 || !allVerified} style={{ padding: '10px 20px', fontSize: '14px', fontWeight: 600, background: '#005f73', color: 'white', border: 'none', borderRadius: '6px', cursor: selectedBundleCount > 0 && allVerified ? 'pointer' : 'not-allowed', opacity: selectedBundleCount > 0 && allVerified ? 1 : 0.6, display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Icon className="ti ti-plus" /> Create Quiz from Selected Bundles
                {selectedBundleCount > 0 && <span style={{ background: 'rgba(255,255,255,0.2)', padding: '2px 8px', borderRadius: '10px', fontSize: '12px' }}>{selectedBundleCount}</span>}
              </button>
              {selectedBundleCount > 0 && selectedBundlesReady && unverifiedCount > 0 && (
                <span style={{ fontSize: '11px', color: '#7a4a00', display: 'flex', alignItems: 'center', gap: '5px' }}>
                  <Icon className="ti ti-alert-triangle" />
                  {unverifiedCount} of {selectedQuestions.length} questions not verified. Verify them to continue.
                </span>
              )}
              {selectedBundleCount > 0 && allVerified && (
                <span style={{ fontSize: '11px', color: '#0d3b2f', display: 'flex', alignItems: 'center', gap: '5px' }}>
                  <Icon className="ti ti-check" /> All {selectedQuestions.length} questions verified
                </span>
              )}
            </div>
          </div>
        )}
      </div>

      {/* ═══ Questions Preview Section ═══ */}
      {selectedBundleCount > 0 && (
        <div style={{ background: 'white', padding: '30px', borderRadius: '8px', boxShadow: '0 2px 8px rgba(0,0,0,0.1)' }}>
          {/* Header */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '15px', marginBottom: '20px', paddingBottom: '15px', borderBottom: '2px solid #e2e8f0' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '15px' }}>
              <h3 style={{ margin: 0, color: '#1e293b' }}>Questions Preview</h3>
              <div style={{ fontSize: '14px', color: '#64748b' }}>
                Total: <strong>{filteredQuestions.length}</strong> {filteredQuestions.length === 1 ? 'question' : 'questions'}
                <span style={{ color: '#005f73', marginLeft: '10px' }}>({selectedBundleCount} bundle{selectedBundleCount > 1 ? 's' : ''} selected)</span>
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '15px' }}>
              <Select value={verificationFilter} onChange={e => { setVerificationFilter(e.target.value); setCurrentQIdx(0); }} className="form-control" style={{ width: 'auto', fontSize: '12px', padding: '6px 10px', borderRadius: '4px', cursor: 'pointer' }}>
                <option value="all">All Questions</option>
                <option value="verified">Verified Only</option>
                <option value="unverified">Unverified Only</option>
              </Select>
              {filteredQuestions.length > 1 && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <button onClick={() => setCurrentQIdx(i => Math.max(0, i - 1))} disabled={currentQIdx === 0} className="btn btn-sm" style={{ padding: '6px 12px', fontSize: '12px' }}><Icon className="ti ti-angle-left" /> Prev</button>
                  <span style={{ fontSize: '13px', color: '#334155', fontWeight: 600 }}>{currentQIdx + 1} / {filteredQuestions.length}</span>
                  <button onClick={() => setCurrentQIdx(i => Math.min(filteredQuestions.length - 1, i + 1))} disabled={currentQIdx >= filteredQuestions.length - 1} className="btn btn-sm" style={{ padding: '6px 12px', fontSize: '12px' }}>Next <Icon className="ti ti-angle-right" /></button>
                </div>
              )}
            </div>
          </div>

          {failedBundleIds.length > 0 && (
            <div style={{ marginBottom: '20px', padding: '12px 15px', background: '#fdecea', borderLeft: '4px solid #d1174a', borderRadius: '4px', fontSize: '13px', color: '#b0123f', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px' }}>
              <Icon className="ti ti-alert" />
              <span>Could not load the questions of {failedBundleIds.map(id => `"${selectedBundles[id]?.title || `Bundle ${id}`}"`).join(', ')}.</span>
              <button type="button" className="btn btn-sm" style={{ padding: '4px 10px', fontSize: '12px' }} onClick={() => failedBundleIds.forEach(id => loadBundleQuestions(id))}>
                <Icon className="ti ti-reload" /> Retry
              </button>
            </div>
          )}

          {/* Single Question Card */}
          {currentQ ? (
            <div style={{ border: '1px solid #e2e8f0', borderRadius: '8px', overflow: 'hidden', transition: 'all 0.3s' }}>
              {/* Question Header */}
              <div style={{ background: '#f8fafc', padding: '15px 20px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #e2e8f0', flexWrap: 'wrap', gap: '10px' }}>
                <div style={{ fontWeight: 600, color: '#005f73', fontSize: '14px' }}>
                  Question #{currentQIdx + 1} • ID: {currentQ.id}
                  <span style={{ fontSize: '12px', color: '#005f73', fontWeight: 600, marginLeft: '8px', background: '#e3f2f5', padding: '2px 8px', borderRadius: '4px' }}><Icon className="ti ti-package" /> {selectedBundles[currentQ.bundleId]?.title || `Bundle ${currentQ.bundleId}`}</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  {currentQ.challenged && <span style={{ padding: '4px 10px', borderRadius: '12px', fontSize: '11px', fontWeight: 600, background: '#fdecea', color: '#b0123f' }}>Challenged</span>}
                  <span onClick={toggleVerified} style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', cursor: savingField ? 'wait' : 'pointer', padding: '4px 12px', borderRadius: '12px', fontSize: '11px', fontWeight: 600, textTransform: 'uppercase', marginLeft: '10px', background: currentQ.verified ? '#e3f5ea' : '#fff1c9', color: currentQ.verified ? '#0d3b2f' : '#7a4a00' }} title="Click to toggle verification status">
                    <span style={{ width: '8px', height: '8px', borderRadius: '50%', display: 'inline-block', background: currentQ.verified ? '#146a62' : '#ffc107' }}></span>
                    {currentQ.verified ? 'Verified' : 'Unverified'}
                  </span>
                </div>
              </div>

              {/* Question Image */}
              <div style={{ padding: '20px' }}>
                <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '15px' }}>
                  {currentImage ? (
                    <img src={currentImage} alt={`Question ${currentQIdx + 1}`} style={{ maxWidth: '100%', height: 'auto', maxHeight: '800px', border: '1px solid #e2e8f0', borderRadius: '6px', boxShadow: '0 2px 4px rgba(0,0,0,0.1)' }} />
                  ) : currentQ.text ? (
                    // A question stored as text (maths between $…$) instead of an image.
                    <div data-testid="practice-question-text" style={{ width: '100%', padding: '20px', fontSize: '15px', color: '#1e293b', whiteSpace: 'pre-wrap', lineHeight: 1.6, background: '#fff', border: '1px solid #e2e8f0', borderRadius: '6px' }}>
                      <LatexText text={currentQ.text} />
                    </div>
                  ) : (
                    <div style={{ width: '100%', padding: '40px 20px', textAlign: 'center', color: '#64748b', background: '#f8fafc', border: '1px dashed #e2e8f0', borderRadius: '6px' }}>
                      <Icon className="ti ti-image" style={{ fontSize: '40px', opacity: 0.5, display: 'block', marginBottom: '10px' }} />
                      <div style={{ fontSize: '14px' }}>This question has no image or text stored.</div>
                    </div>
                  )}
                </div>
                {/* The stored solution, when the question has one. */}
                {currentQ.solutionUrl ? (
                  <details key={currentQ.id} style={{ marginBottom: '15px' }}>
                    <summary style={{ cursor: 'pointer', fontSize: '13px', fontWeight: 600, color: '#005f73' }}><Icon className="ti ti-light-bulb" /> Show solution</summary>
                    <div style={{ display: 'flex', justifyContent: 'center', marginTop: '10px' }}>
                      <img src={currentQ.solutionUrl} alt={`Solution to question ${currentQIdx + 1}`} style={{ maxWidth: '100%', height: 'auto', maxHeight: '800px', border: '1px solid #e2e8f0', borderRadius: '6px' }} />
                    </div>
                  </details>
                ) : null}
              </div>

              {/* Question Metadata (inline editing) */}
              <div style={{ padding: '15px 20px', background: '#f8fafc', borderTop: '1px solid #e2e8f0' }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 2fr', gap: '15px' }}>
                  {/* Average Time */}
                  <div style={{ display: 'flex', flexDirection: 'column' }}>
                    <label style={{ fontSize: '11px', color: '#64748b', marginBottom: '5px', textTransform: 'uppercase', fontWeight: 600 }}>Avg Time</label>
                    <input type="text" value={avgTimeDraft} onChange={e => setAvgTimeDraft(e.target.value.replace(/\D/g, ''))} onBlur={e => saveAvgTime(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} className="form-control" placeholder="seconds" maxLength="4" style={{ fontSize: '13px', padding: '6px 10px' }} />
                    <div style={{ marginTop: '5px', display: 'flex', flexWrap: 'wrap', gap: '3px' }}>
                      {[30, 60, 120, 180].map(v => (
                        <span key={v} onClick={() => saveAvgTime(v)} style={{ padding: '2px 6px', background: '#e2e8f0', borderRadius: '4px', fontSize: '10px', cursor: 'pointer', userSelect: 'none' }}>{v >= 60 ? `${v / 60}m` : `${v}s`}</span>
                      ))}
                    </div>
                  </div>

                  {/* Difficulty Level */}
                  <div style={{ display: 'flex', flexDirection: 'column' }}>
                    <label style={{ fontSize: '11px', color: '#64748b', marginBottom: '5px', textTransform: 'uppercase', fontWeight: 600 }}>Level</label>
                    <div style={{ display: 'flex', gap: '5px' }}>
                      {['Easy', 'Medium', 'Hard'].map(lvl => (
                        <button key={lvl} onClick={() => saveLevel(lvl)} disabled={Boolean(savingField)} style={{ flex: 1, padding: '6px', fontSize: '11px', border: '1px solid #e2e8f0', borderRadius: '4px', cursor: 'pointer', background: currentQ.level === lvl ? (lvl === 'Easy' ? '#146a62' : lvl === 'Medium' ? '#ffc107' : '#d1174a') : 'white', color: currentQ.level === lvl ? 'white' : '#1e293b', fontWeight: currentQ.level === lvl ? 600 : 400 }}>{lvl}</button>
                      ))}
                    </div>
                  </div>

                  {/* Correct Answer */}
                  <div style={{ display: 'flex', flexDirection: 'column' }}>
                    <label style={{ fontSize: '11px', color: '#64748b', marginBottom: '5px', textTransform: 'uppercase', fontWeight: 600 }}>Correct Answer</label>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '5px' }}>
                      {['A', 'B', 'C', 'D'].map(ans => (
                        <button key={ans} onClick={() => saveAnswer(ans)} disabled={Boolean(savingField)} style={{ padding: '6px', fontSize: '12px', fontWeight: 600, border: '1px solid #e2e8f0', borderRadius: '4px', cursor: 'pointer', background: currentAnswer === ans ? '#146a62' : 'white', color: currentAnswer === ans ? 'white' : '#1e293b' }}>{ans}</button>
                      ))}
                    </div>
                    <div style={{ marginTop: '5px', fontSize: '10px', color: '#64748b' }}>
                      {currentAnswer ? `Saved as ${currentAnswer}.` : 'No answer is stored yet; pick one to set it.'}
                    </div>
                  </div>

                  {/* Module + Chapter */}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: '10px' }}>
                    <div style={{ display: 'flex', flexDirection: 'column' }}>
                      <label style={{ fontSize: '11px', color: '#64748b', marginBottom: '5px', textTransform: 'uppercase', fontWeight: 600 }}>Module</label>
                      <Select value={currentQ.subject || ''} disabled={Boolean(savingField)} onChange={e => saveSubject(e.target.value)} className="form-control" style={{ fontSize: '13px', padding: '6px 10px' }}>
                        <option value="">None</option>
                        <option value="Physics">Physics</option>
                        <option value="Chemistry">Chemistry</option>
                        <option value="Mathematics">Mathematics</option>
                        <option value="Biology">Biology</option>
                      </Select>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column' }}>
                      <label style={{ fontSize: '11px', color: '#64748b', marginBottom: '5px', textTransform: 'uppercase', fontWeight: 600 }}>
                        Chapter {currentQ.subject ? `from ${currentQ.subject}` : ''}
                      </label>
                      <Select value={currentChapterCode} disabled={Boolean(savingField) || !currentQ.subject} onChange={e => saveChapter(e.target.value)} className="form-control" style={{ fontSize: '13px', padding: '6px 10px' }}>
                        <option value="">None</option>
                        {currentQ.subject && chaptersBySubject[currentQ.subject]?.map(grp => (
                          <optgroup key={grp.group} label={grp.group}>
                            {grp.items.map(ch => <option key={ch.code} value={ch.code}>{ch.label}</option>)}
                          </optgroup>
                        ))}
                      </Select>
                      {currentQ.chapter && !currentChapterCode && (
                        <div style={{ marginTop: '5px', fontSize: '10px', color: '#64748b' }}>Current: {currentQ.chapter}</div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ) : !selectedBundlesReady && failedBundleIds.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '60px 20px', color: '#64748b' }}>
              <Icon className="ti ti-reload" style={{ fontSize: '40px', opacity: 0.5, marginBottom: '15px', display: 'block', animation: 'spin 1s linear infinite' }} />
              <p>Loading questions…</p>
            </div>
          ) : (
            <div style={{ textAlign: 'center', padding: '60px 20px' }}>
              <Icon className="ti ti-clipboard" style={{ fontSize: '64px', color: '#e2e8f0', marginBottom: '20px', display: 'block' }} />
              <h4 style={{ color: '#334155', marginBottom: '8px' }}>No Questions</h4>
              <p style={{ color: '#64748b' }}>{verificationFilter === 'all' ? 'The selected bundles have no questions.' : 'No questions match this filter.'}</p>
            </div>
          )}
        </div>
      )}

      {uploadModalOpen && (
        <div className="legacy-modal-backdrop active" onClick={closeUploadModal}>
          <div className="legacy-modal-dialog" onClick={e => e.stopPropagation()}>
            <div className="legacy-modal-header">
              <h3><Icon className="ti ti-cloud-up" /> Upload Question Bundle</h3>
              {!uploadModalProcessing && (
                <button className="legacy-modal-close" onClick={closeUploadModal}><Icon className="ti ti-close" /></button>
              )}
            </div>
            <div className="legacy-modal-body">
              {uploadModalResult ? (
                <div style={{ textAlign: 'center', padding: '20px 10px' }}>
                  {uploadModalResult.error || uploadModalResult.failures.length > 0 ? (
                    <>
                      <div style={{ width: '56px', height: '56px', borderRadius: '50%', background: '#fdecea', color: '#d1174a', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 16px', fontSize: '28px' }}>
                        <Icon className="ti ti-alert" />
                      </div>
                      {uploadModalResult.error ? (
                        <div style={{ fontSize: '15px', fontWeight: 600, color: '#1e293b' }}>The upload failed: {uploadModalResult.error}</div>
                      ) : (
                        <>
                          <div style={{ fontSize: '15px', fontWeight: 600, color: '#1e293b' }}>
                            {uploadModalResult.uploaded === 0
                              ? 'No question was created.'
                              : `${uploadModalResult.uploaded} of ${plural(uploadModalResult.totalPages, 'question')} ${uploadModalResult.totalPages === 1 ? 'was' : 'were'} uploaded.`}
                          </div>
                          {groupFailures(uploadModalResult.failures).map(group => (
                            <div key={group.message} style={{ fontSize: '13px', color: '#64748b', marginTop: '8px' }}>
                              {group.pages.length === 1 ? 'Page' : 'Pages'} {group.pages.join(', ')}: {group.message}
                            </div>
                          ))}
                          {uploadModalResult.uploaded === 0 && (
                            <div style={{ fontSize: '13px', color: '#64748b', marginTop: '8px' }}>
                              {uploadModalResult.bundleRemoved
                                ? `The bundle "${uploadModalResult.title}" was not kept.`
                                : `The empty bundle "${uploadModalResult.title}" could not be removed; delete it from the list.`}
                            </div>
                          )}
                        </>
                      )}
                    </>
                  ) : (
                    <>
                      <div style={{ width: '56px', height: '56px', borderRadius: '50%', background: '#e3f5ea', color: '#146a62', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 16px', fontSize: '28px' }}>
                        <Icon className="ti ti-check" />
                      </div>
                      <div style={{ fontSize: '16px', fontWeight: 600, color: '#1e293b' }}>{plural(uploadModalResult.uploaded, 'question')} uploaded. You can close this window.</div>
                    </>
                  )}
                </div>
              ) : uploadModalProcessing ? (
                <div style={{ padding: '10px 0' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px', color: '#005f73' }}>
                    <Icon className="ti ti-reload" style={{ fontSize: '18px', animation: 'spin 1s linear infinite' }} />
                    <strong>{processingMessage || 'Processing...'}</strong>
                  </div>
                  <div style={{ width: '100%', height: '24px', background: '#e2e8f0', borderRadius: '12px', overflow: 'hidden' }}>
                    <div style={{ height: '100%', width: `${processingProgress}%`, background: 'linear-gradient(135deg, #005f73 0%, #008a9e 100%)', color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '12px', fontWeight: 600, transition: 'width 0.3s ease' }}>
                      {processingProgress}%
                    </div>
                  </div>
                </div>
              ) : (
                <>
                  <div className="form-group" style={{ marginBottom: '20px' }}>
                    <label style={{ display: 'block', fontWeight: 600, color: '#1e293b', marginBottom: '8px', fontSize: '14px' }}>Bundle Name</label>
                    <input type="text" value={uploadModalName} onChange={e => setUploadModalName(e.target.value)} className="form-control" placeholder="Enter bundle name..." autoFocus />
                  </div>
                  <div className="form-group" style={{ marginBottom: '4px' }}>
                    <label style={{ display: 'block', fontWeight: 600, color: '#1e293b', marginBottom: '8px', fontSize: '14px' }}>PDF File</label>
                    <input ref={modalFileInputRef} type="file" accept="application/pdf" style={{ display: 'none' }} onChange={handleModalFileSelect} />
                    <button type="button" onClick={() => modalFileInputRef.current?.click()} style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '10px 18px', fontSize: '14px', fontWeight: 500, background: '#f1f5f9', color: '#005f73', border: '1px solid #cbd5e1', borderRadius: '6px', cursor: 'pointer' }}>
                      <Icon className="ti ti-file" /> Choose File
                    </button>
                    {uploadModalFile && (
                      <span style={{ marginLeft: '12px', fontSize: '13px', color: '#1e293b' }}>
                        <Icon className="ti ti-check" style={{ color: '#146a62', marginRight: '4px' }} />{uploadModalFile.name}
                      </span>
                    )}
                    <div style={{ fontSize: '12px', color: '#64748b', marginTop: '8px' }}>Each page in the PDF becomes a question.</div>
                  </div>
                </>
              )}
            </div>
            <div className="legacy-modal-footer">
              {uploadModalResult ? (
                <button className="legacy-btn legacy-btn-success" onClick={closeUploadModal}>
                  <Icon className="ti ti-close" /> Close
                </button>
              ) : uploadModalProcessing ? (
                <button className="legacy-btn legacy-btn-default" disabled>Processing…</button>
              ) : (
                <>
                  <button className="legacy-btn legacy-btn-default" onClick={closeUploadModal}>Cancel</button>
                  <button className="legacy-btn legacy-btn-success" onClick={proceedUploadModal} disabled={!uploadModalFile || !uploadModalName.trim()}>
                    <Icon className="ti ti-check" /> Proceed
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      <style>{`
        @keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
      `}</style>
    </div>
  );
}
