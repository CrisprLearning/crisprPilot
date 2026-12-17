import React, { useEffect, useMemo, useState } from 'react';
import Icon from '../Icon';
import { apiError } from '../../lib/api';
import { getBatchCommunity } from '../../lib/batchPerformanceApi';
import { instituteLocale } from '../../lib/localisation';
import { formatInstitute } from '../../lib/instituteTime';
import Select from '../Select';
import { Card, Mini, Pill, StackBar, Stat } from '../../pages/BatchPerformanceWidgets';
import { Avatar, BADGES, BadgeDot, RingLegend, Streak, TwinRing, badgeInfo, dayText, duration, plural } from './EngagementKit';
import './batchCommunity.css';

/**
 * Batch Performance → Community: the student app's Community tab, for staff.
 * A student sees their own place among their batch; here every student of
 * the selection is laid out: the leaderboards (this week / all time, and the
 * practice board), "Most Consistent", the Hall of Fame badges, today's Learn
 * and Practice rings, the week, streaks, points and who is online now.
 *
 * One read: academics/batch-performance/community, for the same selection
 * as the report above it.
 */

const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const BOARD_TABS = [['community', 'Leaderboard'], ['practice', 'Practice']];
const PERIOD_TABS = [['week', 'This week'], ['season', 'All time']];
const STREAK_TONES = { none: 'none', starting: 'low', building: 'fair', steady: 'series', strong: 'good' };
const PAGE_SIZES = [10, 25, 50, 200];

