import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { HatGlasses } from 'lucide-react';
import { apiErrorMessage } from '../lib/api';
import { blockLogin, disableInterceptor, listLoginAttempts, unblockLogin } from '../lib/loginAttemptsApi';
import useDebouncedValue from '../hooks/useDebouncedValue';
import { usePermission } from '../lib/userStore';
import { PERMS } from '../lib/permissions';
import Avatar from '../components/Avatar';
import { confirmDialog } from '../components/DialogHost';
import FilterDropdown from '../components/FilterDropdown';
import Icon from '../components/Icon';
import Select from '../components/Select';
import { formatPhone } from '../lib/phone';
import { formatInstitute } from '../lib/instituteTime';
import LoginInterceptorDialog from './LoginInterceptorDialog';
import './LoginAttemptsPage.css';
import { useToast } from '../lib/toast';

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
  none: { label: 'No passcode yet', tone: 'muted', icon: 'ti-minus' },
};

// A used or switched-off interceptor stays on the row for a day.
const INTERCEPT_RECENT_MS = 24 * 60 * 60 * 1000;

function minutesLeft(seconds, now) {
  return Math.max(1, Math.ceil((seconds * 1000 - now) / 60000));
}

function pageNumbers(current, total) {
  const end = Math.min(total, Math.max(1, current - Math.floor(MAX_PAGE_BUTTONS / 2)) + MAX_PAGE_BUTTONS - 1);
  const start = Math.max(1, end - MAX_PAGE_BUTTONS + 1);
  return Array.from({ length: end - start + 1 }, (_, index) => start + index);
}

