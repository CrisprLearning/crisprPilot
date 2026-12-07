import { api, idempotent } from './api';

// Orders, payments and their reports (crispr-api, /api/admin/commerce; see
// docs/COMMERCE_API.md there). Reading needs orders.view; marking a fee
// installment paid or moving its due date needs payments.record; updating the
// delivery of a book / merchandise order needs orders.deliver.
//
// The API reads two tables as one list and says which a row came from in
// `source`:
//   online  a cart paid through the student checkout (Razorpay)
//   fee     a course fee schedule: paid in full or by installments
// Every amount, sent or received, is a whole number of the currency's MINOR unit, with its `currency` beside it (src/lib/money.js
// shows it and reads what staff type); dates are YYYY-MM-DD days on the institute's calendar (Settings → Localisation timezone).
const BASE = '/admin/commerce';

export const REFERENCE_MAX = 80;
export const INVOICE_MAX = 40;
export const NOTE_MAX = 160;
export const DELIVERY_FIELD_MAX = 80; // courier, tracking number

// Where an order came from: the website / app checkout, a walk-in order a
// staff member entered by hand, or a course fee schedule.
export const SOURCE_LABELS = { online: 'Online', manual: 'Manual', fee: 'Fee schedule' };
export const SOURCE_ICONS = { online: 'ti-credit-card', manual: 'ti-pencil', fee: 'ti-layout-list-thumb' };

// `order.orderStatus`: where the order itself stands, apart from how much of it is paid.
// A cancelled, partially refunded or refunded order is CLOSED: nothing more is owed on it.
export const ORDER_LIFECYCLE_META = {
  placed: { label: 'Placed', pill: 'pending' },
  confirmed: { label: 'Confirmed', pill: 'active' },
  cancelled: { label: 'Cancelled', pill: 'inactive' },
  partially_refunded: { label: 'Partially Refunded', pill: 'inactive' },
  refunded: { label: 'Refunded', pill: 'inactive' },
};
export const CLOSED_ORDER_STATUSES = ['cancelled', 'partially_refunded', 'refunded'];
export function isClosedOrder(order) {
  return CLOSED_ORDER_STATUSES.includes(order?.orderStatus);
}
export const ORDER_LIFECYCLE = Object.keys(ORDER_LIFECYCLE_META);
export function orderLifecycleMeta(status) {
  return ORDER_LIFECYCLE_META[status] || { label: status || '—', pill: 'pending' };
}

// `order.orderType`
export const ORDER_TYPE_LABELS = { course_enrolment: 'Course Enrolment', item_purchase: 'Item Purchase', delivery: 'Delivery Order (Physical)' };

// How a payment is made and a refund paid back is NOT listed here: the modes on offer are the
// ones switched on in Settings → Payments (src/lib/paymentModes.js: useOrderModes, useRefundModes).
// The API checks the same list, and sends it as `recordableMethods` / `manualMethods` /
// `refundModes` of getCommerceFilters, with `methodLabels` naming every method a record may carry.

export const ORDER_STATUS_META = {
  paid: { label: 'Paid', pill: 'active' },
  partial: { label: 'Partially paid', pill: 'pending' },
  overdue: { label: 'Overdue', pill: 'inactive' },
  pending: { label: 'Awaiting payment', pill: 'pending' },
  // Not paid in full, and nothing more is owed: the order was cancelled or refunded.
  closed: { label: 'No balance due', pill: 'inactive' },
};

export function orderStatusMeta(status) {
  return ORDER_STATUS_META[status] || { label: status || '—', pill: 'pending' };
}

// `items[].type` is the cart line type. New orders carry one of these; older
// orders may carry another string or none, which is shown as it is.
export const ITEM_TYPE_LABELS = {
  course: 'Course',
  test_series: 'Test Series',
  book: 'Book',
  merchandise: 'Merchandise',
};

// Physical products, delivered to the order's billing address.
const PRODUCT_ITEM_TYPES = ['book', 'merchandise'];

// Older carts stored the label ("Test Series") instead of the slug.
const itemTypeKey = (type) => String(type ?? '').trim().toLowerCase().replace(/\s+/g, '_');

