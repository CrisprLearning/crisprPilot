import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import AdmissionEmailDrawer from '../components/admission/AdmissionEmailDrawer';
import AdmissionSetupDrawer from '../components/admission/AdmissionSetupDrawer';
import AdmissionTimelineDrawer from '../components/admission/AdmissionTimelineDrawer';
import { AddToBatchModal, NoteModal, ScreeningModal } from '../components/admission/AdmissionModals';
import Icon from '../components/Icon';
import Select from '../components/Select';
import SelectDropdown from '../components/SelectDropdown';
import ToastRegion from '../components/ToastRegion';
import * as client from '../lib/admissionsApi';
import { POOLS, SCREENING_RESULTS, SCREENING_TYPES } from '../lib/admissionsApi';
import { apiError } from '../lib/api';
import { PERMS } from '../lib/permissions';
import { usePermission } from '../lib/userStore';
import './AdmissionWorkflowPage.css';
import { formatMoney } from '../lib/money';
import { formatPhone } from '../lib/phone';
import { instituteDateFormat } from '../lib/instituteTime';

const POOL_ICONS = { interest: 'ti-heart', shortlist: 'ti-star', selection: 'ti-medall' };
const PAGE_SIZES = [10, 20, 50, 100];

function getPageNumbers(currentPage, totalPages) {
  if (totalPages <= 7) return Array.from({ length: totalPages }, (_, i) => i + 1);
  const pages = new Set([1, totalPages, currentPage - 1, currentPage, currentPage + 1]);
  return [...pages].filter((page) => page >= 1 && page <= totalPages).sort((a, b) => a - b);
}

const POOL_HINTS = {
  interest: 'Leads who showed interest. Email the interview or exam details, record the result, then shortlist.',
  shortlist: 'Passed screening. Send the Pay & Join invite; a student moves on by paying through it.',
  selection: 'Paid for the course. Add them to a batch and send the welcome email.',
};

const SCREENING_LABEL = Object.fromEntries(SCREENING_TYPES.map((t) => [t.value, t.label]));
const RESULT_TONE = { pending: 'status-pending', pass: 'status-success', fail: 'status-danger' };
const INVITE_LABEL = { none: 'Not sent', active: 'Sent', expired: 'Expired', used: 'Used' };
const INVITE_TONE = { none: 'status-pending', active: 'status-info', expired: 'status-danger', used: 'status-success' };

function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return instituteDateFormat({ day: 'numeric', month: 'short', year: 'numeric' }).format(date);
}

