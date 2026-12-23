import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import Avatar from '../components/Avatar';
import OrderPaymentsCard from '../components/OrderPaymentsCard';
import { formatMoney } from '../lib/money';
import { journeyOf } from '../lib/prepJourneys';
import { formatPhone, phoneOf } from '../lib/phone';
import { formatInstitute, instituteDay, instituteToday } from '../lib/instituteTime';
import { orderStateMeta, statusMeta, summarizeOrder } from '../lib/paymentsModel';
import { apiError } from '../lib/api';
import { usePermission } from '../lib/userStore';
import {
  assignStudentMentor, getCandidateEnrollments, getCandidateProfile, getStudentActivity, getStudentAppSettings, getStudentCoursePayments,
  getStudentCourses, getStudentFeedback, getStudentMentor, getStudentProfile, removeStudentMentor,
  setCandidateOfflineStudent, toOrdersAndPayments,
} from '../lib/studentViewApi';
import { describeDevice } from '../lib/studentDevices';
import { listMentors } from '../lib/peopleApi';
import { listStudentTickets } from '../lib/supportApi';
import { formatDateTime as fmtTicketTime, tagLabel, ticketPath } from '../lib/supportModel';
import { SourceIcon, StatusChip } from '../components/support/SupportTicketsTab';
import { confirmDialog } from '../components/DialogHost';
import Icon from '../components/Icon';
import SearchBar from '../components/SearchBar';
import StateBlock from '../components/StateBlock';
import StudentProfileTab from '../components/student/StudentProfileTab';
import { useToast } from '../lib/toast';
import { themedInk } from '../lib/theme';

/* ── Helpers ── */
function fmtDate(ts) {
  if (!ts) return '—';
  return formatInstitute(ts, { year: 'numeric', month: 'short', day: 'numeric' }) || '—';
}
function getValidityStatus(validUntil) {
  if (!validUntil) return 'UNKNOWN';
  const d = Math.ceil((validUntil - Date.now() / 1000) / 86400);
  if (d < 0) return 'EXPIRED';
  if (d <= 30) return 'EXPIRING SOON';
  return 'ACTIVE';
}

// Every amount is in the currency's minor unit (src/lib/money.js), in its row's `currency`
// (a total: the institute's).
const money = (minor, currency) => formatMoney(minor ?? 0, { currency });

function validityMeta(validFrom, validUntil) {
  const now = Date.now() / 1000;
  const status = getValidityStatus(validUntil);
  const daysLeft = validUntil ? Math.ceil((validUntil - now) / 86400) : null;
  let elapsedPct = 0;
  if (validFrom && validUntil && validUntil > validFrom) {
    elapsedPct = Math.min(100, Math.max(0, ((now - validFrom) / (validUntil - validFrom)) * 100));
  }
  const tone = status === 'ACTIVE' ? 'active' : status === 'EXPIRING SOON' ? 'expiring' : 'expired';
  const label = daysLeft == null ? 'Unknown validity'
    : daysLeft < 0 ? `Expired ${Math.abs(daysLeft)} day${Math.abs(daysLeft) === 1 ? '' : 's'} ago`
    : daysLeft === 0 ? 'Expires today'
    : `${daysLeft} day${daysLeft === 1 ? '' : 's'} left`;
  return { status, tone, elapsedPct, label };
}


const dash = (value) => (value === null || value === undefined || value === '' ? '—' : value);

// 'YYYY-MM-DD' (the institute's calendar) → UNIX seconds at noon UTC, shown as that same day.
function dateToSec(value) {
  if (!value) return null;
  const ms = new Date(`${String(value).slice(0, 10)}T12:00:00Z`).getTime();
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
}

// Loads one section of the page; `load` is null while the section is not wanted.
function useSection(load, onError) {
  const [state, setState] = useState({ data: null, loading: !!load, error: '' });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!load) { setState({ data: null, loading: false, error: '' }); return undefined; }
    let cancelled = false;
    setState({ data: null, loading: true, error: '' });
    load()
      .then((data) => { if (!cancelled) setState({ data, loading: false, error: '' }); })
      .catch((err) => {
        if (cancelled) return;
        const message = apiError(err).message;
        setState({ data: null, loading: false, error: message });
        onError?.(message);
      });
    return () => { cancelled = true; };
  }, [load, attempt, onError]);
  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  return { ...state, reload };
}

const boxStyle = { background: 'var(--panel)', border: '1px solid var(--line)', borderRadius: '8px', padding: '20px' };

function SectionNotice({ icon = 'ti-info-alt', title = '', children, onRetry }) {
  return (
    <div className="is-plain">
      <StateBlock icon={icon} error={Boolean(onRetry)} title={onRetry ? 'Could not load this' : title} onRetry={onRetry}>{children}</StateBlock>
    </div>
  );
}

