import React, { useEffect, useMemo, useRef, useState } from 'react';
import Icon from '../Icon';
import { apiError } from '../../lib/apiError';
import { showToast } from '../../lib/toast';
import Select from '../Select';
import useDebouncedValue from '../../hooks/useDebouncedValue';
import { COPY_STATUS, lookupStudents } from '../../lib/libraryApi';
import { formatInstitute } from '../../lib/instituteTime';
import { formatPhone } from '../../lib/phone';

// Shared building blocks of the Library screen, on the app's data-table
// system (styles/dataTable.css): status pills, stat cards, kebab row actions,
// sortable heads, empty state, pagination, plus the modal / drawer shell,
// form field and the student picker.

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// "8 Dec 2026": a moment on the institute's calendar; a calendar day (YYYY-MM-DD) as it is.
export function formatDate(value) {
  if (!value) return '—';
  const day = typeof value === 'string' && /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (day) return `${Number(day[3])} ${MONTHS[Number(day[2]) - 1]} ${day[1]}`;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return formatInstitute(d.getTime(), { day: 'numeric', month: 'short', year: 'numeric' }, 'en-GB');
}

export function initials(name = '') {
  return String(name).trim().split(/\s+/).slice(0, 2).map((w) => w[0] || '').join('').toUpperCase() || '??';
}

