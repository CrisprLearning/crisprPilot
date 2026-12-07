// Run with: npm run test:web   (node --test, no extra dependencies)
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  chapterDraft,
  chapterProblems,
  draftsForBookChapters,
  formatDuration,
  moveRow,
  parseDuration,
  recallPayload,
  youtubeId,
} from '../audioRecallModel.js';

test('a YouTube link of any usual shape gives the video id', () => {
  for (const link of [
    'M7lc1UVf-VE',
    'https://youtu.be/M7lc1UVf-VE?si=abc',
    'https://www.youtube.com/watch?v=M7lc1UVf-VE&list=PL1',
    'https://m.youtube.com/watch?feature=share&v=M7lc1UVf-VE',
    'https://www.youtube.com/embed/M7lc1UVf-VE',
    'https://youtube.com/shorts/M7lc1UVf-VE',
    'https://www.youtube.com/live/M7lc1UVf-VE?t=5',
    'www.youtube.com/watch?v=M7lc1UVf-VE',
  ]) assert.equal(youtubeId(link), 'M7lc1UVf-VE', link);
});

test('other links are not videos', () => {
  for (const link of ['', 'short', 'https://example.com/watch?v=M7lc1UVf-VE', 'https://www.youtube.com/@Crisprlearning']) {
    assert.equal(youtubeId(link), null, link);
  }
});

test('a length is read as minutes:seconds, hours too, or plain seconds', () => {
  assert.equal(parseDuration('6:12'), 372);
  assert.equal(parseDuration('1:02:05'), 3725);
  assert.equal(parseDuration('372'), 372);
  assert.equal(parseDuration(''), null);
  assert.ok(Number.isNaN(parseDuration('6:75')));
  assert.ok(Number.isNaN(parseDuration('six')));
  assert.equal(formatDuration(372), '6:12');
  assert.equal(formatDuration(3725), '1:02:05');
  assert.equal(formatDuration(null), '');
});

test('a row needs a title and a link of its own kind', () => {
  const row = chapterDraft({ title: 'Atoms', sourceType: 'youtube', link: 'https://youtu.be/M7lc1UVf-VE' });
  assert.deepEqual(chapterProblems(row), {});
  assert.ok(chapterProblems({ ...row, title: ' ' }).title);
  assert.ok(chapterProblems({ ...row, link: 'https://vimeo.com/1' }).link);
  assert.ok(chapterProblems({ ...row, duration: '6:99' }).duration);

  const mp3 = { ...row, sourceType: 'mp3', link: 'https://cdn.test/a.mp3' };
  assert.deepEqual(chapterProblems(mp3), {});
  assert.ok(chapterProblems({ ...mp3, link: 'http://cdn.test/a.mp3' }).link);
  assert.ok(chapterProblems({ ...mp3, levelsUrl: 'cdn.test/a.json' }).levelsUrl);
});

test('filling from the book adds only the chapters without a row', () => {
  const book = [{ id: 'c1', title: 'One' }, { id: 'c2', title: 'Two' }, { id: 'c3', title: 'Three' }];
  const existing = [chapterDraft({ title: 'Two (audio)', ebookChapterId: 'c2' })];
  const added = draftsForBookChapters(book, existing);
  assert.deepEqual(added.map((r) => [r.ebookChapterId, r.title]), [['c1', 'One'], ['c3', 'Three']]);
});

test('the payload keeps ids, drops empty extras and a levels file on YouTube', () => {
  const rows = [
    { ...chapterDraft({ id: 'ar1-abc', title: ' Atoms ', sourceType: 'youtube', link: ' youtu.be/M7lc1UVf-VE ' }), levelsUrl: 'https://cdn.test/x.json' },
    { ...chapterDraft({ title: 'Bonds', sourceType: 'mp3', link: 'https://cdn.test/b.mp3', ebookChapterId: 'c2' }), duration: '6:12', levelsUrl: 'https://cdn.test/b.json' },
  ];
  assert.deepEqual(recallPayload({ title: ' IAT Chemistry Recall ', status: 1, rows }), {
    title: 'IAT Chemistry Recall',
    status: 1,
    chapters: [
      { id: 'ar1-abc', title: 'Atoms', sourceType: 'youtube', link: 'youtu.be/M7lc1UVf-VE' },
      { title: 'Bonds', sourceType: 'mp3', link: 'https://cdn.test/b.mp3', ebookChapterId: 'c2', durationSec: 372, levelsUrl: 'https://cdn.test/b.json' },
    ],
  });
});

test('rows move one place and stop at the ends', () => {
  const rows = ['a', 'b', 'c'];
  assert.deepEqual(moveRow(rows, 0, 1), ['b', 'a', 'c']);
  assert.deepEqual(moveRow(rows, 2, -1), ['a', 'c', 'b']);
  assert.equal(moveRow(rows, 0, -1), rows);
});
