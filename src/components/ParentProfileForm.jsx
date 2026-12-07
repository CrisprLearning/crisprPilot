import React, { useEffect, useRef, useState } from 'react';
import Icon from './Icon';
import Select from './Select';
import { PARENT_COUNTRY_CODES, PARENT_RELATIONS, parentMobileProblem } from '../lib/parentsApi';
import { instituteCountryCode } from '../lib/localisation';
import { mobilePlaceholder } from '../lib/phone';
import './StudentParentLinks.css';

/**
 * The fields staff fill in to add a parent profile for a parent who has not
 * signed in to the parent portal yet: name, mobile with its country code and
 * the relation. `onSubmit` receives { name, countryCode, mobile, relation }
 * once the fields pass the same checks the API makes; `error` is what the
 * API said about the last attempt.
 */
export default function ParentProfileForm({ initial = {}, busy = false, error = '', submitLabel = 'Add parent', onSubmit, onCancel, note }) {
  const [name, setName] = useState(initial.name || '');
  const [countryCode, setCountryCode] = useState(initial.countryCode || instituteCountryCode());
  const [mobile, setMobile] = useState(initial.mobile || '');
  const [relation, setRelation] = useState(initial.relation || '');
  const [problems, setProblems] = useState({});
  const nameRef = useRef(null);
  const mobileRef = useRef(null);

  useEffect(() => { (initial.name ? mobileRef : nameRef).current?.focus(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  function submit(event) {
    event.preventDefault();
    const cleanName = name.trim().replace(/\s+/g, ' ');
    const next = {};
    if (cleanName.length < 2 || cleanName.length > 80) next.name = 'Enter the parent\'s name (2 to 80 characters).';
    const mobileProblem = parentMobileProblem(countryCode, mobile);
    if (mobileProblem) next.mobile = mobileProblem;
    setProblems(next);
    if (Object.keys(next).length) {
      (next.name ? nameRef : mobileRef).current?.focus();
      return;
    }
    onSubmit({ name: cleanName, countryCode, mobile: mobile.replace(/\D+/g, ''), relation });
  }

  return (
    <form className="sp-form" onSubmit={submit} noValidate>
      {note && <p className="sp-intro">{note}</p>}
      <label className="sp-field">
        <span>Parent's name</span>
        <input
          ref={nameRef}
          type="text"
          value={name}
          maxLength={80}
          onChange={(event) => setName(event.target.value)}
          aria-invalid={!!problems.name}
          placeholder="Full name"
        />
        {problems.name && <small className="sp-field-error" role="alert">{problems.name}</small>}
      </label>
      <div className="sp-field">
        <span id="sp-mobile-label">Mobile number</span>
        <div className="sp-mobile-row">
          <Select aria-label="Country code" value={countryCode} onChange={(event) => setCountryCode(event.target.value)} style={{ width: 170 }}>
            {PARENT_COUNTRY_CODES.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </Select>
          <input
            ref={mobileRef}
            type="tel"
            inputMode="numeric"
            value={mobile}
            maxLength={18}
            onChange={(event) => setMobile(event.target.value.replace(/[^\d\s]/g, ''))}
            aria-labelledby="sp-mobile-label"
            aria-invalid={!!problems.mobile}
            placeholder={mobilePlaceholder(countryCode)}
          />
        </div>
        {problems.mobile
          ? <small className="sp-field-error" role="alert">{problems.mobile}</small>
          : <small>The parent signs in to the parent portal with this number.</small>}
      </div>
      <div className="sp-field">
        <span>Relation to the student <em>(optional)</em></span>
        <Select aria-label="Relation" value={relation} onChange={(event) => setRelation(event.target.value)}>
          <option value="">Not specified</option>
          {PARENT_RELATIONS.map((option) => <option key={option} value={option}>{option}</option>)}
        </Select>
      </div>
      {error && <div className="sp-note sp-note-error" role="alert"><Icon className="ti ti-alert" /> {error}</div>}
      <div className="sp-form-actions">
        {onCancel && <button type="button" className="legacy-btn legacy-btn-default" onClick={onCancel} disabled={busy}>Back to search</button>}
        <button type="submit" className="legacy-btn legacy-btn-primary" disabled={busy}>
          <Icon className="ti ti-plus" /> {busy ? 'Adding…' : submitLabel}
        </button>
      </div>
    </form>
  );
}
