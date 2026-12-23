import React, { useCallback, useEffect, useState } from 'react';
import DateInput from '../DatePicker';
import { apiError } from '../../lib/api';
import { getHostelMonthlyReport, getHostelPaymentsReport } from '../../lib/hostelFeeApi';
import { downloadCsv, fileSlug, printReport } from '../../lib/reportExport';
import { currencySymbol, formatMoney } from '../../lib/money';
import { instituteToday } from '../../lib/instituteTime';
import { hostelFeeModeLabel } from '../../lib/paymentModes';
import ActionMenu from '../ActionMenu';
import Icon from '../Icon';
import './HostelReportsDrawer.css';

// A hostel's reports, opened from People → Residences: the month per student
// (what is due and paid, with the hostel's total due), and the payments
// received day by day or between two dates. Both print and download, so they
// can be shared with the hostel's management for cross-checking.

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const STATUS_LABEL = { paid: 'Paid', pending: 'Pending', overdue: 'Overdue', not_invoiced: 'Not invoiced' };

// A row's status in words, with how it was paid when the API says (row.timing):
// paid on time or late, and part paid while something is still due.
function statusLabel(row) {
  if (row.timing === 'on_time') return 'Paid on time';
  if (row.timing === 'late') return 'Paid late';
  if (row.timing === 'part_paid') return `${STATUS_LABEL[row.status] || row.status} · part paid`;
  return STATUS_LABEL[row.status] || row.status;
}

// Every amount of the hostel fee API is in minor units, with its row's `currency` (src/lib/money.js).
const money = (minor, currency) => formatMoney(minor ?? 0, { currency });

function formatDate(iso) {
  const parts = String(iso || '').split('-');
  if (parts.length !== 3) return iso || '—';
  return `${Number(parts[2])} ${MONTHS[Number(parts[1]) - 1]} ${parts[0]}`;
}

function monthName(month) {
  const parts = String(month || '').split('-');
  return parts.length === 2 ? `${MONTHS[Number(parts[1]) - 1]} ${parts[0]}` : month;
}

