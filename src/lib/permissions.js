// ─────────────────────────────────────────────────────────────────────────────
// RBAC permission catalog. Keys MUST match the API enum (App\Enums\Permission).
// `meta[key]` carries display metadata used by the Permissions UI and audit.
// ─────────────────────────────────────────────────────────────────────────────

export const PERMS = {
  // Batches
  BATCHES_VIEW: 'batches.view',
  BATCHES_OWN_VIEW: 'batches.own.view', // a class teacher's own batches, read-only
  BATCHES_EDIT: 'batches.edit',
  BATCHES_COURSES_EDIT: 'batches.courses.edit',
  BATCHES_STUDENTS_EDIT: 'batches.students.edit',
  BATCHES_FREEZE: 'batches.freeze',
  LIVE_CLASS_VIEW: 'liveClass.view',
  LIVE_CLASS_EDIT: 'liveClass.edit',

  // Admissions
  ADMISSIONS_VIEW: 'admissions.view',
  ADMISSIONS_EDIT: 'admissions.edit',
  ADMISSIONS_MANAGE: 'admissions.manage',

  // Academics
  COURSES_VIEW: 'courses.view',
  COURSES_EDIT: 'courses.edit',
  COURSE_VIEW_VIEW: 'courseView.view',
  COURSE_AUTHORING_VIEW: 'courseAuthoring.view',
  COURSE_AUTHORING_EDIT: 'courseAuthoring.edit',
  COURSE_AUTHORING_INSTRUCTOR_EDIT: 'courseAuthoring.instructor.edit',
  TEST_SERIES_VIEW: 'testSeries.view',
  TEST_SERIES_EDIT: 'testSeries.edit',
  TEST_SERIES_DELETE: 'testSeries.delete',
  QUIZZES_VIEW: 'quizzes.view',
  QUIZZES_EDIT: 'quizzes.edit',
  QUIZZES_DELETE: 'quizzes.delete',
  QUIZ_AUTHORING_VIEW: 'quizAuthoring.view',
  QUIZ_AUTHORING_EDIT: 'quizAuthoring.edit',
  QUIZ_REPORTS_VIEW: 'quizReports.view',
  QUIZ_REPORTS_REEVALUATE: 'quizReports.reEvaluate',
  QUIZ_REPORTS_EXPORT: 'quizReports.export',
  EXAMS_VIEW: 'exams.view',
  EXAMS_EDIT: 'exams.edit',
  EXAMS_DELETE: 'exams.delete',
  EXAMS_REPORTS_EXPORT: 'exams.reports.export',
  EXAMS_REPORTS_REEVALUATE: 'exams.reports.reEvaluate',
  QUESTION_BANK_VIEW: 'questionBank.view',
  QUESTION_BANK_EDIT: 'questionBank.edit',
  PRACTICE_QUESTIONS_VIEW: 'practiceQuestions.view',
  PRACTICE_QUESTIONS_EDIT: 'practiceQuestions.edit',
  PRACTICE_QUESTIONS_DELETE: 'practiceQuestions.delete',
  VIDEOS_VIEW: 'videos.view',
  VIDEOS_EDIT: 'videos.edit',
  VIDEOS_DELETE: 'videos.delete',
  VIDEO_HOSTING_VIEW: 'videoHosting.view',
  VIDEO_HOSTING_EDIT: 'videoHosting.edit',
  VIDEO_HOSTING_DELETE: 'videoHosting.delete',
  CLASS_NOTES_VIEW: 'classNotes.view',
  CLASS_NOTES_EDIT: 'classNotes.edit',
  EBOOKS_VIEW: 'ebooks.view',
  EBOOKS_EDIT: 'ebooks.edit',
  DPP_VIEW: 'dpp.view',
  DPP_EDIT: 'dpp.edit',
  SYLLABUS_COVERAGE_VIEW: 'syllabusCoverage.view',
  SYLLABUS_COVERAGE_MANAGE: 'syllabusCoverage.manage',
  SYLLABUS_COVERAGE_OWN_VIEW: 'syllabusCoverage.own.view', // a class teacher's own batches
  SYLLABUS_COVERAGE_OWN_MANAGE: 'syllabusCoverage.own.manage',
  PROGRESS_REPORTS_VIEW: 'progressReports.view',
  PROGRESS_REPORTS_MANAGE: 'progressReports.manage',
  PROGRESS_REPORTS_OWN_VIEW: 'progressReports.own.view', // a class teacher's own batches
  PROGRESS_REPORTS_OWN_MANAGE: 'progressReports.own.manage',

  // People
  STUDENTS_VIEW: 'students.view',
  STUDENTS_ENROLL: 'students.enroll',
  ENROLLMENTS_VIEW: 'enrollments.view',
  ENROLLMENTS_EDIT: 'enrollments.edit',
  ENROLLMENTS_EXPORT: 'enrollments.export',
  STUDENTS_BLACKLIST: 'students.blacklist',
  ALUMNI_RESULTS_EDIT: 'alumni.results.edit',
  STUDENT_DETAIL_VIEW: 'studentDetail.view',
  STUDENT_DETAIL_MENTOR_EDIT: 'studentDetail.mentor.edit',
  STUDENT_DETAIL_PARENTS_EDIT: 'studentDetail.parents.edit',
  PARENTS_VIEW: 'parents.view',
  PARENTS_EDIT: 'parents.edit',
  MENTORS_VIEW: 'mentors.view',
  MENTORS_EDIT: 'mentors.edit',
  MENTORS_DELETE: 'mentors.delete',
  MENTORS_MENTEES_EDIT: 'mentors.mentees.edit',
  MENTOR_SESSIONS_VIEW: 'mentorSessions.view',
  MENTOR_SESSIONS_EDIT: 'mentorSessions.edit',
  MENTOR_SESSIONS_HOST: 'mentorSessions.host',
  MENTOR_SESSIONS_DELETE: 'mentorSessions.delete',
  INSTRUCTORS_VIEW: 'instructors.view',
  INSTRUCTORS_EDIT: 'instructors.edit',
  INSTRUCTORS_DELETE: 'instructors.delete',
  RESIDENCES_VIEW: 'residences.view',
  RESIDENCES_EDIT: 'residences.edit',
  RESIDENCES_DISABLE: 'residences.disable',
  RESIDENCES_STUDENTS_EDIT: 'residences.students.edit',
  HOSTEL_LEAVE_OWN_MANAGE: 'hostelLeave.own.manage', // a class teacher: see and decide the hostel leave of their own class

  // Commerce
  ORDERS_VIEW: 'orders.view',
  ORDERS_CREATE: 'orders.create',
  ORDERS_INVOICE_SEND: 'orders.invoice.send',
  ORDERS_INVOICE_DOWNLOAD: 'orders.invoice.download',
  ORDERS_REFUND: 'orders.refund',
  ORDERS_DELIVER: 'orders.deliver',
  PAYMENTS_RECORD: 'payments.record',
  HOSTEL_FEE_VIEW: 'hostelFee.view',
  HOSTEL_FEE_PAYMENTS_RECORD: 'hostelFee.payments.record',
  HOSTEL_FEE_INVOICES_ISSUE: 'hostelFee.invoices.issue',
  HOSTEL_FEE_OWN_VIEW: 'hostelFee.own.view', // a class teacher: the hostel fees of their own class, read-only
  EXPENSES_VIEW: 'expenses.view',
  EXPENSES_MANAGE: 'expenses.manage', // expenses, vendor bills and their payments, vendors, categories
  EXPENSES_PETTY_CASH_MANAGE: 'expenses.pettyCash.manage',
  EXPENSES_PROFIT_VIEW: 'expenses.profit.view',
  RECONCILIATION_VIEW: 'reconciliation.view',
  RECONCILIATION_MANAGE: 'reconciliation.manage', // fetch and upload settlements, link, resolve, ignore, bank credit
  GST_EXPORT: 'gst.export', // the GST register for the accountant
  SCHOLARSHIPS_VIEW: 'scholarships.view',
  SCHOLARSHIPS_REQUEST: 'scholarships.request',
  SCHOLARSHIPS_APPROVE: 'scholarships.approve', // also the schemes; deciding a request needs the user to be designated too
  REFERRALS_VIEW: 'referrals.view',
  REFERRALS_MANAGE: 'referrals.manage',
  REFERRALS_REWARDS_PAY: 'referrals.rewards.pay',
  CATALOG_VIEW: 'catalog.view',
  CATALOG_EDIT: 'catalog.edit',

  // Marketing
  LEADS_VIEW: 'leads.view',
  LEADS_EDIT: 'leads.edit',
  LEADS_NOTES_EDIT: 'leads.notes.edit',
  LEADS_EXPORT: 'leads.export',
  BROADCAST_VIEW: 'broadcast.view',
  BROADCAST_SEND: 'broadcast.send',
  WEB_CONTENT_VIEW: 'webContent.view',
  WEB_CONTENT_CODES_EDIT: 'webContent.codes.edit',
  WEB_CONTENT_CODES_REVOKE: 'webContent.codes.revoke',
  SOCIAL_POSTS_VIEW: 'socialPosts.view',
  SOCIAL_POSTS_EDIT: 'socialPosts.edit',

  // Support
  SUPPORT_VIEW: 'support.view',
  SUPPORT_REPLY: 'support.reply',

  // Tools
  FEEDBACK_VIEW: 'feedback.view',
  FEEDBACK_EXPORT: 'feedback.export',
  SURVEYS_VIEW: 'surveys.view',
  SURVEYS_EDIT: 'surveys.edit',
  SURVEYS_STATUS_EDIT: 'surveys.status.edit',
  SURVEYS_RECALL: 'surveys.recall',
  SURVEYS_RESPONSES_EXPORT: 'surveys.responses.export',
  ATTENDANCE_VIEW: 'attendance.view',
  ATTENDANCE_EXPORT: 'attendance.export',
  ATTENDANCE_MARK: 'attendance.mark',
  ATTENDANCE_MAPPING_VIEW: 'attendance.mapping.view',
  ATTENDANCE_MAPPING_EDIT: 'attendance.mapping.edit',
  SIGNAGE_SCREENS_VIEW: 'signage.screens.view',
  SIGNAGE_SCREENS_MANAGE: 'signage.screens.manage',
  SIGNAGE_SCREENS_ASSIGN_LOOP: 'signage.screens.assignLoop',
  SIGNAGE_LOOPS_VIEW: 'signage.loops.view',
  SIGNAGE_LOOPS_MANAGE: 'signage.loops.manage',
  SIGNAGE_SCHEDULES_VIEW: 'signage.schedules.view',
  SIGNAGE_SCHEDULES_MANAGE: 'signage.schedules.manage',
  SIGNAGE_ALERTS_VIEW: 'signage.alerts.view',
  SIGNAGE_ALERTS_BROADCAST: 'signage.alerts.broadcast',
  SIGNAGE_MEDIA_VIEW: 'signage.media.view',
  SIGNAGE_MEDIA_MANAGE: 'signage.media.manage',
  SIGNAGE_BRANDING_VIEW: 'signage.branding.view',
  SIGNAGE_BRANDING_MANAGE: 'signage.branding.manage',
  ASSETS_VIEW: 'assets.view',
  ASSETS_EDIT: 'assets.edit',
  ASSETS_INVOICE_EDIT: 'assets.invoice.edit',
  ASSETS_EXPORT: 'assets.export',
  PAYOUTS_VIEW: 'payouts.view',
  PAYOUTS_MANAGE: 'payouts.manage',
  PAYOUTS_PAY: 'payouts.pay',
  ICARD_VIEW: 'icard.view',
  ICARD_EDIT: 'icard.edit',
  LOGIN_ATTEMPTS_VIEW: 'loginAttempts.view',
  LOGIN_ATTEMPTS_EDIT: 'loginAttempts.edit',
  WHATSAPP_BOT_VIEW: 'whatsappBot.view',
  WHATSAPP_BOT_EDIT: 'whatsappBot.edit',
  EMAIL_TEMPLATES_VIEW: 'emailTemplates.view',
  EMAIL_TEMPLATES_EDIT: 'emailTemplates.edit',
  EMAIL_TEMPLATES_SEND: 'emailTemplates.send',
  EMAIL_LOG_VIEW: 'emailLog.view',
  APP_SETTINGS_EDIT: 'appSettings.edit',
  PREPARATION_JOURNEY_VIEW: 'preparationJourney.view',
  PREPARATION_JOURNEY_EDIT: 'preparationJourney.edit',
  FORMS_VIEW: 'forms.view',
  FORMS_EDIT: 'forms.edit',
  LIBRARY_VIEW: 'library.view',
  LIBRARY_EDIT: 'library.edit',
  LIBRARY_ISSUE: 'library.issue',
  LIBRARY_DELETE: 'library.delete',
  HOLIDAYS_VIEW: 'holidays.view',
  HOLIDAYS_EDIT: 'holidays.edit',
  TASKS_VIEW: 'tasks.view',
  TASKS_ASSIGN: 'tasks.assign',
  TASKS_MANAGE: 'tasks.manage',
  DIGEST_VIEW: 'digest.view',
  DIGEST_MANAGE: 'digest.manage',
  AT_RISK_VIEW: 'atRisk.view',
  AT_RISK_MANAGE: 'atRisk.manage',
  AT_RISK_OWN_VIEW: 'atRisk.own.view',
  AT_RISK_OWN_ACT: 'atRisk.own.act',
  STAFF_VIEW: 'staff.view',
  STAFF_MANAGE: 'staff.manage',
  STAFF_ATTENDANCE_VIEW: 'staffAttendance.view',
  STAFF_ATTENDANCE_MANAGE: 'staffAttendance.manage',
  STAFF_LEAVE_VIEW: 'staffLeave.view',
  STAFF_LEAVE_REQUEST: 'staffLeave.request', // apply for one's own leave: every role holds it
  STAFF_LEAVE_MANAGE: 'staffLeave.manage',
  STAFF_LEAVE_APPROVE: 'staffLeave.approve',
  PAYROLL_VIEW: 'payroll.view', // also shows salary structures on Staff
  PAYROLL_MANAGE: 'payroll.manage', // prepare runs, set salary structures
  PAYROLL_APPROVE: 'payroll.approve', // with a designation under Payroll, Approvers
  PAYROLL_PAY: 'payroll.pay',
  SETTINGS_VIEW: 'settings.view',
  SETTINGS_EDIT: 'settings.edit',

  // Admin / Meta — restricted to SUPER_ADMIN
  ROLES_VIEW: 'roles.view',
  ROLES_EDIT: 'roles.edit',
  PERMISSIONS_ASSIGN: 'permissions.assign',
};