const num = (n) => Number(n || 0).toLocaleString(instituteLocale());
const stamp = (epoch) => (epoch ? formatInstitute(epoch * 1000, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');

function Seg({ value, onChange, tabs, label }) {
  return (
    <div className="bp-seg" role="tablist" aria-label={label}>
      {tabs.map(([key, text]) => (
        <button key={key} type="button" role="tab" aria-selected={value === key} className={value === key ? 'active' : ''} onClick={() => onChange(key)}>{text}</button>
      ))}
    </div>
  );
}

function Person({ student, onOpen, children, pos }) {
  return (
    <button type="button" className="bc-person" onClick={() => onOpen(student)} title={`Open ${student.name}'s Student 360`}>
      {pos != null && <span className="bc-pos">{pos}</span>}
      <span className={`bc-avatar${student.online ? ' is-online' : ''}`}><Avatar name={student.name} photo={student.photo} size={32} /></span>
      <span className="bc-person-name">{student.name}</span>
      {children}
    </button>
  );
}

function Podium({ entries, byId, onOpen }) {
  // 2nd, 1st, 3rd, as the app draws it.
  const order = [entries[1], entries[0], entries[2]].filter(Boolean);
  return (
    <div className="bc-podium">
      {order.map((entry) => {
        const student = byId.get(entry.id);
        if (!student) return null;
        return (
          <button key={entry.id} type="button" className={`bc-podium-step is-${entry.rank}`} onClick={() => onOpen(student)} title={`Open ${student.name}'s Student 360`}>
            <span className="bc-podium-avatar"><Avatar name={student.name} photo={student.photo} size={entry.rank === 1 ? 58 : 46} /><b>{entry.rank}</b></span>
            <strong>{student.name}</strong>
            <span className="bc-pts"><Icon className="fa fa-star" /> {num(entry.score)} pts</span>
          </button>
        );
      })}
    </div>
  );
}

function Leaderboard({ boards, byId, onOpen }) {
  const [board, setBoard] = useState('community');
  const [period, setPeriod] = useState('season');
  const [all, setAll] = useState(false);
  const current = boards?.[board]?.[period] || { entries: [], source: 'ranked' };
  const entries = current.entries.filter((e) => byId.has(e.id));
  const rest = entries.slice(3, all ? undefined : 10);

  return (
    <Card
      title="Leaderboard" icon="ti ti-trophy" className="bc-board"
      sub={board === 'community' ? `Top performers ${period === 'week' ? 'this week' : 'of all time'}, by points` : `The Practice tab's board, ${period === 'week' ? 'this week' : 'all time'}`}
      action={<div className="bc-segs"><Seg value={board} onChange={(v) => { setBoard(v); setAll(false); }} tabs={BOARD_TABS} label="Board" /><Seg value={period} onChange={(v) => { setPeriod(v); setAll(false); }} tabs={PERIOD_TABS} label="Period" /></div>}
    >
      {entries.length === 0 ? (
        <p className="bp-empty">{board === 'practice' ? 'The app has not ranked this board for these students yet.' : `No rankings yet${period === 'week' ? ' for this week' : ''}.`}</p>
      ) : (
        <>
          <Podium entries={entries} byId={byId} onOpen={onOpen} />
          {rest.length > 0 && (
            <ol className="bc-rows">
              {rest.map((entry) => {
                const student = byId.get(entry.id);
                return (
                  <li key={entry.id}>
                    <Person student={student} onOpen={onOpen} pos={entry.rank}>
                      {student.badgeCount > 0 && <span className="bc-badge-count" title={plural(student.badgeCount, 'badge')}><Icon className="ti ti-medal" /> {student.badgeCount}</span>}
                      <b className="bc-pts">{num(entry.score)} pts</b>
                    </Person>
                  </li>
                );
              })}
            </ol>
          )}
          {entries.length > 10 && (
            <button type="button" className="bc-more" onClick={() => setAll((v) => !v)}>{all ? 'Show the top 10' : `Show all ${entries.length}`}</button>
          )}
          <p className="bp-foot">
            <Icon className="ti ti-info-alt" />{' '}
            {current.source === 'points'
              ? 'The app has not ranked these students yet, so this is their points in order. Students see the board once it is ranked.'
              : `As students see it in the app${current.generatedAt ? ` · ranked ${stamp(current.generatedAt)}` : ''}.`}
          </p>
        </>
      )}
    </Card>
  );
}

function Consistent({ consistency, students, byId, onOpen }) {
  // The app's list when its job has run; otherwise the longest streaks.
  const ranked = (consistency?.entries || []).filter((e) => byId.has(e.id));
  const fromApp = ranked.length > 0;
  const rows = fromApp
    ? ranked.slice(0, 8).map((e) => ({ student: byId.get(e.id), learn: e.learnProgress, practice: e.practiceProgress, streak: e.streak, target: e.targetProgress }))
    : [...students].filter((s) => s.streak > 0 || s.activeDays7 > 0).sort((a, b) => b.streak - a.streak || b.activeDays7 - a.activeDays7 || a.name.localeCompare(b.name)).slice(0, 8)
      .map((s) => {
        const days = s.week.filter((d) => d.learn > 0 || d.practice > 0);
        const avg = (key) => (days.length ? Math.round(days.reduce((sum, d) => sum + d[key], 0) / days.length) : 0);
        return { student: s, learn: avg('learn'), practice: avg('practice'), streak: s.streak, target: null };
      });

  return (
    <Card title="Most Consistent" icon="fa fa-fire" sub={fromApp ? 'Learn and Practice progress, with the streak' : 'Longest streaks, with the rings of the days they were active this week'}>
      {rows.length === 0 ? <p className="bp-empty">Nobody has been active on the app in the last week.</p> : (
        <>
          <ol className="bc-rows">
            {rows.map((row, i) => (
              <li key={row.student.id}>
                <Person student={row.student} onOpen={onOpen} pos={i + 1}>
                  <Streak days={row.streak} />
                  <TwinRing learn={row.learn} practice={row.practice} size={34} label={`Learn ${row.learn}%, Practice ${row.practice}%${row.target != null ? `, target ${row.target}%` : ''}`} />
                </Person>
              </li>
            ))}
          </ol>
          <div className="bc-legend"><RingLegend /></div>
          <p className="bp-foot"><Icon className="ti ti-info-alt" /> {fromApp ? `As students see it in the app${consistency.generatedAt ? ` · worked out ${stamp(consistency.generatedAt)}` : ''}. The app lists the top 5.` : 'The app has not worked out this list for these students yet, so it is taken from their activity.'}</p>
        </>
      )}
    </Card>
  );
}

function HallOfFame({ badges, students, onOpen }) {
  const [open, setOpen] = useState(null);
  const byType = Object.fromEntries((badges || []).map((b) => [String(b.type).toUpperCase(), b]));
  // The app's catalogue first, then anything it does not list yet.
  const types = [...BADGES.map((b) => b.type), ...Object.keys(byType).filter((t) => !BADGES.some((b) => b.type === t))];
  const holders = (type) => students
    .map((s) => ({ student: s, count: s.badges.find((b) => String(b.type).toUpperCase() === type)?.count || 0 }))
    .filter((h) => h.count > 0).sort((a, b) => b.count - a.count || a.student.name.localeCompare(b.student.name));
  const decorated = [...students].filter((s) => s.badgeCount > 0).sort((a, b) => b.badgeCount - a.badgeCount || a.name.localeCompare(b.name)).slice(0, 5);
  const awards = (badges || []).reduce((sum, b) => sum + b.awards, 0);

  return (
    <Card title="Hall of Fame" icon="ti ti-medal" sub="Badges held · click one to see who holds it" action={<Pill tone="ghost">{plural(awards, 'award')}</Pill>}>
      <ul className="bc-badges">
        {types.map((type) => {
          const info = badgeInfo(type);
          const held = byType[type];
          return (
            <li key={type}>
              <button type="button" className={`bc-badge${held ? '' : ' is-none'}${open === type ? ' is-open' : ''}`} onClick={() => setOpen(open === type ? null : type)} disabled={!held} aria-expanded={open === type} title={info.how}>
                <BadgeDot type={type} title={info.how} />
                <span><strong>{info.name}</strong><small>{held ? `${plural(held.holders, 'student')}${held.awards > held.holders ? ` · ${held.awards} awards` : ''}` : 'Nobody yet'}</small></span>
              </button>
            </li>
          );
        })}
      </ul>
      {open ? (
        <>
          <h4 className="bc-sub">{badgeInfo(open).name} · {badgeInfo(open).how}</h4>
          <ol className="bc-rows">
            {holders(open).map((h) => (
              <li key={h.student.id}><Person student={h.student} onOpen={onOpen}><b className="bc-pts">×{h.count}</b></Person></li>
            ))}
          </ol>
        </>
      ) : decorated.length > 0 && (
        <>
          <h4 className="bc-sub">Most decorated</h4>
          <ol className="bc-rows">
            {decorated.map((s, i) => (
              <li key={s.id}>
                <Person student={s} onOpen={onOpen} pos={i + 1}>
                  <span className="bc-dots">{s.badges.slice(0, 4).map((b) => <BadgeDot key={b.type} type={b.type} count={b.count} />)}</span>
                  <b className="bc-pts">{s.badgeCount}</b>
                </Person>
              </li>
            ))}
          </ol>
        </>
      )}
    </Card>
  );
}

function CommunityRoster({ students, boards, batches, onOpen, todayIso }) {
  const [sort, setSort] = useState({ key: 'points', dir: 'desc' });
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [pageSize, setPageSize] = useState(25);
  const [page, setPage] = useState(1);
  const rankOf = useMemo(() => new Map((boards?.community?.season?.entries || []).map((e) => [e.id, e.rank])), [boards]);
  const batchName = (id) => batches.find((b) => b.id === id)?.name || `Batch ${id}`;

  const filters = [
    ['all', 'Everyone', students.length],
    ['idle', 'Not active this week', students.filter((s) => s.activeDays7 === 0).length],
    ['streak', 'On a streak', students.filter((s) => s.streak > 0).length],
    ['online', 'Online now', students.filter((s) => s.online).length],
  ];
  const columns = [['rank', '#', 'num'], ['name', 'Student'], ['today', 'Today'], ['week', 'This week'], ['streak', 'Streak', 'num'], ['bestStreak', 'Best', 'num'], ['activeDays7', 'Active · 7d', 'num'], ['weekPoints', 'Week pts', 'num'], ['points', 'Points', 'num'], ['badgeCount', 'Badges']];

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const value = (s) => {
      switch (sort.key) {
        case 'name': return s.name.toLowerCase();
        case 'rank': return rankOf.get(s.id) ?? null;
        case 'today': return s.today.learn + s.today.practice;
        case 'week': return s.week.reduce((sum, d) => sum + d.learn + d.practice, 0);
        default: return s[sort.key];
      }
    };
    return students
      .filter((s) => !q || s.name.toLowerCase().includes(q))
      .filter((s) => (filter === 'idle' ? s.activeDays7 === 0 : filter === 'streak' ? s.streak > 0 : filter === 'online' ? s.online : true))
      .sort((a, b) => {
        const av = value(a); const bv = value(b);
        if (av == null && bv == null) return a.name.localeCompare(b.name);
        if (av == null) return 1;
        if (bv == null) return -1;
        const c = typeof av === 'string' ? av.localeCompare(bv) : av - bv;
        return (sort.dir === 'asc' ? c : -c) || a.name.localeCompare(b.name);
      });
  }, [students, sort, query, filter, rankOf]);

  useEffect(() => { setPage(1); }, [query, filter, pageSize, sort, students]);
  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
  const current = Math.min(page, totalPages);
  const visible = rows.slice((current - 1) * pageSize, current * pageSize);
  const toggleSort = (key) => setSort((s) => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: key === 'name' || key === 'rank' ? 'asc' : 'desc' }));
  const sortIcon = (key) => (sort.key !== key ? 'ti-arrows-vertical' : sort.dir === 'asc' ? 'ti-arrow-up' : 'ti-arrow-down');

  function exportCsv() {
    const head = ['Rank', 'Student', 'Batch', 'Learn % today', 'Practice % today', 'Streak (days)', 'Best streak (90d)', 'Active days (7d)', 'Last active', 'Points this week', 'Points', 'Badges', 'Badge list'];
    const cell = (v) => { const t = v == null ? '' : String(v); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
    const lines = rows.map((s) => [
      rankOf.get(s.id), s.name, s.batchIds.map(batchName).join(' / '), s.today.learn, s.today.practice, s.streak, s.bestStreak, s.activeDays7, s.lastActiveOn,
      s.weekPoints, s.points, s.badgeCount, s.badges.map((b) => `${badgeInfo(b.type).name}${b.count > 1 ? ` x${b.count}` : ''}`).join('; '),
    ]);
    const csv = [head, ...lines].map((r) => r.map(cell).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([`﻿${csv}`], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url; a.download = 'batch-community.csv'; a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <>
      <div className="filter-bar bp-roster-bar bc-roster-bar">
        <div className="search-wrapper">
          <Icon className="ti ti-search" />
          <input className="search-input" type="search" placeholder="Search students…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search students in the community list" />
        </div>
        {filters.map(([key, label, count]) => (
          <button key={key} type="button" className={`filter-toggle-btn${filter === key ? ' active' : ''}`} onClick={() => setFilter(key)} aria-pressed={filter === key}>
            {label} <span className="filter-count">{count}</span>
          </button>
        ))}
        <button type="button" className="filter-toggle-btn bp-export" onClick={exportCsv} disabled={!rows.length} title="Download the students listed below as a spreadsheet">
          <Icon className="ti ti-download" /> Export CSV
        </button>
      </div>

      <div className="students-table-container">
        <div className="bp-table-scroll">
          <table className="students-table bp-roster bc-roster">
            <thead>
              <tr>
                {columns.map(([key, label, kind]) => (
                  <th key={key} className={`sortable${sort.key === key ? ' active' : ''}${kind === 'num' ? ' bp-num' : ''}`} onClick={() => toggleSort(key)} aria-sort={sort.key === key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
                    {label}
                    <Icon className={`sort-icon ti ${sortIcon(key)}`} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visible.length === 0 && <tr><td colSpan={columns.length} className="bp-empty bp-pad">No students match.</td></tr>}
              {visible.map((s) => (
                <tr key={s.id} className="bp-row-link" onClick={() => onOpen(s)} tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') onOpen(s); }} title={`Open ${s.name}'s Student 360`}>
                  <td className="bp-num">{rankOf.get(s.id) ?? '—'}</td>
                  <td>
                    <span className="bc-cell-person">
                      <span className={`bc-avatar${s.online ? ' is-online' : ''}`}><Avatar name={s.name} photo={s.photo} size={30} /></span>
                      <span>
                        <strong>{s.name}</strong>
                        <small>{s.online ? (s.activity === 'practicing' ? 'Practising now' : s.activity === 'learning' ? 'Learning now' : 'Online now') : s.lastActiveOn ? (s.lastActiveOn === todayIso ? 'Active today' : `Last active ${dayText(s.lastActiveOn)}`) : 'Never active on the app'}</small>
                      </span>
                    </span>
                  </td>
                  <td>
                    <span className="bc-cell-ring">
                      <TwinRing learn={s.today.learn} practice={s.today.practice} size={30} />
                      <small>{s.today.learn}% · {s.today.practice}%</small>
                    </span>
                  </td>
                  <td>
                    <span className="bc-cell-week">
                      {s.week.map((d, i) => (
                        <TwinRing key={d.date} learn={d.learn} practice={d.practice} size={20} stroke={3} label={`${dayText(d.date, { weekday: 'short', day: 'numeric', month: 'short' })}: Learn ${d.learn}%, Practice ${d.practice}%`} />
                      ))}
                    </span>
                  </td>
                  <td className="bp-num"><Streak days={s.streak} suffix={false} /></td>
                  <td className="bp-num">{s.bestStreak}</td>
                  <td className="bp-num">{s.activeDays7 === 0 ? <Pill tone="low">0</Pill> : `${s.activeDays7} / 7`}</td>
                  <td className="bp-num">{num(s.weekPoints)}</td>
                  <td className="bp-num"><b>{num(s.points)}</b></td>
                  <td>{s.badgeCount === 0 ? <span className="bp-muted">—</span> : <span className="bc-dots">{s.badges.slice(0, 5).map((b) => <BadgeDot key={b.type} type={b.type} count={b.count} />)}{s.badges.length > 5 && <small>+{s.badges.length - 5}</small>}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="pagination-container">
          <div className="pagination-info">
            <span>Showing {rows.length ? (current - 1) * pageSize + 1 : 0} to {Math.min(current * pageSize, rows.length)} of {rows.length} entries</span>
            <Select className="page-size-select" value={pageSize} onChange={(e) => setPageSize(Number(e.target.value))} aria-label="Rows per page">
              {PAGE_SIZES.map((n) => <option key={n} value={n}>Show {n}</option>)}
            </Select>
          </div>
          <div className="pagination-controls">
            <button type="button" className="pagination-btn" disabled={current === 1} onClick={() => setPage(current - 1)}><Icon className="ti ti-angle-left" /> Previous</button>
            <button type="button" className="pagination-btn active">{current}</button>
            <button type="button" className="pagination-btn" disabled={current === totalPages} onClick={() => setPage(current + 1)}>Next <Icon className="ti ti-angle-right" /></button>
          </div>
        </div>
      </div>
    </>
  );
}

export default function BatchCommunity({ batchIds, courseId, courseCode, onOpen }) {
  const [state, setState] = useState({ loading: true, error: '', data: null });
  const [attempt, setAttempt] = useState(0);
  const key = `${batchIds.join(',')}|${courseId || ''}|${courseCode || ''}`;

  useEffect(() => {
    const controller = new AbortController();
    setState((s) => ({ ...s, loading: true, error: '' }));
    getBatchCommunity({ batchIds, courseId, courseCode }, { signal: controller.signal })
      .then((data) => setState({ loading: false, error: '', data }))
      .catch((err) => {
        if (controller.signal.aborted) return;
        setState({ loading: false, error: apiError(err, 'Could not load the community view.').message, data: null });
      });
    return () => controller.abort();
  }, [key, attempt]); // eslint-disable-line react-hooks/exhaustive-deps

  const { loading, error, data } = state;
  const byId = useMemo(() => new Map((data?.students || []).map((s) => [s.id, s])), [data]);

  const head = (
    <div className="bp-section">
      <h2>Community</h2>
      <p>What students see in the app's Community tab, for the whole selection: leaderboards, daily rings, streaks, points and badges</p>
    </div>
  );

  if (!data) {
    return (
      <>
        {head}
        {error ? (
          <div className="bp-card bp-note">
            <Icon className="ti ti-alert" />
            <div><strong>Couldn't load the community view</strong><p>{error}</p><button type="button" className="bc-more" onClick={() => setAttempt((n) => n + 1)}>Try again</button></div>
          </div>
        ) : (
          <div className="bp-stats" aria-busy="true">{[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="bp-skeleton" />)}</div>
        )}
      </>
    );
  }

  const { today, streaks, points, goals, online, students } = data;
  const onlineNow = students.filter((s) => s.online);
  const awards = data.badges.reduce((sum, b) => sum + b.awards, 0);
  const decorated = students.filter((s) => s.badgeCount > 0).length;
  const topStreaks = [...students].filter((s) => s.streak > 0).sort((a, b) => b.streak - a.streak || a.name.localeCompare(b.name)).slice(0, 5);
  const idleWeek = students.filter((s) => s.activeDays7 === 0).length;

  if (students.length === 0) {
    return (
      <>
        {head}
        <div className="bp-card bp-note"><Icon className="ti ti-users" /><div><strong>No students in this selection</strong><p>The community view fills in once students are mapped to the batch.</p></div></div>
      </>
    );
  }

  return (
    <div className={`bc${loading ? ' is-refreshing' : ''}`}>
      {head}

      <div className="bp-stats">
        <Stat icon="ti ti-signal" tint="green" label="Online now" value={online.count} unit={` / ${students.length}`}
          sub={online.count ? `${online.learning} learning · ${online.practicing} practising` : 'nobody is in the app right now'} />
        <Stat icon="ti ti-bolt" tint="orange" label="Active today" value={today.active} unit={` / ${today.students}`}
          sub={`learnt or practised on ${dayText(today.date)}`} />
        <Stat icon="ti ti-target" tint="teal" label="Closed both rings today" value={today.bothClosed}
          sub={`${today.learnClosed} closed Learn · ${today.practiceClosed} closed Practice`} />
        <Stat icon="ti ti-rocket" tint="red" label="On a streak" value={streaks.onStreak} unit={` / ${students.length}`}
          sub={streaks.longest > 0 ? `longest now ${plural(streaks.longest, 'day')}` : 'nobody has a streak running'} />
        <Stat icon="ti ti-star" tint="purple" label="Points this season" value={num(points.total)}
          sub={`${num(points.average)} a student · ${num(points.weekTotal)} this week`} />
        <Stat icon="ti ti-medal" tint="blue" label="Badges awarded" value={awards}
          sub={awards ? `held by ${plural(decorated, 'student')}` : 'no badges yet'} />
      </div>

      <div className="bp-grid bp-grid-3">
        <Leaderboard boards={data.leaderboards} byId={byId} onOpen={onOpen} />
        <Consistent consistency={data.consistency} students={students} byId={byId} onOpen={onOpen} />
        <HallOfFame badges={data.badges} students={students} onOpen={onOpen} />
      </div>

      <div className="bp-grid bp-grid-3">
        <Card title="Today's rings" icon="ti ti-target" sub={`Average of all ${plural(students.length, 'student')} · ${dayText(today.date, { weekday: 'long', day: 'numeric', month: 'short' })}`}>
          <div className="bc-today">
            <TwinRing learn={today.learnAverage} practice={today.practiceAverage} size={132}>
              <strong className="bc-today-n">{today.active}</strong>
              <span className="bc-today-l">active</span>
            </TwinRing>
            <RingLegend
              learn={today.learnAverage} practice={today.practiceAverage}
              learnNote={`goal ${duration(goals.learnMinutes * 60)} of learning a day`}
              practiceNote={`goal ${plural(goals.questions, 'question')} a day`}
            />
          </div>
          {onlineNow.length > 0 && (
            <>
              <h4 className="bc-sub">Learning now · {onlineNow.length}</h4>
              <div className="bc-online">
                {onlineNow.slice(0, 15).map((s) => (
                  <button key={s.id} type="button" onClick={() => onOpen(s)} title={`${s.name} · ${s.activity === 'practicing' ? 'practising' : s.activity === 'learning' ? 'learning' : 'online'} · Learn ${s.today.learn}%, Practice ${s.today.practice}%`}>
                    <Avatar name={s.name} photo={s.photo} size={34} />
                    {s.activity && <b className={`is-${s.activity}`}>{s.activity === 'practicing' ? 'P' : 'L'}</b>}
                  </button>
                ))}
                {onlineNow.length > 15 && <span className="bc-online-more">+{onlineNow.length - 15} more</span>}
              </div>
            </>
          )}
          <div className="bp-minis">
            <Mini label="Closed Learn" value={today.learnClosed} note="reached the daily goal" />
            <Mini label="Closed Practice" value={today.practiceClosed} note="reached the daily goal" />
            <Mini label="Not active today" value={today.students - today.active} tone={today.students - today.active > today.active ? 'fair' : undefined} />
          </div>
        </Card>

        <Card title="This week" icon="ti ti-calendar" sub="Average rings and students active, Monday to Sunday">
          <ul className="bc-week">
            {data.week.map((d, i) => (
              <li key={d.date} className={d.upcoming ? 'is-upcoming' : d.date === today.date ? 'is-today' : ''} title={`${dayText(d.date, { weekday: 'long', day: 'numeric', month: 'short' })} · ${d.active} active · Learn ${d.learnAverage}%, Practice ${d.practiceAverage}%`}>
                <TwinRing learn={d.learnAverage} practice={d.practiceAverage} size={40} />
                <span>{WEEKDAYS[i]}</span>
                <b>{d.upcoming ? '–' : d.active}</b>
              </li>
            ))}
          </ul>
          <p className="bp-foot">The number under each day is how many students were active.</p>
          <div className="bp-minis">
            <Mini label="Not active this week" value={idleWeek} note="no learning or practice in 7 days" tone={idleWeek > 0 ? 'low' : undefined} />
            <Mini label="Points this week" value={num(points.weekTotal)} note="from the days closed so far" />
          </div>
        </Card>

        <Card title="Streaks" icon="fa fa-fire" sub="Consecutive active days, as on each student's Progress tab">
          <StackBar parts={streaks.bands.map((band) => ({ key: band.key, tone: STREAK_TONES[band.key] || 'none', label: band.label, value: band.count }))} />
          {topStreaks.length > 0 && (
            <ol className="bc-rows">
              {topStreaks.map((s, i) => <li key={s.id}><Person student={s} onOpen={onOpen} pos={i + 1}><Streak days={s.streak} /></Person></li>)}
            </ol>
          )}
          <div className="bp-minis">
            <Mini label="Average streak" value={streaks.average} note="days, everyone" />
            <Mini label="Longest in 90 days" value={streaks.best} note="days in a row" />
          </div>
        </Card>
      </div>

      <div className="bp-section"><h2>Community, student by student</h2><p>Rings, streak, points and badges of every student · sort any column · click a row for the student's own Student 360</p></div>
      <CommunityRoster students={students} boards={data.leaderboards} batches={data.scope.batches} onOpen={onOpen} todayIso={today.date} />
    </div>
  );
}
