import React, { useEffect, useMemo, useState } from 'react';
import DateInput from '../components/DatePicker';
import ActionMenu from '../components/ActionMenu';
import Icon from '../components/Icon';
import { TileSkeletons } from '../components/SummaryTile';
import SearchBar from '../components/SearchBar';
import Select from '../components/Select';
import FilterDropdown from '../components/FilterDropdown';
import HeaderActions from '../components/HeaderActions';
import { Drawer, Field, FormError, LoadError, Pager, Pill, RowMenu, Section, SkeletonRows, StatCard, StatRow, fmtDate, fmtDays, fmtMoment, todayInstitute } from '../components/staff/StaffKit';
import StaffCalendarDrawer from '../components/staff/StaffCalendarDrawer';
import { apiError, apiFieldErrors } from '../lib/api';
import useSubmitOnce from '../lib/useSubmitOnce';
import { usePermission } from '../lib/userStore';
import { downloadXlsx } from '../lib/xlsxExport';
import {
  HALF_DAY_OPTIONS, LEAVE_STATUS, LEAVE_STATUSES, NOTE_MAX, adjustLeave, decideLeave, getLeaveBalances, getLeaveLedger, getLeaveTypes, getMyLeave, getStaffOptions, listLeaveRequests, previewLeave,
  requestLeave, saveLeaveType,
} from '../lib/staffApi';
import './OrdersPage.css';
import { useToast } from '../lib/toast';

// People → Staff Leave (crispr-api /api/admin/staff-leave). Anyone with a
// linked staff profile applies for their own leave (staffLeave.request). HR
// enters leave for staff without a login and keeps the leave types and
// balances (staffLeave.manage). An approver decides (staffLeave.approve).
// Days are counted in halves; holidays and weekly offs inside a leave are not
// charged. An approved leave shows in Staff Attendance and in Payroll.

const STATUS_TONE = { pending: 'orange', approved: 'green', rejected: 'red', cancelled: 'indigo' };
const ENTRY_LABEL = { credit: 'Yearly quota', debit: 'Leave taken', reversal: 'Leave cancelled', adjustment: 'Adjustment' };
const dayCount = (n) => `${n} ${Number(n) === 1 || Number(n) === 0.5 ? 'day' : 'days'}`;

function leaveDates(row) {
  if (row.fromDate === row.toDate) return `${fmtDate(row.fromDate, { weekday: true })}${row.halfDay ? `, ${HALF_DAY_OPTIONS[row.halfDay].label.toLowerCase()}` : ''}`;
  return `${fmtDate(row.fromDate, { year: false })} to ${fmtDate(row.toDate)}`;
}

export default function StaffLeavePage() {
  const showToast = useToast();
  const { can } = usePermission();
  const canRequest = can('staffLeave.request');
  const canManage = can('staffLeave.manage');
  const canApprove = can('staffLeave.approve');
  const canSeeAttendance = can('staffAttendance.view');
  const canSeeAll = can('staffLeave.view') || canManage || canApprove;
  const tabs = useMemo(() => [
    ...(canRequest ? [{ value: 'my', label: 'My Leave', icon: 'ti-user' }] : []),
    ...(canSeeAll ? [{ value: 'requests', label: 'Requests', icon: 'ti-clipboard' }, { value: 'balances', label: 'Balances', icon: 'ti-wallet' }] : []),
    { value: 'types', label: 'Leave Types', icon: 'ti-settings' },
  ], [canRequest, canSeeAll]);
  const [tab, setTab] = useState(() => (canSeeAll ? 'requests' : tabs[0].value));
  const [applying, setApplying] = useState(null); // { own } | { own: false, staff? }
  const [deciding, setDeciding] = useState(null); // { row, action }
  const [ledgerOf, setLedgerOf] = useState(null);
  const [calendarOf, setCalendarOf] = useState(null); // a leave request
  const onCalendar = canSeeAttendance ? setCalendarOf : undefined;
  const [version, setVersion] = useState(0);
  const changed = () => setVersion((v) => v + 1);

  return (
    <section className="orders-page refunds-page stf-page data-table-page">

      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="ti ti-calendar-time" /></span>
          <div>
            <h2>Staff Leave</h2>
            <p>Leave is counted in days and half days. Holidays and weekly offs inside a leave are not charged. An approved leave shows in Staff Attendance and in Payroll.</p>
          </div>
        </div>
        <HeaderActions
          actions={[
            canRequest && { key: 'own', icon: 'ti-plus', label: <span data-testid="leave-apply-own">Apply for Leave</span>, note: 'Your own leave, for an approver to decide', onSelect: () => setApplying({ own: true }) },
            canManage && { key: 'enter', icon: 'ti-calendar-time', label: <span data-testid="leave-enter">Enter Leave for Staff</span>, note: 'Leave for a staff member, entered by HR', onSelect: () => setApplying({ own: false }) },
          ]}
        />
      </div>

      <div className="section-tabs" role="tablist" aria-label="View">
        {tabs.map((entry) => (
          <button key={entry.value} type="button" role="tab" aria-selected={tab === entry.value} onClick={() => setTab(entry.value)}><Icon className={`ti ${entry.icon}`} /> {entry.label}</button>
        ))}
      </div>

      {tab === 'my' ? <MyLeave version={version} onDecide={setDeciding} onApply={() => setApplying({ own: true })} /> : null}
      {tab === 'requests' ? <Requests version={version} onDecide={setDeciding} onCalendar={onCalendar} /> : null}
      {tab === 'balances' ? <Balances version={version} canManage={canManage} onLedger={setLedgerOf} /> : null}
      {tab === 'types' ? <LeaveTypes canManage={canManage} showToast={showToast} /> : null}

      {applying ? (
        <ApplyDrawer own={applying.own} onClose={() => setApplying(null)} onSaved={(row) => {
          setApplying(null);
          showToast('success', row.status === 'approved' ? 'Leave Entered' : 'Leave Requested', `${row.staff.name}: ${row.type.name}, ${dayCount(row.days)}.`);
          changed();
        }} />
      ) : null}
      {deciding ? (
        <DecideDrawer row={deciding.row} action={deciding.action} onCalendar={onCalendar} onClose={() => setDeciding(null)} onSaved={(row) => {
          setDeciding(null);
          showToast('success', `Leave ${LEAVE_STATUS[row.status].label}`, `${row.staff.name}: ${row.type.name}, ${dayCount(row.days)}.`);
          changed();
        }} />
      ) : null}
      {calendarOf ? <StaffCalendarDrawer staff={calendarOf.staff} leave={calendarOf} onClose={() => setCalendarOf(null)} /> : null}
      {ledgerOf ? <LedgerDrawer staff={ledgerOf.staff} year={ledgerOf.year} canManage={canManage} onClose={() => setLedgerOf(null)} onChanged={changed} showToast={showToast} /> : null}
    </section>
  );
}

