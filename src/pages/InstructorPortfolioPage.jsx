import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { apiError, apiErrorMessage, apiFieldErrors } from '../lib/api';
import {
  listInstructors,
  getInstructorProfile,
  getInstructorsMetadata,
  addInstructor,
  updateInstructor,
  deleteInstructor,
  getInstructorTeaching,
  staffPhotoProblem,
  STAFF_PHOTO_ACCEPT,
} from '../lib/peopleApi';
import { confirmDialog } from '../components/DialogHost';
import FilterDropdown from '../components/FilterDropdown';
import Avatar from '../components/Avatar';
import { Can, usePermission } from '../lib/userStore';
import { PERMS } from '../lib/permissions';
import useDebouncedValue from '../hooks/useDebouncedValue';
import Icon from '../components/Icon';
import Select from '../components/Select';
import PhoneField from '../components/PhoneField';
import { codeDigits, formatPhone, mobileProblem as mobileNumberProblem, phonePayload, telHref } from '../lib/phone';
import { instituteCountryCode } from '../lib/localisation';
import { InstructorBankDrawer } from '../components/PayoutPanels';
import { useToast } from '../lib/toast';

// 5400 → "1 h 30 min".
function durationLabel(seconds) {
  const minutes = Math.round((Number(seconds) || 0) / 60);
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

function dash(value) {
  return value === null || value === undefined || value === '' ? '—' : value;
}

function experienceLabel(years) {
  if (years === null || years === undefined || years === '') return '—';
  const count = Number(years);
  return Number.isFinite(count) ? `${count} ${count === 1 ? 'year' : 'years'}` : '—';
}

function getPageNumbers(currentPage, totalPages) {
  const pages = [];
  const maxVisible = 5;
  let start = Math.max(1, currentPage - 2);
  let end = Math.min(totalPages, start + maxVisible - 1);
  if (end - start < maxVisible - 1) start = Math.max(1, end - maxVisible + 1);
  for (let page = start; page <= end; page += 1) pages.push(page);
  return pages;
}

// An instructor_portfolio row as the API returns it, plus `active` for the UI.
function normalizeInstructor(instructor) {
  return {
    ...instructor,
    photo: instructor.photo || null,
    active: Number(instructor.status) === 1,
  };
}

// The same rules the API applies: a mobile number of the chosen country
// (lib/phone.js mobileProblem), and a valid email address.
function phoneProblem(countryCode, value) {
  return String(value || '').replace(/\D+/g, '') ? mobileNumberProblem(countryCode, value) : '';
}

export default function InstructorPortfolioPage() {
  const showToast = useToast();
  const { can } = usePermission();
  const [instructors, setInstructors] = useState([]);
  const [subjectList, setSubjectList] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const debouncedSearchQuery = useDebouncedValue(searchQuery);
  const [filterSubject, setFilterSubject] = useState('');
  // Active, inactive or every instructor.
  const [statusFilter, setStatusFilter] = useState('all');
  const [sortReverse, setSortReverse] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [totalInstructors, setTotalInstructors] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [isInstructorProfileLoading, setIsInstructorProfileLoading] = useState(false);
  const [activeKebabId, setActiveKebabId] = useState(null);
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [viewModalOpen, setViewModalOpen] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [currentInstructor, setCurrentInstructor] = useState(null);
  // A 422 on the mobile (or its code) from the last save, shown under the field until it is changed.
  const [mobileApiError, setMobileApiError] = useState('');
  const [selectedInstructor, setSelectedInstructor] = useState(null);
  // What the instructor in the profile modal teaches.
  const [teaching, setTeaching] = useState({ data: null, loading: false, error: '' });
  // Direct link / Spotlight result: /instructor-portfolio?id=<id>
  const [searchParams] = useSearchParams();
  const instructorIdFromUrl = searchParams.get('id');
  const autoOpenedIdRef = useRef(null);
  const [listLoadedOnce, setListLoadedOnce] = useState(false);
  // The instructor whose bank account (what payouts are paid into) is open in its drawer.
  const [bankFor, setBankFor] = useState(null);
  const kebabRef = useRef(null);
  const photoInputRef = useRef(null);

  const loadInstructors = useCallback(async (isCancelled = { current: false }) => {
    setIsLoading(true);
    setLoadError('');
    try {
      const result = await listInstructors({
        page: currentPage,
        size: pageSize,
        sortBy: 'name',
        order: sortReverse ? 'DESC' : 'ASC',
        searchKey: debouncedSearchQuery.trim(),
        filterBy: filterSubject,
        status: statusFilter === 'all' ? '' : statusFilter,
      });
      if (isCancelled.current) return;
      setInstructors(result.items.map(normalizeInstructor));
      setTotalInstructors(result.total);
      setTotalPages(result.totalPages);
    } catch (error) {
      if (isCancelled.current) return;
      const message = apiErrorMessage(error, 'Could not load instructors.');
      setInstructors([]);
      setTotalInstructors(0);
      setTotalPages(1);
      setLoadError(message);
      showToast('error', 'Could not load instructors', message);
    } finally {
      if (!isCancelled.current) { setIsLoading(false); setListLoadedOnce(true); }
    }
  }, [currentPage, pageSize, sortReverse, debouncedSearchQuery, filterSubject, statusFilter, showToast]);

  // The subject filter's options: the subjects active instructors teach.
  const loadSubjects = useCallback(async () => {
    try {
      const metadata = await getInstructorsMetadata();
      const subjects = Array.isArray(metadata?.subjects) ? metadata.subjects : [];
      setSubjectList(subjects.filter((subject) => typeof subject === 'string' && subject.trim() !== ''));
    } catch {
      // The list's own error state covers an unreachable API; the filter just stays empty.
      setSubjectList([]);
    }
  }, []);

  const fetchInstructorProfile = useCallback(async (isCancelled = { current: false }) => {
    if (!viewModalOpen || !selectedInstructor?.id) return;

    // A bare { id } (no name) came from a ?id deep link that is not on the loaded page.
    const isUnresolvedDeepLink = !selectedInstructor.name;
    setIsInstructorProfileLoading(true);
    try {
      const profile = await getInstructorProfile(selectedInstructor.id);
      if (isCancelled.current) return;
      if (!profile) throw new Error('Instructor not found');
      setSelectedInstructor(normalizeInstructor(profile));
    } catch (error) {
      if (isCancelled.current) return;
      const message = apiErrorMessage(error, 'Could not load the instructor profile.');
      if (isUnresolvedDeepLink) {
        showToast('error', 'Teacher Not Found', `Could not open instructor ${selectedInstructor.id}: ${message}`);
        setViewModalOpen(false);
      } else {
        showToast('error', 'Could not refresh profile', message);
      }
    } finally {
      if (!isCancelled.current) setIsInstructorProfileLoading(false);
    }
    // Keyed on the id only: the fetch replaces selectedInstructor with the full profile.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewModalOpen, selectedInstructor?.id, showToast]);

  useEffect(() => {
    const isCancelled = { current: false };
    loadInstructors(isCancelled);
    return () => { isCancelled.current = true; };
  }, [loadInstructors]);

  useEffect(() => { loadSubjects(); }, [loadSubjects]);

  useEffect(() => {
    const isCancelled = { current: false };
    fetchInstructorProfile(isCancelled);
    return () => { isCancelled.current = true; };
  }, [fetchInstructorProfile]);

  // The videos and chapters of the instructor whose profile is open.
  useEffect(() => {
    if (!viewModalOpen || !selectedInstructor?.id) {
      setTeaching({ data: null, loading: false, error: '' });
      return undefined;
    }
    let cancelled = false;
    setTeaching({ data: null, loading: true, error: '' });
    getInstructorTeaching(selectedInstructor.id)
      .then((data) => { if (!cancelled) setTeaching({ data, loading: false, error: '' }); })
      .catch((error) => { if (!cancelled) setTeaching({ data: null, loading: false, error: apiErrorMessage(error, 'Could not load what this instructor teaches.') }); });
    return () => { cancelled = true; };
  }, [viewModalOpen, selectedInstructor?.id]);

  useEffect(() => {
    const handleClick = (event) => {
      if (kebabRef.current && !kebabRef.current.contains(event.target)) setActiveKebabId(null);
    };
    document.addEventListener('click', handleClick);
    return () => document.removeEventListener('click', handleClick);
  }, []);

  const safeCurrentPage = Math.min(currentPage, totalPages);
  const paginatedInstructors = instructors;
  const pageNumbers = useMemo(() => getPageNumbers(safeCurrentPage, totalPages), [safeCurrentPage, totalPages]);

  useEffect(() => {
    if (!isLoading && !loadError && currentPage > totalPages) setCurrentPage(totalPages);
  }, [currentPage, totalPages, isLoading, loadError]);

  function closeEditModal() {
    if (isSaving) return;
    setCurrentInstructor((current) => {
      if (current?.photoPreview) URL.revokeObjectURL(current.photoPreview);
      return null;
    });
    setEditModalOpen(false);
  }

  function openCreateModal() {
    setEditMode(false);
    setCurrentInstructor({
      name: '',
      brief: '',
      photo: null,
      photoFile: null,
      photoPreview: null,
      expertSubject: '',
      qualifications: '',
      experienceYears: '',
      email: '',
      countryCode: instituteCountryCode(),
      mobile: '',
    });
    setMobileApiError('');
    setEditModalOpen(true);
  }

  function openEditModal(instructor) {
    setEditMode(true);
    const countryCode = codeDigits(instructor.countryCode) || instituteCountryCode();
    // `saved` is what the profile holds now: a value left as it is is not checked
    // again, so a profile saved before the rules can still have its other fields edited.
    setCurrentInstructor({ ...instructor, countryCode, photoFile: null, photoPreview: null, saved: { mobile: String(instructor.mobile || ''), countryCode, experienceYears: String(instructor.experienceYears ?? '') } });
    setMobileApiError('');
    setEditModalOpen(true);
    setActiveKebabId(null);
  }

  function choosePhoto(event) {
    const file = event.target.files?.[0] || null;
    event.target.value = '';
    if (!file) return;
    const problem = staffPhotoProblem(file);
    if (problem) {
      showToast('error', 'Photo not accepted', problem);
      return;
    }
    setCurrentInstructor((current) => {
      if (!current) return current;
      if (current.photoPreview) URL.revokeObjectURL(current.photoPreview);
      return { ...current, photoFile: file, photoPreview: URL.createObjectURL(file) };
    });
  }

  function clearChosenPhoto() {
    setCurrentInstructor((current) => {
      if (!current) return current;
      if (current.photoPreview) URL.revokeObjectURL(current.photoPreview);
      return { ...current, photoFile: null, photoPreview: null };
    });
  }

  // What the API requires: name, brief and expert subject, plus a mobile
  // number for a new instructor.
  const savedInstructor = editMode ? currentInstructor?.saved : null;
  const mobileUnchanged = Boolean(savedInstructor) && savedInstructor.mobile !== ''
    && String(currentInstructor?.mobile || '').trim() === savedInstructor.mobile.trim()
    && codeDigits(currentInstructor?.countryCode) === savedInstructor.countryCode;
  const mobileProblem = (mobileUnchanged ? '' : phoneProblem(currentInstructor?.countryCode, currentInstructor?.mobile)) || mobileApiError;
  const experienceValue = String(currentInstructor?.experienceYears ?? '').trim();
  const experienceProblem = experienceValue !== '' && !(savedInstructor && experienceValue === savedInstructor.experienceYears)
    && (!/^\d{1,2}$/.test(experienceValue) || Number(experienceValue) > 60)
    ? 'Enter a whole number from 0 to 60.' : '';
  const emailProblem = currentInstructor?.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(currentInstructor.email) ? 'Enter a valid email address.' : '';
  const canSubmitInstructor = Boolean(
    currentInstructor?.name && currentInstructor?.brief && currentInstructor?.expertSubject
    && (editMode || currentInstructor?.mobile)
    && !mobileProblem && !emailProblem && !experienceProblem,
  );

  async function saveInstructor() {
    if (isSaving) return;
    if (!canSubmitInstructor) {
      showToast('info', 'Notification', mobileProblem || emailProblem || experienceProblem ? 'Please correct the highlighted fields.' : 'Please fill in all required fields');
      return;
    }

    const fields = {
      name: currentInstructor.name,
      brief: currentInstructor.brief,
      expertSubject: currentInstructor.expertSubject,
      qualifications: currentInstructor.qualifications || '',
    };
    if (currentInstructor.experienceYears !== '' && currentInstructor.experienceYears !== null && currentInstructor.experienceYears !== undefined) {
      fields.experienceYears = currentInstructor.experienceYears;
    }
    if (currentInstructor.email) fields.email = currentInstructor.email;
    if (mobileUnchanged) Object.assign(fields, { mobile: savedInstructor.mobile, countryCode: `+${savedInstructor.countryCode}` });
    else if (String(currentInstructor.mobile || '').trim()) Object.assign(fields, phonePayload(currentInstructor.countryCode, currentInstructor.mobile));

    setIsSaving(true);
    try {
      if (editMode && currentInstructor.id) {
        await updateInstructor(currentInstructor.id, fields, currentInstructor.photoFile);
      } else {
        try {
          await addInstructor(fields, currentInstructor.photoFile);
        } catch (error) {
          // A portfolio with this name and mobile (or email) already exists but is
          // not active: the admin decides whether this is another person.
          if (apiError(error).code !== 'possible_duplicate') throw error;
          const goAhead = await confirmDialog({
            title: 'This instructor may already exist',
            message: `${apiErrorMessage(error, 'A similar instructor portfolio already exists.')} You can also filter the list by "Inactive instructors" to find the existing portfolio.`,
            confirmLabel: 'Create Anyway',
          });
          if (!goAhead) return;
          await addInstructor({ ...fields, confirmDuplicate: 1 }, currentInstructor.photoFile);
        }
      }
      showToast('success', editMode ? 'Instructor Updated' : 'Instructor Created', `${currentInstructor.name} ${editMode ? 'updated' : 'created'} successfully.`);
      if (currentInstructor.photoPreview) URL.revokeObjectURL(currentInstructor.photoPreview);
      setEditModalOpen(false);
      setCurrentInstructor(null);
      loadInstructors();
      loadSubjects();
    } catch (error) {
      const fieldErrors = apiFieldErrors(error) || {};
      setMobileApiError(fieldErrors.mobile || fieldErrors.countryCode || '');
      showToast('error', 'Error', apiErrorMessage(error, 'Could not save the instructor profile.'));
    } finally {
      setIsSaving(false);
    }
  }

  function viewInstructor(instructor) {
    setSelectedInstructor(instructor);
    setViewModalOpen(true);
    setActiveKebabId(null);
  }

  async function removeInstructor(instructor) {
    setActiveKebabId(null);
    const confirmed = await confirmDialog({
      title: 'Delete instructor',
      message: `${instructor.name} will be removed from the instructor directory, and will no longer show as the teacher of the chapters assigned to them.`,
      confirmLabel: 'Delete Instructor',
      danger: true,
    });
    if (!confirmed) return;
    try {
      await deleteInstructor(instructor.id);
      showToast('success', 'Instructor deleted', `${instructor.name} was removed.`);
      loadInstructors();
      loadSubjects();
    } catch (error) {
      showToast('error', 'Could not delete the instructor', apiErrorMessage(error, 'The instructor could not be deleted.'));
    }
  }

  // Open the profile modal when ?id is present (once per id, after the list
  // has loaded so the row can prime the modal before the profile fetch).
  useEffect(() => {
    if (!instructorIdFromUrl) {
      autoOpenedIdRef.current = null;
      return;
    }
    if (autoOpenedIdRef.current === instructorIdFromUrl) return;
    const found = instructors.find((i) => String(i.id) === String(instructorIdFromUrl));
    if (!found && (isLoading || !listLoadedOnce)) return;
    autoOpenedIdRef.current = instructorIdFromUrl;
    setSelectedInstructor(found || { id: instructorIdFromUrl });
    setViewModalOpen(true);
  }, [instructorIdFromUrl, instructors, isLoading, listLoadedOnce]);

  function editFromView() {
    if (!selectedInstructor) return;
    setViewModalOpen(false);
    openEditModal(selectedInstructor);
  }

  const startIndex = totalInstructors === 0 ? 0 : (safeCurrentPage - 1) * pageSize + 1;
  const endIndex = Math.min(safeCurrentPage * pageSize, totalInstructors);

  return (
    <section className="instructor-portfolio-page data-table-page">

      {bankFor ? (
        <InstructorBankDrawer
          key={bankFor.id}
          instructor={bankFor}
          canEdit={can(PERMS.INSTRUCTORS_EDIT)}
          onClose={() => setBankFor(null)}
          showToast={showToast}
        />
      ) : null}

      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="fa fa-male" /></span>
          <div>
            <h2>Instructors</h2>
            <p>Manage instructor portfolios and subject ownership.</p>
          </div>
        </div>
        <Can permission={PERMS.INSTRUCTORS_EDIT}>
          <button type="button" className="create-instructor-button" onClick={openCreateModal}>
            <Icon className="ti ti-plus" /> New Portfolio
          </button>
        </Can>
      </div>

      <div className="filter-bar">
        <div className="search-wrapper">
          <Icon className={`ti ${searchQuery ? 'ti-close' : 'ti-search'}`} onClick={() => { setSearchQuery(''); setCurrentPage(1); }} />
          <input aria-label="Search by name, email, or mobile"
            type="text"
            className="search-input"
            placeholder="Search by name, email, or mobile..."
            value={searchQuery}
            onChange={(event) => {
              setSearchQuery(event.target.value);
              setCurrentPage(1);
            }}
          />
        </div>
        <FilterDropdown
          label="All Subjects"
          value={filterSubject}
          options={[
            { value: '', label: 'All Subjects' },
            ...subjectList.map((subject) => ({ value: subject, label: subject })),
          ]}
          onChange={(value) => { setFilterSubject(value); setCurrentPage(1); }}
        />
        <Select aria-label="Instructor status" value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setCurrentPage(1); }}>
          <option value="all">All instructors</option>
          <option value="active">Active instructors</option>
          <option value="inactive">Inactive instructors</option>
        </Select>
      </div>

      {(paginatedInstructors.length > 0 || isLoading) && (
        <div className="students-table-container">
          <table className="students-table">
            <thead>
              <tr>
                <th className="sortable active" onClick={() => { setSortReverse((value) => !value); setCurrentPage(1); }}>
                  Instructor
                  <Icon className={`sort-icon ti ${sortReverse ? 'ti-arrow-down' : 'ti-arrow-up'}`} />
                </th>
                <th>Brief</th>
                <th>Expert Subject</th>
                <th>Qualifications</th>
                <th>Experience</th>
                <th className="actions-column" />
              </tr>
            </thead>
            {isLoading ? (
              <tbody>
                {Array.from({ length: pageSize }, (_, index) => (
                  <tr key={`instructor-skeleton-${index}`}>
                    <td>
                      <div className="instructor-skeleton-profile">
                        <div className="instructor-skeleton avatar" />
                        <div className="instructor-skeleton medium" />
                      </div>
                    </td>
                    <td><div className="instructor-skeleton long" /></td>
                    <td><div className="instructor-skeleton short" /></td>
                    <td><div className="instructor-skeleton medium" /></td>
                    <td><div className="instructor-skeleton short" /></td>
                    <td />
                  </tr>
                ))}
              </tbody>
            ) : (
              <tbody ref={kebabRef}>
                {paginatedInstructors.map((instructor) => (
                  <tr key={instructor.id}>
                    <td>
                      <div className="profile-cell">
                        <Avatar
                          src={instructor.photo}
                          name={instructor.name}
                          className="avatar"
                          placeholderClassName="avatar-placeholder"
                        />
                        <div>
                          <button
                            type="button"
                            className="profile-name name-link"
                            title="View profile"
                            onClick={(e) => { e.stopPropagation(); viewInstructor(instructor); }}
                          >
                            {instructor.name}
                          </button>
                          {!instructor.active ? <span className="mentor-inactive-tag" title="This instructor is inactive">Inactive</span> : null}
                        </div>
                      </div>
                    </td>
                    <td><div className="instructor-brief">{dash(instructor.brief)}</div></td>
                    <td>{instructor.expertSubject ? <span className="subject-badge">{instructor.expertSubject}</span> : '—'}</td>
                    <td><div className="qualifications-list">{dash(instructor.qualifications)}</div></td>
                    <td><span className="experience-badge">{experienceLabel(instructor.experienceYears)}</span></td>
                    <td className="instructor-actions-cell" onClick={(event) => event.stopPropagation()}>
                      <div className="kebab-menu-container">
                        <button aria-label="Row actions" aria-haspopup="menu" type="button" className="kebab-button" onClick={(event) => { event.stopPropagation(); setActiveKebabId((current) => (current === instructor.id ? null : instructor.id)); }}>
                          <Icon className="ti ti-more-alt" />
                        </button>
                        <div className={`kebab-dropdown ${activeKebabId === instructor.id ? 'active' : ''}`}>
                          <button type="button" className="kebab-dropdown-item" onClick={() => viewInstructor(instructor)}>
                            <Icon className="ti ti-user" />
                            <span>View Profile</span>
                          </button>
                          <button type="button" className="kebab-dropdown-item" onClick={() => { setActiveKebabId(null); setBankFor({ id: instructor.id, name: instructor.name }); }}>
                            <Icon className="ti ti-wallet" /> Bank Account
                          </button>
                          {can(PERMS.INSTRUCTORS_EDIT) && (
                            <button type="button" className="kebab-dropdown-item edit-action" onClick={() => openEditModal(instructor)}>
                              <Icon className="ti ti-pencil" />
                              <span>Edit Instructor</span>
                            </button>
                          )}
                          {can(PERMS.INSTRUCTORS_DELETE) && (
                            <button type="button" className="kebab-dropdown-item delete-action" onClick={() => removeInstructor(instructor)}>
                              <Icon className="ti ti-trash" />
                              <span>Delete Instructor</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            )}
          </table>

          <div className="pagination-container">
            <div className="pagination-info">
              <span>Showing {startIndex} to {endIndex} of {totalInstructors} instructors</span>
              <Select
                className="page-size-select"
                value={pageSize}
                onChange={(event) => {
                  setPageSize(Number(event.target.value));
                  setCurrentPage(1);
                }}
              >
                {[10, 20, 50, 100].map((size) => (
                  <option key={size} value={size}>Show {size}</option>
                ))}
              </Select>
            </div>
            <div className="pagination-controls">
              <button type="button" className="pagination-btn" onClick={() => setCurrentPage((page) => Math.max(1, page - 1))} disabled={safeCurrentPage === 1}>
                <Icon className="ti ti-angle-left" /> Previous
              </button>
              {pageNumbers.map((page) => (
                <button key={page} type="button" className={`pagination-btn ${page === safeCurrentPage ? 'active' : ''}`} onClick={() => setCurrentPage(page)}>
                  {page}
                </button>
              ))}
              <button type="button" className="pagination-btn" onClick={() => setCurrentPage((page) => Math.min(totalPages, page + 1))} disabled={safeCurrentPage === totalPages}>
                Next <Icon className="ti ti-angle-right" />
              </button>
            </div>
          </div>
        </div>
      )}

      {!isLoading && loadError ? (
        <div className="students-table-container">
          <div className="empty-state">
            <Icon className="ti ti-alert" />
            <h4>Unable to load instructors</h4>
            <p>{loadError}</p>
            <button type="button" className="btn btn-primary" style={{ marginTop: 12 }} onClick={() => loadInstructors()}>
              <Icon className="ti ti-reload" /> Retry
            </button>
          </div>
        </div>
      ) : null}

      {!isLoading && !loadError && totalInstructors === 0 ? (
        <div className="students-table-container">
          <div className="empty-state">
            <h4>No Portfolios Found</h4>
            <p>{searchQuery || filterSubject || statusFilter !== 'all' ? 'No Portfolios match your search criteria.' : 'No Portfolios added yet'}</p>
          </div>
        </div>
      ) : null}

      <div className={`legacy-modal-backdrop ${editModalOpen ? 'active' : ''}`} role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeEditModal(); }}>
        <div className="legacy-modal-dialog legacy-large" role="dialog" aria-modal="true">
          <div className="legacy-modal-header">
            <h3>{editMode ? 'Edit Instructor' : 'Add New Instructor'}</h3>
            <button type="button" className="legacy-modal-close" onClick={() => closeEditModal()}>
              <Icon className="ti ti-close" />
            </button>
          </div>
          <form className="batch-modal-form form-modal" onSubmit={(event) => { event.preventDefault(); saveInstructor(); }}>
          <div className="legacy-modal-body">
            <div className="asset-form-section">
              <div className="asset-form-section-title"><Icon className="ti ti-info-circle" /> Basic Information</div>
              <div className="asset-form-grid basic-grid">
                <label className="field-cell full-span">
                  <div className="float-field">
                    <input type="text" className="float-control" placeholder=" " value={currentInstructor?.name || ''} onChange={(event) => setCurrentInstructor((current) => ({ ...current, name: event.target.value }))} />
                    <span className="float-label">Instructor Name <span className="req">*</span></span>
                  </div>
                </label>
                <label className="field-cell full-span">
                  <div className="float-field float-textarea">
                    <textarea className="float-control" placeholder=" " value={currentInstructor?.brief || ''} onChange={(event) => setCurrentInstructor((current) => ({ ...current, brief: event.target.value }))} />
                    <span className="float-label">Brief Description <span className="req">*</span></span>
                  </div>
                </label>
                <div className="field-cell full-span">
                  <div className="field-static-label">Profile Photo <span className="field-hint-inline">(Optional)</span></div>
                  <div className="mentor-photo-upload">
                    {currentInstructor?.photo || currentInstructor?.photoPreview ? (
                      <img src={currentInstructor.photoPreview || currentInstructor.photo} alt="Preview" className="mentor-photo-preview" />
                    ) : (
                      <div className="mentor-photo-placeholder"><Icon className="ti ti-camera" /></div>
                    )}
                    <div className="mentor-photo-meta">
                      <input ref={photoInputRef} type="file" accept={STAFF_PHOTO_ACCEPT} style={{ display: 'none' }} onChange={choosePhoto} />
                      <div style={{ display: 'flex', gap: 8, marginBottom: 6 }}>
                        <button type="button" className="legacy-btn legacy-btn-default" onClick={() => photoInputRef.current?.click()}>
                          <Icon className="ti ti-upload" /> {currentInstructor?.photo || currentInstructor?.photoFile ? 'Change Photo' : 'Choose Photo'}
                        </button>
                        {currentInstructor?.photoFile ? (
                          <button type="button" className="legacy-btn legacy-btn-default" onClick={clearChosenPhoto}>Clear</button>
                        ) : null}
                      </div>
                      <span className="file-name"><Icon className="ti ti-info-alt" /> {currentInstructor?.photoFile ? currentInstructor.photoFile.name : 'JPG, PNG, WEBP (Max 5MB)'}</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="asset-form-section">
              <div className="asset-form-section-title"><Icon className="ti ti-school" /> Professional Details</div>
              <div className="asset-form-grid">
                <label className="field-cell">
                  <div className="float-field">
                    <input type="text" className="float-control" placeholder=" " value={currentInstructor?.expertSubject || ''} onChange={(event) => setCurrentInstructor((current) => ({ ...current, expertSubject: event.target.value }))} />
                    <span className="float-label">Expert Subject <span className="req">*</span></span>
                  </div>
                </label>
                <label className="field-cell">
                  <div className="float-field">
                    <input type="number" min="0" max="60" className="float-control" placeholder=" " value={currentInstructor?.experienceYears ?? ''} onChange={(event) => setCurrentInstructor((current) => ({ ...current, experienceYears: event.target.value }))} />
                    <span className="float-label">Years of Experience</span>
                  </div>
                  {experienceProblem ? <span className="field-error">{experienceProblem}</span> : null}
                </label>
                <label className="field-cell full-span">
                  <div className="float-field float-textarea">
                    <textarea className="float-control" placeholder=" " value={currentInstructor?.qualifications || ''} onChange={(event) => setCurrentInstructor((current) => ({ ...current, qualifications: event.target.value }))} />
                    <span className="float-label">Qualifications</span>
                  </div>
                </label>
              </div>
            </div>

            <div className="asset-form-section">
              <div className="asset-form-section-title"><Icon className="ti ti-address-book" /> Contact Information</div>
              <div className="asset-form-grid">
                <label className="field-cell">
                  <div className="float-field">
                    <input type="email" className="float-control" placeholder=" " value={currentInstructor?.email || ''} onChange={(event) => setCurrentInstructor((current) => ({ ...current, email: event.target.value }))} />
                    <span className="float-label">Email</span>
                  </div>
                  {emailProblem ? <span className="field-error">{emailProblem}</span> : null}
                </label>
                <div className="field-cell">
                  <span className="static-field-label" id="instructor-mobile-label">Phone{editMode ? null : <> <span className="req">*</span></>}</span>
                  <PhoneField
                    ariaLabelledBy="instructor-mobile-label"
                    countryCode={currentInstructor?.countryCode}
                    number={currentInstructor?.mobile || ''}
                    invalid={Boolean(mobileProblem)}
                    onChange={({ countryCode, number }) => {
                      setMobileApiError('');
                      setCurrentInstructor((current) => ({ ...current, countryCode, mobile: number }));
                    }}
                  />
                  {mobileProblem ? <span className="field-error">{mobileProblem}</span> : null}
                </div>
              </div>
            </div>
          </div>
          <div className="legacy-modal-footer">
            <button type="button" className="legacy-btn legacy-btn-default" onClick={() => closeEditModal()}>Cancel</button>
            <button
              type="submit"
              className="legacy-btn legacy-btn-success"
              disabled={!canSubmitInstructor || isSaving}
            >
              {isSaving ? 'Saving...' : editMode ? 'Update Instructor' : 'Create Instructor'}
            </button>
          </div>
          </form>
        </div>
      </div>

      <div className={`legacy-modal-backdrop ${viewModalOpen ? 'active' : ''}`} onClick={() => setViewModalOpen(false)}>
        <div className="legacy-modal-dialog legacy-large" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}>
          <div className="legacy-modal-header">
            <h3><Icon className="ti ti-user" /> Instructor Profile</h3>
            <button type="button" className="legacy-modal-close" onClick={() => setViewModalOpen(false)}>
              <Icon className="ti ti-close" />
            </button>
          </div>
          <div className={`instructor-view-body ${isInstructorProfileLoading ? 'is-loading' : ''}`}>
            {isInstructorProfileLoading && (
              <div className="mentor-view-loading">
                <Icon className="ti ti-reload rotate" /> Loading detailed profile...
              </div>
            )}
            {selectedInstructor ? (
              <>
                <div className="mentor-profile-hero">
                  <div className="mentor-profile-avatar-shell">
                    <Avatar
                      src={selectedInstructor.photo}
                      name={selectedInstructor.name}
                      className="mentor-profile-avatar"
                      placeholderClassName="mentor-profile-avatar placeholder"
                    />
                    {selectedInstructor.active ? <div className="mentor-profile-active-dot" /> : null}
                  </div>
                  <div className="mentor-profile-copy">
                    <h2>{selectedInstructor.name}</h2>
                    <p>{selectedInstructor.brief}</p>
                  </div>
                </div>
                <div className="mentor-profile-grid">
                  <div className="profile-info-card">
                    <div className="profile-info-icon blue"><Icon className="ti ti-bookmark" /></div>
                    <div><div className="profile-info-label">Expert Subject</div><div className="profile-info-value">{dash(selectedInstructor.expertSubject)}</div></div>
                  </div>
                  <div className="profile-info-card">
                    <div className="profile-info-icon amber"><Icon className="ti ti-briefcase" /></div>
                    <div><div className="profile-info-label">Experience</div><div className="profile-info-value">{experienceLabel(selectedInstructor.experienceYears)}</div></div>
                  </div>
                  {selectedInstructor.qualifications ? (
                    <div className="profile-info-card wide">
                      <div className="profile-info-icon amber"><Icon className="ti ti-medal" /></div>
                      <div><div className="profile-info-label">Qualifications</div><div className="profile-info-value multiline">{selectedInstructor.qualifications}</div></div>
                    </div>
                  ) : null}
                  {selectedInstructor.email ? (
                    <div className="profile-info-card">
                      <div className="profile-info-icon indigo"><Icon className="ti ti-email" /></div>
                      <div><div className="profile-info-label">Email Address</div><div className="profile-info-value truncatable">{selectedInstructor.email}</div></div>
                    </div>
                  ) : null}
                  {selectedInstructor.mobile ? (
                    <div className="profile-info-card">
                      <div className="profile-info-icon green"><Icon className="ti ti-mobile" /></div>
                      <div><div className="profile-info-label">Mobile Number</div><div className="profile-info-value"><a href={telHref(selectedInstructor)}>{formatPhone(selectedInstructor)}</a></div></div>
                    </div>
                  ) : null}
                  <div className="profile-info-card wide">
                    <div className="profile-info-icon blue"><Icon className="ti ti-video-camera" /></div>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div className="profile-info-label">Teaching</div>
                      {teaching.loading ? (
                        <div className="profile-info-value">Loading…</div>
                      ) : teaching.error ? (
                        <div className="profile-info-value multiline">{teaching.error}</div>
                      ) : teaching.data ? (
                        <>
                          <div className="profile-info-value">
                            {teaching.data.videos.count} {teaching.data.videos.count === 1 ? 'video' : 'videos'} in the library
                            {teaching.data.videos.count > 0 ? ` (${durationLabel(teaching.data.videos.durationInSeconds)})` : ''}
                            {' · '}
                            {teaching.data.chapters.length} {teaching.data.chapters.length === 1 ? 'chapter' : 'chapters'} assigned
                          </div>
                          {teaching.data.chapters.length > 0 ? (
                            <ul style={{ margin: '8px 0 0', paddingLeft: 18, maxHeight: 180, overflowY: 'auto', fontSize: 13, color: '#334155' }}>
                              {teaching.data.chapters.map((chapter) => (
                                <li key={`${chapter.bundleId}-${chapter.segment}-${chapter.moduleId}-${chapter.chapterId}`}>
                                  {chapter.chapterTitle || `Chapter ${chapter.chapterId}`}
                                  <span style={{ color: '#868e96' }}> — {[chapter.moduleName, chapter.bundleTitle].filter(Boolean).join(', ')}</span>
                                </li>
                              ))}
                            </ul>
                          ) : null}
                        </>
                      ) : null}
                    </div>
                  </div>
                </div>
              </>
            ) : null}
          </div>
          <div className="legacy-modal-footer">
            {can(PERMS.INSTRUCTORS_EDIT) && selectedInstructor?.name ? (
              <button type="button" className="legacy-btn legacy-btn-success" onClick={editFromView}>
                <Icon className="ti ti-pencil" /> Edit Instructor
              </button>
            ) : null}
            <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setViewModalOpen(false)}>
              <Icon className="ti ti-close" /> Close
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
