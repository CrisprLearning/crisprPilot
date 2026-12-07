// Money in the admin console: ONE unit and ONE way of showing it.
//
// Every amount the API sends or takes is a whole number of the currency's
// MINOR unit (paise for INR, cents for USD, fils for KWD): Rs 2,500.00
// travels and is stored as 250000. The currency is never assumed: a row of
// the API carries its own `currency`, and an amount without one is in the
// institute's (Settings → Localisation, lib/localisation.js). The currency
// decides the symbol, the number of decimals (its exponent: 2 for INR, 3 for
// KWD, 0 for JPY) and the digit grouping. This module is the only place that
// turns minor units into text or typed text into minor units.
//
//   formatMoney(minor, { currency })      "₹2,500.00"   always the currency's decimals and grouping,
//                                         "-₹500.00" for a negative amount
//   formatMoneyCompact(minor, …)          "₹12.4 L"     only where a screen already abbreviated
//   paiseToRupeesInput(minor, …)          "2500.50"     to pre-fill a form field (staff type major units)
//   rupeesToPaise(input, …)               250050        from a form field; null when it is not an
//                                         amount; more decimals than the currency has is REFUSED
//   paiseToRupeesNumber(minor, …)         2500.5        a plain major-unit number for CSV / Excel cells
//   paiseToDecimal(minor, …)              "2500.50"     the same as text with the currency's decimals
//   currencySymbol(currency)              "₹"           for a column headed "Amount (₹)"
//   exportMoneyNote(currency)             "Amounts are in INR (₹), with two decimals."
//   moneyTimes(minor, hours)              540000        a rate × hours preview, half up to the minor unit
//                                         (the one rounding rule, the same as the API's Money::times)
//   moneyShare(minor, n, d)               2100          minor × n ÷ d, half up: the API's Money::share,
//                                         for PREVIEWING a percentage (a tax or extra)
//   moneyBasisPoints(minor, bp)           2100          a percentage given in hundredths of a percent
//
// The paise / rupee names are kept from when the console only knew INR; they
// mean minor / major units of the given (else the institute's) currency.
// minorToDecimal, minorToMajorInput, majorToMinor, majorInputError and
// minorToMajorNumber are the same functions under currency-neutral names.
//
// Nothing else here rounds: minor units are integers, added and subtracted as
// integers. Do not use toFixed, toLocaleString, / 100 or * 100 on money anywhere else.

import { currencyInfo } from './localisation.js';

const EMPTY = '—';

function toMinor(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? Math.trunc(n) : null;
}

function group(digits, grouping) {
  if (digits.length <= 3) return digits;
  if (grouping === 'indian') {
    // 12500000 → "1,25,00,000"
    return `${digits.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${digits.slice(-3)}`;
  }
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ','); // 12500000 → "12,500,000"
}

// The whole and fractional digits of an amount, by digits rather than division, so no float is involved.
function split(abs, exponent) {
  if (exponent === 0) return { whole: String(abs), fraction: '' };
  const base = 10 ** exponent;
  return { whole: String(Math.floor(abs / base)), fraction: String(abs % base).padStart(exponent, '0') };
}

/** "2500.50" from 250050 (INR), "12.345" from 12345 (KWD), "2500" from 2500 (JPY); '' for nothing. */
export function paiseToDecimal(minor, { currency } = {}) {
  const n = toMinor(minor);
  if (n === null) return '';
  const { exponent } = currencyInfo(currency);
  const { whole, fraction } = split(Math.abs(n), exponent);
  return `${n < 0 ? '-' : ''}${whole}${fraction ? `.${fraction}` : ''}`;
}

/** The symbol printed before an amount of the currency ("₹", "$", "AED"), trimmed. */
export function currencySymbol(currency) {
  return currencyInfo(currency).symbol.trim();
}

