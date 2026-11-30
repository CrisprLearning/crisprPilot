// Money in the admin console: ONE unit and ONE way of showing it.
//
// Every amount the admin API (/api/admin/...) sends or takes is a whole number
// of PAISE (100 paise = ₹1): ₹2,500.00 travels and is stored as 250000. This
// module is the only place that turns paise into text or typed text into paise.
//
//   formatMoney(paise)          "₹2,500.00"   always two decimals, Indian grouping,
//                               "-₹500.00" for a negative amount
//   formatMoneyCompact(paise)   "₹12.4 L"     only where a screen already abbreviated
//   paiseToRupeesInput(paise)   "2500.50"     to pre-fill a form field (staff type rupees)
//   rupeesToPaise(input)        250050        from a form field; null when it is not an
//                               amount; more than two decimals is REFUSED, never rounded
//   paiseToRupeesNumber(paise)  2500.5        a plain rupee number for CSV / Excel cells
//   paiseToDecimal(paise)       "2500.50"     the same as text with two decimals
//   moneyTimes(paise, hours)    540000        a rate × hours preview, half up to the paisa
//                               (the one rounding rule, the same as the API's Money::times)
//   moneyShare(paise, n, d)     2100          paise × n ÷ d, half up to the paisa: the API's
//                               Money::share, for PREVIEWING a percentage (a tax or extra)
//   moneyBasisPoints(paise, bp) 2100          a percentage given in hundredths of a percent
//
// Nothing else here rounds: paise are integers, added and subtracted as integers.
// Do not use toFixed, toLocaleString, / 100 or * 100 on money anywhere else.

const EMPTY = '—';

function toPaise(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? Math.trunc(n) : null;
}

// Indian digit grouping of a whole number given as digits: 12500000 → "1,25,00,000".
function groupIndian(digits) {
  if (digits.length <= 3) return digits;
  return `${digits.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${digits.slice(-3)}`;
}

// "2500.50" from 250050, by digits rather than division, so no float is involved.
export function paiseToDecimal(paise) {
  const n = toPaise(paise);
  if (n === null) return '';
  const abs = Math.abs(n);
  const whole = Math.floor(abs / 100);
  return `${n < 0 ? '-' : ''}${whole}.${String(abs % 100).padStart(2, '0')}`;
}

/**
 * An amount in paise as people read it: the rupee sign, Indian grouping and
 * ALWAYS two decimals. A missing amount is "—".
 *   250000 → "₹2,500.00"   12500050 → "₹1,25,000.50"   -50000 → "-₹500.00"
 * `symbol: ''` leaves the sign out ("2,500.00"), for a column headed "(₹)".
 */
export function formatMoney(paise, { symbol = '₹', empty = EMPTY } = {}) {
  const n = toPaise(paise);
  if (n === null) return empty;
  const abs = Math.abs(n);
  const whole = String(Math.floor(abs / 100));
  return `${n < 0 ? '-' : ''}${symbol}${groupIndian(whole)}.${String(abs % 100).padStart(2, '0')}`;
}

/**
 * The short form of the one screen that abbreviates (Batch Performance):
 * from one lakh up it reads in lakhs with one decimal, "₹12.4 L"; below
 * that it is the full amount. The decimal is cut, not rounded up, so the
 * tile never shows more than the amount.
 */
export function formatMoneyCompact(paise, { symbol = '₹', empty = EMPTY } = {}) {
  const n = toPaise(paise);
  if (n === null) return empty;
  const abs = Math.abs(n);
  if (abs < 10000000) return formatMoney(n, { symbol });
  const tenths = Math.floor(abs / 1000000); // tenths of a lakh
  return `${n < 0 ? '-' : ''}${symbol}${groupIndian(String(Math.floor(tenths / 10)))}.${tenths % 10} L`;
}

/** Paise as the text of a rupee form field: 250050 → "2500.50", 250000 → "2500.00"; nothing → "". */
export function paiseToRupeesInput(paise) {
  return paiseToDecimal(paise);
}

