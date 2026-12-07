import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import './CourseManagementPage.css';
import ToastRegion from '../components/ToastRegion';
import Avatar from '../components/Avatar';
import Icon from '../components/Icon';
import SelectDropdown from '../components/SelectDropdown';
import { confirmDialog } from '../components/DialogHost';
import { apiErrorMessage } from '../lib/api';
import {
    assignInstructorToChapter,
    createBundle,
    getBundleContent,
    getChapterParts,
    listAllBundles,
    listInstructorOptions,
    listQuizOptions,
    listSyllabusOptions,
    MATERIAL_ACCEPT,
    renameBundle,
    MATERIAL_MAX_BYTES,
    saveChapterParts as saveChapterPartsApi,
    uploadChapterMaterial,
    toggleChapter as toggleChapterApi,
} from '../lib/courseApi';
import { listVideos, videoThumbnailUrl } from '../lib/videoLibraryApi';
import VideoPreview from '../components/VideoPreview';
import { formatTimer, listRecapTests } from '../lib/recapTestsApi';

const PART_ICONS = { VIDEO: 'ti-video-camera', MATERIAL: 'ti-file', RECAP: 'ti-timer' };
const partIcon = (part) => PART_ICONS[part.type] || 'ti-clipboard';
const partLabel = (part) => (part.type === 'RECAP' ? 'RECAP TEST' : part.type);

function deepCopy(obj) {
    return JSON.parse(JSON.stringify(obj));
}

// Stable tint per video so placeholder tiles are easy to tell apart.
function placeholderHue(id) {
    let h = 0;
    for (let i = 0; i < String(id).length; i += 1) h = (h * 31 + String(id).charCodeAt(i)) % 360;
    return 170 + (h % 60); // teal-to-blue range, on brand
}

// Thumbnail that falls back to the placeholder when the image is missing or fails.
// (A thumbnail URL needs the video host's CDN, VITE_BUNNY_CDN_HOSTNAME.)
function VideoThumb({ part }) {
    const src = videoThumbnailUrl(part.guid);
    const [failed, setFailed] = useState(false);
    if (!src || failed) {
        const hue = placeholderHue(part.libraryId || part.ref);
        return (
            <div
                className="cm-vtile-placeholder"
                style={{ background: `linear-gradient(135deg, hsl(${hue} 55% 28%) 0%, hsl(${hue + 20} 60% 42%) 100%)` }}
                aria-hidden="true"
            >
                <Icon className="ti ti-video-camera" />
            </div>
        );
    }
    return <img className="cm-vtile-img" src={src} alt="" loading="lazy" onError={() => setFailed(true)} />;
}

// One identity for a part wherever it appears: its type and what it points at.
function partKey(part) {
    return `${part.type}:${part.ref}`;
}

// A chapter's ordered parts as the editor holds them: { 1: part, 2: part, ... }.
function partsToMap(parts) {
    const map = {};
    parts.forEach((p, i) => { map[i + 1] = p; });
    return map;
}

function partsSequence(partsIncluded) {
    return Object.keys(partsIncluded || {})
        .sort((a, b) => parseInt(a) - parseInt(b))
        .map(key => partKey(partsIncluded[key]))
        .join('|');
}

// instructor_portfolio.qualifications is free text in some rows and a list in others.
function formatQualifications(value) {
    if (Array.isArray(value)) return value.filter(v => typeof v === 'string' && v).join(', ');
    return typeof value === 'string' ? value : '';
}

const VIDEO_LIBRARY_PAGE_SIZE = 100;

