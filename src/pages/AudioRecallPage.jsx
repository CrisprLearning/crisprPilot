import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiError } from '../lib/api';
import { usePermission } from '../lib/userStore';
import { PERMS } from '../lib/permissions';
import { formatDate, listAllBatches } from '../lib/ebooksApi';
import {
  STATUS_OFF,
  STATUS_ON,
  deleteAudioRecall,
  getAudioRecall,
  listAudioRecalls,
  saveAudioRecall,
} from '../lib/audioRecallApi';
import {
  MAX_CHAPTERS,
  MAX_LINK_LENGTH,
  MAX_TITLE_LENGTH,
  SOURCE_MP3,
  SOURCE_YOUTUBE,
  chapterDraft,
  chapterProblems,
  draftsForBookChapters,
  moveRow,
  recallPayload,
  youtubeId,
} from '../lib/audioRecallModel';
import useDebouncedValue from '../hooks/useDebouncedValue';
import { confirmDialog } from '../components/DialogHost';
import FilterDropdown from '../components/FilterDropdown';
import Icon from '../components/Icon';
import Select from '../components/Select';
import ToastRegion from '../components/ToastRegion';
import './EbooksPage.css';
import './AudioRecallPage.css';

const RECALL_OPTIONS = [
  { value: '', label: 'All Books' },
  { value: '1', label: 'With Audio Recall' },
  { value: '0', label: 'Without Audio Recall' },
];

const plural = (n, word) => `${n} ${word}${Number(n) === 1 ? '' : 's'}`;

function SkeletonRows({ rows = 5, columns }) {
  return (
    <tbody>
      {Array.from({ length: rows }).map((_, r) => (
        <tr key={`skel-${r}`}>
          {Array.from({ length: columns }).map((__, c) => (
            <td key={c}><div className="eb-skeleton" /></td>
          ))}
        </tr>
      ))}
    </tbody>
  );
}

function Cover({ url, title }) {
  return (
    <span className="eb-cover">
      {url ? <img src={url} alt={title ? `Cover of ${title}` : 'Cover'} loading="lazy" /> : <Icon className="ti ti-book-open" />}
    </span>
  );
}

// ── The chapters of one book's recall ────────────────────────────────

