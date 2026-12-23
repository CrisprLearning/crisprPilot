// Run with: npm run test:web   (node --test, no extra dependencies)
import test from 'node:test';
import assert from 'node:assert/strict';
import { Receipt, ReceiptIndianRupee, ReceiptText } from 'lucide-react';
import { ICON_MAP, receiptIcon } from '../iconMap.js';
import { instituteCurrency, setLocalisation } from '../localisation.js';

test('no icon has a currency symbol of its own', () => {
  Object.entries(ICON_MAP).forEach(([name, { icon }]) => {
    const drawing = icon.displayName || '';
    assert.doesNotMatch(drawing, /Dollar|Rupee|Euro|Pound|Yen|Franc|Ruble|Lira|Cent$|^Receipt$/, `${name} is drawn as ${drawing}`);
  });
});

test('the receipt follows the institute\'s currency, INR by default', () => {
  setLocalisation(null);
  assert.equal(receiptIcon(instituteCurrency()), ReceiptIndianRupee);
  setLocalisation({ currency: 'USD' });
  assert.equal(receiptIcon(instituteCurrency()), Receipt);
  setLocalisation({ currency: 'AED' });
  assert.equal(receiptIcon(instituteCurrency()), ReceiptText);
  setLocalisation(null);
});
