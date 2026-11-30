import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiErrorMessage } from '../lib/api';
import { blockLogin, listLoginAttempts, unblockLogin } from '../lib/loginAttemptsApi';
import useDebouncedValue from '../hooks/useDebouncedValue';
import { usePermission } from '../lib/userStore';
import { PERMS } from '../lib/permissions';
import Avatar from '../components/Avatar';
import { confirmDialog } from '../components/DialogHost';
import FilterDropdown from '../components/FilterDropdown';
import Icon from '../components/Icon';
import Select from '../components/Select';
import ToastRegion from '../components/ToastRegion';
import './LoginAttemptsPage.css';

const MAX_PAGE_BUTTONS = 5;

const TYPE_OPTIONS = [
  { value: '', label: 'Students & Parents' },
  { value: 'student', label: 'Students' },
  { value: 'parent', label: 'Parents' },
];

const STATUS = {
  blocked: { label: 'Blocked', tone: 'bad', icon: 'ti-lock' },
  pending: { label: 'Passcode sent', tone: 'warn', icon: 'ti-time' },
  expired: { label: 'Not completed', tone: 'muted', icon: 'ti-na' },
  signedIn: { label: 'Signed in', tone: 'good', icon: 'ti-check' },
  reset: { label: 'Unblocked by staff', tone: 'muted', icon: 'ti-unlock' },
};

function pageNumbers(current, total) {
  const end = Math.min(total, Math.max(1, current - Math.floor(MAX_PAGE_BUTTONS / 2)) + MAX_PAGE_BUTTONS - 1);
  const start = Math.max(1, end - MAX_PAGE_BUTTONS + 1);
  return Array.from({ length: end - start + 1 }, (_, index) => start + index);
}

