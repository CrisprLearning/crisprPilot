import React from 'react';
import Icon from '../components/Icon';

// The API has no endpoints for instructor payouts yet: crispr-api has no
// payout, ledger or earnings module, only the payouts.view / payouts.pay
// permission names. So this page has nothing to read or record.
export default function InstructorPayoutsPage() {
  return (
    <section className="courses-list-page exam-attempt-report-page data-table-page">
      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="fa fa-money" /></span>
          <div>
            <h2>Instructor Payouts</h2>
            <p>Track payments made and pending settlements for instructors.</p>
          </div>
        </div>
      </div>

      <div className="empty-state">
        <Icon className="ti ti-money" />
        <h4>Instructor Payouts Are Not Connected Yet</h4>
        <p>This page is not connected to the API yet: the backend has no endpoints for instructor earnings, the payout ledger, recording hours or recording a payment.</p>
      </div>
    </section>
  );
}
