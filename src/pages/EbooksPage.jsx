import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import DateInput from '../components/DatePicker';
import { apiError } from '../lib/api';
import { Can, usePermission } from '../lib/userStore';
import { PERMS } from '../lib/permissions';
import {
  COVER_ACCEPT,
  MAX_AUTHOR_LENGTH,
  MAX_CHAPTERS,
  MAX_PAGE_COUNT,
  MAX_PASSWORD_LENGTH,
  MAX_TITLE_LENGTH,
  MAX_URL_LENGTH,
  STATUS_OFF,
  STATUS_ON,
  chapterOverlaps,
  chapterProblem,
  createEbook,
  dateInputToExpiry,
  deleteEbook,
  formatBytes,
  formatDate,
  formatExpiry,
  formatReadingTime,
  hasNoExpiry,
  grantEbookToBatch,
  isExpired,
  listAllBatches,
  listEbookBatches,
  listEbookStudents,
  listEbooks,
  restoreEbookStudent,
  revokeEbookFromBatch,
  revokeEbookStudent,
  setEbookStatus,
  sortChaptersByPage,
  updateEbook,
  uploadEbookCover,
  uploadEbookFile,
  validateEbookCover,
  validateEbookPdf,
} from '../lib/ebooksApi';
import { countPdfPages } from '../lib/pdfCompress';
import useDebouncedValue from '../hooks/useDebouncedValue';
import { confirmDialog } from '../components/DialogHost';
import FilterDropdown from '../components/FilterDropdown';
import ActionMenu from '../components/ActionMenu';
import Icon from '../components/Icon';
import NoMatches from '../components/NoMatches';
import SearchBar from '../components/SearchBar';
import './EbooksPage.css';
import Select from '../components/Select';
import { instituteDay, instituteToday } from '../lib/instituteTime';
import { formatPhone } from '../lib/phone';
import { useToast } from '../lib/toast';

const STATUS_OPTIONS = [
  { value: '', label: 'All Books' },
  { value: String(STATUS_ON), label: 'Switched on' },
  { value: String(STATUS_OFF), label: 'Switched off' },
];

const STUDENT_STATUS_OPTIONS = [
  { value: '', label: 'All Students' },
  { value: '1', label: 'Has the book' },
  { value: '0', label: 'Revoked' },
];

const plural = (n, word) => `${n} ${word}${Number(n) === 1 ? '' : 's'}`;

// Standard 7-slot pagination window with '…' ellipsis, shared across pages.
function getPageNumbers(currentPage, totalPages) {
  const pages = [];
  if (totalPages <= 7) {
    for (let i = 1; i <= totalPages; i += 1) pages.push(i);
    return pages;
  }
  pages.push(1);
  if (currentPage > 4) pages.push('...');
  const start = Math.max(2, currentPage - 1);
  const end = Math.min(totalPages - 1, currentPage + 1);
  for (let i = start; i <= end; i += 1) pages.push(i);
  if (currentPage < totalPages - 3) pages.push('...');
  pages.push(totalPages);
  return pages;
}

function Pagination({ page, pageSize, total, totalPages, onPage, onPageSize }) {
  const start = (page - 1) * pageSize;
  return (
    <div className="pagination-container">
      <div className="pagination-info">
        <span>Showing {start + 1} to {Math.min(start + pageSize, total)} of {total} entries</span>
        <Select className="page-size-select" value={pageSize} onChange={(e) => onPageSize(Number(e.target.value))}>
          {[10, 20, 50, 100].map((s) => <option key={s} value={s}>Show {s}</option>)}
        </Select>
      </div>
      <div className="pagination-controls">
        <button type="button" className="pagination-btn" disabled={page === 1} onClick={() => onPage(Math.max(1, page - 1))}>
          <Icon className="ti ti-angle-left" /> Previous
        </button>
        {getPageNumbers(page, totalPages).map((n, i) => (
          n === '...'
            ? <span key={`el-${i}`} className="pagination-ellipsis">…</span>
            : <button key={n} type="button" className={`pagination-btn ${page === n ? 'active' : ''}`} onClick={() => onPage(n)}>{n}</button>
        ))}
        <button type="button" className="pagination-btn" disabled={page >= totalPages} onClick={() => onPage(Math.min(totalPages, page + 1))}>
          Next <Icon className="ti ti-angle-right" />
        </button>
      </div>
    </div>
  );
}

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

// A cover that cannot be loaded shows the book icon, never a broken image.
function Cover({ url, title, className = '' }) {
  const [failedUrl, setFailedUrl] = useState('');
  return (
    <span className={`eb-cover ${className}`.trim()}>
      {url && url !== failedUrl ? <img src={url} alt={title ? `Cover of ${title}` : 'Cover'} loading="lazy" onError={() => setFailedUrl(url)} /> : <Icon className="ti ti-book-open" />}
    </span>
  );
}

// ── Add / edit a book ────────────────────────────────────────────────

