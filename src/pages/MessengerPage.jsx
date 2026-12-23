import React, { useState, useRef, useEffect } from 'react';
import DateInput from '../components/DatePicker';
import { useSearchParams } from 'react-router-dom';
import {
  listCampaigns,
  createCampaign,
  getCampaignAnalytics,
  cancelCampaign,
  retryFailedRecipients,
  listCampaignRecipients,
  extractApiError,
  campaignToMessage,
  UI_CHANNEL_TO_API,
  previewCampaignEmails,
} from '../lib/notificationsApi';
import { listPersonalizationFields, listAllCampaignRecipients, listBatchMemberIds, previewCampaign } from '../lib/messengerApi';
import { listAudienceBatches } from '../lib/audienceApi';
import { listAllCatalog } from '../lib/catalogApi';
import useSubmitOnce from '../lib/useSubmitOnce';
import { formatBroadcastCost } from '../lib/broadcastCost';
import ConfirmBroadcastDialog from '../components/messenger/ConfirmBroadcastDialog';
import { formatPhone } from '../lib/phone';
import { formatInstitute, timeZoneLabel } from '../lib/instituteTime';
import { formatListTime, formatInstituteDateTime, instituteNowInputValue, instituteInputToDate } from '../components/messenger/messengerTime';
import Icon from '../components/Icon';
import StateBlock from '../components/StateBlock';
import Select from '../components/Select';
import { instituteLocale } from '../lib/localisation';
import { useToast } from '../lib/toast';
import { themedInk, themedPaper } from '../lib/theme';

const AUDIENCE_LABEL = {
  'All Registered Students': 'All Registered Students',
  'All Enrolled Students': 'All Active Students',
  'Multi Selected Courses': 'Students Enrolled to a Course',
  'Multi Selected Batches': 'Selected Batches',
};

const PLACEHOLDER_RE = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;

// Message-type filter: URL slug ⇄ API type code
const TYPE_SLUG_TO_CODE = { all: '', transactional: '2', broadcast: '1' };
const TYPE_CODE_TO_SLUG = { '': 'all', '2': 'transactional', '1': 'broadcast' };

function extractPlaceholders(text) {
  const out = [];
  const seen = new Set();
  if (!text) return out;
  let m;
  PLACEHOLDER_RE.lastIndex = 0;
  while ((m = PLACEHOLDER_RE.exec(text))) {
    const key = m[1];
    if (!seen.has(key)) {
      seen.add(key);
      out.push(key);
    }
  }
  return out;
}

const TYPE_LABEL = {
  broadcast: 'Broadcast',
  transactional: 'Transactional',
  triggered: 'Triggered',
  system: 'System',
};

// A campaign as the API lists it (CampaignResource) → the row this page shows.
// `sent_by` is who created it ({ name }; none for one the system sent) and
// `audience` who it was for ({ label, notify_parents, recipient_count }).
function toMessage(c) {
  const base = campaignToMessage(c);
  if (!base) return null;
  const recipientCount = c.recipient_count ?? c.audience?.recipient_count ?? null;
  return {
    ...base,
    type: c.type || '',
    typeLabel: TYPE_LABEL[c.type] || c.type || 'Campaign',
    date: c.scheduled_at || c.dispatched_at || c.created_at || null,
    recipientCount,
    sender: c.sent_by?.name || base.sender || null,
    audienceLabel: c.audience?.label || '',
    notifyParents: c.audience ? Boolean(c.audience.notify_parents) : base.notifyParents,
  };
}

// "IAT 2027 Kochi A · 21 students and their parents", for the list and the detail header.
function audienceSummary(m) {
  const parts = [];
  if (m.audienceLabel) parts.push(m.audienceLabel);
  if (m.recipientCount != null) {
    const count = Number(m.recipientCount);
    parts.push(`${count.toLocaleString(instituteLocale())} ${count === 1 ? 'student' : 'students'}${m.notifyParents ? (count === 1 ? ' and their parent' : ' and their parents') : ''}`);
  }
  return parts.join(' · ');
}

function csvCell(value) {
  let text = value === null || value === undefined ? '' : String(value);
  // Keep spreadsheet apps from reading a value as a formula.
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

const CHANNEL_ICON = {
  Email: { icon: 'ti-email', color: '#3B82F6', bg: '#DBEAFE', title: 'Email' },
  'App Push': { icon: 'ti-bell', color: '#8B5CF6', bg: '#EDE9FE', title: 'App Push Notification' },
  SMS: { icon: 'ti-mobile', color: '#10B981', bg: '#D1FAE5', title: 'Standard SMS' },
  WhatsApp: { icon: 'ti-comments', color: '#146a62', bg: '#e3f5ea', title: 'WhatsApp Message' },
};

const CHANNEL_ORDER = ['Email', 'App Push', 'SMS', 'WhatsApp'];

function ChannelIcons({ channels }) {
  if (!channels || channels.length === 0) return null;
  const sorted = [...channels].sort((a, b) => {
    const ai = CHANNEL_ORDER.indexOf(a);
    const bi = CHANNEL_ORDER.indexOf(b);
    return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
  });
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
      {sorted.map((ch) => {
        const cfg = CHANNEL_ICON[ch];
        if (!cfg) return null;
        return (
          <span
            key={ch}
            className="msg-channel-icon"
            data-tooltip={cfg.title}
            style={{
              width: '16px',
              height: '16px',
              borderRadius: '50%',
              background: themedPaper(cfg.bg),
              color: themedInk(cfg.color),
            }}
          >
            <Icon className={`ti ${cfg.icon}`} style={{ fontSize: '9px', lineHeight: 1 }} />
          </span>
        );
      })}
    </span>
  );
}

