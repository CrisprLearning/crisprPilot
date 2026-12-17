import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import MultiSelectDropdown from '../components/MultiSelectDropdown';
import Icon from '../components/Icon';
import { confirmDialog } from '../components/DialogHost';
import { usePermission } from '../lib/userStore';
import { PERMS } from '../lib/permissions';
import { apiErrorMessage } from '../lib/api';
import {
  listHolidayCenters, listHolidayDays, markHolidays, markSundays, removeHolidays,
} from '../lib/holidaysApi';
import './InstitutionalHolidaysPage.css';
import { instituteToday } from '../lib/instituteTime';
import { useToast } from '../lib/toast';

// Institutional Holidays (Tools): the days each centre is closed, marked on a
// month calendar for all centres or the ones picked at the top. Attendance
// leaves these days out of class days and absences; the scheduler shows them.
// Dates are plain calendar dates ('YYYY-MM-DD'), never instants.

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const NAME_MAX = 120;

const pad = (n) => String(n).padStart(2, '0');
const isoOf = (year, month, day) => `${year}-${pad(month)}-${pad(day)}`;
const partsOf = (iso) => iso.split('-').map(Number);
const weekdayOf = (iso) => { const [y, m, d] = partsOf(iso); return new Date(y, m - 1, d).getDay(); };
const daysIn = (year, month) => new Date(year, month, 0).getDate();

// Today on the institute's calendar.
function todayIso() {
  return instituteToday();
}

// "Fri, 25 Dec 2026"
function longDate(iso) {
  const [y, m, d] = partsOf(iso);
  return `${WEEKDAYS[weekdayOf(iso)]}, ${d} ${MONTHS[m - 1].slice(0, 3)} ${y}`;
}

// "6, 13, 20 and 27 December 2026" for days of one month, else each in full.
function datesSummary(dates) {
  if (dates.length === 1) return longDate(dates[0]);
  const [y, m] = partsOf(dates[0]);
  const sameMonth = dates.every((iso) => iso.startsWith(`${y}-${pad(m)}-`));
  if (!sameMonth) return dates.map(longDate).join('; ');
  const days = dates.map((iso) => partsOf(iso)[2]);
  return `${days.slice(0, -1).join(', ')} and ${days[days.length - 1]} ${MONTHS[m - 1]} ${y}`;
}

function sundaysOf(year, month) {
  const out = [];
  for (let d = 1; d <= daysIn(year, month); d += 1) {
    const iso = isoOf(year, month, d);
    if (weekdayOf(iso) === 0) out.push(iso);
  }
  return out;
}

// The entries of a day that concern the selected centres (all of them when none is picked).
function relevantEntries(entries, selected) {
  if (!entries) return [];
  if (!selected.length) return entries;
  return entries.filter((h) => h.allCenters || h.locationIds.some((id) => selected.includes(id)));
}

// Is the day a holiday at every selected centre (every centre, when none is picked)?
function coversAll(entries, selected, centerIds) {
  if (!entries.length) return false;
  if (entries.some((h) => h.allCenters)) return true;
  const covered = new Set(entries.flatMap((h) => h.locationIds));
  const wanted = selected.length ? selected : centerIds;
  return wanted.length > 0 && wanted.every((id) => covered.has(id));
}

