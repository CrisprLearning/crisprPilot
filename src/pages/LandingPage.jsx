import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import ToastRegion from '../components/ToastRegion';
import { apiErrorMessage, handleUnauthorized } from '../lib/api';
import { changePassword } from '../lib/userProfileApi';
import { listAttendanceRecords, listDailyAttendance } from '../lib/attendanceApi';
import { batchesApi } from '../lib/batchesApi';
import { getCandidateCounts } from '../lib/enrollmentApi';
import { getLeadStats } from '../lib/leadsApi';
import { listLiveClasses } from '../lib/liveClassApi';
import { fetchSchedules } from '../lib/schedulesApi';
import { listThreads } from '../lib/supportApi';
import { listSurveys, SURVEY_STATUS } from '../lib/surveysApi';
import { allScreens, NAV_GROUPS } from '../lib/legacyScreens';
import { canAccess } from '../lib/roles';
import { PERMS, hasAny, hasView } from '../lib/permissions';
import { useUser } from '../lib/userStore';
import Icon from '../components/Icon';
import './LandingPage.css';
import Select from '../components/Select';

function getGreeting(date) {
  const h = date.getHours();
  if (h < 12) return 'Good Morning';
  if (h < 17) return 'Good Afternoon';
  if (h < 21) return 'Good Evening';
  return 'Good Night';
}

