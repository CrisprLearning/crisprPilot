import React, { useEffect, useMemo, useState } from 'react';
import DateInput from '../components/DatePicker';
import FilterDropdown from '../components/FilterDropdown';
import Icon from '../components/Icon';
import StateBlock from '../components/StateBlock';
import { SummaryTile, SummaryTiles } from '../components/SummaryTile';
import { apiError } from '../lib/api';
import { getMessageUsage } from '../lib/messageUsageApi';
import { instituteToday } from '../lib/instituteTime';
import './OrdersPage.css';
import './MessageUsagePage.css';

// Super admin → Messaging Usage (crispr-api /api/admin/message-usage,
// src/lib/messageUsageApi.js). How many emails, SMS and WhatsApp messages
// were handed to the providers in a range of days, and how much of each
// channel every module sent. Read only.

const CHANNELS = {
  email: { label: 'Email', icon: 'ti-email', tone: 'teal', sent: 'Emails sent' },
  sms: { label: 'SMS', icon: 'ti-mobile', tone: 'orange', sent: 'SMS sent' },
  whatsapp: { label: 'WhatsApp', icon: 'ti-comment-alt', tone: 'green', sent: 'WhatsApp messages sent' },
};
const ORDER = ['email', 'sms', 'whatsapp'];

const number = (value) => Number(value || 0).toLocaleString('en-IN');

