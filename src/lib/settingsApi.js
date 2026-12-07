// The Settings page's own calls (GET /admin/settings, PUT /admin/settings/{group}).
// Every other page reads settings through settingsStore.js, never from here.
// See crispr-api docs/SETTINGS_API.md.

import { api } from './api';
import { rupeesToPaise } from './money';

// { version, groups: { brand, invoice, payments, delivery, catalog, integrations }, saved: { <group>: bool } }
// A secret is { set, hint }: its value never leaves the server.
export async function loadSettings() {
  const { data } = await api.get('/admin/settings');
  return data.data;
}

// Saves one group; answers { group, values, version }.
export async function saveSettingsGroup(group, values) {
  const { data } = await api.put(`/admin/settings/${group}`, values);
  return data.data;
}

// Google Meet and YouTube Live (the `integrations` group).
// { redirectUri, googleMeet: { hasClient, connected }, youtube: { ... } }
export async function loadIntegrationStatus() {
  const { data } = await api.get('/admin/settings/integrations/status');
  return data.data;
}

// Checks the saved keys against Google; answers { ok, message, account? }.
export async function testIntegration(service) {
  const { data } = await api.post(`/admin/settings/integrations/${service}/test`);
  return data.data;
}

// The Google consent page to open; it stores the refresh token when done. { url }
export async function connectIntegration(service) {
  const { data } = await api.post(`/admin/settings/integrations/${service}/connect`);
  return data.data;
}

// The payment gateways behind payment links (Settings → Payments).
// { defaultGateway, gateways: [{ name, label, configured, isDefault, webhookUrl,
//   webhookUrlReachable, webhookEvents: [..], webhookSecretSet }] }
export async function loadPaymentGateways() {
  const { data } = await api.get('/admin/settings/payments/gateways');
  return data.data;
}

// Checks a gateway's SAVED credentials with a read at the gateway (nothing is created
// or charged there). { gateway, label, ok, message, detail, checkedAt }
export async function testPaymentGateway(gateway) {
  const { data } = await api.post(`/admin/settings/payments/gateways/${gateway}/test`);
  return data.data;
}

// Checks the SAVED Delhivery API token with a read at Delhivery (nothing is booked).
// { ok, message, detail, checkedAt }
export async function testDelhivery() {
  const { data } = await api.post('/admin/settings/delivery/delhivery/test');
  return data.data;
}

// A percentage is stored in hundredths of a percent (500 is 5%), a flat
// amount in minor units of the institute's currency. These turn what is typed into what is stored, or null
// when it is not a valid number.
export function percentToStored(text) {
  const value = String(text ?? '').trim();
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(value)) return null;
  const stored = Math.round(parseFloat(value) * 100);
  return stored <= 10000 ? stored : null;
}

// Money goes through the shared module (src/lib/money.js): typed in major units
// of the institute's currency with at most its decimals, stored in minor units,
// at most 100000000 of them.
export function rupeesToStored(text) {
  const stored = rupeesToPaise(text);
  return stored !== null && stored <= 100000000 ? stored : null;
}

// What is stored, as it is typed: 1800 -> "18", 525 -> "5.25".
export function storedToInput(stored) {
  const value = Number(stored);
  if (!Number.isFinite(value)) return '';
  return String(parseFloat((value / 100).toFixed(2)));
}

// A code made from a name: "Blue Dart" -> "BLUE_DART".
export function codeFromName(name) {
  return String(name ?? '').trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);
}