export function itemTypeLabel(type) {
  if (type === undefined || type === null) return '';
  return ITEM_TYPE_LABELS[itemTypeKey(type)] || String(type);
}

// The distinct kinds of item on an order, as labels: ['Course', 'Book'].
export function orderItemTypes(order) {
  return [...new Set((order?.items || []).map((item) => itemTypeLabel(item?.type)).filter(Boolean))];
}

// Whether an order has a book or merchandise line. For "is there a delivery
// to track" read `order.delivery` instead: it is set only once such an order
// is paid, so this is what still answers for an unpaid product order.
export function orderHasProduct(order) {
  return (order?.items || []).some((item) => PRODUCT_ITEM_TYPES.includes(itemTypeKey(item?.type)));
}

// `order.delivery.status` of a paid online order with a book or merchandise
// line: the delivery pipeline, in the order it runs. `received` is where such
// an order starts (paid, nobody has touched it); `cancelled` can end it at
// any stage before completed; a completed order can be `called_back` (the
// buyer wants a refund, a reverse pickup is arranged) and then `returned` to
// inventory. `action` names the step that moves an order to that status.
// The API stores "despatched"; the console shows it as "Dispatched".
export const DELIVERY_STATUS_META = {
  received: { label: 'Received', pill: 'pending', icon: 'ti-download', action: 'Move back to Received' },
  processing: { label: 'Processing', pill: 'info', icon: 'ti-package', action: 'Start Processing' },
  despatched: { label: 'Dispatched', pill: 'info', icon: 'ti-truck', action: 'Mark Dispatched' },
  completed: { label: 'Completed', pill: 'active', icon: 'ti-check', action: 'Mark Completed' },
  called_back: { label: 'Called Back', pill: 'pending', icon: 'ti-back-left', action: 'Call Back' },
  returned: { label: 'Returned', pill: 'inactive', icon: 'ti-archive', action: 'Move Back To Inventory' },
  cancelled: { label: 'Cancelled', pill: 'inactive', icon: 'ti-close', action: 'Cancel Delivery' },
};

export const DELIVERY_STATUSES = Object.keys(DELIVERY_STATUS_META);

// The step that moves each status forward. What an order can actually move
// to is `order.delivery.next`, which the API works out (a cancelled order
// goes back to inventory only when it had been dispatched).
export const DELIVERY_NEXT = { received: 'processing', processing: 'despatched', despatched: 'completed', completed: 'called_back', called_back: 'returned', cancelled: 'returned' };

// The most a call back can be said to have cost, in minor units (1,00,000.00 of the institute's currency).
export const CALLBACK_COST_MAX = 10000000;

// The body of a delivery update: only what was given is sent.
function deliveryBody({ status, courierCode, courier, trackingNumber, weightGrams, callbackCost, callbackNote }) {
  const body = { status };
  // The courier is one of Settings (delivery.couriers), sent by its code; `courier` is the name staff typed for "Other".
  if (courierCode !== undefined) body.courierCode = courierCode;
  if (courier !== undefined) body.courier = courier;
  if (trackingNumber !== undefined) body.trackingNumber = trackingNumber;
  // The packed weight, when the dispatch books the consignment with the courier (Delhivery).
  if (weightGrams !== undefined) body.weightGrams = weightGrams;
  if (callbackCost !== undefined) body.callbackCost = callbackCost;
  if (callbackNote !== undefined) body.callbackNote = callbackNote;
  return body;
}

export function deliveryStatusMeta(status) {
  return DELIVERY_STATUS_META[status] || { label: status || '—', pill: 'pending', icon: 'ti-package', action: '' };
}

// `itemType` filter of the orders list: what the order is for.
export const ITEM_TYPE_FILTERS = [
  { value: 'course', label: 'Courses' },
  { value: 'test_series', label: 'Test Series' },
  { value: 'product', label: 'Books & Materials' },
];

