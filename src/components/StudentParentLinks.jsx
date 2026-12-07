import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Avatar from './Avatar';
import Icon from './Icon';
import ParentProfileForm from './ParentProfileForm';
import { confirmDialog } from './DialogHost';
import useDebouncedValue from '../hooks/useDebouncedValue';
import { apiErrorMessage } from '../lib/api';
import { usePermission } from '../lib/userStore';
import { PERMS } from '../lib/permissions';
import { COUNTRY_CODES, codeDigits, formatPhone, formatPhoneParts, telHref } from '../lib/phone';
import { instituteLocale } from '../lib/localisation';
import { createAndLinkParent, linkParentAccount, makePrimaryParent, searchParentAccounts, unlinkParentAccount } from '../lib/studentViewApi';
import './StudentParentLinks.css';

const MIN_QUERY = 2;
// A typeahead: shorter than the app-wide search debounce, so results follow the typing.
const TYPEAHEAD_DEBOUNCE_MS = 300;

const STATUS_NOTE = {
  blocked: 'This account is blocked, so the parent cannot sign in to the parent app.',
  inactive: 'This account is inactive, so the parent cannot sign in to the parent app.',
};

const PRIMARY_HELP = 'The primary contact gets the messages about the student (absence alerts). A hostel leave decision goes to the parent who asked for the leave. Other linked parents can sign in to the parent portal and see the student, but are not messaged.';

const phoneOf = (parent) => formatPhone(parent);
const primaryOf = (parents) => parents.find((parent) => parent.isPrimary) || null;

function formatDate(value) {
  if (!value) return '';
  const date = new Date(`${String(value).slice(0, 10)}T12:00:00`);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString(instituteLocale(), { day: 'numeric', month: 'short', year: 'numeric' });
}

