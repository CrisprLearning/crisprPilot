import React, { useRef, useState } from 'react';
import DateInput from '../DatePicker';
import { getSupportReport, extractApiError } from '../../lib/supportApi';
import { TAGS, tagLabel, TICKET_STATUSES, statusLabel, sourceMeta, formatDateTime, formatDay, formatDuration } from '../../lib/supportModel';
import { printReport } from '../../lib/reportExport';
import { downloadXlsx } from '../../lib/xlsxExport';
import Icon from '../Icon';
import Select from '../Select';
import { SourceIcon, StatusChip } from './SupportTicketsTab';
import { formatPhone } from '../../lib/phone';
import { instituteToday } from '../../lib/instituteTime';
import './support.css';
import { instituteLocale } from '../../lib/localisation';

// Support Reports: the tickets created in a window (a date range, a month or
// a financial year), filtered by type, status, assignee and source, with the
// counts above them. Downloads as Excel (Summary + Detail sheets) or PDF.

const pad2 = (n) => String(n).padStart(2, '0');
const localYmd = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
// The financial year (it starts 1 April) a YYYY-MM-DD day falls in.
const fyOf = (ymd) => { const [year, month] = ymd.split('-').map(Number); return month >= 4 ? year : year - 1; };
// Today and the current financial year are the institute's calendar, read when the tab opens.
const fyOptions = (current) => [current, current - 1, current - 2, current - 3];
const fyLabel = (start) => `FY ${start}–${String((start + 1) % 100).padStart(2, '0')}`;
const dayLabel = (ymd) => formatDay(ymd);

const PERIOD_MODES = [
  { value: 'range', label: 'Custom', icon: 'ti-direction-alt' },
  { value: 'month', label: 'Month', icon: 'ti-calendar' },
  { value: 'fy', label: 'Financial year', icon: 'ti-briefcase' },
];

function resolvePeriod({ mode, from, to, month, fy }) {
  if (mode === 'range') {
    if (!from || !to) return { error: 'Pick both dates.' };
    if (from > to) return { error: 'The From date is after the To date.' };
    return { from, to, label: from === to ? dayLabel(from) : `${dayLabel(from)} – ${dayLabel(to)}` };
  }
  if (mode === 'month') {
    if (!month) return { error: 'Pick a month.' };
    const [year, m] = month.split('-').map(Number);
    return { from: `${year}-${pad2(m)}-01`, to: localYmd(new Date(year, m, 0)), label: new Date(year, m - 1, 1).toLocaleDateString(instituteLocale(), { month: 'long', year: 'numeric' }) };
  }
  return { from: `${fy}-04-01`, to: `${fy + 1}-03-31`, label: `${fyLabel(fy)} (Apr ${fy} – Mar ${fy + 1})` };
}

const COLUMNS = [
  { label: 'Ticket ID' },
  { label: 'Created Date' },
  { label: 'User Name' },
  { label: 'Source' },
  { label: 'Tag / Type' },
  { label: 'Topic / First Message' },
  { label: 'Assigned To' },
  { label: 'Status' },
  { label: 'Resolution Given' },
  { label: 'Resolved Date' },
  { label: 'Time Taken', numeric: true },
];

// A row's `mobile` is the WhatsApp id; `countryCode` and `nationalNumber` are its parts.
const userCell = (row) => [row.customerName || 'Unknown', formatPhone(row)].filter(Boolean).join(' · ');
// Who worked on it: the assignee, and whoever resolved it when that was someone else.
const workedBy = (row) => {
  const names = [row.assigneeName, row.resolvedByName].filter(Boolean);
  return [...new Set(names)].join(', ') || 'Unassigned';
};

function textRow(row) {
  return [
    row.ticketCode,
    formatDateTime(row.createdAt),
    userCell(row),
    sourceMeta(row.source).label,
    tagLabel(row.tag),
    row.topic,
    workedBy(row),
    row.reopenedAt && row.status !== 'RESOLVED' ? 'Re-opened' : statusLabel(row.status),
    row.resolution || '',
    row.resolvedAt ? formatDateTime(row.resolvedAt) : '',
    formatDuration(row.resolutionHours),
  ];
}