/**
 * What staff typed into a rupee field, as paise. Accepts digits with commas,
 * spaces or a ₹ sign and up to TWO decimals: "1,250.50" → 125050, "2500" →
 * 250000, ".5" → 50. Returns null for an empty field, for anything that is
 * not an amount, for a negative amount (unless `allowNegative`) and for more
 * than two decimals: "12.345" is refused rather than rounded.
 */
export function rupeesToPaise(input, { allowNegative = false } = {}) {
  if (input === null || input === undefined) return null;
  const text = String(input).replace(/[,\s₹]/g, '');
  const match = /^(-?)(\d*)(?:\.(\d{0,2}))?$/.exec(text);
  if (!match || (match[2] === '' && !match[3])) return null;
  if (match[1] === '-' && !allowNegative) return null;
  const whole = match[2] === '' ? 0 : Number(match[2]);
  const paise = whole * 100 + Number((match[3] || '').padEnd(2, '0'));
  if (!Number.isSafeInteger(paise)) return null;
  return match[1] === '-' && paise !== 0 ? -paise : paise;
}

/** Why a rupee field cannot be read, for the form's error line; '' when it can. */
export function rupeesInputError(input, label = 'Amount') {
  const text = String(input ?? '').replace(/[,\s₹]/g, '');
  if (text === '') return `${label} is required.`;
  if (/^-?\d*\.\d{3,}$/.test(text)) return `${label} can have at most two decimals (paise).`;
  return rupeesToPaise(input) === null ? `${label} must be an amount in rupees, like 1250.50.` : '';
}

/**
 * A rupee NUMBER for a spreadsheet cell (CSV / Excel exports write rupees
 * with two decimals, not paise, so the sheet stays readable). Empty → ''.
 */
export function paiseToRupeesNumber(paise) {
  const text = paiseToDecimal(paise);
  return text === '' ? '' : Number(text);
}

/**
 * A rate in paise times a quantity with up to two decimals (hours taught),
 * for PREVIEWING what the API will store: the same rule as the API's
 * Money::times, half up to the nearest paisa, in whole-number arithmetic.
 * 4.5 h at 120000 paise → 540000. null when either is not a number.
 */
export function moneyTimes(paise, quantity) {
  const rate = toPaise(paise);
  const hundredths = rupeesToPaise(quantity); // "4.5" → 450 hundredths
  if (rate === null || hundredths === null) return null;
  return Math.floor((2 * rate * hundredths + 100) / 200);
}

/**
 * paise × numerator ÷ denominator, rounded HALF UP to the nearest paisa, for
 * PREVIEWING what the API will compute: the same rule as the API's
 * Money::share, in whole-number arithmetic (BigInt, so no float ever holds
 * the amount). A negative amount rounds half away from zero. null when a
 * value is not a whole number, the numerator is negative or the denominator
 * is not above zero.
 */
export function moneyShare(paise, numerator, denominator) {
  const amount = toPaise(paise);
  if (amount === null || !Number.isSafeInteger(numerator) || !Number.isSafeInteger(denominator) || numerator < 0 || denominator <= 0) return null;
  const abs = BigInt(Math.abs(amount));
  const rounded = Number((2n * abs * BigInt(numerator) + BigInt(denominator)) / (2n * BigInt(denominator)));
  if (!Number.isSafeInteger(rounded)) return null;
  return amount < 0 && rounded !== 0 ? -rounded : rounded;
}

/**
 * A percentage of an amount, the percentage given in basis points
 * (hundredths of a percent: 1800 is 18%, 525 is 5.25%), half up to the paisa.
 * The same as the API's Money::basisPoints.
 */
export function moneyBasisPoints(paise, basisPoints) {
  return moneyShare(paise, basisPoints, 10000);
}

/** The note an export carries where it has a header line. */
export const EXPORT_MONEY_NOTE = 'Amounts are in rupees (₹), with two decimals.';
