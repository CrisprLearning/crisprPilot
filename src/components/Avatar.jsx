import React, { useEffect, useState } from 'react';
import { getInitials } from '../lib/userStore';
import { useCachedAvatar } from '../lib/avatarCache';

/**
 * Renders a person's profile picture, falling back to their initials when there
 * is no photo OR when the image fails to load (broken/expired URL).
 *
 * Initials follow getInitials(): "Abhijith CS" -> "AC", "Navaneeth" -> "NA",
 * and "U" only when there is no name at all.
 *
 * `cached` is for the signed-in user's own photo, which the shell shows on
 * every page: the picture is kept in this browser (src/lib/avatarCache.js)
 * and painted from there, so it is fetched once per photo, not per page load.
 */
export default function Avatar({ cached = false, src, ...rest }) {
  return cached ? <CachedAvatar src={src} {...rest} /> : <PlainAvatar src={src} {...rest} />;
}

function CachedAvatar({ src, ...rest }) {
  return <PlainAvatar src={useCachedAvatar(src || null)} {...rest} />;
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
