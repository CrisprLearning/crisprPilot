import React, { useEffect, useMemo, useRef, useState } from 'react';
import ToastRegion from '../components/ToastRegion';
import FilterDropdown from '../components/FilterDropdown';
import Icon from '../components/Icon';
import { apiErrorMessage } from '../lib/api';
import { listInstructorOptions } from '../lib/courseApi';
import { addVideos, deleteVideo, getVideoFilters, listVideos, updateVideo } from '../lib/videoLibraryApi';
import { confirmDialog } from '../components/DialogHost';
import { PERMS } from '../lib/permissions';
import { usePermission } from '../lib/userStore';
import Select from '../components/Select';
import VideoPreview from '../components/VideoPreview';

// The library classifies a video by two numbers: classificationLevel1 is the
// subject and classificationLevel2 the chapter's number within that subject.
// Their names come from the syllabus, through the API: each row carries
// subjectName and chapterName, and video-library/list-videos-metadata lists
// every subject and chapter for the forms and filters. A number the syllabus
// has no name for is shown as the number ("Chapter 12").

function formatDuration(seconds) {
  if (seconds == null) return '—';
  const total = Number(seconds) || 0;
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function isPositiveInt(value) {
  return /^\d+$/.test(String(value).trim()) && Number(value) > 0;
}

// ---- KebabMenu ----
function KebabMenu({ onView, onEdit, onDelete }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    function handler(e) {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    }
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  return (
    <div className="kebab-menu-container" ref={ref}>
      <button
        type="button"
        className="kebab-button"
        onClick={(e) => { e.stopPropagation(); setOpen((v) => !v); }}
      >
        <Icon className="ti ti-more-alt" />
      </button>
      <div className={`kebab-dropdown${open ? ' active' : ''}`}>
        <button type="button" className="kebab-dropdown-item" onClick={() => { setOpen(false); onView(); }}>
          <Icon className="ti ti-eye" /> View
        </button>
        <button type="button" className="kebab-dropdown-item" onClick={() => { setOpen(false); onEdit(); }}>
          <Icon className="ti ti-pencil" /> Edit
        </button>
        {onDelete && (
          <button type="button" className="kebab-dropdown-item danger-action" onClick={() => { setOpen(false); onDelete(); }}>
            <Icon className="ti ti-trash" /> Delete
          </button>
        )}
      </div>
    </div>
  );
}

// The subject and chapter of the add and edit forms, chosen from the
// syllabus's (`classification`: [{ id, name, chapters: [{ number, name }] }]).
// A number the syllabus does not name stays in the list while a video carries
// it. With no syllabus to choose from, the number itself is typed.
function NumberInput({ value, placeholder, onChange }) {
  return (
    <input type="number" min="1" step="1" className="vc-input" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
  );
}

function SubjectSelect({ classification, value, onChange }) {
  if (classification.length === 0) return <NumberInput value={value} placeholder="Subject number" onChange={onChange} />;
  const known = classification.some((s) => String(s.id) === String(value));
  return (
    <Select className="vc-select" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">Select subject</option>
      {classification.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
      {value !== '' && !known && <option value={value}>Subject {value}</option>}
    </Select>
  );
}

function ChapterSelect({ classification, subject, value, onChange }) {
  if (classification.length === 0) return <NumberInput value={value} placeholder="Chapter number" onChange={onChange} />;
  const chapters = classification.find((s) => String(s.id) === String(subject))?.chapters || [];
  const known = chapters.some((c) => String(c.number) === String(value));
  // A subject the syllabus does not have has no chapters to choose from.
  if (subject !== '' && chapters.length === 0) return <NumberInput value={value} placeholder="Chapter number" onChange={onChange} />;
  return (
    <Select className="vc-select" value={value} disabled={subject === ''} onChange={(e) => onChange(e.target.value)}>
      <option value="">{subject === '' ? 'Select a subject first' : 'Select chapter'}</option>
      {chapters.map((c) => <option key={c.number} value={c.number}>{c.number}. {c.name}</option>)}
      {value !== '' && !known && <option value={value}>Chapter {value}</option>}
    </Select>
  );
}

function InstructorSelect({ value, instructors, state, onChange, onRetry, placeholder }) {
  return (
    <>
      <Select className="vc-select" value={value} disabled={state !== 'ready'} onChange={(e) => onChange(e.target.value)}>
        <option value="">{state === 'loading' ? 'Loading instructors…' : placeholder}</option>
        {instructors.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
      </Select>
      {state === 'error' && (
        <div className="profile-subtext" role="alert" style={{ marginTop: 6 }}>
          Could not load instructors. <button type="button" className="name-link" onClick={onRetry}>Retry</button>
        </div>
      )}
    </>
  );
}

// A click outside a dialog, its X or Escape: changes are only thrown away once
// staff say so. Nothing is asked when nothing was changed.
async function closeAskingIfChanged(changed, onClose) {
  if (changed) {
    const discard = await confirmDialog({
      title: 'Discard changes?',
      message: 'Your changes to this video have not been saved. Discard them?',
      confirmLabel: 'Discard',
      cancelLabel: 'Keep editing',
      danger: true,
      defaultCancel: true,
    });
    if (!discard) return;
  }
  onClose();
}

// ---- Edit Video Modal ----
function EditVideoModal({ video, filters, instructors, instructorsState, onRetryInstructors, saving, onClose, onSave }) {
  const [form, setForm] = useState({
    titleName: video.titleName || '',
    classificationLevel1: video.classificationLevel1 ?? '',
    classificationLevel2: video.classificationLevel2 ?? '',
    instructorId: video.instructorId ?? '',
    durationInSeconds: video.durationInSeconds ?? '',
  });

  // Only what changed is sent.
  function changes() {
    const out = {};
    if (form.titleName.trim() !== (video.titleName || '')) out.titleName = form.titleName.trim();
    ['classificationLevel1', 'classificationLevel2', 'instructorId', 'durationInSeconds'].forEach((key) => {
      if (String(form[key]) !== String(video[key] ?? '')) out[key] = Number(form[key]);
    });
    return out;
  }

  // A number that was changed must be a positive whole number.
  const pending = changes();
  const valid = !!form.titleName.trim()
    && ['classificationLevel1', 'classificationLevel2', 'instructorId', 'durationInSeconds']
      .every((key) => !(key in pending) || isPositiveInt(form[key]));
  const dirty = Object.keys(pending).length > 0;
  // Any edit to the form, even one that only adds spaces to the title.
  const touched = dirty || form.titleName !== (video.titleName || '');
  function requestClose() {
    if (saving) return;
    closeAskingIfChanged(touched, onClose);
  }

  return (
    <div className="crispr-modal-backdrop active" onClick={requestClose}>
      <div
        className="crispr-modal-dialog"
        style={{ maxWidth: 960 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="crispr-modal-header">
          <h3><Icon className="ti ti-pencil" /> Edit Video #{video.videoId}</h3>
          <button type="button" className="crispr-modal-close" onClick={requestClose}>
            <Icon className="ti ti-close" />
          </button>
        </div>
        <div className="crispr-modal-body" style={{ padding: 25 }}>
          <div className="vc-edit-layout">
            <div className="vc-edit-player">
              <VideoPreview sourceKey={video.sourceKey} videoId={video.videoId} title={video.titleName} />
              <div className="vc-video-meta-box">
                <div className="vc-meta-row">
                  <span><strong>Video ID:</strong></span>
                  <span className="vc-mono">{video.videoId}</span>
                </div>
                <div className="vc-meta-row">
                  <span><strong>Source directory:</strong></span>
                  <span className="vc-mono">{video.sourceDirectory || '—'}</span>
                </div>
                <div className="vc-meta-row">
                  <span><strong>Source key:</strong></span>
                  <span className="vc-mono" style={{ fontSize: 12 }}>{video.sourceKey || '—'}</span>
                </div>
                <div className="vc-meta-row">
                  <span><strong>Key:</strong></span>
                  <span className="vc-mono" style={{ fontSize: 12 }}>{video.videoDisplayKey}</span>
                </div>
              </div>
            </div>
            <div className="vc-edit-form">
              <div className="vc-form-group">
                <label>Title Name</label>
                <input
                  type="text"
                  className="vc-input"
                  value={form.titleName}
                  maxLength={80}
                  placeholder="Enter video title"
                  onChange={(e) => setForm((f) => ({ ...f, titleName: e.target.value }))}
                />
              </div>
              <div className="vc-form-group">
                <label>Subject</label>
                <SubjectSelect
                  classification={filters.classification}
                  value={form.classificationLevel1}
                  onChange={(v) => setForm((f) => ({ ...f, classificationLevel1: v, classificationLevel2: '' }))}
                />
              </div>
              <div className="vc-form-group">
                <label>Chapter</label>
                <ChapterSelect
                  classification={filters.classification}
                  subject={form.classificationLevel1}
                  value={form.classificationLevel2}
                  onChange={(v) => setForm((f) => ({ ...f, classificationLevel2: v }))}
                />
              </div>
              <div className="vc-form-group">
                <label>Instructor</label>
                <InstructorSelect
                  value={form.instructorId}
                  instructors={instructors}
                  state={instructorsState}
                  placeholder="Select Instructor"
                  onChange={(v) => setForm((f) => ({ ...f, instructorId: v }))}
                  onRetry={onRetryInstructors}
                />
              </div>
              <div className="vc-form-group">
                <label>Duration (seconds)</label>
                <input
                  type="number"
                  min="1"
                  step="1"
                  className="vc-input"
                  value={form.durationInSeconds}
                  onChange={(e) => setForm((f) => ({ ...f, durationInSeconds: e.target.value }))}
                />
              </div>
              <div style={{ marginTop: 25 }}>
                <button type="button" className="vc-btn-save" disabled={!valid || !dirty || saving} onClick={() => onSave(video, changes())}>
                  <Icon className="ti ti-save" /> {saving ? 'Saving…' : 'Save Changes'}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ---- Link/Classify Video Modal (Add New) ----
// Each video is identified by the source directory (the video host's library
// id, filled in) and source key (the video's ID, as Bunny Admin shows it) it
// has in the host. The API refuses a video the host does not hold, and says
// so for that row.
const EMPTY_VIDEO_ROW = { sourceKey: '', titleName: '', titleCode: '', durationInSeconds: '' };

function LinkVideoModal({ filters, instructors, instructorsState, onRetryInstructors, saving, rowErrors, onClose, onSave }) {
  const [form, setForm] = useState({
    classificationLevel1: '',
    classificationLevel2: '',
    instructorId: '',
    sourceDirectory: filters.videoHost?.libraryId || '',
  });
  const [videoItems, setVideoItems] = useState([{ ...EMPTY_VIDEO_ROW }]);

  function addRow() {
    setVideoItems((items) => [...items, { ...EMPTY_VIDEO_ROW }]);
  }

  function removeRow(index) {
    setVideoItems((items) => items.filter((_, i) => i !== index));
  }

  function updateRow(index, key, value) {
    setVideoItems((items) => items.map((it, i) => i === index ? { ...it, [key]: value } : it));
  }

  function rowComplete(it) {
    return it.sourceKey.trim() && it.titleName.trim() && isPositiveInt(it.titleCode)
      && (it.durationInSeconds === '' || isPositiveInt(it.durationInSeconds));
  }

  function isComplete() {
    return isPositiveInt(form.classificationLevel1) && isPositiveInt(form.classificationLevel2)
      && isPositiveInt(form.instructorId) && form.sourceDirectory.trim()
      && videoItems.length > 0 && videoItems.every(rowComplete);
  }

  // Something was picked or typed beyond the prefilled source directory.
  const touched = form.classificationLevel1 !== '' || form.classificationLevel2 !== '' || form.instructorId !== ''
    || (form.sourceDirectory.trim() !== '' && form.sourceDirectory !== (filters.videoHost?.libraryId || ''))
    || videoItems.length !== 1 || videoItems.some((it) => Object.values(it).some((v) => String(v).trim() !== ''));
  function requestClose() {
    if (saving) return;
    closeAskingIfChanged(touched, onClose);
  }

  return (
    <div className="crispr-modal-backdrop active" onClick={requestClose}>
      <div
        className="crispr-modal-dialog"
        style={{ maxWidth: 960 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="crispr-modal-header">
          <h3><Icon className="ti ti-link" /> Classify Video</h3>
          <button type="button" className="crispr-modal-close" onClick={requestClose}>
            <Icon className="ti ti-close" />
          </button>
        </div>
        <div className="crispr-modal-body">
          <form onSubmit={(e) => e.preventDefault()}>
            <div className="vc-form-section">
              <div className="vc-form-row">
                <div className="vc-form-group">
                  <label>Subject <span style={{ color: 'red' }}>*</span></label>
                  <SubjectSelect
                    classification={filters.classification}
                    value={form.classificationLevel1}
                    onChange={(v) => setForm((f) => ({ ...f, classificationLevel1: v, classificationLevel2: '' }))}
                  />
                </div>
                <div className="vc-form-group">
                  <label>Chapter <span style={{ color: 'red' }}>*</span></label>
                  <ChapterSelect
                    classification={filters.classification}
                    subject={form.classificationLevel1}
                    value={form.classificationLevel2}
                    onChange={(v) => setForm((f) => ({ ...f, classificationLevel2: v }))}
                  />
                </div>
              </div>
              <div className="vc-form-row">
                <div className="vc-form-group">
                  <label>Instructor <span style={{ color: 'red' }}>*</span></label>
                  <InstructorSelect
                    value={form.instructorId}
                    instructors={instructors}
                    state={instructorsState}
                    placeholder="Select Instructor Profile"
                    onChange={(v) => setForm((f) => ({ ...f, instructorId: v }))}
                    onRetry={onRetryInstructors}
                  />
                </div>
                <div className="vc-form-group">
                  <label>Source Directory <span style={{ color: 'red' }}>*</span></label>
                  <input
                    type="text"
                    className="vc-input"
                    value={form.sourceDirectory}
                    placeholder="The video host's library ID"
                    onChange={(e) => setForm((f) => ({ ...f, sourceDirectory: e.target.value }))}
                  />
                </div>
              </div>
            </div>

            <div className="vc-form-section">
              <div className="vc-form-section-title">Videos</div>
              {videoItems.map((item, index) => (
                <div
                  key={index}
                  style={{
                    borderBottom: index < videoItems.length - 1 ? '1px dashed #eee' : 'none',
                    marginBottom: 12,
                    paddingBottom: index < videoItems.length - 1 ? 12 : 0,
                  }}
                >
                  <div className="vc-form-row">
                    <div className="vc-form-group" style={{ marginBottom: 0 }}>
                      {index === 0 && <label>Source Key <span style={{ color: 'red' }}>*</span></label>}
                      <input
                        type="text"
                        className="vc-input"
                        value={item.sourceKey}
                        placeholder="The video's Video ID in Bunny Admin"
                        onChange={(e) => updateRow(index, 'sourceKey', e.target.value)}
                      />
                    </div>
                    <div className="vc-form-group" style={{ marginBottom: 0 }}>
                      {index === 0 && <label>Title <span style={{ color: 'red' }}>*</span></label>}
                      <input
                        type="text"
                        className="vc-input"
                        value={item.titleName}
                        placeholder="Enter video title"
                        maxLength={80}
                        onChange={(e) => updateRow(index, 'titleName', e.target.value)}
                      />
                    </div>
                  </div>
                  <div className="vc-form-row" style={{ marginTop: 10 }}>
                    <div className="vc-form-group" style={{ marginBottom: 0 }}>
                      {index === 0 && <label>Title Code <span style={{ color: 'red' }}>*</span></label>}
                      <input
                        type="number"
                        min="1"
                        step="1"
                        className="vc-input"
                        value={item.titleCode}
                        placeholder="Title code (a number)"
                        onChange={(e) => updateRow(index, 'titleCode', e.target.value)}
                      />
                    </div>
                    <div className="vc-form-group" style={{ marginBottom: 0 }}>
                      {index === 0 && <label>Duration (seconds)</label>}
                      <div style={{ display: 'flex', gap: 10 }}>
                        <input
                          type="number"
                          min="1"
                          step="1"
                          className="vc-input"
                          value={item.durationInSeconds}
                          placeholder="Length in seconds"
                          onChange={(e) => updateRow(index, 'durationInSeconds', e.target.value)}
                        />
                        {videoItems.length > 1 && (
                          <button
                            type="button"
                            className="vc-btn-row-remove"
                            onClick={() => removeRow(index)}
                            title="Remove Row"
                          >
                            <Icon className="ti ti-close" />
                          </button>
                        )}
                        {index === videoItems.length - 1 && (
                          <button
                            type="button"
                            className="vc-btn-row-add"
                            onClick={addRow}
                            title="Add Row"
                          >
                            <Icon className="ti ti-plus" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                  {rowErrors[index] && (
                    <div className="profile-subtext" role="alert" style={{ color: '#c0392b', marginTop: 6, whiteSpace: 'normal', overflow: 'visible', textOverflow: 'clip', maxWidth: 'none' }}>{rowErrors[index]}</div>
                  )}
                </div>
              ))}
            </div>
          </form>
        </div>
        <div className="crispr-modal-footer">
          <button type="button" className="btn-modal-cancel" onClick={onClose}>Cancel</button>
          <button
            type="button"
            className="btn-modal-save"
            disabled={!isComplete() || saving}
            onClick={() => { onSave(form, videoItems, setVideoItems); }}
          >
            <Icon className="ti ti-save" /> {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  );
}

// Table column -> list-videos sortBy.
const SORT_PARAMS = { titleName: 'title', durationInSeconds: 'duration' };
const EMPTY_FILTERS = { instructors: [], subjects: [], chapterNumbers: [], classification: [], videoHost: { libraryId: '' } };

// ---- Main Page ----
export default function VideoContentPage() {
  const { can } = usePermission();
  const canDelete = can(PERMS.VIDEOS_DELETE);
  const [videos, setVideos] = useState([]);
  const [total, setTotal] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [instructors, setInstructors] = useState([]);
  const [instructorsState, setInstructorsState] = useState('idle'); // idle | loading | ready | error
  const [searchText, setSearchText] = useState('');
  const [searchKey, setSearchKey] = useState('');
  const [filterSubject, setFilterSubject] = useState('');
  const [filterChapter, setFilterChapter] = useState('');
  const [filterInstructor, setFilterInstructor] = useState('');
  const [sortKey, setSortKey] = useState('titleName');
  const [sortDir, setSortDir] = useState('asc');
  const [pageSize, setPageSize] = useState(10);
  const [currentPage, setCurrentPage] = useState(1);
  const [editVideo, setEditVideo] = useState(null);
  const [showLink, setShowLink] = useState(false);
  const [viewVideo, setViewVideo] = useState(null);
  const [saving, setSaving] = useState(false);
  const [linkRowErrors, setLinkRowErrors] = useState({});
  const [toasts, setToasts] = useState([]);

  function showToast(type, title, message) {
    const id = Date.now() + Math.random();
    setToasts((cur) => [...cur, { id, type, title, message }]);
    window.setTimeout(() => setToasts((cur) => cur.filter((t) => t.id !== id)), 4000);
  }

  function dismissToast(id) {
    setToasts((cur) => cur.filter((t) => t.id !== id));
  }

  // The search box is sent to the server once typing pauses.
  useEffect(() => {
    const t = window.setTimeout(() => setSearchKey(searchText.trim()), 300);
    return () => window.clearTimeout(t);
  }, [searchText]);

  // One page of the library, filtered, sorted and paged by the API.
  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    setLoadError('');
    listVideos({
      page: currentPage,
      size: pageSize,
      sortBy: SORT_PARAMS[sortKey] || 'title',
      order: sortDir === 'desc' ? 'DESC' : 'ASC',
      searchKey,
      subject: filterSubject,
      chapterNumber: filterChapter,
      instructorId: filterInstructor,
    })
      .then(({ items, meta }) => {
        if (cancelled) return;
        setVideos(items);
        setTotal(Number(meta.total) || 0);
        setIsLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        const message = apiErrorMessage(err, 'Could not load the video library.');
        setVideos([]);
        setTotal(0);
        setLoadError(message);
        setIsLoading(false);
        showToast('error', 'Could not load videos', message);
      });
    return () => { cancelled = true; };
  }, [currentPage, pageSize, sortKey, sortDir, searchKey, filterSubject, filterChapter, filterInstructor, reloadKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // What the list can be filtered by (the values the library's videos use).
  function loadFilters() {
    getVideoFilters()
      .then(setFilters)
      .catch((err) => showToast('error', 'Could not load filters', apiErrorMessage(err, 'The filter lists could not be loaded.')));
  }

  useEffect(() => {
    loadFilters();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Every instructor, for the add and edit forms (loaded when one first opens).
  function loadInstructors() {
    setInstructorsState('loading');
    listInstructorOptions()
      .then((rows) => { setInstructors(rows); setInstructorsState('ready'); })
      .catch((err) => {
        setInstructorsState('error');
        showToast('error', 'Could not load instructors', apiErrorMessage(err, 'The instructor list could not be loaded.'));
      });
  }

  function ensureInstructors() {
    if (instructorsState === 'idle' || instructorsState === 'error') loadInstructors();
  }

  function refresh() {
    setReloadKey((k) => k + 1);
    loadFilters();
  }

  function handleSort(key) {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
    setCurrentPage(1);
  }

  function SortIcon({ col }) {
    if (sortKey !== col) return <Icon className="ti ti-arrows-vertical sort-icon" />;
    return <Icon className={`ti ti-arrow-${sortDir === 'asc' ? 'up' : 'down'} sort-icon`} />;
  }

  const subjectOptions = useMemo(() => [
    { value: '', label: 'All Subjects' },
    ...filters.subjects.map((s) => ({ value: String(s.id), label: s.name })),
  ], [filters]);

  // A chapter number means a different chapter in each subject, so the
  // chapters are named once a subject is chosen and are numbers until then.
  const chapterOptions = useMemo(() => {
    const inSubject = filters.chapterNumbers.filter((c) => String(c.subjectId) === filterSubject);
    const choices = filterSubject
      ? inSubject.map((c) => ({ value: String(c.number), label: c.named ? `${c.number}. ${c.name}` : c.name }))
      : [...new Set(filters.chapterNumbers.map((c) => Number(c.number)))].sort((a, b) => a - b).map((n) => ({ value: String(n), label: `Chapter ${n}` }));
    return [{ value: '', label: 'All Chapters' }, ...choices];
  }, [filters, filterSubject]);

  const instructorOptions = useMemo(() => [
    { value: '', label: 'All Instructors' },
    ...filters.instructors.map((i) => ({ value: String(i.id), label: i.name })),
  ], [filters]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const startIdx = (safePage - 1) * pageSize;
  const paginatedVideos = videos;

  function goToPage(p) { setCurrentPage(Math.max(1, Math.min(p, totalPages))); }

  function pageNumbers() {
    const pages = [];
    const range = 2;
    for (let i = Math.max(1, safePage - range); i <= Math.min(totalPages, safePage + range); i++) {
      pages.push(i);
    }
    return pages;
  }

  function handleCopyKey(key) {
    navigator.clipboard.writeText(key).then(() => {
      showToast('success', 'Copied', `Key "${key}" copied to clipboard.`);
    });
  }

  function openEdit(video) {
    ensureInstructors();
    setEditVideo(video);
  }

  function openLink() {
    ensureInstructors();
    setLinkRowErrors({});
    setShowLink(true);
  }

  async function handleSaveEdit(video, changes) {
    if (saving) return;
    setSaving(true);
    try {
      await updateVideo(video.videoId, changes);
      setEditVideo(null);
      showToast('success', 'Saved', `"${changes.titleName || video.titleName}" updated successfully.`);
      refresh();
    } catch (err) {
      showToast('error', 'Could not save', apiErrorMessage(err, 'The video could not be updated.'));
    } finally {
      setSaving(false);
    }
  }

  // Removes the video from the library only; its file stays in the video host.
  async function handleDelete(video) {
    const confirmed = await confirmDialog({
      title: 'Delete Video',
      message: `Delete "${video.titleName}" from the video library? Its file stays in the video host.`,
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!confirmed) return;
    try {
      await deleteVideo(video.videoId);
      showToast('success', 'Deleted', `"${video.titleName}" was removed from the library.`);
      // The last row of a page going away leaves that page empty.
      if (videos.length === 1 && currentPage > 1) setCurrentPage((p) => p - 1);
      refresh();
    } catch (err) {
      showToast('error', 'Could not delete', apiErrorMessage(err, 'The video could not be deleted.'));
    }
  }

  // Videos the API refused stay in the form, each with its reason.
  async function handleSaveLink(form, items, setItems) {
    if (saving) return;
    setSaving(true);
    setLinkRowErrors({});
    try {
      const payload = items.map((it) => ({
        titleName: it.titleName.trim(),
        titleCode: Number(it.titleCode),
        classificationLevel1: Number(form.classificationLevel1),
        classificationLevel2: Number(form.classificationLevel2),
        instructorId: Number(form.instructorId),
        sourceDirectory: form.sourceDirectory.trim(),
        sourceKey: it.sourceKey.trim(),
        ...(it.durationInSeconds !== '' ? { durationInSeconds: Number(it.durationInSeconds) } : {}),
      }));
      const { meta, results } = await addVideos(payload);
      const failed = results.filter((r) => r.status !== 'success');
      const added = Number(meta.processed) || 0;
      if (failed.length === 0) {
        setShowLink(false);
        showToast('success', 'Video Classified', `${added} video(s) added successfully.`);
      } else {
        const failedIndexes = failed.map((r) => Number(r.index));
        setItems(items.filter((_, i) => failedIndexes.includes(i)));
        setLinkRowErrors(Object.fromEntries(failed.map((r, i) => [i, r.error || 'This video could not be added.'])));
        showToast('error', 'Some videos were not added', `${added} added, ${failed.length} failed.`);
      }
      if (added > 0) {
        setCurrentPage(1);
        refresh();
      }
    } catch (err) {
      showToast('error', 'Could not add videos', apiErrorMessage(err, 'The videos could not be added.'));
    } finally {
      setSaving(false);
    }
  }

  const skeletonRows = Array.from({ length: Math.min(5, pageSize) });

  return (
    <section className="video-content-page data-table-page">
      <ToastRegion toasts={toasts} onDismiss={dismissToast} />

      {/* ── Standard Page Header ── */}
      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="fa fa-video-camera" /></span>
          <div>
            <h2>Video Content</h2>
            <p>Manage the lecture videos course chapters point at.</p>
          </div>
        </div>
        <button type="button" className="page-action-button" onClick={openLink}>
          <Icon className="ti ti-plus" /> Add New
        </button>
      </div>

      {/* Filter Bar */}
      <div className="filter-bar">
        <div className="search-wrapper">
          <Icon
            className={`ti ${searchText ? 'ti-close' : 'ti-search'}`}
            onClick={() => { setSearchText(''); setCurrentPage(1); }}
            style={{ cursor: searchText ? 'pointer' : 'default' }} />
          <input
            type="text"
            className="search-input"
            placeholder="Search videos..."
            value={searchText}
            onChange={(e) => { setSearchText(e.target.value); setCurrentPage(1); }}
          />
        </div>
        <FilterDropdown
          label="All Subjects"
          options={subjectOptions}
          value={filterSubject}
          onChange={(v) => { setFilterSubject(v); setFilterChapter(''); setCurrentPage(1); }}
        />
        <FilterDropdown
          label="All Chapters"
          options={chapterOptions}
          value={filterChapter}
          onChange={(v) => { setFilterChapter(v); setCurrentPage(1); }}
        />
        <FilterDropdown
          label="All Instructors"
          options={instructorOptions}
          value={filterInstructor}
          onChange={(v) => { setFilterInstructor(v); setCurrentPage(1); }}
        />
      </div>

      {/* Table */}
      <div className="students-table-container">
        <table className={`students-table ${isLoading ? 'thead-loading' : ''}`}>
          <thead>
            <tr>
              <th>Thumbnail</th>
              <th className={`sortable${sortKey === 'titleName' ? ' active' : ''}`} onClick={() => handleSort('titleName')}>
                Video Details <SortIcon col="titleName" />
              </th>
              <th className={`sortable${sortKey === 'durationInSeconds' ? ' active' : ''}`} onClick={() => handleSort('durationInSeconds')}>
                Duration <SortIcon col="durationInSeconds" />
              </th>
              <th>Classification</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>

          {isLoading ? (
            <tbody>
              {skeletonRows.map((_, i) => (
                <tr key={`skel-${i}`}>
                  <td>
                    <div className="vc-skeleton thumb"><div className="vc-skeleton-shimmer" /></div>
                  </td>
                  <td>
                    <div className="vc-skeleton medium" style={{ marginBottom: 6 }}><div className="vc-skeleton-shimmer" /></div>
                    <div className="vc-skeleton short"><div className="vc-skeleton-shimmer" /></div>
                  </td>
                  <td>
                    <div className="vc-skeleton short"><div className="vc-skeleton-shimmer" /></div>
                  </td>
                  <td>
                    <div className="vc-skeleton medium"><div className="vc-skeleton-shimmer" /></div>
                  </td>
                  <td>
                    <div className="vc-skeleton badge"><div className="vc-skeleton-shimmer" /></div>
                  </td>
                  <td>
                    <div className="vc-skeleton short"><div className="vc-skeleton-shimmer" /></div>
                  </td>
                </tr>
              ))}
            </tbody>
          ) : (
            <tbody>
              {loadError ? (
                <tr>
                  <td colSpan={6} style={{ textAlign: 'center', padding: 30, color: '#999' }} role="alert">
                    <div style={{ marginBottom: 12 }}>{loadError}</div>
                    <button type="button" className="legacy-btn legacy-btn-default" onClick={refresh}>
                      <Icon className="ti ti-reload" /> Retry
                    </button>
                  </td>
                </tr>
              ) : paginatedVideos.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ textAlign: 'center', padding: 30, color: '#999' }}>
                    {searchKey || filterSubject || filterChapter || filterInstructor
                      ? 'No videos found matching your filters.'
                      : 'The video library is empty.'}
                  </td>
                </tr>
              ) : (
                paginatedVideos.map((video) => {
                  const thumbnail = video.thumbnailUrl || '';
                  return (
                  <tr key={video.videoId}>
                    <td>
                      {thumbnail ? (
                        <img
                          src={thumbnail}
                          alt="Video thumbnail"
                          className="vc-thumbnail"
                          onError={(e) => { e.target.style.display = 'none'; e.target.nextSibling.style.display = 'flex'; }}
                        />
                      ) : null}
                      <div
                        className="vc-thumbnail-placeholder"
                        style={{ display: thumbnail ? 'none' : 'flex' }}
                      >
                        <Icon className="ti ti-video-clapper" />
                      </div>
                    </td>
                    <td>
                      <div className="profile-name">{video.titleName}</div>
                      <div className="profile-subtext">
                        ID: {video.videoId} | Key: {video.videoDisplayKey}
                        <span
                          className="vc-copy-icon"
                          title="Copy Key"
                          onClick={() => handleCopyKey(video.videoDisplayKey)}
                        >
                          <Icon className="ti ti-files" />
                        </span>
                      </div>
                    </td>
                    <td>
                      <span className="profile-subtext" style={{ fontSize: 13 }}>
                        <Icon className="ti ti-time" /> {formatDuration(video.durationInSeconds)}
                      </span>
                    </td>
                    <td>
                      <div className="vc-classification">
                        {video.classificationLevel1 != null && (
                          <span className="vc-badge vc-badge-l1">Subject: {video.subjectName || `Subject ${video.classificationLevel1}`}</span>
                        )}
                        {video.classificationLevel2 != null && (
                          <span className="vc-badge vc-badge-l2">Chapter: {video.chapterName || `Chapter ${video.classificationLevel2}`}</span>
                        )}
                      </div>
                    </td>
                    <td>
                      <span className={`status-pill ${Number(video.status) === 1 ? 'status-active' : 'status-inactive'}`}>
                        {Number(video.status) === 1 ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td>
                      <KebabMenu
                        onView={() => setViewVideo(video)}
                        onEdit={() => openEdit(video)}
                        onDelete={canDelete ? () => handleDelete(video) : undefined}
                      />
                    </td>
                  </tr>
                  );
                })
              )}
            </tbody>
          )}
        </table>

        {!isLoading && !loadError && total > 0 && (
          <div className="pagination-container">
            <div className="pagination-info">
              <span>
                Showing {startIdx + 1} to {Math.min(startIdx + videos.length, total)} of {total} videos
              </span>
              <Select
                className="page-size-select"
                value={pageSize}
                onChange={(e) => { setPageSize(Number(e.target.value)); setCurrentPage(1); }}
              >
                {[10, 20, 50, 100].map((s) => (
                  <option key={s} value={s}>Show {s}</option>
                ))}
              </Select>
            </div>
            <div className="pagination-controls">
              <button
                type="button"
                className="pagination-btn"
                disabled={safePage === 1}
                onClick={() => goToPage(safePage - 1)}
              >
                <Icon className="ti ti-angle-left" /> Previous
              </button>
              {pageNumbers().map((p) => (
                <button
                  key={p}
                  type="button"
                  className={`pagination-btn${p === safePage ? ' active' : ''}`}
                  onClick={() => goToPage(p)}
                >
                  {p}
                </button>
              ))}
              <button
                type="button"
                className="pagination-btn"
                disabled={safePage === totalPages}
                onClick={() => goToPage(safePage + 1)}
              >
                Next <Icon className="ti ti-angle-right" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* View Modal */}
      {viewVideo && (
        <div className="crispr-modal-backdrop active" onClick={() => setViewVideo(null)}>
          <div className="crispr-modal-dialog" style={{ maxWidth: 600 }} onClick={(e) => e.stopPropagation()}>
            <div className="crispr-modal-header">
              <h3><Icon className="ti ti-eye" /> Video Details</h3>
              <button type="button" className="crispr-modal-close" onClick={() => setViewVideo(null)}>
                <Icon className="ti ti-close" />
              </button>
            </div>
            <div className="crispr-modal-body" style={{ padding: 25 }}>
              <div className="vc-view-grid">
                <VideoPreview sourceKey={viewVideo.sourceKey} videoId={viewVideo.videoId} title={viewVideo.titleName} />
                <table className="vc-detail-table">
                  <tbody>
                    <tr><td><strong>Title</strong></td><td>{viewVideo.titleName}</td></tr>
                    <tr><td><strong>Video ID</strong></td><td>{viewVideo.videoId}</td></tr>
                    <tr><td><strong>Key</strong></td><td><span className="vc-mono">{viewVideo.videoDisplayKey}</span></td></tr>
                    <tr><td><strong>Duration</strong></td><td>{formatDuration(viewVideo.durationInSeconds)}</td></tr>
                    <tr><td><strong>Title code</strong></td><td>{viewVideo.titleCode ?? '—'}</td></tr>
                    <tr><td><strong>Subject</strong></td><td>{viewVideo.subjectName || '—'}</td></tr>
                    <tr><td><strong>Chapter</strong></td><td>{viewVideo.chapterName || '—'}</td></tr>
                    <tr><td><strong>Instructor</strong></td><td>{viewVideo.instructorName || '—'}</td></tr>
                    <tr><td><strong>Source directory</strong></td><td>{viewVideo.sourceDirectory || '—'}</td></tr>
                    <tr><td><strong>Source key</strong></td><td><span className="vc-mono">{viewVideo.sourceKey || '—'}</span></td></tr>
                    <tr>
                      <td><strong>Status</strong></td>
                      <td>
                        <span className={`crispr-status ${Number(viewVideo.status) === 1 ? 'active' : 'inactive'}`}>
                          {Number(viewVideo.status) === 1 ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
            <div className="crispr-modal-footer">
              <button type="button" className="btn-modal-cancel" onClick={() => setViewVideo(null)}>Close</button>
              <button type="button" className="btn-modal-save" onClick={() => { setViewVideo(null); openEdit(viewVideo); }}>
                <Icon className="ti ti-pencil" /> Edit
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Modal */}
      {editVideo && (
        <EditVideoModal
          video={editVideo}
          filters={filters}
          instructors={instructors}
          instructorsState={instructorsState}
          onRetryInstructors={loadInstructors}
          saving={saving}
          onClose={() => setEditVideo(null)}
          onSave={handleSaveEdit}
        />
      )}

      {/* Link/Classify Video Modal */}
      {showLink && (
        <LinkVideoModal
          filters={filters}
          instructors={instructors}
          instructorsState={instructorsState}
          onRetryInstructors={loadInstructors}
          saving={saving}
          rowErrors={linkRowErrors}
          onClose={() => setShowLink(false)}
          onSave={handleSaveLink}
        />
      )}

    </section>
  );
}
