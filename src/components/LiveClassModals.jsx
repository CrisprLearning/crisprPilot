import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Icon from './Icon';
import Select from './Select';
import { confirmDialog } from './DialogHost';
import { csvDateTime, formatInstitute } from '../lib/instituteTime';
import {
  getAttendance, getHostAccess, rotateHostAccess, liveClassError, liveClassErrorText,
  provisionMeet, getJoinRequests, decideJoinRequest, admitAllJoinRequests,
} from '../lib/liveClassApi';

// Dialogs opened from a row of the Live Class Scheduler:
//   HostAccessModal       — the host's room link and start secret
//   AttendanceReportModal — who joined, first in / last out / time in class
//   MeetLinkModal         — the Google Meet link of a live classroom session
//   WaitingRoomModal      — participants asking to join, for an admin to let in
// Contract: LIVE_CLASS_ROOM_API_CONTRACT.md §3, §4; crispr-api docs/LIVE_CLASSES_API.md §14.

const fieldLabel = { fontWeight: 'bold', fontSize: '12px', color: '#59757b' };
const readOnlyInput = {
  flex: 1, minWidth: 0, border: '1px solid var(--line)', borderRadius: '8px', padding: '10px 12px',
  fontFamily: 'monospace', fontSize: '13px', background: '#f8fafc',
};
const squareButton = { border: '1px solid var(--line)', background: 'white', padding: '0 14px', borderRadius: '8px', cursor: 'pointer' };

function ModalState({ icon, color, title, children }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '10px', textAlign: 'center', padding: '28px 12px' }}>
      <Icon className={`ti ${icon}`} style={{ fontSize: '28px', color }} />
      <div style={{ fontWeight: 'bold', fontSize: '15px' }}>{title}</div>
      <div style={{ fontSize: '13px', color: '#59757b', maxWidth: '400px' }}>{children}</div>
    </div>
  );
}

function formatTime(value) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return formatInstitute(d.getTime(), { hour: 'numeric', minute: '2-digit', second: '2-digit' });
}

// 5400 → "1h 30m", 45 → "45s"
function formatSpan(seconds) {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  if (s < 60) return `${s}s`;
  const mins = Math.round(s / 60);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (!h) return `${m}m`;
  return m ? `${h}h ${m}m` : `${h}h`;
}

