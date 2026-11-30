import React, { useCallback, useEffect, useRef, useState } from 'react';
import { normaliseCode, pair } from '../lib/api.js';
import { PLAYER_VERSION } from '../config.js';

const SCREEN_MIN = 6;
const PAIRING_MIN = 4;
const MAX = 8;
const KEYS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'.split('');

function errorMessage(e, screenCode) {
  switch (e?.code) {
    case 'not_found':
      return { field: 'screen', text: `There is no screen with the code ${screenCode}. Check the screen code in the admin console.` };
    case 'unauthenticated':
      return { field: 'pairing', text: `That pairing code is not right for ${screenCode}. Check it and try again.` };
    case 'too_many_attempts':
      return { field: null, text: 'Too many wrong attempts. This screen is locked for 15 minutes — try again after that.' };
    case 'validation_error': {
      const fields = e.fields && typeof e.fields === 'object' ? Object.values(e.fields).flat().filter(Boolean) : [];
      return { field: null, text: fields[0] || 'The screen code is 6–8 letters or digits and the pairing code is 4–8.' };
    }
    case 'network':
      return { field: null, text: "Cannot reach the server. Check this TV's internet connection and try again." };
    default:
      return { field: null, text: e?.message ? `Pairing failed: ${e.message}` : 'Pairing failed. Please try again.' };
  }
}

// Nearest focusable element in the pressed direction (TV-remote navigation).
function neighbour(from, direction, root) {
  const a = from.getBoundingClientRect();
  const ax = a.left + a.width / 2;
  const ay = a.top + a.height / 2;
  let best = null;
  let bestScore = Infinity;
  root.querySelectorAll('[data-nav]:not([disabled])').forEach((el) => {
    if (el === from) return;
    const b = el.getBoundingClientRect();
    const dx = b.left + b.width / 2 - ax;
    const dy = b.top + b.height / 2 - ay;
    let along;
    let across;
    if (direction === 'ArrowRight') { along = dx; across = Math.abs(dy); }
    else if (direction === 'ArrowLeft') { along = -dx; across = Math.abs(dy); }
    else if (direction === 'ArrowDown') { along = dy; across = Math.abs(dx); }
    else { along = -dy; across = Math.abs(dx); }
    if (along < 4 || across > along * 2) return;      // must lie roughly in that direction
    const score = along + across * 3;
    if (score < bestScore) { bestScore = score; best = el; }
  });
  return best;
}

