// The institute's localisation: its currency, locale, timezone and country
// calling code. They are settings (crispr-api docs/SETTINGS_API.md →
// `localisation`, in GET /admin/settings/public), so the console never names
// a currency ('INR', '₹'), a zone ('Asia/Kolkata') or a calling code ('91').
//
//   instituteCurrency()     "INR"           what an amount without its own `currency` is in
//   instituteLocale()       "en-IN"         how numbers and dates are written
//   instituteTimeZone()     "Asia/Kolkata"  which calendar day a moment falls on
//   instituteCountryCode()  "91"            digits: the code of a number given without one
//   currencyInfo(code)      { code, symbol, exponent, grouping, name }
//
// settingsStore hands every copy of the settings it gets to
// setLocalisation(), so a value is there at once; until the settings have
// been read once on this browser the API's own defaults are used. This module
// imports nothing, so the plain helpers built on it (money.js, instituteTime.js,
// phone.js) run under node --test too. A component that should re-render when
// they change calls useSettings().

// The API's defaults until Settings → Localisation is saved (config/localisation.php).
const DEFAULTS = { currency: 'INR', locale: 'en-IN', timezone: 'Asia/Kolkata', countryCode: '+91' };

/**
 * The currencies the API knows, as config/localisation.php lists them:
 * symbol printed before the amount (its receipt icon is in lib/iconMap.js), exponent = digits after the decimal point
 * (amounts travel as whole minor units: 10^exponent of them make one major
 * unit), grouping 'indian' (1,25,000.00) or 'western' (125,000.00).
 */
export const CURRENCIES = {
  INR: { name: 'Indian Rupee', symbol: '₹', exponent: 2, grouping: 'indian' },
  USD: { name: 'US Dollar', symbol: '$', exponent: 2, grouping: 'western' },
  EUR: { name: 'Euro', symbol: '€', exponent: 2, grouping: 'western' },
  GBP: { name: 'Pound Sterling', symbol: '£', exponent: 2, grouping: 'western' },
  AED: { name: 'UAE Dirham', symbol: 'AED ', exponent: 2, grouping: 'western' },
  SAR: { name: 'Saudi Riyal', symbol: 'SAR ', exponent: 2, grouping: 'western' },
  QAR: { name: 'Qatari Riyal', symbol: 'QAR ', exponent: 2, grouping: 'western' },
  OMR: { name: 'Omani Rial', symbol: 'OMR ', exponent: 3, grouping: 'western' },
  KWD: { name: 'Kuwaiti Dinar', symbol: 'KWD ', exponent: 3, grouping: 'western' },
  BHD: { name: 'Bahraini Dinar', symbol: 'BHD ', exponent: 3, grouping: 'western' },
  SGD: { name: 'Singapore Dollar', symbol: 'S$', exponent: 2, grouping: 'western' },
  AUD: { name: 'Australian Dollar', symbol: 'A$', exponent: 2, grouping: 'western' },
  CAD: { name: 'Canadian Dollar', symbol: 'C$', exponent: 2, grouping: 'western' },
  NPR: { name: 'Nepalese Rupee', symbol: 'Rs ', exponent: 2, grouping: 'indian' },
  LKR: { name: 'Sri Lankan Rupee', symbol: 'Rs ', exponent: 2, grouping: 'western' },
  BDT: { name: 'Bangladeshi Taka', symbol: '৳', exponent: 2, grouping: 'indian' },
  JPY: { name: 'Japanese Yen', symbol: '¥', exponent: 0, grouping: 'western' },
};

let current = {};

/** The `localisation` group of the settings (settingsStore calls this). */
export function setLocalisation(group) {
  current = group && typeof group === 'object' ? group : {};
}

function localisation() {
  return current;
}

function isZone(name) {
  if (!name) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: name });
    return true;
  } catch {
    return false;
  }
}

/** The institute's currency, ISO 4217 ("INR"). */
export function instituteCurrency() {
  const code = String(localisation().currency || '').toUpperCase();
  return CURRENCIES[code] ? code : DEFAULTS.currency;
}

/** The institute's locale, a BCP 47 tag ("en-IN"). */
export function instituteLocale() {
  const tag = localisation().locale || DEFAULTS.locale;
  try {
    return Intl.getCanonicalLocales(tag)[0] || DEFAULTS.locale;
  } catch {
    return DEFAULTS.locale;
  }
}

/** The institute's timezone, an IANA name ("Asia/Kolkata"). */
export function instituteTimeZone() {
  const zone = localisation().timezone;
  return isZone(zone) ? zone : DEFAULTS.timezone;
}

/** The institute's country calling code as digits ("91"). */
export function instituteCountryCode() {
  const digits = String(localisation().countryCode || DEFAULTS.countryCode).replace(/\D+/g, '');
  return digits || DEFAULTS.countryCode.replace(/\D+/g, '');
}

/** A currency's symbol, exponent and grouping; the institute's when none (or an unknown one) is given. */
export function currencyInfo(code) {
  const upper = String(code || '').toUpperCase();
  const known = CURRENCIES[upper] ? upper : instituteCurrency();
  return { code: known, ...CURRENCIES[known] };
}
