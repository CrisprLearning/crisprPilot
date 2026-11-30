// Run with: npm run test:web   (node --test, no extra dependencies)
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatMoney, formatMoneyCompact, paiseToDecimal, paiseToRupeesInput, paiseToRupeesNumber, rupeesInputError, rupeesToPaise,
} from '../money.js';

test('money is shown with the rupee sign, Indian grouping and always two decimals', () => {
  assert.equal(formatMoney(250000), '₹2,500.00');
  assert.equal(formatMoney(250050), '₹2,500.50');
  assert.equal(formatMoney(12500050), '₹1,25,000.50');
  assert.equal(formatMoney(1000000000), '₹1,00,00,000.00');
  assert.equal(formatMoney(39950), '₹399.50');
  assert.equal(formatMoney(12050), '₹120.50');
  assert.equal(formatMoney(5), '₹0.05');
  assert.equal(formatMoney(0), '₹0.00');
  assert.equal(formatMoney(-50000), '-₹500.00');
  assert.equal(formatMoney('250000'), '₹2,500.00');
  assert.equal(formatMoney(null), '—');
  assert.equal(formatMoney(undefined), '—');
  assert.equal(formatMoney(''), '—');
  assert.equal(formatMoney('abc'), '—');
  assert.equal(formatMoney(250000, { symbol: '' }), '2,500.00');
  assert.equal(formatMoney(null, { empty: '' }), '');
});

test('a typed rupee amount becomes paise, and more than two decimals is refused', () => {
  assert.equal(rupeesToPaise('1,250.50'), 125050);
  assert.equal(rupeesToPaise('2500'), 250000);
  assert.equal(rupeesToPaise('₹ 10'), 1000);
  assert.equal(rupeesToPaise('399.5'), 39950);
  assert.equal(rupeesToPaise('.5'), 50);
  assert.equal(rupeesToPaise('5.'), 500);
  assert.equal(rupeesToPaise(0), 0);
  assert.equal(rupeesToPaise(1250.5), 125050);
  // No float arithmetic: these go wrong when multiplied by 100.
  assert.equal(rupeesToPaise('19.99'), 1999);
  assert.equal(rupeesToPaise('1.15'), 115);
  assert.equal(rupeesToPaise('0.07'), 7);
  assert.equal(rupeesToPaise('12.345'), null);
  assert.equal(rupeesToPaise('1e3'), null);
  assert.equal(rupeesToPaise(''), null);
  assert.equal(rupeesToPaise('.'), null);
  assert.equal(rupeesToPaise(null), null);
  assert.equal(rupeesToPaise('abc'), null);
  assert.equal(rupeesToPaise('-5'), null);
  assert.equal(rupeesToPaise('-5.25', { allowNegative: true }), -525);
  assert.equal(rupeesInputError('12.345', 'Discount'), 'Discount can have at most two decimals (paise).');
  assert.equal(rupeesInputError('', 'Discount'), 'Discount is required.');
  assert.equal(rupeesInputError('ten'), 'Amount must be an amount in rupees, like 1250.50.');
  assert.equal(rupeesInputError('1,250.50'), '');
});

test('paise pre-fill a rupee field and round-trip exactly', () => {
  assert.equal(paiseToRupeesInput(250050), '2500.50');
  assert.equal(paiseToRupeesInput(250000), '2500.00');
  assert.equal(paiseToRupeesInput(5), '0.05');
  assert.equal(paiseToRupeesInput(null), '');
  for (const paise of [0, 1, 7, 99, 100, 115, 1999, 39950, 125050, 9999999999]) {
    assert.equal(rupeesToPaise(paiseToRupeesInput(paise)), paise);
  }
});

test('exports carry a plain rupee number with two decimals', () => {
  assert.equal(paiseToDecimal(250050), '2500.50');
  assert.equal(paiseToDecimal(-12050), '-120.50');
  assert.equal(paiseToRupeesNumber(250050), 2500.5);
  assert.equal(paiseToRupeesNumber(250000), 2500);
  assert.equal(paiseToRupeesNumber(null), '');
});

test('the compact form reads in lakhs with one decimal, cut and never rounded up', () => {
  assert.equal(formatMoneyCompact(9999900), '₹99,999.00');
  assert.equal(formatMoneyCompact(10000000), '₹1.0 L');
  assert.equal(formatMoneyCompact(124000000), '₹12.4 L');
  assert.equal(formatMoneyCompact(124999999), '₹12.4 L');
  assert.equal(formatMoneyCompact(12500000000), '₹1,250.0 L');
  assert.equal(formatMoneyCompact(-124000000), '-₹12.4 L');
  assert.equal(formatMoneyCompact(null), '—');
});

test('a rate times hours is previewed with the API rule: half up to the paisa', async () => {
  const { moneyTimes } = await import('../money.js');
  assert.equal(moneyTimes(120000, '4.5'), 540000);
  assert.equal(moneyTimes(120000, 3), 360000);
  assert.equal(moneyTimes(10025, '0.33'), 3308);
  assert.equal(moneyTimes(10, '0.35'), 4);
  assert.equal(moneyTimes(120000, ''), null);
  assert.equal(moneyTimes(null, '2'), null);
});