function RowActions({ row, onDecide, onCalendar }) {
  if (!onCalendar && !row.can.approve && !row.can.reject && !row.can.cancel) return null;
  return (
    <RowMenu label={`Actions for the leave of ${row.staff.name}`}>
      {onCalendar ? <button type="button" role="menuitem" className="kebab-dropdown-item view-profile" onClick={() => onCalendar(row)}><Icon className="ti ti-calendar-stats" /> Attendance Calendar</button> : null}
      {row.can.approve ? <button type="button" role="menuitem" className="kebab-dropdown-item enable-action" onClick={() => onDecide({ row, action: 'approve' })}><Icon className="ti ti-check" /> Approve</button> : null}
      {row.can.reject ? <button type="button" role="menuitem" className="kebab-dropdown-item danger-action" onClick={() => onDecide({ row, action: 'reject' })}><Icon className="ti ti-close" /> Reject</button> : null}
      {row.can.cancel ? <button type="button" role="menuitem" className="kebab-dropdown-item danger-action" onClick={() => onDecide({ row, action: 'cancel' })}><Icon className="ti ti-back-left" /> Cancel</button> : null}
    </RowMenu>
  );
}

function decisionText(row) {
  if (row.status === 'cancelled') return `Cancelled by ${row.cancelledBy?.name || 'someone'}${row.cancelNote ? `: ${row.cancelNote}` : ''}`;
  if (row.status === 'approved' || row.status === 'rejected') return `${LEAVE_STATUS[row.status].label} by ${row.decidedBy?.name || 'someone'}${row.decisionNote ? `: ${row.decisionNote}` : ''}`;
  return '';
}

// ── My leave ──────────────────────────────────────────────────────────────────

function BalanceCards({ balances }) {
  return (
    <StatRow data-testid="leave-balance-cards">
      {balances.map((b, index) => (
        <StatCard key={b.typeId} icon={b.paid ? 'ti-calendar-time' : 'ti-money'} tone={b.paid ? ['teal', 'green', 'indigo'][index % 3] : 'orange'}
          value={b.quota === null ? `${b.used} used` : `${b.available} left`} label={`${b.name}${b.paid ? '' : ' (unpaid)'}`}
          sub={`${b.quota === null ? 'No yearly limit' : `${b.used} used of ${b.credited}`}${b.pending ? ` · ${b.pending} awaiting approval` : ''}`} />
      ))}
    </StatRow>
  );
}

