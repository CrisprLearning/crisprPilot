import React, { useCallback, useEffect, useState } from 'react';
import DateInput from './DatePicker';
import { Link } from 'react-router-dom';
import Icon from './Icon';
import Select from './Select';
import OrderPaymentsCard from './OrderPaymentsCard';
import { AmountModal, MergeModal, PaymentHistoryModal } from './InstallmentPanels';
import PaymentLinkDrawer from './PaymentLinkDrawer';
import OrderDocumentsModal from './OrderDocumentsModal';
import { CancelOrderModal, EditManualOrderModal, ManualPaymentModal, OrderHistoryModal } from './OrderActionPanels';
import { RefundRequestDrawer, canRequestRefund } from './RefundPanels';
import CourierFields, { courierFormErrors, courierFormOf, errorsAfterCourierEdit, willBook } from './CourierFields';
import { dispatchPayload } from '../lib/couriers';
import { useSettings } from '../lib/settingsStore';
import useSubmitOnce from '../lib/useSubmitOnce';
import { apiError, apiFieldErrors } from '../lib/api';
import { usePermission } from '../lib/userStore';
import { PERMS } from '../lib/permissions';
import { formatDay, methodLabel } from '../lib/paymentsModel';
import { useOrderModes } from '../lib/paymentModes';
import { escapeHtml } from '../lib/html';
import {
  DELIVERY_NEXT, INVOICE_MAX, NOTE_MAX, REFERENCE_MAX, SOURCE_LABELS,
  deliveryStatusMeta, getOrder, itemTypeLabel, orderHasProduct, orderStatusMeta, recordPayment, toCardOrder,
  ORDER_TYPE_LABELS, isClosedOrder, orderLifecycleMeta, updateOrderDelivery, updatePaymentDueDate,
  retryOrderEnrollment, resolveOrderAttention,
} from '../lib/ordersApi';
import '../pages/OrdersPage.css';
import { currencySymbol, formatMoney, paiseToDecimal, paiseToRupeesInput, rupeesInputError, rupeesToPaise } from '../lib/money';
import { instituteDay, instituteToday } from '../lib/instituteTime';
import { formatPhone } from '../lib/phone';
import { StudentScholarships } from './ScholarshipPanels';
import {
  ENROLLMENT_SOURCE_LABELS, attentionLabel, enrollmentReasonLabel, failedEnrollmentItems, hasOpenAttention,
} from '../lib/orderAttention';

// The order drawer and the two forms that change a fee installment, shared by
// the Orders and Payments pages. Everything shown comes from the API.


// 'YYYY-MM-DD' → '5 Oct 2026' without shifting the day across time zones.
export function fmtDay(day) {
  return formatDay(day);
}

// Epoch seconds → the institute's calendar day it fell on, as fmtDay shows days.
function fmtEpochDay(seconds) {
  if (!seconds) return '';
  return fmtDay(instituteDay(seconds));
}

// The taxes and charges of an online order, one line each; when the order
// names none, their total on one line.
function chargeLines(order) {
  const lines = [...(order.taxes || []), ...(order.otherCharges || [])].filter((line) => line.amount > 0);
  if (lines.length) return lines.map((line) => ({ label: line.code, amount: line.amount }));
  return order.extras > 0 ? [{ label: 'Taxes & charges', amount: order.extras }] : [];
}

function FieldError({ children }) {
  return children ? <span className="co-field-error">{children}</span> : null;
}

// ── Order drawer ─────────────────────────────────────────────────────────────

/**
 * Side drawer for one order: items, customer, totals and its payments, with
 * Mark as paid / Change due date on unpaid fee installments.
 *
 * target: { source, id } (a fee order is addressed by any installment id).
 * onChanged(payment) is called after a payment was recorded or rescheduled.
 */
