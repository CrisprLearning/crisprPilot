// Tools → WhatsApp Bot (crispr-api app/Modules/WhatsappBot,
// /api/admin/whatsapp-bot). Reading needs whatsappBot.view; every change
// needs whatsappBot.edit.
//
// The bot answers messages sent to its WhatsApp number from what is saved
// here, so a change takes effect on the next message.
//
// config:   { settings, botNumber, callbackUrl,
//             connection: { canSend, canReceive, canUseAi },
//             associates: [{ id, name }] }
// settings: { botName, active, welcomeMessage, fallbackMessage,
//             menuAgainMessage, pausedMessage, connectMessage, leadNamePrompt,
//             menuKeywords: [], humanModeTimeoutMinutes, leadDedupeDays,
//             captureAllAsLeads, leadAssociateId, broadcastEnabled,
//             connectAckMessage, menuStyle: 'text' | 'list', silentKeywords: [],
//             aiFallbackEnabled, aiInstructions,
//             formsEnabled, formsMessage, formsNotFoundMessage }
// rule set: { id, name, applied, options, appliedAt, updatedAt }
//           A rule set is a whole menu with its rules. Several are kept side
//           by side; the bot answers from the one that is `applied`, and the
//           others can be edited without anyone receiving them. Settings,
//           resources and admin numbers are shared by all of them.
// option:   { id, parentId, number, depth, listed, displayText, keywords: [],
//             matchMode, replyType, replyText, resourceId, resource,
//             nextAction, leadInterest, active }
//           Options come as a tree in list order: a parent, then its
//           sub-menu. parentId 0 is the main menu; `listed: false` is a
//           shortcut in no menu, reached only by its keywords.
// resource: { id, title, type, url, fileName, active, usedBy, updatedAt }
// admin:    { id, name, mobile, countryCode, nationalNumber, mobileDisplay, role, active, updatedAt }
//           (sent as { name, countryCode, mobile, role, active }: the code and the national number)
// log row:  { id, mobile, countryCode, nationalNumber, mobileDisplay, name, pool, direction, kind,
//             messageType, body, status, error, at }   // at: epoch seconds
// `mobile` is the WhatsApp id (code and number in one run); show it from its parts.

import { api } from './api';

const BASE = '/admin/whatsapp-bot';

const data = (request) => request.then(({ data: body }) => body?.data);

export const MATCH_MODES = [
  { value: 'exact', label: 'The whole message is the keyword' },
  { value: 'contains', label: 'The keyword appears anywhere in the message' },
  { value: 'all', label: 'Every keyword appears in the message (write a|b for either)' },
];

export const REPLY_TYPES = [
  { value: 'text', label: 'Text', icon: 'ti-comment-alt' },
  { value: 'pdf', label: 'PDF', icon: 'ti-file' },
  { value: 'link', label: 'Link', icon: 'ti-link' },
  { value: 'image', label: 'Image', icon: 'ti-image' },
];

export const NEXT_ACTIONS = [
  { value: 'menu', label: 'Show the menu again' },
  { value: 'end', label: 'End (send nothing more)' },
  { value: 'submenu', label: 'Open a sub-menu (this option’s own options)' },
  { value: 'lead_capture', label: 'Lead capture: ask the name, then send the reply' },
  { value: 'connect', label: 'Connect with a member (hand over to the team)' },
];

export const RESOURCE_TYPES = REPLY_TYPES.filter((type) => type.value !== 'text');

export const ADMIN_ROLES = ['Admin', 'Staff'];

export const replyTypeLabel = (value) => REPLY_TYPES.find((type) => type.value === value)?.label || value;
export const nextActionLabel = (value) => ({ menu: 'Show menu again', end: 'End', submenu: 'Opens sub-menu', lead_capture: 'Lead capture', connect: 'Connect with member' }[value] || value);

export const getBotConfig = (config = {}) => data(api.get(`${BASE}/config`, config));
export const saveBotConfig = (settings) => data(api.put(`${BASE}/config`, settings));

// → { options, menuText }. An option is read and reordered within one rule
// set (the applied one when no id is given); a new option names its set in
// `ruleSetId`.
const menu = (request) => request.then(({ data: body }) => ({
  options: Array.isArray(body?.data) ? body.data : [],
  menuText: body?.meta?.menuText || '',
}));
export const listBotOptions = (ruleSetId, config = {}) => menu(api.get(`${BASE}/options`, { ...config, params: { ruleSetId: ruleSetId || undefined } }));
export const reorderBotOptions = (ids, ruleSetId) => menu(api.put(`${BASE}/options/order`, { ids, ruleSetId: ruleSetId || undefined }));
export const createBotOption = (payload) => data(api.post(`${BASE}/options`, payload));
export const updateBotOption = (id, payload) => data(api.patch(`${BASE}/options/${id}`, payload));
export const deleteBotOption = (id) => data(api.delete(`${BASE}/options/${id}`));

const list = (request) => data(request).then((rows) => (Array.isArray(rows) ? rows : []));

// Rule sets, the applied one first. `copyFrom` starts a new set as a copy of another.
export const listBotRuleSets = (config = {}) => list(api.get(`${BASE}/rule-sets`, config));
export const createBotRuleSet = ({ name, copyFrom }) => data(api.post(`${BASE}/rule-sets`, { name, copyFrom: copyFrom || undefined }));
export const renameBotRuleSet = (id, name) => data(api.patch(`${BASE}/rule-sets/${id}`, { name }));
export const applyBotRuleSet = (id) => list(api.post(`${BASE}/rule-sets/${id}/apply`));
export const deleteBotRuleSet = (id) => data(api.delete(`${BASE}/rule-sets/${id}`));

export const listBotAdminNumbers = (config = {}) => list(api.get(`${BASE}/admin-numbers`, config));
export const createBotAdminNumber = (payload) => data(api.post(`${BASE}/admin-numbers`, payload));
export const updateBotAdminNumber = (id, payload) => data(api.patch(`${BASE}/admin-numbers/${id}`, payload));
export const deleteBotAdminNumber = (id) => data(api.delete(`${BASE}/admin-numbers/${id}`));

export const listBotResources = (config = {}) => list(api.get(`${BASE}/resources`, config));
export const createBotResource = (payload) => data(api.post(`${BASE}/resources`, payload));
export const updateBotResource = (id, payload) => data(api.patch(`${BASE}/resources/${id}`, payload));
export const deleteBotResource = (id) => data(api.delete(`${BASE}/resources/${id}`));

// → { rows, total, lastPage }
export async function listBotLogs({ mobile, pool, kind, from, to, page, perPage }, config = {}) {
  const { data: body } = await api.get(`${BASE}/logs`, {
    ...config,
    params: { mobile: mobile || undefined, pool: pool || undefined, kind: kind || undefined, from: from || undefined, to: to || undefined, page, perPage },
  });
  return {
    rows: Array.isArray(body?.data) ? body.data : [],
    total: body?.meta?.total || 0,
    lastPage: Math.max(1, body?.meta?.last_page || 1),
  };
}
