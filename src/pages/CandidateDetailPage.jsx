import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import ToastRegion from '../components/ToastRegion';
import Avatar from '../components/Avatar';
import OrderPaymentsCard from '../components/OrderPaymentsCard';
import { orderStateMeta, statusMeta, summarizeOrder } from '../lib/paymentsModel';
import { apiError } from '../lib/api';
import { usePermission } from '../lib/userStore';
import {
  getCandidateEnrollments, getCandidateProfile, getStudent360, getStudentCoursePayments,
  getStudentCourses, getStudentProfile, getStudentProgressReports, toOrdersAndPayments,
} from '../lib/studentViewApi';
import Icon from '../components/Icon';

/* ── Helpers ── */
function fmtDate(ts) {
  if (!ts) return '—';
  return new Date(ts * 1000).toLocaleDateString('en-IN', { year: 'numeric', month: 'short', day: 'numeric' });
}
function getValidityStatus(validUntil) {
  if (!validUntil) return 'UNKNOWN';
  const d = Math.ceil((validUntil - Date.now() / 1000) / 86400);
  if (d < 0) return 'EXPIRED';
  if (d <= 30) return 'EXPIRING SOON';
  return 'ACTIVE';
}
function getScoreColor(pct) {
  if (pct >= 75) return '#28a745';
  if (pct >= 50) return '#ffc107';
  return '#dc3545';
}

const INR = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

function courseTypeIcon(type) {
  const t = String(type || '').toLowerCase();
  if (t.includes('test')) return 'ti-write';
  if (t.includes('bundle')) return 'ti-package';
  if (t.includes('live')) return 'ti-video-camera';
  return 'ti-book';
}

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

// 'YYYY-MM-DD' → UNIX seconds at local noon.
function dateToSec(value) {
  if (!value) return null;
  const ms = new Date(`${String(value).slice(0, 10)}T12:00:00`).getTime();
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
}