function MyLeave({ version, onDecide, onApply }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setError('');
    getMyLeave(undefined, { signal: controller.signal }).then(setData)
      .catch((err) => { if (!controller.signal.aborted) setError(apiError(err, 'Could not load your leave.').message); });
    return () => controller.abort();
  }, [version, reloadKey]);

  if (error) return <LoadError title="Could not load your leave" message={error} onRetry={() => setReloadKey((k) => k + 1)} />;
  if (!data) return <><TileSkeletons /><div className="co-drawer-state"><Icon className="ti ti-reload co-spin" /> Loading your leave…</div></>;
  if (!data.staff) {
    return (
      <div className="empty-state" data-testid="leave-no-profile">
        <Icon className="ti ti-user" />
        <h4>No staff profile linked</h4>
        <p>Your login is not linked to a staff profile yet, so there is no leave to show. Ask HR to link it under People, Staff.</p>
      </div>
    );
  }
  return (
    <>
      <p className="stf-subhead">{data.staff.name}, leave of {data.year}</p>
      <BalanceCards balances={data.balances} />
      {data.requests.length ? (
        <div className="students-table-container">
          <table className="students-table" data-testid="leave-my-table">
            <thead><tr><th>Leave</th><th>Dates</th><th className="stf-num">Days</th><th>Reason</th><th>Status</th><th className="actions-column" aria-label="Actions" /></tr></thead>
            <tbody>
              {data.requests.map((row) => (
                <tr key={row.id} data-testid={`leave-my-row-${row.id}`}>
                  <td>{row.type.name}{row.type.paid ? '' : <div className="profile-subtext">Unpaid</div>}</td>
                  <td className="stf-nowrap">{leaveDates(row)}</td>
                  <td className="stf-num">{row.days}</td>
                  <td><span className="stf-clip" title={row.reason || undefined}>{row.reason}</span></td>
                  <td><Pill meta={LEAVE_STATUS[row.status]} />{decisionText(row) ? <div className="profile-subtext stf-wrap">{decisionText(row)}</div> : null}</td>
                  <td className="actions-column"><RowActions row={{ ...row, can: { cancel: row.can.cancel } }} onDecide={onDecide} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="empty-state">
          <Icon className="ti ti-calendar-time" />
          <h4>No leave yet</h4>
          <p>You have not applied for leave in {data.year}.</p>
          <button type="button" className="legacy-btn legacy-btn-success" onClick={onApply}><Icon className="ti ti-plus" /> Apply for Leave</button>
        </div>
      )}
    </>
  );
}

// ── Everyone's requests ───────────────────────────────────────────────────────

function Requests({ version, onDecide, onCalendar }) {
  const [status, setStatus] = useState('pending');
  const [locationId, setLocationId] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [options, setOptions] = useState(null);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const timer = window.setTimeout(() => { setQ(searchInput.trim()); setPage(1); }, 350);
    return () => window.clearTimeout(timer);
  }, [searchInput]);
  useEffect(() => {
    const controller = new AbortController();
    getStaffOptions({ signal: controller.signal }).then(setOptions).catch(() => {});
    return () => controller.abort();
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    listLeaveRequests({ status, locationId, q, page, perPage: pageSize }, { signal: controller.signal })
      .then(setData)
      .catch((err) => { if (!controller.signal.aborted) setError(apiError(err, 'Could not load the leave requests.').message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [status, locationId, q, page, pageSize, version, reloadKey]);

  const centreOptions = useMemo(() => [{ value: '', label: 'All Centres' }, ...(options?.centres || []).map((c) => ({ value: String(c.id), label: c.name }))], [options]);
  const rows = data?.rows || [];
  const firstLoad = loading && !data;
  const filtered = Boolean(locationId);

  function exportExcel() {
    const head = ['Staff Code', 'Name', 'Centre', 'Leave Type', 'Paid', 'From', 'To', 'Half Day', 'Days', 'Reason', 'Status', 'Requested By', 'Decided By', 'Decision Note'];
    const body = rows.map((r) => [r.staff.staffCode || '', r.staff.name, r.staff.centre?.name || '', r.type.name, r.type.paid ? 'Yes' : 'No', r.fromDate, r.toDate, r.halfDay ? HALF_DAY_OPTIONS[r.halfDay].label : '', r.days, r.reason || '',
      LEAVE_STATUS[r.status].label, r.requestedBy?.name || '', (r.status === 'cancelled' ? r.cancelledBy?.name : r.decidedBy?.name) || '', (r.status === 'cancelled' ? r.cancelNote : r.decisionNote) || '']);
    downloadXlsx(`staff-leave-${status || 'all'}.xlsx`, { sheetName: 'Leave', rows: [['Staff leave requests (the rows on screen)'], [], head, ...body], boldRows: [0, 2] });
  }

  return (
    <>
      <StatRow data-testid="leave-request-counts" loading={firstLoad}>
        {LEAVE_STATUSES.map((value) => (
          <StatCard key={value} icon={LEAVE_STATUS[value].icon || 'ti-clipboard'} tone={STATUS_TONE[value] || 'teal'} value={data?.counts ? data.counts[value] ?? 0 : '—'} label={LEAVE_STATUS[value].label} />
        ))}
      </StatRow>
      <div className="rf-tabs" role="tablist" aria-label="Status">
        {[...LEAVE_STATUSES, ''].map((value) => (
          <button key={value || 'all'} type="button" role="tab" aria-selected={status === value} className={`rf-tab ${status === value ? 'is-on' : ''}`} onClick={() => { setStatus(value); setPage(1); }}>
            {value ? LEAVE_STATUS[value].label : 'All'}{data?.counts && value ? <span>{data.counts[value] ?? 0}</span> : null}
          </button>
        ))}
      </div>
      <div className="filter-bar payments-filter-bar">
        <SearchBar value={searchInput} onChange={setSearchInput} placeholder="Search by name or staff code..." maxLength={80} />
        <FilterDropdown label="All Centres" value={locationId} options={centreOptions} maxHeight="280px" onChange={(value) => { setLocationId(value); setPage(1); }} />
        {filtered ? <button type="button" className="payments-clear-btn" onClick={() => { setLocationId(''); setPage(1); }}><Icon className="ti ti-close" /> Clear</button> : null}
        <div className="stf-filter-end"><button type="button" className="filter-toggle-btn" onClick={exportExcel} disabled={!rows.length}><Icon className="ti ti-download" /> Export Excel</button></div>
      </div>

      {!loading && error ? <LoadError title="Could not load requests" message={error} onRetry={() => setReloadKey((k) => k + 1)} /> : null}
      {!error && (firstLoad || rows.length > 0) ? (
        <div className="students-table-container">
          <table className={`students-table ${firstLoad ? 'thead-loading' : ''} ${loading && data ? 'co-table-refreshing' : ''}`} data-testid="leave-requests-table">
            <thead><tr><th>Staff</th><th>Leave</th><th>Dates</th><th className="stf-num">Days</th><th>Reason</th><th>Status</th><th className="actions-column" aria-label="Actions" /></tr></thead>
            {firstLoad ? <SkeletonRows columns={7} /> : (
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id} data-testid={`leave-row-${row.id}`}>
                    <td><span className="profile-name">{row.staff.name}</span><div className="profile-subtext">{[row.staff.staffCode, row.staff.centre?.name].filter(Boolean).join(' · ')}</div></td>
                    <td className="stf-nowrap">{row.type.name}{row.type.paid ? '' : <div className="profile-subtext">Unpaid</div>}</td>
                    <td><span className="stf-nowrap">{leaveDates(row)}</span><div className="profile-subtext stf-wrap">{row.requestedVia === 'hr' ? `Entered by ${row.requestedBy?.name || 'HR'}` : 'Applied by the staff member'} · {fmtMoment(row.requestedAt)}</div></td>
                    <td className="stf-num">{row.days}</td>
                    <td><span className="stf-clip" title={row.reason || undefined}>{row.reason}</span></td>
                    <td><Pill meta={LEAVE_STATUS[row.status]} />{decisionText(row) ? <div className="profile-subtext stf-wrap">{decisionText(row)}</div> : null}{row.status === 'pending' && row.mine ? <div className="profile-subtext stf-wrap">Your own request: someone else decides it.</div> : null}</td>
                    <td className="actions-column"><RowActions row={row} onDecide={onDecide} onCalendar={onCalendar} /></td>
                  </tr>
                ))}
              </tbody>
            )}
          </table>
        </div>
      ) : null}
      {!loading && !error && data && rows.length === 0 ? (
        <div className="empty-state">
          <Icon className="ti ti-calendar-time" />
          <h4>No leave requests</h4>
          <p>{filtered || q ? 'No request matches the search and filters.' : `There is no ${status ? LEAVE_STATUS[status].label.toLowerCase() : ''} leave request.`}</p>
        </div>
      ) : null}
      {data && !error ? <Pager page={page} lastPage={data.lastPage || 1} total={data.total} shown={rows.length} pageSize={pageSize} onPage={setPage} onPageSize={(size) => { setPageSize(size); setPage(1); }} /> : null}
    </>
  );
}

