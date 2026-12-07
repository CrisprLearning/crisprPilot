import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import ToastRegion from '../components/ToastRegion';
import { apiError } from '../lib/api';
import { listCourseBundles, listCourseEnrollments, setCourseCatalogStatus } from '../lib/coursesApi';
import useDebouncedValue from '../hooks/useDebouncedValue';
import Icon from '../components/Icon';
import Select from '../components/Select';
import { formatPhone } from '../lib/phone';
import { formatInstitute } from '../lib/instituteTime';

function getInitials(name) {
  if (!name) return '??';
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return name.slice(0, 2).toUpperCase();
}

function getPageNumbers(currentPage, totalPages) {
  const pages = [];
  const startPage = Math.max(1, currentPage - 2);
  const endPage = Math.min(totalPages, currentPage + 2);
  for (let page = startPage; page <= endPage; page += 1) pages.push(page);
  return pages;
}

// Enrollment dates arrive as epoch seconds.
function formatDate(timestamp) {
  const value = Number(timestamp);
  if (!value) return '—';
  return formatInstitute(value, { month: 'short', day: 'numeric', year: 'numeric' }) || '—';
}

// list-bundles rows: id, code, title, category, modules, totalModules, status.
function mapCourse(course) {
  return {
    id: course.id,
    code: course.code || '',
    title: course.title || '',
    category: course.category || '',
    modulesList: Array.isArray(course.modules) ? course.modules : [],
    status: course.status || '',
  };
}

const NO_CATALOG_ITEM_REASON = 'This course has no catalog item yet. Add it to the Catalog to change its status.';

