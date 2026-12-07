import { api, apiError, apiFieldErrors } from './api';
import { codeDigits, mobileProblem } from './phone';

const BASE = '/admin/user-account';

function ensureOk(body) {
  if (body && body.success === false) {
    const err = body.error || {};
    const e = new Error(err.message || body.message || 'Request failed');
    e.code = err.code;
    e.fields = err.fields;
    e.envelope = body;
    throw e;
  }
  return body;
}

export async function listUsers(params = {}) {
  const { signal, ...query } = params;
  const { data } = await api.get(`${BASE}/list`, { params: query, signal });
  return ensureOk(data);
}

/**
 * Create an admin user.
 * @param {{ name: string, email: string, countryCode?: string|null, mobile?: string|null, roleIds: number[], active?: boolean }} payload
 */
export async function createUser(payload) {
  const { data } = await api.post(BASE, payload);
  return ensureOk(data);
}

/**
 * Update an admin user. `roleIds` (if sent) REPLACES the user's full role set.
 * @param {number|string} id seq id
 * @param {{ name: string, email: string, countryCode?: string|null, mobile?: string|null, roleIds: number[], active?: boolean }} payload
 */
export async function updateUser(id, payload) {
  const { data } = await api.put(`${BASE}/${id}`, payload);
  return ensureOk(data);
}

export async function setUserActive(id, active) {
  const { data } = await api.put(`${BASE}/${id}/active`, { active });
  return ensureOk(data);
}

/**
 * Quick multi-role reassign without touching other fields. Replaces the set.
 * @param {number|string} id
 * @param {number[]} roleIds
 */
export async function assignUserRoles(id, roleIds) {
  const { data } = await api.put(`${BASE}/${id}/role`, { roleIds });
  return ensureOk(data);
}

// The email a password reset would send ({ to: { name, email }, subject, html }),
// with the temporary password masked. Changes nothing.
// `countryCode` is the mobile's ("+971" / "971"); the institute's when left out.
export async function previewUserPasswordReset(mobile, countryCode) {
  const { data } = await api.get(`${BASE}/reset-password-preview`, { params: resetParams(mobile, countryCode) });
  return ensureOk(data)?.data;
}

export async function resetUserPassword(mobile, countryCode) {
  const { data } = await api.put(`${BASE}/reset-password`, null, { params: resetParams(mobile, countryCode) });
  return ensureOk(data);
}

function resetParams(mobile, countryCode) {
  const code = codeDigits(countryCode);
  return code ? { mobile, countryCode: `+${code}` } : { mobile };
}

// { message, code, status, fields } for a failed call. `code` is the API's
// lower_snake_case error code; `fields` maps each invalid field to its first
// message (the API sends a list per field).
export function extractApiError(err) {
  const { message, code, status, fields } = apiError(err, 'Request failed');
  return { message, code, status, fields: fields ? apiFieldErrors(err) : null };
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// `mobile` is the national number, `countryCode` its code (digits; empty is the institute's).
export function validateUser({ name, email, countryCode, mobile, roleIds }) {
  const fields = {};
  if (!name || !name.trim()) fields.name = 'Name is required.';
  if (!email || !EMAIL_REGEX.test(email.trim())) fields.email = 'Valid email is required.';
  if (mobile && String(mobile).trim()) {
    const problem = mobileProblem(countryCode, mobile);
    if (problem) fields.mobile = problem;
  }
  if (!Array.isArray(roleIds) || roleIds.length === 0) {
    fields.roleIds = 'At least one role is required.';
  }
  return Object.keys(fields).length ? fields : null;
}
