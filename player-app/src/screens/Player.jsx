import React, { useEffect, useState } from 'react';
import Stage from '../ui/Stage.jsx';
import Slide from '../slides/index.jsx';
import IdleScreen, { ConnectingScreen } from './IdleScreen.jsx';
import AlertTakeover from './AlertTakeover.jsx';
import { useScreenFeed } from '../hooks/useScreenFeed.js';
import { useHeartbeat } from '../hooks/useHeartbeat.js';
import { usePlaylist } from '../hooks/usePlaylist.js';
import { activeAlert } from '../lib/playlist.js';
import { serverNow } from '../lib/time.js';
import { safeTransition } from '../lib/transitions.js';

// The alert in force, re-checked every second against the server clock.
// State only changes when a different alert (or none) becomes active.
function useActiveAlert(alerts) {
  const [alert, setAlert] = useState(() => activeAlert(alerts, serverNow()));
  useEffect(() => {
    const check = () => {
      const next = activeAlert(alerts, serverNow());
      setAlert((prev) => (prev === next ? prev : next));
    };
    check();
    const t = setInterval(check, 1000);
    return () => clearInterval(t);
  }, [alerts]);
  return alert;
}

export default function Player({ screenCode, token, onAuthLost }) {
  const { payload, offline } = useScreenFeed({ screenCode, token, onAuthLost });
  const alert = useActiveAlert(payload?.alerts);
  const playlist = usePlaylist(payload?.loops, { alertActive: Boolean(alert) });
  const { current, leaving, takeover } = playlist;

  const status = takeover || current ? 'playing' : (playlist.total > 0 ? 'error' : 'idle');
  useHeartbeat({ screenCode, token, status, currentItemId: current?.item.id, onAuthLost });

  const transition = safeTransition(current?.item.transition_type);

  let content;
  if (!payload) {
    content = <ConnectingScreen screenCode={screenCode} offline={offline} />;
  } else if (takeover) {
    content = <AlertTakeover key={alert.id} alert={alert} />;
  } else if (!current) {
    content = <IdleScreen />;
  } else {
    content = (
      <>
        {leaving && (
          <div className={`layer layer--out t-${transition}-out`} key={`${leaving.key}:${leaving.run}`}>
            <Slide item={leaving.item} slideKey={leaving.key} />
          </div>
        )}
        <div className={`layer t-${transition}-in`} key={`${current.key}:${playlist.run}`}>
          <Slide item={current.item} slideKey={current.key} onSkip={playlist.skip} />
        </div>
      </>
    );
  }

  return (
    <Stage screen={payload?.screen}>
      {content}
      {offline && payload && <div className="offline-badge"><span aria-hidden />Offline</div>}
    </Stage>
  );
}
