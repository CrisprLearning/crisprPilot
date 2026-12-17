import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { listRoles, extractApiError } from '../lib/rbacApi';
import UsersTab from './permissions/UsersTab';
import { useToast } from '../lib/toast';

function normalizeRole(r) {
  return {
    id: r?.id,
    name: r?.key,
    label: r?.label || r?.key,
    badgeColor: r?.badge_color || null,
  };
}

export default function UserAccountsPage() {
  const showToast = useToast();
  const navigate = useNavigate();
  const [roles, setRoles] = useState([]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const resp = await listRoles();
        if (cancelled) return;
        setRoles((resp?.data || []).map(normalizeRole).filter((r) => r.id != null && r.name));
      } catch (err) {
        if (cancelled) return;
        const info = extractApiError(err);
        if (info.status === 401) { navigate('/login', { replace: true }); return; }
        showToast('error', 'Could not load roles', info.message);
      }
    })();
    return () => { cancelled = true; };
  }, [navigate, showToast]);

  return (
    <div className="data-table-page">
      <UsersTab roles={roles} showToast={showToast} />

    </div>
  );
}
