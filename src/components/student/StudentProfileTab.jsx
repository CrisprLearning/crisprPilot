import React from 'react';
import Avatar from '../Avatar';
import Icon from '../Icon';
import StudentParentLinks from '../StudentParentLinks';
import { instituteLocale } from '../../lib/localisation';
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

export default function StudentProfileTab({ candidate, profile, about, joinedOn, notify }) {
  const year = Number(profile.yearOfPassing) > 0 ? profile.yearOfPassing : '';
  const words = String(about || '').trim();
  return (
    <div className="spt">
      <aside className="spt-card spt-side">
        <Avatar src={candidate.photo} name={candidate.name} className="spt-photo" />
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
