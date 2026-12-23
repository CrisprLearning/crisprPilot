import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { apiError, apiErrorMessage, apiFieldErrors } from '../lib/api';
import {
  listMentors,
  getMentorProfile,
  addMentor,
  updateMentor,
  deleteMentor,
  listMentorMappedCandidates,
  mapMentorCandidates,
  unmapMentorCandidate,
  searchCandidates,
  staffPhotoProblem,
  STAFF_PHOTO_ACCEPT,
} from '../lib/peopleApi';
import { confirmDialog } from '../components/DialogHost';
import Avatar from '../components/Avatar';
import { Can, usePermission } from '../lib/userStore';
import { PERMS } from '../lib/permissions';
import useDebouncedValue from '../hooks/useDebouncedValue';
import Icon from '../components/Icon';
import Select from '../components/Select';
import PhoneField from '../components/PhoneField';
import { codeDigits, formatPhone, mobileProblem as mobileNumberProblem, phonePayload, telHref } from '../lib/phone';
import { instituteCountryCode } from '../lib/localisation';
import { useToast } from '../lib/toast';

function dash(value) {
  return value === null || value === undefined || value === '' ? '—' : value;
}

function getPageNumbers(currentPage, totalPages) {
  const pages = [];
  const maxPagesToShow = 5;
  let startPage = Math.max(1, currentPage - 2);
  let endPage = Math.min(totalPages, startPage + maxPagesToShow - 1);
  if (endPage - startPage < maxPagesToShow - 1) startPage = Math.max(1, endPage - maxPagesToShow + 1);
  for (let page = startPage; page <= endPage; page += 1) pages.push(page);
  return pages;
}

// A mentor_profile row as the API returns it, plus `active` for the UI.
function normalizeMentor(mentor) {
  return {
    ...mentor,
    photo: mentor.photo || null,
    active: Number(mentor.status) === 1,
  };
}

// The same rules the API applies: a mobile number of the chosen country
// (lib/phone.js mobileProblem), and a graduation year from 1950 to this year.
function phoneProblem(countryCode, value) {
  return String(value || '').replace(/\D+/g, '') ? mobileNumberProblem(countryCode, value) : '';
}