export function HostAccessModal({ cls, onClose, showToast }) {
  const [access, setAccess] = useState(null);
  const [error, setError] = useState(null);
  const [showSecret, setShowSecret] = useState(false);
  const [rotating, setRotating] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    setAccess(null);
    try {
      setAccess(await getHostAccess(cls.id));
    } catch (err) {
      setError(liveClassError(err).message);
    }
  }, [cls.id]);

  useEffect(() => { load(); }, [load]);

  function copy(text, label) {
    if (!text) return;
    if (!navigator.clipboard?.writeText) {
      showToast('error', 'Copy failed', 'Clipboard is not available in this browser.');
      return;
    }
    navigator.clipboard.writeText(text)
      .then(() => showToast('success', 'Copied', `${label} copied to clipboard.`))
      .catch(() => showToast('error', 'Copy failed', 'Could not access the clipboard.'));
  }

  async function rotate() {
    const ok = await confirmDialog({
      title: 'Replace Host Link',
      message: 'Create a new host link and start secret? The current link stops working and a host who is already in the room is signed out.',
      confirmLabel: 'Replace Link', confirmIcon: 'ti-reload', danger: true,
    });
    if (!ok) return;
    setRotating(true);
    try {
      setAccess(await rotateHostAccess(cls.id));
      setShowSecret(true);
      showToast('success', 'Host link replaced', 'Share the new link and start secret with the host.');
    } catch (err) {
      showToast('error', 'Could not replace the link', liveClassError(err).message);
    } finally {
      setRotating(false);
    }
  }

  const message = access
    ? `You are hosting "${cls.title}".\nHost room: ${access.host_url}\nStart secret: ${access.start_secret}`
    : '';

  return (
    <div className="crispr-modal-backdrop active" role="presentation" onClick={onClose}>
      <div className="crispr-modal-dialog" style={{ maxWidth: '700px' }} role="dialog" aria-modal="true" aria-label="Host access" onClick={(e) => e.stopPropagation()}>
        <div className="crispr-modal-header">
          <h3><Icon className="ti ti-key" /> Host Access &mdash; {cls.title}</h3>
          <button type="button" className="crispr-modal-close" onClick={onClose}><Icon className="ti ti-close" /></button>
        </div>
        <div className="crispr-modal-body">
          {error ? (
            <ModalState icon="ti-alert-triangle" color="#dc2626" title="Couldn't load the host link">
              {error}
              <div style={{ marginTop: '12px' }}>
                <button type="button" className="btn btn-default" onClick={load}><Icon className="ti ti-reload" /> Retry</button>
              </div>
            </ModalState>
          ) : !access ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div className="table-skeleton medium" style={{ height: '40px', width: '100%' }} />
              <div className="table-skeleton medium" style={{ height: '40px', width: '100%' }} />
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div style={{ fontSize: '13px', color: '#59757b' }}>
                <strong style={{ color: '#1f2937' }}>{cls.host_name}</strong> opens this link in a browser and enters the start secret to start and run the class.
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <label style={fieldLabel} htmlFor="lc-host-url">Host room link</label>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <input id="lc-host-url" readOnly value={access.host_url || ''} style={readOnlyInput} onFocus={(e) => e.target.select()} />
                  <button type="button" style={squareButton} title="Copy link" aria-label="Copy host room link" onClick={() => copy(access.host_url, 'Host link')}><Icon className="ti ti-copy" /></button>
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <label style={fieldLabel} htmlFor="lc-host-secret">Start secret</label>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <input
                    id="lc-host-secret" readOnly
                    value={showSecret ? (access.start_secret || '') : '•'.repeat((access.start_secret || '').length)}
                    style={{ ...readOnlyInput, fontSize: '18px', letterSpacing: '6px', fontWeight: 'bold' }}
                  />
                  <button type="button" style={squareButton} title={showSecret ? 'Hide' : 'Reveal'} aria-label={showSecret ? 'Hide start secret' : 'Reveal start secret'} onClick={() => setShowSecret((v) => !v)}>
                    <Icon className={showSecret ? 'ti ti-eye-off' : 'ti ti-eye'} />
                  </button>
                  <button type="button" style={squareButton} title="Copy secret" aria-label="Copy start secret" onClick={() => copy(access.start_secret, 'Start secret')}><Icon className="ti ti-copy" /></button>
                </div>
              </div>

              <div style={{ fontSize: '11px', color: '#92400e', background: '#fffbeb', border: '1px solid #fde68a', borderRadius: '8px', padding: '10px 12px', display: 'flex', gap: '8px' }}>
                <Icon className="ti ti-shield-lock" style={{ marginTop: '1px' }} />
                <span>Anyone with both the link and the secret can run this class. Send them to the host only, ideally over two different channels.</span>
              </div>
            </div>
          )}
        </div>
        <div className="crispr-modal-footer">
          {access && (
            <>
              <button type="button" className="btn btn-default" disabled={rotating} onClick={rotate}>
                <Icon className="ti ti-reload" /> {rotating ? 'Replacing…' : 'Replace Link'}
              </button>
              <button type="button" className="btn btn-default" onClick={() => copy(message, 'Link and secret')}>
                <Icon className="ti ti-copy" /> Copy Both
              </button>
              <a className="btn btn-default" href={access.host_url} target="_blank" rel="noopener noreferrer">
                <Icon className="ti ti-external-link" /> Open Host Room
              </a>
            </>
          )}
          <button type="button" className="btn btn-success" onClick={onClose}><Icon className="ti ti-check" /> Done</button>
        </div>
      </div>
    </div>
  );
}

const SORTS = {
  name: (a, b) => a.name.localeCompare(b.name),
  first: (a, b) => new Date(a.first_joined_at) - new Date(b.first_joined_at),
  duration: (a, b) => b.duration_seconds - a.duration_seconds,
};

