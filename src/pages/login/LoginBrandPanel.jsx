import React from 'react';
import PilotMark from './PilotMark';

// Left half of the sign-in screen: a plain teal panel with the Pilot mark on
// top and the pitch anchored at the bottom.
export default function LoginBrandPanel() {
  return (
    <aside className="pl-brand" aria-label="Pilot">
      <PilotMark tone="light" size="lg" showTagline={false} />

      <div className="pl-brand-intro">
        <h2 className="pl-brand-headline">
          <span className="pl-brand-line">Everything in sync.</span>
          <span className="pl-brand-line"><strong>One Pilot.</strong></span>
        </h2>
        <p className="pl-brand-desc">
          One workspace to manage your courses, students, faculty and institute operations.
        </p>
      </div>

      <div className="pl-brand-footer">© {new Date().getFullYear()} Crispr Learning</div>
    </aside>
  );
}
