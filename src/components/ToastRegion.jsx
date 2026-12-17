import React from 'react';
import Icon from './Icon';
import { dismissToast, useToastQueue } from '../lib/toast';

/**
 * Draws the console's toasts (lib/toast.js). Mounted once at the app root;
 * pages raise toasts with useToast() and never render this themselves.
 */
export default function ToastHost() {
  const toasts = useToastQueue();
  return (
    <div className="toast-region" aria-live="polite" aria-atomic="false">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={`toast-card ${toast.type || 'info'}`}
          role={toast.type === 'error' ? 'alert' : undefined}
        >
          <div>
            <strong>{toast.title}</strong>
            {toast.message ? <p>{toast.message}</p> : null}
          </div>
          <button
            type="button"
            className="toast-close"
            aria-label="Dismiss"
            onClick={() => dismissToast(toast.id)}
          >
            <Icon className="ti ti-close" />
          </button>
        </div>
      ))}
    </div>
  );
}
