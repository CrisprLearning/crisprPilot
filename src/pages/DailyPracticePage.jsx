import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { apiError } from '../lib/api';
import { Can, usePermission } from '../lib/userStore';
import { PERMS } from '../lib/permissions';
import {
  STATUS_OFF,
  STATUS_ON,
  createChapter,
  createSet,
  deleteChapter,
  deleteSet,
  getSet,
  grantSetToBatch,
  listSetBatches,
  listSets,
  reorderChapters,
  revokeSetFromBatch,
  setChapterStatus,
  setSetStatus,
  updateChapter,
  updateSet,
} from '../lib/dailyPracticeApi';
import { MAX_SUBJECT_LENGTH, MAX_TITLE_LENGTH, plural } from '../lib/dailyPracticeModel';
import { dateInputToExpiry, formatDate, formatExpiry, isExpired, listAllBatches } from '../lib/ebooksApi';
import useDebouncedValue from '../hooks/useDebouncedValue';
import { confirmDialog } from '../components/DialogHost';
import FilterDropdown from '../components/FilterDropdown';
import Icon from '../components/Icon';
import ToastRegion from '../components/ToastRegion';
import ChapterQuestions, { DifficultyMix } from './DailyPracticeQuestions';
// The list, state, field, tab and batch-grant styles are the eBooks ones.
import './EbooksPage.css';
import './DailyPracticePage.css';
import { instituteToday } from '../lib/instituteTime';

const STATUS_OPTIONS = [
  { value: '', label: 'All Sets' },
  { value: String(STATUS_ON), label: 'Switched on' },
  { value: String(STATUS_OFF), label: 'Switched off' },
];

