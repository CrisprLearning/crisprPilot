import React, { useCallback, useState } from 'react';
import Player from './screens/Player.jsx';
import PairingScreen from './screens/PairingScreen.jsx';
import Stage from './ui/Stage.jsx';
import { normaliseCode } from './lib/api.js';
import { clearPairing, clearPayload, readPairing, writePairing } from './lib/storage.js';
import { useKiosk } from './hooks/useKiosk.js';

// /player/<CODE> pre-fills the screen code. "/" and "/player" carry no code
// (the standalone deployment starts at "/").
function screenCodeFromUrl() {
  const parts = window.location.pathname.split('/').filter(Boolean);
  if (parts[0] !== 'player' || !parts[1]) return '';
  try { return normaliseCode(decodeURIComponent(parts[1])); } catch { return ''; }
}

function initialState() {
  const urlCode = screenCodeFromUrl();
  const stored = readPairing();
  // A stored pairing is used unless the URL names a different screen.
  if (stored && (!urlCode || urlCode === normaliseCode(stored.screen_code))) {
    return { pairing: { ...stored, screen_code: normaliseCode(stored.screen_code) }, prefill: '', notice: null };
  }
  return { pairing: null, prefill: urlCode, notice: null };
}

export default function App() {
  const [state, setState] = useState(initialState);
  useKiosk();

  const onPaired = useCallback((pairing) => {
    writePairing(pairing.screen_code, pairing.token);
    setState({ pairing, prefill: '', notice: null });
  }, []);

  // The server no longer accepts the token: forget it and ask to pair again,
  // keeping the screen code so only the pairing code has to be typed.
  const onAuthLost = useCallback((error) => {
    setState((s) => {
      if (!s.pairing) return s;
      clearPairing();
      clearPayload(s.pairing.screen_code);
      return {
        pairing: null,
        prefill: s.pairing.screen_code,
        notice: error?.status === 403
          ? 'The saved pairing belongs to a different screen. Pair this screen again.'
          : 'This screen is no longer paired. It was unpaired, its pairing code was reset, or another TV was paired with it.',
      };
    });
  }, []);

  if (state.pairing) {
    return (
      <Player
        key={`${state.pairing.screen_code}:${state.pairing.token}`}
        screenCode={state.pairing.screen_code}
        token={state.pairing.token}
        onAuthLost={onAuthLost}
      />
    );
  }
  return (
    <Stage screen={null}>
      <PairingScreen key={state.notice || 'pair'} initialScreenCode={state.prefill} notice={state.notice} onPaired={onPaired} />
    </Stage>
  );
}