// Drop empty filters so the query string carries only what was chosen.
function clean(params) {
  const out = {};
  Object.entries(params || {}).forEach(([key, value]) => {
    if (value === undefined || value === null || value === '') return;
    if (Array.isArray(value) && value.length === 0) return;
    out[key] = value;
  });
  return out;
}

function page(data) {
  const meta = data?.meta || {};
  return {
    rows: Array.isArray(data?.data) ? data.data : [],
    total: Number(meta.total) || 0,
    page: Number(meta.page) || 1,
    perPage: Number(meta.per_page) || 0,
    lastPage: Number(meta.last_page) || 1,
  };
}

// { catalog: [{ id, code, title }], batches: [{ id, name }], sources, orderStatuses,
//   paymentStatuses, paymentModes, methods, recordableMethods, manualMethods, refundModes, creators: [{ id, name }] }
// `creators` are the staff who have created manual orders.
export async function getCommerceFilters(config) {
  const { data } = await api.get(`${BASE}/filters`, config);
  const options = data?.data || {};
  return {
    catalog: options.catalog || [],
    batches: options.batches || [],
    methods: options.methods || [],
    recordableMethods: options.recordableMethods || [],
    manualMethods: options.manualMethods || [],
    refundModes: options.refundModes || [],
    methodLabels: options.methodLabels || {},
    creators: options.creators || [],
    // { reason: label } of the orders flagged for attention (paid, not enrolled; voucher already used…).
    attentionReasons: options.attentionReasons || {},
  };
}

// ── Manual (walk-in) orders ──────────────────────────────────────────────────
// Created by staff from the console (orders.create). A manual order is one of
// the same orders as an online one (same numbers, same shape, same delivery
// and reports) with `source: 'manual'`, who created it and how it was paid.

// Students and leads matching a name, mobile or email, for the customer search:
// [{ kind: 'student' | 'lead', id, name, countryCode, mobile, email, city, lastAddress }]
export async function searchCustomers(q, config) {
  const { data } = await api.get(`${BASE}/customers`, { ...config, params: { q } });
  return Array.isArray(data?.data) ? data.data : [];
}

// Every active catalog item, for the item picker:
// [{ id, code, title, type, price, originalPrice, maxQuantity, stock }] (prices in minor units, with `currency`).
export async function listSellableItems(config) {
  const { data } = await api.get(`${BASE}/sellable-items`, config);
  return Array.isArray(data?.data) ? data.data : [];
}

// What the order would come to, priced by the API exactly as it will be stored:
// { items, subtotal, discount, taxes, otherCharges, extras, total, orderType }.
export async function quoteManualOrder({ items, discount }, config) {
  const { data } = await api.post(`${BASE}/orders/manual/quote`, clean({ items, discount: discount || undefined }), config);
  return data.data;
}

// { customer: { candidateId } | { name, countryCode, mobile, email?, leadId? }, items: [{ code, quantity }],
//   discount?, discountNote?, orderDate?, batchId?, address?, payment: { status, amountPaid?, method?, reference?, paidOn? }, note? }
// Resolves with the order (as getOrder gives it) plus `notEnrolled: [code]`.
// 409 customer_exists (with `customer`) when a new customer's mobile belongs to a student already.
// `allowBackorder: true` takes an order for more of an item than is in stock, once staff confirmed it;
// without it such an order is 409 insufficient_stock, with `shortages: [{ code, title, inStock, ordered }]`.
// `options.idempotencyKey` is sent as the Idempotency-Key (one per open form; see useSubmitOnce).
export async function createManualOrder(order, options = {}) {
  const { data } = await api.post(`${BASE}/orders/manual`, order, idempotent(options.idempotencyKey));
  return data.data;
}

// Money received later on a manual order that was not paid in full.
export async function recordManualOrderPayment(id, { amount, method, reference, paidOn, note }, options = {}) {
  const { data } = await api.post(`${BASE}/orders/manual/${encodeURIComponent(id)}/payments`, clean({ amount, method, reference, paidOn, note }), idempotent(options.idempotencyKey));
  return data.data;
}

// The address and the note of a manual order, while it is still editable (409 order_not_editable after).
export async function updateManualOrder(id, changes) {
  const { data } = await api.patch(`${BASE}/orders/manual/${encodeURIComponent(id)}`, changes);
  return data.data;
}

