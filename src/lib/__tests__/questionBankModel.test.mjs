// Run with: npm run test:web   (node --test, no extra dependencies)
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  answerProblem,
  detailProblems,
  filterQuestions,
  normaliseAnswer,
  sortQuestions,
  subjectOfChapterCode,
} from '../questionBankModel.js';

const rows = [
  { id: 1, displayKey: 'k1', subject: 'Physics', chapter: 'Chapter 10: Waves', level: 'Hard', verified: true, challenged: false, hasSolution: true, pyqType: '' },
  { id: 2, displayKey: 'k2', subject: 'Biology', chapter: 'Chapter 2: Cells', level: 'Easy', verified: false, challenged: true, hasSolution: false, pyqType: 'IAT' },
  { id: 3, displayKey: 'k3', subject: 'Physics', chapter: 'Chapter 4: Motion', level: '', verified: true, challenged: false, hasSolution: true, pyqType: '' },
  { id: 4, displayKey: 'k4', subject: 'Chemistry', chapter: '', level: 'Medium', verified: true, challenged: true, hasSolution: true, pyqType: '' },
  { id: 5, displayKey: 'k5', subject: 'Chemistry', chapter: '', level: 'Easy', verified: true, challenged: false, hasSolution: true, pyqType: '' },
];
const ids = (list) => list.map((q) => q.id);

test('level sorts by difficulty, not by name, and unset levels come last either way', () => {
  assert.deepEqual(ids(sortQuestions(rows, 'level', 'asc')), [2, 5, 4, 1, 3]);
  assert.deepEqual(ids(sortQuestions(rows, 'level', 'desc')), [1, 4, 2, 5, 3]);
});

test('other columns sort by their value, numbers in chapter names included', () => {
  assert.deepEqual(ids(sortQuestions(rows, 'id', 'desc')), [5, 4, 3, 2, 1]);
  assert.deepEqual(ids(sortQuestions(rows, 'subject', 'asc')), [2, 4, 5, 1, 3]);
  // "Chapter 2", "Chapter 4", "Chapter 10": not "10" before "2".
  assert.deepEqual(ids(sortQuestions(rows, 'chapter', 'asc')).slice(-3), [2, 3, 1]);
  assert.equal(rows[0].id, 1, 'the list itself is left as it was');
});

test('a question leaves the Challenged list once its challenge is removed', () => {
  assert.deepEqual(ids(filterQuestions(rows, { status: 'CHALLENGED' })), [2, 4]);
  // What the page does after reset-challenge answers: patch the row.
  const patched = rows.map((q) => (q.id === 2 ? { ...q, challenged: false } : q));
  assert.deepEqual(ids(filterQuestions(patched, { status: 'CHALLENGED' })), [4]);
  assert.deepEqual(ids(filterQuestions(patched.map((q) => ({ ...q, challenged: false })), { status: 'CHALLENGED' })), []);
});

test('filters and search narrow the list', () => {
  assert.deepEqual(ids(filterQuestions(rows, { subject: 'Physics' })), [1, 3]);
  assert.deepEqual(ids(filterQuestions(rows, { status: 'UNVERIFIED' })), [2]);
  assert.deepEqual(ids(filterQuestions(rows, { status: 'NOSOLUTION' })), [2]);
  assert.deepEqual(ids(filterQuestions(rows, { status: 'PYQ' })), [2]);
  assert.deepEqual(ids(filterQuestions(rows, { search: ' waves ' })), [1]);
  assert.deepEqual(ids(filterQuestions(rows, { search: 'K4' })), [4]);
  assert.equal(filterQuestions(rows).length, 5);
});

test('an answer must be one the question can have', () => {
  assert.equal(normaliseAnswer('MCQ', ' c '), 'C');
  assert.equal(normaliseAnswer('NUMERICAL', ' 12 '), '12');
  assert.equal(answerProblem('MCQ', 'SINGLE_CORRECT', 'C'), '');
  assert.equal(answerProblem('MCQ', 'SINGLE_CORRECT', ''), '');
  assert.match(answerProblem('MCQ', 'SINGLE_CORRECT', 'ZZ'), /A, B, C or D/);
  assert.match(answerProblem('MCQ', 'SINGLE_CORRECT', '7'), /A, B, C or D/);
  assert.equal(answerProblem('MCQ', 'MULTI_CORRECT', 'AC'), '');
  assert.equal(answerProblem('MCQ', 'MULTI_CORRECT', 'A,C'), '');
  assert.match(answerProblem('MCQ', 'MULTI_CORRECT', 'CA'), /each once and in order/);
  assert.match(answerProblem('MCQ', 'MULTI_CORRECT', 'AA'), /each once and in order/);
  assert.equal(answerProblem('NUMERICAL', 'INTEGER', '-0.5'), '');
  assert.match(answerProblem('NUMERICAL', 'INTEGER', 'B'), /must be a number/);
});

const question = { subject: 'Physics', questionType: 'MCQ', answerType: 'SINGLE_CORRECT', verified: false };
const good = { level: 'Medium', chapterCode: '1P04', pyqType: 'IAT', pyqYear: '2022', averageTime: '120', answer: 'C', solutionPath: '' };

test('complete details can be saved', () => {
  assert.deepEqual(detailProblems(good, question, 2026), {});
  assert.deepEqual(detailProblems({ ...good, pyqType: '', pyqYear: '', averageTime: '', answer: '' }, question, 2026), {});
  assert.deepEqual(detailProblems({ ...good, pyqYear: '' }, question, 2026), {}, 'an exam without a year is fine');
});

test('level and chapter are required; the chapter must be of the question’s subject', () => {
  assert.deepEqual(Object.keys(detailProblems({ ...good, level: '', chapterCode: '' }, question, 2026)), ['level', 'chapter']);
  assert.equal(subjectOfChapterCode('2B07'), 'Biology');
  assert.match(detailProblems({ ...good, chapterCode: '1B01' }, question, 2026).chapter, /chapter of Physics/);
  assert.deepEqual(detailProblems({ ...good, chapterCode: '1B01' }, { ...question, subject: '' }, 2026), {}, 'a question with no subject takes any chapter');
});

test('answer, year, time and path are checked', () => {
  assert.match(detailProblems({ ...good, answer: 'ZZ' }, question, 2026).answer, /A, B, C or D/);
  assert.equal(detailProblems({ ...good, answer: '' }, { ...question, verified: true }, 2026).answer, 'A verified question needs its answer.');
  assert.equal(detailProblems({ ...good, pyqYear: '1800' }, question, 2026).pyqYear, 'The year must be between 1990 and 2026.');
  assert.equal(detailProblems({ ...good, pyqYear: '2027' }, question, 2026).pyqYear, 'The year must be between 1990 and 2026.');
  assert.equal(detailProblems({ ...good, pyqYear: '22' }, question, 2026).pyqYear, 'The year must be between 1990 and 2026.');
  assert.match(detailProblems({ ...good, pyqType: '' }, question, 2026).pyqYear, /Choose the exam/);
  assert.match(detailProblems({ ...good, pyqType: 'GATE' }, question, 2026).pyqType, /from the list/);
  assert.match(detailProblems({ ...good, averageTime: '99999' }, question, 2026).averageTime, /up to 9999/);
  assert.match(detailProblems({ ...good, solutionPath: 'solutions/∫.pdf' }, question, 2026).solutionPath, /plain English/);
});
