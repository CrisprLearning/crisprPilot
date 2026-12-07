// Daily Practice: the rules of a question and of an import file, with no
// network or DOM, so they can be tested with `npm run test:web`.
// The API enforces the same rules (crispr-api docs/DPP_API.md, "Admin routes").

export const KEYS = ['A', 'B', 'C', 'D'];
export const DIFFICULTIES = ['EASY', 'MEDIUM', 'HARD'];
export const DIFFICULTY_LABELS = { EASY: 'Easy', MEDIUM: 'Medium', HARD: 'Hard' };

export const MAX_TITLE_LENGTH = 200;
export const MAX_SUBJECT_LENGTH = 120;
export const MAX_TEXT_LENGTH = 10000;
export const MAX_OPTION_LENGTH = 2000;
export const MAX_SOLUTION_LENGTH = 20000;
export const MAX_URL_LENGTH = 512;
export const MAX_IMPORT_QUESTIONS = 300;
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const IMAGE_ACCEPT = 'image/jpeg,image/png,image/webp,image/gif';

export const IMPORT_COLUMNS = [
  'difficulty', 'text', 'imageUrl',
  'optionA', 'optionB', 'optionC', 'optionD',
  'optionAImage', 'optionBImage', 'optionCImage', 'optionDImage',
  'answer', 'solution',
];

export const plural = (n, word) => `${n} ${word}${Number(n) === 1 ? '' : 's'}`;

