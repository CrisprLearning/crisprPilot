// Run with: npm run test:web   (node --test, no extra dependencies)
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assetToDraft, depreciatedValue, draftToPayload, draftValues, epochToIso, isoToEpoch, newDraft, paiseToRupees, rupeesToPaise, validateDraft,
} from '../assetModel.js';

const YEAR = 31557600;

function filled(overrides = {}) {
  return {
    ...newDraft(new Date(2026, 10, 27)),
    name: ' HP Laptop ', type: '1', brand: 'HP', serialNumber: 'SN-1', locationId: '4', purchasedDate: '2026-01-10', putToUseDate: '2026-01-12',
    valueExclGst: '50,000', gstAmount: '9000', yearlyDepreciationPercentage: '10', vendorName: 'Croma', vendorGstin: '32abcde1234f1z5', paymentMode: 'upi',
    ...overrides,
  };
}

test('rupees and paise convert both ways', () => {
  assert.equal(rupeesToPaise('1,234.50'), 123450);
  assert.equal(rupeesToPaise('₹ 10'), 1000);
  assert.equal(rupeesToPaise(''), null);
  assert.equal(rupeesToPaise('abc'), null);
  assert.equal(paiseToRupees(123450), '1234.50');
  assert.equal(paiseToRupees(500000), '5000.00');
  assert.equal(paiseToRupees(null), '');
});

test('dates round-trip through epoch seconds at midnight on the institute\'s calendar', () => {
  assert.equal(epochToIso(isoToEpoch('2026-11-27')), '2026-11-27');
  // The institute's zone (the default, Asia/Kolkata, until settings say otherwise), not the browser's.
  assert.equal(isoToEpoch('2026-11-27'), Date.UTC(2026, 10, 26, 18, 30) / 1000);
  assert.equal(epochToIso(Date.UTC(2026, 10, 26, 19, 0) / 1000), '2026-11-27');
  assert.equal(isoToEpoch('27/11/2026'), null);
  assert.equal(epochToIso(0), '');
});

test('depreciation is straight-line from the put-to-use date and stops at zero', () => {
  const start = 1_700_000_000;
  assert.equal(depreciatedValue({ original: 100000, percent: 10, putToUse: start, now: start + YEAR }), 90000);
  assert.equal(depreciatedValue({ original: 100000, percent: 10, putToUse: start, now: start + YEAR * 2.5 }), 75000);
  assert.equal(depreciatedValue({ original: 100000, percent: 50, putToUse: start, now: start + YEAR * 3 }), 0);
  assert.equal(depreciatedValue({ original: 100000, percent: 0, putToUse: start, now: start + YEAR }), 100000);
  assert.equal(depreciatedValue({ original: 100000, percent: 10, putToUse: start, now: start - 100 }), 100000);
});

test('the total is excl. GST plus GST, and a typed current value wins over the suggestion', () => {
  const now = isoToEpoch('2026-01-12') + YEAR;
  const v = draftValues(filled(), now);
  assert.equal(v.total, 5900000);
  assert.equal(v.suggested, 5310000);
  assert.equal(v.current, 5310000);
  assert.equal(draftValues(filled({ manualCurrent: true, currentValue: '40000' }), now).current, 4000000);
});

test('the form requires the mandatory fields and checks dates and GSTIN', () => {
  const empty = validateDraft({ ...newDraft(), purchasedDate: '', putToUseDate: '' });
  assert.deepEqual(Object.keys(empty).sort(), ['gstAmount', 'locationId', 'name', 'paymentMode', 'purchasedDate', 'putToUseDate', 'type', 'valueExclGst', 'vendorName']);
  assert.deepEqual(validateDraft(filled()), {});
  assert.deepEqual(validateDraft(filled({ gstAmount: '0', vendorGstin: '', brand: '', yearlyDepreciationPercentage: '' })), {});
  assert.equal(validateDraft(filled({ putToUseDate: '2026-01-09' })).putToUseDate, 'Date put to use cannot be before the invoice date.');
  assert.ok(validateDraft(filled({ vendorGstin: '1234' })).vendorGstin);
  assert.ok(validateDraft(filled({ yearlyDepreciationPercentage: '120' })).yearlyDepreciationPercentage);
  assert.ok(validateDraft(filled({ manualCurrent: true, currentValue: '' })).currentValue);
});

test('the payload is in paise and epoch seconds, with blanks as null', () => {
  const p = draftToPayload(filled({ brand: ' ', yearlyDepreciationPercentage: '' }));
  assert.equal(p.name, 'HP Laptop');
  assert.equal(p.type, 1);
  assert.equal(p.brand, null);
  assert.equal(p.locationId, 4);
  assert.equal(p.valueExclGst, 5000000);
  assert.equal(p.gstAmount, 900000);
  assert.equal(p.yearlyDepreciationPercentage, null);
  assert.equal(p.currentValueOverride, null);
  assert.equal(p.vendorGstin, '32ABCDE1234F1Z5');
  assert.equal(p.purchasedDate, isoToEpoch('2026-01-10'));
  assert.equal('id' in p, false);
});

test('an asset from the API fills the edit form, including one saved before the invoice split', () => {
  const d = assetToDraft({ id: 7, name: 'Old desk', type: 2, locationId: 3, locationName: 'Calicut', purchasedDate: isoToEpoch('2024-04-01'), putToUseDate: null,
    valueExclGst: null, gstAmount: null, totalInvoiceAmount: 1500000, yearlyDepreciationPercentage: 10, currentValueIsManual: true, currentValue: 1000000, status: 0 });
  assert.equal(d.valueExclGst, '15000.00');
  assert.equal(d.gstAmount, '0.00');
  assert.equal(d.putToUseDate, '');
  assert.equal(d.manualCurrent, true);
  assert.equal(d.currentValue, '10000.00');
  assert.equal(d.locationLabel, 'Calicut');
  assert.equal(d.status, 0);
  assert.equal(draftToPayload(d).id, 7);
});

test('a manual current value may equal the total invoice amount but not exceed it', () => {
  const draft = (currentValue) => filled({ valueExclGst: '10000', gstAmount: '1800', manualCurrent: true, currentValue });
  assert.equal(validateDraft(draft('11800')).currentValue, undefined);
  assert.equal(validateDraft(draft('5000')).currentValue, undefined);
  assert.equal(validateDraft(draft('11800.01')).currentValue, 'The current value cannot be more than the total invoice amount (₹11,800.00).');
  assert.ok(validateDraft(draft('99999')).currentValue);
});
