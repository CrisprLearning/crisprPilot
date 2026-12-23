import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from '../Icon';
import StateBlock from '../StateBlock';
import { apiError } from '../../lib/api';
import { getStudentDppProgress } from '../../lib/dailyPracticeApi';
import { instituteLocale } from '../../lib/localisation';
import { percentText, pixelBar, practiceTime } from '../../lib/pixelBar';
import { epochDayText, plural } from './EngagementKit';
import './dppPractice.css';

/**
 * Student 360 → Daily Practice Problems: the DPP chapters the student has
 * practised, drawn as the Practice tab of the mobile app draws them. The page
 * shows the 10 practised last; "View all" opens every one in a side drawer.
 */

const RECENT = 10;

const SKIPPED_HELP = 'Questions left unanswered before the last one the student answered';

function useDppProgress(candidateId, page) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState({ loading: true, error: '', data: null });
  useEffect(() => {
    const controller = new AbortController();
    setState((current) => ({ ...current, loading: true, error: '' }));
    getStudentDppProgress(candidateId, { page, size: RECENT }, { signal: controller.signal })
      .then((data) => setState({ loading: false, error: '', data }))
      .catch((err) => {
        if (controller.signal.aborted) return;
        const { status, message } = apiError(err, 'Could not load the daily practice.');
        // The page has already found this student, so a 404 is a server without this route.
        setState({ loading: false, error: status === 404 ? 'The server does not offer daily practice progress yet.' : message, data: null });
      });
    return () => controller.abort();
  }, [candidateId, page, attempt]);
  return { ...state, retry: useCallback(() => setAttempt((n) => n + 1), []) };
}

function Count({ label, value, tone, title }) {
  return <div className={`dpp-count is-${tone}`} title={title}><b>{value}</b><span>{label}</span></div>;
}

function ChapterCard({ chapter: c }) {
  const completed = c.questions > 0 && c.attempted >= c.questions;
  const seen = [
    c.lastPractisedAt ? `Last practised ${epochDayText(c.lastPractisedAt)}` : '',
    c.sessions > 0 ? plural(c.sessions, 'session') : '',
  ].filter(Boolean).join(' · ');
  return (
    <li className="dpp-card" data-testid={`dpp-chapter-${c.chapterId}`}>
      <div className="dpp-card-head">
        <div>
          <h4>{c.title}</h4>
          <p>{[c.subject, c.set?.title].filter(Boolean).join(' · ')}</p>
        </div>
        <span className={`dpp-status ${completed ? 'is-done' : ''}`}>{completed ? 'Completed' : 'In progress'}</span>
      </div>
      <div className="dpp-bar" role="img" aria-label={`${c.attempted} of ${c.questions} questions answered`}>
        {pixelBar(c).map((cell, i) => <i key={i} className={cell.lit ? 'is-lit' : ''} style={{ background: cell.color }} />)}
      </div>
      <div className="dpp-line">
        <span>{c.attempted} of {plural(c.questions, 'question')}</span>
        <strong>{percentText(c.correct, c.attempted)} accuracy</strong>
      </div>
      <div className="dpp-counts">
        <Count tone="good" label="Correct" value={c.correct} />
        <Count tone="bad" label="Incorrect" value={c.incorrect} />
        <Count tone="muted" label="Skipped" value={c.skipped} title={SKIPPED_HELP} />
        <Count tone="time" label="Time spent" value={c.seconds > 0 ? practiceTime(c.seconds) : '—'} title={c.seconds > 0 ? undefined : 'No time was recorded for this chapter'} />
      </div>
      {seen && <p className="dpp-seen">{seen}</p>}
    </li>
  );
}

/** Cards of the loaded size, for the first load. */
function CardSkeletons({ count = 4 }) {
  return (
    <ul className="dpp-cards" role="status" aria-label="Loading">
      {Array.from({ length: count }, (_, i) => (
        <li key={i} className="dpp-card is-loading"><i style={{ width: '55%' }} /><i /><i style={{ width: '40%' }} /><i className="is-tall" /></li>
      ))}
    </ul>
  );
}

