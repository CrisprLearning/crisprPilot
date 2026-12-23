/**
 * What Batch Performance works out from the two reads it makes
 * (lib/batchPerformanceApi.js): the flags on a student, the bands and short
 * lists of the cards, the Community lists. The page and its PDF report
 * (components/batchReport) both take their figures from here, so the two
 * always say the same thing. No JSX and no formatting.
 */

const mean = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);

// ── Students ────────────────────────────────────────────────────────────
// A student who sat tests whose papers carry no total has tests but no
// score: that is "not scored yet", never "no tests".
export const isUnscored = (s) => s.performance == null && s.testsCounted > 0;

/** The flags of the roster: [tone, label] pairs. */
export function flagsFor(s) {
  const flags = [];
  if (isUnscored(s)) flags.push(['ghost', 'Not scored yet']);
  else if (s.performance == null) flags.push(['ghost', 'No tests']);
  else if (s.performance < 50) flags.push(['low', 'Low scores']);
  if (s.performanceDelta != null && s.performanceDelta <= -10) flags.push(['fair', 'Slipping']);
  if (s.attendance.tracked && s.attendance.percent != null && s.attendance.percent < 75) flags.push(['low', 'Low attendance']);
  if (s.lectures === 0) flags.push(['fair', 'No lectures yet']);
  if (s.activity && s.activity.activeDays === 0) flags.push(['fair', 'Not on the app']);
  if (s.feesOverdue > 0) flags.push(['fair', 'Fees overdue']);
  if (s.onLeave) flags.push(['ghost', 'On leave']);
  if (s.status !== 'active') flags.push(['ghost', 'Inactive']);
  return flags;
}
export const needsAttention = (s) => flagsFor(s).some(([tone]) => tone === 'low');

/** Students by rank, then name; those without a rank last. */
export function byRank(students) {
  return [...students].sort((a, b) => {
    if (a.rank == null && b.rank == null) return a.name.localeCompare(b.name);
    if (a.rank == null) return 1;
    if (b.rank == null) return -1;
    return a.rank - b.rank || a.name.localeCompare(b.name);
  });
}

// ── The cards ───────────────────────────────────────────────────────────
/** Points (share of the total) the batch is above or below everyone who sat the test; null when unknown. */
export const testGap = (t) => (t.everyoneAverage != null && t.max ? Math.round(((t.average - t.everyoneAverage) / t.max) * 100) : null);
/** Percent of the batch that sat the test; null when the strength is unknown. */
export const testTurnout = (t) => (t.strength > 0 ? Math.round((t.attempted / t.strength) * 100) : null);