// Epoch seconds → "12 Nov 2026, 4:05 pm".
function fmtDateTime(sec) {
  if (!sec) return '—';
  return formatInstitute(sec, { day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) || '—';
}

const FEEDBACK_TYPE_LABEL = { COURSE: 'Course', LIVE: 'Live class', QUIZ: 'Quiz' };
// Activity grouped into broad date bands, newest first: Today, Yesterday, This
// week (from Sunday, as the calendars start), This month, then one per month.
// Days are the institute's calendar days.
function groupActivityByDate(items) {
  const today = instituteToday();
  const dayMs = 86400000;
  const noon = (key) => new Date(`${key}T12:00:00Z`);
  const keyOf = (date) => date.toISOString().slice(0, 10);
  const yesterday = keyOf(new Date(noon(today).getTime() - dayMs));
  const weekStart = keyOf(new Date(noon(today).getTime() - noon(today).getUTCDay() * dayMs));
  const groups = [];
  const byKey = new Map();
  items.forEach((item) => {
    const day = instituteDay(item.at);
    let key;
    let label;
    if (!day) { key = 'undated'; label = 'Undated'; }
    else if (day >= today) { key = 'today'; label = 'Today'; }
    else if (day === yesterday) { key = 'yesterday'; label = 'Yesterday'; }
    else if (day >= weekStart) { key = 'week'; label = 'This week'; }
    else if (day.slice(0, 7) === today.slice(0, 7)) { key = 'month'; label = 'This month'; }
    else { key = day.slice(0, 7); label = noon(day).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' }); }
    if (!byKey.has(key)) { byKey.set(key, { key, label, items: [] }); groups.push(byKey.get(key)); }
    byKey.get(key).items.push(item);
  });
  return groups;
}

const ACTIVITY_META = {
  enrollment: { icon: 'ti-book', color: '#005f73' },
  exam: { icon: 'ti-clipboard', color: '#6f42c1' },
  quiz: { icon: 'ti-pencil-alt', color: '#fd7e14' },
  attendance: { icon: 'ti-location-pin', color: '#146a62' },
  feedback: { icon: 'ti-comments', color: '#17a2b8' },
};

// A round avatar of `size` px; also styles the initials shown without a photo.
const avatarStyle = (size) => ({
  width: size, height: size, borderRadius: '50%', flexShrink: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
  background: 'var(--info-bg)', color: 'var(--brand-ink)', fontWeight: 600, fontSize: Math.round(size * 0.36),
});

function RatingStars({ value }) {
  const rating = Math.max(0, Math.min(5, Number(value) || 0));
  return (
    <span title={`${rating} of 5`} style={{ color: '#f5a623', letterSpacing: '1px', whiteSpace: 'nowrap' }}>
      {'★'.repeat(rating)}<span style={{ color: '#e2e8f0' }}>{'★'.repeat(5 - rating)}</span>
    </span>
  );
}

function MentorCard({ mapping, muted = false }) {
  const mentor = mapping.mentor || {};
  return (
    <div style={{ display: 'flex', gap: '16px', alignItems: 'flex-start', background: muted ? 'var(--surface-sunken)' : 'var(--panel)', border: '1px solid var(--line)', borderRadius: '8px', padding: '16px', marginBottom: '10px' }}>
      <Avatar src={mentor.photo} name={mentor.name} style={{ ...avatarStyle(muted ? 44 : 64), objectFit: 'cover' }} placeholderStyle={avatarStyle(muted ? 44 : 64)} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontWeight: 600, fontSize: muted ? '14px' : '17px', color: 'var(--ink)' }}>
          {mentor.name}
          {mentor.active === false ? <small style={{ marginLeft: 8, color: 'var(--red-54b)', fontWeight: 600 }}>Inactive</small> : null}
        </div>
        <div style={{ fontSize: '13px', color: 'var(--muted)', marginTop: '2px' }}>
          {[mentor.specialisation, mentor.almaMater, mentor.graduationYear].filter(Boolean).join(' · ') || '—'}
        </div>
        {!muted && mentor.brief ? <p style={{ fontSize: '13px', color: 'var(--ink-2)', margin: '8px 0 0' }}>{mentor.brief}</p> : null}
        {!muted && (mentor.email || mentor.mobile) ? (
          <div style={{ fontSize: '13px', color: 'var(--ink-2)', marginTop: '8px', display: 'flex', gap: '18px', flexWrap: 'wrap' }}>
            {mentor.email ? <span><Icon className="ti ti-email" /> {mentor.email}</span> : null}
            {mentor.mobile ? <span><Icon className="ti ti-mobile" /> {formatPhone(mentor)}</span> : null}
          </div>
        ) : null}
        <div style={{ fontSize: '12px', color: '#868e96', marginTop: '8px' }}>
          Assigned {fmtDateTime(mapping.assignedAt)}{mapping.endedAt ? ` · until ${fmtDateTime(mapping.endedAt)}` : ''}
        </div>
      </div>
    </div>
  );
}