// Cancels an online or manual order (orders.refund). Its delivery, when not sent yet, is cancelled with it.
export async function cancelOrder(source, id, note) {
  const { data } = await api.post(`${BASE}/orders/${encodeURIComponent(source)}/${encodeURIComponent(id)}/cancel`, clean({ note }));
  return data.data;
}

// ── Orders needing attention ─────────────────────────────────────────────────
// An online order paid but not (fully) enrolled, or whose voucher was already
// used, carries `attention` (see src/lib/orderAttention.js). Both need
// payments.record or orders.create and resolve with the order detail.

// Runs the enrolment again for the items that were not enrolled (422 when none is left to retry).
export async function retryOrderEnrollment(id) {
  const { data } = await api.post(`${BASE}/orders/online/${encodeURIComponent(id)}/attention/retry-enrolment`, {});
  return data.data;
}

// Marks the attention handled, with an optional note.
export async function resolveOrderAttention(id, note) {
  const { data } = await api.post(`${BASE}/orders/online/${encodeURIComponent(id)}/attention/resolve`, clean({ note }));
  return data.data;
}

// A refund is not recorded from here: it is requested and approved (src/lib/refundsApi.js).

// ── Invoice and payment receipts ─────────────────────────────────────────────
// An order has ONE invoice, against the order, and ONE receipt per payment made on it.

// The invoice first, then the receipts in the order the payments were made:
// [{ key, kind: 'invoice' | 'receipt', title, fileName, number (null until first opened), date, amount, method }]
export async function listOrderDocuments(source, id, config) {
  const { data } = await api.get(`${BASE}/orders/${encodeURIComponent(source)}/${encodeURIComponent(id)}/documents`, config);
  return Array.isArray(data?.data) ? data.data : [];
}

// One of them as a PDF (a Blob), drawn by the API from the order as it stands.
export async function fetchOrderDocumentPdf(source, id, key, config) {
  const { data } = await api.get(`${BASE}/orders/${encodeURIComponent(source)}/${encodeURIComponent(id)}/documents/${encodeURIComponent(key)}/pdf`, { ...config, responseType: 'blob' });
  return data instanceof Blob ? data : new Blob([data], { type: 'application/pdf' });
}

// The order's audit log, newest first: [{ id, action, values, note, actor, actorName, at }]
export async function listOrderEvents(source, id, config) {
  const { data } = await api.get(`${BASE}/orders/${encodeURIComponent(source)}/${encodeURIComponent(id)}/events`, config);
  return Array.isArray(data?.data) ? data.data : [];
}

// filters: { q, source, status, orderStatus, attention (open | any), method, createdBy, itemType, delivery, catalogCodes, batchIds, candidateId, from, to, sort, direction, page, perPage }
// (`source`: online | manual | fee; `orderStatus`: one of ORDER_LIFECYCLE; `method`: how it was paid; `createdBy`: the staff member who entered a manual order.)
// (`itemType`: course | test_series | product keeps the orders for that kind of item;
//  `delivery`: one of DELIVERY_STATUSES keeps only orders whose delivery stands there, `any` every delivered order.)
// Resolves with { rows, total, page, perPage, lastPage }. An order is
// { source, id, orderNumber, orderedAt, orderDate, status, paymentMode, total, paid, outstanding,
//   customer: { candidateId, name, email, countryCode, mobile }, items: [{ code, title, type, unitPrice, quantity, amount }],
//   itemTitle, subtotal, discount, voucherCode, extras, taxes, otherCharges, billingAddress,
//   gateway, gatewayOrderId, gatewayPaymentId,
//   delivery: null | { status, courier, trackingNumber, updatedAt (epoch seconds) } }
// `delivery` is null unless the order is a paid online one with a book or merchandise line.
export async function listOrders(filters, config) {
  const { data } = await api.get(`${BASE}/orders`, { ...config, params: clean(filters) });
  return page(data);
}

