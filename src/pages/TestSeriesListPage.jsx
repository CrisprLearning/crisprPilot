import React, { useEffect, useRef, useState } from 'react';
import ToastRegion from '../components/ToastRegion';
import { createExamSeries, examError } from '../lib/examApi';
import Icon from '../components/Icon';

// The exam module's admin API can create a test series (create-exam-series)
// but has no endpoint to list, read, edit or delete one, and none to list the
// exams a series is built from. So this page offers creation only: a series is
// a list of exam IDs, each with how it may be taken.

function blankExamRow(key) {
  return { key, testId: '', accessType: 'premium', multipleAttempts: false };
}

export default function TestSeriesListPage() {
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [createdKeys, setCreatedKeys] = useState([]);
  const [toasts, setToasts] = useState([]);
  const toastIdRef = useRef(0);

  function showToast(type, title, message) {
    const id = toastIdRef.current + 1;
    toastIdRef.current = id;
    setToasts((current) => [...current, { id, type, title, message }]);
    window.setTimeout(() => setToasts((current) => current.filter((toast) => toast.id !== id)), 5000);
  }

  function handleCreated(displayKey) {
    setCreateModalOpen(false);
    if (displayKey) setCreatedKeys((current) => [displayKey, ...current]);
    showToast('success', 'Success', displayKey ? `Test series created. Display key: ${displayKey}` : 'Test series created.');
  }

  function copyKey(key) {
    navigator.clipboard?.writeText(key)
      .then(() => showToast('success', 'Copied', 'Display key copied.'))
      .catch(() => showToast('error', 'Copy failed', 'Could not copy the display key.'));
  }

  return (
    <section className="test-series-list-page data-table-page">
      <ToastRegion toasts={toasts} onDismiss={(id) => setToasts((current) => current.filter((toast) => toast.id !== id))} />

      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="fa fa-tasks" /></span>
          <div>
            <h2>Test Series Management</h2>
            <p>Group exams into a test series and assign free or premium access per exam.</p>
          </div>
        </div>
        <button type="button" className="create-test-series-btn" onClick={() => setCreateModalOpen(true)}>
          <Icon className="ti ti-plus" /> Create Test Series
        </button>
      </div>

      {createdKeys.length > 0 ? (
        <div className="info-banner" style={{ marginBottom: 20 }}>
          <strong>Created in this session</strong>
          <div style={{ display: 'grid', gap: 6, marginTop: 8 }}>
            {createdKeys.map((key) => (
              <div key={key} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <code>{key}</code>
                <button type="button" className="filter-clear-btn" onClick={() => copyKey(key)}>
                  <Icon className="ti ti-files" /> Copy
                </button>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      <div className="empty-state">
        <Icon className="ti ti-clipboard" />
        <h3>The test series list is not connected to the API yet</h3>
        <p>
          The API can create a test series, but it has no endpoint to list, edit or delete them,
          so the series that exist cannot be shown here.
        </p>
        <button type="button" className="btn btn-success" onClick={() => setCreateModalOpen(true)}>
          <Icon className="ti ti-plus" /> Create Test Series
        </button>
      </div>

      {createModalOpen ? (
        <CreateSeriesModal
          onClose={() => setCreateModalOpen(false)}
          onCreated={handleCreated}
          onError={(message) => showToast('error', 'Could not create the test series', message)}
        />
      ) : null}
    </section>
  );
}

function CreateSeriesModal({ onClose, onCreated, onError }) {
  const rowSeqRef = useRef(1);
  const [rows, setRows] = useState(() => [blankExamRow('row-1')]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const onKeyDown = (event) => { if (event.key === 'Escape' && !saving) onClose(); };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose, saving]);

  function updateRow(key, patch) {
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  }

  function addRow() {
    rowSeqRef.current += 1;
    setRows((current) => [...current, blankExamRow(`row-${rowSeqRef.current}`)]);
  }

  function removeRow(key) {
    setRows((current) => (current.length > 1 ? current.filter((row) => row.key !== key) : current));
  }

  const ids = rows.map((row) => row.testId.trim());
  const allValid = ids.every((id) => /^\d+$/.test(id) && Number(id) > 0);
  const filledIds = ids.filter(Boolean).map(Number);
  const hasDuplicates = new Set(filledIds).size !== filledIds.length;
  const canSave = allValid && !hasDuplicates && !saving;
  const freeCount = rows.filter((row) => row.accessType === 'free').length;

  async function save() {
    if (!canSave) return;
    setSaving(true);
    try {
      const displayKey = await createExamSeries(rows.map((row) => ({
        testId: Number(row.testId.trim()),
        // 1 = complimentary (open to every enrolled student), 2 = needs full access.
        accessType: row.accessType === 'free' ? 1 : 2,
        multipleAttemptsAllowed: row.multipleAttempts ? 1 : 0,
        reAttemptPeriod: 0,
        solutionAccessType: 0,
      })));
      onCreated(displayKey);
    } catch (err) {
      onError(examError(err).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="crispr-modal-backdrop active"
      role="presentation"
      onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) onClose(); }}
    >
      <div className="crispr-modal-dialog test-series-create-dialog form-modal" role="dialog" aria-modal="true">
        <div className="crispr-modal-header">
          <h3>Create Test Series</h3>
          <button type="button" className="crispr-modal-close" onClick={onClose} disabled={saving}><Icon className="ti ti-close" /></button>
        </div>
        <div className="crispr-modal-body">
          <div className="asset-form-section">
            <div className="form-section-header">
              <div className="asset-form-section-title"><Icon className="ti ti-list-check" /> Exams in the Series <span className="req">*</span></div>
              <div className="selected-exams-summary">
                <SummaryItem label="Exams:" value={rows.length} tone="total" />
                <div className="summary-divider" />
                <SummaryItem label="Free:" value={freeCount} tone="free" />
                <div className="summary-divider" />
                <SummaryItem label="Premium:" value={rows.length - freeCount} tone="premium" />
              </div>
            </div>

            <div className="modal-empty-state" style={{ padding: '12px 16px', textAlign: 'left' }}>
              <p style={{ margin: 0 }}>
                The API does not list exams yet, so add each exam by its numeric ID. The exams must be active and each can be listed once.
              </p>
            </div>

            <div style={{ display: 'grid', gap: 12, marginTop: 16 }}>
              {rows.map((row, index) => (
                <div key={row.key} className="exam-card selected" style={{ cursor: 'default' }}>
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 14 }}>
                    <strong>#{index + 1}</strong>
                    <input
                      type="text"
                      inputMode="numeric"
                      className="form-control"
                      style={{ width: 140 }}
                      placeholder="Exam ID"
                      value={row.testId}
                      onChange={(event) => updateRow(row.key, { testId: event.target.value.replace(/\D/g, '') })}
                    />
                    <div className="radio-group">
                      {['free', 'premium'].map((accessType) => (
                        <label key={accessType} className="radio-option">
                          <input
                            type="radio"
                            name={`access_${row.key}`}
                            value={accessType}
                            checked={row.accessType === accessType}
                            onChange={() => updateRow(row.key, { accessType })}
                          />
                          {accessType === 'free' ? 'Free Access' : 'Premium Access'}
                        </label>
                      ))}
                    </div>
                    <label className="radio-option">
                      <input
                        type="checkbox"
                        checked={row.multipleAttempts}
                        onChange={(event) => updateRow(row.key, { multipleAttempts: event.target.checked })}
                      />
                      Allow multiple attempts
                    </label>
                    <button
                      type="button"
                      className="input-group-clear"
                      style={{ marginLeft: 'auto', borderLeft: '1px solid #dee2e6', borderRadius: 4, padding: '6px 10px' }}
                      title="Remove exam"
                      disabled={rows.length === 1}
                      onClick={() => removeRow(row.key)}
                    >
                      <Icon className="ti ti-trash" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <button type="button" className="legacy-btn legacy-btn-default" style={{ marginTop: 14 }} onClick={addRow}>
              <Icon className="ti ti-plus" /> Add Exam
            </button>

            {hasDuplicates ? (
              <p className="confirm-message" style={{ marginTop: 12, color: '#b42318' }}>Each exam can be listed only once.</p>
            ) : null}
          </div>
        </div>
        <div className="legacy-modal-footer">
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="button" className="legacy-btn legacy-btn-success" disabled={!canSave} onClick={save}>
            {saving ? 'Creating…' : 'Create Test Series'}
          </button>
        </div>
      </div>
    </div>
  );
}

function SummaryItem({ label, value, tone }) {
  return (
    <div className="summary-item">
      <span className="summary-label">{label}</span>
      <span className={`summary-badge ${tone}`}>{value}</span>
    </div>
  );
}
