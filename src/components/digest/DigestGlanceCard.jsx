import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from '../Icon';
import { usePermission } from '../../lib/userStore';
import { PERMS } from '../../lib/permissions';
import { formatMoney } from '../../lib/money';
import { getDailyDigest } from '../../lib/dailyDigestApi';
import '../../pages/DailyDigestPage.css';

// Home → Yesterday at a glance: five numbers of yesterday's digest, each a
// link to its page. Shown only to those who can open the Daily Digest
// (digest.view); it draws nothing while loading or when the digest cannot be read.
export default function DigestGlanceCard() {
  const { canAny } = usePermission();
  const allowed = canAny([PERMS.DIGEST_VIEW, PERMS.DIGEST_MANAGE]);
  const [digest, setDigest] = useState(null);

  useEffect(() => {
    if (!allowed) return undefined;
    const controller = new AbortController();
    getDailyDigest({}, { signal: controller.signal }).then((data) => setDigest(data?.digest || null)).catch(() => {});
    return () => controller.abort();
  }, [allowed]);

  if (!allowed || !digest) return null;
  const { collections, admissions, absentees, tickets, classes } = digest;
  if (!collections && !admissions && !absentees && !tickets && !classes) return null;

  return (
    <div className="home-section dg-glance" data-testid="digest-glance">
      <div className="home-section-head">
        <h2>Yesterday at a Glance</h2>
        <span className="dg-glance-head-actions">
          <span className="home-section-hint">{digest.label}</span>
          <Link className="dg-glance-open" to="/daily-digest">Open the Daily Digest <Icon className="fa fa-long-arrow-right" /></Link>
        </span>
      </div>
      <div className="home-card dg-glance-items">
        {collections ? <Link to={collections.link}><span>Collected, net</span><strong>{formatMoney(collections.net)}</strong><small>{collections.count} {collections.count === 1 ? 'payment' : 'payments'}</small></Link> : null}
        {admissions ? <Link to={admissions.link}><span>New enrollments</span><strong>{admissions.enrollments.count}</strong><small>{admissions.leads ? `${admissions.leads.new} new leads` : `${admissions.batchJoins.count} joined a batch`}</small></Link> : null}
        {absentees ? <Link to={absentees.link}><span>Absent</span><strong>{absentees.totals.absent} of {absentees.totals.members}</strong><small>{absentees.totals.percent}% where there was class</small></Link> : null}
        {tickets ? <Link to={tickets.link}><span>Open tickets</span><strong>{tickets.open}</strong><small>{tickets.unassigned} unassigned</small></Link> : null}
        {classes ? <Link to={classes.link}><span>Classes not conducted</span><strong>{classes.notConducted} of {classes.scheduled}</strong><small>{classes.cancelled} cancelled</small></Link> : null}
      </div>
    </div>
  );
}
