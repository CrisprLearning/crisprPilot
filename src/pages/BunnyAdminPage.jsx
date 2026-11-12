import React from 'react';
import Icon from '../components/Icon';

// Video hosting (Bunny Stream: folders, videos, upload, rename, delete,
// storage and duration totals) has no endpoint in the admin API yet. The only
// Bunny routes the API serves are /admin/signage/bunny/*, the Edge Storage
// proxy for the Digital Signage media folder, which is a different store and
// is managed on the Digital Signage page. Until the API grows video-hosting
// endpoints this page has nothing real to show, so it says so.
export default function BunnyAdminPage() {
  return (
    <div className="ba-bunny-admin-wrapper data-table-page">
      <div className="page-header-section">
        <div className="page-header-title-group">
          <span className="page-header-icon-box"><Icon className="fa fa-film" /></span>
          <div>
            <h2>Bunny Admin</h2>
            <p>Manage video libraries and storage zones, monitor usage, and organize uploaded media assets.</p>
          </div>
        </div>
        <button
          className="ba-btn"
          type="button"
          disabled
          title="Uploading videos is not available yet"
          style={{ background: '#ffb706', color: '#006073', border: 'none', fontWeight: 600, padding: '10px 20px', borderRadius: '6px', fontSize: '14px', whiteSpace: 'nowrap', cursor: 'not-allowed', opacity: 0.6 }}
        >
          <Icon className="ti ti-upload" /> Upload Videos
        </button>
      </div>

      <div className="empty-state" style={{ textAlign: 'center', padding: '80px 20px', background: '#fff', borderRadius: 8, border: '1px solid #e5e7eb' }}>
        <Icon className="ti ti-cloud" style={{ fontSize: 56, color: '#cbd5e1', display: 'block', marginBottom: 16 }} />
        <h4 style={{ color: '#334155', marginBottom: 8 }}>Video hosting is not connected to the API yet</h4>
        <p style={{ color: '#64748b', maxWidth: 520, margin: '0 auto' }}>
          Folders, uploads, renaming, deleting and storage usage will appear here once the API can reach the video host.
          Videos already in the library are managed on the Video Content page.
        </p>
      </div>
    </div>
  );
}
