import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import FilterDropdown from '../components/FilterDropdown';
import HeaderActions from '../components/HeaderActions';
import Icon from '../components/Icon';
import { tilesLoading } from '../components/SummaryTile';
import SearchBar from '../components/SearchBar';
import MoreFilters, { FilterField } from '../components/MoreFilters';
import StateBlock from '../components/StateBlock';
import AtRiskStudentDrawer from '../components/atrisk/AtRiskStudentDrawer';
import AtRiskSettingsDrawer from '../components/atrisk/AtRiskSettingsDrawer';
import { apiError } from '../lib/api';
import useSubmitOnce from '../lib/useSubmitOnce';
import { usePermission } from '../lib/userStore';
import { PERMS } from '../lib/permissions';
import { currencySymbol, exportMoneyNote, paiseToRupeesNumber } from '../lib/money';
import { formatPhone } from '../lib/phone';
import { downloadXlsx } from '../lib/xlsxExport';
import {
  LEVEL_LABELS, SIGNALS, SIGNAL_LEVEL_LABELS, STATUS_LABELS, TREND_META,
  exportRadar, formatDay, formatStamp, getRadarOptions, listRadar, refreshRadar, signalFigure,
} from '../lib/atRiskApi';
import './OrdersPage.css';
import '../components/RefundPanels.css';
import '../components/atrisk/atRisk.css';
import './AtRiskRadarPage.css';
import { useToast } from '../lib/toast';

// People → At-Risk Radar. One list that crosses attendance, test scores,
// daily practice, leaves, fee dues and app activity, with a flag somebody
// acts on. See crispr-api docs/AT_RISK_API.md.
const PAGE_SIZE = 25;
const LEVEL_OPTIONS = [
  { value: '', label: 'On the Radar' },
  { value: 'high', label: 'High Risk' },
  { value: 'medium', label: 'Medium Risk' },
  { value: 'low', label: 'Low Risk' },
  { value: 'all', label: 'Every Student' },
];
const STATUS_OPTIONS = [
  { value: '', label: 'Any Flag Status' },
  { value: 'open', label: 'Open (New, Acting, Monitoring)' },
  { value: 'new', label: 'New' },
  { value: 'acting', label: 'Acting' },
  { value: 'monitoring', label: 'Monitoring' },
  { value: 'resolved', label: 'Resolved' },
  { value: 'dismissed', label: 'Dismissed' },
  { value: 'none', label: 'No Flag' },
];
const SIGNAL_OPTIONS = [{ value: '', label: 'Any Signal' }, ...SIGNALS.map((signal) => ({ value: signal.value, label: `${signal.label}: watch or at risk` }))];
const TREND_OPTIONS = [{ value: '', label: 'Any Trend' }, ...Object.entries(TREND_META).map(([value, meta]) => ({ value, label: meta.label }))];

function getPageNumbers(current, total) {
  const pages = [];
  for (let n = Math.max(1, current - 2); n <= Math.min(total, current + 2); n += 1) pages.push(n);
  return pages;
}

