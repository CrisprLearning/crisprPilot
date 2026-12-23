import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, apiError, apiErrorMessage } from '../lib/api';
import { getStudent360, getStudentCourses, getStudentProfile } from '../lib/studentViewApi';
import useDebouncedValue from '../hooks/useDebouncedValue';
import Icon from '../components/Icon';
import { TileSkeletons } from '../components/SummaryTile';
import SearchBar from '../components/SearchBar';
import StateBlock from '../components/StateBlock';
import StudentParentLinks from '../components/StudentParentLinks';
import AddFollowUpTaskButton from '../components/tasks/AddFollowUpTaskButton';
import AtRiskLine from '../components/atrisk/AtRiskLine';
import { StudentScholarships } from '../components/ScholarshipPanels';
import { formatPhone } from '../lib/phone';
import { useToast } from '../lib/toast';
import { loadDisplayFont } from '../lib/displayFont';
import StudentEngagement from '../components/engagement/StudentEngagement';
import DppPractice from '../components/engagement/DppPractice';
import { AttendanceCalendar, LecturesWatchedCard, ProgressReportsCard, RecentScoresCard } from '../components/engagement/Student360Extras';
import StudentProgressReports from '../components/progressReports/StudentProgressReports';
import CachedPhoto from '../components/CachedPhoto';
import { usePermission } from '../lib/userStore';
import { PERMS } from '../lib/permissions';

loadDisplayFont();

/**
 * Student 360 — a 360° performance view for a single student (?id=).
 *
 * Everything shown comes from the API: people/student-view/profile,
 * /student-360 and /courses, plus what the student sees of themself in the
 * mobile app (/engagement: streak, rings, rank, badges, insights) and the
 * rest of the parent portal's view (/course-progress, /progress-reports,
 * recent scores, the attendance calendar). With no ?id the page asks for a student.
 * ?id is the student's numeric id; a candidate key (older links carry one)
 * is looked up and swapped for the id. An id or key that matches nobody
 * says so, naming what was searched for.
 */

// ── Small primitives ───────────────────────────────────────────────────────

