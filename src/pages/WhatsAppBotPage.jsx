import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { apiError, apiErrorMessage, apiFieldErrors } from '../lib/api';
import {
  ADMIN_ROLES, MATCH_MODES, NEXT_ACTIONS, REPLY_TYPES, RESOURCE_TYPES,
  applyBotRuleSet, createBotAdminNumber, createBotOption, createBotResource, createBotRuleSet,
  deleteBotAdminNumber, deleteBotOption, deleteBotResource, deleteBotRuleSet,
  getBotConfig, listBotAdminNumbers, listBotLogs, listBotOptions, listBotResources, listBotRuleSets,
  nextActionLabel, renameBotRuleSet, reorderBotOptions, replyTypeLabel, saveBotConfig,
  updateBotAdminNumber, updateBotOption, updateBotResource,
} from '../lib/whatsappBotApi';
import useDebouncedValue from '../hooks/useDebouncedValue';
import { usePermission } from '../lib/userStore';
import { PERMS } from '../lib/permissions';
import { confirmDialog } from '../components/DialogHost';
import FilterDropdown from '../components/FilterDropdown';
import Icon from '../components/Icon';
import Select from '../components/Select';
import PhoneField from '../components/PhoneField';
import { codeDigits, codeKey, formatPhone, mobileProblem, phonePayload } from '../lib/phone';
import { formatInstitute } from '../lib/instituteTime';
import './WhatsAppBotPage.css';
import { useToast } from '../lib/toast';

const TABS = [
  { key: 'settings', label: 'Settings', icon: 'ti-settings' },
  { key: 'menu', label: 'Menu & Rules', icon: 'ti-list' },
  { key: 'admins', label: 'Admin Numbers', icon: 'ti-shield' },
  { key: 'resources', label: 'Resources', icon: 'ti-folder' },
  { key: 'logs', label: 'Logs', icon: 'ti-receipt' },
];

const MESSAGE_FIELDS = [
  { key: 'welcomeMessage', label: 'Welcome message', help: 'Sent with the menu on someone’s first message, and whenever they send a menu word (below).' },
  { key: 'fallbackMessage', label: 'Fallback message', help: 'Sent with the menu when the bot does not recognise what was typed.' },
  { key: 'menuAgainMessage', label: 'Menu-again message', help: 'Sent above the menu after an option whose next step is “Show the menu again”.' },
  { key: 'connectMessage', label: 'Connect message', help: 'Sent when someone chooses a “Connect with a member” option that has no reply of its own.' },
  { key: 'connectAckMessage', label: 'Ticket acknowledgement', optional: true, help: 'Sent once, when their first message to the team opens a ticket. Leave empty to send nothing.' },
  { key: 'leadNamePrompt', label: 'Name prompt', help: 'Asked before a lead-capture option sends its reply.' },
  { key: 'pausedMessage', label: 'Paused message', help: 'The only reply while the bot is paused.' },
];

const LOG_POOLS = [{ value: '', label: 'Public & Admin' }, { value: 'public', label: 'Public' }, { value: 'admin', label: 'Admin' }];
const LOG_KINDS = [
  { value: '', label: 'All messages' },
  { value: 'user', label: 'From the public' },
  { value: 'admin', label: 'From admins' },
  { value: 'bot', label: 'Bot reply' },
  { value: 'human', label: 'Human reply' },
];
const KIND_LABEL = { user: 'Public message', admin: 'Admin message', bot: 'Bot reply', human: 'Human reply' };
const MAX_PAGE_BUTTONS = 5;

function pageNumbers(current, total) {
  const end = Math.min(total, Math.max(1, current - Math.floor(MAX_PAGE_BUTTONS / 2)) + MAX_PAGE_BUTTONS - 1);
  const start = Math.max(1, end - MAX_PAGE_BUTTONS + 1);
  return Array.from({ length: end - start + 1 }, (_, index) => start + index);
}

function formatTime(seconds) {
  if (!seconds) return '—';
  return formatInstitute(seconds, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' });
}

// A message as the person receives it: {name} and {bot} filled in.
const phrase = (text, botName) => String(text || '').replaceAll('{name}', 'Asha').replaceAll('{bot}', botName || 'the bot');

function Switch({ checked, onChange, disabled, label }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} className={`wb-switch${checked ? ' on' : ''}`} disabled={disabled} onClick={() => onChange(!checked)}>
      <span className="wb-switch-track" />
      <span className="wb-switch-label">{checked ? 'On' : 'Off'}</span>
    </button>
  );
}

function Field({ label, help, error, optional, children }) {
  return (
    <label className={`wb-field${error ? ' has-error' : ''}`}>
      <span className="wb-field-label">{label}{optional ? <em>optional</em> : null}</span>
      {children}
      {error ? <span className="wb-field-error">{error}</span> : null}
      {help && !error ? <span className="wb-field-help">{help}</span> : null}
    </label>
  );
}

// Words typed one at a time: Enter or a comma adds the word, Backspace on an empty box removes the last.
function KeywordInput({ value, onChange, disabled, placeholder }) {
  const [draft, setDraft] = useState('');
  const add = (raw) => {
    const words = raw.split(',').map((word) => word.trim().toLowerCase().replace(/\s+/g, ' ')).filter(Boolean);
    if (words.length) onChange([...new Set([...value, ...words])]);
    setDraft('');
  };
  return (
    <div className={`wb-keywords${disabled ? ' is-disabled' : ''}`}>
      {value.map((word) => (
        <span className="wb-chip" key={word}>
          {word}
          {!disabled ? <button type="button" onClick={() => onChange(value.filter((other) => other !== word))} aria-label={`Remove ${word}`}><Icon className="ti ti-close" /></button> : null}
        </span>
      ))}
      <input
        type="text"
        value={draft}
        disabled={disabled}
        maxLength={40}
        placeholder={value.length ? '' : placeholder}
        onChange={(event) => (event.target.value.includes(',') ? add(event.target.value) : setDraft(event.target.value))}
        onKeyDown={(event) => {
          if (event.key === 'Enter') { event.preventDefault(); add(draft); }
          if (event.key === 'Backspace' && !draft && value.length) onChange(value.slice(0, -1));
        }}
        onBlur={() => draft.trim() && add(draft)}
        aria-label="Add a keyword"
      />
    </div>
  );
}

