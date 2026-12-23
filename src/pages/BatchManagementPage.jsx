import React, { useEffect, useLayoutEffect, useMemo, useRef, useState, useCallback } from 'react';
import DateInput from '../components/DatePicker';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { apiError } from '../lib/api';
import HeaderActions from '../components/HeaderActions';
import { Can, usePermission } from '../lib/userStore';
import { PERMS } from '../lib/permissions';
import { batchesApi } from '../lib/batchesApi';
import { BATCH_PHASE_LABELS, batchPhase, isBatchRunning, lockedReason, plural, timingsDraft, timingsPayload, timingsSummary, validateTimings } from '../lib/batchModel';
import { journeyTypes, journeyYears as journeyYearChoices, parseJourneyKey } from '../lib/prepJourneys';
import { usePrepJourneys } from '../lib/usePrepJourneys';
import PrepJourneyFilter from '../components/PrepJourneyFilter';
import useDebouncedValue from '../hooks/useDebouncedValue';
import Avatar from '../components/Avatar';
import ClassTeachersModal from '../components/ClassTeachersModal';
import AddStudentsModal from '../components/batch/AddStudentsModal';
import BatchCoursesModal from '../components/batch/BatchCoursesModal';
import BatchStudentsModal from '../components/batch/BatchStudentsModal';
import { ConcludeDateWarning } from '../components/batch/BatchAccessWarnings';
import BatchTeachersModal from '../components/batch/BatchTeachersModal';
import BatchTimingsEditor from '../components/batch/BatchTimingsEditor';
import BatchTimingsModal from '../components/batch/BatchTimingsModal';
import Icon from '../components/Icon';
import NoMatches from '../components/NoMatches';
import SearchBar from '../components/SearchBar';
import { confirmDialog } from '../components/DialogHost';
import './BatchManagementPage.css';
import Select from '../components/Select';
import { instituteDay, instituteToday } from '../lib/instituteTime';
import { instituteInputToDate } from '../lib/instituteTime';
import { useToast } from '../lib/toast';

const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// A batch date (epoch milliseconds) like "23 Jun, 2026".
function formatDateLong(value) {
  if (!value) return 'Not set';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Not set';
  // The day on the institute's calendar.
  const [year, month, day] = instituteDay(date.getTime()).split('-').map(Number);
  return `${day} ${MONTH_LABELS[month - 1]}, ${year}`;
}

// A batch date as the YYYY-MM-DD a date input holds.
// (A moment's day on the institute's calendar; a plain YYYY-MM-DD stays as it is.)
function formatDateForInput(value) {
  if (!value) return '';
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return instituteDay(date.getTime());
}

// Render a YYYY-MM-DD value as e.g. "16 Jun, 2026" for display overlays.
function formatDateLabel(value) {
  if (!value) return '';
  const [year, month, day] = value.split('-').map(Number);
  if (!year || !month || !day) return '';
  return `${day} ${MONTH_LABELS[month - 1]}, ${year}`;
}

function todayForInput() {
  return instituteToday();
}

function getPageNumbers(currentPage, totalPages) {
  const pages = [];
  const maxVisible = 5;
  let start = Math.max(1, currentPage - 2);
  const end = Math.min(totalPages, start + maxVisible - 1);
  if (end - start < maxVisible - 1) start = Math.max(1, end - maxVisible + 1);
  for (let page = start; page <= end; page += 1) pages.push(page);
  return pages;
}

