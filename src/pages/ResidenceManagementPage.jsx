import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, apiError, apiFieldErrors } from '../lib/api';
import ToastRegion from '../components/ToastRegion';
import FilterDropdown from '../components/FilterDropdown';
import { Can, usePermission } from '../lib/userStore';
import { PERMS } from '../lib/permissions';
import {
  createResidence,
  disableResidence,
  enableResidence,
  getResidence,
  listAmenities,
  listHouses,
  listPaymentGateways,
  testPaymentGateway,
  listPlacements,
  listResidenceStudents,
  listResidences,
  mapCandidate,
  relieveCandidate,
  updateResidence,
} from '../lib/residencesApi';
import { getHostelFeeStatement } from '../lib/hostelFeeApi';
import HostelReportsDrawer from '../components/hostel/HostelReportsDrawer';
import useDebouncedValue from '../hooks/useDebouncedValue';
import Icon from '../components/Icon';
import Select from '../components/Select';
import './ResidenceManagementPage.css';
import { currencySymbol, formatMoney, paiseToRupeesInput, rupeesToPaise } from '../lib/money';
import PhoneField from '../components/PhoneField';
import { codeDigits, formatPhone, phonePayload } from '../lib/phone';
import { instituteCountryCode } from '../lib/localisation';
import { formatInstitute, instituteToday } from '../lib/instituteTime';

const PAGE_SIZE_OPTIONS = [10, 20, 50, 100];

const STUDENT_PAGE_SIZE = 10;

// Shown until the API's list (the standard amenities, then the custom ones in use) has loaded.
const AMENITY_OPTIONS = ['AC', 'Non AC', 'Washing Machine', 'Drinking Water', 'Power Backup', 'Ready to Move'];
const AMENITY_MAX = 40;

// residence.genderAllowed: a hostel is for boys or for girls. 0 (anyone) is
// kept for the residences set up before that was asked.
const GENDER_OPTIONS = [{ value: '1', label: 'Boys' }, { value: '2', label: 'Girls' }];
const GENDER_LABEL = { 0: 'Any', 1: 'Boys', 2: 'Girls' };

const EMPTY_CHARGE = { label: '', amount: '' };

// The gateways a hostel's invoices can be paid through online, and the details of the hostel's own
// account each one needs, until the API's list has loaded.
const GATEWAY_OPTIONS = [
  {
    name: 'razorpay',
    label: 'Razorpay',
    fields: [
      { key: 'key', label: 'Key ID', secret: false, required: true, hint: 'Starts with rzp_live_ (or rzp_test_ for a test account).' },
      { key: 'secret', label: 'Key secret', secret: true, required: true, hint: null },
      { key: 'webhookSecret', label: 'Webhook secret', secret: true, required: false, hint: 'The secret typed when the webhook below was added in the Razorpay dashboard.' },
    ],
    webhookEvents: [],
  },
  {
    name: 'zoho_payments',
    label: 'Zoho Payments',
    fields: [
      { key: 'accountId', label: 'Account ID', secret: false, required: true, hint: 'The number of the Zoho Payments account.' },
      { key: 'clientId', label: 'Client ID', secret: false, required: true, hint: null },
      { key: 'clientSecret', label: 'Client secret', secret: true, required: true, hint: null },
      { key: 'refreshToken', label: 'Refresh token', secret: true, required: true, hint: null },
      { key: 'webhookSigningKey', label: 'Webhook signing key', secret: true, required: false, hint: 'The signing key Zoho Payments shows for the webhook below.' },
    ],
    webhookEvents: [],
  },
];

const EMPTY_HOUSE = { house: '', capacity: '', floor: '', monthlyFee: '', amenities: [] };

const EMPTY_DRAFT = {
  id: null,
  name: '',
  code: '',
  genderAllowed: '',
  location: '',
  address: '',
  contact: '',
  contactCountryCode: '',
  wardenName: '',
  wardenContact: '',
  wardenContactCountryCode: '',
  providerName: '',
  providerContact: '',
  providerContactCountryCode: '',
  curfewStart: '',
  curfewEnd: '',
  onlinePaymentEnabled: false,
  paymentGateway: '',
  // What is typed for the hostel's own gateway account, by field key; a saved secret is never loaded back.
  gatewayCredentials: {},
  // Which details the hostel already has saved, by field key (for the gateway it was loaded with).
  gatewaySaved: {},
  savedGateway: '',
  savedGatewayPublic: {},
  capacity: '',
  cautionDeposit: '',
  notes: '',
  monthlyCharges: [],
  housesBlueprint: [{ ...EMPTY_HOUSE }],
};

// A hostel's contact number may be a landline: the API takes 6 digits up to
// what E.164 holds after the country code (Residence/Support/ContactNumber.php).
function contactProblem(countryCode, value) {
  const code = codeDigits(countryCode) || instituteCountryCode();
  const digits = String(value || '').replace(/\D+/g, '').replace(/^0+/, '');
  const most = 15 - code.length;
  return digits.length >= 6 && digits.length <= most ? '' : `Enter a valid phone number for +${code} (6 to ${most} digits)`;
}

// A residence's contact as people read it, "+91 9876543210". The alternate
// contact may hold a list ("98…, 97…") under one code: shown as it is stored.
function contactText(row, key) {
  const value = String(row?.[key] ?? '').trim();
  if (!value) return '';
  if (/[,/;]/.test(value)) return `+${codeDigits(row?.[`${key}CountryCode`]) || instituteCountryCode()} ${value}`;
  return formatPhone(row, key);
}

// 'HH:MM' -> '6:00 PM'
function timeLabel(value) {
  const [hour, minute] = String(value || '').split(':').map(Number);
  if (Number.isNaN(hour) || Number.isNaN(minute)) return '';
  return `${hour % 12 || 12}:${String(minute).padStart(2, '0')} ${hour < 12 ? 'AM' : 'PM'}`;
}

function curfewText(start, end) {
  if (!start || !end) return '';
  return `${timeLabel(start)} – ${timeLabel(end)}${end <= start ? ' (next day)' : ''}`;
}

function parseAmenities(value) {
  if (Array.isArray(value)) return value.filter(Boolean);
  if (!value) return [];
  return String(value)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function residenceToDraft(residence) {
  if (!residence) return { ...EMPTY_DRAFT };
  const houses = Array.isArray(residence.housesBlueprint) && residence.housesBlueprint.length > 0
    ? residence.housesBlueprint.map((h) => ({
        house: h.house || '',
        capacity: h.capacity ?? '',
        floor: h.floor ?? '',
        // Paise from the API; the form fields are typed in rupees (up to two decimals).
        monthlyFee: Number(h.monthlyFee) > 0 ? paiseToRupeesInput(h.monthlyFee) : '',
        amenities: parseAmenities(h.amenities),
      }))
    : [{ ...EMPTY_HOUSE }];

  return {
    id: residence.id ?? residence._id ?? null,
    name: residence.name || '',
    code: residence.code || '',
    genderAllowed: residence.genderAllowed === undefined || residence.genderAllowed === null ? '' : String(residence.genderAllowed),
    location: residence.location || '',
    address: residence.address || '',
    contact: residence.contact || '',
    contactCountryCode: codeDigits(residence.contactCountryCode),
    wardenName: residence.wardenName || '',
    wardenContact: residence.wardenContact || '',
    wardenContactCountryCode: codeDigits(residence.wardenContactCountryCode),
    providerName: residence.providerName || '',
    providerContact: residence.providerContact || '',
    providerContactCountryCode: codeDigits(residence.providerContactCountryCode),
    curfewStart: residence.curfew?.start || '',
    curfewEnd: residence.curfew?.end || '',
    onlinePaymentEnabled: Boolean(residence.onlinePaymentEnabled),
    paymentGateway: residence.paymentGateway || '',
    gatewayCredentials: Object.fromEntries((residence.gatewayDetails || []).filter((field) => !field.secret && field.value).map((field) => [field.key, field.value])),
    gatewaySaved: Object.fromEntries((residence.gatewayDetails || []).map((field) => [field.key, Boolean(field.set)])),
    savedGateway: residence.paymentGateway || '',
    savedGatewayPublic: Object.fromEntries((residence.gatewayDetails || []).filter((field) => !field.secret && field.value).map((field) => [field.key, field.value])),
    capacity: residence.capacity ?? '',
    cautionDeposit: Number(residence.cautionDeposit) > 0 ? paiseToRupeesInput(residence.cautionDeposit) : '',
    notes: residence.notes || '',
    monthlyCharges: (residence.monthlyCharges || []).map((charge) => ({ label: charge.label || '', amount: charge.amount == null ? '' : paiseToRupeesInput(charge.amount) })),
    housesBlueprint: houses,
  };
}

function buildPayload(draft) {
  const houses = (draft.housesBlueprint || [])
    .map((h) => ({
      house: String(h.house || '').trim(),
      capacity: Number(h.capacity) || 0,
      floor: Number(h.floor) || 0,
      monthlyFee: rupeesToPaise(h.monthlyFee) || 0, // sent in paise
      amenities: parseAmenities(h.amenities),
    }))
    .filter((h) => h.house);

  return {
    name: draft.name.trim(),
    location: draft.location.trim(),
    address: draft.address.trim(),
    // Each number goes with its country code. The alternate contact is optional: left blank, it is saved blank.
    ...(/[,/;]/.test(draft.contact)
      ? { contact: draft.contact.trim(), contactCountryCode: `+${codeDigits(draft.contactCountryCode) || instituteCountryCode()}` }
      : phonePayload(draft.contactCountryCode, draft.contact, 'contact')),
    wardenName: draft.wardenName.trim(),
    ...phonePayload(draft.wardenContactCountryCode, draft.wardenContact, 'wardenContact'),
    // The property owner and the curfew go out as null when cleared.
    providerName: draft.providerName.trim() || null,
    ...phonePayload(draft.providerContactCountryCode, draft.providerContact, 'providerContact'),
    curfewStart: draft.curfewStart || null,
    curfewEnd: draft.curfewEnd || null,
    // Paying this hostel's invoices online from the parents portal.
    onlinePaymentEnabled: Boolean(draft.onlinePaymentEnabled),
    paymentGateway: draft.paymentGateway || null,
    // Only what was typed goes out: a detail left blank keeps the one that is saved.
    gatewayCredentials: draft.paymentGateway
      ? Object.fromEntries(Object.entries(draft.gatewayCredentials || {}).map(([key, value]) => [key, String(value || '').trim()]).filter(([, value]) => value !== ''))
      : {},
    code: draft.code.trim(),
    genderAllowed: Number(draft.genderAllowed),
    capacity: Number(draft.capacity) || 0,
    cautionDeposit: rupeesToPaise(draft.cautionDeposit) || 0,
    notes: (draft.notes || '').trim(),
    monthlyCharges: (draft.monthlyCharges || [])
      .map((charge) => ({ label: String(charge.label || '').trim(), amount: rupeesToPaise(charge.amount) || 0 }))
      .filter((charge) => charge.label || charge.amount),
    housesBlueprint: houses,
  };
}

// What the named houses of a draft hold between them.
function housesCapacity(houses) {
  return (houses || []).filter((h) => String(h.house || '').trim()).reduce((sum, h) => sum + (Number(h.capacity) || 0), 0);
}

// Every amount of the residence and hostel fee APIs is in minor units, in the row's
// own `currency` when it carries one, else the institute's (src/lib/money.js).
const money = (paise, currency) => formatMoney(paise ?? 0, { currency });

// residence.status: 1 enabled, 0 disabled (`active` says the same).
function isOperational(residence) {
  const raw = residence?.status;
  if (raw === 1 || raw === '1') return true;
  if (raw === 0 || raw === '0') return false;
  return residence?.active !== false;
}

function getResidenceStatus(residence) {
  return isOperational(residence) ? 'Active' : 'Disabled';
}

function getCapacity(residence) {
  return Number(residence?.capacity ?? residence?.totalCapacity ?? 0);
}

function getOccupied(residence) {
  return Number(residence?.occupied ?? residence?.occupiedCount ?? 0);
}

function getAvailable(residence) {
  const cap = getCapacity(residence);
  const occ = getOccupied(residence);
  const available = Number(residence?.available ?? residence?.availableCount);
  if (Number.isFinite(available) && !Number.isNaN(available)) return available;
  return Math.max(0, cap - occ);
}

function formatDate(value) {
  if (!value) return '—';
  // A calendar day from the API ('YYYY-MM-DD') is shown as it is, whatever the browser's time zone.
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value));
  if (iso) return `${iso[3]}-${iso[2]}-${iso[1]}`;
  const numValue = Number(value);
  const date = Number.isFinite(numValue) && numValue > 0
    ? new Date(numValue < 1e11 ? numValue * 1000 : numValue)
    : new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  // A moment is shown on the institute's calendar.
  return formatInstitute(date.getTime(), { day: '2-digit', month: '2-digit', year: 'numeric' }, 'en-GB').replace(/\//g, '-');
}

