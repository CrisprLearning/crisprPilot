import React, { useState, useMemo, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import ToastRegion from '../components/ToastRegion';
import Icon from '../components/Icon';
import { apiErrorMessage } from '../lib/api';
import { getBundleContent, getChapterParts, listAllBundles } from '../lib/courseApi';
import Select from '../components/Select';
import VideoPreview from '../components/VideoPreview';

function getPageNumbers(currentPage, totalPages) {
  const pages = [];
  const maxVisible = 5;
  let start = Math.max(1, currentPage - 2);
  const end = Math.min(totalPages, start + maxVisible - 1);
  if (end - start < maxVisible - 1) start = Math.max(1, end - maxVisible + 1);
  for (let page = start; page <= end; page += 1) pages.push(page);
  return pages;
}

// What a part is called when the API gives it no title: a quiz or video that
// no longer exists, or a material stored before file names were kept (named by
// its file type, as Course Management does).
function fallbackPartTitle(part) {
  if (part.type === 'QUIZ') return `Quiz ${part.ref}`;
  if (part.type === 'RECAP') return `Recap test ${part.ref}`;
  if (part.type === 'MATERIAL') {
    const extension = String(part.url || '').split('?')[0].split('.').pop();
    return part.url && extension && extension.length <= 4 ? `Material (${extension.toUpperCase()})` : 'Material';
  }
  if (part.type === 'VIDEO') return `Video ${part.ref}`;
  return String(part.ref);
}

export default function CourseViewPage() {
  const [toasts, setToasts] = useState([]);

  // What is open lives in the URL (the Courses page links here with it):
  //   ?courseCode=<catalog code>&bundleId=<bundle id>&segment=&module=&chapter=&part=<index>
  const [searchParams, setSearchParams] = useSearchParams();
  const courseCodeParam = searchParams.get('courseCode') || '';
  const bundleIdParam = searchParams.get('bundleId') || '';
  const selectedSegmentId = searchParams.get('segment') || '';
  const selectedModuleId = searchParams.get('module') || '';
  const selectedChapterId = searchParams.get('chapter') || '';
  const partParam = searchParams.get('part');

  // Course bundles (course/list-bundles): the Select Course list, and how a
  // course code in the URL is matched to its bundle.
  const [bundles, setBundles] = useState([]);
  const [bundlesState, setBundlesState] = useState('loading'); // loading | ready | error
  const [bundlesError, setBundlesError] = useState('');

  // The open bundle's syllabus (course/get-content).
  const [courseData, setCourseData] = useState(null);
  const [courseState, setCourseState] = useState('idle'); // idle | loading | ready | error
  const [courseError, setCourseError] = useState('');
  const [courseReload, setCourseReload] = useState(0);

  // The open chapter's parts (course/get-content for one chapter).
  const [parts, setParts] = useState([]);
  const [partsState, setPartsState] = useState('idle'); // idle | loading | ready | error
  const [partsError, setPartsError] = useState('');
  const [partsReload, setPartsReload] = useState(0);

  const [selectCourseModalOpen, setSelectCourseModalOpen] = useState(false);
  const [courseSearchQuery, setCourseSearchQuery] = useState('');
  const [coursePage, setCoursePage] = useState(1);
  const [coursePageSize, setCoursePageSize] = useState(10);

  function showToast(type, title, message) {
    const id = Date.now() + Math.random();
    setToasts((current) => [...current, { id, type, title, message }]);
    window.setTimeout(() => setToasts((current) => current.filter((toast) => toast.id !== id)), 4000);
  }

  function updateParams(changes, { replace = false } = {}) {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      Object.entries(changes).forEach(([key, value]) => {
        if (value === null || value === undefined || value === '') next.delete(key);
        else next.set(key, String(value));
      });
      return next;
    }, { replace });
  }

  async function loadBundles() {
    setBundlesState('loading');
    setBundlesError('');
    try {
      setBundles(await listAllBundles());
      setBundlesState('ready');
    } catch (err) {
      const message = apiErrorMessage(err, 'Could not load courses.');
      setBundlesError(message);
      setBundlesState('error');
      showToast('error', 'Could not load courses', message);
    }
  }

  useEffect(() => {
    loadBundles();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Which bundle the URL asks for: the one sold under ?courseCode, else ?bundleId.
  const bundleByCode = useMemo(() => {
    if (!courseCodeParam) return null;
    const code = courseCodeParam.toLowerCase();
    return bundles.find((b) => (b.code || '').toLowerCase() === code) || null;
  }, [bundles, courseCodeParam]);
  // A course code can only be matched once the list is in; a bare id needs no list.
  const waitingForBundles = !!courseCodeParam && bundlesState === 'loading';
  const activeBundleId = waitingForBundles ? '' : String(bundleByCode ? bundleByCode.id : bundleIdParam);
  const activeBundle = useMemo(
    () => bundleByCode || bundles.find((b) => String(b.id) === activeBundleId) || null,
    [bundleByCode, bundles, activeBundleId],
  );

  useEffect(() => {
    if (!activeBundleId) {
      setCourseData(null);
      setCourseState('idle');
      return undefined;
    }
    let cancelled = false;
    setCourseState('loading');
    setCourseError('');
    getBundleContent(activeBundleId)
      .then((content) => {
        if (cancelled) return;
        setCourseData({
          bundleId: activeBundleId,
          title: content.title || '',
          segments: (content.content || []).map((segment) => ({
            id: String(segment.segment),
            title: segment.name || `Segment ${segment.segment}`,
            modules: (segment.modules || []).map((module) => ({
              id: String(module.moduleId),
              name: module.moduleName || '',
              chapters: (module.chapters || []).map((chapter) => ({
                id: String(chapter.chapterId),
                name: chapter.title || '',
                enabled: chapter.enabled === true,
              })),
            })),
          })),
        });
        setCourseState('ready');
      })
      .catch((err) => {
        if (cancelled) return;
        const message = apiErrorMessage(err, 'Could not load this course.');
        setCourseData(null);
        setCourseError(message);
        setCourseState('error');
        showToast('error', 'Could not load course', message);
      });
    return () => { cancelled = true; };
  }, [activeBundleId, courseReload]); // eslint-disable-line react-hooks/exhaustive-deps

  // Derived state. While another course is loading, the old one is not shown.
  const courseReady = courseState === 'ready' && !!courseData && courseData.bundleId === activeBundleId;
  const availableSegments = courseReady ? courseData.segments : [];

  const selectedSegment = useMemo(() => {
    return availableSegments.find(s => s.id === selectedSegmentId) || null;
  }, [availableSegments, selectedSegmentId]);

  const availableModules = selectedSegment?.modules || [];

  const selectedModule = useMemo(() => {
    return availableModules.find(m => m.id === selectedModuleId) || null;
  }, [availableModules, selectedModuleId]);

  const availableChapters = selectedModule?.chapters || [];

  const chapterData = useMemo(() => {
    return availableChapters.find(c => c.id === selectedChapterId) || null;
  }, [availableChapters, selectedChapterId]);

  // When the URL names no segment/module/chapter (or one this course does not
  // have), fall to the first one, and write that back to the URL.
  useEffect(() => {
    if (!courseReady) return;
    const seg = selectedSegment || availableSegments[0] || null;
    const mod = (selectedSegment && selectedModule) || seg?.modules?.[0] || null;
    const chap = (selectedSegment && selectedModule && chapterData) || mod?.chapters?.[0] || null;
    const want = { segment: seg ? seg.id : '', module: mod ? mod.id : '', chapter: chap ? chap.id : '' };
    if (want.segment !== selectedSegmentId || want.module !== selectedModuleId || want.chapter !== selectedChapterId) {
      updateParams({ ...want, part: null }, { replace: true });
    }
  }, [courseReady, courseData, selectedSegmentId, selectedModuleId, selectedChapterId]); // eslint-disable-line react-hooks/exhaustive-deps

  const chapterKey = courseReady && chapterData
    ? `${activeBundleId}/${selectedSegmentId}/${selectedModuleId}/${selectedChapterId}`
    : '';

  useEffect(() => {
    if (!chapterKey) {
      setParts([]);
      setPartsState('idle');
      return undefined;
    }
    let cancelled = false;
    setParts([]);
    setPartsState('loading');
    setPartsError('');
    getChapterParts(activeBundleId, selectedSegmentId, selectedModuleId, selectedChapterId)
      .then((chapter) => {
        if (cancelled) return;
        setParts(chapter.parts.map((part, index) => ({
          id: String(index),
          type: part.type,
          title: part.title || fallbackPartTitle(part),
          duration: part.duration,
          reference: part.libraryId || part.ref,
          // A material's stored file, when it still has one.
          url: part.url || null,
        })));
        setPartsState('ready');
      })
      .catch((err) => {
        if (cancelled) return;
        const message = apiErrorMessage(err, 'Could not load this chapter.');
        setPartsError(message);
        setPartsState('error');
        showToast('error', 'Could not load chapter', message);
      });
    return () => { cancelled = true; };
  }, [chapterKey, partsReload]); // eslint-disable-line react-hooks/exhaustive-deps

  // ?part is the part's position in the chapter, from 0.
  const selectedPartIndex = useMemo(() => {
    if (parts.length === 0) return -1;
    const index = Number.parseInt(partParam ?? '0', 10);
    return Number.isInteger(index) && index >= 0 && index < parts.length ? index : 0;
  }, [parts, partParam]);

  const selectedPart = parts[selectedPartIndex] || null;
  const selectedPartId = selectedPart ? selectedPart.id : '';
  const setSelectedPartId = (id) => updateParams({ part: id }, { replace: true });

  // Handlers
  const handleSegmentChange = (e) => {
    const sId = e.target.value;
    // Reset down the chain
    const seg = availableSegments.find(s => s.id === sId);
    const mod = seg?.modules?.[0];
    const chap = mod?.chapters?.[0];
    updateParams({ segment: sId, module: mod ? mod.id : null, chapter: chap ? chap.id : null, part: null });
  };

  const handleModuleChange = (e) => {
    const mId = e.target.value;
    const mod = availableModules.find(m => m.id === mId);
    const chap = mod?.chapters?.[0];
    updateParams({ module: mId, chapter: chap ? chap.id : null, part: null });
  };

  const handleChapterChange = (e) => {
    updateParams({ chapter: e.target.value, part: null });
  };

  const hasPreviousPart = selectedPartIndex > 0;
  const hasNextPart = selectedPartIndex >= 0 && selectedPartIndex < parts.length - 1;

  const previousPart = () => {
    if (hasPreviousPart) {
      setSelectedPartId(parts[selectedPartIndex - 1].id);
    }
  };

  const nextPart = () => {
    if (hasNextPart) {
      setSelectedPartId(parts[selectedPartIndex + 1].id);
    }
  };

  // Format seconds to mm:ss ("—" when the API gives no duration)
  const formatDuration = (seconds) => {
    if (seconds == null) return '—';
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  // Select Course logic
  const filteredCoursesArray = useMemo(() => {
    if (!courseSearchQuery) return bundles;
    const q = courseSearchQuery.toLowerCase();
    return bundles.filter(c => (c.title || '').toLowerCase().includes(q) || (c.code || '').toLowerCase().includes(q));
  }, [bundles, courseSearchQuery]);

  // Pagination for the Select Course modal table.
  const courseTotal = filteredCoursesArray.length;
  const courseTotalPages = Math.max(1, Math.ceil(courseTotal / coursePageSize));
  const safeCoursePage = Math.min(coursePage, courseTotalPages);
  const pagedCourses = useMemo(() => {
    const start = (safeCoursePage - 1) * coursePageSize;
    return filteredCoursesArray.slice(start, start + coursePageSize);
  }, [filteredCoursesArray, safeCoursePage, coursePageSize]);
  const coursePageNumbers = useMemo(() => getPageNumbers(safeCoursePage, courseTotalPages), [safeCoursePage, courseTotalPages]);
  const courseShowingStart = courseTotal === 0 ? 0 : (safeCoursePage - 1) * coursePageSize + 1;
  const courseShowingEnd = Math.min(safeCoursePage * coursePageSize, courseTotal);

  useEffect(() => {
    setCoursePage(1);
  }, [courseSearchQuery, selectCourseModalOpen]);

  const openSelectCourseModal = () => {
    setSelectCourseModalOpen(true);
    if (bundlesState === 'error') loadBundles();
  };

  // Switch course: the URL changes, and the course loads from it.
  const selectCourseFromModal = (bundle) => {
    setSelectCourseModalOpen(false);
    updateParams({ courseCode: bundle.code || null, bundleId: bundle.id, segment: null, module: null, chapter: null, part: null });
  };

  const courseTitle = (courseReady && courseData.title) || activeBundle?.title || '';
  const courseCode = activeBundle?.code || '';
  const courseLoading = waitingForBundles || courseState === 'loading' || (!!activeBundleId && courseState === 'idle');

  return (
    <div style={{ padding: '0 15px' }}>
      <ToastRegion toasts={toasts} onDismiss={(id) => setToasts((c) => c.filter((t) => t.id !== id))} />

      {/* Page Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '30px', padding: '20px', background: 'linear-gradient(135deg, #006073 0%, #005a6b 100%)', borderRadius: '8px', color: 'white' }}>
         <div className="cv-header-main" style={{ flex: 1 }}>
            <h2 style={{ margin: '0 0 8px 0', fontSize: '28px', fontWeight: 600, color: 'white' }}>
               <Icon className="ti ti-book" /> {courseTitle ? (courseCode ? `${courseCode}: ${courseTitle}` : courseTitle) : courseLoading ? 'Loading course…' : 'Course View'}
            </h2>
            <p style={{ margin: '0 0 15px 0', opacity: 0.9, fontSize: '14px' }}>
               {courseReady ? 'Read-only view of the course as it is built.' : !activeBundleId && !courseLoading ? 'Select a course to view its content.' : '\u00a0'}
            </p>
            {/* Navigation Dropdowns */}
            <div className="cv-header-selects" style={{ display: 'flex', gap: '15px', alignItems: 'center' }}>
               <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                  <label style={{ fontSize: '12px', opacity: 0.9, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.5px' }}>Segment</label>
                  <Select value={selectedSegmentId} onChange={handleSegmentChange} style={{ padding: '8px 12px', borderRadius: '6px', border: 'none', background: 'white', color: '#2c3e50', fontWeight: 600, fontSize: '14px', minWidth: '150px', cursor: 'pointer' }}>
                     {availableSegments.map(s => <option key={s.id} value={s.id}>{s.title}</option>)}
                  </Select>
               </div>
               <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                  <label style={{ fontSize: '12px', opacity: 0.9, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.5px' }}>Module</label>
                  <Select value={selectedModuleId} onChange={handleModuleChange} style={{ padding: '8px 12px', borderRadius: '6px', border: 'none', background: 'white', color: '#2c3e50', fontWeight: 600, fontSize: '14px', minWidth: '200px', cursor: 'pointer' }}>
                     {availableModules.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
                  </Select>
               </div>
               <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                  <label style={{ fontSize: '12px', opacity: 0.9, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.5px' }}>Chapter</label>
                  <Select value={selectedChapterId} onChange={handleChapterChange} style={{ padding: '8px 12px', borderRadius: '6px', border: 'none', background: 'white', color: '#2c3e50', fontWeight: 600, fontSize: '14px', minWidth: '250px', cursor: 'pointer' }}>
                     {availableChapters.map(c => <option key={c.id} value={c.id}>{c.name}{c.enabled ? '' : ' (inactive)'}</option>)}
                  </Select>
               </div>
            </div>
         </div>
         <button className="cv-btn cv-btn-lg" style={{ background: '#ffb706', color: '#006073', border: 'none', fontWeight: 600, padding: '12px 24px', borderRadius: '6px', cursor: 'pointer', alignSelf: 'flex-start' }} onClick={openSelectCourseModal}>
            <Icon className="ti ti-layers" /> Select Course
         </button>
      </div>

      {/* Course View Container */}
      <div className="cv-course-container">
         {/* No course chosen yet */}
         {!activeBundleId && !courseLoading && (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', width: '100%', minHeight: '600px', textAlign: 'center', padding: '40px' }}>
                <Icon className="ti ti-layers" style={{ fontSize: '80px', color: '#dee2e6', marginBottom: '24px' }} />
                <h3 style={{ color: '#495057', marginBottom: '12px', fontWeight: 500 }}>No Course Selected</h3>
                <p style={{ color: '#6c757d', fontSize: '15px', maxWidth: '400px' }}>
                   {courseCodeParam ? `No course is sold under the code "${courseCodeParam}".` : 'Use Select Course to choose the course to view.'}
                </p>
            </div>
         )}

         {/* Loading */}
         {(courseLoading || (courseReady && partsState === 'loading')) && (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', width: '100%', minHeight: '600px', textAlign: 'center', padding: '40px' }}>
                <p style={{ color: '#6c757d', fontSize: '15px' }}>{courseLoading ? 'Loading course…' : 'Loading chapter…'}</p>
            </div>
         )}

         {/* Could not load the course or the chapter */}
         {((!courseLoading && courseState === 'error') || (courseReady && partsState === 'error')) && (
            <div role="alert" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', width: '100%', minHeight: '600px', textAlign: 'center', padding: '40px' }}>
                <Icon className="ti ti-alert" style={{ fontSize: '80px', color: '#dee2e6', marginBottom: '24px' }} />
                <h3 style={{ color: '#495057', marginBottom: '12px', fontWeight: 500 }}>{courseState === 'error' ? 'Could not load this course' : 'Could not load this chapter'}</h3>
                <p style={{ color: '#6c757d', fontSize: '15px', maxWidth: '400px' }}>{courseState === 'error' ? courseError : partsError}</p>
                <button type="button" className="legacy-btn legacy-btn-default" style={{ marginTop: 12 }} onClick={() => (courseState === 'error' ? setCourseReload(n => n + 1) : setPartsReload(n => n + 1))}>
                    <Icon className="ti ti-reload" /> Retry
                </button>
            </div>
         )}

         {/* Course has no chapters */}
         {courseReady && !chapterData && (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', width: '100%', minHeight: '600px', textAlign: 'center', padding: '40px' }}>
                <Icon className="ti ti-folder-open" style={{ fontSize: '80px', color: '#dee2e6', marginBottom: '24px' }} />
                <h3 style={{ color: '#495057', marginBottom: '12px', fontWeight: 500 }}>No Chapters</h3>
                <p style={{ color: '#6c757d', fontSize: '15px', maxWidth: '400px' }}>This course's syllabus has no chapters here yet.</p>
            </div>
         )}

         {/* Empty State: No Content Added */}
         {chapterData && partsState === 'ready' && parts.length === 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', width: '100%', minHeight: '600px', textAlign: 'center', padding: '40px' }}>
                <Icon className="ti ti-folder-open" style={{ fontSize: '80px', color: '#dee2e6', marginBottom: '24px' }} />
                <h3 style={{ color: '#495057', marginBottom: '12px', fontWeight: 500 }}>No Content Added</h3>
                <p style={{ color: '#6c757d', fontSize: '15px', maxWidth: '400px' }}>
                   No content has been added for "{chapterData.name}" yet.
                </p>
            </div>
         )}

         {/* Normal Content View */}
         {chapterData && partsState === 'ready' && parts.length > 0 && (
            <div style={{ display: 'flex', width: '100%', gap: 0 }}>
               {/* Course Sidebar */}
               <div className="cv-course-sidebar">
                  {/* Chapter List */}
                  <ul className="cv-chapter-list">
                      {parts.map((part, index) => (
                          <li key={part.id} 
                              className={`cv-chapter ${part.id === selectedPartId ? 'cv-active' : ''}`}
                              onClick={() => setSelectedPartId(part.id)}>
                              <div className="cv-chapter-number">{index + 1}</div>
                              <div className="cv-chapter-details">
                                  <div className="cv-chapter-title">{part.title}</div>
                                  <div className="cv-chapter-meta">
                                      {part.type === 'RECAP' ? 'RECAP TEST' : part.type}
                                  </div>
                              </div>
                              <div className="cv-chapter-duration">{formatDuration(part.duration)}</div>
                          </li>
                      ))}
                  </ul>
               </div>

               {/* Course Content Area */}
               <div className="cv-course-content">
                  {selectedPart && (
                      <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
                          {/* Content Header */}
                          <div className="cv-content-header">
                             <div style={{ flex: 1 }}>
                                <h3>{selectedPart.title}</h3>
                                <div style={{ display: 'flex', gap: '20px', marginTop: '12px', fontSize: '13px', color: '#6c757d' }}>
                                   <span><Icon className="ti ti-time" style={{ marginRight: '5px' }} />{formatDuration(selectedPart.duration)}</span>
                                   <span><Icon className="ti ti-files" style={{ marginRight: '5px' }} />{selectedPart.type}</span>
                                </div>
                             </div>
                             {/* Navigation Controls */}
                             <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
                                <button className="cv-btn" onClick={previousPart} disabled={!hasPreviousPart}
                                        style={{ padding: '8px 14px', borderRadius: '6px', fontSize: '13px', border: '1px solid #e5e8ef', background: 'white', color: '#6c757d', cursor: hasPreviousPart ? 'pointer' : 'not-allowed', opacity: hasPreviousPart ? 1 : 0.5 }}>
                                   <Icon className="ti ti-angle-left" /> Previous
                                </button>
                                <button className="cv-btn" onClick={nextPart} disabled={!hasNextPart}
                                        style={{ padding: '8px 14px', borderRadius: '6px', fontSize: '13px', border: '1px solid #e5e8ef', background: 'white', color: '#6c757d', cursor: hasNextPart ? 'pointer' : 'not-allowed', opacity: hasNextPart ? 1 : 0.5 }}>
                                   Next <Icon className="ti ti-angle-right" />
                                </button>
                             </div>
                          </div>

                          {/* Video Player Placeholder or Empty state depending on type */}
                          <div style={{ flex: 1 }}>
                             {selectedPart.type === 'VIDEO' ? (
                                <div className="cv-video-wrapper">
                                    <VideoPreview fill reference={selectedPart.reference} title={selectedPart.title} />
                                </div>
                             ) : (
                                <div style={{ padding: '35px' }}>
                                    <div className="cv-part-info">
                                        <div className="cv-part-title"><Icon className={`ti ti-${selectedPart.type === 'QUIZ' ? 'pencil' : 'download'}`} /> {selectedPart.title}</div>
                                        <div className="cv-part-meta">
                                            <div className="cv-meta-item"><Icon className="ti ti-files" /> Type: {selectedPart.type}</div>
                                            <div className="cv-meta-item"><Icon className="ti ti-bookmark" /> {selectedPart.reference}</div>
                                        </div>
                                        {selectedPart.type === 'MATERIAL' && (
                                            selectedPart.url ? (
                                                <a className="legacy-btn legacy-btn-default" style={{ marginTop: 16, display: 'inline-flex', alignItems: 'center', gap: 6 }} href={selectedPart.url} target="_blank" rel="noopener noreferrer">
                                                    <Icon className="ti ti-new-window" /> Open file
                                                </a>
                                            ) : (
                                                <p style={{ marginTop: 16, color: '#6c757d', fontSize: 13 }}>This material's file is no longer stored.</p>
                                            )
                                        )}
                                    </div>
                                </div>
                             )}
                          </div>
                      </div>
                  )}
               </div>
            </div>
         )}
      </div>

      {/* Select Course Modal — standard modal + table */}
      {selectCourseModalOpen && (
        <div className="legacy-modal-backdrop active" onClick={() => setSelectCourseModalOpen(false)}>
          <div className="legacy-modal-dialog legacy-large form-modal" role="dialog" aria-modal="true" onClick={e => e.stopPropagation()}>
            <div className="legacy-modal-header">
              <h3>Select Course</h3>
              <button type="button" className="legacy-modal-close" onClick={() => setSelectCourseModalOpen(false)}>
                <Icon className="ti ti-close" />
              </button>
            </div>
            <div className="legacy-modal-body">
              <div className="asset-form-section">
                <div className="asset-form-section-title"><Icon className="ti ti-layers" /> Available Courses</div>
                <div className="data-table-page" style={{ padding: 0 }}>
                  <div className="search-wrapper" style={{ marginBottom: 16 }}>
                    <Icon className="ti ti-search" />
                    <input
                      type="text"
                      className="search-input"
                      placeholder="Search courses by title or code..."
                      value={courseSearchQuery}
                      onChange={e => setCourseSearchQuery(e.target.value)}
                    />
                  </div>

                  <div className="students-table-container">
                    <table className="students-table">
                      <thead>
                        <tr>
                          <th style={{ width: 64 }}><Icon className="ti ti-hash" /></th>
                          <th>Course</th>
                          <th className="cv-center">Modules</th>
                          <th className="cv-center">Category</th>
                          <th className="cv-center">Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {bundlesState === 'ready' && pagedCourses.map(course => (
                          <tr key={course.id} className="cv-course-row" onClick={() => selectCourseFromModal(course)}>
                            <td>
                              <div className="cv-course-avatar"><Icon className="ti ti-book" /></div>
                            </td>
                            <td>
                              <div className="cv-course-name">{course.title}</div>
                              <div className="cv-course-code">Code: {course.code || '—'}</div>
                            </td>
                            <td className="cv-center"><span className="cv-pill cv-pill-blue">{course.totalModules ?? '—'}</span></td>
                            <td className="cv-center"><span className="cv-pill cv-pill-teal">{course.category || '—'}</span></td>
                            <td className="cv-center"><span className="cv-pill cv-pill-amber">{course.status || '—'}</span></td>
                          </tr>
                        ))}
                        {bundlesState === 'loading' && (
                          <tr>
                            <td colSpan={5}>
                              <div className="cv-empty"><p>Loading courses…</p></div>
                            </td>
                          </tr>
                        )}
                        {bundlesState === 'error' && (
                          <tr>
                            <td colSpan={5}>
                              <div className="cv-empty" role="alert">
                                <Icon className="ti ti-alert" />
                                <p>{bundlesError}</p>
                                <button type="button" className="legacy-btn legacy-btn-default" onClick={loadBundles}>
                                  <Icon className="ti ti-reload" /> Retry
                                </button>
                              </div>
                            </td>
                          </tr>
                        )}
                        {bundlesState === 'ready' && courseTotal === 0 && (
                          <tr>
                            <td colSpan={5}>
                              <div className="cv-empty">
                                <Icon className="ti ti-info-alt" />
                                <p>{courseSearchQuery ? 'No courses match your search' : 'No courses available'}</p>
                              </div>
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>

                  {bundlesState === 'ready' && courseTotal > 0 && (
                    <div className="pagination-container">
                      <div className="pagination-info">
                        <span>Showing {courseShowingStart} to {courseShowingEnd} of {courseTotal} entries</span>
                        <Select
                          className="page-size-select"
                          value={coursePageSize}
                          onChange={e => { setCoursePageSize(Number(e.target.value)); setCoursePage(1); }}
                        >
                          <option value={10}>Show 10</option>
                          <option value={20}>Show 20</option>
                          <option value={50}>Show 50</option>
                        </Select>
                      </div>
                      <div className="pagination-controls">
                        <button type="button" className="pagination-btn" disabled={safeCoursePage === 1} onClick={() => setCoursePage(p => Math.max(1, p - 1))}>
                          <Icon className="ti ti-angle-left" /> Previous
                        </button>
                        {coursePageNumbers.map(page => (
                          <button
                            key={page}
                            type="button"
                            className={`pagination-btn ${safeCoursePage === page ? 'active' : ''}`}
                            onClick={() => setCoursePage(page)}
                          >
                            {page}
                          </button>
                        ))}
                        <button type="button" className="pagination-btn" disabled={safeCoursePage === courseTotalPages} onClick={() => setCoursePage(p => Math.min(courseTotalPages, p + 1))}>
                          Next <Icon className="ti ti-angle-right" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
            <div className="legacy-modal-footer">
              <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setSelectCourseModalOpen(false)}>Close</button>
            </div>
          </div>
        </div>
      )}

      <style>
      {`
        .cv-center { text-align: center; }
        .cv-course-row { cursor: pointer; }
        .cv-course-avatar {
          width: 36px; height: 36px; border-radius: 50%;
          display: flex; align-items: center; justify-content: center;
          background: linear-gradient(135deg, #006073 0%, #008ba3 100%);
          color: #fff; font-size: 16px;
        }
        .cv-course-name { font-size: 14px; font-weight: 600; color: #1e293b; }
        .cv-course-code { font-size: 12px; color: #64748b; margin-top: 2px; }
        .cv-pill { display: inline-block; padding: 4px 12px; border-radius: 12px; font-size: 12px; font-weight: 600; }
        .cv-pill-blue { background: #e3f2fd; color: #1976d2; }
        .cv-pill-amber { background: #fff3e0; color: #f57c00; }
        .cv-pill-teal { background: #e0f7fa; color: #006064; border-radius: 6px; }
        .cv-empty { text-align: center; padding: 48px 20px; color: #94a3b8; }
        .cv-empty i { font-size: 48px; display: block; margin-bottom: 12px; opacity: 0.5; }
      `}
      </style>
    </div>
  );
}
