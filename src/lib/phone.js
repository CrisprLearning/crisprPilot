// Phone numbers in the console: a country calling code and a national number,
// always two parts (crispr-api docs/API_RESPONSES.md "Phone numbers").
//
// The API sends every number as `{ countryCode: "+91", mobile: "9876543210" }`
// (`phone`, or `<field>CountryCode` beside any other field: `referrerMobile` →
// `referrerMobileCountryCode`, `customer.mobile` → `customer.countryCode`) and
// takes the same pair. A number without a code is in the institute's country
// (Settings → Localisation → countryCode), so no code is ever assumed here.
// WhatsApp ids (support threads, the bot) stay one run of digits in `mobile`,
// with `countryCode` and `nationalNumber` beside it.
//
//   COUNTRY_CODES                      the codes a picker offers: [{ value: '91', label: '+91 India' }]
//   codeKey('mobile')                  'countryCode'; codeKey('referrerMobile') → 'referrerMobileCountryCode'
//   phoneOf(row, 'mobile')             { countryCode: '91', number: '9876543210' } or null
//                                      (a list of keys: the first that holds a number)
//   formatPhone(row, 'mobile')         "+91 9876543210"  ('' when the row has no number)
//   formatPhoneParts('+91', '98…')     the same from the two parts
//   telHref(row, 'mobile')             "tel:+919876543210"
//   whatsappDigits(row, 'mobile')      "919876543210"   for a wa.me link
//   mobileProblem(code, number)        what is wrong with a typed mobile, '' when it is fine (the API's rule)
//   phonePayload(code, number, 'mobile')  { countryCode: '+91', mobile: '9876543210' } to send
//   searchPhone(term)                  a search term as typed ("+971 50…" is fine: the API reads it)

import { instituteCountryCode } from './localisation.js';

/** The codes offered by a country picker; the API takes any calling code. */
export const COUNTRY_CODES = [
  { value: '91', label: '+91 India' },
  { value: '971', label: '+971 UAE' },
  { value: '966', label: '+966 Saudi Arabia' },
  { value: '974', label: '+974 Qatar' },
  { value: '965', label: '+965 Kuwait' },
  { value: '968', label: '+968 Oman' },
  { value: '973', label: '+973 Bahrain' },
  { value: '65', label: '+65 Singapore' },
  { value: '60', label: '+60 Malaysia' },
  { value: '44', label: '+44 United Kingdom' },
  { value: '1', label: '+1 USA / Canada' },
  { value: '61', label: '+61 Australia' },
  { value: '64', label: '+64 New Zealand' },
  { value: '353', label: '+353 Ireland' },
  { value: '49', label: '+49 Germany' },
  { value: '33', label: '+33 France' },
  { value: '39', label: '+39 Italy' },
  { value: '31', label: '+31 Netherlands' },
  { value: '41', label: '+41 Switzerland' },
  { value: '27', label: '+27 South Africa' },
  { value: '94', label: '+94 Sri Lanka' },
  { value: '960', label: '+960 Maldives' },
  { value: '977', label: '+977 Nepal' },
  { value: '880', label: '+880 Bangladesh' },
];

/** The picker's options, with `code` (e.g. a stored one, or the institute's) added when the list lacks it. */
export function countryOptions(code = instituteCountryCode()) {
  const digits = codeDigits(code);
  if (!digits || COUNTRY_CODES.some((option) => option.value === digits)) return COUNTRY_CODES;
  return [{ value: digits, label: `+${digits}` }, ...COUNTRY_CODES];
}

/** "+91", "91", " 91 " → "91"; '' for none. */
export function codeDigits(code) {
  return String(code ?? '').replace(/\D+/g, '');
}

function digits(value) {
  return String(value ?? '').replace(/\D+/g, '');
}

/** The key a number's code travels under, beside the number's key (keeps any "a.b." prefix). */
export function codeKey(key = 'mobile') {
  const dot = key.lastIndexOf('.');
  const prefix = dot >= 0 ? key.slice(0, dot + 1) : '';
  const base = dot >= 0 ? key.slice(dot + 1) : key;
  return prefix + (base === 'mobile' || base === 'phone' ? 'countryCode' : `${base}CountryCode`);
}

function read(row, path) {
  return path.split('.').reduce((value, part) => (value == null ? undefined : value[part]), row);
}

