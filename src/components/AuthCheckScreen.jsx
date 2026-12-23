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

// Full-screen splash (the Pilot mark in flight) shown on the base URL while we
// confirm the stored session with /admin/auth/me.
//   valid session  → the mark settles + "Welcome back, <name>!" for 1.5s, fade out,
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
        <PilotLoader label={brandName()} />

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
