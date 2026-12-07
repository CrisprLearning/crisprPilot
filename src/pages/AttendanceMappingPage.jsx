import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../lib/api';
import ToastRegion from '../components/ToastRegion';
import { Can, usePermission } from '../lib/userStore';
import { PERMS } from '../lib/permissions';
import { listMappings, createMapping, revokeMapping, listUnmappedPunches } from '../lib/attendanceMappingApi';
import useDebouncedValue from '../hooks/useDebouncedValue';
import { listCandidates } from '../lib/icardApi';
import { batchesApi } from '../lib/batchesApi';
import { listInstructors, listMentors } from '../lib/peopleApi';
import LocationPicker from '../components/LocationPicker';
import UnmappedPunchesPanel from '../components/attendance/UnmappedPunchesPanel';
import FilterDropdown from '../components/FilterDropdown';
import HeaderActions from '../components/HeaderActions';
import Icon from '../components/Icon';
import Select from '../components/Select';
import { formatInstitute, instituteToday } from '../lib/instituteTime';
import { instituteInputToDate } from '../lib/instituteTime';
import { formatPhone } from '../lib/phone';

const PAGE_SIZE_OPTIONS = [20, 50, 100, 200];

const USER_TYPES = {
  1: 'Student',
  2: 'Instructor',
  3: 'Mentor',
  4: 'Staff',
};

const STATUSES = {
  0: 'Expired',
  1: 'Active',
  2: 'Revoked',
};

const STATUS_CLASS = {
  0: 'status-warning',
  1: 'status-active',
  2: 'status-danger',
};

// Unwrap the API error envelope: { success:false, error:{ code, message } }
function apiErrorMessage(error, fallback) {
  const body = error?.response?.data;
  return body?.error?.message || body?.message || error?.message || fallback;
}

