import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import DateInput from '../components/DatePicker';
import { useSearchParams } from 'react-router-dom';
import FilterDropdown from '../components/FilterDropdown';
import HeaderActions from '../components/HeaderActions';
import Select from '../components/Select';
import Icon from '../components/Icon';
import { TileSkeletons } from '../components/SummaryTile';
import { confirmDialog } from '../components/DialogHost';
import DigestView, { shortDay } from '../components/digest/DigestView';
import DigestSettingsDrawer from '../components/digest/DigestSettingsDrawer';
import { usePermission } from '../lib/userStore';
import { PERMS } from '../lib/permissions';
import { apiErrorMessage, newIdempotencyKey } from '../lib/api';
import { formatPhone } from '../lib/phone';
import { formatInstitute, timeZoneLabel } from '../lib/instituteTime';
import { getDailyDigest, getDigestSettings, listDigestDeliveries, sendDigestNow, sendDigestTest } from '../lib/dailyDigestApi';
import './OrdersPage.css';
import '../components/RefundPanels.css';
import './DailyDigestPage.css';
import { useToast } from '../lib/toast';

// Daily Digest (Tools): the owner's morning message. Yesterday's collections,
// admissions, absentees, open tickets and classes not conducted, for any day
// and centre, as it stands now and as it was sent; who it was sent to; and
// the recipients, schedule and sections it is sent with.

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function longDay(iso) {
  if (!DAY.test(iso || '')) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return `${WEEKDAYS[new Date(y, m - 1, d).getDay()]}, ${shortDay(iso)} ${y}`;
}

// The calendar day `by` days from 'YYYY-MM-DD'.
function shiftDay(iso, by) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + by)).toISOString().slice(0, 10);
}

// A moment on the institute's clock (the zone is a setting: read on each call).
const instituteTime = (epoch) => formatInstitute(epoch, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });
// Where a message went: a WhatsApp address is the code and number in one run,
// with `countryCode` and `mobile` (the national number) beside it.
const addressOf = (row) => (row?.mobile ? formatPhone(row) : row?.address || '');

const STATUS = {
  sent: { label: 'Sent', tone: 'good' },
  failed: { label: 'Failed', tone: 'bad' },
  not_configured: { label: 'Not configured', tone: 'warn' },
  sending: { label: 'Sending', tone: 'info' },
  skipped: { label: 'Already sent', tone: 'info' },
};
const KIND = { scheduled: 'Scheduled', manual: 'Send now', test: 'Test' };
const CHANNEL = { email: 'Email', whatsapp: 'WhatsApp' };
const STATUS_OPTIONS = [{ value: '', label: 'All Statuses' }, { value: 'sent', label: 'Sent' }, { value: 'failed', label: 'Failed' }, { value: 'not_configured', label: 'Not configured' }, { value: 'sending', label: 'Sending' }];
const CHANNEL_OPTIONS = [{ value: '', label: 'All Channels' }, { value: 'email', label: 'Email' }, { value: 'whatsapp', label: 'WhatsApp' }];

function StatusPill({ status }) {
  const info = STATUS[status] || { label: status, tone: 'info' };
  return <span className={`rf-pill dg-pill is-${info.tone}`}>{info.label}</span>;
}

// What a send did, in one sentence.
function sendSummary(result) {
  const parts = [];
  if (result.sent) parts.push(`${result.sent} sent`);
  if (result.failed) parts.push(`${result.failed} failed`);
  if (result.notConfigured) parts.push(`${result.notConfigured} not sent because WhatsApp is not configured`);
  if (result.skipped) parts.push(`${result.skipped} left alone (already sent, or given up on)`);
  return parts.length ? `${parts.join(', ')}.` : 'There was nobody to send to.';
}

// Whether the digest goes out each morning, in one line.
function ScheduleStatus({ settings }) {
  const { enabled, sendTime, channels } = settings.settings;
  const count = settings.recipients?.length || 0;
  const by = [channels.email ? 'email' : '', channels.whatsapp ? 'WhatsApp' : ''].filter(Boolean).join(' and ');
  const people = `${count} ${count === 1 ? 'recipient' : 'recipients'}`;
  return (
    <p className={`dg-schedule ${enabled ? 'is-on' : ''}`} data-testid="digest-schedule">
      <span className="dg-schedule-state">{enabled ? `Sent daily at ${sendTime} ${timeZoneLabel()}` : 'Daily send is off'}</span>
      <span>{enabled && by ? `${people} by ${by}` : people}</span>
      {channels.whatsapp && !settings.whatsapp.configured ? <span className="dg-warn" title="WhatsApp is not configured on this server, so nothing goes out by WhatsApp."><Icon className="ti ti-alert" /> WhatsApp not configured</span> : null}
    </p>
  );
}

