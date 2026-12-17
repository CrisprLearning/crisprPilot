import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Icon from '../components/Icon';
import Select from '../components/Select';
import { apiError } from '../lib/api';
import { formatMoney } from '../lib/money';
import { csvDateTime, formatInstitute, instituteToday } from '../lib/instituteTime';
import { downloadCsv, fileSlug } from '../lib/reportExport';
import { getLedger, listStations, stationTypeLabel } from '../lib/walletApi';
import './WalletPage.css';
import './WalletLedgerPage.css';

// Vending Station Ledger (crispr-api GET /api/admin/wallet/ledger): what the
// vending stations sold over one day or a range of days, how much of it came
// out of wallets and how much was given on credit to students who were short.

const RANGE_MAX_DAYS = 366;

function shiftDay(ymd, days) {
  const [y, m, d] = ymd.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + days));
  return date.toISOString().slice(0, 10);
}

function daysBetween(from, to) {
  const a = Date.UTC(...from.split('-').map((v, i) => Number(v) - (i === 1 ? 1 : 0)));
  const b = Date.UTC(...to.split('-').map((v, i) => Number(v) - (i === 1 ? 1 : 0)));
  return Math.round((b - a) / 86400000);
}

function dayLabel(ymd, options = { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 6, 30)).toLocaleDateString('en-IN', { ...options, timeZone: 'UTC' });
}

// Quick ranges, ending today on the institute's clock.
function presets(today) {
  const [y, m] = today.split('-').map(Number);
  const firstOfMonth = `${today.slice(0, 7)}-01`;
  const lastMonthStart = new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 10);
  const lastMonthEnd = shiftDay(firstOfMonth, -1);
  const [ty, tm, td] = today.split('-').map(Number);
  const weekday = (new Date(Date.UTC(ty, tm - 1, td)).getUTCDay() + 6) % 7; // Monday = 0
  return [
    { key: '7d', label: 'Last 7 days', from: shiftDay(today, -6), to: today },
    { key: 'week', label: 'This week', from: shiftDay(today, -weekday), to: today },
    { key: 'month', label: 'This month', from: firstOfMonth, to: today },
    { key: 'lastMonth', label: 'Last month', from: lastMonthStart, to: lastMonthEnd },
  ];
}

