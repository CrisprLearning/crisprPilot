import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiErrorMessage } from '../lib/api';
import {
  enrollCandidate,
  getCandidateCounts,
  listCandidateEnrollments,
  listCandidates,
  listEnrollableCatalog,
  setCandidateBlacklisted,
} from '../lib/enrollmentApi';
import { confirmDialog } from '../components/DialogHost';
import useDebouncedValue from '../hooks/useDebouncedValue';
import ToastRegion from '../components/ToastRegion';
import FilterDropdown from '../components/FilterDropdown';
import Avatar from '../components/Avatar';
import { Can, usePermission } from '../lib/userStore';
import { PERMS } from '../lib/permissions';
import Icon from '../components/Icon';
import Select from '../components/Select';
import { formatMoney } from '../lib/money';
import { formatPhone } from '../lib/phone';
import { formatInstitute, instituteToday } from '../lib/instituteTime';

// A candidate/list row is the stored registered_candidates row plus
// statusText ('Active' | 'Inactive' | 'Blocked') and the enrollment counts.
function normalizeCandidate(candidate) {
  return {
    id: candidate.candidateKey || candidate.id,
    candidateId: candidate.id,
    candidateKey: candidate.candidateKey || candidate.id,
    name: candidate.name || '—',
    email: candidate.email || '',
    // "+91 9876543210": the registered number (else the communication one) with its country code.
    mobile: formatPhone(candidate, 'registeredMobile') || formatPhone(candidate, 'communicationMobile'),
    avatar: candidate.photo || null,
    status: String(candidate.statusText || '').toLowerCase(),
    blocked: Number(candidate.blocked) === 1,
    isOfflineStudent: Number(candidate.isOfflineStudent) === 1,
    joinedAt: Number(candidate.createdAt) || null,
    totalCourseEnrollments: Number(candidate.totalCourseEnrollments) || 0,
    totalTestSeriesEnrollments: Number(candidate.totalTestSeriesEnrollments) || 0,
  };
}

// "2 Courses · 1 Test Series": both kinds, as the enrollments window lists them.
// Rule shared with the window: suspended enrollments are not counted (expired
// ones are); the window lists them apart, marked SUSPENDED.
function enrollmentCountLabel(student) {
  const courses = student.totalCourseEnrollments;
  const series = student.totalTestSeriesEnrollments;
  const parts = [];
  if (courses > 0 || series === 0) parts.push(`${courses} Course${courses !== 1 ? 's' : ''}`);
  if (series > 0) parts.push(`${series} Test Series`);
  return parts.join(' · ');
}

// An enrollment row of get-course-enrollments-for-given-candidate.
function normalizeEnrollment(row) {
  return {
    enrollmentId: row.enrollmentId,
    courseId: row.courseId,
    courseCode: row.courseCode || '',
    courseName: row.courseTitle || '—',
    isTestSeries: Number(row.courseType) === 2,
    prepJourney: row.prepJourneyType && row.prepJourneyYear ? `${row.prepJourneyType} ${row.prepJourneyYear}` : '',
    enrollmentDate: Number(row.enrollmentDate) || null,
    // 0 means the enrollment does not expire.
    validUntil: Number(row.expiry) || null,
    isActive: Number(row.enrollmentStatus) === 1,
  };
}

function formatDateFromSeconds(timestamp) {
  if (!timestamp) return '—';
  return formatInstitute(timestamp, { year: 'numeric', month: 'short', day: 'numeric' }) || '—';
}

// 'ACTIVE' | 'EXPIRING SOON' | 'EXPIRED' | 'SUSPENDED' for an enrollment.
function getEnrollmentStatus(enrollment) {
  if (!enrollment.isActive) return 'SUSPENDED';
  if (!enrollment.validUntil) return 'ACTIVE';
  const daysRemaining = Math.ceil((enrollment.validUntil - Date.now() / 1000) / 86400);
  if (daysRemaining < 0) return 'EXPIRED';
  if (daysRemaining <= 30) return 'EXPIRING SOON';
  return 'ACTIVE';
}

function getValidityClass(status) {
  if (status === 'ACTIVE') return 'validity-active';
  if (status === 'EXPIRING SOON') return 'validity-expiring';
  if (status === 'EXPIRED' || status === 'SUSPENDED') return 'validity-expired';
  return '';
}

function getDaysRemaining(validUntil) {
  return Math.abs(Math.ceil((validUntil - Date.now() / 1000) / 86400));
}

// Catalog prices are in the currency's minor unit, in the course's own `currency`.
const formatPrice = (minor, currency) => formatMoney(minor, { currency });

// yyyy-mm-dd (date input) to the dd-mm-yyyy the enrollment API reads.
// Today on the institute's calendar, in the YYYY-MM-DD form a date input uses.
function todayInput() {
  return instituteToday();
}

