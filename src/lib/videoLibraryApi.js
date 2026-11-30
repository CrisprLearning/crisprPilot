import { api } from './api';

// Video library client (crispr-api VideoLibrary module,
// /api/admin/video-library, permission videos.edit; deleting needs
// videos.delete). The library holds the
// lecture videos course chapters point at. Successes are HTTP 200
// { status: "success", ... }; refusals follow the house error contract.
//
// A video row:
//   { videoId, videoDisplayKey, titleCode, titleName, durationInSeconds,
//     classificationLevel1 (the "chapter" number),
//     classificationLevel2 (the "module" number),
//     instructorId, instructorName, status (1 = active),
//     sourceDirectory, sourceKey (where the file lives in the video host),
//     createdBy, createdOn, lastUpdatedBy, lastUpdatedOn }
//
// The video host's own folders and files are a separate API: see
// bunnyStreamApi.js (the Bunny Admin page).

const BASE = '/admin/video-library';

// The video host's CDN, when the build is configured with one. A video's
// thumbnail then lives at https://<host>/<sourceKey>/thumbnail.jpg.
const CDN_HOSTNAME = import.meta.env?.VITE_BUNNY_CDN_HOSTNAME || '';

export function videoThumbnailUrl(sourceKey) {
  return sourceKey && CDN_HOSTNAME ? `https://${CDN_HOSTNAME}/${sourceKey}/thumbnail.jpg` : '';
}

// GET /list-videos?page=&size=(1..100)&sortBy=title|duration|created&order=ASC|DESC
//       &searchKey=&chapter=&module=&instructorId=
// Only active videos. searchKey matches part of the title, or a video id.
// → { items, meta: { page, size, total, totalPages, sortBy, order } }
export async function listVideos({
  page = 1, size = 10, sortBy = 'title', order = 'ASC', searchKey = '', chapter = '', module = '', instructorId = '',
} = {}, config = {}) {
  const params = { page, size, sortBy, order };
  if (searchKey) params.searchKey = searchKey;
  if (chapter !== '' && chapter != null) params.chapter = chapter;
  if (module !== '' && module != null) params.module = module;
  if (instructorId !== '' && instructorId != null) params.instructorId = instructorId;
  const { data } = await api.get(`${BASE}/list-videos`, { ...config, params });
  return {
    items: Array.isArray(data?.data) ? data.data : [],
    meta: data?.meta || { page, size, total: 0, totalPages: 0 },
  };
}

// GET /list-videos-metadata → what the list can be filtered by, from the
// active videos: { instructors: [{ id, name }], chapters: [{ id, name }],
// modules: [{ id, name }], summary: { totalVideos, totalInstructors,
// totalChapters, totalModules, totalDuration } }
export async function getVideoFilters() {
  const { data } = await api.get(`${BASE}/list-videos-metadata`);
  const d = data?.data || {};
  return {
    instructors: Array.isArray(d.instructors) ? d.instructors : [],
    chapters: Array.isArray(d.chapters) ? d.chapters : [],
    modules: Array.isArray(d.modules) ? d.modules : [],
    summary: d.summary || null,
  };
}

// GET /get-video-by-id?id= → the video row
export async function getVideoById(id) {
  const { data } = await api.get(`${BASE}/get-video-by-id`, { params: { id } });
  return data?.data;
}

// POST /add-video-content-bulk — body: up to 500 of
//   { titleName (≤ 80), titleCode, classificationLevel1, classificationLevel2,
//     sourceKey, sourceDirectory, instructorId, durationInSeconds? }
// (every number must be > 0). One bad video does not stop the rest.
// → { meta: { total, processed, failed },
//     results: [{ index, status: "success"|"failed", videoId?, videoDisplayKey?, error? }] }
export async function addVideos(videos) {
  const { data } = await api.post(`${BASE}/add-video-content-bulk`, videos);
  return {
    meta: data?.meta || { total: videos.length, processed: 0, failed: videos.length },
    results: Array.isArray(data?.results) ? data.results : [],
  };
}

// POST /update-video-content?id= — body: only the fields to change, any of
//   titleName, titleCode, classificationLevel1, classificationLevel2,
//   instructorId, durationInSeconds, status, sourceKey, sourceDirectory
export async function updateVideo(id, changes) {
  const { data } = await api.post(`${BASE}/update-video-content`, changes, { params: { id } });
  return data;
}

// DELETE /delete-video-content?id= (permission videos.delete) — removes the
// video from the library. Its file in the video host is not touched. Refused
// with 409 video_in_use while a course chapter still plays it.
export async function deleteVideo(id) {
  const { data } = await api.delete(`${BASE}/delete-video-content`, { params: { id } });
  return data;
}
