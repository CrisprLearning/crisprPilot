import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import DateInput from '../DatePicker';
import { createPortal } from 'react-dom';
import Icon from '../Icon';
import Select from '../Select';
import { confirmDialog } from '../DialogHost';
import { Drawer, Field, FormError, Pill, fmtDate, todayInstitute } from '../staff/StaffKit';
import { apiError, apiFieldErrors, newIdempotencyKey } from '../../lib/api';
import {
  ITEM_STATUS, createStudentReport, dayBefore, fmtMarks, listReportTests, listStudentReportBatches, listStudentReports,
  monthStart, periodName, processReportRun, publishReports, regenerateReports, unpublishReports,
} from '../../lib/progressReportsApi';
import { getStudentProgressReports } from '../../lib/studentViewApi';
import useSubmitOnce from '../../lib/useSubmitOnce';
import { useToast } from '../../lib/toast';
import '../../pages/ProgressReportsPage.css';
import './StudentProgressReports.css';

// Student 360 → Progress Reports, for staff who work with progress reports
// (progressReports.view / .own.view). Every report made for the student —
// their own and their share of a batch's set — with its state, and for those
// who may (progressReports.manage, or a class teacher for their own class):
// make a report for one batch the student is or was in, publish it, take it
// back, make it again. Reports issued before the console made them (uploaded
// by hand) are listed under them. See crispr-api docs/PROGRESS_REPORTS_API.md.

const LIMIT = 4;

