import { api } from './api';

// Video hosting client (crispr-api VideoLibrary module, /api/admin/video-hosting):
// the configured Bunny Stream library behind the Bunny Admin page. The API
// proxies Bunny so the Stream key stays on the server. Reading needs
// videoHosting.view, changing videoHosting.edit, deleting videoHosting.delete.
//
// Successes are { data, meta? }; refusals follow the house error contract:
//   503 video_host_not_configured   the server has no Stream key / library id
//   502 video_host_credentials      Bunny does not accept the server's library id and key
//   502 video_host_error            Bunny failed or could not be reached
//   404 not_found                   the video or folder does not exist
//   409 collection_not_empty        deleting a folder that still holds videos
//   409 collection_name_taken       creating or renaming a folder to a name another folder has
//
// A collection (the page calls it a folder): { id, name, videoCount, sizeBytes }
// A video: { id, title, collectionId (null when in no folder), durationSeconds,
//   sizeBytes, uploadedAt (ISO, UTC), status, encodeProgress (0–100), width,
//   height, views, thumbnailUrl ('' until the video is encoded) }
// To play one, use components/VideoPreview with sourceKey = the video's id.
// status: created | uploaded | processing | transcoding | finished | error | upload_failed

const BASE = '/admin/video-hosting';

export const VIDEO_ORDERS = [
  { value: 'date', label: 'Date' },
  { value: 'title', label: 'Title' },
  { value: 'size', label: 'Size' },
  { value: 'duration', label: 'Duration' },
];

// GET /summary → { videos, collections, storageBytes, durationSeconds, complete }
// Counted from every video in the library; the server keeps it for five minutes.
export async function getHostingSummary(config = {}) {
  const { data } = await api.get(`${BASE}/summary`, config);
  return data?.data || null;
}

// GET /collections?page=&perPage=(10–1000)&search= → { items, total }
export async function listCollections({ page = 1, perPage = 1000, search = '' } = {}, config = {}) {
  const params = { page, perPage };
  if (search) params.search = search;
  const { data } = await api.get(`${BASE}/collections`, { ...config, params });
  return { items: Array.isArray(data?.data) ? data.data : [], total: Number(data?.meta?.total) || 0 };
}

// Every collection, however many pages that is.
export async function listAllCollections(config = {}) {
  const all = [];
  for (let page = 1; ; page += 1) {
    const { items, total } = await listCollections({ page, perPage: 1000 }, config);
    all.push(...items);
    if (items.length === 0 || all.length >= total) return all;
  }
}

// POST /collections { name } → the collection. A name another folder already
// has (whatever its case) is refused: 409 collection_name_taken.
export async function createCollection(name) {
  const { data } = await api.post(`${BASE}/collections`, { name });
  return data?.data;
}

// PUT /collections/{id} { name } → the collection (409 collection_name_taken as above)
export async function renameCollection(id, name) {
  const { data } = await api.put(`${BASE}/collections/${id}`, { name });
  return data?.data;
}

// DELETE /collections/{id} — only an empty one (409 collection_not_empty otherwise)
export async function deleteCollection(id) {
  await api.delete(`${BASE}/collections/${id}`);
}

// GET /videos?page=&perPage=(10–100)&search=&collection=&orderBy=date|title|size|duration
// search matches part of the title. → { items, total, lastPage }
export async function listHostedVideos({ page = 1, perPage = 12, search = '', collection = '', orderBy = 'date' } = {}, config = {}) {
  const params = { page, perPage, orderBy };
  if (search) params.search = search;
  if (collection) params.collection = collection;
  const { data } = await api.get(`${BASE}/videos`, { ...config, params });
  return {
    items: Array.isArray(data?.data) ? data.data : [],
    total: Number(data?.meta?.total) || 0,
    lastPage: Number(data?.meta?.last_page) || 1,
  };
}

// PUT /videos/{id} { title?, collectionId? } → the video. Renames it and/or
// moves it to a folder; collectionId: null takes it out of every folder.
export async function updateHostedVideo(id, changes) {
  const { data } = await api.put(`${BASE}/videos/${id}`, changes);
  return data?.data;
}

// DELETE /videos/{id} — deletes the video and its file from the video host.
export async function deleteHostedVideo(id) {
  await api.delete(`${BASE}/videos/${id}`);
}

// ── Upload ───────────────────────────────────────────────────────────────────
//
// The file goes from the browser straight to Bunny, never through the API:
//   1. POST /uploads { title, collectionId? } creates the video and returns
//      { videoId, libraryId, endpoint, signature, expiresAt } — a signature
//      for that one video, good for a few hours. The Stream key stays on the
//      server.
//   2. The file is sent to `endpoint` with the resumable-upload protocol (TUS
//      1.0: one POST to create the upload, then PATCHes of the bytes),
//      carrying the signature in Bunny's four authorisation headers.
//   3. If the upload does not happen, DELETE /uploads/{videoId} removes the
//      empty video again.

const TUS_VERSION = '1.0.0';
const CHUNK_BYTES = 32 * 1024 * 1024;
const MAX_ATTEMPTS = 5;

export class UploadAbortedError extends Error {
  constructor() {
    super('Upload cancelled');
    this.name = 'UploadAbortedError';
  }
}

function base64Utf8(text) {
  let binary = '';
  new TextEncoder().encode(String(text)).forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary);
}

