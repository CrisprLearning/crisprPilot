import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import DateInput from '../components/DatePicker';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../lib/api';
import HeaderActions from '../components/HeaderActions';
import {
  listAttendanceRecords, listDailyAttendance, getMonthlyReport, sendParentNotification, listNotificationLog,
} from '../lib/attendanceApi';
import { fetchHolidays, holidayFor } from '../lib/holidaysApi';
import { usePermission } from '../lib/userStore';
import { listCandidates, listBatches, listCandidatesInBatches } from '../lib/icardApi';
import { searchInstructors } from '../lib/instructorsApi';
import { batchLabelWithJourney } from '../lib/prepJourneys';
import { listUsers } from '../lib/userAccountsApi';
import { listDefaultLocations } from '../lib/attendanceDefaultLocationApi';
import useDebouncedValue from '../hooks/useDebouncedValue';
import Icon from '../components/Icon';
import NoMatches from '../components/NoMatches';
import SearchBar from '../components/SearchBar';
import MoreFilters, { FilterField } from '../components/MoreFilters';
import Select from '../components/Select';
import { formatPhone } from '../lib/phone';
import { formatInstitute, instituteToday } from '../lib/instituteTime';
import { instituteLocale } from '../lib/localisation';
import { useToast } from '../lib/toast';

// Audience tabs for the calendar-view people picker (mirrors the Forms dispatch modal).
const AUDIENCES = [
  { key: 'STUDENTS', userType: 1, label: 'Students', icon: 'ti-user' },
  { key: 'INSTRUCTORS', userType: 2, label: 'Instructors', icon: 'ti-blackboard' },
  { key: 'MENTORS', userType: 3, label: 'Mentors', icon: 'ti-headphone-alt' },
  { key: 'STAFF', userType: 4, label: 'Staff', icon: 'ti-id-badge' },
];

const MAX_CALENDAR_PEOPLE = 5;

// Unified people search across the four audiences.
async function searchPeople(audienceKey, query) {
  const q = (query || '').trim();
  if (audienceKey === 'STUDENTS') {
    const resp = await listCandidates({ page: 1, size: 20, searchKey: q || undefined });
    return (resp?.data || []).map((c) => ({
      id: c.id, name: c.name || 'Unknown', detail: formatPhone(c, ['mobile', 'registeredMobile', 'communicationMobile'].find((key) => c[key]) || 'mobile'),
    }));
  }
  if (audienceKey === 'INSTRUCTORS') {
    const { items } = await searchInstructors({ page: 1, size: 20, searchKey: q });
    return (items || []).map((i) => ({ id: i.id, name: i.name || 'Unknown', detail: i.subject || i.specialization || '' }));
  }
  if (audienceKey === 'MENTORS') {
    const resp = await api.get('/admin/people/mentor/list', {
      params: { page: 1, size: 20, sortBy: 'name', searchKey: q || undefined },
    });
    return (resp.data?.data || []).map((m) => ({ id: m.id, name: m.name || 'Unknown', detail: m.specialization || '' }));
  }
  // STAFF
  const resp = await listUsers({ page: 1, size: 20, searchKey: q || undefined });
  return (resp?.data || []).map((u) => ({ id: u.id, name: u.name || 'Unknown', detail: u.email || '' }));
}