// ── Balances ──────────────────────────────────────────────────────────────────

function Balances({ version, canManage, onLedger }) {
  const thisYear = Number(todayInstitute().slice(0, 4));
  const [year, setYear] = useState(thisYear);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(searchInput.trim()), 350);
    return () => window.clearTimeout(timer);
  }, [searchInput]);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    getLeaveBalances({ year, search }, { signal: controller.signal })
      .then(setData)
      .catch((err) => { if (!controller.signal.aborted) setError(apiError(err, 'Could not load the balances.').message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [year, search, version, reloadKey]);

  const types = data?.types || [];
  const rows = data?.rows || [];
  const firstLoad = loading && !data;
  const yearOptions = [thisYear - 1, thisYear, thisYear + 1].map((y) => ({ value: String(y), label: String(y) }));

  function exportExcel() {
    const head = ['Staff Code', 'Name', 'Centre', ...types.flatMap((t) => [`${t.name} used`, `${t.name} left`])];
    const body = rows.map(({ staff, balances }) => [staff.staffCode || '', staff.name, staff.centre?.name || '', ...types.flatMap((t) => { const b = balances.find((x) => x.typeId === t.id); return [b ? b.used : 0, b && b.quota !== null ? b.available : '']; })]);
    downloadXlsx(`staff-leave-balances-${year}.xlsx`, { sheetName: 'Balances', rows: [[`Staff leave balances, ${year}`], ['Days. "Left" is blank for a leave type with no yearly limit and leaves out days awaiting approval.'], [], head, ...body], boldRows: [0, 3] });
  }

  return (
    <>
      <div className="filter-bar payments-filter-bar">
        <SearchBar value={searchInput} onChange={setSearchInput} placeholder="Search by name or staff code..." maxLength={80} />
        <FilterDropdown label="Year" value={String(year)} options={yearOptions} onChange={(value) => setYear(Number(value) || thisYear)} />
        <div className="stf-filter-end"><button type="button" className="filter-toggle-btn" onClick={exportExcel} disabled={!rows.length}><Icon className="ti ti-download" /> Export Excel</button></div>
      </div>
      {!loading && error ? <LoadError title="Could not load balances" message={error} onRetry={() => setReloadKey((k) => k + 1)} /> : null}
      {!error && (firstLoad || rows.length > 0) ? (
        <div className="students-table-container">
          <table className={`students-table ${firstLoad ? 'thead-loading' : ''} ${loading && data ? 'co-table-refreshing' : ''}`} data-testid="leave-balances-table">
            <thead><tr><th>Staff</th>{types.map((t) => <th key={t.id} className="stf-num">{t.name}</th>)}<th className="actions-column" aria-label="Actions" /></tr></thead>
            {firstLoad ? <SkeletonRows columns={4} /> : (
              <tbody>
                {rows.map(({ staff, balances }) => (
                  <tr key={staff.id} data-testid={`leave-balance-row-${staff.id}`}>
                    <td><span className="profile-name">{staff.name}</span><div className="profile-subtext">{[staff.staffCode, staff.centre?.name].filter(Boolean).join(' · ')}</div></td>
                    {types.map((t) => {
                      const b = balances.find((x) => x.typeId === t.id);
                      if (!b) return <td key={t.id} className="stf-num">-</td>;
                      return (
                        <td key={t.id} className="stf-num">
                          {b.quota === null ? <>{b.used} used</> : <><strong className={b.available <= 0 ? 'stf-bad' : ''}>{b.available}</strong> of {b.credited}</>}
                          {b.pending ? <div className="profile-subtext">{b.pending} awaiting</div> : null}
                        </td>
                      );
                    })}
                    <td className="actions-column">
                      <ActionMenu label={`Actions for ${staff.name}`} items={[{ icon: 'ti-notepad', label: canManage ? 'Ledger / Adjust' : 'Ledger', onClick: () => onLedger({ staff, year }) }]} />
                    </td>
                  </tr>
                ))}
              </tbody>
            )}
          </table>
        </div>
      ) : null}
      {!loading && !error && data && rows.length === 0 ? (
        <div className="empty-state"><Icon className="ti ti-wallet" /><h4>No staff</h4><p>{search ? 'No staff member matches this search.' : 'There is no active staff member. Staff are added under People, Staff.'}</p></div>
      ) : null}
    </>
  );
}

// ── Leave types ───────────────────────────────────────────────────────────────

function LeaveTypes({ canManage, showToast }) {
  const [types, setTypes] = useState(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setError('');
    getLeaveTypes({ signal: controller.signal }).then(setTypes)
      .catch((err) => { if (!controller.signal.aborted) setError(apiError(err, 'Could not load the leave types.').message); });
    return () => controller.abort();
  }, [reloadKey]);

  if (error) return <LoadError title="Could not load leave types" message={error} onRetry={() => setReloadKey((k) => k + 1)} />;
  return (
    <>
      <div className="filter-bar payments-filter-bar">
        <p className="stf-toolbar-note">The yearly quota is credited to every staff member at the start of the calendar year. A type without a quota has no limit.</p>
        {canManage ? <div className="stf-filter-end"><button type="button" className="filter-toggle-btn" onClick={() => setEditing({})} data-testid="leave-type-add"><Icon className="ti ti-plus" /> Add Leave Type</button></div> : null}
      </div>
      <div className="students-table-container">
        <table className={`students-table ${types ? '' : 'thead-loading'}`} data-testid="leave-types-table">
          <thead><tr><th>Code</th><th>Name</th><th>Paid</th><th className="stf-num">Days a Year</th><th>Status</th>{canManage ? <th className="actions-column" aria-label="Actions" /> : null}</tr></thead>
          {!types ? <SkeletonRows columns={canManage ? 6 : 5} rows={3} /> : (
            <tbody>
              {types.map((type) => (
                <tr key={type.id} data-testid={`leave-type-row-${type.code}`}>
                  <td><strong>{type.code}</strong></td>
                  <td>{type.name}</td>
                  <td>{type.paid ? 'Paid' : <span className="stf-warn">Unpaid (loss of pay)</span>}</td>
                  <td className="stf-num">{type.yearlyQuota === null ? 'No limit' : type.yearlyQuota}</td>
                  <td><Pill meta={type.active ? { label: 'Active', tone: 'refunded' } : { label: 'Inactive', tone: 'revoked' }} /></td>
                  {canManage ? <td className="actions-column">
                    <ActionMenu label={`Actions for ${type.name}`} items={[{ icon: 'ti-pencil', label: 'Edit', onClick: () => setEditing(type) }]} />
                  </td> : null}
                </tr>
              ))}
            </tbody>
          )}
        </table>
      </div>
      {editing ? <TypeDrawer type={editing} onClose={() => setEditing(null)} onSaved={(saved) => { setEditing(null); showToast('success', 'Leave Type Saved', saved.name); setReloadKey((k) => k + 1); }} /> : null}
    </>
  );
}

