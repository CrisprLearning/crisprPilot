import React, { forwardRef } from 'react';
import Select from './Select';
import { renderCountry } from './CountryFlag';
import { codeDigits, countryOptions, mobilePlaceholder } from '../lib/phone';
import { instituteCountryCode } from '../lib/localisation';
import './PhoneField.css';

/**
 * A phone number as its two parts: a country code picker and the national
 * number, drawn as one field: flag, code, number (crispr-api docs/API_RESPONSES.md "Phone numbers"). Controlled:
 *
 *   <PhoneField countryCode={code} number={mobile}
 *     onChange={({ countryCode, number }) => …} invalid={!!error} />
 *
 * `countryCode` is digits ("91"); empty means the institute's. The number
 * keeps only digits and spaces as typed; send it with phonePayload().
 * Validate with mobileProblem() for a mobile, or leave it to the API for a
 * landline. The look is the same on every form, so do not style it per page;
 * `data-testid` goes on the wrapper.
 */
const PhoneField = forwardRef(function PhoneField(
  { countryCode, number, onChange, invalid = false, disabled = false, placeholder, id, name, ariaLabel = 'Phone number', ariaLabelledBy, required = false, className = '', 'data-testid': testId },
  ref,
) {
  const code = codeDigits(countryCode) || instituteCountryCode();
  return (
    <div className={`phone-field${invalid ? ' is-invalid' : ''}${disabled ? ' is-disabled' : ''} ${className}`.trim()} data-testid={testId}>
      <Select
        aria-label={`Country code +${code}`}
        value={code}
        disabled={disabled}
        onChange={(event) => onChange?.({ countryCode: event.target.value, number })}
        className="phone-field-code"
        renderOption={renderCountry}
      >
        {countryOptions(code).map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </Select>
      <input
        ref={ref}
        id={id}
        name={name}
        className="phone-field-number"
        type="tel"
        inputMode="numeric"
        autoComplete="tel-national"
        value={number ?? ''}
        maxLength={18}
        disabled={disabled}
        required={required}
        onChange={(event) => onChange?.({ countryCode: code, number: event.target.value.replace(/[^\d\s]/g, '') })}
        aria-label={ariaLabelledBy ? undefined : ariaLabel}
        aria-labelledby={ariaLabelledBy}
        aria-invalid={invalid || undefined}
        placeholder={placeholder ?? mobilePlaceholder(code)}
      />
    </div>
  );
});

export default PhoneField;