function formatTimestamp(value) {
  if (!value) return '—';
  const num = Number(value);
  const d = Number.isFinite(num) && num > 0
    ? new Date(num < 1e11 ? num * 1000 : num)
    : new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return formatInstitute(d.getTime(), { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(', ', ' ');
}

const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// Renders a "yyyy-mm-dd" value as "23 Jun, 2026".
function formatDateLabel(value) {
  if (!value) return '';
  const [year, month, day] = value.split('-').map(Number);
  if (!year || !month || !day) return '';
  return `${day} ${MONTH_LABELS[month - 1]}, ${year}`;
}

// The whole date field opens the native picker; block manual segment typing.
function openDatePicker(event) {
  if (event.type === 'keydown') {
    if (event.key === 'Tab') return;
    event.preventDefault();
  }
  try {
    event.currentTarget.showPicker?.();
  } catch (_) {
    // showPicker throws if already open or unsupported — safe to ignore.
  }
}

// Convert a "yyyy-mm-dd" date to the end-of-day (23:59:59.999) epoch on the
// institute's clock, whatever the browser's timezone.
function endOfDayInstituteEpoch(value) {
  if (!value) return undefined;
  const lastMinute = instituteInputToDate(`${value}T23:59`);
  return lastMinute ? lastMinute.getTime() + 59999 : undefined;
}

// A Biometric ID is digits only (the server enforces the same rule).
const BIOMETRIC_ID_RE = /^\d+$/;

function getPageNumbers(currentPage, totalPages) {
  const out = [];
  if (totalPages <= 7) {
    for (let i = 1; i <= totalPages; i += 1) out.push(i);
    return out;
  }
  if (currentPage <= 4) {
    out.push(1, 2, 3, 4, 5, '...', totalPages);
  } else if (currentPage >= totalPages - 3) {
    out.push(1, '...', totalPages - 4, totalPages - 3, totalPages - 2, totalPages - 1, totalPages);
  } else {
    out.push(1, '...', currentPage - 1, currentPage, currentPage + 1, '...', totalPages);
  }
  return out;
}

export default function AttendanceMappingPage() {
  const navigate = useNavigate();
  const canEditMapping = usePermission().can(PERMS.ATTENDANCE_MAPPING_EDIT);

  // Mappings | Unmapped punches (?view=unmapped). An unmapped punch opens the
  // Add Mapping form with its key and location filled in.
  const [searchParams, setSearchParams] = useSearchParams();
  const view = searchParams.get('view') === 'unmapped' ? 'unmapped' : 'mappings';
  const setView = (next) => setSearchParams(next === 'unmapped' ? { view: 'unmapped' } : {}, { replace: true });
  const [openUnmapped, setOpenUnmapped] = useState(null); // how many open unmapped punches, once known
  const [addPrefill, setAddPrefill] = useState(null); // { key, locationId, locationLabel } from an unmapped punch
  const [justMapped, setJustMapped] = useState(null); // { key, locationId, at }: the unmapped key just mapped
  // The count on the Unmapped tab, before the tab is opened.
  useEffect(() => {
    let cancelled = false;
    listUnmappedPunches({ size: 1 }).then((resp) => { if (!cancelled) setOpenUnmapped(Number(resp?.open ?? 0)); }).catch(() => {});
    return () => { cancelled = true; };
  }, []);

  // Filters (search matches device key; filterBy maps to mapping status)
  const [searchQuery, setSearchQuery] = useState('');
  const debouncedSearchQuery = useDebouncedValue(searchQuery);
  const [userTypeFilter, setUserTypeFilter] = useState('');
  const [filterBy, setFilterBy] = useState('');
  const [locationFilter, setLocationFilter] = useState('');
  const [batchFilter, setBatchFilter] = useState('');

  // Add mapping
  const [showAddModal, setShowAddModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [addError, setAddError] = useState(null);

  // Pagination
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  // Data
  const [records, setRecords] = useState([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState(null);

  // Lookups
  const [locations, setLocations] = useState([]);
  const [batches, setBatches] = useState([]);

  const [toasts, setToasts] = useState([]);
  const toastIdRef = useRef(0);

  // Row kebab menu
  const [activeKebabId, setActiveKebabId] = useState(null);
  const kebabRef = useRef(null);

  // Revoke confirmation
  const [revokeTarget, setRevokeTarget] = useState(null);
  const [revoking, setRevoking] = useState(false);

  function toggleKebab(id, event) {
    event.stopPropagation();
    setActiveKebabId((cur) => (cur === id ? null : id));
  }

  useEffect(() => {
    const handleClick = (event) => {
      if (kebabRef.current && !kebabRef.current.contains(event.target)) {
        setActiveKebabId(null);
      }
    };
    document.addEventListener('click', handleClick);
    return () => document.removeEventListener('click', handleClick);
  }, []);

  const showToast = useCallback((type, title, message) => {
    const id = toastIdRef.current + 1;
    toastIdRef.current = id;
    setToasts((cur) => [...cur, { id, type, title, message }]);
    window.setTimeout(() => setToasts((cur) => cur.filter((t) => t.id !== id)), 4500);
  }, []);

  // ── Load locations ───────────────────────────────────────────────────────
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const resp = await api.get('/admin/location/list', { params: { size: 100 } });
        if (!cancelled) {
          const rows = resp.data?.data || resp.data?.locations || resp.data || [];
          setLocations(Array.isArray(rows) ? rows : []);
        }
      } catch (_e) { /* silent — locations endpoint optional */ }
    })();
    return () => { cancelled = true; };
  }, []);

  // ── Load batches (Batch filter; offline batches first) ───────────────────
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const rows = await batchesApi.listAllBatches();
        if (!cancelled) setBatches(rows);
      } catch (_e) { /* silent — needs batches.view; the filter just stays empty */ }
    })();
    return () => { cancelled = true; };
  }, []);

  // ── Load mappings ────────────────────────────────────────────────────────
  const loadMappings = useCallback(async (signal = { cancelled: false }) => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const resp = await listMappings({
        search: debouncedSearchQuery.trim() || undefined,
        userType: userTypeFilter || undefined,
        filterBy: filterBy || undefined,
        locationId: locationFilter || undefined,
        batchId: batchFilter || undefined,
        page,
        size: pageSize,
      });
      if (signal.cancelled) return;

      const rows = resp?.data || [];
      const meta = resp?.pagination || {};
      setRecords(Array.isArray(rows) ? rows : []);
      const tot = Number(meta.total ?? (Array.isArray(rows) ? rows.length : 0));
      setTotal(tot);
      setTotalPages(Number(meta.lastPage ?? Math.max(1, Math.ceil(tot / pageSize))));
    } catch (error) {
      if (signal.cancelled) return;
      setRecords([]);
      setTotal(0);
      setTotalPages(1);
      const msg = apiErrorMessage(error, 'Failed to load attendance mappings.');
      setLoadError(msg);
      showToast('error', 'Network Error', msg);
    } finally {
      if (!signal.cancelled) setIsLoading(false);
    }
  }, [debouncedSearchQuery, userTypeFilter, filterBy, locationFilter, batchFilter, page, pageSize, showToast]);

  useEffect(() => {
    const signal = { cancelled: false };
    const timer = setTimeout(() => loadMappings(signal), 250);
    return () => { signal.cancelled = true; clearTimeout(timer); };
  }, [loadMappings]);

  // Reset to page 1 when filters change
  useEffect(() => { setPage(1); }, [searchQuery, userTypeFilter, filterBy, locationFilter, batchFilter, pageSize]);

  const safePage = Math.min(page, totalPages);
  const showingStart = total === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const showingEnd = Math.min(safePage * pageSize, total);

  const hasActiveFilters = !!searchQuery || !!userTypeFilter || !!filterBy || !!locationFilter || !!batchFilter;

  function clearFilters() {
    setSearchQuery('');
    setUserTypeFilter('');
    setFilterBy('');
    setLocationFilter('');
    setBatchFilter('');
  }

  const locationOptions = useMemo(() => [
    { value: '', label: 'All Locations' },
    ...locations.map((l) => ({ value: String(l.id), label: l.name || l.title || `Location ${l.id}` })),
  ], [locations]);

  const batchOptions = useMemo(() => {
    const opt = (b) => ({ value: String(b.id), label: b.batchName || `Batch ${b.id}` });
    const offline = batches.filter((b) => b.type === 'OFFLINE').map(opt);
    const online = batches.filter((b) => b.type !== 'OFFLINE').map(opt);
    return [
      { value: '', label: 'All Batches' },
      ...(offline.length ? [{ group: 'Offline batches', options: offline }] : []),
      ...(online.length ? [{ group: 'Online batches', options: online }] : []),
    ];
  }, [batches]);

  function locationName(id) {
    const l = locations.find((x) => String(x.id ?? x.code) === String(id));
    return l?.name || l?.title || l?.code || id || '—';
  }

  async function handleAddSubmit(payload) {
    setSubmitting(true);
    setAddError(null);
    try {
      await createMapping(payload);
      showToast('success', 'Mapping Added', `Biometric ID ${payload.key} mapped successfully.`);
      setShowAddModal(false);
      // Mapped from an unmapped punch: the panel offers to count today's punch of this key.
      if (addPrefill) setJustMapped({ key: String(payload.key), locationId: payload.locationId, at: Date.now() });
      setAddPrefill(null);
      loadMappings();
    } catch (error) {
      const fields = error?.response?.data?.error?.fields || {};
      const fieldMsg = (name) => (Array.isArray(fields[name]) ? fields[name][0] : fields[name]) || '';
      const msg = fieldMsg('batchId') || apiErrorMessage(error, 'Failed to add mapping.');
      setAddError({ message: msg, code: error?.response?.data?.error?.code || null, field: fieldMsg('batchId') ? 'batchId' : (fieldMsg('key') ? 'key' : null) });
      showToast('error', 'Failed to Add', msg);
    } finally {
      setSubmitting(false);
    }
  }

  function handleRevoke(row) {
    setActiveKebabId(null);
    setRevokeTarget(row);
  }

  async function confirmRevoke() {
    if (!revokeTarget) return;
    setRevoking(true);
    try {
      await revokeMapping(revokeTarget.id);
      showToast('success', 'Access Revoked', `Biometric ID ${revokeTarget.key} revoked.`);
      setRevokeTarget(null);
      loadMappings();
    } catch (error) {
      const msg = apiErrorMessage(error, 'Failed to revoke mapping.');
      showToast('error', 'Failed to Revoke', msg);
    } finally {
      setRevoking(false);
    }
  }

  return (
    <div className="quiz-attempt-report-page data-table-page attendance-mapping-page">
      <style>{`
        .attendance-mapping-page .am-table-scroll { overflow-x: auto; }
        .attendance-mapping-page .am-table-scroll .students-table { min-width: 1240px; }
        /* overflow-x:auto forces overflow-y to auto, which clips the kebab dropdown.
           Let it escape while a menu is open (matches the assets-table pattern). */
        .attendance-mapping-page .am-table-scroll:has(.kebab-dropdown.active) { overflow: visible; }
        .attendance-mapping-page .cell-active-menu { overflow: visible; }
      `}</style>
      <ToastRegion toasts={toasts} onDismiss={(id) => setToasts((cur) => cur.filter((t) => t.id !== id))} />

      {/* ── Standard Page Header ── */}
      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="fa fa-id-badge" /></span>
          <div>
            <h2>Attendance Mapping</h2>
            <p>Map biometric IDs to students and staff at each location, with optional access validity windows.</p>
          </div>
        </div>
        <HeaderActions
          actions={[
            canEditMapping && { key: 'add', icon: 'ti-plus', label: 'Add Mapping', onSelect: () => { setAddError(null); setAddPrefill(null); setShowAddModal(true); } },
            { key: 'back', icon: 'ti-angle-left', label: 'Back to Attendance', onSelect: () => navigate('/offline-attendance') },
          ]}
        />
      </div>

      <div className="am-views" role="tablist" aria-label="Attendance mapping views">
        <style>{`
          .am-views{display:inline-flex;gap:4px;margin:0 0 14px;padding:4px;border:1px solid var(--line,#d7e5e8);border-radius:10px;background:#f6fafb;}
          .am-views button{border:none;background:transparent;border-radius:7px;padding:7px 16px;font-size:13.5px;font-weight:600;color:#59757b;cursor:pointer;display:inline-flex;align-items:center;gap:8px;}
          .am-views button.active{background:#fff;color:#006073;box-shadow:0 1px 2px rgba(16,24,40,.08);}
          .am-views .am-view-count{background:#fde8c8;color:#7a4b00;border-radius:999px;font-size:11.5px;padding:1px 8px;}
        `}</style>
        <button type="button" role="tab" aria-selected={view === 'mappings'} className={view === 'mappings' ? 'active' : ''} onClick={() => setView('mappings')}>Mappings</button>
        <button type="button" role="tab" aria-selected={view === 'unmapped'} className={view === 'unmapped' ? 'active' : ''} onClick={() => setView('unmapped')} title="Punches whose biometric ID maps to nobody">
          Unmapped punches{openUnmapped ? <span className="am-view-count">{openUnmapped}</span> : null}
        </button>
      </div>

      {view === 'unmapped' && (
        <UnmappedPunchesPanel
          locations={locations}
          canEdit={canEditMapping}
          justMapped={justMapped}
          onOpenCount={setOpenUnmapped}
          showToast={showToast}
          onMapKey={(punch) => {
            setAddError(null);
            setAddPrefill({ key: punch.key, locationId: punch.locationId, locationLabel: punch.locationName || '' });
            setShowAddModal(true);
          }}
        />
      )}

      {/* ── Filter bar ── */}
      <div className="filter-bar" style={view === 'unmapped' ? { display: 'none' } : undefined}>
        <style>{`
          .am-combo { display:flex; align-items:stretch; flex:0 1 auto; width:380px; max-width:100%; min-height:40px; border:1px solid var(--line,#d7e5e8); border-radius:8px; background:#fff; overflow:hidden; transition:width .28s ease; }
          .am-combo.collapsed { width:auto; }
          .am-combo.collapsed .am-combo-select { border-right:none; border-radius:8px; padding-right:28px; }
          .am-combo-select { border:none; background:#f3f8f9; border-right:1px solid var(--line,#d7e5e8); padding:0 14px 0 12px; font-size:13px; font-weight:600; color:var(--ink,#16353c); cursor:pointer; outline:none; max-width:170px; }
          .am-combo-field { display:flex; flex:1; align-items:stretch; overflow:hidden; animation:amComboReveal .3s ease; }
          @keyframes amComboReveal { from { opacity:0; max-width:0; transform:translateX(-8px); } to { opacity:1; max-width:300px; transform:none; } }
          .am-combo-icon { display:flex; align-items:center; padding:0 12px; border:none; background:transparent; color:#94a3b8; }
          .am-combo-icon.clearable { cursor:pointer; color:#64748b; }
          .am-combo-input { flex:1; border:none; outline:none; padding:10px 12px; font-size:13px; color:var(--ink,#16353c); background:transparent; min-width:0; }
        `}</style>
        <div className={`am-combo${userTypeFilter ? '' : ' collapsed'}`}>
          <Select className="am-combo-select" value={userTypeFilter} onChange={(e) => { const v = e.target.value; setUserTypeFilter(v); if (!v) setSearchQuery(''); }}>
            <option value="">All User Types</option>
            {Object.entries(USER_TYPES).map(([val, label]) => (
              <option key={val} value={val}>{label}</option>
            ))}
          </Select>
          {userTypeFilter && (
            <div className="am-combo-field">
              <input
                type="text"
                className="am-combo-input"
                placeholder="Search by Biometric ID..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              <button
                type="button"
                className={`am-combo-icon${searchQuery ? ' clearable' : ''}`}
                onClick={() => { if (searchQuery) setSearchQuery(''); }}
                tabIndex={searchQuery ? 0 : -1}
                aria-label={searchQuery ? 'Clear search' : 'Search'}
              >
                <Icon className={`ti ${searchQuery ? 'ti-close' : 'ti-search'}`} />
              </button>
            </div>
          )}
        </div>
        <FilterDropdown
          label="All Status"
          value={filterBy}
          options={[
            { value: '', label: 'All Status' },
            { value: 'active', label: 'Active' },
            { value: 'expired', label: 'Expired' },
            { value: 'revoked', label: 'Revoked' },
          ]}
          onChange={(value) => setFilterBy(value)}
        />
        <FilterDropdown
          label="All Locations"
          value={locationFilter}
          options={locationOptions}
          maxHeight={320}
          onChange={(value) => setLocationFilter(value)}
        />
        <FilterDropdown
          label="All Batches"
          value={batchFilter}
          options={batchOptions}
          maxHeight={320}
          onChange={(value) => setBatchFilter(value)}
        />
        {hasActiveFilters && (
          <button type="button" className="page-back-button" onClick={clearFilters}>
            <Icon className="ti ti-close" /> Clear
          </button>
        )}
      </div>

      {/* ── Add Mapping Modal ── */}
      {showAddModal && (
        <AddMappingModal
          submitting={submitting}
          error={addError}
          onClearError={() => setAddError(null)}
          onClose={() => { setShowAddModal(false); setAddPrefill(null); }}
          onSubmit={handleAddSubmit}
          prefill={addPrefill}
        />
      )}

      {/* ── Revoke Confirmation Modal ── */}
      {revokeTarget && (
        <div
          className="legacy-modal-backdrop active"
          role="presentation"
          onMouseDown={(e) => { if (e.target === e.currentTarget && !revoking) setRevokeTarget(null); }}
        >
          <div className="legacy-modal-dialog legacy-confirm" role="dialog" aria-modal="true">
            <div className="legacy-modal-header">
              <h3><Icon className="ti ti-alert" /> Revoke Access</h3>
              <button type="button" className="legacy-modal-close" disabled={revoking} onClick={() => setRevokeTarget(null)}>
                <Icon className="ti ti-close" />
              </button>
            </div>
            <div className="legacy-modal-body">
              <p style={{ margin: 0, fontSize: 14, lineHeight: 1.6, color: '#334155' }}>
                Are you sure you want to revoke attendance access for Biometric ID{' '}
                <strong>{revokeTarget.key}</strong>
                {revokeTarget.userName ? <> ({revokeTarget.userName})</> : null}
                {revokeTarget.locationName ? <> at {revokeTarget.locationName}</> : null}? The device will stop recording attendance for this ID.
              </p>
            </div>
            <div className="legacy-modal-footer">
              <button type="button" className="legacy-btn legacy-btn-default" disabled={revoking} onClick={() => setRevokeTarget(null)}>
                Cancel
              </button>
              <button type="button" className="legacy-btn legacy-btn-danger" disabled={revoking} onClick={confirmRevoke}>
                <Icon className="ti ti-ban" /> {revoking ? 'Revoking…' : 'Revoke Access'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Table ── */}
      {view === 'unmapped' ? null : isLoading ? (
        <div className="students-table-container">
          <div className="am-table-scroll">
          <table className="students-table thead-loading">
            <thead>
              <tr>
                <th>Biometric ID</th>
                <th>User</th>
                <th>User Type</th>
                <th>Batch</th>
                <th>Location</th>
                <th>Mapped</th>
                <th>Access Expiry</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: 8 }, (_, i) => (
                <tr key={`sk-${i}`}>
                  {Array.from({ length: 9 }, (_, j) => (
                    <td key={j}><div className="table-skeleton medium" /></td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </div>
      ) : records.length > 0 ? (
        <div className="students-table-container">
          <div className="am-table-scroll">
          <table className="students-table">
            <thead>
              <tr>
                <th>Biometric ID</th>
                <th>User</th>
                <th>User Type</th>
                <th>Batch</th>
                <th>Location</th>
                <th>Mapped</th>
                <th>Access Expiry</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody ref={kebabRef}>
              {records.map((r, idx) => {
                const statusKey = Number(r.status);
                return (
                  <tr key={r.id ?? `${r.key ?? 'row'}-${idx}`} className={activeKebabId === r.id ? 'row-active-menu' : ''}>
                    <td><strong>{r.key ?? '—'}</strong></td>
                    <td>
                      <div className="qar-user-cell">
                        <strong>{r.userName || '—'}</strong>
                        {r.userId != null && <span className="qar-user-id">ID: {r.userId}</span>}
                      </div>
                    </td>
                    <td>{r.userTypeLabel || USER_TYPES[Number(r.userType)] || '—'}</td>
                    <td>{r.batchName || (r.batchId ? `Batch ${r.batchId}` : '—')}</td>
                    <td>{r.locationName || r.location || locationName(r.locationId)}</td>
                    <td className="qar-datetime">
                      <div className="qar-user-cell">
                        <span>{formatTimestamp(r.mappedAt || r.accessProvidedAt)}</span>
                        {r.mappedByName && <span className="qar-user-id">by {r.mappedByName}</span>}
                      </div>
                    </td>
                    <td className="qar-datetime">{Number(r.accessExpiryAt) > 0 ? formatTimestamp(r.accessExpiryAt) : 'Never'}</td>
                    <td>
                      <div className="qar-user-cell">
                        <span className={`status-pill ${STATUS_CLASS[statusKey] || ''}`} style={{ alignSelf: 'flex-start' }}>
                          {r.statusLabel || STATUSES[statusKey] || '—'}
                        </span>
                        {statusKey === 2 && (r.revokedAt || r.revokedByName) && (
                          <span className="qar-user-id">
                            {r.revokedAt ? formatTimestamp(r.revokedAt) : ''}
                            {r.revokedByName ? ` by ${r.revokedByName}` : ''}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className={`center-align ${activeKebabId === r.id ? 'cell-active-menu' : ''}`}>
                      <Can permission={PERMS.ATTENDANCE_MAPPING_EDIT}>
                        {statusKey === 1 ? (
                          <div className="kebab-menu-container">
                            <button type="button" className="kebab-button" onClick={(event) => toggleKebab(r.id, event)}>
                              <Icon className="ti ti-more-alt" />
                            </button>
                            <div className={`kebab-dropdown ${activeKebabId === r.id ? 'active' : ''}`}>
                              <button type="button" className="kebab-dropdown-item delete-action" onClick={() => handleRevoke(r)}>
                                <Icon className="ti ti-ban" />
                                <span className="item-label">Revoke</span>
                              </button>
                            </div>
                          </div>
                        ) : '—'}
                      </Can>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>

          <div className="pagination-container">
            <div className="pagination-info">
              <span>Showing {showingStart} to {showingEnd} of {total} entries</span>
              <Select className="page-size-select" value={pageSize} onChange={(e) => setPageSize(Number(e.target.value))}>
                {PAGE_SIZE_OPTIONS.map((s) => <option key={s} value={s}>Show {s}</option>)}
              </Select>
            </div>
            <div className="pagination-controls">
              <button type="button" className="pagination-btn" disabled={safePage === 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                <Icon className="ti ti-angle-left" /> Previous
              </button>
              {getPageNumbers(safePage, totalPages).map((p, idx) => (
                p === '...' ? (
                  <span key={`el-${idx}`} className="pagination-ellipsis">...</span>
                ) : (
                  <button
                    key={p}
                    type="button"
                    className={`pagination-btn${safePage === p ? ' active' : ''}`}
                    onClick={() => setPage(p)}
                  >
                    {p}
                  </button>
                )
              ))}
              <button type="button" className="pagination-btn" disabled={safePage === totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))}>
                Next <Icon className="ti ti-angle-right" />
              </button>
            </div>
          </div>
        </div>
      ) : loadError ? (
        <div className="qar-empty-state">
          <Icon className="ti ti-alert" />
          <h4>Unable to load mappings</h4>
          <p>{loadError}</p>
          <button type="button" className="qar-btn-export" style={{ marginTop: 12 }} onClick={() => loadMappings()}>
            <Icon className="ti ti-reload" /> Retry
          </button>
        </div>
      ) : (
        <div className="qar-empty-state">
          <Icon className="ti ti-id-badge" />
          <h4>No Mappings Found</h4>
          {hasActiveFilters
            ? <p>Try adjusting your filters.</p>
            : <p>No Biometric IDs have been mapped yet.</p>}
        </div>
      )}
    </div>
  );
}

// ── Add mapping: user (student + batch) + location + Biometric ID + optional expiry ──
// Instructors and mentors are searched in their directories; staff are entered by user ID.
async function searchUsers(userType, q) {
  if (userType === '1') {
    const resp = await listCandidates({ page: 1, size: 20, searchKey: q });
    const rows = Array.isArray(resp?.data) ? resp.data : [];
    return rows.map((c) => ({
      userId: c.id,
      displayId: c.candidateKey || c.id,
      candidateKey: c.candidateKey || null,
      name: c.name || 'Unknown',
      sub: formatPhone(c, ['mobile', 'registeredMobile', 'communicationMobile'].find((key) => c[key]) || 'mobile'),
    }));
  }
  const list = userType === '2' ? listInstructors : listMentors;
  const page = await list({ page: 1, size: 20, searchKey: q });
  return (page?.items || []).map((p) => ({
    userId: p.id,
    displayId: p.id,
    name: p.name || 'Unknown',
    sub: formatPhone(p, p.mobile ? 'mobile' : 'phone') || p.email || '',
  }));
}

// `prefill` ({ key, locationId, locationLabel }) starts the form from an unmapped punch.
function AddMappingModal({ submitting, error, onClearError, onClose, onSubmit, prefill = null }) {
  const [key, setKey] = useState(prefill?.key || '');
  const [userType, setUserType] = useState('1');
  const [locationId, setLocationId] = useState(prefill?.locationId || '');
  const [locationLabel, setLocationLabel] = useState(prefill?.locationLabel || '');
  const [expiryMode, setExpiryMode] = useState('never');
  const [accessExpiryAt, setAccessExpiryAt] = useState('');
  const [staffUserId, setStaffUserId] = useState('');

  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState(null);

  // The chosen student's batches
  const [studentBatches, setStudentBatches] = useState([]);
  const [batchesLoading, setBatchesLoading] = useState(false);
  const [batchesError, setBatchesError] = useState('');
  const [batchId, setBatchId] = useState('');

  const isStudent = userType === '1';
  const isStaff = userType === '4';

  useEffect(() => {
    function onKey(e) { if (e.key === 'Escape') onClose(); }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Debounced user search
  useEffect(() => {
    if (selected || isStaff) return undefined;
    const q = query.trim();
    if (q.length < 2) { setResults([]); setOpen(false); return undefined; }
    let cancelled = false;
    setSearching(true);
    setOpen(true);
    const t = setTimeout(async () => {
      try {
        const rows = await searchUsers(userType, q);
        if (!cancelled) setResults(rows);
      } catch (_e) {
        if (!cancelled) setResults([]);
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 300);
    return () => { cancelled = true; clearTimeout(t); };
  }, [query, selected, userType, isStaff]);

  // Load the picked student's batches (batch is optional)
  useEffect(() => {
    setStudentBatches([]);
    setBatchId('');
    setBatchesError('');
    if (!isStudent || !selected) return undefined;
    let cancelled = false;
    setBatchesLoading(true);
    batchesApi.listStudentBatches({ id: selected.userId, candidateKey: selected.candidateKey, name: selected.name })
      .then((rows) => {
        if (cancelled) return;
        setStudentBatches(rows);
        // Preselect when the student is in exactly one offline batch.
        const offline = rows.filter((b) => b.type === 'OFFLINE');
        if (offline.length === 1) setBatchId(String(offline[0].id));
        else if (rows.length === 1) setBatchId(String(rows[0].id));
      })
      .catch((e) => { if (!cancelled) setBatchesError(apiErrorMessage(e, 'Could not load this student’s batches.')); })
      .finally(() => { if (!cancelled) setBatchesLoading(false); });
    return () => { cancelled = true; };
  }, [selected, isStudent]);

  function pick(c) {
    // The mapping API expects an integer userId — that's the numeric `id`,
    // not the UUID `candidateKey` used for display elsewhere.
    setSelected(c);
    setOpen(false);
    setResults([]);
    onClearError?.();
  }

  function changeUserType(value) {
    setUserType(value);
    setSelected(null);
    setQuery('');
    setResults([]);
    setStaffUserId('');
    onClearError?.();
  }

  const numericUserId = Number(isStaff ? staffUserId : selected?.userId);
  const hasNumericUser = Number.isInteger(numericUserId) && numericUserId > 0;
  const minExpiryDate = instituteToday();
  const expiryInPast = expiryMode === 'date' && !!accessExpiryAt && accessExpiryAt < minExpiryDate;
  const expiryOk = expiryMode === 'never' || (!!accessExpiryAt && !expiryInPast);
  const keyNotDigits = !!key.trim() && !BIOMETRIC_ID_RE.test(key.trim());
  const canSubmit = !!key.trim() && !keyNotDigits && hasNumericUser && !!locationId && expiryOk && !submitting;

  function submit() {
    onSubmit({
      key: key.trim(),
      userId: numericUserId,
      userType: Number(userType),
      locationId: Number(locationId),
      batchId: isStudent && batchId ? Number(batchId) : undefined,
      // Backend expects the access to lapse at the end of the chosen day (the institute's clock); omitted = never expires.
      accessExpiryAt: expiryMode === 'date' ? endOfDayInstituteEpoch(accessExpiryAt) : undefined,
    });
  }

  const captionStyle = { fontSize: 11, fontWeight: 600, letterSpacing: '0.2px', color: '#64748b' };
  const fieldErrStyle = { fontSize: 12, color: '#dc2626', marginTop: 4 };
  const keyError = error && (error.field === 'key' || error.code === 'biometric_key_in_use' || error.code === 'attendance_mapping_exists') ? error.message : '';
  const batchError = error && error.field === 'batchId' ? error.message : '';
  const generalError = error && !keyError && !batchError ? error.message : '';
  const userLabel = USER_TYPES[userType] || 'User';

  return (
    <div
      className="legacy-modal-backdrop active"
      role="presentation"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="legacy-modal-dialog" style={{ maxWidth: 640 }} role="dialog" aria-modal="true">
        <div className="legacy-modal-header">
          <h3><Icon className="ti ti-plus" /> Add Attendance Mapping</h3>
          <button type="button" className="legacy-modal-close" onClick={onClose}>
            <Icon className="ti ti-close" />
          </button>
        </div>
        <form className="batch-modal-form form-modal" onSubmit={(e) => { e.preventDefault(); if (canSubmit) submit(); }}>
          <div className="legacy-modal-body">
            {generalError && (
              <div role="alert" style={{ display: 'flex', gap: 8, alignItems: 'flex-start', padding: '10px 12px', marginBottom: 12, borderRadius: 8, border: '1px solid #fecaca', background: '#fef2f2', color: '#b91c1c', fontSize: 13 }}>
                <Icon className="ti ti-alert" /> <span>{generalError}</span>
              </div>
            )}
            <div className="asset-form-section">
              <div className="asset-form-section-title"><Icon className="ti ti-user" /> User</div>
              <div className="asset-form-grid">
                {/* User type */}
                <label className="field-cell">
                  <div className="float-field float-always">
                    <Select className="float-control" value={userType} onChange={(e) => changeUserType(e.target.value)}>
                      {Object.entries(USER_TYPES).map(([val, label]) => (
                        <option key={val} value={val}>{label}</option>
                      ))}
                    </Select>
                    <span className="float-label">User Type</span>
                  </div>
                </label>

                {isStaff ? (
                  <label className="field-cell">
                    <div className="float-field">
                      <input
                        type="number"
                        min="1"
                        className="float-control"
                        placeholder=" "
                        value={staffUserId}
                        onChange={(e) => { setStaffUserId(e.target.value); onClearError?.(); }}
                      />
                      <span className="float-label">Staff User ID <span className="req">*</span></span>
                    </div>
                  </label>
                ) : <div className="field-cell" />}

                {/* User picker */}
                {!isStaff && (
                  <div className="field-cell full-span" style={{ position: 'relative' }}>
                    <span style={captionStyle}>{userLabel} <span className="req">*</span></span>
                    {selected ? (
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '10px 12px', border: '1px solid #cbd5e1', borderRadius: 8, background: '#f8fafc' }}>
                        <div>
                          <div style={{ fontWeight: 600, color: '#1e293b' }}>{selected.name}</div>
                          <div style={{ fontSize: 12, color: '#64748b' }}>User ID: {selected.userId}</div>
                        </div>
                        <button type="button" className="legacy-btn legacy-btn-default" style={{ padding: '6px 12px' }} onClick={() => { setSelected(null); setQuery(''); onClearError?.(); }}>Change</button>
                      </div>
                    ) : (
                      <>
                        <div className="float-field">
                          <input
                            type="text"
                            className="float-control"
                            placeholder=" "
                            value={query}
                            onChange={(e) => setQuery(e.target.value)}
                            onFocus={() => { if (results.length) setOpen(true); }}
                          />
                          <span className="float-label">Search {userLabel.toLowerCase()} by name, mobile or ID…</span>
                        </div>
                        {open && query.trim().length >= 2 && (
                          <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 5, background: '#fff', border: '1px solid #cbd5e1', borderRadius: 8, marginTop: 4, maxHeight: 240, overflowY: 'auto', boxShadow: '0 8px 20px rgba(0,0,0,0.12)' }}>
                            {searching ? (
                              <div style={{ padding: '12px 14px', color: '#64748b', fontSize: 13 }}>Searching…</div>
                            ) : results.length === 0 ? (
                              <div style={{ padding: '12px 14px', color: '#64748b', fontSize: 13 }}>No users found.</div>
                            ) : results.map((c) => (
                              <button
                                type="button"
                                key={c.userId}
                                onClick={() => pick(c)}
                                style={{ display: 'block', width: '100%', textAlign: 'left', padding: '10px 14px', border: 'none', borderBottom: '1px solid #f1f3f5', background: '#fff', cursor: 'pointer' }}
                              >
                                <div style={{ fontWeight: 600, color: '#1e293b', fontSize: 14 }}>{c.name}</div>
                                <div style={{ fontSize: 12, color: '#64748b' }}>ID: {c.displayId}{c.sub ? ` · ${c.sub}` : ''}</div>
                              </button>
                            ))}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}

                {/* Batch — the chosen student's batches (optional) */}
                {isStudent && (
                  <label className="field-cell full-span">
                    <div className="float-field float-always">
                      <Select
                        className="float-control"
                        value={batchId}
                        disabled={!selected || batchesLoading}
                        onChange={(e) => { setBatchId(e.target.value); onClearError?.(); }}
                      >
                        <option value="">
                          {!selected ? 'Pick a student first' : batchesLoading ? 'Loading batches…' : studentBatches.length ? 'No batch' : 'Not in any batch'}
                        </option>
                        {studentBatches.map((b) => (
                          <option key={b.id} value={String(b.id)}>{b.name}{b.type === 'OFFLINE' ? ' (Offline)' : b.type === 'ONLINE' ? ' (Online)' : ''}</option>
                        ))}
                      </Select>
                      <span className="float-label">Batch</span>
                    </div>
                    {batchError ? <span style={fieldErrStyle}>{batchError}</span>
                      : batchesError ? <span style={fieldErrStyle}>{batchesError}</span>
                        : <span className="field-hint">Optional. The student&apos;s offline batch whose attendance this ID records.</span>}
                  </label>
                )}
              </div>
            </div>

            <div className="asset-form-section">
              <div className="asset-form-section-title"><Icon className="ti ti-map-pin" /> Location &amp; Device</div>
              <div className="asset-form-grid">
                {/* Location */}
                <div className="field-cell">
                  <span style={captionStyle}>Location <span className="req">*</span></span>
                  <LocationPicker
                    value={locationId || null}
                    initialLabel={locationLabel}
                    placeholder="Search & select a location…"
                    onChange={(sel) => {
                      setLocationId(sel ? sel.id : '');
                      setLocationLabel(sel ? sel.name : '');
                      onClearError?.();
                    }}
                  />
                </div>

                {/* Biometric ID */}
                <label className="field-cell">
                  <div className="float-field">
                    <input
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      className="float-control"
                      placeholder=" "
                      value={key}
                      onChange={(e) => { setKey(e.target.value); onClearError?.(); }}
                    />
                    <span className="float-label">Biometric ID <span className="req">*</span></span>
                  </div>
                  {keyError
                    ? <span style={fieldErrStyle}>{keyError}</span>
                    : keyNotDigits
                      ? <span style={fieldErrStyle}>Use digits only, for example 10001.</span>
                      : <span className="field-hint">Digits only: the ID enrolled on the biometric device, e.g. 10001.</span>}
                </label>
              </div>
            </div>

            <div className="asset-form-section">
              <div className="asset-form-section-title"><Icon className="ti ti-calendar" /> Access</div>
              <div className="asset-form-grid">
                <label className="field-cell">
                  <div className="float-field float-always">
                    <Select className="float-control" value={expiryMode} onChange={(e) => setExpiryMode(e.target.value)}>
                      <option value="never">Never</option>
                      <option value="date">On a date</option>
                    </Select>
                    <span className="float-label">Access Expires</span>
                  </div>
                </label>

                {/* Access expiry — date only; expires at end of day (the institute's clock) */}
                {expiryMode === 'date' && (
                  <label className="field-cell">
                    <div className="float-field float-always date-custom">
                      <input
                        type="date"
                        className="float-control"
                        min={minExpiryDate}
                        value={accessExpiryAt}
                        onChange={(e) => setAccessExpiryAt(e.target.value)}
                        onClick={openDatePicker}
                        onKeyDown={openDatePicker}
                      />
                      <span className="float-label">Expiry Date <span className="req">*</span></span>
                      <span className={`date-display ${!accessExpiryAt ? 'is-empty' : ''}`}>
                        {accessExpiryAt ? formatDateLabel(accessExpiryAt) : 'Set a Date'}
                      </span>
                    </div>
                    {expiryInPast && <span style={fieldErrStyle}>The expiry date cannot be in the past.</span>}
                  </label>
                )}
              </div>
            </div>
          </div>
          <div className="legacy-modal-footer">
            <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose}>Cancel</button>
            <button
              type="submit"
              className="legacy-btn legacy-btn-success"
              disabled={!canSubmit}
              style={!canSubmit ? { opacity: 0.6, cursor: 'not-allowed' } : undefined}
            >
              <Icon className="ti ti-check" /> {submitting ? 'Saving…' : 'Add Mapping'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
