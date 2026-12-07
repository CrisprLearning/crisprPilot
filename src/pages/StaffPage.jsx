import React, { useEffect, useMemo, useState } from 'react';
import ToastRegion from '../components/ToastRegion';
import Icon from '../components/Icon';
import Select from '../components/Select';
import FilterDropdown from '../components/FilterDropdown';
import HeaderActions from '../components/HeaderActions';
import { confirmDialog } from '../components/DialogHost';
import { Drawer, Field, FormError, LoadError, Pager, Pill, RowMenu, Section, SkeletonRows, StatCard, StatRow, fmtDate, fmtMoment, todayInstitute, useToasts } from '../components/staff/StaffKit';
import { apiError, apiFieldErrors } from '../lib/api';
import useSubmitOnce from '../lib/useSubmitOnce';
import { currencySymbol, exportMoneyNote, formatMoney, paiseToRupeesInput, paiseToRupeesNumber, rupeesInputError, rupeesToPaise } from '../lib/money';
import { formatPhone, mobileProblem, phoneOf, phonePayload } from '../lib/phone';
import PhoneField from '../components/PhoneField';
import { downloadXlsx } from '../lib/xlsxExport';
import {
  BANK_STATUS, EMPLOYMENT_TYPES, SALARY_COMPONENT_MAX, WEEKDAYS, addStaffBank, addStaffBiometric, deleteStaff, deleteStaffBank, getStaff, getStaffBank,
  getStaffOptions, listStaff, revokeStaffBiometric, saveStaff, setStaffActive, verifyStaffBank,
} from '../lib/staffApi';
import './OrdersPage.css';

// People → Staff (crispr-api /api/admin/staff): everyone on the rolls, with or
// without a console login. Seeing it needs staff.view and changing it
// staff.manage. The salary structure is shown only with payroll.view and set
// only with payroll.manage. The payout account is verified by a penny drop at
// the payout gateway, like an instructor's.

const TABS = [{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }, { value: 'all', label: 'All' }];

