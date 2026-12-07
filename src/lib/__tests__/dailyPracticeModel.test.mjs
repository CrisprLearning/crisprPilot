// Run with: npm run test:web   (node --test, no extra dependencies)
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  IMPORT_COLUMNS,
  accuracy,
  importTemplateCsv,
  moveWithinDifficulty,
  parseCsv,
  parseImport,
  questionDraft,
  questionPayload,
  questionProblems,
} from '../dailyPracticeModel.js';

const good = () => questionDraft({
  difficulty: 'MEDIUM',
  text: 'Solve $x + 1 = 2$',
  options: [{ key: 'A', text: '0' }, { key: 'B', text: '1' }, { key: 'C', text: '2' }, { key: 'D', text: '3' }],
  answer: 'B',
});

test('a complete question has no problems', () => {
  assert.deepEqual(questionProblems(good()), {});
});

test('a question needs text or a picture, every option and a marked answer', () => {
  const draft = { ...good(), text: ' ', answer: '' };
  draft.options[2] = { key: 'C', text: '', imageUrl: '' };
  const found = questionProblems(draft);
  assert.deepEqual(Object.keys(found).sort(), ['answer', 'optionC', 'text']);
});

test('a picture question may leave its options bare', () => {
  const draft = questionDraft({ difficulty: 'HARD', imageUrl: 'https://files.test/q.png', answer: 'C' });
  assert.deepEqual(questionProblems(draft), {});
  assert.equal(questionProblems({ ...draft, imageUrl: 'q.png' }).imageUrl, 'Enter a full link starting with https://');
});

test('the payload always lists A to D and sends blanks as null', () => {
  const payload = questionPayload({ ...good(), solution: '  ' });
  assert.deepEqual(payload.options.map((o) => o.key), ['A', 'B', 'C', 'D']);
  assert.equal(payload.options[0].imageUrl, null);
  assert.equal(payload.solution, null);
  assert.equal(payload.imageUrl, null);
});

test('CSV cells may hold commas, quotes and line breaks', () => {
  assert.deepEqual(parseCsv('a,"b,1","say ""hi"""\r\n\r\n"two\nlines",,x\n'), [
    ['a', 'b,1', 'say "hi"'],
    ['two\nlines', '', 'x'],
  ]);
});

test('the template imports cleanly', () => {
  const csv = importTemplateCsv();
  assert.equal(parseCsv(csv)[0].join(','), IMPORT_COLUMNS.join(','));
  const { questions, problems, error } = parseImport(csv);
  assert.equal(error, null);
  assert.deepEqual(problems, []);
  assert.equal(questions.length, 2);
  assert.equal(questions[0].answer, 'D');
  assert.equal(questions[0].options[3].text, '$18$');
  assert.equal(questions[1].imageUrl, 'https://example.com/question.png');
});

test('an import names the questions that cannot be saved', () => {
  const csv = 'Question,A,B,C,D,Answer,Level\nFirst,1,2,3,4,b,easy\nSecond,1,2,,4,A,hard\nThird,1,2,3,4,E,medium\n';
  const { questions, problems, error } = parseImport(csv);
  assert.equal(error, null);
  assert.equal(questions.length, 3);
  assert.equal(questions[0].answer, 'B');
  assert.equal(questions[0].difficulty, 'EASY');
  assert.deepEqual(problems, [
    { row: 2, message: 'Enter option C.' },
    { row: 3, message: 'Mark the correct option.' },
  ]);
});

test('an import reads a JSON list in the API shape', () => {
  const json = JSON.stringify([{ difficulty: 'HARD', text: 'Q', options: [
    { key: 'a', text: '1' }, { key: 'B', text: '2' }, { key: 'C', text: '3' }, { key: 'D', text: '4' },
  ], answer: 'a' }]);
  const { questions, problems } = parseImport(json);
  assert.deepEqual(problems, []);
  assert.equal(questions[0].options[0].text, '1');
  assert.equal(questions[0].answer, 'A');
});

test('a file that is not an import is refused', () => {
  assert.match(parseImport('').error, /empty/);
  assert.match(parseImport('name,age\nx,1').error, /first row/);
  assert.match(parseImport('[oops').error, /JSON/);
  const many = `text,answer\n${'q,A\n'.repeat(301)}`;
  assert.match(parseImport(many).error, /up to 300/);
});

test('a question moves only among those of its difficulty', () => {
  const questions = [
    { id: 1, difficulty: 'EASY' }, { id: 2, difficulty: 'EASY' }, { id: 3, difficulty: 'HARD' },
  ];
  assert.deepEqual(moveWithinDifficulty(questions, 2, -1), [2, 1, 3]);
  assert.equal(moveWithinDifficulty(questions, 2, 1), null);
  assert.equal(moveWithinDifficulty(questions, 1, -1), null);
});

test('accuracy is a whole percentage, or null before anyone answers', () => {
  assert.equal(accuracy({ attempted: 3, correct: 2 }), 67);
  assert.equal(accuracy({ attempted: 0, correct: 0 }), null);
});
