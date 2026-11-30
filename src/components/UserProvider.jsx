import React, { useState, useEffect, useCallback } from 'react';
import {
  UserContext,
  getCachedUser, setCachedUser,
  getLocalPrefs, setLocalPrefs, syncPrefsToServer,
  decodeToken, getInitials,
} from '../lib/userStore';
import { ROLES } from '../lib/roles';
import { getToken } from '../lib/auth';
import { api } from '../lib/api';
import { updateProfileName } from '../lib/userProfileApi';

export default function UserProvider({ children }) {
  const [user, setUser]   = useState(getCachedUser);
  const [prefs, setPrefs] = useState(getLocalPrefs);

  // ── Fetch user profile on mount ────────────────────────────────────
  useEffect(() => {
    const token = getToken();
    if (!token) return;

    // GET /admin/user-profile → { success, data: { id, name, email, mobile, role, ... } }.
    // Merged into the user (never replacing it), so the roles and permissions
    // the /auth/me call below adds are kept whichever answer lands first.
    api.get('/admin/user-profile')
      .then((res) => {
        const raw = res.data?.data;
        if (!res.data?.success || !raw) return;
        const fields = profileFields(raw);
        setUser((prev) => {
          const next = { ...(prev || {}), ...fields };
          setCachedUser(next);
          return next;
        });
        // Merge server preferences (server wins for shape; local wins for values)
        if (raw.preferences) {
          const merged = { ...getLocalPrefs(), ...raw.preferences };
          setLocalPrefs(merged);
          setPrefs(merged);
        }
      })
      .catch(() => {
        // Fallback: decode JWT payload
        if (!user) {
          const payload = decodeToken(token);
          if (payload) {
            const resolved = normalizeUser(payload);
            setCachedUser(resolved);
            setUser(resolved);
          }
        }
      });

    // Also fetch RBAC identity so `roles` / `permissions` are available for guards.
    // A 401 here (like any other API call) logs the user out via the global
    // interceptor in lib/api.js.
    api.get('/admin/auth/me')
      .then((res) => {
        const me = res.data?.user;
        if (!me) return;
        setUser((prev) => {
          // The server's answer wins: a cached user can be someone else's.
          const roles = Array.isArray(me.roles) ? me.roles : [];
          const name = me.name || prev?.name || 'Admin';
          const next = {
            ...(prev || {}),
            roles,
            permissions: Array.isArray(me.permissions) ? me.permissions : [],
            email: me.email || prev?.email || '',
            phone: me.mobile || prev?.phone || '',
            name,
            initials: getInitials(name),
            ...(roles.length > 0 ? { roleLabel: roles.map(roleLabelOf).join(', '), badgeColor: roleBadgeColor(roles[0]) } : {}),
          };
          setCachedUser(next);
          return next;
        });
      })
      .catch(() => {
        // Non-fatal — guards will just deny SUPER_ADMIN-only pages.
      });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Preferences helpers ────────────────────────────────────────────
  const updatePrefs = useCallback((next) => {
    setLocalPrefs(next);
    setPrefs(next);
    syncPrefsToServer(next);
  }, []);

  const togglePin = useCallback((path) => {
    setPrefs((prev) => {
      const pins = prev.pinnedPaths || [];
      const next = pins.includes(path)
        ? pins.filter((p) => p !== path)
        : [...pins, path];
      const updated = { ...prev, pinnedPaths: next };
      setLocalPrefs(updated);
      syncPrefsToServer(updated);
      return updated;
    });
  }, []);

  const reorderPins = useCallback((newOrder) => {
    setPrefs((prev) => {
      const updated = { ...prev, pinnedPaths: newOrder };
      setLocalPrefs(updated);
      syncPrefsToServer(updated);
      return updated;
    });
  }, []);

  // ── Profile update ─────────────────────────────────────────────────
  // Only `name` is server-mutable on the profile endpoint.
  const updateUser = useCallback(async (patch) => {
    const next = { ...(user || {}), ...patch };
    if (patch.name) next.initials = getInitials(patch.name);
    const prev = user;
    setUser(next);
    setCachedUser(next);
    if (typeof patch.name !== 'string') {
      return { ok: true };
    }
    try {
      await updateProfileName(patch.name);
      return { ok: true };
    } catch (err) {
      setUser(prev);
      setCachedUser(prev);
      return { ok: false, error: err };
    }
  }, [user]);

  return (
    <UserContext.Provider value={{ user, prefs, togglePin, updatePrefs, reorderPins, updateUser }}>
      {children}
    </UserContext.Provider>
  );
}

// ─── Role display ─────────────────────────────────────────────────────────────
// Role names come from the server in capitals ("MENTOR", "SUPER_ADMIN").
function roleLabelOf(roleName) {
  const key = String(roleName || '').toLowerCase();
  if (!key) return '';
  return ROLES[key]?.label || key.split('_').map((w) => (w ? w[0].toUpperCase() + w.slice(1) : '')).join(' ');
}

function roleBadgeColor(roleName) {
  return ROLES[String(roleName || '').toLowerCase()]?.badgeColor || null;
}

// The display fields of GET /admin/user-profile. The legacy `role` key (the
// roles.js path map) is deliberately left alone: access is decided by the
// permissions /auth/me returns.
function profileFields(raw) {
  const name = raw.name || 'Admin';
  return {
    name,
    initials: getInitials(name),
    ...(raw.role ? { roleLabel: roleLabelOf(raw.role), badgeColor: roleBadgeColor(raw.role) } : {}),
    email: raw.email || '',
    phone: raw.mobile || '',
  };
}

// ─── Normalise whatever shape the API/JWT gives into our user shape ───────────
function normalizeUser(raw) {
  const role      = raw.role || raw.userRole || 'super_admin';
  const roleMeta  = ROLES[role] || ROLES.super_admin;
  const name      = raw.name || raw.fullName || raw.username || 'Admin';
  const roles     = Array.isArray(raw.roles) ? raw.roles : [];
  const permissions = Array.isArray(raw.permissions) ? raw.permissions : [];
  return {
    name,
    initials:  getInitials(name),
    role,
    roles,
    permissions,
    roleLabel: raw.roleLabel || roleMeta.label,
    badgeColor: roleMeta.badgeColor,
    email:     raw.email || '',
    phone:     raw.phone || raw.mobile || raw.phoneNumber || raw.contactNumber || '',
  };
}