// { orders, paid, partial, overdue, pending, needsAttention, billed, collected, feesOutstanding } for the same filters.
export async function getOrderSummary(filters, config) {
  const { data } = await api.get(`${BASE}/orders/summary`, { ...config, params: clean(filters) });
  return data.data;
}

// One order plus `payments`. A fee order is addressed by the id of any of its installments.
export async function getOrder(source, id, config) {
  const { data } = await api.get(`${BASE}/orders/${encodeURIComponent(source)}/${encodeURIComponent(id)}`, config);
  return data.data;
}

// Moves the delivery of an online order (needs orders.deliver) to one of
// `delivery.next`, or, sent the status it has, corrects its details.
// Dispatching needs `courierCode` (a courier of Settings) and, when that courier
// requires one, `trackingNumber`; it takes the goods out of
// inventory (409 insufficient_stock when there is not enough); `called_back`
// takes `callbackCost` (minor units) and `callbackNote`; `returned` puts the goods
// back. A text left out keeps what is stored, '' clears it.
// Resolves with the order, carrying the updated `delivery`:
//   { status, courier, courierCode, trackingNumber, updatedAt, stockReduced, callbackCost, callbackNote, next: [status] }
export async function updateOrderDelivery(id, update) {
  const body = deliveryBody(update);
  const { data } = await api.patch(`${BASE}/orders/online/${encodeURIComponent(id)}/delivery`, body);
  return data.data;
}

// ── Delivery orders, for the warehouse ───────────────────────────────────────
// The paid online orders with a book or merchandise line, without amounts.
// Reading needs orders.deliver or orders.view; updating needs orders.deliver.

// filters: { q, status, from, to, direction, page, perPage }. Newest first unless direction is 'asc'.
// A delivery order is { id, orderNumber, orderedAt, orderDate, customer: { candidateId, name, email, countryCode, mobile },
//   items: [{ code, title, type, quantity }] (only what is packed), units,
//   address: null | { name, countryCode, mobile, address, locality, city, state, pincode, email },
//   delivery: { status, courier, trackingNumber, updatedAt, stockReduced, callbackCost, callbackNote, next },
//   stock: [{ code, item, variant, inStock, needed, enough }] (the lines mapped to inventory) }
export async function listDeliveries(filters, config) {
  const { data } = await api.get(`${BASE}/deliveries`, { ...config, params: clean(filters) });
  return page(data);
}

// { total, received, processing, despatched, completed, cancelled, called_back, returned } for { q, from, to }.
export async function getDeliverySummary(filters, config) {
  const { data } = await api.get(`${BASE}/deliveries/summary`, { ...config, params: clean(filters) });
  return data.data;
}

// The same update as updateOrderDelivery, answered with the delivery order.
export async function updateDelivery(id, update) {
  const body = deliveryBody(update);
  const { data } = await api.patch(`${BASE}/deliveries/${encodeURIComponent(id)}`, body);
  return data.data;
}

// filters: { q, source, status, mode, method, catalogCodes, batchIds, candidateId, orderNumber, from, to, sort, direction, page, perPage }
// A payment is { source, id, orderId, orderNumber, customer, itemTitle, itemCode, paymentMode, installmentNo,
//   label, amount, status, method, reference, invoiceNo, note, dueOn, paidOn, late, paymentLink, invoiceUrl }
export async function listPayments(filters, config) {
  const { data } = await api.get(`${BASE}/payments`, { ...config, params: clean(filters) });
  return page(data);
}

// { payments, collected, upcoming, overdue, overdueCount, failed } for the same filters.
export async function getPaymentSummary(filters, config) {
  const { data } = await api.get(`${BASE}/payments/summary`, { ...config, params: clean(filters) });
  return data.data;
}

