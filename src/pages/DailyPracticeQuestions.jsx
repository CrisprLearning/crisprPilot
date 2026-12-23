import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiError } from '../lib/api';
import {
  createQuestion,
  deleteQuestion,
  importQuestions,
  listQuestions,
  reorderQuestions,
  updateQuestion,
  uploadImage,
} from '../lib/dailyPracticeApi';
import {
  DIFFICULTIES,
  DIFFICULTY_LABELS,
  IMAGE_ACCEPT,
  IMPORT_COLUMNS,
  MAX_IMAGE_BYTES,
  MAX_IMPORT_QUESTIONS,
  MAX_OPTION_LENGTH,
  MAX_SOLUTION_LENGTH,
  MAX_TEXT_LENGTH,
  MAX_URL_LENGTH,
  accuracy,
  importTemplateCsv,
  moveWithinDifficulty,
  parseImport,
  plural,
  questionDraft,
  questionPayload,
  questionProblems,
} from '../lib/dailyPracticeModel';
import { confirmDialog } from '../components/DialogHost';
import FilterDropdown from '../components/FilterDropdown';
import Icon from '../components/Icon';
import LatexText from '../components/LatexText';

const DIFFICULTY_FILTERS = [
  { value: '', label: 'All Difficulties' },
  ...DIFFICULTIES.map((d) => ({ value: d, label: DIFFICULTY_LABELS[d] })),
];

// "48 · 42 · 30" as three coloured counts.
export function DifficultyMix({ mix }) {
  return (
    <span className="dp-mix">
      <span className="dp-mix-count dp-easy" title="Easy">{mix?.easy ?? 0}</span>
      <span className="dp-mix-count dp-medium" title="Medium">{mix?.medium ?? 0}</span>
      <span className="dp-mix-count dp-hard" title="Hard">{mix?.hard ?? 0}</span>
    </span>
  );
}

function DifficultyPill({ difficulty }) {
  return <span className={`dp-pill dp-${String(difficulty).toLowerCase()}`}>{DIFFICULTY_LABELS[difficulty] || difficulty}</span>;
}

function imageProblem(file) {
  if (!IMAGE_ACCEPT.split(',').includes(file.type)) return 'Use a JPEG, PNG, WebP or GIF image.';
  if (file.size > MAX_IMAGE_BYTES) return 'The picture is larger than 5 MB.';
  return null;
}

// ── Add / edit a question ────────────────────────────────────────────

// A link field with an upload button beside it. The picture is uploaded as
// soon as it is picked, so the preview below is what students will see.
function ImageField({ id, label, value, disabled, error, onChange, onError }) {
  const inputRef = useRef(null);
  const [uploading, setUploading] = useState(false);

  const pick = async (file) => {
    if (!file) return;
    const problem = imageProblem(file);
    if (problem) { onError(problem); return; }
    setUploading(true);
    try {
      onChange(await uploadImage(file));
    } catch (err) {
      onError(apiError(err, 'The picture could not be uploaded.').message);
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="dp-image-field">
      <div className="eb-pdf-row">
        <input
          id={id}
          type="url"
          inputMode="url"
          aria-label={label}
          placeholder="Picture link (https://…), optional"
          value={value}
          maxLength={MAX_URL_LENGTH}
          disabled={disabled || uploading}
          onChange={(e) => onChange(e.target.value)}
        />
        <button type="button" className="legacy-btn legacy-btn-default" onClick={() => inputRef.current?.click()} disabled={disabled || uploading}>
          <Icon className="ti ti-upload" /> {uploading ? 'Uploading…' : 'Upload'}
        </button>
        {value && !uploading && (
          <button type="button" className="eb-link" onClick={() => onChange('')} disabled={disabled}>Remove</button>
        )}
      </div>
      <input
        ref={inputRef}
        type="file"
        accept={IMAGE_ACCEPT}
        className="eb-file-input"
        onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }}
      />
      {error && <span className="eb-field-error">{error}</span>}
    </div>
  );
}