function csvCell(value) {
  const text = String(value ?? '');
  // A leading = + - @ would run as a formula when the file is opened in a spreadsheet.
  const safe = /^[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function AttendanceReportModal({ cls, onClose }) {
  const [report, setReport] = useState(null);
  const [error, setError] = useState(null);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState('name');

  const load = useCallback(async () => {
    setError(null);
    try {
      setReport(await getAttendance(cls.id));
    } catch (err) {
      setError(liveClassError(err).message);
    }
  }, [cls.id]);

  useEffect(() => { load(); }, [load]);

  // A live class keeps changing: refresh while the dialog is open.
  useEffect(() => {
    if (cls.status !== 'live') return undefined;
    const t = window.setInterval(load, 5000);
    return () => window.clearInterval(t);
  }, [cls.status, load]);

  const rows = useMemo(() => {
    const all = Array.isArray(report?.rows) ? report.rows : [];
    const q = query.trim().toLowerCase();
    const matching = q ? all.filter((r) => `${r.name} ${r.batch_name || ''}`.toLowerCase().includes(q)) : all;
    return [...matching].sort(SORTS[sort]);
  }, [report, query, sort]);

  const summary = report?.summary || {};
  const classSeconds = Number(summary.class_duration_seconds) || 0;
  const total = Array.isArray(report?.rows) ? report.rows.length : 0;

  function downloadCsv() {
    const lines = [
      ['Student', 'Batch', 'First in', 'Last out', 'Time in class (min)', 'Times joined'],
      ...rows.map((r) => [
        r.name, r.batch_name || '',
        r.first_joined_at ? csvDateTime(new Date(r.first_joined_at).getTime()) : '',
        r.last_left_at ? csvDateTime(new Date(r.last_left_at).getTime()) : 'Still in class',
        Math.round((r.duration_seconds || 0) / 60), r.join_count,
      ]),
    ];
    const blob = new Blob([`﻿${lines.map((line) => line.map(csvCell).join(',')).join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `attendance-${cls.title.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || cls.id}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const stat = (label, value) => (
    <div style={{ flex: '1 1 120px', background: '#f4f7f8', borderRadius: '8px', padding: '10px 14px' }}>
      <div style={{ fontSize: '11px', fontWeight: 'bold', color: '#59757b', textTransform: 'uppercase' }}>{label}</div>
      <div style={{ fontSize: '20px', fontWeight: 'bold', color: '#1f2937' }}>{value}</div>
    </div>
  );

  return (
    <div className="crispr-modal-backdrop active" role="presentation" onClick={onClose}>
      <div className="crispr-modal-dialog" style={{ maxWidth: '920px' }} role="dialog" aria-modal="true" aria-label="Attendance report" onClick={(e) => e.stopPropagation()}>
        <div className="crispr-modal-header">
          <h3><Icon className="ti ti-user" /> Attendance &mdash; {cls.title}</h3>
          <button type="button" className="crispr-modal-close" onClick={onClose}><Icon className="ti ti-close" /></button>
        </div>
        <div className="crispr-modal-body">
          {error && !report ? (
            <ModalState icon="ti-alert-triangle" color="#dc2626" title="Couldn't load the attendance report">
              {error}
              <div style={{ marginTop: '12px' }}>
                <button type="button" className="btn btn-default" onClick={load}><Icon className="ti ti-reload" /> Retry</button>
              </div>
            </ModalState>
          ) : !report ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {Array.from({ length: 6 }, (_, i) => <div key={i} className="table-skeleton medium" style={{ height: '28px', width: '100%' }} />)}
            </div>
          ) : total === 0 ? (
            <ModalState icon="ti-user" color="#59757b" title={cls.status === 'scheduled' ? 'This class has not started' : 'Nobody joined this class'}>
              {cls.status === 'scheduled'
                ? 'Attendance is recorded from the moment participants join the live room.'
                : 'No participant opened the live room while the class was running.'}
            </ModalState>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              {cls.status === 'live' && (
                <div style={{ fontSize: '12px', color: '#b91c1c', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: '8px', padding: '8px 12px' }}>
                  This class is still live. Times are up to now and refresh every 5 seconds.
                </div>
              )}
              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                {stat('Participants', summary.total_participants ?? total)}
                {stat('Peak together', summary.peak_concurrent ?? '-')}
                {stat('Average time', formatSpan(summary.average_duration_seconds))}
                {stat('Class length', formatSpan(classSeconds))}
              </div>

              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
                <input
                  type="search" className="ear-filter-input" style={{ flex: '1 1 220px' }}
                  placeholder="Search by student or batch" aria-label="Search attendance"
                  value={query} onChange={(e) => setQuery(e.target.value)}
                />
                <Select className="ear-filter-input" style={{ flex: '0 0 190px' }} value={sort} onChange={(e) => setSort(e.target.value)}>
                  <option value="name">Sort: Name</option>
                  <option value="first">Sort: First in</option>
                  <option value="duration">Sort: Longest time</option>
                </Select>
              </div>

              <div className="students-table-container" style={{ border: '1px solid var(--line)', maxHeight: '46vh', overflowY: 'auto' }}>
                <table className="students-table">
                  <thead>
                    <tr>
                      <th>Student</th>
                      <th>Batch</th>
                      <th>First In</th>
                      <th>Last Out</th>
                      <th>Time In Class</th>
                      <th style={{ textAlign: 'right' }}>Joined</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.length === 0 ? (
                      <tr><td colSpan={6} className="ear-td-muted" style={{ textAlign: 'center', padding: '24px' }}>No student matches &ldquo;{query}&rdquo;.</td></tr>
                    ) : rows.map((r) => {
                      const share = classSeconds ? Math.min(100, Math.round((r.duration_seconds / classSeconds) * 100)) : null;
                      return (
                        <tr key={r.student_id}>
                          <td><strong>{r.name}</strong></td>
                          <td className="ear-td-muted">{r.batch_name || '-'}</td>
                          <td className="ear-td-datetime">{formatTime(r.first_joined_at)}</td>
                          <td className="ear-td-datetime">
                            {r.last_left_at ? formatTime(r.last_left_at) : <span className="status-pill status-danger">In class</span>}
                          </td>
                          <td>
                            <strong>{formatSpan(r.duration_seconds)}</strong>
                            {share !== null && <span className="ear-td-muted"> &middot; {share}%</span>}
                          </td>
                          <td style={{ textAlign: 'right' }} title="Number of times this student entered the room">{r.join_count}&times;</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
        <div className="crispr-modal-footer">
          {total > 0 && (
            <button type="button" className="btn btn-default" onClick={downloadCsv}>
              <Icon className="ti ti-download" /> Download CSV
            </button>
          )}
          <button type="button" className="btn btn-success" onClick={onClose}><Icon className="ti ti-check" /> Done</button>
        </div>
      </div>
    </div>
  );
}

const MEET_URL = /^https:\/\/meet\.google\.com\/[a-z0-9][a-z0-9-]{2,}(\?\S*)?$/i;

// The Google Meet link of a live classroom session: paste one, or have a
// meeting created when Google Meet is connected on the server. A class with
// no link stays "Created"; setting one makes it "Scheduled".
export function MeetLinkModal({ cls, onClose, onSaved, showToast }) {
  const current = cls.meet?.meet_url || '';
  const [url, setUrl] = useState(current);
  const [busy, setBusy] = useState(null); // 'save' | 'create'
  const [error, setError] = useState(null);

  async function run(kind) {
    const value = url.trim();
    if (kind === 'save' && !MEET_URL.test(value)) {
      setError('Enter a Google Meet link, like https://meet.google.com/abc-defg-hij.');
      return;
    }
    if (kind === 'create' && current) {
      const ok = await confirmDialog({
        title: 'Create A New Meeting',
        message: 'Create a new Google Meet for this class? The current link is replaced, so anyone who already has it will be in the wrong meeting.',
        confirmLabel: 'Create New', confirmIcon: 'ti-reload', danger: true,
      });
      if (!ok) return;
    }
    setBusy(kind);
    setError(null);
    try {
      const updated = await provisionMeet(cls.id, kind === 'save' ? { meetUrl: value } : { force: true });
      onSaved(updated);
      setUrl(updated.meet?.meet_url || '');
      showToast('success', 'Google Meet link saved', updated.status === 'scheduled' ? `"${cls.title}" is now scheduled.` : 'The class uses the new link.');
      if (kind === 'save') onClose();
    } catch (err) {
      const e = liveClassError(err);
      setError(e.code === 'meet_not_connected'
        ? 'Google Meet is not connected on the server, so a meeting cannot be created automatically. Create one at meet.google.com and paste its link here.'
        : liveClassErrorText(e));
    } finally {
      setBusy(null);
    }
  }

  function copy() {
    if (!navigator.clipboard?.writeText) return showToast('error', 'Copy failed', 'Clipboard is not available in this browser.');
    return navigator.clipboard.writeText(current)
      .then(() => showToast('success', 'Copied', 'Google Meet link copied to clipboard.'))
      .catch(() => showToast('error', 'Copy failed', 'Could not access the clipboard.'));
  }

  return (
    <div className="crispr-modal-backdrop active" role="presentation" onClick={() => { if (!busy) onClose(); }}>
      <div className="crispr-modal-dialog" style={{ maxWidth: '620px' }} role="dialog" aria-modal="true" aria-label="Google Meet link" onClick={(e) => e.stopPropagation()}>
        <div className="crispr-modal-header">
          <h3><Icon className="ti ti-video-clapper" /> Google Meet &mdash; {cls.title}</h3>
          <button type="button" className="crispr-modal-close" disabled={!!busy} onClick={onClose}><Icon className="ti ti-close" /></button>
        </div>
        <form onSubmit={(e) => { e.preventDefault(); run('save'); }} style={{ display: 'contents' }}>
          <div className="crispr-modal-body">
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              {!current && (
                <div style={{ fontSize: '12px', color: '#92400e', background: '#fffbeb', border: '1px solid #fde68a', borderRadius: '8px', padding: '10px 12px' }}>
                  This class has no Google Meet link yet, so it is not scheduled and students cannot see it. Add the link to schedule it.
                </div>
              )}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <label style={fieldLabel} htmlFor="lc-meet-url">Google Meet link</label>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <input
                    id="lc-meet-url" type="url" style={readOnlyInput} value={url} autoFocus
                    placeholder="https://meet.google.com/abc-defg-hij"
                    onChange={(e) => { setUrl(e.target.value); setError(null); }}
                  />
                  {current && (
                    <button type="button" style={squareButton} title="Copy link" aria-label="Copy Google Meet link" onClick={copy}><Icon className="ti ti-copy" /></button>
                  )}
                </div>
                {error && <div role="alert" style={{ fontSize: '12px', color: '#b91c1c' }}>{error}</div>}
              </div>
              <div style={{ fontSize: '12px', color: '#59757b' }}>
                Google Meet takes up to {cls.meet?.max_participants || 150} people. The host and admitted participants open this link from the live room; it is never shown to anyone else.
              </div>
            </div>
          </div>
          <div className="crispr-modal-footer">
            <button type="button" className="btn btn-default" disabled={!!busy} onClick={() => run('create')}>
              <Icon className="ti ti-bolt" /> {busy === 'create' ? 'Creating…' : (current ? 'Create New Meeting' : 'Create Automatically')}
            </button>
            {current && (
              <a className="btn btn-default" href={current} target="_blank" rel="noopener noreferrer">
                <Icon className="ti ti-external-link" /> Open Meet
              </a>
            )}
            <button type="submit" className="btn btn-success" disabled={!!busy || url.trim() === current}>
              <Icon className="ti ti-check" /> {busy === 'save' ? 'Saving…' : 'Save Link'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// Who is asking to join a live class that lets people in one by one. The host
// sees the same list in the host room; either of them can let someone in.
export function WaitingRoomModal({ cls, onClose, showToast }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [acting, setActing] = useState(null); // participant id, or 'all'

  const load = useCallback(async () => {
    try {
      setData(await getJoinRequests(cls.id));
      setError(null);
    } catch (err) {
      setError(liveClassError(err).message);
    }
  }, [cls.id]);

  useEffect(() => {
    load();
    const t = window.setInterval(load, 3000);
    return () => window.clearInterval(t);
  }, [load]);

  async function act(key, call, done) {
    setActing(key);
    try {
      const result = await call();
      done(result);
      await load();
    } catch (err) {
      showToast('error', 'Could not update the request', liveClassError(err).message);
      load();
    } finally {
      setActing(null);
    }
  }

  const waiting = Array.isArray(data?.waiting) ? data.waiting : [];

  return (
    <div className="crispr-modal-backdrop active" role="presentation" onClick={onClose}>
      <div className="crispr-modal-dialog" style={{ maxWidth: '640px' }} role="dialog" aria-modal="true" aria-label="Waiting room" onClick={(e) => e.stopPropagation()}>
        <div className="crispr-modal-header">
          <h3><Icon className="ti ti-user" /> Waiting Room &mdash; {cls.title}</h3>
          <button type="button" className="crispr-modal-close" onClick={onClose}><Icon className="ti ti-close" /></button>
        </div>
        <div className="crispr-modal-body">
          {error && !data ? (
            <ModalState icon="ti-alert-triangle" color="#dc2626" title="Couldn't load the waiting room">
              {error}
              <div style={{ marginTop: '12px' }}>
                <button type="button" className="btn btn-default" onClick={load}><Icon className="ti ti-reload" /> Retry</button>
              </div>
            </ModalState>
          ) : !data ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {Array.from({ length: 4 }, (_, i) => <div key={i} className="table-skeleton medium" style={{ height: '28px', width: '100%' }} />)}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ fontSize: '13px', color: '#59757b' }} aria-live="polite">
                <strong style={{ color: '#1f2937' }}>{data.online}</strong> in the class now &middot; <strong style={{ color: '#1f2937' }}>{waiting.length}</strong> waiting. This list refreshes on its own.
              </div>
              {waiting.length === 0 ? (
                <ModalState icon="ti-user" color="#59757b" title="Nobody is waiting">
                  Participants who ask to join appear here. You or the host can let them in.
                </ModalState>
              ) : (
                <div className="students-table-container" style={{ border: '1px solid var(--line)', maxHeight: '50vh', overflowY: 'auto' }}>
                  <table className="students-table">
                    <thead>
                      <tr><th>Student</th><th>Batch</th><th>Asked At</th><th style={{ width: 170 }}></th></tr>
                    </thead>
                    <tbody>
                      {waiting.map((p) => (
                        <tr key={p.id}>
                          <td><strong>{p.name}</strong></td>
                          <td className="ear-td-muted">{p.batch_name || '-'}</td>
                          <td className="ear-td-datetime">{formatTime(p.requested_at)}</td>
                          <td>
                            <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end' }}>
                              <button
                                type="button" className="btn btn-success" disabled={!!acting}
                                onClick={() => act(p.id, () => decideJoinRequest(cls.id, p.id, true), () => showToast('success', 'Admitted', `${p.name} was let in.`))}
                              >
                                <Icon className="ti ti-check" /> Admit
                              </button>
                              <button
                                type="button" className="btn btn-default" disabled={!!acting}
                                onClick={() => act(p.id, () => decideJoinRequest(cls.id, p.id, false), () => showToast('success', 'Denied', `${p.name} was not let in.`))}
                              >
                                <Icon className="ti ti-close" /> Deny
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
        <div className="crispr-modal-footer">
          {waiting.length > 1 && (
            <button
              type="button" className="btn btn-default" disabled={!!acting}
              onClick={() => act('all', () => admitAllJoinRequests(cls.id), (r) => showToast('success', 'Admitted', `${r?.admitted ?? waiting.length} participants were let in.`))}
            >
              <Icon className="ti ti-check" /> Admit All ({waiting.length})
            </button>
          )}
          <button type="button" className="btn btn-success" onClick={onClose}><Icon className="ti ti-check" /> Done</button>
        </div>
      </div>
    </div>
  );
}
