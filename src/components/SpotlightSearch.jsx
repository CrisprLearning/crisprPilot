import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useGuardedNavigate } from '../lib/leaveGuard';
import { useUser } from '../lib/userStore';
import { canSearchStaff, getSearchablePages, searchPages, searchPeople } from '../lib/spotlightSearch';
import useDebouncedValue from '../hooks/useDebouncedValue';
import Avatar from './Avatar';
import Icon from './Icon';

const KIND_ORDER = ['page', 'student', 'staff', 'mentor', 'teacher'];
const KIND_HEADINGS = {
  page: 'Pages',
  student: 'Students',
  staff: 'Staff',
  mentor: 'Mentors',
  teacher: 'Teachers',
};

/** The search palette. It has no button of its own: the sidebar's Search,
 *  the phone top bar and ⌘K / Ctrl+K open it. */
export default function SpotlightSearch() {
  // Asks first when the page on screen has unsaved work.
  const navigate = useGuardedNavigate();
  const { user } = useUser() || {};

  // ── Palette state ────────────────────────────────────────────────────
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const debouncedQuery = useDebouncedValue(query, 250);
  const [people, setPeople] = useState([]);
  const [loading, setLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef(null);
  const listRef = useRef(null);

  const pages = useMemo(() => getSearchablePages(user), [user]);
  const allowedPaths = useMemo(() => new Set(pages.map((p) => p.path)), [pages]);
  const includeStaff = useMemo(() => canSearchStaff(user), [user]);
  const pageResults = useMemo(() => searchPages(pages, query), [pages, query]);

  const close = useCallback(() => {
    setOpen(false);
    setQuery('');
    setPeople([]);
    setActiveIndex(0);
  }, []);

  // Global shortcut: Cmd/Ctrl+K toggles the palette.
  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    // The sidebar's Search button opens the palette via this event.
    const onOpen = () => setOpen(true);
    window.addEventListener('keydown', onKey);
    window.addEventListener('spotlight:open', onOpen);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('spotlight:open', onOpen);
    };
  }, []);

  useEffect(() => {
    if (open) {
      requestAnimationFrame(() => inputRef.current?.focus());
    } else {
      setQuery('');
      setPeople([]);
    }
  }, [open]);

  // People search (debounced, abortable).
  useEffect(() => {
    if (!open) return undefined;
    const q = debouncedQuery.trim();
    if (q.length < 2) { setPeople([]); setLoading(false); return undefined; }
    const controller = new AbortController();
    setLoading(true);
    searchPeople(q, { signal: controller.signal, allowedPaths, includeStaff })
      .then((rows) => { if (!controller.signal.aborted) setPeople(rows); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [debouncedQuery, open, allowedPaths, includeStaff]);

  // Flatten results into groups (for rendering) and a list (for keyboard nav).
  const groups = useMemo(() => {
    const byKind = new Map();
    [...pageResults, ...people].forEach((r) => {
      if (!byKind.has(r.kind)) byKind.set(r.kind, []);
      byKind.get(r.kind).push(r);
    });
    return KIND_ORDER.filter((k) => byKind.has(k)).map((k) => ({ kind: k, heading: KIND_HEADINGS[k], items: byKind.get(k) }));
  }, [pageResults, people]);
  const flat = useMemo(() => groups.flatMap((g) => g.items), [groups]);

  useEffect(() => { setActiveIndex(0); }, [query, people]);

  useEffect(() => {
    const el = listRef.current?.querySelector('[data-active="true"]');
    el?.scrollIntoView?.({ block: 'nearest' });
  }, [activeIndex]);

  const select = (item) => {
    if (!item) return;
    close();
    navigate(item.to);
  };

  const onInputKeyDown = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActiveIndex((i) => Math.min(i + 1, flat.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActiveIndex((i) => Math.max(i - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); select(flat[activeIndex]); }
    else if (e.key === 'Escape') { e.preventDefault(); close(); }
  };

  const trimmed = query.trim();
  const showEmpty = trimmed.length > 0 && !loading && flat.length === 0;
  let flatIdx = -1;

  return (
    <>
      {open && (
        <div className="spotlight-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
          <div className="spotlight-panel" role="dialog" aria-modal="true" aria-label="Spotlight Search">
            <div className="spotlight-input-row">
              <Icon className="fa fa-search spotlight-input-icon" />
              <input
                ref={inputRef}
                className="spotlight-input"
                type="text"
                placeholder="Search pages, students, staff, mentors, teachers…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={onInputKeyDown}
                autoComplete="off"
                spellCheck={false}
                autoFocus
              />
              {loading ? (
                <span className="spotlight-spinner" aria-label="Searching" />
              ) : (
                <kbd className="spotlight-kbd">esc</kbd>
              )}
            </div>

            {(flat.length > 0 || showEmpty || !trimmed) && (
              <div className="spotlight-results" ref={listRef}>
                {!trimmed && (
                  <div className="spotlight-hint">
                    Type a page name, or a person's name / mobile number.
                  </div>
                )}
                {showEmpty && (
                  <div className="spotlight-hint">No results for “{trimmed}”</div>
                )}
                {groups.map((g) => (
                  <div className="spotlight-group" key={g.kind}>
                    <div className="spotlight-group-heading">{g.heading}</div>
                    {g.items.map((item) => {
                      flatIdx += 1;
                      const idx = flatIdx;
                      const active = idx === activeIndex;
                      return (
                        <button
                          type="button"
                          key={item.id}
                          className={`spotlight-item${active ? ' active' : ''}`}
                          data-active={active ? 'true' : 'false'}
                          onMouseEnter={() => setActiveIndex(idx)}
                          onClick={() => select(item)}
                        >
                          {item.kind === 'page' ? (
                            <span className="spotlight-item-icon">
                              <Icon className={`${item.icon.startsWith('ti') ? '' : 'fa '}${item.icon}`} />
                            </span>
                          ) : (
                            <span className="spotlight-item-avatar">
                              <Avatar name={item.title} src={item.avatar} className="spotlight-avatar-img" placeholderClassName="spotlight-avatar-ph" />
                            </span>
                          )}
                          <span className="spotlight-item-body">
                            <span className="spotlight-item-title">{item.title}</span>
                            {item.subtitle && <span className="spotlight-item-sub">{item.subtitle}</span>}
                          </span>
                          <span className="spotlight-item-kind">{item.kind === 'page' ? 'Page' : item.kindLabel}</span>
                        </button>
                      );
                    })}
                  </div>
                ))}
              </div>
            )}

            <div className="spotlight-footer">
              <span><kbd>↑</kbd><kbd>↓</kbd> navigate</span>
              <span><kbd>↵</kbd> open</span>
              <span><kbd>⌘K</kbd> toggle</span>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
