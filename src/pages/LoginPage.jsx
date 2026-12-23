import React, { useState, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api, apiError, apiErrorMessage } from '../lib/api';
import { readRememberedUsername, rememberUsername, setToken } from '../lib/auth';
import { consumeSignedOutNotice } from '../lib/idleLogout';
import { fetchResetIdentity, requestAdminOtp, resetAdminPassword, verifyAdminOtp } from '../lib/adminAuthApi';
import { defaultProtectedRoute } from '../lib/legacyScreens';
import { usePageTitle } from '../lib/pageTitle';
import {
  ArrowLeft, ArrowRight, CircleAlert, CircleCheck, Eye, EyeOff, LockKeyhole, Mail, MessageCircleMore, MessageSquareText,
  ShieldCheck, Smartphone, UserRound,
} from 'lucide-react';
import CountryCodePicker from './login/CountryCodePicker';
import { DEFAULT_LOGIN_COUNTRY, OTP_CHANNELS, hasOwnCountryCode, identifierKind } from './login/loginIdentifier';
import LoginBrandPanel from './login/LoginBrandPanel';
import PilotMark from './login/PilotMark';
import './login/login.css';

export default function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();

  // Where to send the user after a successful login. Honors `?next=`
  // (set by the 401 interceptor) but only for same-origin paths: the value is
  // resolved by the URL parser against our origin and must still point at it.
  // A prefix check alone lets `/\evil.com` through, which browsers read as
  // `//evil.com`.
  function resolveNextPath() {
    const next = new URLSearchParams(location.search).get('next') || '';
    try {
      const url = new URL(next, window.location.origin);
      if (url.origin === window.location.origin && url.pathname !== '/login' && url.pathname !== '/') {
        return url.pathname + url.search + url.hash;
      }
    } catch {
      // not a URL
    }
    return defaultProtectedRoute;
  }
  
  // View states: 'password', 'otp', 'forgot', 'reset' (set a new password)
  const [view, setView] = useState('password');

  // Form fields
  // "Remember me" keeps only the username on this browser to prefill the
  // form next time; the session itself is stored the same way either way.
  const [username, setUsername] = useState(() => readRememberedUsername());
  const [rememberMe, setRememberMe] = useState(() => Boolean(readRememberedUsername()));
  const [password, setPassword] = useState('');
  const [otp, setOtp] = useState('');

  // OTP logic: `otpKey` is the request key the API wants back with the code.
  const [otpSent, setOtpSent] = useState(false);
  const [otpTimer, setOtpTimer] = useState(0);
  const [otpKey, setOtpKey] = useState('');

  // A code asked for a mobile number: its country code, and whether its copy
  // goes by SMS or WhatsApp. `sentChannel` is what the API says it used.
  const [country, setCountry] = useState(DEFAULT_LOGIN_COUNTRY);
  const [otpChannel, setOtpChannel] = useState('sms');
  const [sentChannel, setSentChannel] = useState(null);

  // What the "mobile number or email" field holds right now.
  const usernameKind = identifierKind(username);
  const isMobile = usernameKind === 'mobile';
  // The picker's code applies unless the number was typed with its own.
  const usesCountryPicker = isMobile && !hasOwnCountryCode(username);
  const countryCode = usesCountryPicker ? country.dialCode : undefined;

  // Forgot password: the short-lived reset token lives only in this state —
  // never in storage — and is dropped once the password is set.
  const [resetToken, setResetToken] = useState('');
  const [resetUser, setResetUser] = useState(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [state, setState] = useState(() => ({ loading: false, error: '', success: consumeSignedOutNotice() }));

  usePageTitle('Sign in');

  // Handle countdown for OTP
  useEffect(() => {
    let interval;
    if (otpTimer > 0) {
      interval = setInterval(() => setOtpTimer((t) => t - 1), 1000);
    }
    return () => clearInterval(interval);
  }, [otpTimer]);

  const resetState = () => setState({ loading: false, error: '', success: '' });

  // Leave the current flow: forget any code, key and reset token.
  function switchView(next, nextState = { loading: false, error: '', success: '' }) {
    setView(next);
    setOtp('');
    setOtpSent(false);
    setOtpTimer(0);
    setOtpKey('');
    setSentChannel(null);
    setResetToken('');
    setResetUser(null);
    setNewPassword('');
    setConfirmPassword('');
    setState(nextState);
  }

  // Store a session token and enter the console — the same for password and
  // OTP sign-in.
  function completeSignIn(token) {
    // Wipe any cached identity from a previous session so the new user's
    // details don't flash before /me resolves.
    try {
      window.localStorage.removeItem('vp_user');
      window.localStorage.removeItem('vp_prefs');
      window.localStorage.removeItem('sb_collapsed');
    } catch {
      // ignore storage errors
    }
    setToken(token);
    // Hard navigation forces UserProvider to remount and refetch identity
    // from scratch — avoids stale React state carrying over across users.
    window.location.assign(resolveNextPath());
  }

  async function handlePasswordLogin(e) {
    if (e) e.preventDefault();
    setState({ loading: true, error: '', success: '' });

    try {
      const response = await api.post(
        '/admin/auth/authenticate',
        { username, password },
        { headers: { 'Content-Type': 'application/json' } }
      );

      if (response.data?.status && response.data?.response) {
        completeSignIn(response.data.response);
        return;
      }
      setState({ loading: false, error: 'Authentication failed.', success: '' });
    } catch (error) {
      // Refusals arrive as HTTP errors: 422 validation_error (missing field),
      // 401 invalid_credentials, 403 account_disabled, 429 rate_limited.
      setState({ loading: false, error: apiErrorMessage(error, 'Authentication failed.'), success: '' });
    }
  }

  // Ask for a code ('login' or 'reset'). The API answers the same way whether
  // or not the username is an admin's, so the message stays neutral.
  async function sendCode(purpose) {
    if (!username.trim()) {
      setState({ loading: false, error: 'Please enter your mobile number or email.', success: '' });
      return;
    }
    setState({ loading: true, error: '', success: '' });
    try {
      const sent = await requestAdminOtp(username.trim(), purpose, {
        countryCode,
        channel: isMobile ? otpChannel : undefined,
      });
      setOtpKey(sent?.key || '');
      setSentChannel(sent?.channel || null);
      setOtp('');
      setOtpSent(true);
      setOtpTimer(Number(sent?.resendAfter) || 0);
      const minutes = Math.max(1, Math.round((Number(sent?.expiresIn) || 300) / 60));
      // A mobile's code goes out on the channel the API names, and to the
      // account's email as well.
      const where = sent?.channel === 'whatsapp'
        ? 'by WhatsApp and to its registered email'
        : sent?.channel === 'sms'
          ? 'by SMS and to its registered email'
          : 'to its registered email';
      setState({
        loading: false,
        error: '',
        success: `If ${sent?.sentTo || 'this account'} belongs to an admin, a 6-digit code has been sent ${where}. It is valid for ${minutes} min.`,
      });
    } catch (error) {
      // 429 rate_limited carries retryAfterSeconds; 503 when the mail failed.
      const parsed = apiError(error, 'Could not send the code.');
      const retry = Number(parsed.extra?.retryAfterSeconds);
      if (parsed.code === 'rate_limited' && retry > 0 && otpSent) setOtpTimer(retry);
      setState({ loading: false, error: parsed.message, success: '' });
    }
  }

  // The text for a refused code: invalid_otp says how many guesses are left.
  function otpErrorMessage(error) {
    const parsed = apiError(error, 'Could not verify the code.');
    const left = parsed.extra?.remainingAttempts;
    if (parsed.code === 'invalid_otp' && typeof left === 'number') {
      return left > 0
        ? `${parsed.message} ${left} attempt${left === 1 ? '' : 's'} left.`
        : `${parsed.message} No attempts left — request a new code.`;
    }
    return parsed.message;
  }

  function codeIsComplete() {
    if (/^\d{6}$/.test(otp)) return true;
    setState({ loading: false, error: 'Enter the 6-digit code.', success: '' });
    return false;
  }

  async function handleSendOtp(e) {
    if (e) e.preventDefault();
    await sendCode('login');
  }

  async function handleOtpLogin(e) {
    if (e) e.preventDefault();
    if (!codeIsComplete()) return;
    setState({ loading: true, error: '', success: '' });
    try {
      const data = await verifyAdminOtp({ username: username.trim(), countryCode, key: otpKey, otp, purpose: 'login' });
      if (data?.status && data?.response) {
        completeSignIn(data.response);
        return;
      }
      setState({ loading: false, error: 'Authentication failed.', success: '' });
    } catch (error) {
      // 401 invalid_otp / otp_expired / invalid_credentials, 403 account_disabled, 429 rate_limited.
      setState({ loading: false, error: otpErrorMessage(error), success: '' });
    }
  }

  async function handleForgotPassword(e) {
    if (e) e.preventDefault();
    await sendCode('reset');
  }

  async function handleVerifyResetCode(e) {
    if (e) e.preventDefault();
    if (!codeIsComplete()) return;
    setState({ loading: true, error: '', success: '' });
    try {
      const data = await verifyAdminOtp({ username: username.trim(), countryCode, key: otpKey, otp, purpose: 'reset' });
      if (!data?.response || !data?.temporary) {
        setState({ loading: false, error: 'Could not start the password reset.', success: '' });
        return;
      }
      const token = data.response;
      let user = data.user ?? null;
      try {
        user = (await fetchResetIdentity(token)) ?? user;
      } catch {
        // The name is only for display; the reset still works without it.
      }
      setOtp('');
      setOtpSent(false);
      setOtpTimer(0);
      setOtpKey('');
      setResetToken(token);
      setResetUser(user);
      setNewPassword('');
      setConfirmPassword('');
      setView('reset');
      resetState();
    } catch (error) {
      setState({ loading: false, error: otpErrorMessage(error), success: '' });
    }
  }

  async function handleSetNewPassword(e) {
    if (e) e.preventDefault();
    if (newPassword.length < 8) {
      setState({ loading: false, error: 'The new password must be at least 8 characters.', success: '' });
      return;
    }
    if (newPassword.length > 72) {
      setState({ loading: false, error: 'The new password must be at most 72 characters.', success: '' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setState({ loading: false, error: 'The passwords do not match.', success: '' });
      return;
    }
    setState({ loading: true, error: '', success: '' });
    try {
      await resetAdminPassword(resetToken, newPassword);
      // The reset token is dead now (every session ends); drop it and go back
      // to the password form.
      setPassword('');
      switchView('password', { loading: false, error: '', success: 'Password updated. Sign in with your new password.' });
    } catch (error) {
      const parsed = apiError(error, 'Could not set the new password.');
      if (parsed.status === 401) {
        switchView('forgot', { loading: false, error: 'Your reset session has expired. Request a new code.', success: '' });
        return;
      }
      const fieldMessage = parsed.fields?.newPassword?.[0];
      setState({ loading: false, error: fieldMessage || parsed.message, success: '' });
    }
  }

  const [showPassword, setShowPassword] = useState(false);

  // Inline messages for empty fields on the password form, shown before any
  // request is made. The API still validates everything.
  const [fieldErrors, setFieldErrors] = useState({});

  function submitPasswordForm(e) {
    e.preventDefault();
    const errors = {};
    if (!username.trim()) errors.username = 'Enter your username or email.';
    if (!password) errors.password = 'Enter your password.';
    setFieldErrors(errors);
    if (errors.username || errors.password) return;
    rememberUsername(rememberMe ? username.trim() : '');
    handlePasswordLogin();
  }

  const renderAlerts = () => (
    <>
      {state.error && (
        <div className="pl-alert pl-alert--error" role="alert">
          <CircleAlert aria-hidden="true" strokeWidth={2} />
          <span>{state.error}</span>
        </div>
      )}
      {state.success && (
        <div className="pl-alert pl-alert--success" role="status">
          <CircleCheck aria-hidden="true" strokeWidth={2} />
          <span>{state.success}</span>
        </div>
      )}
    </>
  );

  const renderFieldError = (id, message) => (message ? (
    <p className="pl-field-error" id={id}>
      <CircleAlert aria-hidden="true" strokeWidth={2} />
      {message}
    </p>
  ) : null);

  // Primary button: label + arrow, or spinner + busy label while loading.
  const renderSubmit = (label, busyLabel) => (
    <button type="submit" className="pl-btn" disabled={state.loading} aria-busy={state.loading || undefined}>
      {state.loading ? (
        <>
          <svg className="pl-spinner" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.3" strokeWidth="2.5" />
            <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
          </svg>
          {busyLabel}
        </>
      ) : (
        <>
          {label}
          <ArrowRight className="pl-btn-arrow" aria-hidden="true" strokeWidth={2} />
        </>
      )}
    </button>
  );

  // `detect` (the OTP and recovery forms) makes the field follow what is
  // typed: a phone icon with the country code for a number, a mail icon for
  // an email.
  const renderUsernameField = ({ label, placeholder, detect = false, disabled = false, error, autoFocus = false }) => {
    const Icon = !detect || usernameKind === 'empty' ? UserRound : isMobile ? Smartphone : Mail;
    const showCountry = detect && usesCountryPicker;
    return (
    <div className="pl-field">
      <label className="pl-label" htmlFor="pl-username">{label}</label>
      <div className={`pl-input-wrap${showCountry ? ' has-country' : ''}`}>
        <Icon key={detect ? usernameKind : 'plain'} className="pl-input-icon pl-input-icon--swap" aria-hidden="true" strokeWidth={1.9} />
        {showCountry && <CountryCodePicker value={country} onChange={setCountry} disabled={disabled} />}
        <input
          id="pl-username"
          className="pl-input"
          placeholder={placeholder}
          autoComplete="username"
          value={username}
          onChange={(e) => {
            setUsername(e.target.value);
            if (fieldErrors.username) setFieldErrors((f) => ({ ...f, username: '' }));
          }}
          disabled={disabled}
          autoFocus={autoFocus}
          aria-invalid={error ? 'true' : undefined}
          aria-describedby={error ? 'pl-username-error' : undefined}
        />
      </div>
      {renderFieldError('pl-username-error', error)}
    </div>
    );
  };

  // Where a mobile number's code should go. Shown once a number is typed,
  // until the code is sent.
  const renderChannelChoice = () => (
    <div className="pl-field pl-channel-field" role="radiogroup" aria-labelledby="pl-channel-label">
      <span className="pl-label" id="pl-channel-label">Get the code by</span>
      <div className="pl-channel">
        {OTP_CHANNELS.map(({ value, label }) => {
          const ChannelIcon = value === 'whatsapp' ? MessageCircleMore : MessageSquareText;
          return (
            <label key={value} className={`pl-channel-option${otpChannel === value ? ' is-selected' : ''}`}>
              <input
                type="radio"
                name="pl-otp-channel"
                value={value}
                checked={otpChannel === value}
                onChange={() => setOtpChannel(value)}
              />
              <ChannelIcon aria-hidden="true" strokeWidth={1.9} />
              {label}
            </label>
          );
        })}
      </div>
    </div>
  );

  // Where the code just sent can be found, for the heading of the code step.
  const codeSource = sentChannel === 'whatsapp'
    ? 'from WhatsApp or your email'
    : sentChannel === 'sms'
      ? 'from the SMS or your email'
      : 'from your email';

  const renderCodeInput = () => (
    <div className="pl-field">
      <label className="pl-label" htmlFor="pl-otp">6-digit code</label>
      <input
        id="pl-otp"
        className="pl-input pl-otp-input"
        placeholder="000000"
        inputMode="numeric"
        autoComplete="one-time-code"
        value={otp}
        onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
        maxLength={6}
        autoFocus
      />
    </div>
  );

  const renderPasswordInput = ({ id, label, value, onChange, placeholder, autoComplete, autoFocus = false }) => (
    <div className="pl-field">
      <label className="pl-label" htmlFor={id}>{label}</label>
      <div className="pl-input-wrap">
        <LockKeyhole className="pl-input-icon" aria-hidden="true" strokeWidth={1.9} />
        <input
          id={id}
          className="pl-input"
          type="password"
          placeholder={placeholder}
          autoComplete={autoComplete}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          autoFocus={autoFocus}
        />
      </div>
    </div>
  );

  // Resend countdown (from the API's resendAfter / retryAfterSeconds), then a
  // resend link; plus a way to change the username.
  const renderResendRow = (purpose) => (
    <div className="pl-row">
      {otpTimer > 0 ? (
        <span className="pl-timer">Resend in {Math.floor(otpTimer / 60)}:{(otpTimer % 60).toString().padStart(2, '0')}</span>
      ) : (
        <button type="button" className="pl-link" onClick={() => sendCode(purpose)} disabled={state.loading}>Resend code</button>
      )}
      <button type="button" className="pl-link" onClick={() => switchView(view)}>Change username</button>
    </div>
  );

  const renderBack = (label) => (
    <div className="pl-secondary">
      <button type="button" className="pl-link pl-link--back" onClick={() => switchView('password')}>
        <ArrowLeft aria-hidden="true" strokeWidth={2} />
        {label}
      </button>
    </div>
  );

  const renderWelcome = (title, text) => (
    <div className="pl-welcome">
      <h1>{title}</h1>
      <p>{text}</p>
    </div>
  );

  return (
    <div className="pl-page">
      <div className="pl-shell">
        <LoginBrandPanel />

        <main className="pl-form-side">
          <div className="pl-form-top">
            <PilotMark tone="dark" size="md" />
          </div>

          <div className="pl-form-body">
            {view === 'password' && (
              <div className="pl-view" key="password">
                {renderWelcome('Welcome back', 'Sign in to continue to your institute workspace.')}

                <form className="pl-form" onSubmit={submitPasswordForm} noValidate>
                  {renderUsernameField({
                    label: 'Username or email',
                    placeholder: 'Enter your username or email',
                    error: fieldErrors.username,
                  })}

                  <div className="pl-field">
                    <label className="pl-label" htmlFor="pl-password">Password</label>
                    <div className="pl-input-wrap">
                      <LockKeyhole className="pl-input-icon" aria-hidden="true" strokeWidth={1.9} />
                      <input
                        id="pl-password"
                        className="pl-input has-trailing"
                        type={showPassword ? 'text' : 'password'}
                        placeholder="Enter your password"
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => {
                          setPassword(e.target.value);
                          if (fieldErrors.password) setFieldErrors((f) => ({ ...f, password: '' }));
                        }}
                        aria-invalid={fieldErrors.password ? 'true' : undefined}
                        aria-describedby={fieldErrors.password ? 'pl-password-error' : undefined}
                      />
                      <button
                        type="button"
                        className="pl-eye"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        aria-pressed={showPassword}
                      >
                        <Eye className={showPassword ? 'is-off' : ''} aria-hidden="true" strokeWidth={1.9} />
                        <EyeOff className={showPassword ? '' : 'is-off'} aria-hidden="true" strokeWidth={1.9} />
                      </button>
                    </div>
                    {renderFieldError('pl-password-error', fieldErrors.password)}
                  </div>

                  <div className="pl-row">
                    <label className="pl-check">
                      <input
                        type="checkbox"
                        checked={rememberMe}
                        onChange={(e) => setRememberMe(e.target.checked)}
                      />
                      Remember me
                    </label>
                    <button type="button" className="pl-link" onClick={() => switchView('forgot')}>Forgot password?</button>
                  </div>

                  {renderAlerts()}

                  {renderSubmit('Sign in', 'Signing in…')}

                  <p className="pl-alt">
                    Prefer a one-time code?{' '}
                    <button type="button" className="pl-link" onClick={() => switchView('otp')}>Sign in with OTP</button>
                  </p>
                </form>
              </div>
            )}

            {view === 'otp' && (
              <div className="pl-view" key="otp">
                {renderWelcome(
                  'Sign in with OTP',
                  otpSent ? `Enter the 6-digit code ${codeSource}.` : 'We will send a one-time code to your registered mobile number or email.',
                )}

                <form className="pl-form" onSubmit={otpSent ? handleOtpLogin : handleSendOtp}>
                  {renderUsernameField({
                    label: 'Mobile number or email',
                    placeholder: 'Enter your mobile number or email',
                    detect: true,
                    disabled: otpSent,
                    autoFocus: !otpSent,
                  })}

                  {isMobile && !otpSent && renderChannelChoice()}
                  {otpSent && renderCodeInput()}
                  {otpSent && renderResendRow('login')}

                  {renderAlerts()}

                  {renderSubmit(otpSent ? 'Sign in' : 'Send OTP', 'Processing…')}
                </form>

                {renderBack('Sign in with password')}
              </div>
            )}

            {view === 'forgot' && (
              <div className="pl-view" key="forgot">
                {renderWelcome(
                  'Recover password',
                  otpSent
                    ? `Enter the 6-digit code ${codeSource} to set a new password.`
                    : 'Enter your registered mobile number or email and we will send a one-time code.',
                )}

                <form className="pl-form" onSubmit={otpSent ? handleVerifyResetCode : handleForgotPassword}>
                  {renderUsernameField({
                    label: 'Mobile number or email',
                    placeholder: 'Enter your mobile number or email',
                    detect: true,
                    disabled: otpSent,
                    autoFocus: !otpSent,
                  })}

                  {isMobile && !otpSent && renderChannelChoice()}
                  {otpSent && renderCodeInput()}
                  {otpSent && renderResendRow('reset')}

                  {renderAlerts()}

                  {renderSubmit(otpSent ? 'Verify code' : 'Send code', 'Processing…')}
                </form>

                {renderBack('Back to sign in')}
              </div>
            )}

            {view === 'reset' && (
              <div className="pl-view" key="reset">
                {renderWelcome(
                  'Set a new password',
                  `${resetUser?.name ? `For ${resetUser.name}${resetUser.email ? ` (${resetUser.email})` : ''}. ` : ''}Every signed-in session will be signed out.`,
                )}

                <form className="pl-form" onSubmit={handleSetNewPassword}>
                  {renderPasswordInput({
                    id: 'pl-new-password',
                    label: 'New password',
                    value: newPassword,
                    onChange: setNewPassword,
                    placeholder: 'At least 8 characters',
                    autoComplete: 'new-password',
                    autoFocus: true,
                  })}
                  {renderPasswordInput({
                    id: 'pl-confirm-password',
                    label: 'Confirm new password',
                    value: confirmPassword,
                    onChange: setConfirmPassword,
                    placeholder: 'Repeat the new password',
                    autoComplete: 'new-password',
                  })}

                  {renderAlerts()}

                  {renderSubmit('Set new password', 'Saving…')}
                </form>

                {renderBack('Back to sign in')}
              </div>
            )}
          </div>

          <footer className="pl-security">
            <ShieldCheck aria-hidden="true" strokeWidth={1.9} />
            <span>Secure access · Powered by Crispr Learning</span>
          </footer>
        </main>
      </div>
    </div>
  );
}
