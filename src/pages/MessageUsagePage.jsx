import React, { useEffect, useMemo, useState } from 'react';
import Icon from '../components/Icon';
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
  email: { label: 'Email', icon: 'ti-email', unit: 'emails' },
  sms: { label: 'SMS', icon: 'ti-mobile', unit: 'SMS' },
  whatsapp: { label: 'WhatsApp', icon: 'ti-comment-alt', unit: 'messages' },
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
function Trend({ sent, previous }) {
  if (!previous) return <span className="mu-trend is-flat">{sent ? 'Nothing in the days before' : 'No change'}</span>;
  const change = Math.round(((sent - previous) / previous) * 100);
  if (change === 0) return <span className="mu-trend is-flat">Same as the days before</span>;
  return (
    <span className={`mu-trend ${change > 0 ? 'is-up' : 'is-down'}`}>
      <Icon className={`ti ${change > 0 ? 'ti-arrow-up' : 'ti-arrow-down'}`} /> {Math.abs(change)}% {change > 0 ? 'more' : 'less'} than the days before ({number(previous)})
    </span>
  );
}

function ChannelCard({ channel }) {
  const meta = CHANNELS[channel.channel];
  return (
    <article className={`mu-card mu-${channel.channel}`} data-testid={`mu-card-${channel.channel}`}>
      <header className="mu-card-head">
        <span className="mu-card-icon"><Icon className={`ti ${meta.icon}`} /></span>
        <h3>{meta.label}</h3>
      </header>
      <p className="mu-total"><strong>{number(channel.sent)}</strong> <span>{meta.unit} sent</span></p>
      <p className="mu-sub">
        <Trend sent={channel.sent} previous={channel.previousSent} />
        {channel.failed > 0 ? <span className="mu-failed">{number(channel.failed)} failed</span> : null}
      </p>

      <h4 className="mu-modules-title">By module</h4>
      {channel.modules.length === 0 ? <p className="mu-none">Nothing was sent in these days.</p> : (
        <ul className="mu-modules">
          {channel.modules.map((module) => (
            <li key={module.module}>
              <div className="mu-module-line">
                <span className="mu-module-name">{module.label}</span>
                <span className="mu-module-count">{number(module.sent)} <em>{module.share}%</em></span>
              </div>
              <div className="mu-bar" role="img" aria-label={`${module.label}: ${module.share}% of ${meta.label}`}><span style={{ width: `${Math.max(module.share, module.sent ? 1.5 : 0)}%` }} /></div>
              {module.failed > 0 ? <p className="mu-module-failed">{number(module.failed)} failed</p> : null}
            </li>
          ))}
        </ul>
      )}
    </article>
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
  const channels = usage ? ORDER.map((key) => usage.channels.find((item) => item.channel === key)).filter(Boolean) : [];

  return (
    <section className="message-usage-page">
      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="ti ti-bar-chart" /></span>
          <div>
            <h2>Messaging Usage</h2>
            <p>How many emails, SMS and WhatsApp messages were sent, and how much of each came from every part of the product.</p>
          </div>
        </div>
      </div>

      <div className="mu-filters">
        <div className="mu-presets" role="group" aria-label="Quick ranges">
          {quick.map((item) => (
            <button key={item.key} type="button" className={activePreset === item.key ? 'is-on' : ''} aria-pressed={activePreset === item.key} onClick={() => setRange({ from: item.from, to: item.to })}>{item.label}</button>
          ))}
        </div>
        <label className="co-date-filter">From
          <input type="date" value={range.from} max={range.to || today} onChange={(event) => setRange((current) => ({ ...current, from: event.target.value }))} aria-label="From date" />
        </label>
        <label className="co-date-filter">To
          <input type="date" value={range.to} min={range.from || undefined} max={today} onChange={(event) => setRange((current) => ({ ...current, to: event.target.value }))} aria-label="To date" />
        </label>
      </div>

      {error ? (
        <div className="empty-state" role="alert">
          <Icon className="ti ti-alert" />
          <h4>Could Not Load The Usage</h4>
          <p>{error}</p>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setReloadKey((key) => key + 1)}><Icon className="ti ti-reload" /> Retry</button>
        </div>
      ) : null}

      {!error && !usage && loading ? <p className="mu-loading" role="status">Loading the usage…</p> : null}

      {!error && usage ? (
        <div className={loading ? 'mu-body is-loading' : 'mu-body'} aria-busy={loading}>
          <div className="mu-cards">{channels.map((channel) => <ChannelCard key={channel.channel} channel={channel} />)}</div>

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
