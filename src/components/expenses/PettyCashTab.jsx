import React, { useEffect, useState } from 'react';
import Icon from '../Icon';
import Select from '../Select';
import { confirmDialog } from '../DialogHost';
import { PettyCashDrawer, fmtExpenseDay } from '../ExpensePanels';
import { LoadError, RowMenu, SkeletonRows, StatCards, TabHeaderActions, actionLabel, exportStamp, monthLabel } from './shared';
import { apiError } from '../../lib/api';
import { exportMoneyNote, formatMoney, paiseToRupeesNumber } from '../../lib/money';
import { deletePettyCashEntry, getPettyCashFloats, getPettyCashStatement } from '../../lib/expensesApi';
import { downloadXlsx } from '../../lib/xlsxExport';

// One petty cash float per centre: top-ups add to it, spends take from it, and
// it never goes below zero. The statement of a centre lists its entries with
// a running balance, or adds them up per day or per month.

const VIEWS = [
  { value: 'entries', label: 'Entries' },
  { value: 'days', label: 'Daily' },
  { value: 'months', label: 'Monthly' },
];

// The first day of the month before `day` (YYYY-MM-DD), so the statement opens on last month and this one.
function lastMonthStart(day) {
  const [year, month] = String(day).split('-').map(Number);
  if (!year || !month) return '';
  return month === 1 ? `${year - 1}-12-01` : `${year}-${String(month - 1).padStart(2, '0')}-01`;
}