// Marks a fee installment as paid. Without `amount` it is paid in full. With
// an `amount` below the installment's it is a part payment, and `remainder`
// says where the rest goes: 'next' (added to the next unpaid installment) or
// 'new' (a new installment due on `remainderDueOn`). Resolves with the paid payment.
export async function recordPayment(id, { paidOn, method, reference, invoiceNo, note, amount, remainder, remainderDueOn }, options = {}) {
  const body = { paidOn, method, reference, invoiceNo, note };
  if (amount !== undefined && amount !== null) body.amount = amount;
  if (remainder) body.remainder = remainder;
  if (remainderDueOn) body.remainderDueOn = remainderDueOn;
  const { data } = await api.post(`${BASE}/payments/${encodeURIComponent(id)}/record`, body, idempotent(options.idempotencyKey));
  return data.data;
}

// ── Installment edits, payment links and invoices (payments.record) ──────────
// A payment also carries `invoiceUrl` and its latest link: `paymentLink: null | { id, gateway,
// url, status: active | paid | cancelled | expired, amount, sentTo, sentAt, expiresAt, createdAt,
// createdBy, createdByName, paidAt, amountPaid, gatewayPaymentId, checkedAt }` (amounts in minor units,
// times in epoch seconds). A link that is `paid` while its payment is not was paid at the
// gateway but NOT applied (the amount differed, or the installment had changed).

// In minor units (1,00,00,000.00 of the institute's currency).
export const AMOUNT_MAX = 1000000000;

// Changes the amount of an unpaid fee installment (minor units). The order's total follows.
export async function updatePaymentAmount(id, { amount, note }) {
  const { data } = await api.patch(`${BASE}/payments/${encodeURIComponent(id)}/amount`, { amount, note: note || null });
  return data.data;
}

// Combines two unpaid installments of one order: `id` keeps its due date and
// gets the sum, `withId` is cancelled. Resolves with the surviving payment,
// whose id can be either of the two.
export async function mergePayments(id, withId) {
  const { data } = await api.post(`${BASE}/payments/${encodeURIComponent(id)}/merge`, { withId });
  return data.data;
}

// Every edit of an installment, newest first:
// [{ id, paymentId, relatedPaymentId, action, before, after, note, actor, actorName, at }]
export async function listPaymentEvents(id, config) {
  const { data } = await api.get(`${BASE}/payments/${encodeURIComponent(id)}/events`, config);
  return Array.isArray(data.data) ? data.data : [];
}

// What sharing a payment link would do: { to: { name, email, countryCode, mobile }, canEmail, subject, html,
// amount, expiresOn, gateway, defaultGateway, gateways: [{ name, label, configured }] }.
// `to.email` is null and `canEmail` false when the student has no usable email address.
// The link itself reads {{payment_link}} in `html`: it exists only once created.
export async function previewPaymentLink(id, gateway, config) {
  const { data } = await api.get(`${BASE}/payments/${encodeURIComponent(id)}/payment-link/preview`, { ...config, params: clean({ gateway }) });
  return data.data;
}

// Creates the link at the gateway and, unless `email` is false, emails it to the student.
// { payment, created, emailed, emailError }. 409 payment_link_exists while one is active;
// 503 gateway_not_configured; 502 gateway_auth_failed / gateway_error; 503 gateway_unavailable.
// `config` may carry { idempotencyKey } (useSubmitOnce).
export async function sharePaymentLink(id, { gateway, email = true } = {}, config) {
  const { data } = await api.post(`${BASE}/payments/${encodeURIComponent(id)}/payment-link`, clean({ gateway, email }), config);
  return data.data;
}

// Asks the gateway what became of the installment's newest link and applies the answer as a
// webhook would be. { payment, result: paid | amount_mismatch | unmatched | closed | active | ignored, message }.
export async function checkPaymentLink(id) {
  const { data } = await api.post(`${BASE}/payments/${encodeURIComponent(id)}/payment-link/check`);
  return data.data;
}

// Withdraws the installment's active link, here and at the gateway. { payment, cancelledAtGateway }.
export async function cancelPaymentLink(id, config) {
  const { data } = await api.post(`${BASE}/payments/${encodeURIComponent(id)}/payment-link/cancel`, {}, config);
  return data.data;
}

// The invoice PDF of a completed payment (one per payment, not per order),
// generated and stored the first time it is asked for. { url, invoiceNo }.
// 409 payment_not_paid, 503 storage_unavailable.
export async function getPaymentInvoice(source, id) {
  const { data } = await api.post(`${BASE}/payments/${encodeURIComponent(source)}/${encodeURIComponent(id)}/invoice`);
  return data.data;
}

