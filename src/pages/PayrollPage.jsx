import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import DateInput from '../components/DatePicker';
import ActionMenu from '../components/ActionMenu';
import Icon from '../components/Icon';
import { TileSkeletons } from '../components/SummaryTile';
import Select from '../components/Select';
import FilterDropdown from '../components/FilterDropdown';
import HeaderActions from '../components/HeaderActions';
import { confirmDialog } from '../components/DialogHost';
import { Drawer, Field, FormError, LoadError, Pager, Pill, RowMenu, Section, SkeletonRows, StatCard, StatRow, fmtMoment, monthLabel, openBlob, shiftMonth, todayInstitute } from '../components/staff/StaffKit';
import { apiError, apiFieldErrors, newIdempotencyKey } from '../lib/api';
import { currencySymbol, exportMoneyNote, formatMoney, paiseToRupeesNumber, rupeesInputError, rupeesToPaise } from '../lib/money';
import { currencyInfo } from '../lib/localisation';
import useSubmitOnce, { isUnanswered } from '../lib/useSubmitOnce';
import { downloadXlsx } from '../lib/xlsxExport';
import {
  NOTE_MAX, PAY_STATUS, REFERENCE_MAX, RUN_STATUS, RUN_STATUSES, addPayrollAdjustment, addPayrollLine, cancelPayrollRun, checkPayrollLine, createPayrollRun, getPayrollApprovers, getPayrollRun,
  getPayslip, getStaffOptions, listPayrollRuns, listStaff, markPayrollLinePaid, payPayrollLine, payPayrollRun, payrollRunAction, removePayrollAdjustment, removePayrollLine, setPayrollApprovers, setPayrollLop,
} from '../lib/staffApi';
import './OrdersPage.css';
import { useToast } from '../lib/toast';

// People → Payroll (crispr-api /api/admin/payroll). A run is the salary of one
// month for one centre or for every centre. It is prepared as a draft
// (payroll.manage), submitted, approved by a designated approver who did not
// prepare it (payroll.approve), and then paid line by line (payroll.pay):
// through the payout gateway into the verified account, or marked paid by
// hand. A line is never paid twice: the server claims it before it asks the
// gateway, and a lost answer leaves it "processing" until Check Status.

// The smallest amount the gateway sends: one major unit, in minor units.
const gatewayMin = () => 10 ** currencyInfo().exponent;

function payTo(line) {
  if (line.payStatus === 'paid' || line.payStatus === 'processing') return line.paidTo || (line.payVia === 'manual' ? [line.paymentMethod, line.paymentReference].filter(Boolean).join(' · ') : '') || '-';
  return line.bankAccount ? line.bankAccount.summary : 'No account';
}

function gatewayReady(line) {
  return line.bankAccount?.status === 'verified' && line.netPay >= gatewayMin();
}

export default function PayrollPage() {
  const showToast = useToast();
  const [openRunId, setOpenRunId] = useState(null);
  const [leftOut, setLeftOut] = useState(null); // who a run just prepared left out, and why
  const [listVersion, setListVersion] = useState(0);
  return (
    <section className="orders-page refunds-page stf-page data-table-page">
      {openRunId
        ? <RunDetail runId={openRunId} leftOut={leftOut} showToast={showToast} onBack={() => { setOpenRunId(null); setLeftOut(null); setListVersion((v) => v + 1); }} />
        : <RunList version={listVersion} showToast={showToast} onOpen={(id, skipped) => { setLeftOut(skipped?.length ? skipped : null); setOpenRunId(id); }} />}
    </section>
  );
}

// ── The runs ──────────────────────────────────────────────────────────────────