export default function InstitutionalHolidaysPage() {
  const showToast = useToast();
  const { can } = usePermission();
  const canEdit = can(PERMS.HOLIDAYS_EDIT);

  const today = todayIso();
  const [year, setYear] = useState(() => partsOf(today)[0]);
  const [month, setMonth] = useState(() => partsOf(today)[1]);

  const [centers, setCenters] = useState([]);
  const [selected, setSelected] = useState([]); // centre ids; none = all centres
  const [days, setDays] = useState({}); // 'YYYY-MM-DD' → entries
  const [loadedYear, setLoadedYear] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const [editor, setEditor] = useState(null); // { dates, name }
  const [drag, setDrag] = useState(null); // { from, to } while the mouse is down on the grid

  const centerById = useMemo(() => new Map(centers.map((c) => [c.id, c])), [centers]);
  const centerIds = useMemo(() => centers.map((c) => c.id), [centers]);
  const centerName = useCallback((id) => {
    const c = centerById.get(id);
    return c ? `${c.name}${c.open ? '' : ' (closed)'}` : `Centre #${id}`;
  }, [centerById]);
  const targetLabel = selected.length === 0 ? 'all centres'
    : selected.length <= 3 ? selected.map(centerName).join(', ')
      : `${selected.length} centres`;

  // ── Loading ──────────────────────────────────────────────────────────────
  useEffect(() => {
    let alive = true;
    listHolidayCenters()
      .then((rows) => { if (alive) setCenters(rows); })
      .catch((err) => { if (alive) showToast('error', 'Centres not loaded', apiErrorMessage(err, 'Could not load the centres. Holidays can still be marked for all centres.')); });
    return () => { alive = false; };
  }, [showToast]);

  const request = useRef(0);
  const load = useCallback(async (forYear, { quiet = false } = {}) => {
    request.current += 1;
    const mine = request.current;
    if (!quiet) setLoading(true);
    try {
      const rows = await listHolidayDays({ from: `${forYear}-01-01`, to: `${forYear}-12-31` });
      if (request.current !== mine) return;
      const map = {};
      rows.forEach((row) => { map[row.date] = row.holidays || []; });
      setDays(map);
      setLoadedYear(forYear);
      setError('');
    } catch (err) {
      if (request.current !== mine) return;
      const message = apiErrorMessage(err, 'Could not load the holidays.');
      if (quiet) showToast('error', 'Not refreshed', message);
      else setError(message);
    } finally {
      if (request.current === mine) setLoading(false);
    }
  }, [showToast]);

  useEffect(() => { load(year); }, [year, load]);

  // ── What the calendar shows ──────────────────────────────────────────────
  const ready = loadedYear === year && !error;
  const dayInfo = useCallback((iso) => {
    const entries = relevantEntries(days[iso], selected);
    return { entries, full: coversAll(entries, selected, centerIds) };
  }, [days, selected, centerIds]);

  // Which centres an entry is for, when that is not simply "everything picked".
  const entryCentres = useCallback((entry, entries) => {
    if (entry.allCenters) return entries.length > 1 ? 'All centres' : '';
    const ids = selected.length ? entry.locationIds.filter((id) => selected.includes(id)) : entry.locationIds;
    if (selected.length && ids.length === selected.length && entries.length === 1) return '';
    return ids.length > 2 ? `${ids.length} centres` : ids.map(centerName).join(', ');
  }, [selected, centerName]);
  const entryCentresFull = useCallback((entry) => (entry.allCenters ? 'All centres' : entry.locationIds.map(centerName).join(', ')), [centerName]);
  // Who recorded a holiday, and who changed it since when that is someone else.
  // The server names a seeder or the system too ("System (…)"), so this is
  // blank only for an account that no longer exists.
  const entryBy = (entry) => {
    const added = (entry.createdByNames?.length ? entry.createdByNames : [entry.createdByName || entry.updatedByName]).filter(Boolean);
    if (!added.length) return '';
    return `added by ${added.join(', ')}${entry.changedByName && !added.includes(entry.changedByName) ? `; changed by ${entry.changedByName}` : ''}`;
  };

  const cells = useMemo(() => {
    const lead = weekdayOf(isoOf(year, month, 1));
    const out = Array.from({ length: lead }, () => null);
    for (let d = 1; d <= daysIn(year, month); d += 1) out.push(isoOf(year, month, d));
    while (out.length % 7) out.push(null);
    return out;
  }, [year, month]);

  const monthHolidays = useMemo(() => {
    if (!ready) return [];
    const out = [];
    for (let d = 1; d <= daysIn(year, month); d += 1) {
      const iso = isoOf(year, month, d);
      const info = dayInfo(iso);
      if (info.entries.length) out.push({ iso, ...info });
    }
    return out;
  }, [ready, year, month, dayInfo]);

  const yearCounts = useMemo(() => {
    const counts = Array(12).fill(0);
    if (ready) {
      Object.keys(days).forEach((iso) => {
        if (relevantEntries(days[iso], selected).length) counts[partsOf(iso)[1] - 1] += 1;
      });
    }
    return counts;
  }, [ready, days, selected]);
  const yearTotal = yearCounts.reduce((a, b) => a + b, 0);

  const monthSundays = useMemo(() => sundaysOf(year, month), [year, month]);

  // ── Navigation ───────────────────────────────────────────────────────────
  function step(delta) {
    const next = new Date(year, month - 1 + delta, 1);
    setYear(next.getFullYear());
    setMonth(next.getMonth() + 1);
  }
  function goToday() {
    const [y, m] = partsOf(todayIso());
    setYear(y);
    setMonth(m);
  }

  // ── Picking days: a click marks one, a drag marks the days it crosses ────
  function openEditor(dates) {
    const sorted = [...dates].sort();
    const current = sorted.length === 1 ? dayInfo(sorted[0]).entries : [];
    const own = current.find((h) => !h.allCenters) || current[0];
    const name = own?.name || (sorted.every((iso) => weekdayOf(iso) === 0) ? 'Sunday' : 'Holiday');
    setEditor({ dates: sorted, name });
  }

  const dragRef = useRef(null);
  dragRef.current = drag;
  useEffect(() => {
    if (!drag) return undefined;
    function finish() {
      const cur = dragRef.current;
      setDrag(null);
      if (!cur) return;
      const [from, to] = cur.from <= cur.to ? [cur.from, cur.to] : [cur.to, cur.from];
      openEditor(cells.filter((iso) => iso && iso >= from && iso <= to));
    }
    window.addEventListener('mouseup', finish);
    return () => window.removeEventListener('mouseup', finish);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!drag, cells]);

  const inDrag = (iso) => {
    if (!drag) return false;
    const [from, to] = drag.from <= drag.to ? [drag.from, drag.to] : [drag.to, drag.from];
    return iso >= from && iso <= to;
  };

  // ── Writes ───────────────────────────────────────────────────────────────
  async function run(action, failTitle) {
    setBusy(true);
    try {
      const result = await action();
      await load(year, { quiet: true });
      return result;
    } catch (err) {
      showToast('error', failTitle, apiErrorMessage(err, 'Something went wrong. Please try again.'));
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function saveEditor() {
    const name = editor.name.trim() || 'Holiday';
    const { dates } = editor;
    const result = await run(() => markHolidays({ dates, name, locationIds: selected }), 'Not Saved');
    if (!result) return;
    setEditor(null);
    const { added = 0, updated = 0 } = result.data || {};
    showToast('success', added || updated ? 'Holiday Saved' : 'Already a Holiday',
      `${name} — ${datesSummary(dates)}, for ${targetLabel}. ${result.message || ''}`.trim());
  }

  async function removeDates(dates) {
    const hasAllCentres = dates.some((iso) => (days[iso] || []).some((h) => h.allCenters));
    const ok = await confirmDialog({
      title: 'Remove Holiday',
      danger: true,
      confirmLabel: 'Remove',
      confirmIcon: 'ti-trash',
      message: (
        <>
          Remove the holiday on <strong>{datesSummary(dates)}</strong> for <strong>{targetLabel}</strong>?
          {selected.length > 0 && hasAllCentres ? ' It was marked for all centres: it stays a holiday at the other centres.' : ''}
          {' '}Attendance will count {dates.length === 1 ? 'this day' : 'these days'} as a normal day again.
        </>
      ),
    });
    if (!ok) return;
    const result = await run(() => removeHolidays({ dates, locationIds: selected }), 'Not Removed');
    if (!result) return;
    setEditor(null);
    const removed = result.data?.removed || 0;
    showToast(removed ? 'success' : 'info', removed ? 'Holiday Removed' : 'Nothing to Remove',
      removed ? `${datesSummary(dates)} is no longer a holiday for ${targetLabel}.` : `${datesSummary(dates)} was not a holiday for ${targetLabel}.`);
  }

  async function markAllSundays() {
    const label = `${MONTHS[month - 1]} ${year}`;
    const ok = await confirmDialog({
      title: 'Mark All Sundays as Holidays',
      icon: 'ti-calendar-plus',
      confirmLabel: `Mark ${monthSundays.length} Sundays`,
      message: (
        <>
          Mark every Sunday of <strong>{label}</strong> as a holiday for <strong>{targetLabel}</strong>?
          <br />
          <span className="ih-confirm-dates">{datesSummary(monthSundays)}</span>
          <br />
          A Sunday that is already a holiday keeps its name.
        </>
      ),
    });
    if (!ok) return;
    const result = await run(() => markSundays({ month: `${year}-${pad(month)}`, locationIds: selected }), 'Sundays Not Marked');
    if (!result) return;
    const { added = 0, alreadyThere = 0 } = result.data || {};
    showToast('success', added ? 'Sundays Marked' : 'Already Marked',
      `${label}, ${targetLabel}: ${added} added${alreadyThere ? `, ${alreadyThere} already ${alreadyThere === 1 ? 'a holiday' : 'holidays'}` : ''}.`);
  }

  // ── Render ───────────────────────────────────────────────────────────────
  const editorEntries = editor ? editor.dates.flatMap((iso) => dayInfo(iso).entries.map((entry) => ({ iso, entry }))) : [];
  const editorReplaces = editor && selected.length === 0 && editor.dates.some((iso) => (days[iso] || []).some((h) => !h.allCenters));

  return (
    <section className="ih-page data-table-page">

      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="ti ti-calendar-x" /></span>
          <div>
            <h2>Institutional Holidays</h2>
            <p>The days each centre is closed. Attendance does not count them as class days or absences, and the scheduler shows them.</p>
          </div>
        </div>
      </div>

      <div className="ih-toolbar">
        <div className="ih-centres">
          <span className="ih-toolbar-label"><Icon className="ti ti-location-pin" /> Centres</span>
          <MultiSelectDropdown
            value={selected}
            onChange={setSelected}
            options={centerIds}
            getLabel={centerName}
            allLabel="All centres"
            plural="centres"
            searchPlaceholder="Search centres…"
            buttonClassName="ih-centres-trigger"
            panelMinWidth={280}
          />
        </div>

        <div className="ih-month-nav" role="group" aria-label="Month">
          <button type="button" className="ih-icon-btn" onClick={() => step(-1)} aria-label="Previous month"><Icon className="ti ti-angle-left" /></button>
          <strong className="ih-month-label" aria-live="polite">{MONTHS[month - 1]} {year}</strong>
          <button type="button" className="ih-icon-btn" onClick={() => step(1)} aria-label="Next month"><Icon className="ti ti-angle-right" /></button>
          <button type="button" className="ih-today-btn" onClick={goToday} disabled={today.startsWith(`${year}-${pad(month)}-`)}>Today</button>
        </div>

        {canEdit ? (
          <button type="button" className="legacy-btn legacy-btn-primary ih-sundays-btn" onClick={markAllSundays} disabled={busy || !ready || !monthSundays.length}>
            <Icon className="ti ti-calendar-plus" /> Mark all Sundays as Holidays
          </button>
        ) : (
          <span className="ih-readonly"><Icon className="ti ti-lock" /> View only</span>
        )}
      </div>

      <div className="ih-year" aria-label={`Holidays in ${year}`}>
        <span className="ih-year-total">
          <strong>{ready ? yearTotal : '…'}</strong> holiday{yearTotal === 1 ? '' : 's'} in {year}
          <small>{selected.length ? `for ${targetLabel}` : 'across all centres'}</small>
        </span>
        <div className="ih-year-months">
          {MONTHS.map((name, i) => (
            <button
              key={name}
              type="button"
              className={`ih-year-month${i + 1 === month ? ' is-current' : ''}${yearCounts[i] ? ' has-holidays' : ''}`}
              onClick={() => setMonth(i + 1)}
              aria-label={`${name} ${year}: ${yearCounts[i]} holiday${yearCounts[i] === 1 ? '' : 's'}`}
              aria-pressed={i + 1 === month}
            >
              <span>{name.slice(0, 3)}</span>
              <b>{ready ? yearCounts[i] : '·'}</b>
            </button>
          ))}
        </div>
      </div>

      {error ? (
        <div className="ih-state ih-state-error" role="alert">
          <Icon className="ti ti-alert" />
          <div>
            <strong>Holidays could not be loaded</strong>
            <p>{error}</p>
          </div>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={() => load(year)}><Icon className="ti ti-reload" /> Try again</button>
        </div>
      ) : (
        <div className="ih-body">
          <div className={`ih-calendar${loading && !ready ? ' is-loading' : ''}${drag ? ' is-dragging' : ''}`} aria-busy={loading}>
            <div className="ih-weekdays" aria-hidden="true">
              {WEEKDAYS.map((w) => <span key={w} className={w === 'Sun' ? 'is-sunday' : ''}>{w}</span>)}
            </div>
            <div className="ih-grid" role="grid" aria-label={`${MONTHS[month - 1]} ${year}`}>
              {cells.map((iso, i) => {
                if (!iso) return <span key={`blank-${i}`} className="ih-cell is-blank" aria-hidden="true" />;
                const { entries, full } = ready ? dayInfo(iso) : { entries: [], full: false };
                const isHoliday = entries.length > 0;
                const classes = [
                  'ih-cell',
                  isHoliday ? (full ? 'is-holiday' : 'is-holiday is-partial') : '',
                  weekdayOf(iso) === 0 ? 'is-sunday' : '',
                  iso === today ? 'is-today' : '',
                  inDrag(iso) || (editor && editor.dates.includes(iso)) ? 'is-picked' : '',
                ].filter(Boolean).join(' ');
                const describe = isHoliday
                  ? entries.map((h) => `${h.name} (${entryCentresFull(h)})`).join('; ')
                  : 'Not a holiday';
                const content = (
                  <>
                    <span className="ih-cell-day">{partsOf(iso)[2]}</span>
                    {entries.slice(0, 2).map((h) => {
                      const where = entryCentres(h, entries);
                      return (
                        <span key={`${h.name}-${h.allCenters ? 'all' : h.locationIds.join('-')}`} className="ih-cell-holiday">
                          <span className="ih-cell-name">{h.name}</span>
                          {where ? <span className="ih-cell-where">{where}</span> : null}
                        </span>
                      );
                    })}
                    {entries.length > 2 ? <span className="ih-cell-more">+{entries.length - 2} more</span> : null}
                  </>
                );
                return canEdit ? (
                  <button
                    key={iso}
                    type="button"
                    role="gridcell"
                    className={classes}
                    data-date={iso}
                    title={`${longDate(iso)} — ${describe}`}
                    aria-label={`${longDate(iso)}: ${describe}`}
                    disabled={!ready || busy}
                    onMouseDown={(e) => { if (e.button === 0) { e.preventDefault(); setDrag({ from: iso, to: iso }); } }}
                    onMouseEnter={() => { if (drag) setDrag((cur) => (cur ? { ...cur, to: iso } : cur)); }}
                    onClick={(e) => { if (e.detail === 0) openEditor([iso]); }}
                  >
                    {content}
                  </button>
                ) : (
                  <div key={iso} role="gridcell" className={classes} data-date={iso} title={`${longDate(iso)} — ${describe}`} aria-label={`${longDate(iso)}: ${describe}`}>
                    {content}
                  </div>
                );
              })}
            </div>
            <div className="ih-legend">
              <span><i className="ih-swatch is-holiday" /> Holiday</span>
              <span><i className="ih-swatch is-partial" /> Holiday at some of the centres</span>
              <span><i className="ih-swatch is-today" /> Today</span>
              {canEdit ? <span className="ih-hint"><Icon className="ti ti-info-alt" /> Click a day to mark it. Drag across days to mark several.</span> : null}
            </div>
            {loading && !ready ? <div className="ih-loading"><Icon className="ti ti-reload ih-spin" /> Loading holidays…</div> : null}
          </div>

          <aside className="ih-list" aria-label={`Holidays in ${MONTHS[month - 1]} ${year}`}>
            <h3>
              <Icon className="ti ti-calendar" /> {MONTHS[month - 1]} {year}
              <span className="ih-list-count">{ready ? monthHolidays.length : '…'}</span>
            </h3>
            {!ready ? (
              <p className="ih-list-empty">Loading…</p>
            ) : monthHolidays.length === 0 ? (
              <div className="ih-list-empty">
                <Icon className="ti ti-calendar" />
                <p>No holidays in {MONTHS[month - 1]} {year}{selected.length ? ` for ${targetLabel}` : ''}.</p>
                {canEdit ? <small>Click a day on the calendar, or mark all Sundays at once.</small> : null}
              </div>
            ) : (
              <ul>
                {monthHolidays.map(({ iso, entries, full }) => (
                  <li key={iso} className={full ? '' : 'is-partial'}>
                    <span className="ih-list-date">
                      <b>{partsOf(iso)[2]}</b>
                      <small>{WEEKDAYS[weekdayOf(iso)]}</small>
                    </span>
                    <span className="ih-list-what">
                      {entries.map((h) => (
                        <span key={`${h.name}-${h.allCenters ? 'all' : h.locationIds.join('-')}`} className="ih-list-entry">
                          <strong>{h.name}</strong>
                          <small title={[entryCentresFull(h), entryBy(h)].filter(Boolean).join(' · ')}>
                            {h.allCenters ? <span className="ih-all-tag">All centres</span> : entryCentresFull(h)}
                            {entryBy(h) ? ` · ${entryBy(h)}` : ''}
                          </small>
                        </span>
                      ))}
                    </span>
                    {canEdit ? (
                      <span className="ih-list-actions">
                        <button type="button" className="ih-icon-btn" onClick={() => openEditor([iso])} disabled={busy} aria-label={`Rename the holiday on ${longDate(iso)}`} title="Rename"><Icon className="ti ti-pencil" /></button>
                        <button type="button" className="ih-icon-btn is-danger" onClick={() => removeDates([iso])} disabled={busy} aria-label={`Remove the holiday on ${longDate(iso)}`} title={`Remove for ${targetLabel}`}><Icon className="ti ti-trash" /></button>
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </aside>
        </div>
      )}

      {editor ? (
        <div className="legacy-modal-backdrop is-drawer active" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) setEditor(null); }}>
          <div className="legacy-modal-dialog" role="dialog" aria-modal="true" aria-label="Mark holiday">
            <div className="legacy-modal-header">
              <h3><Icon className="ti ti-calendar-plus" /> {editorEntries.length ? 'Holiday' : 'Mark as Holiday'}</h3>
              <button type="button" className="legacy-modal-close" onClick={() => setEditor(null)} disabled={busy} aria-label="Close"><Icon className="ti ti-close" /></button>
            </div>
            <form className="form-modal ih-editor" onSubmit={(e) => { e.preventDefault(); if (!busy) saveEditor(); }}>
              <div className="legacy-modal-body">
                <div className="ih-editor-block">
                  <span className="ih-editor-label">{editor.dates.length === 1 ? 'Day' : `${editor.dates.length} days`}</span>
                  <div className="ih-editor-dates">
                    {editor.dates.map((iso) => <span key={iso} className="ih-chip">{longDate(iso)}</span>)}
                  </div>
                </div>
                <div className="ih-editor-block">
                  <span className="ih-editor-label">For</span>
                  <div className="ih-editor-dates">
                    {selected.length === 0
                      ? <span className="ih-chip is-all"><Icon className="ti ti-building" /> All centres, new ones included</span>
                      : selected.map((id) => <span key={id} className="ih-chip"><Icon className="ti ti-location-pin" /> {centerName(id)}</span>)}
                  </div>
                  <small className="ih-editor-note">Change the centres with the selector at the top of the page.</small>
                </div>
                <label className="field-cell">
                  <div className="float-field">
                    <input
                      className="float-control"
                      placeholder=" "
                      value={editor.name}
                      maxLength={NAME_MAX}
                      autoFocus
                      onFocus={(e) => e.target.select()}
                      onChange={(e) => setEditor((cur) => ({ ...cur, name: e.target.value }))}
                      aria-label="Holiday name"
                    />
                    <span className="float-label">Holiday name</span>
                  </div>
                </label>
                {editorEntries.length ? (
                  <div className="ih-editor-block">
                    <span className="ih-editor-label">Currently</span>
                    <ul className="ih-editor-current">
                      {editorEntries.map(({ iso, entry }) => (
                        <li key={`${iso}-${entry.name}-${entry.allCenters ? 'all' : entry.locationIds.join('-')}`}>
                          <strong>{entry.name}</strong>
                          <span>{editor.dates.length > 1 ? `${longDate(iso)} · ` : ''}{entryCentresFull(entry)}</span>
                          {entryBy(entry) ? <small>{entryBy(entry)}</small> : null}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {editorReplaces ? (
                  <p className="ih-editor-warn"><Icon className="ti ti-alert" /> Saving for all centres replaces the centre-specific holidays of {editor.dates.length === 1 ? 'this day' : 'these days'}.</p>
                ) : null}
              </div>
              <div className="legacy-modal-footer">
                {editorEntries.length ? (
                  <button type="button" className="legacy-btn legacy-btn-danger ih-editor-remove" onClick={() => removeDates(editor.dates)} disabled={busy}>
                    <Icon className="ti ti-trash" /> Remove Holiday
                  </button>
                ) : null}
                <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setEditor(null)} disabled={busy}>Cancel</button>
                <button type="submit" className="legacy-btn legacy-btn-success" disabled={busy}>
                  <Icon className="ti ti-check" /> {busy ? 'Saving…' : editorEntries.length ? 'Save' : 'Mark as Holiday'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </section>
  );
}
