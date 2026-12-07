import React, { useCallback, useEffect, useRef, useState } from 'react';
import ToastRegion from '../components/ToastRegion';
import Icon from '../components/Icon';
import SettlementsTab from '../components/reconciliation/SettlementsTab';
import IssuesTab from '../components/reconciliation/IssuesTab';
import UnsettledTab from '../components/reconciliation/UnsettledTab';
import FeesTab from '../components/reconciliation/FeesTab';
import GstExportTab from '../components/reconciliation/GstExportTab';
import { SettingsDrawer } from '../components/reconciliation/ReconDrawers';
import { LoadError } from '../components/reconciliation/shared';
import { apiError } from '../lib/api';
import { getReconciliationOptions } from '../lib/reconciliationApi';
import { usePermission } from '../lib/userStore';
import { PERMS } from '../lib/permissions';
import './OrdersPage.css';
import '../components/RefundPanels.css';
import './ExpensesPage.css';
import './ReconciliationPage.css';
import '../components/sectionTabs.css';

// Commerce → Reconciliation (crispr-api /api/admin/reconciliation,
// src/lib/reconciliationApi.js). One screen with five tabs: the gateway
// settlements, the lines that do not agree with the portal, the payments no
// settlement carries yet, the gateway fees by month, and the GST register.
// The first four need reconciliation.view; fetching, uploading and every
// manual decision need reconciliation.manage; the GST tab needs gst.export.
// Nothing on this screen changes a payment.

export default function ReconciliationPage() {
  const { can } = usePermission();
  const canView = can(PERMS.RECONCILIATION_VIEW);
  const canManage = can(PERMS.RECONCILIATION_MANAGE);
  const canGst = can(PERMS.GST_EXPORT);

  const [chosenTab, setTab] = useState('settlements');
  const [options, setOptions] = useState(null);
  const [optionsError, setOptionsError] = useState('');
  const [optionsKey, setOptionsKey] = useState(0);
  // Bumped when a tab changes something another tab shows.
  const [dataKey, setDataKey] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // Where the open tab draws its actions: inside the page header.
  const [headerSlot, setHeaderSlot] = useState(null);
  const [toasts, setToasts] = useState([]);
  const toastIdRef = useRef(0);

  const showToast = useCallback((type, title, message) => {
    const id = toastIdRef.current + 1;
    toastIdRef.current = id;
    setToasts((current) => [...current, { id, type, title, message }]);
    window.setTimeout(() => setToasts((current) => current.filter((t) => t.id !== id)), 6000);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setOptionsError('');
    getReconciliationOptions({ signal: controller.signal })
      .then(setOptions)
      .catch((error) => { if (!controller.signal.aborted) setOptionsError(apiError(error, 'Could not load the gateways and settings.').message); });
    return () => controller.abort();
  }, [optionsKey]);

  const changed = useCallback(() => setDataKey((key) => key + 1), []);

  const tabs = [
    ...(canView ? [
      { value: 'settlements', label: 'Settlements', icon: 'ti-receipt' },
      { value: 'issues', label: 'Issues', icon: 'ti-alert' },
      { value: 'unsettled', label: 'Not Yet Settled', icon: 'ti-time' },
      { value: 'fees', label: 'Gateway Fees', icon: 'ti-layers' },
    ] : []),
    ...(canGst ? [{ value: 'gst', label: 'GST Export', icon: 'ti-file-spreadsheet' }] : []),
  ];

  // Permissions arrive after the first render: show the first tab the user may open.
  const tab = tabs.some((item) => item.value === chosenTab) ? chosenTab : (tabs[0]?.value || '');

  return (
    <section className="orders-page refunds-page commerce-reports-page expenses-page recon-page data-table-page">
      <ToastRegion toasts={toasts} onDismiss={(id) => setToasts((current) => current.filter((t) => t.id !== id))} />

      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="ti ti-exchange-vertical" /></span>
          <div>
            <h2>Reconciliation</h2>
            <p>Match what the payment gateways paid out against the payments recorded here, follow up what does not agree, and export a GST register for your accountant.</p>
          </div>
        </div>
        <div className="exp-header-slot" ref={setHeaderSlot} />
      </div>

      <div className="section-tabs" role="tablist" aria-label="Reconciliation sections">
        {tabs.map((item) => (
          <button key={item.value} type="button" role="tab" aria-selected={tab === item.value} className={tab === item.value ? 'is-on' : ''} onClick={() => setTab(item.value)} data-testid={`recon-tab-${item.value}`}>
            <Icon className={`ti ${item.icon}`} /> {item.label}
          </button>
        ))}
      </div>

      {optionsError ? <LoadError title="Could Not Load Reconciliation" message={optionsError} onRetry={() => setOptionsKey((key) => key + 1)} /> : null}

      {options && canView && tab === 'settlements' ? <SettlementsTab key={`s-${dataKey}`} options={options} canManage={canManage} showToast={showToast} onChanged={() => {}} headerSlot={headerSlot} /> : null}
      {options && canView && tab === 'issues' ? <IssuesTab options={options} canManage={canManage} showToast={showToast} onChanged={changed} headerSlot={headerSlot} /> : null}
      {options && canView && tab === 'unsettled' ? <UnsettledTab options={options} canManage={canManage} showToast={showToast} onOpenSettings={() => setSettingsOpen(true)} headerSlot={headerSlot} /> : null}
      {options && canView && tab === 'fees' ? <FeesTab options={options} showToast={showToast} headerSlot={headerSlot} /> : null}
      {options && canGst && tab === 'gst' ? <GstExportTab options={options} showToast={showToast} /> : null}

      {settingsOpen && options ? (
        <SettingsDrawer
          options={options}
          onClose={() => setSettingsOpen(false)}
          onSaved={(settings) => {
            setSettingsOpen(false);
            setOptions((current) => ({ ...current, settings }));
            showToast('success', 'Settings Saved', `A payment is late after ${settings.unsettledAfterDays} ${settings.unsettledAfterDays === 1 ? 'day' : 'days'}.`);
          }}
        />
      ) : null}
    </section>
  );
}