function RunList({ version, showToast, onOpen }) {
  const [status, setStatus] = useState('');
  const [month, setMonth] = useState('');
  const [locationId, setLocationId] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [options, setOptions] = useState(null);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [creating, setCreating] = useState(false);
  const [approversOpen, setApproversOpen] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    getStaffOptions({ signal: controller.signal }).then(setOptions).catch(() => {});
    return () => controller.abort();
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    listPayrollRuns({ status, month, locationId, page, perPage: pageSize }, { signal: controller.signal })
      .then(setData)
      .catch((err) => { if (!controller.signal.aborted) setError(apiError(err, 'Could not load the payroll runs.').message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [status, month, locationId, page, pageSize, version, reloadKey]);

  const viewer = data?.viewer;
  const rows = data?.rows || [];
  const firstLoad = loading && !data;
  const centreOptions = useMemo(() => [{ value: '', label: 'All Centres' }, ...(options?.centres || []).map((c) => ({ value: String(c.id), label: c.name }))], [options]);

  return (
    <>
      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="ti ti-wallet" /></span>
          <div>
            <h2>Payroll</h2>
            <p>The salary of a month, for one centre or for every centre. A run is prepared, submitted, approved by someone who did not prepare it, and then paid staff member by staff member.</p>
          </div>
        </div>
        <HeaderActions
          actions={[
            viewer?.canManage && { key: 'new', icon: 'ti-plus', label: <span data-testid="payroll-new">New Payroll Run</span>, note: 'Prepare the draft of a month', onSelect: () => setCreating(true) },
            { key: 'approvers', icon: 'ti-user', label: <span data-testid="payroll-approvers">Approvers</span>, note: 'Who can approve a payroll run', onSelect: () => setApproversOpen(true) },
          ]}
        />
      </div>

      <div className="section-tabs" role="tablist" aria-label="Status">
        {['', ...RUN_STATUSES].map((value) => (
          <button key={value || 'all'} type="button" role="tab" aria-selected={status === value} onClick={() => { setStatus(value); setPage(1); }}>{value ? RUN_STATUS[value].label : 'All'}</button>
        ))}
      </div>
      <div className="filter-bar payments-filter-bar">
        <label className="co-date-filter">Month <DateInput type="month" value={month} max={todayInstitute().slice(0, 7)} onChange={(event) => { setMonth(event.target.value); setPage(1); }} aria-label="Month" /></label>
        <FilterDropdown label="All Centres" value={locationId} options={centreOptions} maxHeight="280px" onChange={(value) => { setLocationId(value); setPage(1); }} />
        {month ? <button type="button" className="payments-clear-btn" onClick={() => { setMonth(''); setPage(1); }}><Icon className="ti ti-close" /> All Months</button> : null}
      </div>

      {!loading && error ? <LoadError title="Could not load payroll" message={error} onRetry={() => setReloadKey((k) => k + 1)} /> : null}
      {!error && (firstLoad || rows.length > 0) ? (
        <div className="students-table-container">
          <table className={`students-table ${firstLoad ? 'thead-loading' : ''} ${loading && data ? 'co-table-refreshing' : ''}`} data-testid="payroll-runs-table">
            <thead><tr><th>Month</th><th>Centre</th><th className="stf-num">Staff</th><th className="stf-num">Earnings</th><th className="stf-num">Deductions</th><th className="stf-num">Net Pay</th><th>Paid</th><th>Status</th><th className="actions-column" aria-label="Actions" /></tr></thead>
            {firstLoad ? <SkeletonRows columns={9} /> : (
              <tbody>
                {rows.map((run) => (
                  <tr key={run.id} data-testid={`payroll-run-row-${run.id}`}>
                    <td><button type="button" className="name-link" title="Open the run" onClick={() => onOpen(run.id)}>{monthLabel(run.month)}</button><div className="profile-subtext">Run #{run.id} · by {run.createdBy?.name || 'someone'}</div></td>
                    <td><span className="stf-clip" title={run.centre?.name || undefined}>{run.centre?.name || 'All centres'}</span></td>
                    <td className="stf-num">{run.staffCount}</td>
                    <td className="stf-num">{formatMoney(run.grossTotal, { currency: run.currency })}</td>
                    <td className="stf-num">{formatMoney(run.deductionTotal, { currency: run.currency })}</td>
                    <td className="stf-num"><span className="order-amount">{formatMoney(run.netTotal, { currency: run.currency })}</span></td>
                    <td><PaidProgress run={run} /></td>
                    <td><Pill meta={RUN_STATUS[run.status]} />{run.status === 'draft' && run.decisionNote ? <div className="profile-subtext stf-bad stf-wrap">Sent back: {run.decisionNote}</div> : null}</td>
                    <td className="actions-column">
                      <ActionMenu label="Payroll actions" items={[{ icon: 'ti-eye', label: 'Open', onClick: () => onOpen(run.id) }]} />
                    </td>
                  </tr>
                ))}
              </tbody>
            )}
          </table>
        </div>
      ) : null}
      {!loading && !error && data && rows.length === 0 ? (
        <div className="empty-state">
          <Icon className="ti ti-wallet" />
          <h4>No payroll runs</h4>
          <p>{status || month || locationId ? 'No run matches these filters.' : 'No salary run has been prepared yet.'}</p>
          {viewer?.canManage && !status && !month && !locationId ? <button type="button" className="legacy-btn legacy-btn-success" onClick={() => setCreating(true)}><Icon className="ti ti-plus" /> New Payroll Run</button> : null}
        </div>
      ) : null}
      {data && !error ? <Pager page={page} lastPage={data.lastPage || 1} total={data.total} shown={rows.length} pageSize={pageSize} onPage={setPage} onPageSize={(size) => { setPageSize(size); setPage(1); }} /> : null}

      {creating ? (
        <NewRunDrawer centres={options?.centres || []} onClose={() => setCreating(false)} onSaved={(run) => {
          setCreating(false);
          const skipped = run.skipped?.length || 0;
          showToast('success', 'Payroll Run Prepared', `${monthLabel(run.month)}: ${run.staffCount} staff, ${formatMoney(run.netTotal, { currency: run.currency })} net.${skipped ? ` ${skipped} left out (see the run).` : ''}`);
          onOpen(run.id, run.skipped);
        }} />
      ) : null}
      {approversOpen ? <ApproversDrawer onClose={() => setApproversOpen(false)} showToast={showToast} onSaved={() => setReloadKey((k) => k + 1)} /> : null}
    </>
  );
}

function PaidProgress({ run }) {
  if (!['approved', 'paying', 'paid'].includes(run.status)) return <span className="profile-subtext">-</span>;
  const { paid, processing, failed } = run.pay;
  return (
    <>
      <span className="stf-nowrap">{paid.count} of {run.staffCount}</span>
      <div className="profile-subtext">{formatMoney(paid.amount, { currency: paid.currency })}{processing.count ? ` · ${processing.count} processing` : ''}{failed.count ? <span className="stf-bad"> · {failed.count} failed</span> : null}</div>
    </>
  );
}

function NewRunDrawer({ centres, onClose, onSaved }) {
  const thisMonth = todayInstitute().slice(0, 7);
  const [form, setForm] = useState({ month: shiftMonth(thisMonth, -1), locationId: '', note: '' });
  const [errors, setErrors] = useState({});
  const [skipped, setSkipped] = useState(null);
  const [saving, setSaving] = useState(false);
  const submitOnce = useSubmitOnce();
  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));

  function submit(event) {
    event.preventDefault();
    submitOnce(save);
  }

  async function save(idempotencyKey) {
    if (!/^\d{4}-\d{2}$/.test(form.month)) { setErrors({ month: 'Choose the month.' }); return; }
    setSaving(true);
    setErrors({});
    setSkipped(null);
    try {
      onSaved(await createPayrollRun({ month: form.month, locationId: form.locationId ? Number(form.locationId) : null, note: form.note.trim() || null }, { idempotencyKey }));
    } catch (err) {
      setErrors({ ...apiFieldErrors(err), form: apiError(err, 'Could not prepare the run.').message });
      setSkipped(err?.response?.data?.skipped || null);
      setSaving(false);
      throw err;
    }
  }

  return (
    <Drawer icon="ti-wallet" title="New Payroll Run" busy={saving} onClose={onClose} onSubmit={submit}
      footer={(
        <>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" className="legacy-btn legacy-btn-success" disabled={saving} data-testid="payroll-new-save"><Icon className="ti ti-check" /> {saving ? 'Preparing…' : 'Prepare Draft'}</button>
        </>
      )}>
      <Field label="Month" required error={errors.month}><DateInput type="month" className="float-control" value={form.month} max={thisMonth} disabled={saving} onChange={(event) => set('month', event.target.value)} /></Field>
      <Field label="Centre" required error={errors.locationId} hint="A staff member is paid in one run a month: someone already on a run of this month is left out.">
        <Select className="float-control" value={form.locationId} disabled={saving} onChange={(event) => set('locationId', event.target.value)} aria-label="Centre">
          <option value="">All centres</option>
          {centres.map((centre) => <option key={centre.id} value={centre.id}>{centre.name}</option>)}
        </Select>
      </Field>
      <Field label="Note (optional)" error={errors.note}><textarea className="float-control" maxLength={NOTE_MAX} value={form.note} disabled={saving} onChange={(event) => set('note', event.target.value)} /></Field>
      <p className="rf-note"><Icon className="ti ti-info-alt" /> <span>The draft takes each staff member's salary structure, attendance and approved leave as they are now. Loss of pay is the monthly gross divided by the days of the month, for each loss-of-pay day, rounded to the paisa once. Nothing is paid until the run is approved.</span></p>
      <FormError message={errors.form} />
      {skipped?.length ? (
        <ul className="stf-list" data-testid="payroll-new-skipped">{skipped.map((s) => <li key={s.staffId}><span><strong>{s.name}</strong><small>{s.why}</small></span></li>)}</ul>
      ) : null}
    </Drawer>
  );
}

function ApproversDrawer({ onClose, onSaved, showToast }) {
  const [data, setData] = useState(null);
  const [chosen, setChosen] = useState(() => new Set());
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    getPayrollApprovers({ signal: controller.signal })
      .then((result) => { setData(result); setChosen(new Set(result.users.filter((u) => u.designated).map((u) => u.id))); })
      .catch((err) => { if (!controller.signal.aborted) setError(apiError(err, 'Could not load the approvers.').message); });
    return () => controller.abort();
  }, []);

  async function save(event) {
    event.preventDefault();
    if (saving || !data?.canDesignate) return;
    setSaving(true);
    setError('');
    try {
      await setPayrollApprovers([...chosen]);
      showToast('success', 'Approvers Saved', `${chosen.size} ${chosen.size === 1 ? 'person' : 'people'} can approve a payroll run.`);
      onSaved();
      onClose();
    } catch (err) {
      setError(apiError(err, 'Could not save the approvers.').message);
      setSaving(false);
    }
  }

  const toggle = (id) => setChosen((current) => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  // Only a login that holds the permission can be named; one named earlier stays listed so it can be taken off.
  const shown = (data?.users || []).filter((user) => user.hasAccess || user.designated);
  return (
    <Drawer icon="ti-user" title="Payroll Approvers" busy={saving} onClose={onClose} onSubmit={save}
      footer={(
        <>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={saving}>{data?.canDesignate ? 'Cancel' : 'Close'}</button>
          {data?.canDesignate ? <button type="submit" className="legacy-btn legacy-btn-success" disabled={saving} data-testid="payroll-approvers-save"><Icon className="ti ti-check" /> {saving ? 'Saving…' : 'Save Approvers'}</button> : null}
        </>
      )}>
      <p className="rf-note"><Icon className="ti ti-info-alt" /> <span>A run is approved by someone who has the Approve Payroll permission and is named here. Nobody approves a run they prepared or submitted.</span></p>
      {!data && !error ? <div className="co-drawer-state"><Icon className="ti ti-reload co-spin" /> Loading…</div> : null}
      {data && !data.canDesignate ? <p className="rf-note is-warning"><Icon className="ti ti-lock" /> <span>Only a super admin names the approvers.</span></p> : null}
      {data ? (
        shown.length ? (
          <ul className="rf-users" data-testid="payroll-approvers-list">
            {shown.map((user) => (
              <li key={user.id}>
                <label className={`${chosen.has(user.id) ? 'is-on' : ''} ${data.canDesignate ? '' : 'is-off'}`}>
                  <input type="checkbox" checked={chosen.has(user.id)} disabled={!data.canDesignate || saving} onChange={() => toggle(user.id)} />
                  <span className="rf-user-main"><strong>{user.name}</strong><small>{user.email}</small>{!user.active ? <small className="rf-user-warn">This login is switched off.</small> : null}{!user.hasAccess ? <small className="rf-user-warn">No longer has the Approve Payroll permission, so cannot approve.</small> : null}</span>
                  {(user.roles || []).length ? <span className="rf-user-roles">{user.roles.map((role) => <span key={role}>{role}</span>)}</span> : null}
                </label>
              </li>
            ))}
          </ul>
        ) : <p className="stf-hint">Nobody has the Approve Payroll permission yet. Grant it to a role under Roles and Permissions first.</p>
      ) : null}
      <FormError message={error} />
    </Drawer>
  );
}

