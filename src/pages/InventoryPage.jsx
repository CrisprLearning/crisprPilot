import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import ToastRegion from '../components/ToastRegion';
import FilterDropdown from '../components/FilterDropdown';
import Select from '../components/Select';
import Icon from '../components/Icon';
import { confirmDialog } from '../components/DialogHost';
import { apiError, apiFieldErrors } from '../lib/api';
import { usePermission } from '../lib/userStore';
import { PERMS } from '../lib/permissions';
import {
  DESCRIPTION_MAX, INVENTORY_TYPES, ISBN_MAX, isValidIsbn, MOVEMENT_REASONS, NAME_MAX, NOTE_MAX, STOCK_MAX, VARIANTS_MAX, VARIANT_LABEL_MAX, VARIANT_NAME_MAX,
  addInventoryVariant, adjustInventoryStock, createInventoryItem, getInventorySummary, inventoryTypeLabel, listInventory,
  listInventoryMovements, removeInventoryVariant, renameInventoryVariant, updateInventoryItem,
} from '../lib/inventoryApi';
import './OrdersPage.css';
import './DeliveryOrdersPage.css';
import './InventoryPage.css';

// The stocked books and merchandise (crispr-api /api/admin/inventory). The
// catalog is the wrapper that is sold; this is what is packed and counted.
// An item is counted on its own, or per variant (T-shirt sizes, the volumes
// of a book). Counts change here by hand, and on their own when a delivery
// order is dispatched or moved back to inventory; every change is in the
// item's movement log. Search, filters and paging are done by the API.

const TYPE_OPTIONS = [{ value: '', label: 'All Types' }, ...INVENTORY_TYPES.map(({ value, label }) => ({ value, label }))];
const STATUS_OPTIONS = [{ value: '', label: 'All Status' }, { value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }];
const PAGE_SIZES = [20, 50, 100];

const count = (n) => Number(n || 0).toLocaleString('en-IN');

