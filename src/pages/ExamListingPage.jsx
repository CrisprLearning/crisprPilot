import React from 'react';
import { useNavigate } from 'react-router-dom';
import Icon from '../components/Icon';

// The exam module's admin API can create an exam and list an exam's attempts,
// but has no endpoint to list, read, edit, duplicate or delete exams. Until
// it does, this page cannot show the exams that exist.
export default function ExamListingPage() {
  const navigate = useNavigate();

  return (
    <section className="exam-listing-page data-table-page">
      <div className="page-header-section">
        <div>
          <h2><Icon className="ti ti-clipboard" /> Exam Listing</h2>
          <p>Create exams and open their attempt reports.</p>
        </div>
        <button type="button" className="create-exam-button" onClick={() => navigate('/exam-creation-wizard')}>
          <Icon className="ti ti-plus" /> Create New Exam
        </button>
      </div>

      <div className="empty-state">
        <Icon className="ti ti-clipboard" />
        <h4>The exam list is not connected to the API yet</h4>
        <p>
          The API can create an exam and report on its attempts, but it has no endpoint to list, edit,
          duplicate or delete exams, so the exams that exist cannot be shown here.
        </p>
        <button type="button" className="page-action-button" style={{ marginTop: 16 }} onClick={() => navigate('/exam-attempt-report')}>
          <Icon className="ti ti-bar-chart" /> Open an Attempt Report by Exam ID
        </button>
      </div>
    </section>
  );
}