function formatTime(seconds) {
  if (!seconds) return '—';
  return new Date(seconds * 1000).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function timeAgo(seconds, now) {
  if (!seconds) return '';
  const minutes = Math.floor((now - seconds * 1000) / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 60 * 24) return `${Math.floor(minutes / 60)} hr ago`;
  const days = Math.floor(minutes / (60 * 24));
  return days < 31 ? `${days} day${days === 1 ? '' : 's'} ago` : '';
}

// Why a row is blocked, and for how long.
function blockedNote(row, now) {
  if (row.blockedBy === 'staff') return 'Blocked by staff until unblocked';
  if (row.blockedBy === 'attempts') {
    const minutes = Math.max(1, Math.ceil((row.unlocksAt * 1000 - now) / 60000));
    return `Too many attempts · unlocks in ${minutes} min`;
  }
  return '';
}

const rowKey = (row) => `${row.type}:${row.id}`;

function UserCell({ row, canOpenStudent }) {
  const { account } = row;
  if (!account) {
    return (
      <div className="student-name-cell">
        <div className="student-avatar la-avatar la-avatar-unknown"><Icon className="ti ti-user" /></div>
        <div>
          <div className="student-name">Not registered</div>
          <div className="student-id">No {row.type} account has this number</div>
        </div>
      </div>
    );
  }

  const studentLink = (id, name) => (canOpenStudent
    ? <Link className="name-link" to={`/student-360?id=${encodeURIComponent(id)}`}>{name}</Link>
    : name);

  return (
    <div className="student-name-cell">
      <Avatar src={account.photo} name={account.name} className="student-avatar la-avatar" />
      <div>
        <div className="student-name">
          {row.type === 'student' ? studentLink(account.id, account.name) : account.name}
          {account.status !== 'active' && <span className="la-tag la-tone-bad">Account {account.status}</span>}
        </div>
        {row.type === 'parent' && (
          <div className="la-children">
            {row.students.length === 0 ? 'No student linked' : (
              <>
                {account.relation || 'Parent'} of{' '}
                {row.students.map((student, index) => (
                  <React.Fragment key={student.id}>
                    {index > 0 && ', '}
                    {studentLink(student.id, student.name)}
                  </React.Fragment>
                ))}
              </>
            )}
          </div>
        )}
        <div className="student-id">ID: {account.id}</div>
      </div>
    </div>
  );
}

export default function LoginAttemptsPage() {
  const { can } = usePermission();
  const canEdit = can(PERMS.LOGIN_ATTEMPTS_EDIT);
  const canOpenStudent = can(PERMS.STUDENT_DETAIL_VIEW);

  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [counts, setCounts] = useState({ all: 0, blocked: 0 });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [loadedAt, setLoadedAt] = useState(() => Date.now());

  const [search, setSearch] = useState('');
  const searchKey = useDebouncedValue(search).trim();
  const [type, setType] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(20);
  const [busyKey, setBusyKey] = useState(null);

  const [toasts, setToasts] = useState([]);
  const toastIdRef = useRef(0);
  const showToast = useCallback((toastType, title, message) => {
    const id = toastIdRef.current + 1;
    toastIdRef.current = id;
    setToasts((current) => [...current, { id, type: toastType, title, message }]);
    window.setTimeout(() => setToasts((current) => current.filter((toast) => toast.id !== id)), 4500);
  }, []);

  const requestRef = useRef(0);
  const load = useCallback(async ({ quiet = false } = {}) => {
    const request = requestRef.current + 1;
    requestRef.current = request;
    if (!quiet) setLoading(true);
    setLoadError(null);
    try {
      const result = await listLoginAttempts({ type, status, q: searchKey, page, perPage: size });
      if (requestRef.current !== request) return;
      if (result.rows.length === 0 && page > 1) {
        setPage(page - 1);
        return;
      }
      setRows(result.rows);
      setTotal(result.total);
      setTotalPages(result.lastPage);
      setCounts(result.counts);
      setLoadedAt(Date.now());
    } catch (error) {
      if (requestRef.current !== request) return;
      setLoadError(apiErrorMessage(error, 'The login attempts could not be loaded.'));
    } finally {
      if (requestRef.current === request) setLoading(false);
    }
  }, [type, status, searchKey, page, size]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { setPage(1); }, [searchKey]);

  const who = (row) => row.account?.name || `${row.countryCode} ${row.mobile}`;

  async function block(row) {
    const ok = await confirmDialog({
      title: 'Block Login',
      message: `Block ${who(row)} (${row.countryCode} ${row.mobile}) from the ${row.type} app? They are signed out everywhere and cannot sign in again, by passcode or M-PIN, until someone unblocks the number here.`,
      confirmLabel: 'Block',
      danger: true,
    });
    if (!ok) return;
    setBusyKey(rowKey(row));
    try {
      await blockLogin(row.type, row.id);
      showToast('success', 'Login Blocked', `${who(row)} is signed out and cannot sign in.`);
      await load({ quiet: true });
    } catch (error) {
      showToast('error', 'Could Not Block', apiErrorMessage(error, 'The login could not be blocked.'));
    } finally {
      setBusyKey(null);
    }
  }

  async function unblock(row) {
    setBusyKey(rowKey(row));
    try {
      await unblockLogin(row.type, row.id);
      showToast('success', 'Login Unblocked', `${who(row)} can sign in again.`);
      await load({ quiet: true });
    } catch (error) {
      showToast('error', 'Could Not Unblock', apiErrorMessage(error, 'The login could not be unblocked.'));
    } finally {
      setBusyKey(null);
    }
  }

  const statusOptions = [
    { value: '', label: `All (${counts.all})` },
    { value: 'blocked', label: `Blocked (${counts.blocked})` },
  ];
  const columnCount = canEdit ? 7 : 6;
  const showingStart = total === 0 ? 0 : (page - 1) * size + 1;
  const showingEnd = Math.min(page * size, total);

  return (
    <section className="candidate-profile-page data-table-page login-attempts-page">
      <ToastRegion toasts={toasts} onDismiss={(id) => setToasts((current) => current.filter((toast) => toast.id !== id))} />

      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="ti ti-lock" /></span>
          <div>
            <h2>Login Attempts</h2>
            <p>The latest passcode login of each mobile number on the student and parent apps. A number is blocked for a few minutes after too many passcode requests, or until unblocked when staff block it.</p>
          </div>
        </div>
      </div>

      <div className="filter-bar">
        <div className="search-wrapper">
          <Icon className={`ti ${search ? 'ti-close' : 'ti-search'}`} onClick={() => setSearch('')} />
          <input
            type="text"
            className="search-input"
            placeholder="Search by mobile number or name..."
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
        <FilterDropdown
          label="Students & Parents"
          value={type}
          options={TYPE_OPTIONS}
          ariaLabel="Filter by app"
          onChange={(value) => { setType(value); setPage(1); }}
        />
        <FilterDropdown
          label={statusOptions[0].label}
          value={status}
          options={statusOptions}
          ariaLabel="Filter by status"
          onChange={(value) => { setStatus(value); setPage(1); }}
        />
      </div>

      <div className="students-table-container">
        <table className="students-table">
          <thead>
            <tr>
              <th>User</th>
              <th>App</th>
              <th>Mobile</th>
              <th>Status</th>
              <th>Attempts</th>
              <th>Last Attempt</th>
              {canEdit && <th aria-label="Actions" />}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              [...Array(8)].map((_, index) => (
                <tr key={index}>
                  <td>
                    <div className="student-name-cell">
                      <div className="student-avatar-placeholder skeleton-circle" />
                      <div>
                        <div className="skeleton-line skeleton-medium" />
                        <div className="skeleton-line skeleton-short" />
                      </div>
                    </div>
                  </td>
                  {[...Array(columnCount - 1)].map((__, cell) => <td key={cell}><div className="skeleton-line skeleton-short" /></td>)}
                </tr>
              ))
            ) : loadError ? (
              <tr>
                <td colSpan={columnCount}>
                  <div className="empty-state" role="alert">
                    <Icon className="ti ti-alert" />
                    <h3>Could not load login attempts</h3>
                    <p>{loadError}</p>
                    <button type="button" className="legacy-btn legacy-btn-default" onClick={() => load()}>Try Again</button>
                  </div>
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={columnCount}>
                  <div className="empty-state">
                    <Icon className="ti ti-lock" />
                    <h3>No login attempts found</h3>
                    <p>{searchKey || type || status ? 'Nothing matches the search and filters.' : 'Nobody has requested a login passcode yet.'}</p>
                  </div>
                </td>
              </tr>
            ) : (
              rows.map((row) => {
                const meta = STATUS[row.status] || STATUS.expired;
                const key = rowKey(row);
                const blocked = row.status === 'blocked';
                return (
                  <tr key={key} className={blocked ? 'la-row-blocked' : ''}>
                    <td><UserCell row={row} canOpenStudent={canOpenStudent} /></td>
                    <td><span className={`la-tag la-type-${row.type}`}>{row.type === 'parent' ? 'Parent' : 'Student'}</span></td>
                    <td>
                      <div className="contact-info"><Icon className="ti ti-mobile" /> {row.countryCode} {row.mobile}</div>
                      {row.source && <div className="la-sub">IP {row.source}</div>}
                    </td>
                    <td>
                      <span className={`la-tag la-tone-${meta.tone}`}><Icon className={`ti ${meta.icon}`} /> {meta.label}</span>
                      {blocked && <div className="la-sub">{blockedNote(row, loadedAt)}</div>}
                    </td>
                    <td>
                      <div className="la-attempts">{row.sends} of {row.maxSends} passcodes</div>
                      {row.wrongGuesses > 0 && <div className="la-sub">{row.wrongGuesses} wrong guess{row.wrongGuesses === 1 ? '' : 'es'}</div>}
                    </td>
                    <td>
                      <div className="enrollment-date">{formatTime(row.lastSentAt)}</div>
                      <div className="la-sub">{timeAgo(row.lastSentAt, loadedAt)}</div>
                    </td>
                    {canEdit && (
                      <td className="la-actions">
                        {blocked ? (
                          <button type="button" className="legacy-btn legacy-btn-primary legacy-btn-small" onClick={() => unblock(row)} disabled={busyKey !== null}>
                            <Icon className="ti ti-unlock" /> {busyKey === key ? 'Unblocking…' : 'Unblock'}
                          </button>
                        ) : (
                          <button type="button" className="legacy-btn legacy-btn-default legacy-btn-small la-block-btn" onClick={() => block(row)} disabled={busyKey !== null}>
                            <Icon className="ti ti-lock" /> {busyKey === key ? 'Blocking…' : 'Block'}
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>

        {!loading && !loadError && rows.length > 0 ? (
          <div className="pagination-container">
            <div className="pagination-info">
              <span>Showing {showingStart} to {showingEnd} of {total} numbers</span>
              <Select
                className="page-size-select"
                aria-label="Rows per page"
                value={size}
                onChange={(event) => { setSize(Number(event.target.value)); setPage(1); }}
              >
                {[10, 20, 50, 100].map((option) => <option key={option} value={option}>{`Show ${option}`}</option>)}
              </Select>
            </div>
            <div className="pagination-controls">
              <button type="button" className="pagination-btn" disabled={page === 1} onClick={() => setPage(page - 1)}>
                <Icon className="ti ti-angle-left" /> Previous
              </button>
              {pageNumbers(page, totalPages).map((number) => (
                <button key={number} type="button" className={`pagination-btn ${number === page ? 'active' : ''}`} onClick={() => setPage(number)}>
                  {number}
                </button>
              ))}
              <button type="button" className="pagination-btn" disabled={page === totalPages} onClick={() => setPage(page + 1)}>
                Next <Icon className="ti ti-angle-right" />
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}