export default function PettyCashTab({ options, canManage, showToast, headerSlot }) {
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [centerId, setCenterId] = useState(0);
  const [period, setPeriod] = useState({ from: lastMonthStart(options.today), to: options.today });
  const [statement, setStatement] = useState(null);
  const [statementError, setStatementError] = useState('');
  const [statementLoading, setStatementLoading] = useState(false);
  const [view, setView] = useState('entries');
  const [entry, setEntry] = useState(null); // { type, float }
  const [busyId, setBusyId] = useState(0);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setLoadError('');
    getPettyCashFloats({ signal: controller.signal })
      .then((loaded) => {
        setData(loaded);
        // Open the statement of the first centre that has a float.
        setCenterId((current) => current || (loaded.floats.find((float) => float.entries > 0) || loaded.floats[0])?.locationId || 0);
      })
      .catch((error) => { if (!controller.signal.aborted) setLoadError(apiError(error, 'Could not load the petty cash.').message); });
    return () => controller.abort();
  }, [reloadKey]);

  const periodValid = Boolean(period.from && period.to && period.from <= period.to);

  useEffect(() => {
    if (!centerId || !periodValid) return undefined;
    const controller = new AbortController();
    setStatementLoading(true);
    setStatementError('');
    getPettyCashStatement(centerId, period, { signal: controller.signal })
      .then(setStatement)
      .catch((error) => {
        if (controller.signal.aborted) return;
        setStatement(null);
        setStatementError(apiError(error, 'Could not load the statement.').message);
      })
      .finally(() => { if (!controller.signal.aborted) setStatementLoading(false); });
    return () => controller.abort();
  }, [centerId, period, periodValid, reloadKey]);

  const reload = () => setReloadKey((key) => key + 1);

  async function remove(row) {
    const topUp = row.type === 'TOPUP';
    const ok = await confirmDialog({
      title: topUp ? 'Remove this top-up?' : 'Remove this spend?',
      message: topUp
        ? `The top-up of ${formatMoney(row.amount, { currency: row.currency })} on ${fmtExpenseDay(row.date)} is removed and the cash in hand goes down by that much.`
        : `The spend of ${formatMoney(row.amount, { currency: row.currency })} on ${fmtExpenseDay(row.date)} is removed, with its expense, and the cash goes back to the float.`,
      confirmLabel: topUp ? 'Remove Top-Up' : 'Remove Spend',
      danger: true,
    });
    if (!ok) return;
    setBusyId(row.id);
    try {
      const result = await deletePettyCashEntry(row.id);
      showToast('success', topUp ? 'Top-Up Removed' : 'Spend Removed', `Cash in hand is now ${formatMoney(result?.balance ?? 0, { currency: result?.currency })}.`);
    } catch (error) {
      showToast('error', 'Could Not Remove', apiError(error, 'Could not remove the entry.').message);
    } finally {
      setBusyId(0);
      reload();
    }
  }

  function saved(result, type) {
    const float = entry.float;
    setEntry(null);
    setCenterId(float.locationId);
    showToast('success', type === 'SPEND' ? 'Spend Recorded' : 'Petty Cash Topped Up', `${formatMoney(result.entry.amount, { currency: result.entry.currency })} at ${float.name}. Cash in hand is now ${formatMoney(result.balance, { currency: result.currency })}.`);
    reload();
  }

  function handleExport() {
    const money = paiseToRupeesNumber;
    const header = [
      [`Petty cash statement: ${statement.center?.name || ''}`],
      [`Period: ${fmtExpenseDay(statement.period.from)} to ${fmtExpenseDay(statement.period.to)}. Opening balance ${money(statement.opening)}, closing balance ${money(statement.closing)}.`],
      [`${exportMoneyNote()} ${exportStamp()}`],
      [],
    ];
    const entries = [
      ...header,
      ['Date', 'Type', 'Description', 'Category', 'Reference', 'In', 'Out', 'Balance', 'Recorded By'],
      ['', '', 'Opening balance', '', '', '', '', money(statement.opening), ''],
      ...statement.rows.map((row) => [row.date, row.type === 'TOPUP' ? 'Top-up' : 'Spend', row.description || '', row.category || '', row.reference || '', row.in ? money(row.in) : '', row.out ? money(row.out) : '', money(row.balance), row.recordedBy || '']),
      [`Total (${statement.totals.entries})`, '', '', '', '', money(statement.totals.in), money(statement.totals.out), money(statement.closing), ''],
    ];
    const grouped = (rows, first, label) => [
      ...header,
      [first, 'Opening', 'In', 'Out', 'Closing', 'Entries'],
      ...rows.map((row) => [label(row), money(row.opening), money(row.in), money(row.out), money(row.closing), row.entries]),
      ['Total', money(statement.opening), money(statement.totals.in), money(statement.totals.out), money(statement.closing), statement.totals.entries],
    ];
    const days = grouped(statement.days, 'Date', (row) => row.date);
    const months = grouped(statement.months, 'Month', (row) => monthLabel(row.month));
    downloadXlsx(`petty-cash-${(statement.center?.name || 'centre').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${statement.period.from}-to-${statement.period.to}.xlsx`, { sheets: [
      { sheetName: 'Entries', rows: entries, boldRows: [0, 4, entries.length - 1] },
      { sheetName: 'Daily', rows: days, boldRows: [0, 4, days.length - 1] },
      { sheetName: 'Monthly', rows: months, boldRows: [0, 4, months.length - 1] },
    ] });
    showToast('success', 'Excel File Ready', `${statement.totals.entries} entries exported.`);
  }

  if (loadError) return <LoadError title="Could Not Load Petty Cash" message={loadError} onRetry={reload} />;

  const floats = data?.floats || [];
  // Centres with a float come first; the others are listed on request, to start a float there.
  const started = floats.filter((float) => float.entries > 0);
  const listed = showAll || started.length === 0 ? [...started, ...floats.filter((float) => float.entries === 0)] : started;
  const totals = data?.totals || {};
  const selected = floats.find((float) => float.locationId === centerId) || null;
  const grouped = view === 'days' ? statement?.days : statement?.months;

  return (
    <>
      <TabHeaderActions slot={headerSlot} actions={[
        selected && { key: 'xlsx', icon: 'ti-file-spreadsheet', label: actionLabel('Export Statement (.xlsx)', 'petty-cash-export'), note: `The statement of ${selected.name}`, disabled: !statement || statementLoading, onSelect: handleExport },
      ]} />

      <p className="exp-lede">The cash each centre keeps for small spends. A spend is also listed as a paid expense in its category. The float cannot go below zero on any day.</p>

      <StatCards loading={!data} items={[
        { icon: 'ti-wallet', tone: 'teal', label: 'Cash In Hand, All Centres', value: formatMoney(totals.balance ?? 0, { currency: totals.currency }), testId: 'petty-cash-total' },
        { icon: 'ti-plus', tone: 'green', label: 'Topped Up So Far', value: formatMoney(totals.toppedUp ?? 0, { currency: totals.currency }) },
        { icon: 'ti-shopping-cart', tone: 'orange', label: 'Spent So Far', value: formatMoney(totals.spent ?? 0, { currency: totals.currency }) },
      ]} />

      <div className="students-table-container">
        <table className={`students-table crp-table exp-table ${!data ? 'thead-loading' : ''}`} data-testid="petty-cash-floats">
          <thead>
            <tr>
              <th>Centre</th>
              <th className="crp-num">Topped Up</th>
              <th className="crp-num">Spent</th>
              <th className="crp-num">Cash In Hand</th>
              <th>Last Entry</th>
              <th className="actions-column">Actions</th>
            </tr>
          </thead>
          {!data ? <SkeletonRows columns={6} rows={3} /> : (
            <tbody>
              {listed.map((float) => (
                <tr key={float.locationId} data-testid={`float-row-${float.locationId}`} className={float.locationId === centerId ? 'exp-row-selected' : ''}>
                  <td>
                    <span className="profile-name">{float.name}</span>
                    {!float.open ? <span className="rf-pill is-revoked exp-tag">Closed</span> : null}
                    {float.entries === 0 ? <div className="profile-subtext">No float yet</div> : null}
                  </td>
                  <td className="crp-num">{formatMoney(float.toppedUp, { currency: float.currency })}</td>
                  <td className="crp-num">{formatMoney(float.spent, { currency: float.currency })}</td>
                  <td className="crp-num"><b>{formatMoney(float.balance, { currency: float.currency })}</b></td>
                  <td className="exp-nowrap">{float.lastEntryOn ? fmtExpenseDay(float.lastEntryOn) : <span className="rf-readonly">None</span>}</td>
                  <td className="actions-column">
                    {canManage ? (
                      <RowMenu label={`Actions for ${float.name}`} actions={[
                        { key: 'topup', icon: 'ti-plus', label: 'Top Up', onSelect: () => setEntry({ type: 'TOPUP', float }) },
                        { key: 'spend', icon: 'ti-shopping-cart', label: 'Record Spend', disabled: float.balance <= 0, title: float.balance <= 0 ? 'There is no cash in this float. Top it up first.' : undefined, onSelect: () => setEntry({ type: 'SPEND', float }) },
                        { key: 'statement', icon: 'ti-list', label: 'Statement', disabled: float.locationId === centerId, onSelect: () => setCenterId(float.locationId) },
                      ]} />
                    ) : (
                      <div className="rf-row-actions">
                        <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setCenterId(float.locationId)} disabled={float.locationId === centerId}><Icon className="ti ti-list" /> Statement</button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
              {floats.length === 0 ? <tr><td colSpan={6}><span className="rf-readonly">There is no centre yet. Add one under Locations first.</span></td></tr> : null}
            </tbody>
          )}
        </table>
        {data && started.length > 0 && floats.length > started.length ? (
          <p className="exp-table-note">
            <label className="rf-toggle"><input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} data-testid="petty-cash-show-all" /> Show the {floats.length - started.length} centres with no float yet, to start one there</label>
          </p>
        ) : null}
      </div>

      {selected ? (
        <>
          <div className="exp-section-head">
            <h4><Icon className="ti ti-list" /> Statement: {selected.name}</h4>
            <div className="exp-actions">
              <div className="crp-seg crp-seg-small" role="radiogroup" aria-label="How the statement is shown">
                {VIEWS.map((item) => <button key={item.value} type="button" role="radio" aria-checked={view === item.value} className={view === item.value ? 'active' : ''} onClick={() => setView(item.value)}>{item.label}</button>)}
              </div>
              <Select className="page-size-select" value={String(centerId)} onChange={(e) => setCenterId(Number(e.target.value))} aria-label="Centre">
                {floats.filter((float) => float.entries > 0 || float.locationId === centerId).map((float) => <option key={float.locationId} value={float.locationId}>{float.name}</option>)}
              </Select>
              <label className="co-date-filter">From
                <input type="date" value={period.from} max={period.to || options.today} onChange={(e) => setPeriod((current) => ({ ...current, from: e.target.value }))} aria-label="Statement from" />
              </label>
              <label className="co-date-filter">To
                <input type="date" value={period.to} min={period.from || undefined} max={options.today} onChange={(e) => setPeriod((current) => ({ ...current, to: e.target.value }))} aria-label="Statement until" />
              </label>
            </div>
          </div>

          {!periodValid ? (
            <div className="empty-state" role="alert"><Icon className="ti ti-calendar" /><h4>Check The Dates</h4><p>Choose a From date that is not after the To date.</p></div>
          ) : null}
          {periodValid && statementError ? <LoadError title="Could Not Load The Statement" message={statementError} onRetry={reload} /> : null}

          {periodValid && !statementError ? (
            <div className="students-table-container">
              {statement ? (
                <dl className="rf-summary exp-statement-summary" data-testid="petty-cash-summary">
                  <div><dt>Opening balance on {fmtExpenseDay(statement.period.from)}</dt><dd>{formatMoney(statement.opening, { currency: statement.currency })}</dd></div>
                  <div><dt>Topped up</dt><dd>{formatMoney(statement.totals.in, { currency: statement.totals.currency })}</dd></div>
                  <div><dt>Spent</dt><dd>{formatMoney(statement.totals.out, { currency: statement.totals.currency })}</dd></div>
                  <div><dt>Closing balance on {fmtExpenseDay(statement.period.to)}</dt><dd>{formatMoney(statement.closing, { currency: statement.currency })}</dd></div>
                </dl>
              ) : null}

              {view === 'entries' ? (
                <table className={`students-table crp-table exp-table ${!statement ? 'thead-loading' : ''} ${statementLoading && statement ? 'co-table-refreshing' : ''}`} data-testid="petty-cash-statement">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Entry</th>
                      <th className="crp-num">In</th>
                      <th className="crp-num">Out</th>
                      <th className="crp-num">Balance</th>
                      <th className="actions-column">Actions</th>
                    </tr>
                  </thead>
                  {!statement ? <SkeletonRows columns={6} /> : (
                    <tbody>
                      <tr className="exp-row-muted"><td className="exp-nowrap">{fmtExpenseDay(statement.period.from)}</td><td>Opening balance</td><td /><td /><td className="crp-num">{formatMoney(statement.opening, { currency: statement.currency })}</td><td /></tr>
                      {statement.rows.map((row) => (
                        <tr key={row.id} data-testid={`petty-row-${row.id}`}>
                          <td className="exp-nowrap">{fmtExpenseDay(row.date)}</td>
                          <td>
                            <div className="profile-name">{row.description || (row.type === 'TOPUP' ? 'Top-up' : 'Spend')}</div>
                            <div className="profile-subtext">
                              {[row.type === 'TOPUP' ? 'Top-up' : row.category, row.reference ? `Ref ${row.reference}` : '', row.recordedBy ? `by ${row.recordedBy}` : ''].filter(Boolean).join(' · ')}
                              {row.billUrl ? <a className="exp-clip" href={row.billUrl} target="_blank" rel="noreferrer"><Icon className="ti ti-clip" /> Bill</a> : null}
                            </div>
                          </td>
                          <td className="crp-num exp-in">{row.in ? formatMoney(row.in, { currency: row.currency }) : ''}</td>
                          <td className="crp-num">{row.out ? formatMoney(row.out, { currency: row.currency }) : ''}</td>
                          <td className="crp-num"><b>{formatMoney(row.balance, { currency: row.currency })}</b></td>
                          <td className="actions-column">
                            <div className="rf-row-actions">
                              {canManage ? <button type="button" className="legacy-btn legacy-btn-default" disabled={busyId === row.id} onClick={() => remove(row)} aria-label={`Remove the ${row.type === 'TOPUP' ? 'top-up' : 'spend'} of ${formatMoney(row.amount, { currency: row.currency })}`}><Icon className="ti ti-trash" /> {busyId === row.id ? 'Removing…' : 'Remove'}</button> : null}
                            </div>
                          </td>
                        </tr>
                      ))}
                      {statement.rows.length === 0 ? <tr><td colSpan={6}><span className="rf-readonly">There is no entry in this period.</span></td></tr> : null}
                      <tr className="crp-totals-row">
                        <td colSpan={2}>Total of {statement.totals.entries} {statement.totals.entries === 1 ? 'entry' : 'entries'}, closing balance</td>
                        <td className="crp-num">{formatMoney(statement.totals.in, { currency: statement.totals.currency })}</td>
                        <td className="crp-num">{formatMoney(statement.totals.out, { currency: statement.totals.currency })}</td>
                        <td className="crp-num">{formatMoney(statement.closing, { currency: statement.currency })}</td>
                        <td />
                      </tr>
                    </tbody>
                  )}
                </table>
              ) : (
                <table className={`students-table crp-table exp-table ${!statement ? 'thead-loading' : ''} ${statementLoading && statement ? 'co-table-refreshing' : ''}`} data-testid={`petty-cash-${view}`}>
                  <thead>
                    <tr>
                      <th>{view === 'days' ? 'Day' : 'Month'}</th>
                      <th className="crp-num">Opening</th>
                      <th className="crp-num">In</th>
                      <th className="crp-num">Out</th>
                      <th className="crp-num">Closing</th>
                      <th className="crp-num">Entries</th>
                    </tr>
                  </thead>
                  {!statement ? <SkeletonRows columns={6} /> : (
                    <tbody>
                      {grouped.map((row) => (
                        <tr key={row.date || row.month}>
                          <td className="exp-nowrap">{view === 'days' ? fmtExpenseDay(row.date) : monthLabel(row.month)}</td>
                          <td className="crp-num">{formatMoney(row.opening, { currency: row.currency })}</td>
                          <td className="crp-num exp-in">{row.in ? formatMoney(row.in, { currency: row.currency }) : ''}</td>
                          <td className="crp-num">{row.out ? formatMoney(row.out, { currency: row.currency }) : ''}</td>
                          <td className="crp-num"><b>{formatMoney(row.closing, { currency: row.currency })}</b></td>
                          <td className="crp-num">{row.entries}</td>
                        </tr>
                      ))}
                      {grouped.length === 0 ? <tr><td colSpan={6}><span className="rf-readonly">There is no entry in this period.</span></td></tr> : null}
                      <tr className="crp-totals-row">
                        <td>Total</td>
                        <td className="crp-num">{formatMoney(statement.opening, { currency: statement.currency })}</td>
                        <td className="crp-num">{formatMoney(statement.totals.in, { currency: statement.totals.currency })}</td>
                        <td className="crp-num">{formatMoney(statement.totals.out, { currency: statement.totals.currency })}</td>
                        <td className="crp-num">{formatMoney(statement.closing, { currency: statement.currency })}</td>
                        <td className="crp-num">{statement.totals.entries}</td>
                      </tr>
                    </tbody>
                  )}
                </table>
              )}
            </div>
          ) : null}
        </>
      ) : null}

      {entry ? <PettyCashDrawer key={`${entry.type}-${entry.float.locationId}`} type={entry.type} float={entry.float} options={options} onClose={() => setEntry(null)} onSaved={saved} /> : null}
    </>
  );
}
