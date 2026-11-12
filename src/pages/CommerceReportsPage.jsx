import React from 'react';
import Icon from '../components/Icon';

// Reports are built from orders and payments, which the API does not expose
// to the admin console yet.
export default function CommerceReportsPage() {
  return (
    <section className="orders-page commerce-reports-page data-table-page">
      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="fa fa-bar-chart" /></span>
          <div>
            <h2>Commerce Reports</h2>
            <p>Generate order and payment reports for any period — filter by course, payment method, or student batch.</p>
          </div>
        </div>
      </div>

      <div className="empty-state">
        <Icon className="ti ti-bar-chart" />
        <h4>Commerce Reports Are Not Connected Yet</h4>
        <p>This page is not connected to the API yet: the backend has no admin endpoints for orders or payments to report on.</p>
      </div>
    </section>
  );
}