function SkeletonRows({ rows = 4, columns }) {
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

function KebabMenu({ label, children }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    function handler(event) {
      if (ref.current && !ref.current.contains(event.target)) setOpen(false);
    }
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  return (
    <div className="kebab-menu-container" ref={ref}>
      <button type="button" className="kebab-button" aria-label={label} onClick={() => setOpen((v) => !v)}>
        <Icon className="ti ti-more-alt" />
      </button>
      {open && (
        <div className="kebab-dropdown active">
          {children({ close: () => setOpen(false) })}
        </div>
      )}
    </div>
  );
}

// ── Add / edit a set or a chapter ────────────────────────────────────

// One small form for both: `fields` lists what it asks for.
function NameFormModal({ heading, icon, fields, initial, submitLabel, failMessage, onSubmit, onClose, showToast }) {
  const [form, setForm] = useState(() => Object.fromEntries(fields.map((f) => [f.name, initial?.[f.name] || ''])));
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    const found = {};
    fields.forEach((f) => { if (f.required && !form[f.name].trim()) found[f.name] = f.requiredMessage; });
    setErrors(found);
    if (Object.keys(found).length > 0) return;

    setSaving(true);
    try {
      await onSubmit(Object.fromEntries(fields.map((f) => [f.name, form[f.name].trim()])));
    } catch (error) {
      const { message, fields: apiFields } = apiError(error, failMessage);
      if (apiFields) {
        setErrors(Object.fromEntries(Object.entries(apiFields).map(([k, v]) => [k, Array.isArray(v) ? v[0] : String(v)])));
      }
      showToast('error', 'Not saved', message);
      setSaving(false);
    }
  };

  return (
    <div className="legacy-modal-backdrop active" onClick={() => !saving && onClose()}>
      <div className="legacy-modal-dialog" role="dialog" aria-modal="true" aria-labelledby="dp-name-title" onClick={(e) => e.stopPropagation()}>
        <div className="legacy-modal-header">
          <h3 id="dp-name-title"><Icon className={icon} /> {heading}</h3>
          <button type="button" className="legacy-modal-close" aria-label="Close" onClick={onClose} disabled={saving}>
            <Icon className="ti ti-close" />
          </button>
        </div>
        <form className="form-modal eb-modal-form" onSubmit={submit} noValidate>
          <div className="legacy-modal-body">
            <div className="eb-fields">
              {fields.map((f, index) => (
                <div className="eb-field" key={f.name}>
                  <label htmlFor={`dp-name-${f.name}`}>{f.label}</label>
                  <input
                    id={`dp-name-${f.name}`}
                    value={form[f.name]}
                    maxLength={f.maxLength}
                    placeholder={f.placeholder}
                    autoFocus={index === 0}
                    list={f.suggestions?.length ? `dp-name-${f.name}-list` : undefined}
                    onChange={(e) => {
                      setForm((cur) => ({ ...cur, [f.name]: e.target.value }));
                      setErrors((cur) => ({ ...cur, [f.name]: undefined }));
                    }}
                  />
                  {f.suggestions?.length ? (
                    <datalist id={`dp-name-${f.name}-list`}>
                      {f.suggestions.map((s) => <option key={s} value={s} />)}
                    </datalist>
                  ) : null}
                  {errors[f.name]
                    ? <span className="eb-field-error">{errors[f.name]}</span>
                    : f.hint && <span className="eb-field-hint">{f.hint}</span>}
                </div>
              ))}
            </div>
          </div>
          <div className="legacy-modal-footer">
            <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={saving}>Cancel</button>
            <button type="submit" className="legacy-btn legacy-btn-success" disabled={saving}>
              <Icon className="ti ti-check" /> {saving ? 'Saving…' : submitLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

const SET_FIELDS = [
  { name: 'title', label: 'Title', required: true, requiredMessage: 'Enter a title.', maxLength: MAX_TITLE_LENGTH, placeholder: 'DPP - IAT 2027' },
  { name: 'subtitle', label: 'Subtitle (optional)', maxLength: MAX_TITLE_LENGTH, placeholder: 'IISER Aptitude Test', hint: 'Shown under the title in the app.' },
];

const chapterFields = (subjects) => [
  { name: 'title', label: 'Title', required: true, requiredMessage: 'Enter a title.', maxLength: MAX_TITLE_LENGTH, placeholder: 'Sets & Functions' },
  {
    name: 'subject',
    label: 'Subject (optional)',
    maxLength: MAX_SUBJECT_LENGTH,
    placeholder: 'Mathematics',
    suggestions: subjects,
    hint: 'The app groups a set’s chapters by subject. Spell it the same on every chapter.',
  },
];

// ── Which batches have a set ─────────────────────────────────────────

// Today on the institute's calendar.
function todayInputValue() {
  return instituteToday();
}

function AccessModal({ set, canEdit, onClose, onChanged, showToast }) {
  const [batches, setBatches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [allBatches, setAllBatches] = useState([]);
  const [pickerError, setPickerError] = useState(null);
  const [batchId, setBatchId] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      setBatches(await listSetBatches(set.id));
    } catch (error) {
      setLoadError(apiError(error, 'The batches could not be loaded.').message);
    } finally {
      setLoading(false);
    }
  }, [set.id]);

  useEffect(() => { load(); }, [load]);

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
    () => allBatches.map((b) => ({ value: String(b.id), label: given.has(String(b.id)) ? `${b.name} (has the set)` : b.name })),
    [allBatches, given],
  );
  const alreadyGiven = given.has(batchId);

  const grant = async () => {
    if (!batchId) return;
    const name = allBatches.find((b) => String(b.id) === batchId)?.name || 'the batch';
    setBusy(true);
    try {
      const students = await grantSetToBatch(set.id, Number(batchId), dateInputToExpiry(expiryDate));
      showToast('success', alreadyGiven ? 'Access updated' : 'Set given', `${plural(students, 'student')} in ${name} can practise “${set.title}”.`);
      setBatchId('');
      setExpiryDate('');
      onChanged();
      load();
    } catch (error) {
      showToast('error', 'Not given', apiError(error, 'The set could not be given to the batch.').message);
    } finally {
      setBusy(false);
    }
  };

  const takeBack = async (batch) => {
    const confirmed = await confirmDialog({
      title: 'Take back set',
      message: `Students in ${batch.batchName || 'this batch'} will lose “${set.title}”, unless they also have it through another batch. Their answers and test scores are kept.`,
      confirmLabel: 'Take Back',
      danger: true,
    });
    if (!confirmed) return;
    setBusy(true);
    try {
      await revokeSetFromBatch(set.id, batch.batchId);
      showToast('success', 'Set taken back', `${batch.batchName || 'The batch'} no longer has “${set.title}”.`);
      onChanged();
      load();
    } catch (error) {
      showToast('error', 'Not taken back', apiError(error, 'The set could not be taken back.').message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="legacy-modal-backdrop active" onClick={onClose}>
      <div className="legacy-modal-dialog legacy-xl eb-access-dialog" role="dialog" aria-modal="true" aria-labelledby="dp-access-title" onClick={(e) => e.stopPropagation()}>
        <div className="legacy-modal-header">
          <h3 id="dp-access-title"><Icon className="ti ti-layers" /> Batches with “{set.title}”</h3>
          <button type="button" className="legacy-modal-close" aria-label="Close" onClick={onClose}>
            <Icon className="ti ti-close" />
          </button>
        </div>
        <div className="legacy-modal-body form-modal eb-access-body">
          {set.status !== STATUS_ON && (
            <p className="eb-off-note"><Icon className="ti ti-alert" /> This set is switched off, so nobody can open it right now.</p>
          )}
          <p className="eb-muted dp-access-intro">
            Everyone in a batch that has the set can practise it, including students who join the batch later. A student who leaves the batch loses it.
          </p>

          {canEdit && (
            <div className="eb-grant">
              <div className="eb-field">
                <span className="eb-field-label">Give to a batch</span>
                <FilterDropdown
                  label={pickerError ? 'Batches unavailable' : 'Select a batch'}
                  value={batchId}
                  options={options}
                  maxHeight="240px"
                  ariaLabel="Batch"
                  onChange={setBatchId}
                />
              </div>
              <div className="eb-field">
                <label htmlFor="dp-grant-expiry">Access ends (optional)</label>
                <input id="dp-grant-expiry" type="date" min={todayInputValue()} value={expiryDate} onChange={(e) => setExpiryDate(e.target.value)} />
              </div>
              <button type="button" className="legacy-btn legacy-btn-primary" onClick={grant} disabled={!batchId || busy}>
                <Icon className="ti ti-plus" /> {alreadyGiven ? 'Update Access' : 'Give Set'}
              </button>
              {pickerError && <span className="eb-field-error eb-grant-note">{pickerError}</span>}
              {!pickerError && alreadyGiven && (
                <span className="eb-field-hint eb-grant-note">This batch already has the set. Giving it again sets the end date for everyone in it.</span>
              )}
            </div>
          )}

          {loadError ? (
            <div className="eb-state" role="alert">
              <p>{loadError}</p>
              <button type="button" className="legacy-btn legacy-btn-default" onClick={load}>Try Again</button>
            </div>
          ) : !loading && batches.length === 0 ? (
            <div className="eb-state">
              <p>This set has not been given to any batch yet, so no student sees it.</p>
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
                    {canEdit && <th className="eb-action-column">Action</th>}
                  </tr>
                </thead>
                {loading ? <SkeletonRows rows={3} columns={canEdit ? 6 : 5} /> : (
                  <tbody>
                    {batches.map((batch) => {
                      const journey = [batch.prepJourneyType, batch.prepJourneyYear].filter(Boolean).join(' ');
                      const active = batch.status === 1;
                      return (
                        <tr key={batch.batchId}>
                          <td>
                            <span>{batch.batchName || `Batch ${batch.batchId}`}</span>
                            {journey && <div className="eb-subtext">{journey}</div>}
                          </td>
                          <td>{active && !isExpired(batch.expiry) ? batch.studentCount : '—'}</td>
                          <td>{active ? formatExpiry(batch.expiry) : '—'}</td>
                          <td>
                            {!active ? <span className="status-pill status-inactive">Taken back</span>
                              : isExpired(batch.expiry) ? <span className="status-pill status-warning">Ended</span>
                                : <span className="status-pill status-active">Given</span>}
                          </td>
                          <td>
                            {formatDate(batch.grantedAt)}
                            {!active && <div className="eb-subtext">Taken back {formatDate(batch.lastUpdatedAt)}</div>}
                          </td>
                          {canEdit && (
                            <td className="eb-action-column">
                              {active && (
                                <button type="button" className="legacy-btn legacy-btn-small legacy-btn-default" onClick={() => takeBack(batch)} disabled={busy}>
                                  Take Back
                                </button>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                )}
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ── One set: its chapters ────────────────────────────────────────────

function SetChapters({ setId, canEdit, onBack, onOpenChapter, showToast }) {
  const [set, setSet] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  // null = closed, {} = new chapter, a chapter = editing it.
  const [editing, setEditing] = useState(null);
  const [editingSet, setEditingSet] = useState(false);
  const [access, setAccess] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      setSet(await getSet(setId));
    } catch (error) {
      setLoadError(apiError(error, 'The set could not be loaded.').message);
    } finally {
      setLoading(false);
    }
  }, [setId]);

  useEffect(() => { load(); }, [load]);

  const chapters = set?.chapters || [];
  const subjects = useMemo(() => [...new Set(chapters.map((c) => c.subject).filter(Boolean))], [chapters]);

  const saveChapter = async (fields) => {
    const wasEdit = Boolean(editing?.id);
    const saved = wasEdit ? await updateChapter(editing.id, fields) : await createChapter(setId, fields);
    setEditing(null);
    showToast('success', wasEdit ? 'Chapter updated' : 'Chapter added',
      wasEdit ? `“${saved.title}” was saved.` : `Open “${saved.title}” to add its questions.`);
    load();
  };

  const move = async (index, direction) => {
    const ids = chapters.map((c) => c.id);
    const target = index + direction;
    if (target < 0 || target >= ids.length) return;
    [ids[index], ids[target]] = [ids[target], ids[index]];
    setBusy(true);
    try {
      const reordered = await reorderChapters(setId, ids);
      setSet((cur) => ({ ...cur, chapters: reordered }));
    } catch (error) {
      showToast('error', 'Not moved', apiError(error, 'The chapter could not be moved.').message);
    } finally {
      setBusy(false);
    }
  };

  const toggleChapter = async (chapter) => {
    const show = chapter.status !== STATUS_ON;
    if (!show) {
      const confirmed = await confirmDialog({
        title: 'Hide chapter',
        message: `Students will not see “${chapter.title}” until it is shown again. What they have answered in it is kept.`,
        confirmLabel: 'Hide',
        danger: true,
      });
      if (!confirmed) return;
    }
    try {
      await setChapterStatus(chapter.id, show ? STATUS_ON : STATUS_OFF);
      showToast('success', show ? 'Chapter shown' : 'Chapter hidden', `“${chapter.title}” is ${show ? 'back in the set' : 'hidden from students'}.`);
      load();
    } catch (error) {
      showToast('error', 'Not changed', apiError(error, 'The chapter could not be changed.').message);
    }
  };

  const removeChapter = async (chapter) => {
    const confirmed = await confirmDialog({
      title: 'Delete chapter',
      message: `“${chapter.title}” and its ${plural(chapter.questionCount, 'question')} will be removed for everyone. This cannot be undone here.`,
      confirmLabel: 'Delete',
      confirmIcon: 'ti-trash',
      danger: true,
    });
    if (!confirmed) return;
    try {
      await deleteChapter(chapter.id);
      showToast('success', 'Chapter deleted', `“${chapter.title}” was deleted.`);
      load();
    } catch (error) {
      showToast('error', 'Not deleted', apiError(error, 'The chapter could not be deleted.').message);
    }
  };

  if (loadError) {
    return (
      <>
        <button type="button" className="eb-link dp-back" onClick={onBack}><Icon className="ti ti-angle-left" /> All sets</button>
        <div className="eb-state" role="alert">
          <Icon className="ti ti-alert" />
          <h3>The set could not be loaded</h3>
          <p>{loadError}</p>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={load}>Try Again</button>
        </div>
      </>
    );
  }

  const on = set?.status === STATUS_ON;
  const columns = canEdit ? 7 : 5;

  return (
    <>
      <button type="button" className="eb-link dp-back" onClick={onBack}><Icon className="ti ti-angle-left" /> All sets</button>

      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="ti ti-target" /></span>
          <div>
            <h2>
              {set?.title || 'Practice set'}{' '}
              {set && <span className={`status-pill ${on ? 'status-active' : 'status-inactive'}`}>{on ? 'On' : 'Off'}</span>}
            </h2>
            <p>
              {set
                ? [set.subtitle, plural(set.chapterCount, 'chapter'), plural(set.questionCount, 'question'), `given to ${set.batchCount} ${set.batchCount === 1 ? 'batch' : 'batches'}`].filter(Boolean).join(' · ')
                : 'Loading…'}
            </p>
          </div>
        </div>
        {set && (
          <div className="dp-header-actions">
            <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setAccess(true)}>
              <Icon className="ti ti-layers" /> Batches
            </button>
            {canEdit && (
              <>
                <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setEditingSet(true)}>
                  <Icon className="ti ti-pencil" /> Edit
                </button>
                <button type="button" className="create-quiz-button" onClick={() => setEditing({})}>
                  <Icon className="ti ti-plus" /> Add Chapter
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {set && set.batchCount === 0 && (
        <p className="eb-off-note"><Icon className="ti ti-alert" /> No batch has this set yet, so no student sees it. Use “Batches” to give it to one.</p>
      )}

      {!loading && chapters.length === 0 ? (
        <div className="eb-state">
          <Icon className="ti ti-agenda" />
          <h3>No chapters yet</h3>
          <p>{canEdit ? 'Add the first chapter, then load its questions.' : 'Chapters will appear here once they are added.'}</p>
        </div>
      ) : (
        <div className="students-table-container">
          <table className={`students-table ${loading ? 'thead-loading' : ''}`}>
            <thead>
              <tr>
                {canEdit && <th className="dp-order-column">Order</th>}
                <th>Chapter</th>
                <th>Subject</th>
                <th>Questions</th>
                <th>Easy · Medium · Hard</th>
                <th>Status</th>
                <th className="eb-action-column">Actions</th>
              </tr>
            </thead>
            {loading ? <SkeletonRows columns={columns} /> : (
              <tbody>
                {chapters.map((chapter, index) => {
                  const shown = chapter.status === STATUS_ON;
                  return (
                    <tr key={chapter.id}>
                      {canEdit && (
                        <td className="dp-order-column">
                          <span className="dp-move">
                            <button type="button" className="dp-move-btn" aria-label={`Move ${chapter.title} up`} title="Move up" disabled={busy || index === 0} onClick={() => move(index, -1)}>
                              <Icon className="ti ti-angle-up" />
                            </button>
                            <button type="button" className="dp-move-btn" aria-label={`Move ${chapter.title} down`} title="Move down" disabled={busy || index === chapters.length - 1} onClick={() => move(index, 1)}>
                              <Icon className="ti ti-angle-down" />
                            </button>
                          </span>
                        </td>
                      )}
                      <td>
                        <button type="button" className="dp-title-link" onClick={() => onOpenChapter(chapter.id)}>{chapter.title}</button>
                      </td>
                      <td>{chapter.subject || <span className="eb-muted">None</span>}</td>
                      <td>
                        {chapter.questionCount}
                        {chapter.questionCount > 0 && chapter.questionCount < 100 && <div className="eb-subtext">Under 100</div>}
                      </td>
                      <td><DifficultyMix mix={chapter.mix} /></td>
                      <td><span className={`status-pill ${shown ? 'status-active' : 'status-inactive'}`}>{shown ? 'Shown' : 'Hidden'}</span></td>
                      <td className="eb-action-column">
                        <div className="eb-row-actions">
                          <button type="button" className="legacy-btn legacy-btn-small legacy-btn-default" onClick={() => onOpenChapter(chapter.id)}>
                            <Icon className="ti ti-write" /> Questions
                          </button>
                          {canEdit && (
                            <KebabMenu label="Chapter actions">
                              {({ close }) => (
                                <>
                                  <button type="button" className="kebab-dropdown-item" onClick={() => { close(); setEditing(chapter); }}>
                                    <Icon className="ti ti-pencil" /><span>Edit</span>
                                  </button>
                                  <button type="button" className="kebab-dropdown-item" onClick={() => { close(); toggleChapter(chapter); }}>
                                    <Icon className="ti ti-power-off" /><span>{shown ? 'Hide' : 'Show'}</span>
                                  </button>
                                  <button type="button" className="kebab-dropdown-item" onClick={() => { close(); removeChapter(chapter); }}>
                                    <Icon className="ti ti-trash" /><span>Delete</span>
                                  </button>
                                </>
                              )}
                            </KebabMenu>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            )}
          </table>
        </div>
      )}

      {editing && (
        <NameFormModal
          key={editing.id || 'new'}
          heading={editing.id ? 'Edit Chapter' : 'Add Chapter'}
          icon="ti ti-agenda"
          fields={chapterFields(subjects)}
          initial={editing.id ? editing : null}
          submitLabel={editing.id ? 'Save Changes' : 'Add Chapter'}
          failMessage="The chapter could not be saved."
          onSubmit={saveChapter}
          onClose={() => setEditing(null)}
          showToast={showToast}
        />
      )}

      {editingSet && (
        <NameFormModal
          heading="Edit Set"
          icon="ti ti-target"
          fields={SET_FIELDS}
          initial={set}
          submitLabel="Save Changes"
          failMessage="The set could not be saved."
          onSubmit={async (fields) => {
            const saved = await updateSet(set.id, fields);
            setEditingSet(false);
            showToast('success', 'Set updated', `“${saved.title}” was saved.`);
            load();
          }}
          onClose={() => setEditingSet(false)}
          showToast={showToast}
        />
      )}

      {access && set && (
        <AccessModal set={set} canEdit={canEdit} onClose={() => { setAccess(false); load(); }} onChanged={() => {}} showToast={showToast} />
      )}
    </>
  );
}

// ── Every set ────────────────────────────────────────────────────────

function SetList({ canEdit, onOpenSet, showToast }) {
  const [sets, setSets] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [searchInput, setSearchInput] = useState('');
  const [status, setStatus] = useState('');
  const searchKey = useDebouncedValue(searchInput.trim());
  // null = closed, {} = new set, a set = editing it.
  const [editing, setEditing] = useState(null);
  const [access, setAccess] = useState(null);
  const accessChangedRef = useRef(false);
  // Only the newest request may fill the list.
  const requestRef = useRef(0);

  const load = useCallback(async () => {
    const request = requestRef.current + 1;
    requestRef.current = request;
    setLoading(true);
    setLoadError(null);
    try {
      const rows = await listSets({ status, searchKey });
      if (requestRef.current === request) setSets(rows);
    } catch (error) {
      if (requestRef.current === request) setLoadError(apiError(error, 'The sets could not be loaded.').message);
    } finally {
      if (requestRef.current === request) setLoading(false);
    }
  }, [status, searchKey]);

  useEffect(() => { load(); }, [load]);

  const saveSet = async (fields) => {
    if (editing?.id) {
      const saved = await updateSet(editing.id, fields);
      setEditing(null);
      showToast('success', 'Set updated', `“${saved.title}” was saved.`);
      load();
      return;
    }
    const saved = await createSet(fields);
    setEditing(null);
    showToast('success', 'Set added', `Add chapters to “${saved.title}”, then give it to a batch.`);
    onOpenSet(saved.id);
  };

  const toggle = async (set) => {
    const turnOn = set.status !== STATUS_ON;
    if (!turnOn) {
      const confirmed = await confirmDialog({
        title: 'Switch off set',
        message: `Nobody will be able to open “${set.title}” until it is switched on again. Which batches have it, and what students answered, are kept.`,
        confirmLabel: 'Switch Off',
        danger: true,
      });
      if (!confirmed) return;
    }
    try {
      await setSetStatus(set.id, turnOn ? STATUS_ON : STATUS_OFF);
      showToast('success', turnOn ? 'Set switched on' : 'Set switched off',
        turnOn ? `Students whose batch has “${set.title}” can practise it again.` : `“${set.title}” is hidden from every student.`);
      load();
    } catch (error) {
      showToast('error', 'Not changed', apiError(error, 'The set could not be changed.').message);
    }
  };

  const remove = async (set) => {
    const confirmed = await confirmDialog({
      title: 'Delete set',
      message: `“${set.title}”, its ${plural(set.chapterCount, 'chapter')} and ${plural(set.questionCount, 'question')} will be removed for everyone. This cannot be undone here.`,
      confirmLabel: 'Delete',
      confirmIcon: 'ti-trash',
      danger: true,
    });
    if (!confirmed) return;
    try {
      await deleteSet(set.id);
      showToast('success', 'Set deleted', `“${set.title}” was deleted.`);
      load();
    } catch (error) {
      showToast('error', 'Not deleted', apiError(error, 'The set could not be deleted.').message);
    }
  };

  const filtered = Boolean(searchKey || status);

  return (
    <>
      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="ti ti-target" /></span>
          <div>
            <h2>Daily Practice</h2>
            <p>Practice sets students work through in the mobile app, chapter by chapter, and build their own tests from.</p>
          </div>
        </div>
        <Can permission={PERMS.DPP_EDIT}>
          <button type="button" className="create-quiz-button" onClick={() => setEditing({})}>
            <Icon className="ti ti-plus" /> Add Set
          </button>
        </Can>
      </div>

      <div className="filter-bar">
        <div className="search-wrapper">
          <Icon className={`ti ${searchInput ? 'ti-close' : 'ti-search'}`} onClick={() => setSearchInput('')} />
          <input
            type="text"
            className="search-input"
            placeholder="Search sets by title..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
          />
        </div>
        <FilterDropdown label="All Sets" value={status} options={STATUS_OPTIONS} ariaLabel="Filter by status" onChange={setStatus} />
        {filtered ? (
          <button type="button" className="payments-clear-btn" onClick={() => { setSearchInput(''); setStatus(''); }}><Icon className="ti ti-close" /> Clear</button>
        ) : null}
      </div>

      {loadError ? (
        <div className="eb-state" role="alert">
          <Icon className="ti ti-alert" />
          <h3>Sets could not be loaded</h3>
          <p>{loadError}</p>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={load}>Try Again</button>
        </div>
      ) : !loading && sets.length === 0 ? (
        <div className="eb-state">
          <Icon className="ti ti-target" />
          {filtered ? (
            <>
              <h3>No matching sets</h3>
              <p>Try a different search or status.</p>
            </>
          ) : (
            <>
              <h3>No practice sets yet</h3>
              <p>{canEdit ? 'Add the first set, load its chapters and questions, then give it to a batch.' : 'Sets will appear here once they are added.'}</p>
            </>
          )}
        </div>
      ) : (
        <div className="students-table-container">
          <table className={`students-table ${loading ? 'thead-loading' : ''}`}>
            <thead>
              <tr>
                <th>Set</th>
                <th>Chapters</th>
                <th>Questions</th>
                <th>Status</th>
                <th>Batches</th>
                <th>Updated</th>
                <th className="eb-action-column">Actions</th>
              </tr>
            </thead>
            {loading ? <SkeletonRows columns={7} /> : (
              <tbody>
                {sets.map((set) => {
                  const on = set.status === STATUS_ON;
                  return (
                    <tr key={set.id}>
                      <td>
                        <button type="button" className="dp-title-link" onClick={() => onOpenSet(set.id)}>{set.title}</button>
                        {set.subtitle && <div className="eb-subtext">{set.subtitle}</div>}
                      </td>
                      <td>{set.chapterCount}</td>
                      <td>{set.questionCount}</td>
                      <td><span className={`status-pill ${on ? 'status-active' : 'status-inactive'}`}>{on ? 'On' : 'Off'}</span></td>
                      <td>
                        <button type="button" className="eb-count" title="See the batches" onClick={() => { accessChangedRef.current = false; setAccess(set); }}>
                          {set.batchCount}
                        </button>
                      </td>
                      <td>{formatDate(set.lastUpdatedAt || set.createdAt)}</td>
                      <td className="eb-action-column">
                        <div className="eb-row-actions">
                          <button type="button" className="legacy-btn legacy-btn-small legacy-btn-default" onClick={() => onOpenSet(set.id)}>
                            <Icon className="ti ti-agenda" /> Chapters
                          </button>
                          {canEdit && (
                            <KebabMenu label="Set actions">
                              {({ close }) => (
                                <>
                                  <button type="button" className="kebab-dropdown-item" onClick={() => { close(); setEditing(set); }}>
                                    <Icon className="ti ti-pencil" /><span>Edit</span>
                                  </button>
                                  <button type="button" className="kebab-dropdown-item" onClick={() => { close(); toggle(set); }}>
                                    <Icon className="ti ti-power-off" /><span>{on ? 'Switch off' : 'Switch on'}</span>
                                  </button>
                                  <button type="button" className="kebab-dropdown-item" onClick={() => { close(); remove(set); }}>
                                    <Icon className="ti ti-trash" /><span>Delete</span>
                                  </button>
                                </>
                              )}
                            </KebabMenu>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            )}
          </table>
        </div>
      )}

      {editing && (
        <NameFormModal
          key={editing.id || 'new'}
          heading={editing.id ? 'Edit Set' : 'Add Set'}
          icon="ti ti-target"
          fields={SET_FIELDS}
          initial={editing.id ? editing : null}
          submitLabel={editing.id ? 'Save Changes' : 'Add Set'}
          failMessage="The set could not be saved."
          onSubmit={saveSet}
          onClose={() => setEditing(null)}
          showToast={showToast}
        />
      )}

      {access && (
        <AccessModal
          key={access.id}
          set={access}
          canEdit={canEdit}
          onClose={() => { setAccess(null); if (accessChangedRef.current) load(); }}
          onChanged={() => { accessChangedRef.current = true; }}
          showToast={showToast}
        />
      )}
    </>
  );
}

// ── The page ─────────────────────────────────────────────────────────

// One screen, three levels, kept in the address so a reload or a shared link
// lands on the same place: /daily-practice, ?set=<id>, ?set=<id>&chapter=<id>.
export default function DailyPracticePage() {
  const { can } = usePermission();
  const canEdit = can(PERMS.DPP_EDIT);
  const [searchParams, setSearchParams] = useSearchParams();
  const setId = Number(searchParams.get('set')) || null;
  const chapterId = Number(searchParams.get('chapter')) || null;

  const [toasts, setToasts] = useState([]);
  const toastIdRef = useRef(0);
  const showToast = useCallback((type, title, message) => {
    const id = toastIdRef.current + 1;
    toastIdRef.current = id;
    setToasts((cur) => [...cur, { id, type, title, message }]);
    window.setTimeout(() => setToasts((cur) => cur.filter((t) => t.id !== id)), 4500);
  }, []);

  const go = useCallback((params) => {
    const next = {};
    if (params.set) next.set = String(params.set);
    if (params.chapter) next.chapter = String(params.chapter);
    setSearchParams(next);
  }, [setSearchParams]);

  return (
    <section className="quiz-listing-page data-table-page eb-page dp-page">
      <ToastRegion toasts={toasts} onDismiss={(id) => setToasts((cur) => cur.filter((t) => t.id !== id))} />
      {setId && chapterId ? (
        <ChapterQuestions key={chapterId} chapterId={chapterId} canEdit={canEdit} onBack={() => go({ set: setId })} showToast={showToast} />
      ) : setId ? (
        <SetChapters
          key={setId}
          setId={setId}
          canEdit={canEdit}
          onBack={() => go({})}
          onOpenChapter={(id) => go({ set: setId, chapter: id })}
          showToast={showToast}
        />
      ) : (
        <SetList canEdit={canEdit} onOpenSet={(id) => go({ set: id })} showToast={showToast} />
      )}
    </section>
  );
}
