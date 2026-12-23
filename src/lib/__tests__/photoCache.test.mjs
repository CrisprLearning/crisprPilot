import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import {
  MAX_PHOTOS, PHOTO_MAX_AGE_MS, cachedPhotoUrl, cachedPhotoUrls, forgetPhoto, photoCopy, prunePhotos, readyPhotoUrl, storePhoto,
} from '../photoCache.js';

const DAY = 24 * 60 * 60 * 1000;
const realNow = Date.now;
let store;
let requests;
let reply;
let n = 0;

// A new address each time: the module remembers addresses for the page load.
const photo = () => `https://zone.b-cdn.net/mentors/${n += 1}.jpg`;
const jpeg = () => new Response(new Blob(['picture'], { type: 'image/jpeg' }), { headers: { 'content-type': 'image/jpeg' } });

beforeEach(() => {
  Date.now = realNow;
  store = new Map();
  requests = [];
  reply = jpeg;
  globalThis.caches = {
    open: async () => ({
      match: async (key) => store.get(key)?.clone(),
      put: async (key, response) => { store.set(key, response); },
      delete: async (key) => store.delete(key),
      keys: async () => [...store.keys()],
    }),
  };
  globalThis.fetch = async (url) => { requests.push(url); return reply(); };
});

test('a photo is downloaded once, then read from this browser', async () => {
  const url = photo();
  assert.equal(readyPhotoUrl(url), null);
  await photoCopy(url);
  await photoCopy(url);
  assert.match(await cachedPhotoUrl(url), /^blob:/);
  assert.match(readyPhotoUrl(url), /^blob:/);
  assert.equal(requests.length, 1);
});

test('the same photo shown many times at once is one download', async () => {
  const url = photo();
  const shown = await Promise.all(Array.from({ length: 20 }, () => cachedPhotoUrl(url)));
  assert.equal(new Set(shown).size, 1);
  assert.equal(requests.length, 1);
});

test('a copy lasts 30 days from its download, however often it is used', async () => {
  const url = photo();
  const start = realNow();
  await photoCopy(url);
  Date.now = () => start + 29 * DAY;
  await photoCopy(url);
  assert.equal(requests.length, 1);
  Date.now = () => start + PHOTO_MAX_AGE_MS + DAY;
  await photoCopy(url);
  assert.equal(requests.length, 2);
});

test('addresses off the CDN are left alone', async () => {
  for (const url of ['https://crisprlearning.com/a.jpg', 'https://zone.b-cdn.net.evil.test/a.jpg', 'data:image/png;base64,AA', 'blob:x', '/assets/a.png']) {
    assert.equal(await cachedPhotoUrl(url), url);
    assert.equal(readyPhotoUrl(url), url);
  }
  assert.equal(await cachedPhotoUrl(null), null);
  assert.equal(requests.length, 0);
});

test('a photo that cannot be downloaded falls back to its address and is not kept', async () => {
  const answers = [
    () => new Response('no', { status: 403 }),
    () => new Response('<html>', { headers: { 'content-type': 'text/html' } }),
    () => { throw new TypeError('Failed to fetch'); },
  ];
  for (const answer of answers) {
    reply = answer;
    const url = photo();
    assert.equal(await cachedPhotoUrl(url), url);
    requests = [];
    assert.equal(await cachedPhotoUrl(url), url);
    assert.equal(requests.length, 0, 'tried again in the same page load');
  }
  assert.equal(store.size, 0);
});

test('works without Cache Storage', async () => {
  delete globalThis.caches;
  const url = photo();
  assert.match(await cachedPhotoUrl(url), /^blob:/);
});

test('an uploaded picture is kept without a download, and a removed one is dropped', async () => {
  const url = photo();
  await storePhoto(url, new Blob(['new'], { type: 'image/jpeg' }));
  assert.match(await cachedPhotoUrl(url), /^blob:/);
  assert.equal(requests.length, 0);
  await forgetPhoto(url);
  assert.equal(readyPhotoUrl(url), null);
  assert.equal(store.size, 0);
});

test('photos not ready in time keep their own address', async () => {
  const quick = photo();
  await cachedPhotoUrl(quick);
  reply = () => new Promise(() => {});
  const slow = photo();
  const urls = await cachedPhotoUrls([quick, slow, '', '/a.png'], 20);
  assert.match(urls.get(quick), /^blob:/);
  assert.equal(urls.get(slow), slow);
  assert.equal(urls.get('/a.png'), '/a.png');
});

test('pruning drops expired copies and the oldest beyond the limit', async () => {
  const at = (savedAt) => new Response('x', { headers: { 'x-photo-saved-at': String(savedAt) } });
  const now = realNow();
  store.set('expired', at(now - 31 * DAY));
  for (let i = 0; i < MAX_PHOTOS + 3; i += 1) store.set(`p${i}`, at(now - i * 1000));
  await prunePhotos();
  assert.equal(store.size, MAX_PHOTOS);
  assert.ok(store.has('p0'));
  assert.ok(!store.has(`p${MAX_PHOTOS}`) && !store.has('expired'));
});