function monthGridCells(year, month) {
  const startDow = new Date(year, month - 1, 1).getDay(); // 0=Sun
  const daysInMonth = new Date(year, month, 0).getDate();
  const cells = [];
  for (let i = 0; i < startDow; i += 1) cells.push(null);
  for (let d = 1; d <= daysInMonth; d += 1) cells.push(d);
  return cells;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function firstName(name) {
  return String(name || '').trim().split(/\s+/)[0] || name || '—';
}

// Today and yesterday on the institute's calendar, "yyyy-mm-dd".
function todayStr() {
  return instituteToday();
}

function yesterdayStr() {
  return addDaysIso(instituteToday(), -1);
}

// Midnight of the institute's today as a browser-local Date, to compare with
// the calendar's `new Date(year, month - 1, day)` cells.
function instituteTodayMidnight() {
  const [year, month, day] = instituteToday().split('-').map(Number);
  return new Date(year, month - 1, day);
}

// The day list accepts at most this many days, both ends counted (the server refuses more).
const MAX_RANGE_DAYS = 92;

// "yyyy-mm-dd" plus n calendar days (worked in UTC so no timezone shifts the date).
function addDaysIso(iso, n) {
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// Latest "To" allowed for a "From": From plus 91 days.
function maxRangeEnd(from) {
  return from ? addDaysIso(from, MAX_RANGE_DAYS - 1) : undefined;
}

const PAGE_SIZE_OPTIONS = [20, 50, 100, 200];

const USER_TYPES = {
  1: 'Student',
  2: 'Instructor',
  3: 'Mentor',
  4: 'Staff',
};

function formatDateParts(year, month, day) {
  if (!year || !month || !day) return '—';
  const d = new Date(Number(year), Number(month) - 1, Number(day));
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(instituteLocale(), { day: '2-digit', month: 'short', year: 'numeric' });
}

// Render a date-input value ("2026-06-16") as "16 Jun, 2026".
function formatDateLabel(value) {
  if (!value) return '';
  const [year, month, day] = value.split('-').map(Number);
  return formatDateParts(year, month, day) === '—' ? '' : formatDateParts(year, month, day);
}

// Open the native date picker on click; block manual text entry on key down.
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

function toCSV(rows, columns) {
  const escape = (val) => {
    if (val == null) return '';
    const s = String(val);
    if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  };
  const header = columns.map((c) => escape(c.label)).join(',');
  const body = rows.map((r) => columns.map((c) => escape(c.value(r))).join(',')).join('\n');
  return `${header}\n${body}`;
}

function downloadCSV(filename, csv) {
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function apiErrorMessage(error, fallback) {
  const body = error?.response?.data;
  return body?.error?.message || body?.message || error?.message || fallback;
}

// ── Batch multi-select typeahead ──────────────────────────────────────────
// Used inside the Filter modal to pick one or more batches to filter records by.
function BatchMultiSelect({ batches, selectedIds, onChange, placeholder = 'All batches' }) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const boxRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    function onDown(e) { if (!boxRef.current?.contains(e.target)) { setOpen(false); setQuery(''); } }
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const byId = useMemo(() => {
    const m = {};
    batches.forEach((b) => { m[String(b.id)] = b; });
    return m;
  }, [batches]);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return batches;
    return batches.filter((b) => `${b.name || ''} ${b.description || ''}`.toLowerCase().includes(q));
  }, [batches, query]);

  function toggle(id) {
    const sid = String(id);
    onChange(selectedIds.includes(sid) ? selectedIds.filter((x) => x !== sid) : [...selectedIds, sid]);
  }

  // Closed-control summary label: "Multiple Batches" when >1, else the name.
  let summary = placeholder;
  let isPlaceholder = true;
  if (selectedIds.length === 1) {
    summary = byId[selectedIds[0]]?.name || `Batch ${selectedIds[0]}`;
    isPlaceholder = false;
  } else if (selectedIds.length > 1) {
    summary = `Multiple Batches (${selectedIds.length})`;
    isPlaceholder = false;
  }

  return (
    <div className="bms" ref={boxRef}>
      <style>{`
        .bms { position: relative; }
        .bms-control { display:flex; gap:8px; align-items:center; min-height:40px; padding:8px 12px; border:1px solid var(--line,#e2e8f0); border-radius:8px; background:var(--panel); cursor:pointer; }
        .bms-control .bms-label { flex:1; font-size:13px; color:var(--ink,#1e293b); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
        .bms-control .bms-label.placeholder { color:#94a3b8; }
        .bms-control .bms-caret { color:var(--muted); font-size:14px; transition:transform .15s; }
        .bms-control.open .bms-caret { transform:rotate(180deg); }
        .bms-control .bms-clear { border:none; background:none; color:#94a3b8; cursor:pointer; padding:0; display:flex; font-size:15px; line-height:1; }
        .bms-control .bms-clear:hover { color:var(--rose-55); }
        .bms-menu { position:absolute; top:calc(100% + 4px); left:0; right:0; background:var(--panel); border:1px solid var(--line,#e2e8f0); border-radius:8px; box-shadow:0 14px 38px rgba(0,0,0,0.12); z-index:60; overflow:hidden; }
        .bms-search { padding:8px; border-bottom:1px solid var(--line,#f0f5fa); }
        .bms-search input { width:100%; border:1px solid var(--line,#e2e8f0); border-radius:6px; padding:7px 10px; font-size:13px; outline:none; color:var(--ink,#1e293b); }
        .bms-list { max-height:220px; overflow:auto; }
        .bms-opt { padding:9px 12px; font-size:13px; color:var(--ink,#1e293b); cursor:pointer; display:flex; align-items:center; gap:9px; }
        .bms-opt:hover { background:var(--bg); }
        .bms-opt .bms-check { width:16px; height:16px; border:1.5px solid var(--blue-87); border-radius:4px; display:flex; align-items:center; justify-content:center; color:#fff; font-size:11px; flex-shrink:0; }
        .bms-opt.sel .bms-check { background:#005f73; border-color:#005f73; }
        .bms-empty { padding:12px; font-size:13px; color:var(--muted); text-align:center; }
      `}</style>
      <div className={`bms-control${open ? ' open' : ''}`} onClick={() => setOpen((o) => !o)}>
        <span className={`bms-label${isPlaceholder ? ' placeholder' : ''}`}>{summary}</span>
        {selectedIds.length > 0 && (
          <button type="button" className="bms-clear" aria-label="Clear" onClick={(e) => { e.stopPropagation(); onChange([]); }}>
            <Icon className="ti ti-x" />
          </button>
        )}
        <Icon className="ti ti-angle-down bms-caret" />
      </div>
      {open && (
        <div className="bms-menu">
          <div className="bms-search">
            <input
              type="text"
              value={query}
              autoFocus
              placeholder="Search batches…"
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <div className="bms-list">
            {matches.length === 0 ? (
              <div className="bms-empty">{batches.length === 0 ? 'Loading batches…' : 'No matching batches'}</div>
            ) : matches.map((b) => {
              const sel = selectedIds.includes(String(b.id));
              return (
                <div key={b.id} className={`bms-opt${sel ? ' sel' : ''}`} onClick={() => toggle(b.id)}>
                  <span className="bms-check">{sel && <Icon className="ti ti-check" />}</span>
                  {batchLabelWithJourney(b.name || `Batch ${b.id}`, b)}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

// Parents can be told about an absence on the day itself or up to this many days later (the API's limit).
const NOTIFY_MAX_DAYS_BACK = 7;

function daysAgo(n) {
  return addDaysIso(instituteToday(), -n);
}

const rowKey = (r) => `${r.date}|${r.userType}|${r.userId}|${r.batchId}`;

export default function OfflineAttendancePage() {
  const showToast = useToast();
  const navigate = useNavigate();
  const { can } = usePermission();
  // Admins see every batch; a class teacher (batches.own.view) only their own.
  const seesAll = can('attendance.view');
  const canNotify = can('attendance.notification.send') || can('attendance.own.notify');
  const canSeeLog = seesAll || can('attendance.notification.send') || can('batches.own.view');
  const [searchParams, setSearchParams] = useSearchParams();

  // Read the initial URL params once (lazy-init of the filter state below).
  const initialParams = useRef(null);
  if (initialParams.current === null) {
    const p = searchParams;
    initialParams.current = {
      search: p.get('search') || '',
      from: p.get('from') || '',
      to: p.get('to') || '',
      userType: p.get('userType') || '',
      status: ['present', 'absent', 'not_punched'].includes(p.get('status')) ? p.get('status') : '',
      location: p.get('location') || '',
      batches: p.get('batches') || p.get('batch') || '',
      page: Math.max(1, parseInt(p.get('page'), 10) || 1),
      size: PAGE_SIZE_OPTIONS.includes(parseInt(p.get('size'), 10)) ? parseInt(p.get('size'), 10) : 50,
    };
  }
  const init = initialParams.current;

  // Filters (mapped to /attendance-record/daily)
  const [search, setSearch] = useState(init.search);
  const debouncedSearch = useDebouncedValue(search);
  const [dateFrom, setDateFrom] = useState(() => init.from || todayStr()); // yyyy-mm-dd, defaults to today
  const [dateTo, setDateTo] = useState(() => init.to || init.from || todayStr());
  const [userTypeFilter, setUserTypeFilter] = useState(init.userType);
  const [statusFilter, setStatusFilter] = useState(init.status); // '' | present | absent
  const [locationId, setLocationId] = useState(init.location);
  const [batchFilterIds, setBatchFilterIds] = useState(() => (init.batches ? init.batches.split(',').filter(Boolean) : []));

  // Pagination
  const [page, setPage] = useState(init.page);
  const [pageSize, setPageSize] = useState(init.size);

  // Data
  const [records, setRecords] = useState([]);
  const [counts, setCounts] = useState({ present: 0, absent: 0, late: 0, notPunched: 0, total: 0 });
  // Institutional holidays of the listed range: [{ date, name, allCenters, locationIds }]
  const [holidays, setHolidays] = useState([]);
  // The offline batches in the list and whether each has timings: [{ batchId, batchName, set, attendanceCutoff }].
  const [batchTimings, setBatchTimings] = useState([]);
  const [showCutoffs, setShowCutoffs] = useState(false);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState(null);

  // Lookups
  const [locations, setLocations] = useState([]);
  const [batches, setBatches] = useState([]);

  const [showCalendar, setShowCalendar] = useState(false);
  const [showMonthlyReport, setShowMonthlyReport] = useState(false);
  const [showNotifyParents, setShowNotifyParents] = useState(false);

  // Absentees ticked for "Notify Parents": rowKey -> row
  const [picked, setPicked] = useState({});
  const [confirmNotify, setConfirmNotify] = useState(false);
  const [notifying, setNotifying] = useState(false);
  const [showLog, setShowLog] = useState(false);

  // Export dropdown
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [exporting, setExporting] = useState(false);
  const exportRef = useRef(null);

  // Tools dropdown (header)
  const [showToolsMenu, setShowToolsMenu] = useState(false);
  const toolsRef = useRef(null);

  // Date filter dropdown (Today / Yesterday / custom range)
  const [dateMenuOpen, setDateMenuOpen] = useState(false);
  const [pickingDate, setPickingDate] = useState(false);
  const [rangeClamped, setRangeClamped] = useState(false); // To was pulled in to keep the range within MAX_RANGE_DAYS
  const dateMenuRef = useRef(null);

  // ── Lookups: locations (filter) and batches (filter typeahead) ───────────
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const resp = await api.get('/admin/location/list', { params: { size: 100 } });
        if (!cancelled) {
          const rows = resp.data?.data || resp.data?.locations || resp.data || [];
          setLocations(Array.isArray(rows) ? rows : []);
        }
      } catch (_e) { /* the location filter just stays empty */ }
    })();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const resp = await listBatches({ page: 1, size: 200 });
        if (!cancelled) setBatches(Array.isArray(resp?.data) ? resp.data : []);
      } catch (_e) { if (!cancelled) setBatches([]); }
    })();
    return () => { cancelled = true; };
  }, []);

  const queryFilters = useMemo(() => ({
    dateFrom: dateFrom || dateTo || todayStr(),
    dateTo: dateTo || dateFrom || todayStr(),
    batchIds: batchFilterIds.length ? batchFilterIds.join(',') : undefined,
    locationId: locationId || undefined,
    userType: userTypeFilter || undefined,
    status: statusFilter || undefined,
    search: debouncedSearch.trim() || undefined,
  }), [dateFrom, dateTo, batchFilterIds, locationId, userTypeFilter, statusFilter, debouncedSearch]);

  // ── Load attendance ──────────────────────────────────────────────────────
  const loadRecords = useCallback(async (signal = { cancelled: false }) => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const resp = await listDailyAttendance({ ...queryFilters, page, size: pageSize });
      if (signal.cancelled) return;
      const rows = Array.isArray(resp?.data) ? resp.data : [];
      const meta = resp?.pagination || {};
      setRecords(rows);
      setCounts({ present: 0, absent: 0, late: 0, notPunched: 0, total: rows.length, ...(resp?.counts || {}) });
      setHolidays(Array.isArray(resp?.holidays) ? resp.holidays : []);
      setBatchTimings(Array.isArray(resp?.timings) ? resp.timings : []);
      setTotal(Number(meta.total ?? rows.length));
      setTotalPages(Number(meta.lastPage ?? 1));
    } catch (error) {
      if (signal.cancelled) return;
      setRecords([]);
      setCounts({ present: 0, absent: 0, late: 0, notPunched: 0, total: 0 });
      setHolidays([]);
      setBatchTimings([]);
      setTotal(0);
      setTotalPages(1);
      const msg = apiErrorMessage(error, 'Failed to load attendance.');
      setLoadError(msg);
      showToast('error', 'Could not load attendance', msg);
    } finally {
      if (!signal.cancelled) setIsLoading(false);
    }
  }, [queryFilters, page, pageSize, showToast]);

  useEffect(() => {
    const signal = { cancelled: false };
    const timer = setTimeout(() => loadRecords(signal), 250);
    return () => { signal.cancelled = true; clearTimeout(timer); };
  }, [loadRecords]);

  // Back to page 1 (and nothing ticked) whenever a filter changes.
  useEffect(() => { setPage(1); setPicked({}); }, [queryFilters, pageSize]);

  // Batches only apply to students; drop the batch filter for another user type.
  useEffect(() => {
    if (userTypeFilter !== '' && String(userTypeFilter) !== '1' && batchFilterIds.length) setBatchFilterIds([]);
  }, [userTypeFilter, batchFilterIds.length]);

  // ── Sync active filters → URL query params ────────────────────────────────
  useEffect(() => {
    const next = {};
    if (search) next.search = search;
    if (dateFrom) next.from = dateFrom;
    if (dateTo) next.to = dateTo;
    if (userTypeFilter) next.userType = userTypeFilter;
    if (statusFilter) next.status = statusFilter;
    if (locationId) next.location = String(locationId);
    if (batchFilterIds.length) next.batches = batchFilterIds.join(',');
    if (page > 1) next.page = String(page);
    if (pageSize !== 50) next.size = String(pageSize);
    setSearchParams(next, { replace: true });
  }, [search, dateFrom, dateTo, userTypeFilter, statusFilter, locationId, batchFilterIds, page, pageSize, setSearchParams]);

  // Close the menus on outside click / Escape.
  useEffect(() => {
    const menus = [
      [showExportMenu, exportRef, () => setShowExportMenu(false)],
      [showToolsMenu, toolsRef, () => setShowToolsMenu(false)],
      [dateMenuOpen, dateMenuRef, () => { setDateMenuOpen(false); setPickingDate(false); }],
    ].filter(([open]) => open);
    if (menus.length === 0) return undefined;
    function onDown(e) { menus.forEach(([, ref, close]) => { if (!ref.current?.contains(e.target)) close(); }); }
    function onKey(e) { if (e.key === 'Escape') menus.forEach(([, , close]) => close()); }
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [showExportMenu, showToolsMenu, dateMenuOpen]);

  const safePage = Math.min(page, totalPages);
  const showingStart = total === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const showingEnd = Math.min(safePage * pageSize, total);

  const selectedDate = dateFrom && dateFrom === dateTo ? dateFrom : '';
  const isCustomRange = !(selectedDate === todayStr() || selectedDate === yesterdayStr());
  const fmtShort = (s) => {
    if (!s) return '…';
    const d = new Date(`${s}T00:00:00`);
    if (Number.isNaN(d.getTime())) return s;
    return `${d.getDate()} ${d.toLocaleString('en-US', { month: 'short' })}`;
  };
  const dateLabel = (() => {
    if (selectedDate === todayStr()) return 'Today';
    if (selectedDate === yesterdayStr()) return 'Yesterday';
    if (selectedDate) {
      const d = new Date(`${selectedDate}T00:00:00`);
      if (!Number.isNaN(d.getTime())) return `${d.getDate()} ${d.toLocaleString('en-US', { month: 'short' })}, ${d.getFullYear()}`;
    }
    return `${fmtShort(dateFrom)} – ${fmtShort(dateTo)}`;
  })();
  function setDatePreset(value) {
    const day = value === 'yesterday' ? yesterdayStr() : todayStr();
    setDateFrom(day);
    setDateTo(day);
    setDateMenuOpen(false);
    setPickingDate(false);
  }

  // The date defaults to today; only count it as a filter when changed.
  const dateIsDefault = dateFrom === todayStr() && dateTo === todayStr();
  const activeFilterCount = (dateIsDefault ? 0 : 1) + (batchFilterIds.length ? 1 : 0) + (locationId ? 1 : 0)
    + (statusFilter ? 1 : 0) + (userTypeFilter ? 1 : 0);
  const hasActiveFilters = activeFilterCount > 0;

  function clearFilters() {
    setDateFrom(todayStr());
    setDateTo(todayStr());
    setUserTypeFilter('');
    setStatusFilter('');
    setLocationId('');
    setBatchFilterIds([]);
  }

  const exportColumns = useMemo(() => [
    { label: 'Date', value: (r) => formatDateLabel(r.date) },
    { label: 'Name', value: (r) => r.userName || '' },
    { label: 'User ID', value: (r) => r.userId ?? '' },
    { label: 'User Type', value: (r) => USER_TYPES[Number(r.userType)] || '' },
    { label: 'Batch', value: (r) => r.batchName || '' },
    { label: 'Location', value: (r) => r.locationName || '' },
    { label: 'Biometric ID', value: (r) => r.biometricKey || '' },
    { label: 'Check-In', value: (r) => (r.checkIn ? formatTime(r.checkIn) : '') },
    { label: 'Check-Out', value: (r) => (r.checkOut ? formatTime(r.checkOut) : '') },
    { label: 'Status', value: (r) => statusLabel(r) },
    { label: 'Punch-in cutoff', value: (r) => formatClock(r.cutoff) },
    { label: 'Holiday', value: (r) => r.holiday || '' },
  ], []);

  const rangeLabel = dateFrom === dateTo ? dateFrom : `${dateFrom}_to_${dateTo}`;

  // Export every row the current filters match (not only this page).
  async function exportRows(kind) {
    setShowExportMenu(false);
    setExporting(true);
    try {
      const resp = await listDailyAttendance({ ...queryFilters, exportAll: true });
      const rows = Array.isArray(resp?.data) ? resp.data : [];
      if (rows.length === 0) {
        showToast('info', 'Nothing to export', 'No attendance matches the current filters.');
        return;
      }
      if (kind === 'csv') {
        downloadCSV(`offline_attendance_${rangeLabel}.csv`, toCSV(rows, exportColumns));
        showToast('success', 'Export Ready', `${rows.length} row(s) downloaded as CSV.`);
      } else if (printRowsAsPDF(rows, `Offline Attendance — ${dateLabel}`, resp?.counts)) {
        showToast('success', 'Export Ready', 'Use your browser dialog to save as PDF.');
      }
    } catch (error) {
      showToast('error', 'Export failed', apiErrorMessage(error, 'Could not export attendance.'));
    } finally {
      setExporting(false);
    }
  }

  function printRowsAsPDF(rows, title, rowCounts) {
    const escapeHtml = (val) => String(val ?? '').replace(/[&<>"']/g, (c) => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));
    const filterBits = [
      batchFilterIds.length ? `Batch: ${batchFilterIds.map((id) => batches.find((b) => String(b.id) === String(id))?.name || id).join(', ')}` : '',
      locationId ? `Location: ${locations.find((l) => String(l.id) === String(locationId))?.name || locationId}` : '',
      statusFilter ? `Status: ${STATUS_LABELS[statusFilter]}` : '',
      userTypeFilter ? `User type: ${USER_TYPES[userTypeFilter]}` : '',
      search ? `Search: ${search}` : '',
    ].filter(Boolean).join(' · ');
    const head = exportColumns.map((c) => `<th>${escapeHtml(c.label)}</th>`).join('');
    const body = rows.map((r) => (
      `<tr class="${r.status}">${exportColumns.map((c) => `<td>${escapeHtml(c.value(r))}</td>`).join('')}</tr>`
    )).join('');
    const win = window.open('', '_blank');
    if (!win) {
      showToast('error', 'Popup blocked', 'Allow popups to export as PDF.');
      return false;
    }
    const tally = rowCounts
      ? ` · Present ${rowCounts.present} · Absent ${rowCounts.absent}${rowCounts.late ? ` (${rowCounts.late} punched in late)` : ''}${rowCounts.notPunched ? ` · Not punched in yet ${rowCounts.notPunched}` : ''}`
      : '';
    win.document.write(`<!doctype html><html><head><title>${escapeHtml(title)}</title>
      <style>
        body{font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#222;margin:24px;}
        h1{font-size:18px;margin:0 0 4px;}
        .meta{font-size:12px;color:#64748b;margin-bottom:16px;}
        table{border-collapse:collapse;width:100%;font-size:11px;}
        th,td{border:1px solid #cbd5e1;padding:6px 8px;text-align:left;}
        th{background:#f3f5f6;}
        tr.absent td:last-child{color:#b0123f;font-weight:600;}
        tr.present td:last-child{color:#146a62;font-weight:600;}
        @media print{@page{size:landscape;margin:10mm;}}
      </style></head><body>
      <h1>${escapeHtml(title)}</h1>
      <div class="meta">${filterBits ? `${escapeHtml(filterBits)}<br/>` : ''}Generated ${escapeHtml(formatInstitute(Date.now()))} · ${rows.length} row(s)${escapeHtml(tally)}</div>
      <table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>
      <script>window.onload=function(){window.print();}<\/script>
      </body></html>`);
    win.document.close();
    return true;
  }

  // A row can be ticked when it is a student's absence their parents have not
  // been told about yet, on a day recent enough to notify.
  const oldestNotifiable = daysAgo(NOTIFY_MAX_DAYS_BACK);
  const isNotifiable = (r) => r.status === 'absent' && Number(r.userType) === 1 && !r.parentNotifiedAt
    && r.date >= oldestNotifiable && r.date <= todayStr();
  const notifiableOnPage = records.filter(isNotifiable);
  const pickedRows = Object.values(picked);
  // Ticked students nobody can be told about: no parent linked, or the primary contact's number is not valid.
  const pickedSkipped = pickedRows.filter((r) => parentIssue(r));
  const pickedCanNotify = pickedRows.filter((r) => !parentIssue(r));
  const pickedNoParent = pickedSkipped.filter((r) => parentIssue(r) === 'none').length;
  const pickedBadNumber = pickedSkipped.length - pickedNoParent;
  const canOpenStudent = can('studentDetail.view');
  const allOnPagePicked = notifiableOnPage.length > 0 && notifiableOnPage.every((r) => picked[rowKey(r)]);

  function togglePick(r) {
    setPicked((cur) => {
      const next = { ...cur };
      if (next[rowKey(r)]) delete next[rowKey(r)]; else next[rowKey(r)] = r;
      return next;
    });
  }

  function togglePickPage() {
    setPicked((cur) => {
      const next = { ...cur };
      notifiableOnPage.forEach((r) => { if (allOnPagePicked) delete next[rowKey(r)]; else next[rowKey(r)] = r; });
      return next;
    });
  }

  // One request per day (the API takes one date), absentees grouped by batch.
  async function sendNotifications() {
    setNotifying(true);
    const byDate = {};
    pickedRows.forEach((r) => {
      byDate[r.date] = byDate[r.date] || {};
      (byDate[r.date][r.batchId] = byDate[r.date][r.batchId] || []).push(r.userId);
    });
    const results = [];
    const failures = [];
    for (const [date, batchesOfDay] of Object.entries(byDate)) {
      const [y, m, d] = date.split('-');
      try {
        const resp = await sendParentNotification({
          date: `${d}-${m}-${y}`,
          data: Object.entries(batchesOfDay).map(([batch, absentees]) => ({ batch: Number(batch), absentees })),
        });
        results.push(resp?.data || {});
      } catch (error) {
        failures.push(`${formatDateLabel(date)}: ${apiErrorMessage(error, 'not sent')}`);
      }
    }
    setNotifying(false);
    setConfirmNotify(false);
    setPicked({});
    if (failures.length) showToast('error', 'Some notifications were not sent', failures.join(' · '));
    if (results.length) {
      const summary = notifySummary(results);
      showToast(summary.notified ? 'success' : 'info', summary.notified ? 'Parents notified' : 'No parent was notified', summary.text);
    }
    loadRecords();
  }

  const locationOptions = useMemo(
    () => [...locations].sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''))),
    [locations],
  );

  return (
    <div className="quiz-attempt-report-page data-table-page">
      <style>{`
        .att-export-item{display:flex;align-items:center;gap:10px;width:100%;text-align:left;
          background:var(--panel);border:none;cursor:pointer;padding:11px 14px;font-size:13px;color:var(--ink);
          border-top:1px solid var(--bg);}
        .att-export-item:first-child{border-top:none;}
        .att-export-item:hover{background:var(--info-bg);}
        .att-export-item i{color:var(--muted);font-size:15px;width:18px;text-align:center;}
        .att-counts{display:flex;gap:8px;flex-wrap:wrap;margin:0 0 12px;}
        .att-count{display:inline-flex;align-items:center;gap:6px;padding:5px 12px;border-radius:999px;font-size:12px;font-weight:600;border:1px solid var(--line,#e2e8f0);background:var(--panel);color:var(--ink,#1e293b);cursor:pointer;}
        .att-count.on{border-color:var(--brand-ink);background:var(--info-bg);}
        .att-count .dot{width:8px;height:8px;border-radius:50%;}
        .att-count .dot.present{background:#146a62;}
        .att-count .dot.absent{background:#d1174a;}
        .att-count .dot.not_punched{background:#94a3b8;}
        .att-count small{font-weight:500;opacity:.8;}
        .status-pill.status-waiting{background:var(--panel-soft);color:var(--blue-45);}
        .att-late{display:block;margin-top:3px;font-size:11.5px;color:var(--danger);}
        .att-waiting{display:block;margin-top:3px;font-size:11.5px;color:var(--muted);}
        .att-cutoffs{display:grid;gap:14px;}
        .att-cutoffs section{padding:14px 16px;border:1px solid var(--teal-87);border-radius:10px;background:var(--brand-50);color:var(--brand-ink-deep);}
        .att-cutoffs section.warn{border-color:var(--amber-87);background:var(--amber-98);color:var(--warning);}
        .att-cutoffs h4{display:flex;align-items:center;gap:8px;margin:0 0 6px;font-size:14px;font-weight:700;color:inherit;}
        .att-cutoffs p{margin:0 0 10px;font-size:13px;line-height:1.5;}
        .att-cutoffs ul{display:grid;gap:8px;margin:0;padding:0;list-style:none;max-height:260px;overflow-y:auto;}
        .att-cutoffs li{display:flex;gap:12px;align-items:baseline;font-size:13px;line-height:1.5;}
        .att-cutoffs li b{flex:none;min-width:72px;font-variant-numeric:tabular-nums;}
        .att-holidays{display:flex;align-items:flex-start;gap:10px;margin:0 0 12px;padding:10px 14px;border:1px solid #f0c356;border-radius:10px;background:var(--amber-97);color:var(--warning);font-size:13px;line-height:1.45;}
        .att-holidays > i,.att-holidays > svg{flex-shrink:0;margin-top:2px;}
        .att-holidays ul{display:flex;flex-wrap:wrap;gap:4px 14px;margin:4px 0 0;padding:0;list-style:none;}
        .att-holidays li small{opacity:.85;}
        .att-holiday-tag{display:inline-block;margin-left:6px;padding:2px 8px;border:1px solid #f0c356;border-radius:999px;background:var(--amber-97);color:var(--warning);font-size:11px;font-weight:700;white-space:nowrap;max-width:180px;overflow:hidden;text-overflow:ellipsis;vertical-align:middle;}
        .att-pick{width:16px;height:16px;cursor:pointer;accent-color:#005f73;}
        .att-pick-col{width:36px;}
        .att-notified{display:block;margin-top:4px;font-size:11px;color:var(--success);white-space:nowrap;}
        .att-notified i{margin-right:3px;}
        .att-notified{white-space:normal;}
        .att-noparent{display:block;margin-top:4px;font-size:11px;color:var(--orange-56);}
        .att-noparent i{margin-right:3px;}
        .att-noparent a{color:var(--brand-ink);font-weight:600;text-decoration:underline;}
        .att-confirm-skip{display:flex;gap:8px;align-items:flex-start;margin:12px 0 0;padding:10px 12px;border-radius:8px;background:var(--amber-98);color:var(--warning);font-size:13px;line-height:1.45;}
        .att-confirm-skipped strong{color:var(--warning);}
        .att-confirm-skipped span{color:var(--orange-56);}
        .att-notify-bar{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:0 0 12px;padding:10px 14px;border:1px solid var(--rose-86b);background:var(--danger-bg);border-radius:10px;font-size:13px;color:var(--danger);}
        .att-notify-bar .grow{flex:1;min-width:200px;}
        .att-confirm-list{max-height:240px;overflow:auto;border:1px solid var(--line,#e2e8f0);border-radius:8px;margin-top:10px;}
        .att-confirm-list div{padding:7px 12px;border-top:1px solid var(--panel-soft);font-size:13px;display:flex;justify-content:space-between;gap:10px;}
        .att-confirm-list div:first-child{border-top:none;}
        .att-key{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;background:var(--bg);border-radius:5px;padding:2px 6px;}
      `}</style>

      {/* ── Standard Page Header ── */}
      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="fa fa-check-square-o" /></span>
          <div>
            <h2>Offline Attendance</h2>
            <p>Biometric attendance of offline batches: who was present, who was absent and who has not punched in yet each class day.</p>
          </div>
        </div>
        <HeaderActions
          actions={[
            seesAll && { key: 'notify', icon: 'fa-paper-plane', label: 'Notify Parents', onSelect: () => setShowNotifyParents(true) },
            canSeeLog && { key: 'log', icon: 'ti-history', label: 'Notification Log', onSelect: () => setShowLog(true) },
            seesAll && { key: 'report', icon: 'ti-download', label: 'Download Monthly Report', onSelect: () => setShowMonthlyReport(true) },
            seesAll && { key: 'calendar', icon: 'ti-calendar', label: 'Calendar View', onSelect: () => setShowCalendar(true) },
            batchTimings.length > 0 && { key: 'cutoffs', icon: 'ti-alarm-clock', label: 'Cutoff Timings', note: batchTimings.some((t) => !t.set) ? `Not set for ${batchTimings.filter((t) => !t.set).length} of ${batchTimings.length} batches` : 'When a student without a punch turns Absent', onSelect: () => setShowCutoffs(true) },
            seesAll && { key: 'mapping', icon: 'ti-settings', label: 'Attendance Mapping', onSelect: () => navigate('/attendance-mapping') },
            can('attendance.mapping.view') && { key: 'unmapped', icon: 'ti-help-alt', label: 'Unmapped Punches', onSelect: () => navigate('/attendance-mapping?view=unmapped') },
            seesAll && { key: 'locations', icon: 'ti-location-pin', label: 'Attendance Capture Locations', onSelect: () => navigate('/attendance-capture-location') },
          ]}
        />
      </div>

      {showCutoffs && (
        <CutoffTimingsModal timings={batchTimings} onClose={() => setShowCutoffs(false)} />
      )}
      {showCalendar && (
        <CalendarViewModal onClose={() => setShowCalendar(false)} showToast={showToast} />
      )}
      {showMonthlyReport && (
        <MonthlyReportModal onClose={() => setShowMonthlyReport(false)} showToast={showToast} />
      )}
      {showNotifyParents && (
        <NotifyParentsModal onClose={() => setShowNotifyParents(false)} showToast={showToast} />
      )}
      {showLog && (
        <NotificationLogDrawer onClose={() => setShowLog(false)} batches={batches} initialBatchIds={batchFilterIds} />
      )}
      {confirmNotify && (
        <div className="legacy-modal-backdrop active" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget && !notifying) setConfirmNotify(false); }}>
          <div className="legacy-modal-dialog" style={{ maxWidth: 520 }} role="dialog" aria-modal="true" aria-labelledby="att-confirm-title">
            <div className="legacy-modal-header">
              <h3 id="att-confirm-title"><Icon className="ti ti-send" /> Notify parents</h3>
              <button type="button" className="legacy-modal-close" disabled={notifying} onClick={() => setConfirmNotify(false)}><Icon className="ti ti-close" /></button>
            </div>
            <div className="legacy-modal-body">
              <p style={{ margin: 0, fontSize: 14 }}>
                {pickedCanNotify.length === 0
                  ? 'None of the ticked students has a parent who can be notified.'
                  : `The primary contact of ${pickedCanNotify.length === 1 ? 'this student' : `these ${pickedCanNotify.length} students`} will get an absence message on WhatsApp.`}
                {' '}Each parent is told at most once per student per day, and every message is kept in the notification log.
              </p>
              {pickedSkipped.length > 0 && (
                <div className="att-confirm-skip" role="note">
                  <Icon className="ti ti-alert" />
                  <span>
                    <strong>{pickedSkipped.length} of {pickedRows.length} will be skipped</strong>
                    {pickedNoParent > 0 ? ` — ${pickedNoParent} ${pickedNoParent === 1 ? 'has' : 'have'} no parent linked` : ''}
                    {pickedBadNumber > 0 ? `${pickedNoParent > 0 ? ',' : ' —'} ${pickedBadNumber} ${pickedBadNumber === 1 ? 'has' : 'have'} a primary contact without a valid mobile number` : ''}
                    . Nothing is logged for them, so they can be notified later today once a parent is linked on the student's page.
                  </span>
                </div>
              )}
              <div className="att-confirm-list">
                {[...pickedRows].sort((a, b) => (a.date === b.date ? String(a.userName).localeCompare(String(b.userName)) : b.date.localeCompare(a.date))).map((r) => (
                  <div key={rowKey(r)} className={parentIssue(r) ? 'att-confirm-skipped' : ''}>
                    <strong>{r.userName || `ID ${r.userId}`}</strong>
                    <span>
                      {formatDateLabel(r.date)} · {r.batchName || 'Batch'} · {parentIssue(r) === 'none' ? 'Skipped: no parent linked'
                        : parentIssue(r) === 'number' ? 'Skipped: no valid parent number'
                          : `to ${r.parentContact.name}${r.parentContact.mobile ? ` (${r.parentContact.mobile})` : ''}`}
                    </span>
                  </div>
                ))}
              </div>
            </div>
            <div className="legacy-modal-footer">
              <button type="button" className="legacy-btn legacy-btn-default" disabled={notifying} onClick={() => setConfirmNotify(false)}>Cancel</button>
              <button type="button" className="legacy-btn legacy-btn-success" disabled={notifying || pickedCanNotify.length === 0} onClick={sendNotifications}>
                <Icon className="ti ti-send" /> {notifying ? 'Sending…' : `Notify ${pickedCanNotify.length} parent${pickedCanNotify.length === 1 ? '' : 's'}`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Filter bar ── */}
      <div className="filter-bar" style={{ flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
        <style>{`
          .fb-date-menu { position:relative; }
          .fb-date-btn { display:flex; align-items:center; justify-content:space-between; gap:8px; min-width:150px; padding:9px 12px; border:1px solid var(--line,#e2e8f0); border-radius:8px; background:var(--panel); font-size:13px; font-weight:600; color:var(--ink,#1e293b); cursor:pointer; outline:none; }
          .fb-date-btn.active { border-color:var(--brand-ink); }
          .fb-date-lbl { display:flex; align-items:center; gap:6px; }
          .fb-date-lbl i { color:var(--muted); font-size:14px; }
          .fb-date-pop { position:absolute; top:calc(100% + 4px); left:0; z-index:40; min-width:200px; background:var(--panel); border:1px solid var(--line,#e2e8f0); border-radius:8px; box-shadow:0 8px 20px rgba(0,0,0,0.12); overflow:hidden; }
          .fb-date-opt { display:flex; align-items:center; justify-content:space-between; width:100%; padding:9px 14px; border:none; background:var(--panel); color:var(--ink-2); font-size:13px; text-align:left; cursor:pointer; }
          .fb-date-opt:hover { background:var(--bg); }
          .fb-date-opt.on { background:var(--brand-100); font-weight:600; }
          .fb-date-opt.on i { color:var(--brand-ink); font-size:12px; }
          .fb-date-opt-custom { border-top:1px solid var(--panel-soft); }
          .fb-batch { width:240px; max-width:100%; }
          .fb-select { min-width:150px; }
        `}</style>
        <SearchBar style={{ width: 260, maxWidth: '100%' }} value={search} onChange={setSearch} placeholder="Search name, ID or biometric ID…" aria-label="Search attendance" />
        <div ref={dateMenuRef} className="fb-date-menu">
          <button type="button" className={`fb-date-btn${dateIsDefault ? '' : ' active'}`} onClick={() => setDateMenuOpen((o) => !o)}>
            <span className="fb-date-lbl"><Icon className="ti ti-calendar" /> {dateLabel}</span>
            <Icon className={`ti ti-chevron-${dateMenuOpen ? 'up' : 'down'}`} style={{ fontSize: 12 }} />
          </button>
          {dateMenuOpen && (
            <div className="fb-date-pop">
              {[{ key: 'today', label: 'Today' }, { key: 'yesterday', label: 'Yesterday' }].map((o) => {
                const isOn = selectedDate === (o.key === 'today' ? todayStr() : yesterdayStr());
                return (
                  <button key={o.key} type="button" className={`fb-date-opt${isOn ? ' on' : ''}`} onClick={() => setDatePreset(o.key)}>
                    {o.label}
                    {isOn && <Icon className="ti ti-check" />}
                  </button>
                );
              })}
              <button type="button" className={`fb-date-opt fb-date-opt-custom${isCustomRange ? ' on' : ''}`} onClick={() => setPickingDate(true)}>
                Select date or range
                {isCustomRange && <Icon className="ti ti-check" />}
              </button>
              {(pickingDate || isCustomRange) && (
                <div style={{ padding: '10px 14px', borderTop: '1px solid var(--panel-soft)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <label style={{ fontSize: 11, fontWeight: 600, color: 'var(--muted)' }}>From
                    <DateInput
                      type="date"
                      value={dateFrom}
                      max={todayStr()}
                      onChange={(e) => {
                        const v = e.target.value;
                        setDateFrom(v);
                        const limit = maxRangeEnd(v);
                        if (!dateTo || v > dateTo) { setDateTo(v); setRangeClamped(false); }
                        else if (limit && dateTo > limit) { setDateTo(limit); setRangeClamped(true); }
                        else setRangeClamped(false);
                      }}
                      style={{ width: '100%', marginTop: 3, padding: '6px 10px', borderRadius: 6, border: '1px solid var(--blue-87)', fontSize: 13, color: 'var(--ink-2)', cursor: 'pointer' }}
                    />
                  </label>
                  <label style={{ fontSize: 11, fontWeight: 600, color: 'var(--muted)' }}>To
                    <DateInput
                      type="date"
                      value={dateTo}
                      min={dateFrom || undefined}
                      max={maxRangeEnd(dateFrom)}
                      onChange={(e) => {
                        const v = e.target.value;
                        const limit = maxRangeEnd(dateFrom);
                        if (v && limit && v > limit) { setDateTo(limit); setRangeClamped(true); }
                        else { setDateTo(v); setRangeClamped(false); }
                      }}
                      style={{ width: '100%', marginTop: 3, padding: '6px 10px', borderRadius: 6, border: '1px solid var(--blue-87)', fontSize: 13, color: 'var(--ink-2)', cursor: 'pointer' }}
                    />
                  </label>
                  {rangeClamped
                    ? <span role="status" style={{ fontSize: 11, color: 'var(--orange-56)', fontWeight: 600 }}>A range can be at most {MAX_RANGE_DAYS} days, so To was moved to {formatDateLabel(maxRangeEnd(dateFrom))}.</span>
                    : <span style={{ fontSize: 11, color: '#94a3b8' }}>Up to {MAX_RANGE_DAYS} days. Same From and To = a single date.</span>}
                  <button
                    type="button"
                    className="crispr-btn crispr-btn-primary"
                    style={{ alignSelf: 'flex-end', padding: '5px 12px', fontSize: 12 }}
                    onClick={() => { setDateMenuOpen(false); setPickingDate(false); }}
                  >
                    Apply
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
        {(userTypeFilter === '' || String(userTypeFilter) === '1') && (
          <div className="fb-batch">
            <BatchMultiSelect batches={batches} selectedIds={batchFilterIds} onChange={setBatchFilterIds} placeholder="All batches" />
          </div>
        )}
        <MoreFilters active={[seesAll && locationId, statusFilter, seesAll && userTypeFilter]} onClear={clearFilters}>
          <FilterField label="Status">
            <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} aria-label="Status">
              <option value="">All statuses</option>
              <option value="present">Present</option>
              <option value="not_punched">Not punched in yet</option>
              <option value="absent">Absent</option>
            </Select>
          </FilterField>
          {seesAll && (
            <FilterField label="User type">
              <Select value={userTypeFilter} onChange={(e) => setUserTypeFilter(e.target.value)} aria-label="User type">
                <option value="">All user types</option>
                {Object.entries(USER_TYPES).map(([val, label]) => (
                  <option key={val} value={val}>{label}s</option>
                ))}
              </Select>
            </FilterField>
          )}
          {seesAll && (
            <FilterField label="Location">
              <Select value={locationId} onChange={(e) => setLocationId(e.target.value)} aria-label="Location">
                <option value="">All locations</option>
                {locationOptions.map((l) => (
                  <option key={l.id} value={String(l.id)}>{l.centerName ? `${l.name} (${l.centerName})` : l.name}</option>
                ))}
              </Select>
            </FilterField>
          )}
        </MoreFilters>
        {hasActiveFilters && (
          <button type="button" className="filter-clear-btn" onClick={clearFilters}>
            <Icon className="ti ti-reload" /> Clear
          </button>
        )}
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 10, alignItems: 'center' }}>
          <div ref={exportRef} style={{ position: 'relative' }}>
            <button
              type="button"
              className="qar-btn-export"
              disabled={exporting || isLoading || total === 0}
              onClick={() => setShowExportMenu((o) => !o)}
            >
              <Icon className={`ti ${exporting ? 'ti-reload' : 'ti-download'}`} /> {exporting ? 'Exporting…' : 'Export List'}
            </button>
            {showExportMenu && (
              <div style={{
                position: 'absolute', top: 'calc(100% + 6px)', right: 0, minWidth: 220,
                background: 'var(--panel)', border: '1px solid var(--line)', borderRadius: 8,
                boxShadow: '0 14px 38px rgba(0,0,0,0.12)', zIndex: 50, overflow: 'hidden',
              }}>
                <button type="button" className="att-export-item" onClick={() => exportRows('pdf')}>
                  <Icon className="ti ti-file-text" /> Export as PDF
                </button>
                <button type="button" className="att-export-item" onClick={() => exportRows('csv')}>
                  <Icon className="ti ti-file-spreadsheet" /> Export as CSV
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {!loadError && (
        <div className="att-counts" role="group" aria-label="Status totals">
          <button type="button" className={`att-count${statusFilter === '' ? ' on' : ''}`} onClick={() => setStatusFilter('')}>
            All {counts.total}
          </button>
          <button type="button" className={`att-count${statusFilter === 'present' ? ' on' : ''}`} onClick={() => setStatusFilter(statusFilter === 'present' ? '' : 'present')}>
            <span className="dot present" /> Present {statusFilter && statusFilter !== 'present' ? '–' : counts.present}
          </button>
          {(counts.notPunched > 0 || statusFilter === 'not_punched') && (
            <button type="button" className={`att-count${statusFilter === 'not_punched' ? ' on' : ''}`} title="No punch yet, and the batch's attendance notifying time has not passed" onClick={() => setStatusFilter(statusFilter === 'not_punched' ? '' : 'not_punched')}>
              <span className="dot not_punched" /> Not punched in yet {statusFilter && statusFilter !== 'not_punched' ? '–' : counts.notPunched}
            </button>
          )}
          <button type="button" className={`att-count${statusFilter === 'absent' ? ' on' : ''}`} onClick={() => setStatusFilter(statusFilter === 'absent' ? '' : 'absent')}>
            <span className="dot absent" /> Absent {statusFilter && statusFilter !== 'absent' ? '–' : counts.absent}
            {(!statusFilter || statusFilter === 'absent') && counts.late > 0 ? <small> ({counts.late} punched in late)</small> : null}
          </button>
        </div>
      )}

      {!loadError && holidays.length > 0 && (
        <div className="att-holidays" role="note" aria-label="Institutional holidays in this range">
          <Icon className="ti ti-calendar-x" />
          <div>
            <strong>{holidays.length === 1 ? 'Institutional holiday' : 'Institutional holidays'} in this range.</strong>
            {' '}Not a class day at the centre: nobody is marked Absent, and anyone who came in is still listed Present.
            <ul>
              {holidays.slice(0, 8).map((h) => (
                <li key={`${h.date}-${h.name}-${h.allCenters ? 'all' : h.locationIds.join('-')}`}>
                  <b>{formatDateLabel(h.date)}</b> — {h.name}{' '}
                  <small>({h.allCenters ? 'all centres' : h.locationIds.map((id) => locationOptions.find((l) => String(l.id) === String(id))?.name || `centre #${id}`).join(', ')})</small>
                </li>
              ))}
              {holidays.length > 8 ? <li>+{holidays.length - 8} more</li> : null}
            </ul>
          </div>
        </div>
      )}

      {canNotify && !loadError && (counts.absent > 0 || pickedRows.length > 0) && statusFilter !== 'present' && (
        <div className="att-notify-bar" role="region" aria-label="Notify parents">
          <Icon className="ti ti-info-circle" />
          <span className="grow">
            {pickedRows.length
              ? `${pickedRows.length} absentee${pickedRows.length === 1 ? '' : 's'} ticked. Untick anyone you know has a reason (left early, on leave…).`
              : `Tick the absent students whose parents should be told. Absences from the last ${NOTIFY_MAX_DAYS_BACK} days can be notified.`}
          </span>
          {pickedRows.length > 0 && (
            <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setPicked({})}>Clear</button>
          )}
          <button type="button" className="legacy-btn legacy-btn-success" disabled={pickedRows.length === 0} onClick={() => setConfirmNotify(true)}>
            <Icon className="ti ti-send" /> Notify Parents{pickedRows.length ? ` (${pickedRows.length})` : ''}
          </button>
        </div>
      )}

      {/* ── Table ── */}
      {isLoading && records.length === 0 ? (
        <div className="students-table-container">
          <table className="students-table thead-loading">
            <thead>
              <tr>{TABLE_HEADINGS.map((h) => <th key={h}>{h}</th>)}</tr>
            </thead>
            <tbody>
              {Array.from({ length: 8 }, (_, i) => (
                <tr key={`sk-${i}`}>
                  {TABLE_HEADINGS.map((h) => <td key={h}><div className="table-skeleton medium" /></td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : records.length > 0 ? (
        <div className="students-table-container" style={isLoading ? { opacity: 0.6 } : undefined}>
          <table className="students-table">
            <thead>
              <tr>
                {canNotify && (
                  <th className="att-pick-col">
                    <input
                      type="checkbox"
                      className="att-pick"
                      checked={allOnPagePicked}
                      disabled={notifiableOnPage.length === 0}
                      onChange={togglePickPage}
                      aria-label="Tick every absentee on this page"
                      title={notifiableOnPage.length ? 'Tick every absentee on this page' : 'No absentee on this page can be notified'}
                    />
                  </th>
                )}
                {TABLE_HEADINGS.map((h) => <th key={h}>{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {records.map((r) => (
                <tr key={`${r.date}-${r.userType}-${r.userId}-${r.batchId}-${r.status}`}>
                  {canNotify && (
                    <td className="att-pick-col">
                      {isNotifiable(r) && (
                        <input
                          type="checkbox"
                          className="att-pick"
                          checked={!!picked[rowKey(r)]}
                          onChange={() => togglePick(r)}
                          aria-label={`Notify the parents of ${r.userName || r.userId}`}
                        />
                      )}
                    </td>
                  )}
                  <td>{formatDateLabel(r.date)}</td>
                  <td>
                    <div className="qar-user-cell">
                      <strong>{r.userName || '—'}</strong>
                      <span className="qar-user-id">
                        {Number(r.userType) === 1 ? '' : `${USER_TYPES[Number(r.userType)] || 'User'} · `}ID: {r.userId}
                      </span>
                    </div>
                  </td>
                  <td>{r.batchName || '—'}</td>
                  <td>{r.locationName || '—'}</td>
                  <td>{r.biometricKey ? <span className="att-key">{r.biometricKey}</span> : '—'}</td>
                  <td className="qar-datetime">{formatTime(r.checkIn)}</td>
                  <td className="qar-datetime">{formatTime(r.checkOut)}</td>
                  <td>
                    <span className={`status-pill ${r.status === 'present' ? 'status-active' : r.status === 'not_punched' ? 'status-waiting' : 'status-danger'}`}>
                      {STATUS_LABELS[r.status] || 'Absent'}
                    </span>
                    {r.late ? <span className="att-late">Punched {formatClock(clockOf(r.checkIn))}, after the {formatClock(r.cutoff)} cutoff</span> : null}
                    {r.status === 'not_punched' && r.cutoff ? <span className="att-waiting">Absent if no punch by {formatClock(r.cutoff)}</span> : null}
                    {r.holiday ? <span className="att-holiday-tag" title={`Institutional holiday: ${r.holiday}`}>Holiday · {r.holiday}</span> : null}
                    {r.parentNotifiedAt && (
                      <span className="att-notified" title={`Notified ${formatTime(r.parentNotifiedAt)}${r.parentNotifiedBy ? ` by ${r.parentNotifiedBy}` : ''}`}>
                        <Icon className="ti ti-check" />
                        {r.parentNotifiedTo
                          ? `Notified ${r.parentNotifiedTo.name}${r.parentNotifiedTo.mobile ? ` (${r.parentNotifiedTo.mobile})` : ''}`
                          : 'Parent notified'}
                        {r.parentNotifiedBy ? ` · by ${r.parentNotifiedBy}` : ''}
                      </span>
                    )}
                    {!r.parentNotifiedAt && Number(r.userType) === 1 && r.status !== 'present' && parentIssue(r) && (
                      <span className="att-noparent" title="Absence alerts go to the student's primary contact. This student has nobody who can be notified.">
                        <Icon className="ti ti-alert" />
                        {parentIssue(r) === 'none' ? 'No parent linked' : `${r.parentContact.name}'s number is not valid`}
                        {canOpenStudent && (
                          <>
                            {' · '}
                            <a href={`/student-360?id=${encodeURIComponent(r.userId)}`} onClick={(e) => { e.preventDefault(); navigate(`/student-360?id=${encodeURIComponent(r.userId)}`); }}>
                              {parentIssue(r) === 'none' ? 'Link a parent' : 'Open student'}
                            </a>
                          </>
                        )}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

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
                  <button key={p} type="button" className={`pagination-btn${safePage === p ? ' active' : ''}`} onClick={() => setPage(p)}>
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
        <div className="qar-empty-state" role="alert">
          <Icon className="ti ti-alert" />
          <h4>Could not load attendance</h4>
          <p>{loadError}</p>
          <button type="button" className="qar-btn-export" style={{ marginTop: 12 }} onClick={() => loadRecords()}>
            <Icon className="ti ti-reload" /> Retry
          </button>
        </div>
      ) : (
        <div className="qar-empty-state">
          <Icon className="ti ti-search" />
          <h4>No attendance for {dateLabel.toLowerCase() === 'today' ? 'today' : dateLabel}</h4>
          {hasActiveFilters || search
            ? <NoMatches what="attendance records" search={search} filtered={hasActiveFilters} onClearSearch={() => setSearch('')} onClearFilters={clearFilters} />
            : <p>Nobody has punched in at a biometric device yet. Students in offline batches show as absent once anyone in their batch is present.</p>}
        </div>
      )}
    </div>
  );
}

// ── Notify Parents: who was told, who was skipped and why ───────────────────
// A student's absence alert goes to their primary contact (the one linked
// parent who is messaged). `parentContact` on a daily row is that parent, or
// null when no parent is linked; canNotify is false when their number is not valid.
const parentIssue = (r) => (!r.parentContact ? 'none' : r.parentContact.canNotify === false ? 'number' : '');

// Adds up the `data` of one or more send-parent-notification responses.
function notifySummary(results) {
  const sum = (key) => results.reduce((total, data) => total + (Array.isArray(data?.[key]) ? data[key].length : 0), 0);
  const notified = results.reduce((total, data) => total + Number(data?.notified || 0), 0);
  const counts = {
    notified,
    already: sum('alreadyNotifiedIds'),
    noParent: sum('noParentIds'),
    badNumber: sum('invalidParentMobileIds'),
    notEligible: sum('notEligibleIds'),
    holiday: sum('holidayIds'),
  };
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const skipped = [
    counts.noParent && `${plural(counts.noParent, 'student has', 'students have')} no parent linked`,
    counts.badNumber && `${plural(counts.badNumber, 'student\'s', 'students\'')} primary contact has no valid mobile number`,
    counts.already && `${plural(counts.already, 'was', 'were')} already notified for that day`,
    counts.notEligible && `${plural(counts.notEligible, 'is', 'are')} not absent that day or not an active student`,
    counts.holiday && `${plural(counts.holiday, 'is', 'are')} on a holiday`,
  ].filter(Boolean);
  const skippedTotal = counts.noParent + counts.badNumber + counts.already + counts.notEligible + counts.holiday;
  const text = `${notified === 0 ? 'No parent was notified' : `${plural(notified, 'parent', 'parents')} notified`}.${
    skipped.length ? ` Skipped ${skippedTotal}: ${skipped.join('; ')}.` : ''}${
    counts.noParent + counts.badNumber ? ' Link a parent with a valid number on the student\'s page, then notify again.' : ''}`;
  return { ...counts, skippedTotal, text };
}

// ── Notification Log: audit of parent absence notifications (drawer) ─────────
// Admins see every batch; a class teacher sees their own (the API scopes it).
function NotificationLogDrawer({ onClose, batches, initialBatchIds }) {
  const [dateFrom, setDateFrom] = useState(() => daysAgo(30));
  const [dateTo, setDateTo] = useState(() => todayStr());
  const [batchIds, setBatchIds] = useState(initialBatchIds || []);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search);
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [lastPage, setLastPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const size = 25;

  useEffect(() => {
    function onKey(e) { if (e.key === 'Escape') onClose(); }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => { setPage(1); }, [dateFrom, dateTo, batchIds, debouncedSearch]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    listNotificationLog({
      dateFrom: dateFrom || undefined, dateTo: dateTo || undefined, batchIds, search: debouncedSearch.trim() || undefined, page, size,
    }).then((resp) => {
      if (cancelled) return;
      setRows(Array.isArray(resp?.data) ? resp.data : []);
      setTotal(Number(resp?.pagination?.total || 0));
      setLastPage(Number(resp?.pagination?.lastPage || 1));
    }).catch((e) => {
      if (!cancelled) { setRows([]); setTotal(0); setError(apiErrorMessage(e, 'Could not load the notification log.')); }
    }).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [dateFrom, dateTo, batchIds, debouncedSearch, page]);

  const formatSent = (ms) => {
    return formatInstitute(ms, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) || '—';
  };

  return (
    <div className="legacy-modal-backdrop active is-drawer drawer-wide" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <style>{`
        .anl-filters { display:flex; flex-wrap:wrap; gap:10px; align-items:flex-end; margin-bottom:14px; }
        .anl-filters label { display:flex; flex-direction:column; gap:4px; font-size:11px; font-weight:600; color:var(--muted); }
        .anl-filters input[type=date] { padding:8px 10px; border-radius:8px; border:1px solid var(--line,#e2e8f0); font-size:13px; color:var(--ink-2); }
        .anl-table { width:100%; border-collapse:collapse; font-size:13px; }
        .anl-table th { text-align:left; font-size:11px; text-transform:uppercase; letter-spacing:.03em; color:var(--muted); padding:8px 10px; border-bottom:1px solid var(--line,#e2e8f0); background:var(--surface-sunken); position:sticky; top:0; }
        .anl-table td { padding:9px 10px; border-bottom:1px solid var(--panel-soft); vertical-align:top; color:var(--ink); }
        .anl-sub { display:block; font-size:11px; color:var(--muted); }
        .anl-route { display:inline-block; padding:2px 8px; border-radius:999px; font-size:11px; font-weight:600; background:var(--info-bg); color:var(--brand-ink); }
        .anl-route.automated { background:var(--panel-soft); color:var(--ink-2); }
        .anl-empty { padding:28px 10px; text-align:center; color:var(--muted); font-size:13px; }
        .anl-pager { display:flex; justify-content:space-between; align-items:center; margin-top:12px; font-size:12px; color:var(--muted); }
      `}</style>
      <div className="legacy-modal-dialog" role="dialog" aria-modal="true" aria-labelledby="anl-title">
        <div className="legacy-modal-header">
          <h3 id="anl-title"><Icon className="ti ti-history" /> Parent Notification Log</h3>
          <button type="button" className="legacy-modal-close" onClick={onClose} aria-label="Close"><Icon className="ti ti-close" /></button>
        </div>
        <div className="legacy-modal-body">
          <p style={{ margin: '0 0 12px', fontSize: 13, color: 'var(--muted)' }}>
            Students whose parents were told about an absence: the day, who sent it and when.
          </p>
          <div className="anl-filters">
            <label>Absent from
              <DateInput type="date" value={dateFrom} max={dateTo || undefined} onChange={(e) => setDateFrom(e.target.value)} />
            </label>
            <label>To
              <DateInput type="date" value={dateTo} min={dateFrom || undefined} onChange={(e) => setDateTo(e.target.value)} />
            </label>
            <div style={{ width: 220 }}>
              <BatchMultiSelect batches={batches} selectedIds={batchIds} onChange={setBatchIds} placeholder="All batches" />
            </div>
            <SearchBar style={{ width: 200 }} value={search} onChange={setSearch} placeholder="Student name or ID…" aria-label="Search students" />
          </div>

          {error ? (
            <div className="anl-empty">{error}</div>
          ) : (
            <div style={{ opacity: loading ? 0.6 : 1 }}>
              <table className="anl-table">
                <thead>
                  <tr><th>Absent on</th><th>Student</th><th>Batch</th><th>Notified</th><th>Via</th></tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id}>
                      <td>{formatDateLabel(r.date)}</td>
                      <td><strong>{r.studentName || '—'}</strong><span className="anl-sub">ID: {r.studentId}</span></td>
                      <td>{r.batchName || '—'}</td>
                      <td>{formatSent(r.sentAt)}<span className="anl-sub">{r.route === 'automated' ? 'Scheduled' : `by ${r.sentByName || 'an admin'}`}</span></td>
                      <td><span className={`anl-route ${r.route}`}>{r.route === 'automated' ? 'Automatic' : 'Manual'}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!loading && rows.length === 0 && <div className="anl-empty">No parent notifications in this period.</div>}
            </div>
          )}

          <div className="anl-pager">
            <span>{total} notification{total === 1 ? '' : 's'}</span>
            <span style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="pagination-btn" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}><Icon className="ti ti-angle-left" /> Previous</button>
              <button type="button" className="pagination-btn" disabled={page >= lastPage} onClick={() => setPage((p) => p + 1)}>Next <Icon className="ti ti-angle-right" /></button>
            </span>
          </div>
        </div>
        <div className="legacy-modal-footer">
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}

const TABLE_HEADINGS = ['Date', 'Name', 'Batch', 'Location', 'Biometric ID', 'Check-In', 'Check-Out', 'Status'];

// Epoch ms (or s) → "09:35 AM"
const STATUS_LABELS = { present: 'Present', absent: 'Absent', not_punched: 'Not punched in yet' };

// "09:00" as "9:00 am"; '' for no time.
function formatClock(clock) {
  const match = /^(\d{1,2}):(\d{2})/.exec(String(clock || ''));
  if (!match) return '';
  const hour = Number(match[1]);
  return `${hour % 12 === 0 ? 12 : hour % 12}:${match[2]} ${hour < 12 ? 'am' : 'pm'}`;
}

// A punch (epoch ms) as its institute clock time "HH:MM", the timezone attendance is decided in.
function clockOf(epochMs) {
  if (!epochMs) return '';
  return formatInstitute(epochMs, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }, 'en-GB');
}

// A row's status in words, for exports: a late punch is an absence that says when.
function statusLabel(r) {
  if (r.late) return `Absent (punched ${formatClock(clockOf(r.checkIn))}, after the ${formatClock(r.cutoff)} cutoff)`;
  return STATUS_LABELS[r.status] || 'Absent';
}

// Batches with timings grouped by cutoff: [[cutoff, [batch names]], ...], earliest first.
function cutoffGroups(timings) {
  const groups = new Map();
  timings.filter((t) => t.set).forEach((t) => groups.set(t.attendanceCutoff, [...(groups.get(t.attendanceCutoff) || []), t.batchName]));
  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b));
}

// Header menu → Cutoff Timings: the punch-in cutoff of each batch in view, and
// the batches that have no timings yet.
function CutoffTimingsModal({ timings, onClose }) {
  const groups = cutoffGroups(timings);
  const unset = timings.filter((t) => !t.set);
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="legacy-modal-backdrop active" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="legacy-modal-dialog" style={{ maxWidth: 560 }} role="dialog" aria-modal="true" aria-labelledby="att-cutoffs-title" data-testid="att-cutoffs">
        <div className="legacy-modal-header">
          <h3 id="att-cutoffs-title"><Icon className="ti ti-alarm-clock" /> Cutoff Timings</h3>
          <button type="button" className="legacy-modal-close" aria-label="Close" onClick={onClose}><Icon className="ti ti-close" /></button>
        </div>
        <div className="legacy-modal-body att-cutoffs">
          {groups.length > 0 ? (
            <section>
              <h4>Punch-in cutoff (attendance notifying time)</h4>
              <p>On a class day a student who has not punched in by the cutoff is Absent, and a punch after it still counts as absent. Until the cutoff, students without a punch show as “Not punched in yet”.</p>
              <ul>
                {groups.map(([cutoff, names]) => <li key={cutoff}><b>{formatClock(cutoff)}</b><span>{names.join(', ')}</span></li>)}
              </ul>
            </section>
          ) : null}
          {unset.length > 0 ? (
            <section className="warn">
              <h4><Icon className="ti ti-alert" /> Timings are not set for {unset.length === 1 ? 'this batch' : `${unset.length} batches`}</h4>
              <p>There, a day counts as a class day once the first student punches in, everyone else is Absent from that moment, and there is no cutoff. Set them under Batches → Batch Timings.</p>
              <ul>
                <li><span>{unset.map((t) => t.batchName).join(', ')}</span></li>
              </ul>
            </section>
          ) : null}
        </div>
        <div className="legacy-modal-footer">
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}

function formatTime(value) {
  const num = Number(value);
  if (!value || !Number.isFinite(num) || num <= 0) return '—';
  return formatInstitute(num < 1e11 ? num * 1000 : num, { hour: '2-digit', minute: '2-digit' }) || '—';
}

// ── Calendar View: pick people (≤5) + a month, then show a presence calendar ──
function CalendarViewModal({ onClose, showToast, locationName }) {
  const [view, setView] = useState('select'); // 'select' | 'calendar'
  const [monthDate, setMonthDate] = useState(() => instituteToday().slice(0, 7));

  const [audience, setAudience] = useState('STUDENTS');
  const [search, setSearch] = useState('');
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [selected, setSelected] = useState([]); // [{ uid, id, userType, name }]

  const [loadingCal, setLoadingCal] = useState(false);
  // uid -> { [day]: { status: 'present' | 'absent', rows: [daily rows] } }
  const [calData, setCalData] = useState({});
  // uid -> { [day]: holiday name } — institutional holidays of that person's centre
  const [holData, setHolData] = useState({});
  // uid -> { [day]: true } — class days of a student's batches on which they were in none of them
  const [notInData, setNotInData] = useState({});
  const [openDay, setOpenDay] = useState(null);

  useEffect(() => {
    function onKey(e) { if (e.key === 'Escape') onClose(); }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Debounced people search for the active audience tab.
  useEffect(() => {
    if (view !== 'select') return undefined;
    let cancelled = false;
    setSearching(true);
    const t = setTimeout(async () => {
      try {
        const rows = await searchPeople(audience, search);
        if (!cancelled) setResults(rows);
      } catch (_e) {
        if (!cancelled) setResults([]);
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 300);
    return () => { cancelled = true; clearTimeout(t); };
  }, [audience, search, view]);

  const userTypeFor = (key) => AUDIENCES.find((a) => a.key === key)?.userType;

  function togglePerson(p) {
    const userType = userTypeFor(audience);
    const uid = `${userType}:${p.id}`;
    // Decide outside the state updater: an updater runs during render, and a
    // toast there updates the page while this modal renders (React warning).
    const isSelected = selected.some((x) => x.uid === uid);
    if (!isSelected && selected.length >= MAX_CALENDAR_PEOPLE) {
      showToast('info', 'Limit reached', `You can select up to ${MAX_CALENDAR_PEOPLE} people.`);
      return;
    }
    setSelected((cur) => {
      if (cur.some((x) => x.uid === uid)) return cur.filter((x) => x.uid !== uid);
      if (cur.length >= MAX_CALENDAR_PEOPLE) return cur;
      return [...cur, { uid, id: p.id, userType, name: p.name }];
    });
  }

  const selectedUids = useMemo(() => new Set(selected.map((s) => s.uid)), [selected]);

  async function showCalendar() {
    if (selected.length === 0) {
      showToast('info', 'Nobody selected', 'Pick at least one person.');
      return;
    }
    setLoadingCal(true);
    try {
      const [y, m] = monthDate.split('-');
      const last = new Date(Number(y), Number(m), 0).getDate();
      const entries = await Promise.all(selected.map(async (p) => {
        const resp = await listDailyAttendance({
          dateFrom: `${monthDate}-01`, dateTo: `${monthDate}-${String(last).padStart(2, '0')}`,
          userType: p.userType, userId: p.id, exportAll: true,
        });
        const byDay = {};
        (resp?.data || []).forEach((r) => {
          const day = Number(String(r.date).slice(8, 10));
          // Over a person's batches: present beats absent beats not punched in yet.
          const rank = { not_punched: 1, absent: 2, present: 3 };
          const cur = byDay[day] || { status: r.status, rows: [] };
          cur.rows.push(r);
          if ((rank[r.status] || 0) > (rank[cur.status] || 0)) cur.status = r.status;
          byDay[day] = cur;
        });
        const holidays = {};
        (resp?.personHolidays || []).forEach((h) => { holidays[Number(String(h.date).slice(8, 10))] = h.name || 'Holiday'; });
        const notIn = {};
        (resp?.personNotInBatch || []).forEach((date) => { notIn[Number(String(date).slice(8, 10))] = true; });
        return [p.uid, byDay, holidays, notIn];
      }));
      setCalData(Object.fromEntries(entries.map(([uid, byDay]) => [uid, byDay])));
      setHolData(Object.fromEntries(entries.map(([uid, , holidays]) => [uid, holidays])));
      setNotInData(Object.fromEntries(entries.map(([uid, , , notIn]) => [uid, notIn])));
      setOpenDay(null);
      setView('calendar');
    } catch (error) {
      const msg = apiErrorMessage(error, 'Could not load attendance.');
      showToast('error', 'Failed to load', msg);
    } finally {
      setLoadingCal(false);
    }
  }

  const [y, m] = monthDate.split('-');
  const year = Number(y); const month = Number(m);
  const cells = monthGridCells(year, month);
  const monthLabel = new Date(year, month - 1, 1).toLocaleDateString(instituteLocale(), { month: 'long', year: 'numeric' });
  const todayMidnight = instituteTodayMidnight();

  // First names, unless two selected people share one: then full names.
  const firstNames = selected.map((s) => firstName(s.name));
  const labelOf = (s) => (firstNames.filter((f) => f === firstName(s.name)).length > 1 ? s.name : firstName(s.name));

  // The institutional holiday of a person's centre on a day (its name), if any.
  const holidayOf = (s, d) => holData[s.uid]?.[d] || null;
  // The holiday to print on a day's cell: the one the selected people share, else the first.
  const dayHoliday = (d) => selected.map((s) => holidayOf(s, d)).find(Boolean) || null;
  const holidayForAll = (d) => selected.length > 0 && selected.every((s) => holidayOf(s, d));

  // present | holiday (an institutional holiday, not a class day) | absent (a
  // class day they missed) | not_in_batch (a class day before they joined or
  // after they left: neither present nor absent) | off (non-student, no
  // punch) | none (no class that day, or a future day). A punch on a holiday
  // still shows as present.
  function dayState(s, d) {
    const cellDate = new Date(year, month - 1, d);
    const entry = cellDate > todayMidnight ? null : calData[s.uid]?.[d];
    if (entry?.status === 'present') return 'present';
    if (holidayOf(s, d)) return 'holiday';
    if (cellDate > todayMidnight) return 'none';
    if (entry) return entry.status;
    if (notInData[s.uid]?.[d]) return 'not_in_batch';
    return Number(s.userType) === 1 ? 'none' : 'off';
  }

  function downloadCalendarPDF() {
    const esc = (val) => String(val ?? '').replace(/[&<>"']/g, (c) => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));
    const dow = WEEKDAYS.map((w) => `<th>${w}</th>`).join('');
    const rowsHtml = [];
    for (let i = 0; i < cells.length; i += 7) {
      const week = cells.slice(i, i + 7).map((d) => {
        if (d == null) return '<td class="empty"></td>';
        const people = selected.map((s) => {
          const state = dayState(s, d);
          return state === 'none' ? '' : `<div class="row"><span class="dot ${state}"></span>${esc(labelOf(s))}</div>`;
        }).join('');
        const holiday = dayHoliday(d);
        return `<td class="${holidayForAll(d) ? 'holiday' : ''}"><div class="num">${d}</div>${holiday ? `<div class="hol">${esc(holiday)}</div>` : ''}${people}</td>`;
      }).join('');
      rowsHtml.push(`<tr>${week}</tr>`);
    }
    const win = window.open('', '_blank');
    if (!win) { showToast('error', 'Popup blocked', 'Allow popups to download the calendar PDF.'); return; }
    win.document.write(`<!doctype html><html><head><title>Attendance Calendar — ${esc(monthLabel)}</title>
      <style>
        body{font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#1e293b;margin:20px;}
        h1{font-size:18px;margin:0 0 2px;}
        .sub{font-size:12px;color:#64748b;margin-bottom:6px;}
        .people{font-size:12px;color:#1e293b;margin-bottom:14px;}
        .legend{font-size:12px;color:#64748b;margin-bottom:10px;display:flex;gap:18px;}
        .legend .dot{display:inline-block;margin-right:6px;}
        table{border-collapse:collapse;width:100%;table-layout:fixed;}
        th{font-size:11px;text-transform:uppercase;color:#64748b;padding:6px 0;border-bottom:1px solid #e2e8f0;}
        td{border:1px solid #e2e8f0;vertical-align:top;height:88px;padding:5px;font-size:11px;}
        td.empty{border:none;}
        .num{font-weight:700;font-size:12px;margin-bottom:3px;}
        .row{display:flex;align-items:center;gap:5px;margin-bottom:2px;}
        .dot{width:9px;height:9px;border-radius:50%;flex-shrink:0;}
        .dot.present{background:#146a62;}
        .dot.absent{background:#d1174a;}
        .dot.not_punched{background:#fff;border:1.5px solid #94a3b8;box-sizing:border-box;}
        .dot.off{background:#cbd5e1;}
        .dot.not_in_batch{background:#fff;border:1.5px dashed #cbd5e1;box-sizing:border-box;}
        .dot.holiday{background:#f59e0b;border-radius:2px;}
        td.holiday{background:#fff4d6;-webkit-print-color-adjust:exact;print-color-adjust:exact;}
        .hol{font-size:10px;font-weight:700;color:#7a4b00;margin-bottom:3px;}
        @media print{@page{size:landscape;margin:12mm;}}
      </style></head><body>
      <h1>Attendance Calendar — ${esc(monthLabel)}</h1>
      <div class="legend">
        <span><span class="dot present"></span>Present</span>
        <span><span class="dot absent"></span>Absent</span>
        <span><span class="dot holiday"></span>Holiday (not a class day)</span>
        <span><span class="dot not_in_batch"></span>Not in batch (before joining or after leaving)</span>
        <span><span class="dot off"></span>No punch (staff / instructors)</span>
        <span>Blank = no class</span>
      </div>
      <table><thead><tr>${dow}</tr></thead><tbody>${rowsHtml.join('')}</tbody></table>
      <script>window.onload=function(){window.print();}<\/script>
      </body></html>`);
    win.document.close();
    showToast('success', 'Calendar Ready', 'Use your browser dialog to save as PDF.');
  }

  return (
    <div className="legacy-modal-backdrop active is-drawer drawer-xl" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <style>{`
        .att-cal-tabs { display:flex; gap:6px; flex-wrap:wrap; margin-bottom:14px; }
        .att-cal-tab { display:inline-flex; align-items:center; gap:6px; padding:7px 12px; border:1px solid var(--line,#e2e8f0); border-radius:8px; background:var(--panel); cursor:pointer; font-size:12px; font-weight:600; color:var(--ink,#1e293b); }
        .att-cal-tab.active { background:var(--brand,#005f73); border-color:var(--brand,#005f73); color:#fff; }
        .att-cal-list { max-height:280px; overflow-y:auto; border:1px solid var(--line); border-radius:10px; }
        .att-cal-person { display:flex; align-items:center; gap:12px; padding:10px 14px; border-bottom:1px solid var(--panel-soft); cursor:pointer; }
        .att-cal-person:last-child { border-bottom:none; }
        .att-cal-person:hover { background:var(--surface-sunken); }
        .att-cal-check { width:18px; height:18px; border:1.5px solid var(--blue-87); border-radius:5px; display:inline-flex; align-items:center; justify-content:center; flex-shrink:0; color:#fff; font-size:11px; }
        .att-cal-check.on { background:#005f73; border-color:#005f73; }
        .att-cal-name { font-weight:600; font-size:14px; color:var(--ink); }
        .att-cal-detail { font-size:12px; color:var(--muted); }
        .att-cal-chips { display:flex; flex-wrap:wrap; gap:6px; margin-top:12px; }
        .att-cal-chip { display:inline-flex; align-items:center; gap:6px; background:var(--panel-soft); border-radius:14px; padding:4px 10px; font-size:12px; color:var(--ink); }
        .att-cal-chip i { cursor:pointer; color:var(--muted); }
        .att-cal-grid { display:grid; grid-template-columns:repeat(7,1fr); gap:6px; }
        .att-cal-dow { text-align:center; font-weight:700; font-size:11px; color:var(--muted); text-transform:uppercase; padding:4px 0; }
        .att-cal-day { border:1px solid var(--line,#e2e8f0); border-radius:8px; min-height:84px; padding:6px; background:var(--panel); display:flex; flex-direction:column; gap:3px; }
        .att-cal-day.empty { border:none; background:transparent; }
        .att-cal-daynum { font-weight:700; font-size:12px; color:var(--ink); }
        .att-cal-row { display:flex; align-items:center; gap:5px; font-size:11px; color:var(--ink); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; min-width:0; }
        .att-cal-dot { width:9px; height:9px; border-radius:50%; flex-shrink:0; }
        .att-cal-dot.present { background:#146a62; }
        .att-cal-dot.absent { background:#d1174a; }
        .att-cal-dot.not_punched { background:var(--panel); border:1.5px solid #94a3b8; box-sizing:border-box; }
        .att-cal-dot.off { background:var(--blue-87); }
        .att-cal-dot.not_in_batch { background:var(--panel); border:1.5px dashed var(--blue-87); box-sizing:border-box; }
        .att-cal-dot.holiday { background:#f59e0b; border-radius:2px; }
        .att-cal-day.is-holiday { background:var(--amber-97); border-color:#f0c356; }
        .att-cal-day.is-holiday:disabled { opacity:1; }
        .att-cal-holiday { font-size:11px; font-weight:700; line-height:1.2; color:var(--warning); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; min-width:0; }
        .att-cal-holiday-pill { background:var(--amber-97); color:var(--warning); border:1px solid #f0c356; }
        button.att-cal-day { cursor:pointer; text-align:left; font:inherit; }
        button.att-cal-day:hover { border-color:var(--brand-ink); }
        .att-cal-day.open { border-color:var(--brand-ink); box-shadow:0 0 0 2px rgba(0,96,115,.15); }
        .att-cal-detail-card { margin-top:14px; border:1px solid var(--line,#e2e8f0); border-radius:10px; padding:12px 14px; background:var(--surface-sunken); }
        .att-cal-detail-card h4 { margin:0 0 8px; font-size:14px; color:var(--ink); }
        .att-cal-detail-row { display:flex; flex-wrap:wrap; gap:6px 14px; align-items:center; font-size:12px; color:var(--ink); padding:6px 0; border-top:1px solid var(--line-soft); }
        .att-cal-detail-row:first-of-type { border-top:none; }
        .att-cal-detail-row strong { min-width:120px; }
        .att-cal-legend { display:flex; flex-wrap:wrap; gap:6px 16px; align-items:center; font-size:12px; color:var(--muted); margin-bottom:12px; }
      `}</style>
      <div className="legacy-modal-dialog" style={{ maxWidth: view === 'calendar' ? 920 : 560 }} role="dialog" aria-modal="true">
        <div className="legacy-modal-header">
          <h3>
            <Icon className="ti ti-calendar" /> Calendar View
            {view === 'calendar' ? ` — ${monthLabel}` : ''}
          </h3>
          <button type="button" className="legacy-modal-close" onClick={onClose}><Icon className="ti ti-close" /></button>
        </div>

        {view === 'select' ? (
          <div className="cv-modal-form form-modal">
            <div className="legacy-modal-body">
              <div className="asset-form-section">
                <div className="asset-form-section-title"><Icon className="ti ti-calendar" /> Month &amp; Year</div>
                <div className="asset-form-grid">
                  <label className="field-cell full-span">
                    <div className="float-field float-always">
                      <DateInput
                        type="month"
                        className="float-control"
                        value={monthDate}
                        onChange={(e) => setMonthDate(e.target.value)}
                        onClick={openDatePicker}
                      />
                      <span className="float-label">Month &amp; Year</span>
                    </div>
                  </label>
                </div>
              </div>

              <div className="asset-form-section">
                <div className="asset-form-section-title"><Icon className="ti ti-user" /> Select People</div>
                <div className="att-cal-tabs">
                  {AUDIENCES.map((a) => (
                    <button
                      key={a.key}
                      type="button"
                      className={`att-cal-tab${audience === a.key ? ' active' : ''}`}
                      onClick={() => { setAudience(a.key); setSearch(''); setSelected([]); }}
                    >
                      <Icon className={`ti ${a.icon}`} /> {a.label}
                    </button>
                  ))}
                </div>

                <SearchBar style={{ marginBottom: 12 }} value={search} onChange={setSearch} aria-label="Search" placeholder={`Search ${AUDIENCES.find((a) => a.key === audience)?.label.toLowerCase()}…`} />

                <div className="att-cal-list">
                  {searching ? (
                    <div style={{ padding: '14px', color: 'var(--muted)', fontSize: 13, textAlign: 'center' }}>Searching…</div>
                  ) : results.length === 0 ? (
                    <div style={{ padding: '14px', color: 'var(--muted)', fontSize: 13, textAlign: 'center' }}>No people found.</div>
                  ) : results.map((p) => {
                    const uid = `${userTypeFor(audience)}:${p.id}`;
                    const checked = selectedUids.has(uid);
                    return (
                      <div key={uid} className="att-cal-person" onClick={() => togglePerson(p)}>
                        <span className={`att-cal-check${checked ? ' on' : ''}`}>{checked && <Icon className="ti ti-check" />}</span>
                        <div>
                          <div className="att-cal-name">{p.name}</div>
                          {p.detail ? <div className="att-cal-detail">{p.detail} · ID: {p.id}</div> : <div className="att-cal-detail">ID: {p.id}</div>}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {selected.length > 0 && (
                  <div className="att-cal-chips">
                    {selected.map((s) => (
                      <span key={s.uid} className="att-cal-chip">
                        {s.name}
                        <Icon className="ti ti-close" onClick={() => setSelected((cur) => cur.filter((x) => x.uid !== s.uid))} />
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <div className="legacy-modal-footer">
              <span style={{ marginRight: 'auto', fontSize: 13, color: 'var(--muted)', fontWeight: 600 }}>
                {selected.length}/{MAX_CALENDAR_PEOPLE} selected
              </span>
              <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose}>Cancel</button>
              <button
                type="button"
                className="legacy-btn legacy-btn-success"
                disabled={selected.length === 0 || loadingCal}
                onClick={showCalendar}
              >
                <Icon className="ti ti-calendar" /> {loadingCal ? 'Loading…' : 'Show Calendar'}
              </button>
            </div>
          </div>
        ) : (
          <div className="cv-modal-form form-modal">
            <div className="legacy-modal-body">
              <div className="att-cal-legend">
                <span><span className="att-cal-dot present" style={{ display: 'inline-block', marginRight: 6 }} />Present</span>
                <span><span className="att-cal-dot absent" style={{ display: 'inline-block', marginRight: 6 }} />Absent (also a punch after the cutoff)</span>
                <span><span className="att-cal-dot not_punched" style={{ display: 'inline-block', marginRight: 6 }} />Not punched in yet</span>
                <span><span className="att-cal-dot holiday" style={{ display: 'inline-block', marginRight: 6 }} />Holiday (not a class day)</span>
                <span><span className="att-cal-dot not_in_batch" style={{ display: 'inline-block', marginRight: 6 }} />Not in batch (before joining or after leaving)</span>
                <span><span className="att-cal-dot off" style={{ display: 'inline-block', marginRight: 6 }} />No punch (staff / instructors)</span>
                <span>Blank = no class</span>
                <span style={{ marginLeft: 'auto' }}>Click a date for details</span>
              </div>
              <div className="att-cal-grid">
                {WEEKDAYS.map((w) => <div key={w} className="att-cal-dow">{w}</div>)}
                {cells.map((d, idx) => {
                  if (d == null) return <div key={`e-${idx}`} className="att-cal-day empty" />;
                  const cellDate = new Date(year, month - 1, d);
                  const isFuture = cellDate > todayMidnight;
                  const holiday = dayHoliday(d);
                  return (
                    <button
                      key={d}
                      type="button"
                      className={`att-cal-day${openDay === d ? ' open' : ''}${holidayForAll(d) ? ' is-holiday' : ''}`}
                      disabled={isFuture}
                      onClick={() => setOpenDay(openDay === d ? null : d)}
                      aria-label={`Details for ${d} ${monthLabel}${holiday ? ` — holiday: ${holiday}` : ''}`}
                      title={holiday ? `Holiday: ${holiday}` : undefined}
                    >
                      <div className="att-cal-daynum">{d}</div>
                      {holiday ? <div className="att-cal-holiday">{holiday}</div> : null}
                      {selected.map((s) => {
                        const state = dayState(s, d);
                        if (state === 'none') return null;
                        return (
                          <div key={s.uid} className="att-cal-row">
                            <span className={`att-cal-dot ${state}`} />
                            {labelOf(s)}
                          </div>
                        );
                      })}
                    </button>
                  );
                })}
              </div>
              {openDay != null && (
                <div className="att-cal-detail-card">
                  <h4>{formatDateParts(year, month, openDay)}</h4>
                  {selected.map((s) => {
                    const state = dayState(s, openDay);
                    const rows = calData[s.uid]?.[openDay]?.rows || [];
                    const presentRows = rows.filter((r) => r.status === 'present');
                    const label = { present: 'Present', absent: 'Absent', not_punched: 'Not punched in yet', holiday: 'Holiday', not_in_batch: 'Not in batch', off: 'No punch', none: 'No class' }[state];
                    const holiday = holidayOf(s, openDay);
                    return (
                      <div key={s.uid} className="att-cal-detail-row">
                        <strong>{s.name}</strong>
                        <span className={`status-pill ${state === 'present' ? 'status-active' : state === 'absent' ? 'status-danger' : state === 'not_punched' ? 'status-waiting' : state === 'holiday' ? 'att-cal-holiday-pill' : ''}`}>{label}</span>
                        {holiday ? <span>{state === 'present' ? `Came in on a holiday: ${holiday}` : holiday}</span> : null}
                        {presentRows.map((r) => (
                          <span key={`${r.batchId}-${r.locationId}`}>
                            In {formatTime(r.checkIn)}{r.checkOut ? ` · Out ${formatTime(r.checkOut)}` : ''}
                            {r.locationName ? ` · ${r.locationName}` : ''}
                            {r.batchName ? ` · ${r.batchName}` : ''}
                          </span>
                        ))}
                        {(state === 'absent' || state === 'not_punched') && rows.map((r) => (
                          <span key={`a-${r.batchId}`}>
                            {r.batchName || 'Batch'}{r.locationName ? ` · ${r.locationName}` : ''}
                            {r.late ? ` · punched ${formatClock(clockOf(r.checkIn))}, after the ${formatClock(r.cutoff)} cutoff` : ''}
                            {r.status === 'not_punched' && r.cutoff ? ` · absent if no punch by ${formatClock(r.cutoff)}` : ''}
                          </span>
                        ))}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
            <div className="legacy-modal-footer">
              <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setView('select')}>
                <Icon className="ti ti-angle-left" /> Back
              </button>
              <div style={{ display: 'flex', gap: 10 }}>
                <button type="button" className="legacy-btn legacy-btn-default" onClick={downloadCalendarPDF}>
                  <Icon className="ti ti-download" /> Download PDF
                </button>
                <button type="button" className="legacy-btn legacy-btn-success" onClick={onClose}>Done</button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ── Monthly Report: pick a month + a batch of people, download a compact ──────
// day-matrix PDF (rows = people, columns = days, green=present / red=absent).
const MAX_REPORT_PEOPLE = 100;

const REPORT_CRITERIA = [
  { value: 'instructors', label: 'All Instructors', icon: 'ti-blackboard', userType: 2 },
  { value: 'staff', label: 'All Staff', icon: 'ti-id-badge', userType: 4 },
  { value: 'mentors', label: 'All Mentors', icon: 'ti-headphone-alt', userType: 3 },
  { value: 'students', label: 'All Students', icon: 'ti-user', userType: 1 },
  { value: 'students_batchwise', label: 'Students - Batchwise', icon: 'ti-layers', userType: 1 },
];

// Resolve each batch's configured default attendance location(s) from the
// /attendance-capture-location mappings. Returns { [batchId]: { anyLocation, names[] } }.
async function fetchBatchDefaultLocations(batchIds) {
  const wanted = new Set((batchIds || []).map(String));
  const out = {};
  if (wanted.size === 0) return out;
  try {
    // location id -> name (for records that only carry locationIds)
    const nameById = {};
    try {
      const lresp = await api.get('/admin/location/list', { params: { size: 100 } });
      const rows = lresp.data?.data || lresp.data?.locations || lresp.data || [];
      (Array.isArray(rows) ? rows : []).forEach((l) => {
        nameById[String(l.id ?? l.code)] = l.name || l.title || l.code;
      });
    } catch (_e) { /* names fall back to ids */ }

    let page = 1;
    for (let i = 0; i < 25; i += 1) {
      const resp = await listDefaultLocations({ subjectType: 'batch', userType: 1, page, size: 200 });
      const records = resp?.data || [];
      records.forEach((r) => {
        const sid = String(r.subjectId ?? '');
        if (!wanted.has(sid)) return;
        let names = [];
        if (Array.isArray(r.locations) && r.locations.length) {
          names = r.locations.map((l) => l.name || l.title || nameById[String(l.id)] || `#${l.id}`);
        } else if (Array.isArray(r.locationIds)) {
          names = r.locationIds.map((id) => nameById[String(id)] || `#${id}`);
        }
        out[sid] = { anyLocation: !!r.anyLocation, names };
      });
      const last = resp?.pagination?.lastPage || 1;
      if (page >= last || records.length === 0) break;
      page += 1;
    }
  } catch (_e) { /* silent — header just omits location info */ }
  return out;
}

function MonthlyReportModal({ onClose, showToast }) {
  const [monthValue, setMonthValue] = useState(() => instituteToday().slice(0, 7));

  const [criteria, setCriteria] = useState('students_batchwise');
  const [building, setBuilding] = useState(false);

  // Batchwise mode
  const [batches, setBatches] = useState([]);
  const [batchIds, setBatchIds] = useState([]);
  const [batchSearch, setBatchSearch] = useState('');
  const [loadingBatches, setLoadingBatches] = useState(false);

  useEffect(() => {
    function onKey(e) { if (e.key === 'Escape') onClose(); }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const needBatches = criteria === 'students_batchwise';

  useEffect(() => {
    if (!needBatches) return undefined;
    let cancelled = false;
    setLoadingBatches(true);
    (async () => {
      try {
        const resp = await listBatches({ page: 1, size: 200 });
        if (!cancelled) setBatches(resp?.data || []);
      } catch (_e) {
        if (!cancelled) setBatches([]);
      } finally {
        if (!cancelled) setLoadingBatches(false);
      }
    })();
    return () => { cancelled = true; };
  }, [needBatches]);

  const filteredBatches = useMemo(() => {
    const q = batchSearch.trim().toLowerCase();
    if (!q) return batches;
    return batches.filter((b) => `${b.name || ''} ${b.description || ''}`.toLowerCase().includes(q));
  }, [batches, batchSearch]);

  function toggleBatch(id) {
    setBatchIds((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  }

  const allBatchesSelected = filteredBatches.length > 0
    && filteredBatches.every((b) => batchIds.includes(b.id));

  function toggleSelectAllBatches() {
    const ids = filteredBatches.map((b) => b.id);
    setBatchIds((cur) => (
      allBatchesSelected
        ? cur.filter((id) => !ids.includes(id))
        : Array.from(new Set([...cur, ...ids]))
    ));
  }

  // Resolve the selected criteria into [{ uid, id, userType, name }].
  async function gatherPeople() {
    const out = [];
    const push = (id, userType, name) => out.push({ uid: `${userType}:${id}`, id, userType, name: name || 'Unknown' });

    if (criteria === 'students_batchwise') {
      if (batchIds.length === 0) return out;
      const resp = await listCandidatesInBatches(batchIds);
      const rows = Array.isArray(resp) ? resp : (resp?.data || []);
      const batchNameById = {};
      batches.forEach((b) => { batchNameById[String(b.id)] = b.name; });
      rows.forEach((c) => {
        const bid = String(c.batchId ?? c.batch?.id ?? '');
        const bname = c.batchName || c.batch?.name || batchNameById[bid] || (bid ? `Batch ${bid}` : 'Batch');
        out.push({ uid: `1:${c.id}`, id: c.id, userType: 1, name: c.name || 'Unknown', batchId: bid, batchName: bname });
      });
    } else if (criteria === 'students') {
      const resp = await listCandidates({ page: 1, size: 500 });
      (resp?.data || []).forEach((c) => push(c.id, 1, c.name));
    } else if (criteria === 'instructors') {
      const { items } = await searchInstructors({ page: 1, size: 200, searchKey: '' });
      (items || []).forEach((i) => push(i.id, 2, i.name));
    } else if (criteria === 'mentors') {
      const resp = await api.get('/admin/people/mentor/list', { params: { page: 1, size: 200, sortBy: 'name' } });
      (resp.data?.data || []).forEach((m) => push(m.id, 3, m.name));
    } else if (criteria === 'staff') {
      const resp = await listUsers({ page: 1, size: 200 });
      (resp?.data || []).forEach((u) => push(u.id, 4, u.name));
    }
    const seen = new Set();
    return out.filter((p) => (seen.has(p.uid) ? false : seen.add(p.uid)));
  }

  // Build the report as { groups: [{ title, note, rows }], days, workingNote }.
  // Each row: { name, biometricKey, workingDays, present, absent, percentage, daily: { [d]: 'P'|'A'|'L'|'N'|'H'|'-'|null } }.
  // '-' is a class day on which the student was not in the batch (before they
  // joined or after they left); `membership` says when ("Joined …" / "Left on …").
  // Batchwise reads the server's per-batch summary (class days = days someone in
  // the batch punched in, institutional holidays of its centre left out); the
  // other criteria count every elapsed day except the all-centres holidays.
  // H = holiday: not a working day, neither present nor absent.
  async function buildReport(year, month) {
    const daysInMonth = new Date(year, month, 0).getDate();
    const days = Array.from({ length: daysInMonth }, (_, i) => i + 1);

    if (criteria === 'students_batchwise') {
      const [reports, defaultLocByBatch] = await Promise.all([
        Promise.all(batchIds.map((batchId) => getMonthlyReport({ batchId, year, month }))),
        fetchBatchDefaultLocations(batchIds),
      ]);
      const groups = reports.filter(Boolean).map((rep) => {
        const loc = defaultLocByBatch[String(rep.batch?.id)];
        let note = `${rep.workingDays} class day${rep.workingDays === 1 ? '' : 's'}`;
        note += rep.timings?.set ? ` · punch in by ${formatClock(rep.timings.attendanceCutoff)}` : ' · no batch timings';
        if (loc) note += loc.anyLocation ? ' · any location' : (loc.names.length ? ` · at ${loc.names.join(', ')}` : '');
        const holidays = rep.holidays || [];
        if (holidays.length) note += ` · holidays: ${holidays.map((h) => `${h.day} ${h.name}`).join(', ')}`;
        return {
          title: rep.batch?.name || 'Batch',
          note,
          rows: (rep.rows || []).map((r) => ({
            name: r.name, biometricKey: r.biometricKey || '', workingDays: r.workingDays, present: r.present,
            absent: r.absent, late: r.late || 0, percentage: r.percentage, daily: r.daily || {},
            // Someone who left is on the report for the months they were in the batch;
            // a join date is only worth saying when it falls inside this month.
            membership: r.leftOn
              ? `Left on ${formatDateLabel(r.leftOn)}`
              : (r.joinedOn && r.joinedOn.slice(0, 7) === `${year}-${String(month).padStart(2, '0')}` && Number(r.joinedOn.slice(8, 10)) > 1 ? `Joined ${formatDateLabel(r.joinedOn)}` : ''),
          })),
        };
      });
      return { groups, days, workingNote: 'Working days = the class days of the batch\'s timings on which the student was in the batch; for a batch without timings, the days on which at least one student punched in. L = punched in after the attendance notifying time (counted as absent). N = not punched in yet today. – = not in the batch that day (before joining or after leaving): neither present nor absent. Institutional holidays (H) of the batch\'s centre are not working days.' };
    }

    const people = await gatherPeople();
    const today = instituteTodayMidnight();
    // No batch, so no centre: only the holidays marked for all centres apply.
    const mm = String(month).padStart(2, '0');
    const holidayList = await fetchHolidays({ from: `${year}-${mm}-01`, to: `${year}-${mm}-${String(daysInMonth).padStart(2, '0')}` }).catch(() => []);
    const holidayDays = days.filter((d) => holidayFor(holidayList, `${year}-${mm}-${String(d).padStart(2, '0')}`));
    const elapsed = days.filter((d) => new Date(year, month - 1, d) <= today && !holidayDays.includes(d));
    const rows = await Promise.all(people.map(async (p) => {
      const resp = await listAttendanceRecords({ userId: p.id, userType: p.userType, year, month, size: 100, filterBy: 'present' });
      const present = new Set((resp?.data || []).filter((r) => Number(r.status) === 1).map((r) => Number(r.dateDay)));
      const daily = {};
      days.forEach((d) => { daily[d] = present.has(d) ? 'P' : holidayDays.includes(d) ? 'H' : (elapsed.includes(d) ? 'A' : null); });
      const presentCount = elapsed.filter((d) => present.has(d)).length;
      return {
        name: p.name, biometricKey: '', workingDays: elapsed.length, present: presentCount,
        absent: elapsed.length - presentCount,
        percentage: elapsed.length ? Math.round((presentCount * 1000) / elapsed.length) / 10 : null,
        daily,
      };
    }));
    return {
      groups: [{ title: REPORT_CRITERIA.find((c) => c.value === criteria)?.label || '', note: '', rows }],
      days,
      workingNote: `Working days = days of the month so far${holidayDays.length ? `, less the holidays marked for all centres (H): ${holidayDays.join(', ')}` : ''}.`,
    };
  }

  async function downloadReport(format) {
    const [y, m] = monthValue.split('-');
    const year = Number(y); const month = Number(m);
    const monthLabel = new Date(year, month - 1, 1).toLocaleDateString(instituteLocale(), { month: 'long', year: 'numeric' });
    const fileStem = `monthly_attendance_${monthValue}`;

    setBuilding(true);
    try {
      const report = await buildReport(year, month);
      const total = report.groups.reduce((n, g) => n + g.rows.length, 0);
      if (total === 0) {
        showToast('info', 'Nobody found', needBatches ? 'The selected batches have no students.' : 'No people found for this criteria.');
        return;
      }
      const pct = (r) => (r.percentage == null ? '—' : `${r.percentage}%`);

      if (format === 'csv') {
        const columns = [
          ...(report.groups.length > 1 || needBatches ? [{ label: 'Batch', value: (r) => r.group }] : []),
          { label: 'Name', value: (r) => r.name },
          { label: 'Biometric ID', value: (r) => r.biometricKey },
          ...(needBatches ? [{ label: 'Joined / Left', value: (r) => r.membership || '' }] : []),
          { label: 'Total Working Days', value: (r) => r.workingDays },
          { label: 'Days Present', value: (r) => r.present },
          { label: 'Days Absent', value: (r) => r.absent },
          { label: 'Of which punched in late', value: (r) => r.late ?? '' },
          { label: 'Attendance %', value: (r) => (r.percentage == null ? '' : r.percentage) },
          ...report.days.map((d) => ({ label: String(d), value: (r) => (r.daily[d] === '-' ? 'Not in batch' : r.daily[d] || '') })),
        ];
        const flat = report.groups.flatMap((g) => g.rows.map((r) => ({ ...r, group: g.title })));
        downloadCSV(`${fileStem}.csv`, toCSV(flat, columns));
        showToast('success', 'Report Ready', 'Monthly summary downloaded as CSV.');
        return;
      }

      const esc = (val) => String(val ?? '').replace(/[&<>"']/g, (c) => (
        { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
      ));
      const headCells = report.days.map((d) => `<th>${d}</th>`).join('');
      const colSpan = report.days.length + 7;
      const renderRow = (r) => {
        const cells = report.days.map((d) => {
          const v = r.daily[d];
          if (!v) return '<td class="blank"></td>';
          if (v === 'H') return '<td class="hol">H</td>';
          if (v === '-') return '<td class="nib">–</td>';
          if (v === 'N') return '<td><span class="dot waiting"></span></td>';
          if (v === 'L') return '<td class="late"><span class="dot absent"></span>L</td>';
          return `<td><span class="dot ${v === 'P' ? 'present' : 'absent'}"></span></td>`;
        }).join('');
        return `<tr><th class="name">${esc(r.name)}${r.membership ? `<span class="mem">${esc(r.membership)}</span>` : ''}</th><td class="bio">${esc(r.biometricKey || '—')}</td>${cells}`
          + `<td class="total">${r.workingDays}</td><td class="total">${r.present}</td><td class="total">${r.absent}</td><td class="total">${pct(r)}</td></tr>`;
      };
      const bodyRows = report.groups.map((g) => {
        const head = report.groups.length > 1 || needBatches
          ? `<tr class="batch-head"><th class="batch-name" colspan="${colSpan}">${esc(g.title)}${g.note ? ` <span class="batch-loc">(${esc(g.note)})</span>` : ''}</th></tr>`
          : '';
        return head + g.rows.map(renderRow).join('');
      }).join('');

      const win = window.open('', '_blank');
      if (!win) { showToast('error', 'Popup blocked', 'Allow popups to download the report PDF.'); return; }
      win.document.write(`<!doctype html><html><head><title>Monthly Attendance — ${esc(monthLabel)}</title>
        <style>
          body{font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#1e293b;margin:18px;}
          h1{font-size:17px;margin:0 0 2px;text-transform:uppercase;letter-spacing:.02em;}
          .sub{font-size:11px;color:#64748b;margin-bottom:6px;}
          .legend{font-size:11px;color:#64748b;margin-bottom:10px;display:flex;gap:16px;}
          .legend .dot{margin-right:5px;}
          table{border-collapse:collapse;width:100%;table-layout:fixed;}
          th,td{border:1px solid #e2e8f0;text-align:center;font-size:9px;padding:2px;}
          thead th{background:#f3f5f6;color:#1e293b;font-weight:700;}
          th.name{width:120px;text-align:left;padding:3px 6px;font-size:11px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
          th.bio,td.bio{width:46px;font-size:9px;}
          td.blank{background:#f8fafc;}
          td.nib{background:#f1f5f9;color:#94a3b8;-webkit-print-color-adjust:exact;print-color-adjust:exact;}
          th.name .mem{display:block;font-size:8px;font-weight:500;color:#64748b;}
          td.hol{background:#fff4d6;color:#7a4b00;font-weight:700;-webkit-print-color-adjust:exact;print-color-adjust:exact;}
          .legend .hol{display:inline-block;width:11px;height:11px;line-height:11px;margin-right:5px;background:#fff4d6;border:1px solid #f0c356;color:#7a4b00;font-size:8px;font-weight:700;text-align:center;}
          th.total,td.total{width:34px;font-weight:700;font-size:9px;background:#eef5f6;color:#005f73;}
          tr.batch-head th.batch-name{background:#005f73;color:#fff;text-align:left;font-size:11px;font-weight:700;padding:5px 8px;text-transform:uppercase;letter-spacing:.02em;}
          tr.batch-head .batch-loc{font-weight:500;font-size:10px;text-transform:none;letter-spacing:0;opacity:.85;}
          .dot{display:inline-block;width:9px;height:9px;border-radius:50%;}
          .dot.present{background:#146a62;}
          .dot.absent{background:#d1174a;}
          .dot.waiting{background:#fff;border:1.5px solid #94a3b8;box-sizing:border-box;}
          td.late{color:#b0123f;font-weight:700;font-size:7px;}
          td.late .dot{width:6px;height:6px;margin-right:1px;}
          @media print{@page{size:landscape;margin:8mm;}}
        </style></head><body>
        <h1>${esc(monthLabel)}</h1>
        <div class="sub">${esc(report.workingNote)}</div>
        <div class="legend">
          <span><span class="dot present"></span>Present</span>
          <span><span class="dot absent"></span>Absent</span>
          <span><span class="dot absent"></span>L = punched in late (absent)</span>
          <span><span class="dot waiting"></span>Not punched in yet</span>
          <span><span class="hol">H</span>Holiday (not a working day)</span>
          <span>– = not in the batch (before joining or after leaving)</span>
          <span>Blank = no class</span>
        </div>
        <table>
          <thead><tr><th class="name">Name</th><th class="bio">Bio ID</th>${headCells}<th class="total">Work</th><th class="total">P</th><th class="total">A</th><th class="total">%</th></tr></thead>
          <tbody>${bodyRows}</tbody>
        </table>
        <script>window.onload=function(){window.print();}<\/script>
        </body></html>`);
      win.document.close();
      showToast('success', 'Report Ready', 'Use your browser dialog to save as PDF.');
    } catch (error) {
      showToast('error', 'Report Failed', apiErrorMessage(error, 'Could not build the monthly report.'));
    } finally {
      setBuilding(false);
    }
  }

  return (
    <div className="legacy-modal-backdrop active is-drawer" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <style>{`
        .att-cal-tabs { display:flex; gap:6px; flex-wrap:wrap; margin-bottom:14px; }
        .att-cal-tab { display:inline-flex; align-items:center; gap:6px; padding:7px 12px; border:1px solid var(--line,#e2e8f0); border-radius:8px; background:var(--panel); cursor:pointer; font-size:12px; font-weight:600; color:var(--ink,#1e293b); }
        .att-cal-tab.active { background:var(--brand,#005f73); border-color:var(--brand,#005f73); color:#fff; }
        .att-cal-list { max-height:260px; overflow-y:auto; border:1px solid var(--line); border-radius:10px; }
        .att-cal-person { display:flex; align-items:center; gap:12px; padding:10px 14px; border-bottom:1px solid var(--panel-soft); cursor:pointer; }
        .att-cal-person:last-child { border-bottom:none; }
        .att-cal-person:hover { background:var(--surface-sunken); }
        .att-cal-check { width:18px; height:18px; border:1.5px solid var(--blue-87); border-radius:5px; display:inline-flex; align-items:center; justify-content:center; flex-shrink:0; color:#fff; font-size:11px; }
        .att-cal-check.on { background:#005f73; border-color:#005f73; }
        .att-cal-name { font-weight:600; font-size:14px; color:var(--ink); }
        .att-cal-detail { font-size:12px; color:var(--muted); }
        .att-cal-chips { display:flex; flex-wrap:wrap; gap:6px; margin-top:12px; }
        .att-cal-chip { display:inline-flex; align-items:center; gap:6px; background:var(--panel-soft); border-radius:14px; padding:4px 10px; font-size:12px; color:var(--ink); }
        .att-cal-chip i { cursor:pointer; color:var(--muted); }
        .att-criteria-radios { display:flex; gap:10px; }
        .att-criteria-radio { display:inline-flex; align-items:center; gap:8px; padding:9px 14px; border:1px solid var(--line,#e2e8f0); border-radius:8px; cursor:pointer; font-size:13px; font-weight:600; color:var(--ink,#1e293b); flex:1; }
        .att-criteria-radio.active { border-color:var(--brand-ink,#005f73); background:var(--bg); }
        .att-selectall-link { display:inline-flex; align-items:center; gap:5px; border:none; background:none; padding:0; cursor:pointer; font-size:12px; font-weight:600; color:var(--brand-ink); }
        .att-selectall-link:hover { text-decoration:underline; }
        .att-selectall-link i { font-size:14px; }
      `}</style>
      <div className="legacy-modal-dialog" style={{ maxWidth: 560 }} role="dialog" aria-modal="true">
        <div className="legacy-modal-header">
          <h3><Icon className="ti ti-calendar-stats" /> Monthly Report</h3>
          <button type="button" className="legacy-modal-close" onClick={onClose}><Icon className="ti ti-close" /></button>
        </div>
        <div className="mr-modal-form form-modal">
          <div className="legacy-modal-body">

            <div className="asset-form-section">
              <div className="asset-form-section-title"><Icon className="ti ti-calendar" /> Report Period</div>
              <div className="asset-form-grid">
                <label className="field-cell full-span">
                  <div className="float-field float-always">
                    <DateInput
                      type="month"
                      className="float-control"
                      value={monthValue}
                      onChange={(e) => setMonthValue(e.target.value)}
                      onClick={openDatePicker}
                    />
                    <span className="float-label">Month &amp; Year</span>
                  </div>
                </label>
              </div>
            </div>

            <div className="asset-form-section">
              <div className="asset-form-section-title" style={{ justifyContent: 'space-between' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}><Icon className="ti ti-filter" /> Report Criteria</span>
                {needBatches && filteredBatches.length > 0 && (
                  <button type="button" className="att-selectall-link" onClick={toggleSelectAllBatches}>
                    {allBatchesSelected ? 'Clear all' : 'Select all'}
                  </button>
                )}
              </div>
              <div className="asset-form-grid">
                <label className="field-cell full-span">
                  <div className="float-field float-always">
                    <Select className="float-control" value={criteria} onChange={(e) => setCriteria(e.target.value)}>
                      {REPORT_CRITERIA.map((c) => (
                        <option key={c.value} value={c.value}>{c.label}</option>
                      ))}
                    </Select>
                    <span className="float-label">Criteria</span>
                  </div>
                </label>
              </div>

              {needBatches && (
                <>
                  <SearchBar style={{ margin: '12px 0' }} value={batchSearch} onChange={setBatchSearch} placeholder="Search batches…" />
                  <div className="att-cal-list">
                    {loadingBatches ? (
                      <div style={{ padding: '14px', color: 'var(--muted)', fontSize: 13, textAlign: 'center' }}>Loading batches…</div>
                    ) : filteredBatches.length === 0 ? (
                      <div style={{ padding: '14px', color: 'var(--muted)', fontSize: 13, textAlign: 'center' }}>No batches found.</div>
                    ) : filteredBatches.map((b) => {
                      const checked = batchIds.includes(b.id);
                      return (
                        <div key={b.id} className="att-cal-person" onClick={() => toggleBatch(b.id)}>
                          <span className={`att-cal-check${checked ? ' on' : ''}`}>{checked && <Icon className="ti ti-check" />}</span>
                          <div>
                            <div className="att-cal-name">{batchLabelWithJourney(b.name || 'Unnamed batch', b)}</div>
                            {b.description ? <div className="att-cal-detail">{b.description}</div> : null}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>

          </div>
          <div className="legacy-modal-footer">
            <span style={{ marginRight: 'auto', fontSize: 13, color: 'var(--muted)', fontWeight: 600 }}>
              {needBatches
                ? `${batchIds.length} batch${batchIds.length === 1 ? '' : 'es'} selected`
                : REPORT_CRITERIA.find((c) => c.value === criteria)?.label}
            </span>
            <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose}>Cancel</button>
            <button
              type="button"
              className="legacy-btn legacy-btn-default"
              disabled={building || (needBatches && batchIds.length === 0)}
              onClick={() => downloadReport('csv')}
            >
              <Icon className="ti ti-file-spreadsheet" /> CSV
            </button>
            <button
              type="button"
              className="legacy-btn legacy-btn-success"
              disabled={building || (needBatches && batchIds.length === 0)}
              onClick={() => downloadReport('pdf')}
            >
              <Icon className="ti ti-download" /> {building ? 'Building…' : 'Download Monthly Report'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Notify Parents — pick batches + a date, preview absentees, notify via WhatsApp
// ---------------------------------------------------------------------------
// list-batches type: 1 offline, 2 online (a string label is also accepted).
function isOfflineBatch(batch) {
  const raw = batch?.typeLabel || batch?.type;
  if (typeof raw === 'string' && raw) return raw.toUpperCase() !== 'ONLINE';
  return Number(raw) !== 2;
}

function NotifyParentsModal({ onClose, showToast }) {
  const [batches, setBatches] = useState([]);
  const [batchSearch, setBatchSearch] = useState('');
  const [selectedBatchIds, setSelectedBatchIds] = useState([]);
  const [dateValue, setDateValue] = useState(() => instituteToday());
  const [loadingBatches, setLoadingBatches] = useState(false);
  const [preview, setPreview] = useState(null); // { groups: [{ batchId, batchName, students:[{id,name}] }], total }
  const [building, setBuilding] = useState(false);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    function onKey(e) { if (e.key === 'Escape') onClose(); }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    let cancelled = false;
    setLoadingBatches(true);
    (async () => {
      try {
        const resp = await listBatches({ page: 1, size: 200 });
        // Absences are taken at a centre, so only offline batches (type 1) are offered.
        const rows = Array.isArray(resp?.data) ? resp.data : [];
        if (!cancelled) setBatches(rows.filter(isOfflineBatch));
      } catch (_e) {
        if (!cancelled) setBatches([]);
      } finally {
        if (!cancelled) setLoadingBatches(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const filteredBatches = useMemo(() => {
    const q = batchSearch.trim().toLowerCase();
    if (!q) return batches;
    return batches.filter((b) => `${b.name || ''} ${b.description || ''}`.toLowerCase().includes(q));
  }, [batches, batchSearch]);

  const batchById = useMemo(() => {
    const map = {};
    batches.forEach((b) => { map[String(b.id)] = b; });
    return map;
  }, [batches]);

  function toggleBatch(id) {
    const key = String(id);
    setPreview(null);
    setSelectedBatchIds((cur) => (
      cur.includes(key) ? cur.filter((x) => x !== key) : [...cur, key]
    ));
  }

  const allFilteredSelected = filteredBatches.length > 0
    && filteredBatches.every((b) => selectedBatchIds.includes(String(b.id)));

  function toggleSelectAll() {
    setPreview(null);
    const ids = filteredBatches.map((b) => String(b.id));
    setSelectedBatchIds((cur) => {
      if (allFilteredSelected) return cur.filter((x) => !ids.includes(x));
      const set = new Set(cur);
      ids.forEach((id) => set.add(id));
      return Array.from(set);
    });
  }

  async function runPreview() {
    if (selectedBatchIds.length === 0) {
      showToast('info', 'No batch selected', 'Pick at least one batch.');
      return;
    }
    if (!dateValue) {
      showToast('info', 'No date', 'Pick a date.');
      return;
    }
    setBuilding(true);
    try {
      // The same daily list the page shows, so "absent" follows the batch's
      // timings, cutoff and holidays: nobody is listed before the cutoff or
      // on a day the batch has no class.
      const absent = [];
      for (let page = 1; page <= 25; page += 1) {
        const resp = await listDailyAttendance({
          dateFrom: dateValue, dateTo: dateValue, batchIds: selectedBatchIds, userType: 1, status: 'absent', page, size: 200,
        });
        const rows = Array.isArray(resp?.data) ? resp.data : [];
        absent.push(...rows);
        if (page >= (resp?.pagination?.lastPage || 1) || rows.length === 0) break;
      }
      // Group absentees by batch
      const groupMap = new Map();
      selectedBatchIds.forEach((bid) => {
        groupMap.set(String(bid), {
          batchId: bid,
          batchName: batchById[bid]?.name || `Batch ${bid}`,
          students: [],
        });
      });
      // A student whose parent was already told that day is left out (the
      // server would skip them too) and only counted.
      const alreadyNotified = new Set();
      absent.forEach((r) => {
        const group = groupMap.get(String(r.batchId));
        if (!group || r.userId == null) return;
        if (r.parentNotifiedAt) { alreadyNotified.add(Number(r.userId)); return; }
        if (group.students.some((s) => Number(s.id) === Number(r.userId))) return;
        group.students.push({ id: r.userId, name: r.userName || `#${r.userId}` });
      });
      const groups = Array.from(groupMap.values())
        .map((g) => ({ ...g, students: g.students.filter((s) => !alreadyNotified.has(Number(s.id))).sort((a, b) => Number(a.id) - Number(b.id)) }))
        .filter((g) => g.students.length > 0);
      const total = groups.reduce((acc, g) => acc + g.students.length, 0);
      setPreview({ groups, total, alreadyNotified: alreadyNotified.size });
      if (total === 0) showToast('success', 'No absentees to notify', 'Nobody in the selected batches is absent and still to be notified for that day.');
    } catch (error) {
      showToast('error', 'Preview Failed', apiErrorMessage(error, 'Could not load attendance for that day.'));
    } finally {
      setBuilding(false);
    }
  }

  async function notifyParents() {
    if (!preview || preview.total === 0) return;
    // Build the wrapper payload: date as DD-MM-YYYY, absentees grouped by batch.
    const [y, m, d] = dateValue.split('-');
    const date = `${d}-${m}-${y}`;
    const data = preview.groups
      .map((g) => ({
        batch: Number(g.batchId),
        absentees: g.students.map((s) => Number(s.id)),
      }))
      .filter((g) => g.absentees.length > 0);
    setSending(true);
    try {
      // The wrapper logs to attendance_notification_log (de-duping repeat
      // notifications for the same student/date) and then internally calls the
      // campaign API — so we don't hit createCampaign directly here.
      const resp = await sendParentNotification({ date, data });
      const summary = notifySummary([resp?.data || {}]);
      showToast(summary.notified ? 'success' : 'info', summary.notified ? 'Parents Notified' : 'No Parent Was Notified', summary.text);
      onClose();
    } catch (error) {
      showToast('error', 'Notify Failed', apiErrorMessage(error, 'Could not send notifications.'));
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="legacy-modal-backdrop active is-drawer drawer-wide" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <style>{`
        .np-selectall { background:none; border:none; color:var(--brand-ink); font-size:12px; font-weight:700; cursor:pointer; padding:0; }
        .np-selectall:disabled { color:#94a3b8; cursor:default; }
        .np-bsearch { margin-bottom: 10px; }
        .np-blist { max-height: 200px; overflow-y: auto; border:1px solid var(--line); border-radius:10px; }
        .np-bcheck { display:flex; align-items:center; gap:12px; padding:9px 14px; border-bottom:1px solid var(--panel-soft); cursor:pointer; }
        .np-bcheck:last-child { border-bottom:none; }
        .np-bcheck:hover { background:var(--surface-sunken); }
        .np-check { width:18px; height:18px; border:1.5px solid var(--blue-87); border-radius:5px; display:inline-flex; align-items:center; justify-content:center; flex-shrink:0; color:#fff; font-size:11px; }
        .np-check.on { background:#005f73; border-color:#005f73; }
        .np-bname { font-weight:600; font-size:14px; color:var(--ink); }
        .np-bdesc { font-size:12px; color:var(--muted); }
        .np-preview { margin-top:16px; border:1px solid var(--line); border-radius:10px; padding:14px; background:var(--panel); }
        .np-preview-head { font-size:13px; font-weight:700; color:var(--ink); margin-bottom:10px; display:flex; align-items:center; gap:8px; }
        .np-preview-head .np-count { background:#d1174a; color:#fff; border-radius:12px; padding:1px 9px; font-size:12px; }
        .np-grp { margin-bottom:10px; }
        .np-grp:last-child { margin-bottom:0; }
        .np-grp-name { font-size:12px; font-weight:700; color:var(--brand-ink); margin-bottom:3px; }
        .np-grp-students { font-size:13px; color:var(--ink); line-height:1.5; }
        .np-grp-student { padding:3px 0; border-bottom:1px solid var(--panel-soft); }
        .np-grp-student:last-child { border-bottom:none; }
        .np-grp-id { display:inline-block; min-width:48px; font-weight:600; color:var(--muted); }
        .np-empty { font-size:13px; color:var(--success); font-weight:600; }
        .np-left-out { font-size:12px; color:var(--muted); margin-bottom:10px; display:flex; align-items:center; gap:6px; }
      `}</style>
      <div className="legacy-modal-dialog" style={{ maxWidth: 560 }} role="dialog" aria-modal="true">
        <div className="legacy-modal-header">
          <h3><Icon className="ti ti-send" /> Notify Parents</h3>
          <button type="button" className="legacy-modal-close" onClick={onClose}><Icon className="ti ti-close" /></button>
        </div>
        <div className="np-modal-form form-modal">
          <div className="legacy-modal-body">

            <div className="asset-form-section">
              <div className="asset-form-section-title"><Icon className="ti ti-calendar" /> Attendance Date</div>
              <div className="asset-form-grid">
                <label className="field-cell full-span">
                  <div className="float-field float-always date-custom">
                    <DateInput
                      type="date"
                      className="float-control"
                      value={dateValue}
                      onChange={(e) => { setDateValue(e.target.value); setPreview(null); }}
                      onClick={openDatePicker}
                      onKeyDown={openDatePicker}
                    />
                    <span className="float-label">Date</span>
                    <span className={`date-display ${!dateValue ? 'is-empty' : ''}`}>
                      {dateValue ? formatDateLabel(dateValue) : 'Set a Date'}
                    </span>
                  </div>
                </label>
              </div>
            </div>

            <div className="asset-form-section">
              <div className="asset-form-section-title" style={{ justifyContent: 'space-between' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}><Icon className="ti ti-user" /> Batches</span>
                <button
                  type="button"
                  className="np-selectall"
                  disabled={loadingBatches || filteredBatches.length === 0}
                  onClick={toggleSelectAll}
                >
                  {allFilteredSelected ? 'Clear All' : 'Select All'}
                </button>
              </div>
              <SearchBar className="np-bsearch" value={batchSearch} onChange={setBatchSearch} placeholder="Search batches…" />
              <div className="np-blist">
                {loadingBatches ? (
                  <div style={{ padding: '14px', color: 'var(--muted)', fontSize: 13, textAlign: 'center' }}>Loading batches…</div>
                ) : filteredBatches.length === 0 ? (
                  <div style={{ padding: '14px', color: 'var(--muted)', fontSize: 13, textAlign: 'center' }}>No batches found.</div>
                ) : filteredBatches.map((b) => {
                  const checked = selectedBatchIds.includes(String(b.id));
                  return (
                    <div key={b.id} className="np-bcheck" onClick={() => toggleBatch(b.id)}>
                      <span className={`np-check${checked ? ' on' : ''}`}>{checked && <Icon className="ti ti-check" />}</span>
                      <div>
                        <div className="np-bname">{b.name}</div>
                        {b.description ? <div className="np-bdesc">{b.description}</div> : null}
                      </div>
                    </div>
                  );
                })}
              </div>

              {preview && (
                <div className="np-preview">
                  <div className="np-preview-head">
                    Absentees <span className="np-count">{preview.total}</span>
                  </div>
                  {preview.alreadyNotified > 0 && (
                    <div className="np-left-out">
                      <Icon className="ti ti-info-alt" /> {preview.alreadyNotified} absent {preview.alreadyNotified === 1 ? 'student' : 'students'} left out: {preview.alreadyNotified === 1 ? 'the parent was' : 'their parents were'} already notified for this date.
                    </div>
                  )}
                  {preview.total === 0 ? (
                    <div className="np-empty"><Icon className="ti ti-circle-check" /> {preview.alreadyNotified > 0 ? 'No other absentees to notify for the selected batches.' : 'No absentees for the selected batches.'}</div>
                  ) : (
                    preview.groups.map((g) => (
                      <div key={g.batchId} className="np-grp">
                        <div className="np-grp-name">{g.batchName}</div>
                        <div className="np-grp-students">
                          {g.students.map((s) => (
                            <div key={s.id} className="np-grp-student">
                              <span className="np-grp-id">{s.id}</span> {s.name}
                            </div>
                          ))}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>

          </div>
          <div className="legacy-modal-footer">
            <span style={{ marginRight: 'auto', fontSize: 13, color: 'var(--muted)', fontWeight: 600 }}>
              {selectedBatchIds.length} {selectedBatchIds.length === 1 ? 'batch' : 'batches'} selected
            </span>
            <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose}>Cancel</button>
            {!preview || preview.total === 0 ? (
              <button
                type="button"
                className="legacy-btn legacy-btn-primary"
                disabled={selectedBatchIds.length === 0 || building}
                onClick={runPreview}
              >
                <Icon className="ti ti-eye" /> {building ? 'Loading…' : 'Preview'}
              </button>
            ) : (
              <button
                type="button"
                className="legacy-btn legacy-btn-success"
                disabled={sending}
                onClick={notifyParents}
              >
                <Icon className="ti ti-brand-whatsapp" /> {sending ? 'Sending…' : `Notify Parents (${preview.total})`}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
