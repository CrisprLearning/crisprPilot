import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import HeaderActions from '../components/HeaderActions';
import Icon from '../components/Icon';
import SelectDropdown from '../components/SelectDropdown';
import { confirmDialog } from '../components/DialogHost';
import { Drawer, Field, FormError, LoadError, Pill, RowMenu, SkeletonRows, StatCard, StatRow, fmtDate, fmtMoment, todayInstitute } from '../components/staff/StaffKit';
import { apiError, apiFieldErrors, newIdempotencyKey } from '../lib/api';
import {
  ITEM_STATUS, RUN_STATE, TREND_TONE, createReportRun, fmtMarks, monthStart, periodName, deleteReportRun, getReportRun, listReportBatches, listReportRuns, listReportTests,
  processReportRun, publishReports, regenerateReports, unpublishReports,
} from '../lib/progressReportsApi';
import useSubmitOnce from '../lib/useSubmitOnce';
import { useToast } from '../lib/toast';
import './OrdersPage.css';
import './ProgressReportsPage.css';

// Academics → Progress Reports. A class teacher (for their own class), an
// admin or a super admin makes a set of reports for a batch and a period: the
// server takes a snapshot of the tests and attendance and draws one PDF per
// student, uploaded to the file CDN. Nothing is visible to the students until
// the reports are published; then the student and parent apps list them.
//
//   no ?batch           the batches, with their latest set of reports
//   ?batch=ID           the batch's sets of reports
//   ?batch=ID&run=ID    one set: each student's report, publish / take back

const idOf = (value) => (/^\d+$/.test(value || '') ? Number(value) : null);

export default function ProgressReportsPage() {
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const batchId = idOf(params.get('batch'));
  const runId = batchId ? idOf(params.get('run')) : null;

  const go = useCallback((batch, run) => {
    setParams((cur) => {
      const next = new URLSearchParams(cur);
      if (batch) next.set('batch', String(batch)); else next.delete('batch');
      if (batch && run) next.set('run', String(run)); else next.delete('run');
      return next;
    });
  }, [setParams]);

  return (
    <section className="progress-reports-page orders-page refunds-page stf-page data-table-page">
      {runId ? <RunView key={runId} batchId={batchId} runId={runId} go={go} toast={toast} />
        : batchId ? <BatchView key={batchId} batchId={batchId} go={go} toast={toast} />
          : <BatchList go={go} />}
    </section>
  );
}

// ── The batches ──────────────────────────────────────────────────────────────

let batchCache = null;

function useBatches() {
  const [batches, setBatches] = useState(batchCache);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let alive = true;
    listReportBatches()
      .then((rows) => { batchCache = rows; if (alive) { setBatches(rows); setError(''); } })
      .catch((err) => { if (alive) setError(apiError(err, 'Could not load the batches.').message); });
    return () => { alive = false; };
  }, [reload]);
  return { batches, error, retry: () => setReload((n) => n + 1) };
}

