import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import './CourseManagementPage.css';
import { courseManagementDemo } from '../data/courseManagementDemo';
import ToastRegion from '../components/ToastRegion';
import Avatar from '../components/Avatar';
import Icon from '../components/Icon';
import SelectDropdown from '../components/SelectDropdown';
import PdfPrepPanel, { usePdfPrep } from '../components/PdfPrepPanel';

const data = courseManagementDemo;

function deepCopy(obj) {
    return JSON.parse(JSON.stringify(obj));
}

// Bunny Stream thumbnails live at https://<cdn-host>/<video-guid>/<thumbnailFileName>,
// the same shape bunny-proxy-server.js returns as `thumbnail`. A part may carry that
// full URL, or just the guid (+ optional file name) when VITE_BUNNY_CDN_HOSTNAME is set.
const BUNNY_CDN_HOSTNAME = import.meta.env?.VITE_BUNNY_CDN_HOSTNAME || '';

function getVideoThumbnail(part) {
    if (part.thumbnail) return part.thumbnail;
    if (part.guid && BUNNY_CDN_HOSTNAME) {
        return `https://${BUNNY_CDN_HOSTNAME}/${part.guid}/${part.thumbnailFileName || 'thumbnail.jpg'}`;
    }
    return '';
}

// Stable tint per video so placeholder tiles are easy to tell apart.
function placeholderHue(id) {
    let h = 0;
    for (let i = 0; i < String(id).length; i += 1) h = (h * 31 + String(id).charCodeAt(i)) % 360;
    return 170 + (h % 60); // teal-to-blue range, on brand
}

// Thumbnail that falls back to the placeholder when the image is missing or fails.
function VideoThumb({ part }) {
    const src = getVideoThumbnail(part);
    const [failed, setFailed] = useState(false);
    if (!src || failed) {
        const hue = placeholderHue(part.libraryId);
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

function generateUUID() {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
        const r = (Math.random() * 16) | 0;
        const v = c === 'x' ? r : (r & 0x3) | 0x8;
        return v.toString(16);
    });
}

