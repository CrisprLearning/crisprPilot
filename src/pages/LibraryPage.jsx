import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import ToastRegion from '../components/ToastRegion';
import FilterDropdown from '../components/FilterDropdown';
import Icon from '../components/Icon';
import { confirmDialog } from '../components/DialogHost';
import { Can, usePermission } from '../lib/userStore';
import { PERMS } from '../lib/permissions';
import useDebouncedValue from '../hooks/useDebouncedValue';
import {
  COPY_CONDITIONS,
  COPY_STATUS,
  DEFAULT_LOAN_DAYS,
  addCopies,
  createBook,
  defaultDueDate,
  deleteBook,
  deleteLoan,
  dueDateToIso,
  extendLoan,
  getBook,
  getLibraryStats,
  getStudentHistory,
  issueLoan,
  libraryError,
  listBooks,
  listLibraryLocations,
  listLoans,
  lookupCopy,
  lookupStudents,
  returnLoan,
  toInputDate,
  updateBook,
  updateCopy,
} from '../lib/libraryApi';
import './LibraryPage.css';
import Select from '../components/Select';

// ─── Formatting helpers ──────────────────────────────────────────────────────

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatDate(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

function formatDateTime(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function initials(name = '') {
  return String(name).trim().split(/\s+/).slice(0, 2).map((w) => w[0] || '').join('').toUpperCase() || '??';
}

function getPageNumbers(currentPage, totalPages) {
  const out = [];
  if (totalPages <= 7) {
    for (let i = 1; i <= totalPages; i += 1) out.push(i);
    return out;
  }
  if (currentPage <= 4) out.push(1, 2, 3, 4, 5, '...', totalPages);
  else if (currentPage >= totalPages - 3) out.push(1, '...', totalPages - 4, totalPages - 3, totalPages - 2, totalPages - 1, totalPages);
  else out.push(1, '...', currentPage - 1, currentPage, currentPage + 1, '...', totalPages);
  return out;
}

function downloadCSV(filename, rows, columns) {
  const escape = (val) => {
    if (val == null) return '';
    const s = String(val);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [columns.map((c) => escape(c.label)).join(',')];
  rows.forEach((r) => lines.push(columns.map((c) => escape(typeof c.value === 'function' ? c.value(r) : r[c.value])).join(',')));
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function locationLabel(copy) {
  const parts = [copy?.locationName, copy?.almirah ? `Almirah ${copy.almirah}` : null, copy?.shelf ? `Shelf ${copy.shelf}` : null].filter(Boolean);
  return parts.length ? parts.join(' · ') : '—';
}

// Due-state pill for a loan row. Mirrors the mobile app: "Nd overdue" (red),
// "Due <date>" (blue), "Returned" (green).
function DuePill({ loan }) {
  if (loan.status === 'returned') {
    return <span className={`lib-pill ${loan.returnedLate ? 'warning' : 'success'}`}>Returned{loan.returnedLate ? ' late' : ''}</span>;
  }
  if (loan.status === 'overdue') {
    return <span className="lib-pill danger"><Icon className="ti ti-alarm-clock" /> {loan.daysOverdue}d overdue</span>;
  }
  if (loan.daysToDue === 0) return <span className="lib-pill warning">Due today</span>;
  if (loan.daysToDue != null && loan.daysToDue <= 3) return <span className="lib-pill warning">Due in {loan.daysToDue}d</span>;
  return <span className="lib-pill info">Due {formatDate(loan.dueAt)}</span>;
}

function CopyStatusPill({ status }) {
  const meta = COPY_STATUS[status] || { label: status, tone: 'muted' };
  return <span className={`lib-pill ${meta.tone}`}>{meta.label}</span>;
}

// `drawer` ('', 'drawer-wide' or 'drawer-xl') renders the shell as a right-side sheet.
function Modal({ open, onClose, title, icon = 'ti-book', size = '', drawer, children, footer, busy }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape' && !busy) onClose?.(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose, busy]);
  return (
    <div className={`legacy-modal-backdrop ${drawer !== undefined ? `is-drawer ${drawer} ` : ''}${open ? 'active' : ''}`} onClick={() => !busy && onClose?.()}>
      <div className={`legacy-modal-dialog ${size}`} role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div className="legacy-modal-header">
          <h3><Icon className={`ti ${icon}`} /> {title}</h3>
          <button type="button" className="legacy-modal-close" onClick={() => !busy && onClose?.()} aria-label="Close">
            <Icon className="ti ti-close" />
          </button>
        </div>
        <div className="legacy-modal-body">{open ? children : null}</div>
        {footer ? <div className="legacy-modal-footer">{footer}</div> : null}
      </div>
    </div>
  );
}

function Field({ label, required, hint, children, full }) {
  return (
    <label className={`field-cell${full ? ' full-span' : ''}`}>
      <div className="float-field float-always">
        {children}
        <span className="float-label">{label}{required && <span className="req"> *</span>}</span>
      </div>
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

// ─── Location fields (branch + almirah + shelf) ─────────────────────────────

function LocationFields({ value, onChange, locations }) {
  return (
    <>
      <Field label="Library location">
        <Select
          className="float-control"
          value={value.locationId || ''}
          onChange={(e) => {
            const id = e.target.value;
            const loc = locations.find((l) => String(l.id) === id);
            onChange({ ...value, locationId: id || null, locationName: loc?.name || '' });
          }}
        >
          <option value="">Select branch…</option>
          {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
        </Select>
      </Field>
      <Field label="Almirah / rack" hint="e.g. A1">
        <input className="float-control" placeholder=" " value={value.almirah || ''} onChange={(e) => onChange({ ...value, almirah: e.target.value })} />
      </Field>
      <Field label="Shelf / row" hint="e.g. S2">
        <input className="float-control" placeholder=" " value={value.shelf || ''} onChange={(e) => onChange({ ...value, shelf: e.target.value })} />
      </Field>
    </>
  );
}

// ─── Student typeahead (eligible = enrolled in an active batch) ─────────────

function StudentTypeahead({ value, onChange, autoFocus }) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const debounced = useDebouncedValue(query, 300);
  const ref = useRef(null);

  useEffect(() => {
    function handler(e) { if (ref.current && !ref.current.contains(e.target)) setOpen(false); }
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    setLoading(true);
    lookupStudents(debounced, { size: 10 })
      .then((list) => { if (!cancelled) setRows(Array.isArray(list) ? list : []); })
      .catch(() => { if (!cancelled) setRows([]); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [debounced, open]);

  if (value) {
    return (
      <div className="lib-student-chip">
        <span className="lib-ta-avatar">{initials(value.name)}</span>
        <div>
          <div style={{ fontWeight: 700, fontSize: 13 }}>{value.name}</div>
          <div className="lib-sub">{[value.mobile, value.batchName].filter(Boolean).join(' · ')}</div>
        </div>
        <button type="button" className="lib-chip-x" onClick={() => onChange(null)} aria-label="Change student"><Icon className="ti ti-close" /></button>
      </div>
    );
  }

  return (
    <div className="lib-typeahead" ref={ref}>
      <div className="float-field float-always">
        <input
          className="float-control"
          placeholder="Name or mobile…"
          value={query}
          autoFocus={autoFocus}
          onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
          onFocus={() => setOpen(true)}
        />
        <span className="float-label">Student <span className="req">*</span></span>
      </div>
      {open && (
        <div className="lib-typeahead-menu">
          {loading && rows.length === 0 ? (
            <div className="lib-typeahead-empty">Searching…</div>
          ) : rows.length === 0 ? (
            <div className="lib-typeahead-empty">No students match. Only students in an active batch can borrow.</div>
          ) : rows.map((st) => (
            <button
              key={st.id}
              type="button"
              className="lib-typeahead-item"
              disabled={!st.eligible}
              title={st.eligible ? '' : 'Not enrolled in an active batch'}
              onMouseDown={(e) => { e.preventDefault(); if (st.eligible) { onChange(st); setOpen(false); setQuery(''); } }}
            >
              <span className="lib-ta-avatar">{initials(st.name)}</span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <div>{st.name}</div>
                <div className="lib-ta-meta">
                  {[st.mobile, st.batchName || 'No batch'].filter(Boolean).join(' · ')}
                  {!st.eligible && ' · not eligible'}
                </div>
              </span>
              {st.eligible ? <span className="lib-pill success">Enrolled</span> : <span className="lib-pill muted">Inactive</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Issue / scan modal ─────────────────────────────────────────────────────

function IssueModal({ open, onClose, initialCode, onDone, showToast, canIssue }) {
  const [code, setCode] = useState('');
  const [looking, setLooking] = useState(false);
  const [copy, setCopy] = useState(null);
  const [lookupErr, setLookupErr] = useState('');
  const [student, setStudent] = useState(null);
  const [due, setDue] = useState(toInputDate(defaultDueDate()));
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const codeRef = useRef(null);

  const reset = useCallback(() => {
    setCode(initialCode || '');
    setCopy(null);
    setLookupErr('');
    setStudent(null);
    setDue(toInputDate(defaultDueDate()));
    setNote('');
  }, [initialCode]);

  useEffect(() => {
    if (!open) return;
    reset();
    if (initialCode) doLookup(initialCode);
    else setTimeout(() => codeRef.current?.focus(), 50);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialCode]);

  async function doLookup(value) {
    const c = String(value ?? code).trim();
    if (!c) return;
    setLooking(true);
    setLookupErr('');
    setCopy(null);
    try {
      const found = await lookupCopy(c);
      setCopy(found);
    } catch (err) {
      setLookupErr(libraryError(err).message);
    } finally {
      setLooking(false);
    }
  }

  async function submitIssue(e) {
    e?.preventDefault?.();
    if (!copy || copy.status !== 'available') return;
    if (!student) return showToast('error', 'Pick a student', 'Choose the student borrowing this copy.');
    const dueAt = dueDateToIso(due);
    if (!dueAt) return showToast('error', 'Pick a due date', 'Enter the date the book must be returned by.');
    setBusy(true);
    try {
      const loan = await issueLoan({ copyId: copy.id, studentId: student.id, dueAt, note });
      showToast('success', 'Book issued', `"${loan.bookTitle}" (${loan.copyCode}) issued to ${loan.studentName}, due ${formatDate(loan.dueAt)}.`);
      onDone?.();
      onClose();
    } catch (err) {
      const info = libraryError(err);
      showToast('error', 'Could not issue', info.message);
    } finally {
      setBusy(false);
    }
  }

  async function quickReturn() {
    const loan = copy?.currentLoan;
    if (!loan) return;
    const ok = await confirmDialog({
      title: 'Mark as returned?',
      message: `"${copy.book?.title}" (${copy.code}) from ${loan.studentName}.`,
      confirmLabel: 'Returned',
    });
    if (!ok) return;
    setBusy(true);
    try {
      await returnLoan(loan.id);
      showToast('success', 'Book returned', `${copy.code} is back on the shelf.`);
      onDone?.();
      onClose();
    } catch (err) {
      showToast('error', 'Could not return', libraryError(err).message);
    } finally {
      setBusy(false);
    }
  }

  function setDueInDays(n) {
    const d = new Date(); d.setDate(d.getDate() + n);
    setDue(toInputDate(d));
  }

  const dueDays = useMemo(() => {
    if (!due) return null;
    const d = new Date(`${due}T00:00:00`);
    const t = new Date(); t.setHours(0, 0, 0, 0);
    return Math.round((d - t) / 86400000);
  }, [due]);

  const canSubmit = copy && copy.status === 'available' && student && due && !busy;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Issue a Book"
      icon="ti-export"
      size="legacy-large"
      drawer=""
      busy={busy}
      footer={(
        <>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="button" className="legacy-btn legacy-btn-success" onClick={submitIssue} disabled={!canSubmit || !canIssue}>
            {busy ? 'Issuing…' : 'Issue Book'}
          </button>
        </>
      )}
    >
      <form className="form-modal" onSubmit={(e) => { e.preventDefault(); if (!copy) doLookup(); else submitIssue(e); }}>
        <div className="asset-form-section">
          <div className="asset-form-section-title"><Icon className="ti ti-barcode" /> 1. Book copy</div>
          <div className="asset-form-grid">
            <label className="field-cell full-span">
              <div className="float-field float-always" style={{ display: 'flex', gap: 8 }}>
                <input
                  ref={codeRef}
                  className="float-control"
                  placeholder="Scan or type the copy code, e.g. LIB-PHY-001-03"
                  value={code}
                  onChange={(e) => { setCode(e.target.value.toUpperCase()); if (copy) { setCopy(null); setStudent(null); } }}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); doLookup(); } }}
                  autoComplete="off"
                  spellCheck={false}
                />
                <span className="float-label">Book code <span className="req">*</span></span>
                <button type="button" className="lib-inline-btn primary" onClick={() => doLookup()} disabled={looking || !code.trim()} style={{ alignSelf: 'center' }}>
                  <Icon className={`ti ${looking ? 'ti-reload' : 'ti-search'}`} /> {looking ? 'Looking…' : 'Find'}
                </button>
              </div>
              <span className="field-hint">Every physical copy carries its own code. A barcode scanner works here too — scan and the copy is looked up.</span>
            </label>
          </div>

          {lookupErr && (
            <div className="lib-copy-card danger">
              <span className="lib-copy-icon"><Icon className="ti ti-alert-triangle" /></span>
              <div className="lib-copy-body">
                <h5>Not found</h5>
                <div className="lib-sub">{lookupErr}</div>
              </div>
            </div>
          )}

          {copy && (
            <div className={`lib-copy-card ${copy.status === 'available' ? '' : copy.status === 'issued' ? 'warn' : 'danger'}`}>
              <span className="lib-copy-icon"><Icon className="ti ti-book" /></span>
              <div className="lib-copy-body">
                <h5>{copy.book?.title}</h5>
                <div className="lib-sub">
                  {[copy.book?.author, copy.book?.category].filter(Boolean).join(' · ')}
                </div>
                <div className="lib-drawer-meta" style={{ marginTop: 8 }}>
                  <span>Code <span className="lib-code">{copy.code}</span></span>
                  <span>Location <strong>{locationLabel(copy)}</strong></span>
                  <span>Status <CopyStatusPill status={copy.status} /></span>
                </div>
                {copy.status === 'issued' && copy.currentLoan && (
                  <div style={{ marginTop: 10, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 12.5 }}>
                      Currently with <strong>{copy.currentLoan.studentName}</strong> since {formatDate(copy.currentLoan.issuedAt)} · <DuePill loan={copy.currentLoan} />
                    </span>
                    {canIssue && (
                      <button type="button" className="lib-inline-btn primary" onClick={quickReturn} disabled={busy}>
                        <Icon className="ti ti-import" /> Mark returned
                      </button>
                    )}
                  </div>
                )}
                {['lost', 'damaged', 'retired'].includes(copy.status) && (
                  <div className="lib-sub" style={{ marginTop: 8, color: '#b91c1c' }}>This copy is marked {copy.status} and cannot be issued. Update its status from the catalog first.</div>
                )}
              </div>
            </div>
          )}
        </div>

        {copy && copy.status === 'available' && (
          <>
            <div className="asset-form-section">
              <div className="asset-form-section-title"><Icon className="ti ti-user" /> 2. Student</div>
              <div className="asset-form-grid">
                <div className="field-cell full-span">
                  <StudentTypeahead value={student} onChange={setStudent} autoFocus />
                  {!student && <span className="field-hint">Only students enrolled in an active batch can borrow.</span>}
                </div>
              </div>
            </div>

            <div className="asset-form-section">
              <div className="asset-form-section-title"><Icon className="ti ti-calendar" /> 3. Return by</div>
              <div className="asset-form-grid">
                <Field label="Due date" required>
                  <input type="date" className="float-control" value={due} min={toInputDate(new Date())} onChange={(e) => setDue(e.target.value)} />
                </Field>
                <div className="field-cell">
                  <div className="lib-due-quick" style={{ marginTop: 10 }}>
                    {[7, 14, 21, 30].map((n) => (
                      <button key={n} type="button" className={dueDays === n ? 'active' : ''} onClick={() => setDueInDays(n)}>{n} days</button>
                    ))}
                  </div>
                  <span className="field-hint">Default loan period is {DEFAULT_LOAN_DAYS} days.</span>
                </div>
                <Field label="Note" full>
                  <input className="float-control" placeholder=" " value={note} onChange={(e) => setNote(e.target.value)} />
                </Field>
              </div>
            </div>
          </>
        )}
      </form>
    </Modal>
  );
}

// ─── Add / edit title modal ─────────────────────────────────────────────────

const EMPTY_BOOK = { title: '', author: '', publisher: '', isbn: '', edition: '', category: '', codePrefix: '', description: '', copies: 1 };

function BookFormModal({ open, onClose, book, locations, onSaved, showToast }) {
  const [form, setForm] = useState(EMPTY_BOOK);
  const [loc, setLoc] = useState({ locationId: null, locationName: '', almirah: '', shelf: '' });
  const [busy, setBusy] = useState(false);
  const isEdit = Boolean(book?.id);

  useEffect(() => {
    if (!open) return;
    if (book) setForm({ ...EMPTY_BOOK, ...book, copies: 0 });
    else setForm(EMPTY_BOOK);
    setLoc({ locationId: locations[0]?.id || null, locationName: locations[0]?.name || '', almirah: '', shelf: '' });
  }, [open, book, locations]);

  function set(k) { return (e) => setForm((f) => ({ ...f, [k]: e.target.value })); }

  function suggestPrefix() {
    if (form.codePrefix) return;
    const cat = (form.category || 'GEN').replace(/[^a-z]/gi, '').slice(0, 3).toUpperCase() || 'GEN';
    setForm((f) => ({ ...f, codePrefix: `LIB-${cat}-` }));
  }

  async function submit(e) {
    e.preventDefault();
    if (!form.title.trim()) return showToast('error', 'Missing title', 'Enter the book title.');
    if (!form.codePrefix.trim()) return showToast('error', 'Missing code prefix', 'Each title needs a code prefix; copies are numbered from it.');
    setBusy(true);
    try {
      const body = {
        title: form.title, author: form.author, publisher: form.publisher, isbn: form.isbn, edition: form.edition,
        category: form.category, codePrefix: form.codePrefix.trim().toUpperCase(), description: form.description,
      };
      if (isEdit) {
        await updateBook(book.id, body);
        showToast('success', 'Title updated', `"${body.title}" saved.`);
      } else {
        const created = await createBook({ ...body, copies: Number(form.copies) || 0, location: loc });
        showToast('success', 'Title added', `"${created.title}" added with ${created.copiesTotal} cop${created.copiesTotal === 1 ? 'y' : 'ies'}.`);
      }
      onSaved?.();
      onClose();
    } catch (err) {
      showToast('error', isEdit ? 'Could not save' : 'Could not add', libraryError(err).message);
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
      busy={busy}
      footer={(
        <>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" form="lib-book-form" className="legacy-btn legacy-btn-success" disabled={busy}>{busy ? 'Saving…' : isEdit ? 'Save Changes' : 'Add to Catalog'}</button>
        </>
      )}
    >
      <form id="lib-book-form" className="form-modal" onSubmit={submit}>
        <div className="asset-form-section">
          <div className="asset-form-section-title"><Icon className="ti ti-book" /> Title details</div>
          <div className="asset-form-grid">
            <Field label="Title" required full>
              <input className="float-control" placeholder=" " value={form.title} onChange={set('title')} autoFocus />
            </Field>
            <Field label="Author">
              <input className="float-control" placeholder=" " value={form.author} onChange={set('author')} />
            </Field>
            <Field label="Publisher">
              <input className="float-control" placeholder=" " value={form.publisher} onChange={set('publisher')} />
            </Field>
            <Field label="Category" hint="e.g. Physics, Chemistry, Biology">
              <input className="float-control" placeholder=" " value={form.category} onChange={set('category')} onBlur={suggestPrefix} list="lib-categories" />
            </Field>
            <Field label="Edition / year">
              <input className="float-control" placeholder=" " value={form.edition} onChange={set('edition')} />
            </Field>
            <Field label="ISBN">
              <input className="float-control" placeholder=" " value={form.isbn} onChange={set('isbn')} />
            </Field>
            <Field label="Code prefix" required hint="Copies are coded <prefix>-01, -02, … Must be unique per title.">
              <input className="float-control" placeholder=" " value={form.codePrefix} onChange={(e) => setForm((f) => ({ ...f, codePrefix: e.target.value.toUpperCase() }))} spellCheck={false} />
            </Field>
            <Field label="Description" full>
              <input className="float-control" placeholder=" " value={form.description} onChange={set('description')} />
            </Field>
          </div>
        </div>

        {!isEdit && (
          <div className="asset-form-section">
            <div className="asset-form-section-title"><Icon className="ti ti-layers" /> Copies &amp; location</div>
            <div className="asset-form-grid">
              <Field label="Number of copies" required hint="Each copy gets its own code and can be issued separately.">
                <input type="number" min="0" max="500" className="float-control" placeholder=" " value={form.copies} onChange={set('copies')} />
              </Field>
              <LocationFields value={loc} onChange={setLoc} locations={locations} />
            </div>
          </div>
        )}
      </form>
    </Modal>
  );
}

// ─── Add copies modal ───────────────────────────────────────────────────────

function AddCopiesModal({ open, onClose, book, locations, onSaved, showToast }) {
  const [count, setCount] = useState(1);
  const [loc, setLoc] = useState({ locationId: null, locationName: '', almirah: '', shelf: '' });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setCount(1);
    const first = book?.copies?.[0];
    setLoc({
      locationId: first?.locationId || locations[0]?.id || null,
      locationName: first?.locationName || locations[0]?.name || '',
      almirah: first?.almirah || '',
      shelf: first?.shelf || '',
    });
  }, [open, book, locations]);

  async function submit(e) {
    e.preventDefault();
    const n = Number(count);
    if (!n || n < 1) return showToast('error', 'How many?', 'Enter at least one copy.');
    setBusy(true);
    try {
      const created = await addCopies(book.id, { count: n, location: loc });
      showToast('success', 'Copies added', `${created.length} cop${created.length === 1 ? 'y' : 'ies'} added: ${created.map((c) => c.code).join(', ')}`);
      onSaved?.();
      onClose();
    } catch (err) {
      showToast('error', 'Could not add copies', libraryError(err).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Add Copies — ${book?.title || ''}`}
      icon="ti-plus"
      busy={busy}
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
            <Field label="Number of copies" required hint={`Codes continue from the last one (${book?.codePrefix || ''}-…).`}>
              <input type="number" min="1" max="500" className="float-control" placeholder=" " value={count} onChange={(e) => setCount(e.target.value)} autoFocus />
            </Field>
            <LocationFields value={loc} onChange={setLoc} locations={locations} />
          </div>
        </div>
      </form>
    </Modal>
  );
}

// ─── Edit copy modal (code / location / status) ────────────────────────────

function CopyEditModal({ open, onClose, copy, locations, onSaved, showToast }) {
  const [form, setForm] = useState({ code: '', status: 'available', condition: 'good', notes: '' });
  const [loc, setLoc] = useState({ locationId: null, locationName: '', almirah: '', shelf: '' });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open || !copy) return;
    setForm({ code: copy.code, status: copy.status, condition: copy.condition || 'good', notes: copy.notes || '' });
    setLoc({ locationId: copy.locationId || null, locationName: copy.locationName || '', almirah: copy.almirah || '', shelf: copy.shelf || '' });
  }, [open, copy]);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    try {
      const body = { code: form.code, condition: form.condition, notes: form.notes, ...loc };
      if (copy.status !== 'issued') body.status = form.status;
      await updateCopy(copy.id, body);
      showToast('success', 'Copy updated', `${form.code} saved.`);
      onSaved?.();
      onClose();
    } catch (err) {
      showToast('error', 'Could not save copy', libraryError(err).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Edit Copy — ${copy?.code || ''}`}
      icon="ti-pencil"
      busy={busy}
      footer={(
        <>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" form="lib-copy-form" className="legacy-btn legacy-btn-success" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
        </>
      )}
    >
      <form id="lib-copy-form" className="form-modal" onSubmit={submit}>
        <div className="asset-form-section">
          <div className="asset-form-grid">
            <Field label="Copy code" required>
              <input className="float-control" placeholder=" " value={form.code} onChange={(e) => setForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))} spellCheck={false} />
            </Field>
            <Field label="Status" hint={copy?.status === 'issued' ? 'Issued copies change status when returned.' : ''}>
              <Select className="float-control" value={form.status} disabled={copy?.status === 'issued'} onChange={(e) => setForm((f) => ({ ...f, status: e.target.value }))}>
                {Object.entries(COPY_STATUS).filter(([k]) => k !== 'issued' || copy?.status === 'issued').map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </Select>
            </Field>
            <Field label="Condition">
              <Select className="float-control" value={form.condition} onChange={(e) => setForm((f) => ({ ...f, condition: e.target.value }))}>
                {COPY_CONDITIONS.map((c) => <option key={c} value={c}>{c[0].toUpperCase() + c.slice(1)}</option>)}
              </Select>
            </Field>
            <LocationFields value={loc} onChange={setLoc} locations={locations} />
            <Field label="Notes" full>
              <input className="float-control" placeholder=" " value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} />
            </Field>
          </div>
        </div>
      </form>
    </Modal>
  );
}

// ─── Return modal ───────────────────────────────────────────────────────────

function ReturnModal({ open, onClose, loan, onDone, showToast }) {
  const [condition, setCondition] = useState('good');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (open) { setCondition('good'); setNote(''); } }, [open]);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    try {
      await returnLoan(loan.id, { condition: condition === 'good' ? undefined : condition, note });
      showToast('success', 'Book returned', `"${loan.bookTitle}" (${loan.copyCode}) returned by ${loan.studentName}.`);
      onDone?.();
      onClose();
    } catch (err) {
      showToast('error', 'Could not return', libraryError(err).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Return Book"
      icon="ti-import"
      busy={busy}
      footer={(
        <>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" form="lib-return-form" className="legacy-btn legacy-btn-success" disabled={busy}>{busy ? 'Saving…' : 'Mark Returned'}</button>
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
            </div>
          </div>
          <div className="asset-form-section">
            <div className="asset-form-grid">
              <Field label="Condition on return" hint="Damaged or lost copies are taken off the shelf.">
                <Select className="float-control" value={condition} onChange={(e) => setCondition(e.target.value)}>
                  <option value="good">Good</option>
                  <option value="fair">Fair (wear and tear)</option>
                  <option value="damaged">Damaged</option>
                  <option value="lost">Lost — not returned</option>
                </Select>
              </Field>
              <Field label="Note">
                <input className="float-control" placeholder=" " value={note} onChange={(e) => setNote(e.target.value)} />
              </Field>
            </div>
          </div>
        </form>
      )}
    </Modal>
  );
}

// ─── Extend due date modal ──────────────────────────────────────────────────

function ExtendModal({ open, onClose, loan, onDone, showToast }) {
  const [due, setDue] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open || !loan) return;
    const base = new Date(loan.dueAt) < new Date() ? new Date() : new Date(loan.dueAt);
    base.setDate(base.getDate() + 7);
    setDue(toInputDate(base));
  }, [open, loan]);

  async function submit(e) {
    e.preventDefault();
    const iso = dueDateToIso(due);
    if (!iso) return showToast('error', 'Pick a date', 'Choose the new due date.');
    setBusy(true);
    try {
      const updated = await extendLoan(loan.id, iso);
      showToast('success', 'Due date extended', `"${updated.bookTitle}" now due ${formatDate(updated.dueAt)}.`);
      onDone?.();
      onClose();
    } catch (err) {
      showToast('error', 'Could not extend', libraryError(err).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Extend Due Date"
      icon="ti-time"
      busy={busy}
      footer={(
        <>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" form="lib-extend-form" className="legacy-btn legacy-btn-success" disabled={busy}>{busy ? 'Saving…' : 'Extend'}</button>
        </>
      )}
    >
      {loan && (
        <form id="lib-extend-form" className="form-modal" onSubmit={submit}>
          <p style={{ margin: '4px 0 12px', fontSize: 13 }}>
            <strong>{loan.bookTitle}</strong> <span className="lib-code">{loan.copyCode}</span> with {loan.studentName}, currently due {formatDate(loan.dueAt)}.
          </p>
          <div className="asset-form-section">
            <div className="asset-form-grid">
              <Field label="New due date" required>
                <input type="date" className="float-control" value={due} min={toInputDate(new Date())} onChange={(e) => setDue(e.target.value)} />
              </Field>
            </div>
          </div>
        </form>
      )}
    </Modal>
  );
}

// ─── Loan history timeline (shared by book + student drawers) ──────────────

function LoanTimeline({ loans, onOpenStudent, onOpenBook, showCopy = true, showStudent = true, showTitle = true }) {
  if (!loans?.length) return <p className="lib-sub" style={{ margin: 0 }}>Never issued.</p>;
  return (
    <ul className="lib-timeline">
      {loans.map((l) => (
        <li key={l.id} className={l.status}>
          <div className="lib-tl-title">
            {showStudent && (onOpenStudent
              ? <button type="button" className="lib-row-link" onClick={() => onOpenStudent(l.studentId)}>{l.studentName}</button>
              : l.studentName)}
            {showStudent && showCopy && ' · '}
            {showCopy && showTitle && (onOpenBook
              ? <button type="button" className="lib-row-link" onClick={() => onOpenBook(l.bookId)}>{l.bookTitle}</button>
              : l.bookTitle)}
            {showCopy && <> <span className="lib-code">{l.copyCode}</span></>}
            {' '}<DuePill loan={l} />
          </div>
          <div className="lib-tl-meta">
            Issued {formatDate(l.issuedAt)}{l.issuedBy ? ` by ${l.issuedBy}` : ''} · Due {formatDate(l.dueAt)}
            {l.returnedAt ? ` · Returned ${formatDate(l.returnedAt)}${l.returnedBy ? ` to ${l.returnedBy}` : ''}` : ''}
            {l.extensions?.length ? ` · Extended ${l.extensions.length}×` : ''}
            {l.batchName ? ` · ${l.batchName}` : ''}
            {l.note ? ` · ${l.note}` : ''}
          </div>
        </li>
      ))}
    </ul>
  );
}

// ─── Book drawer: copies with locations + full issue history ───────────────

function BookDrawer({ bookId, onClose, locations, onChanged, onOpenStudent, onIssueCode, showToast, canEdit, canIssue }) {
  const [book, setBook] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [editCopy, setEditCopy] = useState(null);
  const [addOpen, setAddOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [copyFilter, setCopyFilter] = useState('');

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

  useEffect(() => { load(); }, [load]);

  function changed() { load(); onChanged?.(); }

  async function removeBook() {
    const ok = await confirmDialog({
      title: 'Delete this title?',
      message: `"${book.title}" and its ${book.copiesTotal} cop${book.copiesTotal === 1 ? 'y' : 'ies'} will be removed from the catalog along with their history. Issued copies must be returned first.`,
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!ok) return;
    try {
      await deleteBook(book.id);
      showToast('success', 'Title deleted', `"${book.title}" removed from the catalog.`);
      onChanged?.();
      onClose();
    } catch (err) {
      showToast('error', 'Could not delete', libraryError(err).message);
    }
  }

  const loans = useMemo(() => {
    const all = book?.loans || [];
    return copyFilter ? all.filter((l) => l.copyId === copyFilter) : all;
  }, [book, copyFilter]);

  return (
    <Modal open={Boolean(bookId)} onClose={onClose} title="Title Details" icon="ti-book" size="legacy-xl" drawer="drawer-xl">
      {loading && !book ? (
        <p className="lib-sub">Loading…</p>
      ) : error ? (
        <div className="ear-empty-state"><Icon className="ti ti-alert-triangle" style={{ color: '#dc2626' }} /><h4>Couldn't load title</h4><p>{error}</p></div>
      ) : book && (
        <>
          <div className="lib-drawer-head">
            <div style={{ minWidth: 0 }}>
              <h4>{book.title}</h4>
              <div className="lib-drawer-meta">
                {book.author && <span>by <strong>{book.author}</strong></span>}
                {book.publisher && <span>{book.publisher}</span>}
                {book.edition && <span>{book.edition}</span>}
                {book.category && <span><span className="lib-pill muted">{book.category}</span></span>}
                <span>Prefix <span className="lib-code">{book.codePrefix}</span></span>
                {book.isbn && <span>ISBN <strong>{book.isbn}</strong></span>}
              </div>
              {book.description && <p className="lib-sub" style={{ marginTop: 6 }}>{book.description}</p>}
            </div>
            <div className="lib-actions">
              {canEdit && <button type="button" className="lib-inline-btn" onClick={() => setEditOpen(true)}><Icon className="ti ti-pencil" /> Edit</button>}
              {canEdit && <button type="button" className="lib-inline-btn" onClick={() => setAddOpen(true)}><Icon className="ti ti-plus" /> Add copies</button>}
              {canEdit && <button type="button" className="lib-inline-btn" style={{ color: '#b91c1c' }} onClick={removeBook}><Icon className="ti ti-trash" /> Delete</button>}
            </div>
          </div>

          <div className="lib-kpis">
            <div className="lib-kpi"><div className="lib-kpi-value">{book.copiesTotal}</div><div className="lib-kpi-label">Copies</div></div>
            <div className="lib-kpi"><div className="lib-kpi-value" style={{ color: '#166534' }}>{book.copiesAvailable}</div><div className="lib-kpi-label">On shelf</div></div>
            <div className="lib-kpi"><div className="lib-kpi-value" style={{ color: '#075985' }}>{book.copiesIssued}</div><div className="lib-kpi-label">Issued</div></div>
            <div className={`lib-kpi${book.loans?.some((l) => l.status === 'overdue') ? ' danger' : ''}`}><div className="lib-kpi-value">{book.loans?.filter((l) => l.status === 'overdue').length || 0}</div><div className="lib-kpi-label">Overdue</div></div>
            <div className="lib-kpi"><div className="lib-kpi-value">{book.timesIssued}</div><div className="lib-kpi-label">Times issued</div></div>
          </div>

          <div className="lib-section-title"><Icon className="ti ti-layers" /> Copies &amp; locations <span className="lib-tab-count">{book.copies.length}</span></div>
          <div className="lib-mini-wrap">
            <table className="lib-mini-table">
              <thead>
                <tr><th>Code</th><th>Location</th><th>Status</th><th>With</th><th>Condition</th><th style={{ width: 150 }}></th></tr>
              </thead>
              <tbody>
                {book.copies.length === 0 && <tr><td colSpan={6} className="muted">No copies yet.</td></tr>}
                {book.copies.map((c) => (
                  <tr key={c.id}>
                    <td><span className="lib-code">{c.code}</span></td>
                    <td>{locationLabel(c)}</td>
                    <td><CopyStatusPill status={c.status} /></td>
                    <td>
                      {c.currentLoan ? (
                        <>
                          <button type="button" className="lib-row-link" onClick={() => onOpenStudent(c.currentLoan.studentId)}>{c.currentLoan.studentName}</button>
                          <div className="lib-sub"><DuePill loan={c.currentLoan} /></div>
                        </>
                      ) : <span className="muted">—</span>}
                    </td>
                    <td className="muted">{c.condition || 'good'}{c.notes ? ` · ${c.notes}` : ''}</td>
                    <td>
                      <div className="lib-actions">
                        <button type="button" className="lib-inline-btn" title="Show history for this copy" onClick={() => setCopyFilter(copyFilter === c.id ? '' : c.id)}>
                          <Icon className="ti ti-time" /> {c.timesIssued}
                        </button>
                        {canIssue && c.status === 'available' && (
                          <button type="button" className="lib-inline-btn primary" onClick={() => onIssueCode(c.code)}><Icon className="ti ti-export" /> Issue</button>
                        )}
                        {canEdit && <button type="button" className="lib-inline-btn" onClick={() => setEditCopy(c)} aria-label="Edit copy"><Icon className="ti ti-pencil" /></button>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="lib-section-title">
            <Icon className="ti ti-time" /> Issue history <span className="lib-tab-count">{loans.length}</span>
            {copyFilter && (
              <button type="button" className="lib-inline-btn" onClick={() => setCopyFilter('')} style={{ marginLeft: 'auto' }}>
                <Icon className="ti ti-close" /> Showing {book.copies.find((c) => c.id === copyFilter)?.code} only
              </button>
            )}
          </div>
          <LoanTimeline loans={loans} onOpenStudent={onOpenStudent} showCopy showStudent showTitle={false} />

          <BookFormModal open={editOpen} onClose={() => setEditOpen(false)} book={book} locations={locations} onSaved={changed} showToast={showToast} />
          <AddCopiesModal open={addOpen} onClose={() => setAddOpen(false)} book={book} locations={locations} onSaved={changed} showToast={showToast} />
          <CopyEditModal open={Boolean(editCopy)} onClose={() => setEditCopy(null)} copy={editCopy} locations={locations} onSaved={changed} showToast={showToast} />
        </>
      )}
    </Modal>
  );
}

// ─── Student drawer: who holds what + borrowing history ────────────────────

function StudentDrawer({ studentId, onClose, onOpenBook, onReturn, onExtend, refreshKey, canIssue }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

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
    <Modal open={Boolean(studentId)} onClose={onClose} title="Student Borrowing History" icon="ti-user" size="legacy-large" drawer="drawer-wide">
      {loading && !data ? (
        <p className="lib-sub">Loading…</p>
      ) : error ? (
        <div className="ear-empty-state"><Icon className="ti ti-alert-triangle" style={{ color: '#dc2626' }} /><h4>Couldn't load student</h4><p>{error}</p></div>
      ) : data && (
        <>
          <div className="lib-drawer-head">
            <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
              <span className="lib-ta-avatar" style={{ width: 44, height: 44, borderRadius: '50%', background: '#006073', color: '#fff', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700 }}>{initials(data.name)}</span>
              <div>
                <h4 style={{ marginBottom: 2 }}>{data.name}</h4>
                <div className="lib-drawer-meta">
                  {data.mobile && <span>{data.mobile}</span>}
                  {data.batchName ? <span>{data.batchName}</span> : <span>No batch</span>}
                  {data.eligible ? <span className="lib-pill success">Enrolled · can borrow</span> : <span className="lib-pill muted">Not in an active batch</span>}
                </div>
              </div>
            </div>
            <Link to={`/student-360?id=${encodeURIComponent(data.id)}`} className="lib-inline-btn"><Icon className="ti ti-user" /> Open Student 360</Link>
          </div>

          <div className="lib-kpis">
            <div className="lib-kpi"><div className="lib-kpi-value">{data.stats?.total ?? data.loans.length}</div><div className="lib-kpi-label">Books borrowed</div></div>
            <div className="lib-kpi"><div className="lib-kpi-value" style={{ color: '#075985' }}>{data.stats?.holding ?? holding.length}</div><div className="lib-kpi-label">Holding now</div></div>
            <div className={`lib-kpi${(data.stats?.overdue || 0) > 0 ? ' danger' : ''}`}><div className="lib-kpi-value">{data.stats?.overdue ?? 0}</div><div className="lib-kpi-label">Overdue</div></div>
            <div className="lib-kpi"><div className="lib-kpi-value">{data.stats?.returnedLate ?? 0}</div><div className="lib-kpi-label">Returned late</div></div>
          </div>

          <div className="lib-section-title"><Icon className="ti ti-book" /> Currently holding <span className={`lib-tab-count${holding.some((l) => l.status === 'overdue') ? ' danger' : ''}`}>{holding.length}</span></div>
          {holding.length === 0 ? <p className="lib-sub" style={{ margin: 0 }}>Nothing issued right now.</p> : (
            <div className="lib-mini-wrap">
              <table className="lib-mini-table">
                <thead><tr><th>Book</th><th>Issued</th><th>Due</th><th style={{ width: 170 }}></th></tr></thead>
                <tbody>
                  {holding.map((l) => (
                    <tr key={l.id}>
                      <td>
                        <button type="button" className="lib-row-link" onClick={() => onOpenBook(l.bookId)}>{l.bookTitle}</button>
                        <div className="lib-sub"><span className="lib-code">{l.copyCode}</span></div>
                      </td>
                      <td className="muted">{formatDate(l.issuedAt)}</td>
                      <td><DuePill loan={l} /></td>
                      <td>
                        {canIssue && (
                          <div className="lib-actions">
                            <button type="button" className="lib-inline-btn" onClick={() => onExtend(l)}><Icon className="ti ti-time" /> Extend</button>
                            <button type="button" className="lib-inline-btn primary" onClick={() => onReturn(l)}><Icon className="ti ti-import" /> Return</button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="lib-section-title"><Icon className="ti ti-time" /> Past loans <span className="lib-tab-count">{past.length}</span></div>
          <LoanTimeline loans={past} onOpenBook={onOpenBook} showStudent={false} />
        </>
      )}
    </Modal>
  );
}

// ─── Loans table (Issued / Due / History tabs) ─────────────────────────────

function LoansTable({ rows, loading, emptyTitle, emptyText, onOpenBook, onOpenStudent, onReturn, onExtend, onDelete, showReturned, canIssue, canDelete }) {
  return (
    <div className="students-table-container" style={{ background: 'white', border: '1px solid var(--line)' }}>
      <table className={`students-table ${loading ? 'thead-loading' : ''}`}>
        <thead>
          <tr>
            <th>Book</th>
            <th>Student</th>
            <th>Issued</th>
            <th>Due</th>
            {showReturned && <th>Returned</th>}
            <th>Status</th>
            <th style={{ width: 200 }}></th>
          </tr>
        </thead>
        <tbody>
          {loading ? Array.from({ length: 6 }, (_, i) => (
            <tr key={`sk-${i}`}>{Array.from({ length: showReturned ? 7 : 6 }, (_, j) => <td key={j}><div className="table-skeleton medium" /></td>)}</tr>
          )) : rows.length === 0 ? (
            <tr>
              <td colSpan={showReturned ? 7 : 6}>
                <div className="ear-empty-state" style={{ border: 'none', padding: '32px 0' }}>
                  <Icon className="ti ti-check" style={{ color: '#16a34a' }} />
                  <h4>{emptyTitle}</h4>
                  <p>{emptyText}</p>
                </div>
              </td>
            </tr>
          ) : rows.map((l) => (
            <tr key={l.id}>
              <td>
                <button type="button" className="lib-row-link" onClick={() => onOpenBook(l.bookId)}>{l.bookTitle}</button>
                <div className="lib-sub"><span className="lib-code">{l.copyCode}</span></div>
              </td>
              <td>
                <button type="button" className="lib-row-link" onClick={() => onOpenStudent(l.studentId)}>{l.studentName}</button>
                <div className="lib-sub">{[l.studentMobile, l.batchName].filter(Boolean).join(' · ')}</div>
              </td>
              <td className="ear-td-muted lib-nowrap">
                {formatDate(l.issuedAt)}
                {l.issuedBy && <div className="lib-sub">by {l.issuedBy}</div>}
              </td>
              <td className="ear-td-muted lib-nowrap">
                {formatDate(l.dueAt)}
                {l.extensions?.length > 0 && <div className="lib-sub">extended {l.extensions.length}×</div>}
              </td>
              {showReturned && <td className="ear-td-muted lib-nowrap">{l.returnedAt ? formatDate(l.returnedAt) : '—'}</td>}
              <td><DuePill loan={l} /></td>
              <td>
                <div className="lib-actions">
                  {l.status !== 'returned' && canIssue && (
                    <>
                      <button type="button" className="lib-inline-btn" onClick={() => onExtend(l)}><Icon className="ti ti-time" /> Extend</button>
                      <button type="button" className="lib-inline-btn primary" onClick={() => onReturn(l)}><Icon className="ti ti-import" /> Return</button>
                    </>
                  )}
                  {l.status === 'returned' && canDelete && (
                    <button type="button" className="lib-inline-btn" title="Delete this record" onClick={() => onDelete(l)} aria-label="Delete record"><Icon className="ti ti-trash" /></button>
                  )}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Pagination({ page, totalPages, total, size, onPage, onSize }) {
  if (!total) return null;
  return (
    <div className="pagination-container">
      <div className="pagination-info">
        Showing {(page - 1) * size + 1}–{Math.min(page * size, total)} of {total}
        <Select className="page-size-select" value={size} onChange={(e) => onSize(Number(e.target.value))} style={{ marginLeft: 10 }}>
          {[20, 50, 100].map((n) => <option key={n} value={n}>{n} / page</option>)}
        </Select>
      </div>
      <div className="pagination-controls">
        <button type="button" className="pagination-btn" disabled={page <= 1} onClick={() => onPage(page - 1)}><Icon className="ti ti-angle-left" /></button>
        {getPageNumbers(page, totalPages).map((p, i) => (p === '...'
          ? <span key={`e${i}`} className="pagination-ellipsis">…</span>
          : <button key={p} type="button" className={`pagination-btn${p === page ? ' active' : ''}`} onClick={() => onPage(p)}>{p}</button>))}
        <button type="button" className="pagination-btn" disabled={page >= totalPages} onClick={() => onPage(page + 1)}><Icon className="ti ti-angle-right" /></button>
      </div>
    </div>
  );
}

// ─── Page ───────────────────────────────────────────────────────────────────

const TABS = [
  { id: 'issued', label: 'Issued', icon: 'ti-export' },
  { id: 'due', label: 'Due list', icon: 'ti-alarm-clock' },
  { id: 'catalog', label: 'Catalog', icon: 'ti-book' },
  { id: 'history', label: 'History', icon: 'ti-time' },
];

const LOAN_COLUMNS = [
  { label: 'Book', value: 'bookTitle' },
  { label: 'Copy code', value: 'copyCode' },
  { label: 'Student', value: 'studentName' },
  { label: 'Mobile', value: 'studentMobile' },
  { label: 'Batch', value: 'batchName' },
  { label: 'Issued', value: (l) => formatDate(l.issuedAt) },
  { label: 'Issued by', value: 'issuedBy' },
  { label: 'Due', value: (l) => formatDate(l.dueAt) },
  { label: 'Returned', value: (l) => (l.returnedAt ? formatDate(l.returnedAt) : '') },
  { label: 'Status', value: (l) => (l.status === 'overdue' ? `Overdue ${l.daysOverdue}d` : l.status) },
];

export default function LibraryPage() {
  const { can } = usePermission();
  const canEdit = can(PERMS.LIBRARY_EDIT);
  const canIssue = can(PERMS.LIBRARY_ISSUE);
  const canDelete = can(PERMS.LIBRARY_DELETE);

  const [tab, setTab] = useState('issued');
  const [toasts, setToasts] = useState([]);
  const [stats, setStats] = useState(null);
  const [locations, setLocations] = useState([]);
  const [refreshKey, setRefreshKey] = useState(0);

  // Open loans (Issued + Due list tabs are both views on this set).
  const [openLoans, setOpenLoans] = useState([]);
  const [openLoading, setOpenLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  // Catalog
  const [books, setBooks] = useState([]);
  const [booksLoading, setBooksLoading] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState('');
  const [availFilter, setAvailFilter] = useState('');

  // History
  const [history, setHistory] = useState({ data: [], meta: { page: 1, size: 20, total: 0, totalPages: 1 } });
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyStatus, setHistoryStatus] = useState('');
  const [historyPage, setHistoryPage] = useState(1);
  const [historySize, setHistorySize] = useState(20);

  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 300);
  const [scanCode, setScanCode] = useState('');

  // Modals / drawers
  const [issueOpen, setIssueOpen] = useState(false);
  const [issueCode, setIssueCode] = useState('');
  const [bookFormOpen, setBookFormOpen] = useState(false);
  const [bookDrawerId, setBookDrawerId] = useState(null);
  const [studentDrawerId, setStudentDrawerId] = useState(null);
  const [returnLoanRow, setReturnLoanRow] = useState(null);
  const [extendLoanRow, setExtendLoanRow] = useState(null);

  function showToast(type, title, message) {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((cur) => [...cur, { id, type, title, message }]);
    window.setTimeout(() => setToasts((cur) => cur.filter((t) => t.id !== id)), 5500);
  }

  const loadCore = useCallback(async () => {
    setOpenLoading(true);
    setLoadError('');
    try {
      const [s, loans] = await Promise.all([
        getLibraryStats(),
        listLoans({ status: 'open', size: 500, sort: 'dueAt' }),
      ]);
      setStats(s);
      setOpenLoans(Array.isArray(loans?.data) ? loans.data : []);
    } catch (err) {
      const message = libraryError(err).message;
      setStats(null);
      setOpenLoans([]);
      setLoadError(message);
      showToast('error', "Couldn't load the library", message);
    } finally {
      setOpenLoading(false);
    }
  }, []);

  const loadBooks = useCallback(async () => {
    setBooksLoading(true);
    try {
      const resp = await listBooks({ size: 500 });
      setBooks(Array.isArray(resp?.data) ? resp.data : []);
    } catch (err) {
      const message = libraryError(err).message;
      setBooks([]);
      setLoadError(message);
      showToast('error', "Couldn't load catalog", message);
    } finally {
      setBooksLoading(false);
    }
  }, []);

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const resp = await listLoans({ status: historyStatus || undefined, q: debouncedSearch || undefined, page: historyPage, size: historySize, sort: '-issuedAt' });
      setHistory({ data: resp?.data || [], meta: resp?.meta || { page: historyPage, size: historySize, total: 0, totalPages: 1 } });
    } catch (err) {
      const message = libraryError(err).message;
      setHistory({ data: [], meta: { page: historyPage, size: historySize, total: 0, totalPages: 1 } });
      setLoadError(message);
      showToast('error', "Couldn't load history", message);
    } finally {
      setHistoryLoading(false);
    }
  }, [historyStatus, debouncedSearch, historyPage, historySize]);

  useEffect(() => { loadCore(); loadBooks(); }, [loadCore, loadBooks, refreshKey]);
  useEffect(() => {
    listLibraryLocations().then(setLocations).catch((err) => {
      setLocations([]);
      showToast('error', "Couldn't load locations", libraryError(err).message);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshKey]);
  useEffect(() => { if (tab === 'history') loadHistory(); }, [tab, loadHistory, refreshKey]);
  useEffect(() => { setHistoryPage(1); }, [debouncedSearch, historyStatus, historySize]);

  function refresh() { setRefreshKey((k) => k + 1); }

  // ── Derived ──
  const q = debouncedSearch.trim().toLowerCase();
  const matchLoan = (l) => !q || [l.bookTitle, l.copyCode, l.studentName, l.studentMobile, l.batchName].some((v) => String(v || '').toLowerCase().includes(q));
  const issuedRows = useMemo(() => openLoans.filter(matchLoan), [openLoans, q]); // eslint-disable-line react-hooks/exhaustive-deps

  const dueBuckets = useMemo(() => {
    const rows = openLoans.filter(matchLoan);
    return {
      overdue: rows.filter((l) => l.status === 'overdue'),
      today: rows.filter((l) => l.status === 'open' && l.daysToDue === 0),
      week: rows.filter((l) => l.status === 'open' && l.daysToDue > 0 && l.daysToDue <= 7),
      later: rows.filter((l) => l.status === 'open' && l.daysToDue > 7),
    };
  }, [openLoans, q]); // eslint-disable-line react-hooks/exhaustive-deps

  const categories = useMemo(() => [...new Set(books.map((b) => b.category).filter(Boolean))].sort(), [books]);
  const catalogRows = useMemo(() => books.filter((b) => {
    if (categoryFilter && b.category !== categoryFilter) return false;
    if (availFilter === 'available' && b.copiesAvailable <= 0) return false;
    if (availFilter === 'out' && b.copiesAvailable > 0) return false;
    if (!q) return true;
    return [b.title, b.author, b.codePrefix, b.isbn, b.category, b.publisher].some((v) => String(v || '').toLowerCase().includes(q));
  }), [books, q, categoryFilter, availFilter]);

  const overdueCount = stats?.overdue ?? openLoans.filter((l) => l.status === 'overdue').length;

  // ── Actions ──
  function openIssue(code = '') { setIssueCode(code); setIssueOpen(true); }

  async function handleScan(e) {
    e.preventDefault();
    const code = scanCode.trim();
    if (!code) return;
    setScanCode('');
    openIssue(code.toUpperCase());
  }

  async function handleDeleteLoan(l) {
    const ok = await confirmDialog({ title: 'Delete this record?', message: `Remove the loan of "${l.bookTitle}" (${l.copyCode}) to ${l.studentName} from history.`, confirmLabel: 'Delete', danger: true });
    if (!ok) return;
    try {
      await deleteLoan(l.id);
      showToast('success', 'Record deleted', 'The loan record was removed.');
      refresh();
    } catch (err) {
      showToast('error', 'Could not delete', libraryError(err).message);
    }
  }

  function exportDue() {
    const rows = [...dueBuckets.overdue, ...dueBuckets.today, ...dueBuckets.week, ...dueBuckets.later];
    downloadCSV(`library-due-list-${toInputDate(new Date())}.csv`, rows, LOAN_COLUMNS);
  }

  async function exportHistory() {
    try {
      const resp = await listLoans({ status: historyStatus || undefined, q: debouncedSearch || undefined, page: 1, size: 5000, sort: '-issuedAt' });
      downloadCSV(`library-history-${toInputDate(new Date())}.csv`, resp?.data || [], LOAN_COLUMNS);
    } catch (err) {
      showToast('error', 'Export failed', libraryError(err).message);
    }
  }

  const loanTableProps = {
    onOpenBook: setBookDrawerId,
    onOpenStudent: setStudentDrawerId,
    onReturn: setReturnLoanRow,
    onExtend: setExtendLoanRow,
    onDelete: handleDeleteLoan,
    canIssue,
    canDelete,
  };

  const hasFilters = Boolean(search || categoryFilter || availFilter || historyStatus);
  function clearFilters() { setSearch(''); setCategoryFilter(''); setAvailFilter(''); setHistoryStatus(''); }

  return (
    <section className="library-page courses-list-page exam-attempt-report-page data-table-page" style={{ position: 'relative', minHeight: '100vh', paddingBottom: 40 }}>
      <ToastRegion toasts={toasts} onDismiss={(id) => setToasts((cur) => cur.filter((t) => t.id !== id))} />
      <datalist id="lib-categories">{categories.map((c) => <option key={c} value={c} />)}</datalist>

      {/* ── Header ── */}
      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="ti ti-book" /></span>
          <div>
            <h2>Library</h2>
            <p>Catalog of physical books, each copy with its own code and shelf location. Issue to enrolled students, track due dates and history.</p>
          </div>
        </div>
        <div className="lib-header-actions">
          <Can permission={PERMS.LIBRARY_ISSUE}>
            <form className="lib-scan" onSubmit={handleScan} title="Scan or type a copy code to issue or return it">
              <Icon className="ti ti-barcode" style={{ color: '#64748b' }} />
              <input
                value={scanCode}
                onChange={(e) => setScanCode(e.target.value.toUpperCase())}
                placeholder="Scan / enter book code…"
                aria-label="Book code"
                autoComplete="off"
                spellCheck={false}
              />
              <button type="submit" className="lib-scan-go" disabled={!scanCode.trim()}><Icon className="ti ti-arrow-right" /> Go</button>
            </form>
            <button type="button" className="page-action-button" onClick={() => openIssue('')}>
              <Icon className="ti ti-export" /> Issue Book
            </button>
          </Can>
          <Can permission={PERMS.LIBRARY_EDIT}>
            <button type="button" className="lib-inline-btn" style={{ padding: '9px 14px', fontSize: 13 }} onClick={() => setBookFormOpen(true)}>
              <Icon className="ti ti-plus" /> Add Title
            </button>
          </Can>
        </div>
      </div>

      {/* ── Stats ── */}
      <div className="ba-stats-grid">
        <div className="ba-stat-card">
          <div className="ba-stat-icon ba-blue"><Icon className="ti ti-book" /></div>
          <div className="ba-stat-info"><h3>{stats?.titles ?? '—'}</h3><p>Titles · {stats?.copies ?? '—'} copies</p></div>
        </div>
        <div className="ba-stat-card">
          <div className="ba-stat-icon ba-green"><Icon className="ti ti-check" /></div>
          <div className="ba-stat-info"><h3>{stats?.available ?? '—'}</h3><p>On shelf</p></div>
        </div>
        <div className="ba-stat-card">
          <div className="ba-stat-icon ba-purple"><Icon className="ti ti-export" /></div>
          <div className="ba-stat-info"><h3>{stats?.issued ?? '—'}</h3><p>Issued out · {stats?.dueThisWeek ?? 0} due this week</p></div>
        </div>
        <div className="ba-stat-card" style={overdueCount > 0 ? { borderColor: '#fecaca' } : undefined}>
          <div className="ba-stat-icon ba-orange" style={overdueCount > 0 ? { background: '#fee2e2', color: '#b91c1c' } : undefined}><Icon className="ti ti-alarm-clock" /></div>
          <div className="ba-stat-info"><h3 style={overdueCount > 0 ? { color: '#b91c1c' } : undefined}>{stats?.overdue ?? '—'}</h3><p>Overdue</p></div>
        </div>
      </div>

      {/* ── Tabs ── */}
      <div className="lib-tabs" role="tablist">
        {TABS.map((t) => {
          const count = t.id === 'issued' ? openLoans.length : t.id === 'due' ? overdueCount : t.id === 'catalog' ? books.length : null;
          return (
            <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={`lib-tab${tab === t.id ? ' active' : ''}`} onClick={() => setTab(t.id)}>
              <Icon className={`ti ${t.icon}`} /> {t.label}
              {count != null && <span className={`lib-tab-count${t.id === 'due' && count > 0 ? ' danger' : ''}`}>{count}</span>}
            </button>
          );
        })}
      </div>

      {/* ── Filters ── */}
      <div className="filter-bar">
        <div className="search-wrapper">
          <Icon className={`ti ${search ? 'ti-close' : 'ti-search'} search-icon`} onClick={() => setSearch('')} aria-hidden="true" />
          <input
            type="text"
            className="search-input"
            placeholder={tab === 'catalog' ? 'Search title, author, code or ISBN…' : 'Search book, code, student or mobile…'}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        {tab === 'catalog' && (
          <>
            <FilterDropdown
              label="All categories"
              ariaLabel="Filter by category"
              value={categoryFilter}
              options={[{ value: '', label: 'All categories' }, ...categories.map((c) => ({ value: c, label: c }))]}
              onChange={setCategoryFilter}
            />
            <FilterDropdown
              label="Any availability"
              ariaLabel="Filter by availability"
              value={availFilter}
              options={[{ value: '', label: 'Any availability' }, { value: 'available', label: 'Copies on shelf' }, { value: 'out', label: 'All copies out' }]}
              onChange={setAvailFilter}
            />
          </>
        )}
        {tab === 'history' && (
          <FilterDropdown
            label="All loans"
            ariaLabel="Filter by status"
            value={historyStatus}
            options={[{ value: '', label: 'All loans' }, { value: 'open', label: 'Issued (open)' }, { value: 'overdue', label: 'Overdue' }, { value: 'returned', label: 'Returned' }]}
            onChange={setHistoryStatus}
          />
        )}
        {hasFilters && (
          <button type="button" className="filter-clear-btn" onClick={clearFilters}><Icon className="ti ti-reload" /> Clear</button>
        )}
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
          {tab === 'due' && <button type="button" className="lib-inline-btn" onClick={exportDue}><Icon className="ti ti-download" /> Export due list</button>}
          {tab === 'history' && <button type="button" className="lib-inline-btn" onClick={exportHistory}><Icon className="ti ti-download" /> Export CSV</button>}
          <button type="button" className="lib-inline-btn" onClick={refresh} title="Refresh"><Icon className="ti ti-reload" /></button>
        </div>
      </div>

      {loadError ? (
        <div className="ear-empty-state" style={{ background: 'white', border: '1px solid var(--line)', marginTop: 24 }}>
          <Icon className="ti ti-alert-triangle" style={{ color: '#dc2626' }} />
          <h4>Couldn't load the library</h4>
          <p>{loadError}</p>
          <button type="button" className="legacy-btn legacy-btn-primary" onClick={refresh} style={{ marginTop: 8 }}><Icon className="ti ti-reload" /> Retry</button>
        </div>
      ) : (
        <>
          {/* ── Issued ── */}
          {tab === 'issued' && (
            <LoansTable
              rows={issuedRows}
              loading={openLoading}
              emptyTitle={q ? 'No issued books match' : 'No books issued'}
              emptyText={q ? 'Try another name, code or title.' : 'Use "Issue Book" or scan a copy code to lend one.'}
              {...loanTableProps}
            />
          )}

          {/* ── Due list ── */}
          {tab === 'due' && (
            <>
              {[
                { key: 'overdue', title: 'Overdue', icon: 'ti-alarm-clock', danger: true, empty: 'Nothing overdue. Every issued book is within its due date.' },
                { key: 'today', title: 'Due today', icon: 'ti-calendar', empty: 'Nothing due today.' },
                { key: 'week', title: 'Due in the next 7 days', icon: 'ti-calendar', empty: 'Nothing due this week.' },
                { key: 'later', title: 'Due later', icon: 'ti-time', empty: 'No other open loans.' },
              ].map((b) => (
                <div key={b.key}>
                  <div className="lib-section-title">
                    <Icon className={`ti ${b.icon}`} /> {b.title}
                    <span className={`lib-tab-count${b.danger && dueBuckets[b.key].length ? ' danger' : ''}`}>{dueBuckets[b.key].length}</span>
                  </div>
                  {openLoading || dueBuckets[b.key].length > 0 ? (
                    <LoansTable rows={dueBuckets[b.key]} loading={openLoading} emptyTitle="" emptyText="" {...loanTableProps} />
                  ) : (
                    <p className="lib-sub" style={{ margin: '0 0 6px 4px' }}>{b.empty}</p>
                  )}
                </div>
              ))}
            </>
          )}

          {/* ── Catalog ── */}
          {tab === 'catalog' && (
            <div className="students-table-container" style={{ background: 'white', border: '1px solid var(--line)' }}>
              <table className={`students-table ${booksLoading ? 'thead-loading' : ''}`}>
                <thead>
                  <tr>
                    <th>Title</th>
                    <th>Category</th>
                    <th>Code prefix</th>
                    <th>Copies</th>
                    <th>Location</th>
                    <th>Times issued</th>
                    <th style={{ width: 160 }}></th>
                  </tr>
                </thead>
                <tbody>
                  {booksLoading && books.length === 0 ? Array.from({ length: 6 }, (_, i) => (
                    <tr key={`sk-${i}`}>{Array.from({ length: 7 }, (_, j) => <td key={j}><div className="table-skeleton medium" /></td>)}</tr>
                  )) : catalogRows.length === 0 ? (
                    <tr>
                      <td colSpan={7}>
                        <div className="ear-empty-state" style={{ border: 'none', padding: '32px 0' }}>
                          <Icon className="ti ti-book" />
                          <h4>{books.length === 0 ? 'No books in the catalog' : 'No titles match'}</h4>
                          <p>{books.length === 0 ? 'Add titles first, then issue copies to students.' : 'Try another search or clear the filters.'}</p>
                        </div>
                      </td>
                    </tr>
                  ) : catalogRows.map((b) => (
                    <tr key={b.id}>
                      <td>
                        <button type="button" className="lib-row-link" onClick={() => setBookDrawerId(b.id)}>{b.title}</button>
                        <div className="lib-sub">{[b.author, b.publisher, b.edition].filter(Boolean).join(' · ') || '—'}</div>
                      </td>
                      <td>{b.category ? <span className="lib-pill muted">{b.category}</span> : <span className="ear-td-muted">—</span>}</td>
                      <td><span className="lib-code">{b.codePrefix}</span></td>
                      <td>
                        <span className={`lib-pill ${b.copiesAvailable > 0 ? 'success' : 'danger'}`}>{b.copiesAvailable}/{b.copiesTotal} on shelf</span>
                        {b.copiesUnavailable > 0 && <div className="lib-sub">{b.copiesUnavailable} lost/damaged</div>}
                      </td>
                      <td className="ear-td-muted" style={{ fontSize: 12.5 }}>{b.locations?.length ? b.locations.join(', ') : '—'}</td>
                      <td className="ear-td-muted">{b.timesIssued}</td>
                      <td>
                        <div className="lib-actions">
                          <button type="button" className="lib-inline-btn" onClick={() => setBookDrawerId(b.id)}><Icon className="ti ti-eye" /> View</button>
                          {canIssue && b.copiesAvailable > 0 && (
                            <button type="button" className="lib-inline-btn primary" onClick={() => setBookDrawerId(b.id)} title="Pick a copy to issue"><Icon className="ti ti-export" /> Issue</button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* ── History ── */}
          {tab === 'history' && (
            <>
              <LoansTable
                rows={history.data}
                loading={historyLoading}
                emptyTitle="No loans yet"
                emptyText="Every issue and return will be listed here."
                showReturned
                {...loanTableProps}
              />
              <Pagination
                page={history.meta.page || historyPage}
                totalPages={history.meta.totalPages || 1}
                total={history.meta.total || 0}
                size={historySize}
                onPage={setHistoryPage}
                onSize={setHistorySize}
              />
            </>
          )}
        </>
      )}

      {/* ── Modals & drawers ── */}
      <IssueModal open={issueOpen} onClose={() => setIssueOpen(false)} initialCode={issueCode} onDone={refresh} showToast={showToast} canIssue={canIssue} />
      <BookFormModal open={bookFormOpen} onClose={() => setBookFormOpen(false)} book={null} locations={locations} onSaved={refresh} showToast={showToast} />
      <ReturnModal open={Boolean(returnLoanRow)} onClose={() => setReturnLoanRow(null)} loan={returnLoanRow} onDone={refresh} showToast={showToast} />
      <ExtendModal open={Boolean(extendLoanRow)} onClose={() => setExtendLoanRow(null)} loan={extendLoanRow} onDone={refresh} showToast={showToast} />
      <BookDrawer
        bookId={bookDrawerId}
        onClose={() => setBookDrawerId(null)}
        locations={locations}
        onChanged={refresh}
        onOpenStudent={(id) => { setBookDrawerId(null); setStudentDrawerId(id); }}
        onIssueCode={(code) => { setBookDrawerId(null); openIssue(code); }}
        showToast={showToast}
        canEdit={canEdit}
        canIssue={canIssue}
      />
      <StudentDrawer
        studentId={studentDrawerId}
        onClose={() => setStudentDrawerId(null)}
        onOpenBook={(id) => { setStudentDrawerId(null); setBookDrawerId(id); }}
        onReturn={setReturnLoanRow}
        onExtend={setExtendLoanRow}
        refreshKey={refreshKey}
        canIssue={canIssue}
      />
    </section>
  );
}
