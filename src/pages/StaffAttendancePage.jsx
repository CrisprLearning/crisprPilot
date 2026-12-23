import React, { useEffect, useMemo, useState } from 'react';
import DateInput from '../components/DatePicker';
import ActionMenu from '../components/ActionMenu';
import Icon from '../components/Icon';
import { TileSkeletons } from '../components/SummaryTile';
import SearchBar from '../components/SearchBar';
import Select from '../components/Select';
import FilterDropdown from '../components/FilterDropdown';
import HeaderActions from '../components/HeaderActions';
import { confirmDialog } from '../components/DialogHost';
import { Drawer, Field, FormError, LoadError, MonthStepper, Section, SkeletonRows, StatCard, StatRow, fmtDate, fmtDays, fmtMinutes, fmtMoment, fmtTime, monthLabel, todayInstitute } from '../components/staff/StaffKit';
import { apiError, apiFieldErrors } from '../lib/api';
import useSubmitOnce from '../lib/useSubmitOnce';
import { usePermission } from '../lib/userStore';
import { downloadXlsx } from '../lib/xlsxExport';
import {
  ATTENDANCE_STATUS, MANUAL_STATUSES, WEEKDAYS, clearAttendanceMark, getAttendanceDay, getAttendanceMonth, getStaffAttendance, getStaffOptions, markAttendance, saveAttendanceRules,
} from '../lib/staffApi';
import './OrdersPage.css';
import { useToast } from '../lib/toast';

// People → Staff Attendance (crispr-api /api/admin/staff-attendance). A day
// is read from the staff member's biometric punches (first in, last out), the
// holidays of their centre, their weekly off and their approved leave. HR can
// set a day by hand with a reason (staffAttendance.manage); the mark wins over
// the punches until it is cleared, and every change is kept in a log.

const VIEWS = [{ value: 'month', label: 'Month Grid', icon: 'ti-calendar-stats' }, { value: 'day', label: 'Day View', icon: 'ti-calendar' }, { value: 'summary', label: 'Monthly Summary', icon: 'ti-clipboard' }];

function cellClass(day) {
  if (!day || !day.s) return '';
  return `is-${day.s}${day.l ? ' is-late' : ''}${day.m ? ' is-manual' : ''}`;
}

function cellText(day) {
  if (!day || !day.s) return '';
  if (day.s === 'on_leave') return day.c || 'L';
  if (day.s === 'half_day' && day.c) return `½${day.c}`;
  return ATTENDANCE_STATUS[day.s]?.short || '';
}

