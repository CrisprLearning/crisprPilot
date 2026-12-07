// Pace and possible copying in a quiz that is going on, worked out in the
// browser from the live monitor's seats (QuizLiveMonitor). Nothing here is
// sent to or stored by the server: it is a hint for the invigilator to go and
// look, not a finding.
//
// Pace. The ideal time for a question is the quiz's duration divided by its
// questions. A student's pace is the time they have used divided by the
// questions they have answered. Sections differ (biology goes faster), so
// pace is only ever compared roughly.
//
// Possible copying. Two students are suspected when BOTH hold:
//   - similar answers: over the questions both have answered, nearly all the
//     answers are the same AND they share several identical WRONG answers.
//     Agreeing on right answers proves nothing (two good students agree), so
//     the shared mistakes are what counts;
//   - similar pace: they are moving through the paper at about the same
//     speed, and spent about the same time on the questions they share.
// Suspected pairs that share a student are joined into one group, so three
// students copying from each other come out as one group of three.

const CHOICES = new Set(['A', 'B', 'C', 'D']);

// Thresholds. The checks scale down for a short quiz but never below these.
const MIN_COMMON = 5;            // questions both must have answered
const COMMON_SHARE = 0.25;       // …or this share of the paper, if larger
const MIN_AGREEMENT = 0.85;      // share of common answers that are identical
const MIN_SAME_WRONG = 3;        // identical wrong answers
const WRONG_OVERLAP = 0.6;       // of the questions either got wrong, the share with the same wrong answer
const MIN_PACE_RATIO = 0.75;     // slower pace / faster pace
const MAX_TIME_GAP = 0.45;       // average relative difference of time spent per shared question

/**
 * How a student is moving through the paper.
 * → { secondsPerQuestion, idealSecondsPerQuestion, ratio, label } — ratio is
 *   their time per question over the ideal (1 = on pace, above 1 = slower);
 *   null figures until they have answered something.
 */
export function paceOf(seat, quiz, serverNow) {
  const total = Number(quiz?.totalQuestions) || seat.total || 0;
  const ideal = total > 0 && quiz?.duration ? (Number(quiz.duration) * 60) / total : null;
  const end = seat.state === 'completed' && seat.finishedAt ? seat.finishedAt : Math.min(serverNow, seat.endsAt || serverNow);
  const used = Math.max(0, end - seat.startedAt);
  if (!seat.answered || used <= 0) return { secondsPerQuestion: null, idealSecondsPerQuestion: ideal, ratio: null, label: 'Not started answering' };

  const perQuestion = used / seat.answered;
  const ratio = ideal ? perQuestion / ideal : null;
  let label = 'On pace';
  if (ratio !== null && ratio < 0.5) label = 'Much faster than the paper allows for';
  else if (ratio !== null && ratio < 0.8) label = 'Ahead of pace';
  else if (ratio !== null && ratio > 1.6) label = 'Well behind pace';
  else if (ratio !== null && ratio > 1.2) label = 'Behind pace';
  return { secondsPerQuestion: perQuestion, idealSecondsPerQuestion: ideal, ratio, label };
}

// What two sheets have in common. `key` is the answer key; all three strings
// run over the paper in the same order, "-" where there is nothing.
function compare(a, b, key) {
  let common = 0;
  let same = 0;
  let sameWrong = 0;
  let eitherWrong = 0;
  let timeGap = 0;
  let timed = 0;
  const length = Math.min(a.answers.length, b.answers.length);
  for (let i = 0; i < length; i += 1) {
    const x = a.answers[i];
    const y = b.answers[i];
    if (!CHOICES.has(x) || !CHOICES.has(y)) continue;
    common += 1;
    const right = key[i];
    const known = CHOICES.has(right);
    if (x === y) {
      same += 1;
      if (known && x !== right) sameWrong += 1;
    }
    if (known && (x !== right || y !== right)) eitherWrong += 1;

    const tx = a.times?.[i] || 0;
    const ty = b.times?.[i] || 0;
    if (tx > 0 && ty > 0) {
      timeGap += Math.abs(tx - ty) / Math.max(tx, ty);
      timed += 1;
    }
  }
  return { common, same, sameWrong, eitherWrong, timeGap: timed ? timeGap / timed : null };
}

/**
 * Groups of students who may be copying from each other.
 * @param seats   the monitor's seats (with `answers`, `times`, `answered`, `startedAt`, …)
 * @param quiz    the monitor's quiz ({ totalQuestions, duration, answerKey })
 * @param serverNow  the server's time now, in epoch seconds
 * → { groups: [{ number, attemptIds, pairs: [{ a, b, common, same, sameWrong }] }],
 *     byAttempt: { [attemptId]: group number } }
 */
export function findCopyGroups(seats, quiz, serverNow) {
  const key = String(quiz?.answerKey || '');
  const total = Number(quiz?.totalQuestions) || key.length;
  const minCommon = Math.max(MIN_COMMON, Math.ceil(total * COMMON_SHARE));
  // A short paper cannot give three shared mistakes; two will do there.
  const minSameWrong = total < 12 ? 2 : MIN_SAME_WRONG;

  const candidates = seats.filter((seat) => typeof seat.answers === 'string' && seat.answered >= minCommon && seat.state !== 'time_up');
  const pace = new Map(candidates.map((seat) => [seat.attemptId, paceOf(seat, quiz, serverNow).secondsPerQuestion]));

  const parent = new Map(candidates.map((seat) => [seat.attemptId, seat.attemptId]));
  const find = (id) => {
    let root = id;
    while (parent.get(root) !== root) root = parent.get(root);
    parent.set(id, root);
    return root;
  };
  const pairs = [];

  for (let i = 0; i < candidates.length; i += 1) {
    for (let j = i + 1; j < candidates.length; j += 1) {
      const a = candidates[i];
      const b = candidates[j];
      // The same student twice (a retake) is not two people.
      if (a.candidateId === b.candidateId) continue;

      const pa = pace.get(a.attemptId);
      const pb = pace.get(b.attemptId);
      if (!pa || !pb || Math.min(pa, pb) / Math.max(pa, pb) < MIN_PACE_RATIO) continue;

      const found = compare(a, b, key);
      if (found.common < minCommon) continue;
      if (found.same / found.common < MIN_AGREEMENT) continue;
      if (found.sameWrong < minSameWrong) continue;
      if (found.eitherWrong > 0 && found.sameWrong / found.eitherWrong < WRONG_OVERLAP) continue;
      if (found.timeGap !== null && found.timeGap > MAX_TIME_GAP) continue;

      pairs.push({ a: a.attemptId, b: b.attemptId, common: found.common, same: found.same, sameWrong: found.sameWrong });
      parent.set(find(a.attemptId), find(b.attemptId));
    }
  }

  // Groups are numbered by their earliest attempt, so a group keeps its
  // number from one refresh to the next while its members stay the same.
  const members = new Map();
  pairs.forEach((pair) => {
    [pair.a, pair.b].forEach((id) => {
      const root = find(id);
      if (!members.has(root)) members.set(root, new Set());
      members.get(root).add(id);
    });
  });
  const groups = [...members.entries()]
    .map(([root, ids]) => ({
      attemptIds: [...ids].sort((x, y) => x - y),
      pairs: pairs.filter((pair) => find(pair.a) === root),
    }))
    .sort((x, y) => x.attemptIds[0] - y.attemptIds[0])
    .map((group, index) => ({ number: index + 1, ...group }));

  const byAttempt = {};
  groups.forEach((group) => group.attemptIds.forEach((id) => { byAttempt[id] = group.number; }));
  return { groups, byAttempt };
}