/** Everything the cards derive from the report, once. */
export function performanceView(report) {
  const students = report.students || [];
  const scopeBatches = report.scope.batches || [];
  const scored = students.filter((s) => s.performance != null);
  const byScore = [...scored].sort((a, b) => b.performance - a.performance || a.name.localeCompare(b.name));
  const moved = scored.filter((s) => s.performanceDelta != null);
  const tracked = students.filter((s) => s.attendance.tracked && s.attendance.percent != null);
  const tests = report.tests || [];
  const turnout = tests.filter((t) => t.strength > 0).map((t) => (t.attempted / t.strength) * 100);

  const bands = Array.from({ length: 10 }, (_, i) => ({ from: i * 10, count: 0 }));
  scored.forEach((s) => { bands[Math.min(9, Math.floor(s.performance / 10))].count++; });

  const lectureBands = [['none', 'Not started', (p) => p === 0], ['low', 'Under 25%', (p) => p > 0 && p < 25], ['fair', '25–49%', (p) => p >= 25 && p < 50], ['mid', '50–74%', (p) => p >= 50 && p < 75], ['good', '75% and up', (p) => p >= 75]]
    .map(([tone, label, test]) => ({ key: label, tone, label, value: students.filter((s) => s.lectures != null && test(s.lectures)).length }));

  return {
    students, scopeBatches, scored, tests,
    strength: scopeBatches.reduce((s, b) => s + (b.strength || 0), 0),
    top: byScore.slice(0, 5),
    improved: [...moved].filter((s) => s.performanceDelta > 0).sort((a, b) => b.performanceDelta - a.performanceDelta).slice(0, 5),
    slipping: [...moved].filter((s) => s.performanceDelta < 0).sort((a, b) => a.performanceDelta - b.performanceDelta).slice(0, 5),
    median: byScore.length ? byScore[Math.floor((byScore.length - 1) / 2)].performance : null,
    best: byScore[0]?.performance ?? null,
    lowest: byScore[byScore.length - 1]?.performance ?? null,
    turnout: turnout.length ? Math.round(mean(turnout)) : null,
    bands,
    lectureBands,
    attendanceBands: [
      { key: 'good', tone: 'good', label: 'High (85%+)', value: tracked.filter((s) => s.attendance.percent >= 85).length },
      { key: 'fair', tone: 'fair', label: 'Fair (70–84%)', value: tracked.filter((s) => s.attendance.percent >= 70 && s.attendance.percent < 85).length },
      { key: 'low', tone: 'low', label: 'Low (under 70%)', value: tracked.filter((s) => s.attendance.percent < 70).length },
      { key: 'none', tone: 'none', label: 'Not tracked', value: students.length - tracked.length },
    ],
    lowAttendance: [...tracked].filter((s) => s.attendance.percent < 75).sort((a, b) => a.attendance.percent - b.attendance.percent).slice(0, 5),
    hasActivity: students.some((s) => s.activity),
    hasMentors: (report.mentors?.mentors || []).length > 0,
  };
}

/**
 * How many of the questions have their answers on record. Some test reports
 * say only how many answers were right: their questions count as asked and
 * right, but which of the rest were wrong and which left out is not known, so
 * attempt rate and accuracy leave them out.
 */
export function questionSplit(q) {
  const split = q ? (q.breakdownAsked ?? q.asked) : 0;
  return {
    split,
    unsplit: q ? Math.max(0, q.asked - split) : 0,
    unknown: q ? Math.max(0, q.asked - q.correct - q.wrong - q.skipped) : 0,
  };
}

/** The six weakest, or the six strongest, chapters (the API lists them weakest first). */
export const chapterList = (chapters, view) => (view === 'weak' ? chapters.slice(0, 6) : [...chapters].reverse().slice(0, 6));
export const chapterName = (c) => c.name.replace(/^Chapter \d+:\s*/, '');
export const chapterSubject = (c) => c.subject.replace(/^Plus (One|Two) - /, (_, y) => `${y === 'One' ? '+1' : '+2'} `).replace('Mathemtatics', 'Maths');

// ── Community ───────────────────────────────────────────────────────────
/** A leaderboard's entries, for the students in view. */
export const boardEntries = (board, byId) => (board?.entries || []).filter((e) => byId.has(e.id));

/** "Most Consistent": the app's list when its job has run; otherwise the longest streaks. */
export function consistentStudents(consistency, students, byId) {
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
  return { fromApp, rows };
}

/** Who holds a badge, most times first. */
export function badgeHolders(students, type) {
  return students
    .map((s) => ({ student: s, count: s.badges.find((b) => String(b.type).toUpperCase() === type)?.count || 0 }))
    .filter((h) => h.count > 0).sort((a, b) => b.count - a.count || a.student.name.localeCompare(b.student.name));
}
export const mostDecorated = (students) => [...students].filter((s) => s.badgeCount > 0).sort((a, b) => b.badgeCount - a.badgeCount || a.name.localeCompare(b.name)).slice(0, 5);
export const topStreaks = (students) => [...students].filter((s) => s.streak > 0).sort((a, b) => b.streak - a.streak || a.name.localeCompare(b.name)).slice(0, 5);
