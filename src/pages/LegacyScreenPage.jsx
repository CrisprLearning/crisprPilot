import React from 'react';

// Shown for a screen that is listed in the console but has no page of its own
// yet. Every listed screen has one today, so staff should never land here.
export default function LegacyScreenPage({ screen }) {
  return (
    <section className="screen-card">
      <div className="screen-card-header">
        <div>
          <h3>{screen.title}</h3>
        </div>
      </div>
      <div className="detail-grid">
        <article className="detail-panel">
          <h4>This page is not available yet</h4>
          <p>{screen.summary}</p>
        </article>
      </div>
    </section>
  );
}