// ── One run ───────────────────────────────────────────────────────────────────

function RunDetail({ runId, leftOut, onBack, showToast }) {
  const [run, setRun] = useState(null);
  const [viewer, setViewer] = useState(null);
  const [paymentMethods, setPaymentMethods] = useState(['Cash', 'Bank Transfer', 'UPI', 'Cheque']);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [lineOpen, setLineOpen] = useState(null);
  const [deciding, setDeciding] = useState(null);
  const [markingPaid, setMarkingPaid] = useState(null);
  const [adding, setAdding] = useState(false);
  const [payProgress, setPayProgress] = useState(null);
  const working = useRef(false);
  const asking = useRef(false);
  const payKeys = useRef({});

  // One question at a time: a second click while a confirmation is open asks nothing.
  async function ask(options) {
    if (asking.current || working.current) return false;
    asking.current = true;
    try {
      return await confirmDialog(options);
    } finally {
      asking.current = false;
    }
  }

  const load = useCallback(async () => {
    try {
      setRun(await getPayrollRun(runId));
      setError('');
    } catch (err) {
      setError(apiError(err, 'Could not load the run.').message);
    }
  }, [runId]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const controller = new AbortController();
    listPayrollRuns({ perPage: 1 }, { signal: controller.signal }).then((data) => { setViewer(data.viewer); if (data.paymentMethods?.length) setPaymentMethods(data.paymentMethods); }).catch(() => {});
    return () => controller.abort();
  }, []);

  // One action at a time on this run; the guard is a ref so a double click cannot pass it.
  async function act(name, fn, { success, failure }) {
    if (working.current) return;
    working.current = true;
    setBusy(name);
    try {
      const result = await fn();
      if (success) { const [title, message] = success(result); showToast('success', title, message); }
    } catch (err) {
      showToast('error', typeof failure === 'function' ? failure(err) : failure, apiError(err, 'The request did not go through.').message);
    } finally {
      await load();
      working.current = false;
      setBusy('');
    }
  }

  if (error && !run) return <><div className="stf-back-row"><button type="button" className="payments-clear-btn" onClick={onBack}><Icon className="ti ti-arrow-left" /> All payroll runs</button></div><LoadError title="Could not load the run" message={error} onRetry={load} /></>;
  if (!run) return <><TileSkeletons /><div className="co-drawer-state"><Icon className="ti ti-reload co-spin" /> Loading the run…</div></>;

  const lines = run.lines || [];
  const title = `${monthLabel(run.month)}, ${run.centre?.name || 'all centres'}`;
  const payable = lines.filter((line) => line.payStatus === 'unpaid' && gatewayReady(line));
  const notReady = lines.filter((line) => line.payStatus === 'unpaid' && !gatewayReady(line));
  const negative = lines.filter((line) => line.netPay < 0);
  const open = lineOpen ? lines.find((line) => line.id === lineOpen) : null;

  async function recalc() {
    await act('recalculate', () => payrollRunAction(run.id, 'recalculate'), { success: () => ['Run Recalculated', 'The lines were read again from attendance, leave and salary.'], failure: 'Could Not Recalculate' });
  }

  async function submitRun() {
    const ok = await ask({ title: 'Submit this run for approval?', message: `${title}: ${run.staffCount} staff, ${formatMoney(run.netTotal, { currency: run.currency })} net. It cannot be edited after this unless an approver sends it back.`, confirmLabel: 'Submit for Approval' });
    if (!ok) return;
    await act('submit', () => payrollRunAction(run.id, 'submit'), { success: () => ['Run Submitted', 'It now waits for an approver.'], failure: 'Could Not Submit' });
  }

  async function cancelRun() {
    const ok = await ask({ title: 'Cancel this draft?', message: 'The run is cancelled and its staff can be put on a new run of the same month. Nothing was paid.', confirmLabel: 'Cancel Run', danger: true });
    if (!ok) return;
    await act('cancel', () => cancelPayrollRun(run.id), { success: () => ['Run Cancelled', title], failure: 'Could Not Cancel' });
  }

  async function payAll() {
    const total = payable.reduce((sum, line) => sum + line.netPay, 0);
    const ok = await ask({
      title: `Pay ${payable.length} staff through the gateway?`,
      message: `${formatMoney(total)} is sent from the payout account into each verified account. This cannot be undone here.${notReady.length ? ` ${notReady.length} staff without a verified account ${notReady.length === 1 ? 'is' : 'are'} left unpaid.` : ''}`,
      confirmLabel: `Pay ${formatMoney(total)}`,
      danger: true,
    });
    if (!ok || working.current) return;
    working.current = true;
    setBusy('pay');
    let paid = 0; let processing = 0; let failed = 0; let stopped = null;
    try {
      // Up to ten lines a request; each request carries a key of its own.
      for (let round = 0; round < 60; round += 1) {
        const result = await payPayrollRun(run.id);
        result.results.forEach((r) => { if (r.payStatus === 'paid') paid += 1; else if (r.payStatus === 'processing') processing += 1; else if (r.error) failed += 1; });
        setPayProgress({ paid, processing, failed });
        if (result.stopped) { stopped = result.stopped; break; }
        if (!result.remaining || !result.results.length) break;
      }
      const summary = `${paid} paid, ${processing} processing, ${failed} failed.`;
      if (stopped) showToast('error', 'Paying Stopped', `${stopped} ${summary}`);
      else showToast(failed ? 'error' : 'success', failed ? 'Some Payouts Failed' : 'Payouts Sent', summary);
    } catch (err) {
      showToast('error', 'Could Not Pay', apiError(err, 'The request did not go through. Open the run again to see what was paid.').message);
    } finally {
      await load();
      setPayProgress(null);
      working.current = false;
      setBusy('');
    }
  }

  async function payOne(line) {
    const retry = line.payStatus === 'failed';
    const ok = await ask({
      title: `${retry ? 'Try again to pay' : 'Pay'} ${line.staff.name}?`,
      message: `${formatMoney(line.netPay, { currency: line.currency })} is sent through the gateway to ${line.bankAccount.summary}.${retry ? ` The last attempt failed: ${line.gatewayError || 'no reason given'}.` : ''}`,
      confirmLabel: `Pay ${formatMoney(line.netPay, { currency: line.currency })}`,
      danger: true,
    });
    if (!ok || working.current) return;
    working.current = true;
    setBusy(`pay-${line.id}`);
    // The key of a line is kept until the server has answered, so a request sent again after a lost answer is not a second payout.
    if (!payKeys.current[line.id]) payKeys.current[line.id] = newIdempotencyKey();
    try {
      const result = await payPayrollLine(line.id, { idempotencyKey: payKeys.current[line.id] });
      delete payKeys.current[line.id];
      showToast('success', result.payStatus === 'paid' ? 'Salary Paid' : 'Payout Sent', `${line.staff.name}: ${formatMoney(line.netPay, { currency: line.currency })}${result.payStatus === 'paid' ? '' : '. The bank is processing it: use Check Status.'}`);
    } catch (err) {
      if (!isUnanswered(err)) delete payKeys.current[line.id];
      const problem = apiError(err, 'The request did not go through. Use Check Status before trying again.');
      // Only a lost answer leaves the outcome open; a refusal means nothing was sent.
      const unknown = !err?.response || problem.code === 'payout_outcome_unknown';
      showToast('error', unknown ? 'Payout Not Confirmed' : 'Could Not Pay', problem.message);
    } finally {
      await load();
      working.current = false;
      setBusy('');
    }
  }

  async function checkOne(line) {
    await act(`check-${line.id}`, () => checkPayrollLine(line.id), { success: (result) => ['Status Checked', `${line.staff.name}: ${PAY_STATUS[result.payStatus]?.label || result.payStatus}${result.payStatus === 'failed' && result.gatewayError ? ` (${result.gatewayError})` : ''}`], failure: (err) => (err?.response && err.response.status < 500 ? 'Payout Failed' : 'Could Not Check') });
  }

  async function removeLine(line) {
    const ok = await ask({ title: `Take ${line.staff.name} off this run?`, message: 'The line and its one-off items are removed. The staff member can be added again while the run is a draft.', confirmLabel: 'Remove from Run', danger: true });
    if (!ok) return;
    setLineOpen(null);
    await act(`remove-${line.id}`, () => removePayrollLine(line.id), { success: () => ['Removed from Run', line.staff.name], failure: 'Could Not Remove' });
  }

  async function payslip(line) {
    if (working.current) return;
    working.current = true;
    setBusy(`slip-${line.id}`);
    try {
      openBlob(await getPayslip(line.id), `payslip-${run.month}-${line.staff.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}.pdf`);
    } catch (err) {
      showToast('error', 'Could Not Open the Payslip', apiError(err, 'The payslip could not be made.').message);
    } finally {
      working.current = false;
      setBusy('');
    }
  }

  function exportRegister() {
    const head = ['Staff Code', 'Name', 'Designation', 'Centre', 'Days in Month', 'Payable Days', 'Loss-of-Pay Days', 'Monthly Gross', 'Loss of Pay', 'Earned', 'One-off Additions', 'Deductions', 'Net Pay', 'Pay Status', 'Paid Through', 'Paid To', 'UTR / Reference', 'Paid On'];
    const body = lines.map((l) => [l.staff.staffCode || '', l.staff.name, l.staff.designation || '', l.staff.centre?.name || '', l.daysInMonth, l.payableDays, l.lopDays, paiseToRupeesNumber(l.grossMonthly), paiseToRupeesNumber(l.lopAmount), paiseToRupeesNumber(l.earned),
      paiseToRupeesNumber(l.additionsTotal), paiseToRupeesNumber(l.deductionsTotal), paiseToRupeesNumber(l.netPay), PAY_STATUS[l.payStatus]?.label || l.payStatus, l.payVia === 'gateway' ? 'Gateway' : (l.payVia === 'manual' ? (l.paymentMethod || 'By hand') : ''),
      l.payStatus === 'paid' ? (l.paidTo || '') : '', l.utr || l.paymentReference || '', l.paidAt ? fmtMoment(l.paidAt) : '']);
    const totals = ['', 'Total', '', '', '', '', '', paiseToRupeesNumber(lines.reduce((s, l) => s + l.grossMonthly, 0)), paiseToRupeesNumber(lines.reduce((s, l) => s + l.lopAmount, 0)), paiseToRupeesNumber(lines.reduce((s, l) => s + l.earned, 0)),
      paiseToRupeesNumber(lines.reduce((s, l) => s + l.additionsTotal, 0)), paiseToRupeesNumber(run.deductionTotal), paiseToRupeesNumber(run.netTotal)];
    downloadXlsx(`payroll-register-${run.month}-run-${run.id}.xlsx`, { sheetName: 'Pay Register', rows: [[`Pay register: ${title} (run #${run.id}, ${RUN_STATUS[run.status].label})`], [exportMoneyNote()], [], head, ...body, totals], boldRows: [0, 3, 4 + body.length] });
  }

  function exportBankSheet() {
    const head = ['Sl No', 'Beneficiary Name', 'Account (masked)', 'Account Status', 'Amount', 'Narration', 'Staff Code', 'Pay Status', 'UTR / Reference'];
    const due = lines.filter((l) => l.netPay > 0);
    const body = due.map((l, index) => [index + 1, l.bankAccount?.accountHolderName || l.staff.name, l.payStatus === 'paid' ? (l.paidTo || '') : (l.bankAccount?.summary || 'No account'), l.bankAccount?.status || 'none', paiseToRupeesNumber(l.netPay),
      `Salary ${monthLabel(run.month)}`, l.staff.staffCode || '', PAY_STATUS[l.payStatus]?.label || l.payStatus, l.utr || l.paymentReference || '']);
    const total = ['', 'Total', '', '', paiseToRupeesNumber(due.reduce((s, l) => s + l.netPay, 0))];
    downloadXlsx(`payroll-bank-statement-${run.month}-run-${run.id}.xlsx`, {
      sheetName: 'Bank Statement',
      rows: [[`Salary transfer statement: ${title} (run #${run.id})`], [`${exportMoneyNote()} Account numbers are masked: the full number is kept encrypted and is not exported.`], [], head, ...body, total],
      boldRows: [0, 3, 4 + body.length],
    });
  }

  const paying = busy === 'pay';
  return (
    <>
      <div className="page-header-section">
        <div className="page-header-title-group">
          <button type="button" className="page-back-button" onClick={onBack} disabled={Boolean(busy)} aria-label="Back to all payroll runs" title="All payroll runs"><Icon className="ti ti-arrow-left" /></button>
          <span className="page-header-icon-box"><Icon className="ti ti-wallet" /></span>
          <div>
            <h2 data-testid="payroll-run-title">{title} <span className="stf-title-pill"><Pill meta={RUN_STATUS[run.status]} /></span></h2>
            <p>
              Run #{run.id}, prepared by {run.createdBy?.name || 'someone'} on {fmtMoment(run.createdAt)}.
              {run.submittedAt && run.status !== 'draft' ? ` Submitted by ${run.submittedBy?.name || 'someone'} on ${fmtMoment(run.submittedAt)}.` : ''}
              {run.decidedAt && run.status !== 'draft' ? ` Approved by ${run.decidedBy?.name || 'someone'} on ${fmtMoment(run.decidedAt)}${run.decisionNote ? `: ${run.decisionNote}` : ''}.` : ''}
              {run.note ? ` Note: ${run.note}` : ''}
            </p>
          </div>
        </div>
        <HeaderActions
          label="Run actions"
          actions={[
            run.can.submit && { key: 'submit', icon: 'ti-check', label: <span data-testid="payroll-submit">Submit for Approval</span>, note: 'It then waits for an approver', disabled: Boolean(busy) || !lines.length || negative.length > 0, onSelect: submitRun },
            run.can.approve && { key: 'approve', icon: 'ti-check', label: <span data-testid="payroll-approve">Approve Run</span>, note: 'The amounts are fixed and each line can be paid', disabled: Boolean(busy), onSelect: () => setDeciding('approve') },
            run.can.reject && { key: 'reject', icon: 'ti-back-left', label: <span data-testid="payroll-reject">Send Back</span>, note: 'It becomes a draft again', disabled: Boolean(busy), onSelect: () => setDeciding('reject') },
            run.can.pay && payable.length > 0 && { key: 'pay', icon: 'ti-wallet', label: <span data-testid="payroll-pay-run">{paying ? `Paying… ${payProgress ? payProgress.paid + payProgress.processing + payProgress.failed : 0} of ${payable.length}` : `Pay ${payable.length} Through Gateway`}</span>, note: 'Into each verified account', disabled: Boolean(busy), onSelect: payAll },
            run.can.edit && { key: 'recalculate', icon: 'ti-reload', label: <span data-testid="payroll-recalculate">{busy === 'recalculate' ? 'Recalculating…' : 'Recalculate'}</span>, note: 'Read attendance, leave and salary again', disabled: Boolean(busy), onSelect: recalc },
            run.can.edit && { key: 'add', icon: 'ti-plus', label: <span data-testid="payroll-add-staff">Add Staff</span>, disabled: Boolean(busy), onSelect: () => setAdding(true) },
            lines.length > 0 && { key: 'bank', icon: 'ti-download', label: 'Bank Statement', note: 'Excel sheet of the salary transfers', onSelect: exportBankSheet },
            lines.length > 0 && { key: 'register', icon: 'ti-download', label: 'Pay Register', note: 'Excel sheet of every line', onSelect: exportRegister },
            run.can.cancel && { key: 'cancel', icon: 'ti-close', label: <span data-testid="payroll-cancel">Cancel Run</span>, disabled: Boolean(busy), onSelect: cancelRun },
          ]}
        />
      </div>

      <StatRow money data-testid="payroll-run-cards">
        <StatCard icon="ti-users" tone="indigo" value={run.staffCount} label="Staff" />
        <StatCard icon="ti-stats-up" tone="teal" value={formatMoney(run.grossTotal, { currency: run.currency })} label="Earnings" sub="after loss of pay, with one-off additions" />
        <StatCard icon="ti-minus" tone="red" value={formatMoney(run.deductionTotal, { currency: run.currency })} label="Deductions" />
        <StatCard icon="ti-money" tone="green" value={formatMoney(run.netTotal, { currency: run.currency })} label="Net pay" />
        {['approved', 'paying', 'paid'].includes(run.status) ? (
          <StatCard icon="ti-wallet" tone="orange" value={formatMoney(run.pay.paid.amount, { currency: run.pay.paid.currency })} label="Paid" sub={`${run.pay.paid.count} of ${run.staffCount}${run.pay.processing.count ? ` · ${run.pay.processing.count} processing` : ''}${run.pay.failed.count ? ` · ${run.pay.failed.count} failed` : ''}${run.pay.unpaid.count ? ` · ${run.pay.unpaid.count} unpaid` : ''}`} />
        ) : null}
      </StatRow>

      {paying ? <p className="rf-note" role="status"><Icon className="ti ti-reload co-spin" /> <span>Paying… {payProgress ? payProgress.paid + payProgress.processing + payProgress.failed : 0} of {payable.length}</span></p> : null}

      {run.status === 'draft' && run.decisionNote ? <p className="rf-note is-warning" data-testid="payroll-sent-back"><Icon className="ti ti-back-left" /> <span>Sent back by {run.decidedBy?.name || 'an approver'}: {run.decisionNote}</span></p> : null}
      {run.status === 'submitted' && !run.can.approve ? <p className="rf-note" data-testid="payroll-approve-why"><Icon className="ti ti-info-alt" /> <span>{run.mine ? 'You prepared or submitted this run, so someone else has to approve it.' : (viewer && !viewer.canApprove ? 'This run waits for a designated approver.' : 'This run waits for approval.')}</span></p> : null}
      {run.can.submit && negative.length ? <p className="rf-note is-error"><Icon className="ti ti-alert" /> <span>{negative.map((l) => l.staff.name).join(', ')}: the deductions are more than the pay. Change them before the run is submitted.</span></p> : null}
      {run.can.pay && notReady.length ? <p className="rf-note is-warning" data-testid="payroll-not-ready"><Icon className="ti ti-alert" /> <span>{notReady.length} staff cannot be paid through the gateway (no verified account, or nothing to pay): {notReady.map((l) => l.staff.name).join(', ')}. Verify the account under Staff, or mark the line paid by hand.</span></p> : null}
      {leftOut?.length ? <p className="rf-note is-warning" data-testid="payroll-left-out"><Icon className="ti ti-info-alt" /> <span>Left out of this run: {leftOut.map((s) => `${s.name} (${s.why})`).join('; ')}.</span></p> : null}

      {lines.length ? (
        <div className="students-table-container">
          <table className={`students-table ${busy ? 'co-table-refreshing' : ''}`} data-testid="payroll-lines-table">
            <thead><tr><th>Staff</th><th className="stf-num">Payable Days</th><th className="stf-num">LOP Days</th><th className="stf-num">Gross</th><th className="stf-num">Loss of Pay</th><th className="stf-num">Additions</th><th className="stf-num">Deductions</th><th className="stf-num">Net Pay</th><th>Pay To</th><th>Payment</th><th className="actions-column" aria-label="Actions" /></tr></thead>
            <tbody>
              {lines.map((line) => (
                <tr key={line.id} data-testid={`payroll-line-row-${line.id}`}>
                  <td><button type="button" className="name-link" title={run.can.edit ? 'Edit the line' : 'View the line'} onClick={() => setLineOpen(line.id)}>{line.staff.name}</button><div className="profile-subtext">{[line.staff.staffCode, line.staff.designation].filter(Boolean).join(' · ')}</div></td>
                  <td className="stf-num">{line.payableDays} of {line.daysInMonth}</td>
                  <td className={`stf-num ${line.lopDays > 0 ? 'stf-bad' : ''}`}>{line.lopDays}{line.lopDaysOverride !== null ? <div className="profile-subtext">set by hand</div> : null}</td>
                  <td className="stf-num">{formatMoney(line.grossMonthly, { currency: line.currency })}</td>
                  <td className="stf-num">{line.lopAmount ? formatMoney(line.lopAmount, { currency: line.currency }) : '-'}</td>
                  <td className="stf-num">{line.additionsTotal ? formatMoney(line.additionsTotal, { currency: line.currency }) : '-'}</td>
                  <td className="stf-num">{line.deductionsTotal ? formatMoney(line.deductionsTotal, { currency: line.currency }) : '-'}</td>
                  <td className="stf-num"><span className={`order-amount ${line.netPay < 0 ? 'stf-bad' : ''}`}>{formatMoney(line.netPay, { currency: line.currency })}</span></td>
                  <td><span className="stf-clip" title={payTo(line)}>{payTo(line)}</span>{line.payStatus !== 'paid' && line.bankAccount && line.bankAccount.status !== 'verified' ? <div className="profile-subtext stf-warn">Account {line.bankAccount.status}</div> : null}</td>
                  <td>
                    {['approved', 'paying', 'paid'].includes(run.status) ? <Pill meta={PAY_STATUS[line.payStatus]} /> : <span className="profile-subtext">-</span>}
                    {line.payStatus === 'paid' ? <div className="profile-subtext stf-wrap">{line.payVia === 'manual' ? `By hand${line.paymentMethod ? `, ${line.paymentMethod}` : ''}` : `Gateway${line.utr ? `, UTR ${line.utr}` : ''}`}</div> : null}
                    {line.payStatus === 'failed' && line.gatewayError ? <div className="profile-subtext stf-bad stf-wrap">{line.gatewayError}</div> : null}
                  </td>
                  <td className="actions-column">
                    <RowMenu label={`Actions for ${line.staff.name}`}>
                      {run.can.pay && (line.payStatus === 'unpaid' || line.payStatus === 'failed') && gatewayReady(line) ? <button type="button" role="menuitem" className="kebab-dropdown-item edit-action" disabled={Boolean(busy)} onClick={() => payOne(line)} data-testid={`payroll-pay-${line.id}`}><Icon className="ti ti-wallet" /> {busy === `pay-${line.id}` ? 'Paying…' : (line.payStatus === 'failed' ? 'Retry' : 'Pay')}</button> : null}
                      {run.can.check && line.payStatus === 'processing' ? <button type="button" role="menuitem" className="kebab-dropdown-item view-profile" disabled={Boolean(busy)} onClick={() => checkOne(line)} data-testid={`payroll-check-${line.id}`}><Icon className="ti ti-reload" /> {busy === `check-${line.id}` ? 'Checking…' : 'Check Status'}</button> : null}
                      {run.can.pay && (line.payStatus === 'unpaid' || line.payStatus === 'failed') && line.netPay > 0 ? <button type="button" role="menuitem" className="kebab-dropdown-item view-profile" disabled={Boolean(busy)} onClick={() => setMarkingPaid(line)} data-testid={`payroll-mark-paid-${line.id}`}><Icon className="ti ti-check" /> Mark Paid</button> : null}
                      {run.can.payslip ? <button type="button" role="menuitem" className="kebab-dropdown-item view-profile" disabled={Boolean(busy)} onClick={() => payslip(line)} data-testid={`payroll-payslip-${line.id}`}><Icon className="ti ti-receipt" /> Payslip</button> : null}
                      <button type="button" role="menuitem" className="kebab-dropdown-item view-profile" onClick={() => setLineOpen(line.id)}><Icon className={`ti ${run.can.edit ? 'ti-pencil' : 'ti-eye'}`} /> {run.can.edit ? 'Edit' : 'View'}</button>
                    </RowMenu>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="empty-state"><Icon className="ti ti-wallet" /><h4>No staff on this run</h4><p>{run.status === 'cancelled' ? 'This run was cancelled.' : 'Add a staff member, or cancel the run.'}</p></div>
      )}

      {open ? <LineDrawer run={run} line={open} onClose={() => setLineOpen(null)} onChanged={load} onRemove={() => removeLine(open)} showToast={showToast} /> : null}
      {deciding ? (
        <DecisionDrawer run={run} title={title} action={deciding} onClose={() => setDeciding(null)} onSaved={(saved) => {
          setDeciding(null);
          setRun((current) => ({ ...current, ...saved, lines: saved.lines || current.lines }));
          showToast('success', deciding === 'approve' ? 'Run Approved' : 'Run Sent Back', deciding === 'approve' ? 'It can be paid now.' : 'It is a draft again.');
          load();
        }} />
      ) : null}
      {markingPaid ? <MarkPaidDrawer line={markingPaid} methods={paymentMethods} onClose={() => setMarkingPaid(null)} onSaved={() => { showToast('success', 'Marked Paid', `${markingPaid.staff.name}: ${formatMoney(markingPaid.netPay, { currency: markingPaid.currency })}`); setMarkingPaid(null); load(); }} /> : null}
      {adding ? <AddStaffDrawer run={run} onClose={() => setAdding(false)} onSaved={(name) => { setAdding(false); showToast('success', 'Added to Run', name); load(); }} /> : null}
    </>
  );
}

// ── One line: the pay, the loss-of-pay days, the one-off items ────────────────

function LineDrawer({ run, line, onClose, onChanged, onRemove, showToast }) {
  const editable = run.can.edit;
  const a = line.attendance || {};
  const [lop, setLop] = useState({ days: line.lopDaysOverride === null ? '' : String(line.lopDaysOverride), reason: line.lopOverrideReason || '' });
  const [item, setItem] = useState({ kind: 'addition', label: '', amount: '', reason: '' });
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState('');
  const lopOnce = useSubmitOnce();
  const itemOnce = useSubmitOnce();

  async function saveLop(clear) {
    await lopOnce(async (idempotencyKey) => {
      const found = {};
      if (!clear) {
        if (!/^\d+(\.[05])?$/.test(lop.days) || Number(lop.days) > line.daysInMonth) found.lopDays = `Enter 0 to ${line.daysInMonth}, in whole or half days.`;
        if (lop.reason.trim().length < 3) found.lopReason = 'Say why the days are set by hand.';
      }
      setErrors(found);
      if (Object.keys(found).length) return;
      setSaving('lop');
      try {
        await setPayrollLop(line.id, clear ? null : Number(lop.days), clear ? null : lop.reason.trim(), { idempotencyKey });
        if (clear) setLop({ days: '', reason: '' });
        showToast('success', clear ? 'Loss of Pay Reset' : 'Loss of Pay Set', `${line.staff.name}: ${clear ? 'read from attendance again' : `${lop.days} days`}.`);
        await onChanged();
      } catch (err) {
        const fields = apiFieldErrors(err);
        setErrors({ lopDays: fields.lopDays, lopReason: fields.reason, lopForm: fields.lopDays || fields.reason ? '' : apiError(err, 'Could not set the loss of pay.').message });
        throw err;
      } finally {
        setSaving('');
      }
    });
  }

  async function addItem(event) {
    event.preventDefault();
    await itemOnce(async (idempotencyKey) => {
      const found = {};
      if (item.label.trim().length < 2) found.label = 'Name the item, such as Festival bonus.';
      const amountError = rupeesInputError(item.amount, 'Amount');
      if (amountError) found.amount = amountError; else if (rupeesToPaise(item.amount) <= 0) found.amount = 'Enter an amount above zero.';
      if (item.reason.trim().length < 3) found.reason = 'Say why it is added.';
      setErrors(found);
      if (Object.keys(found).length) return;
      setSaving('item');
      try {
        await addPayrollAdjustment(line.id, { kind: item.kind, label: item.label.trim(), amount: rupeesToPaise(item.amount), reason: item.reason.trim() }, { idempotencyKey });
        setItem({ kind: item.kind, label: '', amount: '', reason: '' });
        showToast('success', item.kind === 'addition' ? 'Addition Added' : 'Deduction Added', `${line.staff.name}: ${item.label.trim()}`);
        await onChanged();
      } catch (err) {
        setErrors({ ...apiFieldErrors(err), itemForm: apiError(err, 'Could not add the item.').message });
        throw err;
      } finally {
        setSaving('');
      }
    });
  }

  async function removeItem(adjustment) {
    const ok = await confirmDialog({ title: `Remove "${adjustment.label}"?`, message: `${formatMoney(adjustment.amount, { currency: adjustment.currency })} ${adjustment.kind === 'addition' ? 'is no longer added to' : 'is no longer taken from'} the pay of ${line.staff.name}.`, confirmLabel: 'Remove Item', danger: true });
    if (!ok || saving) return;
    setSaving(`remove-${adjustment.id}`);
    try {
      await removePayrollAdjustment(adjustment.id);
      showToast('success', 'Item Removed', adjustment.label);
      await onChanged();
    } catch (err) {
      showToast('error', 'Could Not Remove', apiError(err, 'Could not remove the item.').message);
    } finally {
      setSaving('');
    }
  }

  const additions = line.adjustments.filter((x) => x.kind === 'addition');
  const deductions = line.adjustments.filter((x) => x.kind === 'deduction');
  const byName = (who) => (typeof who === 'string' ? who : who?.name) || 'someone';
  return (
    <Drawer icon="ti-receipt" title={`${line.staff.name}: ${monthLabel(run.month)}`} label="Payroll line" wide busy={Boolean(saving)} onClose={onClose}
      footer={(
        <>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={Boolean(saving)}>Close</button>
          {editable ? <button type="button" className="legacy-btn legacy-btn-danger" onClick={onRemove} disabled={Boolean(saving)} data-testid="payroll-line-remove"><Icon className="ti ti-trash" /> Remove from Run</button> : null}
        </>
      )}>
      <table className="stf-pay" data-testid="payroll-line-breakdown">
        <tbody>
          <tr><td>Basic</td><td>{formatMoney(line.basic, { currency: line.currency })}</td></tr>
          {line.allowances.map((part, index) => <tr key={`a${index}`}><td>{part.name}</td><td>{formatMoney(part.amount, { currency: part.currency })}</td></tr>)}
          <tr><td><strong>Monthly gross</strong></td><td><strong>{formatMoney(line.grossMonthly, { currency: line.currency })}</strong></td></tr>
          <tr className="is-minus"><td>Loss of pay <small>({line.lopDays} of {line.daysInMonth} days{line.lopDaysOverride !== null ? ', set by hand' : ''})</small></td><td>{line.lopAmount ? `- ${formatMoney(line.lopAmount, { currency: line.currency })}` : formatMoney(0)}</td></tr>
          <tr><td><strong>Earned</strong> <small>({line.payableDays} payable days)</small></td><td><strong>{formatMoney(line.earned, { currency: line.currency })}</strong></td></tr>
          {additions.map((x) => <tr key={x.id}><td>{x.label} <small>(one-off)</small></td><td>+ {formatMoney(x.amount, { currency: x.currency })}</td></tr>)}
          {line.fixedDeductions.map((part, index) => <tr key={`d${index}`} className="is-minus"><td>{part.name}</td><td>- {formatMoney(part.amount, { currency: part.currency })}</td></tr>)}
          {deductions.map((x) => <tr key={x.id} className="is-minus"><td>{x.label} <small>(one-off)</small></td><td>- {formatMoney(x.amount, { currency: x.currency })}</td></tr>)}
          <tr className="is-total"><td>Net pay</td><td className={line.netPay < 0 ? 'stf-bad' : ''}>{formatMoney(line.netPay, { currency: line.currency })}</td></tr>
        </tbody>
      </table>

      <Section icon="ti-calendar-stats" title="Attendance of the month">
        <dl className="rf-summary">
          <div><dt>Present / half days / absent</dt><dd>{a.present ?? 0} / {a.halfDay ?? 0} / {a.absent ?? 0}</dd></div>
          <div><dt>Paid leave / unpaid leave</dt><dd>{(a.paidLeaveHalfDays ?? 0) / 2} / {(a.unpaidLeaveHalfDays ?? 0) / 2} days</dd></div>
          <div><dt>Holidays / weekly off</dt><dd>{a.holiday ?? 0} / {a.weekOff ?? 0}</dd></div>
          <div><dt>Loss of pay from attendance</dt><dd>{line.lopDaysComputed} days</dd></div>
          {a.notEmployed ? <div className="is-wide"><dt>Not on the rolls</dt><dd>{a.notEmployed} days (before joining or after leaving), counted as loss of pay</dd></div> : null}
        </dl>
      </Section>

      {editable ? (
        <Section icon="ti-pencil" title="Loss-of-pay days set by hand">
          <div className="stf-grid">
            <Field label="Loss-of-Pay Days" error={errors.lopDays} hint={`Attendance says ${line.lopDaysComputed}. Leave empty to follow attendance.`}><input type="text" inputMode="decimal" className="float-control" value={lop.days} disabled={Boolean(saving)} onChange={(event) => setLop((c) => ({ ...c, days: event.target.value.replace(/[^\d.]/g, '') }))} data-testid="payroll-lop-days" /></Field>
            <Field label="Reason" error={errors.lopReason}><input type="text" className="float-control" maxLength={NOTE_MAX} value={lop.reason} disabled={Boolean(saving)} onChange={(event) => setLop((c) => ({ ...c, reason: event.target.value }))} data-testid="payroll-lop-reason" /></Field>
          </div>
          <FormError message={errors.lopForm} />
          <div className="stf-actions">
            <button type="button" className="legacy-btn legacy-btn-success" disabled={Boolean(saving)} onClick={() => saveLop(false)} data-testid="payroll-lop-save"><Icon className="ti ti-check" /> {saving === 'lop' ? 'Saving…' : 'Set Loss of Pay'}</button>
            {line.lopDaysOverride !== null ? <button type="button" className="legacy-btn legacy-btn-default" disabled={Boolean(saving)} onClick={() => saveLop(true)} data-testid="payroll-lop-clear"><Icon className="ti ti-reload" /> Follow Attendance Again</button> : null}
          </div>
        </Section>
      ) : (line.lopDaysOverride !== null ? <p className="rf-note"><Icon className="ti ti-pencil" /> <span>Loss of pay was set by hand to {line.lopDaysOverride} days (attendance says {line.lopDaysComputed}): {line.lopOverrideReason}</span></p> : null)}

      <Section icon="ti-plus" title="One-off additions and deductions">
        {line.adjustments.length ? (
          <ul className="stf-list" data-testid="payroll-adjustments">
            {line.adjustments.map((x) => (
              <li key={x.id}>
                <span><strong>{x.label}</strong> <small>{x.reason}</small><small>{byName(x.by)} · {fmtMoment(x.at)}</small></span>
                <span style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                  <span className={`stf-amount ${x.kind === 'deduction' ? 'stf-bad' : 'stf-good'}`}>{x.kind === 'deduction' ? '-' : '+'} {formatMoney(x.amount, { currency: x.currency })}</span>
                  {editable ? <button type="button" className="stf-link" disabled={Boolean(saving)} onClick={() => removeItem(x)}>Remove</button> : null}
                </span>
              </li>
            ))}
          </ul>
        ) : <p className="stf-hint">None on this line.</p>}
        {editable ? (
          <form onSubmit={addItem} noValidate className="stf-section">
            <div className="stf-grid">
              <Field label="Kind" required>
                <Select className="float-control" value={item.kind} disabled={Boolean(saving)} onChange={(event) => setItem((c) => ({ ...c, kind: event.target.value }))} aria-label="Kind">
                  <option value="addition">Addition (bonus, arrears, reimbursement)</option>
                  <option value="deduction">Deduction (advance, penalty)</option>
                </Select>
              </Field>
              <Field label="Name" required error={errors.label}><input type="text" className="float-control" maxLength={80} value={item.label} disabled={Boolean(saving)} onChange={(event) => setItem((c) => ({ ...c, label: event.target.value }))} data-testid="payroll-item-label" /></Field>
              <Field label={`Amount (${currencySymbol()})`} required error={errors.amount}><input type="text" inputMode="decimal" className="float-control" value={item.amount} disabled={Boolean(saving)} onChange={(event) => setItem((c) => ({ ...c, amount: event.target.value }))} data-testid="payroll-item-amount" /></Field>
              <Field label="Reason" required error={errors.reason}><input type="text" className="float-control" maxLength={NOTE_MAX} value={item.reason} disabled={Boolean(saving)} onChange={(event) => setItem((c) => ({ ...c, reason: event.target.value }))} data-testid="payroll-item-reason" /></Field>
            </div>
            <FormError message={errors.itemForm} />
            <div className="stf-actions"><button type="submit" className="legacy-btn legacy-btn-success" disabled={Boolean(saving)} data-testid="payroll-item-save"><Icon className="ti ti-plus" /> {saving === 'item' ? 'Adding…' : 'Add Item'}</button></div>
          </form>
        ) : null}
      </Section>

      {['approved', 'paying', 'paid'].includes(run.status) ? (
        <Section icon="ti-wallet" title="Payment">
          <dl className="rf-summary" data-testid="payroll-line-payment">
            <div><dt>Status</dt><dd><Pill meta={PAY_STATUS[line.payStatus]} /></dd></div>
            <div><dt>{line.payStatus === 'paid' || line.payStatus === 'processing' ? 'Paid to' : 'Account now'}</dt><dd>{payTo(line)}</dd></div>
            {line.payVia && line.payVia !== 'none' ? <div><dt>Through</dt><dd>{line.payVia === 'gateway' ? `Gateway${line.gatewayMode ? ` (${line.gatewayMode})` : ''}` : `By hand${line.paymentMethod ? `, ${line.paymentMethod}` : ''}`}</dd></div> : null}
            {line.gatewayPayoutId ? <div><dt>Payout ID</dt><dd>{line.gatewayPayoutId}</dd></div> : null}
            {line.utr || line.paymentReference ? <div><dt>{line.utr ? 'UTR' : 'Reference'}</dt><dd>{line.utr || line.paymentReference}</dd></div> : null}
            {line.paidAt ? <div><dt>Paid on</dt><dd>{fmtMoment(line.paidAt)}{line.paidBy ? ` by ${byName(line.paidBy)}` : ''}</dd></div> : null}
            {line.attempts ? <div><dt>Failed attempts</dt><dd>{line.attempts}</dd></div> : null}
            {line.gatewayError ? <div className="is-wide"><dt>Last gateway answer</dt><dd className="stf-bad" style={{ fontWeight: 400 }}>{line.gatewayError}</dd></div> : null}
          </dl>
        </Section>
      ) : null}
    </Drawer>
  );
}

function DecisionDrawer({ run, title, action, onClose, onSaved }) {
  const approve = action === 'approve';
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const submitOnce = useSubmitOnce();

  function submit(event) {
    event.preventDefault();
    submitOnce(save);
  }

  async function save(idempotencyKey) {
    if (!approve && note.trim().length < 3) { setErrors({ note: 'Say what has to change.' }); return; }
    setSaving(true);
    setErrors({});
    try {
      onSaved(await payrollRunAction(run.id, action, { note: note.trim() || null }, { idempotencyKey }));
    } catch (err) {
      setErrors({ ...apiFieldErrors(err), form: apiError(err, 'Could not save the decision.').message });
      setSaving(false);
      throw err;
    }
  }

  return (
    <Drawer icon={approve ? 'ti-check' : 'ti-back-left'} title={approve ? 'Approve Payroll Run' : 'Send Run Back'} busy={saving} onClose={onClose} onSubmit={submit}
      footer={(
        <>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" className={`legacy-btn ${approve ? 'legacy-btn-success' : 'legacy-btn-danger'}`} disabled={saving} data-testid="payroll-decision-save"><Icon className={`ti ${approve ? 'ti-check' : 'ti-back-left'}`} /> {saving ? 'Saving…' : (approve ? 'Approve Run' : 'Send Back')}</button>
        </>
      )}>
      <dl className="rf-summary">
        <div className="is-wide"><dt>Run</dt><dd>{title} (#{run.id})</dd></div>
        <div><dt>Staff</dt><dd>{run.staffCount}</dd></div>
        <div><dt>Net pay</dt><dd className="rf-amount">{formatMoney(run.netTotal, { currency: run.currency })}</dd></div>
        <div><dt>Earnings</dt><dd>{formatMoney(run.grossTotal, { currency: run.currency })}</dd></div>
        <div><dt>Deductions</dt><dd>{formatMoney(run.deductionTotal, { currency: run.currency })}</dd></div>
        <div className="is-wide"><dt>Submitted by</dt><dd style={{ fontWeight: 400 }}>{run.submittedBy?.name || 'someone'} on {fmtMoment(run.submittedAt)}</dd></div>
      </dl>
      <Field label={approve ? 'Note (optional)' : 'What Has to Change'} required={!approve} error={errors.note}><textarea className="float-control" maxLength={NOTE_MAX} value={note} disabled={saving} onChange={(event) => setNote(event.target.value)} autoFocus /></Field>
      <p className="rf-note"><Icon className="ti ti-info-alt" /> <span>{approve ? 'An approved run is fixed: its amounts no longer change, and each line can be paid.' : 'The run becomes a draft again so it can be corrected and submitted once more.'}</span></p>
      <FormError message={errors.form} />
    </Drawer>
  );
}

function MarkPaidDrawer({ line, methods, onClose, onSaved }) {
  const [form, setForm] = useState({ paymentMethod: methods[0] || 'Bank Transfer', paymentReference: '' });
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const submitOnce = useSubmitOnce();

  function submit(event) {
    event.preventDefault();
    submitOnce(save);
  }

  async function save(idempotencyKey) {
    if (form.paymentMethod !== 'Cash' && form.paymentReference.trim().length < 3) { setErrors({ paymentReference: 'Enter the UTR, cheque number or other reference.' }); return; }
    setSaving(true);
    setErrors({});
    try {
      onSaved(await markPayrollLinePaid(line.id, { paymentMethod: form.paymentMethod, paymentReference: form.paymentReference.trim() || null }, { idempotencyKey }));
    } catch (err) {
      setErrors({ ...apiFieldErrors(err), form: apiError(err, 'Could not mark the line paid.').message });
      setSaving(false);
      throw err;
    }
  }

  return (
    <Drawer icon="ti-check" title="Mark Salary Paid" busy={saving} onClose={onClose} onSubmit={submit}
      footer={(
        <>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" className="legacy-btn legacy-btn-success" disabled={saving} data-testid="payroll-mark-paid-save"><Icon className="ti ti-check" /> {saving ? 'Saving…' : 'Mark Paid'}</button>
        </>
      )}>
      <dl className="rf-summary">
        <div><dt>Staff member</dt><dd>{line.staff.name}</dd></div>
        <div><dt>Net pay</dt><dd className="rf-amount">{formatMoney(line.netPay, { currency: line.currency })}</dd></div>
      </dl>
      <Field label="Paid By" required error={errors.paymentMethod}>
        <Select className="float-control" value={form.paymentMethod} disabled={saving} onChange={(event) => setForm((c) => ({ ...c, paymentMethod: event.target.value }))} aria-label="Paid by">
          {methods.map((method) => <option key={method} value={method}>{method}</option>)}
        </Select>
      </Field>
      <Field label={form.paymentMethod === 'Cash' ? 'Reference (optional)' : 'Reference'} required={form.paymentMethod !== 'Cash'} error={errors.paymentReference}><input type="text" className="float-control" maxLength={REFERENCE_MAX} value={form.paymentReference} disabled={saving} onChange={(event) => setForm((c) => ({ ...c, paymentReference: event.target.value }))} /></Field>
      <p className="rf-note is-warning"><Icon className="ti ti-alert" /> <span>Use this only for money that was paid outside the console. No money is sent, and the line cannot be paid through the gateway afterwards.</span></p>
      <FormError message={errors.form} />
    </Drawer>
  );
}

function AddStaffDrawer({ run, onClose, onSaved }) {
  const [staff, setStaff] = useState(null);
  const [staffId, setStaffId] = useState('');
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const submitOnce = useSubmitOnce();
  const onRun = useMemo(() => new Set((run.lines || []).map((line) => line.staff.id)), [run.lines]);

  useEffect(() => {
    const controller = new AbortController();
    listStaff({ status: 'all', perPage: 200 }, { signal: controller.signal }).then((data) => setStaff(data.rows))
      .catch((err) => { if (!controller.signal.aborted) setErrors({ form: apiError(err, 'Could not load the staff.').message }); });
    return () => controller.abort();
  }, []);

  function submit(event) {
    event.preventDefault();
    submitOnce(save);
  }

  async function save(idempotencyKey) {
    if (!staffId) { setErrors({ staffId: 'Choose a staff member.' }); return; }
    setSaving(true);
    setErrors({});
    try {
      await addPayrollLine(run.id, Number(staffId), { idempotencyKey });
      onSaved(staff.find((s) => s.id === Number(staffId))?.name || 'Staff member');
    } catch (err) {
      setErrors({ ...apiFieldErrors(err), form: apiError(err, 'Could not add the staff member.').message });
      setSaving(false);
      throw err;
    }
  }

  const choices = (staff || []).filter((s) => !onRun.has(s.id));
  return (
    <Drawer icon="ti-plus" title="Add Staff to Run" busy={saving} onClose={onClose} onSubmit={submit}
      footer={(
        <>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" className="legacy-btn legacy-btn-success" disabled={saving || !staff} data-testid="payroll-add-staff-save"><Icon className="ti ti-check" /> {saving ? 'Adding…' : 'Add to Run'}</button>
        </>
      )}>
      <Field label="Staff Member" required error={errors.staffId} hint="Someone already on another run of this month, or without a salary, is refused.">
        <Select className="float-control" value={staffId} disabled={saving || !staff} onChange={(event) => setStaffId(event.target.value)} aria-label="Staff member">
          <option value="">{staff ? 'Choose a staff member' : 'Loading…'}</option>
          {choices.map((s) => <option key={s.id} value={s.id}>{s.name}{s.staffCode ? ` (${s.staffCode})` : ''}{s.active ? '' : ', inactive'}</option>)}
        </Select>
      </Field>
      <FormError message={errors.form} />
    </Drawer>
  );
}
