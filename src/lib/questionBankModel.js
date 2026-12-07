// Pure rules of the Question Bank screen: which rows a filter shows, the order
// a column sorts in, and what makes a question's details saveable. No React
// and no network here, so the rules can be tested on their own
// (src/lib/__tests__/questionBankModel.test.mjs).
//
// The details rules mirror crispr-api QuestionBankService::updateDetails and
// App\Support\Questions\AnswerKey: the server refuses the same things.

// Difficulty order. A question with no level sorts after every level.
const LEVEL_RANK = { Easy: 1, Medium: 2, Hard: 3 };

export const EARLIEST_PYQ_YEAR = 1990;
export const MAX_AVERAGE_TIME = 9999;
export const PYQ_TYPES = ['IAT', 'NEET', 'JEE Mains'];

// The subject a chapter code's letter stands for: 1P04 is a Physics chapter.
const SUBJECT_OF_CODE = { B: 'Biology', C: 'Chemistry', M: 'Mathematics', P: 'Physics' };

export function subjectOfChapterCode(code) {
  return SUBJECT_OF_CODE[String(code || '').charAt(1)] || '';
}

// The rows a search and the filters leave. `status` is '', UNVERIFIED,
// VERIFIED, NOSOLUTION, CHALLENGED or PYQ.
export function filterQuestions(rows, { search = '', subject = '', chapter = '', status = '' } = {}) {
  const needle = search.trim().toLowerCase();
  return rows.filter((q) => {
    if (subject && q.subject !== subject) return false;
    if (chapter && q.chapter !== chapter) return false;
    if (status === 'UNVERIFIED' && q.verified) return false;
    if (status === 'VERIFIED' && !q.verified) return false;
    if (status === 'NOSOLUTION' && q.hasSolution) return false;
    if (status === 'CHALLENGED' && !q.challenged) return false;
    if (status === 'PYQ' && !q.pyqType) return false;
    if (needle && ![q.id, q.displayKey, q.chapter, q.subject].some((v) => String(v ?? '').toLowerCase().includes(needle))) return false;
    return true;
  });
}

// A sorted copy. `level` sorts by difficulty (Easy, Medium, Hard), not by
// name; rows without a level come last in either direction. Rows that tie
// keep their id order.
export function sortQuestions(rows, key, dir = 'asc') {
  const sign = dir === 'desc' ? -1 : 1;
  const byId = (a, b) => (Number(a.id) || 0) - (Number(b.id) || 0);
  return [...rows].sort((a, b) => {
    if (key === 'level') {
      const ra = LEVEL_RANK[a.level] || 0;
      const rb = LEVEL_RANK[b.level] || 0;
      if (ra !== rb) {
        if (!ra) return 1;
        if (!rb) return -1;
        return (ra - rb) * sign;
      }
      return byId(a, b);
    }
    const av = a[key] ?? '';
    const bv = b[key] ?? '';
    let order;
    if (typeof av === 'number' && typeof bv === 'number') order = av - bv;
    else order = String(av).toLowerCase().localeCompare(String(bv).toLowerCase(), undefined, { numeric: true });
    return order !== 0 ? order * sign : byId(a, b);
  });
}

const isChoice = (questionType) => ['', 'MCQ'].includes(String(questionType || '').trim().toUpperCase());

// The answer as it is stored: trimmed, and in capitals for a multiple-choice question.
export function normaliseAnswer(questionType, answer) {
  const text = String(answer ?? '').trim();
  return isChoice(questionType) ? text.toUpperCase() : text;
}

// What is wrong with a (normalised) answer for this kind of question; '' when
// it can be saved. An empty answer is "no answer yet".
export function answerProblem(questionType, answerType, answer) {
  if (answer === '') return '';
  if (isChoice(questionType)) {
    if (/MULTI/i.test(String(answerType || ''))) {
      const letters = answer.replace(/,/g, '').split('');
      const sorted = [...new Set(letters)].sort();
      const ok = /^[A-D](,?[A-D]){0,3}$/.test(answer) && letters.join('') === sorted.join('');
      return ok ? '' : 'The answer must list the correct options from A to D, each once and in order (for example AC).';
    }
    return ['A', 'B', 'C', 'D'].includes(answer) ? '' : 'The answer must be one of the options A, B, C or D.';
  }
  return answer.length <= 20 && /^-?\d+(\.\d+)?$/.test(answer) ? '' : 'The answer must be a number (for example 12 or -0.5).';
}

// Whether the question takes one of the options A to D as its answer.
export function takesOneOption(questionType, answerType) {
  return isChoice(questionType) && !/MULTI/i.test(String(answerType || ''));
}

// { field: message } for everything that stops the edit form from saving.
// `form`: { level, chapterCode, pyqType, pyqYear, averageTime, answer, solutionPath };
// `question`: what read-single returned ({ subject, questionType, answerType, verified }).
export function detailProblems(form, question = {}, thisYear = new Date().getFullYear()) {
  const problems = {};

  if (!LEVEL_RANK[form.level]) problems.level = 'Choose the level of the question.';

  if (!form.chapterCode) problems.chapter = 'Choose the chapter of the question.';
  else if (question.subject && subjectOfChapterCode(form.chapterCode) !== question.subject) {
    problems.chapter = `Choose a chapter of ${question.subject}, the subject of this question.`;
  }

  const answer = normaliseAnswer(question.questionType, form.answer);
  const wrongAnswer = answerProblem(question.questionType, question.answerType, answer);
  if (wrongAnswer) problems.answer = wrongAnswer;
  else if (question.verified && answer === '') problems.answer = 'A verified question needs its answer.';

  if (form.pyqType && !PYQ_TYPES.includes(form.pyqType)) problems.pyqType = 'Choose the exam from the list.';

  const yearText = String(form.pyqYear ?? '').trim();
  if (yearText !== '') {
    const year = Number(yearText);
    if (!/^\d{4}$/.test(yearText) || year < EARLIEST_PYQ_YEAR || year > thisYear) {
      problems.pyqYear = `The year must be between ${EARLIEST_PYQ_YEAR} and ${thisYear}.`;
    } else if (!form.pyqType) {
      problems.pyqYear = 'Choose the exam this year belongs to, or clear the year.';
    }
  }

  const timeText = String(form.averageTime ?? '').trim();
  if (timeText !== '' && (!/^\d+$/.test(timeText) || Number(timeText) > MAX_AVERAGE_TIME)) {
    problems.averageTime = `The average time must be a whole number of seconds, up to ${MAX_AVERAGE_TIME}.`;
  }

  const path = String(form.solutionPath ?? '').trim();
  if (path.length > 240) problems.solutionPath = 'The solution file path can be at most 240 characters.';
  // eslint-disable-next-line no-control-regex
  else if (/[^\x00-\x7F]/.test(path)) problems.solutionPath = 'The solution file path can only contain plain English letters, digits and symbols.';

  return problems;
}
