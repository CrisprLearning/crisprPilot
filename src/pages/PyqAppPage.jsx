import React, { useEffect, useMemo, useState } from 'react';
import DateInput from '../components/DatePicker';
import FilterDropdown from '../components/FilterDropdown';
import Icon from '../components/Icon';
import { TileSkeletons } from '../components/SummaryTile';
import SearchBar from '../components/SearchBar';
import Select from '../components/Select';
import useDebouncedValue from '../hooks/useDebouncedValue';
import { apiError } from '../lib/api';
import { instituteToday } from '../lib/instituteTime';
import { getPyqSummary, listPyqUsers } from '../lib/pyqAppApi';
import './OrdersPage.css';
import './PyqAppPage.css';

// Admissions → PYQ App (crispr-api /api/admin/pyq-app, src/lib/pyqAppApi.js).
// The PYQ app exists to bring in leads: this page shows how many students
// signed up, how many come back each day, how far new students get, and the
// students themselves with their numbers. Read only.

const METRICS = [
  { key: 'newUsers', label: 'New Sign-ups', icon: 'ti-user', tone: 'teal', unit: 'sign-ups' },
  { key: 'activeUsers', label: 'Active Students', icon: 'ti-pulse', tone: 'green', unit: 'students', tracked: true },
  { key: 'signIns', label: 'Sign-ins', icon: 'ti-key', tone: 'orange', unit: 'sign-ins', tracked: true },
  { key: 'testsSubmitted', label: 'Tests Submitted', icon: 'ti-pencil-alt', tone: 'indigo', unit: 'tests' },
];

const STAGES = {
  signed_up: 'Signed up',
  chose_exam: 'Chose an exam',
  started_test: 'Started a test',
  submitted_test: 'Submitted a test',
  returned: 'Came back on another day',
};

const PLATFORMS = { android: 'Android', ios: 'iPhone', web: 'Web', unknown: 'Not known' };
const KINDS = { year: 'Year papers', chapter: 'Chapter tests', weightage: 'Weightage tests', random: 'Random tests' };

const TESTED_OPTIONS = [
  { value: '', label: 'Any Usage' },
  { value: 'yes', label: 'Took a test' },
  { value: 'no', label: 'No test yet' },
];
const SORT_OPTIONS = [
  { value: '', label: 'Newest first' },
  { value: 'last_active', label: 'Last active' },
  { value: 'tests', label: 'Most tests' },
];
const MAX_PAGE_BUTTONS = 5;

const number = (value) => Number(value || 0).toLocaleString('en-IN');
const percent = (part, whole) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