const pad = (value) => String(value).padStart(2, '0');
const iso = (date) => `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
// Dates are plain days: worked out in UTC so no time zone can move them.
const parse = (day) => new Date(`${day}T00:00:00Z`);
const addDays = (day, days) => { const date = parse(day); date.setUTCDate(date.getUTCDate() + days); return iso(date); };

function presets(today) {
  const first = `${today.slice(0, 8)}01`;
  const lastMonthEnd = addDays(first, -1);
  return [
    { key: 'month', label: 'This month', from: first, to: today },
    { key: 'last', label: 'Last month', from: `${lastMonthEnd.slice(0, 8)}01`, to: lastMonthEnd },
    { key: '30', label: 'Last 30 days', from: addDays(today, -29), to: today },
    { key: '90', label: 'Last 90 days', from: addDays(today, -89), to: today },
  ];
}

const dayLabel = (day, withYear = false) => parse(day).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC', ...(withYear ? { year: 'numeric' } : {}) });

// How the range compares with the same number of days before it.
function trend({ sent, previousSent }) {
  if (!previousSent) return sent ? 'Nothing in the days before' : 'No change';
  const change = Math.round(((sent - previousSent) / previousSent) * 100);
  if (change === 0) return 'Same as the days before';
  return `${Math.abs(change)}% ${change > 0 ? 'more' : 'less'} than the days before (${number(previousSent)})`;
}

function ChannelTile({ channelKey, channel }) {
  const meta = CHANNELS[channelKey];
  const sub = channel ? <>{trend(channel)}{channel.failed > 0 ? <span className="mu-failed"> · {number(channel.failed)} failed</span> : null}</> : null;
  return <SummaryTile icon={meta.icon} tone={meta.tone} value={channel ? number(channel.sent) : '—'} label={meta.sent} sub={sub} />;
}

// One row per module, with what it sent on each channel; the busiest first.
function moduleRows(channels) {
  const rows = new Map();
  channels.forEach((channel) => channel.modules.forEach((module) => {
    const row = rows.get(module.module) || { key: module.module, label: module.label, total: 0 };
    row[channel.channel] = module;
    row.total += module.sent;
    rows.set(module.module, row);
  }));
  return [...rows.values()].sort((a, b) => b.total - a.total || a.label.localeCompare(b.label));
}

function Count({ module }) {
  if (!module) return <span className="mu-none">—</span>;
  return (
    <>
      <strong>{number(module.sent)}</strong> <span className="mu-share">{module.share}%</span>
      {module.failed > 0 ? <div className="mu-failed">{number(module.failed)} failed</div> : null}
    </>
  );
}

function ModulesTable({ rows, loading }) {
  return (
    <div className="students-table-container">
      <table className={`students-table mu-table ${loading ? 'thead-loading' : ''}`}>
        <thead>
          <tr><th>Module</th>{ORDER.map((key) => <th key={key} className="mu-num">{CHANNELS[key].label}</th>)}<th className="mu-num">Total</th></tr>
        </thead>
        <tbody>
          {loading ? Array.from({ length: 4 }, (_, i) => (
            <tr key={i}>{['long', 'short', 'short', 'short', 'short'].map((size, cell) => <td key={cell}><div className={`orders-skeleton ${size}`}><div className="orders-skeleton-shimmer" /></div></td>)}</tr>
          )) : rows.map((row) => (
            <tr key={row.key}>
              <td className="mu-module">{row.label}</td>
              {ORDER.map((key) => <td key={key} className="mu-num"><Count module={row[key]} /></td>)}
              <td className="mu-num"><strong>{number(row.total)}</strong></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// One column per day that had any message, the three channels stacked.
function DailyChart({ daily }) {
  const highest = Math.max(1, ...daily.map((day) => day.email + day.sms + day.whatsapp));
  return (
    <section className="mu-daily">
      <div className="mu-daily-head">
        <h3>Day By Day</h3>
        <ul className="mu-legend">{ORDER.map((key) => <li key={key} className={`mu-${key}`}><i /> {CHANNELS[key].label}</li>)}</ul>
      </div>
      <div className="mu-columns" role="list">
        {daily.map((day) => {
          const total = day.email + day.sms + day.whatsapp;
          const title = `${dayLabel(day.day, true)} — ${number(day.email)} emails, ${number(day.sms)} SMS, ${number(day.whatsapp)} WhatsApp`;
          return (
            <div key={day.day} className="mu-column" role="listitem" title={title} aria-label={title}>
              <span className="mu-column-total">{number(total)}</span>
              <div className="mu-stack" style={{ height: `${Math.max((total / highest) * 100, 2)}%` }}>
                {ORDER.map((key) => (day[key] > 0 ? <span key={key} className={`mu-${key}`} style={{ flexGrow: day[key] }} /> : null))}
              </div>
              <span className="mu-column-day">{dayLabel(day.day)}</span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

export default function MessageUsagePage() {
  const today = instituteToday();
  const quick = useMemo(() => presets(today), [today]);
  const [range, setRange] = useState({ from: quick[0].from, to: quick[0].to });
  const [usage, setUsage] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!range.from || !range.to) return undefined;
    const controller = new AbortController();
    setLoading(true);
    setError('');
    getMessageUsage(range, { signal: controller.signal })
      .then((data) => { setUsage(data); setLoading(false); })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setError(apiError(err, 'Could not load the messaging usage.').message);
        setLoading(false);
      });
    return () => controller.abort();
  }, [range, reloadKey]);

  const activePreset = quick.find((item) => item.from === range.from && item.to === range.to)?.key;
  const rangeOptions = [...quick.map((item) => ({ value: item.key, label: item.label })), ...(activePreset ? [] : [{ value: 'custom', label: 'Custom dates' }])];
  const pickRange = (key) => { const item = quick.find((option) => option.key === key); if (item) setRange({ from: item.from, to: item.to }); };
  const channels = usage ? ORDER.map((key) => usage.channels.find((item) => item.channel === key)).filter(Boolean) : [];
  const rows = moduleRows(channels);
  const firstLoad = !usage && !error;

  return (
    <section className="message-usage-page data-table-page">
      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="ti ti-bar-chart" /></span>
          <div>
            <h2>Messaging Usage</h2>
            <p>How many emails, SMS and WhatsApp messages were sent, and how much of each came from every part of the product.</p>
          </div>
        </div>
      </div>

      <SummaryTiles loading={firstLoad}>
        {ORDER.map((key) => <ChannelTile key={key} channelKey={key} channel={error ? null : channels.find((item) => item.channel === key)} />)}
      </SummaryTiles>

      <div className="filter-bar">
        <FilterDropdown label="Period" ariaLabel="Period" value={activePreset || 'custom'} options={rangeOptions} onChange={pickRange} />
        <label className="co-date-filter">From
          <DateInput type="date" value={range.from} max={range.to || today} onChange={(event) => setRange((current) => ({ ...current, from: event.target.value }))} aria-label="From date" />
        </label>
        <label className="co-date-filter">To
          <DateInput type="date" value={range.to} min={range.from || undefined} max={today} onChange={(event) => setRange((current) => ({ ...current, to: event.target.value }))} aria-label="To date" />
        </label>
      </div>

      {error ? <StateBlock error title="Could not load the usage" onRetry={() => setReloadKey((key) => key + 1)}>{error}</StateBlock> : null}

      {firstLoad ? <ModulesTable rows={[]} loading /> : null}

      {!error && usage ? (
        <div className={loading ? 'co-table-refreshing' : undefined} aria-busy={loading}>
          {rows.length > 0 ? <ModulesTable rows={rows} /> : <StateBlock icon="ti-email" title="No messages in these days">Choose another period to see what was sent.</StateBlock>}

          {usage.daily.length > 0 ? <DailyChart daily={usage.daily} /> : null}

          <div className="mu-notes">
            <p>
              <Icon className="ti ti-info-alt" />{' '}
              {usage.trackedSince
                ? <>Counting started on <strong>{dayLabel(usage.trackedSince, true)}</strong>; nothing sent before that day is included.</>
                : <>Nothing has been counted yet. Messages are counted from the day this page was installed.</>}
            </p>
            <p>These are the messages each provider accepted from this product, not the balance left in the provider&apos;s account. A long SMS can use more than one SMS credit, and messages sent from the provider&apos;s own dashboard are not counted here.</p>
            <p>The counts are kept for good: the routine clean-up of old notifications, emails and bot logs does not change them.</p>
          </div>
        </div>
      ) : null}
    </section>
  );
}