export default function StaffPage() {
  const [status, setStatus] = useState('active');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [locationId, setLocationId] = useState('');
  const [department, setDepartment] = useState('');
  const [employmentType, setEmploymentType] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [result, setResult] = useState(null);
  const [options, setOptions] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [editing, setEditing] = useState(null); // { id } or { id: null }
  const [bankOf, setBankOf] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [exporting, setExporting] = useState(false);
  const { toasts, showToast, dismiss } = useToasts();

  useEffect(() => {
    const timer = window.setTimeout(() => { setSearch(searchInput.trim()); setPage(1); }, 350);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    const controller = new AbortController();
    getStaffOptions({ signal: controller.signal }).then(setOptions).catch(() => {});
    return () => controller.abort();
  }, [reloadKey]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadError('');
    listStaff({ search, locationId, department, employmentType, status, page, perPage: pageSize }, { signal: controller.signal })
      .then((data) => {
        setResult(data);
        if (data.rows.length === 0 && data.total > 0 && page > data.lastPage) setPage(data.lastPage);
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setResult(null);
        setLoadError(apiError(error, 'Could not load the staff.').message);
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [search, locationId, department, employmentType, status, page, pageSize, reloadKey]);

  const reload = () => setReloadKey((key) => key + 1);
  const viewer = result?.viewer || {};
  const rows = result?.rows || [];
  const firstLoad = loading && !result;
  const counts = result?.counts || {};
  const hasFilters = Boolean(search || locationId || department || employmentType);
  const centreOptions = useMemo(() => [{ value: '', label: 'All Centres' }, ...(options?.centres || []).map((centre) => ({ value: String(centre.id), label: centre.name }))], [options]);
  const departmentOptions = useMemo(() => [{ value: '', label: 'All Departments' }, ...(options?.departments || []).map((name) => ({ value: name, label: name }))], [options]);
  const typeOptions = [{ value: '', label: 'All Types' }, ...EMPLOYMENT_TYPES];
  const columns = viewer.canSeeSalary ? 8 : 7;

  async function toggleActive(staff) {
    const off = staff.active;
    const ok = await confirmDialog({
      title: off ? `Switch off ${staff.name}?` : `Switch on ${staff.name}?`,
      message: off
        ? 'The profile leaves the attendance and leave pages and is left out of new payroll runs. Nothing is deleted, and it can be switched on again.'
        : 'The profile comes back to attendance, leave and payroll.',
      confirmLabel: off ? 'Switch Off' : 'Switch On',
      danger: off,
    });
    if (!ok) return;
    setBusyId(staff.id);
    try {
      await setStaffActive(staff.id, !off);
      showToast('success', off ? 'Profile Switched Off' : 'Profile Switched On', staff.name);
    } catch (error) {
      showToast('error', 'Could Not Change', apiError(error, 'Could not change the profile.').message);
    } finally {
      setBusyId(null);
      reload();
    }
  }

  async function remove(staff) {
    const ok = await confirmDialog({
      title: `Delete ${staff.name}?`,
      message: 'Only a profile with no attendance, leave or payroll on record can be deleted. For someone who has left, switch the profile off instead.',
      confirmLabel: 'Delete Profile',
      danger: true,
    });
    if (!ok) return;
    setBusyId(staff.id);
    try {
      await deleteStaff(staff.id);
      showToast('success', 'Profile Deleted', staff.name);
    } catch (error) {
      showToast('error', 'Could Not Delete', apiError(error, 'Could not delete the profile.').message);
    } finally {
      setBusyId(null);
      reload();
    }
  }

  async function exportExcel() {
    setExporting(true);
    try {
      const all = [];
      for (let p = 1; p <= 50; p += 1) {
        const data = await listStaff({ search, locationId, department, employmentType, status, page: p, perPage: 200 });
        all.push(...data.rows);
        if (p >= data.lastPage) break;
      }
      const money = viewer.canSeeSalary;
      const head = ['Staff Code', 'Name', 'Designation', 'Department', 'Centre', 'Employment', 'Mobile', 'Email', 'Date of Joining', 'Date of Exit', 'Status', 'Login', 'Payout Account', 'Account Status',
        ...(money ? ['Basic', 'Allowances', 'Gross', 'Fixed Deductions', 'Net'].map((label) => `${label} (${currencySymbol()})`) : [])];
      const body = all.map((staff) => [staff.staffCode || '', staff.name, staff.designation || '', staff.department || '', staff.centre?.name || '', staff.employmentTypeLabel, formatPhone(staff, 'mobile'), staff.email || '',
        staff.dateOfJoining, staff.dateOfExit || '', staff.active ? 'Active' : 'Inactive', staff.login?.name || '', staff.bankAccount?.summary || '', staff.bankAccount ? BANK_STATUS[staff.bankAccount.status]?.label : '',
        ...(money && staff.salary ? [staff.salary.basic, staff.salary.gross - staff.salary.basic, staff.salary.gross, staff.salary.fixedDeductions, staff.salary.net].map((minor) => paiseToRupeesNumber(minor, { currency: staff.salary.currency })) : [])]);
      downloadXlsx(`staff-${todayInstitute()}.xlsx`, { sheetName: 'Staff', rows: [['Staff'], [money ? exportMoneyNote() : `Exported on ${fmtDate(todayInstitute())}`], [], head, ...body], boldRows: [0, 3] });
    } catch (error) {
      showToast('error', 'Could Not Export', apiError(error, 'Could not export the staff.').message);
    } finally {
      setExporting(false);
    }
  }

  return (
    <section className="orders-page refunds-page stf-page data-table-page">
      <ToastRegion toasts={toasts} onDismiss={dismiss} />

      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="ti ti-users" /></span>
          <div>
            <h2>Staff</h2>
            <p>Everyone on the rolls, teaching or not, with or without a console login. A profile carries the salary structure and the payout account that Payroll pays into.</p>
          </div>
        </div>
        <HeaderActions
          actions={[
            viewer.canManage && { key: 'add', icon: 'ti-plus', label: <span data-testid="staff-add">Add Staff</span>, onSelect: () => setEditing({ id: null }) },
            { key: 'export', icon: 'ti-download', label: exporting ? 'Exporting…' : 'Export Excel', note: 'The profiles that match the filters', disabled: exporting || !rows.length, onSelect: exportExcel },
          ]}
        />
      </div>

      <StatRow data-testid="staff-stats">
        <StatCard icon="ti-users" tone="indigo" value={result ? (counts.active || 0) + (counts.inactive || 0) : '…'} label="Staff Profiles" />
        <StatCard icon="ti-user-check" tone="green" value={result ? counts.active || 0 : '…'} label="Active" />
        <StatCard icon="ti-na" tone="orange" value={result ? counts.inactive || 0 : '…'} label="Inactive" />
      </StatRow>

      <div className="rf-tabs" role="tablist" aria-label="Profile status">
        {TABS.map((tab) => (
          <button key={tab.value} type="button" role="tab" aria-selected={status === tab.value} className={`rf-tab ${status === tab.value ? 'is-on' : ''}`} onClick={() => { setStatus(tab.value); setPage(1); }}>
            {tab.label} <span>{result ? (tab.value === 'all' ? (counts.active || 0) + (counts.inactive || 0) : counts[tab.value] || 0) : '…'}</span>
          </button>
        ))}
      </div>

      <div className="filter-bar payments-filter-bar">
        <div className="search-wrapper">
          <Icon className={`ti ${searchInput ? 'ti-close' : 'ti-search'}`} onClick={() => setSearchInput('')} />
          <input type="text" className="search-input" placeholder="Search by name, staff code or mobile..." value={searchInput} maxLength={80} onChange={(event) => setSearchInput(event.target.value)} />
        </div>
        <FilterDropdown label="All Centres" value={locationId} options={centreOptions} maxHeight="280px" onChange={(value) => { setLocationId(value); setPage(1); }} />
        <FilterDropdown label="All Departments" value={department} options={departmentOptions} maxHeight="280px" onChange={(value) => { setDepartment(value); setPage(1); }} />
        <FilterDropdown label="All Types" value={employmentType} options={typeOptions} onChange={(value) => { setEmploymentType(value); setPage(1); }} />
        {hasFilters ? <button type="button" className="payments-clear-btn" onClick={() => { setSearchInput(''); setSearch(''); setLocationId(''); setDepartment(''); setEmploymentType(''); setPage(1); }}><Icon className="ti ti-close" /> Clear</button> : null}
      </div>

      {!loading && loadError ? <LoadError title="Could Not Load Staff" message={loadError} onRetry={reload} /> : null}

      {!loadError && (firstLoad || rows.length > 0) ? (
        <div className="students-table-container">
          <table className={`students-table ${firstLoad ? 'thead-loading' : ''} ${loading && result ? 'co-table-refreshing' : ''}`}>
            <thead>
              <tr>
                <th>Staff</th>
                <th>Centre</th>
                <th>Employment</th>
                <th>Joined</th>
                {viewer.canSeeSalary ? <th className="stf-num">Monthly Salary</th> : null}
                <th>Payout Account</th>
                <th>Status</th>
                <th className="actions-column">Actions</th>
              </tr>
            </thead>
            {firstLoad ? <SkeletonRows columns={columns} /> : (
              <tbody>
                {rows.map((staff) => {
                  const busy = busyId === staff.id;
                  return (
                    <tr key={staff.id} data-testid={`staff-row-${staff.id}`}>
                      <td>
                        <button type="button" className="name-link" title={viewer.canManage ? 'Edit profile' : 'View profile'} onClick={() => setEditing({ id: staff.id })}>{staff.name}</button>
                        <div className="profile-subtext">{[staff.staffCode, staff.designation].filter(Boolean).join(' · ')}</div>
                        {staff.login ? <div className="profile-subtext"><Icon className="ti ti-user" /> Login: {staff.login.name}</div> : null}
                      </td>
                      <td>
                        <div>{staff.centre?.name || '-'}</div>
                        <div className="profile-subtext">{staff.department || ''}</div>
                      </td>
                      <td className="stf-nowrap">{staff.employmentTypeLabel}</td>
                      <td className="stf-nowrap">
                        <div>{fmtDate(staff.dateOfJoining)}</div>
                        {staff.dateOfExit ? <div className="profile-subtext">Left {fmtDate(staff.dateOfExit)}</div> : null}
                      </td>
                      {viewer.canSeeSalary ? (
                        <td className="stf-num">
                          {staff.salary && staff.salary.gross > 0 ? <><span className="order-amount">{formatMoney(staff.salary.gross, { currency: staff.salary.currency })}</span>{staff.salary.fixedDeductions > 0 ? <div className="profile-subtext">net {formatMoney(staff.salary.net, { currency: staff.salary.currency })}</div> : null}</> : <span className="stf-warn">Not set</span>}
                        </td>
                      ) : null}
                      <td>
                        {staff.bankAccount ? (
                          <>
                            <Pill meta={BANK_STATUS[staff.bankAccount.status]} />
                            <div className="profile-subtext is-mono">{staff.bankAccount.summary}</div>
                          </>
                        ) : <span className="profile-subtext">None</span>}
                      </td>
                      <td><span className={`rf-pill ${staff.active ? 'is-refunded' : 'is-revoked'}`}>{staff.active ? 'Active' : 'Inactive'}</span></td>
                      <td className="actions-column">
                        <RowMenu label={`Actions for ${staff.name}`}>
                          <button type="button" role="menuitem" className={`kebab-dropdown-item ${viewer.canManage ? 'edit-action' : 'view-profile'}`} disabled={busy} onClick={() => setEditing({ id: staff.id })}><Icon className={`ti ${viewer.canManage ? 'ti-pencil' : 'ti-eye'}`} /> {viewer.canManage ? 'Edit Profile' : 'View Profile'}</button>
                          <button type="button" role="menuitem" className="kebab-dropdown-item view-profile" disabled={busy} onClick={() => setBankOf(staff)}><Icon className="ti ti-wallet" /> Payout Account</button>
                          {viewer.canManage ? <button type="button" role="menuitem" className={`kebab-dropdown-item ${staff.active ? 'danger-action' : ''}`} disabled={busy} onClick={() => toggleActive(staff)}><Icon className={`ti ${staff.active ? 'ti-na' : 'ti-check'}`} /> {staff.active ? 'Switch Off' : 'Switch On'}</button> : null}
                          {viewer.canManage ? <button type="button" role="menuitem" className="kebab-dropdown-item danger-action" disabled={busy} onClick={() => remove(staff)} aria-label={`Delete ${staff.name}`}><Icon className="ti ti-trash" /> Delete Profile</button> : null}
                        </RowMenu>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            )}
          </table>
          {!firstLoad ? <Pager page={page} lastPage={Math.max(1, result?.lastPage || 1)} total={result?.total || 0} shown={rows.length} pageSize={pageSize} onPage={setPage} onPageSize={(size) => { setPageSize(size); setPage(1); }} /> : null}
        </div>
      ) : null}

      {!loading && !loadError && rows.length === 0 ? (
        <div className="empty-state">
          <Icon className="ti ti-users" />
          <h4>No Staff</h4>
          {hasFilters
            ? <p>No profile matches these filters. <button type="button" className="name-link" onClick={() => { setSearchInput(''); setSearch(''); setLocationId(''); setDepartment(''); setEmploymentType(''); }}>Clear the filters</button> to see them all.</p>
            : <p>{status === 'inactive' ? 'No profile is switched off.' : 'No staff profile has been added yet.'}{viewer.canManage ? ' Choose Add Staff to add the first one.' : ''}</p>}
        </div>
      ) : null}

      {editing ? (
        <StaffDrawer key={editing.id || 'new'} staffId={editing.id} options={options} viewer={viewer} onClose={() => setEditing(null)} showToast={showToast}
          onSaved={(staff, created) => { showToast('success', created ? 'Staff Added' : 'Profile Saved', staff.name); if (created) setEditing({ id: staff.id }); reload(); }} onChanged={reload} />
      ) : null}
      {bankOf ? <StaffBankDrawer staff={bankOf} canManage={Boolean(viewer.canManage)} onClose={() => setBankOf(null)} onChanged={reload} showToast={showToast} /> : null}
    </section>
  );
}

// ── The profile ───────────────────────────────────────────────────────────────

const EMPTY = {
  name: '', staffCode: '', countryCode: '', mobile: '', email: '', designation: '', department: '', locationId: '', employmentType: 'full_time', dateOfJoining: '', dateOfExit: '',
  userId: '', instructorId: '', shiftStart: '', ownWeekOff: false, weekOffDays: [0], notes: '', basic: '', allowances: [], deductions: [],
};

function toForm(staff) {
  const currency = staff.salary?.currency;
  const parts = (list) => (list || []).map((item) => ({ name: item.name, amount: paiseToRupeesInput(item.amount, { currency }) }));
  return {
    name: staff.name || '', staffCode: staff.staffCode || '', countryCode: phoneOf(staff, 'mobile')?.countryCode || '', mobile: staff.mobile || '', email: staff.email || '', designation: staff.designation || '', department: staff.department || '',
    locationId: staff.centre ? String(staff.centre.id) : '', employmentType: staff.employmentType || 'full_time', dateOfJoining: staff.dateOfJoining || '', dateOfExit: staff.dateOfExit || '',
    userId: staff.login?.id || '', instructorId: staff.instructor ? String(staff.instructor.id) : '', shiftStart: staff.shiftStart || '',
    ownWeekOff: Array.isArray(staff.weekOffDays), weekOffDays: Array.isArray(staff.weekOffDays) ? staff.weekOffDays : [0], notes: staff.notes || '',
    basic: staff.salary ? paiseToRupeesInput(staff.salary.basic, { currency }) : '', allowances: parts(staff.salary?.allowances), deductions: parts(staff.salary?.deductions),
  };
}

function StaffDrawer({ staffId, options, viewer, onClose, onSaved, onChanged, showToast }) {
  const [staff, setStaff] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [loadError, setLoadError] = useState('');
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const submitOnce = useSubmitOnce();
  const canManage = Boolean(viewer.canManage);
  const canSetSalary = Boolean(viewer.canSetSalary);
  const showSalary = Boolean(viewer.canSeeSalary);
  const loading = Boolean(staffId) && !staff && !loadError;

  useEffect(() => {
    if (!staffId) return undefined;
    const controller = new AbortController();
    getStaff(staffId, { signal: controller.signal })
      .then((data) => { setStaff(data); setForm(toForm(data)); })
      .catch((error) => { if (!controller.signal.aborted) setLoadError(apiError(error, 'Could not load the profile.').message); });
    return () => controller.abort();
  }, [staffId]);

  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const setPart = (list, index, key, value) => setForm((current) => ({ ...current, [list]: current[list].map((item, i) => (i === index ? { ...item, [key]: value } : item)) }));
  const addPart = (list) => setForm((current) => ({ ...current, [list]: [...current[list], { name: '', amount: '' }] }));
  const dropPart = (list, index) => setForm((current) => ({ ...current, [list]: current[list].filter((_, i) => i !== index) }));
  const toggleDay = (day) => setForm((current) => ({ ...current, weekOffDays: current.weekOffDays.includes(day) ? current.weekOffDays.filter((d) => d !== day) : [...current.weekOffDays, day].sort() }));

  const sum = (list) => list.reduce((total, item) => total + (rupeesInputError(item.amount || '0') ? 0 : rupeesToPaise(item.amount || '0')), 0);
  const basicPaise = rupeesInputError(form.basic || '0') ? 0 : rupeesToPaise(form.basic || '0');
  const gross = basicPaise + sum(form.allowances);
  const fixed = sum(form.deductions);

  function validate() {
    const found = {};
    if (form.name.trim().length < 2) found.name = 'Enter the name.';
    if (!form.designation.trim()) found.designation = 'Enter the designation.';
    if (!form.dateOfJoining) found.dateOfJoining = 'Enter the date of joining.';
    if (form.mobile.trim()) {
      const problem = mobileProblem(form.countryCode, form.mobile);
      if (problem) found.mobile = problem;
    }
    if (form.dateOfExit && form.dateOfJoining && form.dateOfExit < form.dateOfJoining) found.dateOfExit = 'The exit date cannot be before the date of joining.';
    if (form.ownWeekOff && form.weekOffDays.length > 6) found.weekOffDays = 'At least one day has to be a working day.';
    if (canSetSalary) {
      if (form.basic !== '' && rupeesInputError(form.basic, 'Basic')) found.basic = rupeesInputError(form.basic, 'Basic');
      ['allowances', 'deductions'].forEach((list) => form[list].forEach((item, index) => {
        if (!item.name.trim()) found[`${list}.${index}`] = 'Name this item.';
        else if (rupeesInputError(item.amount, 'Amount')) found[`${list}.${index}`] = rupeesInputError(item.amount, 'Amount');
      }));
    }
    return found;
  }

  function submit(event) {
    event.preventDefault();
    submitOnce(save);
  }

  async function save(idempotencyKey) {
    const found = validate();
    setErrors(found);
    if (Object.keys(found).length) return;
    const parts = (list) => list.map((item) => ({ name: item.name.trim(), amount: rupeesToPaise(item.amount) }));
    const body = {
      name: form.name.trim(), staffCode: form.staffCode.trim() || null, ...phonePayload(form.countryCode, form.mobile, 'mobile'), email: form.email.trim() || null,
      designation: form.designation.trim(), department: form.department.trim() || null, locationId: form.locationId ? Number(form.locationId) : null,
      employmentType: form.employmentType, dateOfJoining: form.dateOfJoining, dateOfExit: form.dateOfExit || null,
      userId: form.userId || null, instructorId: form.instructorId ? Number(form.instructorId) : null,
      shiftStart: form.shiftStart || null, weekOffDays: form.ownWeekOff ? form.weekOffDays : null, notes: form.notes.trim() || null,
    };
    if (canSetSalary) body.salary = { basic: form.basic === '' ? 0 : rupeesToPaise(form.basic), allowances: parts(form.allowances), deductions: parts(form.deductions) };
    setSaving(true);
    try {
      const saved = await saveStaff(staffId, body, { idempotencyKey });
      setStaff(saved);
      setForm(toForm(saved));
      setSaving(false);
      onSaved(saved, !staffId);
    } catch (err) {
      const failure = apiError(err, 'Could not save the profile.');
      setErrors({ ...apiFieldErrors(err), form: failure.message });
      setSaving(false);
      throw err;
    }
  }

  const logins = (options?.logins || []).filter((login) => !login.staffId || login.staffId === staffId);
  const instructors = (options?.instructors || []).filter((instructor) => !instructor.staffId || instructor.staffId === staffId);
  const readOnly = !canManage || saving;

  const partRows = (list, label) => (
    <div className="stf-rows">
      {form[list].map((item, index) => (
        <div key={index}>
          <div className="stf-row">
            <Field label={label}><input type="text" className="float-control" maxLength={60} value={item.name} disabled={!canSetSalary || saving} onChange={(event) => setPart(list, index, 'name', event.target.value)} /></Field>
            <Field label={`Amount (${currencySymbol()})`}><input type="text" inputMode="decimal" className="float-control" value={item.amount} disabled={!canSetSalary || saving} onChange={(event) => setPart(list, index, 'amount', event.target.value)} /></Field>
            {canSetSalary ? <button type="button" className="legacy-btn legacy-btn-default" disabled={saving} onClick={() => dropPart(list, index)} aria-label={`Remove ${item.name || label}`}><Icon className="ti ti-trash" /></button> : <span />}
          </div>
          {errors[`${list}.${index}`] ? <span className="co-field-error">{errors[`${list}.${index}`]}</span> : null}
        </div>
      ))}
      {canSetSalary && form[list].length < SALARY_COMPONENT_MAX ? <button type="button" className="stf-link" style={{ alignSelf: 'flex-start' }} disabled={saving} onClick={() => addPart(list)}>+ Add {label.toLowerCase()}</button> : null}
    </div>
  );

  return (
    <Drawer icon="ti-users" title={staffId ? (staff?.name || 'Staff Profile') : 'Add Staff'} label="Staff profile" wide busy={saving} onClose={onClose} onSubmit={submit}
      footer={(
        <>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={saving}>{canManage ? 'Cancel' : 'Close'}</button>
          {canManage && !loading && !loadError ? <button type="submit" className="legacy-btn legacy-btn-success" disabled={saving} data-testid="staff-save"><Icon className="ti ti-check" /> {saving ? 'Saving…' : (staffId ? 'Save Profile' : 'Add Staff')}</button> : null}
        </>
      )}>
      {loading ? <div className="co-drawer-state"><Icon className="ti ti-reload co-spin" /> Loading the profile…</div> : null}
      <FormError message={loadError} />
      {!loading && !loadError ? (
        <>
          <Section icon="ti-id-badge" title="Profile">
            <div className="stf-grid">
              <Field label="Name" required error={errors.name}><input type="text" className="float-control" maxLength={125} value={form.name} disabled={readOnly} onChange={(event) => set('name', event.target.value)} autoFocus={!staffId} /></Field>
              <Field label="Staff Code" error={errors.staffCode} hint={staffId ? null : 'Left empty, a code is given.'}><input type="text" className="float-control" maxLength={20} value={form.staffCode} disabled={readOnly} onChange={(event) => set('staffCode', event.target.value)} /></Field>
              <Field label="Designation" required error={errors.designation}><input type="text" className="float-control" maxLength={80} list="stf-designations" value={form.designation} disabled={readOnly} onChange={(event) => set('designation', event.target.value)} /></Field>
              <Field label="Department" error={errors.department}><input type="text" className="float-control" maxLength={80} list="stf-departments" value={form.department} disabled={readOnly} onChange={(event) => set('department', event.target.value)} /></Field>
              <Field label="Centre" error={errors.locationId}>
                <Select className="float-control" value={form.locationId} disabled={readOnly} onChange={(event) => set('locationId', event.target.value)} aria-label="Centre">
                  <option value="">No centre</option>
                  {(options?.centres || []).map((centre) => <option key={centre.id} value={String(centre.id)}>{centre.name}</option>)}
                </Select>
              </Field>
              <Field label="Employment Type" required error={errors.employmentType}>
                <Select className="float-control" value={form.employmentType} disabled={readOnly} onChange={(event) => set('employmentType', event.target.value)} aria-label="Employment type">
                  {EMPLOYMENT_TYPES.map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}
                </Select>
              </Field>
              <Field label="Mobile" error={errors.mobile || errors.countryCode}>
                <PhoneField
                  countryCode={form.countryCode}
                  number={form.mobile}
                  disabled={readOnly}
                  invalid={Boolean(errors.mobile || errors.countryCode)}
                  ariaLabel="Mobile number"
                  onChange={({ countryCode, number }) => {
                    setForm((current) => ({ ...current, countryCode, mobile: number }));
                    setErrors((current) => ({ ...current, mobile: '', countryCode: '' }));
                  }}
                />
              </Field>
              <Field label="Email" error={errors.email}><input type="email" className="float-control" maxLength={190} value={form.email} disabled={readOnly} onChange={(event) => set('email', event.target.value)} /></Field>
              <Field label="Date of Joining" required error={errors.dateOfJoining}><input type="date" className="float-control" value={form.dateOfJoining} disabled={readOnly} onChange={(event) => set('dateOfJoining', event.target.value)} /></Field>
              <Field label="Date of Exit" error={errors.dateOfExit} hint="Pay stops after this day."><input type="date" className="float-control" value={form.dateOfExit} min={form.dateOfJoining || undefined} disabled={readOnly} onChange={(event) => set('dateOfExit', event.target.value)} /></Field>
              <Field label="Console Login" error={errors.userId} hint="Lets this person apply for leave from their own login.">
                <Select className="float-control" value={form.userId} disabled={readOnly} onChange={(event) => set('userId', event.target.value)} aria-label="Console login">
                  <option value="">No login</option>
                  {logins.map((login) => <option key={login.id} value={login.id}>{login.name} ({login.email})</option>)}
                </Select>
              </Field>
              <Field label="Instructor Record" error={errors.instructorId} hint="Per-class instructor payouts stay on Instructor Payouts.">
                <Select className="float-control" value={form.instructorId} disabled={readOnly} onChange={(event) => set('instructorId', event.target.value)} aria-label="Instructor record">
                  <option value="">Not an instructor</option>
                  {instructors.map((instructor) => <option key={instructor.id} value={String(instructor.id)}>{instructor.name}{instructor.subject ? ` (${instructor.subject})` : ''}</option>)}
                </Select>
              </Field>
              <div className="is-wide"><Field label="Notes" error={errors.notes}><textarea className="float-control" maxLength={500} value={form.notes} disabled={readOnly} onChange={(event) => set('notes', event.target.value)} /></Field></div>
            </div>
            <datalist id="stf-designations">{(options?.designations || []).map((name) => <option key={name} value={name} />)}</datalist>
            <datalist id="stf-departments">{(options?.departments || []).map((name) => <option key={name} value={name} />)}</datalist>
          </Section>

          <Section icon="ti-clock" title="Shift and weekly off">
            <div className="stf-grid">
              <Field label="Shift Start" error={errors.shiftStart} hint="Left empty, the shift start of Staff Attendance, Rules applies."><input type="time" className="float-control" value={form.shiftStart} disabled={readOnly} onChange={(event) => set('shiftStart', event.target.value)} /></Field>
              <div className="field-cell">
                <label className="rf-toggle"><input type="checkbox" checked={form.ownWeekOff} disabled={readOnly} onChange={(event) => set('ownWeekOff', event.target.checked)} /> This person has their own weekly off days</label>
                {form.ownWeekOff ? (
                  <div className="stf-checks" style={{ marginTop: 8 }}>
                    {WEEKDAYS.map((day, index) => (
                      <label key={day} className={form.weekOffDays.includes(index) ? 'is-on' : ''}><input type="checkbox" checked={form.weekOffDays.includes(index)} disabled={readOnly} onChange={() => toggleDay(index)} /> {day.slice(0, 3)}</label>
                    ))}
                  </div>
                ) : null}
                {errors.weekOffDays ? <span className="co-field-error">{errors.weekOffDays}</span> : null}
              </div>
            </div>
          </Section>

          {showSalary || canSetSalary ? (
            <Section icon="ti-money" title="Monthly salary" aside={`${formatMoney(gross)} gross${fixed > 0 ? ` · ${formatMoney(gross - fixed)} net` : ''}`} data-testid="staff-salary">
              {!canSetSalary ? <p className="rf-note"><Icon className="ti ti-lock" /> <span>Only someone who prepares payroll (payroll.manage) can change the salary.</span></p> : null}
              <div className="stf-grid">
                <Field label={`Basic (${currencySymbol()})`} error={errors.basic || errors['salary.basic']}><input type="text" inputMode="decimal" className="float-control" value={form.basic} disabled={!canSetSalary || saving} onChange={(event) => set('basic', event.target.value)} /></Field>
              </div>
              <p className="stf-hint">Allowances are added to the basic. Loss of pay is taken from basic plus allowances.</p>
              {partRows('allowances', 'Allowance')}
              <p className="stf-hint">Fixed deductions are taken in full every month, whatever the attendance.</p>
              {partRows('deductions', 'Deduction')}
            </Section>
          ) : null}

          {staffId && staff ? <BiometricSection staff={staff} centres={options?.centres || []} canManage={canManage} onChanged={(next) => { setStaff(next); onChanged(); }} showToast={showToast} /> : null}
          {staffId && staff ? <p className="stf-hint">Added {fmtMoment(staff.createdAt)}{staff.lastUpdatedAt && staff.lastUpdatedAt !== staff.createdAt ? ` · last changed ${fmtMoment(staff.lastUpdatedAt)}` : ''}</p> : null}
          {!staffId ? <p className="rf-note"><Icon className="ti ti-info-alt" /> <span>The payout account and the biometric ID are added after the profile is saved.</span></p> : null}
          <FormError message={errors.form} />
        </>
      ) : null}
    </Drawer>
  );
}

function BiometricSection({ staff, centres, canManage, onChanged, showToast }) {
  const [key, setKey] = useState('');
  const [locationId, setLocationId] = useState(staff.centre ? String(staff.centre.id) : '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submitOnce = useSubmitOnce();

  async function add(idempotencyKey) {
    if (!/^[A-Za-z0-9_-]+$/.test(key.trim())) { setError('Enter the biometric ID as the device shows it (letters and digits).'); return; }
    if (!locationId) { setError('Choose the location of the device.'); return; }
    setBusy(true);
    setError('');
    try {
      const next = await addStaffBiometric(staff.id, { key: key.trim(), locationId: Number(locationId) }, { idempotencyKey });
      setKey('');
      showToast('success', 'Biometric ID Added', `${key.trim()} now records ${staff.name}'s attendance.`);
      onChanged(next);
    } catch (err) {
      setError(apiError(err, 'Could not add the biometric ID.').message);
      throw err;
    } finally {
      setBusy(false);
    }
  }

  async function revoke(mapping) {
    const ok = await confirmDialog({ title: `Revoke ${mapping.key}?`, message: `Punches with this ID at ${mapping.locationName || 'the location'} will no longer count for ${staff.name}. Punches already recorded stay.`, confirmLabel: 'Revoke', danger: true });
    if (!ok) return;
    setBusy(true);
    try {
      onChanged(await revokeStaffBiometric(staff.id, mapping.mappingId));
      showToast('success', 'Biometric ID Revoked', mapping.key);
    } catch (err) {
      setError(apiError(err, 'Could not revoke the biometric ID.').message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section icon="ti-id-badge" title="Biometric ID" data-testid="staff-biometric">
      <p className="stf-hint">The ID this person punches with at a device. Their first and last punch of the day become their attendance.</p>
      {staff.biometricKeys.length ? (
        <ul className="stf-list">
          {staff.biometricKeys.map((mapping) => (
            <li key={mapping.mappingId}>
              <span><strong className="is-mono">{mapping.key}</strong><small>{mapping.locationName || `Location #${mapping.locationId}`}</small></span>
              {canManage ? <button type="button" className="legacy-btn legacy-btn-default" disabled={busy} onClick={() => revoke(mapping)}>Revoke</button> : null}
            </li>
          ))}
        </ul>
      ) : <p className="stf-hint">No biometric ID yet. Attendance can still be marked by hand.</p>}
      {canManage ? (
        <div className="stf-row">
          <Field label="Biometric ID"><input type="text" className="float-control" maxLength={64} value={key} disabled={busy} onChange={(event) => setKey(event.target.value)} /></Field>
          <Field label="Device Location">
            <Select className="float-control" value={locationId} disabled={busy} onChange={(event) => setLocationId(event.target.value)} aria-label="Device location">
              <option value="">Choose a location</option>
              {centres.map((centre) => <option key={centre.id} value={String(centre.id)}>{centre.name}</option>)}
            </Select>
          </Field>
          <button type="button" className="legacy-btn legacy-btn-default" disabled={busy || !key.trim()} onClick={() => submitOnce(add)} data-testid="staff-biometric-add">Add</button>
        </div>
      ) : null}
      {error ? <span className="co-field-error">{error}</span> : null}
    </Section>
  );
}

// ── The payout account ────────────────────────────────────────────────────────

const EMPTY_BANK = { method: 'bank', accountHolderName: '', accountNumber: '', confirmAccountNumber: '', ifsc: '', vpa: '' };

export function StaffBankDrawer({ staff, canManage, onClose, onChanged, showToast }) {
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [form, setForm] = useState({ ...EMPTY_BANK, accountHolderName: staff.name.replace(/\s*\(.*\)\s*$/, '') });
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const submitOnce = useSubmitOnce();
  const bank = data?.bankAccount;
  const gateway = data?.gateway;

  useEffect(() => {
    const controller = new AbortController();
    getStaffBank(staff.id, { signal: controller.signal }).then(setData)
      .catch((error) => { if (!controller.signal.aborted) setLoadError(apiError(error, 'Could not load the payout account.').message); });
    return () => controller.abort();
  }, [staff.id]);

  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));

  function submit(event) {
    event.preventDefault();
    if (!bank && canManage) submitOnce(add);
  }

  async function add(idempotencyKey) {
    const found = {};
    const upi = form.method === 'upi';
    if (form.accountHolderName.trim().length < 3) found.accountHolderName = 'Enter the account holder\'s name as the bank has it.';
    if (upi) {
      if (!/^[A-Za-z0-9._-]{2,}@[A-Za-z][A-Za-z0-9.-]+$/.test(form.vpa.trim())) found.vpa = 'Enter a UPI ID, such as name@bank.';
    } else {
      const number = form.accountNumber.replace(/\s+/g, '');
      if (!/^[A-Za-z0-9]{5,35}$/.test(number)) found.accountNumber = 'Enter the bank account number.';
      if (number !== form.confirmAccountNumber.replace(/\s+/g, '')) found.confirmAccountNumber = 'The two account numbers are not the same.';
      if (!/^[A-Za-z]{4}0[A-Za-z0-9]{6}$/.test(form.ifsc.trim())) found.ifsc = 'Enter the 11-character IFSC, such as HDFC0001234.';
    }
    setErrors(found);
    if (Object.keys(found).length) return;
    setBusy(true);
    try {
      const body = upi
        ? { method: 'upi', accountHolderName: form.accountHolderName.trim(), vpa: form.vpa.trim() }
        : { method: 'bank', accountHolderName: form.accountHolderName.trim(), accountNumber: form.accountNumber.trim(), confirmAccountNumber: form.confirmAccountNumber.trim(), ifsc: form.ifsc.trim().toUpperCase() };
      setData(await addStaffBank(staff.id, body, { idempotencyKey }));
      showToast('success', 'Payout Account Added', 'Verify it before a salary can be paid into it.');
      onChanged();
    } catch (err) {
      setErrors({ ...apiFieldErrors(err), form: apiError(err, 'Could not add the payout account.').message });
      throw err;
    } finally {
      setBusy(false);
    }
  }

  async function verify() {
    setBusy(true);
    setErrors({});
    try {
      const next = await verifyStaffBank(staff.id);
      setData(next);
      const state = next.bankAccount.status;
      if (state === 'verified') showToast('success', 'Account Verified', next.bankAccount.registeredName ? `The bank has it in the name of ${next.bankAccount.registeredName}.` : staff.name);
      else if (state === 'verifying') showToast('info', 'Still Verifying', `${next.gateway.label} is still checking the account. Choose Check Again in a minute.`);
      else showToast('error', 'Verification Failed', next.bankAccount.verificationError || 'The account could not be verified.');
    } catch (err) {
      setErrors({ form: apiError(err, 'Could not verify the account.').message });
    } finally {
      setBusy(false);
      onChanged();
    }
  }

  async function remove() {
    const ok = await confirmDialog({ title: 'Delete this payout account?', message: `Salaries can no longer be paid to ${staff.name} through the gateway until another account is added and verified.`, confirmLabel: 'Delete Account', danger: true });
    if (!ok) return;
    setBusy(true);
    setErrors({});
    try {
      setData(await deleteStaffBank(staff.id));
      showToast('success', 'Payout Account Deleted', staff.name);
      onChanged();
    } catch (err) {
      setErrors({ form: apiError(err, 'Could not delete the account.').message });
    } finally {
      setBusy(false);
    }
  }

  const upi = form.method === 'upi';
  return (
    <Drawer icon="ti-wallet" title={`Payout Account: ${staff.name}`} label="Payout account" busy={busy} onClose={onClose} onSubmit={submit}
      footer={(
        <>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={busy}>Close</button>
          {data && !bank && canManage ? <button type="submit" className="legacy-btn legacy-btn-success" disabled={busy} data-testid="staff-bank-save"><Icon className="ti ti-check" /> {busy ? 'Saving…' : 'Add Account'}</button> : null}
        </>
      )}>
      {!data && !loadError ? <div className="co-drawer-state"><Icon className="ti ti-reload co-spin" /> Loading the payout account…</div> : null}
      <FormError message={loadError} />

      {data && gateway && !gateway.configured ? <p className="rf-note is-warning"><Icon className="ti ti-alert" /> <span>{gateway.label} is not set up under Settings, Payments, so an account cannot be verified and salaries can only be recorded as paid by hand.</span></p> : null}

      {bank ? (
        <>
          <dl className="rf-summary" data-testid="staff-bank-summary">
            <div><dt>Account holder</dt><dd>{bank.accountHolderName}</dd></div>
            <div><dt>{bank.method === 'upi' ? 'UPI ID' : 'Account number'}</dt><dd className="is-mono">{bank.method === 'upi' ? bank.vpa : bank.accountNumberMasked}</dd></div>
            {bank.method === 'bank' ? <div><dt>IFSC</dt><dd className="is-mono">{bank.ifsc}{bank.bankName ? <small>{bank.bankName}</small> : null}</dd></div> : null}
            <div><dt>Status</dt><dd><Pill meta={BANK_STATUS[bank.status]} />{bank.verifiedAt ? <small>on {fmtMoment(bank.verifiedAt)}</small> : null}</dd></div>
            {bank.registeredName ? <div className="is-wide"><dt>Name at the bank</dt><dd>{bank.registeredName}{bank.nameMatchScore ? <small>Name match: {bank.nameMatchScore}%</small> : null}</dd></div> : null}
          </dl>
          {bank.status === 'failed' && bank.verificationError ? <p className="rf-note is-error"><Icon className="ti ti-alert" /> <span>{bank.verificationError} Delete the account and add the right one.</span></p> : null}
          {bank.status === 'unverified' ? <p className="rf-note"><Icon className="ti ti-info-alt" /> <span>Verifying sends Re 1 to the account through {gateway?.label || 'the gateway'} and reads back the name the bank has. A salary is paid only into a verified account.</span></p> : null}
          {bank.status === 'verifying' ? <p className="rf-note"><Icon className="ti ti-time" /> <span>{gateway?.label || 'The gateway'} is checking the account. Choose Check Again to read the result.</span></p> : null}
          {canManage ? (
            <div className="stf-actions">
              {bank.status === 'unverified' || bank.status === 'verifying' ? <button type="button" className="legacy-btn legacy-btn-success" disabled={busy || !gateway?.configured} onClick={verify} data-testid="staff-bank-verify"><Icon className={`ti ti-check${busy ? ' co-spin' : ''}`} /> {busy ? 'Asking…' : (bank.status === 'verifying' ? 'Check Again' : 'Verify Account')}</button> : null}
              <button type="button" className="legacy-btn legacy-btn-default" disabled={busy} onClick={remove} data-testid="staff-bank-delete"><Icon className="ti ti-trash" /> Delete Account</button>
            </div>
          ) : null}
          <p className="stf-hint">An account is never edited. To change it, delete it and add the new one.</p>
        </>
      ) : null}

      {data && !bank && !canManage ? <p className="stf-hint">No payout account has been added for {staff.name}.</p> : null}

      {data && !bank && canManage ? (
        <>
          <fieldset className="rf-choice">
            <legend>Where is the salary paid?</legend>
            <label className={!upi ? 'is-on' : ''}><input type="radio" name="staff-bank-method" checked={!upi} disabled={busy} onChange={() => set('method', 'bank')} /><span>Bank account<small>Account number and IFSC. Paid by IMPS, or NEFT above {formatMoney(50000000)}.</small></span></label>
            <label className={upi ? 'is-on' : ''}><input type="radio" name="staff-bank-method" checked={upi} disabled={busy} onChange={() => set('method', 'upi')} /><span>UPI ID<small>Carries up to {formatMoney(10000000)} a payout.</small></span></label>
          </fieldset>
          <Field label="Account Holder's Name" required error={errors.accountHolderName}><input type="text" className="float-control" maxLength={120} value={form.accountHolderName} disabled={busy} onChange={(event) => set('accountHolderName', event.target.value)} /></Field>
          {upi ? (
            <Field label="UPI ID" required error={errors.vpa}><input type="text" className="float-control" maxLength={120} value={form.vpa} disabled={busy} onChange={(event) => set('vpa', event.target.value)} autoComplete="off" /></Field>
          ) : (
            <>
              <Field label="Account Number" required error={errors.accountNumber}><input type="password" className="float-control" maxLength={45} value={form.accountNumber} disabled={busy} onChange={(event) => set('accountNumber', event.target.value)} autoComplete="off" /></Field>
              <Field label="Confirm Account Number" required error={errors.confirmAccountNumber}><input type="text" className="float-control" maxLength={45} value={form.confirmAccountNumber} disabled={busy} onChange={(event) => set('confirmAccountNumber', event.target.value)} autoComplete="off" /></Field>
              <Field label="IFSC" required error={errors.ifsc}><input type="text" className="float-control" maxLength={11} value={form.ifsc} disabled={busy} onChange={(event) => set('ifsc', event.target.value.toUpperCase())} /></Field>
            </>
          )}
        </>
      ) : null}
      <FormError message={errors.form} />
    </Drawer>
  );
}