export default function WalletLedgerPage() {
  const today = instituteToday();
  const [mode, setMode] = useState('day'); // 'day' | 'range'
  const [day, setDay] = useState(today);
  const [range, setRange] = useState(() => ({ from: shiftDay(today, -6), to: today }));
  const [stations, setStations] = useState([]);
  const [place, setPlace] = useState(''); // '' | 'l:<locationId>' | 's:<stationId>'
  const [report, setReport] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => { listStations().then(setStations).catch(() => {}); }, []);

  const from = mode === 'day' ? day : range.from;
  const to = mode === 'day' ? day : range.to;
  const rangeProblem = !from || !to ? 'Choose the dates.'
    : daysBetween(from, to) < 0 ? 'The end date is before the start date.'
      : daysBetween(from, to) >= RANGE_MAX_DAYS ? `A report covers at most ${RANGE_MAX_DAYS} days.` : '';

  const locations = useMemo(() => {
    const seen = new Map();
    stations.forEach((s) => { if (!seen.has(s.locationId)) seen.set(s.locationId, s.locationName); });
    return [...seen.entries()].map(([id, name]) => ({ id, name }));
  }, [stations]);

  const load = useCallback(async () => {
    if (rangeProblem) return;
    setLoading(true);
    try {
      const filter = place.startsWith('s:') ? { stationId: place.slice(2) } : place.startsWith('l:') ? { locationId: place.slice(2) } : {};
      setReport(await getLedger({ from, to, ...filter }));
      setError('');
    } catch (err) {
      setError(apiError(err, 'Could not load the ledger.').message);
    } finally {
      setLoading(false);
    }
  }, [from, to, place, rangeProblem]);
  useEffect(() => { load(); }, [load]);

  const placeName = place.startsWith('s:')
    ? (() => { const s = stations.find((x) => String(x.id) === place.slice(2)); return s ? `${s.name} · ${s.locationName}` : 'One station'; })()
    : place.startsWith('l:') ? (locations.find((l) => String(l.id) === place.slice(2))?.name || 'One location') : 'All vending stations';
  const periodText = from === to ? dayLabel(from) : `${dayLabel(from, { day: 'numeric', month: 'short', year: 'numeric' })} – ${dayLabel(to, { day: 'numeric', month: 'short', year: 'numeric' })}`;
  const t = report?.totals;
  const byStationScope = place !== '';

  function exportCsv() {
    if (!report) return;
    const meta = [
      ['Report', 'Vending Station Ledger'], ['Period', periodText], ['Stations', placeName],
      ['Reversed (left out)', `${formatMoney(t.reversedAmount)} (${t.reversed})`],
      ...(byStationScope ? [] : [['Recharges', `${formatMoney(t.rechargeAmount)} (${t.recharges})`], ['Credit paid back by recharges', formatMoney(t.creditRecovered)]]),
      ['Still owed on credit now', `${formatMoney(report.outstandingCredit.amount)} (${report.outstandingCredit.wallets} wallets)`],
    ];
    const slug = fileSlug(`vending-ledger-${from}${from === to ? '' : `-to-${to}`}`);
    downloadCsv(`${slug}.csv`, {
      meta,
      columns: [
        { label: 'Date' }, { label: 'Sales', numeric: true }, { label: 'Total sales', money: true },
        { label: 'From wallets', money: true }, { label: 'Given on credit', money: true },
      ],
      rows: [
        ...report.byDay.map((r) => [r.date, r.sales, r.gross, r.fromBalance, r.creditGiven]),
        ['Total', t.sales, t.gross, t.fromBalance, t.creditGiven],
      ],
    });
  }

  function exportCredit() {
    if (!report) return;
    downloadCsv(`${fileSlug(`vending-credit-${from}-to-${to}`)}.csv`, {
      meta: [['Report', 'Credit given to low-balance wallets'], ['Period', periodText], ['Stations', placeName]],
      columns: [
        { label: 'When' }, { label: 'Student' }, { label: 'Student ID' }, { label: 'Station' },
        { label: 'Sale', money: true }, { label: 'Given on credit', money: true }, { label: 'Balance now', money: true },
      ],
      rows: report.creditSales.map((r) => [csvDateTime(r.createdAt), r.studentName, r.candidateId, r.stationName || '', r.amount, r.creditGiven, r.balanceNow]),
    });
  }

  return (
    <section className="wallet-page vl-page data-table-page">
      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="ti ti-receipt" /></span>
          <div>
            <h2>Vending Station Ledger</h2>
            <p>Sales at the vending stations by day or date range: what came out of wallets and what was given on credit.</p>
          </div>
        </div>
        <div className="vl-head-actions">
          <button type="button" className="legacy-btn legacy-btn-default" onClick={exportCsv} disabled={!report || loading}>
            <Icon className="ti ti-download" /> Export CSV
          </button>
        </div>
      </div>

      <div className="vl-controls">
        <div className="wl-seg" role="tablist" aria-label="Report period">
          <button type="button" role="tab" aria-selected={mode === 'day'} className={mode === 'day' ? 'is-on' : ''} onClick={() => setMode('day')}>One day</button>
          <button type="button" role="tab" aria-selected={mode === 'range'} className={mode === 'range' ? 'is-on' : ''} onClick={() => setMode('range')}>Date range</button>
        </div>

        {mode === 'day' ? (
          <div className="vl-day">
            <button type="button" className="vl-step" aria-label="Previous day" onClick={() => setDay((d) => shiftDay(d, -1))}><Icon className="ti ti-angle-left" /></button>
            <input type="date" aria-label="Day" value={day} max={today} onChange={(e) => e.target.value && setDay(e.target.value)} />
            <button type="button" className="vl-step" aria-label="Next day" disabled={day >= today} onClick={() => setDay((d) => shiftDay(d, 1))}><Icon className="ti ti-angle-right" /></button>
            {day !== today ? <button type="button" className="vl-chip" onClick={() => setDay(today)}>Today</button> : null}
            <button type="button" className={`vl-chip ${day === shiftDay(today, -1) ? 'is-on' : ''}`} onClick={() => setDay(shiftDay(today, -1))}>Yesterday</button>
          </div>
        ) : (
          <div className="vl-day">
            <label className="wl-date">From <input type="date" value={range.from} max={range.to || today} onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))} /></label>
            <label className="wl-date">To <input type="date" value={range.to} min={range.from || undefined} max={today} onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))} /></label>
            {presets(today).map((p) => (
              <button key={p.key} type="button" className={`vl-chip ${range.from === p.from && range.to === p.to ? 'is-on' : ''}`} onClick={() => setRange({ from: p.from, to: p.to })}>{p.label}</button>
            ))}
          </div>
        )}

        <Select value={place} onChange={(e) => setPlace(e.target.value)} aria-label="Stations">
          <option value="">All vending stations</option>
          {locations.length > 1 ? locations.map((l) => <option key={`l${l.id}`} value={`l:${l.id}`}>All at {l.name}</option>) : null}
          {stations.map((s) => <option key={s.id} value={`s:${s.id}`}>{s.name} · {s.locationName}</option>)}
        </Select>
      </div>

      {rangeProblem ? <div className="vl-alert" role="alert"><Icon className="ti ti-alert" /> {rangeProblem}</div> : null}
      {error ? (
        <div className="empty-state" role="alert">
          <Icon className="ti ti-alert" /><p>{error}</p>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={load}>Try Again</button>
        </div>
      ) : !report ? (
        <div className="wl-muted">Loading…</div>
      ) : (
        <div className={loading ? 'vl-stale' : ''} aria-busy={loading}>
          <p className="vl-period"><strong>{periodText}</strong> · {placeName}</p>

          <div className="wl-stats vl-stats" aria-live="polite">
            <div className="wl-stat good"><Icon className="ti ti-shopping-cart" /><div><p className="wl-stat-value">{formatMoney(t.gross)}</p><p className="wl-stat-label">Total sales · {t.sales} {t.sales === 1 ? 'sale' : 'sales'}</p></div></div>
            <div className="wl-stat"><Icon className="ti ti-wallet" /><div><p className="wl-stat-value">{formatMoney(t.fromBalance)}</p><p className="wl-stat-label">Debited from wallets</p></div></div>
            <div className="wl-stat warn"><Icon className="ti ti-alert" /><div><p className="wl-stat-value">{formatMoney(t.creditGiven)}</p><p className="wl-stat-label">Given on credit · {t.creditSales} {t.creditSales === 1 ? 'sale' : 'sales'}</p></div></div>
            <div className="wl-stat muted"><Icon className="ti ti-back-left" /><div><p className="wl-stat-value">{formatMoney(t.reversedAmount)}</p><p className="wl-stat-label">Reversed · {t.reversed} (not in the totals)</p></div></div>
          </div>

          <div className="vl-strip">
            {byStationScope ? (
              <span className="wl-muted">Recharges are not made at a station, so they show only for all stations.</span>
            ) : (
              <>
                <span>Recharges <strong>{formatMoney(t.rechargeAmount)}</strong> ({t.recharges})</span>
                <span>Credit paid back by recharges <strong>{formatMoney(t.creditRecovered)}</strong></span>
              </>
            )}
            <span className={report.outstandingCredit.amount ? 'vl-owed' : ''}>
              Still owed on credit now <strong>{formatMoney(report.outstandingCredit.amount)}</strong> ({report.outstandingCredit.wallets} {report.outstandingCredit.wallets === 1 ? 'wallet' : 'wallets'})
            </span>
          </div>

          {report.byDay.length > 1 ? (
            <>
              <h3 className="wl-section-title">Day by day</h3>
              <div className="students-table-container">
                <table className="students-table wl-table">
                  <thead><tr><th>Date</th><th className="wl-num">Sales</th><th className="wl-num">Total sales</th><th className="wl-num">From wallets</th><th className="wl-num">Given on credit</th></tr></thead>
                  <tbody>
                    {report.byDay.map((r) => (
                      <tr key={r.date} className={r.sales ? '' : 'vl-zero'}>
                        <td><button type="button" className="vl-daylink" title="Open this day" onClick={() => { setDay(r.date); setMode('day'); }}>{dayLabel(r.date)}</button></td>
                        <td className="wl-num">{r.sales}</td>
                        <td className="wl-num">{formatMoney(r.gross)}</td>
                        <td className="wl-num">{formatMoney(r.fromBalance)}</td>
                        <td className="wl-num">{r.creditGiven ? formatMoney(r.creditGiven) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot><tr><th>Total</th><th className="wl-num">{t.sales}</th><th className="wl-num">{formatMoney(t.gross)}</th><th className="wl-num">{formatMoney(t.fromBalance)}</th><th className="wl-num">{formatMoney(t.creditGiven)}</th></tr></tfoot>
                </table>
              </div>
            </>
          ) : null}

          <h3 className="wl-section-title">By station</h3>
          <div className="students-table-container">
            <table className="students-table wl-table">
              <thead><tr><th>Station</th><th className="wl-num">Sales</th><th className="wl-num">Total sales</th><th className="wl-num">From wallets</th><th className="wl-num">Given on credit</th></tr></thead>
              <tbody>
                {report.byStation.length === 0 ? (
                  <tr><td colSpan={5}><div className="wl-muted">No sales in this period.</div></td></tr>
                ) : report.byStation.map((r) => (
                  <tr key={r.stationId ?? 'none'}>
                    <td><strong>{r.stationName || 'Removed station'}</strong><div className="wl-sub">{[r.type ? stationTypeLabel(r.type) : null, r.locationName].filter(Boolean).join(' · ')}</div></td>
                    <td className="wl-num">{r.sales}</td>
                    <td className="wl-num">{formatMoney(r.gross)}</td>
                    <td className="wl-num">{formatMoney(r.fromBalance)}</td>
                    <td className="wl-num">{r.creditGiven ? formatMoney(r.creditGiven) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="vl-two">
            <div>
              <h3 className="wl-section-title">Items sold</h3>
              <div className="students-table-container">
                <table className="students-table wl-table">
                  <thead><tr><th>Item</th><th className="wl-num">Qty</th><th className="wl-num">Amount</th></tr></thead>
                  <tbody>
                    {report.byItem.length === 0 ? (
                      <tr><td colSpan={3}><div className="wl-muted">No menu items sold in this period.</div></td></tr>
                    ) : report.byItem.map((r) => (
                      <tr key={`${r.menuItemId}-${r.name}-${r.stationName}`}>
                        <td><strong>{r.name}</strong>{!byStationScope || place.startsWith('l:') ? <div className="wl-sub">{r.stationName}</div> : null}</td>
                        <td className="wl-num">{r.qty}</td>
                        <td className="wl-num">{formatMoney(r.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="wl-muted">Sales typed as an amount (not from the menu) are in the totals but not here.</p>
            </div>

            <div>
              <div className="vl-title-row">
                <h3 className="wl-section-title">Credit given to low-balance wallets</h3>
                {report.creditSales.length ? (
                  <button type="button" className="vl-link" onClick={exportCredit}><Icon className="ti ti-download" /> CSV</button>
                ) : null}
              </div>
              <div className="students-table-container">
                <table className="students-table wl-table">
                  <thead><tr><th>When</th><th>Student</th><th className="wl-num">Sale</th><th className="wl-num">On credit</th><th className="wl-num">Balance now</th></tr></thead>
                  <tbody>
                    {report.creditSales.length === 0 ? (
                      <tr><td colSpan={5}><div className="wl-muted">No credit given in this period.</div></td></tr>
                    ) : report.creditSales.map((r) => (
                      <tr key={r.transactionId}>
                        <td className="wl-when">{formatInstitute(r.createdAt, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}<div className="wl-sub">{r.stationName}</div></td>
                        <td><strong>{r.studentName}</strong><div className="wl-sub">ID {r.candidateId}</div></td>
                        <td className="wl-num">{formatMoney(r.amount)}</td>
                        <td className="wl-num"><strong>{formatMoney(r.creditGiven)}</strong></td>
                        <td className="wl-num">
                          {r.balanceNow < 0
                            ? <span className="wl-tag wl-tone-warn">{formatMoney(-r.balanceNow)} owed</span>
                            : <span className="wl-tag wl-tone-good">Paid back</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