function useReport(load, deps) {
  const [state, setState] = useState({ data: null, loading: true, error: '' });
  useEffect(() => {
    const controller = new AbortController();
    setState((current) => ({ ...current, loading: true, error: '' }));
    load({ signal: controller.signal })
      .then((data) => setState({ data, loading: false, error: '' }))
      .catch((error) => {
        if (controller.signal.aborted) return;
        setState({ data: null, loading: false, error: apiError(error, 'Could not load the report.').message });
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return state;
}

function ExportButtons({ disabled, onPrint, onCsv }) {
  return (
    <div className="hr-export">
      <button type="button" className="legacy-btn legacy-btn-default" disabled={disabled} onClick={onPrint}>
        <Icon className="ti ti-printer" /> Print / PDF
      </button>
      <button type="button" className="legacy-btn legacy-btn-default" disabled={disabled} onClick={onCsv}>
        <Icon className="ti ti-download" /> Download CSV
      </button>
    </div>
  );
}

function MonthlyReport({ residence, today, onBlocked }) {
  const [month, setMonth] = useState(today.slice(0, 7));
  const { data, loading, error } = useReport(
    (config) => getHostelMonthlyReport({ residenceId: residence.id, month }, config),
    [residence.id, month],
  );

  const rows = data?.rows || [];
  const totals = data?.totals || { students: 0, invoiced: 0, due: 0, paid: 0, balance: 0 };

  const table = () => ({
    columns: [
      { label: 'House' }, { label: 'Student' }, { label: 'ID' }, { label: 'Invoices', numeric: true },
      { label: `Fee due (${currencySymbol()})`, numeric: true, money: true }, { label: `Paid (${currencySymbol()})`, numeric: true, money: true }, { label: `Balance (${currencySymbol()})`, numeric: true, money: true },
      { label: 'Status' }, { label: 'Due on' }, { label: 'Last paid on' }, { label: 'Mode' },
    ],
    rows: [
      ...rows.map((row) => [
        row.house || '', row.name, row.candidateId, row.invoices, row.due, row.paid, row.balance,
        statusLabel(row), row.dueOn ? formatDate(row.dueOn) : '', row.lastPaidOn ? formatDate(row.lastPaidOn) : '', (row.modes || []).join(', '),
      ]),
      ['', 'Total', '', '', totals.due, totals.paid, totals.balance, '', '', '', ''],
    ],
    meta: [['Hostel', residence.name], ['Month', monthName(month)], ['Students', String(totals.students)], ['Total due', money(totals.balance, totals.currency)]],
  });

  const title = `Hostel monthly report · ${residence.name} · ${monthName(month)}`;

  return (
    <>
      <div className="hr-controls">
        <label className="hr-field">
          <span>Fee month</span>
          <DateInput type="month" className="search-input" aria-label="Fee month" value={month} max={`${Number(today.slice(0, 4)) + 1}-12`} onChange={(event) => event.target.value && setMonth(event.target.value)} />
        </label>
        <ExportButtons
          disabled={loading || !data || rows.length === 0}
          onPrint={() => {
            const { columns, rows: cells, meta } = table();
            const opened = printReport({
              title, meta, columns, rows: cells,
              highlights: [{ label: 'Fee due', value: money(totals.due, totals.currency) }, { label: 'Paid', value: money(totals.paid, totals.currency) }, { label: 'Total due', value: money(totals.balance, totals.currency) }],
            });
            if (!opened) onBlocked();
          }}
          onCsv={() => downloadCsv(`${fileSlug(`hostel-monthly-${residence.name}-${month}`)}.csv`, table())}
        />
      </div>

      {error && <div className="hr-note hr-warn" role="alert">{error}</div>}
      {loading && <div className="hr-note" aria-busy="true">Loading the report…</div>}

      {!loading && data && (
        <>
          <div className="hr-cards">
            <div className="hr-card"><small>Fee due for {monthName(month)}</small><strong>{money(totals.due, totals.currency)}</strong><span>{totals.invoiced} of {totals.students} students invoiced</span></div>
            <div className="hr-card hr-good"><small>Paid</small><strong>{money(totals.paid, totals.currency)}</strong><span>{totals.due ? Math.round((totals.paid / totals.due) * 100) : 0}% of the fee due</span></div>
            <div className="hr-card hr-bad"><small>Total due for the hostel</small><strong>{money(totals.balance, totals.currency)}</strong><span>still to be collected</span></div>
          </div>

          {rows.length === 0 ? (
            <div className="hr-note">No student stays in {residence.name}, and nobody was invoiced for {monthName(month)}.</div>
          ) : (
            <div className="students-table-container hr-table-wrap">
              <table className="students-table hr-table">
                <thead>
                  <tr>
                    <th>House</th>
                    <th>Student</th>
                    <th className="hr-num">Fee due</th>
                    <th className="hr-num">Paid</th>
                    <th className="hr-num">Balance</th>
                    <th>Status</th>
                    <th>Last paid</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.candidateId}>
                      <td>{row.house || '—'}</td>
                      <td>
                        <div className="batch-name">{row.name}</div>
                        <div className="hr-sub">ID {row.candidateId}{row.invoices > 1 ? ` · ${row.invoices} invoices` : ''}</div>
                      </td>
                      <td className="hr-num">{row.invoices ? money(row.due, row.currency) : '—'}</td>
                      <td className="hr-num">{row.invoices ? money(row.paid, row.currency) : '—'}</td>
                      <td className="hr-num">{row.invoices ? money(row.balance, row.currency) : '—'}</td>
                      <td><span className={`hr-badge hr-st-${row.timing === 'late' ? 'pending' : row.status}`}>{statusLabel(row)}</span></td>
                      <td>
                        {row.lastPaidOn ? formatDate(row.lastPaidOn) : '—'}
                        {row.modes?.length ? <div className="hr-sub">{row.modes.join(', ')}</div> : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan={2}>Total · {totals.students} students</td>
                    <td className="hr-num">{money(totals.due, totals.currency)}</td>
                    <td className="hr-num">{money(totals.paid, totals.currency)}</td>
                    <td className="hr-num">{money(totals.balance, totals.currency)}</td>
                    <td colSpan={2} />
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </>
      )}
    </>
  );
}

function PaymentsReport({ residence, today, onBlocked }) {
  const [range, setRange] = useState({ from: `${today.slice(0, 7)}-01`, to: today });
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(range.from) && /^\d{4}-\d{2}-\d{2}$/.test(range.to) && range.from <= range.to;
  const { data, loading, error } = useReport(
    (config) => (valid ? getHostelPaymentsReport({ ...range, residenceId: residence.id }, config) : Promise.resolve(null)),
    [residence.id, range.from, range.to, valid],
  );

  const rows = data?.rows || [];
  const days = data?.byDay || [];
  const totals = data?.totals || { records: 0, amount: 0 };
  const oneDay = range.from === range.to;
  const periodLabel = oneDay ? formatDate(range.from) : `${formatDate(range.from)} to ${formatDate(range.to)}`;

  const table = () => ({
    columns: [
      { label: 'Paid on' }, { label: 'Student' }, { label: 'ID' }, { label: 'For' }, { label: `Amount (${currencySymbol()})`, numeric: true, money: true },
      { label: 'Mode' }, { label: 'Receipt no.' }, { label: 'Note' }, { label: 'Recorded by' },
    ],
    rows: [
      ...rows.map((row) => [formatDate(row.paidOn), row.name, row.candidateId, row.title, row.amount, hostelFeeModeLabel(row.mode), row.receiptNo || '', row.note || '', row.recordedBy || '']),
      ['', 'Total', '', `${totals.records} payments`, totals.amount, '', '', '', ''],
    ],
    meta: [
      ['Hostel', residence.name], ['Period', periodLabel], ['Payments', String(totals.records)], ['Received', money(totals.amount, totals.currency)],
      ...(data?.byMode || []).map((group) => [`By ${hostelFeeModeLabel(group.mode)}`, `${money(group.amount, group.currency)} (${group.payments})`]),
    ],
  });

  const title = `Hostel payments · ${residence.name} · ${periodLabel}`;
  const setDay = (day) => setRange({ from: day, to: day });

  return (
    <>
      <div className="hr-controls">
        <label className="hr-field">
          <span>From</span>
          <DateInput type="date" className="search-input" aria-label="From date" value={range.from} max={today} onChange={(event) => setRange((current) => ({ ...current, from: event.target.value }))} />
        </label>
        <label className="hr-field">
          <span>To</span>
          <DateInput type="date" className="search-input" aria-label="To date" value={range.to} max={today} onChange={(event) => setRange((current) => ({ ...current, to: event.target.value }))} />
        </label>
        <div className="hr-quick">
          <button type="button" className="rd-link-btn" onClick={() => setDay(today)}>Today</button>
          <button type="button" className="rd-link-btn" onClick={() => setRange({ from: `${today.slice(0, 7)}-01`, to: today })}>This month</button>
        </div>
        <ExportButtons
          disabled={loading || !data || rows.length === 0}
          onPrint={() => {
            const { columns, rows: cells, meta } = table();
            if (!printReport({ title, meta, columns, rows: cells, highlights: [{ label: 'Received', value: money(totals.amount, totals.currency) }, { label: 'Payments', value: String(totals.records) }] })) onBlocked();
          }}
          onCsv={() => downloadCsv(`${fileSlug(`hostel-payments-${residence.name}-${range.from}-${range.to}`)}.csv`, table())}
        />
      </div>

      {!valid && <div className="hr-note hr-warn" role="alert">Choose a period that ends on or after the day it starts.</div>}
      {error && <div className="hr-note hr-warn" role="alert">{error}</div>}
      {valid && loading && <div className="hr-note" aria-busy="true">Loading the report…</div>}

      {valid && !loading && data && (
        <>
          <div className="hr-cards">
            <div className="hr-card hr-good"><small>Received · {periodLabel}</small><strong>{money(totals.amount, totals.currency)}</strong><span>{totals.records} payment{totals.records === 1 ? '' : 's'}</span></div>
            {(data.byMode || []).map((group) => (
              <div className="hr-card" key={group.mode}><small>{hostelFeeModeLabel(group.mode)}</small><strong>{money(group.amount, group.currency)}</strong><span>{group.payments} payment{group.payments === 1 ? '' : 's'}</span></div>
            ))}
          </div>

          {rows.length === 0 ? (
            <div className="hr-note">No hostel fee payment was received at {residence.name} {oneDay ? 'on' : 'from'} {periodLabel}.</div>
          ) : (
            <>
              {!oneDay && (
                <div className="students-table-container hr-table-wrap">
                  <table className="students-table hr-table hr-days">
                    <thead><tr><th>Day</th><th className="hr-num">Payments</th><th className="hr-num">Received</th><th aria-label="Actions" /></tr></thead>
                    <tbody>
                      {days.map((day) => (
                        <tr key={day.date}>
                          <td>{formatDate(day.date)}</td>
                          <td className="hr-num">{day.payments}</td>
                          <td className="hr-num">{money(day.amount, day.currency)}</td>
                          <td>
                            <ActionMenu label="Day actions" items={[{ icon: 'ti-eye', label: 'View Day', onClick: () => setDay(day.date) }]} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="students-table-container hr-table-wrap">
                <table className="students-table hr-table">
                  <thead>
                    <tr><th>Paid on</th><th>Student</th><th>For</th><th className="hr-num">Amount</th><th>Mode</th><th>Recorded by</th></tr>
                  </thead>
                  <tbody>
                    {rows.map((row, index) => (
                      <tr key={row.id ?? `invoice-${row.invoiceId}-${index}`}>
                        <td>{formatDate(row.paidOn)}</td>
                        <td>
                          <div className="batch-name">{row.name}</div>
                          <div className="hr-sub">ID {row.candidateId}</div>
                        </td>
                        <td>
                          {row.title}
                          {row.note ? <div className="hr-sub">{row.note}</div> : null}
                        </td>
                        <td className="hr-num">{money(row.amount, row.currency)}</td>
                        <td>
                          {row.mode ? hostelFeeModeLabel(row.mode) : '—'}
                          {row.receiptNo ? <div className="hr-sub">{row.receiptNo}</div> : null}
                        </td>
                        <td>{row.recordedBy || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr><td colSpan={3}>Total · {totals.records} payment{totals.records === 1 ? '' : 's'}</td><td className="hr-num">{money(totals.amount, totals.currency)}</td><td colSpan={2} /></tr>
                  </tfoot>
                </table>
              </div>
            </>
          )}
        </>
      )}
    </>
  );
}

export default function HostelReportsDrawer({ residence, onClose, onBlocked }) {
  const [tab, setTab] = useState('monthly');
  const today = instituteToday();
  const blocked = useCallback(() => onBlocked?.(), [onBlocked]);

  useEffect(() => {
    const onKeyDown = (event) => { if (event.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div className="legacy-modal-backdrop is-drawer drawer-wide active" onClick={onClose}>
      <div className="legacy-modal-dialog legacy-large" role="dialog" aria-modal="true" aria-labelledby="hostel-reports-title" onClick={(event) => event.stopPropagation()}>
        <div className="legacy-modal-header">
          <div className="rd-header-titles">
            <h3 id="hostel-reports-title"><Icon className="ti ti-bar-chart" /> Hostel Reports</h3>
            <div className="rd-header-sub">{[residence.name, residence.code].filter(Boolean).join(' · ')}</div>
          </div>
          <button type="button" className="legacy-modal-close" aria-label="Close" onClick={onClose}><Icon className="ti ti-close" /></button>
        </div>
        <div className="legacy-modal-body">
          <div className="hr-tabs" role="tablist">
            <button type="button" role="tab" aria-selected={tab === 'monthly'} className={tab === 'monthly' ? 'active' : ''} onClick={() => setTab('monthly')}>Monthly report</button>
            <button type="button" role="tab" aria-selected={tab === 'payments'} className={tab === 'payments' ? 'active' : ''} onClick={() => setTab('payments')}>Payments by day / date range</button>
          </div>
          {tab === 'monthly'
            ? <MonthlyReport residence={residence} today={today} onBlocked={blocked} />
            : <PaymentsReport residence={residence} today={today} onBlocked={blocked} />}
        </div>
        <div className="legacy-modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', padding: 16 }}>
          <button type="button" className="legacy-btn" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}