export default function DailyDigestPage() {
  const showToast = useToast();
  const { can } = usePermission();
  const canManage = can(PERMS.DIGEST_MANAGE);
  const [searchParams, setSearchParams] = useSearchParams();

  const date = DAY.test(searchParams.get('date') || '') ? searchParams.get('date') : '';
  const centreId = /^\d+$/.test(searchParams.get('centre') || '') ? searchParams.get('centre') : '';
  const tab = searchParams.get('tab') === 'history' ? 'history' : 'digest';
  const setParams = useCallback((patch) => {
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      Object.entries(patch).forEach(([key, value]) => { if (value) next.set(key, value); else next.delete(key); });
      return next;
    }, { replace: true });
  }, [setSearchParams]);

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [view, setView] = useState('live'); // live | sent
  const [settings, setSettings] = useState(null);
  const [drawer, setDrawer] = useState(false);
  const [busy, setBusy] = useState('');
  const [historyKey, setHistoryKey] = useState(0);

  const headerActionsRef = useRef(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    getDailyDigest({ date, centreId }, { signal: controller.signal })
      .then((result) => { setData(result); setError(''); setLoading(false); })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setError(apiErrorMessage(err, 'Could not load the digest.'));
        setLoading(false);
      });
    return () => controller.abort();
  }, [date, centreId, reloadKey]);

  useEffect(() => {
    const controller = new AbortController();
    getDigestSettings({ signal: controller.signal }).then(setSettings).catch(() => {});
    return () => controller.abort();
  }, []);

  // "As sent" only exists for a day that was sent: on a day that was not, the live numbers show.
  const showSent = view === 'sent' && !!data?.sent;

  const shownDate = data?.date || date;
  const centreOptions = useMemo(() => [{ value: '', label: 'All Centres' }, ...(data?.centres || settings?.centres || []).map((centre) => ({ value: String(centre.id), label: centre.name }))], [data, settings]);
  const digest = showSent ? data.sent.digest : data?.digest;
  const recipients = settings?.recipients || [];
  const reachable = recipients.filter((row) => !row.problem && (row.email || row.mobile)).length;

  async function sendTest(channel) {
    if (busy) return;
    setBusy(`test-${channel}`);
    try {
      // Each click is a send of its own, so each carries a fresh key.
      const result = await sendDigestTest({ channel, date: shownDate, centreId }, { idempotencyKey: newIdempotencyKey() });
      if (result.status === 'sent') showToast('success', 'Test Sent', `The digest of ${longDay(shownDate)} was sent to ${addressOf(result)}.`);
      else if (result.status === 'not_configured') showToast('info', 'WhatsApp Is Not Configured', result.error || 'Nothing was sent.');
      else showToast('error', 'Test Not Sent', `${addressOf(result)}: ${result.error || 'the message was not accepted.'}`);
      setHistoryKey((key) => key + 1);
    } catch (err) {
      showToast('error', 'Test Not Sent', apiErrorMessage(err, 'Could not send the test.'));
    } finally {
      setBusy('');
    }
  }

  async function sendNow(resend) {
    if (busy) return;
    const ok = await confirmDialog({
      title: resend ? 'Send Again To Everyone' : 'Send The Digest Now',
      icon: 'ti-email',
      message: resend
        ? `Send the digest of ${longDay(shownDate)} again to all ${reachable} ${reachable === 1 ? 'recipient' : 'recipients'}, including those who already have it? The numbers are taken as they are now.`
        : `Send the digest of ${longDay(shownDate)} to the ${reachable} ${reachable === 1 ? 'recipient' : 'recipients'} on the list? Anyone who already received this day's digest is left out. The numbers are taken as they are now.`,
      confirmLabel: resend ? 'Send Again' : 'Send Now',
      defaultCancel: true,
    });
    if (!ok) return;
    setBusy(resend ? 'resend' : 'now');
    try {
      const result = await sendDigestNow({ date: shownDate, resend }, { idempotencyKey: newIdempotencyKey() });
      showToast(result.failed ? 'error' : 'success', result.failed ? 'Some Were Not Sent' : 'Digest Sent', sendSummary(result));
      setHistoryKey((key) => key + 1);
      setReloadKey((key) => key + 1);
    } catch (err) {
      showToast('error', 'Digest Not Sent', apiErrorMessage(err, 'Could not send the digest.'));
    } finally {
      setBusy('');
    }
  }

  // The header's actions, in the shared menu. Sending again to everyone belongs to the delivery history.
  const headerActions = canManage ? [
    { key: 'now', icon: 'ti-share', label: busy === 'now' ? 'Sending…' : 'Send Now', note: reachable === 0 ? 'Add a recipient first' : `The digest of ${shortDay(shownDate)}, to everyone on the list`, disabled: !!busy || !data || reachable === 0, testId: 'digest-send-now', onSelect: () => sendNow(false) },
    tab === 'history' && { key: 'resend', icon: 'ti-reload', label: busy === 'resend' ? 'Sending…' : `Send ${shortDay(shownDate)} Again To Everyone`, note: 'Including those who already have it', disabled: !!busy || reachable === 0, testId: 'digest-resend', onSelect: () => sendNow(true) },
    { key: 'test-email', icon: 'ti-email', label: busy === 'test-email' ? 'Sending…' : 'Send Test To Me', note: 'The full digest, to your own email address', disabled: !!busy || !data, testId: 'digest-test-email', onSelect: () => sendTest('email') },
    { key: 'test-whatsapp', icon: 'ti-mobile', label: busy === 'test-whatsapp' ? 'Sending…' : 'WhatsApp Test To Me', note: 'The WhatsApp summary, to your own mobile number', disabled: !!busy || !data, testId: 'digest-test-whatsapp', onSelect: () => sendTest('whatsapp') },
    { key: 'settings', icon: 'ti-settings', label: 'Recipients and Schedule', note: 'Who gets the digest, when, and its sections', disabled: !!busy, testId: 'digest-open-settings', onSelect: () => setDrawer(true) },
  ].filter(Boolean) : [];
  // HeaderActions draws its own buttons: keep their test ids on them.
  useEffect(() => {
    headerActionsRef.current?.querySelectorAll('.ha-item, .ha-single').forEach((node, index) => {
      if (headerActions[index]?.testId) node.setAttribute('data-testid', headerActions[index].testId);
    });
  });

  return (
    <section className="orders-page refunds-page commerce-reports-page daily-digest-page data-table-page">

      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="ti ti-layout-list-thumb" /></span>
          <div>
            <h2>Daily Digest</h2>
            <p>Yesterday in numbers, sent every morning. Each section links to the page that lists the same rows.</p>
          </div>
        </div>
        <div className="dg-header-actions" ref={headerActionsRef}>
          <HeaderActions actions={headerActions} />
        </div>
      </div>

      {/* The sections of the page, with the state of the daily send beside them. */}
      <div className="section-tabs-row">
        <div className="section-tabs" role="tablist" aria-label="Daily digest">
          <button type="button" role="tab" aria-selected={tab === 'digest'} onClick={() => setParams({ tab: '' })} data-testid="digest-tab-digest"><Icon className="ti ti-layout-list-thumb" /> Digest</button>
          <button type="button" role="tab" aria-selected={tab === 'history'} onClick={() => setParams({ tab: 'history' })} data-testid="digest-tab-history"><Icon className="ti ti-time" /> Delivery History</button>
        </div>
        {settings ? <ScheduleStatus settings={settings} /> : null}
      </div>

      {tab === 'digest' ? (
        <>
          <div className="filter-bar payments-filter-bar dg-toolbar">
            <div className="dg-day-nav">
              <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setParams({ date: shiftDay(shownDate, -1) })} disabled={!DAY.test(shownDate || '')} title="The day before" aria-label="The day before" data-testid="digest-day-prev"><Icon className="ti ti-angle-left" /></button>
              <label className="co-date-filter">Day
                <DateInput type="date" value={shownDate || ''} max={data?.today || undefined} onChange={(event) => { if (DAY.test(event.target.value)) setParams({ date: event.target.value }); }} aria-label="Day of the digest" data-testid="digest-date" />
              </label>
              <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setParams({ date: shiftDay(shownDate, 1) })} disabled={!DAY.test(shownDate || '') || !data?.today || shownDate >= data.today} title="The day after" aria-label="The day after" data-testid="digest-day-next"><Icon className="ti ti-angle-right" /></button>
            </div>
            {data && shownDate !== data.yesterday ? <button type="button" className="payments-clear-btn" onClick={() => setParams({ date: '' })} data-testid="digest-yesterday"><Icon className="ti ti-reload" /> Yesterday</button> : null}
            <FilterDropdown label="All Centres" value={centreId} options={centreOptions} maxHeight="300px" onChange={(value) => setParams({ centre: value })} ariaLabel="Centre" />
            <span className="dg-spacer" />
            {/* Only a day that was sent has a second set of numbers to switch to. */}
            {data?.sent ? (
              <div className="crp-seg crp-seg-small dg-view-switch" role="group" aria-label="Which numbers">
                <button type="button" className={!showSent ? 'active' : ''} aria-pressed={!showSent} onClick={() => setView('live')} data-testid="digest-view-live">Live</button>
                <button type="button" className={showSent ? 'active' : ''} aria-pressed={showSent} onClick={() => setView('sent')} data-testid="digest-view-sent">As sent</button>
              </div>
            ) : null}
            <button type="button" className="legacy-btn legacy-btn-default dg-refresh" onClick={() => setReloadKey((key) => key + 1)} disabled={loading} title="Compute again" aria-label="Refresh"><Icon className="ti ti-reload" /></button>
          </div>

          {error && !loading ? (
            <div className="empty-state" role="alert">
              <Icon className="ti ti-alert" />
              <h4>Could not load the digest</h4>
              <p>{error}</p>
              <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setReloadKey((key) => key + 1)}><Icon className="ti ti-reload" /> Retry</button>
            </div>
          ) : null}

          {!error && !data && loading ? <div className="dg-loading" aria-busy="true"><TileSkeletons count={5} />{Array.from({ length: 3 }).map((_, i) => <div key={i} className="orders-skeleton medium"><div className="orders-skeleton-shimmer" /></div>)}</div> : null}

          {!error && data && digest ? (
            <div className={loading ? 'dg-refreshing' : ''}>
              <DigestView
                digest={digest}
                headline={{
                  title: digest.label,
                  note: showSent
                    ? `As sent, with the numbers of ${instituteTime(data.sent.generatedAt)}`
                    : data.sent
                      ? `Live now. Sent with the numbers of ${instituteTime(data.sent.generatedAt)}`
                      : 'Live now. This digest was not sent',
                }}
              />
            </div>
          ) : null}
        </>
      ) : (
        <DeliveryHistory key={historyKey} />
      )}

      {drawer ? <DigestSettingsDrawer onClose={() => setDrawer(false)} onSaved={(result) => { setSettings(result); setReloadKey((key) => key + 1); }} showToast={showToast} /> : null}
    </section>
  );
}