function isHttpsLink(value) {
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

let chapterKey = 0;
const newChapter = (chapter = {}) => {
  chapterKey += 1;
  return {
    key: chapterKey,
    title: chapter.title ?? '',
    startPage: chapter.startPage != null ? String(chapter.startPage) : '',
    endPage: chapter.endPage != null ? String(chapter.endPage) : '',
  };
};

const digitsOnly = (value) => value.replace(/\D/g, '');

// What the form holds, as text, to tell whether anything was typed or changed.
const formSnapshot = (form, chapters) => JSON.stringify([
  form.title, form.author, form.contentURL, form.coverURL, form.pageCount, form.password,
  chapters.map((c) => [c.title, c.startPage, c.endPage]),
]);

function BookFormModal({ book, canUploadFile, onClose, onSaved, showToast }) {
  const [form, setForm] = useState(() => ({
    title: book?.title || '',
    author: book?.author || '',
    contentURL: book?.contentURL || '',
    coverURL: book?.coverURL || '',
    pageCount: book?.pageCount ? String(book.pageCount) : '',
    password: '',
  }));
  const [removePassword, setRemovePassword] = useState(false);
  const [chapters, setChapters] = useState(() => (book?.chapterConfig || []).map(newChapter));
  const [pdfFile, setPdfFile] = useState(null);
  const [coverFile, setCoverFile] = useState(null);
  const [coverPreview, setCoverPreview] = useState(null);
  // The address of a cover that could not be shown.
  const [failedCover, setFailedCover] = useState('');
  const [errors, setErrors] = useState({});
  const [chapterErrors, setChapterErrors] = useState({});
  const [dragging, setDragging] = useState(false);
  // null, or what the save is doing: 'pdf' | 'cover' | 'saving'.
  const [phase, setPhase] = useState(null);
  const [progress, setProgress] = useState(0);
  const pdfInputRef = useRef(null);
  const coverInputRef = useRef(null);
  const saving = phase !== null;
  // Whether the page count on screen was read from the picked PDF.
  const [pagesFromPdf, setPagesFromPdf] = useState(false);
  // While the picked PDF's pages are being counted; only the latest pick counts.
  const [readingPages, setReadingPages] = useState(false);
  const pickRef = useRef(0);

  // Closing asks first when something was typed, picked or changed. Cancel,
  // the X, a click outside and Escape (which presses the X) all come here.
  const initialRef = useRef(null);
  if (initialRef.current === null) initialRef.current = formSnapshot(form, chapters);
  const dirty = Boolean(pdfFile || coverFile || removePassword) || formSnapshot(form, chapters) !== initialRef.current;
  const askingRef = useRef(false);
  const requestClose = async () => {
    if (saving || askingRef.current) return;
    if (!dirty) { onClose(); return; }
    askingRef.current = true;
    const discard = await confirmDialog({
      title: 'Discard changes?',
      message: book
        ? `Your changes to “${book.title}” have not been saved.`
        : 'This book has not been saved. What you entered will be lost.',
      confirmLabel: 'Discard',
      cancelLabel: 'Keep Editing',
      danger: true,
    });
    askingRef.current = false;
    if (discard) onClose();
  };

  // The page count belongs to the PDF. With the same file as before it is the
  // stored one; with a picked PDF it is what was read from it. It is typed
  // only when the PDF could not be read, or for a pasted link.
  const sameFile = Boolean(book) && !pdfFile && form.contentURL.trim() === (book.contentURL || '');
  const pageCountLocked = sameFile || readingPages || pagesFromPdf;

  useEffect(() => {
    if (!coverFile) { setCoverPreview(null); return undefined; }
    const url = URL.createObjectURL(coverFile);
    setCoverPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [coverFile]);

  const shownCover = coverPreview || form.coverURL;

  const setField = (key, value) => {
    setForm((cur) => ({ ...cur, [key]: value }));
    setErrors((cur) => ({ ...cur, [key]: undefined }));
  };

  const pickPdf = async (picked) => {
    if (!picked) return;
    const problem = validateEbookPdf(picked);
    if (problem) {
      setErrors((cur) => ({ ...cur, contentURL: problem }));
      return;
    }
    pickRef.current += 1;
    const pick = pickRef.current;
    setPdfFile(picked);
    setPagesFromPdf(false);
    setReadingPages(true);
    // The last file's page count is not this one's.
    setField('pageCount', '');
    setErrors((cur) => ({ ...cur, contentURL: undefined }));
    try {
      const pages = await countPdfPages(picked);
      if (pick === pickRef.current && pages > 0) {
        setField('pageCount', String(pages));
        setPagesFromPdf(true);
      }
    } catch {
      // Not readable here (damaged or unusual file): the page count is typed in.
    } finally {
      if (pick === pickRef.current) setReadingPages(false);
    }
  };

  const removePdf = () => {
    pickRef.current += 1;
    setReadingPages(false);
    setPdfFile(null);
    setPagesFromPdf(false);
    // Back to the book's own file, and so to its own page count.
    setField('pageCount', book?.pageCount ? String(book.pageCount) : '');
  };

  const pickCover = (picked) => {
    if (!picked) return;
    const problem = validateEbookCover(picked);
    if (problem) {
      setErrors((cur) => ({ ...cur, coverURL: problem }));
      return;
    }
    setCoverFile(picked);
    setErrors((cur) => ({ ...cur, coverURL: undefined }));
  };

  const removeCover = () => {
    setCoverFile(null);
    setField('coverURL', '');
  };

  const setChapter = (key, field, value) => {
    setChapters((cur) => cur.map((c) => (c.key === key ? { ...c, [field]: value } : c)));
    setChapterErrors((cur) => ({ ...cur, [key]: undefined }));
  };

  // The form scrolls, so a message may be out of sight from the Save button.
  const formRef = useRef(null);
  const showFirstError = () => window.setTimeout(() => {
    formRef.current?.querySelector('.eb-field-error')?.scrollIntoView({ block: 'center' });
  }, 0);

  const validate = () => {
    const found = {};
    if (!form.title.trim()) found.title = 'Enter a title.';
    if (!pdfFile) {
      const url = form.contentURL.trim();
      if (!url) found.contentURL = 'Upload the PDF.';
      else if (!isHttpsLink(url)) found.contentURL = 'Enter a full link starting with https://';
    }
    const pages = Number(form.pageCount);
    if (!form.pageCount) found.pageCount = 'Enter the number of pages.';
    else if (!Number.isInteger(pages) || pages < 1 || pages > MAX_PAGE_COUNT) found.pageCount = `Enter a number from 1 to ${MAX_PAGE_COUNT}.`;

    const foundChapters = {};
    chapters.forEach((chapter) => {
      const problem = chapterProblem(chapter, found.pageCount ? 0 : pages);
      if (problem) foundChapters[chapter.key] = problem;
    });
    Object.entries(chapterOverlaps(chapters)).forEach(([key, problem]) => {
      if (!foundChapters[key]) foundChapters[key] = problem;
    });
    return { found, foundChapters };
  };

  const submit = async (event) => {
    event.preventDefault();
    if (saving || readingPages) return;
    const { found, foundChapters } = validate();
    setErrors(found);
    setChapterErrors(foundChapters);
    if (Object.keys(found).length > 0 || Object.keys(foundChapters).length > 0) { showFirstError(); return; }

    const ordered = sortChaptersByPage(chapters);
    setChapters(ordered);
    try {
      // Uploaded only now, so a cancelled form leaves nothing behind on Bunny.
      // Each link is kept once uploaded, so a failed save does not upload twice.
      let contentURL = form.contentURL.trim();
      if (pdfFile) {
        setPhase('pdf');
        setProgress(0);
        contentURL = await uploadEbookFile(pdfFile, { onProgress: setProgress });
        setPdfFile(null);
        setForm((cur) => ({ ...cur, contentURL }));
      }
      let coverURL = form.coverURL;
      if (coverFile) {
        setPhase('cover');
        coverURL = await uploadEbookCover(coverFile);
        setCoverFile(null);
        setForm((cur) => ({ ...cur, coverURL }));
      }

      setPhase('saving');
      const payload = {
        title: form.title.trim(),
        author: form.author.trim() || null,
        contentURL,
        coverURL: coverURL || null,
        pageCount: Number(form.pageCount),
        chapterConfig: ordered.map((c) => ({
          title: c.title.trim(),
          startPage: Number(c.startPage),
          endPage: Number(c.endPage),
        })),
      };
      // Left out, the stored password stays; null clears it.
      if (removePassword) payload.pdfPassword = null;
      else if (form.password) payload.pdfPassword = form.password;

      const saved = book ? await updateEbook(book.id, payload) : await createEbook(payload);
      onSaved(saved, Boolean(book));
    } catch (error) {
      const { message, fields } = apiError(error, 'The book could not be saved.');
      if (fields) {
        const nextErrors = {};
        const nextChapterErrors = {};
        Object.entries(fields).forEach(([key, value]) => {
          const text = Array.isArray(value) ? value[0] : String(value);
          const chapterMatch = key.match(/^chapterConfig\.(\d+)/);
          if (chapterMatch && ordered[Number(chapterMatch[1])]) nextChapterErrors[ordered[Number(chapterMatch[1])].key] = text;
          else if (key === 'pdfPassword') nextErrors.password = text;
          else if (key === 'file') nextErrors.contentURL = text;
          else if (key === 'image') nextErrors.coverURL = text;
          else nextErrors[key] = text;
        });
        setErrors(nextErrors);
        setChapterErrors(nextChapterErrors);
        showFirstError();
      }
      showToast('error', 'Not saved', message);
      setPhase(null);
    }
  };

  const savingLabel = phase === 'pdf' ? `Uploading PDF… ${progress}%`
    : phase === 'cover' ? 'Uploading cover…'
      : 'Saving…';

  return (
    <div className="legacy-modal-backdrop active is-drawer drawer-wide" onClick={requestClose}>
      <div className="legacy-modal-dialog legacy-large" role="dialog" aria-modal="true" aria-labelledby="eb-form-title" onClick={(e) => e.stopPropagation()}>
        <div className="legacy-modal-header">
          <h3 id="eb-form-title"><Icon className="ti ti-book-open" /> {book ? 'Edit Book' : 'Add Book'}</h3>
          <button type="button" className="legacy-modal-close" aria-label="Close" onClick={requestClose} disabled={saving}>
            <Icon className="ti ti-close" />
          </button>
        </div>
        <form ref={formRef} className="form-modal eb-modal-form" onSubmit={submit} noValidate>
          <div className="legacy-modal-body">
            {book && book.fileProtected === false && (
              <p className="eb-off-note eb-unprotected-note" role="alert">
                <Icon className="ti ti-alert" /> This book’s PDF is not protected: anyone who has its link can open it without signing in.
                {canUploadFile
                  ? ' To fix it, upload the PDF again here and save. The new copy is kept in the private book storage and the public one is removed.'
                  : ' It can be fixed by uploading the PDF again, once the technical team has set up the private book storage on this server.'}
              </p>
            )}
            {!canUploadFile && (
              <p className="eb-off-note eb-unprotected-note" role="alert">
                <Icon className="ti ti-alert" /> Book storage is not set up on this server, so a PDF cannot be uploaded. Books are kept in a private storage that nobody can open by link; ask the technical team to set it up.
              </p>
            )}
            <div className="eb-composer">
              <div className="eb-cover-column">
                <span className="eb-field-label">Cover</span>
                <button
                  type="button"
                  className={`eb-dropzone ${shownCover && shownCover !== failedCover ? 'has-image' : ''} ${dragging ? 'dragging' : ''} ${errors.coverURL ? 'invalid' : ''}`}
                  onClick={() => coverInputRef.current?.click()}
                  onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={(e) => { e.preventDefault(); setDragging(false); pickCover(e.dataTransfer.files?.[0]); }}
                  disabled={saving}
                >
                  {shownCover && shownCover === failedCover ? (
                    <>
                      <Icon className="ti ti-image" />
                      <span>The cover could not be loaded</span>
                      <small>Choose a new one to replace it</small>
                    </>
                  ) : shownCover ? (
                    <>
                      <img src={shownCover} alt="Cover preview" onError={() => setFailedCover(shownCover)} />
                      <span className="eb-dropzone-change">Change</span>
                    </>
                  ) : (
                    <>
                      <Icon className="ti ti-image" />
                      <span>Add a cover (optional)</span>
                      <small>A4 portrait (21 : 29.7). JPEG, PNG or WebP, up to 5 MB</small>
                    </>
                  )}
                </button>
                <input
                  ref={coverInputRef}
                  type="file"
                  accept={COVER_ACCEPT}
                  className="eb-file-input"
                  onChange={(e) => { pickCover(e.target.files?.[0]); e.target.value = ''; }}
                />
                {shownCover && <button type="button" className="eb-link" onClick={removeCover} disabled={saving}>Remove cover</button>}
                {errors.coverURL && <span className="eb-field-error">{errors.coverURL}</span>}
              </div>

              <div className="eb-fields">
                <div className="eb-field">
                  <label htmlFor="eb-title">Title</label>
                  <input id="eb-title" value={form.title} maxLength={MAX_TITLE_LENGTH} onChange={(e) => setField('title', e.target.value)} />
                  {errors.title && <span className="eb-field-error">{errors.title}</span>}
                </div>

                <div className="eb-field">
                  <label htmlFor="eb-author">Author (optional)</label>
                  <input id="eb-author" value={form.author} maxLength={MAX_AUTHOR_LENGTH} onChange={(e) => setField('author', e.target.value)} />
                  {errors.author && <span className="eb-field-error">{errors.author}</span>}
                </div>

                <div className="eb-field">
                  <label htmlFor="eb-content-url">PDF</label>
                  {pdfFile ? (
                    <div className="eb-picked-file">
                      <Icon className="fa fa-file-pdf-o" />
                      <span className="eb-picked-name" title={pdfFile.name}>{pdfFile.name}</span>
                      <span className="eb-muted">{formatBytes(pdfFile.size)}</span>
                      <button type="button" className="eb-link" onClick={removePdf} disabled={saving}>Remove</button>
                    </div>
                  ) : (
                    <div className="eb-pdf-row">
                      <input
                        id="eb-content-url"
                        type="url"
                        inputMode="url"
                        placeholder="Upload the PDF, or paste a link in the private book storage"
                        value={form.contentURL}
                        maxLength={MAX_URL_LENGTH}
                        onChange={(e) => { setPagesFromPdf(false); setField('contentURL', e.target.value); }}
                      />
                      <span className="eb-muted">or</span>
                      <button
                        type="button"
                        className="legacy-btn legacy-btn-default"
                        onClick={() => pdfInputRef.current?.click()}
                        disabled={saving || !canUploadFile}
                        title={canUploadFile ? undefined : 'Book storage is not set up on this server'}
                      >
                        <Icon className="ti ti-upload" /> Upload PDF
                      </button>
                    </div>
                  )}
                  <input
                    ref={pdfInputRef}
                    type="file"
                    accept="application/pdf,.pdf"
                    className="eb-file-input"
                    onChange={(e) => { pickPdf(e.target.files?.[0]); e.target.value = ''; }}
                  />
                  {errors.contentURL
                    ? <span className="eb-field-error">{errors.contentURL}</span>
                    : (
                      <span className="eb-field-hint">
                        {pdfFile ? 'Uploaded when you save, to the private book storage. ' : 'A PDF of up to 100 MB. A link anyone can open is not accepted. '}
                        {book ? 'A different PDF makes the app download the book again.' : ''}
                      </span>
                    )}
                </div>

                <div className="eb-field-row">
                  <div className="eb-field">
                    <label htmlFor="eb-page-count">Pages</label>
                    <input
                      id="eb-page-count"
                      inputMode="numeric"
                      value={form.pageCount}
                      maxLength={4}
                      readOnly={pageCountLocked}
                      aria-readonly={pageCountLocked || undefined}
                      aria-describedby="eb-page-count-help"
                      onChange={(e) => setField('pageCount', digitsOnly(e.target.value))}
                    />
                    {errors.pageCount && <span className="eb-field-error">{errors.pageCount}</span>}
                    <span id="eb-page-count-help" className="eb-field-hint">
                      {readingPages ? 'Counting the pages of the PDF…'
                        : pagesFromPdf ? 'Read from the PDF.'
                        : pdfFile ? 'The page count could not be read from this PDF. Type it in.'
                          : sameFile ? 'Comes from the PDF. Upload the PDF again to change it.'
                            : 'Read from the PDF when you upload one.'}
                      {' '}Chapters cannot go past it.
                    </span>
                  </div>
                  <div className="eb-field">
                    <label htmlFor="eb-password">PDF password (optional)</label>
                    <input
                      id="eb-password"
                      type="password"
                      autoComplete="new-password"
                      placeholder={book?.hasPassword && !removePassword ? 'Saved. Type to replace it' : ''}
                      value={form.password}
                      maxLength={MAX_PASSWORD_LENGTH}
                      disabled={removePassword}
                      onChange={(e) => setField('password', e.target.value)}
                    />
                    {errors.password && <span className="eb-field-error">{errors.password}</span>}
                  </div>
                </div>
                <span className="eb-field-hint">
                  Only for a PDF that asks for a password to open. It is stored encrypted and never shown again.
                </span>
                {book?.hasPassword && (
                  <label className="eb-check">
                    <input
                      type="checkbox"
                      checked={removePassword}
                      onChange={(e) => { setRemovePassword(e.target.checked); if (e.target.checked) setField('password', ''); }}
                    />
                    <span>Remove the saved password</span>
                  </label>
                )}
              </div>
            </div>

            <div className="eb-chapters">
              <div className="eb-chapters-head">
                <span className="eb-field-label">Chapters ({chapters.length})</span>
                <span className="eb-chapters-actions">
                  <button type="button" className="eb-link" onClick={() => setChapters((cur) => sortChaptersByPage(cur))} disabled={saving || chapters.length < 2}>
                    <Icon className="ti ti-exchange-vertical" /> Sort by page
                  </button>
                  <button type="button" className="eb-link" onClick={() => setChapters((cur) => [...cur, newChapter()])} disabled={saving || chapters.length >= MAX_CHAPTERS}>
                    <Icon className="ti ti-plus" /> Add chapter
                  </button>
                </span>
              </div>
              {chapters.length === 0 ? (
                <p className="eb-muted eb-chapters-empty">No chapters. The app then shows the book without a contents list.</p>
              ) : (
                <div className="eb-chapter-list">
                  <div className="eb-chapter-row eb-chapter-labels" aria-hidden="true">
                    <span>Title</span><span>Start page</span><span>End page</span><span />
                  </div>
                  {chapters.map((chapter, index) => (
                    <React.Fragment key={chapter.key}>
                      <div className={`eb-chapter-row ${chapterErrors[chapter.key] ? 'invalid' : ''}`}>
                        <input
                          aria-label={`Chapter ${index + 1} title`}
                          value={chapter.title}
                          maxLength={MAX_TITLE_LENGTH}
                          onChange={(e) => setChapter(chapter.key, 'title', e.target.value)}
                        />
                        <input
                          aria-label={`Chapter ${index + 1} start page`}
                          inputMode="numeric"
                          value={chapter.startPage}
                          maxLength={4}
                          onChange={(e) => setChapter(chapter.key, 'startPage', digitsOnly(e.target.value))}
                        />
                        <input
                          aria-label={`Chapter ${index + 1} end page`}
                          inputMode="numeric"
                          value={chapter.endPage}
                          maxLength={4}
                          onChange={(e) => setChapter(chapter.key, 'endPage', digitsOnly(e.target.value))}
                        />
                        <button
                          type="button"
                          className="eb-icon-btn"
                          title="Remove chapter"
                          aria-label={`Remove chapter ${index + 1}`}
                          onClick={() => setChapters((cur) => cur.filter((c) => c.key !== chapter.key))}
                          disabled={saving}
                        >
                          <Icon className="ti ti-trash" />
                        </button>
                      </div>
                      {chapterErrors[chapter.key] && <span className="eb-field-error eb-chapter-error">{chapterErrors[chapter.key]}</span>}
                    </React.Fragment>
                  ))}
                </div>
              )}
              {errors.chapterConfig && <span className="eb-field-error">{errors.chapterConfig}</span>}
            </div>
          </div>
          <div className="legacy-modal-footer">
            <button type="button" className="legacy-btn legacy-btn-default" onClick={requestClose} disabled={saving}>Cancel</button>
            <button type="submit" className="legacy-btn legacy-btn-success" disabled={saving || readingPages}>
              <Icon className="ti ti-check" /> {saving ? savingLabel : (book ? 'Save Changes' : 'Add Book')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ── Who has a book ───────────────────────────────────────────────────

// Today on the institute's calendar, YYYY-MM-DD.
function todayInputValue() {
  return instituteToday();
}

function batchSubtitle(batch) {
  return [batch.prepJourneyType, batch.prepJourneyYear].filter(Boolean).join(' ');
}

function BatchesTab({ book, canEdit, batches, loading, loadError, onReload, onChanged, showToast }) {
  const [allBatches, setAllBatches] = useState([]);
  const [pickerError, setPickerError] = useState(null);
  const [batchId, setBatchId] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!canEdit) return undefined;
    let active = true;
    listAllBatches()
      .then((list) => { if (active) setAllBatches(list); })
      .catch((error) => { if (active) setPickerError(apiError(error, 'The batches could not be loaded.').message); });
    return () => { active = false; };
  }, [canEdit]);

  const given = useMemo(() => new Set(batches.filter((b) => b.status === 1).map((b) => String(b.batchId))), [batches]);
  const options = useMemo(
    () => allBatches.map((b) => ({ value: String(b.id), label: given.has(String(b.id)) ? `${b.label} (has the book)` : b.label })),
    [allBatches, given],
  );
  const alreadyGiven = given.has(batchId);
  // A typed date can be earlier than the picker's minimum.
  const expiryPast = Boolean(expiryDate) && expiryDate < todayInputValue();

  // A batch that has the book starts from its own end date, so updating it does
  // not drop that date unnoticed.
  const pickBatch = (value) => {
    const current = batches.find((b) => b.status === 1 && String(b.batchId) === value);
    setBatchId(value);
    setExpiryDate(current && !hasNoExpiry(current.expiry) && !isExpired(current.expiry) ? instituteDay(current.expiry) : '');
  };

  const grant = async () => {
    if (!batchId || expiryPast || busy) return;
    const name = allBatches.find((b) => String(b.id) === batchId)?.name || 'the batch';
    setBusy(true);
    try {
      const students = await grantEbookToBatch(book.id, Number(batchId), dateInputToExpiry(expiryDate));
      showToast('success', alreadyGiven ? 'Access updated' : 'Book given', `${plural(students, 'student')} in ${name} can read “${book.title}”.`);
      setBatchId('');
      setExpiryDate('');
      onChanged();
      onReload();
    } catch (error) {
      showToast('error', 'Not given', apiError(error, 'The book could not be given to the batch.').message);
    } finally {
      setBusy(false);
    }
  };

  const takeBack = async (batch) => {
    const confirmed = await confirmDialog({
      title: 'Take back book',
      message: `Students in ${batch.batchName || 'this batch'} will lose “${book.title}”, unless they also have it through another batch. Their highlights and progress are kept.`,
      confirmLabel: 'Take Back',
      danger: true,
    });
    if (!confirmed) return;
    setBusy(true);
    try {
      const students = await revokeEbookFromBatch(book.id, batch.batchId);
      showToast('success', 'Book taken back', `${plural(students, 'student')} lost access.`);
      onChanged();
      onReload();
    } catch (error) {
      showToast('error', 'Not taken back', apiError(error, 'The book could not be taken back.').message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {canEdit && (
        <div className="eb-grant">
          <div className="eb-field">
            <span className="eb-field-label">Give to a batch</span>
            <Select value={batchId} aria-label="Batch" disabled={Boolean(pickerError)} onChange={(e) => pickBatch(e.target.value)}>
              <option value="">{pickerError ? 'Batches unavailable' : 'Select a batch'}</option>
              {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </Select>
          </div>
          <div className="eb-field">
            <label htmlFor="eb-grant-expiry">Access ends (optional)</label>
            <DateInput
              id="eb-grant-expiry"
              type="date"
              min={todayInputValue()}
              value={expiryDate}
              aria-invalid={expiryPast || undefined}
              onChange={(e) => setExpiryDate(e.target.value)}
            />
          </div>
          <button type="button" className="legacy-btn legacy-btn-primary" onClick={grant} disabled={!batchId || busy || expiryPast}>
            <Icon className="ti ti-plus" /> {alreadyGiven ? 'Update Access' : 'Give Book'}
          </button>
          {expiryPast && <span className="eb-field-error eb-grant-note" role="alert">That end date has already passed. Pick today or a later date, or leave it empty for no end date.</span>}
          {pickerError && <span className="eb-field-error eb-grant-note">{pickerError}</span>}
          {!pickerError && alreadyGiven && (
            <span className="eb-field-hint eb-grant-note">This batch already has the book. Updating sets this end date for everyone in it (empty: no end date) and gives the book back to students it was revoked from.</span>
          )}
        </div>
      )}

      {loadError ? (
        <div className="eb-state" role="alert">
          <p>{loadError}</p>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={() => onReload(true)}><Icon className="ti ti-reload" /> Retry</button>
        </div>
      ) : !loading && batches.length === 0 ? (
        <div className="eb-state">
          <p>This book has not been given to any batch yet.</p>
        </div>
      ) : (
        <div className="students-table-container">
          <table className={`students-table ${loading ? 'thead-loading' : ''}`}>
            <thead>
              <tr>
                <th>Batch</th>
                <th>Students</th>
                <th>Access ends</th>
                <th>Status</th>
                <th>Given on</th>
                {canEdit && <th className="eb-action-column" aria-label="Actions" />}
              </tr>
            </thead>
            {loading ? <SkeletonRows rows={3} columns={canEdit ? 6 : 5} /> : (
              <tbody>
                {batches.map((batch) => (
                  <tr key={batch.batchId}>
                    <td>
                      <span>{batch.batchName || `Batch ${batch.batchId}`}</span>
                      {batchSubtitle(batch) && <div className="eb-subtext">{batchSubtitle(batch)}</div>}
                    </td>
                    <td>{batch.status === 1 ? batch.studentCount : '—'}</td>
                    <td>{batch.status === 1 ? formatExpiry(batch.expiry) : '—'}</td>
                    <td>
                      {batch.status !== 1 ? <span className="status-pill status-inactive">Taken back</span>
                        : isExpired(batch.expiry) ? <span className="status-pill status-warning">Ended</span>
                          : <span className="status-pill status-active">Given</span>}
                    </td>
                    <td>
                      {formatDate(batch.grantedAt)}
                      {batch.status !== 1 && <div className="eb-subtext">Taken back {formatDate(batch.lastUpdatedAt)}</div>}
                    </td>
                    {canEdit && (
                      <td className="eb-action-column">
                        <ActionMenu label="Batch actions" disabled={busy} items={[batch.status === 1 && { icon: 'ti-back-left', label: 'Take Back', danger: true, onClick: () => takeBack(batch) }]} />
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            )}
          </table>
        </div>
      )}
    </>
  );
}

function StudentsTab({ book, canEdit, batches, onChanged, showToast }) {
  const [students, setStudents] = useState([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [searchInput, setSearchInput] = useState('');
  const [batchId, setBatchId] = useState('');
  const [status, setStatus] = useState('');
  const [busyId, setBusyId] = useState(null);
  const searchKey = useDebouncedValue(searchInput.trim());
  const requestRef = useRef(0);

  const batchOptions = useMemo(
    () => [{ value: '', label: 'All Batches' }, ...batches.map((b) => ({ value: String(b.batchId), label: b.batchName || `Batch ${b.batchId}` }))],
    [batches],
  );

  const load = useCallback(async () => {
    const request = requestRef.current + 1;
    requestRef.current = request;
    setLoading(true);
    setLoadError(null);
    try {
      const { items, meta } = await listEbookStudents(book.id, { page, size: pageSize, batchId, status, searchKey });
      if (requestRef.current !== request) return;
      const last = Number(meta.last_page) || 1;
      // The page emptied (a filter, or its last student was revoked): step back to one that exists.
      if (items.length === 0 && page > last) { setPage(last); return; }
      setStudents(items);
      setTotal(Number(meta.total) || 0);
      setTotalPages(last);
    } catch (error) {
      if (requestRef.current !== request) return;
      setLoadError(apiError(error, 'The students could not be loaded.').message);
    } finally {
      if (requestRef.current === request) setLoading(false);
    }
  }, [book.id, page, pageSize, batchId, status, searchKey]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { setPage(1); }, [batchId, status, searchKey, pageSize]);

  const revoke = async (student) => {
    const confirmed = await confirmDialog({
      title: 'Revoke access',
      message: `${student.name || 'This student'} will lose “${book.title}”. Their highlights and progress are kept, and you can restore access later.`,
      confirmLabel: 'Revoke',
      danger: true,
    });
    if (!confirmed) return;
    setBusyId(student.candidateId);
    try {
      await revokeEbookStudent(book.id, student.candidateId);
      showToast('success', 'Access revoked', `${student.name || 'The student'} can no longer read the book.`);
      onChanged();
      load();
    } catch (error) {
      showToast('error', 'Not revoked', apiError(error, 'The access could not be revoked.').message);
    } finally {
      setBusyId(null);
    }
  };

  const restore = async (student) => {
    setBusyId(student.candidateId);
    try {
      await restoreEbookStudent(book.id, student.candidateId);
      showToast('success', 'Access restored', `${student.name || 'The student'} can read the book again.`);
      onChanged();
      load();
    } catch (error) {
      showToast('error', 'Not restored', apiError(error, 'The access could not be restored.').message);
    } finally {
      setBusyId(null);
    }
  };

  const filtered = Boolean(searchKey || batchId || status);
  const columns = canEdit ? 8 : 7;

  return (
    <>
      <div className="filter-bar">
        <SearchBar value={searchInput} onChange={setSearchInput} placeholder="Search students by name, email or mobile..." />
        <FilterDropdown label="All Batches" value={batchId} options={batchOptions} maxHeight="240px" ariaLabel="Filter by batch" onChange={setBatchId} />
        <FilterDropdown label="All Students" value={status} options={STUDENT_STATUS_OPTIONS} ariaLabel="Filter by status" onChange={setStatus} />
      </div>

      {loadError ? (
        <div className="eb-state" role="alert">
          <p>{loadError}</p>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={load}><Icon className="ti ti-reload" /> Retry</button>
        </div>
      ) : !loading && students.length === 0 ? (
        <div className="eb-state">
          {filtered
            ? <NoMatches what="students" search={searchKey} filtered={Boolean(batchId || status)} onClearSearch={() => setSearchInput('')} onClearFilters={() => { setBatchId(''); setStatus(''); }} />
            : <p>{batches.some((b) => b.status === 1) ? 'No student in the batches that have this book holds it.' : 'No student has this book yet. Give it to a batch first.'}</p>}
        </div>
      ) : (
        <div className="students-table-container">
          <table className={`students-table ${loading ? 'thead-loading' : ''}`}>
            <thead>
              <tr>
                <th>Student</th>
                <th>Batch</th>
                <th>Status</th>
                <th>Last page</th>
                <th>Pages completed</th>
                <th>Time spent</th>
                <th>Last read</th>
                {canEdit && <th className="eb-action-column" aria-label="Actions" />}
              </tr>
            </thead>
            {loading ? <SkeletonRows columns={columns} /> : (
              <tbody>
                {students.map((student) => {
                  const active = student.status === 1;
                  const opened = Number(student.lastReadAt) > 0;
                  return (
                    <tr key={`${student.candidateId}-${student.batchId}`}>
                      <td>
                        <span>{student.name || `Student ${student.candidateId}`}</span>
                        {student.email ? <div className="eb-subtext">{student.email}</div> : null}
                        {formatPhone(student) ? <div className="eb-subtext">{formatPhone(student)}</div> : null}
                      </td>
                      <td>{student.batchName || (Number(student.batchId) ? `Batch ${student.batchId}` : 'Given directly')}</td>
                      <td>
                        {!active ? <span className="status-pill status-inactive">Revoked</span>
                          : isExpired(student.expiry) ? <span className="status-pill status-warning">Ended</span>
                            : <span className="status-pill status-active">Has it</span>}
                        {active && <div className="eb-subtext eb-nowrap">{isExpired(student.expiry) ? 'Ended' : 'Ends'}: {formatExpiry(student.expiry)}</div>}
                      </td>
                      <td>{opened || student.lastPage ? student.lastPage : '—'}</td>
                      <td>{opened || student.pagesCompleted ? `${student.pagesCompleted} of ${book.pageCount}` : '—'}</td>
                      <td>{formatReadingTime(student.secondsSpent)}</td>
                      <td className="eb-nowrap">{opened ? formatDate(student.lastReadAt) : 'Not opened'}</td>
                      {canEdit && (
                        <td className="eb-action-column">
                          <ActionMenu label="Student actions" busy={busyId === student.candidateId} items={[active
                              ? { icon: 'ti-na', label: 'Revoke', danger: true, onClick: () => revoke(student) }
                              : { icon: 'ti-back-left', label: 'Restore', onClick: () => restore(student) }]} />
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            )}
          </table>
          {!loading && total > 0 && (
            <Pagination page={page} pageSize={pageSize} total={total} totalPages={totalPages} onPage={setPage} onPageSize={setPageSize} />
          )}
        </div>
      )}
    </>
  );
}

function AccessModal({ book, initialTab, canEdit, onClose, onChanged, showToast }) {
  const [tab, setTab] = useState(initialTab || 'batches');
  const [batches, setBatches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);

  // Quiet after a change; `showLoading` (Retry) shows the loading rows.
  const loadBatches = useCallback(async (showLoading = false) => {
    if (showLoading) setLoading(true);
    setLoadError(null);
    try {
      setBatches(await listEbookBatches(book.id));
    } catch (error) {
      setLoadError(apiError(error, 'The batches could not be loaded.').message);
    } finally {
      setLoading(false);
    }
  }, [book.id]);

  useEffect(() => { loadBatches(); }, [loadBatches]);

  const givenCount = batches.filter((b) => b.status === 1).length;

  return (
    <div className="legacy-modal-backdrop active" onClick={onClose}>
      <div className="legacy-modal-dialog legacy-xl eb-access-dialog" role="dialog" aria-modal="true" aria-labelledby="eb-access-title" onClick={(e) => e.stopPropagation()}>
        <div className="legacy-modal-header">
          <h3 id="eb-access-title"><Icon className="ti ti-user" /> Who has “{book.title}”</h3>
          <button type="button" className="legacy-modal-close" aria-label="Close" onClick={onClose}>
            <Icon className="ti ti-close" />
          </button>
        </div>
        <div className="legacy-modal-body form-modal eb-access-body">
          {book.status !== STATUS_ON && (
            <p className="eb-off-note"><Icon className="ti ti-alert" /> This book is switched off, so nobody can read it right now.</p>
          )}
          <div className="eb-tabs" role="tablist">
            <button type="button" role="tab" aria-selected={tab === 'batches'} className={`eb-tab ${tab === 'batches' ? 'active' : ''}`} onClick={() => setTab('batches')}>
              <Icon className="ti ti-layers" /> Batches {!loading && !loadError && <span className="eb-tab-count">{givenCount}</span>}
            </button>
            <button type="button" role="tab" aria-selected={tab === 'students'} className={`eb-tab ${tab === 'students' ? 'active' : ''}`} onClick={() => setTab('students')}>
              <Icon className="ti ti-user" /> Students
            </button>
          </div>
          {tab === 'batches' ? (
            <BatchesTab
              book={book}
              canEdit={canEdit}
              batches={batches}
              loading={loading}
              loadError={loadError}
              onReload={loadBatches}
              onChanged={onChanged}
              showToast={showToast}
            />
          ) : (
            <StudentsTab book={book} canEdit={canEdit} batches={batches} onChanged={onChanged} showToast={showToast} />
          )}
        </div>
      </div>
    </div>
  );
}

// ── The page ─────────────────────────────────────────────────────────

export default function EbooksPage() {
  const showToast = useToast();
  const { can } = usePermission();
  const canEdit = can(PERMS.EBOOKS_EDIT);

  const [books, setBooks] = useState([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  // False when the server has no private storage for book PDFs.
  const [canUploadFile, setCanUploadFile] = useState(true);

  const [searchInput, setSearchInput] = useState('');
  const [status, setStatus] = useState('');
  const searchKey = useDebouncedValue(searchInput.trim());

  // null = closed, {} = new book, a book = editing it.
  const [editing, setEditing] = useState(null);
  // null = closed, else { book, tab }.
  const [access, setAccess] = useState(null);
  const accessChangedRef = useRef(false);

  // Only the newest request may fill the list, so a slow response to an older
  // filter can't overwrite the current one.
  const requestRef = useRef(0);

  const loadBooks = useCallback(async () => {
    const request = requestRef.current + 1;
    requestRef.current = request;
    setLoading(true);
    setLoadError(null);
    try {
      const { items, meta } = await listEbooks({ page, size: pageSize, status, searchKey });
      if (requestRef.current !== request) return;
      const last = Number(meta.last_page) || 1;
      // The last row of the last page was deleted: step back to a page that exists.
      if (items.length === 0 && page > last) { setPage(last); return; }
      setBooks(items);
      setTotal(Number(meta.total) || 0);
      setTotalPages(last);
      setCanUploadFile(meta.canUploadFile !== false);
    } catch (error) {
      if (requestRef.current !== request) return;
      setLoadError(apiError(error, 'The books could not be loaded.').message);
    } finally {
      if (requestRef.current === request) setLoading(false);
    }
  }, [page, pageSize, status, searchKey]);

  useEffect(() => { loadBooks(); }, [loadBooks]);
  useEffect(() => { setPage(1); }, [status, searchKey, pageSize]);

  const handleSaved = (saved, wasEdit) => {
    setEditing(null);
    showToast('success', wasEdit ? 'Book updated' : 'Book added',
      wasEdit ? `“${saved.title}” was saved.` : `Give “${saved.title}” to a batch so students can read it.`);
    // Reload rather than patch: the book may no longer match the active filter.
    loadBooks();
  };

  const handleToggleStatus = async (book) => {
    const turnOn = book.status !== STATUS_ON;
    if (!turnOn) {
      const confirmed = await confirmDialog({
        title: 'Switch off book',
        message: `Nobody will be able to read “${book.title}” until it is switched on again. Who has the book is kept.`,
        confirmLabel: 'Switch Off',
        danger: true,
      });
      if (!confirmed) return;
    }
    try {
      await setEbookStatus(book.id, turnOn ? STATUS_ON : STATUS_OFF);
      showToast('success', turnOn ? 'Book switched on' : 'Book switched off',
        turnOn ? `Students who have “${book.title}” can read it again.` : `“${book.title}” is hidden from every student.`);
      loadBooks();
    } catch (error) {
      showToast('error', 'Not changed', apiError(error, 'The book could not be changed.').message);
    }
  };

  const handleDelete = async (book) => {
    const confirmed = await confirmDialog({
      title: 'Delete book',
      message: `“${book.title}” will be removed for everyone${book.studentCount ? `, including the ${plural(book.studentCount, 'student')} who have it` : ''}, and its PDF and cover are deleted from storage. This cannot be undone.`,
      confirmLabel: 'Delete',
      confirmIcon: 'ti-trash',
      danger: true,
    });
    if (!confirmed) return;
    try {
      await deleteEbook(book.id);
      showToast('success', 'Book deleted', `“${book.title}” was deleted.`);
      loadBooks();
    } catch (error) {
      showToast('error', 'Not deleted', apiError(error, 'The book could not be deleted.').message);
    }
  };

  const openAccess = (book, tab) => {
    accessChangedRef.current = false;
    setAccess({ book, tab });
  };

  const closeAccess = () => {
    setAccess(null);
    // The batch and student counts in the list are stale after a change.
    if (accessChangedRef.current) loadBooks();
  };

  const filtered = Boolean(status);
  const clearFilters = () => { setStatus(''); };
  // Books whose PDF sits at an address anyone can open.
  const unprotected = books.filter((b) => b.fileProtected === false);

  return (
    <section className="quiz-listing-page data-table-page eb-page">

      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="ti ti-book-open" /></span>
          <div>
            <h2>eBooks</h2>
            <p>Books students read in the mobile app, given to them a batch at a time.</p>
          </div>
        </div>
        <Can permission={PERMS.EBOOKS_EDIT}>
          <button type="button" className="create-quiz-button" onClick={() => setEditing({})}>
            <Icon className="ti ti-plus" /> Add Book
          </button>
        </Can>
      </div>

      <div className="filter-bar">
        <SearchBar value={searchInput} onChange={setSearchInput} placeholder="Search books by title or author..." />
        <FilterDropdown label="All Books" value={status} options={STATUS_OPTIONS} ariaLabel="Filter by status" onChange={setStatus} />
        {filtered ? (
          <button type="button" className="payments-clear-btn" onClick={clearFilters}><Icon className="ti ti-close" /> Clear</button>
        ) : null}
      </div>

      {!loadError && !canUploadFile && (
        <p className="eb-off-note eb-unprotected-note" role="alert">
          <Icon className="ti ti-alert" /> Book storage is not set up on this server, so a book’s PDF cannot be uploaded. Books are kept in a private storage that nobody can open by link; ask the technical team to set it up.
        </p>
      )}
      {!loadError && !loading && unprotected.length > 0 && (
        <p className="eb-off-note eb-unprotected-note" role="alert">
          <Icon className="ti ti-alert" /> {unprotected.length === 1 ? '1 book on this page is' : `${unprotected.length} books on this page are`} not protected: anyone who has the PDF’s link can open it without signing in ({unprotected.map((b) => `“${b.title}”`).join(', ')}).
          {' '}To fix a book, choose Edit, upload its PDF again and save.
        </p>
      )}

      {loadError ? (
        <div className="eb-state" role="alert">
          <Icon className="ti ti-alert" />
          <h3>Could not load books</h3>
          <p>{loadError}</p>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={loadBooks}><Icon className="ti ti-reload" /> Retry</button>
        </div>
      ) : !loading && books.length === 0 ? (
        <div className="eb-state">
          <Icon className="ti ti-book-open" />
          {filtered || searchKey ? (
            <>
              <h3>No matching books</h3>
              <NoMatches what="books" search={searchKey} filtered={filtered} onClearSearch={() => setSearchInput('')} onClearFilters={clearFilters} />
            </>
          ) : (
            <>
              <h3>No books yet</h3>
              <p>{canEdit ? 'Add the first book, then give it to a batch.' : 'Books will appear here once they are added.'}</p>
            </>
          )}
        </div>
      ) : (
        <div className="students-table-container">
          <table className={`students-table ${loading ? 'thead-loading' : ''}`}>
            <thead>
              <tr>
                <th>Book</th>
                <th>Pages</th>
                <th>Status</th>
                <th>Batches</th>
                <th>Students</th>
                <th>Updated</th>
                <th className="eb-action-column" aria-label="Actions" />
              </tr>
            </thead>
            {loading ? <SkeletonRows columns={7} /> : (
              <tbody>
                {books.map((book) => {
                  const on = book.status === STATUS_ON;
                  const chapterCount = book.chapterConfig?.length || 0;
                  return (
                    <tr key={book.id}>
                      <td>
                        <div className="eb-cell-book">
                          <Cover url={book.coverURL} title={book.title} />
                          <div className="eb-cell-book-text">
                            <span className="eb-book-title">{book.title}</span>
                            <div className="eb-subtext">{book.author || 'No author'}</div>
                            {book.hasPassword && <div className="eb-subtext"><Icon className="ti ti-lock" /> Password protected</div>}
                            {book.fileProtected === false && (
                              <div className="eb-subtext eb-unprotected" title="Anyone who has the PDF’s link can open it without signing in. Edit the book and upload its PDF again to fix it.">
                                <Icon className="ti ti-alert" /> Not protected: the PDF can be opened by link
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td>
                        {book.pageCount}
                        <div className="eb-subtext">{chapterCount ? plural(chapterCount, 'chapter') : 'No chapters'}</div>
                      </td>
                      <td><span className={`status-pill ${on ? 'status-active' : 'status-inactive'}`}>{on ? 'On' : 'Off'}</span></td>
                      <td>
                        <button type="button" className="eb-count" onClick={() => openAccess(book, 'batches')} title="See the batches">
                          {book.batchCount}
                        </button>
                      </td>
                      <td>
                        <button type="button" className="eb-count" onClick={() => openAccess(book, 'students')} title="See the students">
                          {book.studentCount}
                        </button>
                      </td>
                      <td>{formatDate(book.lastUpdatedAt || book.createdAt)}</td>
                      <td className="eb-action-column">
                        <ActionMenu label="Book actions" items={[
                          { icon: 'ti-user', label: 'Access', onClick: () => openAccess(book, 'batches') },
                          canEdit && { icon: 'ti-pencil', label: 'Edit', onClick: () => setEditing(book) },
                          canEdit && { icon: 'ti-power-off', label: on ? 'Switch Off' : 'Switch On', onClick: () => handleToggleStatus(book) },
                          canEdit && { icon: 'ti-trash', label: 'Delete', danger: true, onClick: () => handleDelete(book) },
                        ]} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            )}
          </table>
          {!loading && total > 0 && (
            <Pagination page={page} pageSize={pageSize} total={total} totalPages={totalPages} onPage={setPage} onPageSize={setPageSize} />
          )}
        </div>
      )}

      {editing && (
        <BookFormModal
          key={editing.id || 'new'}
          book={editing.id ? editing : null}
          canUploadFile={canUploadFile}
          onClose={() => setEditing(null)}
          onSaved={handleSaved}
          showToast={showToast}
        />
      )}

      {access && (
        <AccessModal
          key={access.book.id}
          book={access.book}
          initialTab={access.tab}
          canEdit={canEdit}
          onClose={closeAccess}
          onChanged={() => { accessChangedRef.current = true; }}
          showToast={showToast}
        />
      )}
    </section>
  );
}