export default function MentorProfilesPage() {
  const showToast = useToast();
  const { can } = usePermission();
  const [searchParams, setSearchParams] = useSearchParams();
  const mentorIdFromUrl = searchParams.get('id');
  const autoOpenedIdRef = useRef(null);
  const [mentors, setMentors] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const debouncedSearchQuery = useDebouncedValue(searchQuery);
  // Inactive mentors are left out unless asked for.
  const [statusFilter, setStatusFilter] = useState('active');
  const [sortReverse, setSortReverse] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [totalMentors, setTotalMentors] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [listLoadedOnce, setListLoadedOnce] = useState(false);
  const [activeKebabId, setActiveKebabId] = useState(null);
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [viewModalOpen, setViewModalOpen] = useState(false);
  const [studentsModalOpen, setStudentsModalOpen] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [currentMentor, setCurrentMentor] = useState(null);
  // A 422 on the mobile (or its code) from the last save, shown under the field until it is changed.
  const [mobileApiError, setMobileApiError] = useState('');
  const [selectedMentor, setSelectedMentor] = useState(null);
  const [selectedMentorForStudents, setSelectedMentorForStudents] = useState(null);
  const [studentsSearchKey, setStudentsSearchKey] = useState('');
  const debouncedStudentsSearchKey = useDebouncedValue(studentsSearchKey);
  const [studentsCurrentPage, setStudentsCurrentPage] = useState(1);
  // Managing mentees: the students modal with add and remove controls.
  const [manageMentees, setManageMentees] = useState(false);
  const [addStudentQuery, setAddStudentQuery] = useState('');
  const debouncedAddStudentQuery = useDebouncedValue(addStudentQuery);
  const [addStudentResults, setAddStudentResults] = useState({ items: [], loading: false, error: '' });
  const [menteeBusyId, setMenteeBusyId] = useState(null);
  const [studentsPageSize] = useState(5);
  const [mappedStudents, setMappedStudents] = useState([]);
  const [mappedStudentsTotal, setMappedStudentsTotal] = useState(0);
  const [mappedStudentsPages, setMappedStudentsPages] = useState(1);
  const [isMappedStudentsLoading, setIsMappedStudentsLoading] = useState(false);
  const [mappedStudentsError, setMappedStudentsError] = useState('');
  const [isMentorProfileLoading, setIsMentorProfileLoading] = useState(false);
  const kebabRef = useRef(null);
  const photoInputRef = useRef(null);

  // Close the profile modal and drop the ?id from the URL (and tab title).
  const closeViewModal = useCallback(() => {
    setViewModalOpen(false);
    setSearchParams((sp) => {
      if (!sp.get('id')) return sp;
      const next = new URLSearchParams(sp);
      next.delete('id');
      return next;
    }, { replace: true });
  }, [setSearchParams]);

  const loadMentors = useCallback(async (isCancelled = { current: false }) => {
    setIsLoading(true);
    setLoadError('');
    try {
      const result = await listMentors({
        page: currentPage,
        size: pageSize,
        sortBy: 'name',
        order: sortReverse ? 'DESC' : 'ASC',
        searchKey: debouncedSearchQuery.trim(),
        status: statusFilter === 'all' ? '' : statusFilter,
      });
      if (isCancelled.current) return;
      setMentors(result.items.map(normalizeMentor));
      setTotalMentors(result.total);
      setTotalPages(result.totalPages);
    } catch (error) {
      if (isCancelled.current) return;
      const message = apiErrorMessage(error, 'Could not load mentors.');
      setMentors([]);
      setTotalMentors(0);
      setTotalPages(1);
      setLoadError(message);
      showToast('error', 'Could not load mentors', message);
    } finally {
      if (!isCancelled.current) { setIsLoading(false); setListLoadedOnce(true); }
    }
  }, [currentPage, pageSize, sortReverse, debouncedSearchQuery, statusFilter, showToast]);

  const loadMappedStudents = useCallback(async (isCancelled = { current: false }) => {
    if (!studentsModalOpen || !selectedMentorForStudents?.id) {
      setMappedStudents([]);
      setMappedStudentsTotal(0);
      setMappedStudentsPages(1);
      setMappedStudentsError('');
      return;
    }

    setIsMappedStudentsLoading(true);
    setMappedStudentsError('');
    try {
      const result = await listMentorMappedCandidates(selectedMentorForStudents.id, {
        page: studentsCurrentPage,
        size: studentsPageSize,
        searchKey: debouncedStudentsSearchKey.trim(),
      });
      if (isCancelled.current) return;
      setMappedStudents(result.items);
      setMappedStudentsTotal(result.total);
      setMappedStudentsPages(result.totalPages);
    } catch (error) {
      if (isCancelled.current) return;
      const message = apiErrorMessage(error, 'Could not load the mapped students.');
      setMappedStudents([]);
      setMappedStudentsTotal(0);
      setMappedStudentsPages(1);
      setMappedStudentsError(message);
      showToast('error', 'Could not load students', message);
    } finally {
      if (!isCancelled.current) setIsMappedStudentsLoading(false);
    }
  }, [studentsModalOpen, selectedMentorForStudents?.id, debouncedStudentsSearchKey, studentsCurrentPage, studentsPageSize, showToast]);

  useEffect(() => {
    const isCancelled = { current: false };
    loadMentors(isCancelled);
    return () => { isCancelled.current = true; };
  }, [loadMentors]);

  useEffect(() => {
    const isCancelled = { current: false };
    loadMappedStudents(isCancelled);
    return () => { isCancelled.current = true; };
  }, [loadMappedStudents]);

  // Students to add, searched by name, email or mobile (two characters or more).
  useEffect(() => {
    const query = debouncedAddStudentQuery.trim();
    if (!studentsModalOpen || !manageMentees || query.length < 2) {
      setAddStudentResults({ items: [], loading: false, error: '' });
      return undefined;
    }
    let cancelled = false;
    setAddStudentResults((current) => ({ ...current, loading: true, error: '' }));
    searchCandidates({ searchKey: query, size: 8 })
      .then((result) => { if (!cancelled) setAddStudentResults({ items: result.items, loading: false, error: '' }); })
      .catch((error) => { if (!cancelled) setAddStudentResults({ items: [], loading: false, error: apiErrorMessage(error, 'Could not search students.') }); });
    return () => { cancelled = true; };
  }, [debouncedAddStudentQuery, studentsModalOpen, manageMentees]);

  useEffect(() => {
    const handleClick = (event) => {
      if (kebabRef.current && !kebabRef.current.contains(event.target)) setActiveKebabId(null);
    };
    document.addEventListener('click', handleClick);
    return () => document.removeEventListener('click', handleClick);
  }, []);

  const safeCurrentPage = Math.min(currentPage, totalPages);
  const paginatedMentors = mentors; // one server page
  const pageNumbers = useMemo(() => getPageNumbers(safeCurrentPage, totalPages), [safeCurrentPage, totalPages]);

  useEffect(() => {
    if (!isLoading && !loadError && currentPage > totalPages) setCurrentPage(totalPages);
  }, [currentPage, totalPages, isLoading, loadError]);

  useEffect(() => {
    if (!viewModalOpen || !selectedMentor?.id) return undefined;

    // A bare { id } (no name) means the modal was opened from a ?id deep link and
    // the mentor wasn't in the loaded list — it must resolve from the API, or we
    // close the modal and fall back to the listing.
    const isUnresolvedDeepLink = !selectedMentor.name;
    let isCancelled = false;

    async function fetchMentorProfile() {
      setIsMentorProfileLoading(true);
      try {
        const profile = await getMentorProfile(selectedMentor.id);
        if (isCancelled) return;
        if (profile) {
          setSelectedMentor(normalizeMentor(profile));
          return;
        }
        throw new Error('Mentor not found');
      } catch (error) {
        if (isCancelled) return;
        const message = apiErrorMessage(error, 'Could not load the mentor profile.');
        if (isUnresolvedDeepLink) {
          showToast('error', 'Mentor Not Found', `Could not open mentor ${selectedMentor.id}: ${message}`);
          closeViewModal();
        } else {
          showToast('error', 'Could not refresh profile', message);
        }
      } finally {
        if (!isCancelled) setIsMentorProfileLoading(false);
      }
    }

    fetchMentorProfile();
    return () => { isCancelled = true; };
    // Keyed on the id only: the fetch replaces selectedMentor with the full profile.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewModalOpen, selectedMentor?.id, closeViewModal, showToast]);

  const safeStudentsPage = Math.min(studentsCurrentPage, mappedStudentsPages);
  const paginatedStudents = mappedStudents;
  const studentsTotalCount = mappedStudentsTotal;
  const studentsTotalPages = mappedStudentsPages;
  const studentPageNumbers = useMemo(() => getPageNumbers(safeStudentsPage, studentsTotalPages), [safeStudentsPage, studentsTotalPages]);

  function toggleKebab(mentorId, event) {
    event.stopPropagation();
    setActiveKebabId((current) => (current === mentorId ? null : mentorId));
  }

  function closeEditModal() {
    if (isSaving) return;
    setCurrentMentor((current) => {
      if (current?.photoPreview) URL.revokeObjectURL(current.photoPreview);
      return null;
    });
    setEditModalOpen(false);
  }

  function openCreateModal() {
    setEditMode(false);
    setCurrentMentor({
      name: '',
      brief: '',
      photo: null,
      photoFile: null,
      photoPreview: null,
      specialisation: '',
      almaMater: '',
      graduationYear: '',
      email: '',
      countryCode: instituteCountryCode(),
      mobile: '',
    });
    setMobileApiError('');
    setEditModalOpen(true);
  }

  function openEditModal(mentor) {
    setEditMode(true);
    const countryCode = codeDigits(mentor.countryCode) || instituteCountryCode();
    // `saved` is what the profile holds now: a value left as it is is not checked
    // again, so a profile saved before the rules can still have its other fields edited.
    setCurrentMentor({ ...mentor, countryCode, photoFile: null, photoPreview: null, saved: { mobile: String(mentor.mobile || ''), countryCode, graduationYear: String(mentor.graduationYear ?? '') } });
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
    setCurrentMentor((current) => {
      if (!current) return current;
      if (current.photoPreview) URL.revokeObjectURL(current.photoPreview);
      return { ...current, photoFile: file, photoPreview: URL.createObjectURL(file) };
    });
  }

  function clearChosenPhoto() {
    setCurrentMentor((current) => {
      if (!current) return current;
      if (current.photoPreview) URL.revokeObjectURL(current.photoPreview);
      return { ...current, photoFile: null, photoPreview: null };
    });
  }

  // The API requires a mobile number for a new mentor; an edit may leave it as it is.
  const latestYear = new Date().getFullYear();
  const yearValue = String(currentMentor?.graduationYear ?? '').trim();
  const savedMentor = editMode ? currentMentor?.saved : null;
  const yearUnchanged = Boolean(savedMentor) && yearValue !== '' && yearValue === savedMentor.graduationYear;
  const yearProblem = !yearUnchanged && yearValue && (!/^\d{4}$/.test(yearValue) || Number(yearValue) < 1950 || Number(yearValue) > latestYear)
    ? `Enter a graduation year from 1950 to ${latestYear}.` : '';
  const mobileUnchanged = Boolean(savedMentor) && savedMentor.mobile !== ''
    && String(currentMentor?.mobile || '').trim() === savedMentor.mobile.trim()
    && codeDigits(currentMentor?.countryCode) === savedMentor.countryCode;
  const mobileProblem = (mobileUnchanged ? '' : phoneProblem(currentMentor?.countryCode, currentMentor?.mobile)) || mobileApiError;
  const emailProblem = currentMentor?.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(currentMentor.email) ? 'Enter a valid email address.' : '';
  const canSubmitMentor = Boolean(
    currentMentor?.name && currentMentor?.brief && currentMentor?.specialisation
    && currentMentor?.almaMater && Number(currentMentor?.graduationYear) > 0
    && (editMode || currentMentor?.mobile)
    && !yearProblem && !mobileProblem && !emailProblem,
  );

  async function saveMentor() {
    if (!canSubmitMentor || isSaving) return;

    const fields = {
      name: currentMentor.name,
      brief: currentMentor.brief,
      specialisation: currentMentor.specialisation,
      almaMater: currentMentor.almaMater,
      graduationYear: currentMentor.graduationYear,
    };
    if (currentMentor.email) fields.email = currentMentor.email;
    if (mobileUnchanged) Object.assign(fields, { mobile: savedMentor.mobile, countryCode: `+${savedMentor.countryCode}` });
    else if (String(currentMentor.mobile || '').trim()) Object.assign(fields, phonePayload(currentMentor.countryCode, currentMentor.mobile));

    setIsSaving(true);
    try {
      if (editMode && currentMentor.id) {
        await updateMentor(currentMentor.id, fields, currentMentor.photoFile);
        showToast('success', 'Mentor Updated', `${currentMentor.name} updated successfully.`);
      } else {
        try {
          await addMentor(fields, currentMentor.photoFile);
        } catch (error) {
          // A profile with this name and mobile (or email) already exists but is
          // not active: the admin decides whether this is another person.
          if (apiError(error).code !== 'possible_duplicate') throw error;
          const goAhead = await confirmDialog({
            title: 'This mentor may already exist',
            message: `${apiErrorMessage(error, 'A similar mentor profile already exists.')} You can also switch the list to "All mentors" to find the existing profile.`,
            confirmLabel: 'Create Anyway',
          });
          if (!goAhead) return;
          await addMentor({ ...fields, confirmDuplicate: 1 }, currentMentor.photoFile);
        }
        showToast('success', 'Mentor Created', `${currentMentor.name} created successfully.`);
      }
      if (currentMentor.photoPreview) URL.revokeObjectURL(currentMentor.photoPreview);
      setEditModalOpen(false);
      setCurrentMentor(null);
      loadMentors();
    } catch (error) {
      const fieldErrors = apiFieldErrors(error) || {};
      setMobileApiError(fieldErrors.mobile || fieldErrors.countryCode || '');
      showToast('error', editMode ? 'Update Error' : 'Create Error', apiErrorMessage(error, 'Could not save the mentor profile.'));
    } finally {
      setIsSaving(false);
    }
  }

  function viewMentor(mentor) {
    setSelectedMentor(mentor);
    setViewModalOpen(true);
    setActiveKebabId(null);
  }

  // Direct link / reload with ?id: open the Mentor Profile modal once the list
  // has loaded (so a listed row can prime it); an id that is not on the loaded
  // page is resolved by the profile fetch above.
  useEffect(() => {
    if (!mentorIdFromUrl) {
      autoOpenedIdRef.current = null;
      return;
    }
    if (autoOpenedIdRef.current === mentorIdFromUrl) return;
    const found = mentors.find((mentor) => String(mentor.id) === String(mentorIdFromUrl));
    if (!found && (isLoading || !listLoadedOnce)) return;
    autoOpenedIdRef.current = mentorIdFromUrl;
    setSelectedMentor(found || { id: mentorIdFromUrl });
    setViewModalOpen(true);
  }, [mentorIdFromUrl, mentors, isLoading, listLoadedOnce]);

  function editFromView() {
    if (!selectedMentor) return;
    closeViewModal();
    openEditModal(selectedMentor);
  }

  // `manage` adds the controls that change who the mentor's students are.
  function viewMentoringStudents(mentor, manage = false) {
    setSelectedMentorForStudents(mentor);
    setStudentsSearchKey('');
    setStudentsCurrentPage(1);
    setManageMentees(manage);
    setAddStudentQuery('');
    setStudentsModalOpen(true);
    setActiveKebabId(null);
  }

  async function removeMentor(mentor) {
    setActiveKebabId(null);
    const confirmed = await confirmDialog({
      title: 'Delete mentor',
      message: `${mentor.name} will be removed from the mentor directory. Students mapped to this mentor will be left without a mentor.`,
      confirmLabel: 'Delete Mentor',
      danger: true,
    });
    if (!confirmed) return;
    try {
      const result = await deleteMentor(mentor.id);
      const unmapped = Number(result?.unmappedStudents) || 0;
      showToast('success', 'Mentor deleted', unmapped > 0
        ? `${mentor.name} was removed. ${unmapped} ${unmapped === 1 ? 'student is' : 'students are'} now without a mentor.`
        : `${mentor.name} was removed.`);
      loadMentors();
    } catch (error) {
      showToast('error', 'Could not delete the mentor', apiErrorMessage(error, 'The mentor could not be deleted.'));
    }
  }

  async function addMentee(student) {
    if (!selectedMentorForStudents || menteeBusyId) return;
    setMenteeBusyId(student.id);
    try {
      const result = await mapMentorCandidates(selectedMentorForStudents.id, [student.id]);
      showToast('success', Number(result?.mapped) > 0 ? 'Student added' : 'Already a mentee',
        Number(result?.mapped) > 0 ? `${student.name} is now mentored by ${selectedMentorForStudents.name}.` : `${student.name} is already mapped to this mentor.`);
      setStudentsCurrentPage(1);
      loadMappedStudents();
    } catch (error) {
      showToast('error', 'Could not add the student', apiErrorMessage(error, 'The student could not be mapped to this mentor.'));
    } finally {
      setMenteeBusyId(null);
    }
  }

  async function removeMentee(student) {
    if (!selectedMentorForStudents || menteeBusyId) return;
    const confirmed = await confirmDialog({
      title: 'Remove mentee',
      message: `${student.name} will no longer be mentored by ${selectedMentorForStudents.name}, and will have no mentor until one is assigned.`,
      confirmLabel: 'Remove',
      danger: true,
    });
    if (!confirmed) return;
    setMenteeBusyId(student.id);
    try {
      await unmapMentorCandidate(selectedMentorForStudents.id, student.id);
      showToast('success', 'Student removed', `${student.name} is no longer mapped to this mentor.`);
      loadMappedStudents();
    } catch (error) {
      showToast('error', 'Could not remove the student', apiErrorMessage(error, 'The student could not be removed from this mentor.'));
    } finally {
      setMenteeBusyId(null);
    }
  }

  const startIndex = totalMentors === 0 ? 0 : (safeCurrentPage - 1) * pageSize + 1;
  const endIndex = Math.min(safeCurrentPage * pageSize, totalMentors);
  const studentsStartIndex = studentsTotalCount === 0 ? 0 : (safeStudentsPage - 1) * studentsPageSize + 1;
  const studentsEndIndex = Math.min(safeStudentsPage * studentsPageSize, studentsTotalCount);

  return (
    <section className="mentor-profiles-page data-table-page">

      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="fa fa-smile-o" /></span>
          <div>
            <h2>Mentors</h2>
            <p>Create mentor profiles, review their assignments, and choose which students each mentor looks after.</p>
          </div>
        </div>
        <Can permission={PERMS.MENTORS_EDIT}>
          <button type="button" className="create-mentor-button" onClick={openCreateModal}>
            <Icon className="ti ti-plus" /> New Mentor Profile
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
        <Select aria-label="Mentor status" value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setCurrentPage(1); }}>
          <option value="active">Active mentors</option>
          <option value="inactive">Inactive mentors</option>
          <option value="all">All mentors</option>
        </Select>
      </div>

      {(paginatedMentors.length > 0 || isLoading) && (
        <div className="students-table-container">
          <table className={`students-table ${isLoading ? 'thead-loading' : ''}`}>
            <thead>
              <tr>
                <th className="sortable active" onClick={() => { setSortReverse((value) => !value); setCurrentPage(1); }}>
                  Mentor
                  <Icon className={`sort-icon ti ${sortReverse ? 'ti-arrow-down' : 'ti-arrow-up'}`} />
                </th>
                <th>Brief</th>
                <th>Alma Mater</th>
                <th>Students</th>
                <th className="actions-column" />
              </tr>
            </thead>
            {isLoading ? (
              <tbody>
                {Array.from({ length: pageSize }, (_, index) => (
                  <tr key={`mentor-skeleton-${index}`}>
                    <td>
                      <div className="mentor-skeleton-profile">
                        <div className="mentor-skeleton avatar" />
                        <div className="mentor-skeleton medium" />
                      </div>
                    </td>
                    <td><div className="mentor-skeleton long" /></td>
                    <td><div className="mentor-skeleton medium" /></td>
                    <td><div className="mentor-skeleton short" /></td>
                    <td />
                  </tr>
                ))}
              </tbody>
            ) : (
              <tbody ref={kebabRef}>
                {paginatedMentors.map((mentor) => (
                  <tr key={mentor.id}>
                    <td>
                      <div className="profile-cell">
                        <Avatar
                          src={mentor.photo}
                          name={mentor.name}
                          className="avatar"
                          placeholderClassName="avatar-placeholder"
                        />
                        <div>
                          <button
                            type="button"
                            className="profile-name name-link"
                            title="View profile"
                            onClick={(e) => { e.stopPropagation(); viewMentor(mentor); }}
                          >
                            {mentor.name}
                          </button>
                          {!mentor.active ? <span className="mentor-inactive-tag" title="This mentor is inactive">Inactive</span> : null}
                        </div>
                      </div>
                    </td>
                    <td>
                      <div className="mentor-brief">{dash(mentor.brief)}</div>
                    </td>
                    <td>
                      <div className="mentor-alma">{dash(mentor.almaMater)}</div>
                      {mentor.graduationYear ? <div className="mentor-alma-sub">Graduated {mentor.graduationYear}</div> : null}
                    </td>
                    <td>
                      <button type="button" className="students-count-badge" onClick={() => viewMentoringStudents(mentor)} title="View Mapped Students">
                        <Icon className="ti ti-user" />
                        <span>View Mentees</span>
                      </button>
                    </td>
                    <td className="mentor-actions-cell">
                      <div className="kebab-menu-container">
                        <button aria-label="Row actions" aria-haspopup="menu" type="button" className="kebab-button" onClick={(event) => toggleKebab(mentor.id, event)}>
                          <Icon className="ti ti-more-alt" />
                        </button>
                        <div className={`kebab-dropdown ${activeKebabId === mentor.id ? 'active' : ''}`}>
                          <button type="button" className="kebab-dropdown-item" onClick={() => viewMentor(mentor)}>
                            <Icon className="ti ti-user" />
                            <span>View Profile</span>
                          </button>
                          {can(PERMS.MENTORS_MENTEES_EDIT) && (
                            <button type="button" className="kebab-dropdown-item manage-students" onClick={() => viewMentoringStudents(mentor, true)}>
                              <Icon className="ti ti-user" />
                              <span>Manage Mentees</span>
                            </button>
                          )}
                          {can(PERMS.MENTORS_EDIT) && (
                            <button type="button" className="kebab-dropdown-item edit-action" onClick={() => openEditModal(mentor)}>
                              <Icon className="ti ti-pencil" />
                              <span>Edit Mentor</span>
                            </button>
                          )}
                          {can(PERMS.MENTORS_DELETE) && (
                            <button type="button" className="kebab-dropdown-item delete-action" onClick={() => removeMentor(mentor)}>
                              <Icon className="ti ti-trash" />
                              <span>Delete Mentor</span>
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
              <span>Showing {startIndex} to {endIndex} of {totalMentors} {totalMentors === 1 ? 'mentor' : 'mentors'}</span>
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
        <div className="mentors-table-container">
          <div className="empty-state">
            <Icon className="ti ti-alert" />
            <h3>Unable to load mentors</h3>
            <p>{loadError}</p>
            <button type="button" className="btn btn-primary" style={{ marginTop: 12 }} onClick={() => loadMentors()}>
              <Icon className="ti ti-reload" /> Retry
            </button>
          </div>
        </div>
      ) : null}

      {!isLoading && !loadError && totalMentors === 0 ? (
        <div className="mentors-table-container">
          <div className="empty-state">
            <Icon className="ti ti-id-badge" />
            <h3>No Mentors Found</h3>
            <p>{searchQuery ? 'No mentors match your search criteria.' : 'Get started by adding your first mentor.'}</p>
          </div>
        </div>
      ) : null}

      {editModalOpen && (
      <div className="legacy-modal-backdrop active" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeEditModal(); }}>
        <div className="legacy-modal-dialog legacy-large" role="dialog" aria-modal="true">
          <div className="legacy-modal-header">
            <h3>{editMode ? 'Edit Mentor' : 'Add New Mentor'}</h3>
            <button type="button" className="legacy-modal-close" onClick={() => closeEditModal()}>
              <Icon className="ti ti-close" />
            </button>
          </div>
          <form className="batch-modal-form form-modal" onSubmit={(event) => { event.preventDefault(); saveMentor(); }}>
          <div className="legacy-modal-body">
            <div className="asset-form-section">
              <div className="asset-form-section-title"><Icon className="ti ti-info-circle" /> Basic Information</div>
              <div className="asset-form-grid basic-grid">
                <label className="field-cell full-span">
                  <div className="float-field">
                    <input type="text" className="float-control" placeholder=" " value={currentMentor?.name || ''} onChange={(event) => setCurrentMentor((current) => ({ ...current, name: event.target.value }))} />
                    <span className="float-label">Mentor Name <span className="req">*</span></span>
                  </div>
                </label>
                <label className="field-cell full-span">
                  <div className="float-field float-textarea">
                    <textarea className="float-control" placeholder=" " value={currentMentor?.brief || ''} onChange={(event) => setCurrentMentor((current) => ({ ...current, brief: event.target.value }))} />
                    <span className="float-label">Brief Description <span className="req">*</span></span>
                  </div>
                </label>
                <div className="field-cell full-span">
                  <div className="field-static-label">Profile Photo <span className="field-hint-inline">(Optional)</span></div>
                  <div className="mentor-photo-upload">
                    {currentMentor?.photo || currentMentor?.photoPreview ? (
                      <img src={currentMentor.photoPreview || currentMentor.photo} alt="Preview" className="mentor-photo-preview" />
                    ) : (
                      <div className="mentor-photo-placeholder"><Icon className="ti ti-camera" /></div>
                    )}
                    <div className="mentor-photo-meta">
                      <input ref={photoInputRef} type="file" accept={STAFF_PHOTO_ACCEPT} style={{ display: 'none' }} onChange={choosePhoto} />
                      <div style={{ display: 'flex', gap: 8, marginBottom: 6 }}>
                        <button type="button" className="legacy-btn legacy-btn-default" onClick={() => photoInputRef.current?.click()}>
                          <Icon className="ti ti-upload" /> {currentMentor?.photo || currentMentor?.photoFile ? 'Change Photo' : 'Choose Photo'}
                        </button>
                        {currentMentor?.photoFile ? (
                          <button type="button" className="legacy-btn legacy-btn-default" onClick={clearChosenPhoto}>Clear</button>
                        ) : null}
                      </div>
                      <span className="file-name"><Icon className="ti ti-info-alt" /> {currentMentor?.photoFile ? currentMentor.photoFile.name : 'JPG, PNG, WEBP (Max 5MB)'}</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="asset-form-section">
              <div className="asset-form-section-title"><Icon className="ti ti-school" /> Academic Details</div>
              <div className="asset-form-grid">
                <label className="field-cell">
                  <div className="float-field">
                    <input type="text" className="float-control" placeholder=" " value={currentMentor?.specialisation || ''} onChange={(event) => setCurrentMentor((current) => ({ ...current, specialisation: event.target.value }))} />
                    <span className="float-label">Specialization <span className="req">*</span></span>
                  </div>
                </label>
                <label className="field-cell">
                  <div className="float-field">
                    <input type="number" min="1950" max={latestYear} className="float-control" placeholder=" " value={currentMentor?.graduationYear || ''} onChange={(event) => setCurrentMentor((current) => ({ ...current, graduationYear: event.target.value }))} />
                    <span className="float-label">Graduation Year <span className="req">*</span></span>
                  </div>
                  {yearProblem ? <span className="field-error">{yearProblem}</span> : null}
                </label>
                <label className="field-cell full-span">
                  <div className="float-field">
                    <input type="text" className="float-control" placeholder=" " value={currentMentor?.almaMater || ''} onChange={(event) => setCurrentMentor((current) => ({ ...current, almaMater: event.target.value }))} />
                    <span className="float-label">Alma Mater <span className="req">*</span></span>
                  </div>
                </label>
              </div>
            </div>

            <div className="asset-form-section">
              <div className="asset-form-section-title"><Icon className="ti ti-address-book" /> Contact Information</div>
              <div className="asset-form-grid">
                <label className="field-cell">
                  <div className="float-field">
                    <input type="email" className="float-control" placeholder=" " value={currentMentor?.email || ''} onChange={(event) => setCurrentMentor((current) => ({ ...current, email: event.target.value }))} />
                    <span className="float-label">Email</span>
                  </div>
                  {emailProblem ? <span className="field-error">{emailProblem}</span> : null}
                </label>
                <div className="field-cell">
                  <span className="static-field-label" id="mentor-mobile-label">Mobile{editMode ? null : <> <span className="req">*</span></>}</span>
                  <PhoneField
                    ariaLabelledBy="mentor-mobile-label"
                    countryCode={currentMentor?.countryCode}
                    number={currentMentor?.mobile || ''}
                    invalid={Boolean(mobileProblem)}
                    onChange={({ countryCode, number }) => {
                      setMobileApiError('');
                      setCurrentMentor((current) => ({ ...current, countryCode, mobile: number }));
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
              disabled={!canSubmitMentor || isSaving}
            >
              {isSaving ? 'Saving...' : editMode ? 'Update Mentor' : 'Create Mentor'}
            </button>
          </div>
          </form>
        </div>
      </div>
      )}

      {viewModalOpen && (
      <div className="crispr-modal-backdrop active" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeViewModal(); }}>
        <div className="crispr-modal-dialog" style={{ maxWidth: 720 }} role="dialog" aria-modal="true">
          <div className="crispr-modal-header">
            <h3><Icon className="ti ti-user" /> Mentor Profile</h3>
            <button type="button" className="crispr-modal-close" onClick={closeViewModal}>
              <Icon className="ti ti-close" />
            </button>
          </div>
          <div className={`crispr-modal-body mentor-view-body ${isMentorProfileLoading ? 'is-loading' : ''}`} style={{ padding: 0 }}>
            {isMentorProfileLoading && (
              <div className="mentor-view-loading">
                <Icon className="ti ti-reload rotate" /> Loading detailed profile...
              </div>
            )}
            {selectedMentor ? (
              <>
                <div className="mentor-profile-hero">
                  <div className="mentor-profile-avatar-shell">
                    <Avatar
                      src={selectedMentor.photo}
                      name={selectedMentor.name}
                      className="mentor-profile-avatar"
                      placeholderClassName="mentor-profile-avatar placeholder"
                    />
                    {selectedMentor.active ? <div className="mentor-profile-active-dot" /> : null}
                  </div>
                  <div className="mentor-profile-copy">
                    <h2>{selectedMentor.name}</h2>
                    <p>{selectedMentor.brief}</p>
                  </div>
                </div>
                <div className="mentor-profile-grid">
                  <div className="profile-info-card">
                    <div className="profile-info-icon blue"><Icon className="ti ti-bookmark" /></div>
                    <div><div className="profile-info-label">Specialization</div><div className="profile-info-value">{dash(selectedMentor.specialisation)}</div></div>
                  </div>
                  <div className="profile-info-card">
                    <div className="profile-info-icon amber"><Icon className="ti ti-home" /></div>
                    <div><div className="profile-info-label">Alma Mater</div><div className="profile-info-value">{dash(selectedMentor.almaMater)}</div></div>
                  </div>
                  <div className="profile-info-card">
                    <div className="profile-info-icon indigo"><Icon className="ti ti-calendar" /></div>
                    <div><div className="profile-info-label">Graduation Year</div><div className="profile-info-value">{dash(selectedMentor.graduationYear)}</div></div>
                  </div>
                  {selectedMentor.email ? (
                    <div className="profile-info-card">
                      <div className="profile-info-icon indigo"><Icon className="ti ti-email" /></div>
                      <div><div className="profile-info-label">Email Address</div><div className="profile-info-value truncatable">{selectedMentor.email}</div></div>
                    </div>
                  ) : null}
                  {selectedMentor.mobile ? (
                    <div className="profile-info-card">
                      <div className="profile-info-icon green"><Icon className="ti ti-mobile" /></div>
                      <div><div className="profile-info-label">Mobile Number</div><div className="profile-info-value"><a href={telHref(selectedMentor)}>{formatPhone(selectedMentor)}</a></div></div>
                    </div>
                  ) : null}
                </div>
              </>
            ) : null}
          </div>
          <div className="legacy-modal-footer">
            <button type="button" className="legacy-btn legacy-btn-default" onClick={closeViewModal}>Close</button>
            {can(PERMS.MENTORS_EDIT) && selectedMentor?.name ? (
              <button type="button" className="legacy-btn legacy-btn-success" onClick={editFromView}>
                <Icon className="ti ti-pencil" /> Edit Mentor
              </button>
            ) : null}
          </div>
        </div>
      </div>
      )}

      <div className={`legacy-modal-backdrop ${studentsModalOpen ? 'active' : ''}`} onClick={() => setStudentsModalOpen(false)}>
        <div className="legacy-modal-dialog legacy-xl" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}>
          <div className="legacy-modal-header">
            <h3><Icon className="ti ti-user" /> {manageMentees ? 'Manage Mentees of' : 'Students Mentored by'} {selectedMentorForStudents?.name}</h3>
            <button type="button" className="legacy-modal-close" onClick={() => setStudentsModalOpen(false)}>
              <Icon className="ti ti-close" />
            </button>
          </div>
          <div className="mentor-students-search-wrap">
            <div className="search-wrapper">
              <Icon className="ti ti-search" />
              <input aria-label="Search students by name, email, or mobile" type="text" className="search-input" placeholder="Search students by name, email, or mobile..." value={studentsSearchKey} onChange={(event) => { setStudentsSearchKey(event.target.value); setStudentsCurrentPage(1); }} />
            </div>
          </div>
          <div className="legacy-modal-body mentor-students-body">
            {manageMentees ? (
              <div style={{ border: '1px solid #cfe0e4', borderRadius: 8, padding: 14, marginBottom: 14, background: '#f8fafc' }}>
                <div style={{ fontWeight: 600, color: '#005f73', marginBottom: 8 }}><Icon className="ti ti-plus" /> Add a student</div>
                <div className="search-wrapper">
                  <Icon className="ti ti-search" />
                  <input aria-label="Find a student by name, email, or mobile" type="text" className="search-input" placeholder="Find a student by name, email, or mobile..." value={addStudentQuery} onChange={(event) => setAddStudentQuery(event.target.value)} />
                </div>
                <div className="mentor-small-copy" style={{ marginTop: 6 }}>A student has one mentor: adding one here moves them from the mentor they have now.</div>
                {addStudentResults.error ? (
                  <div className="mentor-small-copy" style={{ color: '#d1174a', marginTop: 8 }}>{addStudentResults.error}</div>
                ) : addStudentResults.loading ? (
                  <div className="mentor-small-copy" style={{ marginTop: 8 }}>Searching…</div>
                ) : addStudentQuery.trim().length >= 2 && debouncedAddStudentQuery.trim() === addStudentQuery.trim() && addStudentResults.items.length === 0 ? (
                  <div className="mentor-small-copy" style={{ marginTop: 8 }}>No active students match.</div>
                ) : addStudentResults.items.length > 0 ? (
                  <div style={{ marginTop: 8 }}>
                    {addStudentResults.items.map((student) => {
                      const alreadyMapped = mappedStudents.some((mapped) => Number(mapped.id) === Number(student.id));
                      return (
                        <div key={student.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '6px 2px', borderTop: '1px solid #e2e8f0' }}>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div className="mentor-student-name">{dash(student.name)}</div>
                            <div className="mentor-small-copy">{[student.email, formatPhone(student, 'registeredMobile')].filter(Boolean).join(' · ') || `ID: ${student.id}`}</div>
                          </div>
                          {alreadyMapped ? (
                            <span className="mentor-small-copy">Already a mentee</span>
                          ) : (
                            <button type="button" className="btn btn-primary btn-sm" disabled={menteeBusyId !== null} onClick={() => addMentee(student)}>
                              <Icon className="ti ti-plus" /> Add
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            ) : null}
            <div className="mentor-scroll-table tall">
              {mappedStudentsError ? (
                <div className="empty-state compact">
                  <Icon className="ti ti-alert" />
                  <h3>Unable to load students</h3>
                  <p>{mappedStudentsError}</p>
                  <button type="button" className="btn btn-primary" style={{ marginTop: 12 }} onClick={() => loadMappedStudents()}>
                    <Icon className="ti ti-reload" /> Retry
                  </button>
                </div>
              ) : paginatedStudents.length > 0 ? (
                <>
                  <table className="students-table mentor-selection-table">
                    <thead>
                      <tr>
                        <th>Student Name</th>
                        <th>Email</th>
                        <th>Phone</th>
                        <th>Journey</th>
                        <th className="centered-cell">Status</th>
                        {manageMentees ? <th className="centered-cell" /> : null}
                      </tr>
                    </thead>
                    <tbody>
                      {paginatedStudents.map((student) => (
                        <tr key={student.mappingId || student.id}>
                          <td>
                            <div className="mentor-student-name">{dash(student.name)}</div>
                            <div className="mentor-student-id">ID: {student.id}</div>
                          </td>
                          <td className="mentor-small-copy">{dash(student.email)}</td>
                          <td className="mentor-small-copy">{dash(formatPhone(student, 'registeredMobile') || formatPhone(student, 'communicationMobile'))}</td>
                          <td className="mentor-small-copy">{dash([student.prepJourneyType, student.prepJourneyYear].filter(Boolean).join(' '))}</td>
                          <td className="centered-cell">
                            {student.statusText ? (
                              <span className={`status-badge ${student.statusText === 'Active' ? 'status-active' : 'status-inactive'}`}>{student.statusText}</span>
                            ) : '—'}
                          </td>
                          {manageMentees ? (
                            <td className="centered-cell">
                              <button type="button" className="btn btn-xs btn-danger" disabled={menteeBusyId !== null} onClick={() => removeMentee(student)}>
                                <Icon className="ti ti-close" /> Remove
                              </button>
                            </td>
                          ) : null}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <div className="pagination-container mentor-inner-pagination">
                    <div className="pagination-info">
                      Showing {studentsStartIndex} to {studentsEndIndex} of {studentsTotalCount} students
                    </div>
                    <div className="pagination-controls">
                      <button type="button" className="pagination-btn" onClick={() => setStudentsCurrentPage((page) => Math.max(1, page - 1))} disabled={safeStudentsPage === 1}>
                        <Icon className="ti ti-angle-left" /> Previous
                      </button>
                      {studentPageNumbers.map((page) => (
                        <button key={page} type="button" className={`pagination-btn ${page === safeStudentsPage ? 'active' : ''}`} onClick={() => setStudentsCurrentPage(page)}>
                          {page}
                        </button>
                      ))}
                      <button type="button" className="pagination-btn" onClick={() => setStudentsCurrentPage((page) => Math.min(studentsTotalPages, page + 1))} disabled={safeStudentsPage === studentsTotalPages}>
                        Next <Icon className="ti ti-angle-right" />
                      </button>
                    </div>
                  </div>
                </>
              ) : isMappedStudentsLoading ? (
                <div className="empty-state compact">
                  <Icon className="ti ti-reload rotate" />
                  <p>Loading students...</p>
                </div>
              ) : (
                <div className="empty-state compact">
                  <Icon className="ti ti-users" />
                  <h3>{studentsSearchKey ? 'No Students Found' : 'No Students Assigned Yet'}</h3>
                  <p>{studentsSearchKey ? 'No mapped students match your search.' : "This mentor hasn't been assigned any students yet."}</p>
                </div>
              )}
            </div>
          </div>
          <div className="legacy-modal-footer mentor-footer-spread large">
            <div />
            <div className="mentor-footer-actions">
              <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setStudentsModalOpen(false)}>Close</button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