function toApiDate(value) {
  const [year, month, day] = String(value || '').split('-');
  return year && month && day ? `${day}-${month}-${year}` : '';
}


function getPageNumbers(currentPage, totalPages) {
  const maxVisible = 5;
  let start = Math.max(1, currentPage - Math.floor(maxVisible / 2));
  let end = Math.min(totalPages, start + maxVisible - 1);
  if (end - start < maxVisible - 1) start = Math.max(1, end - maxVisible + 1);
  const pages = [];
  for (let page = start; page <= end; page += 1) pages.push(page);
  return pages;
}

// The columns candidate/list can sort by, and the sortBy value for each.
const SORT_FIELDS = { name: 'name', email: 'email', mobile: 'mobile', joined: 'joined' };

function sortIcon(column, activeColumn, isReverse) {
  if (activeColumn !== column) return 'ti-arrows-vertical';
  return isReverse ? 'ti-arrow-down' : 'ti-arrow-up';
}

function statusBadgeClass(status) {
  if (status === 'active') return 'active';
  if (status === 'inactive') return 'inactive';
  if (status === 'blocked') return 'inactive';
  return 'inactive';
}

export default function StudentManagementPage() {
  const { can } = usePermission();
  const [students, setStudents] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const debouncedSearchQuery = useDebouncedValue(searchQuery);
  const [filterStatus, setFilterStatus] = useState('');
  const [sortColumn, setSortColumn] = useState('name');
  const [sortReverse, setSortReverse] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);
  const [totalStudents, setTotalStudents] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [counts, setCounts] = useState({ total: null, active: null, inactive: null, enrollments: null });
  const [enrollments, setEnrollments] = useState([]);
  const [isEnrollmentsLoading, setIsEnrollmentsLoading] = useState(false);
  const [enrollmentsError, setEnrollmentsError] = useState('');
  // Counted as on the Students list: suspended enrollments are shown, last, but not counted.
  const countedEnrollments = enrollments.filter((row) => row.isActive).length;
  const suspendedEnrollments = enrollments.length - countedEnrollments;
  const orderedEnrollments = [...enrollments.filter((row) => row.isActive), ...enrollments.filter((row) => !row.isActive)];
  const [catalogItems, setCatalogItems] = useState([]);
  const [isCatalogLoading, setIsCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState('');
  const [enrollDraft, setEnrollDraft] = useState(null);
  const [enrollErrors, setEnrollErrors] = useState({});
  const [isEnrolling, setIsEnrolling] = useState(false);
  const [selectedStudentForCourses, setSelectedStudentForCourses] = useState(null);
  const [coursesModalOpen, setCoursesModalOpen] = useState(false);
  const [enrollCourseModalOpen, setEnrollCourseModalOpen] = useState(false);
  const [courseSearchQuery, setCourseSearchQuery] = useState('');
  const debouncedCourseSearchQuery = useDebouncedValue(courseSearchQuery);
  const [activeKebabId, setActiveKebabId] = useState(null);
  const [toasts, setToasts] = useState([]);
  const kebabRef = useRef(null);
  const toastIdRef = useRef(0);

  const showToast = (type, title, message) => {
    const id = toastIdRef.current + 1;
    toastIdRef.current = id;
    setToasts((current) => [...current, { id, type, title, message }]);
    window.setTimeout(() => {
      setToasts((current) => current.filter((toast) => toast.id !== id));
    }, 5000);
  };

  useEffect(() => {
    const handleClick = (event) => {
      if (kebabRef.current && !kebabRef.current.contains(event.target)) {
        setActiveKebabId(null);
      }
    };
    document.addEventListener('click', handleClick);
    return () => document.removeEventListener('click', handleClick);
  }, []);

  useEffect(() => {
    let isCancelled = false;

    async function loadStudents() {
      setIsLoading(true);
      setLoadError('');

      try {
        const { rows, meta } = await listCandidates({
          page: currentPage,
          size: itemsPerPage,
          sortBy: SORT_FIELDS[sortColumn] || 'name',
          order: sortReverse ? 'DESC' : 'ASC',
          searchKey: debouncedSearchQuery.trim(),
          filterBy: filterStatus,
        });
        if (isCancelled) return;
        setStudents(rows.map(normalizeCandidate));
        setTotalStudents(meta.total || 0);
        setTotalPages(meta.totalPages || 1);
        setCurrentPage(meta.page || 1);
      } catch (error) {
        if (isCancelled) return;
        const message = apiErrorMessage(error, 'Error loading students.');
        setStudents([]);
        setTotalStudents(0);
        setTotalPages(1);
        setLoadError(message);
        showToast('error', 'Could not load students', message);
      } finally {
        if (!isCancelled) setIsLoading(false);
      }
    }

    loadStudents();
    return () => {
      isCancelled = true;
    };
  }, [currentPage, filterStatus, itemsPerPage, debouncedSearchQuery, sortColumn, sortReverse, reloadKey]);

  // Blacklisting blocks the student's sign-in; lifting it restores it.
  const toggleBlacklist = async (student) => {
    setActiveKebabId(null);
    const blacklisting = !student.blocked;
    const confirmed = await confirmDialog({
      title: blacklisting ? 'Blacklist student' : 'Remove from blacklist',
      message: blacklisting
        ? `${student.name} will not be able to sign in to the student apps, and any session they have open will stop working.`
        : `${student.name} will be able to sign in to the student apps again.`,
      confirmLabel: blacklisting ? 'Blacklist' : 'Remove from Blacklist',
      danger: blacklisting,
    });
    if (!confirmed) return;
    try {
      await setCandidateBlacklisted(student.candidateId, blacklisting);
      showToast('success', blacklisting ? 'Student blacklisted' : 'Removed from blacklist',
        blacklisting ? `${student.name} can no longer sign in.` : `${student.name} can sign in again.`);
      setReloadKey((key) => key + 1);
    } catch (error) {
      showToast('error', 'Could not update the blacklist', apiErrorMessage(error, 'The student\'s blacklist status could not be changed.'));
    }
  };

  // The stat tiles count every student, not just the page on screen.
  useEffect(() => {
    let isCancelled = false;
    getCandidateCounts()
      .then((next) => { if (!isCancelled) setCounts(next); })
      .catch(() => { if (!isCancelled) setCounts({ total: null, active: null, inactive: null, enrollments: null }); });
    return () => {
      isCancelled = true;
    };
  }, [reloadKey]);

  const loadEnrollments = useCallback(async (student) => {
    if (!student) return;
    setIsEnrollmentsLoading(true);
    setEnrollmentsError('');
    try {
      const rows = await listCandidateEnrollments(student.candidateId);
      setEnrollments(rows.map(normalizeEnrollment));
    } catch (error) {
      setEnrollments([]);
      setEnrollmentsError(apiErrorMessage(error, 'Could not load this student\'s enrollments.'));
    } finally {
      setIsEnrollmentsLoading(false);
    }
  }, []);

  const loadCatalog = useCallback(async (searchKey) => {
    setIsCatalogLoading(true);
    setCatalogError('');
    try {
      const { rows } = await listEnrollableCatalog(searchKey);
      setCatalogItems(rows);
    } catch (error) {
      setCatalogItems([]);
      setCatalogError(apiErrorMessage(error, 'Could not load the catalog.'));
    } finally {
      setIsCatalogLoading(false);
    }
  }, []);

  useEffect(() => {
    if (enrollCourseModalOpen) loadCatalog(debouncedCourseSearchQuery.trim());
  }, [enrollCourseModalOpen, debouncedCourseSearchQuery, loadCatalog]);

  // Catalog items the student is not already enrolled in.
  const filteredAvailableCourses = useMemo(() => {
    const enrolledCourseIds = new Set(enrollments.map((enrollment) => Number(enrollment.courseId)));
    return catalogItems.filter((item) => !enrolledCourseIds.has(Number(item.id)));
  }, [catalogItems, enrollments]);

  const paginationPages = useMemo(() => getPageNumbers(currentPage, totalPages), [currentPage, totalPages]);

  function handleSort(column) {
    if (sortColumn === column) {
      setSortReverse((value) => !value);
    } else {
      setSortColumn(column);
      setSortReverse(false);
    }
    setCurrentPage(1);
  }

  function openStudentCourses(student) {
    setSelectedStudentForCourses(student);
    setEnrollments([]);
    loadEnrollments(student);
    setCoursesModalOpen(true);
    setEnrollCourseModalOpen(false);
    setCourseSearchQuery('');
    setActiveKebabId(null);
  }

  function openStudentDetail(student) {
    window.localStorage.setItem('selectedStudent', JSON.stringify(student));
    window.open(`${window.location.origin}/candidate-detail`, '_blank', 'noopener,noreferrer');
    setActiveKebabId(null);
  }

  function openEnrollModal() {
    setCourseSearchQuery('');
    setEnrollDraft(null);
    setEnrollErrors({});
    setEnrollCourseModalOpen(true);
  }

  function closeEnrollModal() {
    setEnrollCourseModalOpen(false);
    setEnrollDraft(null);
    setEnrollErrors({});
  }

  // The API needs an access level, an expiry (for Premium) and a prep journey
  // with every enrollment, so picking a course opens a short form for them.
  function startEnroll(course) {
    setEnrollErrors({});
    setEnrollDraft({ course, accessLevel: '', expiry: '', prepJourneyType: '', prepJourneyYear: '' });
  }

  function updateEnrollDraft(field, value) {
    setEnrollDraft((current) => ({ ...current, [field]: value }));
    setEnrollErrors((current) => {
      if (!current[field]) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  }

  async function confirmEnroll() {
    if (!selectedStudentForCourses || !enrollDraft || isEnrolling) return;
    const errors = {};
    if (!enrollDraft.accessLevel) errors.accessLevel = 'Select an access level.';
    if (enrollDraft.accessLevel === 'Premium' && !enrollDraft.expiry) errors.expiry = 'Premium access needs an expiry date.';
    if (enrollDraft.expiry && enrollDraft.expiry < todayInput()) errors.expiry = 'The expiry date cannot be in the past.';
    if (!enrollDraft.prepJourneyType) errors.prepJourneyType = 'Select a prep journey type.';
    if (!(Number(enrollDraft.prepJourneyYear) > 0)) errors.prepJourneyYear = 'Enter the prep journey year.';
    if (Object.keys(errors).length > 0) {
      setEnrollErrors(errors);
      return;
    }

    const student = selectedStudentForCourses;
    setIsEnrolling(true);
    try {
      const message = await enrollCandidate({
        candidateId: student.candidateId,
        code: enrollDraft.course.code,
        accessLevel: enrollDraft.accessLevel,
        expiry: toApiDate(enrollDraft.expiry),
        prepJourneyType: enrollDraft.prepJourneyType,
        prepJourneyYear: Number(enrollDraft.prepJourneyYear),
      });
      showToast('success', 'Enrollment Successful', message || `Enrolled ${student.name} to ${enrollDraft.course.title}.`);
      setEnrollDraft(null);
      loadEnrollments(student);
      setReloadKey((key) => key + 1);
    } catch (error) {
      showToast('error', 'Enrollment Failed', apiErrorMessage(error, 'Could not enroll the student.'));
    } finally {
      setIsEnrolling(false);
    }
  }

  const showingStart = totalStudents === 0 ? 0 : (currentPage - 1) * itemsPerPage + 1;
  const showingEnd = Math.min(currentPage * itemsPerPage, totalStudents);

  return (
    <section className="candidate-profile-page data-table-page">
      <ToastRegion toasts={toasts} onDismiss={(id) => setToasts((current) => current.filter((toast) => toast.id !== id))} />

      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="fa fa-users" /></span>
          <div>
            <h2>Student Management</h2>
            <p>Manage students, track enrollments, and review candidate access.</p>
          </div>
        </div>
      </div>

      <div className="stats-row">
        <div className="stat-card">
          <div className="stat-icon teal"><Icon className="ti ti-user" /></div>
          <div className="stat-info">
            <h3>{counts.total ?? '—'}</h3>
            <p>Total Students</p>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-icon green"><Icon className="ti ti-check-box" /></div>
          <div className="stat-info">
            <h3>{counts.active ?? '—'}</h3>
            <p>Active Students</p>
          </div>
        </div>
        <div className="stat-card" title="Active course and test series enrollments">
          <div className="stat-icon orange"><Icon className="ti ti-book" /></div>
          <div className="stat-info">
            <h3>{counts.enrollments ?? '—'}</h3>
            <p>Total Enrollments</p>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-icon purple"><Icon className="ti ti-na" /></div>
          <div className="stat-info">
            <h3>{counts.inactive ?? '—'}</h3>
            <p>Inactive / Blocked</p>
          </div>
        </div>
      </div>

      <div className="filter-bar">
        <div className="search-wrapper">
          <Icon
            className={`ti ${searchQuery ? 'ti-close' : 'ti-search'}`}
            onClick={() => {
              setSearchQuery('');
              setCurrentPage(1);
            }} />
          <input
            type="text"
            className="search-input"
            placeholder="Search by name, email or mobile number..."
            value={searchQuery}
            onChange={(event) => {
              setSearchQuery(event.target.value);
              setCurrentPage(1);
            }}
          />
        </div>

        <FilterDropdown
          label="All Status"
          value={filterStatus}
          options={[
            { value: '', label: 'All Status' },
            { value: 'active', label: 'Active' },
            { value: 'inactive', label: 'Inactive / Blocked' },
            { value: 'offline', label: 'Offline Students' },
            { value: 'online', label: 'Online Students' },
          ]}
          onChange={(value) => { setFilterStatus(value); setCurrentPage(1); }}
        />
      </div>

      <div className="students-table-container">
        <table className="students-table">
          <thead>
            <tr>
              <th className={`sortable ${sortColumn === 'name' ? 'active' : ''}`} onClick={() => handleSort('name')}>
                Student
                <Icon className={`sort-icon ti ${sortIcon('name', sortColumn, sortReverse)}`} />
              </th>
              <th className={`sortable ${sortColumn === 'email' ? 'active' : ''}`} onClick={() => handleSort('email')}>
                Email
                <Icon className={`sort-icon ti ${sortIcon('email', sortColumn, sortReverse)}`} />
              </th>
              <th className={`sortable ${sortColumn === 'mobile' ? 'active' : ''}`} onClick={() => handleSort('mobile')}>
                Mobile
                <Icon className={`sort-icon ti ${sortIcon('mobile', sortColumn, sortReverse)}`} />
              </th>
              <th>Enrolled Courses</th>
              <th className={`sortable ${sortColumn === 'joined' ? 'active' : ''}`} onClick={() => handleSort('joined')}>
                Joined
                <Icon className={`sort-icon ti ${sortIcon('joined', sortColumn, sortReverse)}`} />
              </th>
              <th>Status</th>
              <th style={{ width: '50px' }} />
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              [...Array(itemsPerPage)].map((_, index) => (
                <tr key={`loading-${index}`}>
                  <td>
                    <div className="student-name-cell">
                      <div className="student-avatar-placeholder skeleton-circle" />
                      <div>
                        <div className="skeleton-line skeleton-medium" />
                        <div className="skeleton-line skeleton-short" />
                      </div>
                    </div>
                  </td>
                  <td><div className="skeleton-line skeleton-medium" /></td>
                  <td><div className="skeleton-line skeleton-medium" /></td>
                  <td><div className="skeleton-line skeleton-short" /></td>
                  <td><div className="skeleton-line skeleton-short" /></td>
                  <td><div className="skeleton-line skeleton-short" /></td>
                  <td />
                </tr>
              ))
            ) : loadError ? (
              <tr>
                <td colSpan="7">
                  <div className="empty-state" role="alert">
                    <Icon className="ti ti-alert" />
                    <h3>Could not load students</h3>
                    <p>{loadError}</p>
                    <button type="button" className="legacy-btn legacy-btn-default" style={{ marginTop: 12 }} onClick={() => setReloadKey((key) => key + 1)}>
                      <Icon className="ti ti-reload" /> Retry
                    </button>
                  </div>
                </td>
              </tr>
            ) : students.length > 0 ? (
              students.map((student) => (
                <tr key={student.candidateId ?? student.id} className={activeKebabId === student.id ? 'row-active-menu' : ''}>
                  <td>
                    <div className="student-name-cell">
                      <Avatar
                        src={student.avatar}
                        name={student.name}
                        className="student-avatar"
                        placeholderClassName="student-avatar-placeholder"
                      />
                      <div>
                        <button
                          type="button"
                          className="student-name name-link"
                          title="View profile"
                          onClick={(event) => { event.stopPropagation(); openStudentDetail(student); }}
                        >
                          {student.name}
                        </button>
                        <div className="student-id">
                          ID: {student.id}
                          <span
                            className="student-mode-badge"
                            title={student.isOfflineStudent ? 'Offline student: marks biometric attendance at a centre' : 'Online student'}
                            style={{
                              marginLeft: 6, padding: '1px 7px', borderRadius: 999, fontSize: 10, fontWeight: 700,
                              letterSpacing: '.03em', textTransform: 'uppercase', verticalAlign: 'middle',
                              background: student.isOfflineStudent ? '#fef3c7' : '#e0f2fe',
                              color: student.isOfflineStudent ? '#92400e' : '#075985',
                            }}
                          >
                            {student.isOfflineStudent ? 'Offline' : 'Online'}
                          </span>
                        </div>
                      </div>
                    </div>
                  </td>
                  <td>
                    <div className="contact-info">
                      <Icon className="ti ti-email" />
                      {student.email || '—'}
                    </div>
                  </td>
                  <td>
                    <div className="contact-info">
                      <Icon className="ti ti-mobile" />
                      {student.mobile || '—'}
                    </div>
                  </td>
                  <td>
                    <span
                      className="courses-badge clickable"
                      title="Suspended enrollments are not counted"
                      onClick={(event) => {
                        event.stopPropagation();
                        openStudentCourses(student);
                      }}
                    >
                      {enrollmentCountLabel(student)}
                    </span>
                  </td>
                  <td>
                    <div className="enrollment-date">
                      {formatDateFromSeconds(student.joinedAt)}
                    </div>
                  </td>
                  <td>
                    <span className={`status-badge ${statusBadgeClass(student.status)}`}>
                      {student.status || '—'}
                    </span>
                  </td>
                  <td
                    style={{ textAlign: 'center' }}
                    className={activeKebabId === student.id ? 'cell-active-menu' : ''}
                  >
                    <div className="kebab-menu-container" ref={activeKebabId === student.id ? kebabRef : null}>
                      <button
                        type="button"
                        className="kebab-button"
                        onClick={(event) => {
                          event.stopPropagation();
                          setActiveKebabId((current) => current === student.id ? null : student.id);
                        }}
                      >
                        <Icon className="ti ti-more-alt" />
                      </button>
                      <div className={`kebab-dropdown ${activeKebabId === student.id ? 'active' : ''}`}>
                        <div className="kebab-dropdown-item view-profile" onClick={() => openStudentDetail(student)}>
                          <Icon className="ti ti-user" />
                          <span className="item-label">View Profile</span>
                        </div>
                        {can(PERMS.STUDENTS_BLACKLIST) && (
                          <div className="kebab-dropdown-item blacklist-profile" onClick={() => toggleBlacklist(student)}>
                            <Icon className={`ti ${student.blocked ? 'ti-check' : 'ti-na'}`} />
                            <span className="item-label">{student.blocked ? 'Remove from Blacklist' : 'Blacklist Profile'}</span>
                          </div>
                        )}
                      </div>
                    </div>
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan="7">
                  <div className="empty-state">
                    <Icon className="ti ti-user" />
                    <h3>No Students Found</h3>
                    <p>{searchQuery || filterStatus ? 'No students match your search criteria.' : 'No students have registered yet.'}</p>
                  </div>
                </td>
              </tr>
            )}
          </tbody>
        </table>

        {students.length > 0 ? (
          <div className="pagination-container">
            <div className="pagination-info">
              <span>Showing {showingStart} to {showingEnd} of {totalStudents} students</span>
              <Select
                className="page-size-select"
                value={itemsPerPage}
                onChange={(event) => {
                  setItemsPerPage(Number(event.target.value));
                  setCurrentPage(1);
                }}
              >
                {[10, 20, 50, 200].map((size) => (
                  <option key={size} value={size}>{`Show ${size}`}</option>
                ))}
              </Select>
            </div>
            <div className="pagination-controls">
              <button type="button" className="pagination-btn" disabled={currentPage === 1} onClick={() => setCurrentPage((page) => Math.max(1, page - 1))}>
                <Icon className="ti ti-angle-left" /> Previous
              </button>
              {paginationPages.map((page) => (
                <button key={page} type="button" className={`pagination-btn ${page === currentPage ? 'active' : ''}`} onClick={() => setCurrentPage(page)}>
                  {page}
                </button>
              ))}
              <button type="button" className="pagination-btn" disabled={currentPage === totalPages} onClick={() => setCurrentPage((page) => Math.min(totalPages, page + 1))}>
                Next <Icon className="ti ti-angle-right" />
              </button>
            </div>
          </div>
        ) : null}
      </div>

      <div className={`legacy-modal-backdrop is-drawer drawer-wide ${coursesModalOpen ? 'active' : ''}`}>
        <div className="legacy-modal-dialog legacy-large" onClick={(event) => event.stopPropagation()}>
          <div className="legacy-modal-header">
            <h3><Icon className="ti ti-book" /> Enrolled Courses - {selectedStudentForCourses?.name}</h3>
            <button type="button" className="legacy-modal-close" onClick={() => { setCoursesModalOpen(false); setSelectedStudentForCourses(null); }}>
              <Icon className="ti ti-close" />
            </button>
          </div>
          <div className="legacy-modal-body">
            {selectedStudentForCourses ? (
              <div className="legacy-candidate-card">
                <Avatar
                  src={selectedStudentForCourses.avatar}
                  name={selectedStudentForCourses.name}
                  className="legacy-candidate-avatar"
                  placeholderClassName="legacy-candidate-avatar placeholder"
                />
                <div className="legacy-candidate-info">
                  <div className="legacy-candidate-name">{selectedStudentForCourses.name}</div>
                  <div className="legacy-candidate-email">{selectedStudentForCourses.email}</div>
                </div>
                <div className="legacy-candidate-total" title="Suspended enrollments are not counted, as on the Students list">
                  <div>{isEnrollmentsLoading || enrollmentsError ? '—' : countedEnrollments}</div>
                  <span>{countedEnrollments === 1 ? 'Enrollment' : 'Enrollments'}</span>
                  {!isEnrollmentsLoading && !enrollmentsError && suspendedEnrollments > 0 ? (
                    <span>+ {suspendedEnrollments} suspended</span>
                  ) : null}
                </div>
              </div>
            ) : null}

            {isEnrollmentsLoading ? (
              <div className="legacy-empty-modal">
                <Icon className="ti ti-reload" />
                <p>Loading enrollments…</p>
              </div>
            ) : enrollmentsError ? (
              <div className="legacy-empty-modal" role="alert">
                <Icon className="ti ti-alert" />
                <p>{enrollmentsError}</p>
                <button type="button" className="legacy-btn legacy-btn-default" onClick={() => loadEnrollments(selectedStudentForCourses)}>
                  <Icon className="ti ti-reload" /> Retry
                </button>
              </div>
            ) : enrollments.length ? (
              <table className="legacy-modal-table">
                <thead>
                  <tr>
                    <th>Course Name</th>
                    <th>Active Till</th>
                    <th style={{ textAlign: 'center' }}>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {orderedEnrollments.map((course) => {
                    const status = getEnrollmentStatus(course);
                    return (
                      <tr key={course.enrollmentId}>
                        <td>
                          <div className="legacy-table-title">{course.courseName}</div>
                          <div className="legacy-table-subtitle">
                            {[course.courseCode, course.isTestSeries ? 'Test series' : '', course.prepJourney].filter(Boolean).join(' · ')}
                          </div>
                          <div className="legacy-table-meta">
                            Enrolled: {formatDateFromSeconds(course.enrollmentDate)}
                          </div>
                        </td>
                        <td>
                          {course.validUntil ? (
                            <>
                              <div>{formatDateFromSeconds(course.validUntil)}</div>
                              <div className="legacy-table-meta">
                                {getDaysRemaining(course.validUntil)} days {course.validUntil < Date.now() / 1000 ? 'expired' : 'remaining'}
                              </div>
                            </>
                          ) : (
                            <div>No expiry</div>
                          )}
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <span className={`validity-badge ${getValidityClass(status)}`}>{status}</span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <div className="legacy-empty-modal">
                <Icon className="ti ti-book" />
                <p>No courses enrolled</p>
              </div>
            )}
          </div>
          <div className="legacy-modal-footer">
            <button type="button" className="legacy-btn legacy-btn-default" onClick={() => { setCoursesModalOpen(false); setSelectedStudentForCourses(null); }}>
              <Icon className="ti ti-close" /> Close
            </button>
            <Can permission={PERMS.STUDENTS_ENROLL}>
              <button type="button" className="legacy-btn legacy-btn-success" onClick={openEnrollModal} disabled={isEnrollmentsLoading || Boolean(enrollmentsError)}>
                <Icon className="ti ti-plus" /> Enroll Course
              </button>
            </Can>
          </div>
        </div>
      </div>

      <div className={`legacy-modal-backdrop is-drawer drawer-xl ${enrollCourseModalOpen ? 'active' : ''}`}>
        <div className="legacy-modal-dialog legacy-xl" onClick={(event) => event.stopPropagation()}>
          <div className="legacy-modal-header">
            <h3><Icon className="ti ti-book" /> Enroll Course - {selectedStudentForCourses?.name}</h3>
            <button type="button" className="legacy-modal-close" onClick={closeEnrollModal}>
              <Icon className="ti ti-close" />
            </button>
          </div>
          {enrollDraft ? (
            <>
              <div className="legacy-modal-body form-modal">
                <div className="legacy-candidate-card">
                  <div className="legacy-candidate-info">
                    <div className="legacy-candidate-name">{enrollDraft.course.title}</div>
                    <div className="legacy-candidate-email">{enrollDraft.course.code}</div>
                  </div>
                </div>
                <div className="asset-form-section">
                  <div className="asset-form-section-title"><Icon className="ti ti-settings" /> Enrollment Details</div>
                  <div className="asset-form-grid">
                    <label className="field-cell">
                      <div className={`float-field float-always ${enrollErrors.accessLevel ? 'has-error' : ''}`}>
                        <Select className="float-control" value={enrollDraft.accessLevel} onChange={(event) => updateEnrollDraft('accessLevel', event.target.value)}>
                          <option value="">Select access</option>
                          <option value="Free">Free</option>
                          <option value="Premium">Premium</option>
                        </Select>
                        <span className="float-label">Access Level <span className="req">*</span></span>
                      </div>
                      {enrollErrors.accessLevel && <span className="field-error">{enrollErrors.accessLevel}</span>}
                    </label>
                    <label className="field-cell">
                      <div className={`float-field float-always ${enrollErrors.expiry ? 'has-error' : ''}`}>
                        <input type="date" className="float-control" min={todayInput()} value={enrollDraft.expiry} onChange={(event) => updateEnrollDraft('expiry', event.target.value)} />
                        <span className="float-label">Active Till {enrollDraft.accessLevel === 'Premium' ? <span className="req">*</span> : null}</span>
                      </div>
                      {enrollErrors.expiry
                        ? <span className="field-error">{enrollErrors.expiry}</span>
                        : <span className="field-hint">Leave empty for access that does not expire (Free only).</span>}
                    </label>
                    <label className="field-cell">
                      <div className={`float-field float-always ${enrollErrors.prepJourneyType ? 'has-error' : ''}`}>
                        <Select className="float-control" value={enrollDraft.prepJourneyType} onChange={(event) => updateEnrollDraft('prepJourneyType', event.target.value)}>
                          <option value="">Select type</option>
                          <option value="IAT">IAT</option>
                          <option value="NEST">NEST</option>
                        </Select>
                        <span className="float-label">Prep Journey Type <span className="req">*</span></span>
                      </div>
                      {enrollErrors.prepJourneyType && <span className="field-error">{enrollErrors.prepJourneyType}</span>}
                    </label>
                    <label className="field-cell">
                      <div className={`float-field ${enrollErrors.prepJourneyYear ? 'has-error' : ''}`}>
                        <input type="number" min="2000" step="1" className="float-control" placeholder=" " value={enrollDraft.prepJourneyYear} onChange={(event) => updateEnrollDraft('prepJourneyYear', event.target.value)} />
                        <span className="float-label">Prep Journey Year <span className="req">*</span></span>
                      </div>
                      {enrollErrors.prepJourneyYear && <span className="field-error">{enrollErrors.prepJourneyYear}</span>}
                    </label>
                  </div>
                </div>
              </div>
              <div className="legacy-modal-footer">
                <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setEnrollDraft(null)} disabled={isEnrolling}>
                  <Icon className="ti ti-angle-left" /> Back
                </button>
                <button type="button" className="legacy-btn legacy-btn-success" onClick={confirmEnroll} disabled={isEnrolling}>
                  <Icon className="ti ti-plus" /> {isEnrolling ? 'Enrolling…' : 'Enroll'}
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="legacy-modal-body">
                <div className="legacy-search-group">
                  <span className="legacy-input-addon"><Icon className="ti ti-search" /></span>
                  <input
                    type="text"
                    className="legacy-form-control"
                    placeholder="Search courses by name or code..."
                    value={courseSearchQuery}
                    onChange={(event) => setCourseSearchQuery(event.target.value)}
                  />
                  {courseSearchQuery ? (
                    <button type="button" className="legacy-input-clear" onClick={() => setCourseSearchQuery('')}>
                      <Icon className="ti ti-close" />
                    </button>
                  ) : null}
                </div>

                {catalogError ? (
                  <div className="legacy-empty-modal" role="alert">
                    <Icon className="ti ti-alert" />
                    <p>{catalogError}</p>
                    <button type="button" className="legacy-btn legacy-btn-default" onClick={() => loadCatalog(courseSearchQuery.trim())}>
                      <Icon className="ti ti-reload" /> Retry
                    </button>
                  </div>
                ) : isCatalogLoading && catalogItems.length === 0 ? (
                  <div className="legacy-empty-modal">
                    <Icon className="ti ti-reload" />
                    <p>Loading courses…</p>
                  </div>
                ) : filteredAvailableCourses.length > 0 ? (
                  <>
                    <p className="legacy-list-caption">Showing <strong>{filteredAvailableCourses.length}</strong> available course(s).</p>
                    <div className="legacy-scroll-box">
                      <table className="legacy-modal-table">
                        <thead>
                          <tr>
                            <th>Course Name</th>
                            <th>Code</th>
                            <th style={{ textAlign: 'center' }}>Price</th>
                            <th style={{ textAlign: 'center' }}>Status</th>
                            <th style={{ textAlign: 'center' }}>Action</th>
                          </tr>
                        </thead>
                        <tbody>
                          {filteredAvailableCourses.map((course) => (
                            <tr key={course.id}>
                              <td>
                                <div className="legacy-table-title">{course.title}</div>
                                <div className="legacy-table-subtitle">{course.typeText}</div>
                              </td>
                              <td>{course.code}</td>
                              <td style={{ textAlign: 'center' }}>
                                <strong style={{ color: '#006073' }}>{formatPrice(course.sellingPrice, course.currency)}</strong>
                              </td>
                              <td style={{ textAlign: 'center' }}>
                                <span className="legacy-inline-active">{course.statusText}</span>
                              </td>
                              <td style={{ textAlign: 'center' }}>
                                <button type="button" className="legacy-btn legacy-btn-success legacy-btn-small" onClick={() => startEnroll(course)}>
                                  <Icon className="ti ti-plus" /> Enroll
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                ) : (
                  <div className="legacy-empty-modal">
                    <Icon className="ti ti-book" />
                    <p>{courseSearchQuery ? `No courses found matching "${courseSearchQuery}"` : 'No courses available for enrollment'}</p>
                  </div>
                )}
              </div>
              <div className="legacy-modal-footer">
                <button type="button" className="legacy-btn legacy-btn-default" onClick={closeEnrollModal}>
                  <Icon className="ti ti-close" /> Close
                </button>
              </div>
            </>
          )}
        </div>
      </div>

    </section>
  );
}
