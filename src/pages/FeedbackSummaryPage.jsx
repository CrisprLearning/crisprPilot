import React, { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import ToastRegion from '../components/ToastRegion';
import { feedbackSummary, listFeedback } from '../lib/feedbackApi';
import useDebouncedValue from '../hooks/useDebouncedValue';
import Icon from '../components/Icon';
import Select from '../components/Select';
import { usePermission } from '../lib/userStore';
import { PERMS } from '../lib/permissions';

// One CSV cell: quoted when it holds a comma, quote or line break; a leading
// = + - @ is prefixed so a spreadsheet does not run it as a formula.
function csvCell(value) {
  let text = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function downloadCsv(filename, rows) {
  const csv = rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function formatLastReceived(unixSeconds) {
  if (!unixSeconds) return 'No submissions yet';
  const d = new Date(unixSeconds * 1000);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  const yesterday = new Date(now); yesterday.setDate(now.getDate() - 1);
  const isYesterday = d.toDateString() === yesterday.toDateString();
  if (sameDay) return 'Last received today';
  if (isYesterday) return 'Last received yesterday';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `Last received ${months[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
}

function RatingStars({ rating }) {
  const value = Math.max(0, Math.min(5, Number(rating) || 0));
  return (
    <span style={{ display: 'inline-flex', gap: '2px', fontSize: '14px', lineHeight: 1 }}>
      {[0, 1, 2, 3, 4].map((i) => {
        // Snap each star to empty / half / full so 3.5 → 3 full, 1 half, 1 empty.
        const fill = Math.round(Math.max(0, Math.min(1, value - i)) * 2) / 2;
        return (
          <span key={i} style={{ position: 'relative', display: 'inline-block' }}>
            <Icon className="fa fa-star" style={{ color: '#d6dde0' }} />
            <span style={{ position: 'absolute', left: 0, top: 0, width: `${fill * 100}%`, height: '100%', overflow: 'hidden', whiteSpace: 'nowrap' }}>
              <Icon className="fa fa-star" style={{ color: '#fbbf24' }} />
            </span>
          </span>
        );
      })}
    </span>
  );
}

function formatDateTime(value) {
  if (!value) return 'Not set';
  const d = new Date(value);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const hours = d.getHours();
  const minutes = d.getMinutes();
  const ampm = hours >= 12 ? 'PM' : 'AM';
  const h12 = hours % 12 || 12;
  const mm = String(minutes).padStart(2, '0');
  return `${months[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()} ${h12}:${mm} ${ampm}`;
}

function getPageNumbers(currentPage, totalPages) {
  const pages = [];
  if (totalPages <= 7) {
    for (let i = 1; i <= totalPages; i++) pages.push(i);
  } else if (currentPage <= 4) {
    for (let i = 1; i <= 5; i++) pages.push(i);
    pages.push('...');
    pages.push(totalPages);
  } else if (currentPage >= totalPages - 3) {
    pages.push(1);
    pages.push('...');
    for (let i = totalPages - 4; i <= totalPages; i++) pages.push(i);
  } else {
    pages.push(1);
    pages.push('...');
    for (let i = currentPage - 1; i <= currentPage + 1; i++) pages.push(i);
    pages.push('...');
    pages.push(totalPages);
  }
  return pages;
}

function StarRating({ rating }) {
  return (
    <div style={{ display: 'flex', color: '#fbbf24', fontSize: '16px', gap: '2px' }}>
      {[1, 2, 3, 4, 5].map((star) => (
        <Icon key={star} className="fa fa-star" style={{ color: star <= rating ? '#fbbf24' : '#d6dde0' }} />
      ))}
    </div>
  );
}

// /admin/feedback/list sorts by name | title | rating | createdAt.
const SORT_COL_TO_API = {
  studentName: 'name',
  itemType: 'title',
  rating: 'rating',
  submittedAt: 'createdAt',
};

// The feedback types the API knows (FeedbackTypes::CODES).
const TYPE_LABEL = { COURSE: 'Course', LIVE: 'Live Class', QUIZ: 'Quiz' };
const TYPE_OPTIONS = ['COURSE', 'LIVE', 'QUIZ'];
// Where /admin/feedback/list looks for the search text (`filterBy`).
const SEARCH_IN_OPTIONS = [
  { value: '', label: 'Everywhere' },
  { value: 'Title', label: 'Title' },
  { value: 'Name', label: 'Student name' },
  { value: 'Email', label: 'Student email' },
  { value: 'Comments', label: 'Remarks' },
];
// The list has no average of its own, so the average for a filtered list is
// worked out from the matching submissions, up to this many rows.
const AVERAGE_ROW_CAP = 1000;

function getSummaryTileTitle(item) {
  if (item.title) return item.title;
  const parts = [TYPE_LABEL[item.type] || item.type];
  if (item.courseId != null) parts.push(`C${item.courseId}`);
  if (item.moduleId != null) parts.push(`M${item.moduleId}`);
  if (item.chapterId != null) parts.push(`Ch${item.chapterId}`);
  return parts.join(' · ');
}

export default function FeedbackSummaryPage() {
  const [searchParams, setSearchParams] = useSearchParams();

  const [searchQuery, setSearchQuery] = useState(() => searchParams.get('q') || '');
  const debouncedSearchQuery = useDebouncedValue(searchQuery);
  // The filters /admin/feedback/list accepts: type, and where the search looks.
  const [typeFilter, setTypeFilter] = useState(() => {
    const raw = (searchParams.get('type') || '').toUpperCase();
    return TYPE_OPTIONS.includes(raw) ? raw : '';
  });
  const [searchIn, setSearchIn] = useState(() => {
    const raw = searchParams.get('in') || '';
    return SEARCH_IN_OPTIONS.some((o) => o.value === raw) ? raw : '';
  });
  const [showFilterModal, setShowFilterModal] = useState(false);

  const [pageSize, setPageSize] = useState(20);
  const [currentPage, setCurrentPage] = useState(1);
  const [sortColumn, setSortColumn] = useState('submittedAt');
  const [sortDirection, setSortDirection] = useState('desc');

  const [toasts, setToasts] = useState([]);

  // ── Summary tiles (from /feedback/summary) ──
  const [summaryTiles, setSummaryTiles] = useState([]);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [summaryError, setSummaryError] = useState('');
  const [tilesPage, setTilesPage] = useState(1);
  const [tilesLastPage, setTilesLastPage] = useState(1);
  const [summaryAttempt, setSummaryAttempt] = useState(0);
  const [listAttempt, setListAttempt] = useState(0);
  const [selectedTile, setSelectedTile] = useState(null);
  const TILES_PER_PAGE = 5;

  useEffect(() => {
    let cancelled = false;
    setSummaryLoading(true);
    setSummaryError('');
    feedbackSummary({ sortBy: 'rating', sortOrder: 'DESC', page: tilesPage, limit: TILES_PER_PAGE })
      .then((body) => {
        if (cancelled) return;
        setSummaryTiles(Array.isArray(body?.data) ? body.data : []);
        setTilesLastPage(body?.pagination?.lastPage ?? 1);
      })
      .catch((err) => {
        if (cancelled) return;
        setSummaryTiles([]);
        setSummaryError(err?.message || 'Failed to load summary');
        showToast('error', 'Load failed', err?.message || 'Failed to load summary');
      })
      .finally(() => {
        if (!cancelled) setSummaryLoading(false);
      });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tilesPage, summaryAttempt]);

  function tilesMatch(a, b) {
    if (!a || !b) return false;
    return a.type === b.type
      && (a.courseId ?? null) === (b.courseId ?? null)
      && (a.moduleId ?? null) === (b.moduleId ?? null)
      && (a.chapterId ?? null) === (b.chapterId ?? null);
  }

  function handleTileClick(tile) {
    // The list cannot be filtered by item ids, only by type and title text,
    // so an item without a title cannot be opened.
    if (!tile.title) return;
    const next = tilesMatch(selectedTile, tile) ? null : tile;
    setSelectedTile(next);
    // Entering a tile ("Showing reviews for…") view takes over the list, so any
    // search text / modal filters that were applied are cleared.
    if (next) clearFilters();
    setCurrentPage(1);
  }

  // ── List (from /feedback/list) ──
  const [listRows, setListRows] = useState([]);
  const [listTotal, setListTotal] = useState(0);
  const [listLoading, setListLoading] = useState(false);
  const [listError, setListError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setListLoading(true);
    setListError('');
    const params = {
      page: currentPage,
      size: pageSize,
      sortBy: SORT_COL_TO_API[sortColumn] || 'createdAt',
      sortOrder: sortDirection.toUpperCase(),
    };
    if (selectedTile) {
      // The API filters by type and by text in the title; it does not take
      // course / module / chapter ids.
      params.type = selectedTile.type;
      params.filterBy = 'Title';
      params.searchKey = selectedTile.title;
    } else {
      if (typeFilter) params.type = typeFilter;
      if (debouncedSearchQuery.trim()) {
        if (searchIn) params.filterBy = searchIn;
        params.searchKey = debouncedSearchQuery.trim();
      }
    }
    listFeedback(params)
      .then((body) => {
        if (cancelled) return;
        setListRows(Array.isArray(body?.data) ? body.data : []);
        setListTotal(body?.pagination?.total ?? 0);
      })
      .catch((err) => {
        if (cancelled) return;
        setListError(err?.message || 'Failed to load feedback');
        showToast('error', 'Load failed', err?.message || 'Failed to load feedback');
        setListRows([]);
        setListTotal(0);
      })
      .finally(() => {
        if (!cancelled) setListLoading(false);
      });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentPage, pageSize, sortColumn, sortDirection, debouncedSearchQuery, searchIn, typeFilter, selectedTile, listAttempt]);

  // Every submission the current filters match, read from /feedback/list
  // page by page in the order on screen, saved as a CSV file.
  const { can } = usePermission();
  const [exporting, setExporting] = useState(false);

  async function exportList() {
    if (exporting) return;
    const params = { size: 100, sortBy: SORT_COL_TO_API[sortColumn] || 'createdAt', sortOrder: sortDirection.toUpperCase() };
    if (selectedTile) {
      params.type = selectedTile.type;
      params.filterBy = 'Title';
      params.searchKey = selectedTile.title;
    } else {
      if (typeFilter) params.type = typeFilter;
      if (debouncedSearchQuery.trim()) {
        if (searchIn) params.filterBy = searchIn;
        params.searchKey = debouncedSearchQuery.trim();
      }
    }
    setExporting(true);
    try {
      const rows = [];
      let page = 1;
      let lastPage = 1;
      do {
        // eslint-disable-next-line no-await-in-loop
        const body = await listFeedback({ ...params, page });
        rows.push(...(Array.isArray(body?.data) ? body.data : []));
        lastPage = Number(body?.pagination?.lastPage) || 1;
        page += 1;
      } while (page <= lastPage);
      if (rows.length === 0) {
        showToast('info', 'Nothing to export', 'No feedback matches the current filters.');
        return;
      }
      const submittedAt = (seconds) => (Number(seconds) > 0 ? new Date(Number(seconds) * 1000).toISOString().replace('T', ' ').slice(0, 19) : '');
      downloadCsv(`feedback-${new Date().toISOString().slice(0, 10)}.csv`, [
        ['Submitted At (UTC)', 'Type', 'Title', 'Rating', 'Comments', 'Student', 'Email', 'Mobile'],
        ...rows.map((fb) => [
          submittedAt(fb.createdAt), fb.type, fb.title, fb.rating, fb.comments,
          // A submission sent anonymously carries no sender.
          fb.candidate ? fb.candidate.name : 'Anonymous', fb.candidate?.email, fb.candidate?.mobile,
        ]),
      ]);
      showToast('success', 'Export ready', `${rows.length} feedback ${rows.length === 1 ? 'entry' : 'entries'} saved as a CSV file.`);
    } catch (err) {
      showToast('error', 'Export failed', err?.message || 'The feedback could not be exported.');
    } finally {
      setExporting(false);
    }
  }

  function showToast(type, title, message) {
    const id = Date.now() + Math.random();
    setToasts((current) => [...current, { id, type, title, message }]);
    window.setTimeout(() => setToasts((current) => current.filter((t) => t.id !== id)), 5000);
  }

  // ── Average chip ──
  // A selected tile's average comes straight from /feedback/summary. For a
  // searched / type-filtered list it is the mean rating of every matching
  // submission, read from /feedback/list page by page.
  const filtersActive = !selectedTile && Boolean(debouncedSearchQuery.trim() || typeFilter);
  const [filteredAverage, setFilteredAverage] = useState(null);

  useEffect(() => {
    setFilteredAverage(null);
    if (!filtersActive) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const params = { size: 100, sortBy: 'createdAt', sortOrder: 'DESC' };
        if (typeFilter) params.type = typeFilter;
        if (debouncedSearchQuery.trim()) {
          if (searchIn) params.filterBy = searchIn;
          params.searchKey = debouncedSearchQuery.trim();
        }
        let page = 1;
        let lastPage = 1;
        let sum = 0;
        let count = 0;
        do {
          // eslint-disable-next-line no-await-in-loop
          const body = await listFeedback({ ...params, page });
          if (cancelled) return;
          const total = Number(body?.pagination?.total) || 0;
          if (total === 0 || total > AVERAGE_ROW_CAP) return;
          (Array.isArray(body?.data) ? body.data : []).forEach((fb) => { sum += Number(fb.rating) || 0; count += 1; });
          lastPage = Number(body?.pagination?.lastPage) || 1;
          page += 1;
        } while (page <= lastPage);
        if (!cancelled && count > 0) setFilteredAverage({ avg: (sum / count).toFixed(2), count });
      } catch (_err) {
        // The list itself reports the failure; the chip just stays hidden.
      }
    })();
    return () => { cancelled = true; };
  }, [filtersActive, debouncedSearchQuery, searchIn, typeFilter, listAttempt]);

  const summary = selectedTile
    ? { avg: (Number(selectedTile.rating) || 0).toFixed(2), count: Number(selectedTile.totalCount) || 0 }
    : (filteredAverage || { avg: 0, count: 0 });

  function toggleSort(col) {
    setCurrentPage(1);
    if (sortColumn === col) { setSortDirection((d) => (d === 'asc' ? 'desc' : 'asc')); return; }
    setSortColumn(col);
    setSortDirection('asc');
  }

  function getSortIcon(col) {
    if (sortColumn !== col) return 'ti-exchange-vertical';
    return sortDirection === 'asc' ? 'ti-angle-up' : 'ti-angle-down';
  }

  function clearFilters() {
    setSearchQuery('');
    setSearchIn('');
    setTypeFilter('');
    setCurrentPage(1);
  }

  const hasActiveFilters = Boolean(searchQuery || searchIn || typeFilter);

  // Filters that live inside the modal (everything except the inline search box)
  const modalFilterCount = (typeFilter ? 1 : 0) + (searchIn ? 1 : 0);
  const hasModalFilters = modalFilterCount > 0;

  // Keep filters reflected in the URL so they can be shared / restored.
  useEffect(() => {
    const next = {};
    if (searchQuery) next.q = searchQuery;
    if (typeFilter) next.type = typeFilter;
    if (searchIn) next.in = searchIn;
    setSearchParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchQuery, typeFilter, searchIn]);

  const totalPages = Math.max(1, Math.ceil(listTotal / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const startIndex = listTotal === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const endIndex = Math.min(safePage * pageSize, listTotal);

  return (
    <section className="report-page exam-attempt-report-page data-table-page">
      <ToastRegion toasts={toasts} onDismiss={(id) => setToasts((c) => c.filter((t) => t.id !== id))} />

      {/* ── Standard Page Header ── */}
      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="fa fa-star-half-o" /></span>
          <div>
            <h2>Feedback Summary</h2>
            <p>Consolidated view of all student feedback for courses and exams.</p>
          </div>
        </div>
      </div>

      {/* ── Feedback on Recent Sessions (single row, max 5 cards, paginated) ── */}
      <div
        className="ear-summary-tiles-section"
        style={{
          margin: '0 0 16px 0',
          padding: '16px 18px',
          background: 'linear-gradient(135deg, #f0fbfd 0%, #e6f6f9 100%)',
          border: '1px solid #bfe9f2',
          borderRadius: 12,
          boxShadow: '0 1px 3px rgba(0,96,115,0.08)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12, gap: 12 }}>
          <h4 style={{ margin: 0, color: '#16353c', fontSize: 15, display: 'flex', alignItems: 'center', gap: 8 }}>
            <Icon className="ti ti-time" style={{ color: '#006073' }} />
            Feedback on Recent Sessions
            {summaryLoading && <span style={{ fontSize: 12, color: '#59757b', fontWeight: 'normal' }}>Loading…</span>}
            {summaryError && (
              <span style={{ fontSize: 12, color: '#c0392b', fontWeight: 'normal' }}>
                {summaryError}{' '}
                <button type="button" className="ear-btn-default" style={{ fontSize: 12, padding: '2px 10px', marginLeft: 6 }} onClick={() => setSummaryAttempt((n) => n + 1)}>
                  <Icon className="ti ti-reload" /> Retry
                </button>
              </span>
            )}
          </h4>
          {tilesLastPage > 1 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 12, color: '#59757b', minWidth: 56, textAlign: 'center' }}>
                {tilesPage} / {tilesLastPage}
              </span>
            </div>
          )}
        </div>
        {!summaryLoading && !summaryError && summaryTiles.length === 0 ? (
          <div style={{ padding: 16, background: '#fafbfc', borderRadius: 8, color: '#59757b', fontSize: 13 }}>
            No feedback summary available yet.
          </div>
        ) : (
          <div style={{ display: 'flex', alignItems: 'stretch', gap: 10 }}>
            {tilesLastPage > 1 && (
              <button
                type="button"
                className="ear-page-btn"
                style={{ flexShrink: 0, alignSelf: 'stretch' }}
                disabled={tilesPage <= 1 || summaryLoading}
                onClick={() => setTilesPage((p) => Math.max(1, p - 1))}
                aria-label="Previous tiles"
              >
                <Icon className="ti ti-angle-left" />
              </button>
            )}
            <div
              style={{
                flex: 1,
                minWidth: 0,
                display: 'grid',
                gridTemplateColumns: 'repeat(5, minmax(0, 1fr))',
                gap: 12,
              }}
            >
            {summaryTiles.map((item, idx) => {
              const ratingNum = Number(item.rating) || 0;
              const isSelected = tilesMatch(selectedTile, item);
              return (
                <button
                  type="button"
                  key={`${item.type}-${item.courseId}-${item.moduleId}-${item.chapterId}-${idx}`}
                  onClick={() => handleTileClick(item)}
                  disabled={!item.title}
                  title={item.title ? undefined : 'Reviews for an untitled item cannot be listed'}
                  style={{
                    background: isSelected ? '#e6f6f9' : '#fff',
                    border: `1px solid ${isSelected ? '#00a8cc' : '#e3e8ec'}`,
                    borderRadius: 8,
                    padding: '12px 14px',
                    boxShadow: isSelected ? '0 0 0 2px rgba(0,168,204,0.18)' : '0 1px 2px rgba(0,0,0,0.03)',
                    textAlign: 'left',
                    cursor: item.title ? 'pointer' : 'default',
                    font: 'inherit',
                  }}
                >
                  <div
                    title={getSummaryTileTitle(item)}
                    style={{
                      fontWeight: 600,
                      color: '#16353c',
                      fontSize: 13,
                      marginBottom: 6,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {getSummaryTileTitle(item)}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                    <span style={{ fontSize: 18, fontWeight: 700, color: '#006073' }}>
                      {ratingNum.toFixed(2)}
                    </span>
                    <span style={{ fontSize: 12, color: '#59757b' }}>of 5</span>
                    <RatingStars rating={ratingNum} />
                  </div>
                  <div style={{ fontSize: 11, color: '#59757b' }}>
                    from <strong>{item.totalCount ?? 0}</strong> review{item.totalCount === 1 ? '' : 's'}
                  </div>
                  <div style={{ fontSize: 11, color: '#59757b', marginTop: 2 }}>
                    {formatLastReceived(item.lastSubmissionAt)}
                  </div>
                </button>
              );
            })}
            </div>
            {tilesLastPage > 1 && (
              <button
                type="button"
                className="ear-page-btn"
                style={{ flexShrink: 0, alignSelf: 'stretch' }}
                disabled={tilesPage >= tilesLastPage || summaryLoading}
                onClick={() => setTilesPage((p) => Math.min(tilesLastPage, p + 1))}
                aria-label="Next tiles"
              >
                <Icon className="ti ti-angle-right" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* ── Search bar + Filters button (standard) ── */}
      <div className="filter-bar">
        <div className="search-wrapper" style={selectedTile ? { opacity: 0.5 } : undefined}>
          <Icon className="ti ti-search search-icon" />
          <input
            type="text"
            className="search-input"
            placeholder={selectedTile ? 'Search disabled while viewing a tile' : 'Search title, student or remarks...'}
            value={searchQuery}
            disabled={!!selectedTile}
            onChange={(event) => { setSearchQuery(event.target.value); setCurrentPage(1); }}
          />
        </div>
        <button
          type="button"
          className={`filter-toggle-btn${hasModalFilters ? ' active' : ''}`}
          disabled={!!selectedTile}
          onClick={() => setShowFilterModal(true)}
        >
          <Icon className="ti ti-filter" /> Filters
          {modalFilterCount > 0 && <span className="filter-count">{modalFilterCount}</span>}
        </button>
        {hasActiveFilters && (
          <button type="button" className="filter-clear-btn" onClick={clearFilters}>
            <Icon className="ti ti-reload" /> Clear
          </button>
        )}
        {(hasActiveFilters || selectedTile) && summary.count > 0 && (
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '5px 12px',
              borderRadius: 20,
              background: '#fff7e6',
              border: '1px solid #ffe1a8',
              color: '#92600a',
              fontSize: 13,
              fontWeight: 600,
            }}
          >
            <Icon className="fa fa-star" style={{ color: '#fbbf24' }} />
            {summary.avg} from {summary.count} review{summary.count === 1 ? '' : 's'}
          </span>
        )}
        {listLoading && <span style={{ color: '#59757b', fontSize: 12 }}>Loading…</span>}
        {listError && (
          <span style={{ color: '#c0392b', fontSize: 12 }}>
            {listError}{' '}
            <button type="button" className="ear-btn-default" style={{ fontSize: 12, padding: '2px 10px', marginLeft: 6 }} onClick={() => setListAttempt((n) => n + 1)}>
              <Icon className="ti ti-reload" /> Retry
            </button>
          </span>
        )}
        {can(PERMS.FEEDBACK_EXPORT) && (
          <button
            type="button"
            className="ear-btn-export"
            style={{ marginLeft: 'auto' }}
            disabled={exporting || listLoading || listTotal === 0}
            title="Save every feedback entry matching the current filters as a CSV file"
            onClick={exportList}
          >
            <Icon className="ti ti-download" /> {exporting ? 'Exporting…' : 'Export List to CSV'}
          </button>
        )}
      </div>

      {/* ── Filter Modal ── */}
      {showFilterModal && (
        <div
          className="legacy-modal-backdrop active"
          role="presentation"
          onMouseDown={(e) => { if (e.target === e.currentTarget) setShowFilterModal(false); }}
        >
          <div className="legacy-modal-dialog legacy-large" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <div className="legacy-modal-header">
              <h3>Filter Feedback</h3>
              <button type="button" className="legacy-modal-close" onClick={() => setShowFilterModal(false)}>
                <Icon className="ti ti-close" />
              </button>
            </div>
            <form className="form-modal" onSubmit={(event) => { event.preventDefault(); setShowFilterModal(false); }}>
              <div className="legacy-modal-body">
                <div className="asset-form-section">
                  <div className="asset-form-section-title"><Icon className="ti ti-filter" /> Filters</div>
                  <div className="asset-form-grid">
                    <label className="field-cell">
                      <div className="float-field float-always">
                        <Select
                          className="float-control"
                          value={typeFilter}
                          onChange={(event) => { setTypeFilter(event.target.value); setCurrentPage(1); }}
                        >
                          <option value="">All Types</option>
                          {TYPE_OPTIONS.map((t) => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}
                        </Select>
                        <span className="float-label">Feedback Type</span>
                      </div>
                    </label>

                    <label className="field-cell">
                      <div className="float-field float-always">
                        <Select
                          className="float-control"
                          value={searchIn}
                          onChange={(event) => { setSearchIn(event.target.value); setCurrentPage(1); }}
                        >
                          {SEARCH_IN_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                        </Select>
                        <span className="float-label">Search In</span>
                      </div>
                    </label>
                  </div>
                </div>

                {/* Active Filters */}
                {hasActiveFilters && (
                  <div className="ear-active-filters">
                    <span className="ear-active-filters-label">Active Filters:</span>
                    {searchQuery && (
                      <span className="ear-filter-badge">
                        Search: &ldquo;{searchQuery}&rdquo;
                        <button type="button" onClick={() => setSearchQuery('')}><Icon className="ti ti-close" /></button>
                      </span>
                    )}
                    {typeFilter && (
                      <span className="ear-filter-badge">
                        Type: {TYPE_LABEL[typeFilter]}
                        <button type="button" onClick={() => setTypeFilter('')}><Icon className="ti ti-close" /></button>
                      </span>
                    )}
                    {searchIn && (
                      <span className="ear-filter-badge">
                        Search in: {SEARCH_IN_OPTIONS.find((o) => o.value === searchIn)?.label}
                        <button type="button" onClick={() => setSearchIn('')}><Icon className="ti ti-close" /></button>
                      </span>
                    )}
                  </div>
                )}
              </div>
              <div className="legacy-modal-footer">
                <button type="button" className="legacy-btn legacy-btn-default" onClick={clearFilters}>
                  <Icon className="ti ti-reload" /> Clear Filters
                </button>
                <button type="submit" className="legacy-btn legacy-btn-success">
                  <Icon className="ti ti-check" /> Apply Filters
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Selected-tile banner ── */}
      {selectedTile && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            padding: '8px 12px',
            background: '#e6f6f9',
            border: '1px solid #00a8cc',
            borderRadius: 6,
            marginBottom: 10,
            fontSize: 13,
            color: '#16353c',
          }}
        >
          <span>
            <Icon className="ti ti-filter" style={{ marginRight: 6, color: '#006073' }} />
            Showing {TYPE_LABEL[selectedTile.type] || selectedTile.type} reviews titled <strong>{getSummaryTileTitle(selectedTile)}</strong>
          </span>
          <button
            type="button"
            className="ear-btn-default"
            style={{ fontSize: 12, padding: '4px 10px' }}
            onClick={() => { setSelectedTile(null); setCurrentPage(1); }}
          >
            <Icon className="ti ti-list" /> Show All Reviews
          </button>
        </div>
      )}

      {/* ── Table ── */}
      {(listRows.length > 0 || listLoading) ? (
        <div className="students-table-container">
          <table className={`students-table ${listLoading ? 'thead-loading' : ''}`}>
            <thead>
              <tr>
                <th className={`sortable${sortColumn === 'studentName' ? ' active' : ''}`} onClick={() => toggleSort('studentName')}>
                  Student <Icon className={`ti ${getSortIcon('studentName')} sort-icon`} />
                </th>
                <th className={`sortable${sortColumn === 'itemType' ? ' active' : ''}`} onClick={() => toggleSort('itemType')}>
                  Context <Icon className={`ti ${getSortIcon('itemType')} sort-icon`} />
                </th>
                <th>Remarks</th>
                <th className={`sortable${sortColumn === 'rating' ? ' active' : ''}`} style={{ width: 140 }} onClick={() => toggleSort('rating')}>
                  Rating <Icon className={`ti ${getSortIcon('rating')} sort-icon`} />
                </th>
                <th className={`sortable${sortColumn === 'submittedAt' ? ' active' : ''}`} style={{ width: 180 }} onClick={() => toggleSort('submittedAt')}>
                  Date <Icon className={`ti ${getSortIcon('submittedAt')} sort-icon`} />
                </th>
              </tr>
            </thead>
            {listLoading ? (
            <tbody>
              {Array.from({ length: 8 }, (_, i) => (
                <tr key={`sk-${i}`}>
                  {Array.from({ length: 5 }, (_, j) => (
                    <td key={j}><div className="table-skeleton medium" /></td>
                  ))}
                </tr>
              ))}
            </tbody>
            ) : (
            <tbody>
              {listRows.map((fb) => {
                const candidate = fb.candidate || {};
                const createdMs = fb.createdAt ? fb.createdAt * 1000 : null;
                return (
                  <tr key={fb.id}>
                    <td>
                      {candidate.name ? (
                        <>
                          <strong>{candidate.name}</strong>
                          {candidate.email && (
                            <div style={{ fontSize: '11px', color: '#59757b' }}>{candidate.email}</div>
                          )}
                        </>
                      ) : (
                        <span className="ear-td-muted"><Icon className="ti ti-na" /> Anonymous</span>
                      )}
                    </td>
                    <td>
                      <div>
                        <strong>{fb.title || '-'}</strong>{' '}
                        <span className="ear-td-muted" style={{ fontSize: '11px' }}>({TYPE_LABEL[fb.type] || fb.type})</span>
                      </div>
                    </td>
                    <td>
                      {fb.comments ? (
                        <span style={{ fontStyle: 'italic', color: '#16353c' }}>&quot;{fb.comments}&quot;</span>
                      ) : (
                        <span className="ear-td-muted">-</span>
                      )}
                    </td>
                    <td>
                      <StarRating rating={fb.rating} />
                    </td>
                    <td className="ear-td-datetime">{createdMs ? formatDateTime(createdMs) : '-'}</td>
                  </tr>
                );
              })}
            </tbody>
            )}
          </table>

          {/* Pagination */}
          <div className="pagination-container">
            <div className="pagination-info">
              <span>Showing {startIndex} to {endIndex} of {listTotal} entries</span>
              <Select
                className="page-size-select"
                value={pageSize}
                onChange={(event) => { setPageSize(Number(event.target.value)); setCurrentPage(1); }}
              >
                {[20, 50, 100, 200].map((size) => <option key={size} value={size}>Show {size}</option>)}
              </Select>
            </div>
            <div className="pagination-controls">
              <button type="button" className="pagination-btn" disabled={safePage === 1} onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}>
                <Icon className="ti ti-angle-left" /> Previous
              </button>
              {getPageNumbers(safePage, totalPages).map((page, index) => (
                page === '...'
                  ? <span key={`ellipsis-${index}`} className="pagination-ellipsis">...</span>
                  : (
                    <button
                      key={page}
                      type="button"
                      className={`pagination-btn${safePage === page ? ' active' : ''}`}
                      onClick={() => setCurrentPage(page)}
                    >
                      {page}
                    </button>
                  )
              ))}
              <button type="button" className="pagination-btn" disabled={safePage === totalPages} onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}>
                Next <Icon className="ti ti-angle-right" />
              </button>
            </div>
          </div>
        </div>
      ) : listError ? (
        <div className="ear-empty-state">
          <Icon className="ti ti-alert" />
          <h4>Could not load feedback</h4>
          <p>{listError}</p>
          <button type="button" className="ear-btn-default" onClick={() => setListAttempt((n) => n + 1)}>
            <Icon className="ti ti-reload" /> Retry
          </button>
        </div>
      ) : (
        <div className="ear-empty-state">
          <Icon className="ti ti-search" />
          <h4>No Feedbacks Found</h4>
          <p>{hasActiveFilters ? 'Try adjusting your search or filters.' : 'No student feedback has been submitted yet.'}</p>
        </div>
      )}

    </section>
  );
}
