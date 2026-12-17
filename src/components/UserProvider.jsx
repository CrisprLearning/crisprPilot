import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  UserContext,
  getCachedUser, setCachedUser,
  decodeToken, getInitials,
} from '../lib/userStore';
import {
  MAX_PINNED_PAGES, getPreference, loadPreferences, setPreference, usePreference,
} from '../lib/preferencesStore';
import { ROLES } from '../lib/roles';
import { getToken } from '../lib/auth';
import { api } from '../lib/api';
import { forgetAvatar, primeAvatar } from '../lib/avatarCache';
import { removeProfilePhoto, updateProfileName, uploadProfilePhoto } from '../lib/userProfileApi';
import { formatPhone } from '../lib/phone';

export default function UserProvider({ children }) {
  const [user, setUser]   = useState(getCachedUser);
  // The user's own preferences (src/lib/preferencesStore.js): shown at once
  // from the copy this browser keeps, then as the server has them.
  const pinnedPaths = usePreference('pinnedPages');
  const prefs = useMemo(() => ({ pinnedPaths }), [pinnedPaths]);

  // ── Fetch user profile on mount ────────────────────────────────────
  useEffect(() => {
    const token = getToken();
    if (!token) return;

    loadPreferences();

    // GET /admin/user-profile → { success, data: { id, name, email, mobile, role, ... } }.
    // Merged into the user (never replacing it), so the roles and permissions
    // the /auth/me call below adds are kept whichever answer lands first.
    api.get('/admin/user-profile')
      .then((res) => {
        const raw = res.data?.data;
        if (!res.data?.success || !raw) return;
        const fields = profileFields(raw);
        // No photo on this account: drop any picture this browser kept.
        if (!fields.photoUrl) forgetAvatar();
        setUser((prev) => {
          const next = { ...(prev || {}), ...fields };
          setCachedUser(next);
          return next;
        });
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
            // /auth/me has answered for this account: the route guards may
            // now trust the list above even when it is empty.
            permissionsLoaded: true,
            email: me.email || prev?.email || '',
            // "+91 9876543210": the number with its own country code.
            phone: formatPhone(me, 'mobile') || prev?.phone || '',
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

  // ── Pinned pages ───────────────────────────────────────────────────
  // Saved per user on the server; the change shows at once.
  // Returns { ok: false, reason: 'limit' } when no more pages can be pinned.
  const togglePin = useCallback((path) => {
    const pins = getPreference('pinnedPages') || [];
    if (pins.includes(path)) {
      setPreference('pinnedPages', pins.filter((p) => p !== path));
      return { ok: true, pinned: false };
    }
    if (pins.length >= MAX_PINNED_PAGES) {
      return { ok: false, reason: 'limit', limit: MAX_PINNED_PAGES };
    }
    setPreference('pinnedPages', [...pins, path]);
    return { ok: true, pinned: true };
  }, []);

  const reorderPins = useCallback((newOrder) => {
    setPreference('pinnedPages', newOrder);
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

  // ── Profile photo ──────────────────────────────────────────────────
  // `blob` is the cropped, compressed square the profile dialog prepared.
  // Both answer with the saved profile; errors are left to the caller.
  const applyProfile = useCallback((raw) => {
    if (!raw) return;
    setUser((prev) => {
      const next = { ...(prev || {}), ...profileFields(raw) };
      setCachedUser(next);
      return next;
    });
  }, []);

  const setPhoto = useCallback(async (blob) => {
    const res = await uploadProfilePhoto(blob);
    const url = res?.data?.photoUrl || null;
    // Keep the picture just uploaded, so showing it never reaches the CDN.
    await primeAvatar(url, blob);
    applyProfile(res?.data);
    return url;
  }, [applyProfile]);

  const removePhoto = useCallback(async () => {
    const res = await removeProfilePhoto();
    forgetAvatar();
    applyProfile(res?.data);
  }, [applyProfile]);

  return (
    <UserContext.Provider value={{ user, prefs, togglePin, reorderPins, updateUser, setPhoto, removePhoto }}>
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
    phone: formatPhone(raw, 'mobile'),
    // The profile photo's address (null: show initials). A new photo always
    // has a new address, so the address is also its version.
    photoUrl: raw.photoUrl || null,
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
    phone:     formatPhone(raw, 'mobile') || raw.phone || raw.phoneNumber || raw.contactNumber || '',
  };
}