// The picker behind "Change Mentor": active mentors, searched by name.
function MentorPicker({ currentMentorId, busy, onPick, onCancel }) {
  const [query, setQuery] = useState('');
  const [state, setState] = useState({ items: [], loading: true, error: '' });
  useEffect(() => {
    let cancelled = false;
    setState((prev) => ({ ...prev, loading: true, error: '' }));
    const timer = setTimeout(() => {
      listMentors({ page: 1, size: 50, searchKey: query.trim() })
        .then((result) => { if (!cancelled) setState({ items: result.items.filter((m) => Number(m.status) === 1), loading: false, error: '' }); })
        .catch((err) => { if (!cancelled) setState({ items: [], loading: false, error: apiError(err).message }); });
    }, 250);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [query]);

  return (
    <div style={{ border: '1px solid var(--brand-200)', borderRadius: '8px', padding: '16px', marginBottom: '20px', background: 'var(--surface-sunken)' }}>
      <div style={{ display: 'flex', gap: '10px', marginBottom: '12px' }}>
        <SearchBar style={{ flex: 1 }} autoFocus placeholder="Search mentors by name, email or mobile" value={query} onChange={setQuery} />
        <button type="button" className="cd-btn cd-btn-ghost" onClick={onCancel} disabled={busy}>Cancel</button>
      </div>
      {state.loading ? (
        <div style={{ color: 'var(--muted)', fontSize: '13px', padding: '8px 2px' }}>Loading mentors…</div>
      ) : state.error ? (
        <div style={{ color: 'var(--rose-55)', fontSize: '13px', padding: '8px 2px' }}>{state.error}</div>
      ) : state.items.length === 0 ? (
        <div style={{ color: 'var(--muted)', fontSize: '13px', padding: '8px 2px' }}>No active mentors match.</div>
      ) : (
        <div style={{ maxHeight: '320px', overflowY: 'auto' }}>
          {state.items.map((mentor) => (
            <div key={mentor.id} style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '8px 4px', borderBottom: '1px solid var(--line)' }}>
              <Avatar src={mentor.photo} name={mentor.name} style={{ ...avatarStyle(36), objectFit: 'cover' }} placeholderStyle={avatarStyle(36)} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 600, color: 'var(--ink)', fontSize: '14px' }}>{mentor.name}</div>
                <div style={{ color: 'var(--muted)', fontSize: '12px' }}>{[mentor.specialisation, mentor.almaMater].filter(Boolean).join(' · ')}</div>
              </div>
              {Number(mentor.id) === Number(currentMentorId) ? (
                <span style={{ fontSize: '12px', color: 'var(--success)', fontWeight: 600 }}>Current mentor</span>
              ) : (
                <button type="button" className="cd-btn cd-btn-primary" disabled={busy} onClick={() => onPick(mentor)}>Assign</button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// One switch or choice the student made in the app. `on` is null for a choice
// that is not on or off (the OTP channel).
function AppSettingRow({ icon, title, description, on = null, value, children }) {
  const tone = on === false ? { background: 'var(--panel-soft)', color: 'var(--blue-45)' } : { background: 'var(--brand-50)', color: 'var(--success)' };
  return (
    <div style={{ display: 'flex', gap: '14px', alignItems: 'flex-start', padding: '16px 0', borderTop: '1px solid var(--line)' }}>
      <span style={{ width: 38, height: 38, borderRadius: '8px', background: 'var(--info-bg)', color: 'var(--brand-ink)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
        <Icon className={`ti ${icon}`} />
      </span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontWeight: 600, color: 'var(--ink)', fontSize: '14px' }}>{title}</div>
        <div style={{ color: 'var(--muted)', fontSize: '13px', marginTop: '2px' }}>{description}</div>
        {children}
      </div>
      <span style={{ ...tone, flexShrink: 0, padding: '4px 12px', borderRadius: '999px', fontSize: '12px', fontWeight: 600 }}>
        {value || (on ? 'On' : 'Off')}
      </span>
    </div>
  );
}

// What the student chose under My Profile in the mobile app, in the app's
// own order and words. Read-only: only the student changes these.
function AppSettings({ settings }) {
  const devices = settings.pinLogin?.devices || [];
  return (
    <>
      <AppSettingRow icon="ti-eye-off" title="Don't compare me" on={!!settings.doNotCompare}
        description="Hides the student from other students in rank lists, toppers and Community: a random name is shown, with no photo.">
        {settings.doNotCompare ? (
          <div style={{ display: 'inline-flex', flexWrap: 'wrap', gap: '4px 8px', alignItems: 'baseline', marginTop: '10px', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--brand-200)', background: 'var(--surface-sunken)', fontSize: '13px', color: 'var(--muted)' }}>
            Other students see <strong style={{ color: 'var(--brand-ink)', fontSize: '15px' }}>{settings.compareAlias || 'Hidden Student'}</strong>
          </div>
        ) : null}
      </AppSettingRow>
      <AppSettingRow icon="ti-bell" title="Notifications" on={!!settings.notifications}
        description="Class reminders, exam alerts and announcements from the app. Essential messages such as OTPs are always sent." />
      <AppSettingRow icon="ti-mobile" title="Silence phone while studying" on={!!settings.focusMode}
        description="Turns on Do Not Disturb on the student's phone. Android only." />
      <AppSettingRow icon="ti-lock" title="PIN-based Login" on={!!settings.pinLogin?.enabled}
        description={devices.length
          ? `On for ${devices.map((d) => d.name || d.platform || 'an unnamed device').join(', ')}`
          : 'Lets the student sign in with a PIN instead of an OTP on a device.'} />
      <AppSettingRow icon="ti-key" title="OTP Preference" value={settings.otpMode || 'SMS'}
        description="Where the student prefers to get sign-in codes." />
    </>
  );
}

// The devices the student signed in on, as the app last described them. `devices` is undefined from
// an API that does not send them yet: that is not the same as none.
function SignedInDevices({ devices }) {
  const chip = (tone) => ({ ...tone, padding: '4px 12px', borderRadius: '999px', fontSize: '12px', fontWeight: 600, whiteSpace: 'nowrap' });
  const signedIn = (devices || []).filter((device) => device.signedIn).length;
  return (
    <div style={{ ...boxStyle, marginTop: '16px' }}>
      <h4 style={{ margin: '0 0 4px', color: 'var(--ink)' }}><Icon className="ti ti-mobile" /> Devices</h4>
      <p style={{ margin: '0 0 16px', fontSize: '13px', color: 'var(--muted)' }}>
        {signedIn > 0 ? `Signed in on ${signedIn} ${signedIn === 1 ? 'device' : 'devices'} now. ` : ''}
        {devices?.length ? 'Details are what the app reported when the device was last used.' : 'Where the student signs in to the app.'}
      </p>
      {!devices ? (
        <SectionNotice icon="ti-info-alt">The server does not send device details yet.</SectionNotice>
      ) : devices.length === 0 ? (
        <SectionNotice icon="ti-mobile">No devices are on record for this student. One is listed once they sign in to the app on it.</SectionNotice>
      ) : devices.map((device, index) => {
        const { title, icon, details } = describeDevice(device);
        return (
          <div key={index} style={{ display: 'flex', flexWrap: 'wrap', gap: '10px 14px', alignItems: 'flex-start', padding: '16px 0', borderTop: '1px solid var(--line)' }}>
            <span style={{ width: 38, height: 38, borderRadius: '8px', background: 'var(--info-bg)', color: 'var(--brand-ink)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <Icon className={`ti ${icon}`} />
            </span>
            <div style={{ flex: '1 1 200px', minWidth: 0, overflowWrap: 'anywhere' }}>
              <div style={{ fontWeight: 600, color: 'var(--ink)', fontSize: '14px' }}>{title}</div>
              {details.length > 0 ? <div style={{ color: 'var(--blue-45)', fontSize: '13px', marginTop: '2px' }}>{details.join(' · ')}</div> : null}
              <div style={{ color: 'var(--muted)', fontSize: '12px', marginTop: '4px' }}>
                Last used {fmtDateTime(device.lastActiveAt)} · First signed in {fmtDateTime(device.firstLoginAt)}
              </div>
            </div>
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
              {device.pinLogin ? <span style={chip({ background: 'var(--info-bg)', color: 'var(--brand-ink)' })}>PIN login</span> : null}
              <span style={chip(device.signedIn ? { background: 'var(--brand-50)', color: 'var(--success)' } : { background: 'var(--panel-soft)', color: 'var(--blue-45)' })}>
                {device.signedIn ? 'Signed in' : 'Signed out'}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

// The enrolled courses as one table, laid out like "Courses Enrolled by…" on
// the student portal's profile. With `finance`, each course also names the
// order that paid for it (opens that order on Orders) and how much of it is
// paid (opens that order's payments on Payments).
function EnrolledCoursesTable({ name, courses, orderByCatalog, payments, finance, candidateId }) {
  return (
    <section className="cd-enrolled">
      <div className="cd-enrolled-head">
        <h2>Courses Enrolled by {name}</h2>
        <span className="cd-pill is-ghost">{courses.length} enrolled</span>
      </div>
      <div className="cd-enrolled-wrap">
        <table className="cd-enrolled-table" style={{ minWidth: finance ? 860 : 620 }}>
          <thead>
            <tr>
              <th>#</th><th>Course</th><th>Type</th><th>Progress</th><th>Access</th><th>Valid Till</th>
              {finance ? <><th>Order</th><th>Payments</th></> : null}
            </tr>
          </thead>
          <tbody>
            {courses.map((en, i) => {
              const v = validityMeta(en.validFrom, en.validUntil);
              const progress = Math.min(100, Math.max(0, Number(en.progress) || 0));
              const order = finance ? orderByCatalog[en.catalogId] : null;
              const os = order ? summarizeOrder(order, payments) : null;
              const osMeta = os ? orderStateMeta(os.state) : null;
              return (
                <tr key={en.key}>
                  <td className="cd-td-muted">{i + 1}</td>
                  <td>
                    <strong>{en.courseName}</strong>
                    {en.courseCode || en.journeyLabel ? (
                      <small className="cd-enrolled-sub">{[en.courseCode, en.journeyLabel].filter(Boolean).join(' · ')}</small>
                    ) : null}
                  </td>
                  <td><span className="cd-pill is-ghost is-sm">{en.courseType}</span></td>
                  <td>
                    <strong>{progress}%</strong>
                    <small className="cd-enrolled-sub">{dash(en.done)} / {dash(en.total)} {en.unitLabel.toLowerCase()}</small>
                  </td>
                  <td><span className={`cd-status is-${v.tone}`}><span className="cd-status-dot" /> {v.status}</span></td>
                  <td className="cd-td-muted">
                    {en.validUntil ? `until ${fmtDate(en.validUntil)}` : 'Unlimited'}
                    {en.validUntil ? <small className="cd-enrolled-sub">{v.label}</small> : null}
                  </td>
                  {finance ? (
                    <>
                      <td>
                        {order ? (
                          <>
                            {order.feeOrderId
                              ? <Link className="cd-enrolled-link" to={`/orders?order=fee:${order.feeOrderId}`} title="Open this order on Orders"><strong>#{order.orderNumber}</strong></Link>
                              : <strong>#{order.orderNumber}</strong>}
                            <small className="cd-enrolled-sub">{fmtDate(order.orderDate)} · {order.paymentMode === 'INSTALLMENTS' ? 'Installments' : 'Full'}</small>
                          </>
                        ) : <span className="cd-td-muted">-</span>}
                      </td>
                      <td>
                        {os ? (
                          <>
                            <Link
                              className="cd-enrolled-link"
                              to={`/payments?order=${encodeURIComponent(order.orderNumber)}&student=${candidateId}`}
                              title="Open this order's payments on Payments"
                            >
                              <strong>{money(os.paid, order.currency)}</strong> of {money(os.total, order.currency)}
                            </Link>
                            <small className={`cd-enrolled-sub is-${osMeta.tone}`}>
                              {osMeta.label}{os.nextDue ? ` · ${os.nextDue.status === 'overdue' ? 'was due' : 'next due'} ${fmtDate(os.nextDue.dueDate)}` : ''}
                            </small>
                          </>
                        ) : <span className="cd-td-muted">-</span>}
                      </td>
                    </>
                  ) : null}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {courses.length === 0 ? <p className="cd-enrolled-empty">No active enrollments.</p> : null}
    </section>
  );
}

export default function CandidateDetailPage() {
  const showToast = useToast();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { can } = usePermission();
  const [activeTab, setActiveTab] = useState('profile');

  const urlId = (searchParams.get('id') || '').trim();
  const candidateId = /^\d+$/.test(urlId) ? Number(urlId) : 0;

  const toastLoadError = useCallback((message) => showToast('error', 'Load Error', message), [showToast]);

  const canFinance = can('studentDetail.finance.view');
  const canEnroll = can('students.enroll');
  const canFeedback = can('feedback.view');
  const canSupport = can('support.view');
  const canLoginAttempts = can('loginAttempts.view');
  // Picking a mentor lists the mentor directory, which needs mentors.view.
  const canChangeMentor = can('studentDetail.mentor.edit') && can('mentors.view');
  const canRemoveMentor = can('studentDetail.mentor.edit');
  const canEditOffline = can('batches.students.edit');
  const [offlineOverride, setOfflineOverride] = useState(null);
  const [offlineSaving, setOfflineSaving] = useState(false);
  const [feedbackPage, setFeedbackPage] = useState(1);
  const [ticketPage, setTicketPage] = useState(1);
  const [mentorOverride, setMentorOverride] = useState(null);
  const [mentorPickerOpen, setMentorPickerOpen] = useState(false);
  const [mentorSaving, setMentorSaving] = useState(false);

  const loadProfile = useMemo(() => (candidateId
    ? () => Promise.all([getCandidateProfile(candidateId), getStudentProfile(candidateId)]).then(([row, profile]) => ({ row: row || {}, profile: profile || {} }))
    : null), [candidateId]);
  const loadCourses = useMemo(() => (candidateId
    ? () => Promise.all([
        getStudentCourses(candidateId),
        // Catalog codes come from the enrollment list, which needs students.enroll.
        canEnroll ? getCandidateEnrollments(candidateId) : Promise.resolve([]),
      ]).then(([courses, enrollments]) => ({ courses: Array.isArray(courses) ? courses : [], enrollments }))
    : null), [candidateId, canEnroll]);
  const loadPayments = useMemo(() => (candidateId && canFinance ? () => getStudentCoursePayments(candidateId) : null), [candidateId, canFinance]);
  // These load when their tab is opened.
  const loadFeedback = useMemo(() => (candidateId && canFeedback && activeTab === 'feedbacks'
    ? () => getStudentFeedback(candidateId, { page: feedbackPage, size: 20 }) : null), [candidateId, canFeedback, activeTab, feedbackPage]);
  const loadTickets = useMemo(() => (candidateId && canSupport && activeTab === 'support'
    ? () => listStudentTickets(candidateId, { page: ticketPage, size: 20 }) : null), [candidateId, canSupport, activeTab, ticketPage]);
  const loadActivity = useMemo(() => (candidateId && activeTab === 'activity' ? () => getStudentActivity(candidateId, 50) : null), [candidateId, activeTab]);
  const loadMentor = useMemo(() => (candidateId && activeTab === 'mentor' ? () => getStudentMentor(candidateId) : null), [candidateId, activeTab]);

  const loadAppSettings = useMemo(() => (candidateId && activeTab === 'app-settings' ? () => getStudentAppSettings(candidateId) : null), [candidateId, activeTab]);

  const profileSection = useSection(loadProfile, toastLoadError);
  const ready = !!profileSection.data;
  const coursesSection = useSection(ready ? loadCourses : null, toastLoadError);
  const paymentsSection = useSection(ready ? loadPayments : null, toastLoadError);
  const feedbackSection = useSection(ready ? loadFeedback : null, toastLoadError);
  const ticketSection = useSection(ready ? loadTickets : null, toastLoadError);
  const activitySection = useSection(ready ? loadActivity : null, toastLoadError);
  const mentorSection = useSection(ready ? loadMentor : null, toastLoadError);
  const appSettingsSection = useSection(ready ? loadAppSettings : null, toastLoadError);
  // After an assignment the API answers with the student's mentors.
  const mentors = mentorOverride || mentorSection.data;
  useEffect(() => { setMentorOverride(null); setMentorPickerOpen(false); setFeedbackPage(1); setTicketPage(1); setOfflineOverride(null); }, [candidateId]);
  useEffect(() => { if (mentorSection.loading) setMentorOverride(null); }, [mentorSection.loading]);

  const assignMentor = useCallback(async (mentor) => {
    setMentorSaving(true);
    try {
      setMentorOverride(await assignStudentMentor(candidateId, mentor.id));
      setMentorPickerOpen(false);
      showToast('success', 'Mentor assigned', `${mentor.name} is now this student's mentor.`);
    } catch (err) {
      showToast('error', 'Could not assign the mentor', apiError(err).message);
    } finally {
      setMentorSaving(false);
    }
  }, [candidateId, showToast]);

  const removeMentor = useCallback(async () => {
    const confirmed = await confirmDialog({
      title: 'Remove mentor',
      message: 'This student will have no mentor until one is assigned.',
      confirmLabel: 'Remove Mentor',
      danger: true,
    });
    if (!confirmed) return;
    setMentorSaving(true);
    try {
      setMentorOverride(await removeStudentMentor(candidateId));
      showToast('success', 'Mentor removed', 'This student has no mentor now.');
    } catch (err) {
      showToast('error', 'Could not remove the mentor', apiError(err).message);
    } finally {
      setMentorSaving(false);
    }
  }, [candidateId, showToast]);

  // Offline students are in an offline batch and mark biometric attendance at a centre.
  const toggleOfflineStudent = useCallback(async (name, current) => {
    const next = !current;
    const confirmed = await confirmDialog({
      title: next ? 'Mark as offline student' : 'Mark as online student',
      message: next
        ? `${name} will be treated as an offline student who marks biometric attendance at a centre.`
        : `${name} will no longer be treated as an offline student.`,
      confirmLabel: next ? 'Mark Offline' : 'Mark Online',
    });
    if (!confirmed) return;
    setOfflineSaving(true);
    try {
      const res = await setCandidateOfflineStudent(candidateId, next);
      setOfflineOverride(res && res.isOfflineStudent != null ? Number(res.isOfflineStudent) === 1 || res.isOfflineStudent === true : next);
      showToast('success', 'Student updated', next ? `${name} is now an offline student.` : `${name} is now an online student.`);
    } catch (err) {
      showToast('error', 'Could not update the student', apiError(err).message);
    } finally {
      setOfflineSaving(false);
    }
  }, [candidateId, showToast]);

  const tabs = [
    { key: 'profile', icon: 'ti-user', label: 'Profile' },
    { key: 'courses', icon: 'ti-book', label: 'Enrolled Courses' },
    ...(canFeedback ? [{ key: 'feedbacks', icon: 'ti-comments', label: 'Feedbacks' }] : []),
    ...(canSupport ? [{ key: 'support', icon: 'ti-ticket', label: 'Support Tickets' }] : []),
    { key: 'activity', icon: 'ti-time', label: 'Activity' },
    { key: 'mentor', icon: 'ti-user', label: 'Mentor' },
    { key: 'app-settings', icon: 'ti-settings', label: 'App Settings' },
  ];

  const enrolledCourses = useMemo(() => {
    const codeByCatalog = {};
    const journeyByCatalog = {};
    (coursesSection.data?.enrollments || []).forEach((e) => {
      codeByCatalog[e.courseId] = e.courseCode;
      journeyByCatalog[e.courseId] = journeyOf(e).label;
    });
    return (coursesSection.data?.courses || []).map((c) => {
      const isSeries = c.type === 'test-series';
      return {
        key: c.id,
        catalogId: c.catalogId,
        courseName: c.name,
        courseCode: codeByCatalog[c.catalogId] || '',
        // The prep journey of the enrolment ('' when it has none, or for a login without students.enroll).
        journeyLabel: journeyByCatalog[c.catalogId] || '',
        courseType: isSeries ? 'Test Series' : 'Course',
        validFrom: dateToSec(c.enrolledOn),
        validUntil: dateToSec(c.accessEndsOn),
        progress: Number(c.progress) || 0,
        done: isSeries ? c.testsDone : c.lessonsDone,
        total: isSeries ? c.testsTotal : c.lessonsTotal,
        unitLabel: isSeries ? 'Tests' : 'Lessons',
      };
    });
  }, [coursesSection.data]);

  const { orders: studentOrders, payments } = useMemo(() => toOrdersAndPayments(paymentsSection.data), [paymentsSection.data]);
  const orderByCatalog = useMemo(() => {
    const map = {};
    // Orders arrive newest first; keep the newest per catalog item.
    studentOrders.forEach((o) => { if (o.catalogId && !map[o.catalogId]) map[o.catalogId] = o; });
    return map;
  }, [studentOrders]);
  const paymentTotals = useMemo(() => {
    const sums = studentOrders.map((o) => summarizeOrder(o, payments));
    const nextDue = sums.map((x) => x.nextDue).filter(Boolean).sort((a, b) => (a.dueDate || 0) - (b.dueDate || 0))[0] || null;
    return {
      billed: sums.reduce((t, x) => t + x.total, 0),
      paid: sums.reduce((t, x) => t + x.paid, 0),
      outstanding: sums.reduce((t, x) => t + x.outstanding, 0),
      overdueCount: sums.reduce((t, x) => t + x.overdue.length, 0),
      nextDue,
    };
  }, [studentOrders, payments]);

  const backButton = (
    <button onClick={() => navigate('/candidate-profile')} style={{ background: 'var(--panel)', color: 'var(--brand-ink)', border: 'none', padding: '10px 18px', borderRadius: '6px', fontWeight: 600, cursor: 'pointer', fontSize: '14px' }}>
      <Icon className="ti ti-arrow-left" /> Back
    </button>
  );

  if (!candidateId || !profileSection.data) {
    return (
      <div className="container-fluid" style={{ paddingTop: '1%' }}>
        <div style={{ background: 'linear-gradient(135deg, #005f73 0%, #004a5a 100%)', color: 'white', padding: '30px', borderRadius: '8px', marginBottom: '30px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <h2 style={{ margin: 0, fontSize: '28px', fontWeight: 700, color: 'white' }}>Student Detail</h2>
          {backButton}
        </div>
        <div style={boxStyle}>
          {!candidateId ? (
            <SectionNotice icon="ti-user" title="No student selected">Open a student from the Students list.</SectionNotice>
          ) : profileSection.loading ? (
            <SectionNotice icon="ti-reload">Loading student…</SectionNotice>
          ) : (
            <SectionNotice icon="ti-alert" onRetry={profileSection.reload}>{profileSection.error || 'Could not load this student.'}</SectionNotice>
          )}
        </div>
      </div>
    );
  }

  const { row, profile } = profileSection.data;
  const candidate = {
    id: profile.id ?? row.id,
    name: profile.name || row.name || '—',
    email: profile.email || row.email || '',
    // "+91 9876543210": each number with its own country code.
    mobile: (phoneOf(profile, 'registeredMobile') || phoneOf(row, 'registeredMobile'))?.number || '',
    phone: formatPhone(profile, 'registeredMobile') || formatPhone(row, 'registeredMobile'),
    altPhone: formatPhone(profile, 'communicationMobile') || formatPhone(row, 'communicationMobile'),
    photo: profile.photo || row.photo || null,
  };
  const isOfflineStudent = offlineOverride ?? (Number(row.isOfflineStudent ?? profile.isOfflineStudent) === 1);

  return (
    <div className="container-fluid" style={{ paddingTop: '1%' }}>

      {/* ═══ Student Header ═══ */}
      <div className="cd-hero" style={{ background: 'linear-gradient(135deg, #005f73 0%, #004a5a 100%)', color: 'white', padding: '16px 20px', borderRadius: '8px', marginBottom: '16px' }}>
        <div className="cd-hero-row" style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
          <Avatar
            src={candidate.photo}
            name={candidate.name}
            style={{ width: '64px', height: '64px', borderRadius: '50%', border: '2px solid var(--panel)', objectFit: 'cover' }}
            placeholderStyle={{ width: '64px', height: '64px', borderRadius: '50%', border: '2px solid var(--panel)', background: 'rgba(255,255,255,0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '22px', fontWeight: 700, color: 'white', flexShrink: 0 }}
          />
          <div style={{ flex: 1 }}>
            <h2 style={{ margin: 0, fontSize: '22px', fontWeight: 700, color: 'white', display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              {candidate.name}
              <span
                title={isOfflineStudent ? 'Offline student: marks biometric attendance at a centre' : 'Online student'}
                style={{ fontSize: '11px', fontWeight: 700, letterSpacing: '.04em', textTransform: 'uppercase', padding: '3px 10px', borderRadius: '999px', background: isOfflineStudent ? 'var(--warning-bg)' : 'rgba(255,255,255,0.18)', color: isOfflineStudent ? 'var(--warning)' : 'white' }}
              >
                {isOfflineStudent ? 'Offline Student' : 'Online Student'}
              </span>
              {canEditOffline && (
                <button
                  type="button"
                  disabled={offlineSaving}
                  onClick={() => toggleOfflineStudent(candidate.name, isOfflineStudent)}
                  style={{ fontSize: '12px', fontWeight: 600, padding: '4px 12px', borderRadius: '6px', border: '1px solid rgba(255,255,255,0.6)', background: 'transparent', color: 'white', cursor: offlineSaving ? 'wait' : 'pointer', opacity: offlineSaving ? 0.7 : 1 }}
                >
                  <Icon className={`ti ${isOfflineStudent ? 'ti-world' : 'ti-location-pin'}`} /> {offlineSaving ? 'Saving…' : isOfflineStudent ? 'Mark as Online' : 'Mark as Offline'}
                </button>
              )}
            </h2>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 20px', marginTop: '6px', fontSize: '14px' }}>
              <span><Icon className="ti ti-id-badge" /> ID: {candidate.id}</span>
              <span><Icon className="ti ti-email" /> {dash(candidate.email)}</span>
              <span><Icon className="ti ti-mobile" /> {dash(candidate.phone)}</span>
            </div>
          </div>
          <div>{backButton}</div>
        </div>
      </div>

      {/* ═══ Tab Navigation ═══ */}
      <div className="section-tabs" role="tablist" aria-label="Student sections">
        {tabs.map(t => (
          <button key={t.key} type="button" role="tab" aria-selected={activeTab === t.key} onClick={() => setActiveTab(t.key)}>
            <Icon className={`ti ${t.icon}`} /> {t.label}
          </button>
        ))}
      </div>

      {/* ═══ Profile Tab ═══ */}
      {activeTab === 'profile' && (
        <StudentProfileTab candidate={candidate} profile={profile} about={profile.about || row.about}
          joinedOn={profile.joinedOn ? fmtDate(dateToSec(profile.joinedOn)) : ''} notify={showToast} />
      )}

      {/* ═══ Courses Tab ═══ */}
      {activeTab === 'courses' && (
        <div className="cd-courses">
          {canFinance && (paymentsSection.loading || paymentsSection.error || studentOrders.length > 0) && (
            <section className="cd-orders">
              <div className="cd-orders-head">
                <div>
                  <h4><Icon className="ti ti-receipt" /> Orders &amp; payments</h4>
                  <p>Order-wise record of what has been paid and what is still due.</p>
                </div>
              </div>
              {paymentsSection.loading ? (
                <SectionNotice icon="ti-reload">Loading payments…</SectionNotice>
              ) : paymentsSection.error ? (
                <SectionNotice icon="ti-alert" onRetry={paymentsSection.reload}>{paymentsSection.error}</SectionNotice>
              ) : (
                <>
                  <div className="cd-orders-strip">
                    <div className="cd-orders-tile"><small>Total billed</small><strong>{money(paymentTotals.billed)}</strong></div>
                    <div className="cd-orders-tile is-good"><small>Paid so far</small><strong>{money(paymentTotals.paid)}</strong></div>
                    <div className={`cd-orders-tile ${paymentTotals.overdueCount ? 'is-bad' : paymentTotals.outstanding > 0 ? 'is-warn' : 'is-good'}`}>
                      <small>Outstanding{paymentTotals.overdueCount ? ` · ${paymentTotals.overdueCount} overdue` : ''}</small>
                      <strong>{money(paymentTotals.outstanding)}</strong>
                    </div>
                    <div className={`cd-orders-tile ${paymentTotals.nextDue ? `is-${statusMeta(paymentTotals.nextDue.status).tone}` : ''}`}>
                      <small>{paymentTotals.nextDue?.status === 'overdue' ? 'Overdue since' : 'Next due'}</small>
                      <strong>{paymentTotals.nextDue ? `${fmtDate(paymentTotals.nextDue.dueDate)} · ${money(paymentTotals.nextDue.amount)}` : 'Nothing pending'}</strong>
                    </div>
                  </div>
                  <div className="cd-orders-list">
                    {studentOrders.map((o) => (
                      <OrderPaymentsCard key={o.id} order={o} payments={payments} />
                    ))}
                  </div>
                </>
              )}
            </section>
          )}

          {coursesSection.loading ? (
            <div style={boxStyle}><SectionNotice icon="ti-reload">Loading courses…</SectionNotice></div>
          ) : coursesSection.error ? (
            <div style={boxStyle}><SectionNotice icon="ti-alert" onRetry={coursesSection.reload}>{coursesSection.error}</SectionNotice></div>
          ) : (
            <EnrolledCoursesTable
              name={candidate.name}
              courses={enrolledCourses}
              orderByCatalog={orderByCatalog}
              payments={payments}
              finance={canFinance}
              candidateId={candidateId}
            />
          )}
        </div>
      )}

      {/* ═══ Feedbacks Tab ═══ */}
      {activeTab === 'feedbacks' && (
        <div style={boxStyle}>
          <h4 style={{ margin: '0 0 20px 0', color: 'var(--ink)' }}><Icon className="ti ti-comments" /> Student Feedback History</h4>
          {feedbackSection.loading ? (
            <SectionNotice icon="ti-reload">Loading feedback…</SectionNotice>
          ) : feedbackSection.error ? (
            <SectionNotice icon="ti-alert" onRetry={feedbackSection.reload}>{feedbackSection.error}</SectionNotice>
          ) : (feedbackSection.data?.items || []).length === 0 ? (
            <SectionNotice icon="ti-comments">This student has not sent any feedback under their name.</SectionNotice>
          ) : (
            <>
              {feedbackSection.data.items.map((fb) => (
                <div key={fb.id} style={{ background: 'var(--surface-sunken)', borderRadius: '6px', padding: '14px 16px', marginBottom: '10px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', alignItems: 'baseline', flexWrap: 'wrap' }}>
                    <span style={{ fontWeight: 600, color: 'var(--ink)' }}>
                      {fb.title || 'Untitled item'}
                      <small style={{ marginLeft: 8, color: 'var(--muted)', fontWeight: 400 }}>{FEEDBACK_TYPE_LABEL[fb.type] || fb.type}</small>
                    </span>
                    <span style={{ fontSize: '12px', color: 'var(--muted)' }}><RatingStars value={fb.rating} /> · {fmtDateTime(fb.createdAt)}</span>
                  </div>
                  {fb.comments ? <p style={{ margin: '8px 0 0', color: 'var(--ink-2)', fontSize: '14px', whiteSpace: 'pre-wrap' }}>{fb.comments}</p> : null}
                </div>
              ))}
              {feedbackSection.data.totalPages > 1 ? (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '14px' }}>
                  <span style={{ fontSize: '13px', color: 'var(--muted)' }}>Page {feedbackPage} of {feedbackSection.data.totalPages} · {feedbackSection.data.total} in all</span>
                  <span style={{ display: 'flex', gap: '8px' }}>
                    <button type="button" className="cd-btn cd-btn-ghost" disabled={feedbackPage <= 1} onClick={() => setFeedbackPage((n) => Math.max(1, n - 1))}>Previous</button>
                    <button type="button" className="cd-btn cd-btn-ghost" disabled={feedbackPage >= feedbackSection.data.totalPages} onClick={() => setFeedbackPage((n) => n + 1)}>Next</button>
                  </span>
                </div>
              ) : null}
            </>
          )}
          <p style={{ margin: '14px 0 0', fontSize: '12px', color: '#868e96' }}>Feedback a student chose to send anonymously is not listed here.</p>
        </div>
      )}

      {/* ═══ Support Tickets Tab ═══ */}
      {activeTab === 'support' && (
        <div style={boxStyle}>
          <h4 style={{ margin: '0 0 20px 0', color: 'var(--ink)' }}><Icon className="ti ti-ticket" /> Support Tickets</h4>
          {ticketSection.loading ? (
            <SectionNotice icon="ti-reload">Loading tickets…</SectionNotice>
          ) : ticketSection.error ? (
            <SectionNotice icon="ti-alert" onRetry={ticketSection.reload}>{ticketSection.error}</SectionNotice>
          ) : (ticketSection.data?.items || []).length === 0 ? (
            <SectionNotice icon="ti-ticket">This student has not raised any support tickets.</SectionNotice>
          ) : (
            <div className="sup-tickets data-table-page">
              <div className="students-table-container" style={{ overflowX: 'auto' }}>
                <table className="students-table sup-table">
                  <thead>
                    <tr><th>Ticket ID</th><th>Source</th><th>Issue</th><th>Assigned To</th><th>Tag</th><th>Status</th><th>Raised On</th><th>Last Message At</th></tr>
                  </thead>
                  <tbody>
                    {ticketSection.data.items.map((ticket) => (
                      <tr key={ticket.id}>
                        <td className="sup-code">{ticket.ticketCode ? <Link to={ticketPath(ticket)} title="Open this ticket in Support">{ticket.ticketCode}</Link> : '—'}</td>
                        <td><SourceIcon source={ticket.channel} /></td>
                        <td className="sup-preview"><span title={ticket.title}>{ticket.title}</span></td>
                        <td>{ticket.assigneeId ? ticket.assigneeName : <span className="sup-muted">Unassigned</span>}</td>
                        <td>{ticket.tag && ticket.tag !== 'None' ? <span className="sup-tag">{tagLabel(ticket.tag)}</span> : <span className="sup-muted">—</span>}</td>
                        <td><StatusChip status={ticket.status} reopenedAt={ticket.reopenedAt} /></td>
                        <td className="sup-nowrap">{fmtTicketTime(ticket.createdAt) || '—'}</td>
                        <td className="sup-nowrap">{fmtTicketTime(ticket.lastMessageAt || ticket.updatedAt) || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {ticketSection.data.meta.totalPages > 1 ? (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '14px' }}>
                  <span style={{ fontSize: '13px', color: 'var(--muted)' }}>Page {ticketPage} of {ticketSection.data.meta.totalPages} · {ticketSection.data.meta.total} in all</span>
                  <span style={{ display: 'flex', gap: '8px' }}>
                    <button type="button" className="cd-btn cd-btn-ghost" disabled={ticketPage <= 1} onClick={() => setTicketPage((n) => Math.max(1, n - 1))}>Previous</button>
                    <button type="button" className="cd-btn cd-btn-ghost" disabled={ticketPage >= ticketSection.data.meta.totalPages} onClick={() => setTicketPage((n) => n + 1)}>Next</button>
                  </span>
                </div>
              ) : null}
            </div>
          )}
          <p style={{ margin: '14px 0 0', fontSize: '12px', color: '#868e96' }}>Tickets a student chose to raise anonymously are not listed here.</p>
        </div>
      )}

      {/* ═══ Activity Tab ═══ */}
      {activeTab === 'activity' && (
        <div style={boxStyle}>
          <h4 style={{ margin: '0 0 20px 0', color: 'var(--ink)' }}><Icon className="ti ti-time" /> Recent Activity</h4>
          {activitySection.loading ? (
            <SectionNotice icon="ti-reload">Loading activity…</SectionNotice>
          ) : activitySection.error ? (
            <SectionNotice icon="ti-alert" onRetry={activitySection.reload}>{activitySection.error}</SectionNotice>
          ) : (activitySection.data || []).length === 0 ? (
            <SectionNotice icon="ti-time">No activity recorded for this student yet.</SectionNotice>
          ) : (
            <>
              {groupActivityByDate(activitySection.data || []).map((group) => (
                <section key={group.key} data-testid={`activity-group-${group.key}`} style={{ marginBottom: 18 }}>
                  <h5 style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '0 0 2px', padding: '6px 12px', borderRadius: 8, background: 'var(--bg)', color: 'var(--brand-ink-deep)', fontSize: '12.5px', fontWeight: 700, letterSpacing: '0.2px' }}>
                    {group.label}
                    <span style={{ color: 'var(--muted)', fontWeight: 500 }}>{group.items.length}</span>
                  </h5>
                  {group.items.map((item, index) => {
                    const meta = ACTIVITY_META[item.type] || { icon: 'ti-time', color: '#64748b' };
                    const timeOnly = group.key === 'today' || group.key === 'yesterday';
                    return (
                      <div key={`${item.type}-${item.at}-${index}`} style={{ display: 'flex', gap: '14px', alignItems: 'flex-start', padding: '12px 0', borderBottom: index === group.items.length - 1 ? 0 : '1px solid var(--panel-soft)' }}>
                        <span style={{ width: 34, height: 34, borderRadius: '50%', background: `${meta.color}1a`, color: themedInk(meta.color), display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                          <Icon className={`ti ${meta.icon}`} />
                        </span>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontWeight: 600, color: 'var(--ink)', fontSize: '14px' }}>{item.detail}</div>
                          {item.title ? <div style={{ color: 'var(--muted)', fontSize: '13px' }}>{item.title}</div> : null}
                        </div>
                        <span style={{ fontSize: '12px', color: '#868e96', whiteSpace: 'nowrap' }} title={fmtDateTime(item.at)}>
                          {timeOnly ? formatInstitute(item.at, { hour: 'numeric', minute: '2-digit' }) : fmtDateTime(item.at)}
                        </span>
                      </div>
                    );
                  })}
                </section>
              ))}
              <p style={{ margin: '14px 0 0', fontSize: '12px', color: '#868e96' }}>The latest enrollments, exam and quiz attempts, campus check-ins and feedback on record.</p>
            </>
          )}
        </div>
      )}

      {/* ═══ Mentor Tab ═══ */}
      {activeTab === 'mentor' && (
        <div style={{ ...boxStyle, padding: '25px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '25px' }}>
            <h4 style={{ margin: 0, color: 'var(--ink)' }}><Icon className="ti ti-user" /> Assigned Mentor</h4>
            <div style={{ display: 'flex', gap: '8px' }}>
              {canRemoveMentor && mentors?.current ? (
                <button type="button" className="cd-btn cd-btn-ghost" disabled={mentorSaving} onClick={removeMentor}>
                  <Icon className="ti ti-close" /> Remove Mentor
                </button>
              ) : null}
              {canChangeMentor && mentors && !mentorPickerOpen ? (
                <button type="button" className="cd-btn cd-btn-primary" disabled={mentorSaving} onClick={() => setMentorPickerOpen(true)}>
                  <Icon className="ti ti-pencil" /> {mentors.current ? 'Change Mentor' : 'Assign Mentor'}
                </button>
              ) : null}
            </div>
          </div>
          {mentorPickerOpen ? (
            <MentorPicker currentMentorId={mentors?.current?.mentor?.id} busy={mentorSaving} onPick={assignMentor} onCancel={() => setMentorPickerOpen(false)} />
          ) : null}
          {!mentors && mentorSection.loading ? (
            <SectionNotice icon="ti-reload">Loading mentor…</SectionNotice>
          ) : !mentors && mentorSection.error ? (
            <SectionNotice icon="ti-alert" onRetry={mentorSection.reload}>{mentorSection.error}</SectionNotice>
          ) : !mentors ? null : (
            <>
              {mentors.current ? <MentorCard mapping={mentors.current} /> : <SectionNotice icon="ti-user">No mentor is assigned to this student.</SectionNotice>}
              {mentors.previous.length > 0 ? (
                <div style={{ marginTop: '22px' }}>
                  <h5 style={{ color: 'var(--muted)', fontSize: '13px', textTransform: 'uppercase', fontWeight: 600, margin: '0 0 10px' }}>Previous Mentors</h5>
                  {mentors.previous.map((mapping) => <MentorCard key={mapping.mappingId} mapping={mapping} muted />)}
                </div>
              ) : null}
            </>
          )}
        </div>
      )}

      {/* ═══ App Settings Tab ═══ */}
      {activeTab === 'app-settings' && (
        <div style={boxStyle}>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', justifyContent: 'space-between', gap: '12px 16px', marginBottom: '16px' }}>
            <div style={{ flex: '1 1 260px' }}>
              <h4 style={{ margin: '0 0 4px', color: 'var(--ink)' }}><Icon className="ti ti-settings" /> Student App Settings</h4>
              <p style={{ margin: 0, fontSize: '13px', color: 'var(--muted)' }}>What the student has chosen under My Profile in the mobile app. Only the student can change these.</p>
            </div>
            {canLoginAttempts && candidate.mobile ? (
              <Link className="legacy-btn legacy-btn-default" to={`/login-attempts?search=${encodeURIComponent(candidate.mobile)}`}><Icon className="ti ti-key" /> See Login Attempts</Link>
            ) : null}
          </div>
          {appSettingsSection.error ? (
            <SectionNotice icon="ti-alert" onRetry={appSettingsSection.reload}>{appSettingsSection.error}</SectionNotice>
          ) : !appSettingsSection.data ? (
            <SectionNotice icon="ti-reload">Loading app settings…</SectionNotice>
          ) : (
            <>
              <AppSettings settings={appSettingsSection.data} />
              <p style={{ margin: 0, padding: '14px 0 0', borderTop: '1px solid var(--line)', fontSize: '12px', color: 'var(--muted)' }}>Dark Mode and Show Focus Timer are saved only on the student's phone, so they can't be shown here.</p>
            </>
          )}
        </div>
      )}
      {activeTab === 'app-settings' && !appSettingsSection.error && appSettingsSection.data ? <SignedInDevices devices={appSettingsSection.data.devices} /> : null}
    </div>
  );
}