// The id of the student to show: ?id=, or (for links made before the page
// took an id) the student the list page left in localStorage.
function storedStudentId() {
  try {
    const stored = window.localStorage.getItem('selectedStudent');
    if (!stored) return '';
    window.localStorage.removeItem('selectedStudent');
    const id = Number(JSON.parse(stored)?.id);
    return Number.isInteger(id) && id > 0 ? String(id) : '';
  } catch {
    return '';
  }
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

const boxStyle = { background: 'white', border: '1px solid #e9ecef', borderRadius: '8px', padding: '20px' };

function SectionNotice({ icon = 'ti-info-alt', children, onRetry }) {
  return (
    <div style={{ textAlign: 'center', padding: '40px', color: '#6c757d' }}>
      <Icon className={`ti ${icon}`} style={{ fontSize: '48px', opacity: 0.3 }} />
      <p style={{ marginTop: '15px' }}>{children}</p>
      {onRetry ? (
        <button type="button" className="cd-btn cd-btn-ghost" onClick={onRetry}><Icon className="ti ti-reload" /> Retry</button>
      ) : null}
    </div>
  );
}

function EnrolledCourseCard({ en, order, payments }) {
  const v = validityMeta(en.validFrom, en.validUntil);
  const progress = Math.min(100, Math.max(0, Number(en.progress) || 0));
  const os = order ? summarizeOrder(order, payments) : null;
  const osMeta = os ? orderStateMeta(os.state) : null;
  return (
    <div className={`cd-course is-${v.tone}`}>
      <div className="cd-course-head">
        <div className="cd-course-badge"><Icon className={`ti ${courseTypeIcon(en.courseType)}`} /></div>
        <div className="cd-course-title">
          <h3>{en.courseName}</h3>
          <div className="cd-course-chips">
            {en.courseCode ? <span className="cd-chip"><Icon className="ti ti-bookmark" /> {en.courseCode}</span> : null}
            <span className="cd-chip"><Icon className="ti ti-tag" /> {en.courseType}</span>
            <span className={`cd-status is-${v.tone}`}>
              <span className="cd-status-dot" /> {v.status}
            </span>
          </div>
        </div>
      </div>

      <div className="cd-course-body">
        <div className="cd-course-main">
          {/* Progress */}
          <div className="cd-block">
            <div className="cd-block-head">
              <span className="cd-block-title"><Icon className="ti ti-bar-chart" /> Learning progress</span>
              <span className="cd-progress-pct">{progress}<small>%</small></span>
            </div>
            <div className="cd-progress-track" role="progressbar" aria-valuenow={progress} aria-valuemin="0" aria-valuemax="100">
              <div className="cd-progress-fill" style={{ width: `${progress}%` }} />
            </div>
            <div className="cd-stats">
              <div className="cd-stat">
                <Icon className="ti ti-layers" />
                <div>
                  <div className="cd-stat-value">{dash(en.done)} <span>/ {dash(en.total)}</span></div>
                  <div className="cd-stat-label">{en.unitLabel} completed</div>
                </div>
              </div>
            </div>
          </div>

          {/* Validity */}
          <div className="cd-block">
            <div className="cd-block-head">
              <span className="cd-block-title"><Icon className="ti ti-calendar" /> Validity period</span>
              <span className={`cd-validity-left is-${v.tone}`}>{v.label}</span>
            </div>
            <div className="cd-validity-track">
              <div className="cd-validity-fill" style={{ width: `${v.elapsedPct}%` }} />
            </div>
            <div className="cd-validity-dates">
              <span><small>Starts</small>{fmtDate(en.validFrom)}</span>
              <span><small>Ends</small>{fmtDate(en.validUntil)}</span>
            </div>
          </div>
        </div>

        {/* Payment */}
        {os && (
          <aside className="cd-course-aside">
            <div className="cd-pay-head">
              <span className="cd-block-title"><Icon className="ti ti-credit-card" /> Payment</span>
              <span className={`cd-pay-method is-${order.paymentMode.toLowerCase()}`}>{order.paymentMode === 'INSTALLMENTS' ? 'Installments' : 'Full'}</span>
            </div>
            <div className="cd-pay-amount">
              <small>Paid so far</small>
              <strong>{INR(os.paid)}</strong>
              <span className={`cd-pay-state is-${osMeta.tone}`}><span className="cd-status-dot" /> {osMeta.label}</span>
            </div>
            <div className="cd-pay-track" title={`${os.paidPct}% of order settled`}>
              <div className={`cd-pay-track-fill is-${osMeta.tone}`} style={{ width: `${os.paidPct}%` }} />
            </div>
            <dl className="cd-pay-rows">
              <div><dt>Order</dt><dd className="is-strong">{order.orderNumber}</dd></div>
              <div><dt>Order total</dt><dd>{INR(os.total)}</dd></div>
              <div><dt>Outstanding</dt><dd className={os.outstanding > 0 ? (os.state === 'overdue' ? 'is-bad' : 'is-warn') : 'is-good'}>{INR(os.outstanding)}</dd></div>
              <div className="cd-pay-sep" />
              {os.nextDue ? (
                <div>
                  <dt>{os.nextDue.status === 'overdue' ? 'Overdue' : 'Next due'}</dt>
                  <dd className={os.nextDue.status === 'overdue' ? 'is-bad' : 'is-strong'}>{fmtDate(os.nextDue.dueDate)} · {INR(os.nextDue.amount)}</dd>
                </div>
              ) : (
                <div><dt>{order.paymentMode === 'INSTALLMENTS' ? 'Installments' : 'Payments'}</dt><dd className="is-good">{os.rows.filter((p) => p.status === 'paid').length}/{os.rows.length} settled</dd></div>
              )}
              {os.overdue.length > 1 ? <div><dt>Overdue items</dt><dd className="is-bad">{os.overdue.length}</dd></div> : null}
            </dl>
          </aside>
        )}
      </div>
    </div>
  );
}

export default function CandidateDetailPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { can } = usePermission();
  const [activeTab, setActiveTab] = useState('profile');
  const [toasts, setToasts] = useState([]);

  const urlId = (searchParams.get('id') || '').trim();
  const [legacyId] = useState(() => (urlId ? '' : storedStudentId()));
  const candidateId = /^\d+$/.test(urlId || legacyId) ? Number(urlId || legacyId) : 0;

  // Old links carried the student in localStorage; put the id in the URL.
  useEffect(() => {
    if (!urlId && legacyId) setSearchParams({ id: legacyId }, { replace: true });
  }, [urlId, legacyId, setSearchParams]);

  const showToast = useCallback((type, title, msg) => {
    const id = Date.now() + Math.random();
    setToasts(c => [...c, { id, type, title, message: msg }]);
    setTimeout(() => setToasts(c => c.filter(t => t.id !== id)), 5000);
  }, []);
  const toastLoadError = useCallback((message) => showToast('error', 'Load Error', message), [showToast]);

  const canFinance = can('studentDetail.finance.view');
  const canEnroll = can('students.enroll');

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
  const load360 = useMemo(() => (candidateId ? () => getStudent360(candidateId) : null), [candidateId]);
  const loadPayments = useMemo(() => (candidateId && canFinance ? () => getStudentCoursePayments(candidateId) : null), [candidateId, canFinance]);
  const loadReports = useMemo(() => (candidateId ? () => getStudentProgressReports(candidateId) : null), [candidateId]);

  const profileSection = useSection(loadProfile, toastLoadError);
  const ready = !!profileSection.data;
  const coursesSection = useSection(ready ? loadCourses : null, toastLoadError);
  const s360Section = useSection(ready ? load360 : null, toastLoadError);
  const paymentsSection = useSection(ready ? loadPayments : null, toastLoadError);
  const reportsSection = useSection(ready ? loadReports : null, toastLoadError);

  const tabs = [
    { key: 'profile', icon: 'ti-user', label: 'Profile' },
    { key: 'courses', icon: 'ti-book', label: 'Enrolled Courses' },
    { key: 'performance', icon: 'ti-bar-chart', label: 'Performance' },
    { key: 'feedbacks', icon: 'ti-comments', label: 'Feedbacks' },
    { key: 'activity', icon: 'ti-time', label: 'Activity' },
    { key: 'mentor', icon: 'ti-user', label: 'Mentor' },
  ];

  const enrolledCourses = useMemo(() => {
    const codeByCatalog = {};
    (coursesSection.data?.enrollments || []).forEach((e) => { codeByCatalog[e.courseId] = e.courseCode; });
    return (coursesSection.data?.courses || []).map((c) => {
      const isSeries = c.type === 'test-series';
      return {
        key: c.id,
        catalogId: c.catalogId,
        courseName: c.name,
        courseCode: codeByCatalog[c.catalogId] || '',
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
    <button onClick={() => navigate('/candidate-profile')} style={{ background: 'white', color: '#006073', border: 'none', padding: '10px 18px', borderRadius: '6px', fontWeight: 600, cursor: 'pointer', fontSize: '14px' }}>
      <Icon className="ti ti-arrow-left" /> Back
    </button>
  );

  if (!candidateId || !profileSection.data) {
    return (
      <div className="container-fluid" style={{ paddingTop: '1%' }}>
        <ToastRegion toasts={toasts} onDismiss={id => setToasts(c => c.filter(t => t.id !== id))} />
        <div style={{ background: 'linear-gradient(135deg, #006073 0%, #004d5c 100%)', color: 'white', padding: '30px', borderRadius: '8px', marginBottom: '30px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <h2 style={{ margin: 0, fontSize: '28px', color: 'white' }}>Student Detail</h2>
          {backButton}
        </div>
        <div style={boxStyle}>
          {!candidateId ? (
            <SectionNotice icon="ti-user">No student selected. Open a student from the Students list.</SectionNotice>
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
    key: profile.candidateKey || row.candidateKey || '',
    name: profile.name || row.name || '—',
    email: profile.email || row.email || '',
    phone: profile.registeredMobile || row.registeredMobile || '',
    altPhone: profile.communicationMobile || row.communicationMobile || '',
    photo: profile.photo || row.photo || null,
  };
  const guardian = (profile.parents || [])[0] || null;
  const s360 = s360Section.data;
  const lastTests = s360?.lastTests || [];
  const sectionValue = (section, value) => (section.loading ? '…' : section.error ? '—' : value);

  return (
    <div className="container-fluid" style={{ paddingTop: '1%' }}>
      <ToastRegion toasts={toasts} onDismiss={id => setToasts(c => c.filter(t => t.id !== id))} />

      {/* ═══ Student Header ═══ */}
      <div style={{ background: 'linear-gradient(135deg, #006073 0%, #004d5c 100%)', color: 'white', padding: '30px', borderRadius: '8px', marginBottom: '30px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '25px' }}>
          <Avatar
            src={candidate.photo}
            name={candidate.name}
            style={{ width: '120px', height: '120px', borderRadius: '50%', border: '4px solid white', objectFit: 'cover' }}
            placeholderStyle={{ width: '120px', height: '120px', borderRadius: '50%', border: '4px solid white', background: 'rgba(255,255,255,0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '36px', fontWeight: 700, color: 'white', flexShrink: 0 }}
          />
          <div style={{ flex: 1 }}>
            <h2 style={{ margin: '0 0 8px 0', fontSize: '28px', color: 'white' }}>{candidate.name}</h2>
            <div style={{ display: 'flex', gap: '20px', marginTop: '10px', fontSize: '14px' }}>
              <span><Icon className="ti ti-id-badge" /> {candidate.key || candidate.id}</span>
              <span><Icon className="ti ti-email" /> {dash(candidate.email)}</span>
              <span><Icon className="ti ti-mobile" /> {dash(candidate.phone)}</span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '20px', marginTop: '20px' }}>
              {[
                { val: sectionValue(coursesSection, enrolledCourses.length), lbl: 'Courses' },
                { val: sectionValue(s360Section, s360?.overall?.testsCounted ? `${s360.overall.performance}%` : '—'), lbl: 'Performance (recent tests)' },
                { val: sectionValue(s360Section, s360?.attendance?.tracked ? `${s360.attendance.percent}%` : '—'), lbl: 'Attendance' },
                { val: canFinance ? sectionValue(paymentsSection, INR(paymentTotals.paid)) : '—', lbl: 'Total Paid' },
              ].map(s => (
                <div key={s.lbl} style={{ background: 'rgba(255,255,255,0.1)', padding: '15px', borderRadius: '8px', textAlign: 'center' }}>
                  <div style={{ fontSize: '28px', fontWeight: 700 }}>{s.val}</div>
                  <div style={{ fontSize: '12px', opacity: 0.9 }}>{s.lbl}</div>
                </div>
              ))}
            </div>
          </div>
          <div>{backButton}</div>
        </div>
      </div>

      {/* ═══ Tab Navigation ═══ */}
      <div style={{ display: 'flex', gap: 0, marginBottom: '25px', borderBottom: '2px solid #e9ecef' }}>
        {tabs.map(t => (
          <button key={t.key} onClick={() => setActiveTab(t.key)} style={{ padding: '15px 30px', background: 'transparent', border: 'none', borderBottom: `3px solid ${activeTab === t.key ? '#006073' : 'transparent'}`, cursor: 'pointer', fontSize: '15px', fontWeight: 600, color: activeTab === t.key ? '#006073' : '#6c757d', transition: 'all 0.2s' }}>
            <Icon className={`ti ${t.icon}`} style={{ marginRight: '6px' }} />{t.label}
          </button>
        ))}
      </div>

      {/* ═══ Profile Tab ═══ */}
      {activeTab === 'profile' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '20px' }}>
          {[
            { title: 'Personal Information', icon: 'ti-user', fields: [
              { label: 'Full Name', value: candidate.name },
              { label: 'Date of Birth', value: profile.dob },
              { label: 'Gender', value: profile.gender },
              { label: 'Place', value: profile.place },
              { label: 'Joined On', value: profile.joinedOn ? fmtDate(dateToSec(profile.joinedOn)) : null },
            ]},
            { title: 'Contact Information', icon: 'ti-email', fields: [
              { label: 'Email', value: candidate.email },
              { label: 'Registered Mobile', value: candidate.phone },
              { label: 'Communication Mobile', value: candidate.altPhone },
              { label: 'Address', value: profile.address },
            ]},
            { title: 'Educational Background', icon: 'ti-book', fields: [
              { label: 'Current Class', value: profile.classOfStudy },
              { label: 'School/College', value: profile.lastInstitution },
              { label: 'Board', value: profile.board },
              { label: 'Year of Passing', value: profile.yearOfPassing },
              { label: 'Aspiration', value: profile.aspiration },
            ]},
            { title: 'Parent Information', icon: 'ti-user', fields: [
              { label: "Father's Name", value: profile.fatherName },
              { label: "Mother's Name", value: profile.motherName },
              { label: 'Guardian', value: guardian ? [guardian.name, guardian.relation].filter(Boolean).join(' · ') : null },
              { label: 'Guardian Phone', value: guardian?.mobile ? `${guardian.countryCode || ''} ${guardian.mobile}`.trim() : null },
            ]},
          ].map(card => (
            <div key={card.title} style={boxStyle}>
              <h5 style={{ color: '#006073', margin: '0 0 15px 0', fontSize: '16px', fontWeight: 600, borderBottom: '2px solid #e9ecef', paddingBottom: '10px' }}>
                <Icon className={`ti ${card.icon}`} style={{ marginRight: '8px' }} />{card.title}
              </h5>
              {card.fields.map(f => (
                <div key={f.label} style={{ marginBottom: '15px' }}>
                  <div style={{ fontSize: '12px', color: '#6c757d', fontWeight: 600, textTransform: 'uppercase' }}>{f.label}</div>
                  <div style={{ fontSize: '14px', color: '#333', marginTop: '4px' }}>{dash(f.value)}</div>
                </div>
              ))}
            </div>
          ))}
        </div>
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
                    <div className="cd-orders-tile"><small>Total billed</small><strong>{INR(paymentTotals.billed)}</strong></div>
                    <div className="cd-orders-tile is-good"><small>Paid so far</small><strong>{INR(paymentTotals.paid)}</strong></div>
                    <div className={`cd-orders-tile ${paymentTotals.overdueCount ? 'is-bad' : paymentTotals.outstanding > 0 ? 'is-warn' : 'is-good'}`}>
                      <small>Outstanding{paymentTotals.overdueCount ? ` · ${paymentTotals.overdueCount} overdue` : ''}</small>
                      <strong>{INR(paymentTotals.outstanding)}</strong>
                    </div>
                    <div className={`cd-orders-tile ${paymentTotals.nextDue ? `is-${statusMeta(paymentTotals.nextDue.status).tone}` : ''}`}>
                      <small>{paymentTotals.nextDue?.status === 'overdue' ? 'Overdue since' : 'Next due'}</small>
                      <strong>{paymentTotals.nextDue ? `${fmtDate(paymentTotals.nextDue.dueDate)} · ${INR(paymentTotals.nextDue.amount)}` : 'Nothing pending'}</strong>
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

          <div className="cd-courses-head">
            <h4><Icon className="ti ti-book" /> Enrolled courses</h4>
            {!coursesSection.loading && !coursesSection.error ? (
              <span>{enrolledCourses.length} course{enrolledCourses.length === 1 ? '' : 's'}</span>
            ) : null}
          </div>
          {coursesSection.loading ? (
            <div style={boxStyle}><SectionNotice icon="ti-reload">Loading courses…</SectionNotice></div>
          ) : coursesSection.error ? (
            <div style={boxStyle}><SectionNotice icon="ti-alert" onRetry={coursesSection.reload}>{coursesSection.error}</SectionNotice></div>
          ) : enrolledCourses.length === 0 ? (
            <div style={boxStyle}><SectionNotice icon="ti-book">No active enrollments.</SectionNotice></div>
          ) : enrolledCourses.map((en) => (
            <EnrolledCourseCard
              key={en.key}
              en={en}
              order={canFinance ? orderByCatalog[en.catalogId] : null}
              payments={payments}
            />
          ))}
        </div>
      )}

      {/* ═══ Performance Tab ═══ */}
      {activeTab === 'performance' && (
        <>
          <div style={{ display: 'flex', gap: '20px' }}>
            {/* Course Progress */}
            <div style={{ ...boxStyle, flex: 1, marginBottom: '20px' }}>
              <h4 style={{ margin: '0 0 20px 0', color: '#333' }}><Icon className="ti ti-bar-chart" /> Course Progress</h4>
              {coursesSection.loading ? (
                <SectionNotice icon="ti-reload">Loading courses…</SectionNotice>
              ) : coursesSection.error ? (
                <SectionNotice icon="ti-alert" onRetry={coursesSection.reload}>{coursesSection.error}</SectionNotice>
              ) : enrolledCourses.length === 0 ? (
                <SectionNotice icon="ti-book">No active enrollments.</SectionNotice>
              ) : enrolledCourses.map(en => (
                <div key={en.key} style={{ marginBottom: '20px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', marginBottom: '8px' }}>
                    <span>{en.courseName}</span>
                    <span><strong>{en.progress}%</strong></span>
                  </div>
                  <div style={{ height: '12px', background: '#e9ecef', borderRadius: '6px', overflow: 'hidden' }}>
                    <div style={{ height: '100%', background: 'linear-gradient(90deg, #006073 0%, #00a8cc 100%)', borderRadius: '6px', width: `${en.progress}%` }}></div>
                  </div>
                </div>
              ))}
            </div>

            {/* Exam Results */}
            <div style={{ ...boxStyle, flex: 1, marginBottom: '20px' }}>
              <h4 style={{ margin: '0 0 20px 0', color: '#333' }}><Icon className="ti ti-clipboard" /> Recent Exam Results</h4>
              {s360Section.loading ? (
                <SectionNotice icon="ti-reload">Loading results…</SectionNotice>
              ) : s360Section.error ? (
                <SectionNotice icon="ti-alert" onRetry={s360Section.reload}>{s360Section.error}</SectionNotice>
              ) : lastTests.length === 0 ? (
                <SectionNotice icon="ti-clipboard">No completed tests yet.</SectionNotice>
              ) : lastTests.map(r => {
                const pct = r.max > 0 ? Math.round(Math.max(0, Math.min(100, (r.score / r.max) * 100))) : null;
                return (
                  <div key={r.id} style={{ background: '#f8f9fa', borderRadius: '6px', padding: '15px', marginBottom: '12px', borderLeft: '4px solid #006073' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '10px' }}>
                      <div style={{ fontWeight: 600, color: '#333' }}>{r.name}</div>
                      <div style={{ fontSize: '20px', fontWeight: 700, color: pct == null ? '#6c757d' : getScoreColor(pct) }}>{pct == null ? '—' : `${pct}%`}</div>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '10px', fontSize: '12px' }}>
                      <div style={{ textAlign: 'center' }}><span style={{ fontWeight: 600 }}>{dash(r.score)}/{dash(r.max)}</span><div style={{ fontSize: '11px', color: '#6c757d' }}>Score</div></div>
                      <div style={{ textAlign: 'center' }}><span style={{ fontWeight: 600 }}>{r.rank != null ? `${r.rank}${r.batchStrength ? ` / ${r.batchStrength}` : ''}` : '—'}</span><div style={{ fontSize: '11px', color: '#6c757d' }}>Rank</div></div>
                      <div style={{ textAlign: 'center' }}><span style={{ fontWeight: 600 }}>{dash(r.percentile)}</span><div style={{ fontSize: '11px', color: '#6c757d' }}>Percentile</div></div>
                      <div style={{ textAlign: 'center' }}><span style={{ fontWeight: 600 }}>{r.date ? fmtDate(dateToSec(r.date)) : '—'}</span><div style={{ fontSize: '11px', color: '#6c757d' }}>{dash(r.subject)}</div></div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Progress reports issued for the student */}
          <div style={boxStyle}>
            <h4 style={{ margin: '0 0 20px 0', color: '#333' }}><Icon className="ti ti-files" /> Progress Reports</h4>
            {reportsSection.loading ? (
              <SectionNotice icon="ti-reload">Loading reports…</SectionNotice>
            ) : reportsSection.error ? (
              <SectionNotice icon="ti-alert" onRetry={reportsSection.reload}>{reportsSection.error}</SectionNotice>
            ) : (reportsSection.data || []).length === 0 ? (
              <SectionNotice icon="ti-files">No progress reports issued yet.</SectionNotice>
            ) : (reportsSection.data || []).map((report) => (
              <div key={report.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#f8f9fa', borderRadius: '6px', padding: '12px 15px', marginBottom: '10px' }}>
                <span style={{ fontWeight: 600, color: '#333' }}>{report.title} <small style={{ color: '#6c757d', fontWeight: 400, textTransform: 'uppercase' }}>{report.fileType}</small></span>
                <a className="cd-btn cd-btn-ghost" href={report.url} target="_blank" rel="noopener noreferrer"><Icon className="ti ti-eye" /> Open</a>
              </div>
            ))}
          </div>
        </>
      )}

      {/* ═══ Feedbacks Tab ═══ */}
      {activeTab === 'feedbacks' && (
        <div style={boxStyle}>
          <h4 style={{ margin: '0 0 20px 0', color: '#333' }}><Icon className="ti ti-comments" /> Student Feedback History</h4>
          <SectionNotice icon="ti-comments">Feedback history is not connected to the API yet: there is no endpoint that lists one student's feedback.</SectionNotice>
        </div>
      )}

      {/* ═══ Activity Tab ═══ */}
      {activeTab === 'activity' && (
        <div style={boxStyle}>
          <h4 style={{ margin: '0 0 20px 0', color: '#333' }}><Icon className="ti ti-time" /> Recent Activity</h4>
          <SectionNotice icon="ti-time">Recent activity is not connected to the API yet: there is no endpoint for a student's activity log.</SectionNotice>
        </div>
      )}

      {/* ═══ Mentor Tab ═══ */}
      {activeTab === 'mentor' && (
        <div style={{ ...boxStyle, padding: '25px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '25px' }}>
            <h4 style={{ margin: 0, color: '#333' }}><Icon className="ti ti-user" /> Assigned Mentor</h4>
            <button type="button" disabled title="Mentor assignment is not available yet: the API has no endpoint for it." style={{ background: '#006073', color: 'white', border: 'none', padding: '8px 16px', borderRadius: '4px', cursor: 'not-allowed', opacity: 0.5, fontWeight: 600, fontSize: '13px' }}>
              <Icon className="ti ti-pencil" /> Change Mentor
            </button>
          </div>
          <SectionNotice icon="ti-user">The assigned mentor is not connected to the API yet: there is no endpoint that reads or changes a student's mentor.</SectionNotice>
        </div>
      )}
    </div>
  );
}
