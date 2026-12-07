import React from 'react';
import { Link } from 'react-router-dom';
import Icon from '../Icon';
import { formatMoney } from '../../lib/money';

// One day's digest drawn section by section: the same data the morning email
// carries, each section with a link to the page that lists the same rows.

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// "4 Dec" from 'YYYY-MM-DD'
export function shortDay(iso) {
  if (!iso) return '';
  const [, m, d] = String(iso).split('-').map(Number);
  return `${d} ${MONTHS[m - 1]}`;
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const percent = (value) => `${Number(value || 0)}%`;

// A section is drawn like a Commerce Reports result: a header card (icon, title
// and the links to the pages behind the numbers), a row of stat cards, the small
// breakdowns, then the full-width tables.
function Section({ id, icon, title, link, linkLabel, extraLinks = [], children }) {
  return (
    <section className="dg-section" data-testid={`digest-section-${id}`}>
      <header className="crp-result-header dg-section-head">
        <div className="crp-result-title">
          <span className="crp-result-icon"><Icon className={`ti ${icon}`} /></span>
          <h3>{title}</h3>
        </div>
        <div className="dg-section-links">
          {extraLinks.filter((item) => item.to).map((item) => <Link key={item.to} to={item.to}>{item.label}</Link>)}
          {link ? <Link to={link} data-testid={`digest-link-${id}`}>{linkLabel} <Icon className="ti ti-arrow-right" /></Link> : null}
        </div>
      </header>
      {children}
    </section>
  );
}

// The shared stat-icon colour of each tone.
const TONES = { good: 'green', warn: 'orange', bad: 'red' };

function Figure({ icon = 'ti-bar-chart', label, value, note, tone }) {
  return (
    <div className="stat-card dg-figure">
      <div className={`stat-icon ${TONES[tone] || 'teal'}`}><Icon className={`ti ${icon}`} /></div>
      <div className="stat-info">
        <h3 className="dg-figure-value">{value}</h3>
        <p>{label}</p>
        {note ? <small className="dg-figure-note">{note}</small> : null}
      </div>
    </div>
  );
}

// A full-width table, in the shared table card.
function WideTable({ testId, children }) {
  return (
    <div className="students-table-container dg-table-card">
      <table className="students-table crp-table dg-table" data-testid={testId}>{children}</table>
    </div>
  );
}

// A small breakdown table, in the shared breakdown box.
function Breakdown({ testId, children }) {
  return (
    <div className="crp-breakdown">
      <table className="dg-mini" data-testid={testId}>{children}</table>
    </div>
  );
}

function Collections({ data }) {
  const change = data.lastWeek ? data.net - data.lastWeek.net : null;
  return (
    <Section id="collections" icon="ti-wallet" title="Collections" link={data.link} linkLabel="Payments report" extraLinks={[{ to: data.hostelLink, label: 'Hostel payments' }]}>
      <div className="orders-stats-row dg-figures">
        <Figure icon="ti-wallet" label="Net collected" value={formatMoney(data.net)} note={`${formatMoney(data.total)} received in ${plural(data.count, 'payment', 'payments')}`} tone="good" />
        <Figure icon="ti-back-left" label="Refunded" value={formatMoney(data.refunded)} note={plural(data.refundCount, 'refund', 'refunds')} />
        <Figure icon="ti-calendar" label="Month to date" value={formatMoney(data.monthToDate?.net ?? 0)} note={`${shortDay(data.monthToDate?.from)} to ${shortDay(data.monthToDate?.to)}, ${plural(data.monthToDate?.count ?? 0, 'payment', 'payments')}`} />
        <Figure icon="ti-stats-up"
          label={`Same day last week (${shortDay(data.lastWeek?.from)})`}
          value={formatMoney(data.lastWeek?.net ?? 0)}
          note={change === null || change === 0 ? 'The same as that day' : `${change > 0 ? 'Up' : 'Down'} ${formatMoney(Math.abs(change))} on that day`}
        />
      </div>
      <div className="crp-breakdowns dg-columns">
        <Breakdown testId="digest-by-type">
          <thead><tr><th>By type</th><th className="crp-num">Payments</th><th className="crp-num">Amount</th></tr></thead>
          <tbody>
            {(data.byType || []).map((row) => <tr key={row.type}><td>{row.label}</td><td className="crp-num">{row.count}</td><td className="crp-num">{formatMoney(row.amount)}</td></tr>)}
            {(data.byType || []).length === 0 ? <tr><td colSpan={3} className="dg-none">Nothing was collected.</td></tr> : null}
          </tbody>
        </Breakdown>
        <Breakdown testId="digest-by-mode">
          <thead><tr><th>By mode</th><th className="crp-num">Payments</th><th className="crp-num">Amount</th></tr></thead>
          <tbody>
            {(data.byMode || []).map((row) => <tr key={row.mode}><td>{row.label}</td><td className="crp-num">{row.count}</td><td className="crp-num">{formatMoney(row.amount)}</td></tr>)}
            {(data.byMode || []).length === 0 ? <tr><td colSpan={3} className="dg-none">Nothing was collected.</td></tr> : null}
          </tbody>
        </Breakdown>
        {(data.centres || []).length > 0 ? (
          <Breakdown testId="digest-collections-centres">
            <thead><tr><th>By centre</th><th className="crp-num">Payments</th><th className="crp-num">Refunded</th><th className="crp-num">Net</th></tr></thead>
            <tbody>
              {data.centres.filter((row) => row.count > 0 || row.refunded > 0).map((row) => (
                <tr key={row.centreId}><td>{row.name}</td><td className="crp-num">{row.count}</td><td className="crp-num">{formatMoney(row.refunded)}</td><td className="crp-num">{formatMoney(row.net)}</td></tr>
              ))}
              {data.centres.some((row) => row.count === 0 && row.refunded === 0) ? (
                <tr><td colSpan={4} className="dg-none">Nothing collected at {plural(data.centres.filter((row) => row.count === 0 && row.refunded === 0).length, 'other centre', 'other centres')}.</td></tr>
              ) : null}
            </tbody>
          </Breakdown>
        ) : null}
      </div>
    </Section>
  );
}

function Admissions({ data }) {
  return (
    <Section id="admissions" icon="ti-id-badge" title="Admissions" link={data.link} linkLabel="Enrollments" extraLinks={[{ to: data.leadsLink, label: 'Leads' }, { to: data.batchesLink, label: 'Batches' }]}>
      <div className="orders-stats-row dg-figures">
        <Figure icon="ti-id-badge" label="New enrollments" value={data.enrollments.count} note={plural(data.enrollments.students, 'student', 'students')} tone="good" />
        <Figure icon="ti-layers" label="Joined a batch" value={data.batchJoins.count} />
        {data.newStudents !== null && data.newStudents !== undefined ? <Figure icon="ti-user" label="New student accounts" value={data.newStudents} /> : null}
        {data.leads ? <Figure icon="ti-headphone-alt" label="New leads" value={data.leads.new} note={`${data.leads.converted} converted`} /> : null}
        {data.admissionsPaid !== null && data.admissionsPaid !== undefined ? <Figure icon="ti-money" label="Admission seats paid" value={data.admissionsPaid} /> : null}
      </div>
      <div className="crp-breakdowns dg-columns">
        <Breakdown>
          <thead><tr><th>Enrollments by course</th><th className="crp-num">Count</th></tr></thead>
          <tbody>
            {data.enrollments.byCourse.map((row) => <tr key={row.catalogId}><td>{row.title}</td><td className="crp-num">{row.count}</td></tr>)}
            {data.enrollments.byCourse.length === 0 ? <tr><td colSpan={2} className="dg-none">No new enrollment.</td></tr> : null}
          </tbody>
        </Breakdown>
        <Breakdown>
          <thead><tr><th>Joined a batch</th><th>Centre</th><th className="crp-num">Count</th></tr></thead>
          <tbody>
            {data.batchJoins.byBatch.map((row) => <tr key={row.batchId}><td>{row.name}</td><td>{row.centre}</td><td className="crp-num">{row.count}</td></tr>)}
            {data.batchJoins.byBatch.length === 0 ? <tr><td colSpan={3} className="dg-none">Nobody joined a batch.</td></tr> : null}
          </tbody>
        </Breakdown>
      </div>
    </Section>
  );
}

function batchLine(batch) {
  if (batch.state === 'holiday') return <span className="rf-pill dg-pill is-holiday">Holiday{batch.holiday ? `: ${batch.holiday}` : ''}</span>;
  if (batch.state === 'no_class') {
    return (
      <>
        <span className="rf-pill dg-pill">No class</span>
        {batch.classDate ? <small className="dg-muted"> Last class {shortDay(batch.classDate)}: {batch.absent} of {batch.members} absent ({percent(batch.percent)})</small> : null}
      </>
    );
  }
  return <>{batch.absent} of {batch.members} absent ({percent(batch.percent)}){batch.late > 0 ? <small className="dg-muted"> {batch.late} of them late</small> : null}</>;
}

function Absentees({ data }) {
  const centres = data.centres || [];
  const withClass = centres.filter((centre) => centre.classBatches > 0 || centre.holidayBatches > 0);
  const quiet = centres.length - withClass.length;
  return (
    <Section id="absentees" icon="ti-user" title="Absentees" link={data.link} linkLabel="Offline attendance">
      <div className="orders-stats-row dg-figures">
        <Figure icon="ti-user" label="Absent" value={`${data.totals.absent} of ${data.totals.members}`} note={`${percent(data.totals.percent)} of the students of ${plural(data.totals.classBatches, 'batch', 'batches')} that had class`} tone={data.totals.absent > 0 ? 'warn' : 'good'} />
        <Figure icon="ti-calendar" label="On holiday" value={plural(data.totals.holidayBatches, 'batch', 'batches')} note="A holiday is not counted as absence." />
        <Figure icon="ti-alert" label={`Absent ${data.streakDays}+ class days in a row`} value={(data.streaks || []).length} tone={(data.streaks || []).length > 0 ? 'bad' : undefined} />
      </div>
      {withClass.length > 0 ? (
        <WideTable testId="digest-absentees-centres">
          <thead><tr><th>Centre and batch</th><th>That day</th></tr></thead>
          <tbody>
            {withClass.map((centre) => (
              <React.Fragment key={centre.centreId}>
                <tr className="dg-group-row">
                  <td>{centre.name}</td>
                  <td>{centre.classBatches > 0 ? `${centre.absent} of ${centre.members} absent (${percent(centre.percent)})` : <span className="rf-pill dg-pill is-holiday">Holiday</span>}</td>
                </tr>
                {centre.batches.filter((batch) => batch.state !== 'no_class').map((batch) => <tr key={batch.batchId}><td className="dg-indent">{batch.name}</td><td>{batchLine(batch)}</td></tr>)}
              </React.Fragment>
            ))}
          </tbody>
        </WideTable>
      ) : <p className="dg-none">No batch had a class that day.</p>}
      {quiet > 0 ? <p className="dg-muted">{plural(quiet, 'other centre', 'other centres')} had no class that day.</p> : null}
      {(data.streaks || []).length > 0 ? (
        <WideTable testId="digest-streaks">
          <thead><tr><th>Absent {data.streakDays} or more class days in a row</th><th>Batch</th><th>Centre</th><th className="crp-num">Days</th><th>Since</th></tr></thead>
          <tbody>
            {data.streaks.map((row) => (
              <tr key={`${row.studentId}-${row.batchId}`}>
                <td><Link to={`/student-360?id=${row.studentId}`}>{row.name}</Link></td>
                <td>{row.batch}</td><td>{row.centre}</td><td className="crp-num">{row.days}</td><td>{shortDay(row.since)}</td>
              </tr>
            ))}
          </tbody>
        </WideTable>
      ) : null}
    </Section>
  );
}

function Tickets({ data }) {
  return (
    <Section id="tickets" icon="ti-headphone-alt" title="Open Tickets" link={data.link} linkLabel="Support tickets">
      <div className="orders-stats-row dg-figures">
        <Figure icon="ti-comments" label="Open at the end of the day" value={data.open} tone={data.open > 0 ? 'warn' : 'good'} />
        <Figure icon="ti-plus" label="Opened that day" value={data.opened} />
        <Figure icon="ti-check" label="Closed that day" value={data.closed} />
        <Figure icon="ti-user" label="Unassigned" value={data.unassigned} tone={data.unassigned > 0 ? 'bad' : undefined} />
        {data.oldestOpen ? <Figure icon="ti-time" label="Oldest open" value={plural(data.oldestOpen.ageDays, 'day', 'days')} note={`${data.oldestOpen.code || `#${data.oldestOpen.id}`}: ${data.oldestOpen.title}`} /> : null}
      </div>
    </Section>
  );
}

function Classes({ data }) {
  return (
    <Section id="classes" icon="ti-blackboard" title="Classes Not Conducted" link={data.link} linkLabel="Schedules" extraLinks={[{ to: data.liveLink, label: 'Live classes' }]}>
      <div className="orders-stats-row dg-figures">
        <Figure icon="ti-blackboard" label="Not conducted" value={`${data.notConducted} of ${data.scheduled}`} note="of the classes scheduled" tone={data.notConducted > 0 ? 'bad' : 'good'} />
        <Figure icon="ti-close" label="Cancelled" value={data.cancelled} />
        <Figure icon="ti-video-camera" label="Live class never started" value={data.notStarted} />
        <Figure icon="ti-hand-stop" label="Nobody punched in" value={data.noAttendance} />
      </div>
      {data.items.length > 0 ? (
        <WideTable testId="digest-classes">
          <thead><tr><th>Time</th><th>Class</th><th>Batch</th><th>Instructor</th><th>Why</th></tr></thead>
          <tbody>
            {data.items.map((item, index) => (
              <tr key={`${item.startMin}-${item.title}-${index}`}>
                <td className="dg-nowrap">{item.time}</td>
                <td>{item.title}<small className="dg-muted"> {item.typeLabel}</small></td>
                <td className="dg-wrap">{(item.batches || []).join(', ') || 'No batch'}</td>
                <td>{item.instructor || 'Not set'}</td>
                <td><span className={`rf-pill dg-pill is-${item.reason}`}>{item.reasonLabel}</span></td>
              </tr>
            ))}
          </tbody>
        </WideTable>
      ) : <p className="dg-none">Every scheduled class was conducted.</p>}
      <p className="rf-note dg-rule"><Icon className="ti ti-info-alt" /> <span>{data.rule}</span></p>
    </Section>
  );
}

function Extras({ digest }) {
  const { tasks, expenses, approvals } = digest;
  if (!tasks && !expenses && !approvals) return null;
  return (
    <section className="dg-section" data-testid="digest-section-extras">
      <header className="crp-result-header dg-section-head">
        <div className="crp-result-title">
          <span className="crp-result-icon"><Icon className="ti ti-list" /></span>
          <h3>Also Worth A Look</h3>
        </div>
      </header>
      <div className="orders-stats-row dg-figures">
        {tasks ? (
          <Link className="stat-card dg-figure dg-figure-link" to={tasks.link || '/tasks'} data-testid="digest-link-tasks">
            <div className="stat-icon orange"><Icon className="ti ti-check-box" /></div>
            <div className="stat-info">
              <h3 className="dg-figure-value">{tasks.count}</h3>
              <p>Overdue tasks</p>
              <small className="dg-figure-note">{tasks.oldestDue ? `The oldest was due ${shortDay(tasks.oldestDue)}` : 'Nothing is overdue'}</small>
            </div>
          </Link>
        ) : null}
        {expenses ? (
          <Link className="stat-card dg-figure dg-figure-link" to={expenses.link} data-testid="digest-link-expenses">
            <div className="stat-icon teal"><Icon className="ti ti-receipt" /></div>
            <div className="stat-info">
              <h3 className="dg-figure-value">{formatMoney(expenses.amount)}</h3>
              <p>Expenses that day</p>
              <small className="dg-figure-note">{plural(expenses.count, 'expense', 'expenses')}</small>
            </div>
          </Link>
        ) : null}
        {approvals ? (
          <>
            <Link className="stat-card dg-figure dg-figure-link" to={approvals.link || '/refunds'} data-testid="digest-link-refunds">
              <div className="stat-icon teal"><Icon className="ti ti-back-left" /></div>
              <div className="stat-info">
                <h3 className="dg-figure-value">{approvals.refunds.count}</h3>
                <p>Refunds waiting for approval</p>
                <small className="dg-figure-note">{formatMoney(approvals.refunds.amount)}, as of now</small>
              </div>
            </Link>
            <Link className="stat-card dg-figure dg-figure-link" to={approvals.payoutsLink || '/payout-requests'} data-testid="digest-link-payouts">
              <div className="stat-icon teal"><Icon className="ti ti-wallet" /></div>
              <div className="stat-info">
                <h3 className="dg-figure-value">{approvals.payouts.count}</h3>
                <p>Payouts waiting for approval</p>
                <small className="dg-figure-note">{formatMoney(approvals.payouts.amount)}, as of now</small>
              </div>
            </Link>
          </>
        ) : null}
      </div>
    </section>
  );
}

export default function DigestView({ digest }) {
  if (!digest) return null;
  const empty = !digest.collections && !digest.admissions && !digest.absentees && !digest.tickets && !digest.classes && !digest.tasks && !digest.expenses && !digest.approvals;
  return (
    <div className="dg-view" data-testid="digest-view">
      {digest.collections ? <Collections data={digest.collections} /> : null}
      {digest.admissions ? <Admissions data={digest.admissions} /> : null}
      {digest.absentees ? <Absentees data={digest.absentees} /> : null}
      {digest.tickets ? <Tickets data={digest.tickets} /> : null}
      {digest.classes ? <Classes data={digest.classes} /> : null}
      <Extras digest={digest} />
      {empty ? <div className="empty-state"><Icon className="ti ti-layout-list-thumb" /><h4>Every Section Is Switched Off</h4><p>Switch a section on under Recipients and Schedule.</p></div> : null}
    </div>
  );
}
