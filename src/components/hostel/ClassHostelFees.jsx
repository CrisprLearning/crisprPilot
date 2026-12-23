import React, { useEffect, useMemo, useState } from 'react';
import { apiError } from '../../lib/api';
import { getClassHostelFees } from '../../lib/hostelFeeApi';
import { formatMoney } from '../../lib/money';
import FilterDropdown from '../FilterDropdown';
import Icon from '../Icon';
import { instituteToday } from '../../lib/instituteTime';
import './ClassHostelFees.css';

// Hostel Fees as a class teacher sees it (hostelFee.own.view): the hostel
// students of one of their own batches for a fee month, with who has paid on
// time, who paid late and who has not paid. Read-only: payments are recorded
// and invoices issued by the office.

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// row.timing, as the API works it out.
const TIMING = {
  on_time: { label: 'Paid on time', tone: 'good', icon: 'ti-check' },
  late: { label: 'Paid late', tone: 'warn', icon: 'ti-time' },
  part_paid: { label: 'Part paid', tone: 'warn', icon: 'ti-pie-chart' },
  unpaid: { label: 'Not paid', tone: 'bad', icon: 'ti-alert' },
  not_invoiced: { label: 'Not invoiced', tone: 'muted', icon: 'ti-minus' },
};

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

function shiftMonth(month, by) {
  const [year, index] = month.split('-').map(Number);
  const date = new Date(Date.UTC(year, index - 1 + by, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

// What the status line under a student's badge says.
function timingDetail(row, today) {
  if (row.timing === 'on_time') return row.lastPaidOn ? `Paid ${formatDate(row.lastPaidOn)}` : '';
  if (row.timing === 'late') return `Paid ${formatDate(row.lastPaidOn)}, was due ${formatDate(row.dueOn)}`;
  if (row.timing === 'not_invoiced') return 'No invoice for this month yet';
  const overdue = row.dueOn && today && row.dueOn < today;
  return `${overdue ? 'Was due' : 'Due'} ${formatDate(row.dueOn)}${overdue ? ' · overdue' : ''}`;
}

export default function ClassHostelFees() {
  const today = useMemo(() => instituteToday(), []);
  const [month, setMonth] = useState(today.slice(0, 7));
  const [batchId, setBatchId] = useState('');
  const [timingFilter, setTimingFilter] = useState('');
  const [search, setSearch] = useState('');
  const [state, setState] = useState({ data: null, loading: true, error: '' });
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setState((current) => ({ ...current, loading: true, error: '' }));
    getClassHostelFees({ batchId: batchId || undefined, month }, { signal: controller.signal })
      .then((data) => setState({ data, loading: false, error: '' }))
      .catch((error) => {
        if (controller.signal.aborted) return;
        setState({ data: null, loading: false, error: apiError(error, 'Could not load the hostel fees of your class.').message });
      });
    return () => controller.abort();
  }, [batchId, month, reload]);

  const { data, loading, error } = state;
  const batches = data?.batches || [];
  const batch = data?.batch || null;
  const rows = data?.rows || [];
  const totals = data?.totals || { students: 0, invoiced: 0, due: 0, paid: 0, balance: 0, onTime: 0, late: 0, partPaid: 0, unpaid: 0 };

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return rows.filter((row) => (!timingFilter || row.timing === timingFilter)
      && (!needle || String(row.name || '').toLowerCase().includes(needle) || String(row.candidateId).includes(needle)));
  }, [rows, timingFilter, search]);

  const tiles = [
    { key: 'on_time', value: totals.onTime },
    { key: 'late', value: totals.late },
    { key: 'part_paid', value: totals.partPaid },
    { key: 'unpaid', value: totals.unpaid },
  ];
  const notInvoiced = totals.students - totals.invoiced;

  return (
    <section className="hostel-fee-page class-hostel-fees data-table-page">
      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="ti ti-home" /></span>
          <div>
            <h2>Hostel Fees</h2>
            <p>The hostel students of your class: who has paid the month&apos;s hostel fee on time, who paid late and who has not paid. Payments are recorded by the office.</p>
          </div>
        </div>
      </div>

      <div className="filter-bar chf-filters">
        {batches.length > 1 ? (
          <FilterDropdown
            label="Batch"
            ariaLabel="Choose a batch"
            value={String(batch?.id || '')}
            options={batches.map((option) => ({ value: String(option.id), label: option.name }))}
            onChange={(value) => { if (value) setBatchId(value); }}
          />
        ) : batch && (
          <span className="chf-batch"><Icon className="ti ti-layers" /> {batch.name}</span>
        )}
        <div className="chf-month" role="group" aria-label="Fee month">
          <button type="button" className="chf-month-btn" aria-label="Previous month" onClick={() => setMonth((current) => shiftMonth(current, -1))}><Icon className="ti ti-angle-left" /></button>
          <input type="month" className="search-input" aria-label="Fee month" value={month} onChange={(event) => event.target.value && setMonth(event.target.value)} />
          <button type="button" className="chf-month-btn" aria-label="Next month" onClick={() => setMonth((current) => shiftMonth(current, 1))}><Icon className="ti ti-angle-right" /></button>
        </div>
        <div className="search-wrapper">
          <Icon className={`ti ${search ? 'ti-close' : 'ti-search'}`} onClick={() => setSearch('')} aria-hidden="true" />
          <input aria-label="Search name or student ID" type="text" className="search-input" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name or student ID" />
        </div>
        <FilterDropdown
          label="All students"
          ariaLabel="Filter by payment"
          value={timingFilter}
          options={[{ value: '', label: 'All students' }, ...Object.entries(TIMING).map(([value, meta]) => ({ value, label: meta.label }))]}
          onChange={(value) => setTimingFilter(value || '')}
        />
      </div>

      {loading && <div className="hr-note" aria-busy="true">Loading the hostel fees of your class…</div>}

      {!loading && error && (
        <div className="empty-state" role="alert">
          <Icon className="ti ti-alert" />
          <h3>Could not load hostel fees</h3>
          <p>{error}</p>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setReload((count) => count + 1)}><Icon className="ti ti-reload" /> Retry</button>
        </div>
      )}

      {!loading && !error && !batch && (
        <div className="empty-state">
          <Icon className="ti ti-layers" />
          <h3>No class yet</h3>
          <p>You are not tagged as the class teacher of any batch, so there are no hostel fees to show. Ask an admin to tag you on your batch.</p>
        </div>
      )}

      {!loading && !error && batch && (
        <>
          <div className="chf-tiles">
            {tiles.map((tile) => (
              <button
                type="button"
                key={tile.key}
                className={`chf-tile chf-${TIMING[tile.key].tone} ${timingFilter === tile.key ? 'selected' : ''}`}
                aria-pressed={timingFilter === tile.key}
                onClick={() => setTimingFilter((current) => (current === tile.key ? '' : tile.key))}
              >
                <strong>{tile.value}</strong>
                <span>{TIMING[tile.key].label}</span>
              </button>
            ))}
            <div className="chf-tile chf-total">
              <strong>{money(totals.balance, totals.currency)}</strong>
              <span>Still due for {monthName(month)} · {money(totals.paid, totals.currency)} of {money(totals.due, totals.currency)} paid</span>
            </div>
          </div>

          {rows.length === 0 ? (
            <div className="empty-state">
              <Icon className="ti ti-home" />
              <h3>No hostel students</h3>
              <p>No student of {batch.name} stays in a hostel, and none was invoiced a hostel fee for {monthName(month)}.</p>
            </div>
          ) : (
            <div className="students-table-container">
              <table className="students-table chf-table">
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Hostel</th>
                    <th className="chf-num">Invoiced</th>
                    <th className="chf-num">Paid</th>
                    <th className="chf-num">Balance</th>
                    <th>Status</th>
                    <th>Mode</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.length === 0 && (
                    <tr><td colSpan={7} className="chf-none">No student matches these filters.</td></tr>
                  )}
                  {visible.map((row) => {
                    // Not paid and part paid turn red only once the due date has passed.
                    const meta = TIMING[row.timing] || TIMING.unpaid;
                    const dueLater = (row.timing === 'unpaid' || row.timing === 'part_paid') && row.status !== 'overdue';
                    const timing = row.timing === 'unpaid' ? { ...meta, tone: dueLater ? 'muted' : 'bad', icon: dueLater ? 'ti-time' : meta.icon } : meta;
                    return (
                      <tr key={row.candidateId}>
                        <td>
                          <div className="batch-name">{row.name}</div>
                          <div className="chf-sub">ID {row.candidateId}{row.invoices > 1 ? ` · ${row.invoices} invoices` : ''}</div>
                        </td>
                        <td>
                          {row.residenceName || '—'}
                          {row.house ? <div className="chf-sub">House {row.house}</div> : null}
                        </td>
                        <td className="chf-num">{row.invoices ? money(row.due, row.currency) : '—'}</td>
                        <td className="chf-num">{row.invoices ? money(row.paid, row.currency) : '—'}</td>
                        <td className="chf-num">{row.invoices ? money(row.balance, row.currency) : '—'}</td>
                        <td>
                          <span className={`chf-badge chf-${timing.tone}`}><Icon className={`ti ${timing.icon}`} /> {timing.label}</span>
                          <div className="chf-sub">{timingDetail(row, data.today)}</div>
                        </td>
                        <td>{row.modes?.length ? row.modes.join(', ') : '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {notInvoiced > 0 && rows.length > 0 && (
            <p className="chf-foot">{notInvoiced} hostel {notInvoiced === 1 ? 'student has' : 'students have'} no invoice for {monthName(month)} yet.</p>
          )}
        </>
      )}
    </section>
  );
}
