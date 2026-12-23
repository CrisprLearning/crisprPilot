import React, { useMemo, useState, useEffect, useRef } from 'react';
import DateInput, { DateRangePicker } from '../components/DatePicker';
import { useNavigate } from 'react-router-dom';
import {
  EVENT_TYPES, CONTENT_BOUND_TYPES,
  SUMMARY_CATEGORIES as CATEGORIES,
  categorizeEvents as categorize, totalMinutes,
  fmtCompactDuration as fmtCompact,
  findExamRef, findQuizRef, findChapterRef,
  dateKey, parseKey, addDays, prettyDate, todayKey, isPastKey, batchConflictOn,
  useSchedules, useLookups,
  loadLookups, loadSchedulesInRange, loadSchedulesOnDate,
  updateScheduleMeta as storeUpdateMeta,
  deleteSchedule as storeDelete,
  copyEventsBetweenSchedules as storeCopyEvents,
  asApiError,
} from '../lib/schedulesStore';
import Icon from '../components/Icon';
import SearchBar from '../components/SearchBar';
import StateBlock from '../components/StateBlock';
import Select from '../components/Select';
import { useToast } from '../lib/toast';
import { themedInk } from '../lib/theme';

// The longest window the list API serves.
const MAX_RANGE_DAYS = 90;