function fmtMoment(epoch) {
  if (!epoch) return '';
  return new Date(epoch * 1000).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

export default function InventoryPage() {
  const { can } = usePermission();
  const canEdit = can(PERMS.CATALOG_EDIT);

  const [searchInput, setSearchInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [filterType, setFilterType] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(PAGE_SIZES[0]);

  const [result, setResult] = useState(null);
  const [summary, setSummary] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  const [formTarget, setFormTarget] = useState(null); // 'new' | item
  const [adjustTarget, setAdjustTarget] = useState(null);
  const [logTarget, setLogTarget] = useState(null);
  const [toasts, setToasts] = useState([]);
  const toastIdRef = useRef(0);
  const [openKebabId, setOpenKebabId] = useState(null);
  const menuRef = useRef(null);

  useEffect(() => {
    const closeMenus = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) setOpenKebabId(null);
    };
    document.addEventListener('click', closeMenus);
    return () => document.removeEventListener('click', closeMenus);
  }, []);

  const showToast = useCallback((type, title, message) => {
    const id = toastIdRef.current + 1;
    toastIdRef.current = id;
    setToasts((current) => [...current, { id, type, title, message }]);
    window.setTimeout(() => setToasts((current) => current.filter((toast) => toast.id !== id)), 5000);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearchQuery(searchInput.trim());
      setCurrentPage(1);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    const controller = new AbortController();
    setIsLoading(true);
    setLoadError('');
    listInventory({ q: searchQuery, type: filterType, status: filterStatus, page: currentPage, perPage: pageSize }, { signal: controller.signal })
      .then((data) => {
        setResult(data);
        if (data.rows.length === 0 && data.total > 0 && currentPage > data.lastPage) setCurrentPage(data.lastPage);
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setResult(null);
        setLoadError(apiError(error, 'Could not load the inventory.').message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });
    return () => controller.abort();
  }, [searchQuery, filterType, filterStatus, currentPage, pageSize, reloadKey]);

  useEffect(() => {
    const controller = new AbortController();
    getInventorySummary({ signal: controller.signal }).then(setSummary).catch(() => {
      if (!controller.signal.aborted) setSummary(null);
    });
    return () => controller.abort();
  }, [reloadKey]);

  const reload = useCallback(() => setReloadKey((key) => key + 1), []);
  const hasFilters = Boolean(searchQuery || filterType || filterStatus);
  const clearFilters = () => {
    setSearchInput('');
    setFilterType('');
    setFilterStatus('');
    setCurrentPage(1);
  };

  // An item changed in a drawer or dialog: show it at once, then refresh the counts.
  const itemChanged = useCallback((item) => {
    setResult((current) => (current ? { ...current, rows: current.rows.map((row) => (row.id === item.id ? item : row)) } : current));
    reload();
  }, [reload]);

  async function toggleStatus(item) {
    const next = item.status === 'active' ? 'inactive' : 'active';
    try {
      itemChanged(await updateInventoryItem(item.id, { status: next }));
      showToast('success', item.name, next === 'active' ? 'Active again.' : 'Marked inactive. Its stock is kept.');
    } catch (error) {
      showToast('error', 'Not Updated', apiError(error, 'Could not update this item.').message);
    }
  }

  const rows = result?.rows || [];
  const total = result?.total || 0;
  const totalPages = Math.max(1, result?.lastPage || 1);
  const firstLoad = isLoading && !result;
  const stat = (value) => (summary ? value : '…');

  return (
    <section className="inventory-page orders-page data-table-page">
      <ToastRegion toasts={toasts} onDismiss={(id) => setToasts((current) => current.filter((toast) => toast.id !== id))} />

      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="ti ti-archive" /></span>
          <div>
            <h2>Inventory</h2>
            <p>Books and merchandise in stock. Stock goes down when a delivery order is dispatched and comes back when a called-back order is returned.</p>
          </div>
        </div>
        {canEdit ? (
          <button type="button" className="page-action-button" onClick={() => setFormTarget('new')}><Icon className="ti ti-plus" /> Add Item</button>
        ) : null}
      </div>

      <div className="orders-stats-row">
        <StatCard icon="ti-archive" tone="indigo" value={stat(count(summary?.items))} label="Active Items" />
        <StatCard icon="ti-book" tone="teal" value={stat(count(summary?.books))} label="Books" />
        <StatCard icon="ti-package" tone="green" value={stat(count(summary?.merchandise))} label="Merchandise" />
        <StatCard icon="ti-layers" tone="indigo" value={stat(count(summary?.units))} label="Units In Stock" />
        <StatCard icon="ti-alert" tone="orange" value={stat(count(summary?.outOfStock))} label="Out Of Stock" />
      </div>

      <div className="filter-bar payments-filter-bar">
        <div className="search-wrapper">
          <Icon className={`ti ${searchInput ? 'ti-close' : 'ti-search'}`} onClick={() => setSearchInput('')} />
          <input type="text" className="search-input" placeholder="Search by item name, ISBN, or variant..." value={searchInput} maxLength={80} onChange={(event) => setSearchInput(event.target.value)} aria-label="Search inventory" />
        </div>
        <FilterDropdown label="All Types" value={filterType} options={TYPE_OPTIONS} onChange={(value) => { setFilterType(value); setCurrentPage(1); }} />
        <FilterDropdown label="All Status" value={filterStatus} options={STATUS_OPTIONS} onChange={(value) => { setFilterStatus(value); setCurrentPage(1); }} />
        {hasFilters ? <button type="button" className="payments-clear-btn" onClick={clearFilters}><Icon className="ti ti-close" /> Clear</button> : null}
      </div>

      {!isLoading && loadError ? (
        <div className="empty-state" role="alert">
          <Icon className="ti ti-alert" />
          <h4>Could Not Load The Inventory</h4>
          <p>{loadError}</p>
          <button type="button" className="legacy-btn legacy-btn-default" onClick={reload}><Icon className="ti ti-reload" /> Retry</button>
        </div>
      ) : null}

      {firstLoad ? <div className="co-drawer-state"><Icon className="ti ti-reload co-spin" /> Loading inventory…</div> : null}

      {!loadError && !firstLoad && rows.length > 0 ? (
        <div className="students-table-container" ref={menuRef}>
          <table className={`students-table ${isLoading ? 'co-table-refreshing' : ''}`}>
            <thead>
              <tr>
                <th>Item</th>
                <th>Type</th>
                <th>Variants</th>
                <th>In Stock</th>
                <th>Sold As</th>
                <th>Status</th>
                <th className="actions-column">Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((item) => {
                const typeMeta = INVENTORY_TYPES.find((entry) => entry.value === item.type);
                const emptyVariants = item.variants.filter((variant) => variant.stock <= 0).length;
                return (
                  <tr key={item.id} className={openKebabId === item.id ? 'row-active-menu' : ''}>
                    <td>
                      <span className="inv-name">{item.name}</span>
                      {item.isbn ? <span className="inv-isbn">ISBN {item.isbn}</span> : null}
                      {item.description ? <span className="inv-desc" title={item.description}>{item.description}</span> : null}
                    </td>
                    <td><span className="inv-type"><Icon className={`ti ${typeMeta?.icon || 'ti-package'}`} /> {inventoryTypeLabel(item.type)}</span></td>
                    <td>
                      {item.variants.length > 0 ? (
                        <>
                          {item.variantLabel ? <span className="inv-variant-label">{item.variantLabel}</span> : null}
                          <div className="inv-variants">
                            {item.variants.map((variant) => (
                              <span key={variant.id} className={`inv-chip ${variant.stock <= 0 ? 'is-empty' : ''}`}>{variant.name} <strong>{count(variant.stock)}</strong></span>
                            ))}
                          </div>
                        </>
                      ) : <span className="inv-none">No variants</span>}
                    </td>
                    <td>
                      <span className={`inv-stock ${item.stock <= 0 ? 'is-empty' : ''}`}>
                        {count(item.stock)}
                        {item.stock <= 0 ? <small>Out of stock</small> : null}
                        {item.stock > 0 && emptyVariants > 0 ? <small>{emptyVariants} {emptyVariants === 1 ? 'variant' : 'variants'} out</small> : null}
                      </span>
                    </td>
                    <td>
                      {item.catalog.length > 0 ? (
                        <div className="inv-sold">
                          {item.catalog.map((entry) => (
                            <span key={entry.id} className={entry.active ? '' : 'is-off'} title={entry.active ? entry.title : `${entry.title} (inactive)`}>
                              <code>{entry.code}</code> {entry.variantId ? `· ${item.variants.find((variant) => variant.id === entry.variantId)?.name || 'variant'}` : ''}
                            </span>
                          ))}
                        </div>
                      ) : <span className="inv-none" title="No catalog item sells this yet. Map one in Catalog.">Not in the <Link to="/catalog">catalog</Link></span>}
                    </td>
                    <td><span className={`status-pill status-${item.status === 'active' ? 'active' : 'inactive'}`}>{item.status === 'active' ? 'Active' : 'Inactive'}</span></td>
                    <td className={`actions-column ${openKebabId === item.id ? 'cell-active-menu' : ''}`}>
                      <div className="kebab-menu-container">
                        <button type="button" className="kebab-button" aria-label={`Actions for ${item.name}`} onClick={(event) => { event.stopPropagation(); setOpenKebabId((current) => (current === item.id ? null : item.id)); }}>
                          <Icon className="ti ti-more-alt" />
                        </button>
                        <div className={`kebab-dropdown ${openKebabId === item.id ? 'active' : ''}`}>
                          {canEdit ? <button type="button" className="kebab-dropdown-item" onClick={() => { setAdjustTarget(item); setOpenKebabId(null); }}><Icon className="ti ti-exchange-vertical" /> Adjust Stock</button> : null}
                          <button type="button" className="kebab-dropdown-item" onClick={() => { setLogTarget(item); setOpenKebabId(null); }}><Icon className="ti ti-agenda" /> Stock Log</button>
                          {canEdit ? <button type="button" className="kebab-dropdown-item" onClick={() => { setFormTarget(item); setOpenKebabId(null); }}><Icon className="ti ti-pencil" /> Edit</button> : null}
                          {canEdit ? (
                            <button type="button" className={`kebab-dropdown-item ${item.status === 'active' ? 'danger-action' : ''}`} onClick={() => { toggleStatus(item); setOpenKebabId(null); }}>
                              <Icon className={`ti ${item.status === 'active' ? 'ti-power-off' : 'ti-reload'}`} /> {item.status === 'active' ? 'Deactivate' : 'Activate'}
                            </button>
                          ) : null}
                        </div>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          <div className="pagination-container">
            <div className="pagination-info">
              <span>Showing {(currentPage - 1) * pageSize + 1} to {Math.min((currentPage - 1) * pageSize + rows.length, total)} of {total} items</span>
              <Select className="page-size-select" value={pageSize} onChange={(event) => { setPageSize(Number(event.target.value)); setCurrentPage(1); }} aria-label="Items per page">
                {PAGE_SIZES.map((size) => <option key={size} value={size}>Show {size}</option>)}
              </Select>
            </div>
            {totalPages > 1 ? (
              <div className="pagination-controls">
                <button type="button" className="pagination-btn" disabled={currentPage === 1} onClick={() => setCurrentPage((current) => Math.max(1, current - 1))}><Icon className="ti ti-angle-left" /> Previous</button>
                <span className="dlv-page">Page {currentPage} of {totalPages}</span>
                <button type="button" className="pagination-btn" disabled={currentPage >= totalPages} onClick={() => setCurrentPage((current) => Math.min(totalPages, current + 1))}>Next <Icon className="ti ti-angle-right" /></button>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {!isLoading && !loadError && rows.length === 0 ? (
        <div className="empty-state">
          <Icon className="ti ti-archive" />
          <h4>{hasFilters ? 'No Items Found' : 'Nothing In Inventory Yet'}</h4>
          {hasFilters
            ? <p>No item matches your search or filters. <button type="button" onClick={clearFilters}>Clear all filters</button></p>
            : <p>Add the books and merchandise you stock, then map each catalog item to what it ships.</p>}
        </div>
      ) : null}

      {formTarget ? (
        <ItemDrawer
          item={formTarget === 'new' ? null : formTarget}
          showToast={showToast}
          onClose={() => setFormTarget(null)}
          onSaved={(item, created) => {
            if (created) {
              setFormTarget(null);
              setCurrentPage(1);
              reload();
            } else {
              setFormTarget(item);
              itemChanged(item);
            }
          }}
        />
      ) : null}

      {adjustTarget ? (
        <AdjustModal
          item={adjustTarget}
          onClose={() => setAdjustTarget(null)}
          onSaved={(item, message) => {
            setAdjustTarget(null);
            itemChanged(item);
            showToast('success', item.name, message);
          }}
        />
      ) : null}

      {logTarget ? <MovementsDrawer item={logTarget} onClose={() => setLogTarget(null)} /> : null}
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

// ── Add an item, or edit one and its variants ────────────────────────────────

const blankVariant = () => ({ name: '', stock: '' });

function ItemDrawer({ item, showToast, onClose, onSaved }) {
  const isNew = !item;
  const [type, setType] = useState(item?.type || 'book');
  const [name, setName] = useState(item?.name || '');
  const [description, setDescription] = useState(item?.description || '');
  const [isbn, setIsbn] = useState(item?.isbn || '');
  const [variantLabel, setVariantLabel] = useState(item?.variantLabel || '');
  // A new item: counted on its own, or per variant.
  const [hasVariants, setHasVariants] = useState(false);
  const [stock, setStock] = useState('');
  const [variants, setVariants] = useState([blankVariant(), blankVariant()]);
  // An existing item: its variants are changed one at a time.
  const [newVariant, setNewVariant] = useState(blankVariant());
  const [renaming, setRenaming] = useState(null); // { id, name }
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (item) setVariantLabel(item.variantLabel || '');
  }, [item]);

  const validCount = (value) => value === '' || (/^\d+$/.test(String(value)) && Number(value) <= STOCK_MAX);
  // Why a count that is not valid is refused, said for what was typed.
  const countError = (value) => {
    const typed = String(value).trim();
    if (/^-/.test(typed) || Number(typed) < 0) return 'Opening stock cannot be negative. Enter 0, or the number of units on the shelf.';
    if (/^\d+$/.test(typed) && Number(typed) > STOCK_MAX) return `Opening stock cannot be more than ${count(STOCK_MAX)}.`;
    return 'Opening stock must be a whole number of units (no decimals or letters).';
  };

  function fail(error, fallback) {
    const fields = apiFieldErrors(error);
    const failure = apiError(error, fallback);
    setErrors({ ...fields, form: failure.message });
  }

  async function submit(event) {
    event.preventDefault();
    if (saving) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setErrors({ name: 'Give the item a name.' });
      return;
    }
    // Optional, and only a book has one.
    const isBook = (isNew ? type : item.type) === 'book';
    const isbnValue = isBook ? isbn.trim() : '';
    if (isbnValue && !isValidIsbn(isbnValue)) {
      setErrors({ isbn: 'Enter a 10 or 13 digit ISBN, with or without hyphens.' });
      return;
    }
    setErrors({});

    if (!isNew) {
      setSaving(true);
      try {
        const saved = await updateInventoryItem(item.id, { name: trimmed, description: description.trim(), variantLabel: variantLabel.trim(), ...(isBook ? { isbn: isbnValue } : {}) });
        showToast('success', 'Item Updated', saved.name);
        onSaved(saved, false);
      } catch (error) {
        fail(error, 'Could not save this item.');
      } finally {
        setSaving(false);
      }
      return;
    }

    const body = { type, name: trimmed, description: description.trim(), ...(isbnValue ? { isbn: isbnValue } : {}) };
    if (hasVariants) {
      const filled = variants.filter((variant) => variant.name.trim() !== '');
      if (filled.length === 0) {
        setErrors({ variants: 'Add at least one variant, or switch variants off.' });
        return;
      }
      const badCount = filled.find((variant) => !validCount(variant.stock));
      if (badCount) {
        setErrors({ variants: `${badCount.name.trim()}: ${countError(badCount.stock)}` });
        return;
      }
      body.variantLabel = variantLabel.trim();
      body.variants = filled.map((variant) => ({ name: variant.name.trim(), stock: Number(variant.stock) || 0 }));
    } else {
      if (!validCount(stock)) {
        setErrors({ stock: countError(stock) });
        return;
      }
      body.stock = Number(stock) || 0;
    }

    setSaving(true);
    try {
      const saved = await createInventoryItem(body);
      showToast('success', 'Item Added', `${saved.name} · ${count(saved.stock)} in stock`);
      onSaved(saved, true);
    } catch (error) {
      fail(error, 'Could not add this item.');
    } finally {
      setSaving(false);
    }
  }

  // Changes to the variants of an existing item, saved one at a time.
  async function variantChange(work, done) {
    if (saving) return;
    setSaving(true);
    setErrors({});
    try {
      const saved = await work();
      done?.();
      onSaved(saved, false);
    } catch (error) {
      setErrors({ variantForm: apiError(error, 'Could not change the variants.').message });
    } finally {
      setSaving(false);
    }
  }

  // Removing a variant is asked about first, and advised against: one with no stock does no harm
  // where it is, and removing it cannot be taken back. Keeping it is the default answer.
  async function removeVariant(variant) {
    if (saving) return;
    const confirmed = await confirmDialog({
      title: `Remove “${variant.name}”?`,
      icon: 'ti-alert',
      danger: true,
      message: `We suggest keeping it. “${variant.name}” has no stock, and a variant with no stock costs nothing: it simply shows 0 in stock and can be stocked again whenever more arrives. `
        + `Removing it takes it off ${item.name} for good: it can no longer be counted or chosen for a catalog item, and adding a variant with the same name later starts a new one with a history of its own. `
        + 'Remove it only if it was added by mistake.',
      cancelLabel: 'Keep It',
      confirmLabel: 'Remove Anyway',
      confirmIcon: 'ti-trash',
      defaultCancel: true,
    });
    if (!confirmed) return;
    variantChange(
      () => removeInventoryVariant(item.id, variant.id),
      () => showToast('success', 'Variant Removed', `“${variant.name}” was removed from ${item.name}.`),
    );
  }

  const addVariant = () => {
    if (!newVariant.name.trim()) return setErrors({ variantForm: 'Give the variant a name.' });
    if (!validCount(newVariant.stock)) return setErrors({ variantForm: countError(newVariant.stock) });
    return variantChange(
      () => addInventoryVariant(item.id, { name: newVariant.name.trim(), stock: Number(newVariant.stock) || 0 }),
      () => setNewVariant(blankVariant()),
    );
  };

  const setVariantRow = (index, changes) => setVariants((rows) => rows.map((row, i) => (i === index ? { ...row, ...changes } : row)));

  return (
    <div className="legacy-modal-backdrop is-drawer active" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) onClose(); }}>
      <div className="legacy-modal-dialog" role="dialog" aria-modal="true" aria-label={isNew ? 'Add inventory item' : 'Edit inventory item'}>
        <div className="legacy-modal-header">
          <h3><Icon className="ti ti-archive" /> {isNew ? 'Add Inventory Item' : `Edit · ${item.name}`}</h3>
          <button type="button" className="legacy-modal-close" onClick={onClose} disabled={saving} aria-label="Close"><Icon className="ti ti-close" /></button>
        </div>
        <form className="inv-form" onSubmit={submit} noValidate>
          <div className="legacy-modal-body">
            {isNew ? (
              <div className="inv-type-choice" role="radiogroup" aria-label="Item type">
                {INVENTORY_TYPES.map((entry) => (
                  <button key={entry.value} type="button" role="radio" aria-checked={type === entry.value} className={type === entry.value ? 'active' : ''} onClick={() => setType(entry.value)} disabled={saving}>
                    <Icon className={`ti ${entry.icon}`} /> {entry.label}
                  </button>
                ))}
              </div>
            ) : <p className="inv-form-lead">{inventoryTypeLabel(item.type)} · {count(item.stock)} in stock. Counts are changed with “Adjust stock”, never here.</p>}

            <label className={errors.name ? 'has-error' : ''}>Name
              <input type="text" autoFocus maxLength={NAME_MAX} value={name} disabled={saving} onChange={(event) => setName(event.target.value)} placeholder={type === 'book' ? 'e.g. Organic Chemistry Workbook' : 'e.g. Crispr T-shirt'} />
              {errors.name ? <span className="co-field-error">{errors.name}</span> : null}
            </label>
            {(isNew ? type : item.type) === 'book' ? (
              <label className={errors.isbn ? 'has-error' : ''}>ISBN <em className="inv-optional">optional</em>
                <input type="text" maxLength={ISBN_MAX} value={isbn} disabled={saving} onChange={(event) => { setIsbn(event.target.value); setErrors((current) => ({ ...current, isbn: '' })); }} placeholder="e.g. 978-81-7371-146-6" inputMode="text" autoComplete="off" />
                {errors.isbn ? <span className="co-field-error">{errors.isbn}</span> : null}
              </label>
            ) : null}
            <label>Description
              <textarea maxLength={DESCRIPTION_MAX} value={description} disabled={saving} onChange={(event) => setDescription(event.target.value)} placeholder="Optional: edition, material, anything the packer should know" />
            </label>

            {isNew ? (
              <>
                <label className="inv-switch">
                  <input type="checkbox" checked={hasVariants} disabled={saving} onChange={(event) => setHasVariants(event.target.checked)} />
                  This item comes in variants ({type === 'book' ? 'Volume 1, Volume 2' : 'sizes S, M, L'})
                </label>
                {!hasVariants ? (
                  <label className={errors.stock ? 'has-error' : ''}>Opening stock
                    <input type="number" min="0" max={STOCK_MAX} step="1" inputMode="numeric" value={stock} disabled={saving} onChange={(event) => setStock(event.target.value)} placeholder="Units on the shelf now" />
                    {errors.stock ? <span className="co-field-error">{errors.stock}</span> : null}
                  </label>
                ) : (
                  <>
                    <label>What the variants differ by
                      <input type="text" maxLength={VARIANT_LABEL_MAX} value={variantLabel} disabled={saving} onChange={(event) => setVariantLabel(event.target.value)} placeholder={type === 'book' ? 'Volume' : 'Size'} />
                    </label>
                    <h4>Variants and opening stock</h4>
                    <div className="inv-variant-rows">
                      {variants.map((variant, index) => (
                        <div className="inv-variant-row" key={index}>
                          <input type="text" maxLength={VARIANT_NAME_MAX} value={variant.name} disabled={saving} onChange={(event) => setVariantRow(index, { name: event.target.value })} placeholder={type === 'book' ? `Volume ${index + 1}` : ['S', 'M', 'L', 'XL'][index] || 'Variant'} aria-label={`Variant ${index + 1} name`} />
                          <input type="number" min="0" max={STOCK_MAX} step="1" inputMode="numeric" value={variant.stock} disabled={saving} onChange={(event) => setVariantRow(index, { stock: event.target.value })} placeholder="Stock" aria-label={`Variant ${index + 1} opening stock`} />
                          <button type="button" className="inv-icon-btn" onClick={() => setVariants((rows) => rows.filter((_, i) => i !== index))} disabled={saving || variants.length === 1} aria-label={`Remove variant ${index + 1}`}><Icon className="ti ti-trash" /></button>
                        </div>
                      ))}
                    </div>
                    {variants.length < VARIANTS_MAX ? (
                      <button type="button" className="opc-link" style={{ marginTop: 10 }} onClick={() => setVariants((rows) => [...rows, blankVariant()])} disabled={saving}><Icon className="ti ti-plus" /> Add another variant</button>
                    ) : null}
                    {errors.variants ? <p className="co-form-error" role="alert"><Icon className="ti ti-alert" /> {errors.variants}</p> : null}
                  </>
                )}
              </>
            ) : (
              <>
                <h4>Variants</h4>
                {item.variants.length > 0 ? (
                  <label>What the variants differ by
                    <input type="text" maxLength={VARIANT_LABEL_MAX} value={variantLabel} disabled={saving} onChange={(event) => setVariantLabel(event.target.value)} placeholder="Size, Volume…" />
                  </label>
                ) : <p className="inv-form-lead">This item has no variants. Adding the first one moves its {count(item.stock)} units to that variant.</p>}
                <div className="inv-variant-rows">
                  {item.variants.map((variant) => (
                    <div className="inv-variant-row" key={variant.id}>
                      {renaming?.id === variant.id ? (
                        <input type="text" autoFocus maxLength={VARIANT_NAME_MAX} value={renaming.name} disabled={saving} onChange={(event) => setRenaming({ id: variant.id, name: event.target.value })}
                          onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); variantChange(() => renameInventoryVariant(item.id, variant.id, renaming.name.trim()), () => setRenaming(null)); } if (event.key === 'Escape') setRenaming(null); }}
                          onBlur={() => (renaming.name.trim() && renaming.name.trim() !== variant.name ? variantChange(() => renameInventoryVariant(item.id, variant.id, renaming.name.trim()), () => setRenaming(null)) : setRenaming(null))}
                          aria-label={`Rename ${variant.name}`} />
                      ) : (
                        <button type="button" className="opc-link" style={{ justifySelf: 'start' }} onClick={() => setRenaming({ id: variant.id, name: variant.name })} disabled={saving} title="Rename">{variant.name} <Icon className="ti ti-pencil" /></button>
                      )}
                      <span className="inv-count">{count(variant.stock)} in stock</span>
                      <button type="button" className="inv-icon-btn" disabled={saving || variant.stock > 0} title={variant.stock > 0 ? 'Bring its stock to zero before removing it' : 'Remove variant'}
                        onClick={() => removeVariant(variant)} aria-label={`Remove ${variant.name}`}><Icon className="ti ti-trash" /></button>
                    </div>
                  ))}
                  {item.variants.length < VARIANTS_MAX ? (
                    <div className="inv-variant-row">
                      <input type="text" maxLength={VARIANT_NAME_MAX} value={newVariant.name} disabled={saving} onChange={(event) => setNewVariant((current) => ({ ...current, name: event.target.value }))} placeholder="New variant name" aria-label="New variant name"
                        onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); addVariant(); } }} />
                      <input type="number" min="0" max={STOCK_MAX} step="1" inputMode="numeric" value={newVariant.stock} disabled={saving} onChange={(event) => setNewVariant((current) => ({ ...current, stock: event.target.value }))} placeholder="Stock" aria-label="New variant opening stock" />
                      <button type="button" className="inv-icon-btn" onClick={addVariant} disabled={saving} aria-label="Add variant" title="Add variant" style={{ color: '#15803d' }}><Icon className="ti ti-plus" /></button>
                    </div>
                  ) : null}
                </div>
                {errors.variantForm ? <p className="co-form-error" role="alert"><Icon className="ti ti-alert" /> {errors.variantForm}</p> : null}
              </>
            )}

            {errors.form ? <p className="co-form-error" role="alert"><Icon className="ti ti-alert" /> {errors.form}</p> : null}
          </div>
          <div className="legacy-modal-footer">
            <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={saving}>{isNew ? 'Cancel' : 'Close'}</button>
            <button type="submit" className="legacy-btn legacy-btn-success" disabled={saving}><Icon className="ti ti-check" /> {saving ? 'Saving…' : (isNew ? 'Add Item' : 'Save Details')}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ── Correct a count by hand ──────────────────────────────────────────────────