export default function StudentProgressReports({ candidateId, studentName }) {
  const toast = useToast();
  const [reports, setReports] = useState(null);
  const [batches, setBatches] = useState([]);
  const [issued, setIssued] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [creating, setCreating] = useState(false);
  const [all, setAll] = useState(false);
  const alive = useRef(true);
  const working = useRef(false);

  const load = useCallback(async () => {
    try {
      const [mine, theirBatches, cards] = await Promise.all([
        listStudentReports(candidateId),
        listStudentReportBatches(candidateId),
        getStudentProgressReports(candidateId).catch(() => []),
      ]);
      if (!alive.current) return null;
      setReports(mine);
      setBatches(theirBatches);
      setIssued(Array.isArray(cards) ? cards : []);
      setError('');
      return mine;
    } catch (err) {
      if (alive.current) setError(apiError(err, 'Could not load the progress reports.').message);
      return null;
    }
  }, [candidateId]);

  useEffect(() => { alive.current = true; setReports(null); load(); return () => { alive.current = false; }; }, [load]);

  // While a report waits, make it (the queue does too; each is claimed first,
  // so none is made twice). Without the right to make it, just watch.
  const pending = (reports || []).filter((r) => r.status === 'waiting' || r.status === 'generating');
  const pendingKey = pending.map((r) => `${r.runId}:${r.canManage ? 1 : 0}`).join(',');
  useEffect(() => {
    if (!pendingKey) return undefined;
    let stop = false;
    const wait = (ms) => new Promise((resolve) => { window.setTimeout(resolve, ms); });
    (async () => {
      let failures = 0;
      while (!stop && alive.current) {
        try {
          const runs = [...new Set(pendingKey.split(',').filter((k) => k.endsWith(':1')).map((k) => Number(k.split(':')[0])))];
          if (runs.length) {
            const step = await processReportRun(runs[0]);
            if (!step.processed) await wait(3000);
          } else {
            await wait(4000);
          }
          failures = 0;
          const now = await load();
          if (!now || !now.some((r) => r.status === 'waiting' || r.status === 'generating')) break;
        } catch {
          failures += 1;
          if (failures > 3) break;
          await wait(4000);
        }
      }
    })();
    return () => { stop = true; };
  }, [pendingKey, load]);

  async function act(name, fn, success, failure) {
    if (working.current) return;
    working.current = true;
    setBusy(name);
    try {
      await fn(newIdempotencyKey());
      toast('success', success[0], success[1]);
    } catch (err) {
      toast('error', failure, apiError(err, 'The request did not go through.').message);
    } finally {
      await load();
      working.current = false;
      setBusy('');
    }
  }

  async function publish(r) {
    const ok = await confirmDialog({ title: 'Publish this report?', message: `${r.title}. ${studentName || 'The student'} and their parents will see it in the app. You can take it back later.`, confirmLabel: 'Publish' });
    if (!ok) return;
    await act(`publish-${r.id}`, (key) => publishReports(r.runId, [r.id], { idempotencyKey: key }), ['Report Published', r.title], 'Could Not Publish');
  }

  async function unpublish(r) {
    const ok = await confirmDialog({ title: 'Take this report back?', message: `${r.title}. The student and their parents will no longer see it. You can publish it again.`, confirmLabel: 'Take Back', danger: true });
    if (!ok) return;
    await act(`unpublish-${r.id}`, (key) => unpublishReports(r.runId, [r.id], { idempotencyKey: key }), ['Report Taken Back', r.title], 'Could Not Take Back');
  }

  async function regenerate(r) {
    if (r.published) {
      const ok = await confirmDialog({ title: 'Make this report again?', message: 'It is drawn again from the same figures, and the student sees the new file.', confirmLabel: 'Make Again' });
      if (!ok) return;
    }
    await act(`again-${r.id}`, (key) => regenerateReports(r.runId, [r.id], { idempotencyKey: key }), ['Making the Report Again', r.title], 'Could Not Make the Report Again');
  }

  const list = reports || [];
  const madeUrls = new Set(list.map((r) => r.url).filter(Boolean));
  const earlier = issued.filter((card) => card.url && !madeUrls.has(card.url));
  const shown = all ? list : list.slice(0, LIMIT);
  const canMake = batches.some((b) => b.canManage);

  return (
    <section className="s360-card spr-card" data-testid="s360-progress-reports">
      <header className="s360-card-head">
        <h3><Icon className="fa fa-file-pdf-o" />Progress Reports</h3>
        {canMake ? (
          <button type="button" className="spr-make" onClick={() => setCreating(true)} disabled={Boolean(busy)} data-testid="s360-pr-generate">
            <Icon className="ti ti-plus" /> Generate Report
          </button>
        ) : <span className="s360-count-chip">{list.length + earlier.length} report{list.length + earlier.length === 1 ? '' : 's'}</span>}
      </header>
      <div className="s360-card-body">
        {!reports && !error ? <p className="s360-attend-note"><Icon className="fa fa-spinner fa-spin" /> Loading…</p> : null}
        {error ? <p className="s360-attend-note" role="alert">{error}</p> : null}
        {reports && !list.length && !earlier.length ? (
          <p className="s360-attend-note">No progress report yet.{canMake ? ' Generate one for a batch the student is or was in.' : ''}</p>
        ) : null}

        {shown.length ? (
          <ul className="spr-list">
            {shown.map((r) => {
              const status = r.published ? ITEM_STATUS.published : ITEM_STATUS[r.status];
              const s = r.summary;
              return (
                <li key={r.id} data-testid={`s360-pr-${r.id}`}>
                  <div className="spr-main">
                    <strong title={r.title}>{r.title}</strong>
                    <small>{r.batchName} · {fmtDate(r.periodFrom)} – {fmtDate(r.periodTo)}{r.single ? ' · own report' : ' · with the batch'}</small>
                    {s ? <small>{s.tests} of {s.held} tests{s.latestScore !== null && s.latestScore !== undefined ? ` · latest ${fmtMarks(s.latestScore)} / ${fmtMarks(s.latestMax)}` : ''}{s.attendancePct !== null && s.attendancePct !== undefined ? ` · attendance ${fmtMarks(s.attendancePct)}%` : ''}</small> : null}
                    {r.status === 'failed' && r.error ? <small className="spr-bad">{r.error}</small> : null}
                  </div>
                  <div className="spr-side">
                    <Pill meta={status} />
                    <span className="spr-actions">
                      {r.url ? <a href={r.url} target="_blank" rel="noopener noreferrer" data-testid={`s360-pr-open-${r.id}`}>PDF <Icon className="ti ti-external-link" /></a> : null}
                      {r.canManage && r.status === 'generated' && !r.published ? <button type="button" onClick={() => publish(r)} disabled={Boolean(busy)} data-testid={`s360-pr-publish-${r.id}`}>Publish</button> : null}
                      {r.canManage && r.published ? <button type="button" onClick={() => unpublish(r)} disabled={Boolean(busy)}>Take back</button> : null}
                      {r.canManage && (r.status === 'generated' || r.status === 'failed') ? <button type="button" onClick={() => regenerate(r)} disabled={Boolean(busy)}>Make again</button> : null}
                      {!r.single ? <a href={`/progress-reports?batch=${r.batchId}&run=${r.runId}`} title="Open the batch's set">Set</a> : null}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : null}
        {list.length > LIMIT ? <div className="se-pager"><span /><button type="button" onClick={() => setAll((v) => !v)}>{all ? 'Show fewer' : `Show all ${list.length}`}</button></div> : null}

        {earlier.length ? (
          <>
            <p className="spr-sub">Issued earlier</p>
            <ul className="se-reports">
              {earlier.map((card) => (
                <li key={card.id}>
                  <Icon className="fa fa-file-pdf-o" />
                  <div><strong title={card.title}>{card.title}</strong><small>{card.issuedOn ? `Issued ${fmtDate(card.issuedOn)}` : 'Uploaded by hand'}</small></div>
                  <a href={card.url} target="_blank" rel="noopener noreferrer">Open <Icon className="ti ti-external-link" /></a>
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </div>

      {/* Into the page body: a Student 360 card would otherwise hold the drawer inside it. */}
      {creating ? createPortal(
        <NewStudentReportDrawer candidateId={candidateId} studentName={studentName} batches={batches.filter((b) => b.canManage)} onClose={() => setCreating(false)} onSaved={() => {
          setCreating(false);
          toast('success', 'Generating the Report', 'It takes a few seconds. Check it, then publish it.');
          load();
        }} />,
        document.body,
      ) : null}
    </section>
  );
}

function NewStudentReportDrawer({ candidateId, studentName, batches, onClose, onSaved }) {
  const today = todayInstitute();
  const [batchId, setBatchId] = useState(batches[0] ? String(batches[0].id) : '');
  const batch = batches.find((b) => String(b.id) === batchId) || null;

  // The window the student was in the batch, within the last six months of it.
  const span = useMemo(() => {
    if (!batch) return { from: monthStart(today, 5), to: today };
    const last = batch.leftOn ? (dayBefore(batch.leftOn) < today ? dayBefore(batch.leftOn) : today) : today;
    const sixBack = monthStart(last, 5);
    const start = [batch.joinedOn, batch.startDate].filter(Boolean).sort().pop();
    return { from: start && start > sixBack && start <= last ? start : sixBack, to: last };
  }, [batch, today]);

  const [from, setFrom] = useState(span.from);
  const [to, setTo] = useState(span.to);
  const [title, setTitle] = useState('');
  const [titleTouched, setTitleTouched] = useState(false);
  const [tests, setTests] = useState(null);
  const [testsError, setTestsError] = useState('');
  const [chosen, setChosen] = useState(() => new Set());
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const submitOnce = useSubmitOnce();

  useEffect(() => { setFrom(span.from); setTo(span.to); }, [span]);
  useEffect(() => { if (!titleTouched) setTitle(`Progress Report : ${periodName(from, to)}`); }, [from, to, titleTouched]);

  const periodError = from && to && from > to ? 'The period ends before it starts.' : (to > today ? 'The period cannot end after today.' : '');
  useEffect(() => {
    if (!batchId || periodError || !/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) { setTests(null); return undefined; }
    let live = true;
    setTests(null);
    setTestsError('');
    const timer = window.setTimeout(() => {
      listReportTests(Number(batchId), from, to, candidateId)
        .then((rows) => {
          if (!live) return;
          setTests(rows);
          // Ticked: the class tests held while the student was in the batch, and any test they took.
          const inWindow = (t) => (!batch?.joinedOn || t.date >= batch.joinedOn) && (!batch?.leftOn || t.date < batch.leftOn);
          setChosen(new Set(rows.filter((t) => t.took || (t.suggested && inWindow(t))).map((t) => t.key)));
        })
        .catch((err) => { if (live) setTestsError(apiError(err, 'Could not load the tests of the period.').message); });
    }, 300);
    return () => { live = false; window.clearTimeout(timer); };
  }, [batchId, batch, from, to, candidateId, periodError]);

  const toggle = (key) => setChosen((cur) => { const next = new Set(cur); if (next.has(key)) next.delete(key); else next.add(key); return next; });

  async function save(idempotencyKey) {
    const problems = {};
    if (!batchId) problems.batchId = 'Choose the batch.';
    if (!title.trim()) problems.title = 'Give the report a title.';
    if (periodError) problems.periodTo = periodError;
    if (Object.keys(problems).length) { setErrors(problems); return; }
    setSaving(true);
    setErrors({});
    try {
      const everything = tests && chosen.size === tests.length;
      onSaved(await createStudentReport(candidateId, { batchId: Number(batchId), title: title.trim(), periodFrom: from, periodTo: to, tests: everything ? null : [...chosen] }, { idempotencyKey }));
    } catch (err) {
      setErrors({ ...apiFieldErrors(err), form: apiError(err, 'Could not start the report.').message });
      setSaving(false);
      throw err;
    }
  }

  const noneChosen = tests && tests.length > 0 && chosen.size === 0;
  return (
    <Drawer icon="ti-bar-chart" title={`Progress Report${studentName ? ` for ${studentName}` : ''}`} wide busy={saving} onClose={onClose} onSubmit={(event) => { event.preventDefault(); submitOnce(save); }}
      footer={(
        <>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" className="legacy-btn legacy-btn-success" disabled={saving || !tests || noneChosen} data-testid="s360-pr-save"><Icon className="ti ti-check" /> {saving ? 'Starting…' : 'Generate Report'}</button>
        </>
      )}>
      <Field label="Batch" required error={errors.batchId}>
        <Select className="float-control" value={batchId} disabled={saving} onChange={(event) => setBatchId(event.target.value)} aria-label="Batch" data-testid="s360-pr-batch">
          {batches.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name} — {b.current ? `in it${b.joinedOn ? ` since ${fmtDate(b.joinedOn)}` : ''}` : `left${b.leftOn ? ` on ${fmtDate(b.leftOn)}` : ''}`}
            </option>
          ))}
        </Select>
      </Field>
      {batch && !batch.current ? (
        <p className="rf-note"><Icon className="ti ti-info-alt" /> <span>{studentName || 'The student'} left this batch{batch.leftOn ? ` on ${fmtDate(batch.leftOn)}` : ''}. The report covers their time in it: tests after they left are not counted as missed.</span></p>
      ) : null}
      <div className="pr-form-row">
        <Field label="From" required error={errors.periodFrom}><DateInput type="date" className="float-control" value={from} max={today} disabled={saving} onChange={(event) => setFrom(event.target.value)} /></Field>
        <Field label="To" required error={errors.periodTo || periodError}><DateInput type="date" className="float-control" value={to} max={today} disabled={saving} onChange={(event) => setTo(event.target.value)} /></Field>
      </div>
      <Field label="Title" required error={errors.title} hint="The student and their parents see this title."><input type="text" className="float-control" value={title} maxLength={120} disabled={saving} onChange={(event) => { setTitle(event.target.value); setTitleTouched(true); }} /></Field>

      <div className="pr-tests-head">
        <strong>Tests to include</strong>
        {tests?.length ? (
          <span>
            <button type="button" className="payments-clear-btn" onClick={() => setChosen(new Set(tests.map((t) => t.key)))} disabled={saving}>All</button>
            <button type="button" className="payments-clear-btn" onClick={() => setChosen(new Set(tests.filter((t) => t.took).map((t) => t.key)))} disabled={saving}>Taken</button>
            <button type="button" className="payments-clear-btn" onClick={() => setChosen(new Set())} disabled={saving}>None</button>
          </span>
        ) : null}
      </div>
      {!tests && !testsError && !periodError && batchId ? <div className="co-drawer-state"><Icon className="ti ti-reload co-spin" /> Finding the tests of the period…</div> : null}
      {testsError ? <FormError message={testsError} /> : null}
      {tests && !tests.length ? <p className="rf-note is-warning"><Icon className="ti ti-info-alt" /> <span>No one in the batch finished a test in this period. The report will show attendance only.</span></p> : null}
      {tests?.length ? (
        <>
          <p className="stf-hint">Ticked: the tests the student took, and the class tests held while they were in the batch. A ticked test they did not take shows as missed.</p>
          <ul className="pr-tests" data-testid="s360-pr-tests">
            {tests.map((t) => (
              <li key={t.key}>
                <label className={chosen.has(t.key) ? 'is-on' : ''}>
                  <input type="checkbox" checked={chosen.has(t.key)} disabled={saving} onChange={() => toggle(t.key)} />
                  <span className="pr-test-main"><strong>{t.title}</strong><small>{fmtDate(t.date)} · {t.type === 'quiz' ? 'Quiz' : 'Exam'} · {t.takers} took it</small></span>
                  <span className={`spr-took ${t.took ? 'is-yes' : ''}`}>{t.took ? 'Took it' : 'Did not take'}</span>
                </label>
              </li>
            ))}
          </ul>
          {noneChosen ? <p className="rf-note is-error"><Icon className="ti ti-alert" /> <span>Tick at least one test.</span></p> : null}
        </>
      ) : null}
      <p className="rf-note"><Icon className="ti ti-info-alt" /> <span>Scores are compared with everyone in the batch who took each test. Nothing is shown to the student until you publish.</span></p>
      <FormError message={errors.form} />
    </Drawer>
  );
}
