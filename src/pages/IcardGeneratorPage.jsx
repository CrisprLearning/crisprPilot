import React, { useCallback, useEffect, useMemo, useState } from 'react';
import MultiSelectDropdown from '../components/MultiSelectDropdown';
import HeaderActions from '../components/HeaderActions';
import { Can, usePermission } from '../lib/userStore';
import { PERMS } from '../lib/permissions';
import useDebouncedValue from '../hooks/useDebouncedValue';
import {
  generateIcards,
  getCandidateProfile,
  listBatches,
  listCandidates,
  listIcardAudit,
  recordIcardAudit,
} from '../lib/icardApi';
import { apiErrorMessage } from '../lib/api';
import {
  absolutifyAssets,
  buildPrintDocument,
  buildQrImageTag,
  fitScale,
  listIcardTemplates,
  loadIcardTemplate,
  renderTemplate,
  wrapForFrame,
} from '../lib/icardTemplate';
import Icon from '../components/Icon';
import SearchBar from '../components/SearchBar';
import StateBlock from '../components/StateBlock';
import { alertDialog } from '../components/DialogHost';
import Select from '../components/Select';
import { formatInstitute } from '../lib/instituteTime';
import { formatPhone } from '../lib/phone';
import { useToast } from '../lib/toast';
import { batchLabelWithJourney } from '../lib/prepJourneys';
import { cachedPhotoUrl, cachedPhotoUrls, readyPhotoUrl } from '../lib/photoCache';

const TEMPLATE_ROOT = '/templates/id-card-student';

// Standard 7-slot pagination window with '…' ellipsis, shared across pages.
function getPageNumbers(currentPage, totalPages) {
  const pages = [];
  if (totalPages <= 7) {
    for (let i = 1; i <= totalPages; i += 1) pages.push(i);
    return pages;
  }
  pages.push(1);
  if (currentPage > 4) pages.push('...');
  const start = Math.max(2, currentPage - 1);
  const end = Math.min(totalPages - 1, currentPage + 1);
  for (let i = start; i <= end; i += 1) pages.push(i);
  if (currentPage < totalPages - 3) pages.push('...');
  pages.push(totalPages);
  return pages;
}

// Walk a (possibly nested) object and return a flat list of `{ path, label }`
// entries for every leaf value.  Leaves are: strings, numbers, booleans, null,
// or arrays of those.  This drives the placeholder→field mapping dropdown.
function flattenFields(obj, prefix = '', out = []) {
  if (obj == null || typeof obj !== 'object') return out;
  Object.entries(obj).forEach(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      flattenFields(value, path, out);
    } else {
      out.push({ path, label: prettyLabel(path) });
    }
  });
  return out;
}

function prettyLabel(path) {
  return path
    .split('.')
    .map((seg) =>
      seg
        // camelCase → camel Case
        .replace(/([a-z])([A-Z])/g, '$1 $2')
        // snake_case → snake case
        .replace(/_/g, ' ')
        // Title Case
        .replace(/\b\w/g, (c) => c.toUpperCase())
    )
    .join(' › ');
}

// Heuristic auto-mapping: pick the best field match for a placeholder by
// normalising both sides (strip non-alphanum, lowercase) and looking for an
// exact match or a token containment.
function autoMatch(placeholder, fieldPaths) {
  const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
  const target = norm(placeholder);
  if (!target) return '';
  // Exact full-path match
  const exact = fieldPaths.find((p) => norm(p) === target);
  if (exact) return exact;
  // Exact last-segment match
  const lastSeg = fieldPaths.find((p) => norm(p.split('.').pop()) === target);
  if (lastSeg) return lastSeg;
  // Contains (either direction) — pick the shortest match
  const contains = fieldPaths
    .filter((p) => {
      const n = norm(p);
      return n.includes(target) || target.includes(n);
    })
    .sort((a, b) => a.length - b.length);
  return contains[0] || '';
}

// Explicit placeholder → profile-field bindings. These take priority over the
// generic name heuristic so the card always sources from the intended field
// even when the names don't line up (e.g. the Guardian line ← parentMobile).
// `match` is tested against the template placeholder; `field` is matched against
// a profile field's last path segment.
const FIELD_BINDINGS = [
  { match: /(PHOTO|AVATAR|IMAGE|PIC)/i, field: 'idPhoto' },
  { match: /ADDRESS/i,                  field: 'address' },
  { match: /(GUARDIAN|PARENT)/i,        field: 'parentMobile' },
  { match: /(DOB|BIRTH)/i,              field: 'studentDOB' },
];

// Resolve a forced field path for a placeholder via FIELD_BINDINGS, returning
// '' when there's no binding or the bound field isn't present in the profile.
function boundFieldPath(placeholder, fieldPaths) {
  const binding = FIELD_BINDINGS.find((b) => b.match.test(placeholder));
  if (!binding) return '';
  return fieldPaths.find((p) => p.split('.').pop() === binding.field) || '';
}

function getByPath(obj, path) {
  if (!obj || !path) return undefined;
  return path.split('.').reduce((acc, key) => (acc == null ? undefined : acc[key]), obj);
}

// Treat any placeholder whose name mentions PHOTO/AVATAR/IMAGE as an image URL
// field (thumbnail in the edit modal; never joined from several fields).
function isPhotoField(p) {
  return /(PHOTO|AVATAR|IMAGE|PIC)/i.test(p);
}

// A placeholder maps to an ordered list of field paths. Older single-path
// entries are read as a one-item list.
function mappedPaths(entry) {
  if (Array.isArray(entry)) return entry;
  return entry ? [entry] : [];
}

function fieldText(v) {
  if (v == null) return '';
  if (Array.isArray(v)) return v.filter((x) => x != null && x !== '').join(', ');
  return String(v).trim();
}

// Resolve one placeholder for a student: the picked fields' values, in pick
// order, joined with ", " (e.g. "Last Institution, Place"). Empty fields are
// skipped. Photo placeholders take the first field that has a value.
const PHONE_PATH = /(^|\.)(mobile|phone|\w*Mobile)$/;

function resolveMapped(student, entry, placeholder) {
  const parts = mappedPaths(entry)
    // A phone (mobile, registeredMobile, parentMobile…) prints with its country code: "+91 9876543210".
    .map((path) => (PHONE_PATH.test(path) ? formatPhone(student, path) : fieldText(getByPath(student, path))))
    .filter(Boolean);
  if (parts.length === 0) return '';
  return isPhotoField(placeholder) ? parts[0] : parts.join(', ');
}

function formatTimestamp(value) {
  if (!value) return '—';
  const num = Number(value);
  const d = Number.isFinite(num) && num > 0
    ? new Date(num < 1e11 ? num * 1000 : num)
    : new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return formatInstitute(d.getTime(), {
    day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });
}

function valuesForStudent(student, mapping, defaults, metadata) {
  const out = {};
  Object.keys(defaults).forEach((k) => { out[k] = defaults[k] || ''; });
  Object.entries(mapping).forEach(([placeholder, entry]) => {
    const v = resolveMapped(student, entry, placeholder);
    if (v !== '') out[placeholder] = v;
    else if (out[placeholder] == null) out[placeholder] = '';
  });
  // If `printQR=true`, derive {{PRINT_QR}} from the value of the placeholder
  // named in `printQR.id` (e.g. STUDENT_ID).  This lets templates drop in
  // `{{PRINT_QR}}` and have it dynamically replaced by a QR code per student.
  if (metadata?.printQR && metadata?.printQRId) {
    const qrValue = out[metadata.printQRId];
    out.PRINT_QR = qrValue ? buildQrImageTag(qrValue) : '';
  }
  return out;
}