function BatchList({ go }) {
  const { batches, error, retry } = useBatches();
  const [search, setSearch] = useState('');
  const [showAll, setShowAll] = useState(false);

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (batches || []).filter((b) => (showAll || b.status === 'active')
      && (!q || `${b.name} ${b.locationName || ''}`.toLowerCase().includes(q)));
  }, [batches, search, showAll]);
  const counts = useMemo(() => {
    const active = (batches || []).filter((b) => b.status === 'active');
    return {
      active: active.length,
      students: active.reduce((sum, b) => sum + b.students, 0),
      withReports: active.filter((b) => b.latestRun).length,
      published: active.filter((b) => b.latestRun?.published).length,
    };
  }, [batches]);

  return (
    <>
      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="ti ti-bar-chart" /></span>
          <div>
            <h2>Progress Reports</h2>
            <p>A PDF report for each student of a batch: test scores against the class, subject-wise progress, test-taking habits and attendance. Students and parents see a report once it is published.</p>
          </div>
        </div>
      </div>

      <StatRow>
        <StatCard icon="ti-layers" tone="indigo" value={batches ? counts.active : '…'} label="Active batches" />
        <StatCard icon="ti-user" tone="teal" value={batches ? counts.students : '…'} label="Students in them" />
        <StatCard icon="ti-file" tone="orange" value={batches ? counts.withReports : '…'} label="With reports" sub="at least one set made" />
        <StatCard icon="ti-check" tone="green" value={batches ? counts.published : '…'} label="Latest set published" />
      </StatRow>

      <div className="filter-bar payments-filter-bar">
        <div className="search-wrapper">
          <Icon className={`ti ${search ? 'ti-close' : 'ti-search'}`} onClick={() => setSearch('')} />
          <input type="text" className="search-input" placeholder="Search by batch or centre..." value={search} maxLength={80} onChange={(event) => setSearch(event.target.value)} aria-label="Search batches" />
        </div>
        <label className="pr-check"><input type="checkbox" checked={showAll} onChange={(event) => setShowAll(event.target.checked)} /> Show frozen and archived batches</label>
      </div>

      {error && !batches ? <LoadError title="Could Not Load the Batches" message={error} onRetry={retry} /> : null}
      {!error || batches ? (
        rows.length || !batches ? (
          <div className="students-table-container">
            <table className={`students-table ${!batches ? 'thead-loading' : ''}`} data-testid="pr-batches-table">
              <thead><tr><th>Batch</th><th>Centre</th><th className="stf-num">Students</th><th>Latest Reports</th><th className="actions-column">Actions</th></tr></thead>
              {!batches ? <SkeletonRows columns={5} /> : (
                <tbody>
                  {rows.map((b) => (
                    <tr key={b.id} data-testid={`pr-batch-${b.id}`}>
                      <td>
                        <button type="button" className="name-link" onClick={() => go(b.id)}>{b.name}</button>
                        <div className="profile-subtext">{[b.type === 'offline' ? 'Offline' : b.type === 'hybrid' ? 'Hybrid' : 'Online', b.status !== 'active' ? (b.status === 'frozen' ? 'Frozen' : 'Archived') : null, b.startDate ? `from ${fmtDate(b.startDate)}` : null].filter(Boolean).join(' · ')}</div>
                      </td>
                      <td>{b.locationName || <span className="profile-subtext">-</span>}</td>
                      <td className="stf-num">{b.students}</td>
                      <td>
                        {b.latestRun ? (
                          <>
                            <button type="button" className="name-link pr-link-plain" onClick={() => go(b.id, b.latestRun.id)}>{b.latestRun.title}</button>
                            <div className="profile-subtext">{fmtMoment(b.latestRun.createdAt)} · {b.latestRun.published ? 'published' : 'not published'}</div>
                          </>
                        ) : <span className="profile-subtext">None yet</span>}
                      </td>
                      <td className="actions-column"><div className="rf-row-actions"><button type="button" className="legacy-btn legacy-btn-default" onClick={() => go(b.id)}><Icon className="ti ti-eye" /> Open</button></div></td>
                    </tr>
                  ))}
                </tbody>
              )}
            </table>
          </div>
        ) : (
          <div className="empty-state"><Icon className="ti ti-layers" /><h4>No Batches</h4><p>{search ? 'No batch matches the search.' : 'There is no batch you can make reports for.'}</p></div>
        )
      ) : null}
    </>
  );
}

function BatchPicker({ batchId, go }) {
  const { batches } = useBatches();
  const options = useMemo(() => (batches || []).map((b) => ({ value: String(b.id), label: b.name, meta: [b.locationName, `${b.students} students`, b.status !== 'active' ? b.status : null].filter(Boolean).join(' · ') })), [batches]);
  if (!batches || batches.length < 2) return null;
  return (
    <div className="pr-picker">
      <SelectDropdown value={String(batchId)} onChange={(value) => { if (value) go(Number(value)); }} options={options} placeholder="Select batch" ariaLabel="Batch" searchable />
    </div>
  );
}

// ── One batch: its sets of reports ───────────────────────────────────────────