function TypeDrawer({ type, onClose, onSaved }) {
  const isNew = !type.id;
  const [form, setForm] = useState({ code: type.code || '', name: type.name || '', paid: type.paid ?? true, limited: isNew ? true : type.yearlyQuota !== null, yearlyQuota: type.yearlyQuota === null || type.yearlyQuota === undefined ? '' : String(type.yearlyQuota), active: type.active ?? true });
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const submitOnce = useSubmitOnce();
  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));

  function submit(event) {
    event.preventDefault();
    submitOnce(save);
  }

  async function save(idempotencyKey) {
    const found = {};
    if (!/^[A-Za-z0-9]{1,8}$/.test(form.code.trim())) found.code = 'Enter a short code of letters and digits, such as CL.';
    if (form.name.trim().length < 2) found.name = 'Enter the name of the leave type.';
    if (form.limited && (!/^\d+(\.[05])?$/.test(form.yearlyQuota) || Number(form.yearlyQuota) > 365)) found.yearlyQuota = 'Enter the days a year, in whole or half days.';
    setErrors(found);
    if (Object.keys(found).length) return;
    setSaving(true);
    try {
      onSaved(await saveLeaveType(type.id, { code: form.code.trim().toUpperCase(), name: form.name.trim(), paid: form.paid, yearlyQuota: form.limited ? Number(form.yearlyQuota) : null, active: form.active }, { idempotencyKey }));
    } catch (err) {
      setErrors({ ...apiFieldErrors(err), form: apiError(err, 'Could not save the leave type.').message });
      setSaving(false);
      throw err;
    }
  }

  return (
    <Drawer icon="ti-settings" title={isNew ? 'Add Leave Type' : `Edit ${type.name}`} busy={saving} onClose={onClose} onSubmit={submit}
      footer={(
        <>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" className="legacy-btn legacy-btn-success" disabled={saving} data-testid="leave-type-save"><Icon className="ti ti-check" /> {saving ? 'Saving…' : 'Save Leave Type'}</button>
        </>
      )}>
      <div className="stf-grid">
        <Field label="Code" required error={errors.code}><input type="text" className="float-control" maxLength={8} value={form.code} disabled={saving} onChange={(event) => set('code', event.target.value.toUpperCase())} autoFocus={isNew} /></Field>
        <Field label="Name" required error={errors.name}><input type="text" className="float-control" maxLength={60} value={form.name} disabled={saving} onChange={(event) => set('name', event.target.value)} /></Field>
        <Field label="Pay" required error={errors.paid}>
          <Select className="float-control" value={form.paid ? '1' : '0'} disabled={saving} onChange={(event) => set('paid', event.target.value === '1')} aria-label="Pay">
            <option value="1">Paid</option>
            <option value="0">Unpaid (loss of pay)</option>
          </Select>
        </Field>
        <Field label="Yearly Limit" required>
          <Select className="float-control" value={form.limited ? '1' : '0'} disabled={saving} onChange={(event) => set('limited', event.target.value === '1')} aria-label="Yearly limit">
            <option value="1">A number of days a year</option>
            <option value="0">No limit</option>
          </Select>
        </Field>
        {form.limited ? <Field label="Days a Year" required error={errors.yearlyQuota} hint="Whole or half days."><input type="text" inputMode="decimal" className="float-control" value={form.yearlyQuota} disabled={saving} onChange={(event) => set('yearlyQuota', event.target.value.replace(/[^\d.]/g, ''))} /></Field> : null}
        {!isNew ? (
          <Field label="Status" required>
            <Select className="float-control" value={form.active ? '1' : '0'} disabled={saving} onChange={(event) => set('active', event.target.value === '1')} aria-label="Status">
              <option value="1">Active</option>
              <option value="0">Inactive (no new requests)</option>
            </Select>
          </Field>
        ) : null}
      </div>
      {!isNew ? <p className="rf-note"><Icon className="ti ti-info-alt" /> <span>A new quota applies to staff who have not been credited for the year yet. Change one person's balance with an adjustment under Balances.</span></p> : null}
      <FormError message={errors.form} />
    </Drawer>
  );
}

