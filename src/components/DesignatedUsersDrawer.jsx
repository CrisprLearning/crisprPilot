import React, { useEffect, useMemo, useState } from 'react';
import Icon from './Icon';
import { apiError } from '../lib/api';
import { getRefundApprovers, setRefundApprovers } from '../lib/refundsApi';
import { getPayoutApprovers, setPayoutApprovers } from '../lib/instructorPayoutsApi';
import { getScholarshipApprovers, setScholarshipApprovers } from '../lib/scholarshipsApi';
import './RefundPanels.css';

// Roles & Permissions → Designated Users: the users who approve or reject
// refund requests, and (a list of its own) the users who approve or reject
// instructor payouts. It is a designation of named users, not a permission of
// a role: an admin or super admin ticks who decides. Everyone who can open the
// page the requests are raised on can still raise one and read the list.

const KINDS = [
  {
    key: 'refund',
    tab: 'Refund approvers',
    icon: 'ti-back-left',
    load: getRefundApprovers,
    save: setRefundApprovers,
    page: 'Payments',
    permission: 'orders.view',
    what: 'refund requests',
    intro: 'The users ticked here approve or reject refund requests. Anyone who can open Payments can raise a request and read the Refunds page; only these users decide them, and never a request they raised themselves. Approving sends the money back through the payment gateway, or records the refund.',
  },
  {
    key: 'payout',
    tab: 'Payout approvers',
    icon: 'ti-money',
    load: getPayoutApprovers,
    save: setPayoutApprovers,
    page: 'Instructor Payouts',
    permission: 'payouts.view',
    what: 'instructor payouts',
    intro: 'The users ticked here approve or reject instructor payouts. Anyone who can open Instructor Payouts can initiate a payout and read Payout Requests; only these users decide them, and never a payout they initiated themselves. Approving pays the instructor through RazorpayX, or records a payment already made.',
  },
  {
    key: 'scholarship',
    tab: 'Scholarship approvers',
    icon: 'ti-medall',
    load: getScholarshipApprovers,
    save: setScholarshipApprovers,
    page: 'Scholarships',
    permission: 'scholarships.approve',
    what: 'scholarship requests',
    intro: 'The users ticked here approve or reject scholarship requests, and can put an applied concession back. Staff with the permission to request a scholarship raise the requests; only these users decide them, and never a request they raised themselves. Approving takes the concession off the unpaid installments of the fee order. A large concession needs two of them.',
  },
];

export default function DesignatedUsersDrawer({ onClose, showToast }) {
  const [kindKey, setKindKey] = useState('refund');
  const [dirtyKind, setDirtyKind] = useState(false);
  const kind = KINDS.find((entry) => entry.key === kindKey);

  return (
    <div className="legacy-modal-backdrop is-drawer active rf-drawer" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="legacy-modal-dialog" role="dialog" aria-modal="true" aria-label="Designated users">
        <div className="legacy-modal-header">
          <h3><Icon className="ti ti-id-badge" /> Designated Users</h3>
          <button type="button" className="legacy-modal-close" onClick={onClose} aria-label="Close"><Icon className="ti ti-close" /></button>
        </div>
        <div className="rf-kind-tabs" role="tablist" aria-label="What they approve">
          {KINDS.map((entry) => (
            <button key={entry.key} type="button" role="tab" aria-selected={entry.key === kindKey} className={`rf-kind-tab ${entry.key === kindKey ? 'is-on' : ''}`} disabled={dirtyKind && entry.key !== kindKey}
              title={dirtyKind && entry.key !== kindKey ? 'Save or discard the changes first' : undefined} onClick={() => setKindKey(entry.key)} data-testid={`designated-tab-${entry.key}`}>
              <Icon className={`ti ${entry.icon}`} /> {entry.tab}
            </button>
          ))}
        </div>
        <DesignatedList key={kind.key} kind={kind} onClose={onClose} showToast={showToast} onDirty={setDirtyKind} />
      </div>
    </div>
  );
}

