import React from 'react';
import { isOffline } from '../lib/online';
import Icon from './Icon';

// A new deploy renames the page chunks, so a tab opened before it can ask for
// a file that no longer exists. That is not a bug in the page: reload once to
// pick up the new build.
const CHUNK_ERROR = /dynamically imported module|Importing a module script failed|Failed to fetch dynamically|Loading chunk/i;
const RELOAD_KEY = 'cp_chunk_reload_at';

function reloadOnceForStaleChunk(error) {
  if (!CHUNK_ERROR.test(String(error?.message || ''))) return false;
  // Offline, a reload would swap the console for the browser's own error page.
  if (isOffline()) return false;
  try {
    const last = Number(window.sessionStorage.getItem(RELOAD_KEY)) || 0;
    if (Date.now() - last < 60 * 1000) return false; // already tried: show the message
    window.sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
  } catch {
    return false;
  }
  window.location.reload();
  return true;
}

// Catches a render error in the page below it and shows a way out, instead of
// the whole console unmounting to a blank screen. `resetKey` (the route path)
// clears the error when the user navigates elsewhere.
export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null, reloading: false };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    if (reloadOnceForStaleChunk(error)) {
      this.setState({ reloading: true });
      return;
    }
    // The message and component stack only: never the error object itself,
    // which for a failed request carries the request headers.
    console.error('Page crashed:', error?.message || String(error), info?.componentStack || '');
  }

  componentDidMount() {
    window.addEventListener('online', this.handleOnline);
  }

  componentWillUnmount() {
    window.removeEventListener('online', this.handleOnline);
  }

  // The page's code could not be fetched while offline: fetch it now.
  handleOnline = () => {
    if (this.state.error && CHUNK_ERROR.test(String(this.state.error?.message || ''))) window.location.reload();
  };

  componentDidUpdate(prevProps) {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null, reloading: false });
    }
  }

  render() {
    const { error, reloading } = this.state;
    if (!error) return this.props.children;
    if (reloading) return <RouteLoading />;
    const stale = CHUNK_ERROR.test(String(error?.message || ''));
    if (stale && isOffline()) {
      return (
        <div className="empty-state" role="alert">
          <Icon className="ti ti-alert" />
          <h3>This page could not be opened</h3>
          <p>You are offline. The page opens by itself when the connection is back.</p>
        </div>
      );
    }
    return (
      <div className="route-state" role="alert">
        <div className="route-state-card">
          <h2>{stale ? 'This page needs a refresh' : 'Something went wrong on this page'}</h2>
          <p>
            {stale
              ? 'The console was updated while this tab was open. Reload to get the new version.'
              : 'The rest of the console is still working. Reload the page, or go somewhere else from the menu.'}
          </p>
          {!stale && error?.message ? <pre className="route-state-detail">{String(error.message)}</pre> : null}
          <div className="route-state-actions">
            <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>Reload page</button>
            <a className="btn btn-default" href="/landing">Go to Home</a>
          </div>
        </div>
      </div>
    );
  }
}

// Shown while a page's code is being fetched.
export function RouteLoading() {
  return (
    <div className="route-state route-state--loading" role="status" aria-live="polite">
      <span className="route-state-spinner" aria-hidden="true" />
      <span className="route-state-loading-text">Loading…</span>
    </div>
  );
}
