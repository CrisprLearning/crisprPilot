import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiError, apiFieldErrors } from '../lib/api';
import {
  DISPATCH_MAX,
  SET_NAME_MAX,
  createFormSet,
  deleteFormSet,
  dispatchForms,
  getCandidateForms,
  getSubmission,
  listFormSets,
  listForms,
  listRecipients,
  listSubmissions,
  searchFormCandidates,
  searchFormPeople,
  updateFormSet,
} from '../lib/formsApi';
import { downloadSubmissionPdf } from '../lib/formSubmissionPdf';
import { PERMS } from '../lib/permissions';
import { usePermission } from '../lib/userStore';
import { confirmDialog } from '../components/DialogHost';
import HeaderActions from '../components/HeaderActions';
import Icon from '../components/Icon';
import MultiSelectDropdown from '../components/MultiSelectDropdown';
import Select from '../components/Select';
import ToastRegion from '../components/ToastRegion';
import { formatPhone, formatPhoneParts, whatsappDigits } from '../lib/phone';
import { formatInstitute } from '../lib/instituteTime';
import './FormsPage.css';

// The forms are fixed: the public forms app (forms.crisprlearning.com) bakes
// its templates in, and the API mirrors them. This page reads the catalog and
// what people submitted, keeps form sets, and shares a form with people.
// Sharing sends nothing: the API records it and hands back each person's own
// links, which the admin sends (copy, or a prefilled WhatsApp message).

const AUDIENCE_META = {
  STUDENTS: { icon: 'ti-user', label: 'Students' },
  INSTRUCTORS: { icon: 'ti-blackboard', label: 'Instructors' },
  MENTORS: { icon: 'ti-headphone-alt', label: 'Mentors' },
  USERS: { icon: 'ti-id-badge', label: 'Users' },
};

const PAGE_SIZE_OPTIONS = [10, 20, 50];
const SEARCH_DELAY_MS = 300;

function pageNumbers(current, total) {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  if (current <= 4) return [1, 2, 3, 4, 5, '…', total];
  if (current >= total - 3) return [1, '…', total - 4, total - 3, total - 2, total - 1, total];
  return [1, '…', current - 1, current, current + 1, '…', total];
}

// Epoch seconds → "2:05 pm, 25 Nov, 2026" on the institute's clock.
function formatTime(seconds) {
  if (!seconds) return '—';
  const time = formatInstitute(seconds, { hour: 'numeric', minute: '2-digit' });
  const day = formatInstitute(seconds, { day: 'numeric', month: 'short', year: 'numeric' });
  return time ? `${time}, ${day}` : '—';
}

function plural(count, word, many = `${word}s`) {
  return `${count} ${count === 1 ? word : many}`;
}

function shareMessage(person) {
  const lines = person.links.map((link) => `• ${link.title}\n${link.url}`).join('\n\n');
  return `Hello ${person.name}! 👋\n\nPlease complete the following ${person.links.length === 1 ? 'form' : 'forms'} from Crispr Learning at your earliest convenience. These links are personal to you, so please do not share them with anyone.\n\n${lines}`;
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

function useDebounced(value, delay = SEARCH_DELAY_MS) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

function SearchBox({ value, onChange, placeholder }) {
  return (
    <div className="search-wrapper">
      <Icon className={`ti ${value ? 'ti-close' : 'ti-search'}`} onClick={() => onChange('')} aria-hidden="true" />
      <input type="text" className="search-input" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} />
    </div>
  );
}

function Pager({ page, lastPage, total, perPage, onPage, onPerPage, noun }) {
  if (total === 0) return null;
  const start = (page - 1) * perPage + 1;
  const end = Math.min(page * perPage, total);
  return (
    <div className="pagination-container">
      <div className="pagination-info">
        <span>Showing {start} to {end} of {plural(total, noun)}</span>
        <Select className="page-size-select" aria-label="Rows per page" value={perPage} onChange={(e) => onPerPage(Number(e.target.value))}>
          {PAGE_SIZE_OPTIONS.map((size) => <option key={size} value={size}>{`Show ${size}`}</option>)}
        </Select>
      </div>
      <div className="pagination-controls">
        <button type="button" className="pagination-btn" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          <Icon className="ti ti-angle-left" /> Previous
        </button>
        {pageNumbers(page, lastPage).map((number, index) => (
          number === '…'
            ? <span key={`gap-${index}`} className="pagination-btn" style={{ pointerEvents: 'none', background: 'transparent', border: 'none' }}>…</span>
            : <button key={number} type="button" className={`pagination-btn ${number === page ? 'active' : ''}`} onClick={() => onPage(number)}>{number}</button>
        ))}
        <button type="button" className="pagination-btn" disabled={page >= lastPage} onClick={() => onPage(page + 1)}>
          Next <Icon className="ti ti-angle-right" />
        </button>
      </div>
    </div>
  );
}

function DrawerState({ icon, error, children, onRetry }) {
  return (
    <div className={`forms-drawer-state ${error ? 'error' : ''}`}>
      <Icon className={`ti ${icon}`} />
      <div>{children}</div>
      {onRetry && <button type="button" className="legacy-btn legacy-btn-default" onClick={onRetry}><Icon className="ti ti-reload" /> Try Again</button>}
    </div>
  );
}

function Drawer({ title, icon, wide, onClose, busy, footer, children }) {
  const close = () => { if (!busy) onClose(); };
  return (
    <div className={`crispr-modal-backdrop active is-drawer ${wide ? 'drawer-wide' : ''}`} role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="crispr-modal-dialog" role="dialog" aria-modal="true" aria-label={title}>
        <div className="crispr-modal-header">
          <h3><Icon className={icon} /> {title}</h3>
          <button type="button" className="crispr-modal-close" aria-label="Close" onClick={close} disabled={busy}><Icon className="ti ti-close" /></button>
        </div>
        <div className="crispr-modal-body">{children}</div>
        {footer && <div className="crispr-modal-footer">{footer}</div>}
      </div>
    </div>
  );
}

// ── One submission ───────────────────────────────────────────────────────────

function AnswerValue({ answer }) {
  const { type, value } = answer;
  if (value === null || value === undefined || value === '') return <dd className="blank">—</dd>;
  if (type === 'checkbox' || typeof value === 'boolean') return <dd>{value === true || value === 'true' ? 'Yes' : 'No'}</dd>;
  if (type === 'signature') {
    const src = String(value);
    // Only an embedded image is drawn; anything else is not a signature capture.
    return src.startsWith('data:image/')
      ? <dd><img className="forms-sig" src={src} alt={`${answer.label}`} /></dd>
      : <dd>Signed</dd>;
  }
  // A phone answer is shown with the country code answered beside it.
  if (type === 'tel' && answer.countryCode) return <dd>{formatPhoneParts(answer.countryCode, value) || String(value)}</dd>;
  return <dd>{String(value)}</dd>;
}