/**
 * A row's number under `key` and its code beside it, as digits:
 * { countryCode: '91', number: '9876543210' }; null when there is no number.
 * A row without a code (an old answer) is in the institute's country. For a
 * WhatsApp id, the national number is read from `nationalNumber`.
 */
export function phoneOf(row, key = 'mobile') {
  if (!row) return null;
  if (Array.isArray(key)) {
    // The first key that holds a number: phoneOf(row, ['communicationMobile', 'registeredMobile']).
    for (const one of key) {
      const found = phoneOf(row, one);
      if (found) return found;
    }
    return null;
  }
  const national = key === 'mobile' && row.nationalNumber ? row.nationalNumber : read(row, key);
  const number = digits(national);
  if (!number) return null;
  return { countryCode: codeDigits(read(row, codeKey(key))) || instituteCountryCode(), number };
}

/** "+91 9876543210" from the two parts; '' when there is no number. */
export function formatPhoneParts(countryCode, number) {
  const national = digits(number);
  if (!national) return '';
  return `+${codeDigits(countryCode) || instituteCountryCode()} ${national}`;
}

/** A row's number as people read it, "+91 9876543210"; `empty` when it has none. */
export function formatPhone(row, key = 'mobile', empty = '') {
  const phone = phoneOf(row, key);
  return phone ? `+${phone.countryCode} ${phone.number}` : empty;
}

/** "tel:+919876543210"; '' when there is no number. */
export function telHref(row, key = 'mobile') {
  const phone = phoneOf(row, key);
  return phone ? `tel:+${phone.countryCode}${phone.number}` : '';
}

/** Code and number in one run of digits, "919876543210", for a wa.me link; '' when there is none. */
export function whatsappDigits(row, key = 'mobile') {
  const phone = phoneOf(row, key);
  return phone ? `${phone.countryCode}${phone.number}` : '';
}

// The API's rule (App\Support\CountryCodes::mobileError): an Indian mobile is
// 10 digits starting 6 to 9, the Gulf countries have fixed lengths, any other
// is 6 digits up to what E.164 allows after the country code (15 with it).
const NATIONAL_DIGITS = { 971: 9, 966: 9, 973: 8, 965: 8, 968: 8, 974: 8 };

/** What is wrong with a typed mobile number of the country, in words; '' when it is fine. */
export function mobileProblem(countryCode, mobile) {
  const code = codeDigits(countryCode) || instituteCountryCode();
  const number = digits(mobile);
  if (!number) return 'Enter the mobile number.';
  if (code === '91') {
    return /^[6-9]\d{9}$/.test(number) ? '' : 'Enter a valid 10 digit Indian mobile number.';
  }
  if (NATIONAL_DIGITS[code]) {
    return number.length === NATIONAL_DIGITS[code] ? '' : `Enter a valid ${NATIONAL_DIGITS[code]} digit mobile number for +${code}.`;
  }
  const most = 15 - code.length;
  return number.length >= 6 && number.length <= most ? '' : `Enter a valid mobile number for +${code} (6 to ${most} digits, without the country code).`;
}

/** The hint a number field shows for the chosen country. */
export function mobilePlaceholder(countryCode) {
  const code = codeDigits(countryCode) || instituteCountryCode();
  if (code === '91') return '10 digit mobile number';
  if (NATIONAL_DIGITS[code]) return `${NATIONAL_DIGITS[code]} digit mobile number`;
  return 'Mobile number without the country code';
}

/**
 * The pair a request sends: { countryCode: '+91', mobile: '9876543210' } for
 * key 'mobile', { referrerMobileCountryCode, referrerMobile } for another.
 * Empty number → both null (to clear an optional number).
 */
export function phonePayload(countryCode, number, key = 'mobile') {
  const national = digits(number);
  const base = key.slice(key.lastIndexOf('.') + 1);
  const codeName = codeKey(base);
  return national
    ? { [codeName]: `+${codeDigits(countryCode) || instituteCountryCode()}`, [base]: national }
    : { [codeName]: null, [base]: null };
}

/** A search box's text as the API's phone searches take it: as typed, trimmed ("+971 50 123", "98765"). */
export function searchPhone(term) {
  return String(term ?? '').trim();
}