export default function AtRiskRadarPage() {
  const showToast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const [options, setOptions] = useState(null);
  const [optionsError, setOptionsError] = useState('');
  const [view, setView] = useState(''); // '' until the options say who is looking
  const [searchInput, setSearchInput] = useState('');
  const [query, setQuery] = useState('');
  const [centreId, setCentreId] = useState('');
  const [batchId, setBatchId] = useState('');
  const [courseId, setCourseId] = useState('');
  const [ownerId, setOwnerId] = useState('');
  const [signal, setSignal] = useState('');
  const [level, setLevel] = useState('');
  const [status, setStatus] = useState('');
  const [trend, setTrend] = useState('');
  const [sort, setSort] = useState({ key: 'severity', dir: 'desc' });
  const [page, setPage] = useState(1);

  const [rows, setRows] = useState([]);
  const [meta, setMeta] = useState({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [openId, setOpenId] = useState(null);
  const [howOpen, setHowOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const refreshOnce = useSubmitOnce();
  const { can } = usePermission();
  const canEditThresholds = can(PERMS.SETTINGS_EDIT);

  const reload = useCallback(() => setReloadKey((n) => n + 1), []);

  const loadOptions = useCallback((signalToken) => getRadarOptions(signalToken ? { signal: signalToken } : {}).then((data) => {
    setOptions(data);
    // A mentor or class teacher starts on their own flags; a manager on everyone.
    setView((current) => current || (data.viewer?.seesAll ? 'all' : 'mine'));
    return data;
  }), []);

  const [optionsKey, setOptionsKey] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setOptionsError('');
    loadOptions(controller.signal).catch((err) => { if (!controller.signal.aborted) setOptionsError(apiError(err, 'Could not load the radar.').message); });
    return () => controller.abort();
  }, [loadOptions, optionsKey]);

  useEffect(() => {
    const timer = window.setTimeout(() => { setQuery(searchInput.trim()); setPage(1); }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  // ?student=6284 opens that student (links from Student 360 and from tasks).
  const linked = searchParams.get('student');
  useEffect(() => {
    if (!linked || !/^\d+$/.test(linked)) return;
    setOpenId(Number(linked));
    setSearchParams((sp) => { const next = new URLSearchParams(sp); next.delete('student'); return next; }, { replace: true });
  }, [linked, setSearchParams]);

  const filters = useMemo(() => ({
    view, centreId, batchId, courseId, ownerId, signal, level, status, trend, q: query,
  }), [view, centreId, batchId, courseId, ownerId, signal, level, status, trend, query]);

  useEffect(() => {
    if (!view) return undefined;
    const controller = new AbortController();
    setLoading(true);
    setLoadError('');
    listRadar({ ...filters, sort: sort.key, dir: sort.dir, page, perPage: PAGE_SIZE }, { signal: controller.signal })
      .then((data) => { setRows(data.rows); setMeta(data.meta); })
      .catch((err) => { if (!controller.signal.aborted) { setRows([]); setLoadError(apiError(err, 'Could not load the radar.').message); } })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [filters, sort, page, view, reloadKey]);

  const viewer = options?.viewer || {};
  const seesFeeAmounts = Boolean(meta.seesFeeAmounts ?? viewer.seesFeeAmounts);
  const summary = meta.summary || {};
  const total = Number(meta.total) || 0;
  const totalPages = Math.max(1, Number(meta.last_page) || Math.ceil(total / PAGE_SIZE) || 1);
  const lastRun = meta.lastRun || options?.lastRun || null;
  const today = options?.today || '';
  const hasFilters = Boolean(centreId || batchId || courseId || ownerId || signal || level || status || trend);

  const tabs = useMemo(() => (viewer.seesAll
    ? [{ value: 'all', label: 'Everyone' }, { value: 'mine', label: 'My Flags' }]
    : [{ value: 'mine', label: 'My Flags' }, { value: 'all', label: 'My Class' }]), [viewer.seesAll]);

  const centreOptions = useMemo(() => [{ value: '', label: 'All Centres' }, ...(options?.centres || []).map((c) => ({ value: String(c.id), label: c.name }))], [options]);
  const batchOptions = useMemo(() => [
    { value: '', label: 'All Batches' },
    ...(options?.batches || []).filter((b) => !centreId || String(b.centreId) === centreId).filter((b) => !courseId || (b.courseIds || []).map(String).includes(courseId))
      .map((b) => ({ value: String(b.id), label: b.name })),
  ], [options, centreId, courseId]);
  const courseOptions = useMemo(() => [{ value: '', label: 'All Courses' }, ...(options?.courses || []).map((c) => ({ value: String(c.id), label: c.title }))], [options]);
  const ownerOptions = useMemo(() => [
    { value: '', label: 'Any Owner' },
    { value: 'unassigned', label: 'Unassigned' },
    ...(options?.owners || []).map((o) => ({ value: o.id, label: o.me ? `${o.name} (me)` : o.name })),
  ], [options]);

  const set = (setter) => (value) => { setter(value); setPage(1); };

  function clearFilters() {
    setCentreId(''); setBatchId(''); setCourseId(''); setOwnerId(''); setSignal(''); setLevel(''); setStatus(''); setTrend(''); setPage(1);
  }

  // A card keeps the centre, batch and course (its count is within them) and replaces the other filters.
  function narrow(apply) {
    setSearchInput(''); setQuery(''); setOwnerId(''); setSignal(''); setLevel(''); setStatus(''); setTrend(''); setPage(1);
    if (apply) apply();
  }

  // A card filters the list to what it counts. Clicking it again clears that.
  const cards = [
    { key: 'high', icon: 'ti-alert', tone: 'red', label: 'High Risk', hint: 'Two or more signals at risk', value: summary.high, on: level === 'high', apply: () => setLevel('high') },
    { key: 'medium', icon: 'ti-eye', tone: 'orange', label: 'Medium Risk', hint: 'One at risk, or two on watch', value: summary.medium, on: level === 'medium', apply: () => setLevel('medium') },
    { key: 'new', icon: 'ti-star', tone: 'indigo', label: 'New This Week', hint: 'Were low a week ago', value: summary.newThisWeek, on: trend === 'new', apply: () => setTrend('new') },
    { key: 'recovered', icon: 'ti-check', tone: 'green', label: 'Recovered', hint: 'Back to low this week', value: summary.recovered, on: trend === 'recovered', apply: () => setTrend('recovered') },
    { key: 'unassigned', icon: 'ti-user', tone: 'teal', label: 'Unassigned', hint: 'Open flags with no owner', value: summary.unassigned, on: ownerId === 'unassigned', apply: () => setOwnerId('unassigned') },
  ];

  function sortBy(key) {
    setSort((current) => (current.key === key ? { key, dir: current.dir === 'desc' ? 'asc' : 'desc' } : { key, dir: key === 'name' || key === 'owner' || key === 'review' ? 'asc' : 'desc' }));
    setPage(1);
  }
  const sortIcon = (key) => (sort.key !== key ? 'ti-exchange-vertical' : sort.dir === 'asc' ? 'ti-arrow-up' : 'ti-arrow-down');
  const Th = ({ id, children, className = '', title }) => (
    <th className={`sortable ${className} ${sort.key === id ? 'active' : ''}`} onClick={() => sortBy(id)} title={title} data-testid={`at-risk-sort-${id}`}>
      {children} <Icon className={`ti sort-icon ${sortIcon(id)}`} />
    </th>
  );

  // Refresh works the radar out now: for the chosen batch, else for everyone the viewer may refresh.
  function refresh() {
    refreshOnce(async (idempotencyKey) => {
      setRefreshing(true);
      try {
        const result = await refreshRadar(batchId, { idempotencyKey });
        showToast('success', 'Radar Refreshed', `${result.students} student${result.students === 1 ? '' : 's'}: ${result.high} high, ${result.medium} medium, ${result.low} low.`);
        loadOptions().catch(() => {});
        reload();
      } catch (err) {
        showToast('error', 'Could Not Refresh', apiError(err, 'Could not refresh the radar.').message);
        throw err;
      } finally {
        setRefreshing(false);
      }
    });
  }

  async function exportExcel() {
    if (exporting) return;
    setExporting(true);
    try {
      const data = await exportRadar({ ...filters, sort: sort.key, dir: sort.dir });
      const amounts = Boolean(data.meta.seesFeeAmounts);
      const heading = [
        'Student', 'Mobile', 'Batch', 'Centre', 'Risk', 'Points', 'Trend',
        'Attendance', 'Attendance %', 'Absences in a Row', 'Test Scores', 'Recent Tests %', 'Batch Average %',
        'Daily Practice', 'Days Practised', 'Leaves', 'Leave Days', 'Fee Dues', ...(amounts ? [`Fee Overdue (${currencySymbol()})`] : []), 'Days Overdue',
        'App Activity', 'Days Inactive', 'Reasons', 'Flag Status', 'Owner', 'Open Since', 'Review Date', 'Closed On', 'Close Reason',
      ];
      const levelOf = (row, key) => SIGNAL_LEVEL_LABELS[row.signals?.[key]?.level || 'na'];
      const num = (value) => (value === null || value === undefined ? '' : value);
      const body = data.rows.map((row) => {
        const s = row.signals || {};
        return [
          row.name, formatPhone(row, 'mobile'), row.batch?.name || '', row.centre?.name || '', LEVEL_LABELS[row.level], row.points, TREND_META[row.trend]?.label || '',
          levelOf(row, 'attendance'), num(s.attendance?.percent), num(s.attendance?.streak), levelOf(row, 'tests'), num(s.tests?.recent), num(s.tests?.batch),
          levelOf(row, 'practice'), num(s.practice?.practised), levelOf(row, 'leaves'), num(s.leaves?.leaveDays), levelOf(row, 'fees'),
          ...(amounts ? [s.fees?.level && s.fees.level !== 'na' ? paiseToRupeesNumber(s.fees.amount || 0, { currency: s.fees.currency }) : ''] : []), num(s.fees?.daysOverdue),
          levelOf(row, 'activity'), num(s.activity?.daysInactive), row.reasons.map((r) => r.text).join('; '),
          row.flag ? STATUS_LABELS[row.flag.status] : 'No flag', row.flag?.owner?.name || (row.flag?.open ? 'Unassigned' : ''),
          row.flag?.openedOn || '', row.flag?.reviewDate || '', row.flag?.closedOn || '', row.flag?.closeReason || '',
        ];
      });
      const notes = [[`At-Risk Radar as of ${formatDay(lastRun?.date || today)}. ${data.rows.length} student${data.rows.length === 1 ? '' : 's'}.`], ...(amounts ? [[exportMoneyNote()]] : []), []];
      downloadXlsx(`at-risk-radar-${lastRun?.date || today || 'export'}.xlsx`, { sheetName: 'At-Risk Radar', rows: [...notes, heading, ...body], boldRows: [0, notes.length] });
      showToast('success', 'Exported', `${data.rows.length} student${data.rows.length === 1 ? '' : 's'} written to Excel.`);
    } catch (err) {
      showToast('error', 'Could Not Export', apiError(err, 'Could not export the list.').message);
    } finally {
      setExporting(false);
    }
  }

  const refreshTitle = batchId ? 'Work the radar out now for the chosen batch' : viewer.canManage ? 'Work the radar out now for every student' : 'Work the radar out now for your class';

  return (
    <section className="orders-page refunds-page at-risk-page data-table-page">

      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="ti ti-alert" /></span>
          <div>
            <h2>At-Risk Radar</h2>
            <p>Students who need attention, from attendance, test scores, daily practice, leaves, fee dues and app activity. Each flag has an owner who acts on it.</p>
          </div>
        </div>
        <HeaderActions
          actions={[
            viewer.canAct && { key: 'refresh', icon: 'ti-reload', label: <span data-testid="at-risk-refresh">{refreshing ? 'Refreshing…' : batchId ? 'Refresh Batch' : 'Refresh'}</span>, note: refreshTitle, disabled: refreshing, onSelect: refresh },
            { key: 'export', icon: 'ti-download', label: <span data-testid="at-risk-export">{exporting ? 'Exporting…' : 'Export Excel'}</span>, note: `${total} student${total === 1 ? '' : 's'}, filters and sorting applied`, disabled: exporting || loading || total === 0, onSelect: exportExcel },
            { key: 'how', icon: 'ti-info-alt', label: <span data-testid="at-risk-how">How It Works</span>, note: 'The rule and the thresholds in use', onSelect: () => setHowOpen(true) },
          ]}
        />
      </div>

      {/* Without the options there is no view to list, so the block below says so instead. */}
      {optionsError && view ? <p className="arr-note is-error" role="alert"><Icon className="ti ti-alert" /> <span>{optionsError}</span></p> : null}

      <div className="section-tabs-row">
        <div className="section-tabs" role="tablist" aria-label="Whose flags">
          {tabs.map((tab) => (
            <button key={tab.value} type="button" role="tab" aria-selected={view === tab.value} onClick={() => { setView(tab.value); setPage(1); }} data-testid={`at-risk-tab-${tab.value}`}>
              {tab.label}{tab.value === 'mine' && summary.mine !== undefined && view !== 'mine' ? <span>{summary.mine}</span> : null}
            </button>
          ))}
        </div>
        <span className="arr-last-run" data-testid="at-risk-last-run">
          {lastRun ? `Worked out ${formatStamp(lastRun.at)}${lastRun.scope === 'all' ? '' : ' (part of the students)'}. It also runs every night.` : 'Not worked out yet. It runs every night, or press Refresh.'}
        </span>
      </div>

      <div className="orders-stats-row arr-stats" data-testid="at-risk-cards" {...tilesLoading(loading && !meta.summary && !loadError && !optionsError)}>
        {cards.map((card) => (
          <button key={card.key} type="button" className={`stat-card arr-stat ${card.on ? 'selected' : ''}`} aria-pressed={card.on} onClick={() => narrow(card.on ? null : card.apply)} data-testid={`at-risk-card-${card.key}`}>
            <span className={`stat-icon ${card.tone}`}><Icon className={`ti ${card.icon}`} /></span>
            <span className="stat-info">
              <span className="arr-stat-value">{meta.summary ? card.value ?? 0 : '—'}</span>
              <span className="arr-stat-label">{card.label}</span>
              <span className="arr-stat-sub">{card.hint}</span>
            </span>
          </button>
        ))}
      </div>

      <div className="filter-bar arr-filter-bar">
        <SearchBar value={searchInput} onChange={setSearchInput} placeholder="Search by student name or mobile…" maxLength={80} aria-label="Search students" data-testid="at-risk-search" />
        <FilterDropdown label="All Batches" value={batchId} options={batchOptions} maxHeight="280px" onChange={set(setBatchId)} ariaLabel="Batch" />
        <FilterDropdown label="On the Radar" value={level} options={LEVEL_OPTIONS} onChange={set(setLevel)} ariaLabel="Risk level" />
        <MoreFilters active={[centreId, courseId, view !== 'mine' && ownerId, signal, status, trend]} onClear={clearFilters}>
          <FilterField label="Centre">
            <FilterDropdown label="All Centres" value={centreId} options={centreOptions} maxHeight="280px" onChange={(value) => { setCentreId(value); setBatchId(''); setPage(1); }} ariaLabel="Centre" />
          </FilterField>
          <FilterField label="Course">
            <FilterDropdown label="All Courses" value={courseId} options={courseOptions} maxHeight="280px" onChange={(value) => { setCourseId(value); setBatchId(''); setPage(1); }} ariaLabel="Course" />
          </FilterField>
          {view !== 'mine' ? (
            <FilterField label="Owner">
              <FilterDropdown label="Any Owner" value={ownerId} options={ownerOptions} maxHeight="280px" onChange={set(setOwnerId)} ariaLabel="Owner" />
            </FilterField>
          ) : null}
          <FilterField label="Signal">
            <FilterDropdown label="Any Signal" value={signal} options={SIGNAL_OPTIONS} onChange={set(setSignal)} ariaLabel="Signal" />
          </FilterField>
          <FilterField label="Flag status">
            <FilterDropdown label="Any Flag Status" value={status} options={STATUS_OPTIONS} onChange={set(setStatus)} ariaLabel="Flag status" />
          </FilterField>
          <FilterField label="Trend">
            <FilterDropdown label="Any Trend" value={trend} options={TREND_OPTIONS} onChange={set(setTrend)} ariaLabel="Trend" align="right" />
          </FilterField>
        </MoreFilters>
        {hasFilters ? <button type="button" className="filter-clear-btn" onClick={clearFilters} data-testid="at-risk-clear"><Icon className="ti ti-close" /> Clear</button> : null}
      </div>

      {optionsError && !view ? (
        <StateBlock error title="Could not load the radar" onRetry={() => setOptionsKey((n) => n + 1)}>{optionsError}</StateBlock>
      ) : loadError ? (
        <StateBlock error title="Could not load the radar" onRetry={reload}>{loadError}</StateBlock>
      ) : (
        <div className="students-table-container">
          <table className={`students-table arr-table ${loading ? 'thead-loading' : ''}`} data-testid="at-risk-table">
            <thead>
              <tr>
                <Th id="name">Student</Th>
                <Th id="severity">Risk</Th>
                {SIGNALS.map((meta) => <Th key={meta.value} id={meta.value} className="arr-signal-col" title={`${meta.label}. Click to sort.`}>{meta.short}</Th>)}
                <th>Main Reason</th>
                <Th id="owner">Owner</Th>
                <Th id="status">Flag</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.candidateId} onClick={() => setOpenId(row.candidateId)} data-testid={`at-risk-row-${row.candidateId}`}>
                  <td>
                    <div className="arr-name-cell">
                      <strong title={row.name}>{row.name}</strong>
                      <small title={[row.batch?.name, row.centre?.name].filter(Boolean).join(' · ') || undefined}>{[row.batch?.name, row.centre?.name].filter(Boolean).join(' · ') || 'No batch'}</small>
                    </div>
                  </td>
                  <td>
                    <div className="arr-risk-cell">
                      <span className={`arr-level is-${row.level}`}>{LEVEL_LABELS[row.level]}</span>
                      {row.trend !== 'steady' ? <span className={`arr-trend is-${row.trend}`}><Icon className={TREND_META[row.trend]?.icon} /> {TREND_META[row.trend]?.label}</span> : null}
                    </div>
                  </td>
                  {SIGNALS.map((meta) => {
                    const s = row.signals?.[meta.value] || { level: 'na' };
                    const tip = s.reason || s.note || `${meta.label}: ${SIGNAL_LEVEL_LABELS[s.level]}`;
                    return (
                      <td key={meta.value} className="arr-signal-col">
                        <span className={`arr-chip is-${s.level}`} title={tip} aria-label={`${meta.label}: ${SIGNAL_LEVEL_LABELS[s.level]}`}>{s.level === 'na' ? 'N/A' : signalFigure(meta.value, s) || SIGNAL_LEVEL_LABELS[s.level]}</span>
                      </td>
                    );
                  })}
                  <td>
                    <div className="arr-reason-cell" title={row.reasons.map((reason) => reason.text).join('; ') || undefined}>
                      <span>{row.reasons[0]?.text || 'Nothing on watch today.'}</span>
                      {row.reasons.length > 1 ? <small>and {row.reasons.length - 1} more</small> : null}
                    </div>
                  </td>
                  <td>
                    <div className="arr-owner-cell">
                      {row.flag?.owner ? <span title={row.flag.owner.name}>{row.flag.owner.name}{row.flag.owner.me ? ' (me)' : ''}</span> : row.flag?.open ? <span className="is-none">Unassigned</span> : <span />}
                    </div>
                  </td>
                  <td>
                    <div className="arr-status-cell">
                      {row.flag ? <span className={`arr-status is-${row.flag.status}`}>{STATUS_LABELS[row.flag.status]}</span> : <span className="arr-hint">No flag</span>}
                      {row.flag?.open && row.flag.reviewDate ? <small className={today && row.flag.reviewDate <= today ? 'is-due' : ''}>Review {formatDay(row.flag.reviewDate)}</small> : null}
                      {row.flag && !row.flag.open && row.flag.autoResolved ? <small>Closed by itself</small> : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!loading && rows.length === 0 ? (
            <div className="empty-state">
              <Icon className="ti ti-target" />
              <h3>{hasFilters || query ? 'No students match' : view === 'mine' ? 'No flags are yours' : 'Nobody is on the radar'}</h3>
              <p>{hasFilters || query ? 'No students match the search or filters.' : view === 'mine' ? 'No flag is assigned to you right now.' : lastRun ? 'No student is at medium or high risk.' : 'The radar has not been worked out yet. It runs every night.'}</p>
            </div>
          ) : null}
          {total > 0 ? (
            <div className="pagination-container">
              <div className="pagination-info">Showing {(page - 1) * PAGE_SIZE + 1} to {Math.min(page * PAGE_SIZE, total)} of {total} students</div>
              <div className="pagination-controls">
                <button type="button" className="pagination-btn" disabled={page === 1} onClick={() => setPage((c) => Math.max(1, c - 1))}><Icon className="ti ti-angle-left" /> Previous</button>
                {getPageNumbers(page, totalPages).map((n) => <button key={n} type="button" className={`pagination-btn ${page === n ? 'active' : ''}`} onClick={() => setPage(n)}>{n}</button>)}
                <button type="button" className="pagination-btn" disabled={page >= totalPages} onClick={() => setPage((c) => Math.min(totalPages, c + 1))}>Next <Icon className="ti ti-angle-right" /></button>
              </div>
            </div>
          ) : null}
        </div>
      )}

      <p className="arr-foot-note">
        Green is fine, amber is on watch, red is at risk and N/A means there is nothing to measure yet. {seesFeeAmounts ? '' : 'Fee amounts are shown only to staff who can see fees. '}
        Click a student to see the reasons and act on the flag.
      </p>

      {openId ? (
        <AtRiskStudentDrawer
          key={openId}
          candidateId={openId}
          options={options}
          showToast={showToast}
          onClose={() => setOpenId(null)}
          onChanged={reload}
        />
      ) : null}
      {howOpen ? <HowItWorks thresholds={options?.thresholds} onClose={() => setHowOpen(false)} onEdit={canEditThresholds ? () => { setHowOpen(false); setSettingsOpen(true); } : null} /> : null}
      {settingsOpen ? <AtRiskSettingsDrawer showToast={showToast} onClose={() => setSettingsOpen(false)} onSaved={() => loadOptions().catch(() => {})} /> : null}
    </section>
  );
}

// The rule and the thresholds in use, in sentences. Thresholds are edited in Settings.
function HowItWorks({ thresholds, onClose, onEdit }) {
  const t = thresholds || {};
  const lines = [
    ['attendance', `Looks at the last ${t.attendanceDays} class days. On watch below ${t.attendanceWatchPercent}% or after ${t.attendanceWatchStreak} absences in a row. At risk below ${t.attendanceRiskPercent}% or after ${t.attendanceRiskStreak} in a row. Students without a biometric card are measured on the live classes of their batch.`],
    ['tests', `Compares the average of the last ${t.testsRecent} tests with the student's own earlier average and with the batch average, using the same scores as Batch Performance. On watch ${t.testsDropWatch} points below the own average or ${t.testsBelowBatchWatch} below the batch. At risk ${t.testsDropRisk} or ${t.testsBelowBatchRisk} points below.`],
    ['practice', `Counts the days with daily practice in the last ${t.practiceDays} days. On watch with fewer than ${t.practiceWatchBelow} days. At risk with ${t.practiceRiskBelow <= 1 ? 'none' : `fewer than ${t.practiceRiskBelow}`}.`],
    ['leaves', `Counts the days of approved hostel leave in the last ${t.leaveDays} days. On watch from ${t.leaveWatchDays} days, at risk from ${t.leaveRiskDays}.`],
    ['fees', `Counts the days since the oldest unpaid course installment or hostel fee was due. On watch from ${t.feeWatchDays} day${t.feeWatchDays === 1 ? '' : 's'} overdue, at risk from ${t.feeRiskDays}.`],
    ['activity', `Counts the days since the student last used the app to learn. On watch from ${t.inactivityWatchDays} days, at risk from ${t.inactivityRiskDays}.`],
  ];
  useEffect(() => {
    function onKey(event) { if (event.key === 'Escape') onClose(); }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return createPortal(
    <div className="legacy-modal-backdrop is-drawer active arr-drawer" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="legacy-modal-dialog" role="dialog" aria-modal="true" aria-label="How the radar works" data-testid="at-risk-how-drawer">
        <div className="legacy-modal-header">
          <h3><Icon className="ti ti-info-alt" /> How the Radar Works</h3>
          <button type="button" className="legacy-modal-close" onClick={onClose} aria-label="Close"><Icon className="ti ti-close" /></button>
        </div>
        <div className="legacy-modal-body">
          <p className="arr-note"><Icon className="ti ti-info-alt" /> <span>Every signal is fine, on watch or at risk. A signal on watch counts 1 point and one at risk 2 points, times its weight. From {t.mediumPoints} points the risk is medium, from {t.highPoints} it is high. A signal with no data is not applicable and never counts.</span></p>
          <ul className="arr-how">
            {lines.map(([key, text]) => {
              const meta = SIGNALS.find((s) => s.value === key);
              return <li key={key}><strong><Icon className={meta.icon} /> {meta.label}</strong>{text}</li>;
            })}
            <li><strong><Icon className="ti ti-flag" /> Flags</strong>A student at medium or high risk gets a flag. It goes to the class teacher of the batch, else to the student's mentor, and they get a task. A flag closes by itself after {t.resolveAfterLowDays} low days in a row and opens again if the student returns.</li>
          </ul>
          <p className="arr-hint">The radar is worked out every night. {onEdit ? 'You can change the numbers above.' : 'An administrator can change the numbers above.'}</p>
        </div>
        <div className="legacy-modal-footer">
          {onEdit ? <button type="button" className="legacy-btn legacy-btn-default" style={{ marginRight: 'auto' }} onClick={onEdit} data-testid="at-risk-edit-thresholds"><Icon className="ti ti-settings" /> Change Thresholds</button> : null}
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