function Drawer({ title, icon, onClose, busy, onSubmit, submitLabel, children, error }) {
  return (
    <div className="legacy-modal-backdrop is-drawer active" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
      <div className="legacy-modal-dialog" role="dialog" aria-modal="true" aria-label={title}>
        <div className="legacy-modal-header">
          <h3><Icon className={`ti ${icon}`} /> {title}</h3>
          <button type="button" className="legacy-modal-close" onClick={onClose} disabled={busy} aria-label="Close"><Icon className="ti ti-close" /></button>
        </div>
        <form className="wb-form" onSubmit={(event) => { event.preventDefault(); onSubmit(); }} noValidate>
          <div className="legacy-modal-body">
            {children}
            {error ? <p className="wb-form-error" role="alert"><Icon className="ti ti-alert" /> {error}</p> : null}
          </div>
          <div className="legacy-modal-footer">
            <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={busy}>Cancel</button>
            <button type="submit" className="legacy-btn legacy-btn-success" disabled={busy}><Icon className="ti ti-check" /> {busy ? 'Saving…' : submitLabel}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

function LoadState({ loading = false, error, onRetry, what }) {
  if (loading) return <div className="wb-state"><Icon className="ti ti-reload wb-spin" /> Loading {what}…</div>;
  if (!error) return null;
  return (
    <div className="empty-state" role="alert">
      <Icon className="ti ti-alert" />
      <h3>Could not load {what}</h3>
      <p>{error}</p>
      <button type="button" className="legacy-btn legacy-btn-default" onClick={onRetry}><Icon className="ti ti-reload" /> Try Again</button>
    </div>
  );
}

// The standard kebab menu of a table row. An item is { icon, label, onClick, tone?, disabled?, title? }; falsy items are skipped.
function RowMenu({ id, label, menu, items }) {
  const shown = items.filter(Boolean);
  if (shown.length === 0) return null;
  const open = menu.openId === id;
  return (
    <div className="kebab-menu-container">
      <button type="button" className="kebab-button" aria-label={`Actions for ${label}`} aria-haspopup="menu" aria-expanded={open}
        onClick={(event) => { event.stopPropagation(); menu.setOpenId(open ? null : id); }}>
        <Icon className="ti ti-more-alt" />
      </button>
      <div className={`kebab-dropdown ${open ? 'active' : ''}`} role="menu">
        {shown.map((item) => (
          <button key={item.label} type="button" role="menuitem" className={`kebab-dropdown-item ${item.tone || ''}`} disabled={item.disabled} title={item.title}
            onClick={() => { menu.setOpenId(null); item.onClick(); }}>
            <Icon className={`ti ${item.icon}`} /> {item.label}
          </button>
        ))}
      </div>
    </div>
  );
}

// Which row's kebab menu is open; a click outside `ref` closes it.
function useRowMenu() {
  const [openId, setOpenId] = useState(null);
  const ref = useRef(null);
  useEffect(() => {
    const close = (event) => { if (ref.current && !ref.current.contains(event.target)) setOpenId(null); };
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, []);
  return { openId, setOpenId, ref };
}

// A table's loading state: its real header over skeleton rows.
function TableSkeleton({ columns, rows = 5 }) {
  return (
    <div className="students-table-container" aria-busy="true">
      <table className="students-table thead-loading">
        <thead><tr>{columns.map((column) => <th key={column}>{column}</th>)}</tr></thead>
        <tbody>
          {[...Array(rows)].map((_, row) => (
            <tr key={row}>{columns.map((column, cell) => <td key={column}><div className={`table-skeleton ${cell === 0 ? 'long' : 'medium'}`} /></td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Opens the tab's "add" drawer when the page header's button is pressed.
function useAddRequest(adding, onAddHandled, open) {
  const openRef = useRef(open);
  openRef.current = open;
  useEffect(() => {
    if (!adding) return;
    openRef.current();
    onAddHandled();
  }, [adding, onAddHandled]);
}

// Loads `fetcher()` on mount; `reload()` fetches again.
function useLoaded(fetcher, fallback) {
  const [state, setState] = useState({ loading: true, error: null, value: null });
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;
  const reload = useCallback(async ({ quiet = false } = {}) => {
    if (!quiet) setState((current) => ({ ...current, loading: true, error: null }));
    try {
      const value = await fetcherRef.current();
      setState({ loading: false, error: null, value });
    } catch (error) {
      setState((current) => ({ ...current, loading: false, error: apiErrorMessage(error, fallback) }));
    }
  }, [fallback]);
  useEffect(() => { reload(); }, [reload]);
  const setValue = useCallback((update) => setState((current) => ({ ...current, value: typeof update === 'function' ? update(current.value) : update })), []);
  return { ...state, reload, setValue };
}

/* ── Settings ─────────────────────────────────────────────────────────── */

function SettingsTab({ config, canEdit, onSaved, showToast }) {
  const [form, setForm] = useState(config.settings);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  useEffect(() => { setForm(config.settings); }, [config.settings]);

  const dirty = useMemo(() => JSON.stringify(form) !== JSON.stringify(config.settings), [form, config.settings]);
  const set = (key, value) => { setForm((current) => ({ ...current, [key]: value })); setErrors((current) => ({ ...current, [key]: '', form: '' })); };

  async function save() {
    if (saving) return;
    setSaving(true);
    setErrors({});
    try {
      onSaved(await saveBotConfig(form));
      showToast('success', 'Settings Saved', 'The bot uses them from the next message.');
    } catch (error) {
      const fields = apiFieldErrors(error);
      setErrors(Object.keys(fields).length ? fields : { form: apiError(error, 'The settings could not be saved.').message });
      showToast('error', 'Could Not Save', Object.keys(fields).length ? 'Check the highlighted fields.' : apiErrorMessage(error, 'The settings could not be saved.'));
    } finally {
      setSaving(false);
    }
  }

  async function copyCallback() {
    try {
      await navigator.clipboard.writeText(config.callbackUrl);
      showToast('success', 'Copied', 'The callback URL is on your clipboard.');
    } catch {
      showToast('error', 'Could Not Copy', 'Select the address and copy it by hand.');
    }
  }

  const { connection } = config;

  return (
    <form className="wb-form wb-settings" onSubmit={(event) => { event.preventDefault(); save(); }} noValidate>
      <section className="wcm-section-card">
        <div className="wcm-section-header">
          <div>
            <h2 className="wcm-section-title"><Icon className="ti ti-comments" /> Bot</h2>
            <p className="wb-section-sub">The number people message, and whether the bot is answering.</p>
          </div>
        </div>
        <div className="wb-grid">
          <Field label="Bot number" help="The WhatsApp number people message. It cannot be changed here.">
            <input type="text" value={config.botNumber} readOnly />
          </Field>
          <Field label="Bot name" error={errors.botName} help="Used wherever a message says {bot}.">
            <input type="text" maxLength={60} value={form.botName} disabled={!canEdit || saving} onChange={(event) => set('botName', event.target.value)} />
          </Field>
        </div>
        <div className="wb-toggle-row">
          <div>
            <strong>{form.active ? 'Bot is active' : 'Bot is paused'}</strong>
            <span>{form.active ? 'Messages are answered from the menu and rules.' : 'Every public message gets only the paused message. Admin commands still work.'}</span>
          </div>
          <Switch checked={form.active} disabled={!canEdit || saving} onChange={(value) => set('active', value)} label="Bot active" />
        </div>
        <Field label="Callback URL" help="For reference: the address Meta’s WhatsApp webhook calls. It is set in the Meta app, not here.">
          <div className="wb-copy">
            <input type="text" value={config.callbackUrl} readOnly />
            <button type="button" className="legacy-btn legacy-btn-default" onClick={copyCallback}><Icon className="ti ti-clipboard" /> Copy</button>
          </div>
        </Field>
        <ul className="wb-connection">
          <li className={connection.canReceive ? 'ok' : 'bad'}>
            <Icon className={`ti ${connection.canReceive ? 'ti-check' : 'ti-alert'}`} />
            {connection.canReceive ? 'The server can receive messages from WhatsApp.' : 'The server cannot receive messages yet: the webhook verify token and app secret are not set on the server.'}
          </li>
          <li className={connection.canSend ? 'ok' : 'bad'}>
            <Icon className={`ti ${connection.canSend ? 'ti-check' : 'ti-alert'}`} />
            {connection.canSend ? 'The server can send replies on WhatsApp.' : 'The server cannot send replies yet: the WhatsApp access token and phone number ID are not set on the server. Replies are logged as failed.'}
          </li>
        </ul>
      </section>

      <section className="wcm-section-card">
        <div className="wcm-section-header">
          <div>
            <h2 className="wcm-section-title"><Icon className="ti ti-comment-alt" /> Messages</h2>
            <p className="wb-section-sub">What the bot says, in its own words.</p>
          </div>
        </div>
        <p className="wb-card-lead">Write {'{name}'} for the person’s WhatsApp name and {'{bot}'} for the bot’s name. The numbered menu is added under the welcome, fallback and menu-again messages automatically.</p>
        {MESSAGE_FIELDS.map((field) => (
          <Field key={field.key} label={field.label} help={field.help} optional={field.optional} error={errors[field.key]}>
            <textarea rows={2} maxLength={1000} value={form[field.key]} disabled={!canEdit || saving} onChange={(event) => set(field.key, event.target.value)} />
          </Field>
        ))}
        <Field label="Menu words" help="A message that is, or starts with, one of these words gets the welcome message and menu. Press Enter after each word." error={errors.menuKeywords}>
          <KeywordInput value={form.menuKeywords} disabled={!canEdit || saving} onChange={(value) => set('menuKeywords', value)} placeholder="hi, hello, menu…" />
        </Field>
        <Field label="Silent words" optional help="A message that is exactly one of these gets no reply at all." error={errors.silentKeywords}>
          <KeywordInput value={form.silentKeywords} disabled={!canEdit || saving} onChange={(value) => set('silentKeywords', value)} placeholder="stop…" />
        </Field>
        <div className="wb-grid">
          <Field label="Menus are sent as" error={errors.menuStyle} help="A tap-list needs every option name to be 24 characters or fewer and at most 10 options; a menu that does not fit is sent as numbered text.">
            <Select value={form.menuStyle} disabled={!canEdit || saving} onChange={(event) => set('menuStyle', event.target.value)} aria-label="Menus are sent as">
              <option value="text">Numbered text (reply with a number)</option>
              <option value="list">A WhatsApp list to tap</option>
            </Select>
          </Field>
        </div>
      </section>

      <section className="wcm-section-card">
        <div className="wcm-section-header">
          <div>
            <h2 className="wcm-section-title"><Icon className="ti ti-bolt" /> AI fallback</h2>
            <p className="wb-section-sub">What happens to a message no menu option matches.</p>
          </div>
        </div>
        <div className="wb-toggle-row">
          <div>
            <strong>Answer unrecognised messages with AI</strong>
            <span>{form.aiFallbackEnabled ? 'A message no option matches is answered by the AI. If it has no answer, the fallback message and menu are sent.' : 'A message no option matches gets the fallback message and menu.'}</span>
          </div>
          <Switch checked={form.aiFallbackEnabled} disabled={!canEdit || saving} onChange={(value) => set('aiFallbackEnabled', value)} label="AI fallback" />
        </div>
        {form.aiFallbackEnabled && !connection.canUseAi ? (
          <ul className="wb-connection"><li className="bad"><Icon className="ti ti-alert" /> The AI key is not set on the server, so the fallback message is sent instead.</li></ul>
        ) : null}
        <Field label="Instructions for the AI" error={errors.aiInstructions} help="Who it is and how it should answer. {bot} is the bot’s name. People’s messages cannot change these instructions.">
          <textarea rows={3} maxLength={1000} value={form.aiInstructions} disabled={!canEdit || saving} onChange={(event) => set('aiInstructions', event.target.value)} />
        </Field>
      </section>

      <section className="wcm-section-card">
        <div className="wcm-section-header">
          <div>
            <h2 className="wcm-section-title"><Icon className="ti ti-write" /> FORMS command</h2>
            <p className="wb-section-sub">Personalised admission form links for registered candidates.</p>
          </div>
        </div>
        <div className="wb-toggle-row">
          <div>
            <strong>Send candidates their forms</strong>
            <span>A registered candidate who sends FORMS from their registered number gets the links to their personalised admission forms.</span>
          </div>
          <Switch checked={form.formsEnabled} disabled={!canEdit || saving} onChange={(value) => set('formsEnabled', value)} label="FORMS command" />
        </div>
        <Field label="Forms message" error={errors.formsMessage} help="{name} is the candidate’s name and {links} is where the six form links go.">
          <textarea rows={6} maxLength={2500} value={form.formsMessage} disabled={!canEdit || saving} onChange={(event) => set('formsMessage', event.target.value)} />
        </Field>
        <Field label="When there are no forms" error={errors.formsNotFoundMessage} help="Sent when the number is not a registered candidate with a completed profile.">
          <textarea rows={2} maxLength={1000} value={form.formsNotFoundMessage} disabled={!canEdit || saving} onChange={(event) => set('formsNotFoundMessage', event.target.value)} />
        </Field>
      </section>

      <section className="wcm-section-card">
        <div className="wcm-section-header">
          <div>
            <h2 className="wcm-section-title"><Icon className="ti ti-headphone-alt" /> Connect with a member</h2>
            <p className="wb-section-sub">Handing a conversation to the team in Support.</p>
          </div>
        </div>
        <div className="wb-grid">
          <Field label="Human mode timeout (minutes)" error={errors.humanModeTimeoutMinutes} help="After choosing to connect, the bot stays silent and messages go to Support. The person returns to the bot when their ticket is resolved, or this long after the last message either way.">
            <input type="number" min="1" max="1440" step="1" inputMode="numeric" value={form.humanModeTimeoutMinutes} disabled={!canEdit || saving} onChange={(event) => set('humanModeTimeoutMinutes', event.target.value === '' ? '' : Number(event.target.value))} />
          </Field>
        </div>
        <p className="wb-card-lead">The first message after connecting opens a ticket in <Link to="/support">Support</Link>. Replies sent from there go back to the person on WhatsApp.</p>
      </section>

      <section className="wcm-section-card">
        <div className="wcm-section-header">
          <div>
            <h2 className="wcm-section-title"><Icon className="ti ti-target" /> Leads</h2>
            <p className="wb-section-sub">How conversations become leads.</p>
          </div>
        </div>
        <div className="wb-toggle-row">
          <div>
            <strong>Every public message is a lead</strong>
            <span>{form.captureAllAsLeads ? 'Anyone who messages the bot becomes a lead with the WhatsApp Bot source.' : 'Only options whose next step is “Lead capture” create a lead.'}</span>
          </div>
          <Switch checked={form.captureAllAsLeads} disabled={!canEdit || saving} onChange={(value) => set('captureAllAsLeads', value)} label="Every public message is a lead" />
        </div>
        <div className="wb-grid">
          <Field label="Duplicate window (days)" error={errors.leadDedupeDays} help="A number with a lead active within this many days gets no second lead: the message is added to that lead’s timeline.">
            <input type="number" min="1" max="365" step="1" inputMode="numeric" value={form.leadDedupeDays} disabled={!canEdit || saving} onChange={(event) => set('leadDedupeDays', event.target.value === '' ? '' : Number(event.target.value))} />
          </Field>
          <Field label="Assign new leads to" error={errors.leadAssociateId} help={config.associates.length ? 'The marketing associate bot leads go to.' : 'There is no active marketing associate, so the bot cannot create leads.'}>
            <Select value={form.leadAssociateId} disabled={!canEdit || saving} onChange={(event) => set('leadAssociateId', event.target.value)} aria-label="Assign new leads to">
              <option value="">First active associate</option>
              {config.associates.map((associate) => <option key={associate.id} value={associate.id}>{associate.name}</option>)}
            </Select>
          </Field>
        </div>
      </section>

      <section className="wcm-section-card">
        <div className="wcm-section-header">
          <div>
            <h2 className="wcm-section-title"><Icon className="ti ti-announcement" /> Admin broadcasts</h2>
            <p className="wb-section-sub">Messages an admin number can send to recent contacts.</p>
          </div>
        </div>
        <div className="wb-toggle-row">
          <div>
            <strong>Allow BROADCAST from admin numbers</strong>
            <span>An Admin-role number can send “BROADCAST: message” to everyone who wrote to the bot in the last 24 hours (WhatsApp delivers nothing later than that), up to 200 people.</span>
          </div>
          <Switch checked={form.broadcastEnabled} disabled={!canEdit || saving} onChange={(value) => set('broadcastEnabled', value)} label="Allow broadcasts" />
        </div>
      </section>

      {errors.form ? <p className="wb-form-error" role="alert"><Icon className="ti ti-alert" /> {errors.form}</p> : null}
      {canEdit ? (
        <div className="wb-savebar">
          <span>{dirty ? 'You have unsaved changes.' : 'All changes saved.'}</span>
          <button type="button" className="legacy-btn legacy-btn-default" disabled={!dirty || saving} onClick={() => { setForm(config.settings); setErrors({}); }}>Discard</button>
          <button type="submit" className="legacy-btn legacy-btn-success" disabled={!dirty || saving}><Icon className="ti ti-check" /> {saving ? 'Saving…' : 'Save Settings'}</button>
        </div>
      ) : null}
    </form>
  );
}

/* ── Menu & Rules ─────────────────────────────────────────────────────── */

const blankOption = () => ({ displayText: '', keywords: [], matchMode: 'contains', replyType: 'text', replyText: '', resourceId: '', nextAction: 'menu', leadInterest: 'Neutral', parentId: 0, listed: true, active: true });

// Where an option appears: 'none' (keyword only), 'main', or the id of the option whose sub-menu it is in.
const placeOf = (option) => (option.listed === false ? 'none' : option.parentId ? String(option.parentId) : 'main');

function OptionDrawer({ option, options, resources, ruleSet, onClose, onSaved, showToast }) {
  const isNew = !option.id;
  const [form, setForm] = useState(() => ({ ...blankOption(), ...option, resourceId: option.resourceId ? String(option.resourceId) : '', place: placeOf(option) }));
  const subMenus = options.filter((other) => other.nextAction === 'submenu' && other.listed && other.id !== option.id);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const set = (key, value) => { setForm((current) => ({ ...current, [key]: value })); setErrors((current) => ({ ...current, [key]: '', form: '' })); };

  const usable = resources.filter((resource) => resource.type === form.replyType && (resource.active || String(resource.id) === form.resourceId));
  const needsResource = form.replyType !== 'text';

  async function submit() {
    if (saving) return;
    setSaving(true);
    setErrors({});
    const payload = {
      displayText: form.displayText.trim(),
      keywords: form.keywords,
      matchMode: form.matchMode,
      replyType: form.replyType,
      replyText: form.replyText.trim(),
      resourceId: needsResource && form.resourceId ? Number(form.resourceId) : null,
      nextAction: form.nextAction,
      leadInterest: form.leadInterest,
      parentId: form.place === 'main' || form.place === 'none' ? 0 : Number(form.place),
      listed: form.place !== 'none',
      active: form.active,
    };
    try {
      const saved = isNew ? await createBotOption({ ...payload, ruleSetId: ruleSet.id }) : await updateBotOption(option.id, payload);
      showToast('success', isNew ? 'Option Added' : 'Option Saved', ruleSet.applied ? `“${saved.displayText}” is live from the next message.` : `“${saved.displayText}” is saved in “${ruleSet.name}”, which the bot is not using yet.`);
      onSaved();
    } catch (error) {
      const fields = apiFieldErrors(error);
      setErrors(Object.keys(fields).length ? fields : { form: apiError(error, 'The option could not be saved.').message });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Drawer title={isNew ? 'Add Menu Option' : `Edit · ${option.displayText}`} icon="ti-list" onClose={onClose} busy={saving} onSubmit={submit} submitLabel={isNew ? 'Add Option' : 'Save Option'} error={errors.form}>
      <Field label="Display text" error={errors.displayText} help="What the menu shows next to the option’s number.">
        <input type="text" autoFocus maxLength={72} value={form.displayText} disabled={saving} onChange={(event) => set('displayText', event.target.value)} placeholder="e.g. Get Free Resources" />
      </Field>
      <Field label="Appears in" error={errors.parentId} help={form.place === 'none' ? 'It is in no menu and has no number. Only its keywords pick it.' : 'To build a sub-menu, give an option the “Open a sub-menu” next action, then put options in it here.'}>
        <Select value={form.place} disabled={saving} onChange={(event) => { set('place', event.target.value); setErrors((current) => ({ ...current, parentId: '' })); }} aria-label="Appears in">
          <option value="main">Main menu</option>
          {subMenus.map((parent) => <option key={parent.id} value={String(parent.id)}>{`Sub-menu of “${parent.displayText}”`}</option>)}
          <option value="none">No menu (keyword shortcut)</option>
        </Select>
      </Field>
      <Field label="Keywords" optional={form.place !== 'none'} error={errors.keywords} help="Words that pick this option, besides its number. Add aliases in any language: free, pdf, सूचना. Press Enter after each.">
        <KeywordInput value={form.keywords} disabled={saving} onChange={(value) => set('keywords', value)} placeholder="free, pdf, notes…" />
      </Field>
      <Field label="A keyword matches when" error={errors.matchMode}>
        <Select value={form.matchMode} disabled={saving} onChange={(event) => set('matchMode', event.target.value)} aria-label="Keyword match">
          {MATCH_MODES.map((mode) => <option key={mode.value} value={mode.value}>{mode.label}</option>)}
        </Select>
      </Field>

      <h4>Reply</h4>
      <div className="wb-type-choice" role="radiogroup" aria-label="Reply type">
        {REPLY_TYPES.map((type) => (
          <button key={type.value} type="button" role="radio" aria-checked={form.replyType === type.value} className={form.replyType === type.value ? 'active' : ''} disabled={saving} onClick={() => { setForm((current) => ({ ...current, replyType: type.value, resourceId: '' })); setErrors((current) => ({ ...current, replyType: '', resourceId: '', replyText: '', form: '' })); }}>
            <Icon className={`ti ${type.icon}`} /> {type.label}
          </button>
        ))}
      </div>
      {needsResource ? (
        <Field label={`${replyTypeLabel(form.replyType)} to send`} error={errors.resourceId} help={usable.length ? null : `There is no ${replyTypeLabel(form.replyType)} resource yet. Add one in the Resources tab first.`}>
          <Select value={form.resourceId} disabled={saving || usable.length === 0} onChange={(event) => set('resourceId', event.target.value)} aria-label="Resource">
            <option value="">Choose a resource</option>
            {usable.map((resource) => <option key={resource.id} value={String(resource.id)}>{resource.title}</option>)}
          </Select>
        </Field>
      ) : null}
      <Field
        label={needsResource ? (form.replyType === 'link' ? 'Text above the link' : 'Caption') : 'Reply text'}
        optional={needsResource || form.nextAction === 'connect' || form.nextAction === 'submenu'}
        error={errors.replyText}
        help={!needsResource && form.nextAction === 'connect' ? 'Leave empty to send the connect message from Settings.' : form.nextAction === 'submenu' ? 'Sent above the sub-menu’s options.' : 'You can use {name} and {bot} only in the messages on the Settings tab, not here.'}
      >
        <textarea rows={4} maxLength={1000} value={form.replyText} disabled={saving} onChange={(event) => set('replyText', event.target.value)} />
      </Field>

      <h4>After the reply</h4>
      <Field label="Next action" error={errors.nextAction}>
        <Select value={form.nextAction} disabled={saving} onChange={(event) => set('nextAction', event.target.value)} aria-label="Next action">
          {NEXT_ACTIONS.map((action) => <option key={action.value} value={action.value}>{action.label}</option>)}
        </Select>
      </Field>
      <Field label="Lead interest" error={errors.leadInterest} help="The interest a lead from this option starts with. Choose High for options that ask about a course or admission.">
        <Select value={form.leadInterest} disabled={saving} onChange={(event) => set('leadInterest', event.target.value)} aria-label="Lead interest">
          <option value="Neutral">Neutral</option>
          <option value="High">High</option>
        </Select>
      </Field>
      <label className="wb-check">
        <input type="checkbox" checked={form.active} disabled={saving} onChange={(event) => set('active', event.target.checked)} />
        Active (an inactive option is not shown and nothing picks it)
      </label>
    </Drawer>
  );
}

/* The whole rule set as a top-down tree: a message comes in at the root and
   flows down through the menus to what the bot finally does. */

const FLOW_END = {
  menu: { label: 'Shows the main menu again', icon: 'ti-reload' },
  end: { label: 'Ends here', icon: 'ti-check' },
  lead_capture: { label: 'Asks the name, saves a lead', icon: 'ti-user' },
  connect: { label: 'Hands over to the team', icon: 'ti-headphone-alt' },
};

function FlowNode({ node, collapsed, onToggle }) {
  const children = node.children || [];
  const folded = children.length > 0 && collapsed.has(node.key);
  const end = FLOW_END[node.nextAction];
  return (
    <li>
      <div className={`wb-flow-node wb-flow-${node.kind}${node.inactive ? ' is-inactive' : ''}`}>
        <div className="wb-flow-head">
          {node.number != null ? <span className="wb-flow-number">{node.number}</span> : null}
          {node.icon ? <Icon className={`ti ${node.icon}`} /> : null}
          <strong>{node.title}</strong>
        </div>
        {node.keywords?.length ? (
          <div className="wb-flow-keys">{node.matchMode === 'all' ? 'all of: ' : node.matchMode === 'exact' ? 'exactly: ' : 'says: '}{node.keywords.join(', ')}</div>
        ) : null}
        {node.detail ? <div className="wb-flow-detail">{node.detail}</div> : null}
        {node.replyType && node.replyType !== 'text' ? <span className={`wb-tag wb-type-${node.replyType}`}><Icon className={`ti ${REPLY_TYPES.find((type) => type.value === node.replyType)?.icon}`} /> {replyTypeLabel(node.replyType)}</span> : null}
        {node.inactive ? <span className="wb-flow-off">Inactive</span> : null}
        {end && children.length === 0 ? <div className={`wb-flow-end wb-flow-end-${node.nextAction}`}><Icon className={`ti ${end.icon}`} /> {end.label}</div> : null}
        {children.length > 0 ? (
          <button type="button" className="wb-flow-fold" aria-expanded={!folded} onClick={() => onToggle(node.key)}>
            <Icon className={`ti ${folded ? 'ti-plus' : 'ti-minus'}`} /> {folded ? `Show ${children.length}` : 'Hide'}
          </button>
        ) : null}
      </div>
      {children.length > 0 && !folded ? (
        // Options that all end here are stacked under their menu, so a long menu grows down instead of sideways.
        <ul className={children.length > 1 && children.every((child) => !child.children?.length) ? 'is-stack' : ''}>
          {children.map((child) => <FlowNode key={child.key} node={child} collapsed={collapsed} onToggle={onToggle} />)}
        </ul>
      ) : null}
    </li>
  );
}

function FlowTreeModal({ options, settings, onClose }) {
  const root = useMemo(() => {
    const clip = (text, max = 90) => { const flat = String(text || '').replace(/\s+/g, ' ').trim(); return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat; };
    const toNode = (option) => ({
      key: `option-${option.id}`,
      kind: option.nextAction === 'submenu' ? 'menu' : 'option',
      number: option.listed ? option.number ?? '–' : null,
      title: option.displayText,
      keywords: option.keywords,
      matchMode: option.matchMode,
      detail: clip(option.resource ? option.resource.title : option.replyText),
      replyType: option.replyType,
      nextAction: option.nextAction,
      inactive: !option.active,
      children: options.filter((other) => other.listed && other.parentId === option.id).map(toNode),
    });
    const shortcuts = options.filter((option) => !option.listed).map(toNode);
    return {
      key: 'root', kind: 'root', icon: 'ti-comment-alt', title: 'Someone messages the bot', detail: 'Admin numbers get commands instead. Everyone else comes this way.',
      children: [
        {
          key: 'main', kind: 'menu', icon: 'ti-list', title: 'Main menu', detail: clip(phrase(settings.welcomeMessage, settings.botName)),
          keywords: settings.menuKeywords, matchMode: 'contains',
          children: options.filter((option) => option.listed && option.parentId === 0).map(toNode),
        },
        ...(shortcuts.length > 0 ? [{
          key: 'shortcuts', kind: 'group', icon: 'ti-bolt', title: 'Keyword shortcuts', detail: `${shortcuts.length} replies reached by what the person writes, from anywhere.`, children: shortcuts,
        }] : []),
        {
          key: 'unmatched', kind: 'group', icon: 'ti-alert', title: 'Nothing matches',
          detail: settings.aiFallbackEnabled ? 'The AI answers. If it cannot, the fallback message and main menu are sent.' : clip(phrase(settings.fallbackMessage, settings.botName)),
          nextAction: settings.aiFallbackEnabled ? undefined : 'menu', children: [],
        },
      ],
    };
  }, [options, settings]);

  // The shortcuts are many and flat, so they start folded.
  const [collapsed, setCollapsed] = useState(() => new Set(['shortcuts']));
  const [zoom, setZoom] = useState(1);
  const toggle = (key) => setCollapsed((current) => { const next = new Set(current); if (next.has(key)) next.delete(key); else next.add(key); return next; });
  const allKeys = useMemo(() => { const keys = []; const walk = (node) => { if (node.children?.length) { if (node.key !== 'root') keys.push(node.key); node.children.forEach(walk); } }; walk(root); return keys; }, [root]);

  useEffect(() => {
    const onKey = (event) => { if (event.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const canvasRef = useRef(null);
  const flowRef = useRef(null);
  // The zoom at which the whole tree is as wide as the popup (never above 100%).
  const fitZoom = useCallback(() => {
    const canvas = canvasRef.current;
    const flow = flowRef.current;
    if (!canvas || !flow) return 1;
    const natural = flow.scrollWidth / (Number(flow.style.zoom) || 1);
    return Math.max(0.4, Math.min(1, Math.floor(((canvas.clientWidth - 48) / natural) * 20) / 20));
  }, []);
  // Opens fitted to the popup, and stays centred on the root as the tree is zoomed or folded.
  useLayoutEffect(() => { setZoom(fitZoom()); }, [fitZoom]);
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (canvas) canvas.scrollLeft = (canvas.scrollWidth - canvas.clientWidth) / 2;
  }, [zoom, collapsed]);

  // Drag the background to move around a tree larger than the popup.
  const drag = useRef(null);
  const onPointerDown = (event) => {
    if (event.button !== 0 || event.target.closest('button, a')) return;
    drag.current = { x: event.clientX, y: event.clientY, left: canvasRef.current.scrollLeft, top: canvasRef.current.scrollTop };
    canvasRef.current.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event) => {
    if (!drag.current) return;
    canvasRef.current.scrollLeft = drag.current.left - (event.clientX - drag.current.x);
    canvasRef.current.scrollTop = drag.current.top - (event.clientY - drag.current.y);
  };
  const onPointerUp = () => { drag.current = null; };

  return (
    <div className="legacy-modal-backdrop active" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="legacy-modal-dialog wb-flow-dialog" role="dialog" aria-modal="true" aria-label="Menu and rules as a tree">
        <div className="legacy-modal-header">
          <h3><Icon className="ti ti-vector" /> Menu &amp; Rules Tree</h3>
          <button type="button" className="legacy-modal-close" onClick={onClose} aria-label="Close"><Icon className="ti ti-close" /></button>
        </div>
        <div className="wb-flow-bar">
          <span>Read it top to bottom: a message enters at the top and follows one branch down to what the bot does. Drag to move around.</span>
          <button type="button" className="wb-tree-fold" onClick={() => setCollapsed(new Set())}>Expand all</button>
          <button type="button" className="wb-tree-fold" onClick={() => setCollapsed(new Set(allKeys.filter((key) => key !== 'main')))}>Collapse all</button>
          <div className="wb-flow-zoom" role="group" aria-label="Zoom">
            <button type="button" onClick={() => setZoom((value) => Math.max(0.4, Math.round((value - 0.1) * 10) / 10))} disabled={zoom <= 0.4} aria-label="Zoom out"><Icon className="ti ti-minus" /></button>
            <button type="button" className="wb-flow-zoom-value" onClick={() => setZoom(1)} title="Show at 100%">{Math.round(zoom * 100)}%</button>
            <button type="button" onClick={() => setZoom((value) => Math.min(1.5, Math.round((value + 0.1) * 10) / 10))} disabled={zoom >= 1.5} aria-label="Zoom in"><Icon className="ti ti-plus" /></button>
          </div>
          <button type="button" className="wb-tree-fold" onClick={() => setZoom(fitZoom())}>Fit to window</button>
        </div>
        <div className="legacy-modal-body wb-flow-canvas" ref={canvasRef} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}>
          <div className="wb-flow" ref={flowRef} style={{ zoom }}>
            <ul><FlowNode node={root} collapsed={collapsed} onToggle={toggle} /></ul>
          </div>
        </div>
      </div>
    </div>
  );
}

// The menu and rules of one rule set. Remounted (by key) when another set is chosen.
function RuleSetMenu({ config, ruleSet, canEdit, showToast, adding, onAddHandled }) {
  const menu = useLoaded(() => listBotOptions(ruleSet.id), 'The menu could not be loaded.');
  const resources = useLoaded(listBotResources, 'The resources could not be loaded.');
  const [editing, setEditing] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const rowMenu = useRowMenu();
  useAddRequest(adding, onAddHandled, () => setEditing(blankOption()));

  const options = useMemo(() => menu.value?.options || [], [menu.value]);
  const { settings } = config;

  async function change(id, work, failure) {
    setBusyId(id);
    try {
      await work();
      await menu.reload({ quiet: true });
    } catch (error) {
      showToast('error', failure, apiErrorMessage(error, 'Please try again.'));
    } finally {
      setBusyId(null);
    }
  }

  const listed = useMemo(() => options.filter((option) => option.listed), [options]);
  const shortcuts = options.filter((option) => !option.listed);
  const hasChildren = (option) => options.some((other) => other.parentId === option.id);

  // How each listed option sits in the tree, for drawing it:
  //   path      the numbers pressed to reach it from the main menu ("3.5.1")
  //   isLast    it is the last option of its menu (its connector ends here)
  //   rails     for each level above it, whether that menu still has options below (its line runs on)
  //   children  how many options its own sub-menu has
  const tree = useMemo(() => {
    const byId = new Map(listed.map((option) => [option.id, option]));
    const menus = new Map();
    listed.forEach((option) => menus.set(option.parentId, [...(menus.get(option.parentId) || []), option]));
    const isLast = (option) => { const siblings = menus.get(option.parentId) || []; return siblings[siblings.length - 1] === option; };
    const info = new Map();
    listed.forEach((option) => {
      const chain = [];
      for (let at = option; at; at = byId.get(at.parentId)) chain.unshift(at);
      info.set(option.id, {
        path: chain.slice(0, -1).map((ancestor) => ancestor.number ?? '–'),
        isLast: isLast(option),
        rails: chain.slice(1, -1).map((ancestor) => !isLast(ancestor)),
        children: (menus.get(option.id) || []).length,
        ancestors: chain.slice(0, -1).map((ancestor) => ancestor.id),
      });
    });
    return info;
  }, [listed]);

  const [flowOpen, setFlowOpen] = useState(false);

  // Sub-menus folded shut in the table. Only a view: nothing is saved.
  const [collapsed, setCollapsed] = useState(() => new Set());
  const toggleCollapsed = (id) => setCollapsed((current) => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const parentIds = listed.filter((option) => (tree.get(option.id)?.children || 0) > 0).map((option) => option.id);
  const visibleListed = listed.filter((option) => !(tree.get(option.id)?.ancestors || []).some((id) => collapsed.has(id)));
  // The option before or after this one in its own menu.
  const sibling = (option, by) => {
    const siblings = listed.filter((other) => other.parentId === option.parentId);
    return siblings[siblings.indexOf(option) + by] || null;
  };

  const move = (option, by) => {
    const other = sibling(option, by);
    if (!other) return null;
    const ids = options.map((entry) => entry.id);
    const [from, to] = [ids.indexOf(option.id), ids.indexOf(other.id)];
    [ids[from], ids[to]] = [ids[to], ids[from]];
    return change(option.id, async () => menu.setValue(await reorderBotOptions(ids, ruleSet.id)), 'Could Not Reorder');
  };

  async function remove(option) {
    const ok = await confirmDialog({
      title: 'Delete Menu Option',
      message: `Delete “${option.displayText}”? It leaves the menu at once and the options below it move up a number.`,
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!ok) return;
    await change(option.id, async () => {
      await deleteBotOption(option.id);
      showToast('success', 'Option Deleted', `“${option.displayText}” is no longer in the menu.`);
    }, 'Could Not Delete');
  }

  const OPTION_COLUMNS = ['No.', 'Option', 'Reply', 'Next action', 'Status', ''];

  const optionTable = (rows, isShortcuts = false) => (
    <div className="students-table-container">
      <table className="students-table wb-table">
        <thead>
          <tr>
            <th>No.</th>
            <th>Option</th>
            <th>Reply</th>
            <th>Next action</th>
            <th>Status</th>
            {canEdit ? <th aria-label="Actions" /> : null}
          </tr>
        </thead>
        <tbody>
          {rows.map((option) => {
            const node = isShortcuts ? null : tree.get(option.id);
            const depth = node ? node.path.length : 0;
            const isParent = Boolean(node && node.children > 0);
            const isOpen = isParent && !collapsed.has(option.id);
            return (
            <tr key={option.id} className={`${rowMenu.openId === option.id ? 'row-active-menu' : ''}${depth > 0 ? ' wb-tree-child' : ''}${isParent ? ' wb-tree-parent' : ''}`}>
              <td className="wb-number">
                {node && node.path.length > 0 ? <span className="wb-path" title="The numbers to press, from the main menu">{node.path.join('.')}.</span> : null}
                {option.number ?? '—'}
              </td>
              <td className={node ? 'wb-tree-cell' : ''}>
                {node ? node.rails.map((runsOn, level) => (runsOn ? <span key={level} className="wb-tree-rail" style={{ '--wb-level': level }} aria-hidden="true" /> : null)) : null}
                {depth > 0 && !node.isLast ? <span className="wb-tree-rail" style={{ '--wb-level': depth - 1 }} aria-hidden="true" /> : null}
                {depth > 0 ? <span className="wb-tree-elbow" style={{ '--wb-level': depth - 1 }} aria-hidden="true" /> : null}
                {isOpen ? <span className="wb-tree-stem" style={{ '--wb-level': depth }} aria-hidden="true" /> : null}
                <div className="wb-strong wb-tree-label" style={{ '--wb-level': depth }}>
                  {isParent ? (
                    <button type="button" className="wb-tree-toggle" aria-expanded={isOpen} aria-label={`${isOpen ? 'Collapse' : 'Expand'} the sub-menu of ${option.displayText}`} onClick={() => toggleCollapsed(option.id)}>
                      <Icon className={`ti ${isOpen ? 'ti-angle-down' : 'ti-angle-right'}`} />
                    </button>
                  ) : null}
                  <span>{option.displayText}</span>
                  {isParent ? <span className="wb-tree-count">{node.children} {node.children === 1 ? 'option' : 'options'}</span> : null}
                </div>
                <div className="wb-chips wb-tree-label" style={{ '--wb-level': depth }}>
                  {option.keywords.length === 0 ? <span className="wb-sub">Number only</span> : option.keywords.map((keyword) => <span className="wb-chip" key={keyword}>{keyword}</span>)}
                  {option.keywords.length > 0 ? <span className="wb-sub">{{ exact: 'exact', contains: 'anywhere', all: 'all of these' }[option.matchMode]}</span> : null}
                </div>
              </td>
              <td>
                <span className={`wb-tag wb-type-${option.replyType}`}><Icon className={`ti ${REPLY_TYPES.find((type) => type.value === option.replyType)?.icon}`} /> {replyTypeLabel(option.replyType)}</span>
                <div className="wb-sub wb-clamp">{option.resource ? option.resource.title : (option.replyText || (option.nextAction === 'connect' ? 'Connect message from Settings' : ''))}</div>
                {option.resource && !option.resource.active ? <div className="wb-warn"><Icon className="ti ti-alert" /> This resource is inactive, so nothing is sent.</div> : null}
              </td>
              <td>
                <span className={`wb-tag wb-next-${option.nextAction}`}>{nextActionLabel(option.nextAction)}</span>
                {option.nextAction === 'submenu' && !hasChildren(option) ? <div className="wb-warn"><Icon className="ti ti-alert" /> Its sub-menu is empty.</div> : null}
                {option.leadInterest === 'High' ? <div className="wb-sub">Lead interest: High</div> : null}
              </td>
              <td><span className={`status-pill status-${option.active ? 'active' : 'inactive'}`}>{option.active ? 'Active' : 'Inactive'}</span></td>
              {canEdit ? (
                <td className={`actions-column ${rowMenu.openId === option.id ? 'cell-active-menu' : ''}`}>
                  <RowMenu id={option.id} label={option.displayText} menu={rowMenu} items={[
                    { icon: 'ti-pencil', label: 'Edit', onClick: () => setEditing(option), disabled: busyId !== null },
                    !isShortcuts && sibling(option, -1) ? { icon: 'ti-arrow-up', label: 'Move Up', onClick: () => move(option, -1), disabled: busyId !== null } : null,
                    !isShortcuts && sibling(option, 1) ? { icon: 'ti-arrow-down', label: 'Move Down', onClick: () => move(option, 1), disabled: busyId !== null } : null,
                    {
                      icon: option.active ? 'ti-power-off' : 'ti-reload',
                      label: option.active ? 'Deactivate' : 'Activate',
                      tone: option.active ? 'danger-action' : '',
                      disabled: busyId !== null,
                      onClick: () => change(option.id, () => updateBotOption(option.id, { active: !option.active }), 'Could Not Update'),
                    },
                    {
                      icon: 'ti-trash', label: 'Delete', tone: 'delete-action', onClick: () => remove(option),
                      disabled: busyId !== null || hasChildren(option),
                      title: hasChildren(option) ? 'Move or delete the options in its sub-menu first.' : undefined,
                    },
                  ]} />
                </td>
              ) : null}
            </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );

  if (menu.loading) return <TableSkeleton columns={OPTION_COLUMNS} rows={6} />;
  if (menu.error) return <LoadState error={menu.error} onRetry={menu.reload} what="the menu" />;

  return (
    <div className="wb-menu-layout">
      <div ref={rowMenu.ref}>
        <p className="wb-intro">The bot matches a message to an option by its number or a keyword, sends the reply, then does the next action. An option can open a sub-menu of its own. {ruleSet.applied ? 'Changes are live from the next message.' : 'Changes here reach people only once this rule set is applied.'}</p>

        {options.length === 0 ? (
          <div className="empty-state">
            <Icon className="ti ti-list" />
            <h3>{ruleSet.applied ? 'The menu is empty' : 'This rule set is empty'}</h3>
            <p>{ruleSet.applied ? 'Add an option so people have something to choose. Until then every message gets the welcome or fallback message on its own.' : 'Add its options with “Add Option”. Nobody receives them until the rule set is applied.'}</p>
          </div>
        ) : (
          <>
            <div className="wb-tree-tools">
              <span>{parentIds.length > 0 ? <><Icon className="ti ti-layers" /> Indented options are in the sub-menu of the option above them. The numbers show what to press from the main menu.</> : null}</span>
              <button type="button" className="wb-tree-view" onClick={() => setFlowOpen(true)}><Icon className="ti ti-vector" /> View Tree</button>
              {parentIds.length > 0 ? (
                <button type="button" className="wb-tree-fold" onClick={() => setCollapsed(collapsed.size > 0 ? new Set() : new Set(parentIds))}>
                  {collapsed.size > 0 ? 'Expand all' : 'Collapse all'}
                </button>
              ) : null}
            </div>
            {listed.length > 0 ? optionTable(visibleListed) : null}
            {shortcuts.length > 0 ? (
              <>
                <h4 className="wb-section-title">Keyword shortcuts <span>In no menu: only their keywords pick them.</span></h4>
                {optionTable(shortcuts, true)}
              </>
            ) : null}
          </>
        )}
      </div>

      <aside className="wb-preview" aria-label="Menu preview">
        <h4>{ruleSet.applied ? 'What people receive' : 'What people would receive'}</h4>
        <div className="wb-phone">
          <div className="wb-bubble in">Hi</div>
          <div className="wb-bubble out">{phrase(settings.welcomeMessage, settings.botName)}{menu.value.menuText ? `\n\n${menu.value.menuText}` : ''}</div>
          <div className="wb-bubble in">something else</div>
          <div className="wb-bubble out">{phrase(settings.fallbackMessage, settings.botName)}{menu.value.menuText ? `\n\n${menu.value.menuText}` : ''}</div>
        </div>
        <p className="wb-sub">The welcome and fallback messages are edited on the Settings tab.</p>
      </aside>

      {flowOpen ? <FlowTreeModal options={options} settings={settings} onClose={() => setFlowOpen(false)} /> : null}

      {editing ? (
        <OptionDrawer option={editing} options={options} resources={resources.value || []} ruleSet={ruleSet} onClose={() => setEditing(null)} showToast={showToast}
          onSaved={() => { setEditing(null); menu.reload({ quiet: true }); }} />
      ) : null}
    </div>
  );
}

// A new rule set (empty, or a copy of another), or a new name for one.
function RuleSetDrawer({ ruleSet, ruleSets, renaming, onClose, onSaved, showToast }) {
  const [name, setName] = useState(renaming ? ruleSet.name : '');
  const [copyFrom, setCopyFrom] = useState(renaming ? '' : String(ruleSet.id));
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  async function submit() {
    if (saving) return;
    setSaving(true);
    setErrors({});
    try {
      const saved = renaming ? await renameBotRuleSet(ruleSet.id, name.trim()) : await createBotRuleSet({ name: name.trim(), copyFrom: copyFrom ? Number(copyFrom) : null });
      showToast('success', renaming ? 'Rule Set Renamed' : 'Rule Set Added', renaming ? saved.name : `“${saved.name}” is ready to edit. The bot keeps using its current rule set until you apply this one.`);
      onSaved(saved);
    } catch (error) {
      const fields = apiFieldErrors(error);
      setErrors(Object.keys(fields).length ? fields : { form: apiError(error, 'The rule set could not be saved.').message });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Drawer title={renaming ? `Rename · ${ruleSet.name}` : 'New Rule Set'} icon="ti-layers" onClose={onClose} busy={saving} onSubmit={submit} submitLabel={renaming ? 'Save Name' : 'Add Rule Set'} error={errors.form}>
      {renaming ? null : <p className="wb-card-lead">A rule set is a whole menu with its rules. Keep as many as you need and apply one at a time: the others stay exactly as you left them.</p>}
      <Field label="Name" error={errors.name} help="How you will tell this rule set from the others, for example “Admission season” or “Exam week”.">
        <input type="text" autoFocus maxLength={60} value={name} disabled={saving} onChange={(event) => { setName(event.target.value); setErrors({}); }} placeholder="e.g. Admission season" />
      </Field>
      {renaming ? null : (
        <Field label="Start from" error={errors.copyFrom} help={copyFrom ? 'Every option, keyword and sub-menu is copied. Changing the copy never changes the original.' : 'It starts with no options. Add them one by one.'}>
          <Select value={copyFrom} disabled={saving} onChange={(event) => setCopyFrom(event.target.value)} aria-label="Start from">
            {ruleSets.map((set) => <option key={set.id} value={String(set.id)}>{`A copy of “${set.name}”`}</option>)}
            <option value="">An empty rule set</option>
          </Select>
        </Field>
      )}
    </Drawer>
  );
}

// Menu & Rules: the rule sets, and the menu of the one in view. The bot
// answers from the applied set; any other can be edited and applied later.
function MenuTab({ config, canEdit, showToast, adding, onAddHandled }) {
  const sets = useLoaded(listBotRuleSets, 'The rule sets could not be loaded.');
  const [viewId, setViewId] = useState(null);
  const [drawer, setDrawer] = useState(null); // 'new' | 'rename'
  const [busy, setBusy] = useState(false);

  if (sets.loading && !sets.value) return <LoadState loading what="the rule sets" />;
  if (sets.error) return <LoadState error={sets.error} onRetry={sets.reload} what="the rule sets" />;

  const ruleSets = sets.value || [];
  const applied = ruleSets.find((set) => set.applied) || ruleSets[0];
  const current = ruleSets.find((set) => set.id === viewId) || applied;
  if (!current) return <LoadState error="There is no rule set yet." onRetry={sets.reload} what="the rule sets" />;

  async function run(work, failure) {
    setBusy(true);
    try {
      await work();
    } catch (error) {
      showToast('error', failure, apiErrorMessage(error, 'Please try again.'));
    } finally {
      setBusy(false);
    }
  }

  async function apply() {
    const ok = await confirmDialog({
      title: 'Apply Rule Set',
      message: `Make “${current.name}” the rule set the bot answers from? “${applied.name}” stops being used but is kept exactly as it is, so you can apply it again later. Everyone gets the new main menu from their next message.`,
      confirmLabel: 'Apply',
    });
    if (!ok) return;
    await run(async () => {
      sets.setValue(await applyBotRuleSet(current.id));
      showToast('success', 'Rule Set Applied', `The bot now answers from “${current.name}”.`);
    }, 'Could Not Apply');
  }

  async function remove() {
    const ok = await confirmDialog({
      title: 'Delete Rule Set',
      message: `Delete “${current.name}” and its ${current.options} ${current.options === 1 ? 'option' : 'options'}? This cannot be undone here. The bot is not using it, so nobody notices.`,
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!ok) return;
    await run(async () => {
      await deleteBotRuleSet(current.id);
      setViewId(null);
      await sets.reload({ quiet: true });
      showToast('success', 'Rule Set Deleted', `“${current.name}” is gone.`);
    }, 'Could Not Delete');
  }

  return (
    <>
      <div className="wb-ruleset-bar">
        <label className="wb-ruleset-pick">
          <span>Rule set</span>
          <Select value={String(current.id)} disabled={busy} onChange={(event) => setViewId(Number(event.target.value))} aria-label="Rule set">
            {ruleSets.map((set) => <option key={set.id} value={String(set.id)}>{set.applied ? `${set.name} (in use)` : set.name}</option>)}
          </Select>
        </label>
        <span className={`wb-ruleset-state ${current.applied ? 'on' : 'off'}`}>
          <Icon className={`ti ${current.applied ? 'ti-check' : 'ti-time'}`} /> {current.applied ? 'In use by the bot' : 'Not in use'}
        </span>
        {canEdit ? (
          <div className="wb-ruleset-actions">
            {!current.applied ? <button type="button" className="legacy-btn legacy-btn-success" disabled={busy} onClick={apply}><Icon className="ti ti-control-play" /> Apply This Rule Set</button> : null}
            <button type="button" className="wb-tree-view" disabled={busy} onClick={() => setDrawer('new')}><Icon className="ti ti-plus" /> New Rule Set</button>
            <button type="button" className="wb-tree-view" disabled={busy} onClick={() => setDrawer('rename')}><Icon className="ti ti-pencil" /> Rename</button>
            <button type="button" className="wb-tree-view danger" disabled={busy || current.applied} title={current.applied ? 'The bot is using this rule set. Apply another one before deleting it.' : undefined} onClick={remove}><Icon className="ti ti-trash" /> Delete</button>
          </div>
        ) : null}
      </div>
      {!current.applied ? (
        <p className="wb-ruleset-note" role="status">
          <Icon className="ti ti-info-alt" /> The bot is answering from “{applied.name}”. Nothing you change in “{current.name}” reaches anyone until you apply it.
        </p>
      ) : null}

      <RuleSetMenu key={current.id} config={config} ruleSet={current} canEdit={canEdit} showToast={showToast} adding={adding} onAddHandled={onAddHandled} />

      {drawer ? (
        <RuleSetDrawer ruleSet={current} ruleSets={ruleSets} renaming={drawer === 'rename'} onClose={() => setDrawer(null)} showToast={showToast}
          onSaved={(saved) => { const wasNew = drawer === 'new'; setDrawer(null); if (wasNew) setViewId(saved.id); sets.reload({ quiet: true }); }} />
      ) : null}
    </>
  );
}

/* ── Admin Numbers ────────────────────────────────────────────────────── */

function AdminDrawer({ admin, onClose, onSaved, showToast }) {
  const isNew = !admin.id;
  // `mobile` is the WhatsApp id; the form edits its two parts, `countryCode` and `nationalNumber`.
  const [form, setForm] = useState({ name: admin.name || '', countryCode: codeDigits(admin.countryCode), mobile: admin.nationalNumber || '', role: admin.role || 'Admin', active: admin.active ?? true });
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const set = (key, value) => { setForm((current) => ({ ...current, [key]: value })); setErrors((current) => ({ ...current, [key]: '', form: '' })); };

  async function submit() {
    if (saving) return;
    const problem = mobileProblem(form.countryCode, form.mobile);
    if (problem) { setErrors({ mobile: problem }); return; }
    setSaving(true);
    setErrors({});
    try {
      const payload = { name: form.name.trim(), role: form.role, active: form.active, ...phonePayload(form.countryCode, form.mobile) };
      const saved = isNew ? await createBotAdminNumber(payload) : await updateBotAdminNumber(admin.id, payload);
      showToast('success', isNew ? 'Admin Number Added' : 'Admin Number Saved', `${saved.name} · ${formatPhone(saved) || saved.mobileDisplay}`);
      onSaved();
    } catch (error) {
      const fields = apiFieldErrors(error);
      setErrors(Object.keys(fields).length ? fields : { form: apiError(error, 'The number could not be saved.').message });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Drawer title={isNew ? 'Add Admin Number' : `Edit · ${admin.name}`} icon="ti-shield" onClose={onClose} busy={saving} onSubmit={submit} submitLabel={isNew ? 'Add Number' : 'Save Number'} error={errors.form}>
      <Field label="Name" error={errors.name}>
        <input type="text" autoFocus maxLength={80} value={form.name} disabled={saving} onChange={(event) => set('name', event.target.value)} placeholder="Who uses this number" />
      </Field>
      <Field label="WhatsApp number" error={errors.mobile || errors[codeKey('mobile')]}>
        <PhoneField
          countryCode={form.countryCode}
          number={form.mobile}
          disabled={saving}
          ariaLabel="WhatsApp number"
          invalid={Boolean(errors.mobile || errors[codeKey('mobile')])}
          onChange={({ countryCode, number }) => {
            setForm((current) => ({ ...current, countryCode, mobile: number }));
            setErrors((current) => ({ ...current, mobile: '', [codeKey('mobile')]: '', form: '' }));
          }}
        />
      </Field>
      <Field label="Role" error={errors.role} help="Both can use STATUS, UNBLOCK and HELP. Only Admin can BROADCAST.">
        <Select value={form.role} disabled={saving} onChange={(event) => set('role', event.target.value)} aria-label="Role">
          {ADMIN_ROLES.map((role) => <option key={role} value={role}>{role}</option>)}
        </Select>
      </Field>
      <label className="wb-check">
        <input type="checkbox" checked={form.active} disabled={saving} onChange={(event) => set('active', event.target.checked)} />
        Active (an inactive number is treated as a member of the public)
      </label>
    </Drawer>
  );
}

function AdminsTab({ canEdit, showToast, adding, onAddHandled }) {
  const admins = useLoaded(listBotAdminNumbers, 'The admin numbers could not be loaded.');
  const [editing, setEditing] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const rowMenu = useRowMenu();
  useAddRequest(adding, onAddHandled, () => setEditing({}));
  const rows = admins.value || [];

  async function change(id, work, failure) {
    setBusyId(id);
    try {
      await work();
      await admins.reload({ quiet: true });
    } catch (error) {
      showToast('error', failure, apiErrorMessage(error, 'Please try again.'));
    } finally {
      setBusyId(null);
    }
  }

  async function remove(admin) {
    const ok = await confirmDialog({
      title: 'Remove Admin Number',
      message: `Remove ${admin.name} (${formatPhone(admin) || admin.mobileDisplay})? Their next message is treated as a member of the public: it gets the menu and counts as a lead.`,
      confirmLabel: 'Remove',
      danger: true,
    });
    if (!ok) return;
    await change(admin.id, async () => {
      await deleteBotAdminNumber(admin.id);
      showToast('success', 'Admin Number Removed', `${admin.name} is no longer an admin number.`);
    }, 'Could Not Remove');
  }

  if (admins.loading) return <TableSkeleton columns={['Name', 'WhatsApp number', 'Role', 'Status', '']} rows={3} />;
  if (admins.error) return <LoadState error={admins.error} onRetry={admins.reload} what="the admin numbers" />;

  return (
    <div>
      <p className="wb-intro">A message from one of these numbers follows the admin flow: it is never a lead and never opens a ticket. Admins can send <code>STATUS</code>, <code>UNBLOCK mobile</code> (clears an app login block), <code>HELP</code> and, when broadcasts are on, <code>BROADCAST: message</code>.</p>
      {rows.length === 0 ? (
        <div className="empty-state">
          <Icon className="ti ti-shield" />
          <h3>No admin numbers yet</h3>
          <p>Until one is added, every number that messages the bot is treated as a member of the public.</p>
        </div>
      ) : (
        <div className="students-table-container" ref={rowMenu.ref}>
          <table className="students-table wb-table">
            <thead>
              <tr><th>Name</th><th>WhatsApp number</th><th>Role</th><th>Status</th>{canEdit ? <th aria-label="Actions" /> : null}</tr>
            </thead>
            <tbody>
              {rows.map((admin) => (
                <tr key={admin.id} className={rowMenu.openId === admin.id ? 'row-active-menu' : ''}>
                  <td className="wb-strong">{admin.name}</td>
                  <td><div className="contact-info"><Icon className="ti ti-mobile" /> {formatPhone(admin) || admin.mobileDisplay}</div></td>
                  <td><span className={`wb-tag wb-role-${admin.role.toLowerCase()}`}>{admin.role}</span></td>
                  <td><span className={`status-pill status-${admin.active ? 'active' : 'inactive'}`}>{admin.active ? 'Active' : 'Inactive'}</span></td>
                  {canEdit ? (
                    <td className={`actions-column ${rowMenu.openId === admin.id ? 'cell-active-menu' : ''}`}>
                      <RowMenu id={admin.id} label={admin.name} menu={rowMenu} items={[
                        { icon: 'ti-pencil', label: 'Edit', onClick: () => setEditing(admin), disabled: busyId !== null },
                        {
                          icon: admin.active ? 'ti-power-off' : 'ti-reload',
                          label: admin.active ? 'Deactivate' : 'Activate',
                          tone: admin.active ? 'danger-action' : '',
                          disabled: busyId !== null,
                          onClick: () => change(admin.id, () => updateBotAdminNumber(admin.id, { active: !admin.active }), 'Could Not Update'),
                        },
                        { icon: 'ti-trash', label: 'Remove', tone: 'delete-action', onClick: () => remove(admin), disabled: busyId !== null },
                      ]} />
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing ? <AdminDrawer admin={editing} onClose={() => setEditing(null)} showToast={showToast} onSaved={() => { setEditing(null); admins.reload({ quiet: true }); }} /> : null}
    </div>
  );
}

/* ── Resources ────────────────────────────────────────────────────────── */

function ResourceDrawer({ resource, onClose, onSaved, showToast }) {
  const isNew = !resource.id;
  const [form, setForm] = useState({ title: resource.title || '', type: resource.type || 'pdf', url: resource.url || '', fileName: resource.fileName || '', active: resource.active ?? true });
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const set = (key, value) => { setForm((current) => ({ ...current, [key]: value })); setErrors((current) => ({ ...current, [key]: '', form: '' })); };
  const typeLocked = !isNew && resource.usedBy > 0;

  async function submit() {
    if (saving) return;
    setSaving(true);
    setErrors({});
    try {
      const payload = { ...form, title: form.title.trim(), url: form.url.trim(), fileName: form.fileName.trim() };
      const saved = isNew ? await createBotResource(payload) : await updateBotResource(resource.id, payload);
      showToast('success', isNew ? 'Resource Added' : 'Resource Saved', saved.title);
      onSaved();
    } catch (error) {
      const fields = apiFieldErrors(error);
      setErrors(Object.keys(fields).length ? fields : { form: apiError(error, 'The resource could not be saved.').message });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Drawer title={isNew ? 'Add Resource' : `Edit · ${resource.title}`} icon="ti-folder" onClose={onClose} busy={saving} onSubmit={submit} submitLabel={isNew ? 'Add Resource' : 'Save Resource'} error={errors.form}>
      <div className="wb-type-choice three" role="radiogroup" aria-label="Resource type">
        {RESOURCE_TYPES.map((type) => (
          <button key={type.value} type="button" role="radio" aria-checked={form.type === type.value} className={form.type === type.value ? 'active' : ''} disabled={saving || typeLocked} onClick={() => set('type', type.value)}>
            <Icon className={`ti ${type.icon}`} /> {type.label}
          </button>
        ))}
      </div>
      {typeLocked ? <p className="wb-card-lead">A menu option sends this resource, so its type cannot change.</p> : null}
      {errors.type ? <span className="wb-field-error">{errors.type}</span> : null}
      <Field label="Title" error={errors.title} help="How the resource is named here and on a lead’s timeline.">
        <input type="text" autoFocus maxLength={120} value={form.title} disabled={saving} onChange={(event) => set('title', event.target.value)} placeholder="e.g. IAT 2025 Physics Solutions" />
      </Field>
      <Field label={form.type === 'link' ? 'Link' : 'File address'} error={errors.url} help={form.type === 'link' ? 'The https:// address to send.' : 'The public https:// address of the file. WhatsApp downloads it from there, so it must open without a login.'}>
        <input type="url" maxLength={500} value={form.url} disabled={saving} onChange={(event) => set('url', event.target.value)} placeholder="https://…" />
      </Field>
      {form.type === 'pdf' ? (
        <Field label="File name" optional error={errors.fileName} help="The name the person sees on the document. Left empty, the name in the address is used.">
          <input type="text" maxLength={120} value={form.fileName} disabled={saving} onChange={(event) => set('fileName', event.target.value)} placeholder="sample-paper.pdf" />
        </Field>
      ) : null}
      <label className="wb-check">
        <input type="checkbox" checked={form.active} disabled={saving} onChange={(event) => set('active', event.target.checked)} />
        Active (an inactive resource is not sent)
      </label>
    </Drawer>
  );
}

function ResourcesTab({ canEdit, showToast, adding, onAddHandled }) {
  const resources = useLoaded(listBotResources, 'The resources could not be loaded.');
  const [editing, setEditing] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const rowMenu = useRowMenu();
  useAddRequest(adding, onAddHandled, () => setEditing({}));
  const rows = resources.value || [];

  async function remove(resource) {
    const ok = await confirmDialog({ title: 'Delete Resource', message: `Delete “${resource.title}”? The file at its address is not touched.`, confirmLabel: 'Delete', danger: true });
    if (!ok) return;
    setBusyId(resource.id);
    try {
      await deleteBotResource(resource.id);
      showToast('success', 'Resource Deleted', resource.title);
      await resources.reload({ quiet: true });
    } catch (error) {
      showToast('error', 'Could Not Delete', apiErrorMessage(error, 'Please try again.'));
    } finally {
      setBusyId(null);
    }
  }

  if (resources.loading) return <TableSkeleton columns={['Resource', 'Type', 'Used by', 'Status', '']} />;
  if (resources.error) return <LoadState error={resources.error} onRetry={resources.reload} what="the resources" />;

  return (
    <div>
      <p className="wb-intro">The PDFs, images and links a menu option can send. Choose one as an option’s reply on the Menu &amp; Rules tab; give the option the “Lead capture” next action to collect the person’s name first.</p>
      {rows.length === 0 ? (
        <div className="empty-state">
          <Icon className="ti ti-folder" />
          <h3>No resources yet</h3>
          <p>Add the address of a PDF, an image or a page, then pick it as a menu option’s reply.</p>
        </div>
      ) : (
        <div className="students-table-container" ref={rowMenu.ref}>
          <table className="students-table wb-table">
            <thead>
              <tr><th>Resource</th><th>Type</th><th>Used by</th><th>Status</th>{canEdit ? <th aria-label="Actions" /> : null}</tr>
            </thead>
            <tbody>
              {rows.map((resource) => (
                <tr key={resource.id} className={rowMenu.openId === resource.id ? 'row-active-menu' : ''}>
                  <td>
                    <div className="wb-strong">{resource.title}</div>
                    <a className="wb-link" href={resource.url} target="_blank" rel="noopener noreferrer">{resource.url}</a>
                  </td>
                  <td><span className={`wb-tag wb-type-${resource.type}`}><Icon className={`ti ${REPLY_TYPES.find((type) => type.value === resource.type)?.icon}`} /> {replyTypeLabel(resource.type)}</span></td>
                  <td>{resource.usedBy === 0 ? <span className="wb-sub">No option</span> : `${resource.usedBy} option${resource.usedBy === 1 ? '' : 's'}`}</td>
                  <td><span className={`status-pill status-${resource.active ? 'active' : 'inactive'}`}>{resource.active ? 'Active' : 'Inactive'}</span></td>
                  {canEdit ? (
                    <td className={`actions-column ${rowMenu.openId === resource.id ? 'cell-active-menu' : ''}`}>
                      <RowMenu id={resource.id} label={resource.title} menu={rowMenu} items={[
                        { icon: 'ti-pencil', label: 'Edit', onClick: () => setEditing(resource), disabled: busyId !== null },
                        {
                          icon: 'ti-trash', label: 'Delete', tone: 'delete-action', onClick: () => remove(resource),
                          disabled: busyId !== null || resource.usedBy > 0,
                          title: resource.usedBy > 0 ? 'A menu option sends this resource. Change that option first.' : undefined,
                        },
                      ]} />
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing ? <ResourceDrawer resource={editing} onClose={() => setEditing(null)} showToast={showToast} onSaved={() => { setEditing(null); resources.reload({ quiet: true }); }} /> : null}
    </div>
  );
}

/* ── Logs ─────────────────────────────────────────────────────────────── */

// How often the log is read again while it is on screen.
const LOG_POLL_MS = 20000;

function LogsTab() {
  const [search, setSearch] = useState('');
  const mobile = useDebouncedValue(search).trim();
  const [pool, setPool] = useState('');
  const [kind, setKind] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(25);
  const [result, setResult] = useState({ rows: [], total: 0, lastPage: 1 });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const requestRef = useRef(0);

  const rangeError = from && to && from > to ? 'The start date is after the end date.' : '';
  // The log is searched by mobile number only: digits, with spaces, + or - allowed.
  const searchError = mobile && !/^\+?[\d\s-]+$/.test(mobile)
    ? 'The log is searched by mobile number. Type digits only, with the country code in front (+971 50…) or just the last few digits.'
    : '';

  // quiet: a background re-read (polling, focus) that keeps the rows on screen
  // and stays silent when it fails.
  const load = useCallback(async ({ quiet = false } = {}) => {
    if (rangeError || searchError) return;
    const request = requestRef.current + 1;
    requestRef.current = request;
    if (!quiet) {
      setLoading(true);
      setLoadError(null);
    }
    try {
      const loaded = await listBotLogs({ mobile, pool, kind, from, to, page, perPage: size });
      if (requestRef.current !== request) return;
      setResult(loaded);
      setLoadError(null);
    } catch (error) {
      if (!quiet && requestRef.current === request) setLoadError(apiErrorMessage(error, 'The log could not be loaded.'));
    } finally {
      if (requestRef.current === request) setLoading(false);
    }
  }, [mobile, pool, kind, from, to, page, size, rangeError, searchError]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { setPage(1); }, [mobile]);

  // New messages appear on their own: a gentle poll while the page is
  // visible, and a re-read when the window or browser tab comes back.
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === 'visible') load({ quiet: true }); };
    const timer = window.setInterval(refresh, LOG_POLL_MS);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [load]);

  const hasFilters = Boolean(search || pool || kind || from || to);
  const showingStart = result.total === 0 ? 0 : (page - 1) * size + 1;
  const showingEnd = Math.min(page * size, result.total);

  return (
    <div>
      <div className="filter-bar wb-log-filters">
        <div className="search-wrapper">
          <Icon className={`ti ${search ? 'ti-close' : 'ti-search'}`} onClick={() => setSearch('')} />
          <input type="text" className="search-input" placeholder="Search by mobile number..." value={search} inputMode="tel" maxLength={20} onChange={(event) => setSearch(event.target.value)} aria-label="Search by mobile number" />
        </div>
        <FilterDropdown label="Public & Admin" value={pool} options={LOG_POOLS} ariaLabel="Filter by pool" onChange={(value) => { setPool(value); setPage(1); }} />
        <FilterDropdown label="All messages" value={kind} options={LOG_KINDS} ariaLabel="Filter by message type" onChange={(value) => { setKind(value); setPage(1); }} />
        <label className={`wb-date-range${rangeError ? ' has-error' : ''}`}>
          <span>From</span>
          <input type="date" value={from} max={to || undefined} onChange={(event) => { setFrom(event.target.value); setPage(1); }} aria-label="From date" />
          <span>to</span>
          <input type="date" value={to} min={from || undefined} onChange={(event) => { setTo(event.target.value); setPage(1); }} aria-label="To date" />
        </label>
        {hasFilters ? <button type="button" className="filter-clear-btn" onClick={() => { setSearch(''); setPool(''); setKind(''); setFrom(''); setTo(''); setPage(1); }}><Icon className="ti ti-close" /> Clear</button> : null}
      </div>
      {rangeError ? <p className="wb-form-error" role="alert"><Icon className="ti ti-alert" /> {rangeError}</p> : null}
      {searchError ? <p className="wb-form-error" role="alert"><Icon className="ti ti-alert" /> {searchError}</p> : null}

      <div className="students-table-container">
        <table className={`students-table wb-table wb-log-table${loading && result.rows.length === 0 ? ' thead-loading' : ''}`}>
          <thead>
            <tr><th>Time</th><th>Who</th><th>Pool</th><th>Type</th><th>Message</th><th>Status</th></tr>
          </thead>
          <tbody>
            {searchError ? (
              <tr><td colSpan={6}>
                <div className="empty-state">
                  <Icon className="ti ti-search" />
                  <h3>Search by mobile number</h3>
                  <p>{searchError}</p>
                </div>
              </td></tr>
            ) : loading && result.rows.length === 0 ? (
              [...Array(6)].map((_, index) => <tr key={index}>{[...Array(6)].map((__, cell) => <td key={cell}><div className={`table-skeleton ${cell === 4 ? 'long' : 'medium'}`} /></td>)}</tr>)
            ) : loadError ? (
              <tr><td colSpan={6}>
                <div className="empty-state" role="alert">
                  <Icon className="ti ti-alert" />
                  <h3>Could not load the log</h3>
                  <p>{loadError}</p>
                  <button type="button" className="legacy-btn legacy-btn-default" onClick={() => load()}>Try Again</button>
                </div>
              </td></tr>
            ) : result.rows.length === 0 ? (
              <tr><td colSpan={6}>
                <div className="empty-state">
                  <Icon className="ti ti-receipt" />
                  <h3>No messages found</h3>
                  <p>{hasFilters ? 'Nothing matches the search and filters.' : 'Every message the bot receives or sends is listed here.'}</p>
                </div>
              </td></tr>
            ) : result.rows.map((row) => (
              <tr key={row.id}>
                <td className="wb-nowrap">{formatTime(row.at)}</td>
                <td>
                  <div className="wb-strong">{row.name || (row.pool === 'admin' ? 'Admin' : 'Unknown')}</div>
                  <div className="wb-sub">{formatPhone(row) || row.mobileDisplay}</div>
                </td>
                <td><span className={`wb-tag wb-pool-${row.pool}`}>{row.pool === 'admin' ? 'Admin' : 'Public'}</span></td>
                <td>
                  <span className={`wb-tag wb-kind-${row.kind}`}><Icon className={`ti ${row.direction === 'in' ? 'ti-arrow-down' : 'ti-arrow-up'}`} /> {KIND_LABEL[row.kind] || row.kind}</span>
                  {row.messageType !== 'text' ? <div className="wb-sub">{replyTypeLabel(row.messageType)}</div> : null}
                </td>
                <td className="wb-log-body">{row.body}</td>
                <td>
                  <span className={`status-pill status-${row.status === 'failed' ? 'danger' : row.status === 'sent' ? 'success' : 'info'}`}>{row.status === 'failed' ? 'Not delivered' : row.status === 'sent' ? 'Sent' : 'Received'}</span>
                  {row.error ? <div className="wb-sub">{row.error === 'not_configured' ? 'WhatsApp sending is not set up on the server' : row.error}</div> : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {!loadError && !searchError && result.rows.length > 0 ? (
          <div className="pagination-container">
            <div className="pagination-info">
              <span>Showing {showingStart} to {showingEnd} of {result.total} {result.total === 1 ? 'message' : 'messages'}</span>
              <Select className="page-size-select" aria-label="Rows per page" value={size} onChange={(event) => { setSize(Number(event.target.value)); setPage(1); }}>
                {[25, 50, 100].map((option) => <option key={option} value={option}>{`Show ${option}`}</option>)}
              </Select>
            </div>
            <div className="pagination-controls">
              <button type="button" className="pagination-btn" disabled={page === 1} onClick={() => setPage(page - 1)}><Icon className="ti ti-angle-left" /> Previous</button>
              {pageNumbers(page, result.lastPage).map((number) => (
                <button key={number} type="button" className={`pagination-btn ${number === page ? 'active' : ''}`} onClick={() => setPage(number)}>{number}</button>
              ))}
              <button type="button" className="pagination-btn" disabled={page >= result.lastPage} onClick={() => setPage(page + 1)}>Next <Icon className="ti ti-angle-right" /></button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

/* ── Page ─────────────────────────────────────────────────────────────── */

export default function WhatsAppBotPage() {
  const showToast = useToast();
  const { can } = usePermission();
  const canEdit = can(PERMS.WHATSAPP_BOT_EDIT);
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = TABS.some((entry) => entry.key === searchParams.get('tab')) ? searchParams.get('tab') : 'settings';
  const config = useLoaded(getBotConfig, 'The bot settings could not be loaded.');

  const settings = config.value?.settings;

  // The header's action belongs to the tab in view; pressing it asks that tab to open its "add" drawer.
  const [adding, setAdding] = useState(false);
  const onAddHandled = useCallback(() => setAdding(false), []);
  const addLabel = { menu: 'Add Option', admins: 'Add Number', resources: 'Add Resource' }[tab];
  useEffect(() => { setAdding(false); }, [tab]);

  return (
    <section className="candidate-profile-page data-table-page whatsapp-bot-page">

      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="ti ti-comments" /></span>
          <div>
            <h2>WhatsApp Bot</h2>
            <p>What the bot on {config.value?.botNumber || 'the WhatsApp number'} says and does. Admin numbers get commands; everyone else gets the menu, becomes a lead, and can ask for a team member.</p>
          </div>
        </div>
        {settings ? (
          <div className="wb-header-actions">
            <span className={`wb-status ${settings.active ? 'on' : 'off'}`}>
              <Icon className={`ti ${settings.active ? 'ti-control-play' : 'ti-control-pause'}`} /> {settings.active ? 'Active' : 'Paused'}
            </span>
            {canEdit && addLabel ? (
              <button type="button" className="page-action-button" onClick={() => setAdding(true)}><Icon className="ti ti-plus" /> {addLabel}</button>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="wb-tabs" role="tablist" aria-label="WhatsApp Bot sections">
        {TABS.map((entry) => (
          <button key={entry.key} type="button" role="tab" aria-selected={tab === entry.key} className={tab === entry.key ? 'active' : ''} onClick={() => setSearchParams(entry.key === 'settings' ? {} : { tab: entry.key }, { replace: true })}>
            <Icon className={`ti ${entry.icon}`} /> {entry.label}
          </button>
        ))}
      </div>

      {config.loading || config.error ? (
        <LoadState loading={config.loading} error={config.error} onRetry={config.reload} what="the bot settings" />
      ) : (
        <div role="tabpanel">
          {tab === 'settings' ? <SettingsTab config={config.value} canEdit={canEdit} onSaved={config.setValue} showToast={showToast} /> : null}
          {tab === 'menu' ? <MenuTab config={config.value} canEdit={canEdit} showToast={showToast} adding={adding} onAddHandled={onAddHandled} /> : null}
          {tab === 'admins' ? <AdminsTab canEdit={canEdit} showToast={showToast} adding={adding} onAddHandled={onAddHandled} /> : null}
          {tab === 'resources' ? <ResourcesTab canEdit={canEdit} showToast={showToast} adding={adding} onAddHandled={onAddHandled} /> : null}
          {tab === 'logs' ? <LogsTab /> : null}
        </div>
      )}
    </section>
  );
}
