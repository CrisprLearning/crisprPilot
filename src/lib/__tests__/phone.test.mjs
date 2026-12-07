// Run with: npm run test:web   (node --test, no extra dependencies)
import test from 'node:test';
import assert from 'node:assert/strict';
import { codeKey, formatPhone, mobileProblem, phoneOf, phonePayload, whatsappDigits } from '../phone.js';
import { setLocalisation } from '../localisation.js';

test('the code key sits beside the number key', () => {
  assert.equal(codeKey('mobile'), 'countryCode');
  assert.equal(codeKey('phone'), 'countryCode');
  assert.equal(codeKey('referrerMobile'), 'referrerMobileCountryCode');
  assert.equal(codeKey('customer.mobile'), 'customer.countryCode');
});

test('a row\'s number is read with its own code, else the institute\'s', () => {
  setLocalisation({ countryCode: '+971' });
  assert.equal(formatPhone({ countryCode: '+91', mobile: '9876543210' }), '+91 9876543210');
  assert.equal(formatPhone({ mobile: '501234567' }), '+971 501234567');
  assert.equal(formatPhone({ referrerMobileCountryCode: '+44', referrerMobile: '7700900123' }, 'referrerMobile'), '+44 7700900123');
  assert.equal(formatPhone({ mobile: '919876543210', countryCode: '+91', nationalNumber: '9876543210' }), '+91 9876543210');
  assert.equal(formatPhone({ mobile: null }, 'mobile', '—'), '—');
  assert.deepEqual(phoneOf({ customer: { countryCode: '+91', mobile: '98765 43210' } }, 'customer.mobile'), { countryCode: '91', number: '9876543210' });
  assert.equal(whatsappDigits({ countryCode: '+91', mobile: '9876543210' }), '919876543210');
  setLocalisation(null);
});

test('a typed number is checked by its country and sent as two parts', () => {
  assert.equal(mobileProblem('91', '98765 43210'), '');
  assert.equal(mobileProblem('91', '12345'), 'Enter a valid 10 digit Indian mobile number.');
  assert.equal(mobileProblem('971', '501234567'), '');
  assert.equal(mobileProblem('44', '7700900123'), '');
  assert.deepEqual(phonePayload('91', '98765 43210'), { countryCode: '+91', mobile: '9876543210' });
  assert.deepEqual(phonePayload('44', '7700900123', 'referrerMobile'), { referrerMobileCountryCode: '+44', referrerMobile: '7700900123' });
  assert.deepEqual(phonePayload('91', '', 'phone'), { countryCode: null, phone: null });
});

test('a list of keys reads the first that holds a number', () => {
  const row = { communicationMobile: '', registeredMobileCountryCode: '+971', registeredMobile: '501234567' };
  assert.equal(formatPhone(row, ['communicationMobile', 'registeredMobile']), '+971 501234567');
  assert.equal(formatPhone({}, ['communicationMobile', 'registeredMobile'], '—'), '—');
});