export default function StaffAttendancePage() {
  const showToast = useToast();
  const today = todayInstitute();
  const { can } = usePermission();
  const canManage = can('staffAttendance.manage');
  const canEditRules = can('settings.edit');
  const [view, setView] = useState('month');
  const [month, setMonth] = useState(today.slice(0, 7));
  const [date, setDate] = useState(today);
  const [locationId, setLocationId] = useState('');
  const [department, setDepartment] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [options, setOptions] = useState(null);
  const [monthData, setMonthData] = useState(null);
  const [dayData, setDayData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [selected, setSelected] = useState(() => new Set());
  const [marking, setMarking] = useState(null); // { staff: [], date, current }
  const [detailOf, setDetailOf] = useState(null);
  const [rulesOpen, setRulesOpen] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(searchInput.trim()), 350);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    const controller = new AbortController();
    getStaffOptions({ signal: controller.signal }).then(setOptions).catch(() => {});
    return () => controller.abort();
  }, []);

  const isDay = view === 'day';
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadError('');
    const filters = { locationId, department, search };
    const request = isDay ? getAttendanceDay({ date, ...filters }, { signal: controller.signal }) : getAttendanceMonth({ month, ...filters }, { signal: controller.signal });
    request
      .then((data) => { if (isDay) setDayData(data); else setMonthData(data); })
      .catch((error) => { if (!controller.signal.aborted) setLoadError(apiError(error, 'Could not load the attendance.').message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [isDay, month, date, locationId, department, search, reloadKey]);

  useEffect(() => { setSelected(new Set()); }, [date, locationId, department, search, view]);

  const reload = () => setReloadKey((key) => key + 1);
  const centreOptions = useMemo(() => [{ value: '', label: 'All Centres' }, ...(options?.centres || []).map((centre) => ({ value: String(centre.id), label: centre.name }))], [options]);
  const departmentOptions = useMemo(() => [{ value: '', label: 'All Departments' }, ...(options?.departments || []).map((name) => ({ value: name, label: name }))], [options]);
  const data = isDay ? dayData : monthData;
  const rules = data?.rules;
  const rows = data?.rows || [];
  const firstLoad = loading && !data;

  function exportExcel() {
    if (!monthData) return;
    const days = monthData.days;
    const summaryHead = ['Staff Code', 'Name', 'Designation', 'Centre', 'Present', 'Half Days', 'Absent', 'Leave Days (Paid)', 'Leave Days (Unpaid)', 'Holidays', 'Weekly Off', 'Late Days', 'Hours Worked', 'Payable Days', 'Loss-of-Pay Days'];
    const summary = monthData.rows.map(({ staff, summary: s }) => [staff.staffCode || '', staff.name, staff.designation || '', staff.centre?.name || '', s.present, s.halfDay, s.absent, s.paidLeaveHalfDays / 2, s.unpaidLeaveHalfDays / 2, s.holiday, s.weekOff, s.late,
      Math.round((s.workedMinutes / 60) * 100) / 100, s.payableDays, s.lopDays]);
    const gridHead = ['Staff Code', 'Name', ...days.map((day) => `${Number(day.date.slice(8))} ${WEEKDAYS[day.weekday].slice(0, 3)}`)];
    const grid = monthData.rows.map(({ staff, days: byDate }) => [staff.staffCode || '', staff.name, ...days.map((day) => { const cell = byDate[day.date]; return `${cellText(cell)}${cell?.l ? ' (late)' : ''}`; })]);
    const title = `Staff attendance, ${monthLabel(monthData.month)}`;
    downloadXlsx(`staff-attendance-${monthData.month}.xlsx`, {
      sheets: [
        { sheetName: 'Summary', rows: [[title], ['Days are counted in halves. Payable days include holidays, weekly offs and paid leave.'], [], summaryHead, ...summary], boldRows: [0, 3] },
        { sheetName: 'Daily', rows: [[title], ['P present, H half day, A absent, HD holiday, WO weekly off; a leave shows its type code.'], [], gridHead, ...grid], boldRows: [0, 3] },
      ],
    });
  }

  function openMark(staffList, onDate, current) {
    if (!canManage || onDate > today) return;
    setMarking({ staff: staffList, date: onDate, current });
  }

  // The month's totals, added up from the rows on screen.
  const monthTotals = useMemo(() => (monthData?.rows || []).reduce((sum, { summary: s }) => ({
    absent: sum.absent + (s.absent || 0), leave: sum.leave + ((s.paidLeaveHalfDays || 0) + (s.unpaidLeaveHalfDays || 0)) / 2, late: sum.late + (s.late || 0), lop: sum.lop + (s.lopDays || 0),
  }), { absent: 0, leave: 0, late: 0, lop: 0 }), [monthData]);

  const toggle = (id) => setSelected((current) => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next; });

  return (
    <section className="orders-page refunds-page stf-page data-table-page">

      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="ti ti-calendar-stats" /></span>
          <div>
            <h2>Staff Attendance</h2>
            <p>Each day is read from the biometric punches, the holidays of the centre, the weekly off and approved leave. A day set by hand shows a border and keeps its reason.</p>
          </div>
        </div>
        <HeaderActions
          actions={[
            { key: 'rules', icon: 'ti-settings', label: <span data-testid="attendance-rules">Rules</span>, note: 'Shift start, late and half day limits, weekly off', disabled: !rules, onSelect: () => setRulesOpen(true) },
            { key: 'export', icon: 'ti-download', label: 'Export Excel', note: 'The month on screen: summary and daily sheet', disabled: isDay || !monthData || !monthData.rows.length, onSelect: exportExcel },
          ]}
        />
      </div>

      <div className="section-tabs" role="tablist" aria-label="View">
        {VIEWS.map((entry) => (
          <button key={entry.value} type="button" role="tab" aria-selected={view === entry.value} onClick={() => setView(entry.value)}><Icon className={`ti ${entry.icon}`} /> {entry.label}</button>
        ))}
      </div>

      <div className="filter-bar payments-filter-bar">
        {isDay
          ? <label className="co-date-filter">Date <DateInput type="date" value={date} max={today} onChange={(event) => { if (event.target.value) setDate(event.target.value); }} aria-label="Date" /></label>
          : <MonthStepper value={month} max={today.slice(0, 7)} onChange={setMonth} />}
        <SearchBar value={searchInput} onChange={setSearchInput} placeholder="Search by name or staff code..." maxLength={80} />
        <FilterDropdown label="All Centres" value={locationId} options={centreOptions} maxHeight="280px" onChange={setLocationId} />
        <FilterDropdown label="All Departments" value={department} options={departmentOptions} maxHeight="280px" onChange={setDepartment} />
        {locationId || department ? <button type="button" className="payments-clear-btn" onClick={() => { setLocationId(''); setDepartment(''); }}><Icon className="ti ti-close" /> Clear</button> : null}
        {isDay && canManage && selected.size > 0 ? (
          <button type="button" className="legacy-btn legacy-btn-success" onClick={() => openMark(rows.filter((row) => selected.has(row.staff.id)).map((row) => row.staff), date, null)} data-testid="attendance-mark-selected"><Icon className="ti ti-pencil" /> Mark {selected.size} Selected</button>
        ) : null}
      </div>

      {!loading && loadError ? <LoadError title="Could not load attendance" message={loadError} onRetry={reload} /> : null}

      {!isDay && firstLoad ? <TileSkeletons count={5} /> : null}
      {!loadError && !isDay && monthData && rows.length > 0 ? (
        <StatRow data-testid="attendance-month-counts">
          <StatCard icon="ti-users" tone="indigo" value={rows.length} label="Staff" sub={monthLabel(monthData.month)} />
          <StatCard icon="ti-close" tone="red" value={monthTotals.absent} label="Absent Days" />
          <StatCard icon="ti-calendar-time" tone="teal" value={monthTotals.leave} label="Leave Days" />
          <StatCard icon="ti-time" tone="orange" value={monthTotals.late} label="Late Days" />
          <StatCard icon="ti-money" tone="red" value={monthTotals.lop} label="Loss-of-Pay Days" />
        </StatRow>
      ) : null}

      {!loadError && view === 'month' && monthData && rows.length > 0 ? (
        <>
          <div className={`stf-grid-wrap ${loading ? 'co-table-refreshing' : ''}`}>
            <table className="stf-att" data-testid="attendance-grid">
              <thead>
                <tr>
                  <th className="stf-att-name">Staff</th>
                  {monthData.days.map((day) => (
                    <th key={day.date} className={`${day.holidayName || rules.weekOffDays.includes(day.weekday) ? 'is-off' : ''} ${day.date === today ? 'is-today' : ''}`} title={day.holidayName || undefined}>
                      {Number(day.date.slice(8))}<small>{WEEKDAYS[day.weekday].slice(0, 2)}</small>
                    </th>
                  ))}
                  <th title="Payable days">Pay</th>
                  <th title="Loss-of-pay days">LOP</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ staff, days, summary }) => (
                  <tr key={staff.id}>
                    <td className="stf-att-name">
                      <button type="button" className="name-link" title="Punch times and change log" onClick={() => setDetailOf(staff)}>{staff.name}</button>
                      <small>{[staff.staffCode, staff.designation].filter(Boolean).join(' · ')}</small>
                    </td>
                    {monthData.days.map((day) => {
                      const cell = days[day.date];
                      const status = cell?.s;
                      const clickable = canManage && day.date <= today && status !== 'not_employed';
                      const label = `${staff.name}, ${fmtDate(day.date)}: ${status ? ATTENDANCE_STATUS[status].label : (day.date > today ? 'not yet' : 'no punch yet')}${cell?.l ? ', late' : ''}${cell?.m ? ', set by hand' : ''}`;
                      return (
                        <td key={day.date}>
                          <button type="button" className={`stf-cell ${cellClass(cell)}`} disabled={!clickable} title={label} aria-label={label} onClick={() => openMark([staff], day.date, status)}>{cellText(cell)}</button>
                        </td>
                      );
                    })}
                    <td className="stf-att-sum">{summary.payableDays}</td>
                    <td className={`stf-att-sum ${summary.lopDays > 0 ? 'stf-bad' : ''}`}>{summary.lopDays}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="stf-legend">
            {['present', 'half_day', 'absent', 'on_leave', 'holiday', 'week_off'].map((status) => <span key={status}><i className={`stf-cell is-${status}`}>{ATTENDANCE_STATUS[status].short}</i> {ATTENDANCE_STATUS[status].label}</span>)}
            <span><i className="stf-cell is-present is-late">P</i> Late (after {rules.shiftStart} plus {rules.lateGraceMinutes} min)</span>
            <span><i className="stf-cell is-present is-manual">P</i> Set by hand</span>
            {canManage ? <span className="stf-legend-tip">Click a day to set it by hand. Click a name for the punch times and the change log.</span> : null}
          </div>
        </>
      ) : null}

      {!loadError && view === 'summary' && (firstLoad || rows.length > 0) ? (
        <div className="students-table-container">
          <table className={`students-table ${firstLoad ? 'thead-loading' : ''} ${loading && monthData ? 'co-table-refreshing' : ''}`} data-testid="attendance-summary">
            <thead>
              <tr>
                <th>Staff</th><th>Centre</th><th className="stf-num">Present</th><th className="stf-num">Half Days</th><th className="stf-num">Absent</th><th className="stf-num">Leave</th>
                <th className="stf-num">Holidays</th><th className="stf-num">Weekly Off</th><th className="stf-num">Late</th><th className="stf-num">Hours</th><th className="stf-num">Payable Days</th><th className="stf-num">LOP Days</th>
              </tr>
            </thead>
            {firstLoad ? <SkeletonRows columns={12} /> : (
              <tbody>
                {rows.map(({ staff, summary: s }) => (
                  <tr key={staff.id}>
                    <td><button type="button" className="name-link" title="Punch times and change log" onClick={() => setDetailOf(staff)}>{staff.name}</button><div className="profile-subtext">{[staff.staffCode, staff.designation].filter(Boolean).join(' · ')}</div></td>
                    <td>{staff.centre?.name || '-'}</td>
                    <td className="stf-num">{s.present}</td>
                    <td className="stf-num">{s.halfDay}</td>
                    <td className={`stf-num ${s.absent ? 'stf-bad' : ''}`}>{s.absent}</td>
                    <td className="stf-num">{(s.paidLeaveHalfDays + s.unpaidLeaveHalfDays) / 2}{s.unpaidLeaveHalfDays ? <div className="profile-subtext">{s.unpaidLeaveHalfDays / 2} unpaid</div> : null}</td>
                    <td className="stf-num">{s.holiday}</td>
                    <td className="stf-num">{s.weekOff}</td>
                    <td className={`stf-num ${s.late ? 'stf-warn' : ''}`}>{s.late}</td>
                    <td className="stf-num">{fmtMinutes(s.workedMinutes)}</td>
                    <td className="stf-num"><strong>{s.payableDays}</strong></td>
                    <td className={`stf-num ${s.lopDays > 0 ? 'stf-bad' : ''}`}>{s.lopDays}</td>
                  </tr>
                ))}
              </tbody>
            )}
          </table>
        </div>
      ) : null}

      {!loadError && isDay && (dayData || firstLoad) ? (
        <StatRow data-testid="attendance-day-counts" loading={!dayData}>
          {[['present', 'Present', 'ti-check', 'green'], ['half_day', 'Half day', 'ti-hourglass', 'teal'], ['absent', 'Absent', 'ti-close', 'red'], ['on_leave', 'On leave', 'ti-calendar-time', 'indigo'], ['late', 'Late', 'ti-time', 'orange'], ['unmarked', 'No punch yet', 'ti-help-alt', 'teal']].map(([key, label, icon, tone]) => (
            <StatCard key={key} icon={icon} tone={tone} value={dayData ? dayData.counts[key] || 0 : '—'} label={label} />
          ))}
        </StatRow>
      ) : null}
      {!loadError && isDay && (firstLoad || rows.length > 0) ? (
        <div className="students-table-container">
          <table className={`students-table ${firstLoad ? 'thead-loading' : ''} ${loading && dayData ? 'co-table-refreshing' : ''}`} data-testid="attendance-day">
            <thead>
              <tr>
                {canManage ? <th style={{ width: 36 }}><input type="checkbox" className="stf-pick" aria-label="Select everyone" checked={rows.length > 0 && selected.size === rows.length} onChange={(event) => setSelected(event.target.checked ? new Set(rows.map((row) => row.staff.id)) : new Set())} /></th> : null}
                <th>Staff</th><th>Centre</th><th>Status</th><th className="stf-num">First In</th><th className="stf-num">Last Out</th><th className="stf-num">Hours</th><th>Note</th>{canManage ? <th className="actions-column" aria-label="Actions" /> : null}
              </tr>
            </thead>
            {firstLoad ? <SkeletonRows columns={canManage ? 9 : 7} /> : (
              <tbody>
                {rows.map((row) => (
                  <tr key={row.staff.id} data-testid={`attendance-day-row-${row.staff.id}`}>
                    {canManage ? <td><input type="checkbox" className="stf-pick" aria-label={`Select ${row.staff.name}`} checked={selected.has(row.staff.id)} onChange={() => toggle(row.staff.id)} /></td> : null}
                    <td><button type="button" className="name-link" title="Punch times and change log" onClick={() => setDetailOf(row.staff)}>{row.staff.name}</button><div className="profile-subtext">{[row.staff.staffCode, row.staff.designation].filter(Boolean).join(' · ')}</div></td>
                    <td>{row.staff.centre?.name || '-'}</td>
                    <td>
                      {row.status ? <span className={`stf-cell is-chip is-${row.status}`}>{ATTENDANCE_STATUS[row.status].label}</span> : <span className="profile-subtext">No punch yet</span>}
                      {row.late ? <div className="profile-subtext stf-warn">Late by {row.lateByMinutes} min</div> : null}
                    </td>
                    <td className="stf-num">{fmtTime(row.firstIn)}</td>
                    <td className="stf-num">{row.lastOut && row.lastOut !== row.firstIn ? fmtTime(row.lastOut) : '-'}</td>
                    <td className="stf-num">{row.workedMinutes ? fmtMinutes(row.workedMinutes) : '-'}</td>
                    <td>
                      {row.manual ? <div><Icon className="ti ti-pencil" /> {row.manual.reason}<div className="profile-subtext">by {row.manual.by?.name || 'someone'} · {fmtMoment(row.manual.at)}</div></div> : null}
                      {row.leave ? <div>{row.leave.typeName}{row.leave.half ? ' (half day)' : ''}{row.leave.paid ? '' : ', unpaid'}</div> : null}
                      {row.holidayName ? <div>{row.holidayName}</div> : null}
                    </td>
                    {canManage ? <td className="actions-column">
                      <ActionMenu label={`Actions for ${row.staff.name}`} items={[{ icon: 'ti-pencil', label: 'Mark Attendance', onClick: () => openMark([row.staff], date, row.status) }]} />
                    </td> : null}
                  </tr>
                ))}
              </tbody>
            )}
          </table>
        </div>
      ) : null}

      {!isDay && firstLoad && view === 'month' ? <div className="co-drawer-state"><Icon className="ti ti-reload co-spin" /> Loading the month…</div> : null}

      {!loading && !loadError && data && rows.length === 0 ? (
        <div className="empty-state">
          <Icon className="ti ti-calendar-stats" />
          <h4>No staff</h4>
          <p>{search || locationId || department ? 'No staff member matches the search and filters.' : `Nobody was on the rolls ${isDay ? `on ${fmtDate(date)}` : `in ${monthLabel(month)}`}. Staff are added under People, Staff.`}</p>
        </div>
      ) : null}

      {marking ? (
        <MarkDrawer marking={marking} onClose={() => setMarking(null)} onSaved={(result) => {
          setMarking(null);
          setSelected(new Set());
          showToast('success', 'Attendance Marked', result.marked ? `${result.marked} ${result.marked === 1 ? 'day' : 'days'} set by hand.` : 'Nothing changed: the day already had this mark.');
          reload();
        }} />
      ) : null}
      {detailOf ? <StaffMonthDrawer staff={detailOf} month={isDay ? date.slice(0, 7) : month} canManage={canManage} today={today} onClose={() => setDetailOf(null)} onChanged={reload} showToast={showToast} /> : null}
      {rulesOpen && rules ? <RulesDrawer rules={rules} canEdit={canEditRules} onClose={() => setRulesOpen(false)} onSaved={() => { setRulesOpen(false); showToast('success', 'Rules Saved', 'Attendance is read again with the new rules.'); reload(); }} /> : null}
    </section>
  );
}

