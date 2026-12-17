// ─── Role definitions ─────────────────────────────────────────────────────────
// paths: '*' means access to all screens
// paths: string[]  means access only to those paths

export const ROLES = {
  super_admin: {
    label: 'Super Admin',
    badgeColor: '#7c3aed',
    paths: '*',
  },
  admin: {
    label: 'Admin',
    badgeColor: '#006073',
    paths: [
      '/landing',
      '/candidate-profile', '/candidate-detail', '/at-risk',
      '/inventory', '/orders', '/delivery-orders', '/payments', '/refunds', '/payout-requests', '/hostel-fee', '/wallet', '/wallet-ledger', '/commerce-reports', '/expenses', '/reconciliation', '/scholarships', '/referrals',
      '/courses-list', '/course-view', '/course-management', '/catalog', '/video-content', '/bunny-admin', '/class-notes', '/ebooks', '/audio-recall', '/daily-practice', '/batch-performance',
      '/quiz-listing', '/quiz-creation', '/quiz-attempt-report', '/recap-tests', '/question-bank', '/practice-questions',
      '/exam-listing', '/exam-creation-wizard', '/exam-attempt-report', '/test-series-list',
      '/mentor-profiles', '/mentor-sessions', '/instructor-portfolio',
      '/staff', '/staff-attendance', '/staff-leave', '/payroll',
      '/leads-management', '/batch', '/batch-detail', '/admission-workflow',
      '/residences',
      '/leave-tracker', '/enrollments',
      '/syllabus-coverage', '/progress-reports',
      '/offline-attendance',
      '/assets', '/library', '/login-attempts', '/email-templates', '/digital-signage',
      '/settings',
    ],
  },
  content_manager: {
    label: 'Content Manager',
    badgeColor: '#0891b2',
    paths: [
      '/landing',
      '/courses-list', '/course-view', '/course-management', '/catalog',
      '/video-content', '/bunny-admin', '/class-notes', '/ebooks', '/audio-recall', '/daily-practice',
      '/question-bank', '/practice-questions',
      '/quiz-listing', '/quiz-creation', '/quiz-attempt-report', '/recap-tests',
      '/exam-listing', '/exam-creation-wizard', '/exam-attempt-report',
      '/test-series-list',
      '/syllabus-coverage', '/progress-reports',
      '/staff-leave',
    ],
  },
  instructor: {
    label: 'Instructor',
    badgeColor: '#059669',
    paths: [
      '/landing',
      '/courses-list', '/course-view', '/batch-performance',
      '/quiz-listing', '/quiz-attempt-report',
      '/exam-listing', '/exam-attempt-report',
      '/staff-leave',
    ],
  },
  librarian: {
    label: 'Librarian',
    badgeColor: '#b45309',
    paths: ['/landing', '/library', '/staff-leave'],
  },
  mentor: {
    label: 'Mentor',
    badgeColor: '#d97706',
    paths: [
      '/landing',
      '/candidate-profile', '/candidate-detail',
      '/mentor-profiles', '/mentor-sessions',
      '/batch-performance',
      // The at-risk flags of their class and the ones assigned to them (atRisk.own.view).
      '/at-risk',
      // The batches they are a class teacher of (batches.own.view).
      '/batch', '/batch-detail',
      // Their class's attendance, and notifying absentees' parents.
      '/offline-attendance',
      // The syllabus coverage of their own class (syllabusCoverage.own.view).
      '/syllabus-coverage',
      // The progress reports of their own class (progressReports.own.view).
      '/progress-reports',
      // Their own leave (staffLeave.request).
      '/staff-leave',
    ],
  },
};

// Returns true if the role can access the given path
export function canAccess(role, path) {
  if (!role || !ROLES[role]) return false;
  const allowed = ROLES[role].paths;
  if (allowed === '*') return true;
  return allowed.includes(path);
}

// Returns true if the given user is a SUPER_ADMIN.
// Accepts both the legacy lowercase `role` string and the new RBAC `roles` array.
export function isSuperAdmin(user) {
  if (!user) return false;
  if (Array.isArray(user.roles) && user.roles.includes('SUPER_ADMIN')) return true;
  if (typeof user.role === 'string' && user.role.toLowerCase() === 'super_admin') return true;
  return false;
}

// Returns null (all paths) or string[] of allowed paths for the role
export function getAllowedPaths(role) {
  if (!role || !ROLES[role]) return [];
  const allowed = ROLES[role].paths;
  return allowed === '*' ? null : allowed;
}
