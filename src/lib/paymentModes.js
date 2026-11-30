// The payment modes the console offers, from Settings → Payments (the settings
// store; see settingsStore.js). Nothing here is a hard-coded list of modes.
//
//   payments.orderModes      how an order or a fee installment is paid, and how a
//                            refund is paid back: fixed codes, each with the label
//                            and the on/off switch Settings give it
//   payments.hostelFeeModes  how a Hostel Fee invoice is paid: codes staff add
//
// A NEW payment is offered only the modes that are switched on. A record made
// with a mode that has since been switched off (or removed) keeps it: the
// label helpers below still name it, falling back to the code itself.
//
//   const modes = useOrderModes();        // [{ code, label }] to offer in a form
//   const modes = useRefundModes();       // the same, plus "Payment gateway"
//   const modes = useHostelFeeModes();    // [{ code, label }]
//   orderModeLabel('bank_transfer')       // "Bank Transfer", or null when it is not an order mode
//   hostelFeeModeLabel('Cash')            // "Cash"

import { useMemo } from 'react';
import { activeOnly, getCachedSettings, useSettings } from './settingsStore';

// A refund sent back through the gateway that took the payment: not a mode of
// Settings, always offered for refunds (the API's PaymentModes::REFUND_GATEWAY).
export const REFUND_GATEWAY = { code: 'gateway', label: 'Payment gateway' };

const offered = (list) => activeOnly(list).map((mode) => ({ code: String(mode.code), label: mode.label || String(mode.code) }));

/** The order / installment payment modes switched on in Settings: [{ code, label }]. Empty until the settings have loaded. */
export function useOrderModes() {
  const settings = useSettings();
  return useMemo(() => offered(settings?.payments?.orderModes), [settings]);
}

/** How a refund can be paid back: the order modes switched on, then "Payment gateway". */
export function useRefundModes() {
  const modes = useOrderModes();
  return useMemo(() => [...modes, REFUND_GATEWAY], [modes]);
}

/** The Hostel Fee payment modes switched on in Settings: [{ code, label }]. */
export function useHostelFeeModes() {
  const settings = useSettings();
  return useMemo(() => offered(settings?.payments?.hostelFeeModes), [settings]);
}

/** The label Settings give an order mode, switched on or not; null when the code is not one. */
export function orderModeLabel(code, settings = getCachedSettings()) {
  const mode = (settings?.payments?.orderModes || []).find((entry) => entry.code === code);
  return mode ? (mode.label || mode.code) : null;
}

/** What a Hostel Fee payment's mode is called: the label of Settings, else the stored code (a gateway's name, a removed mode). */
export function hostelFeeModeLabel(code, settings = getCachedSettings()) {
  if (!code) return '';
  const mode = (settings?.payments?.hostelFeeModes || []).find((entry) => entry.code === code);
  return mode ? (mode.label || mode.code) : String(code);
}