export function plural(n, one, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

export function shelfLabel(book) {
  const parts = [book?.rack, book?.shelf].filter(Boolean);
  return parts.length ? parts.join(' · ') : '—';
}

// "3 books · 14 days · 1 extension of 7 days"
export function rulesLabel(library) {
  if (!library) return '';
  const ext = library.extensionAllowed
    ? `${plural(library.maxExtensions, 'extension')} of ${plural(library.extensionDays, 'day')}`
    : 'no extensions';
  return `${plural(library.maxBooks, 'book')} per student · ${plural(library.maxDays, 'day')} · ${ext}`;
}

export function downloadCSV(filename, rows, columns) {
  const escape = (val) => {
    if (val == null) return '';
    const s = String(val);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [columns.map((c) => escape(c.label)).join(',')];
  rows.forEach((r) => lines.push(columns.map((c) => escape(typeof c.value === 'function' ? c.value(r) : r[c.value])).join(',')));
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

// Status pill for a loan: Issued / Extended / Overdue (red, with days) while
// it is out; Returned, Returned late (red), Damaged or Missed once closed.
export function DuePill({ loan }) {
  if (loan.status === 'returned') {
    if (loan.outcome === 'damaged') return <span className="status-pill status-warning">Damaged</span>;
    if (loan.outcome === 'missed') return <span className="status-pill status-danger">Missed</span>;
    if (loan.returnedLate) return <span className="status-pill status-danger">Returned {loan.daysLate}d late</span>;
    return <span className="status-pill status-active">Returned</span>;
  }
  if (loan.status === 'overdue') return <span className="status-pill status-danger">Overdue {loan.daysOverdue}d</span>;
  const label = loan.status === 'extended' ? 'Extended' : 'Issued';
  if (loan.daysToDue === 0) return <span className="status-pill status-warning">{label} · Due today</span>;
  if (loan.daysToDue != null && loan.daysToDue <= 3) return <span className="status-pill status-warning">{label} · Due in {loan.daysToDue}d</span>;
  return <span className="status-pill status-info">{label}</span>;
}

const COPY_TONE = { success: 'active', info: 'info', warning: 'warning', danger: 'danger', muted: 'muted' };

export function CopyStatusPill({ status }) {
  const meta = COPY_STATUS[status] || { label: status, tone: 'muted' };
  return <span className={`status-pill status-${COPY_TONE[meta.tone]}`}>{meta.label}</span>;
}

export function ActivePill({ active }) {
  return <span className={`status-pill status-${active ? 'active' : 'inactive'}`}>{active ? 'Active' : 'Inactive'}</span>;
}

export function StatCard({ icon, tone, value, label }) {
  return (
    <div className="stat-card">
      <div className={`stat-icon ${tone}`}><Icon className={`ti ${icon}`} /></div>
      <div className="stat-info"><h3>{value}</h3><p>{label}</p></div>
    </div>
  );
}

export function EmptyState({ icon = 'ti-book', title, children, role }) {
  return (
    <div className="empty-state" role={role}>
      <Icon className={`ti ${icon}`} />
      <h4>{title}</h4>
      {children}
    </div>
  );
}

// Row actions menu state for one table: at most one menu open, closed by a
// click anywhere outside the table.
export function useKebab() {
  const [openId, setOpenId] = useState(null);
  const ref = useRef(null);
  useEffect(() => {
    const close = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpenId(null); };
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, []);
  return { ref, openId, toggle: (id) => setOpenId((cur) => (cur === id ? null : id)), close: () => setOpenId(null) };
}

// The standard kebab cell. `items`: [{ icon, label, onClick, tone? }], falsy entries skipped.
export function KebabCell({ kebab, id, label, items }) {
  const shown = items.filter(Boolean);
  const open = kebab.openId === id;
  return (
    <td className={`actions-column ${open ? 'cell-active-menu' : ''}`}>
      {shown.length > 0 && (
        <div className="kebab-menu-container">
          <button type="button" className="kebab-button" aria-label={`Actions for ${label}`} aria-haspopup="menu" aria-expanded={open} onClick={(e) => { e.stopPropagation(); kebab.toggle(id); }}>
            <Icon className="ti ti-more-alt" />
          </button>
          <div className={`kebab-dropdown ${open ? 'active' : ''}`} role="menu">
            {shown.map((item) => (
              <button key={item.label} type="button" role="menuitem" className={`kebab-dropdown-item ${item.tone ? `${item.tone}-action` : ''}`} onClick={() => { kebab.close(); item.onClick(); }}>
                <Icon className={`ti ${item.icon}`} /> {item.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </td>
  );
}

// Client-side sorting for a table that holds all its rows. `columns` maps a
// sort key to the value it sorts by.
export function useSort(rows, columns, initial = null) {
  const [sort, setSort] = useState(initial); // { key, dir: 'ASC' | 'DESC' } | null
  const sorted = useMemo(() => {
    if (!sort || !columns[sort.key]) return rows;
    const value = columns[sort.key];
    const flip = sort.dir === 'ASC' ? 1 : -1;
    return [...rows].sort((a, b) => {
      const x = value(a); const y = value(b);
      if (typeof x === 'number' && typeof y === 'number') return (x - y) * flip;
      return String(x ?? '').localeCompare(String(y ?? ''), undefined, { numeric: true, sensitivity: 'base' }) * flip;
    });
  }, [rows, sort]); // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = (key) => setSort((cur) => (cur?.key === key ? { key, dir: cur.dir === 'ASC' ? 'DESC' : 'ASC' } : { key, dir: 'ASC' }));
  return { sorted, sort, toggle };
}

// A table head cell; sortable when `sorter` (from useSort) and `sortKey` are given.
export function Th({ children, sorter, sortKey, className = '' }) {
  if (!sorter || !sortKey) return <th className={className}>{children}</th>;
  const active = sorter.sort?.key === sortKey;
  const icon = !active ? 'ti-arrows-vertical' : sorter.sort.dir === 'ASC' ? 'ti-arrow-up' : 'ti-arrow-down';
  return (
    <th className={`sortable ${active ? 'active' : ''} ${className}`} onClick={() => sorter.toggle(sortKey)} aria-sort={active ? (sorter.sort.dir === 'ASC' ? 'ascending' : 'descending') : 'none'}>
      {children} <Icon className={`sort-icon ti ${icon}`} />
    </th>
  );
}

// `drawer` ('', 'drawer-wide' or 'drawer-xl') renders the shell as a right-side sheet.
export function Modal({ open, onClose, title, icon = 'ti-book', size = '', drawer, children, footer, busy }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape' && !busy) onClose?.(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose, busy]);
  return (
    <div className={`legacy-modal-backdrop ${drawer !== undefined ? `is-drawer ${drawer} ` : ''}${open ? 'active' : ''}`} onClick={() => !busy && onClose?.()}>
      <div className={`legacy-modal-dialog ${size}`} role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="legacy-modal-header">
          <h3><Icon className={`ti ${icon}`} /> {title}</h3>
          <button type="button" className="legacy-modal-close" onClick={() => !busy && onClose?.()} aria-label="Close">
            <Icon className="ti ti-close" />
          </button>
        </div>
        <div className="legacy-modal-body">{open ? children : null}</div>
        {footer ? <div className="legacy-modal-footer">{footer}</div> : null}
      </div>
    </div>
  );
}

export function Field({ label, required, hint, error, children, full }) {
  return (
    <label className={`field-cell${full ? ' full-span' : ''}`}>
      <div className="float-field float-always">
        {children}
        <span className="float-label">{label}{required && <span className="req"> *</span>}</span>
      </div>
      {error ? <span className="field-error">{error}</span> : hint ? <span className="field-hint">{hint}</span> : null}
    </label>
  );
}

const PAGE_SIZES = [20, 50, 100];

export function Pagination({ page, totalPages, total, size, count, noun = 'records', onPage, onSize }) {
  if (!total) return null;
  return (
    <div className="pagination-container">
      <div className="pagination-info">
        <span>Showing {(page - 1) * size + 1} to {Math.min((page - 1) * size + count, total)} of {total} {noun}</span>
        <Select className="page-size-select" value={size} onChange={(e) => onSize(Number(e.target.value))} aria-label="Rows per page">
          {PAGE_SIZES.map((n) => <option key={n} value={n}>Show {n}</option>)}
        </Select>
      </div>
      {totalPages > 1 && (
        <div className="pagination-controls">
          <button type="button" className="pagination-btn" disabled={page <= 1} onClick={() => onPage(page - 1)}><Icon className="ti ti-angle-left" /> Previous</button>
          <span className="lib-page-of">Page {page} of {totalPages}</span>
          <button type="button" className="pagination-btn" disabled={page >= totalPages} onClick={() => onPage(page + 1)}>Next <Icon className="ti ti-angle-right" /></button>
        </div>
      )}
    </div>
  );
}

// Student picker. With `libraryId` only that library's students can be
// chosen; the rest are listed with the reason they cannot borrow there.
// `anyStudent` lets every match be picked (looking up a history).
export function StudentTypeahead({ value, onChange, libraryId, library, anyStudent, autoFocus }) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const debounced = useDebouncedValue(query, 300);
  const ref = useRef(null);

  useEffect(() => {
    function handler(e) { if (ref.current && !ref.current.contains(e.target)) setOpen(false); }
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    setLoading(true);
    lookupStudents(debounced, { libraryId, size: 10 })
      .then((list) => { if (!cancelled) setRows(Array.isArray(list) ? list : []); })
      .catch((err) => { if (!cancelled) { setRows([]); showToast('error', 'Could not search students', apiError(err, 'Please try again.').message); } })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [debounced, open, libraryId]);

  if (value) {
    return (
      <div className="lib-student-chip">
        <span className="lib-ta-avatar">{initials(value.name)}</span>
        <div>
          <div style={{ fontWeight: 700, fontSize: 13 }}>{value.name}</div>
          <div className="lib-sub">
            {[formatPhone(value), value.batchName].filter(Boolean).join(' · ')}
            {library ? ` · holding ${value.holding} of ${library.maxBooks}` : ''}
            {value.overdue > 0 ? ` · ${value.overdue} overdue` : ''}
          </div>
        </div>
        <button type="button" className="lib-chip-x" onClick={() => onChange(null)} aria-label="Change student"><Icon className="ti ti-close" /></button>
      </div>
    );
  }

  return (
    <div className="lib-typeahead" ref={ref}>
      <div className="float-field float-always">
        <input
          className="float-control"
          placeholder="Name or mobile…"
          value={query}
          autoFocus={autoFocus}
          onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
          onFocus={() => setOpen(true)}
        />
        <span className="float-label">Student <span className="req">*</span></span>
      </div>
      {open && (
        <div className="lib-typeahead-menu">
          {loading && rows.length === 0 ? (
            <div className="lib-typeahead-empty">Searching…</div>
          ) : rows.length === 0 ? (
            <div className="lib-typeahead-empty">
              {library ? `No students of ${library.name} match. Only students in a batch assigned to this library can borrow from it.` : 'No students match.'}
            </div>
          ) : rows.map((st) => {
            const pickable = anyStudent || st.eligible;
            return (
              <button
                key={st.id}
                type="button"
                className="lib-typeahead-item"
                disabled={!pickable}
                title={pickable ? '' : st.reason || 'Cannot borrow from this library'}
                onMouseDown={(e) => { e.preventDefault(); if (pickable) { onChange(st); setOpen(false); setQuery(''); } }}
              >
                <span className="lib-ta-avatar">{initials(st.name)}</span>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <div>{st.name}</div>
                  <div className="lib-ta-meta">
                    {[formatPhone(st), st.batchName || 'No batch'].filter(Boolean).join(' · ')}
                    {!st.eligible && st.reason ? ` · ${st.reason}` : ''}
                  </div>
                </span>
                {st.eligible
                  ? <span className="lib-pill success">{st.holding > 0 ? `Holding ${st.holding}` : 'Can borrow'}</span>
                  : <span className="lib-pill muted">Not allowed</span>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