// ── Apply (own) or enter for a staff member (HR) ──────────────────────────────

function ApplyDrawer({ own, onClose, onSaved }) {
  const today = todayInstitute();
  const [types, setTypes] = useState(null);
  const [people, setPeople] = useState(null); // HR: [{ staff, balances }]
  const [mine, setMine] = useState(null);
  const [form, setForm] = useState({ staffId: '', leaveTypeId: '', fromDate: today, toDate: today, halfDay: 0, reason: '' });
  const [preview, setPreview] = useState(null);
  const [previewError, setPreviewError] = useState('');
  const [errors, setErrors] = useState({});
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const submitOnce = useSubmitOnce();
  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const year = Number(form.fromDate.slice(0, 4));

  useEffect(() => {
    const controller = new AbortController();
    const config = { signal: controller.signal };
    const fail = (err) => { if (!controller.signal.aborted) setLoadError(apiError(err, 'Could not load the leave form.').message); };
    if (own) getMyLeave(year, config).then((data) => { setMine(data); setTypes(data.types); }).catch(fail);
    else {
      getLeaveTypes(config).then(setTypes).catch(fail);
      getLeaveBalances({ year }, config).then((data) => setPeople(data.rows)).catch(fail);
    }
    return () => controller.abort();
  }, [own, year]);

  const single = form.fromDate === form.toDate;
  const halfDay = single ? form.halfDay : 0;
  const staffId = own ? mine?.staff?.id : Number(form.staffId) || null;
  useEffect(() => {
    setPreview(null);
    setPreviewError('');
    if (!staffId || !form.fromDate || !form.toDate || form.toDate < form.fromDate) return undefined;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      previewLeave({ staffId: own ? undefined : staffId, fromDate: form.fromDate, toDate: form.toDate, halfDay }, { signal: controller.signal })
        .then(setPreview)
        .catch((err) => { if (!controller.signal.aborted) setPreviewError(apiError(err, 'Could not count the days.').message); });
    }, 250);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [own, staffId, form.fromDate, form.toDate, halfDay]);

  const activeTypes = (types || []).filter((type) => type.active);
  const balances = own ? mine?.balances : people?.find((row) => row.staff.id === staffId)?.balances;
  const balance = balances?.find((b) => b.typeId === Number(form.leaveTypeId));
  const short = balance && balance.quota !== null && preview && preview.days > balance.available;

  function submit(event) {
    event.preventDefault();
    submitOnce(save);
  }

  async function save(idempotencyKey) {
    const found = {};
    if (!own && !form.staffId) found.staffId = 'Choose the staff member.';
    if (!form.leaveTypeId) found.leaveTypeId = 'Choose the leave type.';
    if (!form.fromDate) found.fromDate = 'Choose the first day.';
    if (!form.toDate || form.toDate < form.fromDate) found.toDate = 'The last day cannot be before the first day.';
    if (form.reason.trim().length < 3) found.reason = 'Say what the leave is for.';
    setErrors(found);
    if (Object.keys(found).length) return;
    setSaving(true);
    try {
      const body = { leaveTypeId: Number(form.leaveTypeId), fromDate: form.fromDate, toDate: form.toDate, halfDay, reason: form.reason.trim() };
      onSaved(await requestLeave(own ? body : { ...body, staffId: Number(form.staffId) }, { own, idempotencyKey }));
    } catch (err) {
      const fields = apiFieldErrors(err);
      const message = apiError(err, 'Could not save the leave.').message;
      // A refusal tied to one field (the balance, the dates) is shown at that field only.
      setErrors(Object.values(fields).includes(message) ? fields : { ...fields, form: message });
      setSaving(false);
      throw err;
    }
  }

  const noProfile = own && mine && !mine.staff;
  return (
    <Drawer icon="ti-calendar-time" title={own ? 'Apply for Leave' : 'Enter Leave for Staff'} busy={saving} onClose={onClose} onSubmit={submit}
      footer={(
        <>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" className="legacy-btn legacy-btn-success" disabled={saving || noProfile || !types || (preview && preview.days === 0)} data-testid="leave-apply-save"><Icon className="ti ti-check" /> {saving ? 'Saving…' : (own ? 'Send Request' : 'Save Request')}</button>
        </>
      )}>
      <FormError message={loadError} />
      {noProfile ? <p className="rf-note is-warning"><Icon className="ti ti-alert" /> <span>Your login is not linked to a staff profile yet. Ask HR to link it under People, Staff.</span></p> : null}
      {!own ? (
        <Field label="Staff Member" required error={errors.staffId}>
          <Select className="float-control" value={form.staffId} disabled={saving || !people} onChange={(event) => set('staffId', event.target.value)} aria-label="Staff member">
            <option value="">{people ? 'Choose a staff member' : 'Loading…'}</option>
            {(people || []).map(({ staff }) => <option key={staff.id} value={staff.id}>{staff.name}{staff.staffCode ? ` (${staff.staffCode})` : ''}</option>)}
          </Select>
        </Field>
      ) : null}
      <Field label="Leave Type" required error={errors.leaveTypeId} hint={balance ? (balance.quota === null ? `${balance.used} days used this year. No yearly limit.` : `${balance.available} of ${balance.credited} days left in ${year}${balance.pending ? `, ${balance.pending} awaiting approval` : ''}.`) : undefined}>
        <Select className="float-control" value={form.leaveTypeId} disabled={saving || !types} onChange={(event) => set('leaveTypeId', event.target.value)} aria-label="Leave type">
          <option value="">{types ? 'Choose a leave type' : 'Loading…'}</option>
          {activeTypes.map((type) => <option key={type.id} value={type.id}>{type.name}{type.paid ? '' : ' (unpaid)'}</option>)}
        </Select>
      </Field>
      <div className="stf-grid">
        <Field label="First Day" required error={errors.fromDate}><DateInput type="date" className="float-control" value={form.fromDate} disabled={saving} onChange={(event) => setForm((current) => ({ ...current, fromDate: event.target.value, toDate: current.toDate < event.target.value ? event.target.value : current.toDate }))} /></Field>
        <Field label="Last Day" required error={errors.toDate}><DateInput type="date" className="float-control" value={form.toDate} min={form.fromDate} disabled={saving} onChange={(event) => set('toDate', event.target.value)} /></Field>
      </div>
      {single ? (
        <Field label="Part of the Day" required error={errors.halfDay}>
          <Select className="float-control" value={String(form.halfDay)} disabled={saving} onChange={(event) => set('halfDay', Number(event.target.value))} aria-label="Part of the day">
            {HALF_DAY_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </Select>
        </Field>
      ) : null}
      <Field label="Reason" required error={errors.reason}><textarea className="float-control" maxLength={NOTE_MAX} value={form.reason} disabled={saving} onChange={(event) => set('reason', event.target.value)} /></Field>
      {preview ? (
        <p className={`rf-note ${preview.days === 0 || short ? 'is-warning' : ''}`} data-testid="leave-preview">
          <Icon className="ti ti-info-alt" />
          <span>
            {preview.days === 0 ? 'No working day falls in these dates, so there is nothing to apply for.' : <>This leave is charged <strong>{fmtDays(preview.days)}</strong>.</>}
            {preview.skipped.length ? ` Not charged: ${preview.skipped.map((s) => `${fmtDate(s.date, { year: false })} (${s.why})`).join(', ')}.` : ''}
            {short ? ` Only ${balance.available} ${balance.available === 1 ? 'day is' : 'days are'} left, so this request will be refused.` : ''}
          </span>
        </p>
      ) : null}
      {previewError ? <p className="rf-note is-warning"><Icon className="ti ti-alert" /> <span>{previewError}</span></p> : null}
      <FormError message={errors.form} />
    </Drawer>
  );
}

