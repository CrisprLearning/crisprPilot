// Orders that need staff attention (crispr-api /api/admin/commerce): an online
// checkout that was paid but not (fully) enrolled, or whose gift voucher had
// already been used on another order, or whose captured amount did not match.
// Pure helpers only, so they can be tested with node --test.
//
// order.attention: null | { reason, message, at, resolvedAt, resolvedBy: { id, name } | null, note, open }
// order.enrollment: null | { status: 'enrolled' | 'partial' | 'failed', source, at, items: [{ itemId, title, type, enrolled, reason }] }

export const ATTENTION_REASON_LABELS = {
  not_enrolled: 'Paid, not enrolled',
  partially_enrolled: 'Paid, partly enrolled',
  voucher_conflict: 'Voucher already used',
  amount_mismatch: 'Amount mismatch',
};

// Why an item was not enrolled, in words.
export const ENROLLMENT_REASON_LABELS = {
  unavailable: 'Item inactive or missing',
  no_validity: 'No validity set on the catalogue item',
};

export const ENROLLMENT_SOURCE_LABELS = {
  app: 'the app’s confirmation',
  webhook: 'the Razorpay webhook',
  reconcile: 'the reconciliation job',
  admin: 'a retry from the console',
};

// The label of a reason; `labels` are the API's own (filters.attentionReasons) when it sent them.
export function attentionLabel(reason, labels) {
  if (!reason) return '';
  return labels?.[reason] || ATTENTION_REASON_LABELS[reason] || String(reason).replace(/_/g, ' ');
}

// Whether the order is flagged and nobody has marked it handled yet.
export function hasOpenAttention(order) {
  const attention = order?.attention;
  if (!attention || !attention.reason) return false;
  if (typeof attention.open === 'boolean') return attention.open;
  return !attention.resolvedAt;
}

export function enrollmentReasonLabel(reason) {
  if (!reason) return '';
  return ENROLLMENT_REASON_LABELS[reason] || String(reason).replace(/_/g, ' ');
}

// The items whose enrolment can be tried again.
export function failedEnrollmentItems(order) {
  const items = order?.enrollment?.items;
  return Array.isArray(items) ? items.filter((item) => item && item.enrolled === false) : [];
}
