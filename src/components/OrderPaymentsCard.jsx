import React from 'react';
import {
  formatDay, methodIcon, methodLabel, orderStateMeta, paymentLabel, statusMeta, summarizeOrder,
} from '../lib/paymentsModel';
import { formatInstitute } from '../lib/instituteTime';
import Icon from './Icon';
import { formatMoney } from '../lib/money';
import { paymentLinkState } from './PaymentLinkDrawer';

// Every amount is in minor units of its row's currency (src/lib/money.js); the order's when a row names none.
// A moment (epoch seconds) is shown on the institute's calendar; a payment's own day (dueOn, paidOn) as it is.
const fmtDate = (ts) => (ts ? formatInstitute(ts, { year: 'numeric', month: 'short', day: 'numeric' }) : '—');
const dueDay = (p) => (p.dueOn ? formatDay(p.dueOn) : fmtDate(p.dueDate));
const paidDay = (p) => (p.paidOn ? formatDay(p.paidOn) : fmtDate(p.paidAt));

/**
 * Order-wise payment tracker: fee breakdown, paid vs outstanding, and the
 * timeline of payments made + installments still due.
 *
 * Props:
 *  - order:     { id, orderNumber, paymentMode, orderDate, totalAmount, item: { title, code? },
 *               feeLines?, discounts?, subtotal?, gstPercent?, gstAmount? } — the fee
 *               breakdown is shown only when the order carries feeLines
 *  - payments:  payment list (global list is fine — filtered by order here)
 *  - compact:   hide the fee breakdown (used inside modals / narrow columns)
 *  - onViewPayments: optional → renders a "View in Payments" action
 *  - highlightPaymentId: optional payment id to emphasise in the timeline
 *  - renderPaymentActions: optional (payment) => node, shown under a payment (e.g. Mark as paid)
 */
