import React, { useEffect, useState } from 'react';
import { useCachedPhoto } from '../lib/photoCache';

/**
 * An <img> for a person's photo, served from the copy this browser keeps for
 * up to 30 days (src/lib/photoCache.js). Use it instead of a plain <img>
 * wherever <Avatar> does not fit; other props go to the <img>.
 *
 * `fallback` is shown when there is no photo, while it is being read, and
 * when it cannot be loaded.
 */
export default function CachedPhoto({ src, alt = '', fallback = null, ...rest }) {
  const shown = useCachedPhoto(src || null);
  const [failed, setFailed] = useState(false);

  useEffect(() => { setFailed(false); }, [shown]);

  if (!shown || failed) return fallback;
  return <img src={shown} alt={alt} {...rest} onError={() => setFailed(true)} />;
}