// ── Photos on the cards ──
// A card's photo is drawn from the copy this browser keeps (photoCache.js).

function photoAddresses(values) {
  return Object.keys(values).filter((p) => isPhotoField(p) && typeof values[p] === 'string' && values[p]).map((p) => values[p]);
}

// `values` with every photo address replaced by what `addressOf` gives for it.
function withPhotos(values, addressOf) {
  const out = { ...values };
  Object.keys(out).forEach((p) => {
    if (isPhotoField(p) && typeof out[p] === 'string' && out[p]) out[p] = addressOf(out[p]) || '';
  });
  return out;
}

// For the on-screen previews: a photo still being read is left empty for that
// moment, so the preview never asks the CDN for it itself.
function useLocalPhotos(values) {
  const [loaded, setLoaded] = useState({});
  useEffect(() => {
    let cancelled = false;
    photoAddresses(values).filter((url) => !readyPhotoUrl(url)).forEach((url) => {
      cachedPhotoUrl(url).then((src) => { if (!cancelled) setLoaded((cur) => ({ ...cur, [url]: src })); });
    });
    return () => { cancelled = true; };
  }, [values]);
  return useMemo(() => withPhotos(values, (url) => readyPhotoUrl(url) || loaded[url]), [values, loaded]);
}

// For the print page: each student's values with their photo's local copy. A
// photo that is not here within a moment keeps its own address, so the new tab
// still opens while the browser counts it as the user's click.
async function printValues(students, valuesFor) {
  const values = students.map(valuesFor);
  const local = await cachedPhotoUrls(values.flatMap(photoAddresses), 2000);
  const byStudent = new Map(students.map((s, i) => [s, withPhotos(values[i], (url) => local.get(url) || url)]));
  return (student) => byStudent.get(student);
}

function openInNewTab(html) {
  const win = window.open('', '_blank');
  if (!win) {
    alertDialog({ title: 'Pop-up Blocked', message: 'Please allow pop-ups for this site.' });
    return false;
  }
  win.document.open();
  win.document.write(html);
  win.document.close();
  return true;
}

// The placeholder mapping is built from one student's profile fields. Any
// real student will do, so take the first one the list returns.
async function loadSampleProfile() {
  const list = await listCandidates({ page: 1, size: 1 });
  const first = (list?.data || [])[0];
  const id = first?.id ?? first?.candidateId;
  if (!id) return null;
  return getCandidateProfile(id);
}