function BatchView({ batchId, go, toast }) {
  const { batches } = useBatches();
  const batch = (batches || []).find((b) => b.id === batchId);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    let alive = true;
    listReportRuns(batchId)
      .then((answer) => { if (alive) { setData(answer); setError(''); } })
      .catch((err) => { if (alive) setError(apiError(err, 'Could not load the progress reports of the batch.').message); });
    return () => { alive = false; };
  }, [batchId, reload]);

  const runs = data?.runs || [];
  return (
    <>
      <div className="page-header-section">
        <div className="page-header-title-group">
          <button type="button" className="page-back-button" onClick={() => go(null)} aria-label="Back to all batches" title="All batches"><Icon className="ti ti-arrow-left" /></button>
          <span className="page-header-icon-box"><Icon className="ti ti-bar-chart" /></span>
          <div>
            <h2 data-testid="pr-batch-title">{batch?.name || 'Progress Reports'}</h2>
            <p>{batch ? `${batch.students} current students${batch.locationName ? ` · ${batch.locationName}` : ''}. ` : ''}Each set covers a period and the tests chosen for it. Publish a set once you have checked a few reports.</p>
          </div>
        </div>
        <div className="pr-head-tools">
          <BatchPicker batchId={batchId} go={go} />
          <HeaderActions actions={[
            data?.canManage && { key: 'new', icon: 'ti-plus', label: <span data-testid="pr-new">Generate Reports</span>, note: 'A report for every student, for a period', onSelect: () => setCreating(true) },
          ]} />
        </div>
      </div>

      {error && !data ? <LoadError title="Could Not Load the Reports" message={error} onRetry={() => setReload((n) => n + 1)} /> : null}
      {!data && !error ? <div className="co-drawer-state"><Icon className="ti ti-reload co-spin" /> Loading…</div> : null}
      {data && runs.length ? (
        <div className="students-table-container">
          <table className="students-table" data-testid="pr-runs-table">
            <thead><tr><th>Report</th><th>Period</th><th className="stf-num">Tests</th><th className="stf-num">Students</th><th>Status</th><th>Made</th><th className="actions-column">Actions</th></tr></thead>
            <tbody>
              {runs.map((run) => (
                <tr key={run.id} data-testid={`pr-run-${run.id}`}>
                  <td>
                    <button type="button" className="name-link" onClick={() => go(batchId, run.id)}>{run.title}</button>
                    {/* Made from a student's Student 360 page. */}
                    {run.forCandidateId ? <small className="pr-single"> · one student, from <a href={`/student-360?id=${run.forCandidateId}`}>Student 360</a></small> : null}
                  </td>
                  <td className="stf-nowrap">{fmtDate(run.periodFrom)} – {fmtDate(run.periodTo)}</td>
                  <td className="stf-num">{run.testCount}</td>
                  <td className="stf-num">{run.counts.total}{run.counts.failed ? <div className="profile-subtext stf-bad">{run.counts.failed} failed</div> : null}</td>
                  <td><Pill meta={RUN_STATE[run.state]}>{run.state === 'partly_published' ? `${run.counts.published} of ${run.counts.generated} published` : null}</Pill></td>
                  <td>{fmtMoment(run.createdAt)}<div className="profile-subtext">{run.createdBy ? `by ${run.createdBy}` : ''}</div></td>
                  <td className="actions-column"><div className="rf-row-actions"><button type="button" className="legacy-btn legacy-btn-default" onClick={() => go(batchId, run.id)}><Icon className="ti ti-eye" /> Open</button></div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {data && !runs.length ? (
        <div className="empty-state">
          <Icon className="ti ti-bar-chart" />
          <h4>No Progress Reports Yet</h4>
          <p>Make a report for every student of the batch from the tests and attendance of a period.</p>
          {data.canManage ? <button type="button" className="legacy-btn legacy-btn-success" onClick={() => setCreating(true)}>Generate Reports</button> : null}
        </div>
      ) : null}

      {creating ? (
        <NewRunDrawer batch={batch} batchId={batchId} onClose={() => setCreating(false)} onSaved={(run) => {
          setCreating(false);
          batchCache = null;
          toast('success', 'Generating Reports', `${run.counts.total} reports are being made. You can leave this page: they keep being made.`);
          go(batchId, run.id);
        }} />
      ) : null}
    </>
  );
}

// ── Making a set ─────────────────────────────────────────────────────────────

function NewRunDrawer({ batch, batchId, onClose, onSaved }) {
  const today = todayInstitute();
  const defaultFrom = useMemo(() => {
    const from = monthStart(today, 5);
    return batch?.startDate && batch.startDate > from && batch.startDate <= today ? batch.startDate : from;
  }, [batch, today]);
  const [from, setFrom] = useState(defaultFrom);
  const [to, setTo] = useState(today);
  const [title, setTitle] = useState(`Progress Report : ${periodName(defaultFrom, today)}`);
  const [titleTouched, setTitleTouched] = useState(false);
  const [tests, setTests] = useState(null);
  const [testsError, setTestsError] = useState('');
  const [chosen, setChosen] = useState(() => new Set());
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const submitOnce = useSubmitOnce();

  useEffect(() => { if (!titleTouched) setTitle(`Progress Report : ${periodName(from, to)}`); }, [from, to, titleTouched]);

  useEffect(() => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || from > to || to > today) { setTests(null); return undefined; }
    let alive = true;
    setTests(null);
    setTestsError('');
    const timer = window.setTimeout(() => {
      listReportTests(batchId, from, to)
        .then((rows) => { if (!alive) return; setTests(rows); setChosen(new Set(rows.filter((t) => t.suggested).map((t) => t.key))); })
        .catch((err) => { if (alive) setTestsError(apiError(err, 'Could not load the tests of the period.').message); });
    }, 300);
    return () => { alive = false; window.clearTimeout(timer); };
  }, [batchId, from, to, today]);

  const toggle = (key) => setChosen((cur) => { const next = new Set(cur); if (next.has(key)) next.delete(key); else next.add(key); return next; });
  const periodError = from && to && from > to ? 'The period ends before it starts.' : (to > today ? 'The period cannot end after today.' : '');

  async function save(idempotencyKey) {
    const problems = {};
    if (!title.trim()) problems.title = 'Give the reports a title.';
    if (periodError) problems.periodTo = periodError;
    if (Object.keys(problems).length) { setErrors(problems); return; }
    setSaving(true);
    setErrors({});
    try {
      // Every test of the period when all are ticked, so a test finished later in the day is not left out.
      const all = tests && chosen.size === tests.length;
      onSaved(await createReportRun(batchId, { title: title.trim(), periodFrom: from, periodTo: to, tests: all ? null : [...chosen] }, { idempotencyKey }));
    } catch (err) {
      setErrors({ ...apiFieldErrors(err), form: apiError(err, 'Could not start the reports.').message });
      setSaving(false);
      throw err;
    }
  }

  const noneChosen = tests && tests.length > 0 && chosen.size === 0;
  return (
    <Drawer icon="ti-bar-chart" title="Generate Progress Reports" wide busy={saving} onClose={onClose} onSubmit={(event) => { event.preventDefault(); submitOnce(save); }}
      footer={(
        <>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" className="legacy-btn legacy-btn-success" disabled={saving || !tests || noneChosen} data-testid="pr-new-save"><Icon className="ti ti-check" /> {saving ? 'Starting…' : `Generate ${batch ? `${batch.students} ` : ''}Reports`}</button>
        </>
      )}>
      <div className="pr-form-row">
        <Field label="From" required error={errors.periodFrom}><input type="date" className="float-control" value={from} max={today} disabled={saving} onChange={(event) => setFrom(event.target.value)} data-testid="pr-new-from" /></Field>
        <Field label="To" required error={errors.periodTo || periodError}><input type="date" className="float-control" value={to} max={today} disabled={saving} onChange={(event) => setTo(event.target.value)} data-testid="pr-new-to" /></Field>
      </div>
      <Field label="Title" required error={errors.title} hint="Students and parents see this title."><input type="text" className="float-control" value={title} maxLength={120} disabled={saving} onChange={(event) => { setTitle(event.target.value); setTitleTouched(true); }} data-testid="pr-new-title" /></Field>

      <div className="pr-tests-head">
        <strong>Tests to include</strong>
        {tests?.length ? (
          <span>
            <button type="button" className="payments-clear-btn" onClick={() => setChosen(new Set(tests.map((t) => t.key)))} disabled={saving}>All</button>
            <button type="button" className="payments-clear-btn" onClick={() => setChosen(new Set(tests.filter((t) => t.suggested).map((t) => t.key)))} disabled={saving}>Class tests</button>
            <button type="button" className="payments-clear-btn" onClick={() => setChosen(new Set())} disabled={saving}>None</button>
          </span>
        ) : null}
      </div>
      {!tests && !testsError && !periodError ? <div className="co-drawer-state"><Icon className="ti ti-reload co-spin" /> Finding the tests of the period…</div> : null}
      {testsError ? <FormError message={testsError} /> : null}
      {tests && !tests.length ? <p className="rf-note is-warning"><Icon className="ti ti-info-alt" /> <span>No student of the batch finished a test in this period. Each report will show attendance only.</span></p> : null}
      {tests?.length ? (
        <>
          <p className="stf-hint">Ticked: the tests at least a quarter of the class took. A student who missed one is shown as having missed it. Each student counts their first attempt of a test.</p>
          <ul className="pr-tests" data-testid="pr-new-tests">
            {tests.map((t) => (
              <li key={t.key}>
                <label className={chosen.has(t.key) ? 'is-on' : ''}>
                  <input type="checkbox" checked={chosen.has(t.key)} disabled={saving} onChange={() => toggle(t.key)} />
                  <span className="pr-test-main"><strong>{t.title}</strong><small>{fmtDate(t.date)} · {t.type === 'quiz' ? 'Quiz' : 'Exam'} · {t.subjects?.length ? t.subjects.join(', ') : 'no subjects'}</small></span>
                  <span className="pr-test-side"><span><strong>{t.takers}</strong> took it</span><small>avg {fmtMarks(t.average)} / {fmtMarks(t.max)}</small></span>
                </label>
              </li>
            ))}
          </ul>
          {noneChosen ? <p className="rf-note is-error"><Icon className="ti ti-alert" /> <span>Tick at least one test.</span></p> : null}
        </>
      ) : null}
      <p className="rf-note"><Icon className="ti ti-info-alt" /> <span>The figures are read once, now, so every report of the set agrees. Attendance is counted from each student's joining day, holidays left out. Nothing is shown to students until you publish.</span></p>
      <FormError message={errors.form} />
    </Drawer>
  );
}

// ── One set of reports ───────────────────────────────────────────────────────

function RunView({ batchId, runId, go, toast }) {
  const [run, setRun] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [selected, setSelected] = useState(() => new Set());
  const [filter, setFilter] = useState('all');
  const working = useRef(false);
  const alive = useRef(true);
  const keys = useRef({});

  const load = useCallback(async () => {
    try {
      const answer = await getReportRun(runId);
      if (alive.current) { setRun(answer); setError(''); }
      return answer;
    } catch (err) {
      if (alive.current) setError(apiError(err, 'Could not load the reports.').message);
      return null;
    }
  }, [runId]);

  useEffect(() => { alive.current = true; load(); return () => { alive.current = false; }; }, [load]);

  // While reports wait, make them: the server's queue does too, and each
  // report is claimed before it is made, so none is made twice. Without the
  // permission to make reports, just watch.
  const generating = run?.state === 'generating';
  const canManage = Boolean(run?.canManage);
  useEffect(() => {
    if (!generating) return undefined;
    let stop = false;
    (async () => {
      let failures = 0;
      while (!stop && alive.current) {
        try {
          if (canManage) {
            const step = await processReportRun(runId);
            failures = 0;
            const answer = await load();
            if (!step.remaining || answer?.state !== 'generating') break;
            if (!step.processed) await new Promise((r) => { window.setTimeout(r, 3000); });
          } else {
            await new Promise((r) => { window.setTimeout(r, 4000); });
            const answer = await load();
            if (answer?.state !== 'generating') break;
          }
        } catch {
          failures += 1;
          if (failures > 3) break;
          await new Promise((r) => { window.setTimeout(r, 4000); });
        }
      }
    })();
    return () => { stop = true; };
  }, [generating, canManage, runId, load]);

  const items = run?.items || [];
  const shown = useMemo(() => items.filter((item) => {
    if (filter === 'failed') return item.status === 'failed';
    if (filter === 'unpublished') return item.status === 'generated' && !item.published;
    if (filter === 'published') return item.published;
    return true;
  }), [items, filter]);

  async function ask(options) {
    if (working.current) return false;
    return confirmDialog(options);
  }

  async function act(name, fn, { success, failure }) {
    if (working.current) return;
    working.current = true;
    setBusy(name);
    if (!keys.current[name]) keys.current[name] = newIdempotencyKey();
    try {
      const result = await fn(keys.current[name]);
      delete keys.current[name];
      if (result && result.items) setRun(result);
      if (success) { const [title, message] = success(result); toast('success', title, message); }
      setSelected(new Set());
    } catch (err) {
      if (err?.response) delete keys.current[name];
      toast('error', failure, apiError(err, 'The request did not go through.').message);
    } finally {
      await load();
      working.current = false;
      setBusy('');
    }
  }

  if (error && !run) {
    return (
      <>
        <div className="stf-back-row"><button type="button" className="payments-clear-btn" onClick={() => go(batchId)}><Icon className="ti ti-arrow-left" /> All reports of the batch</button></div>
        <LoadError title="Could Not Load the Reports" message={error} onRetry={load} />
      </>
    );
  }
  if (!run) return <div className="co-drawer-state"><Icon className="ti ti-reload co-spin" /> Loading the reports…</div>;

  const c = run.counts;
  const picked = items.filter((item) => selected.has(item.id));
  const pickedReady = picked.filter((item) => item.status === 'generated' && !item.published);
  const pickedPublished = picked.filter((item) => item.published);
  const unpublished = items.filter((item) => item.status === 'generated' && !item.published);
  const scope = (list) => (list.length === 1 ? list[0].name : `${list.length} students`);

  async function publish(list) {
    const target = list || unpublished;
    if (!target.length) return;
    const ok = await ask({
      title: `Publish ${list ? scope(target) : `${target.length} reports`}?`,
      message: `${run.title}. ${target.length === 1 ? 'The student and their parents' : 'The students and their parents'} will see the report in the app.${c.failed && !list ? ` ${c.failed} report${c.failed === 1 ? '' : 's'} that failed ${c.failed === 1 ? 'is' : 'are'} left out.` : ''} You can take a report back later.`,
      confirmLabel: 'Publish',
    });
    if (!ok) return;
    await act('publish', (key) => publishReports(run.id, list ? target.map((i) => i.id) : null, { idempotencyKey: key }), {
      success: (result) => ['Reports Published', `${result.result?.published ?? target.length} published.`],
      failure: 'Could Not Publish',
    });
  }

  async function unpublish(list) {
    const target = list || items.filter((item) => item.published);
    if (!target.length) return;
    const ok = await ask({ title: `Take back ${list ? scope(target) : 'every published report'}?`, message: 'Students and parents will no longer see the report. You can publish it again.', confirmLabel: 'Take Back', danger: true });
    if (!ok) return;
    await act('unpublish', (key) => unpublishReports(run.id, list ? target.map((i) => i.id) : null, { idempotencyKey: key }), {
      success: () => ['Reports Taken Back', `${scope(target)} no longer see${target.length === 1 ? 's' : ''} the report.`],
      failure: 'Could Not Take Back',
    });
  }

  async function regenerate(list) {
    const target = list || items.filter((item) => item.status === 'failed');
    if (!target.length) return;
    const replacing = target.filter((item) => item.published).length;
    if (list && replacing) {
      const ok = await ask({ title: `Make ${scope(target)}'s report again?`, message: 'The report is drawn again from the same figures. A published report is replaced: the student sees the new file.', confirmLabel: 'Make Again' });
      if (!ok) return;
    }
    await act('regenerate', (key) => regenerateReports(run.id, list ? target.map((i) => i.id) : null, { idempotencyKey: key }), {
      success: () => ['Making Reports Again', `${scope(target)}.`],
      failure: 'Could Not Make the Reports Again',
    });
  }

  async function remove() {
    const ok = await ask({
      title: 'Delete this set of reports?',
      message: `${run.title}: ${c.total} reports.${c.published ? ` ${c.published} published report${c.published === 1 ? ' is' : 's are'} taken back from the students and parents.` : ''} The files are deleted. This cannot be undone.`,
      confirmLabel: 'Delete Reports',
      danger: true,
    });
    if (!ok || working.current) return;
    working.current = true;
    setBusy('delete');
    try {
      await deleteReportRun(run.id, { idempotencyKey: newIdempotencyKey() });
      batchCache = null;
      toast('success', 'Reports Deleted', run.title);
      go(batchId);
    } catch (err) {
      toast('error', 'Could Not Delete', apiError(err, 'The request did not go through.').message);
      working.current = false;
      setBusy('');
    }
  }

  const done = c.generated + c.failed;
  const allShownSelected = shown.length > 0 && shown.every((item) => selected.has(item.id));
  const toggleAll = () => setSelected((cur) => {
    const next = new Set(cur);
    if (allShownSelected) shown.forEach((item) => next.delete(item.id)); else shown.forEach((item) => next.add(item.id));
    return next;
  });
  const toggle = (id) => setSelected((cur) => { const next = new Set(cur); if (next.has(id)) next.delete(id); else next.add(id); return next; });

  return (
    <>
      <div className="page-header-section">
        <div className="page-header-title-group">
          <button type="button" className="page-back-button" onClick={() => go(batchId)} disabled={busy === 'delete'} aria-label="Back to the batch's reports" title="All reports of the batch"><Icon className="ti ti-arrow-left" /></button>
          <span className="page-header-icon-box"><Icon className="ti ti-bar-chart" /></span>
          <div>
            <h2 data-testid="pr-run-title">{run.title} <span className="stf-title-pill"><Pill meta={RUN_STATE[run.state]} /></span></h2>
            <p>
              {fmtDate(run.periodFrom)} – {fmtDate(run.periodTo)} · {run.testCount} test{run.testCount === 1 ? '' : 's'}{run.attendanceTracked ? ' · attendance' : ' · no attendance (the batch has no class days)'}.
              {' '}Made by {run.createdBy || 'someone'} on {fmtMoment(run.createdAt)}.{run.publishedAt ? ` Last published ${fmtMoment(run.publishedAt)}.` : ''}
            </p>
          </div>
        </div>
        <HeaderActions label="Report actions" actions={[
          canManage && unpublished.length > 0 && { key: 'publish', icon: 'ti-check', label: <span data-testid="pr-publish-all">{busy === 'publish' ? 'Publishing…' : `Publish ${unpublished.length} Report${unpublished.length === 1 ? '' : 's'}`}</span>, note: 'Students and parents see them', disabled: Boolean(busy) || generating, onSelect: () => publish(null) },
          canManage && c.failed > 0 && { key: 'retry', icon: 'ti-reload', label: <span data-testid="pr-retry-failed">Make {c.failed} Failed Again</span>, disabled: Boolean(busy), onSelect: () => regenerate(null) },
          canManage && c.published > 0 && { key: 'unpublish', icon: 'ti-back-left', label: <span data-testid="pr-unpublish-all">Take Back All</span>, note: 'Hide every published report', disabled: Boolean(busy), onSelect: () => unpublish(null) },
          canManage && { key: 'delete', icon: 'ti-trash', label: <span data-testid="pr-delete">Delete Set</span>, note: 'Take back and delete every report', disabled: Boolean(busy), onSelect: remove },
        ]} />
      </div>

      <StatRow data-testid="pr-run-cards">
        <StatCard icon="ti-user" tone="indigo" value={c.total} label="Students" />
        <StatCard icon="ti-file" tone="teal" value={c.generated} label="Generated" sub={generating ? `${c.waiting + c.generating} still to make` : null} />
        <StatCard icon="ti-close" tone="red" value={c.failed} label="Failed" />
        <StatCard icon="ti-check" tone="green" value={c.published} label="Published" sub={c.generated ? `of ${c.generated}` : null} />
      </StatRow>

      {generating ? (
        <div className="pr-progress" role="status" data-testid="pr-progress">
          <div className="pr-progress-text"><Icon className="ti ti-reload co-spin" /> Making the reports… {done} of {c.total}</div>
          <div className="pr-progress-bar"><span style={{ width: `${c.total ? Math.round((done / c.total) * 100) : 0}%` }} /></div>
        </div>
      ) : null}
      {!generating && c.failed ? <p className="rf-note is-error"><Icon className="ti ti-alert" /> <span>{c.failed} report{c.failed === 1 ? '' : 's'} could not be made. {canManage ? 'Make them again; if it fails again, the reason is shown against the student.' : ''}</span></p> : null}
      {!generating && canManage && unpublished.length && !c.published ? <p className="rf-note"><Icon className="ti ti-info-alt" /> <span>Open a few reports to check them, then publish. Students and parents see nothing until then.</span></p> : null}

      {run.testsIncluded?.length ? (
        <div className="pr-chips" aria-label="Tests in the reports">
          {run.testsIncluded.map((t) => <span key={t.key} className="pr-chip" title={`${t.title}, ${fmtDate(t.date)}: ${t.takers} took it, out of ${t.max}`}><strong>{t.code}</strong> {t.title}</span>)}
        </div>
      ) : null}

      <div className="filter-bar payments-filter-bar pr-run-bar">
        <div className="rf-tabs" role="tablist" aria-label="Show">
          {[['all', `All (${c.total})`], ['unpublished', `Not published (${unpublished.length})`], ['published', `Published (${c.published})`], ['failed', `Failed (${c.failed})`]].map(([value, label]) => (
            <button key={value} type="button" role="tab" aria-selected={filter === value} className={`rf-tab ${filter === value ? 'is-on' : ''}`} onClick={() => setFilter(value)}>{label}</button>
          ))}
        </div>
        {canManage && picked.length ? (
          <div className="pr-bulk" data-testid="pr-bulk">
            <span>{picked.length} selected</span>
            {pickedReady.length ? <button type="button" className="legacy-btn legacy-btn-success" disabled={Boolean(busy) || generating} onClick={() => publish(pickedReady)}><Icon className="ti ti-check" /> Publish {pickedReady.length}</button> : null}
            {pickedPublished.length ? <button type="button" className="legacy-btn legacy-btn-default" disabled={Boolean(busy)} onClick={() => unpublish(pickedPublished)}><Icon className="ti ti-back-left" /> Take Back {pickedPublished.length}</button> : null}
            <button type="button" className="legacy-btn legacy-btn-default" disabled={Boolean(busy)} onClick={() => regenerate(picked)}><Icon className="ti ti-reload" /> Make Again</button>
            <button type="button" className="payments-clear-btn" onClick={() => setSelected(new Set())}><Icon className="ti ti-close" /> Clear</button>
          </div>
        ) : null}
      </div>

      {shown.length ? (
        <div className="students-table-container">
          <table className={`students-table ${busy ? 'co-table-refreshing' : ''}`} data-testid="pr-items-table">
            <thead>
              <tr>
                {canManage ? <th className="pr-check-col"><input type="checkbox" checked={allShownSelected} onChange={toggleAll} aria-label="Select all shown" /></th> : null}
                <th>Student</th><th className="stf-num">Tests</th><th className="stf-num">Latest Score</th><th className="stf-num">Rank</th><th>Trend</th><th className="stf-num">Attendance</th><th>Report</th><th className="actions-column">Actions</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((item) => {
                const s = item.summary || {};
                const status = item.published ? ITEM_STATUS.published : ITEM_STATUS[item.status];
                return (
                  <tr key={item.id} data-testid={`pr-item-${item.candidateId}`}>
                    {canManage ? <td className="pr-check-col"><input type="checkbox" checked={selected.has(item.id)} onChange={() => toggle(item.id)} aria-label={`Select ${item.name}`} /></td> : null}
                    <td>
                      {item.url ? <a className="name-link" href={item.url} target="_blank" rel="noopener noreferrer">{item.name}</a> : <span className="name-link pr-link-plain">{item.name}</span>}
                      <div className="profile-subtext">ID {item.candidateId}</div>
                    </td>
                    <td className="stf-num">{item.summary ? `${s.tests} of ${s.held}` : '-'}</td>
                    <td className="stf-num">{s.latestScore !== null && s.latestScore !== undefined ? `${fmtMarks(s.latestScore)} / ${fmtMarks(s.latestMax)}` : '-'}</td>
                    <td className="stf-num">{s.latestRank ? `${s.latestRank} of ${s.latestOf}` : '-'}</td>
                    <td>{s.trend ? <span className={`pr-trend is-${TREND_TONE[s.trend] || 'muted'}`}>{s.trend}</span> : '-'}</td>
                    <td className="stf-num">{s.attendancePct !== null && s.attendancePct !== undefined ? <>{fmtMarks(s.attendancePct)}%<div className="profile-subtext">{s.attendanceLabel}</div></> : '-'}</td>
                    <td>
                      <Pill meta={status} />
                      {item.status === 'failed' && item.error ? <div className="profile-subtext stf-bad stf-wrap">{item.error}</div> : null}
                      {item.generatedAt && item.status === 'generated' ? <div className="profile-subtext">{fmtMoment(item.generatedAt)}</div> : null}
                    </td>
                    <td className="actions-column">
                      <div className="rf-row-actions">
                        {item.url ? <a className="legacy-btn legacy-btn-default" href={item.url} target="_blank" rel="noopener noreferrer" data-testid={`pr-open-${item.candidateId}`}><Icon className="ti ti-file" /> PDF</a> : null}
                        {canManage ? (
                          <RowMenu label={`Actions for ${item.name}`}>
                            {item.status === 'generated' && !item.published ? <button type="button" role="menuitem" className="kebab-dropdown-item edit-action" disabled={Boolean(busy) || generating} onClick={() => publish([item])}><Icon className="ti ti-check" /> Publish</button> : null}
                            {item.published ? <button type="button" role="menuitem" className="kebab-dropdown-item view-profile" disabled={Boolean(busy)} onClick={() => unpublish([item])}><Icon className="ti ti-back-left" /> Take Back</button> : null}
                            {item.status === 'generated' || item.status === 'failed' ? <button type="button" role="menuitem" className="kebab-dropdown-item view-profile" disabled={Boolean(busy)} onClick={() => regenerate([item])}><Icon className="ti ti-reload" /> Make Again</button> : null}
                          </RowMenu>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="empty-state"><Icon className="ti ti-file" /><h4>Nothing Here</h4><p>No report matches this filter.</p></div>
      )}
    </>
  );
}
