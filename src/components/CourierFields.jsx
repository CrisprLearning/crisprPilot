import React from 'react';
import Select from './Select';
import Icon from './Icon';
import './CourierFields.css';
import { DELIVERY_FIELD_MAX } from '../lib/ordersApi';
import { BOOKING_WEIGHT_MAX, COURIER_OTHER, booksOnDispatch, courierByCode, courierChoices, courierOfDelivery, defaultBookingWeight, trackingRequired } from '../lib/couriers';

// The courier and tracking number of a dispatch, used by the Delivery Orders
// dialog and by the order drawer.
//
// The courier is chosen from Settings (delivery.couriers, the active ones).
// "Other" lets staff type who carried it (optional). The tracking number is
// required only when the chosen courier needs one: "Other" and couriers set
// up without tracking (hand delivery, say) do not.
//
// Delhivery, with booking switched on in Settings, needs none either: left
// empty, the dispatch books the consignment with Delhivery and the AWB it
// answers is saved as the tracking number. `moving` is false when the order
// is already dispatched and only its details are corrected: nothing is booked then.

// What the form starts with for a delivery: { code, otherName, trackingNumber, weight }.
export function courierFormOf(settings, delivery) {
  return { ...courierOfDelivery(settings, delivery), trackingNumber: delivery?.trackingNumber || '', weight: String(defaultBookingWeight(settings)) };
}

// Whether sending the form as it stands books the consignment with the courier.
export function willBook(settings, form, moving = true) {
  return moving && booksOnDispatch(settings, form.code) && !String(form.trackingNumber || '').trim();
}

// The messages for what is missing, by field ({} when the form can be sent).
export function courierFormErrors(settings, form, moving = true) {
  const errors = {};
  if (!form.code) errors.courierCode = 'Choose the courier.';
  else if (willBook(settings, form, moving)) {
    const grams = String(form.weight ?? '').trim();
    if (!/^\d+$/.test(grams) || Number(grams) < 1 || Number(grams) > BOOKING_WEIGHT_MAX) {
      errors.weightGrams = `Enter the packed weight in grams, from 1 to ${BOOKING_WEIGHT_MAX}.`;
    }
  } else if (trackingRequired(settings, form.code) && !form.trackingNumber.trim()) {
    errors.trackingNumber = `Enter the tracking number: ${courierByCode(settings, form.code)?.name || 'this courier'} gives one for every consignment.`;
  }
  return errors;
}

// The errors left once `field` is edited: that field's own message goes, and
// a new courier also drops the tracking-number and weight messages, which
// depended on the courier chosen before (they come back on submit if they
// still apply).
export function errorsAfterCourierEdit(current, field) {
  const key = field === 'code' ? 'courierCode' : field === 'weight' ? 'weightGrams' : field;
  const next = { ...current, [key]: '', courier: '', form: '' };
  if (field === 'code') {
    next.trackingNumber = '';
    next.weightGrams = '';
  }
  return next;
}

export default function CourierFields({ settings, form, storedCode, onChange, errors = {}, disabled, onEnter, moving = true }) {
  const choices = courierChoices(settings, storedCode);
  const canBook = moving && booksOnDispatch(settings, form.code);
  const booking = willBook(settings, form, moving);
  const needsTracking = Boolean(form.code) && trackingRequired(settings, form.code) && !canBook;
  const enter = (event) => { if (event.key === 'Enter' && onEnter) onEnter(event); };
  const courierError = errors.courierCode || errors.courier;
  const courierName = courierByCode(settings, form.code)?.name || 'the courier';

  return (
    <>
      {/* A <div>, not a <label>: the dropdown's trigger is a button of its own. */}
      <div className={`courier-field ${courierError ? 'has-error' : ''}`}>
        <span>Courier <span className="req">*</span></span>
        <Select value={form.code} disabled={disabled} aria-label="Courier" style={{ width: '100%' }} onChange={(event) => onChange('code', event.target.value)}>
          <option value="">Choose a courier</option>
          {choices.map((courier) => (
            <option key={courier.code} value={courier.code}>{courier.name}{courier.active ? '' : ' (no longer offered)'}</option>
          ))}
        </Select>
        {courierError ? <span className="co-field-error">{courierError}</span> : null}
      </div>
      {form.code === COURIER_OTHER ? (
        <label>Who is carrying it <span className="courier-optional">(optional)</span>
          <input type="text" maxLength={DELIVERY_FIELD_MAX} value={form.otherName} disabled={disabled} onChange={(event) => onChange('otherName', event.target.value)} onKeyDown={enter} placeholder="A courier that is not on the list, or a person" />
        </label>
      ) : null}
      {canBook ? (
        <p className="courier-booking" role="note">
          <Icon className="ti ti-bolt" />
          <span>{booking
            ? `This dispatch books the consignment with ${courierName}. The AWB it gives is saved as the tracking number.`
            : `Nothing is booked with ${courierName}: the tracking number below is kept as it is. Clear it to book from here.`}</span>
        </p>
      ) : null}
      {booking ? (
        <label className={errors.weightGrams ? 'has-error' : ''}>
          Packed weight, in grams <span className="req">*</span>
          <input type="text" inputMode="numeric" maxLength={5} value={form.weight ?? ''} disabled={disabled} onChange={(event) => onChange('weight', event.target.value.replace(/\D/g, ''))} onKeyDown={enter} placeholder="500" />
          {errors.weightGrams ? <span className="co-field-error">{errors.weightGrams}</span> : null}
        </label>
      ) : null}
      <label className={errors.trackingNumber ? 'has-error' : ''}>
        {canBook ? 'Already booked? Tracking number' : 'Tracking number'} {form.code ? (needsTracking ? <span className="req">*</span> : <span className="courier-optional">(optional)</span>) : null}
        <input type="text" maxLength={DELIVERY_FIELD_MAX} value={form.trackingNumber} disabled={disabled} onChange={(event) => onChange('trackingNumber', event.target.value)} onKeyDown={enter} placeholder={canBook ? `Only when it was booked on ${courierName}'s own panel` : (needsTracking || !form.code ? 'AWB / consignment number' : 'Leave empty when there is none')} />
        {errors.trackingNumber ? <span className="co-field-error">{errors.trackingNumber}</span> : null}
      </label>
    </>
  );
}