function formatTime(seconds) {
  if (!seconds) return '—';
  return formatInstitute(seconds);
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

const rowKey = (row) => `${row.type}:${row.account?.id ?? '-'}:${row.id ?? '-'}`;

// The blinking intruder mark of a row whose account has Interceptor Mode on.
function IntruderMark({ title }) {
  return (
    <span className="la-intruder" title={title} role="img" aria-label={title}>
      <HatGlasses size={16} aria-hidden="true" />
    </span>
  );
}

// What Interceptor Mode is doing, or recently did, on a row's account.
function InterceptorNote({ interceptor, now }) {
  if (!interceptor) return null;
  const by = interceptor.enabledBy?.name || 'Staff';
  if (interceptor.state === 'armed') {
    return (
      <div className="la-intercept-note la-intercept-armed">
        <div className="la-intercept-line">
          <IntruderMark title="Interceptor Mode is on" />
          <span><strong>Interceptor on</strong> · next passcode <span className="la-code">{interceptor.code}</span>, not sent</span>
        </div>
        <div className="la-sub">Off after one passcode, or in {minutesLeft(interceptor.expiresAt, now)} min · by {by}</div>
        {interceptor.reason && <div className="la-sub la-intercept-reason">“{interceptor.reason}”</div>}
      </div>
    );
  }
  const endedAt = interceptor.usedAt || interceptor.cancelledAt || interceptor.expiresAt;
  if (!endedAt || now - endedAt * 1000 > INTERCEPT_RECENT_MS) return null;
  if (interceptor.state === 'used') {
    return (
      <div className="la-intercept-note la-intercept-used" title={`Turned on by ${by}${interceptor.reason ? `: ${interceptor.reason}` : ''}`}>
        <div className="la-intercept-line">
          <HatGlasses size={14} aria-hidden="true" /> <span>Passcode intercepted {timeAgo(interceptor.usedAt, now)}</span>
        </div>
        <div className="la-sub">
          {interceptor.signedInAt ? 'Used to sign in' : 'Not used to sign in'}
          {interceptor.usedSource ? ` · from ${interceptor.usedSource}` : ''} · by {by}
        </div>
      </div>
    );
  }
  return (
    <div className="la-intercept-note la-intercept-ended">
      <div className="la-sub">
        <HatGlasses size={12} aria-hidden="true" /> Interceptor {interceptor.state === 'cancelled' ? `turned off by ${interceptor.cancelledBy?.name || 'staff'}` : 'ran out unused'} {timeAgo(endedAt, now)}
      </div>
    </div>
  );
}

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
  const showToast = useToast();
  const { can, isSuperAdmin } = usePermission();
  const canEdit = can(PERMS.LOGIN_ATTEMPTS_EDIT);
  const canIntercept = isSuperAdmin;
  const hasActions = canEdit || canIntercept;
  const [interceptRow, setInterceptRow] = useState(null);
  const canOpenStudent = can(PERMS.STUDENT_DETAIL_VIEW);

  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [counts, setCounts] = useState({ all: 0, blocked: 0, intercepting: 0 });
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

  // While any account has Interceptor Mode on, refresh quietly: it switches
  // off by itself once a passcode is requested or its time runs out.
  useEffect(() => {
    if (!counts.intercepting) return undefined;
    const timer = window.setInterval(() => load({ quiet: true }), 15000);
    return () => window.clearInterval(timer);
  }, [counts.intercepting, load]);

  const who = (row) => row.account?.name || formatPhone(row);

  async function block(row) {
    const ok = await confirmDialog({
      title: 'Block Login',
      message: `Block ${who(row)} (${formatPhone(row)}) from the ${row.type} app? They are signed out everywhere and cannot sign in again, by passcode or M-PIN, until someone unblocks the number here.`,
      confirmLabel: 'Block',
      danger: true,
    });
    if (!ok) return;
    setBusyKey(rowKey(row));
    try {
      await blockLogin(row);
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

  async function stopIntercepting(row) {
    const ok = await confirmDialog({
      title: 'Turn Off Interceptor Mode',
      message: `Turn off Interceptor Mode for ${who(row)}? Their next passcode is sent to them as usual.`,
      confirmLabel: 'Turn Off',
    });
    if (!ok) return;
    setBusyKey(rowKey(row));
    try {
      await disableInterceptor(row.type, row.account.id);
      showToast('success', 'Interceptor Mode Off', `Passcodes for ${who(row)} are sent to them again.`);
      await load({ quiet: true });
    } catch (error) {
      showToast('error', 'Could Not Turn Off', apiErrorMessage(error, 'Interceptor Mode could not be turned off.'));
      await load({ quiet: true });
    } finally {
      setBusyKey(null);
    }
  }

  function intercepted(updated) {
    const row = interceptRow;
    setInterceptRow(null);
    const minutes = updated?.interceptor?.expiresAt ? minutesLeft(updated.interceptor.expiresAt, Date.now()) : 30;
    showToast(
      'info',
      'Interceptor Mode On',
      `Request a passcode for ${formatPhone(row)} in the ${row.type} app and enter ${updated?.interceptor?.code || '0000'}. It switches off after that passcode, or in ${minutes} min if unused.`,
      12000,
    );
    load({ quiet: true });
  }

  const statusOptions = [
    { value: '', label: `All (${counts.all})` },
    { value: 'blocked', label: `Blocked (${counts.blocked})` },
    { value: 'intercepting', label: `Interceptor on (${counts.intercepting})` },
  ];
  const columnCount = hasActions ? 7 : 6;
  const showingStart = total === 0 ? 0 : (page - 1) * size + 1;
  const showingEnd = Math.min(page * size, total);

  return (
    <section className="candidate-profile-page data-table-page login-attempts-page">

      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="ti ti-lock" /></span>
          <div>
            <h2>Login Attempts</h2>
            <p>Every student and parent account, with the latest passcode login of its mobile number on the student and parent apps. A number is blocked for a few minutes after too many passcode requests, or until unblocked when staff block it.</p>
          </div>
        </div>
      </div>

      {counts.intercepting > 0 && (
        <div className="la-intercept-banner" role="status">
          <IntruderMark title="Interceptor Mode is on" />
          <span className="la-intercept-banner-text">
            <strong>Interceptor Mode is on for {counts.intercepting} account{counts.intercepting === 1 ? '' : 's'}.</strong>{' '}
            Their next passcode is 0000 and is not sent to them.
          </span>
          {status !== 'intercepting' && (
            <button type="button" className="legacy-btn legacy-btn-default legacy-btn-small" onClick={() => { setStatus('intercepting'); setPage(1); }}>
              Show
            </button>
          )}
        </div>
      )}

      <div className="filter-bar">
        <div className="search-wrapper">
          <Icon className={`ti ${search ? 'ti-close' : 'ti-search'}`} onClick={() => setSearch('')} />
          <input aria-label="Search by mobile number or name"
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
              {hasActions && <th aria-label="Actions" />}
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
                    <p>{searchKey || type || status ? 'Nothing matches the search and filters.' : 'There are no student or parent accounts yet.'}</p>
                  </div>
                </td>
              </tr>
            ) : (
              rows.map((row) => {
                const meta = STATUS[row.status] || STATUS.expired;
                const key = rowKey(row);
                const blocked = row.status === 'blocked';
                const armed = row.interceptor?.state === 'armed';
                const busy = busyKey === key;
                return (
                  <tr key={key} className={armed ? 'la-row-intercepting' : blocked ? 'la-row-blocked' : ''}>
                    <td><UserCell row={row} canOpenStudent={canOpenStudent} /></td>
                    <td><span className={`la-tag la-type-${row.type}`}>{row.type === 'parent' ? 'Parent' : 'Student'}</span></td>
                    <td>
                      <div className="contact-info"><Icon className="ti ti-mobile" /> {formatPhone(row, 'mobile', '—')}</div>
                      {row.source && <div className="la-sub">IP {row.source}</div>}
                    </td>
                    <td>
                      <span className={`la-tag la-tone-${meta.tone}`}><Icon className={`ti ${meta.icon}`} /> {meta.label}</span>
                      {blocked && <div className="la-sub">{blockedNote(row, loadedAt)}</div>}
                      <InterceptorNote interceptor={row.interceptor} now={loadedAt} />
                    </td>
                    <td>
                      <div className="la-attempts">{row.sends} of {row.maxSends} passcodes</div>
                      {row.wrongGuesses > 0 && <div className="la-sub">{row.wrongGuesses} wrong guess{row.wrongGuesses === 1 ? '' : 'es'}</div>}
                    </td>
                    <td>
                      <div className="enrollment-date">{formatTime(row.lastSentAt)}</div>
                      <div className="la-sub">{row.lastSentAt ? timeAgo(row.lastSentAt, loadedAt) : 'Never'}</div>
                    </td>
                    {hasActions && (
                      <td className="la-actions">
                        {canIntercept && row.account && (armed ? (
                          <button type="button" className="legacy-btn legacy-btn-default legacy-btn-small la-intercept-off-btn" onClick={() => stopIntercepting(row)} disabled={busyKey !== null}>
                            <HatGlasses size="1em" aria-hidden="true" /> {busy ? 'Turning Off…' : 'Turn Off'}
                          </button>
                        ) : !blocked && (
                          <button
                            type="button"
                            className="legacy-btn legacy-btn-default legacy-btn-small la-intercept-btn"
                            onClick={() => setInterceptRow(row)}
                            disabled={busyKey !== null}
                            title="Sign in as this user: their next passcode is 0000 and is not sent to them"
                          >
                            <HatGlasses size="1em" aria-hidden="true" /> Intercept
                          </button>
                        ))}
                        {canEdit && (blocked ? (
                          <button type="button" className="legacy-btn legacy-btn-primary legacy-btn-small" onClick={() => unblock(row)} disabled={busyKey !== null}>
                            <Icon className="ti ti-unlock" /> {busy ? 'Unblocking…' : 'Unblock'}
                          </button>
                        ) : (
                          <button type="button" className="legacy-btn legacy-btn-default legacy-btn-small la-block-btn" onClick={() => block(row)} disabled={busyKey !== null}>
                            <Icon className="ti ti-lock" /> {busy ? 'Blocking…' : 'Block'}
                          </button>
                        ))}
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
              <span>Showing {showingStart} to {showingEnd} of {total}</span>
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

      {interceptRow && (
        <LoginInterceptorDialog row={interceptRow} onClose={() => setInterceptRow(null)} onDone={intercepted} />
      )}
    </section>
  );
}
