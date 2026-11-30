import { orderModeLabel } from './paymentModes';

// ─── Orders ↔ Payments domain helpers ────────────────────────────────────────
// One order (a purchase of a catalog item) has exactly one INITIAL payment and
// zero or more FOLLOW_UP payments. Orders are either FULL (settled by the
// initial payment) or INSTALLMENTS (initial payment + a per-order schedule).
//
// Payment record shape (built from the API by studentViewApi.toOrdersAndPayments;
// fields the API does not send are simply absent):
//   { id, paymentNumber, orderId, orderNumber, customer, itemTitle,
//     paymentMode: 'FULL' | 'INSTALLMENTS',
//     kind: 'INITIAL' | 'FOLLOW_UP', installmentNo, label,
//     baseAmount, gstAmount, amount,
//     channel: 'ONLINE' | 'OFFLINE', method, reference,
//     dueDate, paidAt,                                  // UNIX seconds
//     status: 'paid' | 'pending' | 'scheduled' | 'failed' }
//
// 'scheduled' = not yet paid; it becomes 'overdue' once dueDate has passed.

export const PAYMENT_MODES = ['FULL', 'INSTALLMENTS'];
export const PAYMENT_CHANNELS = ['ONLINE', 'OFFLINE'];

export function nowSec() {
  return Math.floor(Date.now() / 1000);
}

/** Resolves 'scheduled' → 'overdue' when the due date has passed. */
export function effectiveStatus(payment, now = nowSec()) {
  if (payment.status === 'scheduled' && payment.dueDate && payment.dueDate < now) return 'overdue';
  return payment.status;
}

export function isSettled(payment) {
  return payment.status === 'paid';
}

export function paymentLabel(payment) {
  if (payment.label) return payment.label;
  if (payment.kind === 'INITIAL') return payment.paymentMode === 'INSTALLMENTS' ? 'Installment 1 (initial)' : 'Full payment';
  return `Installment ${payment.installmentNo}`;
}

// What a payment's method is called. A payment mode of Settings → Payments
// (switched on or not: an old record keeps its mode) carries the label staff
// gave it; what is left are the names of the gateways and of methods only a
// gateway reports, which are not modes anyone can pick.
export function methodLabel(method) {
  if (!method) return '—';
  const configured = orderModeLabel(method);
  if (configured) return configured;
  const map = { razorpay: 'Razorpay', zoho_payments: 'Zoho Payments', gateway: 'Payment gateway', wallet: 'Wallet' };
  return map[method] || String(method).replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
}

export function methodIcon(method) {
  if (method === 'card' || method === 'razorpay' || method === 'zoho_payments') return 'ti-credit-card';
  if (method === 'upi') return 'ti-mobile';
  if (method === 'wallet') return 'ti-wallet';
  if (method === 'netbanking' || method === 'bank_transfer') return 'ti-desktop';
  if (method === 'cheque' || method === 'dd') return 'ti-receipt';
  return 'ti-money';
}

export function statusMeta(status) {
  switch (status) {
    case 'paid':      return { label: 'Paid',      pill: 'active',   tone: 'good' };
    case 'pending':   return { label: 'Pending',   pill: 'pending',  tone: 'warn' };
    case 'scheduled': return { label: 'Upcoming',  pill: 'pending',  tone: 'info' };
    case 'overdue':   return { label: 'Overdue',   pill: 'inactive', tone: 'bad' };
    case 'failed':    return { label: 'Failed',    pill: 'inactive', tone: 'bad' };
    default:          return { label: status || '—', pill: 'pending', tone: 'info' };
  }
}

/**
 * Aggregates an order's payments into paid / outstanding / next-due figures.
 * `payments` may be the global list — it is filtered by orderId here.
 */
export function summarizeOrder(order, payments, now = nowSec()) {
  const rows = payments
    .filter((p) => p.orderId === order.id)
    .map((p) => ({ ...p, status: effectiveStatus(p, now) }))
    .sort((a, b) => (a.installmentNo || 0) - (b.installmentNo || 0));

  const paid = rows.filter(isSettled).reduce((sum, p) => sum + p.amount, 0);
  const total = order.totalAmount;
  const outstanding = Math.max(0, total - paid);
  const overdue = rows.filter((p) => p.status === 'overdue');
  const upcoming = rows.filter((p) => p.status === 'scheduled' || p.status === 'pending');
  const nextDue = [...overdue, ...upcoming].sort((a, b) => (a.dueDate || 0) - (b.dueDate || 0))[0] || null;
  const paidPct = total > 0 ? Math.min(100, Math.round((paid / total) * 100)) : 0;

  let state;
  if (rows.some((p) => p.kind === 'INITIAL' && p.status === 'failed') && paid === 0) state = 'failed';
  else if (outstanding <= 0) state = 'settled'; // amounts are whole paise
  else if (overdue.length) state = 'overdue';
  else if (paid > 0) state = 'partial';
  else state = 'unpaid';

  return { rows, paid, total, outstanding, paidPct, overdue, upcoming, nextDue, state };
}

export function orderStateMeta(state) {
  switch (state) {
    case 'settled': return { label: 'Paid in full',    tone: 'good' };
    case 'partial': return { label: 'Partially paid',  tone: 'info' };
    case 'overdue': return { label: 'Overdue',         tone: 'bad' };
    case 'failed':  return { label: 'Payment failed',  tone: 'bad' };
    default:        return { label: 'Awaiting payment', tone: 'warn' };
  }
}