function getPageNumbers(currentPage, totalPages) {
  const pages = [];
  const maxVisible = 5;
  let start = Math.max(1, currentPage - 2);
  let end = Math.min(totalPages, start + maxVisible - 1);
  if (end - start < maxVisible - 1) start = Math.max(1, end - maxVisible + 1);
  for (let p = start; p <= end; p += 1) pages.push(p);
  return pages;
}

export default function ResidenceManagementPage() {
  const { can } = usePermission();
  const [residences, setResidences] = useState([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [statusFilter, setStatusFilter] = useState('active'); // 'active' | 'all'
  const [searchQuery, setSearchQuery] = useState('');
  const debouncedSearchQuery = useDebouncedValue(searchQuery);
  const [isLoading, setIsLoading] = useState(false);
  const [activeKebabId, setActiveKebabId] = useState(null);

  const [formModalOpen, setFormModalOpen] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState(EMPTY_DRAFT);
  const [formErrors, setFormErrors] = useState({});
  const [isSaving, setIsSaving] = useState(false);
  const savingRef = useRef(false); // set at once, so a second submit in the same instant is dropped
  // The capacities the residence being edited was loaded with: they are checked against each other only when one changes.
  const loadedCapacityRef = useRef(null);

  const [detailsModalOpen, setDetailsModalOpen] = useState(false);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [selectedResidence, setSelectedResidence] = useState(null);
  const [houses, setHouses] = useState([]);
  const [housesLoading, setHousesLoading] = useState(false);

  const [studentsModalOpen, setStudentsModalOpen] = useState(false);
  const [residenceStudents, setResidenceStudents] = useState([]);
  const [studentsLoading, setStudentsLoading] = useState(false);
  const [studentSearch, setStudentSearch] = useState('');
  const [studentHouseFilter, setStudentHouseFilter] = useState('');
  const [studentPage, setStudentPage] = useState(1);

  const [mapDrawerOpen, setMapDrawerOpen] = useState(false);
  const [candidateQuery, setCandidateQuery] = useState('');
  const [candidates, setCandidates] = useState([]);
  const [candidatesLoading, setCandidatesLoading] = useState(false);
  const [selectedCandidate, setSelectedCandidate] = useState(null);
  const [candidatesOpen, setCandidatesOpen] = useState(false);
  const [selectedHouse, setSelectedHouse] = useState('');
  const [allotDate, setAllotDate] = useState('');
  const [raiseDeposit, setRaiseDeposit] = useState(true);
  const [isMapping, setIsMapping] = useState(false);
  const [mapError, setMapError] = useState(''); // why the last allotment was refused, shown in the drawer
  const [placements, setPlacements] = useState({}); // candidateId -> the place they already have
  const [gatewayOptions, setGatewayOptions] = useState(GATEWAY_OPTIONS);
  const [gatewayTest, setGatewayTest] = useState(null); // { id, busy, ok, message, detail }

  const [amenityOptions, setAmenityOptions] = useState(AMENITY_OPTIONS);
  const [customAmenity, setCustomAmenity] = useState({}); // house row index -> text being typed
  const [studentStay, setStudentStay] = useState('current'); // 'current' | 'past'
  const [relieve, setRelieve] = useState(null); // { student, statement, loading, error }
  const [relieveForm, setRelieveForm] = useState({ relievedOn: '', refundAmount: '', notes: '' });
  const [relieveErrors, setRelieveErrors] = useState({});
  const [isRelieving, setIsRelieving] = useState(false);
  const [reportsResidence, setReportsResidence] = useState(null);
  const canSeeFees = can(PERMS.HOSTEL_FEE_VIEW);

  const [confirmAction, setConfirmAction] = useState(null); // { kind, payload, title, message }
  const [isConfirming, setIsConfirming] = useState(false);

  const [toasts, setToasts] = useState([]);
  const toastIdRef = useRef(0);
  const kebabRef = useRef(null);
  const candidateBoxRef = useRef(null);

  const showToast = useCallback((type, title, message) => {
    const id = toastIdRef.current + 1;
    toastIdRef.current = id;
    setToasts((current) => [...current, { id, type, title, message }]);
    window.setTimeout(() => {
      setToasts((current) => current.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const loadResidences = useCallback(async (signal = { cancelled: false }) => {
    setIsLoading(true);
    try {
      const response = await listResidences({
        activeOnly: statusFilter === 'active' ? 1 : 0,
        q: debouncedSearchQuery.trim(),
        perPage: pageSize,
        page: currentPage,
      });
      if (signal.cancelled) return;

      const rows = Array.isArray(response?.data) ? response.data : [];
      const pagination = response?.pagination || {};
      setResidences(rows);
      setTotal(Number(pagination.total ?? rows.length));
      setTotalPages(Math.max(1, Number(pagination.lastPage ?? Math.ceil((pagination.total ?? rows.length) / pageSize))));
    } catch (error) {
      if (!signal.cancelled) {
        setResidences([]);
        setTotal(0);
        setTotalPages(1);
        showToast('error', 'Could not load residences', apiError(error, 'Failed to load residences.').message);
      }
    } finally {
      if (!signal.cancelled) setIsLoading(false);
    }
  }, [statusFilter, debouncedSearchQuery, pageSize, currentPage, showToast]);

  useEffect(() => {
    const signal = { cancelled: false };
    loadResidences(signal);
    return () => { signal.cancelled = true; };
  }, [loadResidences]);

  useEffect(() => {
    let cancelled = false;
    listAmenities()
      .then((list) => { if (!cancelled && list.length) setAmenityOptions(list); })
      .catch(() => {}); // the standard list stays
    listPaymentGateways()
      .then((list) => { if (!cancelled && list.length) setGatewayOptions(list); })
      .catch(() => {}); // both gateways stay on offer
    return () => { cancelled = true; };
  }, []);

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
    if (!candidatesOpen) return undefined;
    const handleClick = (event) => {
      if (candidateBoxRef.current && !candidateBoxRef.current.contains(event.target)) {
        setCandidatesOpen(false);
      }
    };
    const handleKey = (event) => { if (event.key === 'Escape') setCandidatesOpen(false); };
    document.addEventListener('mousedown', handleClick);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleClick);
      document.removeEventListener('keydown', handleKey);
    };
  }, [candidatesOpen]);

  const safePage = Math.min(currentPage, totalPages);
  const showingStart = total === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const showingEnd = Math.min(safePage * pageSize, total);
  const paginationPages = useMemo(() => getPageNumbers(safePage, totalPages), [safePage, totalPages]);

  const filteredStudents = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    return residenceStudents.filter((s) => {
      if (studentHouseFilter && (s.house || '') !== studentHouseFilter) return false;
      if (!q) return true;
      const haystack = [s.name, s.candidateName, s.mobileNumber, s.mobile, formatPhone(s, s.mobileNumber ? 'mobileNumber' : 'mobile'), s.candidateId, s.house]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [residenceStudents, studentHouseFilter, studentSearch]);
  const studentTotal = filteredStudents.length;
  const studentTotalPages = Math.max(1, Math.ceil(studentTotal / STUDENT_PAGE_SIZE));
  const studentSafePage = Math.min(studentPage, studentTotalPages);
  const studentShowingStart = studentTotal === 0 ? 0 : (studentSafePage - 1) * STUDENT_PAGE_SIZE + 1;
  const studentShowingEnd = Math.min(studentSafePage * STUDENT_PAGE_SIZE, studentTotal);
  const pagedStudents = useMemo(
    () => filteredStudents.slice((studentSafePage - 1) * STUDENT_PAGE_SIZE, studentSafePage * STUDENT_PAGE_SIZE),
    [filteredStudents, studentSafePage],
  );
  const studentPaginationPages = useMemo(
    () => getPageNumbers(studentSafePage, studentTotalPages),
    [studentSafePage, studentTotalPages],
  );

  // The details the gateway chosen in the form asks for.
  const draftGatewayFields = gatewayOptions.find((gateway) => gateway.name === draft.paymentGateway)?.fields || [];

  // Check the hostel's saved gateway details with a read at the gateway: nothing is charged.
  async function handleTestGateway(residenceId) {
    setGatewayTest({ id: residenceId, busy: true });
    try {
      const result = await testPaymentGateway(residenceId);
      setGatewayTest({ id: residenceId, busy: false, ...result });
    } catch (error) {
      setGatewayTest({ id: residenceId, busy: false, ok: false, message: apiError(error, 'The gateway could not be checked.').message });
    }
  }

  function toggleKebab(id, event) {
    event.stopPropagation();
    setActiveKebabId((current) => (current === id ? null : id));
  }

  function openCreateModal() {
    setIsEditing(false);
    loadedCapacityRef.current = null;
    setDraft({ ...EMPTY_DRAFT, housesBlueprint: [{ ...EMPTY_HOUSE }] });
    setFormErrors({});
    setCustomAmenity({});
    setFormModalOpen(true);
  }

  function openEditModal(residence) {
    setActiveKebabId(null);
    setIsEditing(true);
    const loaded = residenceToDraft(residence);
    loadedCapacityRef.current = { capacity: Number(loaded.capacity) || 0, houses: housesCapacity(loaded.housesBlueprint) };
    setDraft(loaded);
    setFormErrors({});
    setCustomAmenity({});
    setFormModalOpen(true);
  }

  function validateDraft(d) {
    const errors = {};
    if (!d.name.trim()) errors.name = 'Name is required';
    if (!['0', '1', '2'].includes(String(d.genderAllowed))) errors.genderAllowed = 'Choose boys or girls';
    if (!d.location.trim()) errors.location = 'Location is required';
    if (!d.address.trim()) errors.address = 'Address is required';
    if (!d.wardenName.trim()) errors.wardenName = 'Warden name is required';
    if (!d.wardenContact.trim()) errors.wardenContact = 'Warden mobile is required';
    else if (contactProblem(d.wardenContactCountryCode, d.wardenContact)) errors.wardenContact = contactProblem(d.wardenContactCountryCode, d.wardenContact);
    if (d.providerContact.trim() && contactProblem(d.providerContactCountryCode, d.providerContact)) errors.providerContact = contactProblem(d.providerContactCountryCode, d.providerContact);
    if (d.contact.trim() && !/[,/;]/.test(d.contact) && contactProblem(d.contactCountryCode, d.contact)) errors.contact = contactProblem(d.contactCountryCode, d.contact);
    if (Boolean(d.curfewStart) !== Boolean(d.curfewEnd)) errors.curfew = 'Set both the curfew start and end, or neither';
    else if (d.curfewStart && d.curfewStart === d.curfewEnd) errors.curfew = 'The curfew start and end cannot be the same';
    if (d.onlinePaymentEnabled && !d.paymentGateway) errors.paymentGateway = 'Choose the payment gateway before switching online payment on';
    if (d.onlinePaymentEnabled && d.paymentGateway) {
      const fields = gatewayOptions.find((gateway) => gateway.name === d.paymentGateway)?.fields || [];
      const saved = d.savedGateway === d.paymentGateway ? (d.gatewaySaved || {}) : {};
      const missing = fields.filter((field) => field.required && !String(d.gatewayCredentials?.[field.key] || '').trim() && !saved[field.key]);
      if (missing.length) errors.gatewayCredentials = `Enter the hostel’s ${missing.map((field) => field.label).join(', ')} before switching online payment on`;
    }
    if (!d.capacity || Number(d.capacity) < 1) errors.capacity = 'Capacity must be at least 1';
    else {
      // The houses cannot hold more between them than the total capacity. A residence saved
      // before this rule is held to it only once one of its capacities is changed.
      const total = Number(d.capacity);
      const inHouses = housesCapacity(d.housesBlueprint);
      const loaded = isEditing ? loadedCapacityRef.current : null;
      const changed = !loaded || loaded.capacity !== total || loaded.houses !== inHouses;
      if (changed && inHouses > total) {
        errors.capacity = `The houses hold ${inHouses} students between them, more than the total capacity of ${total}. Raise the total capacity or lower a house's capacity.`;
      }
    }
    // An amount in rupees with at most two decimals, or left empty.
    const isAmount = (value) => value === '' || value === null || value === undefined || rupeesToPaise(value) !== null;
    if (!isAmount(d.cautionDeposit)) errors.cautionDeposit = 'Enter a valid amount';
    const namedHouses = (d.housesBlueprint || []).filter((h) => String(h.house || '').trim());
    if (namedHouses.length === 0) errors.houses = 'Add at least one house';
    else if (namedHouses.some((h) => !(Number.isInteger(Number(h.capacity)) && Number(h.capacity) >= 1))) errors.houses = 'Each house needs a capacity of at least 1';
    else if (new Set(namedHouses.map((h) => String(h.house).trim())).size !== namedHouses.length) errors.houses = 'Each house needs its own code';
    else if (namedHouses.some((h) => !isAmount(h.monthlyFee))) errors.houses = 'Monthly fee must be a valid amount';
    const charges = (d.monthlyCharges || []).filter((charge) => String(charge.label || '').trim() || charge.amount !== '');
    if (charges.some((charge) => !String(charge.label || '').trim() || !(rupeesToPaise(charge.amount) >= 1))) {
      errors.monthlyCharges = 'Each charge needs a name and an amount';
    }
    if (!isEditing && !d.code.trim()) errors.code = 'Code is required';
    else if (!isEditing) {
      // A code belongs to one residence, whatever the letter case (the API checks every residence; this catches the ones listed).
      const taken = residences.find((r) => String(r.code || '').trim().toLowerCase() === d.code.trim().toLowerCase());
      if (taken) errors.code = `The code ${d.code.trim()} is already used by ${taken.name}. Give this residence a code of its own.`;
    }
    return errors;
  }

  async function handleSave() {
    if (savingRef.current) return;
    const errors = validateDraft(draft);
    setFormErrors(errors);
    if (Object.keys(errors).length > 0) {
      showToast('info', 'Validation', 'Please fix the highlighted fields.');
      return;
    }
    savingRef.current = true;
    setIsSaving(true);
    try {
      const payload = buildPayload(draft);
      if (isEditing && draft.id != null) {
        await updateResidence(draft.id, payload);
        showToast('success', 'Residence Updated', `${payload.name} has been updated.`);
      } else {
        await createResidence(payload);
        showToast('success', 'Residence Created', `${payload.name} has been created.`);
      }
      setFormModalOpen(false);
      loadResidences();
    } catch (error) {
      // Field errors come back keyed by the API's field names; the houses and charges are shown as one line each.
      const fields = apiFieldErrors(error);
      const next = {};
      Object.entries(fields).forEach(([field, message]) => {
        if (field.startsWith('housesBlueprint')) next.houses = message;
        else if (field.startsWith('monthlyCharges')) next.monthlyCharges = message;
        // A bad country code is shown on its number.
        else if (/^(contact|wardenContact|providerContact)CountryCode$/.test(field)) next[field.replace(/CountryCode$/, '')] = message;
        else next[field] = message;
      });
      setFormErrors(next);
      showToast('error', 'Save failed', apiError(error, 'Could not save residence.').message);
    } finally {
      savingRef.current = false;
      setIsSaving(false);
    }
  }

  function updateDraftField(field, value) {
    setDraft((current) => ({ ...current, [field]: value }));
    if (formErrors[field]) {
      setFormErrors((errs) => {
        const next = { ...errs };
        delete next[field];
        return next;
      });
    }
  }

  function updateHouseField(index, field, value) {
    setDraft((current) => {
      const next = [...current.housesBlueprint];
      next[index] = { ...next[index], [field]: value };
      return { ...current, housesBlueprint: next };
    });
  }

  function toggleHouseAmenity(index, amenity) {
    setDraft((current) => {
      const next = [...current.housesBlueprint];
      const currentAmenities = Array.isArray(next[index].amenities)
        ? next[index].amenities
        : parseAmenities(next[index].amenities);
      const has = currentAmenities.includes(amenity);
      const updated = has
        ? currentAmenities.filter((a) => a !== amenity)
        : [...currentAmenities, amenity];
      next[index] = { ...next[index], amenities: updated };
      return { ...current, housesBlueprint: next };
    });
  }

  // An amenity of the admin's own: added to the house, and offered to every house from then on.
  function addCustomAmenity(index) {
    const text = String(customAmenity[index] || '').trim().slice(0, AMENITY_MAX);
    if (!text) return;
    const known = amenityOptions.find((option) => option.toLowerCase() === text.toLowerCase());
    const amenity = known || text;
    if (!known) setAmenityOptions((current) => [...current, amenity]);
    setDraft((current) => {
      const next = [...current.housesBlueprint];
      const has = parseAmenities(next[index].amenities);
      next[index] = { ...next[index], amenities: has.includes(amenity) ? has : [...has, amenity] };
      return { ...current, housesBlueprint: next };
    });
    setCustomAmenity((current) => ({ ...current, [index]: '' }));
  }

  function updateCharge(index, field, value) {
    setDraft((current) => {
      const next = [...current.monthlyCharges];
      next[index] = { ...next[index], [field]: value };
      return { ...current, monthlyCharges: next };
    });
    setFormErrors((errs) => ({ ...errs, monthlyCharges: undefined }));
  }

  function addChargeRow() {
    setDraft((current) => ({ ...current, monthlyCharges: [...current.monthlyCharges, { ...EMPTY_CHARGE }] }));
  }

  function removeChargeRow(index) {
    setDraft((current) => ({ ...current, monthlyCharges: current.monthlyCharges.filter((_, i) => i !== index) }));
  }

  function addHouseRow() {
    setDraft((current) => ({
      ...current,
      housesBlueprint: [...current.housesBlueprint, { ...EMPTY_HOUSE }],
    }));
  }

  function removeHouseRow(index) {
    setDraft((current) => {
      const next = current.housesBlueprint.filter((_, i) => i !== index);
      return { ...current, housesBlueprint: next.length === 0 ? [{ ...EMPTY_HOUSE }] : next };
    });
  }

  async function openDetails(residence) {
    setActiveKebabId(null);
    setSelectedResidence(residence);
    setDetailsModalOpen(true);
    setDetailsLoading(true);
    setHouses([]);
    try {
      const [detail, housesResp] = await Promise.all([
        getResidence(residence.id),
        listHouses(residence.id),
      ]);
      setSelectedResidence(detail?.data || detail?.residence || detail || residence);
      const houseRows = housesResp?.data || housesResp?.houses || housesResp || [];
      setHouses(Array.isArray(houseRows) ? houseRows : []);
    } catch (error) {
      showToast('error', 'Load failed', apiError(error, 'Could not load residence details.').message);
    } finally {
      setDetailsLoading(false);
    }
  }

  async function loadHousesOnly(residenceId) {
    setHousesLoading(true);
    try {
      const resp = await listHouses(residenceId);
      const rows = resp?.data || resp?.houses || resp || [];
      setHouses(Array.isArray(rows) ? rows : []);
    } catch (error) {
      showToast('error', 'Refresh failed', apiError(error, 'Could not refresh houses.').message);
    } finally {
      setHousesLoading(false);
    }
  }

  async function openStudentsModal(residence, houseFilter = '') {
    setActiveKebabId(null);
    setSelectedResidence(residence);
    setStudentsModalOpen(true);
    setStudentSearch('');
    setStudentHouseFilter(houseFilter);
    setStudentPage(1);
    setStudentStay('current');
    await Promise.all([
      loadStudents(residence.id, '', 'current'),
      loadHousesOnly(residence.id),
    ]);
  }

  function changeStudentStay(stay) {
    setStudentStay(stay);
    setStudentPage(1);
    if (selectedResidence?.id) loadStudents(selectedResidence.id, '', stay);
  }

  const loadStudents = useCallback(async (residenceId, q, stay = 'current') => {
    if (!residenceId) return;
    setStudentsLoading(true);
    try {
      const resp = await listResidenceStudents(residenceId, { q, perPage: 100, page: 1, stay });
      const rows = resp?.data || resp?.students || resp || [];
      setResidenceStudents(Array.isArray(rows) ? rows : []);
    } catch (error) {
      setResidenceStudents([]);
      showToast('error', 'Load failed', apiError(error, 'Could not load students.').message);
    } finally {
      setStudentsLoading(false);
    }
  }, [showToast]);

  function askDisable(residence) {
    setActiveKebabId(null);
    setConfirmAction({
      kind: 'disable',
      payload: residence,
      title: 'Disable Residence',
      message: `Are you sure you want to disable "${residence.name}"? It will take no new allotments; the students staying there keep their place.`,
      confirmLabel: 'Disable',
      danger: true,
    });
  }

  function askEnable(residence) {
    setActiveKebabId(null);
    setConfirmAction({
      kind: 'enable',
      payload: residence,
      title: 'Enable Residence',
      message: `Enable "${residence.name}" again? It will take new allotments.`,
      confirmLabel: 'Enable',
    });
  }

  // Relieving: the admin reads the student's payment history, works out the
  // refund, and enters the date, the refund and notes.
  function openRelieve(student) {
    const candidateId = student.candidateId ?? student.id;
    setRelieve({ student, statement: null, loading: canSeeFees, error: '' });
    setRelieveForm({ relievedOn: instituteToday(), refundAmount: '', notes: '' });
    setRelieveErrors({});
    if (!canSeeFees) return;
    getHostelFeeStatement(candidateId)
      .then((statement) => setRelieve((current) => (current && (current.student.candidateId ?? current.student.id) === candidateId ? { ...current, statement, loading: false } : current)))
      .catch((error) => setRelieve((current) => (current ? { ...current, loading: false, error: apiError(error, 'Could not load the payment history.').message } : current)));
  }

  // What the Relieve dialog shows: the invoices and payments of the stay being relieved only
  // (the API's `currentStay`), never those of an earlier, already settled stay.
  const relieveStay = relieve?.statement?.currentStay || null;

  async function submitRelieve(event) {
    event.preventDefault();
    if (!relieve) return;
    const errors = {};
    const today = instituteToday();
    const refund = rupeesToPaise(relieveForm.refundAmount); // typed in rupees, sent in paise
    if (!/^\d{4}-\d{2}-\d{2}$/.test(relieveForm.relievedOn)) errors.relievedOn = 'Enter the relieving date';
    else if (relieveForm.relievedOn > today) errors.relievedOn = 'The relieving date cannot be in the future';
    if (refund === null) errors.refundAmount = 'Enter the refund amount (0 for none)';
    if (relieveForm.notes.length > 240) errors.notes = 'Notes can be at most 240 characters';
    setRelieveErrors(errors);
    if (Object.keys(errors).length) return;

    setIsRelieving(true);
    try {
      const { student } = relieve;
      await relieveCandidate({ candidateId: student.candidateId ?? student.id, relievedOn: relieveForm.relievedOn, refundAmount: refund, notes: relieveForm.notes.trim() });
      showToast('success', 'Student Relieved', `${student.name || 'The student'} was relieved on ${formatDate(relieveForm.relievedOn)}${refund ? ` · ${money(refund)} refunded` : ''}.`);
      setRelieve(null);
      loadResidences();
      if (selectedResidence?.id) {
        await Promise.all([loadStudents(selectedResidence.id, '', studentStay), loadHousesOnly(selectedResidence.id)]);
      }
    } catch (error) {
      setRelieveErrors({ ...apiFieldErrors(error), form: apiError(error, 'Could not relieve the student.').message });
    } finally {
      setIsRelieving(false);
    }
  }

  async function runConfirm() {
    if (!confirmAction) return;
    setIsConfirming(true);
    try {
      if (confirmAction.kind === 'disable') {
        const r = confirmAction.payload;
        await disableResidence(r.id);
        showToast('success', 'Residence Disabled', `${r.name} has been disabled.`);
        loadResidences();
        if (detailsModalOpen && selectedResidence?.id === r.id) {
          setSelectedResidence((cur) => (cur ? { ...cur, status: 0, active: false } : cur));
        }
      } else if (confirmAction.kind === 'enable') {
        const r = confirmAction.payload;
        await enableResidence(r.id);
        showToast('success', 'Residence Enabled', `${r.name} takes allotments again.`);
        loadResidences();
        if (detailsModalOpen && selectedResidence?.id === r.id) {
          setSelectedResidence((cur) => (cur ? { ...cur, status: 1, active: true } : cur));
        }
      }
      setConfirmAction(null);
    } catch (error) {
      showToast('error', 'Action failed', apiError(error, 'Could not complete action.').message);
    } finally {
      setIsConfirming(false);
    }
  }

  function openMapDrawer() {
    setMapDrawerOpen(true);
    setCandidateQuery('');
    setSelectedCandidate(null);
    setCandidatesOpen(false);
    setSelectedHouse('');
    setAllotDate(instituteToday());
    setRaiseDeposit(true);
    setCandidates([]);
    setPlacements({});
    setMapError('');
  }

  function pickCandidate(candidate) {
    // A student who already has a place cannot be allotted another: they are listed, marked, and not selectable.
    if (placements[candidate.id]) return;
    setMapError('');
    setSelectedCandidate(candidate);
    setCandidateQuery(candidate.name || '');
    setCandidatesOpen(false);
  }

  function clearCandidate() {
    setSelectedCandidate(null);
    setCandidateQuery('');
    setCandidates([]);
    setCandidatesOpen(true);
  }

  async function openAllotForResidence(residence) {
    setActiveKebabId(null);
    setSelectedResidence(residence);
    openMapDrawer();
    await loadHousesOnly(residence.id);
  }

  const loadCandidates = useCallback(async (q) => {
    setCandidatesLoading(true);
    try {
      const response = await api.get('/admin/people/candidate/list', {
        params: {
          page: 1,
          size: 30,
          sortBy: 'name',
          searchKey: q || undefined,
        },
      });
      const rows = Array.isArray(response?.data?.data) ? response.data.data : [];
      // Which of them already stay in a hostel (this one or another).
      const placed = await listPlacements(rows.map((row) => row.id)).catch(() => []);
      setPlacements(Object.fromEntries(placed.map((place) => [place.candidateId, place])));
      setCandidates(rows);
    } catch (error) {
      setCandidates([]);
    } finally {
      setCandidatesLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!mapDrawerOpen) return undefined;
    const timer = setTimeout(() => {
      loadCandidates(candidateQuery.trim());
    }, 400);
    return () => clearTimeout(timer);
  }, [candidateQuery, mapDrawerOpen, loadCandidates]);

  async function submitMapping() {
    if (!selectedCandidate) {
      showToast('info', 'Select student', 'Please choose a student first.');
      return;
    }
    if (!selectedHouse) {
      showToast('info', 'Select house', 'Please choose a house.');
      return;
    }
    const today = instituteToday();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(allotDate) || allotDate > today) {
      showToast('info', 'Allotment date', 'Enter the date of occupancy; it cannot be in the future.');
      return;
    }
    setIsMapping(true);
    setMapError('');
    try {
      const deposit = raiseDeposit && Number(selectedResidence.cautionDeposit) > 0;
      const response = await mapCandidate({
        candidateId: selectedCandidate.id,
        residenceId: selectedResidence.id,
        house: selectedHouse,
        allottedOn: allotDate,
        raiseDeposit: deposit,
      });
      // Say plainly whether the caution deposit invoice was raised, and why not when it was asked for and was not.
      const depositResult = response?.data?.deposit;
      const depositNote = depositResult?.requested
        ? ` ${depositResult.message}`
        : (response?.data?.depositInvoiceId ? ` A caution deposit invoice of ${money(selectedResidence.cautionDeposit, selectedResidence.currency)} was raised.` : ' No caution deposit invoice was raised.');
      showToast(
        depositResult?.requested && !depositResult.raised ? 'info' : 'success',
        'Student Allotted',
        `${selectedCandidate.name} has been allotted to ${selectedHouse} from ${formatDate(allotDate)}.${depositNote}`,
      );
      setMapDrawerOpen(false);
      loadResidences();
      await Promise.all([
        loadStudents(selectedResidence.id, '', 'current'),
        loadHousesOnly(selectedResidence.id),
      ]);
      setStudentStay('current');
    } catch (error) {
      const message = apiError(error, 'Could not allot the student.').message;
      // Shown in the drawer, next to the button that was pressed, as well as in a toast.
      setMapError(message);
      showToast('error', 'Allotment failed', message);
    } finally {
      setIsMapping(false);
    }
  }

  return (
    <section className="batch-management-page data-table-page">
      <ToastRegion toasts={toasts} onDismiss={(id) => setToasts((current) => current.filter((t) => t.id !== id))} />

      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="fa fa-home" /></span>
          <div>
            <h2>Residences</h2>
            <p>Manage student residences, houses, occupancy, and student allotments.</p>
          </div>
        </div>
        <Can permission={PERMS.RESIDENCES_EDIT}>
          <button type="button" className="create-batch-button" onClick={openCreateModal}>
            <Icon className="ti ti-plus" /> Add Residence
          </button>
        </Can>
      </div>

      <div className="filter-bar">
        <div className="search-wrapper">
          <Icon
            className={`ti ${searchQuery ? 'ti-close' : 'ti-search'}`}
            onClick={() => { setSearchQuery(''); setCurrentPage(1); }}
            aria-hidden="true" />
          <input
            type="text"
            className="search-input"
            value={searchQuery}
            onChange={(event) => { setSearchQuery(event.target.value); setCurrentPage(1); }}
            placeholder="Search residences by name, code, or address..."
          />
        </div>
        <FilterDropdown
          label="Active only"
          value={statusFilter}
          options={[
            { value: 'active', label: 'Active only' },
            { value: 'all', label: 'All statuses' },
          ]}
          onChange={(value) => { setStatusFilter(value); setCurrentPage(1); }}
        />
      </div>

      {(!isLoading && total === 0) ? (
        <div className="empty-state">
          <Icon className="ti ti-home" />
          <h3>No Residences Found</h3>
          <p>Add your first residence to start managing student housing.</p>
        </div>
      ) : null}

      {(total > 0 || isLoading) && (
        <div className="students-table-container">
          <table className={`students-table ${isLoading ? 'thead-loading' : ''}`}>
            <thead>
              <tr>
                <th>Residence</th>
                <th>Address</th>
                <th className="center-align">For</th>
                <th className="center-align">Occupancy</th>
                <th className="center-align">Free</th>
                <th className="center-align actions-column">Actions</th>
              </tr>
            </thead>
            {isLoading ? (
              <tbody>
                {Array.from({ length: 8 }, (_, index) => (
                  <tr key={`sk-${index}`}>
                    <td>
                      <div className="batch-skeleton long" />
                      <div className="batch-skeleton medium small-gap" />
                    </td>
                    <td><div className="batch-skeleton medium" /></td>
                    <td><div className="batch-skeleton short centered" /></td>
                    <td><div className="batch-skeleton short centered" /></td>
                    <td><div className="batch-skeleton short centered" /></td>
                    <td><div className="batch-skeleton icon centered" /></td>
                  </tr>
                ))}
              </tbody>
            ) : (
              <tbody ref={kebabRef}>
                {residences.map((residence) => {
                  const available = getAvailable(residence);
                  const capacity = getCapacity(residence);
                  const occupied = getOccupied(residence);
                  const rate = Number(residence.occupancyRate ?? (capacity > 0 ? Math.round((occupied / capacity) * 100) : 0));
                  const freeHouses = Number(residence.freeHouses ?? 0);
                  const status = getResidenceStatus(residence);
                  const operational = isOperational(residence);
                  return (
                    <tr key={residence.id} className={activeKebabId === residence.id ? 'row-active-menu' : ''}>
                      <td>
                        <div className="batch-name-container">
                          <div className="batch-name" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <span
                              className="residence-status-dot"
                              title={operational ? 'Enabled' : 'Disabled'}
                              aria-label={operational ? 'Enabled' : 'Disabled'}
                              style={{
                                width: 9,
                                height: 9,
                                borderRadius: '50%',
                                flex: '0 0 auto',
                                background: operational ? '#059669' : '#dc2626',
                              }}
                            />
                            {residence.name}
                          </div>
                          {residence.code ? (
                            <span className="batch-journey-tag">{residence.code}</span>
                          ) : null}
                          {!operational ? <span className="badge badge-warning">Disabled</span> : null}
                        </div>
                        {residence.location ? (
                          <div className="batch-description"><Icon className="ti ti-location-pin" /> {residence.location}</div>
                        ) : null}
                      </td>
                      <td>
                        <div className="course-info">{residence.address || '—'}</div>
                        {residence.wardenName ? (
                          <div className="course-info muted">
                            <Icon className="ti ti-user" /> {residence.wardenName}
                            {residence.wardenContact ? ` · ${contactText(residence, 'wardenContact')}` : ''}
                          </div>
                        ) : null}
                      </td>
                      <td className="center-align">{GENDER_LABEL[Number(residence.genderAllowed)] || '—'}</td>
                      <td className="center-align" title={`${occupied} of ${capacity} places taken`}>
                        <strong>{rate}%</strong>
                        <div className="course-info muted">{occupied} / {capacity}</div>
                        <div aria-hidden="true" style={{ width: 80, height: 6, background: 'rgba(0,0,0,0.08)', borderRadius: 999, overflow: 'hidden', margin: '4px auto 0' }}>
                          <div style={{ width: `${Math.min(100, rate)}%`, height: '100%', background: rate >= 90 ? '#dc2626' : rate >= 70 ? '#d97706' : '#059669' }} />
                        </div>
                      </td>
                      <td className="center-align">
                        {available === 0 ? <span className="badge badge-warning">Full</span> : (
                          <>
                            <strong>{available}</strong> {available === 1 ? 'place' : 'places'}
                            <div className="course-info muted">{freeHouses} {freeHouses === 1 ? 'house' : 'houses'} with room</div>
                          </>
                        )}
                      </td>
                      <td className={`center-align ${activeKebabId === residence.id ? 'cell-active-menu' : ''}`}>
                        <div className="kebab-menu-container">
                          <button type="button" className="kebab-button" onClick={(e) => toggleKebab(residence.id, e)}>
                            <Icon className="ti ti-more-alt" />
                          </button>
                          <div className={`kebab-dropdown ${activeKebabId === residence.id ? 'active' : ''}`}>
                            <button type="button" className="kebab-dropdown-item view-profile" onClick={() => openDetails(residence)}>
                              <Icon className="ti ti-eye" />
                              <span className="item-label">View Details</span>
                            </button>
                            {/* Reading who stays here needs no more than seeing the page; allot and relieve need residences.students.edit. */}
                            <button type="button" className="kebab-dropdown-item manage-students" onClick={() => openStudentsModal(residence)}>
                              <Icon className="ti ti-users" />
                              <span className="item-label">View Residents</span>
                            </button>
                            {operational && can(PERMS.RESIDENCES_STUDENTS_EDIT) && (
                              <button type="button" className="kebab-dropdown-item allot-student" onClick={() => openAllotForResidence(residence)}>
                                <Icon className="ti ti-plus" />
                                <span className="item-label">Allot New Student</span>
                              </button>
                            )}
                            {canSeeFees && (
                              <button type="button" className="kebab-dropdown-item view-profile" onClick={() => { setActiveKebabId(null); setReportsResidence(residence); }}>
                                <Icon className="ti ti-bar-chart" />
                                <span className="item-label">Monthly Report</span>
                              </button>
                            )}
                            {can(PERMS.RESIDENCES_EDIT) && (
                              <button type="button" className="kebab-dropdown-item edit-action" onClick={() => openEditModal(residence)}>
                                <Icon className="ti ti-pencil" />
                                <span className="item-label">Edit Residence</span>
                              </button>
                            )}
                            {status !== 'Disabled' && can(PERMS.RESIDENCES_DISABLE) && (
                              <button type="button" className="kebab-dropdown-item draft-action" onClick={() => askDisable(residence)}>
                                <Icon className="ti ti-na" />
                                <span className="item-label">Disable</span>
                              </button>
                            )}
                            {status === 'Disabled' && can(PERMS.RESIDENCES_DISABLE) && (
                              <button type="button" className="kebab-dropdown-item publish-action" onClick={() => askEnable(residence)}>
                                <Icon className="ti ti-check" />
                                <span className="item-label">Enable</span>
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
              <span>Showing {showingStart} to {showingEnd} of {total} entries</span>
              <Select
                className="page-size-select"
                value={pageSize}
                onChange={(event) => { setPageSize(Number(event.target.value)); setCurrentPage(1); }}
              >
                {PAGE_SIZE_OPTIONS.map((n) => (
                  <option key={n} value={n}>Show {n}</option>
                ))}
              </Select>
            </div>
            <div className="pagination-controls">
              <button type="button" className="pagination-btn" disabled={safePage === 1} onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}>
                <Icon className="ti ti-angle-left" /> Previous
              </button>
              {paginationPages.map((p) => (
                <button
                  key={p}
                  type="button"
                  className={`pagination-btn ${safePage === p ? 'active' : ''}`}
                  onClick={() => setCurrentPage(p)}
                >
                  {p}
                </button>
              ))}
              <button
                type="button"
                className="pagination-btn"
                disabled={safePage === totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              >
                Next <Icon className="ti ti-angle-right" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Create / Edit Modal ───────────────────────────────────────── */}
      <div className={`legacy-modal-backdrop is-drawer drawer-wide ${formModalOpen ? 'active' : ''}`} onClick={() => !isSaving && setFormModalOpen(false)}>
        <div className="legacy-modal-dialog legacy-large" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
          <div className="legacy-modal-header">
            <h3>{isEditing ? 'Edit Residence' : 'Add Residence'}</h3>
            <button type="button" className="legacy-modal-close" onClick={() => !isSaving && setFormModalOpen(false)}>
              <Icon className="ti ti-close" />
            </button>
          </div>
          <form className="residence-modal-form form-modal" onSubmit={(e) => { e.preventDefault(); handleSave(); }}>
          <div className="legacy-modal-body">
            <div className="asset-form-section">
              <div className="asset-form-section-title"><Icon className="ti ti-info-circle" /> Basic Details</div>
              <div className="asset-form-grid basic-grid">
                <label className="field-cell">
                  <div className={`float-field ${formErrors.name ? 'has-error' : ''}`}>
                    <input
                      type="text"
                      className="float-control"
                      placeholder=" "
                      value={draft.name}
                      onChange={(e) => updateDraftField('name', e.target.value)}
                    />
                    <span className="float-label">Name <span className="req">*</span></span>
                  </div>
                  {formErrors.name && <span className="field-error">{formErrors.name}</span>}
                </label>
                <label className="field-cell">
                  <div className={`float-field ${formErrors.code ? 'has-error' : ''}`}>
                    <input
                      type="text"
                      className="float-control"
                      placeholder=" "
                      value={draft.code}
                      onChange={(e) => updateDraftField('code', e.target.value)}
                      disabled={isEditing}
                    />
                    <span className="float-label">Code {isEditing ? '' : <span className="req">*</span>}</span>
                  </div>
                  {formErrors.code && <span className="field-error">{formErrors.code}</span>}
                </label>
                <div className="field-cell">
                  <div className={`float-field float-always ${formErrors.genderAllowed ? 'has-error' : ''}`}>
                    <Select className="float-control" aria-label="Gender" value={String(draft.genderAllowed)} onChange={(e) => updateDraftField('genderAllowed', e.target.value)}>
                      <option value="">Select</option>
                      {GENDER_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                      {/* Only a residence set up before gender was asked can be for anyone. */}
                      {String(draft.genderAllowed) === '0' && <option value="0">Any</option>}
                    </Select>
                    <span className="float-label">Gender <span className="req">*</span></span>
                  </div>
                  {formErrors.genderAllowed && <span className="field-error">{formErrors.genderAllowed}</span>}
                </div>
                <label className="field-cell">
                  <div className={`float-field ${formErrors.location ? 'has-error' : ''}`}>
                    <input
                      type="text"
                      className="float-control"
                      placeholder=" "
                      value={draft.location}
                      onChange={(e) => updateDraftField('location', e.target.value)}
                    />
                    <span className="float-label">Location Code <span className="req">*</span></span>
                  </div>
                  {formErrors.location && <span className="field-error">{formErrors.location}</span>}
                </label>
                <label className="field-cell">
                  <div className={`float-field ${formErrors.capacity ? 'has-error' : ''}`}>
                    <input
                      type="number"
                      min="1"
                      className="float-control"
                      placeholder=" "
                      value={draft.capacity}
                      onChange={(e) => updateDraftField('capacity', e.target.value)}
                    />
                    <span className="float-label">Total Capacity <span className="req">*</span></span>
                  </div>
                  {formErrors.capacity
                    ? <span className="field-error">{formErrors.capacity}</span>
                    : <span className="field-hint">The houses below hold {housesCapacity(draft.housesBlueprint)} between them; they cannot hold more than this.</span>}
                </label>
                <label className="field-cell">
                  <div className={`float-field ${formErrors.cautionDeposit ? 'has-error' : ''}`}>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      className="float-control"
                      placeholder=" "
                      value={draft.cautionDeposit}
                      onChange={(e) => updateDraftField('cautionDeposit', e.target.value)}
                    />
                    <span className="float-label">Caution Deposit ({currencySymbol()})</span>
                  </div>
                  {formErrors.cautionDeposit
                    ? <span className="field-error">{formErrors.cautionDeposit}</span>
                    : <span className="cn-field-hint">Refundable. The same for every house of this hostel.</span>}
                </label>
                <label className="field-cell full-span">
                  <div className={`float-field ${formErrors.address ? 'has-error' : ''}`}>
                    <input
                      type="text"
                      className="float-control"
                      placeholder=" "
                      value={draft.address}
                      onChange={(e) => updateDraftField('address', e.target.value)}
                    />
                    <span className="float-label">Address <span className="req">*</span></span>
                  </div>
                  {formErrors.address && <span className="field-error">{formErrors.address}</span>}
                </label>
              </div>
            </div>

            <div className="asset-form-section">
              <div className="asset-form-section-title"><Icon className="ti ti-user" /> Warden &amp; Contact</div>
              <div className="asset-form-grid">
                <label className="field-cell">
                  <div className={`float-field ${formErrors.wardenName ? 'has-error' : ''}`}>
                    <input
                      type="text"
                      className="float-control"
                      placeholder=" "
                      value={draft.wardenName}
                      onChange={(e) => updateDraftField('wardenName', e.target.value)}
                    />
                    <span className="float-label">Warden Name <span className="req">*</span></span>
                  </div>
                  {formErrors.wardenName && <span className="field-error">{formErrors.wardenName}</span>}
                </label>
                <div className="field-cell rm-phone">
                  <span className="rm-phone-label">Warden Mobile (WhatsApp) <span className="req">*</span></span>
                  <PhoneField
                    countryCode={draft.wardenContactCountryCode}
                    number={draft.wardenContact}
                    ariaLabel="Warden Mobile (WhatsApp)"
                    placeholder="Mobile or landline"
                    invalid={!!formErrors.wardenContact}
                    onChange={({ countryCode, number }) => { updateDraftField('wardenContactCountryCode', countryCode); updateDraftField('wardenContact', number); }}
                  />
                  {formErrors.wardenContact && <span className="field-error">{formErrors.wardenContact}</span>}
                </div>
                <div className="field-cell rm-phone">
                  <span className="rm-phone-label">Alternate Contact</span>
                  <PhoneField
                    countryCode={draft.contactCountryCode}
                    number={draft.contact}
                    ariaLabel="Alternate Contact"
                    placeholder="Phone number"
                    invalid={!!formErrors.contact}
                    onChange={({ countryCode, number }) => { updateDraftField('contactCountryCode', countryCode); updateDraftField('contact', number); }}
                  />
                  {formErrors.contact && <span className="field-error">{formErrors.contact}</span>}
                </div>
                <label className="field-cell">
                  <div className="float-field">
                    <input
                      type="text"
                      className="float-control"
                      placeholder=" "
                      value={draft.providerName}
                      onChange={(e) => updateDraftField('providerName', e.target.value)}
                    />
                    <span className="float-label">Property Owner / Provider</span>
                  </div>
                </label>
                <div className="field-cell rm-phone">
                  <span className="rm-phone-label">Owner Mobile (WhatsApp)</span>
                  <PhoneField
                    countryCode={draft.providerContactCountryCode}
                    number={draft.providerContact}
                    ariaLabel="Owner Mobile (WhatsApp)"
                    placeholder="Mobile or landline"
                    invalid={!!formErrors.providerContact}
                    onChange={({ countryCode, number }) => { updateDraftField('providerContactCountryCode', countryCode); updateDraftField('providerContact', number); }}
                  />
                  {formErrors.providerContact && <span className="field-error">{formErrors.providerContact}</span>}
                </div>
                <div className="field-cell full-span rm-curfew">
                  <div className="rm-curfew-head">
                    <span className="rm-curfew-title"><Icon className="ti ti-time" /> Curfew</span>
                    <span className="rm-curfew-hint">
                      Students must be in the hostel during these hours every night. Leave that misses any part of it is flagged in the Leave Tracker.
                    </span>
                  </div>
                  <div className="rm-curfew-row">
                    <label className={`float-field ${formErrors.curfew ? 'has-error' : ''}`}>
                      <input
                        type="time"
                        className="float-control"
                        aria-label="Curfew starts"
                        value={draft.curfewStart}
                        onChange={(e) => updateDraftField('curfewStart', e.target.value)}
                      />
                      <span className="float-label">Starts</span>
                    </label>
                    <label className={`float-field ${formErrors.curfew ? 'has-error' : ''}`}>
                      <input
                        type="time"
                        className="float-control"
                        aria-label="Curfew ends"
                        value={draft.curfewEnd}
                        onChange={(e) => updateDraftField('curfewEnd', e.target.value)}
                      />
                      <span className="float-label">Ends</span>
                    </label>
                    {(draft.curfewStart || draft.curfewEnd) && (
                      <button
                        type="button"
                        className="rm-curfew-clear"
                        onClick={() => { updateDraftField('curfewStart', ''); updateDraftField('curfewEnd', ''); }}
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  {formErrors.curfew
                    ? <span className="field-error">{formErrors.curfew}</span>
                    : draft.curfewStart && draft.curfewEnd && <span className="rm-curfew-hint">{curfewText(draft.curfewStart, draft.curfewEnd)}</span>}
                </div>
                <div className="field-cell full-span rm-curfew rm-online">
                  <div className="rm-curfew-head">
                    <span className="rm-curfew-title"><Icon className="ti ti-credit-card" /> Online payment</span>
                    <span className="rm-curfew-hint">
                      Lets parents pay this hostel’s invoices from the parents portal, straight into the hostel’s own gateway account. Off until you switch it on.
                    </span>
                  </div>
                  <label className="rm-online-switch">
                    <input
                      type="checkbox"
                      checked={draft.onlinePaymentEnabled}
                      onChange={(e) => updateDraftField('onlinePaymentEnabled', e.target.checked)}
                    />
                    <span>Online payment enabled</span>
                  </label>
                  <div className="rm-curfew-row rm-online-row">
                    <div className={`float-field float-always ${formErrors.paymentGateway ? 'has-error' : ''}`}>
                      <Select
                        className="float-control"
                        aria-label="Payment gateway"
                        value={draft.paymentGateway}
                        onChange={(e) => {
                          const next = e.target.value;
                          updateDraftField('paymentGateway', next);
                          // Each gateway has its own details: back to the saved public ones, or nothing.
                          updateDraftField('gatewayCredentials', next && next === draft.savedGateway ? { ...(draft.savedGatewayPublic || {}) } : {});
                        }}
                      >
                        <option value="">No gateway</option>
                        {gatewayOptions.map((gateway) => (
                          <option key={gateway.name} value={gateway.name}>{gateway.label}</option>
                        ))}
                      </Select>
                      <span className="float-label">Gateway</span>
                    </div>
                  </div>
                  {formErrors.paymentGateway && <span className="field-error">{formErrors.paymentGateway}</span>}
                  {draftGatewayFields.length > 0 && (
                    <>
                      <span className="rm-curfew-title rm-online-subtitle">Gateway details</span>
                      <div className="rm-online-details">
                        {draftGatewayFields.map((field) => {
                          const saved = draft.savedGateway === draft.paymentGateway && Boolean(draft.gatewaySaved?.[field.key]);
                          const error = formErrors[`gatewayCredentials.${field.key}`];
                          return (
                            <div key={field.key} className="rm-online-detail">
                              <div className={`float-field ${error ? 'has-error' : ''}`}>
                                <input
                                  type={field.secret ? 'password' : 'text'}
                                  className="float-control"
                                  placeholder=" "
                                  maxLength={500}
                                  autoComplete={field.secret ? 'new-password' : 'off'}
                                  aria-label={field.label}
                                  value={draft.gatewayCredentials?.[field.key] || ''}
                                  onChange={(e) => updateDraftField('gatewayCredentials', { ...(draft.gatewayCredentials || {}), [field.key]: e.target.value })}
                                />
                                <span className="float-label">{field.label}{field.required ? '' : ' (optional)'}</span>
                              </div>
                              {error
                                ? <span className="field-error">{error}</span>
                                : <span className="rm-curfew-hint">{field.secret && saved ? 'Saved. Leave blank to keep it, or type a new one to replace it.' : (field.hint || '')}</span>}
                            </div>
                          );
                        })}
                      </div>
                    </>
                  )}
                  {formErrors.gatewayCredentials && <span className="field-error">{formErrors.gatewayCredentials}</span>}
                  {draftGatewayFields.length > 0 && (
                    <span className="rm-curfew-hint">
                      These are the hostel’s own account at the gateway, so its fees are paid straight into it. Secrets are stored encrypted and never shown again.
                      {!isEditing || draft.savedGateway !== draft.paymentGateway ? ' The webhook address for this account is shown on the hostel once it is saved.' : ''}
                    </span>
                  )}
                </div>
                <label className="field-cell full-span">
                  <div className="float-field float-textarea">
                    <textarea
                      className="float-control"
                      placeholder=" "
                      rows={2}
                      value={draft.notes}
                      onChange={(e) => updateDraftField('notes', e.target.value)}
                    />
                    <span className="float-label">Other Details</span>
                  </div>
                </label>
              </div>
            </div>

            <div className="asset-form-section">
              <div className="asset-form-section-title" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span><Icon className="ti ti-money" /> Monthly Charges</span>
                <button type="button" className="legacy-btn legacy-btn-default" onClick={addChargeRow}>
                  <Icon className="ti ti-plus" /> Add Charge
                </button>
              </div>
              <p className="field-hint" style={{ margin: '0 0 8px' }}>Set charges every student of this hostel pays each month on top of the rent of their house, such as a mess fee. They are added to the monthly invoice.</p>
              {formErrors.monthlyCharges && <p className="field-error" style={{ margin: '0 0 8px', color: '#dc2626' }}>{formErrors.monthlyCharges}</p>}
              {draft.monthlyCharges.length === 0 ? (
                <p className="field-hint" style={{ margin: 0 }}>No set charges: the monthly invoice is the rent alone.</p>
              ) : draft.monthlyCharges.map((charge, index) => (
                <div key={index} style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 6 }}>
                  <input
                    type="text"
                    className="search-input"
                    style={{ flex: '1 1 220px' }}
                    maxLength={60}
                    placeholder="e.g. Mess fee"
                    aria-label={`Charge ${index + 1} name`}
                    value={charge.label}
                    onChange={(e) => updateCharge(index, 'label', e.target.value)}
                  />
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    className="search-input"
                    style={{ flex: '0 0 150px' }}
                    placeholder={`Amount (${currencySymbol()})`}
                    aria-label={`Charge ${index + 1} amount`}
                    value={charge.amount}
                    onChange={(e) => updateCharge(index, 'amount', e.target.value)}
                  />
                  <button type="button" className="kebab-button" title="Remove charge" aria-label={`Remove charge ${index + 1}`} onClick={() => removeChargeRow(index)}>
                    <Icon className="ti ti-trash" />
                  </button>
                </div>
              ))}
            </div>

            <div className="asset-form-section">
              <div className="asset-form-section-title" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span><Icon className="ti ti-building-community" /> Houses</span>
                <button type="button" className="legacy-btn legacy-btn-success" onClick={addHouseRow}>
                  <Icon className="ti ti-plus" /> Add House
                </button>
              </div>
              <p className="field-hint" style={{ margin: '0 0 8px' }}>Define the houses/rooms inside this residence. The monthly fee is the rent a student in that house is invoiced each month.</p>
              {formErrors.houses && <p className="field-error" style={{ margin: '0 0 8px', color: '#dc2626' }}>{formErrors.houses}</p>}
              <div className="students-table-container" style={{ marginTop: 0 }}>
                <table className="students-table">
                  <thead>
                    <tr>
                      <th>House Code</th>
                      <th className="center-align">Capacity</th>
                      <th className="center-align">Floor</th>
                      <th className="center-align">Monthly Fee / Person ({currencySymbol()})</th>
                      <th>Amenities</th>
                      <th className="center-align actions-column">&nbsp;</th>
                    </tr>
                  </thead>
                  <tbody>
                    {draft.housesBlueprint.map((house, index) => (
                      <tr key={index}>
                        <td>
                          <input
                            type="text"
                            className="search-input"
                            value={house.house}
                            style={{ minWidth: 130 }}
                            placeholder="e.g. CRG001-01"
                            onChange={(e) => updateHouseField(index, 'house', e.target.value)}
                          />
                        </td>
                        <td className="center-align">
                          <input
                            type="number"
                            min="1"
                            className="search-input"
                            style={{ minWidth: 72 }}
                            aria-label="House capacity"
                            value={house.capacity}
                            onChange={(e) => updateHouseField(index, 'capacity', e.target.value)}
                          />
                        </td>
                        <td className="center-align">
                          <input
                            type="number"
                            className="search-input"
                            style={{ minWidth: 72 }}
                            aria-label="Floor"
                            value={house.floor}
                            onChange={(e) => updateHouseField(index, 'floor', e.target.value)}
                          />
                        </td>
                        <td className="center-align">
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            className="search-input"
                            value={house.monthlyFee}
                            placeholder="e.g. 8300"
                            aria-label="Monthly fee"
                            onChange={(e) => updateHouseField(index, 'monthlyFee', e.target.value)}
                          />
                        </td>
                        <td>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                            {[...amenityOptions, ...parseAmenities(house.amenities).filter((a) => !amenityOptions.includes(a))].map((amenity) => {
                              const selected = Array.isArray(house.amenities)
                                ? house.amenities.includes(amenity)
                                : false;
                              return (
                                <button
                                  key={amenity}
                                  type="button"
                                  className={`batch-course-badge${selected ? '' : ''}`}
                                  onClick={() => toggleHouseAmenity(index, amenity)}
                                  style={{
                                    cursor: 'pointer',
                                    border: selected ? '1px solid #006073' : '1px solid rgba(0,0,0,0.12)',
                                    background: selected ? '#006073' : '#fff',
                                    color: selected ? '#fff' : 'rgba(0,0,0,0.7)',
                                    padding: '4px 10px',
                                    borderRadius: 999,
                                    fontSize: 12,
                                    lineHeight: 1.4,
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 4,
                                  }}
                                >
                                  <Icon className={`ti ${selected ? 'ti-check' : 'ti-plus'}`} />
                                  {amenity}
                                </button>
                              );
                            })}
                            <input
                              type="text"
                              className="search-input"
                              style={{ width: 150, height: 28, fontSize: 12 }}
                              maxLength={AMENITY_MAX}
                              placeholder="Add your own…"
                              aria-label={`Custom amenity for house ${index + 1}`}
                              value={customAmenity[index] || ''}
                              onChange={(e) => setCustomAmenity((current) => ({ ...current, [index]: e.target.value }))}
                              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addCustomAmenity(index); } }}
                              onBlur={() => addCustomAmenity(index)}
                            />
                          </div>
                        </td>
                        <td className="center-align">
                          <button type="button" className="kebab-button" title="Remove" onClick={() => removeHouseRow(index)}>
                            <Icon className="ti ti-trash" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
          <div className="legacy-modal-footer">
            <button type="button" className="legacy-btn legacy-btn-default" disabled={isSaving} onClick={() => setFormModalOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="legacy-btn legacy-btn-success" disabled={isSaving}>
              {isSaving ? (<><Icon className="ti ti-reload" /> Saving...</>) : (<><Icon className="ti ti-check" /> {isEditing ? 'Save Changes' : 'Create Residence'}</>)}
            </button>
          </div>
          </form>
        </div>
      </div>

      {/* ── Details Modal ─────────────────────────────────────────────── */}
      <div className={`legacy-modal-backdrop is-drawer drawer-wide ${detailsModalOpen ? 'active' : ''}`} onClick={() => setDetailsModalOpen(false)}>
        <div className="legacy-modal-dialog legacy-large" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
          <div className="legacy-modal-header">
            <div className="rd-header-titles">
              <h3><Icon className="ti ti-building-community" />{selectedResidence?.name || 'Residence Details'}</h3>
              {selectedResidence && (selectedResidence.code || selectedResidence.location) ? (
                <div className="rd-header-sub">
                  {[selectedResidence.code, selectedResidence.location].filter(Boolean).join(' · ')}
                </div>
              ) : null}
            </div>
            <button type="button" className="legacy-modal-close" onClick={() => setDetailsModalOpen(false)}>
              <Icon className="ti ti-close" />
            </button>
          </div>
          <div className="legacy-modal-body">
            {detailsLoading ? (
              <div style={{ padding: 24 }}>
                <div className="batch-skeleton long" />
                <div className="batch-skeleton medium small-gap" />
                <div className="batch-skeleton medium small-gap" />
              </div>
            ) : selectedResidence ? (
              <>
                <div className="rd-content-top">
                  <div className="rd-stats-inline">
                    <div className="rd-stat">
                      <span className="rd-stat-val">{getCapacity(selectedResidence)}</span>
                      <span className="rd-stat-lbl">Capacity</span>
                    </div>
                    <div className="rd-stat">
                      <span className="rd-stat-val" style={{ color: '#d97706' }}>{getOccupied(selectedResidence)}</span>
                      <span className="rd-stat-lbl">Occupied</span>
                    </div>
                    <div className="rd-stat">
                      <span className="rd-stat-val" style={{ color: '#059669' }}>{getAvailable(selectedResidence)}</span>
                      <span className="rd-stat-lbl">Available</span>
                    </div>
                    <div className="rd-stat">
                      <span className="rd-stat-val">
                        {Number(selectedResidence.cautionDeposit) > 0 ? money(selectedResidence.cautionDeposit, selectedResidence.currency) : '—'}
                      </span>
                      <span className="rd-stat-lbl">Caution Deposit</span>
                    </div>
                  </div>
                  <span className={`rd-status-pill ${isOperational(selectedResidence) ? 'is-on' : 'is-off'}`}>
                    <span className="rd-status-dot-sm" />
                    {isOperational(selectedResidence) ? 'Enabled' : 'Disabled'}
                  </span>
                </div>
                <hr className="rd-divider" />

                <div className="rd-info-grid">
                  <InfoItem icon="ti-location-pin" label="Location" value={selectedResidence.location} />
                  <InfoItem icon="ti-users" label="For" value={GENDER_LABEL[Number(selectedResidence.genderAllowed)]} />
                  <InfoItem icon="ti-home" label="Address" value={selectedResidence.address} />
                  <InfoItem
                    icon="ti-user"
                    label="Warden"
                    value={selectedResidence.wardenName
                      ? `${selectedResidence.wardenName}${selectedResidence.wardenContact ? ` (${contactText(selectedResidence, 'wardenContact')})` : ''}`
                      : ''}
                  />
                  <InfoItem
                    icon="ti-key"
                    label="Property Owner"
                    value={selectedResidence.providerName || selectedResidence.providerContact
                      ? `${selectedResidence.providerName || 'Owner'}${selectedResidence.providerContact ? ` (${selectedResidence.providerContact})` : ''}`
                      : 'Not set: approved leave is sent to the warden only'}
                  />
                  <InfoItem
                    icon="ti-time"
                    label="Curfew"
                    value={selectedResidence.curfew?.label || 'Not set: the Leave Tracker cannot flag curfew overlaps'}
                  />
                  <InfoItem
                    icon="ti-credit-card"
                    label="Online Payment"
                    value={(() => {
                      const gateway = gatewayOptions.find((option) => option.name === selectedResidence.paymentGateway);
                      const through = gateway ? `${gateway.label}${selectedResidence.gatewayAccountId ? ` (${selectedResidence.gatewayAccountId})` : ''}` : '';
                      const incomplete = gateway && !selectedResidence.gatewayReady ? ' · gateway details incomplete' : '';
                      if (!selectedResidence.onlinePaymentEnabled) return through ? `Off · ${through}${incomplete}` : 'Off: parents pay at the hostel office';
                      return `On · ${through}${incomplete}`;
                    })()}
                  />
                  {selectedResidence.gatewayWebhookUrl && (
                    <InfoItem
                      icon="ti-link"
                      label="Gateway Webhook"
                      full
                      value={(
                        <span className="rm-online-webhook">
                          <code>{selectedResidence.gatewayWebhookUrl}</code>
                          {(() => {
                            const events = gatewayOptions.find((option) => option.name === selectedResidence.paymentGateway)?.webhookEvents || [];
                            return <small>Add this address as a webhook in the hostel’s gateway account{events.length ? `, for the events ${events.join(', ')}` : ''}, and save its secret with the hostel.</small>;
                          })()}
                          {selectedResidence.gatewayReady && can(PERMS.RESIDENCES_EDIT) && (
                            <span className="rm-online-test">
                              <button type="button" className="legacy-btn legacy-btn-default" disabled={gatewayTest?.id === selectedResidence.id && gatewayTest.busy} onClick={() => handleTestGateway(selectedResidence.id)}>
                                <Icon className="ti ti-reload" /> {gatewayTest?.id === selectedResidence.id && gatewayTest.busy ? 'Checking...' : 'Test gateway details'}
                              </button>
                              {gatewayTest?.id === selectedResidence.id && !gatewayTest.busy && (
                                <small className={gatewayTest.ok ? 'rm-online-ok' : 'rm-online-bad'}>{gatewayTest.message}{gatewayTest.detail ? ` ${gatewayTest.detail}` : ''}</small>
                              )}
                            </span>
                          )}
                        </span>
                      )}
                    />
                  )}
                  <InfoItem
                    icon="ti-money"
                    label="Monthly Charges"
                    value={(selectedResidence.monthlyCharges || []).length
                      ? selectedResidence.monthlyCharges.map((charge) => `${charge.label} ${money(charge.amount, selectedResidence.currency)}`).join(' · ')
                      : 'None: the monthly invoice is the rent alone'}
                  />
                  {selectedResidence.notes ? <InfoItem icon="ti-info-circle" label="Other Details" value={selectedResidence.notes} full /> : null}
                </div>

                <div className="students-table-container">
                  <table className="students-table">
                    <thead>
                      <tr>
                        <th>House</th>
                        <th className="center-align">Floor</th>
                        <th className="center-align">Occupied</th>
                        <th className="center-align">Availability</th>
                        <th className="center-align">Monthly Fee</th>
                        <th>Amenities</th>
                        <th className="center-align" />
                      </tr>
                    </thead>
                    <tbody>
                      {houses.length === 0 ? (
                        <tr><td colSpan={7} className="center-align muted">No houses defined.</td></tr>
                      ) : houses.map((h) => {
                        const hCap = Number(h.capacity || 0);
                        const hOcc = Number(h.occupied ?? h.occupiedCount ?? 0);
                        const hAvail = Number(h.available ?? h.availableCount ?? Math.max(0, hCap - hOcc));
                        const pct = hCap > 0 ? Math.min(100, Math.round((hOcc / hCap) * 100)) : 0;
                        return (
                          <tr key={h.house}>
                            <td><div className="batch-name">{h.house}</div></td>
                            <td className="center-align">{h.floor ?? '—'}</td>
                            <td className="center-align">
                              {hOcc} / {hCap}
                              <div aria-hidden="true" style={{
                                width: 80, height: 6, background: 'rgba(0,0,0,0.08)', borderRadius: 999,
                                overflow: 'hidden', margin: '4px auto 0',
                              }}>
                                <div style={{
                                  width: `${pct}%`,
                                  height: '100%',
                                  background: pct >= 90 ? '#dc2626' : pct >= 70 ? '#d97706' : '#059669',
                                }} />
                              </div>
                            </td>
                            <td className="center-align">
                              {hAvail === 0 ? (
                                <span className="badge badge-warning">Full</span>
                              ) : hAvail}
                            </td>
                            <td className="center-align">
                              {Number(h.monthlyFee) > 0 ? money(h.monthlyFee, selectedResidence.currency) : <span className="muted">Not set</span>}
                            </td>
                            <td>
                              <div className="rd-amenities">
                                {parseAmenities(h.amenities).map((a) => (
                                  <span key={a} className="rd-amenity-chip">{a}</span>
                                ))}
                              </div>
                            </td>
                            <td className="center-align">
                              <button
                                type="button"
                                className="rd-link-btn"
                                disabled={hOcc === 0}
                                onClick={() => selectedResidence && openStudentsModal(selectedResidence, h.house)}
                              >
                                View Inmates
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            ) : null}
          </div>
          <div className="legacy-modal-footer" style={{ display: 'flex', gap: 8, justifyContent: 'space-between', padding: 16 }}>
            <button type="button" className="legacy-btn" onClick={() => setDetailsModalOpen(false)}>Close</button>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
              {canSeeFees && (
                <button type="button" className="legacy-btn" onClick={() => selectedResidence && setReportsResidence(selectedResidence)}>
                  <Icon className="ti ti-bar-chart" /> Monthly Report
                </button>
              )}
              <button type="button" className="legacy-btn" onClick={() => selectedResidence && openStudentsModal(selectedResidence)}>
                <Icon className="ti ti-users" /> View Residents
              </button>
              {can(PERMS.RESIDENCES_STUDENTS_EDIT) && selectedResidence && isOperational(selectedResidence) && (
                <button type="button" className="legacy-btn" onClick={() => openAllotForResidence(selectedResidence)}>
                  <Icon className="ti ti-plus" /> Allot Student
                </button>
              )}
              {can(PERMS.RESIDENCES_EDIT) && (
                <button type="button" className="legacy-btn legacy-btn-success" onClick={() => selectedResidence && openEditModal(selectedResidence)}>
                  <Icon className="ti ti-pencil" /> Edit
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* ── Students Modal ────────────────────────────────────────────── */}
      <div className={`legacy-modal-backdrop is-drawer drawer-wide ${studentsModalOpen ? 'active' : ''}`} onClick={() => setStudentsModalOpen(false)}>
        <div className="legacy-modal-dialog legacy-large" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
          <div className="legacy-modal-header">
            <div className="rd-header-titles">
              <h3>Residents · {selectedResidence?.name || ''}</h3>
              {studentHouseFilter ? (
                <div className="rd-header-sub">House: {studentHouseFilter}</div>
              ) : null}
            </div>
            <button type="button" className="legacy-modal-close" onClick={() => setStudentsModalOpen(false)}>
              <Icon className="ti ti-close" />
            </button>
          </div>
          <div className="legacy-modal-body">
            <div className="filter-bar" style={{ marginTop: 0 }}>
              <div className="search-wrapper">
                <Icon
                  className={`ti ${studentSearch ? 'ti-close' : 'ti-search'}`}
                  onClick={() => { setStudentSearch(''); setStudentPage(1); }}
                  aria-hidden="true" />
                <input
                  type="text"
                  className="search-input"
                  value={studentSearch}
                  onChange={(e) => { setStudentSearch(e.target.value); setStudentPage(1); }}
                  placeholder="Search residents by name or mobile..."
                />
              </div>
              <FilterDropdown
                label="Staying now"
                ariaLabel="Current or past residents"
                value={studentStay}
                options={[
                  { value: 'current', label: 'Staying now' },
                  { value: 'past', label: 'Relieved' },
                ]}
                onChange={(value) => changeStudentStay(value || 'current')}
              />
              <FilterDropdown
                label="All Inmates"
                value={studentHouseFilter}
                options={[
                  { value: '', label: 'All Inmates' },
                  ...houses.map((h) => ({ value: h.house, label: `${h.house} Inmates` })),
                ]}
                onChange={(value) => { setStudentHouseFilter(value); setStudentPage(1); }}
              />
            </div>

            <div className="students-table-container">
              <table className="students-table">
                <thead>
                  <tr>
                    <th>Inmate</th>
                    <th>Mobile</th>
                    <th>House</th>
                    <th>Allotted On</th>
                    {studentStay === 'past' ? (
                      <>
                        <th>Relieved On</th>
                        <th className="center-align">Refund</th>
                        <th>Notes</th>
                      </>
                    ) : <th className="center-align actions-column">Actions</th>}
                  </tr>
                </thead>
                <tbody>
                  {studentsLoading ? (
                    Array.from({ length: 5 }, (_, i) => (
                      <tr key={`stsk-${i}`}>
                        {Array.from({ length: 5 }, (_, j) => (
                          <td key={j}><div className="batch-skeleton medium" /></td>
                        ))}
                      </tr>
                    ))
                  ) : residenceStudents.length === 0 ? (
                    <tr><td colSpan={studentStay === 'past' ? 7 : 5} className="center-align muted">{studentStay === 'past' ? 'No student has been relieved from this residence.' : 'No students allotted yet.'}</td></tr>
                  ) : pagedStudents.length === 0 ? (
                    <tr><td colSpan={studentStay === 'past' ? 7 : 5} className="center-align muted">No student matches this search.</td></tr>
                  ) : pagedStudents.map((s) => (
                    <tr key={s.mappingId ?? s.candidateId ?? s.id}>
                      <td>
                        <div className="batch-name">{s.name || s.candidateName}</div>
                        <div className="course-info muted">ID {s.candidateId ?? s.id}</div>
                      </td>
                      <td>{formatPhone(s, s.mobileNumber ? 'mobileNumber' : 'mobile', '—')}</td>
                      <td>{s.house || '—'}</td>
                      <td>{formatDate(s.allottedOn || s.mappedAt)}</td>
                      {studentStay === 'past' ? (
                        <>
                          <td>{formatDate(s.relievedOn)}</td>
                          <td className="center-align">{Number(s.refundAmount) > 0 ? money(s.refundAmount, s.currency) : '—'}</td>
                          <td>{s.relieveNote || '—'}</td>
                        </>
                      ) : (
                        <td className="center-align">
                          {can(PERMS.RESIDENCES_STUDENTS_EDIT) ? (
                            <button type="button" className="legacy-btn" onClick={() => openRelieve(s)}>
                              <Icon className="ti ti-export" /> Relieve
                            </button>
                          ) : '—'}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>

              {!studentsLoading && studentTotal > 0 && (
                <div className="pagination-container">
                  <div className="pagination-info">
                    <span>Showing {studentShowingStart} to {studentShowingEnd} of {studentTotal} residents</span>
                  </div>
                  {studentTotalPages > 1 && (
                    <div className="pagination-controls">
                      <button type="button" className="pagination-btn" disabled={studentSafePage === 1} onClick={() => setStudentPage((p) => Math.max(1, p - 1))}>
                        <Icon className="ti ti-angle-left" /> Previous
                      </button>
                      {studentPaginationPages.map((p) => (
                        <button
                          key={p}
                          type="button"
                          className={`pagination-btn ${studentSafePage === p ? 'active' : ''}`}
                          onClick={() => setStudentPage(p)}
                        >
                          {p}
                        </button>
                      ))}
                      <button
                        type="button"
                        className="pagination-btn"
                        disabled={studentSafePage === studentTotalPages}
                        onClick={() => setStudentPage((p) => Math.min(studentTotalPages, p + 1))}
                      >
                        Next <Icon className="ti ti-angle-right" />
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
          <div className="legacy-modal-footer" style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', padding: 16 }}>
            <button type="button" className="legacy-btn" onClick={() => setStudentsModalOpen(false)}>Close</button>
            {selectedResidence && isOperational(selectedResidence) && (
              <button type="button" className="legacy-btn legacy-btn-success" onClick={() => openAllotForResidence(selectedResidence)}>
                <Icon className="ti ti-plus" /> Allot Student
              </button>
            )}
          </div>
        </div>
      </div>

      {/* ── Map Student Drawer ────────────────────────────────────────── */}
      <div className={`legacy-modal-backdrop is-drawer ${mapDrawerOpen ? 'active' : ''}`} onClick={() => !isMapping && setMapDrawerOpen(false)}>
        <div className="legacy-modal-dialog form-modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
          <div className="legacy-modal-header">
            <h3>Allot Student to {selectedResidence?.name || ''}</h3>
            <button type="button" className="legacy-modal-close" onClick={() => !isMapping && setMapDrawerOpen(false)}>
              <Icon className="ti ti-close" />
            </button>
          </div>
          <div className="legacy-modal-body">
            <div className="asset-form-section">
              <div className="asset-form-section-title"><Icon className="ti ti-user-search" /> Select Student</div>
              <div className="residence-typeahead" ref={candidateBoxRef} style={{ position: 'relative' }}>
                <div className="float-field">
                  <input
                    type="text"
                    className="float-control"
                    placeholder=" "
                    value={candidateQuery}
                    onChange={(e) => {
                      setCandidateQuery(e.target.value);
                      setSelectedCandidate(null);
                      setCandidatesOpen(true);
                    }}
                    onFocus={() => setCandidatesOpen(true)}
                    autoComplete="off"
                    style={{ paddingRight: 34 }}
                  />
                  <span className="float-label">Search by name, mobile or ID</span>
                  <button
                    type="button"
                    className="residence-typeahead-icon"
                    tabIndex={-1}
                    onClick={() => (candidateQuery || selectedCandidate ? clearCandidate() : setCandidatesOpen(true))}
                    title={candidateQuery ? 'Clear' : 'Search'}
                    style={{
                      position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)',
                      background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--muted)', padding: 4,
                    }}
                  >
                    <Icon className={`ti ${candidateQuery ? 'ti-close' : 'ti-search'}`} />
                  </button>
                </div>

                {candidatesOpen && (
                  <div
                    className="residence-typeahead-menu"
                    style={{
                      position: 'absolute', top: 'calc(100% + 4px)', left: 0, right: 0,
                      background: '#fff', border: '1px solid var(--line, rgba(0,0,0,0.12))', borderRadius: 8,
                      boxShadow: '0 14px 38px rgba(0,0,0,0.12)', zIndex: 30,
                      maxHeight: 260, overflowY: 'auto',
                    }}
                  >
                    {candidatesLoading ? (
                      <div style={{ padding: '10px 12px', fontSize: 12, color: 'var(--muted)' }}>
                        <Icon className="ti ti-reload" style={{ marginRight: 6 }} />Searching…
                      </div>
                    ) : candidates.length === 0 ? (
                      <div style={{ padding: '10px 12px', fontSize: 12, color: 'var(--muted)' }}>
                        {candidateQuery.trim() ? `No students found for “${candidateQuery.trim()}”` : 'Type to search students'}
                      </div>
                    ) : candidates.map((c) => {
                      const place = placements[c.id];
                      return (
                        <button
                          key={c.id}
                          type="button"
                          disabled={Boolean(place)}
                          aria-disabled={Boolean(place)}
                          title={place ? 'Relieve this student from the place they have before allotting a new one' : undefined}
                          onMouseDown={(e) => { e.preventDefault(); pickCandidate(c); }}
                          style={{
                            display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8,
                            width: '100%', textAlign: 'left', background: selectedCandidate?.id === c.id ? '#f1f9fb' : (place ? '#f8fafc' : '#fff'),
                            border: 'none', borderTop: '1px solid #f3f5f6', cursor: place ? 'not-allowed' : 'pointer', padding: '8px 12px',
                          }}
                        >
                          <span style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                            <span className="batch-name" style={place ? { color: '#94a3b8' } : undefined}>{c.name}</span>
                            {place && (
                              <span className="rm-placed-note">
                                Already in {Number(place.residenceId) === Number(selectedResidence?.id) ? 'this hostel' : (place.residenceName || 'another hostel')} · {place.house}
                              </span>
                            )}
                          </span>
                          <span style={{ fontSize: 12, color: 'var(--muted)', whiteSpace: 'nowrap' }}>ID {c.id}{c.mobile || c.phone ? ` · ${formatPhone(c, c.mobile ? 'mobile' : 'phone')}` : ''}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            <div className="asset-form-section">
              <div className="asset-form-section-title"><Icon className="ti ti-building-community" /> Assign House</div>
              <label className="field-cell">
                <div className="float-field float-always">
                  <Select
                    className="float-control"
                    value={selectedHouse}
                    onChange={(e) => setSelectedHouse(e.target.value)}
                  >
                    <option value="">Choose a house...</option>
                    {houses.map((h) => {
                      const hCap = Number(h.capacity || 0);
                      const hOcc = Number(h.occupied ?? h.occupiedCount ?? 0);
                      const hAvail = Number(h.available ?? h.availableCount ?? Math.max(0, hCap - hOcc));
                      const disabled = hAvail <= 0;
                      return (
                        <option key={h.house} value={h.house} disabled={disabled}>
                          {h.house} — {hAvail}/{hCap} available{disabled ? ' (Full)' : ''}
                        </option>
                      );
                    })}
                  </Select>
                  <span className="float-label">House <span className="req">*</span></span>
                </div>
              </label>
              <label className="field-cell" style={{ marginTop: 14 }}>
                <div className="float-field float-always">
                  <input type="date" className="float-control" aria-label="Allotment date" value={allotDate} max={instituteToday()} onChange={(e) => setAllotDate(e.target.value)} />
                  <span className="float-label">Allotment Date (Date of Occupancy) <span className="req">*</span></span>
                </div>
              </label>
              {Number(selectedResidence?.cautionDeposit) > 0 && (
                <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, marginTop: 14, fontSize: 13, cursor: 'pointer' }}>
                  <input type="checkbox" checked={raiseDeposit} onChange={(e) => setRaiseDeposit(e.target.checked)} style={{ marginTop: 3 }} />
                  <span>
                    Raise the caution deposit invoice of <strong>{money(selectedResidence.cautionDeposit, selectedResidence.currency)}</strong>
                    <span style={{ display: 'block', color: 'var(--muted)', fontSize: 12 }}>It appears under Commerce → Hostel fees, where its payment is recorded.</span>
                  </span>
                </label>
              )}
              <p className="field-hint" style={{ margin: '12px 0 0' }}>
                {GENDER_LABEL[Number(selectedResidence?.genderAllowed)] && Number(selectedResidence?.genderAllowed) !== 0
                  ? `This residence is for ${GENDER_LABEL[Number(selectedResidence.genderAllowed)].toLowerCase()} only. `
                  : ''}
                A student who already has a place in a hostel must be relieved from it first.
              </p>
            </div>
            {mapError && (
              <div className="rm-drawer-error" role="alert">
                <Icon className="ti ti-alert" />
                <span><strong>Allotment failed.</strong> {mapError}</span>
              </div>
            )}
          </div>
          <div className="legacy-modal-footer" style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', padding: 16 }}>
            <button type="button" className="legacy-btn" disabled={isMapping} onClick={() => setMapDrawerOpen(false)}>Cancel</button>
            <button type="button" className="legacy-btn legacy-btn-success" disabled={isMapping || !selectedCandidate || !selectedHouse} onClick={submitMapping}>
              {isMapping ? (<><Icon className="ti ti-reload" /> Allotting...</>) : (<><Icon className="ti ti-check" /> Confirm Allotment</>)}
            </button>
          </div>
        </div>
      </div>

      {/* ── Relieve Student Drawer ────────────────────────────────────── */}
      {relieve && (
        <div className="legacy-modal-backdrop is-drawer drawer-wide active" onClick={() => !isRelieving && setRelieve(null)}>
          <form className="legacy-modal-dialog legacy-large form-modal" role="dialog" aria-modal="true" aria-labelledby="relieve-title" onClick={(e) => e.stopPropagation()} onSubmit={submitRelieve} noValidate>
            <div className="legacy-modal-header">
              <div className="rd-header-titles">
                <h3 id="relieve-title"><Icon className="ti ti-export" /> Relieve {relieve.student.name || 'Student'}</h3>
                <div className="rd-header-sub">
                  {[selectedResidence?.name, relieve.student.house ? `House ${relieve.student.house}` : '', `Allotted on ${formatDate(relieve.student.allottedOn || relieve.student.mappedAt)}`].filter(Boolean).join(' · ')}
                </div>
              </div>
              <button type="button" className="legacy-modal-close" aria-label="Close" disabled={isRelieving} onClick={() => setRelieve(null)}>
                <Icon className="ti ti-close" />
              </button>
            </div>
            <div className="legacy-modal-body">
              <div className="asset-form-section">
                <div className="asset-form-section-title"><Icon className="ti ti-receipt" /> Payment History</div>
                <p className="field-hint" style={{ margin: '0 0 10px' }}>Only this stay{relieveStay?.allottedOn ? ` (from ${formatDate(relieveStay.allottedOn)})` : ''} is shown: what was invoiced and paid for it, and the caution deposit held for it. Rent is due in advance, within the first 5 days of each month.</p>
                {!canSeeFees && <p className="field-hint" style={{ margin: 0 }}>You do not have access to hostel fees, so the payment history is not shown.</p>}
                {relieve.loading && <p className="field-hint" style={{ margin: 0 }} aria-busy="true">Loading the payment history…</p>}
                {relieve.error && <p className="field-error" style={{ margin: 0, color: '#dc2626' }} role="alert">{relieve.error}</p>}
                {relieve.statement && !relieveStay && <p className="field-hint" style={{ margin: 0 }}>There is no payment history for this stay.</p>}
                {relieveStay && (
                  <>
                    <div className="rd-stats-inline" style={{ marginBottom: 12 }}>
                      <div className="rd-stat"><span className="rd-stat-val">{money(relieveStay.totals.invoiced, relieveStay.totals.currency)}</span><span className="rd-stat-lbl">Invoiced</span></div>
                      <div className="rd-stat"><span className="rd-stat-val" style={{ color: '#059669' }}>{money(relieveStay.totals.paid, relieveStay.totals.currency)}</span><span className="rd-stat-lbl">Paid</span></div>
                      <div className="rd-stat"><span className="rd-stat-val" style={{ color: relieveStay.totals.balance > 0 ? '#dc2626' : undefined }}>{money(relieveStay.totals.balance, relieveStay.totals.currency)}</span><span className="rd-stat-lbl">Balance Due</span></div>
                      <div className="rd-stat"><span className="rd-stat-val">{money(relieveStay.totals.depositPaid, relieveStay.totals.currency)}</span><span className="rd-stat-lbl">Deposit Paid</span></div>
                    </div>
                    <div className="students-table-container" style={{ marginTop: 0 }}>
                      <table className="students-table">
                        <thead>
                          <tr>
                            <th>Invoice</th>
                            <th className="center-align">Amount</th>
                            <th className="center-align">Paid</th>
                            <th>Due On</th>
                            <th>Paid On</th>
                            <th>Mode</th>
                            <th>Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {relieveStay.invoices.length === 0 ? (
                            <tr><td colSpan={7} className="center-align muted">No hostel fee invoice has been raised for this stay.</td></tr>
                          ) : relieveStay.invoices.map((invoice) => (
                            <tr key={invoice.id}>
                              <td>
                                <div className="batch-name">{invoice.title}</div>
                                {invoice.residenceName && invoice.residenceName !== selectedResidence?.name ? <div className="course-info muted">{invoice.residenceName}</div> : null}
                              </td>
                              <td className="center-align">{money(invoice.amount, invoice.currency)}</td>
                              <td className="center-align">{money(invoice.amountPaid, invoice.currency)}</td>
                              <td>{formatDate(invoice.dueOn)}</td>
                              <td>{invoice.paidOn ? formatDate(invoice.paidOn) : '—'}</td>
                              <td>{invoice.mode || '—'}</td>
                              <td>
                                <span
                                  className={`badge ${invoice.status === 'paid' ? 'badge-success' : 'badge-warning'}`}
                                  style={invoice.status === 'overdue' ? { background: '#fee2e2', color: '#b91c1c' } : undefined}
                                >
                                  {invoice.status}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    {relieveStay.earlier?.invoices?.length > 0 && (
                      <div style={{ marginTop: 14 }}>
                        <div className="asset-form-section-title" style={{ color: '#b91c1c' }}>
                          <Icon className="ti ti-alert" /> Still unpaid from an earlier stay: {money(relieveStay.earlier.balance)}
                        </div>
                        <p className="field-hint" style={{ margin: '0 0 8px' }}>Not part of this stay, and not counted in the figures above.</p>
                        <div className="students-table-container" style={{ marginTop: 0 }}>
                          <table className="students-table">
                            <thead>
                              <tr>
                                <th>Invoice</th>
                                <th className="center-align">Amount</th>
                                <th className="center-align">Paid</th>
                                <th className="center-align">Balance</th>
                                <th>Due On</th>
                              </tr>
                            </thead>
                            <tbody>
                              {relieveStay.earlier.invoices.map((invoice) => (
                                <tr key={invoice.id}>
                                  <td>
                                    <div className="batch-name">{invoice.title}</div>
                                    {invoice.residenceName ? <div className="course-info muted">{invoice.residenceName}</div> : null}
                                  </td>
                                  <td className="center-align">{money(invoice.amount, invoice.currency)}</td>
                                  <td className="center-align">{money(invoice.amountPaid, invoice.currency)}</td>
                                  <td className="center-align" style={{ color: '#dc2626' }}>{money(invoice.balance, invoice.currency)}</td>
                                  <td>{formatDate(invoice.dueOn)}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>

              <div className="asset-form-section">
                <div className="asset-form-section-title"><Icon className="ti ti-pencil" /> Relieving Details</div>
                <div className="asset-form-grid">
                  <label className="field-cell">
                    <div className={`float-field float-always ${relieveErrors.relievedOn ? 'has-error' : ''}`}>
                      <input
                        type="date"
                        className="float-control"
                        aria-label="Relieving date"
                        max={instituteToday()}
                        value={relieveForm.relievedOn}
                        disabled={isRelieving}
                        onChange={(e) => { setRelieveForm((f) => ({ ...f, relievedOn: e.target.value })); setRelieveErrors((errs) => ({ ...errs, relievedOn: '', form: '' })); }}
                      />
                      <span className="float-label">Relieving Date <span className="req">*</span></span>
                    </div>
                    {relieveErrors.relievedOn && <span className="field-error">{relieveErrors.relievedOn}</span>}
                  </label>
                  <label className="field-cell">
                    <div className={`float-field float-always ${relieveErrors.refundAmount ? 'has-error' : ''}`}>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        className="float-control"
                        aria-label="Refund amount"
                        placeholder="0 for no refund"
                        value={relieveForm.refundAmount}
                        disabled={isRelieving}
                        onChange={(e) => { setRelieveForm((f) => ({ ...f, refundAmount: e.target.value })); setRelieveErrors((errs) => ({ ...errs, refundAmount: '', form: '' })); }}
                      />
                      <span className="float-label">Refund Amount ({currencySymbol()}) <span className="req">*</span></span>
                    </div>
                    {relieveErrors.refundAmount
                      ? <span className="field-error">{relieveErrors.refundAmount}</span>
                      : <span className="cn-field-hint">Worked out by you; nothing is calculated or pro-rated.</span>}
                  </label>
                  <label className="field-cell full-span">
                    <div className={`float-field float-textarea ${relieveErrors.notes ? 'has-error' : ''}`}>
                      <textarea
                        className="float-control"
                        aria-label="Relieving notes"
                        placeholder=" "
                        rows={3}
                        maxLength={240}
                        value={relieveForm.notes}
                        disabled={isRelieving}
                        onChange={(e) => { setRelieveForm((f) => ({ ...f, notes: e.target.value })); setRelieveErrors((errs) => ({ ...errs, notes: '', form: '' })); }}
                      />
                      <span className="float-label">Notes (how the refund was worked out)</span>
                    </div>
                    {relieveErrors.notes && <span className="field-error">{relieveErrors.notes}</span>}
                  </label>
                </div>
                {relieveErrors.form && <p className="field-error" style={{ margin: '10px 0 0', color: '#dc2626' }} role="alert">{relieveErrors.form}</p>}
              </div>
            </div>
            <div className="legacy-modal-footer" style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', padding: 16 }}>
              <button type="button" className="legacy-btn" disabled={isRelieving} onClick={() => setRelieve(null)}>Cancel</button>
              <button type="submit" className="legacy-btn legacy-btn-danger" disabled={isRelieving}>
                {isRelieving ? (<><Icon className="ti ti-reload" /> Relieving...</>) : (<><Icon className="ti ti-export" /> Relieve Student</>)}
              </button>
            </div>
          </form>
        </div>
      )}

      {reportsResidence && (
        <HostelReportsDrawer
          residence={reportsResidence}
          onClose={() => setReportsResidence(null)}
          onBlocked={() => showToast('info', 'Pop-up blocked', 'Allow pop-ups for this site to print the report.')}
        />
      )}

      {/* ── Confirm Dialog ────────────────────────────────────────────── */}
      <div className={`legacy-modal-backdrop ${confirmAction ? 'active' : ''}`} onClick={() => !isConfirming && setConfirmAction(null)}>
        <div className="legacy-modal-dialog legacy-confirm" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
          <div className={`legacy-modal-header ${confirmAction?.danger ? 'legacy-danger-header' : ''}`}>
            <h3>{confirmAction?.danger && <Icon className="ti ti-alert" />} {confirmAction?.title || 'Confirm'}</h3>
            <button type="button" className="legacy-modal-close" onClick={() => !isConfirming && setConfirmAction(null)}>
              <Icon className="ti ti-close" />
            </button>
          </div>
          <div className="legacy-modal-body">
            <p className="legacy-confirm-copy">{confirmAction?.message}</p>
          </div>
          <div className="legacy-modal-footer">
            <button type="button" className="legacy-btn legacy-btn-default" disabled={isConfirming} onClick={() => setConfirmAction(null)}>Cancel</button>
            <button
              type="button"
              className={`legacy-btn ${confirmAction?.danger ? 'legacy-btn-danger' : 'legacy-btn-success'}`}
              disabled={isConfirming}
              onClick={runConfirm}
            >
              {isConfirming ? 'Working...' : (confirmAction?.confirmLabel || 'Confirm')}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}

function InfoItem({ icon, label, value, full }) {
  return (
    <div className={`rd-info-item ${full ? 'rd-info-full' : ''}`}>
      <span className="rd-info-icon"><Icon className={`ti ${icon}`} /></span>
      <div className="rd-info-text">
        <small>{label}</small>
        <div className="rd-info-value">{value || '—'}</div>
      </div>
    </div>
  );
}
