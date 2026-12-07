import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { PERMS } from '../../lib/permissions';
import { getCoverageTracker } from '../../lib/syllabusCoverageApi';
import { formatDate, formatHours, verdictTone } from '../../lib/syllabusCoverageModel';
import { usePermission } from '../../lib/userStore';
import Icon from '../Icon';
import './BatchCoverageSummary.css';

// One line of syllabus coverage on the batch page, linking to the tracker.
// It draws nothing for an admin who may not see coverage, or when the batch's
// coverage cannot be read (a class teacher looking at another class).
export default function BatchCoverageSummary({ batchId }) {
  const { canAny } = usePermission();
  const allowed = canAny([PERMS.SYLLABUS_COVERAGE_VIEW, PERMS.SYLLABUS_COVERAGE_OWN_VIEW]);
  const [tracker, setTracker] = useState(null);

  useEffect(() => {
    if (!allowed || !batchId) return undefined;
    let alive = true;
    setTracker(null);
    getCoverageTracker(batchId).then((answer) => { if (alive) setTracker(answer); }).catch(() => {});
    return () => { alive = false; };
  }, [allowed, batchId]);

  if (!allowed || !tracker) return null;
  const o = tracker.overall;
  const tone = verdictTone(o.verdict);

  return (
    <Link className={`bcs is-${tone}`} to={`/syllabus-coverage?batch=${batchId}`} data-testid="batch-coverage-summary">
      <Icon className="ti ti-list-check" />
      <span className="bcs-title">Syllabus coverage</span>
      {tracker.hasPlan ? (
        <>
          <span className="bcs-bar" aria-hidden="true"><span style={{ width: `${Math.min(100, o.percent)}%` }} /></span>
          <strong>{o.percent}%</strong>
          <span>{formatHours(o.coveredMinutes)} of {formatHours(o.plannedMinutes)}</span>
          <span className="bcs-verdict">{o.verdict.label}</span>
          {o.projectedFinish && !o.completedOn ? <span>Projected finish {formatDate(o.projectedFinish)}</span> : null}
          {tracker.mostBehind ? <span>Most behind: {tracker.mostBehind.subject}</span> : null}
        </>
      ) : <span>No plan yet</span>}
      <span className="bcs-open">{tracker.hasPlan ? 'Open tracker' : (tracker.canManage ? 'Build the plan' : 'Open tracker')} <Icon className="ti ti-angle-right" /></span>
    </Link>
  );
}
