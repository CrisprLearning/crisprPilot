import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  LOCATION_TYPES,
  VENUE_TYPES,
  listLocations,
  addLocation,
  updateLocation,
  enablePublicAccess,
  disablePublicAccess,
  openLocation,
  closeLocation,
  listVenues,
  addVenue,
  updateVenue,
  enableVenue,
  disableVenue,
  validateLocation,
  normalizeContactMobile,
  validateVenue,
  extractApiError,
} from '../lib/locationsApi';
import Icon from '../components/Icon';
import { tilesLoading } from '../components/SummaryTile';
import SearchBar from '../components/SearchBar';
import Select from '../components/Select';
import MultiSelectDropdown from '../components/MultiSelectDropdown';
import { confirmDialog } from '../components/DialogHost';
import { batchesApi } from '../lib/batchesApi';
import PhoneField from '../components/PhoneField';
import { codeDigits, formatPhone, mobilePlaceholder, phonePayload, telHref } from '../lib/phone';
import { instituteCountryCode, instituteLocale } from '../lib/localisation';
import './LocationsPage.css';
import { useToast } from '../lib/toast';
import { STATION_TYPES, CREDIT_CAP_MAX, NAME_MAX as STATION_NAME_MAX, listStations, saveStation, setStationActive, stationTypeLabel } from '../lib/walletApi';
import { currencySymbol, formatMoney, paiseToRupeesInput, rupeesInputError, rupeesToPaise } from '../lib/money';
import { usePermission } from '../lib/userStore';
import useSubmitOnce from '../lib/useSubmitOnce';
import StationMenuEditor from '../components/StationMenuEditor';

const PAGE_SIZE = 100; // the API's cap per page

const LOCATION_ICONS = { 1: 'ti-video-camera', 2: 'ti-building' };
const VENUE_ICONS = { 1: 'ti-blackboard', 2: 'ti-video-camera', 3: 'ti-desktop', 4: 'ti-users' };
const AMENITIES = [
  { key: 'AC', label: 'Air conditioned', note: 'The room has air conditioning.' },
  { key: 'Studio', label: 'Studio set-up', note: 'Equipped to record or broadcast classes.' },
  { key: 'Premium', label: 'Premium', note: 'A premium room, shown with a Premium tag.' },
];
const STATUS_FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'open', label: 'Open' },
  { key: 'closed', label: 'Closed' },
];
const DEVICE_ID_PATTERN = /^[A-Za-z0-9._-]+$/;
const LAT_LNG_PAIR = /^\s*(-?\d{1,3}(?:\.\d+)?)\s*[,\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/;

const EMPTY_LOC_FORM = {
  name: '', type: 2, address: '', latitude: '', longitude: '', contact: '', contactCountryCode: '', isPublicAccessible: true,
  centerName: '', deviceId: '', batchIds: [], batchIdsTouched: false,
};

const EMPTY_VENUE_FORM = {
  locationId: null, type: 1, name: '', capacity: '',
  amenities: { AC: false, Studio: false, Premium: false },
};

function locationTypeLabel(type) {
  return LOCATION_TYPES.find((t) => t.value === type)?.label || '—';
}

function venueTypeLabel(type) {
  return VENUE_TYPES.find((t) => t.value === type)?.label || '—';
}

// The batches whose attendance is captured at a location, as [{ id, name }].
function locationBatches(loc) {
  return Array.isArray(loc?.batches) ? loc.batches : [];
}

// 0,0 is what a location saved without a map pin carries.
function hasCoordinates(loc) {
  const lat = Number(loc?.latitude);
  const lng = Number(loc?.longitude);
  return Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0);
}

function mapsUrl(loc) {
  if (hasCoordinates(loc)) return `https://www.google.com/maps?q=${loc.latitude},${loc.longitude}`;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${loc.name}, ${loc.address}`)}`;
}

function plural(n, one, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

// Every page of a paginated list endpoint, as one array.
async function fetchAll(fn, params = {}) {
  const rows = [];
  for (let page = 1; page <= 50; page += 1) {
    const resp = await fn({ ...params, page, size: PAGE_SIZE });
    rows.push(...(resp?.data || []));
    const last = resp?.pagination?.lastPage || 1;
    if (page >= last) break;
  }
  return rows;
}

function KebabMenu({ children, label = 'More actions' }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    function onDown(event) {
      if (ref.current && !ref.current.contains(event.target)) setOpen(false);
    }
    function onKey(event) { if (event.key === 'Escape') setOpen(false); }
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div className="kebab-menu-container" ref={ref}>
      <button
        type="button"
        className="kebab-button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={(event) => { event.stopPropagation(); setOpen((v) => !v); }}
      >
        <Icon className="ti ti-more-alt" />
      </button>
      {open && (
        <div className="kebab-dropdown active" role="menu">
          {children({ close: () => setOpen(false) })}
        </div>
      )}
    </div>
  );
}

function Switch({ on, onChange, label, disabled }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={!!on}
      aria-label={label}
      disabled={disabled}
      className={`loc-switch ${on ? 'on' : ''}`}
      onClick={() => onChange(!on)}
    />
  );
}

// A side drawer on the shared modal chrome (styles/drawer.css). Escape and a
// click on the scrim close it unless a save is in flight.
function Drawer({ icon, title, onClose, busy, onSubmit, footer, children }) {
  const close = useCallback(() => { if (!busy) onClose(); }, [busy, onClose]);

  useEffect(() => {
    function onKey(event) { if (event.key === 'Escape') close(); }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [close]);

  return (
    <div
      className="legacy-modal-backdrop is-drawer active"
      role="presentation"
      onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}
    >
      <div className="legacy-modal-dialog" role="dialog" aria-modal="true" aria-label={title}>
        <div className="legacy-modal-header">
          <h3><Icon className={`ti ${icon}`} /> {title}</h3>
          <button type="button" className="legacy-modal-close" onClick={close} disabled={busy} aria-label="Close">
            <Icon className="ti ti-close" />
          </button>
        </div>
        <form className="form-modal" noValidate onSubmit={(e) => { e.preventDefault(); onSubmit(); }}>
          <div className="legacy-modal-body">{children}</div>
          <div className="legacy-modal-footer">
            <button type="button" className="legacy-btn legacy-btn-default" onClick={close} disabled={busy}>Cancel</button>
            {footer}
          </div>
        </form>
      </div>
    </div>
  );
}

function TextField({ label, required, error, hint, full, always, children }) {
  return (
    <label className={`field-cell${full ? ' full-span' : ''}`}>
      <div className={`float-field ${always ? 'float-always' : ''} ${error ? 'has-error' : ''}`}>
        {children}
        <span className="float-label">{label}{required ? <span className="req"> *</span> : null}</span>
      </div>
      {error ? <span className="field-error">{error}</span> : hint ? <span className="field-hint">{hint}</span> : null}
    </label>
  );
}

// A location's saved country code as digits; a number saved without one is in the institute's country.
function savedCode(location) {
  return codeDigits(location?.contactCountryCode) || instituteCountryCode();
}

