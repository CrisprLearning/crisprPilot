import React from 'react';
import PilotMark from './PilotMark';
import InstituteDashboardAnimation from './InstituteDashboardAnimation';

// Left half of the sign-in screen: the Pilot mark, the pitch and the animated
// laptop. Decorative except for the text.
export default function LoginBrandPanel() {
  return (
    <aside className="pl-brand" aria-label="Pilot">
      <span className="pl-brand-wave" aria-hidden="true" />

      <PilotMark tone="light" size="lg" showTagline={false} />

      <div className="pl-brand-intro">
        <span className="pl-brand-eyebrow">Institute Management Platform</span>
        <h2 className="pl-brand-headline">
          Everything in sync.
          <br />
          <span className="pl-brand-highlight">One Pilot.</span>
        </h2>
        <p className="pl-brand-desc">
          One workspace to manage your courses, students, faculty and institute operations.
        </p>
      </div>

      <div className="pl-brand-visual">
        <InstituteDashboardAnimation />
      </div>
    </aside>
  );
}