// ── Approve, reject or cancel ─────────────────────────────────────────────────

const DECIDE = {
  approve: { title: 'Approve Leave', icon: 'ti-check', button: 'Approve Leave', noteLabel: 'Note (optional)', required: false, text: 'The days are taken from the balance and the leave shows in attendance and payroll.' },
  reject: { title: 'Reject Leave', icon: 'ti-close', button: 'Reject Leave', noteLabel: 'Reason', required: true, text: 'The staff member sees this reason.' },
  cancel: { title: 'Cancel Leave', icon: 'ti-back-left', button: 'Cancel Leave', noteLabel: 'Note (optional)', required: false, text: 'A cancelled leave no longer shows in attendance. Days already taken from the balance are given back.' },
};

function DecideDrawer({ row, action, onCalendar, onClose, onSaved }) {
  const meta = DECIDE[action];
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const submitOnce = useSubmitOnce();

  function submit(event) {
    event.preventDefault();
    submitOnce(save);
  }

  async function save(idempotencyKey) {
    if (meta.required && note.trim().length < 3) { setErrors({ note: 'Say why the leave is rejected.' }); return; }
    setSaving(true);
    setErrors({});
    try {
      onSaved(await decideLeave(row.id, action, note.trim(), { idempotencyKey }));
    } catch (err) {
      setErrors({ ...apiFieldErrors(err), form: apiError(err, 'Could not save the decision.').message });
      setSaving(false);
      throw err;
    }
  }

  return (
    <Drawer icon={meta.icon} title={meta.title} busy={saving} onClose={onClose} onSubmit={submit}
      footer={(
        <>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={saving}>Close</button>
          <button type="submit" className={`legacy-btn ${action === 'approve' ? 'legacy-btn-success' : 'legacy-btn-danger'}`} disabled={saving} data-testid="leave-decide-save"><Icon className={`ti ${meta.icon}`} /> {saving ? 'Saving…' : meta.button}</button>
        </>
      )}>
      <dl className="rf-summary">
        <div><dt>Staff member</dt><dd>{row.staff.name}{onCalendar ? <button type="button" className="stf-link" style={{ display: 'block', marginTop: 4 }} onClick={() => onCalendar(row)}>Attendance calendar</button> : null}</dd></div>
        <div><dt>Leave</dt><dd>{row.type.name}{row.type.paid ? '' : ' (unpaid)'}</dd></div>
        <div><dt>Dates</dt><dd>{leaveDates(row)}</dd></div>
        <div><dt>Days</dt><dd className="rf-amount">{row.days}</dd></div>
        <div className="is-wide"><dt>Reason</dt><dd style={{ fontWeight: 400 }}>{row.reason || '-'}</dd></div>
        <div className="is-wide"><dt>Now</dt><dd><Pill meta={LEAVE_STATUS[row.status]} /></dd></div>
      </dl>
      <Field label={meta.noteLabel} required={meta.required} error={errors.note}><textarea className="float-control" maxLength={NOTE_MAX} value={note} disabled={saving} onChange={(event) => setNote(event.target.value)} autoFocus /></Field>
      <p className="rf-note"><Icon className="ti ti-info-alt" /> <span>{meta.text}</span></p>
      <FormError message={errors.form} />
    </Drawer>
  );
}