export default function LandingPage() {
  const navigate = useNavigate();
  const { user, prefs, togglePin, updateUser } = useUser() || {};

  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);

  const role = user?.role || 'super_admin';
  const pinnedPaths = prefs?.pinnedPaths || [];

  const displayName = user?.name || 'User';
  const displayRole = (() => {
    const list = Array.isArray(user?.roles) ? user.roles : [];
    if (list.length > 0) {
      return list
        .map((r) =>
          String(r)
            .toLowerCase()
            .split('_')
            .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ''))
            .join(' ')
        )
        .join(', ');
    }
    return user?.roleLabel || '';
  })();

  // ── What this user may see ─────────────────────────────────────────
  // Nothing on Home is shown, and no request is sent, until the permissions
  // have arrived (/auth/me). `permsKey` keeps the checks stable when the same
  // permissions arrive again in a new array.
  const permsKey = Array.isArray(user?.permissions) ? user.permissions.join(',') : '';
  const perms = useMemo(() => (permsKey ? permsKey.split(',') : []), [permsKey]);
  const holds = useCallback((...keys) => perms.length > 0 && hasAny(perms, keys), [perms]);
  // A page the sidebar would list for this user.
  const can = useCallback((path) => {
    const screen = allScreens.find((s) => s.path === path);
    if (!screen || !screen.protected || !canAccess(role, path) || perms.length === 0) return false;
    return !screen.viewPermission || hasView(perms, screen.viewPermission);
  }, [role, perms]);

  const pinnedScreens = useMemo(() => {
    return pinnedPaths
      .map((path) => allScreens.find((s) => s.path === path))
      .filter(Boolean)
      .filter((s) => can(s.path));
  }, [pinnedPaths, can]);

  // A class teacher: reads her own batches (batches.own.view) and not the
  // institute-wide attendance. Her Home shows her class in place of the
  // institute-wide numbers.
  const ownClassOnly = holds(PERMS.BATCHES_OWN_VIEW) && !holds(PERMS.ATTENDANCE_VIEW);
  const classLinks = useMemo(() => (ownClassOnly
    ? CLASS_LINK_PATHS.map((path) => allScreens.find((s) => s.path === path)).filter((s) => s && can(s.path))
    : []), [ownClassOnly, can]);

  // ── Live numbers ───────────────────────────────────────────────────
  // Every figure on Home comes from the same APIs the pages themselves use,
  // and is asked for only with the permission that API needs. Each source
  // loads on its own, so one failing endpoint only blanks its row.

  // The last 7 days, oldest first, ending today.
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - (6 - i));
    return d;
  }), []);

  const [stats, setStats] = useState({});
  useEffect(() => {
    let cancelled = false;
    setStats({});
    const load = (key, allowed, fn) => {
      if (!allowed) return;
      setStats((cur) => ({ ...cur, [key]: { status: 'loading' } }));
      fn()
        .then((value) => { if (!cancelled) setStats((cur) => ({ ...cur, [key]: { status: 'ok', ...value } })); })
        .catch(() => { if (!cancelled) setStats((cur) => ({ ...cur, [key]: { status: 'error' } })); });
    };

    load('schedules', holds(PERMS.BATCHES_VIEW), async () => {
      const { items } = await fetchSchedules({ from: toIsoDate(days[0]), to: toIsoDate(days[6]) });
      const perDay = days.map((d) => {
        const onDay = items.filter((s) => String(s.date).slice(0, 10) === toIsoDate(d));
        return {
          schedules: onDay.length,
          events: onDay.reduce((n, s) => n + (Array.isArray(s.events) ? s.events.length : 0), 0),
        };
      });
      return { perDay };
    });

    load('attendance', holds(PERMS.ATTENDANCE_VIEW), async () => {
      const perDay = await Promise.all(days.map(async (d) => {
        const resp = await listAttendanceRecords({ year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate(), size: 1 });
        return Number(resp?.pagination?.total ?? 0);
      }));
      return { perDay };
    });

    load('live', holds(PERMS.LIVE_CLASS_VIEW), async () => {
      const [live, scheduled] = await Promise.all([
        listLiveClasses({ status: 'live', per_page: 1 }),
        listLiveClasses({ status: 'scheduled', per_page: 1 }),
      ]);
      return { live: Number(live?.meta?.total ?? 0), scheduled: Number(scheduled?.meta?.total ?? 0) };
    });

    load('leads', holds(PERMS.LEADS_VIEW), async () => {
      const s = await getLeadStats();
      return { received: Number(s?.received ?? 0), inProgress: Number(s?.inProgress ?? 0) };
    });

    load('support', holds(PERMS.SUPPORT_VIEW), async () => {
      const { meta } = await listThreads({ pendingOnly: true, size: 1 });
      return { pending: Number(meta?.total ?? 0) };
    });

    load('surveys', holds(PERMS.SURVEYS_VIEW), async () => {
      const resp = await listSurveys({ status: SURVEY_STATUS.ACTIVE, size: 100 });
      const rows = resp?.data || resp?.surveys || (Array.isArray(resp) ? resp : []);
      return { active: rows.length };
    });

    // Her class, from the calls a class teacher is allowed: the day-by-day
    // Present / Absent rows of her batches, the batches, and her students.
    load('classAttendance', ownClassOnly, async () => {
      const resp = await listDailyAttendance({ dateFrom: toIsoDate(days[0]), dateTo: toIsoDate(days[6]), exportAll: true });
      const rows = Array.isArray(resp?.data) ? resp.data : [];
      const perDay = days.map((d) => {
        const onDay = rows.filter((r) => String(r.date).slice(0, 10) === toIsoDate(d));
        return { present: onDay.filter((r) => r.status === 'present').length, absent: onDay.filter((r) => r.status === 'absent').length };
      });
      return { perDay };
    });

    load('classBatches', ownClassOnly, async () => {
      const { rows, total } = await batchesApi.listBatches({ size: 50 });
      return { total, names: rows.map((b) => b.batchName).filter(Boolean) };
    });

    load('classStudents', ownClassOnly && holds(PERMS.STUDENTS_VIEW), async () => {
      const counts = await getCandidateCounts();
      return { total: Number(counts.total ?? 0) };
    });

    return () => { cancelled = true; };
  }, [holds, ownClassOnly, days]);

  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const { schedules, attendance, live, leads, support, surveys, classAttendance, classBatches, classStudents } = stats;
  const classToday = classAttendance?.perDay?.[6];

  const chartMetrics = [
    schedules && { key: 'events', label: 'Scheduled events', unit: 'events', path: '/schedule-list', status: schedules.status, values: schedules.perDay?.map((d) => d.events) },
    attendance && { key: 'attendance', label: 'Attendance check-ins', unit: 'check-ins', path: '/offline-attendance', status: attendance.status, values: attendance.perDay },
    classAttendance && { key: 'classAbsent', label: 'Absentees in my class', unit: 'absent', path: '/offline-attendance', status: classAttendance.status, values: classAttendance.perDay?.map((d) => d.absent) },
    classAttendance && { key: 'classPresent', label: 'Present in my class', unit: 'present', path: '/offline-attendance', status: classAttendance.status, values: classAttendance.perDay?.map((d) => d.present) },
  ].filter(Boolean);

  const todayRows = [
    live && { path: '/live-class-scheduler', label: 'Live Classes', icon: 'fa fa-video-camera', tone: 'sky', status: live.status, text: `${live.live} live now · ${live.scheduled} scheduled` },
    schedules && { path: '/schedule-list', label: 'Schedules', icon: 'fa fa-calendar', tone: 'violet', status: schedules.status, text: schedules.perDay ? `${plural(schedules.perDay[6].schedules, 'schedule')} · ${plural(schedules.perDay[6].events, 'event')} today` : '' },
    attendance && { path: '/offline-attendance', label: 'Attendance', icon: 'fa fa-check-square-o', tone: 'peach', status: attendance.status, text: attendance.perDay ? `${plural(attendance.perDay[6], 'check-in')} today` : '' },
    classAttendance && { path: '/offline-attendance', label: 'My Class Attendance', icon: 'fa fa-check-square-o', tone: 'peach', status: classAttendance.status, text: classToday ? (classToday.present + classToday.absent > 0 ? `${classToday.present} present · ${classToday.absent} absent today` : 'No attendance recorded today') : '' },
    classBatches && { path: '/batch', label: 'My Batches', icon: 'fa fa-users', tone: 'sky', status: classBatches.status, text: classBatches.status === 'ok' ? (classBatches.total > 0 ? `${classBatches.total} ${classBatches.total === 1 ? 'batch' : 'batches'} · ${classBatches.names.slice(0, 2).join(', ')}${classBatches.total > 2 ? '…' : ''}` : 'You are not a class teacher of any batch yet') : '' },
    classStudents && { path: '/candidate-profile', label: 'My Students', icon: 'fa fa-graduation-cap', tone: 'mint', status: classStudents.status, text: classStudents.status === 'ok' ? `${plural(classStudents.total, 'student')} in your class and mentoring` : '' },
  ].filter((row) => row && can(row.path));

  const attentionRows = [
    leads && { path: '/leads-management', label: 'Leads', icon: 'fa fa-user-plus', tone: 'mint', status: leads.status, text: `${leads.inProgress} in progress`, pill: `${leads.received} new`, pillTone: leads.received > 0 ? 'warn' : 'neutral' },
    support && { path: '/support', label: 'Support Tickets', icon: 'fa fa-life-ring', tone: 'peach', status: support.status, text: 'threads awaiting a reply', pill: `${support.pending} pending`, pillTone: support.pending > 0 ? 'bad' : 'neutral' },
    surveys && { path: '/survey-dashboard', label: 'Surveys', icon: 'fa fa-list-alt', tone: 'violet', status: surveys.status, text: 'collecting responses', pill: `${surveys.active} active`, pillTone: surveys.active > 0 ? 'good' : 'neutral' },
  ].filter(Boolean);

  const rowText = (row) => (row.status === 'loading' ? 'Loading…' : row.status === 'error' ? 'Could not load' : row.text);

  const canOpenCalendar = can('/schedules');
  const openDay = (date) => navigate(`/schedules?date=${toIsoDate(date)}`);

  // ── Toasts ──────────────────────────────────────────────────────────
  const [toasts, setToasts] = useState([]);
  const toastIdRef = useRef(0);
  const showToast = useCallback((type, title, message) => {
    const id = toastIdRef.current + 1;
    toastIdRef.current = id;
    setToasts((cur) => [...cur, { id, type, title, message }]);
    window.setTimeout(() => setToasts((cur) => cur.filter((t) => t.id !== id)), 4500);
  }, []);

  // ── Topbar profile popdown ─────────────────────────────────────────
  const [profilePopdownOpen, setProfilePopdownOpen] = useState(false);
  const profilePopdownRef = useRef(null);
  useEffect(() => {
    if (!profilePopdownOpen) return undefined;
    function onDocClick(e) {
      if (profilePopdownRef.current && !profilePopdownRef.current.contains(e.target)) {
        setProfilePopdownOpen(false);
      }
    }
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [profilePopdownOpen]);

  // ── Edit Profile modal ─────────────────────────────────────────────
  const [editOpen, setEditOpen] = useState(false);
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editSaving, setEditSaving] = useState(false);

  function openEdit() {
    setEditName(user?.name || '');
    setEditEmail(user?.email || '');
    setEditPhone(user?.phone || '');
    setEditOpen(true);
  }

  async function saveProfile() {
    if (!editName.trim()) {
      showToast('error', 'Validation', 'Name is required.');
      return;
    }
    setEditSaving(true);
    try {
      const res = await updateUser({
        name: editName.trim(),
        email: editEmail.trim(),
        phone: editPhone.trim(),
      });
      if (res?.ok === false) throw res.error || new Error('Update failed');
      showToast('success', 'Profile Updated', 'Your details have been saved.');
      setEditOpen(false);
    } catch (error) {
      showToast('error', 'Save failed', apiErrorMessage(error, 'Could not save profile.'));
    } finally {
      setEditSaving(false);
    }
  }

  // ── Change Password modal ──────────────────────────────────────────
  const [pwOpen, setPwOpen] = useState(false);
  const [pwCurrent, setPwCurrent] = useState('');
  const [pwNew, setPwNew] = useState('');
  const [pwConfirm, setPwConfirm] = useState('');
  const [pwSaving, setPwSaving] = useState(false);

  function openChangePassword() {
    setPwCurrent(''); setPwNew(''); setPwConfirm('');
    setPwOpen(true);
  }

  async function submitChangePassword() {
    if (!pwCurrent || !pwNew || !pwConfirm) {
      showToast('error', 'Validation', 'All password fields are required.');
      return;
    }
    if (pwNew.length < 8) {
      showToast('error', 'Validation', 'New password must be at least 8 characters.');
      return;
    }
    if (pwNew !== pwConfirm) {
      showToast('error', 'Validation', 'New password and confirmation do not match.');
      return;
    }
    setPwSaving(true);
    try {
      await changePassword({
        currentPassword: pwCurrent,
        newPassword: pwNew,
      });
      // A password change signs every session out, this one included.
      showToast('success', 'Password Changed', 'Please sign in again with your new password.');
      setPwOpen(false);
      setTimeout(handleUnauthorized, 1500);
    } catch (error) {
      showToast('error', 'Change failed', apiErrorMessage(error, 'Could not change password.'));
    } finally {
      setPwSaving(false);
    }
  }

  return (
    <section className="home-page">
      <ToastRegion toasts={toasts} onDismiss={(id) => setToasts((cur) => cur.filter((t) => t.id !== id))} />

      {/* ── Greeting row ── */}
      <header className="home-top">
        <div className="home-top-text">
          <h1>{getGreeting(now)}, {displayName.split(' ')[0]} <span aria-hidden="true">👋</span></h1>
          <p>Here's what's happening across your workspace today.</p>
        </div>
        <div className="home-top-actions">
          <button
            type="button"
            className="home-search"
            onClick={() => window.dispatchEvent(new CustomEvent('spotlight:open'))}
          >
            <Icon className="ti ti-search" />
            <span>Search pages and people</span>
          </button>
          <div className="home-avatar-wrap" ref={profilePopdownRef}>
            <button
              type="button"
              className="home-avatar"
              title="View profile"
              aria-haspopup="true"
              aria-expanded={profilePopdownOpen}
              onClick={() => setProfilePopdownOpen((o) => !o)}
            >
              {user?.initials || 'U'}
            </button>

            {profilePopdownOpen && (
              <div className="home-popdown">
                <div className="home-popdown-avatar">{user?.initials || 'U'}</div>
                <div className="home-popdown-identity">
                  <div className="home-popdown-name">{displayName}</div>
                  {displayRole && <div className="home-popdown-role">{displayRole}</div>}
                </div>
                <div className="home-popdown-rows">
                  <ProfileRow icon="ti-email" label="Email" value={user?.email} />
                  <ProfileRow icon="ti-mobile" label="Phone" value={user?.phone} />
                </div>
                <div className="home-popdown-actions">
                  <button type="button" className="home-popdown-btn" onClick={() => { setProfilePopdownOpen(false); openEdit(); }}>
                    <Icon className="ti ti-pencil" /> Edit Profile
                  </button>
                  <button type="button" className="home-popdown-btn" onClick={() => { setProfilePopdownOpen(false); openChangePassword(); }}>
                    <Icon className="ti ti-lock" /> Change Password
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      <div className="home-grid">
        <div className="home-main">
          {/* ── Pinned pages ── */}
          <div className="home-section">
            <div className="home-section-head">
              <h2>Pinned Pages</h2>
              {pinnedScreens.length > 0 && (
                <span className="home-section-hint">{pinnedScreens.length} shortcut{pinnedScreens.length === 1 ? '' : 's'}</span>
              )}
            </div>
            {pinnedScreens.length > 0 ? (
              <div className="home-pins">
                {pinnedScreens.map((s, i) => (
                  <PinCard
                    key={s.path}
                    screen={s}
                    tone={PIN_TONES[i % PIN_TONES.length]}
                    onOpen={() => navigate(s.path)}
                    onUnpin={() => togglePin?.(s.path)}
                  />
                ))}
              </div>
            ) : (
              <div className="home-empty">
                <Icon className="fa fa-thumb-tack" />
                <span>Pin a page from the sidebar to keep it here as a shortcut.</span>
              </div>
            )}
          </div>

          {/* ── A class teacher's own pages ── */}
          {classLinks.length > 0 && (
            <div className="home-section">
              <div className="home-section-head">
                <h2>My Class</h2>
              </div>
              <div className="home-pins">
                {classLinks.map((s, i) => (
                  <PinCard key={s.path} screen={s} tone={PIN_TONES[i % PIN_TONES.length]} onOpen={() => navigate(s.path)} />
                ))}
              </div>
            </div>
          )}

          {/* ── Weekly chart + today list ── */}
          {(chartMetrics.length > 0 || todayRows.length > 0) && (
            <div className="home-duo">
              {chartMetrics.length > 0 && (
                <ActivityCard metrics={chartMetrics} days={days} onOpen={(path) => navigate(path)} />
              )}
              {todayRows.length > 0 && (
                <div className="home-card">
                  <div className="home-card-head">
                    <h2>Today</h2>
                  </div>
                  <div className="home-list">
                    {todayRows.map((it) => (
                      <button key={it.path} type="button" className="home-list-row" onClick={() => navigate(it.path)}>
                        <span className={`home-icon tone-${it.tone}`}><Icon className={it.icon} /></span>
                        <span className="home-list-text">
                          <strong>{it.label}</strong>
                          <small>{rowText(it)}</small>
                        </span>
                        <span className="home-chevron"><Icon className="fa fa-angle-right" /></span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <aside className="home-side">
          {/* ── Date card ── */}
          <div className="home-hero">
            <div className="home-hero-day">{now.toLocaleDateString('en-IN', { weekday: 'long' })}</div>
            <div className="home-hero-time">
              {((now.getHours() % 12) || 12)}:{String(now.getMinutes()).padStart(2, '0')}
              <span>{now.getHours() < 12 ? 'am' : 'pm'}</span>
            </div>
            <div className="home-hero-date">
              {now.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}
              {displayRole && <span className="home-hero-role">{displayRole}</span>}
            </div>
            {canOpenCalendar && (
              <button type="button" className="home-hero-btn" onClick={() => openDay(now)}>
                Today's schedule
              </button>
            )}
          </div>

          <MiniCalendar today={now} onPick={canOpenCalendar ? openDay : null} />

          {attentionRows.length > 0 && (
            <div className="home-section">
              <div className="home-section-head">
                <h2>Needs Attention</h2>
              </div>
              <div className="home-rows">
                {attentionRows.map((it) => (
                  <button key={it.path} type="button" className="home-row" onClick={() => navigate(it.path)}>
                    <span className={`home-icon tone-${it.tone}`}><Icon className={it.icon} /></span>
                    <span className="home-row-text">
                      <strong>{it.label}</strong>
                      <small>{rowText(it)}</small>
                    </span>
                    {it.status === 'ok' && <span className={`home-pill is-${it.pillTone}`}>{it.pill}</span>}
                  </button>
                ))}
              </div>
            </div>
          )}
        </aside>
      </div>

      {/* ── Edit Profile Modal ── */}
      {editOpen && (
        <div className="crispr-modal-backdrop active" onClick={() => !editSaving && setEditOpen(false)}>
          <div className="crispr-modal-dialog" style={{ maxWidth: 480 }} onClick={(e) => e.stopPropagation()}>
            <div className="crispr-modal-header" style={{ background: 'linear-gradient(135deg, #006073 0%, #005a6b 100%)' }}>
              <h3><Icon className="ti ti-pencil" /> Edit Profile</h3>
              <button className="crispr-modal-close" onClick={() => !editSaving && setEditOpen(false)}>
                <Icon className="ti ti-close" />
              </button>
            </div>
            <div className="crispr-modal-body">
              <div className="batch-form-grid">
                <label className="full-span">
                  <span>Name *</span>
                  <input type="text" className="search-input" value={editName} onChange={(e) => setEditName(e.target.value)} />
                </label>
                <label className="full-span">
                  <span>Email</span>
                  <input type="email" className="search-input" value={editEmail} onChange={(e) => setEditEmail(e.target.value)} />
                </label>
                <label className="full-span">
                  <span>Phone</span>
                  <input type="text" className="search-input" value={editPhone} onChange={(e) => setEditPhone(e.target.value)} />
                </label>
              </div>
            </div>
            <div className="crispr-modal-footer">
              <button type="button" className="btn btn-default" disabled={editSaving} onClick={() => setEditOpen(false)}>Cancel</button>
              <button type="button" className="btn btn-primary" disabled={editSaving} onClick={saveProfile}>
                {editSaving ? (<><Icon className="ti ti-reload" /> Saving...</>) : (<><Icon className="ti ti-check" /> Save Changes</>)}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Change Password Modal ── */}
      {pwOpen && (
        <div className="crispr-modal-backdrop active" onClick={() => !pwSaving && setPwOpen(false)}>
          <div className="crispr-modal-dialog" style={{ maxWidth: 480 }} onClick={(e) => e.stopPropagation()}>
            <div className="crispr-modal-header" style={{ background: 'linear-gradient(135deg, #006073 0%, #005a6b 100%)' }}>
              <h3><Icon className="ti ti-lock" /> Change Password</h3>
              <button className="crispr-modal-close" onClick={() => !pwSaving && setPwOpen(false)}>
                <Icon className="ti ti-close" />
              </button>
            </div>
            <div className="crispr-modal-body">
              <div className="batch-form-grid">
                <label className="full-span">
                  <span>Current Password *</span>
                  <input type="password" className="search-input" value={pwCurrent} onChange={(e) => setPwCurrent(e.target.value)} autoComplete="current-password" />
                </label>
                <label className="full-span">
                  <span>New Password *</span>
                  <input type="password" className="search-input" value={pwNew} onChange={(e) => setPwNew(e.target.value)} autoComplete="new-password" />
                </label>
                <label className="full-span">
                  <span>Confirm New Password *</span>
                  <input type="password" className="search-input" value={pwConfirm} onChange={(e) => setPwConfirm(e.target.value)} autoComplete="new-password" />
                </label>
              </div>
            </div>
            <div className="crispr-modal-footer">
              <button type="button" className="btn btn-default" disabled={pwSaving} onClick={() => setPwOpen(false)}>Cancel</button>
              <button type="button" className="btn btn-primary" disabled={pwSaving} onClick={submitChangePassword}>
                {pwSaving ? (<><Icon className="ti ti-reload" /> Updating...</>) : (<><Icon className="ti ti-check" /> Update Password</>)}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

const PIN_TONES = ['peach', 'amber', 'violet', 'mint', 'sky'];

// The pages a class teacher works in, in the order shown under "My Class".
// Each appears only when the sidebar would list it for her.
const CLASS_LINK_PATHS = ['/candidate-profile', '/offline-attendance', '/batch', '/batch-performance', '/leave-tracker', '/hostel-fee'];

function toIsoDate(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Round an axis up to a tidy maximum with four even steps.
function niceScale(max) {
  const raw = Math.max(max, 1) / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const n = raw / mag;
  const step = Math.max((n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * mag, 1);
  const top = Math.ceil(max / step) * step || step;
  const ticks = [];
  for (let v = top; v >= 0; v -= step) ticks.push(v);
  return { top, ticks };
}

// Seven-day bar chart for one metric, chosen from the dropdown. Single series,
// so the card title and dropdown name it and there is no legend. The active
// bar (hovered, focused, or today by default) carries the value label.
function ActivityCard({ metrics, days, onOpen }) {
  const [key, setKey] = useState(metrics[0].key);
  const [hover, setHover] = useState(null);
  const metric = metrics.find((m) => m.key === key) || metrics[0];
  const ready = metric.status === 'ok' && Array.isArray(metric.values);
  const values = ready ? metric.values : days.map(() => 0);
  const last = values.length - 1;
  const active = hover ?? last;
  const { top, ticks } = niceScale(Math.max(...values));
  const diff = ready ? values[last] - values[last - 1] : 0;

  return (
    <div className="home-card home-activity">
      <div className="home-card-head">
        <h2>Last 7 Days</h2>
        <Select aria-label="Metric" value={metric.key} onChange={(e) => { setKey(e.target.value); setHover(null); }}>
          {metrics.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}
        </Select>
      </div>
      <div className="home-activity-delta">
        {ready ? (
          <>
            <span className="home-activity-arrow">
              <Icon className={`fa ${diff > 0 ? 'fa-arrow-up' : diff < 0 ? 'fa-arrow-down' : 'fa-minus'}`} />
            </span>
            <b>{diff === 0 ? 'No change' : `${diff > 0 ? '+' : '−'}${Math.abs(diff)}`}</b>
            <span>{metric.unit} vs yesterday</span>
          </>
        ) : (
          <span>{metric.status === 'error' ? `Could not load ${metric.label.toLowerCase()}.` : 'Loading…'}</span>
        )}
      </div>

      <div className={`home-chart${ready ? '' : ' is-empty'}`} onMouseLeave={() => setHover(null)}>
        <div className="home-chart-ticks" aria-hidden="true">
          {ticks.map((t) => <span key={t}>{ready ? t : ''}</span>)}
        </div>
        <div className="home-chart-plot">
          <div className="home-chart-grid" aria-hidden="true">
            {ticks.map((t) => <i key={t} />)}
          </div>
          {ready && values.map((v, i) => (
            <button
              key={i}
              type="button"
              className={`home-bar${i === active ? ' is-active' : ''}`}
              aria-label={`${days[i].toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short' })}: ${v} ${metric.unit}`}
              onMouseEnter={() => setHover(i)}
              onFocus={() => setHover(i)}
              onBlur={() => setHover(null)}
              onClick={() => onOpen(metric.path)}
            >
              <span className="home-bar-fill" style={{ height: `${(v / top) * 100}%` }}>
                {i === active && (
                  <span className={`home-bar-tip${i === 0 ? ' at-start' : i === last ? ' at-end' : ''}`}>
                    <b>{v}</b> {metric.unit}
                    <small>{days[i].toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</small>
                  </span>
                )}
              </span>
            </button>
          ))}
        </div>
        <div className="home-chart-days" aria-hidden="true">
          {days.map((d, i) => (
            <span key={i} className={ready && i === active ? 'is-active' : ''}>
              {d.toLocaleDateString('en-IN', { weekday: 'short' }).slice(0, 2)}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

// Month grid. Today is highlighted; a day opens that date's schedule when the
// user can open the Schedule Calendar.
function MiniCalendar({ today, onPick }) {
  const [view, setView] = useState(() => new Date(today.getFullYear(), today.getMonth(), 1));
  const year = view.getFullYear();
  const month = view.getMonth();
  const lead = view.getDay();
  const cells = Array.from({ length: Math.ceil((lead + new Date(year, month + 1, 0).getDate()) / 7) * 7 }, (_, i) => new Date(year, month, i - lead + 1));
  const todayIso = toIsoDate(today);
  return (
    <div className="home-card home-cal">
      <div className="home-cal-head">
        <button type="button" aria-label="Previous month" onClick={() => setView(new Date(year, month - 1, 1))}>
          <Icon className="fa fa-angle-left" />
        </button>
        <strong>{view.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}</strong>
        <button type="button" aria-label="Next month" onClick={() => setView(new Date(year, month + 1, 1))}>
          <Icon className="fa fa-angle-right" />
        </button>
      </div>
      <div className="home-cal-week" aria-hidden="true">
        {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => <span key={i}>{d}</span>)}
      </div>
      <div className="home-cal-days">
        {cells.map((d) => {
          const cls = `home-cal-day${d.getMonth() !== month ? ' is-out' : ''}${toIsoDate(d) === todayIso ? ' is-today' : ''}`;
          return onPick ? (
            <button key={d.getTime()} type="button" className={cls} title="Open this day's schedule" onClick={() => onPick(d)}>
              {d.getDate()}
            </button>
          ) : (
            <span key={d.getTime()} className={cls}>{d.getDate()}</span>
          );
        })}
      </div>
    </div>
  );
}

function ProfileRow({ icon, label, value }) {
  return (
    <div className={`home-popdown-row${value ? '' : ' is-empty'}`} title={label}>
      <Icon className={`ti ${icon}`} />
      <span>{value || '—'}</span>
    </div>
  );
}

function PinCard({ screen, tone, onOpen, onUnpin }) {
  const rawIcon = screen.icon || 'fa-square-o';
  // Icons may be stored with a font prefix ("fa fa-x" / "ti ti-x") or without ("fa-x").
  const iconClass = rawIcon.includes(' ')
    ? rawIcon
    : `${rawIcon.startsWith('ti-') ? 'ti' : 'fa'} ${rawIcon}`;
  const group = NAV_GROUPS.find((g) => g.id === screen.group)?.label;
  return (
    <div
      className="home-pin"
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(e) => { if (e.key === 'Enter') onOpen(); }}
    >
      <div className="home-pin-top">
        <span className={`home-icon is-round tone-${tone}`}><Icon className={iconClass} /></span>
        <div className="home-pin-text">
          <strong>{screen.title}</strong>
          {group && <small>{group}</small>}
        </div>
      </div>
      <div className="home-pin-foot">
        <span className="home-pin-open">Open <Icon className="fa fa-long-arrow-right" /></span>
        {onUnpin && (
          <button
            type="button"
            title="Unpin"
            className="home-pin-remove"
            onClick={(e) => { e.stopPropagation(); onUnpin(); }}
          >
            <Icon className="fa fa-thumb-tack" />
          </button>
        )}
      </div>
    </div>
  );
}
