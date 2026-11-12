import React from 'react';
import Icon from '../components/Icon';

// The API has no admin endpoints for orders yet (crispr-api's Checkout module
// only serves the student checkout), so this page has nothing to read.
export default function OrdersPage() {
  return (
    <section className="orders-page data-table-page">
      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="fa fa-shopping-cart" /></span>
          <div>
            <h2>Orders Management</h2>
            <p>Review transactions, customer purchases, invoice state, and refund actions.</p>
          </div>
        </div>
      </div>

      <div className="empty-state">
        <Icon className="ti ti-shopping-cart" />
        <h4>Orders Are Not Connected Yet</h4>
        <p>This page is not connected to the API yet: the backend has no admin endpoints for listing, creating or refunding orders. A student's fee payments are available on their Student Detail page.</p>
      </div>
    </section>
  );
}
