import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { defaultProtectedRoute } from '../lib/legacyScreens';

// Shown for an address that is not a page of the console, so a mistyped or
// outdated link is visible instead of silently landing on Home.
export default function NotFoundPage() {
  const location = useLocation();
  return (
    <div className="route-state" role="alert">
      <div className="route-state-card">
        <h2>Page not found</h2>
        <p>
          There is no page at <code>{location.pathname}</code>. The link may be out of date, or the address may have a typo.
        </p>
        <div className="route-state-actions">
          <Link className="btn btn-primary" to={defaultProtectedRoute}>Go to Home</Link>
        </div>
      </div>
    </div>
  );
}
