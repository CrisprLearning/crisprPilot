// Run with: npm run test:web   (node --test, no extra dependencies)
import test from 'node:test';
import assert from 'node:assert/strict';
import { moneyBasisPoints, moneyShare } from '../money.js';
import {
  chargeAmount, chargeInputError, chargeInputToStored, chargeMode, chargeStoredToInput, chargeValueText,
  percentInputToStored, priceBreakdown, storedToPercentInput,
} from '../catalogCharges.js';

test('moneyShare rounds half up to the paisa in whole numbers, like the API Money::share', () => {
  assert.equal(moneyShare(39999, 525, 10000), 2100);     // 2099.9475
  assert.equal(moneyShare(10001, 5, 10000), 5);          // 5.0005
  assert.equal(moneyShare(1, 5000, 10000), 1);           // exactly half a paisa rounds up
  assert.equal(moneyShare(1, 4999, 10000), 0);
  assert.equal(moneyShare(3, 5000, 10000), 2);           // 1.5
  assert.equal(moneyShare(-3, 5000, 10000), -2);         // half away from zero
  assert.equal(moneyShare(66666, 1800, 10000), 12000);   // 11999.88
  assert.equal(moneyShare(100000, 1800, 10000), 18000);
  assert.equal(moneyShare(0, 1800, 10000), 0);
  assert.equal(moneyShare(100000, 0, 10000), 0);
  // Larger than a double can multiply exactly: still exact.
  assert.equal(moneyShare(900000000000, 9999, 10000), 899910000000);
  assert.equal(moneyShare(100, 1, 0), null);
  assert.equal(moneyShare(100, -1, 100), null);
  assert.equal(moneyShare('abc', 1, 100), null);
  assert.equal(moneyBasisPoints(250000, 1800), 45000);
});

test('a typed percentage becomes hundredths of a percent and back', () => {
  assert.equal(percentInputToStored('5'), 500);
  assert.equal(percentInputToStored('5.25'), 525);
  assert.equal(percentInputToStored('18%'), 1800);
  assert.equal(percentInputToStored('.5'), 50);
  assert.equal(percentInputToStored('0.07'), 7);
  assert.equal(percentInputToStored('2.5'), 250);
  assert.equal(percentInputToStored('5.255'), null);   // refused, never rounded
  assert.equal(percentInputToStored('-5'), null);
  assert.equal(percentInputToStored(''), null);
  assert.equal(percentInputToStored('abc'), null);
  assert.equal(storedToPercentInput(525), '5.25');
  assert.equal(storedToPercentInput(1800), '18');
  assert.equal(storedToPercentInput(250), '2.5');
  assert.equal(storedToPercentInput(7), '0.07');
  assert.equal(storedToPercentInput(0), '0');
  assert.equal(storedToPercentInput('x'), '');
});

test('a charge value is read and shown by its mode', () => {
  assert.equal(chargeMode('FIXED'), 'FLAT');
  assert.equal(chargeMode('percentage'), 'PERCENTAGE');
  assert.equal(chargeInputToStored('PERCENTAGE', '5.25'), 525);
  assert.equal(chargeInputToStored('FLAT', '49.50'), 4950);
  assert.equal(chargeInputToStored('FLAT', '49.505'), null);
  assert.equal(chargeStoredToInput('PERCENTAGE', 525), '5.25');
  assert.equal(chargeStoredToInput('FLAT', 4950), '49.50');
  assert.equal(chargeValueText('PERCENTAGE', 1800), '18%');
  assert.equal(chargeValueText('FLAT', 5000), '₹50.00');
  assert.equal(chargeInputError('PERCENTAGE', '5.25', 'GST'), '');
  assert.equal(chargeInputError('PERCENTAGE', '', 'GST'), 'GST is required.');
  assert.equal(chargeInputError('PERCENTAGE', '5.255', 'GST'), 'GST must be a percentage with at most two decimals, like 5 or 5.25.');
  assert.equal(chargeInputError('PERCENTAGE', '100.01', 'GST'), 'GST cannot be more than 100%.');
  assert.equal(chargeInputError('FLAT', 'x', 'Packing'), 'Packing must be an amount, like 1250.50.');
  assert.equal(chargeInputError('FLAT', '49.505', 'Packing'), 'Packing can have at most two decimals.');
  // A flat charge of another currency is read with its decimals.
  assert.equal(chargeInputToStored('FLAT', '1.5', { currency: 'KWD' }), 1500);
  assert.equal(chargeInputToStored('FLAT', '1.5', { currency: 'JPY' }), null);
  assert.equal(chargeValueText('FLAT', 5000, { currency: 'USD' }), '$50.00');
  assert.equal(chargeInputError('FLAT', '1000000.01', 'Packing'), 'Packing cannot be more than ₹10,00,000.00.');
});

test('the price breakdown adds each charge on top of the selling price, to the paisa', () => {
  const charges = [
    { type: 'TAX', mode: 'PERCENTAGE', code: 'GST', label: 'Total GST', value: 525 },
    { type: 'EXTRA', mode: 'FLAT', code: 'PACKING', label: 'Packing', value: 4000 },
    { type: 'EXTRA', mode: 'PERCENTAGE', code: 'PLATFORM', label: 'Platform Fee', value: 1 },
  ];
  assert.equal(chargeAmount(charges[0], 39999), 2100);
  assert.equal(chargeAmount(charges[1], 39999), 4000);
  assert.equal(chargeAmount(charges[2], 39999), 4);     // 3.9999
  const breakdown = priceBreakdown(39999, charges);
  assert.deepEqual(breakdown.charges.map((line) => line.amount), [2100, 4000, 4]);
  assert.deepEqual([breakdown.taxes, breakdown.extras, breakdown.total], [2100, 4004, 46103]);
  assert.deepEqual(priceBreakdown(250000, []), { sellingPrice: 250000, charges: [], taxes: 0, extras: 0, total: 250000 });
  assert.equal(priceBreakdown(0, charges).total, 4000); // a price of 0: only the flat charge
  assert.equal(priceBreakdown(null, charges), null);
  assert.equal(priceBreakdown(39999, [{ type: 'TAX', mode: 'PERCENTAGE', code: 'GST', value: 2.5 }]), null);
  assert.equal(priceBreakdown('abc', []), null);
  assert.equal(priceBreakdown(39999, [{ type: 'TAX', mode: 'FLAT', code: 'X', value: null }]), null);
});
