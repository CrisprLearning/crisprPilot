import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Icon from '../Icon';
import { apiError } from '../../lib/api';
import { batchesApi } from '../../lib/batchesApi';
import useDebouncedValue from '../../hooks/useDebouncedValue';
import { plural, seatsAvailable } from '../../lib/batchModel';
import Select from '../Select';

const PAGE_SIZES = [10, 20, 50];

function initials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter((part) => /^[\p{L}\p{N}]/u.test(part));
  if (parts.length === 0) return '??';
  return (parts.length > 1 ? `${parts[0][0]}${parts[parts.length - 1][0]}` : parts[0].slice(0, 2)).toUpperCase();
}

/**
 * Pick active students to add to a batch. Only as many as the batch has free
 * seats can be picked; the API refuses anything beyond that too.
 */
export default function AddStudentsModal({ open, batch, onClose, onAdded, showToast, onActionError }) {
  const [students, setStudents] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search);
  const [selected, setSelected] = useState({});
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [busy, setBusy] = useState(false);

  const batchId = open ? batch?.id : null;
  const seats = batch ? seatsAvailable(batch) : 0;
  const selectedCount = Object.keys(selected).length;
  const seatsAfter = seats - selectedCount;
  const courseCount = batch?.enrolledCourses?.length || 0;

  const load = useCallback(async (query) => {
    if (!batchId) return;
    setIsLoading(true);
    setError('');
    try {
      setStudents(await batchesApi.listAvailableStudents(batchId, query));
    } catch (err) {
      setStudents([]);
      setError(apiError(err, 'Could not load students.').message);
    } finally {
      setIsLoading(false);
    }
  }, [batchId]);

  useEffect(() => {
    if (!batchId) return;
    setSearch('');
    setSelected({});
    setStudents([]);
  }, [batchId]);

  useEffect(() => {
    setPage(1);
    load(debouncedSearch.trim());
  }, [load, debouncedSearch]);

  const totalPages = Math.max(1, Math.ceil(students.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paged = useMemo(() => students.slice((safePage - 1) * pageSize, safePage * pageSize), [students, safePage, pageSize]);
  const allOnPageSelected = paged.length > 0 && paged.every((student) => selected[student.id]);

  function toggle(student) {
    setSelected((current) => {
      const next = { ...current };
      if (next[student.id]) delete next[student.id];
      else if (Object.keys(next).length < seats) next[student.id] = student;
      return next;
    });
  }

  // Ticks the page's students in order until the seats run out.
  function togglePage(checked) {
    setSelected((current) => {
      const next = { ...current };
      paged.forEach((student) => {
        if (!checked) delete next[student.id];
        else if (!next[student.id] && Object.keys(next).length < seats) next[student.id] = student;
      });
      return next;
    });
  }

  async function confirm() {
    const ids = Object.keys(selected).map(Number);
    if (ids.length === 0 || busy) return;
    setBusy(true);
    try {
      const result = await batchesApi.addStudents(batch.id, ids);
      onAdded(result);
    } catch (err) {
      onActionError(err, 'Could not add the students.');
      // Someone else may have taken seats or deactivated a student meanwhile.
      load(debouncedSearch.trim());
    } finally {
      setBusy(false);
    }
  }

  const full = seats <= 0;

  return (
    <div className={`legacy-modal-backdrop is-drawer drawer-xl ${open ? 'active' : ''}`} onClick={onClose}>
      <div className="legacy-modal-dialog legacy-xl form-modal" role="dialog" aria-modal="true" aria-label="Add Students" onClick={(event) => event.stopPropagation()}>
        <div className="legacy-modal-header">
          <h3>Add Students</h3>
          <button type="button" className="legacy-modal-close" aria-label="Close" onClick={onClose}>
            <Icon className="ti ti-close" />
          </button>
        </div>
        <div className="legacy-modal-body">
          {open && batch ? (
            <>
              <div className="batch-modal-summary batch-seat-summary">
                <div>
                  <div className="batch-modal-title">{batch.batchName}</div>
                  <div className="batch-modal-subtitle">Only active students who are not in this batch are listed.</div>
                </div>
                <div className={`batch-seat-meter ${full ? 'full' : ''}`} aria-live="polite">
                  <span className="batch-seat-number">{seats === Infinity ? '∞' : Math.max(0, seatsAfter)}</span>
                  <span className="batch-seat-label">
                    {seats === Infinity ? 'no seat limit' : `of ${batch.numberOfStudents} seats left`}
                  </span>
                </div>
              </div>

              {full && (
                <div className="batch-notice danger" role="alert">
                  <Icon className="ti ti-alert" />
                  <div><strong>This batch is full.</strong><span> Raise its number of students or remove someone to add more.</span></div>
                </div>
              )}
              {!full && courseCount > 0 && (
                <div className="batch-notice info" role="note">
                  <Icon className="ti ti-info-alt" />
                  <div>
                    <strong>New students do not get course access automatically.</strong>
                    <span> This batch is linked to {plural(courseCount, 'course')}; after adding, give access from Batch Students.</span>
                  </div>
                </div>
              )}

              <div className="asset-form-section">
                <div className="search-wrapper batch-modal-search">
                  <Icon className="ti ti-search" />
                  <input type="text" className="search-input" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search active students by name, mobile or email..." />
                </div>

                <div className="students-table-container">
                  <table className="students-table">
                    <thead>
                      <tr>
                        <th className="checkbox-column">
                          <input type="checkbox" aria-label="Select all on this page" checked={allOnPageSelected} disabled={full} onChange={(event) => togglePage(event.target.checked)} />
                        </th>
                        <th>Student</th>
                        <th>Email</th>
                        <th>Mobile</th>
                      </tr>
                    </thead>
                    <tbody>
                      {isLoading ? (
                        <tr><td colSpan={4} className="center-align" style={{ padding: '32px' }}>Loading students...</td></tr>
                      ) : error ? (
                        <tr>
                          <td colSpan={4}>
                            <div className="batch-empty-panel" role="alert">
                              <p>{error}</p>
                              <button type="button" className="legacy-btn legacy-btn-default" onClick={() => load(debouncedSearch.trim())}>
                                <Icon className="ti ti-reload" /> Retry
                              </button>
                            </div>
                          </td>
                        </tr>
                      ) : paged.length === 0 ? (
                        <tr><td colSpan={4}><div className="batch-empty-panel">No active students left to add{search.trim() ? ' for this search' : ''}.</div></td></tr>
                      ) : paged.map((student) => {
                        const checked = Boolean(selected[student.id]);
                        const blocked = !checked && seatsAfter <= 0;
                        return (
                          <tr key={student.id} className={blocked ? 'batch-row-disabled' : ''}>
                            <td className="checkbox-column">
                              <input type="checkbox" aria-label={`Select ${student.name}`} checked={checked} disabled={blocked} title={blocked ? 'No seats left' : undefined} onChange={() => toggle(student)} />
                            </td>
                            <td>
                              <div className="batch-student-cell">
                                <div className="batch-student-avatar">{initials(student.name)}</div>
                                <div>
                                  <div className="batch-student-name">{student.name}</div>
                                  <div className="batch-student-id">{student.candidateKey || student.id}</div>
                                </div>
                              </div>
                            </td>
                            <td><div className="batch-contact-line">{student.email || '—'}</div></td>
                            <td><div className="batch-contact-line">{student.mobile || '—'}</div></td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {students.length > 0 && (
                  <div className="pagination-container">
                    <div className="pagination-info">
                      <span>Showing {(safePage - 1) * pageSize + 1} to {Math.min(safePage * pageSize, students.length)} of {students.length} entries</span>
                      <Select className="page-size-select" value={pageSize} onChange={(event) => { setPageSize(Number(event.target.value)); setPage(1); }}>
                        {PAGE_SIZES.map((size) => <option key={size} value={size}>Show {size}</option>)}
                      </Select>
                    </div>
                    <div className="pagination-controls">
                      <button type="button" className="pagination-btn" disabled={safePage === 1} onClick={() => setPage(safePage - 1)}>
                        <Icon className="ti ti-angle-left" /> Previous
                      </button>
                      <span className="pagination-btn active">{safePage} / {totalPages}</span>
                      <button type="button" className="pagination-btn" disabled={safePage === totalPages} onClick={() => setPage(safePage + 1)}>
                        Next <Icon className="ti ti-angle-right" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </>
          ) : null}
        </div>
        <div className="legacy-modal-footer">
          <div className="batch-selection-count">{selectedCount} selected</div>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose}>Cancel</button>
          <button type="button" className="legacy-btn legacy-btn-success" onClick={confirm} disabled={busy || selectedCount === 0 || Boolean(batch?.isFrozen)}>
            {busy ? 'Adding…' : `Add ${selectedCount > 0 ? plural(selectedCount, 'Student') : 'Students'}`}
          </button>
        </div>
      </div>
    </div>
  );
}
