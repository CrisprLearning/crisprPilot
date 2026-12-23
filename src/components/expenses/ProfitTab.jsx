import React, { useEffect, useState } from 'react';
import DateInput from '../DatePicker';
import Icon from '../Icon';
import Select from '../Select';
import { LoadError, StatCards, TabHeaderActions, actionLabel, exportStamp, monthLabel } from './shared';
import { apiError } from '../../lib/api';
import { exportMoneyNote, formatMoney, formatMoneyCompact, paiseToRupeesNumber } from '../../lib/money';
import { PROFIT_MAX_MONTHS, getProfit } from '../../lib/expensesApi';
import { downloadXlsx } from '../../lib/xlsxExport';

// The profit view: the money received set against instructor payouts and
// expenses, by month, by centre and by batch. The API places every amount in
// exactly one row of each breakdown, so each table adds up to the same totals;
// what cannot be placed is shown as its own "unallocated" row, never spread.

const VIEWS = [
  { value: 'month', label: 'By Month', icon: 'ti-calendar', first: 'Month' },
  { value: 'center', label: 'By Centre', icon: 'ti-location-pin', first: 'Centre' },
  { value: 'batch', label: 'By Batch', icon: 'ti-id-badge', first: 'Batch' },
];

const BASES = [
  { value: 'incurred', label: 'Expenses when they were incurred' },
  { value: 'paid', label: 'Expenses when they were paid' },
];

function monthsBetween(from, to) {
  const [fy, fm] = from.split('-').map(Number);
  const [ty, tm] = to.split('-').map(Number);
  return (ty - fy) * 12 + (tm - fm) + 1;
}

// April of the financial year `today` is in.
function financialYearStart(today) {
  const [year, month] = String(today).split('-').map(Number);
  return `${month >= 4 ? year : year - 1}-04`;
}

function rowsOf(report, view) {
  if (view === 'month') return report.byMonth.map((row) => ({ ...row, key: row.month, name: monthLabel(row.month), kind: 'month' }));
  if (view === 'center') return report.byCenter;
  return report.byBatch;
}

const hasMoney = (row) => ['orders', 'refunds', 'hostel', 'payouts', 'salaries', 'expenses'].some((key) => (row[key] || 0) !== 0);

function Signed({ value }) {
  return <b className={value < 0 ? 'exp-negative' : (value > 0 ? 'exp-positive' : '')}>{formatMoney(value)}</b>;
}

/** Revenue and costs of each row as two bars on one scale, with the profit beside them. */
function ProfitChart({ rows }) {
  const max = Math.max(1, ...rows.map((row) => Math.max(row.revenue, row.costs, 0)));
  const width = (value) => `${Math.max(0, Math.min(100, (value / max) * 100))}%`;
  return (
    <div className="crp-breakdown exp-chart" role="img" aria-label="Revenue and costs of each row" data-testid="profit-chart">
      <div className="exp-chart-legend">
        <span><i className="exp-bar-revenue" /> Revenue</span>
        <span><i className="exp-bar-costs" /> Costs</span>
        <span className="rf-readonly">Bars share one scale. The widest is {formatMoneyCompact(max)}.</span>
      </div>
      {rows.map((row) => (
        <div key={row.key} className={`exp-chart-row ${row.kind === 'unallocated' ? 'is-unallocated' : ''}`}>
          <div className="exp-chart-name" title={row.name}>{row.name}</div>
          <div className="exp-chart-bars">
            <div className="exp-bar exp-bar-revenue" style={{ width: width(row.revenue) }} title={`Revenue ${formatMoney(row.revenue, { currency: row.currency })}`} />
            <div className="exp-bar exp-bar-costs" style={{ width: width(row.costs) }} title={`Costs ${formatMoney(row.costs, { currency: row.currency })}`} />
          </div>
          <div className={`exp-chart-profit ${row.profit < 0 ? 'exp-negative' : ''}`}>{formatMoneyCompact(row.profit, { currency: row.currency })}</div>
        </div>
      ))}
    </div>
  );
}