// The answers as shown: a phone answer takes its `<key>CountryCode` answer into it.
function shownAnswers(answers) {
  const byKey = Object.fromEntries(answers.map((answer) => [answer.key, answer]));
  return answers
    .filter((answer) => !(answer.type === 'countryCode' && byKey[answer.key.replace(/CountryCode$/, '')]?.type === 'tel'))
    .map((answer) => (answer.type === 'tel' && byKey[`${answer.key}CountryCode`]?.value
      ? { ...answer, countryCode: byKey[`${answer.key}CountryCode`].value }
      : answer));
}

function SubmissionView({ submissionId, onOpenOther, onLoaded }) {
  const [state, setState] = useState({ status: 'loading', submission: null, others: [], error: '' });
  const [attempt, setAttempt] = useState(0);
  const [pdf, setPdf] = useState({ busy: false, error: '' });

  const downloadPdf = async () => {
    setPdf({ busy: true, error: '' });
    try {
      await downloadSubmissionPdf(state.submission);
      setPdf({ busy: false, error: '' });
    } catch (err) {
      setPdf({ busy: false, error: err?.message || 'Could not make the PDF.' });
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    setState({ status: 'loading', submission: null, others: [], error: '' });
    setPdf({ busy: false, error: '' });
    getSubmission(submissionId, { signal: controller.signal })
      .then(async (submission) => {
        // The same person's other forms, matched on the mobile the link was made from.
        let others = [];
        try {
          const all = await listSubmissions({ mobile: submission.mobile, countryCode: submission.countryCode, perPage: 50 }, { signal: controller.signal });
          others = all.rows.filter((row) => row.id !== submission.id);
        } catch { /* the submission itself still shows */ }
        if (controller.signal.aborted) return;
        setState({ status: 'ready', submission, others, error: '' });
        onLoaded?.(submission);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setState({ status: 'error', submission: null, others: [], error: apiError(err, 'Could not load the submission.').message });
      });
    return () => controller.abort();
  }, [submissionId, attempt]);

  if (state.status === 'loading') return <DrawerState icon="ti-reload">Loading the submission…</DrawerState>;
  if (state.status === 'error') return <DrawerState icon="ti-alert" error onRetry={() => setAttempt((n) => n + 1)}>{state.error}</DrawerState>;

  const { submission, others } = state;
  return (
    <>
      <div className="forms-view-head">
        <div>
          <div className="forms-view-name">{submission.name || 'Unnamed'}</div>
          <div className="forms-view-sub">
            {submission.formTitle}{submission.formVersion ? ` · v${submission.formVersion}` : ''} · Mobile {formatPhone(submission)}
          </div>
          <div className="forms-view-sub">
            {submission.student
              ? `Registered student: ${submission.student.name} (ID ${submission.student.id})`
              : 'No registered student has this mobile number.'}
          </div>
        </div>
        <div className="forms-view-actions">
          <span className="forms-status done"><Icon className="ti ti-check" /> {formatTime(submission.submittedAt)}</span>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={downloadPdf} disabled={pdf.busy}>
            <Icon className="ti ti-download" /> {pdf.busy ? 'Preparing…' : 'Download PDF'}
          </button>
        </div>
      </div>
      {pdf.error && <div className="forms-inline-error" role="alert">{pdf.error}</div>}

      <dl className="forms-data-grid">
        {shownAnswers(submission.answers).map((answer) => (
          <React.Fragment key={answer.key}>
            <dt>{answer.label}</dt>
            <AnswerValue answer={answer} />
          </React.Fragment>
        ))}
      </dl>

      {others.length > 0 && (
        <div className="forms-other">
          <h4>Other forms from this number</h4>
          {others.map((row) => (
            <div key={row.id} className="forms-other-row">
              <span>{row.formTitle} · {formatTime(row.submittedAt)}</span>
              <button type="button" className="forms-view-link" onClick={() => onOpenOther(row.id)}>View</button>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

// ── Submissions of a form ────────────────────────────────────────────────────

function SubmissionsDrawer({ form, initialSubmissionId, onClose }) {
  const [search, setSearch] = useState('');
  const query = useDebounced(search.trim());
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(20);
  const [state, setState] = useState({ status: 'loading', rows: [], total: 0, lastPage: 1, error: '' });
  const [attempt, setAttempt] = useState(0);
  const [viewing, setViewing] = useState(initialSubmissionId || null);
  // The submission on screen; "Other forms from this number" can open one of another form.
  const [shown, setShown] = useState(null);

  useEffect(() => { setPage(1); }, [query, perPage]);

  useEffect(() => {
    const controller = new AbortController();
    setState((cur) => ({ ...cur, status: 'loading', error: '' }));
    listSubmissions({ formId: form.id, search: query, page, perPage }, { signal: controller.signal })
      .then((result) => setState({ status: 'ready', ...result, error: '' }))
      .catch((err) => {
        if (controller.signal.aborted) return;
        setState({ status: 'error', rows: [], total: 0, lastPage: 1, error: apiError(err, 'Could not load the submissions.').message });
      });
    return () => controller.abort();
  }, [form.id, query, page, perPage, attempt]);

  if (viewing) {
    return (
      <Drawer
        title={shown && String(shown.id) === String(viewing) ? `Submission — ${shown.formTitle || form.title}` : 'Submission'}
        icon="ti ti-file"
        wide
        onClose={onClose}
        footer={(
          <>
            <button type="button" className="legacy-btn legacy-btn-default" style={{ marginRight: 'auto' }} onClick={() => setViewing(null)}>
              <Icon className="ti ti-angle-left" /> All Submissions
            </button>
            <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose}>Close</button>
          </>
        )}
      >
        <SubmissionView submissionId={viewing} onOpenOther={setViewing} onLoaded={setShown} />
      </Drawer>
    );
  }

  return (
    <Drawer
      title={`Submissions — ${form.title}`}
      icon="ti ti-files"
      wide
      onClose={onClose}
      footer={<button type="button" className="legacy-btn legacy-btn-default" onClick={onClose}>Close</button>}
    >
      <div className="forms-drawer-bar">
        <SearchBox value={search} onChange={setSearch} placeholder="Search by name or mobile number…" />
      </div>

      {state.status === 'error' ? (
        <DrawerState icon="ti-alert" error onRetry={() => setAttempt((n) => n + 1)}>{state.error}</DrawerState>
      ) : state.status === 'ready' && state.total === 0 ? (
        <DrawerState icon="ti-files">{query ? 'No submission matches your search.' : 'Nobody has submitted this form yet.'}</DrawerState>
      ) : (
        <div className="students-table-container">
          <table className={`students-table ${state.status === 'loading' ? 'thead-loading' : ''}`}>
            <thead>
              <tr>
                <th>Submitted By</th>
                <th style={{ width: '26%' }}>Submitted At</th>
                <th style={{ width: '16%', textAlign: 'center' }}>Submission</th>
              </tr>
            </thead>
            <tbody>
              {state.status === 'loading' && state.rows.length === 0
                ? Array.from({ length: 6 }, (_, i) => (
                  <tr key={`sk-${i}`}>{Array.from({ length: 3 }, (_, j) => <td key={j}><div className="table-skeleton medium" /></td>)}</tr>
                ))
                : state.rows.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <span className="forms-title-strong">{row.name || 'Unnamed'}</span>
                      <span className="forms-sub-type">
                        {formatPhone(row)}{row.student ? ` · Student ID ${row.student.id}` : ' · No registered student'}
                      </span>
                    </td>
                    <td>{formatTime(row.submittedAt)}</td>
                    <td style={{ textAlign: 'center' }}>
                      <button type="button" className="forms-view-link" onClick={() => setViewing(row.id)}>View</button>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
          <Pager page={page} lastPage={state.lastPage} total={state.total} perPage={perPage} onPage={setPage} onPerPage={setPerPage} noun="submission" />
        </div>
      )}
    </Drawer>
  );
}

// ── Recipients of a form ─────────────────────────────────────────────────────

function RecipientsDrawer({ form, onClose, onViewSubmission, onToast }) {
  const [search, setSearch] = useState('');
  const query = useDebounced(search.trim());
  const [status, setStatus] = useState('all');
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(20);
  const [state, setState] = useState({ status: 'loading', rows: [], total: 0, lastPage: 1, summary: null, error: '' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => { setPage(1); }, [query, status, perPage]);

  useEffect(() => {
    const controller = new AbortController();
    setState((cur) => ({ ...cur, status: 'loading', error: '' }));
    listRecipients(form.id, { search: query, status, page, perPage }, { signal: controller.signal })
      .then((result) => setState({ status: 'ready', ...result, error: '' }))
      .catch((err) => {
        if (controller.signal.aborted) return;
        setState({ status: 'error', rows: [], total: 0, lastPage: 1, summary: null, error: apiError(err, 'Could not load the recipients.').message });
      });
    return () => controller.abort();
  }, [form.id, query, status, page, perPage, attempt]);

  async function copyLink(row) {
    const ok = await copyText(row.link);
    onToast(ok ? 'success' : 'error', ok ? 'Link Copied' : 'Could Not Copy', ok ? `${row.name}'s link to ${form.title} is on the clipboard.` : 'Your browser blocked the clipboard.');
  }

  const neverShared = state.status === 'ready' && state.summary?.shared === 0;

  return (
    <Drawer
      title={`Recipients — ${form.title}`}
      icon="fa fa-users"
      wide
      onClose={onClose}
      footer={<button type="button" className="legacy-btn legacy-btn-default" onClick={onClose}>Close</button>}
    >
      {neverShared ? (
        <DrawerState icon="ti-share">This form has not been shared with anyone from here yet.</DrawerState>
      ) : (
        <>
          {state.summary && (
            <div className="forms-summary">
              <span>{state.summary.shared} shared</span>
              <span>{state.summary.submitted} submitted</span>
              <span>{state.summary.pending} pending</span>
            </div>
          )}
          <div className="forms-drawer-bar">
            <SearchBox value={search} onChange={setSearch} placeholder="Search by name or mobile number…" />
            <Select aria-label="Filter by status" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="all">All Statuses</option>
              <option value="pending">Form Shared</option>
              <option value="submitted">Submitted</option>
            </Select>
          </div>

          {state.status === 'error' ? (
            <DrawerState icon="ti-alert" error onRetry={() => setAttempt((n) => n + 1)}>{state.error}</DrawerState>
          ) : state.status === 'ready' && state.total === 0 ? (
            <DrawerState icon="ti-user">No recipient matches your filters.</DrawerState>
          ) : (
            <div className="students-table-container">
              <table className={`students-table ${state.status === 'loading' ? 'thead-loading' : ''}`}>
                <thead>
                  <tr>
                    <th>Name</th>
                    <th style={{ width: '24%' }}>Shared At</th>
                    <th style={{ width: '22%', textAlign: 'center' }}>Status</th>
                    <th style={{ width: '14%', textAlign: 'center' }}>Link</th>
                  </tr>
                </thead>
                <tbody>
                  {state.status === 'loading' && state.rows.length === 0
                    ? Array.from({ length: 6 }, (_, i) => (
                      <tr key={`sk-${i}`}>{Array.from({ length: 4 }, (_, j) => <td key={j}><div className="table-skeleton medium" /></td>)}</tr>
                    ))
                    : state.rows.map((row) => (
                      <tr key={row.id}>
                        <td>
                          <span className="forms-title-strong">{row.name || `#${row.recipientId}`}</span>
                          <span className="forms-sub-type">
                            {AUDIENCE_META[row.recipientType]?.label || row.recipientType} · {formatPhone(row)}{row.setName ? ` · ${row.setName}` : ''}
                          </span>
                        </td>
                        <td>{formatTime(row.sharedAt)}</td>
                        <td style={{ textAlign: 'center' }}>
                          {row.submitted ? (
                            <>
                              <span className="forms-status done"><Icon className="ti ti-check" /> Submitted</span>
                              <div><button type="button" className="forms-view-link" onClick={() => onViewSubmission(row.submissionId)}>View</button></div>
                            </>
                          ) : (
                            <span className="forms-status pending"><Icon className="ti ti-time" /> Form Shared</span>
                          )}
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          {row.link
                            ? <button type="button" className="forms-view-link" onClick={() => copyLink(row)}>Copy</button>
                            : '—'}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
              <Pager page={page} lastPage={state.lastPage} total={state.total} perPage={perPage} onPage={setPage} onPerPage={setPerPage} noun="recipient" />
            </div>
          )}
        </>
      )}
    </Drawer>
  );
}

// ── One candidate's forms ────────────────────────────────────────────────────

const CANDIDATE_SEARCH_MIN = 2;

function candidateDetail(person) {
  return [
    person.studentId ? `ID ${person.studentId}` : 'No registered student',
    formatPhone(person) || 'No valid mobile number',
    person.email,
  ].filter(Boolean).join(' · ');
}

// The typeahead: the closest people for what is typed, picked with the mouse
// or with the arrow keys and Enter.
function CandidateSearch({ picked, onPick }) {
  // Coming back from a submission mounts this again: keep the picked person's name.
  const [text, setText] = useState(picked ? picked.name || formatPhone(picked) : '');
  const query = useDebounced(text.trim());
  const [state, setState] = useState({ status: 'idle', rows: [], error: '' });
  const [isOpen, setIsOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const boxRef = useRef(null);
  const inputRef = useRef(null);
  const tooShort = query.length < CANDIDATE_SEARCH_MIN;

  useEffect(() => {
    if (tooShort) {
      setState({ status: 'idle', rows: [], error: '' });
      return undefined;
    }
    const controller = new AbortController();
    setState((cur) => ({ ...cur, status: 'loading', error: '' }));
    searchFormCandidates(query, { signal: controller.signal })
      .then((rows) => { setState({ status: 'ready', rows, error: '' }); setActive(Math.max(0, rows.findIndex((row) => row.mobile))); })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setState({ status: 'error', rows: [], error: apiError(err, 'Could not search.').message });
      });
    return () => controller.abort();
  }, [query, tooShort, attempt]);

  useEffect(() => {
    const close = (event) => { if (boxRef.current && !boxRef.current.contains(event.target)) setIsOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  function pick(person) {
    if (!person?.mobile) return;
    setText(person.name || formatPhone(person));
    setIsOpen(false);
    onPick(person);
  }

  function move(step) {
    const { rows } = state;
    if (rows.length === 0) return;
    let next = active;
    for (let i = 0; i < rows.length; i += 1) {
      next = (next + step + rows.length) % rows.length;
      if (rows[next].mobile) break;
    }
    setActive(next);
  }

  function onKeyDown(event) {
    if (event.key === 'ArrowDown') { event.preventDefault(); setIsOpen(true); move(1); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); move(-1); }
    else if (event.key === 'Enter') { event.preventDefault(); if (isOpen && state.status === 'ready') pick(state.rows[active]); }
    else if (event.key === 'Escape' && isOpen) { event.stopPropagation(); setIsOpen(false); }
  }

  function clear() {
    setText('');
    setIsOpen(false);
    inputRef.current?.focus();
  }

  // What was typed still names the picked person: nothing to suggest.
  const showsPicked = picked && text === (picked.name || formatPhone(picked));
  const open = isOpen && !showsPicked && text.trim() !== '';
  // The list on screen belongs to an earlier query while a new one is on its way.
  const waiting = !tooShort && (state.status === 'loading' || text.trim() !== query);

  return (
    <div className="forms-typeahead" ref={boxRef}>
      <div className="search-wrapper">
        <Icon className={`ti ${text ? 'ti-close' : 'ti-search'}`} onClick={clear} aria-hidden="true" />
        <input
          ref={inputRef}
          type="text"
          className="search-input"
          role="combobox"
          aria-expanded={open}
          aria-controls="forms-candidate-options"
          aria-autocomplete="list"
          aria-activedescendant={open && state.rows[active] ? `forms-candidate-${active}` : undefined}
          autoComplete="off"
          autoFocus
          value={text}
          placeholder="Search by name, mobile number, student ID or email…"
          onChange={(e) => { setText(e.target.value); setIsOpen(true); }}
          onFocus={() => setIsOpen(true)}
          onKeyDown={onKeyDown}
        />
      </div>

      {open && (
        <div className="forms-typeahead-panel" id="forms-candidate-options" role="listbox">
          {text.trim().length < CANDIDATE_SEARCH_MIN ? (
            <div className="forms-disp-empty">Type at least {CANDIDATE_SEARCH_MIN} characters.</div>
          ) : state.status === 'error' ? (
            <div className="forms-disp-empty">
              {state.error} <button type="button" className="forms-view-link" onClick={() => setAttempt((n) => n + 1)}>Try again</button>
            </div>
          ) : waiting && state.rows.length === 0 ? (
            <div className="forms-disp-empty">Searching…</div>
          ) : state.rows.length === 0 ? (
            <div className="forms-disp-empty">Nobody matches “{query}”.</div>
          ) : state.rows.map((person, index) => (
            <button
              key={`${person.studentId || 'm'}:${person.mobile || index}`}
              id={`forms-candidate-${index}`}
              type="button"
              role="option"
              aria-selected={index === active}
              className={`forms-typeahead-option ${index === active ? 'active' : ''}`}
              disabled={!person.mobile}
              onMouseEnter={() => setActive(index)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(person)}
            >
              <span>
                <span className="forms-disp-name">{person.name || 'Unnamed'}</span>
                <span className="forms-disp-detail" style={{ display: 'block' }}>{candidateDetail(person)}</span>
              </span>
              <span className="forms-typeahead-count">
                {person.shared + person.submitted === 0 ? 'No forms yet' : `${person.submitted} submitted · ${person.shared} sent`}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function CandidateTimeline({ person, onView }) {
  const [state, setState] = useState({ status: 'loading', person: null, forms: [], error: '' });
  const [attempt, setAttempt] = useState(0);
  const [pdf, setPdf] = useState({ busyId: null, errorId: null, error: '' });

  const downloadPdf = async (submissionId) => {
    setPdf({ busyId: submissionId, errorId: null, error: '' });
    try {
      await downloadSubmissionPdf(await getSubmission(submissionId));
      setPdf({ busyId: null, errorId: null, error: '' });
    } catch (err) {
      setPdf({ busyId: null, errorId: submissionId, error: apiError(err, 'Could not make the PDF.').message });
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    setState({ status: 'loading', person: null, forms: [], error: '' });
    getCandidateForms(person.mobile, { signal: controller.signal }, person.countryCode)
      .then((result) => setState({ status: 'ready', ...result, error: '' }))
      .catch((err) => {
        if (controller.signal.aborted) return;
        setState({ status: 'error', person: null, forms: [], error: apiError(err, 'Could not load the forms.').message });
      });
    return () => controller.abort();
  }, [person.mobile, person.countryCode, attempt]);

  if (state.status === 'loading') return <DrawerState icon="ti-reload">Loading the forms…</DrawerState>;
  if (state.status === 'error') return <DrawerState icon="ti-alert" error onRetry={() => setAttempt((n) => n + 1)}>{state.error}</DrawerState>;

  const { forms } = state;
  const student = state.person.student;
  const submitted = forms.filter((form) => form.submitted).length;

  return (
    <>
      <div className="forms-view-head">
        <div>
          <div className="forms-view-name">{state.person.name || person.name || 'Unnamed'}</div>
          <div className="forms-view-sub">
            {student ? `Student ID ${student.id}` : 'No registered student has this mobile number'} · Mobile {formatPhone(state.person)}
          </div>
        </div>
        <div className="forms-summary" style={{ margin: 0 }}>
          <span>{plural(forms.length, 'form')}</span>
          <span>{submitted} submitted</span>
          <span>{forms.length - submitted} pending</span>
        </div>
      </div>

      {forms.length === 0 ? (
        <DrawerState icon="ti-files">No form has been sent to or submitted from this number yet.</DrawerState>
      ) : (
        <ol className="forms-timeline">
          {forms.map((form) => (
            <li key={form.formId} className={`forms-tl-item ${form.submitted ? 'done' : 'pending'}`}>
              <span className="forms-tl-dot" aria-hidden="true"><Icon className={`ti ${form.submitted ? 'ti-check' : 'ti-time'}`} /></span>
              <div className="forms-tl-body">
                <div className="forms-tl-title">{form.formTitle}</div>
                <div className="forms-tl-meta">
                  {form.sharedAt ? `Sent ${formatTime(form.sharedAt)}` : 'Not sent from the console'}
                  {form.setName ? ` · ${form.setName}` : ''}
                </div>
              </div>
              <div className="forms-tl-side">
                {form.submitted ? (
                  <>
                    <div className="forms-tl-actions">
                      <button type="button" className="forms-view-link" onClick={() => onView(form.submissionId)}>View</button>
                      <button
                        type="button"
                        className="forms-view-link"
                        onClick={() => downloadPdf(form.submissionId)}
                        disabled={pdf.busyId !== null}
                      >
                        {pdf.busyId === form.submissionId ? 'Preparing…' : 'Download PDF'}
                      </button>
                    </div>
                    <div className="forms-tl-meta">Submitted {formatTime(form.submittedAt)}</div>
                    {pdf.errorId === form.submissionId && <div className="forms-tl-meta forms-tl-error" role="alert">{pdf.error}</div>}
                  </>
                ) : (
                  <span className="forms-status pending"><Icon className="ti ti-time" /> Not Submitted</span>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}
    </>
  );
}

function CandidateDrawer({ onClose }) {
  const [person, setPerson] = useState(null);
  const [viewing, setViewing] = useState(null);

  if (viewing) {
    return (
      <Drawer
        title={`Submission — ${person.name || formatPhone(person)}`}
        icon="ti ti-file"
        wide
        onClose={onClose}
        footer={(
          <>
            <button type="button" className="legacy-btn legacy-btn-default" style={{ marginRight: 'auto' }} onClick={() => setViewing(null)}>
              <Icon className="ti ti-angle-left" /> All Forms
            </button>
            <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose}>Close</button>
          </>
        )}
      >
        <SubmissionView submissionId={viewing} onOpenOther={setViewing} />
      </Drawer>
    );
  }

  return (
    <Drawer
      title="View Submission by Candidate"
      icon="ti ti-user"
      wide
      onClose={onClose}
      footer={<button type="button" className="legacy-btn legacy-btn-default" onClick={onClose}>Close</button>}
    >
      <div className="forms-drawer-bar">
        <CandidateSearch picked={person} onPick={setPerson} />
      </div>
      {person
        ? <CandidateTimeline key={`${person.countryCode || ''}${person.mobile}`} person={person} onView={setViewing} />
        : <DrawerState icon="ti-search">Search for a candidate to see every form they were sent and what they have submitted.</DrawerState>}
    </Drawer>
  );
}

// ── Sharing a form or a set ──────────────────────────────────────────────────

// target: { formId } or { setId }, plus { label, audiences, formTitles }.
function DispatchDrawer({ target, onClose, onShared, onToast }) {
  const [audience, setAudience] = useState(target.audiences[0] || null);
  const [search, setSearch] = useState('');
  const query = useDebounced(search.trim());
  const [people, setPeople] = useState({ status: 'loading', rows: [], error: '' });
  const [attempt, setAttempt] = useState(0);
  const [picked, setPicked] = useState([]); // [{ id, name }], kept across searches
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const pickedIds = useMemo(() => new Set(picked.map((p) => p.id)), [picked]);

  useEffect(() => {
    if (!audience) return undefined;
    const controller = new AbortController();
    setPeople((cur) => ({ ...cur, status: 'loading', error: '' }));
    searchFormPeople({ type: audience, search: query }, { signal: controller.signal })
      .then((rows) => setPeople({ status: 'ready', rows, error: '' }))
      .catch((err) => {
        if (controller.signal.aborted) return;
        setPeople({ status: 'error', rows: [], error: apiError(err, 'Could not search people.').message });
      });
    return () => controller.abort();
  }, [audience, query, attempt]);

  function switchAudience(next) {
    if (next === audience) return;
    setAudience(next);
    setSearch('');
    setPicked([]);
  }

  function toggle(person) {
    setError('');
    setPicked((cur) => {
      if (cur.some((p) => p.id === person.id)) return cur.filter((p) => p.id !== person.id);
      if (cur.length >= DISPATCH_MAX) {
        setError(`Share with at most ${DISPATCH_MAX} people at a time.`);
        return cur;
      }
      return [...cur, { id: person.id, name: person.name }];
    });
  }

  async function share() {
    if (picked.length === 0 || isSending) return;
    setIsSending(true);
    setError('');
    try {
      const shared = await dispatchForms({ formId: target.formId, setId: target.setId, recipientType: audience, recipientIds: picked.map((p) => p.id) });
      setResult(shared);
      onShared();
    } catch (err) {
      setError(apiError(err, 'Could not share the form.').message);
    } finally {
      setIsSending(false);
    }
  }

  async function copyMessage(person) {
    const ok = await copyText(shareMessage(person));
    onToast(ok ? 'success' : 'error', ok ? 'Message Copied' : 'Could Not Copy', ok ? `The message for ${person.name} is on the clipboard.` : 'Your browser blocked the clipboard.');
  }

  function openWhatsapp(person) {
    const url = `https://wa.me/${encodeURIComponent(person.whatsappNumber || whatsappDigits(person))}?text=${encodeURIComponent(shareMessage(person))}`;
    if (!window.open(url, '_blank', 'noopener,noreferrer')) {
      onToast('error', 'Popup Blocked', 'Allow popups to open WhatsApp.');
    }
  }

  if (result) {
    return (
      <Drawer
        title={`Shared — ${target.label}`}
        icon="ti ti-check"
        onClose={onClose}
        footer={<button type="button" className="legacy-btn legacy-btn-success" onClick={onClose}>Done</button>}
      >
        {result.shared.length > 0 ? (
          <p className="forms-note">
            Recorded for <strong>{plural(result.shared.length, 'person', 'people')}</strong> ({plural(result.forms.length, 'form')} each). Nothing has been sent yet:
            send each person their own links below. A link is personal, so it must only go to the person it was made for.
          </p>
        ) : (
          <p className="forms-note">Nothing was shared: none of the people you picked can be sent a form.</p>
        )}

        {result.shared.map((person) => (
          <div key={person.id} className="forms-share-card">
            <div className="forms-share-top">
              <div>
                <div className="forms-disp-name">{person.name}</div>
                <div className="forms-disp-detail">{formatPhone(person)}</div>
              </div>
              <div className="forms-share-actions">
                <button type="button" className="legacy-btn legacy-btn-default" onClick={() => copyMessage(person)}><Icon className="ti ti-files" /> Copy Message</button>
                <button type="button" className="legacy-btn legacy-btn-success" onClick={() => openWhatsapp(person)}><Icon className="fa fa-whatsapp" /> WhatsApp</button>
              </div>
            </div>
            <ul className="forms-share-links">
              {person.links.map((link) => (
                <li key={link.formId}>
                  <strong>{link.title}</strong>
                  <a href={link.url} target="_blank" rel="noopener noreferrer">{link.url}</a>
                </li>
              ))}
            </ul>
          </div>
        ))}

        {result.skipped.length > 0 && (
          <div className="forms-skipped">
            <strong>{plural(result.skipped.length, 'person', 'people')} skipped</strong>
            <ul>
              {result.skipped.map((person) => <li key={person.id}>{person.name || `#${person.id}`}: {person.reason}</li>)}
            </ul>
          </div>
        )}
      </Drawer>
    );
  }

  return (
    <Drawer
      title={`Dispatch — ${target.label}`}
      icon="ti ti-share"
      onClose={onClose}
      busy={isSending}
      footer={(
        <>
          <span className="forms-footer-count">{picked.length} selected</span>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={isSending}>Cancel</button>
          <button type="button" className="legacy-btn legacy-btn-success" onClick={share} disabled={picked.length === 0 || isSending}>
            <Icon className="ti ti-share" /> {isSending ? 'Sharing…' : `Share with ${picked.length || ''}`}
          </button>
        </>
      )}
    >
      {target.formTitles.length > 1 && (
        <div className="forms-chips" style={{ marginBottom: 14 }}>
          {target.formTitles.map((title) => <span key={title} className="forms-chip"><Icon className="fa fa-wpforms" /> {title}</span>)}
        </div>
      )}
      <p className="forms-note">
        Sharing records who the {target.formTitles.length > 1 ? 'forms were' : 'form was'} shared with and gives you each person's own links to send. Nothing is sent from here.
      </p>

      {!audience ? (
        <DrawerState icon="ti-user">No audience can be sent {target.formTitles.length > 1 ? 'these forms' : 'this form'}.</DrawerState>
      ) : (
        <>
          {target.audiences.length > 1 && (
            <div className="forms-disp-tabs">
              {target.audiences.map((type) => (
                <button key={type} type="button" className={`forms-disp-tab ${audience === type ? 'active' : ''}`} onClick={() => switchAudience(type)}>
                  <Icon className={`ti ${AUDIENCE_META[type]?.icon || 'ti-user'}`} /> {AUDIENCE_META[type]?.label || type}
                </button>
              ))}
            </div>
          )}

          {error && <div className="forms-inline-error"><Icon className="ti ti-alert" /> {error}</div>}

          {picked.length > 0 && (
            <div className="forms-picked">
              {picked.map((person) => (
                <button key={person.id} type="button" onClick={() => toggle(person)} title="Remove">
                  {person.name} <Icon className="ti ti-close" />
                </button>
              ))}
            </div>
          )}

          <div className="forms-drawer-bar">
            <SearchBox value={search} onChange={setSearch} placeholder={`Search ${(AUDIENCE_META[audience]?.label || 'people').toLowerCase()} by name, email or mobile…`} />
          </div>

          <div className="forms-disp-list">
            {people.status === 'loading' && <div className="forms-disp-empty">Searching…</div>}
            {people.status === 'error' && (
              <div className="forms-disp-empty">
                {people.error} <button type="button" className="forms-view-link" onClick={() => setAttempt((n) => n + 1)}>Try again</button>
              </div>
            )}
            {people.status === 'ready' && people.rows.length === 0 && (
              <div className="forms-disp-empty">{query ? 'Nobody matches your search.' : 'There is nobody here yet.'}</div>
            )}
            {people.status === 'ready' && people.rows.map((person) => {
              const checked = pickedIds.has(person.id);
              return (
                <button key={person.id} type="button" className="forms-disp-person" disabled={!person.mobile} onClick={() => toggle(person)}>
                  <span className={`forms-disp-check ${checked ? 'on' : ''}`}>{checked && <Icon className="ti ti-check" />}</span>
                  <span>
                    <span className="forms-disp-name">{person.name || `#${person.id}`}</span>
                    <span className="forms-disp-detail" style={{ display: 'block' }}>
                      {[person.detail, formatPhone(person) || 'No valid mobile number, cannot be sent a form'].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
          {people.status === 'ready' && people.rows.length >= 25 && (
            <p className="forms-note" style={{ marginTop: 10 }}>Showing the first 25. Search to find someone else.</p>
          )}
        </>
      )}
    </Drawer>
  );
}

// ── Creating or editing a set ────────────────────────────────────────────────

function SetModal({ set, forms, onClose, onSaved }) {
  const isNew = !set;
  const [name, setName] = useState(set?.name || '');
  const [formIds, setFormIds] = useState(set?.formIds || []);
  const [errors, setErrors] = useState({});
  const [isSaving, setIsSaving] = useState(false);
  const titles = useMemo(() => Object.fromEntries(forms.map((f) => [f.id, f.title])), [forms]);

  async function save(event) {
    event.preventDefault();
    if (isSaving) return;
    const trimmed = name.trim();
    const next = {};
    if (!trimmed) next.name = 'Set name is required.';
    if (formIds.length === 0) next.formIds = 'Choose at least one form for the set.';
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    setIsSaving(true);
    try {
      const saved = isNew ? await createFormSet({ name: trimmed, formIds }) : await updateFormSet(set.id, { name: trimmed, formIds });
      onSaved(saved, isNew);
    } catch (err) {
      const fields = apiFieldErrors(err);
      const formIdsError = fields.formIds || Object.entries(fields).find(([key]) => key.startsWith('formIds'))?.[1];
      if (fields.name || formIdsError) setErrors({ name: fields.name, formIds: formIdsError });
      else setErrors({ form: apiError(err, 'Could not save the set.').message });
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div className="legacy-modal-backdrop active" onClick={() => { if (!isSaving) onClose(); }}>
      <div className="legacy-modal-dialog" role="dialog" aria-modal="true" aria-labelledby="forms-set-title" onClick={(e) => e.stopPropagation()}>
        <div className="legacy-modal-header">
          <h3 id="forms-set-title"><Icon className={`ti ${isNew ? 'ti-plus' : 'ti-settings'}`} /> {isNew ? 'Create Forms Set' : 'Edit Forms Set'}</h3>
          <button type="button" className="legacy-modal-close" aria-label="Close" onClick={onClose} disabled={isSaving}><Icon className="ti ti-close" /></button>
        </div>
        <form className="form-modal" onSubmit={save} noValidate>
          <div className="legacy-modal-body">
            {errors.form && <div className="forms-inline-error"><Icon className="ti ti-alert" /> {errors.form}</div>}
            <div className="asset-form-section">
              <div className="asset-form-section-title"><Icon className="ti ti-layers-alt" /> Set Details</div>
              <div className="asset-form-grid">
                <label className="field-cell full-span">
                  <div className="float-field">
                    <input type="text" className="float-control" placeholder=" " maxLength={SET_NAME_MAX} value={name} onChange={(e) => setName(e.target.value)} autoFocus />
                    <span className="float-label">Set Name <span className="req">*</span></span>
                  </div>
                  {errors.name && <span className="field-error" style={{ color: '#b91c1c', fontSize: 12 }}>{errors.name}</span>}
                </label>
                <div className="field-cell full-span">
                  <span className="field-static-label">Forms <span className="req">*</span></span>
                  <MultiSelectDropdown
                    buttonClassName="filter-dropdown-btn forms-set-picker"
                    value={formIds}
                    onChange={setFormIds}
                    options={forms.map((f) => f.id)}
                    getLabel={(id) => titles[id] || id}
                    allLabel="Choose forms"
                    plural="forms"
                    searchPlaceholder="Search forms…"
                    joinSelected
                    panelZIndex={10050}
                  />
                  {errors.formIds && <span className="field-error" style={{ color: '#b91c1c', fontSize: 12 }}>{errors.formIds}</span>}
                  {formIds.length > 0 && (
                    <div className="forms-chips" style={{ marginTop: 10 }}>
                      {formIds.map((id) => <span key={id} className="forms-chip"><Icon className="fa fa-wpforms" /> {titles[id] || id}</span>)}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
          <div className="legacy-modal-footer">
            <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={isSaving}>Cancel</button>
            <button type="submit" className="legacy-btn legacy-btn-success" disabled={isSaving}>
              <Icon className={`ti ${isNew ? 'ti-plus' : 'ti-check'}`} /> {isSaving ? 'Saving…' : isNew ? 'Create Set' : 'Save Set'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ── Page ─────────────────────────────────────────────────────────────────────

export default function FormsPage() {
  const { can } = usePermission();
  const canEdit = can(PERMS.FORMS_EDIT);

  const [forms, setForms] = useState([]);
  const [formsStatus, setFormsStatus] = useState('loading'); // loading | ready | error
  const [formsError, setFormsError] = useState('');
  const [sets, setSets] = useState([]);
  const [setsStatus, setSetsStatus] = useState('loading');
  const [setsError, setSetsError] = useState('');

  const [searchQuery, setSearchQuery] = useState('');
  const [toasts, setToasts] = useState([]);
  const [activeMenu, setActiveMenu] = useState(null); // 'form:<id>' | 'set:<id>'

  const [submissionsOf, setSubmissionsOf] = useState(null); // { form, submissionId? }
  const [recipientsOf, setRecipientsOf] = useState(null);
  const [dispatchTarget, setDispatchTarget] = useState(null);
  const [setModal, setSetModal] = useState(null); // { set: null | set }
  const [candidateOpen, setCandidateOpen] = useState(false);
  const mounted = useRef(true);

  const showToast = useCallback((type, title, message) => {
    const id = Date.now() + Math.random();
    setToasts((cur) => [...cur, { id, type, title, message }]);
    window.setTimeout(() => setToasts((cur) => cur.filter((t) => t.id !== id)), 4000);
  }, []);

  const loadForms = useCallback((quiet = false) => {
    if (!quiet) setFormsStatus('loading');
    return listForms()
      .then((rows) => { if (mounted.current) { setForms(rows); setFormsStatus('ready'); setFormsError(''); } })
      .catch((err) => {
        if (!mounted.current || quiet) return;
        setFormsError(apiError(err, 'Could not load the forms.').message);
        setFormsStatus('error');
      });
  }, []);

  const loadSets = useCallback(() => {
    setSetsStatus('loading');
    return listFormSets()
      .then((rows) => { if (mounted.current) { setSets(rows); setSetsStatus('ready'); setSetsError(''); } })
      .catch((err) => {
        if (!mounted.current) return;
        setSetsError(apiError(err, 'Could not load the form sets.').message);
        setSetsStatus('error');
      });
  }, []);

  useEffect(() => {
    mounted.current = true;
    loadForms();
    loadSets();
    return () => { mounted.current = false; };
  }, [loadForms, loadSets]);

  useEffect(() => {
    const close = () => setActiveMenu(null);
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, []);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return forms;
    return forms.filter((f) => f.title.toLowerCase().includes(q) || f.id.toLowerCase().includes(q));
  }, [forms, searchQuery]);

  function previewForm(form) {
    if (!window.open(form.previewUrl, '_blank', 'noopener,noreferrer')) {
      showToast('error', 'Popup Blocked', 'Allow popups to preview the form in a new tab.');
    }
  }

  function dispatchForm(form) {
    setDispatchTarget({ formId: form.id, label: form.title, audiences: form.audiences || [], formTitles: [form.title] });
  }

  function dispatchSet(set) {
    setDispatchTarget({ setId: set.id, label: set.name, audiences: set.audiences || [], formTitles: set.forms.map((f) => f.title) });
  }

  function onSetSaved(saved, isNew) {
    setSets((cur) => (isNew ? [...cur, saved] : cur.map((s) => (s.id === saved.id ? saved : s))).sort((a, b) => a.name.localeCompare(b.name)));
    setSetModal(null);
    showToast('success', isNew ? 'Set Created' : 'Set Updated', `${saved.name} has been ${isNew ? 'created' : 'updated'}.`);
  }

  async function removeSet(set) {
    const ok = await confirmDialog({
      title: 'Delete Forms Set',
      message: `Delete "${set.name}"? Forms already shared through it stay shared.`,
      confirmLabel: 'Delete Set',
      danger: true,
    });
    if (!ok) return;
    try {
      await deleteFormSet(set.id);
      setSets((cur) => cur.filter((s) => s.id !== set.id));
      showToast('success', 'Set Removed', `${set.name} has been deleted.`);
    } catch (err) {
      showToast('error', 'Could Not Delete', apiError(err, 'Could not delete the set.').message);
    }
  }

  const menuButton = (key) => (
    <button type="button" className="kebab-button" aria-label="Actions" onClick={(e) => { e.stopPropagation(); setActiveMenu(activeMenu === key ? null : key); }}>
      <Icon className="ti ti-more-alt" />
    </button>
  );
  const menuItem = (icon, label, onClick, className = '') => (
    <button type="button" className={`kebab-dropdown-item ${className}`} onClick={() => { setActiveMenu(null); onClick(); }}>
      <Icon className={icon} /> {label}
    </button>
  );

  return (
    <section className="forms-page data-table-page quiz-listing-page">
      <ToastRegion toasts={toasts} onDismiss={(id) => setToasts((cur) => cur.filter((t) => t.id !== id))} />

      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="fa fa-wpforms" /></span>
          <div>
            <h2>Forms</h2>
            <p>Share the fixed forms with your audiences, and review who has submitted them.</p>
          </div>
        </div>
        <HeaderActions
          actions={[
            canEdit && { key: 'create', icon: 'ti-plus', label: 'Create Set', disabled: formsStatus !== 'ready', onSelect: () => setSetModal({ set: null }) },
            { key: 'candidate', icon: 'ti-user', label: 'View Submission by Candidate', onSelect: () => setCandidateOpen(true) },
          ]}
        />
      </div>

      {formsStatus === 'error' ? (
        <div className="empty-state">
          <Icon className="ti ti-alert" />
          <h4>Could Not Load the Forms</h4>
          <p>{formsError}</p>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={() => { loadForms(); loadSets(); }}><Icon className="ti ti-reload" /> Try Again</button>
        </div>
      ) : (
        <>
          <div className="filter-bar">
            <SearchBox value={searchQuery} onChange={setSearchQuery} placeholder="Search by form name or ID…" />
          </div>

          <div className="students-table-container">
            <table className={`students-table ${formsStatus === 'loading' ? 'thead-loading' : ''}`}>
              <thead>
                <tr>
                  <th>Form</th>
                  <th style={{ textAlign: 'center' }}>Version</th>
                  <th>Recipients</th>
                  <th style={{ textAlign: 'center' }}>Shared With</th>
                  <th style={{ textAlign: 'center' }}>Submissions</th>
                  <th style={{ width: '60px', textAlign: 'center' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {formsStatus === 'loading' ? Array.from({ length: 7 }, (_, i) => (
                  <tr key={`sk-${i}`}>{Array.from({ length: 6 }, (_, j) => <td key={j}><div className="table-skeleton medium" /></td>)}</tr>
                )) : filtered.length > 0 ? filtered.map((form) => (
                  <tr key={form.id}>
                    <td>
                      <span className="forms-title-strong">{form.title}</span>
                      <span className="forms-id-sub">{form.id}</span>
                    </td>
                    <td style={{ textAlign: 'center' }}><span className="forms-ver">v{form.version}</span></td>
                    <td>
                      <div className="forms-chips">
                        {(form.audiences || []).map((type) => (
                          <span key={type} className="forms-chip"><Icon className={`ti ${AUDIENCE_META[type]?.icon || 'ti-user'}`} /> {AUDIENCE_META[type]?.label || type}</span>
                        ))}
                      </div>
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      {form.recipients > 0
                        ? <button type="button" className="forms-count-link" onClick={() => setRecipientsOf(form)}>{form.recipients}</button>
                        : <span className="forms-count">0</span>}
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      {form.submissions > 0
                        ? <button type="button" className="forms-count-link" onClick={() => setSubmissionsOf({ form })}>{form.submissions}</button>
                        : <span className="forms-count">0</span>}
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      <div className="kebab-menu-container">
                        {menuButton(`form:${form.id}`)}
                        <div className={`kebab-dropdown ${activeMenu === `form:${form.id}` ? 'active' : ''}`} onClick={(e) => e.stopPropagation()}>
                          {menuItem('ti ti-eye', 'Preview Form', () => previewForm(form))}
                          {menuItem('ti ti-files', 'Check Submissions', () => setSubmissionsOf({ form }))}
                          {menuItem('fa fa-users', 'View Recipients List', () => setRecipientsOf(form))}
                          {canEdit && menuItem('ti ti-share', 'Dispatch Form', () => dispatchForm(form), 'enable-action')}
                        </div>
                      </div>
                    </td>
                  </tr>
                )) : (
                  <tr>
                    <td colSpan={6} style={{ textAlign: 'center', padding: '40px' }}>
                      <div className="empty-state" style={{ border: 'none', background: 'transparent' }}>
                        <Icon className="ti ti-clipboard" />
                        <h4>No Forms Found</h4>
                        <p>{forms.length === 0 ? 'There are no forms yet.' : 'No forms match your search.'}</p>
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="forms-section-head">
            <h3 className="asset-form-section-title" style={{ margin: 0 }}>
              <Icon className="ti ti-layers-alt" /> Forms Set
            </h3>
          </div>
          {setsStatus === 'error' ? (
            <div className="forms-inline-error" style={{ marginTop: 14 }}>
              <Icon className="ti ti-alert" /> {setsError}
              <button type="button" className="legacy-btn legacy-btn-default" onClick={loadSets}><Icon className="ti ti-reload" /> Try Again</button>
            </div>
          ) : (
            <div className="students-table-container" style={{ marginTop: 14 }}>
              <table className={`students-table ${setsStatus === 'loading' ? 'thead-loading' : ''}`}>
                <thead>
                  <tr>
                    <th style={{ width: '32%' }}>Set</th>
                    <th>Forms</th>
                    {canEdit && <th style={{ width: '60px', textAlign: 'center' }}>Actions</th>}
                  </tr>
                </thead>
                <tbody>
                  {setsStatus === 'loading' ? Array.from({ length: 3 }, (_, i) => (
                    <tr key={`set-sk-${i}`}>{Array.from({ length: canEdit ? 3 : 2 }, (_, j) => <td key={j}><div className="table-skeleton medium" /></td>)}</tr>
                  )) : sets.length > 0 ? sets.map((set) => (
                    <tr key={set.id}>
                      <td>
                        <span className="forms-title-strong">{set.name}</span>
                        <span className="forms-id-sub">{plural(set.forms.length, 'form')}</span>
                      </td>
                      <td>
                        <div className="forms-chips">
                          {set.forms.map((f) => <span key={f.id} className="forms-chip"><Icon className="fa fa-wpforms" /> {f.title}</span>)}
                        </div>
                      </td>
                      {canEdit && (
                        <td style={{ textAlign: 'center' }}>
                          <div className="kebab-menu-container">
                            {menuButton(`set:${set.id}`)}
                            <div className={`kebab-dropdown ${activeMenu === `set:${set.id}` ? 'active' : ''}`} onClick={(e) => e.stopPropagation()}>
                              {menuItem('ti ti-share', 'Dispatch All Forms', () => dispatchSet(set), 'enable-action')}
                              {menuItem('ti ti-settings', 'Edit Set', () => setSetModal({ set }))}
                              {menuItem('ti ti-trash', 'Delete Set', () => removeSet(set), 'delete-action')}
                            </div>
                          </div>
                        </td>
                      )}
                    </tr>
                  )) : (
                    <tr>
                      <td colSpan={canEdit ? 3 : 2} style={{ textAlign: 'center', padding: '40px' }}>
                        <div className="empty-state" style={{ border: 'none', background: 'transparent' }}>
                          <Icon className="ti ti-layers-alt" />
                          <h4>No Form Sets</h4>
                          <p>{canEdit ? 'Create a set to dispatch multiple forms at once.' : 'No form set has been created yet.'}</p>
                        </div>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {submissionsOf && (
        <SubmissionsDrawer
          key={`${submissionsOf.form.id}:${submissionsOf.submissionId || ''}`}
          form={submissionsOf.form}
          initialSubmissionId={submissionsOf.submissionId}
          onClose={() => setSubmissionsOf(null)}
        />
      )}

      {recipientsOf && !submissionsOf && (
        <RecipientsDrawer
          form={recipientsOf}
          onClose={() => setRecipientsOf(null)}
          onViewSubmission={(submissionId) => setSubmissionsOf({ form: recipientsOf, submissionId })}
          onToast={showToast}
        />
      )}

      {candidateOpen && <CandidateDrawer onClose={() => setCandidateOpen(false)} />}

      {dispatchTarget && (
        <DispatchDrawer
          target={dispatchTarget}
          onClose={() => setDispatchTarget(null)}
          onShared={() => loadForms(true)}
          onToast={showToast}
        />
      )}

      {setModal && (
        <SetModal set={setModal.set} forms={forms} onClose={() => setSetModal(null)} onSaved={onSetSaved} />
      )}
    </section>
  );
}
