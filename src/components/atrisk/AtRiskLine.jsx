import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Icon from '../Icon';
import { usePermission } from '../../lib/userStore';
import { PERMS } from '../../lib/permissions';
import { LEVEL_LABELS, STATUS_LABELS, getRadarStudent } from '../../lib/atRiskApi';
import './atRisk.css';

const RADAR_PERMS = [PERMS.AT_RISK_VIEW, PERMS.AT_RISK_MANAGE, PERMS.AT_RISK_OWN_VIEW, PERMS.AT_RISK_OWN_ACT];

/**
 * The student's place on the At-Risk Radar in one strip, for Student 360:
 * the level, the main reason (the others open under it), the flag's status
 * and a link to the radar.
 * Shows nothing for a viewer without a radar permission, a student the radar
 * has not measured, or one outside the viewer's class.
 *
 *   <AtRiskLine candidateId={6284} />
 */
export default function AtRiskLine({ candidateId }) {
  const navigate = useNavigate();
  const { canAny } = usePermission();
  const allowed = canAny(RADAR_PERMS);
  const [student, setStudent] = useState(null);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    setStudent(null);
    if (!allowed || !candidateId) return undefined;
    const controller = new AbortController();
    getRadarStudent(candidateId, { signal: controller.signal }).then(setStudent).catch(() => {});
    return () => controller.abort();
  }, [allowed, candidateId]);

  if (!student) return null;
  const more = student.reasons.length - 1;
  return (
    <div className="arr-s360-line" data-testid="s360-at-risk-line">
      <span className={`arr-level is-${student.level}`}>{LEVEL_LABELS[student.level]} risk</span>
      <div className="arr-s360-text">
        {student.reasons[0]?.text || 'Nothing on watch on the At-Risk Radar.'}
        {more > 0 ? <> <button type="button" className="arr-link-btn" aria-expanded={showAll} onClick={() => setShowAll((open) => !open)}>{showAll ? 'Show less' : `+${more} more`}</button></> : null}
        {showAll && more > 0 ? <ul>{student.reasons.slice(1).map((reason) => <li key={reason.text}>{reason.text}</li>)}</ul> : null}
      </div>
      <div className="arr-s360-side">
        {student.flag ? <span className={`arr-status is-${student.flag.status}`}>{STATUS_LABELS[student.flag.status]}{student.flag.owner ? `: ${student.flag.owner.name}` : ''}</span> : null}
        <button type="button" className="arr-link-btn" onClick={() => navigate(`/at-risk?student=${student.candidateId}`)}>Open in Radar</button>
      </div>
    </div>
  );
}
