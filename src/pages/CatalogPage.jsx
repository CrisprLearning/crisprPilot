import React, { useCallback, useMemo, useState, useEffect, useRef } from 'react';
import ToastRegion from '../components/ToastRegion';
import FilterDropdown from '../components/FilterDropdown';
import Icon from '../components/Icon';
import { apiErrorMessage } from '../lib/api';
import { addCatalogItem, listAllCatalog, paiseToRupees, rupeesToPaise, updateCatalogItem } from '../lib/catalogApi';
import Select from '../components/Select';

// A catalog row as the API sends it → the shape this page renders. Prices
// arrive in paise and are shown in rupees.
function toItem(row) {
  const type = Number(row.type) === 1 ? 'Course' : Number(row.type) === 2 ? 'Exam' : (row.typeText || '—');
  return {
    id: row.id,
    code: row.code || '',
    title: row.title || '',
    brief: row.brief || '',
    type,
    status: Number(row.status) === 1 ? 1 : 0,
    originalPrice: paiseToRupees(row.originalPrice),
    sellingPrice: paiseToRupees(row.sellingPrice),
    pageUrl: row.coursePage || '',
    displayImage: row.displayImage || '',
  };
}

export default function CatalogPage() {
  const [items, setItems] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterType, setFilterType] = useState('');
  const [filterStatus, setFilterStatus] = useState('');

  // Modals state
  const [catalogModalOpen, setCatalogModalOpen] = useState(false);
  const [statusToggleModalOpen, setStatusToggleModalOpen] = useState(false);
  const [selectedItemForToggle, setSelectedItemForToggle] = useState({});
  const [isEditing, setIsEditing] = useState(false);
  const [newCatalog, setNewCatalog] = useState({});
  const [saving, setSaving] = useState(false);

  const [toasts, setToasts] = useState([]);

  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 12;
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [activeKebabId, setActiveKebabId] = useState(null);
  const kebabRef = useRef(null);
  const [failedImages, setFailedImages] = useState({});

  const showToast = useCallback((type, title, message) => {
    const id = Date.now() + Math.random();
    setToasts((current) => [...current, { id, type, title, message }]);
    window.setTimeout(() => setToasts((current) => current.filter((toast) => toast.id !== id)), 4000);
  }, []);

  const loadCatalog = useCallback(async () => {
    setIsLoading(true);
    setLoadError('');
    try {
      const rows = await listAllCatalog();
      setItems(rows.map(toItem));
      setFailedImages({});
    } catch (err) {
      const message = apiErrorMessage(err, 'Failed to load the catalog.');
      setItems([]);
      setLoadError(message);
      showToast('error', 'Load Error', message);
    } finally {
      setIsLoading(false);
    }
  }, [showToast]);

  useEffect(() => { loadCatalog(); }, [loadCatalog]);

  useEffect(() => {
    const handleClick = (event) => {
      if (kebabRef.current && !kebabRef.current.contains(event.target)) {
        setActiveKebabId(null);
      }
    };
    document.addEventListener('click', handleClick);
    return () => document.removeEventListener('click', handleClick);
  }, []);

  const filtered = useMemo(() => items.filter((item) => {
    if (filterType && item.type !== (filterType === '1' ? 'Course' : 'Exam')) return false;
    if (filterStatus !== '' && String(item.status) !== filterStatus) return false;
    if (!searchQuery.trim()) return true;
    const query = searchQuery.trim().toLowerCase();
    return [item.title, item.code, item.brief].some((value) => String(value).toLowerCase().includes(query));
  }), [items, searchQuery, filterType, filterStatus]);

  const totalPages = Math.ceil(filtered.length / pageSize) || 1;
  const paginatedCatalog = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const summary = {
    total: items.length,
    courses: items.filter((item) => item.type === 'Course').length,
    exams: items.filter((item) => item.type === 'Exam').length,
    active: items.filter((item) => item.status === 1).length,
  };

  const getPagesArray = () => {
     let arr = [];
     for(let i=1; i<=totalPages; i++) arr.push(i);
     return arr;
  };

  const getPageRange = () => {
      if (filtered.length === 0) return '0';
      const start = (currentPage - 1) * pageSize + 1;
      const end = Math.min(currentPage * pageSize, filtered.length);
      return `${start}-${end}`;
  };

  const formatPrice = (price) => {
      return price ? price.toLocaleString('en-IN') : '0';
  };

  const getDiscountPercentage = (item) => {
      if (!item.originalPrice || !item.sellingPrice || item.originalPrice <= item.sellingPrice) return 0;
      return Math.round(((item.originalPrice - item.sellingPrice) / item.originalPrice) * 100);
  };

  const calculateDiscountPercentageForNew = () => {
      const original = Number(newCatalog.originalPrice);
      const selling = Number(newCatalog.sellingPrice);
      if (!original || !selling || original <= selling) return 0;
      return Math.round(((original - selling) / original) * 100);
  };

  const getBadgeClass = (item) => (item.type === 'Exam' ? 'cat-badge-official' : 'cat-badge-admission');

  const toggleCatalogStatus = (item) => {
      setSelectedItemForToggle(item);
      setStatusToggleModalOpen(true);
  };

  const confirmToggleStatus = async () => {
      if (saving) return;
      const next = selectedItemForToggle.status === 1 ? 0 : 1;
      setSaving(true);
      try {
          await updateCatalogItem(selectedItemForToggle.id, { status: next });
          setStatusToggleModalOpen(false);
          showToast('success', 'Status Updated', `Catalog item ${next === 1 ? 'enabled' : 'disabled'}.`);
          await loadCatalog();
      } catch (err) {
          showToast('error', 'Update Failed', apiErrorMessage(err, 'Could not update the catalog item.'));
      } finally {
          setSaving(false);
      }
  };

  const editCatalog = (item) => {
      setIsEditing(true);
      setNewCatalog({ ...item, type: item.type === 'Exam' ? '2' : '1' });
      setCatalogModalOpen(true);
  };

  const addNewCatalog = () => {
      setIsEditing(false);
      setNewCatalog({
          title: '', code: '', brief: '', type: '1', status: 1,
          originalPrice: '', sellingPrice: '', pageUrl: '', displayImage: '',
      });
      setCatalogModalOpen(true);
  };

  const closeCatalogModal = () => {
      if (saving) return;
      setCatalogModalOpen(false);
  };

  // The checks the API makes (CatalogService): code, type, both prices, title
  // and brief are required; prices are above zero and selling ≤ original.
  const saveCatalog = async () => {
      if (saving) return;
      const title = String(newCatalog.title || '').trim();
      const code = String(newCatalog.code || '').trim();
      const brief = String(newCatalog.brief || '').trim();
      const original = Number(newCatalog.originalPrice);
      const selling = Number(newCatalog.sellingPrice);
      const missing = [
          !title && 'Title', !code && 'Code', !brief && 'Brief Description',
          newCatalog.originalPrice === '' && 'Original Price', newCatalog.sellingPrice === '' && 'Selling Price',
      ].filter(Boolean);
      if (missing.length) {
          showToast('error', 'Validation Error', `Please fill: ${missing.join(', ')}.`);
          return;
      }
      if (!(original > 0) || !(selling > 0)) {
          showToast('error', 'Validation Error', 'Prices must be greater than zero.');
          return;
      }
      if (selling > original) {
          showToast('error', 'Validation Error', 'Selling price cannot be greater than original price.');
          return;
      }

      const payload = {
          title,
          code,
          brief,
          type: newCatalog.type === '2' ? 'TEST' : 'COURSE',
          originalPrice: rupeesToPaise(original),
          sellingPrice: rupeesToPaise(selling),
          coursePage: String(newCatalog.pageUrl || '').trim(),
          displayImage: String(newCatalog.displayImage || '').trim(),
      };

      setSaving(true);
      try {
          if (isEditing) {
              await updateCatalogItem(newCatalog.id, { ...payload, status: Number(newCatalog.status) === 1 ? 1 : 0 });
              showToast('success', 'Updated', 'Catalog item updated successfully.');
          } else {
              await addCatalogItem(payload);
              showToast('success', 'Created', 'New catalog item created.');
          }
          setCatalogModalOpen(false);
          await loadCatalog();
      } catch (err) {
          showToast('error', isEditing ? 'Update Failed' : 'Create Failed', apiErrorMessage(err, 'Could not save the catalog item.'));
      } finally {
          setSaving(false);
      }
  };

  return (
    <div className="data-table-page">
      <style>{`
      .cat-catalog-grid { display: flex; flex-wrap: wrap; justify-content: flex-start; align-items: flex-start; background-color: #f9f9f9; margin: 0 0 10px 0; gap: 20px; padding: 20px; }
      .cat-catalog-card { width: 100%; max-width: 300px; min-width: 240px; background-color: rgb(255, 255, 255); border-radius: 10px; overflow: hidden; text-align: center; flex: 1 0 0%; box-shadow: rgba(0, 0, 0, 0.1) 0px 4px 8px; transition: transform 0.3s; cursor: pointer; position: relative; display: flex; flex-direction: column; justify-content: flex-start; height: 410px; }
      .cat-catalog-card:hover { transform: scale(1.05); }
      .cat-catalog-image-container { position: relative; }
      .cat-catalog-image { width: 100%; height: 160px; object-fit: cover; }
      .cat-catalog-image-fallback { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; box-sizing: border-box; color: #90a4ae; font-size: 40px; background-color: #e9edf0; background-image: repeating-linear-gradient(45deg, rgba(148, 163, 184, 0.28) 0, rgba(148, 163, 184, 0.28) 10px, transparent 10px, transparent 20px); }
      .cat-catalog-image-fallback span { font-size: 12px; font-weight: 500; color: #78909c; }
      .cat-catalog-badge { position: absolute; top: 10px; left: 10px; padding: 5px 10px; font-size: 12px; font-weight: bold; border-radius: 5px; box-shadow: 0 2px 4px rgba(0, 0, 0, 0.1); z-index: 10; }
      .cat-catalog-card.kebab-open:hover { transform: none; }
      .cat-kebab-container { position: absolute; top: 10px; right: 10px; z-index: 20; }
      .cat-kebab-button { width: 32px; height: 32px; display: flex; align-items: center; justify-content: center; border: none; border-radius: 8px; background: rgba(255, 255, 255, 0.92); color: #475569; font-size: 18px; cursor: pointer; box-shadow: 0 2px 6px rgba(0, 0, 0, 0.15); opacity: 0; visibility: hidden; transition: opacity 0.2s, visibility 0.2s, background 0.2s; }
      .cat-catalog-card:hover .cat-kebab-button, .cat-catalog-card.kebab-open .cat-kebab-button { opacity: 1; visibility: visible; }
      .cat-kebab-button:hover { background: #ffffff; color: #1e293b; }
      .cat-kebab-dropdown { position: absolute; top: calc(100% + 6px); right: 0; min-width: 190px; display: none; overflow: hidden; border: 1px solid #d9e2e7; border-radius: 8px; background: white; box-shadow: 0 12px 30px rgba(15, 23, 42, 0.18); }
      .cat-kebab-dropdown.active { display: block; }
      .cat-kebab-item { display: flex; width: 100%; align-items: center; gap: 10px; padding: 11px 14px; border: 0; background: transparent; color: #334155; cursor: pointer; font: inherit; font-size: 14px; text-align: left; }
      .cat-kebab-item:hover { background: #f8fafc; }
      .cat-kebab-item:disabled { color: #b0bec5; cursor: not-allowed; }
      .cat-kebab-item.danger-action { color: #b91c1c; }
      .cat-kebab-item.enable-action { color: #0f766e; }
      .cat-kebab-item i { font-size: 16px; width: 18px; text-align: center; }
      .cat-badge-admission { background-color: #e8f5e9; color: #2e7d32; }
      .cat-badge-official { background-color: #fff3e0; color: #e65100; }
      .cat-badge-offer { background-color: #fce4ec; color: #c2185b; }
      .cat-catalog-content { padding: 15px; flex-grow: 1; display: flex; flex-direction: column; justify-content: space-between; }
      .cat-catalog-title { font-size: 16px; font-weight: bold; color: #333; margin: 0 0 8px 0; line-height: 1.3em; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; text-overflow: ellipsis; text-align: left; }
      .cat-catalog-description { font-size: 14px; color: #666; margin: 0 0 12px 0; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; text-overflow: ellipsis; text-align: left; line-height: 1.4; }
      .cat-catalog-price-section { display: flex; align-items: center; gap: 10px; margin-bottom: 12px; justify-content: flex-start; flex-wrap: wrap; }
      .cat-catalog-price-original { font-size: 14px; color: #999; text-decoration: line-through; }
      .cat-catalog-price-selling { font-size: 20px; font-weight: bold; color: #2e7d32; }
      .cat-catalog-discount-badge { background: #ff5722; color: white; padding: 3px 8px; border-radius: 4px; font-size: 11px; font-weight: bold; }
      .cat-catalog-admin-actions { display: flex; gap: 8px; padding: 10px 15px; background: #f5f5f5; border-top: 1px solid #e0e0e0; justify-content: center; }
      .cat-catalog-actions { display: flex; gap: 8px; }
      .cat-catalog-actions .cat-btn { padding: 6px 12px; font-size: 14px; border-radius: 5px; border: none; cursor: pointer; transition: all 0.2s; }
      .cat-btn-view { background: #006073; color: white; }
      .cat-btn-view:hover { background: #00505f; }
      .cat-btn-view:disabled { background: #b0bec5; cursor: not-allowed; }
      .cat-btn-edit { background: #2196F3; color: white; }
      .cat-btn-edit:hover { background: #1976D2; }
      .cat-btn-active { background: #9E9E9E; color: white; }
      .cat-btn-active:hover { background: #757575; }
      .cat-btn-inactive { background: #f44336; color: white; }
      .cat-btn-inactive:hover { background: #d32f2f; }
      .cat-catalog-meta { font-size: 11px; color: #999; text-align: left; margin-bottom: 8px; }
      .cat-empty-state { text-align: center; padding: 80px 20px; color: #666; }
      .cat-empty-state i { font-size: 64px; color: #ddd; margin-bottom: 20px; }
      .cat-empty-state h4 { color: #999; margin-bottom: 15px; font-size: 24px; }
      .cat-empty-state p { color: #bbb; font-size: 16px; line-height: 1.6; }
      .cat-modal-body { max-height: 70vh; overflow-y: auto; }
      .cat-skeleton-card { width: 100%; max-width: 300px; min-width: 240px; height: 410px; background: white; border-radius: 10px; overflow: hidden; box-shadow: 0 4px 8px rgba(0, 0, 0, 0.05); position: relative; flex: 1 0 0%; }
      .cat-skeleton-thumbnail { width: 100%; height: 160px; background: #f0f2f5; position: relative; overflow: hidden; }
      .cat-skeleton-shimmer { position: absolute; top: 0; left: 0; width: 100%; height: 100%; background: linear-gradient(90deg, rgba(255, 255, 255, 0) 0%, rgba(255, 255, 255, 0.4) 50%, rgba(255, 255, 255, 0) 100%); animation: cat-shimmer 1.5s infinite; transform: translateX(-100%); }
      @keyframes cat-shimmer { 100% { transform: translateX(100%); } }
      .cat-skeleton-content { padding: 15px; display: flex; flex-direction: column; gap: 12px; flex-grow: 1; }
      .cat-skeleton-line { height: 14px; background: #f0f2f5; border-radius: 4px; position: relative; overflow: hidden; }
      .cat-skeleton-line.cat-title { height: 20px; width: 90%; margin-bottom: 5px; }
      .cat-skeleton-line.cat-short { width: 60%; }
      .cat-skeleton-line.cat-medium { width: 80%; }
      .cat-skeleton-line.cat-price { height: 24px; width: 40%; margin-top: 10px; }
      .cat-form-control { width: 100%; padding: 8px 12px; border: 1px solid #ddd; border-radius: 4px; font-size: 14px; box-sizing: border-box; }
      .cat-text-muted { color: #888; font-size: 12px; display: block; margin-top: 4px; }
      .cat-alert { padding: 15px; border-radius: 8px; }
      .cat-alert-warning { background: #fff3cd; border: 1px solid #ffeeba; }
      `}</style>
      <ToastRegion toasts={toasts} onDismiss={(id) => setToasts((c) => c.filter((t) => t.id !== id))} />

      {/* Page Header Section */}
      <div className="page-header-section">
         <div className="page-header-title-group">
            <span className="page-header-icon-box"><Icon className="fa fa-th-large" /></span>
            <div>
               <h2>Catalog Management</h2>
               <p>Manage catalog entries, pricing, status, and landing page metadata.</p>
            </div>
         </div>
         <button type="button" className="page-action-button" onClick={addNewCatalog}>
            <Icon className="ti ti-plus" /> Add New Catalog Item
         </button>
      </div>

      <div className="cat-stats-row" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '16px', marginBottom: '24px' }}>
         <div className="cat-stat-card" style={{ background: 'white', padding: '18px 20px', borderRadius: '10px', display: 'flex', alignItems: 'center', gap: '16px', border: '1px solid #e6edf0' }}>
            <div className="cat-stat-icon cat-blue" style={{ width: '46px', height: '46px', borderRadius: '10px', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '20px', flexShrink: 0, color: '#4f46e5', background: '#e7e9fd' }}>
               <Icon className="ti ti-layers" />
            </div>
            <div className="cat-stat-info" style={{ flex: 1 }}>
               <h3 style={{ fontSize: '24px', fontWeight: 700, color: '#1e293b', margin: 0, lineHeight: 1 }}>{summary.total}</h3>
               <p style={{ fontSize: '12px', color: '#64748b', fontWeight: 400, margin: '4px 0 0' }}>Total Catalog Items</p>
            </div>
         </div>
         <div className="cat-stat-card" style={{ background: 'white', padding: '18px 20px', borderRadius: '10px', display: 'flex', alignItems: 'center', gap: '16px', border: '1px solid #e6edf0' }}>
            <div className="cat-stat-icon cat-teal" style={{ width: '46px', height: '46px', borderRadius: '10px', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '20px', flexShrink: 0, color: '#006073', background: '#e7f5f7' }}>
               <Icon className="ti ti-book" />
            </div>
            <div className="cat-stat-info" style={{ flex: 1 }}>
               <h3 style={{ fontSize: '24px', fontWeight: 700, color: '#1e293b', margin: 0, lineHeight: 1 }}>{summary.courses}</h3>
               <p style={{ fontSize: '12px', color: '#64748b', fontWeight: 400, margin: '4px 0 0' }}>Courses Available</p>
            </div>
         </div>
         <div className="cat-stat-card" style={{ background: 'white', padding: '18px 20px', borderRadius: '10px', display: 'flex', alignItems: 'center', gap: '16px', border: '1px solid #e6edf0' }}>
            <div className="cat-stat-icon cat-orange" style={{ width: '46px', height: '46px', borderRadius: '10px', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '20px', flexShrink: 0, color: '#856404', background: '#fff3cd' }}>
               <Icon className="ti ti-write" />
            </div>
            <div className="cat-stat-info" style={{ flex: 1 }}>
               <h3 style={{ fontSize: '24px', fontWeight: 700, color: '#1e293b', margin: 0, lineHeight: 1 }}>{summary.exams}</h3>
               <p style={{ fontSize: '12px', color: '#64748b', fontWeight: 400, margin: '4px 0 0' }}>Exams Available</p>
            </div>
         </div>
         <div className="cat-stat-card" style={{ background: 'white', padding: '18px 20px', borderRadius: '10px', display: 'flex', alignItems: 'center', gap: '16px', border: '1px solid #e6edf0' }}>
            <div className="cat-stat-icon cat-green" style={{ width: '46px', height: '46px', borderRadius: '10px', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '20px', flexShrink: 0, color: '#155724', background: '#d4edda' }}>
               <Icon className="ti ti-check" />
            </div>
            <div className="cat-stat-info" style={{ flex: 1 }}>
               <h3 style={{ fontSize: '24px', fontWeight: 700, color: '#1e293b', margin: 0, lineHeight: 1 }}>{summary.active}</h3>
               <p style={{ fontSize: '12px', color: '#64748b', fontWeight: 400, margin: '4px 0 0' }}>Active Items</p>
            </div>
         </div>
      </div>

      <div className="filter-bar">
         <div className="search-wrapper">
            <Icon className={`ti ${searchQuery ? 'ti-close' : 'ti-search'} search-icon`} onClick={() => setSearchQuery('')} aria-hidden="true" />
            <input type="text" className="search-input" placeholder="Search catalog items by title, code, or description..." value={searchQuery} onChange={(e) => { setSearchQuery(e.target.value); setCurrentPage(1); }} />
         </div>

         <FilterDropdown
            label="All Types"
            ariaLabel="Filter by type"
            value={filterType}
            options={[
              { value: '', label: 'All Types' },
              { value: '1', label: 'Course' },
              { value: '2', label: 'Exam' },
            ]}
            onChange={(value) => { setFilterType(value); setCurrentPage(1); }}
         />

         <FilterDropdown
            label="All Status"
            ariaLabel="Filter by status"
            value={filterStatus}
            options={[
              { value: '', label: 'All Status' },
              { value: '1', label: 'Active' },
              { value: '0', label: 'Inactive' },
            ]}
            onChange={(value) => { setFilterStatus(value); setCurrentPage(1); }}
         />
      </div>

      {isLoading ? (
          <div className="cat-catalog-grid">
             {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="cat-skeleton-card">
                   <div className="cat-skeleton-thumbnail"><div className="cat-skeleton-shimmer"></div></div>
                   <div className="cat-skeleton-content">
                      <div className="cat-skeleton-line cat-title"><div className="cat-skeleton-shimmer"></div></div>
                      <div className="cat-skeleton-line cat-medium"><div className="cat-skeleton-shimmer"></div></div>
                      <div className="cat-skeleton-line cat-short"><div className="cat-skeleton-shimmer"></div></div>
                      <div className="cat-skeleton-line cat-price"><div className="cat-skeleton-shimmer"></div></div>
                   </div>
                </div>
             ))}
          </div>
      ) : loadError ? (
          <div className="cat-empty-state">
             <Icon className="ti ti-alert" />
             <h4>Could not load the catalog</h4>
             <p>{loadError}</p>
             <button type="button" className="page-action-button" style={{ marginTop: '16px' }} onClick={loadCatalog}>
                <Icon className="ti ti-reload" /> Retry
             </button>
          </div>
      ) : filtered.length > 0 ? (
          <>
             <div className="cat-catalog-grid" ref={kebabRef}>
                {paginatedCatalog.map(item => (
                   <div key={item.id} className={`cat-catalog-card ${activeKebabId === item.id ? 'kebab-open' : ''}`}>
                      <div className="cat-catalog-image-container">
                         <a href={item.pageUrl || undefined} target="_blank" rel="noreferrer">
                            {item.displayImage && !failedImages[item.id] ? (
                               <img
                                  src={item.displayImage}
                                  alt={item.title}
                                  className="cat-catalog-image"
                                  onError={() => setFailedImages((prev) => ({ ...prev, [item.id]: true }))}
                               />
                            ) : (
                               <div className="cat-catalog-image cat-catalog-image-fallback" aria-label="Invalid or no image">
                                  <Icon className="ti ti-photo" />
                                  <span>Invalid or no image</span>
                               </div>
                            )}
                         </a>
                         <span className={`cat-catalog-badge ${getBadgeClass(item)}`}>{item.type}</span>

                         <div className="cat-kebab-container">
                            <button
                               type="button"
                               className="cat-kebab-button"
                               title="Actions"
                               onClick={(e) => { e.stopPropagation(); setActiveKebabId(activeKebabId === item.id ? null : item.id); }}
                            >
                               <Icon className="ti ti-more-alt" />
                            </button>
                            <div className={`cat-kebab-dropdown ${activeKebabId === item.id ? 'active' : ''}`}>
                               <button
                                  type="button"
                                  className="cat-kebab-item"
                                  disabled={!item.pageUrl}
                                  onClick={(e) => { e.stopPropagation(); setActiveKebabId(null); window.open(item.pageUrl, '_blank', 'noopener,noreferrer'); }}
                               >
                                  <Icon className="ti ti-eye" />
                                  <span>View Listing Page</span>
                               </button>
                               <button
                                  type="button"
                                  className="cat-kebab-item"
                                  onClick={(e) => { e.stopPropagation(); setActiveKebabId(null); editCatalog(item); }}
                               >
                                  <Icon className="ti ti-pencil" />
                                  <span>Edit</span>
                               </button>
                               <button
                                  type="button"
                                  className={`cat-kebab-item ${item.status === 1 ? 'danger-action' : 'enable-action'}`}
                                  onClick={(e) => { e.stopPropagation(); setActiveKebabId(null); toggleCatalogStatus(item); }}
                               >
                                  <Icon className={`ti ${item.status === 1 ? 'ti-power-off' : 'ti-reload'}`} />
                                  <span>{item.status === 1 ? 'Disable' : 'Enable'}</span>
                               </button>
                            </div>
                         </div>
                      </div>

                      <div className="cat-catalog-content">
                         <div>
                            <h3 className="cat-catalog-title">{item.title}</h3>
                            <p className="cat-catalog-description">{item.brief}</p>
                            <div className="cat-catalog-meta">{item.code} • {item.type}</div>
                         </div>
                         <div className="cat-catalog-price-section">
                            {item.originalPrice > item.sellingPrice && (
                               <span className="cat-catalog-price-original">₹{formatPrice(item.originalPrice)}</span>
                            )}
                            <span className="cat-catalog-price-selling">₹{formatPrice(item.sellingPrice)}</span>
                            {item.originalPrice > item.sellingPrice && (
                               <span className="cat-catalog-discount-badge">{getDiscountPercentage(item)}% OFF</span>
                            )}
                         </div>
                      </div>
                   </div>
                ))}
             </div>

             <div className="pagination-container">
                <div className="pagination-info">
                   <span>Showing {getPageRange()} of {filtered.length} items</span>
                </div>
                <div className="pagination-controls">
                   <button className="pagination-btn" onClick={() => setCurrentPage(p => Math.max(1, p - 1))} disabled={currentPage === 1}>
                      <Icon className="ti ti-angle-left" /> Previous
                   </button>
                   {getPagesArray().map(page => (
                      <button key={page} className={`pagination-btn ${page === currentPage ? 'active' : ''}`} onClick={() => setCurrentPage(page)}>{page}</button>
                   ))}
                   <button className="pagination-btn" onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))} disabled={currentPage >= totalPages}>
                      Next <Icon className="ti ti-angle-right" />
                   </button>
                </div>
             </div>
          </>
      ) : (
          <div className="cat-empty-state">
             <Icon className="ti ti-shopping-cart" />
             <h4>No Catalog Items Found</h4>
             {searchQuery || filterType || filterStatus !== '' ? (
                 <p>No catalog items match your current search criteria or filters. <a href="#!" onClick={() => { setSearchQuery(''); setFilterType(''); setFilterStatus(''); }}>Clear all filters</a> to see all items.</p>
             ) : (
                 <p>No catalog items have been created yet. <a href="#!" onClick={addNewCatalog}>Create your first catalog item</a> to get started.</p>
             )}
          </div>
      )}

      {/* New / Edit Catalog Item modal — standard legacy-modal design (matches Create New Batch). */}
      <div className={`legacy-modal-backdrop ${catalogModalOpen ? 'active' : ''}`} onClick={closeCatalogModal}>
         <div className="legacy-modal-dialog legacy-large" role="dialog" aria-modal="true" onClick={e => e.stopPropagation()}>
            <div className="legacy-modal-header">
               <h3>{isEditing ? 'Edit Catalog Item' : 'New Catalog Item'}</h3>
               <button type="button" className="legacy-modal-close" onClick={closeCatalogModal}>
                  <Icon className="ti ti-close" />
               </button>
            </div>
            <form className="catalog-modal-form form-modal" onSubmit={(event) => { event.preventDefault(); saveCatalog(); }}>
               <div className="legacy-modal-body">
                  <div className="asset-form-section">
                     <div className="asset-form-section-title"><Icon className="ti ti-info-circle" /> Basic Information</div>
                     <div className="asset-form-grid basic-grid">
                        <label className="field-cell">
                           <div className="float-field">
                              <input type="text" className="float-control" placeholder=" " value={newCatalog.title || ''} onChange={e => setNewCatalog({ ...newCatalog, title: e.target.value })} />
                              <span className="float-label">Title <span className="req">*</span></span>
                           </div>
                           <span className="field-hint">Main title of the catalog item.</span>
                        </label>
                        <label className="field-cell">
                           <div className="float-field">
                              <input type="text" className="float-control" placeholder=" " value={newCatalog.code || ''} onChange={e => setNewCatalog({ ...newCatalog, code: e.target.value })} />
                              <span className="float-label">Code <span className="req">*</span></span>
                           </div>
                           <span className="field-hint">Unique identifier.</span>
                        </label>
                        <label className="field-cell full-span">
                           <div className="float-field float-textarea">
                              <textarea className="float-control" placeholder=" " value={newCatalog.brief || ''} onChange={e => setNewCatalog({ ...newCatalog, brief: e.target.value })} />
                              <span className="float-label">Brief Description <span className="req">*</span></span>
                           </div>
                        </label>
                        <label className="field-cell">
                           <div className="float-field">
                              <input type="text" className="float-control" placeholder=" " value={newCatalog.pageUrl || ''} onChange={e => setNewCatalog({ ...newCatalog, pageUrl: e.target.value })} />
                              <span className="float-label">Page URL</span>
                           </div>
                        </label>
                        <label className="field-cell">
                           <div className="float-field float-always">
                              <Select className="float-control" value={newCatalog.type || '1'} onChange={e => setNewCatalog({ ...newCatalog, type: e.target.value })}>
                                 <option value="1">Course</option>
                                 <option value="2">Exam</option>
                              </Select>
                              <span className="float-label">Type <span className="req">*</span></span>
                           </div>
                        </label>
                        {isEditing && (
                        <label className="field-cell">
                           <div className="float-field float-always">
                              <Select className="float-control" value={newCatalog.status} onChange={e => setNewCatalog({ ...newCatalog, status: Number(e.target.value) })}>
                                 <option value="1">Active</option>
                                 <option value="0">Inactive</option>
                              </Select>
                              <span className="float-label">Status</span>
                           </div>
                        </label>
                        )}
                     </div>
                  </div>

                  <div className="asset-form-section">
                     <div className="asset-form-section-title"><Icon className="ti ti-photo" /> Display Image</div>
                     <div style={{ display: 'flex', gap: '20px', alignItems: 'flex-start' }}>
                        <div style={{ width: '150px', height: '100px', background: '#f5f5f5', border: '1px dashed #ccc', borderRadius: '8px', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                           {newCatalog.displayImage ? <img src={newCatalog.displayImage} alt="Preview" style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} /> : <Icon className="ti ti-image" style={{ fontSize: '32px', color: '#ccc' }} />}
                        </div>
                        <label className="field-cell" style={{ flex: 1 }}>
                           <div className="float-field">
                              <input type="text" className="float-control" placeholder=" " value={newCatalog.displayImage || ''} onChange={e => setNewCatalog({ ...newCatalog, displayImage: e.target.value })} />
                              <span className="float-label">Image URL</span>
                           </div>
                        </label>
                     </div>
                  </div>

                  <div className="asset-form-section">
                     <div className="asset-form-section-title"><Icon className="ti ti-tag" /> Pricing Information</div>
                     <div className="asset-form-grid config-grid">
                        <label className="field-cell">
                           <div className="float-field">
                              <input type="number" className="float-control" placeholder=" " min="0" step="0.01" value={newCatalog.originalPrice ?? ''} onChange={e => setNewCatalog({ ...newCatalog, originalPrice: e.target.value })} />
                              <span className="float-label">Original Price (₹) <span className="req">*</span></span>
                           </div>
                        </label>
                        <label className="field-cell">
                           <div className="float-field">
                              <input type="number" className="float-control" placeholder=" " min="0" step="0.01" value={newCatalog.sellingPrice ?? ''} onChange={e => setNewCatalog({ ...newCatalog, sellingPrice: e.target.value })} />
                              <span className="float-label">Selling Price (₹) <span className="req">*</span></span>
                           </div>
                        </label>
                        <label className="field-cell">
                           <div className="float-field float-always">
                              <input type="text" className="float-control" value={`${calculateDiscountPercentageForNew()}%`} disabled />
                              <span className="float-label">Discount Percentage</span>
                           </div>
                        </label>
                     </div>
                     <div className="cat-alert cat-alert-warning" style={{ marginTop: '15px' }}>
                        <strong style={{ color: '#856404' }}>💡 Pricing Preview:</strong><br />
                        {newCatalog.originalPrice && newCatalog.sellingPrice ? (
                           <span style={{ color: '#856404' }}>
                              Original: <span style={{ textDecoration: 'line-through' }}>₹{newCatalog.originalPrice}</span>
                              → Selling: <strong>₹{newCatalog.sellingPrice}</strong>
                              {Number(newCatalog.originalPrice) > Number(newCatalog.sellingPrice) && ` (Save ₹${Number(newCatalog.originalPrice) - Number(newCatalog.sellingPrice)})`}
                           </span>
                        ) : (
                           <span style={{ color: '#856404' }}>Enter prices to see preview</span>
                        )}
                     </div>
                  </div>
               </div>
               <div className="legacy-modal-footer">
                  <button type="button" className="legacy-btn legacy-btn-default" onClick={closeCatalogModal} disabled={saving}>Cancel</button>
                  <button type="submit" className="legacy-btn legacy-btn-success" disabled={saving}>
                     {saving ? 'Saving…' : isEditing ? 'Update Catalog Item' : 'Create Catalog Item'}
                  </button>
               </div>
            </form>
         </div>
      </div>

      {/* Status Toggle confirmation — standard legacy-confirm design. */}
      <div className={`legacy-modal-backdrop ${statusToggleModalOpen ? 'active' : ''}`} onClick={() => setStatusToggleModalOpen(false)}>
         <div className="legacy-modal-dialog legacy-confirm" role="dialog" aria-modal="true" onClick={e => e.stopPropagation()}>
            <div className={`legacy-modal-header ${selectedItemForToggle.status === 1 ? 'legacy-danger-header' : ''}`}>
               <h3>{selectedItemForToggle.status === 1 ? 'Disable Catalog Item' : 'Enable Catalog Item'}</h3>
               <button type="button" className="legacy-modal-close" onClick={() => setStatusToggleModalOpen(false)}>
                  <Icon className="ti ti-close" />
               </button>
            </div>
            <div className="legacy-modal-body">
               <p>
                  {selectedItemForToggle.status === 1
                     ? `Do you want to disable "${selectedItemForToggle.title || 'this catalog item'}"? It will become unavailable for users to purchase.`
                     : `Do you want to enable "${selectedItemForToggle.title || 'this catalog item'}" again? Users will be able to purchase it.`}
               </p>
            </div>
            <div className="legacy-modal-footer">
               <button type="button" className="legacy-btn legacy-btn-default" onClick={() => setStatusToggleModalOpen(false)}>Cancel</button>
               <button type="button" className={`legacy-btn ${selectedItemForToggle.status === 1 ? 'legacy-btn-danger' : 'legacy-btn-success'}`} onClick={confirmToggleStatus} disabled={saving}>
                  <Icon className={`ti ${selectedItemForToggle.status === 1 ? 'ti-power-off' : 'ti-reload'}`} />
                  {selectedItemForToggle.status === 1 ? 'Disable Item' : 'Enable Item'}
               </button>
            </div>
         </div>
      </div>
    </div>
  );
}