export default function CoursesListPage() {
  const navigate = useNavigate();
  const [courses, setCourses] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const debouncedSearchQuery = useDebouncedValue(searchQuery);
  const [isLoading, setIsLoading] = useState(true);
  const [sortBy, setSortBy] = useState('name');
  const [sortOrder, setSortOrder] = useState('ASC');
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);
  const [pageSize, setPageSize] = useState(10);
  const [totalItems, setTotalItems] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [loadError, setLoadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [toasts, setToasts] = useState([]);
  const [selectedCourseForStudents, setSelectedCourseForStudents] = useState(null);
  const [studentSearchQuery, setStudentSearchQuery] = useState('');
  const debouncedStudentSearchQuery = useDebouncedValue(studentSearchQuery);
  const [paginatedStudentsList, setPaginatedStudentsList] = useState([]);
  const [studentsCurrentPage, setStudentsCurrentPage] = useState(1);
  const [studentsItemsPerPage] = useState(5);
  const [isStudentsLoading, setIsStudentsLoading] = useState(false);
  const [studentsError, setStudentsError] = useState('');
  const [studentsReloadKey, setStudentsReloadKey] = useState(0);
  const [studentsTotalPages, setStudentsTotalPages] = useState(0);
  const [studentsTotalItems, setStudentsTotalItems] = useState(0);
  const [studentsSortBy, setStudentsSortBy] = useState('name');
  const [studentsSortOrder, setStudentsSortOrder] = useState('ASC');
  const [confirmModalOpen, setConfirmModalOpen] = useState(false);
  const [confirmMessage, setConfirmMessage] = useState('');
  const [courseToUpdate, setCourseToUpdate] = useState(null);
  const [newStatusToSet, setNewStatusToSet] = useState('');
  const [activeKebabId, setActiveKebabId] = useState(null);
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const toastIdRef = useRef(0);
  const kebabRef = useRef(null);

  const showToast = (type, title, message) => {
    const id = toastIdRef.current + 1;
    toastIdRef.current = id;
    setToasts((current) => [...current, { id, type, title, message }]);
    window.setTimeout(() => {
      setToasts((current) => current.filter((toast) => toast.id !== id));
    }, 4500);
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
    let cancelled = false;

    async function loadCourses() {
      setIsLoading(true);
      setLoadError('');
      try {
        const { rows, meta } = await listCourseBundles({
          page: currentPage,
          size: itemsPerPage,
          sortBy,
          sortOrder,
          searchKey: debouncedSearchQuery.trim(),
        });
        if (cancelled) return;
        setCourses(rows.map(mapCourse));
        setCurrentPage(meta.page || 1);
        setTotalItems(meta.total || 0);
        setTotalPages(meta.totalPages || 0);
      } catch (error) {
        if (cancelled) return;
        const { message } = apiError(error, 'Could not load courses.');
        setCourses([]);
        setTotalItems(0);
        setTotalPages(0);
        setLoadError(message);
        showToast('error', 'Could not load courses', message);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }

    loadCourses();
    return () => {
      cancelled = true;
    };
  }, [currentPage, itemsPerPage, debouncedSearchQuery, sortBy, sortOrder, reloadKey]);

  useEffect(() => {
    let cancelled = false;

    async function loadCourseEnrollments() {
      if (!selectedCourseForStudents) return;
      setIsStudentsLoading(true);
      setStudentsError('');
      try {
        const { rows, meta } = await listCourseEnrollments({
          course: selectedCourseForStudents.code,
          page: studentsCurrentPage,
          size: studentsItemsPerPage,
          sortBy: studentsSortBy,
          sortOrder: studentsSortOrder,
          searchKey: debouncedStudentSearchQuery.trim(),
        });
        if (cancelled) return;
        setPaginatedStudentsList(rows.map((enrollment) => ({
          id: enrollment.candidateId,
          name: enrollment.name || '—',
          email: enrollment.email || '',
          phone: formatPhone(enrollment, 'mobile'),
          photo: enrollment.photo || null,
          enrollmentDate: enrollment.enrollmentDate,
          enrollmentStatusText: enrollment.enrollmentStatusText || '',
        })));
        setStudentsTotalItems(meta.total || 0);
        setStudentsTotalPages(meta.totalPages || 0);
        setStudentsCurrentPage(meta.page || 1);
      } catch (error) {
        if (cancelled) return;
        const { message } = apiError(error, 'Could not load enrolled students.');
        setPaginatedStudentsList([]);
        setStudentsTotalItems(0);
        setStudentsTotalPages(0);
        setStudentsError(message);
        showToast('error', 'Could not load students', message);
      } finally {
        if (!cancelled) setIsStudentsLoading(false);
      }
    }

    loadCourseEnrollments();
    return () => {
      cancelled = true;
    };
  }, [selectedCourseForStudents, debouncedStudentSearchQuery, studentsCurrentPage, studentsItemsPerPage, studentsSortBy, studentsSortOrder, studentsReloadKey]);

  const pageNumbers = useMemo(() => getPageNumbers(currentPage, totalPages), [currentPage, totalPages]);
  const studentPageNumbers = useMemo(() => getPageNumbers(studentsCurrentPage, studentsTotalPages), [studentsCurrentPage, studentsTotalPages]);

  function changeSortBy(nextSortBy) {
    if (sortBy === nextSortBy) {
      setSortOrder((value) => (value === 'ASC' ? 'DESC' : 'ASC'));
    } else {
      setSortBy(nextSortBy);
      setSortOrder('ASC');
    }
    setCurrentPage(1);
  }

  function changePageSize(nextSize) {
    setPageSize(nextSize);
    setItemsPerPage(nextSize);
    setCurrentPage(1);
  }

  function toggleKebabMenu(course, event) {
    event.stopPropagation();
    setActiveKebabId((current) => (current === course.id ? null : course.id));
  }

  function viewCourseContent(course) {
    setActiveKebabId(null);
    navigate(`/course-view?courseCode=${course.code}&bundleId=${course.id}&segment=1&module=1&chapter=1&part=0`);
  }

  function toggleCourseStatus(course) {
    const nextStatus = String(course.status).toLowerCase() === 'active' ? 'Draft' : 'Active';
    setCourseToUpdate(course);
    setNewStatusToSet(nextStatus);
    setConfirmMessage(
      nextStatus === 'Active'
        ? `Are you sure you want to change the status of "${course.title}" to Active? This switches its catalog item (${course.code}) on.`
        : `Are you sure you want to change the status of "${course.title}" to Draft? This switches its catalog item (${course.code}) off.`
    );
    setConfirmModalOpen(true);
    setActiveKebabId(null);
  }

  async function confirmAction() {
    if (!courseToUpdate || !newStatusToSet || isUpdatingStatus) return;
    setIsUpdatingStatus(true);
    try {
      await setCourseCatalogStatus(courseToUpdate.code, newStatusToSet === 'Active');
      showToast('success', 'Success', `Course status updated to ${newStatusToSet}`);
      setConfirmModalOpen(false);
      setCourseToUpdate(null);
      setNewStatusToSet('');
      setReloadKey((key) => key + 1);
    } catch (error) {
      showToast('error', 'Status not changed', apiError(error, 'Could not change the course status.').message);
    } finally {
      setIsUpdatingStatus(false);
    }
  }

  function viewCourseStudents(course) {
    setSelectedCourseForStudents(course);
    setStudentSearchQuery('');
    setPaginatedStudentsList([]);
    setStudentsError('');
    setStudentsCurrentPage(1);
    setStudentsSortBy('name');
    setStudentsSortOrder('ASC');
  }

  function changeStudentsSort(nextSortBy) {
    if (studentsSortBy === nextSortBy) {
      setStudentsSortOrder((value) => (value === 'ASC' ? 'DESC' : 'ASC'));
    } else {
      setStudentsSortBy(nextSortBy);
      setStudentsSortOrder('ASC');
    }
    setStudentsCurrentPage(1);
  }

  function closeStudentsModal() {
    setSelectedCourseForStudents(null);
    setStudentSearchQuery('');
    setPaginatedStudentsList([]);
    setStudentsCurrentPage(1);
    setStudentsTotalPages(0);
    setStudentsTotalItems(0);
    setStudentsSortBy('name');
    setStudentsSortOrder('ASC');
  }

  function viewStudentProfile(student) {
    window.localStorage.setItem('selectedStudent', JSON.stringify(student));
    window.open(`${window.location.origin}/candidate-detail`, '_blank', 'noopener,noreferrer');
  }

  function sortIcon(column) {
    if (sortBy !== column) return 'ti-arrows-vertical';
    return sortOrder === 'DESC' ? 'ti-arrow-down' : 'ti-arrow-up';
  }

  function studentSortIcon(column) {
    if (studentsSortBy !== column) return '';
    return studentsSortOrder === 'DESC' ? 'ti-sort-descending' : 'ti-sort-ascending';
  }

  const startItem = totalItems === 0 ? 0 : (currentPage - 1) * itemsPerPage + 1;
  const endItem = Math.min(currentPage * itemsPerPage, totalItems);
  const studentsStartItem = studentsTotalItems === 0 ? 0 : (studentsCurrentPage - 1) * studentsItemsPerPage + 1;
  const studentsEndItem = Math.min(studentsCurrentPage * studentsItemsPerPage, studentsTotalItems);

  return (
    <section className="courses-list-page data-table-page">
      <ToastRegion toasts={toasts} onDismiss={(id) => setToasts((current) => current.filter((toast) => toast.id !== id))} />

      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="fa fa-list-alt" /></span>
          <div>
            <h2>Courses List</h2>
            <p>Every course bundle with its catalog code, status and enrolled students. Open a course to see its content or performance.</p>
          </div>
        </div>
        <button type="button" className="create-course-button" onClick={() => navigate('/course-management')}>
          <Icon className="ti ti-plus" /> Create New Course
        </button>
      </div>

      <div className="filter-bar">
        <div className="search-wrapper">
          <Icon className={`ti ${searchQuery ? 'ti-close' : 'ti-search'}`} onClick={() => setSearchQuery('')} />
          <input
            type="text"
            className="search-input"
            placeholder="Search courses by name, ID, or category..."
            value={searchQuery}
            onChange={(event) => {
              setSearchQuery(event.target.value);
              setCurrentPage(1);
            }}
          />
        </div>
      </div>

      <div className="students-table-container" ref={kebabRef}>
        <table className={`students-table ${isLoading ? 'thead-loading' : ''}`}>
          <thead>
            <tr>
              <th className={`sortable ${sortBy === 'code' ? 'active' : ''}`} onClick={() => changeSortBy('code')}>
                Course ID
                <Icon className={`sort-icon ti ${sortIcon('code')}`} />
              </th>
              <th className={`sortable ${sortBy === 'name' ? 'active' : ''}`} onClick={() => changeSortBy('name')}>
                Course Name
                <Icon className={`sort-icon ti ${sortIcon('name')}`} />
              </th>
              <th>Modules</th>
              <th className={`sortable ${sortBy === 'status' ? 'active' : ''}`} onClick={() => changeSortBy('status')}>
                Status
                <Icon className={`sort-icon ti ${sortIcon('status')}`} />
              </th>
              <th className="center-align">Students</th>
              <th className="actions-column" />
            </tr>
          </thead>
          {isLoading ? (
            <tbody>
              {Array.from({ length: pageSize }, (_, index) => (
                <tr key={`skeleton-${index}`}>
                  <td><div className="course-skeleton short" /></td>
                  <td><div className="course-skeleton long" /><div className="course-skeleton medium top-gap" /></td>
                  <td><div className="course-skeleton medium" /></td>
                  <td><div className="course-skeleton short status" /></td>
                  <td className="center-align"><div className="course-skeleton students centered" /></td>
                  <td />
                </tr>
              ))}
            </tbody>
          ) : (
            <tbody>
              {courses.map((course) => (
                <tr key={course.id} className={activeKebabId === course.id ? 'row-active-menu' : ''}>
                  <td><div className="course-id">{course.code || '—'}</div></td>
                  <td>
                    <div className="course-name">{course.title}</div>
                    <div className="course-category">{course.category}</div>
                  </td>
                  <td>
                    <div>
                      {(course.modulesList || []).map((module) => (
                        <span key={`${course.id}-${module}`} className="module-badge">{module}</span>
                      ))}
                    </div>
                  </td>
                  <td><span className={`status-badge ${String(course.status).toLowerCase()}`}>{course.status}</span></td>
                  <td className="center-align" onClick={(event) => event.stopPropagation()}>
                    {course.code ? (
                      <button type="button" className="student-count-button" onClick={() => viewCourseStudents(course)} title="View enrolled students">
                        View Students
                      </button>
                    ) : (
                      <span className="no-students-text" title="This course has no catalog item, so nobody can be enrolled in it yet.">—</span>
                    )}
                  </td>
                  <td className={`center-align ${activeKebabId === course.id ? 'cell-active-menu' : ''}`} onClick={(event) => event.stopPropagation()}>
                    <div className="kebab-menu-container">
                      <button type="button" className="kebab-button" onClick={(event) => toggleKebabMenu(course, event)}>
                        <Icon className="ti ti-more-alt" />
                      </button>
                      <div className={`kebab-dropdown ${activeKebabId === course.id ? 'active' : ''}`}>
                        <button type="button" className="kebab-dropdown-item view-profile" onClick={() => viewCourseContent(course)}>
                          <Icon className="ti ti-eye" />
                          <span className="item-label">View Course Content</span>
                        </button>
                        {course.code ? (
                          <button type="button" className="kebab-dropdown-item view-profile" onClick={() => navigate(`/batch-performance?courseCode=${encodeURIComponent(course.code)}`)}>
                            <Icon className="ti ti-bar-chart" />
                            <span className="item-label">Course Performance</span>
                          </button>
                        ) : null}
                        <button
                          type="button"
                          className={`kebab-dropdown-item ${String(course.status).toLowerCase() === 'active' ? 'draft-action' : 'enable-action'}`}
                          onClick={() => toggleCourseStatus(course)}
                          disabled={!course.code}
                          title={!course.code ? NO_CATALOG_ITEM_REASON : undefined}
                        >
                          <Icon className={`ti ${String(course.status).toLowerCase() === 'active' ? 'ti-pencil' : 'ti-check'}`} />
                          <span className="item-label">{String(course.status).toLowerCase() === 'active' ? 'Move as Draft' : 'Enable the Course'}</span>
                        </button>
                      </div>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          )}
        </table>

        {!isLoading && loadError ? (
          <div className="courses-empty-state" role="alert">
            <Icon className="ti ti-alert" />
            <h3>Could not load courses</h3>
            <p>{loadError}</p>
            <button type="button" className="legacy-btn legacy-btn-default" style={{ marginTop: 12 }} onClick={() => setReloadKey((key) => key + 1)}>
              <Icon className="ti ti-reload" /> Retry
            </button>
          </div>
        ) : null}

        {!isLoading && !loadError && courses.length === 0 ? (
          <div className="courses-empty-state">
            <Icon className="ti ti-search" />
            <h3>No courses found</h3>
            <p>Try adjusting your search criteria</p>
          </div>
        ) : null}

        <div className="pagination-container">
          <div className="pagination-info">
            <span>Showing {startItem} to {endItem} of {totalItems} courses</span>
            <Select className="page-size-select" value={pageSize} onChange={(event) => changePageSize(Number(event.target.value))}>
              {[10, 20, 50, 200].map((size) => (
                <option key={size} value={size}>Show {size}</option>
              ))}
            </Select>
          </div>
          <div className="pagination-controls">
            <button type="button" className="pagination-btn" onClick={() => setCurrentPage((page) => Math.max(1, page - 1))} disabled={currentPage === 1}>
              <Icon className="ti ti-angle-left" /> Previous
            </button>
            {pageNumbers.map((page) => (
              <button key={page} type="button" className={`pagination-btn ${page === currentPage ? 'active' : ''}`} onClick={() => setCurrentPage(page)}>
                {page}
              </button>
            ))}
            <button type="button" className="pagination-btn" onClick={() => setCurrentPage((page) => Math.min(totalPages, page + 1))} disabled={currentPage === totalPages || totalPages === 0}>
              Next <Icon className="ti ti-angle-right" />
            </button>
          </div>
        </div>
      </div>

      <div className={`legacy-modal-backdrop ${Boolean(selectedCourseForStudents) ? 'active' : ''}`} onClick={closeStudentsModal}>
        <div className="legacy-modal-dialog legacy-xl courses-students-dialog" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}>
          <div className="legacy-modal-header">
            <h3><Icon className="ti ti-user" /> Enrolled Students - {selectedCourseForStudents?.title}</h3>
            <button type="button" className="legacy-modal-close" onClick={closeStudentsModal}>
              <Icon className="ti ti-close" />
            </button>
          </div>
          <div className="legacy-modal-body">
            <div className="courses-modal-search">
              <div className="search-wrapper">
                <Icon className="ti ti-search" />
                <input
                  type="text"
                  className="search-input"
                  placeholder="Search students by name or email..."
                  value={studentSearchQuery}
                  onChange={(event) => {
                    setStudentSearchQuery(event.target.value);
                    setStudentsCurrentPage(1);
                  }}
                />
              </div>
            </div>

            {selectedCourseForStudents && paginatedStudentsList.length > 0 ? (
              <>
                <table className="students-table courses-modal-table">
                  <thead>
                    <tr>
                      <th onClick={() => changeStudentsSort('name')} className="sortable">
                        Student Name
                        <Icon className={`ti ${studentSortIcon('name')}`} />
                      </th>
                      <th onClick={() => changeStudentsSort('email')} className="sortable">
                        Email
                        <Icon className={`ti ${studentSortIcon('email')}`} />
                      </th>
                      <th>Phone</th>
                      <th onClick={() => changeStudentsSort('enrollmentDate')} className="sortable">
                        Enrollment Date
                        <Icon className={`ti ${studentSortIcon('enrollmentDate')}`} />
                      </th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paginatedStudentsList.map((student) => (
                      <tr key={`${selectedCourseForStudents.code}-${student.id}`} onClick={() => viewStudentProfile(student)} className="clickable-row">
                        <td>
                          <div className="course-student-name">{student.name}</div>
                          <div className="course-student-id">ID: {student.id}</div>
                        </td>
                        <td><div className="course-student-copy">{student.email || '—'}</div></td>
                        <td><div className="course-student-copy">{student.phone || '—'}</div></td>
                        <td><div className="course-student-copy">{formatDate(student.enrollmentDate)}</div></td>
                        <td>
                          <span className={`status-badge ${student.enrollmentStatusText === 'Active' ? 'status-active' : 'status-inactive'}`}>
                            {student.enrollmentStatusText || '—'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="pagination-container courses-modal-pagination">
                  <div className="pagination-info">
                    Showing {studentsStartItem} to {studentsEndItem} of {studentsTotalItems} students
                  </div>
                  <div className="pagination-controls">
                    <button type="button" className="pagination-btn" onClick={() => setStudentsCurrentPage((page) => Math.max(1, page - 1))} disabled={studentsCurrentPage === 1}>
                      <Icon className="ti ti-angle-left" /> Previous
                    </button>
                    {studentPageNumbers.map((page) => (
                      <button key={page} type="button" className={`pagination-btn ${page === studentsCurrentPage ? 'active' : ''}`} onClick={() => setStudentsCurrentPage(page)}>
                        {page}
                      </button>
                    ))}
                    <button type="button" className="pagination-btn" onClick={() => setStudentsCurrentPage((page) => Math.min(studentsTotalPages, page + 1))} disabled={studentsCurrentPage === studentsTotalPages}>
                      Next <Icon className="ti ti-angle-right" />
                    </button>
                  </div>
                </div>
              </>
            ) : null}

            {selectedCourseForStudents && studentsError ? (
              <div className="courses-students-empty" role="alert">
                <Icon className="ti ti-alert" />
                <h4>Could not load students</h4>
                <p>{studentsError}</p>
                <button type="button" className="legacy-btn legacy-btn-default" style={{ marginTop: 12 }} onClick={() => setStudentsReloadKey((key) => key + 1)}>
                  <Icon className="ti ti-reload" /> Retry
                </button>
              </div>
            ) : null}

            {selectedCourseForStudents && isStudentsLoading && paginatedStudentsList.length === 0 && !studentsError ? (
              <div className="courses-students-empty">
                <Icon className="ti ti-reload" />
                <h4>Loading students…</h4>
              </div>
            ) : null}

            {selectedCourseForStudents && !isStudentsLoading && !studentsError && studentsTotalItems === 0 && !studentSearchQuery ? (
              <div className="courses-students-empty">
                <Icon className="ti ti-user" />
                <h4>No Students Enrolled</h4>
                <p>This course doesn't have any enrolled students yet.</p>
              </div>
            ) : null}

            {selectedCourseForStudents && !isStudentsLoading && !studentsError && studentsTotalItems === 0 && studentSearchQuery ? (
              <div className="courses-students-empty">
                <Icon className="ti ti-search" />
                <h4>No Students Found</h4>
                <p>No students match your search criteria. Try adjusting your search.</p>
              </div>
            ) : null}
          </div>
        </div>
      </div>

      <div className={`legacy-modal-backdrop ${confirmModalOpen ? 'active' : ''}`} onClick={() => setConfirmModalOpen(false)}>
        <div className="legacy-modal-dialog legacy-confirm" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}>
          <div className="legacy-modal-header">
            <h3><Icon className="ti ti-alert" /> Confirm Action</h3>
            <button type="button" className="legacy-modal-close" onClick={() => setConfirmModalOpen(false)}>
              <Icon className="ti ti-close" />
            </button>
          </div>
          <div className="legacy-modal-body">
            <p className="legacy-confirm-copy">{confirmMessage}</p>
          </div>
          <div className="legacy-modal-footer">
            <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setConfirmModalOpen(false)}>Cancel</button>
            <button type="button" className="legacy-btn legacy-btn-success" onClick={confirmAction} disabled={isUpdatingStatus}>
              <Icon className="ti ti-check" /> {isUpdatingStatus ? 'Saving…' : 'Confirm'}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
