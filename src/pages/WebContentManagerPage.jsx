import React, { useCallback, useState, useMemo, useEffect, useRef } from 'react';
import ToastRegion from '../components/ToastRegion';
import Icon from '../components/Icon';
import useDebouncedValue from '../hooks/useDebouncedValue';
import { api, apiErrorMessage } from '../lib/api';
import { listAllCatalog } from '../lib/catalogApi';
import { addVoucher, listAllVouchers, listVoucherUsers, revokeVoucher } from '../lib/vouchersApi';
import { getAutoEnrollmentMappings, saveAutoEnrollmentMappings } from '../lib/autoEnrollmentApi';
import Select from '../components/Select';
import { currencySymbol, formatMoney, rupeesToPaise } from '../lib/money';
import { formatPhone } from '../lib/phone';
import { instituteToday } from '../lib/instituteTime';

function getPageNumbers(currentPage, totalPages) {
  const pages = [];
  if (totalPages <= 7) {
    for (let i = 1; i <= totalPages; i++) pages.push(i);
  } else if (currentPage <= 4) {
    for (let i = 1; i <= 5; i++) pages.push(i);
    pages.push('...');
    pages.push(totalPages);
  } else if (currentPage >= totalPages - 3) {
    pages.push(1);
    pages.push('...');
    for (let i = totalPages - 4; i <= totalPages; i++) pages.push(i);
  } else {
    pages.push(1);
    pages.push('...');
    for (let i = currentPage - 1; i <= currentPage + 1; i++) pages.push(i);
    pages.push('...');
    pages.push(totalPages);
  }
  return pages;
}

const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatDateLabel(value) {
  if (!value) return '';
  const [year, month, day] = value.split('-').map(Number);
  if (!year || !month || !day) return '';
  return `${day} ${MONTH_LABELS[month - 1]}, ${year}`;
}

function openDatePicker(event) {
  if (event.type === 'keydown') {
    if (event.key === 'Tab') return; // keep keyboard navigation working
    event.preventDefault(); // block manual text entry into the segments
  }
  try {
    event.currentTarget.showPicker?.();
  } catch (_) {
    // showPicker throws if already open or unsupported — safe to ignore.
  }
}

function VoucherKebabMenu({ voucher, onViewUsers, onRevoke }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    function handler(e) {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    }
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const canViewUsers = voucher.limitedUsers;
  const canRevoke = voucher.status !== 'revoked';

  return (
    <div className="kebab-menu-container" ref={ref}>
      <button
        type="button"
        className="kebab-button"
        onClick={(e) => { e.stopPropagation(); setOpen((v) => !v); }}
      >
        <Icon className="ti ti-more-alt" />
      </button>
      <div className={`kebab-dropdown${open ? ' active' : ''}`}>
        {canViewUsers && (
          <button type="button" className="kebab-dropdown-item" onClick={() => { setOpen(false); onViewUsers(voucher); }}>
            <Icon className="ti ti-user" /> View Users
          </button>
        )}
        {canRevoke && (
          <button type="button" className="kebab-dropdown-item danger-action" onClick={() => { setOpen(false); onRevoke(voucher); }}>
            <Icon className="ti ti-ban" /> Revoke Code
          </button>
        )}
        {!canViewUsers && !canRevoke && (
          <span className="kebab-dropdown-item" style={{ color: '#94a3b8', cursor: 'default' }}>
            No actions available
          </span>
        )}
      </div>
    </div>
  );
}

// dd-mm-yyyy (as the voucher API sends it) → yyyy-mm-dd.
function isoFromDmy(value) {
  const [day, month, year] = String(value || '').split('-');
  return day && month && year ? `${year}-${month}-${day}` : '';
}

// yyyy-mm-dd (a date input) → dd-mm-yyyy (what the voucher API expects).
function dmyFromIso(value) {
  const [year, month, day] = String(value || '').split('-');
  return day && month && year ? `${day}-${month}-${year}` : '';
}

// Today on the institute's calendar as yyyy-mm-dd (a date input's value), whatever the browser's zone.
function instituteTodayIso() {
  return instituteToday();
}

// revoked: switched off by staff; expired: past its Valid Until (the API's
// isExpired, the same rule checkout applies); active otherwise.
function voucherStatus(row) {
  if (Number(row.status) !== 1) return 'revoked';
  return row.isExpired ? 'expired' : 'active';
}

const VOUCHER_STATUS_PILL = { active: 'status-active', expired: 'status-warning', revoked: 'status-inactive' };

function toVoucher(row) {
  return {
    id: row.id,
    code: row.code || '',
    amountType: row.discountType,
    amount: row.value,
    minOrderValue: row.minOrderValue,
    maxDiscount: row.maxDiscount,
    status: voucherStatus(row),
    validUntil: isoFromDmy(row.validityUntil),
    limitedUsers: Number(row.userSpecific) === 1,
    userCount: Array.isArray(row.limitedOn) ? row.limitedOn.length : 0,
  };
}

// The stored validity → what the form edits. A date is stored as dd-mm-yyyy
// (older rows may be yyyy-mm-dd) and shown in a date input (yyyy-mm-dd); a
// duration is stored as "N D" (days; older rows may be a bare "N") or "N M"
// (months) and shown as the number, with its unit kept.
function parseValidity(validityType, stored) {
  const text = String(stored ?? '').trim();
  if (validityType === 'FIXED_DATE') {
    let match = text.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
    if (match) return { value: `${match[3]}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}`, unit: 'D' };
    match = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (match) return { value: `${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}`, unit: 'D' };
    return { value: '', unit: 'D' };
  }
  const match = text.match(/^(\d+)\s*([DdMm])?/);
  if (!match) return { value: '', unit: 'D' };
  return { value: String(Number(match[1])), unit: (match[2] || 'D').toUpperCase() };
}

// What the form holds → the stored form: dd-mm-yyyy, "N D" or "N M".
function storedValidity(mapping) {
  if (mapping.type === 'fixed-date') return dmyFromIso(mapping.value);
  return `${Number(mapping.value)} ${mapping.unit === 'M' ? 'M' : 'D'}`;
}

// An auto-enrollment mapping as the API sends it → an editable row.
function toMapping(row) {
  const type = row.validityType === 'FIXED_DATE' ? 'fixed-date' : 'duration';
  // stored: the value as saved, sent back untouched when the mapping is switched off.
  return { id: row.id, code: row.course, type, stored: String(row.validityDuration ?? ''), ...parseValidity(row.validityType, row.validityDuration) };
}