function useEscape(onClose) {
  useEffect(() => {
    const onKey = (event) => {
      // A confirm dialog on top handles its own Escape.
      if (event.key === 'Escape' && !document.querySelector('.app-dialog-backdrop')) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
}

// Drawn at the page root: a card with a transform or clipped overflow would
// otherwise hold the fixed backdrop inside itself.
function Modal({ label, wide, onClose, children }) {
  useEscape(onClose);
  return createPortal(
    <div className="legacy-modal-backdrop active" onClick={onClose}>
      <div className={`legacy-modal-dialog ${wide ? '' : 'legacy-confirm'}`} role="dialog" aria-modal="true" aria-label={label} onClick={(event) => event.stopPropagation()}>
        {children}
      </div>
    </div>,
    document.body,
  );
}

function StatusTag({ status }) {
  if (!status || status === 'active') return null;
  return <span className="sp-tag sp-tag-warn">{status === 'blocked' ? 'Blocked' : 'Inactive'}</span>;
}

export function PrimaryTag() {
  return <span className="sp-tag sp-tag-primary" title={PRIMARY_HELP}><Icon className="ti ti-star" /> Primary contact</span>;
}

/**
 * The parent accounts linked to one student (registered_parents through
 * candidate_parent_mapping; a student can have several). One of them is the
 * primary contact, who gets the messages about the student. Each parent
 * opens their profile in a modal; with studentDetail.parents.edit the staff
 * member can also link a parent (found as they type, or added on the spot),
 * choose the primary contact, or remove a link.
 *
 * `parents` is the list the student's profile came with. Mount with
 * key={candidateId} so a different student starts from their own list.
 */
export default function StudentParentLinks({ candidateId, studentName, parents: initialParents, notify, className = '' }) {
  const { can } = usePermission();
  const canEdit = can(PERMS.STUDENT_DETAIL_PARENTS_EDIT);
  const [parents, setParents] = useState(() => (Array.isArray(initialParents) ? initialParents : []));
  const [viewingId, setViewingId] = useState(null);
  const [linking, setLinking] = useState(false);

  const viewing = parents.find((parent) => parent.id === viewingId) || null;
  const student = studentName || 'this student';

  return (
    <div className={`sp-links ${className}`}>
      {parents.length === 0 && <span className="sp-none">No parent account linked</span>}
      {parents.map((parent) => (
        <button key={parent.id} type="button" className={`sp-chip ${parent.isPrimary ? 'sp-chip-primary' : ''}`} onClick={() => setViewingId(parent.id)} aria-haspopup="dialog">
          <Avatar src={parent.photo} name={parent.name} className="sp-chip-dp" />
          <span className="sp-chip-text">
            <strong>{parent.name}</strong>
            {parent.relation && <small>{parent.relation}</small>}
          </span>
          {parent.isPrimary && <PrimaryTag />}
          <StatusTag status={parent.status} />
        </button>
      ))}
      {canEdit && (
        <button type="button" className="sp-link-btn" onClick={() => setLinking(true)}>
          <Icon className="ti ti-plus" /> {parents.length === 0 ? 'Link parent account' : 'Link another'}
        </button>
      )}
      {parents.length > 1 && <p className="sp-hint">Only the primary contact is messaged about {student}; the others can sign in to the parent portal.</p>}

      {viewing && (
        <ParentProfileModal
          parent={viewing}
          others={parents.filter((parent) => parent.id !== viewing.id)}
          candidateId={candidateId}
          studentName={studentName}
          canEdit={canEdit}
          onClose={() => setViewingId(null)}
          onUnlinked={(next) => {
            const nowPrimary = primaryOf(next);
            setParents(next);
            setViewingId(null);
            notify?.(
              'success',
              'Parent Unlinked',
              `${viewing.name} is no longer linked to ${student}.${
                viewing.isPrimary && nowPrimary ? ` ${nowPrimary.name} is now the primary contact.`
                  : next.length === 0 ? ` ${student} has no linked parent now, so nobody is messaged about them.` : ''}`,
            );
          }}
          onMadePrimary={(next) => {
            setParents(next);
            notify?.('success', 'Primary Contact Changed', `${viewing.name} is now the primary contact for ${student}.`);
          }}
        />
      )}
      {linking && (
        <LinkParentModal
          candidateId={candidateId}
          studentName={studentName}
          onClose={() => setLinking(false)}
          onLinked={(next, parent, created) => {
            const linked = next.find((item) => item.id === parent.id) || next.find((item) => item.mobile === parent.mobile && codeDigits(item.countryCode) === codeDigits(parent.countryCode)) || parent;
            const nowPrimary = primaryOf(next);
            setParents(next);
            setLinking(false);
            notify?.(
              'success',
              created ? 'Parent Added and Linked' : 'Parent Linked',
              `${linked.name} is now linked to ${student}${
                linked.isPrimary ? ' as the primary contact.' : nowPrimary ? `. ${nowPrimary.name} stays the primary contact.` : '.'}`,
            );
          }}
        />
      )}
    </div>
  );
}

function ParentProfileModal({ parent, others, candidateId, studentName, canEdit, onClose, onUnlinked, onMadePrimary }) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const phone = phoneOf(parent);
  const student = studentName || 'this student';

  async function unlink() {
    const after = !parent.isPrimary ? ''
      : others.length === 0 ? ` ${student} will have no linked parent, so nobody will be messaged about them.`
        : others.length === 1 ? ` ${others[0].name} will become the primary contact.`
          : ' The remaining parent who has been linked the longest will become the primary contact.';
    const ok = await confirmDialog({
      title: 'Unlink Parent',
      message: `Remove ${parent.name}'s link to ${student}? They will stop seeing ${student} in the parent app. The parent account itself is kept.${after}`,
      confirmLabel: 'Unlink',
      danger: true,
    });
    if (!ok) return;
    setBusy('unlink');
    setError('');
    try {
      onUnlinked(await unlinkParentAccount(candidateId, parent.id));
    } catch (err) {
      setError(apiErrorMessage(err, 'Could not unlink this parent.'));
      setBusy('');
    }
  }

  async function makePrimary() {
    const current = others.find((other) => other.isPrimary);
    const ok = await confirmDialog({
      title: 'Make Primary Contact',
      message: `Make ${parent.name} the primary contact for ${student}? Absence alerts will go to ${parent.name} only.${
        current ? ` ${current.name} stays linked and can still sign in to the parent portal.` : ''}`,
      confirmLabel: 'Make primary',
    });
    if (!ok) return;
    setBusy('primary');
    setError('');
    try {
      onMadePrimary(await makePrimaryParent(candidateId, parent.id));
    } catch (err) {
      setError(apiErrorMessage(err, 'Could not change the primary contact.'));
    } finally {
      setBusy('');
    }
  }

  const fields = [
    { label: 'Mobile', value: phone && <a href={telHref(parent)}>{phone}</a> },
    { label: 'Email', value: parent.email && <a href={`mailto:${parent.email}`}>{parent.email}</a> },
    { label: 'Relation', value: parent.relation },
    { label: 'Gender', value: parent.gender },
    { label: 'Place', value: parent.place },
    { label: 'Linked on', value: formatDate(parent.linkedOn) },
  ];

  return (
    <Modal label="Parent profile" onClose={onClose}>
      <div className="legacy-modal-header">
        <h3>Parent Profile</h3>
        <button type="button" className="legacy-modal-close" aria-label="Close" onClick={onClose}>
          <Icon className="ti ti-close" />
        </button>
      </div>
      <div className="legacy-modal-body">
        <div className="sp-profile-head">
          <Avatar src={parent.photo} name={parent.name} className="sp-profile-dp" />
          <div>
            <div className="sp-profile-name">{parent.name} {parent.isPrimary && <PrimaryTag />} <StatusTag status={parent.status} /></div>
            <div className="sp-profile-sub">
              {parent.relation ? `${parent.relation} of ${student}` : `Parent of ${student}`}
            </div>
          </div>
        </div>
        {STATUS_NOTE[parent.status] && <div className="sp-note sp-note-warn"><Icon className="ti ti-alert" /> {STATUS_NOTE[parent.status]}</div>}
        <div className="sp-note sp-note-info">
          <Icon className="ti ti-info-alt" />
          {parent.isPrimary
            ? `Messages about ${student} (absence alerts) go to ${parent.name}.`
            : `${parent.name} can sign in to the parent portal and see ${student}, but is not messaged. Messages go to the primary contact only.`}
        </div>
        <dl className="sp-fields">
          {fields.map((field) => (
            <div key={field.label}>
              <dt>{field.label}</dt>
              <dd>{field.value || '—'}</dd>
            </div>
          ))}
        </dl>
        {error && <div className="sp-note sp-note-error" role="alert"><Icon className="ti ti-alert" /> {error}</div>}
      </div>
      <div className="legacy-modal-footer">
        {canEdit && (
          <button type="button" className="legacy-btn legacy-btn-danger" onClick={unlink} disabled={busy !== ''}>
            <Icon className="ti ti-na" /> {busy === 'unlink' ? 'Unlinking…' : 'Unlink'}
          </button>
        )}
        {canEdit && !parent.isPrimary && (
          <button type="button" className="legacy-btn legacy-btn-default" onClick={makePrimary} disabled={busy !== ''}>
            <Icon className="ti ti-star" /> {busy === 'primary' ? 'Saving…' : 'Make primary'}
          </button>
        )}
        <span className="sp-footer-spacer" />
        <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose}>Close</button>
      </div>
    </Modal>
  );
}

function LinkParentModal({ candidateId, studentName, onClose, onLinked }) {
  const [query, setQuery] = useState('');
  const term = useDebouncedValue(query.trim(), TYPEAHEAD_DEBOUNCE_MS);
  const [results, setResults] = useState({ term: '', items: [], loading: false, error: '' });
  const [active, setActive] = useState(0);
  const [linkingId, setLinkingId] = useState(null);
  const [linkError, setLinkError] = useState('');
  // null = searching; otherwise the add-a-parent form, prefilled from the search text.
  const [adding, setAdding] = useState(null);
  const [addBusy, setAddBusy] = useState(false);
  const [addError, setAddError] = useState('');
  const inputRef = useRef(null);
  const listRef = useRef(null);

  useEffect(() => { if (adding === null) inputRef.current?.focus(); }, [adding]);

  useEffect(() => {
    if (term.length < MIN_QUERY) {
      setResults({ term: '', items: [], loading: false, error: '' });
      return undefined;
    }
    const controller = new AbortController();
    setResults((current) => ({ ...current, loading: true, error: '' }));
    searchParentAccounts(candidateId, term, { signal: controller.signal })
      .then((items) => {
        setResults({ term, items, loading: false, error: '' });
        // Start on the first parent that can be linked.
        setActive(Math.max(0, items.findIndex((item) => canLink(item))));
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setResults({ term, items: [], loading: false, error: apiErrorMessage(err, 'Could not search parent accounts.') });
      });
    return () => controller.abort();
  }, [candidateId, term]);

  useEffect(() => {
    listRef.current?.querySelector('.sp-active')?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const canLink = (parent) => !parent.linked && parent.status !== 'inactive';

  async function link(parent) {
    if (!canLink(parent) || linkingId !== null) return;
    setLinkingId(parent.id);
    setLinkError('');
    try {
      onLinked(await linkParentAccount(candidateId, parent.id), parent, false);
    } catch (err) {
      setLinkError(apiErrorMessage(err, 'Could not link this parent.'));
      setLinkingId(null);
    }
  }

  async function addAndLink(parent) {
    setAddBusy(true);
    setAddError('');
    try {
      onLinked(await createAndLinkParent(candidateId, parent), { ...parent, id: null }, true);
    } catch (err) {
      setAddBusy(false);
      if (err?.response?.status === 409 && err.response.data?.data?.parentId) {
        // The number already has a profile: show it in the search, ready to link.
        setAdding(null);
        setQuery(formatPhoneParts(parent.countryCode, parent.mobile));
        setLinkError(`${apiErrorMessage(err, 'A parent profile with this mobile number already exists')}. Link that profile instead.`);
        return;
      }
      setAddError(apiErrorMessage(err, 'Could not add this parent.'));
    }
  }

  // What was typed, as the start of the new profile: digits are the mobile, anything else the name.
  // A number typed with its code ("+971 50 123 4567") starts with that code picked.
  function startAdding() {
    const typed = query.trim();
    const digits = typed.replace(/\D+/g, '');
    setAddError('');
    if (!(digits.length >= 6 && /^[\d\s+-]+$/.test(typed))) {
      setAdding({ name: typed });
      return;
    }
    const code = typed.startsWith('+')
      ? COUNTRY_CODES.map((option) => option.value).filter((value) => digits.startsWith(value)).sort((a, b) => b.length - a.length)[0]
      : '';
    setAdding(code ? { countryCode: code, mobile: digits.slice(code.length) } : { mobile: digits });
  }

  function onKeyDown(event) {
    const { items } = results;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (items.length === 0) return;
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive((current) => (current + step + items.length) % items.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (showResults && items[active]) link(items[active]);
      else if (showNoMatch) startAdding();
    }
  }

  const student = studentName || 'this student';
  const typed = query.trim();
  const waiting = typed.length >= MIN_QUERY && (results.loading || term !== typed);
  const showResults = typed.length >= MIN_QUERY && !waiting && !results.error && results.items.length > 0;
  const showNoMatch = typed.length >= MIN_QUERY && !waiting && !results.error && results.items.length === 0;
  const activeId = showResults && results.items[active] ? `sp-option-${results.items[active].id}` : undefined;

  return (
    <Modal label="Link parent account" wide onClose={onClose}>
      <div className="legacy-modal-header">
        <h3>{adding ? 'Add a New Parent' : 'Link Parent Account'}</h3>
        <button type="button" className="legacy-modal-close" aria-label="Close" onClick={onClose}>
          <Icon className="ti ti-close" />
        </button>
      </div>
      <div className="legacy-modal-body">
        {adding ? (
          <ParentProfileForm
            initial={adding}
            busy={addBusy}
            error={addError}
            submitLabel="Add and link"
            note={<>Adds a parent profile and links it to <strong>{student}</strong>. The parent does not need an account first: when they sign in to the parent portal with this mobile number, they will see {student}.</>}
            onSubmit={addAndLink}
            onCancel={() => setAdding(null)}
          />
        ) : (
          <>
            <p className="sp-intro">
              Find the parent and link them to <strong>{student}</strong>. A linked parent sees the student's attendance,
              results, fees and hostel records in the parent app.
            </p>
            <div className="sp-search">
              <Icon className="ti ti-search" aria-hidden="true" />
              <input
                ref={inputRef}
                type="search"
                role="combobox"
                aria-expanded={showResults}
                aria-controls="sp-results-list"
                aria-activedescendant={activeId}
                aria-autocomplete="list"
                autoComplete="off"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={onKeyDown}
                placeholder="Start typing the parent's name or mobile number..."
                aria-label="Search parent accounts"
              />
            </div>

            {linkError && <div className="sp-note sp-note-error" role="alert"><Icon className="ti ti-alert" /> {linkError}</div>}

            {typed.length < MIN_QUERY ? (
              <div className="sp-empty">
                Type {MIN_QUERY} or more characters of the parent's name, mobile number or email. Results appear as you type.
              </div>
            ) : waiting ? (
              <div className="sp-empty" role="status">Searching…</div>
            ) : results.error ? (
              <div className="sp-empty sp-empty-error" role="alert">{results.error}</div>
            ) : results.items.length === 0 ? (
              <div className="sp-empty" role="status">
                No parent matches “{results.term}”.
                <small>The parent may not have signed in to the parent portal yet. You can add their profile now and link it.</small>
                <button type="button" className="legacy-btn legacy-btn-primary" onClick={startAdding}>
                  <Icon className="ti ti-plus" /> Add a new parent
                </button>
              </div>
            ) : (
              <ul className="sp-results" id="sp-results-list" role="listbox" aria-label="Matching parents" ref={listRef}>
                {results.items.map((parent, index) => (
                  <li
                    key={parent.id}
                    id={`sp-option-${parent.id}`}
                    role="option"
                    aria-selected={index === active}
                    aria-disabled={!canLink(parent)}
                    className={index === active ? 'sp-active' : ''}
                    onMouseEnter={() => setActive(index)}
                    onClick={() => link(parent)}
                  >
                    <Avatar src={parent.photo} name={parent.name} className="sp-result-dp" />
                    <div className="sp-result-text">
                      <div className="sp-result-name">
                        {parent.name}
                        {parent.relation && <span className="sp-tag">{parent.relation}</span>}
                        <StatusTag status={parent.status} />
                      </div>
                      <div className="sp-result-sub">{[phoneOf(parent), parent.email, parent.place].filter(Boolean).join(' · ') || 'No contact details'}</div>
                    </div>
                    {parent.linked ? (
                      <span className="sp-tag sp-tag-good"><Icon className="ti ti-check" /> {parent.isPrimary ? 'Linked · primary contact' : 'Linked'}</span>
                    ) : parent.status === 'inactive' ? (
                      <span className="sp-result-sub">Cannot be linked</span>
                    ) : (
                      <button type="button" className="legacy-btn legacy-btn-primary legacy-btn-small" tabIndex={-1} disabled={linkingId !== null}>
                        {linkingId === parent.id ? 'Linking…' : 'Link'}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}

            {showResults && (
              <div className="sp-results-foot">
                <span><kbd className="sp-kbd">↑</kbd> <kbd className="sp-kbd">↓</kbd> to move, <kbd className="sp-kbd">Enter</kbd> to link</span>
                <button type="button" className="sp-text-btn" onClick={startAdding}>Not listed? Add a new parent</button>
              </div>
            )}
          </>
        )}
      </div>
      {!adding && (
        <div className="legacy-modal-footer">
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose}>Close</button>
        </div>
      )}
    </Modal>
  );
}
