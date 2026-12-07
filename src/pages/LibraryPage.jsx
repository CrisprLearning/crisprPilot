import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import ToastRegion from '../components/ToastRegion';
import HeaderActions from '../components/HeaderActions';
import FilterDropdown from '../components/FilterDropdown';
import Icon from '../components/Icon';
import Select from '../components/Select';
import { confirmDialog } from '../components/DialogHost';
import { usePermission } from '../lib/userStore';
import { PERMS } from '../lib/permissions';
import useDebouncedValue from '../hooks/useDebouncedValue';
import {
  addCopies,
  addDays,
  createBook,
  deleteBook,
  extendLoan,
  formatRupees,
  getBook,
  getLibraryStats,
  getStudentHistory,
  issueLoan,
  libraryError,
  listBooks,
  listCategories,
  listLibraries,
  listLibraryBatches,
  listLibraryLocations,
  listLoans,
  lookupBooks,
  markCopy,
  returnLoan,
  rupeesToPaise,
  toInputDate,
  updateBook,
  updateLibrary,
} from '../lib/libraryApi';
import {
  CopyStatusPill, DuePill, EmptyState, Field, KebabCell, Modal, Pagination, StatCard, StudentTypeahead, Th,
  downloadCSV, formatDate, initials, plural, rulesLabel, shelfLabel, useKebab, useSort,
} from '../components/library/libraryUi';
import { CategoriesModal, LibrariesTab, LibraryFormModal } from '../components/library/LibraryAdmin';
import './OrdersPage.css';
import './LibraryPage.css';
import { currencySymbol, paiseToRupeesInput, rupeesToPaise as minorFromInput } from '../lib/money';
import { formatPhone } from '../lib/phone';

const SCOPE_KEY = 'libraryPage.libraryId';

function readScope() {
  try { return window.localStorage.getItem(SCOPE_KEY) || ''; } catch { return ''; }
}

// ─── Issue Book: find the book, pick the student, issue ────────────────────