/**
 * An amount in minor units as people read it: the currency's symbol, its
 * grouping and ALWAYS its number of decimals. A missing amount is "—".
 *   250000 INR → "₹2,500.00"   12500050 INR → "₹1,25,000.50"   -50000 INR → "-₹500.00"
 *   250000 USD → "$2,500.00"   12345 KWD → "KWD 12.345"
 * `currency` is the row's own `currency`; left out, the institute's.
 * `symbol: ''` leaves the sign out ("2,500.00"), for a column headed "(₹)".
 */
export function formatMoney(minor, { currency, symbol, empty = EMPTY } = {}) {
  const n = toMinor(minor);
  if (n === null) return empty;
  const info = currencyInfo(currency);
  const { whole, fraction } = split(Math.abs(n), info.exponent);
  const sign = symbol ?? info.symbol;
  return `${n < 0 ? '-' : ''}${sign}${group(whole, info.grouping)}${fraction ? `.${fraction}` : ''}`;
}

/**
 * The short form of the screens that abbreviate (Batch Performance, Profit):
 * from one lakh up an Indian-grouped currency reads in lakhs with one
 * decimal, "₹12.4 L"; any other from a million up in millions, "$1.2 M".
 * Below that it is the full amount. The decimal is cut, not rounded up, so
 * the tile never shows more than the amount.
 */
export function formatMoneyCompact(minor, { currency, symbol, empty = EMPTY } = {}) {
  const n = toMinor(minor);
  if (n === null) return empty;
  const info = currencyInfo(currency);
  const sign = symbol ?? info.symbol;
  const abs = Math.abs(n);
  const step = (info.grouping === 'indian' ? 100000 : 1000000) * 10 ** info.exponent; // a lakh, or a million, of major units
  if (abs < step) return formatMoney(n, { currency: info.code, symbol: sign });
  const tenths = Math.floor(abs / (step / 10));
  return `${n < 0 ? '-' : ''}${sign}${group(String(Math.floor(tenths / 10)), info.grouping)}.${tenths % 10} ${info.grouping === 'indian' ? 'L' : 'M'}`;
}

/** Minor units as the text of an amount field: 250050 → "2500.50", 250000 → "2500.00"; nothing → "". */
export function paiseToRupeesInput(minor, { currency } = {}) {
  return paiseToDecimal(minor, { currency });
}

// Commas, spaces and a symbol in front ("₹", "$", "AED") are dropped.
function cleanAmount(input) {
  return String(input ?? '').replace(/[,\s]/g, '').replace(/^(-?)(?:Rs\.?|[A-Z]{1,3}\$?|[^\w\s.-])+/, '$1');
}

function parseMajor(input, exponent, allowNegative) {
  if (input === null || input === undefined) return null;
  const text = cleanAmount(input);
  const match = exponent === 0
    ? /^(-?)(\d+)()$/.exec(text)
    : new RegExp(`^(-?)(\\d*)(?:\\.(\\d{0,${exponent}}))?$`).exec(text);
  if (!match || (match[2] === '' && !match[3])) return null;
  if (match[1] === '-' && !allowNegative) return null;
  const whole = match[2] === '' ? 0 : Number(match[2]);
  const minor = whole * 10 ** exponent + (exponent ? Number((match[3] || '').padEnd(exponent, '0')) : 0);
  if (!Number.isSafeInteger(minor)) return null;
  return match[1] === '-' && minor !== 0 ? -minor : minor;
}

/**
 * What staff typed into an amount field, as minor units. Accepts digits with
 * commas, spaces or the currency's symbol in front and up to the currency's
 * decimals: "1,250.50" → 125050, "2500" → 250000, ".5" → 50 (INR). Returns
 * null for an empty field, for anything that is not an amount, for a negative
 * amount (unless `allowNegative`) and for more decimals than the currency
 * has: "12.345" is refused for INR rather than rounded.
 */
export function rupeesToPaise(input, { allowNegative = false, currency } = {}) {
  return parseMajor(input, currencyInfo(currency).exponent, allowNegative);
}

