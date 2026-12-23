import React from 'react';
import { brandName, useSettings } from '../../lib/settingsStore';

// Pilot's logo. The dark-background version swaps its dark teal half for
// white, which would otherwise disappear on the teal panels.
export const PILOT_LOGO = '/assets/logo/pilot-logo.svg';
export const PILOT_LOGO_ON_DARK = '/assets/logo/pilot-logo-for-dark-bg.svg';

// Logo + "<Brand> Pilot" wordmark with the "BY CRISPR LEARNING" line. The
// mark opens as logo + "Pilot"; the brand name then slides out from the logo
// side and pushes "Pilot" to the right (see login.css).
// tone="light" sits on the teal brand panel, tone="dark" on the white form.
export default function PilotMark({ tone = 'dark', size = 'md', showTagline = true }) {
  const brand = brandName(useSettings());
  return (
    <div className={`pl-mark pl-mark--${tone} pl-mark--${size}`}>
      <div className="pl-mark-row">
        <img className="pl-mark-logo" src={tone === 'light' ? PILOT_LOGO_ON_DARK : PILOT_LOGO} alt="" />
        <span className="pl-mark-word" role="img" aria-label={`${brand} Pilot`}>
          <span className="pl-mark-brand" aria-hidden="true">
            <span className="pl-mark-brand-text">{brand}</span>
          </span>
          <span className="pl-mark-product" aria-hidden="true">Pilot</span>
        </span>
      </div>
      {showTagline && <span className="pl-mark-tagline">By Crispr Learning</span>}
    </div>
  );
}