export default function SchedulesListPage() {
  const showToast = useToast();
  const navigate = useNavigate();
  const schedules = useSchedules();
  const today = useMemo(() => { const t = new Date(); t.setHours(0, 0, 0, 0); return t; }, []);

  // The days shown: today to begin with, then whatever the date button picks.
  const [rangeFrom, setRangeFrom] = useState(() => dateKey(today));
  const [rangeTo, setRangeTo] = useState(() => dateKey(today));
  const [batchFilter, setBatchFilter] = useState(''); // batch id
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const [editModal, setEditModal] = useState(null);
  const [confirmCancel, setConfirmCancel] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const lookups = useLookups();
  const batchPool = lookups.batches || [];

  const fromKey = rangeFrom;
  const toKey = rangeTo;
  // The quick choices of the date button.
  const datePresets = useMemo(() => {
    const day = (by) => dateKey(addDays(today, by));
    return [
      { id: 'today', label: 'Today', from: day(0), to: day(0) },
      { id: 'tomorrow', label: 'Tomorrow', from: day(1), to: day(1) },
      { id: 'next7', label: 'Next 7 days', from: day(0), to: day(6) },
      { id: 'next30', label: 'Next 30 days', from: day(0), to: day(29) },
    ];
  }, [today]);
  // A range needs both ends: a single day picked stands for that day alone.
  function pickRange({ from, to }) {
    if (!from) return;
    setRangeFrom(from);
    setRangeTo(to || from);
  }

  // ─── Filtered / grouped data ──
  const groupsByDate = useMemo(() => {
    const out = new Map();
    const from = parseKey(fromKey).getTime();
    const to = parseKey(toKey).getTime();
    schedules.forEach((s) => {
      const t = parseKey(s.date).getTime();
      if (t < from || t > to) return;
      if (batchFilter && !s.batches.some((b) => String(b.id) === String(batchFilter))) return;
      if (search) {
        const q = search.toLowerCase();
        const names = s.batches.map((b) => b.name).join(',');
        const hit = s.name.toLowerCase().includes(q) || names.toLowerCase().includes(q);
        if (!hit) return;
      }
      if (!out.has(s.date)) out.set(s.date, []);
      out.get(s.date).push(s);
    });
    // Sort each day's schedules: published first, then by name
    for (const [, arr] of out) {
      arr.sort((a, b) => (a.published === b.published ? a.name.localeCompare(b.name) : a.published ? -1 : 1));
    }
    // Return sorted by date asc
    return new Map([...out.entries()].sort((a, b) => a[0].localeCompare(b[0])));
  }, [schedules, fromKey, toKey, batchFilter, search]);

  const totalCount = Array.from(groupsByDate.values()).reduce((a, b) => a + b.length, 0);

  // Load lookups once and reload schedules whenever the visible range changes.
  useEffect(() => {
    loadLookups().catch((e) => showToast('error', 'Failed to load lookups', asApiError(e).message));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    let current = true;
    setLoading(true);
    setLoadError('');
    loadSchedulesInRange({ from: fromKey, to: toKey })
      .catch((e) => { if (current) setLoadError(asApiError(e).message || 'Please try again.'); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [fromKey, toKey, reloadKey]);

  // ─── Actions ──
  function viewSchedule(s) {
    navigate(`/schedules?focus=${encodeURIComponent(s.id)}`);
  }
  function createNew() {
    navigate(`/schedules?new=1`);
  }
  function viewDayCalendar(dk) {
    navigate(`/schedules?date=${encodeURIComponent(dk)}`);
  }
  async function cancelSchedule(id) {
    try {
      await storeDelete(id);
      setConfirmCancel(null);
      showToast('success', 'Schedule cancelled', '');
    } catch (e) {
      showToast('error', 'Failed to cancel', asApiError(e).message);
    }
  }

  return (
    <section className="schedules-list-page data-table-page" style={{ position: 'relative', minHeight: '100vh', paddingBottom: 40 }}>

      {/* Page header */}
      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="fa fa-calendar" /></span>
          <div>
            <h2>Schedules</h2>
            <p>All planned day-schedules across batches. Pick a row to view it on the calendar.</p>
          </div>
        </div>
        <button type="button" className="page-action-button" onClick={createNew}>
          <Icon className="ti ti-plus" /> New schedule
        </button>
      </div>

      {/* Filter bar */}
      <div style={{ marginBottom: 18, display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <SearchBar style={{ flex: '1 1 50%', minWidth: 240 }} value={search} onChange={setSearch} placeholder="Search by name or batch…" />
        <DateRangePicker from={rangeFrom} to={rangeTo} onChange={pickRange} presets={datePresets} maxDays={MAX_RANGE_DAYS} clearable={false} aria-label="Days shown" />
        <Select value={batchFilter} onChange={(e) => setBatchFilter(e.target.value)} style={{ ...selStyle, width: 'auto', minWidth: 200, paddingRight: 28 }}>
          <option value="">All batches</option>
          {batchPool.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </Select>
      </div>

      {/* Table sections */}
      <div className="is-plain" style={{ background: 'var(--panel)', border: '1px solid var(--line)', borderRadius: 14 }}>
        {loading && <ScheduleListSkeleton />}

        {!loading && loadError && (
          <StateBlock error title="Could not load schedules" onRetry={() => setReloadKey((n) => n + 1)}>{loadError}</StateBlock>
        )}

        {!loading && !loadError && totalCount === 0 && (
          <StateBlock icon="ti-calendar" title="No schedules in this range">Try a different date filter, or create a new schedule.</StateBlock>
        )}

        {!loading && [...groupsByDate.entries()].map(([dk, list], idx) => (
          <DayGroup
            key={dk}
            dateKey={dk}
            schedules={list}
            isFirst={idx === 0}
            onView={viewSchedule}
            onViewCalendar={viewDayCalendar}
            onEdit={(s) => setEditModal({ schedule: s })}
            onCancel={(s) => setConfirmCancel({ schedule: s })}
          />
        ))}
      </div>

      {editModal && (
        <EditModal
          schedule={editModal.schedule}
          allSchedules={schedules}
          batchPool={batchPool}
          onClose={() => setEditModal(null)}
          onSave={async (payload) => {
            const { copyFromId, id, ...metaRest } = payload;
            try {
              await storeUpdateMeta(id, metaRest);
              let copyMsg = '';
              if (copyFromId) {
                const n = await storeCopyEvents(id, copyFromId);
                copyMsg = n ? ` Copied ${n} event(s).` : '';
              }
              setEditModal(null);
              showToast('success', 'Schedule updated', `${metaRest.name}.${copyMsg}`);
            } catch (e) {
              const err = asApiError(e);
              const batchName = (id) => batchPool.find((b) => String(b.id) === String(id))?.name || id;
              switch (err.code) {
                case 'batch_date_unique': {
                  const c = err.details?.conflicts?.[0];
                  showToast('error', 'Batch conflict', c
                    ? `${batchName(c.batch_id)} is already in "${c.schedule_name}".`
                    : err.message);
                  break;
                }
                case 'content_duplication_required':
                  showToast('error', 'Confirm needed', 'Source has shared-content events. Re-open the modal to confirm.');
                  break;
                case 'event_overlap':
                  showToast('error', 'Time overlap', err.message);
                  break;
                case 'published_immutable':
                  showToast('error', 'Published', 'This schedule is published — unpublish to edit.');
                  break;
                case 'past_date':
                  showToast('error', 'Past date', err.message);
                  break;
                default:
                  showToast('error', 'Save failed', err.message);
              }
            }
          }}
        />
      )}
      {confirmCancel && (
        <ConfirmModal
          title="Cancel this schedule?"
          message={
            <>
              <strong style={{ color: 'var(--ink)' }}>{confirmCancel.schedule.name}</strong> on <strong style={{ color: 'var(--ink)' }}>{prettyDate(confirmCancel.schedule.date)}</strong> will be removed
              {confirmCancel.schedule.batches.length > 0 && <> for {confirmCancel.schedule.batches.map((b) => b.name).join(', ')}</>}. This cannot be undone.
            </>
          }
          confirmLabel="Cancel schedule"
          confirmStyle={btnDanger}
          onCancel={() => setConfirmCancel(null)}
          onConfirm={() => cancelSchedule(confirmCancel.schedule.id)}
        />
      )}
    </section>
  );
}

// ─── Loading skeleton ─────────────────────────────────────────────────
function ScheduleListSkeleton({ groups = 2, rows = 3 }) {
  return (
    <>
      {Array.from({ length: groups }).map((_, gi) => (
        <div key={gi} style={{ borderTop: gi === 0 ? 'none' : '1px solid var(--line)' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px 18px', background: 'var(--surface-sunken)', borderBottom: '1px solid var(--line)', borderTopLeftRadius: gi === 0 ? 13 : 0, borderTopRightRadius: gi === 0 ? 13 : 0 }}>
            <div className="table-skeleton medium" />
            <div className="table-skeleton long" style={{ height: 30, borderRadius: 8 }} />
          </div>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <tbody>
              {Array.from({ length: rows }).map((__, ri) => (
                <tr key={ri} style={{ borderBottom: '1px solid var(--line)' }}>
                  <td style={tdStyle}><div className="table-skeleton long" /></td>
                  <td style={tdStyle}><div className="table-skeleton medium" /></td>
                  <td style={tdStyle}><div className="table-skeleton short" /></td>
                  <td style={tdStyle}><div className="table-skeleton short" /></td>
                  <td style={tdStyle}><div className="table-skeleton icon" style={{ marginLeft: 'auto', width: 34, height: 34, borderRadius: 8 }} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </>
  );
}

// ─── Day group ────────────────────────────────────────────────────────
function DayGroup({ dateKey: dk, schedules, isFirst, onView, onViewCalendar, onEdit, onCancel }) {
  const totalEvents = schedules.reduce((a, s) => a + s.events.length, 0);
  return (
    <div style={{ borderTop: isFirst ? 'none' : '1px solid var(--line)' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px 18px', background: 'var(--surface-sunken)', borderBottom: '1px solid var(--line)', borderTopLeftRadius: isFirst ? 13 : 0, borderTopRightRadius: isFirst ? 13 : 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Icon className="ti ti-calendar" style={{ color: 'var(--brand-ink)' }} />
          <div style={{ fontWeight: 700, color: 'var(--ink)', fontSize: 15 }}>{prettyDate(dk)}</div>
          <span style={{ background: 'var(--panel)', border: '1px solid var(--line)', color: 'var(--muted)', borderRadius: 999, padding: '2px 10px', fontSize: 11, fontWeight: 700 }}>
            {schedules.length} schedule{schedules.length === 1 ? '' : 's'} · {totalEvents} event{totalEvents === 1 ? '' : 's'}
          </span>
        </div>
        <button type="button" onClick={() => onViewCalendar(dk)} style={{ ...btnGhost, background: '#005d6e', color: '#fff', borderColor: '#005d6e' }}>
          <Icon className="ti ti-layout-grid2" /> View day on calendar
        </button>
      </div>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
        <thead>
          <tr style={{ background: 'var(--panel)', color: 'var(--muted)', textAlign: 'left' }}>
            <th style={thStyle}>Schedule</th>
            <th style={thStyle}>Linked batches</th>
            <th style={{ ...thStyle, width: 110 }}>Status</th>
            <th style={{ ...thStyle, width: 80 }}>Events</th>
            <th style={{ ...thStyle, width: 64, textAlign: 'right' }} aria-label="Actions" />
          </tr>
        </thead>
        <tbody>
          {schedules.map((s) => <ScheduleRow key={s.id} schedule={s} onView={onView} onEdit={onEdit} onCancel={onCancel} />)}
        </tbody>
      </table>
    </div>
  );
}

function ScheduleRow({ schedule: s, onView, onEdit, onCancel }) {
  const totals = useMemo(() => categorize(s.events), [s.events]);
  const summaryParts = CATEGORIES
    .map((cat) => ({ ...cat, value: fmtCompact(totals[cat.key]) }))
    .filter((p) => p.value);
  const totalMins = totalMinutes(totals);
  return (
    <tr style={{ borderTop: '1px solid var(--line)' }}>
      <td style={tdStyle}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Icon className="ti ti-layers" style={{ color: 'var(--brand-ink)' }} />
          <div>
            <button type="button" onClick={() => onView(s)} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontSize: 14, fontWeight: 700, color: 'var(--ink)', textAlign: 'left' }}>
              {s.name}
            </button>
            <div style={{ marginTop: 4, fontSize: 12, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 16 }}>
              {s.events.length === 0 ? (
                <em style={{ color: 'var(--muted)' }}>No events yet</em>
              ) : (
                <>
                  {summaryParts.map((p) => (
                    <span key={p.key} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }}>
                      <span style={{ width: 8, height: 8, borderRadius: 999, background: p.color, flexShrink: 0 }} />
                      <span style={{ color: 'var(--ink)', fontWeight: 600 }}>{p.value}</span>
                      <span style={{ color: 'var(--muted)' }}>{p.label.toLowerCase()}</span>
                    </span>
                  ))}
                  {totalMins > 0 && (
                    <span style={{ color: 'var(--muted)', fontStyle: 'italic' }}>
                      ({fmtCompact(totalMins)} total)
                    </span>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      </td>
      <td style={tdStyle}>
        {s.batches.length === 0 ? <em style={{ color: 'var(--muted)' }}>No batches linked</em> : (
          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
            {s.batches.map((b) => (
              <span key={b.id} style={{ fontSize: 11, fontWeight: 600, padding: '3px 8px', borderRadius: 999, background: 'var(--info-bg)', color: 'var(--brand-ink)', border: '1px solid var(--brand-200)' }}>{b.name}</span>
            ))}
          </div>
        )}
      </td>
      <td style={tdStyle}>
        {s.published ? (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, background: 'var(--green-93)', color: 'var(--green-51)', borderRadius: 999, padding: '3px 9px', fontSize: 11, fontWeight: 700 }}>
            <Icon className="ti ti-check" /> PUBLISHED
          </span>
        ) : (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, background: 'var(--info-bg)', color: 'var(--brand-ink)', borderRadius: 999, padding: '3px 9px', fontSize: 11, fontWeight: 700 }}>
            <Icon className="ti ti-pencil" /> DRAFT
          </span>
        )}
      </td>
      <td style={tdStyle}>
        <span style={{ fontWeight: 700, color: 'var(--ink)' }}>{s.events.length}</span>
      </td>
      <td style={{ ...tdStyle, textAlign: 'right' }}>
        <ScheduleKebab schedule={s} onView={onView} onEdit={onEdit} onCancel={onCancel} />
      </td>
    </tr>
  );
}

// ─── Row actions as kebab dropdown ───────────────────────────────────
function ScheduleKebab({ schedule: s, onView, onEdit, onCancel }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    function handler(event) {
      if (ref.current && !ref.current.contains(event.target)) setOpen(false);
    }
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  return (
    <div className="kebab-menu-container" ref={ref}>
      <button aria-label="Row actions" aria-haspopup="menu"
        type="button"
        className="kebab-button"
        onClick={(event) => { event.stopPropagation(); setOpen((v) => !v); }}
      >
        <Icon className="ti ti-more-alt" />
      </button>
      <div className={`kebab-dropdown${open ? ' active' : ''}`}>
        <button
          type="button"
          className="kebab-dropdown-item"
          onClick={() => { setOpen(false); onView(s); }}
        >
          <Icon className="ti ti-eye" /> View
        </button>
        <button
          type="button"
          className="kebab-dropdown-item"
          disabled={s.published}
          title={s.published ? 'Published schedules cannot be edited' : 'Edit details'}
          onClick={() => { setOpen(false); onEdit(s); }}
        >
          <Icon className="ti ti-pencil" /> Edit
        </button>
        <button
          type="button"
          className="kebab-dropdown-item danger-action"
          onClick={() => { setOpen(false); onCancel(s); }}
        >
          <Icon className="ti ti-trash" /> Cancel
        </button>
      </div>
    </div>
  );
}

// ─── Edit modal (meta + optional copy-from) ───────────────────────────
function EditModal({ schedule, allSchedules, batchPool, onClose, onSave }) {
  const published = !!schedule.published;
  const [name, setName] = useState(schedule.name);
  const [date, setDate] = useState(schedule.date);
  // batches stored as id[] internally to match API expectations.
  const [batchIds, setBatchIds] = useState(() => schedule.batches.map((b) => String(b.id)));
  const [copyFromId, setCopyFromId] = useState('');
  const [pendingCopy, setPendingCopy] = useState(null);
  const [nameError, setNameError] = useState('');
  // A schedule is moved only to today or a later date; one left on a past
  // date keeps it until the date is changed.
  const dateError = !date ? 'Please pick a date.'
    : (isPastKey(date) && date !== schedule.date) ? 'Pick today or a later date. Schedules cannot be set for a past date.' : '';

  // The list holds the range on screen: fetch the chosen date's schedules
  // too, so batches taken on it can be told.
  useEffect(() => {
    if (date && date !== schedule.date) loadSchedulesOnDate(date).catch(() => {});
  }, [date, schedule.date]);

  const copyCandidates = useMemo(() => allSchedules
    .filter((x) => x.id !== schedule.id && x.events.length > 0)
    .slice()
    .sort((a, b) => b.date.localeCompare(a.date)),
  [allSchedules, schedule]);

  const source = useMemo(() => allSchedules.find((x) => x.id === copyFromId) || null, [allSchedules, copyFromId]);
  const sourceBound = useMemo(
    () => source ? source.events.filter((e) => CONTENT_BOUND_TYPES.has(e.type)) : [],
    [source]
  );

  function toggle(bId) {
    const k = String(bId);
    setBatchIds((cur) => cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k]);
  }
  function conflictFor(bId) {
    return batchConflictOn(allSchedules, { excludeId: schedule.id, date, batchId: bId });
  }

  function buildPayload() {
    // Batches another schedule has on the chosen date are left out.
    return { id: schedule.id, name: name.trim(), date, batch_ids: batchIds.filter((bId) => !conflictFor(bId)), copyFromId: published ? '' : copyFromId };
  }
  function submit(e) {
    e.preventDefault();
    if (!name.trim()) { setNameError('Please enter a schedule name.'); return; }
    if (dateError) return;
    const payload = buildPayload();
    if (payload.copyFromId && sourceBound.length > 0) {
      setPendingCopy(payload);
      return;
    }
    onSave(payload);
  }

  if (pendingCopy) {
    return (
      <Modal title="Copy shared content?" onClose={() => setPendingCopy(null)} maxWidth={520}>
        <div style={{ background: 'var(--amber-98)', border: '1px solid var(--orange-91)', borderRadius: 10, padding: 14, marginBottom: 14, display: 'flex', gap: 12 }}>
          <Icon className="ti ti-alert" style={{ color: 'var(--red-55b)', fontSize: 22, lineHeight: 1, marginTop: 2 }} />
          <div style={{ color: 'var(--red-41)', fontSize: 13, lineHeight: 1.5 }}>
            You're copying events from <strong>{source.name}</strong> ({source.date}). Some of them reference shared content — the new schedule will point to the <strong>same exam/quiz/recording</strong>, so students would see identical material.
          </div>
        </div>
        <div style={{ fontSize: 12, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '.04em', fontWeight: 600, marginBottom: 6 }}>Shared-content events</div>
        <ul style={{ margin: 0, padding: '0 0 0 18px', color: 'var(--ink)', fontSize: 13 }}>
          {sourceBound.map((e) => {
            const meta = EVENT_TYPES[e.type];
            const ref = describeContent(e);
            return (
              <li key={e.id} style={{ padding: '4px 0' }}>
                <span style={{ color: themedInk(meta.color), fontWeight: 700 }}><Icon className={`ti ${meta.icon}`} style={{ marginRight: 4 }} />{meta.label}</span>
                {' — '}{e.title}
                {ref && <span style={{ color: 'var(--muted)' }}> · {ref}</span>}
              </li>
            );
          })}
        </ul>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
          <button type="button" onClick={() => setPendingCopy(null)} style={btnGhost}>Back</button>
          <button type="button" onClick={() => onSave(pendingCopy)} style={btnPrimary}><Icon className="ti ti-files" /> Yes, copy anyway</button>
        </div>
      </Modal>
    );
  }

  return (
    <Modal title="Edit schedule" onClose={onClose} maxWidth={560}>
      <form onSubmit={submit} noValidate style={{ display: 'grid', gap: 14 }}>
        <Field label="Schedule name">
          <input
            type="text" autoFocus value={name}
            aria-invalid={!!nameError}
            onChange={(e) => { setName(e.target.value); if (e.target.value.trim()) setNameError(''); }}
            style={{ ...inputStyle, ...(nameError ? { border: '1px solid var(--rose-55)' } : {}) }}
          />
          {nameError && <span role="alert" style={fieldErrorStyle}>{nameError}</span>}
        </Field>
        <Field label="Date">
          <DateInput
            type="date" value={date}
            min={isPastKey(schedule.date) ? undefined : todayKey()}
            aria-invalid={!!dateError}
            onChange={(e) => setDate(e.target.value)}
            style={{ ...inputStyle, ...(dateError ? { border: '1px solid var(--rose-55)' } : {}) }}
          />
          {dateError && <span role="alert" style={fieldErrorStyle}>{dateError}</span>}
        </Field>
        <div>
          <div style={{ fontSize: 12, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '.04em', fontWeight: 600, marginBottom: 6 }}>Linked batches</div>
          <div style={{ fontSize: 11, color: 'var(--muted)', marginBottom: 8 }}>Each batch may belong to only one schedule on a given date.</div>
          <div style={{ display: 'grid', gap: 6, maxHeight: 220, overflow: 'auto' }}>
            {(batchPool || []).map((b) => {
              const conflict = conflictFor(b.id);
              const blocked = !!conflict;
              const sel = !blocked && batchIds.includes(String(b.id));
              return (
                <label key={b.id} style={{
                  display: 'flex', alignItems: 'flex-start', gap: 10, padding: '8px 12px', borderRadius: 8,
                  cursor: blocked ? 'not-allowed' : 'pointer',
                  border: `1px solid ${sel ? 'var(--brand)' : 'var(--line)'}`,
                  background: sel ? 'var(--info-bg)' : 'var(--panel)',
                  opacity: blocked ? 0.6 : 1,
                }}>
                  <input type="checkbox" checked={sel} disabled={blocked} onChange={() => toggle(b.id)} style={{ marginTop: 2 }} />
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 600, color: 'var(--ink)' }}>{b.name}</div>
                    {conflict && (
                      <div style={{ fontSize: 11, color: 'var(--danger)', marginTop: 2 }}>
                        Already in {conflict.published ? 'published' : 'draft'} "{conflict.name}" on {prettyDate(date)}.
                      </div>
                    )}
                  </div>
                </label>
              );
            })}
          </div>
        </div>

        {!published && (
          <div style={{ border: '1px solid var(--line)', borderRadius: 10, padding: 12, background: 'var(--surface-sunken)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
              <Icon className="ti ti-files" style={{ color: 'var(--brand-ink)' }} />
              <span style={{ fontWeight: 700, color: 'var(--ink)' }}>Copy events from</span>
              <span style={{ color: 'var(--muted)', fontSize: 12 }}>(optional)</span>
            </div>
            <Select value={copyFromId} onChange={(e) => setCopyFromId(e.target.value)} style={selStyle}>
              <option value="">— Don't copy —</option>
              {copyCandidates.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} · {c.date} · {c.events.length} event{c.events.length === 1 ? '' : 's'}
                  {c.batches.length ? ` · ${c.batches.map((b) => b.name).join(', ')}` : ''}
                </option>
              ))}
            </Select>
            {source && (
              <div style={{ marginTop: 8, fontSize: 12, color: 'var(--muted)' }}>
                Will append {source.events.length} event{source.events.length === 1 ? '' : 's'} to this schedule.
                {sourceBound.length > 0 && (
                  <span style={{ display: 'block', marginTop: 6, color: 'var(--red-41)', background: 'var(--amber-98)', border: '1px solid var(--orange-91)', borderRadius: 8, padding: '6px 10px' }}>
                    <Icon className="ti ti-alert" /> {sourceBound.length} event(s) reference shared content — you'll be asked to confirm before copying.
                  </span>
                )}
              </div>
            )}
          </div>
        )}
        {published && (
          <div style={{ fontSize: 12, color: 'var(--muted)' }}>
            <Icon className="ti ti-check" /> Published schedules can't accept copied events — unpublish first.
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" onClick={onClose} style={btnGhost}>Cancel</button>
          <button type="submit" disabled={!!dateError} style={{ ...btnPrimary, ...(dateError ? { opacity: 0.5, cursor: 'not-allowed' } : {}) }}>Save changes</button>
        </div>
      </form>
    </Modal>
  );
}

// Short description of an event's bound content (used in the copy warning).
function describeContent(e) {
  if (e.type === 'ONLINE_EXAM') {
    const ref = findExamRef(e.examId);
    return ref ? `${ref.seriesName} → ${ref.examName}` : '';
  }
  if (e.type === 'ONLINE_QUIZ') {
    const ref = findQuizRef(e.quizId);
    return ref ? ref.quizName : '';
  }
  if (e.type === 'RECORDED_LECTURE') {
    const ref = findChapterRef(e.courseId, e.moduleId, e.chapterId);
    return ref ? `${ref.courseName} → ${ref.moduleName} → ${ref.chapterName}` : '';
  }
  return '';
}

function ConfirmModal({ title, message, confirmLabel, confirmStyle, onCancel, onConfirm }) {
  return (
    <Modal title={title} onClose={onCancel} maxWidth={420}>
      <p style={{ margin: '0 0 16px', color: 'var(--ink)', fontSize: 14, lineHeight: 1.5 }}>{message}</p>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
        <button type="button" onClick={onCancel} style={btnGhost}>Keep</button>
        <button type="button" onClick={onConfirm} style={confirmStyle}><Icon className="ti ti-trash" /> {confirmLabel}</button>
      </div>
    </Modal>
  );
}

function Modal({ title, children, onClose, maxWidth = 520, icon = 'ti-calendar' }) {
  useEffect(() => {
    function onKey(e) { if (e.key === 'Escape') onClose(); }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="crispr-modal-backdrop active" role="presentation"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="crispr-modal-dialog" style={{ maxWidth }} role="dialog" aria-modal="true">
        <div className="crispr-modal-header">
          <h3>{icon && <Icon className={`ti ${icon}`} />} {title}</h3>
          <button type="button" className="crispr-modal-close" onClick={onClose}>
            <Icon className="ti ti-close" />
          </button>
        </div>
        <div className="crispr-modal-body">{children}</div>
      </div>
    </div>
  );
}

function Field({ label, children }) {
  return (
    <label style={{ display: 'grid', gap: 6 }}>
      <span style={{ fontSize: 12, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '.04em', fontWeight: 600 }}>{label}</span>
      {children}
    </label>
  );
}

// ─── Style tokens ──────────────────────────────────────────────────────
const inputStyle = { padding: '8px 12px', border: '1px solid var(--line)', borderRadius: 8, fontSize: 13, color: 'var(--ink)', background: 'var(--panel)', outline: 'none' };
const selStyle = { ...inputStyle, appearance: 'auto' };
const btnPrimary = { display: 'inline-flex', alignItems: 'center', gap: 6, background: 'var(--brand)', color: '#fff', border: 'none', padding: '8px 14px', borderRadius: 8, cursor: 'pointer', fontWeight: 600, fontSize: 13 };
const btnGhost = { display: 'inline-flex', alignItems: 'center', gap: 6, background: 'var(--panel)', color: 'var(--ink)', border: '1px solid var(--line)', padding: '7px 12px', borderRadius: 8, cursor: 'pointer', fontWeight: 600, fontSize: 12 };
const btnDanger = { display: 'inline-flex', alignItems: 'center', gap: 6, background: 'var(--panel)', color: 'var(--danger)', border: '1px solid var(--rose-88)', padding: '7px 12px', borderRadius: 8, cursor: 'pointer', fontWeight: 600, fontSize: 12 };
const fieldErrorStyle = { color: 'var(--rose-55)', fontSize: 11, fontWeight: 500 };
const thStyle = { padding: '10px 18px', fontSize: 11, fontWeight: 700, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '.04em', borderBottom: '1px solid var(--line)' };
const tdStyle = { padding: '14px 18px', verticalAlign: 'middle', color: 'var(--ink)' };
