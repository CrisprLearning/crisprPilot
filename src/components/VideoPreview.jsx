import React, { useEffect, useState } from 'react';
import Icon from './Icon';
import { apiErrorMessage } from '../lib/api';
import { getVideoPlayback } from '../lib/videoLibraryApi';
import './VideoPreview.css';

// Plays one video from the video host, for staff to check it.
//
// Say which video with whichever of these the screen has:
//   videoId     the library row's id (a course part's `ref`)
//   displayKey  the library row's videoDisplayKey
//   sourceKey   the video's id in the video host (a library row's sourceKey,
//               or a Bunny Admin video's id)
//   reference   a course part's reference when the screen keeps only that:
//               a number is taken as videoId, anything else as displayKey
//
// The API (GET /admin/video-library/playback) answers with the player's URL,
// signed when the server has a key, so no host name or secret is in this
// build. The player is the video host's own, in an iframe.
//
// `fill` makes the preview fill a parent that already has a size (the parent
// must be positioned); otherwise it is a 16:9 box as wide as its parent.

const STATUS_TEXT = {
  created: 'This video has no file at the video host yet.',
  upload_failed: 'This video\'s upload to the video host failed.',
  uploaded: 'The video host is still processing this video.',
  processing: 'The video host is still processing this video.',
  transcoding: 'The video host is still encoding this video.',
  error: 'The video host could not encode this video.',
};

function target({ videoId, displayKey, sourceKey, reference }) {
  if (sourceKey) return { sourceKey: String(sourceKey) };
  if (videoId != null && videoId !== '') return { id: videoId };
  if (displayKey) return { displayKey: String(displayKey) };
  if (reference != null && reference !== '') {
    return /^\d+$/.test(String(reference)) ? { id: reference } : { displayKey: String(reference) };
  }
  return null;
}

export default function VideoPreview({ videoId, displayKey, sourceKey, reference, title = 'Video preview', fill = false, className = '' }) {
  const [state, setState] = useState({ phase: 'loading', playback: null, error: '' });
  const [attempt, setAttempt] = useState(0);
  const query = target({ videoId, displayKey, sourceKey, reference });
  const queryKey = query ? JSON.stringify(query) : '';

  useEffect(() => {
    if (!queryKey) {
      setState({ phase: 'missing', playback: null, error: '' });
      return undefined;
    }
    const controller = new AbortController();
    setState({ phase: 'loading', playback: null, error: '' });
    getVideoPlayback(JSON.parse(queryKey), { signal: controller.signal })
      .then((playback) => {
        if (controller.signal.aborted) return;
        if (!playback?.onHost) setState({ phase: 'missing', playback, error: '' });
        else if (!playback.playable || !playback.embedUrl) setState({ phase: 'not-ready', playback, error: '' });
        else setState({ phase: 'ready', playback, error: '' });
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setState({ phase: 'error', playback: null, error: apiErrorMessage(err, 'The video could not be loaded.') });
      });
    return () => controller.abort();
  }, [queryKey, attempt]);

  const { phase, playback, error } = state;
  const classes = `video-preview${fill ? ' video-preview-fill' : ''}${className ? ` ${className}` : ''}`;

  if (phase === 'ready') {
    return (
      <div className={classes}>
        <iframe
          key={playback.embedUrl}
          src={playback.embedUrl}
          title={title}
          loading="lazy"
          allow="accelerometer; gyroscope; autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
        />
      </div>
    );
  }

  return (
    <div className={classes}>
      <div className="video-preview-message" role={phase === 'error' ? 'alert' : 'status'}>
        {phase === 'loading' && <p>Loading video…</p>}
        {phase === 'missing' && (
          <>
            <Icon className="ti ti-video-clapper" />
            <p>This video is not on the video host</p>
          </>
        )}
        {phase === 'not-ready' && (
          <>
            <Icon className="ti ti-video-clapper" />
            <p>
              {STATUS_TEXT[playback.status] || 'This video is not ready to play yet.'}
              {['processing', 'transcoding'].includes(playback.status) && playback.encodeProgress > 0 ? ` (${playback.encodeProgress}%)` : ''}
            </p>
            <button type="button" className="video-preview-retry" onClick={() => setAttempt((n) => n + 1)}>Check again</button>
          </>
        )}
        {phase === 'error' && (
          <>
            <Icon className="ti ti-alert" />
            <p>{error}</p>
            <button type="button" className="video-preview-retry" onClick={() => setAttempt((n) => n + 1)}>Try again</button>
          </>
        )}
      </div>
    </div>
  );
}
