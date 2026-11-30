import React, { useEffect, useMemo, useState } from 'react';
import * as client from '../../lib/admissionsApi';
import { SCREENING_TYPES } from '../../lib/admissionsApi';
import { apiError } from '../../lib/api';
import { confirmDialog } from '../DialogHost';
import Icon from '../Icon';
import Select from '../Select';
import { Drawer } from './AdmissionModals';

/**
 * Per-course admission setup: switch the workflow on or off, pick the
 * screening type and how long an invite stays valid. A course with the
 * workflow on is invite-only.
 */
export default function AdmissionSetupDrawer({ onClose, onSaved, onToast }) {
  const [courses, setCourses] = useState(null);
  const [drafts, setDrafts] = useState({});
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [savingId, setSavingId] = useState(null);

  useEffect(() => {
    let cancelled = false;
    client.listCatalogCourses()
      .then((rows) => { if (!cancelled) setCourses(rows); })
      .catch((err) => { if (!cancelled) setError(apiError(err, 'Could not load the courses.').message); });
    return () => { cancelled = true; };
  }, []);

  const visible = useMemo(() => {
    const query = search.trim().toLowerCase();
    const rows = (courses || []).filter((c) => !query || `${c.code} ${c.title}`.toLowerCase().includes(query));
    // Courses already on the workflow first.
    return [...rows].sort((a, b) => Number(b.admissionFlow) - Number(a.admissionFlow));
  }, [courses, search]);

  const draftOf = (course) => drafts[course.id] || course;
  const setDraft = (course, patch) => setDrafts((cur) => ({ ...cur, [course.id]: { ...draftOf(course), ...patch } }));
  const isDirty = (course) => {
    const d = drafts[course.id];
    return Boolean(d) && (d.admissionFlow !== course.admissionFlow || d.screeningType !== course.screeningType || Number(d.inviteValidDays) !== course.inviteValidDays);
  };

  async function save(course) {
    const draft = draftOf(course);
    const days = Number(draft.inviteValidDays);
    if (!Number.isInteger(days) || days < 1 || days > 90) {
      onToast('error', 'Not saved', 'An invite can be valid for 1 to 90 days.');
      return;
    }
    if (draft.admissionFlow && !course.admissionFlow) {
      const ok = await confirmDialog({
        title: 'Switch On Admission Flow',
        message: `${course.title} becomes "Join Upon Invite Only": nobody can buy it directly any more, only students you invite from its Shortlist Pool.`,
        confirmLabel: 'Switch On',
      });
      if (!ok) return;
    }
    if (!draft.admissionFlow && course.admissionFlow) {
      const ok = await confirmDialog({
        title: 'Switch Off Admission Flow',
        message: `${course.title} goes back to direct purchase and its pools are hidden. Invites already sent stop working. Students in its pools are kept and return if you switch it on again.`,
        confirmLabel: 'Switch Off',
        danger: true,
      });
      if (!ok) return;
    }

    setSavingId(course.id);
    try {
      const saved = await client.saveCourse(course.id, { admissionFlow: draft.admissionFlow, screeningType: draft.screeningType, inviteValidDays: days });
      setCourses((cur) => cur.map((c) => (c.id === course.id ? { ...c, ...saved } : c)));
      setDrafts((cur) => { const next = { ...cur }; delete next[course.id]; return next; });
      onToast('success', 'Saved', `${course.title}: admission flow ${saved.admissionFlow ? 'on' : 'off'}.`);
      onSaved();
    } catch (err) {
      onToast('error', 'Not saved', apiError(err, 'Could not save the course setup.').message);
    } finally {
      setSavingId(null);
    }
  }

  return (
    <Drawer title="Admission Flow Setup" icon="ti-settings" wide busy={savingId !== null} onClose={onClose}>
      <p className="field-static-label adm-dialog-lead">
        A course with Admission Flow <strong>on</strong> gets the three pools and is <strong>Join Upon Invite Only</strong>: it cannot be bought without an invite. With it off the course is bought and enrolled as usual.
      </p>
      <div className="data-table-page adm-setup-search">
        <div className="search-wrapper">
          <Icon className={`ti ${search ? 'ti-close' : 'ti-search'}`} onClick={() => setSearch('')} />
          <input type="text" className="search-input" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search courses..." aria-label="Search courses" />
        </div>
      </div>

      {error && <p className="adm-notice" role="alert"><Icon className="ti ti-alert" /><span>{error}</span></p>}
      {!error && courses === null && <p className="field-hint">Loading…</p>}
      {courses && visible.length === 0 && <p className="field-hint">No courses found.</p>}

      <div className="adm-setup-list">
        {visible.map((course) => {
          const draft = draftOf(course);
          const saving = savingId === course.id;
          return (
            <div key={course.id} className={`adm-setup-row${draft.admissionFlow ? ' is-on' : ''}`}>
              <div className="adm-setup-course">
                <strong>{course.title}</strong>
                <span>{course.code}{course.active ? '' : ' · Inactive in catalog'}</span>
              </div>
              <label className="adm-switch">
                <input type="checkbox" checked={draft.admissionFlow} disabled={saving} onChange={(e) => setDraft(course, { admissionFlow: e.target.checked })} aria-label={`Admission flow for ${course.title}`} />
                <span>{draft.admissionFlow ? 'On' : 'Off'}</span>
              </label>
              <div className="field-cell">
                <div className="float-field float-always">
                  <Select className="float-control" aria-label={`Screening type for ${course.title}`} value={draft.screeningType} disabled={saving || !draft.admissionFlow} onChange={(e) => setDraft(course, { screeningType: e.target.value })}>
                    {SCREENING_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                  </Select>
                  <span className="float-label">Screening</span>
                </div>
              </div>
              <label className="field-cell">
                <div className="float-field float-always">
                  <input type="number" className="float-control" min={1} max={90} value={draft.inviteValidDays} disabled={saving || !draft.admissionFlow} onChange={(e) => setDraft(course, { inviteValidDays: e.target.value })} aria-label={`Invite validity in days for ${course.title}`} />
                  <span className="float-label">Invite Valid (Days)</span>
                </div>
              </label>
              <button type="button" className="legacy-btn legacy-btn-primary" disabled={saving || !isDirty(course)} onClick={() => save(course)}>
                <Icon className="ti ti-check" /> {saving ? 'Saving…' : 'Save'}
              </button>
            </div>
          );
        })}
      </div>
    </Drawer>
  );
}
