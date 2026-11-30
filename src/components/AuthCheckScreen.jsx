import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { isAuthenticated } from '../lib/auth';
import { defaultProtectedRoute } from '../lib/legacyScreens';
import { brandName } from '../lib/settingsStore';

// Keep the check on screen long enough to register, hold the welcome for
// 1.5s, then fade the splash out before entering the console.
const MIN_CHECK_MS = 600;
const WELCOME_MS = 1500;
const FADE_MS = 400;
const HELIX_PAIRS = 14;

const wait = (ms) => new Promise((resolve) => { window.setTimeout(resolve, ms); });

// Full-screen splash (rotating DNA helix) shown on the base URL while we
// confirm the stored session with /admin/auth/me.
//   valid session  → green tick + "Welcome back, <name>!" for 1.5s, fade out,
//                    then the dashboard
//   no token       → fade out to /login
//   expired (401)  → the global interceptor in lib/api.js clears it and
//                    redirects to /login
//   network error  → carry on to the dashboard; pages report their own errors
export default function AuthCheckScreen() {
  const navigate = useNavigate();
  const [validated, setValidated] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [name, setName] = useState('');

  useEffect(() => {
    let cancelled = false;

    async function check() {
      if (!isAuthenticated()) {
        await wait(MIN_CHECK_MS);
        if (cancelled) return;
        setLeaving(true);
        await wait(FADE_MS);
        if (!cancelled) navigate('/login', { replace: true });
        return;
      }

      const [valid] = await Promise.all([
        api.get('/admin/auth/me').then(
          (res) => {
            const first = String(res.data?.user?.name || '').trim().split(/\s+/)[0];
            if (!cancelled && first) setName(first);
            return true;
          },
          (err) => err?.response?.status !== 401
        ),
        wait(MIN_CHECK_MS),
      ]);
      if (cancelled || !valid) return;

      setValidated(true);
      await wait(WELCOME_MS);
      if (cancelled) return;
      setLeaving(true);
      await wait(FADE_MS);
      if (!cancelled) navigate(defaultProtectedRoute, { replace: true });
    }

    check();
    return () => { cancelled = true; };
  }, [navigate]);

  const success = validated;

  return (
    <div
      className={`auth-check${success ? ' auth-check--success' : ''}${leaving ? ' auth-check--leaving' : ''}`}
      role="status"
      aria-live="polite"
    >
      <div className="auth-check-content">
        <img src="/assets/logo/crispr-logo-for-dark-bg.png" alt={brandName()} className="auth-check-logo" />

        <div className="auth-check-stage" aria-hidden="true">
          <div className="auth-check-helix">
            {Array.from({ length: HELIX_PAIRS }, (_, i) => (
              <span key={i} className="auth-check-pair" style={{ '--i': i }}>
                <span className="auth-check-rung" />
                <span className="auth-check-base auth-check-base--a" />
                <span className="auth-check-base auth-check-base--b" />
              </span>
            ))}
          </div>
          {success && (
            <svg className="auth-check-tick" viewBox="0 0 52 52">
              <circle className="auth-check-tick-ring" cx="26" cy="26" r="23" />
              <path className="auth-check-tick-mark" d="M15 27l7.5 7.5L37 19" />
            </svg>
          )}
        </div>

        <div className="auth-check-copy">
          {success ? (
            <div className="auth-check-text">
              Welcome back{name ? <>, <strong>{name}</strong></> : null}!
            </div>
          ) : (
            <span className="auth-check-sr">Verifying your session</span>
          )}
        </div>
      </div>
    </div>
  );
}