// ── Add / Edit Location ────────────────────────────────────────────────────
function LocationDrawer({ location, allBatches, batchesLoadError, onClose, onSaved }) {
  const isEditing = Boolean(location);
  const [form, setForm] = useState(() => (location ? {
    id: location.id,
    name: location.name || '',
    type: location.type,
    address: location.address || '',
    latitude: location.latitude,
    longitude: location.longitude,
    contact: location.contact || '',
    contactCountryCode: savedCode(location),
    isPublicAccessible: location.isPublicAccessible,
    centerName: location.centerName || '',
    deviceId: location.deviceId || '',
    batchIds: locationBatches(location).map((b) => b.id),
    batchIdsTouched: false,
  } : EMPTY_LOC_FORM));
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false); // set at once, so a second submit in the same instant is dropped

  function set(field, value) {
    setForm((f) => ({ ...f, [field]: value }));
    setErrors((cur) => {
      if (!cur[field]) return cur;
      const next = { ...cur };
      delete next[field];
      return next;
    });
  }

  // "11.2588, 75.7804" copied from a map goes into both boxes at once.
  function pasteCoordinates(event) {
    const match = LAT_LNG_PAIR.exec(event.clipboardData?.getData('text') || '');
    if (!match) return;
    event.preventDefault();
    setForm((f) => ({ ...f, latitude: match[1], longitude: match[2] }));
    setErrors((cur) => { const next = { ...cur }; delete next.latitude; delete next.longitude; return next; });
  }

  // Option ids for the batch picker: offline batches, then any batch already
  // linked that the list did not return (e.g. archived), then online ones.
  const batchNames = useMemo(() => {
    const names = {};
    allBatches.forEach((b) => { names[b.id] = b.type === 'OFFLINE' ? b.batchName : `${b.batchName} (Online)`; });
    locationBatches(location).forEach((b) => { if (!names[b.id]) names[b.id] = b.name; });
    return names;
  }, [allBatches, location]);

  const batchOptionIds = useMemo(() => {
    const offline = allBatches.filter((b) => b.type === 'OFFLINE').map((b) => b.id);
    const online = allBatches.filter((b) => b.type !== 'OFFLINE').map((b) => b.id);
    const known = new Set([...offline, ...online]);
    const extra = (form.batchIds || []).filter((id) => !known.has(id));
    return [...offline, ...extra, ...online];
  }, [allBatches, form.batchIds]);

  async function save() {
    if (savingRef.current) return;
    // The number a location already has is not checked again unless it is changed.
    const savedContact = isEditing ? (location.contact || '') : null;
    const contactUnchanged = isEditing && savedContact.trim() !== ''
      && normalizeContactMobile(form.contact) === normalizeContactMobile(savedContact)
      && (codeDigits(form.contactCountryCode) || instituteCountryCode()) === savedCode(location);
    // The number goes with its country code; one that was not changed goes back as it was saved.
    const contact = contactUnchanged
      ? { contact: savedContact.trim(), contactCountryCode: `+${savedCode(location)}` }
      : phonePayload(form.contactCountryCode, form.contact, 'contact');
    const found = { ...(validateLocation(form, { savedContact, savedCode: isEditing ? savedCode(location) : '' }) || {}) };
    const deviceId = (form.deviceId || '').trim();
    const centerName = (form.centerName || '').trim();
    if (deviceId && !DEVICE_ID_PATTERN.test(deviceId)) found.deviceId = 'Use letters, digits, dot, underscore or hyphen only.';
    setErrors(found);
    setFormError('');
    if (Object.keys(found).length) return;
    // Only send batchIds when the user changed them: the API replaces the set.
    const batchPayload = form.batchIdsTouched ? { batchIds: (form.batchIds || []).map(Number) } : {};
    savingRef.current = true;
    setSaving(true);
    try {
      let savedId = form.id;
      if (isEditing) {
        await updateLocation(form.id, {
          name: form.name.trim(),
          address: form.address.trim(),
          ...contact,
          centerName,
          deviceId,
          ...batchPayload,
        });
      } else {
        const created = await addLocation({
          name: form.name.trim(),
          type: Number(form.type),
          address: form.address.trim(),
          latitude: Number(form.latitude),
          longitude: Number(form.longitude),
          ...contact,
          isPublicAccessible: !!form.isPublicAccessible,
          ...(centerName ? { centerName } : {}),
          ...(deviceId ? { deviceId } : {}),
          ...batchPayload,
        });
        savedId = created?.data?.id ?? null;
      }
      onSaved(savedId, isEditing);
    } catch (err) {
      const info = extractApiError(err);
      // A bad country code is shown on the number.
      const fields = info.fields ? Object.fromEntries(Object.entries(info.fields).map(([key, value]) => [key === 'contactCountryCode' ? 'contact' : key, value])) : null;
      if (fields) setErrors(fields);
      setFormError(info.fields ? 'Fix the highlighted fields to save.' : info.message);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  return (
    <Drawer
      icon={isEditing ? 'ti-pencil' : 'ti-plus'}
      title={isEditing ? 'Edit Location' : 'New Location'}
      onClose={onClose}
      busy={saving}
      onSubmit={save}
      footer={(
        <button type="submit" className="legacy-btn legacy-btn-success" disabled={saving}>
          <Icon className="ti ti-check" /> {saving ? 'Saving…' : isEditing ? 'Save Changes' : 'Create Location'}
        </button>
      )}
    >
      {formError ? <div className="loc-form-error" role="alert"><Icon className="ti ti-alert" /><span>{formError}</span></div> : null}

      <div className="asset-form-section">
        <div className="asset-form-section-title"><Icon className="ti ti-info-circle" /> Details</div>
        <div className="asset-form-grid">
          <TextField label="Name" required error={errors.name} full>
            <input type="text" className="float-control" placeholder=" " maxLength={80} autoFocus value={form.name} onChange={(e) => set('name', e.target.value)} />
          </TextField>
          {!isEditing && (
            <TextField label="Type" required always error={errors.type} hint="Cannot be changed later.">
              <Select className="float-control" value={form.type} onChange={(e) => set('type', Number(e.target.value))}>
                {LOCATION_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
              </Select>
            </TextField>
          )}
          <div className={`field-cell loc-phone${isEditing ? ' full-span' : ''}`}>
            <span className="loc-phone-label">Contact mobile number<span className="req"> *</span></span>
            <PhoneField
              countryCode={form.contactCountryCode}
              number={form.contact}
              ariaLabel="Contact mobile number"
              invalid={!!errors.contact}
              onChange={({ countryCode, number }) => { set('contactCountryCode', countryCode); set('contact', number); }}
            />
            {errors.contact
              ? <span className="field-error">{errors.contact}</span>
              : <span className="field-hint">{mobilePlaceholder(form.contactCountryCode)}.</span>}
          </div>
          <label className="field-cell full-span">
            <div className={`float-field float-textarea ${errors.address ? 'has-error' : ''}`}>
              <textarea className="float-control" placeholder=" " maxLength={240} value={form.address} onChange={(e) => set('address', e.target.value)} />
              <span className="float-label">Address <span className="req">*</span></span>
            </div>
            {errors.address ? <span className="field-error">{errors.address}</span> : null}
          </label>
        </div>
      </div>

      <div className="asset-form-section">
        <div className="asset-form-section-title"><Icon className="ti ti-location-pin" /> Map position</div>
        {isEditing ? (
          <>
            <div className="loc-readonly">
              <div><b>Type</b>{locationTypeLabel(form.type)}</div>
              <div><b>Latitude</b>{form.latitude}</div>
              <div><b>Longitude</b>{form.longitude}</div>
            </div>
            <p className="loc-form-lead" style={{ margin: '8px 0 0' }}>Type and coordinates are fixed once a location is created.</p>
          </>
        ) : (
          <div className="asset-form-grid">
            <TextField label="Latitude" required error={errors.latitude}>
              <input type="number" step="any" className="float-control" placeholder=" " value={form.latitude} onChange={(e) => set('latitude', e.target.value)} onPaste={pasteCoordinates} />
            </TextField>
            <TextField label="Longitude" required error={errors.longitude}>
              <input type="number" step="any" className="float-control" placeholder=" " value={form.longitude} onChange={(e) => set('longitude', e.target.value)} onPaste={pasteCoordinates} />
            </TextField>
            <div className="field-cell full-span">
              <span className="field-hint">Tip: copy the coordinates from Google Maps (for example 11.2588, 75.7804) and paste them into either box. They cannot be changed later.</span>
            </div>
            <div className="field-cell field-cell-inline full-span">
              <span className="static-field-label">Publicly accessible</span>
              <button
                type="button"
                role="switch"
                aria-checked={!!form.isPublicAccessible}
                className={`mas-switch ${form.isPublicAccessible ? 'on' : ''}`}
                onClick={() => set('isPublicAccessible', !form.isPublicAccessible)}
              >
                <span className="mas-switch-label">{form.isPublicAccessible ? 'Yes' : 'No'}</span>
                <span className="mas-switch-track" />
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="asset-form-section">
        <div className="asset-form-section-title"><Icon className="ti ti-id-badge" /> Offline attendance <span style={{ fontWeight: 400, opacity: 0.7 }}>(optional)</span></div>
        <div className="asset-form-grid">
          <TextField label="Center name" error={errors.centerName}>
            <input type="text" className="float-control" placeholder=" " maxLength={120} value={form.centerName} onChange={(e) => set('centerName', e.target.value)} />
          </TextField>
          <TextField label="Biometric device ID" always error={errors.deviceId} hint="Letters, digits, dot, underscore or hyphen. Unique across locations.">
            <input type="text" className="float-control" placeholder="e.g. BIO-CAL-01" maxLength={64} value={form.deviceId} onChange={(e) => set('deviceId', e.target.value)} />
          </TextField>
          <div className="field-cell full-span">
            <span className="field-static-label">Batches running here</span>
            <MultiSelectDropdown
              buttonClassName="filter-dropdown-btn"
              value={form.batchIds || []}
              onChange={(ids) => setForm((f) => ({ ...f, batchIds: ids, batchIdsTouched: true }))}
              options={batchOptionIds}
              getLabel={(id) => batchNames[id] || `Batch ${id}`}
              allLabel="No batches"
              plural="batches"
              searchPlaceholder="Search batches…"
              panelZIndex={10050}
            />
            {errors.batchIds
              ? <span className="field-error">{errors.batchIds}</span>
              : batchesLoadError
                ? <span className="field-error">Could not load batches: {batchesLoadError}</span>
                : <span className="field-hint">Batches whose biometric attendance is captured at this location. Offline batches are listed first.</span>}
          </div>
        </div>
      </div>
    </Drawer>
  );
}

// ── Add / Edit Venue ───────────────────────────────────────────────────────
function VenueDrawer({ venue, location, onClose, onSaved }) {
  const isEditing = Boolean(venue);
  const [form, setForm] = useState(() => (venue ? {
    id: venue.id,
    locationId: venue.locationId,
    type: venue.type,
    name: venue.name || '',
    capacity: venue.capacity ?? '',
    amenities: { AC: !!venue.amenities?.AC, Studio: !!venue.amenities?.Studio, Premium: !!venue.amenities?.Premium },
  } : { ...EMPTY_VENUE_FORM, locationId: location.id }));
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false); // set at once, so a second submit in the same instant is dropped

  function set(field, value) {
    setForm((f) => ({ ...f, [field]: value }));
    setErrors((cur) => {
      if (!cur[field]) return cur;
      const next = { ...cur };
      delete next[field];
      return next;
    });
  }

  async function save() {
    if (savingRef.current) return;
    const found = validateVenue(form) || {};
    setErrors(found);
    setFormError('');
    if (Object.keys(found).length) return;
    savingRef.current = true;
    setSaving(true);
    try {
      const payload = {
        locationId: Number(form.locationId),
        type: Number(form.type),
        name: form.name.trim(),
        capacity: form.capacity === '' ? null : Number(form.capacity),
        amenities: { AC: !!form.amenities.AC, Studio: !!form.amenities.Studio, Premium: !!form.amenities.Premium },
      };
      if (isEditing) await updateVenue(form.id, payload);
      else await addVenue(payload);
      onSaved(isEditing);
    } catch (err) {
      const info = extractApiError(err);
      if (info.fields) setErrors(info.fields);
      setFormError(info.fields ? 'Fix the highlighted fields to save.' : info.message);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  return (
    <Drawer
      icon={isEditing ? 'ti-pencil' : 'ti-plus'}
      title={isEditing ? 'Edit Venue' : 'New Venue'}
      onClose={onClose}
      busy={saving}
      onSubmit={save}
      footer={(
        <button type="submit" className="legacy-btn legacy-btn-success" disabled={saving}>
          <Icon className="ti ti-check" /> {saving ? 'Saving…' : isEditing ? 'Save Changes' : 'Create Venue'}
        </button>
      )}
    >
      <p className="loc-form-lead">At <strong>{location.name}</strong></p>
      {formError ? <div className="loc-form-error" role="alert"><Icon className="ti ti-alert" /><span>{formError}</span></div> : null}

      <div className="asset-form-section">
        <div className="asset-form-section-title"><Icon className="ti ti-info-circle" /> Details</div>
        <div className="asset-form-grid">
          <TextField label="Name" required error={errors.name} full>
            <input type="text" className="float-control" placeholder=" " maxLength={80} autoFocus value={form.name} onChange={(e) => set('name', e.target.value)} />
          </TextField>
          <TextField label="Type" required always error={errors.type}>
            <Select className="float-control" value={form.type} onChange={(e) => set('type', Number(e.target.value))}>
              {VENUE_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
            </Select>
          </TextField>
          <TextField label="Seats" error={errors.capacity} hint="Up to 255. Leave blank if not fixed.">
            <input type="number" min={0} max={255} className="float-control" placeholder=" " value={form.capacity} onChange={(e) => set('capacity', e.target.value)} />
          </TextField>
        </div>
      </div>

      <div className="asset-form-section">
        <div className="asset-form-section-title"><Icon className="ti ti-sparkles" /> Amenities</div>
        <div className="loc-amenity-list">
          {AMENITIES.map((a) => {
            const on = !!form.amenities[a.key];
            return (
              <div
                key={a.key}
                className={`loc-amenity ${on ? 'on' : ''}`}
                onClick={() => setForm((f) => ({ ...f, amenities: { ...f.amenities, [a.key]: !on } }))}
              >
                <div><strong>{a.label}</strong><small>{a.note}</small></div>
                <span onClick={(e) => e.stopPropagation()}>
                  <Switch on={on} label={a.label} onChange={(v) => setForm((f) => ({ ...f, amenities: { ...f.amenities, [a.key]: v } }))} />
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </Drawer>
  );
}

// ── Add / Edit Vending Station ────────────────────────────────────────────
// A cafe or counter where students pay with their Crispr Wallet card. Credit
// lets one sale take the wallet below zero, by at most the cap; the student
// pays it back at the next recharge.
function StationDrawer({ station, location, onClose, onSaved, onMenuChanged }) {
  const isEditing = Boolean(station);
  const [form, setForm] = useState(() => ({
    name: station?.name || '',
    type: station?.type || 'CAFE',
    creditAllowed: !!station?.creditAllowed,
    creditCap: station?.creditAllowed ? paiseToRupeesInput(station.creditCap) : '20',
  }));
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const submitOnce = useSubmitOnce();

  function set(field, value) {
    setForm((f) => ({ ...f, [field]: value }));
    setErrors((e) => ({ ...e, [field]: undefined }));
  }

  function validate() {
    const found = {};
    if (!form.name.trim()) found.name = 'Give the station a name, e.g. "Ground floor cafe".';
    if (form.creditAllowed) {
      const problem = rupeesInputError(form.creditCap, 'Credit cap');
      const cap = rupeesToPaise(form.creditCap);
      if (problem) found.creditCap = problem;
      else if (cap < 100 || cap > CREDIT_CAP_MAX) found.creditCap = `Credit cap is from ${formatMoney(100)} to ${formatMoney(CREDIT_CAP_MAX)}.`;
    }
    return found;
  }

  function save() {
    const found = validate();
    setErrors(found);
    setFormError('');
    if (Object.keys(found).length) return;
    submitOnce(async (idempotencyKey) => {
      setSaving(true);
      try {
        const saved = await saveStation({
          id: station?.id,
          locationId: location.id,
          name: form.name.trim(),
          type: form.type,
          creditAllowed: form.creditAllowed,
          creditCap: form.creditAllowed ? rupeesToPaise(form.creditCap) : 0,
        }, { idempotencyKey });
        onSaved(saved, isEditing);
      } catch (err) {
        const info = extractApiError(err);
        if (info.fields) setErrors(info.fields);
        setFormError(info.message);
        throw err;
      } finally {
        setSaving(false);
      }
    });
  }

  return (
    <Drawer
      icon={isEditing ? 'ti-pencil' : 'ti-plus'}
      title={isEditing ? 'Edit Vending Station' : 'New Vending Station'}
      onClose={onClose}
      busy={saving}
      onSubmit={save}
      footer={(
        <button type="submit" className="legacy-btn legacy-btn-success" disabled={saving}>
          <Icon className="ti ti-check" /> {saving ? 'Saving…' : isEditing ? 'Save Changes' : 'Create Station'}
        </button>
      )}
    >
      <p className="loc-form-lead">At <strong>{location.name}</strong>. Students pay here with their Crispr Wallet card and PIN, on the staff app.</p>
      {formError ? <div className="loc-form-error" role="alert"><Icon className="ti ti-alert" /><span>{formError}</span></div> : null}

      <div className="asset-form-section">
        <div className="asset-form-section-title"><Icon className="ti ti-info-circle" /> Details</div>
        <div className="asset-form-grid">
          <TextField label="Name" required error={errors.name} full>
            <input type="text" className="float-control" placeholder=" " maxLength={STATION_NAME_MAX} autoFocus value={form.name} onChange={(e) => set('name', e.target.value)} />
          </TextField>
          <TextField label="Type" required always error={errors.type}>
            <Select className="float-control" value={form.type} onChange={(e) => set('type', e.target.value)}>
              {STATION_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
            </Select>
          </TextField>
        </div>
      </div>

      <div className="asset-form-section">
        <div className="asset-form-section-title"><Icon className="ti ti-wallet" /> Credit</div>
        <div className="loc-amenity-list">
          <div className={`loc-amenity ${form.creditAllowed ? 'on' : ''}`} onClick={() => set('creditAllowed', !form.creditAllowed)}>
            <div>
              <strong>Allow credit</strong>
              <small>When a student is a little short, staff can give the difference on credit, once. It is taken back at the next recharge.</small>
            </div>
            <span onClick={(e) => e.stopPropagation()}>
              <Switch on={form.creditAllowed} label="Allow credit" onChange={(v) => set('creditAllowed', v)} />
            </span>
          </div>
        </div>
        {form.creditAllowed ? (
          <div className="asset-form-grid" style={{ marginTop: 12 }}>
            <TextField label={`Credit cap (${currencySymbol()})`} required error={errors.creditCap} hint="The most one sale can be short by.">
              <input type="text" inputMode="decimal" className="float-control" placeholder=" " maxLength={8} value={form.creditCap} onChange={(e) => set('creditCap', e.target.value)} />
            </TextField>
          </div>
        ) : null}
      </div>

      <div className="asset-form-section">
        <div className="asset-form-section-title"><Icon className="ti ti-menu-alt" /> Menu</div>
        {isEditing ? (
          <>
            <p className="loc-form-lead" style={{ marginTop: 0 }}>What this counter sells. Staff tap these on the staff app to make the bill. Changes here are saved at once.</p>
            <StationMenuEditor stationId={station.id} stationType={form.type} onChanged={onMenuChanged} />
          </>
        ) : (
          <p className="loc-form-lead" style={{ marginTop: 0 }}>Create the station first; its menu (Tea {currencySymbol()}10, Pen {currencySymbol()}5, …) is added right after.</p>
        )}
      </div>
    </Drawer>
  );
}

// ── Page ───────────────────────────────────────────────────────────────────
export default function LocationsPage() {
  const showToast = useToast();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedId = Number(searchParams.get('id')) || null;

  const [locations, setLocations] = useState([]);
  const [loadingLocations, setLoadingLocations] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [venues, setVenues] = useState([]);
  const [loadingVenues, setLoadingVenues] = useState(true);
  const [venuesFailed, setVenuesFailed] = useState(false);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  const [locDrawer, setLocDrawer] = useState(null); // 'new' | location
  const [venueDrawer, setVenueDrawer] = useState(null); // 'new' | venue
  const [stationDrawer, setStationDrawer] = useState(null); // 'new' | station
  const [stations, setStations] = useState([]);
  const [stationsError, setStationsError] = useState('');
  const { can } = usePermission();
  const canEditStations = can('locations.edit');
  const [busy, setBusy] = useState(''); // key of the toggle in flight

  // Batches for "Batches running here" (offline batches first)
  const [allBatches, setAllBatches] = useState([]);
  const [batchesLoadError, setBatchesLoadError] = useState('');

  const select = useCallback((id, replace = false) => {
    setSearchParams(id ? { id: String(id) } : {}, { replace });
  }, [setSearchParams]);

  const loadLocations = useCallback(async () => {
    setLoadingLocations(true);
    try {
      const rows = await fetchAll(listLocations, { filterBy: 'all' });
      setLocations(rows);
      setLoadError('');
    } catch (err) {
      const info = extractApiError(err);
      if (info.status === 401) { navigate('/login', { replace: true }); return; }
      setLoadError(info.message);
      setLocations([]);
    } finally {
      setLoadingLocations(false);
    }
  }, [navigate]);

  const loadVenues = useCallback(async () => {
    try {
      setVenues(await fetchAll(listVenues));
      setVenuesFailed(false);
    } catch (err) {
      const info = extractApiError(err);
      if (info.status === 401) { navigate('/login', { replace: true }); return; }
      setVenuesFailed(true);
      showToast('error', 'Could not load venues', info.message);
    } finally {
      setLoadingVenues(false);
    }
  }, [navigate, showToast]);

  useEffect(() => { loadLocations(); }, [loadLocations]);
  useEffect(() => { loadVenues(); }, [loadVenues]);

  const loadStations = useCallback(async () => {
    try {
      setStations(await listStations());
      setStationsError('');
    } catch (err) {
      setStationsError(extractApiError(err).message);
    }
  }, []);
  useEffect(() => { loadStations(); }, [loadStations]);

  useEffect(() => {
    let cancelled = false;
    batchesApi.listAllBatches()
      .then((rows) => { if (!cancelled) setAllBatches(rows); })
      .catch((err) => { if (!cancelled) setBatchesLoadError(extractApiError(err).message); });
    return () => { cancelled = true; };
  }, []);

  // Venue count and seats per location, for the list and the summary strip.
  const venueStats = useMemo(() => {
    const byLocation = new Map();
    venues.forEach((v) => {
      const cur = byLocation.get(v.locationId) || { count: 0, active: 0, seats: 0 };
      cur.count += 1;
      if (v.active) { cur.active += 1; cur.seats += Number(v.capacity) || 0; }
      byLocation.set(v.locationId, cur);
    });
    return byLocation;
  }, [venues]);

  const counts = useMemo(() => {
    const open = locations.filter((l) => l.open).length;
    return { all: locations.length, open, closed: locations.length - open };
  }, [locations]);

  const totals = useMemo(() => {
    const openIds = new Set(locations.filter((l) => l.open).map((l) => l.id));
    let activeVenues = 0;
    let seats = 0;
    venues.forEach((v) => {
      if (!v.active || !openIds.has(v.locationId)) return;
      activeVenues += 1;
      seats += Number(v.capacity) || 0;
    });
    const batchIds = new Set();
    locations.forEach((l) => locationBatches(l).forEach((b) => batchIds.add(b.id)));
    return { activeVenues, seats, batches: batchIds.size };
  }, [locations, venues]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return locations.filter((l) => {
      if (statusFilter === 'open' && !l.open) return false;
      if (statusFilter === 'closed' && l.open) return false;
      if (!q) return true;
      return [l.name, l.address, l.centerName, l.deviceId, l.contact, formatPhone(l, 'contact'), locationTypeLabel(l.type)]
        .some((value) => String(value || '').toLowerCase().includes(q));
    });
  }, [locations, search, statusFilter]);

  const selected = useMemo(
    () => locations.find((l) => l.id === selectedId) || null,
    [locations, selectedId]
  );

  // Keep something chosen: the first row in view when the link names none
  // (or names one that no longer exists).
  useEffect(() => {
    if (loadingLocations || selected) return;
    const first = visible[0] || locations[0];
    if (first) select(first.id, true);
    else if (selectedId) select(null, true);
  }, [loadingLocations, selected, visible, locations, selectedId, select]);

  // Bring the chosen row into view (a new location can land below the fold).
  const listRef = useRef(null);
  useEffect(() => {
    listRef.current?.querySelector('.loc-item.active')?.scrollIntoView({ block: 'nearest' });
  }, [selectedId, loadingLocations]);

  const selectedVenues = useMemo(
    () => (selected ? venues.filter((v) => v.locationId === selected.id) : []),
    [venues, selected]
  );
  const selectedStations = useMemo(
    () => (selected ? stations.filter((s) => s.locationId === selected.id) : []),
    [stations, selected]
  );
  const selectedStats = (selected && venueStats.get(selected.id)) || { count: 0, active: 0, seats: 0 };

  // ── Actions ────────────────────────────────────────────────────────
  // One action on a location or venue at a time. The ref is set at once, so a
  // second click in the same instant (before the buttons disable) is dropped.
  const busyRef = useRef(false);

  async function toggleLocationOpen(loc) {
    if (busyRef.current) return;
    busyRef.current = true;
    try {
      // A closed location can be opened again, so both ways ask first and say so.
      const ok = await confirmDialog(loc.open ? {
        title: 'Close this location?',
        message: `${loc.name} will be marked closed. Its details and venues are kept, and you can re-open it later from this page.`,
        confirmLabel: 'Close Location',
        danger: true,
      } : {
        title: 'Re-open this location?',
        message: `${loc.name} will be marked open again, with the venues it had.`,
        confirmLabel: 'Re-open Location',
      });
      if (!ok) return;
      await applyLocationOpen(loc);
    } finally {
      busyRef.current = false;
    }
  }

  async function applyLocationOpen(loc) {
    setBusy(`loc-open-${loc.id}`);
    try {
      if (loc.open) await closeLocation(loc.id);
      else await openLocation(loc.id);
      showToast('success', loc.open ? 'Location closed' : 'Location re-opened', `${loc.name} is now ${loc.open ? 'closed' : 'open'}.`);
      await loadLocations();
    } catch (err) {
      showToast('error', 'Update failed', extractApiError(err).message);
    } finally {
      setBusy('');
    }
  }

  async function togglePublicAccess(loc) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(`loc-public-${loc.id}`);
    try {
      if (loc.isPublicAccessible) await disablePublicAccess(loc.id);
      else await enablePublicAccess(loc.id);
      showToast('success', 'Updated', `${loc.name} is now ${loc.isPublicAccessible ? 'private' : 'public'}.`);
      await loadLocations();
    } catch (err) {
      showToast('error', 'Update failed', extractApiError(err).message);
    } finally {
      busyRef.current = false;
      setBusy('');
    }
  }

  async function toggleVenueActive(v) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(`venue-${v.id}`);
    try {
      if (v.active) await disableVenue(v.id);
      else await enableVenue(v.id);
      showToast('success', v.active ? 'Venue disabled' : 'Venue enabled', `${v.name} is now ${v.active ? 'disabled' : 'enabled'}.`);
      await loadVenues();
    } catch (err) {
      showToast('error', 'Update failed', extractApiError(err).message);
    } finally {
      busyRef.current = false;
      setBusy('');
    }
  }

  async function toggleStationActive(st) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(`station-${st.id}`);
    try {
      await setStationActive(st.id, !st.active);
      showToast('success', st.active ? 'Station switched off' : 'Station switched on', st.active ? `${st.name} takes no sales now.` : `${st.name} can take sales again.`);
      await loadStations();
    } catch (err) {
      showToast('error', 'Update failed', extractApiError(err).message);
    } finally {
      busyRef.current = false;
      setBusy('');
    }
  }

  function onStationSaved(saved, wasEdit) {
    // A new station stays open so its menu can be added straight away.
    setStationDrawer(wasEdit ? null : saved);
    showToast('success', wasEdit ? 'Station updated' : 'Station added', wasEdit ? 'Your changes are saved.' : `Now add what ${saved.name} sells to its menu.`);
    loadStations();
  }

  async function copyAddress(loc) {
    try {
      await navigator.clipboard.writeText(loc.address || '');
      showToast('success', 'Copied', 'Address copied to the clipboard.');
    } catch (_) {
      showToast('error', 'Could not copy', 'Copy the address from the page instead.');
    }
  }

  function onLocationSaved(id, wasEdit) {
    setLocDrawer(null);
    showToast('success', wasEdit ? 'Location updated' : 'Location added', wasEdit ? 'Your changes are saved.' : 'Add its venues next.');
    if (!wasEdit) { setSearch(''); setStatusFilter('all'); }
    if (id) select(id);
    loadLocations();
  }

  function onVenueSaved(wasEdit) {
    setVenueDrawer(null);
    showToast('success', wasEdit ? 'Venue updated' : 'Venue added', wasEdit ? 'Your changes are saved.' : 'The venue is ready to use.');
    loadVenues();
  }

  const firstLoad = loadingLocations && locations.length === 0;
  const noFigures = firstLoad || Boolean(loadError);
  const stat = (value) => (noFigures || loadingVenues || venuesFailed ? '—' : value);

  return (
    <section className="locations-page mentor-profiles-page data-table-page">

      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="fa fa-map-marker" /></span>
          <div>
            <h2>Locations</h2>
            <p>Your centres and studios, and the rooms inside each one.</p>
          </div>
        </div>
        <button type="button" className="create-mentor-button" onClick={() => setLocDrawer('new')}>
          <Icon className="ti ti-plus" /> New Location
        </button>
      </div>

      <div className="loc-stats" aria-live="polite" {...tilesLoading(firstLoad || loadingVenues)}>
        <div className="loc-stat">
          <div className="loc-stat-icon"><Icon className="ti ti-location-pin" /></div>
          <div>
            <p className="loc-stat-value">{noFigures ? '—' : counts.open} {!noFigures && counts.closed ? <small>of {counts.all}</small> : null}</p>
            <p className="loc-stat-label">Open locations</p>
          </div>
        </div>
        <div className="loc-stat">
          <div className="loc-stat-icon green"><Icon className="ti ti-blackboard" /></div>
          <div>
            <p className="loc-stat-value">{stat(totals.activeVenues)}</p>
            <p className="loc-stat-label">Venues in use</p>
          </div>
        </div>
        <div className="loc-stat">
          <div className="loc-stat-icon amber"><Icon className="ti ti-users" /></div>
          <div>
            <p className="loc-stat-value">{stat(totals.seats.toLocaleString(instituteLocale()))}</p>
            <p className="loc-stat-label">Seats across venues in use</p>
          </div>
        </div>
        <div className="loc-stat">
          <div className="loc-stat-icon indigo"><Icon className="ti ti-layers" /></div>
          <div>
            <p className="loc-stat-value">{noFigures ? '—' : totals.batches}</p>
            <p className="loc-stat-label">Batches mapped to a location</p>
          </div>
        </div>
      </div>

      <div className="loc-split">
        {/* ── Master: locations list ───────────────────────── */}
        <aside className="loc-master" aria-label="Locations">
          <div className="loc-master-head">
            <SearchBar value={search} onChange={setSearch} placeholder="Search name, address, centre or device…" maxLength={80} aria-label="Search locations" />
            <div className="loc-seg" role="tablist" aria-label="Filter by status">
              {STATUS_FILTERS.map((f) => (
                <button
                  key={f.key}
                  type="button"
                  role="tab"
                  aria-selected={statusFilter === f.key}
                  className={statusFilter === f.key ? 'active' : ''}
                  onClick={() => setStatusFilter(f.key)}
                >
                  {f.label}<span>{firstLoad ? '' : counts[f.key]}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="loc-list" ref={listRef}>
            {firstLoad ? (
              Array.from({ length: 6 }, (_, i) => <div key={i} className="loc-skel" />)
            ) : loadError ? (
              <div className="loc-list-empty" role="alert">
                <Icon className="ti ti-alert" />
                <h3>Could not load locations</h3>
                <p>{loadError}</p>
                <button type="button" className="loc-btn" onClick={loadLocations}><Icon className="ti ti-reload" /> Retry</button>
              </div>
            ) : locations.length === 0 ? (
              <div className="loc-list-empty">
                <Icon className="ti ti-map-2" />
                <h3>No locations yet</h3>
                <button type="button" className="loc-btn primary" onClick={() => setLocDrawer('new')}><Icon className="ti ti-plus" /> New Location</button>
              </div>
            ) : visible.length === 0 ? (
              <div className="loc-list-empty">
                <Icon className="ti ti-search" />
                <h3>No locations match</h3>
                {search.trim() ? <button type="button" className="loc-btn" onClick={() => setSearch('')}>Clear search</button> : null}
                {statusFilter !== 'all' ? <button type="button" className="loc-btn" onClick={() => setStatusFilter('all')}>Show all locations</button> : null}
              </div>
            ) : (
              visible.map((loc) => {
                const vs = venueStats.get(loc.id);
                const batchCount = locationBatches(loc).length;
                return (
                  <button
                    key={loc.id}
                    type="button"
                    className={`loc-item ${selectedId === loc.id ? 'active' : ''} ${loc.open ? '' : 'is-closed'}`}
                    aria-current={selectedId === loc.id ? 'true' : undefined}
                    onClick={() => select(loc.id)}
                  >
                    <span className={`loc-tile ${loc.open ? (loc.type === 1 ? 'studio' : '') : 'closed'}`}>
                      <Icon className={`ti ${LOCATION_ICONS[loc.type] || 'ti-location-pin'}`} />
                    </span>
                    <span>
                      <span className="loc-item-top">
                        <span className="loc-item-name">{loc.name}</span>
                        {!loc.open && <span className="loc-pill off sm plain">Closed</span>}
                      </span>
                      <span className="loc-item-addr" style={{ display: 'block' }}>{loc.address}</span>
                      <span className="loc-item-meta">
                        <span>{locationTypeLabel(loc.type)}</span>
                        <span>{loadingVenues ? '…' : plural(vs?.count || 0, 'venue')}</span>
                        {vs?.seats ? <span><Icon className="ti ti-users" /> {vs.seats}</span> : null}
                        {batchCount ? <span title={locationBatches(loc).map((b) => b.name).join(', ')}><Icon className="ti ti-layers" /> {plural(batchCount, 'batch', 'batches')}</span> : null}
                      </span>
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* ── Detail ───────────────────────────────────────── */}
        <div className="loc-detail">
          {firstLoad ? (
            <div className="loc-card"><div className="loc-skel" style={{ height: 180 }} /></div>
          ) : loadError ? (
            <div className="loc-card loc-detail-empty">
              <Icon className="ti ti-map-2" />
              <h3>No location to show</h3>
              <p>The details appear here once the list has loaded.</p>
            </div>
          ) : !selected ? (
            <div className="loc-card loc-detail-empty">
              <Icon className="ti ti-map-2" />
              <h3>{locations.length ? 'Select a location' : 'Add your first location'}</h3>
              <p>{locations.length ? 'Choose one from the list to see its details and venues.' : 'A location is a centre or studio. Its classrooms and halls are added as venues.'}</p>
              {!locations.length && !loadError ? (
                <button type="button" className="loc-btn primary" onClick={() => setLocDrawer('new')}><Icon className="ti ti-plus" /> New Location</button>
              ) : null}
            </div>
          ) : (
            <>
              <div className="loc-card">
                <header className="loc-hero">
                  <span className={`loc-tile lg ${selected.open ? (selected.type === 1 ? 'studio' : '') : 'closed'}`}>
                    <Icon className={`ti ${LOCATION_ICONS[selected.type] || 'ti-location-pin'}`} />
                  </span>
                  <div className="loc-hero-main">
                    <h3>{selected.name}</h3>
                    <div className="loc-hero-pills">
                      <span className={`loc-pill ${selected.open ? 'ok' : 'off'}`}>{selected.open ? 'Open' : 'Closed'}</span>
                      <span className="loc-pill plain">{locationTypeLabel(selected.type)}</span>
                      <span className="loc-pill plain">
                        <Icon className={`ti ${selected.isPublicAccessible ? 'ti-world' : 'ti-lock'}`} /> {selected.isPublicAccessible ? 'Public' : 'Private'}
                      </span>
                    </div>
                  </div>
                  <div className="loc-hero-actions">
                    <button type="button" className="loc-btn" onClick={() => setLocDrawer(selected)}>
                      <Icon className="ti ti-pencil" /> Edit
                    </button>
                    <KebabMenu label="More location actions">
                      {({ close }) => (
                        <>
                          <button type="button" role="menuitem" className="kebab-dropdown-item" disabled={!!busy} onClick={() => { close(); togglePublicAccess(selected); }}>
                            <Icon className={`ti ${selected.isPublicAccessible ? 'ti-lock' : 'ti-world'}`} /><span>{selected.isPublicAccessible ? 'Make private' : 'Make public'}</span>
                          </button>
                          <button type="button" role="menuitem" className={`kebab-dropdown-item ${selected.open ? 'danger' : ''}`} disabled={!!busy} onClick={() => { close(); toggleLocationOpen(selected); }}>
                            <Icon className={`ti ${selected.open ? 'ti-na' : 'ti-check'}`} /><span>{selected.open ? 'Close location' : 'Re-open location'}</span>
                          </button>
                        </>
                      )}
                    </KebabMenu>
                  </div>
                </header>

                {!selected.open && (
                  <div className="loc-banner" role="status">
                    <Icon className="ti ti-na" />
                    <span>This location is closed. Its details and venues are kept, and it can be re-opened.</span>
                    <button type="button" className="loc-btn" disabled={!!busy} onClick={() => toggleLocationOpen(selected)}>Re-open</button>
                  </div>
                )}

                <div className="loc-facts">
                  <div className="loc-fact">
                    <div className="loc-fact-label"><Icon className="ti ti-location-pin" /> Address</div>
                    <div className="loc-fact-row">
                      <div className="loc-fact-value">{selected.address || <span className="loc-none">Not set</span>}</div>
                      {selected.address ? (
                        <button type="button" className="loc-icon-btn" title="Copy address" aria-label="Copy address" onClick={() => copyAddress(selected)}>
                          <Icon className="ti ti-copy" />
                        </button>
                      ) : null}
                    </div>
                  </div>
                  <div className="loc-fact">
                    <div className="loc-fact-label"><Icon className="fa fa-phone" /> Contact</div>
                    <div className="loc-fact-value mono">
                      {selected.contact ? <a href={telHref(selected, 'contact')}>{formatPhone(selected, 'contact')}</a> : <span className="loc-none">Not set</span>}
                    </div>
                  </div>
                  <div className="loc-fact">
                    <div className="loc-fact-label"><Icon className="ti ti-map-2" /> Map position</div>
                    <div className="loc-fact-value mono">
                      {hasCoordinates(selected)
                        ? <>{Number(selected.latitude).toFixed(5)}, {Number(selected.longitude).toFixed(5)}</>
                        : <span className="loc-none">No coordinates saved</span>}
                    </div>
                    <div className="loc-fact-value" style={{ marginTop: 2, fontSize: 13.5 }}>
                      <a href={mapsUrl(selected)} target="_blank" rel="noopener noreferrer">
                        {hasCoordinates(selected) ? 'Open in Google Maps' : 'Search the address in Google Maps'} <Icon className="ti ti-new-window" />
                      </a>
                    </div>
                  </div>
                </div>
              </div>

              <div className="loc-card">
                <div className="loc-card-head">
                  <div>
                    <h4>Venues</h4>
                    <p>
                      {loadingVenues
                        ? 'Loading…'
                        : selectedStats.count
                          ? `${plural(selectedStats.count, 'venue')}, ${selectedStats.active} in use · ${plural(selectedStats.seats, 'seat')}`
                          : 'Classrooms, studios, cabins and halls at this location.'}
                    </p>
                  </div>
                  {selectedVenues.length > 0 && (
                    <button type="button" className="loc-btn primary" onClick={() => setVenueDrawer('new')}>
                      <Icon className="ti ti-plus" /> Add Venue
                    </button>
                  )}
                </div>

                {loadingVenues ? (
                  <div className="loc-venue-grid">
                    {Array.from({ length: 3 }, (_, i) => <div key={i} className="loc-skel" style={{ height: 150 }} />)}
                  </div>
                ) : selectedVenues.length === 0 ? (
                  <div className="loc-venues-empty">
                    <Icon className="ti ti-blackboard" />
                    <p>No venues here yet. Add the rooms classes are held in.</p>
                    <button type="button" className="loc-btn primary" onClick={() => setVenueDrawer('new')}>
                      <Icon className="ti ti-plus" /> Add Venue
                    </button>
                  </div>
                ) : (
                  <div className="loc-venue-grid">
                    {selectedVenues.map((v) => {
                      const amenities = AMENITIES.filter((a) => v.amenities?.[a.key]);
                      return (
                        <article key={v.id} className={`loc-venue ${v.active ? '' : 'is-off'}`}>
                          <div className="loc-venue-top">
                            <span className={`loc-tile ${v.active ? '' : 'closed'}`}><Icon className={`ti ${VENUE_ICONS[v.type] || 'ti-home'}`} /></span>
                            <div style={{ minWidth: 0 }}>
                              <div className="loc-venue-name" title={v.name}>{v.name}</div>
                              <div className="loc-venue-type">{venueTypeLabel(v.type)}</div>
                            </div>
                            <button type="button" className="loc-icon-btn" title="Edit venue" aria-label={`Edit ${v.name}`} onClick={() => setVenueDrawer(v)}>
                              <Icon className="ti ti-pencil" />
                            </button>
                          </div>
                          <div className="loc-venue-cap">
                            {v.capacity != null ? <><strong>{v.capacity}</strong> {v.capacity === 1 ? 'seat' : 'seats'}</> : <span className="loc-none">Seats not set</span>}
                          </div>
                          {amenities.length > 0 && (
                            <div className="loc-chips">
                              {amenities.map((a) => (
                                <span key={a.key} className={`loc-chip ${a.key === 'Premium' ? 'premium' : ''}`}>{a.key === 'AC' ? 'AC' : a.key}</span>
                              ))}
                            </div>
                          )}
                          <div className="loc-venue-foot">
                            <label>
                              <Switch
                                on={v.active}
                                disabled={busy === `venue-${v.id}`}
                                label={`${v.name} enabled`}
                                onChange={() => toggleVenueActive(v)}
                              />
                              {v.active ? 'Enabled' : 'Disabled'}
                            </label>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="loc-card">
                <div className="loc-card-head">
                  <div>
                    <h4>Vending stations</h4>
                    <p>Cafes and counters here where students pay with their Crispr Wallet card.</p>
                  </div>
                  {canEditStations && selectedStations.length > 0 && (
                    <button type="button" className="loc-btn primary" onClick={() => setStationDrawer('new')}>
                      <Icon className="ti ti-plus" /> Add Station
                    </button>
                  )}
                </div>
                {stationsError ? (
                  <div className="loc-venues-empty" role="alert">
                    <Icon className="ti ti-alert" />
                    <h3>Could not load the vending stations</h3>
                    <p>{stationsError}</p>
                    <button type="button" className="loc-btn" onClick={loadStations}><Icon className="ti ti-reload" /> Retry</button>
                  </div>
                ) : selectedStations.length === 0 ? (
                  <div className="loc-venues-empty">
                    <Icon className="ti ti-cup" />
                    <p>No vending stations here yet.</p>
                    {canEditStations ? (
                      <button type="button" className="loc-btn primary" onClick={() => setStationDrawer('new')}>
                        <Icon className="ti ti-plus" /> Add Station
                      </button>
                    ) : null}
                  </div>
                ) : (
                  <div className="loc-venue-grid">
                    {selectedStations.map((st) => (
                      <article key={st.id} className={`loc-venue ${st.active ? '' : 'is-off'}`}>
                        <div className="loc-venue-top">
                          <span className={`loc-tile ${st.active ? '' : 'closed'}`}>
                            <Icon className={`ti ${STATION_TYPES.find((t) => t.value === st.type)?.icon || 'ti-shopping-cart'}`} />
                          </span>
                          <div style={{ minWidth: 0 }}>
                            <div className="loc-venue-name" title={st.name}>{st.name}</div>
                            <div className="loc-venue-type">{stationTypeLabel(st.type)}</div>
                          </div>
                          {canEditStations ? (
                            <button type="button" className="loc-icon-btn" title="Edit station" aria-label={`Edit ${st.name}`} onClick={() => setStationDrawer(st)}>
                              <Icon className="ti ti-pencil" />
                            </button>
                          ) : null}
                        </div>
                        <div className="loc-venue-cap">
                          {st.creditAllowed
                            ? <>Credit up to <strong>{formatMoney(st.creditCap)}</strong></>
                            : <span className="loc-none">No credit</span>}
                        </div>
                        <div className="loc-venue-menu">
                          <Icon className="ti ti-menu-alt" />
                          {st.menuCount ? `${st.menuCount} ${st.menuCount === 1 ? 'item' : 'items'} on the menu` : <span className="loc-none">No menu yet</span>}
                          {canEditStations ? (
                            <button type="button" className="loc-link-btn" onClick={() => setStationDrawer(st)}>
                              {st.menuCount ? 'Edit menu' : 'Add menu'}
                            </button>
                          ) : null}
                        </div>
                        <div className="loc-venue-foot">
                          <label>
                            <Switch
                              on={st.active}
                              disabled={!canEditStations || busy === `station-${st.id}`}
                              label={`${st.name} takes sales`}
                              onChange={() => toggleStationActive(st)}
                            />
                            {st.active ? 'Taking sales' : 'Switched off'}
                          </label>
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </div>

              <div className="loc-card">
                <div className="loc-card-head">
                  <div>
                    <h4>Offline attendance</h4>
                    <p>The biometric device here and the batches it marks attendance for.</p>
                  </div>
                </div>
                {!selected.centerName && !selected.deviceId && locationBatches(selected).length === 0 ? (
                  <div className="loc-setup">
                    <span>Not set up. Add a device ID and batches to capture biometric attendance here.</span>
                    <button type="button" className="loc-btn" onClick={() => setLocDrawer(selected)}>Set up</button>
                  </div>
                ) : (
                  <div className="loc-attendance">
                    <div className="loc-fact">
                      <div className="loc-fact-label">Center name</div>
                      <div className="loc-fact-value">{selected.centerName || <span className="loc-none">Not set</span>}</div>
                    </div>
                    <div className="loc-fact">
                      <div className="loc-fact-label">Biometric device ID</div>
                      <div className="loc-fact-value">{selected.deviceId ? <span className="loc-code">{selected.deviceId}</span> : <span className="loc-none">Not set</span>}</div>
                    </div>
                    <div className="loc-fact wide">
                      <div className="loc-fact-label">Batches running here</div>
                      <div className="loc-chips">
                        {locationBatches(selected).length
                          ? locationBatches(selected).map((b) => <span key={b.id} className="loc-chip">{b.name}</span>)
                          : <span className="loc-none">None</span>}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {locDrawer ? (
        <LocationDrawer
          key={locDrawer === 'new' ? 'new' : locDrawer.id}
          location={locDrawer === 'new' ? null : locDrawer}
          allBatches={allBatches}
          batchesLoadError={batchesLoadError}
          onClose={() => setLocDrawer(null)}
          onSaved={onLocationSaved}
        />
      ) : null}

      {stationDrawer && selected ? (
        <StationDrawer
          key={stationDrawer === 'new' ? 'new' : stationDrawer.id}
          station={stationDrawer === 'new' ? null : stationDrawer}
          location={selected}
          onClose={() => setStationDrawer(null)}
          onSaved={onStationSaved}
          onMenuChanged={loadStations}
        />
      ) : null}

      {venueDrawer && selected ? (
        <VenueDrawer
          key={venueDrawer === 'new' ? 'new' : venueDrawer.id}
          venue={venueDrawer === 'new' ? null : venueDrawer}
          location={selected}
          onClose={() => setVenueDrawer(null)}
          onSaved={onVenueSaved}
        />
      ) : null}
    </section>
  );
}
