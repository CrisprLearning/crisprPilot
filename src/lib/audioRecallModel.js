// Audio Recall editor rules: what a chapter row needs before it can be
// saved, and how links and lengths are read. No React or network here, so
// `npm run test:web` covers it.

export const SOURCE_YOUTUBE = 'youtube';
export const SOURCE_MP3 = 'mp3';
export const MAX_TITLE_LENGTH = 200;
export const MAX_LINK_LENGTH = 512;
export const MAX_CHAPTERS = 300;
export const MAX_DURATION_SECONDS = 86400;

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

// The 11-character video id in a YouTube link (watch, youtu.be, embed,
// shorts or live) or in a bare id; null for anything else. Mirrors
// AudioRecallService::youtubeId in crispr-api, which has the last word.
export function youtubeId(link) {
  const text = String(link || '').trim();
  if (VIDEO_ID.test(text)) return text;
  let url;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/^(www\.|m\.|music\.)/, '');
  const path = url.pathname.replace(/^\/+|\/+$/g, '');
  let id = null;
  if (host === 'youtu.be') {
    [id] = path.split('/');
  } else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (path === 'watch') id = url.searchParams.get('v');
    else {
      const match = path.match(/^(embed|shorts|live|v)\/([^/]+)/);
      if (match) [, , id] = match;
    }
  }
  return id && VIDEO_ID.test(id) ? id : null;
}

export function isHttpsLink(value) {
  try {
    return new URL(String(value || '').trim()).protocol === 'https:';
  } catch {
    return false;
  }
}

// "6:12", "1:02:05" or "372" → seconds. '' → null (no length given).
// Anything else → NaN, so the caller can tell it apart from "left empty".
export function parseDuration(text) {
  const value = String(text ?? '').trim();
  if (value === '') return null;
  if (!/^\d+(:\d{1,2}){0,2}$/.test(value)) return NaN;
  const parts = value.split(':').map(Number);
  if (parts.length > 1 && parts.slice(1).some((n) => n > 59)) return NaN;
  return parts.reduce((total, n) => total * 60 + n, 0);
}

// Seconds → "6:12" or "1:02:05"; '' for none.
export function formatDuration(seconds) {
  const total = Math.floor(Number(seconds) || 0);
  if (total <= 0) return '';
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

let rowKey = 0;

// A row of the editor, from a saved chapter or blank.
export function chapterDraft(chapter = {}) {
  rowKey += 1;
  return {
    key: rowKey,
    id: chapter.id || '',
    title: chapter.title || '',
    ebookChapterId: chapter.ebookChapterId || '',
    sourceType: chapter.sourceType === SOURCE_MP3 ? SOURCE_MP3 : SOURCE_YOUTUBE,
    link: chapter.link || '',
    duration: formatDuration(chapter.durationSec),
    levelsUrl: chapter.levelsUrl || '',
  };
}

// One blank row per chapter of the book that has no row yet, in book order.
export function draftsForBookChapters(bookChapters, existing = []) {
  const taken = new Set(existing.map((row) => row.ebookChapterId).filter(Boolean));
  return (bookChapters || [])
    .filter((chapter) => !taken.has(chapter.id))
    .map((chapter) => chapterDraft({ title: chapter.title, ebookChapterId: chapter.id }));
}

// What is wrong with a row, as { field: message }; {} when it can be saved.
export function chapterProblems(row) {
  const found = {};
  if (!row.title.trim()) found.title = 'Give the chapter a title.';
  const link = row.link.trim();
  if (!link) {
    found.link = row.sourceType === SOURCE_YOUTUBE ? 'Paste the YouTube link.' : 'Paste the MP3 link.';
  } else if (row.sourceType === SOURCE_YOUTUBE) {
    if (!youtubeId(link)) found.link = 'That is not a YouTube video link.';
  } else if (!isHttpsLink(link)) {
    found.link = 'The MP3 link must start with https://';
  }
  const seconds = parseDuration(row.duration);
  if (Number.isNaN(seconds)) found.duration = 'Use minutes:seconds, like 6:12.';
  else if (seconds !== null && (seconds < 1 || seconds > MAX_DURATION_SECONDS)) found.duration = 'Up to 24 hours.';
  if (row.sourceType === SOURCE_MP3 && row.levelsUrl.trim() && !isHttpsLink(row.levelsUrl)) {
    found.levelsUrl = 'The levels file link must start with https://';
  }
  return found;
}

// The body PUT /admin/audio-recalls/{bookId} takes.
export function recallPayload({ title, status, rows }) {
  return {
    title: title.trim(),
    status,
    chapters: rows.map((row) => {
      const seconds = parseDuration(row.duration);
      const chapter = {
        title: row.title.trim(),
        sourceType: row.sourceType,
        link: row.link.trim(),
      };
      if (row.id) chapter.id = row.id;
      if (row.ebookChapterId) chapter.ebookChapterId = row.ebookChapterId;
      if (seconds) chapter.durationSec = seconds;
      if (row.sourceType === SOURCE_MP3 && row.levelsUrl.trim()) chapter.levelsUrl = row.levelsUrl.trim();
      return chapter;
    }),
  };
}

// Moves the row at `index` one place up (-1) or down (+1).
export function moveRow(rows, index, by) {
  const to = index + by;
  if (to < 0 || to >= rows.length) return rows;
  const next = rows.slice();
  [next[index], next[to]] = [next[to], next[index]];
  return next;
}