export default function BatchManagementPage() {
  const showToast = useToast();
  const { can } = usePermission();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [attendanceBatch, setAttendanceBatch] = useState(null);
  const [attendanceDate, setAttendanceDate] = useState('');
  const [batches, setBatches] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const debouncedSearchQuery = useDebouncedValue(searchQuery);
  const [statusFilter, setStatusFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [sortColumn, setSortColumn] = useState('batchName');
  const [sortReverse, setSortReverse] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [totalBatches, setTotalBatches] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [activeKebabId, setActiveKebabId] = useState(null);
  const [activeCourseMoreId, setActiveCourseMoreId] = useState(null);
  const [activeTeachersId, setActiveTeachersId] = useState(null); // batch whose teacher list is open
  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [editingBatch, setEditingBatch] = useState(false);
  const [batchDraft, setBatchDraft] = useState(null);
  const [batchErrors, setBatchErrors] = useState({});
  const [isSavingBatch, setIsSavingBatch] = useState(false);
  // In-flight locks. State alone lets two clicks in the same tick through,
  // because the second one still reads the value from before the first.
  const savingBatchRef = useRef(false);
  // What a changed conclude date would do to course access, while the admin is asked to confirm it.
  const [concludeWarning, setConcludeWarning] = useState(null);
  const [availableLocations, setAvailableLocations] = useState([]);
  const [locationsError, setLocationsError] = useState('');
  // The configured prep journeys: the list filter and the form's type and year options.
  const prepJourneys = usePrepJourneys();
  const [journeyFilter, setJourneyFilter] = useState('');
  // The batch a students / add-students / courses / class-teachers modal is about.
  const [focusBatch, setFocusBatch] = useState(null);
  const [openModal, setOpenModal] = useState(null); // 'students' | 'addStudents' | 'courses' | 'teachers'
  const [studentsAccess, setStudentsAccess] = useState('all');
  const kebabRef = useRef(null);
  const [classTeachersOpen, setClassTeachersOpen] = useState(false);
  const [classTeacherBatches, setClassTeacherBatches] = useState([]);
  const [isClassTeachersLoading, setIsClassTeachersLoading] = useState(false);
  const [classTeachersError, setClassTeachersError] = useState('');

  const loadBatches = useCallback(async (isCancelled = { current: false }) => {
    setIsLoading(true);
    setLoadError('');

    try {
      const result = await batchesApi.listBatches({
        page: currentPage,
        size: pageSize,
        sortBy: sortColumn,
        sortOrder: sortReverse ? 'DESC' : 'ASC',
        searchKey: debouncedSearchQuery.trim(),
        status: statusFilter,
        type: typeFilter,
        prepJourneyType: parseJourneyKey(journeyFilter)?.type,
        prepJourneyYear: parseJourneyKey(journeyFilter)?.year,
      });

      if (!isCancelled.current) {
        setBatches(result.rows);
        setTotalBatches(result.total);
        setTotalPages(result.totalPages);
        setCurrentPage(result.page);
      }
    } catch (error) {
      if (isCancelled.current) return;
      const { message } = apiError(error, 'Error loading batches.');
      setBatches([]);
      setTotalBatches(0);
      setTotalPages(1);
      setLoadError(message);
      showToast('error', 'Could not load batches', message);
    } finally {
      if (!isCancelled.current) {
        setIsLoading(false);
        setHasLoaded(true);
      }
    }
  }, [currentPage, pageSize, sortColumn, sortReverse, debouncedSearchQuery, statusFilter, typeFilter, journeyFilter, showToast]);

  // useLayoutEffect so isLoading flips to true before the browser paints the
  // frame triggered by a search/sort/page change. Otherwise React would paint
  // one frame with the stale isLoading=false, briefly showing "No Batches
  // Found" before the shimmer appears.
  useLayoutEffect(() => {
    const isCancelled = { current: false };
    loadBatches(isCancelled);
    return () => { isCancelled.current = true; };
  }, [loadBatches]);

  useEffect(() => {
    const handleClick = (event) => {
      if (kebabRef.current && !kebabRef.current.contains(event.target)) {
        setActiveKebabId(null);
      }
      if (!event.target.closest?.('.batch-course-more-wrap')) {
        setActiveCourseMoreId(null);
      }
      if (!event.target.closest?.('.batch-teachers-wrap')) {
        setActiveTeachersId(null);
      }
    };
    const handleKey = (event) => {
      if (event.key === 'Escape') setActiveTeachersId(null);
    };
    document.addEventListener('click', handleClick);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('click', handleClick);
      document.removeEventListener('keydown', handleKey);
    };
  }, []);

  useEffect(() => {
    if (currentPage > totalPages) setCurrentPage(totalPages);
  }, [currentPage, totalPages]);

  const loadClassTeacherBatches = useCallback(async () => {
    setIsClassTeachersLoading(true);
    setClassTeachersError('');
    try {
      setClassTeacherBatches((await batchesApi.listAllBatches()).filter((batch) => isBatchRunning(batch)));
    } catch (error) {
      setClassTeachersError(apiError(error, 'Could not load class teachers.').message);
    } finally {
      setIsClassTeachersLoading(false);
    }
  }, []);

  // Re-read one batch after its students, courses or teachers changed, and
  // put the fresh row into the table and the open modal.
  const refreshBatch = useCallback(async (batchId) => {
    try {
      const fresh = await batchesApi.getBatch(batchId);
      setBatches((current) => current.map((batch) => (batch.id === fresh.id ? fresh : batch)));
      setFocusBatch((current) => (current && current.id === fresh.id ? fresh : current));
    } catch (error) {
      loadBatches();
    }
    if (classTeachersOpen) loadClassTeacherBatches();
  }, [loadBatches, classTeachersOpen, loadClassTeacherBatches]);

  // What every refused change has in common: say why, and when the reason is
  // that the batch got frozen or filled up meanwhile, show its current state.
  const showBatchActionError = useCallback((error, fallback) => {
    const { code, message } = apiError(error, fallback);
    if (code === 'batch_frozen') {
      showToast('error', 'Batch Frozen', `${message}. Unfreeze it to make changes.`);
    } else if (code === 'batch_archived') {
      showToast('error', 'Batch Archived', `${message}. Unarchive it to make changes.`);
    } else if (code === 'batch_full') {
      showToast('error', 'Not Enough Seats', `${message}. Raise the number of students or remove someone first.`);
    } else {
      showToast('error', 'Error', message);
    }
    if (['batch_frozen', 'batch_archived', 'batch_full', 'course_not_linked', 'already_enrolled'].includes(code) && focusBatch) {
      refreshBatch(focusBatch.id);
    }
  }, [showToast, focusBatch, refreshBatch]);

  const safeCurrentPage = Math.min(currentPage, totalPages);
  const showingStart = totalBatches === 0 ? 0 : (safeCurrentPage - 1) * pageSize + 1;
  const showingEnd = Math.min(safeCurrentPage * pageSize, totalBatches);
  const paginationPages = useMemo(() => getPageNumbers(safeCurrentPage, totalPages), [safeCurrentPage, totalPages]);
  const hasFilters = Boolean(statusFilter || typeFilter || journeyFilter);
  // The batch's own location stays selectable when the list could not be
  // loaded or no longer has it (a closed location).
  const locationOptions = useMemo(() => {
    const own = batchDraft?.locationId && !availableLocations.some((location) => String(location.id) === String(batchDraft.locationId))
      ? [{ id: batchDraft.locationId, name: batchDraft.locationName || `Location ${batchDraft.locationId}` }]
      : [];
    return [...own, ...availableLocations];
  }, [availableLocations, batchDraft?.locationId, batchDraft?.locationName]);
  // The years and exams a batch can be put on: the configured prep journeys,
  // plus what the batch being edited already has.
  const journeyYears = useMemo(
    () => journeyYearChoices(prepJourneys, [batchDraft?.prepJourneyYear]),
    [prepJourneys, batchDraft?.prepJourneyYear],
  );
  const journeyTypeOptions = useMemo(
    () => [...new Set([...journeyTypes(prepJourneys), batchDraft?.prepJourneyType].filter(Boolean))],
    [prepJourneys, batchDraft?.prepJourneyType],
  );

  function toggleKebab(batchId, event) {
    event.stopPropagation();
    setActiveTeachersId(null);
    setActiveKebabId((current) => (current === batchId ? null : batchId));
  }

  function handleSort(column) {
    if (sortColumn === column) {
      setSortReverse((value) => !value);
    } else {
      setSortColumn(column);
      setSortReverse(false);
    }
  }

  function sortIcon(column) {
    if (sortColumn !== column) return 'ti-arrows-vertical';
    return sortReverse ? 'ti-arrow-down' : 'ti-arrow-up';
  }

  function updateBatchField(field, value) {
    setBatchDraft((current) => ({ ...current, [field]: value }));
    setBatchErrors((current) => {
      if (!current[field]) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  }

  // Date fields open the native picker on any interaction instead of letting
  // the user click/type into the date text segments.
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

  function validateBatchDraft(draft) {
    const errors = {};
    const strength = Number(draft?.numberOfStudents);
    if (!draft?.batchName?.trim()) errors.batchName = 'Batch name is required.';
    if (!draft?.numberOfStudents) {
      errors.numberOfStudents = 'Number of students is required.';
    } else if (!Number.isInteger(strength) || strength < 1) {
      errors.numberOfStudents = 'Must be a whole number, at least 1.';
    } else if (strength < (draft.mappedCandidates || 0)) {
      errors.numberOfStudents = `This batch already has ${plural(draft.mappedCandidates, 'student')}; it cannot be smaller.`;
    }
    if (draft?.startDate && draft?.endDate && draft.endDate < draft.startDate) {
      errors.endDate = 'Conclude date must be on or after the commence date.';
    }
    if (!draft?.prepJourneyType) errors.prepJourneyType = 'Select a prep journey type.';
    if (!draft?.prepJourneyYear) errors.prepJourneyYear = 'Select a prep journey year.';
    if (!draft?.type) errors.type = 'Select a batch type.';
    if (draft?.type === 'OFFLINE' && !draft?.locationId) errors.locationId = 'Select a location for offline batches.';
    const timingErrors = validateTimings(draft?.timings);
    if (Object.keys(timingErrors).length > 0) errors.timings = timingErrors;
    return errors;
  }

  // Locations for offline batches.
  function loadBatchFormOptions() {
    setLocationsError('');
    batchesApi.listLocations().then(setAvailableLocations).catch((error) => {
      setAvailableLocations([]);
      setLocationsError(apiError(error, 'Could not load locations.').message);
    });
  }

  function openCreateBatchModal() {
    setEditingBatch(false);
    setBatchErrors({});
    setBatchDraft({
      id: null,
      batchName: '',
      numberOfStudents: '',
      mappedCandidates: 0,
      description: '',
      startDate: '',
      endDate: '',
      prepJourneyType: '',
      prepJourneyYear: '',
      type: '',
      locationId: '',
      timings: timingsDraft(null),
      originalTimings: JSON.stringify(timingsPayload(timingsDraft(null))),
    });
    setBatchModalOpen(true);
    loadBatchFormOptions();
  }

  function openEditBatchModal(batch) {
    setEditingBatch(true);
    setBatchErrors({});
    setBatchDraft({
      id: batch.id,
      batchName: batch.batchName,
      numberOfStudents: String(batch.numberOfStudents || ''),
      mappedCandidates: batch.mappedCandidates,
      description: batch.description,
      startDate: formatDateForInput(batch.startDate),
      endDate: formatDateForInput(batch.endDate),
      originalEndDate: formatDateForInput(batch.endDate),
      prepJourneyType: batch.prepJourneyType || '',
      prepJourneyYear: String(batch.prepJourneyYear || ''),
      type: batch.type || '',
      locationId: batch.locationId || '',
      locationName: batch.locationName || '',
      timings: timingsDraft(batch.timings),
      originalTimings: JSON.stringify(timingsPayload(timingsDraft(batch.timings))),
    });
    setBatchModalOpen(true);
    setActiveKebabId(null);
    loadBatchFormOptions();
  }

  // `accessConfirmed`: the admin has seen what the new conclude date does to course access.
  async function saveBatch({ accessConfirmed = false } = {}) {
    if (savingBatchRef.current) return;
    const errors = validateBatchDraft(batchDraft);
    if (Object.keys(errors).length > 0) {
      setBatchErrors(errors);
      showToast('info', 'Notification', 'Please fix the highlighted fields.');
      return;
    }

    // The chosen day's midnight on the institute's clock.
    const toEpoch = (value) => (value ? Math.floor((instituteInputToDate(`${value}T00:00`)?.getTime() ?? 0) / 1000) : 0);
    const payload = {
      name: batchDraft.batchName.trim(),
      brief: batchDraft.description || '',
      strength: Number(batchDraft.numberOfStudents),
      dateStart: toEpoch(batchDraft.startDate),
      dateEnd: toEpoch(batchDraft.endDate),
      prepJourneyType: batchDraft.prepJourneyType,
      prepJourneyYear: Number(batchDraft.prepJourneyYear),
      type: batchDraft.type,
      locationId: batchDraft.type === 'OFFLINE' ? Number(batchDraft.locationId) || 0 : 0,
    };
    // Batch timings go along only when they were changed in the form.
    const timings = timingsPayload(batchDraft.timings);
    if (JSON.stringify(timings) !== batchDraft.originalTimings) payload.timings = timings;

    savingBatchRef.current = true;
    setIsSavingBatch(true);
    try {
      // Course access given through the batch ends on its conclude date, so a
      // new date moves it: say for how many students before saving.
      if (editingBatch && batchDraft.id && !accessConfirmed && batchDraft.endDate !== batchDraft.originalEndDate) {
        const preview = await batchesApi.previewUpdateBatch(batchDraft.id, payload.dateEnd);
        if (preview.enrollments > 0) {
          setConcludeWarning(preview);
          return;
        }
      }
      let moved = null;
      if (editingBatch && batchDraft.id) moved = (await batchesApi.updateBatch(batchDraft.id, payload)).accessExpiry;
      else await batchesApi.createBatch(payload);
      setConcludeWarning(null);
      showToast(
        'success',
        editingBatch ? 'Batch Updated' : 'Batch Created',
        `${payload.name} has been ${editingBatch ? 'updated' : 'created'} successfully.${moved?.enrollments > 0 ? ` Course access moved for ${plural(moved.students, 'student')}.` : ''}`,
      );
      setBatchModalOpen(false);
      loadBatches();
    } catch (error) {
      setConcludeWarning(null);
      const { code, message } = apiError(error, 'Error saving batch.');
      if (code === 'batch_name_taken') {
        // The API's message names the batch that has it and ends in a full stop.
        setBatchErrors({ batchName: message });
      } else if (code === 'strength_below_members') {
        setBatchErrors({ numberOfStudents: `${message}.` });
      } else if (/conclude date/i.test(message)) {
        setBatchErrors({ endDate: `${message}.` });
      } else if (code === 'batch_frozen' || code === 'batch_archived') {
        showToast('error', code === 'batch_frozen' ? 'Batch Frozen' : 'Batch Archived', `${message}. ${code === 'batch_frozen' ? 'Unfreeze' : 'Unarchive'} it to make changes.`);
        setBatchModalOpen(false);
        loadBatches();
      } else {
        showToast('error', 'Error', message);
      }
    } finally {
      savingBatchRef.current = false;
      setIsSavingBatch(false);
    }
  }

  // The batch page's "Edit Batch" lands here as /batch?edit=<id>.
  const editParam = Number(searchParams.get('edit')) || 0;
  useEffect(() => {
    if (!editParam) return;
    let cancelled = false;
    batchesApi.getBatch(editParam)
      .then((batch) => {
        if (cancelled) return;
        if (batch.isLocked) showToast('error', 'Batch Locked', lockedReason(batch));
        else openEditBatchModal(batch);
      })
      .catch((error) => { if (!cancelled) showToast('error', 'Error', apiError(error, 'Could not load the batch.').message); })
      .finally(() => {
        if (cancelled) return;
        const next = new URLSearchParams(searchParams);
        next.delete('edit');
        setSearchParams(next, { replace: true });
      });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editParam]);

  function openBatchModal(kind, batch, access = 'all') {
    setFocusBatch(batch);
    setStudentsAccess(access);
    setOpenModal(kind);
    setActiveKebabId(null);
  }

  function closeBatchModal() {
    setOpenModal(null);
  }

  function handleStudentsAdded(result) {
    const batch = focusBatch;
    const waiting = result.coursesPendingAccess > 0;
    showToast(
      'success',
      'Students Added',
      `${plural(result.added, 'student')} added to ${batch.batchName}.${waiting ? ` They do not have access to its ${plural(result.coursesPendingAccess, 'course')} yet.` : ''}`,
    );
    refreshBatch(batch.id);
    // Straight on to giving the newcomers access, when there is any to give.
    setStudentsAccess(waiting ? 'waiting' : 'all');
    setOpenModal('students');
  }

  function openClassTeachers() {
    setClassTeachersOpen(true);
    loadClassTeacherBatches();
  }

  async function openFreezeModal(batch) {
    setActiveKebabId(null);
    const nextFrozen = !batch.isFrozen;
    await confirmDialog({
      title: nextFrozen ? 'Freeze Batch' : 'Unfreeze Batch',
      message: nextFrozen
        ? `Do you want to freeze "${batch.batchName}"? Its details, students and courses can't be changed until it is unfrozen. Students stay enrolled.`
        : `Do you want to unfreeze "${batch.batchName}"? Its details, students and courses can be changed again.`,
      danger: nextFrozen,
      tone: nextFrozen ? undefined : 'success',
      icon: nextFrozen ? 'ti-lock' : 'ti-unlock',
      confirmIcon: nextFrozen ? 'ti-lock' : 'ti-unlock',
      confirmLabel: nextFrozen ? 'Freeze Batch' : 'Unfreeze Batch',
      busyLabel: nextFrozen ? 'Freezing…' : 'Unfreezing…',
      onConfirm: async () => {
        try {
          await batchesApi.setFrozen(batch.id, nextFrozen);
        } catch (error) {
          showToast('error', 'Error', apiError(error, `Error ${nextFrozen ? 'freezing' : 'unfreezing'} batch.`).message);
          return false;
        }
        showToast('success', 'Batch Updated', `Batch "${batch.batchName}" has been ${nextFrozen ? 'frozen' : 'unfrozen'} successfully.`);
        loadBatches();
        return true;
      },
    });
  }

  async function openArchiveModal(batch) {
    setActiveKebabId(null);
    const archive = !batch.isArchived;
    await confirmDialog({
      title: archive ? 'Archive Batch' : 'Unarchive Batch',
      message: archive
        ? `Do you want to archive "${batch.batchName}"? It becomes read-only and leaves this list and every batch picker; you find it under the Archived filter. Students keep their membership and their course access.`
        : `Do you want to unarchive "${batch.batchName}"? It becomes an active batch again.`,
      danger: archive,
      tone: archive ? undefined : 'success',
      icon: archive ? 'ti-archive' : 'ti-back-left',
      confirmIcon: archive ? 'ti-archive' : 'ti-back-left',
      confirmLabel: archive ? 'Archive Batch' : 'Unarchive Batch',
      busyLabel: archive ? 'Archiving…' : 'Unarchiving…',
      onConfirm: async () => {
        try {
          await batchesApi.setArchived(batch.id, archive);
        } catch (error) {
          const { code, message } = apiError(error, `Error ${archive ? 'archiving' : 'unarchiving'} batch.`);
          showToast('error', code === 'batch_name_taken' ? 'Name Already In Use' : 'Error', message);
          return false;
        }
        showToast(
          'success', 'Batch Updated',
          archive
            ? `Batch "${batch.batchName}" has been archived. Find it under the Archived filter.`
            : `Batch "${batch.batchName}" has been unarchived and is active again.`,
        );
        loadBatches();
        return true;
      },
    });
  }

  function openViewAttendance(batch) {
    setAttendanceBatch(batch);
    setAttendanceDate(todayForInput());
    setActiveKebabId(null);
  }

  function confirmViewAttendance() {
    if (!attendanceBatch || !attendanceDate) return;
    navigate(`/offline-attendance?batch=${encodeURIComponent(attendanceBatch.id)}&from=${attendanceDate}&to=${attendanceDate}`);
  }

  return (
    <section className="batch-management-page data-table-page">

      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="ti ti-layout-grid2" /></span>
          <div>
            <h2>Batch Management</h2>
            <p>Group students into batches, give a batch access to courses and test series, and tag its class teachers.</p>
          </div>
        </div>
        <HeaderActions
          actions={[
            can(PERMS.BATCHES_EDIT) && { key: 'create', icon: 'ti-plus', label: 'Create New Batch', onSelect: openCreateBatchModal },
            { key: 'teachers', icon: 'ti-id-badge', label: 'Class Teachers', onSelect: openClassTeachers },
          ]}
        />
      </div>

      <div className="filter-bar batch-filter-bar">
        <SearchBar value={searchQuery} onChange={(text) => {
              setSearchQuery(text);
              setCurrentPage(1);
            }} placeholder="Search batches by name or description..." />
        <Select className="batch-filter-select" aria-label="Status" value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setCurrentPage(1); }}>
          <option value="">All statuses</option>
          <option value="active">Not frozen</option>
          <option value="frozen">Frozen</option>
          <option value="archived">Archived</option>
        </Select>
        <Select className="batch-filter-select" aria-label="Type" value={typeFilter} onChange={(event) => { setTypeFilter(event.target.value); setCurrentPage(1); }}>
          <option value="">Offline &amp; online</option>
          <option value="OFFLINE">Offline</option>
          <option value="ONLINE">Online</option>
        </Select>
        <PrepJourneyFilter value={journeyFilter} onChange={(value) => { setJourneyFilter(value); setCurrentPage(1); }} />
      </div>

      {(!isLoading && loadError) ? (
        <div className="empty-state" role="alert">
          <Icon className="ti ti-alert" />
          <h3>Could not load batches</h3>
          <p>{loadError}</p>
          <button type="button" className="legacy-btn legacy-btn-default" style={{ marginTop: 12 }} onClick={() => loadBatches()}>
            <Icon className="ti ti-reload" /> Retry
          </button>
        </div>
      ) : null}

      {(hasLoaded && !isLoading && !loadError && totalBatches === 0) ? (
        <div className="empty-state">
          <Icon className="ti ti-layout-grid2" />
          <h3>No batches found</h3>
          {hasFilters || searchQuery.trim() ? (
            <NoMatches what="batches" search={searchQuery} filtered={hasFilters} onClearSearch={() => { setSearchQuery(''); setCurrentPage(1); }} onClearFilters={() => { setStatusFilter(''); setTypeFilter(''); setJourneyFilter(''); setCurrentPage(1); }} />
          ) : (
            <p>Create your first batch to start organizing students</p>
          )}
        </div>
      ) : null}

      {(totalBatches > 0 || isLoading) && (
        <div className="students-table-container">
          <table className={`students-table ${isLoading ? 'thead-loading' : ''}`}>
            <thead>
              <tr>
                <th className={`sortable ${sortColumn === 'batchName' ? 'active' : ''}`} style={{ width: '24%', minWidth: '240px' }} onClick={() => handleSort('batchName')}>
                  Batch Name
                  <Icon className={`sort-icon ti ${sortIcon('batchName')}`} />
                </th>
                <th className={`sortable ${sortColumn === 'studentCount' ? 'active' : ''}`} onClick={() => handleSort('studentCount')}>
                  Students
                  <Icon className={`sort-icon ti ${sortIcon('studentCount')}`} />
                </th>
                <th>Courses &amp; Test Series</th>
                <th>Class Teachers</th>
                <th className={`sortable ${sortColumn === 'startDate' ? 'active' : ''}`} onClick={() => handleSort('startDate')}>
                  Commence
                  <Icon className={`sort-icon ti ${sortIcon('startDate')}`} />
                </th>
                <th className={`sortable ${sortColumn === 'endDate' ? 'active' : ''}`} onClick={() => handleSort('endDate')}>
                  Conclude
                  <Icon className={`sort-icon ti ${sortIcon('endDate')}`} />
                </th>
                <th className="center-align">Status</th>
                <th className="center-align actions-column" aria-label="Actions" />
              </tr>
            </thead>
            {isLoading ? (
              <tbody>
                {Array.from({ length: 10 }, (_, index) => (
                  <tr key={`skeleton-${index}`}>
                    <td>
                      <div className="batch-skeleton long" />
                      <div className="batch-skeleton medium small-gap" />
                    </td>
                    <td><div className="batch-skeleton short" /></td>
                    <td><div className="batch-skeleton medium" /></td>
                    <td><div className="batch-skeleton medium" /></td>
                    <td><div className="batch-skeleton short" /></td>
                    <td><div className="batch-skeleton short" /></td>
                    <td><div className="batch-skeleton short centered" /></td>
                    <td><div className="batch-skeleton icon centered" /></td>
                  </tr>
                ))}
              </tbody>
            ) : (
              <tbody ref={kebabRef}>
                {batches.map((batch) => {
                  const phase = batchPhase(batch);
                  const isFull = batch.seatsLeft === 0;
                  return (
                    <tr key={batch.id} className={activeKebabId === batch.id ? 'row-active-menu' : ''}>
                      <td>
                        <div className="batch-name-container">
                          <Link className="batch-name batch-name-link" to={`/batch-detail?id=${encodeURIComponent(batch.id)}`} title="Open the batch page">{batch.batchName}</Link>
                          <div className="batch-meta-line">
                            {batch.prepJourneyType && batch.prepJourneyYear && (
                              <span className="batch-journey-tag">
                                {batch.prepJourneyType} - {batch.prepJourneyYear}
                              </span>
                            )}
                            {batch.type === 'OFFLINE' ? (
                              <span className="batch-location-tag">
                                <Icon className="ti ti-location-pin" /> {batch.locationName || 'Offline'}
                              </span>
                            ) : (
                              <span className="batch-location-tag online" title="Online batch">
                                <span className="batch-center-dot" /> Online
                              </span>
                            )}
                          </div>
                        </div>
                        {batch.description ? <div className="batch-description">{batch.description}</div> : null}
                        {batch.timings?.set ? (
                          <div className="batch-description" title="Batch timings"><Icon className="ti ti-alarm-clock" /> {timingsSummary(batch.timings)}</div>
                        ) : null}
                      </td>
                      <td>
                        <div className="batch-seats">
                          <button type="button" className="student-count batch-plain-button" title="View students" onClick={() => openBatchModal('students', batch)}>
                            {batch.mappedCandidates} / {batch.numberOfStudents || '∞'}
                          </button>
                          {isFull ? <span className="badge badge-full">Full</span> : null}
                        </div>
                        {batch.waitingAccess > 0 || batch.revokedAccess > 0 ? (
                          <div className="batch-seat-notes">
                            {batch.waitingAccess > 0 ? (
                              <button
                                type="button"
                                className="batch-seat-note is-waiting"
                                title={`${batch.waitingAccess} waiting for access: students who have not been given all of this batch's courses yet`}
                                onClick={() => openBatchModal('students', batch, 'waiting')}
                              >
                                {batch.waitingAccess} waiting
                              </button>
                            ) : null}
                            {batch.revokedAccess > 0 ? (
                              <button
                                type="button"
                                className="batch-seat-note"
                                title={`${batch.revokedAccess} access revoked: students whose access to a course was taken away on purpose`}
                                onClick={() => openBatchModal('students', batch, 'revoked')}
                              >
                                {batch.revokedAccess} revoked
                              </button>
                            ) : null}
                          </div>
                        ) : null}
                      </td>
                      <td>
                        {batch.enrolledCourses.length > 0 ? (
                          <div className="batch-courses">
                            {batch.enrolledCourses.slice(0, 2).map((course) => (
                              <span key={`${batch.id}-${course.id}`} className="batch-course-badge" title={course.typeLabel}>
                                <Icon className={`ti ${course.type === 2 ? 'ti-clipboard' : 'ti-book'}`} /> {course.title}
                              </span>
                            ))}
                            {batch.enrolledCourses.length > 2 && (
                              <span className="batch-course-more-wrap">
                                <button
                                  type="button"
                                  className="batch-course-badge batch-course-more"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    setActiveTeachersId(null);
                                    setActiveCourseMoreId((current) => (current === batch.id ? null : batch.id));
                                  }}
                                >
                                  +{batch.enrolledCourses.length - 2}
                                </button>
                                {activeCourseMoreId === batch.id && (
                                  <div className="batch-course-popover" data-row-popover onClick={(event) => event.stopPropagation()}>
                                    <div className="batch-course-popover-head">
                                      {batch.enrolledCourses.length - 2} more
                                    </div>
                                    {batch.enrolledCourses.slice(2).map((course) => (
                                      <div key={`more-${batch.id}-${course.id}`} className="batch-course-popover-item">
                                        <Icon className={`ti ${course.type === 2 ? 'ti-clipboard' : 'ti-book'}`} /> {course.title}
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </span>
                            )}
                          </div>
                        ) : (
                          <div className="course-info muted">
                            <Icon className="ti ti-info-alt" /> Nothing linked
                          </div>
                        )}
                      </td>
                      <td>
                        {batch.classTeachers.length > 1 ? (
                          <div className="batch-teachers-wrap">
                            <button
                              type="button"
                              className="batch-teachers-button"
                              title={batch.classTeachers.map((teacher) => teacher.name).join(', ')}
                              aria-expanded={activeTeachersId === batch.id}
                              onClick={() => {
                                setActiveCourseMoreId(null);
                                setActiveTeachersId((current) => (current === batch.id ? null : batch.id));
                              }}
                            >
                              <span className="batch-teacher-stack" aria-hidden="true">
                                {batch.classTeachers.slice(0, 3).map((teacher) => (
                                  <Avatar key={`${teacher.type}:${teacher.id}`} src={teacher.photo} name={teacher.name} alt="" className="batch-teacher-avatar" />
                                ))}
                              </span>
                              <span className="batch-teachers-text">
                                <span className="batch-teachers-name">{batch.classTeachers[0].name}</span>
                                <span className="batch-teachers-more">+{batch.classTeachers.length - 1} more</span>
                              </span>
                            </button>
                            {activeTeachersId === batch.id && (
                              <div className="batch-course-popover batch-teachers-popover" data-row-popover>
                                <div className="batch-course-popover-head">{batch.classTeachers.length} class teachers</div>
                                {batch.classTeachers.map((teacher) => (
                                  <div key={`${teacher.type}:${teacher.id}`} className="batch-course-popover-item">
                                    <Avatar src={teacher.photo} name={teacher.name} alt="" className="batch-teacher-avatar" />
                                    <span>
                                      {teacher.name}
                                      <span className="batch-teacher-role">{teacher.type === 'mentor' ? 'Mentor' : 'Instructor'}</span>
                                    </span>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        ) : batch.classTeachers.length === 1 ? (
                          <div className="batch-teacher" title={batch.classTeachers[0].type === 'mentor' ? 'Mentor' : 'Instructor'}>
                            <Avatar src={batch.classTeachers[0].photo} name={batch.classTeachers[0].name} className="batch-teacher-avatar" />
                            {batch.classTeachers[0].name}
                          </div>
                        ) : can(PERMS.BATCHES_EDIT) && !batch.isLocked ? (
                          <button type="button" className="batch-teacher-tag" onClick={() => openBatchModal('teachers', batch)}>
                            <Icon className="ti ti-plus" /> Tag teacher
                          </button>
                        ) : (
                          <div className="course-info muted">Not tagged</div>
                        )}
                      </td>
                      <td>
                        <div className={`course-info ${!batch.startDate ? 'muted' : ''}`}>{formatDateLong(batch.startDate)}</div>
                      </td>
                      <td>
                        <div className={`course-info ${!batch.endDate ? 'muted' : ''}`}>{formatDateLong(batch.endDate)}</div>
                      </td>
                      <td className="center-align">
                        <span className={`batch-status-dot is-${phase}`}>
                          <span className="batch-status-dot-mark" />
                          {BATCH_PHASE_LABELS[phase]}
                        </span>
                      </td>
                      <td className={`center-align ${activeKebabId === batch.id ? 'cell-active-menu' : ''}`}>
                        <div className="kebab-menu-container">
                          <button type="button" className="kebab-button" aria-label={`Actions for ${batch.batchName}`} onClick={(event) => toggleKebab(batch.id, event)}>
                            <Icon className="ti ti-more-alt" />
                          </button>
                          <div className={`kebab-dropdown ${activeKebabId === batch.id ? 'active' : ''}`}>
                            <button type="button" className="kebab-dropdown-item view-profile" onClick={() => navigate(`/batch-detail?id=${encodeURIComponent(batch.id)}`)}>
                              <Icon className="ti ti-layout-grid2" />
                              <span className="item-label">Open Batch Page</span>
                            </button>
                            <button type="button" className="kebab-dropdown-item view-profile" onClick={() => openBatchModal('students', batch)}>
                              <Icon className="ti ti-users" />
                              <span className="item-label">View Students</span>
                            </button>
                            <button type="button" className="kebab-dropdown-item view-profile" onClick={() => openViewAttendance(batch)}>
                              <Icon className="fa fa-check-square-o sb-icon" />
                              <span className="item-label">View Attendance</span>
                            </button>
                            <button type="button" className="kebab-dropdown-item view-profile" onClick={() => navigate(`/batch-performance?batchIds=${encodeURIComponent(batch.id)}`)}>
                              <Icon className="ti ti-bar-chart sb-icon" />
                              <span className="item-label">View Performance</span>
                            </button>
                            {can(PERMS.BATCHES_COURSES_EDIT) && (
                              <button type="button" className="kebab-dropdown-item view-profile" onClick={() => openBatchModal('courses', batch)} disabled={batch.isLocked} title={lockedReason(batch) || undefined}>
                                <Icon className="ti ti-book" />
                                <span className="item-label">Manage Courses</span>
                              </button>
                            )}
                            {can(PERMS.BATCHES_STUDENTS_EDIT) && (
                              <button type="button" className="kebab-dropdown-item manage-students" onClick={() => openBatchModal('addStudents', batch)} disabled={batch.isLocked} title={lockedReason(batch) || undefined}>
                                <Icon className="ti ti-user" />
                                <span className="item-label">Add Students</span>
                              </button>
                            )}
                            {can(PERMS.BATCHES_EDIT) && (
                              <button type="button" className="kebab-dropdown-item view-profile" onClick={() => openBatchModal('teachers', batch)} disabled={batch.isLocked} title={lockedReason(batch) || undefined}>
                                <Icon className="ti ti-id-badge" />
                                <span className="item-label">Class Teachers</span>
                              </button>
                            )}
                            {can(PERMS.BATCHES_EDIT) && (
                              <button type="button" className="kebab-dropdown-item view-profile" onClick={() => openBatchModal('timings', batch)} disabled={batch.isLocked} title={lockedReason(batch) || undefined}>
                                <Icon className="ti ti-alarm-clock" />
                                <span className="item-label">Batch Timings</span>
                              </button>
                            )}
                            {can(PERMS.BATCHES_EDIT) && (
                              <button type="button" className="kebab-dropdown-item edit-action" onClick={() => openEditBatchModal(batch)} disabled={batch.isLocked} title={lockedReason(batch) || undefined}>
                                <Icon className="ti ti-pencil" />
                                <span className="item-label">Modify Batch Details</span>
                              </button>
                            )}
                            {can(PERMS.BATCHES_FREEZE) && (
                              <button
                                type="button"
                                className={`kebab-dropdown-item ${batch.isArchived ? 'enable-action' : 'draft-action'}`}
                                onClick={() => openArchiveModal(batch)}
                              >
                                <Icon className={`ti ${batch.isArchived ? 'ti-back-left' : 'ti-archive'}`} />
                                <span className="item-label">{batch.isArchived ? 'Unarchive' : 'Archive'} Batch</span>
                              </button>
                            )}
                            {can(PERMS.BATCHES_FREEZE) && !batch.isArchived && (
                              <button
                                type="button"
                                className={`kebab-dropdown-item ${batch.isFrozen ? 'enable-action' : 'draft-action'}`}
                                onClick={() => openFreezeModal(batch)}
                              >
                                <Icon className={`ti ${batch.isFrozen ? 'ti-unlock' : 'ti-lock'}`} />
                                <span className="item-label">{batch.isFrozen ? 'Unfreeze' : 'Freeze'} Batch</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            )}
          </table>

          <div className="pagination-container">
            <div className="pagination-info">
              <span>
                Showing {showingStart} to {showingEnd} of {totalBatches} entries
              </span>
              <Select
                className="page-size-select"
                value={pageSize}
                onChange={(event) => {
                  setPageSize(Number(event.target.value));
                  setCurrentPage(1);
                }}
              >
                <option value={10}>Show 10</option>
                <option value={20}>Show 20</option>
                <option value={50}>Show 50</option>
                <option value={200}>Show 200</option>
              </Select>
            </div>
            <div className="pagination-controls">
              <button type="button" className="pagination-btn" disabled={safeCurrentPage === 1} onClick={() => setCurrentPage((page) => Math.max(1, page - 1))}>
                <Icon className="ti ti-angle-left" /> Previous
              </button>
              {paginationPages.map((page) => (
                <button
                  key={page}
                  type="button"
                  className={`pagination-btn ${safeCurrentPage === page ? 'active' : ''}`}
                  onClick={() => setCurrentPage(page)}
                >
                  {page}
                </button>
              ))}
              <button
                type="button"
                className="pagination-btn"
                disabled={safeCurrentPage === totalPages}
                onClick={() => setCurrentPage((page) => Math.min(totalPages, page + 1))}
              >
                Next <Icon className="ti ti-angle-right" />
              </button>
            </div>
          </div>
        </div>
      )}

      <div className={`legacy-modal-backdrop ${batchModalOpen ? 'active' : ''}`} onClick={() => setBatchModalOpen(false)}>
        <div className="legacy-modal-dialog legacy-large" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}>
          <div className="legacy-modal-header">
            <h3>{editingBatch ? 'Modify Batch Details' : 'Create New Batch'}</h3>
            <button type="button" className="legacy-modal-close" onClick={() => setBatchModalOpen(false)}>
              <Icon className="ti ti-close" />
            </button>
          </div>
          <form className="batch-modal-form form-modal" noValidate onSubmit={(event) => { event.preventDefault(); saveBatch(); }}>
          <div className="legacy-modal-body">
            <div className="asset-form-section">
              <div className="asset-form-section-title"><Icon className="ti ti-info-circle" /> Basic Details</div>
              <div className="asset-form-grid basic-grid">
                <label className="field-cell">
                  <div className={`float-field ${batchErrors.batchName ? 'has-error' : ''}`}>
                    <input
                      type="text"
                      className="float-control"
                      placeholder=" "
                      value={batchDraft?.batchName || ''}
                      onChange={(event) => updateBatchField('batchName', event.target.value)}
                    />
                    <span className="float-label">Batch Name <span className="req">*</span></span>
                  </div>
                  {batchErrors.batchName && <span className="field-error">{batchErrors.batchName}</span>}
                </label>
                <label className="field-cell">
                  <div className={`float-field ${batchErrors.numberOfStudents ? 'has-error' : ''}`}>
                    <input
                      type="number"
                      min={Math.max(1, batchDraft?.mappedCandidates || 0)}
                      step="1"
                      className="float-control"
                      placeholder=" "
                      value={batchDraft?.numberOfStudents || ''}
                      onChange={(event) => updateBatchField('numberOfStudents', event.target.value)}
                    />
                    <span className="float-label">Number of Students <span className="req">*</span></span>
                  </div>
                  {batchErrors.numberOfStudents
                    ? <span className="field-error">{batchErrors.numberOfStudents}</span>
                    : <span className="field-hint">
                        Maximum seats in this batch{batchDraft?.mappedCandidates ? `; ${batchDraft.mappedCandidates} already taken` : ''}.
                      </span>}
                </label>
                <label className="field-cell full-span">
                  <div className="float-field float-textarea">
                    <textarea
                      className="float-control"
                      placeholder=" "
                      value={batchDraft?.description || ''}
                      onChange={(event) => updateBatchField('description', event.target.value)}
                    />
                    <span className="float-label">Description</span>
                  </div>
                </label>
              </div>
            </div>

            <div className="asset-form-section">
              <div className="asset-form-section-title"><Icon className="ti ti-calendar" /> Schedule</div>
              <div className="asset-form-grid">
                <label className="field-cell">
                  <div className="float-field float-always date-custom">
                    <DateInput
                      type="date"
                      className="float-control"
                      value={batchDraft?.startDate || ''}
                      onChange={(event) => updateBatchField('startDate', event.target.value)}
                      onClick={openDatePicker}
                      onKeyDown={openDatePicker}
                    />
                    <span className="float-label">Commence Date</span>
                    <span className={`date-display ${!batchDraft?.startDate ? 'is-empty' : ''}`}>
                      {batchDraft?.startDate ? formatDateLabel(batchDraft.startDate) : 'Set a Date'}
                    </span>
                  </div>
                </label>
                <label className="field-cell">
                  <div className={`float-field float-always date-custom ${batchErrors.endDate ? 'has-error' : ''}`}>
                    <DateInput
                      type="date"
                      className="float-control"
                      min={batchDraft?.startDate || undefined}
                      value={batchDraft?.endDate || ''}
                      onChange={(event) => updateBatchField('endDate', event.target.value)}
                      onClick={openDatePicker}
                      onKeyDown={openDatePicker}
                    />
                    <span className="float-label">Conclude Date</span>
                    <span className={`date-display ${!batchDraft?.endDate ? 'is-empty' : ''}`}>
                      {batchDraft?.endDate ? formatDateLabel(batchDraft.endDate) : 'Set a Date'}
                    </span>
                  </div>
                  {batchErrors.endDate && <span className="field-error">{batchErrors.endDate}</span>}
                </label>
              </div>
            </div>

            <div className="asset-form-section">
              <div className="asset-form-section-title"><Icon className="ti ti-settings" /> Configuration</div>
              <div className="asset-form-grid config-grid">
                <label className="field-cell">
                  <div className={`float-field float-always ${batchErrors.prepJourneyType ? 'has-error' : ''}`}>
                    <Select
                      className="float-control"
                      value={batchDraft?.prepJourneyType || ''}
                      onChange={(event) => updateBatchField('prepJourneyType', event.target.value)}
                    >
                      <option value="">Select Type</option>
                      {journeyTypeOptions.map((journey) => (
                        <option key={journey} value={journey}>{journey}</option>
                      ))}
                    </Select>
                    <span className="float-label">Prep Journey Type <span className="req">*</span></span>
                  </div>
                  {batchErrors.prepJourneyType && <span className="field-error">{batchErrors.prepJourneyType}</span>}
                </label>
                <label className="field-cell">
                  <div className={`float-field float-always ${batchErrors.prepJourneyYear ? 'has-error' : ''}`}>
                    <Select
                      className="float-control"
                      value={batchDraft?.prepJourneyYear || ''}
                      onChange={(event) => updateBatchField('prepJourneyYear', event.target.value)}
                    >
                      <option value="">Select Year</option>
                      {journeyYears.map((year) => (
                        <option key={year} value={year}>{year}</option>
                      ))}
                    </Select>
                    <span className="float-label">Prep Journey Year <span className="req">*</span></span>
                  </div>
                  {batchErrors.prepJourneyYear && <span className="field-error">{batchErrors.prepJourneyYear}</span>}
                </label>
                <label className="field-cell">
                  <div className={`float-field float-always ${batchErrors.type ? 'has-error' : ''}`}>
                    <Select
                      className="float-control"
                      value={batchDraft?.type || ''}
                      onChange={(event) => {
                        const value = event.target.value;
                        setBatchDraft((current) => ({
                          ...current,
                          type: value,
                          locationId: value === 'OFFLINE' ? current.locationId : '',
                        }));
                        setBatchErrors((current) => {
                          const next = { ...current };
                          delete next.type;
                          if (value !== 'OFFLINE') delete next.locationId;
                          return next;
                        });
                      }}
                    >
                      <option value="">Select Type</option>
                      <option value="OFFLINE">Offline</option>
                      <option value="ONLINE">Online</option>
                    </Select>
                    <span className="float-label">Type <span className="req">*</span></span>
                  </div>
                  {batchErrors.type && <span className="field-error">{batchErrors.type}</span>}
                </label>
                {batchDraft?.type === 'OFFLINE' && (
                  <label className="field-cell">
                    <div className={`float-field float-always ${batchErrors.locationId ? 'has-error' : ''}`}>
                      <Select
                        className="float-control"
                        value={batchDraft?.locationId || ''}
                        onChange={(event) => updateBatchField('locationId', event.target.value)}
                      >
                        <option value="">Select location</option>
                        {locationOptions.map((loc) => (
                          <option key={loc.id} value={loc.id}>{loc.name}</option>
                        ))}
                      </Select>
                      <span className="float-label">Location <span className="req">*</span></span>
                    </div>
                    {batchErrors.locationId
                      ? <span className="field-error">{batchErrors.locationId}</span>
                      : locationsError && <span className="field-error">Locations could not be loaded: {locationsError}</span>}
                  </label>
                )}
              </div>
            </div>

            <div className="asset-form-section">
              <div className="asset-form-section-title"><Icon className="ti ti-alarm-clock" /> Batch Timings <span style={{ fontWeight: 400, textTransform: 'none', letterSpacing: 0 }}>(optional)</span></div>
              {batchDraft?.timings ? (
                <BatchTimingsEditor
                  value={batchDraft.timings}
                  errors={batchErrors.timings}
                  onChange={(next) => updateBatchField('timings', next)}
                />
              ) : null}
            </div>
          </div>
          <div className="legacy-modal-footer">
            <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setBatchModalOpen(false)}>Cancel</button>
            <button type="submit" className="legacy-btn legacy-btn-success" disabled={isSavingBatch}>
              {isSavingBatch ? 'Saving…' : editingBatch ? 'Update Batch' : 'Create Batch'}
            </button>
          </div>
          </form>
        </div>
      </div>

      <ClassTeachersModal
        open={classTeachersOpen}
        onClose={() => setClassTeachersOpen(false)}
        batches={classTeacherBatches}
        isLoading={isClassTeachersLoading}
        error={classTeachersError}
        onRetry={loadClassTeacherBatches}
        canTag={can(PERMS.BATCHES_EDIT)}
        onTagBatch={(batch) => openBatchModal('teachers', batch)}
      />

      <BatchTeachersModal
        open={openModal === 'teachers'}
        batch={focusBatch}
        onClose={closeBatchModal}
        onSaved={(saved) => {
          closeBatchModal();
          setBatches((current) => current.map((batch) => (batch.id === saved.id ? saved : batch)));
          if (classTeachersOpen) loadClassTeacherBatches();
        }}
        showToast={showToast}
        onActionError={showBatchActionError}
      />

      <BatchTimingsModal
        open={openModal === 'timings'}
        batch={focusBatch}
        onClose={closeBatchModal}
        onSaved={(saved) => {
          closeBatchModal();
          setBatches((current) => current.map((batch) => (batch.id === saved.id ? saved : batch)));
        }}
        showToast={showToast}
        onActionError={showBatchActionError}
      />

      <ConcludeDateWarning
        preview={concludeWarning}
        batchName={batchDraft?.batchName}
        busy={isSavingBatch}
        onCancel={() => setConcludeWarning(null)}
        onConfirm={() => saveBatch({ accessConfirmed: true })}
      />

      <BatchCoursesModal
        open={openModal === 'courses'}
        batch={focusBatch}
        onClose={closeBatchModal}
        onChanged={() => refreshBatch(focusBatch.id)}
        showToast={showToast}
        onActionError={showBatchActionError}
      />

      <BatchStudentsModal
        open={openModal === 'students'}
        batch={focusBatch}
        canEdit={can(PERMS.BATCHES_STUDENTS_EDIT)}
        initialAccess={studentsAccess}
        onClose={closeBatchModal}
        onAddStudents={(batch) => openBatchModal('addStudents', batch)}
        onChanged={() => refreshBatch(focusBatch.id)}
        showToast={showToast}
        onActionError={showBatchActionError}
      />

      <AddStudentsModal
        open={openModal === 'addStudents'}
        batch={focusBatch}
        onClose={closeBatchModal}
        onAdded={handleStudentsAdded}
        showToast={showToast}
        onActionError={showBatchActionError}
      />

      <div className={`legacy-modal-backdrop ${attendanceBatch ? 'active' : ''}`} onClick={() => setAttendanceBatch(null)}>
        <div className="legacy-modal-dialog form-modal" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}>
          <div className="legacy-modal-header">
            <h3>View Attendance</h3>
            <button type="button" className="legacy-modal-close" onClick={() => setAttendanceBatch(null)}>
              <Icon className="ti ti-close" />
            </button>
          </div>
          <div className="legacy-modal-body">
            {attendanceBatch ? (
              <>
                <div className="batch-modal-summary">
                  <div className="batch-modal-title">{attendanceBatch.batchName}</div>
                  <div className="batch-modal-subtitle">Select a date to view this batch&apos;s attendance.</div>
                </div>

                <div className="asset-form-section">
                  <div className="asset-form-section-title"><Icon className="ti ti-calendar" /> Attendance Date</div>
                  <div className="asset-form-grid">
                    <label className="field-cell">
                      <div className="float-field float-always date-custom">
                        <DateInput
                          type="date"
                          className="float-control"
                          value={attendanceDate}
                          onChange={(event) => setAttendanceDate(event.target.value)}
                          onClick={openDatePicker}
                          onKeyDown={openDatePicker}
                        />
                        <span className="float-label">Date</span>
                        <span className={`date-display ${!attendanceDate ? 'is-empty' : ''}`}>
                          {attendanceDate ? formatDateLabel(attendanceDate) : 'Set a Date'}
                        </span>
                      </div>
                    </label>
                  </div>
                </div>
              </>
            ) : null}
          </div>
          <div className="legacy-modal-footer">
            <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setAttendanceBatch(null)}>Cancel</button>
            <button type="button" className="legacy-btn legacy-btn-success" disabled={!attendanceDate} onClick={confirmViewAttendance}>
              View Attendance
            </button>
          </div>
        </div>
      </div>
      <style>{`
        .legacy-btn:disabled {
          opacity: 0.5;
          cursor: not-allowed;
        }
        .batch-status-dot {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          font-size: 13px;
          font-weight: 600;
          color: var(--ink-2);
        }
        .batch-status-dot .batch-status-dot-mark {
          width: 9px;
          height: 9px;
          border-radius: 50%;
          background: var(--blue-87);
          flex-shrink: 0;
        }
        .batch-status-dot.is-running .batch-status-dot-mark {
          background: #146a62;
        }
        .batch-status-dot.is-running {
          color: var(--success);
        }
        .batch-status-dot.is-upcoming .batch-status-dot-mark {
          background: #0284c7;
        }
        .batch-status-dot.is-upcoming {
          color: var(--info);
        }
        .batch-status-dot.is-frozen .batch-status-dot-mark {
          background: #64748b;
        }
        .batch-status-dot.is-archived {
          color: var(--muted);
        }
        .batch-status-dot.is-archived .batch-status-dot-mark {
          background: #94a3b8;
        }
        .batch-name-link {
          text-decoration: none;
        }
        .batch-name-link:hover {
          color: var(--brand-ink);
          text-decoration: underline;
        }
        .batch-name-container {
          display: flex;
          flex-direction: column;
          align-items: flex-start;
          gap: 2px;
        }
        .batch-name {
          font-weight: 600;
          color: var(--ink);
        }
        .batch-meta-line {
          display: flex;
          align-items: center;
          flex-wrap: wrap;
          gap: 14px;
        }
        .batch-journey-tag {
          font-size: 12px;
          font-weight: 400;
          color: var(--muted);
          display: inline-flex;
          align-items: center;
          gap: 7px;
        }
        .batch-center-dot {
          width: 5px;
          height: 5px;
          border-radius: 50%;
          background: #94a3b8;
          flex-shrink: 0;
        }
        .batch-location-tag {
          font-size: 12px;
          font-weight: 400;
          color: var(--muted);
          display: inline-flex;
          align-items: center;
          gap: 4px;
        }
        .batch-location-tag i {
          color: #94a3b8;
        }
        .batch-location-tag.online {
          color: var(--success);
        }
        .batch-location-tag.online .batch-center-dot {
          background: #146a62;
        }
      `}</style>
    </section>
  );
}