export default function ProfitTab({ options, showToast, headerSlot }) {
  const [range, setRange] = useState({ from: financialYearStart(options.today), to: String(options.today).slice(0, 7) });
  const [basis, setBasis] = useState('incurred');
  const [view, setView] = useState('month');
  const [showEmpty, setShowEmpty] = useState(false);
  const [report, setReport] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  const rangeError = !range.from || !range.to ? 'Choose the first and the last month.'
    : range.from > range.to ? 'The first month is after the last month.'
      : monthsBetween(range.from, range.to) > PROFIT_MAX_MONTHS ? `Choose at most ${PROFIT_MAX_MONTHS} months.` : '';

  useEffect(() => {
    if (rangeError) return undefined;
    const controller = new AbortController();
    setIsLoading(true);
    setLoadError('');
    getProfit({ from: range.from, to: range.to, basis }, { signal: controller.signal })
      .then(setReport)
      .catch((error) => {
        if (controller.signal.aborted) return;
        setReport(null);
        setLoadError(apiError(error, 'Could not load the profit view.').message);
      })
      .finally(() => { if (!controller.signal.aborted) setIsLoading(false); });
    return () => controller.abort();
  }, [range, basis, rangeError, reloadKey]);

  function handleExport() {
    const money = paiseToRupeesNumber;
    const periodLine = `Period: ${monthLabel(report.period.fromMonth)} to ${monthLabel(report.period.toMonth)}. ${report.basis === 'paid' ? 'Expenses are counted when they were paid.' : 'Expenses are counted in full on their date, paid or not.'}`;
    const included = 'Revenue is money received for fees and orders, less refunds, plus hostel fee collected. Costs are instructor payouts paid, staff salaries paid through Payroll, and expenses. Fees not yet received, salaries not yet paid, and instructor work not yet paid out are not included.';
    const head = (first) => [first, 'Fee and Order Receipts', 'Refunds', 'Hostel Fee', 'Revenue', 'Instructor Payouts', 'Staff Salaries', 'Expenses', 'Costs', 'Profit'];
    const line = (name, row) => [name, money(row.orders), money(row.refunds), money(row.hostel), money(row.revenue), money(row.payouts), money(row.salaries || 0), money(row.expenses), money(row.costs), money(row.profit)];
    const sheet = (item) => {
      const rows = rowsOf(report, item.value);
      const body = [
        [`Profit ${item.label.toLowerCase()}`],
        [periodLine],
        [included],
        [`${exportMoneyNote()} ${exportStamp()}`],
        [],
        head(item.first),
        ...rows.map((row) => line(row.kind === 'unallocated' ? `Unallocated: ${row.name}` : row.name, row)),
        line('Total', report.totals),
      ];
      return { sheetName: item.label, rows: body, boldRows: [0, 5, body.length - 1] };
    };
    const categories = [
      ['Expenses by category'],
      [periodLine],
      [`${exportMoneyNote()} ${exportStamp()}`],
      [],
      ['Category', 'Expenses'],
      ...report.byCategory.map((row) => [row.name, money(row.amount)]),
      ['Total', money(report.totals.expenses)],
    ];
    downloadXlsx(`profit-${report.period.fromMonth}-to-${report.period.toMonth}.xlsx`, { sheets: [
      ...VIEWS.map(sheet),
      { sheetName: 'Expenses By Category', rows: categories, boldRows: [0, 4, categories.length - 1] },
    ] });
    showToast('success', 'Excel File Ready', 'The profit view was exported with one sheet for each breakdown.');
  }

  const totals = report?.totals || {};
  const allRows = report ? rowsOf(report, view) : [];
  // A centre or batch with no money in the period is left out unless asked for. Months are always shown.
  const rows = view === 'month' || showEmpty ? allRows : allRows.filter(hasMoney);
  const hidden = allRows.length - rows.length;
  const current = VIEWS.find((item) => item.value === view);
  const sources = report?.ordersBySource || {};

  return (
    <>
      <TabHeaderActions slot={headerSlot} actions={[
        { key: 'xlsx', icon: 'ti-file-spreadsheet', label: actionLabel('Export to Excel (.xlsx)', 'profit-export'), note: 'One sheet for each breakdown', disabled: !report || isLoading, onSelect: handleExport },
      ]} />

      <p className="exp-lede">The money received, set against instructor payouts and expenses. Read the note below for exactly what is counted.</p>

      <div className="exp-profit-controls">
        <div className="crp-range-group">
          <label className="crp-range-field">
            <span>From month <b className="req">*</b></span>
            <DateInput type="month" value={range.from} max={range.to || undefined} onChange={(e) => setRange((prev) => ({ ...prev, from: e.target.value }))} aria-label="From month" />
          </label>
          <span className="crp-range-arrow"><Icon className="ti ti-arrow-right" /></span>
          <label className="crp-range-field">
            <span>To month <b className="req">*</b></span>
            <DateInput type="month" value={range.to} min={range.from || undefined} onChange={(e) => setRange((prev) => ({ ...prev, to: e.target.value }))} aria-label="To month" />
          </label>
        </div>
        <Select value={basis} onChange={(e) => setBasis(e.target.value)} aria-label="When an expense is counted" style={{ minWidth: 260 }}>
          {BASES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
        </Select>
        <div className="crp-seg crp-seg-small" role="radiogroup" aria-label="Break the profit down">
          {VIEWS.map((item) => <button key={item.value} type="button" role="radio" aria-checked={view === item.value} className={view === item.value ? 'active' : ''} onClick={() => setView(item.value)} data-testid={`profit-view-${item.value}`}><Icon className={`ti ${item.icon}`} /> {item.label}</button>)}
        </div>
      </div>

      {rangeError ? <div className="empty-state" role="alert"><Icon className="ti ti-calendar" /><h4>Check the months</h4><p>{rangeError}</p></div> : null}
      {!rangeError && loadError ? <LoadError title="Could not load the profit view" message={loadError} onRetry={() => setReloadKey((key) => key + 1)} /> : null}

      {!rangeError && !loadError ? (
        <div className={isLoading && report ? 'co-table-refreshing' : ''}>
          <StatCards loading={!report} items={[
            { icon: 'ti-money', tone: 'green', label: 'Revenue', value: formatMoney(totals.revenue ?? 0, { currency: totals.currency }), testId: 'profit-revenue' },
            { icon: 'ti-receipt', tone: 'orange', label: 'Costs', value: formatMoney(totals.costs ?? 0, { currency: totals.currency }), testId: 'profit-costs' },
            { icon: 'ti-bar-chart', tone: (totals.profit ?? 0) < 0 ? 'red' : 'teal', label: (totals.profit ?? 0) < 0 ? 'Loss' : 'Profit', value: formatMoney(totals.profit ?? 0, { currency: totals.currency }), negative: (totals.profit ?? 0) < 0, testId: 'profit-profit' },
          ]} />

          {report ? (
            <div className="crp-breakdowns exp-breakdowns">
              <div className="crp-breakdown" data-testid="profit-revenue-breakdown">
                <h5>Revenue: money received</h5>
                <table>
                  <tbody>
                    <tr><td>Fee instalments paid</td><td className="crp-num">{formatMoney(sources.fee ?? 0, { currency: sources.currency })}</td></tr>
                    <tr><td>Online orders paid</td><td className="crp-num">{formatMoney(sources.online ?? 0, { currency: sources.currency })}</td></tr>
                    <tr><td>Offline order payments</td><td className="crp-num">{formatMoney(sources.manual ?? 0, { currency: sources.currency })}</td></tr>
                    <tr><td>Less refunds paid back</td><td className="crp-num">{totals.refunds > 0 ? `− ${formatMoney(totals.refunds, { currency: totals.currency })}` : formatMoney(0)}</td></tr>
                    <tr><td>Hostel fee collected</td><td className="crp-num">{formatMoney(totals.hostel ?? 0, { currency: totals.currency })}</td></tr>
                    <tr><td><b>Revenue</b></td><td className="crp-num"><b>{formatMoney(totals.revenue, { currency: totals.currency })}</b></td></tr>
                  </tbody>
                </table>
              </div>
              <div className="crp-breakdown" data-testid="profit-costs-breakdown">
                <h5>Costs</h5>
                <table>
                  <tbody>
                    <tr><td>Instructor payouts paid</td><td className="crp-num">{formatMoney(totals.payouts ?? 0, { currency: totals.currency })}</td></tr>
                    <tr><td>Staff salaries paid <small>· payroll</small></td><td className="crp-num">{formatMoney(totals.salaries ?? 0, { currency: totals.currency })}</td></tr>
                    {report.byCategory.map((row) => <tr key={row.categoryId}><td>{row.name} <small>· expenses</small></td><td className="crp-num">{formatMoney(row.amount, { currency: row.currency })}</td></tr>)}
                    {report.byCategory.length === 0 ? <tr><td>Expenses</td><td className="crp-num">{formatMoney(0)}</td></tr> : null}
                    <tr><td><b>Costs</b></td><td className="crp-num"><b>{formatMoney(totals.costs, { currency: totals.currency })}</b></td></tr>
                  </tbody>
                </table>
                {report.basis === 'incurred' && totals.expensesUnpaid > 0 ? <p className="crp-breakdown-note">{formatMoney(totals.expensesUnpaid, { currency: totals.currency })} of these expenses is still to be paid to vendors. It is counted as a cost already.</p> : null}
              </div>
              <div className="crp-breakdown exp-included" data-testid="profit-included">
                <h5>What is counted</h5>
                <ul>
                  <li><Icon className="ti ti-check" /> <span><b>Included in revenue:</b> money actually received for fee instalments and orders, on the day it came in, less refunds paid back, plus hostel fee collected.</span></li>
                  <li><Icon className="ti ti-check" /> <span><b>Included in costs:</b> instructor payouts that were paid, staff salaries paid through Payroll (in the month the salary is for), and every expense recorded here, petty cash spends included. {report.basis === 'paid' ? 'An expense counts on the day it was paid, and only the part that was paid.' : 'An expense counts in full on its date, whether or not it is paid yet.'}</span></li>
                  <li><Icon className="ti ti-close" /> <span><b>Not included:</b> fees that are billed but not received yet, salaries on a payroll run that are not paid yet, and instructor hours that are owed but not paid out yet. Do not also record a salary paid through Payroll as a Salaries expense, or it will be counted twice.</span></li>
                  <li><Icon className="ti ti-info-alt" /> <span><b>By centre and by batch:</b> a receipt follows the student who paid, to the batch the student is in today. An expense belongs to its centre, and to a batch only when it was tagged to one. Instructor payouts are not recorded per centre or batch. A salary belongs to the centre of its payroll line and to no batch. Whatever cannot be placed is shown as its own unallocated row and is never spread over the others.</span></li>
                </ul>
              </div>
            </div>
          ) : null}

          {report ? (
            <>
              <div className="crp-result-header exp-result-header">
                <div className="crp-result-title">
                  <span className="crp-result-icon"><Icon className={`ti ${current.icon}`} /></span>
                  <div>
                    <h3>Profit {current.label.toLowerCase()}</h3>
                    <div className="crp-chips">
                      <span className="crp-chip crp-chip-period"><Icon className="ti ti-calendar" /> {monthLabel(report.period.fromMonth)} to {monthLabel(report.period.toMonth)}</span>
                      <span className="crp-chip"><Icon className="ti ti-filter" /> {report.basis === 'paid' ? 'Expenses when they were paid' : 'Expenses when they were incurred'}</span>
                    </div>
                  </div>
                </div>
                {view !== 'month' && (hidden > 0 || showEmpty) ? (
                  <label className="rf-toggle"><input type="checkbox" checked={showEmpty} onChange={(e) => setShowEmpty(e.target.checked)} /> Show rows with no money in the period{hidden > 0 ? ` (${hidden})` : ''}</label>
                ) : null}
              </div>

              {rows.length === 0 ? (
                <div className="empty-state"><Icon className="ti ti-bar-chart" /><h4>Nothing in this period</h4><p>No money was received and no cost was recorded in these months.</p></div>
              ) : (
                <>
                  <ProfitChart rows={rows} />
                  <div className="students-table-container">
                    <table className="students-table crp-table exp-profit-table" data-testid="profit-table">
                      <thead>
                        <tr>
                          <th>{current.first}</th>
                          <th className="crp-num">Fee and Order Receipts</th>
                          <th className="crp-num">Refunds</th>
                          <th className="crp-num">Hostel Fee</th>
                          <th className="crp-num">Revenue</th>
                          <th className="crp-num">Instructor Payouts</th>
                          <th className="crp-num">Staff Salaries</th>
                          <th className="crp-num">Expenses</th>
                          <th className="crp-num">Costs</th>
                          <th className="crp-num">Profit</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((row) => (
                          <tr key={row.key} className={row.kind === 'unallocated' ? 'exp-row-unallocated' : ''} data-testid={`profit-row-${row.key}`}>
                            <td>
                              <span className="profile-name exp-profit-name" title={row.name}>{row.name}</span>
                              {row.kind === 'unallocated' ? <span className="rf-pill is-pending exp-tag">Unallocated</span> : null}
                              {row.kind === 'batch' && row.center ? <div className="profile-subtext">{row.center}</div> : null}
                            </td>
                            <td className="crp-num">{formatMoney(row.orders, { currency: row.currency })}</td>
                            <td className="crp-num">{row.refunds > 0 ? `− ${formatMoney(row.refunds, { currency: row.currency })}` : formatMoney(0)}</td>
                            <td className="crp-num">{formatMoney(row.hostel, { currency: row.currency })}</td>
                            <td className="crp-num"><b>{formatMoney(row.revenue, { currency: row.currency })}</b></td>
                            <td className="crp-num">{formatMoney(row.payouts, { currency: row.currency })}</td>
                            <td className="crp-num">{formatMoney(row.salaries ?? 0, { currency: row.currency })}</td>
                            <td className="crp-num">{formatMoney(row.expenses, { currency: row.currency })}</td>
                            <td className="crp-num"><b>{formatMoney(row.costs, { currency: row.currency })}</b></td>
                            <td className="crp-num"><Signed value={row.profit} /></td>
                          </tr>
                        ))}
                        <tr className="crp-totals-row" data-testid="profit-totals-row">
                          <td>Total{hidden > 0 ? ' (rows with no money are hidden)' : ''}</td>
                          <td className="crp-num">{formatMoney(totals.orders, { currency: totals.currency })}</td>
                          <td className="crp-num">{totals.refunds > 0 ? `− ${formatMoney(totals.refunds, { currency: totals.currency })}` : formatMoney(0)}</td>
                          <td className="crp-num">{formatMoney(totals.hostel, { currency: totals.currency })}</td>
                          <td className="crp-num">{formatMoney(totals.revenue, { currency: totals.currency })}</td>
                          <td className="crp-num">{formatMoney(totals.payouts, { currency: totals.currency })}</td>
                          <td className="crp-num">{formatMoney(totals.salaries ?? 0, { currency: totals.currency })}</td>
                          <td className="crp-num">{formatMoney(totals.expenses, { currency: totals.currency })}</td>
                          <td className="crp-num">{formatMoney(totals.costs, { currency: totals.currency })}</td>
                          <td className="crp-num"><Signed value={totals.profit} /></td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
