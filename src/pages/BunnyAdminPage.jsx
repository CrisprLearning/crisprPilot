import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ToastRegion from '../components/ToastRegion';
import HeaderActions from '../components/HeaderActions';
import Icon from '../components/Icon';
import Select from '../components/Select';
import VideoPreview from '../components/VideoPreview';
import { confirmDialog, promptDialog } from '../components/DialogHost';
import { apiErrorMessage } from '../lib/api';
import { PERMS } from '../lib/permissions';
import { usePermission } from '../lib/userStore';
import {
  UploadAbortedError,
  VIDEO_ORDERS,
  createCollection,
  deleteCollection,
  deleteHostedVideo,
  getHostingSummary,
  listAllCollections,
  listHostedVideos,
  renameCollection,
  updateHostedVideo,
  uploadVideo,
} from '../lib/bunnyStreamApi';
import { formatInstitute } from '../lib/instituteTime';

// Video hosting (Bunny Stream) through /api/admin/video-hosting: the library's
// totals, its collections (shown as folders) and its videos. Files upload from
// the browser straight to the video host with a signature the API makes; the
// host's key never reaches this page.

const PAGE_SIZE = 12;
const FOLDER_PAGE_SIZE = 8;

const STATUS_LABELS = {
  created: 'Waiting for file',
  uploaded: 'Uploaded',
  processing: 'Processing',
  transcoding: 'Encoding',
  error: 'Encoding failed',
  upload_failed: 'Upload failed',
  unknown: 'Unknown',
};

function formatDuration(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}

function formatTotalDuration(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  return `${Math.floor(total / 3600)}h ${Math.floor((total % 3600) / 60)}m`;
}