// Fires once when the element scrolls into view, so charts animate on entry.
// Under reduced-motion (or no IntersectionObserver) it reports "in view"
// immediately and the CSS disables the transitions — final state, no motion.
function useInView(options) {
  const ref = useRef(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce || !('IntersectionObserver' in window)) { setInView(true); return; }
    const io = new IntersectionObserver(
      ([e]) => { if (e.isIntersecting) { setInView(true); io.disconnect(); } },
      options || { threshold: 0.25 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return [ref, inView];
}

function Card({ title, icon, action, children, className = '', style }) {
  return (
    <section className={`s360-card ${className}`} style={style}>
      {(title || action) && (
        <header className="s360-card-head">
          <h3>
            {icon && <Icon className={`fa ${icon}`} />}
            {title}
          </h3>
          {action}
        </header>
      )}
      <div className="s360-card-body">{children}</div>
    </section>
  );
}

function Donut({ value, size = 150, stroke = 14, label, sub }) {
  const [ref, inView] = useInView();
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const offset = inView ? c - (value / 100) * c : c;
  return (
    <>
      <div className="s360-donut" ref={ref} style={{ width: size, height: size }}>
        <svg width={size} height={size}>
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--line)" strokeWidth={stroke} />
          <circle
            className="s360-donut-prog"
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke="url(#s360grad)"
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={c}
            strokeDashoffset={offset}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
          />
          <defs>
            <linearGradient id="s360grad" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#2e9da1" />
              <stop offset="100%" stopColor="var(--brand-ink)" />
            </linearGradient>
          </defs>
        </svg>
        <div className="s360-donut-center">
          <strong>{value}%</strong>
          {label && <span>{label}</span>}
        </div>
      </div>
      {sub && <p className="s360-donut-sub">{sub}</p>}
    </>
  );
}

function BarChart({ data, labels, height = 160, color = '#005f73' }) {
  const [ref, inView] = useInView();
  const max = Math.max(...data, 1);
  return (
    <div className="s360-bars" ref={ref} style={{ height }}>
      {data.map((v, i) => (
        <div className="s360-bar-col" key={i}>
          <div className="s360-bar-track">
            <div
              className="s360-bar-fill"
              style={{
                height: inView ? `${(v / max) * 100}%` : '0%',
                transitionDelay: `${i * 0.04}s`,
                background: color,
                '--bar': color,
              }}
              title={`${v}`}
            >
              <span className="s360-bar-val">{v}</span>
            </div>
          </div>
          {labels && <span className="s360-bar-label">{labels[i]}</span>}
        </div>
      ))}
    </div>
  );
}

function LineChart({ points, height = 180, width = 460 }) {
  const max = Math.max(...points.map((p) => p.percentile));
  const min = Math.min(...points.map((p) => p.percentile));
  const range = Math.max(max - min, 1);
  const pad = 28;
  const innerW = width - pad * 2;
  const innerH = height - pad * 2;
  const coords = points.map((p, i) => {
    const x = pad + (i / (points.length - 1)) * innerW;
    const y = pad + innerH - ((p.percentile - min) / range) * innerH;
    return [x, y];
  });
  const path = coords.map((c, i) => `${i === 0 ? 'M' : 'L'}${c[0]},${c[1]}`).join(' ');
  const area = `${path} L${coords[coords.length - 1][0]},${pad + innerH} L${coords[0][0]},${pad + innerH} Z`;
  const [ref, inView] = useInView();
  return (
    <svg
      ref={ref}
      className={`s360-line${inView ? ' s360-line-in' : ''}`}
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="xMidYMid meet"
    >
      <defs>
        <linearGradient id="s360area" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#2e9da1" stopOpacity="0.28" />
          <stop offset="100%" stopColor="#2e9da1" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path className="s360-line-area" d={area} fill="url(#s360area)" />
      <path className="s360-line-path" d={path} pathLength="1" fill="none" stroke="var(--brand-ink)" strokeWidth="2.5" strokeLinejoin="round" />
      {coords.map((c, i) => (
        <g className="s360-line-pt" style={{ animationDelay: `${0.55 + i * 0.08}s` }} key={i}>
          <circle cx={c[0]} cy={c[1]} r="4.5" fill="#fff" stroke="var(--brand-ink)" strokeWidth="2.5" />
          <text x={c[0]} y={c[1] - 12} textAnchor="middle" className="s360-line-val">
            {points[i].percentile}
          </text>
          <text x={c[0]} y={height - 8} textAnchor="middle" className="s360-line-label">
            {points[i].label}
          </text>
          <title>{points[i].name}</title>
        </g>
      ))}
    </svg>
  );
}

// ── Student typeahead ───────────────────────────────────────────────────────
// Searches the live candidate list (debounced) and emits the picked student.
function StudentSearch({ onSelect }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [highlight, setHighlight] = useState(-1);
  const debounced = useDebouncedValue(query);
  const boxRef = useRef(null);

  // Close on outside click.
  useEffect(() => {
    function onDown(e) {
      if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false);
    }
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, []);

  // Fetch on debounced query.
  useEffect(() => {
    const q = debounced.trim();
    if (q.length < 2) { setResults([]); setLoading(false); setError(false); return; }
    let cancelled = false;
    setLoading(true);
    setError(false);
    api
      .get('/admin/people/candidate/list', { params: { searchKey: q, page: 1, size: 8, sortBy: 'name' } })
      .then((res) => {
        if (cancelled) return;
        const list = res?.data?.data || [];
        setResults(
          list.map((c) => ({
            id: c.id,
            key: c.candidateKey,
            name: c.name,
            email: c.email,
            phone: formatPhone(c, 'communicationMobile') || formatPhone(c, 'registeredMobile') || formatPhone(c, 'mobile'),
            avatar: c.photo,
          }))
        );
        setHighlight(-1);
      })
      .catch(() => { if (!cancelled) { setResults([]); setError(true); } })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [debounced]);

  function pick(student) {
    onSelect(student);
    setQuery(student.name || '');
    setOpen(false);
  }

  function onKeyDown(e) {
    if (!open || !results.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setHighlight((h) => Math.min(h + 1, results.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHighlight((h) => Math.max(h - 1, 0)); }
    else if (e.key === 'Enter' && highlight >= 0) { e.preventDefault(); pick(results[highlight]); }
    else if (e.key === 'Escape') { setOpen(false); }
  }

  const showDropdown = open && debounced.trim().length >= 2;

  return (
    <div className="s360-search" ref={boxRef}>
      <SearchBar
        value={query}
        onChange={(text) => { setQuery(text); setOpen(true); }}
        onClear={() => { setQuery(''); setResults([]); }}
        placeholder="Search a student by name, email or phone…"
        onFocus={() => setOpen(true)}
        onKeyDown={onKeyDown}
      />
      {showDropdown && (
        <div className="s360-search-menu">
          {loading && <div className="s360-search-state"><Icon className="fa fa-spinner fa-spin" /> Searching…</div>}
          {!loading && error && <div className="s360-search-state">Couldn't reach the server. Try again.</div>}
          {!loading && !error && results.length === 0 && (
            <div className="s360-search-state">No students match “{debounced.trim()}”.</div>
          )}
          {!loading && results.map((r, i) => (
            <button
              type="button"
              key={r.id}
              className={`s360-search-item${i === highlight ? ' active' : ''}`}
              onMouseEnter={() => setHighlight(i)}
              onClick={() => pick(r)}
            >
              <CachedPhoto
                src={r.avatar}
                className="s360-search-avatar"
                fallback={<span className="s360-search-avatar s360-search-avatar-fallback">{(r.name || '?').charAt(0).toUpperCase()}</span>}
              />
              <span className="s360-search-meta">
                <strong>{r.name || 'Unnamed'}</strong>
                <small>{r.email || r.phone || r.key || r.id}</small>
              </span>
              <span className="s360-search-pick">View <Icon className="fa fa-arrow-right" /></span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ── Page ────────────────────────────────────────────────────────────────────
const MONTHS_SHOWN = 8;
const pct = (score, max) => (max > 0 ? Math.round(Math.max(0, Math.min(100, (score / max) * 100))) : null);

export default function Student360Page() {
  const showToast = useToast();
  const { canAny } = usePermission();
  const [photoOpen, setPhotoOpen] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const rawId = (searchParams.get('id') || '').trim();
  const selectedId = /^\d+$/.test(rawId) ? rawId : '';
  // A ?id that is not a number is taken as a candidate key and looked up.
  const lookupKey = selectedId ? '' : rawId;
  const [lookupFailed, setLookupFailed] = useState(''); // why the key could not be looked up, '' while fine
  const [missing, setMissing] = useState('');           // the id or key that matches no student

  // { profile, s360, courses } for the student behind ?id.
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [exporting, setExporting] = useState(false);
  const engagementRef = useRef(null); // the "On the app" read, for the season shown

  const handleSelect = useCallback((student) => {
    setSearchParams((sp) => {
      const next = new URLSearchParams(sp);
      next.set('id', String(student.id));
      return next;
    }, { replace: false });
  }, [setSearchParams]);

  // Turn a candidate key into the student's id, keeping the URL the page was opened with out of history.
  useEffect(() => {
    setLookupFailed('');
    if (!lookupKey) return undefined;
    let cancelled = false;
    setMissing('');
    api
      .get('/admin/people/candidate/list', { params: { searchKey: lookupKey, page: 1, size: 20, sortBy: 'name' } })
      .then((res) => {
        if (cancelled) return;
        const match = (res?.data?.data || []).find((c) => String(c.candidateKey || '').toLowerCase() === lookupKey.toLowerCase());
        if (!match) { setMissing(lookupKey); return; }
        setSearchParams((sp) => {
          const next = new URLSearchParams(sp);
          next.set('id', String(match.id));
          return next;
        }, { replace: true });
      })
      .catch((err) => { if (!cancelled) setLookupFailed(apiErrorMessage(err, 'Could not look up this student.')); });
    return () => { cancelled = true; };
  }, [lookupKey, attempt, setSearchParams]);

  useEffect(() => {
    setData(null);
    setError('');
    engagementRef.current = null;
    if (!selectedId) { setLoading(false); return undefined; }
    let cancelled = false;
    setLoading(true);
    setMissing('');
    Promise.all([getStudentProfile(selectedId), getStudent360(selectedId), getStudentCourses(selectedId)])
      .then(([profile, s360, courses]) => {
        if (cancelled) return;
        setData({ profile: profile || {}, s360: s360 || {}, courses: Array.isArray(courses) ? courses : [] });
      })
      .catch((err) => {
        if (cancelled) return;
        const { status, code, message } = apiError(err, 'Could not load this student.');
        // Nobody has this id: say so on the page instead of offering a retry.
        if (status === 404 || code === 'not_found') { setMissing(selectedId); return; }
        setError(message);
        showToast('error', 'Load Error', message);
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [selectedId, attempt, showToast]);

  // Subtle reveal-on-scroll: fade + lift each tile as it enters the viewport.
  useEffect(() => {
    const els = document.querySelectorAll(
      '.student360-page .s360-card, .student360-page .s360-kpi'
    );
    if (!els.length) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce || !('IntersectionObserver' in window)) {
      els.forEach((el) => el.classList.add('s360-in'));
      return;
    }
    els.forEach((el) => el.classList.add('s360-reveal'));
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => {
          if (e.isIntersecting) {
            e.target.classList.add('s360-in');
            io.unobserve(e.target);
          }
        });
      },
      { threshold: 0.12, rootMargin: '0px 0px -40px 0px' }
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [data, loading, error]);

  const profile = data?.profile;
  const s360 = data?.s360;
  const overall = s360?.overall || {};
  const tiles = s360?.summary || {};
  const attendance = s360?.attendance || {};
  const subjects = s360?.subjects || [];
  const courses = data?.courses || [];
  const parents = profile?.parents || [];

  // Exams with a percentile, oldest first, for the trend line.
  const examPoints = useMemo(
    () => (s360?.lastTests || []).filter((t) => t.percentile != null).slice().reverse()
      .map((t, i) => ({ name: t.name, label: `T${i + 1}`, percentile: t.percentile })),
    [s360]
  );
  // Quizzes with a known total, oldest first, as a percentage of the paper.
  const quizBars = useMemo(
    () => (s360?.examTrend || []).map((q) => ({ name: q.name, value: pct(q.score, q.max) })).filter((q) => q.value != null),
    [s360]
  );
  // Months of the academic year so far, oldest first.
  const months = useMemo(
    () => (attendance.months || []).filter((m) => m.total > 0).slice(0, MONTHS_SHOWN).reverse(),
    [attendance.months]
  );
  const yearPresent = (attendance.months || []).reduce((sum, m) => sum + (m.present || 0), 0);
  const yearTotal = (attendance.months || []).reduce((sum, m) => sum + (m.total || 0), 0);

  const lastPoint = examPoints[examPoints.length - 1];
  const examDelta = examPoints.length > 1 ? lastPoint.percentile - examPoints[examPoints.length - 2].percentile : null;
  const avgPercentile = examPoints.length
    ? Math.round(examPoints.reduce((sum, p) => sum + p.percentile, 0) / examPoints.length)
    : null;

  const name = profile?.name || '—';

  async function exportReport() {
    if (!data || exporting) return;
    setExporting(true);
    try {
      const { default: exportStudent360Report } = await import('../components/student360Report/exportStudent360Report');
      await exportStudent360Report({ candidateId: Number(selectedId), ...data, engagement: engagementRef.current });
      showToast('success', 'Report ready', `The Student 360 report for ${name} has been downloaded.`);
    } catch (err) {
      showToast('error', 'Export failed', apiErrorMessage(err, 'Could not build the PDF report.'));
    } finally {
      setExporting(false);
    }
  }
  const canSeeReportRuns = canAny([PERMS.PROGRESS_REPORTS_VIEW, PERMS.PROGRESS_REPORTS_OWN_VIEW]);
  const phone = formatPhone(profile, 'communicationMobile') || formatPhone(profile, 'registeredMobile');

  return (
    <div className="student360-page">

      {/* Header */}
      <div className="s360-pagehead">
        <div className="s360-pagehead-title">
          <span className="s360-pagehead-icon"><Icon className="fa fa-user-circle-o" /></span>
          <div>
            <h2>Student 360</h2>
            <p>A complete view of the student's preparation, performance and engagement.</p>
          </div>
        </div>
        <div className="s360-pagehead-actions">
          <StudentSearch onSelect={handleSelect} />
          {data && (
            <button type="button" className="s360-btn-ghost" onClick={exportReport} disabled={exporting} title="Download an A4 PDF report of this student">
              <Icon className={`fa ${exporting ? 'fa-spinner fa-spin' : 'fa-download'}`} /> {exporting ? 'Preparing PDF…' : 'Export report'}
            </button>
          )}
        </div>
      </div>

      {!rawId && (
        <Card>
          <div className="is-plain"><StateBlock icon="ti-search" title="No student selected">Search for a student above to see their Student 360.</StateBlock></div>
        </Card>
      )}

      {rawId && missing === rawId && (
        <Card>
          <div className="is-plain">
            <StateBlock error title="Student not found">No student has the {selectedId ? 'ID' : 'ID or candidate key'} “{rawId}”. The link may be out of date, or the student may not be among those you can see. Search by name, email or phone above to open a student.</StateBlock>
          </div>
        </Card>
      )}

      {lookupKey && !missing && !lookupFailed && (
        <Card>
          <div className="s360-search-state" style={{ padding: '48px 16px', textAlign: 'center' }}>
            <Icon className="fa fa-spinner fa-spin" /> Looking up student “{lookupKey}”…
          </div>
        </Card>
      )}

      {lookupKey && lookupFailed && (
        <Card>
          <div className="is-plain"><StateBlock error title="Could not load the student" onRetry={() => setAttempt((n) => n + 1)}>{lookupFailed}</StateBlock></div>
        </Card>
      )}

      {selectedId && loading && <TileSkeletons count={5} />}
      {selectedId && loading && (
        <Card>
          <div className="s360-search-state" style={{ padding: '48px 16px', textAlign: 'center' }}>
            <Icon className="fa fa-spinner fa-spin" /> Loading student…
          </div>
        </Card>
      )}

      {selectedId && !loading && error && (
        <Card>
          <div className="is-plain"><StateBlock error title="Could not load the student" onRetry={() => setAttempt((n) => n + 1)}>{error}</StateBlock></div>
        </Card>
      )}

      {data && (
        <>
          {/* Row 1 — Profile hero + headline stats */}
          <div className="s360-grid s360-grid-hero">
            <Card className="s360-hero">
              <div className="s360-hero-top">
                {profile.photo ? (
                  <button
                    type="button"
                    className="s360-avatar-btn"
                    onClick={() => setPhotoOpen(true)}
                    title="View photo"
                    aria-label={`View ${name}'s photo`}
                  >
                    <CachedPhoto
                      className="s360-avatar"
                      src={profile.photo}
                      alt={name}
                      fallback={<span className="s360-avatar s360-avatar-empty">{name.charAt(0).toUpperCase()}</span>}
                    />
                    <span className="s360-avatar-zoom"><Icon className="fa fa-search-plus" /></span>
                  </button>
                ) : (
                  <span className="s360-avatar s360-avatar-empty">{name.charAt(0).toUpperCase()}</span>
                )}
                <div className="s360-hero-id">
                  <h3>
                    <Link className="s360-name-link" to={`/candidate-detail?id=${encodeURIComponent(profile.id || selectedId)}`} title="Open the candidate's details">{name}</Link>
                  </h3>
                  <span className="s360-id-chip">{profile.candidateKey || profile.id}</span>
                  <ul className="s360-contact">
                    <li><Icon className="fa fa-phone" /> {phone || '—'}</li>
                  </ul>
                  <AddFollowUpTaskButton entity={{ type: 'student', id: Number(selectedId), label: name }} showToast={showToast} />
                  <AtRiskLine candidateId={Number(selectedId)} />
                </div>
                {tiles.aspiration && (
                  <div className="s360-goal-chip">
                    <span>Goal</span>
                    <strong>{tiles.aspiration}</strong>
                  </div>
                )}
              </div>

              <div className="s360-journey">
                <div className="s360-journey-head s360-parents-head">
                  <h4><Icon className="fa fa-users" /> Parents</h4>
                  <StudentParentLinks key={profile.id} candidateId={profile.id} studentName={name} parents={parents} notify={showToast} />
                </div>
              </div>

              <StudentScholarships key={`scholarships-${profile.id}`} candidateId={profile.id} title="Scholarships and fee concessions" />
            </Card>

            {/* Performance across the latest exams */}
            <Card className="s360-progress-card">
              {overall.testsCounted > 0 ? (
                <Donut
                  value={overall.performance}
                  label={overall.label}
                  sub={`Performance across the last ${overall.testsCounted} test${overall.testsCounted === 1 ? '' : 's'}`}
                />
              ) : null}
              <p className="s360-progress-note">{overall.summary}</p>
            </Card>
          </div>

          {/* Row 2 — Headline KPI tiles */}
          <div className="s360-kpis">
            <KpiTile
              icon="fa-bullseye"
              tint="#005f73"
              value={tiles.strikeRateFrom > 0 ? `${tiles.strikeRate}%` : '—'}
              label="Strike Rate"
              sub={tiles.strikeRateFrom > 0 ? `${tiles.strikeRateFrom} quiz${tiles.strikeRateFrom === 1 ? '' : 'zes'}` : undefined}
            />
            <KpiTile
              icon="fa-line-chart"
              tint="#28c76f"
              value={tiles.averageScoreFrom > 0 ? `${tiles.averageScore} / ${tiles.averageScoreBase}` : '—'}
              label="Avg Quiz Score"
            />
            <KpiTile
              icon="fa-history"
              tint="#7367f0"
              value={Number(tiles.pyqSolved || 0).toLocaleString()}
              label="PYQ Solved"
              sub={tiles.pyqSolvedFrom ? `of ${Number(tiles.pyqSolvedFrom).toLocaleString()}` : undefined}
            />
            <KpiTile
              icon="fa-check-square-o"
              tint="#2e9da1"
              value={attendance.tracked ? `${attendance.percent}%` : '—'}
              label="Attendance (30 days)"
              sub={attendance.tracked && attendance.percentDelta ? `${attendance.percentDelta > 0 ? '+' : ''}${attendance.percentDelta}%` : undefined}
            />
            <KpiTile
              icon="fa-star-o"
              tint="#ff9f43"
              value={tiles.strongSubject || '—'}
              label="Strong Subject"
              sub={tiles.strongSubject ? `${tiles.strongSubjectPercentage}%` : undefined}
            />
          </div>

          {/* What the student sees in the mobile app */}
          <StudentEngagement candidateId={Number(selectedId)} firstName={name.split(' ')[0] || 'The student'} onLoaded={(e) => { engagementRef.current = e; }} />

          {/* Daily practice (DPP) chapters, as in the app's Practice tab */}
          <DppPractice key={`dpp-${selectedId}`} candidateId={Number(selectedId)} studentName={name} />

          <div className="se-section">
            <div>
              <h3>Academics</h3>
              <p>Scores, courses, lectures watched and the reports sent home, as on the parent portal</p>
            </div>
          </div>

          {/* Row 3 — Subjects + Courses */}
          <div className="s360-grid s360-grid-2">
            <Card title="Subject Averages" icon="fa-pie-chart" action={<span className="s360-muted">Last 5 quizzes each</span>}>
              {subjects.length === 0 ? (
                <p className="s360-attend-note">No quiz reports yet.</p>
              ) : (
                <ul className="s360-courses">
                  {subjects.map((subject) => (
                    <li key={subject.name}>
                      <span className="s360-course-icon course"><Icon className="fa fa-book" /></span>
                      <div className="s360-course-meta">
                        <span className="s360-course-name">{subject.name}</span>
                        <div className="s360-progress-bar">
                          <div style={{ width: `${subject.percent}%` }} />
                        </div>
                      </div>
                      <span className="s360-course-pct">{subject.percent}%</span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card title="Courses & Test Series" icon="fa-graduation-cap" action={<span className="s360-count-chip">{courses.length} enrolled</span>}>
              {courses.length === 0 ? (
                <p className="s360-attend-note">No active enrollments.</p>
              ) : (
                <ul className="s360-courses">
                  {courses.map((c) => {
                    const type = c.type === 'test-series' ? 'series' : 'course';
                    return (
                      <li key={c.id}>
                        <span className={`s360-course-icon ${type}`}>
                          <Icon className={`fa ${type === 'series' ? 'fa-tasks' : 'fa-book'}`} />
                        </span>
                        <div className="s360-course-meta">
                          <span className="s360-course-name">{c.name}</span>
                          {/* Where the access came from: "Batch · Order #624", or Granted when nothing was paid. */}
                          {c.source ? (
                            <span className="s360-muted" style={{ display: 'block', fontSize: 12, margin: '-2px 0 6px' }} data-testid={`s360-course-source-${c.id}`}>
                              {c.source}{c.source === 'Granted' && c.viaBatch ? ' through a batch' : ''}
                              {c.order ? (
                                <>{' · '}<a href={`/orders?order=${c.order.source}:${c.order.id}`} target="_blank" rel="noopener noreferrer" title="Open the order that paid for this access">Order #{c.order.number}</a></>
                              ) : null}
                            </span>
                          ) : null}
                          <div className="s360-progress-bar">
                            <div style={{ width: `${Number(c.progress) || 0}%` }} />
                          </div>
                        </div>
                        <span className="s360-course-pct">{Number(c.progress) || 0}%</span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>
          </div>

          {/* Lectures watched + progress reports (parent portal) */}
          <div className="s360-grid s360-grid-2">
            <LecturesWatchedCard candidateId={Number(selectedId)} />
            {/* Staff who work with progress reports also see the console-made ones, and can make one. */}
            {canSeeReportRuns
              ? <StudentProgressReports key={selectedId} candidateId={Number(selectedId)} studentName={profile?.name || ''} />
              : <ProgressReportsCard candidateId={Number(selectedId)} />}
          </div>

          {/* Row 4 — Quiz scores + Exam percentile */}
          <div className="s360-grid s360-grid-2">
            <Card
              title="Quiz Scores"
              icon="fa-bar-chart"
              action={<span className="s360-muted">Last {quizBars.length} quiz{quizBars.length === 1 ? '' : 'zes'}, % of total</span>}
            >
              {quizBars.length === 0 ? (
                <p className="s360-attend-note">No quiz reports yet.</p>
              ) : (
                <BarChart data={quizBars.map((q) => q.value)} labels={quizBars.map((_, i) => `${i + 1}`)} />
              )}
            </Card>

            <Card
              title="Exam Performance"
              icon="fa-trophy"
              action={examDelta != null ? (
                <span className={`s360-delta ${examDelta >= 0 ? 'up' : 'down'}`}>
                  <Icon className={`fa fa-arrow-${examDelta >= 0 ? 'up' : 'down'}`} /> {Math.abs(examDelta)}
                </span>
              ) : null}
            >
              {examPoints.length === 0 ? (
                <p className="s360-attend-note">No completed exams yet.</p>
              ) : (
                <>
                  {examPoints.length > 1 && <LineChart points={examPoints} />}
                  <div className="s360-mock-foot">
                    <span>Latest: <strong>{lastPoint.percentile}%ile</strong></span>
                    <span>Best: <strong>{Math.max(...examPoints.map((m) => m.percentile))}%ile</strong></span>
                    <span>Avg: <strong>{avgPercentile}%ile</strong></span>
                    {overall.rank != null && <span>Latest rank: <strong>#{overall.rank}{overall.batchStrength ? ` of ${overall.batchStrength}` : ''}</strong></span>}
                  </div>
                </>
              )}
            </Card>
          </div>

          {/* Recent quiz scores (parent portal) */}
          <div className="s360-grid">
            <RecentScoresCard quizzes={s360.quizzes || []} />
          </div>

          {/* Row 5 — Attendance */}
          <Card
            title="Class Attendance"
            icon="fa-check-square-o"
            action={attendance.tracked && yearTotal > 0 ? <span className="s360-count-chip">{Math.round((yearPresent / yearTotal) * 100)}% this year</span> : null}
          >
            {!attendance.tracked ? (
              <p className="s360-attend-note">Attendance is not tracked for this student.</p>
            ) : (
              <div className="s360-attend">
                {months.length > 0 && (
                  <BarChart
                    data={months.map((m) => m.percent)}
                    labels={months.map((m) => String(m.label || '').slice(0, 3))}
                    color="#28c76f"
                    height={150}
                  />
                )}
                <p className="s360-attend-note">
                  Present on <strong>{yearPresent}</strong> of {yearTotal} class days this academic year (bars show % per month).
                </p>
                <AttendanceCalendar attendance={attendance} />
              </div>
            )}
          </Card>

          {/* Photo lightbox */}
          {photoOpen && profile.photo && (
            <PhotoLightbox src={profile.photo} name={name} onClose={() => setPhotoOpen(false)} />
          )}
        </>
      )}
    </div>
  );
}

function PhotoLightbox({ src, name, onClose }) {
  useEffect(() => {
    function onKey(e) { if (e.key === 'Escape') onClose(); }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="s360-lightbox" onClick={onClose} role="dialog" aria-modal="true" aria-label={`${name} photo`}>
      <button type="button" className="s360-lightbox-close" onClick={onClose} aria-label="Close">
        <Icon className="fa fa-times" />
      </button>
      <figure className="s360-lightbox-figure" onClick={(e) => e.stopPropagation()}>
        <CachedPhoto src={src} alt={name} />
        {name && <figcaption>{name}</figcaption>}
      </figure>
    </div>
  );
}

function KpiTile({ icon, tint, value, label, sub }) {
  return (
    <div className="s360-kpi">
      <span className="s360-kpi-icon" style={{ '--kpi-bg': `${tint}1a`, '--kpi-fg': tint, background: `${tint}1a`, color: tint }}>
        <Icon className={`fa ${icon}`} />
      </span>
      <div className="s360-kpi-meta">
        <strong>{value}</strong>
        <span>{label}</span>
      </div>
      {sub && <span className="s360-kpi-sub">{sub}</span>}
    </div>
  );
}