// Shown whenever the TV has no valid pairing. Works with a keyboard, a
// pointer, or a TV remote that only has arrows and OK (on-screen keypad).
export default function PairingScreen({ initialScreenCode = '', notice = null, onPaired }) {
  const [screenCode, setScreenCode] = useState(() => normaliseCode(initialScreenCode).slice(0, MAX));
  const [pairingCode, setPairingCode] = useState('');
  const [active, setActive] = useState(() => (normaliseCode(initialScreenCode).length >= SCREEN_MIN ? 'pairing' : 'screen'));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const rootRef = useRef(null);
  const screenRef = useRef(null);
  const pairingRef = useRef(null);

  useEffect(() => {
    (active === 'pairing' ? pairingRef : screenRef).current?.focus();
    // Only on mount: afterwards focus follows the user.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const ready = screenCode.length >= SCREEN_MIN && pairingCode.length >= PAIRING_MIN;

  const submit = useCallback(async () => {
    if (busy) return;
    if (screenCode.length < SCREEN_MIN) {
      setError({ field: 'screen', text: 'Enter the screen code first: 6 to 8 letters or digits.' });
      setActive('screen');
      screenRef.current?.focus();
      return;
    }
    if (pairingCode.length < PAIRING_MIN) {
      setError({ field: 'pairing', text: 'Enter the pairing code: 4 to 8 letters or digits.' });
      setActive('pairing');
      pairingRef.current?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const data = await pair(screenCode, pairingCode);
      // Always store the server's canonical (upper-case) code.
      onPaired({ screen_code: normaliseCode(data.screen?.screen_code || screenCode), token: data.screen_token });
    } catch (e) {
      const msg = errorMessage(e, screenCode);
      setError(msg);
      setBusy(false);
      if (msg.field === 'pairing') { setPairingCode(''); setActive('pairing'); pairingRef.current?.focus(); }
      if (msg.field === 'screen') { setActive('screen'); screenRef.current?.focus(); }
    }
  }, [busy, screenCode, pairingCode, onPaired]);

  const edit = (field, fn) => {
    if (busy) return;
    setError(null);
    if (field === 'screen') setScreenCode((v) => normaliseCode(fn(v)).slice(0, MAX));
    else setPairingCode((v) => normaliseCode(fn(v)).slice(0, MAX));
  };

  const next = () => {
    if (busy) return;
    if (active === 'screen') { setActive('pairing'); return; }
    submit();
  };

  function onKeyDown(e) {
    const el = document.activeElement;
    const root = rootRef.current;
    if (!root || !el || !root.contains(el)) {
      if (e.key.startsWith('Arrow') || e.key === 'Enter') { screenRef.current?.focus(); e.preventDefault(); }
      return;
    }
    const isInput = el.tagName === 'INPUT';
    if (e.key === 'Enter' && isInput) {
      e.preventDefault();
      if (el === screenRef.current) pairingRef.current?.focus();
      else submit();
      return;
    }
    if (!e.key.startsWith('Arrow')) return;
    if (isInput && (e.key === 'ArrowLeft' || (e.key === 'ArrowRight' && el.selectionStart < el.value.length))) return;
    const target = neighbour(el, e.key, root);
    if (target) { e.preventDefault(); target.focus(); }
  }

  const value = { screen: screenCode, pairing: pairingCode };
  const field = (name, label, hint, ref, min) => (
    <label className={`field ${active === name ? 'is-active' : ''} ${error?.field === name ? 'is-error' : ''}`}>
      <span className="field__label">{label}</span>
      <input
        ref={ref}
        data-nav
        className="field__input"
        value={value[name]}
        onChange={(e) => edit(name, () => e.target.value)}
        onFocus={() => setActive(name)}
        maxLength={MAX}
        autoComplete="off" autoCorrect="off" autoCapitalize="characters" spellCheck={false}
        enterKeyHint={name === 'screen' ? 'next' : 'go'}
        aria-label={label}
        readOnly={busy}
      />
      <span className="field__hint">{value[name].length >= min ? '✓ ' : ''}{hint}</span>
    </label>
  );

  return (
    <div className={`pairing ${busy ? 'is-busy' : ''}`} ref={rootRef} onKeyDown={onKeyDown}>
      <div className="pairing__glow" aria-hidden />
      <div className="pairing__form">
        <div className="pairing__brand"><span className="chrome__mark" aria-hidden /> Digital Signage</div>
        <h1 className="pairing__title">Pair this screen</h1>
        <p className="pairing__lead">
          Enter the two codes shown for this screen in the admin console, under Digital Signage → Screens.
        </p>
        {notice && <div className="pairing__notice">{notice}</div>}
        {field('screen', 'Screen code', '6–8 letters or digits', screenRef, SCREEN_MIN)}
        {field('pairing', 'Pairing code', '4–8 letters or digits', pairingRef, PAIRING_MIN)}
        <button type="button" data-nav className="btn btn--primary pairing__submit" onClick={submit}>
          {busy ? 'Pairing…' : 'Pair screen'}
        </button>
        <div className={`pairing__error ${error ? 'is-shown' : ''}`} role="alert">{error?.text || ''}</div>
      </div>

      <div className="keypad" aria-label="On-screen keypad">
        <div className="keypad__target">
          Typing into <strong>{active === 'screen' ? 'Screen code' : 'Pairing code'}</strong>
        </div>
        <div className="keypad__grid">
          {KEYS.map((k) => (
            <button key={k} type="button" data-nav className="key" onClick={() => edit(active, (v) => v + k)}>{k}</button>
          ))}
        </div>
        <div className="keypad__actions">
          <button type="button" data-nav className="key key--wide" onClick={() => edit(active, (v) => v.slice(0, -1))}>⌫ Delete</button>
          <button type="button" data-nav className="key key--wide" onClick={() => edit(active, () => '')}>Clear</button>
          <button type="button" data-nav className={`key key--wide key--go ${ready || active === 'screen' ? '' : 'is-dim'}`} onClick={next}>
            {active === 'screen' ? 'Next →' : 'Pair ✓'}
          </button>
        </div>
        <div className="keypad__help">Use the arrow keys and OK on the remote, or type on a keyboard.</div>
      </div>
      <div className="pairing__version">Player v{PLAYER_VERSION}</div>
    </div>
  );
}