export default function IcardGeneratorPage() {
  const showToast = useToast();
  const { can } = usePermission();

  // Templates available under /templates/id-card-student/*
  const [templates, setTemplates] = useState([]);
  const [selectedTemplatePath, setSelectedTemplatePath] = useState(null);
  const [templatesError, setTemplatesError] = useState(null);

  // Active template
  const [template, setTemplate] = useState(null);
  const [templateError, setTemplateError] = useState(null);
  const [mapping, setMapping] = useState({});

  // Dynamic candidate schema, derived from a sample profile API response.
  const [sampleProfile, setSampleProfile] = useState(null);
  const [studentFields, setStudentFields] = useState([]);
  const [profileError, setProfileError] = useState(null);

  // Audit log (shown in the history drawer)
  const [historyOpen, setHistoryOpen] = useState(false);
  const [audit, setAudit] = useState([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState(null);
  const [auditSearch, setAuditSearch] = useState('');
  const debouncedAuditSearch = useDebouncedValue(auditSearch);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [total, setTotal] = useState(0);

  // Generate modal (batches)
  const [modalOpen, setModalOpen] = useState(false);
  const [batches, setBatches] = useState([]);
  const [batchesLoading, setBatchesLoading] = useState(false);
  const [selectedBatchIds, setSelectedBatchIds] = useState([]);
  const [batchSearch, setBatchSearch] = useState('');
  const [generating, setGenerating] = useState(false);

  // Generate modal (individual students)
  const [studentsModalOpen, setStudentsModalOpen] = useState(false);
  const [studentSearch, setStudentSearch] = useState('');
  const [candidates, setCandidates] = useState([]);
  const [candidatesLoading, setCandidatesLoading] = useState(false);
  const [selectedCandidates, setSelectedCandidates] = useState({}); // id → candidate

  // Single-student preview + edit modal
  const [singleEditOpen, setSingleEditOpen] = useState(false);
  const [singleEditStudent, setSingleEditStudent] = useState(null);
  const [singleEditValues, setSingleEditValues] = useState({}); // placeholder → string
  const [singleEditMapping, setSingleEditMapping] = useState({}); // placeholder → field paths

  // "Preview for a Student" preview picker (drives the live preview pane)
  const [previewPickerOpen, setPreviewPickerOpen] = useState(false);
  const [previewSearch, setPreviewSearch] = useState('');
  const [previewCandidates, setPreviewCandidates] = useState([]);
  const [previewCandidatesLoading, setPreviewCandidatesLoading] = useState(false);
  const [previewStudent, setPreviewStudent] = useState(null); // loaded profile shown in preview
  const [previewStudentLabel, setPreviewStudentLabel] = useState('');
  const [previewLoadingId, setPreviewLoadingId] = useState(null);

  // Discover available templates + load a sample candidate profile once.
  useEffect(() => {
    let cancelled = false;
    Promise.all([
      listIcardTemplates(TEMPLATE_ROOT).catch((err) => {
        setTemplatesError(err.message || 'Could not list templates');
        return [];
      }),
      loadSampleProfile().catch((err) => {
        setProfileError(err?.response?.data?.message || err.message || 'Could not load a student profile');
        return null;
      }),
    ]).then(([tpls, profileResp]) => {
      if (cancelled) return;
      setTemplates(tpls);
      if (tpls.length > 0) setSelectedTemplatePath(tpls[0].path);

      const profileData = profileResp?.data || profileResp || null;
      setSampleProfile(profileData);
      setStudentFields(profileData ? flattenFields(profileData) : []);
    });
    return () => { cancelled = true; };
  }, []);

  // Load (or reload) the active template whenever the user changes selection
  // or the candidate schema becomes available (so auto-mapping uses live keys).
  useEffect(() => {
    if (!selectedTemplatePath) return;
    let cancelled = false;
    setTemplate(null);
    setTemplateError(null);
    loadIcardTemplate(selectedTemplatePath)
      .then((tpl) => {
        if (cancelled) return;
        setTemplate(tpl);
        const fieldPaths = studentFields.map((f) => f.path);
        const seed = {};
        tpl.placeholders.forEach((p) => {
          // Forced bindings (photo→idPhoto, address, guardian→parentMobile,
          // dob→studentDOB) win; otherwise fall back to the name heuristic.
          const path = boundFieldPath(p, fieldPaths) || autoMatch(p, fieldPaths);
          seed[p] = path ? [path] : [];
        });
        setMapping(seed);
      })
      .catch((err) => {
        if (cancelled) return;
        setTemplateError(err.message || 'Could not load template');
      });
    return () => { cancelled = true; };
  }, [selectedTemplatePath, studentFields]);

  // Load audit log.
  const loadAudit = useCallback(async () => {
    setAuditLoading(true);
    setAuditError(null);
    try {
      const data = await listIcardAudit({
        page,
        size: pageSize,
        searchKey: debouncedAuditSearch.trim() || undefined,
      });
      const rows = data?.data || [];
      setAudit(rows);
      setTotal(data?.meta?.total || rows.length || 0);
    } catch (err) {
      setAuditError(err?.response?.data?.message || err.message || 'Failed to load audit log');
      setAudit([]);
      setTotal(0);
    } finally {
      setAuditLoading(false);
    }
  }, [page, pageSize, debouncedAuditSearch]);

  // The 2s-debounced search value (debouncedAuditSearch) already keeps us from
  // hammering the API on every keystroke; reload whenever it (or paging) changes
  // while the history drawer is open.
  useEffect(() => { if (historyOpen) loadAudit(); }, [historyOpen, loadAudit]);

  useEffect(() => { setPage(1); }, [debouncedAuditSearch]);

  const fieldPaths = useMemo(() => studentFields.map((f) => f.path), [studentFields]);
  const fieldLabels = useMemo(
    () => Object.fromEntries(studentFields.map((f) => [f.path, f.label])),
    [studentFields]
  );
  const fieldLabel = useCallback((path) => fieldLabels[path] || prettyLabel(path), [fieldLabels]);

  // Live preview using the sample profile from the API so the dropdown and
  // preview agree on the shape of the data.
  const previewValues = useMemo(() => {
    if (!template) return {};
    return valuesForStudent(previewStudent || sampleProfile || {}, mapping, template.metadata.placeholders, template.metadata);
  }, [template, mapping, sampleProfile, previewStudent]);

  const shownPreviewValues = useLocalPhotos(previewValues);
  const previewFront = useMemo(
    () => (template ? absolutifyAssets(renderTemplate(template.front, shownPreviewValues), template.baseHref) : ''),
    [template, shownPreviewValues]
  );
  const previewBack = useMemo(
    () => (template ? absolutifyAssets(renderTemplate(template.back, shownPreviewValues), template.baseHref) : ''),
    [template, shownPreviewValues]
  );

  // ── Individual student picker ─────────────────────────────────────────
  const openStudentsModal = useCallback(() => {
    setStudentsModalOpen(true);
    setStudentSearch('');
    setSelectedCandidates({});
  }, []);

  // Debounced search against the candidate list API while the picker is open.
  useEffect(() => {
    if (!studentsModalOpen) return undefined;
    let cancelled = false;
    setCandidatesLoading(true);
    const timer = setTimeout(async () => {
      try {
        const data = await listCandidates({ page: 1, size: 50, searchKey: studentSearch.trim() || undefined });
        if (!cancelled) setCandidates(data?.data || []);
      } catch (err) {
        if (!cancelled) {
          setCandidates([]);
          showToast('error', 'Students', err?.response?.data?.message || 'Could not load students');
        }
      } finally {
        if (!cancelled) setCandidatesLoading(false);
      }
    }, 300);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [studentsModalOpen, studentSearch, showToast]);

  const toggleCandidate = (cand) => {
    const id = cand.id || cand.candidateId || cand.candidateKey;
    if (!id) return;
    setSelectedCandidates((cur) => {
      const next = { ...cur };
      if (next[id]) delete next[id];
      else next[id] = cand;
      return next;
    });
  };

  const openPreviewPicker = useCallback(() => {
    setPreviewPickerOpen(true);
    setPreviewSearch('');
  }, []);

  // Debounced search against the candidate list API while the preview picker is open.
  useEffect(() => {
    if (!previewPickerOpen) return undefined;
    let cancelled = false;
    setPreviewCandidatesLoading(true);
    const timer = setTimeout(async () => {
      try {
        const data = await listCandidates({ page: 1, size: 50, searchKey: previewSearch.trim() || undefined });
        if (!cancelled) setPreviewCandidates(data?.data || []);
      } catch (err) {
        if (!cancelled) {
          setPreviewCandidates([]);
          showToast('error', 'Students', err?.response?.data?.message || 'Could not load students');
        }
      } finally {
        if (!cancelled) setPreviewCandidatesLoading(false);
      }
    }, 300);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [previewPickerOpen, previewSearch, showToast]);

  const choosePreviewStudent = useCallback(async (cand) => {
    const id = cand.id || cand.candidateId || cand.candidateKey;
    if (!id) return;
    setPreviewLoadingId(id);
    try {
      const profile = await getCandidateProfile(id)
        .then((resp) => resp?.data || resp || null);
      if (!profile) {
        showToast('error', 'Profile', 'Could not load this student’s profile.');
        return;
      }
      setPreviewStudent(profile);
      setPreviewStudentLabel(cand.name || profile.name || `ID ${id}`);
      setPreviewPickerOpen(false);
    } catch (err) {
      showToast('error', 'Profile', err?.response?.data?.message || 'Could not load this student’s profile.');
    } finally {
      setPreviewLoadingId(null);
    }
  }, [showToast]);

  const clearPreviewStudent = useCallback(() => {
    setPreviewStudent(null);
    setPreviewStudentLabel('');
  }, []);

  const handleGenerateForSelected = useCallback(async () => {
    if (!template) {
      showToast('error', 'Template', 'Template hasn’t loaded yet.');
      return;
    }
    const ids = Object.keys(selectedCandidates);
    if (ids.length === 0) {
      showToast('error', 'Pick students', 'Select at least one student to continue.');
      return;
    }
    setGenerating(true);
    try {
      // One call returns every picked student's card profile. Keep the
      // picked row + profile + id together so the audit never loses the
      // candidateId even if profile fields differ.
      const result = await generateIcards({ candidateIds: ids.map(Number).filter(Boolean) });
      const valid = (result?.data || []).map((card) => ({
        id: String(card.candidateId),
        cand: selectedCandidates[card.candidateId] || selectedCandidates[String(card.candidateId)],
        profile: card.profile,
      }));
      const students = valid.map((p) => p.profile);
      if (students.length === 0) {
        showToast('error', 'No profiles', 'Could not load profile data for the selected students.');
        return;
      }

      // SINGLE-STUDENT FLOW: open the edit/preview modal instead of printing
      // immediately. Pre-populate every placeholder with the resolved value so
      // the user starts from the live data and can tweak any field.
      if (students.length === 1) {
        const student = students[0];
        const baseline = valuesForStudent(student, mapping, template.metadata.placeholders, template.metadata);
        const seed = {};
        template.placeholders.forEach((p) => {
          seed[p] = baseline[p] != null ? String(baseline[p]) : '';
        });
        setSingleEditStudent(student);
        setSingleEditValues(seed);
        setSingleEditMapping(mapping);
        setStudentsModalOpen(false);
        setSingleEditOpen(true);
        return;
      }

      const html = buildPrintDocument({
        template,
        students,
        valuesFor: await printValues(students, (s) => valuesForStudent(s, mapping, template.metadata.placeholders, template.metadata)),
        title: 'Student ID Cards',
      });
      if (openInNewTab(html)) {
        showToast('success', 'Generated', `Opened ${students.length} ID card${students.length === 1 ? '' : 's'} in a new tab, ready to print.`);
        setStudentsModalOpen(false);
        recordIcardAudit(
          valid.map(({ id, cand, profile: s }) => ({
            candidateId: id,
            candidateName:
              s.name ||
              cand?.name ||
              [s.firstName, s.lastName].filter(Boolean).join(' ') ||
              '',
            type: 'Individual',
            templatePath: selectedTemplatePath,
          }))
        )
          .catch((err) => {
            showToast('error', 'Audit', err?.response?.data?.message || 'Could not record audit log.');
          })
          .finally(loadAudit);
      }
    } catch (err) {
      showToast('error', 'Generation failed', apiErrorMessage(err, 'Could not generate cards.'));
    } finally {
      setGenerating(false);
    }
  }, [template, selectedCandidates, mapping, showToast, loadAudit, selectedTemplatePath]);

  // Helper: list of placeholders the user can edit in the single-student modal.
  // STUDENT_ID (whatever placeholder the QR is tied to) is locked.  PRINT_QR is
  // derived and not directly editable.
  const editablePlaceholders = useMemo(() => {
    if (!template) return [];
    const lockedId = template.metadata.printQRId;
    return template.placeholders.filter((p) => p !== lockedId && p !== 'PRINT_QR');
  }, [template]);

  // Review & Edit: re-pick the source fields for one placeholder and refill its
  // text from this student's data (falling back to the template default).
  // The text stays editable afterwards.
  const changeSingleEditFields = useCallback((p, paths) => {
    setSingleEditMapping((cur) => ({ ...cur, [p]: paths }));
    const resolved = resolveMapped(singleEditStudent || {}, paths, p);
    const fallback = template?.metadata.placeholders[p] || '';
    setSingleEditValues((cur) => ({ ...cur, [p]: resolved || String(fallback) }));
  }, [singleEditStudent, template]);

  // Final values used by the single-student preview + print page: text fields from
  // singleEditValues, plus a freshly-built PRINT_QR sourced from the (locked)
  // STUDENT_ID placeholder so it always tracks the ID value.
  const singleEditEffectiveValues = useMemo(() => {
    if (!template) return {};
    const out = { ...singleEditValues };
    const idKey = template.metadata.printQRId;
    if (template.metadata.printQR && idKey) {
      const idValue = out[idKey];
      out.PRINT_QR = idValue ? buildQrImageTag(idValue) : '';
    }
    return out;
  }, [template, singleEditValues]);

  const singleEditShownValues = useLocalPhotos(singleEditEffectiveValues);
  const singleEditPreviewFront = useMemo(
    () => (template ? absolutifyAssets(renderTemplate(template.front, singleEditShownValues), template.baseHref) : ''),
    [template, singleEditShownValues]
  );
  const singleEditPreviewBack = useMemo(
    () => (template ? absolutifyAssets(renderTemplate(template.back, singleEditShownValues), template.baseHref) : ''),
    [template, singleEditShownValues]
  );

  const handleConfirmSingleEdit = useCallback(() => {
    if (!template || !singleEditStudent) return;
    setGenerating(true);
    try {
      const html = buildPrintDocument({
        template,
        students: [singleEditStudent],
        // Use the edited values verbatim for this single card.
        valuesFor: () => withPhotos(singleEditEffectiveValues, (url) => readyPhotoUrl(url) || url),
        title: 'Student ID Card',
      });
      if (openInNewTab(html)) {
        showToast('success', 'Generated', 'Opened the ID card in a new tab, ready to print.');
        setSingleEditOpen(false);

        // Audit the EDITED values — user may have changed name/ID/etc before
        // confirming.  ID is the locked QR-id placeholder; name is best-effort
        // pieced together from common placeholders or the original profile.
        const s = singleEditStudent;
        const idKey = template.metadata.printQRId;
        const editedId = (idKey && singleEditValues[idKey])
          || s.id || s.candidateId || s.candidateKey || '';
        const editedName =
          [singleEditValues.FIRST_NAME, singleEditValues.LAST_NAME].filter(Boolean).join(' ').trim()
          || singleEditValues.NAME
          || singleEditValues.FULL_NAME
          || s.name
          || [s.firstName, s.lastName].filter(Boolean).join(' ')
          || '';

        recordIcardAudit([{
          candidateId: editedId,
          candidateName: editedName,
          type: 'Individual',
          templatePath: selectedTemplatePath,
        }])
          .catch((err) => {
            showToast('error', 'Audit', err?.response?.data?.message || 'Could not record audit log.');
          })
          .finally(loadAudit);
      }
    } finally {
      setGenerating(false);
    }
  }, [template, singleEditStudent, singleEditValues, singleEditEffectiveValues, selectedTemplatePath, showToast, loadAudit]);

  const openModal = useCallback(async () => {
    setModalOpen(true);
    setSelectedBatchIds([]);
    setBatchSearch('');
    setBatchesLoading(true);
    try {
      const data = await listBatches({ page: 1, size: 200 });
      setBatches(data?.data || []);
    } catch (err) {
      showToast('error', 'Batches', err?.response?.data?.message || 'Could not load batches');
      setBatches([]);
    } finally {
      setBatchesLoading(false);
    }
  }, [showToast]);

  const filteredBatches = useMemo(() => {
    const q = batchSearch.trim().toLowerCase();
    if (!q) return batches;
    return batches.filter((b) =>
      `${b.name || ''} ${b.description || ''}`.toLowerCase().includes(q)
    );
  }, [batches, batchSearch]);

  const toggleBatch = (id) => {
    setSelectedBatchIds((cur) =>
      cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]
    );
  };

  const handleGenerateForAll = useCallback(async () => {
    if (!template) {
      showToast('error', 'Template', 'Template hasn’t loaded yet.');
      return;
    }
    if (selectedBatchIds.length === 0) {
      showToast('error', 'Pick batches', 'Select at least one batch to continue.');
      return;
    }
    setGenerating(true);
    try {
      // One call returns the card profile of every student in the batches,
      // with the batch each card is printed under.
      const result = await generateIcards({ batchIds: selectedBatchIds.map(Number).filter(Boolean) });
      const cards = result?.data || [];
      if (cards.length === 0) {
        showToast('error', 'No students', 'No students were found in the selected batches.');
        return;
      }
      if (result?.truncated) {
        showToast('error', 'Too many students', `Only the first ${cards.length} cards were generated. Select fewer batches to print the rest.`);
      }
      const batchNameByCandidate = {};
      const valid = cards.map((card) => {
        const id = String(card.candidateId);
        batchNameByCandidate[id] = card.batchName || '';
        return { id, profile: card.profile };
      });
      const students = valid.map((p) => p.profile);
      if (students.length === 0) {
        showToast('error', 'No profiles', 'Could not load profile data for the selected students.');
        return;
      }
      const html = buildPrintDocument({
        template,
        students,
        valuesFor: await printValues(students, (s) => valuesForStudent(s, mapping, template.metadata.placeholders, template.metadata)),
        title: 'Student ID Cards',
      });
      if (openInNewTab(html)) {
        showToast('success', 'Generated', `Opened ${students.length} ID card${students.length === 1 ? '' : 's'} in a new tab, ready to print.`);
        setModalOpen(false);
        // Audit one row per student.  candidateId is the EXACT id we used to
        // fetch the profile, so the row is never lost to id-field drift.
        recordIcardAudit(
          valid.map(({ id, profile: s }) => ({
            candidateId: id,
            candidateName: s.name || [s.firstName, s.lastName].filter(Boolean).join(' ') || '',
            type: batchNameByCandidate[id] || 'Batch',
            templatePath: selectedTemplatePath,
          }))
        )
          .catch((err) => {
            showToast('error', 'Audit', err?.response?.data?.message || 'Could not record audit log.');
          })
          .finally(loadAudit);
      }
    } catch (err) {
      showToast('error', 'Generation failed', apiErrorMessage(err, 'Could not generate cards.'));
    } finally {
      setGenerating(false);
    }
  }, [template, selectedBatchIds, mapping, showToast, loadAudit, selectedTemplatePath]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  // Card dimensions for preview iframes — use what the metadata declares.
  const cardW = template?.metadata.width || '85.6mm';
  const cardH = template?.metadata.height || '53.98mm';

  return (
    <section className="icard-generator-page data-table-page">

      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="fa fa-id-card-o" /></span>
          <div>
            <h2>ID Card Generator</h2>
            <p>Generate and print student ID cards from your saved templates.</p>
          </div>
        </div>
        <HeaderActions
          actions={[
            can(PERMS.ICARD_EDIT) && { key: 'batches', icon: 'fa-id-card-o', label: 'Generate for Batches', disabled: !template, onSelect: openModal },
            can(PERMS.ICARD_EDIT) && { key: 'individual', icon: 'fa-user', label: 'Generate for Individual', disabled: !template, onSelect: openStudentsModal },
            { key: 'history', icon: 'ti-history', label: 'History', onSelect: () => setHistoryOpen(true) },
          ]}
        />
      </div>

      {!template && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 16 }}>
          <label htmlFor="icard-template-select" style={{ fontSize: 12, color: 'var(--ink-2)', fontWeight: 600 }}>
            Template:
          </label>
          <Select
            id="icard-template-select"
            value={selectedTemplatePath || ''}
            onChange={(e) => setSelectedTemplatePath(e.target.value)}
            disabled={templates.length === 0}
            style={{ padding: '6px 10px', border: '1px solid var(--blue-87)', borderRadius: 6, fontSize: 13, minWidth: 240 }}
          >
            {templates.length === 0 && <option value="">No templates available</option>}
            {templates.map((t) => (
              <option key={t.path} value={t.path}>{t.reference}</option>
            ))}
          </Select>
          <span style={{ fontSize: 12, color: 'var(--muted)' }}>
            {templatesError ? '' : 'loading…'}
          </span>
          {templatesError && (
            <div style={{ fontSize: 12, color: 'var(--danger)' }}>{templatesError}</div>
          )}
        </div>
      )}

      {templateError && (
        <div style={{ padding: 12, background: 'var(--rose-94)', color: 'var(--danger)', borderRadius: 6, marginBottom: 16 }}>
          Couldn’t load template at <code>{selectedTemplatePath}</code>: {templateError}
        </div>
      )}

      {/* ── Template preview + placeholder mapping ─────────────────────── */}
      {template && (
        <Can
          permission={PERMS.ICARD_EDIT}
          fallback={null}
        >
          <section style={card}>
            <div style={{ ...cardHead, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <span>Choose a Template</span>
                <Select
                  id="icard-template-select"
                  value={selectedTemplatePath || ''}
                  onChange={(e) => setSelectedTemplatePath(e.target.value)}
                  disabled={templates.length === 0}
                  style={{ padding: '6px 10px', border: '1px solid var(--blue-87)', borderRadius: 6, fontSize: 13, minWidth: 220, fontWeight: 400 }}
                >
                  {templates.length === 0 && <option value="">No templates available</option>}
                  {templates.map((t) => (
                    <option key={t.path} value={t.path}>{t.reference}</option>
                  ))}
                </Select>
              </div>
              <button
                type="button"
                onClick={openPreviewPicker}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6, border: '1px solid var(--brand-ink)', borderRadius: 6, padding: '6px 14px', background: 'var(--panel)', color: 'var(--brand-ink)', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}
              >
                <Icon className="fa fa-user" />
                Preview for a Student
              </button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(280px, 380px) 1fr', gap: 18, padding: 16 }}>
              {/* Mapping table */}
              <div>
                <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 8 }}>
                  Map each placeholder to one or more data fields. Several fields are joined with a comma in the order you pick them. Defaults from pre-configured metadata are used when a student value is empty.
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {template.placeholders.map((p) => (
                    <div key={p} className="icard-map-row" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, alignItems: 'center' }}>
                      <code style={{ fontSize: 12, background: 'var(--panel-soft)', padding: '4px 8px', borderRadius: 4, overflowWrap: 'anywhere' }}>
                        {p}
                      </code>
                      <MultiSelectDropdown
                        value={mappedPaths(mapping[p])}
                        onChange={(paths) => setMapping((cur) => ({ ...cur, [p]: paths }))}
                        options={fieldPaths}
                        getLabel={fieldLabel}
                        allLabel="— Use default —"
                        searchPlaceholder="Search fields…"
                        buttonClassName="icard-map-trigger"
                        disabled={fieldPaths.length === 0}
                        joinSelected
                        panelMinWidth={260}
                      />
                    </div>
                  ))}
                  {studentFields.length === 0 && (
                    <div style={{ fontSize: 12, color: 'var(--orange-55)', background: 'var(--amber-97b)', padding: 8, borderRadius: 4 }}>
                      Couldn't load the candidate schema{profileError ? `: ${profileError}` : ''}. Dropdown options will appear once a sample profile loads.
                    </div>
                  )}
                </div>
                <details style={{ marginTop: 10 }}>
                  <summary style={{ fontSize: 12, color: 'var(--muted)', cursor: 'pointer' }}>See defaults from pre-configured metadata</summary>
                  <pre style={{ fontSize: 11, background: 'var(--surface-sunken)', padding: 8, borderRadius: 4, marginTop: 6, overflowX: 'auto' }}>
{Object.entries(template.metadata.placeholders)
  .map(([k, v]) => `${k} = ${v || '(empty)'}`)
  .join('\n')}
                  </pre>
                </details>
              </div>

              {/* Preview pane */}
              <div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
                  <div style={{ fontSize: 12, color: 'var(--muted)' }}>LIVE PREVIEW</div>
                  {previewStudent ? (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--brand-ink)', background: 'var(--brand-50)', border: '1px solid var(--teal-90)', borderRadius: 20, padding: '3px 10px', fontWeight: 600 }}>
                      <Icon className="fa fa-user" />
                      {previewStudentLabel}
                      <Icon
                        className="ti ti-close"
                        role="button"
                        tabIndex={0}
                        title="Show sample profile"
                        onClick={clearPreviewStudent}
                        onKeyDown={(e) => { if (e.key === 'Enter') clearPreviewStudent(); }}
                        style={{ cursor: 'pointer', marginLeft: 2 }} />
                    </span>
                  ) : (
                    <span style={{ fontSize: 12, color: '#94a3b8' }}>Sample profile</span>
                  )}
                </div>
                <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', background: 'var(--surface-sunken)', padding: 14, borderRadius: 6 }}>
                  <PreviewFrame
                    html={previewFront} width={cardW} height={cardH}
                    canvasW={template.metadata.canvasWidth} canvasH={template.metadata.canvasHeight}
                    label="FRONT"
                  />
                  <PreviewFrame
                    html={previewBack} width={cardW} height={cardH}
                    canvasW={template.metadata.canvasWidth} canvasH={template.metadata.canvasHeight}
                    label="BACK"
                  />
                </div>
              </div>
            </div>
          </section>
        </Can>
      )}

      {/* ── Generation history drawer (slides in from the right) ──────── */}
      {historyOpen && (
        <div className="legacy-modal-backdrop is-drawer drawer-wide active" onClick={() => setHistoryOpen(false)}>
          <div className="legacy-modal-dialog legacy-xl" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <div className="legacy-modal-header">
              <h3><Icon className="ti ti-history" /> ID Card Generation History</h3>
              <button type="button" className="legacy-modal-close" onClick={() => setHistoryOpen(false)}>
                <Icon className="ti ti-close" />
              </button>
            </div>
            <div className="legacy-modal-body">
              <div className="filter-bar">
                <SearchBar value={auditSearch} onChange={setAuditSearch} placeholder="Search by student, admin, type…" />
              </div>
              <div className="students-table-container">
                <table className={`students-table ${auditLoading ? 'thead-loading' : ''}`}>
                  <thead>
                    <tr>
                      <th>ID</th>
                      <th>Student</th>
                      <th>Type</th>
                      <th>Style</th>
                      <th>Date</th>
                      <th>Admin</th>
                    </tr>
                  </thead>
                  {auditLoading ? (
                  <tbody>
                    {Array.from({ length: 8 }, (_, i) => (
                      <tr key={`sk-${i}`}>
                        {Array.from({ length: 6 }, (_, j) => (
                          <td key={j}><div className="table-skeleton medium" /></td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                  ) : (
                  <tbody>
                    {audit.length === 0 && (
                      <tr>
                        <td colSpan={6}>
                          {auditError
                            ? <StateBlock error title="Could not load the print log">{auditError}</StateBlock>
                            : <StateBlock icon="ti-id-badge" title="No printed ID cards">{debouncedAuditSearch.trim() ? `Nothing matches "${debouncedAuditSearch.trim()}".` : 'No ID cards have been printed yet.'}</StateBlock>}
                        </td>
                      </tr>
                    )}
                    {audit.map((row, idx) => {
                      const id = row.candidateId || row.studentId || row.id || '—';
                      const name = row.candidateName || row.studentName || row.name || '—';
                      const type = row.type || row.batchName || 'Individual';
                      const printedAt = row.printedAt || row.createdAt || row.generatedAt;
                      const admin = row.admin || row.adminName || row.generatedByName || row.createdByName || '—';
                      const tplPath = row.templatePath || '';
                      const matched = templates.find((t) => t.path === tplPath);
                      // Prefer the resolved `reference` from metadata; fall back to
                      // the last path segment (e.g. "template-1") when unknown.
                      const style = matched?.reference
                        || matched?.metadata?.reference
                        || (tplPath ? tplPath.split('/').filter(Boolean).pop() : '—');
                      return (
                        <tr key={row.id || `${id}-${printedAt}-${idx}`}>
                          <td style={{ fontFamily: 'ui-monospace, monospace' }}>{id}</td>
                          <td>{name}</td>
                          <td>
                            <span className="status-pill" style={{
                              background: type === 'Individual' ? 'var(--warning-bg)' : 'var(--blue-93)',
                              color: type === 'Individual' ? 'var(--warning)' : 'var(--blue-49)',
                            }}>
                              {type}
                            </span>
                          </td>
                          <td title={tplPath || undefined}>{style}</td>
                          <td>printed on {formatTimestamp(printedAt)}</td>
                          <td>{admin}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                  )}
                </table>
                {total > 0 && (
                  <div className="pagination-container">
                    <div className="pagination-info">
                      <span>Showing {(page - 1) * pageSize + 1} to {Math.min(page * pageSize, total)} of {total} entries</span>
                      <Select
                        className="page-size-select"
                        value={pageSize}
                        onChange={(e) => { setPageSize(Number(e.target.value)); setPage(1); }}
                      >
                        {[10, 20, 50, 100].map((n) => (
                          <option key={n} value={n}>Show {n}</option>
                        ))}
                      </Select>
                    </div>
                    <div className="pagination-controls">
                      <button
                        type="button"
                        className="pagination-btn"
                        disabled={page <= 1}
                        onClick={() => setPage((p) => Math.max(1, p - 1))}
                      >
                        <Icon className="ti ti-angle-left" /> Previous
                      </button>
                      {getPageNumbers(page, totalPages).map((p, i) => (
                        p === '...' ? (
                          <span key={`e${i}`} className="pagination-ellipsis">...</span>
                        ) : (
                          <button
                            type="button"
                            key={p}
                            className={`pagination-btn${p === page ? ' active' : ''}`}
                            onClick={() => setPage(p)}
                          >
                            {p}
                          </button>
                        )
                      ))}
                      <button
                        type="button"
                        className="pagination-btn"
                        disabled={page >= totalPages}
                        onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      >
                        Next <Icon className="ti ti-angle-right" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── Generate modal ────────────────────────────────────────────── */}
      {modalOpen && (
        <div className="legacy-modal-backdrop active" onClick={() => !generating && setModalOpen(false)}>
          <div className="legacy-modal-dialog" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <div className="legacy-modal-header">
              <h3><Icon className="ti ti-id-badge" /> Generate ID Cards</h3>
              <button type="button" className="legacy-modal-close" onClick={() => !generating && setModalOpen(false)}>
                <Icon className="ti ti-close" />
              </button>
            </div>
            <div className="legacy-modal-body">
              <p style={{ margin: '0 0 12px', color: 'var(--muted)', fontSize: 13 }}>
                Pick one or more batches. A print page opens in a new tab with each student’s front and back on separate pages; print it or save it as a PDF from the browser.
              </p>
              <SearchBar style={{ marginBottom: 10 }} value={batchSearch} onChange={setBatchSearch} placeholder="Search batches…" />
              <div style={{ maxHeight: 320, overflowY: 'auto', border: '1px solid var(--line)', borderRadius: 6 }}>
                {batchesLoading && <div style={{ padding: 14, color: 'var(--muted)' }}>Loading batches…</div>}
                {!batchesLoading && filteredBatches.length === 0 && (
                  <div style={{ padding: 14, color: 'var(--muted)' }}>No batches found.</div>
                )}
                {!batchesLoading && filteredBatches.map((b) => {
                  const checked = selectedBatchIds.includes(b.id);
                  return (
                    <label key={b.id} style={{
                      display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px',
                      borderBottom: '1px solid var(--surface-sunken)', cursor: 'pointer',
                      background: checked ? 'var(--panel-soft)' : 'transparent',
                    }}>
                      <input type="checkbox" checked={checked} onChange={() => toggleBatch(b.id)} />
                      <div style={{ flex: 1 }}>
                        <div style={{ fontWeight: 600, fontSize: 13 }}>{batchLabelWithJourney(b.name || b.id, b)}</div>
                        {b.description && <div style={{ fontSize: 11, color: 'var(--muted)' }}>{b.description}</div>}
                      </div>
                      <span style={{ fontSize: 11, color: 'var(--muted)' }}>
                        {b.totalStudents ?? b.studentCount ?? ''}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
            <div className="legacy-modal-footer">
              <span style={{ fontSize: 12, color: 'var(--muted)', marginRight: 'auto' }}>{selectedBatchIds.length} batch(es) selected</span>
              <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setModalOpen(false)} disabled={generating}>Cancel</button>
              <button type="button" className="legacy-btn legacy-btn-success" onClick={handleGenerateForAll} disabled={generating || selectedBatchIds.length === 0}>
                {generating ? 'Generating…' : 'Generate for All'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Students picker modal ─────────────────────────────────────── */}
      {studentsModalOpen && (
        <div className="legacy-modal-backdrop active is-drawer drawer-wide" onClick={() => !generating && setStudentsModalOpen(false)}>
          <div className="legacy-modal-dialog legacy-large" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <div className="legacy-modal-header">
              <h3><Icon className="ti ti-id-badge" /> Generate ID Cards for Selected Students</h3>
              <button type="button" className="legacy-modal-close" onClick={() => !generating && setStudentsModalOpen(false)}>
                <Icon className="ti ti-close" />
              </button>
            </div>
            <div className="legacy-modal-body">
            <p style={{ margin: '0 0 12px', color: 'var(--muted)', fontSize: 13 }}>
              Search and pick one or more students. A print page opens in a new tab with each student’s front and back on separate pages; print it or save it as a PDF from the browser.
            </p>
            {Object.keys(selectedCandidates).length > 0 && (
              <div style={{ background: 'var(--panel-soft)', color: 'var(--blue-49)', padding: '6px 10px', borderRadius: 4, fontSize: 12, marginBottom: 10 }}>
                <Icon className="fa fa-check" style={{ marginRight: 6 }} />
                {Object.keys(selectedCandidates).length} student(s) selected
              </div>
            )}
            <SearchBar style={{ marginBottom: 10 }} value={studentSearch} onChange={setStudentSearch} placeholder="Search by name, email, or phone…" autoFocus />
            <div style={{ maxHeight: 380, overflowY: 'auto', border: '1px solid var(--line)', borderRadius: 6 }}>
              {candidatesLoading && <div style={{ padding: 14, color: 'var(--muted)' }}>Loading students…</div>}
              {!candidatesLoading && candidates.length === 0 && (
                <div style={{ padding: 14, color: 'var(--muted)', textAlign: 'center' }}>
                  {studentSearch ? 'No students match your search.' : 'No students found.'}
                </div>
              )}
              {!candidatesLoading && candidates.length > 0 && (
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                  <thead>
                    <tr style={{ textAlign: 'left', background: 'var(--surface-sunken)', color: 'var(--muted)' }}>
                      <th style={{ ...th, width: 38 }}>
                        <input
                          type="checkbox"
                          checked={
                            candidates.length > 0 &&
                            candidates.every((c) => selectedCandidates[c.id || c.candidateId || c.candidateKey])
                          }
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setSelectedCandidates((cur) => {
                              const next = { ...cur };
                              candidates.forEach((c) => {
                                const id = c.id || c.candidateId || c.candidateKey;
                                if (!id) return;
                                if (checked) next[id] = c;
                                else delete next[id];
                              });
                              return next;
                            });
                          }}
                        />
                      </th>
                      <th style={th}>Student</th>
                      <th style={th}>Email</th>
                      <th style={th}>Phone</th>
                    </tr>
                  </thead>
                  <tbody>
                    {candidates.map((c) => {
                      const id = c.id || c.candidateId || c.candidateKey;
                      const isSelected = Boolean(selectedCandidates[id]);
                      return (
                        <tr
                          key={id}
                          onClick={() => toggleCandidate(c)}
                          style={{
                            borderTop: '1px solid var(--surface-sunken)',
                            cursor: 'pointer',
                            background: isSelected ? 'var(--panel-soft)' : 'transparent',
                          }}
                        >
                          <td style={{ ...td, width: 38 }} onClick={(e) => e.stopPropagation()}>
                            <input type="checkbox" checked={isSelected} onChange={() => toggleCandidate(c)} />
                          </td>
                          <td style={td}>
                            <div style={{ fontWeight: 600 }}>{c.name || 'Unknown'}</div>
                            <div style={{ fontSize: 11, color: 'var(--muted)' }}>ID: {id}</div>
                          </td>
                          <td style={{ ...td, color: 'var(--ink-2)' }}>{c.email || '—'}</td>
                          <td style={{ ...td, color: 'var(--ink-2)' }}>{formatPhone(c, 'mobile') || formatPhone(c, 'registeredMobile') || '—'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
            </div>
            <div className="legacy-modal-footer">
              <span style={{ fontSize: 12, color: 'var(--muted)', marginRight: 'auto' }}>{Object.keys(selectedCandidates).length} student(s) selected</span>
              <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setStudentsModalOpen(false)} disabled={generating}>Cancel</button>
              <button type="button" className="legacy-btn legacy-btn-success" onClick={handleGenerateForSelected} disabled={generating || Object.keys(selectedCandidates).length === 0}>
                {generating ? 'Generating…' : `Generate (${Object.keys(selectedCandidates).length})`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── "Preview for a Student" preview picker modal ──────────────────── */}
      {previewPickerOpen && (
        <div className="legacy-modal-backdrop active" onClick={() => setPreviewPickerOpen(false)}>
          <div className="legacy-modal-dialog legacy-large" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <div className="legacy-modal-header">
              <h3><Icon className="ti ti-user" /> Preview ID Card for a Student</h3>
              <button type="button" className="legacy-modal-close" onClick={() => setPreviewPickerOpen(false)}>
                <Icon className="ti ti-close" />
              </button>
            </div>
            <div className="legacy-modal-body">
              <p style={{ margin: '0 0 12px', color: 'var(--muted)', fontSize: 13 }}>
                Search and select a registered student to see how their ID card will look with the current placeholder mapping.
              </p>
              <SearchBar style={{ marginBottom: 10 }} value={previewSearch} onChange={setPreviewSearch} placeholder="Search by name, email, or phone…" autoFocus />
              <div style={{ maxHeight: 380, overflowY: 'auto', border: '1px solid var(--line)', borderRadius: 6 }}>
                {previewCandidatesLoading && <div style={{ padding: 14, color: 'var(--muted)' }}>Loading students…</div>}
                {!previewCandidatesLoading && previewCandidates.length === 0 && (
                  <div style={{ padding: 14, color: 'var(--muted)', textAlign: 'center' }}>
                    {previewSearch ? 'No students match your search.' : 'No students found.'}
                  </div>
                )}
                {!previewCandidatesLoading && previewCandidates.length > 0 && (
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                    <thead>
                      <tr style={{ textAlign: 'left', background: 'var(--surface-sunken)', color: 'var(--muted)' }}>
                        <th style={th}>Student</th>
                        <th style={th}>Email</th>
                        <th style={th}>Phone</th>
                        <th style={{ ...th, width: 110 }}></th>
                      </tr>
                    </thead>
                    <tbody>
                      {previewCandidates.map((c) => {
                        const id = c.id || c.candidateId || c.candidateKey;
                        const loading = previewLoadingId === id;
                        return (
                          <tr
                            key={id}
                            onClick={() => !previewLoadingId && choosePreviewStudent(c)}
                            style={{ borderTop: '1px solid var(--surface-sunken)', cursor: previewLoadingId ? 'default' : 'pointer' }}
                          >
                            <td style={td}>
                              <div style={{ fontWeight: 600 }}>{c.name || 'Unknown'}</div>
                              <div style={{ fontSize: 11, color: 'var(--muted)' }}>ID: {id}</div>
                            </td>
                            <td style={{ ...td, color: 'var(--ink-2)' }}>{c.email || '—'}</td>
                            <td style={{ ...td, color: 'var(--ink-2)' }}>{formatPhone(c, 'mobile') || formatPhone(c, 'registeredMobile') || '—'}</td>
                            <td style={{ ...td, textAlign: 'right' }}>
                              <span style={{ color: 'var(--brand-ink)', fontWeight: 600 }}>
                                {loading ? 'Loading…' : 'Preview →'}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
            <div className="legacy-modal-footer">
              <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setPreviewPickerOpen(false)}>Close</button>
            </div>
          </div>
        </div>
      )}

      {/* ── Single-student preview + edit modal ───────────────────────── */}
      {singleEditOpen && template && (
        <div
          className="crispr-modal-backdrop active is-drawer drawer-xl"
          role="presentation"
          onMouseDown={(e) => { if (e.target === e.currentTarget && !generating) setSingleEditOpen(false); }}
        >
          <div className="crispr-modal-dialog" style={{ maxWidth: 820 }} role="dialog" aria-modal="true">
            <div className="crispr-modal-header">
              <h3><Icon className="ti ti-id-badge" /> Review &amp; Edit — {singleEditStudent?.name || 'Student'}</h3>
              <button type="button" className="crispr-modal-close" onClick={() => !generating && setSingleEditOpen(false)}>
                <Icon className="ti ti-close" />
              </button>
            </div>

            <div className="crispr-modal-body">
            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(280px, 380px) 1fr', gap: 18 }}>
              {/* Editable fields */}
              <div className="icard-edit-fields" style={{ display: 'flex', flexDirection: 'column', gap: 10, maxHeight: 460, overflowY: 'auto', paddingRight: 6 }}>
                {template.metadata.printQRId && (
                  <div>
                    <label style={editLabel}>
                      {prettyLabel(template.metadata.printQRId)} <span style={{ color: '#94a3b8', fontWeight: 400 }}></span>
                    </label>
                    <input
                      type="text"
                      value={singleEditValues[template.metadata.printQRId] || ''}
                      readOnly
                      style={{ ...editInput, background: 'var(--panel-soft)', color: 'var(--muted)' }}
                    />
                  </div>
                )}

                {editablePlaceholders.map((p) => {
                  const isPhoto = isPhotoField(p);
                  const value = singleEditValues[p] || '';
                  return (
                    <div key={p}>
                      <label style={editLabel}>
                        {prettyLabel(p)} {isPhoto ? <span style={{ color: '#94a3b8', fontWeight: 400 }}>(image URL)</span> : null}
                      </label>
                      <div style={{ marginBottom: 6 }}>
                        <MultiSelectDropdown
                          value={mappedPaths(singleEditMapping[p])}
                          onChange={(paths) => changeSingleEditFields(p, paths)}
                          options={fieldPaths}
                          getLabel={fieldLabel}
                          allLabel="— Use default —"
                          searchPlaceholder="Search fields…"
                          buttonClassName="icard-map-trigger"
                          disabled={fieldPaths.length === 0}
                          joinSelected
                          panelMinWidth={260}
                          panelZIndex={10000}
                        />
                      </div>
                      <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                        {isPhoto && (
                          <div style={{
                            width: 44, height: 44, borderRadius: 4, border: '1px solid var(--line)',
                            background: singleEditShownValues[p] ? `url(${JSON.stringify(singleEditShownValues[p])}) center/cover no-repeat` : '#f1f5f9',
                            flexShrink: 0,
                          }} />
                        )}
                        <input
                          type={isPhoto ? 'url' : 'text'}
                          value={value}
                          placeholder={isPhoto ? 'https://…' : ''}
                          onChange={(e) =>
                            setSingleEditValues((cur) => ({ ...cur, [p]: e.target.value }))
                          }
                          style={editInput}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Live preview */}
              <div>
                <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 8 }}>Live preview</div>
                <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', background: 'var(--surface-sunken)', padding: 14, borderRadius: 6 }}>
                  <PreviewFrame
                    html={singleEditPreviewFront} width={cardW} height={cardH}
                    canvasW={template.metadata.canvasWidth} canvasH={template.metadata.canvasHeight}
                    label="FRONT"
                  />
                  <PreviewFrame
                    html={singleEditPreviewBack} width={cardW} height={cardH}
                    canvasW={template.metadata.canvasWidth} canvasH={template.metadata.canvasHeight}
                    label="BACK"
                  />
                </div>
              </div>
            </div>
            </div>

            <div className="crispr-modal-footer">
              <button type="button" className="btn btn-default" onClick={() => setSingleEditOpen(false)} disabled={generating}>Cancel</button>
              <button
                type="button"
                className="btn btn-success"
                onClick={handleConfirmSingleEdit}
                disabled={generating}
                style={generating ? { opacity: 0.6, cursor: 'not-allowed' } : undefined}
              >
                <Icon className="ti ti-check" /> {generating ? 'Generating…' : 'Confirm & Open Print Page'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

const editLabel = { display: 'block', fontSize: 11, fontWeight: 600, color: 'var(--ink-2)', textTransform: 'uppercase', letterSpacing: 0.3, marginBottom: 4 };
const editInput = { flex: 1, width: '100%', padding: '6px 10px', border: '1px solid var(--blue-87)', borderRadius: 4, fontSize: 13, boxSizing: 'border-box' };

function PreviewFrame({ html, width, height, canvasW, canvasH, label }) {
  // The preview box is sized to the EXACT physical card dimensions from
  // metadata.txt (e.g. 86.3mm × 53.3mm).  The template markup is rendered
  // directly via dangerouslySetInnerHTML into an inner div at canvas size,
  // then `transform: scale()` shrinks it to fit the box — no iframe, so no
  // scrollbars are possible.
  const hasCanvas = Boolean(canvasW && canvasH);
  const scale = hasCanvas ? fitScale(canvasW, canvasH, width, height) : 1;
  const wrapperStyle = {
    width, height,
    position: 'relative', overflow: 'hidden',
    background: 'var(--panel)',
    border: '1px solid var(--sky-84)', borderRadius: 4,
    boxShadow: '0 1px 3px rgba(0,0,0,0.08)',
  };
  const innerStyle = hasCanvas
    ? {
        position: 'absolute', top: 0, left: 0,
        width: canvasW, height: canvasH,
        transform: `scale(${scale})`, transformOrigin: 'top left',
      }
    : { position: 'absolute', top: 0, left: 0, width, height };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'center' }}>
      <div style={wrapperStyle}>
        <div
          title={label}
          data-theme="light"
          style={innerStyle}
          dangerouslySetInnerHTML={{ __html: html }}
        />
      </div>
      <span style={{ fontSize: 10, color: 'var(--muted)', letterSpacing: 0.5 }}>
        {label} · {width} × {height}{hasCanvas ? ` (canvas ${canvasW} × ${canvasH})` : ''}
      </span>
    </div>
  );
}

// ── Styles ─────────────────────────────────────────────────────────────
const card = { background: 'var(--panel)', border: '1px solid var(--line)', borderRadius: 8, overflow: 'hidden' };
const cardHead = { padding: '10px 14px', borderBottom: '1px solid var(--line)', background: 'var(--surface-sunken)', fontSize: 13, fontWeight: 600, color: 'var(--ink-2)' };
const th = { padding: '10px 14px', fontWeight: 600, fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.3 };
const td = { padding: '10px 14px', verticalAlign: 'middle' };