// Catalog types new students can be enrolled in (the API refuses books and
// merchandise): 1 course, 2 test series.
const ENROLLABLE_TYPES = { 1: 'Course', 2: 'Test Series' };

const EMPTY_DISCOUNT = { code: '', type: 'percentage', value: '', minOrderValue: '', maxDiscount: '', validUntil: '', limitUsers: false };

export default function WebContentManagerPage() {
  const [toasts, setToasts] = useState([]);

  // Discount codes
  const [vouchers, setVouchers] = useState([]);
  const [vouchersLoading, setVouchersLoading] = useState(true);
  const [vouchersError, setVouchersError] = useState('');
  const [discountStatusFilter, setDiscountStatusFilter] = useState('all');

  // Auto-enrollment: the saved mappings, the editable copy, and the catalog
  const [savedMappings, setSavedMappings] = useState([]);
  const [selectedCourses, setSelectedCourses] = useState([]);
  const [catalogItems, setCatalogItems] = useState([]);
  const [enrollLoading, setEnrollLoading] = useState(true);
  const [enrollError, setEnrollError] = useState('');
  const [enrollSaving, setEnrollSaving] = useState(false);

  // Discount Pagination
  const [discountPage, setDiscountPage] = useState(1);
  const [discountsPerPage, setDiscountsPerPage] = useState(20);

  // Modals
  const [enrollModalOpen, setEnrollModalOpen] = useState(false);
  const [courseSearch, setCourseSearch] = useState('');
  // The picker edits a copy; only Confirm Selection applies it.
  const [pickerDraft, setPickerDraft] = useState([]);

  const [discountModalOpen, setDiscountModalOpen] = useState(false);
  const [newDiscount, setNewDiscount] = useState(EMPTY_DISCOUNT);
  const [discountSaving, setDiscountSaving] = useState(false);

  // User selection for limited discount codes
  const [userSearchQuery, setUserSearchQuery] = useState('');
  const debouncedUserSearch = useDebouncedValue(userSearchQuery.trim());
  const [selectedUsers, setSelectedUsers] = useState([]);
  const [userResults, setUserResults] = useState([]);
  const [userSearchState, setUserSearchState] = useState('idle'); // idle | loading | done | error

  const [viewUsersModalOpen, setViewUsersModalOpen] = useState(false);
  const [selectedVoucherForUsers, setSelectedVoucherForUsers] = useState(null);
  const [voucherUserSearch, setVoucherUserSearch] = useState('');
  const debouncedVoucherUserSearch = useDebouncedValue(voucherUserSearch.trim());
  const [voucherUserPage, setVoucherUserPage] = useState(1);
  const voucherUsersPerPage = 10;
  const [voucherUsers, setVoucherUsers] = useState([]);
  const [voucherUsersTotal, setVoucherUsersTotal] = useState(0);
  const [voucherUsersLoading, setVoucherUsersLoading] = useState(false);
  const [voucherUsersError, setVoucherUsersError] = useState('');
  const [voucherUsersReload, setVoucherUsersReload] = useState(0);

  const [revokeModalOpen, setRevokeModalOpen] = useState(false);
  const [voucherToRevoke, setVoucherToRevoke] = useState(null);
  const [revoking, setRevoking] = useState(false);

  const isLoading = vouchersLoading;

  const showToast = useCallback((type, title, message) => {
    const id = Date.now() + Math.random();
    setToasts((current) => [...current, { id, type, title, message }]);
    window.setTimeout(() => setToasts((current) => current.filter((toast) => toast.id !== id)), 4000);
  }, []);

  const loadVouchers = useCallback(async () => {
    setVouchersLoading(true);
    setVouchersError('');
    try {
      const rows = await listAllVouchers();
      // The API lists oldest first; the table shows the newest first.
      setVouchers(rows.map(toVoucher).reverse());
    } catch (err) {
      const message = apiErrorMessage(err, 'Failed to load discount codes.');
      setVouchers([]);
      setVouchersError(message);
      showToast('error', 'Load Error', message);
    } finally {
      setVouchersLoading(false);
    }
  }, [showToast]);

  const loadAutoEnrollment = useCallback(async () => {
    setEnrollLoading(true);
    setEnrollError('');
    try {
      const [mappings, catalog] = await Promise.all([getAutoEnrollmentMappings(), listAllCatalog()]);
      const rows = mappings.map(toMapping);
      setSavedMappings(rows);
      setSelectedCourses(rows);
      setCatalogItems(catalog);
    } catch (err) {
      const message = apiErrorMessage(err, 'Failed to load auto-enrollment courses.');
      setSavedMappings([]);
      setSelectedCourses([]);
      setCatalogItems([]);
      setEnrollError(message);
      showToast('error', 'Load Error', message);
    } finally {
      setEnrollLoading(false);
    }
  }, [showToast]);

  useEffect(() => { loadVouchers(); }, [loadVouchers]);
  useEffect(() => { loadAutoEnrollment(); }, [loadAutoEnrollment]);

  // Auto-Enrollment Logic
  const catalogTitleByCode = useMemo(() => {
    const map = {};
    catalogItems.forEach((item) => { map[item.code] = item.title; });
    return map;
  }, [catalogItems]);

  const openCoursePicker = () => {
    setCourseSearch('');
    setPickerDraft(selectedCourses);
    setEnrollModalOpen(true);
  };

  // X, Escape, the backdrop and Cancel all close without applying.
  const closeCoursePicker = () => setEnrollModalOpen(false);

  const confirmCoursePicker = () => {
    setSelectedCourses(pickerDraft);
    setEnrollModalOpen(false);
  };

  // One mapping per course. A course listed more than once (old data) is not
  // toggled from the picker: the extras are removed on the page.
  const handleCourseSelectionToggle = (course) => {
    const rows = pickerDraft.filter(c => c.code === course.code);
    if (rows.length > 1) return;
    if (rows.length === 1) {
      setPickerDraft(pickerDraft.filter(c => c.code !== course.code));
    } else {
      // Put back the newest saved mapping when there is one, else start a new one.
      const saved = savedMappings.find(m => m.code === course.code);
      setPickerDraft([...pickerDraft, saved || { id: -1, code: course.code, type: 'duration', value: '', unit: 'D' }]);
    }
  };

  const updateSelectedCourse = (index, changes) => {
    setSelectedCourses(selectedCourses.map((c, i) => (i === index ? { ...c, ...changes } : c)));
  };

  const removeSelectedCourse = (index) => {
    setSelectedCourses(selectedCourses.filter((_, i) => i !== index));
  };

  // How many times each course is listed; more than once is old duplicate data.
  const mappingCountByCode = useMemo(() => {
    const counts = {};
    selectedCourses.forEach((c) => { counts[c.code] = (counts[c.code] || 0) + 1; });
    return counts;
  }, [selectedCourses]);
  const duplicateCodes = useMemo(
    () => Object.keys(mappingCountByCode).filter((code) => mappingCountByCode[code] > 1),
    [mappingCountByCode],
  );

  const enrollDirty = useMemo(
    () => JSON.stringify(selectedCourses) !== JSON.stringify(savedMappings),
    [selectedCourses, savedMappings],
  );

  const saveAutoEnrollCourses = async () => {
    if (enrollSaving) return;
    if (duplicateCodes.length) {
      const code = duplicateCodes[0];
      showToast('error', 'One Mapping Per Course', `${catalogTitleByCode[code] || code} is listed ${mappingCountByCode[code]} times. Keep one and remove the others.`);
      return;
    }
    const invalid = selectedCourses.find(c => (c.type === 'duration' ? !(Number.isInteger(Number(c.value)) && Number(c.value) > 0) : !c.value));
    if (invalid) {
      showToast('error', 'Validation Error', `Set the validity for ${catalogTitleByCode[invalid.code] || invalid.code}.`);
      return;
    }
    const keptIds = new Set(selectedCourses.filter(c => c.id !== -1).map(c => c.id));
    const items = [
      ...selectedCourses.map(c => ({ id: c.id, type: c.type, value: storedValidity(c), course: c.code, status: 1 })),
      // A mapping taken out of the selection is switched off; its validity is sent back as it was.
      ...savedMappings.filter(m => !keptIds.has(m.id)).map(m => ({ id: m.id, type: m.type, value: m.value ? storedValidity(m) : m.stored, course: m.code, status: 0 })),
    ];
    if (items.length === 0) return;
    setEnrollSaving(true);
    try {
      await saveAutoEnrollmentMappings(items);
      showToast('success', 'Saved', 'Auto-enrollment courses saved successfully.');
      await loadAutoEnrollment();
    } catch (err) {
      showToast('error', 'Save Failed', apiErrorMessage(err, 'Could not save auto-enrollment courses.'));
    } finally {
      setEnrollSaving(false);
    }
  };

  const filteredCatalogForEnrollment = useMemo(() => {
    const q = courseSearch.trim().toLowerCase();
    const enrollable = catalogItems.filter(c => ENROLLABLE_TYPES[Number(c.type)]);
    if (!q) return enrollable;
    return enrollable.filter(c => String(c.title || '').toLowerCase().includes(q) || String(c.code || '').toLowerCase().includes(q));
  }, [courseSearch, catalogItems]);

  // Discount Logic
  const filteredVouchers = useMemo(() => {
    let result = vouchers;
    if (discountStatusFilter === 'active') {
      // Expired and revoked codes are left out.
      result = result.filter(v => v.status === 'active');
    }
    return result;
  }, [vouchers, discountStatusFilter]);

  const totalDiscountPages = Math.ceil(filteredVouchers.length / discountsPerPage) || 1;
  const paginatedVouchers = filteredVouchers.slice((discountPage - 1) * discountsPerPage, discountPage * discountsPerPage);

  // Student search for a code limited to specific users.
  useEffect(() => {
    if (!discountModalOpen || !newDiscount.limitUsers || !debouncedUserSearch) {
      setUserResults([]);
      setUserSearchState('idle');
      return undefined;
    }
    let cancelled = false;
    setUserSearchState('loading');
    api.get('/admin/people/candidate/list', { params: { searchKey: debouncedUserSearch, page: 1, size: 8, sortBy: 'name' } })
      .then(({ data }) => {
        if (cancelled) return;
        const rows = Array.isArray(data?.data) ? data.data : [];
        setUserResults(rows.map(r => ({ id: r.id, name: r.name || '—', phone: formatPhone(r, 'registeredMobile'), email: r.email || '' })));
        setUserSearchState('done');
      })
      .catch((err) => {
        if (cancelled) return;
        setUserResults([]);
        setUserSearchState('error');
        showToast('error', 'Search Failed', apiErrorMessage(err, 'Could not search students.'));
      });
    return () => { cancelled = true; };
  }, [discountModalOpen, newDiscount.limitUsers, debouncedUserSearch, showToast]);

  const filteredUsers = useMemo(
    () => userResults.filter(u => !selectedUsers.some(s => s.id === u.id)),
    [userResults, selectedUsers],
  );

  const openDiscountModal = () => {
    setNewDiscount(EMPTY_DISCOUNT);
    setSelectedUsers([]);
    setUserSearchQuery('');
    setDiscountModalOpen(true);
  };

  // The checks the API makes (VoucherService::create): code, discountType,
  // value, minOrderValue and maxDiscount are required, amounts are sent in
  // paise (typed here in rupees, up to two decimals), a percentage is 0–100, and a user-specific code lists its users.
  const handleCreateDiscount = async (e) => {
    e.preventDefault();
    if (discountSaving) return;
    const code = newDiscount.code.trim().toUpperCase();
    const isPercentage = newDiscount.type === 'percentage';
    const value = isPercentage ? Number(newDiscount.value) : rupeesToPaise(newDiscount.value);
    const minOrderValue = rupeesToPaise(newDiscount.minOrderValue);
    const maxDiscount = isPercentage ? rupeesToPaise(newDiscount.maxDiscount) : value;
    if (!code || newDiscount.value === '' || newDiscount.minOrderValue === '' || (isPercentage && newDiscount.maxDiscount === '') || !newDiscount.validUntil) {
       showToast('error', 'Error', 'Please fill all required fields');
       return;
    }
    if (![value, minOrderValue, maxDiscount].every(n => Number.isInteger(n) && n >= 0)) {
       showToast('error', 'Error', isPercentage && !Number.isInteger(value) ? 'A percentage must be a whole number.' : 'Amounts must be zero or more, with no more decimals than the currency has.');
       return;
    }
    if (isPercentage && value > 100) {
       showToast('error', 'Error', 'A percentage discount must be between 0 and 100.');
       return;
    }
    if (newDiscount.validUntil < instituteTodayIso()) {
       showToast('error', 'Error', 'Valid Until is in the past. Choose today or a later date.');
       return;
    }
    if (newDiscount.limitUsers && selectedUsers.length === 0) {
       showToast('error', 'Error', 'Select at least one user for a limited code.');
       return;
    }
    const payload = {
      code,
      discountType: newDiscount.type,
      value,
      minOrderValue,
      maxDiscount,
      validityUntil: dmyFromIso(newDiscount.validUntil),
      userSpecific: newDiscount.limitUsers ? 1 : 0,
    };
    if (newDiscount.limitUsers) payload.limitedOn = selectedUsers.map(u => u.id);
    setDiscountSaving(true);
    try {
      await addVoucher(payload);
      setDiscountModalOpen(false);
      showToast('success', 'Created', 'New discount code added.');
      setDiscountPage(1);
      await loadVouchers();
    } catch (err) {
      showToast('error', 'Create Failed', apiErrorMessage(err, 'Could not create the discount code.'));
    } finally {
      setDiscountSaving(false);
    }
  };

  const handleRevokeConfirm = async () => {
    if (revoking || !voucherToRevoke) return;
    setRevoking(true);
    try {
      await revokeVoucher(voucherToRevoke.id);
      setRevokeModalOpen(false);
      showToast('success', 'Revoked', 'Discount code has been revoked.');
      await loadVouchers();
    } catch (err) {
      showToast('error', 'Revoke Failed', apiErrorMessage(err, 'Could not revoke the discount code.'));
    } finally {
      setRevoking(false);
    }
  };

  const openViewUsers = (voucher) => {
    setSelectedVoucherForUsers(voucher);
    setVoucherUserSearch('');
    setVoucherUserPage(1);
    setVoucherUsers([]);
    setVoucherUsersTotal(0);
    setViewUsersModalOpen(true);
  };

  // Voucher users: server-side search + pagination
  const voucherForUsersId = viewUsersModalOpen ? selectedVoucherForUsers?.id : null;
  useEffect(() => {
    if (!voucherForUsersId) return undefined;
    let cancelled = false;
    setVoucherUsersLoading(true);
    setVoucherUsersError('');
    listVoucherUsers(voucherForUsersId, { page: voucherUserPage, size: voucherUsersPerPage, searchKey: debouncedVoucherUserSearch })
      .then((body) => {
        if (cancelled) return;
        setVoucherUsers(Array.isArray(body?.data) ? body.data : []);
        setVoucherUsersTotal(Number(body?.pagination?.totalRecords) || 0);
      })
      .catch((err) => {
        if (cancelled) return;
        const message = apiErrorMessage(err, 'Could not load the users of this code.');
        setVoucherUsers([]);
        setVoucherUsersTotal(0);
        setVoucherUsersError(message);
        showToast('error', 'Load Error', message);
      })
      .finally(() => { if (!cancelled) setVoucherUsersLoading(false); });
    return () => { cancelled = true; };
  }, [voucherForUsersId, voucherUserPage, debouncedVoucherUserSearch, voucherUsersReload, showToast]);

  const totalVoucherUserPages = Math.ceil(voucherUsersTotal / voucherUsersPerPage) || 1;

  return (
    <div className="container-fluid data-table-page" style={{ paddingTop: '1%' }}>
        <ToastRegion toasts={toasts} onDismiss={(id) => setToasts((c) => c.filter((t) => t.id !== id))} />

        <div className="page-header-section">
            <div className="page-header-title-group">
                <span className="page-header-icon-box"><Icon className="ti ti-world" /></span>
                <div>
                    <h2>Web Content Manager</h2>
                    <p>The courses a new student is enrolled in automatically, and the discount codes used at checkout.</p>
                </div>
            </div>
        </div>

        {/* Auto-Enrollment Section */}
        <div className="wcm-section-card">
            <div className="wcm-section-header">
                <h2 className="wcm-section-title"><Icon className="ti ti-user" style={{ marginRight: '10px' }} />New User Auto-Enrollment</h2>
                <button className="wcm-btn wcm-btn-primary-custom" onClick={saveAutoEnrollCourses} disabled={enrollLoading || enrollSaving || !!enrollError || !enrollDirty}>
                    <Icon className="ti ti-save" /> {enrollSaving ? 'Saving…' : 'Save Changes'}
                </button>
            </div>

            <div className="wcm-form-group">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '15px' }}>
                    <label style={{ fontWeight: 600, color: '#4b5563', margin: 0 }}>Selected Courses</label>
                    <button className="wcm-btn wcm-btn-default" style={{ border: '1px solid #d1d5db', color: '#4b5563' }} onClick={openCoursePicker} disabled={enrollLoading || !!enrollError}>
                        <Icon className="ti ti-plus" /> Select Courses
                    </button>
                </div>

                {!enrollLoading && !enrollError && duplicateCodes.length > 0 && (
                    <div role="alert" style={{ padding: '12px 14px', marginBottom: '15px', background: '#fff7ed', border: '1px solid #fdba74', borderRadius: '8px', color: '#9a3412', fontSize: '13px' }}>
                        <Icon className="ti ti-alert" style={{ marginRight: '6px' }} />
                        <strong>Each course can have one auto-enrollment mapping.</strong>{' '}
                        {duplicateCodes.map((code) => `${catalogTitleByCode[code] || code} is listed ${mappingCountByCode[code]} times`).join('; ')}.
                        {' '}Keep the one you want, remove the others with their Remove button, then Save Changes.
                    </div>
                )}

                <div className="wcm-course-grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(30%, 1fr))' }}>
                    {enrollLoading ? (
                       <div style={{ padding: '30px', background: '#f9fafb', borderRadius: '8px', border: '1px dashed #d1d5db', color: '#6b7280', textAlign: 'center', gridColumn: '1 / -1' }}>
                           Loading auto-enrollment courses…
                       </div>
                    ) : enrollError ? (
                       <div style={{ padding: '30px', background: '#fef2f2', borderRadius: '8px', border: '1px dashed #fca5a5', color: '#b91c1c', textAlign: 'center', gridColumn: '1 / -1' }}>
                           <Icon className="ti ti-alert" style={{ fontSize: '24px', marginBottom: '10px', display: 'block' }} />
                           {enrollError}
                           <div style={{ marginTop: '12px' }}>
                               <button type="button" className="wcm-btn wcm-btn-default" style={{ border: '1px solid #d1d5db', color: '#4b5563' }} onClick={loadAutoEnrollment}>
                                   <Icon className="ti ti-reload" /> Retry
                               </button>
                           </div>
                       </div>
                    ) : selectedCourses.length > 0 ? selectedCourses.map((course, index) => {
                       const duplicate = mappingCountByCode[course.code] > 1;
                       return (
                       <div key={`${course.code}-${course.id}-${index}`} className="wcm-course-card" style={{ cursor: 'default', borderColor: duplicate ? '#f97316' : '#006073', background: duplicate ? '#fff7ed' : '#e5faff' }}>
                           <div className="wcm-course-icon" style={{ background: duplicate ? '#f97316' : '#006073', color: 'white' }}><Icon className="ti ti-book" /></div>
                           <div style={{ flex: 1, minWidth: 0 }}>
                               <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', alignItems: 'flex-start' }}>
                                   <strong>{catalogTitleByCode[course.code] || course.code}</strong>
                                   <button type="button" className="wcm-btn wcm-btn-default" style={{ padding: '2px 8px', fontSize: '12px', border: '1px solid #d1d5db', color: '#b91c1c', flexShrink: 0 }} onClick={() => removeSelectedCourse(index)} aria-label={`Remove ${catalogTitleByCode[course.code] || course.code}${course.id !== -1 ? ` (mapping ${course.id})` : ''}`}>
                                       <Icon className="ti ti-close" /> Remove
                                   </button>
                               </div>
                               <div style={{ fontSize: '12px', color: '#666' }}>
                                   {course.code}
                                   {duplicate ? <span style={{ color: '#c2410c', fontWeight: 600 }}>{` · Duplicate${course.id !== -1 ? ` (mapping ${course.id})` : ''}`}</span> : null}
                               </div>
                               <div style={{ display: 'flex', gap: '6px', marginTop: '8px', flexWrap: 'wrap' }}>
                                   <Select
                                       className="wcm-form-control"
                                       style={{ flex: '1 1 110px', padding: '4px 8px', fontSize: '12px' }}
                                       aria-label="Access validity type"
                                       value={course.type}
                                       onChange={e => updateSelectedCourse(index, { type: e.target.value, value: '', unit: 'D' })}
                                   >
                                       <option value="duration">Valid for (days)</option>
                                       <option value="fixed-date">Valid until (date)</option>
                                   </Select>
                                   <input
                                       className="wcm-form-control"
                                       style={{ flex: '1 1 110px', padding: '4px 8px', fontSize: '12px' }}
                                       aria-label="Access validity"
                                       type={course.type === 'duration' ? 'number' : 'date'}
                                       min={course.type === 'duration' ? '1' : undefined}
                                       step={course.type === 'duration' ? '1' : undefined}
                                       placeholder={course.type === 'duration' ? (course.unit === 'M' ? 'Months' : 'Days') : undefined}
                                       title={course.type === 'duration' && course.unit === 'M' ? 'Stored in months' : undefined}
                                       value={course.value}
                                       onChange={e => updateSelectedCourse(index, { value: e.target.value })}
                                   />
                               </div>
                               {course.type === 'duration' && course.unit === 'M' ? <div style={{ fontSize: '11px', color: '#666', marginTop: '4px' }}>In months, as saved earlier.</div> : null}
                           </div>
                       </div>
                       );
                    }) : (
                       <div style={{ padding: '30px', background: '#f9fafb', borderRadius: '8px', border: '1px dashed #d1d5db', color: '#6b7280', textAlign: 'center', gridColumn: '1 / -1' }}>
                           <Icon className="ti ti-book" style={{ fontSize: '24px', marginBottom: '10px', display: 'block' }} />
                           No courses selected for auto-enrollment.
                       </div>
                    )}
                </div>
            </div>
        </div>

        {/* Discount Codes Section */}
        <div className="wcm-section-card">
            <div className="wcm-section-header">
                <h2 className="wcm-section-title"><Icon className="ti ti-ticket" style={{ marginRight: '10px' }} />Discount Codes</h2>
                <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
                    <Select id="wcm-statusFilter" style={{ padding: '8px 35px 8px 15px', border: '1px solid #d1d5db', borderRadius: '6px', background: 'white', color: '#4b5563', fontSize: '14px', fontWeight: 500 }} value={discountStatusFilter} onChange={(e) => { setDiscountStatusFilter(e.target.value); setDiscountPage(1); }}>
                        <option value="all">All Codes</option>
                        <option value="active">Active Only</option>
                    </Select>
                    <button className="wcm-btn wcm-btn-success-custom" onClick={openDiscountModal}>
                        <Icon className="ti ti-plus" /> Add New Code
                    </button>
                </div>
            </div>

            <div className="students-table-container">
                <table className={`students-table ${isLoading ? 'thead-loading' : ''}`}>
                    <thead>
                        <tr>
                            <th>Discount Code</th>
                            <th>Type</th>
                            <th>Value</th>
                            <th>Valid Until</th>
                            <th>Usage Limit</th>
                            <th style={{ textAlign: 'center' }}>Status</th>
                            <th style={{ textAlign: 'center' }}>Actions</th>
                        </tr>
                    </thead>
                    {isLoading ? (
                    <tbody>
                        {Array.from({ length: 8 }, (_, i) => (
                            <tr key={`sk-${i}`}>
                                {Array.from({ length: 7 }, (_, j) => (
                                    <td key={j}><div className="table-skeleton medium" /></td>
                                ))}
                            </tr>
                        ))}
                    </tbody>
                    ) : (
                    <tbody>
                        {paginatedVouchers.map(v => (
                            <tr key={v.id}>
                                <td><strong>{v.code}</strong></td>
                                <td>{v.amountType === 'percentage' ? 'Percentage' : 'Fixed Amount'}</td>
                                <td>{v.amountType === 'percentage' ? `${v.amount}%` : formatMoney(v.amount, { currency: v.currency })}</td>
                                <td>{v.validUntil ? formatDateLabel(v.validUntil) : 'No expiry'}</td>
                                <td>{v.limitedUsers ? `${v.userCount} Users` : 'Unlimited'}</td>
                                <td style={{ textAlign: 'center' }}>
                                    <span className={`status-pill ${VOUCHER_STATUS_PILL[v.status]}`}>
                                        {v.status.toUpperCase()}
                                    </span>
                                </td>
                                <td style={{ textAlign: 'center' }}>
                                    <VoucherKebabMenu
                                        voucher={v}
                                        onViewUsers={openViewUsers}
                                        onRevoke={(voucher) => { setVoucherToRevoke(voucher); setRevokeModalOpen(true); }}
                                    />
                                </td>
                            </tr>
                        ))}
                        {paginatedVouchers.length === 0 && (vouchersError ? (
                            <tr><td colSpan="7" style={{ textAlign: 'center', padding: '30px', color: '#b91c1c' }}>
                                {vouchersError}
                                <div style={{ marginTop: '12px' }}>
                                    <button type="button" className="wcm-btn wcm-btn-default" style={{ border: '1px solid #d1d5db', color: '#4b5563' }} onClick={loadVouchers}>
                                        <Icon className="ti ti-reload" /> Retry
                                    </button>
                                </div>
                            </td></tr>
                        ) : (
                            <tr><td colSpan="7" style={{ textAlign: 'center', padding: '30px' }}>No discount codes found.</td></tr>
                        ))}
                    </tbody>
                    )}
                </table>

                {filteredVouchers.length > 0 && (
                    <div className="pagination-container">
                        <div className="pagination-info">
                            <span>Showing {(discountPage - 1) * discountsPerPage + 1} to {Math.min(discountPage * discountsPerPage, filteredVouchers.length)} of {filteredVouchers.length} entries</span>
                            <Select
                                className="page-size-select"
                                value={discountsPerPage}
                                onChange={(e) => { setDiscountsPerPage(Number(e.target.value)); setDiscountPage(1); }}
                            >
                                {[5, 10, 20, 50, 100].map((size) => <option key={size} value={size}>Show {size}</option>)}
                            </Select>
                        </div>
                        <div className="pagination-controls">
                            <button type="button" className="pagination-btn" onClick={() => setDiscountPage(p => Math.max(1, p - 1))} disabled={discountPage === 1}>
                                <Icon className="ti ti-angle-left" /> Previous
                            </button>
                            {getPageNumbers(discountPage, totalDiscountPages).map((page, idx) => (
                                page === '...'
                                    ? <span key={`ellipsis-${idx}`} className="pagination-ellipsis">...</span>
                                    : <button key={page} type="button" className={`pagination-btn ${discountPage === page ? 'active' : ''}`} onClick={() => setDiscountPage(page)}>{page}</button>
                            ))}
                            <button type="button" className="pagination-btn" onClick={() => setDiscountPage(p => Math.min(totalDiscountPages, p + 1))} disabled={discountPage >= totalDiscountPages}>
                                Next <Icon className="ti ti-angle-right" />
                            </button>
                        </div>
                    </div>
                )}
            </div>
        </div>

        {/* Enroll Modal */}
        {enrollModalOpen && (
            <div className="crispr-modal-backdrop active is-drawer drawer-wide" onClick={closeCoursePicker}>
                <div className="crispr-modal-dialog" style={{ maxWidth: '800px', width: '100%' }} onClick={e => e.stopPropagation()}>
                    <div className="crispr-modal-header">
                        <h3>Select Courses</h3>
                        <button type="button" className="crispr-modal-close" aria-label="Close" onClick={closeCoursePicker}>
                            <Icon className="ti ti-close" />
                        </button>
                    </div>
                    <div className="crispr-modal-body" style={{ padding: 0 }}>
                        <div style={{ padding: '20px', borderBottom: '1px solid #eee' }}>
                            <input type="text" className="wcm-form-control" placeholder="Search courses and test series by name or code..." value={courseSearch} onChange={e => setCourseSearch(e.target.value)} />
                            <div style={{ fontSize: '12px', color: '#6b7280', marginTop: '8px' }}>Courses and test series only: books and merchandise cannot be given on sign-up. Each can be picked once.</div>
                        </div>
                        <div style={{ maxHeight: '400px', overflowY: 'auto', padding: '20px' }}>
                            <div className="wcm-course-grid">
                                {filteredCatalogForEnrollment.map(course => {
                                    const count = pickerDraft.filter(c => c.code === course.code).length;
                                    const locked = count > 1;
                                    return (
                                       <label key={course.code} style={{ margin: 0, fontWeight: 'normal', cursor: locked ? 'not-allowed' : undefined }} title={locked ? 'Listed more than once: remove the extra mappings on the page first.' : undefined}>
                                           <input type="checkbox" className="wcm-course-checkbox" checked={count > 0} disabled={locked} onChange={() => handleCourseSelectionToggle(course)} />
                                           <div className="wcm-course-card">
                                               <div className="wcm-course-icon"><Icon className="ti ti-book" /></div>
                                               <div>
                                                   <strong>{course.title}</strong>
                                                   <div style={{ fontSize: '12px', color: '#666' }}>{course.code} · {ENROLLABLE_TYPES[Number(course.type)]}</div>
                                                   {locked ? <div style={{ fontSize: '12px', color: '#c2410c' }}>{count} mappings: remove the extras on the page</div> : null}
                                               </div>
                                           </div>
                                       </label>
                                    );
                                })}
                                {filteredCatalogForEnrollment.length === 0 && (
                                    <div style={{ textAlign: 'center', padding: '40px', color: '#6c757d', gridColumn: '1 / -1' }}>
                                        <Icon className="ti ti-search" style={{ fontSize: '48px', marginBottom: '15px', display: 'block', opacity: 0.5 }} />
                                        <p style={{ margin: 0 }}>No courses found</p>
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>
                    <div className="crispr-modal-footer">
                        <button type="button" className="btn btn-default" onClick={closeCoursePicker}>Cancel</button>
                        <button type="button" className="btn wcm-btn-primary-custom" onClick={confirmCoursePicker}>Confirm Selection</button>
                    </div>
                </div>
            </div>
        )}

        {/* Add Discount Modal */}
        {discountModalOpen && (
            <div className="legacy-modal-backdrop active is-drawer" onClick={() => setDiscountModalOpen(false)}>
                <div className="legacy-modal-dialog" role="dialog" aria-modal="true" style={{ maxWidth: '640px' }} onClick={e => e.stopPropagation()}>
                    <div className="legacy-modal-header">
                        <h3>Add Discount Code</h3>
                        <button type="button" className="legacy-modal-close" onClick={() => setDiscountModalOpen(false)}>
                            <Icon className="ti ti-close" />
                        </button>
                    </div>

                    <form id="wcmDiscountForm" className="batch-modal-form form-modal" onSubmit={handleCreateDiscount}>
                      <div className="legacy-modal-body">
                        <div className="asset-form-section">
                            <div className="asset-form-section-title"><Icon className="ti ti-ticket" /> Discount Details</div>
                            <div className="asset-form-grid">
                                <label className="field-cell full-span">
                                    <div className="float-field">
                                        <input
                                            type="text"
                                            className="float-control"
                                            placeholder=" "
                                            value={newDiscount.code}
                                            onChange={e => setNewDiscount({...newDiscount, code: e.target.value})}
                                            required
                                            style={{ textTransform: 'uppercase', fontFamily: 'monospace', letterSpacing: '1px', fontWeight: 600 }}
                                        />
                                        <span className="float-label">Discount Code <span className="req">*</span></span>
                                    </div>
                                    <span className="field-hint">A unique code, e.g. WELCOME20.</span>
                                </label>
                                <label className="field-cell">
                                    <div className="float-field float-always">
                                        <Select
                                            className="float-control"
                                            value={newDiscount.type}
                                            onChange={e => setNewDiscount({...newDiscount, type: e.target.value})}
                                        >
                                            <option value="percentage">Percentage (%)</option>
                                            <option value="fixed">Fixed Amount ({currencySymbol()})</option>
                                        </Select>
                                        <span className="float-label">Discount Type</span>
                                    </div>
                                </label>
                                <label className="field-cell">
                                    <div className="float-field">
                                        <input
                                            type="number"
                                            className="float-control"
                                            placeholder=" "
                                            min="0"
                                            max={newDiscount.type === 'percentage' ? '100' : undefined}
                                            step={newDiscount.type === 'percentage' ? '1' : '0.01'}
                                            value={newDiscount.value}
                                            onChange={e => setNewDiscount({...newDiscount, value: e.target.value})}
                                            required
                                        />
                                        <span className="float-label">Discount Value <span className="req">*</span></span>
                                    </div>
                                </label>
                                <label className="field-cell">
                                    <div className="float-field">
                                        <input
                                            type="number"
                                            className="float-control"
                                            placeholder=" "
                                            min="0"
                                            step="0.01"
                                            value={newDiscount.minOrderValue}
                                            onChange={e => setNewDiscount({...newDiscount, minOrderValue: e.target.value})}
                                            required
                                        />
                                        <span className="float-label">Minimum Order Value ({currencySymbol()}) <span className="req">*</span></span>
                                    </div>
                                </label>
                                {newDiscount.type === 'percentage' && (
                                <label className="field-cell">
                                    <div className="float-field">
                                        <input
                                            type="number"
                                            className="float-control"
                                            placeholder=" "
                                            min="0"
                                            step="0.01"
                                            value={newDiscount.maxDiscount}
                                            onChange={e => setNewDiscount({...newDiscount, maxDiscount: e.target.value})}
                                            required
                                        />
                                        <span className="float-label">Maximum Discount ({currencySymbol()}) <span className="req">*</span></span>
                                    </div>
                                </label>
                                )}
                                <label className="field-cell">
                                    <div className="float-field float-always date-custom">
                                        <input
                                            type="date"
                                            className="float-control"
                                            value={newDiscount.validUntil}
                                            min={instituteTodayIso()}
                                            onChange={e => setNewDiscount({...newDiscount, validUntil: e.target.value})}
                                            onClick={openDatePicker}
                                            onKeyDown={openDatePicker}
                                            required
                                        />
                                        <span className="float-label">Valid Until <span className="req">*</span></span>
                                        <span className={`date-display ${!newDiscount.validUntil ? 'is-empty' : ''}`}>
                                            {newDiscount.validUntil ? formatDateLabel(newDiscount.validUntil) : 'Set a Date'}
                                        </span>
                                    </div>
                                </label>
                            </div>
                        </div>

                        <div className="asset-form-section">
                            <div className="asset-form-section-title"><Icon className="ti ti-users" /> Usage Restriction</div>
                            <label style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '12px', background: '#f8fafc', borderRadius: '8px', border: '1px solid #e2e8f0', cursor: 'pointer', margin: 0, fontWeight: 600, color: '#475569' }}>
                                <input type="checkbox" checked={newDiscount.limitUsers} onChange={e => { setNewDiscount({...newDiscount, limitUsers: e.target.checked}); if (!e.target.checked) { setSelectedUsers([]); setUserSearchQuery(''); } }} style={{ margin: 0, width: '18px', height: '18px', cursor: 'pointer' }} />
                                Limit to Specific User(s)
                            </label>

                            {/* User search section - shown when limitUsers is checked */}
                            {newDiscount.limitUsers && (
                                <div style={{ marginTop: '15px' }}>
                                    {/* Search Input */}
                                    <div style={{ position: 'relative', marginBottom: '10px' }}>
                                        <input type="text" className="form-control" value={userSearchQuery} onChange={e => setUserSearchQuery(e.target.value)} placeholder="Search user by name, email, or mobile..." style={{ width: '100%', padding: '12px 16px 12px 40px', border: '1px solid #cbd5e1', borderRadius: '8px', fontSize: '14px' }} />
                                        <Icon className="ti ti-search" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: '#9ca3af', fontSize: '16px' }} />
                                    </div>

                                    {/* Selected Users Tags */}
                                    {selectedUsers.length > 0 && (
                                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '10px' }}>
                                            {selectedUsers.map(u => (
                                                <span key={u.id} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '6px 12px', background: '#e0f2f1', color: '#006073', borderRadius: '20px', fontSize: '13px', fontWeight: 500 }}>
                                                    {u.name}
                                                    <button type="button" onClick={() => setSelectedUsers(selectedUsers.filter(s => s.id !== u.id))} style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0, color: '#dc2626', fontSize: '14px', lineHeight: 1 }}>
                                                        <Icon className="ti ti-close" />
                                                    </button>
                                                </span>
                                            ))}
                                        </div>
                                    )}

                                    {/* Search Results Dropdown */}
                                    {filteredUsers.length > 0 && (
                                        <div style={{ border: '1px solid #e5e7eb', borderRadius: '8px', maxHeight: '200px', overflowY: 'auto', background: 'white', boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.1)' }}>
                                            {filteredUsers.map(u => (
                                                <div key={u.id} style={{ padding: '10px 15px', cursor: 'pointer', borderBottom: '1px solid #f3f4f6', display: 'flex', justifyContent: 'space-between', alignItems: 'center', transition: 'background 0.15s' }} className="wcm-user-result-hover" onClick={() => { setSelectedUsers([...selectedUsers, u]); setUserSearchQuery(''); }}>
                                                    <div>
                                                        <strong style={{ fontSize: '14px' }}>{u.name}</strong>
                                                        <div style={{ fontSize: '12px', color: '#6b7280' }}>{[u.email, u.phone].filter(Boolean).join(' · ') || '—'}</div>
                                                    </div>
                                                    <Icon className="ti ti-plus" style={{ color: '#006073' }} />
                                                </div>
                                            ))}
                                        </div>
                                    )}

                                    {userSearchState === 'loading' && (
                                        <div style={{ textAlign: 'center', padding: '15px', color: '#9ca3af', fontSize: '13px' }}>Searching…</div>
                                    )}

                                    {userSearchState === 'done' && userSearchQuery.trim() === debouncedUserSearch && filteredUsers.length === 0 && (
                                        <div style={{ textAlign: 'center', padding: '15px', color: '#9ca3af', fontSize: '13px' }}>
                                            No users found matching "{userSearchQuery}"
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                      </div>
                      <div className="legacy-modal-footer">
                          <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setDiscountModalOpen(false)} disabled={discountSaving}>Cancel</button>
                          <button type="submit" className="legacy-btn legacy-btn-success" disabled={discountSaving}>{discountSaving ? 'Creating…' : 'Create Code'}</button>
                      </div>
                    </form>
                </div>
            </div>
        )}

        {/* View Users Modal */}
        {viewUsersModalOpen && selectedVoucherForUsers && (
            <div className="legacy-modal-backdrop active" onClick={() => setViewUsersModalOpen(false)}>
                <div className="legacy-modal-dialog" role="dialog" aria-modal="true" style={{ maxWidth: '720px' }} onClick={e => e.stopPropagation()}>
                    <div className="legacy-modal-header">
                        <h3>Users Associated with Voucher</h3>
                        <button type="button" className="legacy-modal-close" onClick={() => setViewUsersModalOpen(false)}>
                            <Icon className="ti ti-close" />
                        </button>
                    </div>
                    <div className="legacy-modal-body">
                        <div className="asset-form-section">
                            <div className="asset-form-section-title"><Icon className="ti ti-users" /> {selectedVoucherForUsers.code}</div>
                            <div className="search-wrapper" style={{ marginBottom: '16px' }}>
                                <Icon className={`ti ${voucherUserSearch ? 'ti-close' : 'ti-search'}`} onClick={() => { setVoucherUserSearch(''); setVoucherUserPage(1); }} aria-hidden="true" />
                                <input
                                    type="text"
                                    className="search-input"
                                    value={voucherUserSearch}
                                    onChange={(e) => { setVoucherUserSearch(e.target.value); setVoucherUserPage(1); }}
                                    placeholder="Search by name or mobile…"
                                />
                            </div>
                            <div className="students-table-container">
                                <table className="students-table">
                                    <thead>
                                        <tr>
                                            <th>Name</th>
                                            <th>Mobile</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {voucherUsersLoading ? (
                                           <tr><td colSpan="2" style={{ textAlign: 'center', padding: '20px' }}>Loading…</td></tr>
                                        ) : voucherUsersError ? (
                                           <tr><td colSpan="2" style={{ textAlign: 'center', padding: '20px', color: '#b91c1c' }}>
                                               {voucherUsersError}
                                               <div style={{ marginTop: '10px' }}>
                                                   <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setVoucherUsersReload(n => n + 1)}>Retry</button>
                                               </div>
                                           </td></tr>
                                        ) : voucherUsers.length > 0 ? (
                                           voucherUsers.map((u) => (
                                               <tr key={u.id}>
                                                   <td>{u.name || '—'}</td>
                                                   <td>{formatPhone(u, 'registeredMobile', '—')}</td>
                                               </tr>
                                           ))
                                        ) : (
                                           <tr><td colSpan="2" style={{ textAlign: 'center', padding: '20px' }}>No users found for this voucher.</td></tr>
                                        )}
                                    </tbody>
                                </table>

                                {voucherUsersTotal > 0 && (
                                    <div className="pagination-container">
                                        <div className="pagination-info">
                                            <span>Showing {(voucherUserPage - 1) * voucherUsersPerPage + 1} to {Math.min(voucherUserPage * voucherUsersPerPage, voucherUsersTotal)} of {voucherUsersTotal} entries</span>
                                        </div>
                                        <div className="pagination-controls">
                                            <button type="button" className="pagination-btn" onClick={() => setVoucherUserPage(p => Math.max(1, p - 1))} disabled={voucherUserPage === 1}>
                                                <Icon className="ti ti-angle-left" /> Previous
                                            </button>
                                            {getPageNumbers(voucherUserPage, totalVoucherUserPages).map((page, idx) => (
                                                page === '...'
                                                    ? <span key={`vu-ellipsis-${idx}`} className="pagination-ellipsis">...</span>
                                                    : <button key={page} type="button" className={`pagination-btn ${voucherUserPage === page ? 'active' : ''}`} onClick={() => setVoucherUserPage(page)}>{page}</button>
                                            ))}
                                            <button type="button" className="pagination-btn" onClick={() => setVoucherUserPage(p => Math.min(totalVoucherUserPages, p + 1))} disabled={voucherUserPage >= totalVoucherUserPages}>
                                                Next <Icon className="ti ti-angle-right" />
                                            </button>
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>
                    <div className="legacy-modal-footer">
                        <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setViewUsersModalOpen(false)}>Close</button>
                    </div>
                </div>
            </div>
        )}

        {/* Revoke Confirm Modal */}
        {revokeModalOpen && voucherToRevoke && (
            <div className="crispr-modal-backdrop active" onClick={() => setRevokeModalOpen(false)}>
                <div className="crispr-modal-dialog" style={{ maxWidth: '450px' }} onClick={e => e.stopPropagation()}>
                    <div className="crispr-modal-header" style={{ background: 'linear-gradient(135deg, #dc2626 0%, #991b1b 100%)' }}>
                        <h3><Icon className="ti ti-alert-circle" /> Confirm Revoke</h3>
                        <button className="crispr-modal-close" onClick={() => setRevokeModalOpen(false)}>
                            <Icon className="ti ti-close" />
                        </button>
                    </div>
                    <div className="crispr-modal-body">
                        <div style={{ textAlign: 'center', padding: '20px 0' }}>
                            <Icon className="ti ti-ban" style={{ fontSize: '64px', color: '#dc2626', marginBottom: '15px' }} />
                            <h4 style={{ margin: '0 0 10px 0', color: '#1f2937' }}>Revoke Voucher Code?</h4>
                            <p style={{ color: '#6b7280', margin: '0 0 5px 0' }}>Are you sure you want to revoke this voucher code?</p>
                            <p style={{ color: '#dc2626', fontWeight: 600, margin: 0 }}>{voucherToRevoke.code}</p>
                            <p style={{ color: '#6b7280', fontSize: '13px', marginTop: '15px' }}>This action cannot be undone.</p>
                        </div>
                    </div>
                    <div className="crispr-modal-footer">
                        <button className="btn btn-default" onClick={() => setRevokeModalOpen(false)}>Cancel</button>
                        <button className="btn btn-danger" style={{ background: '#dc2626', color: 'white', border: 'none', fontWeight: 600 }} onClick={handleRevokeConfirm} disabled={revoking}>
                            <Icon className="ti ti-ban" /> Revoke Code
                        </button>
                    </div>
                </div>
            </div>
        )}
    </div>
  );
}