function AdjustModal({ item, onClose, onSaved }) {
  const hasVariants = item.variants.length > 0;
  const [variantId, setVariantId] = useState(hasVariants ? String(item.variants[0].id) : '');
  const [mode, setMode] = useState('add');
  const [quantity, setQuantity] = useState('');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  const variant = hasVariants ? item.variants.find((entry) => String(entry.id) === variantId) : null;
  const current = hasVariants ? (variant?.stock ?? 0) : item.stock;
  const units = /^\d+$/.test(quantity) ? Number(quantity) : 0;
  const after = mode === 'add' ? current + units : current - units;
  const what = variant ? `${item.name} (${variant.name})` : item.name;

  async function submit(event) {
    event.preventDefault();
    if (saving) return;
    if (units <= 0) {
      setErrors({ quantity: 'Enter how many units, as a whole number above zero.' });
      return;
    }
    if (after < 0) {
      setErrors({ quantity: `Only ${count(current)} in stock: you cannot take away ${count(units)}.` });
      return;
    }
    setSaving(true);
    setErrors({});
    try {
      const saved = await adjustInventoryStock(item.id, { quantity: mode === 'add' ? units : -units, variantId: variant?.id, note: note.trim() });
      onSaved(saved, `${what}: ${mode === 'add' ? '+' : '−'}${count(units)}, now ${count(after)} in stock.`);
    } catch (error) {
      const fields = apiFieldErrors(error);
      setErrors({ ...fields, form: fields.quantity ? '' : apiError(error, 'Could not adjust the stock.').message });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="legacy-modal-backdrop active" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) onClose(); }}>
      <div className="legacy-modal-dialog dlv-dialog" role="dialog" aria-modal="true" aria-label="Adjust stock">
        <div className="legacy-modal-header">
          <h3><Icon className="ti ti-exchange-vertical" /> Adjust Stock · {item.name}</h3>
          <button type="button" className="legacy-modal-close" onClick={onClose} disabled={saving} aria-label="Close"><Icon className="ti ti-close" /></button>
        </div>
        <form className="inv-form" onSubmit={submit} noValidate>
          <div className="legacy-modal-body">
            <p className="inv-form-lead">For new stock arriving, damaged units or a recount. Dispatches and returns change the count on their own.</p>
            {hasVariants ? (
              <label>{item.variantLabel || 'Variant'}
                <Select value={variantId} onChange={(event) => setVariantId(event.target.value)} disabled={saving} aria-label="Variant">
                  {item.variants.map((entry) => <option key={entry.id} value={entry.id}>{entry.name} · {count(entry.stock)} in stock</option>)}
                </Select>
              </label>
            ) : null}
            <div className="inv-adjust-mode" role="radiogroup" aria-label="Add or take away">
              <button type="button" role="radio" aria-checked={mode === 'add'} className={`is-add ${mode === 'add' ? 'active' : ''}`} onClick={() => setMode('add')} disabled={saving}><Icon className="ti ti-plus" /> Add stock</button>
              <button type="button" role="radio" aria-checked={mode === 'take'} className={`is-take ${mode === 'take' ? 'active' : ''}`} onClick={() => setMode('take')} disabled={saving}><Icon className="ti ti-minus" /> Take away</button>
            </div>
            <label className={errors.quantity ? 'has-error' : ''}>Units
              <input type="number" autoFocus min="1" max={STOCK_MAX} step="1" inputMode="numeric" value={quantity} disabled={saving} onChange={(event) => setQuantity(event.target.value)} />
              {errors.quantity ? <span className="co-field-error">{errors.quantity}</span> : null}
            </label>
            <p className={`inv-adjust-result ${after < 0 ? 'is-bad' : ''}`}>
              {what}: <strong>{count(current)}</strong> in stock now{units > 0 ? <> → <strong>{count(after)}</strong> after this</> : null}
            </p>
            <label>Note
              <input type="text" maxLength={NOTE_MAX} value={note} disabled={saving} onChange={(event) => setNote(event.target.value)} placeholder="Why: new print run, damaged, recount…" />
            </label>
            {errors.form ? <p className="co-form-error" role="alert"><Icon className="ti ti-alert" /> {errors.form}</p> : null}
          </div>
          <div className="legacy-modal-footer">
            <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose} disabled={saving}>Cancel</button>
            <button type="submit" className="legacy-btn legacy-btn-success" disabled={saving}><Icon className="ti ti-check" /> {saving ? 'Saving…' : 'Save'}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ── Every change to an item's counts ─────────────────────────────────────────

