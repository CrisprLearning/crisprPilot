import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import FilterDropdown from '../FilterDropdown';
import StateBlock from '../StateBlock';
import { apiError } from '../../lib/api';
import { journeyLabel } from '../../lib/prepJourneys';
import { PERMS } from '../../lib/permissions';
import { getStudentAccess } from '../../lib/studentViewApi';
import { usePermission } from '../../lib/userStore';

// The Access tab of a student's page: every course, test series and e-book the
// student can open right now, and how they got it. Expired and suspended
// access is not here; Enrolled Courses keeps the ones that have run out.

const TYPES = {
  course: { label: 'Course', plural: 'Courses' },
  'test-series': { label: 'Test Series', plural: 'Test Series' },
  ebook: { label: 'E-book', plural: 'E-books' },
};

// 'YYYY-MM-DD', a plain day → "12 Nov 2026".
const dayLabel = (day) => (day ? new Date(`${day}T00:00:00Z`).toLocaleDateString('en-IN', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' }) : '—');

function GivenThrough({ item, canBatch, canOrder }) {
  const { batch, order } = item;
  const orderNo = order
    ? (canOrder ? <Link className="cd-enrolled-link" to={`/orders?order=${order.source}:${order.id}`} title="Open this order on Orders">#{order.number}</Link> : `#${order.number}`)
    : null;
  if (batch) {
    return (
      <>
        {canBatch ? <Link className="cd-enrolled-link" to={`/batch-detail?id=${batch.id}`} title="Open the batch page"><strong>{batch.name}</strong></Link> : <strong>{batch.name}</strong>}
        <small className="cd-enrolled-sub">Batch{order ? <> · Order {orderNo}</> : null}</small>
      </>
    );
  }
  if (order) return <><strong>Purchase</strong><small className="cd-enrolled-sub">Order {orderNo}</small></>;
  return item.source === 'Granted' ? 'Given by staff' : item.source;
}

export default function StudentAccessTab({ candidateId, name }) {
  const { can } = usePermission();
  const [state, setState] = useState({ items: null, error: '' });
  const [attempt, setAttempt] = useState(0);
  const [type, setType] = useState('');
  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  useEffect(() => {
    const controller = new AbortController();
    setState({ items: null, error: '' });
    getStudentAccess(candidateId, { signal: controller.signal })
      .then((items) => setState({ items, error: '' }))
      .catch((err) => { if (!controller.signal.aborted) setState({ items: null, error: apiError(err).message }); });
    return () => controller.abort();
  }, [candidateId, attempt]);

  const { items, error } = state;
  const present = Object.keys(TYPES).filter((key) => (items || []).some((item) => item.type === key));
  const shown = (items || []).filter((item) => !type || item.type === type);

  return (
    <section className="cd-enrolled">
      <div className="cd-enrolled-head">
        <h2>What {name} Can Access</h2>
        {present.length > 1 ? (
          <FilterDropdown
            label="All Types"
            ariaLabel="Type"
            align="right"
            value={type}
            onChange={setType}
            options={[
              { value: '', label: `All Types (${items.length})` },
              ...present.map((key) => ({ value: key, label: `${TYPES[key].plural} (${items.filter((item) => item.type === key).length})` })),
            ]}
          />
        ) : items?.length ? <span className="cd-pill is-ghost">{items.length} {items.length === 1 ? 'item' : 'items'}</span> : null}
      </div>
      {error ? (
        <div className="is-plain"><StateBlock error title="Could not load the student's access" onRetry={retry}>{error}</StateBlock></div>
      ) : !items ? (
        <div className="is-plain"><StateBlock icon="ti-reload">Loading access…</StateBlock></div>
      ) : items.length === 0 ? (
        <div className="is-plain"><StateBlock icon="ti-key" title="Nothing to access yet">This student cannot open any course, test series or e-book right now.</StateBlock></div>
      ) : (
        <div className="cd-enrolled-wrap">
          <table className="cd-enrolled-table" style={{ minWidth: 820 }}>
            <thead>
              <tr><th>#</th><th>Item</th><th>Type</th><th>Access</th><th>Given Through</th><th>Since</th><th>Valid Till</th></tr>
            </thead>
            <tbody>
              {shown.map((item, i) => {
                const sub = [item.code, journeyLabel(item.journeyType, item.journeyYear)].filter(Boolean).join(' · ');
                return (
                  <tr key={item.key}>
                    <td className="cd-td-muted">{i + 1}</td>
                    <td><strong>{item.title}</strong>{sub ? <small className="cd-enrolled-sub">{sub}</small> : null}</td>
                    <td><span className="cd-pill is-ghost is-sm">{TYPES[item.type]?.label || item.type}</span></td>
                    <td>{item.accessLevel}</td>
                    <td><GivenThrough item={item} canBatch={can(PERMS.BATCHES_VIEW)} canOrder={can(PERMS.ORDERS_VIEW)} /></td>
                    <td className="cd-td-muted">{dayLabel(item.givenOn)}</td>
                    <td className="cd-td-muted">{item.expiresOn ? `until ${dayLabel(item.expiresOn)}` : 'Unlimited'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