export default function CourseManagementPage() {
    // The open view lives in the URL so it can be linked, refreshed and walked with Back/Forward:
    //   ?course=<bundleCode>                        -> modules of that course
    //   ?course=<bundleCode>&module=<key>           -> chapters of that module
    //   ?course=<bundleCode>&module=<key>&chapter=<code> -> parts editor for that chapter
    const [searchParams, setSearchParams] = useSearchParams();
    const navigate = useNavigate();
    const [loading, setLoading] = useState(true);
    const [bundles, setBundles] = useState([]);
    const [availableModules] = useState(data.availableModules);
    const [chapters, setChapters] = useState([]);
    const [videoParts] = useState(data.videoParts);
    const [uniqueSyllabi] = useState(data.uniqueSyllabi);
    const [availableInstructors] = useState(data.availableInstructors);

    const [selectedCourseBundle, setSelectedCourseBundle] = useState(null);
    const [filteredModules, setFilteredModules] = useState([]);
    const [filteredChapters, setFilteredChapters] = useState([]);

    const [selectedModule, setSelectedModule] = useState(null);
    const [activeTab, setActiveTab] = useState('modules');
    const [editingChapterParts, setEditingChapterParts] = useState(false);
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
    const [showAttachMaterialModal, setShowAttachMaterialModal] = useState(false);

    // Modal data
    const [selectedTeacherProfile, setSelectedTeacherProfile] = useState(null);
    const [currentChapterForTeacherChange, setCurrentChapterForTeacherChange] = useState(null);
    const [selectedNewInstructor, setSelectedNewInstructor] = useState(null);
    const [videoPreviewPart, setVideoPreviewPart] = useState(null);
    const [selectedVideo, setSelectedVideo] = useState(null);
    const [selectedQuizForLink, setSelectedQuizForLink] = useState(null);
    const [materialUpload, setMaterialUpload] = useState({ title: '', file: null, fileName: '', brief: '' });
    // Same compress + watermark prep as "Upload a class note" on /class-notes.
    const materialPrep = usePdfPrep({ onError: (title, message) => showToast('error', title, message) });

    // Form state for new bundle
    const [newBundle, setNewBundle] = useState({ title: '', bundleCode: '', syllabusCode: '' });

    // Search queries
    const [courseBundleSearchQuery, setCourseBundleSearchQuery] = useState('');
    const [instructorSearchQuery, setInstructorSearchQuery] = useState('');
    const [contentLibrarySearch, setContentLibrarySearch] = useState('');
    const [quizSearchQuery, setQuizSearchQuery] = useState('');

    const [toasts, setToasts] = useState([]);

    // Load data on mount
    useEffect(() => {
        const timer = setTimeout(() => {
            const loadedBundles = data.courseBundles;
            const loadedChapters = data.chapters;
            // Which bundle, module and chapter to show comes from the URL (see applyCourseParams).
            setBundles(loadedBundles);
            setChapters(loadedChapters);
            setLoading(false);
        }, 700);
        return () => clearTimeout(timer);
    }, []);

    function showToast(type, title, message) {
        const id = Date.now() + Math.random();
        setToasts(prev => [...prev, { id, type, title, message }]);
        setTimeout(() => setToasts(prev => prev.filter(t => t.id !== id)), 5000);
    }

    // ===== Utility functions =====

    function getVideoTitle(libraryId) {
        const part = videoParts.find(p => p.libraryId === libraryId);
        return part ? part.title : libraryId || 'Unknown Part';
    }

    function getPartByLibraryId(libraryId) {
        return videoParts.find(p => p.libraryId === libraryId);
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
        if (!seconds) return '0:00';
        const mins = Math.floor(seconds / 60);
        const secs = seconds % 60;
        return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
    }

    function calculateChapterDuration(chapter) {
        if (!chapter.partsIncluded) return '0m';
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
        if (!chapter || !chapter.partsIncluded) return 'No parts';
        let videoCount = 0, fileCount = 0, testCount = 0;
        for (const key in chapter.partsIncluded) {
            const p = chapter.partsIncluded[key];
            if (p.type === 'VIDEO') videoCount++;
            else if (p.type === 'MATERIAL') fileCount++;
            else if (p.type === 'QUIZ') testCount++;
        }
        const parts = [];
        if (videoCount > 0) parts.push(`${videoCount} Video${videoCount > 1 ? 's' : ''}`);
        if (fileCount > 0) parts.push(`${fileCount} File${fileCount > 1 ? 's' : ''}`);
        if (testCount > 0) parts.push(`${testCount} Test${testCount > 1 ? 's' : ''}`);
        return parts.length > 0 ? parts.join(' | ') : 'No parts';
    }

    function getStarClass(rating, starIndex) {
        if (!rating) return 'fa-star-o';
        if (starIndex < Math.floor(rating)) return 'fa-star';
        if (starIndex === Math.floor(rating) && rating % 1 !== 0) return 'fa-star-half-o';
        return 'fa-star-o';
    }

    function getChapterCountForBundle(bundle) {
        if (!bundle || !bundle.modulesIncluded) return 0;
        return bundle.modulesIncluded.reduce((acc, m) => acc + (m.chapterIds ? m.chapterIds.length : 0), 0);
    }

    function getChaptersForModule(moduleKey, chapList) {
        const source = chapList || filteredChapters;
        return source.filter(ch => ch.moduleCode.toString() === moduleKey.toString());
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
            (b.bundleCode && b.bundleCode.toLowerCase() === v) || String(b.id) === value || b.displayKey === value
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
                if (chapter) next.set('chapter', String(chapter.code ?? chapter.id));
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

    // Make page state match ?course / ?module / ?chapter. Safe to run repeatedly:
    // it only resets what actually changed. Unknown values fall back to the
    // nearest valid view, with a toast, and the URL is corrected in place.
    function applyCourseParams(params) {
        const courseValue = params.get('course');
        const moduleValue = params.get('module');
        const chapterValue = params.get('chapter');

        let bundle = findBundleByParam(courseValue, bundles);
        if (courseValue && !bundle) showToast('error', 'Course not found', `No course matches "${courseValue}".`);
        if (!bundle) bundle = (!courseValue && selectedCourseBundle && bundles.find(b => b.id === selectedCourseBundle.id)) || bundles[0];
        if (!bundle) return;

        const bundleChanged = !selectedCourseBundle || selectedCourseBundle.id !== bundle.id;
        if (bundleChanged) onCourseBundleChangeWithChapters(bundle, chapters);

        const module = moduleValue == null ? null : availableModules.find(m =>
            String(m.moduleKey) === moduleValue && bundle.modulesIncluded.some(bm => bm.moduleKey === m.moduleKey)
        ) || null;
        if (moduleValue != null && !module) showToast('error', 'Module not found', `This course has no module "${moduleValue}".`);

        let chapter = null;
        if (module && chapterValue != null) {
            const inModule = chapters.filter(ch => ch.moduleCode.toString() === module.moduleKey.toString());
            chapter = inModule.find(ch => String(ch.code) === chapterValue)
                || inModule.find(ch => String(ch.id) === chapterValue)
                || null;
            if (!chapter) showToast('error', 'Chapter not found', `Module "${module.title}" has no chapter "${chapterValue}".`);
        }

        const moduleChanged = bundleChanged || !selectedModule || selectedModule.moduleKey !== (module && module.moduleKey);
        if (module && moduleChanged) {
            setSelectedModule(module);
            setExpandedChapters({});
        }

        if (chapter) {
            if (!editingChapterParts || !editingChapterData || editingChapterData.id !== chapter.id) startChapterEdit(chapter);
            else setActiveTab('parts');
        } else if (module) {
            closeChapterEditor();
            setActiveTab('chapters');
        } else {
            // Keep a previously opened module so its Chapters tab stays one click away.
            closeChapterEditor();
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
        setExpandedModules(prev => ({ ...prev, [moduleKey]: !prev[moduleKey] }));
    }

    function toggleChapter(chapterId) {
        setExpandedChapters(prev => ({
            ...Object.fromEntries(Object.keys(prev).map(k => [k, false])),
            [chapterId]: !prev[chapterId],
        }));
    }

    // ===== Chapter parts editing =====

    function editChapter(chapter) {
        goToView({ bundle: selectedCourseBundle, moduleKey: chapter.moduleCode, chapter });
    }

    function cancelChapterPartsEdit() {
        const moduleKey = selectedModule ? selectedModule.moduleKey : editingChapterData && editingChapterData.moduleCode;
        goToView({ bundle: selectedCourseBundle, moduleKey });
    }

    function saveChapterParts() {
        if (!editingChapterData) return;
        const updatedChapters = chapters.map(ch =>
            ch.id === editingChapterData.id
                ? { ...ch, partsIncluded: editingChapterData.partsIncluded, lastUpdatedOn: Math.floor(Date.now() / 1000) }
                : ch
        );
        setChapters(updatedChapters);
        const chaps = updatedChapters.filter(ch =>
            selectedCourseBundle && selectedCourseBundle.modulesIncluded.some(bm => bm.moduleKey === ch.moduleCode.toString())
        );
        setFilteredChapters(chaps);
        showToast('success', 'Saved', 'Chapter parts updated successfully!');
        cancelChapterPartsEdit();
    }

    function hasChapterChanges() {
        if (!editingChapterData || !originalChapterData) return false;
        const curr = editingChapterData.partsIncluded || {};
        const orig = originalChapterData.partsIncluded || {};
        if (Object.keys(curr).length !== Object.keys(orig).length) return true;
        for (const key in curr) {
            if (!orig[key]) return true;
            if (curr[key].libraryId !== orig[key].libraryId || curr[key].type !== orig[key].type || curr[key].skipToNext !== orig[key].skipToNext) return true;
        }
        return false;
    }

    function isPartSelected(libraryId) {
        if (!editingChapterData || !editingChapterData.partsIncluded) return false;
        for (const key in editingChapterData.partsIncluded) {
            if (editingChapterData.partsIncluded[key].libraryId === libraryId) return true;
        }
        return false;
    }

    function getSelectedPartsCount() {
        if (!editingChapterData || !editingChapterData.partsIncluded) return 0;
        return Object.keys(editingChapterData.partsIncluded).length;
    }

    function togglePartSelection(part) {
        if (!editingChapterData) return;
        const parts = { ...editingChapterData.partsIncluded };
        if (isPartSelected(part.libraryId)) {
            for (const key in parts) {
                if (parts[key].libraryId === part.libraryId) delete parts[key];
            }
            // Reindex
            const reindexed = {};
            let idx = 1;
            for (const key of Object.keys(parts).sort((a, b) => parseInt(a) - parseInt(b))) {
                reindexed[idx++] = parts[key];
            }
            setEditingChapterData({ ...editingChapterData, partsIncluded: reindexed });
        } else {
            const nextKey = Object.keys(parts).length + 1;
            parts[nextKey] = { type: part.type, libraryId: part.libraryId, skipToNext: true, duration: part.duration || 0 };
            setEditingChapterData({ ...editingChapterData, partsIncluded: parts });
        }
    }

    function removePartFromChapter(partKey) {
        if (!editingChapterData) return;
        const parts = { ...editingChapterData.partsIncluded };
        delete parts[partKey];
        const reindexed = {};
        let idx = 1;
        for (const key of Object.keys(parts).sort((a, b) => parseInt(a) - parseInt(b))) {
            reindexed[idx++] = parts[key];
        }
        setEditingChapterData({ ...editingChapterData, partsIncluded: reindexed });
    }

    function updateSkipToNext(partKey, value) {
        if (!editingChapterData) return;
        const parts = { ...editingChapterData.partsIncluded };
        parts[partKey] = { ...parts[partKey], skipToNext: value };
        setEditingChapterData({ ...editingChapterData, partsIncluded: parts });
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

    function showTeacherProfile(chapter) {
        if (chapter && chapter.teacher) {
            setSelectedTeacherProfile(chapter.teacher);
            setCurrentChapterForTeacherChange(chapter);
            setShowTeacherModal(true);
        }
    }

    function assignInstructorToChapter(chapter) {
        setCurrentChapterForTeacherChange(chapter);
        setSelectedNewInstructor(null);
        setInstructorSearchQuery('');
        setShowChangeInstructorModal(true);
    }

    function openChangeInstructorModal() {
        setShowTeacherModal(false);
        setSelectedNewInstructor(null);
        setInstructorSearchQuery('');
        setTimeout(() => setShowChangeInstructorModal(true), 50);
    }

    function confirmInstructorChange() {
        if (!selectedNewInstructor || !currentChapterForTeacherChange) return;
        const newTeacher = {
            name: selectedNewInstructor.name,
            photo: selectedNewInstructor.photo || 'assets/img/default_user.png',
            about: selectedNewInstructor.brief,
            specialization: selectedNewInstructor.expertSubject,
            experience: selectedNewInstructor.experience + '+ years',
            education: selectedNewInstructor.qualifications,
            rating: selectedNewInstructor.rating || 4.5,
            studentsCount: 0,
        };
        const chapterId = currentChapterForTeacherChange.id;
        const updatedChapters = chapters.map(ch =>
            ch.id === chapterId ? { ...ch, teacher: newTeacher } : ch
        );
        setChapters(updatedChapters);
        setFilteredChapters(updatedChapters.filter(ch =>
            selectedCourseBundle && selectedCourseBundle.modulesIncluded.some(bm => bm.moduleKey === ch.moduleCode.toString())
        ));
        setShowChangeInstructorModal(false);
        setSelectedNewInstructor(null);
        setCurrentChapterForTeacherChange(null);
        showToast('success', 'Updated', `Instructor changed to ${newTeacher.name}`);
    }

    // ===== Video modal =====

    function openVideoModal(part, chapter, partNumber) {
        setSelectedVideo({
            title: getVideoTitle(part.libraryId),
            libraryId: part.libraryId,
            partNumber,
            chapterTitle: chapter.title,
            moduleCode: chapter.moduleCode,
            type: part.type,
            skipToNext: part.skipToNext,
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

    // ===== Video library modal =====

    function openVideoLibraryModal() {
        setContentLibrarySearch('');
        setShowVideoLibraryModal(true);
    }

    // ===== Link Quiz =====

    function openLinkQuizModal() {
        setSelectedQuizForLink(null);
        setQuizSearchQuery('');
        setShowLinkQuizModal(true);
    }

    function linkQuizToChapter() {
        if (!selectedQuizForLink || !editingChapterData) return;
        const parts = { ...editingChapterData.partsIncluded };
        const nextKey = Object.keys(parts).length + 1;
        parts[nextKey] = {
            type: 'QUIZ',
            libraryId: 'QUIZ_' + selectedQuizForLink.id,
            skipToNext: false,
            duration: 0,
            title: selectedQuizForLink.title,
        };
        setEditingChapterData({ ...editingChapterData, partsIncluded: parts });
        showToast('success', 'Linked', `Quiz "${selectedQuizForLink.title}" linked successfully!`);
        setShowLinkQuizModal(false);
        setSelectedQuizForLink(null);
    }

    // ===== Attach Material =====

    function openAttachMaterialModal() {
        setMaterialUpload({ title: '', file: null, fileName: '', brief: '' });
        materialPrep.reset();
        setShowAttachMaterialModal(true);
    }

    function closeAttachMaterialModal() {
        materialPrep.reset(); // also stops any compression still running
        setShowAttachMaterialModal(false);
    }

    // A PDF was picked: fill the title from its name when the user hasn't typed one.
    function onMaterialPicked(file) {
        setMaterialUpload(prev => ({
            ...prev,
            fileName: file.name,
            title: prev.title || file.name.replace(/\.pdf$/i, ''),
        }));
    }

    function attachMaterialToChapter() {
        const preparedFile = materialPrep.file;
        if (!preparedFile || !materialUpload.title || !editingChapterData) {
            showToast('error', 'Error', 'Please provide title and select a PDF file');
            return;
        }
        const parts = { ...editingChapterData.partsIncluded };
        const materialId = 'MATERIAL_' + Date.now();
        const nextKey = Object.keys(parts).length + 1;
        parts[nextKey] = {
            type: 'MATERIAL',
            libraryId: materialId,
            skipToNext: false,
            duration: 0,
            title: materialUpload.title,
            fileName: preparedFile.name,
            fileSize: preparedFile.size,
            compression: materialPrep.level,
            watermarked: materialPrep.watermark,
            brief: materialUpload.brief || '',
        };
        setEditingChapterData({ ...editingChapterData, partsIncluded: parts });
        showToast('success', 'Attached', `Material "${materialUpload.title}" attached successfully!`);
        closeAttachMaterialModal();
        setMaterialUpload({ title: '', file: null, fileName: '', brief: '' });
    }

    // ===== New Bundle creation =====

    function saveCourseBundle() {
        if (!newBundle.title || !newBundle.bundleCode || !newBundle.syllabusCode) {
            showToast('error', 'Error', 'Please fill in all required fields.');
            return;
        }
        const syllabus = uniqueSyllabi.find(s => s.code === newBundle.syllabusCode);
        if (!syllabus) {
            showToast('error', 'Error', 'Invalid syllabus selected.');
            return;
        }

        // Build modulesIncluded and create chapters
        const newChapters = [...chapters];
        const modulesIncluded = [];
        let chapterIdCounter = Math.max(...chapters.map(c => c.id), 200) + 1;
        const timestamp = Math.floor(Date.now() / 1000);

        syllabus.segments.forEach(segment => {
            segment.modules.forEach(syllabusModule => {
                const moduleKey = syllabusModule.id.toString();
                const chapterIds = [];
                syllabusModule.chapters.forEach(syllabusChapter => {
                    const newChap = {
                        id: chapterIdCounter++,
                        moduleCode: moduleKey,
                        code: syllabusChapter.chapterNumber,
                        title: syllabusChapter.title,
                        label: `${syllabusModule.moduleName} - Chapter ${syllabusChapter.chapterNumber}: ${syllabusChapter.title}`,
                        partsIncluded: {},
                        status: 1,
                        teacher: { name: 'Unassigned', photo: 'assets/img/default_user.png', rating: 0, studentsCount: 0, specialization: 'To be determined', experience: 'N/A' },
                    };
                    newChapters.push(newChap);
                    chapterIds.push(newChap.id);
                });
                modulesIncluded.push({ moduleKey, title: syllabusModule.moduleName, chapterIds, disabledCourseIds: [] });
            });
        });

        const newBundleObj = {
            id: Date.now(),
            displayKey: generateUUID(),
            title: newBundle.title,
            bundleCode: newBundle.bundleCode,
            modulesIncluded,
            active: 1,
        };

        const updatedBundles = [...bundles, newBundleObj];
        setBundles(updatedBundles);
        setChapters(newChapters);
        setShowBundleModal(false);
        setNewBundle({ title: '', bundleCode: '', syllabusCode: '' });
        goToView({ bundle: newBundleObj });
        showToast('success', 'Created', 'Course bundle created successfully! Modules and chapters initialized from syllabus.');
    }

    function onCourseBundleChangeWithChapters(bundle, chapList) {
        setSelectedCourseBundle(bundle);
        setSelectedModule(null);
        setActiveTab('modules');
        setEditingChapterParts(false);
        setEditingChapterData(null);
        setOriginalChapterData(null);
        setExpandedModules({});
        setExpandedChapters({});
        if (bundle) {
            const mods = availableModules.filter(m =>
                bundle.modulesIncluded.some(bm => bm.moduleKey === m.moduleKey)
            );
            const chaps = chapList.filter(ch =>
                bundle.modulesIncluded.some(bm => bm.moduleKey === ch.moduleCode.toString())
            );
            setFilteredModules(mods);
            setFilteredChapters(chaps);
        }
    }

    // ===== Content library filter =====

    function filterContentLibrary(part) {
        if (part.type !== 'VIDEO') return false;
        if (!contentLibrarySearch) return true;
        const s = contentLibrarySearch.toLowerCase();
        return (
            part.title.toLowerCase().includes(s) ||
            part.libraryId.toLowerCase().includes(s)
        );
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

    const visibleVideoParts = videoParts.filter(filterContentLibrary);

    const chaptersForSelectedModule = selectedModule
        ? filteredChapters.filter(ch => ch.moduleCode.toString() === selectedModule.moduleKey.toString())
        : [];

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
        return i.name.toLowerCase().includes(s) || i.expertSubject.toLowerCase().includes(s);
    });

    // Apply the URL to the page once data is loaded, and again on every URL change
    // (tab clicks, Back/Forward, links). Layout effect so the first paint is already right.
    const viewParamsKey = searchParams.toString();
    useLayoutEffect(() => {
        if (loading) return;
        applyCourseParams(searchParams);
    }, [loading, viewParamsKey]); // eslint-disable-line react-hooks/exhaustive-deps

    // ===== Skeleton =====

    if (loading) {
        return (
            <div className="course-management-page-wrapper data-table-page">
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
                                                                {bundle.bundleCode}
                                                                <span aria-hidden="true"> · </span>
                                                                {bundle.modulesIncluded ? bundle.modulesIncluded.length : 0} modules
                                                                <span aria-hidden="true"> · </span>
                                                                {getChapterCountForBundle(bundle)} chapters
                                                                {bundle.active !== 1 && <span className="cm-course-option-inactive">Inactive</span>}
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
                                    <span>{filteredModules.length} {filteredModules.length === 1 ? 'Module' : 'Modules'}</span>
                                    <span className="cm-page-header-dot" aria-hidden="true">&middot;</span>
                                    <span>{filteredChapters.length} {filteredChapters.length === 1 ? 'Chapter' : 'Chapters'}</span>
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
                <button type="button" className="page-action-button" onClick={() => { setNewBundle({ title: '', bundleCode: '', syllabusCode: '' }); setShowBundleModal(true); }}>
                    <Icon className="ti ti-plus" /> New Bundle
                </button>
            </div>

            {/* Main content */}
            {selectedCourseBundle && (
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
                                                                                                    {chapter.teacher && (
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
                                                                                                    )}
                                                                                                </td>
                                                                                                <td>
                                                                                                    <span className={`badge ${chapter.status === 1 ? 'badge-success' : 'badge-warning'}`}>
                                                                                                        {chapter.status === 1 ? 'Active' : 'Inactive'}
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
                                                                                                <span><b>Chapter {chapter.code}</b> | {getPartsCount(chapter.partsIncluded)} parts<Icon className="fa fa-circle separator-dot" aria-hidden="true" />{calculateChapterDuration(chapter)}</span>
                                                                                            </p>
                                                                                        </div>
                                                                                    </div>
                                                                                </div>
                                                                                <div className="col-md-3">
                                                                                    {chapter.teacher && chapter.teacher.name && chapter.teacher.name !== 'Unassigned' ? (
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
                                                                                                <div className="teacher-rating-simple">
                                                                                                    <div className="star-rating">
                                                                                                        {[0, 1, 2, 3, 4].map(i => (
                                                                                                            <Icon key={i} className={`fa ${getStarClass(chapter.teacher.rating, i)}`} />
                                                                                                        ))}
                                                                                                    </div>
                                                                                                    <span className="rating-value">({chapter.teacher.rating})</span>
                                                                                                </div>
                                                                                            </div>
                                                                                        </div>
                                                                                    ) : (
                                                                                        <div
                                                                                            className="teacher-not-mapped"
                                                                                            onClick={e => { e.stopPropagation(); assignInstructorToChapter(chapter); }}
                                                                                            style={{ cursor: 'pointer', padding: '8px 10px', border: '2px dashed #ccc', borderRadius: 6, display: 'flex', alignItems: 'center', gap: 8, background: '#f9f9f9', transition: 'all 0.3s ease' }}
                                                                                        >
                                                                                            <Icon className="ti ti-user" style={{ fontSize: 20, color: '#999' }} />
                                                                                            <div style={{ textAlign: 'left', flex: 1 }}>
                                                                                                <div style={{ color: '#666', fontSize: 12, fontWeight: 500, lineHeight: 1.2 }}>Not Mapped</div>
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
                                                                                {getPartsCount(chapter.partsIncluded) > 0 ? (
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
                                                                                                                <Icon className={`ti ${part.type === 'VIDEO' ? 'ti-video-camera' : part.type === 'MATERIAL' ? 'ti-file' : 'ti-clipboard'}`} style={{ fontSize: 24 }} />
                                                                                                            </div>
                                                                                                        </div>
                                                                                                        <div className="col-md-6">
                                                                                                            <div><strong>{part.title || getVideoTitle(part.libraryId)}</strong></div>
                                                                                                            <div className="text-muted" style={{ fontSize: 12 }}>
                                                                                                                <span className={`badge badge-${part.type === 'VIDEO' ? 'primary' : part.type === 'MATERIAL' ? 'info' : 'secondary'}`}>{part.type}</span>
                                                                                                                {part.type === 'VIDEO' && part.duration > 0 && (
                                                                                                                    <span style={{ marginLeft: 10 }}><Icon className="ti ti-time" /> {formatDuration(part.duration)}</span>
                                                                                                                )}
                                                                                                            </div>
                                                                                                        </div>
                                                                                                        <div className="col-md-4 text-right">
                                                                                                            {part.skipToNext ? (
                                                                                                                <span className="badge badge-success"><Icon className="ti ti-forward" /> Skip to Next Enabled</span>
                                                                                                            ) : (
                                                                                                                <span className="badge badge-secondary"><Icon className="ti ti-control-pause" /> No Auto-Skip</span>
                                                                                                            )}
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
                                                                <button type="button" className="cm-btn cm-btn-ghost" onClick={cancelChapterPartsEdit}>
                                                                    <Icon className="ti ti-close" /> Cancel
                                                                </button>
                                                                <button type="button" className="cm-btn cm-btn-primary" onClick={saveChapterParts} disabled={!hasChapterChanges()}>
                                                                    <Icon className="ti ti-save" /> Save changes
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
                                                                        <Icon className="ti ti-info-alt" /> No parts added yet. Select parts from the "Add More Parts" section below.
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
                                                                                style={{ transition: 'all 0.3s ease', position: 'relative' }}
                                                                            >
                                                                                <div className="row">
                                                                                    <div className="col-md-1">
                                                                                        <div className="part-number-badge-large">{idx + 1}</div>
                                                                                    </div>
                                                                                    <div className="col-md-1">
                                                                                        <div className="part-type-icon">
                                                                                            <Icon className={`ti ${part.type === 'VIDEO' ? 'ti-video-camera' : part.type === 'MATERIAL' ? 'ti-file' : 'ti-clipboard'}`} style={{ fontSize: 24 }} />
                                                                                        </div>
                                                                                    </div>
                                                                                    <div className="col-md-5">
                                                                                        <div><strong>{part.title || getVideoTitle(part.libraryId)}</strong></div>
                                                                                        <div className="text-muted" style={{ fontSize: 12 }}>
                                                                                            <span className={`badge badge-${part.type === 'VIDEO' ? 'primary' : part.type === 'MATERIAL' ? 'info' : 'secondary'}`}>{part.type}</span>
                                                                                            {part.type === 'VIDEO' && part.duration > 0 && (
                                                                                                <span style={{ marginLeft: 10 }}><Icon className="ti ti-time" /> {formatDuration(part.duration)}</span>
                                                                                            )}
                                                                                        </div>
                                                                                    </div>
                                                                                    <div className="col-md-3">
                                                                                        <label className="checkbox-inline">
                                                                                            <input
                                                                                                type="checkbox"
                                                                                                checked={!!part.skipToNext}
                                                                                                onChange={e => updateSkipToNext(part._key, e.target.checked)}
                                                                                            /> Skip to Next
                                                                                        </label>
                                                                                    </div>
                                                                                    <div className="col-md-2 text-right">
                                                                                        <button
                                                                                            className="btn btn-xs btn-danger"
                                                                                            onClick={e => { e.stopPropagation(); removePartFromChapter(part._key); }}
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
                                                                <button type="button" className="cm-btn cm-btn-outline" onClick={openAttachMaterialModal}>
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
                <div className="legacy-modal-backdrop active" onClick={() => setShowBundleModal(false)}>
                    <div className="legacy-modal-dialog form-modal" role="dialog" aria-modal="true" onClick={e => e.stopPropagation()}>
                        <div className="legacy-modal-header">
                            <h3>Create New Course Bundle</h3>
                            <button type="button" className="legacy-modal-close" onClick={() => setShowBundleModal(false)}>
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
                                                    onChange={e => setNewBundle({ ...newBundle, bundleCode: e.target.value })}
                                                />
                                                <span className="float-label">Bundle Code <span className="req">*</span></span>
                                            </div>
                                            <span className="field-hint">Unique identifier for the course bundle</span>
                                        </label>
                                        {/* div, not label: a label would forward clicks on menu rows to the trigger. */}
                                        <div className="field-cell">
                                            <div className="float-field float-always">
                                                <SelectDropdown
                                                    value={newBundle.syllabusCode}
                                                    onChange={code => setNewBundle({ ...newBundle, syllabusCode: code })}
                                                    options={uniqueSyllabi.map(syl => ({ value: syl.code, label: syl.name }))}
                                                    placeholder="Select a syllabus"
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
                                            <span className="field-hint">Select a syllabus to initialize modules and chapters.</span>
                                        </div>
                                    </div>

                                    {newBundle.syllabusCode && (
                                        <div className="cmb-info-note">
                                            <Icon className="ti ti-info-alt" />
                                            <div>
                                                <strong>Syllabus Selected:</strong> {uniqueSyllabi.find(s => s.code === newBundle.syllabusCode)?.name}
                                                <div className="cmb-info-sub">Modules will be organized by segments for easier classification</div>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            </div>
                            <div className="legacy-modal-footer">
                                <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setShowBundleModal(false)}>Cancel</button>
                                <button type="submit" className="legacy-btn legacy-btn-success" disabled={!newBundle.title || !newBundle.bundleCode || !newBundle.syllabusCode}>
                                    Create Course Bundle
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
                                    <div className="cm-profile-rating">
                                        {[0, 1, 2, 3, 4].map(i => (
                                            <Icon key={i} className={`fa ${getStarClass(selectedTeacherProfile.rating, i)}`} />
                                        ))}
                                    </div>
                                    <div className="cm-profile-score">{selectedTeacherProfile.rating}/5.0</div>
                                    <div className="cm-profile-students">{selectedTeacherProfile.studentsCount || 0} Students</div>
                                </div>
                                <div className="cm-profile-main">
                                    <h4 className="cm-profile-name">{selectedTeacherProfile.name}</h4>
                                    <p className="cm-profile-brief">{selectedTeacherProfile.brief || selectedTeacherProfile.about}</p>
                                    <div className="cm-profile-row">
                                        <strong><Icon className="ti ti-bookmark" /> Specialization</strong>
                                        <p>{selectedTeacherProfile.specialization || selectedTeacherProfile.expertSubject}</p>
                                    </div>
                                    <div className="cm-profile-row">
                                        <strong><Icon className="ti ti-briefcase" /> Experience</strong>
                                        <p>{selectedTeacherProfile.experience || 'N/A'}</p>
                                    </div>
                                    {(selectedTeacherProfile.education || selectedTeacherProfile.qualifications) && (
                                        <div className="cm-profile-row">
                                            <strong><Icon className="ti ti-medall" /> Education</strong>
                                            <p>{selectedTeacherProfile.education || selectedTeacherProfile.qualifications}</p>
                                        </div>
                                    )}
                                    {selectedTeacherProfile.about && (
                                        <div className="cm-profile-row">
                                            <strong><Icon className="ti ti-info-alt" /> About</strong>
                                            <p>{selectedTeacherProfile.about}</p>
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
                                            placeholder="Search instructors by name, subject, or expertise..."
                                            value={instructorSearchQuery}
                                            onChange={e => setInstructorSearchQuery(e.target.value)}
                                        />
                                    </div>
                                    <div className="cm-instructor-list">
                                        {filteredInstructors.map(instructor => (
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
                                                        <span><Icon className="ti ti-bookmark-alt" /> <strong>Subject:</strong> {instructor.expertSubject}</span>
                                                        <span><Icon className="ti ti-briefcase" /> <strong>Experience:</strong> {instructor.experience} years</span>
                                                        <span><Icon className="ti ti-star" /> <strong>Rating:</strong> {instructor.rating}/5</span>
                                                    </div>
                                                </div>
                                            </div>
                                        ))}
                                        {filteredInstructors.length === 0 && (
                                            <div className="cm-empty">
                                                <Icon className="ti ti-search" />
                                                <p>No instructors found matching your search.</p>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </div>
                        </div>
                        <div className="legacy-modal-footer">
                            <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setShowChangeInstructorModal(false)}>Cancel</button>
                            <button type="button" className="legacy-btn legacy-btn-success" onClick={confirmInstructorChange} disabled={!selectedNewInstructor}>Assign Instructor</button>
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
                                    <div>
                                        <Icon className="ti ti-video-camera" />
                                        <p>Video Player</p>
                                        <small>Video URL: {selectedVideo.libraryId}</small>
                                    </div>
                                </div>
                                <div className="cm-video-side">
                                    <div className="asset-form-section-title"><Icon className="ti ti-info-circle" /> Video Details</div>
                                    <ul className="cm-detail-list">
                                        <li><strong>Part</strong> <span>{selectedVideo.partNumber}</span></li>
                                        <li><strong>Chapter</strong> <span>{selectedVideo.chapterTitle}</span></li>
                                        <li><strong>Module</strong> <span>{selectedVideo.moduleCode}</span></li>
                                        <li><strong>Type</strong> <span>{selectedVideo.type}</span></li>
                                        <li><strong>Skip to Next</strong> <span className={`cm-status ${selectedVideo.skipToNext ? 'active' : 'inactive'}`}>{selectedVideo.skipToNext ? 'Yes' : 'No'}</span></li>
                                    </ul>
                                    <button type="button" className="legacy-btn legacy-btn-default cm-video-action" onClick={() => showToast('info', '', 'Added to playlist!')}>Add to Playlist</button>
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
                <div className="legacy-modal-backdrop active" onClick={() => setShowVideoLibraryModal(false)}>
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
                                        placeholder="Search videos by title or library ID..."
                                        value={contentLibrarySearch}
                                        onChange={e => setContentLibrarySearch(e.target.value)}
                                        onKeyDown={e => { if (e.key === 'Escape' && contentLibrarySearch) { e.stopPropagation(); setContentLibrarySearch(''); } }}
                                    />
                                </div>
                                <span className="cm-vlib-count">
                                    Showing {visibleVideoParts.length} video{visibleVideoParts.length === 1 ? '' : 's'}
                                </span>
                            </div>

                            <div className="cm-vtile-grid">
                                {visibleVideoParts.map(part => {
                                    const added = isPartSelected(part.libraryId);
                                    return (
                                        <div key={part.libraryId} className={`cm-vtile${added ? ' is-added' : ''}`}>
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

                            {visibleVideoParts.length === 0 && (
                                <div style={{ textAlign: 'center', padding: 40, background: '#f8f9fa', borderRadius: 8 }}>
                                    <Icon className="ti ti-video-camera" style={{ fontSize: 48, color: '#dee2e6' }} />
                                    <p className="text-muted" style={{ marginTop: 15 }}>No videos found matching your search.</p>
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
                                <div className="cm-video-embed-inner">
                                    <div>
                                        <Icon className="ti ti-video-camera" />
                                        <p>Video preview not available in demo</p>
                                    </div>
                                </div>
                            </div>
                            <div className="cm-video-meta">
                                <span><Icon className="ti ti-time" /> {formatDuration(videoPreviewPart.duration)}</span>
                                <span><Icon className="ti ti-bookmark" /> {videoPreviewPart.libraryId}</span>
                            </div>
                        </div>
                        <div className="legacy-modal-footer">
                            <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setShowVideoPreviewModal(false)}>Hide</button>
                            <button
                                type="button"
                                className={`legacy-btn ${isPartSelected(videoPreviewPart.libraryId) ? 'legacy-btn-danger' : 'legacy-btn-success'}`}
                                onClick={() => togglePartSelection(videoPreviewPart)}
                            >
                                {isPartSelected(videoPreviewPart.libraryId) ? 'Remove from Parts' : 'Add to Parts'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Link Quiz Modal — standard modal + table */}
            {showLinkQuizModal && (
                <div className="legacy-modal-backdrop active" onClick={() => setShowLinkQuizModal(false)}>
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
                                            aria-label="Search quizzes"
                                            placeholder="Search quizzes by title or description..."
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
                                                    <th>Quiz Title</th>
                                                    <th className="cm-center">Questions</th>
                                                    <th className="cm-center">Max Marks</th>
                                                    <th className="cm-center">Duration</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                <tr>
                                                    <td colSpan={5}>
                                                        <div className="cm-empty">
                                                            <Icon className="ti ti-clipboard" />
                                                            <p>No published quizzes available. Create quizzes in the Practice Quizzes section.</p>
                                                        </div>
                                                    </td>
                                                </tr>
                                            </tbody>
                                        </table>
                                    </div>
                                </div>
                            </div>
                        </div>
                        <div className="legacy-modal-footer">
                            <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setShowLinkQuizModal(false)}>Cancel</button>
                            <button type="button" className="legacy-btn legacy-btn-success" onClick={linkQuizToChapter} disabled={!selectedQuizForLink}>Link Quiz</button>
                        </div>
                    </div>
                </div>
            )}

            {/* Attach Material Modal — standard modal + form */}
            {showAttachMaterialModal && (
                <div className="legacy-modal-backdrop active" onClick={closeAttachMaterialModal}>
                    <div className="legacy-modal-dialog legacy-large form-modal" role="dialog" aria-modal="true" onClick={e => e.stopPropagation()}>
                        <div className="legacy-modal-header">
                            <h3>Attach Material (PDF)</h3>
                            <button type="button" className="legacy-modal-close" onClick={closeAttachMaterialModal}>
                                <Icon className="ti ti-close" />
                            </button>
                        </div>
                        <form className="batch-modal-form form-modal" onSubmit={e => { e.preventDefault(); attachMaterialToChapter(); }}>
                            <div className="legacy-modal-body">
                                <div className="asset-form-section">
                                    <div className="asset-form-grid">
                                        {/* div, not label: a label would turn clicks in the panel into file-picker opens. */}
                                        <div className="field-cell full-span">
                                            <span className="cm-field-label">PDF File <span className="req">*</span></span>
                                            <PdfPrepPanel
                                                prep={materialPrep}
                                                onPicked={onMaterialPicked}
                                                onPreviewBlocked={() => showToast('error', 'Preview blocked', 'Allow pop-ups for this site to preview the PDF in a new tab.')}
                                            />
                                        </div>
                                        <label className="field-cell full-span">
                                            <div className="float-field">
                                                <input
                                                    type="text"
                                                    className="float-control"
                                                    placeholder=" "
                                                    value={materialUpload.title}
                                                    onChange={e => setMaterialUpload({ ...materialUpload, title: e.target.value })}
                                                />
                                                <span className="float-label">Material Title <span className="req">*</span></span>
                                            </div>
                                            <span className="field-hint">This will be shown to students</span>
                                        </label>
                                        <label className="field-cell full-span">
                                            <div className="float-field float-textarea">
                                                <textarea
                                                    className="float-control"
                                                    placeholder=" "
                                                    value={materialUpload.brief}
                                                    onChange={e => setMaterialUpload({ ...materialUpload, brief: e.target.value })}
                                                />
                                                <span className="float-label">Brief Description</span>
                                            </div>
                                        </label>
                                    </div>

                                </div>
                            </div>
                            <div className="legacy-modal-footer">
                                <button type="button" className="legacy-btn legacy-btn-default" onClick={closeAttachMaterialModal}>Cancel</button>
                                <button type="submit" className="legacy-btn legacy-btn-success" disabled={!materialPrep.file || materialPrep.preparing || !materialUpload.title}>
                                    {materialPrep.preparing ? 'Preparing PDF…' : 'Attach Material'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
}
