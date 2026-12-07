import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ToastRegion from '../components/ToastRegion';
import LocationPicker from '../components/LocationPicker';
import FilterDropdown from '../components/FilterDropdown';
import Icon from '../components/Icon';
import Select from '../components/Select';
import { confirmDialog } from '../components/DialogHost';
import HeaderActions from '../components/HeaderActions';
import AssetFormDrawer from '../components/assets/AssetFormDrawer';
import AssetDetailDrawer, { AssetQr } from '../components/assets/AssetDetailDrawer';
import { Can, usePermission } from '../lib/userStore';
import { PERMS } from '../lib/permissions';
import { apiErrorMessage } from '../lib/api';
import {
  ASSET_TYPES, ASSET_TYPE_OPTIONS, PAYMENT_MODES, listAllAssets, listAssets, setAssetStatus,
} from '../lib/assetsApi';
import { formatDate, formatINR, isoToEpoch, rupeesToPaise, todayIso } from '../lib/assetModel';
import { downloadQrStickerPdf, qrPdfFileName, STICKER_LAYOUT } from '../lib/assetQr';
import { downloadCsv } from '../lib/reportExport';
import { currencySymbol, paiseToRupeesNumber } from '../lib/money';
import { formatInstitute, timeZoneLabel } from '../lib/instituteTime';
import { downloadXlsx } from '../lib/xlsxExport';
import './OrdersPage.css';
import './AssetsPage.css';

const PAGE_SIZE_OPTIONS = [20, 50, 100];

const TYPE_ICONS = { 1: 'ti-mobile', 2: 'ti-package', 3: 'ti-book', 4: 'ti-bolt', 5: 'ti-layout-grid2' };

const STATUS_OPTIONS = [
  { value: '', label: 'All Status' },
  { value: 'active', label: 'Active' },
  { value: 'inactive', label: 'Inactive' },
];

const TYPE_FILTER_OPTIONS = [{ value: '', label: 'All Types' }, ...ASSET_TYPE_OPTIONS.map((o) => ({ value: String(o.value), label: o.label }))];

const EMPTY_FILTERS = { location: null, purchasedFrom: '', purchasedTo: '', valueMin: '', valueMax: '', valueBasis: 'invoice' };

function pageNumbers(current, total) {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  if (current <= 4) return [1, 2, 3, 4, 5, '…', total];
  if (current >= total - 3) return [1, '…', total - 4, total - 3, total - 2, total - 1, total];
  return [1, '…', current - 1, current, current + 1, '…', total];
}

const EXPORT_COLUMNS = [
  { label: 'Asset ID', value: (a) => a.assetCode },
  { label: 'Asset Name', value: (a) => a.name },
  { label: 'Type', value: (a) => a.typeLabel || ASSET_TYPES[a.type] || '' },
  { label: 'Brand', value: (a) => a.brand || '' },
  { label: 'Serial / Code', value: (a) => a.serialNumber || '' },
  { label: 'Location', value: (a) => a.locationName || '' },
  { label: 'Purchase Date', value: (a) => formatDate(a.purchasedDate) },
  { label: 'Date Put to Use', value: (a) => (a.putToUseDate ? formatDate(a.putToUseDate) : '') },
  { label: 'Value Excl. GST', value: (a) => (a.valueExclGst != null ? a.valueExclGst : ''), numeric: true, money: true },
  { label: 'GST Amount', value: (a) => (a.gstAmount != null ? a.gstAmount : ''), numeric: true, money: true },
  { label: 'Total Invoice Amount', value: (a) => a.totalInvoiceAmount, numeric: true, money: true },
  { label: 'Yearly Depreciation %', value: (a) => a.yearlyDepreciationPercentage || 0, numeric: true },
  { label: 'Current Value', value: (a) => a.currentValue, numeric: true, money: true },
  { label: 'Current Value Basis', value: (a) => (a.currentValueIsManual ? 'Manual' : 'Calculated') },
  { label: 'Vendor', value: (a) => a.vendorName || '' },
  { label: 'Vendor GSTIN', value: (a) => a.vendorGstin || '' },
  { label: 'Mode of Payment', value: (a) => a.paymentModeLabel || PAYMENT_MODES[a.paymentMode] || '' },
  { label: 'Status', value: (a) => (a.active ? 'Active' : 'Inactive') },
  { label: 'Invoice', value: (a) => (a.invoiceURL ? 'Yes' : 'No') },
];