export const PAYMENT_EVENT_LABELS = {
  recorded: 'Marked as paid',
  part_paid: 'Part payment recorded',
  amount_changed: 'Amount changed',
  created: 'Installment created for a remainder',
  merged: 'Installments merged',
  cancelled: 'Installment cancelled (merged into another)',
  due_date_moved: 'Due date moved',
  link_shared: 'Payment link shared',
  link_cancelled: 'Payment link withdrawn',
  link_paid: 'Paid through the payment link',
  invoice_generated: 'Invoice generated',
};

// Moves the due date of an unpaid fee installment. Resolves with the updated payment.
export async function updatePaymentDueDate(id, dueOn) {
  const { data } = await api.patch(`${BASE}/payments/${encodeURIComponent(id)}/due-date`, { dueOn });
  return data.data;
}

// filters: { from, to, source, status, catalogCodes, batchIds }
// { period, totals: { records, subtotal, discount, extras, total, paid, outstanding },
//   byStatus, bySource, byCourse, byBatch, rows: [order + { batches }] }
export async function getOrdersReport(filters, config) {
  const { data } = await api.get(`${BASE}/reports/orders`, { ...config, params: clean(filters) });
  return data.data;
}

// filters: { from, to, source, method, catalogCodes, batchIds }
// { period, totals: { records, amount }, byMethod, bySource, byItem, byBatch, rows: [payment + { batches }] }
export async function getPaymentsReport(filters, config) {
  const { data } = await api.get(`${BASE}/reports/payments`, { ...config, params: clean(filters) });
  return data.data;
}

// filters: { from, to, status, source (online | manual) }. The delivery orders placed in the period, oldest first, without amounts:
// { period, totals: { records, units, callbackCost }, byStatus: [{ status, orders, units }],
//   byItem: [{ code, title, orders, quantity }], byCourier: [{ courier, orders }], rows: [delivery order] }
export async function getDeliveriesReport(filters, config) {
  const { data } = await api.get(`${BASE}/reports/deliveries`, { ...config, params: clean(filters) });
  return data.data;
}

// ── Shapes for OrderPaymentsCard / paymentsModel ─────────────────────────────

// The end of a day as epoch seconds, for ordering. Whether a payment is
// overdue is decided on the institute's calendar from `dueOn` (effectiveStatus).
function daySec(value) {
  if (!value) return null;
  const ms = Date.parse(`${String(value).slice(0, 10)}T23:59:59Z`);
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
}

// An order from getOrder() as the { order, payments } OrderPaymentsCard takes.
// Only what the API sends is filled in.
export function toCardOrder(order) {
  const key = `${order.source}:${order.id}`;
  return {
    order: {
      id: key,
      orderNumber: order.orderNumber,
      paymentMode: order.paymentMode === 'INSTALLMENTS' ? 'INSTALLMENTS' : 'FULL',
      orderDate: order.orderedAt,
      totalAmount: Number(order.total) || 0,
      currency: order.currency,
      item: { title: order.itemTitle || '—', code: order.items?.length === 1 ? order.items[0].code : null },
    },
    payments: (order.payments || []).map((p) => ({
      id: p.id,
      source: p.source,
      orderId: key,
      paymentMode: p.paymentMode === 'INSTALLMENTS' ? 'INSTALLMENTS' : 'FULL',
      installmentNo: p.installmentNo,
      label: p.label,
      amount: Number(p.amount) || 0,
      currency: p.currency || order.currency,
      dueDate: daySec(p.dueOn),
      paidAt: daySec(p.paidOn),
      paidOn: p.paidOn,
      dueOn: p.dueOn,
      status: p.status,
      method: p.method,
      reference: p.reference || '',
      invoiceNo: p.invoiceNo || '',
      note: p.note || '',
      late: !!p.late,
      paymentLink: p.paymentLink || null,
      invoiceUrl: p.invoiceUrl || null,
    })),
  };
}