export default function SupportReportsTab({ associates }) {
  const [today] = useState(instituteToday);
  const [mode, setMode] = useState('month');
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`);
  const [to, setTo] = useState(today);
  const [month, setMonth] = useState(today.slice(0, 7));
  const [fy, setFy] = useState(() => fyOf(today));
  const [tag, setTag] = useState('');
  const [status, setStatus] = useState('');
  const [assigneeId, setAssigneeId] = useState('');
  const [source, setSource] = useState('');

  const [report, setReport] = useState(null);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState('');
  const requestRef = useRef(null);

  async function generate() {
    const period = resolvePeriod({ mode, from, to, month, fy });
    if (period.error) { setError(period.error); return; }
    setError('');

    const filters = [];
    if (tag) filters.push(['Tag / Type', tagLabel(tag)]);
    if (status) filters.push(['Status', statusLabel(status)]);
    if (assigneeId) filters.push(['Assigned to', assigneeId === 'unassigned' ? 'Unassigned' : (associates.find((a) => String(a.id) === String(assigneeId))?.name || 'One associate')]);
    if (source) filters.push(['Source', sourceMeta(source).label]);

    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    setGenerating(true);
    try {
      const data = await getSupportReport({ from: period.from, to: period.to, tag, status, assigneeId, source }, { signal: controller.signal });
      setReport({ ...data, periodLabel: period.label, filters });
    } catch (err) {
      if (controller.signal.aborted) return;
      // Never leave an older report on screen under an error for a new one.
      setReport(null);
      setError(extractApiError(err, 'Could not generate the report.'));
    } finally {
      if (!controller.signal.aborted) setGenerating(false);
    }
  }

  const summary = report?.summary;
  const highlights = summary ? [
    { label: 'Support Requests', value: String(summary.total), icon: 'ti-ticket', tone: 'blue' },
    { label: 'Resolved', value: `${summary.resolved} (${summary.resolvedPercent}%)`, icon: 'ti-check', tone: 'green' },
    { label: 'Unread', value: `${summary.pending} (${summary.pendingPercent}%)`, icon: 'ti-time', tone: 'orange' },
    { label: 'Avg Resolution Time', value: summary.avgResolutionHours === null ? '—' : formatDuration(summary.avgResolutionHours), icon: 'ti-timer', tone: 'purple' },
  ] : [];
  const breakdowns = summary ? [
    { title: 'By Type', rows: summary.byTag.map((item) => [tagLabel(item.tag), item.count]) },
    { title: 'By Source', rows: summary.bySource.map((item) => [sourceMeta(item.source).label, item.count]) },
    // Of the in-progress tickets, those resolved once and opened again are counted on their own line.
    { title: 'By Status', rows: (() => {
      const reopened = (report?.rows || []).filter((row) => row.reopenedAt && row.status !== 'RESOLVED');
      const reopenedOf = (status) => reopened.filter((row) => row.status === status).length;
      const rows = summary.byStatus.map((item) => [statusLabel(item.status), item.count - reopenedOf(item.status)]).filter(([, count]) => count > 0);
      return reopened.length ? [...rows, ['Re-opened', reopened.length]] : rows;
    })() },
  ] : [];

  const fileBase = report ? `Support_Report_${report.period.from}_to_${report.period.to}` : '';

  function handlePdf() {
    const ok = printReport({
      title: 'Support Report',
      documentTitle: fileBase,
      meta: [
        ['Period', report.periodLabel],
        ...report.filters,
        ...breakdowns.map((b) => [b.title, b.rows.map(([name, count]) => `${name} ${count}`).join(', ') || '—']),
      ],
      highlights: highlights.map(({ label, value }) => ({ label, value })),
      columns: COLUMNS,
      rows: report.rows.map(textRow),
    });
    if (!ok) setError('Pop-up blocked. Allow pop-ups for this site to download the PDF.');
  }

  // Two sheets: the summary, then every ticket. Hours stay a number.
  function handleXlsx() {
    const summaryRows = [
      ['Support Report'],
      ['Period', report.periodLabel],
      ...report.filters,
      [],
      ['Total support requests', summary.total],
      ['Resolved', summary.resolved],
      ['Unread', summary.pending],
      ['Resolved %', summary.resolvedPercent],
      ['Unread %', summary.pendingPercent],
      ['Average resolution time (hours)', summary.avgResolutionHours ?? ''],
    ];
    const bold = [0];
    breakdowns.forEach((b) => {
      summaryRows.push([]);
      bold.push(summaryRows.length);
      summaryRows.push([`Count ${b.title.toLowerCase()}`, 'Tickets']);
      b.rows.forEach((row) => summaryRows.push(row));
    });

    const detailHead = [...COLUMNS.slice(0, -1).map((c) => c.label), 'Time Taken (hours)', 'Time Taken'];
    downloadXlsx(`${fileBase}.xlsx`, {
      sheets: [
        { sheetName: 'Summary', rows: summaryRows, boldRows: bold },
        {
          sheetName: 'Detail',
          rows: [detailHead, ...report.rows.map((row) => { const cells = textRow(row); return [...cells.slice(0, -1), row.resolutionHours ?? '', cells[cells.length - 1]]; })],
          boldRows: [0],
        },
      ],
    });
  }

  return (
    <div className="sup-reports data-table-page">
      <div className="sup-report-form">
        <div className="sup-report-block">
          <h4>Period</h4>
          <div className="sup-seg" role="tablist" aria-label="Period">
            {PERIOD_MODES.map((item) => (
              <button key={item.value} type="button" role="tab" aria-selected={mode === item.value} className={mode === item.value ? 'active' : ''} onClick={() => { setMode(item.value); setError(''); }}>
                <Icon className={`ti ${item.icon}`} /> {item.label}
              </button>
            ))}
          </div>
          <div className="sup-report-period">
            {mode === 'range' ? (
              <>
                <label><span>From</span><DateInput type="date" className="legacy-input" value={from} max={to || undefined} onChange={(e) => { setFrom(e.target.value); setError(''); }} /></label>
                <label><span>To</span><DateInput type="date" className="legacy-input" value={to} min={from || undefined} onChange={(e) => { setTo(e.target.value); setError(''); }} /></label>
              </>
            ) : mode === 'month' ? (
              <label><span>Month</span><DateInput type="month" className="legacy-input" value={month} onChange={(e) => { setMonth(e.target.value); setError(''); }} /></label>
            ) : (
              <label>
                <span>Financial year</span>
                <Select className="legacy-select" aria-label="Financial year" value={fy} onChange={(e) => setFy(Number(e.target.value))}>
                  {fyOptions(fyOf(today)).map((start) => <option key={start} value={start}>{fyLabel(start)} (Apr {start} – Mar {start + 1})</option>)}
                </Select>
              </label>
            )}
          </div>
        </div>

        <div className="sup-report-block">
          <h4>Filters</h4>
          <div className="sup-report-filters">
            <label>
              <span>Tag / Type</span>
              <Select className="legacy-select" aria-label="Tag / Type" value={tag} onChange={(e) => setTag(e.target.value)}>
                <option value="">All types</option>
                {TAGS.map((value) => <option key={value} value={value}>{tagLabel(value)}</option>)}
              </Select>
            </label>
            <label>
              <span>Status</span>
              <Select className="legacy-select" aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="">All statuses</option>
                {TICKET_STATUSES.map((value) => <option key={value} value={value}>{statusLabel(value)}</option>)}
              </Select>
            </label>
            <label>
              <span>Assigned To</span>
              <Select className="legacy-select" aria-label="Assigned To" value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)}>
                <option value="">Everyone</option>
                <option value="unassigned">Unassigned</option>
                {associates.map((associate) => <option key={associate.id} value={associate.id}>{associate.name}</option>)}
              </Select>
            </label>
            <label>
              <span>Source</span>
              <Select className="legacy-select" aria-label="Source" value={source} onChange={(e) => setSource(e.target.value)}>
                <option value="">All sources</option>
                <option value="APP">Mobile App</option>
                <option value="WHATSAPP">WhatsApp</option>
              </Select>
            </label>
          </div>
        </div>

        <div className="sup-report-generate">
          {error ? <p className="field-error" role="alert"><Icon className="ti ti-alert" /> {error}</p> : <span />}
          <button type="button" className="page-action-button" onClick={generate} disabled={generating}>
            <Icon className="ti ti-bar-chart" /> {generating ? 'Generating…' : 'Generate Report'}
          </button>
        </div>
      </div>

      {report ? (
        <div className={`sup-report-result ${generating ? 'co-table-refreshing' : ''}`}>
          <div className="sup-report-head">
            <div>
              <h3>Support Report</h3>
              <div className="sup-chips">
                <span className="sup-chip sup-chip-period"><Icon className="ti ti-calendar" /> {report.periodLabel}</span>
                {report.filters.map(([key, value]) => <span key={key} className="sup-chip"><Icon className="ti ti-filter" /> {key}: {value}</span>)}
              </div>
            </div>
            {report.rows.length > 0 ? (
              <div className="sup-report-actions">
                <button type="button" className="legacy-btn legacy-btn-default" onClick={handleXlsx}><Icon className="ti ti-file-spreadsheet" /> Excel (.xlsx)</button>
                <button type="button" className="legacy-btn legacy-btn-success" onClick={handlePdf}><Icon className="ti ti-printer" /> PDF</button>
              </div>
            ) : null}
          </div>

          <div className="sup-stats">
            {highlights.map((item) => (
              <div key={item.label} className={`sup-stat is-${item.tone}`}>
                <span className="sup-stat-icon"><Icon className={`ti ${item.icon}`} /></span>
                <div><strong>{item.value}</strong><span>{item.label}</span></div>
              </div>
            ))}
          </div>

          {report.rows.length === 0 ? (
            <div className="empty-state">
              <Icon className="ti ti-bar-chart" />
              <h4>No tickets in this period</h4>
              <p>Nothing was raised in the selected period with these filters. Widen the period or clear a filter.</p>
            </div>
          ) : (
            <>
              <div className="sup-breakdowns">
                {breakdowns.map((b) => (
                  <div key={b.title} className="sup-breakdown">
                    <h5>{b.title}</h5>
                    <table><tbody>{b.rows.map(([name, count]) => <tr key={name}><td>{name}</td><td className="sup-num">{count}</td></tr>)}</tbody></table>
                  </div>
                ))}
              </div>

              {report.truncated ? <p className="sup-hint"><Icon className="ti ti-info-alt" /> Showing the first {report.rows.length} tickets of this period. Narrow the period to see the rest.</p> : null}

              <div className="students-table-container">
                <table className="students-table sup-table sup-report-table">
                  <thead>
                    <tr>{COLUMNS.map((column) => <th key={column.label} className={column.numeric ? 'sup-num' : ''}>{column.label}</th>)}</tr>
                  </thead>
                  <tbody>
                    {report.rows.map((row) => (
                      <tr key={row.id}>
                        <td className="sup-code">{row.ticketCode}</td>
                        <td className="sup-nowrap">{formatDateTime(row.createdAt)}</td>
                        <td>{row.customerName || 'Unknown'}{row.mobile ? <div className="sup-muted">{formatPhone(row)}</div> : null}</td>
                        <td><SourceIcon source={row.source} /></td>
                        <td>{tagLabel(row.tag)}</td>
                        <td className="sup-wrap">{row.topic}</td>
                        <td>{workedBy(row)}</td>
                        <td><StatusChip status={row.status} reopenedAt={row.reopenedAt} /></td>
                        <td className="sup-wrap">{row.resolution || <span className="sup-muted">—</span>}</td>
                        <td className="sup-nowrap">{row.resolvedAt ? formatDateTime(row.resolvedAt) : <span className="sup-muted">—</span>}</td>
                        <td className="sup-num">{formatDuration(row.resolutionHours) || <span className="sup-muted">—</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}