export default function AssetsPage() {
  const { can } = usePermission();
  const canEdit = can(PERMS.ASSETS_EDIT);
  const canExport = can(PERMS.ASSETS_EXPORT);
  const canInvoice = can(PERMS.ASSETS_INVOICE_EDIT);

  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [filterDraft, setFilterDraft] = useState(EMPTY_FILTERS);
  const [filterOpen, setFilterOpen] = useState(false);

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [sortBy, setSortBy] = useState('createdAt');
  const [sortOrder, setSortOrder] = useState('DESC');

  const [rows, setRows] = useState([]);
  const [pagination, setPagination] = useState({ total: 0, lastPage: 1 });
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [reload, setReload] = useState(0);

  const [selected, setSelected] = useState(() => new Map()); // id → { id, assetCode, name }
  const [selectingAll, setSelectingAll] = useState(false);
  const [qrBusy, setQrBusy] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [exporting, setExporting] = useState('');
  const exportRef = useRef(null);

  const [formAsset, setFormAsset] = useState(null); // null | 'new' | asset
  const [detailId, setDetailId] = useState(null);
  const [qrPeek, setQrPeek] = useState(null); // asset
  const [menuId, setMenuId] = useState(null);
  const menuRef = useRef(null);

  const [toasts, setToasts] = useState([]);
  const toastId = useRef(0);
  const notify = useCallback((type, title, message) => {
    toastId.current += 1;
    const id = toastId.current;
    setToasts((cur) => [...cur, { id, type, title, message }]);
    window.setTimeout(() => setToasts((cur) => cur.filter((t) => t.id !== id)), 5000);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => setQ(search.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  // Escape closes the row menu, the export menu and the QR dialog.
  useEffect(() => {
    function onKey(event) {
      if (event.key !== 'Escape') return;
      setMenuId(null);
      setExportOpen(false);
      setQrPeek(null);
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    function onDoc(event) {
      if (exportRef.current && !exportRef.current.contains(event.target)) setExportOpen(false);
      if (menuRef.current && !event.target.closest?.('.kebab-menu-container')) setMenuId(null);
    }
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  const query = useMemo(() => ({
    q: q || undefined,
    filterBy: statusFilter || 'all',
    type: typeFilter || undefined,
    locationId: filters.location?.id || undefined,
    purchasedFrom: isoToEpoch(filters.purchasedFrom) ?? undefined,
    // Through the end of the "to" day.
    purchasedTo: filters.purchasedTo ? isoToEpoch(filters.purchasedTo) + 86399 : undefined,
    valueMin: rupeesToPaise(filters.valueMin) ?? undefined,
    valueMax: rupeesToPaise(filters.valueMax) ?? undefined,
    valueBasis: filters.valueMin || filters.valueMax ? filters.valueBasis : undefined,
    sortBy,
    sortOrder,
  }), [q, statusFilter, typeFilter, filters, sortBy, sortOrder]);

  useEffect(() => { setPage(1); }, [query, pageSize]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    listAssets({ ...query, page, size: pageSize })
      .then((res) => {
        if (cancelled) return;
        setRows(res.rows);
        setPagination({ total: Number(res.pagination.total || 0), lastPage: Math.max(1, Number(res.pagination.lastPage || 1)) });
        setSummary(res.summary || null);
      })
      .catch((err) => {
        if (cancelled) return;
        setRows([]);
        setPagination({ total: 0, lastPage: 1 });
        setSummary(null);
        setLoadError(apiErrorMessage(err, 'Could not load assets.'));
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [query, page, pageSize, reload]);

  const refresh = useCallback(() => setReload((n) => n + 1), []);

  const moreFilterCount = (filters.location ? 1 : 0) + (filters.valueMin || filters.valueMax ? 1 : 0);
  const anyFilter = Boolean(search || statusFilter || typeFilter || filters.purchasedFrom || filters.purchasedTo || moreFilterCount);

  function clearAll() {
    setSearch('');
    setStatusFilter('');
    setTypeFilter('');
    setFilters(EMPTY_FILTERS);
  }

  function toggleSort(column) {
    if (sortBy === column) setSortOrder((o) => (o === 'ASC' ? 'DESC' : 'ASC'));
    else { setSortBy(column); setSortOrder(column === 'name' ? 'ASC' : 'DESC'); }
  }

  function sortIcon(column) {
    if (sortBy !== column) return 'ti-arrows-vertical';
    return sortOrder === 'ASC' ? 'ti-arrow-up' : 'ti-arrow-down';
  }

  // ── Selection ──
  const pageAllSelected = rows.length > 0 && rows.every((r) => selected.has(r.id));
  const pageSomeSelected = rows.some((r) => selected.has(r.id));

  function toggleRow(asset) {
    setSelected((cur) => {
      const next = new Map(cur);
      if (next.has(asset.id)) next.delete(asset.id);
      else next.set(asset.id, { id: asset.id, assetCode: asset.assetCode, name: asset.name });
      return next;
    });
  }

  function togglePage() {
    setSelected((cur) => {
      const next = new Map(cur);
      if (pageAllSelected) rows.forEach((r) => next.delete(r.id));
      else rows.forEach((r) => next.set(r.id, { id: r.id, assetCode: r.assetCode, name: r.name }));
      return next;
    });
  }

  async function selectAllMatching() {
    setSelectingAll(true);
    try {
      const all = await listAllAssets(query);
      setSelected((cur) => {
        const next = new Map(cur);
        all.forEach((a) => next.set(a.id, { id: a.id, assetCode: a.assetCode, name: a.name }));
        return next;
      });
    } catch (err) {
      notify('error', 'Could not select all', apiErrorMessage(err));
    } finally {
      setSelectingAll(false);
    }
  }

  async function generateQrPdf() {
    const codes = [...selected.values()].sort((a, b) => a.id - b.id).map((a) => a.assetCode);
    if (!codes.length) return;
    setQrBusy(true);
    try {
      await downloadQrStickerPdf(codes, qrPdfFileName());
      const pages = Math.ceil(codes.length / (STICKER_LAYOUT.cols * STICKER_LAYOUT.rows));
      notify('success', 'QR PDF ready', `${codes.length} sticker${codes.length === 1 ? '' : 's'} on ${pages} A4 page${pages === 1 ? '' : 's'} (1″ × 1″).`);
    } catch (err) {
      notify('error', 'Could not build the PDF', err.message);
    } finally {
      setQrBusy(false);
    }
  }

  // ── Export ──
  async function runExport(kind) {
    setExportOpen(false);
    setExporting(kind);
    try {
      const all = await listAllAssets(query);
      if (!all.length) { notify('info', 'Nothing to export', 'No assets match the filters.'); return; }
      const stamp = todayIso();
      const meta = [
        ['Assets register', `Exported ${formatInstitute(Date.now())} ${timeZoneLabel()}`],
        ['Filters', describeFilters()],
      ];
      // A money column is headed with the currency's symbol: "Current Value (₹)".
      const label = (c) => (c.money ? `${c.label} (${currencySymbol()})` : c.label);
      if (kind === 'csv') {
        downloadCsv(`Assets_${stamp}.csv`, {
          meta,
          // Money columns hold minor units; the CSV writes them as major units with the currency's decimals.
          columns: EXPORT_COLUMNS.map((c) => ({ label: label(c), money: c.money })),
          rows: all.map((a) => EXPORT_COLUMNS.map((c) => c.value(a))),
        });
      } else {
        downloadXlsx(`Assets_${stamp}.xlsx`, {
          sheetName: 'Assets',
          // Money cells as major-unit numbers of each asset's currency, not minor units.
          rows: [EXPORT_COLUMNS.map(label), ...all.map((a) => EXPORT_COLUMNS.map((c) => (c.money ? paiseToRupeesNumber(c.value(a), { currency: a.currency }) : c.value(a))))],
          boldRows: [0],
        });
      }
      notify('success', 'Export ready', `${all.length} asset${all.length === 1 ? '' : 's'} exported to ${kind === 'csv' ? 'CSV' : 'Excel'}.`);
    } catch (err) {
      notify('error', 'Export failed', apiErrorMessage(err));
    } finally {
      setExporting('');
    }
  }

  function describeFilters() {
    const parts = [];
    if (q) parts.push(`Search "${q}"`);
    if (statusFilter) parts.push(`Status ${statusFilter}`);
    if (typeFilter) parts.push(`Type ${ASSET_TYPES[typeFilter]}`);
    if (filters.location) parts.push(`Location ${filters.location.name}`);
    if (filters.purchasedFrom || filters.purchasedTo) parts.push(`Purchased ${filters.purchasedFrom || '…'} to ${filters.purchasedTo || '…'}`);
    if (filters.valueMin || filters.valueMax) parts.push(`${filters.valueBasis === 'current' ? 'Current value' : 'Invoice amount'} ${currencySymbol()}${filters.valueMin || '0'} to ${filters.valueMax ? `${currencySymbol()}${filters.valueMax}` : '∞'}`);
    return parts.join('; ') || 'None';
  }

  // ── Row actions ──
  async function toggleStatus(asset) {
    setMenuId(null);
    const next = asset.active ? 0 : 1;
    if (!next && !(await confirmDialog({
      title: 'Mark as inactive',
      message: `${asset.assetCode} · ${asset.name} will be marked inactive. You can mark it active again later.`,
      confirmLabel: 'Mark Inactive',
    }))) return;
    try {
      await setAssetStatus(asset.id, next);
      notify('success', 'Status updated', `${asset.assetCode} is now ${next ? 'active' : 'inactive'}.`);
      refresh();
    } catch (err) {
      notify('error', 'Could not update status', apiErrorMessage(err));
    }
  }

  // Close the row menu, then run the chosen action.
  function rowAction(run) {
    setMenuId(null);
    run();
  }

  async function editFromDetail(asset) {
    setDetailId(null);
    // The detail payload is the full asset already.
    setFormAsset(asset);
  }

  function onSaved(saved) {
    setFormAsset(null);
    refresh();
    if (saved?.id) setDetailId(saved.id);
  }

  function applyFilters() {
    setFilters(filterDraft);
    setFilterOpen(false);
  }

  const total = pagination.total;
  const safePage = Math.min(page, pagination.lastPage);
  const start = total === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const end = Math.min(safePage * pageSize, total);
  const selectedCount = selected.size;
  const colCount = 13;
  const stat = (value) => (summary ? value : '…');

  return (
    <section className="assets-page orders-page data-table-page">
      <ToastRegion toasts={toasts} onDismiss={(id) => setToasts((cur) => cur.filter((t) => t.id !== id))} />

      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="ti ti-package" /></span>
          <div>
            <h2>Assets</h2>
            <p>Everything the company owns: one record, one Asset ID, one QR sticker, one invoice and one image per item.</p>
          </div>
        </div>
        <HeaderActions
          actions={[
            canEdit && { key: 'add', icon: 'ti-plus', label: 'Add Asset', onSelect: () => setFormAsset('new') },
            canExport && { key: 'xlsx', icon: 'ti-file-spreadsheet', label: exporting ? 'Exporting…' : 'Export to Excel (.xlsx)', note: `${total} matching asset${total === 1 ? '' : 's'}, filters applied`, disabled: !total || !!exporting, onSelect: () => runExport('xlsx') },
            canExport && { key: 'csv', icon: 'ti-file', label: 'Export to CSV', note: `${total} matching asset${total === 1 ? '' : 's'}, filters applied`, disabled: !total || !!exporting, onSelect: () => runExport('csv') },
          ]}
        />
      </div>

      <div className="orders-stats-row" aria-live="polite">
        <StatCard icon="ti-package" tone="indigo" value={stat(summary?.count)} label="Total Assets" />
        <StatCard icon="ti-check" tone="green" value={stat(summary ? `${summary.active} / ${summary.inactive}` : '')} label="Active / Inactive" />
        <StatCard icon="ti-receipt" tone="teal" value={stat(summary ? formatINR(summary.invoiceTotal, { currency: summary.currency }) : '')} label="Total Invoice Amount" />
        <StatCard icon="ti-stats-down" tone="orange" value={stat(summary ? formatINR(summary.currentTotal, { currency: summary.currency }) : '')} label="Current Value" />
      </div>

      <div className="filter-bar payments-filter-bar">
        <div className="search-wrapper">
          <Icon className={`ti ${search ? 'ti-close' : 'ti-search'}`} onClick={() => setSearch('')} />
          <input
            type="text"
            className="search-input"
            placeholder="Search by name, brand, serial, vendor or Asset ID (A001)..."
            value={search}
            maxLength={80}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Search assets"
          />
        </div>
        <FilterDropdown label="All Status" ariaLabel="Filter by status" value={statusFilter} options={STATUS_OPTIONS} onChange={setStatusFilter} />
        <FilterDropdown label="All Types" ariaLabel="Filter by type" value={typeFilter} options={TYPE_FILTER_OPTIONS} onChange={setTypeFilter} />
        <label className="co-date-filter">From
          <input type="date" value={filters.purchasedFrom} max={filters.purchasedTo || undefined} onChange={(e) => setFilters((cur) => ({ ...cur, purchasedFrom: e.target.value }))} aria-label="Purchased from" />
        </label>
        <label className="co-date-filter">To
          <input type="date" value={filters.purchasedTo} min={filters.purchasedFrom || undefined} onChange={(e) => setFilters((cur) => ({ ...cur, purchasedTo: e.target.value }))} aria-label="Purchased until" />
        </label>
        <div className="filter-dropdown">
          <button type="button" className={`filter-dropdown-btn${moreFilterCount ? ' active' : ''}`} onClick={() => { setFilterDraft(filters); setFilterOpen(true); }}>
            <span>{moreFilterCount ? `Location & Value (${moreFilterCount})` : 'Location & Value'}</span>
            <Icon className="ti ti-filter" />
          </button>
        </div>
        {anyFilter ? <button type="button" className="payments-clear-btn" onClick={clearAll}><Icon className="ti ti-close" /> Clear</button> : null}
      </div>

      {selectedCount ? (
        <div className="as-selection-bar" role="region" aria-label="Selected assets">
          <span><strong>{selectedCount}</strong> selected</span>
          {pageAllSelected && total > selectedCount ? (
            <button type="button" className="as-link" onClick={selectAllMatching} disabled={selectingAll}>
              {selectingAll ? 'Selecting…' : `Select all ${total} matching`}
            </button>
          ) : null}
          <button type="button" className="as-link" onClick={() => setSelected(new Map())}>Clear selection</button>
          <button type="button" className="legacy-btn legacy-btn-primary as-qr-btn" onClick={generateQrPdf} disabled={qrBusy}>
            <Icon className={`ti ${qrBusy ? 'ti-reload as-spin' : 'ti-qr'}`} /> {qrBusy ? 'Building PDF…' : 'Generate QR PDF'}
          </button>
        </div>
      ) : null}

      {!loading && loadError ? (
        <div className="empty-state" role="alert">
          <Icon className="ti ti-alert" />
          <h4>Could Not Load Assets</h4>
          <p>{loadError}</p>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={refresh}><Icon className="ti ti-reload" /> Retry</button>
        </div>
      ) : null}

      {!loading && !loadError && rows.length === 0 ? (
        <div className="empty-state">
          <Icon className="ti ti-package" />
          <h4>{anyFilter ? 'No Assets Found' : 'No Assets Yet'}</h4>
          {anyFilter
            ? <p>No asset matches your search or filters. <button type="button" onClick={clearAll}>Clear all filters</button></p>
            : <p>Add the first asset to start the register.</p>}
        </div>
      ) : null}

      {!loadError && (loading || rows.length > 0) ? (
        <div className="students-table-container as-table-container" ref={menuRef}>
          <div className="as-table-wrap">
            <table className={`students-table as-table${loading ? ' thead-loading' : ''}`}>
              <thead>
                <tr>
                  <th className="as-check-col">
                    <input
                      type="checkbox"
                      aria-label="Select all on this page"
                      checked={pageAllSelected}
                      ref={(el) => { if (el) el.indeterminate = !pageAllSelected && pageSomeSelected; }}
                      onChange={togglePage}
                      disabled={!rows.length}
                    />
                  </th>
                  <th className={`sortable ${sortBy === 'id' ? 'active' : ''}`} onClick={() => toggleSort('id')}>Asset ID <Icon className={`sort-icon ti ${sortIcon('id')}`} /></th>
                  <th className={`sortable ${sortBy === 'name' ? 'active' : ''}`} onClick={() => toggleSort('name')}>Asset Name <Icon className={`sort-icon ti ${sortIcon('name')}`} /></th>
                  <th>Type</th>
                  <th>Brand</th>
                  <th>Serial / Code</th>
                  <th>Location</th>
                  <th className={`sortable ${sortBy === 'purchasedDate' ? 'active' : ''}`} onClick={() => toggleSort('purchasedDate')}>Purchase Date <Icon className={`sort-icon ti ${sortIcon('purchasedDate')}`} /></th>
                  <th className={`sortable ${sortBy === 'putToUseDate' ? 'active' : ''}`} onClick={() => toggleSort('putToUseDate')}>Put to Use <Icon className={`sort-icon ti ${sortIcon('putToUseDate')}`} /></th>
                  <th className={`sortable as-num ${sortBy === 'valueOriginal' ? 'active' : ''}`} onClick={() => toggleSort('valueOriginal')}>Total Invoice <Icon className={`sort-icon ti ${sortIcon('valueOriginal')}`} /></th>
                  <th className={`sortable as-num ${sortBy === 'currentValue' ? 'active' : ''}`} onClick={() => toggleSort('currentValue')}>Current Value <Icon className={`sort-icon ti ${sortIcon('currentValue')}`} /></th>
                  <th className="center-align">Status</th>
                  <th className="center-align actions-column">Actions</th>
                </tr>
              </thead>
              <tbody>
                {loading ? Array.from({ length: 8 }, (_, i) => (
                  <tr key={`sk-${i}`}>{Array.from({ length: colCount }, (_, j) => <td key={j}><div className="table-skeleton medium" /></td>)}</tr>
                )) : rows.map((asset) => (
                  <tr
                    key={asset.id}
                    className={`as-row${selected.has(asset.id) ? ' is-selected' : ''}${!asset.active ? ' is-inactive' : ''}${menuId === asset.id ? ' row-active-menu' : ''}`}
                    onClick={(e) => { if (!e.target.closest('button, a, input, label, .kebab-menu-container')) setDetailId(asset.id); }}
                  >
                    <td className="as-check-col">
                      <input type="checkbox" aria-label={`Select ${asset.assetCode}`} checked={selected.has(asset.id)} onChange={() => toggleRow(asset)} />
                    </td>
                    <td><span className="as-code-chip">{asset.assetCode}</span></td>
                    <td>
                      <div className="as-name-cell">
                        <span className="as-thumb">{asset.imageURL ? <img src={asset.imageURL} alt="" loading="lazy" /> : <Icon className={`ti ${TYPE_ICONS[asset.type] || 'ti-package'}`} />}</span>
                        <span className="as-name">{asset.name}{asset.invoiceURL ? <Icon className="ti ti-clip as-has-invoice" title="Invoice attached" aria-label="Invoice attached" /> : null}</span>
                      </div>
                    </td>
                    <td><span className="batch-course-badge"><Icon className={`ti ${TYPE_ICONS[asset.type] || 'ti-layout-grid2'}`} /> {asset.typeLabel || ASSET_TYPES[asset.type] || '—'}</span></td>
                    <td>{asset.brand || <span className="as-muted">—</span>}</td>
                    <td>{asset.serialNumber ? <code className="as-serial" title={asset.serialNumber}>{asset.serialNumber}</code> : <span className="as-muted">—</span>}</td>
                    <td className="as-location">{asset.locationName || <span className="as-muted">#{asset.locationId}</span>}</td>
                    <td className="as-nowrap">{formatDate(asset.purchasedDate)}</td>
                    <td className="as-nowrap">{asset.putToUseDate ? formatDate(asset.putToUseDate) : <span className="as-muted">—</span>}</td>
                    <td className="as-num">{formatINR(asset.totalInvoiceAmount, { currency: asset.currency })}</td>
                    <td className="as-num"><strong>{formatINR(asset.currentValue, { currency: asset.currency })}</strong>{asset.currentValueIsManual ? <span className="as-manual" title="Current value entered manually">manual</span> : null}</td>
                    <td className="center-align"><span className={`status-pill status-${asset.active ? 'active' : 'inactive'}`}>{asset.active ? 'Active' : 'Inactive'}</span></td>
                    <td className={`center-align actions-column ${menuId === asset.id ? 'cell-active-menu' : ''}`}>
                      <div className="kebab-menu-container">
                        <button
                          type="button"
                          className="kebab-button"
                          aria-label={`Actions for ${asset.assetCode}`}
                          aria-haspopup="menu"
                          aria-expanded={menuId === asset.id}
                          onClick={(e) => { e.stopPropagation(); setMenuId((cur) => (cur === asset.id ? null : asset.id)); }}
                        >
                          <Icon className="ti ti-more-alt" />
                        </button>
                        <div className={`kebab-dropdown ${menuId === asset.id ? 'active' : ''}`} role="menu">
                          <button type="button" role="menuitem" className="kebab-dropdown-item view-profile" onClick={() => rowAction(() => setDetailId(asset.id))}>
                            <Icon className="ti ti-eye" />
                            <span className="item-label">View Details</span>
                          </button>
                          {canEdit ? (
                            <button type="button" role="menuitem" className="kebab-dropdown-item edit-action" onClick={() => rowAction(() => setFormAsset(asset))}>
                              <Icon className="ti ti-pencil" />
                              <span className="item-label">Edit Asset</span>
                            </button>
                          ) : null}
                          <button type="button" role="menuitem" className="kebab-dropdown-item view-profile" onClick={() => rowAction(() => setQrPeek(asset))}>
                            <Icon className="ti ti-qr" />
                            <span className="item-label">View QR Code</span>
                          </button>
                          <button type="button" role="menuitem" className="kebab-dropdown-item view-profile" onClick={() => rowAction(() => downloadQrStickerPdf([asset.assetCode], `Assets_QR_${asset.assetCode}.pdf`))}>
                            <Icon className="ti ti-printer" />
                            <span className="item-label">Download QR Sticker</span>
                          </button>
                          {asset.invoiceURL ? (
                            <a role="menuitem" className="kebab-dropdown-item view-profile" href={asset.invoiceURL} target="_blank" rel="noopener noreferrer" onClick={() => setMenuId(null)}>
                              <Icon className="ti ti-file" />
                              <span className="item-label">View Invoice</span>
                            </a>
                          ) : null}
                          {canEdit ? (
                            <button type="button" role="menuitem" className={`kebab-dropdown-item ${asset.active ? 'danger-action' : 'enable-action'}`} onClick={() => toggleStatus(asset)}>
                              <Icon className={`ti ${asset.active ? 'ti-power-off' : 'ti-reload'}`} />
                              <span className="item-label">{asset.active ? 'Mark Inactive' : 'Mark Active'}</span>
                            </button>
                          ) : null}
                        </div>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {total > 0 ? (
            <div className="pagination-container">
              <div className="pagination-info">
                <span>Showing {start} to {end} of {total} entries</span>
                <Select className="page-size-select" value={pageSize} onChange={(e) => setPageSize(Number(e.target.value))} aria-label="Rows per page">
                  {PAGE_SIZE_OPTIONS.map((s) => <option key={s} value={s}>Show {s}</option>)}
                </Select>
              </div>
              <div className="pagination-controls">
                <button type="button" className="pagination-btn" disabled={safePage === 1} onClick={() => setPage((p) => Math.max(1, p - 1))}><Icon className="ti ti-angle-left" /> Previous</button>
                {pageNumbers(safePage, pagination.lastPage).map((p, i) => (p === '…'
                  ? <span key={`e${i}`} className="pagination-btn as-ellipsis">…</span>
                  : <button key={p} type="button" className={`pagination-btn ${safePage === p ? 'active' : ''}`} onClick={() => setPage(p)}>{p}</button>))}
                <button type="button" className="pagination-btn" disabled={safePage === pagination.lastPage} onClick={() => setPage((p) => Math.min(pagination.lastPage, p + 1))}>Next <Icon className="ti ti-angle-right" /></button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {filterOpen ? (
        <div className="legacy-modal-backdrop is-drawer active" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setFilterOpen(false); }}>
          <div className="legacy-modal-dialog" role="dialog" aria-modal="true" aria-label="Location and value filters">
            <div className="legacy-modal-header">
              <h3><Icon className="ti ti-filter" /> Location &amp; Value</h3>
              <button type="button" className="legacy-modal-close" onClick={() => setFilterOpen(false)} aria-label="Close"><Icon className="ti ti-close" /></button>
            </div>
            <div className="legacy-modal-body form-modal as-filter-body">
              <div className="asset-form-section">
                <div className="asset-form-section-title"><Icon className="ti ti-location-pin" /> Location</div>
                <LocationPicker
                  value={filterDraft.location?.id || null}
                  initialLabel={filterDraft.location?.name || ''}
                  placeholder="Any location"
                  onChange={(sel) => setFilterDraft((cur) => ({ ...cur, location: sel ? { id: sel.id, name: sel.name } : null }))}
                />
              </div>
              <div className="asset-form-section">
                <div className="asset-form-section-title"><Icon className="ti ti-money" /> Value Range</div>
                <div className="as-segment" role="radiogroup" aria-label="Compare value by">
                  {[['invoice', 'Total invoice amount'], ['current', 'Current value']].map(([value, label]) => (
                    <button key={value} type="button" role="radio" aria-checked={filterDraft.valueBasis === value} className={filterDraft.valueBasis === value ? 'is-on' : ''} onClick={() => setFilterDraft((cur) => ({ ...cur, valueBasis: value }))}>{label}</button>
                  ))}
                </div>
                <div className="as-range">
                  {['valueMin', 'valueMax'].map((key, i) => (
                    <React.Fragment key={key}>
                      {i === 1 ? <span className="as-range-sep">–</span> : null}
                      <label className="field-cell">
                        <div className="float-field">
                          <input className="float-control" inputMode="decimal" placeholder=" " value={filterDraft[key]} onChange={(e) => setFilterDraft((cur) => ({ ...cur, [key]: e.target.value }))} />
                          <span className="float-label">{i === 0 ? `Min value (${currencySymbol()})` : `Max value (${currencySymbol()})`}</span>
                        </div>
                      </label>
                    </React.Fragment>
                  ))}
                </div>
              </div>
            </div>
            <div className="legacy-modal-footer">
              <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setFilterDraft((cur) => ({ ...EMPTY_FILTERS, purchasedFrom: cur.purchasedFrom, purchasedTo: cur.purchasedTo }))}><Icon className="ti ti-reload" /> Reset</button>
              <button type="button" className="legacy-btn legacy-btn-success" onClick={applyFilters}><Icon className="ti ti-check" /> Apply Filters</button>
            </div>
          </div>
        </div>
      ) : null}

      {qrPeek ? (
        <div className="legacy-modal-backdrop active" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setQrPeek(null); }}>
          <div className="legacy-modal-dialog as-qr-dialog" role="dialog" aria-modal="true" aria-label={`QR code for ${qrPeek.assetCode}`}>
            <div className="legacy-modal-header">
              <h3><Icon className="ti ti-qr" /> QR Code</h3>
              <button type="button" className="legacy-modal-close" onClick={() => setQrPeek(null)} aria-label="Close"><Icon className="ti ti-close" /></button>
            </div>
            <div className="legacy-modal-body as-qr-peek">
              <AssetQr code={qrPeek.assetCode} size={220} />
              <p>{qrPeek.name}</p>
            </div>
            <div className="legacy-modal-footer">
              <button type="button" className="legacy-btn legacy-btn-default" onClick={() => { setQrPeek(null); setDetailId(qrPeek.id); }}>Open asset</button>
              <button type="button" className="legacy-btn legacy-btn-primary" onClick={async () => { const { downloadQrPng } = await import('../lib/assetQr'); downloadQrPng(qrPeek.assetCode); }}><Icon className="ti ti-download" /> Download PNG</button>
            </div>
          </div>
        </div>
      ) : null}

      {detailId ? (
        <AssetDetailDrawer
          assetId={detailId}
          can={{ edit: canEdit, invoice: canInvoice }}
          onClose={() => setDetailId(null)}
          onEdit={editFromDetail}
          onChanged={refresh}
          notify={notify}
        />
      ) : null}

      {formAsset ? (
        <AssetFormDrawer
          asset={formAsset === 'new' ? null : formAsset}
          canUploadInvoice={canInvoice}
          onClose={() => setFormAsset(null)}
          onSaved={onSaved}
          notify={notify}
        />
      ) : null}
    </section>
  );
}

function StatCard({ icon, tone, value, label }) {
  return (
    <div className="stat-card">
      <div className={`stat-icon ${tone}`}><Icon className={`ti ${icon}`} /></div>
      <div className="stat-info"><h3>{value}</h3><p>{label}</p></div>
    </div>
  );
}