function MovementsDrawer({ item, onClose }) {
  const [page, setPage] = useState(1);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    listInventoryMovements(item.id, { page, perPage: 25 }, { signal: controller.signal })
      .then(setResult)
      .catch((err) => {
        if (!controller.signal.aborted) setError(apiError(err, 'Could not load the stock log.').message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [item.id, page]);

  const rows = result?.rows || [];

  return (
    <div className="legacy-modal-backdrop is-drawer active" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="legacy-modal-dialog" role="dialog" aria-modal="true" aria-label="Stock log">
        <div className="legacy-modal-header">
          <h3><Icon className="ti ti-agenda" /> Stock Log · {item.name}</h3>
          <button type="button" className="legacy-modal-close" onClick={onClose} aria-label="Close"><Icon className="ti ti-close" /></button>
        </div>
        <div className="legacy-modal-body">
          <p className="inv-form-lead">Every change to this item's stock, newest first. {count(item.stock)} in stock now.</p>
          {loading && !result ? <div className="co-drawer-state"><Icon className="ti ti-reload co-spin" /> Loading…</div> : null}
          {error ? <p className="co-form-error" role="alert"><Icon className="ti ti-alert" /> {error}</p> : null}
          {!loading && !error && rows.length === 0 ? <p className="inv-none">No stock has moved yet.</p> : null}
          {rows.length > 0 ? (
            <ul className="inv-log">
              {rows.map((row) => {
                const reason = MOVEMENT_REASONS[row.reason] || { label: row.reason, icon: 'ti-package' };
                return (
                  <li key={row.id}>
                    <span className={`inv-log-qty ${row.quantity > 0 ? 'is-in' : 'is-out'}`}>{row.quantity > 0 ? '+' : '−'}{count(Math.abs(row.quantity))}</span>
                    <span className="inv-log-what">
                      <strong><Icon className={`ti ${reason.icon}`} /> {reason.label}{row.variantName ? ` · ${row.variantName}` : ''}</strong>
                      {row.orderId ? <span>Order <Link to={`/delivery-orders?order=${row.orderId}`}>#{row.orderId}</Link></span> : null}
                      {row.note && !row.orderId ? <span>{row.note}</span> : null}
                      <span>{fmtMoment(row.at)}</span>
                    </span>
                    <span className="inv-log-balance">Balance<strong>{count(row.balance)}</strong></span>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </div>
        <div className="legacy-modal-footer">
          {result && result.lastPage > 1 ? (
            <>
              <button type="button" className="legacy-btn legacy-btn-default" disabled={page === 1 || loading} onClick={() => setPage((current) => current - 1)}><Icon className="ti ti-angle-left" /> Newer</button>
              <button type="button" className="legacy-btn legacy-btn-default" disabled={page >= result.lastPage || loading} onClick={() => setPage((current) => current + 1)}>Older <Icon className="ti ti-angle-right" /></button>
            </>
          ) : null}
          <button type="button" className="legacy-btn legacy-btn-default" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}