export default function OrderPaymentsCard({ order, payments, compact = false, onViewPayments, highlightPaymentId, renderPaymentActions }) {
  const s = summarizeOrder(order, payments);
  const money = (minor, currency) => formatMoney(minor ?? 0, { currency: currency || order.currency });
  const state = orderStateMeta(s.state);
  const feeLines = Array.isArray(order.feeLines) ? order.feeLines : [];
  const lineDiscount = feeLines.reduce((sum, l) => sum + ((l.originalAmount || l.amount) - l.amount), 0);
  const couponDiscount = (order.discounts || []).reduce((sum, d) => sum + d.amount, 0);

  return (
    <div className={`opc opc-${state.tone}`}>
      <div className="opc-head">
        <div className="opc-title">
          <div className="opc-order">
            <span className="opc-order-no">{order.orderNumber}</span>
            <span className={`opc-mode is-${order.paymentMode.toLowerCase()}`}>
              <Icon className={`ti ${order.paymentMode === 'INSTALLMENTS' ? 'ti-layout-list-thumb' : 'ti-check-box'}`} />
              {order.paymentMode === 'INSTALLMENTS' ? 'Installments' : 'Full payment'}
            </span>
            <span className={`opc-state is-${state.tone}`}><span className="opc-state-dot" />{state.label}</span>
          </div>
          <div className="opc-item">{order.item.title} <small>{order.item.code ? `· ${order.item.code} ` : ''}· ordered {fmtDate(order.orderDate)}</small></div>
        </div>
        <div className="opc-figures">
          <div className="opc-figure"><small>Paid</small><strong className="is-good">{money(s.paid)}</strong></div>
          <div className="opc-figure"><small>Outstanding</small><strong className={s.outstanding > 0 ? (s.state === 'overdue' ? 'is-bad' : 'is-warn') : ''}>{money(s.outstanding)}</strong></div>
          <div className="opc-figure"><small>Order total</small><strong>{money(s.total)}</strong></div>
        </div>
      </div>

      <div className="opc-bar" role="progressbar" aria-valuenow={s.paidPct} aria-valuemin="0" aria-valuemax="100" title={`${s.paidPct}% paid`}>
        <div className="opc-bar-fill" style={{ width: `${s.paidPct}%` }} />
      </div>
      <div className="opc-bar-meta">
        <span>{s.paidPct}% of order settled</span>
        {s.nextDue ? (
          <span className={`opc-next is-${statusMeta(s.nextDue.status).tone}`}>
            <Icon className="ti ti-alarm-clock" />
            {s.nextDue.status === 'overdue' ? 'Overdue since' : 'Next due'} {dueDay(s.nextDue)} · {money(s.nextDue.amount, s.nextDue.currency)}
          </span>
        ) : s.outstanding > 0.5 ? (
          // Money still owed with no schedule behind it: a manual order that is not paid in full.
          <span className="opc-next is-warn"><Icon className="ti ti-alarm-clock" /> {money(s.outstanding)} pending</span>
        ) : <span className="opc-next is-good"><Icon className="ti ti-check" /> Nothing pending</span>}
      </div>

      <div className={`opc-body ${compact || feeLines.length === 0 ? 'is-compact' : ''}`}>
        {!compact && feeLines.length > 0 && (
          <div className="opc-fees">
            <div className="opc-section-title"><Icon className="ti ti-receipt" /> Fee breakdown</div>
            <dl className="opc-rows">
              {feeLines.map((l) => (
                <div key={l.key}>
                  <dt>{l.label}{l.discountNote ? <small>{l.discountNote}</small> : null}</dt>
                  <dd>
                    {l.originalAmount && l.originalAmount !== l.amount ? <s>{money(l.originalAmount, l.currency)}</s> : null}
                    {money(l.amount, l.currency)}
                  </dd>
                </div>
              ))}
              {(order.discounts || []).map((d) => (
                <div key={d.code}><dt>Discount <small>{d.code}</small></dt><dd className="is-good">− {money(d.amount, d.currency)}</dd></div>
              ))}
              <div className="opc-sep" />
              <div><dt>Subtotal</dt><dd>{money(order.subtotal - couponDiscount)}</dd></div>
              <div><dt>GST ({order.gstPercent}%)</dt><dd>{money(order.gstAmount)}</dd></div>
              <div className="is-total"><dt>Total payable</dt><dd>{money(order.totalAmount)}</dd></div>
              {lineDiscount + couponDiscount > 0 ? (
                <div className="opc-saved"><dt /><dd className="is-good">You saved {money(lineDiscount + couponDiscount)}</dd></div>
              ) : null}
            </dl>
          </div>
        )}

        <div className="opc-timeline">
          <div className="opc-section-title">
            <Icon className="ti ti-time" /> Payments
            <span className="opc-count">{s.rows.filter((p) => p.status === 'paid').length} of {s.rows.length} settled</span>
          </div>
          <ol className="opc-steps">
            {s.rows.map((p) => {
              const m = statusMeta(p.status);
              const actions = renderPaymentActions ? renderPaymentActions(p) : null;
              // The small state of the installment's payment link: "Link shared", "Link expired", …
              const linkState = paymentLinkState(p);
              const linkTitle = linkState && p.paymentLink
                ? `${methodLabel(p.paymentLink.gateway)} link for ${money(p.paymentLink.amount, p.paymentLink.currency || p.currency)}${p.paymentLink.sentTo && p.paymentLink.sentAt ? `, emailed to ${p.paymentLink.sentTo} on ${fmtDate(p.paymentLink.sentAt)}` : ', not emailed'}`
                : undefined;
              return (
                <li key={p.id} className={`opc-step is-${m.tone} ${highlightPaymentId === p.id ? 'is-highlight' : ''}`}>
                  <span className="opc-step-dot"><Icon className={`ti ${p.status === 'paid' ? 'ti-check' : p.status === 'overdue' || p.status === 'failed' ? 'ti-alert' : 'ti-time'}`} /></span>
                  <div className="opc-step-body">
                    <div className="opc-step-top">
                      <span className="opc-step-label">{paymentLabel(p)}</span>
                      <span className="opc-step-amt">{money(p.amount, p.currency)}</span>
                    </div>
                    <div className="opc-step-meta">
                      <span className={`opc-pill is-${m.tone}`}>{m.label}</span>
                      {p.status === 'paid' ? (
                        <>
                          <span><Icon className="ti ti-calendar" /> {paidDay(p)}</span>
                          {p.channel ? <span className={`opc-chan is-${p.channel.toLowerCase()}`}>{p.channel}</span> : null}
                          <span><Icon className={`ti ${methodIcon(p.method)}`} /> {methodLabel(p.method)}</span>
                          {p.reference ? <span className="is-mono">{p.reference}</span> : null}
                          {p.invoiceNo ? <span className="is-mono">Invoice {p.invoiceNo}</span> : null}
                          {p.late ? <span className="opc-adjusted">paid late</span> : null}
                        </>
                      ) : (
                        <>
                          {p.dueDate ? <span><Icon className="ti ti-calendar" /> Due {dueDay(p)}</span> : null}
                          {p.method ? <span><Icon className={`ti ${methodIcon(p.method)}`} /> {methodLabel(p.method)}</span> : null}
                        </>
                      )}
                      {linkState ? (
                        <span className={`opc-link-state is-${linkState.tone}`} title={linkTitle}>
                          <Icon className={`ti ${linkState.tone === 'warning' ? 'ti-alert' : 'ti-link'}`} /> {linkState.label}
                        </span>
                      ) : null}
                      {p.note ? <span className="opc-note"><Icon className="ti ti-comment-alt" /> {p.note}</span> : null}
                      {p.originalBaseAmount != null && p.originalBaseAmount !== p.baseAmount ? (
                        <span className="opc-adjusted" title={`Adjusted from ${money(p.originalBaseAmount, p.currency)} + GST`}>adjusted from <s>{money(p.originalBaseAmount, p.currency)}</s></span>
                      ) : null}
                      {p.originalDueDate != null && p.originalDueDate !== p.dueDate ? (
                        <span className="opc-adjusted">rescheduled from {fmtDate(p.originalDueDate)}</span>
                      ) : null}
                      {p.mergedFrom?.length ? (
                        <span className="opc-adjusted" title={p.mergedFrom.map((m) => `${m.label} (${money(m.amount, m.currency || p.currency)})`).join(' + ')}>merged from {p.mergedFrom.length} installments</span>
                      ) : null}
                      {p.baseAmount != null && p.gstAmount != null ? <span className="opc-step-gst">{money(p.baseAmount, p.currency)} + GST {money(p.gstAmount, p.currency)}</span> : null}
                    </div>
                    {actions ? <div className="opc-step-actions">{actions}</div> : null}
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      </div>

      {onViewPayments ? (
        <div className="opc-foot">
          <button type="button" className="opc-link" onClick={() => onViewPayments(order)}>
            <Icon className="ti ti-list" /> View in Payments
          </button>
        </div>
      ) : null}
    </div>
  );
}