function formatBytes(bytes) {
  const value = Number(bytes) || 0;
  if (value < 1024) return `${value} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let size = value / 1024;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) { size /= 1024; unit += 1; }
  return `${size >= 100 ? Math.round(size) : size.toFixed(1)} ${units[unit]}`;
}

function formatDate(iso, options = { month: 'short', day: 'numeric', year: 'numeric' }) {
  const date = iso ? new Date(iso) : null;
  return date && !Number.isNaN(date.getTime()) ? formatInstitute(date.getTime(), options) : '—';
}

function titleFromFile(file) {
  return file.name.replace(/\.[^.]+$/, '') || file.name;
}

const VIDEO_FILE_NAME = /\.(mp4|mov|mkv|webm|avi|m4v|ts|wmv|flv|mpe?g)$/i;

// Why a chosen file cannot be uploaded, or '' when it can.
function uploadRefusal(file) {
  if (!(file.type.startsWith('video/') || VIDEO_FILE_NAME.test(file.name))) return 'it is not a video file';
  if (file.size === 0) return 'the file is empty';
  return '';
}

// The value of the Move dialog's "No folder" choice.
const NO_FOLDER = 'none';

// ── Modals ───────────────────────────────────────────────────────────────────

function VideoDetailsModal({ video, folderName, onClose }) {
  const facts = [
    ['Folder', folderName],
    ['Uploaded', formatDate(video.uploadedAt, { month: 'long', day: 'numeric', year: 'numeric', hour: 'numeric', minute: 'numeric' })],
    ['Duration', video.durationSeconds ? formatDuration(video.durationSeconds) : '—'],
    ['Size', video.sizeBytes ? formatBytes(video.sizeBytes) : '—'],
    ['Resolution', video.width && video.height ? `${video.width} × ${video.height}` : '—'],
    ['Status', video.status === 'finished' ? 'Ready' : `${STATUS_LABELS[video.status] || video.status}${['processing', 'transcoding'].includes(video.status) ? ` (${video.encodeProgress}%)` : ''}`],
    ['Views', String(video.views)],
    ['Video ID', video.id],
  ];
  return (
    <div className="ba-modal-backdrop ba-active" onClick={onClose}>
      <div className="ba-modal-dialog" style={{ maxWidth: '760px' }} onClick={(e) => e.stopPropagation()}>
        <div className="ba-modal-header">
          <h3><Icon className="ti ti-video-clapper" /> {video.title}</h3>
          <button type="button" className="ba-modal-close" aria-label="Close" onClick={onClose}><Icon className="ti ti-close" /></button>
        </div>
        <div className="ba-modal-body">
          <div style={{ marginBottom: '20px' }}>
            <VideoPreview sourceKey={video.id} title={video.title} />
          </div>
          <div style={{ padding: '15px', background: '#f8fafc', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '15px' }}>
              {facts.map(([label, value]) => (
                <div key={label} style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                  <span style={{ fontSize: '12px', color: '#64748b', fontWeight: 600, textTransform: 'uppercase' }}>{label}</span>
                  <span style={{ fontSize: '14px', color: '#1e293b', fontWeight: 500, overflowWrap: 'anywhere' }}>{value}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function MoveVideoModal({ video, folders, saving, onClose, onMove }) {
  const [target, setTarget] = useState('');
  const options = folders.filter((f) => f.id !== video.collectionId);
  // A video that is in a folder can also be taken out of every folder.
  const canLeaveFolder = !!video.collectionId;
  return (
    <div className="crispr-modal-backdrop active" onClick={saving ? undefined : onClose}>
      <div className="crispr-modal-dialog" style={{ maxWidth: '500px' }} onClick={(e) => e.stopPropagation()}>
        <div className="crispr-modal-header">
          <h3><Icon className="ti ti-folder" /> Move Video</h3>
          <button type="button" className="crispr-modal-close" aria-label="Close" disabled={saving} onClick={onClose}><Icon className="ti ti-close" /></button>
        </div>
        <form onSubmit={(e) => { e.preventDefault(); if (target) onMove(target === NO_FOLDER ? null : target); }}>
          <div className="crispr-modal-body">
            <div className="form-group">
              <label>Move “{video.title}” to <span className="required">*</span></label>
              {options.length === 0 && !canLeaveFolder ? (
                <p style={{ color: '#64748b', fontSize: '14px', margin: 0 }}>There is no folder to move this video to.</p>
              ) : (
                <Select value={target} onChange={(e) => setTarget(e.target.value)}>
                  <option value="">Select folder</option>
                  {canLeaveFolder && <option value={NO_FOLDER}>No folder</option>}
                  {options.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                </Select>
              )}
            </div>
          </div>
          <div className="crispr-modal-footer">
            <button type="button" className="btn-modal-cancel" disabled={saving} onClick={onClose}>Cancel</button>
            <button type="submit" className="btn-modal-primary" disabled={!target || saving}>
              <Icon className="ti ti-check" /> {saving ? 'Moving…' : 'Move'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// Uploads the chosen files one after another. A file is { key, file, state:
// 'queued' | 'uploading' | 'done' | 'failed' | 'cancelled', sent, error }.
function UploadModal({ folders, initialFolder, onClose, onUploaded }) {
  const [folder, setFolder] = useState(initialFolder || '');
  const [files, setFiles] = useState([]);
  const [skipped, setSkipped] = useState([]); // [{ name, reason }] of the last pick
  const [running, setRunning] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef(null);
  const abortRef = useRef(null);
  const nextKey = useRef(0);

  useEffect(() => () => abortRef.current?.abort(), []);

  function addFiles(list) {
    const chosen = Array.from(list || []);
    const picked = chosen.filter((f) => !uploadRefusal(f));
    // A file that cannot be uploaded is named, with the reason, instead of vanishing.
    setSkipped(chosen.filter((f) => uploadRefusal(f)).map((f) => ({ name: f.name, reason: uploadRefusal(f) })));
    setFiles((prev) => [...prev, ...picked.map((file) => ({ key: nextKey.current++, file, state: 'queued', sent: 0, error: '' }))]);
  }

  const patch = (key, changes) => setFiles((prev) => prev.map((f) => (f.key === key ? { ...f, ...changes } : f)));
  const pending = files.filter((f) => f.state === 'queued' || f.state === 'failed' || f.state === 'cancelled');
  const finished = files.filter((f) => f.state === 'done').length;

  async function start() {
    if (running || pending.length === 0) return;
    setRunning(true);
    const controller = new AbortController();
    abortRef.current = controller;
    let uploaded = 0;
    for (const item of pending) {
      if (controller.signal.aborted) break;
      patch(item.key, { state: 'uploading', sent: 0, error: '' });
      try {
        await uploadVideo(item.file, {
          title: titleFromFile(item.file),
          collectionId: folder,
          signal: controller.signal,
          onProgress: (sent) => patch(item.key, { sent }),
        });
        patch(item.key, { state: 'done', sent: item.file.size });
        uploaded += 1;
      } catch (err) {
        if (err instanceof UploadAbortedError) patch(item.key, { state: 'cancelled', error: 'Cancelled' });
        else patch(item.key, { state: 'failed', error: apiErrorMessage(err, 'The upload failed.') });
      }
    }
    abortRef.current = null;
    setRunning(false);
    if (uploaded > 0) onUploaded(uploaded);
  }

  function close() {
    if (running) abortRef.current?.abort();
    onClose();
  }

  return (
    <div className="crispr-modal-backdrop active">
      <div className="crispr-modal-dialog" style={{ maxWidth: '600px' }} onClick={(e) => e.stopPropagation()}>
        <div className="crispr-modal-header">
          <h3><Icon className="ti ti-upload" /> Upload Videos</h3>
          <button type="button" className="crispr-modal-close" aria-label="Close" onClick={close}><Icon className="ti ti-close" /></button>
        </div>
        <div className="crispr-modal-body">
          <div className="form-group">
            <label>Folder</label>
            <Select value={folder} disabled={running} onChange={(e) => setFolder(e.target.value)}>
              <option value="">No folder</option>
              {folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </Select>
          </div>
          <div
            className={`ba-upload-zone${dragOver ? ' ba-dragover' : ''}`}
            style={{ border: '2px dashed #cbd5e0', borderRadius: '8px', padding: '30px', textAlign: 'center', background: '#f8fafc', cursor: running ? 'not-allowed' : 'pointer', opacity: running ? 0.6 : 1 }}
            onClick={() => { if (!running) fileInputRef.current?.click(); }}
            onDragOver={(e) => { e.preventDefault(); if (!running) setDragOver(true); }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => { e.preventDefault(); setDragOver(false); if (!running) addFiles(e.dataTransfer.files); }}
          >
            <Icon className="ti ti-cloud-up" style={{ fontSize: '48px', color: '#94a3b8', marginBottom: '15px', display: 'block' }} />
            <h4 style={{ margin: '0 0 5px 0', color: '#334155', fontSize: '16px', fontWeight: 600 }}>Drag &amp; Drop Videos Here</h4>
            <p style={{ margin: '0 0 15px 0', color: '#64748b', fontSize: '14px' }}>or click to browse files</p>
            <button type="button" className="ba-btn" disabled={running} style={{ background: '#006073', color: 'white', padding: '8px 16px', border: 'none', borderRadius: '4px' }}>
              Browse Files
            </button>
            <input ref={fileInputRef} type="file" accept="video/*" multiple style={{ display: 'none' }} onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
          </div>

          {skipped.length > 0 && (
            <div role="alert" style={{ marginTop: '12px', padding: '10px 12px', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: '6px', color: '#b91c1c', fontSize: '13px' }}>
              {skipped.map((item, index) => (
                <div key={`${item.name}-${index}`} style={{ overflowWrap: 'anywhere' }}>“{item.name}” was not added: {item.reason}.</div>
              ))}
              <div style={{ color: '#7f1d1d', marginTop: skipped.length > 0 ? '4px' : 0 }}>Only video files (MP4, MOV, MKV, WebM and similar) can be uploaded.</div>
            </div>
          )}

          {files.length > 0 && (
            <div className="ba-upload-list">
              {files.map((item) => {
                const percent = item.file.size ? Math.round((item.sent / item.file.size) * 100) : 0;
                return (
                  <div key={item.key} className="ba-upload-item">
                    <div className="ba-upload-item-header">
                      <span className="ba-upload-item-name" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }} title={item.file.name}>{item.file.name}</span>
                      <span className="ba-upload-item-size" style={{ display: 'flex', alignItems: 'center', gap: '10px', flexShrink: 0, marginLeft: '10px' }}>
                        {item.state === 'uploading' ? `${percent}% of ${formatBytes(item.file.size)}`
                          : item.state === 'done' ? 'Uploaded'
                            : formatBytes(item.file.size)}
                        {item.state !== 'uploading' && item.state !== 'done' && !running && (
                          <button type="button" aria-label={`Remove ${item.file.name}`} onClick={() => setFiles((prev) => prev.filter((f) => f.key !== item.key))} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#94a3b8', display: 'flex', padding: 0 }}>
                            <Icon className="ti ti-close" />
                          </button>
                        )}
                      </span>
                    </div>
                    {(item.state === 'uploading' || item.state === 'done') && (
                      <div className="ba-progress-bar"><div className="ba-progress-fill" style={{ width: `${item.state === 'done' ? 100 : percent}%` }} /></div>
                    )}
                    {item.error && <div role="alert" style={{ color: item.state === 'failed' ? '#b91c1c' : '#64748b', fontSize: '13px' }}>{item.error}</div>}
                  </div>
                );
              })}
            </div>
          )}
          {running && <p style={{ color: '#64748b', fontSize: '13px', margin: '10px 0 0' }}>Keep this window open until the uploads finish.</p>}
        </div>
        <div className="crispr-modal-footer">
          <button type="button" className="btn-modal-cancel" onClick={close}>{running ? 'Cancel Upload' : finished > 0 ? 'Close' : 'Cancel'}</button>
          <button type="button" className="btn-modal-primary" disabled={running || pending.length === 0} onClick={start}>
            <Icon className="ti ti-upload" /> {running ? 'Uploading…' : files.some((f) => f.state === 'failed' || f.state === 'cancelled') ? `Retry ${pending.length} File${pending.length === 1 ? '' : 's'}` : `Upload ${pending.length || ''} File${pending.length === 1 ? '' : 's'}`}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Page ─────────────────────────────────────────────────────────────────────

export default function BunnyAdminPage() {
  const { can } = usePermission();
  const canEdit = can(PERMS.VIDEO_HOSTING_EDIT);
  const canDelete = can(PERMS.VIDEO_HOSTING_DELETE);

  const [summary, setSummary] = useState(null);
  const [summaryState, setSummaryState] = useState('loading'); // loading | ready | error
  const [folders, setFolders] = useState([]);
  const [foldersState, setFoldersState] = useState('loading'); // loading | ready | error
  const [foldersError, setFoldersError] = useState('');
  const [selectedFolder, setSelectedFolder] = useState('');
  const [folderSearchQuery, setFolderSearchQuery] = useState('');
  const [currentFolderPage, setCurrentFolderPage] = useState(1);

  const [videos, setVideos] = useState([]);
  const [total, setTotal] = useState(0);
  const [lastPage, setLastPage] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [searchText, setSearchText] = useState('');
  const [search, setSearch] = useState('');
  const [orderBy, setOrderBy] = useState('date');
  const [currentPage, setCurrentPage] = useState(1);
  const [reloadKey, setReloadKey] = useState(0);

  const [uploadOpen, setUploadOpen] = useState(false);
  const [detailsVideo, setDetailsVideo] = useState(null);
  const [moveVideo, setMoveVideo] = useState(null);
  const [moving, setMoving] = useState(false);
  const [toasts, setToasts] = useState([]);

  function showToast(type, title, message) {
    const id = Date.now() + Math.random();
    setToasts((current) => [...current, { id, type, title, message }]);
    window.setTimeout(() => {
      setToasts((current) => current.filter((toast) => toast.id !== id));
    }, 4000);
  }

  const loadSummary = useCallback(() => {
    setSummaryState('loading');
    getHostingSummary()
      .then((data) => { setSummary(data); setSummaryState(data ? 'ready' : 'error'); })
      .catch(() => setSummaryState('error'));
  }, []);

  const loadFolders = useCallback(() => {
    setFoldersState('loading');
    listAllCollections()
      .then((items) => { setFolders(items); setFoldersState('ready'); })
      .catch((err) => { setFoldersError(apiErrorMessage(err, 'The folders could not be loaded.')); setFoldersState('error'); });
  }, []);

  useEffect(() => { loadSummary(); loadFolders(); }, [loadSummary, loadFolders]);

  // The search box filters once typing pauses.
  useEffect(() => {
    const timer = setTimeout(() => { setSearch(searchText.trim()); setCurrentPage(1); }, 350);
    return () => clearTimeout(timer);
  }, [searchText]);

  useEffect(() => {
    const controller = new AbortController();
    setIsLoading(true);
    setLoadError('');
    listHostedVideos({ page: currentPage, perPage: PAGE_SIZE, search, collection: selectedFolder, orderBy }, { signal: controller.signal })
      .then((list) => {
        // A page past the end (after deletes) steps back to the last one.
        if (list.items.length === 0 && list.total > 0 && currentPage > list.lastPage) { setCurrentPage(list.lastPage); return; }
        setVideos(list.items);
        setTotal(list.total);
        setLastPage(list.lastPage);
        setIsLoading(false);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setVideos([]);
        setTotal(0);
        setLastPage(1);
        setLoadError(apiErrorMessage(err, 'The videos could not be loaded.'));
        setIsLoading(false);
      });
    return () => controller.abort();
  }, [currentPage, search, selectedFolder, orderBy, reloadKey]);

  function refreshAll() {
    setReloadKey((k) => k + 1);
    loadSummary();
    loadFolders();
  }

  const folderName = useCallback((id) => {
    if (!id) return 'No folder';
    return folders.find((f) => f.id === id)?.name || (foldersState === 'ready' ? 'Unknown folder' : '…');
  }, [folders, foldersState]);

  const filteredFolders = useMemo(() => {
    const q = folderSearchQuery.trim().toLowerCase();
    return q ? folders.filter((f) => f.name.toLowerCase().includes(q)) : folders;
  }, [folders, folderSearchQuery]);
  const folderTotalPages = Math.ceil(filteredFolders.length / FOLDER_PAGE_SIZE) || 1;
  const safeFolderPage = Math.min(currentFolderPage, folderTotalPages);
  const paginatedFolders = filteredFolders.slice((safeFolderPage - 1) * FOLDER_PAGE_SIZE, safeFolderPage * FOLDER_PAGE_SIZE);

  function selectFolder(id) {
    setSelectedFolder(id);
    setCurrentPage(1);
  }

  // ── Folder actions ──

  async function handleCreateFolder() {
    const name = (await promptDialog({ title: 'Create New Folder', icon: 'ti-folder', label: 'Folder name', confirmLabel: 'Create Folder' }))?.trim();
    if (!name) return;
    try {
      const created = await createCollection(name);
      showToast('success', 'Created', `Folder "${created?.name || name}" created.`);
      loadFolders();
      loadSummary();
    } catch (err) {
      showToast('error', 'Could not create folder', apiErrorMessage(err, 'The folder could not be created.'));
    }
  }

  async function handleRenameFolder(folder) {
    const name = (await promptDialog({ title: 'Rename Folder', label: 'Folder name', defaultValue: folder.name, confirmLabel: 'Rename Folder' }))?.trim();
    if (!name || name === folder.name) return;
    try {
      await renameCollection(folder.id, name);
      showToast('success', 'Renamed', `Folder renamed to "${name}".`);
      loadFolders();
    } catch (err) {
      showToast('error', 'Could not rename folder', apiErrorMessage(err, 'The folder could not be renamed.'));
    }
  }

  async function handleDeleteFolder(folder) {
    const confirmed = await confirmDialog({ title: 'Delete Folder', message: `Delete the empty folder "${folder.name}"? This cannot be undone.`, confirmLabel: 'Delete Folder', danger: true });
    if (!confirmed) return;
    try {
      await deleteCollection(folder.id);
      showToast('success', 'Deleted', `Folder "${folder.name}" deleted.`);
      if (selectedFolder === folder.id) selectFolder('');
      loadFolders();
      loadSummary();
    } catch (err) {
      showToast('error', 'Could not delete folder', apiErrorMessage(err, 'The folder could not be deleted.'));
      loadFolders();
    }
  }

  // ── Video actions ──

  async function handleRenameVideo(video) {
    const title = (await promptDialog({ title: 'Rename Video', label: 'Video name', defaultValue: video.title, confirmLabel: 'Rename' }))?.trim();
    if (!title || title === video.title) return;
    try {
      const updated = await updateHostedVideo(video.id, { title });
      setVideos((current) => current.map((v) => (v.id === video.id ? { ...v, ...(updated || { title }) } : v)));
      showToast('success', 'Renamed', `Video renamed to "${title}".`);
    } catch (err) {
      showToast('error', 'Could not rename video', apiErrorMessage(err, 'The video could not be renamed.'));
    }
  }

  async function handleMoveVideo(collectionId) {
    if (!moveVideo || moving) return;
    setMoving(true);
    try {
      await updateHostedVideo(moveVideo.id, { collectionId });
      showToast('success', 'Moved', collectionId ? `"${moveVideo.title}" moved to ${folderName(collectionId)}.` : `"${moveVideo.title}" is no longer in a folder.`);
      setMoveVideo(null);
      setReloadKey((k) => k + 1);
      loadFolders();
    } catch (err) {
      showToast('error', 'Could not move video', apiErrorMessage(err, 'The video could not be moved.'));
    } finally {
      setMoving(false);
    }
  }

  async function handleDeleteVideo(video) {
    const confirmed = await confirmDialog({
      title: 'Confirm Delete',
      message: `Delete "${video.title}"? This permanently removes the video and its file from the video host and cannot be undone. Course chapters that play it will stop working.`,
      confirmLabel: 'Delete Video',
      confirmIcon: 'ti-trash',
      danger: true,
    });
    if (!confirmed) return;
    try {
      await deleteHostedVideo(video.id);
      showToast('success', 'Deleted', `Video "${video.title}" deleted.`);
      refreshAll();
    } catch (err) {
      showToast('error', 'Could not delete video', apiErrorMessage(err, 'The video could not be deleted.'));
    }
  }

  const rangeStart = total === 0 ? 0 : (currentPage - 1) * PAGE_SIZE + 1;
  const rangeEnd = Math.min(rangeStart + videos.length - 1, total);
  const stat = (value) => (summaryState === 'ready' ? value : summaryState === 'loading' ? '…' : '—');
  const approx = summary && !summary.complete ? '+' : '';

  return (
    <div className="ba-bunny-admin-wrapper data-table-page">
      <ToastRegion toasts={toasts} onDismiss={(id) => setToasts((c) => c.filter((t) => t.id !== id))} />

      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="fa fa-film" /></span>
          <div>
            <h2>Bunny Admin</h2>
            <p>Manage the video library: organise videos into folders, upload new ones, and monitor storage use.</p>
          </div>
        </div>
        <HeaderActions
          actions={[
            canEdit && { key: 'upload', icon: 'ti-upload', label: 'Upload Videos', onSelect: () => setUploadOpen(true) },
          ]}
        />
      </div>

      <div className="ba-stats-grid">
        <div className="ba-stat-card">
          <div className="ba-stat-icon ba-purple"><Icon className="ti ti-video-camera" /></div>
          <div className="ba-stat-info"><h3>{stat(summary?.videos?.toLocaleString())}</h3><p>Total Videos</p></div>
        </div>
        <div className="ba-stat-card">
          <div className="ba-stat-icon ba-green"><Icon className="ti ti-folder" /></div>
          <div className="ba-stat-info"><h3>{stat(summary?.collections?.toLocaleString())}</h3><p>Folders</p></div>
        </div>
        <div className="ba-stat-card">
          <div className="ba-stat-icon ba-blue"><Icon className="ti ti-cloud" /></div>
          <div className="ba-stat-info"><h3>{stat(`${formatBytes(summary?.storageBytes)}${approx}`)}</h3><p>Storage Used</p></div>
        </div>
        <div className="ba-stat-card">
          <div className="ba-stat-icon ba-orange"><Icon className="ti ti-time" /></div>
          <div className="ba-stat-info"><h3>{stat(`${formatTotalDuration(summary?.durationSeconds)}${approx}`)}</h3><p>Total Duration</p></div>
        </div>
      </div>

      <div className="ba-filter-bar" style={{ display: 'flex', gap: '15px', marginBottom: '20px', alignItems: 'center' }}>
        <div className="ba-search-wrapper" style={{ flex: 1, position: 'relative' }}>
          {searchText ? (
            <button type="button" aria-label="Clear search" onClick={() => setSearchText('')} style={{ position: 'absolute', left: '15px', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: '#9ca3af', display: 'flex', alignItems: 'center' }}>
              <Icon className="ti ti-close" />
            </button>
          ) : (
            <Icon className="ti ti-search" style={{ position: 'absolute', left: '15px', top: '50%', transform: 'translateY(-50%)', color: '#9ca3af' }} />
          )}
          <input type="text" className="ba-search-input" placeholder="Search videos by title..." value={searchText} onChange={(e) => setSearchText(e.target.value)} />
        </div>
        <Select value={orderBy} aria-label="Sort videos" onChange={(e) => { setOrderBy(e.target.value); setCurrentPage(1); }}>
          {VIDEO_ORDERS.map((o) => <option key={o.value} value={o.value}>Sort by {o.label}</option>)}
        </Select>
      </div>

      <div className="ba-video-management-container">
        <div className="ba-folder-sidebar">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '15px' }}>
            <h3 style={{ margin: 0 }}>Video Folders</h3>
            {canEdit && (
              <button type="button" className="ba-btn ba-btn-sm" style={{ background: '#006073', color: 'white', border: 'none', padding: '5px 10px', borderRadius: '4px', cursor: 'pointer' }} onClick={handleCreateFolder} title="Create New Folder" aria-label="Create New Folder">
                <Icon className="ti ti-plus" />
              </button>
            )}
          </div>

          <div className="ba-search-wrapper" style={{ position: 'relative', marginBottom: '15px' }}>
            {folderSearchQuery ? (
              <button type="button" aria-label="Clear search" onClick={() => { setFolderSearchQuery(''); setCurrentFolderPage(1); }} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontSize: '13px', color: '#9ca3af', display: 'flex', alignItems: 'center' }}>
                <Icon className="ti ti-close" />
              </button>
            ) : (
              <Icon className="ti ti-search" style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', fontSize: '13px', color: '#9ca3af' }} />
            )}
            <input type="text" className="ba-search-input" placeholder="Search folders..." value={folderSearchQuery} onChange={(e) => { setFolderSearchQuery(e.target.value); setCurrentFolderPage(1); }} style={{ padding: '8px 10px 8px 30px', fontSize: '13px', height: '36px' }} />
          </div>

          <ul className="ba-folder-list">
            <li className={`ba-folder-item ${selectedFolder === '' ? 'ba-active' : ''}`} onClick={() => selectFolder('')}>
              <Icon className="ti ti-layout-grid2" />
              <span className="ba-folder-name">All Videos</span>
              {summaryState === 'ready' && <span className="ba-folder-count">{summary.videos.toLocaleString()}</span>}
            </li>
            {paginatedFolders.map((folder) => (
              <li key={folder.id} className={`ba-folder-item ${selectedFolder === folder.id ? 'ba-active' : ''}`} onClick={() => selectFolder(folder.id)}>
                <Icon className="ti ti-folder" />
                <span className="ba-folder-name" title={folder.name}>{folder.name}</span>
                {(canEdit || canDelete) && (
                  <span className="ba-folder-actions" onClick={(e) => e.stopPropagation()}>
                    {canEdit && (
                      <button type="button" className="ba-folder-action-btn" title="Rename folder" aria-label={`Rename folder ${folder.name}`} onClick={() => handleRenameFolder(folder)}>
                        <Icon className="ti ti-pencil" />
                      </button>
                    )}
                    {canDelete && (
                      <button type="button" className="ba-folder-action-btn" disabled={folder.videoCount > 0}
                        title={folder.videoCount > 0 ? 'Only an empty folder can be deleted' : 'Delete folder'} aria-label={`Delete folder ${folder.name}`}
                        style={folder.videoCount > 0 ? { opacity: 0.4, cursor: 'not-allowed' } : undefined}
                        onClick={() => handleDeleteFolder(folder)}>
                        <Icon className="ti ti-trash" />
                      </button>
                    )}
                  </span>
                )}
                <span className="ba-folder-count">{folder.videoCount.toLocaleString()}</span>
              </li>
            ))}
          </ul>

          {foldersState === 'loading' && folders.length === 0 && <p style={{ color: '#64748b', fontSize: '13px', margin: '10px 0 0' }}>Loading folders…</p>}
          {foldersState === 'error' && (
            <p role="alert" style={{ color: '#b91c1c', fontSize: '13px', margin: '10px 0 0' }}>
              {foldersError} <button type="button" className="name-link" onClick={loadFolders}>Retry</button>
            </p>
          )}
          {foldersState === 'ready' && filteredFolders.length === 0 && (
            <p style={{ color: '#64748b', fontSize: '13px', margin: '10px 0 0' }}>{folders.length === 0 ? 'No folders yet.' : 'No folders match your search.'}</p>
          )}

          {filteredFolders.length > FOLDER_PAGE_SIZE && (
            <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', marginTop: '15px', borderTop: '1px solid #eee', paddingTop: '10px' }}>
              <button type="button" aria-label="Previous folders" onClick={() => setCurrentFolderPage(Math.max(1, safeFolderPage - 1))} disabled={safeFolderPage === 1} style={{ padding: '4px 8px', background: 'none', border: '1px solid #ddd', borderRadius: '4px', cursor: safeFolderPage === 1 ? 'not-allowed' : 'pointer' }}><Icon className="ti ti-angle-left" /></button>
              <span style={{ fontSize: '12px', color: '#666', padding: '0 10px' }}>{safeFolderPage} / {folderTotalPages}</span>
              <button type="button" aria-label="Next folders" onClick={() => setCurrentFolderPage(Math.min(folderTotalPages, safeFolderPage + 1))} disabled={safeFolderPage >= folderTotalPages} style={{ padding: '4px 8px', background: 'none', border: '1px solid #ddd', borderRadius: '4px', cursor: safeFolderPage >= folderTotalPages ? 'not-allowed' : 'pointer' }}><Icon className="ti ti-angle-right" /></button>
            </div>
          )}
        </div>

        <div className="ba-video-main-content">
          {isLoading && (
            <div className="ba-video-grid">
              {Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="ba-skeleton-card">
                  <div className="ba-skeleton-thumbnail"><div className="ba-skeleton-shimmer"></div></div>
                  <div className="ba-skeleton-info">
                    <div className="ba-skeleton-line ba-medium"><div className="ba-skeleton-shimmer"></div></div>
                    <div className="ba-skeleton-line ba-short"><div className="ba-skeleton-shimmer"></div></div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {!isLoading && loadError && (
            <div className="ba-empty-state" role="alert">
              <Icon className="ti ti-alert" />
              <h3>Could not load videos</h3>
              <p>{loadError}</p>
              <button type="button" className="ba-btn" onClick={refreshAll} style={{ marginTop: '15px', background: '#006073', color: 'white', border: 'none', padding: '8px 16px', borderRadius: '6px', cursor: 'pointer' }}>
                <Icon className="ti ti-reload" style={{ fontSize: 'inherit', color: 'inherit', margin: 0, display: 'inline' }} /> Try Again
              </button>
            </div>
          )}

          {!isLoading && !loadError && videos.length > 0 && (
            <div className="ba-video-grid">
              {videos.map((video) => (
                <div key={video.id} className="ba-video-card" onClick={() => setDetailsVideo(video)}>
                  <div className="ba-video-thumbnail">
                    {video.thumbnailUrl ? <img src={video.thumbnailUrl} alt="" loading="lazy" /> : <Icon className="ti ti-video-camera" />}
                    {video.status !== 'finished' && (
                      <span style={{ position: 'absolute', top: '10px', left: '10px', background: ['error', 'upload_failed'].includes(video.status) ? '#b91c1c' : 'rgba(0, 0, 0, 0.8)', color: 'white', padding: '4px 8px', borderRadius: '4px', fontSize: '12px', fontWeight: 600 }}>
                        {STATUS_LABELS[video.status] || video.status}{['processing', 'transcoding'].includes(video.status) ? ` ${video.encodeProgress}%` : ''}
                      </span>
                    )}
                    {video.durationSeconds > 0 && <span className="ba-video-duration">{formatDuration(video.durationSeconds)}</span>}
                  </div>
                  <div className="ba-video-info">
                    <div className="ba-video-title" title={video.title}>{video.title}</div>
                    <div className="ba-video-meta">
                      <span><Icon className="ti ti-folder" /> {folderName(video.collectionId)}</span>
                      <span><Icon className="ti ti-calendar" /> {formatDate(video.uploadedAt)}</span>
                    </div>
                    {(canEdit || canDelete) && (
                      <div className="ba-video-actions" onClick={(e) => e.stopPropagation()}>
                        {canEdit && <button type="button" onClick={() => handleRenameVideo(video)}><Icon className="ti ti-pencil" /> Rename</button>}
                        {canEdit && <button type="button" onClick={() => setMoveVideo(video)}><Icon className="ti ti-folder" /> Move</button>}
                        {canDelete && <button type="button" className="ba-danger" onClick={() => handleDeleteVideo(video)}><Icon className="ti ti-trash" /> Delete</button>}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {!isLoading && !loadError && videos.length > 0 && (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '20px', padding: '15px', border: '1px solid #dee2e6', borderRadius: '6px', background: 'white', flexWrap: 'wrap', gap: '10px' }}>
              <div style={{ color: '#6b7280', fontSize: '14px' }}>Showing {rangeStart}-{rangeEnd} of {total.toLocaleString()} videos</div>
              <div style={{ display: 'flex', gap: '5px', alignItems: 'center' }}>
                <button type="button" onClick={() => setCurrentPage((p) => Math.max(1, p - 1))} disabled={currentPage === 1} style={{ padding: '6px 12px', border: '1px solid #ddd', background: 'white', borderRadius: '4px', cursor: currentPage === 1 ? 'not-allowed' : 'pointer' }}><Icon className="ti ti-angle-left" /> Previous</button>
                <span style={{ fontSize: '14px', color: '#374151', padding: '0 10px' }}>Page {currentPage} of {lastPage}</span>
                <button type="button" onClick={() => setCurrentPage((p) => Math.min(lastPage, p + 1))} disabled={currentPage >= lastPage} style={{ padding: '6px 12px', border: '1px solid #ddd', background: 'white', borderRadius: '4px', cursor: currentPage >= lastPage ? 'not-allowed' : 'pointer' }}>Next <Icon className="ti ti-angle-right" /></button>
              </div>
            </div>
          )}

          {!isLoading && !loadError && videos.length === 0 && (
            <div className="ba-empty-state">
              <Icon className="ti ti-package" />
              <h3>No Videos Found</h3>
              <p>{search ? 'No video title matches your search.' : selectedFolder ? 'This folder has no videos yet.' : canEdit ? 'Upload your first video to get started.' : 'The video library is empty.'}</p>
            </div>
          )}
        </div>
      </div>

      {detailsVideo && <VideoDetailsModal video={detailsVideo} folderName={folderName(detailsVideo.collectionId)} onClose={() => setDetailsVideo(null)} />}

      {moveVideo && <MoveVideoModal video={moveVideo} folders={folders} saving={moving} onClose={() => setMoveVideo(null)} onMove={handleMoveVideo} />}

      {uploadOpen && (
        <UploadModal
          folders={folders}
          initialFolder={selectedFolder}
          onClose={() => setUploadOpen(false)}
          onUploaded={(count) => {
            showToast('success', 'Uploaded', `${count} video${count === 1 ? '' : 's'} uploaded. Encoding continues at the video host; refresh to follow it.`);
            refreshAll();
          }}
        />
      )}
    </div>
  );
}