function IssueModal({ open, onClose, initialQuery, libraryId, libraries, onDone, onReturn, showToast }) {
  const [query, setQuery] = useState('');
  const [looking, setLooking] = useState(false);
  const [books, setBooks] = useState(null); // titles matching the search, when it was not an exact copy code
  const [lookupErr, setLookupErr] = useState('');
  const [picked, setPicked] = useState(null); // { book, copy }
  const [student, setStudent] = useState(null);
  const [due, setDue] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const queryRef = useRef(null);

  const library = picked ? libraries.find((l) => l.id === picked.book.libraryId) : null;
  const maxDue = library ? toInputDate(addDays(new Date(), library.maxDays)) : '';

  function clearPick() {
    setPicked(null);
    setStudent(null);
    setNote('');
  }

  useEffect(() => {
    if (!open) return;
    setQuery(initialQuery || '');
    setBooks(null);
    setLookupErr('');
    clearPick();
    if (initialQuery) doLookup(initialQuery);
    else setTimeout(() => queryRef.current?.focus(), 50);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialQuery]);

  // The due date starts at the latest the library allows.
  useEffect(() => { setDue(maxDue); }, [maxDue]);

  function pick(book, copy) {
    setPicked({ book, copy: copy || (book.nextAvailableCopy ? { ...book.nextAvailableCopy, status: 'available' } : null) });
    setStudent(null);
  }

  async function doLookup(value) {
    const q = String(value ?? query).trim();
    if (!q) return;
    setLooking(true);
    setLookupErr('');
    setBooks(null);
    clearPick();
    try {
      const found = await lookupBooks(q, libraryId);
      if (found.copy) pick(found.copy.book, found.copy);
      else if (found.books.length === 1) pick(found.books[0]);
      else if (found.books.length === 0) setLookupErr(`Nothing matches "${q}"${libraryId ? ' in this library' : ''}. Search by ISBN, Library Code or book name.`);
      else setBooks(found.books);
    } catch (err) {
      setLookupErr(libraryError(err).message);
    } finally {
      setLooking(false);
    }
  }

  const copy = picked?.copy;
  const available = copy?.status === 'available';
  const libraryInactive = library && library.status !== 'active';
  const canSubmit = available && !libraryInactive && student && due && !busy;

  async function submitIssue(e) {
    e?.preventDefault?.();
    if (!canSubmit) return;
    setBusy(true);
    try {
      const loan = await issueLoan({
        copyId: copy.id, studentId: student.id, libraryId: picked.book.libraryId,
        dueAt: due !== maxDue ? due : undefined, note,
      });
      showToast('success', 'Book issued', `"${loan.bookTitle}" (${loan.copyCode}) issued to ${loan.studentName}, due ${formatDate(loan.dueAt)}.`);
      onDone?.();
      onClose();
    } catch (err) {
      showToast('error', 'Could not issue', libraryError(err).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Issue Book"
      icon="ti-export"
      size="legacy-large"
      drawer=""
      busy={busy}
      footer={(
        <>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="button" className="legacy-btn legacy-btn-success" onClick={submitIssue} disabled={!canSubmit}>
            {busy ? 'Issuing…' : 'Issue Book'}
          </button>
        </>
      )}
    >
      <form className="form-modal" onSubmit={(e) => { e.preventDefault(); if (!picked) doLookup(); else submitIssue(e); }}>
        <div className="asset-form-section">
          <div className="asset-form-section-title"><Icon className="ti ti-barcode" /> 1. Book</div>
          <div className="asset-form-grid">
            <label className="field-cell full-span">
              <div className="float-field float-always" style={{ display: 'flex', gap: 8 }}>
                <input
                  ref={queryRef}
                  className="float-control"
                  placeholder="ISBN, Library Code or book name"
                  value={query}
                  onChange={(e) => { setQuery(e.target.value); if (picked || books) { clearPick(); setBooks(null); } }}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); doLookup(); } }}
                  autoComplete="off"
                  spellCheck={false}
                />
                <span className="float-label">Search book <span className="req">*</span></span>
                <button type="button" className="lib-inline-btn primary" onClick={() => doLookup()} disabled={looking || !query.trim()} style={{ alignSelf: 'center' }}>
                  <Icon className={`ti ${looking ? 'ti-reload' : 'ti-search'}`} /> {looking ? 'Looking…' : 'Find'}
                </button>
              </div>
              <span className="field-hint">Scan a copy's code to pick that exact copy, or search a title and an available copy is picked for you.</span>
            </label>
          </div>

          {lookupErr && (
            <div className="lib-copy-card danger">
              <span className="lib-copy-icon"><Icon className="ti ti-alert-triangle" /></span>
              <div className="lib-copy-body"><h5>Not found</h5><div className="lib-sub">{lookupErr}</div></div>
            </div>
          )}

          {books && !picked && (
            <div className="lib-mini-wrap" style={{ marginTop: 10 }}>
              <table className="lib-mini-table">
                <thead><tr><th>Title</th><th>Library</th><th>Available</th><th>Rack / shelf</th><th></th></tr></thead>
                <tbody>
                  {books.map((b) => (
                    <tr key={b.id}>
                      <td><strong>{b.title}</strong><div className="lib-sub">{b.author} · <span className="lib-code">{b.codePrefix}</span></div></td>
                      <td>{b.libraryName}</td>
                      <td className={b.copiesAvailable > 0 ? '' : 'lib-red'}>{b.copiesAvailable} of {b.copiesTotal}</td>
                      <td className="muted">{shelfLabel(b)}</td>
                      <td><button type="button" className="lib-inline-btn primary" onClick={() => pick(b)}>Select</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {picked && (
            <div className={`lib-copy-card ${available && !libraryInactive ? '' : copy?.status === 'issued' ? 'warn' : 'danger'}`}>
              <span className="lib-copy-icon"><Icon className="ti ti-book" /></span>
              <div className="lib-copy-body">
                <h5>{picked.book.title}</h5>
                <div className="lib-sub">{[picked.book.author, picked.book.category].filter(Boolean).join(' · ')}</div>
                <div className="lib-drawer-meta" style={{ marginTop: 8 }}>
                  <span>Library <strong>{picked.book.libraryName}</strong></span>
                  <span>Available <strong>{picked.book.copiesAvailable} of {picked.book.copiesTotal}</strong></span>
                  <span>Rack / shelf <strong>{shelfLabel(picked.book)}</strong></span>
                  {copy && <span>Copy <span className="lib-code">{copy.code}</span> <CopyStatusPill status={copy.status} /></span>}
                </div>
                {!copy && <div className="lib-sub" style={{ marginTop: 8, color: '#b91c1c' }}>Every copy of this title is issued or unavailable.</div>}
                {libraryInactive && <div className="lib-sub" style={{ marginTop: 8, color: '#b91c1c' }}>{library.name} is inactive. Books cannot be issued from it.</div>}
                {copy?.status === 'issued' && copy.currentLoan && (
                  <div style={{ marginTop: 10, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 12.5 }}>
                      Currently with <strong>{copy.currentLoan.studentName}</strong> since {formatDate(copy.currentLoan.issuedAt)} · <DuePill loan={copy.currentLoan} />
                    </span>
                    <button type="button" className="lib-inline-btn primary" onClick={() => { onClose(); onReturn(copy.currentLoan); }} disabled={busy}>
                      <Icon className="ti ti-import" /> Return it
                    </button>
                  </div>
                )}
                {copy && ['damaged', 'missed', 'retired'].includes(copy.status) && (
                  <div className="lib-sub" style={{ marginTop: 8, color: '#b91c1c' }}>This copy is marked {copy.status} and cannot be issued.</div>
                )}
              </div>
            </div>
          )}
        </div>

        {picked && available && !libraryInactive && library && (
          <>
            <div className="asset-form-section">
              <div className="asset-form-section-title"><Icon className="ti ti-user" /> 2. Student</div>
              <div className="asset-form-grid">
                <div className="field-cell full-span">
                  <StudentTypeahead value={student} onChange={setStudent} libraryId={library.id} library={library} autoFocus />
                  <span className="field-hint">
                    Only students of {library.batches.length ? library.batches.map((b) => b.name).join(', ') : 'a batch assigned to this library'} can borrow from {library.name}.
                  </span>
                  {student && student.holding >= library.maxBooks && (
                    <span className="field-error">Student already holds maximum {plural(library.maxBooks, 'book')}.</span>
                  )}
                </div>
              </div>
            </div>

            <div className="asset-form-section">
              <div className="asset-form-section-title"><Icon className="ti ti-calendar" /> 3. Return by</div>
              <div className="asset-form-grid">
                <Field label="Issue date">
                  <input className="float-control" value={formatDate(new Date())} readOnly tabIndex={-1} />
                </Field>
                <Field label="Due date" required hint={`${library.name} lends for at most ${plural(library.maxDays, 'day')}: no later than ${formatDate(maxDue)}.`}>
                  <input type="date" className="float-control" value={due} min={toInputDate(new Date())} max={maxDue} onChange={(e) => setDue(e.target.value)} />
                </Field>
                <Field label="Note" full>
                  <input className="float-control" placeholder=" " value={note} onChange={(e) => setNote(e.target.value)} maxLength={240} />
                </Field>
              </div>
            </div>
          </>
        )}
      </form>
    </Modal>
  );
}

// ─── Add / edit title ───────────────────────────────────────────────────────

const EMPTY_BOOK = { libraryId: '', title: '', author: '', publisher: '', categoryId: '', edition: '', isbn: '', codePrefix: '', description: '', copies: 1, rack: '', shelf: '', value: '' };

function BookFormModal({ open, onClose, book, libraries, categories, defaultLibraryId, onSaved, showToast }) {
  const [form, setForm] = useState(EMPTY_BOOK);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const isEdit = Boolean(book?.id);

  useEffect(() => {
    if (!open) return;
    setErrors({});
    if (book) {
      setForm({ ...EMPTY_BOOK, ...book, libraryId: String(book.libraryId), categoryId: book.categoryId ? String(book.categoryId) : '', value: book.approxValue ? paiseToRupeesInput(book.approxValue) : '' });
    } else {
      setForm({ ...EMPTY_BOOK, libraryId: defaultLibraryId ? String(defaultLibraryId) : (libraries.length === 1 ? String(libraries[0].id) : '') });
    }
  }, [open, book, defaultLibraryId, libraries]);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  // A title keeps the category it has even after that category is deactivated.
  const categoryOptions = categories.filter((c) => c.status === 'active' || String(c.id) === form.categoryId);

  async function submit(e) {
    e.preventDefault();
    const found = {};
    if (!form.title.trim()) found.title = 'Enter the book title.';
    if (!form.author.trim()) found.author = 'Enter the author.';
    if (!form.libraryId) found.libraryId = 'Choose the library this title is kept in.';
    if (!form.codePrefix.trim()) found.codePrefix = 'Enter the Library Code.';
    if (!rupeesToPaise(form.value)) found.approxValue = 'Enter the approximate value of the book.';
    if (!isEdit && !(Number(form.copies) >= 1)) found.copies = 'Enter at least one copy.';
    setErrors(found);
    if (Object.keys(found).length) return;

    const body = {
      libraryId: Number(form.libraryId), title: form.title, author: form.author, publisher: form.publisher,
      categoryId: form.categoryId ? Number(form.categoryId) : 0, edition: form.edition, isbn: form.isbn,
      codePrefix: form.codePrefix.trim().toUpperCase(), description: form.description, rack: form.rack, shelf: form.shelf,
      approxValue: rupeesToPaise(form.value),
    };
    setBusy(true);
    try {
      if (isEdit) {
        await updateBook(book.id, body);
        showToast('success', 'Title updated', `"${body.title.trim()}" saved.`);
      } else {
        const created = await createBook({ ...body, copies: Number(form.copies) });
        showToast('success', 'Title added', `"${created.title}" added to ${created.libraryName} with ${plural(created.copiesTotal, 'copy', 'copies')}.`);
      }
      onSaved?.();
      onClose();
    } catch (err) {
      const info = libraryError(err);
      if (info.fields) setErrors(info.fields);
      showToast('error', isEdit ? 'Could not save' : 'Could not add', info.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isEdit ? 'Edit Title' : 'Add Title to Catalog'}
      icon={isEdit ? 'ti-pencil' : 'ti-plus'}
      size="legacy-large"
      drawer=""
      busy={busy}
      footer={(
        <>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" form="lib-book-form" className="legacy-btn legacy-btn-success" disabled={busy}>{busy ? 'Saving…' : isEdit ? 'Save Changes' : 'Add to Catalog'}</button>
        </>
      )}
    >
      <form id="lib-book-form" className="form-modal" onSubmit={submit} noValidate>
        <div className="asset-form-section">
          <div className="asset-form-section-title"><Icon className="ti ti-book" /> Title details</div>
          <div className="asset-form-grid">
            <Field label="Book title" required full error={errors.title}>
              <input className="float-control" placeholder=" " value={form.title} onChange={set('title')} autoFocus maxLength={200} />
            </Field>
            <Field label="Author" required error={errors.author}>
              <input className="float-control" placeholder=" " value={form.author} onChange={set('author')} maxLength={160} />
            </Field>
            <Field label="Publisher" error={errors.publisher}>
              <input className="float-control" placeholder=" " value={form.publisher} onChange={set('publisher')} maxLength={160} />
            </Field>
            <Field label="Category" error={errors.categoryId}>
              <Select className="float-control" value={form.categoryId} onChange={set('categoryId')}>
                <option value="">No category</option>
                {categoryOptions.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            </Field>
            <Field label="Edition / year" hint="e.g. 3rd Edition, 2024" error={errors.edition}>
              <input className="float-control" placeholder=" " value={form.edition} onChange={set('edition')} maxLength={60} />
            </Field>
            <Field label="ISBN number" hint="If the book has one. Used once per library." error={errors.isbn}>
              <input className="float-control" placeholder=" " value={form.isbn} onChange={set('isbn')} maxLength={20} />
            </Field>
            <Field label={`Approximate value (${currencySymbol()})`} required error={errors.approxValue} hint="Charged to the caution deposit if a copy is damaged or missed.">
              <input type="number" min="1" step="1" className="float-control" placeholder=" " value={form.value} onChange={set('value')} />
            </Field>
            <Field label="Short description" full error={errors.description}>
              <input className="float-control" placeholder=" " value={form.description} onChange={set('description')} maxLength={500} />
            </Field>
          </div>
        </div>

        <div className="asset-form-section">
          <div className="asset-form-section-title"><Icon className="ti ti-layers" /> Library, code &amp; shelf</div>
          <div className="asset-form-grid">
            <Field label="Library location" required error={errors.libraryId} hint={isEdit ? 'A title can move library only while no copy is issued.' : 'A title belongs to one library.'}>
              <Select className="float-control" value={form.libraryId} onChange={set('libraryId')}>
                <option value="">Select library…</option>
                {libraries.map((l) => <option key={l.id} value={l.id}>{l.name}{l.status !== 'active' ? ' (inactive)' : ''}</option>)}
              </Select>
            </Field>
            <Field label="Library Code / asset number" required error={errors.codePrefix} hint="e.g. LIB-CAL-001. Copies are coded <code>-C1, -C2, …">
              <input className="float-control" placeholder=" " value={form.codePrefix} onChange={(e) => setForm((f) => ({ ...f, codePrefix: e.target.value.toUpperCase() }))} spellCheck={false} maxLength={40} />
            </Field>
            {!isEdit && (
              <Field label="Number of copies" required error={errors.copies} hint="Each copy gets its own code and is issued separately.">
                <input type="number" min="1" max="500" className="float-control" placeholder=" " value={form.copies} onChange={set('copies')} />
              </Field>
            )}
            <Field label="Rack" hint="e.g. Rack 2" error={errors.rack}>
              <input className="float-control" placeholder=" " value={form.rack} onChange={set('rack')} maxLength={40} />
            </Field>
            <Field label="Shelf" hint="e.g. Shelf B" error={errors.shelf}>
              <input className="float-control" placeholder=" " value={form.shelf} onChange={set('shelf')} maxLength={40} />
            </Field>
          </div>
        </div>
      </form>
    </Modal>
  );
}

function AddCopiesModal({ open, onClose, book, onSaved, showToast }) {
  const [count, setCount] = useState(1);
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (open) setCount(1); }, [open]);

  async function submit(e) {
    e.preventDefault();
    const n = Number(count);
    if (!n || n < 1) return showToast('error', 'How many?', 'Enter at least one copy.');
    setBusy(true);
    try {
      const created = await addCopies(book.id, n);
      showToast('success', 'Copies added', `${plural(created.length, 'copy', 'copies')} added: ${created.map((c) => c.code).join(', ')}`);
      onSaved?.();
      onClose();
    } catch (err) {
      showToast('error', 'Could not add copies', libraryError(err).message);
    } finally {
      setBusy(false);
    }
    return undefined;
  }

  return (
    <Modal open={open} onClose={onClose} title={`Add Copies: ${book?.title || ''}`} icon="ti-plus" busy={busy}
      footer={(
        <>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" form="lib-copies-form" className="legacy-btn legacy-btn-success" disabled={busy}>{busy ? 'Adding…' : 'Add Copies'}</button>
        </>
      )}
    >
      <form id="lib-copies-form" className="form-modal" onSubmit={submit}>
        <div className="asset-form-section">
          <div className="asset-form-grid">
            <Field label="Number of copies" required hint={`Codes continue from the last one (${book?.codePrefix || ''}-C…).`}>
              <input type="number" min="1" max="500" className="float-control" placeholder=" " value={count} onChange={(e) => setCount(e.target.value)} autoFocus />
            </Field>
          </div>
        </div>
      </form>
    </Modal>
  );
}

// ─── Return ─────────────────────────────────────────────────────────────────

function ReturnModal({ open, onClose, loan, libraries, deskLibraryId, onDone, showToast }) {
  const [at, setAt] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  // The desk taking the book back: the library the page is working in, or
  // the loan's own library when the page shows all of them.
  useEffect(() => { if (open && loan) { setAt(String(deskLibraryId || loan.libraryId)); setNote(''); } }, [open, loan, deskLibraryId]);

  const wrong = loan && at && Number(at) !== loan.libraryId;

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    try {
      const done = await returnLoan(loan.id, { libraryId: Number(at), note });
      showToast('success', 'Book returned', `"${done.bookTitle}" (${done.copyCode}) returned by ${done.studentName}${done.returnedLate ? `, ${plural(done.daysLate, 'day')} late` : ''}.`);
      onDone?.();
      onClose();
    } catch (err) {
      showToast('error', 'Could not return', libraryError(err).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Return Book" icon="ti-import" busy={busy}
      footer={(
        <>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" form="lib-return-form" className="legacy-btn legacy-btn-success" disabled={busy || !at}>{busy ? 'Saving…' : 'Mark Returned'}</button>
        </>
      )}
    >
      {loan && (
        <form id="lib-return-form" className="form-modal" onSubmit={submit}>
          <div className="lib-copy-card" style={{ marginTop: 4 }}>
            <span className="lib-copy-icon"><Icon className="ti ti-book" /></span>
            <div className="lib-copy-body">
              <h5>{loan.bookTitle}</h5>
              <div className="lib-sub"><span className="lib-code">{loan.copyCode}</span> · with {loan.studentName} since {formatDate(loan.issuedAt)} · <DuePill loan={loan} /></div>
              <div className="lib-sub" style={{ marginTop: 4 }}>Issued from <strong>{loan.libraryName}</strong></div>
            </div>
          </div>
          <div className="asset-form-section">
            <div className="asset-form-grid">
              <Field label="Returning at" required full
                error={wrong ? `This book was issued from ${loan.libraryName} and must be returned to ${loan.libraryName} only.` : ''}
                hint="A book goes back to the library it was issued from."
              >
                <Select className="float-control" value={at} onChange={(e) => setAt(e.target.value)}>
                  {libraries.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                </Select>
              </Field>
              <Field label="Return date">
                <input className="float-control" value={formatDate(new Date())} readOnly tabIndex={-1} />
              </Field>
              <Field label="Note">
                <input className="float-control" placeholder=" " value={note} onChange={(e) => setNote(e.target.value)} maxLength={240} />
              </Field>
            </div>
          </div>
        </form>
      )}
    </Modal>
  );
}

// ─── Extension ──────────────────────────────────────────────────────────────

function ExtendModal({ open, onClose, loan, libraries, onDone, showToast }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (open) setNote(''); }, [open]);

  const library = loan ? libraries.find((l) => l.id === loan.libraryId) : null;
  const refusal = !library ? '' : !library.extensionAllowed
    ? `${library.name} does not allow extensions.`
    : loan.extensionsLeft < 1
      ? `This loan has already been extended ${plural(loan.extensions.length, 'time')}, the most ${library.name} allows.`
      : '';
  const newDue = loan && library ? addDays(new Date(loan.dueAt), library.extensionDays) : null;

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    try {
      const updated = await extendLoan(loan.id, note);
      showToast('success', 'Extension approved', `"${updated.bookTitle}" is now due ${formatDate(updated.dueAt)}.`);
      onDone?.();
      onClose();
    } catch (err) {
      showToast('error', 'Could not extend', libraryError(err).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Approve Extension" icon="ti-time" busy={busy}
      footer={(
        <>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" form="lib-extend-form" className="legacy-btn legacy-btn-success" disabled={busy || Boolean(refusal)}>{busy ? 'Saving…' : 'Approve Extension'}</button>
        </>
      )}
    >
      {loan && library && (
        <form id="lib-extend-form" className="form-modal" onSubmit={submit}>
          <p style={{ margin: '4px 0 12px', fontSize: 13 }}>
            <strong>{loan.bookTitle}</strong> <span className="lib-code">{loan.copyCode}</span> with {loan.studentName}.
          </p>
          {refusal ? (
            <div className="lib-copy-card danger">
              <span className="lib-copy-icon"><Icon className="ti ti-na" /></span>
              <div className="lib-copy-body"><h5>Cannot be extended</h5><div className="lib-sub">{refusal}</div></div>
            </div>
          ) : (
            <div className="lib-due-change">
              <div><span className="lib-sub">Current due date</span><strong>{formatDate(loan.dueAt)}</strong></div>
              <Icon className="ti ti-arrow-right" />
              <div><span className="lib-sub">New due date (+{plural(library.extensionDays, 'day')})</span><strong>{formatDate(newDue)}</strong></div>
            </div>
          )}
          {!refusal && (
            <p className="lib-sub" style={{ margin: '10px 0 0' }}>
              {library.name} allows {plural(library.maxExtensions, 'extension')} per loan; {loan.extensionsLeft - 1} will be left after this one.
            </p>
          )}
          {loan.extensions.length > 0 && (
            <div className="lib-sub" style={{ marginTop: 10 }}>
              Extension history: {loan.extensions.map((x) => `${formatDate(x.from)} → ${formatDate(x.to)}`).join('; ')}
            </div>
          )}
          {!refusal && (
            <div className="asset-form-section">
              <div className="asset-form-grid">
                <Field label="Note" full hint="e.g. why the student asked for it">
                  <input className="float-control" placeholder=" " value={note} onChange={(e) => setNote(e.target.value)} maxLength={240} />
                </Field>
              </div>
            </div>
          )}
        </form>
      )}
    </Modal>
  );
}

// ─── Missed / damaged ───────────────────────────────────────────────────────
// `target`: { copyId, copyCode, copyStatus, bookTitle, approxValue, loan? }.
// A copy a student holds is marked against that student, with the amount
// charged to their caution deposit; a shelf copy is marked directly.

function MarkModal({ open, onClose, target, onDone, showToast }) {
  const [status, setStatus] = useState('damaged');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const held = Boolean(target?.loan);
  const offShelf = target && ['damaged', 'missed', 'retired'].includes(target.copyStatus);

  useEffect(() => {
    if (!open || !target) return;
    setStatus(['damaged', 'missed', 'retired'].includes(target.copyStatus) ? 'available' : 'damaged');
    setAmount(target.approxValue ? paiseToRupeesInput(target.approxValue) : '');
    setNote('');
  }, [open, target]);

  async function submit(e) {
    e.preventDefault();
    if (held && amount === '') return showToast('error', 'Enter the amount', 'Enter the amount to charge to the caution deposit (0 for none).');
    setBusy(true);
    try {
      const result = await markCopy(target.copyId, { status, note, amount: held ? (minorFromInput(amount) ?? 0) : undefined });
      showToast('success', `Copy marked ${status}`, result.charge ? result.charge.message : `${result.copy.code} is now ${status}.`);
      onDone?.();
      onClose();
    } catch (err) {
      showToast('error', 'Could not update the copy', libraryError(err).message);
    } finally {
      setBusy(false);
    }
    return undefined;
  }

  return (
    <Modal open={open} onClose={onClose} title={offShelf ? 'Change Copy Status' : 'Mark Missed / Damaged'} icon="ti-alert-triangle" busy={busy}
      footer={(
        <>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" form="lib-mark-form" className={`legacy-btn ${status === 'available' ? 'legacy-btn-success' : 'legacy-btn-danger'}`} disabled={busy}>
            {busy ? 'Saving…' : status === 'available' ? 'Put Back on Shelf' : `Mark ${status[0].toUpperCase()}${status.slice(1)}`}
          </button>
        </>
      )}
    >
      {target && (
        <form id="lib-mark-form" className="form-modal" onSubmit={submit}>
          <div className={`lib-copy-card ${held ? 'warn' : ''}`} style={{ marginTop: 4 }}>
            <span className="lib-copy-icon"><Icon className="ti ti-book" /></span>
            <div className="lib-copy-body">
              <h5>{target.bookTitle}</h5>
              <div className="lib-sub"><span className="lib-code">{target.copyCode}</span> · <CopyStatusPill status={target.copyStatus} /></div>
              <div className="lib-sub" style={{ marginTop: 6 }}>
                {held
                  ? <>Held by <strong>{target.loan.studentName}</strong> since {formatDate(target.loan.issuedAt)}. The loan will be closed and <strong>{target.loan.studentName}</strong> marked responsible.</>
                  : offShelf ? 'This copy is off the shelf.' : 'This copy is on the shelf. It will be taken out of the available count.'}
              </div>
            </div>
          </div>
          <div className="asset-form-section">
            <div className="asset-form-grid">
              <Field label="Mark as" required>
                <Select className="float-control" value={status} onChange={(e) => setStatus(e.target.value)}>
                  {offShelf && <option value="available">Available (found / repaired)</option>}
                  <option value="damaged">Damaged</option>
                  <option value="missed">Missed</option>
                  {!held && <option value="retired">Retired (withdrawn)</option>}
                </Select>
              </Field>
              {held && (
                <Field label={`Deduct from caution deposit (${currencySymbol()})`} required hint={`Approximate value of the book: ${formatRupees(target.approxValue)}.`}>
                  <input type="number" min="0" step="1" className="float-control" placeholder=" " value={amount} onChange={(e) => setAmount(e.target.value)} />
                </Field>
              )}
              <Field label="Note" full>
                <input className="float-control" placeholder=" " value={note} onChange={(e) => setNote(e.target.value)} maxLength={240} />
              </Field>
            </div>
          </div>
        </form>
      )}
    </Modal>
  );
}

// ─── Book history drawer: copies with their holders + every loan ───────────

function BookDrawer({ bookId, onClose, onOpenStudent, onIssueCode, onMark, onEdit, onAddCopies, onDelete, refreshKey, canEdit, canIssue, canDelete }) {
  const [book, setBook] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [copyFilter, setCopyFilter] = useState(0);

  const load = useCallback(async () => {
    if (!bookId) return;
    setLoading(true);
    setError('');
    try {
      setBook(await getBook(bookId));
    } catch (err) {
      setError(libraryError(err).message);
    } finally {
      setLoading(false);
    }
  }, [bookId]);

  useEffect(() => { setBook(null); setCopyFilter(0); }, [bookId]);
  useEffect(() => { load(); }, [load, refreshKey]);

  const loans = useMemo(() => {
    const all = book?.loans || [];
    return copyFilter ? all.filter((l) => l.copyId === copyFilter) : all;
  }, [book, copyFilter]);
  const overdue = book?.loans?.filter((l) => l.status === 'overdue').length || 0;

  return (
    <Modal open={Boolean(bookId)} onClose={onClose} title="Book History" icon="ti-book" size="legacy-xl" drawer="drawer-xl">
      {loading && !book ? (
        <p className="lib-sub">Loading…</p>
      ) : error ? (
        <EmptyState icon="ti-alert" title="Could Not Load This Title" role="alert"><p>{error}</p></EmptyState>
      ) : book && (
        <>
          <div className="lib-drawer-head">
            <div style={{ minWidth: 0 }}>
              <h4>{book.title}</h4>
              <div className="lib-drawer-meta">
                <span>by <strong>{book.author}</strong></span>
                {book.publisher && <span>{book.publisher}</span>}
                {book.edition && <span>{book.edition}</span>}
                {book.category && <span><span className="lib-pill muted">{book.category}</span></span>}
                {book.isbn && <span>ISBN <strong>{book.isbn}</strong></span>}
              </div>
              <div className="lib-drawer-meta" style={{ marginTop: 6 }}>
                <span>Library <strong>{book.libraryName}</strong></span>
                <span>Library Code <span className="lib-code">{book.codePrefix}</span></span>
                <span>Rack / shelf <strong>{shelfLabel(book)}</strong></span>
                <span>Approx. value <strong>{formatRupees(book.approxValue, book.currency)}</strong></span>
              </div>
              {book.description && <p className="lib-sub" style={{ marginTop: 6 }}>{book.description}</p>}
            </div>
            <div className="lib-actions">
              {canEdit && <button type="button" className="lib-inline-btn" onClick={() => onEdit(book)}><Icon className="ti ti-pencil" /> Edit</button>}
              {canEdit && <button type="button" className="lib-inline-btn" onClick={() => onAddCopies(book)}><Icon className="ti ti-plus" /> Add Copies</button>}
              {canDelete && <button type="button" className="lib-inline-btn danger" onClick={() => onDelete(book)}><Icon className="ti ti-trash" /> Delete</button>}
            </div>
          </div>

          <div className="lib-kpis">
            <div className="lib-kpi"><div className="lib-kpi-value">{book.copiesTotal}</div><div className="lib-kpi-label">Total copies</div></div>
            <div className="lib-kpi"><div className="lib-kpi-value" style={{ color: '#166534' }}>{book.copiesAvailable}</div><div className="lib-kpi-label">Available</div></div>
            <div className="lib-kpi"><div className="lib-kpi-value" style={{ color: '#075985' }}>{book.copiesIssued}</div><div className="lib-kpi-label">Issued</div></div>
            <div className={`lib-kpi${overdue ? ' danger' : ''}`}><div className="lib-kpi-value">{overdue}</div><div className="lib-kpi-label">Overdue</div></div>
            <div className="lib-kpi"><div className="lib-kpi-value">{book.copiesDamaged + book.copiesMissed}</div><div className="lib-kpi-label">Damaged / missed</div></div>
          </div>

          <div className="lib-section-title"><Icon className="ti ti-layers" /> Copies <span className="lib-tab-count">{book.copies.length}</span></div>
          <div className="lib-mini-wrap">
            <table className="lib-mini-table">
              <thead><tr><th>Copy ID</th><th>Status</th><th>With</th><th>Notes</th><th style={{ width: 240 }}></th></tr></thead>
              <tbody>
                {book.copies.map((c) => (
                  <tr key={c.id}>
                    <td><span className="lib-code">{c.code}</span></td>
                    <td><CopyStatusPill status={c.status} /></td>
                    <td>
                      {c.currentLoan ? (
                        <>
                          <button type="button" className="lib-row-link" onClick={() => onOpenStudent(c.currentLoan.studentId)}>{c.currentLoan.studentName}</button>
                          <div className="lib-sub"><DuePill loan={c.currentLoan} /></div>
                        </>
                      ) : <span className="muted">—</span>}
                    </td>
                    <td className="muted">{c.notes || '—'}</td>
                    <td>
                      <div className="lib-actions">
                        <button type="button" className="lib-inline-btn" title="Show history for this copy" onClick={() => setCopyFilter(copyFilter === c.id ? 0 : c.id)}>
                          <Icon className="ti ti-time" /> {c.timesIssued}
                        </button>
                        {canIssue && c.status === 'available' && (
                          <button type="button" className="lib-inline-btn primary" onClick={() => onIssueCode(c.code)}><Icon className="ti ti-export" /> Issue</button>
                        )}
                        {canIssue && (
                          <button type="button" className="lib-inline-btn" title={c.status === 'available' || c.status === 'issued' ? 'Mark missed / damaged' : 'Change status'}
                            onClick={() => onMark({ copyId: c.id, copyCode: c.code, copyStatus: c.status, bookTitle: book.title, approxValue: book.approxValue, loan: c.currentLoan })}
                          >
                            <Icon className="ti ti-alert-triangle" /> {c.status === 'available' || c.status === 'issued' ? 'Mark' : 'Status'}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="lib-section-title">
            <Icon className="ti ti-time" /> Who has taken this book <span className="lib-tab-count">{loans.length}</span>
            {copyFilter > 0 && (
              <button type="button" className="lib-inline-btn" onClick={() => setCopyFilter(0)} style={{ marginLeft: 'auto' }}>
                <Icon className="ti ti-close" /> Showing {book.copies.find((c) => c.id === copyFilter)?.code} only
              </button>
            )}
          </div>
          {loans.length === 0 ? <p className="lib-sub" style={{ margin: 0 }}>Never issued.</p> : (
            <div className="lib-mini-wrap">
              <table className="lib-mini-table">
                <thead><tr><th>Student name</th><th>Copy ID</th><th>Issue date</th><th>Due date</th><th>Return date</th><th>Status</th></tr></thead>
                <tbody>
                  {loans.map((l) => (
                    <tr key={l.id}>
                      <td><button type="button" className="lib-row-link" onClick={() => onOpenStudent(l.studentId)}>{l.studentName}</button></td>
                      <td><span className="lib-code">{l.copyCode}</span></td>
                      <td className="muted">{formatDate(l.issuedAt)}</td>
                      <td className="muted">{formatDate(l.dueAt)}{l.extensions.length > 0 && <div className="lib-sub">was {formatDate(l.originalDueAt)}</div>}</td>
                      <td className="muted">{formatDate(l.returnedAt)}</td>
                      <td><DuePill loan={l} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

        </>
      )}
    </Modal>
  );
}

// ─── Student history drawer: holdings, past loans, caution deposit ─────────

function StudentDrawer({ studentId, onClose, onOpenBook, onReturn, onExtend, onMark, refreshKey, canIssue }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => { setData(null); }, [studentId]);
  useEffect(() => {
    if (!studentId) return undefined;
    let cancelled = false;
    setLoading(true);
    setError('');
    getStudentHistory(studentId)
      .then((d) => { if (!cancelled) setData(d); })
      .catch((err) => { if (!cancelled) setError(libraryError(err).message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [studentId, refreshKey]);

  const holding = data?.loans?.filter((l) => l.status !== 'returned') || [];
  const past = data?.loans?.filter((l) => l.status === 'returned') || [];

  return (
    <Modal open={Boolean(studentId)} onClose={onClose} title="Student History" icon="ti-user" size="legacy-large" drawer="drawer-wide">
      {loading && !data ? (
        <p className="lib-sub">Loading…</p>
      ) : error ? (
        <EmptyState icon="ti-alert" title="Could Not Load This Student" role="alert"><p>{error}</p></EmptyState>
      ) : data && (
        <>
          <div className="lib-drawer-head">
            <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
              <span className="lib-avatar-lg">{initials(data.name)}</span>
              <div>
                <h4 style={{ marginBottom: 2 }}>{data.name}</h4>
                <div className="lib-drawer-meta">
                  {data.mobile && <span>{formatPhone(data)}</span>}
                  <span>{data.batchName || 'No batch'}</span>
                </div>
                <div className="lib-drawer-meta" style={{ marginTop: 6 }}>
                  {data.libraries.length > 0
                    ? <span>Borrows from {data.libraries.map((l) => <span key={l.id} className="lib-pill success" style={{ marginLeft: 4 }}>{l.name}</span>)}</span>
                    : <span className="lib-pill muted">{data.reason || 'Cannot borrow'}</span>}
                </div>
              </div>
            </div>
            <Link to={`/student-360?id=${encodeURIComponent(data.id)}`} className="lib-inline-btn"><Icon className="ti ti-user" /> Open Student 360</Link>
          </div>

          <div className="lib-kpis">
            <div className="lib-kpi"><div className="lib-kpi-value">{data.stats.total}</div><div className="lib-kpi-label">Books taken</div></div>
            <div className="lib-kpi"><div className="lib-kpi-value" style={{ color: '#075985' }}>{data.stats.holding}</div><div className="lib-kpi-label">Holding now</div></div>
            <div className={`lib-kpi${data.stats.overdue > 0 ? ' danger' : ''}`}><div className="lib-kpi-value">{data.stats.overdue}</div><div className="lib-kpi-label">Overdue</div></div>
            <div className="lib-kpi"><div className="lib-kpi-value">{data.stats.returnedLate}</div><div className="lib-kpi-label">Returned late</div></div>
            <div className={`lib-kpi${data.stats.charged > 0 ? ' danger' : ''}`}><div className="lib-kpi-value">{formatRupees(data.stats.charged, data.stats.currency)}</div><div className="lib-kpi-label">Deducted from deposit</div></div>
          </div>

          {data.charges.length > 0 && (
            <>
              <div className="lib-section-title"><Icon className="ti ti-wallet" /> Caution deposit <span className="lib-tab-count danger">{data.charges.length}</span></div>
              {data.charges.map((c) => (
                <div key={c.id} className="lib-banner">
                  <Icon className="ti ti-alert-triangle" />
                  <span>
                    {c.message}
                    <span className="lib-sub"> · {c.copyCode} · {c.libraryName} · {formatDate(c.at)}{c.by ? ` by ${c.by}` : ''}{c.note ? ` · ${c.note}` : ''}</span>
                  </span>
                </div>
              ))}
            </>
          )}

          <div className="lib-section-title"><Icon className="ti ti-book" /> Current holdings <span className={`lib-tab-count${holding.some((l) => l.status === 'overdue') ? ' danger' : ''}`}>{holding.length}</span></div>
          {holding.length === 0 ? <p className="lib-sub" style={{ margin: 0 }}>Not holding any book right now.</p> : (
            <div className="lib-mini-wrap">
              <table className="lib-mini-table">
                <thead><tr><th>Book</th><th>Taken from</th><th>Due date</th><th>Status</th><th style={{ width: 230 }}></th></tr></thead>
                <tbody>
                  {holding.map((l) => (
                    <tr key={l.id}>
                      <td>
                        <button type="button" className="lib-row-link" onClick={() => onOpenBook(l.bookId)}>{l.bookTitle}</button>
                        <div className="lib-sub"><span className="lib-code">{l.copyCode}</span> · {l.libraryName}</div>
                      </td>
                      <td className="muted">{formatDate(l.issuedAt)}</td>
                      <td className="muted">{formatDate(l.dueAt)}</td>
                      <td><DuePill loan={l} /></td>
                      <td>
                        {canIssue && (
                          <div className="lib-actions">
                            <button type="button" className="lib-inline-btn" onClick={() => onExtend(l)}><Icon className="ti ti-time" /> Extend</button>
                            <button type="button" className="lib-inline-btn primary" onClick={() => onReturn(l)}><Icon className="ti ti-import" /> Return</button>
                            <button type="button" className="lib-inline-btn" title="Mark missed / damaged" aria-label="Mark missed or damaged" onClick={() => onMark(l)}><Icon className="ti ti-alert-triangle" /></button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="lib-section-title"><Icon className="ti ti-time" /> Books taken before <span className="lib-tab-count">{past.length}</span></div>
          {past.length === 0 ? <p className="lib-sub" style={{ margin: 0 }}>Nothing returned yet.</p> : (
            <div className="lib-mini-wrap">
              <table className="lib-mini-table">
                <thead><tr><th>Book</th><th>Taken from</th><th>Due date</th><th>Return date</th><th>Status</th></tr></thead>
                <tbody>
                  {past.map((l) => (
                    <tr key={l.id}>
                      <td>
                        <button type="button" className="lib-row-link" onClick={() => onOpenBook(l.bookId)}>{l.bookTitle}</button>
                        <div className="lib-sub"><span className="lib-code">{l.copyCode}</span> · {l.libraryName}</div>
                      </td>
                      <td className="muted">{formatDate(l.issuedAt)}</td>
                      <td className="muted">{formatDate(l.dueAt)}</td>
                      <td className="muted">{formatDate(l.returnedAt)}</td>
                      <td><DuePill loan={l} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </Modal>
  );
}

// Pick any student to open their history (History tab → Student history).
function StudentPickerModal({ open, onClose, onPick }) {
  return (
    <Modal open={open} onClose={onClose} title="Student History" icon="ti-user"
      footer={<button type="button" className="legacy-btn legacy-btn-default" onClick={onClose}>Cancel</button>}
    >
      <div className="form-modal" style={{ minHeight: 260 }}>
        <StudentTypeahead value={null} onChange={(st) => { if (st) { onClose(); onPick(st.id); } }} anyStudent autoFocus />
        <span className="field-hint">Search any student by name or mobile to see the books they hold and have taken.</span>
      </div>
    </Modal>
  );
}

// ─── Loans table (Issued / Overdue / History tabs) ─────────────────────────

const LOAN_SORT = {
  book: (l) => l.bookTitle, student: (l) => l.studentName, library: (l) => l.libraryName,
  issued: (l) => Date.parse(l.issuedAt), due: (l) => Date.parse(l.dueAt),
};

// `sortable` is for a table holding all its rows (Issued, Overdue & Due); the
// paged History table keeps the server's order.
function LoansTable({ rows, loading, empty, onOpenBook, onOpenStudent, onReturn, onExtend, onMark, showReturned, showLibrary, sortable, canIssue }) {
  const kebab = useKebab();
  const sorting = useSort(rows, LOAN_SORT);
  const sorter = sortable ? sorting : null;
  const cols = 6 + (showReturned ? 1 : 0) + (showLibrary ? 1 : 0);

  if (!loading && rows.length === 0) return empty || null;

  return (
    <div className="students-table-container" ref={kebab.ref}>
      <table className={`students-table ${loading ? 'thead-loading' : ''}`}>
        <thead>
          <tr>
            <Th sorter={sorter} sortKey="book">Book Title</Th>
            <Th sorter={sorter} sortKey="student">Student</Th>
            {showLibrary && <Th sorter={sorter} sortKey="library">Library</Th>}
            <Th sorter={sorter} sortKey="issued">Issue Date</Th>
            <Th sorter={sorter} sortKey="due">Due Date</Th>
            {showReturned && <Th>Returned Date</Th>}
            <Th>Status</Th>
            <th className="actions-column">Actions</th>
          </tr>
        </thead>
        <tbody>
          {loading && rows.length === 0 ? Array.from({ length: 6 }, (_, i) => (
            <tr key={`sk-${i}`}>{Array.from({ length: cols }, (_, j) => <td key={j}><div className="table-skeleton medium" /></td>)}</tr>
          )) : (sorter ? sorter.sorted : rows).map((l) => (
            <tr key={l.id} className={kebab.openId === l.id ? 'row-active-menu' : ''}>
              <td>
                <button type="button" className="lib-row-link" onClick={() => onOpenBook(l.bookId)}>{l.bookTitle}</button>
                <div className="lib-sub"><span className="lib-code">{l.copyCode}</span></div>
              </td>
              <td>
                <button type="button" className="lib-row-link" onClick={() => onOpenStudent(l.studentId)}>{l.studentName}</button>
                <div className="lib-sub">{[formatPhone(l, 'studentMobile'), l.batchName].filter(Boolean).join(' · ')}</div>
              </td>
              {showLibrary && <td>{l.libraryName}</td>}
              <td className="lib-nowrap">
                {formatDate(l.issuedAt)}
                {l.issuedBy && <div className="lib-sub">by {l.issuedBy}</div>}
              </td>
              <td className={`lib-nowrap ${l.status === 'overdue' ? 'lib-red' : ''}`}>
                {formatDate(l.dueAt)}
                {l.extensions?.length > 0 && <div className="lib-sub">was {formatDate(l.originalDueAt)}</div>}
              </td>
              {showReturned && <td className="lib-nowrap">{formatDate(l.returnedAt)}</td>}
              <td>
                <DuePill loan={l} />
                {l.charge && <div className="lib-sub">{formatRupees(l.charge.amount, l.charge.currency)} from deposit</div>}
              </td>
              <KebabCell kebab={kebab} id={l.id} label={`${l.bookTitle}, ${l.studentName}`} items={[
                canIssue && l.status !== 'returned' && { icon: 'ti-import', label: 'Return Book', onClick: () => onReturn(l) },
                canIssue && l.status !== 'returned' && { icon: 'ti-time', label: 'Extend Due Date', onClick: () => onExtend(l) },
                canIssue && l.status !== 'returned' && { icon: 'ti-alert', label: 'Mark Missed / Damaged', tone: 'danger', onClick: () => onMark(l) },
                { icon: 'ti-user', label: 'Student History', onClick: () => onOpenStudent(l.studentId) },
                { icon: 'ti-book', label: 'Book History', onClick: () => onOpenBook(l.bookId) },
              ]} />
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ─── Page ───────────────────────────────────────────────────────────────────

const TABS = [
  { id: 'issued', label: 'Issued', icon: 'ti-export' },
  { id: 'due', label: 'Overdue & Due', icon: 'ti-alarm-clock' },
  { id: 'catalog', label: 'Catalog', icon: 'ti-book' },
  { id: 'history', label: 'History', icon: 'ti-time' },
  { id: 'libraries', label: 'Libraries', icon: 'ti-home' },
];

const STATUS_LABEL = { issued: 'Issued', extended: 'Extended', returned: 'Returned' };

const LOAN_COLUMNS = [
  { label: 'Book Title', value: 'bookTitle' },
  { label: 'Copy ID', value: 'copyCode' },
  { label: 'Student Name', value: 'studentName' },
  { label: 'Mobile', value: (l) => formatPhone(l, 'studentMobile') },
  { label: 'Batch', value: 'batchName' },
  { label: 'Library', value: 'libraryName' },
  { label: 'Issue Date', value: (l) => formatDate(l.issuedAt) },
  { label: 'Due Date', value: (l) => formatDate(l.dueAt) },
  { label: 'Returned Date', value: (l) => (l.returnedAt ? formatDate(l.returnedAt) : '') },
  { label: 'Status', value: (l) => (l.status === 'overdue' ? 'Overdue' : l.outcome && l.outcome !== 'returned' ? l.outcome[0].toUpperCase() + l.outcome.slice(1) : STATUS_LABEL[l.status]) },
  { label: 'Days Overdue', value: (l) => l.daysOverdue || l.daysLate || '' },
];

const DUE_SECTIONS = [
  { key: 'overdue', title: 'Overdue Books', icon: 'ti-alarm-clock', danger: true, empty: 'Nothing overdue. Every issued book is within its due date.' },
  { key: 'today', title: 'Due Today', icon: 'ti-calendar', empty: 'Nothing due today.' },
  { key: 'week', title: 'Due In The Next 7 Days', icon: 'ti-calendar', empty: 'Nothing due this week.' },
  { key: 'later', title: 'Due Later', icon: 'ti-time', empty: 'No other books are out.' },
];

const CATALOG_SORT = {
  title: (b) => b.title, category: (b) => b.category || '', code: (b) => b.codePrefix, library: (b) => b.libraryName || '',
  copies: (b) => b.copiesAvailable, value: (b) => b.approxValue,
};

const AVAILABILITY_OPTIONS = [{ value: '', label: 'Any Availability' }, { value: 'available', label: 'Copies Available' }, { value: 'out', label: 'None Available' }];
const STATUS_OPTIONS = [{ value: '', label: 'All Statuses' }, { value: 'issued', label: 'Issued' }, { value: 'extended', label: 'Extended' }, { value: 'overdue', label: 'Overdue' }, { value: 'returned', label: 'Returned' }];

export default function LibraryPage() {
  const { can } = usePermission();
  const canEdit = can(PERMS.LIBRARY_EDIT);
  const canIssue = can(PERMS.LIBRARY_ISSUE);
  const canDelete = can(PERMS.LIBRARY_DELETE);

  const [tab, setTab] = useState('issued');
  const [toasts, setToasts] = useState([]);
  const [refreshKey, setRefreshKey] = useState(0);

  // The library the desk is working in ('' = all libraries).
  const [scope, setScope] = useState(readScope);
  const [libraries, setLibraries] = useState([]);
  const [categories, setCategories] = useState([]);
  const [locations, setLocations] = useState([]);
  const [batches, setBatches] = useState([]);
  const [stats, setStats] = useState(null);

  const [openLoans, setOpenLoans] = useState([]);
  const [openLoading, setOpenLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [books, setBooks] = useState([]);
  const [booksLoading, setBooksLoading] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState('');
  const [availFilter, setAvailFilter] = useState('');

  const [history, setHistory] = useState({ data: [], meta: { page: 1, size: 20, total: 0, totalPages: 1 } });
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyStatus, setHistoryStatus] = useState('');
  const [historyPage, setHistoryPage] = useState(1);
  const [historySize, setHistorySize] = useState(20);

  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 300);

  const [issueOpen, setIssueOpen] = useState(false);
  const [issueQuery, setIssueQuery] = useState('');
  const [bookForm, setBookForm] = useState(null); // { book } | null
  const [copiesFor, setCopiesFor] = useState(null);
  const [bookDrawerId, setBookDrawerId] = useState(null);
  const [studentDrawerId, setStudentDrawerId] = useState(null);
  const [studentPickerOpen, setStudentPickerOpen] = useState(false);
  const [returnLoanRow, setReturnLoanRow] = useState(null);
  const [extendLoanRow, setExtendLoanRow] = useState(null);
  const [markTarget, setMarkTarget] = useState(null);
  const [libraryForm, setLibraryForm] = useState(null); // { library } | null
  const [categoriesOpen, setCategoriesOpen] = useState(false);

  const catalogKebab = useKebab();

  const showToast = useCallback((type, title, message) => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((cur) => [...cur, { id, type, title, message }]);
    window.setTimeout(() => setToasts((cur) => cur.filter((t) => t.id !== id)), 5000);
  }, []);

  const libraryId = scope ? Number(scope) : undefined;
  const scopedLibrary = libraries.find((l) => l.id === libraryId) || null;

  function changeScope(value) {
    setScope(value);
    try { window.localStorage.setItem(SCOPE_KEY, value); } catch { /* private mode */ }
  }

  const loadCore = useCallback(async () => {
    setOpenLoading(true);
    setLoadError('');
    try {
      const [libs, cats, s, loans] = await Promise.all([
        listLibraries(),
        listCategories(),
        getLibraryStats(libraryId),
        listLoans({ status: 'open', libraryId, size: 500, sort: 'dueAt' }),
      ]);
      setLibraries(libs);
      setCategories(cats);
      setStats(s);
      setOpenLoans(Array.isArray(loans?.data) ? loans.data : []);
      // A remembered library that no longer exists falls back to all.
      if (libraryId && !libs.some((l) => l.id === libraryId)) changeScope('');
    } catch (err) {
      setStats(null);
      setOpenLoans([]);
      setLoadError(libraryError(err).message);
    } finally {
      setOpenLoading(false);
    }
  }, [libraryId]);

  const loadBooks = useCallback(async () => {
    setBooksLoading(true);
    try {
      const resp = await listBooks({ libraryId, size: 500 });
      setBooks(Array.isArray(resp?.data) ? resp.data : []);
    } catch (err) {
      setBooks([]);
      showToast('error', 'Catalog Not Loaded', libraryError(err).message);
    } finally {
      setBooksLoading(false);
    }
  }, [libraryId, showToast]);

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const resp = await listLoans({ status: historyStatus || undefined, q: debouncedSearch || undefined, libraryId, page: historyPage, size: historySize, sort: '-issuedAt' });
      setHistory({ data: resp?.data || [], meta: resp?.meta || { page: historyPage, size: historySize, total: 0, totalPages: 1 } });
    } catch (err) {
      setHistory({ data: [], meta: { page: historyPage, size: historySize, total: 0, totalPages: 1 } });
      showToast('error', 'History Not Loaded', libraryError(err).message);
    } finally {
      setHistoryLoading(false);
    }
  }, [historyStatus, debouncedSearch, libraryId, historyPage, historySize, showToast]);

  useEffect(() => { loadCore(); loadBooks(); }, [loadCore, loadBooks, refreshKey]);
  useEffect(() => { if (tab === 'history') loadHistory(); }, [tab, loadHistory, refreshKey]);
  useEffect(() => { setHistoryPage(1); }, [debouncedSearch, historyStatus, historySize, libraryId]);
  // Locations and batches are only needed to create or edit a library.
  useEffect(() => {
    if (!canEdit) return;
    listLibraryLocations().then(setLocations).catch((err) => showToast('error', 'Locations Not Loaded', libraryError(err).message));
    listLibraryBatches().then(setBatches).catch((err) => showToast('error', 'Batches Not Loaded', libraryError(err).message));
  }, [canEdit, showToast]);

  const refresh = useCallback(() => setRefreshKey((k) => k + 1), []);

  // ── Derived ──
  const q = debouncedSearch.trim().toLowerCase();
  const matchLoan = (l) => !q || [l.bookTitle, l.copyCode, l.studentName, l.studentMobile, formatPhone(l, 'studentMobile'), l.batchName, l.libraryName].some((v) => String(v || '').toLowerCase().includes(q));
  const issuedRows = useMemo(() => openLoans.filter(matchLoan), [openLoans, q]); // eslint-disable-line react-hooks/exhaustive-deps

  const dueBuckets = useMemo(() => {
    const rows = openLoans.filter(matchLoan);
    const open = (l) => l.status !== 'overdue';
    return {
      overdue: rows.filter((l) => l.status === 'overdue').sort((a, b) => b.daysOverdue - a.daysOverdue),
      today: rows.filter((l) => open(l) && l.daysToDue === 0),
      week: rows.filter((l) => open(l) && l.daysToDue > 0 && l.daysToDue <= 7),
      later: rows.filter((l) => open(l) && l.daysToDue > 7),
    };
  }, [openLoans, q]); // eslint-disable-line react-hooks/exhaustive-deps

  const catalogRows = useMemo(() => books.filter((b) => {
    if (categoryFilter && String(b.categoryId || '') !== categoryFilter) return false;
    if (availFilter === 'available' && b.copiesAvailable <= 0) return false;
    if (availFilter === 'out' && b.copiesAvailable > 0) return false;
    if (!q) return true;
    return [b.title, b.author, b.codePrefix, b.isbn, b.category, b.publisher, b.libraryName].some((v) => String(v || '').toLowerCase().includes(q));
  }), [books, q, categoryFilter, availFilter]);
  const catalogSorter = useSort(catalogRows, CATALOG_SORT);

  const overdueCount = stats?.overdue ?? 0;
  const stat = (value) => (stats ? value : '…');

  // ── Actions ──
  function openIssue(query = '') { setIssueQuery(query); setIssueOpen(true); }

  // Mark missed / damaged from a loan row: the copy is with that student.
  async function markFromLoan(loan) {
    const book = books.find((b) => b.id === loan.bookId);
    let approxValue = book?.approxValue;
    if (approxValue == null) {
      try { approxValue = (await getBook(loan.bookId)).approxValue; } catch { approxValue = 0; }
    }
    setMarkTarget({ copyId: loan.copyId, copyCode: loan.copyCode, copyStatus: 'issued', bookTitle: loan.bookTitle, approxValue, loan });
  }

  async function removeBook(book) {
    const ok = await confirmDialog({
      title: 'Delete this title?',
      message: `"${book.title}" and its ${plural(book.copiesTotal, 'copy', 'copies')} will be removed from the catalog. Its loan history is kept. Issued copies must be returned first.`,
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!ok) return;
    try {
      await deleteBook(book.id);
      showToast('success', 'Title Deleted', `"${book.title}" removed from the catalog.`);
      setBookDrawerId(null);
      refresh();
    } catch (err) {
      showToast('error', 'Not Deleted', libraryError(err).message);
    }
  }

  async function toggleLibrary(library) {
    const next = library.status === 'active' ? 'inactive' : 'active';
    if (next === 'inactive') {
      const ok = await confirmDialog({
        title: `Deactivate ${library.name}?`,
        message: 'No book can be issued from an inactive library. Books already out can still be returned to it.',
        confirmLabel: 'Deactivate',
        danger: true,
      });
      if (!ok) return;
    }
    try {
      await updateLibrary(library.id, { status: next });
      showToast('success', library.name, next === 'active' ? 'Active again.' : 'Marked inactive.');
      refresh();
    } catch (err) {
      showToast('error', 'Not Updated', libraryError(err).message);
    }
  }

  function exportDue() {
    const rows = [...dueBuckets.overdue, ...dueBuckets.today, ...dueBuckets.week, ...dueBuckets.later];
    downloadCSV(`library-overdue-and-due-${toInputDate(new Date())}.csv`, rows, LOAN_COLUMNS);
  }

  async function exportHistory() {
    try {
      const resp = await listLoans({ status: historyStatus || undefined, q: debouncedSearch || undefined, libraryId, page: 1, size: 500, sort: '-issuedAt' });
      downloadCSV(`library-history-${toInputDate(new Date())}.csv`, resp?.data || [], LOAN_COLUMNS);
    } catch (err) {
      showToast('error', 'Export Failed', libraryError(err).message);
    }
  }

  const loanTableProps = {
    onOpenBook: setBookDrawerId,
    onOpenStudent: setStudentDrawerId,
    onReturn: setReturnLoanRow,
    onExtend: setExtendLoanRow,
    onMark: markFromLoan,
    showLibrary: !scopedLibrary,
    canIssue,
  };

  const hasFilters = Boolean(search || categoryFilter || availFilter || historyStatus);
  function clearFilters() { setSearch(''); setCategoryFilter(''); setAvailFilter(''); setHistoryStatus(''); }
  const clearLink = <button type="button" onClick={clearFilters}>Clear all filters</button>;

  const noLibraries = !openLoading && !loadError && libraries.length === 0;
  const catalogCols = scopedLibrary ? 7 : 8;

  return (
    <section className="library-page orders-page data-table-page">
      <ToastRegion toasts={toasts} onDismiss={(id) => setToasts((cur) => cur.filter((t) => t.id !== id))} />

      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="ti ti-book" /></span>
          <div>
            <h2>Library</h2>
            <p>One book belongs to one library. Students borrow only from the library of their batch, and a book goes back to the library it was issued from.</p>
          </div>
        </div>
        <HeaderActions
          actions={[
            canIssue && { key: 'issue', icon: 'ti-export', label: 'Issue Book', disabled: noLibraries, onSelect: () => openIssue('') },
            canEdit && tab !== 'libraries' && { key: 'title', icon: 'ti-plus', label: 'Add Title', disabled: noLibraries, onSelect: () => setBookForm({ book: null }) },
            canEdit && tab === 'libraries' && { key: 'library', icon: 'ti-plus', label: 'Create Library', onSelect: () => setLibraryForm({ library: null }) },
            canEdit && tab === 'libraries' && { key: 'categories', icon: 'ti-tag', label: 'Categories', onSelect: () => setCategoriesOpen(true) },
          ]}
        />
      </div>

      <div className="orders-stats-row">
        <StatCard icon="ti-book" tone="indigo" value={stat(stats?.copies)} label={`Books · ${stat(stats?.titles)} Titles`} />
        <StatCard icon="ti-check" tone="green" value={stat(stats?.available)} label="Available" />
        <StatCard icon="ti-export" tone="teal" value={stat(stats?.issued)} label={`Issued · ${stats?.dueThisWeek ?? 0} Due This Week`} />
        <StatCard icon="ti-alarm-clock" tone="orange" value={stat(stats?.overdue)} label="Overdue" />
      </div>

      <div className="lib-tabs" role="tablist" aria-label="Library sections">
        {TABS.map((t) => {
          const count = t.id === 'issued' ? openLoans.length : t.id === 'due' ? overdueCount : t.id === 'catalog' ? books.length : t.id === 'libraries' ? libraries.length : null;
          return (
            <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'active' : ''} onClick={() => setTab(t.id)}>
              <Icon className={`ti ${t.icon}`} /> {t.label}
              {count != null && <span className={`lib-tab-count${t.id === 'due' && count > 0 ? ' danger' : ''}`}>{count}</span>}
            </button>
          );
        })}
      </div>

      {tab !== 'libraries' && (
        <div className="filter-bar payments-filter-bar">
          <div className="search-wrapper">
            <Icon className={`ti ${search ? 'ti-close' : 'ti-search'}`} onClick={() => setSearch('')} />
            <input
              type="text"
              className="search-input"
              placeholder={tab === 'catalog' ? 'Search by title, author, Library Code or ISBN...' : 'Search by book, copy ID, student or mobile...'}
              value={search}
              maxLength={80}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search the library"
            />
          </div>
          <FilterDropdown
            label="All Libraries"
            ariaLabel="Library"
            value={scope}
            options={[{ value: '', label: 'All Libraries' }, ...libraries.map((l) => ({ value: String(l.id), label: l.status === 'active' ? l.name : `${l.name} (inactive)` }))]}
            onChange={changeScope}
          />
          {tab === 'catalog' && (
            <>
              <FilterDropdown label="All Categories" ariaLabel="Filter by category" value={categoryFilter} options={[{ value: '', label: 'All Categories' }, ...categories.map((c) => ({ value: String(c.id), label: c.name }))]} onChange={setCategoryFilter} />
              <FilterDropdown label="Any Availability" ariaLabel="Filter by availability" value={availFilter} options={AVAILABILITY_OPTIONS} onChange={setAvailFilter} />
            </>
          )}
          {tab === 'history' && <FilterDropdown label="All Statuses" ariaLabel="Filter by status" value={historyStatus} options={STATUS_OPTIONS} onChange={setHistoryStatus} />}
          {hasFilters && <button type="button" className="payments-clear-btn" onClick={clearFilters}><Icon className="ti ti-close" /> Clear</button>}
          <div className="lib-filter-end">
            {tab === 'history' && <button type="button" className="filter-toggle-btn" onClick={() => setStudentPickerOpen(true)}><Icon className="ti ti-user" /> Student History</button>}
            {tab === 'due' && <button type="button" className="filter-toggle-btn" onClick={exportDue} disabled={openLoans.length === 0}><Icon className="ti ti-download" /> Export</button>}
            {tab === 'history' && <button type="button" className="filter-toggle-btn" onClick={exportHistory} disabled={!history.meta.total}><Icon className="ti ti-download" /> Export</button>}
          </div>
        </div>
      )}

      {scopedLibrary && tab !== 'libraries' && (
        <p className="lib-scope-note">
          <Icon className="ti ti-location-pin" /> {scopedLibrary.locationName || 'No location'}
          <span>{rulesLabel(scopedLibrary)}</span>
          <span>{scopedLibrary.batches.length ? `Batches: ${scopedLibrary.batches.map((b) => b.name).join(', ')}` : 'No batches assigned'}</span>
          {scopedLibrary.status !== 'active' && <span className="lib-red">Inactive: books cannot be issued</span>}
        </p>
      )}

      {loadError ? (
        <EmptyState icon="ti-alert" title="Could Not Load The Library" role="alert">
          <p>{loadError}</p>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={refresh}><Icon className="ti ti-reload" /> Retry</button>
        </EmptyState>
      ) : (
        <>
          {/* ── Issued: who is holding what right now ── */}
          {tab === 'issued' && (
            <LoansTable
              rows={issuedRows}
              loading={openLoading}
              sortable
              empty={(
                <EmptyState icon="ti-export" title={q ? 'No Issued Books Found' : 'No Books Issued'}>
                  {q ? <p>No issued book matches your search. {clearLink}</p>
                    : <p>{noLibraries ? 'Create a library in the Libraries tab to begin.' : 'Use Issue Book to lend one. Every book that is out is listed here.'}</p>}
                </EmptyState>
              )}
              {...loanTableProps}
            />
          )}

          {/* ── Overdue & due ── */}
          {tab === 'due' && DUE_SECTIONS.map((b) => (
            <div key={b.key}>
              <div className="lib-section-title">
                <Icon className={`ti ${b.icon}`} /> {b.title}
                <span className={`lib-tab-count${b.danger && dueBuckets[b.key].length ? ' danger' : ''}`}>{dueBuckets[b.key].length}</span>
              </div>
              <LoansTable rows={dueBuckets[b.key]} loading={openLoading} sortable empty={<p className="lib-sub lib-section-empty">{b.empty}</p>} {...loanTableProps} />
            </div>
          ))}

          {/* ── Catalog ── */}
          {tab === 'catalog' && (!booksLoading && catalogRows.length === 0 ? (
            <EmptyState icon="ti-book" title={books.length === 0 ? 'No Books In The Catalog' : 'No Titles Found'}>
              {books.length === 0
                ? <p>{canEdit ? 'Add a title to this catalog, then issue its copies to students.' : 'An admin adds titles to the catalog.'}</p>
                : <p>No title matches your search or filters. {clearLink}</p>}
            </EmptyState>
          ) : (
            <div className="students-table-container" ref={catalogKebab.ref}>
              <table className={`students-table ${booksLoading ? 'thead-loading' : ''}`}>
                <thead>
                  <tr>
                    <Th sorter={catalogSorter} sortKey="title">Book Title</Th>
                    <Th sorter={catalogSorter} sortKey="category">Category</Th>
                    <Th sorter={catalogSorter} sortKey="code">Library Code</Th>
                    {!scopedLibrary && <Th sorter={catalogSorter} sortKey="library">Library</Th>}
                    <Th>Rack &amp; Shelf</Th>
                    <Th sorter={catalogSorter} sortKey="copies">Copies</Th>
                    <Th sorter={catalogSorter} sortKey="value">Value</Th>
                    <th className="actions-column">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {booksLoading && books.length === 0 ? Array.from({ length: 6 }, (_, i) => (
                    <tr key={`sk-${i}`}>{Array.from({ length: catalogCols }, (_, j) => <td key={j}><div className="table-skeleton medium" /></td>)}</tr>
                  )) : catalogSorter.sorted.map((b) => (
                    <tr key={b.id} className={catalogKebab.openId === b.id ? 'row-active-menu' : ''}>
                      <td>
                        <button type="button" className="lib-row-link" onClick={() => setBookDrawerId(b.id)}>{b.title}</button>
                        <div className="lib-sub">{[b.author, b.publisher, b.edition, b.isbn && `ISBN ${b.isbn}`].filter(Boolean).join(' · ')}</div>
                      </td>
                      <td>{b.category || '—'}</td>
                      <td><span className="lib-code">{b.codePrefix}</span></td>
                      {!scopedLibrary && <td>{b.libraryName}</td>}
                      <td>{shelfLabel(b)}</td>
                      <td>
                        <span className={b.copiesAvailable > 0 ? '' : 'lib-red'}><strong>{b.copiesAvailable}</strong> of {b.copiesTotal} available</span>
                        <div className="lib-sub">
                          {b.copiesIssued} issued
                          {b.copiesDamaged > 0 ? ` · ${b.copiesDamaged} damaged` : ''}
                          {b.copiesMissed > 0 ? ` · ${b.copiesMissed} missed` : ''}
                        </div>
                      </td>
                      <td>{formatRupees(b.approxValue, b.currency)}</td>
                      <KebabCell kebab={catalogKebab} id={b.id} label={b.title} items={[
                        canIssue && b.copiesAvailable > 0 && { icon: 'ti-export', label: 'Issue Book', onClick: () => openIssue(b.nextAvailableCopy.code) },
                        { icon: 'ti-time', label: 'Book History', onClick: () => setBookDrawerId(b.id) },
                        canEdit && { icon: 'ti-pencil', label: 'Edit Title', onClick: () => setBookForm({ book: b }) },
                        canEdit && { icon: 'ti-plus', label: 'Add Copies', onClick: () => setCopiesFor(b) },
                        canDelete && { icon: 'ti-trash', label: 'Delete Title', tone: 'danger', onClick: () => removeBook(b) },
                      ]} />
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}

          {/* ── History ── */}
          {tab === 'history' && (
            <>
              <LoansTable
                rows={history.data}
                loading={historyLoading}
                showReturned
                empty={(
                  <EmptyState icon="ti-time" title={hasFilters ? 'No Loans Found' : 'No Loans Yet'}>
                    {hasFilters ? <p>No loan matches your search or filters. {clearLink}</p> : <p>Every issue and return will be listed here.</p>}
                  </EmptyState>
                )}
                {...loanTableProps}
              />
              <Pagination
                page={history.meta.page || historyPage}
                totalPages={history.meta.totalPages || 1}
                total={history.meta.total || 0}
                size={historySize}
                count={history.data.length}
                noun="loans"
                onPage={setHistoryPage}
                onSize={setHistorySize}
              />
            </>
          )}

          {/* ── Libraries, settings & categories ── */}
          {tab === 'libraries' && (
            <LibrariesTab
              libraries={libraries}
              categories={categories}
              loading={openLoading}
              canEdit={canEdit}
              onAdd={() => setLibraryForm({ library: null })}
              onEdit={(library) => setLibraryForm({ library })}
              onOpen={(library) => { changeScope(String(library.id)); setTab('issued'); }}
              onToggle={toggleLibrary}
            />
          )}
        </>
      )}

      {/* ── Drawers first, so the dialogs opened from them sit above ── */}
      <BookDrawer
        bookId={bookDrawerId}
        onClose={() => setBookDrawerId(null)}
        onOpenStudent={(id) => { setBookDrawerId(null); setStudentDrawerId(id); }}
        onIssueCode={(code) => { setBookDrawerId(null); openIssue(code); }}
        onMark={setMarkTarget}
        onEdit={(book) => setBookForm({ book })}
        onAddCopies={setCopiesFor}
        onDelete={removeBook}
        refreshKey={refreshKey}
        canEdit={canEdit}
        canIssue={canIssue}
        canDelete={canDelete}
      />
      <StudentDrawer
        studentId={studentDrawerId}
        onClose={() => setStudentDrawerId(null)}
        onOpenBook={(id) => { setStudentDrawerId(null); setBookDrawerId(id); }}
        onReturn={setReturnLoanRow}
        onExtend={setExtendLoanRow}
        onMark={markFromLoan}
        refreshKey={refreshKey}
        canIssue={canIssue}
      />
      <StudentPickerModal open={studentPickerOpen} onClose={() => setStudentPickerOpen(false)} onPick={setStudentDrawerId} />
      <IssueModal open={issueOpen} onClose={() => setIssueOpen(false)} initialQuery={issueQuery} libraryId={libraryId} libraries={libraries} onDone={refresh} onReturn={setReturnLoanRow} showToast={showToast} />
      <BookFormModal open={Boolean(bookForm)} onClose={() => setBookForm(null)} book={bookForm?.book || null} libraries={libraries} categories={categories} defaultLibraryId={libraryId} onSaved={refresh} showToast={showToast} />
      <AddCopiesModal open={Boolean(copiesFor)} onClose={() => setCopiesFor(null)} book={copiesFor} onSaved={refresh} showToast={showToast} />
      <ReturnModal open={Boolean(returnLoanRow)} onClose={() => setReturnLoanRow(null)} loan={returnLoanRow} libraries={libraries} deskLibraryId={libraryId} onDone={refresh} showToast={showToast} />
      <ExtendModal open={Boolean(extendLoanRow)} onClose={() => setExtendLoanRow(null)} loan={extendLoanRow} libraries={libraries} onDone={refresh} showToast={showToast} />
      <MarkModal open={Boolean(markTarget)} onClose={() => setMarkTarget(null)} target={markTarget} onDone={refresh} showToast={showToast} />
      <LibraryFormModal
        open={Boolean(libraryForm)}
        onClose={() => setLibraryForm(null)}
        library={libraryForm?.library || null}
        libraries={libraries}
        locations={locations}
        batches={batches}
        onSaved={refresh}
        showToast={showToast}
      />
      <CategoriesModal open={Boolean(categoriesOpen)} onClose={() => setCategoriesOpen(false)} categories={categories} onChanged={refresh} showToast={showToast} />
    </section>
  );
}