function DesignatedList({ kind, onClose, showToast, onDirty }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [chosen, setChosen] = useState(() => new Set());
  const [query, setQuery] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    kind.load({ signal: controller.signal })
      .then((result) => {
        setData(result);
        setChosen(new Set(result.approvers.map((user) => user.id)));
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(apiError(err, 'Could not load the designated users.').message);
      });
    return () => controller.abort();
  }, [kind]);

  const saved = useMemo(() => new Set((data?.approvers || []).map((user) => user.id)), [data]);
  const dirty = chosen.size !== saved.size || [...chosen].some((id) => !saved.has(id));
  const canDesignate = Boolean(data?.canDesignate);
  useEffect(() => { onDirty?.(dirty); return () => onDirty?.(false); }, [dirty, onDirty]);
  const term = query.trim().toLowerCase();
  const users = (data?.users || []).filter((user) => !term || `${user.name} ${user.email} ${(user.roles || []).join(' ')}`.toLowerCase().includes(term));

  function toggle(id) {
    setChosen((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  async function save() {
    if (saving || !dirty) return;
    setSaving(true);
    setError('');
    try {
      const result = await kind.save([...chosen]);
      setData(result);
      setChosen(new Set(result.approvers.map((user) => user.id)));
      showToast?.('success', 'Designated Users Saved', result.approvers.length
        ? `${result.approvers.map((user) => user.name).join(', ')} can approve or reject ${kind.what}.`
        : `Nobody is designated: ${kind.what} cannot be approved until someone is.`);
    } catch (err) {
      setError(apiError(err, 'Could not save the designated users.').message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="rf-drawer-body">
        <div className="legacy-modal-body">
          <div>
            <p className="rf-section-title"><Icon className={`ti ${kind.icon}`} /> {kind.tab}</p>
            <p className="field-static-label" style={{ margin: '6px 0 0' }}>{kind.intro}</p>
          </div>

          {data && !canDesignate ? <p className="rf-note is-warning"><Icon className="ti ti-lock" /> <span>Only an admin or super admin can change who is designated. You can see the list.</span></p> : null}
          {data && chosen.size === 1 && canDesignate ? <p className="rf-note is-warning"><Icon className="ti ti-info-alt" /> <span>With a single approver, a request that approver raises has nobody to decide it. Designate at least two users.</span></p> : null}
          {data && chosen.size === 0 ? <p className="rf-note is-warning"><Icon className="ti ti-alert" /> <span>Nobody is designated, so none of the {kind.what} can be approved or rejected.</span></p> : null}
          {error ? <p className="rf-note is-error" role="alert"><Icon className="ti ti-alert" /> <span>{error}</span></p> : null}

          {!data && !error ? <p className="field-static-label">Loading users…</p> : null}

          {data ? (
            <>
              <div className="search-wrapper" style={{ maxWidth: 'none' }}>
                <Icon className={`ti ${query ? 'ti-close' : 'ti-search'}`} onClick={() => setQuery('')} />
                <input aria-label="Search users by name, email or role" type="text" className="search-input" placeholder="Search users by name, email or role..." value={query} maxLength={80} onChange={(event) => setQuery(event.target.value)} />
              </div>
              <ul className="rf-users" data-testid="designated-users-list">
                {users.map((user) => {
                  const on = chosen.has(user.id);
                  // Someone who cannot open Payments could not see the requests: they can be removed, not added.
                  const blocked = !canDesignate || (!on && (!user.hasAccess || !user.active));
                  return (
                    <li key={user.id}>
                      <label className={`${on ? 'is-on' : ''} ${blocked ? 'is-off' : ''}`}>
                        <input type="checkbox" checked={on} disabled={blocked || saving} onChange={() => toggle(user.id)} aria-label={`Designate ${user.name}`} />
                        <span className="rf-user-main">
                          <strong>{user.name}</strong>
                          <small>{user.email}</small>
                          {!user.active ? <small className="rf-user-warn">This account is switched off.</small> : null}
                          {user.active && !user.hasAccess ? <small className="rf-user-warn">Cannot open {kind.page} (no {kind.permission} permission), so cannot be designated.</small> : null}
                          {user.designated && user.designatedBy?.name ? <small>Designated by {user.designatedBy.name}</small> : null}
                        </span>
                        <span className="rf-user-roles">{(user.roles || []).map((role) => <span key={role}>{role.replace(/_/g, ' ')}</span>)}</span>
                      </label>
                    </li>
                  );
                })}
                {users.length === 0 ? <li className="field-static-label">No users match “{query}”.</li> : null}
              </ul>
            </>
          ) : null}
        </div>

        <div className="legacy-modal-footer">
          <span className="field-static-label" style={{ marginRight: 'auto' }}>{data ? `${chosen.size} designated` : ''}</span>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={saving}>{dirty ? 'Cancel' : 'Close'}</button>
          {canDesignate ? <button type="button" className="legacy-btn legacy-btn-success" onClick={save} disabled={saving || !dirty} data-testid="designated-users-save"><Icon className="ti ti-check" /> {saving ? 'Saving…' : 'Save'}</button> : null}
        </div>
    </div>
  );
}