function isHttpLink(value) {
  try {
    return ['https:', 'http:'].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

const trimmed = (value) => String(value ?? '').trim();

// A blank question, or a saved one, as the form and the import hold it.
export function questionDraft(question = {}) {
  const byKey = {};
  (question.options || []).forEach((o) => { byKey[String(o.key || '').toUpperCase()] = o; });
  return {
    difficulty: DIFFICULTIES.includes(question.difficulty) ? question.difficulty : 'EASY',
    text: question.text || '',
    imageUrl: question.imageUrl || '',
    options: KEYS.map((key) => ({ key, text: byKey[key]?.text || '', imageUrl: byKey[key]?.imageUrl || '' })),
    answer: KEYS.includes(question.answer) ? question.answer : '',
    solution: question.solution || '',
  };
}

// What is wrong with a draft, by field ({} when it can be saved). Fields:
// difficulty, text, imageUrl, options, optionA…optionD, answer, solution.
export function questionProblems(draft) {
  const found = {};
  const text = trimmed(draft.text);
  const image = trimmed(draft.imageUrl);

  if (!DIFFICULTIES.includes(draft.difficulty)) found.difficulty = 'Choose Easy, Medium or Hard.';
  if (!text && !image) found.text = 'Enter the question or add its picture.';
  else if (text.length > MAX_TEXT_LENGTH) found.text = `Keep the question under ${MAX_TEXT_LENGTH} characters.`;
  if (image && !isHttpLink(image)) found.imageUrl = 'Enter a full link starting with https://';

  draft.options.forEach((option) => {
    const optionText = trimmed(option.text);
    const optionImage = trimmed(option.imageUrl);
    const field = `option${option.key}`;
    // A picture may show its own options; a text question has to list them.
    if (!image && !optionText && !optionImage) found[field] = `Enter option ${option.key}.`;
    else if (optionText.length > MAX_OPTION_LENGTH) found[field] = `Keep option ${option.key} under ${MAX_OPTION_LENGTH} characters.`;
    else if (optionImage && !isHttpLink(optionImage)) found[field] = `Option ${option.key}'s picture needs a full link.`;
  });

  if (!KEYS.includes(draft.answer)) found.answer = 'Mark the correct option.';
  if (trimmed(draft.solution).length > MAX_SOLUTION_LENGTH) found.solution = `Keep the solution under ${MAX_SOLUTION_LENGTH} characters.`;
  return found;
}

// The body the API takes for a draft.
export function questionPayload(draft) {
  return {
    difficulty: draft.difficulty,
    text: trimmed(draft.text) || null,
    imageUrl: trimmed(draft.imageUrl) || null,
    options: draft.options.map((o) => ({
      key: o.key,
      text: trimmed(o.text) || null,
      imageUrl: trimmed(o.imageUrl) || null,
    })),
    answer: draft.answer,
    solution: trimmed(draft.solution) || null,
  };
}

// ── Import files ─────────────────────────────────────────────────────

// RFC 4180 CSV to rows of cells: quoted cells may hold commas, line breaks
// and doubled quotes. Blank lines are dropped.
export function parseCsv(source) {
  const text = String(source ?? '').replace(/^﻿/, '');
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i += 1; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === '') {
      quoted = true;
    } else if (ch === ',') {
      row.push(cell); cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(cell); cell = '';
      rows.push(row); row = [];
    } else {
      cell += ch;
    }
  }
  if (cell !== '' || row.length > 0) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

const HEADER_ALIASES = {
  difficulty: 'difficulty', level: 'difficulty',
  text: 'text', question: 'text', questiontext: 'text',
  imageurl: 'imageUrl', image: 'imageUrl', questionimage: 'imageUrl',
  optiona: 'optionA', optionb: 'optionB', optionc: 'optionC', optiond: 'optionD',
  a: 'optionA', b: 'optionB', c: 'optionC', d: 'optionD',
  optionaimage: 'optionAImage', optionbimage: 'optionBImage', optioncimage: 'optionCImage', optiondimage: 'optionDImage',
  answer: 'answer', key: 'answer', correct: 'answer', answerkey: 'answer',
  solution: 'solution', explanation: 'solution',
};

const normaliseHeader = (name) => HEADER_ALIASES[String(name || '').toLowerCase().replace(/[^a-z]/g, '')] || null;

function draftFromRecord(record) {
  const options = Array.isArray(record.options)
    ? record.options
    : KEYS.map((key) => ({ key, text: record[`option${key}`], imageUrl: record[`option${key}Image`] }));
  const difficulty = trimmed(record.difficulty).toUpperCase();
  const draft = questionDraft({
    text: trimmed(record.text),
    imageUrl: trimmed(record.imageUrl),
    options: options.map((o) => ({ key: trimmed(o?.key).toUpperCase(), text: trimmed(o?.text), imageUrl: trimmed(o?.imageUrl) })),
    answer: trimmed(record.answer).toUpperCase(),
    solution: trimmed(record.solution),
  });
  // Left out, a question is easy; a word that is not a difficulty is a mistake.
  return { ...draft, difficulty: difficulty || 'EASY' };
}

// Reads an import file (CSV with a header row, or a JSON list) into drafts.
// Returns { questions, problems, error }: `problems` lists each question that
// cannot be imported as { row, message }, `row` being its 1-based place among
// the questions; `error` is set when the file itself cannot be read.
export function parseImport(source, { json = false } = {}) {
  const empty = { questions: [], problems: [], error: null };
  const raw = String(source ?? '').trim();
  if (!raw) return { ...empty, error: 'The file is empty.' };

  let records;
  if (json || raw.startsWith('[') || raw.startsWith('{')) {
    try {
      const parsed = JSON.parse(raw);
      records = Array.isArray(parsed) ? parsed : parsed?.questions;
    } catch {
      return { ...empty, error: 'The file is not valid JSON.' };
    }
    if (!Array.isArray(records)) return { ...empty, error: 'The JSON must be a list of questions.' };
    records = records.filter((r) => r && typeof r === 'object');
  } else {
    const rows = parseCsv(raw);
    const header = (rows[0] || []).map(normaliseHeader);
    if (!header.includes('answer') || !(header.includes('text') || header.includes('imageUrl'))) {
      return { ...empty, error: 'The first row must name the columns: at least text (or imageUrl) and answer.' };
    }
    records = rows.slice(1).map((cells) => {
      const record = {};
      header.forEach((name, i) => { if (name) record[name] = cells[i] ?? ''; });
      return record;
    });
  }

  if (records.length === 0) return { ...empty, error: 'The file has no questions.' };
  if (records.length > MAX_IMPORT_QUESTIONS) {
    return { ...empty, error: `One import takes up to ${MAX_IMPORT_QUESTIONS} questions; this file has ${records.length}.` };
  }

  const questions = records.map(draftFromRecord);
  const problems = [];
  questions.forEach((draft, i) => {
    const found = Object.values(questionProblems(draft));
    if (found.length > 0) problems.push({ row: i + 1, message: found[0] });
  });
  return { questions, problems, error: null };
}

const csvCell = (value) => {
  const text = String(value ?? '');
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

// A CSV with the header row and two worked examples, to fill in.
export function importTemplateCsv() {
  const rows = [
    IMPORT_COLUMNS,
    ['EASY', 'What is the value of $2 \\times 8 + 2$?', '', '$20$', '$16$', '$12$', '$18$', '', '', '', '', 'D',
      '$2 \\times 8 = 16$, and adding $2$ gives $18$.'],
    ['HARD', '', 'https://example.com/question.png', '', '', '', '', '', '', '', '', 'B', 'The picture shows its own options.'],
  ];
  return `${rows.map((row) => row.map(csvCell).join(',')).join('\n')}\n`;
}

// ── Ordering ─────────────────────────────────────────────────────────

// The ids of `questions` with `id` moved one place earlier (-1) or later (+1)
// among the questions of its own difficulty; null when it cannot move.
export function moveWithinDifficulty(questions, id, direction) {
  const index = questions.findIndex((q) => q.id === id);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= questions.length) return null;
  if (questions[target].difficulty !== questions[index].difficulty) return null;
  const ids = questions.map((q) => q.id);
  [ids[index], ids[target]] = [ids[target], ids[index]];
  return ids;
}

// Share of the students who answered a question and got it right, 0–100;
// null when nobody has answered.
export function accuracy(question) {
  const attempted = Number(question?.attempted) || 0;
  return attempted > 0 ? Math.round(((Number(question.correct) || 0) * 100) / attempted) : null;
}
