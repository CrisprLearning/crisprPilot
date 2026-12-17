import React, { useEffect, useMemo, useState } from 'react';
import Icon from '../Icon';
import { apiErrorMessage } from '../../lib/api';
import { getStudentEngagement } from '../../lib/studentViewApi';
import { instituteLocale } from '../../lib/localisation';
import {
  BADGES, BadgeDot, Fact, RingLegend, Streak, TwinRing, clampPct, dayText, duration, epochDayText, plural,
} from './EngagementKit';
import './studentEngagement.css';

/**
 * Student 360 → "On the app": what the student sees of themself in the
 * mobile app (the Progress and Community tabs), for staff. Streak and daily
 * rings, the week, readiness and rank, points and leaderboard places, the
 * day-by-day activity behind the streak, badges, focus time, the app's own
 * insights and the improvement plan.
 *
 * One read: people/student-view/engagement?candidateId=. A student on more
 * than one season (IAT and NEST, say) gets a switch; the app shows them the
 * season picked on their phone.
 */

const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const TONES = {
  good: { label: 'Going well', icon: 'ti ti-circle-check' },
  watch: { label: 'Needs attention', icon: 'ti ti-alert' },
  tip: { label: 'Try this', icon: 'ti ti-info-circle' },
};
const FOCUS_MODES = [['LEARNING', 'Learning'], ['PRACTICING', 'Practising'], ['READING_OFFLINE', 'Reading offline']];
const BOARDS = [['community', 'season', 'Leaderboard, all time'], ['community', 'week', 'Leaderboard, this week'], ['practice', 'season', 'Practice board, all time'], ['practice', 'week', 'Practice board, this week']];

const num = (n) => Number(n || 0).toLocaleString(instituteLocale());
const ordinal = (n) => { const v = n % 100; return `${n}${['th', 'st', 'nd', 'rd'][(v - 20) % 10] || ['th', 'st', 'nd', 'rd'][v] || 'th'}`; };

function Panel({ title, icon, action, className = '', children }) {
  return (
    <section className={`s360-card ${className}`}>
      <header className="s360-card-head">
        <h3>{icon && <Icon className={icon} />}{title}</h3>
        {action}
      </header>
      <div className="s360-card-body">{children}</div>
    </section>
  );
}