export function OrderDrawer({ target, highlightPaymentId, onClose, onChanged, showToast }) {
  const { can } = usePermission();
  const canRecord = can(PERMS.PAYMENTS_RECORD);
  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [recordTarget, setRecordTarget] = useState(null);
  const [dueTarget, setDueTarget] = useState(null);
  const [amountTarget, setAmountTarget] = useState(null);
  const [mergeTarget, setMergeTarget] = useState(null);
  const [linkTarget, setLinkTarget] = useState(null);
  const [historyTarget, setHistoryTarget] = useState(null);
  // The order's invoice and payment receipts: null (closed), or { key } to open one of them directly.
  const [documentsOpen, setDocumentsOpen] = useState(null);
  const canInvoice = can(PERMS.ORDERS_INVOICE_DOWNLOAD);
  // Order-level actions: 'pay' | 'edit' | 'cancel' | 'refund' | 'history'
  const [orderAction, setOrderAction] = useState(null);
  const canCreate = can(PERMS.ORDERS_CREATE);
  const canRefund = can(PERMS.ORDERS_REFUND);
  // Whoever can create a manual order can follow it through: take a later
  // payment on it and cancel it. An online order's cancel needs orders.refund.
  // A refund is never made here: anyone who sees the order asks for one, and
  // a designated approver decides it on the Refunds page.
  const isManual = order?.source === 'manual';
  const mayPay = canRecord || (isManual && canCreate);
  const mayCancelOrRefund = canRefund || (isManual && canCreate);
  const refundablePayments = (order?.payments || []).filter(canRequestRefund);

  const load = useCallback(async (signal) => {
    setLoading(true);
    setError('');
    try {
      setOrder(await getOrder(target.source, target.id, { signal }));
    } catch (err) {
      if (signal?.aborted) return;
      setOrder(null);
      setError(apiError(err, 'Could not load this order.').message);
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [target.source, target.id]);

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);

  function afterChange(payment, title, message) {
    setRecordTarget(null);
    setDueTarget(null);
    setAmountTarget(null);
    setMergeTarget(null);
    setLinkTarget(null);
    setOrderAction(null);
    showToast?.('success', title, message);
    onChanged?.(payment);
    load();
  }

  // The order's unpaid fee installments: what can be edited, merged or sent a link for.
  const unpaid = (order?.payments || []).filter((p) => p.source === 'fee' && p.status !== 'paid');

  const card = order ? toCardOrder(order) : null;
  const status = order ? orderStatusMeta(order.status) : null;
  const billing = order?.billingAddress;
  const billingLine = billing
    ? [billing.address, billing.locality, billing.city, billing.state, billing.pincode].filter(Boolean).join(', ')
    : '';
  // A book or merchandise line is sent to the billing address. `delivery` is
  // there once such an order is paid.
  const hasProduct = Boolean(order?.delivery) || orderHasProduct(order);

  return (
    <>
      <div className="crispr-modal-backdrop active is-drawer drawer-wide" role="presentation" onClick={onClose}>
        <div className="crispr-modal-dialog order-dialog payments-dialog" role="dialog" aria-modal="true" aria-label="Order details" onClick={(event) => event.stopPropagation()}>
          <div className="crispr-modal-header">
            <h3><Icon className="ti ti-receipt" /> Order {order ? `#${order.orderNumber}` : ''}</h3>
            <button type="button" className="crispr-modal-close" onClick={onClose} aria-label="Close"><Icon className="ti ti-close" /></button>
          </div>
          <div className="crispr-modal-body">
            {loading && !order ? (
              <div className="co-drawer-state"><Icon className="ti ti-reload co-spin" /> Loading order…</div>
            ) : null}

            {!loading && error ? (
              <div className="empty-state" role="alert">
                <Icon className="ti ti-alert" />
                <h4>Could not load this order</h4>
                <p>{error}</p>
                <button type="button" className="legacy-btn legacy-btn-default" onClick={() => load()}><Icon className="ti ti-reload" /> Retry</button>
              </div>
            ) : null}

            {order ? (
              <>
                <div className="order-modal-header">
                  <div>
                    <Icon className="ti ti-calendar" /> {fmtDay(order.orderDate)}
                    <span><Icon className="ti ti-user" /> {order.customer.name || `Student #${order.customer.candidateId}`}</span>
                    <span><Icon className="ti ti-tag" /> {order.source === 'manual' ? 'Manual (Walk-in)' : (SOURCE_LABELS[order.source] || order.source)}</span>
                    {order.orderType ? <span><Icon className="ti ti-package" /> {ORDER_TYPE_LABELS[order.orderType] || order.orderType}</span> : null}
                    {order.createdBy?.name ? <span><Icon className="ti ti-pencil" /> Created by {order.createdBy.name}</span> : null}
                  </div>
                  <span>
                    {order.orderStatus ? <span className={`status-pill status-${orderLifecycleMeta(order.orderStatus).pill}`} title="Order status" style={{ marginRight: 6 }}>{orderLifecycleMeta(order.orderStatus).label}</span> : null}
                    {/* A cancelled or refunded order that was not paid in full owes nothing more: it has no payment state to show. */}
                    {order.status === 'closed' ? null : <span className={`status-pill status-${status.pill}`} title="Payment status">{status.label}</span>}
                  </span>
                </div>

                {order.source === 'online' && (order.attention?.reason || order.enrollment?.items?.length) ? (
                  <AttentionPanel
                    order={order}
                    canAct={canRecord || canCreate}
                    showToast={showToast}
                    onUpdated={(updated) => {
                      if (updated) setOrder(updated); else load();
                      onChanged?.();
                    }}
                    onStale={() => { load(); onChanged?.(); }}
                  />
                ) : null}

                {order.note || order.batches?.length || order.cancelledAt || order.refund ? (
                  <div className="co-order-facts">
                    {order.batches?.length ? <p><Icon className="ti ti-user" /> Batch: <strong>{order.batches.join(', ')}</strong></p> : null}
                    {order.note ? <p><Icon className="ti ti-comment-alt" /> {order.note}</p> : null}
                    {order.cancelledAt ? <p className="is-bad"><Icon className="ti ti-close" /> Cancelled on {fmtEpochDay(order.cancelledAt)}{order.cancelNote ? `: ${order.cancelNote}` : ''}</p> : null}
                    {/* Every refund as it was recorded; an order can be refunded in parts. */}
                    {(order.refunds?.length ? order.refunds : (order.refund ? [order.refund] : [])).map((refund, index) => (
                      <p key={refund.id || index} className="is-bad">
                        <Icon className="ti ti-back-left" /> Refund of {formatMoney(refund.amount, { currency: refund.currency || order.currency })} recorded{refund.mode ? ` by ${methodLabel(refund.mode)}` : ''}{refund.at ? ` on ${fmtEpochDay(refund.at)}` : ''}{refund.by?.name ? ` by ${refund.by.name}` : ''}{refund.note ? `: ${refund.note}` : ''}
                      </p>
                    ))}
                    {order.refunds?.length > 1 ? <p className="is-bad"><Icon className="ti ti-back-left" /> {formatMoney(order.refunded, { currency: order.currency })} refunded in all, of {formatMoney(order.paid, { currency: order.currency })} paid.</p> : null}
                  </div>
                ) : null}

                <div className="order-modal-grid">
                  <div>
                    <h5>Order Items</h5>
                    {order.items.length === 0 ? <p className="profile-subtext">This order names no catalog item.</p> : null}
                    {order.items.map((item, index) => (
                      <div key={`${item.code || 'item'}-${index}`} className="order-item">
                        <div className="order-item-details">
                          <h5>{item.title}</h5>
                          <div>{[item.code ? `Code: ${item.code}` : '', item.type ? `Type: ${itemTypeLabel(item.type)}` : '', item.quantity > 1 ? `Qty: ${item.quantity}` : ''].filter(Boolean).join(' | ')}</div>
                        </div>
                        <div className="order-item-price"><strong>{formatMoney(item.amount, { currency: item.currency || order.currency })}</strong></div>
                      </div>
                    ))}
                  </div>
                  <aside>
                    <div className="customer-info">
                      <h5>Customer Details</h5>
                      {order.customer.name ? <p><Icon className="ti ti-user" /> {order.customer.name}</p> : null}
                      {order.customer.email ? <p><Icon className="ti ti-email" /> {order.customer.email}</p> : null}
                      {order.customer.mobile ? <p><Icon className="ti ti-mobile" /> {formatPhone(order.customer, 'mobile')}</p> : null}
                      <p><Icon className="ti ti-id-badge" /> Student ID: {order.customer.candidateId}</p>
                      {!hasProduct && billingLine ? <p><Icon className="ti ti-location-pin" /> {billingLine}</p> : null}
                    </div>
                    {hasProduct ? (
                      <div className="co-deliver">
                        <h5>
                          <Icon className="ti ti-package" /> Deliver to
                          {order.delivery ? <span className={`status-pill status-${deliveryStatusMeta(order.delivery.status).pill}`}>{deliveryStatusMeta(order.delivery.status).label}</span> : null}
                        </h5>
                        {billingLine ? (
                          <>
                            <p><strong>{billing.name || order.customer.name || `Student #${order.customer.candidateId}`}</strong></p>
                            <p>{billingLine}</p>
                            {billing.mobile || order.customer.mobile ? <p><Icon className="ti ti-mobile" /> {billing.mobile ? formatPhone(billing, 'mobile') : formatPhone(order.customer, 'mobile')}</p> : null}
                          </>
                        ) : (
                          <p>This order has no billing address to deliver to.</p>
                        )}
                        {order.delivery ? (
                          <DeliveryStatus
                            key={`${order.delivery.status}-${order.delivery.updatedAt || ''}`}
                            order={order}
                            canDeliver={can(PERMS.ORDERS_DELIVER)}
                            showToast={showToast}
                            onUpdated={(updated) => {
                              setOrder((current) => (current ? { ...current, delivery: updated?.delivery ?? current.delivery } : current));
                              onChanged?.();
                            }}
                            onStale={() => { load(); onChanged?.(); }}
                          />
                        ) : (
                          <p className="co-deliver-meta"><Icon className="ti ti-info-alt" /> Not paid yet, so there is nothing to send.</p>
                        )}
                      </div>
                    ) : null}
                    <div className="order-summary">
                      <div className="summary-row"><span>Subtotal</span><span>{formatMoney(order.subtotal, { currency: order.currency })}</span></div>
                      {order.discount > 0 ? <div className="summary-row discount"><span>{order.discountNote || 'Discount'}{order.voucherCode ? ` (${order.voucherCode})` : ''}</span><span>-{formatMoney(order.discount, { currency: order.currency })}</span></div> : null}
                      {chargeLines(order).map((line) => <div key={line.label} className="summary-row"><span>{line.label}</span><span>{formatMoney(line.amount, { currency: order.currency })}</span></div>)}
                      <div className="summary-row total"><span>Total</span><span>{formatMoney(order.total, { currency: order.currency })}</span></div>
                      <div className="summary-row discount"><span>Paid</span><span>{formatMoney(order.paid, { currency: order.currency })}</span></div>
                      {order.refunded > 0 ? <div className="summary-row outstanding"><span>Refunded</span><span>-{formatMoney(order.refunded, { currency: order.currency })}</span></div> : null}
                      {order.refunded > 0 ? <div className="summary-row total"><span>Net received</span><span>{formatMoney(order.received, { currency: order.currency })}</span></div> : null}
                      {/* Nothing is outstanding on a cancelled or refunded order (the API sends 0 for it). */}
                      {order.outstanding > 0 ? <div className="summary-row outstanding"><span>{order.source === 'online' ? 'Not paid' : 'Outstanding'}</span><span>{formatMoney(order.outstanding, { currency: order.currency })}</span></div> : null}
                    </div>
                  </aside>
                </div>

                {order.source === 'fee' && order.customer?.candidateId ? (
                  <StudentScholarships candidateId={order.customer.candidateId} orderNumber={order.orderNumber} title="Scholarships on this order" />
                ) : null}

                {order.source === 'online' && (order.gatewayOrderId || order.gatewayPaymentId) ? (
                  <p className="co-gateway">
                    <Icon className="ti ti-credit-card" /> Razorpay
                    {order.gatewayOrderId ? <span>Order <code>{order.gatewayOrderId}</code></span> : null}
                    {order.gatewayPaymentId ? <span>Payment <code>{order.gatewayPaymentId}</code></span> : null}
                  </p>
                ) : null}

                {order.source !== 'fee' && order.payments.length === 0 ? (
                  <p className="co-note"><Icon className="ti ti-info-alt" /> {isClosedOrder(order)
                    ? 'Nothing was received on this order before it was cancelled, so nothing is owed on it.'
                    : (order.source === 'manual'
                      ? <>Nothing has been received on this order yet: {formatMoney(order.outstanding, { currency: order.currency })} is pending. Use “Mark as Paid” when it comes in.</>
                      : 'This checkout was opened but no payment was completed, so there is nothing to collect on it.')}</p>
                ) : (
                  <OrderPaymentsCard
                    order={card.order}
                    payments={card.payments}
                    compact
                    highlightPaymentId={highlightPaymentId}
                    renderPaymentActions={(p) => {
                      // A fee paid by installments is invoiced installment by installment: each one that is paid or has fallen due has its own invoice.
                      const ownInvoice = canInvoice && p.source === 'fee' && order.paymentMode === 'INSTALLMENTS' && (p.status === 'paid' || (p.dueOn && p.dueOn <= instituteToday()))
                        ? <button type="button" className="opc-link" onClick={() => setDocumentsOpen({ key: `invoice-fee-${p.id}` })}><Icon className="ti ti-file-text" /> View invoice</button>
                        : null;
                      // Every completed payment has its own receipt.
                      if (p.status === 'paid') {
                        return (
                          <>
                            {ownInvoice}
                            {canInvoice ? <button type="button" className="opc-link" onClick={() => setDocumentsOpen({ key: `receipt-${p.source}-${p.id}` })}><Icon className="ti ti-receipt" /> View receipt</button> : null}
                            {p.source === 'fee' ? <button type="button" className="opc-link" onClick={() => setHistoryTarget(p)}><Icon className="ti ti-agenda" /> History</button> : null}
                          </>
                        );
                      }
                      if (p.source !== 'fee') return null;
                      const others = unpaid.filter((entry) => entry.id !== p.id);
                      // One drawer for the whole life of the link: create and share it, then follow, check or cancel it.
                      const hasLink = p.paymentLink?.status === 'active' || p.paymentLink?.status === 'paid';
                      return (
                        <>
                          {ownInvoice}
                          {canRecord ? <button type="button" className="opc-link" onClick={() => setRecordTarget(p)}><Icon className="ti ti-check" /> Mark as paid</button> : null}
                          {canRecord && p.status !== 'failed' ? <button type="button" className="opc-link" onClick={() => setDueTarget(p)}><Icon className="ti ti-calendar" /> Change due date</button> : null}
                          {canRecord ? <button type="button" className="opc-link" onClick={() => setAmountTarget(p)}><Icon className="ti ti-pencil" /> Change amount</button> : null}
                          {canRecord && others.length > 0 ? <button type="button" className="opc-link" onClick={() => setMergeTarget(p)}><Icon className="ti ti-layers" /> Merge</button> : null}
                          {canRecord ? <button type="button" className="opc-link" onClick={() => setLinkTarget(p)}><Icon className="ti ti-link" /> {hasLink ? 'Payment link' : 'Share payment link'}</button> : null}
                          <button type="button" className="opc-link" onClick={() => setHistoryTarget(p)}><Icon className="ti ti-agenda" /> History</button>
                        </>
                      );
                    }}
                  />
                )}
              </>
            ) : null}
          </div>
          <div className="crispr-modal-footer">
            {order ? <button type="button" className="legacy-btn legacy-btn-default" style={{ marginRight: 'auto' }} onClick={() => setOrderAction('history')}><Icon className="ti ti-agenda" /> Audit Log</button> : null}
            {order?.actions?.cancel && mayCancelOrRefund ? <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setOrderAction('cancel')}><Icon className="ti ti-close" /> Cancel Order</button> : null}
            {refundablePayments.length > 0 ? <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setOrderAction('refund')}><Icon className="ti ti-back-left" /> Request Refund</button> : null}
            {order?.actions?.edit && canCreate ? <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setOrderAction('edit')}><Icon className="ti ti-pencil" /> Edit</button> : null}
            {order?.actions?.markPaid && mayPay ? <button type="button" className="legacy-btn legacy-btn-success" onClick={() => setOrderAction('pay')}><Icon className="ti ti-check" /> Mark as Paid</button> : null}
            <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose}>Close</button>
            {order && canInvoice ? (
              <button type="button" className="legacy-btn legacy-btn-success" onClick={() => setDocumentsOpen({ key: null })}><Icon className="ti ti-receipt" /> View Invoice</button>
            ) : null}
          </div>
        </div>
      </div>

      {recordTarget && order ? (
        <RecordPaymentModal
          payment={recordTarget}
          orderNumber={order.orderNumber}
          onClose={() => setRecordTarget(null)}
          onConflict={() => { load(); onChanged?.(); }}
          later={unpaid.filter((entry) => entry.id !== recordTarget.id && entry.installmentNo > recordTarget.installmentNo)}
          onRecorded={(payment) => afterChange(payment, 'Payment Recorded', `${formatMoney(payment.amount, { currency: payment.currency || order.currency })} · ${payment.label} · ${order.orderNumber}`)}
        />
      ) : null}
      {amountTarget && order ? (
        <AmountModal
          payment={amountTarget}
          orderNumber={order.orderNumber}
          onClose={() => setAmountTarget(null)}
          onConflict={() => { load(); onChanged?.(); }}
          onSaved={(payment) => afterChange(payment, 'Amount Changed', `${payment.label} · now ${formatMoney(payment.amount, { currency: payment.currency || order.currency })}`)}
        />
      ) : null}
      {mergeTarget && order ? (
        <MergeModal
          payment={mergeTarget}
          others={unpaid.filter((entry) => entry.id !== mergeTarget.id)}
          orderNumber={order.orderNumber}
          onClose={() => setMergeTarget(null)}
          onConflict={() => { load(); onChanged?.(); }}
          onSaved={(payment) => afterChange(payment, 'Installments Merged', `${payment.label} · now ${formatMoney(payment.amount, { currency: payment.currency || order.currency })}`)}
        />
      ) : null}
      {linkTarget && order ? (
        <PaymentLinkDrawer
          payment={{ ...linkTarget, customer: order.customer }}
          orderNumber={order.orderNumber}
          onClose={() => setLinkTarget(null)}
          // The drawer stays open on what it just did; the order behind it is read again.
          onUpdated={(payment, title, message) => {
            if (payment && title) showToast?.('success', title, message);
            onChanged?.(payment || undefined);
            load();
          }}
        />
      ) : null}
      {documentsOpen && order ? (
        <OrderDocumentsModal order={order} initialKey={documentsOpen.key} onClose={() => setDocumentsOpen(null)} />
      ) : null}
      {orderAction === 'pay' && order ? (
        <ManualPaymentModal
          order={order}
          onClose={() => setOrderAction(null)}
          onConflict={() => { load(); onChanged?.(); }}
          onSaved={(updated, amount) => afterChange(updated, 'Payment Recorded', `${formatMoney(amount, { currency: order.currency })} · order ${order.orderNumber}`)}
        />
      ) : null}
      {orderAction === 'edit' && order ? (
        <EditManualOrderModal
          order={order}
          hasProduct={hasProduct}
          onClose={() => setOrderAction(null)}
          onConflict={() => { load(); onChanged?.(); }}
          onSaved={(updated) => afterChange(updated, 'Order Updated', `Order ${order.orderNumber}`)}
        />
      ) : null}
      {orderAction === 'cancel' && order ? (
        <CancelOrderModal
          order={order}
          onClose={() => setOrderAction(null)}
          onConflict={() => { load(); onChanged?.(); }}
          onSaved={(updated) => afterChange(updated, 'Order Cancelled', `Order ${order.orderNumber}`)}
        />
      ) : null}
      {orderAction === 'refund' && order ? (
        <RefundRequestDrawer
          payments={refundablePayments.map((payment) => ({ ...payment, customer: payment.customer || order.customer }))}
          orderNumber={order.orderNumber}
          onClose={() => setOrderAction(null)}
          onConflict={() => { load(); onChanged?.(); }}
          onRaised={(request) => { afterChange(null, 'Refund Requested', `${formatMoney(request.amount, { currency: request.currency || order.currency })} · request #${request.id} is waiting for a designated approver`); load(); }}
        />
      ) : null}
      {orderAction === 'history' && order ? <OrderHistoryModal order={order} onClose={() => setOrderAction(null)} /> : null}
      {historyTarget && order ? <PaymentHistoryModal payment={historyTarget} orderNumber={order.orderNumber} onClose={() => setHistoryTarget(null)} /> : null}
      {dueTarget && order ? (
        <DueDateModal
          payment={dueTarget}
          orderNumber={order.orderNumber}
          onClose={() => setDueTarget(null)}
          onConflict={() => { load(); onChanged?.(); }}
          onSaved={(payment) => afterChange(payment, 'Due Date Updated', `${payment.label} · now due ${fmtDay(payment.dueOn)}`)}
        />
      ) : null}
    </>
  );
}

