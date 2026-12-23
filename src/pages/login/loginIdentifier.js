// What is being typed into a "mobile number or email" field, so the field can
// show the matching icon and, for a number, the country code and the choice
// of SMS or WhatsApp.
//
//   identifierKind('')              → 'empty'
//   identifierKind('98765')         → 'mobile'   digits, spaces, ( ) - and a leading +
//   identifierKind('asha@crispr.in')→ 'email'    anything else
export function identifierKind(value) {
  const text = String(value ?? '').trim();
  if (!text) return 'empty';
  return /^\+?[\d\s()-]*\d[\d\s()-]*$/.test(text) ? 'mobile' : 'email';
}

// A number typed with its own code ("+971 50 123 4567") carries its country;
// the picker's code then does not apply.
export function hasOwnCountryCode(value) {
  return String(value ?? '').trim().startsWith('+');
}

// Countries offered for a mobile sign-in. Only India for now: the SMS route
// and the admin accounts are Indian numbers. Add a row (and its flag in
// CountryCodePicker) to offer another.
export const LOGIN_COUNTRIES = [
  { iso: 'IN', name: 'India', dialCode: '+91' },
];

export const DEFAULT_LOGIN_COUNTRY = LOGIN_COUNTRIES[0];

// Where the mobile's copy of the code can be sent (crispr-api `channel`).
export const OTP_CHANNELS = [
  { value: 'sms', label: 'SMS' },
  { value: 'whatsapp', label: 'WhatsApp' },
];