function PersonalizationModal({ open, onClose, placeholders, mappings, onSave, fields, loading }) {
  const [draft, setDraft] = useState({});

  useEffect(() => {
    if (open) {
      const seed = {};
      placeholders.forEach((p) => {
        seed[p] = mappings[p] || { field: '', defaultValue: '' };
      });
      setDraft(seed);
    }
  }, [open, placeholders, mappings]);

  if (!open) return null;

  const allMapped = placeholders.every((p) => draft[p]?.field);

  function update(ph, patch) {
    setDraft((d) => ({ ...d, [ph]: { ...(d[ph] || {}), ...patch } }));
  }

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.45)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }} onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: 'var(--panel)', borderRadius: '14px', width: '100%', maxWidth: '720px', maxHeight: '85vh', display: 'flex', flexDirection: 'column', boxShadow: '0 25px 50px -12px rgba(0,0,0,0.25)' }}>
        <div style={{ padding: '20px 24px', borderBottom: '1px solid var(--line)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 'bold', color: 'var(--ink)' }}>Map custom placeholders</h3>
            <div style={{ fontSize: '13px', color: 'var(--muted)', marginTop: '4px' }}>
              Map each custom placeholder to a student field. The default is used when the field is empty. Placeholders inserted from the chips fill themselves in.
            </div>
          </div>
          <button type="button" onClick={onClose} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--muted)', fontSize: '20px' }}>
            <Icon className="ti ti-close" />
          </button>
        </div>

        <div style={{ padding: '20px 24px', overflowY: 'auto', flex: 1 }}>
          {loading ? (
            <div style={{ color: 'var(--muted)', fontSize: '14px' }}>Loading available fields…</div>
          ) : placeholders.length === 0 ? (
            <div style={{ color: 'var(--muted)', fontSize: '14px' }}>No placeholders found in the message body.</div>
          ) : (
            <table style={{ width: '100%', borderCollapse: 'separate', borderSpacing: '0 8px' }}>
              <thead>
                <tr style={{ fontSize: '12px', color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                  <th style={{ textAlign: 'left', padding: '0 8px' }}>Placeholder</th>
                  <th style={{ textAlign: 'left', padding: '0 8px' }}>Maps to</th>
                  <th style={{ textAlign: 'left', padding: '0 8px' }}>Default if empty</th>
                </tr>
              </thead>
              <tbody>
                {placeholders.map((ph) => (
                  <tr key={ph}>
                    <td style={{ padding: '6px 8px', verticalAlign: 'middle' }}>
                      <code style={{ background: 'var(--panel-soft)', color: 'var(--indigo-46)', padding: '4px 8px', borderRadius: '6px', fontSize: '13px' }}>{`{{${ph}}}`}</code>
                    </td>
                    <td style={{ padding: '6px 8px', verticalAlign: 'middle' }}>
                      <Select
                        className="msg-input"
                        value={draft[ph]?.field || ''}
                        onChange={(e) => update(ph, { field: e.target.value })}
                      >
                        <option value="">— Select field —</option>
                        {fields.map((f) => (
                          <option key={f.key} value={f.key}>{f.label}</option>
                        ))}
                      </Select>
                    </td>
                    <td style={{ padding: '6px 8px', verticalAlign: 'middle' }}>
                      <input
                        type="text"
                        className="msg-input"
                        placeholder="e.g. Student"
                        value={draft[ph]?.defaultValue || ''}
                        onChange={(e) => update(ph, { defaultValue: e.target.value })}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div style={{ padding: '16px 24px', borderTop: '1px solid var(--line)', display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
          <button type="button" onClick={onClose} style={{ background: 'transparent', border: '1px solid var(--blue-87)', color: 'var(--ink-2)', padding: '10px 18px', borderRadius: '8px', fontSize: '14px', fontWeight: 600, cursor: 'pointer' }}>
            Cancel
          </button>
          <button
            type="button"
            disabled={!allMapped}
            onClick={() => onSave(draft)}
            style={{ background: allMapped ? '#8B5CF6' : '#C4B5FD', color: 'white', border: 'none', padding: '10px 18px', borderRadius: '8px', fontSize: '14px', fontWeight: 600, cursor: allMapped ? 'pointer' : 'not-allowed' }}
          >
            Save Mappings
          </button>
        </div>
      </div>
    </div>
  );
}

function RetryConfirmModal({ open, onClose, loading, recipients, onConfirm, confirming }) {
  if (!open) return null;
  const count = recipients.length;
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.45)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }} onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: 'var(--panel)', borderRadius: '14px', width: '100%', maxWidth: '600px', maxHeight: '85vh', display: 'flex', flexDirection: 'column', boxShadow: '0 25px 50px -12px rgba(0,0,0,0.25)' }}>
        <div style={{ padding: '20px 24px', borderBottom: '1px solid var(--line)', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div>
            <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 'bold', color: 'var(--ink)' }}>Retry Failed Recipients</h3>
            <div style={{ fontSize: '13px', color: 'var(--muted)', marginTop: '4px' }}>
              {loading ? 'Loading failed recipients…' : count === 0 ? 'No failed recipients to retry.' : `The message will be re-queued for ${count} recipient${count === 1 ? '' : 's'}.`}
            </div>
          </div>
          <button type="button" onClick={onClose} disabled={confirming} style={{ background: 'transparent', border: 'none', cursor: confirming ? 'not-allowed' : 'pointer', color: 'var(--muted)', fontSize: '20px' }}>
            <Icon className="ti ti-close" />
          </button>
        </div>

        <div style={{ padding: '8px 0', overflowY: 'auto', flex: 1 }}>
          {loading ? (
            <div style={{ padding: '20px 24px', color: 'var(--muted)', fontSize: '14px' }}>Fetching…</div>
          ) : count === 0 ? (
            <div style={{ padding: '20px 24px', color: 'var(--muted)', fontSize: '14px' }}>Nothing to retry.</div>
          ) : (
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
              <thead>
                <tr style={{ background: 'var(--surface-sunken)', color: 'var(--muted)', textTransform: 'uppercase', fontSize: '11px', letterSpacing: '0.5px' }}>
                  <th style={{ textAlign: 'left', padding: '10px 24px' }}>Recipient</th>
                  <th style={{ textAlign: 'left', padding: '10px 12px' }}>Channel</th>
                  <th style={{ textAlign: 'left', padding: '10px 24px' }}>Reason</th>
                </tr>
              </thead>
              <tbody>
                {recipients.map((r, i) => (
                  <tr key={r.id || r.uuid || i} style={{ borderTop: '1px solid var(--panel-soft)' }}>
                    <td style={{ padding: '10px 24px', color: 'var(--ink)', fontWeight: 500 }}>
                      {r.recipient_name || r.name || r.user?.name || r.email || formatPhone(r) || `User #${r.user_id || r.id}`}
                    </td>
                    <td style={{ padding: '10px 12px', color: 'var(--ink-2)' }}>
                      {r.channel || '—'}
                    </td>
                    <td style={{ padding: '10px 24px', color: 'var(--danger)' }}>
                      {r.error_message || r.error_code || r.failure_reason || 'Unknown error'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div style={{ padding: '16px 24px', borderTop: '1px solid var(--line)', display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
          <button type="button" onClick={onClose} disabled={confirming} style={{ background: 'transparent', border: '1px solid var(--blue-87)', color: 'var(--ink-2)', padding: '10px 18px', borderRadius: '8px', fontSize: '14px', fontWeight: 600, cursor: confirming ? 'not-allowed' : 'pointer' }}>
            Cancel
          </button>
          <button
            type="button"
            disabled={loading || confirming || count === 0}
            onClick={onConfirm}
            style={{ background: (loading || confirming || count === 0) ? '#93C5FD' : '#2563EB', color: 'white', border: 'none', padding: '10px 18px', borderRadius: '8px', fontSize: '14px', fontWeight: 600, cursor: (loading || confirming || count === 0) ? 'not-allowed' : 'pointer', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
          >
            <Icon className="ti ti-reload" />
            {confirming ? 'Retrying…' : count > 0 ? `Confirm Retry (${count})` : 'Confirm Retry'}
          </button>
        </div>
      </div>
    </div>
  );
}

function KebabMenu({ items }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    function handler(e) {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    }
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const visible = items.filter((it) => it && !it.hidden);
  if (visible.length === 0) return null;

  return (
    <div className="kebab-menu-container" ref={ref}>
      <button aria-label="Row actions" aria-haspopup="menu"
        type="button"
        className="kebab-button"
        onClick={(e) => { e.stopPropagation(); setOpen((v) => !v); }}
        title="More actions"
      >
        <Icon className="ti ti-more-alt" />
      </button>
      <div className={`kebab-dropdown ${open ? 'active' : ''}`}>
        {visible.map((it, idx) => (
          <button
            key={idx}
            type="button"
            className={`kebab-dropdown-item${it.danger ? ' delete-action' : ''}`}
            onClick={() => { setOpen(false); it.onClick?.(); }}
          >
            {it.icon && <Icon className={`ti ${it.icon}`} />}
            <span>{it.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function MultiSelectDropdown({ options, selected, onChange, placeholder }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    function handleClickOutside(e) {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Escape closes the list (and only the list: not a dialog around it).
  useEffect(() => {
    if (!open) return undefined;
    function handleKey(e) {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    }
    document.addEventListener('keydown', handleKey, true);
    return () => document.removeEventListener('keydown', handleKey, true);
  }, [open]);

  function toggle(id) {
    if (selected.includes(id)) onChange(selected.filter((s) => s !== id));
    else onChange([...selected, id]);
  }

  function getLabel() {
    if (!selected.length) return placeholder;
    if (selected.length === 1) return options.find((o) => o.id === selected[0])?.name || '1 selected';
    return `${selected.length} items selected`;
  }

  return (
    <div className="msg-multiselect" ref={ref}>
      <button type="button" className="msg-multiselect-trigger" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span>{getLabel()}</span>
        <Icon className="ti ti-angle-down" />
      </button>
      {open && (
        <div className="msg-multiselect-dropdown">
          <div className="msg-multiselect-actions">
            <button type="button" onClick={() => onChange(options.map((o) => o.id))}>Select All</button>
            <button type="button" onClick={() => onChange([])}>Clear All</button>
          </div>
          {options.length === 0 ? (
            <div style={{ padding: '8px 12px', color: '#94a3b8', fontSize: '13px' }}>No options available</div>
          ) : (
            options.map((opt) => (
              <label key={opt.id} className={`msg-multiselect-item${selected.includes(opt.id) ? ' selected' : ''}`}>
                <input type="checkbox" checked={selected.includes(opt.id)} onChange={() => toggle(opt.id)} />
                <span>{opt.name}</span>
              </label>
            ))
          )}
        </div>
      )}
    </div>
  );
}

export default function MessengerPage() {
  const showToast = useToast();
  const [messages, setMessages] = useState([]);
  const [selectedMessage, setSelectedMessage] = useState(null);
  const [isComposing, setIsComposing] = useState(true);
  // Phone layout shows one pane at a time: the inbox list, or this detail pane.
  const [mobileDetail, setMobileDetail] = useState(false);
  const [loadingList, setLoadingList] = useState(false);
  // URL ?type= slug ⇄ API type code. '' = All, '2' = Transactional, '1' = Broadcast
  const [searchParams, setSearchParams] = useSearchParams();
  const messageType = TYPE_SLUG_TO_CODE[searchParams.get('type')] || '';
  function setMessageType(code) {
    const slug = TYPE_CODE_TO_SLUG[code] || 'all';
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      next.set('type', slug);
      return next;
    });
  }
  const [sending, setSending] = useState(false);
  const [analytics, setAnalytics] = useState(null);
  const [loadingAnalytics, setLoadingAnalytics] = useState(false);

  // Compose State
  const [cmpSubject, setCmpSubject] = useState('');
  const [cmpBody, setCmpBody] = useState('');
  // No audience and no channel is chosen for the staff member: they pick both.
  const [cmpAudience, setCmpAudience] = useState('');
  const [cmpSelectedCourses, setCmpSelectedCourses] = useState([]);
  const [cmpSelectedBatches, setCmpSelectedBatches] = useState([]);

  // Channels
  const [chEmail, setChEmail] = useState(false);
  const [chPush, setChPush] = useState(false);
  const [chSms, setChSms] = useState(false);
  const [chWhatsapp, setChWhatsapp] = useState(false);
  const [notifyParents, setNotifyParents] = useState(false);
  // The broadcast waiting for its confirmation: { payload, scheduledIso, summary }.
  const [confirmSend, setConfirmSend] = useState(null);
  const submitOnce = useSubmitOnce();
  const bodyRef = useRef(null);

  // Scheduling
  const [cmpScheduleEnabled, setCmpScheduleEnabled] = useState(false);
  const [cmpScheduledAt, setCmpScheduledAt] = useState(''); // local datetime-input value

  // Personalization
  const [mapModalOpen, setMapModalOpen] = useState(false);
  const [mappings, setMappings] = useState({}); // { placeholder: { field, defaultValue } }
  const [candidateFields, setCandidateFields] = useState([]);
  const [loadingFields, setLoadingFields] = useState(false);
  const fieldsLoadedRef = useRef(false);

  // The fields the server fills in by itself: {{name}} and the rest of
  // GET personalization-fields. Only other (custom) placeholders are mapped
  // by hand.
  const supportedKeys = new Set(candidateFields.map((f) => f.key));
  const detectedPlaceholders = extractPlaceholders(`${cmpSubject}\n${cmpBody}`);
  const customPlaceholders = detectedPlaceholders.filter((p) => !supportedKeys.has(p));
  const unmappedPlaceholders = customPlaceholders.filter((p) => !mappings[p]?.field);

  async function loadFields() {
    if (fieldsLoadedRef.current) return;
    fieldsLoadedRef.current = true;
    setLoadingFields(true);
    try {
      setCandidateFields(await listPersonalizationFields());
    } catch (err) {
      fieldsLoadedRef.current = false;
      showToast('error', 'Could not load the personalisation fields', extractApiError(err));
    } finally {
      setLoadingFields(false);
    }
  }

  useEffect(() => {
    loadFields();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function openMapModal() {
    setMapModalOpen(true);
    loadFields();
  }

  // Puts {{key}} at the cursor in the message body.
  function insertPlaceholder(key) {
    const token = `{{${key}}}`;
    const el = bodyRef.current;
    const start = el ? el.selectionStart ?? cmpBody.length : cmpBody.length;
    const end = el ? el.selectionEnd ?? start : start;
    const next = cmpBody.slice(0, start) + token + cmpBody.slice(end);
    setCmpBody(next);
    requestAnimationFrame(() => {
      if (!bodyRef.current) return;
      bodyRef.current.focus();
      const at = start + token.length;
      bodyRef.current.setSelectionRange(at, at);
    });
  }

  // Audience options: batches from enrollment/list-batches, courses from the
  // catalog (the campaign audience filter takes one catalog_id).
  const [batchOptions, setBatchOptions] = useState([]);
  const [courseOptions, setCourseOptions] = useState([]);
  const [optionsLoading, setOptionsLoading] = useState(false);
  const [optionsError, setOptionsError] = useState('');
  const [optionsAttempt, setOptionsAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setOptionsLoading(true);
    setOptionsError('');
    Promise.all([listAudienceBatches(), listAllCatalog({ filterBy: 'type', filterValue: 'course', sortBy: 'title', sortOrder: 'ASC' })])
      .then(([batches, catalog]) => {
        if (cancelled) return;
        setBatchOptions(batches);
        setCourseOptions(catalog.map((c) => ({ id: Number(c.id), name: c.title || c.code || `Course ${c.id}` })));
      })
      .catch((err) => {
        if (cancelled) return;
        const message = extractApiError(err, 'Could not load courses and batches');
        setOptionsError(message);
        showToast('error', 'Could not load audience options', message);
      })
      .finally(() => { if (!cancelled) setOptionsLoading(false); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [optionsAttempt]);

  // The students of the selected batches, each counted once (a student in two
  // selected batches is one recipient, as the send path resolves them).
  // null while counting.
  const [selectedBatchMembers, setSelectedBatchMembers] = useState(0);
  const [batchCountError, setBatchCountError] = useState('');
  const batchKey = [...cmpSelectedBatches].sort((a, b) => a - b).join(',');

  useEffect(() => {
    if (!batchKey) { setSelectedBatchMembers(0); setBatchCountError(''); return undefined; }
    let cancelled = false;
    setSelectedBatchMembers(null);
    setBatchCountError('');
    const timer = setTimeout(() => {
      listBatchMemberIds(batchKey.split(',').map(Number))
        .then((ids) => { if (!cancelled) setSelectedBatchMembers(ids.length); })
        .catch((err) => { if (!cancelled) setBatchCountError(extractApiError(err, 'Could not count the students of these batches')); });
    }, 300);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [batchKey]);

  // How many students every other audience holds, for the approximate cost:
  // the count the confirmation shows, from the same call (it stores and sends
  // nothing). null while counting.
  const [filterCount, setFilterCount] = useState(0);
  const [filterCountError, setFilterCountError] = useState(false);
  const courseId = cmpAudience === 'Multi Selected Courses' ? cmpSelectedCourses[0] : undefined;

  useEffect(() => {
    const filter = cmpAudience === 'All Registered Students' ? {}
      : cmpAudience === 'All Enrolled Students' ? { status: 1 }
      : courseId ? { catalog_id: courseId }
      : null;
    setFilterCountError(false);
    if (!filter) { setFilterCount(0); return undefined; }
    let cancelled = false;
    setFilterCount(null);
    previewCampaign({ title: 'Audience count', message: 'Audience count', type: 'broadcast', channels: [UI_CHANNEL_TO_API.Email], audience_filter: filter })
      .then((preview) => { if (!cancelled) setFilterCount(Number(preview?.audience) || 0); })
      .catch(() => { if (!cancelled) setFilterCountError(true); });
    return () => { cancelled = true; };
  }, [cmpAudience, courseId]);

  const byBatch = cmpAudience === 'Multi Selected Batches';
  const costCount = byBatch ? selectedBatchMembers : filterCount;
  const costCountFailed = byBatch ? Boolean(batchCountError) : filterCountError;
  const costChannels = [chEmail && 'Email', chPush && 'App Push', chSms && 'SMS', chWhatsapp && 'WhatsApp'].filter(Boolean);

  // Campaign list (GET /admin/messenger/campaigns, 25 per page)
  const [listError, setListError] = useState('');
  const [listPage, setListPage] = useState(1);
  const [listLastPage, setListLastPage] = useState(1);
  const [listAttempt, setListAttempt] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoadingList(true);
      setListError('');
      try {
        const resp = await listCampaigns({ page: 1, perPage: 25, type: messageType || undefined });
        if (cancelled) return;
        const rows = Array.isArray(resp?.data) ? resp.data : [];
        setMessages(rows.map(toMessage).filter(Boolean));
        setListPage(1);
        setListLastPage(Number(resp?.meta?.last_page) || 1);
      } catch (err) {
        if (cancelled) return;
        const message = extractApiError(err, 'Could not load campaigns');
        setMessages([]);
        setListError(message);
        showToast('error', 'Could not load campaigns', message);
      } finally {
        if (!cancelled) setLoadingList(false);
      }
    }
    load();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messageType, listAttempt]);

  async function loadMoreCampaigns() {
    if (loadingMore || listPage >= listLastPage) return;
    setLoadingMore(true);
    try {
      const nextPage = listPage + 1;
      const resp = await listCampaigns({ page: nextPage, perPage: 25, type: messageType || undefined });
      const rows = (Array.isArray(resp?.data) ? resp.data : []).map(toMessage).filter(Boolean);
      setMessages((cur) => {
        const seen = new Set(cur.map((m) => m.id));
        return [...cur, ...rows.filter((m) => !seen.has(m.id))];
      });
      setListPage(nextPage);
      setListLastPage(Number(resp?.meta?.last_page) || nextPage);
    } catch (err) {
      showToast('error', 'Could not load more campaigns', extractApiError(err));
    } finally {
      setLoadingMore(false);
    }
  }

  function handleCompose() {
    setMobileDetail(true);
    setIsComposing(true);
    setSelectedMessage(null);
    setAnalytics(null);
  }

  async function handleSelectMessage(m) {
    setMobileDetail(true);
    setIsComposing(false);
    setSelectedMessage(m);
    setAnalytics(null);
    if (!m?.uuid) return;
    setLoadingAnalytics(true);
    try {
      const a = await getCampaignAnalytics(m.uuid);
      setAnalytics(a);
    } catch (err) {
      showToast('error', 'Analytics unavailable', extractApiError(err));
    } finally {
      setLoadingAnalytics(false);
    }
  }

  // "Send Broadcast" only builds the confirmation; the campaign is created
  // from that dialog's confirm button.
  const preparingRef = useRef(false);

  async function handleSendMessage() {
    if (preparingRef.current) return;
    if (!cmpAudience) return showToast('error', 'Choose an audience', 'Choose who gets this broadcast.');
    if (!cmpSubject.trim()) return showToast('error', 'Error', 'Message subject is required.');
    if (!cmpBody.trim()) return showToast('error', 'Error', 'Message body is required.');
    if (cmpAudience === 'Multi Selected Courses' && cmpSelectedCourses.length === 0) {
      return showToast('error', 'Error', 'Please select a course.');
    }
    if (cmpAudience === 'Multi Selected Batches' && cmpSelectedBatches.length === 0) {
      return showToast('error', 'Error', 'Please select at least one batch.');
    }
    const uiChannels = [];
    if (chEmail) uiChannels.push('Email');
    if (chPush) uiChannels.push('App Push');
    if (chSms) uiChannels.push('SMS');
    if (chWhatsapp) uiChannels.push('WhatsApp');

    if (uiChannels.length === 0) {
      return showToast('error', 'Choose a channel', 'Tick at least one delivery channel.');
    }

    let scheduledIso = null;
    if (cmpScheduleEnabled) {
      if (!cmpScheduledAt) return showToast('error', 'Error', 'Please pick a schedule date and time.');
      const when = instituteInputToDate(cmpScheduledAt);
      if (!when) return showToast('error', 'Error', 'Invalid schedule date.');
      if (when.getTime() <= Date.now()) return showToast('error', 'Error', 'Scheduled time must be in the future.');
      scheduledIso = when.toISOString();
    }

    if (unmappedPlaceholders.length > 0) {
      return showToast('error', 'Mapping required', `Please map these placeholders: ${unmappedPlaceholders.map((p) => `{{${p}}}`).join(', ')}`);
    }

    // Supported fields fill themselves in ({{name}} → the student's name);
    // custom placeholders use the mapping chosen for them.
    const personalization = {};
    detectedPlaceholders.forEach((p) => {
      const m = supportedKeys.has(p) ? null : mappings[p];
      if (m?.field) {
        personalization[p] = { field: m.field };
        if (m.defaultValue) personalization[p].default = m.defaultValue;
      } else if (supportedKeys.has(p)) {
        personalization[p] = { field: p };
      }
    });

    preparingRef.current = true;
    setSending(true);

    // The audience filter the API understands: {} everyone, { status: 1 }
    // active accounts, { catalog_id } students enrolled to one catalog item,
    // { user_ids } explicit students. It has no batch key, so a batch
    // audience is resolved to its members first (each student once).
    let audienceFilter = {};
    let audienceDetail = '';
    // What was chosen, by name, so the campaign list can say who it was for.
    let audienceChosen = { kind: 'all_students' };
    try {
      if (cmpAudience === 'All Enrolled Students') {
        audienceFilter = { status: 1 };
        audienceChosen = { kind: 'active_students' };
      } else if (cmpAudience === 'Multi Selected Courses') {
        audienceFilter = { catalog_id: cmpSelectedCourses[0] };
        audienceDetail = courseOptions.find((c) => c.id === cmpSelectedCourses[0])?.name || '';
        audienceChosen = { kind: 'courses', names: audienceDetail ? [audienceDetail.slice(0, 120)] : [] };
      } else if (cmpAudience === 'Multi Selected Batches') {
        const userIds = await listBatchMemberIds(cmpSelectedBatches);
        if (userIds.length === 0) {
          return showToast('error', 'Error', 'The selected batches have no active students.');
        }
        audienceFilter = { user_ids: userIds };
        audienceDetail = batchOptions.filter((b) => cmpSelectedBatches.includes(b.id)).map((b) => b.name).join(', ');
        audienceChosen = { kind: 'batches', names: batchOptions.filter((b) => cmpSelectedBatches.includes(b.id)).map((b) => String(b.name).slice(0, 120)).slice(0, 50) };
      }

      const payload = {
        title: cmpSubject,
        message: cmpBody,
        type: 'broadcast',
        channels: uiChannels.map((c) => UI_CHANNEL_TO_API[c]).filter(Boolean),
        audience_filter: audienceFilter,
        metadata: {
          notify_parents: notifyParents,
          audience: audienceChosen,
          ...(Object.keys(personalization).length ? { personalization } : {}),
        },
        ...(scheduledIso ? { scheduled_at: scheduledIso } : {}),
      };

      // Both previews send and store nothing.
      const withEmail = payload.channels.includes(UI_CHANNEL_TO_API.Email);
      const [preview, email] = await Promise.all([
        previewCampaign(payload),
        withEmail ? previewCampaignEmails(payload) : Promise.resolve(null),
      ]);
      setConfirmSend({
        payload,
        scheduledIso,
        summary: {
          audienceLabel: AUDIENCE_LABEL[cmpAudience] || cmpAudience,
          audienceDetail,
          count: Number(preview?.audience) || 0,
          channels: uiChannels,
          notifyParents,
          scheduledIso,
          sample: preview?.sample || null,
          email,
        },
      });
    } catch (err) {
      showToast('error', 'Could not prepare the broadcast', extractApiError(err, 'The broadcast could not be prepared. Nothing was sent.'));
    } finally {
      preparingRef.current = false;
      setSending(false);
    }
  }

  function confirmBroadcast() {
    if (!confirmSend) return;
    const { payload, scheduledIso } = confirmSend;
    submitOnce((key) => submitCampaign(payload, scheduledIso, key));
  }

  async function submitCampaign(payload, scheduledIso, idempotencyKey) {
    setSending(true);
    try {
      const resp = await createCampaign(payload, { idempotencyKey });
      const newMsg = toMessage(resp?.data);
      if (newMsg) {
        setMessages((m) => [newMsg, ...m.filter((x) => x.id !== newMsg.id)]);
      } else {
        setListAttempt((n) => n + 1);
      }
      showToast(
        'success',
        scheduledIso ? 'Campaign scheduled' : 'Campaign queued',
        scheduledIso
          ? `Will be sent on ${formatInstituteDateTime(scheduledIso)}.`
          : 'Your broadcast has been accepted for delivery.'
      );
      setConfirmSend(null);
      if (newMsg) handleSelectMessage(newMsg);
      setCmpSubject('');
      setCmpBody('');
      setCmpAudience('');
      setCmpSelectedCourses([]);
      setCmpSelectedBatches([]);
      setChEmail(false);
      setChPush(false);
      setChSms(false);
      setChWhatsapp(false);
      setNotifyParents(false);
      setCmpScheduleEnabled(false);
      setCmpScheduledAt('');
      setMappings({});
    } catch (err) {
      showToast('error', 'Send failed', extractApiError(err, 'Could not create campaign'));
      throw err;
    } finally {
      setSending(false);
    }
  }

  async function handleCancelCampaign(m) {
    if (!m?.uuid) return;
    try {
      await cancelCampaign(m.uuid);
      showToast('success', 'Cancelled', 'The scheduled campaign has been cancelled.');
      setMessages((list) => list.map((x) => (x.id === m.id ? { ...x, status: 'cancelled' } : x)));
    } catch (err) {
      showToast('error', 'Cancel failed', extractApiError(err));
    }
  }

  // Retry-failed confirmation modal state
  const [retryModalOpen, setRetryModalOpen] = useState(false);
  const [retryTarget, setRetryTarget] = useState(null);
  const [retryRecipients, setRetryRecipients] = useState([]);
  const [retryLoading, setRetryLoading] = useState(false);
  const [retryConfirming, setRetryConfirming] = useState(false);

  async function handleRetryFailed(m) {
    if (!m?.uuid) return;
    setRetryTarget(m);
    setRetryRecipients([]);
    setRetryModalOpen(true);
    setRetryLoading(true);
    try {
      const resp = await listCampaignRecipients(m.uuid, { status: 'failed', perPage: 200 });
      const rows = Array.isArray(resp?.data) ? resp.data : (Array.isArray(resp) ? resp : []);
      setRetryRecipients(rows);
    } catch (err) {
      showToast('error', 'Could not load failed recipients', extractApiError(err));
      setRetryModalOpen(false);
    } finally {
      setRetryLoading(false);
    }
  }

  async function confirmRetryFailed() {
    if (!retryTarget?.uuid) return;
    setRetryConfirming(true);
    try {
      const resp = await retryFailedRecipients(retryTarget.uuid);
      const n = resp?.requeued ?? retryRecipients.length;
      showToast('success', 'Retry queued', `Re-queued ${n} failed recipient${n === 1 ? '' : 's'}.`);
      setRetryModalOpen(false);
      setRetryTarget(null);
      setRetryRecipients([]);
    } catch (err) {
      showToast('error', 'Retry failed', extractApiError(err));
    } finally {
      setRetryConfirming(false);
    }
  }

  // Recipient rows as the API keeps them (RecipientResource): user id, channel
  // and delivery status. Names and contact details are not part of that list.
  const [downloadingCsv, setDownloadingCsv] = useState(false);

  async function handleDownloadCsv(msg) {
    if (!msg?.uuid || downloadingCsv) return;
    setDownloadingCsv(true);
    try {
      const rows = await listAllCampaignRecipients(msg.uuid);
      if (rows.length === 0) {
        showToast('info', 'No recipients', 'This campaign has no recipient records yet.');
        return;
      }
      const columns = [
        ['User ID', 'user_id'], ['Channel', 'channel'], ['Status', 'status'], ['Provider', 'provider'],
        ['Attempts', 'attempts'], ['Queued At', 'queued_at'], ['Sent At', 'sent_at'], ['Delivered At', 'delivered_at'],
        ['Read At', 'read_at'], ['Failed At', 'failed_at'], ['Failure Reason', 'failure_reason'], ['Error Code', 'error_code'],
      ];
      const lines = [columns.map(([label]) => csvCell(label)).join(',')];
      rows.forEach((r) => lines.push(columns.map(([, key]) => csvCell(r[key])).join(',')));
      const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `Recipients_${msg.uuid}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      showToast('info', 'Download Started', `${rows.length} recipient record${rows.length === 1 ? '' : 's'} downloaded.`);
    } catch (err) {
      showToast('error', 'Download failed', extractApiError(err, 'Could not load the recipient list'));
    } finally {
      setDownloadingCsv(false);
    }
  }

  // "Today 09:07", or "9 Jun 2026, 09:07" for an older message (the institute's time).
  const formatTime = formatListTime;
  const formatDateFull = formatInstituteDateTime;

  function getAvatarColor(sender) {
    const colors = ['#8b5cf6', '#3b82f6', '#ec4899', '#14b8a6', '#f59e0b'];
    const s = sender || '';
    let hash = 0;
    for(let i=0; i<s.length; i++) hash += s.charCodeAt(i);
    return colors[hash % colors.length];
  }

  return (
    <div className="messenger-page" style={{ display: 'flex', flexDirection: 'column', height: 'calc(100vh - 70px)' }}>
    <div className="page-header-section">
      <div className="page-header-title-group">
        <span className="page-header-icon-box"><Icon className="ti ti-comments" /></span>
        <div>
          <h2>Broadcast Messages</h2>
          <p>Broadcast a message to students by email, app push, SMS or WhatsApp, and follow the delivery of every message sent.</p>
        </div>
      </div>
    </div>
    <div className={`messenger-layout${mobileDetail ? ' messenger-layout--detail' : ''}`} style={{ display: 'flex', flex: 1, minHeight: 0, background: 'var(--panel)' }}>
      <ConfirmBroadcastDialog
        summary={confirmSend?.summary || null}
        busy={sending}
        onConfirm={confirmBroadcast}
        onClose={() => { if (!sending) setConfirmSend(null); }}
      />

      <PersonalizationModal
        open={mapModalOpen}
        onClose={() => setMapModalOpen(false)}
        placeholders={customPlaceholders}
        mappings={mappings}
        fields={candidateFields}
        loading={loadingFields}
        onSave={(next) => { setMappings(next); setMapModalOpen(false); }}
      />

      <RetryConfirmModal
        open={retryModalOpen}
        onClose={() => { if (!retryConfirming) setRetryModalOpen(false); }}
        loading={retryLoading}
        recipients={retryRecipients}
        confirming={retryConfirming}
        onConfirm={confirmRetryFailed}
      />

      {/* LEFT SIDEBAR - INBOX LIST */}
      <div className="messenger-list-pane" style={{ width: '360px', background: 'var(--surface-sunken)', borderRight: '1px solid var(--line)', display: 'flex', flexDirection: 'column' }}>
        <div style={{ padding: '24px 20px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
          <h2 style={{ margin: 0, fontSize: '28px', fontWeight: 'bold', color: 'var(--ink)' }}>Inbox</h2>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button
              type="button"
              onClick={handleCompose}
              title="Compose"
              aria-label="Compose"
              className="compose-btn"
              style={{ background: isComposing ? '#005f73' : 'var(--line)', color: isComposing ? 'white' : 'var(--ink-2)' }}
            >
              <Icon className="ti ti-pencil-alt" />
            </button>
            <Select value={messageType} onChange={e => setMessageType(e.target.value)} aria-label="Message type">
              <option value="">All Messages</option>
              <option value="2">Transactional</option>
              <option value="1">Broadcast</option>
            </Select>
          </div>
        </div>

        <div style={{ flex: 1, overflowY: 'auto', padding: '0 12px 20px 12px' }}>
          {loadingList && (
            <div style={{ padding: '20px', textAlign: 'center', color: '#94a3b8', fontSize: '13px' }}>
              Loading campaigns…
            </div>
          )}
          {!loadingList && listError && (
            <div className="is-plain"><StateBlock compact error title="Could not load campaigns" onRetry={() => setListAttempt((n) => n + 1)}>{listError}</StateBlock></div>
          )}
          {!loadingList && !listError && messages.length === 0 && (
            <div className="is-plain"><StateBlock compact icon="ti-announcement" title="No campaigns yet" /></div>
          )}
          {messages.map(m => {
            const isSel = (!isComposing && selectedMessage?.id === m.id);
            return (
              <div 
                key={m.id} 
                onClick={() => handleSelectMessage(m)}
                style={{ background: isSel ? 'var(--line)' : 'transparent', borderRadius: '12px', padding: '16px', marginBottom: '8px', cursor: 'pointer', display: 'flex', gap: '12px', transition: 'all 0.2s' }}
              >
                <div style={{ flexShrink: 0, width: '48px', height: '48px', borderRadius: '12px', background: getAvatarColor(m.sender || m.typeLabel), color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '20px', fontWeight: 'bold' }}>
                  {(m.sender || m.typeLabel).slice(0, 1).toUpperCase()}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px', gap: '8px' }}>
                    <span style={{ fontSize: '14px', fontWeight: '600', color: 'var(--ink)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0, flex: 1 }}>{m.sender || m.typeLabel}</span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                      <ChannelIcons channels={m.channels} />
                      <span style={{ fontSize: '12px', color: '#94a3b8' }}>{formatTime(m.date)}</span>
                    </span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '4px' }}>
                    <span style={{ fontSize: '14px', fontWeight: 'bold', color: 'var(--ink-2)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', flex: 1, minWidth: 0 }}>{m.subject}</span>
                    {m.status === 'scheduled' && (
                      <span style={{ flexShrink: 0, background: 'var(--warning-bg)', color: 'var(--orange-56)', padding: '2px 8px', borderRadius: '10px', fontSize: '10px', fontWeight: 'bold', textTransform: 'uppercase', letterSpacing: '0.4px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                        <Icon className="ti ti-time" style={{ fontSize: '10px' }} /> Scheduled
                      </span>
                    )}
                    {m.status === 'cancelled' && (
                      <span style={{ flexShrink: 0, background: 'var(--rose-94)', color: 'var(--danger)', padding: '2px 8px', borderRadius: '10px', fontSize: '10px', fontWeight: 'bold', textTransform: 'uppercase', letterSpacing: '0.4px' }}>
                        Cancelled
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: '13px', color: 'var(--muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {m.status === 'scheduled' && m.date ? `Scheduled for ${formatInstituteDateTime(m.date)}` : m.abstract}
                  </div>
                  {audienceSummary(m) ? (
                    <div title={audienceSummary(m)} style={{ fontSize: '12px', color: 'var(--muted)', marginTop: '4px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      <Icon className="ti ti-user" style={{ fontSize: '11px', marginRight: '4px' }} />To {audienceSummary(m)}
                    </div>
                  ) : null}
                </div>
              </div>
            );
          })}
          {!loadingList && !listError && listPage < listLastPage && (
            <div style={{ padding: '8px 0 0', textAlign: 'center' }}>
              <button type="button" onClick={loadMoreCampaigns} disabled={loadingMore} style={{ background: 'var(--panel)', border: '1px solid var(--blue-87)', color: 'var(--ink-2)', padding: '8px 16px', borderRadius: '8px', fontSize: '13px', fontWeight: 600, cursor: loadingMore ? 'not-allowed' : 'pointer' }}>
                {loadingMore ? 'Loading…' : 'Load more'}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* RIGHT PANEL - READING / COMPOSING */}
      <div className="messenger-detail-pane" style={{ flex: 1, background: 'var(--panel)', display: 'flex', flexDirection: 'column', height: '100%' }}>
        <button type="button" className="mobile-back-btn" onClick={() => setMobileDetail(false)}>
          <Icon className="ti ti-angle-left" /> Inbox
        </button>
        {isComposing ? (
          <div style={{ padding: '40px', maxWidth: '800px', width: '100%', margin: '0 auto', overflowY: 'auto' }}>
            <h1 style={{ fontSize: '32px', fontWeight: 'bold', color: 'var(--ink)', marginBottom: '30px' }}>Compose Broadcast</h1>
            
            <div style={{ marginBottom: '24px' }}>
              <label style={{ display: 'block', fontSize: '14px', fontWeight: '600', color: 'var(--ink-2)', marginBottom: '8px' }}>Target Audience</label>
              <Select className="msg-input" value={cmpAudience} onChange={e => setCmpAudience(e.target.value)}>
                <option value="">Choose who gets it…</option>
                <option value="All Registered Students">All Registered Students</option>
                <option value="All Enrolled Students">All Active Students</option>
                <option value="Multi Selected Courses">Students Enrolled to a Course</option>
                <option value="Multi Selected Batches">Multi Selected Batches</option>
              </Select>
              {optionsError && (cmpAudience === 'Multi Selected Courses' || cmpAudience === 'Multi Selected Batches') && (
                <div style={{ marginTop: '8px', fontSize: '13px', color: 'var(--danger)' }}>
                  {optionsError}{' '}
                  <button type="button" onClick={() => setOptionsAttempt((n) => n + 1)} style={{ background: 'var(--panel)', border: '1px solid var(--blue-87)', color: 'var(--ink-2)', padding: '4px 12px', borderRadius: '8px', fontSize: '12px', fontWeight: 600, cursor: 'pointer', marginLeft: '6px' }}>
                    Retry
                  </button>
                </div>
              )}
            </div>
            
            {cmpAudience === 'Multi Selected Courses' && (
              <div style={{ marginBottom: '24px' }}>
                <label style={{ display: 'block', fontSize: '14px', fontWeight: '600', color: 'var(--ink-2)', marginBottom: '8px' }}>Select Course</label>
                <Select
                  className="msg-input"
                  value={cmpSelectedCourses[0] ?? ''}
                  disabled={optionsLoading}
                  onChange={e => setCmpSelectedCourses(e.target.value ? [Number(e.target.value)] : [])}
                >
                  <option value="">{optionsLoading ? 'Loading courses…' : 'Select a course...'}</option>
                  {courseOptions.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </Select>
              </div>
            )}
            {cmpAudience === 'Multi Selected Batches' && (
              <div style={{ marginBottom: '24px' }}>
                <label style={{ display: 'block', fontSize: '14px', fontWeight: '600', color: 'var(--ink-2)', marginBottom: '8px' }}>Select Batches</label>
                <MultiSelectDropdown options={batchOptions.map(b => ({id: b.id, name: b.label || b.name}))} selected={cmpSelectedBatches} onChange={setCmpSelectedBatches} placeholder={optionsLoading ? 'Loading batches…' : 'Select batches...'} />
                {cmpSelectedBatches.length > 0 && (
                  <div style={{ marginTop: '8px', fontSize: '12px', color: 'var(--muted)' }}>
                    {batchCountError
                      ? <span style={{ color: 'var(--danger)' }}>{batchCountError}</span>
                      : selectedBatchMembers === null
                        ? 'Counting the students…'
                        : `${selectedBatchMembers.toLocaleString(instituteLocale())} student${selectedBatchMembers === 1 ? '' : 's'} in the selected batch${cmpSelectedBatches.length === 1 ? '' : 'es'}, each counted once.`}
                  </div>
                )}
              </div>
            )}

            <div style={{ marginBottom: '24px' }}>
              <label style={{ display: 'block', fontSize: '14px', fontWeight: '600', color: 'var(--ink-2)', marginBottom: '8px' }}>Subject Line</label>
              <input type="text" className="msg-input" placeholder="Enter message subject..." value={cmpSubject} onChange={e => setCmpSubject(e.target.value)} />
            </div>

            <div style={{ marginBottom: '24px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                <label htmlFor="msg-body" style={{ fontSize: '14px', fontWeight: '600', color: 'var(--ink-2)' }}>Message Body</label>
                {customPlaceholders.length > 0 && (
                  <button
                    type="button"
                    onClick={openMapModal}
                    style={{ background: 'transparent', border: 'none', padding: 0, color: unmappedPlaceholders.length > 0 ? 'var(--orange-56)' : 'var(--blue-55)', fontSize: '13px', fontWeight: 600, cursor: 'pointer', textDecoration: 'underline', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                  >
                    <Icon className={`ti ${unmappedPlaceholders.length > 0 ? 'ti-alert' : 'ti-link'}`} />
                    Map custom placeholders
                    {unmappedPlaceholders.length > 0 && (
                      <span style={{ background: 'var(--warning-bg)', color: 'var(--orange-56)', padding: '1px 7px', borderRadius: '10px', fontSize: '11px' }}>
                        {unmappedPlaceholders.length} unmapped
                      </span>
                    )}
                  </button>
                )}
              </div>
              <div className="msg-chip-row" aria-label="Insert personalisation">
                <span style={{ fontSize: '12px', color: 'var(--muted)', marginRight: '2px' }}>Insert:</span>
                {loadingFields && candidateFields.length === 0 ? (
                  <span style={{ fontSize: '12px', color: '#94a3b8' }}>Loading fields…</span>
                ) : candidateFields.map((f) => (
                  <button
                    key={f.key}
                    type="button"
                    className="msg-chip"
                    title={`Inserts {{${f.key}}}: each student's ${f.label.toLowerCase()}, filled in when it is sent`}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => insertPlaceholder(f.key)}
                  >
                    <Icon className="ti ti-plus" style={{ fontSize: '10px' }} /> {f.label}
                  </button>
                ))}
              </div>
              <textarea id="msg-body" ref={bodyRef} className="msg-input" style={{ minHeight: '200px', resize: 'vertical' }} placeholder="Write your message here..." value={cmpBody} onChange={e => setCmpBody(e.target.value)}></textarea>
              {detectedPlaceholders.length > 0 && (
                <div style={{ marginTop: '8px', fontSize: '12px', color: 'var(--muted)' }}>
                  Personalised: {detectedPlaceholders.map((p) => {
                    const ok = supportedKeys.has(p) || mappings[p]?.field;
                    return (
                      <code key={p} title={supportedKeys.has(p) ? 'Filled in for each student when it is sent' : (ok ? 'Mapped' : 'Not mapped yet')} style={{ background: ok ? 'var(--success-bg)' : 'var(--warning-bg)', color: ok ? 'var(--success)' : 'var(--orange-56)', padding: '2px 6px', borderRadius: '4px', marginRight: '6px', fontSize: '11px' }}>{`{{${p}}}`}</code>
                    );
                  })}
                </div>
              )}
            </div>

            <div style={{ background: 'var(--surface-sunken)', padding: '20px', borderRadius: '12px', marginBottom: '30px' }}>
              <h3 style={{ fontSize: '15px', fontWeight: 'bold', margin: '0 0 16px 0', color: 'var(--ink)' }}>Delivery Channels Overview</h3>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                <label className="msg-checkbox-label">
                  <input type="checkbox" checked={chEmail} onChange={e => setChEmail(e.target.checked)} />
                  <div className="msg-check-card">
                    <Icon className="ti ti-email" style={{ fontSize: '20px', color: '#3B82F6' }} />
                    <span style={{ fontWeight: 600 }}>Email Broadcast</span>
                  </div>
                </label>
                <label className="msg-checkbox-label">
                  <input type="checkbox" checked={chPush} onChange={e => setChPush(e.target.checked)} />
                  <div className="msg-check-card">
                    <Icon className="ti ti-bell" style={{ fontSize: '20px', color: 'var(--indigo-61)' }} />
                    <span style={{ fontWeight: 600 }}>App Push Notification</span>
                  </div>
                </label>
                <label className="msg-checkbox-label">
                  <input type="checkbox" checked={chSms} onChange={e => setChSms(e.target.checked)} />
                  <div className="msg-check-card">
                    <Icon className="ti ti-mobile" style={{ fontSize: '20px', color: '#10B981' }} />
                    <span style={{ fontWeight: 600 }}>Standard SMS</span>
                  </div>
                </label>
                <label className="msg-checkbox-label">
                  <input type="checkbox" checked={chWhatsapp} onChange={e => setChWhatsapp(e.target.checked)} />
                  <div className="msg-check-card">
                    <Icon className="ti ti-comments" style={{ fontSize: '20px', color: 'var(--success)' }} />
                    <span style={{ fontWeight: 600 }}>WhatsApp Message</span>
                  </div>
                </label>
              </div>
              
              <div style={{ marginTop: '20px', borderTop: '1px solid var(--line)', paddingTop: '16px' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer' }}>
                  <input type="checkbox" style={{ width: '18px', height: '18px' }} checked={notifyParents} onChange={e => setNotifyParents(e.target.checked)} />
                  <span style={{ fontSize: '14px', fontWeight: '600', color: 'var(--ink-2)' }}>Notify Parents (Sends WhatsApp clone to associated parent numbers)</span>
                </label>
              </div>
            </div>

            <div style={{ background: 'var(--surface-sunken)', padding: '20px', borderRadius: '12px', marginBottom: '30px' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer', marginBottom: cmpScheduleEnabled ? '14px' : 0 }}>
                <input type="checkbox" style={{ width: '18px', height: '18px' }} checked={cmpScheduleEnabled} onChange={e => setCmpScheduleEnabled(e.target.checked)} />
                <span style={{ fontSize: '15px', fontWeight: 'bold', color: 'var(--ink)' }}><Icon className="ti ti-time" style={{ marginRight: '6px', color: 'var(--orange-56)' }} />Schedule for later</span>
                <span style={{ fontSize: '12px', color: 'var(--muted)', marginLeft: '4px' }}>Leave off to send immediately.</span>
              </label>
              {cmpScheduleEnabled && (
                <div>
                  <label style={{ display: 'block', fontSize: '13px', fontWeight: '600', color: 'var(--ink-2)', marginBottom: '6px' }}>Dispatch at</label>
                  <DateInput
                    type="datetime-local"
                    className="msg-input"
                    value={cmpScheduledAt}
                    min={instituteNowInputValue(60000)}
                    onChange={e => setCmpScheduledAt(e.target.value)}
                  />
                  {cmpScheduledAt && (
                    <div style={{ marginTop: '8px', fontSize: '12px', color: 'var(--muted)' }}>
                      Will be sent on <strong>{formatInstituteDateTime(instituteInputToDate(cmpScheduledAt))}</strong>.
                    </div>
                  )}
                </div>
              )}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: '20px' }}>
              <div aria-live="polite" style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', lineHeight: 1.3 }}>
                <span style={{ fontSize: '12px', color: 'var(--muted)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.5px' }}>Approx. Cost</span>
                <span style={{ fontSize: '18px', fontWeight: 'bold', color: 'var(--ink)' }}>
                  {costCountFailed || costCount === null ? '—' : formatBroadcastCost(costCount, costChannels, notifyParents)}
                </span>
                <span style={{ fontSize: '12px', color: 'var(--muted)' }}>
                  {costCountFailed ? 'Could not count the students'
                    : costCount === null ? 'Counting students…'
                    : `${costCount.toLocaleString(instituteLocale())} student${costCount === 1 ? '' : 's'}`}
                </span>
              </div>
              <button
                onClick={handleSendMessage}
                disabled={sending || unmappedPlaceholders.length > 0}
                title={unmappedPlaceholders.length > 0 ? `Map ${unmappedPlaceholders.length} placeholder${unmappedPlaceholders.length === 1 ? '' : 's'} before sending` : ''}
                style={{ background: (sending || unmappedPlaceholders.length > 0) ? '#C4B5FD' : '#8B5CF6', color: 'white', border: 'none', padding: '12px 32px', borderRadius: '8px', fontSize: '15px', fontWeight: 'bold', cursor: (sending || unmappedPlaceholders.length > 0) ? 'not-allowed' : 'pointer', display: 'flex', alignItems: 'center', gap: '8px', transition: 'all 0.2s' }}
              >
                {sending && !confirmSend
                  ? 'Preparing…'
                  : sending
                  ? (cmpScheduleEnabled ? 'Scheduling…' : 'Sending…')
                  : (cmpScheduleEnabled
                      ? <>Schedule Broadcast <Icon className="ti ti-time" /></>
                      : <>Send Broadcast <Icon className="ti ti-location-arrow" /></>)}
              </button>
            </div>

          </div>
        ) : selectedMessage ? (
          <div style={{ padding: '40px', maxWidth: '800px', width: '100%', margin: '0 auto', overflowY: 'auto' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '30px' }}>
              <div style={{ display: 'flex', gap: '16px', alignItems: 'center' }}>
                <span style={{ color: 'var(--muted)', fontSize: '13px' }}>
                  {selectedMessage.status === 'scheduled' ? 'Scheduled' : selectedMessage.status === 'draft' ? 'Created' : 'Sent'}
                  {selectedMessage.sender && (
                    <>{' '}by <strong style={{ color: 'var(--ink)' }}>{selectedMessage.sender}</strong></>
                  )}
                  {' '}at {formatDateFull(selectedMessage.date)}
                </span>
              </div>
              <KebabMenu
                items={[
                  {
                    label: downloadingCsv ? 'Preparing Recipient List…' : 'Download Recipient List',
                    icon: 'ti-download',
                    onClick: () => handleDownloadCsv(selectedMessage),
                  },
                  {
                    label: 'Revoke Campaign',
                    icon: 'ti-close',
                    onClick: () => handleCancelCampaign(selectedMessage),
                    hidden: !(selectedMessage.status === 'scheduled' || selectedMessage.status === 'draft'),
                  },
                  {
                    label: 'Retry Failed Recipients',
                    icon: 'ti-reload',
                    onClick: () => handleRetryFailed(selectedMessage),
                    hidden: !(analytics?.status_counts?.failed > 0),
                  },
                ]}
              />
            </div>

            {selectedMessage.status === 'scheduled' && selectedMessage.date && (() => {
              const d = new Date(selectedMessage.date).getTime();
              const dateStr = formatInstitute(d, { day: 'numeric', month: 'long', year: 'numeric' }, 'en-GB');
              const timeStr = `${formatInstitute(d, { hour: 'numeric', minute: '2-digit', hour12: true }, 'en-GB').toLowerCase()} ${timeZoneLabel()}`;
              return (
                <div style={{ background: 'var(--warning-bg)', border: '1px solid var(--warning-line)', color: 'var(--warning)', borderRadius: '12px', padding: '12px 18px', marginBottom: '14px', display: 'flex', alignItems: 'center', gap: '10px', fontSize: '14px' }}>
                  <Icon className="ti ti-time" style={{ fontSize: '16px' }} />
                  <span>Scheduled for <strong>{dateStr}</strong> at <strong>{timeStr}</strong></span>
                </div>
              );
            })()}

            <div style={{ background: 'var(--panel-soft)', border: '1px solid var(--blue-93)', borderRadius: '16px', padding: '24px 28px', marginBottom: '30px' }}>
              <h1 style={{ fontSize: '32px', fontWeight: 'bold', color: 'var(--ink)', margin: '0 0 16px 0' }}>{selectedMessage.subject}</h1>
              <div style={{ fontSize: '15px', color: 'var(--ink)', lineHeight: '1.7', whiteSpace: 'pre-wrap' }}>
                {selectedMessage.body}
              </div>
            </div>

            {(loadingAnalytics || analytics) && (
              <div style={{ borderTop: '1px solid var(--line)', paddingTop: '30px', marginBottom: '30px' }}>
                <h4 style={{ margin: '0 0 16px 0', fontSize: '14px', color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '1px' }}>Delivery Stats</h4>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px', marginBottom: '16px' }}>
                  <div style={{ background: 'var(--surface-sunken)', padding: '20px', borderRadius: '12px' }}>
                    <div style={{ fontSize: '13px', color: 'var(--muted)', marginBottom: '4px' }}>Audience Reach</div>
                    <div style={{ fontSize: '15px', fontWeight: 'bold', color: 'var(--ink)', marginBottom: '4px' }}>{selectedMessage.audienceLabel || selectedMessage.typeLabel}</div>
                    <div style={{ fontSize: '13px', color: 'var(--indigo-61)', fontWeight: 'bold' }}>
                      {selectedMessage.recipientCount == null ? '—' : Number(selectedMessage.recipientCount).toLocaleString(instituteLocale())} Recipients
                    </div>
                  </div>
                  <div style={{ background: 'var(--surface-sunken)', padding: '20px', borderRadius: '12px' }}>
                    <div style={{ fontSize: '13px', color: 'var(--muted)', marginBottom: '4px' }}>Execution Channels</div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '8px' }}>
                      {selectedMessage.channels.map(ch => (
                        <span key={ch} style={{ background: 'var(--indigo-94)', color: 'var(--indigo-46)', padding: '4px 10px', borderRadius: '6px', fontSize: '12px', fontWeight: 'bold' }}>{ch}</span>
                      ))}
                      {selectedMessage.notifyParents && (
                        <span style={{ background: 'var(--warning-bg)', color: '#D97706', padding: '4px 10px', borderRadius: '6px', fontSize: '12px', fontWeight: 'bold' }}>+ Parents Executed</span>
                      )}
                    </div>
                  </div>
                </div>

                {loadingAnalytics && !analytics ? (
                  <div style={{ color: '#94a3b8', fontSize: '13px' }}>Loading analytics…</div>
                ) : (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '12px' }}>
                    <div style={{ background: 'var(--surface-sunken)', padding: '16px', borderRadius: '12px' }}>
                      <div style={{ fontSize: '12px', color: 'var(--muted)' }}>Recipients</div>
                      <div style={{ fontSize: '20px', fontWeight: 'bold', color: 'var(--ink)' }}>{analytics?.recipient_total ?? '—'}</div>
                    </div>
                    <div style={{ background: 'var(--surface-sunken)', padding: '16px', borderRadius: '12px' }}>
                      <div style={{ fontSize: '12px', color: 'var(--muted)' }}>Sent</div>
                      <div style={{ fontSize: '20px', fontWeight: 'bold', color: 'var(--ink)' }}>{analytics?.metrics?.sent_count ?? '—'}</div>
                    </div>
                    <div style={{ background: 'var(--surface-sunken)', padding: '16px', borderRadius: '12px' }}>
                      <div style={{ fontSize: '12px', color: 'var(--muted)' }}>Delivery Rate</div>
                      <div style={{ fontSize: '20px', fontWeight: 'bold', color: '#10B981' }}>{analytics?.metrics?.delivery_rate != null ? `${analytics.metrics.delivery_rate}%` : '—'}</div>
                    </div>
                    <div style={{ background: 'var(--surface-sunken)', padding: '16px', borderRadius: '12px' }}>
                      <div style={{ fontSize: '12px', color: 'var(--muted)' }}>Failed</div>
                      <div style={{ fontSize: '20px', fontWeight: 'bold', color: analytics?.metrics?.failed_count > 0 ? 'var(--rose-55)' : 'var(--ink)' }}>{analytics?.metrics?.failed_count ?? '—'}</div>
                    </div>
                  </div>
                )}
              </div>
            )}

          </div>
        ) : null}
      </div>

      <style>{`
        /* Additional scoped styles avoiding global pollution */
        .messenger-layout .msg-channel-icon {
          position: relative;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
          cursor: default;
        }
        .messenger-layout .msg-channel-icon::after {
          content: attr(data-tooltip);
          position: absolute;
          bottom: calc(100% + 6px);
          left: 50%;
          transform: translateX(-50%) translateY(2px);
          background: #1e293b;
          color: #fff;
          font-size: 11px;
          font-weight: 500;
          line-height: 1.2;
          white-space: nowrap;
          padding: 5px 8px;
          border-radius: 6px;
          opacity: 0;
          pointer-events: none;
          transition: opacity 0.12s ease, transform 0.12s ease;
          z-index: 30;
          box-shadow: 0 4px 10px rgba(0, 0, 0, 0.2);
        }
        .messenger-layout .msg-channel-icon::before {
          content: '';
          position: absolute;
          bottom: calc(100% + 1px);
          left: 50%;
          transform: translateX(-50%);
          border: 4px solid transparent;
          border-top-color: var(--ink);
          opacity: 0;
          pointer-events: none;
          transition: opacity 0.12s ease;
          z-index: 30;
        }
        .messenger-layout .msg-channel-icon:hover::after,
        .messenger-layout .msg-channel-icon:hover::before {
          opacity: 1;
          transform: translateX(-50%) translateY(0);
        }
        .messenger-layout .kebab-menu-container {
          position: relative;
          display: inline-block;
        }
        .messenger-layout .kebab-button {
          width: 34px;
          height: 34px;
          border: 1px solid var(--line);
          border-radius: 8px;
          background: var(--panel);
          color: var(--blue-45);
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          justify-content: center;
        }
        .messenger-layout .kebab-button:hover {
          border-color: var(--blue-87);
          background: var(--surface-sunken);
        }
        .messenger-layout .kebab-dropdown {
          position: absolute;
          top: calc(100% + 6px);
          right: 0;
          min-width: 200px;
          display: none;
          overflow: hidden;
          border: 1px solid var(--line);
          border-radius: 8px;
          background: var(--panel);
          box-shadow: 0 12px 30px rgba(15, 23, 42, 0.14);
          z-index: 20;
        }
        .messenger-layout .kebab-dropdown.active {
          display: block;
        }
        .messenger-layout .kebab-dropdown-item {
          display: flex;
          width: 100%;
          align-items: center;
          gap: 10px;
          padding: 11px 14px;
          border: 0;
          background: transparent;
          color: var(--ink-2);
          cursor: pointer;
          font-size: 13px;
          text-align: left;
        }
        .messenger-layout .kebab-dropdown-item:hover {
          background: var(--surface-sunken);
        }
        .messenger-layout .kebab-dropdown-item.delete-action {
          color: var(--rose-55);
        }
        .messenger-layout .kebab-dropdown-item.delete-action:hover {
          background: var(--danger-bg);
        }
        .msg-chip-row {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 6px;
          margin-bottom: 8px;
        }
        .msg-chip {
          display: inline-flex;
          align-items: center;
          gap: 4px;
          border: 1px solid var(--blue-87b);
          background: var(--info-bg);
          color: var(--indigo-46);
          border-radius: 999px;
          padding: 3px 10px;
          font-size: 12px;
          font-weight: 600;
          cursor: pointer;
          font-family: inherit;
        }
        .msg-chip:hover {
          background: var(--indigo-94);
          border-color: #A5B4FC;
        }
        .msg-input {
          width: 100%;
          padding: 12px 16px;
          border: 1px solid var(--blue-87);
          border-radius: 8px;
          font-size: 14px;
          background: var(--panel);
          transition: border-color 0.2s, box-shadow 0.2s;
          box-sizing: border-box;
          font-family: inherit;
        }
        .msg-input:focus {
          outline: none;
          border-color: var(--indigo-61);
          box-shadow: 0 0 0 3px rgba(139, 92, 246, 0.1);
        }
        .msg-checkbox-label input {
          display: none;
        }
        .msg-check-card {
          border: 2px solid var(--line);
          background: var(--panel);
          padding: 16px;
          border-radius: 12px;
          display: flex;
          align-items: center;
          gap: 12px;
          cursor: pointer;
          transition: all 0.2s;
        }
        .msg-checkbox-label input:checked + .msg-check-card {
          border-color: var(--indigo-61);
          background: var(--panel-soft);
        }
        .msg-multiselect {
          position: relative;
          width: 100%;
        }
        .msg-multiselect-trigger {
          width: 100%;
          font: inherit;
          color: inherit;
          text-align: left;
          padding: 12px 16px;
          border: 1px solid var(--blue-87);
          border-radius: 8px;
          font-size: 14px;
          background: var(--panel);
          cursor: pointer;
          display: flex;
          justify-content: space-between;
          align-items: center;
          box-sizing: border-box;
        }
        /* In the flow, not floating: the fields below (Subject) move down
           instead of sitting under the open list (SUP-D24). */
        .msg-multiselect-dropdown {
          position: static;
          margin-top: 4px;
          background: var(--panel);
          border: 1px solid var(--line);
          border-radius: 8px;
          box-shadow: 0 10px 15px -3px rgba(0, 0, 0, 0.1);
          z-index: 50;
          max-height: 250px;
          overflow-y: auto;
        }
        .msg-multiselect-actions {
          display: flex;
          justify-content: space-between;
          padding: 8px 12px;
          border-bottom: 1px solid var(--line);
          background: var(--surface-sunken);
          position: sticky;
          top: 0;
        }
        .msg-multiselect-actions button {
          background: none;
          border: none;
          color: var(--indigo-61);
          font-size: 12px;
          font-weight: 600;
          cursor: pointer;
        }
        .msg-multiselect-item {
          display: flex;
          align-items: center;
          padding: 10px 12px;
          cursor: pointer;
          transition: background 0.2s;
        }
        .msg-multiselect-item:hover {
          background: var(--panel-soft);
        }
        .msg-multiselect-item.selected {
          background: var(--panel-soft);
        }
        .msg-multiselect-item input {
          margin-right: 10px;
        }
        .messenger-page .page-header-section {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 20px;
          padding: 20px;
          margin: 0 0 16px;
          background: linear-gradient(135deg, #005f73 0%, #005a6b 100%);
          color: white;
          border-radius: 8px;
          flex-shrink: 0;
        }
        .messenger-page .page-header-section h2 {
          margin: 0;
          font-size: 28px;
          font-weight: 600;
          color: white;
        }
        .messenger-page .page-header-section p {
          margin: 5px 0 0;
          color: rgba(255, 255, 255, 0.92);
          font-size: 14px;
          max-width: 820px;
        }
      `}</style>
    </div>
    </div>
  );
}