function DeliveryHistory() {
  const [filters, setFilters] = useState({ date: '', status: '', channel: '' });
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(20);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    listDigestDeliveries({ ...filters, page, perPage }, { signal: controller.signal })
      .then((data) => { setResult(data); setError(''); setLoading(false); })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setError(apiErrorMessage(err, 'Could not load the delivery history.'));
        setLoading(false);
      });
    return () => controller.abort();
  }, [filters, page, perPage, reloadKey]);

  const setFilter = (key, value) => { setFilters((current) => ({ ...current, [key]: value })); setPage(1); };
  const hasFilters = !!(filters.date || filters.status || filters.channel);
  const rows = result?.rows || [];
  const total = result?.total || 0;
  const lastPage = result?.lastPage || 1;
  const start = (page - 1) * perPage;
  const firstLoad = loading && !result;

  return (
    <>
      <div className="filter-bar payments-filter-bar">
        <label className="co-date-filter">Digest of
          <DateInput type="date" value={filters.date} onChange={(event) => setFilter('date', event.target.value)} aria-label="Day of the digest" data-testid="digest-history-date" />
        </label>
        <FilterDropdown label="All Statuses" value={filters.status} options={STATUS_OPTIONS} onChange={(value) => setFilter('status', value)} ariaLabel="Status" />
        <FilterDropdown label="All Channels" value={filters.channel} options={CHANNEL_OPTIONS} onChange={(value) => setFilter('channel', value)} ariaLabel="Channel" />
        {hasFilters ? <button type="button" className="payments-clear-btn" onClick={() => { setFilters({ date: '', status: '', channel: '' }); setPage(1); }}><Icon className="ti ti-close" /> Clear</button> : null}
        <span className="dg-spacer" />
        <button type="button" className="legacy-btn legacy-btn-default dg-refresh" onClick={() => setReloadKey((key) => key + 1)} disabled={loading} title="Refresh" aria-label="Refresh"><Icon className="ti ti-reload" /></button>
      </div>

      {error && !loading ? (
        <div className="empty-state" role="alert">
          <Icon className="ti ti-alert" />
          <h4>Could not load the history</h4>
          <p>{error}</p>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setReloadKey((key) => key + 1)}><Icon className="ti ti-reload" /> Retry</button>
        </div>
      ) : null}

      {!error && (firstLoad || rows.length > 0) ? (
        <div className="students-table-container">
          <table className={`students-table crp-table dg-history-table ${firstLoad ? 'thead-loading' : ''} ${loading && result ? 'co-table-refreshing' : ''}`} data-testid="digest-history-table">
            <thead>
              <tr><th>Digest of</th><th>Recipient</th><th>Channel</th><th>Centre</th><th>How</th><th>Status</th><th>When</th></tr>
            </thead>
            {firstLoad ? (
              <tbody>{Array.from({ length: 6 }).map((_, i) => <tr key={i}>{Array.from({ length: 7 }).map((__, c) => <td key={c}><div className="orders-skeleton medium"><div className="orders-skeleton-shimmer" /></div></td>)}</tr>)}</tbody>
            ) : (
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id} data-testid={`digest-delivery-${row.id}`}>
                    <td className="dg-nowrap">{longDay(row.date)}</td>
                    <td><div className="profile-name">{row.name || addressOf(row)}</div><div className="profile-subtext">{addressOf(row)}</div></td>
                    <td>{CHANNEL[row.channel] || row.channel}</td>
                    <td>{row.centreName || 'All centres'}</td>
                    <td>{KIND[row.kind] || row.kind}</td>
                    <td className="dg-wrap">
                      <StatusPill status={row.status} />
                      {row.error ? <div className="profile-subtext dg-error-text">{row.error}</div> : null}
                      {row.attempts > 1 ? <div className="profile-subtext">{row.attempts} attempts</div> : null}
                    </td>
                    <td className="dg-nowrap">{instituteTime(row.sentAt || row.updatedAt)}</td>
                  </tr>
                ))}
              </tbody>
            )}
          </table>

          {!firstLoad && total > 0 ? (
            <div className="pagination-container">
              <div className="pagination-info">
                <span>Showing {start + 1} to {Math.min(start + rows.length, total)} of {total} entries</span>
                <Select className="page-size-select" value={perPage} onChange={(event) => { setPerPage(Number(event.target.value)); setPage(1); }} aria-label="Rows per page">
                  {[10, 20, 50, 100].map((size) => <option key={size} value={size}>Show {size}</option>)}
                </Select>
              </div>
              <div className="pagination-controls">
                <button type="button" className="pagination-btn" disabled={page === 1} onClick={() => setPage((current) => Math.max(1, current - 1))}><Icon className="ti ti-angle-left" /> Previous</button>
                <span className="pagination-btn active">{page} of {lastPage}</span>
                <button type="button" className="pagination-btn" disabled={page >= lastPage} onClick={() => setPage((current) => Math.min(lastPage, current + 1))}>Next <Icon className="ti ti-angle-right" /></button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {!error && !loading && rows.length === 0 ? (
        <div className="empty-state">
          <Icon className="ti ti-email" />
          <h4>No deliveries</h4>
          <p>{hasFilters ? 'No delivery matches the filters.' : 'The digest has not been sent to anyone yet.'}</p>
        </div>
      ) : null}
    </>
  );
}
