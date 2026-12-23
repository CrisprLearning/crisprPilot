import React, { useEffect, useRef, useState } from 'react';
import Icon from './Icon';
import { useOnline } from '../lib/online';

const BACK_ONLINE_MS = 6000;

/** Says once, above every page, that the browser has no connection. */
export default function OfflineBanner() {
  const online = useOnline();
  const wasOffline = useRef(false);
  const [back, setBack] = useState(false);

  useEffect(() => {
    if (!online) {
      wasOffline.current = true;
      setBack(false);
      return undefined;
    }
    if (!wasOffline.current) return undefined;
    wasOffline.current = false;
    setBack(true);
    const timer = window.setTimeout(() => setBack(false), BACK_ONLINE_MS);
    return () => window.clearTimeout(timer);
  }, [online]);

  return (
    <div className="offline-banner-slot" role="status" aria-live="polite">
      {!online ? (
        <div className="offline-banner">
          <Icon className="ti ti-alert" />
          <span><strong>You are offline.</strong> Lists may be missing or out of date, and changes cannot be saved until the connection is back.</span>
        </div>
      ) : back ? (
        <div className="offline-banner is-back">
          <Icon className="ti ti-check" />
          <span><strong>You are back online.</strong> Use Retry on anything that did not load.</span>
        </div>
      ) : null}
    </div>
  );
}
