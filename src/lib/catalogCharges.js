// The taxes and extras of a catalog item (catalog.taxDetails), as the API's
// App\Modules\Catalog\Support\CatalogCharges defines them. ONE value rule:
//
//   PERCENTAGE  value = whole HUNDREDTHS OF A PERCENT (1800 = 18%, 525 = 5.25%),
//               charged on the price after any discount, half up to the minor unit
//   FLAT        value = whole MINOR UNITS of the item's currency (5000 = ₹50.00
//               for INR), added once per order line of the item, whatever the quantity
//
// Prices are tax-exclusive: charges are added on top of the selling price.
// Staff type a percentage ("5", "5.25") or an amount ("50", "49.50"); this module
// is the only place that turns that text into the stored integer and back.
// Everything here is pure (no React, no API) and unit tested.

import { formatMoney, moneyBasisPoints, paiseToRupeesInput, rupeesInputError, rupeesToPaise } from './money.js';

export const PERCENTAGE = 'PERCENTAGE';
export const FLAT = 'FLAT';
export const PERCENTAGE_MAX = 10000; // 100%
export const FLAT_MAX = 100000000;   // minor units (₹10,00,000.00 for INR)

// "FIXED" is how older rows spelled a flat charge.
export const chargeMode = (mode) => (String(mode || '').toUpperCase() === PERCENTAGE ? PERCENTAGE : FLAT);

/** "5.25" → 525, "18" → 1800, ".5" → 50. null when it is not a percentage with at most two decimals. */
export function percentInputToStored(input) {
  const text = String(input ?? '').replace(/[\s%]/g, '');
  const match = /^(\d*)(?:\.(\d{0,2}))?$/.exec(text);
  if (!match || (match[1] === '' && !match[2])) return null;
  const stored = Number(match[1] || 0) * 100 + Number((match[2] || '').padEnd(2, '0'));
  return Number.isSafeInteger(stored) ? stored : null;
}

/** 525 → "5.25", 1800 → "18", 50 → "0.5": the text of a percentage field. */
export function storedToPercentInput(stored) {
  const n = Number(stored);
  if (!Number.isInteger(n) || n < 0) return '';
  const cents = n % 100;
  const fraction = cents === 0 ? '' : `.${String(cents).padStart(2, '0').replace(/0$/, '')}`;
  return `${Math.floor(n / 100)}${fraction}`;
}

// `currency` (a flat charge's): the item's, else the institute's.

/** What staff typed for a charge of the mode, as the stored integer; null when it cannot be read. */
export function chargeInputToStored(mode, input, { currency } = {}) {
  return chargeMode(mode) === PERCENTAGE ? percentInputToStored(input) : rupeesToPaise(input, { currency });
}

/** The stored value of a charge as the text of its form field. */
export function chargeStoredToInput(mode, stored, { currency } = {}) {
  return chargeMode(mode) === PERCENTAGE ? storedToPercentInput(stored) : paiseToRupeesInput(stored, { currency });
}

/** Why a charge's typed value cannot be saved; '' when it can. */
export function chargeInputError(mode, input, label = 'The value', { currency } = {}) {
  const percent = chargeMode(mode) === PERCENTAGE;
  if (String(input ?? '').trim() === '') return `${label} is required.`;
  const stored = chargeInputToStored(mode, input, { currency });
  if (stored === null) {
    return percent
      ? `${label} must be a percentage with at most two decimals, like 5 or 5.25.`
      : rupeesInputError(input, label, { currency });
  }
  if (percent && stored > PERCENTAGE_MAX) return `${label} cannot be more than 100%.`;
  if (!percent && stored > FLAT_MAX) return `${label} cannot be more than ${formatMoney(FLAT_MAX, { currency })}.`;
  return '';
}

/** "18%" / "5.25%" / "₹50.00": a charge's rate as people read it. */
export function chargeValueText(mode, stored, { currency } = {}) {
  return chargeMode(mode) === PERCENTAGE ? `${storedToPercentInput(stored)}%` : formatMoney(stored, { currency });
}

/**
 * What one charge adds to ONE unit sold on its own at the selling price, in
 * minor units: the API's CatalogCharges::amount with no discount. null when the
 * price or the value is not a whole number.
 */
export function chargeAmount(charge, sellingPaise) {
  if (charge?.value === null || charge?.value === undefined || charge?.value === '') return null;
  const price = Number(sellingPaise);
  const value = Number(charge.value);
  if (!Number.isInteger(price) || !Number.isInteger(value) || price < 0 || value < 0) return null;
  return chargeMode(charge.mode) === PERCENTAGE ? moneyBasisPoints(price, value) : value;
}

/**
 * The price breakdown of an item: each charge with its amount, the taxes,
 * the extras and what the customer pays for one unit. The same sum as the
 * API's CatalogCharges::breakdown (`priceBreakdown` on a catalog row).
 * null when the price or any charge cannot be computed.
 */
export function priceBreakdown(sellingPaise, charges) {
  if (sellingPaise === null || sellingPaise === undefined || sellingPaise === '') return null;
  const price = Number(sellingPaise);
  if (!Number.isInteger(price) || price < 0) return null;
  const lines = [];
  let taxes = 0;
  let extras = 0;
  for (const charge of charges || []) {
    const amount = chargeAmount(charge, price);
    if (amount === null) return null;
    if (charge.type === 'TAX') taxes += amount;
    else extras += amount;
    lines.push({ ...charge, amount });
  }
  return { sellingPrice: price, charges: lines, taxes, extras, total: price + taxes + extras };
}