function AllDppDrawer({ candidateId, studentName, onClose }) {
  const [page, setPage] = useState(1);
  const { loading, error, data, retry } = useDppProgress(candidateId, page);
  useEffect(() => {
    const onKey = (event) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return createPortal(
    <div className="legacy-modal-backdrop is-drawer drawer-wide active" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="legacy-modal-dialog" role="dialog" aria-modal="true" aria-label="All daily practice">
        <div className="legacy-modal-header">
          <h3><Icon className="ti ti-pencil-alt" /> Daily Practice: {studentName}</h3>
          <button type="button" className="legacy-modal-close" onClick={onClose} aria-label="Close" autoFocus><Icon className="ti ti-close" /></button>
        </div>
        {/* A new page starts at its top. */}
        <div className="legacy-modal-body" key={page}>
          {error && <StateBlock error title="Could not load the daily practice" onRetry={retry}>{error}</StateBlock>}
          {!error && loading && <CardSkeletons count={6} />}
          {!error && !loading && <ul className="dpp-cards">{data.items.map((c) => <ChapterCard key={c.chapterId} chapter={c} />)}</ul>}
        </div>
        {data && (
          <div className="legacy-modal-footer dpp-pager">
            <span>Showing {(page - 1) * RECENT + 1} to {Math.min(page * RECENT, data.total)} of {plural(data.total, 'chapter')}</span>
            <div className="pagination-controls">
              <button type="button" className="pagination-btn" disabled={loading || page <= 1} onClick={() => setPage(page - 1)}><Icon className="ti ti-angle-left" /> Previous</button>
              <span>Page {page} of {data.totalPages}</span>
              <button type="button" className="pagination-btn" disabled={loading || page >= data.totalPages} onClick={() => setPage(page + 1)}>Next <Icon className="ti ti-angle-right" /></button>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

export default function DppPractice({ candidateId, studentName }) {
  const { loading, error, data, retry } = useDppProgress(candidateId, 1);
  const [allOpen, setAllOpen] = useState(false);
  const close = useCallback(() => setAllOpen(false), []);
  const { summary, total = 0 } = data || {};
  const number = (n) => Number(n).toLocaleString(instituteLocale());

  return (
    <section className="dpp-section" aria-label="Daily Practice Problems">
      <div className="se-section">
        <div>
          <h3 className="dpp-title">Daily Practice Problems</h3>
          <p>Chapters practised in the Practice tab of the app{total > RECENT ? `, the latest ${RECENT} of ${number(total)}` : ', latest first'}</p>
        </div>
        {total > RECENT && (
          <button type="button" className="s360-btn-ghost" onClick={() => setAllOpen(true)}>View all {number(total)} <Icon className="ti ti-angle-right" /></button>
        )}
      </div>

      {error && <div className="s360-card se-state"><StateBlock error title="Could not load the daily practice" onRetry={retry}>{error}</StateBlock></div>}
      {!error && !data && <CardSkeletons />}
      {data && total === 0 && <div className="s360-card se-state"><p>No daily practice yet. A chapter appears here once the student finishes a practice session in the app.</p></div>}
      {data && total > 0 && (
        <>
          <dl className="dpp-summary">
            <div><dt>Chapters</dt><dd>{number(summary.chapters)}</dd></div>
            <div><dt>Questions solved</dt><dd>{number(summary.attempted)}</dd></div>
            <div><dt>Accuracy</dt><dd>{percentText(summary.correct, summary.attempted)}</dd></div>
            <div><dt>Time spent</dt><dd>{summary.seconds > 0 ? practiceTime(summary.seconds) : '—'}</dd></div>
          </dl>
          <ul className="dpp-cards" aria-busy={loading}>{data.items.map((c) => <ChapterCard key={c.chapterId} chapter={c} />)}</ul>
        </>
      )}
      {allOpen && <AllDppDrawer candidateId={candidateId} studentName={studentName} onClose={close} />}
    </section>
  );
}
