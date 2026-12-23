import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { clearToken, isAuthenticated } from '../lib/auth';
import { defaultProtectedRoute } from '../lib/legacyScreens';
import { brandName } from '../lib/settingsStore';
import { getCachedUser, useUser } from '../lib/userStore';
import { ArrowRight, ShieldCheck } from 'lucide-react';
import Avatar from './Avatar';
import LoginBrandPanel from '../pages/login/LoginBrandPanel';
import PilotMark from '../pages/login/PilotMark';
import '../pages/login/login.css';

// Keep the check on screen long enough to register, then fade the splash out.
const MIN_CHECK_MS = 600;
const FADE_MS = 400;

const wait = (ms) => new Promise((resolve) => { window.setTimeout(resolve, ms); });

// The Pilot mark drawn inline (same paths as /assets/logo/pilot-logo-for-dark-bg.svg)
// so its parts can move: the mark bobs along its heading and three streaks
// slip past behind it. Animated in app.css (`auth-check-plane`, `-streak`).
const MARK_PATH = 'M819.66 340.82C838.03 330.35 859.23 341.8 861.28 361.33C861.89 367.11 861.93 374.36 862.36 380.33C863.51 396.01 864.75 411.67 866.02 427.33C869.94 475.79 875.89 525.92 881.33 574.33C886.02 616.07 892.55 661.43 898.25 703.33C900.7 721.38 905.8 751.51 907.02 768.33C909.61 803.78 873.77 815.84 852.69 794.75C834.79 776.83 821.3 761.98 801.9 744.52C729.38 679.26 640.78 640.21 543.61 631.05C526.82 629.47 510.48 628.43 493.61 628.09C485.5 627.93 475.16 628.23 467.61 627.9C433.94 626.43 429.52 588.29 452.01 572.27C471.38 558.48 498.42 542.3 519.08 529.31C563.88 501.15 609.37 472.64 653.98 444.27C689.05 421.97 724.56 400.09 759.89 378.2C776.61 367.85 792.98 357.37 809.85 347.18C812.88 345.35 817 342.34 819.66 340.82Z';
const FOLD_PATH = 'M437.61 626.12L450.61 620.92C474.13 611.5 497.37 603.95 521.74 597.12C570.11 583.56 625.7 572 675.61 566.7C686.81 565.51 702.57 563.82 713.61 564.96C717.76 565.39 726.56 567.43 730.45 569.07C748.52 576.64 761.03 595.88 772.27 611.15C814.21 668.09 845.99 736.25 870.43 802.33L875.29 815.46L700 830L430 660Z';
// Streaks behind the mark, parallel to its heading (up and to the right).
const STREAKS = [
  { x: 532, y: 676, len: 58 },
  { x: 610, y: 712, len: 84 },
  { x: 686, y: 766, len: 52 },
];

function PilotLoader({ label }) {
  return (
    <svg className="auth-check-mark" viewBox="342 241 660 660" role="img" aria-label={label}>
      <clipPath id="auth-check-mark-clip"><path d={MARK_PATH} /></clipPath>
      {STREAKS.map((s, i) => (
        <line
          key={s.x}
          className="auth-check-streak"
          style={{ '--i': i }}
          x1={s.x}
          y1={s.y}
          x2={s.x - s.len * 0.447}
          y2={s.y + s.len * 0.894}
        />
      ))}
      <g className="auth-check-plane">
        <path fill="#FFFFFF" d={MARK_PATH} />
        <path fill="#6CCCC7" clipPath="url(#auth-check-mark-clip)" d={FOLD_PATH} />
      </g>
    </svg>
  );
}

// Shown on the base URL. A full-screen splash (the Pilot mark in flight) while
// the stored session is confirmed with /admin/auth/me, then:
//   valid session  → "Welcome back!" with "Continue as <name>" and a way to
//                    sign out; nothing is entered until the person chooses
//   no token       → fade out to /login
//   expired (401)  → the global interceptor in lib/api.js clears it and
//                    redirects to /login
//   network error  → treated as valid; pages report their own errors
export default function AuthCheckScreen() {
  const navigate = useNavigate();
  // 'checking' → 'revealing' (splash fading over the welcome) → 'welcome'
  const [phase, setPhase] = useState('checking');
  const [leaving, setLeaving] = useState(false);
  const [checkedUser, setCheckedUser] = useState(null);

  // Whoever /me names, else the live or cached copy of the signed-in user.
  const ctx = useUser();
  const user = checkedUser || ctx?.user || getCachedUser() || null;
  const firstName = String(user?.name || '').trim().split(/\s+/)[0] || '';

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
            if (!cancelled && res.data?.user) setCheckedUser(res.data.user);
            return true;
          },
          (err) => err?.response?.status !== 401
        ),
        wait(MIN_CHECK_MS),
      ]);
      if (cancelled || !valid) return;

      setPhase('revealing');
      await wait(FADE_MS);
      if (!cancelled) setPhase('welcome');
    }

    check();
    return () => { cancelled = true; };
  }, [navigate]);

  function continueToConsole() {
    navigate(defaultProtectedRoute, { replace: true });
  }

  // Same as the sidebar's Logout: drop the session and everything cached for
  // this person, then a hard navigation so UserProvider starts clean.
  function signOut() {
    clearToken();
    window.location.assign('/login');
  }

  return (
    <>
      {phase !== 'checking' && (
        <div className="pl-page">
          <div className="pl-shell">
            <LoginBrandPanel />

            <main className="pl-form-side">
              <div className="pl-form-top">
                <PilotMark tone="dark" size="md" />
              </div>

              <div className="pl-form-body">
                <div className="pl-view">
                  <div className="pl-welcome">
                    <h1>Welcome back!</h1>
                    <p>You are already signed in on this browser.</p>
                  </div>

                  <div className="pl-form">
                    <button type="button" className="pl-btn pl-continue" onClick={continueToConsole} autoFocus>
                      <Avatar
                        cached
                        src={user?.photoUrl}
                        name={user?.name}
                        alt=""
                        className="pl-continue-avatar"
                        placeholderClassName="pl-continue-avatar pl-continue-avatar--initials"
                      />
                      <span className="pl-continue-label">{firstName ? `Continue as ${firstName}` : 'Continue'}</span>
                      <ArrowRight className="pl-btn-arrow" aria-hidden="true" strokeWidth={2} />
                    </button>

                    <p className="pl-alt">
                      {firstName ? `Not ${firstName}?` : 'Not you?'}{' '}
                      <button type="button" className="pl-link" onClick={signOut}>Sign out</button>
                    </p>
                  </div>
                </div>
              </div>

              <footer className="pl-security">
                <ShieldCheck aria-hidden="true" strokeWidth={1.9} />
                <span>Secure access · Powered by Crispr Learning</span>
              </footer>
            </main>
          </div>
        </div>
      )}

      {phase !== 'welcome' && (
        <div
          className={`auth-check${leaving || phase === 'revealing' ? ' auth-check--leaving' : ''}`}
          role="status"
          aria-live="polite"
        >
          <div className="auth-check-content">
            <PilotLoader label={brandName()} />
            <span className="auth-check-sr">Verifying your session</span>
          </div>
        </div>
      )}
    </>
  );
}