// ── Set a day by hand ─────────────────────────────────────────────────────────

function MarkDrawer({ marking, onClose, onSaved }) {
  const [status, setStatus] = useState(marking.current && MANUAL_STATUSES.includes(marking.current) && marking.current !== 'present' ? 'present' : (marking.current === 'present' ? 'absent' : 'present'));
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const submitOnce = useSubmitOnce();
  const names = marking.staff.map((staff) => staff.name);

  function submit(event) {
    event.preventDefault();
    submitOnce(save);
  }

  async function save(idempotencyKey) {
    if (reason.trim().length < 3) { setErrors({ reason: 'Say why the day is set by hand.' }); return; }
    setSaving(true);
    setErrors({});
    try {
      onSaved(await markAttendance({ staffIds: marking.staff.map((staff) => staff.id), date: marking.date, status, reason: reason.trim() }, { idempotencyKey }));
    } catch (err) {
      setErrors({ ...apiFieldErrors(err), form: apiError(err, 'Could not mark the attendance.').message });
      setSaving(false);
      throw err;
    }
  }

  return (
    <Drawer icon="ti-pencil" title="Mark Attendance" busy={saving} onClose={onClose} onSubmit={submit}
      footer={(
        <>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" className="legacy-btn legacy-btn-success" disabled={saving} data-testid="attendance-mark-save"><Icon className="ti ti-check" /> {saving ? 'Saving…' : 'Save Mark'}</button>
        </>
      )}>
      <dl className="rf-summary">
        <div><dt>Day</dt><dd>{fmtDate(marking.date, { weekday: true })}</dd></div>
        <div><dt>{names.length === 1 ? 'Staff member' : `${names.length} staff members`}</dt><dd>{names.slice(0, 4).join(', ')}{names.length > 4 ? ` and ${names.length - 4} more` : ''}</dd></div>
        {names.length === 1 ? <div className="is-wide"><dt>Now</dt><dd style={{ fontWeight: 400 }}>{marking.current ? ATTENDANCE_STATUS[marking.current].label : 'No punch yet'}</dd></div> : null}
      </dl>
      <Field label="Set the Day To" required error={errors.status}>
        <Select className="float-control" value={status} disabled={saving} onChange={(event) => setStatus(event.target.value)} aria-label="Status">
          {MANUAL_STATUSES.map((value) => <option key={value} value={value}>{ATTENDANCE_STATUS[value].label}</option>)}
        </Select>
      </Field>
      <Field label="Reason" required error={errors.reason} hint="Kept with the mark and in the change log.">
        <textarea className="float-control" maxLength={240} value={reason} disabled={saving} onChange={(event) => setReason(event.target.value)} autoFocus />
      </Field>
      <p className="rf-note"><Icon className="ti ti-info-alt" /> <span>The mark wins over the punches of this day until it is cleared. Leave is not set here: it comes from an approved leave request.</span></p>
      {errors.date || errors.staffIds ? <FormError message={errors.date || errors.staffIds} /> : <FormError message={errors.form} />}
    </Drawer>
  );
}