function plural(count, word) {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

export default function AdmissionWorkflowPage() {
  const { can } = usePermission();
  const canEdit = can(PERMS.ADMISSIONS_EDIT);
  const canManage = can(PERMS.ADMISSIONS_MANAGE);
  const [searchParams, setSearchParams] = useSearchParams();

  const [courses, setCourses] = useState([]);
  const [applications, setApplications] = useState([]);
  const [batches, setBatches] = useState([]);
  const [isLoadingCourses, setIsLoadingCourses] = useState(true);
  const [isLoadingPools, setIsLoadingPools] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [search, setSearch] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [selected, setSelected] = useState(() => new Set());
  const [openMenu, setOpenMenu] = useState(null);
  const [busy, setBusy] = useState(false);
  // Two clicks in the same tick both read `busy` as false; a ref stops the second.
  const busyRef = useRef(false);
  // { kind: 'email' | 'shortlist' | 'screening' | 'remove' | 'moveBack' | 'batch' | 'timeline' | 'setup', rows, template? }
  const [panel, setPanel] = useState(null);
  const [toasts, setToasts] = useState([]);
  const toastId = useRef(0);

  const courseParam = Number(searchParams.get('courseId')) || null;
  const courseId = courses.some((c) => c.id === courseParam) ? courseParam : courses[0]?.id ?? null;
  const course = courses.find((c) => c.id === courseId);
  const pool = POOLS.some((p) => p.id === searchParams.get('pool')) ? searchParams.get('pool') : 'interest';

  const showToast = useCallback((type, title, message) => {
    const id = ++toastId.current;
    setToasts((cur) => [...cur, { id, type, title, message }]);
    window.setTimeout(() => setToasts((cur) => cur.filter((t) => t.id !== id)), 5500);
  }, []);

  const reload = useCallback(() => setReloadKey((k) => k + 1), []);

  const setParams = useCallback((next) => {
    const params = new URLSearchParams(searchParams);
    Object.entries(next).forEach(([key, value]) => params.set(key, String(value)));
    setSearchParams(params, { replace: true });
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    let cancelled = false;
    setIsLoadingCourses(true);
    client.listCourses()
      .then((rows) => { if (!cancelled) setCourses(rows); })
      .catch((err) => {
        if (cancelled) return;
        setLoadError(apiError(err, 'Could not load the admission courses.').message);
      })
      .finally(() => { if (!cancelled) setIsLoadingCourses(false); });
    return () => { cancelled = true; };
  }, [reloadKey]);

  useEffect(() => {
    if (!courseId) {
      setApplications([]);
      setBatches([]);
      return undefined;
    }
    let cancelled = false;
    setIsLoadingPools(true);
    setLoadError('');
    Promise.all([client.listApplications(courseId), client.listBatches(courseId)])
      .then(([rows, batchRows]) => {
        if (cancelled) return;
        setApplications(rows);
        setBatches(batchRows);
      })
      .catch((err) => {
        if (cancelled) return;
        setApplications([]);
        setBatches([]);
        setLoadError(apiError(err, 'Could not load this course.').message);
      })
      .finally(() => { if (!cancelled) setIsLoadingPools(false); });
    return () => { cancelled = true; };
  }, [courseId, reloadKey]);

  // A selection belongs to one pool of one course.
  useEffect(() => { setSelected(new Set()); setOpenMenu(null); }, [pool, courseId]);
  useEffect(() => { setCurrentPage(1); }, [pool, courseId, search, pageSize]);

  useEffect(() => {
    if (openMenu === null) return undefined;
    const close = () => setOpenMenu(null);
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, [openMenu]);

  const totals = useMemo(() => {
    const out = { interest: 0, shortlist: 0, selection: 0 };
    applications.forEach((a) => { out[a.stage] = (out[a.stage] || 0) + 1; });
    return out;
  }, [applications]);

  const rows = useMemo(() => {
    const query = search.trim().toLowerCase();
    // Newest arrivals in the pool first.
    return applications
      .filter((a) => a.stage === pool && (!query || [a.name, a.email, a.mobile, formatPhone(a)].filter(Boolean).join(' ').toLowerCase().includes(query)))
      .sort((a, b) => String(b.stageEnteredAt).localeCompare(String(a.stageEnteredAt)) || b.id - a.id);
  }, [applications, pool, search]);

  const selectedRows = useMemo(() => rows.filter((r) => selected.has(r.id)), [rows, selected]);
  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
  const page = Math.min(currentPage, totalPages);
  const startIndex = (page - 1) * pageSize;
  const pageRows = rows.slice(startIndex, startIndex + pageSize);
  // The header tick selects the page on screen; the selection itself carries across pages.
  const allSelected = pageRows.length > 0 && pageRows.every((r) => selected.has(r.id));
  const isLoading = isLoadingPools || isLoadingCourses;
  const awaitingBatch = applications.filter((a) => a.stage === 'selection' && !a.batch).length;

  function togglePage(checked) {
    setSelected((cur) => {
      const next = new Set(cur);
      pageRows.forEach((r) => { if (checked) next.add(r.id); else next.delete(r.id); });
      return next;
    });
  }

  function toggle(id) {
    setSelected((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  function mergeApplications(updated) {
    if (!updated?.length) return;
    const byId = new Map(updated.map((a) => [a.id, a]));
    setApplications((cur) => cur.map((a) => byId.get(a.id) || a));
  }

  // Says what a bulk action did: how many went through, and why the rest did not.
  function report(done, failed, verb, nameOf) {
    if (done > 0) showToast('success', `${plural(done, 'student')} ${verb}`, failed.length ? `${failed.length} could not be done.` : '');
    failed.slice(0, 3).forEach((f) => showToast('error', nameOf?.(f.id) || 'Not done', f.message));
    if (failed.length > 3) showToast('error', 'Not done', `${failed.length - 3} more could not be done.`);
  }

  // Runs one server action, then closes the open panel and refreshes counts.
  async function run(action) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await action();
      setPanel(null);
      setSelected(new Set());
      // Course counts in the picker follow the pools.
      client.listCourses().then(setCourses).catch(() => {});
    } catch (err) {
      const { status, message } = apiError(err, 'That did not go through. Try again.');
      showToast('error', 'Not done', message);
      // Someone else has probably changed the pools: show them as they are now.
      if (status === 404 || status === 409) { setPanel(null); reload(); }
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  const nameOf = (id) => applications.find((a) => a.id === id)?.name;

  const shortlist = (targets, note) => run(async () => {
    const result = await client.moveToShortlist(targets.map((r) => r.id), note);
    mergeApplications(result.applications);
    report(result.applications.length, result.failed, 'moved to the Shortlist Pool', nameOf);
  });

  const saveScreening = (targets, values) => run(async () => {
    const result = await client.setScreening(targets.map((r) => r.id), values.result, values);
    mergeApplications(result.applications);
    report(result.applications.length, result.failed, values.reject ? 'marked as Rejected' : `marked ${SCREENING_RESULTS[values.result]}`, nameOf);
  });

  const remove = (targets, reason) => run(async () => {
    const result = await client.removeFromPool(targets.map((r) => r.id), reason);
    const gone = new Set(result.removed);
    setApplications((cur) => cur.filter((a) => !gone.has(a.id)));
    report(result.removed.length, result.failed, 'removed from the pool', nameOf);
  });

  const moveBack = (target, reason) => run(async () => {
    const updated = await client.moveBack(target.id, reason);
    mergeApplications([updated]);
    showToast('success', 'Moved back to the Interest Pool', `${target.name}'s invite no longer works.`);
  });

  const addToBatch = (targets, batch) => run(async () => {
    const result = await client.addToBatch(targets.map((r) => r.id), batch.id);
    mergeApplications(result.applications);
    setBatches((cur) => cur.map((b) => (b.id === batch.id && result.batch?.mappedCount !== undefined ? { ...b, ...result.batch } : b)));
    showToast('success', `${plural(result.applications.length, 'student')} added to ${batch.name}`, 'They are now Admitted.');
  });

  // The email drawer sends by itself and hands back what the server said.
  function onEmailSent(result, template) {
    mergeApplications(result.applications);
    report(result.applications.length, result.failed, `emailed (${template.label})`, nameOf);
    setPanel(null);
    setSelected(new Set());
  }

  function onSetupSaved() {
    reload();
  }

  const open = (kind, targetRows, extra = {}) => { setOpenMenu(null); setPanel({ kind, rows: targetRows, ...extra }); };
  const bulkRows = selectedRows;
  const columnCount = { interest: 10, shortlist: 9, selection: 10 }[pool];

  return (
    <section className="admission-page data-table-page">
      <ToastRegion toasts={toasts} onDismiss={(id) => setToasts((cur) => cur.filter((t) => t.id !== id))} />

      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="ti ti-direction-alt" /></span>
          <div>
            <h2>Admission Workflow</h2>
            <p>Take a course&apos;s students from Leads through the Interest, Shortlist and Selection pools into a batch.</p>
          </div>
        </div>
        {canManage ? (
          <button type="button" className="page-action-button" onClick={() => open('setup', [])}><Icon className="ti ti-settings" /> Course Setup</button>
        ) : null}
      </div>

      {courses.length > 0 && (
        <div className="adm-tabs" role="tablist" aria-label="Pools">
          {POOLS.map((p) => (
            <button
              key={p.id}
              type="button"
              role="tab"
              aria-selected={pool === p.id}
              className={`adm-tab is-${p.id} ${pool === p.id ? 'active' : ''}`}
              onClick={() => setParams({ pool: p.id })}
            >
              <Icon className={`ti ${POOL_ICONS[p.id]}`} />
              <span className="adm-tab-label">{p.title}</span>
              <span className="adm-tab-count">{isLoading && applications.length === 0 ? '…' : totals[p.id] || 0}</span>
            </button>
          ))}
        </div>
      )}

      <div className="filter-bar adm-filter-bar">
        <div className="adm-course-select">
          <SelectDropdown
            buttonClassName="filter-dropdown-btn"
            value={courseId ?? ''}
            onChange={(value) => { setSearch(''); setParams({ courseId: value }); }}
            options={courses.map((c) => ({
              value: c.id,
              label: `${c.code} - ${c.title}`,
              meta: `${plural(c.applicationCount ?? 0, 'student')} · ${SCREENING_LABEL[c.screeningType] || 'No'} screening`,
            }))}
            placeholder={isLoadingCourses ? 'Loading courses…' : 'Select a course'}
            ariaLabel="Course"
            disabled={isLoadingCourses || courses.length === 0}
          />
        </div>
        <div className="search-wrapper">
          <Icon className={`ti ${search ? 'ti-close' : 'ti-search'}`} onClick={() => setSearch('')} />
          <input
            type="text"
            className="search-input"
            placeholder="Search by name, email or mobile..."
            value={search}
            maxLength={80}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Search students"
          />
        </div>
      </div>

      {course && (
        <div className="adm-course-facts">
          <span className="status-pill status-warning"><Icon className="ti ti-lock" /> Join upon invite only</span>
          <span className="status-pill status-info">Screening: {SCREENING_LABEL[course.screeningType]}</span>
          <span className="status-pill status-info">Invite valid {plural(course.inviteValidDays, 'day')}</span>
          {bulkRows.length === 0 && (
            <span className="adm-pool-hint">
              {POOL_HINTS[pool]}
              {pool === 'selection' && totals.selection > 0 && ` ${awaitingBatch} of ${totals.selection} still need a batch.`}
            </span>
          )}
        </div>
      )}

      {bulkRows.length > 0 && (
        <div className="adm-bulk" role="toolbar" aria-label="Actions for the selected students">
          <strong>{plural(bulkRows.length, 'student')} selected</strong>
          {canEdit && pool === 'interest' && (
            <>
              <button type="button" className="legacy-btn legacy-btn-default" onClick={() => open('email', bulkRows)}><Icon className="ti ti-email" /> Send Email</button>
              <button type="button" className="legacy-btn legacy-btn-default" onClick={() => open('screening', bulkRows)}><Icon className="ti ti-check-box" /> Screening Result</button>
              <button type="button" className="legacy-btn legacy-btn-primary" onClick={() => open('shortlist', bulkRows)}><Icon className="ti ti-arrow-right" /> Move to Shortlist</button>
              <button type="button" className="legacy-btn legacy-btn-danger" onClick={() => open('remove', bulkRows)}><Icon className="ti ti-trash" /> Remove</button>
            </>
          )}
          {canEdit && pool === 'shortlist' && (
            <>
              <button type="button" className="legacy-btn legacy-btn-primary" onClick={() => open('email', bulkRows)}><Icon className="ti ti-email" /> Send Invite Email</button>
              <button type="button" className="legacy-btn legacy-btn-danger" onClick={() => open('remove', bulkRows)}><Icon className="ti ti-trash" /> Remove</button>
            </>
          )}
          {canEdit && pool === 'selection' && (
            <>
              <button type="button" className="legacy-btn legacy-btn-primary" disabled={bulkRows.every((r) => r.batch)} onClick={() => open('batch', bulkRows.filter((r) => !r.batch))}><Icon className="ti ti-layout-grid2" /> Add to Batch</button>
              <button type="button" className="legacy-btn legacy-btn-default" onClick={() => open('email', bulkRows)}><Icon className="ti ti-email" /> Send Welcome Email</button>
            </>
          )}
          <button type="button" className="adm-link-btn" onClick={() => setSelected(new Set())}>Clear selection</button>
        </div>
      )}

      {loadError ? (
        <div className="empty-state" role="alert">
          <Icon className="ti ti-alert" />
          <h4>Could Not Load Admissions</h4>
          <p>{loadError}</p>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={reload}><Icon className="ti ti-reload" /> Retry</button>
        </div>
      ) : !isLoadingCourses && courses.length === 0 ? (
        <div className="empty-state">
          <Icon className="ti ti-direction-alt" />
          <h4>No Course Uses the Admission Workflow Yet</h4>
          <p>{canManage ? 'Switch Admission Flow on for a course to give it the three pools.' : 'An admin can switch it on for a course.'}</p>
          {canManage && <button type="button" className="legacy-btn legacy-btn-primary" onClick={() => open('setup', [])}><Icon className="ti ti-settings" /> Set Up a Course</button>}
        </div>
      ) : !isLoading && rows.length === 0 ? (
        <div className="empty-state">
          <Icon className={`ti ${POOL_ICONS[pool]}`} />
          <h4>{search.trim() ? 'No Students Found' : `No Students in the ${POOLS.find((p) => p.id === pool).title}`}</h4>
          {search.trim() ? (
            <p>No students match your search. <button type="button" onClick={() => setSearch('')}>Clear the search</button> to see everyone in this pool.</p>
          ) : pool === 'interest' ? (
            <p>Add them from <Link to="/leads-management">Leads</Link> with Move to Interest Pool.</p>
          ) : pool === 'shortlist' ? (
            <p>Move students here from the Interest Pool once they pass screening.</p>
          ) : (
            <p>A shortlisted student arrives here on paying through the invite.</p>
          )}
        </div>
      ) : (
        <div className="students-table-container">
          <table className={`students-table adm-table ${isLoading && rows.length === 0 ? 'thead-loading' : ''} ${isLoading && rows.length > 0 ? 'adm-table-refreshing' : ''}`}>
            <thead>
              <tr>
                <th className="adm-check">
                  <input type="checkbox" aria-label="Select all on this page" checked={allSelected} disabled={pageRows.length === 0 || !canEdit} onChange={(e) => togglePage(e.target.checked)} />
                </th>
                <th>Student Name</th>
                <th>Mobile</th>
                <th>Email</th>
                {pool === 'interest' && (<><th>Lead Source</th><th>Interest Level</th><th>Screening</th><th>Added On</th><th>Added By</th></>)}
                {pool === 'shortlist' && (<><th>Screening Type</th><th>Screening Result</th><th>Invite</th><th>Moved On</th></>)}
                {pool === 'selection' && (<><th>Order ID</th><th>Payment Status</th><th className="adm-num">Paid Amount</th><th>Paid On</th><th>Batch Assigned?</th></>)}
                <th className="actions-column center-align">Actions</th>
              </tr>
            </thead>
            <tbody>
              {isLoading && rows.length === 0 && Array.from({ length: 6 }, (_, i) => (
                <tr key={`sk-${i}`}>
                  {Array.from({ length: columnCount }, (_, j) => <td key={j}><div className="table-skeleton medium" /></td>)}
                </tr>
              ))}
              {pageRows.map((row) => (
                <tr key={row.id} className={`${selected.has(row.id) ? 'adm-row-selected' : ''}${openMenu === row.id ? ' row-active-menu' : ''}`}>
                  <td className="adm-check">
                    <input type="checkbox" aria-label={`Select ${row.name}`} checked={selected.has(row.id)} disabled={!canEdit} onChange={() => toggle(row.id)} />
                  </td>
                  <td>
                    <button type="button" className="name-link" onClick={() => open('timeline', [row])} title={`View timeline: ${row.name}`}>{row.name}</button>
                    {row.status === 'rejected' && <span className="status-pill status-danger adm-inline-pill" title={row.rejectReason || undefined}>Rejected</span>}
                  </td>
                  <td>{formatPhone(row, 'mobile', '-')}</td>
                  <td className={row.email ? undefined : 'adm-missing'}>{row.email || 'No email'}</td>

                  {pool === 'interest' && (
                    <>
                      <td>{row.leadSource || '-'}</td>
                      <td>{row.interestLevel || '-'}</td>
                      <td>
                        <span className={`status-pill ${RESULT_TONE[row.screeningResult]}`}>{SCREENING_RESULTS[row.screeningResult]}</span>
                        {row.screeningEmailAt && <span className="adm-sub adm-nowrap">Emailed {formatDate(row.screeningEmailAt)}</span>}
                      </td>
                      <td className="adm-nowrap">{formatDate(row.addedAt)}</td>
                      <td>{row.addedBy || '-'}</td>
                    </>
                  )}
                  {pool === 'shortlist' && (
                    <>
                      <td>{SCREENING_LABEL[row.screeningType] || '-'}</td>
                      <td><span className={`status-pill ${RESULT_TONE[row.screeningResult]}`}>{SCREENING_RESULTS[row.screeningResult]}</span></td>
                      <td>
                        <span className={`status-pill ${INVITE_TONE[row.inviteStatus]}`}>{INVITE_LABEL[row.inviteStatus]}</span>
                        {row.inviteStatus === 'active' && <span className="adm-sub">Valid till {formatDate(row.inviteExpiresAt)}</span>}
                        {row.inviteStatus === 'expired' && <span className="adm-sub">Since {formatDate(row.inviteExpiresAt)}</span>}
                      </td>
                      <td className="adm-nowrap">{formatDate(row.stageEnteredAt)}</td>
                    </>
                  )}
                  {pool === 'selection' && (
                    <>
                      <td>{row.order ? <Link className="name-link" to={`/payments?order=${row.order.id}`}>#{row.order.id}</Link> : '-'}</td>
                      <td><span className="status-pill status-success">Paid</span></td>
                      <td className="adm-num adm-nowrap">{row.order ? formatMoney(row.order.paidAmount, { currency: row.order.currency }) : '-'}</td>
                      <td className="adm-nowrap">{formatDate(row.order?.paidAt)}</td>
                      <td>
                        {row.batch
                          ? <span className="status-pill status-success">{row.batch.name}</span>
                          : <span className="status-pill status-pending">Not yet</span>}
                      </td>
                    </>
                  )}

                  <td className="actions-column center-align">
                    <div className="kebab-menu-container">
                      <button type="button" className="kebab-button" aria-label={`Actions for ${row.name}`} onClick={(e) => { e.stopPropagation(); setOpenMenu(openMenu === row.id ? null : row.id); }}>
                        <Icon className="ti ti-more-alt" />
                      </button>
                      <div className={`kebab-dropdown ${openMenu === row.id ? 'active' : ''}`} onClick={(e) => e.stopPropagation()}>
                        <Link className="kebab-dropdown-item" to={`/leads-management?lead=${row.leadId}`}><Icon className="ti ti-eye" /> View Lead</Link>
                        <button type="button" className="kebab-dropdown-item" onClick={() => open('timeline', [row])}><Icon className="ti ti-time" /> Timeline</button>
                        {pool === 'selection' && row.order && (
                          <Link className="kebab-dropdown-item" to={`/payments?order=${row.order.id}`}><Icon className="ti ti-receipt" /> View Order</Link>
                        )}
                        {canEdit && pool === 'interest' && (
                          <>
                            <button type="button" className="kebab-dropdown-item" disabled={!row.email || row.status === 'rejected'} onClick={() => open('email', [row])}><Icon className="ti ti-email" /> Send Email</button>
                            <button type="button" className="kebab-dropdown-item" onClick={() => open('screening', [row])}><Icon className="ti ti-check-box" /> Screening Result</button>
                            <button type="button" className="kebab-dropdown-item enable-action" disabled={row.status === 'rejected' || row.screeningResult === 'fail'} onClick={() => open('shortlist', [row])}><Icon className="ti ti-arrow-right" /> Move to Shortlist</button>
                            <button type="button" className="kebab-dropdown-item delete-action" onClick={() => open('remove', [row])}><Icon className="ti ti-trash" /> Remove from Pool</button>
                          </>
                        )}
                        {pool === 'shortlist' && (
                          <>
                            {canEdit && <button type="button" className="kebab-dropdown-item enable-action" disabled={!row.email} onClick={() => open('email', [row])}><Icon className="ti ti-email" /> {row.inviteStatus === 'none' ? 'Send Invite Email' : 'Resend Invite Email'}</button>}
                            {canManage && <button type="button" className="kebab-dropdown-item" onClick={() => open('moveBack', [row])}><Icon className="ti ti-arrow-left" /> Move Back to Interest</button>}
                            {canEdit && <button type="button" className="kebab-dropdown-item delete-action" onClick={() => open('remove', [row])}><Icon className="ti ti-trash" /> Remove from Pool</button>}
                          </>
                        )}
                        {canEdit && pool === 'selection' && (
                          <>
                            {!row.batch && <button type="button" className="kebab-dropdown-item enable-action" onClick={() => open('batch', [row])}><Icon className="ti ti-layout-grid2" /> Add to Batch</button>}
                            <button type="button" className="kebab-dropdown-item" disabled={!row.email} onClick={() => open('email', [row])}><Icon className="ti ti-email" /> {row.welcomeEmailAt ? 'Resend Welcome Email' : 'Send Welcome Email'}</button>
                          </>
                        )}
                      </div>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {rows.length > 0 && (
            <div className="pagination-container">
              <div className="pagination-info">
                <span>Showing {startIndex + 1} to {Math.min(startIndex + pageRows.length, rows.length)} of {rows.length} entries</span>
                <Select className="page-size-select" value={pageSize} onChange={(e) => setPageSize(Number(e.target.value))} aria-label="Rows per page">
                  {PAGE_SIZES.map((size) => <option key={size} value={size}>Show {size}</option>)}
                </Select>
              </div>
              <div className="pagination-controls">
                <button type="button" className="pagination-btn" disabled={page === 1} onClick={() => setCurrentPage(page - 1)}><Icon className="ti ti-angle-left" /> Previous</button>
                {getPageNumbers(page, totalPages).map((n) => <button key={n} type="button" className={`pagination-btn ${page === n ? 'active' : ''}`} onClick={() => setCurrentPage(n)}>{n}</button>)}
                <button type="button" className="pagination-btn" disabled={page >= totalPages} onClick={() => setCurrentPage(page + 1)}>Next <Icon className="ti ti-angle-right" /></button>
              </div>
            </div>
          )}
        </div>
      )}

      {panel?.kind === 'email' && (
        <AdmissionEmailDrawer
          rows={panel.rows}
          pool={pool}
          course={course}
          onClose={() => setPanel(null)}
          onSent={onEmailSent}
          onError={(message) => showToast('error', 'Email not sent', message)}
        />
      )}
      {panel?.kind === 'shortlist' && (
        <NoteModal
          title="Move to Shortlist"
          icon="ti-arrow-right"
          lead={<>Move <strong>{panel.rows.length === 1 ? panel.rows[0].name : plural(panel.rows.length, 'student')}</strong> to the Shortlist Pool? This records the screening result as <strong>Pass</strong>.</>}
          label="Note (optional)"
          confirmLabel="Move to Shortlist"
          busy={busy}
          onClose={() => setPanel(null)}
          onConfirm={(note) => shortlist(panel.rows, note)}
        />
      )}
      {panel?.kind === 'remove' && (
        <NoteModal
          title="Remove from Pool"
          icon="ti-trash"
          danger
          lead={<>Remove <strong>{panel.rows.length === 1 ? panel.rows[0].name : plural(panel.rows.length, 'student')}</strong> from the {POOLS.find((p) => p.id === pool).title}? The lead stays in Leads and can be added again later.{pool === 'shortlist' ? ' Any invite already sent stops working.' : ''}</>}
          label="Reason (optional)"
          confirmLabel="Remove"
          busy={busy}
          onClose={() => setPanel(null)}
          onConfirm={(reason) => remove(panel.rows, reason)}
        />
      )}
      {panel?.kind === 'moveBack' && (
        <NoteModal
          title="Move Back to Interest"
          icon="ti-arrow-left"
          lead={<>Move <strong>{panel.rows[0].name}</strong> back to the Interest Pool? The screening result is reset to Pending and any invite already sent stops working.</>}
          label="Reason"
          required
          confirmLabel="Move Back"
          busy={busy}
          onClose={() => setPanel(null)}
          onConfirm={(reason) => moveBack(panel.rows[0], reason)}
        />
      )}
      {panel?.kind === 'screening' && (
        <ScreeningModal rows={panel.rows} course={course} busy={busy} onClose={() => setPanel(null)} onConfirm={(values) => saveScreening(panel.rows, values)} />
      )}
      {panel?.kind === 'batch' && (
        <AddToBatchModal rows={panel.rows} course={course} batches={batches} busy={busy} onClose={() => setPanel(null)} onConfirm={(batch) => addToBatch(panel.rows, batch)} />
      )}
      {panel?.kind === 'timeline' && (
        <AdmissionTimelineDrawer row={panel.rows[0]} course={course} onClose={() => setPanel(null)} />
      )}
      {panel?.kind === 'setup' && (
        <AdmissionSetupDrawer onClose={() => setPanel(null)} onSaved={onSetupSaved} onToast={showToast} />
      )}
    </section>
  );
}