// ── Delivery of a paid book / merchandise order ──────────────────────────────

/**
 * Where the delivery stands (courier, tracking number, last change) and, for
 * users with orders.deliver, the controls that move it: one button for the
 * next step of the life cycle (received → processing → despatched →
 * completed) and "Change status" for any other. Any status can be set from
 * any other, so a wrong one is corrected by choosing the right one.
 *
 * onUpdated(order) gets the order the API answers with; onStale() is called
 * when the API says this order has nothing to deliver any more.
 */
// The red badge of an order that needs attention; the API's message is its tooltip.
export function AttentionBadge({ attention, labels }) {
  if (!attention?.reason) return null;
  return (
    <span className="co-attention-badge" title={attention.message || undefined}>
      <Icon className="ti ti-alert" /> {attentionLabel(attention.reason, labels)}
    </span>
  );
}

// Why an online order needs attention (paid, not enrolled; voucher already used…), what
// was enrolled item by item, and the two things staff can do: try the enrolment again
// (after fixing the catalogue item) or mark it handled with a note.
function AttentionPanel({ order, canAct, showToast, onUpdated, onStale }) {
  const attention = order.attention;
  const open = hasOpenAttention(order);
  const items = order.enrollment?.items || [];
  const failed = failedEnrollmentItems(order);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');

  async function run(kind) {
    if (busy) return;
    setBusy(kind);
    try {
      const updated = kind === 'retry' ? await retryOrderEnrollment(order.id) : await resolveOrderAttention(order.id, note.trim());
      setNote('');
      if (kind === 'retry') {
        const stillFailed = failedEnrollmentItems(updated);
        showToast?.(stillFailed.length ? 'error' : 'success', 'Enrolment Retried', stillFailed.length
          ? `Still not enrolled: ${stillFailed.map((item) => item.title || item.itemId).join(', ')}.`
          : 'Every item on this order is now enrolled.');
      } else {
        showToast?.('success', 'Marked Resolved', `Order #${order.orderNumber} no longer needs attention.`);
      }
      onUpdated?.(updated);
    } catch (err) {
      const { message, status } = apiError(err, kind === 'retry' ? 'Could not retry the enrolment.' : 'Could not mark this resolved.');
      showToast?.('error', kind === 'retry' ? 'Retry Failed' : 'Not Resolved', message);
      if (status === 409 || status === 422) onStale?.();
    } finally {
      setBusy('');
    }
  }

  return (
    <div className={`co-attention ${open ? '' : 'is-resolved'}`} role={open ? 'alert' : undefined}>
      {attention?.reason ? (
        <>
          <h5><Icon className={`ti ${open ? 'ti-alert' : 'ti-check'}`} /> {open ? 'Needs attention: ' : ''}{attentionLabel(attention.reason)}</h5>
          {attention.message ? <p>{attention.message}</p> : null}
          {attention.at ? <p className="co-attention-meta">Flagged on {fmtEpochDay(attention.at)}</p> : null}
          {!open ? (
            <p className="co-attention-meta">
              Resolved{attention.resolvedBy ? ` by ${attention.resolvedBy.name || `admin #${attention.resolvedBy.id}`}` : ''}{attention.resolvedAt ? ` on ${fmtEpochDay(attention.resolvedAt)}` : ''}{attention.note ? `: ${attention.note}` : ''}
            </p>
          ) : null}
        </>
      ) : (
        <h5><Icon className="ti ti-check" /> Enrolment</h5>
      )}

      {items.length ? (
        <>
          <table className="co-attention-items">
            <thead><tr><th>Item</th><th>Enrolment</th></tr></thead>
            <tbody>
              {items.map((item, index) => (
                <tr key={`${item.itemId || 'item'}-${index}`}>
                  <td>{item.title || item.itemId}{item.itemId && item.title ? <span className="co-cell-sub">{item.itemId}</span> : null}</td>
                  <td>
                    {item.enrolled
                      ? <span className="is-ok"><Icon className="ti ti-check" /> Enrolled</span>
                      : <><span className="is-bad"><Icon className="ti ti-close" /> Not enrolled</span>{item.reason ? <span className="co-cell-sub">{enrollmentReasonLabel(item.reason)}</span> : null}</>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {order.enrollment?.source || order.enrollment?.at ? (
            <p className="co-attention-meta">
              Recorded{order.enrollment.source ? ` from ${ENROLLMENT_SOURCE_LABELS[order.enrollment.source] || order.enrollment.source}` : ''}{order.enrollment.at ? ` on ${fmtEpochDay(order.enrollment.at)}` : ''}.
            </p>
          ) : null}
        </>
      ) : null}

      {open && canAct ? (
        <div className="co-attention-actions">
          {failed.length ? (
            <button type="button" className="legacy-btn legacy-btn-default" disabled={Boolean(busy)} onClick={() => run('retry')} title="Fix the catalogue item (status, validity) first, then try again">
              <Icon className={`ti ti-reload ${busy === 'retry' ? 'co-spin' : ''}`} /> Retry enrolment
            </button>
          ) : null}
          <textarea value={note} maxLength={240} placeholder="Note (optional): what was done, e.g. refunded or enrolled by hand" onChange={(event) => setNote(event.target.value)} aria-label="Resolution note" />
          <button type="button" className="legacy-btn legacy-btn-primary" disabled={Boolean(busy)} onClick={() => run('resolve')}>
            <Icon className={`ti ${busy === 'resolve' ? 'ti-reload co-spin' : 'ti-check'}`} /> Mark resolved
          </button>
        </div>
      ) : null}
    </div>
  );
}

function DeliveryStatus({ order, canDeliver, showToast, onUpdated, onStale }) {
  const delivery = order.delivery;
  const settings = useSettings();
  const [form, setForm] = useState(null); // { code, otherName, trackingNumber } while the despatch form is open
  const [changing, setChanging] = useState(false);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  const setField = (field, value) => {
    setForm((current) => ({ ...current, [field]: value }));
    setErrors((current) => errorsAfterCourierEdit(current, field));
  };
  // Already dispatched, the form only corrects the courier details: nothing is booked.
  const moving = delivery.status !== 'despatched';
  const booking = Boolean(form) && willBook(settings, form, moving);

  async function save(payload) {
    if (saving) return;
    setSaving(true);
    setErrors({});
    try {
      const updated = await updateOrderDelivery(order.id, payload);
      setSaving(false);
      setForm(null);
      setChanging(false);
      // Sent the status it already has, only its courier details changed.
      const corrected = (updated?.delivery?.status || payload.status) === delivery.status;
      showToast?.('success', corrected ? 'Courier Details Updated' : 'Delivery Updated', corrected
        ? `${order.orderNumber} · ${[updated?.delivery?.courier, updated?.delivery?.trackingNumber ? `tracking ${updated.delivery.trackingNumber}` : 'no tracking number'].filter(Boolean).join(', ')}`
        : `${order.orderNumber} · ${deliveryStatusMeta(updated?.delivery?.status || payload.status).label}${payload.weightGrams !== undefined && updated?.delivery?.trackingNumber ? ` · booked with ${updated.delivery.courier}, AWB ${updated.delivery.trackingNumber}` : ''}`);
      onUpdated(updated);
    } catch (err) {
      const failure = apiError(err, 'Could not update the delivery.');
      const fields = apiFieldErrors(err);
      setErrors({ ...fields, form: fields.status || failure.message });
      setSaving(false);
      showToast?.('error', 'Delivery Not Updated', failure.message);
      // The order changed meanwhile (refunded, removed, moved by someone else): what is shown is out of date.
      if (['nothing_to_deliver', 'order_not_found', 'invalid_delivery_move', 'delivery_changed'].includes(failure.code)) onStale?.();
    }
  }

  function submitDespatch(event) {
    event.preventDefault();
    // The courier is chosen from Settings; the tracking number is needed only when that courier gives one.
    const missing = courierFormErrors(settings, form, moving);
    if (Object.keys(missing).length > 0) {
      setErrors(missing);
      return;
    }
    save({ status: 'despatched', ...dispatchPayload(settings, form, moving) });
  }

  const openForm = () => {
    setErrors({});
    setChanging(false);
    setForm(courierFormOf(settings, delivery));
  };
  // Dispatching asks for the courier first; every other step is one click.
  const moveTo = (status) => (status === 'despatched' ? openForm() : save({ status }));
  // Only the moves the pipeline allows from here. A call back records what it
  // cost, which is done on the Delivery Orders page.
  const allowed = Array.isArray(delivery.next) ? delivery.next : [];
  const next = allowed.includes(DELIVERY_NEXT[delivery.status]) && DELIVERY_NEXT[delivery.status] !== 'called_back' ? DELIVERY_NEXT[delivery.status] : null;
  const others = allowed.filter((status) => status !== next && status !== 'called_back');
  const updatedOn = fmtEpochDay(delivery.updatedAt);

  return (
    <>
      {delivery.courier || delivery.trackingNumber || updatedOn ? (
        <p className="co-deliver-meta">
          {[
            delivery.courier ? <span key="courier">Courier: <strong>{delivery.courier}</strong></span> : null,
            delivery.trackingNumber ? <span key="tracking">Tracking no.: <strong>{delivery.trackingNumber}</strong></span> : null,
            delivery.callbackCost !== null && delivery.callbackCost !== undefined ? <span key="cost">Call-back cost: <strong>{formatMoney(delivery.callbackCost, { currency: delivery.currency || order.currency })}</strong></span> : null,
            delivery.callbackNote ? <span key="note">{delivery.callbackNote}</span> : null,
            delivery.stockReduced ? <span key="stock">Out of inventory</span> : null,
            updatedOn ? <span key="updated">Updated {updatedOn}</span> : null,
          ].filter(Boolean).map((part, index) => (index ? [' · ', part] : part))}
        </p>
      ) : null}

      {canDeliver && form ? (
        // A <div>, not a <form>: this sits inside the drawer, next to other forms' modals.
        <div className="co-deliver-form" role="group" aria-label="Despatch details">
          <CourierFields settings={settings} form={form} storedCode={courierFormOf(settings, delivery).code} onChange={setField} errors={errors} disabled={saving} onEnter={submitDespatch} moving={moving} />
          <div className="co-deliver-actions">
            <button type="button" className="legacy-btn legacy-btn-success" onClick={submitDespatch} disabled={saving}><Icon className="ti ti-check" /> {saving ? (booking ? 'Booking…' : 'Saving…') : (delivery.status === 'despatched' ? 'Save' : (booking ? 'Book and Dispatch' : 'Mark as Dispatched'))}</button>
            <button type="button" className="legacy-btn legacy-btn-default" onClick={() => { setForm(null); setErrors({}); }} disabled={saving}>Cancel</button>
          </div>
        </div>
      ) : null}

      {canDeliver && !form ? (
        <div className="co-deliver-actions">
          {next ? (
            <button type="button" className="legacy-btn legacy-btn-success" onClick={() => moveTo(next)} disabled={saving}>
              <Icon className={`ti ${deliveryStatusMeta(next).icon}`} /> {saving ? 'Saving…' : deliveryStatusMeta(next).action}
            </button>
          ) : null}
          {delivery.status === 'despatched' ? (
            <button type="button" className="opc-link" onClick={openForm} disabled={saving}><Icon className="ti ti-pencil" /> Edit courier details</button>
          ) : null}
          {allowed.includes('called_back') ? (
            <Link className="opc-link" to={`/delivery-orders?order=${encodeURIComponent(order.orderNumber)}`}><Icon className="ti ti-back-left" /> Call back in Delivery Orders</Link>
          ) : null}
          {others.length > 0 && !changing ? (
            <button type="button" className="opc-link" onClick={() => setChanging(true)} disabled={saving}>Other steps</button>
          ) : null}
          {others.length > 0 && changing ? (
            <>
              {others.map((status) => (
                <button key={status} type="button" className="opc-link" onClick={() => moveTo(status)} disabled={saving}>{deliveryStatusMeta(status).action}</button>
              ))}
              <button type="button" className="opc-link" onClick={() => setChanging(false)} disabled={saving}>Keep as it is</button>
            </>
          ) : null}
        </div>
      ) : null}

      {errors.form ? <p className="co-form-error" role="alert"><Icon className="ti ti-alert" /> {errors.form}</p> : null}
    </>
  );
}

// ── Mark a fee installment as paid ───────────────────────────────────────────

/** `later` are the order's unpaid installments after this one: a part payment's remainder can go to the next of them. */
export function RecordPaymentModal({ payment, orderNumber, later = [], onClose, onRecorded, onConflict }) {
  // The payment modes switched on in Settings → Payments.
  const methods = useOrderModes();
  const today = instituteToday();
  // Amounts are minor units of the payment's currency; the field is typed in major units (up to the currency's decimals).
  const currency = { currency: payment.currency };
  const full = Number(payment.amount) || 0;
  const [form, setForm] = useState({ paidOn: today, method: '', reference: '', invoiceNo: payment.invoiceNo || '', note: '', amount: paiseToRupeesInput(full, currency), remainder: later.length > 0 ? 'next' : 'new', remainderDueOn: '' });
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  // One request at a time and one Idempotency-Key while this form is open: a second click in the
  // same instant sends nothing, and a retry after a lost connection does not record the payment twice.
  const submitOnce = useSubmitOnce();

  const setField = (field, value) => {
    setForm((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: '', form: '' }));
  };

  function submit(event) {
    event.preventDefault();
    submitOnce(save);
  }

  async function save(idempotencyKey) {
    const next = {};
    if (!/^\d{4}-\d{2}-\d{2}$/.test(form.paidOn)) next.paidOn = 'Enter the date the payment was received.';
    else if (form.paidOn > today) next.paidOn = 'Payment date cannot be in the future.';
    if (!form.method) next.method = 'Choose how it was paid.';
    const received = rupeesToPaise(form.amount, currency);
    if (received === null) next.amount = rupeesInputError(form.amount, 'Amount received', currency);
    else if (received <= 0) next.amount = 'Enter the amount received.';
    else if (received > full) next.amount = `That is more than the installment (${formatMoney(full, { currency: payment.currency })}).`;
    const part = !next.amount && received < full;
    if (part && form.remainder === 'new') {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(form.remainderDueOn)) next.remainderDueOn = 'Enter when the rest is due.';
      else if (form.remainderDueOn < today) next.remainderDueOn = 'The due date cannot be in the past.';
    }
    setErrors(next);
    if (Object.keys(next).length) return;

    setSaving(true);
    try {
      onRecorded(await recordPayment(payment.id, {
        paidOn: form.paidOn,
        method: form.method,
        reference: form.reference.trim() || null,
        invoiceNo: form.invoiceNo.trim() || null,
        note: form.note.trim() || null,
        ...(part ? { amount: received, remainder: form.remainder, remainderDueOn: form.remainder === 'new' ? form.remainderDueOn : undefined } : {}),
      }, { idempotencyKey }));
    } catch (err) {
      const failure = apiError(err, 'Could not record the payment.');
      setErrors({ ...apiFieldErrors(err), form: failure.message });
      setSaving(false);
      // Someone else changed it meanwhile: what is on screen behind this is out of date.
      if (failure.status === 409 && failure.code !== 'idempotency_in_progress') onConflict?.();
      throw err;
    }
  }

  const typed = rupeesToPaise(form.amount, currency);
  const isPart = typed !== null && typed > 0 && typed < full;

  return (
    <div className="legacy-modal-backdrop active" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) onClose(); }}>
      <div className="legacy-modal-dialog" role="dialog" aria-modal="true" aria-label="Record payment">
        <div className="legacy-modal-header">
          <h3><Icon className="ti ti-check" /> Mark as Paid</h3>
          <button type="button" className="legacy-modal-close" onClick={onClose} disabled={saving} aria-label="Close"><Icon className="ti ti-close" /></button>
        </div>
        <form className="orders-modal-form form-modal" onSubmit={submit} noValidate>
          <div className="legacy-modal-body">
            <div className="asset-form-section">
              <div className="asset-form-section-title"><Icon className="ti ti-wallet" /> {payment.label}</div>
              <p className="field-static-label">
                Record what was received against <strong>{formatMoney(payment.amount, { currency: payment.currency })}</strong> on order <strong>{orderNumber}</strong>
                {payment.dueOn ? <> (due {fmtDay(payment.dueOn)})</> : null}. For cash and other offline payments.
              </p>
              <div className="asset-form-grid">
                <label className="field-cell full-span">
                  <div className={`float-field float-always ${errors.amount ? 'has-error' : ''}`}>
                    <input type="number" className="float-control" min={paiseToDecimal(1, currency)} max={paiseToRupeesInput(full, currency)} step={paiseToDecimal(1, currency)} inputMode="decimal" value={form.amount} onChange={(event) => setField('amount', event.target.value)} />
                    <span className="float-label">Amount Received ({currencySymbol(payment.currency)}) <span className="req">*</span></span>
                  </div>
                  <FieldError>{errors.amount}</FieldError>
                </label>
                {isPart ? (
                  <div className="field-cell full-span co-part-payment">
                    <p className="field-static-label"><strong>{formatMoney(full - typed, { currency: payment.currency })}</strong> is left unpaid on this installment. Where should it go?</p>
                    <label className="co-radio">
                      <input type="radio" name="remainder" checked={form.remainder === 'next'} disabled={later.length === 0} onChange={() => setField('remainder', 'next')} />
                      <span>{later.length > 0 ? <>Add it to the next installment: <strong>{later[0].label}</strong> ({formatMoney(later[0].amount, { currency: later[0].currency || payment.currency })} → {formatMoney(Number(later[0].amount) + full - typed, { currency: later[0].currency || payment.currency })}{later[0].dueOn ? `, due ${fmtDay(later[0].dueOn)}` : ''})</> : 'Add it to the next installment (this order has no later unpaid installment)'}</span>
                    </label>
                    <label className="co-radio">
                      <input type="radio" name="remainder" checked={form.remainder === 'new'} onChange={() => setField('remainder', 'new')} />
                      <span>Create a new installment for it</span>
                    </label>
                    {form.remainder === 'new' ? (
                      <label className="field-cell" style={{ display: 'block', marginTop: 8 }}>
                        <div className={`float-field float-always ${errors.remainderDueOn ? 'has-error' : ''}`}>
                          <DateInput type="date" className="float-control" value={form.remainderDueOn} min={today} onChange={(event) => setField('remainderDueOn', event.target.value)} />
                          <span className="float-label">Rest Due On <span className="req">*</span></span>
                        </div>
                        <FieldError>{errors.remainderDueOn}</FieldError>
                      </label>
                    ) : null}
                  </div>
                ) : null}
                <label className="field-cell">
                  <div className={`float-field float-always ${errors.paidOn ? 'has-error' : ''}`}>
                    <DateInput type="date" className="float-control" value={form.paidOn} max={today} onChange={(event) => setField('paidOn', event.target.value)} />
                    <span className="float-label">Paid On <span className="req">*</span></span>
                  </div>
                  <FieldError>{errors.paidOn}</FieldError>
                </label>
                <div className="field-cell">
                  <div className={`float-field float-always ${errors.method ? 'has-error' : ''}`}>
                    <Select className="float-control" value={form.method} onChange={(event) => setField('method', event.target.value)} aria-label="Payment method">
                      <option value="">Choose a method</option>
                      {methods.map((method) => <option key={method.code} value={method.code}>{method.label}</option>)}
                    </Select>
                    <span className="float-label">Method <span className="req">*</span></span>
                  </div>
                  <FieldError>{errors.method}</FieldError>
                </div>
                <label className="field-cell">
                  <div className={`float-field ${errors.reference ? 'has-error' : ''}`}>
                    <input type="text" className="float-control" placeholder=" " maxLength={REFERENCE_MAX} value={form.reference} onChange={(event) => setField('reference', event.target.value)} />
                    <span className="float-label">Reference (UTR, cheque no.)</span>
                  </div>
                  <FieldError>{errors.reference}</FieldError>
                </label>
                <label className="field-cell">
                  <div className={`float-field ${errors.invoiceNo ? 'has-error' : ''}`}>
                    <input type="text" className="float-control" placeholder=" " maxLength={INVOICE_MAX} value={form.invoiceNo} onChange={(event) => setField('invoiceNo', event.target.value)} />
                    <span className="float-label">Invoice / Receipt No.</span>
                  </div>
                  <FieldError>{errors.invoiceNo}</FieldError>
                </label>
                <label className="field-cell full-span">
                  <div className={`float-field ${errors.note ? 'has-error' : ''}`}>
                    <input type="text" className="float-control" placeholder=" " maxLength={NOTE_MAX} value={form.note} onChange={(event) => setField('note', event.target.value)} />
                    <span className="float-label">Note</span>
                  </div>
                  <FieldError>{errors.note}</FieldError>
                </label>
              </div>
              {errors.form ? <p className="co-form-error" role="alert"><Icon className="ti ti-alert" /> {errors.form}</p> : null}
            </div>
          </div>
          <div className="legacy-modal-footer">
            <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={saving}>Cancel</button>
            <button type="submit" className="legacy-btn legacy-btn-success" disabled={saving}><Icon className="ti ti-check" /> {saving ? 'Saving…' : 'Mark as Paid'}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ── Move the due date of an unpaid installment ───────────────────────────────

export function DueDateModal({ payment, orderNumber, onClose, onSaved, onConflict }) {
  const today = instituteToday();
  const [dueOn, setDueOn] = useState(payment.dueOn && payment.dueOn >= today ? payment.dueOn : today);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function submit(event) {
    event.preventDefault();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dueOn)) { setError('Enter the new due date.'); return; }
    if (dueOn < today) { setError('The new due date cannot be in the past.'); return; }

    setSaving(true);
    try {
      onSaved(await updatePaymentDueDate(payment.id, dueOn));
    } catch (err) {
      const failure = apiError(err, 'Could not update the due date.');
      setError(failure.message);
      setSaving(false);
      if (failure.status === 409) onConflict?.();
    }
  }

  return (
    <div className="legacy-modal-backdrop active" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) onClose(); }}>
      <div className="legacy-modal-dialog" role="dialog" aria-modal="true" aria-label="Change due date">
        <div className="legacy-modal-header">
          <h3><Icon className="ti ti-calendar" /> Change Due Date</h3>
          <button type="button" className="legacy-modal-close" onClick={onClose} disabled={saving} aria-label="Close"><Icon className="ti ti-close" /></button>
        </div>
        <form className="orders-modal-form form-modal" onSubmit={submit} noValidate>
          <div className="legacy-modal-body">
            <div className="asset-form-section">
              <div className="asset-form-section-title"><Icon className="ti ti-wallet" /> {payment.label}</div>
              <p className="field-static-label">
                <strong>{formatMoney(payment.amount, { currency: payment.currency })}</strong> on order <strong>{orderNumber}</strong>
                {payment.dueOn ? <>, currently due {fmtDay(payment.dueOn)}</> : null}.
              </p>
              <div className="asset-form-grid">
                <label className="field-cell full-span">
                  <div className={`float-field float-always ${error ? 'has-error' : ''}`}>
                    <DateInput type="date" className="float-control" value={dueOn} min={today} onChange={(event) => { setDueOn(event.target.value); setError(''); }} />
                    <span className="float-label">New Due Date <span className="req">*</span></span>
                  </div>
                  <FieldError>{error}</FieldError>
                </label>
              </div>
            </div>
          </div>
          <div className="legacy-modal-footer">
            <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={saving}>Cancel</button>
            <button type="submit" className="legacy-btn legacy-btn-success" disabled={saving}><Icon className="ti ti-check" /> {saving ? 'Saving…' : 'Save Due Date'}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ── Invoice of a paid online order ───────────────────────────────────────────