/** Why an amount field cannot be read, for the form's error line; '' when it can. */
export function rupeesInputError(input, label = 'Amount', { currency } = {}) {
  const { exponent } = currencyInfo(currency);
  const text = cleanAmount(input);
  if (text === '') return `${label} is required.`;
  if (exponent === 0 && text.includes('.')) return `${label} cannot have decimals.`;
  if (exponent > 0 && new RegExp(`^-?\\d*\\.\\d{${exponent + 1},}$`).test(text)) {
    return `${label} can have at most ${exponent === 2 ? 'two' : exponent === 3 ? 'three' : exponent} decimal${exponent === 1 ? '' : 's'}.`;
  }
  const example = exponent === 0 ? '1250' : `1250.${'5'.padEnd(exponent, '0')}`;
  return rupeesToPaise(input, { currency }) === null ? `${label} must be an amount, like ${example}.` : '';
}

/**
 * A major-unit NUMBER for a spreadsheet cell (CSV / Excel exports write
 * major units with the currency's decimals, not minor units, so the sheet
 * stays readable). Empty → ''.
 */
export function paiseToRupeesNumber(minor, { currency } = {}) {
  const text = paiseToDecimal(minor, { currency });
  return text === '' ? '' : Number(text);
}

// Currency-neutral names for the same functions.
export const minorToDecimal = paiseToDecimal;
export const minorToMajorInput = paiseToRupeesInput;
export const majorToMinor = rupeesToPaise;
export const majorInputError = rupeesInputError;
export const minorToMajorNumber = paiseToRupeesNumber;

/**
 * A rate in minor units times a quantity with up to two decimals (hours
 * taught), for PREVIEWING what the API will store: the same rule as the
 * API's Money::times, half up to the nearest minor unit, in whole-number
 * arithmetic. 4.5 h at 120000 → 540000. null when either is not a number.
 */
export function moneyTimes(minor, quantity) {
  const rate = toMinor(minor);
  const hundredths = parseMajor(quantity, 2, false); // "4.5" → 450 hundredths
  if (rate === null || hundredths === null) return null;
  return Math.floor((2 * rate * hundredths + 100) / 200);
}

/**
 * minor × numerator ÷ denominator, rounded HALF UP to the nearest minor unit,
 * for PREVIEWING what the API will compute: the same rule as the API's
 * Money::share, in whole-number arithmetic (BigInt, so no float ever holds
 * the amount). A negative amount rounds half away from zero. null when a
 * value is not a whole number, the numerator is negative or the denominator
 * is not above zero.
 */
export function moneyShare(minor, numerator, denominator) {
  const amount = toMinor(minor);
  if (amount === null || !Number.isSafeInteger(numerator) || !Number.isSafeInteger(denominator) || numerator < 0 || denominator <= 0) return null;
  const abs = BigInt(Math.abs(amount));
  const rounded = Number((2n * abs * BigInt(numerator) + BigInt(denominator)) / (2n * BigInt(denominator)));
  if (!Number.isSafeInteger(rounded)) return null;
  return amount < 0 && rounded !== 0 ? -rounded : rounded;
}

/**
 * A percentage of an amount, the percentage given in basis points
 * (hundredths of a percent: 1800 is 18%, 525 is 5.25%), half up to the
 * minor unit. The same as the API's Money::basisPoints.
 */
export function moneyBasisPoints(minor, basisPoints) {
  return moneyShare(minor, basisPoints, 10000);
}

/** The note an export carries where it has a header line: "Amounts are in INR (₹), with two decimals." */
export function exportMoneyNote(currency) {
  const info = currencyInfo(currency);
  const decimals = ['no decimals', 'one decimal', 'two decimals', 'three decimals'][info.exponent] || `${info.exponent} decimals`;
  return `Amounts are in ${info.code} (${info.symbol.trim()}), with ${decimals}.`;
}
