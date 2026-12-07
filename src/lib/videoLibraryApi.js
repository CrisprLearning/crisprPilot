import { api } from './api';

// Video library client (crispr-api VideoLibrary module,
// /api/admin/video-library, permission videos.edit; deleting needs
// videos.delete). The library holds the
// lecture videos course chapters point at. Successes are HTTP 200
// { status: "success", ... }; refusals follow the house error contract.
//
// A video row:
//   { videoId, videoDisplayKey, titleCode, titleName, durationInSeconds,
//     classificationLevel1 (the subject's number), subjectName,
//     classificationLevel2 (the chapter's number within the subject), chapterName,
//     instructorId, instructorName, status (1 = active),
//     sourceDirectory, sourceKey (the video host's library id and the
//     video's id in it), thumbnailUrl ('' when there is none to show),
//     createdBy, createdOn, lastUpdatedBy, lastUpdatedOn }
//
// subjectName and chapterName come from the syllabus; a number it has no
// name for reads "Subject 7" / "Chapter 12".
//
// The video host's own folders and files are a separate API: see
// bunnyStreamApi.js (the Bunny Admin page).

const BASE = '/admin/video-library';

// The thumbnail of each video the API has listed, by source key. The API
// builds the URL from the server's own video host settings.
const thumbnails = new Map();

// A listed video's thumbnail URL, by its source key ('' when not known).
export function videoThumbnailUrl(sourceKey) {
  return (sourceKey && thumbnails.get(String(sourceKey))) || '';
}

// GET /list-videos?page=&size=(1..100)&sortBy=title|duration|created&order=ASC|DESC
//       &searchKey=&subject=&chapterNumber=&instructorId=
// Only active videos. searchKey matches part of the title, or a video id.
// subject is classificationLevel1 and chapterNumber classificationLevel2.
// → { items, meta: { page, size, total, totalPages, sortBy, order } }
export async function listVideos({
  page = 1, size = 10, sortBy = 'title', order = 'ASC', searchKey = '', subject = '', chapterNumber = '', instructorId = '',
} = {}, config = {}) {
  const params = { page, size, sortBy, order };
  if (searchKey) params.searchKey = searchKey;
  if (subject !== '' && subject != null) params.subject = subject;
  if (chapterNumber !== '' && chapterNumber != null) params.chapterNumber = chapterNumber;
  if (instructorId !== '' && instructorId != null) params.instructorId = instructorId;
  const { data } = await api.get(`${BASE}/list-videos`, { ...config, params });
  const items = Array.isArray(data?.data) ? data.data : [];
  items.forEach((video) => {
    if (video?.sourceKey && video.thumbnailUrl) thumbnails.set(String(video.sourceKey), video.thumbnailUrl);
  });
  return {
    items,
    meta: data?.meta || { page, size, total: 0, totalPages: 0 },
  };
}

// GET /list-videos-metadata → what the list can be filtered by, from the
// active videos, and the names for the add and edit forms:
//   instructors     [{ id, name }]
//   subjects        [{ id, name }] the subjects in use
//   chapterNumbers  [{ subjectId, number, name, named }] the subject and
//                   chapter pairs in use (named: false when the syllabus has
//                   no name for it and name is "Chapter N")
//   classification  [{ id, name, chapters: [{ number, name }] }] every subject
//                   and chapter the syllabus names
//   videoHost       { libraryId } what a new video's source directory must be
//   summary         { totalVideos, totalInstructors, totalChapters,
//                     totalModules, totalDuration }
export async function getVideoFilters() {
  const { data } = await api.get(`${BASE}/list-videos-metadata`);
  const d = data?.data || {};
  return {
    instructors: Array.isArray(d.instructors) ? d.instructors : [],
    subjects: Array.isArray(d.subjects) ? d.subjects : [],
    chapterNumbers: Array.isArray(d.chapterNumbers) ? d.chapterNumbers : [],
    classification: Array.isArray(d.classification) ? d.classification : [],
    videoHost: d.videoHost || { libraryId: '' },
    summary: d.summary || null,
  };
}

// GET /playback?id= | ?displayKey= | ?sourceKey= → what a player needs for
// one video (permission: any of videos.view, videos.edit, courses.view,
// courses.edit, videoHosting.view):
//   { sourceKey, onHost, playable, status, encodeProgress, title,
//     durationSeconds, embedUrl, playbackUrl, thumbnailUrl, expiresAt }
// onHost is false when the video host does not hold the video (still HTTP
// 200). embedUrl is the host's player for an iframe and playbackUrl the HLS
// playlist; both are '' until the video is encoded (status "finished"), and
// are signed and expire at expiresAt when the server has a key.
// Use components/VideoPreview to show it.
export async function getVideoPlayback(query, config = {}) {
  const { data } = await api.get(`${BASE}/playback`, { ...config, params: query });
  return data?.data || null;
}

// GET /get-video-by-id?id= → the video row
export async function getVideoById(id) {
  const { data } = await api.get(`${BASE}/get-video-by-id`, { params: { id } });
  return data?.data;
}

// POST /add-video-content-bulk — body: up to 500 of
//   { titleName (≤ 80), titleCode, classificationLevel1, classificationLevel2,
//     sourceKey, sourceDirectory, instructorId, durationInSeconds? }
// (every number must be > 0). One bad video does not stop the rest. A video
// is refused when the video host does not hold it: sourceDirectory has to be
// the host's library id and sourceKey a video in it that has a file.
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
// (a new sourceKey or sourceDirectory is checked against the video host)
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