// ── One staff member's month ──────────────────────────────────────────────────

function StaffMonthDrawer({ staff, month, canManage, today, onClose, onChanged, showToast }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    getStaffAttendance(staff.id, month, { signal: controller.signal }).then(setData)
      .catch((err) => { if (!controller.signal.aborted) setError(apiError(err, 'Could not load the month.').message); });
    return () => controller.abort();
  }, [staff.id, month, reloadKey]);

  async function clear(day) {
    const ok = await confirmDialog({ title: `Clear the mark of ${fmtDate(day.date)}?`, message: 'The day is read from the punches, leave and holidays again. The change is written to the log.', confirmLabel: 'Clear Mark', danger: true });
    if (!ok) return;
    setBusy(true);
    try {
      await clearAttendanceMark({ staffId: staff.id, date: day.date, reason: 'Cleared from the console' });
      showToast('success', 'Mark Cleared', `${staff.name}, ${fmtDate(day.date)}`);
      setReloadKey((key) => key + 1);
      onChanged();
    } catch (err) {
      showToast('error', 'Could Not Clear', apiError(err, 'Could not clear the mark.').message);
    } finally {
      setBusy(false);
    }
  }

  const s = data?.summary;
  return (
    <Drawer icon="ti-calendar-stats" title={`${staff.name}: ${monthLabel(month)}`} label="Attendance of the month" wide onClose={onClose}
      footer={<button type="button" className="legacy-btn legacy-btn-default" onClick={onClose}>Close</button>}>
      {!data && !error ? <div className="co-drawer-state"><Icon className="ti ti-reload co-spin" /> Loading the month…</div> : null}
      <FormError message={error} />
      {data ? (
        <>
          <dl className="rf-summary" data-testid="attendance-staff-summary">
            <div><dt>Payable days</dt><dd className="rf-amount">{s.payableDays}</dd></div>
            <div><dt>Loss-of-pay days</dt><dd className="rf-amount">{s.lopDays}</dd></div>
            <div><dt>Present / half days / absent</dt><dd>{s.present} / {s.halfDay} / {s.absent}</dd></div>
            <div><dt>Leave / holidays / weekly off</dt><dd>{(s.paidLeaveHalfDays + s.unpaidLeaveHalfDays) / 2} / {s.holiday} / {s.weekOff}</dd></div>
            <div><dt>Late days</dt><dd>{s.late}</dd></div>
            <div><dt>Hours worked</dt><dd>{fmtMinutes(s.workedMinutes)}</dd></div>
          </dl>
          <div className="students-table-container">
            <table className="students-table" data-testid="attendance-staff-days">
              <thead><tr><th>Day</th><th>Status</th><th className="stf-num">In</th><th className="stf-num">Out</th><th className="stf-num">Hours</th><th>Note</th>{canManage ? <th aria-label="Actions" /> : null}</tr></thead>
              <tbody>
                {data.days.filter((day) => day.date <= today || day.status).map((day) => (
                  <tr key={day.date}>
                    <td style={{ whiteSpace: 'nowrap' }}>{fmtDate(day.date, { weekday: true, year: false })}</td>
                    <td>{day.status ? <span className={`stf-cell is-chip is-${day.status}${day.manual ? ' is-manual' : ''}`}>{ATTENDANCE_STATUS[day.status].label}</span> : <span className="profile-subtext">No punch yet</span>}{day.late ? <div className="profile-subtext stf-warn">Late by {day.lateByMinutes} min</div> : null}</td>
                    <td className="stf-num">{fmtTime(day.firstIn)}</td>
                    <td className="stf-num">{day.lastOut && day.lastOut !== day.firstIn ? fmtTime(day.lastOut) : '-'}</td>
                    <td className="stf-num">{day.workedMinutes ? fmtMinutes(day.workedMinutes) : '-'}</td>
                    <td>
                      {day.manual ? <span>{day.manual.reason}<span className="profile-subtext" style={{ display: 'block' }}>by {day.manual.by?.name || 'someone'}</span></span> : null}
                      {day.leave ? <span>{day.leave.typeName}{day.leave.half ? ' (half day)' : ''}{day.leave.paid ? '' : ', unpaid'}</span> : null}
                      {day.holidayName && !day.manual ? <span>{day.holidayName}</span> : null}
                    </td>
                    {canManage ? <td>
                      <ActionMenu label="Day actions" disabled={Boolean(busy)} items={[day.manual && { icon: 'ti-close', label: 'Clear Mark', danger: true, onClick: () => clear(day) }]} />
                    </td> : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Section icon="ti-time" title="Changes made by hand this month">
            {data.log.length ? (
              <ul className="stf-list" data-testid="attendance-log">
                {data.log.map((entry) => (
                  <li key={entry.id}>
                    <span><strong>{fmtDate(entry.date)}</strong>: {entry.fromStatus ? ATTENDANCE_STATUS[entry.fromStatus]?.label : 'No punch'} to {entry.toStatus ? ATTENDANCE_STATUS[entry.toStatus]?.label : 'no punch'}<small>{entry.reason}</small></span>
                    <small style={{ textAlign: 'right' }}>{entry.by?.name || 'System'}<br />{fmtMoment(entry.at)}</small>
                  </li>
                ))}
              </ul>
            ) : <p className="stf-hint">No day of this month was set by hand.</p>}
          </Section>
        </>
      ) : null}
    </Drawer>
  );
}

// ── The rules (Settings, group `staff`) ───────────────────────────────────────

function RulesDrawer({ rules, canEdit, onClose, onSaved }) {
  const [form, setForm] = useState({ shiftStart: rules.shiftStart, lateGraceMinutes: String(rules.lateGraceMinutes), halfDayMinutes: String(rules.halfDayMinutes), weekOffDays: rules.weekOffDays });
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const submitOnce = useSubmitOnce();
  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const toggleDay = (day) => set('weekOffDays', form.weekOffDays.includes(day) ? form.weekOffDays.filter((d) => d !== day) : [...form.weekOffDays, day].sort());

  function submit(event) {
    event.preventDefault();
    if (canEdit) submitOnce(save);
  }

  async function save(idempotencyKey) {
    const found = {};
    if (!/^\d{2}:\d{2}$/.test(form.shiftStart)) found.shiftStart = 'Enter the time the shift starts.';
    if (!/^\d+$/.test(form.lateGraceMinutes) || Number(form.lateGraceMinutes) > 180) found.lateGraceMinutes = 'Enter 0 to 180 minutes.';
    if (!/^\d+$/.test(form.halfDayMinutes) || Number(form.halfDayMinutes) > 720) found.halfDayMinutes = 'Enter 0 to 720 minutes.';
    if (form.weekOffDays.length > 6) found.weekOffDays = 'At least one day has to be a working day.';
    setErrors(found);
    if (Object.keys(found).length) return;
    setSaving(true);
    try {
      await saveAttendanceRules({ shiftStart: form.shiftStart, lateGraceMinutes: Number(form.lateGraceMinutes), halfDayMinutes: Number(form.halfDayMinutes), weekOffDays: form.weekOffDays }, { idempotencyKey });
      onSaved();
    } catch (err) {
      setErrors({ ...apiFieldErrors(err), form: apiError(err, 'Could not save the rules.').message });
      setSaving(false);
      throw err;
    }
  }

  return (
    <Drawer icon="ti-settings" title="Attendance Rules" busy={saving} onClose={onClose} onSubmit={submit}
      footer={(
        <>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={saving}>{canEdit ? 'Cancel' : 'Close'}</button>
          {canEdit ? <button type="submit" className="legacy-btn legacy-btn-success" disabled={saving} data-testid="attendance-rules-save"><Icon className="ti ti-check" /> {saving ? 'Saving…' : 'Save Rules'}</button> : null}
        </>
      )}>
      {!canEdit ? <p className="rf-note is-warning"><Icon className="ti ti-lock" /> <span>These rules are settings. Only someone who can edit Settings can change them.</span></p> : null}
      <Field label="Shift Start" required error={errors.shiftStart} hint="A staff profile can carry its own shift start."><DateInput type="time" className="float-control" value={form.shiftStart} disabled={!canEdit || saving} onChange={(event) => set('shiftStart', event.target.value)} /></Field>
      <Field label="Late After (minutes of grace)" required error={errors.lateGraceMinutes} hint="A first punch later than the shift start plus this is late."><input type="text" inputMode="numeric" className="float-control" value={form.lateGraceMinutes} disabled={!canEdit || saving} onChange={(event) => set('lateGraceMinutes', event.target.value.replace(/\D/g, ''))} /></Field>
      <Field label="Half Day Below (minutes worked)" required error={errors.halfDayMinutes} hint={`Now ${fmtMinutes(Number(form.halfDayMinutes) || 0)}. Fewer minutes between the first and last punch count as half a day. A single punch counts as present.`}><input type="text" inputMode="numeric" className="float-control" value={form.halfDayMinutes} disabled={!canEdit || saving} onChange={(event) => set('halfDayMinutes', event.target.value.replace(/\D/g, ''))} /></Field>
      <Section icon="ti-calendar" title="Weekly off days">
        <div className="stf-checks">
          {WEEKDAYS.map((day, index) => <label key={day} className={form.weekOffDays.includes(index) ? 'is-on' : ''}><input type="checkbox" checked={form.weekOffDays.includes(index)} disabled={!canEdit || saving} onChange={() => toggleDay(index)} /> {day}</label>)}
        </div>
        {errors.weekOffDays ? <span className="co-field-error">{errors.weekOffDays}</span> : <p className="stf-hint">A staff profile can carry its own weekly off days.</p>}
      </Section>
      <p className="rf-note"><Icon className="ti ti-info-alt" /> <span>Changing a rule changes how every day is read, past months too. A payroll run already approved keeps the days it was approved with ({fmtDays(0.5)} steps).</span></p>
      <FormError message={errors.form} />
    </Drawer>
  );
}