// Optional metadata used by the management UI; not required for permission checks.
export const PERMISSION_META = {
  // High-risk operations get red treatment in the UI matrix.
  highRisk: new Set([
    PERMS.TEST_SERIES_DELETE, PERMS.QUIZZES_DELETE, PERMS.QUIZ_REPORTS_REEVALUATE,
    PERMS.QUIZ_REPORTS_EXPORT, PERMS.EXAMS_DELETE, PERMS.EXAMS_REPORTS_EXPORT,
    PERMS.EXAMS_REPORTS_REEVALUATE, PERMS.PRACTICE_QUESTIONS_DELETE,
    PERMS.VIDEOS_DELETE, PERMS.VIDEO_HOSTING_DELETE, PERMS.STUDENTS_BLACKLIST,
    PERMS.MENTORS_DELETE, PERMS.MENTOR_SESSIONS_DELETE, PERMS.INSTRUCTORS_DELETE, PERMS.RESIDENCES_DISABLE,
    PERMS.ORDERS_REFUND, PERMS.ORDERS_CREATE, PERMS.PAYMENTS_RECORD, PERMS.HOSTEL_FEE_INVOICES_ISSUE, PERMS.LEADS_EXPORT, PERMS.BROADCAST_SEND,
    PERMS.WEB_CONTENT_CODES_REVOKE, PERMS.FEEDBACK_EXPORT, PERMS.SURVEYS_RECALL,
    PERMS.SURVEYS_RESPONSES_EXPORT, PERMS.ATTENDANCE_EXPORT, PERMS.ENROLLMENTS_EXPORT, PERMS.ASSETS_EXPORT,
    PERMS.PAYOUTS_PAY, PERMS.PAYROLL_APPROVE, PERMS.PAYROLL_PAY,
    PERMS.SCHOLARSHIPS_APPROVE, PERMS.REFERRALS_REWARDS_PAY,
    PERMS.LIBRARY_DELETE,
    PERMS.SETTINGS_EDIT,
  ]),
};

// `has(perms, key)` — returns true for SUPER_ADMIN wildcard or exact match.
export function has(perms, key) {
  if (!perms) return false;
  if (perms === '*' || (Array.isArray(perms) && perms.includes('*'))) return true;
  return Array.isArray(perms) ? perms.includes(key) : false;
}

// Whether a screen opens: `view` is the screen's view permission, or a list
// of them any one of which is enough.
export function hasView(perms, view) {
  return Array.isArray(view) ? hasAny(perms, view) : has(perms, view);
}

// `hasAny(perms, [...keys])`
export function hasAny(perms, keys) {
  if (!perms) return false;
  if (perms === '*' || (Array.isArray(perms) && perms.includes('*'))) return true;
  if (!Array.isArray(perms) || !Array.isArray(keys)) return false;
  return keys.some((k) => perms.includes(k));
}

// `hasAll(perms, [...keys])`
export function hasAll(perms, keys) {
  if (!perms) return false;
  if (perms === '*' || (Array.isArray(perms) && perms.includes('*'))) return true;
  if (!Array.isArray(perms) || !Array.isArray(keys)) return false;
  return keys.every((k) => perms.includes(k));
}
