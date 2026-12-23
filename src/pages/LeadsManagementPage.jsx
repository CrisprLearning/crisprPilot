import React, { useCallback, useMemo, useState, useEffect, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { SEARCH_DEBOUNCE_MS } from '../hooks/useDebouncedValue';
import { listAllCatalog } from '../lib/catalogApi';
import {
  listLeads,
  getLeadStats,
  getLead,
  createLead,
  updateLead,
  addFollowUp,
  changeLeadStatus,
  reassignLead as reassignLeadApi,
  setLeadCatalogItems,
  listAssociates,
  extractApiError,
} from '../lib/leadsApi';
import Icon from '../components/Icon';
import { downloadCsv } from '../lib/reportExport';
import Select from '../components/Select';
import MultiSelectDropdown from '../components/MultiSelectDropdown';
import MoveToInterestModal from '../components/admission/MoveToInterestModal';
import { PERMS } from '../lib/permissions';
import { usePermission } from '../lib/userStore';
import AddFollowUpTaskButton from '../components/tasks/AddFollowUpTaskButton';
import { LeadReferral } from '../components/ReferralPanels';
import PhoneField from '../components/PhoneField';
import { apiFieldErrors } from '../lib/api';
import { formatPhone, mobileProblem, phonePayload, telHref, whatsappDigits } from '../lib/phone';
import { instituteCountryCode, instituteLocale } from '../lib/localisation';
import { formatInstitute, instituteToday } from '../lib/instituteTime';
import './LeadsManagementPage.css';
import { useToast } from '../lib/toast';

function getPageNumbers(currentPage, totalPages) {
  const pages = [];
  if (totalPages <= 7) {
    for (let i = 1; i <= totalPages; i += 1) pages.push(i);
    return pages;
  }
  pages.push(1);
  if (currentPage > 3) pages.push('...');
  const start = Math.max(2, currentPage - 1);
  const end = Math.min(totalPages - 1, currentPage + 1);
  for (let i = start; i <= end; i += 1) pages.push(i);
  if (currentPage < totalPages - 2) pages.push('...');
  pages.push(totalPages);
  return pages;
}

/* ── Lead sources: the value the API stores, and the name the console shows ── */
const sourceConfig = {
  WhatsApp: { label: 'WhatsApp Bot', icon: 'ti-comment-alt' },
  Website: { label: 'Website Form', icon: 'ti-world' },
  Phone: { label: 'Call', icon: 'ti-mobile' },
  Email: { label: 'Email', icon: 'ti-email' },
  'Walk-in': { label: 'Walk-in', icon: 'ti-user' },
  Form: { label: 'Form', icon: 'ti-clipboard' },
  'Social Media': { label: 'Social Media', icon: 'ti-heart' },
};
const sourceOptions = Object.keys(sourceConfig);
// The sources an associate enters by hand; the others arrive on their own.
const manualSources = ['Phone', 'Email', 'Walk-in'];
const sourceLabel = (source) => sourceConfig[source]?.label || source || '-';
const sourceIcon = (source) => sourceConfig[source]?.icon || 'ti-info-alt';

/* ── Preferred Time Slots ── */
const timeSlotOptions = ['Morning (9–12)', 'Afternoon (12–3)', 'Evening (3–6)', 'Night (6–9)', 'Any Time'];

/* ── Preferred Communication ── */
const commOptions = [
  { key: 'Phone Call', icon: 'ti-mobile' },
  { key: 'WhatsApp', icon: 'ti-comment-alt' },
  { key: 'Email', icon: 'ti-email' },
  { key: 'SMS', icon: 'ti-comment' },
  { key: 'In-Person', icon: 'ti-user' },
];

/* ── Interest Levels ── */
const interestConfig = {
  High:    { color: '#146a62', bg: '#e3f5ea', icon: '🔥', label: 'High' },
  Neutral: { color: '#ca8a04', bg: '#fef9c3', icon: '😐', label: 'Neutral' },
  Low:     { color: '#d1174a', bg: '#ffe3ea', icon: '❄️', label: 'Low' },
};

/* ── Status Config ── */
const statusConfig = {
  Received:      { color: '#0284c7', bg: '#e0f2fe' },
  'In Progress': { color: '#ca8a04', bg: '#fef9c3' },
  // Tried and could not get through: still open, still in the follow-up lists.
  'Not Reachable': { color: '#7c3aed', bg: '#ede9fe' },
  Converted:     { color: '#146a62', bg: '#e3f5ea' },
  Lost:          { color: '#d1174a', bg: '#ffe3ea' },
  // The same person as another lead or a student: closed, but not lost.
  Duplicate:     { color: '#475569', bg: '#e2e8f0' },
};
const statusOptions = Object.keys(statusConfig);
// Statuses in which a lead is still being worked.
const OPEN_STATUSES = ['Received', 'In Progress', 'Not Reachable'];
const isOpenStatus = (status) => OPEN_STATUSES.includes(status);
// Status moves forward only; a Lost or Duplicate lead can be re-opened. The
// API sends the same list per lead as `nextStatuses` and enforces it.
const statusTransitions = {
  Received: ['In Progress', 'Not Reachable', 'Duplicate'],
  'In Progress': ['Converted', 'Lost', 'Not Reachable', 'Duplicate'],
  'Not Reachable': ['In Progress', 'Lost', 'Duplicate'],
  Lost: ['In Progress'],
  Duplicate: ['In Progress'],
  Converted: [],
};
// What a status move is called on a button or menu item.
const moveLabel = (lead, status) => {
  if (status !== 'In Progress') return `Mark as ${status}`;
  if (lead.status === 'Lost') return 'Re-open lead';
  if (lead.status === 'Duplicate') return 'Not a duplicate: re-open';
  if (lead.status === 'Not Reachable') return 'Reached: move to In Progress';
  return 'Move to In Progress';
};
const nextStatusesOf = (lead) => (Array.isArray(lead?.nextStatuses) ? lead.nextStatuses : statusTransitions[lead?.status] || []);
const interestRank = { Low: 0, Neutral: 1, High: 2 };

// 'In Progress' → 'in-progress': the data-tone the table pills colour by.
const toneOf = (value) => String(value || '').toLowerCase().replace(/\s+/g, '-');

/* ── Date helpers (days of the institute's calendar, YYYY-MM-DD) ── */
function todayStr() { return instituteToday(); }

function dateFromToday(days) {
  const d = new Date(`${instituteToday()}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/* ── Suggested next follow-up: High tomorrow, Neutral in 3 days, Low in a week ── */
function nextFollowUpDate(interest) {
  return dateFromToday(interest === 'High' ? 1 : interest === 'Neutral' ? 3 : 7);
}

/* ── How far off a follow-up date is, in words ── */
function followUpInfo(date, today) {
  if (!date) return { label: 'No date set', tone: 'none' };
  const diff = Math.round((new Date(`${date}T00:00:00`) - new Date(`${today}T00:00:00`)) / 86400000);
  if (diff < 0) return { label: `Overdue by ${-diff} day${diff === -1 ? '' : 's'}`, tone: 'overdue' };
  if (diff === 0) return { label: 'Due today', tone: 'today' };
  if (diff === 1) return { label: 'Due tomorrow', tone: 'soon' };
  return { label: `In ${diff} days`, tone: 'later' };
}

/* ── Age of a lead: hours for the first two days, days after that ── */
function leadAge(createdAt) {
  const ms = createdAt ? Math.max(0, Date.now() - new Date(createdAt).getTime()) : 0;
  const hours = Math.floor(ms / 3600000);
  const days = Math.floor(hours / 24);
  if (hours < 1) return { days, short: '<1h', long: 'less than an hour ago' };
  if (hours < 48) return { days, short: `${hours}h`, long: `${hours} hour${hours === 1 ? '' : 's'} ago` };
  return { days, short: `${days}d`, long: `${days} days ago` };
}

/* ── Admission workflow: Interest Pool > Shortlist Pool > Selection Pool ── */
const admissionStage = (pool) => ({ interest: 1, shortlist: 2, selection: 3 }[pool] || 1);
// The colour of an application's current status, from the fields the API sends.
function admissionTone(admission) {
  if (admission.status === 'rejected') return 'rejected';
  if (admission.pool === 'selection') return 'done';
  if (admission.pool === 'shortlist') return /invite/i.test(admission.statusLabel || '') ? 'waiting' : 'progress';
  return 'new';
}

function isActiveCatalogItem(item) {
  const status = item?.status;
  return status === 1 || status === '1' || status === true || String(status).toLowerCase() === 'active';
}

/* ── Map server lead → UI lead shape (preserve original UI fields) ── */
function adaptLead(srv) {
  if (!srv) return srv;
  return {
    ...srv,
    // UI uses `associate` (display name) — server returns `associateName` + `associateId`
    associate: srv.associateName || srv.associate || '',
    associateId: srv.associateId || srv.associate_id || '',
    catalogItems: Array.isArray(srv.catalogItems) ? srv.catalogItems : [],
    timeline: Array.isArray(srv.timeline) ? srv.timeline : [],
    preferredTimeSlot: srv.preferredTimeSlot ?? '',
    preferredComm: srv.preferredComm ?? '',
    description: srv.description ?? '',
    nextFollowUp: srv.nextFollowUp || '',
    // lastFollowUpAt may come from server (list endpoint omits timeline)
    lastFollowUpAt: srv.lastFollowUpAt || null,
  };
}

export default function LeadsManagementPage() {
  const showToast = useToast();
  const { can } = usePermission();
  // Moving leads into a course's Interest Pool is admissions work.
  const canAdmit = can(PERMS.ADMISSIONS_EDIT);
  const [searchParams, setSearchParams] = useSearchParams();
  const [leads, setLeads] = useState([]);
  // Leads ticked for a bulk action, by id; they stay ticked across pages.
  const [picked, setPicked] = useState(() => new Map());
  const [admitLeads, setAdmitLeads] = useState(null);   // leads being moved to an Interest Pool
  const [associates, setAssociates] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [interestFilter, setInterestFilter] = useState('all');
  const [associateFilter, setAssociateFilter] = useState('all');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [dateFilter, setDateFilter] = useState('');      // '' = no filter, 'today', 'tomorrow', 'overdue' or 'range'
  const [rangeFrom, setRangeFrom] = useState('');
  const [rangeTo, setRangeTo] = useState('');
  const rangeInverted = Boolean(rangeFrom && rangeTo && rangeFrom > rangeTo);
  const [followUpMenuOpen, setFollowUpMenuOpen] = useState(false);
  const followUpRef = useRef(null);

  // Sorting — server-side. Age sorts by when the lead was created.
  const [sortBy, setSortBy] = useState('createdAt');
  const [sortDir, setSortDir] = useState('desc');

  // Pagination — server-side
  const [currentPage, setCurrentPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(20);
  const [totalItems, setTotalItems] = useState(0);
  const [totalPages, setTotalPages] = useState(1);

  // Loading / error
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [isSaving, setIsSaving] = useState(false);
  // Two clicks delivered in the same tick both read `isSaving` as false; a ref stops the second.
  const savingRef = useRef(false);
  const [isExporting, setIsExporting] = useState(false);

  // Stats (from server)
  const [stats, setStats] = useState({ total: 0, received: 0, inProgress: 0, notReachable: 0, converted: 0, lost: 0, duplicate: 0 });

  // Modals
  const [selectedLead, setSelectedLead] = useState(null);
  const [editingLead, setEditingLead] = useState(null);
  // What is wrong with the lead form's phone (typed, or the API's 422 on `phone` / `countryCode`).
  const [leadPhoneError, setLeadPhoneError] = useState('');
  const editingLeadKey = editingLead ? (editingLead.id ?? 'new') : null;
  useEffect(() => { setLeadPhoneError(''); }, [editingLeadKey]);
  const [reassignLead, setReassignLead] = useState(null);
  // Marking a lead Converted (needs the course bought), Lost or Not Reachable
  // (optional note) or Duplicate (optionally of which lead or student)
  const [statusDialog, setStatusDialog] = useState(null);   // { lead, status, course, note, duplicateType, duplicateId, error }
  // Interest raised: offer the sooner follow-up date that goes with it
  const [interestPrompt, setInterestPrompt] = useState(null); // { lead, interest, date }

  // Follow-up form state
  const [followUpText, setFollowUpText] = useState('');
  const [followUpInterest, setFollowUpInterest] = useState('Neutral');
  const [followUpNextDate, setFollowUpNextDate] = useState('');
  const [noteError, setNoteError] = useState('');
  const [timelineFilter, setTimelineFilter] = useState('all'); // 'all' | 'notes'

  // Dropdown
  const [activeDropdown, setActiveDropdown] = useState(null);

  // Catalog items a lead can be mapped to (GET /admin/catalog/list)
  const [catalogItems, setCatalogItems] = useState([]);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState(null);

  useEffect(() => {
    const handleClick = () => setActiveDropdown(null);
    document.addEventListener('click', handleClick);
    return () => document.removeEventListener('click', handleClick);
  }, []);

  useEffect(() => {
    if (!followUpMenuOpen) return undefined;
    const handleClick = (event) => {
      if (followUpRef.current && !followUpRef.current.contains(event.target)) setFollowUpMenuOpen(false);
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [followUpMenuOpen]);

  // Escape closes the lead drawer, unless a dialog is open on top of it.
  const closeLeadRef = useRef(() => {});
  const drawerIsTop = Boolean(selectedLead) && !editingLead && !reassignLead && !statusDialog && !interestPrompt;
  useEffect(() => {
    if (!drawerIsTop) return undefined;
    const onKey = (event) => {
      if (event.key === 'Escape' && !document.querySelector('.ui-select-menu, .msd-panel')) closeLeadRef.current();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [drawerIsTop]);

  const followUpLabel = useMemo(() => {
    const short = (value) => {
      const d = new Date(`${value}T00:00:00`);
      return Number.isNaN(d.getTime()) ? '' : `${d.getDate()} ${d.toLocaleString('en-US', { month: 'short' })}`;
    };
    if (dateFilter === 'today') return 'Follow-up: Today';
    if (dateFilter === 'tomorrow') return 'Follow-up: Tomorrow';
    if (dateFilter === 'overdue') return 'Follow-up: Overdue';
    if (dateFilter === 'range') {
      if (rangeFrom && rangeTo) return `${short(rangeFrom)} – ${short(rangeTo)}`;
      if (rangeFrom) return `From ${short(rangeFrom)}`;
      if (rangeTo) return `Until ${short(rangeTo)}`;
      return 'Date range';
    }
    return 'Any follow-up date';
  }, [dateFilter, rangeFrom, rangeTo]);

  // ── Resolve associate filter (selected by name in UI) → associateId for the API
  const associateIdFilter = useMemo(() => {
    if (associateFilter === 'all') return '';
    const found = associates.find(a => a.name === associateFilter);
    return found?.id || '';
  }, [associateFilter, associates]);

  // ── Debounced search query
  const [debouncedSearch, setDebouncedSearch] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchQuery.trim()), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [searchQuery]);

  // ── Everything that decides which leads are listed, and in what order.
  // The export sends the same, so it downloads what the table shows.
  const listParams = useMemo(() => ({
    q: debouncedSearch,
    status: statusFilter !== 'all' ? statusFilter : '',
    interest: interestFilter !== 'all' ? interestFilter : '',
    associateId: associateIdFilter,
    source: sourceFilter !== 'all' ? sourceFilter : '',
    // A range typed back to front is read the right way round.
    ...(dateFilter === 'range' ? (rangeInverted ? { followUpFrom: rangeTo, followUpTo: rangeFrom } : { followUpFrom: rangeFrom, followUpTo: rangeTo }) : {}),
    ...(dateFilter && dateFilter !== 'range' ? { followUp: dateFilter, today: todayStr() } : {}),
    sortBy,
    sortDir,
  }), [debouncedSearch, statusFilter, interestFilter, associateIdFilter, sourceFilter, dateFilter, rangeFrom, rangeTo, rangeInverted, sortBy, sortDir]);

  // ── Server-side list fetch
  // `quiet` refreshes the rows in place, without the loading skeleton.
  const reloadLeads = useCallback(async (signal = { cancelled: false }, { quiet = false } = {}) => {
    if (!quiet) setIsLoading(true);
    setLoadError(null);
    try {
      const { items, meta } = await listLeads({ page: currentPage, size: rowsPerPage, ...listParams });
      if (signal.cancelled) return;
      setLeads(items.map(adaptLead));
      setTotalItems(Number(meta.total ?? items.length));
      setTotalPages(Number(meta.totalPages ?? Math.max(1, Math.ceil((meta.total ?? items.length) / rowsPerPage))));
    } catch (err) {
      if (signal.cancelled || quiet) return;
      const msg = extractApiError(err, 'Failed to load leads.');
      setLoadError(msg);
      setLeads([]);
      setTotalItems(0);
      setTotalPages(1);
      showToast('error', 'Load Error', msg);
    } finally {
      if (!signal.cancelled) setIsLoading(false);
    }
  }, [currentPage, rowsPerPage, listParams, showToast]);

  // Admission stages change on another screen (and for other people), so the
  // rows are read again whenever this tab is looked at again.
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === 'visible') reloadLeads({ cancelled: false }, { quiet: true }); };
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    return () => { document.removeEventListener('visibilitychange', refresh); window.removeEventListener('focus', refresh); };
  }, [reloadLeads]);

  const reloadStats = useCallback(async () => {
    try {
      const s = await getLeadStats();
      setStats({
        total: Number(s.total) || 0,
        received: Number(s.received) || 0,
        inProgress: Number(s.inProgress) || 0,
        notReachable: Number(s.notReachable) || 0,
        converted: Number(s.converted) || 0,
        lost: Number(s.lost) || 0,
        duplicate: Number(s.duplicate) || 0,
      });
    } catch (err) {
      // Stats are non-critical; surface silently.
      // eslint-disable-next-line no-console
      console.warn('Failed to load lead stats:', extractApiError(err));
    }
  }, []);

  // Reset to page 1 whenever filters/search change
  useEffect(() => {
    setCurrentPage(1);
  }, [listParams]);

  // Fetch leads when filters/page change
  useEffect(() => {
    const signal = { cancelled: false };
    reloadLeads(signal);
    return () => { signal.cancelled = true; };
  }, [reloadLeads]);

  const loadCatalog = useCallback(async () => {
    setCatalogLoading(true);
    setCatalogError(null);
    try {
      setCatalogItems(await listAllCatalog({ sortBy: 'title', sortOrder: 'ASC' }));
    } catch (err) {
      const message = extractApiError(err, 'Failed to load the catalog.');
      setCatalogError(message);
      showToast('error', 'Load Error', message);
    } finally {
      setCatalogLoading(false);
    }
  }, [showToast]);

  useEffect(() => { loadCatalog(); }, [loadCatalog]);

  // Fetch associates + initial stats once
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const list = await listAssociates();
        if (!cancelled) setAssociates(list.filter(a => a.active !== false));
      } catch (err) {
        if (!cancelled) showToast('error', 'Load Error', extractApiError(err, 'Failed to load associates.'));
      }
    })();
    reloadStats();
    return () => { cancelled = true; };
  }, [reloadStats, showToast]);

  // Associate names available in the filter dropdown (from the associates list, not just current page)
  const uniqueAssociates = useMemo(
    () => associates.map(a => a.name).sort(),
    [associates]
  );

  // The list is already server-paginated — render `leads` directly
  const paginated = leads;
  const today = todayStr();

  // ── Mutation helpers ──
  const applyLeadUpdate = useCallback((updated) => {
    if (!updated) return;
    const adapted = adaptLead(updated);
    setLeads(c => c.map(l => l.id === adapted.id ? { ...l, ...adapted } : l));
    setSelectedLead(prev => (prev && prev.id === adapted.id ? { ...prev, ...adapted } : prev));
  }, []);

  // ── Handlers ──
  const handleSaveLead = async (e) => {
    e.preventDefault();
    if (isSaving || savingRef.current) return;
    if (!editingLead.name || !editingLead.phone) {
      showToast('error', 'Error', 'Name and phone are required.');
      return;
    }
    const problem = mobileProblem(editingLead.countryCode, editingLead.phone);
    if (problem) {
      setLeadPhoneError(problem);
      showToast('error', 'Check the phone number', problem);
      return;
    }
    // { countryCode: '+971', phone: '501234567' }
    const phonePair = phonePayload(editingLead.countryCode, editingLead.phone, 'phone');
    const isNew = !editingLead.id;
    savingRef.current = true;
    setIsSaving(true);
    try {
      // Resolve associate name → id (the API expects associateId)
      const assoc = associates.find(a => a.name === editingLead.associate);
      const associateId = editingLead.associateId || assoc?.id;
      if (isNew && !associateId) {
        showToast('error', 'Error', 'Please pick an associate.');
        return;
      }
      if (isNew) {
        const payload = {
          name: editingLead.name,
          ...phonePair,
          email: editingLead.email || '',
          source: editingLead.source,
          interest: editingLead.interest,
          status: editingLead.status,
          associateId,
          description: editingLead.description || '',
          catalogItems: editingLead.catalogItems || [],
        };
        await createLead(payload);
        showToast('success', 'Created', 'Lead created successfully.');
      } else {
        const payload = {
          name: editingLead.name,
          ...phonePair,
          email: editingLead.email || '',
          source: editingLead.source,
          interest: editingLead.interest,
          status: editingLead.status,
          ...(associateId ? { associateId } : {}),
          description: editingLead.description || '',
          catalogItems: editingLead.catalogItems || [],
        };
        const updated = await updateLead(editingLead.id, payload);
        applyLeadUpdate(updated);
        showToast('success', 'Saved', 'Lead updated successfully.');
      }
      setEditingLead(null);
      await reloadLeads();
      reloadStats();
    } catch (err) {
      const fieldErrors = apiFieldErrors(err);
      setLeadPhoneError(fieldErrors.phone || fieldErrors.countryCode || '');
      showToast('error', 'Save Failed', extractApiError(err, 'Failed to save lead.'));
    } finally {
      savingRef.current = false;
      setIsSaving(false);
    }
  };

  const handleAddFollowUp = async () => {
    if (!selectedLead) return;
    if (!followUpText.trim()) { setNoteError('Write the note before saving.'); return; }
    if (!followUpNextDate) { setNoteError('Next follow-up date is required with every note.'); return; }
    setNoteError('');
    setIsSaving(true);
    try {
      const updated = await addFollowUp(selectedLead.id, {
        text: followUpText.trim(),
        interest: followUpInterest,
        nextFollowUp: followUpNextDate,
      });
      applyLeadUpdate(updated);
      setFollowUpText('');
      setFollowUpNextDate(nextFollowUpDate(followUpInterest));
      showToast('success', 'Note Added', 'The note and next follow-up date are saved.');
      reloadStats();
    } catch (err) {
      const message = extractApiError(err, 'Failed to add the note.');
      setNoteError(message);
      showToast('error', 'Save Failed', message);
    } finally {
      setIsSaving(false);
    }
  };

  // Resolves true when the status was changed.
  const handleStatusChange = async (leadId, newStatus, extra = {}) => {
    try {
      const updated = await changeLeadStatus(leadId, newStatus, extra);
      applyLeadUpdate(updated);
      showToast('success', 'Status Updated', `Lead marked as ${newStatus}.`);
      reloadStats();
      return true;
    } catch (err) {
      showToast('error', 'Update Failed', extractApiError(err, 'Failed to change status.'));
      return false;
    }
  };

  // Converted needs the course bought, Lost and Not Reachable take a note and
  // Duplicate can say what it duplicates, so these ask first; the other
  // moves happen at once.
  const requestStatusChange = (lead, newStatus) => {
    if (!lead || !newStatus || newStatus === lead.status) return;
    if (['Converted', 'Lost', 'Not Reachable', 'Duplicate'].includes(newStatus)) {
      setStatusDialog({ lead, status: newStatus, course: '', note: '', duplicateType: 'lead', duplicateId: '', error: '' });
      return;
    }
    handleStatusChange(lead.id, newStatus);
  };

  const confirmStatusDialog = async () => {
    if (!statusDialog) return;
    const { lead, status, course, note } = statusDialog;
    if (status === 'Converted' && !course) {
      setStatusDialog({ ...statusDialog, error: 'Select the course or program the lead bought.' });
      return;
    }
    // What it duplicates is optional; when an ID is typed it must be a number.
    const duplicateId = String(statusDialog.duplicateId || '').trim();
    if (status === 'Duplicate' && duplicateId && !/^\d+$/.test(duplicateId)) {
      setStatusDialog({ ...statusDialog, error: `Enter the ${statusDialog.duplicateType === 'student' ? 'student' : 'lead'} ID as a number, or leave it empty.` });
      return;
    }
    if (status === 'Duplicate' && statusDialog.duplicateType === 'lead' && duplicateId === String(lead.id)) {
      setStatusDialog({ ...statusDialog, error: 'A lead cannot be a duplicate of itself.' });
      return;
    }
    if (savingRef.current) return;
    savingRef.current = true;
    setIsSaving(true);
    try {
      const done = await handleStatusChange(lead.id, status, {
        convertedCourse: status === 'Converted' ? course : '',
        note: note.trim(),
        ...(status === 'Duplicate' && duplicateId ? { duplicateOf: { type: statusDialog.duplicateType, id: Number(duplicateId) } } : {}),
      });
      if (done) setStatusDialog(null);
    } finally {
      savingRef.current = false;
      setIsSaving(false);
    }
  };

  // Show the new interest at once, undo on failure. `nextFollowUp` moves the
  // follow-up date along with it.
  const saveInterest = async (lead, interest, nextFollowUp) => {
    applyLeadUpdate({ ...lead, interest, ...(nextFollowUp ? { nextFollowUp } : {}) });
    try {
      const updated = await updateLead(lead.id, { interest, ...(nextFollowUp ? { nextFollowUp } : {}) });
      applyLeadUpdate(updated);
      showToast('success', 'Interest Updated', `${lead.name} marked as ${interest} interest.`);
    } catch (err) {
      applyLeadUpdate(lead);
      showToast('error', 'Update Failed', extractApiError(err, 'Failed to change interest.'));
    }
  };

  // A raised interest calls for a sooner follow-up: suggest the date, and let
  // the associate keep the one already set.
  const handleInterestChange = (lead, interest) => {
    if (!interest || interest === lead.interest) return;
    if (interestRank[interest] > interestRank[lead.interest]) {
      setInterestPrompt({ lead, interest, date: nextFollowUpDate(interest) });
      return;
    }
    saveInterest(lead, interest);
  };

  const handleReassign = async (assocName) => {
    const target = reassignLead;
    if (!target) return;
    if (target.associate === assocName) { setReassignLead(null); return; }
    const assoc = associates.find(a => a.name === assocName);
    if (!assoc) { showToast('error', 'Error', 'Associate not found.'); return; }
    try {
      const updated = await reassignLeadApi(target.id, assoc.id);
      applyLeadUpdate(updated);
      showToast('success', 'Reassigned', `Lead reassigned to ${assocName}.`);
    } catch (err) {
      showToast('error', 'Reassign Failed', extractApiError(err, 'Failed to reassign lead.'));
    } finally {
      setReassignLead(null);
    }
  };

  // Move the next follow-up date on its own, from the drawer.
  const handleFollowUpDateChange = async (date) => {
    if (!selectedLead || !date || date === selectedLead.nextFollowUp) return;
    const previous = selectedLead;
    applyLeadUpdate({ ...previous, nextFollowUp: date });
    try {
      applyLeadUpdate(await updateLead(previous.id, { nextFollowUp: date }));
      showToast('success', 'Follow-up Date Updated', `Next follow-up is ${formatDate(date)}.`);
    } catch (err) {
      applyLeadUpdate(previous);
      showToast('error', 'Update Failed', extractApiError(err, 'Failed to change the follow-up date.'));
    }
  };

  // A lead is mapped to any number of active courses and test series. The
  // picker shows each tick at once; the save waits for a pause, so ticking
  // three courses in a row is one change (and one timeline entry), not three.
  const courseSave = useRef({ timer: null, leadId: null, codes: null, before: null });
  const flushCourseSave = useCallback(async () => {
    const { timer, leadId, codes, before } = courseSave.current;
    if (timer) clearTimeout(timer);
    courseSave.current = { timer: null, leadId: null, codes: null, before: null };
    if (leadId === null) return;
    try {
      applyLeadUpdate(await setLeadCatalogItems(leadId, codes));
      showToast('success', 'Courses Updated', codes.length ? `Mapped to ${codes.length} course${codes.length === 1 ? '' : 's'}.` : 'The lead is no longer mapped to a course.');
    } catch (err) {
      applyLeadUpdate(before);
      showToast('error', 'Update Failed', extractApiError(err, 'Failed to map the courses.'));
    }
  }, [applyLeadUpdate, showToast]);

  const handleMapCourses = (codes) => {
    if (!selectedLead) return;
    const pending = courseSave.current;
    if (pending.timer) clearTimeout(pending.timer);
    // `before` is the lead as last saved: what a failed save goes back to.
    const before = pending.leadId === selectedLead.id ? pending.before : selectedLead;
    setSelectedLead({ ...selectedLead, catalogItems: codes });
    courseSave.current = { leadId: selectedLead.id, codes, before, timer: setTimeout(flushCourseSave, 900) };
  };

  // Closing the drawer saves a pending course change straight away.
  const closeLeadDetail = () => {
    if (courseSave.current.leadId !== null) flushCourseSave();
    setSelectedLead(null);
  };

  closeLeadRef.current = closeLeadDetail;

  // Debounce timer for inline preference edits
  const fieldSaveTimers = useRef({});
  const updateLeadField = (field, value) => {
    if (!selectedLead) return;
    // Optimistic local update
    setSelectedLead(prev => ({ ...prev, [field]: value }));
    // Debounce save per field
    const key = `${selectedLead.id}:${field}`;
    if (fieldSaveTimers.current[key]) clearTimeout(fieldSaveTimers.current[key]);
    fieldSaveTimers.current[key] = setTimeout(async () => {
      try {
        const updated = await updateLead(selectedLead.id, { [field]: value });
        applyLeadUpdate(updated);
      } catch (err) {
        showToast('error', 'Update Failed', extractApiError(err, 'Failed to save preference.'));
      }
    }, 400);
  };

  const openLeadDetail = async (lead) => {
    // Open immediately with what we already have, then fetch the full lead (with timeline) in background
    setSelectedLead({ ...lead, timeline: lead.timeline || [] });
    setFollowUpText('');
    setFollowUpInterest(lead.interest || 'Neutral');
    setFollowUpNextDate(nextFollowUpDate(lead.interest || 'Neutral'));
    setNoteError('');
    setTimelineFilter('all');
    setActiveDropdown(null);
    try {
      const full = await getLead(lead.id);
      if (full) setSelectedLead(adaptLead(full));
    } catch (err) {
      showToast('error', 'Load Error', extractApiError(err, 'Failed to load lead details.'));
    }
  };

  const togglePick = (lead) => setPicked((cur) => {
    const next = new Map(cur);
    if (next.has(lead.id)) next.delete(lead.id); else next.set(lead.id, lead);
    return next;
  });

  const togglePage = (checked) => setPicked((cur) => {
    const next = new Map(cur);
    leads.forEach((lead) => { if (checked) next.set(lead.id, lead); else next.delete(lead.id); });
    return next;
  });

  // What the server did with a Move to Interest Pool: who went in, who was skipped and why.
  const onAdmitted = ({ course, added, failed }) => {
    setAdmitLeads(null);
    setPicked(new Map());
    if (added.length > 0) {
      showToast('success', `${added.length} lead${added.length === 1 ? '' : 's'} moved to the Interest Pool`, course.title);
    }
    failed.slice(0, 3).forEach((f) => showToast('error', 'Not moved', f.message));
    if (failed.length > 3) showToast('error', 'Not moved', `${failed.length - 3} more were skipped.`);
    reloadLeads();
    if (selectedLead && added.some((a) => a.leadId === selectedLead.id)) openLeadDetail(selectedLead);
  };

  // /leads-management?lead=<id> opens that lead's work sheet (the Admission Workflow links here).
  const leadParam = Number(searchParams.get('lead')) || null;
  useEffect(() => {
    if (!leadParam) return;
    let cancelled = false;
    getLead(leadParam)
      .then((full) => { if (!cancelled && full) openLeadDetail(adaptLead(full)); })
      .catch((err) => { if (!cancelled) showToast('error', 'Load Error', extractApiError(err, 'That lead could not be opened.')); })
      .finally(() => {
        if (cancelled) return;
        const next = new URLSearchParams(searchParams);
        next.delete('lead');
        setSearchParams(next, { replace: true });
      });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leadParam]);

  const openNewLead = () => {
    const first = associates[0];
    setEditingLead({
      name: '', countryCode: instituteCountryCode(), phone: '', email: '', source: 'Phone',
      interest: 'Neutral', status: 'Received',
      associate: first?.name || '',
      associateId: first?.id || '',
      description: '',
      catalogItems: [],
      nextFollowUp: nextFollowUpDate('Neutral'),
      preferredTimeSlot: '', preferredComm: '',
    });
  };

  // Sort by a column: a second click on the same one flips the direction.
  const toggleSort = (column, firstDir) => {
    if (sortBy === column) setSortDir((dir) => (dir === 'asc' ? 'desc' : 'asc'));
    else { setSortBy(column); setSortDir(firstDir); }
  };
  const sortIcon = (column) => (sortBy !== column ? 'ti-exchange-vertical' : sortDir === 'asc' ? 'ti-arrow-up' : 'ti-arrow-down');

  const hasFilters = Boolean(searchQuery || dateFilter) || [statusFilter, interestFilter, associateFilter, sourceFilter].some((f) => f !== 'all');
  const clearFilters = () => {
    setSearchQuery('');
    setStatusFilter('all');
    setInterestFilter('all');
    setAssociateFilter('all');
    setSourceFilter('all');
    setDateFilter('');
    setRangeFrom('');
    setRangeTo('');
  };

  // ── CSV export: every lead the current filters match, in the table's order
  // and with the table's columns, plus the number of notes on each.
  const handleExport = async () => {
    setIsExporting(true);
    try {
      const all = [];
      let page = 1;
      let pages = 1;
      do {
        const { items, meta } = await listLeads({ page, size: 100, ...listParams });
        all.push(...items.map(adaptLead));
        pages = Number(meta.totalPages) || 1;
        page += 1;
      } while (page <= pages);

      if (all.length === 0) { showToast('info', 'Nothing to Export', 'No leads match the current filters.'); return; }
      downloadCsv(`leads-${todayStr()}.csv`, {
        columns: ['Lead Name', 'Mobile', 'Source', 'Status', 'Interest', 'Associate', 'Mapped Course', 'Age of Lead', 'Next Follow-up Date', 'Notes Count'].map((label) => ({ label })),
        rows: all.map((lead) => [
          lead.name || '',
          formatPhone(lead, 'phone'),
          sourceLabel(lead.source),
          lead.status || '',
          lead.interest || '',
          lead.associate || '',
          (lead.mappedCourses || []).map((course) => course.title).join('; '),
          leadAge(lead.createdAt).short,
          lead.nextFollowUp || '',
          Number(lead.notesCount) || 0,
        ]),
      });
      showToast('success', 'Exported', `${all.length} lead${all.length === 1 ? '' : 's'} exported.`);
    } catch (err) {
      showToast('error', 'Export Failed', extractApiError(err, 'Failed to export leads.'));
    } finally {
      setIsExporting(false);
    }
  };

  // A follow-up day (YYYY-MM-DD) is written as that calendar day; a moment on the institute's clock.
  const formatDate = (d) => {
    if (!d) return '-';
    const day = /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(`${d}T00:00:00Z`) : null;
    if (day) return Number.isNaN(day.getTime()) ? d : day.toLocaleDateString(instituteLocale(), { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
    return formatInstitute(new Date(d).getTime(), { day: '2-digit', month: 'short', year: 'numeric' }) || d;
  };
  const formatDateTime = (d) => { if (!d) return '-'; return formatInstitute(new Date(d).getTime(), { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) || d; };

  const catalogMap = useMemo(() => {
    const m = {};
    catalogItems.forEach(c => { m[c.code] = c; });
    return m;
  }, [catalogItems]);

  // Only active catalog items can be mapped to a lead.
  const activeCatalog = useMemo(() => catalogItems.filter(isActiveCatalogItem), [catalogItems]);
  // The code is part of the label: several catalog items share a title.
  const catalogOptionLabel = (ci) => [ci.title || ci.code, ci.typeText, ci.title ? ci.code : null].filter(Boolean).join(' · ');

  return (
    <div className="container-fluid data-table-page">
      {admitLeads && (
        <MoveToInterestModal
          leads={admitLeads}
          onClose={() => setAdmitLeads(null)}
          onDone={onAdmitted}
          onError={(message) => showToast('error', 'Not moved', message)}
        />
      )}

      {/* Page Header */}
      <div className="leads-page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '25px', padding: '20px', background: 'linear-gradient(135deg, #005f73 0%, #005a6b 100%)', borderRadius: '8px', color: 'white' }}>
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="fa fa-bullhorn" /></span>
          <div>
            <h2 style={{ margin: '0 0 8px 0', fontSize: '28px', fontWeight: 600, color: 'white' }}>
              Leads
            </h2>
            <p style={{ margin: 0, opacity: 0.9, fontSize: '14px', color: 'rgba(255,255,255,0.9)' }}>Track incoming leads, assign associates, and manage follow-ups.</p>
          </div>
        </div>
        <div className="leads-page-header-actions" style={{ display: 'flex', gap: '10px' }}>
          <button onClick={handleExport} disabled={isExporting} title="Download the leads the current filters match, as CSV (opens in Excel)" style={{ background: 'rgba(255,255,255,0.15)', color: 'white', border: '1px solid rgba(255,255,255,0.3)', padding: '10px 18px', borderRadius: '6px', fontWeight: 600, cursor: isExporting ? 'wait' : 'pointer', opacity: isExporting ? 0.7 : 1, fontSize: '14px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Icon className="ti ti-export" /> {isExporting ? 'Exporting…' : 'Export Leads'}
          </button>
          <button onClick={openNewLead} style={{ background: '#ffb703', color: '#005f73', border: 'none', padding: '10px 22px', borderRadius: '6px', fontWeight: 700, cursor: 'pointer', fontSize: '14px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Icon className="ti ti-plus" /> Add New Lead
          </button>
        </div>
      </div>

      {/* Stats Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '12px', marginBottom: '24px' }}>
        {[
          { label: 'Total Leads', value: stats.total, icon: 'ti-layers-alt', bg: '#e7f5f7', color: '#005f73' },
          { label: 'Received', value: stats.received, icon: 'ti-import', bg: '#e0f2fe', color: '#075985' },
          { label: 'In Progress', value: stats.inProgress, icon: 'ti-reload', bg: '#fff1c9', color: '#7a4a00' },
          { label: 'Not Reachable', value: stats.notReachable, icon: 'ti-headphone-alt', bg: '#ede9fe', color: '#5b21b6' },
          { label: 'Converted', value: stats.converted, icon: 'ti-check-box', bg: '#e3f5ea', color: '#0d3b2f' },
          { label: 'Lost', value: stats.lost, icon: 'ti-na', bg: '#ffe3ea', color: '#b0123f' },
          // Duplicates are not counted in Total Leads: the same person entered twice.
          { label: 'Duplicate', value: stats.duplicate, icon: 'ti-files', bg: '#e2e8f0', color: '#334155' },
        ].map(s => (
          <div key={s.label} style={{ background: 'white', borderRadius: '8px', padding: '20px', boxShadow: '0 2px 8px rgba(0,0,0,0.06)', display: 'flex', alignItems: 'center', gap: '15px' }}>
            <div style={{ width: '48px', height: '48px', borderRadius: '12px', background: s.bg, color: s.color, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '22px', flexShrink: 0 }}>
              <Icon className={`ti ${s.icon}`} />
            </div>
            <div>
              <div style={{ fontSize: '12px', color: '#64748b', textTransform: 'uppercase', fontWeight: 600, letterSpacing: '0.5px' }}>{s.label}</div>
              <div style={{ fontSize: '26px', fontWeight: 700, color: '#1e293b' }}>{s.value}</div>
            </div>
          </div>
        ))}
      </div>

      {/* Filter Row 1: Search + dropdowns */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '15px', flexWrap: 'wrap', gap: '10px' }}>
          <div style={{ position: 'relative' }}>
            <input type="text" placeholder="Search by name, phone, email..." style={{ padding: '8px 12px 8px 35px', borderRadius: '6px', border: '1px solid #cbd5e1', width: '300px', fontSize: '14px' }} value={searchQuery} onChange={e => { setSearchQuery(e.target.value); setCurrentPage(1); }} />
            <Icon className="ti ti-search" style={{ position: 'absolute', left: '12px', top: '10px', color: '#94a3b8' }} />
          </div>
          <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
            <Select style={selStyle} value={statusFilter} onChange={e => { setStatusFilter(e.target.value); setCurrentPage(1); }}>
              <option value="all">All Status</option>
              {statusOptions.map(s => <option key={s} value={s}>{s}</option>)}
            </Select>
            <Select style={selStyle} value={interestFilter} onChange={e => { setInterestFilter(e.target.value); setCurrentPage(1); }}>
              <option value="all">All Interest</option>
              <option value="High">🔥 High</option>
              <option value="Neutral">😐 Neutral</option>
              <option value="Low">❄️ Low</option>
            </Select>
            <Select style={selStyle} value={associateFilter} onChange={e => { setAssociateFilter(e.target.value); setCurrentPage(1); }}>
              <option value="all">All Associates</option>
              {uniqueAssociates.map(a => <option key={a} value={a}>{a}</option>)}
            </Select>
            <Select style={selStyle} aria-label="Filter by source" value={sourceFilter} onChange={e => { setSourceFilter(e.target.value); setCurrentPage(1); }}>
              <option value="all">All Sources</option>
              {sourceOptions.map(src => <option key={src} value={src}>{sourceLabel(src)}</option>)}
            </Select>
            <div ref={followUpRef} style={{ position: 'relative' }}>
            <button
              type="button"
              aria-haspopup="true"
              aria-expanded={followUpMenuOpen}
              onClick={() => setFollowUpMenuOpen(o => !o)}
              style={{ ...selStyle, display: 'flex', alignItems: 'center', gap: '8px', minWidth: '190px', justifyContent: 'space-between', cursor: 'pointer', borderColor: dateFilter ? '#005f73' : '#cbd5e1' }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}><Icon className="ti ti-calendar" style={{ fontSize: '13px', color: '#64748b' }} />{followUpLabel}</span>
              <Icon className={`ti ti-angle-${followUpMenuOpen ? 'up' : 'down'}`} style={{ fontSize: '12px' }} />
            </button>
            {followUpMenuOpen && (
              <div style={{ position: 'absolute', top: 'calc(100% + 4px)', right: 0, zIndex: 30, minWidth: '230px', background: 'white', border: '1px solid #e2e8f0', borderRadius: '8px', boxShadow: '0 8px 20px rgba(0,0,0,0.12)', overflow: 'hidden' }}>
                {[
                  { key: '', label: 'Any follow-up date' },
                  { key: 'today', label: 'Today' },
                  { key: 'tomorrow', label: 'Tomorrow' },
                  { key: 'overdue', label: 'Overdue' },
                  { key: 'range', label: 'Date range' },
                ].map(f => (
                  <button
                    key={f.key || 'all'}
                    type="button"
                    onClick={() => { setDateFilter(f.key); setCurrentPage(1); if (f.key !== 'range') setFollowUpMenuOpen(false); }}
                    style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', padding: '9px 14px', border: 'none', borderTop: f.key === 'range' ? '1px solid #f1f5f9' : 'none', background: dateFilter === f.key ? '#e0f2f1' : 'white', color: '#334155', fontSize: '13px', textAlign: 'left', cursor: 'pointer', fontWeight: dateFilter === f.key ? 600 : 400 }}
                  >
                    {f.label}
                    {dateFilter === f.key && <Icon className="ti ti-check" style={{ color: '#005f73', fontSize: '12px' }} />}
                  </button>
                ))}
                {dateFilter === 'range' && (
                  <div style={{ display: 'grid', gap: '8px', padding: '10px 14px', borderTop: '1px solid #f1f5f9' }}>
                    <label style={rangeLabelStyle}>From
                      <input type="date" value={rangeFrom} max={rangeTo || undefined} onChange={e => { setRangeFrom(e.target.value); setCurrentPage(1); }} style={rangeInputStyle} />
                    </label>
                    <label style={rangeLabelStyle}>To
                      <input type="date" value={rangeTo} min={rangeFrom || undefined} onChange={e => { setRangeTo(e.target.value); setCurrentPage(1); }} style={rangeInputStyle} />
                    </label>
                    {rangeInverted && (
                      <span role="status" style={{ fontSize: '12px', color: '#b45309' }}>"From" is after "To", so the dates between the two are shown.</span>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
          {hasFilters && (
            <button type="button" onClick={() => { clearFilters(); setCurrentPage(1); }} style={{ padding: '3px 10px', borderRadius: '20px', border: '1px solid #ffd6df', background: '#ffe3ea', color: '#d1174a', fontSize: '12px', cursor: 'pointer', fontWeight: 600 }}>
              <Icon className="ti ti-close" style={{ fontSize: '10px' }} /> Clear filters
            </button>
          )}
          </div>
        </div>

        {picked.size > 0 && (
          <div className="lm-bulk" role="toolbar" aria-label="Actions for the selected leads">
            <strong>{picked.size} lead{picked.size === 1 ? '' : 's'} selected</strong>
            <button type="button" className="legacy-btn legacy-btn-primary" onClick={() => setAdmitLeads([...picked.values()])}>
              <Icon className="ti ti-direction-alt" /> Move to Interest Pool
            </button>
            <button type="button" className="lm-bulk-clear" onClick={() => setPicked(new Map())}>Clear selection</button>
          </div>
        )}

        {/* Table */}
        <div className="students-table-container lm-table-wrap">
          <table className={`students-table lm-table ${isLoading ? 'thead-loading' : ''}`}>
            {/* Fixed column shares: the table always fits its container, and
                long values wrap or shorten inside their own column. */}
            <colgroup>
              {canAdmit && <col style={{ width: '38px' }} />}
              <col style={{ width: '18%' }} />
              <col style={{ width: '9.5%' }} />
              <col style={{ width: '9.5%' }} />
              <col style={{ width: '11.5%' }} />
              <col style={{ width: '12%' }} />
              <col style={{ width: '11%' }} />
              <col style={{ width: '11%' }} />
              <col style={{ width: '5.5%' }} />
              <col style={{ width: '9.5%' }} />
              <col style={{ width: '48px' }} />
            </colgroup>
            <thead>
              <tr>
                {canAdmit && (
                  <th style={{ textAlign: 'center' }}>
                    <input type="checkbox" aria-label="Select all leads on this page" checked={paginated.length > 0 && paginated.every((lead) => picked.has(lead.id))} disabled={paginated.length === 0} onChange={(e) => togglePage(e.target.checked)} />
                  </th>
                )}
                <th>Lead Name</th>
                <th>Mobile</th>
                <th>Source</th>
                <th style={{ textAlign: 'center' }}>Status</th>
                <th style={{ textAlign: 'center' }}>Interest</th>
                <th>Associate</th>
                <th>Mapped Course</th>
                <th style={{ textAlign: 'center' }} aria-sort={sortBy === 'createdAt' ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}>
                  <button type="button" className="lm-sort" title={sortBy === 'createdAt' && sortDir === 'desc' ? 'Newest first. Click for oldest first' : 'Click for newest first'} onClick={() => toggleSort('createdAt', 'asc')}>
                    Age <Icon className={`ti ${sortIcon('createdAt')}`} />
                  </button>
                </th>
                <th aria-sort={sortBy === 'nextFollowUp' ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}>
                  <button type="button" className="lm-sort" title="Sort by next follow-up date" onClick={() => toggleSort('nextFollowUp', 'asc')}>
                    Next Follow‑up <Icon className={`ti ${sortIcon('nextFollowUp')}`} />
                  </button>
                </th>
                <th style={{ textAlign: 'center' }}><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            {isLoading ? (
            <tbody>
              {Array.from({ length: 8 }, (_, i) => (
                <tr key={`sk-${i}`}>
                  {Array.from({ length: canAdmit ? 11 : 10 }, (_, j) => (
                    <td key={j}><div className="table-skeleton medium" /></td>
                  ))}
                </tr>
              ))}
            </tbody>
            ) : (
            <tbody>
              {paginated.map((lead) => {
                const age = leadAge(lead.createdAt);
                const nextStatuses = nextStatusesOf(lead);
                const isOpen = isOpenStatus(lead.status);
                const overdue = isOpen && lead.nextFollowUp && lead.nextFollowUp < today;
                return (
                  <tr key={lead.id} style={{ borderBottom: '1px solid #e2e8f0', transition: 'background 0.15s' }} className="lm-tr-hover">
                    {canAdmit && (
                      <td style={{ ...tdStyle, textAlign: 'center' }}>
                        <input type="checkbox" aria-label={`Select ${lead.name}`} checked={picked.has(lead.id)} onChange={() => togglePick(lead)} />
                      </td>
                    )}
                    <td style={tdStyle}>
                      <button
                        type="button"
                        className="name-link lm-name"
                        title={`View details: ${lead.name}`}
                        onClick={(e) => { e.stopPropagation(); openLeadDetail(lead); }}
                      >
                        {lead.name}
                      </button>
                      {lead.email && <span className="lm-sub" title={lead.email}>{lead.email}</span>}
                      {(lead.admissions || []).map((a) => (
                        <Link
                          key={a.applicationId}
                          className="lm-admission"
                          to={`/admission-workflow?courseId=${a.courseId}&pool=${a.pool}`}
                          title={`Admission for ${a.courseTitle}: ${a.poolLabel} (stage ${admissionStage(a.pool)} of 3), ${a.statusLabel}. Open in Admission Workflow`}
                        >
                          <span className="lm-admission-stage">
                            <Icon className="ti ti-direction-alt" /> {a.poolLabel}
                            <span className="lm-admission-steps" aria-hidden="true">
                              {[1, 2, 3].map((step) => <i key={step} className={step <= admissionStage(a.pool) ? 'is-on' : ''} />)}
                            </span>
                          </span>
                          <span className={`lm-admission-status is-${admissionTone(a)}`}>{a.statusLabel}</span>
                          <span className="lm-admission-course">{a.courseTitle}</span>
                        </Link>
                      ))}
                    </td>
                    <td style={{ ...tdStyle, whiteSpace: 'nowrap' }}>{formatPhone(lead, 'phone')}</td>
                    <td style={tdStyle}>
                      <span className="lm-source"><Icon className={`ti ${sourceIcon(lead.source)}`} />{sourceLabel(lead.source)}</span>
                    </td>
                    <td style={{ ...tdStyle, textAlign: 'center' }}>
                      {nextStatuses.length > 0 ? (
                        <Select
                          className="lead-pill"
                          tone={toneOf(lead.status)}
                          aria-label={`Status for ${lead.name}`}
                          title="Change status"
                          value={lead.status}
                          onChange={(e) => requestStatusChange(lead, e.target.value)}
                        >
                          {[lead.status, ...nextStatuses].map((st) => <option key={st} value={st}>{st}</option>)}
                        </Select>
                      ) : (
                        <span className="ld-pill" title={lead.convertedCourse ? `Bought: ${lead.convertedCourse.title}` : 'Final status'} style={{ background: (statusConfig[lead.status] || {}).bg, color: (statusConfig[lead.status] || {}).color }}>{lead.status}</span>
                      )}
                    </td>
                    <td style={{ ...tdStyle, textAlign: 'center' }}>
                      <Select
                        className="lead-pill"
                        tone={toneOf(lead.interest)}
                        aria-label={`Interest for ${lead.name}`}
                        title="Change interest"
                        value={lead.interest}
                        onChange={(e) => handleInterestChange(lead, e.target.value)}
                      >
                        {Object.entries(interestConfig).map(([key, cfg]) => <option key={key} value={key}>{cfg.icon} {cfg.label}</option>)}
                      </Select>
                    </td>
                    <td style={tdStyle}>
                      <button type="button" className="ld-link lm-associate" title={`${lead.associate || 'Unassigned'}. Click to reassign`} onClick={() => setReassignLead(lead)}>
                        {lead.associate || 'Unassigned'}
                      </button>
                    </td>
                    <td style={tdStyle}>
                      {(lead.mappedCourses || []).length > 0 ? (
                        <span title={lead.mappedCourses.map((course) => course.title).join('\n')}>
                          <span className="lm-course">{lead.mappedCourses[0].title}</span>
                          {lead.mappedCourses.length > 1 && <span className="lm-more-count">+{lead.mappedCourses.length - 1} more</span>}
                        </span>
                      ) : <em style={{ fontSize: '13px', color: '#94a3b8' }}>Not mapped</em>}
                    </td>
                    <td style={{ ...tdStyle, textAlign: 'center' }}>
                      <span title={`Created ${age.long}`} style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '4px 8px', borderRadius: '12px', fontSize: '12px', fontWeight: 600, background: age.days > 14 ? '#ffe3ea' : age.days > 7 ? '#fef9c3' : '#e0f2fe', color: age.days > 14 ? '#b0123f' : age.days > 7 ? '#854d0e' : '#0369a1' }}>
                        {age.short}
                      </span>
                    </td>
                    <td style={tdStyle}>
                      <span style={{ fontSize: '13px', color: overdue ? '#b0123f' : '#475569', fontWeight: overdue ? 600 : 400 }}>{lead.nextFollowUp ? formatDate(lead.nextFollowUp) : '-'}</span>
                      {overdue && <span style={{ display: 'table', marginTop: '3px', padding: '1px 7px', borderRadius: '10px', background: '#ffe3ea', color: '#b0123f', fontSize: '11px', fontWeight: 700 }}>Overdue</span>}
                    </td>
                    <td style={{ ...tdStyle, textAlign: 'center' }}>
                      <div className="kebab-menu-container">
                        <button type="button" className="kebab-button" aria-label={`Actions for ${lead.name}`} onClick={(e) => { e.stopPropagation(); setActiveDropdown(activeDropdown === lead.id ? null : lead.id); }}>
                          <Icon className="ti ti-more-alt" />
                        </button>
                        <div className={`kebab-dropdown ${activeDropdown === lead.id ? 'active' : ''}`} onClick={e => e.stopPropagation()}>
                          <button type="button" className="kebab-dropdown-item" onClick={() => openLeadDetail(lead)}><Icon className="ti ti-eye" /> View Details</button>
                          <button type="button" className="kebab-dropdown-item" onClick={() => { setEditingLead(lead); setActiveDropdown(null); }}><Icon className="ti ti-pencil" /> Edit Lead</button>
                          <button type="button" className="kebab-dropdown-item" onClick={() => { setReassignLead(lead); setActiveDropdown(null); }}><Icon className="ti ti-exchange-vertical" /> Reassign</button>
                          {canAdmit && (
                            <button type="button" className="kebab-dropdown-item" onClick={() => { setAdmitLeads([lead]); setActiveDropdown(null); }}><Icon className="ti ti-direction-alt" /> Move to Interest Pool</button>
                          )}
                          {nextStatuses.map(s => (
                            <button key={s} type="button" className="kebab-dropdown-item" style={{ color: (statusConfig[s] || {}).color }} onClick={() => { requestStatusChange(lead, s); setActiveDropdown(null); }}>
                              {moveLabel(lead, s)}
                            </button>
                          ))}
                        </div>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {paginated.length === 0 && (
                <tr><td colSpan={canAdmit ? 11 : 10} style={{ textAlign: 'center', padding: '40px', color: '#94a3b8' }}>{loadError ? loadError : 'No leads found.'}</td></tr>
              )}
            </tbody>
            )}
          </table>
        </div>

        {/* Pagination */}
        {totalItems > 0 && (
          <div className="pagination-container">
            <div className="pagination-info">
              <span>Showing {(currentPage - 1) * rowsPerPage + 1} to {Math.min(currentPage * rowsPerPage, totalItems)} of {totalItems} entries</span>
              <Select
                className="page-size-select"
                value={rowsPerPage}
                onChange={(event) => { setRowsPerPage(Number(event.target.value)); setCurrentPage(1); }}
              >
                {[20, 50, 100, 200].map((size) => <option key={size} value={size}>Show {size}</option>)}
              </Select>
            </div>
            <div className="pagination-controls">
              <button type="button" className="pagination-btn" disabled={currentPage === 1} onClick={() => setCurrentPage(p => Math.max(1, p - 1))}>
                <Icon className="ti ti-angle-left" /> Previous
              </button>
              {getPageNumbers(currentPage, totalPages).map((page, index) => (
                page === '...'
                  ? <span key={`ellipsis-${index}`} className="pagination-ellipsis">...</span>
                  : (
                    <button
                      key={page}
                      type="button"
                      className={`pagination-btn${currentPage === page ? ' active' : ''}`}
                      onClick={() => setCurrentPage(page)}
                    >
                      {page}
                    </button>
                  )
              ))}
              <button type="button" className="pagination-btn" disabled={currentPage >= totalPages} onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}>
                Next <Icon className="ti ti-angle-right" />
              </button>
            </div>
          </div>
        )}

      {/* ══════ Lead detail: a work sheet in the right-side drawer ══════
          Top to bottom it follows how an associate works a lead: who it is and
          how to reach them, where the lead stands, what happens next, then the
          note box and the history. Reference details sit at the end. */}
      {selectedLead && (() => {
        const lead = selectedLead;
        const sc = statusConfig[lead.status] || {};
        const age = leadAge(lead.createdAt);
        const isOpen = isOpenStatus(lead.status);
        const due = followUpInfo(lead.nextFollowUp, today);
        const nextStatuses = nextStatusesOf(lead);
        const mappedCodes = lead.catalogItems || [];
        // Active courses, plus any the lead is already mapped to that have since been retired.
        const activeCodes = activeCatalog.map(ci => ci.code);
        const courseCodes = [...mappedCodes.filter(code => !activeCodes.includes(code)), ...activeCodes];
        const courseTitle = (code) => catalogMap[code]?.title || (lead.mappedCourses || []).find(course => course.code === code)?.title || code;
        const courseLabel = (code) => (catalogMap[code] ? catalogOptionLabel(catalogMap[code]) : courseTitle(code)) + (activeCodes.includes(code) || catalogLoading ? '' : ' (inactive)');
        const lostEvent = lead.status === 'Lost' ? [...lead.timeline].reverse().find(e => e.type === 'status' && e.to === 'Lost') : null;
        const events = lead.timeline.slice().reverse().filter(e => timelineFilter === 'all' || e.type === 'followup');
        const prefs = [lead.preferredTimeSlot, lead.preferredComm].filter(Boolean).join(' · ');
        const waNumber = whatsappDigits(lead, 'phone');
        const prefers = (mode) => lead.preferredComm === mode;
        // Step 3 of the path is whichever way the lead ended, or both while it is open.
        const steps = [
          { label: 'Received', state: lead.status === 'Received' ? 'current' : 'done' },
          { label: lead.status === 'Not Reachable' ? 'Not Reachable' : 'In Progress', state: lead.status === 'In Progress' || lead.status === 'Not Reachable' ? 'current' : lead.status === 'Received' ? 'todo' : 'done' },
          { label: isOpen ? 'Converted / Lost' : lead.status, state: isOpen ? 'todo' : lead.status === 'Converted' ? 'won' : 'lost' },
        ];
        return (
        <div className="crispr-modal-backdrop active is-drawer" onClick={closeLeadDetail}>
          <div className="crispr-modal-dialog ld-dialog" role="dialog" aria-modal="true" aria-label={`Lead: ${lead.name}`} onClick={e => e.stopPropagation()}>
            <div className="crispr-modal-header ld-header">
              <span className="ld-avatar" aria-hidden="true">{lead.name.charAt(0)}</span>
              <div className="ld-header-text">
                <h3>{lead.name}</h3>
                <p><Icon className={`ti ${sourceIcon(lead.source)}`} /> {sourceLabel(lead.source)} <span aria-hidden="true">·</span> <span title={formatDateTime(lead.createdAt)}>Created {age.long}</span></p>
              </div>
              <span className="ld-pill ld-header-status" style={{ background: sc.bg, color: sc.color }}>{lead.status}</span>
              <button type="button" className="crispr-modal-close" aria-label="Close" onClick={closeLeadDetail}><Icon className="ti ti-close" /></button>
            </div>

            <div className="crispr-modal-body ld-body">
              {/* Reach the lead */}
              <div className="ld-actions">
                {lead.phone && (
                  <a className={`ld-action${prefers('Phone Call') ? ' is-preferred' : ''}`} href={telHref(lead, 'phone')}>
                    <Icon className="ti ti-mobile" /><span><small>Call</small>{formatPhone(lead, 'phone')}</span>
                  </a>
                )}
                {waNumber && (
                  <a className={`ld-action${prefers('WhatsApp') ? ' is-preferred' : ''}`} href={`https://wa.me/${waNumber}`} target="_blank" rel="noopener noreferrer">
                    <Icon className="ti ti-comment-alt" /><span><small>WhatsApp</small>Open chat</span>
                  </a>
                )}
                {lead.email && (
                  <a className={`ld-action${prefers('Email') ? ' is-preferred' : ''}`} href={`mailto:${lead.email}`} title={lead.email}>
                    <Icon className="ti ti-email" /><span><small>Email</small>{lead.email}</span>
                  </a>
                )}
                <button type="button" className="ld-action is-plain" onClick={() => setEditingLead(lead)}>
                  <Icon className="ti ti-pencil" /><span><small>Details</small>Edit lead</span>
                </button>
              </div>

              {(lead.admissions || []).length > 0 && (
                <div className="ld-admissions">
                  {lead.admissions.map((a) => (
                    <Link key={a.applicationId} className="ld-admission" to={`/admission-workflow?courseId=${a.courseId}&pool=${a.pool}`} title="Open in Admission Workflow">
                      <Icon className="ti ti-direction-alt" />
                      <span>In Admission: <strong>{a.courseTitle}</strong> - {a.poolLabel} <small>(stage {admissionStage(a.pool)} of 3)</small></span>
                      <em className={`lm-admission-status is-${admissionTone(a)}`}>{a.statusLabel}</em>
                    </Link>
                  ))}
                </div>
              )}
              {canAdmit && (
                <button type="button" className="ld-link ld-admit-link" onClick={() => setAdmitLeads([lead])}>
                  <Icon className="ti ti-direction-alt" /> Move to Interest Pool
                </button>
              )}

              {/* Where the lead stands */}
              <ol className="ld-steps" aria-label={`Status: ${lead.status}`}>
                {steps.map((step, index) => (
                  <li key={step.label} className={`ld-step is-${step.state}`} aria-current={step.state === 'current' || (index === 2 && !isOpen) ? 'step' : undefined}>
                    <span className="ld-step-dot">{step.state === 'done' || step.state === 'won' ? <Icon className="ti ti-check" /> : step.state === 'lost' ? <Icon className="ti ti-close" /> : index + 1}</span>
                    <span className="ld-step-label">{step.label}</span>
                  </li>
                ))}
              </ol>

              {/* What happens next, and who owns it */}
              {lead.status === 'Converted' && (
                <div className="ld-next is-won">
                  <Icon className="ti ti-check-box" />
                  <div><small>Converted</small><strong>{lead.convertedCourse ? `Bought ${lead.convertedCourse.title}` : 'Enrolled'}</strong></div>
                </div>
              )}
              {lead.status === 'Lost' && (
                <div className="ld-next is-lost">
                  <Icon className="ti ti-na" />
                  <div><small>Lost</small><strong>{lostEvent?.note || 'No reason recorded'}</strong></div>
                </div>
              )}
              {lead.status === 'Duplicate' && (
                <div className="ld-next is-lost">
                  <Icon className="ti ti-files" />
                  <div>
                    <small>Duplicate</small>
                    <strong>
                      {lead.duplicateOf ? (
                        <>
                          Same person as {lead.duplicateOf.type === 'student' ? 'student' : 'lead'}{' '}
                          <a
                            href={lead.duplicateOf.type === 'student' ? `/candidate-detail?id=${lead.duplicateOf.id}` : `/leads-management?lead=${lead.duplicateOf.id}`}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            {lead.duplicateOf.name || `#${lead.duplicateOf.id}`} (ID {lead.duplicateOf.id})
                          </a>
                        </>
                      ) : 'Marked as a duplicate; the original was not recorded'}
                    </strong>
                  </div>
                </div>
              )}
              {isOpen && (
                <div className={`ld-next is-${due.tone}`}>
                  <Icon className="ti ti-calendar" />
                  <div>
                    <small>Next follow-up</small>
                    <strong>{lead.nextFollowUp ? formatDate(lead.nextFollowUp) : 'Not set'}</strong>
                  </div>
                  <span className="ld-next-badge">{due.label}</span>
                  <label className="ld-next-change">
                    <span>Change date</span>
                    <input type="date" aria-label="Change next follow-up date" value={lead.nextFollowUp || ''} onChange={e => handleFollowUpDateChange(e.target.value)} />
                  </label>
                </div>
              )}

              <dl className="ld-facts">
                <div>
                  <dt>Interest</dt>
                  <dd>
                    <Select
                      className="lead-pill"
                      tone={toneOf(lead.interest)}
                      aria-label="Interest"
                      title="Change interest"
                      value={lead.interest}
                      onChange={(e) => handleInterestChange(lead, e.target.value)}
                    >
                      {Object.entries(interestConfig).map(([key, cfg]) => <option key={key} value={key}>{cfg.icon} {cfg.label}</option>)}
                    </Select>
                  </dd>
                </div>
                <div>
                  <dt>Associate</dt>
                  <dd>
                    <button type="button" className="ld-owner" title="Reassign" onClick={() => setReassignLead(lead)}>
                      <span className="ld-owner-avatar" aria-hidden="true">{(lead.associate || '?').charAt(0)}</span>
                      {lead.associate || 'Unassigned'}
                      <Icon className="ti ti-exchange-vertical" />
                    </button>
                  </dd>
                </div>
                <div>
                  <dt>Tasks</dt>
                  <dd><AddFollowUpTaskButton entity={{ type: 'lead', id: lead.id, label: lead.name }} showToast={showToast} /></dd>
                </div>
                <div className="is-wide">
                  <dt>Mapped courses / test series</dt>
                  <dd>
                    {catalogError ? (
                      <div className="ld-picker-note is-error">
                        <span>{catalogError}</span>
                        <button type="button" className="legacy-btn legacy-btn-default legacy-btn-small" onClick={loadCatalog}>Retry</button>
                      </div>
                    ) : (
                      <MultiSelectDropdown
                        value={mappedCodes}
                        onChange={handleMapCourses}
                        options={courseCodes}
                        getLabel={courseLabel}
                        allLabel={catalogLoading ? 'Loading catalog…' : 'Not mapped. Select courses'}
                        plural="courses selected"
                        searchPlaceholder="Search courses and test series…"
                        disabled={catalogLoading}
                        buttonClassName="ld-course-trigger"
                        panelZIndex={10050}
                      />
                    )}
                    {mappedCodes.length > 0 && (
                      <div className="ld-tags">
                        {mappedCodes.map(code => (
                          <span key={code} className="ld-tag">
                            {courseTitle(code)}
                            <button type="button" aria-label={`Remove ${courseTitle(code)}`} onClick={() => handleMapCourses(mappedCodes.filter(c => c !== code))}><Icon className="ti ti-close" /></button>
                          </span>
                        ))}
                      </div>
                    )}
                  </dd>
                </div>
              </dl>

              <LeadReferral lead={{ id: lead.id, name: lead.name, countryCode: lead.countryCode, phone: lead.phone }} showToast={showToast} />

              {lead.description && (
                <blockquote className="ld-enquiry">
                  <small>First message / enquiry</small>
                  {lead.description}
                </blockquote>
              )}

              {/* The note box: the thing an associate does most */}
              <section className="ld-composer" aria-label="Add note">
                <textarea
                  className="ld-textarea"
                  aria-label="Note"
                  placeholder="What was said, and what happens next…"
                  value={followUpText}
                  onChange={e => { setFollowUpText(e.target.value); setNoteError(''); }}
                  onKeyDown={e => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') handleAddFollowUp(); }}
                />
                <div className="ld-composer-row">
                  <div className="ld-field">
                    <span className="ld-label" id="ld-interest-label">Interest</span>
                    <div className="ld-seg" role="radiogroup" aria-labelledby="ld-interest-label">
                      {['Low', 'Neutral', 'High'].map(level => (
                        <button
                          key={level}
                          type="button"
                          role="radio"
                          aria-checked={followUpInterest === level}
                          className={`ld-seg-btn${followUpInterest === level ? ` is-active is-${level.toLowerCase()}` : ''}`}
                          onClick={() => { setFollowUpInterest(level); setFollowUpNextDate(nextFollowUpDate(level)); setNoteError(''); }}
                        >
                          {interestConfig[level].icon} {level}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="ld-field">
                    <label className="ld-label" htmlFor="ld-next-date">Next follow-up <span className="required">*</span></label>
                    <input id="ld-next-date" type="date" required aria-invalid={Boolean(noteError) && !followUpNextDate} className={`ld-date${noteError && !followUpNextDate ? ' is-invalid' : ''}`} value={followUpNextDate} onChange={e => { setFollowUpNextDate(e.target.value); setNoteError(''); }} />
                  </div>
                </div>
                <div className="ld-composer-foot">
                  <div className="ld-quick" aria-label="Quick follow-up dates">
                    {[['Tomorrow', 1], ['In 3 days', 3], ['In a week', 7]].map(([label, days]) => {
                      const value = dateFromToday(days);
                      return (
                        <button key={label} type="button" className={`ld-quick-btn${followUpNextDate === value ? ' is-active' : ''}`} onClick={() => { setFollowUpNextDate(value); setNoteError(''); }}>{label}</button>
                      );
                    })}
                  </div>
                  <button type="button" className="legacy-btn legacy-btn-primary" disabled={isSaving} title="Save note (Ctrl / ⌘ + Enter)" onClick={handleAddFollowUp}>
                    <Icon className="ti ti-check" /> Save Note
                  </button>
                </div>
                {noteError && <p className="ld-error" role="alert">{noteError}</p>}
              </section>

              {/* History */}
              <section aria-label="Timeline">
                <div className="ld-section-head">
                  <h4>Timeline</h4>
                  <div className="ld-tabs" role="tablist" aria-label="Show">
                    {[['all', `All (${lead.timeline.length})`], ['notes', `Notes (${lead.timeline.filter(e => e.type === 'followup').length})`]].map(([key, label]) => (
                      <button key={key} type="button" role="tab" aria-selected={timelineFilter === key} className={`ld-tab${timelineFilter === key ? ' is-active' : ''}`} onClick={() => setTimelineFilter(key)}>{label}</button>
                    ))}
                  </div>
                </div>
                {lead.timeline.length === 0 && <p className="ld-text is-muted">Loading the timeline…</p>}
                {lead.timeline.length > 0 && events.length === 0 && <p className="ld-text is-muted">No notes yet. Add the first one above.</p>}
                {events.length > 0 && (
                  <ol className="ld-feed">
                    {events.map((evt) => {
                      const view = describeEvent(evt);
                      return (
                        <li key={evt.id || `${evt.type}-${evt.at}`} className={`ld-ev${evt.type === 'followup' ? ' is-note' : ''}${view.tone ? ` is-${view.tone}` : ''}`} style={view.dot ? { '--ld-dot': view.dot } : undefined}>
                          <span className="ld-ev-dot" aria-hidden="true"><Icon className={`ti ${view.icon}`} /></span>
                          <div className="ld-ev-main">
                            <div className="ld-ev-head">
                              <strong>{view.title}</strong>
                              {view.pill}
                              <span className="ld-ev-meta">{evt.by || evt.addedBy || 'System'} <span aria-hidden="true">·</span> <time>{formatDateTime(evt.at)}</time></span>
                            </div>
                            {view.body && <div className="ld-ev-body">{view.body}</div>}
                            {view.note && <div className="ld-ev-note">{view.note}</div>}
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                )}
              </section>

              {/* Reference details, out of the way until needed */}
              <details className="ld-more">
                <summary>
                  <Icon className="ti ti-settings" /> Contact preferences
                  <span className="ld-more-value">{prefs || 'Not set'}</span>
                  <Icon className="ti ti-angle-down ld-more-caret" />
                </summary>
                <div className="ld-more-body">
                  <div className="ld-field">
                    <span className="ld-label">Preferred time to contact</span>
                    <Select aria-label="Preferred time slot" value={lead.preferredTimeSlot || ''} onChange={e => updateLeadField('preferredTimeSlot', e.target.value)}>
                      <option value="">Not Set</option>
                      {timeSlotOptions.map(ts => <option key={ts} value={ts}>{ts}</option>)}
                    </Select>
                  </div>
                  <div className="ld-field">
                    <span className="ld-label">Preferred mode</span>
                    <div className="ld-chips">
                      {commOptions.map(co => {
                        const active = lead.preferredComm === co.key;
                        return (
                          <button key={co.key} type="button" className={`ld-chip${active ? ' is-active' : ''}`} aria-pressed={active} onClick={() => updateLeadField('preferredComm', active ? '' : co.key)}>
                            <Icon className={`ti ${co.icon}`} /> {co.key}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </details>
            </div>

            {/* The status moves open to this lead, the main one on the right */}
            <div className="crispr-modal-footer ld-footer">
              <button type="button" className="legacy-btn legacy-btn-default" onClick={closeLeadDetail}>Close</button>
              <div className="ld-footer-actions" role="group" aria-label="Change status">
                {nextStatuses.length === 0 && <span className="ld-footer-note">Converted is the final status.</span>}
                {nextStatuses.includes('Duplicate') && (
                  <button type="button" className="legacy-btn legacy-btn-default" onClick={() => requestStatusChange(lead, 'Duplicate')}><Icon className="ti ti-files" /> Duplicate</button>
                )}
                {nextStatuses.includes('Not Reachable') && (
                  <button type="button" className="legacy-btn legacy-btn-default" onClick={() => requestStatusChange(lead, 'Not Reachable')}><Icon className="ti ti-headphone-alt" /> Not Reachable</button>
                )}
                {nextStatuses.includes('Lost') && (
                  <button type="button" className="legacy-btn ld-btn-lost" onClick={() => requestStatusChange(lead, 'Lost')}><Icon className="ti ti-na" /> Mark as Lost</button>
                )}
                {nextStatuses.includes('Converted') && (
                  <button type="button" className="legacy-btn ld-btn-won" onClick={() => requestStatusChange(lead, 'Converted')}><Icon className="ti ti-check-box" /> Mark as Converted</button>
                )}
                {nextStatuses.includes('In Progress') && (
                  <button type="button" className="legacy-btn legacy-btn-primary" onClick={() => requestStatusChange(lead, 'In Progress')}>
                    <Icon className="ti ti-reload" /> {lead.status === 'Lost' ? 'Re-open Lead' : moveLabel(lead, 'In Progress')}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
        );
      })()}

      {/* ══════ Add/Edit Lead Modal ══════ */}
      {editingLead && (
        <div className="crispr-modal-backdrop active" onClick={() => setEditingLead(null)}>
          <div className="crispr-modal-dialog" style={{ maxWidth: '600px' }} onClick={e => e.stopPropagation()}>
            <div className="crispr-modal-header">
              <h3><Icon className="ti ti-pencil-alt" /> {editingLead.id ? 'Edit Lead' : 'Add New Lead'}</h3>
              <button className="crispr-modal-close" onClick={() => setEditingLead(null)}><Icon className="ti ti-close" /></button>
            </div>
            <form onSubmit={handleSaveLead}>
              <div className="crispr-modal-body">
                <div className="form-section" style={{ marginBottom: '0' }}>
                  <div className="form-row">
                    <div className="form-group">
                      <label>Name <span className="required">*</span></label>
                      <input type="text" className="form-control" required value={editingLead.name || ''} onChange={e => setEditingLead({ ...editingLead, name: e.target.value })} placeholder="Lead name" />
                    </div>
                    <div className="form-group">
                      <label id="lead-phone-label">Phone <span className="required">*</span></label>
                      <PhoneField
                        ariaLabelledBy="lead-phone-label"
                        required
                        countryCode={editingLead.countryCode}
                        number={editingLead.phone || ''}
                        invalid={Boolean(leadPhoneError)}
                        onChange={({ countryCode, number }) => { setLeadPhoneError(''); setEditingLead({ ...editingLead, countryCode, phone: number }); }}
                      />
                      {leadPhoneError ? <small className="field-error" role="alert" style={{ color: '#b0123f' }}>{leadPhoneError}</small> : null}
                    </div>
                  </div>
                  <div className="form-row">
                    <div className="form-group">
                      <label>Email</label>
                      <input type="email" className="form-control" value={editingLead.email || ''} onChange={e => setEditingLead({ ...editingLead, email: e.target.value })} placeholder="Email (optional)" />
                    </div>
                    <div className="form-group">
                      <label>Source</label>
                      <Select className="form-control" value={editingLead.source} onChange={e => setEditingLead({ ...editingLead, source: e.target.value })}>
                        {(editingLead.id ? sourceOptions : manualSources).map(s => <option key={s} value={s}>{sourceLabel(s)}</option>)}
                      </Select>
                    </div>
                  </div>
                  <div className="form-row">
                    <div className="form-group">
                      <label>Interest Level</label>
                      <Select className="form-control" value={editingLead.interest} onChange={e => setEditingLead({ ...editingLead, interest: e.target.value })}>
                        <option value="High">🔥 High</option>
                        <option value="Neutral">😐 Neutral</option>
                        <option value="Low">❄️ Low</option>
                      </Select>
                    </div>
                    <div className="form-group">
                      <label>Assigned Associate</label>
                      <Select className="form-control" value={editingLead.associate} onChange={e => {
                        const picked = associates.find(a => a.name === e.target.value);
                        setEditingLead({ ...editingLead, associate: e.target.value, associateId: picked?.id || '' });
                      }}>
                        {associates.map(a => <option key={a.id} value={a.name}>{a.name}</option>)}
                      </Select>
                    </div>
                  </div>
                  <div className="form-row full">
                    <div className="form-group">
                      <label id="lm-form-courses">Courses / Test Series Enquired About</label>
                      {catalogError ? (
                        <div className="ld-picker-note is-error">
                          <span>{catalogError}</span>
                          <button type="button" className="legacy-btn legacy-btn-default legacy-btn-small" onClick={loadCatalog}>Retry</button>
                        </div>
                      ) : (() => {
                        const picked = editingLead.catalogItems || [];
                        const activeCodes = activeCatalog.map(ci => ci.code);
                        // Active items, plus any this lead is already mapped to that have since been retired.
                        const codes = [...picked.filter(code => !activeCodes.includes(code)), ...activeCodes];
                        const title = (code) => catalogMap[code]?.title || (editingLead.mappedCourses || []).find(course => course.code === code)?.title || code;
                        const setPicked = (next) => setEditingLead({ ...editingLead, catalogItems: next });
                        return (
                          <div className="lm-form-courses" role="group" aria-labelledby="lm-form-courses">
                            <MultiSelectDropdown
                              value={picked}
                              onChange={setPicked}
                              options={codes}
                              getLabel={(code) => (catalogMap[code] ? catalogOptionLabel(catalogMap[code]) : title(code)) + (activeCodes.includes(code) || catalogLoading ? '' : ' (inactive)')}
                              allLabel={catalogLoading ? 'Loading catalog…' : 'None yet. Select courses'}
                              plural="courses selected"
                              searchPlaceholder="Search courses and test series…"
                              disabled={catalogLoading}
                              buttonClassName="ld-course-trigger"
                              panelZIndex={10050}
                            />
                            {picked.length > 0 && (
                              <div className="ld-tags">
                                {picked.map(code => (
                                  <span key={code} className="ld-tag">
                                    {title(code)}
                                    <button type="button" aria-label={`Remove ${title(code)}`} onClick={() => setPicked(picked.filter(c => c !== code))}><Icon className="ti ti-close" /></button>
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })()}
                    </div>
                  </div>
                  <div className="form-row full">
                    <div className="form-group">
                      <label>First Message / Enquiry</label>
                      <textarea className="form-textarea" value={editingLead.description} onChange={e => setEditingLead({ ...editingLead, description: e.target.value })} placeholder="What the lead asked about"></textarea>
                    </div>
                  </div>
                </div>
              </div>
              <div className="crispr-modal-footer">
                <button type="button" className="btn btn-default" onClick={() => setEditingLead(null)}>Cancel</button>
                <button type="submit" disabled={isSaving} style={{ background: '#005f73', color: 'white', border: 'none', padding: '8px 20px', borderRadius: '6px', fontWeight: 600, cursor: isSaving ? 'default' : 'pointer', opacity: isSaving ? 0.6 : 1 }}>{isSaving ? 'Saving…' : 'Save Lead'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ══════ Reassign Associate Modal ══════ */}
      {reassignLead && (
        <div className="crispr-modal-backdrop active" onClick={() => setReassignLead(null)}>
          <div className="crispr-modal-dialog" style={{ maxWidth: '400px' }} onClick={e => e.stopPropagation()}>
            <div className="crispr-modal-header">
              <h3><Icon className="ti ti-exchange-vertical" /> Reassign Associate</h3>
              <button className="crispr-modal-close" onClick={() => setReassignLead(null)}><Icon className="ti ti-close" /></button>
            </div>
            <div className="crispr-modal-body">
              <p style={{ margin: '0 0 15px 0', color: '#475569', fontSize: '14px' }}>
                Select a new associate for <strong>{reassignLead.name}</strong>:
              </p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {associates.map(a => (
                  <div key={a.id} onClick={() => handleReassign(a.name)} style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '12px 15px', borderRadius: '8px', border: '1px solid', borderColor: reassignLead.associate === a.name ? '#005f73' : '#e2e8f0', background: reassignLead.associate === a.name ? '#e0f2f1' : 'white', cursor: 'pointer', transition: 'all 0.15s' }} className="lm-dp-hover">
                    <div style={{ width: '36px', height: '36px', borderRadius: '50%', background: reassignLead.associate === a.name ? '#005f73' : '#e0f2f1', color: reassignLead.associate === a.name ? 'white' : '#005f73', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: '14px' }}>
                      {a.name.charAt(0)}
                    </div>
                    <div style={{ flex: 1 }}>
                      <strong style={{ fontSize: '14px', color: '#1e293b' }}>{a.name}</strong>
                      {reassignLead.associate === a.name && <span style={{ fontSize: '11px', color: '#005f73', marginLeft: '8px' }}>(Current)</span>}
                    </div>
                    {reassignLead.associate === a.name && <Icon className="ti ti-check" style={{ color: '#005f73', fontSize: '18px' }} />}
                  </div>
                ))}
              </div>
            </div>
            <div className="crispr-modal-footer">
              <button className="btn btn-default" onClick={() => setReassignLead(null)}>Cancel</button>
            </div>
          </div>
        </div>
      )}

      {/* ══════ Mark as Converted / Lost ══════ */}
      {statusDialog && (
        <div className="crispr-modal-backdrop active" onClick={() => !isSaving && setStatusDialog(null)}>
          <div className="crispr-modal-dialog" style={{ maxWidth: '460px' }} role="dialog" aria-modal="true" aria-label={`Mark as ${statusDialog.status}`} onClick={e => e.stopPropagation()}>
            <div className="crispr-modal-header">
              <h3><Icon className={`ti ${{ Converted: 'ti-check-box', 'Not Reachable': 'ti-headphone-alt', Duplicate: 'ti-files' }[statusDialog.status] || 'ti-na'}`} /> Mark as {statusDialog.status}</h3>
              <button type="button" className="crispr-modal-close" aria-label="Close" onClick={() => setStatusDialog(null)}><Icon className="ti ti-close" /></button>
            </div>
            <div className="crispr-modal-body">
              <p style={{ margin: '0 0 14px 0', color: '#475569', fontSize: '14px' }}>
                {statusDialog.status === 'Converted'
                  ? <>Which course or program did <strong>{statusDialog.lead.name}</strong> buy? A converted lead cannot be moved again.</>
                  : statusDialog.status === 'Not Reachable'
                    ? <><strong>{statusDialog.lead.name}</strong> could not be reached. The lead stays open and keeps its follow-up date, so it is tried again.</>
                    : statusDialog.status === 'Duplicate'
                      ? <><strong>{statusDialog.lead.name}</strong> is the same person as another lead or a student. The lead is closed and leaves the follow-up lists; it can be re-opened later.</>
                      : <><strong>{statusDialog.lead.name}</strong> did not convert. The lead can be re-opened later.</>}
              </p>
              {statusDialog.status === 'Duplicate' && (
                <div className="ld-field" style={{ marginBottom: '14px' }}>
                  <span className="ld-label">Duplicate of (optional)</span>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <Select aria-label="Duplicate of a lead or a student" value={statusDialog.duplicateType} onChange={e => setStatusDialog({ ...statusDialog, duplicateType: e.target.value, error: '' })}>
                      <option value="lead">Lead</option>
                      <option value="student">Student</option>
                    </Select>
                    <input
                      type="text"
                      inputMode="numeric"
                      className="ld-input"
                      style={{ flex: 1 }}
                      aria-label={statusDialog.duplicateType === 'student' ? 'Student ID' : 'Lead ID'}
                      placeholder={statusDialog.duplicateType === 'student' ? 'Student ID' : 'Lead ID'}
                      value={statusDialog.duplicateId}
                      onChange={e => setStatusDialog({ ...statusDialog, duplicateId: e.target.value, error: '' })}
                    />
                  </div>
                  <span className="ld-hint">The ID of the existing {statusDialog.duplicateType === 'student' ? 'student (shown on the Students list)' : 'lead (shown in its details)'}. Leave it empty if you do not have it.</span>
                </div>
              )}
              {statusDialog.status === 'Converted' && (
                <div className="ld-field" style={{ marginBottom: '14px' }}>
                  <span className="ld-label">Converted course / program <span className="required">*</span></span>
                  <Select aria-label="Converted course or program" disabled={catalogLoading} value={statusDialog.course} onChange={e => setStatusDialog({ ...statusDialog, course: e.target.value, error: '' })}>
                    <option value="">{catalogLoading ? 'Loading catalog…' : 'Select what was bought'}</option>
                    {catalogItems.map(ci => <option key={ci.code} value={ci.code}>{catalogOptionLabel(ci)}</option>)}
                  </Select>
                  {(statusDialog.lead.mappedCourses || []).length > 0 && (
                    <span className="ld-hint">Enquired about: {statusDialog.lead.mappedCourses.map((course) => course.title).join(', ')}</span>
                  )}
                </div>
              )}
              <div className="ld-field">
                <label className="ld-label" htmlFor="lm-status-note">{statusDialog.status === 'Lost' ? 'Reason (optional)' : 'Note (optional)'}</label>
                <textarea id="lm-status-note" className="ld-textarea" style={{ minHeight: '64px' }} value={statusDialog.note} onChange={e => setStatusDialog({ ...statusDialog, note: e.target.value })} placeholder={statusDialog.status === 'Lost' ? 'Why the lead was lost' : statusDialog.status === 'Not Reachable' ? 'When and how you tried' : 'Anything worth keeping on the timeline'} />
              </div>
              {statusDialog.error && <p className="ld-error" role="alert">{statusDialog.error}</p>}
            </div>
            <div className="crispr-modal-footer">
              <button type="button" className="legacy-btn legacy-btn-default" disabled={isSaving} onClick={() => setStatusDialog(null)}>Cancel</button>
              <button type="button" className="legacy-btn legacy-btn-primary" disabled={isSaving} onClick={confirmStatusDialog}>
                {isSaving ? 'Saving…' : `Mark as ${statusDialog.status}`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ══════ Interest raised: suggest a sooner follow-up ══════ */}
      {interestPrompt && (
        <div className="crispr-modal-backdrop active" onClick={() => setInterestPrompt(null)}>
          <div className="crispr-modal-dialog" style={{ maxWidth: '440px' }} role="dialog" aria-modal="true" aria-label="Update follow-up date" onClick={e => e.stopPropagation()}>
            <div className="crispr-modal-header">
              <h3><Icon className="ti ti-calendar" /> Update follow-up date?</h3>
              <button type="button" className="crispr-modal-close" aria-label="Close" onClick={() => setInterestPrompt(null)}><Icon className="ti ti-close" /></button>
            </div>
            <div className="crispr-modal-body">
              <p style={{ margin: '0 0 14px 0', color: '#475569', fontSize: '14px' }}>
                Interest for <strong>{interestPrompt.lead.name}</strong> goes from {interestPrompt.lead.interest} to <strong>{interestPrompt.interest}</strong>, which calls for a sooner follow-up.
                {' '}The current date is {interestPrompt.lead.nextFollowUp ? formatDate(interestPrompt.lead.nextFollowUp) : 'not set'}.
              </p>
              <div className="ld-field">
                <label className="ld-label" htmlFor="lm-interest-date">Suggested next follow-up</label>
                <input id="lm-interest-date" type="date" className="ld-date" value={interestPrompt.date} onChange={e => setInterestPrompt({ ...interestPrompt, date: e.target.value })} />
              </div>
            </div>
            <div className="crispr-modal-footer">
              <button type="button" className="legacy-btn legacy-btn-default" onClick={() => { const { lead, interest } = interestPrompt; setInterestPrompt(null); saveInterest(lead, interest); }}>Keep current date</button>
              <button type="button" className="legacy-btn legacy-btn-primary" disabled={!interestPrompt.date} onClick={() => { const { lead, interest, date } = interestPrompt; setInterestPrompt(null); saveInterest(lead, interest, date); }}>Update follow-up date</button>
            </div>
          </div>
        </div>
      )}

      <style>{`
        .lm-tr-hover:hover { background-color: #f8fafc; }
        .lm-dp-hover:hover { background-color: #f1f5f9; }
      `}</style>
    </div>
  );
}

/* ── One timeline event as the drawer shows it ── */
function describeEvent(evt) {
  const shortDate = (d) => { if (!d) return 'not set'; try { return new Date(`${d}T00:00:00`).toLocaleDateString(instituteLocale(), { day: '2-digit', month: 'short', year: 'numeric' }); } catch { return d; } };
  switch (evt.type) {
    case 'created':
      return { icon: 'ti-plus', title: 'Lead created', body: `Source: ${sourceLabel(evt.source)}`, dot: '#0284c7' };
    case 'status': {
      const final = evt.to === 'Converted' || evt.to === 'Lost' || evt.to === 'Duplicate';
      return {
        icon: evt.to === 'Converted' ? 'ti-check-box' : evt.to === 'Lost' ? 'ti-na' : evt.to === 'Duplicate' ? 'ti-files' : evt.to === 'Not Reachable' ? 'ti-headphone-alt' : 'ti-reload',
        title: evt.to === 'Converted' ? 'Converted' : evt.to === 'Lost' ? 'Marked as lost' : evt.to === 'Duplicate' ? 'Marked as a duplicate' : evt.to === 'Not Reachable' ? 'Could not be reached'
          : evt.from === 'Lost' || evt.from === 'Duplicate' ? 'Re-opened' : 'Status changed',
        body: evt.convertedCourse ? <>Bought <strong>{evt.convertedCourse.title}</strong></> : <>{evt.from} → <strong>{evt.to}</strong></>,
        note: evt.note || null,
        dot: (statusConfig[evt.to] || {}).color,
        tone: final ? toneOf(evt.to) : '',
      };
    }
    case 'interest': {
      const cfg = interestConfig[evt.to] || {};
      return { icon: 'ti-pulse', title: 'Interest changed', body: <>{evt.from} → <strong>{cfg.icon} {evt.to}</strong></>, dot: cfg.color };
    }
    case 'whatsapp_bot':
      return { icon: 'ti-comment-alt', title: 'Messaged the WhatsApp Bot', body: null, note: String(evt.text || '').replace(/^WhatsApp Bot Message: /, ''), dot: '#146a62' };
    case 'followup_date':
      return { icon: 'ti-calendar', title: evt.from ? 'Follow-up date changed' : 'Follow-up date set', body: evt.from ? <>{shortDate(evt.from)} → <strong>{shortDate(evt.to)}</strong></> : <strong>{shortDate(evt.to)}</strong>, dot: '#7c3aed' };
    case 'course':
      return {
        icon: 'ti-book',
        title: !evt.to ? 'Course mapping removed' : evt.from ? 'Mapped courses changed' : 'Course mapped',
        body: evt.to ? <>{evt.from ? <>{evt.fromTitle || evt.from} → </> : null}<strong>{evt.toTitle || evt.to}</strong></> : (evt.fromTitle || evt.from),
        dot: '#005f73',
      };
    case 'reassign':
      return { icon: 'ti-exchange-vertical', title: evt.from ? 'Associate changed' : 'Associate assigned', body: <>{evt.from ? `${evt.from} → ` : ''}<strong>{evt.to}</strong></>, tone: 'reassign' };
    default: {
      const cfg = interestConfig[evt.interest] || {};
      return {
        icon: 'ti-comment-alt',
        title: 'Note added',
        pill: evt.interest ? <span className="ld-pill" style={{ background: cfg.bg, color: cfg.color }}>{cfg.icon} {evt.interest}</span> : null,
        body: evt.text,
        note: evt.nextFollowUp ? `Next follow-up: ${shortDate(evt.nextFollowUp)}` : null,
        dot: cfg.color || '#94a3b8',
      };
    }
  }
}

/* ── Shared inline styles ── */
const rangeLabelStyle = { display: 'grid', gap: '4px', margin: 0, fontSize: '12px', fontWeight: 600, color: '#475569' };
const rangeInputStyle = { width: '100%', padding: '6px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', color: '#334155', fontWeight: 400 };
const tdStyle = { padding: '12px 8px', verticalAlign: 'middle', color: '#334155', fontSize: '14px' };
const selStyle = { padding: '8px 15px', border: '1px solid #cbd5e1', borderRadius: '6px', fontSize: '14px', fontWeight: 500, background: 'white', color: '#334155' };
