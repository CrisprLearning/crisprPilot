import { api, idempotent, newIdempotencyKey } from './api';

// Refunds with an approval (crispr-api /api/admin/commerce/refunds; see
// docs/REFUNDS_API.md there).
//
//   - Anyone who can open Payments (orders.view) sees every request and can
//     raise one on a PAID payment, for all or part of what is left on it.
//   - Only a DESIGNATED approver approves or rejects, and never a request
//     they raised themselves. Who is designated is set by an admin or super
//     admin under Roles & Permissions → Designated Users.
//   - Whoever raised a request can revoke it while it is pending.
//   - Approving initiates the refund: a payment a gateway took (Razorpay,
//     Zoho Payments) is sent back through that gateway; any other is recorded
//     as paid back by the mode the approver names.
//
// Every amount is a whole number of the currency's MINOR unit, with its `currency` beside it (src/lib/money.js); times are epoch seconds.
const BASE = '/admin/commerce';

export const REASON_MAX = 240;

export const REFUND_STATUS_META = {
  pending: { label: 'Awaiting approval', pill: 'pending', icon: 'ti-time' },
  processing: { label: 'Processing at gateway', pill: 'pending', icon: 'ti-reload' },
  refunded: { label: 'Refunded', pill: 'active', icon: 'ti-check' },
  rejected: { label: 'Rejected', pill: 'inactive', icon: 'ti-close' },
  revoked: { label: 'Revoked', pill: 'inactive', icon: 'ti-back-left' },
};
export const REFUND_STATUSES = Object.keys(REFUND_STATUS_META);
export function refundStatusMeta(status) {
  return REFUND_STATUS_META[status] || { label: status || '—', pill: 'pending', icon: 'ti-time' };
}

// The gateways that send a refund back themselves, by the method a payment carries.
export const REFUND_GATEWAY_LABELS = { razorpay: 'Razorpay', zoho_payments: 'Zoho Payments' };

/** The gateway that would send this payment back on approval, or null when the refund is only recorded. */
export function refundGatewayOf(payment) {
  return payment?.reference && REFUND_GATEWAY_LABELS[payment?.method] ? REFUND_GATEWAY_LABELS[payment.method] : null;
}

// { rows, total, lastPage, counts: { pending, processing, refunded, rejected, revoked }, viewer: { id, canApprove, canDesignate } }
export async function listRefunds({ status, q, mine, page = 1, perPage = 20 } = {}, config) {
  const params = { page, perPage };
  if (status) params.status = status;
  if (q) params.q = q;
  if (mine) params.mine = 1;
  const { data } = await api.get(`${BASE}/refunds`, { ...(config || {}), params });
  const meta = data?.meta || {};
  return {
    rows: Array.isArray(data?.data) ? data.data : [],
    total: Number(meta.total) || 0,
    lastPage: Number(meta.last_page) || 1,
    counts: meta.counts || {},
    viewer: meta.viewer || { id: '', canApprove: false, canDesignate: false },
  };
}

// Ask for a refund of a paid payment (a row of the payments list: its `source` and `id`).
export async function raiseRefund({ source, paymentId, amount, reason }, options = {}) {
  const { data } = await api.post(`${BASE}/refunds`, { source, paymentId, amount, reason }, idempotent(options.idempotencyKey));
  return data.data;
}

// Approve: `via` is 'gateway' (the default for a gateway payment) or 'record'; `mode` is how a recorded refund was paid back.
export async function approveRefund(id, { via, mode, note } = {}, options = {}) {
  const body = {};
  if (via) body.via = via;
  if (mode) body.mode = mode;
  if (note) body.note = note;
  const { data } = await api.post(`${BASE}/refunds/${encodeURIComponent(id)}/approve`, body, idempotent(options.idempotencyKey));
  return data.data;
}

export async function rejectRefund(id, note, options = {}) {
  const { data } = await api.post(`${BASE}/refunds/${encodeURIComponent(id)}/reject`, { note }, idempotent(options.idempotencyKey));
  return data.data;
}

export async function revokeRefund(id) {
  const { data } = await api.post(`${BASE}/refunds/${encodeURIComponent(id)}/revoke`, {});
  return data.data;
}

// Ask the gateway what became of a refund that is `processing`.
export async function checkRefund(id) {
  // Each press asks the gateway afresh: its own key, so it is never answered with the last press's answer.
  const { data } = await api.post(`${BASE}/refunds/${encodeURIComponent(id)}/check`, {}, idempotent(newIdempotencyKey()));
  return data.data;
}

// { approvers: [user], users: [user], canDesignate } where user is
// { id, name, email, roles, active, hasAccess, designated, designatedAt, designatedBy }
export async function getRefundApprovers(config) {
  const { data } = await api.get(`${BASE}/refund-approvers`, config);
  return data.data;
}

export async function setRefundApprovers(userIds) {
  const { data } = await api.put(`${BASE}/refund-approvers`, { userIds });
  return data.data;
}