// A question as the student sees it: text, picture, options, and (for the
// console) the right answer marked.
function QuestionPreview({ question, showSolution = true }) {
  return (
    <div className="dp-preview">
      {question.text && <LatexText className="dp-preview-text" text={question.text} />}
      {question.imageUrl && <img className="dp-preview-image" src={question.imageUrl} alt="Question" loading="lazy" />}
      <ol className="dp-options">
        {question.options.map((option) => (
          <li key={option.key} className={`dp-option ${option.key === question.answer ? 'correct' : ''}`}>
            <span className="dp-option-key">{option.key}</span>
            <span className="dp-option-body">
              {option.text && <LatexText text={option.text} />}
              {option.imageUrl && <img src={option.imageUrl} alt={`Option ${option.key}`} loading="lazy" />}
              {!option.text && !option.imageUrl && <span className="eb-muted">{question.imageUrl ? 'Shown in the picture' : 'Empty'}</span>}
            </span>
            {option.key === question.answer && <Icon className="ti ti-check" />}
          </li>
        ))}
      </ol>
      {showSolution && question.solution && (
        <div className="dp-solution">
          <span className="dp-solution-label">Solution</span>
          <LatexText text={question.solution} />
        </div>
      )}
    </div>
  );
}

function QuestionFormModal({ chapterId, question, onClose, onSaved, showToast }) {
  const [draft, setDraft] = useState(() => questionDraft(question || {}));
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  // After "Save & Add Another" the form stays open on a blank question.
  const [added, setAdded] = useState(0);

  const setField = (key, value) => {
    setDraft((cur) => ({ ...cur, [key]: value }));
    setErrors((cur) => ({ ...cur, [key]: undefined }));
  };
  const setOption = (key, field, value) => {
    setDraft((cur) => ({ ...cur, options: cur.options.map((o) => (o.key === key ? { ...o, [field]: value } : o)) }));
    setErrors((cur) => ({ ...cur, [`option${key}`]: undefined, options: undefined }));
  };

  const save = async (another) => {
    const found = questionProblems(draft);
    setErrors(found);
    if (Object.keys(found).length > 0) return;

    setSaving(true);
    try {
      const payload = questionPayload(draft);
      const saved = question ? await updateQuestion(question.id, payload) : await createQuestion(chapterId, payload);
      if (another) {
        // The next question is usually of the same difficulty.
        setDraft(questionDraft({ difficulty: draft.difficulty }));
        setAdded((n) => n + 1);
        setSaving(false);
        onSaved(saved, { keepOpen: true });
        return;
      }
      onSaved(saved, { wasEdit: Boolean(question), answerChanged: Boolean(question) && question.answer !== saved.answer });
    } catch (error) {
      const { message, fields } = apiError(error, 'The question could not be saved.');
      if (fields) {
        const next = {};
        Object.entries(fields).forEach(([key, value]) => {
          const text = Array.isArray(value) ? value[0] : String(value);
          const option = key.match(/^options\.(\d)/);
          if (option && draft.options[Number(option[1])]) next[`option${draft.options[Number(option[1])].key}`] = text;
          else next[key] = text;
        });
        setErrors(next);
      }
      showToast('error', 'Not saved', message);
      setSaving(false);
    }
  };

  const answerChanging = question && draft.answer && draft.answer !== question.answer && Number(question.attempted) > 0;

  return (
    <div className="legacy-modal-backdrop active is-drawer drawer-xl" onClick={() => !saving && onClose()}>
      <div className="legacy-modal-dialog legacy-large" role="dialog" aria-modal="true" aria-labelledby="dp-question-title" onClick={(e) => e.stopPropagation()}>
        <div className="legacy-modal-header">
          <h3 id="dp-question-title"><Icon className="ti ti-write" /> {question ? 'Edit Question' : 'Add Question'}</h3>
          <button type="button" className="legacy-modal-close" aria-label="Close" onClick={onClose} disabled={saving}>
            <Icon className="ti ti-close" />
          </button>
        </div>
        <form className="form-modal eb-modal-form" onSubmit={(e) => { e.preventDefault(); save(false); }} noValidate>
          <div className="legacy-modal-body">
            <div className="dp-editor">
              <div className="eb-fields">
                <div className="eb-field">
                  <span className="eb-field-label">Difficulty</span>
                  <div className="dp-segments" role="radiogroup" aria-label="Difficulty">
                    {DIFFICULTIES.map((d) => (
                      <button
                        key={d}
                        type="button"
                        role="radio"
                        aria-checked={draft.difficulty === d}
                        className={`dp-segment dp-${d.toLowerCase()} ${draft.difficulty === d ? 'active' : ''}`}
                        onClick={() => setField('difficulty', d)}
                        disabled={saving}
                      >
                        {DIFFICULTY_LABELS[d]}
                      </button>
                    ))}
                  </div>
                  <span className="eb-field-hint">Students get a chapter’s easy questions first, then medium, then hard.</span>
                </div>

                <div className="eb-field">
                  <label htmlFor="dp-q-text">Question</label>
                  <textarea
                    id="dp-q-text"
                    className="dp-textarea"
                    rows={4}
                    value={draft.text}
                    maxLength={MAX_TEXT_LENGTH}
                    placeholder="What is the value of $2 \times 8 + 2$?"
                    disabled={saving}
                    onChange={(e) => setField('text', e.target.value)}
                  />
                  {errors.text
                    ? <span className="eb-field-error">{errors.text}</span>
                    : <span className="eb-field-hint">Write maths as LaTeX between $…$ (in the line) or $$…$$ (on its own line). Leave empty if the picture holds the whole question.</span>}
                  <ImageField
                    id="dp-q-image"
                    label="Question picture link"
                    value={draft.imageUrl}
                    disabled={saving}
                    error={errors.imageUrl}
                    onChange={(value) => setField('imageUrl', value)}
                    onError={(message) => setErrors((cur) => ({ ...cur, imageUrl: message }))}
                  />
                </div>

                <div className="eb-field">
                  <span className="eb-field-label">Options</span>
                  <span className="eb-field-hint dp-options-hint">Select the circle beside the correct one.</span>
                  {draft.options.map((option) => (
                    <div className={`dp-option-edit ${draft.answer === option.key ? 'correct' : ''}`} key={option.key}>
                      <label className="dp-answer-pick" title={`Option ${option.key} is correct`}>
                        <input
                          type="radio"
                          name="dp-answer"
                          checked={draft.answer === option.key}
                          disabled={saving}
                          onChange={() => setField('answer', option.key)}
                        />
                        <span>{option.key}</span>
                      </label>
                      <div className="dp-option-inputs">
                        <input
                          aria-label={`Option ${option.key}`}
                          value={option.text}
                          maxLength={MAX_OPTION_LENGTH}
                          placeholder={draft.imageUrl ? 'Text (optional when the picture shows the options)' : 'Text'}
                          disabled={saving}
                          onChange={(e) => setOption(option.key, 'text', e.target.value)}
                        />
                        <ImageField
                          label={`Option ${option.key} picture link`}
                          value={option.imageUrl}
                          disabled={saving}
                          error={errors[`option${option.key}`]}
                          onChange={(value) => setOption(option.key, 'imageUrl', value)}
                          onError={(message) => setErrors((cur) => ({ ...cur, [`option${option.key}`]: message }))}
                        />
                      </div>
                    </div>
                  ))}
                  {errors.options && <span className="eb-field-error">{errors.options}</span>}
                  {errors.answer && <span className="eb-field-error">{errors.answer}</span>}
                  {answerChanging && (
                    <p className="eb-off-note dp-remark-note">
                      <Icon className="ti ti-alert" /> {plural(question.attempted, 'student')} already answered this question. Saving marks their answers again against option {draft.answer}, in practice and in submitted tests.
                    </p>
                  )}
                </div>

                <div className="eb-field">
                  <label htmlFor="dp-q-solution">Solution (optional)</label>
                  <textarea
                    id="dp-q-solution"
                    className="dp-textarea"
                    rows={4}
                    value={draft.solution}
                    maxLength={MAX_SOLUTION_LENGTH}
                    placeholder="$2 \times 8 = 16$, and adding $2$ gives $18$."
                    disabled={saving}
                    onChange={(e) => setField('solution', e.target.value)}
                  />
                  {errors.solution
                    ? <span className="eb-field-error">{errors.solution}</span>
                    : <span className="eb-field-hint">Shown with the answer. LaTeX as in the question.</span>}
                </div>
              </div>

              <div className="dp-editor-preview">
                <span className="eb-field-label">As students see it</span>
                <QuestionPreview question={draft} />
              </div>
            </div>
          </div>
          <div className="legacy-modal-footer">
            {added > 0 && <span className="eb-muted dp-added-note">{plural(added, 'question')} added</span>}
            <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={saving}>{added > 0 ? 'Done' : 'Cancel'}</button>
            {!question && (
              <button type="button" className="legacy-btn legacy-btn-default" onClick={() => save(true)} disabled={saving}>
                <Icon className="ti ti-plus" /> Save &amp; Add Another
              </button>
            )}
            <button type="submit" className="legacy-btn legacy-btn-success" disabled={saving}>
              <Icon className="ti ti-check" /> {saving ? 'Saving…' : (question ? 'Save Changes' : 'Add Question')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ── Import many questions ────────────────────────────────────────────

function ImportModal({ chapter, onClose, onImported, showToast }) {
  const [fileName, setFileName] = useState('');
  // null until a file is read, then what parseImport made of it.
  const [parsed, setParsed] = useState(null);
  const [saving, setSaving] = useState(false);
  const [serverError, setServerError] = useState(null);
  const inputRef = useRef(null);

  const templateUrl = useMemo(() => URL.createObjectURL(new Blob([importTemplateCsv()], { type: 'text/csv' })), []);
  useEffect(() => () => URL.revokeObjectURL(templateUrl), [templateUrl]);

  const read = async (file) => {
    if (!file) return;
    setServerError(null);
    setFileName(file.name);
    try {
      setParsed(parseImport(await file.text(), { json: /\.json$/i.test(file.name) }));
    } catch {
      setParsed({ questions: [], problems: [], error: 'The file could not be read.' });
    }
  };

  const ready = parsed && !parsed.error && parsed.problems.length === 0 && parsed.questions.length > 0;
  const mix = useMemo(() => {
    const counts = { easy: 0, medium: 0, hard: 0 };
    (parsed?.questions || []).forEach((q) => { counts[q.difficulty.toLowerCase()] += 1; });
    return counts;
  }, [parsed]);

  const submit = async () => {
    if (!ready) return;
    setSaving(true);
    setServerError(null);
    try {
      const count = await importQuestions(chapter.id, parsed.questions.map(questionPayload));
      onImported(count);
    } catch (error) {
      const { message, fields } = apiError(error, 'The questions could not be imported.');
      const first = fields ? Object.entries(fields)[0] : null;
      const row = first?.[0].match(/^questions\.(\d+)\./);
      setServerError(row ? `Question ${Number(row[1]) + 1}: ${Array.isArray(first[1]) ? first[1][0] : first[1]}` : message);
      showToast('error', 'Not imported', 'Nothing was added. Fix the file and try again.');
      setSaving(false);
    }
  };

  return (
    <div className="legacy-modal-backdrop active" onClick={() => !saving && onClose()}>
      <div className="legacy-modal-dialog legacy-large" role="dialog" aria-modal="true" aria-labelledby="dp-import-title" onClick={(e) => e.stopPropagation()}>
        <div className="legacy-modal-header">
          <h3 id="dp-import-title"><Icon className="ti ti-upload" /> Import questions into “{chapter.title}”</h3>
          <button type="button" className="legacy-modal-close" aria-label="Close" onClick={onClose} disabled={saving}>
            <Icon className="ti ti-close" />
          </button>
        </div>
        <div className="legacy-modal-body form-modal">
          <p className="eb-muted dp-import-intro">
            A CSV file with one question per row, or a JSON list. Up to {MAX_IMPORT_QUESTIONS} questions at a time; they are added after the questions already in the chapter, in the file’s order. Either every question is added or none is.
          </p>
          <p className="dp-import-columns">
            Columns: {IMPORT_COLUMNS.map((c) => <code key={c}>{c}</code>)}
          </p>
          <p className="eb-muted dp-import-intro">
            <code>difficulty</code> is EASY, MEDIUM or HARD (EASY when left out); <code>answer</code> is A, B, C or D. Write maths as LaTeX between $…$. A question needs <code>text</code> or <code>imageUrl</code>; a picture that shows its own options can leave the option columns empty.{' '}
            <a className="eb-link" href={templateUrl} download="daily-practice-questions.csv"><Icon className="ti ti-download" /> Download a template</a>
          </p>

          <div className="dp-import-pick">
            <button type="button" className="legacy-btn legacy-btn-primary" onClick={() => inputRef.current?.click()} disabled={saving}>
              <Icon className="ti ti-file" /> {fileName ? 'Choose Another File' : 'Choose File'}
            </button>
            {fileName && <span className="eb-picked-name" title={fileName}>{fileName}</span>}
            <input
              ref={inputRef}
              type="file"
              accept=".csv,.json,text/csv,application/json"
              className="eb-file-input"
              onChange={(e) => { read(e.target.files?.[0]); e.target.value = ''; }}
            />
          </div>

          {parsed?.error && <p className="dp-import-result bad" role="alert"><Icon className="ti ti-alert" /> {parsed.error}</p>}

          {parsed && !parsed.error && parsed.problems.length > 0 && (
            <div className="dp-import-result bad" role="alert">
              <p><Icon className="ti ti-alert" /> {plural(parsed.problems.length, 'question')} of {parsed.questions.length} cannot be imported. Fix the file and choose it again.</p>
              <ul>
                {parsed.problems.slice(0, 12).map((p) => <li key={p.row}>Question {p.row} (row {p.row + 1} of a CSV): {p.message}</li>)}
                {parsed.problems.length > 12 && <li>…and {parsed.problems.length - 12} more.</li>}
              </ul>
            </div>
          )}

          {ready && (
            <div className="dp-import-result good">
              <p><Icon className="ti ti-check" /> {plural(parsed.questions.length, 'question')} ready to import: <DifficultyMix mix={mix} /> easy · medium · hard.</p>
              <span className="eb-field-label">The first one, as students will see it</span>
              <QuestionPreview question={parsed.questions[0]} />
            </div>
          )}

          {serverError && <p className="dp-import-result bad" role="alert"><Icon className="ti ti-alert" /> {serverError}</p>}
        </div>
        <div className="legacy-modal-footer form-modal">
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="button" className="legacy-btn legacy-btn-success" onClick={submit} disabled={!ready || saving}>
            <Icon className="ti ti-check" /> {saving ? 'Importing…' : ready ? `Import ${plural(parsed.questions.length, 'Question')}` : 'Import'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── One chapter: its questions ───────────────────────────────────────

export default function ChapterQuestions({ chapterId, canEdit, onBack, showToast }) {
  const [chapter, setChapter] = useState(null);
  const [questions, setQuestions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [difficulty, setDifficulty] = useState('');
  const [searchInput, setSearchInput] = useState('');
  // null = closed, {} = new question, a question = editing it.
  const [editing, setEditing] = useState(null);
  const [importing, setImporting] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const result = await listQuestions(chapterId);
      setChapter(result.chapter);
      setQuestions(result.questions);
    } catch (error) {
      setLoadError(apiError(error, 'The questions could not be loaded.').message);
    } finally {
      setLoading(false);
    }
  }, [chapterId]);

  useEffect(() => { load(); }, [load]);

  // Each question keeps the number students see, whatever the filter.
  const numbered = useMemo(() => questions.map((q, i) => ({ ...q, number: i + 1 })), [questions]);
  const shown = useMemo(() => {
    const needle = searchInput.trim().toLowerCase();
    return numbered.filter((q) => (!difficulty || q.difficulty === difficulty)
      && (!needle || `${q.text} ${q.solution} ${q.options.map((o) => o.text).join(' ')}`.toLowerCase().includes(needle)));
  }, [numbered, difficulty, searchInput]);

  const handleSaved = (saved, { keepOpen, wasEdit, answerChanged } = {}) => {
    if (!keepOpen) {
      setEditing(null);
      showToast('success', wasEdit ? 'Question updated' : 'Question added',
        answerChanged ? 'Earlier answers were marked again against the new key.' : wasEdit ? 'The question was saved.' : `Added as ${DIFFICULTY_LABELS[saved.difficulty]}.`);
    }
    load();
  };

  const move = async (question, direction) => {
    const ids = moveWithinDifficulty(questions, question.id, direction);
    if (!ids) return;
    setBusy(true);
    try {
      await reorderQuestions(chapterId, ids);
      setQuestions((cur) => ids.map((id) => cur.find((q) => q.id === id)));
    } catch (error) {
      showToast('error', 'Not moved', apiError(error, 'The question could not be moved.').message);
      load();
    } finally {
      setBusy(false);
    }
  };

  const remove = async (question) => {
    const confirmed = await confirmDialog({
      title: 'Delete question',
      message: `Question ${question.number} will be taken out of the chapter${Number(question.attempted) ? `, along with the answers ${plural(question.attempted, 'student')} gave to it` : ''}. Tests already made keep it. This cannot be undone here.`,
      confirmLabel: 'Delete',
      confirmIcon: 'ti-trash',
      danger: true,
    });
    if (!confirmed) return;
    try {
      await deleteQuestion(question.id);
      showToast('success', 'Question deleted', `Question ${question.number} was deleted.`);
      load();
    } catch (error) {
      showToast('error', 'Not deleted', apiError(error, 'The question could not be deleted.').message);
    }
  };

  if (loadError) {
    return (
      <>
        <button type="button" className="eb-link dp-back" onClick={onBack}><Icon className="ti ti-angle-left" /> Chapters</button>
        <div className="eb-state" role="alert">
          <Icon className="ti ti-alert" />
          <h3>The questions could not be loaded</h3>
          <p>{loadError}</p>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={load}>Try Again</button>
        </div>
      </>
    );
  }

  const filtered = Boolean(difficulty || searchInput.trim());

  return (
    <>
      <button type="button" className="eb-link dp-back" onClick={onBack}><Icon className="ti ti-angle-left" /> Chapters</button>

      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="ti ti-write" /></span>
          <div>
            <h2>
              {chapter?.title || 'Chapter'}{' '}
              {chapter && chapter.status !== 1 && <span className="status-pill status-inactive">Hidden</span>}
            </h2>
            <p>
              {chapter
                ? <>{[chapter.subject, plural(chapter.questionCount, 'question')].filter(Boolean).join(' · ')} · <DifficultyMix mix={chapter.mix} /> easy · medium · hard</>
                : 'Loading…'}
            </p>
          </div>
        </div>
        {canEdit && chapter && (
          <div className="dp-header-actions">
            <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setImporting(true)}>
              <Icon className="ti ti-upload" /> Import
            </button>
            <button type="button" className="create-quiz-button" onClick={() => setEditing({})}>
              <Icon className="ti ti-plus" /> Add Question
            </button>
          </div>
        )}
      </div>

      {(questions.length > 0 || filtered) && (
        <div className="filter-bar">
          <div className="search-wrapper">
            <Icon className={`ti ${searchInput ? 'ti-close' : 'ti-search'}`} onClick={() => setSearchInput('')} />
            <input aria-label="Search this chapter's questions"
              type="text"
              className="search-input"
              placeholder="Search this chapter's questions..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
          </div>
          <FilterDropdown label="All Difficulties" value={difficulty} options={DIFFICULTY_FILTERS} ariaLabel="Filter by difficulty" onChange={setDifficulty} />
          {filtered ? (
            <button type="button" className="payments-clear-btn" onClick={() => { setSearchInput(''); setDifficulty(''); }}><Icon className="ti ti-close" /> Clear</button>
          ) : null}
        </div>
      )}

      {loading ? (
        <div className="dp-question-list" aria-busy="true">
          {[0, 1, 2].map((i) => <div className="dp-question-card" key={i}><div className="eb-skeleton" /><div className="eb-skeleton dp-skeleton-short" /></div>)}
        </div>
      ) : shown.length === 0 ? (
        <div className="eb-state">
          <Icon className="ti ti-write" />
          {filtered ? (
            <>
              <h3>No matching questions</h3>
              <p>Try a different search or difficulty.</p>
            </>
          ) : (
            <>
              <h3>No questions yet</h3>
              <p>{canEdit ? 'Add them one at a time, or import a whole chapter from a file.' : 'Questions will appear here once they are added.'}</p>
            </>
          )}
        </div>
      ) : (
        <div className="dp-question-list">
          {shown.map((question) => {
            const index = question.number - 1;
            const share = accuracy(question);
            const canUp = !filtered && moveWithinDifficulty(questions, question.id, -1) !== null;
            const canDown = !filtered && moveWithinDifficulty(questions, question.id, 1) !== null;
            return (
              <article className="dp-question-card" key={question.id}>
                <header className="dp-question-head">
                  <span className="dp-question-number">Q{index + 1}</span>
                  <DifficultyPill difficulty={question.difficulty} />
                  <span className="eb-muted dp-question-stats">
                    {share === null ? 'Not answered yet' : `${plural(question.attempted, 'student')} answered · ${share}% right`}
                  </span>
                  {canEdit && (
                    <span className="dp-question-actions">
                      <span className="dp-move">
                        <button type="button" className="dp-move-btn" aria-label={`Move question ${index + 1} up`} title={filtered ? 'Clear the filters to reorder' : 'Move up within its difficulty'} disabled={busy || !canUp} onClick={() => move(question, -1)}>
                          <Icon className="ti ti-angle-up" />
                        </button>
                        <button type="button" className="dp-move-btn" aria-label={`Move question ${index + 1} down`} title={filtered ? 'Clear the filters to reorder' : 'Move down within its difficulty'} disabled={busy || !canDown} onClick={() => move(question, 1)}>
                          <Icon className="ti ti-angle-down" />
                        </button>
                      </span>
                      <button type="button" className="legacy-btn legacy-btn-small legacy-btn-default" onClick={() => setEditing(question)}>
                        <Icon className="ti ti-pencil" /> Edit
                      </button>
                      <button type="button" className="eb-icon-btn" aria-label={`Delete question ${index + 1}`} title="Delete" onClick={() => remove(question)}>
                        <Icon className="ti ti-trash" />
                      </button>
                    </span>
                  )}
                </header>
                <QuestionPreview question={question} />
              </article>
            );
          })}
        </div>
      )}

      {editing && (
        <QuestionFormModal
          key={editing.id || 'new'}
          chapterId={chapterId}
          question={editing.id ? editing : null}
          onClose={() => setEditing(null)}
          onSaved={handleSaved}
          showToast={showToast}
        />
      )}

      {importing && chapter && (
        <ImportModal
          chapter={chapter}
          onClose={() => setImporting(false)}
          onImported={(count) => {
            setImporting(false);
            showToast('success', 'Questions imported', `${plural(count, 'question')} added to “${chapter.title}”.`);
            load();
          }}
          showToast={showToast}
        />
      )}
    </>
  );
}
