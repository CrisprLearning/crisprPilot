import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import * as client from '../../lib/admissionsApi';
import { apiError } from '../../lib/api';
import SelectDropdown from '../SelectDropdown';
import Icon from '../Icon';
import { Field, Modal } from './AdmissionModals';
import '../../pages/AdmissionWorkflowPage.css';

/**
 * Leads -> a course's Interest Pool. Only courses with the admission workflow
 * on are offered. `onDone({ course, added, failed })` reports what the server
 * did; a lead already in one of the course's pools is skipped, not moved.
 */
export default function MoveToInterestModal({ leads, onClose, onDone, onError }) {
  const [courses, setCourses] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [courseId, setCourseId] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    client.listCourses()
      .then((rows) => {
        if (cancelled) return;
        setCourses(rows);
        if (rows.length === 1) setCourseId(rows[0].id);
      })
      .catch((err) => { if (!cancelled) setLoadError(apiError(err, 'Could not load the admission courses.').message); });
    return () => { cancelled = true; };
  }, []);

  const course = (courses || []).find((c) => c.id === courseId);
  const who = leads.length === 1 ? leads[0].name : `${leads.length} leads`;
  // Leads the page already knows are in this course's pools.
  const already = course ? leads.filter((lead) => (lead.admissions || []).some((a) => a.courseId === course.id)) : [];

  async function submit() {
    setBusy(true);
    try {
      const result = await client.addLeads(course.id, leads.map((lead) => lead.id), note.trim());
      onDone({ course, added: result.applications, failed: result.failed });
    } catch (err) {
      onError(apiError(err, 'Could not move to the Interest Pool.').message);
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Move to Interest Pool"
      icon="ti-direction-alt"
      busy={busy}
      onClose={onClose}
      footer={(
        <>
          <button type="button" className="legacy-btn legacy-btn-default" disabled={busy} onClick={onClose}>Cancel</button>
          <button type="button" className="legacy-btn legacy-btn-primary" disabled={busy || !course || already.length === leads.length} onClick={submit}>
            <Icon className="ti ti-direction-alt" /> {busy ? 'Moving…' : 'Move to Interest Pool'}
          </button>
        </>
      )}
    >
      <p className="field-static-label adm-dialog-lead">
        Add <strong>{who}</strong> to a course&apos;s Interest Pool. The lead stays in Leads with its status as it is.
      </p>
      {loadError && <p className="adm-notice" role="alert"><Icon className="ti ti-alert" /><span>{loadError}</span></p>}
      {courses && courses.length === 0 ? (
        <div className="adm-notice">
          <Icon className="ti ti-alert" />
          <span>No course has the admission workflow switched on. An admin can switch it on under <Link to="/admission-workflow">Admission Workflow</Link>, Course Setup.</span>
        </div>
      ) : (
        <>
          <div className="adm-move-course">
            <span className="field-static-label">Course <span className="req">*</span></span>
            <SelectDropdown
              buttonClassName="filter-dropdown-btn"
              value={courseId}
              onChange={(value) => setCourseId(value)}
              options={(courses || []).map((c) => ({ value: c.id, label: `${c.code} - ${c.title}`, meta: `${c.counts?.interest ?? 0} in Interest Pool` }))}
              placeholder={courses === null && !loadError ? 'Loading courses…' : 'Select a course'}
              ariaLabel="Course"
              disabled={busy || !courses}
            />
          </div>
          {already.length > 0 && (
            <div className="adm-notice" role="status">
              <Icon className="ti ti-alert" />
              <span>
                {already.length === leads.length
                  ? `${leads.length === 1 ? `${leads[0].name} is` : 'All of them are'} already in this course's admission pools.`
                  : `${already.length} of them ${already.length === 1 ? 'is' : 'are'} already in this course's pools and will be skipped: ${already.slice(0, 5).map((l) => l.name).join(', ')}${already.length > 5 ? '…' : ''}`}
              </span>
            </div>
          )}
          <div className="asset-form-grid">
            <Field full type="textarea" rows={2} label="Note (optional)" maxLength={500} value={note} disabled={busy} onChange={setNote} />
          </div>
        </>
      )}
    </Modal>
  );
}
