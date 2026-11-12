import React from 'react';
import Icon from '../components/Icon';

// The API has no forms module yet: crispr-api has no admin endpoints for
// configuring forms, form sets, dispatching them or reading submissions (it
// only reads a student's admission form inside their profile), so this page
// has nothing to read.
export default function FormsPage() {
  return (
    <section className="forms-page data-table-page">
      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="fa fa-wpforms" /></span>
          <div>
            <h2>Forms</h2>
            <p>Configure fixed forms, dispatch them to your audiences, and review submissions.</p>
          </div>
        </div>
      </div>

      <div className="empty-state">
        <Icon className="ti ti-files" />
        <h4>Forms Are Not Connected Yet</h4>
        <p>This page is not connected to the API yet: the backend has no admin endpoints for configuring forms, creating form sets, dispatching forms or listing submissions.</p>
      </div>
    </section>
  );
}
