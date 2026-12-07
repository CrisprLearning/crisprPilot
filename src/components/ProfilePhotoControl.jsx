import React, { useEffect, useRef, useState } from 'react';
import Avatar from './Avatar';
import Icon from './Icon';
import { confirmDialog } from './DialogHost';
import { squareAvatar } from '../lib/imageCompress';
import { apiErrorMessage } from '../lib/api';
import { useUser } from '../lib/userStore';

const ACCEPT = 'image/jpeg,image/png,image/webp';
const MAX_PICKED_BYTES = 15 * 1024 * 1024; // of the picture chosen, before it is cropped

/**
 * The signed-in user's profile photo in My Profile: shows the photo (or their
 * initials), and lets them choose a picture, see it cropped to a square
 * before saving, replace it and remove it.
 *
 * The picture is cropped to its middle and shrunk in the browser to a small
 * JPEG (256 px, at most 60 KB) before it is uploaded.
 *
 * `onBusy(true|false)` tells the dialog a save is in flight (it keeps itself
 * open meanwhile). What happened is said under the photo, inside the dialog,
 * where it can be seen (page toasts sit behind an open dialog).
 */
export default function ProfilePhotoControl({ onBusy }) {
  const { user, setPhoto, removePhoto } = useUser() || {};
  const inputRef = useRef(null);
  const [staged, setStaged] = useState(null); // { blob, previewUrl }: chosen, not saved yet
  const [busy, setBusy] = useState(''); // '', 'preparing', 'saving', 'removing'
  const [error, setError] = useState('');
  const [notice, setNotice] = useState(''); // what was just saved or removed

  const photoUrl = user?.photoUrl || null;

  // The preview is an object URL: release it when it is replaced or dropped.
  useEffect(() => () => { if (staged?.previewUrl) URL.revokeObjectURL(staged.previewUrl); }, [staged]);

  function setWorking(state) {
    setBusy(state);
    onBusy?.(state === 'saving' || state === 'removing');
  }

  async function onPick(event) {
    const file = event.target.files?.[0];
    event.target.value = ''; // choosing the same file again fires change again
    if (!file) return;
    setError('');
    setNotice('');
    if (!ACCEPT.split(',').includes(file.type)) {
      setError('Choose a JPEG, PNG or WebP image.');
      return;
    }
    if (file.size > MAX_PICKED_BYTES) {
      setError('That picture is too large. Choose one under 15 MB.');
      return;
    }
    setWorking('preparing');
    try {
      const { blob } = await squareAvatar(file);
      setStaged({ blob, previewUrl: URL.createObjectURL(blob) });
    } catch (err) {
      setError(err?.message || 'That file could not be read as an image.');
    } finally {
      setWorking('');
    }
  }

  async function save() {
    if (!staged || busy) return;
    setError('');
    setWorking('saving');
    try {
      await setPhoto(staged.blob);
      setStaged(null);
      setNotice(photoUrl ? 'Your profile photo has been replaced.' : 'Your profile photo has been saved.');
    } catch (err) {
      setError(apiErrorMessage(err, 'The photo could not be saved. Please try again.'));
    } finally {
      setWorking('');
    }
  }

  async function remove() {
    if (busy) return;
    const yes = await confirmDialog({
      title: 'Remove Profile Photo',
      message: 'Your photo will be removed and your initials shown instead. You can upload a photo again at any time.',
      confirmLabel: 'Remove Photo',
      danger: true,
    });
    if (!yes) return;
    setError('');
    setNotice('');
    setWorking('removing');
    try {
      await removePhoto();
      setNotice('Your profile photo has been removed.');
    } catch (err) {
      setError(apiErrorMessage(err, 'The photo could not be removed. Please try again.'));
    } finally {
      setWorking('');
    }
  }

  return (
    <div className="sb-profile-photo">
      <div className={`sb-profile-photo-frame${staged ? ' is-preview' : ''}`}>
        {staged ? (
          <img src={staged.previewUrl} alt="New profile photo preview" className="sb-profile-photo-img" />
        ) : (
          <Avatar
            cached
            src={photoUrl}
            name={user?.name}
            alt="Your profile photo"
            className="sb-profile-photo-img"
            placeholderClassName="sb-profile-photo-initials"
          />
        )}
      </div>

      <input
        ref={inputRef}
        type="file"
        accept={ACCEPT}
        className="sb-profile-photo-input"
        onChange={onPick}
        aria-label="Choose a profile photo"
        tabIndex={-1}
      />

      {staged ? (
        <>
          <div className="sb-profile-photo-note">Preview. Save to use this as your photo.</div>
          <div className="sb-profile-photo-actions">
            <button type="button" className="legacy-btn legacy-btn-success legacy-btn-small" onClick={save} disabled={Boolean(busy)}>
              {busy === 'saving' ? 'Saving...' : 'Save Photo'}
            </button>
            <button type="button" className="legacy-btn legacy-btn-default legacy-btn-small" onClick={() => inputRef.current?.click()} disabled={Boolean(busy)}>
              Choose Another
            </button>
            <button type="button" className="legacy-btn legacy-btn-default legacy-btn-small" onClick={() => { setStaged(null); setError(''); }} disabled={Boolean(busy)}>
              Cancel
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="sb-profile-photo-actions">
            <button type="button" className="legacy-btn legacy-btn-default legacy-btn-small" onClick={() => inputRef.current?.click()} disabled={Boolean(busy)}>
              <Icon className="fa fa-camera" /> {busy === 'preparing' ? 'Preparing...' : photoUrl ? 'Change Photo' : 'Upload Photo'}
            </button>
            {photoUrl && (
              <button type="button" className="legacy-btn legacy-btn-default legacy-btn-small sb-profile-photo-remove" onClick={remove} disabled={Boolean(busy)}>
                <Icon className="fa fa-trash-o" /> {busy === 'removing' ? 'Removing...' : 'Remove'}
              </button>
            )}
          </div>
          <div className="sb-profile-photo-note">JPEG, PNG or WebP. The middle of the picture is used, as a square.</div>
        </>
      )}

      {error && <div className="sb-profile-photo-error" role="alert">{error}</div>}
      {notice && !error && <div className="sb-profile-photo-saved" role="status"><Icon className="fa fa-check-circle" /> {notice}</div>}
    </div>
  );
}