function RecallEditor({ bookId, canEdit, onClose, onSaved, showToast }) {
  // null while loading; then the book with its recall (or recall: null).
  const [book, setBook] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [title, setTitle] = useState('');
  const [on, setOn] = useState(true);
  const [rows, setRows] = useState([]);
  const [errors, setErrors] = useState({});
  const [rowErrors, setRowErrors] = useState({});
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const data = await getAudioRecall(bookId);
      setBook(data);
      setTitle(data.recall?.title || `${data.bookTitle} Recall`);
      setOn(data.recall ? data.recall.status === STATUS_ON : true);
      // A new recall starts with a row for each chapter of the book.
      setRows(data.recall ? data.recall.chapters.map(chapterDraft) : draftsForBookChapters(data.bookChapters));
    } catch (error) {
      setLoadError(apiError(error, 'The Audio Recall could not be loaded.').message);
    }
  }, [bookId]);

  useEffect(() => { load(); }, [load]);

  const bookChapters = book?.bookChapters || [];
  const unlinked = useMemo(
    () => bookChapters.filter((c) => !rows.some((row) => row.ebookChapterId === c.id)).length,
    [bookChapters, rows],
  );

  const setRow = (key, field, value) => {
    setRows((cur) => cur.map((row) => {
      if (row.key !== key) return row;
      const next = { ...row, [field]: value };
      // Picking the book's chapter names an untitled row after it.
      if (field === 'ebookChapterId' && !row.title.trim()) {
        next.title = bookChapters.find((c) => c.id === value)?.title || '';
      }
      return next;
    }));
    setRowErrors((cur) => {
      if (!cur[key]?.[field]) return cur;
      const { [field]: _gone, ...rest } = cur[key];
      return { ...cur, [key]: rest };
    });
  };

  const submit = async (event) => {
    event.preventDefault();
    const found = {};
    if (!title.trim()) found.title = 'Give the Audio Recall a name.';
    const foundRows = {};
    rows.forEach((row) => {
      const problems = chapterProblems(row);
      if (Object.keys(problems).length > 0) foundRows[row.key] = problems;
    });
    setErrors(found);
    setRowErrors(foundRows);
    if (Object.keys(found).length > 0 || Object.keys(foundRows).length > 0) return;

    setSaving(true);
    try {
      const saved = await saveAudioRecall(bookId, recallPayload({ title, status: on ? STATUS_ON : STATUS_OFF, rows }));
      onSaved(saved, Boolean(book.recall));
    } catch (error) {
      const { message, fields } = apiError(error, 'The Audio Recall could not be saved.');
      if (fields) {
        const nextErrors = {};
        const nextRowErrors = {};
        Object.entries(fields).forEach(([key, value]) => {
          const text = Array.isArray(value) ? value[0] : String(value);
          const match = key.match(/^chapters\.(\d+)\.(\w+)/);
          if (match && rows[Number(match[1])]) {
            const row = rows[Number(match[1])];
            const field = match[2] === 'durationSec' ? 'duration' : match[2];
            nextRowErrors[row.key] = { ...nextRowErrors[row.key], [field]: text };
          } else nextErrors[key] = text;
        });
        setErrors(nextErrors);
        setRowErrors(nextRowErrors);
      }
      showToast('error', 'Not saved', message);
      setSaving(false);
    }
  };

  return (
    <div className="legacy-modal-backdrop active is-drawer drawer-wide" onClick={() => !saving && onClose()}>
      <div className="legacy-modal-dialog legacy-large" role="dialog" aria-modal="true" aria-labelledby="ar-editor-title" onClick={(e) => e.stopPropagation()}>
        <div className="legacy-modal-header">
          <h3 id="ar-editor-title"><Icon className="ti ti-headphones" /> Audio Recall{book ? `: ${book.bookTitle}` : ''}</h3>
          <button type="button" className="legacy-modal-close" aria-label="Close" onClick={onClose} disabled={saving}>
            <Icon className="ti ti-close" />
          </button>
        </div>

        {loadError ? (
          <div className="legacy-modal-body">
            <div className="eb-state" role="alert">
              <Icon className="ti ti-alert" />
              <h3>Could not be loaded</h3>
              <p>{loadError}</p>
              <button type="button" className="legacy-btn legacy-btn-default" onClick={load}>Try Again</button>
            </div>
          </div>
        ) : !book ? (
          <div className="legacy-modal-body"><p className="eb-muted">Loading…</p></div>
        ) : (
          <form className="form-modal eb-modal-form" onSubmit={submit} noValidate>
            <div className="legacy-modal-body">
              <div className="eb-fields">
                <div className="eb-field">
                  <label htmlFor="ar-title">Name shown in the app</label>
                  <input id="ar-title" value={title} maxLength={MAX_TITLE_LENGTH} disabled={!canEdit} onChange={(e) => { setTitle(e.target.value); setErrors({}); }} />
                  {errors.title
                    ? <span className="eb-field-error">{errors.title}</span>
                    : <span className="eb-field-hint">Every student who can read “{book.bookTitle}” sees this under Learn → Audio Recall.</span>}
                </div>
                <label className="eb-check">
                  <input type="checkbox" checked={on} disabled={!canEdit} onChange={(e) => setOn(e.target.checked)} />
                  <span>Show this Audio Recall to students</span>
                </label>
              </div>

              <div className="eb-chapters">
                <div className="eb-chapters-head">
                  <span className="eb-field-label">Audio chapters ({rows.length})</span>
                  {canEdit && (
                    <span className="eb-chapters-actions">
                      {unlinked > 0 && (
                        <button type="button" className="eb-link" disabled={saving} onClick={() => setRows((cur) => [...cur, ...draftsForBookChapters(bookChapters, cur)])}>
                          <Icon className="ti ti-book-open" /> Add {plural(unlinked, 'more chapter')} from the book
                        </button>
                      )}
                      <button type="button" className="eb-link" disabled={saving || rows.length >= MAX_CHAPTERS} onClick={() => setRows((cur) => [...cur, chapterDraft()])}>
                        <Icon className="ti ti-plus" /> Add chapter
                      </button>
                    </span>
                  )}
                </div>

                {rows.length === 0 ? (
                  <p className="eb-muted eb-chapters-empty">No audio chapters. The app lists a recall only once it has at least one.</p>
                ) : (
                  <div className="ar-rows">
                    {rows.map((row, index) => {
                      const problems = rowErrors[row.key] || {};
                      const isYoutube = row.sourceType === SOURCE_YOUTUBE;
                      const videoId = isYoutube ? youtubeId(row.link) : null;
                      return (
                        <div key={row.key} className={`ar-row ${Object.keys(problems).length ? 'invalid' : ''}`}>
                          <span className="ar-row-number">{index + 1}</span>
                          <div className="ar-row-fields">
                            <div className="ar-row-line">
                              <div className="ar-cell ar-cell-chapter">
                                <label htmlFor={`ar-book-chapter-${row.key}`}>Book chapter</label>
                                <Select id={`ar-book-chapter-${row.key}`} value={row.ebookChapterId} disabled={!canEdit} onChange={(e) => setRow(row.key, 'ebookChapterId', e.target.value)}>
                                  <option value="">Not tied to a chapter</option>
                                  {bookChapters.map((c, i) => <option key={c.id} value={c.id}>{i + 1}. {c.title}</option>)}
                                </Select>
                              </div>
                              <div className="ar-cell ar-cell-title">
                                <label htmlFor={`ar-row-title-${row.key}`}>Title</label>
                                <input id={`ar-row-title-${row.key}`} value={row.title} maxLength={MAX_TITLE_LENGTH} disabled={!canEdit} onChange={(e) => setRow(row.key, 'title', e.target.value)} />
                                {problems.title && <span className="eb-field-error">{problems.title}</span>}
                              </div>
                            </div>
                            <div className="ar-row-line">
                              <div className="ar-cell ar-cell-type">
                                <label htmlFor={`ar-type-${row.key}`}>Audio from</label>
                                <Select id={`ar-type-${row.key}`} value={row.sourceType} disabled={!canEdit} onChange={(e) => setRow(row.key, 'sourceType', e.target.value)}>
                                  <option value={SOURCE_YOUTUBE}>YouTube video</option>
                                  <option value={SOURCE_MP3}>MP3 file</option>
                                </Select>
                              </div>
                              <div className="ar-cell ar-cell-link">
                                <label htmlFor={`ar-link-${row.key}`}>{isYoutube ? 'YouTube link' : 'MP3 link'}</label>
                                <input
                                  id={`ar-link-${row.key}`}
                                  type="url"
                                  inputMode="url"
                                  placeholder={isYoutube ? 'https://www.youtube.com/watch?v=…' : 'https://…/chapter.mp3'}
                                  value={row.link}
                                  maxLength={MAX_LINK_LENGTH}
                                  disabled={!canEdit}
                                  onChange={(e) => setRow(row.key, 'link', e.target.value)}
                                />
                                {problems.link
                                  ? <span className="eb-field-error">{problems.link}</span>
                                  : videoId && (
                                    <a className="ar-check-link" href={`https://www.youtube.com/watch?v=${videoId}`} target="_blank" rel="noopener noreferrer">
                                      <Icon className="ti ti-brand-youtube" /> Open the video to check it
                                    </a>
                                  )}
                              </div>
                              <div className="ar-cell ar-cell-length">
                                <label htmlFor={`ar-length-${row.key}`}>Length</label>
                                <input id={`ar-length-${row.key}`} placeholder="6:12" value={row.duration} maxLength={8} disabled={!canEdit} onChange={(e) => setRow(row.key, 'duration', e.target.value)} />
                                {problems.duration && <span className="eb-field-error">{problems.duration}</span>}
                              </div>
                            </div>
                            {!isYoutube && (
                              <div className="ar-row-line">
                                <div className="ar-cell ar-cell-link">
                                  <label htmlFor={`ar-levels-${row.key}`}>Equaliser levels file (optional)</label>
                                  <input id={`ar-levels-${row.key}`} type="url" inputMode="url" placeholder="https://…/chapter.levels.json" value={row.levelsUrl} maxLength={MAX_LINK_LENGTH} disabled={!canEdit} onChange={(e) => setRow(row.key, 'levelsUrl', e.target.value)} />
                                  {problems.levelsUrl && <span className="eb-field-error">{problems.levelsUrl}</span>}
                                </div>
                              </div>
                            )}
                            {problems.ebookChapterId && <span className="eb-field-error">{problems.ebookChapterId}</span>}
                          </div>
                          {canEdit && (
                            <div className="ar-row-tools">
                              <button type="button" className="eb-icon-btn ar-move" title="Move up" aria-label={`Move chapter ${index + 1} up`} disabled={saving || index === 0} onClick={() => setRows((cur) => moveRow(cur, index, -1))}>
                                <Icon className="ti ti-arrow-up" />
                              </button>
                              <button type="button" className="eb-icon-btn ar-move" title="Move down" aria-label={`Move chapter ${index + 1} down`} disabled={saving || index === rows.length - 1} onClick={() => setRows((cur) => moveRow(cur, index, 1))}>
                                <Icon className="ti ti-arrow-down" />
                              </button>
                              <button type="button" className="eb-icon-btn" title="Remove chapter" aria-label={`Remove chapter ${index + 1}`} disabled={saving} onClick={() => setRows((cur) => cur.filter((r) => r.key !== row.key))}>
                                <Icon className="ti ti-trash" />
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
                <p className="eb-field-hint ar-note">
                  Students hear the chapters in this order. A YouTube chapter plays with its video on screen and stops when the phone is locked; an MP3 keeps playing in the background. Length is optional: the app shows it in the list.
                </p>
              </div>
            </div>
            <div className="legacy-modal-footer">
              <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={saving}>{canEdit ? 'Cancel' : 'Close'}</button>
              {canEdit && (
                <button type="submit" className="legacy-btn legacy-btn-success" disabled={saving}>
                  <Icon className="ti ti-check" /> {saving ? 'Saving…' : 'Save'}
                </button>
              )}
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

// ── The books ────────────────────────────────────────────────────────

export default function AudioRecallPage() {
  const { can } = usePermission();
  const canEdit = can(PERMS.EBOOKS_EDIT);

  const [books, setBooks] = useState([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);

  const [batches, setBatches] = useState([]);
  const [batchId, setBatchId] = useState('');
  const [hasRecall, setHasRecall] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const searchKey = useDebouncedValue(searchInput.trim());

  // The book whose recall is open in the editor, or null.
  const [editing, setEditing] = useState(null);

  const [toasts, setToasts] = useState([]);
  const toastIdRef = useRef(0);
  // Only the newest request may fill the list.
  const requestRef = useRef(0);
  const pageSize = 20;

  const showToast = useCallback((type, title, message) => {
    const id = toastIdRef.current + 1;
    toastIdRef.current = id;
    setToasts((cur) => [...cur, { id, type, title, message }]);
    window.setTimeout(() => setToasts((cur) => cur.filter((t) => t.id !== id)), 4500);
  }, []);

  useEffect(() => {
    // The course filter is a convenience: the list works without it.
    listAllBatches().then(setBatches).catch(() => setBatches([]));
  }, []);

  const loadBooks = useCallback(async () => {
    const request = requestRef.current + 1;
    requestRef.current = request;
    setLoading(true);
    setLoadError(null);
    try {
      const { items, meta } = await listAudioRecalls({ page, size: pageSize, batchId, searchKey, hasRecall });
      if (requestRef.current !== request) return;
      const last = Number(meta.last_page) || 1;
      if (items.length === 0 && page > last) { setPage(last); return; }
      setBooks(items);
      setTotal(Number(meta.total) || 0);
      setTotalPages(last);
    } catch (error) {
      if (requestRef.current !== request) return;
      setLoadError(apiError(error, 'The books could not be loaded.').message);
    } finally {
      if (requestRef.current === request) setLoading(false);
    }
  }, [page, batchId, searchKey, hasRecall]);

  useEffect(() => { loadBooks(); }, [loadBooks]);
  useEffect(() => { setPage(1); }, [batchId, searchKey, hasRecall]);

  const handleSaved = (saved, wasEdit) => {
    setEditing(null);
    const count = saved.recall.chapters.length;
    showToast('success', wasEdit ? 'Audio Recall updated' : 'Audio Recall added',
      count === 0 ? 'It has no chapters yet, so students will not see it.'
        : `“${saved.recall.title}” has ${plural(count, 'chapter')}.`);
    loadBooks();
  };

  const handleToggle = async (book) => {
    const turnOn = book.recall.status !== STATUS_ON;
    try {
      // The chapters go back exactly as they are; only the switch changes.
      await saveAudioRecall(book.bookId, {
        title: book.recall.title,
        status: turnOn ? STATUS_ON : STATUS_OFF,
        chapters: book.recall.chapters.map(({ id, title, ebookChapterId, sourceType, link, durationSec, levelsUrl }) => ({
          id, title, sourceType, link,
          ...(ebookChapterId ? { ebookChapterId } : {}),
          ...(durationSec ? { durationSec } : {}),
          ...(levelsUrl ? { levelsUrl } : {}),
        })),
      });
      showToast('success', turnOn ? 'Switched on' : 'Switched off',
        turnOn ? `Students can hear “${book.recall.title}” again.` : `“${book.recall.title}” is hidden from students.`);
      loadBooks();
    } catch (error) {
      showToast('error', 'Not changed', apiError(error, 'The Audio Recall could not be changed.').message);
    }
  };

  const handleRemove = async (book) => {
    const confirmed = await confirmDialog({
      title: 'Remove Audio Recall',
      message: `“${book.recall.title}” and its ${plural(book.recall.chapters.length, 'chapter')} will be removed from “${book.bookTitle}”. The book itself stays.`,
      confirmLabel: 'Remove',
      confirmIcon: 'ti-trash',
      danger: true,
    });
    if (!confirmed) return;
    try {
      await deleteAudioRecall(book.bookId);
      showToast('success', 'Audio Recall removed', `“${book.bookTitle}” no longer has one.`);
      loadBooks();
    } catch (error) {
      showToast('error', 'Not removed', apiError(error, 'The Audio Recall could not be removed.').message);
    }
  };

  const courseOptions = useMemo(
    () => [{ value: '', label: 'All Courses' }, ...batches.map((b) => ({ value: String(b.id), label: b.name }))],
    [batches],
  );
  const filtered = Boolean(searchKey || batchId || hasRecall);
  const clearFilters = () => { setSearchInput(''); setBatchId(''); setHasRecall(''); };
  const start = (page - 1) * pageSize;

  return (
    <section className="quiz-listing-page data-table-page eb-page ar-page">
      <ToastRegion toasts={toasts} onDismiss={(id) => setToasts((cur) => cur.filter((t) => t.id !== id))} />

      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="ti ti-headphones" /></span>
          <div>
            <h2>Audio Recall</h2>
            <p>Audio revision for each eBook: which YouTube video or MP3 goes with which chapter.</p>
          </div>
        </div>
      </div>

      <div className="filter-bar">
        <div className="search-wrapper">
          <Icon className={`ti ${searchInput ? 'ti-close' : 'ti-search'}`} onClick={() => setSearchInput('')} />
          <input type="text" className="search-input" placeholder="Search books by title..." value={searchInput} onChange={(e) => setSearchInput(e.target.value)} />
        </div>
        <FilterDropdown label="All Courses" value={batchId} options={courseOptions} ariaLabel="Filter by course" onChange={setBatchId} />
        <FilterDropdown label="All Books" value={hasRecall} options={RECALL_OPTIONS} ariaLabel="Filter by Audio Recall" onChange={setHasRecall} />
        {filtered ? (
          <button type="button" className="payments-clear-btn" onClick={clearFilters}><Icon className="ti ti-close" /> Clear</button>
        ) : null}
      </div>

      {loadError ? (
        <div className="eb-state" role="alert">
          <Icon className="ti ti-alert" />
          <h3>Books could not be loaded</h3>
          <p>{loadError}</p>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={loadBooks}>Try Again</button>
        </div>
      ) : !loading && books.length === 0 ? (
        <div className="eb-state">
          <Icon className="ti ti-headphones" />
          {filtered ? (
            <>
              <h3>No matching books</h3>
              <p>{batchId ? 'This course has no eBooks that match. Give it a book on the eBooks page first.' : 'Try a different search or filter.'}</p>
            </>
          ) : (
            <>
              <h3>No eBooks yet</h3>
              <p>An Audio Recall goes with an eBook. Add a book on the eBooks page first.</p>
            </>
          )}
        </div>
      ) : (
        <div className="students-table-container">
          <table className={`students-table ${loading ? 'thead-loading' : ''}`}>
            <thead>
              <tr>
                <th>Book</th>
                <th>Courses</th>
                <th>Audio Recall</th>
                <th>Status</th>
                <th>Updated</th>
                <th className="eb-action-column">Actions</th>
              </tr>
            </thead>
            {loading ? <SkeletonRows columns={6} /> : (
              <tbody>
                {books.map((book) => {
                  const recall = book.recall;
                  const on = recall?.status === STATUS_ON;
                  const count = recall?.chapters.length || 0;
                  const videos = recall?.chapters.filter((c) => c.sourceType === SOURCE_YOUTUBE).length || 0;
                  return (
                    <tr key={book.bookId}>
                      <td>
                        <div className="eb-cell-book">
                          <Cover url={book.coverURL} title={book.bookTitle} />
                          <div className="eb-cell-book-text">
                            <span className="eb-book-title">{book.bookTitle}</span>
                            <div className="eb-subtext">{plural(book.bookChapters.length, 'chapter')}{book.bookStatus === STATUS_ON ? '' : ' · Book switched off'}</div>
                          </div>
                        </div>
                      </td>
                      <td>
                        {book.batches.length === 0
                          ? <span className="eb-muted">Not given to a course</span>
                          : (
                            <>
                              {book.batches.slice(0, 2).map((b) => <div key={b.batchId}>{b.batchName}</div>)}
                              {book.batches.length > 2 && <div className="eb-subtext" title={book.batches.slice(2).map((b) => b.batchName).join(', ')}>and {book.batches.length - 2} more</div>}
                            </>
                          )}
                      </td>
                      <td>
                        {recall ? (
                          <>
                            {recall.title}
                            <div className="eb-subtext">
                              {count === 0 ? 'No chapters yet' : `${plural(count, 'chapter')}: ${[videos ? plural(videos, 'video') : '', count - videos ? `${count - videos} MP3` : ''].filter(Boolean).join(', ')}`}
                            </div>
                          </>
                        ) : <span className="eb-muted">Not set up</span>}
                      </td>
                      <td>
                        {recall
                          ? <span className={`status-pill ${on ? 'status-active' : 'status-inactive'}`}>{on ? 'On' : 'Off'}</span>
                          : <span className="eb-muted">—</span>}
                      </td>
                      <td>{recall ? formatDate(recall.lastUpdatedAt) : <span className="eb-muted">—</span>}</td>
                      <td className="eb-action-column">
                        <div className="eb-row-actions">
                          <button type="button" className="legacy-btn legacy-btn-small legacy-btn-default" onClick={() => setEditing(book)}>
                            <Icon className={`ti ${recall ? (canEdit ? 'ti-pencil' : 'ti-eye') : 'ti-plus'}`} /> {recall ? (canEdit ? 'Edit' : 'View') : (canEdit ? 'Set Up' : 'View')}
                          </button>
                          {canEdit && recall && (
                            <>
                              <button type="button" className="legacy-btn legacy-btn-small legacy-btn-default" onClick={() => handleToggle(book)}>
                                <Icon className="ti ti-power-off" /> {on ? 'Switch Off' : 'Switch On'}
                              </button>
                              <button type="button" className="eb-icon-btn" title="Remove Audio Recall" aria-label={`Remove the Audio Recall of ${book.bookTitle}`} onClick={() => handleRemove(book)}>
                                <Icon className="ti ti-trash" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            )}
          </table>
          {!loading && total > pageSize && (
            <div className="pagination-container">
              <div className="pagination-info">
                <span>Showing {start + 1} to {Math.min(start + pageSize, total)} of {total} books</span>
              </div>
              <div className="pagination-controls">
                <button type="button" className="pagination-btn" disabled={page === 1} onClick={() => setPage(page - 1)}>
                  <Icon className="ti ti-angle-left" /> Previous
                </button>
                <span className="pagination-ellipsis">Page {page} of {totalPages}</span>
                <button type="button" className="pagination-btn" disabled={page >= totalPages} onClick={() => setPage(page + 1)}>
                  Next <Icon className="ti ti-angle-right" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {editing && (
        <RecallEditor
          key={editing.bookId}
          bookId={editing.bookId}
          canEdit={canEdit}
          onClose={() => setEditing(null)}
          onSaved={handleSaved}
          showToast={showToast}
        />
      )}
    </section>
  );
}
