import React, { useEffect, useState } from 'react';
import { getInitials } from '../lib/userStore';
import { useCachedAvatar } from '../lib/avatarCache';
import { useCachedPhoto } from '../lib/photoCache';

/**
 * Renders a person's profile picture, falling back to their initials when there
 * is no photo OR when the image fails to load (broken/expired URL).
 *
 * Initials follow getInitials(): "Abhijith CS" -> "AC", "Navaneeth" -> "NA",
 * and "U" only when there is no name at all.
 *
 * Photos are kept in this browser for up to 30 days (src/lib/photoCache.js),
 * so the CDN is asked for each one once, not on every page.
 *
 * `cached` is for the signed-in user's own photo, which the shell shows on
 * every page: it is also there for the very first paint (src/lib/avatarCache.js).
 */
export default function Avatar({ cached = false, src, ...rest }) {
  return cached ? <OwnAvatar src={src} {...rest} /> : <SharedAvatar src={src} {...rest} />;
}

function OwnAvatar({ src, ...rest }) {
  return <PlainAvatar src={useCachedAvatar(src || null)} {...rest} />;
}

function SharedAvatar({ src, ...rest }) {
  return <PlainAvatar src={useCachedPhoto(src || null)} {...rest} />;
}

function PlainAvatar({
  src,
  name,
  alt,
  className,
  style,
  placeholderClassName,
  placeholderStyle,
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => { setFailed(false); }, [src]);

  if (src && !failed) {
    return (
      <img
        src={src}
        alt={alt ?? name ?? ''}
        className={className}
        style={style}
        onError={() => setFailed(true)}
      />
    );
  }

  return (
    <div className={placeholderClassName ?? className} style={placeholderStyle}>
      {getInitials(name || '')}
    </div>
  );
}