export default function CourseManagementPage() {
    // The open view lives in the URL so it can be linked, refreshed and walked with Back/Forward:
    //   ?course=<catalog code or bundle id>                       -> modules of that course
    //   ?course=...&module=<segment>-<moduleId>                   -> chapters of that module
    //   ?course=...&module=<segment>-<moduleId>&chapter=<chapterId> -> parts editor for that chapter
    const [searchParams, setSearchParams] = useSearchParams();
    const navigate = useNavigate();
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState('');
    const [bundles, setBundles] = useState([]);

    // The selected bundle's syllabus: modules and chapters, from course/get-content.
    const [selectedCourseBundle, setSelectedCourseBundle] = useState(null);
    const [contentState, setContentState] = useState('idle'); // idle | loading | ready | error
    const [contentError, setContentError] = useState('');
    const [filteredModules, setFilteredModules] = useState([]);
    const [filteredChapters, setFilteredChapters] = useState([]);
    // Bumped whenever chapters' parts finish loading, so the URL is applied again.
    const [partsVersion, setPartsVersion] = useState(0);
    const selectedBundleIdRef = useRef(null);

    const [selectedModule, setSelectedModule] = useState(null);
    const [activeTab, setActiveTab] = useState('modules');
    const [editingChapterParts, setEditingChapterParts] = useState(false);
    // The chapter the URL asks for while its parts are still loading (or failed to).
    const [pendingChapterId, setPendingChapterId] = useState(null);
    const [savingParts, setSavingParts] = useState(false);
    const savingPartsRef = useRef(false);
    const materialInputRef = useRef(null);
    const [togglingChapterId, setTogglingChapterId] = useState(null);
    // "Add Video Content" opens the video library (search + tiles) in a modal.
    const [showVideoLibraryModal, setShowVideoLibraryModal] = useState(false);
    const videoSearchRef = useRef(null);
    const quizSearchRef = useRef(null);
    const [editingChapterData, setEditingChapterData] = useState(null);
    const [originalChapterData, setOriginalChapterData] = useState(null);

    const [expandedModules, setExpandedModules] = useState({});
    const [expandedChapters, setExpandedChapters] = useState({});

    // Drag and drop
    const [draggedIndex, setDraggedIndex] = useState(null);
    const [dragOverIndex, setDragOverIndex] = useState(null);

    // Modal visibility
    const [showBundleModal, setShowBundleModal] = useState(false);
    // Course switcher: a typeahead dropdown anchored to the caret next to the course name.
    const [bundlePickerOpen, setBundlePickerOpen] = useState(false);
    const [bundleActiveIndex, setBundleActiveIndex] = useState(0);
    const bundlePickerRef = useRef(null);
    const bundleCaretRef = useRef(null);
    const bundleMenuRef = useRef(null);
    const [bundleMenuShift, setBundleMenuShift] = useState(0);
    const [showTeacherModal, setShowTeacherModal] = useState(false);
    const [showChangeInstructorModal, setShowChangeInstructorModal] = useState(false);
    const [showVideoPreviewModal, setShowVideoPreviewModal] = useState(false);
    const [showVideoModal, setShowVideoModal] = useState(false);
    const [showLinkQuizModal, setShowLinkQuizModal] = useState(false);

    // Modal data
    const [selectedTeacherProfile, setSelectedTeacherProfile] = useState(null);
    const [currentChapterForTeacherChange, setCurrentChapterForTeacherChange] = useState(null);
    const [selectedNewInstructor, setSelectedNewInstructor] = useState(null);
    const [assigningInstructor, setAssigningInstructor] = useState(false);
    const [videoPreviewPart, setVideoPreviewPart] = useState(null);
    const [selectedVideo, setSelectedVideo] = useState(null);
    const [selectedQuizForLink, setSelectedQuizForLink] = useState(null);
    // What the Link Quiz modal lists: practice quizzes ('quiz') or recap tests ('recap').
    const [linkQuizKind, setLinkQuizKind] = useState('quiz');

    // New bundle form; syllabuses come from syllabus/list when the modal opens.
    const [newBundle, setNewBundle] = useState({ title: '', bundleCode: '', syllabusId: '' });
    const [creatingBundle, setCreatingBundle] = useState(false);
    const creatingBundleRef = useRef(false);
    // The server's refusal of the course code (it already sells another course), shown under the field.
    const [bundleCodeError, setBundleCodeError] = useState('');
    // Rename of the selected bundle: { title } while the dialog is open.
    const [renameDraft, setRenameDraft] = useState(null);
    const [renameError, setRenameError] = useState('');
    const [renamingBundle, setRenamingBundle] = useState(false);
    const renamingBundleRef = useRef(false);
    const [syllabi, setSyllabi] = useState([]);
    const [syllabiState, setSyllabiState] = useState('idle'); // idle | loading | ready | error
    const [syllabiError, setSyllabiError] = useState('');

    // Instructors (people/instructor/list), loaded when the picker opens.
    const [availableInstructors, setAvailableInstructors] = useState([]);
    const [instructorsState, setInstructorsState] = useState('idle');
    const [instructorsError, setInstructorsError] = useState('');

    // Video library (video-library/list-videos), searched on the server.
    const [libraryVideos, setLibraryVideos] = useState([]);
    const [libraryTotal, setLibraryTotal] = useState(0);
    const [libraryState, setLibraryState] = useState('idle');
    const [libraryError, setLibraryError] = useState('');
    const [libraryReload, setLibraryReload] = useState(0);

    // Quizzes (quiz/list-all-quizzes), searched on the server. quizTitles
    // remembers every quiz seen, by displayKey, to name a chapter's quiz parts.
    const [quizzes, setQuizzes] = useState([]);
    const [quizzesState, setQuizzesState] = useState('idle');
    const [quizzesError, setQuizzesError] = useState('');
    const [quizzesReload, setQuizzesReload] = useState(0);
    const [quizIndex, setQuizIndex] = useState({});

    // Search queries
    const [courseBundleSearchQuery, setCourseBundleSearchQuery] = useState('');
    const [instructorSearchQuery, setInstructorSearchQuery] = useState('');
    const [contentLibrarySearch, setContentLibrarySearch] = useState('');
    const [quizSearchQuery, setQuizSearchQuery] = useState('');

    const [toasts, setToasts] = useState([]);

    function showToast(type, title, message) {
        const id = Date.now() + Math.random();
        setToasts(prev => [...prev, { id, type, title, message }]);
        setTimeout(() => setToasts(prev => prev.filter(t => t.id !== id)), 5000);
    }

    // ===== Loading =====

    // course/list-bundles row -> the bundle the page works with.
    function toBundle(row) {
        return {
            id: row.id,
            title: row.title || '',
            bundleCode: row.code || '',
            category: row.category || '',
            moduleCount: typeof row.totalModules === 'number' ? row.totalModules : null,
            status: row.status || '',
        };
    }

    async function loadBundles() {
        setLoading(true);
        setLoadError('');
        try {
            const rows = await listAllBundles();
            const list = rows.map(toBundle);
            setBundles(list);
            return list;
        } catch (err) {
            const message = apiErrorMessage(err, 'Could not load course bundles.');
            setLoadError(message);
            showToast('error', 'Could not load course bundles', message);
            return null;
        } finally {
            setLoading(false);
        }
    }

    useEffect(() => {
        loadBundles();
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    async function loadBundleContent(bundle) {
        setContentState('loading');
        setContentError('');
        setFilteredModules([]);
        setFilteredChapters([]);
        try {
            const content = await getBundleContent(bundle.id);
            if (selectedBundleIdRef.current !== bundle.id) return;
            const modules = [];
            const chapters = [];
            (content.content || []).forEach(segment => {
                (segment.modules || []).forEach(module => {
                    const moduleKey = `${segment.segment}-${module.moduleId}`;
                    modules.push({
                        moduleKey,
                        segment: segment.segment,
                        segmentName: segment.name || '',
                        moduleId: module.moduleId,
                        title: module.moduleName || '',
                    });
                    (module.chapters || []).forEach((chapter, index) => {
                        chapters.push({
                            id: `${moduleKey}-${chapter.chapterId}`,
                            chapterId: chapter.chapterId,
                            segment: segment.segment,
                            moduleId: module.moduleId,
                            moduleCode: moduleKey,
                            // Chapters are numbered by their order within the module.
                            code: String(index + 1),
                            title: chapter.title || '',
                            enabled: chapter.enabled === true,
                            // Parts are loaded per chapter, when its module is opened.
                            partsState: 'idle', // idle | loading | ready | error
                            partsIncluded: null,
                            // The instructor assigned to the chapter, if any.
                            teacher: chapter.instructor || null,
                        });
                    });
                });
            });
            setFilteredModules(modules);
            setFilteredChapters(chapters);
            setContentState('ready');
        } catch (err) {
            if (selectedBundleIdRef.current !== bundle.id) return;
            const message = apiErrorMessage(err, 'Could not load this course.');
            setContentError(message);
            setContentState('error');
            showToast('error', 'Could not load course', message);
        }
    }

    // Load the parts of every chapter of a module that has not been loaded yet.
    function ensureModuleParts(moduleKey, { retry = false } = {}) {
        const bundleId = selectedBundleIdRef.current;
        const wanted = filteredChapters.filter(ch =>
            ch.moduleCode === moduleKey && (ch.partsState === 'idle' || (retry && ch.partsState === 'error'))
        );
        if (!bundleId || wanted.length === 0) return;
        const ids = new Set(wanted.map(ch => ch.id));
        setFilteredChapters(prev => prev.map(ch => (ids.has(ch.id) ? { ...ch, partsState: 'loading' } : ch)));

        const queue = [...wanted];
        let failed = 0;
        async function worker() {
            while (queue.length) {
                const chapter = queue.shift();
                let patch;
                try {
                    const { enabled, parts } = await getChapterParts(bundleId, chapter.segment, chapter.moduleId, chapter.chapterId);
                    patch = { partsState: 'ready', partsIncluded: partsToMap(parts), enabled };
                } catch (err) {
                    failed += 1;
                    patch = { partsState: 'error', partsError: apiErrorMessage(err, 'Could not load this chapter\'s parts.') };
                }
                if (selectedBundleIdRef.current !== bundleId) return;
                setFilteredChapters(prev => prev.map(ch => (ch.id === chapter.id ? { ...ch, ...patch } : ch)));
            }
        }
        Promise.all(Array.from({ length: Math.min(4, wanted.length) }, worker)).then(() => {
            if (selectedBundleIdRef.current !== bundleId) return;
            if (failed > 0) showToast('error', 'Could not load parts', `${failed} chapter${failed === 1 ? '' : 's'} could not be loaded.`);
            setPartsVersion(v => v + 1);
        });
    }

    // ===== Utility functions =====

    function getPartTitle(part) {
        if (part.title) return part.title;
        if (part.type === 'QUIZ') {
            // The chapter's parts come with the quiz's title; this covers a quiz that no longer exists.
            const quiz = quizIndex[String(part.ref)];
            return quiz && quiz.title ? quiz.title : `Quiz ${part.ref}`;
        }
        if (part.type === 'RECAP') return `Recap test ${part.ref}`;
        if (part.type === 'MATERIAL') {
            // A material stored before file names were kept has none: name it by its file type.
            const extension = String(part.url || '').split('?')[0].split('.').pop();
            return part.url && extension && extension.length <= 4 ? `Material (${extension.toUpperCase()})` : 'Material';
        }
        if (part.type === 'VIDEO') return `Video ${part.ref}`;
        return String(part.ref);
    }

    function getPartsCount(partsIncluded) {
        if (!partsIncluded) return 0;
        return Object.keys(partsIncluded).length;
    }

    function getPartsArray(partsIncluded) {
        if (!partsIncluded) return [];
        return Object.keys(partsIncluded)
            .sort((a, b) => parseInt(a) - parseInt(b))
            .map(key => ({ ...partsIncluded[key], _key: key }));
    }

    function formatDuration(seconds) {
        if (seconds == null) return '—';
        const mins = Math.floor(seconds / 60);
        const secs = seconds % 60;
        return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
    }

    // "…" while a chapter's parts are loading, "—" when they could not be loaded.
    function partsPlaceholder(chapter) {
        if (chapter.partsState === 'ready') return null;
        return chapter.partsState === 'error' ? '—' : '…';
    }

    function calculateChapterDuration(chapter) {
        const placeholder = partsPlaceholder(chapter);
        if (placeholder) return placeholder;
        let totalSeconds = 0;
        for (const key in chapter.partsIncluded) {
            const part = chapter.partsIncluded[key];
            if (part.duration) totalSeconds += part.duration;
        }
        const hours = Math.floor(totalSeconds / 3600);
        const mins = Math.floor((totalSeconds % 3600) / 60);
        if (hours > 0) return `${hours}h ${mins}m`;
        return `${mins}m`;
    }

    function getPartsCountByType(chapter) {
        const placeholder = partsPlaceholder(chapter);
        if (placeholder) return placeholder;
        let videoCount = 0, fileCount = 0, testCount = 0;
        for (const key in chapter.partsIncluded) {
            const p = chapter.partsIncluded[key];
            if (p.type === 'VIDEO') videoCount++;
            else if (p.type === 'MATERIAL') fileCount++;
            else if (p.type === 'QUIZ' || p.type === 'RECAP') testCount++;
        }
        const parts = [];
        if (videoCount > 0) parts.push(`${videoCount} Video${videoCount > 1 ? 's' : ''}`);
        if (fileCount > 0) parts.push(`${fileCount} File${fileCount > 1 ? 's' : ''}`);
        if (testCount > 0) parts.push(`${testCount} Test${testCount > 1 ? 's' : ''}`);
        return parts.length > 0 ? parts.join(' | ') : 'No parts';
    }

    function getChaptersForModule(moduleKey) {
        return filteredChapters.filter(ch => ch.moduleCode === moduleKey);
    }

    // ===== Module/Chapter navigation =====

    // ===== URL <-> view =====
    // Clicks only change the URL (goToView). One effect turns the URL into page
    // state (applyCourseParams), so links, refresh and Back/Forward behave the same.

    function bundleParam(bundle) {
        return bundle.bundleCode || String(bundle.id);
    }

    function findBundleByParam(value, list) {
        if (!value) return null;
        const v = value.toLowerCase();
        return list.find(b =>
            (b.bundleCode && b.bundleCode.toLowerCase() === v) || String(b.id) === value
        ) || null;
    }

    function buildViewParams(prev, { bundle, moduleKey, chapter }) {
        const next = new URLSearchParams(prev);
        next.delete('course');
        next.delete('module');
        next.delete('chapter');
        if (bundle) {
            next.set('course', bundleParam(bundle));
            if (moduleKey != null) {
                next.set('module', String(moduleKey));
                if (chapter) next.set('chapter', String(chapter.chapterId));
            }
        }
        return next;
    }

    function goToView(target, { replace = false } = {}) {
        setSearchParams(prev => buildViewParams(prev, target), { replace });
    }

    function startChapterEdit(chapter) {
        setEditingChapterData(deepCopy(chapter));
        setOriginalChapterData(deepCopy(chapter));
        setEditingChapterParts(true);
        setActiveTab('parts');
        setContentLibrarySearch('');
    }

    function closeChapterEditor() {
        setEditingChapterParts(false);
        setEditingChapterData(null);
        setOriginalChapterData(null);
    }

    function selectBundle(bundle) {
        selectedBundleIdRef.current = bundle.id;
        setSelectedCourseBundle(bundle);
        setSelectedModule(null);
        setActiveTab('modules');
        closeChapterEditor();
        setPendingChapterId(null);
        setExpandedModules({});
        setExpandedChapters({});
        loadBundleContent(bundle);
    }

    // Make page state match ?course / ?module / ?chapter. Safe to run repeatedly:
    // it only resets what actually changed. Unknown values fall back to the
    // nearest valid view, with a toast, and the URL is corrected in place.
    function applyCourseParams(params) {
        const courseValue = params.get('course');
        const moduleValue = params.get('module');
        const chapterValue = params.get('chapter');

        let bundle = findBundleByParam(courseValue, bundles);
        if (courseValue && !bundle) {
            showToast('error', 'Course not found', `No course matches "${courseValue}".`);
            const fallback = bundles[0] || null;
            setSearchParams(buildViewParams(params, { bundle: fallback }), { replace: true });
            return;
        }
        if (!bundle) bundle = (selectedCourseBundle && bundles.find(b => b.id === selectedCourseBundle.id)) || bundles[0];
        if (!bundle) return;

        if (!selectedCourseBundle || selectedCourseBundle.id !== bundle.id) {
            // Its modules and chapters load next; this runs again once they are in.
            selectBundle(bundle);
            return;
        }
        if (selectedCourseBundle !== bundle) setSelectedCourseBundle(bundle);
        if (contentState !== 'ready') return;

        const module = moduleValue == null ? null : filteredModules.find(m => m.moduleKey === moduleValue) || null;
        if (moduleValue != null && !module) showToast('error', 'Module not found', `This course has no module "${moduleValue}".`);

        let chapter = null;
        if (module && chapterValue != null) {
            chapter = filteredChapters.find(ch => ch.moduleCode === module.moduleKey && String(ch.chapterId) === chapterValue) || null;
            if (!chapter) showToast('error', 'Chapter not found', `Module "${module.title}" has no chapter "${chapterValue}".`);
        }

        const moduleChanged = !selectedModule || selectedModule.moduleKey !== (module && module.moduleKey);
        if (module && moduleChanged) {
            setSelectedModule(module);
            setExpandedChapters({});
        }
        if (module) ensureModuleParts(module.moduleKey);

        if (chapter && chapter.partsState === 'ready') {
            setPendingChapterId(null);
            if (!editingChapterParts || !editingChapterData || editingChapterData.id !== chapter.id) startChapterEdit(chapter);
            else setActiveTab('parts');
        } else if (chapter) {
            // Its parts are still on the way (or failed): the editor opens when they arrive.
            closeChapterEditor();
            setPendingChapterId(chapter.id);
            setActiveTab('parts');
        } else if (module) {
            closeChapterEditor();
            setPendingChapterId(null);
            setActiveTab('chapters');
        } else {
            // Keep a previously opened module so its Chapters tab stays one click away.
            closeChapterEditor();
            setPendingChapterId(null);
            setActiveTab('modules');
        }

        const canonical = buildViewParams(params, { bundle, moduleKey: module ? module.moduleKey : null, chapter });
        if (canonical.toString() !== params.toString()) setSearchParams(canonical, { replace: true });
    }

    function selectModule(module) {
        goToView({ bundle: selectedCourseBundle, moduleKey: module.moduleKey });
    }

    function backToModules() {
        setSelectedModule(null);
        goToView({ bundle: selectedCourseBundle });
    }

    function toggleModule(moduleKey) {
        if (!expandedModules[moduleKey]) ensureModuleParts(moduleKey);
        setExpandedModules(prev => ({ ...prev, [moduleKey]: !prev[moduleKey] }));
    }

    function toggleChapter(chapterId) {
        setExpandedChapters(prev => ({
            ...Object.fromEntries(Object.keys(prev).map(k => [k, false])),
            [chapterId]: !prev[chapterId],
        }));
    }

    // Switch a chapter on or off for this bundle (course/toggle-content).
    async function toggleChapterEnabled(chapter) {
        if (!selectedCourseBundle || togglingChapterId) return;
        setTogglingChapterId(chapter.id);
        try {
            const enabled = await toggleChapterApi(selectedCourseBundle.id, chapter.segment, chapter.moduleId, chapter.chapterId);
            setFilteredChapters(prev => prev.map(ch => (ch.id === chapter.id ? { ...ch, enabled } : ch)));
            showToast('success', enabled ? 'Chapter switched on' : 'Chapter switched off', `"${chapter.title}" is now ${enabled ? 'active' : 'inactive'} in this course.`);
        } catch (err) {
            showToast('error', 'Could not update chapter', apiErrorMessage(err, 'The chapter could not be switched.'));
        } finally {
            setTogglingChapterId(null);
        }
    }

    // ===== Chapter parts editing =====

    function editChapter(chapter) {
        goToView({ bundle: selectedCourseBundle, moduleKey: chapter.moduleCode, chapter });
    }

    function cancelChapterPartsEdit() {
        const moduleKey = selectedModule ? selectedModule.moduleKey : editingChapterData && editingChapterData.moduleCode;
        goToView({ bundle: selectedCourseBundle, moduleKey });
    }

    // The Cancel button: unsaved parts are only thrown away once staff say so.
    async function requestCancelChapterPartsEdit() {
        if (savingPartsRef.current) return;
        if (hasChapterChanges()) {
            const discard = await confirmDialog({
                title: 'Discard unsaved changes?',
                message: `The changes to the parts of "${editingChapterData.title}" have not been saved. Discard them?`,
                confirmLabel: 'Discard changes',
                cancelLabel: 'Keep editing',
                danger: true,
                defaultCancel: true,
            });
            if (!discard) return;
        }
        cancelChapterPartsEdit();
    }

    async function saveChapterParts() {
        if (!editingChapterData || !selectedCourseBundle || savingPartsRef.current) return;
        const chapter = editingChapterData;
        const parts = getPartsArray(chapter.partsIncluded).map(({ _key, ...part }) => part);
        savingPartsRef.current = true;
        setSavingParts(true);
        try {
            // A material added in this edit is uploaded only now, so a file that
            // was added and then removed or cancelled never reaches storage.
            for (let i = 0; i < parts.length; i += 1) {
                const part = parts[i];
                if (!part.file) continue;
                let material;
                try {
                    material = await uploadChapterMaterial(part.file);
                    if (!material.uuid) throw new Error('The upload did not return a material.');
                } catch (err) {
                    showToast('error', 'Could not upload the material', `${part.title}: ${apiErrorMessage(err, 'The file could not be uploaded.')} Nothing was saved.`);
                    return;
                }
                const pendingRef = part.ref;
                const uploaded = { type: 'MATERIAL', ref: material.uuid, url: material.url || null, title: material.name || part.title, libraryId: null, duration: null };
                parts[i] = uploaded;
                // Kept on the editor too, so saving again does not upload the file twice.
                setEditingChapterData(current => {
                    if (!current || current.id !== chapter.id) return current;
                    const next = { ...current.partsIncluded };
                    Object.keys(next).forEach(key => { if (next[key].ref === pendingRef) next[key] = uploaded; });
                    return { ...current, partsIncluded: next };
                });
            }
            await saveChapterPartsApi(selectedCourseBundle.id, chapter.segment, chapter.moduleId, chapter.chapterId, parts);
            const saved = partsToMap(parts);
            setFilteredChapters(prev => prev.map(ch => (ch.id === chapter.id ? { ...ch, partsIncluded: saved, partsState: 'ready' } : ch)));
            showToast('success', 'Saved', 'Chapter parts updated successfully!');
            cancelChapterPartsEdit();
        } catch (err) {
            showToast('error', 'Could not save parts', apiErrorMessage(err, 'The chapter\'s parts could not be saved.'));
        } finally {
            savingPartsRef.current = false;
            setSavingParts(false);
        }
    }

    function hasChapterChanges() {
        if (!editingChapterData || !originalChapterData) return false;
        return partsSequence(editingChapterData.partsIncluded) !== partsSequence(originalChapterData.partsIncluded);
    }

    function isPartSelected(part) {
        if (!editingChapterData || !editingChapterData.partsIncluded) return false;
        const wanted = partKey(part);
        for (const key in editingChapterData.partsIncluded) {
            if (partKey(editingChapterData.partsIncluded[key]) === wanted) return true;
        }
        return false;
    }

    function getSelectedPartsCount() {
        if (!editingChapterData || !editingChapterData.partsIncluded) return 0;
        return Object.keys(editingChapterData.partsIncluded).length;
    }

    function reindexParts(parts) {
        const reindexed = {};
        let idx = 1;
        for (const key of Object.keys(parts).sort((a, b) => parseInt(a) - parseInt(b))) {
            reindexed[idx++] = parts[key];
        }
        return reindexed;
    }

    function togglePartSelection(part) {
        if (!editingChapterData) return;
        const parts = { ...editingChapterData.partsIncluded };
        if (isPartSelected(part)) {
            const wanted = partKey(part);
            for (const key in parts) {
                if (partKey(parts[key]) === wanted) delete parts[key];
            }
            setEditingChapterData({ ...editingChapterData, partsIncluded: reindexParts(parts) });
        } else {
            const nextKey = Object.keys(parts).length + 1;
            parts[nextKey] = { type: part.type, ref: part.ref, libraryId: part.libraryId ?? null, title: part.title ?? null, duration: part.duration ?? null, url: part.url ?? null, quizId: part.quizId ?? null };
            setEditingChapterData({ ...editingChapterData, partsIncluded: parts });
        }
    }

    // Add the chosen file to the chapter being edited as a material. The file
    // itself is uploaded when the chapter is saved (see saveChapterParts), so
    // removing the part or cancelling the edit leaves nothing in storage.
    function addMaterialFile(event) {
        const file = event.target.files && event.target.files[0];
        event.target.value = '';
        if (!file || !editingChapterData || savingPartsRef.current) return;
        if (!MATERIAL_ACCEPT.split(',').includes(file.type)) {
            showToast('error', 'File not allowed', 'A material must be a PDF, JPG, PNG or WEBP file.');
            return;
        }
        if (file.size > MATERIAL_MAX_BYTES) {
            showToast('error', 'File too large', 'A material must be 25 MB or smaller.');
            return;
        }
        const pendingRef = `pending:${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
        const parts = { ...editingChapterData.partsIncluded };
        parts[Object.keys(parts).length + 1] = { type: 'MATERIAL', ref: pendingRef, file, url: null, title: file.name, libraryId: null, duration: null };
        setEditingChapterData({ ...editingChapterData, partsIncluded: parts });
        showToast('info', 'Material added', `${file.name} will be uploaded when you save the chapter.`);
    }

    function removePartFromChapter(partKeyInMap) {
        if (!editingChapterData) return;
        const parts = { ...editingChapterData.partsIncluded };
        delete parts[partKeyInMap];
        setEditingChapterData({ ...editingChapterData, partsIncluded: reindexParts(parts) });
    }

    // ===== Drag and drop =====

    function handleDragStart(e, index) {
        setDraggedIndex(index);
        e.dataTransfer.effectAllowed = 'move';
    }

    function handleDragEnter(e, index) {
        e.preventDefault();
        if (index !== draggedIndex) setDragOverIndex(index);
    }

    function handleDragLeave() {
        // leave handled in drop
    }

    function handleDragOver(e, index) {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        if (index !== draggedIndex) setDragOverIndex(index);
        return false;
    }

    function handleDrop(e, dropIndex) {
        e.stopPropagation();
        e.preventDefault();
        if (draggedIndex === null || draggedIndex === dropIndex) {
            setDraggedIndex(null);
            setDragOverIndex(null);
            return;
        }
        const partsArr = getPartsArray(editingChapterData.partsIncluded);
        const item = partsArr[draggedIndex];
        partsArr.splice(draggedIndex, 1);
        partsArr.splice(dropIndex, 0, item);
        const newParts = {};
        partsArr.forEach((p, i) => {
            const { _key, ...partData } = p;
            newParts[i + 1] = partData;
        });
        setEditingChapterData({ ...editingChapterData, partsIncluded: newParts });
        setDraggedIndex(null);
        setDragOverIndex(null);
        return false;
    }

    function handleDragEnd() {
        setDraggedIndex(null);
        setDragOverIndex(null);
    }

    // ===== Teacher/Instructor =====

    async function loadInstructors() {
        setInstructorsState('loading');
        setInstructorsError('');
        try {
            setAvailableInstructors(await listInstructorOptions());
            setInstructorsState('ready');
        } catch (err) {
            const message = apiErrorMessage(err, 'Could not load instructors.');
            setInstructorsError(message);
            setInstructorsState('error');
            showToast('error', 'Could not load instructors', message);
        }
    }

    function showTeacherProfile(chapter) {
        if (chapter && chapter.teacher) {
            setSelectedTeacherProfile(chapter.teacher);
            setCurrentChapterForTeacherChange(chapter);
            setShowTeacherModal(true);
        }
    }

    function assignInstructorToChapterPicker(chapter) {
        setCurrentChapterForTeacherChange(chapter);
        setSelectedNewInstructor(null);
        setInstructorSearchQuery('');
        setShowChangeInstructorModal(true);
        if (instructorsState === 'idle' || instructorsState === 'error') loadInstructors();
    }

    function openChangeInstructorModal() {
        setShowTeacherModal(false);
        setSelectedNewInstructor(null);
        setInstructorSearchQuery('');
        setShowChangeInstructorModal(true);
        if (instructorsState === 'idle' || instructorsState === 'error') loadInstructors();
    }

    async function confirmInstructorChange() {
        if (!selectedNewInstructor || !currentChapterForTeacherChange || !selectedCourseBundle || assigningInstructor) return;
        const chapter = currentChapterForTeacherChange;
        const instructor = selectedNewInstructor;
        setAssigningInstructor(true);
        try {
            await assignInstructorToChapter(instructor.id, selectedCourseBundle.id, chapter.segment, chapter.moduleId, chapter.chapterId);
            setFilteredChapters(prev => prev.map(ch => (ch.id === chapter.id ? { ...ch, teacher: instructor } : ch)));
            setShowChangeInstructorModal(false);
            setSelectedNewInstructor(null);
            setCurrentChapterForTeacherChange(null);
            showToast('success', 'Updated', `Instructor changed to ${instructor.name}`);
        } catch (err) {
            let message = apiErrorMessage(err, 'The instructor could not be assigned.');
            // The API keeps the instructor on the chapter's saved parts record.
            if (/chapter config not found/i.test(message)) message = 'Save this chapter\'s parts first, then assign its instructor.';
            showToast('error', 'Could not assign instructor', message);
        } finally {
            setAssigningInstructor(false);
        }
    }

    // ===== Video modal =====

    function openVideoModal(part, chapter, partNumber) {
        const module = filteredModules.find(m => m.moduleKey === chapter.moduleCode);
        setSelectedVideo({
            title: getPartTitle(part),
            reference: part.libraryId || part.ref,
            partNumber,
            chapterTitle: chapter.title,
            moduleTitle: module ? module.title : '',
            type: part.type,
        });
        setShowVideoModal(true);
    }

    // ===== Video preview modal =====

    function showVideoPreview(part, e) {
        if (e) e.stopPropagation();
        if (part.type !== 'VIDEO') return;
        setVideoPreviewPart(part);
        setShowVideoPreviewModal(true);
    }

    // Clicking a part in the chapter's list: video -> preview modal,
    // quiz -> the quiz's report in a new tab, material -> its file in a new tab,
    // recap test -> the Recap Tests page, searched by its code, in a new tab.
    function openPart(part) {
        if (part.type === 'VIDEO') {
            showVideoPreview({ ...part, title: getPartTitle(part) });
        } else if (part.type === 'MATERIAL') {
            // A file picked in this edit is still in the browser; show it from there.
            if (part.file) window.open(URL.createObjectURL(part.file), '_blank', 'noopener');
            else if (part.url) window.open(part.url, '_blank', 'noopener');
            else showToast('info', 'File not found', 'This material\'s file is no longer stored.');
        } else if (part.type === 'QUIZ') {
            const quiz = quizIndex[String(part.ref)];
            const quizId = part.quizId ?? (quiz ? quiz.id : null);
            if (quizId != null) window.open(`/quiz-attempt-report?quiz=${encodeURIComponent(quizId)}`, '_blank', 'noopener');
            else showToast('info', 'Quiz not found', 'This quiz no longer exists. Remove it from the chapter or link another one.');
        } else if (part.type === 'RECAP') {
            window.open(`/recap-tests?code=${encodeURIComponent(part.ref)}`, '_blank', 'noopener');
        }
    }

    // ===== Video library modal =====

    function openVideoLibraryModal() {
        setContentLibrarySearch('');
        setShowVideoLibraryModal(true);
    }

    // The library is searched on the server; the first page of matches is shown.
    useEffect(() => {
        if (!showVideoLibraryModal) return undefined;
        let cancelled = false;
        setLibraryState('loading');
        setLibraryError('');
        const timer = setTimeout(async () => {
            try {
                const { items, meta } = await listVideos({ page: 1, size: VIDEO_LIBRARY_PAGE_SIZE, sortBy: 'title', order: 'ASC', searchKey: contentLibrarySearch.trim() });
                if (cancelled) return;
                setLibraryVideos(items.map(v => ({
                    type: 'VIDEO',
                    ref: v.videoId,
                    libraryId: v.videoDisplayKey ?? null,
                    title: v.titleName ?? null,
                    duration: v.durationInSeconds == null ? null : Number(v.durationInSeconds),
                    guid: v.sourceKey || '',
                })));
                setLibraryTotal(Number(meta.total) || items.length);
                setLibraryState('ready');
            } catch (err) {
                if (cancelled) return;
                const message = apiErrorMessage(err, 'Could not load the video library.');
                setLibraryVideos([]);
                setLibraryTotal(0);
                setLibraryError(message);
                setLibraryState('error');
                showToast('error', 'Could not load videos', message);
            }
        }, contentLibrarySearch ? 300 : 0);
        return () => { cancelled = true; clearTimeout(timer); };
    }, [showVideoLibraryModal, contentLibrarySearch, libraryReload]); // eslint-disable-line react-hooks/exhaustive-deps

    // ===== Link Quiz =====

    function openLinkQuizModal() {
        setSelectedQuizForLink(null);
        setQuizSearchQuery('');
        setShowLinkQuizModal(true);
    }

    // Quizzes are searched on the server. They are also loaded while a chapter
    // with quiz parts is being edited, to show those parts by title.
    const editingHasQuizParts = !!editingChapterData
        && Object.values(editingChapterData.partsIncluded || {}).some(p => p.type === 'QUIZ');
    const quizzesWanted = showLinkQuizModal || editingHasQuizParts;
    useEffect(() => {
        if (!quizzesWanted) return undefined;
        let cancelled = false;
        setQuizzesState('loading');
        setQuizzesError('');
        const searchKey = showLinkQuizModal ? quizSearchQuery.trim() : '';
        const kind = showLinkQuizModal ? linkQuizKind : 'quiz';
        const timer = setTimeout(async () => {
            try {
                if (kind === 'recap') {
                    // Recap tests, in the shape the table rows use; `recap` marks them.
                    const { rows } = await listRecapTests({ searchKey, size: 100 });
                    if (cancelled) return;
                    setQuizzes(rows.map(t => ({
                        recap: true,
                        id: `recap-${t.id}`,
                        displayKey: t.code,
                        title: t.title,
                        totalQuestions: t.totalQuestions,
                        calculatedTotalMarks: t.maximumMarks,
                        timed: t.timed,
                        durationSeconds: t.durationSeconds,
                    })));
                    setQuizzesState('ready');
                    return;
                }
                const { items } = await listQuizOptions({ searchKey });
                if (cancelled) return;
                setQuizzes(items);
                setQuizIndex(prev => {
                    const next = { ...prev };
                    items.forEach(q => { if (q.displayKey) next[String(q.displayKey)] = q; });
                    return next;
                });
                setQuizzesState('ready');
            } catch (err) {
                if (cancelled) return;
                const message = apiErrorMessage(err, kind === 'recap' ? 'Could not load recap tests.' : 'Could not load quizzes.');
                setQuizzes([]);
                setQuizzesError(message);
                setQuizzesState('error');
                showToast('error', kind === 'recap' ? 'Could not load recap tests' : 'Could not load quizzes', message);
            }
        }, searchKey ? 300 : 0);
        return () => { cancelled = true; clearTimeout(timer); };
    }, [quizzesWanted, showLinkQuizModal, linkQuizKind, quizSearchQuery, quizzesReload]); // eslint-disable-line react-hooks/exhaustive-deps

    function switchLinkQuizKind(kind) {
        if (kind === linkQuizKind) return;
        setSelectedQuizForLink(null);
        setQuizSearchQuery('');
        setQuizzes([]);
        setQuizzesState('loading');
        setLinkQuizKind(kind);
    }

    function linkQuizToChapter() {
        if (!selectedQuizForLink || !editingChapterData) return;
        const quiz = selectedQuizForLink;
        const part = quiz.recap ? {
            type: 'RECAP',
            ref: quiz.displayKey,
            libraryId: null,
            title: quiz.title ?? null,
            duration: quiz.timed ? Number(quiz.durationSeconds) || 0 : 0,
        } : {
            type: 'QUIZ',
            ref: quiz.displayKey,
            libraryId: null,
            title: quiz.title ?? null,
            duration: quiz.duration == null ? null : Number(quiz.duration) * 60,
            quizId: quiz.id ?? null,
        };
        if (isPartSelected(part)) {
            showToast('info', 'Already linked', `${quiz.recap ? 'Recap test' : 'Quiz'} "${quiz.title}" is already in this chapter.`);
            return;
        }
        const parts = { ...editingChapterData.partsIncluded };
        parts[Object.keys(parts).length + 1] = part;
        setEditingChapterData({ ...editingChapterData, partsIncluded: parts });
        setShowLinkQuizModal(false);
        setSelectedQuizForLink(null);
    }

    // ===== New Bundle creation =====

    async function loadSyllabi() {
        setSyllabiState('loading');
        setSyllabiError('');
        try {
            setSyllabi(await listSyllabusOptions());
            setSyllabiState('ready');
        } catch (err) {
            const message = apiErrorMessage(err, 'Could not load syllabuses.');
            setSyllabiError(message);
            setSyllabiState('error');
            showToast('error', 'Could not load syllabuses', message);
        }
    }

    function openBundleModal() {
        setNewBundle({ title: '', bundleCode: '', syllabusId: '' });
        setBundleCodeError('');
        setShowBundleModal(true);
        loadSyllabi();
    }

    // A click outside the dialog, its X or Escape: what was typed is only
    // thrown away once staff say so. (The Cancel button closes at once.)
    async function requestCloseBundleModal() {
        if (creatingBundleRef.current) return;
        if (newBundle.title.trim() || newBundle.bundleCode.trim() || newBundle.syllabusId) {
            const discard = await confirmDialog({
                title: 'Discard this new bundle?',
                message: 'What you entered for the new course bundle has not been saved. Discard it?',
                confirmLabel: 'Discard',
                cancelLabel: 'Keep editing',
                danger: true,
                defaultCancel: true,
            });
            if (!discard) return;
        }
        setShowBundleModal(false);
    }

    async function saveCourseBundle() {
        const title = newBundle.title.trim();
        const courseCode = newBundle.bundleCode.trim();
        if (!title || !courseCode || !newBundle.syllabusId) {
            showToast('error', 'Error', 'Please fill in all required fields.');
            return;
        }
        if (creatingBundleRef.current) return;
        creatingBundleRef.current = true;
        setCreatingBundle(true);
        setBundleCodeError('');
        try {
            const created = await createBundle({ courseCode, title, syllabusId: Number(newBundle.syllabusId) });
            setShowBundleModal(false);
            setNewBundle({ title: '', bundleCode: '', syllabusId: '' });
            if (created && created.catalogUpdated === false) {
                showToast('info', 'Created as a draft', `No catalog item has the code "${courseCode}", so the bundle is not on sale yet.`);
            } else {
                showToast('success', 'Created', 'Course bundle created successfully! Modules and chapters initialized from syllabus.');
            }
            const list = await loadBundles();
            const bundle = list && created ? list.find(b => b.id === created.bundleId) : null;
            if (bundle) goToView({ bundle });
        } catch (err) {
            const message = apiErrorMessage(err, 'The course bundle could not be created.');
            // The code already sells another course: nothing was created or moved. Say so by the field.
            if (err && err.apiError && err.apiError.code === 'course_code_in_use') {
                setBundleCodeError(message);
                showToast('error', 'Course code already in use', message);
            } else {
                showToast('error', 'Could not create bundle', message);
            }
        } finally {
            creatingBundleRef.current = false;
            setCreatingBundle(false);
        }
    }

    // ===== Rename the selected bundle =====

    function openRenameModal() {
        if (!selectedCourseBundle) return;
        setRenameDraft({ title: selectedCourseBundle.title });
        setRenameError('');
    }

    // A click outside the dialog, its X or Escape: a changed title is only
    // thrown away once staff say so. (The Cancel button closes at once.)
    async function requestCloseRenameModal() {
        if (renamingBundleRef.current || !renameDraft) return;
        if (selectedCourseBundle && renameDraft.title.trim() !== selectedCourseBundle.title.trim()) {
            const discard = await confirmDialog({
                title: 'Discard changes?',
                message: 'The new course title has not been saved. Discard it?',
                confirmLabel: 'Discard',
                cancelLabel: 'Keep editing',
                danger: true,
                defaultCancel: true,
            });
            if (!discard) return;
        }
        setRenameDraft(null);
    }

    async function saveRename() {
        if (!renameDraft || !selectedCourseBundle) return;
        const title = renameDraft.title.trim().replace(/\s+/g, ' ');
        if (!title) { setRenameError('Enter a title for the course.'); return; }
        if (title.length > 240) { setRenameError('The title must be at most 240 characters.'); return; }
        if (title === selectedCourseBundle.title) { setRenameDraft(null); return; }
        if (renamingBundleRef.current) return;
        renamingBundleRef.current = true;
        setRenamingBundle(true);
        setRenameError('');
        const bundleId = selectedCourseBundle.id;
        try {
            const saved = await renameBundle(bundleId, title);
            const newTitle = saved?.title || title;
            setBundles(list => list.map(b => (b.id === bundleId ? { ...b, title: newTitle } : b)));
            setSelectedCourseBundle(current => (current && current.id === bundleId ? { ...current, title: newTitle } : current));
            setRenameDraft(null);
            showToast('success', 'Course renamed', `The course is now called "${newTitle}". Its course code is unchanged.`);
        } catch (err) {
            const message = apiErrorMessage(err, 'The course could not be renamed.');
            setRenameError(message);
            showToast('error', 'Could not rename the course', message);
        } finally {
            renamingBundleRef.current = false;
            setRenamingBundle(false);
        }
    }

    // ===== Course switcher dropdown =====

    function openBundlePicker() {
        setCourseBundleSearchQuery('');
        const idx = selectedCourseBundle ? bundles.findIndex(b => b.id === selectedCourseBundle.id) : 0;
        setBundleActiveIndex(Math.max(0, idx));
        setBundlePickerOpen(true);
    }

    function closeBundlePicker(returnFocus) {
        setBundlePickerOpen(false);
        if (returnFocus && bundleCaretRef.current) bundleCaretRef.current.focus();
    }

    function selectBundleFromPicker(bundle) {
        if (!selectedCourseBundle || selectedCourseBundle.id !== bundle.id) goToView({ bundle });
        closeBundlePicker(true);
    }

    // ===== Render helpers =====

    const chaptersForSelectedModule = selectedModule
        ? filteredChapters.filter(ch => ch.moduleCode === selectedModule.moduleKey)
        : [];

    const pendingChapter = pendingChapterId ? filteredChapters.find(ch => ch.id === pendingChapterId) || null : null;

    const filteredBundles = bundles.filter(b => {
        if (!courseBundleSearchQuery) return true;
        const s = courseBundleSearchQuery.toLowerCase();
        return b.title.toLowerCase().includes(s) || (b.bundleCode && b.bundleCode.toLowerCase().includes(s));
    });

    const safeBundleActiveIndex = Math.min(bundleActiveIndex, Math.max(0, filteredBundles.length - 1));

    function onBundleSearchKeyDown(e) {
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            if (filteredBundles.length) setBundleActiveIndex((safeBundleActiveIndex + 1) % filteredBundles.length);
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            if (filteredBundles.length) setBundleActiveIndex((safeBundleActiveIndex - 1 + filteredBundles.length) % filteredBundles.length);
        } else if (e.key === 'Enter') {
            e.preventDefault();
            const b = filteredBundles[safeBundleActiveIndex];
            if (b) selectBundleFromPicker(b);
        } else if (e.key === 'Escape') {
            e.preventDefault();
            closeBundlePicker(true);
        } else if (e.key === 'Tab') {
            closeBundlePicker(false);
        }
    }

    // Typing a new query highlights the first match.
    useEffect(() => {
        if (courseBundleSearchQuery) setBundleActiveIndex(0);
    }, [courseBundleSearchQuery]);

    // Close on a click outside the switcher.
    useEffect(() => {
        if (!bundlePickerOpen) return undefined;
        function onDown(e) {
            if (bundlePickerRef.current && !bundlePickerRef.current.contains(e.target)) setBundlePickerOpen(false);
        }
        document.addEventListener('mousedown', onDown);
        return () => document.removeEventListener('mousedown', onDown);
    }, [bundlePickerOpen]);

    // The menu hangs off the caret. If that would push it past the header
    // banner (narrow screens, long course names), slide it back inside so it
    // never widens the page and causes a horizontal scroll.
    useLayoutEffect(() => {
        if (!bundlePickerOpen || !bundleMenuRef.current || !bundleCaretRef.current) return undefined;
        function place() {
            const gutter = 16;
            const caret = bundleCaretRef.current.getBoundingClientRect();
            const width = bundleMenuRef.current.offsetWidth;
            const header = bundleCaretRef.current.closest('.cm-page-header');
            const box = header ? header.getBoundingClientRect() : { left: gutter, right: window.innerWidth - gutter };
            const minLeft = Math.max(gutter, box.left);
            const maxLeft = Math.min(window.innerWidth - gutter, box.right) - width;
            const left = Math.max(minLeft, Math.min(caret.left, maxLeft));
            setBundleMenuShift(Math.round(left - caret.left));
        }
        place();
        window.addEventListener('resize', place);
        return () => window.removeEventListener('resize', place);
    }, [bundlePickerOpen]);

    // Keep the highlighted row visible while arrowing through a long list.
    useEffect(() => {
        if (!bundlePickerOpen) return;
        const el = document.getElementById(`cm-bundle-opt-${safeBundleActiveIndex}`);
        if (el) el.scrollIntoView({ block: 'nearest' });
    }, [bundlePickerOpen, safeBundleActiveIndex]);

    const filteredInstructors = availableInstructors.filter(i => {
        if (!instructorSearchQuery) return true;
        const s = instructorSearchQuery.toLowerCase();
        return (i.name || '').toLowerCase().includes(s) || (i.expertSubject || '').toLowerCase().includes(s);
    });

    // Apply the URL to the page once data is loaded, and again on every URL change
    // (tab clicks, Back/Forward, links) and whenever the course or its parts arrive.
    // Layout effect so the first paint is already right.
    const viewParamsKey = searchParams.toString();
    useLayoutEffect(() => {
        if (loading || loadError) return;
        applyCourseParams(searchParams);
    }, [loading, loadError, bundles, contentState, partsVersion, viewParamsKey]); // eslint-disable-line react-hooks/exhaustive-deps

    // ===== Skeleton =====

    if (loading) {
        return (
            <div className="course-management-page-wrapper data-table-page">
                <ToastRegion toasts={toasts} setToasts={setToasts} />
                <div className="page-header-section cm-page-header">
                    <div className="page-header-title-group">
                        <span className="page-header-icon-box"><Icon className="ti ti-book" /></span>
                        <div>
                            <div className="skeleton" style={{ height: 30, width: 320, maxWidth: '60vw', borderRadius: 6, background: 'rgba(255,255,255,0.2)' }}></div>
                            <div className="skeleton" style={{ height: 14, width: 220, marginTop: 10, borderRadius: 4, background: 'rgba(255,255,255,0.15)' }}></div>
                        </div>
                    </div>
                </div>
                <div className="panel panel-default">
                    <div className="panel-body">
                        {[1, 2, 3].map(i => (
                            <div key={i} className="skeleton" style={{ height: 70, marginBottom: 15, borderRadius: 8, background: '#f0f0f0' }}></div>
                        ))}
                    </div>
                </div>
            </div>
        );
    }

    // ===== Load error =====

    if (loadError) {
        return (
            <div className="course-management-page-wrapper data-table-page">
                <ToastRegion toasts={toasts} setToasts={setToasts} />
                <div className="page-header-section cm-page-header">
                    <div className="page-header-title-group">
                        <span className="page-header-icon-box"><Icon className="ti ti-layers" /></span>
                        <div className="cm-page-header-text">
                            <h2>Course Management</h2>
                            <p>Course bundles could not be loaded.</p>
                        </div>
                    </div>
                </div>
                <div className="panel panel-default">
                    <div className="panel-body">
                        <div className="empty-state" role="alert" style={{ textAlign: 'center', padding: '48px 20px' }}>
                            <Icon className="ti ti-alert" />
                            <h4>Could not load course bundles</h4>
                            <p>{loadError}</p>
                            <button type="button" className="legacy-btn legacy-btn-default" style={{ marginTop: 12 }} onClick={() => loadBundles()}>
                                <Icon className="ti ti-reload" /> Retry
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        );
    }

    // ===== Main render =====

    const moduleTabDisabled = editingChapterParts || activeTab === 'chapters';

    return (
        <div className="course-management-page-wrapper data-table-page">
            <ToastRegion toasts={toasts} setToasts={setToasts} />

            {/* Header — shared page-header banner (same pattern as /survey-dashboard) */}
            <div className="page-header-section cm-page-header">
                <div className="page-header-title-group">
                    <span className="page-header-icon-box"><Icon className={`ti ${selectedCourseBundle ? 'ti-book' : 'ti-layers'}`} /></span>
                    <div className="cm-page-header-text">
                        {!selectedCourseBundle ? (
                            <>
                                <h2>Course Management</h2>
                                <p>Select a course bundle or create a new one.</p>
                            </>
                        ) : (
                            <>
                                <h2 className="cm-page-header-title">
                                    <span className="cm-page-header-name">{selectedCourseBundle.title}</span>
                            <span className="cm-course-picker" ref={bundlePickerRef}>
                                <button
                                    type="button"
                                    ref={bundleCaretRef}
                                    className={`cm-course-switch${bundlePickerOpen ? ' is-open' : ''}`}
                                    title="Change course"
                                    aria-label="Change course"
                                    aria-haspopup="listbox"
                                    aria-expanded={bundlePickerOpen}
                                    onClick={() => (bundlePickerOpen ? closeBundlePicker(false) : openBundlePicker())}
                                >
                                    <Icon className="ti ti-angle-down" />
                                </button>
                                <button
                                    type="button"
                                    className="cm-course-switch cm-course-rename"
                                    title="Rename course"
                                    aria-label="Rename course"
                                    onClick={() => { closeBundlePicker(false); openRenameModal(); }}
                                >
                                    <Icon className="ti ti-pencil" />
                                </button>

                                {bundlePickerOpen && (
                                    <div className="cm-course-menu" ref={bundleMenuRef} style={{ left: bundleMenuShift }}>
                                        <div className="cm-course-menu-search">
                                            <Icon className="ti ti-search" />
                                            <input
                                                type="text"
                                                autoFocus
                                                role="combobox"
                                                aria-expanded="true"
                                                aria-controls="cm-bundle-listbox"
                                                aria-autocomplete="list"
                                                aria-activedescendant={filteredBundles.length ? `cm-bundle-opt-${safeBundleActiveIndex}` : undefined}
                                                placeholder="Search course bundles..."
                                                value={courseBundleSearchQuery}
                                                onChange={e => setCourseBundleSearchQuery(e.target.value)}
                                                onKeyDown={onBundleSearchKeyDown}
                                            />
                                        </div>
                                        <ul className="cm-course-menu-list" id="cm-bundle-listbox" role="listbox" aria-label="Course bundles">
                                            {filteredBundles.map((bundle, idx) => {
                                                const isCurrent = selectedCourseBundle.id === bundle.id;
                                                return (
                                                    <li
                                                        key={bundle.id}
                                                        id={`cm-bundle-opt-${idx}`}
                                                        role="option"
                                                        aria-selected={isCurrent}
                                                        className={`cm-course-option${idx === safeBundleActiveIndex ? ' is-active' : ''}${isCurrent ? ' is-current' : ''}`}
                                                        onMouseEnter={() => setBundleActiveIndex(idx)}
                                                        onMouseDown={e => e.preventDefault()}
                                                        onClick={() => selectBundleFromPicker(bundle)}
                                                    >
                                                        <span className="cm-course-option-main">
                                                            <span className="cm-course-option-title">{bundle.title}</span>
                                                            <span className="cm-course-option-meta">
                                                                {bundle.bundleCode || 'No catalog code'}
                                                                {bundle.moduleCount != null && (
                                                                    <>
                                                                        <span aria-hidden="true"> · </span>
                                                                        {bundle.moduleCount} {bundle.moduleCount === 1 ? 'module' : 'modules'}
                                                                    </>
                                                                )}
                                                                {bundle.status && bundle.status !== 'Active' && <span className="cm-course-option-inactive">{bundle.status}</span>}
                                                            </span>
                                                        </span>
                                                        {isCurrent && <Icon className="ti ti-check cm-course-option-check" />}
                                                    </li>
                                                );
                                            })}
                                            {filteredBundles.length === 0 && (
                                                <li className="cm-course-menu-empty" role="presentation">No bundles match "{courseBundleSearchQuery}"</li>
                                            )}
                                        </ul>
                                    </div>
                                )}
                            </span>
                                </h2>
                                <p className="cm-page-header-meta">
                                    {contentState === 'ready' ? (
                                        <>
                                            <span>{filteredModules.length} {filteredModules.length === 1 ? 'Module' : 'Modules'}</span>
                                            <span className="cm-page-header-dot" aria-hidden="true">&middot;</span>
                                            <span>{filteredChapters.length} {filteredChapters.length === 1 ? 'Chapter' : 'Chapters'}</span>
                                        </>
                                    ) : (
                                        <span>{contentState === 'error' ? 'Course content could not be loaded' : 'Loading course content…'}</span>
                                    )}
                                    {selectedCourseBundle.bundleCode && (
                                        <>
                                            <span className="cm-page-header-dot" aria-hidden="true">&middot;</span>
                                            <span className="cm-page-header-code">{selectedCourseBundle.bundleCode}</span>
                                        </>
                                    )}
                                </p>
                            </>
                        )}
                    </div>
                </div>
                <button type="button" className="page-action-button" onClick={openBundleModal}>
                    <Icon className="ti ti-plus" /> New Bundle
                </button>
            </div>

            {/* No bundles yet */}
            {!selectedCourseBundle && bundles.length === 0 && (
                <div className="panel panel-default">
                    <div className="panel-body">
                        <div className="alert alert-info" style={{ marginBottom: 0 }}>
                            <Icon className="ti ti-info-alt" /> There are no course bundles yet. Use <strong>New Bundle</strong> to create one from a syllabus.
                        </div>
                    </div>
                </div>
            )}

            {/* Course content loading / failed */}
            {selectedCourseBundle && contentState !== 'ready' && (
                <div className="panel panel-default">
                    <div className="panel-body">
                        {contentState === 'error' ? (
                            <div className="empty-state" role="alert" style={{ textAlign: 'center', padding: '48px 20px' }}>
                                <Icon className="ti ti-alert" />
                                <h4>Could not load this course</h4>
                                <p>{contentError}</p>
                                <button type="button" className="legacy-btn legacy-btn-default" style={{ marginTop: 12 }} onClick={() => loadBundleContent(selectedCourseBundle)}>
                                    <Icon className="ti ti-reload" /> Retry
                                </button>
                            </div>
                        ) : (
                            [1, 2, 3].map(i => (
                                <div key={i} className="skeleton" style={{ height: 70, marginBottom: 15, borderRadius: 8, background: '#f0f0f0' }}></div>
                            ))
                        )}
                    </div>
                </div>
            )}

            {/* Main content */}
            {selectedCourseBundle && contentState === 'ready' && (
                <div className="row">
                    <div className="col-md-12">
                        <div className="panel panel-default">
                            <div className="panel-body">
                                {/* Tabs */}
                                <ul className="nav nav-tabs" role="tablist">
                                    {/* Module tab: locked while a module's chapters or a chapter's parts are open. */}
                                    <li role="presentation" className={moduleTabDisabled ? 'disabled' : (activeTab === 'modules' ? 'active' : '')}>
                                        <a
                                            href="#"
                                            role="tab"
                                            aria-disabled={moduleTabDisabled}
                                            tabIndex={moduleTabDisabled ? -1 : undefined}
                                            title={activeTab === 'chapters' && !editingChapterParts ? 'Use "Back to Modules" to change module' : undefined}
                                            onClick={e => { e.preventDefault(); if (!moduleTabDisabled && activeTab !== 'modules') goToView({ bundle: selectedCourseBundle }); }}
                                        >
                                            <Icon className="ti ti-folder" style={{ marginRight: 10 }} />
                                            {!selectedModule ? 'Modules' : `Module: ${selectedModule.title}`}
                                        </a>
                                    </li>
                                    {selectedModule && (
                                        <li role="presentation" className={!editingChapterParts && activeTab === 'chapters' ? 'active' : (editingChapterParts ? 'disabled' : '')}>
                                            <a href="#" role="tab" onClick={e => { e.preventDefault(); if (!editingChapterParts && activeTab !== 'chapters') goToView({ bundle: selectedCourseBundle, moduleKey: selectedModule.moduleKey }); }}>
                                                <Icon className="ti ti-book" style={{ marginRight: 10 }} />
                                                {!editingChapterData ? 'Chapters' : `Chapter: ${editingChapterData.code}. ${editingChapterData.title}`}
                                            </a>
                                        </li>
                                    )}
                                    {editingChapterParts && (
                                        <li role="presentation" className="active">
                                            <a href="#" role="tab" onClick={e => e.preventDefault()}>
                                                <Icon className="ti ti-video-camera" style={{ marginRight: 10 }} />Parts
                                            </a>
                                        </li>
                                    )}
                                </ul>

                                <div className="tab-content">
                                    {/* === MODULES TAB === */}
                                    {activeTab === 'modules' && !editingChapterParts && (
                                        <div className="tab-pane active">
                                            {filteredModules.length === 0 ? (
                                                <div className="alert alert-warning"><Icon className="ti ti-info" /> No modules found for this course bundle.</div>
                                            ) : (
                                                filteredModules.map(module => (
                                                    <div key={module.moduleKey} className={`module-card${selectedModule && selectedModule.moduleKey === module.moduleKey ? ' selected' : ''}`}>
                                                        <div
                                                            className={`module-header${expandedModules[module.moduleKey] ? ' expanded' : ''}`}
                                                            style={{ cursor: 'pointer' }}
                                                            onClick={() => toggleModule(module.moduleKey)}
                                                        >
                                                            <div className="row">
                                                                <div className="col-md-8">
                                                                    <div className="module-info">
                                                                        <div className="expand-indicator">
                                                                            <Icon className={`fa ${expandedModules[module.moduleKey] ? 'fa-folder-open-o' : 'fa-folder-o'}`} />
                                                                        </div>
                                                                        <div className="module-details">
                                                                            <h3 className="module-title">
                                                                                {module.title}
                                                                                {selectedModule && selectedModule.moduleKey === module.moduleKey && (
                                                                                    <span className="badge badge-success" style={{ marginLeft: 8 }}>Selected</span>
                                                                                )}
                                                                            </h3>
                                                                        </div>
                                                                    </div>
                                                                </div>
                                                                <div className="col-md-4 text-right">
                                                                    <button
                                                                        className="btn btn-success btn-sm"
                                                                        onClick={e => { e.stopPropagation(); selectModule(module); }}
                                                                    >
                                                                        <Icon className="ti ti-book" /> Modify Chapters
                                                                    </button>
                                                                </div>
                                                            </div>
                                                        </div>

                                                        {expandedModules[module.moduleKey] && (
                                                            <div className={`module-content${expandedModules[module.moduleKey] ? ' expanded' : ''}`}>
                                                                <div className="row">
                                                                    <div className="col-md-12">
                                                                        <div className="chapters-table-container">
                                                                            <table className="table table-striped table-hover">
                                                                                <thead>
                                                                                    <tr>
                                                                                        <th>Chapter</th>
                                                                                        <th>Name</th>
                                                                                        <th>Parts</th>
                                                                                        <th>Total Hours</th>
                                                                                        <th>Teacher</th>
                                                                                        <th>Status</th>
                                                                                    </tr>
                                                                                </thead>
                                                                                <tbody>
                                                                                    {getChaptersForModule(module.moduleKey).length === 0 ? (
                                                                                        <tr>
                                                                                            <td colSpan="6" className="text-center text-muted">
                                                                                                <Icon className="ti ti-info" /> No chapters assigned to this module yet
                                                                                            </td>
                                                                                        </tr>
                                                                                    ) : (
                                                                                        getChaptersForModule(module.moduleKey).map(chapter => (
                                                                                            <tr key={chapter.id}>
                                                                                                <td><strong>{chapter.code}</strong></td>
                                                                                                <td>{chapter.title}</td>
                                                                                                <td>{getPartsCountByType(chapter)}</td>
                                                                                                <td>{calculateChapterDuration(chapter)}</td>
                                                                                                <td>
                                                                                                    {chapter.teacher ? (
                                                                                                        <div className="teacher-info-compact">
                                                                                                            <Avatar src={chapter.teacher.photo} name={chapter.teacher.name} className="teacher-photo-tiny" placeholderClassName="teacher-photo-tiny placeholder" />
                                                                                                            <button
                                                                                                                type="button"
                                                                                                                className="name-link"
                                                                                                                title="View teacher profile"
                                                                                                                onClick={(e) => { e.stopPropagation(); showTeacherProfile(chapter); }}
                                                                                                            >
                                                                                                                {chapter.teacher.name}
                                                                                                            </button>
                                                                                                        </div>
                                                                                                    ) : (
                                                                                                        <span className="text-muted" title="No instructor is assigned to this chapter">—</span>
                                                                                                    )}
                                                                                                </td>
                                                                                                <td>
                                                                                                    <span className={`badge ${chapter.enabled ? 'badge-success' : 'badge-warning'}`}>
                                                                                                        {chapter.enabled ? 'Active' : 'Inactive'}
                                                                                                    </span>
                                                                                                </td>
                                                                                            </tr>
                                                                                        ))
                                                                                    )}
                                                                                </tbody>
                                                                            </table>
                                                                        </div>
                                                                    </div>
                                                                </div>
                                                            </div>
                                                        )}
                                                    </div>
                                                ))
                                            )}
                                        </div>
                                    )}

                                    {/* === CHAPTERS TAB === */}
                                    {activeTab === 'chapters' && !editingChapterParts && (
                                        <div className="tab-pane active">
                                            {!selectedModule ? (
                                                <div className="row">
                                                    <div className="col-md-12">
                                                        <div style={{ textAlign: 'center', padding: '60px 20px', background: '#f9f9f9', borderRadius: 8, border: '2px dashed #ddd' }}>
                                                            <Icon className="ti ti-info-alt" style={{ fontSize: 48, color: '#999', marginBottom: 20 }} />
                                                            <h4 style={{ color: '#666', marginBottom: 10 }}>No Module Selected</h4>
                                                            <p style={{ color: '#999' }}>Please select a module from the <strong>Modules</strong> tab to view its chapters.</p>
                                                        </div>
                                                    </div>
                                                </div>
                                            ) : (
                                                <div>
                                                    <div className="row">
                                                        <div className="col-md-12" style={{ marginBottom: 20 }}>
                                                            <button className="btn btn-default" onClick={backToModules}>
                                                                <Icon className="ti ti-arrow-left" /> Back to Modules
                                                            </button>
                                                        </div>
                                                    </div>

                                                    {chaptersForSelectedModule.length === 0 ? (
                                                        <div className="empty-chapters">
                                                            <div className="empty-icon"><Icon className="ti ti-book-open" /></div>
                                                            <h4>No Chapters in {selectedModule.title}</h4>
                                                            <p>This module doesn't have any chapters yet.</p>
                                                        </div>
                                                    ) : (
                                                        <div className="row">
                                                            <div className="col-md-12">
                                                                {chaptersForSelectedModule.map(chapter => (
                                                                    <div key={chapter.id} className="chapter-item">
                                                                        <div
                                                                            className={`chapter-header${expandedChapters[chapter.id] ? ' expanded' : ''}`}
                                                                            onClick={() => toggleChapter(chapter.id)}
                                                                        >
                                                                            <div className="row">
                                                                                <div className="col-md-8">
                                                                                    <div className="chapter-info">
                                                                                        <div className="expand-indicator">
                                                                                            <Icon className={`fa ${expandedChapters[chapter.id] ? 'fa-folder-open-o' : 'fa-folder-o'}`} />
                                                                                        </div>
                                                                                        <div className="chapter-details">
                                                                                            <h4 className="chapter-title">{chapter.title}</h4>
                                                                                            <p className="chapter-meta">
                                                                                                <span><b>Chapter {chapter.code}</b> | {partsPlaceholder(chapter) || getPartsCount(chapter.partsIncluded)} {partsPlaceholder(chapter) || getPartsCount(chapter.partsIncluded) !== 1 ? 'parts' : 'part'}<Icon className="fa fa-circle separator-dot" aria-hidden="true" />{calculateChapterDuration(chapter)}</span>
                                                                                                <button
                                                                                                    type="button"
                                                                                                    className={`badge ${chapter.enabled ? 'badge-success' : 'badge-warning'}`}
                                                                                                    style={{ marginLeft: 10, border: 'none', cursor: 'pointer' }}
                                                                                                    disabled={togglingChapterId === chapter.id}
                                                                                                    title={chapter.enabled ? 'Active in this course. Click to switch off.' : 'Inactive in this course. Click to switch on.'}
                                                                                                    onClick={e => { e.stopPropagation(); toggleChapterEnabled(chapter); }}
                                                                                                >
                                                                                                    {togglingChapterId === chapter.id ? 'Saving…' : chapter.enabled ? 'Active' : 'Inactive'}
                                                                                                </button>
                                                                                            </p>
                                                                                        </div>
                                                                                    </div>
                                                                                </div>
                                                                                <div className="col-md-3">
                                                                                    {chapter.teacher ? (
                                                                                        <div
                                                                                            className="teacher-info-simple"
                                                                                            style={{ cursor: 'pointer' }}
                                                                                            onClick={e => { e.stopPropagation(); showTeacherProfile(chapter); }}
                                                                                        >
                                                                                            <Avatar
                                                                                                src={chapter.teacher.photo}
                                                                                                name={chapter.teacher.name}
                                                                                                className="teacher-photo-small"
                                                                                                placeholderClassName="teacher-photo-small placeholder"
                                                                                            />
                                                                                            <div className="teacher-details-simple">
                                                                                                <span className="teacher-name-simple">{chapter.teacher.name}</span>
                                                                                            </div>
                                                                                        </div>
                                                                                    ) : (
                                                                                        <div
                                                                                            className="teacher-not-mapped"
                                                                                            title="No instructor is assigned to this chapter"
                                                                                            onClick={e => { e.stopPropagation(); assignInstructorToChapterPicker(chapter); }}
                                                                                            style={{ cursor: 'pointer', padding: '8px 10px', border: '2px dashed #ccc', borderRadius: 6, display: 'flex', alignItems: 'center', gap: 8, background: '#f9f9f9', transition: 'all 0.3s ease' }}
                                                                                        >
                                                                                            <Icon className="ti ti-user" style={{ fontSize: 20, color: '#999' }} />
                                                                                            <div style={{ textAlign: 'left', flex: 1 }}>
                                                                                                <div style={{ color: '#666', fontSize: 12, fontWeight: 500, lineHeight: 1.2 }}>Instructor</div>
                                                                                                <div style={{ color: '#999', fontSize: 10, lineHeight: 1.2 }}>Click to assign</div>
                                                                                            </div>
                                                                                        </div>
                                                                                    )}
                                                                                </div>
                                                                                <div className="col-md-1 text-right">
                                                                                    <div className="chapter-actions">
                                                                                        <button
                                                                                            className="btn btn-primary btn-sm"
                                                                                            onClick={e => { e.stopPropagation(); editChapter(chapter); }}
                                                                                        >
                                                                                            <Icon className="ti ti-pencil" /> Edit
                                                                                        </button>
                                                                                    </div>
                                                                                </div>
                                                                            </div>
                                                                        </div>

                                                                        {expandedChapters[chapter.id] && (
                                                                            <div className="parts-list expanded">
                                                                                {chapter.partsState !== 'ready' ? (
                                                                                    <div className="empty-parts">
                                                                                        {chapter.partsState === 'error' ? (
                                                                                            <>
                                                                                                <Icon className="ti ti-alert" />
                                                                                                <h6>Could not load parts</h6>
                                                                                                <p>{chapter.partsError}</p>
                                                                                                <button className="btn btn-default btn-sm" onClick={() => ensureModuleParts(chapter.moduleCode, { retry: true })}>
                                                                                                    <Icon className="ti ti-reload" /> Retry
                                                                                                </button>
                                                                                            </>
                                                                                        ) : (
                                                                                            <p>Loading parts…</p>
                                                                                        )}
                                                                                    </div>
                                                                                ) : getPartsCount(chapter.partsIncluded) > 0 ? (
                                                                                    <div style={{ padding: 20, background: '#f8f9fa' }}>
                                                                                        <h5 style={{ margin: '0 0 15px 0', color: '#006073', fontWeight: 600 }}>
                                                                                            <Icon className="ti ti-layers" /> Parts Included in This Chapter ({getPartsCount(chapter.partsIncluded)})
                                                                                        </h5>
                                                                                        <div className="list-group">
                                                                                            {getPartsArray(chapter.partsIncluded).map((part, idx) => (
                                                                                                <div
                                                                                                    key={idx}
                                                                                                    className="list-group-item"
                                                                                                    style={{ marginBottom: 10, borderRadius: 6, cursor: 'pointer' }}
                                                                                                    onClick={() => openVideoModal(part, chapter, idx + 1)}
                                                                                                >
                                                                                                    <div className="row">
                                                                                                        <div className="col-md-1">
                                                                                                            <div className="part-number-badge-large">{idx + 1}</div>
                                                                                                        </div>
                                                                                                        <div className="col-md-1">
                                                                                                            <div className="part-type-icon">
                                                                                                                <Icon className={`ti ${partIcon(part)}`} style={{ fontSize: 24 }} />
                                                                                                            </div>
                                                                                                        </div>
                                                                                                        <div className="col-md-6">
                                                                                                            <div><strong>{getPartTitle(part)}</strong></div>
                                                                                                            <div className="text-muted" style={{ fontSize: 12 }}>
                                                                                                                <span className={`badge badge-${part.type === 'VIDEO' ? 'primary' : part.type === 'MATERIAL' ? 'info' : 'secondary'}`}>{partLabel(part)}</span>
                                                                                            {part.type === 'RECAP' && part.duration > 0 && (
                                                                                                <span style={{ marginLeft: 10 }}><Icon className="ti ti-time" /> {formatTimer(part.duration)}</span>
                                                                                            )}
                                                                                                                {part.type === 'VIDEO' && part.duration > 0 && (
                                                                                                                    <span style={{ marginLeft: 10 }}><Icon className="ti ti-time" /> {formatDuration(part.duration)}</span>
                                                                                                                )}
                                                                                                            </div>
                                                                                                        </div>
                                                                                                        <div className="col-md-4 text-right text-muted" style={{ fontSize: 12 }}>
                                                                                                            {part.libraryId || part.ref}
                                                                                                        </div>
                                                                                                    </div>
                                                                                                </div>
                                                                                            ))}
                                                                                        </div>
                                                                                    </div>
                                                                                ) : (
                                                                                    <div className="empty-parts">
                                                                                        <Icon className="ti ti-video-camera-off" />
                                                                                        <h6>No Parts Added</h6>
                                                                                        <p>This chapter doesn't have any parts assigned yet.</p>
                                                                                        <button className="btn btn-primary btn-sm" onClick={() => editChapter(chapter)}>
                                                                                            <Icon className="ti ti-plus" /> Add Parts
                                                                                        </button>
                                                                                    </div>
                                                                                )}
                                                                            </div>
                                                                        )}
                                                                    </div>
                                                                ))}
                                                            </div>
                                                        </div>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    )}

                                    {/* === PARTS TAB: chapter still loading, or failed === */}
                                    {activeTab === 'parts' && !editingChapterParts && pendingChapter && (
                                        <div className="tab-pane active">
                                            <div style={{ marginBottom: 20 }}>
                                                <button className="btn btn-default" onClick={() => goToView({ bundle: selectedCourseBundle, moduleKey: pendingChapter.moduleCode })}>
                                                    <Icon className="ti ti-arrow-left" /> Back to Chapters
                                                </button>
                                            </div>
                                            {pendingChapter.partsState === 'error' ? (
                                                <div className="empty-state" role="alert" style={{ textAlign: 'center', padding: '48px 20px' }}>
                                                    <Icon className="ti ti-alert" />
                                                    <h4>Could not load "{pendingChapter.title}"</h4>
                                                    <p>{pendingChapter.partsError}</p>
                                                    <button type="button" className="legacy-btn legacy-btn-default" style={{ marginTop: 12 }} onClick={() => ensureModuleParts(pendingChapter.moduleCode, { retry: true })}>
                                                        <Icon className="ti ti-reload" /> Retry
                                                    </button>
                                                </div>
                                            ) : (
                                                [1, 2, 3].map(i => (
                                                    <div key={i} className="skeleton" style={{ height: 60, marginBottom: 12, borderRadius: 8, background: '#f0f0f0' }}></div>
                                                ))
                                            )}
                                        </div>
                                    )}

                                    {/* === PARTS TAB === */}
                                    {activeTab === 'parts' && editingChapterParts && editingChapterData && (
                                        <div className="tab-pane active">
                                            <div className="row">
                                                <div className="col-md-12">
                                                    <div className="panel panel-default">
                                                        <div className="cm-parts-head">
                                                            <div className="cm-parts-head-main">
                                                                <span className="cm-parts-head-icon"><Icon className="ti ti-layers" /></span>
                                                                <div className="cm-parts-head-text">
                                                                    <span className="cm-parts-head-eyebrow">Editing parts &middot; Chapter {editingChapterData.code}</span>
                                                                    <h4 className="cm-parts-head-title">{editingChapterData.title}</h4>
                                                                </div>
                                                            </div>
                                                            <div className="cm-parts-head-actions">
                                                                <span className={`cm-parts-head-status${hasChapterChanges() ? ' is-dirty' : ''}`}>
                                                                    <span className="cm-parts-head-dot" aria-hidden="true" />
                                                                    {hasChapterChanges() ? 'Unsaved changes' : 'No changes yet'}
                                                                </span>
                                                                <button type="button" className="cm-btn cm-btn-ghost" onClick={requestCancelChapterPartsEdit} disabled={savingParts}>
                                                                    <Icon className="ti ti-close" /> Cancel
                                                                </button>
                                                                <button type="button" className="cm-btn cm-btn-primary" onClick={saveChapterParts} disabled={!hasChapterChanges() || savingParts}>
                                                                    <Icon className="ti ti-save" /> {savingParts ? 'Saving…' : 'Save changes'}
                                                                </button>
                                                            </div>
                                                        </div>
                                                        <div className="panel-body">
                                                            {/* Selected parts list */}
                                                            <div className="form-group">
                                                                <label style={{ fontSize: 16, fontWeight: 'bold', color: '#006073' }}>
                                                                    <Icon className="ti ti-check-box" /> Parts Included in This Chapter ({getSelectedPartsCount()})
                                                                    <span style={{ fontSize: 12, color: '#999', fontWeight: 'normal', marginLeft: 10 }}>
                                                                        <Icon className="ti ti-hand-drag" /> Drag to reorder
                                                                    </span>
                                                                </label>
                                                                {getSelectedPartsCount() === 0 ? (
                                                                    <div className="alert alert-info">
                                                                        <Icon className="ti ti-info-alt" /> No parts added yet. Use Add Material, Add Quiz or Add Video Content below.
                                                                    </div>
                                                                ) : (
                                                                    <div className="list-group" style={{ position: 'relative' }}>
                                                                        {getPartsArray(editingChapterData.partsIncluded).map((part, idx) => (
                                                                            <div
                                                                                key={part._key}
                                                                                className={`list-group-item drag-item${draggedIndex === idx ? ' dragging' : ''}${dragOverIndex === idx && draggedIndex !== idx ? ' drag-over' : ''}`}
                                                                                draggable
                                                                                data-index={idx}
                                                                                onDragStart={e => handleDragStart(e, idx)}
                                                                                onDragEnter={e => handleDragEnter(e, idx)}
                                                                                onDragLeave={handleDragLeave}
                                                                                onDragOver={e => handleDragOver(e, idx)}
                                                                                onDrop={e => handleDrop(e, idx)}
                                                                                onDragEnd={handleDragEnd}
                                                                                onClick={() => openPart(part)}
                                                                                title={part.type === 'VIDEO' ? 'Video details' : part.type === 'QUIZ' ? 'Open quiz in a new tab' : part.type === 'RECAP' ? 'Open recap test in a new tab' : part.type === 'MATERIAL' ? 'Open the file in a new tab' : undefined}
                                                                                style={{ transition: 'all 0.3s ease', position: 'relative', cursor: 'pointer' }}
                                                                            >
                                                                                <div className="row">
                                                                                    <div className="col-md-1">
                                                                                        <div className="part-number-badge-large">{idx + 1}</div>
                                                                                    </div>
                                                                                    <div className="col-md-1">
                                                                                        <div className="part-type-icon">
                                                                                            <Icon className={`ti ${partIcon(part)}`} style={{ fontSize: 24 }} />
                                                                                        </div>
                                                                                    </div>
                                                                                    <div className="col-md-5">
                                                                                        <div><strong>{getPartTitle(part)}</strong></div>
                                                                                        <div className="text-muted" style={{ fontSize: 12 }}>
                                                                                            <span className={`badge badge-${part.type === 'VIDEO' ? 'primary' : part.type === 'MATERIAL' ? 'info' : 'secondary'}`}>{partLabel(part)}</span>
                                                                                            {part.type === 'RECAP' && part.duration > 0 && (
                                                                                                <span style={{ marginLeft: 10 }}><Icon className="ti ti-time" /> {formatTimer(part.duration)}</span>
                                                                                            )}
                                                                                            {part.type === 'VIDEO' && part.duration > 0 && (
                                                                                                <span style={{ marginLeft: 10 }}><Icon className="ti ti-time" /> {formatDuration(part.duration)}</span>
                                                                                            )}
                                                                                        </div>
                                                                                    </div>
                                                                                    <div className="col-md-3 text-muted" style={{ fontSize: 12 }}>
                                                                                        {part.file ? 'Not uploaded yet. It is stored when you save.' : part.libraryId || part.ref}
                                                                                    </div>
                                                                                    <div className="col-md-2 text-right">
                                                                                        <button
                                                                                            className="btn btn-xs btn-danger"
                                                                                            onClick={e => { e.stopPropagation(); removePartFromChapter(part._key); }}
                                                                                            disabled={savingParts}
                                                                                        >
                                                                                            <Icon className="ti ti-trash" /> Remove
                                                                                        </button>
                                                                                    </div>
                                                                                </div>
                                                                            </div>
                                                                        ))}
                                                                    </div>
                                                                )}
                                                            </div>

                                                            {/* Add more parts: Material / Quiz / Video Content */}
                                                            <div className="cm-add-parts">
                                                                <input ref={materialInputRef} type="file" accept={MATERIAL_ACCEPT} style={{ display: 'none' }} onChange={addMaterialFile} />
                                                                <button type="button" className="cm-btn cm-btn-outline" disabled={savingParts} title="Add a PDF or image (up to 25 MB) as a chapter material. It is uploaded when you save the chapter." onClick={() => materialInputRef.current && materialInputRef.current.click()}>
                                                                    <Icon className="ti ti-file" /> Add Material
                                                                </button>
                                                                <button type="button" className="cm-btn cm-btn-outline" onClick={openLinkQuizModal}>
                                                                    <Icon className="ti ti-clipboard" /> Add Quiz
                                                                </button>
                                                                <button type="button" className="cm-btn cm-btn-outline" onClick={openVideoLibraryModal}>
                                                                    <Icon className="ti ti-video-camera" /> Add Video Content
                                                                </button>
                                                            </div>
                                                        </div>
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* ========================= MODALS ========================= */}

            {/* Course Bundle Creation Modal */}
            {showBundleModal && (
                <div className="legacy-modal-backdrop active" onClick={requestCloseBundleModal}>
                    <div className="legacy-modal-dialog form-modal" role="dialog" aria-modal="true" onClick={e => e.stopPropagation()}>
                        <div className="legacy-modal-header">
                            <h3>Create New Course Bundle</h3>
                            <button type="button" className="legacy-modal-close" aria-label="Close" onClick={requestCloseBundleModal} disabled={creatingBundle}>
                                <Icon className="ti ti-close" />
                            </button>
                        </div>
                        <form className="batch-modal-form form-modal" onSubmit={e => { e.preventDefault(); saveCourseBundle(); }}>
                            <div className="legacy-modal-body">
                                <div className="asset-form-section">
                                    <div className="asset-form-section-title"><Icon className="ti ti-book-open" /> Bundle Details</div>
                                    <div className="asset-form-grid">
                                        <label className="field-cell full-span">
                                            <div className="float-field">
                                                <input
                                                    type="text"
                                                    className="float-control"
                                                    placeholder=" "
                                                    value={newBundle.title}
                                                    onChange={e => setNewBundle({ ...newBundle, title: e.target.value })}
                                                />
                                                <span className="float-label">Bundle Title <span className="req">*</span></span>
                                            </div>
                                            <span className="field-hint">Enter a descriptive title for your course bundle</span>
                                        </label>
                                        <label className="field-cell">
                                            <div className="float-field">
                                                <input
                                                    type="text"
                                                    className="float-control"
                                                    placeholder=" "
                                                    value={newBundle.bundleCode}
                                                    aria-invalid={bundleCodeError ? true : undefined}
                                                    onChange={e => { setNewBundle({ ...newBundle, bundleCode: e.target.value }); setBundleCodeError(''); }}
                                                />
                                                <span className="float-label">Bundle Code <span className="req">*</span></span>
                                            </div>
                                            {bundleCodeError
                                                ? <span className="field-error" role="alert">{bundleCodeError}</span>
                                                : <span className="field-hint">The catalog course code this bundle is sold under. A code can sell only one course.</span>}
                                        </label>
                                        {/* div, not label: a label would forward clicks on menu rows to the trigger. */}
                                        <div className="field-cell">
                                            <div className="float-field float-always">
                                                <SelectDropdown
                                                    value={newBundle.syllabusId}
                                                    onChange={id => setNewBundle({ ...newBundle, syllabusId: id })}
                                                    options={syllabi.map(syl => ({ value: String(syl.id), label: syl.code ? `${syl.name} (${syl.code})` : syl.name }))}
                                                    placeholder={syllabiState === 'loading' ? 'Loading syllabuses…' : 'Select a syllabus'}
                                                    searchPlaceholder="Search syllabi..."
                                                    ariaLabel="Select Syllabus"
                                                    buttonClassName="float-control"
                                                    panelZIndex={10050}
                                                    footerAction={{
                                                        label: 'Add Syllabus',
                                                        icon: 'ti-plus',
                                                        onClick: () => { setShowBundleModal(false); navigate('/syllabus'); },
                                                    }}
                                                />
                                                <span className="float-label">Select Syllabus <span className="req">*</span></span>
                                            </div>
                                            {syllabiState === 'error' ? (
                                                <span className="field-hint" role="alert">
                                                    {syllabiError}{' '}
                                                    <button type="button" className="name-link" onClick={loadSyllabi}>Retry</button>
                                                </span>
                                            ) : (
                                                <span className="field-hint">Select a syllabus to initialize modules and chapters.</span>
                                            )}
                                        </div>
                                    </div>

                                    {newBundle.syllabusId && (
                                        <div className="cmb-info-note">
                                            <Icon className="ti ti-info-alt" />
                                            <div>
                                                <strong>Syllabus Selected:</strong> {syllabi.find(s => String(s.id) === String(newBundle.syllabusId))?.name}
                                                <div className="cmb-info-sub">Every chapter starts switched off; switch chapters on from the module's chapter list.</div>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            </div>
                            <div className="legacy-modal-footer">
                                <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setShowBundleModal(false)} disabled={creatingBundle}>Cancel</button>
                                <button type="submit" className="legacy-btn legacy-btn-success" disabled={creatingBundle || !newBundle.title.trim() || !newBundle.bundleCode.trim() || !newBundle.syllabusId}>
                                    {creatingBundle ? 'Creating…' : 'Create Course Bundle'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Rename Course Bundle Modal */}
            {renameDraft && selectedCourseBundle && (
                <div className="legacy-modal-backdrop active" onClick={requestCloseRenameModal}>
                    <div className="legacy-modal-dialog form-modal" role="dialog" aria-modal="true" aria-label="Rename course" onClick={e => e.stopPropagation()}>
                        <div className="legacy-modal-header">
                            <h3>Rename Course</h3>
                            <button type="button" className="legacy-modal-close" aria-label="Close" onClick={requestCloseRenameModal} disabled={renamingBundle}>
                                <Icon className="ti ti-close" />
                            </button>
                        </div>
                        <form className="batch-modal-form form-modal" onSubmit={e => { e.preventDefault(); saveRename(); }}>
                            <div className="legacy-modal-body">
                                <div className="asset-form-grid">
                                    <label className="field-cell full-span">
                                        <div className="float-field">
                                            <input
                                                type="text"
                                                className="float-control"
                                                placeholder=" "
                                                autoFocus
                                                maxLength={240}
                                                value={renameDraft.title}
                                                aria-invalid={renameError ? true : undefined}
                                                onChange={e => { setRenameDraft({ title: e.target.value }); setRenameError(''); }}
                                            />
                                            <span className="float-label">Course Title <span className="req">*</span></span>
                                        </div>
                                        {renameError
                                            ? <span className="field-error" role="alert">{renameError}</span>
                                            : <span className="field-hint">Only the title changes. The course code{selectedCourseBundle.bundleCode ? ` (${selectedCourseBundle.bundleCode})` : ''} and the catalog item that sells it stay as they are.</span>}
                                    </label>
                                </div>
                            </div>
                            <div className="legacy-modal-footer">
                                <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setRenameDraft(null)} disabled={renamingBundle}>Cancel</button>
                                <button type="submit" className="legacy-btn legacy-btn-success" disabled={renamingBundle || !renameDraft.title.trim()}>
                                    {renamingBundle ? 'Saving…' : 'Save'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Teacher Profile Modal */}
            {showTeacherModal && selectedTeacherProfile && (
                <div className="legacy-modal-backdrop active" onClick={() => setShowTeacherModal(false)}>
                    <div className="legacy-modal-dialog form-modal" role="dialog" aria-modal="true" onClick={e => e.stopPropagation()}>
                        <div className="legacy-modal-header">
                            <h3>Instructor Profile</h3>
                            <button type="button" className="legacy-modal-close" onClick={() => setShowTeacherModal(false)}>
                                <Icon className="ti ti-close" />
                            </button>
                        </div>
                        <div className="legacy-modal-body">
                            <div className="cm-profile">
                                <div className="cm-profile-side">
                                    <Avatar
                                        src={selectedTeacherProfile.photo}
                                        name={selectedTeacherProfile.name}
                                        style={{ width: 120, height: 120, borderRadius: '50%', objectFit: 'cover', border: '4px solid #006073' }}
                                        placeholderStyle={{ width: 120, height: 120, borderRadius: '50%', objectFit: 'cover', border: '4px solid #006073', background: 'linear-gradient(135deg, #006073 0%, #004d5c 100%)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'white', fontSize: 40, fontWeight: 700 }}
                                    />

                                </div>
                                <div className="cm-profile-main">
                                    <h4 className="cm-profile-name">{selectedTeacherProfile.name}</h4>
                                    {selectedTeacherProfile.brief && <p className="cm-profile-brief">{selectedTeacherProfile.brief}</p>}
                                    <div className="cm-profile-row">
                                        <strong><Icon className="ti ti-bookmark" /> Specialization</strong>
                                        <p>{selectedTeacherProfile.expertSubject || '—'}</p>
                                    </div>
                                    <div className="cm-profile-row">
                                        <strong><Icon className="ti ti-briefcase" /> Experience</strong>
                                        <p>{selectedTeacherProfile.experienceYears != null ? `${selectedTeacherProfile.experienceYears} years` : '—'}</p>
                                    </div>
                                    {formatQualifications(selectedTeacherProfile.qualifications) && (
                                        <div className="cm-profile-row">
                                            <strong><Icon className="ti ti-medall" /> Education</strong>
                                            <p>{formatQualifications(selectedTeacherProfile.qualifications)}</p>
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>
                        <div className="legacy-modal-footer">
                            <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setShowTeacherModal(false)}>Close</button>
                            <button type="button" className="legacy-btn legacy-btn-success" onClick={openChangeInstructorModal}>Change Instructor</button>
                        </div>
                    </div>
                </div>
            )}

            {/* Change Instructor Modal */}
            {showChangeInstructorModal && (
                <div className="legacy-modal-backdrop active" onClick={() => setShowChangeInstructorModal(false)}>
                    <div className="legacy-modal-dialog legacy-large form-modal" role="dialog" aria-modal="true" onClick={e => e.stopPropagation()}>
                        <div className="legacy-modal-header">
                            <h3>Change Instructor</h3>
                            <button type="button" className="legacy-modal-close" onClick={() => setShowChangeInstructorModal(false)}>
                                <Icon className="ti ti-close" />
                            </button>
                        </div>
                        <div className="legacy-modal-body">
                            <div className="asset-form-section">
                                <div className="asset-form-section-title"><Icon className="ti ti-user" /> Select Instructor</div>
                                {currentChapterForTeacherChange && (
                                    <div className="cmb-info-note">
                                        <Icon className="ti ti-info-alt" />
                                        <div>Reassigning instructor for <strong>{currentChapterForTeacherChange.title}</strong></div>
                                    </div>
                                )}
                                <div className="data-table-page" style={{ padding: 0, marginTop: 16 }}>
                                    <div className="search-wrapper" style={{ marginBottom: 16 }}>
                                        <Icon className="ti ti-search" />
                                        <input
                                            type="text"
                                            className="search-input"
                                            placeholder="Search instructors by name or subject..."
                                            value={instructorSearchQuery}
                                            onChange={e => setInstructorSearchQuery(e.target.value)}
                                        />
                                    </div>
                                    <div className="cm-instructor-list">
                                        {instructorsState === 'loading' && (
                                            <div className="cm-empty"><p>Loading instructors…</p></div>
                                        )}
                                        {instructorsState === 'error' && (
                                            <div className="cm-empty" role="alert">
                                                <Icon className="ti ti-alert" />
                                                <p>{instructorsError}</p>
                                                <button type="button" className="legacy-btn legacy-btn-default" onClick={loadInstructors}>
                                                    <Icon className="ti ti-reload" /> Retry
                                                </button>
                                            </div>
                                        )}
                                        {instructorsState === 'ready' && filteredInstructors.map(instructor => (
                                            <div
                                                key={instructor.id}
                                                className={`cm-instructor-card${selectedNewInstructor && selectedNewInstructor.id === instructor.id ? ' is-selected' : ''}`}
                                                onClick={() => setSelectedNewInstructor(instructor)}
                                            >
                                                <Avatar
                                                    src={instructor.photo}
                                                    name={instructor.name}
                                                    style={{ width: 54, height: 54, borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }}
                                                    placeholderStyle={{ width: 54, height: 54, borderRadius: '50%', flexShrink: 0, background: 'linear-gradient(135deg, #006073 0%, #004d5c 100%)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'white', fontSize: 18, fontWeight: 700 }}
                                                />
                                                <div style={{ flex: 1 }}>
                                                    <div className="cm-instructor-name">
                                                        {instructor.name}
                                                        {selectedNewInstructor && selectedNewInstructor.id === instructor.id && (
                                                            <Icon className="ti ti-check-box cm-instructor-check" />
                                                        )}
                                                    </div>
                                                    <div className="cm-instructor-brief">{instructor.brief}</div>
                                                    <div className="cm-instructor-meta">
                                                        <span><Icon className="ti ti-bookmark-alt" /> <strong>Subject:</strong> {instructor.expertSubject || '—'}</span>
                                                        <span><Icon className="ti ti-briefcase" /> <strong>Experience:</strong> {instructor.experienceYears != null ? `${instructor.experienceYears} years` : '—'}</span>
                                                    </div>
                                                </div>
                                            </div>
                                        ))}
                                        {instructorsState === 'ready' && filteredInstructors.length === 0 && (
                                            <div className="cm-empty">
                                                <Icon className="ti ti-search" />
                                                <p>{availableInstructors.length === 0 ? 'No instructors yet.' : 'No instructors found matching your search.'}</p>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </div>
                        </div>
                        <div className="legacy-modal-footer">
                            <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setShowChangeInstructorModal(false)}>Cancel</button>
                            <button type="button" className="legacy-btn legacy-btn-success" onClick={confirmInstructorChange} disabled={!selectedNewInstructor || assigningInstructor}>{assigningInstructor ? 'Assigning…' : 'Assign Instructor'}</button>
                        </div>
                    </div>
                </div>
            )}

            {/* Video Modal */}
            {showVideoModal && selectedVideo && (
                <div className="legacy-modal-backdrop active" onClick={() => setShowVideoModal(false)}>
                    <div className="legacy-modal-dialog legacy-large form-modal" role="dialog" aria-modal="true" onClick={e => e.stopPropagation()}>
                        <div className="legacy-modal-header">
                            <h3>{selectedVideo.title}</h3>
                            <button type="button" className="legacy-modal-close" onClick={() => setShowVideoModal(false)}>
                                <Icon className="ti ti-close" />
                            </button>
                        </div>
                        <div className="legacy-modal-body">
                            <div className="cm-video-layout">
                                <div className="cm-video-frame">
                                    <VideoPreview reference={selectedVideo.reference} title={selectedVideo.title} />
                                </div>
                                <div className="cm-video-side">
                                    <div className="asset-form-section-title"><Icon className="ti ti-info-circle" /> Part Details</div>
                                    <ul className="cm-detail-list">
                                        <li><strong>Part</strong> <span>{selectedVideo.partNumber}</span></li>
                                        <li><strong>Chapter</strong> <span>{selectedVideo.chapterTitle}</span></li>
                                        <li><strong>Module</strong> <span>{selectedVideo.moduleTitle || '—'}</span></li>
                                        <li><strong>Type</strong> <span>{selectedVideo.type}</span></li>
                                    </ul>
                                </div>
                            </div>
                        </div>
                        <div className="legacy-modal-footer">
                            <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setShowVideoModal(false)}>Close</button>
                        </div>
                    </div>
                </div>
            )}

            {/* Add Video Content Modal — search + video tiles */}
            {showVideoLibraryModal && (
                <div className="legacy-modal-backdrop active is-drawer drawer-xl" onClick={() => setShowVideoLibraryModal(false)}>
                    <div className="legacy-modal-dialog legacy-large form-modal cm-video-library-modal" role="dialog" aria-modal="true" aria-labelledby="cm-video-library-title" onClick={e => e.stopPropagation()}>
                        <div className="legacy-modal-header">
                            <h3 id="cm-video-library-title">Add Video Content</h3>
                            <button type="button" className="legacy-modal-close" onClick={() => setShowVideoLibraryModal(false)}>
                                <Icon className="ti ti-close" />
                            </button>
                        </div>
                        <div className="legacy-modal-body">
                            <div className="asset-form-section">
                                <div className="cm-video-library">
                            <div className="cm-vlib-toolbar">
                                {/* Search icon turns into a clear (X) button once there is text. */}
                                <div className={`cm-search${contentLibrarySearch ? ' has-value' : ''}`}>
                                    {contentLibrarySearch ? (
                                        <button
                                            type="button"
                                            className="cm-search-clear"
                                            aria-label="Clear search"
                                            title="Clear search"
                                            onClick={() => { setContentLibrarySearch(''); if (videoSearchRef.current) videoSearchRef.current.focus(); }}
                                        >
                                            <Icon className="ti ti-close" />
                                        </button>
                                    ) : (
                                        <span className="cm-search-icon" aria-hidden="true"><Icon className="ti ti-search" /></span>
                                    )}
                                    <input
                                        ref={videoSearchRef}
                                        type="text"
                                        aria-label="Search videos"
                                        placeholder="Search videos by title or video ID..."
                                        value={contentLibrarySearch}
                                        onChange={e => setContentLibrarySearch(e.target.value)}
                                        onKeyDown={e => { if (e.key === 'Escape' && contentLibrarySearch) { e.stopPropagation(); setContentLibrarySearch(''); } }}
                                    />
                                </div>
                                <span className="cm-vlib-count">
                                    {libraryState === 'ready'
                                        ? (libraryTotal > libraryVideos.length
                                            ? `Showing the first ${libraryVideos.length} of ${libraryTotal} videos. Search to narrow down.`
                                            : `Showing ${libraryVideos.length} video${libraryVideos.length === 1 ? '' : 's'}`)
                                        : libraryState === 'loading' ? 'Loading videos…' : ''}
                                </span>
                            </div>

                            <div className="cm-vtile-grid">
                                {libraryState === 'ready' && libraryVideos.map(part => {
                                    const added = isPartSelected(part);
                                    return (
                                        <div key={part.ref} className={`cm-vtile${added ? ' is-added' : ''}`}>
                                            <button
                                                type="button"
                                                className="cm-vtile-media"
                                                onClick={e => showVideoPreview(part, e)}
                                                aria-label={`Preview ${part.title}`}
                                            >
                                                <VideoThumb part={part} />
                                                <span className="cm-vtile-play" aria-hidden="true"><Icon className="ti ti-control-play" /></span>
                                                <span className="cm-vtile-overlay">
                                                    <span className="cm-vtile-title" title={part.title}>{part.title}</span>
                                                    <span className="cm-vtile-duration">{formatDuration(part.duration)}</span>
                                                </span>
                                            </button>
                                            <button
                                                type="button"
                                                className="cm-vtile-add"
                                                onClick={e => { e.stopPropagation(); togglePartSelection(part); }}
                                                aria-pressed={added}
                                                aria-label={added ? `Remove ${part.title} from this chapter` : `Add ${part.title} to this chapter`}
                                                title={added ? 'Added. Click to remove' : 'Add to chapter'}
                                            >
                                                <Icon className={`ti ${added ? 'ti-check' : 'ti-plus'}`} />
                                            </button>
                                        </div>
                                    );
                                })}
                            </div>

                            {libraryState === 'error' && (
                                <div role="alert" style={{ textAlign: 'center', padding: 40, background: '#f8f9fa', borderRadius: 8 }}>
                                    <Icon className="ti ti-alert" style={{ fontSize: 48, color: '#dee2e6' }} />
                                    <p className="text-muted" style={{ marginTop: 15 }}>{libraryError}</p>
                                    <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setLibraryReload(n => n + 1)}>
                                        <Icon className="ti ti-reload" /> Retry
                                    </button>
                                </div>
                            )}
                            {libraryState === 'ready' && libraryVideos.length === 0 && (
                                <div style={{ textAlign: 'center', padding: 40, background: '#f8f9fa', borderRadius: 8 }}>
                                    <Icon className="ti ti-video-camera" style={{ fontSize: 48, color: '#dee2e6' }} />
                                    <p className="text-muted" style={{ marginTop: 15 }}>{contentLibrarySearch ? 'No videos found matching your search.' : 'The video library is empty.'}</p>
                                </div>
                            )}
                                </div>
                            </div>
                        </div>
                        <div className="legacy-modal-footer">
                            <span className="cm-video-library-count">
                                <Icon className="ti ti-check-box" /> {getSelectedPartsCount()} part{getSelectedPartsCount() === 1 ? '' : 's'} in this chapter
                            </span>
                            <button type="button" className="legacy-btn legacy-btn-primary" onClick={() => setShowVideoLibraryModal(false)}>Done</button>
                        </div>
                    </div>
                </div>
            )}

            {/* Video Preview Modal */}
            {showVideoPreviewModal && videoPreviewPart && (
                <div className="legacy-modal-backdrop active" onClick={() => setShowVideoPreviewModal(false)}>
                    <div className="legacy-modal-dialog legacy-large form-modal" role="dialog" aria-modal="true" onClick={e => e.stopPropagation()}>
                        <div className="legacy-modal-header">
                            <h3>{videoPreviewPart.title}</h3>
                            <button type="button" className="legacy-modal-close" onClick={() => setShowVideoPreviewModal(false)}>
                                <Icon className="ti ti-close" />
                            </button>
                        </div>
                        <div className="legacy-modal-body">
                            <div className="cm-video-embed">
                                <VideoPreview fill sourceKey={videoPreviewPart.guid} videoId={videoPreviewPart.ref} title={videoPreviewPart.title} />
                            </div>
                            <div className="cm-video-meta">
                                <span><Icon className="ti ti-time" /> {formatDuration(videoPreviewPart.duration)}</span>
                                <span><Icon className="ti ti-bookmark" /> {videoPreviewPart.libraryId || videoPreviewPart.ref}</span>
                            </div>
                        </div>
                        <div className="legacy-modal-footer">
                            <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setShowVideoPreviewModal(false)}>Hide</button>
                            <button
                                type="button"
                                className={`legacy-btn ${isPartSelected(videoPreviewPart) ? 'legacy-btn-danger' : 'legacy-btn-success'}`}
                                onClick={() => togglePartSelection(videoPreviewPart)}
                            >
                                {isPartSelected(videoPreviewPart) ? 'Remove from Parts' : 'Add to Parts'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Link Quiz Modal — standard modal + table */}
            {showLinkQuizModal && (
                <div className="legacy-modal-backdrop active is-drawer drawer-wide" onClick={() => setShowLinkQuizModal(false)}>
                    <div className="legacy-modal-dialog legacy-large form-modal" role="dialog" aria-modal="true" onClick={e => e.stopPropagation()}>
                        <div className="legacy-modal-header">
                            <h3>Link Quiz to Chapter</h3>
                            <button type="button" className="legacy-modal-close" onClick={() => setShowLinkQuizModal(false)}>
                                <Icon className="ti ti-close" />
                            </button>
                        </div>
                        <div className="legacy-modal-body">
                            <div className="asset-form-section">
                                <div className="data-table-page" style={{ padding: 0 }}>
                                    <div className="cm-link-kind" role="radiogroup" aria-label="What to link">
                                        {[['quiz', 'Practice Quizzes'], ['recap', 'Recap Tests']].map(([kind, label]) => (
                                            <button
                                                key={kind}
                                                type="button"
                                                role="radio"
                                                aria-checked={linkQuizKind === kind}
                                                className={`cm-link-kind-option${linkQuizKind === kind ? ' is-on' : ''}`}
                                                onClick={() => switchLinkQuizKind(kind)}
                                            >
                                                {label}
                                            </button>
                                        ))}
                                    </div>
                                    {/* Same search field as Add Video Content: icon turns into a clear (X) button. */}
                                    <div className={`cm-search${quizSearchQuery ? ' has-value' : ''}`} style={{ marginBottom: 16 }}>
                                        {quizSearchQuery ? (
                                            <button
                                                type="button"
                                                className="cm-search-clear"
                                                aria-label="Clear search"
                                                title="Clear search"
                                                onClick={() => { setQuizSearchQuery(''); if (quizSearchRef.current) quizSearchRef.current.focus(); }}
                                            >
                                                <Icon className="ti ti-close" />
                                            </button>
                                        ) : (
                                            <span className="cm-search-icon" aria-hidden="true"><Icon className="ti ti-search" /></span>
                                        )}
                                        <input
                                            ref={quizSearchRef}
                                            type="text"
                                            aria-label={linkQuizKind === 'recap' ? 'Search recap tests' : 'Search quizzes'}
                                            placeholder={linkQuizKind === 'recap' ? 'Search recap tests by title, brief or code...' : 'Search quizzes by title, description or ID...'}
                                            value={quizSearchQuery}
                                            onChange={e => setQuizSearchQuery(e.target.value)}
                                            onKeyDown={e => { if (e.key === 'Escape' && quizSearchQuery) { e.stopPropagation(); setQuizSearchQuery(''); } }}
                                        />
                                    </div>
                                    <div className="students-table-container">
                                        <table className="students-table">
                                            <thead>
                                                <tr>
                                                    <th style={{ width: 56 }}></th>
                                                    <th>{linkQuizKind === 'recap' ? 'Recap Test' : 'Quiz Title'}</th>
                                                    <th className="cm-center">Questions</th>
                                                    <th className="cm-center">Max Marks</th>
                                                    <th className="cm-center">Duration</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {quizzesState === 'ready' && quizzes.map(quiz => {
                                                    const picked = !!selectedQuizForLink && selectedQuizForLink.id === quiz.id;
                                                    const linked = isPartSelected({ type: quiz.recap ? 'RECAP' : 'QUIZ', ref: quiz.displayKey });
                                                    const usable = !!quiz.displayKey && !linked;
                                                    return (
                                                        <tr
                                                            key={quiz.id}
                                                            style={{ cursor: usable ? 'pointer' : 'not-allowed', opacity: usable ? 1 : 0.55 }}
                                                            title={linked ? 'Already in this chapter' : !quiz.displayKey ? 'This quiz has no key to link by' : undefined}
                                                            onClick={() => { if (usable) setSelectedQuizForLink(quiz); }}
                                                        >
                                                            <td>
                                                                <input type="radio" name="cm-link-quiz" checked={picked} disabled={!usable} onChange={() => setSelectedQuizForLink(quiz)} aria-label={`Select ${quiz.title || 'quiz'}`} />
                                                            </td>
                                                            <td>
                                                                {quiz.title || '—'}
                                                                {quiz.recap ? <div className="text-muted" style={{ fontSize: 12, letterSpacing: '0.06em' }}>{quiz.displayKey}</div> : null}
                                                            </td>
                                                            <td className="cm-center">{quiz.totalQuestions ?? '—'}</td>
                                                            <td className="cm-center">{quiz.calculatedTotalMarks ?? '—'}</td>
                                                            <td className="cm-center">{quiz.recap ? (quiz.timed ? formatTimer(quiz.durationSeconds) : 'Not timed') : quiz.duration != null ? `${quiz.duration} min` : '—'}</td>
                                                        </tr>
                                                    );
                                                })}
                                                {quizzesState !== 'ready' || quizzes.length === 0 ? (
                                                    <tr>
                                                        <td colSpan={5}>
                                                            <div className="cm-empty" role={quizzesState === 'error' ? 'alert' : undefined}>
                                                                <Icon className={`ti ${quizzesState === 'error' ? 'ti-alert' : 'ti-clipboard'}`} />
                                                                {quizzesState === 'error' ? (
                                                                    <>
                                                                        <p>{quizzesError}</p>
                                                                        <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setQuizzesReload(n => n + 1)}>
                                                                            <Icon className="ti ti-reload" /> Retry
                                                                        </button>
                                                                    </>
                                                                ) : quizzesState === 'ready' ? (
                                                                    <p>{linkQuizKind === 'recap'
                                                                        ? (quizSearchQuery ? 'No recap tests match your search.' : 'No recap tests yet. Create them on the Recap Tests page.')
                                                                        : (quizSearchQuery ? 'No quizzes match your search.' : 'No quizzes yet. Create quizzes in the Practice Quizzes section.')}</p>
                                                                ) : (
                                                                    <p>{linkQuizKind === 'recap' ? 'Loading recap tests…' : 'Loading quizzes…'}</p>
                                                                )}
                                                            </div>
                                                        </td>
                                                    </tr>
                                                ) : null}
                                            </tbody>
                                        </table>
                                    </div>
                                </div>
                            </div>
                        </div>
                        <div className="legacy-modal-footer">
                            <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setShowLinkQuizModal(false)}>Cancel</button>
                            <button type="button" className="legacy-btn legacy-btn-success" onClick={linkQuizToChapter} disabled={!selectedQuizForLink}>{linkQuizKind === 'recap' ? 'Link Recap Test' : 'Link Quiz'}</button>
                        </div>
                    </div>
                </div>
            )}

        </div>
    );
}