// 12 weeks as columns (oldest on the left), Monday to Sunday down each.
function ActivityCalendar({ history }) {
  const weeks = useMemo(() => {
    if (!history.length) return [];
    // Monday-first weekday of the first day, so the first column is padded.
    const first = new Date(`${history[0].date}T12:00:00Z`);
    const lead = (first.getUTCDay() + 6) % 7;
    const cells = [...Array.from({ length: lead }, () => null), ...history];
    const out = [];
    for (let i = 0; i < cells.length; i += 7) out.push(cells.slice(i, i + 7));
    return out;
  }, [history]);

  const level = (d) => {
    if (!d.active) return 0;
    const fill = (d.learn + d.practice) / 2;
    return fill >= 90 ? 4 : fill >= 50 ? 3 : fill >= 20 ? 2 : 1;
  };
  const activeDays = history.filter((d) => d.active).length;

  return (
    <div className="se-cal" role="img" aria-label={`Active on ${activeDays} of the last ${history.length} days`}>
      <div className="se-cal-days" aria-hidden="true">{WEEKDAYS.map((d, i) => <span key={i}>{i % 2 === 0 ? d : ''}</span>)}</div>
      <div className="se-cal-weeks">
        {weeks.map((week, w) => {
          const head = week.find(Boolean);
          const month = head && Number(head.date.slice(8, 10)) <= 7 ? dayText(head.date, { month: 'short' }) : '';
          return (
            <div className="se-cal-week" key={w}>
              <span className="se-cal-month">{month}</span>
              {Array.from({ length: 7 }, (_, i) => {
                const d = week[i];
                if (!d) return <i key={i} className="se-cal-cell is-pad" />;
                const title = d.active
                  ? `${dayText(d.date, { weekday: 'short', day: 'numeric', month: 'short' })} · learnt ${duration(d.learnSeconds)} (${d.learn}%) · ${plural(d.questions, 'question')} (${d.practice}%)${d.points ? ` · ${num(d.points)} pts` : ''}`
                  : `${dayText(d.date, { weekday: 'short', day: 'numeric', month: 'short' })} · not active`;
                return <i key={i} className={`se-cal-cell is-l${level(d)}`} title={title} />;
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function StudentEngagement({ candidateId, firstName = 'The student', onLoaded }) {
  const [journey, setJourney] = useState('');
  const [state, setState] = useState({ loading: true, error: '', data: null });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => { setJourney(''); }, [candidateId]);

  useEffect(() => {
    const controller = new AbortController();
    setState((s) => ({ ...s, loading: true, error: '' }));
    getStudentEngagement(candidateId, journey, { signal: controller.signal })
      .then((data) => { setState({ loading: false, error: '', data: data || null }); onLoaded?.(data || null); })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setState({ loading: false, error: apiErrorMessage(err, 'Could not load the app activity.'), data: null });
      });
    return () => controller.abort();
  }, [candidateId, journey, attempt]);

  const { loading, error, data } = state;

  const head = (
    <div className="se-section">
      <div>
        <h3>On the app</h3>
        <p>What {firstName} sees in the mobile app: streak, daily rings, rank, badges and insights</p>
      </div>
      {data && data.journeys.length > 1 && (
        <div className="se-seg" role="tablist" aria-label="Season">
          {data.journeys.map((key) => (
            <button key={key} type="button" role="tab" aria-selected={data.journey === key} className={data.journey === key ? 'active' : ''} onClick={() => setJourney(key)} disabled={loading}>
              {key.replace('/', ' ')}
            </button>
          ))}
        </div>
      )}
    </div>
  );

  if (!data) {
    return (
      <>
        {head}
        <section className="s360-card se-state">
          {loading && <p><Icon className="fa fa-spinner fa-spin" /> Loading app activity…</p>}
          {!loading && error && (
            <>
              <p role="alert">{error}</p>
              <button type="button" className="s360-btn-ghost" onClick={() => setAttempt((n) => n + 1)}><Icon className="ti ti-refresh" /> Retry</button>
            </>
          )}
        </section>
      </>
    );
  }

  const { goals, rings, streak, progress, focus, last30Days: last30 } = data;
  const today = progress?.today;
  const week = progress?.week || [];
  const todayIso = today?.date || data.history[data.history.length - 1]?.date;
  const earned = Object.fromEntries((data.badges || []).map((b) => [String(b.type).toUpperCase(), b]));
  const badgeTotal = (data.badges || []).reduce((sum, b) => sum + b.count, 0);
  const places = BOARDS.map(([board, period, label]) => ({ label, place: data.leaderboard?.[board]?.[period] })).filter((p) => p.place);
  const gap = progress && progress.targetScore > 0 ? progress.targetScore - progress.mockAvg : null;
  const accuracy30 = last30.questions > 0 ? Math.round((last30.correct / last30.questions) * 100) : null;
  const neverActive = !streak.lastActiveOn && data.points === 0 && badgeTotal === 0;
  const focusMax = Math.max(1, ...(focus?.week || []).map((d) => FOCUS_MODES.reduce((sum, [key]) => sum + (d[key] || 0), 0)));
  const hub = data.improvementHub;

  return (
    <>
      {head}

      {neverActive && (
        <section className="s360-card se-state">
          <p><Icon className="ti ti-info-circle" /> {firstName} has not used the app to learn or practise yet. The figures below fill in once they do.</p>
        </section>
      )}

      <div className={`se-grid se-grid-3${loading ? ' is-loading' : ''}`}>
        <Panel title="Streak and today" icon="fa fa-fire" action={<Streak days={streak.current} />}>
          <div className="se-streak">
            <TwinRing learn={rings.learn} practice={rings.practice} size={148}>
              <strong className="se-streak-n">{streak.current}</strong>
              <span className="se-streak-l">day streak</span>
            </TwinRing>
            <div className="se-streak-side">
              <RingLegend
                learn={rings.learn} practice={rings.practice}
                learnNote={`${today ? duration(today.learnSeconds) : '0m'} of ${duration(goals.learnMinutes * 60)} today`}
                practiceNote={`${today ? num(today.questions) : 0} of ${plural(goals.questions, 'question')} today`}
              />
            </div>
          </div>
          <div className="se-facts">
            <Fact label="Best streak" value={plural(streak.best, 'day')} />
            <Fact label="Last active" value={streak.lastActiveOn ? (streak.lastActiveOn === todayIso ? 'Today' : dayText(streak.lastActiveOn)) : 'Never'} tone={streak.lastActiveOn ? undefined : 'low'} />
            <Fact label="Right today" value={today && today.questions > 0 ? `${today.correct} / ${today.questions}` : '—'} />
          </div>
        </Panel>

        <Panel title="This week" icon="ti ti-calendar" action={<span className="s360-muted">Mon to Sun</span>}>
          {week.length === 0 ? <p className="s360-attend-note">The week appears once {firstName} is enrolled on a season.</p> : (
            <>
              <ul className="se-week">
                {week.map((d, i) => (
                  <li key={d.date} className={d.date === todayIso ? 'is-today' : d.date > todayIso ? 'is-upcoming' : ''}>
                    <TwinRing learn={d.learn * 100} practice={d.practice * 100} size={38} label={`${dayText(d.date, { weekday: 'long' })}: Learn ${clampPct(d.learn * 100)}%, Practice ${clampPct(d.practice * 100)}%`} />
                    <span>{WEEKDAYS[i]}</span>
                  </li>
                ))}
              </ul>
              <div className="se-facts">
                <Fact label="Watch time" value={duration(progress.watchTimeMinutes * 60)} note="lectures this week" />
                <Fact label="Quizzes" value={num(progress.quizzesDone)} note="done this week" />
                <Fact label="Questions solved" value={num(progress.questionsSolved)} note="this season" />
              </div>
            </>
          )}
        </Panel>

        <Panel title="Readiness and rank" icon="ti ti-target" action={<span className="s360-count-chip"><Icon className="fa fa-star" /> {num(data.points)} pts</span>}>
          {!progress ? <p className="s360-attend-note">{firstName} is not enrolled on a season yet, so the app shows no readiness or rank.</p> : (
            <>
              <div className="se-ready">
                <strong>{progress.readiness}%</strong>
                <div>
                  <span>Ready, by the app's measure</span>
                  <small>
                    {gap == null ? 'No target score is set for the batch.'
                      : gap > 0 ? `${num(gap)} marks away from the target of ${num(progress.targetScore)}.`
                        : `Reached the target of ${num(progress.targetScore)} marks.`}
                  </small>
                </div>
              </div>
              <div className="se-bar" aria-hidden="true"><i style={{ width: `${clampPct(progress.readiness)}%` }} /></div>
              <div className="se-facts">
                <Fact label="Mock average" value={num(progress.mockAvg)} note={progress.scoreTrend.length > 1 ? `${progress.scoreDeltaPoints >= 0 ? '+' : ''}${progress.scoreDeltaPoints} over ${progress.scoreTrend.length} mocks` : undefined} />
                <Fact label="Batch rank" value={progress.batchRank > 0 ? `#${progress.batchRank}` : '—'} note="by points" />
                <Fact label="Percentile" value={progress.batchRank > 0 ? `${progress.percentile}` : '—'} note="in the batch" />
              </div>
            </>
          )}
          {places.length > 0 && (
            <ul className="se-places">
              {places.map((p) => <li key={p.label}><span>{p.label}</span><b>{ordinal(p.place.rank)}</b><small>{num(p.place.score)} pts</small></li>)}
            </ul>
          )}
        </Panel>
      </div>

      <div className={`se-grid se-grid-cal${loading ? ' is-loading' : ''}`}>
        <Panel title="Activity, last 12 weeks" icon="ti ti-calendar-stats" action={<span className="s360-muted">A day counts when anything is learnt or attempted</span>}>
          <ActivityCalendar history={data.history} />
          <div className="se-cal-foot">
            <span className="se-cal-key">Less <i className="se-cal-cell is-l0" /><i className="se-cal-cell is-l1" /><i className="se-cal-cell is-l2" /><i className="se-cal-cell is-l3" /><i className="se-cal-cell is-l4" /> Both rings closed</span>
          </div>
          <div className="se-facts se-facts-5">
            <Fact label="Active days" value={`${last30.activeDays} / 30`} note="last 30 days" tone={last30.activeDays < 8 ? 'low' : undefined} />
            <Fact label="Learning time" value={duration(last30.learnSeconds)} note="last 30 days" />
            <Fact label="Questions" value={num(last30.questions)} note="last 30 days" />
            <Fact label="Accuracy" value={accuracy30 == null ? '—' : `${accuracy30}%`} note="of those attempted" />
            <Fact label="Points earned" value={num(last30.points)} note="last 30 days" />
          </div>
        </Panel>

        <Panel title="Badges" icon="ti ti-medal" action={<span className="s360-count-chip">{badgeTotal} earned</span>}>
          <ul className="se-badges">
            {BADGES.map((badge) => {
              const own = earned[badge.type];
              return (
                <li key={badge.type} className={own ? 'is-earned' : ''} title={badge.how}>
                  <BadgeDot type={badge.type} count={own?.count || 0} title={badge.how} />
                  <div>
                    <strong>{badge.name}</strong>
                    <small>{own ? `${own.count > 1 ? `${own.count} times · ` : ''}last on ${epochDayText(own.lastAwardedAt, { day: 'numeric', month: 'short' })}` : 'Not earned yet'}</small>
                  </div>
                </li>
              );
            })}
          </ul>
        </Panel>
      </div>

      <div className={`se-grid se-grid-2${loading ? ' is-loading' : ''}`}>
        <Panel title="What the app tells them" icon="ti ti-info-circle" action={hub ? <span className="s360-count-chip">{num(hub.recoverableMarks)} marks recoverable</span> : null}>
          {data.insights.length === 0 && !hub && <p className="s360-attend-note">No insights yet. They appear once there is enough activity and test data.</p>}
          <ul className="se-insights">
            {data.insights.map((insight) => {
              const tone = TONES[insight.tone] || TONES.tip;
              return (
                <li key={insight.id} className={`is-${TONES[insight.tone] ? insight.tone : 'tip'}`}>
                  <Icon className={tone.icon} />
                  <div>
                    <small>{tone.label}</small>
                    <strong>{insight.title}</strong>
                    <p>{insight.body}</p>
                  </div>
                </li>
              );
            })}
          </ul>
          {hub && hub.priorityAreas.length > 0 && (
            <>
              <h4 className="se-sub">Weakest chapters{hub.urgency ? ` · ${hub.urgency.toLowerCase()} urgency` : ''}</h4>
              <ul className="se-areas">
                {hub.priorityAreas.map((area) => (
                  <li key={`${area.subject}-${area.chapter}`}>
                    <div><strong>{area.chapter}</strong><small>{area.subject}</small></div>
                    <div className="se-bar is-warn" aria-hidden="true"><i style={{ width: `${clampPct(area.accuracy)}%` }} /></div>
                    <b>{area.accuracy}%</b>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Panel>

        <div className="se-stack">
          <Panel title="Subject strength" icon="ti ti-pie-chart" action={<span className="s360-muted">Mastery, as the app shows it</span>}>
            {!progress || progress.subjects.length === 0 ? <p className="s360-attend-note">Appears after the first reported test or practice of the season.</p> : (
              <ul className="se-areas">
                {progress.subjects.map((subject) => (
                  <li key={subject.key}>
                    <div><strong>{subject.name}</strong></div>
                    <div className="se-bar" aria-hidden="true"><i style={{ width: `${clampPct(subject.mastery)}%` }} /></div>
                    <b>{subject.mastery}%</b>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title="Focus timer" icon="ti ti-timer" action={<Streak days={focus.streak} />}>
            {focus.weekSeconds === 0 && focus.lastWeekSeconds === 0 && focus.bestStreak === 0 ? <p className="s360-attend-note">{firstName} has not used the focus timer.</p> : (
              <>
                <ul className="se-focus" aria-label="Focus time per day this week">
                  {focus.week.map((d, i) => {
                    const total = FOCUS_MODES.reduce((sum, [key]) => sum + (d[key] || 0), 0);
                    return (
                      <li key={d.date} title={`${dayText(d.date, { weekday: 'short', day: 'numeric', month: 'short' })} · ${duration(total)}${total ? ` (${FOCUS_MODES.filter(([key]) => d[key] > 0).map(([key, label]) => `${label} ${duration(d[key])}`).join(', ')})` : ''}`}>
                        <span className="se-focus-col">
                          {FOCUS_MODES.map(([key]) => (d[key] > 0 ? <i key={key} className={`is-${key.toLowerCase()}`} style={{ height: `${(d[key] / focusMax) * 100}%` }} /> : null))}
                        </span>
                        <small>{WEEKDAYS[i]}</small>
                      </li>
                    );
                  })}
                </ul>
                <div className="se-facts">
                  <Fact label="This week" value={duration(focus.weekSeconds)} note={`${plural(focus.sessionsThisWeek, 'session')} · last week ${duration(focus.lastWeekSeconds)}`} />
                  <Fact label="Today" value={duration(focus.todaySeconds)} />
                  <Fact label="Best streak" value={plural(focus.bestStreak, 'day')} note="15 min or more a day" />
                </div>
              </>
            )}
          </Panel>
        </div>
      </div>
    </>
  );
}
