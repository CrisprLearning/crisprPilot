import React, { useState } from 'react';
import Avatar from '../Avatar';
import Icon from '../Icon';
import StudentParentLinks, { Modal } from '../StudentParentLinks';
import { confirmDialog } from '../DialogHost';
import { apiErrorMessage } from '../../lib/api';
import { instituteLocale } from '../../lib/localisation';
import { forgetPhoto } from '../../lib/photoCache';
import { PERMS } from '../../lib/permissions';
import { removeStudentPhoto } from '../../lib/studentViewApi';
import { usePermission } from '../../lib/userStore';
import './StudentProfileTab.css';

// The Profile tab of a student's page, laid out as the student sees it in the
// candidate portal (candidatePortal: src/pages/ProfilePage.jsx, About): the photo
// card on the left; on the right their own words as a quote, then their details
// in soft tiles. Parent accounts and the staff-only fields are ours.

function Details({ icon, title, items }) {
  return (
    <section className="spt-section">
      <h4><Icon className={`ti ${icon}`} /> {title}</h4>
      <dl className="spt-dl">
        {items.map(({ label, value, wide }) => (
          <div key={label} className={wide ? 'is-wide' : undefined}><dt>{label}</dt><dd>{value || <span className="spt-none">—</span>}</dd></div>
        ))}
      </dl>
    </section>
  );
}

// "23-10-2007" (as students type it) or "2007-10-23" as "23 Oct 2007"; anything else as it is.
function birthday(value) {
  const text = String(value || '').trim();
  const dmy = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(text);
  const ymd = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(text);
  const [y, m, d] = dmy ? [dmy[3], dmy[2], dmy[1]] : ymd ? ymd.slice(1) : [];
  if (!y || m < 1 || m > 12 || d < 1 || d > 31) return text;
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(instituteLocale(), { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' });
}

// Takes down a photo that should not be there. The student is not told, and can upload another.
function RemovePhoto({ candidate, notify, onRemoved }) {
  const { can } = usePermission();
  const [removing, setRemoving] = useState(false);
  if (!candidate.photo || !can(PERMS.STUDENTS_VIEW)) return null;

  const remove = async () => {
    const ok = await confirmDialog({
      title: 'Remove Photo',
      message: `Remove ${candidate.name}'s profile photo? It is taken down everywhere it appears and cannot be restored. ${candidate.name} can still upload another in the app.`,
      confirmLabel: 'Remove photo',
      danger: true,
    });
    if (!ok) return;
    setRemoving(true);
    try {
      await removeStudentPhoto(candidate.id);
      forgetPhoto(candidate.photo);
      onRemoved?.();
      notify?.('success', 'Photo Removed', `${candidate.name}'s profile photo has been removed.`);
    } catch (err) {
      notify?.('error', 'Photo Not Removed', apiErrorMessage(err, 'Could not remove the photo. Please try again.'));
    } finally {
      setRemoving(false);
    }
  };

  return (
    <button type="button" className="spt-photo-btn is-danger" onClick={remove} disabled={removing}>
      <Icon className={removing ? 'fa fa-spinner fa-spin' : 'ti ti-trash'} /> {removing ? 'Removing…' : 'Remove photo'}
    </button>
  );
}

// The passport-style photo an offline student uploads for their ID card
// (candidate portal, Profile > Student Photo). A new upload can keep the same
// address, so it is always asked for afresh instead of from the photo cache.
function IdPhoto({ url, name, expected }) {
  const [src, setSrc] = useState(''); // set while the popup is open
  const [failed, setFailed] = useState(false);
  if (!url) return expected ? <p className="spt-id-none">No ID photo uploaded</p> : null;

  const open = () => {
    setFailed(false);
    setSrc(`${url}${url.includes('?') ? '&' : '?'}t=${Date.now()}`);
  };
  const close = () => setSrc('');
  return (
    <>
      <button type="button" className="spt-photo-btn" onClick={open} aria-haspopup="dialog">
        <Icon className="ti ti-id-badge" /> View ID Photo
      </button>
      {src ? (
        <Modal label={`ID photo of ${name}`} onClose={close}>
          <div className="legacy-modal-header">
            <h3><Icon className="ti ti-id-badge" /> ID Photo - {name}</h3>
            <button type="button" className="legacy-modal-close" onClick={close} aria-label="Close" autoFocus><Icon className="ti ti-close" /></button>
          </div>
          <div className="legacy-modal-body spt-id-body">
            {failed ? <p>The ID photo could not be loaded.</p> : <img src={src} alt={`ID card photo of ${name}`} onError={() => setFailed(true)} />}
          </div>
        </Modal>
      ) : null}
    </>
  );
}

export default function StudentProfileTab({ candidate, profile, about, joinedOn, notify, onPhotoRemoved }) {
  const year = Number(profile.yearOfPassing) > 0 ? profile.yearOfPassing : '';
  const words = String(about || '').trim();
  return (
    <div className="spt">
      <aside className="spt-card spt-side">
        <Avatar src={candidate.photo} name={candidate.name} className="spt-photo" />
        <div className="spt-photo-actions">
          <IdPhoto key={candidate.id} url={candidate.idPhoto} name={candidate.name} expected={candidate.isOffline} />
          <RemovePhoto candidate={candidate} notify={notify} onRemoved={onPhotoRemoved} />
        </div>
        <div className="spt-name">{candidate.name}</div>
        {profile.aspiration ? <span className="spt-pill">{profile.aspiration}</span> : null}
        {joinedOn ? <p className="spt-joined">Joined on {joinedOn}</p> : null}
        <div className="spt-parents">
          <h4>Parent Accounts</h4>
          <StudentParentLinks key={candidate.id} candidateId={candidate.id} studentName={candidate.name} parents={profile.parents} notify={notify} />
        </div>
      </aside>

      <div className="spt-card">
        <h2 className="spt-title">About {candidate.name}</h2>
        {words ? (
          <figure className="spt-quote">
            <span className="spt-quote-mark" aria-hidden="true">&ldquo;</span>
            <blockquote>{words}</blockquote>
            <figcaption><strong>{candidate.name}</strong>{profile.aspiration ? <small>{profile.aspiration}</small> : null}</figcaption>
          </figure>
        ) : null}
        <Details icon="ti-user" title="Personal Information" items={[
          { label: 'Full Name', value: candidate.name },
          { label: 'Birthday', value: birthday(profile.dob) },
          { label: 'Gender', value: profile.gender },
          { label: 'Place', value: profile.place },
          { label: "Father's Name", value: profile.fatherName },
          { label: "Mother's Name", value: profile.motherName },
        ]} />
        <Details icon="ti-mortar-board" title="Educational Information" items={[
          { label: 'Aspiration', value: profile.aspiration },
          { label: 'Class of Study', value: profile.classOfStudy },
          { label: 'School / College', value: profile.lastInstitution },
          { label: 'Board & Year of Passing Class 12', value: [profile.board, year].filter(Boolean).join(' / ') },
        ]} />
        <Details icon="ti-email" title="Communication Details" items={[
          { label: 'Registered Number', value: candidate.phone },
          { label: 'Phone', value: candidate.altPhone },
          { label: 'Email', value: candidate.email, wide: !profile.address },
          ...(profile.address ? [{ label: 'Address', value: profile.address }] : []),
        ]} />
      </div>
    </div>
  );
}
