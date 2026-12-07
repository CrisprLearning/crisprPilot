// The signed-in admin's own console preferences (pinned pages, sidebar
// state). See crispr-api docs/USER_PREFERENCES_API.md. Only
// src/lib/preferencesStore.js calls these: everything else reads and writes
// preferences through the store.

import { api } from './api';

const BASE = '/admin/preferences';

// → { pinnedPages: [...], sidebarCollapsed: false }: only the keys that were set.
export async function getPreferences() {
  const { data } = await api.get(BASE);
  const preferences = data?.data?.preferences;
  return preferences && typeof preferences === 'object' && !Array.isArray(preferences) ? preferences : {};
}

export async function putPreference(key, value) {
  const { data } = await api.put(`${BASE}/${encodeURIComponent(key)}`, { value });
  return data?.data;
}

export async function deletePreference(key) {
  const { data } = await api.delete(`${BASE}/${encodeURIComponent(key)}`);
  return data?.data;
}
