import React, { useMemo, useState } from 'react';
import Avatar from './Avatar';
import Icon from './Icon';
import { teacherKey } from '../lib/batchModel';
import { formatPhone, telHref } from '../lib/phone';

// Who is a class teacher of which active batch, one row per teacher (a batch
// with several class teachers appears under each), with the active batches
// nobody is tagged to listed underneath. `batches` holds active
// batches only; the Batch Management page does that filtering.
export default function ClassTeachersModal({ open, onClose, batches, isLoading, error, onRetry, canTag, onTagBatch }) {
  const [search, setSearch] = useState('');

  const teachers = useMemo(() => {
    const byTeacher = new Map();
    batches.forEach((batch) => {
      (batch.classTeachers || []).forEach((teacher) => {
        const key = teacherKey(teacher);
        if (!byTeacher.has(key)) byTeacher.set(key, { ...teacher, key, batches: [] });
        byTeacher.get(key).batches.push(batch);
      });
    });
    return [...byTeacher.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [batches]);

  const untagged = useMemo(() => batches.filter((batch) => (batch.classTeachers || []).length === 0), [batches]);

  const visibleTeachers = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return teachers;
    return teachers.filter((teacher) =>
      [teacher.name, formatPhone(teacher), teacher.email, ...teacher.batches.map((batch) => batch.batchName)]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(query)),
    );
  }, [teachers, search]);

  return (
    <div className={`legacy-modal-backdrop ${open ? 'active' : ''}`} onClick={onClose}>
      <div className="legacy-modal-dialog legacy-xl" role="dialog" aria-modal="true" aria-label="Class Teachers" onClick={(event) => event.stopPropagation()}>
        <div className="legacy-modal-header">
          <h3>Class Teachers</h3>
          <button type="button" className="legacy-modal-close" aria-label="Close" onClick={onClose}>
            <Icon className="ti ti-close" />
          </button>
        </div>
        <div className="legacy-modal-body">
          {isLoading && <div className="batch-empty-panel">Loading class teachers…</div>}

          {!isLoading && error && (
            <div className="batch-empty-panel">
              <p>{error}</p>
              <button type="button" className="legacy-btn legacy-btn-default" onClick={onRetry}>Retry</button>
            </div>
          )}

          {!isLoading && !error && (
            <>
              <div className="batch-modal-summary">
                <div className="batch-modal-title">
                  {teachers.length} class teacher{teachers.length === 1 ? '' : 's'} across {batches.length} active batch{batches.length === 1 ? '' : 'es'}
                </div>
                <div className="batch-modal-subtitle">
                  Only batches running today are listed. Frozen, upcoming and concluded batches are left out.
                </div>
              </div>

              {teachers.length > 0 && (
                <div className="filter-bar ct-search">
                  <div className="search-wrapper">
                    <Icon className={`ti ${search ? 'ti-close' : 'ti-search'}`} onClick={() => setSearch('')} aria-hidden="true" />
                    <input aria-label="Search by teacher, contact or batch"
                      type="text"
                      className="search-input"
                      value={search}
                      onChange={(event) => setSearch(event.target.value)}
                      placeholder="Search by teacher, contact or batch..."
                    />
                  </div>
                </div>
              )}

              {teachers.length === 0 ? (
                <div className="batch-empty-panel">No class teachers are tagged to active batches yet.</div>
              ) : visibleTeachers.length === 0 ? (
                <div className="batch-empty-panel">No class teachers match your search.</div>
              ) : (
                <div className="ct-table-wrap">
                  <table className="ct-table">
                    <thead>
                      <tr>
                        <th>Class Teacher</th>
                        <th>Contact</th>
                        <th>Active Batches</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleTeachers.map((teacher) => (
                        <tr key={teacher.key}>
                          <td>
                            <div className="ct-teacher">
                              <Avatar src={teacher.photo} name={teacher.name} className="ct-avatar" />
                              <div>
                                <div className="ct-teacher-name">{teacher.name}</div>
                                <div className="ct-teacher-role">{teacher.type === 'mentor' ? 'Mentor' : 'Instructor'}{teacher.active === false ? ' · inactive' : ''}</div>
                              </div>
                            </div>
                          </td>
                          <td>
                            {teacher.mobile || teacher.email ? (
                              <>
                                {teacher.mobile && <div><a href={telHref(teacher)}>{formatPhone(teacher)}</a></div>}
                                {teacher.email && <div className="ct-teacher-role">{teacher.email}</div>}
                              </>
                            ) : (
                              <span className="ct-teacher-role">Not on file</span>
                            )}
                          </td>
                          <td>
                            <div className="ct-batches">
                              {teacher.batches.map((batch) => (
                                <span key={batch.id} className="ct-batch">
                                  {batch.batchName}
                                  <span className="ct-batch-count">{batch.mappedCandidates} students</span>
                                </span>
                              ))}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {untagged.length > 0 && !search.trim() && (
                <div className="ct-untagged">
                  <div className="asset-form-section-title">
                    <Icon className="ti ti-alert" /> {untagged.length} active batch{untagged.length === 1 ? ' has' : 'es have'} no class teacher
                  </div>
                  <div className="ct-batches">
                    {untagged.map((batch) => (canTag ? (
                      <button key={batch.id} type="button" className="ct-batch ct-batch-action" onClick={() => onTagBatch(batch)}>
                        {batch.batchName}
                        <span className="ct-batch-count"><Icon className="ti ti-plus" /> Tag</span>
                      </button>
                    ) : (
                      <span key={batch.id} className="ct-batch">{batch.batchName}</span>
                    )))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
