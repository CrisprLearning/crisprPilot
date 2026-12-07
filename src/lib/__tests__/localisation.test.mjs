// Run with: npm run test:web   (node --test, no extra dependencies)
import test from 'node:test';
import assert from 'node:assert/strict';
import { exportMoneyNote, formatMoney, formatMoneyCompact, paiseToDecimal, rupeesInputError, rupeesToPaise } from '../money.js';
import { instituteCountryCode, instituteCurrency, instituteTimeZone, setLocalisation } from '../localisation.js';

test('without settings the API defaults are used', () => {
  setLocalisation(null);
  assert.equal(instituteCurrency(), 'INR');
  assert.equal(instituteTimeZone(), 'Asia/Kolkata');
  assert.equal(instituteCountryCode(), '91');
  assert.equal(formatMoney(12500050), '₹1,25,000.50');
});

test('an amount is formatted in its own currency, else the institute\'s', () => {
  setLocalisation({ currency: 'AED', locale: 'en-AE', timezone: 'Asia/Dubai', countryCode: '+971' });
  assert.equal(formatMoney(12500050), 'AED 125,000.50');
  assert.equal(formatMoney(250000, { currency: 'INR' }), '₹2,500.00');
  assert.equal(formatMoney(12345, { currency: 'KWD' }), 'KWD 12.345');
  assert.equal(formatMoney(2500, { currency: 'JPY' }), '¥2,500');
  assert.equal(formatMoney(-50000, { currency: 'USD' }), '-$500.00');
  assert.equal(formatMoneyCompact(150000000, { currency: 'USD' }), '$1.5 M');
  assert.equal(formatMoneyCompact(124000000, { currency: 'INR' }), '₹12.4 L');
  assert.equal(paiseToDecimal(12345, { currency: 'KWD' }), '12.345');
  assert.equal(instituteTimeZone(), 'Asia/Dubai');
  assert.equal(instituteCountryCode(), '971');
  assert.equal(exportMoneyNote(), 'Amounts are in AED (AED), with two decimals.');
  setLocalisation(null);
});

test('typed amounts follow the currency\'s decimals', () => {
  assert.equal(rupeesToPaise('12.345', { currency: 'KWD' }), 12345);
  assert.equal(rupeesToPaise('12.345', { currency: 'INR' }), null);
  assert.equal(rupeesToPaise('$1,250.50', { currency: 'USD' }), 125050);
  assert.equal(rupeesToPaise('2500', { currency: 'JPY' }), 2500);
  assert.equal(rupeesToPaise('2500.5', { currency: 'JPY' }), null);
  assert.equal(rupeesInputError('2500.5', 'Fee', { currency: 'JPY' }), 'Fee cannot have decimals.');
  assert.equal(rupeesInputError('1.2345', 'Fee', { currency: 'KWD' }), 'Fee can have at most three decimals.');
});
