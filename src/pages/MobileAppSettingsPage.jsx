import React, { useState, useEffect, useCallback } from 'react';
import DateInput from '../components/DatePicker';
import { PreparationJourneys } from '../lib/preparationJourneysApi';
import { JOURNEY_CODES } from '../lib/prepJourneys';
import { forgetPrepJourneys } from '../lib/usePrepJourneys';
import ActionMenu from '../components/ActionMenu';
import Icon from '../components/Icon';
import StateBlock from '../components/StateBlock';
import { getAppMetadata, saveAppMetadata } from '../lib/appMetadataApi';
import { getPyqMaintenance, setPyqMaintenance } from '../lib/pyqAppApi';
import { apiError, apiErrorMessage } from '../lib/api';
import Select from '../components/Select';
import { usePermission } from '../lib/userStore';
import { PERMS } from '../lib/permissions';
import { confirmDialog } from '../components/DialogHost';
import { instituteCountryCode } from '../lib/localisation';
import { useToast } from '../lib/toast';

// How a login OTP can be delivered by default in a country.
const OTP_MODES = ['SMS', 'WHATSAPP'];
const EDITOR_TITLES = {
  versions: 'Edit Version Policy',
  country: 'Login Country',
  slider: 'Home Screen Slider',
};

/* ── Preparation journeys ─────────────────────────────────────────────── */
const JOURNEY_STATUSES = ['Active', 'Completed'];
const JOURNEY_TYPES = Object.keys(JOURNEY_CODES);
const JOURNEY_NICKNAMES = { IAT: 'IISER', NEST: 'NISER' };

function formatExamDate(iso) {
  if (!iso) return '—';
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  return `${dd}-${mm}-${d.getFullYear()}`;
}

function formatExamMonth(iso) {
  if (!iso) return '—';
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  const month = d.toLocaleString('en-US', { month: 'long' });
  return `${month}, ${d.getFullYear()}`;
}

