import React, { useCallback, useEffect, useRef, useState } from 'react';
import Icon from '../Icon';
import Select from '../Select';
import useDebouncedValue from '../../hooks/useDebouncedValue';
import { apiError } from '../../lib/api';
import { applyUnmappedPunch, listUnmappedPunches } from '../../lib/attendanceMappingApi';

const REASONS = {
  unknown_key: ['Unknown key', 'This biometric ID is not mapped to anyone.'],
  revoked_mapping: ['Revoked mapping', 'The mapping of this biometric ID at this location was revoked.'],
  expired_mapping: ['Expired mapping', 'The mapping of this biometric ID at this location has expired.'],
  wrong_location: ['Wrong location', 'This biometric ID is mapped at another location, not at this device.'],
  ambiguous_key: ['Mapped to two people', 'This biometric ID is mapped to more than one person at this location.'],
};

const SIZE = 20;

function formatDay(date) {
  if (!date) return '—';
  const [year, month, day] = date.split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', weekday: 'short' });
}

// Punch times are shown in India time, the timezone attendance is decided in.
function formatTime(epochMs) {
  if (!epochMs) return '—';
  return new Date(Number(epochMs)).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' });
}

function formatDateTime(epochMs) {
  if (!epochMs) return '—';
  return new Date(Number(epochMs)).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

/**
 * Attendance Mapping → Unmapped: the punches a device sent with a biometric
 * ID that maps to nobody at its location. They count as nobody's attendance.
 * From here an admin maps the key (the Add Mapping form opens with the key
 * and location filled in) and, for a punch of today, may then count it for
 * that person.
 *
 * `justMapped` ({ key, locationId }) is the key the page has just mapped: the
 * panel reloads and offers to count today's punch of it.
 */
export default function UnmappedPunchesPanel({ locations, canEdit, onMapKey, justMapped, onOpenCount, showToast }) {
  const [status, setStatus] = useState('open');
  const [locationId, setLocationId] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 400);
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [lastPage, setLastPage] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState(null); // the punch to count
  const [applying, setApplying] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const offeredRef = useRef('');

  useEffect(() => { setPage(1); }, [status, locationId, dateFrom, dateTo, debouncedSearch]);

  const load = useCallback(async (signal) => {
    setIsLoading(true);
    setError('');
    try {
      const resp = await listUnmappedPunches({ status, locationId, dateFrom, dateTo, search: debouncedSearch.trim(), page, size: SIZE });
      if (signal.cancelled) return;
      setRows(Array.isArray(resp?.data) ? resp.data : []);
      setTotal(Number(resp?.pagination?.total ?? 0));
      setLastPage(Number(resp?.pagination?.lastPage ?? 1));
      onOpenCount?.(Number(resp?.open ?? 0));
    } catch (err) {
      if (signal.cancelled) return;
      setRows([]);
      setTotal(0);
      setError(apiError(err, 'Could not load the unmapped punches.').message);
    } finally {
      if (!signal.cancelled) setIsLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, locationId, dateFrom, dateTo, debouncedSearch, page, reloadKey]);

  useEffect(() => {
    const signal = { cancelled: false };
    load(signal);
    return () => { signal.cancelled = true; };
  }, [load]);

  // A key was just mapped: reload, then offer to count today's punch of it.
  const mappedTag = justMapped ? `${justMapped.key}|${justMapped.locationId}|${justMapped.at}` : '';
  useEffect(() => {
    if (mappedTag) setReloadKey((value) => value + 1);
  }, [mappedTag]);
  useEffect(() => {
    if (!mappedTag || offeredRef.current === mappedTag || isLoading) return;
    const punch = rows.find((row) => row.canApply && row.key === String(justMapped.key) && String(row.locationId) === String(justMapped.locationId));
    if (punch) {
      offeredRef.current = mappedTag;
      setConfirm(punch);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mappedTag, rows, isLoading]);

  async function apply() {
    if (!confirm || applying) return;
    setApplying(true);
    try {
      const resp = await applyUnmappedPunch(confirm.id);
      const attendance = resp?.data?.attendance || [];
      const late = attendance.length > 0 && attendance.every((row) => row.status === 'late');
      showToast('success', 'Punch Counted', late
        ? `${confirm.mappedNow[0]?.name || 'The student'} punched in after the batch's attendance notifying time, so today still counts as absent. The punch time is kept.`
        : `Today's punch of biometric ID ${confirm.key} now counts for ${confirm.mappedNow[0]?.name || 'the mapped person'}.`);
      setConfirm(null);
      setReloadKey((value) => value + 1);
    } catch (err) {
      showToast('error', 'Could Not Count the Punch', apiError(err, 'Could not count the punch.').message);
    } finally {
      setApplying(false);
    }
  }

  const filtered = status !== 'open' || locationId || dateFrom || dateTo || search;

  return (
    <div className="unmapped-panel">
      <style>{`
        .unmapped-panel .up-note{display:flex;gap:10px;align-items:flex-start;margin:0 0 12px;padding:10px 14px;border:1px solid #b9dbe3;border-radius:10px;background:#f0f8fa;color:#0b4a57;font-size:13px;line-height:1.5;}
        .unmapped-panel .up-note > i,.unmapped-panel .up-note > svg{flex-shrink:0;margin-top:2px;}
        .unmapped-panel .up-key{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12.5px;background:#f3f6f7;border-radius:5px;padding:2px 7px;}
        .unmapped-panel .up-sub{display:block;font-size:11.5px;color:#667085;margin-top:2px;}
        .unmapped-panel .up-date{border:1px solid var(--line,#d7e5e8);border-radius:8px;padding:0 10px;min-height:40px;font-size:13px;background:#fff;color:var(--ink,#16353c);}
        .unmapped-panel .up-filter-label{display:inline-flex;align-items:center;gap:6px;font-size:12.5px;color:#667085;}
        .unmapped-panel .up-actions{display:flex;flex-direction:column;gap:4px;align-items:flex-start;}
        .unmapped-panel .up-foot{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:12px 4px;font-size:13px;color:#667085;}
        .unmapped-panel .up-foot div{display:flex;gap:8px;}
      `}</style>

      <div className="up-note" role="note">
        <Icon className="ti ti-info-circle" />
        <div>
          A punch whose biometric ID maps to nobody at the device&apos;s location is not counted as anyone&apos;s attendance; it is kept here, one row per ID, device and day.
          Map the ID to the right person to stop it happening. Mapping does not change past attendance; for a punch of <strong>today</strong> you can then count it for that person,
          and the batch&apos;s attendance notifying time still decides whether that makes them present.
        </div>
      </div>

      <div className="filter-bar">
        <input type="search" className="up-date" style={{ minWidth: 200 }} placeholder="Search biometric ID…" value={search} onChange={(event) => setSearch(event.target.value)} aria-label="Search biometric ID" />
        <Select className="fb-select" value={status} onChange={(event) => setStatus(event.target.value)} aria-label="Status">
          <option value="open">Open</option>
          <option value="applied">Counted after mapping</option>
          <option value="all">All</option>
        </Select>
        <Select className="fb-select" value={locationId} onChange={(event) => setLocationId(event.target.value)} aria-label="Device location">
          <option value="">All locations</option>
          {locations.map((location) => <option key={location.id} value={location.id}>{location.name}</option>)}
        </Select>
        <label className="up-filter-label">From <input type="date" className="up-date" value={dateFrom} max={dateTo || undefined} onChange={(event) => setDateFrom(event.target.value)} /></label>
        <label className="up-filter-label">To <input type="date" className="up-date" value={dateTo} min={dateFrom || undefined} onChange={(event) => setDateTo(event.target.value)} /></label>
        {filtered ? (
          <button type="button" className="legacy-btn legacy-btn-default" onClick={() => { setStatus('open'); setLocationId(''); setDateFrom(''); setDateTo(''); setSearch(''); }}>Clear</button>
        ) : null}
      </div>

      {error ? (
        <div className="qar-empty-state" role="alert">
          <Icon className="ti ti-alert" />
          <h4>Unable to load the unmapped punches</h4>
          <p>{error}</p>
          <button type="button" className="qar-btn-export" style={{ marginTop: 12 }} onClick={() => setReloadKey((value) => value + 1)}>
            <Icon className="ti ti-reload" /> Retry
          </button>
        </div>
      ) : !isLoading && rows.length === 0 ? (
        <div className="qar-empty-state">
          <Icon className="ti ti-check" />
          <h4>{filtered ? 'No unmapped punch matches' : 'No unmapped punches'}</h4>
          <p>{filtered ? 'Change or clear the filters.' : 'Every punch the devices sent maps to someone.'}</p>
        </div>
      ) : (
        <div className="students-table-container">
          <div className="am-table-scroll">
            <table className={`students-table ${isLoading ? 'thead-loading' : ''}`}>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Device / Location</th>
                  <th>Biometric ID</th>
                  <th>First punch</th>
                  <th>Last punch</th>
                  <th className="center-align">Punches</th>
                  <th>Reason</th>
                  <th>Received</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {isLoading && rows.length === 0 ? Array.from({ length: 5 }, (_, i) => (
                  <tr key={`sk-${i}`}>{Array.from({ length: 9 }, (__, j) => <td key={j}><div className="table-skeleton medium" /></td>)}</tr>
                )) : rows.map((row) => {
                  const [reason, reasonHint] = REASONS[row.reason] || [row.reasonLabel || row.reason, ''];
                  const holder = row.mappedNow?.length === 1 ? row.mappedNow[0] : null;
                  return (
                    <tr key={row.id}>
                      <td>{formatDay(row.date)}</td>
                      <td>
                        {row.locationName || `Location #${row.locationId}`}
                        {row.deviceId ? <span className="up-sub">Device {row.deviceId}</span> : null}
                      </td>
                      <td><span className="up-key">{row.key}</span></td>
                      <td className="qar-datetime">{formatTime(row.firstIn)}</td>
                      <td className="qar-datetime">{row.lastOut && row.lastOut !== row.firstIn ? formatTime(row.lastOut) : '—'}</td>
                      <td className="center-align">{row.punchCount}</td>
                      <td>
                        <span className="status-pill status-warning" title={reasonHint}>{reason}</span>
                        <span className="up-sub">{reasonHint}</span>
                      </td>
                      <td className="qar-datetime">{formatDateTime(row.lastReceivedAt || row.receivedAt)}</td>
                      <td>
                        <div className="up-actions">
                          {row.status === 'applied' ? (
                            <>
                              <span className="status-pill status-active">Counted</span>
                              <span className="up-sub">For {row.applied?.name || `user #${row.applied?.userId}`}{row.applied?.byName ? ` · by ${row.applied.byName}` : ''}{row.applied?.at ? ` · ${formatDateTime(row.applied.at)}` : ''}</span>
                            </>
                          ) : holder ? (
                            <>
                              <span className="up-sub">Now mapped to <strong>{holder.name || `user #${holder.userId}`}</strong></span>
                              {row.canApply && canEdit ? (
                                <button type="button" className="legacy-btn legacy-btn-success" onClick={() => setConfirm(row)}>
                                  <Icon className="ti ti-check" /> Count as today&apos;s attendance
                                </button>
                              ) : <span className="up-sub">{row.canApply ? '' : 'An earlier day: attendance is left as it was.'}</span>}
                            </>
                          ) : row.mappedNow?.length > 1 ? (
                            <span className="up-sub">Mapped to {row.mappedNow.length} people here. Revoke all but one under Mappings.</span>
                          ) : canEdit ? (
                            <button type="button" className="legacy-btn legacy-btn-default" onClick={() => onMapKey(row)}>
                              <Icon className="ti ti-plus" /> Map this ID
                            </button>
                          ) : <span className="up-sub">Not mapped</span>}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="up-foot">
            <span>{total} unmapped punch{total === 1 ? '' : 'es'}{lastPage > 1 ? ` · page ${page} of ${lastPage}` : ''}</span>
            {lastPage > 1 ? (
              <div>
                <button type="button" className="pagination-btn" disabled={page <= 1} onClick={() => setPage((value) => Math.max(1, value - 1))}><Icon className="ti ti-angle-left" /> Previous</button>
                <button type="button" className="pagination-btn" disabled={page >= lastPage} onClick={() => setPage((value) => Math.min(lastPage, value + 1))}>Next <Icon className="ti ti-angle-right" /></button>
              </div>
            ) : null}
          </div>
        </div>
      )}

      {confirm && (
        <div className="legacy-modal-backdrop active" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !applying) setConfirm(null); }}>
          <div className="legacy-modal-dialog legacy-confirm" role="dialog" aria-modal="true" aria-label="Count the punch as today's attendance">
            <div className="legacy-modal-header">
              <h3><Icon className="ti ti-check" /> Count as today&apos;s attendance?</h3>
              <button type="button" className="legacy-modal-close" disabled={applying} onClick={() => setConfirm(null)}><Icon className="ti ti-close" /></button>
            </div>
            <div className="legacy-modal-body">
              <p style={{ margin: 0, fontSize: 14, lineHeight: 1.6, color: '#334155' }}>
                Biometric ID <strong>{confirm.key}</strong> was punched today at <strong>{formatTime(confirm.firstIn)}</strong>
                {confirm.locationName ? <> at {confirm.locationName}</> : null}, before it was mapped. It is now mapped to{' '}
                <strong>{confirm.mappedNow[0]?.name || 'the selected person'}</strong>. Count this punch as their attendance for today?
              </p>
              <p style={{ margin: '10px 0 0', fontSize: 13, lineHeight: 1.6, color: '#667085' }}>
                The batch&apos;s attendance notifying time still applies: a punch after it stays an absence, with the punch time shown. This cannot be undone here.
              </p>
            </div>
            <div className="legacy-modal-footer">
              <button type="button" className="legacy-btn legacy-btn-default" disabled={applying} onClick={() => setConfirm(null)}>Not now</button>
              <button type="button" className="legacy-btn legacy-btn-success" disabled={applying} onClick={apply}>
                <Icon className="ti ti-check" /> {applying ? 'Counting…' : 'Count the punch'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
