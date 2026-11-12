import React from 'react';
import Icon from '../components/Icon';

// The API has no admin endpoints for payments across orders yet; fee payments
// can only be read per student (people/student-view/course-payments).
export default function PaymentsPage() {
  return (
    <section className="orders-page payments-page data-table-page">
      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="fa fa-credit-card" /></span>
          <div>
            <h2>Payments</h2>
            <p>Every payment across orders — initial payments, follow-up installments, and what is still due.</p>
          </div>
        </div>
      </div>

      <div className="empty-state">
        <Icon className="ti ti-credit-card" />
        <h4>Payments Are Not Connected Yet</h4>
        <p>This page is not connected to the API yet: the backend has no admin endpoints for listing payments, recording a payment or changing due dates. A student's fee payments are available on their Student Detail page.</p>
      </div>
    </section>
  );
}