export default function MobileAppSettingsPage() {
  const showToast = useToast();

  // App startup metadata (GET /public/app/metadata): version policy, home
  // screen sliders and login countries. Changing them needs appSettings.edit.
  const [metadata, setMetadata] = useState(null);
  const [metaLoading, setMetaLoading] = useState(true);
  const [metaError, setMetaError] = useState('');
  const [sliderIndex, setSliderIndex] = useState(0);

  const loadMetadata = useCallback(async () => {
    setMetaLoading(true);
    setMetaError('');
    try {
      setMetadata(await getAppMetadata());
    } catch (err) {
      const message = apiErrorMessage(err, 'Could not load the app metadata.');
      setMetadata(null);
      setMetaError(message);
      showToast('error', 'Failed to Load App Metadata', message);
    } finally {
      setMetaLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { loadMetadata(); }, [loadMetadata]);

  const versions = metadata?.versions || null;
  const sliders = metadata?.sliders || [];
  const loginCountries = metadata?.login?.supportedCountries || [];
  const pinLogin = metadata?.login?.enablePinLogin ?? null;

  /* ── Editing the app metadata ── */
  const { can } = usePermission();
  const canEditSettings = can(PERMS.APP_SETTINGS_EDIT) && !metaLoading && !metaError && metadata !== null;
  // Preparation journeys have their own permissions: without the view one the
  // section is not shown and its list is never requested.
  const canViewJourneys = can(PERMS.PREPARATION_JOURNEY_VIEW);
  const canEditJourneys = canViewJourneys && can(PERMS.PREPARATION_JOURNEY_EDIT);
  /* ── Maintenance mode ── */
  // The students app's switch is a block of the app metadata. The PYQ app's is
  // kept on that app's own server, read and switched through the admin API
  // (appSettings.edit): { loading, enabled (null = not known), error }.
  const canSwitchMaintenance = can(PERMS.APP_SETTINGS_EDIT);
  const studentsMaintenance = metadata?.maintenance?.enabled ?? null;
  const [pyqMaintenance, setPyqMaintenanceState] = useState({ loading: true, enabled: null, error: '' });
  const [maintenanceSaving, setMaintenanceSaving] = useState('');

  const loadPyqMaintenance = useCallback(async () => {
    setPyqMaintenanceState({ loading: true, enabled: null, error: '' });
    try {
      const state = await getPyqMaintenance();
      setPyqMaintenanceState({ loading: false, enabled: state.enabled, error: '' });
    } catch (err) {
      setPyqMaintenanceState({ loading: false, enabled: null, error: apiErrorMessage(err, 'Could not read the PYQ app\'s maintenance mode.') });
    }
  }, []);

  useEffect(() => { if (canSwitchMaintenance) loadPyqMaintenance(); }, [canSwitchMaintenance, loadPyqMaintenance]);

  // app: 'students' | 'pyq'. Asks first: switching it on locks every user out.
  async function toggleMaintenance(app) {
    const name = app === 'students' ? 'Crispr Students App' : 'Crispr PYQ App';
    const enable = (app === 'students' ? studentsMaintenance : pyqMaintenance.enabled) !== true;
    if (maintenanceSaving || metaSaving) return;
    const confirmed = await confirmDialog({
      title: enable ? `Put the ${name} under maintenance` : `End maintenance of the ${name}`,
      message: enable
        ? `Everyone who opens the ${name} will see a maintenance page and will not be able to use the app until you switch this off.`
        : `Users will be able to use the ${name} again.`,
      confirmLabel: enable ? 'Switch On' : 'Switch Off',
      danger: enable,
    });
    if (!confirmed) return;
    const done = `The ${name} is ${enable ? 'now under maintenance' : 'open to users again'}.`;
    setMaintenanceSaving(app);
    try {
      if (app === 'students') {
        await saveBlocks({ maintenance: { enabled: enable } }, enable ? 'Maintenance Mode On' : 'Maintenance Mode Off', done);
      } else {
        const state = await setPyqMaintenance(enable);
        setPyqMaintenanceState({ loading: false, enabled: state.enabled, error: '' });
        showToast('success', enable ? 'Maintenance Mode On' : 'Maintenance Mode Off', done);
      }
    } catch (err) {
      showToast('error', 'Could Not Switch', apiErrorMessage(err, 'The maintenance mode could not be changed.'));
    } finally {
      setMaintenanceSaving('');
    }
  }

  // The open editor: { kind: 'versions' | 'country' | 'slider', index (null = new), draft }.
  const [editor, setEditor] = useState(null);
  const [metaSaving, setMetaSaving] = useState(false);

  // Send the changed blocks; the API answers with the metadata as saved.
  async function saveBlocks(blocks, title, message) {
    if (metaSaving) return false;
    setMetaSaving(true);
    try {
      setMetadata(await saveAppMetadata(blocks));
      showToast('success', title, message);
      setEditor(null);
      return true;
    } catch (err) {
      const { message: reason, fields } = apiError(err, 'The app settings could not be saved.');
      const firstField = fields ? Object.values(fields)[0] : null;
      showToast('error', 'Save Failed', (Array.isArray(firstField) ? firstField[0] : firstField) || reason);
      return false;
    } finally {
      setMetaSaving(false);
    }
  }

  const countryFields = (c) => ({ countryLabel: c.countryLabel || '', countryCode: c.countryCode || '', defaultOTPMode: c.defaultOTPMode || 'SMS', flag: c.flag || null });
  const sliderFields = (s) => ({ lineOne: s.lineOne || '', lineTwo: s.lineTwo || null, illustration: s.illustration || '' });
  const loginBlock = (countries, enablePinLogin = pinLogin !== false) => ({ login: { enablePinLogin, supportedCountries: countries.map(countryFields) } });
  // The list with the editor's draft put at its index, or added at the end.
  const withDraft = (list) => (editor.index === null ? [...list, editor.draft] : list.map((item, i) => (i === editor.index ? editor.draft : item)));
  const setDraft = (patch) => setEditor((current) => (current ? { ...current, draft: { ...current.draft, ...patch } } : current));

  function submitEditor(event) {
    event.preventDefault();
    if (!editor) return;
    const { kind, draft } = editor;
    if (kind === 'versions') {
      saveBlocks(
        { versions: { latest: draft.latest.trim(), minimumSupported: draft.minimumSupported.trim(), mandatoryUpdate: !!draft.mandatoryUpdate } },
        'Version Policy Saved', 'The app receives the new version policy on its next startup.',
      );
    } else if (kind === 'country') {
      saveBlocks(loginBlock(withDraft(loginCountries)), 'Login Countries Saved', `${draft.countryLabel} (${draft.countryCode}) has been saved.`);
    } else {
      saveBlocks({ sliders: withDraft(sliders).map(sliderFields) }, 'Sliders Saved', 'The home screen sliders have been updated.');
    }
  }

  async function removeCountry(index) {
    const country = loginCountries[index];
    const confirmed = await confirmDialog({
      title: 'Remove country',
      message: `Users will no longer be able to sign in with a ${country.countryLabel} (${country.countryCode}) number.`,
      confirmLabel: 'Remove',
      danger: true,
    });
    if (confirmed) saveBlocks(loginBlock(loginCountries.filter((_, i) => i !== index)), 'Country Removed', `${country.countryLabel} has been removed.`);
  }

  async function removeSlider(index) {
    const confirmed = await confirmDialog({
      title: 'Remove slider',
      message: `"${sliders[index].lineOne}" will be removed from the app's home screen slideshow.`,
      confirmLabel: 'Remove',
      danger: true,
    });
    if (confirmed) saveBlocks({ sliders: sliders.filter((_, i) => i !== index).map(sliderFields) }, 'Slider Removed', 'The slider has been removed.');
  }

  async function togglePinLogin() {
    const enable = pinLogin === false;
    const confirmed = await confirmDialog({
      title: enable ? 'Enable PIN login' : 'Disable PIN login',
      message: enable ? 'Users will be able to sign in to the app with their PIN.' : 'Users will sign in with a one-time passcode only.',
      confirmLabel: enable ? 'Enable' : 'Disable',
      danger: !enable,
    });
    if (confirmed) saveBlocks(loginBlock(loginCountries, enable), 'Login Methods Saved', `PIN login is now ${enable ? 'enabled' : 'disabled'}.`);
  }

  // Keep the active slide index within bounds when sliders change
  useEffect(() => {
    setSliderIndex((i) => Math.min(i, Math.max(0, sliders.length - 1)));
  }, [sliders.length]);

  const metaErrorState = (
    <div className="qar-empty-state" role="alert" style={{ border: 'none', background: 'transparent', textAlign: 'center', padding: '32px 20px' }}>
      <Icon className="ti ti-alert" />
      <h4>Could not load the app settings</h4>
      <p>{metaError}</p>
      <button type="button" className="wcm-btn wcm-btn-primary-custom" onClick={loadMetadata}>
        <Icon className="ti ti-reload" /> Retry
      </button>
    </div>
  );

  // Preparation Journeys
  const [journeys, setJourneys] = useState([]);
  const [journeysLoading, setJourneysLoading] = useState(true);
  const [journeysError, setJourneysError] = useState('');
  const [journeySaving, setJourneySaving] = useState(false);
  const [journeyFilter, setJourneyFilter] = useState('active'); // 'active' | 'all' | 'completed'
  const [showJourneyModal, setShowJourneyModal] = useState(false);
  const [journeyName, setJourneyName] = useState('');
  const [journeyYear, setJourneyYear] = useState('');
  const [journeyNick, setJourneyNick] = useState('');
  const [journeyExamDate, setJourneyExamDate] = useState('');
  const [journeyDatesUnsure, setJourneyDatesUnsure] = useState(false);
  const [journeyStatus, setJourneyStatus] = useState('Active');
  const [editingJourneyId, setEditingJourneyId] = useState(null);
  const [activeJourneyMenu, setActiveJourneyMenu] = useState(null);

  useEffect(() => {
    const close = () => { setActiveJourneyMenu(null); };
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, []);

  /* ── Preparation journeys ── */
  const loadJourneys = useCallback(async (filter) => {
    setJourneysLoading(true);
    setJourneysError('');
    try {
      const { data } = await PreparationJourneys.list(filter);
      setJourneys(Array.isArray(data) ? data : []);
    } catch (err) {
      setJourneys([]);
      setJourneysError(err.message || 'Please try again.');
    } finally {
      setJourneysLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { if (canViewJourneys) loadJourneys(journeyFilter); }, [canViewJourneys, journeyFilter, loadJourneys]);

  function openJourneyModal(journey = null) {
    setEditingJourneyId(journey ? journey.id : null);
    setJourneyName(journey ? journey.journey : JOURNEY_TYPES[0]);
    setJourneyYear(journey ? journey.year : '');
    setJourneyNick(journey ? journey.nickName : JOURNEY_NICKNAMES[JOURNEY_TYPES[0]]);
    setJourneyExamDate(journey ? journey.examDate : '');
    setJourneyDatesUnsure(journey ? !!journey.datesUnsure : false);
    setJourneyStatus(journey ? journey.status : 'Active');
    setShowJourneyModal(true);
  }

  async function handleJourneySubmit(event) {
    event.preventDefault();
    if (!journeyName.trim()) {
      showToast('error', 'Validation Error', 'Prep journey name is required.');
      return;
    }
    if (!journeyYear.trim()) {
      showToast('error', 'Validation Error', 'Year is required.');
      return;
    }
    if (!journeyExamDate) {
      showToast('error', 'Validation Error', 'Please select the date of exam.');
      return;
    }
    // One journey per exam and year (the server refuses a second one too; the
    // list on screen may be filtered, so it is the final check).
    const duplicate = journeys.find((j) => j.id !== editingJourneyId
      && j.journey === journeyName.trim() && String(j.year) === journeyYear.trim());
    if (duplicate) {
      showToast('error', 'Journey Already Exists', `${duplicate.journey} ${duplicate.year} is already in the list. Edit that journey instead of adding another.`);
      return;
    }
    const data = {
      journey: journeyName.trim(),
      year: journeyYear.trim(),
      examDate: journeyExamDate,
      datesUnsure: journeyDatesUnsure,
      status: journeyStatus,
    };
    setJourneySaving(true);
    try {
      if (editingJourneyId) {
        await PreparationJourneys.update(editingJourneyId, data);
        forgetPrepJourneys();
        showToast('success', 'Journey Updated', `${data.journey} ${data.year} has been updated.`);
      } else {
        await PreparationJourneys.create(data);
        forgetPrepJourneys();
        showToast('success', 'Journey Added', `${data.journey} ${data.year} has been added.`);
      }
      setShowJourneyModal(false);
      await loadJourneys(journeyFilter);
    } catch (err) {
      showToast('error', 'Save Failed', err.message || 'Could not save the preparation journey.');
    } finally {
      setJourneySaving(false);
    }
  }

  async function deleteJourney(journey) {
    const ok = await confirmDialog({
      title: 'Delete preparation journey',
      message: `Delete ${journey.journey} ${journey.year}? It is removed from the app's journey list.`,
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!ok) return;
    try {
      await PreparationJourneys.remove(journey.id);
      forgetPrepJourneys();
      showToast('success', 'Journey Removed', `${journey.journey} ${journey.year} has been removed.`);
      await loadJourneys(journeyFilter);
    } catch (err) {
      showToast('error', 'Delete Failed', err.message || 'Could not remove the preparation journey.');
    }
  }

  return (
    <section className="mobile-app-settings-page data-table-page">

      <style>{`
        .mobile-app-settings-page .mas-version-pill { display: inline-flex; align-items: center; gap: 6px; font-weight: 700; color: var(--brand-ink); font-size: 14px; }
        .mobile-app-settings-page .mas-badge { display: inline-flex; align-items: center; gap: 5px; padding: 4px 10px; border-radius: 999px; font-size: 12px; font-weight: 600; }
        .mobile-app-settings-page .mas-badge.yes { background: var(--rose-94); color: var(--rose-55); }
        .mobile-app-settings-page .mas-badge.no { background: var(--brand-50); color: var(--brand-ink); }
        .mobile-app-settings-page .mas-view-btn { background: none; border: 1px solid var(--brand-200); color: var(--brand-ink); padding: 5px 12px; border-radius: 6px; font-size: 12px; font-weight: 600; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; }
        .mobile-app-settings-page .mas-view-btn:hover { background: var(--brand-50); }
        .mobile-app-settings-page .mas-field { display: flex; flex-direction: column; gap: 8px; margin-bottom: 18px; }
        .mobile-app-settings-page .mas-field label { font-size: 13px; font-weight: 600; color: var(--ink-2); display: flex; align-items: center; gap: 6px; }
        .mobile-app-settings-page .mas-field label i { color: var(--brand-ink); }
        .mobile-app-settings-page .mas-input { width: 100%; min-height: 44px; padding: 10px 14px; border: 1px solid var(--line); border-radius: 8px; font-size: 14px; box-sizing: border-box; }
        .mobile-app-settings-page .mas-input:focus { outline: none; border-color: var(--brand-ink); box-shadow: 0 0 0 3px rgba(0,96,115,0.12); }
        .mobile-app-settings-page .mas-input-error { border-color: var(--rose-55); }
        .mobile-app-settings-page .mas-error-text { color: var(--rose-55); font-size: 12px; }
        .mobile-app-settings-page .mas-hint { color: #94a3b8; font-size: 12px; }
        .mobile-app-settings-page .static-field-label { display: block; font-size: 12px; font-weight: 600; color: var(--slate-48); margin-bottom: 8px; }
        .mobile-app-settings-page .mas-toggle { display: inline-flex; background: var(--panel-soft); border: 1px solid var(--line); border-radius: 8px; padding: 3px; gap: 3px; }
        .mobile-app-settings-page .mas-toggle button { border: none; background: transparent; padding: 8px 22px; border-radius: 6px; font-size: 13px; font-weight: 600; color: var(--slate-48); cursor: pointer; transition: all .15s ease; }
        .mobile-app-settings-page .mas-toggle button.active { background: #005f73; color: #fff; }
        .mobile-app-settings-page .mas-switch { display: inline-flex; align-items: center; gap: 12px; cursor: pointer; user-select: none; }
        .mobile-app-settings-page .mas-switch-track { position: relative; width: 44px; height: 24px; flex: none; background: var(--blue-87); border-radius: 999px; transition: background .15s ease; }
        .mobile-app-settings-page .mas-switch-track::after { content: ''; position: absolute; top: 2px; left: 2px; width: 20px; height: 20px; background: var(--panel); border-radius: 50%; box-shadow: 0 1px 2px rgba(0,0,0,.2); transition: transform .15s ease; }
        .mobile-app-settings-page .mas-switch.on .mas-switch-track { background: #005f73; }
        .mobile-app-settings-page .mas-switch.on .mas-switch-track::after { transform: translateX(20px); }
        .mobile-app-settings-page .mas-switch-label { font-size: 13px; font-weight: 600; color: var(--slate-48); }
        .mobile-app-settings-page .field-cell-inline { flex-direction: row; align-items: center; justify-content: space-between; }
        .mobile-app-settings-page .field-cell-inline .static-field-label { margin-bottom: 0; }
        .mobile-app-settings-page .mas-check-row { flex-direction: row; align-items: center; gap: 9px; cursor: pointer; user-select: none; }
        .mobile-app-settings-page .mas-check { width: 17px; height: 17px; flex: none; accent-color: #005f73; cursor: pointer; }
        .mobile-app-settings-page .mas-check-label { font-size: 13px; font-weight: 600; color: var(--ink-2); }
        .mobile-app-settings-page .mas-rte { border: 1px solid var(--line); border-radius: 8px; overflow: hidden; }
        .mobile-app-settings-page .mas-rte-toolbar { display: flex; gap: 2px; padding: 6px 8px; background: var(--surface-sunken); border-bottom: 1px solid var(--line); }
        .mobile-app-settings-page .mas-rte-toolbar button { width: 32px; height: 32px; border: none; background: transparent; border-radius: 6px; color: var(--blue-45); cursor: pointer; font-size: 15px; }
        .mobile-app-settings-page .mas-rte-toolbar button:hover { background: var(--line); color: var(--brand-ink); }
        .mobile-app-settings-page .mas-rte-area { min-height: 150px; max-height: 300px; overflow-y: auto; padding: 12px 14px; font-size: 14px; line-height: 1.6; color: var(--ink); }
        .mobile-app-settings-page .mas-rte-area:focus { outline: none; }
        .mobile-app-settings-page .mas-rte-area:empty:before { content: attr(data-placeholder); color: #94a3b8; }
        .mobile-app-settings-page .mas-summary-html { font-size: 14px; line-height: 1.7; color: var(--ink-2); }
        .mobile-app-settings-page .mas-summary-html ul, .mobile-app-settings-page .mas-summary-html ol { padding-left: 22px; }
        .mobile-app-settings-page .wcm-section-header { flex-wrap: wrap; gap: 10px; }
        .mobile-app-settings-page .wcm-section-title { display: inline-flex; align-items: center; }
        .mobile-app-settings-page .mas-section-sub { font-size: 12px; color: var(--muted); margin: 4px 0 0; }
        .mobile-app-settings-page .wcm-btn-primary-custom { display: inline-flex; align-items: center; gap: 6px; background: linear-gradient(135deg, #005f73 0%, #004a5a 100%); background-image: linear-gradient(135deg, #005f73 0%, #004a5a 100%); color: #fff; border: none; padding: 8px 20px; border-radius: 6px; font-weight: 600; }
        .mobile-app-settings-page .wcm-btn-primary-custom:hover { color: #fff; box-shadow: 0 4px 12px rgba(0,96,115,0.2); }
        .mobile-app-settings-page .mas-slider-thumb { width: 84px; height: 52px; border-radius: 8px; object-fit: cover; border: 1px solid var(--line); background: var(--panel-soft); }
        .mobile-app-settings-page .mas-carousel { display: flex; align-items: center; justify-content: center; gap: 18px; }
        .mobile-app-settings-page .mas-carousel-nav { width: 42px; height: 42px; border-radius: 50%; border: 1px solid var(--line); background: var(--panel); color: var(--brand-ink); font-size: 18px; cursor: pointer; flex-shrink: 0; display: inline-flex; align-items: center; justify-content: center; transition: all .15s ease; }
        .mobile-app-settings-page .mas-carousel-nav:hover:not(:disabled) { background: #005f73; color: #fff; border-color: #005f73; }
        .mobile-app-settings-page .mas-carousel-nav:disabled { opacity: .4; cursor: not-allowed; }
        .mobile-app-settings-page .mas-phone { width: 270px; background: #1e293b; border-radius: 34px; padding: 12px 12px 16px; box-shadow: 0 12px 34px rgba(15,23,42,0.28); position: relative; }
        .mobile-app-settings-page .mas-phone-notch { position: absolute; top: 12px; left: 50%; transform: translateX(-50%); width: 110px; height: 20px; background: #1e293b; border-bottom-left-radius: 14px; border-bottom-right-radius: 14px; z-index: 2; }
        .mobile-app-settings-page .mas-phone-screen { background: var(--panel); border-radius: 24px; padding: 34px 18px 18px; min-height: 360px; display: flex; flex-direction: column; }
        .mobile-app-settings-page .mas-slide-text { text-align: center; margin-bottom: 16px; }
        .mobile-app-settings-page .mas-slide-line1 { font-size: 18px; font-weight: 700; color: var(--ink); line-height: 1.3; }
        .mobile-app-settings-page .mas-slide-line2 { font-size: 13px; color: var(--muted); margin-top: 6px; line-height: 1.4; }
        .mobile-app-settings-page .mas-slide-image { flex: 1; border-radius: 14px; overflow: hidden; background: var(--panel-soft); display: flex; align-items: center; justify-content: center; min-height: 180px; }
        .mobile-app-settings-page .mas-slide-image img { width: 100%; height: 100%; object-fit: cover; }
        .mobile-app-settings-page .mas-slide-dots { display: flex; justify-content: center; gap: 7px; margin-top: 14px; }
        .mobile-app-settings-page .mas-dot { width: 7px; height: 7px; border-radius: 50%; border: none; background: var(--blue-87); padding: 0; cursor: pointer; transition: all .15s ease; }
        .mobile-app-settings-page .mas-dot.active { background: #005f73; width: 20px; border-radius: 4px; }
        .mobile-app-settings-page .mas-slide-actions { display: flex; justify-content: center; gap: 10px; margin-top: 14px; }
        .mobile-app-settings-page .mas-slide-action { display: inline-flex; align-items: center; gap: 6px; background: rgba(255,255,255,0.12); border: 1px solid rgba(255,255,255,0.25); color: #fff; padding: 6px 14px; border-radius: 8px; font-size: 12px; font-weight: 600; cursor: pointer; transition: all .15s ease; }
        .mobile-app-settings-page .mas-slide-action:hover { background: rgba(255,255,255,0.22); }
        .mobile-app-settings-page .mas-slide-action.danger:hover { background: #d1174a; border-color: #d1174a; }
        .mobile-app-settings-page .mas-cdn-link { color: var(--brand-ink); font-size: 12px; word-break: break-all; }
        .mobile-app-settings-page .mas-flag-thumb { width: 26px; height: 26px; border-radius: 50%; object-fit: cover; background: var(--panel-soft); flex-shrink: 0; }
        .mobile-app-settings-page .mas-row-strong { font-weight: 600; color: var(--ink); }
        .mobile-app-settings-page .mas-inline-select { padding: 6px 10px; border: 1px solid var(--line); border-radius: 6px; font-size: 13px; background: var(--panel); color: var(--ink-2); cursor: pointer; }
        .mobile-app-settings-page .mas-inline-select:focus { outline: none; border-color: var(--brand-ink); }
        .mobile-app-settings-page .mas-switch-wrap { display: inline-flex; align-items: center; gap: 9px; }
        .mobile-app-settings-page .mas-switch { position: relative; width: 40px; height: 22px; border-radius: 999px; border: none; background: var(--blue-87); cursor: pointer; padding: 0; transition: background .18s ease; flex-shrink: 0; }
        .mobile-app-settings-page .mas-switch.on { background: #146a62; }
        .mobile-app-settings-page .mas-switch .mas-switch-knob { position: absolute; top: 2px; left: 2px; width: 18px; height: 18px; border-radius: 50%; background: var(--panel); box-shadow: 0 1px 2px rgba(0,0,0,0.25); transition: transform .18s ease; }
        .mobile-app-settings-page .mas-switch.on .mas-switch-knob { transform: translateX(18px); }
        .mobile-app-settings-page .mas-switch-label { font-size: 12px; font-weight: 600; min-width: 56px; text-align: left; }
        .mobile-app-settings-page .mas-switch-label.on { color: var(--success); }
        .mobile-app-settings-page .mas-switch-label.off { color: #94a3b8; }
        .mobile-app-settings-page .mas-switch:disabled { opacity: .55; cursor: not-allowed; }
        .mobile-app-settings-page .mas-switch.danger.on { background: #d1174a; }
        .mobile-app-settings-page .mas-maint-row { display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap; padding: 16px 20px; border-top: 1px solid var(--panel-soft); }
        .mobile-app-settings-page .mas-maint-name { font-size: 14px; font-weight: 700; color: var(--slate-28); display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
        .mobile-app-settings-page .mas-maint-note { font-size: 13px; color: var(--muted); margin-top: 4px; }
        .mobile-app-settings-page .mas-maint-note.error { color: var(--red-50); }
        .mobile-app-settings-page .mas-maint-link { background: none; border: none; padding: 0; margin-left: 8px; color: var(--brand-ink); font-weight: 600; font-size: 13px; cursor: pointer; text-decoration: underline; }
        .mobile-app-settings-page .mas-icon-btn { background: none; border: none; color: #94a3b8; cursor: pointer; font-size: 15px; padding: 4px; border-radius: 6px; }
        .mobile-app-settings-page .mas-icon-btn:hover { color: var(--rose-55); background: var(--rose-94); }
        .mobile-app-settings-page .mas-minver { position: relative; margin-left: auto; }
        .mobile-app-settings-page .mas-minver-btn { display: inline-flex; align-items: center; gap: 8px; height: 100%; min-height: 44px; background: var(--panel); border: 1px solid var(--line); border-radius: 8px; padding: 0 14px; font-size: 13px; font-weight: 600; color: var(--ink-2); cursor: pointer; transition: all .15s ease; }
        .mobile-app-settings-page .mas-minver-btn:hover, .mobile-app-settings-page .mas-minver-btn.open { border-color: var(--brand-ink); box-shadow: 0 0 0 3px rgba(0,96,115,0.12); }
        .mobile-app-settings-page .mas-minver-btn > i.ti-shield-check { color: var(--brand-ink); font-size: 16px; }
        .mobile-app-settings-page .mas-minver-label { color: var(--muted); font-weight: 600; }
        .mobile-app-settings-page .mas-minver-value { background: var(--brand-50); color: var(--brand-ink); padding: 3px 10px; border-radius: 999px; font-weight: 700; }
        .mobile-app-settings-page .mas-minver-menu { position: absolute; top: calc(100% + 6px); right: 0; min-width: 220px; background: var(--panel); border: 1px solid var(--line); border-radius: 10px; box-shadow: 0 12px 30px rgba(15,23,42,0.16); padding: 6px; z-index: 30; max-height: 280px; overflow-y: auto; }
        .mobile-app-settings-page .mas-minver-menu-head { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; color: #94a3b8; padding: 8px 10px 6px; }
        .mobile-app-settings-page .mas-minver-item { display: flex; align-items: center; gap: 8px; width: 100%; background: none; border: none; padding: 9px 10px; border-radius: 7px; font-size: 13px; font-weight: 600; color: var(--ink-2); cursor: pointer; text-align: left; }
        .mobile-app-settings-page .mas-minver-item i.ti-package { color: var(--brand-ink); }
        .mobile-app-settings-page .mas-minver-item:hover { background: var(--panel-soft); }
        .mobile-app-settings-page .mas-minver-item.active { background: var(--brand-50); }
        .mobile-app-settings-page .mas-status-badge { display: inline-flex; align-items: center; gap: 6px; padding: 4px 12px; border-radius: 999px; font-size: 12px; font-weight: 600; }
        .mobile-app-settings-page .mas-status-badge.active { background: var(--success-bg); color: var(--success); }
        .mobile-app-settings-page .mas-status-badge.completed { background: var(--line); color: var(--blue-45); }
        .mobile-app-settings-page .mas-status-badge i { font-size: 8px; }
        .mobile-app-settings-page .mas-jfilter-select { min-height: 44px; padding: 0 38px 0 14px; border: 1px solid var(--line); border-radius: 8px; font-size: 13px; font-weight: 600; color: var(--ink-2); background-color: var(--panel); cursor: pointer; appearance: none; background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='%23006073' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolyline points='6 9 12 15 18 9'/%3E%3C/svg%3E"); background-repeat: no-repeat; background-position: right 12px center; }
        .mobile-app-settings-page .mas-jfilter-select:focus { outline: none; border-color: var(--brand-ink); box-shadow: 0 0 0 3px rgba(0,96,115,0.12); }
        .mobile-app-settings-page .mas-checkbox { display: inline-flex; align-items: center; gap: 9px; font-size: 14px; font-weight: 600; color: var(--ink-2); cursor: pointer; }
        .mobile-app-settings-page .mas-checkbox input { width: 17px; height: 17px; accent-color: #005f73; cursor: pointer; }
      `}</style>

      <div className="page-header-section" style={{ flexWrap: 'wrap' }}>
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="fa fa-mobile" /></span>
          <div>
            <h2>Mobile App Settings</h2>
            <p>Version policy, maintenance mode, home screen sliders, login methods and preparation journeys of the mobile app.</p>
          </div>
        </div>
      </div>

      <div className="wcm-section-card">
      <div className="wcm-section-header">
        <div>
          <h2 className="wcm-section-title"><Icon className="ti ti-package" style={{ marginRight: '10px' }} />Published Versions</h2>
          <p className="mas-section-sub">The version policy the mobile app receives on startup.</p>
        </div>
        {canEditSettings && (
          <button type="button" className="wcm-btn wcm-btn-primary-custom" onClick={() => setEditor({ kind: 'versions', index: null, draft: { latest: versions?.latest || '', minimumSupported: versions?.minimumSupported || '', mandatoryUpdate: !!versions?.mandatoryUpdate } })}>
            <Icon className="ti ti-pencil" /> Edit Version Policy
          </button>
        )}
      </div>

      {metaLoading ? (
        <div style={{ padding: '20px' }}><div className="table-skeleton medium" /></div>
      ) : metaError ? metaErrorState : (
        <div className="filter-bar" style={{ flexWrap: 'wrap', gap: '10px' }}>
          <div className="mas-minver-btn" style={{ cursor: 'default' }} title="The newest version the app reports as available">
            <Icon className="ti ti-package" />
            <span className="mas-minver-label">Latest Version</span>
            <span className="mas-minver-value">{versions?.latest || '—'}</span>
          </div>
          <div className="mas-minver-btn" style={{ cursor: 'default' }} title="Users on a lower version will be asked to force update">
            <Icon className="ti ti-shield-check" />
            <span className="mas-minver-label">Minimum Supported Version</span>
            <span className="mas-minver-value">{versions?.minimumSupported || '—'}</span>
          </div>
          <div className="mas-minver-btn" style={{ cursor: 'default' }}>
            <span className="mas-minver-label">Mandatory Update</span>
            {versions?.mandatoryUpdate == null
              ? <span className="mas-minver-value">—</span>
              : versions.mandatoryUpdate
                ? <span className="mas-badge yes">Yes</span>
                : <span className="mas-badge no">No</span>}
          </div>
        </div>
      )}

      </div>

      {/* ── Maintenance Mode ── */}
      {canSwitchMaintenance && (
      <div className="wcm-section-card">
        <div className="wcm-section-header">
          <div>
            <h2 className="wcm-section-title"><Icon className="ti ti-settings" style={{ marginRight: '10px' }} />Maintenance Mode</h2>
            <p className="mas-section-sub">While an app is under maintenance, everyone who opens it sees a maintenance page and cannot use the app until this is switched off.</p>
          </div>
        </div>
        {[
          {
            app: 'students', name: 'Crispr Students App',
            loading: metaLoading, enabled: studentsMaintenance, error: metaError, retry: loadMetadata,
          },
          {
            app: 'pyq', name: 'Crispr PYQ App',
            loading: pyqMaintenance.loading, enabled: pyqMaintenance.enabled, error: pyqMaintenance.error, retry: loadPyqMaintenance,
          },
        ].map((row) => (
          <div className="mas-maint-row" key={row.app}>
            <div>
              <div className="mas-maint-name">
                {row.name}
                {row.enabled === true && <span className="mas-badge yes">Under maintenance</span>}
                {row.enabled === false && <span className="mas-badge no">Open to users</span>}
              </div>
              {row.loading ? (
                <div className="mas-maint-note">Checking…</div>
              ) : row.error ? (
                <div className="mas-maint-note error">
                  {row.error}
                  <button type="button" className="mas-maint-link" onClick={row.retry}>Retry</button>
                </div>
              ) : row.enabled === null ? (
                <div className="mas-maint-note error">This server does not report a maintenance mode for the app yet.</div>
              ) : (
                <div className="mas-maint-note">
                  {row.enabled ? 'Users see the maintenance page and cannot use the app.' : 'The app works as usual.'}
                </div>
              )}
            </div>
            <div className="mas-switch-wrap">
              <button
                type="button"
                role="switch"
                aria-checked={row.enabled === true}
                aria-label={`${row.name} maintenance mode`}
                className={`mas-switch danger${row.enabled === true ? ' on' : ''}`}
                disabled={row.loading || row.enabled === null || !!maintenanceSaving || metaSaving}
                onClick={() => toggleMaintenance(row.app)}
              >
                <span className="mas-switch-knob" />
              </button>
              <span className={`mas-switch-label ${row.enabled === true ? 'on' : 'off'}`} style={row.enabled === true ? { color: 'var(--rose-55)' } : undefined}>
                {maintenanceSaving === row.app ? 'Saving…' : row.enabled === true ? 'On' : 'Off'}
              </span>
            </div>
          </div>
        ))}
      </div>
      )}

      {/* ── App Home Screen Sliders ── */}
      <div className="wcm-section-card">
      <div className="wcm-section-header">
        <div>
          <h2 className="wcm-section-title"><Icon className="ti ti-layout-slider" style={{ marginRight: '10px' }} />App Home Screen Sliders</h2>
          <p className="mas-section-sub">Slides rendered in the home screen slideshow of the mobile app.</p>
        </div>
        {canEditSettings && (
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            {sliders.length > 0 && (
              <>
                <button type="button" className="wcm-btn" disabled={metaSaving} onClick={() => { const i = Math.min(sliderIndex, sliders.length - 1); setEditor({ kind: 'slider', index: i, draft: { ...sliders[i] } }); }}>
                  <Icon className="ti ti-pencil" /> Edit This Slide
                </button>
                <button type="button" className="wcm-btn" disabled={metaSaving} onClick={() => removeSlider(Math.min(sliderIndex, sliders.length - 1))}>
                  <Icon className="ti ti-trash" /> Remove This Slide
                </button>
              </>
            )}
            <button type="button" className="wcm-btn wcm-btn-primary-custom" disabled={metaSaving || sliders.length >= 10} title={sliders.length >= 10 ? 'The app shows at most 10 sliders' : undefined} onClick={() => setEditor({ kind: 'slider', index: null, draft: { lineOne: '', lineTwo: '', illustration: '' } })}>
              <Icon className="ti ti-plus" /> Add Slider
            </button>
          </div>
        )}
      </div>
      <div style={{ padding: '28px 20px' }}>
        {metaLoading ? (
          <div className="table-skeleton medium" />
        ) : metaError ? metaErrorState : sliders.length > 0 ? (() => {
          const idx = Math.min(sliderIndex, sliders.length - 1);
          const s = sliders[idx];
          return (
            <div className="mas-carousel">
              <button
                type="button"
                className="mas-carousel-nav"
                disabled={sliders.length <= 1}
                onClick={() => setSliderIndex((i) => (i - 1 + sliders.length) % sliders.length)}
                aria-label="Previous slide"
              >
                <Icon className="ti ti-angle-left" />
              </button>

              <div className="mas-phone">
                <div className="mas-phone-notch" />
                <div className="mas-phone-screen">
                  <div className="mas-slide-text">
                    <div className="mas-slide-line1">{s.lineOne}</div>
                    {s.lineTwo ? <div className="mas-slide-line2">{s.lineTwo}</div> : null}
                  </div>
                  <div className="mas-slide-image">
                    {s.illustration
                      ? <img key={s.illustration} src={s.illustration} alt={s.lineOne} onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }} />
                      : null}
                  </div>
                  <div className="mas-slide-dots">
                    {sliders.map((sl, i) => (
                      <button
                        key={`${sl.order}-${i}`}
                        type="button"
                        className={`mas-dot ${i === idx ? 'active' : ''}`}
                        onClick={() => setSliderIndex(i)}
                        aria-label={`Go to slide ${i + 1}`}
                      />
                    ))}
                  </div>
                </div>
              </div>

              <button
                type="button"
                className="mas-carousel-nav"
                disabled={sliders.length <= 1}
                onClick={() => setSliderIndex((i) => (i + 1) % sliders.length)}
                aria-label="Next slide"
              >
                <Icon className="ti ti-angle-right" />
              </button>
            </div>
          );
        })() : (
          <div className="qar-empty-state" style={{ border: 'none', background: 'transparent' }}>
            <Icon className="ti ti-image" />
            <h4>No sliders configured</h4>
            <p>The app metadata has no home screen sliders.</p>
          </div>
        )}
      </div>
      </div>

      {/* ── Login Methods ── */}
      <div className="wcm-section-card">
      <div className="wcm-section-header">
        <div>
          <h2 className="wcm-section-title"><Icon className="ti ti-world" style={{ marginRight: '10px' }} />Login Methods</h2>
          <p className="mas-section-sub">Country codes supported by the app and their default OTP delivery mode.</p>
        </div>
        {canEditSettings && (
          <button type="button" className="wcm-btn wcm-btn-primary-custom" disabled={metaSaving} onClick={() => setEditor({ kind: 'country', index: null, draft: { countryLabel: '', countryCode: loginCountries.some((c) => c.countryCode === `+${instituteCountryCode()}`) ? '+' : `+${instituteCountryCode()}`, defaultOTPMode: 'SMS', flag: '' } })}>
            <Icon className="ti ti-plus" /> Add Country
          </button>
        )}
      </div>
      {metaLoading ? (
        <div style={{ padding: '20px' }}><div className="table-skeleton medium" /></div>
      ) : metaError ? metaErrorState : (
      <>
      <div className="filter-bar">
        <div className="mas-minver-btn" style={{ cursor: 'default' }}>
          <Icon className="ti ti-shield-check" />
          <span className="mas-minver-label">PIN Login</span>
          <span className="mas-minver-value">{pinLogin == null ? '—' : pinLogin ? 'Enabled' : 'Disabled'}</span>
        </div>
        {canEditSettings && pinLogin != null && (
          <button type="button" className="wcm-btn" disabled={metaSaving} onClick={togglePinLogin}>
            {pinLogin ? 'Disable PIN Login' : 'Enable PIN Login'}
          </button>
        )}
      </div>
      <div className="students-table-container">
        <table className="students-table">
          <thead>
            <tr>
              <th>Country Name</th>
              <th>Country Code</th>
              <th>Default OTP Mode</th>
              {canEditSettings && <th style={{ width: 64 }} aria-label="Actions" />}
            </tr>
          </thead>
          <tbody>
            {loginCountries.length > 0 ? loginCountries.map((m, i) => (
              <tr key={`${m.countryCode}-${i}`}>
                <td>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '10px' }}>
                    {m.flag
                      ? <img className="mas-flag-thumb" src={m.flag} alt={`${m.countryLabel} flag`} onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }} />
                      : <span className="mas-flag-thumb" />}
                    <span className="mas-row-strong">{m.countryLabel || '—'}</span>
                  </span>
                </td>
                <td>{m.countryCode || '—'}</td>
                <td>{m.defaultOTPMode || '—'}</td>
                {canEditSettings && (
                  <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                    <ActionMenu label="Country actions" disabled={metaSaving} items={[
                      { icon: 'ti-pencil', label: 'Edit', onClick: () => setEditor({ kind: 'country', index: i, draft: { ...m } }) },
                      { icon: 'ti-trash', label: 'Remove', danger: true, disabled: loginCountries.length <= 1, title: loginCountries.length <= 1 ? 'The app needs at least one country to sign users in' : undefined, onClick: () => removeCountry(i) },
                    ]} />
                  </td>
                )}
              </tr>
            )) : (
              <tr>
                <td colSpan={canEditSettings ? 4 : 3} style={{ textAlign: 'center', padding: '40px' }}>
                  <div className="qar-empty-state" style={{ border: 'none', background: 'transparent' }}>
                    <Icon className="ti ti-world" />
                    <h4>No login methods</h4>
                    <p>The app metadata lists no supported countries.</p>
                  </div>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      </>
      )}
      </div>

      {/* ── Preparation Journeys ── */}
      {canViewJourneys && (
      <div className="wcm-section-card">
      <div className="wcm-section-header">
        <div>
          <h2 className="wcm-section-title"><Icon className="ti ti-rocket" style={{ marginRight: '10px' }} />Preparation Journeys</h2>
          <p className="mas-section-sub">Exam preparation tracks offered in the app, with their target exam dates.</p>
        </div>
        {canEditJourneys && (
          <button type="button" className="wcm-btn wcm-btn-primary-custom" onClick={() => openJourneyModal()}>
            <Icon className="ti ti-plus" /> Add Journey
          </button>
        )}
      </div>

      <div className="filter-bar">
        <Select
          className="mas-jfilter-select"
          value={journeyFilter}
          onChange={(e) => setJourneyFilter(e.target.value)}
          aria-label="Filter preparation journeys"
        >
          <option value="active">Show Active Only</option>
          <option value="all">Show All</option>
          <option value="completed">Show Completed Only</option>
        </Select>
      </div>

      <div className="students-table-container">
        <table className={`students-table ${journeysLoading ? 'thead-loading' : ''}`}>
          <thead>
            <tr>
              <th>Prep Journey</th>
              <th>Year</th>
              <th>Nick Name</th>
              <th>Date of Exam</th>
              <th style={{ textAlign: 'center' }}>Status</th>
              {canEditJourneys && <th style={{ width: '60px', textAlign: 'center' }} aria-label="Actions" />}
            </tr>
          </thead>
          {journeysLoading ? (
          <tbody>
            {Array.from({ length: 5 }, (_, i) => (
              <tr key={`jsk-${i}`}>
                {Array.from({ length: canEditJourneys ? 6 : 5 }, (_, k) => (
                  <td key={k}><div className="table-skeleton medium" /></td>
                ))}
              </tr>
            ))}
          </tbody>
          ) : (
          <tbody>
            {journeys.length > 0 ? journeys.map((j) => (
              <tr key={j.id}>
                <td><span className="mas-row-strong">{j.journey}</span></td>
                <td>{j.year}</td>
                <td>{j.nickName || '—'}</td>
                <td>{j.datesUnsure ? formatExamMonth(j.examDate) : formatExamDate(j.examDate)}</td>
                <td style={{ textAlign: 'center' }}>
                  <span className={`mas-status-badge ${j.status === 'Active' ? 'active' : 'completed'}`}>
                    <Icon className="ti ti-circle-filled" /> {j.status}
                  </span>
                </td>
                {canEditJourneys && (
                <td style={{ textAlign: 'center' }}>
                  <div className="kebab-menu-container">
                    <button aria-label="Row actions" aria-haspopup="menu" type="button" className="kebab-button" onClick={(e) => { e.stopPropagation(); setActiveJourneyMenu(activeJourneyMenu === j.id ? null : j.id); }}>
                      <Icon className="ti ti-more-alt" />
                    </button>
                    <div className={`kebab-dropdown ${activeJourneyMenu === j.id ? 'active' : ''}`} onClick={(e) => e.stopPropagation()}>
                      <button type="button" className="kebab-dropdown-item" onClick={() => { openJourneyModal(j); setActiveJourneyMenu(null); }}><Icon className="ti ti-pencil" /> Edit</button>
                      <button type="button" className="kebab-dropdown-item delete-action" onClick={() => { deleteJourney(j); setActiveJourneyMenu(null); }}><Icon className="ti ti-trash" /> Delete</button>
                    </div>
                  </div>
                </td>
                )}
              </tr>
            )) : (
              <tr>
                <td colSpan={canEditJourneys ? 6 : 5} style={{ textAlign: 'center', padding: '40px' }}>
                  {journeysError ? (
                    <StateBlock error title="Could not load the preparation journeys" onRetry={() => loadJourneys(journeyFilter)}>{journeysError}</StateBlock>
                  ) : <div className="qar-empty-state">
                    <Icon className="ti ti-rocket" />
                    <h4>No preparation journeys</h4>
                    <p>{journeyFilter === 'completed' ? 'No completed journeys yet.' : !canEditJourneys ? 'No preparation journeys to show.' : journeyFilter === 'active' ? 'No active journeys. Add one to get started.' : 'Add a preparation journey to get started.'}</p>
                  </div>}
                </td>
              </tr>
            )}
          </tbody>
          )}
        </table>
      </div>
      </div>
      )}

      {/* ── App metadata editor (version policy / login country / slider) ── */}
      {editor && (
        <div className="crispr-modal-backdrop active" onMouseDown={(e) => { if (e.target === e.currentTarget && !metaSaving) setEditor(null); }}>
          <div className="crispr-modal-dialog" style={{ maxWidth: 560 }}>
            <div className="crispr-modal-header">
              <h3><Icon className="ti ti-mobile" /> {editor.kind === 'versions' ? EDITOR_TITLES.versions : `${editor.index === null ? 'Add' : 'Edit'} ${EDITOR_TITLES[editor.kind]}`}</h3>
              <button type="button" className="crispr-modal-close" onClick={() => setEditor(null)} disabled={metaSaving}><Icon className="ti ti-close" /></button>
            </div>
            <form onSubmit={submitEditor}>
              <div className="crispr-modal-body">
                {editor.kind === 'versions' && (
                  <>
                    <div className="form-row">
                      <div className="form-group">
                        <label>Latest Version <span className="required">*</span></label>
                        <input type="text" className="form-input" required pattern="\d{1,4}(\.\d{1,4}){1,3}" title="A version looks like 1.4 or 2.10.3" placeholder="2.4.0" value={editor.draft.latest} onChange={(e) => setDraft({ latest: e.target.value })} />
                      </div>
                      <div className="form-group">
                        <label>Minimum Supported Version <span className="required">*</span></label>
                        <input type="text" className="form-input" required pattern="\d{1,4}(\.\d{1,4}){1,3}" title="A version looks like 1.4 or 2.10.3" placeholder="2.1.0" value={editor.draft.minimumSupported} onChange={(e) => setDraft({ minimumSupported: e.target.value })} />
                      </div>
                    </div>
                    <div className="form-row full">
                      <div className="form-group">
                        <label className="mas-checkbox">
                          <input type="checkbox" checked={!!editor.draft.mandatoryUpdate} onChange={(e) => setDraft({ mandatoryUpdate: e.target.checked })} />
                          <span>Mandatory Update</span>
                        </label>
                        <small style={{ color: '#94a3b8', fontSize: '12px', display: 'block', marginTop: '6px' }}>When enabled, users on a version below the minimum must update before they can use the app.</small>
                      </div>
                    </div>
                  </>
                )}
                {editor.kind === 'country' && (
                  <>
                    <div className="form-row">
                      <div className="form-group">
                        <label>Country Name <span className="required">*</span></label>
                        <input type="text" className="form-input" required maxLength={60} placeholder="Country name" value={editor.draft.countryLabel || ''} onChange={(e) => setDraft({ countryLabel: e.target.value })} />
                      </div>
                      <div className="form-group">
                        <label>Country Code <span className="required">*</span></label>
                        <input type="text" className="form-input" required pattern="\+\d{1,4}" title={`A country code looks like +${instituteCountryCode()}`} placeholder={`+${instituteCountryCode()}`} value={editor.draft.countryCode || ''} onChange={(e) => setDraft({ countryCode: e.target.value.trim() })} />
                      </div>
                    </div>
                    <div className="form-row">
                      <div className="form-group">
                        <label>Default OTP Mode <span className="required">*</span></label>
                        <Select className="form-select" value={editor.draft.defaultOTPMode || 'SMS'} onChange={(e) => setDraft({ defaultOTPMode: e.target.value })}>
                          {[...new Set([...OTP_MODES, editor.draft.defaultOTPMode || 'SMS'])].map((mode) => <option key={mode} value={mode}>{mode}</option>)}
                        </Select>
                      </div>
                      <div className="form-group">
                        <label>Flag Image URL</label>
                        <input type="url" className="form-input" maxLength={500} pattern="https://.*" title="An https:// address" placeholder="https://…/flag.png" value={editor.draft.flag || ''} onChange={(e) => setDraft({ flag: e.target.value.trim() })} />
                      </div>
                    </div>
                  </>
                )}
                {editor.kind === 'slider' && (
                  <>
                    <div className="form-row full">
                      <div className="form-group">
                        <label>First Line <span className="required">*</span></label>
                        <input type="text" className="form-input" required maxLength={80} value={editor.draft.lineOne || ''} onChange={(e) => setDraft({ lineOne: e.target.value })} />
                      </div>
                    </div>
                    <div className="form-row full">
                      <div className="form-group">
                        <label>Second Line</label>
                        <input type="text" className="form-input" maxLength={160} value={editor.draft.lineTwo || ''} onChange={(e) => setDraft({ lineTwo: e.target.value })} />
                      </div>
                    </div>
                    <div className="form-row full">
                      <div className="form-group">
                        <label>Illustration URL <span className="required">*</span></label>
                        <input type="url" className="form-input" required maxLength={500} pattern="https://.*" title="An https:// address" placeholder="https://…/slide.png" value={editor.draft.illustration || ''} onChange={(e) => setDraft({ illustration: e.target.value.trim() })} />
                        <small style={{ color: '#94a3b8', fontSize: '12px', display: 'block', marginTop: '6px' }}>The address of an image the app can load.</small>
                      </div>
                    </div>
                  </>
                )}
              </div>
              <div className="crispr-modal-footer">
                <button type="button" className="btn btn-default" onClick={() => setEditor(null)} disabled={metaSaving}>Cancel</button>
                <button type="submit" className="btn btn-success" disabled={metaSaving}>
                  <Icon className={`ti ${metaSaving ? 'ti-reload' : 'ti-check'}`} /> {metaSaving ? 'Saving…' : 'Save'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Add / Edit Journey Modal ── */}
      {showJourneyModal && (
        <div className="crispr-modal-backdrop active" onMouseDown={(e) => { if (e.target === e.currentTarget) setShowJourneyModal(false); }}>
          <div className="crispr-modal-dialog" style={{ maxWidth: 560 }}>
            <div className="crispr-modal-header">
              <h3><Icon className="ti ti-rocket" /> {editingJourneyId ? 'Edit Preparation Journey' : 'Add Preparation Journey'}</h3>
              <button type="button" className="crispr-modal-close" onClick={() => setShowJourneyModal(false)}><Icon className="ti ti-close" /></button>
            </div>
            <form onSubmit={handleJourneySubmit}>
              <div className="crispr-modal-body">
                <div className="form-row">
                  <div className="form-group">
                    <label>Prep Journey <span className="required">*</span></label>
                    <Select
                      className="form-select"
                      value={journeyName}
                      onChange={(e) => { setJourneyName(e.target.value); setJourneyNick(JOURNEY_NICKNAMES[e.target.value] || ''); }}
                    >
                      {JOURNEY_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                    </Select>
                  </div>
                  <div className="form-group">
                    <label>Year <span className="required">*</span></label>
                    <input type="text" className="form-input" value={journeyYear} onChange={(e) => setJourneyYear(e.target.value)} placeholder="2026" />
                  </div>
                </div>
                <div className="form-row">
                  <div className="form-group">
                    <label>Nick Name</label>
                    <input type="text" className="form-input" value={journeyNick} placeholder="IISER" disabled readOnly />
                  </div>
                  <div className="form-group">
                    <label>Date of Exam <span className="required">*</span></label>
                    <DateInput type="date" className="form-input" value={journeyExamDate} onChange={(e) => setJourneyExamDate(e.target.value)} />
                  </div>
                </div>
                <div className="form-row full">
                  <div className="form-group">
                    <label className="mas-checkbox">
                      <input type="checkbox" checked={journeyDatesUnsure} onChange={(e) => setJourneyDatesUnsure(e.target.checked)} />
                      <span>Dates Unsure</span>
                    </label>
                    <small style={{ color: '#94a3b8', fontSize: '12px', display: 'block', marginTop: '6px' }}>When enabled, only the exam month is shown in the table (e.g. June, 2027).</small>
                  </div>
                </div>
                <div className="form-row full">
                  <div className="form-group">
                    <label>Status</label>
                    <div className="mas-toggle" role="group">
                      {JOURNEY_STATUSES.map((s) => (
                        <button key={s} type="button" className={journeyStatus === s ? 'active' : ''} onClick={() => setJourneyStatus(s)}>{s}</button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
              <div className="crispr-modal-footer">
                <button type="button" className="btn btn-default" onClick={() => setShowJourneyModal(false)} disabled={journeySaving}>Cancel</button>
                <button type="submit" className="btn btn-success" disabled={journeySaving}>
                  <Icon className={`ti ${journeySaving ? 'ti-reload' : 'ti-check'}`} /> {journeySaving ? 'Saving…' : (editingJourneyId ? 'Save Changes' : 'Add Journey')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
