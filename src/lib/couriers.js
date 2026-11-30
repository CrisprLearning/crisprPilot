import { activeOnly } from './settingsStore';

// The couriers a delivery can be dispatched with: Settings › delivery.couriers,
// each { code, name, active, trackingRequired }. "Other" (code OTHER) is always
// there and never needs a tracking number; staff may type who carried it.
//
// A delivery stores the courier's name (`delivery.courier`, what lists and
// labels print) and, since the list exists, the code it was chosen by
// (`delivery.courierCode`). Rows dispatched before that hold free text and no
// code: they read as the list entry of the same name when there is one, else
// as "Other" with the stored text.
export const COURIER_OTHER = 'OTHER';

const FALLBACK_OTHER = { code: COURIER_OTHER, name: 'Other', active: true, trackingRequired: false };

function listOf(settings) {
  const couriers = Array.isArray(settings?.delivery?.couriers) ? settings.delivery.couriers : [];
  return couriers.some((entry) => entry.code === COURIER_OTHER) ? couriers : [...couriers, FALLBACK_OTHER];
}

export function courierByCode(settings, code) {
  return listOf(settings).find((entry) => entry.code === code) || null;
}

// What the dispatch form starts with for a delivery: { code, otherName }.
export function courierOfDelivery(settings, delivery) {
  const stored = String(delivery?.courier || '').trim();
  const couriers = listOf(settings);
  const byCode = delivery?.courierCode ? couriers.find((entry) => entry.code === delivery.courierCode) : null;
  if (byCode) {
    // "Other" keeps the name staff typed, unless it is just the entry's own name.
    return { code: byCode.code, otherName: byCode.code === COURIER_OTHER && stored.toLowerCase() !== byCode.name.toLowerCase() ? stored : '' };
  }
  if (!stored) return { code: '', otherName: '' };
  const byName = couriers.find((entry) => entry.name.toLowerCase() === stored.toLowerCase());
  return byName ? { code: byName.code, otherName: '' } : { code: COURIER_OTHER, otherName: stored };
}

// The couriers offered: the active ones, plus the one already on the delivery when it has been switched off since.
export function courierChoices(settings, currentCode) {
  const couriers = listOf(settings);
  const active = activeOnly(couriers);
  const current = currentCode ? couriers.find((entry) => entry.code === currentCode) : null;
  return current && !current.active ? [...active, current] : active;
}

// Whether a consignment sent by this courier must carry a tracking number.
export function trackingRequired(settings, code) {
  return Boolean(courierByCode(settings, code)?.trackingRequired);
}

// Delhivery can book the consignment itself: with booking switched on in
// Settings (delivery.delhivery.enabled), a dispatch by Delhivery sent without
// a tracking number is booked through Delhivery's API, and the AWB it answers
// becomes the tracking number.
export const COURIER_DELHIVERY = 'DELHIVERY';
export const BOOKING_WEIGHT_MAX = 50000; // grams

export function booksOnDispatch(settings, code) {
  return code === COURIER_DELHIVERY && Boolean(settings?.delivery?.delhivery?.enabled);
}

export function defaultBookingWeight(settings) {
  const grams = Number(settings?.delivery?.delhivery?.defaultWeightGrams);
  return Number.isInteger(grams) && grams > 0 ? grams : 500;
}

// The whole of a dispatch, as the API takes it. `moving` is false when the
// order is already dispatched and only its courier details are corrected.
export function dispatchPayload(settings, form, moving = true) {
  const trackingNumber = String(form.trackingNumber || '').trim();
  const payload = { ...courierPayload(form.code, form.otherName), trackingNumber };
  if (moving && !trackingNumber && booksOnDispatch(settings, form.code)) payload.weightGrams = Number(String(form.weight).trim());
  return payload;
}

// The courier part of a delivery update, as the API takes it.
export function courierPayload(code, otherName) {
  return code === COURIER_OTHER ? { courierCode: code, courier: String(otherName || '').trim() } : { courierCode: code };
}