// One request to Bunny's upload endpoint. Resolves with { status, header(name) };
// rejects on a network failure or an abort.
function tusRequest(method, url, { headers, body, signal, onUploadProgress }) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(new UploadAbortedError()); return; }
    const xhr = new XMLHttpRequest();
    xhr.open(method, url, true);
    Object.entries(headers).forEach(([name, value]) => xhr.setRequestHeader(name, value));
    const onAbort = () => xhr.abort();
    signal?.addEventListener('abort', onAbort);
    const done = (settle, value) => { signal?.removeEventListener('abort', onAbort); settle(value); };
    if (onUploadProgress) xhr.upload.onprogress = (e) => onUploadProgress(e.loaded);
    xhr.onload = () => done(resolve, { status: xhr.status, header: (name) => xhr.getResponseHeader(name) });
    xhr.onerror = () => done(reject, new Error('The connection to the video host was lost.'));
    xhr.ontimeout = xhr.onerror;
    xhr.onabort = () => done(reject, new UploadAbortedError());
    xhr.send(body ?? null);
  });
}

const wait = (ms, signal) => new Promise((resolve, reject) => {
  const timer = setTimeout(resolve, ms);
  signal?.addEventListener('abort', () => { clearTimeout(timer); reject(new UploadAbortedError()); }, { once: true });
});

// Send `file` to Bunny with the authorisation POST /uploads returned.
// onProgress(bytesSent, totalBytes). A lost connection is retried from where
// the host says the upload got to.
async function sendToVideoHost(file, auth, { onProgress, signal } = {}) {
  const authHeaders = {
    'Tus-Resumable': TUS_VERSION,
    AuthorizationSignature: auth.signature,
    AuthorizationExpire: String(auth.expiresAt),
    VideoId: auth.videoId,
    LibraryId: String(auth.libraryId),
  };
  const metadata = [
    `filetype ${base64Utf8(file.type || 'video/mp4')}`,
    `title ${base64Utf8(auth.title)}`,
    ...(auth.collectionId ? [`collection ${base64Utf8(auth.collectionId)}`] : []),
  ].join(',');

  const created = await tusRequest('POST', auth.endpoint, {
    headers: { ...authHeaders, 'Upload-Length': String(file.size), 'Upload-Metadata': metadata },
    signal,
  });
  const location = created.header('Location');
  if (created.status !== 201 || !location) {
    throw new Error(`The video host did not accept the upload (HTTP ${created.status}).`);
  }
  const uploadUrl = new URL(location, auth.endpoint).toString();

  let offset = 0;
  let attempt = 0;
  onProgress?.(0, file.size);
  while (offset < file.size) {
    const start = offset;
    try {
      const sent = await tusRequest('PATCH', uploadUrl, {
        headers: { ...authHeaders, 'Upload-Offset': String(start), 'Content-Type': 'application/offset+octet-stream' },
        body: file.slice(start, Math.min(start + CHUNK_BYTES, file.size)),
        signal,
        onUploadProgress: (loaded) => onProgress?.(Math.min(start + loaded, file.size), file.size),
      });
      const next = Number(sent.header('Upload-Offset'));
      if (sent.status !== 204 || !Number.isFinite(next) || next <= start) {
        const error = new Error(`The video host stopped the upload (HTTP ${sent.status}).`);
        // A 4xx will not get better by trying again (409 = offset mismatch does).
        error.retry = sent.status >= 500 || sent.status === 409 || sent.status === 423;
        throw error;
      }
      offset = next;
      attempt = 0;
      onProgress?.(offset, file.size);
    } catch (err) {
      if (err instanceof UploadAbortedError || err.retry === false) throw err;
      attempt += 1;
      if (attempt >= MAX_ATTEMPTS) throw err;
      await wait(1000 * 2 ** (attempt - 1), signal);
      // Ask the host how much it has, and carry on from there.
      const head = await tusRequest('HEAD', uploadUrl, { headers: authHeaders, signal }).catch((e) => {
        if (e instanceof UploadAbortedError) throw e;
        return null;
      });
      const known = head && head.status >= 200 && head.status < 300 ? Number(head.header('Upload-Offset')) : NaN;
      if (Number.isFinite(known)) offset = known;
    }
  }
}

// POST /uploads { title, collectionId? } → the upload authorisation
export async function startVideoUpload({ title, collectionId = '' }) {
  const body = { title };
  if (collectionId) body.collectionId = collectionId;
  const { data } = await api.post(`${BASE}/uploads`, body);
  return data?.data;
}

// DELETE /uploads/{videoId} → whether the empty video was removed
export async function abandonVideoUpload(videoId) {
  const { data } = await api.delete(`${BASE}/uploads/${videoId}`);
  return !!data?.data?.deleted;
}

// Upload one file as a new video. Resolves with the new video's id. If the
// upload fails or is cancelled the empty video is removed again and the
// error is rethrown (an UploadAbortedError for a cancel).
export async function uploadVideo(file, { title, collectionId = '', onProgress, signal } = {}) {
  const auth = await startVideoUpload({ title: title || file.name, collectionId });
  try {
    await sendToVideoHost(file, auth, { onProgress, signal });
  } catch (err) {
    // Best effort: the upload's own error is the one worth showing.
    await abandonVideoUpload(auth.videoId).catch(() => {});
    throw err;
  }
  return auth.videoId;
}