function invoiceParts(order) {
  const billing = order.billingAddress || {};
  return {
    name: billing.name || order.customer.name || `Student #${order.customer.candidateId}`,
    email: billing.email || order.customer.email || '',
    mobile: billing.mobile ? formatPhone(billing, 'mobile') : formatPhone(order.customer, 'mobile'),
    address: [billing.address, billing.locality, billing.city, billing.state, billing.pincode].filter(Boolean).join(', '),
  };
}

export function InvoiceModal({ order, onClose, onPopupBlocked }) {
  const bill = invoiceParts(order);
  return (
    <div className="crispr-modal-backdrop active" role="presentation" onClick={onClose}>
      <div className="crispr-modal-dialog invoice-dialog" role="dialog" aria-modal="true" aria-label="Invoice" onClick={(event) => event.stopPropagation()}>
        <div className="crispr-modal-header invoice-header">
          <h3><Icon className="ti ti-receipt" /> Invoice - Order #{order.orderNumber}</h3>
          <button type="button" className="crispr-modal-close" onClick={onClose} aria-label="Close"><Icon className="ti ti-close" /></button>
        </div>
        <div className="crispr-modal-body invoice-body">
          <div className="invoice-top">
            <div><h2>Crispr Pilot</h2><p>Educational Platform<br />www.crisprlearning.com<br />support@crisprlearning.com</p></div>
            <div className="invoice-meta"><h3>INVOICE</h3><p><strong>Order #:</strong> {order.orderNumber}<br /><strong>Date:</strong> {fmtDay(order.orderDate)}<br /><strong>Status:</strong> PAID</p></div>
          </div>
          <hr />
          <div className="invoice-info-grid">
            <div><h5>Bill To:</h5><p><strong>{bill.name}</strong>{bill.email ? <><br />{bill.email}</> : null}{bill.mobile ? <><br />{bill.mobile}</> : null}{bill.address ? <><br />{bill.address}</> : null}</p></div>
            <div><h5>Payment Details:</h5><p><strong>Paid through:</strong> Razorpay{order.gatewayPaymentId ? <><br /><strong>Reference:</strong> {order.gatewayPaymentId}</> : null}</p></div>
          </div>
          <table className="invoice-table">
            <thead><tr><th>#</th><th>Item Description</th><th>Price</th><th>Qty</th><th>Amount</th></tr></thead>
            <tbody>
              {order.items.map((item, index) => (
                <tr key={`${item.code || 'item'}-${index}`}>
                  <td>{index + 1}</td>
                  <td><strong>{item.title}</strong>{item.code ? <><br /><small>Code: {item.code}</small></> : null}</td>
                  <td>{formatMoney(item.unitPrice, { currency: item.currency || order.currency })}</td><td>{item.quantity}</td><td>{formatMoney(item.amount, { currency: item.currency || order.currency })}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="invoice-bottom">
            <div>{order.discount > 0 && order.voucherCode ? <><h6>Discount Applied:</h6><p className="discount-line"><Icon className="ti ti-check" /> {order.voucherCode} (-{formatMoney(order.discount, { currency: order.currency })})</p></> : null}</div>
            <div className="invoice-summary">
              <div className="summary-row"><span>Subtotal</span><span>{formatMoney(order.subtotal, { currency: order.currency })}</span></div>
              {order.discount > 0 ? <div className="summary-row discount"><span>Discount</span><span>-{formatMoney(order.discount, { currency: order.currency })}</span></div> : null}
              {chargeLines(order).map((line) => <div key={line.label} className="summary-row"><span>{line.label}</span><span>{formatMoney(line.amount, { currency: order.currency })}</span></div>)}
              <div className="summary-row total"><span>Total Paid</span><span>{formatMoney(order.total, { currency: order.currency })}</span></div>
            </div>
          </div>
          <div className="invoice-terms"><strong>Terms &amp; Conditions:</strong><br />Thank you for your purchase. This is a computer-generated invoice and does not require a physical signature. For any queries, please contact our support team.</div>
        </div>
        <div className="crispr-modal-footer">
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose}>Close</button>
          <button type="button" className="legacy-btn legacy-btn-success" onClick={() => { if (!printInvoice(order)) onPopupBlocked?.(); }}><Icon className="ti ti-download" /> Download</button>
        </div>
      </div>
    </div>
  );
}

// Opens a printable copy of the invoice; false when the pop-up was blocked.
function printInvoice(order) {
  const esc = escapeHtml;
  const rupee = (value) => formatMoney(value, { currency: order.currency });
  const bill = invoiceParts(order);

  const itemRows = order.items.map((item, index) => (
    `<tr><td>${index + 1}</td><td><strong>${esc(item.title)}</strong>${item.code ? `<br><small>Code: ${esc(item.code)}</small>` : ''}</td><td>${rupee(item.unitPrice)}</td><td>${esc(item.quantity)}</td><td>${rupee(item.amount)}</td></tr>`
  )).join('');
  const summaryRows = [
    `<tr><td>Subtotal</td><td>${rupee(order.subtotal)}</td></tr>`,
    order.discount > 0 ? `<tr><td>Discount${order.voucherCode ? ` (${esc(order.voucherCode)})` : ''}</td><td>-${rupee(order.discount)}</td></tr>` : '',
    ...chargeLines(order).map((line) => `<tr><td>${esc(line.label)}</td><td>${rupee(line.amount)}</td></tr>`),
    `<tr class="total"><td>Total Paid</td><td>${rupee(order.total)}</td></tr>`,
  ].join('');

  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Invoice ${esc(order.orderNumber)}</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: 'Segoe UI', Arial, sans-serif; color: #1e293b; margin: 32px; }
  .top { display: flex; justify-content: space-between; align-items: flex-start; }
  .top h2 { margin: 0 0 4px; }
  .top p { margin: 0; color: #64748b; font-size: 13px; line-height: 1.5; }
  .meta { text-align: right; }
  .meta h3 { margin: 0 0 6px; letter-spacing: 1px; }
  hr { border: none; border-top: 1px solid #e2e8f0; margin: 18px 0; }
  .info { display: flex; justify-content: space-between; gap: 24px; margin-bottom: 18px; }
  .info h5 { margin: 0 0 6px; font-size: 13px; }
  .info p { margin: 0; font-size: 13px; line-height: 1.5; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; margin-bottom: 18px; }
  th, td { border: 1px solid #e2e8f0; padding: 7px 10px; text-align: left; }
  thead th { background: #005f73; color: #fff; }
  .summary { width: 260px; margin-left: auto; }
  .summary table { margin: 0; }
  .summary td:last-child { text-align: right; }
  .summary tr.total td { font-weight: 700; background: #f4f9fa; }
  .terms { margin-top: 24px; font-size: 11px; color: #64748b; line-height: 1.6; }
  @media print { body { margin: 12mm; } }
</style></head><body>
  <div class="top">
    <div><h2>Crispr Pilot</h2><p>Educational Platform<br>www.crisprlearning.com<br>support@crisprlearning.com</p></div>
    <div class="meta"><h3>INVOICE</h3><p><strong>Order #:</strong> ${esc(order.orderNumber)}<br><strong>Date:</strong> ${esc(fmtDay(order.orderDate))}<br><strong>Status:</strong> PAID</p></div>
  </div>
  <hr>
  <div class="info">
    <div><h5>Bill To:</h5><p><strong>${esc(bill.name)}</strong>${bill.email ? `<br>${esc(bill.email)}` : ''}${bill.mobile ? `<br>${esc(bill.mobile)}` : ''}${bill.address ? `<br>${esc(bill.address)}` : ''}</p></div>
    <div><h5>Payment Details:</h5><p><strong>Paid through:</strong> Razorpay${order.gatewayPaymentId ? `<br><strong>Reference:</strong> ${esc(order.gatewayPaymentId)}` : ''}</p></div>
  </div>
  <table><thead><tr><th>#</th><th>Item Description</th><th>Price</th><th>Qty</th><th>Amount</th></tr></thead><tbody>${itemRows}</tbody></table>
  <div class="summary"><table>${summaryRows}</table></div>
  <div class="terms"><strong>Terms &amp; Conditions:</strong><br>Thank you for your purchase. This is a computer-generated invoice and does not require a physical signature. For any queries, please contact our support team.</div>
  <script>window.onload = function () { window.print(); };</script>
</body></html>`;

  const win = window.open('', '_blank');
  if (!win) return false;
  win.document.open();
  win.document.write(html);
  win.document.close();
  return true;
}