// ── One staff member's ledger, with adjustments ──────────────────────────────

function LedgerDrawer({ staff, year, canManage, onClose, onChanged, showToast }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [form, setForm] = useState({ leaveTypeId: '', direction: 'add', days: '', note: '' });
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const submitOnce = useSubmitOnce();
  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));

  useEffect(() => {
    const controller = new AbortController();
    getLeaveLedger(staff.id, year, { signal: controller.signal }).then(setData)
      .catch((err) => { if (!controller.signal.aborted) setError(apiError(err, 'Could not load the ledger.').message); });
    return () => controller.abort();
  }, [staff.id, year, reloadKey]);

  function submit(event) {
    event.preventDefault();
    if (canManage) submitOnce(save);
  }

  async function save(idempotencyKey) {
    const found = {};
    if (!form.leaveTypeId) found.leaveTypeId = 'Choose the leave type.';
    if (!/^\d+(\.[05])?$/.test(form.days) || Number(form.days) <= 0) found.days = 'Enter the days, in whole or half days.';
    if (form.note.trim().length < 3) found.note = 'Say why the balance is changed.';
    setErrors(found);
    if (Object.keys(found).length) return;
    setSaving(true);
    try {
      await adjustLeave(staff.id, { leaveTypeId: Number(form.leaveTypeId), year, days: (form.direction === 'add' ? 1 : -1) * Number(form.days), note: form.note.trim() }, { idempotencyKey });
      showToast('success', 'Balance Adjusted', `${staff.name}: ${form.direction === 'add' ? '+' : '-'}${form.days} ${Number(form.days) === 1 ? 'day' : 'days'}.`);
      setForm({ leaveTypeId: '', direction: 'add', days: '', note: '' });
      setReloadKey((k) => k + 1);
      onChanged();
      setSaving(false);
    } catch (err) {
      setErrors({ ...apiFieldErrors(err), form: apiError(err, 'Could not adjust the balance.').message });
      setSaving(false);
      throw err;
    }
  }

  return (
    <Drawer icon="ti-notepad" title={`${staff.name}: leave of ${year}`} label="Leave ledger" wide busy={saving} onClose={onClose} onSubmit={submit}
      footer={<button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={saving}>Close</button>}>
      {!data && !error ? <div className="co-drawer-state"><Icon className="ti ti-reload co-spin" /> Loading the ledger…</div> : null}
      <FormError message={error} />
      {data ? (
        <>
          <div className="students-table-container">
            <table className="students-table" data-testid="leave-ledger-balances">
              <thead><tr><th>Leave Type</th><th className="stf-num">Credited</th><th className="stf-num">Used</th><th className="stf-num">Awaiting</th><th className="stf-num">Left</th></tr></thead>
              <tbody>
                {data.balances.map((b) => (
                  <tr key={b.typeId}><td>{b.name}{b.paid ? '' : ' (unpaid)'}</td><td className="stf-num">{b.quota === null ? 'No limit' : b.credited}</td><td className="stf-num">{b.used}</td><td className="stf-num">{b.pending}</td><td className="stf-num"><strong>{b.quota === null ? '-' : b.available}</strong></td></tr>
                ))}
              </tbody>
            </table>
          </div>
          <Section icon="ti-time" title="Ledger">
            {data.entries.length ? (
              <ul className="stf-list" data-testid="leave-ledger-entries">
                {data.entries.map((entry) => (
                  <li key={entry.id}>
                    <span><strong>{entry.type.name}</strong>: {ENTRY_LABEL[entry.entryType] || entry.entryType}{entry.note ? <small>{entry.note}</small> : null}<small>{(typeof entry.by === 'string' ? entry.by : entry.by?.name) || 'System'} · {fmtMoment(entry.at)}</small></span>
                    <span className={`stf-amount ${entry.days < 0 ? 'stf-bad' : 'stf-good'}`}>{entry.days > 0 ? '+' : ''}{entry.days}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="stf-hint">Nothing was credited or taken in {year}.</p>}
          </Section>
          {canManage ? (
            <Section icon="ti-pencil" title="Adjust a balance">
              <div className="stf-grid">
                <Field label="Leave Type" required error={errors.leaveTypeId}>
                  <Select className="float-control" value={form.leaveTypeId} disabled={saving} onChange={(event) => set('leaveTypeId', event.target.value)} aria-label="Leave type">
                    <option value="">Choose a leave type</option>
                    {data.balances.filter((b) => b.quota !== null).map((b) => <option key={b.typeId} value={b.typeId}>{b.name}</option>)}
                  </Select>
                </Field>
                <Field label="Change" required>
                  <Select className="float-control" value={form.direction} disabled={saving} onChange={(event) => set('direction', event.target.value)} aria-label="Change">
                    <option value="add">Add days</option>
                    <option value="remove">Take days away</option>
                  </Select>
                </Field>
                <Field label="Days" required error={errors.days}><input type="text" inputMode="decimal" className="float-control" value={form.days} disabled={saving} onChange={(event) => set('days', event.target.value.replace(/[^\d.]/g, ''))} /></Field>
                <Field label="Reason" required error={errors.note}><input type="text" className="float-control" maxLength={NOTE_MAX} value={form.note} disabled={saving} onChange={(event) => set('note', event.target.value)} /></Field>
              </div>
              <FormError message={errors.form} />
              <div className="stf-actions"><button type="submit" className="legacy-btn legacy-btn-success" disabled={saving} data-testid="leave-adjust-save"><Icon className="ti ti-check" /> {saving ? 'Saving…' : 'Save Adjustment'}</button></div>
            </Section>
          ) : null}
        </>
      ) : null}
    </Drawer>
  );
}