const pad = (value) => String(value).padStart(2, '0');
const iso = (date) => `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
// Dates are plain days: worked out in UTC so no time zone can move them.
const parse = (day) => new Date(`${day}T00:00:00Z`);
const addDays = (day, days) => { const date = parse(day); date.setUTCDate(date.getUTCDate() + days); return iso(date); };
const dayLabel = (day, withYear = false) => parse(day).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC', ...(withYear ? { year: 'numeric' } : {}) });
// A moment on the Indian clock, which is the clock the figures are counted by.
const momentLabel = (value) => (value ? new Date(value).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }) : '—');

function presets(today) {
  const first = `${today.slice(0, 8)}01`;
  const lastMonthEnd = addDays(first, -1);
  return [
    { key: '7', label: 'Last 7 days', from: addDays(today, -6), to: today },
    { key: '30', label: 'Last 30 days', from: addDays(today, -29), to: today },
    { key: 'month', label: 'This month', from: first, to: today },
    { key: 'last', label: 'Last month', from: `${lastMonthEnd.slice(0, 8)}01`, to: lastMonthEnd },
    { key: '90', label: 'Last 90 days', from: addDays(today, -89), to: today },
  ];
}

function pageNumbers(current, total) {
  const end = Math.min(total, Math.max(1, current - Math.floor(MAX_PAGE_BUTTONS / 2)) + MAX_PAGE_BUTTONS - 1);
  const start = Math.max(1, end - MAX_PAGE_BUTTONS + 1);
  return Array.from({ length: end - start + 1 }, (_, index) => start + index);
}

// "+919876543210" as "+91 98765 43210".
function mobileLabel(mobile) {
  const match = /^\+91(\d{5})(\d{5})$/.exec(mobile || '');
  return match ? `+91 ${match[1]} ${match[2]}` : (mobile || '—');
}

// How the range compares with the same number of days before it.
function Trend({ now, before }) {
  if (!before) return <span className="pq-trend">{now ? 'Nothing in the days before' : 'No change'}</span>;
  const change = Math.round(((now - before) / before) * 100);
  if (change === 0) return <span className="pq-trend">Same as the days before</span>;
  return (
    <span className={`pq-trend ${change > 0 ? 'is-up' : 'is-down'}`}>
      <Icon className={`ti ${change > 0 ? 'ti-arrow-up' : 'ti-arrow-down'}`} /> {Math.abs(change)}% vs the days before ({number(before)})
    </span>
  );
}

// One column per day of the range, for the chosen figure.
function DailyChart({ daily, metric }) {
  const highest = Math.max(1, ...daily.map((day) => day[metric.key]));
  const dense = daily.length > 31;
  return (
    <section className="pq-panel pq-daily">
      <div className="pq-panel-head">
        <h3>{metric.label} Day By Day</h3>
        <span className="pq-panel-note">Highest in a day: {number(highest === 1 && !daily.some((day) => day[metric.key]) ? 0 : highest)}</span>
      </div>
      <div className={`pq-columns ${dense ? 'is-dense' : ''}`} role="list">
        {daily.map((day, index) => {
          const value = day[metric.key];
          const title = `${dayLabel(day.day, true)}: ${number(value)} ${metric.unit}`;
          // In a long range only the first day of each week is named.
          const named = !dense || index % 7 === 0;
          return (
            <div key={day.day} className="pq-column" role="listitem" title={title} aria-label={title}>
              {!dense ? <span className="pq-column-total">{value ? number(value) : ''}</span> : null}
              <div className="pq-bar-well"><span className="pq-bar" style={{ height: value ? `${Math.max((value / highest) * 100, 3)}%` : '0' }} /></div>
              <span className="pq-column-day">{named ? dayLabel(day.day) : ''}</span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function Funnel({ funnel }) {
  const signedUp = funnel.find((stage) => stage.stage === 'signed_up')?.users || 0;
  return (
    <section className="pq-panel">
      <div className="pq-panel-head">
        <h3>How Far New Students Got</h3>
        <span className="pq-panel-note">Of the {number(signedUp)} who signed up in these days</span>
      </div>
      {signedUp === 0 ? <p className="pq-none">Nobody signed up in these days.</p> : (
        <ol className="pq-funnel">
          {funnel.map((stage) => (
            <li key={stage.stage}>
              <div className="pq-line">
                <span>{STAGES[stage.stage] || stage.stage}</span>
                <span className="pq-count">{number(stage.users)} <em>{percent(stage.users, signedUp)}%</em></span>
              </div>
              <div className="pq-meter" role="img" aria-label={`${STAGES[stage.stage] || stage.stage}: ${percent(stage.users, signedUp)}% of sign-ups`}>
                <span style={{ width: `${stage.users ? Math.max(percent(stage.users, signedUp), 1.5) : 0}%` }} />
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

// A short list of name, count and share, as bars.
function Breakdown({ title, note, rows, empty }) {
  const whole = rows.reduce((sum, row) => sum + row.value, 0);
  return (
    <section className="pq-panel">
      <div className="pq-panel-head"><h3>{title}</h3>{note ? <span className="pq-panel-note">{note}</span> : null}</div>
      {rows.length === 0 ? <p className="pq-none">{empty}</p> : (
        <ul className="pq-funnel">
          {rows.map((row) => (
            <li key={row.key}>
              <div className="pq-line"><span>{row.label}</span><span className="pq-count">{number(row.value)} <em>{percent(row.value, whole)}%</em></span></div>
              <div className="pq-meter" role="img" aria-label={`${row.label}: ${percent(row.value, whole)}%`}><span style={{ width: `${Math.max(percent(row.value, whole), 1.5)}%` }} /></div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function ExamsTable({ exams }) {
  return (
    <section className="pq-panel">
      <div className="pq-panel-head"><h3>By Exam</h3><span className="pq-panel-note">Tests are those submitted in these days</span></div>
      {exams.length === 0 ? <p className="pq-none">No exam has been chosen or tested yet.</p> : (
        <table className="pq-exams">
          <thead><tr><th>Exam</th><th>Chosen by</th><th>Tests</th><th>Students tested</th></tr></thead>
          <tbody>
            {exams.map((exam) => (
              <tr key={exam.slug}><td>{exam.name}</td><td>{number(exam.chosenBy)}</td><td>{number(exam.testsSubmitted)}</td><td>{number(exam.testTakers)}</td></tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

// The students who signed up: the leads. Follows the page's range unless "Everyone" is chosen.
function Students({ range, exams }) {
  const [scope, setScope] = useState('range');
  const [search, setSearch] = useState('');
  const searchKey = useDebouncedValue(search).trim();
  const [exam, setExam] = useState('');
  const [tested, setTested] = useState('');
  const [sort, setSort] = useState('joined');
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(20);
  const [result, setResult] = useState({ rows: [], total: 0, lastPage: 1 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  const from = scope === 'range' ? range.from : '';
  const to = scope === 'range' ? range.to : '';

  useEffect(() => { setPage(1); }, [searchKey, from, to]);

  useEffect(() => {
    if (scope === 'range' && (!from || !to)) return undefined;
    const controller = new AbortController();
    setLoading(true);
    setError('');
    listPyqUsers({ from, to, q: searchKey, exam, tested, sort, page, perPage: size }, { signal: controller.signal })
      .then((data) => { setResult(data); setLoading(false); })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setError(apiError(err, 'The students could not be loaded.').message);
        setLoading(false);
      });
    return () => controller.abort();
  }, [scope, from, to, searchKey, exam, tested, sort, page, size, reloadKey]);

  const examOptions = [{ value: '', label: 'All Exams' }, ...exams.map((item) => ({ value: item.slug, label: item.name }))];
  const { rows, total, lastPage } = result;
  const showingStart = total === 0 ? 0 : (page - 1) * size + 1;
  const showingEnd = Math.min(page * size, total);
  const filtered = searchKey || exam || tested;

  return (
    <section className="pq-students">
      <div className="pq-students-head">
        <h3>Students</h3>
        <div className="pq-presets" role="group" aria-label="Which students">
          <button type="button" className={scope === 'range' ? 'is-on' : ''} aria-pressed={scope === 'range'} onClick={() => setScope('range')}>Joined in these days</button>
          <button type="button" className={scope === 'all' ? 'is-on' : ''} aria-pressed={scope === 'all'} onClick={() => setScope('all')}>Everyone</button>
        </div>
      </div>

      <div className="filter-bar">
        <SearchBar value={search} onChange={setSearch} placeholder="Search by name or mobile number..." />
        <FilterDropdown label="All Exams" value={exam} options={examOptions} ariaLabel="Filter by exam" onChange={(value) => { setExam(value); setPage(1); }} />
        <FilterDropdown label="Any Usage" value={tested} options={TESTED_OPTIONS} ariaLabel="Filter by usage" onChange={(value) => { setTested(value); setPage(1); }} />
        <FilterDropdown label="Newest first" value={sort === 'joined' ? '' : sort} options={SORT_OPTIONS} ariaLabel="Sort by" onChange={(value) => { setSort(value || 'joined'); setPage(1); }} />
      </div>

      <div className="students-table-container">
        <table className="students-table">
          <thead>
            <tr><th>Student</th><th>Mobile</th><th>Joined</th><th>Last Active</th><th>Days Active</th><th>Tests</th><th>Exams</th><th>Phone</th></tr>
          </thead>
          <tbody>
            {loading ? (
              [...Array(6)].map((_, index) => (
                <tr key={index}>{[...Array(8)].map((__, cell) => <td key={cell}><div className="skeleton-line skeleton-short" /></td>)}</tr>
              ))
            ) : error ? (
              <tr><td colSpan={8}>
                <div className="empty-state" role="alert">
                  <Icon className="ti ti-alert" />
                  <h3>Could not load the students</h3>
                  <p>{error}</p>
                  <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setReloadKey((key) => key + 1)}><Icon className="ti ti-reload" /> Retry</button>
                </div>
              </td></tr>
            ) : rows.length === 0 ? (
              <tr><td colSpan={8}>
                <div className="empty-state">
                  <Icon className="ti ti-user" />
                  <h3>No students found</h3>
                  <p>{filtered ? 'Nothing matches the search and filters.' : scope === 'range' ? 'Nobody signed up in these days.' : 'Nobody has signed up to the app yet.'}</p>
                </div>
              </td></tr>
            ) : rows.map((row) => (
              <tr key={row.id}>
                <td><div className="student-name">{row.name || <span className="pq-faint">No name given</span>}</div></td>
                <td>
                  <a className="name-link pq-mobile" href={`tel:${row.mobile}`}>{mobileLabel(row.mobile)}</a>
                  <a className="pq-whatsapp" href={`https://wa.me/${String(row.mobile || '').replace(/\D/g, '')}`} target="_blank" rel="noopener noreferrer" title="Open a WhatsApp chat" aria-label={`WhatsApp ${row.name || row.mobile}`}><Icon className="ti ti-comment-alt" /></a>
                </td>
                <td>{momentLabel(row.joinedAt)}</td>
                <td>{row.lastActiveOn ? dayLabel(row.lastActiveOn, true) : <span className="pq-faint">Not seen since</span>}</td>
                <td>{number(row.activeDays)}</td>
                <td>
                  {number(row.testsSubmitted)}
                  {row.lastTestAt ? <div className="pq-sub">last {momentLabel(row.lastTestAt)}</div> : null}
                </td>
                <td>{row.exams.length ? row.exams.join(', ') : <span className="pq-faint">None chosen</span>}</td>
                <td>
                  {row.platform ? (PLATFORMS[row.platform] || row.platform) : <span className="pq-faint">—</span>}
                  {row.appVersion ? <div className="pq-sub">v{row.appVersion}</div> : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {!loading && !error && rows.length > 0 ? (
          <div className="pagination-container">
            <div className="pagination-info">
              <span>Showing {showingStart} to {showingEnd} of {number(total)}</span>
              <Select className="page-size-select" aria-label="Rows per page" value={size} onChange={(event) => { setSize(Number(event.target.value)); setPage(1); }}>
                {[10, 20, 50, 100].map((option) => <option key={option} value={option}>{`Show ${option}`}</option>)}
              </Select>
            </div>
            <div className="pagination-controls">
              <button type="button" className="pagination-btn" disabled={page === 1} onClick={() => setPage(page - 1)}><Icon className="ti ti-angle-left" /> Previous</button>
              {pageNumbers(page, lastPage).map((item) => (
                <button key={item} type="button" className={`pagination-btn ${item === page ? 'active' : ''}`} onClick={() => setPage(item)}>{item}</button>
              ))}
              <button type="button" className="pagination-btn" disabled={page === lastPage} onClick={() => setPage(page + 1)}>Next <Icon className="ti ti-angle-right" /></button>
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}

export default function PyqAppPage() {
  const today = instituteToday();
  const quick = useMemo(() => presets(today), [today]);
  const [range, setRange] = useState({ from: quick[1].from, to: quick[1].to });
  const [metricKey, setMetricKey] = useState('newUsers');
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!range.from || !range.to) return undefined;
    const controller = new AbortController();
    setLoading(true);
    setError('');
    getPyqSummary(range, { signal: controller.signal })
      .then((data) => { setSummary(data); setLoading(false); })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setError(apiError(err, 'The PYQ app figures could not be loaded.').message);
        setLoading(false);
      });
    return () => controller.abort();
  }, [range, reloadKey]);

  const activePreset = quick.find((item) => item.from === range.from && item.to === range.to)?.key;
  const metric = METRICS.find((item) => item.key === metricKey) || METRICS[0];

  return (
    <section className="pyq-app-page data-table-page">
      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="ti ti-mobile" /></span>
          <div>
            <h2>PYQ App</h2>
            <p>How the Crispr PYQ app is bringing students in: who signed up, who comes back each day, how far they get, and their numbers to follow up.</p>
          </div>
        </div>
      </div>

      <div className="pq-filters">
        <div className="pq-presets" role="group" aria-label="Quick ranges">
          {quick.map((item) => (
            <button key={item.key} type="button" className={activePreset === item.key ? 'is-on' : ''} aria-pressed={activePreset === item.key} onClick={() => setRange({ from: item.from, to: item.to })}>{item.label}</button>
          ))}
        </div>
        <label className="co-date-filter">From
          <DateInput type="date" value={range.from} max={range.to || today} onChange={(event) => setRange((current) => ({ ...current, from: event.target.value }))} aria-label="From date" />
        </label>
        <label className="co-date-filter">To
          <DateInput type="date" value={range.to} min={range.from || undefined} max={today} onChange={(event) => setRange((current) => ({ ...current, to: event.target.value }))} aria-label="To date" />
        </label>
      </div>

      {error ? (
        <div className="empty-state" role="alert">
          <Icon className="ti ti-alert" />
          <h3>Could not load the figures</h3>
          <p>{error}</p>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setReloadKey((key) => key + 1)}><Icon className="ti ti-reload" /> Retry</button>
        </div>
      ) : null}

      {!error && !summary && loading ? <TileSkeletons count={METRICS.length} /> : null}

      {!error && summary ? (
        <div className={loading ? 'pq-body is-loading' : 'pq-body'} aria-busy={loading}>
          <div className="pq-tiles" role="group" aria-label="Figures of these days. Choose one to chart it.">
            {METRICS.map((item) => (
              <button key={item.key} type="button" className={`pq-tile ${item.key === metric.key ? 'is-on' : ''}`} aria-pressed={item.key === metric.key} onClick={() => setMetricKey(item.key)} data-testid={`pq-tile-${item.key}`}>
                <span className={`pq-tile-icon ${item.tone}`}><Icon className={`ti ${item.icon}`} /></span>
                <span className="pq-tile-info">
                  <strong>{number(summary.range[item.key])}</strong>
                  <span className="pq-tile-label">{item.label}</span>
                  <Trend now={summary.range[item.key]} before={summary.previous[item.key]} />
                </span>
              </button>
            ))}
          </div>

          <dl className="pq-now">
            <div><dt>Active today</dt><dd>{number(summary.active.today)}</dd></div>
            <div><dt>Active in 7 days</dt><dd>{number(summary.active.last7Days)}</dd></div>
            <div><dt>Active in 30 days</dt><dd>{number(summary.active.last30Days)}</dd></div>
            <div><dt>All students</dt><dd>{number(summary.totals.users)}</dd></div>
            <div><dt>Have taken a test</dt><dd>{number(summary.totals.usersWithTests)} <em>{percent(summary.totals.usersWithTests, summary.totals.users)}%</em></dd></div>
            <div><dt>Tests so far</dt><dd>{number(summary.totals.testsSubmitted)}</dd></div>
          </dl>

          <DailyChart daily={summary.daily} metric={metric} />

          <div className="pq-grid">
            <Funnel funnel={summary.funnel} />
            <ExamsTable exams={summary.exams} />
            <Breakdown
              title="Phones"
              note="Students active in these days"
              empty="Nobody was active in these days."
              rows={summary.platforms.map((item) => ({ key: item.platform, label: PLATFORMS[item.platform] || item.platform, value: item.users }))}
            />
            <Breakdown
              title="Kinds Of Test"
              note="Tests submitted in these days"
              empty="No test was submitted in these days."
              rows={summary.testKinds.map((item) => ({ key: item.kind, label: KINDS[item.kind] || item.kind, value: item.tests }))}
            />
          </div>

          <div className="pq-notes">
            <p>
              <Icon className="ti ti-info-alt" />{' '}
              {summary.trackedSince
                ? <>Sign-ins and active students are counted from <strong>{dayLabel(summary.trackedSince, true)}</strong>; days before that show none. Sign-ups and tests go back to the start.</>
                : <>No sign-in or activity has been counted yet. They are counted from the day this page was installed; sign-ups and tests go back to the start.</>}
            </p>
            <p>A student is active on a day they open the app while signed in. A sign-in is a one-time code verified; students stay signed in, so there are fewer sign-ins than active students. The app can also be used without an account, and those visits are not counted. Days are Indian calendar days.</p>
            {summary.totals.pendingDeletion > 0 ? <p>{number(summary.totals.pendingDeletion)} deleted account{summary.totals.pendingDeletion === 1 ? ' is' : 's are'} waiting to be removed and {summary.totals.pendingDeletion === 1 ? 'is' : 'are'} left out of the students below.</p> : null}
          </div>
        </div>
      ) : null}

      {!error && summary ? <Students range={range} exams={summary.exams} /> : null}
    </section>
  );
}
