import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { listRoles, getPermissionTree, extractApiError } from '../lib/rbacApi';
import PermissionsMatrixTab from './permissions/PermissionsMatrixTab';
import Icon from '../components/Icon';
import StateBlock from '../components/StateBlock';
import DesignatedUsersDrawer from '../components/DesignatedUsersDrawer';
import { useToast } from '../lib/toast';

function normalizeRole(r) {
  return {
    id: r?.id,
    name: r?.key,
    label: r?.label || r?.key,
    badgeColor: r?.badge_color || null,
    isSystem: !!r?.is_system,
    permissionCount: typeof r?.permissionCount === 'number' ? r.permissionCount : 0,
  };
}

export default function PermissionsPage() {
  const showToast = useToast();
  const navigate = useNavigate();

  const [roles, setRoles] = useState([]);
  const [tree, setTree] = useState([]);
  const [rolesLoading, setRolesLoading] = useState(true);
  const [treeLoading, setTreeLoading] = useState(true);
  // The users designated to approve refunds: named users, set beside the role permissions.
  const [designatedOpen, setDesignatedOpen] = useState(false);

  // A failed load must not read as "no roles" or "no permissions".
  const [rolesError, setRolesError] = useState('');
  const [treeError, setTreeError] = useState('');

  const refetchRoles = useCallback(async () => {
    setRolesLoading(true);
    setRolesError('');
    try {
      const resp = await listRoles();
      const rs = (resp?.data || []).map(normalizeRole).filter((r) => r.id != null && r.name);
      setRoles(rs);
    } catch (err) {
      const info = extractApiError(err);
      if (info.status === 401) { navigate('/login', { replace: true }); return; }
      setRolesError(info.message || 'Please try again.');
    } finally {
      setRolesLoading(false);
    }
  }, [navigate]);

  const fetchTree = useCallback(async () => {
    setTreeLoading(true);
    setTreeError('');
    try {
      const resp = await getPermissionTree();
      setTree(Array.isArray(resp?.data) ? resp.data : []);
    } catch (err) {
      const info = extractApiError(err);
      if (info.status === 401) { navigate('/login', { replace: true }); return; }
      setTreeError(info.message || 'Please try again.');
    } finally {
      setTreeLoading(false);
    }
  }, [navigate]);

  useEffect(() => {
    refetchRoles();
    fetchTree();
  }, [refetchRoles, fetchTree]);

  return (
    <div className="permissions-page data-table-page">
      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="fa fa-shield" /></span>
          <div>
            <h2>Roles &amp; Permissions</h2>
            <p>Define roles and control what each role can access across the platform.</p>
          </div>
        </div>
        <button type="button" className="page-action-button" onClick={() => setDesignatedOpen(true)} data-testid="designated-users-open"><Icon className="ti ti-id-badge" /> Designated Users</button>
      </div>

      {/* After a failed refetch the roles already on screen stay, with any unsaved edits. */}
      {(rolesError && roles.length === 0) || treeError ? (
        <StateBlock error title={rolesError ? 'Could not load roles' : 'Could not load permissions'} onRetry={() => { if (rolesError) refetchRoles(); if (treeError) fetchTree(); }}>{rolesError || treeError}</StateBlock>
      ) : (
        <PermissionsMatrixTab
          roles={roles}
          tree={tree}
          showToast={showToast}
          refetchRoles={refetchRoles}
          loading={rolesLoading || treeLoading}
        />
      )}

      {designatedOpen ? <DesignatedUsersDrawer onClose={() => setDesignatedOpen(false)} showToast={showToast} /> : null}

    </div>
  );
}
